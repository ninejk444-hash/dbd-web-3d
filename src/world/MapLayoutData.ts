import { GAME_CONFIG, type MapId } from '../core/GameConfig';
import type { MapZone } from '../core/Types';
import {
  type DynamicSpawnsBlueprint,
  type PalletChoiceOption,
  resolveDynamicMapLayout,
} from './DynamicMapSpawner';

export type WallMaterialKind = 'brick' | 'metal' | 'wood' | 'plaster' | 'stone';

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
  blocksCamera?: boolean;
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

export interface MapThemeBlueprint {
  fogColor: number;
  fogDensity: number;
  moonColor: number;
  haloColor: number;
  moonPos: [number, number, number];
  moonScale: number;
  hemiSkyColor: number;
  hemiGroundColor: number;
  moonLightColor: number;
  rimLightColor: number;
  mistColor: number;
  shadowTint: [number, number, number];
  groundTint: number;
  brickTint: number;
  metalTint: number;
  woodTint: number;
}

export interface MapStructureVisuals {
  floors: Array<{
    cx: number;
    cz: number;
    w: number;
    d: number;
    material: 'concrete' | 'wood' | 'brick' | 'asylum_tile' | 'cobble';
  }>;
  roofs: Array<{ cx: number; y: number; cz: number; w: number; h: number; d: number; material: 'metal' | 'iron' | 'wood' | 'brick' }>;
  lights: Array<{ x: number; y: number; z: number; color: number; intensity: number; distance: number; decay: number }>;
}

export interface MapLayoutBlueprint {
  id: MapId;
  nameTh: string;
  nameEn: string;
  shortLabelTh: string;
  descTh: string;
  badgeColor: string;
  theme: MapThemeBlueprint;
  structures: MapStructureVisuals;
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
  dynamicSpawns?: DynamicSpawnsBlueprint;
}

const half = GAME_CONFIG.MAP_HALF_SIZE;
const size = GAME_CONFIG.MAP_SIZE;
const wallH = GAME_CONFIG.WALL_HEIGHT;
const gateHalf = 2.6;
const sideLen = half - gateHalf;
const sideCenter = gateHalf + sideLen * 0.5;

function makePerimeterWalls(
  openSides: { north?: boolean; south?: boolean; west?: boolean; east?: boolean },
  mat: WallMaterialKind = 'brick',
): WallBlueprint[] {
  const out: WallBlueprint[] = [];
  if (openSides.north) {
    out.push(
      { cx: -sideCenter, cz: -half, lenX: sideLen, lenZ: 0.8, height: wallH, material: mat },
      { cx: sideCenter, cz: -half, lenX: sideLen, lenZ: 0.8, height: wallH, material: mat },
    );
  } else {
    out.push({ cx: 0, cz: -half, lenX: size + 0.8, lenZ: 0.8, height: wallH, material: mat });
  }
  if (openSides.south) {
    out.push(
      { cx: -sideCenter, cz: half, lenX: sideLen, lenZ: 0.8, height: wallH, material: mat },
      { cx: sideCenter, cz: half, lenX: sideLen, lenZ: 0.8, height: wallH, material: mat },
    );
  } else {
    out.push({ cx: 0, cz: half, lenX: size + 0.8, lenZ: 0.8, height: wallH, material: mat });
  }
  if (openSides.west) {
    out.push(
      { cx: -half, cz: -sideCenter, lenX: 0.8, lenZ: sideLen, height: wallH, material: mat },
      { cx: -half, cz: sideCenter, lenX: 0.8, lenZ: sideLen, height: wallH, material: mat },
    );
  } else {
    out.push({ cx: -half, cz: 0, lenX: 0.8, lenZ: size + 0.8, height: wallH, material: mat });
  }
  if (openSides.east) {
    out.push(
      { cx: half, cz: -sideCenter, lenX: 0.8, lenZ: sideLen, height: wallH, material: mat },
      { cx: half, cz: sideCenter, lenX: 0.8, lenZ: sideLen, height: wallH, material: mat },
    );
  } else {
    out.push({ cx: half, cz: 0, lenX: 0.8, lenZ: size + 0.8, height: wallH, material: mat });
  }
  return out;
}

function makePalletPairOption(
  label: string,
  x: number,
  z: number,
  rotY: number,
): PalletChoiceOption {
  const offset = 2.05;
  const dx = Math.cos(rotY) * offset;
  const dz = -Math.sin(rotY) * offset;
  // Fair Looping Mindgame Design:
  // One side is an overhead Line-of-Sight blocker (h=2.25m, hides Killer Red Stain for Double-Back!)
  // The opposite side is chest-high cover (h=1.32m, blocksCamera=false so both sides can peek standing & mindgame!)
  return {
    label,
    pallet: { cx: x, cz: z, rotY },
    crates: [
      { cx: x - dx, cz: z - dz, w: 1.88, h: 2.25, d: 2.08, blocksCamera: true },
      { cx: x + dx, cz: z + dz, w: 1.88, h: 1.32, d: 2.08, blocksCamera: false },
    ],
  };
}

