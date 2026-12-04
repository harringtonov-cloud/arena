/** Фиксированный шаг симуляции. Результат не зависит от частоты вызовов update (таймер телефона, вкладка в фоне). */
export class FixedStepLoop {
  private acc = 0;
  private last: number | null = null;
  tick = 0;

  constructor(
    private readonly hz: number,
    private readonly step: (tick: number) => void,
    private readonly maxStepsPerUpdate = 5,
  ) {}

  /** now — время в миллисекундах. Возвращает число выполненных шагов. */
  update(now: number): number {
    const stepMs = 1000 / this.hz;
    if (this.last === null) this.last = now;
    this.acc += Math.min(now - this.last, stepMs * this.maxStepsPerUpdate);
    this.last = now;
    let n = 0;
    while (this.acc >= stepMs - 1e-9 && n < this.maxStepsPerUpdate) {
      this.acc -= stepMs;
      this.tick++;
      this.step(this.tick);
      n++;
    }
    return n;
  }
}
