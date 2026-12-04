export type QualityLevel = 'low' | 'medium' | 'high';
export interface QualityPreset {
  shadowMapSize: number; // 0 — тени выключены
  particleLimit: number;
  maxPixelRatio: number;
  antialias: boolean;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: { shadowMapSize: 0, particleLimit: 40, maxPixelRatio: 1, antialias: false },
  medium: { shadowMapSize: 1024, particleLimit: 120, maxPixelRatio: 1.5, antialias: false },
  high: { shadowMapSize: 2048, particleLimit: 300, maxPixelRatio: 2, antialias: true },
};
const ORDER: QualityLevel[] = ['low', 'medium', 'high'];

/** Автоснижение качества: если средний FPS за окно ниже порога — уровень падает на ступень. Автоматически вверх не поднимается. */
export class QualityController {
  private samples: number[] = [];
  private cooldown = 0;

  constructor(
    public level: QualityLevel,
    private readonly minFps = 40,
    private readonly windowFrames = 90,
    private readonly cooldownFrames = 120,
  ) {}

  /** frameMs — длительность кадра. Возвращает новый уровень, если он понизился. */
  sample(frameMs: number): QualityLevel | null {
    if (this.cooldown > 0) { this.cooldown--; return null; }
    if (!(frameMs > 0)) return null;
    this.samples.push(frameMs);
    if (this.samples.length < this.windowFrames) return null;
    const avgMs = this.samples.reduce((a, b) => a + b, 0) / this.samples.length;
    this.samples = [];
    if (1000 / avgMs >= this.minFps) return null;
    const i = ORDER.indexOf(this.level);
    if (i <= 0) return null;
    this.level = ORDER[i - 1]!;
    this.cooldown = this.cooldownFrames;
    return this.level;
  }
}

/** Стартовое качество по грубым признакам устройства. Идентичную производительность на всех устройствах не обещаем. */
export function pickInitialQuality(hints: { mobile: boolean; cores: number; memoryGb?: number }): QualityLevel {
  if (hints.mobile) return hints.cores >= 8 && (hints.memoryGb ?? 4) >= 6 ? 'medium' : 'low';
  return hints.cores >= 8 ? 'high' : 'medium';
}
