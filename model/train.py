"""Fit the public model using only the included numeric simulation dataset."""

import json
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
MODEL_DIR = ROOT / "dist" / "model"
VERSION = "keyper-context-timing-1"
WINDOW, SCALE, CORE_SIZE = 32, 100.0, 24
INTERVAL_CAP, DENOMINATOR_FLOOR = 60.0, 0.2


def features(windows, *, burst_core=False):
    raw_delta = windows[:, 1:, 0] * np.float32(SCALE)
    delta = np.clip(raw_delta, 0, INTERVAL_CAP)
    mean = delta.mean(axis=1, keepdims=True)
    stdev = np.sqrt(((delta - mean) ** 2).mean(axis=1, keepdims=True))
    regularity = stdev / np.maximum(mean, DENOMINATOR_FLOOR)
    action_bias = np.abs(windows[:, :, 1].mean(axis=1, keepdims=True) - 0.5)
    pace = np.log(1 + raw_delta.mean(axis=1, keepdims=True))
    columns = [pace, regularity, action_bias]
    if burst_core:
        core = np.partition(raw_delta, CORE_SIZE - 1, axis=1)[:, :CORE_SIZE]
        core_mean = core.mean(axis=1, keepdims=True)
        core_variation = np.sqrt(((core - core_mean) ** 2).mean(axis=1, keepdims=True))
        columns.extend((np.log(1 + core_mean), core_variation / np.maximum(core_mean, DENOMINATOR_FLOOR)))
    return np.concatenate(columns, axis=1)


def export(coefficient, intercept, path, *, version=VERSION, burst_core=False):
    initializers, nodes = [], []

    def constant(name, values, dtype=np.float32):
        initializers.append(numpy_helper.from_array(np.asarray(values, dtype=dtype), name))

    def op(kind, output, *inputs, **attributes):
        nodes.append(helper.make_node(kind, list(inputs), [output], name=output, **attributes))

    constant("slice_axes", [1, 2], np.int64)
    constant("delta_start", [1, 0], np.int64)
    constant("delta_end", [WINDOW, 1], np.int64)
    constant("action_start", [0, 1], np.int64)
    constant("action_end", [WINDOW, 2], np.int64)
    constant("singleton_axis", [1], np.int64)
    constant("scale_ms", SCALE)
    constant("zero", 0)
    constant("half", 0.5)
    constant("one", 1)
    constant("max_interval", INTERVAL_CAP)
    constant("mean_floor", DENOMINATOR_FLOOR)
    constant("weights", coefficient.reshape(5 if burst_core else 3, 1))
    constant("bias", [intercept])

    op("Slice", "delta_input", "events", "delta_start", "delta_end", "slice_axes")
    op("Mul", "milliseconds", "delta_input", "scale_ms")
    op("Clip", "interval", "milliseconds", "zero", "max_interval")
    op("ReduceMean", "mean", "interval", axes=[1], keepdims=1)
    op("ReduceMean", "raw_mean", "milliseconds", axes=[1], keepdims=1)
    op("Add", "offset_mean", "raw_mean", "one")
    op("Log", "pace", "offset_mean")
    op("Sub", "centered", "interval", "mean")
    op("Mul", "squared", "centered", "centered")
    op("ReduceMean", "variance", "squared", axes=[1], keepdims=1)
    op("Sqrt", "stdev", "variance")
    op("Max", "denominator", "mean", "mean_floor")
    op("Div", "relative_variation", "stdev", "denominator")
    op("Slice", "actions", "events", "action_start", "action_end", "slice_axes")
    op("ReduceMean", "down_fraction", "actions", axes=[1], keepdims=1)
    op("Sub", "centered_actions", "down_fraction", "half")
    op("Abs", "action_bias", "centered_actions")
    columns = ["pace", "relative_variation", "action_bias"]
    if burst_core:
        constant("core_size", [CORE_SIZE], np.int64)
        nodes.append(helper.make_node("TopK", ["milliseconds", "core_size"], ["core", "core_indices"],
                                      name="pick_core", axis=1, largest=0, sorted=1))
        op("ReduceMean", "core_mean", "core", axes=[1], keepdims=1)
        op("Add", "offset_core_mean", "one", "core_mean")
        op("Log", "core_pace", "offset_core_mean")
        op("Sub", "core_centered", "core", "core_mean")
        op("Mul", "core_squared", "core_centered", "core_centered")
        op("ReduceMean", "core_variance", "core_squared", axes=[1], keepdims=1)
        op("Sqrt", "core_stdev", "core_variance")
        op("Max", "core_denominator", "core_mean", "mean_floor")
        op("Div", "core_relative_variation", "core_stdev", "core_denominator")
        columns.extend(("core_pace", "core_relative_variation"))
    op("Concat", "stats", *columns, axis=2)
    op("Squeeze", "features", "stats", "singleton_axis")
    op("Gemm", "logit", "features", "weights", "bias")
    op("Sigmoid", "probability", "logit")
    op("Clip", "risk_score", "probability", "zero", "one")

    graph = helper.make_graph(
        nodes, version, [helper.make_tensor_value_info("events", TensorProto.FLOAT, [1, WINDOW, 2])],
        [helper.make_tensor_value_info("risk_score", TensorProto.FLOAT, [1, 1])], initializers,
    )
    model = helper.make_model(graph, producer_name="Keyper", ir_version=8,
                              opset_imports=[helper.make_opsetid("", 13)])
    helper.set_model_props(model, {"version": version, "objective": "regularity alert research"})
    onnx.checker.check_model(model, full_check=True)
    onnx.save(model, path)


