export function createCollector({ windowSize, stride, maxGapUs }) {
  const events = [];

  return {
    clear() {
      events.length = 0;
    },
    add(timestampUs, action) {
      const previous = events.at(-1);
      const reset = previous !== undefined && (
        timestampUs < previous.timestampUs || timestampUs - previous.timestampUs > maxGapUs
      );
      if (reset) events.length = 0;
      events.push({ timestampUs, action });
      if (events.length < windowSize) return { count: events.length, reset, window: null };

      const window = {
        deltaUs: events.map((event, i) => i === 0 ? 0 : event.timestampUs - events[i - 1].timestampUs),
        actions: events.map(event => event.action),
        spanMs: (events.at(-1).timestampUs - events[0].timestampUs) / 1000,
      };
      events.splice(0, stride);
      return { count: events.length, reset, window };
    },
  };
}
