export interface AnalyserTexture {
  readonly energy: number;
  readonly brine: number;
  readonly dust: number;
  readonly breath: number;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function textureFromAnalyser(samples: readonly number[]): AnalyserTexture {
  if (!samples.length) return { energy: 0, brine: 0, dust: 0, breath: 0 };
  const normalized = samples.map((sample) => clamp(sample / 255));
  const energy = normalized.reduce((sum, value) => sum + value, 0) / normalized.length;
  const low = normalized.slice(0, Math.max(1, Math.ceil(normalized.length / 3)));
  const high = normalized.slice(Math.floor(normalized.length * 2 / 3));
  return {
    energy: clamp(energy),
    brine: clamp(low.reduce((sum, value) => sum + value, 0) / low.length),
    dust: clamp(high.reduce((sum, value) => sum + value, 0) / high.length),
    breath: clamp(Math.sqrt(energy)),
  };
}
