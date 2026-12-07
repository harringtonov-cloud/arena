import { describe, it, expect } from 'vitest';
import { AttemptLimiter } from './ratelimit';

describe('AttemptLimiter', () => {
  it('блокирует после лимита и освобождает после окна; ключи независимы', () => {
    const l = new AttemptLimiter(3, 1000);
    expect([l.take('a', 0), l.take('a', 1), l.take('a', 2), l.take('a', 3)]).toEqual([true, true, true, false]);
    expect(l.take('b', 3)).toBe(true);
    expect(l.take('a', 1500)).toBe(true);
  });
});
