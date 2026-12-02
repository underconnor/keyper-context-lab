import * as ort from './vendor/ort.wasm.bundle.min.mjs';
const $ = s => document.querySelector(s);
const svgNS = 'http://www.w3.org/2000/svg';
const names = ['입력 묶음과 짧은 대기','중간에 속도가 바뀌는 입력','측정 시각이 뭉친 입력','여러 패턴을 합친 별도 테스트','대조군 · 불규칙한 입력','대조군 · 길게 누르기와 반복'];
const explanations = [
  ['C가 장치별로 입력 32개를 준비합니다.', '각 행은 이벤트 하나입니다. 첫 열은 간격(ms) ÷ 100, 둘째 열은 누름 1 / 뗌 0입니다. 키보드마다 별도 버퍼를 쓰고 ORT 세션은 재사용합니다.'],
  ['ONNX가 64개 숫자를 특성 5개로 요약합니다.', '처음 간격 0은 제외합니다. 전체 간격 31개의 속도·변동, 누름·뗌 불균형, 가장 짧은 간격 24개의 속도·변동을 계산합니다.'],
  ['특성마다 학습한 가중치를 곱합니다.', '푸른 연결선은 합계를 낮추고, 주황색은 합계를 높입니다. 선이 굵을수록 현재 입력에서 더해지는 값의 절댓값이 큽니다.'],
  ['다섯 기여와 절편을 모두 더합니다.', 'z = x₁w₁ + x₂w₂ + x₃w₃ + x₄w₄ + x₅w₅ + b. 절편은 학습한 기본값이며, 아직 0~1 점수가 아닙니다.'],
  ['시그모이드가 합계 z를 0~1 점수로 바꿉니다.', 'C는 이 점수를 받아 선택한 민감도 기준과 비교하고, 연결·조합키·셸 실행 관측도 함께 판단합니다. 화면은 같은 점수를 100배로 표시합니다.'],
];
const formulas = ['ln(1 + 평균 간격 ms)', '표준편차(간격 ≤ 60 ms) ÷ max(평균, 0.2)', '|누름 비율 − 0.5|', 'ln(1 + 가장 짧은 24개 간격의 평균 ms)', '짧은 24개 간격의 표준편차 ÷ max(평균, 0.2)'];
let config, samples, nativeSession, inspectSession, current, trace, selected = {kind:'event',index:1};
let stage = 4, timer, revision = 0, busy = false;
const fmt = (n,d=4) => Number(n).toFixed(d);
function el(tag, attrs={}, text) { const node=document.createElementNS(svgNS,tag); for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v); if(text!==undefined) node.textContent=text; return node; }
function text(parent,x,y,content,cls='') {parent.append(el('text',{x,y,class:cls},content));}
function button(parent, label, callback, attrs={}) {const node=el('g',{role:'button',tabindex:0,'aria-label':label,...attrs});node.addEventListener('click',callback);node.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();callback();}});parent.append(node);return node;}
function rect(parent,x,y,width,height,fill='#152c3d',stroke='#36576e',extra={}){parent.append(el('rect',{x,y,width,height,rx:8,fill,stroke,...extra}));}
function wire(d,s,attrs={}) {
  if(attrs.stroke) attrs.style=`stroke:${attrs.stroke}`;
  $('#wires').append(el('path',{d,class:'wire stage-content', 'data-stage':s,...attrs}));
}
function stop(){clearInterval(timer);timer=undefined;$('#play').textContent='계산 재생';$('#network').classList.remove('playing');}
function setStage(value) {
  stage=value;
  for(const node of document.querySelectorAll('[data-stage]')) node.classList.toggle('muted-stage',Number(node.dataset.stage)>stage);
  for(const node of document.querySelectorAll('[data-step]')) node.setAttribute('aria-pressed',String(Number(node.dataset.step)===stage));
  for(const node of document.querySelectorAll('.wire')) node.classList.toggle('current-wire',Number(node.dataset.stage)===stage);
  const title=document.createElement('strong');title.textContent=explanations[stage][0];
  $('#step-explanation').replaceChildren(title,document.createTextNode(explanations[stage][1]));
}
function select(kind,index=0){selected={kind,index};render();}
function render(){
  const {features,weights,bias,logit,score,core,tensor,delta}=trace;
  for(const id of ['wires','input-layer','feature-layer','weight-layer','sum-layer','output-layer']) $('#'+id).replaceChildren();
  const input=$('#input-layer');input.dataset.stage=0;input.classList.add('stage-content');
  text(input,54,35,'C 입력 텐서','svg-title');text(input,54,58,'events · float32 [1,32,2]','svg-label');
  rect(input,76,83,152,390,'#153c43','#438b87');rect(input,64,92,152,390,'#102a37','#2b626c');
  text(input,82,81,'간격 / 100');text(input,172,81,'누름·뗌');
  for(let i=0;i<32;i++){
    const y=102+i*11.7;
    const row=button(input,`이벤트 ${i+1}, 간격 ${fmt(delta[i]/1000,2)} ms, ${current.actions[i]?'누름':'뗌'}`,()=>select('event',i),{'data-event':i,'aria-pressed':String(selected.kind==='event'&&selected.index===i)});
    text(row,32,y+8,String(i+1),'svg-label');
    rect(row,67,y,86,10,`rgba(143,228,212,${.15+.75*Math.min(tensor[i*2],1.5)/1.5})`,'#355a68',{rx:1,class:selected.kind==='event'&&selected.index===i?'selected-event':''});
    rect(row,157,y,47,10,current.actions[i]?'#6aaebb':'#203b4f','#355a68',{rx:1});
    if(core.has(i)) row.append(el('circle',{cx:219,cy:y+5,r:2.2,fill:'#ffe1aa'}));
  }
  text(input,55,512,'● 가장 짧은 간격 24개','svg-label');
  const fLayer=$('#feature-layer');fLayer.dataset.stage=1;fLayer.classList.add('stage-content');
  const wLayer=$('#weight-layer');wLayer.dataset.stage=2;wLayer.classList.add('stage-content');
  text(fLayer,369,35,'특성 추출','svg-title');text(fLayer,369,58,'ONNX 내부 · [1,5]','svg-label');
  text(wLayer,651,35,'가중치 × 특성','svg-title');text(wLayer,651,58,'학습된 상수와 현재 값','svg-label');
  const contributions=features.map((v,i)=>v*weights[i]);const peak=Math.max(1,...contributions.map(Math.abs));
  for(let j=0;j<5;j++){
    const y=97+j*80,center=y+27;
    for(let i=(j===2?0:1);i<32;i++){
      if(j>=3&&!core.has(i))continue;
      const active=(selected.kind==='feature'&&selected.index===j)||(selected.kind==='event'&&selected.index===i);
      wire(`M 228 ${107+i*11.7} C 292 ${107+i*11.7}, 297 ${center}, 357 ${center}`,1,{class:`wire stage-content ${active?'selected-wire':''}`});
    }
    const f=button(fLayer,`${config.featureNames[j]} 계산 보기`,()=>select('feature',j),{'data-feature':j,'aria-pressed':String(selected.kind==='feature'&&selected.index===j)});
    rect(f,357,y,217,58,'#122f3a','#3f776f',{class:'node-outline'});text(f,371,y+21,config.featureNames[j]);text(f,371,y+44,fmt(features[j],5),'numeric');
    wire(`M 574 ${center} L 640 ${center}`,2,{class:'wire stage-content selected-wire'});
    const w=button(wLayer,`${config.featureNames[j]} 가중치와 기여 보기`,()=>select('weight',j),{'data-weight':j,'aria-pressed':String(selected.kind==='weight'&&selected.index===j)});
    rect(w,640,y,180,58,'#14283f','#3d6088',{class:'node-outline'});text(w,653,y+21,`× ${fmt(weights[j])}`,'numeric');text(w,653,y+44,`= ${fmt(contributions[j])}`,'numeric');
    wire(`M 820 ${center} C 890 ${center}, 850 279, 914 279`,3,{class:'wire contribution stage-content',stroke:contributions[j]>=0?'#ffbf8f':'#70baff','stroke-width':1+8*Math.abs(contributions[j])/peak});
  }
  const sum=$('#sum-layer');sum.dataset.stage=3;sum.classList.add('stage-content');
  text(sum,886,35,'합산','svg-title');
  const b=button(sum,'절편 보기',()=>select('bias'));rect(b,877,115,150,66,'#352b24','#996d4b',{class:'node-outline'});text(b,890,139,'절편 b','svg-label');text(b,890,163,`+ ${fmt(bias)}`,'numeric');
  wire('M 952 181 L 952 238',3,{class:'wire contribution stage-content',stroke:'#ffbf8f','stroke-width':8});
  const z=button(sum,'가중합 z 보기',()=>select('sum'));z.append(el('circle',{cx:952,cy:279,r:40,fill:'#173344',stroke:'#7299b3',class:'node-outline'}));text(z,940,290,'Σ','large-number');text(sum,899,346,`z = ${fmt(logit)}`,'numeric');
  wire('M 992 279 L 1060 279',4,{class:'wire stage-content selected-wire','stroke-width':3});
  const output=$('#output-layer');output.dataset.stage=4;output.classList.add('stage-content');text(output,1060,35,'점수 출력','svg-title');text(output,1060,58,'Sigmoid → Clip','svg-label');
  const o=button(output,'시그모이드 출력 보기',()=>select('output'));rect(o,1060,224,148,110,'#193c3a','#76c6af',{class:'node-outline'});text(o,1073,249,'타이밍 점수','svg-label');text(o,1073,287,fmt(score*100,2),'large-number');text(o,1073,313,'/ 100','svg-label');
  const curve=[];for(let x=0;x<=134;x+=2){const value=1/(1+Math.exp(-((x/134)*12-6)));curve.push(`${x?'L':'M'} ${1066+x} ${429-value*57}`);}output.append(el('path',{d:curve.join(' '),fill:'none',stroke:'#8fe4d4','stroke-width':2}));
  const dotX=1066+(Math.max(-6,Math.min(6,logit))+6)/12*134;output.append(el('circle',{cx:dotX,cy:429-score*57,r:4,fill:'#fff'}));text(output,1060,457,'σ(z) = 1 / (1 + e⁻ᶻ)','svg-label');text(output,1060,512,'C로 점수 반환','svg-label');
  $('#trace-score').textContent=fmt(score*100,2);$('#trace-score').dataset.score=score;
  $('#trace-fill').style.width=score*100+'%';$('#trace-fill').style.background=score>=config.thresholds.medium?'#ffbf8f':'#8fe4d4';
  $('#trace-threshold').style.left=config.thresholds.medium*100+'%';
  $('#trace-decision').textContent=`${score>=config.thresholds.medium?'타이밍 경보 기준 이상':'타이밍 경보 기준 미만'} · 중간 민감도 ${fmt(config.thresholds.medium*100,2)} / 100`;
  $('#trace-check').textContent=trace.error.toExponential(2);$('#trace-check').dataset.error=trace.error;
  $('#trace-table').replaceChildren(...features.map((v,i)=>{const row=document.createElement('tr');for(const val of [config.featureNames[i],fmt(v,6),fmt(weights[i],6),fmt(contributions[i],6)]){const cell=document.createElement('td');cell.textContent=val;row.append(cell);}return row;}));
  $('#sum-formula').textContent=`z = (${contributions.map(v=>fmt(v,5)).join(') + (')}) + ${fmt(bias,5)} = ${fmt(logit,5)}; σ(z) = ${fmt(score,7)}`;
  showDetail();setStage(stage);
}
function showDetail(){
  const {kind,index:i}=selected;let title,body,formula;
  $('#edit-event').hidden=kind!=='event';
  if(kind==='event'){
    title=`입력 이벤트 ${i+1}`;body=`간격 ${fmt(trace.delta[i]/1000,3)} ms · ${current.actions[i]?'누름 (1)':'뗌 (0)'}. ${i===0?'창의 첫 간격은 0으로 고정합니다.':trace.core.has(i)?'가장 짧은 간격 24개에 포함됩니다.':'전체 특성에는 쓰이지만 짧은 간격 24개에는 포함되지 않습니다.'}`;
    formula=`[${fmt(trace.delta[i]/1000,3)} / 100, ${current.actions[i]}] = [${fmt(trace.tensor[i*2],6)}, ${current.actions[i]}]`;
    $('#event-ms').value=trace.delta[i]/1000;$('#event-ms').disabled=i===0;$('#event-ms-value').textContent=fmt(trace.delta[i]/1000,2);
  }else if(kind==='feature'||kind==='weight'){
    title=config.featureNames[i];body=formulas[i];formula=kind==='feature'?`x = ${fmt(trace.features[i],7)}`:`${fmt(trace.features[i],6)} × ${fmt(trace.weights[i],6)} = ${fmt(trace.features[i]*trace.weights[i],6)}`;
  }else if(kind==='bias'){title='학습한 절편';body='각 특성의 기여를 더하기 전의 기본값입니다. 모델을 학습하면서 함께 정해졌습니다.';formula=`b = ${fmt(trace.bias,7)}`;
  }else if(kind==='sum'){title='모두 더한 값 z';body='특성별 기여 5개와 절편을 더합니다. 값이 클수록 최종 타이밍 점수도 커집니다.';formula=`Σ(x × w) + b = ${fmt(trace.logit,7)}`;
  }else{title='최종 타이밍 점수';body='시그모이드를 적용한 뒤 수치 오차에 대비해 0~1 범위로 제한합니다. C에는 이 값 하나를 반환합니다.';formula=`risk_score = ${fmt(trace.score,7)}`;}
  $('#detail-title').textContent=title;$('#detail-body').textContent=body;$('#detail-formula').textContent=formula;
}
async function recompute(){
  revision++;if(busy)return;busy=true;$('.trace-result').dataset.busy='true';
  try{
    for(;;){
      const ticket=revision,delta=[...current.deltaUs];delta[0]=0;
      const tensor=new Float32Array(64);for(let i=0;i<32;i++){tensor[2*i]=delta[i]/100000;tensor[2*i+1]=current.actions[i];}
      const native=await nativeSession.run({events:new ort.Tensor('float32',tensor,[1,32,2])});
      const detail=await inspectSession.run({events:new ort.Tensor('float32',tensor,[1,32,2])});
      if(ticket!==revision)continue;
      const score=Number(native.risk_score.data[0]);const error=Math.abs(score-Number(detail.risk_score.data[0]));
      if(!Number.isFinite(score)||score<0||score>1||error>3e-6)throw new Error('Model trace mismatch');
      trace={features:Array.from(detail.features.data),weights:Array.from(detail.weights.data),bias:Number(detail.bias.data[0]),logit:Number(detail.logit.data[0]),core:new Set(Array.from(detail.core_indices.data,v=>Number(v)+1)),score,error,tensor,delta};
      render();$('#model-status').textContent='실제 ONNX 계산값';break;
    }
  }catch(error){$('#model-status').textContent='모델 계산 실패 · 새로고침해 주세요';console.error(error);}
  finally{busy=false;$('.trace-result').dataset.busy='false';}
}
function loadSample(){stop();current=structuredClone(samples[Number($('#trace-sample').value)]);selected={kind:'event',index:1};stage=4;recompute();}
$('#trace-sample').addEventListener('change',loadSample);$('#restore-sample').addEventListener('click',loadSample);
$('#event-ms').addEventListener('input',()=>{if(selected.kind!=='event'||selected.index===0)return;current.deltaUs[selected.index]=Math.round(Number($('#event-ms').value)*1000);recompute();});
for(const button of document.querySelectorAll('[data-step]'))button.addEventListener('click',()=>{stop();setStage(Number(button.dataset.step));});
$('#next-step').addEventListener('click',()=>{stop();setStage((stage+1)%5);});$('#show-all').addEventListener('click',()=>{stop();setStage(4);});
$('#play').addEventListener('click',()=>{if(timer){stop();return;}setStage(0);$('#play').textContent='일시 정지';$('#network').classList.add('playing');timer=setInterval(()=>{if(stage>=4){stop();return;}setStage(stage+1);},1600);});
window.addEventListener('pagehide',stop);
try{
  ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths=new URL('./vendor/',import.meta.url).href;
  const get=async path=>{const response=await fetch(new URL(path,import.meta.url));if(!response.ok)throw new Error('Missing asset');return response.json();};
  [config,samples]=await Promise.all([get('./model/config.json'),get('./data/examples.json')]);
  nativeSession=await ort.InferenceSession.create(new URL('./model/keyper-context-timing.onnx',import.meta.url).href,{executionProviders:['wasm']});
  inspectSession=await ort.InferenceSession.create(new URL('./model/inspector.onnx',import.meta.url).href,{executionProviders:['wasm']});
  $('#trace-sample').replaceChildren(...samples.map((s,i)=>new Option(names[i]??s.scenario,i)));
  for(const control of document.querySelectorAll('.visual-toolbar button,.visual-toolbar select,[data-step]'))control.disabled=false;
  loadSample();
}catch(error){$('#model-status').textContent='모델을 불러오지 못했습니다';console.error(error);}
