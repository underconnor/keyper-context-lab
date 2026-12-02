export function decide(score, threshold, evidence) {
  const timing = Number.isFinite(score) && score >= threshold && score <= 1;
  if (evidence.unique && evidence.shell && evidence.chord && (evidence.arrival || timing)) return 'combined';
  if (evidence.arrival && evidence.chord) return 'context';
  return timing ? 'timing' : 'observe';
}

export function summarize(deltaUs, actions) {
  const raw = deltaUs.slice(1).map(value => value / 1000);
  const clipped = raw.map(value => Math.min(value, 60));
  const core = [...raw].sort((a, b) => a - b).slice(0, 24);
  const mean = values => values.reduce((total, value) => total + value, 0) / values.length;
  function relativeVariation(values) {
    const center = mean(values);
    const variance = mean(values.map(value => (value - center) ** 2));
    return Math.sqrt(variance) / Math.max(center, 0.2);
  }
  return [Math.log1p(mean(raw)), relativeVariation(clipped), Math.abs(mean(actions) - 0.5),
          Math.log1p(mean(core)), relativeVariation(core)];
}
