import * as ort from './vendor/ort.wasm.bundle.min.mjs';
import { decide, summarize } from './context.mjs';
import { createCollector } from './capture.mjs';

const one = selector => document.querySelector(selector);
const lookup = {
  short_groups_and_pauses: '입력 묶음과 짧은 대기',
  changing_rhythm: '중간에 속도가 바뀌는 입력',
  coarse_timestamps: '측정 시각이 뭉친 입력',
  combined_timing: '여러 패턴을 합친 별도 테스트',
  uneven_speed_control: '대조군 · 속도는 비슷하지만 불규칙한 입력',
  hold_repeat_control: '대조군 · 길게 누르기와 반복 입력',
};
const notices = { observe: '관찰', timing: '타이밍 경보', context: '연결·조합키 주의', combined: '복합 경보' };
const recent = {};
const requests = { live: 0, sim: 0 };
const pad = one('#pad');
const run = one('#run');
let config, samples, session, collector, inspected;

function table(target, header, rows) {
  const grid = document.createElement('table');
  const columns = grid.createTHead().insertRow();
  for (const title of header) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = title;
    columns.append(cell);
  }
  const body = grid.createTBody();
  for (const row of rows) {
    const destination = body.insertRow();
    for (const value of row) destination.insertCell().textContent = value;
  }
  target.replaceChildren(grid);
}

function inspect(kind, scroll = true) {
  const selected = recent[kind];
  if (!selected) return;
  inspected = kind;
  const { deltaUs, actions, title, score } = selected;
  one('#source').textContent = title + ' · ' + (score * 100).toFixed(2) + ' / 100';
  const chart = one('#chart');
  const max = Math.max(1, ...deltaUs);
  chart.replaceChildren(...deltaUs.map((delta, index) => {
    const bar = document.createElement('span');
    bar.style.height = Math.max(2, delta / max * 100) + '%';
    bar.title = (index + 1) + '번째 이벤트 · ' + delta + ' µs';
    return bar;
  }));
  chart.hidden = false;
  table(one('#event-table'), ['이벤트', '간격 (µs)', 'ONNX 간격 값', '누름·뗌 값'],
        deltaUs.map((delta, i) => [i + 1, delta, (delta / (1000 * config.scaleMs)).toFixed(6), actions[i]]));
  table(one('#feature-table'), ['특성', '계산값', '가중치', '점수 계산에 더해지는 값'],
        summarize(deltaUs, actions).map((value, i) => [
          config.featureNames[i], value.toFixed(5), config.coefficients[i].toFixed(5),
          (value * config.coefficients[i]).toFixed(5),
        ]).concat([['절편', '—', '—', config.intercept.toFixed(5)]]));
  if (scroll) {
    one('#raw').open = true;
    one('#explorer').scrollIntoView({ block: 'start' });
  }
}

function context() {
  return Object.fromEntries(['arrival', 'chord', 'shell', 'unique'].map(key => [key, one('#' + key).checked]));
}

function renderAlert(kind, value) {
  const notice = decide(value, config.thresholds.medium, kind === 'sim' ? context() : {});
  const alert = one('#' + kind + ' [data-alert]');
  alert.textContent = notices[notice];
  alert.dataset.level = notice;
}

function setProgress(count) {
  one('#progress').value = count;
  one('#count').textContent = count + ' / ' + config.window + '개 이벤트';
}

async function score(kind, window, title) {
  const ticket = ++requests[kind];
  const start = performance.now();
  const pane = one('#' + kind);
  const alert = pane.querySelector('[data-alert]');
  try {
    const input = new Float32Array(config.window * 2);
    for (let i = 0; i < config.window; i++) {
      input[2 * i] = window.deltaUs[i] / (1000 * config.scaleMs);
      input[2 * i + 1] = window.actions[i];
    }
    const inferenceStart = performance.now();
    const result = await session.run({ events: new ort.Tensor('float32', input, [1, config.window, 2]) });
    const elapsed = performance.now() - inferenceStart;
    if (ticket !== requests[kind]) return;
    const value = result.risk_score.data[0];
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new Error('Invalid model output');
    recent[kind] = { ...window, title, score: value };
    const displayed = (value * 100).toFixed(2);
    const meter = pane.querySelector('[data-meter]');
    pane.querySelector('[data-score]').textContent = displayed;
    pane.querySelector('[data-fill]').style.width = value * 100 + '%';
    meter.setAttribute('aria-valuenow', displayed);
    meter.removeAttribute('aria-valuetext');
    meter.dataset.raised = value >= config.thresholds.medium;
    pane.querySelector('[data-ms]').textContent = elapsed.toFixed(2);
    pane.querySelector('[data-span]').textContent = (window.deltaUs.reduce((a, b) => a + b, 0) / 1000).toFixed(1);
    renderAlert(kind, value);
    pane.querySelector('[data-inspect]').disabled = false;
    pane.querySelector('[data-e2e]').textContent = (performance.now() - start).toFixed(2);
    if (!one('#features').open && one('#chart').hidden) inspect(kind, false);
  } catch (error) {
    console.error(error);
    if (ticket === requests[kind]) {
      alert.textContent = '분석 오류';
      delete alert.dataset.level;
    }
  }
}

