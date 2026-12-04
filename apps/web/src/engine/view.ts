import {
  Engine, Scene, ArcRotateCamera, Vector3, HemisphericLight, DirectionalLight, ShadowGenerator,
  MeshBuilder, StandardMaterial, Color3, Color4, type Mesh,
} from '@babylonjs/core';
import { TICK_RATE, type HeroRole, type TeamId, type Vec2 } from '@legends/shared';
import { FixedStepLoop, MinionSim, ObjectPool, stepMovement, type MoveWorld } from '@legends/game-core';
import { GAME_MAP } from '@legends/game-data';
import { colors } from '@legends/ui';
import { mapToWorld, worldToMap, clampToMap } from './coords';
import { QUALITY_PRESETS, QualityController, type QualityLevel } from './quality';
import { buildMapMeshes, TEAM_COLOR } from './mapBuilder';

const ROLE_COLOR: Record<HeroRole, string> = {
  tank: '#4c6fff', fighter: '#e5484d', assassin: '#9b59ff', mage: '#34d6e8', marksman: '#d4a73a', support: '#4ade80',
};
const hex = (c: string) => Color3.FromHexString(c);
const HERO_RADIUS = 0.6;
const WORLD: MoveWorld = { obstacles: GAME_MAP.obstacles, width: GAME_MAP.size.width, height: GAME_MAP.size.height };

export interface MinionView { x: number; y: number; team: TeamId }
export interface ViewStats { quality: QualityLevel; fps: number; shadows: boolean; particles: number; webgl2: boolean; hero: Vec2; minions: MinionView[] }
export interface GameView {
  /** Идти к точке (тап/клик). */
  setHeroTarget(p: Vec2): void;
  /** Направление на карте (джойстик/клавиши), длина 0..1. Ноль — остановка. */
  setMoveDir(dir: Vec2): void;
  setQuality(level: QualityLevel): void;
  burst(at: Vec2): void;
  /** Точка на карте под пикселем экрана или null. */
  pickGround(clientX: number, clientY: number): Vec2 | null;
  stats(): ViewStats;
  dispose(): void;
}

export interface ViewOptions { canvas: HTMLCanvasElement; role: HeroRole; moveSpeed: number; quality: QualityLevel; onQuality?: (q: QualityLevel) => void }

/** 3D-сцена с картой, героем и миньонами. Движение героя локальное (демо); сервер с той же stepMovement — Фаза 5. */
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

  const { ground, casters } = buildMapMeshes(scene, GAME_MAP);

  const heroMat = new StandardMaterial('heroMat', scene);
  heroMat.diffuseColor = hex(ROLE_COLOR[opts.role]);
  const hero = MeshBuilder.CreateCapsule('hero', { height: 2.4, radius: HERO_RADIUS }, scene);
  hero.material = heroMat; hero.isPickable = false;
  const heroPos: Vec2 = { ...GAME_MAP.spawns[0][0]! };
  let heroTarget: Vec2 | null = null;
  let moveDir: Vec2 = { x: 0, y: 0 };
  const place = () => { const w = mapToWorld(heroPos); hero.position.set(w.x, 1.2, w.z); camera.target.set(w.x, 0, w.z); };
  place();

  let shadow: ShadowGenerator | null = null;
  const applyShadows = (size: number) => {
    shadow?.dispose(); shadow = null; ground.receiveShadows = false;
    if (size <= 0) return;
    shadow = new ShadowGenerator(size, sun);
    shadow.useBlurExponentialShadowMap = true; shadow.blurKernel = 8;
    shadow.addShadowCaster(hero);
    for (const c of casters) shadow.addShadowCaster(c);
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

  // Миньоны: пул мешей, цвет по команде.
  const minionMats = ([0, 1] as const).map((t) => { const m = new StandardMaterial(`minion${t}`, scene); m.diffuseColor = hex(TEAM_COLOR[t]); m.emissiveColor = hex(TEAM_COLOR[t]).scale(0.3); return m; });
  const minionPool = new ObjectPool<Mesh>(
    () => { const m = MeshBuilder.CreateBox('minion', { size: 1.1 }, scene); m.isPickable = false; return m; },
    (m) => m.setEnabled(false), 80);
  const minionMesh = new Map<number, Mesh>();
  const minions = new MinionSim({ top: GAME_MAP.lanes[0]!.path, mid: GAME_MAP.lanes[1]!.path, bottom: GAME_MAP.lanes[2]!.path });

  const quality = new QualityController(opts.quality);
  const applyQuality = (level: QualityLevel) => {
    const q = QUALITY_PRESETS[level];
    quality.level = level;
    engine.setHardwareScalingLevel(1 / Math.min(q.maxPixelRatio, window.devicePixelRatio || 1));
    applyShadows(q.shadowMapSize);
    buildPool(q.particleLimit);
  };
  applyQuality(opts.quality);

  const burst = (at: Vec2) => {
    const w = mapToWorld(at);
    for (let i = 0; i < 12; i++) {
      const p = pool.acquire();
      if (!p) return;
      const a = (i / 12) * Math.PI * 2;
      p.vx = Math.cos(a) * 6; p.vz = Math.sin(a) * 6; p.vy = 5 + (i % 3); p.life = 0.6;
      p.mesh.position.set(w.x, 1, w.z); p.mesh.setEnabled(true); live.push(p);
    }
  };

  const dt = 1 / TICK_RATE;
  const sim = new FixedStepLoop(TICK_RATE, () => {
    const next = stepMovement(heroPos, { dir: moveDir, target: heroTarget }, opts.moveSpeed, dt, HERO_RADIUS, WORLD);
    if (heroTarget && Math.hypot(next.x - heroTarget.x, next.y - heroTarget.y) < 0.05) heroTarget = null;
    heroPos.x = next.x; heroPos.y = next.y;
    minions.step(dt);
  });

  const syncMinions = () => {
    const alive = new Set<number>();
    for (const m of minions.all) {
      alive.add(m.id);
      let mesh = minionMesh.get(m.id);
      if (!mesh) {
        const got = minionPool.acquire();
        if (!got) continue;
        mesh = got; mesh.material = minionMats[m.team]!; mesh.setEnabled(true); minionMesh.set(m.id, mesh);
      }
      const w = mapToWorld(m.pos); mesh.position.set(w.x, 0.6, w.z);
    }
    for (const [id, mesh] of minionMesh) if (!alive.has(id)) { minionMesh.delete(id); minionPool.release(mesh); }
  };

  let fps = 0;
  engine.runRenderLoop(() => {
    const frameMs = engine.getDeltaTime();
    sim.update(performance.now());
    place(); syncMinions();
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

  return {
    setHeroTarget: (p) => { heroTarget = clampToMap(p); },
    setMoveDir: (d) => { moveDir = d; if (Math.hypot(d.x, d.y) > 0) heroTarget = null; },
    setQuality: applyQuality,
    burst,
    pickGround: (cx, cy) => {
      const r = opts.canvas.getBoundingClientRect();
      const hit = scene.pick(cx - r.left, cy - r.top, (m) => m === ground);
      return hit?.hit && hit.pickedPoint ? worldToMap(hit.pickedPoint.x, hit.pickedPoint.z) : null;
    },
    stats: () => ({
      quality: quality.level, fps, shadows: shadow !== null, particles: pool.activeCount, webgl2: engine.webGLVersion >= 2,
      hero: { ...heroPos }, minions: minions.all.map((m) => ({ x: m.pos.x, y: m.pos.y, team: m.team })),
    }),
    dispose: () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      engine.stopRenderLoop(); scene.dispose(); engine.dispose();
    },
  };
}
