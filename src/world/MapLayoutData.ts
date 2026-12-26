import { GAME_CONFIG } from '../core/GameConfig';
import type { MapZone } from '../core/Types';

export type WallMaterialKind = 'brick' | 'metal' | 'wood';

export interface WallBlueprint {
  cx: number;
  cz: number;
  lenX: number;
  lenZ: number;
  height: number;
  material: WallMaterialKind;
  blocksCamera?: boolean;
}

export interface CrateBlueprint {
  cx: number;
  cz: number;
  w: number;
  h: number;
  d: number;
}

export interface WindowBlueprint {
  id: string;
  index: number;
  cx: number;
  cz: number;
  rotY: number;
  width: number;
}

export interface PalletBlueprint {
  id: string;
  index: number;
  cx: number;
  cz: number;
  rotY: number;
}

export interface LockerBlueprint {
  id: string;
  index: number;
  cx: number;
  cz: number;
  rotY: number;
}

export interface ChestBlueprint {
  id: string;
  index: number;
  cx: number;
  cz: number;
  rotY: number;
}

export interface GeneratorBlueprint {
  id: string;
  index: number;
  x: number;
  z: number;
  rotY: number;
}

export interface HookBlueprint {
  id: string;
  index: number;
  x: number;
  z: number;
  rotY: number;
}

export interface ExitGateBlueprint {
  id: string;
  labelTh: string;
  labelEn: string;
  x: number;
  z: number;
  rotY: number;
}

export interface HatchBlueprint {
  id: string;
  index: number;
  x: number;
  z: number;
}

export interface MapLayoutBlueprint {
  nameTh: string;
  nameEn: string;
  zones: MapZone[];
  walls: WallBlueprint[];
  crates: CrateBlueprint[];
  windows: WindowBlueprint[];
  pallets: PalletBlueprint[];
  lockers: LockerBlueprint[];
  chests: ChestBlueprint[];
  generators: GeneratorBlueprint[];
  hooks: HookBlueprint[];
  exitGates: ExitGateBlueprint[];
  hatchSpots: HatchBlueprint[];
  trees: Array<[number, number]>;
  barrels: Array<[number, number]>;
  survivorSpawns: Array<[number, number]>;
  killerSpawn: [number, number];
  trapperMapTrapSpots: Array<[number, number]>;
}

const half = GAME_CONFIG.MAP_HALF_SIZE;
const size = GAME_CONFIG.MAP_SIZE;
const wallH = GAME_CONFIG.WALL_HEIGHT;
const gateHalf = 2.6;
const sideLen = half - gateHalf;
const sideCenter = gateHalf + sideLen * 0.5;

const FILLER_PALLETS: Array<{ x: number; z: number; rotY: number }> = [
  { x: -22, z: -8, rotY: 0 },
  { x: -23, z: 9, rotY: 0 },
  { x: 22, z: -8, rotY: 0 },
  { x: 23, z: 9, rotY: 0 },
  { x: -2, z: -23, rotY: 0 },
  { x: 3, z: 23, rotY: 0 },
];

const fillerCrates: CrateBlueprint[] = [];
for (const lp of FILLER_PALLETS) {
  const offset = 2.05;
  const dx = Math.cos(lp.rotY) * offset;
  const dz = -Math.sin(lp.rotY) * offset;
  fillerCrates.push(
    { cx: lp.x - dx, cz: lp.z - dz, w: 1.9, h: 1.9, d: 2.2 },
    { cx: lp.x + dx, cz: lp.z + dz, w: 1.9, h: 1.9, d: 2.2 },
  );
}

/**
 * Deterministic Single Source of Truth for MacMillan Foundry (84m x 84m).
 * Shared identically by Client 3D MapBuilder and Node.js Authoritative Multiplayer Server.
 */