def cutoff(scores, rate):
    top = int(len(scores) * rate)
    return float(min(1, np.ceil((np.sort(scores)[len(scores)-1-top] + 1e-6) * 10_000) / 10_000))


def main():
    archive = ROOT / "dist" / "data" / "synthetic-timing.npz"
    with np.load(archive, allow_pickle=False) as source:
        data = {name: source[name] for name in source.files}
    windows = np.stack((data["delta_us"] / (SCALE * 1000), data["key_action"]), axis=2).astype(np.float32)
    split, labels, scenario = data["split"], data["label"], data["scenario"]
    train = split == "train"
    x = features(windows[train], burst_core=True)
    y = labels[train]
    weights = np.where(y, len(y) / (2 * np.sum(y)), len(y) / (2 * np.sum(y == 0)))
    scaler = StandardScaler().fit(x, sample_weight=weights)
    classifier = LogisticRegression(C=0.25).fit(scaler.transform(x), y, sample_weight=weights)
    coefficients = classifier.coef_[0] / scaler.scale_
    intercept = float(classifier.intercept_[0] - coefficients @ scaler.mean_)
    path = MODEL_DIR / "keyper-context-timing.onnx"
    export(coefficients, intercept, path, burst_core=True)
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(str(path), sess_options=options, providers=["CPUExecutionProvider"])

    def scores(rows):
        return np.asarray([session.run(["risk_score"], {"events": w[None]})[0].item() for w in rows])

    rates = {"low": (0.03, 0.0), "medium": (0.06, 0.015), "high": (0.12, 0.04)}
    controls = [scores(windows[(split == "cal") & (scenario == s)])
                for s in ("uneven_speed_control", "hold_repeat_control")]
    thresholds = {mode: max(cutoff(values, rate) for values, rate in zip(controls, target))
                  for mode, target in rates.items()}
    ini = {
        "contract_version": 1, "confirmed": 1, "model_version": VERSION,
        "preprocess_version": "delta_action_v1", "state_mode": "stateless",
        "input_name": "events", "output_name": "risk_score", "input_dtype": "float32",
        "output_dtype": "float32", "input_shape": "1,32,2", "output_shape": "1,1",
        "window_size": 32, "stride": 16, "max_gap_us": 3000000, "feature_order": "delta_ms,key_action",
        "delta_scale_ms": 100.0, "first_delta": "zero", "key_down": 1, "key_up": 0,
        "repeat_policy": "keep", "missing_policy": "reject", "score_transform": "identity",
    }
    ini.update({f"threshold_{mode}": value for mode, value in thresholds.items()})
    (MODEL_DIR / "keyper-context-timing.ini").write_text(
        "\n".join(f"{key}={value}" for key, value in ini.items()) + "\n", encoding="ascii")
    config = {
        "version": VERSION, "window": WINDOW, "stride": 16, "maxGapUs": 3000000,
        "scaleMs": SCALE, "thresholds": thresholds, "coreSize": CORE_SIZE,
        "featureNames": ["전체 속도", "전체 간격 변동", "누름·뗌 불균형", "짧은 구간 속도", "짧은 구간 변동"],
        "coefficients": coefficients.tolist(), "intercept": intercept,
    }
    (MODEL_DIR / "config.json").write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n")
    held = split == "test"
    result = scores(windows[held])
    expected = classifier.predict_proba(scaler.transform(features(windows[held], burst_core=True)))[:, 1]
    assert np.max(np.abs(expected - result)) < 3e-6
    assert np.all(np.isfinite(result)) and np.all((result >= 0) & (result <= 1))
    dataset_dir = MODEL_DIR.parent / "data"
    samples, report = [], {}
    for name in dict.fromkeys(scenario[held]):
        indices = np.flatnonzero(held & (scenario == name))
        index = int(indices[0])
        observed = scores(windows[indices])
        report[name] = {"windows": len(indices), "alerts": int(np.sum(observed >= thresholds["medium"]))}
        samples.append({"scenario": name, "label": int(labels[index]), "deltaUs": data["delta_us"][index].tolist(),
                        "actions": data["key_action"][index].tolist(), "expectedScore": float(observed[0])})
    (dataset_dir / "examples.json").write_text(json.dumps(samples, indent=2) + "\n")
    (dataset_dir / "simulation-evaluation.json").write_text(json.dumps(
        {"source": "synthetic-only", "threshold": thresholds["medium"], "scenarios": report}, indent=2) + "\n")
    print(json.dumps({"policy": thresholds, "training_rows": int(train.sum()), "test": report}))


if __name__ == "__main__":
    main()


