const NICE_STEPS = [1, 2, 2.5, 5, 10];

// Evenly spaced, round axis ticks that always include zero (bars grow from it).
// Values are in cents; steps are at least R$ 1 (100 cents).
export function zeroBasedTicks(values: readonly number[], targetCount = 5): number[] {
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const step = niceStep((max - min) / (targetCount - 1));
  const ticks: number[] = [];
  for (let tick = Math.floor(min / step) * step; tick <= Math.ceil(max / step) * step; tick += step) ticks.push(tick);
  return ticks;
}

function niceStep(raw: number): number {
  if (raw <= 100) return 100;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const factor = NICE_STEPS.find((n) => n * magnitude >= raw) ?? 10;
  return factor * magnitude;
}
