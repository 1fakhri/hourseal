// Test-only: ratio bounds for ReDoS checks, so a slow or loaded machine does not fail a wall-clock limit.
// An adversarial input must take less than max(50 x the time of benign input of the same length, 1000 ms):
// catastrophic backtracking is orders of magnitude over that, machine load is not.
export function timeMs(fn: () => void): number {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
}

export function adversarialBound(benign: () => void): number {
  benign(); // warm up
  return Math.max(50 * timeMs(benign), 1000);
}
