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
});
