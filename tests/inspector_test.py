"""Check the explainer copy against the shipped single-output model and fixtures."""
import json
from pathlib import Path
import numpy as np
import onnx
import onnxruntime as ort

root = Path(__file__).resolve().parents[1] / 'dist'
a = onnx.load(root / 'model/keyper-context-timing.onnx')
b = onnx.load(root / 'model/inspector.onnx')
assert list(a.graph.node) == list(b.graph.node)
assert list(a.graph.initializer) == list(b.graph.initializer)
assert list(a.graph.input) == list(b.graph.input)
assert len(a.graph.output) == 1
original = ort.InferenceSession(str(root / 'model/keyper-context-timing.onnx'))
inspector = ort.InferenceSession(str(root / 'model/inspector.onnx'))
config = json.loads((root / 'model/config.json').read_text())
samples = json.loads((root / 'data/examples.json').read_text())
count = 0
for sample in samples:
    for override in [None, 0, 500000]:
        x = np.empty((1, 32, 2), np.float32)
        delta = np.array(sample['deltaUs'], dtype=np.float64)
        if override is not None:
            delta[1] = override
        x[0, :, 0] = delta / 100000
        x[0, :, 1] = sample['actions']
        score = original.run(None, {'events': x})[0].item()
        result = dict(zip([v.name for v in inspector.get_outputs()], inspector.run(None, {'events': x})))
        assert abs(score - result['risk_score'].item()) <= 3e-6
        weights = result['weights'].ravel()
        np.testing.assert_array_equal(weights, np.array(config['coefficients'], np.float32))
        terms = result['features'].ravel().astype(np.float64) * weights
        z = terms.sum() + result['bias'].item()
        assert abs(z - result['logit'].item()) < 1e-5
        assert abs(1 / (1 + np.exp(-z)) - score) < 3e-6
        assert len(set(result['core_indices'].ravel().tolist())) == 24
        count += 1
print(f'Passed {count} traces: unchanged graph/weights, original score, contributions, sigmoid, core selection.')