// =========================================================================
// MAP 1: BLACKFORGE FOUNDRY (Classic Moonlit Steel Foundry — N/S Gates)
// =========================================================================
export const MACMILLAN_LAYOUT: MapLayoutBlueprint = {
  id: 'blackforge',
  nameTh: 'โรงหลอมเหล็กแบล็คฟอร์จ',
  nameEn: 'Blackforge Foundry',
  shortLabelTh: 'โรงหลอมเหล็ก',
  descTh: 'โรงหลอมเหล็กกลางหมอกแสงจันทร์ สุ่มเครื่องปั่นไฟ/ลูปทุกตา ประตูทางออกเหนือ-ใต้',
  badgeColor: '#60a5fa',
  theme: {
    fogColor: 0x0c1420,
    fogDensity: 0.0185,
    moonColor: 0xd9ebff,
    haloColor: 0x456996,
    moonPos: [62, 68, -56],
    moonScale: 1.0,
    hemiSkyColor: 0x5d82b5,
    hemiGroundColor: 0x1e252c,
    moonLightColor: 0xb2d2fa,
    rimLightColor: 0x5c6d82,
    mistColor: 0x99b3cc,
    shadowTint: [0.86, 0.94, 1.08],
    groundTint: 0x9aa8b8,
    brickTint: 0x9ca5b0,
    metalTint: 0x9ca8b5,
    woodTint: 0xaba39a,
  },
  structures: {
    floors: [
      { cx: 0, cz: 0, w: 20.2, d: 16.2, material: 'concrete' },
      { cx: -28, cz: -28, w: 10.2, d: 10.2, material: 'wood' },
    ],
    roofs: [
      { cx: 0, y: 4.42, cz: -6, w: 20.4, h: 0.25, d: 0.35, material: 'iron' },
      { cx: 0, y: 4.42, cz: -2, w: 20.4, h: 0.25, d: 0.35, material: 'iron' },
      { cx: 0, y: 4.42, cz: 2, w: 20.4, h: 0.25, d: 0.35, material: 'iron' },
      { cx: 0, y: 4.42, cz: 6, w: 20.4, h: 0.25, d: 0.35, material: 'iron' },
      { cx: -28, y: 3.92, cz: -28, w: 10.8, h: 0.2, d: 10.8, material: 'metal' },
    ],
    lights: [
      { x: 0, y: 3.8, z: 0, color: 0xffb066, intensity: 3.2, distance: 20, decay: 1.6 },
      { x: -28, y: 3.2, z: -28, color: 0xff8c42, intensity: 2.2, distance: 14, decay: 1.8 },
    ],
  },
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
    ...makePerimeterWalls({ north: true, south: true }, 'brick'),

    // Main Foundry West/East walls & interior smokestack pillars (North & South walls flip dynamically in windowSwapGroups!)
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

    // NE Jungle Gym (L-T Wall: alternating overhead 3.5m Double-Back + chest-high 1.42m Peek wings, >= 10.5m window spacing!)
    { cx: 21.4, cz: -31, lenX: 3.2, lenZ: 0.38, height: 1.42, material: 'brick', blocksCamera: false },
    { cx: 26.6, cz: -31, lenX: 4.0, lenZ: 0.38, height: 3.5, material: 'brick' },
    { cx: 19.8, cz: -28, lenX: 0.38, lenZ: 6.0, height: 3.5, material: 'brick' },
    { cx: 31, cz: -27.15, lenX: 0.38, lenZ: 6.3, height: 3.5, material: 'brick' },
    { cx: 31, cz: -21.35, lenX: 0.38, lenZ: 2.1, height: 3.5, material: 'brick' },
    { cx: 33.5, cz: -25.8, lenX: 5.0, lenZ: 0.38, height: 1.42, material: 'brick', blocksCamera: false },

    // SW Jungle Gym South/West walls (alternating tall/chest-high mindgame sightlines!)
    { cx: -30.8, cz: 29, lenX: 5.0, lenZ: 0.38, height: 3.5, material: 'metal' },
    { cx: -23.4, cz: 29, lenX: 5.0, lenZ: 0.38, height: 1.42, material: 'metal', blocksCamera: false },
    { cx: -33.3, cz: 24.5, lenX: 0.38, lenZ: 9.0, height: 3.5, material: 'metal' },

    // SE Storage Loop (diagonal tall/chest-high mindgame loop!)
    { cx: 21, cz: 21.4, lenX: 0.38, lenZ: 5.2, height: 3.5, material: 'metal' },
    { cx: 21, cz: 28.2, lenX: 0.38, lenZ: 5.2, height: 1.42, material: 'metal', blocksCamera: false },
    { cx: 31, cz: 21.3, lenX: 0.38, lenZ: 5.0, height: 1.42, material: 'metal', blocksCamera: false },
    { cx: 31, cz: 28.3, lenX: 0.38, lenZ: 5.0, height: 3.5, material: 'metal' },
  ],
  crates: [
    { cx: 15.2, cz: -23, w: 1.8, h: 2.25, d: 1.8, blocksCamera: true },
    { cx: 19.4, cz: -23, w: 1.8, h: 1.32, d: 1.8, blocksCamera: false },
  ],
  windows: [
    { id: 'window_1', index: 1, cx: -29.2, cz: -23, rotY: 0, width: 1.6 },
    { id: 'window_2', index: 2, cx: 23.8, cz: -31, rotY: 0, width: 1.6 },
    { id: 'window_3', index: 3, cx: 31, cz: -23.2, rotY: Math.PI / 2, width: 1.6 },
    { id: 'window_4', index: 4, cx: 21, cz: 24.8, rotY: Math.PI / 2, width: 1.6 },
  ],
  pallets: [
    { id: 'pallet_1', index: 1, cx: 0, cz: -2.8, rotY: 0 },
    { id: 'pallet_2', index: 2, cx: -23, cz: -28.0, rotY: Math.PI / 2 },
    { id: 'pallet_3', index: 3, cx: 17.3, cz: -23, rotY: 0 },
    { id: 'pallet_4', index: 4, cx: -27.1, cz: 29, rotY: 0 },
    { id: 'pallet_5', index: 5, cx: 31, cz: 24.8, rotY: Math.PI / 2 },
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
  dynamicSpawns: {
    activeGeneratorCount: 7,
    minGenPairDistance: 17.0,
    generatorNodes: [
      { x: 1.5, z: 2.8, rotY: 0, zoneTag: 'foundry' },
      { x: -5.8, z: 1.5, rotY: Math.PI / 2, zoneTag: 'foundry' },
      { x: -16.5, z: -28.0, rotY: Math.PI / 2, zoneTag: 'shack' },
      { x: -28.0, z: -28.0, rotY: 0, zoneTag: 'shack' },
      { x: 25.0, z: -16.5, rotY: 0, zoneTag: 'ne' },
      { x: 34.0, z: -34.0, rotY: Math.PI / 4, zoneTag: 'ne' },
      { x: -26.0, z: 35.0, rotY: Math.PI, zoneTag: 'sw' },
      { x: -36.5, z: 22.0, rotY: Math.PI / 2, zoneTag: 'sw' },
      { x: 26.0, z: 35.0, rotY: Math.PI, zoneTag: 'se' },
      { x: 26.5, z: 21.0, rotY: 0, zoneTag: 'se' },
      { x: -31.0, z: 0.5, rotY: Math.PI / 2, zoneTag: 'west' },
      { x: 31.0, z: -0.5, rotY: -Math.PI / 2, zoneTag: 'east' },
      { x: -6.5, z: -32.0, rotY: 0, zoneTag: 'north' },
      { x: 6.0, z: 32.5, rotY: Math.PI, zoneTag: 'south' },
    ],
    activeChestCount: 3,
    chestNodes: [
      { cx: 8.0, cz: 6.4, rotY: Math.PI },
      { cx: -25.0, cz: -31.7, rotY: 0 },
      { cx: 26.0, cz: 24.8, rotY: 0 },
      { cx: -26.5, cz: 24.5, rotY: 0 },
      { cx: 25.5, cz: -26.0, rotY: 0 },
      { cx: -34.5, cz: -19.0, rotY: Math.PI / 2 },
    ],
    hatchNodes: [
      { x: -19, z: -18 },
      { x: 0, z: -14.5 },
      { x: 14, z: 14.5 },
      { x: -15, z: 19 },
      { x: 19, z: -14 },
    ],
    windowSwapGroups: [
      {
        id: 'foundry_north',
        variants: [
          {
            label: 'Right Window',
            walls: [
              { cx: -7.75, cz: -8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
              { cx: 0.25, cz: -8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
              { cx: 7.05, cz: -8, lenX: 5.9, lenZ: 0.42, height: 4.3, material: 'metal' },
            ],
            window: { cx: 3.3, cz: -8, rotY: 0, width: 1.6 },
          },
          {
            label: 'Left Window',
            walls: [
              { cx: -7.05, cz: -8, lenX: 5.9, lenZ: 0.42, height: 4.3, material: 'metal' },
              { cx: -0.25, cz: -8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
              { cx: 7.75, cz: -8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
            ],
            window: { cx: -3.3, cz: -8, rotY: 0, width: 1.6 },
          },
        ],
      },
      {
        id: 'foundry_south',
        variants: [
          {
            label: 'Left Window',
            walls: [
              { cx: -7.05, cz: 8, lenX: 5.9, lenZ: 0.42, height: 4.3, material: 'metal' },
              { cx: -0.25, cz: 8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
              { cx: 7.75, cz: 8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
            ],
            window: { cx: -3.3, cz: 8, rotY: Math.PI, width: 1.6 },
          },
          {
            label: 'Right Window',
            walls: [
              { cx: -7.75, cz: 8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
              { cx: 0.25, cz: 8, lenX: 4.5, lenZ: 0.42, height: 4.3, material: 'metal' },
              { cx: 7.05, cz: 8, lenX: 5.9, lenZ: 0.42, height: 4.3, material: 'metal' },
            ],
            window: { cx: 3.3, cz: 8, rotY: Math.PI, width: 1.6 },
          },
        ],
      },
      {
        id: 'sw_gym_north',
        variants: [
          {
            label: 'Center Window',
            walls: [
              { cx: -30.6, cz: 20, lenX: 5.4, lenZ: 0.38, height: 3.5, material: 'metal' },
              { cx: -23.6, cz: 20, lenX: 5.4, lenZ: 0.38, height: 3.5, material: 'metal' },
            ],
            window: { cx: -27.1, cz: 20, rotY: 0, width: 1.6 },
          },
          {
            label: 'East-Shifted Window',
            walls: [
              { cx: -29.1, cz: 20, lenX: 8.4, lenZ: 0.38, height: 3.5, material: 'metal' },
              { cx: -22.1, cz: 20, lenX: 2.4, lenZ: 0.38, height: 3.5, material: 'metal' },
            ],
            window: { cx: -24.1, cz: 20, rotY: 0, width: 1.6 },
          },
        ],
      },
    ],
    minPalletPairDistance: 12.0,
    minWindowPairDistance: 10.5,
    palletChoiceGroups: [
      {
        id: 'bf_west_n',
        options: [
          makePalletPairOption('North-South', -22, -10, 0),
          makePalletPairOption('East-West', -25, -8, Math.PI / 2),
        ],
      },
      {
        id: 'bf_west_s',
        options: [
          makePalletPairOption('North-South', -23, 10, 0),
          makePalletPairOption('East-West', -20, 8, Math.PI / 2),
        ],
      },
      {
        id: 'bf_east_n',
        options: [
          makePalletPairOption('North-South', 22, -10, 0),
          makePalletPairOption('East-West', 25, -8, Math.PI / 2),
        ],
      },
      {
        id: 'bf_east_s',
        options: [
          makePalletPairOption('North-South', 23, 10, 0),
          makePalletPairOption('East-West', 20, 8, Math.PI / 2),
        ],
      },
      {
        id: 'bf_north_yard',
        options: [
          makePalletPairOption('East Lane', 4, -25, 0),
          makePalletPairOption('Cross Lane', 7, -23, Math.PI / 2),
        ],
      },
      {
        id: 'bf_south_yard',
        options: [
          makePalletPairOption('West Lane', -5, 24, 0),
          makePalletPairOption('Cross Lane', -8, 22, Math.PI / 2),
        ],
      },
      {
        id: 'bf_nw_mid',
        options: [
          makePalletPairOption('Shack Approach', -11, -18, 0),
          makePalletPairOption('Timber Turn', -14, -20, Math.PI / 2),
        ],
      },
      {
        id: 'bf_se_mid',
        options: [
          makePalletPairOption('Storage Approach', 12, 18, 0),
          makePalletPairOption('Coal Turn', 15, 21, Math.PI / 2),
        ],
      },
    ],
  },
};

// =========================================================================
// MAP 2: CRIMSON ASYLUM (Blood-Moon Ruined Ward — West/East Exit Gates!)
// =========================================================================
export const BLOOD_ASYLUM_LAYOUT: MapLayoutBlueprint = {
  id: 'blood_asylum',
  nameTh: 'โรงพยาบาลจิตเวชร้างสีเลือด',
  nameEn: 'Crimson Asylum',
  shortLabelTh: 'รพ.สีเลือด',
  descTh: 'ตึกผู้ป่วยจิตเวชใต้จันทราสีเลือด สุ่มเครื่องปั่นไฟ/ลูปทุกตา ประตูทางออกตะวันตก-ตะวันออก',
  badgeColor: '#f87171',
  theme: {
    // Haunting Blood-Moon sky above, paired with cool desaturated clinical slate surfaces so Red Blood, Scratch Marks & Auras POP!
    fogColor: 0x160d14,
    fogDensity: 0.0188,
    moonColor: 0xff6b6b,
    haloColor: 0xb91c1c,
    moonPos: [-52, 42, -56],
    moonScale: 1.65,
    hemiSkyColor: 0x867a8f,
    hemiGroundColor: 0x1b2128,
    moonLightColor: 0xd6dfec,
    rimLightColor: 0x7c3448,
    mistColor: 0xc2b8c6,
    shadowTint: [0.92, 0.93, 1.04],
    groundTint: 0x9ba6b0,
    brickTint: 0xadb6be,
    metalTint: 0x9ca6b0,
    woodTint: 0x9c9896,
  },
  structures: {
    floors: [
      { cx: 0, cz: 0, w: 22.2, d: 22.2, material: 'asylum_tile' },
      { cx: -28, cz: 28, w: 10.2, d: 10.2, material: 'asylum_tile' },
      { cx: 27, cz: -27, w: 12.2, d: 12.2, material: 'concrete' },
    ],
    roofs: [
      // Broken asylum ward cross rafters
      { cx: 0, y: 4.5, cz: -7, w: 22.2, h: 0.24, d: 0.4, material: 'iron' },
      { cx: 0, y: 4.5, cz: 0, w: 22.2, h: 0.24, d: 0.4, material: 'iron' },
      { cx: 0, y: 4.5, cz: 7, w: 22.2, h: 0.24, d: 0.4, material: 'iron' },
      // SW Morgue roof
      { cx: -28, y: 3.92, cz: 28, w: 10.8, h: 0.2, d: 10.8, material: 'metal' },
    ],
    lights: [
      // Sickly pale fluorescent ward glow + red emergency corridor lights
      { x: 0, y: 4.0, z: -5.5, color: 0xa7f3d0, intensity: 2.8, distance: 18, decay: 1.7 },
      { x: 0, y: 4.0, z: 5.5, color: 0xf87171, intensity: 2.6, distance: 18, decay: 1.7 },
      { x: -28, y: 3.3, z: 28, color: 0x93c5fd, intensity: 2.4, distance: 15, decay: 1.8 },
      { x: 27, y: 3.4, z: -27, color: 0xf87171, intensity: 2.1, distance: 15, decay: 1.8 },
    ],
  },
  zones: [
    { id: 'main_ward', nameTh: 'ตึกผู้ป่วยจิตเวชกลาง', nameEn: 'Central Asylum Ward', minX: -12, maxX: 12, minZ: -12, maxZ: 12 },
    { id: 'morgue', nameTh: 'ห้องดับจิตฝั่งตะวันตกเฉียงใต้', nameEn: 'SW Ruined Morgue', minX: -36, maxX: -20, minZ: 20, maxZ: 36 },
    { id: 'courtyard_ne', nameTh: 'ลานกักกันผู้ป่วยตะวันออกเฉียงเหนือ', nameEn: 'NE Isolation Courtyard', minX: 18, maxX: 38, minZ: -38, maxZ: -18 },
    { id: 'annex_nw', nameTh: 'ปีกอาคารร้างตะวันตกเฉียงเหนือ', nameEn: 'NW Patient Annex', minX: -38, maxX: -18, minZ: -38, maxZ: -18 },
    { id: 'guard_se', nameTh: 'ป้อมยามตะวันออกเฉียงใต้', nameEn: 'SE Guardhouse', minX: 18, maxX: 38, minZ: 18, maxZ: 38 },
    { id: 'west_gate', nameTh: 'ลานประตูทางออกทิศตะวันตก', nameEn: 'West Exit Yard', minX: -42, maxX: -15, minZ: -14, maxZ: 14 },
    { id: 'east_gate', nameTh: 'ลานประตูทางออกทิศตะวันออก', nameEn: 'East Exit Yard', minX: 15, maxX: 42, minZ: -14, maxZ: 14 },
    { id: 'north_lawn', nameTh: 'สนามหญ้าเหนือ', nameEn: 'North Asylum Lawn', minX: -16, maxX: 16, minZ: -42, maxZ: -14 },
    { id: 'south_lawn', nameTh: 'สนามหญ้าใต้', nameEn: 'South Asylum Lawn', minX: -16, maxX: 16, minZ: 14, maxZ: 42 },
  ],
  walls: [
    ...makePerimeterWalls({ west: true, east: true }, 'plaster'),

    // Central Asylum Main Ward West/East & interior corridor walls (North & South walls flip dynamically in windowSwapGroups!)
    { cx: -11, cz: -6.5, lenX: 0.45, lenZ: 9.0, height: 4.4, material: 'plaster' },
    { cx: -11, cz: 6.5, lenX: 0.45, lenZ: 9.0, height: 4.4, material: 'plaster' },
    { cx: 11, cz: -6.5, lenX: 0.45, lenZ: 9.0, height: 4.4, material: 'plaster' },
    { cx: 11, cz: 6.5, lenX: 0.45, lenZ: 9.0, height: 4.4, material: 'plaster' },
    // Interior corridor walls creating Ward rooms + center pallet choke at (0, 0)
    { cx: -2.2, cz: 0, lenX: 1.5, lenZ: 1.5, height: 3.8, material: 'plaster' },
    { cx: 2.2, cz: 0, lenX: 1.5, lenZ: 1.5, height: 3.8, material: 'plaster' },
    { cx: -6.8, cz: -2.5, lenX: 4.4, lenZ: 0.4, height: 3.6, material: 'plaster' },
    { cx: 6.8, cz: 2.5, lenX: 4.4, lenZ: 0.4, height: 3.6, material: 'plaster' },

    // SW Ruined Morgue (10m x 10m shack-style building, window on north wall, pallet on east doorway)
    { cx: -28, cz: 33, lenX: 10.2, lenZ: 0.4, height: 3.8, material: 'plaster' },
    { cx: -31.5, cz: 23, lenX: 3.0, lenZ: 0.4, height: 3.8, material: 'plaster' },
    { cx: -25.7, cz: 23, lenX: 5.4, lenZ: 0.4, height: 3.8, material: 'plaster' },
    { cx: -33, cz: 24.9, lenX: 0.4, lenZ: 3.8, height: 3.8, material: 'plaster' },
    { cx: -33, cz: 31.1, lenX: 0.4, lenZ: 3.8, height: 3.8, material: 'plaster' },
    { cx: -23, cz: 24.9, lenX: 0.4, lenZ: 3.8, height: 3.8, material: 'plaster' },
    { cx: -23, cz: 31.1, lenX: 0.4, lenZ: 3.8, height: 3.8, material: 'plaster' },

    // NE Isolation Courtyard (alternating tall 3.6m walls & chest-high 1.42m courtyard peek walls, >= 11m window spacing!)
    { cx: 22.35, cz: -33, lenX: 2.7, lenZ: 0.4, height: 3.6, material: 'plaster' },
    { cx: 29.15, cz: -33, lenX: 7.7, lenZ: 0.4, height: 1.42, material: 'plaster', blocksCamera: false },
    { cx: 21, cz: -29.8, lenX: 0.4, lenZ: 6.4, height: 3.6, material: 'plaster' },
    { cx: 33, cz: -29.8, lenX: 0.4, lenZ: 6.4, height: 3.6, material: 'plaster' },
    { cx: 33, cz: -22.8, lenX: 0.4, lenZ: 4.4, height: 3.6, material: 'plaster' },
    { cx: 28.5, cz: -21, lenX: 9.0, lenZ: 0.4, height: 1.42, material: 'plaster', blocksCamera: false },

    // NW Patient Annex Loop (tall West/SW wall + chest-high SE peek wall!)
    { cx: -33, cz: -25.5, lenX: 0.4, lenZ: 9.0, height: 3.5, material: 'metal' },
    { cx: -30.5, cz: -21, lenX: 5.0, lenZ: 0.4, height: 3.5, material: 'metal' },
    { cx: -23.5, cz: -21, lenX: 5.0, lenZ: 0.4, height: 1.42, material: 'metal', blocksCamera: false },

    // SE Guardhouse Loop (diagonal tall/chest-high mindgame walls!)
    { cx: 22, cz: 21.5, lenX: 0.4, lenZ: 5.0, height: 3.5, material: 'wood' },
    { cx: 22, cz: 28.5, lenX: 0.4, lenZ: 5.0, height: 1.42, material: 'wood', blocksCamera: false },
    { cx: 32, cz: 21.5, lenX: 0.4, lenZ: 5.0, height: 1.42, material: 'wood', blocksCamera: false },
    { cx: 32, cz: 28.5, lenX: 0.4, lenZ: 5.0, height: 3.5, material: 'wood' },
  ],
  crates: [
    // NE Courtyard pallet flank (asymmetrical tall cabinet + chest-high hospital bed!)
    { cx: 19.8, cz: -21, w: 1.8, h: 2.25, d: 1.8, blocksCamera: true },
    { cx: 24.0, cz: -21, w: 1.8, h: 1.32, d: 1.8, blocksCamera: false },
  ],
  windows: [
    { id: 'window_1', index: 1, cx: -29.2, cz: 23, rotY: 0, width: 1.6 },
    { id: 'window_2', index: 2, cx: 24.5, cz: -33, rotY: 0, width: 1.6 },
    { id: 'window_3', index: 3, cx: 33, cz: -25.8, rotY: Math.PI / 2, width: 1.6 },
    { id: 'window_4', index: 4, cx: 22, cz: 25.0, rotY: Math.PI / 2, width: 1.6 },
  ],
  pallets: [
    { id: 'pallet_1', index: 1, cx: 0, cz: 0, rotY: 0 },
    { id: 'pallet_2', index: 2, cx: -23, cz: 28.0, rotY: Math.PI / 2 },
    { id: 'pallet_3', index: 3, cx: 21.9, cz: -21, rotY: 0 },
    { id: 'pallet_4', index: 4, cx: -27.0, cz: -21, rotY: 0 },
    { id: 'pallet_5', index: 5, cx: 32, cz: 25.0, rotY: Math.PI / 2 },
  ],
  lockers: [
    { id: 'locker_1', index: 1, cx: -9.5, cz: -9.8, rotY: 0 },
    { id: 'locker_2', index: 2, cx: -8.1, cz: -9.8, rotY: 0 },
    { id: 'locker_3', index: 3, cx: -31.2, cz: 32.1, rotY: Math.PI },
    { id: 'locker_4', index: 4, cx: -29.8, cz: 32.1, rotY: Math.PI },
    { id: 'locker_5', index: 5, cx: -32.1, cz: -27.2, rotY: Math.PI / 2 },
    { id: 'locker_6', index: 6, cx: -32.1, cz: -25.7, rotY: Math.PI / 2 },
    { id: 'locker_7', index: 7, cx: 22.9, cz: 20.6, rotY: Math.PI / 2 },
    { id: 'locker_8', index: 8, cx: 22.9, cz: 22.1, rotY: Math.PI / 2 },
  ],
  chests: [
    { id: 'chest_1', index: 1, cx: 8.6, cz: -8.6, rotY: 0 },
    { id: 'chest_2', index: 2, cx: -25.5, cz: 31.6, rotY: Math.PI },
    { id: 'chest_3', index: 3, cx: 27.0, cz: 25.0, rotY: 0 },
  ],
  generators: [
    { id: 'gen_1', index: 1, x: 0.0, z: -6.5, rotY: 0 },
    { id: 'gen_2', index: 2, x: -1.5, z: 6.5, rotY: Math.PI },
    { id: 'gen_3', index: 3, x: -27.0, z: -36.0, rotY: 0 },
    { id: 'gen_4', index: 4, x: 27.0, z: -27.0, rotY: Math.PI / 2 },
    { id: 'gen_5', index: 5, x: -16.5, z: 28.0, rotY: Math.PI / 2 },
    { id: 'gen_6', index: 6, x: 27.0, z: 35.5, rotY: Math.PI },
    { id: 'gen_7', index: 7, x: 0.0, z: -34.0, rotY: 0 },
  ],
  hooks: [
    { id: 'hook_1', index: 1, x: -35, z: -13, rotY: 0.6 },
    { id: 'hook_2', index: 2, x: -15, z: -15, rotY: 0.4 },
    { id: 'hook_3', index: 3, x: 15, z: -15, rotY: -0.4 },
    { id: 'hook_4', index: 4, x: 35, z: -12, rotY: -1.3 },
    { id: 'hook_5', index: 5, x: -35, z: 13, rotY: 1.5 },
    { id: 'hook_6', index: 6, x: 35, z: 13, rotY: -1.5 },
    { id: 'hook_7', index: 7, x: -15, z: 15, rotY: 2.7 },
    { id: 'hook_8', index: 8, x: 15, z: 15, rotY: -2.7 },
    { id: 'hook_9', index: 9, x: 0, z: 35, rotY: Math.PI },
  ],
  exitGates: [
    { id: 'gate_west', labelTh: 'ประตูทางออกทิศตะวันตก', labelEn: 'West Exit Gate', x: -half + 0.1, z: 0, rotY: Math.PI / 2 },
    { id: 'gate_east', labelTh: 'ประตูทางออกทิศตะวันออก', labelEn: 'East Exit Gate', x: half - 0.1, z: 0, rotY: -Math.PI / 2 },
  ],
  hatchSpots: [
    { id: 'hatch_1', index: 1, x: 0, z: 16.5 },
    { id: 'hatch_2', index: 2, x: -17, z: -6 },
    { id: 'hatch_3', index: 3, x: 17, z: 7 },
  ],
  trees: [
    [-38, -38], [-38, -22], [-38, 22], [-38, 38],
    [38, -38], [38, -20], [38, 22], [38, 38],
    [-20, -38], [-6, -38], [8, -38], [20, -38],
    [-20, 38], [-7, 38], [9, 38], [20, 38],
    [-31, -8], [-31, 9], [31, -8], [31, 9],
    [-19, -18], [19, 17], [-19, 18], [19, -15],
  ],
  barrels: [
    [-14, -5], [14, 5], [-14, 6], [14, -6], [-6, -15], [6, 15],
    [-25, 16], [25, -14], [-35, -34], [35, 34],
    [-6.2, -7.2], [6.2, 7.2], [-29, -4.5], [29, 4.5],
  ],
  survivorSpawns: [
    [-30, -14],
    [-5, -20],
    [26, 14],
    [-10, 34],
  ],
  killerSpawn: [31, -35],
  trapperMapTrapSpots: [
    [-4, -14],
    [4, 14],
    [-16, -2],
    [16, 2],
  ],
  dynamicSpawns: {
    activeGeneratorCount: 7,
    minGenPairDistance: 16.5,
    generatorNodes: [
      { x: 0.0, z: -6.5, rotY: 0, zoneTag: 'ward_n' },
      { x: 7.2, z: -4.8, rotY: -Math.PI / 2, zoneTag: 'ward_n' },
      { x: -1.5, z: 6.5, rotY: Math.PI, zoneTag: 'ward_s' },
      { x: -7.2, z: 4.8, rotY: Math.PI / 2, zoneTag: 'ward_s' },
      { x: -27.0, z: -36.0, rotY: 0, zoneTag: 'nw' },
      { x: -27.0, z: -25.5, rotY: 0, zoneTag: 'nw' },
      { x: 27.0, z: -27.0, rotY: Math.PI / 2, zoneTag: 'ne' },
      { x: 36.0, z: -27.0, rotY: -Math.PI / 2, zoneTag: 'ne' },
      { x: -16.5, z: 28.0, rotY: Math.PI / 2, zoneTag: 'sw' },
      { x: -28.0, z: 28.0, rotY: 0, zoneTag: 'sw' },
      { x: 27.0, z: 35.5, rotY: Math.PI, zoneTag: 'se' },
      { x: 27.0, z: 21.0, rotY: 0, zoneTag: 'se' },
      { x: 0.0, z: -34.0, rotY: 0, zoneTag: 'north' },
      { x: -4.5, z: 33.0, rotY: Math.PI, zoneTag: 'south' },
    ],
    activeChestCount: 3,
    chestNodes: [
      { cx: 8.6, cz: -8.6, rotY: 0 },
      { cx: -25.5, cz: 31.6, rotY: Math.PI },
      { cx: 27.0, cz: 25.0, rotY: 0 },
      { cx: -8.6, cz: 8.6, rotY: Math.PI },
      { cx: 27.0, cz: -31.0, rotY: 0 },
      { cx: -36.0, cz: -25.0, rotY: Math.PI / 2 },
    ],
    hatchNodes: [
      { x: 0, z: 16.5 },
      { x: -17, z: -6 },
      { x: 17, z: 7 },
      { x: 0, z: -16.5 },
      { x: -27, z: 14 },
    ],
    windowSwapGroups: [
      {
        id: 'asylum_ward_north',
        variants: [
          {
            label: 'East Window',
            walls: [
              { cx: -6.5, cz: -11, lenX: 9.0, lenZ: 0.45, height: 4.4, material: 'plaster' },
              { cx: 3.85, cz: -11, lenX: 3.7, lenZ: 0.45, height: 4.4, material: 'plaster' },
              { cx: 9.15, cz: -11, lenX: 3.7, lenZ: 0.45, height: 4.4, material: 'plaster' },
            ],
            window: { cx: 6.5, cz: -11, rotY: 0, width: 1.6 },
          },
          {
            label: 'West Window',
            walls: [
              { cx: -9.15, cz: -11, lenX: 3.7, lenZ: 0.45, height: 4.4, material: 'plaster' },
              { cx: -3.85, cz: -11, lenX: 3.7, lenZ: 0.45, height: 4.4, material: 'plaster' },
              { cx: 6.5, cz: -11, lenX: 9.0, lenZ: 0.45, height: 4.4, material: 'plaster' },
            ],
            window: { cx: -6.5, cz: -11, rotY: 0, width: 1.6 },
          },
        ],
      },
      {
        id: 'asylum_ward_south',
        variants: [
          {
            label: 'West Window',
            walls: [
              { cx: -9.15, cz: 11, lenX: 3.7, lenZ: 0.45, height: 4.4, material: 'plaster' },
              { cx: -3.85, cz: 11, lenX: 3.7, lenZ: 0.45, height: 4.4, material: 'plaster' },
              { cx: 6.5, cz: 11, lenX: 9.0, lenZ: 0.45, height: 4.4, material: 'plaster' },
            ],
            window: { cx: -6.5, cz: 11, rotY: Math.PI, width: 1.6 },
          },
          {
            label: 'East Window',
            walls: [
              { cx: -6.5, cz: 11, lenX: 9.0, lenZ: 0.45, height: 4.4, material: 'plaster' },
              { cx: 3.85, cz: 11, lenX: 3.7, lenZ: 0.45, height: 4.4, material: 'plaster' },
              { cx: 9.15, cz: 11, lenX: 3.7, lenZ: 0.45, height: 4.4, material: 'plaster' },
            ],
            window: { cx: 6.5, cz: 11, rotY: Math.PI, width: 1.6 },
          },
        ],
      },
      {
        id: 'asylum_nw_annex_north',
        variants: [
          {
            label: 'Center Window',
            walls: [
              { cx: -30.4, cz: -30, lenX: 5.2, lenZ: 0.4, height: 3.5, material: 'metal' },
              { cx: -23.6, cz: -30, lenX: 5.2, lenZ: 0.4, height: 3.5, material: 'metal' },
            ],
            window: { cx: -27.0, cz: -30, rotY: 0, width: 1.6 },
          },
          {
            label: 'East-Shifted Window',
            walls: [
              { cx: -29.0, cz: -30, lenX: 8.0, lenZ: 0.4, height: 3.5, material: 'metal' },
              { cx: -22.2, cz: -30, lenX: 2.4, lenZ: 0.4, height: 3.5, material: 'metal' },
            ],
            window: { cx: -24.2, cz: -30, rotY: 0, width: 1.6 },
          },
        ],
      },
    ],
    minPalletPairDistance: 12.0,
    minWindowPairDistance: 10.5,
    palletChoiceGroups: [
      {
        id: 'asylum_nw_lawn',
        options: [
          makePalletPairOption('East-West', -9, -28, Math.PI / 2),
          makePalletPairOption('North-South', -10, -23, 0),
        ],
      },
      {
        id: 'asylum_ne_lawn',
        options: [
          makePalletPairOption('East-West', 9, -28, Math.PI / 2),
          makePalletPairOption('North-South', 10, -23, 0),
        ],
      },
      {
        id: 'asylum_sw_lawn',
        options: [
          makePalletPairOption('East-West', -9, 28, Math.PI / 2),
          makePalletPairOption('North-South', -10, 23, 0),
        ],
      },
      {
        id: 'asylum_se_lawn',
        options: [
          makePalletPairOption('East-West', 9, 28, Math.PI / 2),
          makePalletPairOption('North-South', 10, 23, 0),
        ],
      },
      {
        id: 'asylum_west_approach',
        options: [
          makePalletPairOption('Center Lane', -24, 0, Math.PI / 2),
          makePalletPairOption('North Offset', -21, -4.5, 0),
        ],
      },
      {
        id: 'asylum_east_approach',
        options: [
          makePalletPairOption('Center Lane', 24, 0, Math.PI / 2),
          makePalletPairOption('South Offset', 21, 4.5, 0),
        ],
      },
      {
        id: 'asylum_west_far',
        options: [
          makePalletPairOption('West Gate North', -36, -6, 0),
          makePalletPairOption('West Gate South', -35, 6, 0),
        ],
      },
      {
        id: 'asylum_east_far',
        options: [
          makePalletPairOption('East Gate South', 36, 6, 0),
          makePalletPairOption('East Gate North', 35, -6, 0),
        ],
      },
    ],
  },
};

// =========================================================================
// MAP 3: WHISPERING CATACOMBS (Emerald Mist Chapel & Woods — N/E Gates!)
// =========================================================================
export const GRAVEYARD_WOODS_LAYOUT: MapLayoutBlueprint = {
  id: 'graveyard_woods',
  nameTh: 'ป่าสุสานหมอกมรณะ',
  nameEn: 'Whispering Catacombs',
  shortLabelTh: 'ป่าสุสาน',
  descTh: 'โบสถ์ร้างและสุสานกลางป่าหมอกเขียวมรณะ สุ่มเครื่องปั่นไฟ/ลูปทุกตา ประตูทางออกเหนือ-ตะวันออก',
  badgeColor: '#34d399',
  theme: {
    // Deep muted moss-slate graveyard earth & gothic limestone for razor-sharp contrast with fiery Scratch Marks, Blood & Gold Auras!
    fogColor: 0x081615,
    fogDensity: 0.0192,
    moonColor: 0xd1fae5,
    haloColor: 0x0f766e,
    moonPos: [18, 56, -72],
    moonScale: 1.25,
    hemiSkyColor: 0x528f88,
    hemiGroundColor: 0x152420,
    moonLightColor: 0xbceee0,
    rimLightColor: 0x5c4f91,
    mistColor: 0x78d9b8,
    shadowTint: [0.85, 1.01, 0.99],
    groundTint: 0x8fa89e,
    brickTint: 0x94a6a1,
    metalTint: 0x8ca09c,
    woodTint: 0x8a9486,
  },
  structures: {
    floors: [
      { cx: -13, cz: 0, w: 18.2, d: 16.2, material: 'wood' },
      { cx: 28, cz: 28, w: 10.2, d: 10.2, material: 'wood' },
      { cx: 11, cz: 0, w: 12.0, d: 12.0, material: 'cobble' },
    ],
    roofs: [
      // Sunken Chapel wooden roof beams
      { cx: -13, y: 4.45, cz: -5, w: 18.4, h: 0.25, d: 0.35, material: 'wood' },
      { cx: -13, y: 4.45, cz: 0, w: 18.4, h: 0.25, d: 0.35, material: 'wood' },
      { cx: -13, y: 4.45, cz: 5, w: 18.4, h: 0.25, d: 0.35, material: 'wood' },
      // SE Bone Shack roof
      { cx: 28, y: 3.92, cz: 28, w: 10.8, h: 0.2, d: 10.8, material: 'wood' },
    ],
    lights: [
      // Ghostly violet chapel altar light + toxic emerald plaza brazier + warm shack lantern
      { x: -13, y: 3.8, z: 0, color: 0xa78bfa, intensity: 3.0, distance: 19, decay: 1.6 },
      { x: 11, y: 3.4, z: 0, color: 0x34d399, intensity: 2.4, distance: 17, decay: 1.7 },
      { x: 28, y: 3.2, z: 28, color: 0xf59e0b, intensity: 2.2, distance: 14, decay: 1.8 },
    ],
  },
  zones: [
    { id: 'chapel', nameTh: 'โบสถ์ร้างกลางสุสาน', nameEn: 'Sunken Chapel', minX: -23, maxX: -3, minZ: -9, maxZ: 9 },
    { id: 'ritual_plaza', nameTh: 'ลานพิธีกรรมหินโบราณ', nameEn: 'Ritual Clearing', minX: 4, maxX: 20, minZ: -11, maxZ: 11 },
    { id: 'bone_shack', nameTh: 'กระท่อมกระดูกตะวันออกเฉียงใต้', nameEn: 'SE Bone Shack', minX: 21, maxX: 36, minZ: 21, maxZ: 36 },
    { id: 'mausoleum_nw', nameTh: 'สุสานหินตะวันตกเฉียงเหนือ', nameEn: 'NW Mausoleum', minX: -38, maxX: -18, minZ: -38, maxZ: -18 },
    { id: 'catacombs_ne', nameTh: 'กำแพงสุสานตะวันออกเฉียงเหนือ', nameEn: 'NE Catacombs', minX: 18, maxX: 38, minZ: -38, maxZ: -18 },
    { id: 'timber_sw', nameTh: 'ป่าสนตะวันตกเฉียงใต้', nameEn: 'SW Whispering Woods', minX: -38, maxX: -18, minZ: 18, maxZ: 38 },
    { id: 'north_gate', nameTh: 'ลานประตูทางออกทิศเหนือ', nameEn: 'North Exit Yard', minX: -14, maxX: 14, minZ: -42, maxZ: -16 },
    { id: 'east_gate', nameTh: 'ลานประตูทางออกทิศตะวันออก', nameEn: 'East Exit Yard', minX: 20, maxX: 42, minZ: -14, maxZ: 14 },
  ],
  walls: [
    ...makePerimeterWalls({ north: true, east: true }, 'stone'),

    // West-Central Sunken Gothic Chapel West/East walls & pillars (North & South walls flip dynamically in windowSwapGroups!)
    { cx: -22, cz: -5, lenX: 0.42, lenZ: 6.0, height: 4.3, material: 'stone' },
    { cx: -22, cz: 5, lenX: 0.42, lenZ: 6.0, height: 4.3, material: 'stone' },
    { cx: -4, cz: -5, lenX: 0.42, lenZ: 6.0, height: 4.3, material: 'stone' },
    { cx: -4, cz: 5, lenX: 0.42, lenZ: 6.0, height: 4.3, material: 'stone' },
    // Chapel interior pillars framing altar pallet at (-13, 0)
    { cx: -15.2, cz: 0, lenX: 1.4, lenZ: 1.4, height: 3.7, material: 'stone' },
    { cx: -10.8, cz: 0, lenX: 1.4, lenZ: 1.4, height: 3.7, material: 'stone' },

    // Ritual Clearing 4 corner stone monoliths around (11, 0)
    { cx: 6, cz: -6, lenX: 1.8, lenZ: 1.8, height: 3.4, material: 'stone' },
    { cx: 16, cz: -6, lenX: 1.8, lenZ: 1.8, height: 3.4, material: 'stone' },
    { cx: 6, cz: 6, lenX: 1.8, lenZ: 1.8, height: 3.4, material: 'stone' },
    { cx: 16, cz: 6, lenX: 1.8, lenZ: 1.8, height: 3.4, material: 'stone' },

    // SE Bone Shack (10m x 10m centered at 28, 28 — window on north wall, pallet on west doorway!)
    { cx: 28, cz: 33, lenX: 10.2, lenZ: 0.38, height: 3.8, material: 'wood' },
    { cx: 24.5, cz: 23, lenX: 3.0, lenZ: 0.38, height: 3.8, material: 'wood' },
    { cx: 30.3, cz: 23, lenX: 5.4, lenZ: 0.38, height: 3.8, material: 'wood' },
    { cx: 23, cz: 24.9, lenX: 0.38, lenZ: 3.8, height: 3.8, material: 'wood' },
    { cx: 23, cz: 31.1, lenX: 0.38, lenZ: 3.8, height: 3.8, material: 'wood' },
    { cx: 33, cz: 24.9, lenX: 0.38, lenZ: 3.8, height: 3.8, material: 'wood' },
    { cx: 33, cz: 31.1, lenX: 0.38, lenZ: 3.8, height: 3.8, material: 'wood' },

    // NW Mausoleum Ruins (alternating tall 3.6m stone walls & chest-high 1.42m ruined stone peek walls, >= 10.6m window spacing!)
    { cx: -31.5, cz: -31, lenX: 3.0, lenZ: 0.4, height: 1.42, material: 'stone', blocksCamera: false },
    { cx: -25.2, cz: -31, lenX: 6.4, lenZ: 0.4, height: 3.6, material: 'stone' },
    { cx: -33, cz: -28.0, lenX: 0.4, lenZ: 6.0, height: 3.6, material: 'stone' },
    { cx: -22, cz: -27.2, lenX: 0.4, lenZ: 6.4, height: 3.6, material: 'stone' },
    { cx: -22, cz: -21.4, lenX: 0.4, lenZ: 2.0, height: 1.42, material: 'stone', blocksCamera: false },

    // NE Catacombs Loop (diagonal tall/chest-high gothic crypt mindgame walls!)
    { cx: 21, cz: -29, lenX: 0.4, lenZ: 6.0, height: 1.42, material: 'stone', blocksCamera: false },
    { cx: 24.2, cz: -32, lenX: 6.4, lenZ: 0.4, height: 3.5, material: 'stone' },
    { cx: 31, cz: -29.2, lenX: 0.4, lenZ: 5.6, height: 3.5, material: 'stone' },
    { cx: 31, cz: -22.2, lenX: 0.4, lenZ: 5.2, height: 1.42, material: 'stone', blocksCamera: false },

    // SW Whispering Woods Fence Loop (tall West/SW timber + chest-high SE peek fence!)
    { cx: -33.5, cz: 25.5, lenX: 0.38, lenZ: 9.0, height: 3.4, material: 'wood' },
    { cx: -31.0, cz: 30, lenX: 5.0, lenZ: 0.38, height: 3.4, material: 'wood' },
    { cx: -23.5, cz: 30, lenX: 5.2, lenZ: 0.38, height: 1.42, material: 'wood', blocksCamera: false },
  ],
  crates: [
    // NE Catacomb pallet flank (tall mausoleum + chest-high carved stone sarcophagus!)
    { cx: 23.0, cz: -22, w: 1.8, h: 2.25, d: 1.8, blocksCamera: true },
    { cx: 27.2, cz: -22, w: 1.8, h: 1.32, d: 1.8, blocksCamera: false },
  ],
  windows: [
    { id: 'window_1', index: 1, cx: 26.8, cz: 23, rotY: 0, width: 1.6 },
    { id: 'window_2', index: 2, cx: -29.2, cz: -31, rotY: 0, width: 1.6 },
    { id: 'window_3', index: 3, cx: -22, cz: -23.2, rotY: Math.PI / 2, width: 1.6 },
    { id: 'window_4', index: 4, cx: 31, cz: -25.6, rotY: Math.PI / 2, width: 1.6 },
  ],
  pallets: [
    { id: 'pallet_1', index: 1, cx: -13, cz: 0, rotY: 0 },
    { id: 'pallet_2', index: 2, cx: 23, cz: 28.0, rotY: Math.PI / 2 },
    { id: 'pallet_3', index: 3, cx: 25.1, cz: -22, rotY: 0 },
    { id: 'pallet_4', index: 4, cx: -27.3, cz: 30, rotY: 0 },
    { id: 'pallet_5', index: 5, cx: -27.5, cz: -23, rotY: 0 },
  ],
  lockers: [
    { id: 'locker_1', index: 1, cx: -20.5, cz: -7.1, rotY: 0 },
    { id: 'locker_2', index: 2, cx: -19.1, cz: -7.1, rotY: 0 },
    { id: 'locker_3', index: 3, cx: 29.8, cz: 32.1, rotY: Math.PI },
    { id: 'locker_4', index: 4, cx: 31.2, cz: 32.1, rotY: Math.PI },
    { id: 'locker_5', index: 5, cx: -32.6, cz: 23.4, rotY: Math.PI / 2 },
    { id: 'locker_6', index: 6, cx: -32.6, cz: 24.9, rotY: Math.PI / 2 },
    { id: 'locker_7', index: 7, cx: 21.9, cz: -29.8, rotY: Math.PI / 2 },
    { id: 'locker_8', index: 8, cx: 21.9, cz: -28.3, rotY: Math.PI / 2 },
  ],
  chests: [
    { id: 'chest_1', index: 1, cx: -6.2, cz: 6.4, rotY: Math.PI },
    { id: 'chest_2', index: 2, cx: 25.5, cz: 31.6, rotY: Math.PI },
    { id: 'chest_3', index: 3, cx: -28.5, cz: -28.8, rotY: 0 },
  ],
  generators: [
    { id: 'gen_1', index: 1, x: -13.0, z: -4.2, rotY: 0 },
    { id: 'gen_2', index: 2, x: 11.0, z: -8.5, rotY: 0 },
    { id: 'gen_3', index: 3, x: -27.0, z: -36.5, rotY: 0 },
    { id: 'gen_4', index: 4, x: 26.0, z: -35.5, rotY: 0 },
    { id: 'gen_5', index: 5, x: -27.0, z: 35.5, rotY: Math.PI },
    { id: 'gen_6', index: 6, x: 16.5, z: 28.0, rotY: -Math.PI / 2 },
    { id: 'gen_7', index: 7, x: 31.0, z: 0.0, rotY: -Math.PI / 2 },
  ],
  hooks: [
    { id: 'hook_1', index: 1, x: -35, z: -13, rotY: 0.5 },
    { id: 'hook_2', index: 2, x: -11, z: -33, rotY: 0 },
    { id: 'hook_3', index: 3, x: 11, z: -33, rotY: -0.4 },
    { id: 'hook_4', index: 4, x: 36, z: -14, rotY: -1.4 },
    { id: 'hook_5', index: 5, x: 0, z: 0, rotY: 1.5 },
    { id: 'hook_6', index: 6, x: 24, z: 12, rotY: -1.8 },
    { id: 'hook_7', index: 7, x: -35, z: 13, rotY: 1.3 },
    { id: 'hook_8', index: 8, x: -12, z: 34, rotY: 3.0 },
    { id: 'hook_9', index: 9, x: 8, z: 34, rotY: -2.8 },
  ],
  exitGates: [
    { id: 'gate_north', labelTh: 'ประตูทางออกทิศเหนือ', labelEn: 'North Exit Gate', x: 0, z: -half + 0.1, rotY: 0 },
    { id: 'gate_east', labelTh: 'ประตูทางออกทิศตะวันออก', labelEn: 'East Exit Gate', x: half - 0.1, z: 0, rotY: -Math.PI / 2 },
  ],
  hatchSpots: [
    { id: 'hatch_1', index: 1, x: 1.5, z: 14.5 },
    { id: 'hatch_2', index: 2, x: -17, z: -14 },
    { id: 'hatch_3', index: 3, x: 24, z: -12 },
  ],
  trees: [
    [-38, -38], [-38, -22], [-38, -6], [-38, 8], [-38, 24], [-38, 38],
    [-20, -38], [-8, -38], [8, -38], [18, -38], [38, -38], [38, -22],
    [38, -9], [38, 10], [38, 24], [38, 38], [20, 38], [6, 38],
    [-6, 38], [-19, 38], [-27, -14], [-27, 14], [0, -14], [0, 14],
    [18, -14], [18, 16], [28, -10], [28, 16], [-3, -26], [-3, 28],
    [15, -28], [15, 34], [-35, -3], [34, -30],
  ],
  barrels: [
    // Rendered as tilted Gothic Stone Tombstones, Celtic Crosses & Emerald Stone Lanterns!
    [-2, -9], [-2, 9], [18, -2], [18, 4], [-24, -18], [21, 22], [-18, 16], [12, -14],
    [-9, -15], [-16, -15], [-9, 15], [-16, 15], [4, -17], [4, 17],
    [22, -14], [25, -8], [-29, -8], [-29, 8],
  ],
  survivorSpawns: [
    [-25, 13],
    [-5, 29],
    [14, 14],
    [-6, -26],
  ],
  killerSpawn: [31, -34],
  trapperMapTrapSpots: [
    [-1, -6],
    [4, 8],
    [-22, 13],
    [19, -15],
  ],
  dynamicSpawns: {
    activeGeneratorCount: 7,
    minGenPairDistance: 16.5,
    generatorNodes: [
      { x: -13.0, z: -4.2, rotY: 0, zoneTag: 'chapel' },
      { x: -13.0, z: 4.2, rotY: Math.PI, zoneTag: 'chapel' },
      { x: 11.0, z: -9.5, rotY: 0, zoneTag: 'ritual' },
      { x: 11.0, z: 9.5, rotY: Math.PI, zoneTag: 'ritual' },
      { x: -27.0, z: -36.5, rotY: 0, zoneTag: 'nw' },
      { x: -36.0, z: -25.0, rotY: Math.PI / 2, zoneTag: 'nw' },
      { x: 26.0, z: -35.5, rotY: 0, zoneTag: 'ne' },
      { x: 35.0, z: -25.0, rotY: -Math.PI / 2, zoneTag: 'ne' },
      { x: -27.0, z: 35.5, rotY: Math.PI, zoneTag: 'sw' },
      { x: -27.5, z: 25.5, rotY: 0, zoneTag: 'sw' },
      { x: 16.5, z: 28.0, rotY: -Math.PI / 2, zoneTag: 'se' },
      { x: 28.0, z: 28.0, rotY: 0, zoneTag: 'se' },
      { x: 31.0, z: 0.0, rotY: -Math.PI / 2, zoneTag: 'east' },
      { x: -5.0, z: -34.0, rotY: 0, zoneTag: 'north' },
    ],
    activeChestCount: 3,
    chestNodes: [
      { cx: -6.2, cz: 6.4, rotY: Math.PI },
      { cx: 25.5, cz: 31.6, rotY: Math.PI },
      { cx: -28.5, cz: -28.8, rotY: 0 },
      { cx: 26.0, cz: -28.0, rotY: 0 },
      { cx: -27.0, cz: 27.5, rotY: Math.PI },
      { cx: 10.5, cz: 12.5, rotY: 0 },
    ],
    hatchNodes: [
      { x: 1.5, z: 14.5 },
      { x: -17, z: -14 },
      { x: 24, z: -12 },
      { x: -17, z: 14 },
      { x: 4, z: -13 },
    ],
    windowSwapGroups: [
      {
        id: 'chapel_north',
        variants: [
          {
            label: 'East Window',
            walls: [
              { cx: -16.15, cz: -8, lenX: 11.7, lenZ: 0.42, height: 4.3, material: 'stone' },
              { cx: -6.35, cz: -8, lenX: 4.7, lenZ: 0.42, height: 4.3, material: 'stone' },
            ],
            window: { cx: -9.5, cz: -8, rotY: 0, width: 1.6 },
          },
          {
            label: 'West Window',
            walls: [
              { cx: -19.65, cz: -8, lenX: 4.7, lenZ: 0.42, height: 4.3, material: 'stone' },
              { cx: -9.85, cz: -8, lenX: 11.7, lenZ: 0.42, height: 4.3, material: 'stone' },
            ],
            window: { cx: -16.5, cz: -8, rotY: 0, width: 1.6 },
          },
        ],
      },
      {
        id: 'chapel_south',
        variants: [
          {
            label: 'West Window',
            walls: [
              { cx: -19.65, cz: 8, lenX: 4.7, lenZ: 0.42, height: 4.3, material: 'stone' },
              { cx: -9.85, cz: 8, lenX: 11.7, lenZ: 0.42, height: 4.3, material: 'stone' },
            ],
            window: { cx: -16.5, cz: 8, rotY: Math.PI, width: 1.6 },
          },
          {
            label: 'East Window',
            walls: [
              { cx: -16.15, cz: 8, lenX: 11.7, lenZ: 0.42, height: 4.3, material: 'stone' },
              { cx: -6.35, cz: 8, lenX: 4.7, lenZ: 0.42, height: 4.3, material: 'stone' },
            ],
            window: { cx: -9.5, cz: 8, rotY: Math.PI, width: 1.6 },
          },
        ],
      },
      {
        id: 'sw_woods_north',
        variants: [
          {
            label: 'Center Window',
            walls: [
              { cx: -30.8, cz: 21, lenX: 5.4, lenZ: 0.38, height: 3.4, material: 'wood' },
              { cx: -23.7, cz: 21, lenX: 5.6, lenZ: 0.38, height: 3.4, material: 'wood' },
            ],
            window: { cx: -27.3, cz: 21, rotY: 0, width: 1.6 },
          },
          {
            label: 'West-Shifted Window',
            walls: [
              { cx: -32.2, cz: 21, lenX: 2.6, lenZ: 0.38, height: 3.4, material: 'wood' },
              { cx: -25.1, cz: 21, lenX: 8.4, lenZ: 0.38, height: 3.4, material: 'wood' },
            ],
            window: { cx: -30.1, cz: 21, rotY: 0, width: 1.6 },
          },
        ],
      },
    ],
    minPalletPairDistance: 12.0,
    minWindowPairDistance: 10.5,
    palletChoiceGroups: [
      {
        id: 'cat_ritual_center',
        options: [
          makePalletPairOption('East-West', 11, 0, Math.PI / 2),
          makePalletPairOption('North-South', 11, 0, 0),
        ],
      },
      {
        id: 'cat_chapel_north',
        options: [
          makePalletPairOption('North-South', -13, -22, 0),
          makePalletPairOption('East-West', -10, -20, Math.PI / 2),
        ],
      },
      {
        id: 'cat_chapel_south',
        options: [
          makePalletPairOption('North-South', -13, 22, 0),
          makePalletPairOption('East-West', -10, 20, Math.PI / 2),
        ],
      },
      {
        id: 'cat_ne_approach',
        options: [
          makePalletPairOption('North-South', 10, -20, 0),
          makePalletPairOption('East-West', 13, -23, Math.PI / 2),
        ],
      },
      {
        id: 'cat_se_approach',
        options: [
          makePalletPairOption('North-South', 10, 22, 0),
          makePalletPairOption('East-West', 13, 19, Math.PI / 2),
        ],
      },
      {
        id: 'cat_west_graveyard',
        options: [
          makePalletPairOption('North-South', -30, 0, 0),
          makePalletPairOption('East-West', -30, -3.5, Math.PI / 2),
        ],
      },
      {
        id: 'cat_south_center',
        options: [
          makePalletPairOption('South Graveyard', 1, 34, 0),
          makePalletPairOption('South Approach', 4, 30, Math.PI / 2),
        ],
      },
      {
        id: 'cat_east_yard',
        options: [
          makePalletPairOption('East South', 34, 14, 0),
          makePalletPairOption('East North', 35, -7, Math.PI / 2),
        ],
      },
    ],
  },
};

// =========================================================================
// MAP REGISTRY
// =========================================================================
export const MAPS_LIST: ReadonlyArray<MapLayoutBlueprint> = [
  MACMILLAN_LAYOUT,
  BLOOD_ASYLUM_LAYOUT,
  GRAVEYARD_WOODS_LAYOUT,
];

export const MAP_BY_ID: Record<MapId, MapLayoutBlueprint> = {
  blackforge: MACMILLAN_LAYOUT,
  blood_asylum: BLOOD_ASYLUM_LAYOUT,
  graveyard_woods: GRAVEYARD_WOODS_LAYOUT,
};

export function getMapLayout(mapId?: MapId | string | null): MapLayoutBlueprint {
  if (mapId && mapId in MAP_BY_ID) {
    return MAP_BY_ID[mapId as MapId];
  }
  return MACMILLAN_LAYOUT;
}

export const DEFAULT_MAP_SEED = 133742;

export function getDynamicMapLayout(
  mapId?: MapId | string | null,
  seed: number = DEFAULT_MAP_SEED,
): MapLayoutBlueprint {
  return resolveDynamicMapLayout(getMapLayout(mapId), seed);
}

export function pickRandomMapId(): MapId {
  return MAPS_LIST[Math.floor(Math.random() * MAPS_LIST.length)].id;
}

export function lookupZoneName(x: number, z: number, zones: MapZone[] = MACMILLAN_LAYOUT.zones): string {
  for (const zDef of zones) {
    if (x >= zDef.minX && x <= zDef.maxX && z >= zDef.minZ && z <= zDef.maxZ) {
      return `${zDef.nameTh} (${zDef.nameEn})`;
    }
  }
  return 'ป่าหมอกรอบนอก (Outer Woods)';
}
