import type {
  ChestBlueprint,
  CrateBlueprint,
  GeneratorBlueprint,
  HatchBlueprint,
  MapLayoutBlueprint,
  PalletBlueprint,
  WallBlueprint,
  WindowBlueprint,
} from './MapLayoutData';

export interface GeneratorSpawnNode {
  x: number;
  z: number;
  rotY: number;
  zoneTag: string;
}

export interface ChestSpawnNode {
  cx: number;
  cz: number;
  rotY: number;
}

export interface HatchSpawnNode {
  x: number;
  z: number;
}

export interface WindowSwapVariant {
  label: string;
  walls: WallBlueprint[];
  window: { cx: number; cz: number; rotY: number; width: number };
}

export interface WindowSwapGroupBlueprint {
  id: string;
  variants: [WindowSwapVariant, WindowSwapVariant];
}

export interface PalletChoiceOption {
  label: string;
  pallet: { cx: number; cz: number; rotY: number };
  crates: CrateBlueprint[];
}

export interface PalletChoiceGroupBlueprint {
  id: string;
  options: [PalletChoiceOption, PalletChoiceOption];
}

export interface DynamicSpawnsBlueprint {
  /** 12-15 candidate generator nodes; 7 are activated per match with Anti-3-Gen spread! */
  generatorNodes: GeneratorSpawnNode[];
  activeGeneratorCount: number;
  /** Minimum pairwise distance (meters) between any two active generators */
  minGenPairDistance: number;
  /** 6-8 candidate supply chest spots; 3 are activated per match with minimum spread */
  chestNodes: ChestSpawnNode[];
  activeChestCount: number;
  /** 5+ candidate hatch spots shuffled per match */
  hatchNodes: HatchSpawnNode[];
  /** Wall spans whose Window Vault flips Left <-> Right per match */
  windowSwapGroups: WindowSwapGroupBlueprint[];
  /** Loop blocks containing 2 candidate Pallet spots where 1 spawns per match */
  palletChoiceGroups: PalletChoiceGroupBlueprint[];
}

export interface ThreeGenMetrics {
  minPairDistance: number;
  minTrianglePerimeter: number;
  minTriangleMaxEdge: number;
}

/**
 * Deterministic 32-bit PRNG (Mulberry32) so Client 3D & Node.js Authoritative Server
 * produce millimeter-identical dynamic maps from the same numeric seed.
 */
export function createSeededRng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateRandomMapSeed(): number {
  return Math.floor(10000 + Math.random() * 89999999);
}

function dist2D(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

/**
 * Computes pairwise minimum spacing and the tightest possible 3-Gen triangle metrics
 * among a set of active generator positions.
 */
export function evaluateThreeGenSpread(
  gens: ReadonlyArray<{ x: number; z: number }>,
): ThreeGenMetrics {
  let minPairDistance = Infinity;
  let minTrianglePerimeter = Infinity;
  let minTriangleMaxEdge = Infinity;

  const n = gens.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = dist2D(gens[i].x, gens[i].z, gens[j].x, gens[j].z);
      if (d < minPairDistance) minPairDistance = d;
    }
  }

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const dij = dist2D(gens[i].x, gens[i].z, gens[j].x, gens[j].z);
      for (let k = j + 1; k < n; k++) {
        const djk = dist2D(gens[j].x, gens[j].z, gens[k].x, gens[k].z);
        const dik = dist2D(gens[i].x, gens[i].z, gens[k].x, gens[k].z);
        const perim = dij + djk + dik;
        const maxEdge = Math.max(dij, djk, dik);
        if (perim < minTrianglePerimeter) minTrianglePerimeter = perim;
        if (maxEdge < minTriangleMaxEdge) minTriangleMaxEdge = maxEdge;
      }
    }
  }

  return {
    minPairDistance: Number.isFinite(minPairDistance) ? minPairDistance : 0,
    minTrianglePerimeter: Number.isFinite(minTrianglePerimeter) ? minTrianglePerimeter : 0,
    minTriangleMaxEdge: Number.isFinite(minTriangleMaxEdge) ? minTriangleMaxEdge : 0,
  };
}

