import * as ort from './vendor/ort.wasm.bundle.min.mjs';
const labels={
 badkb_8ms_fixed:'자동 입력 가정 · 일정한 8 ms 간격',badkb_15ms_jitter1ms:'자동 입력 가정 · 15 ms + 작은 흔들림',badkb_30ms_jitter3ms:'자동 입력 가정 · 30 ms + 흔들림',
 string_delay_20ms:'자동 입력 가정 · 글자 사이 20 ms 대기',string_delay_50ms:'자동 입력 가정 · 글자 사이 50 ms 대기',random_delay_5_25ms:'자동 입력 가정 · 무작위 5~25 ms 간격',
 human_fast:'정상 가정 · 빠른 타이핑',human_normal:'정상 가정 · 보통 타이핑',human_slow:'정상 가정 · 느린 타이핑',human_with_2s_pause:'정상 가정 · 중간에 2초 대기',
 key_hold_repeat:'정상 가정 · 키를 길게 누르기',same_time_rollover:'정상 가정 · 동시에 누르고 떼기',game_mash_8hz:'정상 가정 · 게임 연타 8 Hz',rhythm_150bpm_16th:'정상 가정 · 리듬 입력 150 BPM',
};
export const sampleTitle=sample=>labels[sample.scenario]??sample.scenario;
export function setupVersionSelector(){
 const params=new URLSearchParams(location.search);const key=params.get('version')==='v1'?'v1':'v2';
 const select=document.querySelector('#model-version');select.value=key;
 select.addEventListener('change',()=>{const url=new URL(location.href);url.searchParams.set('version',select.value);url.hash='';location.assign(url.href);});
 for(const link of document.querySelectorAll('nav a, a[data-version-link]')){const url=new URL(link.getAttribute('href'),location.href);url.searchParams.set('version',key);link.href=url.href;}
 for(const link of document.querySelectorAll('[data-model-file]'))link.href=new URL(`./models/${key}/${link.dataset.modelFile}`,import.meta.url).href;
 return key;
}
export function describeVersion(config){
 document.querySelector('#version-details').textContent=`${config.version} · ${config.window}개 이벤트 · 특징 ${config.featureNames.length}개 · ${config.stride}개마다 갱신 · ${config.maxGapUs/1000000}초 초과 공백 시 초기화`;
 document.querySelector('#version-note').textContent=config.thresholdNote;
 document.body.dataset.version=config.key;
}
export async function loadModel(key){
 const base=new URL(`./models/${key}/`,import.meta.url);
 const get=async name=>{const response=await fetch(new URL(name,base));if(!response.ok)throw new Error(`Missing ${name}`);return response.json();};
 const [config,samples]=await Promise.all([get('config.json'),get('examples.json')]);
 ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths=new URL('./vendor/',import.meta.url).href;
 // The WASM runtime is shared: create and run sessions sequentially.
 const native=await ort.InferenceSession.create(new URL('model.onnx',base).href,{executionProviders:['wasm']});
 const inspector=await ort.InferenceSession.create(new URL('inspector.onnx',base).href,{executionProviders:['wasm']});
 let pending=Promise.resolve();
 async function execute(window){
  if(window.deltaUs.length!==config.window||window.actions.length!==config.window)throw new Error('Window shape mismatch');
  const delta=[...window.deltaUs];delta[0]=0;
  const tensor=new Float32Array(config.window*2);
  for(let i=0;i<config.window;i++){
   if(!Number.isFinite(delta[i])||delta[i]<0||delta[i]>config.maxGapUs||![0,1].includes(window.actions[i]))throw new Error('Invalid event');
   tensor[2*i]=delta[i]/(1000*config.scaleMs);tensor[2*i+1]=window.actions[i];
  }
  const start=performance.now();
  const original=await native.run({events:new ort.Tensor('float32',tensor,[1,config.window,2])});
  const elapsed=performance.now()-start;
  const detail=await inspector.run({events:new ort.Tensor('float32',tensor,[1,config.window,2])});
  const score=Number(original.risk_score.data[0]);const error=Math.abs(score-Number(detail.risk_score.data[0]));
  if(!Number.isFinite(score)||score<0||score>1||!Number.isFinite(error)||error>1e-5)throw new Error('Invalid trace output');
  return {score,elapsed,error,tensor,delta,features:Array.from(detail.features.data),weights:Array.from(detail.weights.data),bias:Number(detail.bias.data[0]),logit:Number(detail.logit.data[0]),
   keep:detail.keep?Array.from(detail.keep.data):null,up:detail.up_mask?Array.from(detail.up_mask.data):null,down:detail.down_mask?Array.from(detail.down_mask.data):null};
 }
 function predict(window){const snapshot={deltaUs:[...window.deltaUs],actions:[...window.actions]};const result=pending.then(()=>execute(snapshot));pending=result.catch(()=>{});return result;}
 await predict(samples[0]);
 return {config,samples,predict};
}
