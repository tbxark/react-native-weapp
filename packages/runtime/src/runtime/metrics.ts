const enabled = typeof __RN_WEAPP_METRICS__ !== 'undefined' && __RN_WEAPP_METRICS__;

export function metricObserver() {
  if (!enabled || typeof wx === 'undefined') return;
  try {
    const observer = wx.__rnWeappMetrics;
    return typeof observer === 'function' ? observer : undefined;
  } catch {}
}

export function metricTime() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

export function metricBytes(value: any) {
  let count = 0;
  for (const character of JSON.stringify(value)) {
    const code = character.codePointAt(0)!;
    count += code <= 0x7f ? 1 : code <= 0x7ff ? 2 : code <= 0xffff ? 3 : 4;
  }
  return count;
}

export function emitMetric(observer: any, record: any) {
  void Promise.resolve()
    .then(() => observer(record))
    .catch(() => {});
}
