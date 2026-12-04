import {
  Engine, Scene, ArcRotateCamera, Vector3, HemisphericLight, DirectionalLight, ShadowGenerator,
  MeshBuilder, StandardMaterial, Color3, Color4, type Mesh,
} from '@babylonjs/core';
import { MAP_SIZE, type HeroRole, type Vec2 } from '@legends/shared';
import { FixedStepLoop, ObjectPool, moveTowards } from '@legends/game-core';
import { TICK_RATE } from '@legends/shared';
import { colors } from '@legends/ui';
import { mapToWorld, worldToMap, clampToMap } from './coords';
import { QUALITY_PRESETS, QualityController, type QualityLevel } from './quality';

const ROLE_COLOR: Record<HeroRole, string> = {
  tank: '#4c6fff', fighter: '#e5484d', assassin: '#9b59ff', mage: '#34d6e8', marksman: '#d4a73a', support: '#4ade80',
};
const hex = (c: string) => Color3.FromHexString(c);

export interface ViewStats { quality: QualityLevel; fps: number; shadows: boolean; particles: number; webgl2: boolean; hero: Vec2 }
export interface GameView {
  setHeroTarget(p: Vec2): void;
  setQuality(level: QualityLevel): void;
  burst(at: Vec2): void;
  /** Точка на карте под пикселем экрана или null. */
  pickGround(clientX: number, clientY: number): Vec2 | null;
  stats(): ViewStats;
  dispose(): void;
}

export interface ViewOptions { canvas: HTMLCanvasElement; role: HeroRole; moveSpeed: number; quality: QualityLevel; onQuality?: (q: QualityLevel) => void }

/** 3D-сцена: изометрическая камера, свет, тени с настройкой качества, пул частиц. Позиция героя — демо без сети (сеть с Фазы 5). */
export function createGameView(opts: ViewOptions): GameView {
  const engine = new Engine(opts.canvas, QUALITY_PRESETS[opts.quality].antialias, { stencil: false, powerPreference: 'high-performance' }, true);
  const scene = new Scene(engine);
  scene.clearColor = Color4.FromHexString(colors.navy + 'ff');

  // Изометрическая камера: фиксированные углы, следует за героем.
  const camera = new ArcRotateCamera('cam', -Math.PI / 4, 0.95, 38, Vector3.Zero(), scene);
  camera.lowerRadiusLimit = camera.upperRadiusLimit = 38;
  camera.lowerBetaLimit = camera.upperBetaLimit = 0.95;
  camera.fov = 0.6;

  const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
  hemi.intensity = 0.55;
  hemi.groundColor = hex(colors.navyLight);
  const sun = new DirectionalLight('sun', new Vector3(-0.5, -1, -0.35), scene);
  sun.position = new Vector3(40, 80, 30);
  sun.intensity = 0.95;
  sun.shadowMinZ = 1; sun.shadowMaxZ = 160;

  const groundMat = new StandardMaterial('groundMat', scene);
  groundMat.diffuseColor = hex('#1f2a44'); groundMat.specularColor = Color3.Black();
  const ground = MeshBuilder.CreateGround('ground', { width: MAP_SIZE.width, height: MAP_SIZE.height }, scene);
  ground.material = groundMat;

  // Сетка ориентиров, чтобы движение было видно.
  const gridMat = new StandardMaterial('gridMat', scene);
  gridMat.emissiveColor = hex('#2c3a5c'); gridMat.disableLighting = true;
  for (let i = 0; i <= MAP_SIZE.width; i += 20) {
    const a = MeshBuilder.CreateBox(`gx${i}`, { width: 0.15, height: 0.02, depth: MAP_SIZE.height }, scene);
    a.position.set(i - MAP_SIZE.width / 2, 0.01, 0); a.material = gridMat;
    const b = MeshBuilder.CreateBox(`gz${i}`, { width: MAP_SIZE.width, height: 0.02, depth: 0.15 }, scene);
    b.position.set(0, 0.01, i - MAP_SIZE.height / 2); b.material = gridMat;
  }

  const heroMat = new StandardMaterial('heroMat', scene);
  heroMat.diffuseColor = hex(ROLE_COLOR[opts.role]);
  const hero = MeshBuilder.CreateCapsule('hero', { height: 2.4, radius: 0.6 }, scene);
  hero.material = heroMat;
  const heroPos: Vec2 = { x: 100, y: 100 };
  let heroTarget: Vec2 = { ...heroPos };
  const place = () => { const w = mapToWorld(heroPos); hero.position.set(w.x, 1.2, w.z); camera.target.set(w.x, 0, w.z); };
  place();

  // Тени: размер карты теней зависит от качества; 0 — выключены.
  let shadow: ShadowGenerator | null = null;
  const applyShadows = (size: number) => {
    shadow?.dispose(); shadow = null;
    ground.receiveShadows = false;
    if (size <= 0) return;
    shadow = new ShadowGenerator(size, sun);
    shadow.useBlurExponentialShadowMap = true; shadow.blurKernel = 8;
    shadow.addShadowCaster(hero);
    ground.receiveShadows = true;
  };

  // Пул частиц: жёсткий лимит из пресета качества.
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

  const sim = new FixedStepLoop(TICK_RATE, () => {
    const next = moveTowards(heroPos, heroTarget, opts.moveSpeed / TICK_RATE);
    heroPos.x = next.x; heroPos.y = next.y;
  });

  let fps = 0;
  engine.runRenderLoop(() => {
    const dt = engine.getDeltaTime();
    sim.update(performance.now());
    place();
    const s = dt / 1000;
    for (let i = live.length - 1; i >= 0; i--) {
      const p = live[i]!;
      p.life -= s; p.vy -= 18 * s;
      p.mesh.position.x += p.vx * s; p.mesh.position.y = Math.max(0.1, p.mesh.position.y + p.vy * s); p.mesh.position.z += p.vz * s;
      if (p.life <= 0) { live.splice(i, 1); pool.release(p); }
    }
    fps = engine.getFps();
    const lower = quality.sample(dt);
    if (lower) { applyQuality(lower); opts.onQuality?.(lower); }
    scene.render();
    opts.canvas.dataset.ready = '1';
  });

  const onResize = () => engine.resize();
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', onResize);

  return {
    setHeroTarget: (p) => { heroTarget = clampToMap(p); },
    setQuality: applyQuality,
    burst,
    pickGround: (cx, cy) => {
      const r = opts.canvas.getBoundingClientRect();
      const hit = scene.pick(cx - r.left, cy - r.top, (m) => m === ground);
      return hit?.hit && hit.pickedPoint ? worldToMap(hit.pickedPoint.x, hit.pickedPoint.z) : null;
    },
    stats: () => ({ quality: quality.level, fps, shadows: shadow !== null, particles: pool.activeCount, webgl2: engine.webGLVersion >= 2, hero: { ...heroPos } }),
    dispose: () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
      engine.stopRenderLoop(); scene.dispose(); engine.dispose();
    },
  };
}

export { worldToMap };
