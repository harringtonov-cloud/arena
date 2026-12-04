import type { LaneId, TeamId, Vec2 } from '@legends/shared';
import { pointAtDistance, polylineLength } from './geometry';

export interface Minion { id: number; team: TeamId; lane: LaneId; dist: number; pos: Vec2 }
export interface MinionOptions { speed: number; waveEvery: number; count: number; spacing: number }

/** Волны миньонов идут по линиям к базе врага. Бой с ними — Фаза 4. Путь команды 1 — это путь команды 0 в обратном порядке. */
export class MinionSim {
  private list: Minion[] = [];
  private nextId = 1;
  private timer = 0;
  private readonly paths: Record<TeamId, Record<LaneId, Vec2[]>>;
  private readonly lengths: Record<LaneId, number>;

  constructor(lanes: Record<LaneId, readonly Vec2[]>, private readonly opts: MinionOptions = { speed: 3.5, waveEvery: 30, count: 3, spacing: 2.5 }) {
    const rev = (p: readonly Vec2[]) => [...p].reverse();
    this.paths = {
      0: { top: [...lanes.top], mid: [...lanes.mid], bottom: [...lanes.bottom] },
      1: { top: rev(lanes.top), mid: rev(lanes.mid), bottom: rev(lanes.bottom) },
    };
    this.lengths = { top: polylineLength(lanes.top), mid: polylineLength(lanes.mid), bottom: polylineLength(lanes.bottom) };
  }

  get all(): readonly Minion[] { return this.list; }

  step(dt: number): void {
    this.timer -= dt;
    if (this.timer <= 0) { this.spawnWave(); this.timer += this.opts.waveEvery; }
    for (const m of this.list) {
      m.dist += this.opts.speed * dt;
      m.pos = pointAtDistance(this.paths[m.team][m.lane], m.dist);
    }
    this.list = this.list.filter((m) => m.dist < this.lengths[m.lane]);
  }

  private spawnWave(): void {
    for (const team of [0, 1] as const) {
      for (const lane of ['top', 'mid', 'bottom'] as const) {
        for (let i = 0; i < this.opts.count; i++) {
          const dist = i * this.opts.spacing;
          this.list.push({ id: this.nextId++, team, lane, dist, pos: pointAtDistance(this.paths[team][lane], dist) });
        }
      }
    }
  }
}
