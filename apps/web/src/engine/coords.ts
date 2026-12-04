import { MAP_SIZE, type Vec2 } from '@legends/shared';

/** Игровая карта (0..200) -> мировые координаты Babylon (центр карты в нуле, y игры -> z мира). */
export const mapToWorld = (p: Vec2): { x: number; z: number } => ({ x: p.x - MAP_SIZE.width / 2, z: p.y - MAP_SIZE.height / 2 });
export const worldToMap = (x: number, z: number): Vec2 => ({ x: x + MAP_SIZE.width / 2, y: z + MAP_SIZE.height / 2 });
export const clampToMap = (p: Vec2): Vec2 => ({
  x: Math.min(MAP_SIZE.width, Math.max(0, p.x)),
  y: Math.min(MAP_SIZE.height, Math.max(0, p.y)),
});

/** Экранное направление (x вправо, y вверх) -> направление на карте. Камера смотрит под углом 45°. */
export function screenToMapDir(sx: number, sy: number): Vec2 {
  const k = Math.SQRT1_2;
  return { x: (sx - sy) * k, y: (sx + sy) * k };
}
