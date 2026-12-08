import {
  Engine, Scene, ArcRotateCamera, Vector3, HemisphericLight, DirectionalLight, ShadowGenerator,
  MeshBuilder, StandardMaterial, Color3, Color4, type Mesh,
} from '@babylonjs/core';
import { TICK_RATE, type ClientCommand, type HeroRole, type TeamId, type Vec2 } from '@legends/shared';
import { FixedStepLoop, MatchSim, ObjectPool, stepMovement, xpToNext, DT, type HeroSlot, type Unit, type UnitKind } from '@legends/game-core';
import { Interpolator, ServerClock, applySnapshot, reconcile, tuplePos, type Snapshot, type StartInfo } from '@legends/networking';
import { GAME_MAP, HEROES, ITEMS } from '@legends/game-data';
import { colors } from '@legends/ui';
import { mapToWorld, worldToMap, clampToMap } from './coords';
import { QUALITY_PRESETS, QualityController, type QualityLevel } from './quality';
import { buildMapMeshes, TEAM_COLOR } from './mapBuilder';

const ROLE_COLOR: Record<HeroRole, string> = {
  tank: '#4c6fff', fighter: '#e5484d', assassin: '#9b59ff', mage: '#34d6e8', marksman: '#d4a73a', support: '#4ade80',
};
const hex = (c: string) => Color3.FromHexString(c);
const DEFS = Object.fromEntries(HEROES.map((h) => [h.id, h]));
const LOCAL_OWNER = 0; // владелец героя игрока в локальной симуляции

/** Подключение к серверу (онлайн-режим). */
export interface OnlineLink {
  slots: StartInfo['slots']; owner: number;
  drain(): Snapshot[]; send(cmd: ClientCommand): void; close(): void; status(): 'ok' | 'reconnecting' | 'lost';
  chat?: { log(): ChatLine[]; send(text: string, scope: 'team' | 'all'): void };
}
export interface ChatLine { from: string; team: number; scope: 'team' | 'all'; text: string; system?: boolean }

export interface UnitView { id: number; x: number; y: number; team: number; kind: UnitKind; alive: boolean }
export interface AbilityView { name: string; rank: number; maxRank: number; cd: number; cdTotal: number; mana: number; ready: boolean; canLearn: boolean }
export interface MeView {
  alive: boolean; respawnIn: number; hp: number; mhp: number; mana: number; mmana: number; shield: number;
  level: number; xp: number; xpNext: number; gold: number; skillPoints: number; kills: number; deaths: number;
  heroName: string; nick: string; abilities: AbilityView[]; passive: string;
  items: string[]; canShop: boolean; prices: Record<string, number>;
}
export interface ViewStats {
  quality: QualityLevel; fps: number; shadows: boolean; particles: number; webgl2: boolean;
  hero: Vec2; minions: { x: number; y: number; team: TeamId }[]; units: UnitView[];
  me: MeView; winner: TeamId | null; time: number; feed: string[]; towersDown: [number, number];
  online: boolean; humans: number; net: 'local' | 'ok' | 'reconnecting' | 'lost';
}
export interface GameView {
  command(cmd: ClientCommand): boolean;
  /** Применить умение; aim не задан — автоприцел (удобно на телефоне). */
  cast(slot: number, aim?: Vec2): boolean;
  setQuality(level: QualityLevel): void;
  pickGround(clientX: number, clientY: number): Vec2 | null;
  /** id вражеского юнита под пальцем/курсором или null. */
  pickEnemy(clientX: number, clientY: number): number | null;
  stats(): ViewStats;
  /** Чат матча (только онлайн). */
  chat: OnlineLink['chat'] | null;
  dispose(): void;
}
export interface ViewOptions { canvas: HTMLCanvasElement; heroId: string; quality: QualityLevel; onQuality?: (q: QualityLevel) => void; online?: OnlineLink }

function buildSlots(playerHero: string): HeroSlot[] {
  const others = HEROES.filter((h) => h.id !== playerHero).map((h) => h.id);
  const slots: HeroSlot[] = [{ heroId: playerHero, team: 0, owner: LOCAL_OWNER, name: 'Вы' }];
  others.forEach((id, i) => slots.push({ heroId: id, team: (i < 4 ? 0 : 1) as TeamId, owner: null, name: DEFS[id]!.name }));
  return slots;
}

