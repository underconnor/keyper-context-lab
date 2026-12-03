"""Package supplied v1/v2 models and numeric reference cases without training."""
import argparse, csv, hashlib, io, json, zipfile
from pathlib import Path
import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper
ROOT=Path(__file__).resolve().parents[1]
DESCRIPTIONS={
 'v1':dict(featureNames=['전체 속도','전체 간격 변동','누름·뗌 불균형'],
   formulas=['ln(1 + 전체 간격 평균 ms)','표준편차(0~60 ms로 제한한 간격) ÷ max(평균, 0.2)','|누름 비율 − 0.5|'],
   summary='전체 간격의 평균·상대 변동과 누름 비율을 계산합니다.',
   note='처음 간격 0을 제외한 31개 간격을 요약합니다. 변동 계산에서는 간격을 60 ms까지로 제한합니다.'),
 'v2':dict(featureNames=['전체 간격 중앙값','뗌 간격 대표값','누름 간격 중앙값','뗌 간격 흔들림','누름 간격 흔들림','누름·뗌 불균형'],
   formulas=['ln(1 + 유효 간격 중앙값 ms)','ln(1 + 뗌으로 끝나는 유효 간격의 75% 분위값)','ln(1 + 누름으로 끝나는 유효 간격 중앙값)',
    'ln(MAD(뗌 간격) ÷ max(중앙값, 1) + 0.02)','ln(MAD(누름 간격) ÷ max(중앙값, 1) + 0.02)','|누름 비율 − 0.5|'],
   summary='10 ms 미만의 같은 동작 간격을 제외하고, 누름·뗌 그룹별 대표값과 흔들림을 계산합니다.',
   note='같은 동작이 10 ms 미만으로 이어지는 간격은 특징 1~5에서 제외합니다. 간격 대표값은 정렬한 표본의 floor·ceil 위치 값의 평균입니다. 누름·뗌 간격은 실제 키별 누름 시간이 아닙니다. 그룹이 비면 ln(301), 흔들림 표본이 3개 미만이면 ln(1.02)로 대체합니다.')}

def build(key,archive):
 out=ROOT/'dist/models'/key;out.mkdir(parents=True,exist_ok=True)
 with zipfile.ZipFile(archive) as z:
  def read(suffix):
   entries=[n for n in z.namelist() if n.replace('\\','/').endswith(suffix)]
   assert len(entries)==1,(suffix,entries)
   return z.read(entries[0])
  raw=read('models/keyper-regularity.onnx');ini=read('models/keyper-regularity.ini');csv_raw=read('tests/model_reference.csv')
 (out/'model.onnx').write_bytes(raw);(out/'model.ini').write_bytes(ini)
 contract=dict(line.strip().split('=',1) for line in ini.decode('utf-8-sig').splitlines() if '=' in line and not line.startswith('#'))
 model=onnx.load_from_string(raw);n=int(contract['window_size']);features=len(DESCRIPTIONS[key]['featureNames'])
 constants={i.name:numpy_helper.to_array(i) for i in model.graph.initializer}
 config=dict(key=key,version=contract['model_version'],window=n,stride=int(contract['stride']),maxGapUs=int(contract['max_gap_us']),scaleMs=float(contract['delta_scale_ms']),
  thresholds={k:float(contract['threshold_'+k]) for k in ['low','medium','high']},thresholdNote='제공된 C 계약의 예제 기준입니다. 실환경 탐지율·오탐률은 검증되지 않았습니다.',
  coefficients=constants['weights'].ravel().tolist(),intercept=float(constants['bias'][0]),sha256=hashlib.sha256(raw).hexdigest(),
  sourceArchive=archive.name,**DESCRIPTIONS[key])
 (out/'config.json').write_text(json.dumps(config,ensure_ascii=False,indent=2))
 extra=[('features',[1,features]),('logit',[1,1]),('weights',[features,1]),('bias',[1])]
 if key=='v2':extra.extend((name,[1,n-1]) for name in ['keep','up_mask','down_mask'])
 for name,shape in extra:model.graph.output.append(helper.make_tensor_value_info(name,TensorProto.FLOAT,shape))
 onnx.checker.check_model(model,full_check=True);onnx.save(model,out/'inspector.onnx')
 session=ort.InferenceSession(str(out/'model.onnx'))
 inspector=ort.InferenceSession(str(out/'inspector.onnx'))
 examples=[]
 for row in csv.reader(line for line in csv_raw.decode('utf-8-sig').splitlines() if line and not line.startswith('#')):
  times=np.array(row[2:2+n],np.int64);delta=np.diff(times,prepend=times[0]);actions=np.array(row[2+n:2+2*n],np.int32)
  assert len(delta)==n and len(actions)==n
  x=np.stack((delta/100000,actions),axis=1).astype(np.float32)[None]
  score=float(session.run(None,{'events':x})[0][0,0]);assert abs(score-float(row[1]))<1e-5
  outputs=dict(zip([o.name for o in inspector.get_outputs()],inspector.run(None,{'events':x})))
  assert abs(float(outputs['risk_score'][0,0])-score)<1e-5
  examples.append(dict(scenario=row[0],deltaUs=delta.tolist(),actions=actions.tolist(),expectedScore=score,expectedFeatures=outputs['features'].ravel().tolist()))
 (out/'examples.json').write_text(json.dumps(examples,indent=2))
 (out/'validation.json').write_text(json.dumps({'version':config['version'],'source':'Supplied ZIP model_reference.csv; synthetic reference fixtures, not independent performance evaluation.',
  'referenceCases':len(examples),'onnxRuntime':ort.__version__,'modelSha256':config['sha256'],'thresholds':config['thresholds'],
  'thresholdStatus':'Inherited example thresholds; no new training or calibration.','modelUnmodified':True},indent=2))
 print(key,n,features,len(examples),config['sha256'])
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('v1',type=Path);p.add_argument('v2',type=Path);a=p.parse_args();build('v1',a.v1);build('v2',a.v2)
