import { MAP_SIZE, type LaneId, type TeamId, type Vec2 } from '@legends/shared';
import { createRng, distToPolyline, pointAtDistance, polylineLength, type Circle } from '@legends/game-core';

export interface LaneDef { id: LaneId; path: Vec2[] }
export interface TowerDef { id: string; team: TeamId; lane: LaneId; tier: 1 | 2 | 3; pos: Vec2 }
export interface CampDef { id: string; kind: 'small' | 'big'; pos: Vec2 }
export interface MapDef {
  size: typeof MAP_SIZE;
  laneWidth: number;
  lanes: LaneDef[];
  towers: TowerDef[];
  cores: [Vec2, Vec2];
  spawns: [Vec2[], Vec2[]];
  camps: CampDef[];
  trees: Circle[];
  obstacles: Circle[];
}

const W = MAP_SIZE.width, H = MAP_SIZE.height;
const mirror = (p: Vec2): Vec2 => ({ x: W - p.x, y: H - p.y });
const LANE_WIDTH = 9;
const TOWER_R = 1.5, CORE_R = 4, TREE_R = 1.2;

/** Оригинальная карта: 3 линии, 2 базы в противоположных углах, джунгли с нейтралами. Симметрична поворотом на 180°. */
function buildMap(): MapDef {
  const lanes: LaneDef[] = [
    { id: 'top', path: [{ x: 22, y: 178 }, { x: 22, y: 22 }, { x: 178, y: 22 }] },
    { id: 'mid', path: [{ x: 22, y: 178 }, { x: 178, y: 22 }] },
    { id: 'bottom', path: [{ x: 22, y: 178 }, { x: 178, y: 178 }, { x: 178, y: 22 }] },
  ];

  const towers: TowerDef[] = [];
  const tierFrac: [1 | 2 | 3, number][] = [[3, 0.15], [2, 0.28], [1, 0.4]]; // доля пути от своей базы
  for (const lane of lanes) {
    const L = polylineLength(lane.path);
    for (const [tier, f] of tierFrac) {
      towers.push({ id: `t0-${lane.id}-${tier}`, team: 0, lane: lane.id, tier, pos: pointAtDistance(lane.path, L * f) });
      towers.push({ id: `t1-${lane.id}-${tier}`, team: 1, lane: lane.id, tier, pos: pointAtDistance(lane.path, L * (1 - f)) });
    }
  }

  const core0: Vec2 = { x: 16, y: 184 };
  const cores: [Vec2, Vec2] = [core0, mirror(core0)];
  const spawn0: Vec2[] = [0, 1, 2, 3, 4].map((i) => ({ x: 8 + i * 4, y: 192 }));
  const spawns: [Vec2[], Vec2[]] = [spawn0, spawn0.map(mirror)];

  const campBase: [string, CampDef['kind'], Vec2][] = [
    ['c1', 'small', { x: 60, y: 110 }], ['c2', 'big', { x: 100, y: 150 }], ['c3', 'small', { x: 40, y: 135 }], ['c4', 'big', { x: 35, y: 85 }],
  ];
  const camps: CampDef[] = [];
  for (const [id, kind, pos] of campBase) {
    camps.push({ id: `${id}a`, kind, pos }, { id: `${id}b`, kind, pos: mirror(pos) });
  }

  // Деревья: детерминированно, в одной половине карты и зеркально во второй — карта справедлива для обеих команд.
  const rng = createRng(20260101);
  const fixed: Vec2[] = [...towers.map((t) => t.pos), ...cores, ...spawn0, ...spawns[1], ...camps.map((c) => c.pos)];
  const half: Vec2[] = [];
  let guard = 0;
  while (half.length < 30 && guard++ < 5000) {
    const p = { x: 6 + rng() * (W - 12), y: 6 + rng() * (H - 12) };
    if (p.x + p.y > 188) continue;
    if (lanes.some((l) => distToPolyline(p, l.path) < LANE_WIDTH / 2 + 3)) continue;
    if (fixed.some((f) => Math.hypot(f.x - p.x, f.y - p.y) < 9)) continue;
    if (Math.hypot(cores[0].x - p.x, cores[0].y - p.y) < 20) continue;
    if (half.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 5)) continue;
    half.push(p);
  }
  const trees: Circle[] = [...half, ...half.map(mirror)].map((p) => ({ ...p, r: TREE_R }));

  const obstacles: Circle[] = [
    ...towers.map((t) => ({ ...t.pos, r: TOWER_R })),
    ...cores.map((c) => ({ ...c, r: CORE_R })),
    ...trees,
  ];
  return { size: MAP_SIZE, laneWidth: LANE_WIDTH, lanes, towers, cores, spawns, camps, trees, obstacles };
}

export const GAME_MAP: MapDef = buildMap();