function shuffleInPlace<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Selects `targetCount` (7) active generators from 12-15 spawn nodes using:
 * 1) Hard minimum pairwise distance check
 * 2) Anti-3-Gen dispersion scoring (maximizing the tightest 3-gen triangle perimeter & span)
 * 3) Top-quantile seeded choice so layouts remain varied & unpredictable every match!
 */
export function selectAntiThreeGenGenerators(
  nodes: ReadonlyArray<GeneratorSpawnNode>,
  targetCount: number,
  minPairDist: number,
  rng: () => number,
): GeneratorSpawnNode[] {
  if (nodes.length <= targetCount) {
    return [...nodes];
  }

  interface ScoredCandidate {
    picked: GeneratorSpawnNode[];
    metrics: ThreeGenMetrics;
    score: number;
  }

  const candidates: ScoredCandidate[] = [];
  const attempts = 220;

  for (let t = 0; t < attempts; t++) {
    const pool = shuffleInPlace([...nodes], rng);
    const picked: GeneratorSpawnNode[] = [];
    const usedZoneTags = new Set<string>();

    // First pass: respect both minimum distance and unique zone tags for wide map distribution
    for (const node of pool) {
      if (picked.length >= targetCount) break;
      if (usedZoneTags.has(node.zoneTag)) continue;
      if (picked.every((p) => dist2D(p.x, p.z, node.x, node.z) >= minPairDist)) {
        picked.push(node);
        usedZoneTags.add(node.zoneTag);
      }
    }

    // Second pass: fill remaining slots respecting minimum distance
    if (picked.length < targetCount) {
      for (const node of pool) {
        if (picked.length >= targetCount) break;
        if (picked.includes(node)) continue;
        if (picked.every((p) => dist2D(p.x, p.z, node.x, node.z) >= minPairDist)) {
          picked.push(node);
        }
      }
    }

    // Graceful fallback if minPairDist was slightly too strict for this shuffle order
    if (picked.length < targetCount) {
      const relaxed = minPairDist * 0.85;
      for (const node of pool) {
        if (picked.length >= targetCount) break;
        if (picked.includes(node)) continue;
        if (picked.every((p) => dist2D(p.x, p.z, node.x, node.z) >= relaxed)) {
          picked.push(node);
        }
      }
    }

    if (picked.length === targetCount) {
      const metrics = evaluateThreeGenSpread(picked);
      // Heavy weight on anti-3-gen triangle perimeter + minimum distance so no 3 gens clump up
      const meetsHardMin = metrics.minPairDistance >= minPairDist ? 100 : 0;
      const score =
        meetsHardMin +
        metrics.minTrianglePerimeter * 1.4 +
        metrics.minTriangleMaxEdge * 1.6 +
        metrics.minPairDistance * 2.0;
      candidates.push({ picked, metrics, score });
    }
  }

  if (candidates.length === 0) {
    return shuffleInPlace([...nodes], rng).slice(0, targetCount);
  }

  candidates.sort((a, b) => b.score - a.score);
  // Pick randomly among the top 22% highest-anti-3-gen layouts so every game feels fresh AND fair!
  const topBand = Math.max(1, Math.min(28, Math.ceil(candidates.length * 0.22)));
  const chosenIdx = Math.floor(rng() * topBand);
  return candidates[chosenIdx].picked;
}

function selectSpreadChests(
  nodes: ReadonlyArray<ChestSpawnNode>,
  targetCount: number,
  minDist: number,
  rng: () => number,
): ChestSpawnNode[] {
  if (nodes.length <= targetCount) return [...nodes];

  let best: ChestSpawnNode[] = [];
  let bestMinDist = -1;

  for (let attempt = 0; attempt < 40; attempt++) {
    const pool = shuffleInPlace([...nodes], rng);
    const picked: ChestSpawnNode[] = [];
    for (const node of pool) {
      if (picked.length >= targetCount) break;
      if (picked.every((p) => dist2D(p.cx, p.cz, node.cx, node.cz) >= minDist)) {
        picked.push(node);
      }
    }
    if (picked.length === targetCount) {
      return picked;
    }
    if (picked.length > best.length) {
      best = picked;
      bestMinDist = minDist;
    }
  }

  if (best.length < targetCount) {
    const pool = shuffleInPlace([...nodes], rng);
    for (const node of pool) {
      if (best.length >= targetCount) break;
      if (!best.includes(node)) best.push(node);
    }
    void bestMinDist;
  }
  return best;
}

