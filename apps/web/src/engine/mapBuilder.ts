import { Scene, MeshBuilder, StandardMaterial, Color3, type Mesh } from '@babylonjs/core';
import type { MapDef } from '@legends/game-data';
import { MAP_SIZE } from '@legends/shared';

const hex = (c: string) => Color3.FromHexString(c);
const mat = (scene: Scene, name: string, diffuse: string, emissive?: string) => {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = hex(diffuse); m.specularColor = Color3.Black();
  if (emissive) m.emissiveColor = hex(emissive);
  return m;
};
export const TEAM_COLOR = ['#3b82f6', '#ef4444'] as const;

/** Строит статичную геометрию карты: земля, линии, базы, башни, лагеря нейтралов, деревья (инстансы). */
export interface MapMeshes { ground: Mesh; casters: Mesh[]; towerParts: Map<string, Mesh[]>; coreParts: Mesh[] }
export function buildMapMeshes(scene: Scene, map: MapDef): MapMeshes {
  const towerParts = new Map<string, Mesh[]>();
  const coreParts: Mesh[] = [];
  const ground = MeshBuilder.CreateGround('ground', { width: MAP_SIZE.width, height: MAP_SIZE.height }, scene);
  ground.material = mat(scene, 'groundMat', '#1d3a2c'); // трава/джунгли
  const off = (p: { x: number; y: number }) => ({ x: p.x - MAP_SIZE.width / 2, z: p.y - MAP_SIZE.height / 2 });

  const laneMat = mat(scene, 'laneMat', '#4a4a52');
  for (const lane of map.lanes) {
    for (let i = 1; i < lane.path.length; i++) {
      const a = off(lane.path[i - 1]!), b = off(lane.path[i]!);
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const seg = MeshBuilder.CreateBox(`lane-${lane.id}-${i}`, { width: len + map.laneWidth, height: 0.05, depth: map.laneWidth }, scene);
      seg.position.set((a.x + b.x) / 2, 0.03, (a.z + b.z) / 2);
      seg.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
      seg.material = laneMat; seg.isPickable = false;
    }
  }

  const casters: Mesh[] = [];
  for (const team of [0, 1] as const) {
    const c = off(map.cores[team]);
    const plate = MeshBuilder.CreateCylinder(`base-${team}`, { diameter: 34, height: 0.1, tessellation: 40 }, scene);
    plate.position.set(c.x, 0.05, c.z); plate.material = mat(scene, `baseMat${team}`, '#222a3a', TEAM_COLOR[team] + '');
    (plate.material as StandardMaterial).emissiveColor = hex(TEAM_COLOR[team]).scale(0.18);
    plate.isPickable = false;
    const core = MeshBuilder.CreateCylinder(`core-${team}`, { diameter: 6, height: 4, tessellation: 6 }, scene);
    core.position.set(c.x, 2, c.z); core.material = mat(scene, `coreMat${team}`, TEAM_COLOR[team], TEAM_COLOR[team]);
    core.isPickable = false; casters.push(core); coreParts[team] = core;
  }

  for (const t of map.towers) {
    const p = off(t.pos);
    const body = MeshBuilder.CreateCylinder(`tower-${t.id}`, { diameterTop: 1.6, diameterBottom: 2.6, height: 5, tessellation: 8 }, scene);
    body.position.set(p.x, 2.5, p.z); body.material = mat(scene, `towerMat-${t.id}`, '#8b93a7');
    const cap = MeshBuilder.CreateSphere(`towercap-${t.id}`, { diameter: 1.8, segments: 8 }, scene);
    cap.position.set(p.x, 5.6, p.z); cap.material = mat(scene, `towerCap-${t.id}`, TEAM_COLOR[t.team], TEAM_COLOR[t.team]);
    body.isPickable = false; cap.isPickable = false; casters.push(body);
    towerParts.set(t.id, [body, cap]);
  }

  const campMat = mat(scene, 'campMat', '#6b5a3a');
  for (const c of map.camps) {
    const p = off(c.pos);
    const rock = MeshBuilder.CreateCylinder(`camp-${c.id}`, { diameter: c.kind === 'big' ? 7 : 5, height: 0.2, tessellation: 20 }, scene);
    rock.position.set(p.x, 0.1, p.z); rock.material = campMat; rock.isPickable = false;
  }

  // Деревья: один мастер-меш и инстансы (дёшево для GPU на телефонах).
  const treeMat = mat(scene, 'treeMat', '#14532d');
  let master: Mesh | null = null;
  for (const [i, t] of map.trees.entries()) {
    const p = off(t);
    if (!master) {
      master = MeshBuilder.CreateCylinder('tree', { diameterTop: 0, diameterBottom: 3, height: 5, tessellation: 7 }, scene);
      master.material = treeMat; master.isPickable = false;
      master.position.set(p.x, 2.5, p.z);
    } else {
      const inst = master.createInstance(`tree${i}`);
      inst.position.set(p.x, 2.5, p.z); inst.isPickable = false;
    }
  }
  return { ground, casters, towerParts, coreParts };
}
