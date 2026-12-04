import { describe, it, expect } from 'vitest';
import { ObjectPool } from './pool';

describe('ObjectPool', () => {
  it('переиспользует освобождённые объекты', () => {
    let created = 0;
    const p = new ObjectPool(() => ({ id: ++created }), () => {}, 10);
    const a = p.acquire()!;
    p.release(a);
    expect(p.acquire()).toBe(a);
    expect(created).toBe(1);
  });
  it('не превышает лимит', () => {
    const p = new ObjectPool(() => ({}), () => {}, 2);
    expect(p.acquire()).not.toBeNull();
    expect(p.acquire()).not.toBeNull();
    expect(p.acquire()).toBeNull();
    expect(p.activeCount).toBe(2);
  });
  it('сбрасывает объект при возврате и игнорирует чужие/повторные возвраты', () => {
    let resets = 0;
    const p = new ObjectPool(() => ({}), () => { resets++; }, 2);
    const a = p.acquire()!;
    p.release(a); p.release(a); p.release({});
    expect(resets).toBe(1);
    expect(p.totalCount).toBe(1);
  });
});
