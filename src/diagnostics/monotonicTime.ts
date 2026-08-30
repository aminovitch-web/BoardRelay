export function createMonotonicClock(source: () => number): () => number {
  let lastNowMs = 0;
  return () => {
    const sampledNowMs = source();
    if (Number.isFinite(sampledNowMs)) {
      lastNowMs = Math.max(lastNowMs, sampledNowMs, 0);
    }
    return lastNowMs;
  };
}

const browserPerformance = globalThis.performance;
const systemTimeSource = browserPerformance === undefined
  ? (): number => Date.now()
  : (): number => browserPerformance.now();

export const monotonicNow = createMonotonicClock(systemTimeSource);
