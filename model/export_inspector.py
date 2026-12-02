"""Expose existing intermediate tensors for the explainer; leave the C model unchanged."""
from pathlib import Path
import onnx
from onnx import TensorProto, helper

ROOT = Path(__file__).resolve().parents[1] / 'dist' / 'model'
model = onnx.load(ROOT / 'keyper-context-timing.onnx')
for name, shape, dtype in [
    ('features', [1, 5], TensorProto.FLOAT),
    ('logit', [1, 1], TensorProto.FLOAT),
    ('milliseconds', [1, 31, 1], TensorProto.FLOAT),
    ('core_indices', [1, 24, 1], TensorProto.INT64),
    ('weights', [5, 1], TensorProto.FLOAT),
    ('bias', [1], TensorProto.FLOAT),
]:
    model.graph.output.append(helper.make_tensor_value_info(name, dtype, shape))
onnx.checker.check_model(model, full_check=True)
onnx.save(model, ROOT / 'inspector.onnx')
