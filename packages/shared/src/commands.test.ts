import { describe, it, expect } from 'vitest';
import { parseClientCommand } from './commands';

describe('parseClientCommand', () => {
  it('принимает корректное движение', () => {
    expect(parseClientCommand({ type: 'move', seq: 1, target: { x: 10, y: 20 } })).toEqual({ type: 'move', seq: 1, target: { x: 10, y: 20 } });
  });
  it('отклоняет точку за пределами карты', () => {
    expect(parseClientCommand({ type: 'move', seq: 1, target: { x: 9999, y: 20 } })).toBeNull();
  });
  it('отклоняет NaN и Infinity', () => {
    expect(parseClientCommand({ type: 'move', seq: 1, target: { x: NaN, y: 1 } })).toBeNull();
    expect(parseClientCommand({ type: 'move', seq: 1, target: { x: Infinity, y: 1 } })).toBeNull();
  });
  it('отклоняет неизвестный тип и мусор', () => {
    expect(parseClientCommand({ type: 'give-gold', seq: 1 })).toBeNull();
    expect(parseClientCommand(null)).toBeNull();
    expect(parseClientCommand('move')).toBeNull();
    expect(parseClientCommand({ type: 'stop' })).toBeNull();
  });
  it('проверяет слот способности', () => {
    expect(parseClientCommand({ type: 'cast', seq: 2, slot: 3 })).toEqual({ type: 'cast', seq: 2, slot: 3 });
    expect(parseClientCommand({ type: 'cast', seq: 2, slot: 4 })).toBeNull();
    expect(parseClientCommand({ type: 'cast', seq: 2, slot: 1.5 })).toBeNull();
  });
  it('moveDir: нормализует длину >1 и отклоняет мусор', () => {
    expect(parseClientCommand({ type: 'moveDir', seq: 1, x: 1, y: 1 })).toMatchObject({ type: 'moveDir' });
    const c = parseClientCommand({ type: 'moveDir', seq: 1, x: 1, y: 1 });
    expect(c && c.type === 'moveDir' && Math.hypot(c.x, c.y)).toBeCloseTo(1);
    expect(parseClientCommand({ type: 'moveDir', seq: 1, x: 5, y: 0 })).toBeNull();
    expect(parseClientCommand({ type: 'moveDir', seq: 1, x: NaN, y: 0 })).toBeNull();
  });
  it('learn: слот 0..3', () => {
    expect(parseClientCommand({ type: 'learn', seq: 1, slot: 3 })).toEqual({ type: 'learn', seq: 1, slot: 3 });
    expect(parseClientCommand({ type: 'learn', seq: 1, slot: 4 })).toBeNull();
  });
  it('buy и sell проверяются', () => {
    expect(parseClientCommand({ type: 'buy', seq: 1, itemId: 'iron_blade' })).toEqual({ type: 'buy', seq: 1, itemId: 'iron_blade' });
    expect(parseClientCommand({ type: 'buy', seq: 1, itemId: '../x' })).toBeNull();
    expect(parseClientCommand({ type: 'buy', seq: 1, itemId: 5 })).toBeNull();
    expect(parseClientCommand({ type: 'sell', seq: 1, slot: 5 })).not.toBeNull();
    expect(parseClientCommand({ type: 'sell', seq: 1, slot: 6 })).toBeNull();
  });
});
