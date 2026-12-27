import * as THREE from 'three';
import type { MapId } from '../../src/core/GameConfig';
import type {
  ChestEntity,
  ExitGateEntity,
  GeneratorEntity,
  HatchSpotEntity,
  HookEntity,
  LockerEntity,
  PalletEntity,
  WindowEntity,
  WorldInteractable,
} from '../../src/core/Types';
import { CollisionWorld } from '../../src/world/CollisionWorld';
import type { BuiltMap } from '../../src/world/MapBuilder';
import { DEFAULT_MAP_SEED, getDynamicMapLayout, lookupZoneName } from '../../src/world/MapLayoutData';

const DUMMY_OBJ = { position: new THREE.Vector3(), visible: true } as unknown as THREE.Object3D;
const DUMMY_MESH = { position: new THREE.Vector3(), rotation: { x: 0, y: 0, z: 0 }, visible: true } as unknown as THREE.Mesh;
const DUMMY_GROUP = { position: new THREE.Vector3(), rotation: { x: 0, y: 0, z: 0 }, visible: true } as unknown as THREE.Group;
const DUMMY_LIGHT = { color: { setHex: () => undefined }, intensity: 0 } as unknown as THREE.PointLight;

export function buildHeadlessMacMillanMap(): { map: BuiltMap; collision: CollisionWorld } {
  return buildHeadlessMap('blackforge', DEFAULT_MAP_SEED);
}

/**
 * Headless Multi-Map & Collision builder for Node.js Authoritative Server.
 * Consumes MapLayoutData + deterministic seed directly so dynamic generators, chests,
 * flipped windows, swapped pallets, colliders, and A* paths match the 3D WebGL client with 100% millimeter precision.
 */