/** 3D-сцена, отображающая MatchSim. Симуляция локальная (демо с ботами); тот же код считает матч на сервере в Фазе 5. */
export function createGameView(opts: ViewOptions): GameView {
  const engine = new Engine(opts.canvas, QUALITY_PRESETS[opts.quality].antialias, { stencil: false, powerPreference: 'high-performance' }, true);
  const scene = new Scene(engine);
  scene.clearColor = Color4.FromHexString(colors.navy + 'ff');

  const camera = new ArcRotateCamera('cam', -Math.PI / 4, 0.95, 38, Vector3.Zero(), scene);
  camera.lowerRadiusLimit = camera.upperRadiusLimit = 38;
  camera.lowerBetaLimit = camera.upperBetaLimit = 0.95;
  camera.fov = 0.6;

  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.6; hemi.groundColor = hex(colors.navyLight);
  const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, -0.35), scene);
  sun.position = new Vector3(40, 80, 30); sun.intensity = 0.95; sun.shadowMinZ = 1; sun.shadowMaxZ = 160;

  const { ground, casters, towerParts, coreParts } = buildMapMeshes(scene, GAME_MAP);
  const online = opts.online;
  const PLAYER = online ? online.owner : LOCAL_OWNER;
  const sim = new MatchSim(GAME_MAP, DEFS, online ? online.slots.map((x) => ({ heroId: x.heroId, team: x.team, owner: x.owner, name: x.name })) : buildSlots(opts.heroId), ITEMS);
  const me = (): Unit => sim.heroOf(PLAYER)!;
  let seq = 0;

  // Башни и ядра: привязываем меши к юнитам, чтобы по ним можно было кликать и скрывать разрушенные.
  const staticParts = new Map<number, Mesh[]>();
  for (const u of sim.units) {
    const parts = u.kind === 'tower' ? towerParts.get(u.towerId!) : u.kind === 'core' ? [coreParts[u.team as 0]!] : undefined;
    if (!parts) continue;
    staticParts.set(u.id, parts);
    for (const m of parts) { m.metadata = { uid: u.id }; m.isPickable = true; }
  }

  // Динамические меши: герои, миньоны, нейтралы.
  const heroMats = new Map<string, StandardMaterial>();
  const heroMat = (role: HeroRole, team: number) => {
    const k = `${role}${team}`;
    let m = heroMats.get(k);
    if (!m) { m = new StandardMaterial(`hm${k}`, scene); m.diffuseColor = hex(ROLE_COLOR[role]); m.emissiveColor = hex(TEAM_COLOR[team as 0] ?? '#888').scale(0.35); heroMats.set(k, m); }
    return m;
  };
  const minionMats = ([0, 1] as const).map((t) => { const m = new StandardMaterial(`minion${t}`, scene); m.diffuseColor = hex(TEAM_COLOR[t]); m.emissiveColor = hex(TEAM_COLOR[t]).scale(0.3); return m; });
  const neutralMat = new StandardMaterial('neutralMat', scene); neutralMat.diffuseColor = hex('#a16207');
  const barBg = new StandardMaterial('barBg', scene); barBg.emissiveColor = hex('#1b1b22'); barBg.disableLighting = true; barBg.backFaceCulling = false;
  const barFg = ([0, 1, 2] as const).map((t) => { const m = new StandardMaterial(`barFg${t}`, scene); m.emissiveColor = hex(t === 0 ? '#3b82f6' : t === 1 ? '#ef4444' : '#f59e0b'); m.disableLighting = true; m.backFaceCulling = false; return m; });

  interface Vis { mesh: Mesh | null; bg: Mesh; fg: Mesh }
  const vis = new Map<number, Vis>();
  const makeVis = (u: Unit): Vis => {
    let mesh: Mesh | null = null;
    if (u.kind === 'hero') {
      mesh = MeshBuilder.CreateCapsule(`hero${u.id}`, { height: 2.4, radius: 0.6 }, scene);
      mesh.material = heroMat(DEFS[u.heroId!]!.role, u.team);
    } else if (u.kind === 'minion') {
      mesh = MeshBuilder.CreateBox(`min${u.id}`, { size: 1.1 }, scene); mesh.material = minionMats[u.team as 0]!;
    } else if (u.kind === 'neutral') {
      mesh = MeshBuilder.CreateSphere(`neu${u.id}`, { diameter: u.radius * 2, segments: 8 }, scene); mesh.material = neutralMat;
    }
    if (mesh) { mesh.metadata = { uid: u.id }; mesh.isPickable = true; }
    const w = u.kind === 'core' ? 6 : u.kind === 'tower' ? 3.5 : u.kind === 'hero' ? 2.6 : 1.8;
    const bg = MeshBuilder.CreatePlane(`bg${u.id}`, { width: w, height: 0.3 }, scene); bg.material = barBg; bg.billboardMode = 7; bg.isPickable = false;
    const fg = MeshBuilder.CreatePlane(`fg${u.id}`, { width: w, height: 0.3 }, scene); fg.material = barFg[u.team as 0]!; fg.billboardMode = 7; fg.isPickable = false;
    return { mesh, bg, fg };
  };

  let shadow: ShadowGenerator | null = null;
  const applyShadows = (size: number) => {
    shadow?.dispose(); shadow = null; ground.receiveShadows = false;
    if (size <= 0) return;
    shadow = new ShadowGenerator(size, sun);
    shadow.useBlurExponentialShadowMap = true; shadow.blurKernel = 8;
    for (const c of casters) shadow.addShadowCaster(c);
    for (const v of vis.values()) if (v.mesh) shadow.addShadowCaster(v.mesh);
    ground.receiveShadows = true;
  };

  // Пул частиц (лимит из пресета качества).
  const fxMat = new StandardMaterial('fxMat', scene);
  fxMat.emissiveColor = hex(colors.gold); fxMat.disableLighting = true;
  interface Particle { mesh: Mesh; vx: number; vy: number; vz: number; life: number }
  const live: Particle[] = [];
  let pool: ObjectPool<Particle>;
  const buildPool = (limit: number) => {
    live.splice(0).forEach((p) => p.mesh.dispose());
    pool = new ObjectPool<Particle>(
      () => { const mesh = MeshBuilder.CreateSphere('fx', { diameter: 0.35, segments: 4 }, scene); mesh.material = fxMat; mesh.isPickable = false; return { mesh, vx: 0, vy: 0, vz: 0, life: 0 }; },
      (p) => p.mesh.setEnabled(false), limit);
  };
  const burst = (at: Vec2, n = 8, speed = 6) => {
    const w = mapToWorld(at);
    for (let i = 0; i < n; i++) {
      const p = pool.acquire();
      if (!p) return;
      const a = (i / n) * Math.PI * 2;
      p.vx = Math.cos(a) * speed; p.vz = Math.sin(a) * speed; p.vy = 4 + (i % 3); p.life = 0.5;
      p.mesh.position.set(w.x, 1, w.z); p.mesh.setEnabled(true); live.push(p);
    }
  };

  const quality = new QualityController(opts.quality);
  const applyQuality = (level: QualityLevel) => {
    const q = QUALITY_PRESETS[level];
    quality.level = level;
    engine.setHardwareScalingLevel(1 / Math.min(q.maxPixelRatio, window.devicePixelRatio || 1));
    applyShadows(q.shadowMapSize);
    buildPool(q.particleLimit);
  };
  applyQuality(opts.quality);

  const feed: string[] = [];
  const handleEvents = () => {
    let fx = 0;
    for (const e of sim.drainEvents()) {
      if (e.t === 'kill' && (e.victimKind === 'hero' || e.victimKind === 'tower' || e.victimKind === 'core')) {
        feed.push(`${e.killer} ▸ ${e.victim}`); if (feed.length > 5) feed.shift();
      } else if (e.t === 'cast' && fx < 3) { burst({ x: e.aimX, y: e.aimY }, 14, 8); fx++; }
      else if (e.t === 'damage' && fx < 6 && (e.kind === 'hero')) { burst({ x: e.x, y: e.y }, 4, 4); fx++; }
      else if (e.t === 'levelup' && e.id === me().id) { feed.push('Новый уровень!'); if (feed.length > 5) feed.shift(); }
    }
  };

  // ---- онлайн: интерполяция чужих, предсказание своего героя
  const interp = new Interpolator();
  const clock = new ServerClock();
  let pred: Vec2 | null = null;
  let chasing = false; // сервер ведёт героя к цели атаки — предсказывать нечем
  let gotSnapshot = false;
  const predictStep = () => {
    const h = me();
    if (!h.alive || chasing || sim.stunned(h) || !pred) return;
    pred = stepMovement(pred, { dir: h.moveDir, target: h.moveTarget }, h.speed, DT, h.radius, sim.world);
    if (h.moveTarget && Math.hypot(pred.x - h.moveTarget.x, pred.y - h.moveTarget.y) < 0.1) h.moveTarget = null;
  };
  const onlineFrame = () => {
    if (!online) return;
    for (const sn of online.drain()) {
      applySnapshot(sim, sn); interp.push(sn); clock.observe(sn.time, performance.now()); gotSnapshot = true;
      const h = me(); const t = sn.units.find((u) => u[0] === h.id);
      if (t) pred = pred && h.alive && !chasing ? reconcile(pred, tuplePos(t)) : tuplePos(t);
      if (!h.alive) pred = null;
    }
    if (!gotSnapshot) return;
    const rt = clock.now(performance.now()) - interp.delay;
    const h = me();
    for (const u of sim.units) if (u.id !== h.id) { const p = interp.sample(u.id, rt); if (p) u.pos = p; }
    if (!h.alive || chasing || sim.stunned(h) || !pred) { const p = interp.sample(h.id, rt); if (p) h.pos = p; if (!h.alive) pred = null; else if (p) pred = { ...p }; }
    else h.pos = { ...pred };
  };
  const loop = new FixedStepLoop(TICK_RATE, () => { if (online) predictStep(); else sim.step(); });

  const syncVisuals = () => {
    for (const u of sim.units) {
      if (u.kind === 'tower' || u.kind === 'core') {
        const parts = staticParts.get(u.id);
        if (parts) for (const m of parts) m.setEnabled(u.alive);
      }
      let v = vis.get(u.id);
      if (!v) { v = makeVis(u); vis.set(u.id, v); if (v.mesh && shadow) shadow.addShadowCaster(v.mesh); }
      const w = mapToWorld(u.pos);
      if (v.mesh) {
        v.mesh.setEnabled(u.alive);
        const h = u.kind === 'hero' ? 1.2 : u.kind === 'minion' ? 0.6 : u.radius;
        v.mesh.position.set(w.x, h, w.z);
        if (u.kind === 'hero') v.mesh.rotation.y = -u.facing;
      }
      const showBar = u.alive && (u.kind !== 'neutral' || u.hp < u.mhp) && (u.kind !== 'core' || sim.attackable(u) || u.hp < u.mhp);
      v.bg.setEnabled(showBar); v.fg.setEnabled(showBar);
      if (showBar) {
        const top = u.kind === 'core' ? 6 : u.kind === 'tower' ? 7 : u.kind === 'hero' ? 3.4 : 2.2;
        const frac = Math.max(0.001, u.hp / u.mhp);
        v.bg.position.set(w.x, top, w.z);
        v.fg.position.set(w.x, top + 0.01, w.z);
        v.fg.scaling.x = frac;
      }
    }
    // удалённые из симуляции (мёртвые миньоны) — убираем
    for (const [id, v] of vis) {
      if (!sim.get(id)) { v.mesh?.dispose(); v.bg.dispose(); v.fg.dispose(); vis.delete(id); }
    }
    const m = me(); const mw = mapToWorld(m.pos);
    camera.target.set(mw.x, 0, mw.z);
  };

  let fps = 0;
  engine.runRenderLoop(() => {
    const frameMs = engine.getDeltaTime();
    loop.update(performance.now());
    onlineFrame(); handleEvents(); syncVisuals();
    const s = frameMs / 1000;
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i]!;
      p.life -= s; p.vy -= 18 * s;
      p.mesh.position.x += p.vx * s; p.mesh.position.y = Math.max(0.1, p.mesh.position.y + p.vy * s); p.mesh.position.z += p.vz * s;
      if (p.life <= 0) { live.splice(i, 1); pool.release(p); }
    }
    fps = engine.getFps();
    const lower = quality.sample(frameMs);
    if (lower) { applyQuality(lower); opts.onQuality?.(lower); }
    scene.render();
    opts.canvas.dataset.ready = '1';
  });

  const onResize = () => engine.resize();
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  const meView = (): MeView => {
    const h = me(); const def = DEFS[h.heroId!]!;
    return {
      alive: h.alive, respawnIn: h.alive ? 0 : Math.max(0, h.respawnAt - sim.time),
      hp: h.hp, mhp: h.mhp, mana: h.mana, mmana: h.mmana, shield: h.shield,
      level: h.level, xp: h.xp, xpNext: xpToNext(h.level), gold: h.gold, skillPoints: h.skillPoints, kills: h.kills, deaths: h.deaths,
      items: [...h.items], canShop: sim.inShop(h), prices: Object.fromEntries(sim.itemIds.map((id) => [id, sim.buyPrice(h, id)])),
      heroName: def.name, nick: h.name, passive: `${def.passive.name}: ${def.passive.description}`,
      abilities: def.abilities.map((a, i) => {
        const rank = h.ranks[i as 0]!;
        const cdArr = a.cooldown;
        return {
          name: a.name, rank, maxRank: sim.maxRank(i), cd: sim.cooldownOf(h, i), cdTotal: cdArr[Math.min(Math.max(rank, 1), cdArr.length) - 1] ?? 1,
          mana: a.manaCost[Math.min(Math.max(rank, 1), a.manaCost.length) - 1] ?? 0, ready: sim.canCast(h, i), canLearn: sim.canLearn(h, i),
        };
      }),
    };
  };

  return {
    chat: online?.chat ?? null,
    command: (cmd) => {
      if (!online) return sim.applyCommand(PLAYER, cmd);
      const c = { ...cmd, seq: ++seq } as ClientCommand;
      const h = me(); if (!h.alive && c.type !== 'buy' && c.type !== 'sell') return false; // покупки разрешены и после смерти
      if (c.type === 'move') { h.moveTarget = { ...c.target }; h.moveDir = null; chasing = false; }
      else if (c.type === 'moveDir') { h.moveDir = { x: c.x, y: c.y }; if (c.x !== 0 || c.y !== 0) { h.moveTarget = null; chasing = false; } }
      else if (c.type === 'stop') { h.moveTarget = null; h.moveDir = null; chasing = false; }
      else if (c.type === 'attack') { h.moveTarget = null; h.moveDir = null; chasing = true; }
      online.send(c); return true;
    },
    cast: (slot, aim) => {
      const h = me();
      if (!h.alive) return false;
      const a = DEFS[h.heroId!]!.abilities[slot as 0]!;
      let target: { target?: Vec2; targetId?: number };
      if (aim && a.shape !== 'self') {
        if (a.shape === 'unit') {
          // ближайший враг к точке прицела в пределах радиуса действия
          const e = sim.nearestEnemy({ ...h, pos: aim } as Unit, 3);
          target = e ? { targetId: e.id } : sim.autoAim(h, slot);
        } else target = { target: aim };
      } else target = sim.autoAim(h, slot);
      const cmd: ClientCommand = { type: 'cast', seq: ++seq, slot: slot as 0 | 1 | 2 | 3, ...(target.target ? { target: clampToMap(target.target) } : {}), ...(target.targetId !== undefined ? { targetId: target.targetId } : {}) };
      if (online) { if (!sim.canCast(h, slot)) return false; online.send(cmd); return true; }
      return sim.applyCommand(PLAYER, cmd, target);
    },
    setQuality: applyQuality,
    pickGround: (cx, cy) => {
      const r = opts.canvas.getBoundingClientRect();
      const hit = scene.pick(cx - r.left, cy - r.top, (m) => m === ground);
      return hit?.hit && hit.pickedPoint ? worldToMap(hit.pickedPoint.x, hit.pickedPoint.z) : null;
    },
    pickEnemy: (cx, cy) => {
      const r = opts.canvas.getBoundingClientRect();
      const hit = scene.pick(cx - r.left, cy - r.top, (m) => (m.metadata as { uid?: number } | null)?.uid !== undefined);
      const uid = (hit?.pickedMesh?.metadata as { uid?: number } | null)?.uid;
      if (uid === undefined) return null;
      const u = sim.get(uid);
      return u && u.alive && u.team !== 0 && sim.attackable(u) ? uid : null;
    },
    stats: () => ({
      quality: quality.level, fps, shadows: shadow !== null, particles: pool.activeCount, webgl2: engine.webGLVersion >= 2,
      hero: { ...me().pos },
      minions: sim.units.filter((u) => u.kind === 'minion').map((u) => ({ x: u.pos.x, y: u.pos.y, team: u.team as TeamId })),
      units: sim.units.map((u) => ({ id: u.id, x: u.pos.x, y: u.pos.y, team: u.team, kind: u.kind, alive: u.alive })),
      me: meView(), winner: sim.winner, time: sim.time, feed: [...feed], online: !!online, humans: sim.heroes().filter((x) => x.owner != null).length, net: online ? online.status() : 'local',
      towersDown: [0, 1].map((t) => sim.units.filter((u) => u.kind === 'tower' && u.team === t && !u.alive).length) as [number, number],
    }),
    dispose: () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      online?.close();
      engine.stopRenderLoop(); scene.dispose(); engine.dispose();
    },
  };
}