export const MACMILLAN_LAYOUT: MapLayoutBlueprint = {
  nameTh: 'โรงหลอมเหล็กแบล็คฟอร์จ',
  nameEn: 'Blackforge Foundry',
  zones: [
    { id: 'foundry', nameTh: 'โรงหลอมเหล็กหลัก', nameEn: 'The Foundry', minX: -11, maxX: 11, minZ: -9, maxZ: 9 },
    { id: 'shack', nameTh: 'กระท่อมฆาตกร', nameEn: 'Killer Shack', minX: -35, maxX: -21, minZ: -35, maxZ: -21 },
    { id: 'gym_ne', nameTh: 'โซนลูปตะวันออกเฉียงเหนือ (L-T Wall)', nameEn: 'NE Jungle Gym', minX: 14, maxX: 39, minZ: -38, maxZ: -14 },
    { id: 'gym_sw', nameTh: 'โซนลูปตะวันตกเฉียงใต้', nameEn: 'SW Jungle Gym', minX: -39, maxX: -15, minZ: 14, maxZ: 38 },
    { id: 'gym_se', nameTh: 'โกดังเก็บเหล็กตะวันออกเฉียงใต้', nameEn: 'SE Storage Loop', minX: 15, maxX: 39, minZ: 14, maxZ: 38 },
    { id: 'west_yard', nameTh: 'ลานไม้ฝั่งตะวันตก', nameEn: 'West Timber Yard', minX: -39, maxX: -13, minZ: -13, maxZ: 13 },
    { id: 'east_yard', nameTh: 'ลานถ่านหินฝั่งตะวันออก', nameEn: 'East Coal Yard', minX: 13, maxX: 39, minZ: -13, maxZ: 13 },
    { id: 'north_gate', nameTh: 'ลานประตูทางออกทิศเหนือ', nameEn: 'North Exit Yard', minX: -14, maxX: 14, minZ: -42, maxZ: -14 },
    { id: 'south_gate', nameTh: 'ลานประตูทางออกทิศใต้', nameEn: 'South Exit Yard', minX: -14, maxX: 14, minZ: 14, maxZ: 42 },
  ],
  walls: [
    // Perimeter brick walls
    { cx: -sideCenter, cz: -half, lenX: sideLen, lenZ: 0.8, height: wallH, material: 'brick' },
    { cx: sideCenter, cz: -half, lenX: sideLen, lenZ: 0.8, height: wallH, material: 'brick' },
    { cx: -sideCenter, cz: half, lenX: sideLen, lenZ: 0.8, height: wallH, material: 'brick' },
    { cx: sideCenter, cz: half, lenX: sideLen, lenZ: 0.8, height: wallH, material: 'brick' },
    { cx: -half, cz: 0, lenX: 0.8, lenZ: size + 0.8, height: wallH, material: 'brick' },
    { cx: half, cz: 0, lenX: 0.8, lenZ: size + 0.8, height: wallH, material: 'brick' },

    // Main Foundry (20m x 16m, h = 4.3)
    { cx: -7.75, cz: -8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
    { cx: 0.25, cz: -8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
    { cx: 7.05, cz: -8, lenX: 5.9, lenZ: 0.42, height: 4.3, material: 'metal' },
    { cx: -7.05, cz: 8, lenX: 5.9, lenZ: 0.42, height: 4.3, material: 'metal' },
    { cx: -0.25, cz: 8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
    { cx: 7.75, cz: 8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
    { cx: -10, cz: -5, lenX: 0.42, lenZ: 6.0, height: 4.3, material: 'brick' },
    { cx: -10, cz: 5, lenX: 0.42, lenZ: 6.0, height: 4.3, material: 'brick' },
    { cx: 10, cz: -5, lenX: 0.42, lenZ: 6.0, height: 4.3, material: 'brick' },
    { cx: 10, cz: 5, lenX: 0.42, lenZ: 6.0, height: 4.3, material: 'brick' },
    { cx: -2.1, cz: -2.8, lenX: 1.4, lenZ: 1.4, height: 3.6, material: 'brick' },
    { cx: 2.1, cz: -2.8, lenX: 1.4, lenZ: 1.4, height: 3.6, material: 'brick' },

    // Killer Shack (10m x 10m, h = 3.8)
    { cx: -28, cz: -33, lenX: 10.2, lenZ: 0.38, height: 3.8, material: 'wood' },
    { cx: -31.5, cz: -23, lenX: 3.0, lenZ: 0.38, height: 3.8, material: 'wood' },
    { cx: -25.7, cz: -23, lenX: 5.4, lenZ: 0.38, height: 3.8, material: 'wood' },
    { cx: -33, cz: -31.1, lenX: 0.38, lenZ: 3.8, height: 3.8, material: 'wood' },
    { cx: -33, cz: -24.9, lenX: 0.38, lenZ: 3.8, height: 3.8, material: 'wood' },
    { cx: -23, cz: -31.1, lenX: 0.38, lenZ: 3.8, height: 3.8, material: 'wood' },
    { cx: -23, cz: -24.9, lenX: 0.38, lenZ: 3.8, height: 3.8, material: 'wood' },

    // NE Jungle Gym (L-T Wall, h = 3.5)
    { cx: 21.4, cz: -31, lenX: 3.2, lenZ: 0.38, height: 3.5, material: 'brick' },
    { cx: 26.6, cz: -31, lenX: 4.0, lenZ: 0.38, height: 3.5, material: 'brick' },
    { cx: 19.8, cz: -28, lenX: 0.38, lenZ: 6.0, height: 3.5, material: 'brick' },
    { cx: 31, cz: -28.6, lenX: 0.38, lenZ: 3.4, height: 3.5, material: 'brick' },
    { cx: 31, cz: -22.8, lenX: 0.38, lenZ: 5.0, height: 3.5, material: 'brick' },
    { cx: 33.5, cz: -24, lenX: 5.0, lenZ: 0.38, height: 3.5, material: 'brick' },

    // SW Jungle Gym (h = 3.5)
    { cx: -30.6, cz: 20, lenX: 5.4, lenZ: 0.38, height: 3.5, material: 'metal' },
    { cx: -23.6, cz: 20, lenX: 5.4, lenZ: 0.38, height: 3.5, material: 'metal' },
    { cx: -30.8, cz: 29, lenX: 5.0, lenZ: 0.38, height: 3.5, material: 'metal' },
    { cx: -23.4, cz: 29, lenX: 5.0, lenZ: 0.38, height: 3.5, material: 'metal' },
    { cx: -33.3, cz: 24.5, lenX: 0.38, lenZ: 9.0, height: 3.5, material: 'metal' },

    // SE Storage Loop (h = 3.5)
    { cx: 21, cz: 21.4, lenX: 0.38, lenZ: 5.2, height: 3.5, material: 'metal' },
    { cx: 21, cz: 28.2, lenX: 0.38, lenZ: 5.2, height: 3.5, material: 'metal' },
    { cx: 31, cz: 21.3, lenX: 0.38, lenZ: 5.0, height: 3.5, material: 'metal' },
    { cx: 31, cz: 28.3, lenX: 0.38, lenZ: 5.0, height: 3.5, material: 'metal' },
  ],
  crates: [
    // NE Jungle Gym pallet flank crates
    { cx: 15.2, cz: -23, w: 1.8, h: 2.1, d: 1.8 },
    { cx: 19.4, cz: -23, w: 1.8, h: 2.1, d: 1.8 },
    // 6 Filler Pallet Loop flank crates
    ...fillerCrates,
  ],
  windows: [
    { id: 'window_1', index: 1, cx: 3.3, cz: -8, rotY: 0, width: 1.6 },
    { id: 'window_2', index: 2, cx: -3.3, cz: 8, rotY: Math.PI, width: 1.6 },
    { id: 'window_3', index: 3, cx: -29.2, cz: -23, rotY: 0, width: 1.6 },
    { id: 'window_4', index: 4, cx: 23.8, cz: -31, rotY: 0, width: 1.6 },
    { id: 'window_5', index: 5, cx: 31, cz: -26.1, rotY: Math.PI / 2, width: 1.6 },
    { id: 'window_6', index: 6, cx: -27.1, cz: 20, rotY: 0, width: 1.6 },
    { id: 'window_7', index: 7, cx: 21, cz: 24.8, rotY: Math.PI / 2, width: 1.6 },
  ],
  pallets: [
    { id: 'pallet_1', index: 1, cx: 0, cz: -2.8, rotY: 0 },
    { id: 'pallet_2', index: 2, cx: -23, cz: -28.0, rotY: Math.PI / 2 },
    { id: 'pallet_3', index: 3, cx: 17.3, cz: -23, rotY: 0 },
    { id: 'pallet_4', index: 4, cx: -27.1, cz: 29, rotY: 0 },
    { id: 'pallet_5', index: 5, cx: 31, cz: 24.8, rotY: Math.PI / 2 },
    ...FILLER_PALLETS.map((lp, i) => ({
      id: `pallet_${i + 6}`,
      index: i + 6,
      cx: lp.x,
      cz: lp.z,
      rotY: lp.rotY,
    })),
  ],
  lockers: [
    { id: 'locker_1', index: 1, cx: -8.2, cz: -7.2, rotY: 0 },
    { id: 'locker_2', index: 2, cx: -6.9, cz: -7.2, rotY: 0 },
    { id: 'locker_3', index: 3, cx: -31.2, cz: -32.2, rotY: 0 },
    { id: 'locker_4', index: 4, cx: -29.9, cz: -32.2, rotY: 0 },
    { id: 'locker_5', index: 5, cx: -32.4, cz: 22.4, rotY: Math.PI / 2 },
    { id: 'locker_6', index: 6, cx: -32.4, cz: 23.9, rotY: Math.PI / 2 },
    { id: 'locker_7', index: 7, cx: 21.8, cz: 20.6, rotY: Math.PI / 2 },
    { id: 'locker_8', index: 8, cx: 21.8, cz: 22.0, rotY: Math.PI / 2 },
  ],
  chests: [
    { id: 'chest_1', index: 1, cx: 8.0, cz: 6.4, rotY: Math.PI },
    { id: 'chest_2', index: 2, cx: -25.0, cz: -31.7, rotY: 0 },
    { id: 'chest_3', index: 3, cx: 26.0, cz: 24.8, rotY: 0 },
  ],
  generators: [
    { id: 'gen_1', index: 1, x: 1.5, z: 2.8, rotY: 0 },
    { id: 'gen_2', index: 2, x: -16.5, z: -28.0, rotY: Math.PI / 2 },
    { id: 'gen_3', index: 3, x: 25.0, z: -16.5, rotY: 0 },
    { id: 'gen_4', index: 4, x: -26.0, z: 35.0, rotY: Math.PI },
    { id: 'gen_5', index: 5, x: 26.0, z: 35.0, rotY: Math.PI },
    { id: 'gen_6', index: 6, x: -31.0, z: 0.5, rotY: Math.PI / 2 },
    { id: 'gen_7', index: 7, x: 31.0, z: -0.5, rotY: -Math.PI / 2 },
  ],
  hooks: [
    { id: 'hook_1', index: 1, x: -35, z: -14, rotY: 0.5 },
    { id: 'hook_2', index: 2, x: -11, z: -31, rotY: 0 },
    { id: 'hook_3', index: 3, x: 11, z: -31, rotY: -0.4 },
    { id: 'hook_4', index: 4, x: 36, z: -13, rotY: -1.4 },
    { id: 'hook_5', index: 5, x: -16, z: 0, rotY: 1.5 },
    { id: 'hook_6', index: 6, x: 16, z: 0, rotY: -1.5 },
    { id: 'hook_7', index: 7, x: -13, z: 31, rotY: 3.0 },
    { id: 'hook_8', index: 8, x: 12, z: 30, rotY: 2.8 },
    { id: 'hook_9', index: 9, x: 36, z: 14, rotY: -2.0 },
  ],
  exitGates: [
    { id: 'gate_north', labelTh: 'ประตูทางออกทิศเหนือ', labelEn: 'North Exit Gate', x: 0, z: -half + 0.1, rotY: 0 },
    { id: 'gate_south', labelTh: 'ประตูทางออกทิศใต้', labelEn: 'South Exit Gate', x: 0, z: half - 0.1, rotY: Math.PI },
  ],
  hatchSpots: [
    { id: 'hatch_1', index: 1, x: -19, z: -18 },
    { id: 'hatch_2', index: 2, x: 0, z: -14.5 },
    { id: 'hatch_3', index: 3, x: 14, z: 14.5 },
  ],
  trees: [
    [-37, -37], [-38, -22], [-37, -5], [-38, 12], [-37, 28], [-36, 37],
    [-20, -37], [-8, -37], [8, -37], [18, -37], [37, -36], [38, -22],
    [37, -6], [38, 10], [37, 26], [36, 37], [18, 37], [8, 37],
    [-8, 37], [-18, 37], [-14, -15], [14, -15], [-14, 15], [14, 15],
    [-28, -14], [28, -12], [-29, 14], [29, 14],
  ],
  barrels: [
    [-12, -6], [12, 6], [-21, -33], [24, -21], [-20, 23], [24, 18], [5, -12], [-6, 13],
  ],
  survivorSpawns: [
    [-9.5, 14.5],
    [-26, -15],
    [16, 14],
    [-5, 32],
  ],
  killerSpawn: [24, -34],
  trapperMapTrapSpots: [
    [-10, -8],
    [12, -14],
    [-18, 12],
    [15, 16],
  ],
};

export function lookupZoneName(x: number, z: number, zones: MapZone[] = MACMILLAN_LAYOUT.zones): string {
  for (const zDef of zones) {
    if (x >= zDef.minX && x <= zDef.maxX && z >= zDef.minZ && z <= zDef.maxZ) {
      return `${zDef.nameTh} (${zDef.nameEn})`;
    }
  }
  return 'ป่าหมอกรอบนอก (Outer Woods)';
}