export function buildHeadlessMap(
  mapId: MapId = 'blackforge',
  seed: number = DEFAULT_MAP_SEED,
): { map: BuiltMap; collision: CollisionWorld } {
  const layout = getDynamicMapLayout(mapId, seed);
  const collision = new CollisionWorld();
  const zones = layout.zones.map((z) => ({ ...z }));

  // 1. Walls & Crates (respecting chest-high peek vs overhead LOS camera flags identically to MapBuilder!)
  for (const w of layout.walls) {
    const camBlocks = w.blocksCamera ?? w.height >= 1.55;
    collision.addBox(w.cx, w.height * 0.5, w.cz, w.lenX, w.height, w.lenZ, 'wall', camBlocks);
  }
  for (const c of layout.crates) {
    const camBlocks = c.blocksCamera ?? c.h >= 1.55;
    collision.addBox(c.cx, c.h * 0.5, c.cz, c.w, c.h, c.d, 'prop', camBlocks);
  }

  // 2. Windows (flush 0.36m collider depth matches MapBuilder for zero wall-hugging lip snag!)
  const windows: WindowEntity[] = layout.windows.map((w) => {
    collision.addRotatedBoxAsBounds(w.cx, 0.55, w.cz, w.width, 1.1, 0.36, w.rotY, 'window_base', false);
    const vaultNormal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), w.rotY);
    return {
      id: w.id,
      type: 'window',
      labelTh: `หน้าต่างกระโดดข้าม #${w.index}`,
      labelEn: `Window Vault #${w.index}`,
      actionHintTh: 'กระโดดข้ามหน้าต่าง (Vault)',
      position: new THREE.Vector3(w.cx, 0, w.cz),
      rotationY: w.rotY,
      radius: 1.5,
      mesh: DUMMY_OBJ,
      state: 'open',
      progress: 0,
      zoneName: lookupZoneName(w.cx, w.cz, zones),
      vaultNormal,
      blockedTimer: 0,
    };
  });

  // 3. Pallets
  const pallets: PalletEntity[] = layout.pallets.map((p) => {
    const colliderId = collision.addRotatedBoxAsBounds(
      p.cx,
      0.65,
      p.cz,
      1.9,
      1.3,
      1.15,
      p.rotY,
      'pallet',
      false,
      `pallet_col_${p.index}`,
    );
    collision.setBoxEnabled(colliderId, false);
    return {
      id: p.id,
      type: 'pallet',
      labelTh: `ไม้พาเลท #${p.index}`,
      labelEn: `Pallet #${p.index}`,
      actionHintTh: 'ทิ้ง / กระโดดข้าม Pallet',
      position: new THREE.Vector3(p.cx, 0, p.cz),
      rotationY: p.rotY,
      radius: 1.9,
      mesh: DUMMY_OBJ,
      state: 'up',
      progress: 0,
      zoneName: lookupZoneName(p.cx, p.cz, zones),
      plankGroup: DUMMY_GROUP,
      colliderId,
    };
  });

  // 4. Lockers
  const lockers: LockerEntity[] = layout.lockers.map((l) => {
    collision.addRotatedBoxAsBounds(l.cx, 1.2, l.cz, 1.08, 2.4, 0.88, l.rotY, 'prop', true);
    const frontNormal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), l.rotY);
    return {
      id: l.id,
      type: 'locker',
      labelTh: `ตู้ซ่อนตัว #${l.index}`,
      labelEn: `Locker #${l.index}`,
      actionHintTh: 'เข้าซ่อน / ค้นตู้',
      position: new THREE.Vector3(l.cx, 0, l.cz),
      rotationY: l.rotY,
      radius: 1.5,
      mesh: DUMMY_OBJ,
      state: 'empty',
      progress: 0,
      zoneName: lookupZoneName(l.cx, l.cz, zones),
      leftDoor: DUMMY_MESH,
      rightDoor: DUMMY_MESH,
      frontNormal,
      occupantId: null,
      doorAnimTimer: 0,
      doorAnimDuration: 0.65,
      doorAnimMode: 'none',
      crowCount: 0,
    };
  });

  // 5. Chests
  const chests: ChestEntity[] = layout.chests.map((c) => {
    collision.addRotatedBoxAsBounds(c.cx, 0.35, c.cz, 1.2, 0.7, 0.72, c.rotY, 'prop', false);
    return {
      id: c.id,
      type: 'chest',
      labelTh: `กล่องไอเทม #${c.index}`,
      labelEn: `Supply Chest #${c.index}`,
      actionHintTh: 'ค้นหาไอเทม',
      position: new THREE.Vector3(c.cx, 0, c.cz),
      rotationY: c.rotY,
      radius: 1.5,
      mesh: DUMMY_OBJ,
      state: 'closed',
      progress: 0,
      zoneName: lookupZoneName(c.cx, c.cz, zones),
      lidMesh: DUMMY_MESH,
      searchProgress: 0,
    };
  });

  // 6. Generators
  const generators: GeneratorEntity[] = layout.generators.map((g) => {
    collision.addRotatedBoxAsBounds(g.x, 0.7, g.z, 1.6, 1.4, 1.2, g.rotY, 'prop', false);
    const slotOffsets = [
      new THREE.Vector3(0, 0, 1.15),
      new THREE.Vector3(0, 0, -1.15),
      new THREE.Vector3(1.3, 0, 0),
      new THREE.Vector3(-1.3, 0, 0),
    ];
    const repairSlots = slotOffsets.map((off) =>
      off.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotY).add(new THREE.Vector3(g.x, 0, g.z)),
    );
    return {
      id: g.id,
      type: 'generator',
      labelTh: `เครื่องปั่นไฟ #${g.index}`,
      labelEn: `Generator #${g.index}`,
      actionHintTh: 'ซ่อม Generator / เตะทำลาย',
      position: new THREE.Vector3(g.x, 0, g.z),
      rotationY: g.rotY,
      radius: 2.1,
      mesh: DUMMY_OBJ,
      state: 'incomplete',
      progress: 0,
      zoneName: lookupZoneName(g.x, g.z, zones),
      pistons: [],
      lampLight: DUMMY_LIGHT,
      bulbMeshes: [],
      repairSlots,
      corruptTimer: 0,
      regressing: false,
      activeRepairers: 0,
    };
  });

  // 7. Hooks (exact local hookPoint = (0, 2.2, 0.78))
  const hooks: HookEntity[] = layout.hooks.map((h) => {
    collision.addCylinder(h.x, h.z, 0.34, 3.2, 'hook', false);
    const hookPoint = new THREE.Vector3(0, 2.2, 0.78)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), h.rotY)
      .add(new THREE.Vector3(h.x, 0, h.z));
    return {
      id: h.id,
      type: 'hook',
      labelTh: `ตะขอสังเวย #${h.index}`,
      labelEn: `Sacrificial Hook #${h.index}`,
      actionHintTh: 'แขวน Survivor / ช่วยเพื่อน',
      position: new THREE.Vector3(h.x, 0, h.z),
      rotationY: h.rotY,
      radius: 1.9,
      mesh: DUMMY_OBJ,
      state: 'ready',
      progress: 0,
      zoneName: lookupZoneName(h.x, h.z, zones),
      hookPoint,
      lanternLight: DUMMY_LIGHT,
      occupantId: null,
      sabotageTimer: 0,
      sabotageProgress: 0,
    };
  });

  // 8. Exit Gates (provide real Vector3 on mesh.position for shared SurvivorBotAI!)
  const exitGates: ExitGateEntity[] = layout.exitGates.map((def) => {
    const doorColliderId = collision.addRotatedBoxAsBounds(
      def.x,
      2.2,
      def.z,
      4.6,
      4.4,
      0.7,
      def.rotY,
      'wall',
      true,
      `${def.id}_door_col`,
    );
    const switchPosition = new THREE.Vector3(2.4, 0, 0.9)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), def.rotY)
      .add(new THREE.Vector3(def.x, 0, def.z));
    const escapeNormal = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), def.rotY);
    const gateMeshPos = { position: new THREE.Vector3(def.x, 0, def.z) } as unknown as THREE.Object3D;

    return {
      id: def.id,
      type: 'exit_gate',
      labelTh: def.labelTh,
      labelEn: def.labelEn,
      actionHintTh: 'สับสวิตช์เปิดประตูเมื่อซ่อมไฟครบ 5 เครื่อง',
      position: switchPosition,
      rotationY: def.rotY,
      radius: 2.5,
      mesh: gateMeshPos,
      state: 'unpowered',
      progress: 0,
      zoneName: lookupZoneName(def.x, def.z, zones),
      doorMesh: DUMMY_MESH,
      switchPosition,
      statusBulbs: [],
      gateLight: DUMMY_LIGHT,
      escapeNormal,
      doorColliderId,
    };
  });

  // 9. Hatch Spots
  const hatchSpots: HatchSpotEntity[] = layout.hatchSpots.map((pt) => ({
    id: pt.id,
    type: 'hatch_spot',
    labelTh: `ช่องทางหลบหนีพิเศษ (The Hatch) #${pt.index}`,
    labelEn: `The Hatch #${pt.index}`,
    actionHintTh: 'กระโดดลง Hatch เพื่อหลบหนี / ปิด Hatch',
    position: new THREE.Vector3(pt.x, 0, pt.z),
    rotationY: 0,
    radius: 2.0,
    mesh: { position: new THREE.Vector3(pt.x, 0, pt.z), visible: false } as unknown as THREE.Object3D,
    state: 'hidden',
    progress: 0,
    zoneName: lookupZoneName(pt.x, pt.z, zones),
  }));

  // 10. Trees & Barrels cylinders
  for (const [x, z] of layout.trees) {
    collision.addCylinder(x, z, 0.45, 5.5, 'tree', false);
  }
  for (const [bx, bz] of layout.barrels) {
    collision.addCylinder(bx, bz, 0.42, 1.1, 'prop', false);
  }

  const allInteractables: WorldInteractable[] = [
    ...generators,
    ...hooks,
    ...pallets,
    ...windows,
    ...exitGates,
    ...lockers,
    ...chests,
    ...hatchSpots,
  ];

  const map: BuiltMap = {
    id: layout.id,
    seed,
    nameTh: layout.nameTh,
    nameEn: layout.nameEn,
    zones,
    generators,
    hooks,
    pallets,
    windows,
    exitGates,
    lockers,
    chests,
    hatchSpots,
    allInteractables,
    survivorSpawns: layout.survivorSpawns.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    killerSpawn: new THREE.Vector3(layout.killerSpawn[0], 0, layout.killerSpawn[1]),
    trapperMapTrapSpots: layout.trapperMapTrapSpots.map(([x, z]) => [x, z]),
  };

  return { map, collision };
}