/**
 * Resolves a base MapLayoutBlueprint + deterministic seed into a concrete, match-ready
 * MapLayoutBlueprint with:
 * - 7 Anti-3-Gen spaced Generators chosen from 12-15 candidate Spawn Nodes
 * - 3 spread Supply Chests chosen from 6+ candidate Chest Nodes
 * - Shuffled Hatch Spawn Spots
 * - RNG-flipped Windows (Left <-> Right) with watertight wall segments
 * - RNG-selected Pallet Sub-Spawns (1 of 2 positions per loop block) with matching cover crates
 */
export function resolveDynamicMapLayout(
  base: MapLayoutBlueprint,
  seed: number,
): MapLayoutBlueprint {
  const dyn = base.dynamicSpawns;
  if (!dyn) {
    return base;
  }

  const rng = createSeededRng(seed);

  // 1. Dynamic Anti-3-Gen Generator Spawning (12-15 nodes -> 7 active)
  const pickedGenNodes = selectAntiThreeGenGenerators(
    dyn.generatorNodes,
    dyn.activeGeneratorCount,
    dyn.minGenPairDistance,
    rng,
  );
  const generators: GeneratorBlueprint[] = pickedGenNodes.map((n, i) => ({
    id: `gen_${i + 1}`,
    index: i + 1,
    x: n.x,
    z: n.z,
    rotY: n.rotY,
  }));

  // 2. Dynamic Supply Chest Spawning (6+ nodes -> 3 active)
  const pickedChests = selectSpreadChests(dyn.chestNodes, dyn.activeChestCount, 18.0, rng);
  const chests: ChestBlueprint[] = pickedChests.map((c, i) => ({
    id: `chest_${i + 1}`,
    index: i + 1,
    cx: c.cx,
    cz: c.cz,
    rotY: c.rotY,
  }));

  // 3. Dynamic Hatch Node Shuffle
  const shuffledHatches = shuffleInPlace([...dyn.hatchNodes], rng);
  const hatchSpots: HatchBlueprint[] = shuffledHatches.map((h, i) => ({
    id: `hatch_${i + 1}`,
    index: i + 1,
    x: h.x,
    z: h.z,
  }));

  // 4. RNG Window Flip Groups (Left <-> Right wall segments + window)
  const walls: WallBlueprint[] = [...base.walls];
  const dynamicWindows: Array<{ cx: number; cz: number; rotY: number; width: number }> = [];
  for (const group of dyn.windowSwapGroups) {
    const variantIdx = rng() < 0.5 ? 0 : 1;
    const chosen = group.variants[variantIdx];
    walls.push(...chosen.walls);
    dynamicWindows.push(chosen.window);
  }
  const allWindowsRaw = [
    ...base.windows.map((w) => ({ cx: w.cx, cz: w.cz, rotY: w.rotY, width: w.width })),
    ...dynamicWindows,
  ];
  const windows: WindowBlueprint[] = allWindowsRaw.map((w, i) => ({
    id: `window_${i + 1}`,
    index: i + 1,
    cx: w.cx,
    cz: w.cz,
    rotY: w.rotY,
    width: w.width,
  }));

  // 5. RNG Loop Pallet Sub-Spawns (2 candidate pallet spots per block -> 1 active!)
  const crates: CrateBlueprint[] = [...base.crates];
  const dynamicPallets: Array<{ cx: number; cz: number; rotY: number }> = [];
  for (const group of dyn.palletChoiceGroups) {
    const optIdx = rng() < 0.5 ? 0 : 1;
    const chosen = group.options[optIdx];
    dynamicPallets.push(chosen.pallet);
    crates.push(...chosen.crates);
  }
  const allPalletsRaw = [
    ...base.pallets.map((p) => ({ cx: p.cx, cz: p.cz, rotY: p.rotY })),
    ...dynamicPallets,
  ];
  const pallets: PalletBlueprint[] = allPalletsRaw.map((p, i) => ({
    id: `pallet_${i + 1}`,
    index: i + 1,
    cx: p.cx,
    cz: p.cz,
    rotY: p.rotY,
  }));

  return {
    ...base,
    walls,
    crates,
    windows,
    pallets,
    generators,
    chests,
    hatchSpots,
  };
}
