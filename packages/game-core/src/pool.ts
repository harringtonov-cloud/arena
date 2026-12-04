/** Пул объектов: переиспользование вместо создания/удаления (меньше нагрузка на сборщик мусора на телефонах). */
export class ObjectPool<T> {
  private free: T[] = [];
  private used = new Set<T>();

  constructor(
    private readonly create: () => T,
    private readonly reset: (item: T) => void,
    private readonly max: number,
  ) {}

  /** Возвращает объект или null, если достигнут лимит. */
  acquire(): T | null {
    let item = this.free.pop();
    if (item === undefined) {
      if (this.used.size >= this.max) return null;
      item = this.create();
    }
    this.used.add(item);
    return item;
  }

  release(item: T): void {
    if (!this.used.delete(item)) return;
    this.reset(item);
    this.free.push(item);
  }

  get activeCount(): number { return this.used.size; }
  get totalCount(): number { return this.used.size + this.free.length; }
}