for (const button of document.querySelectorAll('[data-inspect]')) {
  button.addEventListener('click', () => inspect(button.dataset.inspect));
}
one('.context-options').addEventListener('change', () => {
  if (recent.sim) renderAlert('sim', recent.sim.score);
});
for (const kind of ['keydown', 'keyup']) {
  pad.addEventListener(kind, event => {
    if (!collector || !event.isTrusted || event.key === 'Tab') return;
    if (event.key === 'Escape') { if (kind === 'keydown') pad.blur(); return; }
    if (!event.ctrlKey && !event.metaKey) event.preventDefault();
    const capture = collector.add(Math.round(event.timeStamp * 1000), Number(kind === 'keydown'));
    setProgress(capture.count);
    if (capture.window) score('live', capture.window, '직접 입력');
  });
}
pad.addEventListener('blur', () => {
  collector?.clear();
  if (config) setProgress(0);
});
pad.addEventListener('click', () => pad.focus({ preventScroll: true }));
one('#reset').addEventListener('click', () => {
  collector.clear();
  setProgress(0);
  requests.live += 1;
  delete recent.live;
  for (const field of ['score', 'ms', 'e2e', 'span']) one('#live [data-' + field + ']').textContent = '—';
  const meter = one('#live [data-meter]');
  meter.setAttribute('aria-valuenow', '0');
  meter.setAttribute('aria-valuetext', '분석 대기');
  delete meter.dataset.raised;
  one('#live [data-fill]').style.width = '0%';
  const alert = one('#live [data-alert]');
  alert.textContent = '입력 대기';
  delete alert.dataset.level;
  one('[data-inspect="live"]').disabled = true;
  if (inspected === 'live') {
    if (recent.sim) inspect('sim', false);
    else {
      inspected = undefined;
      one('#source').textContent = '직접 또는 합성 입력을 테스트한 뒤 데이터 보기 버튼을 누르세요.';
      one('#chart').hidden = true;
      one('#event-table').replaceChildren();
      one('#feature-table').replaceChildren();
    }
  }
  pad.focus({ preventScroll: true });
});
run.addEventListener('click', async () => {
  run.disabled = true;
  const sample = samples[Number(one('#samples').value)];
  try { await score('sim', sample, lookup[sample.scenario]); }
  finally { run.disabled = false; }
});

try {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = new URL('./vendor/', import.meta.url).href;
  const get = async path => {
    const response = await fetch(path);
    if (!response.ok) throw new Error('Asset unavailable: ' + path);
    return response.json();
  };
  [config, samples, session] = await Promise.all([
    get('./model/config.json'), get('./data/examples.json'),
    ort.InferenceSession.create(new URL('./model/keyper-context-timing.onnx', import.meta.url).href,
                                { executionProviders: ['wasm'] }),
  ]);
  const warm = new ort.Tensor('float32', new Float32Array(config.window * 2), [1, config.window, 2]);
  await session.run({ events: warm });
  collector = createCollector({ windowSize: config.window, stride: config.stride, maxGapUs: config.maxGapUs });
  one('#progress').max = config.window;
  setProgress(0);
  one('#samples').replaceChildren(...samples.map((sample, index) => new Option(lookup[sample.scenario], index)));
  one('#samples').disabled = false;
  one('#reset').disabled = false;
  run.disabled = false;
  one('#status').textContent = 'ONNX Runtime 준비됨';
  const cutoff = config.thresholds.medium * 100;
  one('#threshold').textContent = '중간 민감도 · 경보 기준 ' + cutoff.toFixed(2);
  for (const marker of document.querySelectorAll('[data-marker]')) marker.style.left = cutoff + '%';
} catch (error) {
  console.error(error);
  one('#status').textContent = '모델 초기화 실패';
}
