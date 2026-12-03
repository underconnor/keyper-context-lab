"""Version assets preserve original models and expose matching numeric traces."""
import hashlib,json
from pathlib import Path
import numpy as np
import onnx
import onnxruntime as ort
ROOT=Path(__file__).resolve().parents[1]/'dist/models'
count=0
for key,n,f in [('v1',32,3),('v2',16,6)]:
 p=ROOT/key;c=json.loads((p/'config.json').read_text());a=onnx.load(p/'model.onnx');b=onnx.load(p/'inspector.onnx')
 assert len(a.graph.input)==len(a.graph.output)==1
 assert [d.dim_value for d in a.graph.input[0].type.tensor_type.shape.dim]==[1,n,2]
 assert list(a.graph.node)==list(b.graph.node) and list(a.graph.initializer)==list(b.graph.initializer)
 assert hashlib.sha256((p/'model.onnx').read_bytes()).hexdigest()==c['sha256']
 original=ort.InferenceSession(str(p/'model.onnx'));inspector=ort.InferenceSession(str(p/'inspector.onnx'))
 cases=json.loads((p/'examples.json').read_text())
 def evaluate(x):
  global count
  expected=original.run(None,{'events':x})[0].item()
  result=dict(zip([o.name for o in inspector.get_outputs()],inspector.run(None,{'events':x})))
  assert np.isfinite(expected) and 0<=expected<=1
  assert abs(expected-result['risk_score'].item())<1e-5
  assert result['features'].shape==(1,f)
  count+=1
  return expected,result
 for sample in cases:
  x=np.stack((np.array(sample['deltaUs'])/100000,sample['actions']),axis=1).astype(np.float32)[None]
  value,r=evaluate(x);assert abs(value-sample['expectedScore'])<1e-5
  np.testing.assert_allclose(r['features'][0],sample['expectedFeatures'],atol=1e-6)
 for action in [0,1]:
  for gap in [0,c['maxGapUs']/100000]:
   x=np.zeros((1,n,2),np.float32);x[0,1:,0]=gap;x[0,:,1]=action;evaluate(x)
 if key=='v2':
  for gap,keep in [(9.999,0),(10,1),(10.001,1)]:
   x=np.ones((1,n,2),np.float32);x[0,:,0]=gap/100;x[0,0,0]=0
   _,r=evaluate(x);assert np.all(r['keep']==keep)
print(f'Passed {count} original/inspector comparisons, reference features, v2 exclusion boundary and unchanged graph hashes.')
