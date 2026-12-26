import type { BotDifficulty, GameRole, KillerId } from '../core/GameConfig';
import { ITEM_BY_ID, SURVIVOR_ITEMS, type SurvivorItemId } from '../items/ItemsData';
import {
  ALL_PERKS_MAP,
  KILLER_PERKS,
  SURVIVOR_PERKS,
  type AnyPerkId,
} from '../perks/PerksData';

export type PerkTier = 1 | 2 | 3;

export type SurvivorOutfitId =
  | 'default_navy'
  | 'crimson_leather'
  | 'forest_ranger'
  | 'midnight_stealth'
  | 'amber_hazmat'
  | 'entity_void';

export interface SurvivorOutfitDef {
  id: SurvivorOutfitId;
  nameTh: string;
  nameEn: string;
  colorHex: number;
  cssColor: string;
  shardCost: number;
  descTh: string;
}

export const SURVIVOR_OUTFITS: ReadonlyArray<SurvivorOutfitDef> = [
  {
    id: 'default_navy',
    nameTh: 'แจ็คเก็ตนาวีคลาสสิก',
    nameEn: 'Classic Navy',
    colorHex: 0x3b5370,
    cssColor: '#3b5370',
    shardCost: 0,
    descTh: 'ชุดเริ่มต้นผู้รอดชีวิตแห่ง Blackforge Foundry',
  },
  {
    id: 'crimson_leather',
    nameTh: 'แจ็คเก็ตหนังสีเลือด',
    nameEn: 'Crimson Leather',
    colorHex: 0x8c1f28,
    cssColor: '#8c1f28',
    shardCost: 200,
    descTh: 'แจ็คเก็ตสีแดงเข้มโดดเด่นตัดกับหมอกราตรี',
  },
  {
    id: 'forest_ranger',
    nameTh: 'เสื้อพรานป่าหมอก',
    nameEn: 'Fog Ranger',
    colorHex: 0x2d5e40,
    cssColor: '#2d5e40',
    shardCost: 200,
    descTh: 'โทนเขียวเข้มพรางตัวกลมกลืนกับพุ่มไม้และป่าหมอก',
  },
  {
    id: 'midnight_stealth',
    nameTh: 'ชุดเงารัตติกาล',
    nameEn: 'Midnight Stealth',
    colorHex: 0x1e222b,
    cssColor: '#1e222b',
    shardCost: 350,
    descTh: 'โทนดำหม่นลดการสะดุดตาในมุมอับและเงามืด',
  },
  {
    id: 'amber_hazmat',
    nameTh: 'ชุดช่างโรงหลอมอำพัน',
    nameEn: 'Foundry Amber',
    colorHex: 0xb88022,
    cssColor: '#b88022',
    shardCost: 350,
    descTh: 'ยูนิฟอร์มคนงานโรงหลอมเหล็ก Blackforge สีเหลืองอำพัน',
  },
  {
    id: 'entity_void',
    nameTh: 'เสื้อคลุมม่วงแห่งสุริยคราส',
    nameEn: 'Eclipse Void',
    colorHex: 0x592678,
    cssColor: '#592678',
    shardCost: 600,
    descTh: 'ชุดต้องคำสาปสีม่วงหม่นสำหรับผู้รอดชีวิตระดับตำนาน',
  },
];

export const OUTFIT_BY_ID: Record<SurvivorOutfitId, SurvivorOutfitDef> = SURVIVOR_OUTFITS.reduce(
  (acc, o) => {
    acc[o.id] = o;
    return acc;
  },
  {} as Record<SurvivorOutfitId, SurvivorOutfitDef>,
);

export interface MatchHistoryEntry {
  timestamp: number;
  mode: 'bots' | 'online';
  role: GameRole;
  killerId: KillerId;
  isVictory: boolean;
  outcomeTitleTh: string;
  escapedCount: number;
  sacrificedCount: number;
  gensCompleted: number;
  totalBpEarned: number;
  pipChange: -1 | 0 | 1 | 2;
  mmrDelta: number;
}

export type SurvivorScoreCategory = 'objectives' | 'survival' | 'altruism' | 'boldness';
export type KillerScoreCategory = 'brutality' | 'deviousness' | 'hunter' | 'sacrifice';
export type AnyScoreCategory = SurvivorScoreCategory | KillerScoreCategory;

export const SCORE_CATEGORY_META: Record<
  AnyScoreCategory,
  { nameEn: string; nameTh: string; icon: string; role: GameRole }
> = {
  objectives: { nameEn: 'Objectives', nameTh: 'ภารกิจซ่อมไฟ', icon: '⚙', role: 'survivor' },
  survival: { nameEn: 'Survival', nameTh: 'เอาชีวิตรอด', icon: '🏃', role: 'survivor' },
  altruism: { nameEn: 'Altruism', nameTh: 'ช่วยเหลือทีม', icon: '🤝', role: 'survivor' },
  boldness: { nameEn: 'Boldness', nameTh: 'ความกล้าหาญ', icon: '⚡', role: 'survivor' },
  brutality: { nameEn: 'Brutality', nameTh: 'ความโหดเหี้ยม', icon: '🔪', role: 'killer' },
  deviousness: { nameEn: 'Deviousness', nameTh: 'เล่ห์เหลี่ยมพลัง', icon: '🪤', role: 'killer' },
  hunter: { nameEn: 'Hunter', nameTh: 'นักล่าแกะรอย', icon: '👁️', role: 'killer' },
  sacrifice: { nameEn: 'Sacrifice', nameTh: 'สังเวยแด่ Eclipse', icon: '🪝', role: 'killer' },
};

export const CATEGORY_BP_CAP = 10000;

export interface ScoreFeedEvent {
  id: number;
  category: AnyScoreCategory;
  labelTh: string;
  amount: number;
  age: number;
}

export interface GradeInfo {
  index: number; // 0..19
  tierName: 'Ash' | 'Bronze' | 'Silver' | 'Gold' | 'Crimson';
  roman: 'IV' | 'III' | 'II' | 'I';
  label: string;
  colorHex: string;
  pipsInGrade: number;
  pipsRequired: number;
}

export interface BloodwebNode {
  id: string;
  ring: 0 | 1 | 2 | 3;
  x: number; // SVG coords 0..640
  y: number; // SVG coords 0..520
  kind: 'hub' | 'perk' | 'item' | 'offering';
  icon: string;
  title: string;
  subtitle: string;
  cost: number;
  state: 'locked' | 'available' | 'purchased' | 'consumed';
  neighbors: string[];
  perkId?: AnyPerkId;
  targetTier?: PerkTier;
  itemId?: Exclude<SurvivorItemId, 'none'>;
  bpBonusPct?: number;
}

export interface BloodwebGraph {
  role: GameRole;
  level: number;
  nodes: BloodwebNode[];
  purchasesThisLevel: number;
  entityAwakened: boolean;
}

export interface PlayerProfile {
  version: 1;
  bloodpoints: number;
  iridescentShards: number;
  survivorLevel: number;
  killerLevel: number;
  survivorTotalPips: number;
  killerTotalPips: number;
  survivorMMR: number;
  killerMMR: number;
  nextTrialBpBonusPct: number;
  perkTiers: Record<AnyPerkId, PerkTier>;
  itemInventory: Record<Exclude<SurvivorItemId, 'none'>, number>;
  completedDrills: string[];
  trialsPlayed: number;
  unlockedOutfits: SurvivorOutfitId[];
  equippedOutfit: SurvivorOutfitId;
  matchHistory: MatchHistoryEntry[];
  bloodweb: {
    survivor: BloodwebGraph;
    killer: BloodwebGraph;
  };
}

export interface MatchProgressionReward {
  role: GameRole;
  categories: Array<{
    key: AnyScoreCategory;
    nameEn: string;
    nameTh: string;
    icon: string;
    points: number;
    cap: number;
  }>;
  baseBp: number;
  bonusBpPct: number;
  totalBpEarned: number;
  shardsEarned: number;
  pipChange: -1 | 0 | 1 | 2;
  gradeBefore: GradeInfo;
  gradeAfter: GradeInfo;
  mmrBefore: number;
  mmrAfter: number;
  mmrDelta: number;
}

const STORAGE_KEY = 'dbd_web3d_profile_v1';

const GRADE_TIERS: Array<{ name: GradeInfo['tierName']; colorHex: string; pipsPerRank: number }> = [
  { name: 'Ash', colorHex: '#9da5b4', pipsPerRank: 3 },
  { name: 'Bronze', colorHex: '#d08b5b', pipsPerRank: 4 },
  { name: 'Silver', colorHex: '#d8e3f2', pipsPerRank: 4 },
  { name: 'Gold', colorHex: '#f5c754', pipsPerRank: 5 },
  { name: 'Crimson', colorHex: '#ff527a', pipsPerRank: 5 },
];
const ROMANS: Array<GradeInfo['roman']> = ['IV', 'III', 'II', 'I'];

export function computeGradeInfo(totalPips: number): GradeInfo {
  let remaining = Math.max(0, Math.floor(totalPips));
  let idx = 0;

  for (let t = 0; t < GRADE_TIERS.length; t++) {
    const tier = GRADE_TIERS[t];
    for (let r = 0; r < 4; r++) {
      if (idx === 19) {
        return {
          index: 19,
          tierName: 'Crimson',
          roman: 'I',
          label: 'Crimson I',
          colorHex: tier.colorHex,
          pipsInGrade: Math.min(tier.pipsPerRank, remaining),
          pipsRequired: tier.pipsPerRank,
        };
      }
      if (remaining < tier.pipsPerRank) {
        return {
          index: idx,
          tierName: tier.name,
          roman: ROMANS[r],
          label: `${tier.name} ${ROMANS[r]}`,
          colorHex: tier.colorHex,
          pipsInGrade: remaining,
          pipsRequired: tier.pipsPerRank,
        };
      }
      remaining -= tier.pipsPerRank;
      idx++;
    }
  }

  return {
    index: 0,
    tierName: 'Ash',
    roman: 'IV',
    label: 'Ash IV',
    colorHex: '#9da5b4',
    pipsInGrade: 0,
    pipsRequired: 3,
  };
}

export function difficultyFromMMR(mmr: number): BotDifficulty {
  if (mmr < 980) return 'easy';
  if (mmr >= 1180) return 'hard';
  return 'normal';
}

function createDefaultPerkTiers(): Record<AnyPerkId, PerkTier> {
  const tiers = {} as Record<AnyPerkId, PerkTier>;
  for (const p of [...SURVIVOR_PERKS, ...KILLER_PERKS]) {
    tiers[p.id] = 1;
  }
  return tiers;
}

function createDefaultInventory(): Record<Exclude<SurvivorItemId, 'none'>, number> {
  return {
    medkit: 3,
    flashlight: 3,
    toolbox: 3,
    map: 2,
    key: 2,
  };
}

export function generateBloodwebGraph(
  role: GameRole,
  level: number,
  perkTiers: Record<AnyPerkId, PerkTier>,
): BloodwebGraph {
  const cx = 320;
  const cy = 260;
  const nodes: BloodwebNode[] = [];

  // Ring 0: Center Hub
  nodes.push({
    id: 'hub',
    ring: 0,
    x: cx,
    y: cy,
    kind: 'hub',
    icon: role === 'survivor' ? '🏃' : '🔪',
    title: `Level ${level}`,
    subtitle: role === 'survivor' ? 'Survivor Ashweb' : 'Killer Ashweb',
    cost: 0,
    state: 'purchased',
    neighbors: [],
  });

  const poolPerks = (role === 'survivor' ? SURVIVOR_PERKS : KILLER_PERKS).filter(
    (p) => (perkTiers[p.id] ?? 1) < 3,
  );
  let perkCursor = 0;

  const makePayload = (ring: 1 | 2 | 3, slotIndex: number): Partial<BloodwebNode> => {
    // Cap at 1-2 upgradeable Perks per Bloodweb level (authentic DBD progression!)
    const maxPerksPerLevel = level >= 3 ? 2 : 1;
    if ((ring === 3 || (ring === 2 && slotIndex % 3 === 0)) && perkCursor < Math.min(poolPerks.length, maxPerksPerLevel)) {
      const pDef = poolPerks[(perkCursor + level) % poolPerks.length];
      perkCursor++;
      const nextTier = Math.min(3, (perkTiers[pDef.id] ?? 1) + 1) as PerkTier;
      const tierRoman = nextTier === 2 ? 'II' : 'III';
      return {
        kind: 'perk',
        icon: pDef.icon,
        title: `${pDef.nameEn} (Tier ${tierRoman})`,
        subtitle: `อัปเกรดความแรง Perk ${pDef.nameTh} เป็นระดับ ${tierRoman}`,
        cost: nextTier === 2 ? 4000 : 5500,
        perkId: pDef.id,
        targetTier: nextTier,
      };
    }

    if (role === 'survivor' && (ring === 1 || slotIndex % 2 === 0)) {
      const itemDef = SURVIVOR_ITEMS[(slotIndex + level + ring) % SURVIVOR_ITEMS.length];
      return {
        kind: 'item',
        icon: itemDef.icon,
        title: `${itemDef.nameEn} (+1)`,
        subtitle: `เพิ่ม ${itemDef.nameTh} เข้าคลัง Loadout`,
        cost: ring === 1 ? 2500 : ring === 2 ? 3250 : 4000,
        itemId: itemDef.id,
      };
    }

    const offerings = [
      { icon: '🩸', title: 'Crimson Lantern (+35% AP)', pct: 35, cost: 3500 },
      { icon: '🕯️', title: 'Forge Talisman (+25% AP)', pct: 25, cost: 2750 },
      { icon: '🔥', title: 'Ashen Seal (+15% AP)', pct: 15, cost: 2000 },
    ];
    const off = offerings[(slotIndex + level + ring) % offerings.length];
    return {
      kind: 'offering',
      icon: off.icon,
      title: off.title,
      subtitle: `โบนัส Ash Points +${off.pct}% ใน Trial รอบถัดไป (สะสมได้)`,
      cost: off.cost,
      bpBonusPct: off.pct,
    };
  };

  const addEdge = (aId: string, bId: string): void => {
    const a = nodes.find((n) => n.id === aId);
    const b = nodes.find((n) => n.id === bId);
    if (!a || !b) return;
    if (!a.neighbors.includes(bId)) a.neighbors.push(bId);
    if (!b.neighbors.includes(aId)) b.neighbors.push(aId);
  };

  // Ring 1: 4 Inner Nodes (radius 88)
  const r1Count = 4;
  for (let i = 0; i < r1Count; i++) {
    const ang = (i / r1Count) * Math.PI * 2 - Math.PI / 2 + 0.22;
    const payload = makePayload(1, i);
    const id = `r1_${i}`;
    nodes.push({
      id,
      ring: 1,
      x: Math.round(cx + Math.cos(ang) * 88),
      y: Math.round(cy + Math.sin(ang) * 84),
      kind: payload.kind ?? 'offering',
      icon: payload.icon ?? '🔥',
      title: payload.title ?? 'Offering',
      subtitle: payload.subtitle ?? '',
      cost: payload.cost ?? 2000,
      state: 'available',
      neighbors: [],
      perkId: payload.perkId,
      targetTier: payload.targetTier,
      itemId: payload.itemId,
      bpBonusPct: payload.bpBonusPct,
    });
    addEdge('hub', id);
  }

  // Ring 2: 6 Mid Nodes (radius 166)
  const r2Count = 6;
  for (let i = 0; i < r2Count; i++) {
    const ang = (i / r2Count) * Math.PI * 2 - Math.PI / 2;
    const payload = makePayload(2, i);
    const id = `r2_${i}`;
    nodes.push({
      id,
      ring: 2,
      x: Math.round(cx + Math.cos(ang) * 168),
      y: Math.round(cy + Math.sin(ang) * 150),
      kind: payload.kind ?? 'offering',
      icon: payload.icon ?? '🕯️',
      title: payload.title ?? 'Offering',
      subtitle: payload.subtitle ?? '',
      cost: payload.cost ?? 3000,
      state: 'locked',
      neighbors: [],
      perkId: payload.perkId,
      targetTier: payload.targetTier,
      itemId: payload.itemId,
      bpBonusPct: payload.bpBonusPct,
    });
    // Connect each Ring 2 node to nearest Ring 1 node
    const parentIdx = Math.floor((i / r2Count) * r1Count) % r1Count;
    addEdge(`r1_${parentIdx}`, id);
    if (i % 2 === 1) {
      addEdge(`r2_${i - 1}`, id);
    }
  }

  // Ring 3: 6 Outer Nodes (radius 242)
  const r3Count = 6;
  for (let i = 0; i < r3Count; i++) {
    const ang = ((i + 0.45) / r3Count) * Math.PI * 2 - Math.PI / 2;
    const payload = makePayload(3, i);
    const id = `r3_${i}`;
    nodes.push({
      id,
      ring: 3,
      x: Math.round(cx + Math.cos(ang) * 246),
      y: Math.round(cy + Math.sin(ang) * 208),
      kind: payload.kind ?? 'offering',
      icon: payload.icon ?? '🩸',
      title: payload.title ?? 'Offering',
      subtitle: payload.subtitle ?? '',
      cost: payload.cost ?? 4000,
      state: 'locked',
      neighbors: [],
      perkId: payload.perkId,
      targetTier: payload.targetTier,
      itemId: payload.itemId,
      bpBonusPct: payload.bpBonusPct,
    });
    addEdge(`r2_${i}`, id);
    if (i % 2 === 0) {
      addEdge(`r2_${(i + 1) % r2Count}`, id);
    }
  }

  const graph: BloodwebGraph = {
    role,
    level,
    nodes,
    purchasesThisLevel: 0,
    entityAwakened: false,
  };
  recomputeBloodwebAvailability(graph);
  return graph;
}

function recomputeBloodwebAvailability(graph: BloodwebGraph): void {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const node of graph.nodes) {
    if (node.state === 'purchased' || node.state === 'consumed') continue;
    const hasPurchasedNeighbor = node.neighbors.some((nid) => byId.get(nid)?.state === 'purchased');
    node.state = hasPurchasedNeighbor ? 'available' : 'locked';
  }
}

/**
 * The Entity cascades through any unpurchased nodes that lost all connection paths to the Center Hub!
 */
function pruneDisconnectedForEntity(graph: BloodwebGraph): number {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const reachable = new Set<string>(['hub']);
  const queue = ['hub'];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const node = byId.get(cur);
    if (!node) continue;
    for (const nextId of node.neighbors) {
      if (reachable.has(nextId)) continue;
      const next = byId.get(nextId);
      if (!next || next.state === 'consumed') continue;
      reachable.add(nextId);
      queue.push(nextId);
    }
  }

  let consumed = 0;
  for (const n of graph.nodes) {
    if (n.state !== 'purchased' && n.state !== 'consumed' && !reachable.has(n.id)) {
      n.state = 'consumed';
      consumed++;
    }
  }
  return consumed;
}

export class ProgressionManager {
  private profile: PlayerProfile;
  private listeners = new Set<(profile: PlayerProfile) => void>();

  constructor() {
    this.profile = this.load();
  }

  getProfile(): PlayerProfile {
    return this.profile;
  }

  subscribe(fn: (profile: PlayerProfile) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    this.save();
    for (const fn of this.listeners) {
      fn(this.profile);
    }
  }

  getPerkTier(id: AnyPerkId): PerkTier {
    return this.profile.perkTiers[id] ?? 1;
  }

  getItemStock(id: SurvivorItemId): number {
    if (id === 'none') return 99;
    return this.profile.itemInventory[id] ?? 0;
  }

  getEquippedOutfitColor(): number {
    const def = OUTFIT_BY_ID[this.profile.equippedOutfit] ?? OUTFIT_BY_ID.default_navy;
    return def.colorHex;
  }

  unlockOrEquipOutfit(id: SurvivorOutfitId): { ok: boolean; message: string; purchased: boolean } {
    const def = OUTFIT_BY_ID[id];
    if (!def) return { ok: false, message: 'ไม่พบชุดที่เลือก', purchased: false };

    if (this.profile.unlockedOutfits.includes(id)) {
      this.profile.equippedOutfit = id;
      this.emit();
      return { ok: true, message: `สวมใส่ชุด "${def.nameTh}" แล้ว (แสดงผลในเกม 3D ทันที!)`, purchased: false };
    }

    if (this.profile.iridescentShards < def.shardCost) {
      return {
        ok: false,
        message: `Soul Shards ไม่พอ (ต้องการ ${def.shardCost.toLocaleString()} Shards)`,
        purchased: false,
      };
    }

    this.profile.iridescentShards -= def.shardCost;
    this.profile.unlockedOutfits.push(id);
    this.profile.equippedOutfit = id;
    this.emit();
    return {
      ok: true,
      message: `ปลดล็อกและสวมใส่ชุด "${def.nameTh}" สำเร็จ! (-${def.shardCost} Shards)`,
      purchased: true,
    };
  }

  exchangeShardsForBp(shardsCost = 250, bpAmount = 15000): { ok: boolean; message: string } {
    if (this.profile.iridescentShards < shardsCost) {
      return { ok: false, message: `Soul Shards ไม่พอ (ต้องการ ${shardsCost.toLocaleString()} Shards)` };
    }
    this.profile.iridescentShards -= shardsCost;
    this.profile.bloodpoints += bpAmount;
    this.emit();
    return {
      ok: true,
      message: `แลก ${shardsCost.toLocaleString()} Shards เป็น +${bpAmount.toLocaleString()} AP สำเร็จ!`,
    };
  }

  purchaseShrinePerkUpgrade(shardsCost = 400): { ok: boolean; message: string } {
    const candidates = [...SURVIVOR_PERKS, ...KILLER_PERKS].filter(
      (p) => (this.profile.perkTiers[p.id] ?? 1) < 3,
    );
    if (candidates.length === 0) {
      return { ok: false, message: 'Perk ทั้งหมดของคุณอัปเกรดเต็มระดับ Tier III ครบทุกชิ้นแล้ว!' };
    }
    if (this.profile.iridescentShards < shardsCost) {
      return { ok: false, message: `Soul Shards ไม่พอ (ต้องการ ${shardsCost.toLocaleString()} Shards)` };
    }
    const picked = candidates[Math.floor(Math.random() * candidates.length)];
    const nextTier = Math.min(3, (this.profile.perkTiers[picked.id] ?? 1) + 1) as PerkTier;
    this.profile.iridescentShards -= shardsCost;
    this.profile.perkTiers[picked.id] = nextTier;
    const roman = nextTier === 3 ? 'III' : 'II';
    this.emit();
    return {
      ok: true,
      message: `Ember Exchange: อัปเกรด ${picked.nameEn} เป็น Tier ${roman} สำเร็จ! (-${shardsCost} Shards)`,
    };
  }

  /**
   * Resolves authentic DBD Survivor item persistence at match end:
   * - Died/sacrificed or item depleted in trial: brought item is consumed (-1 stock).
   * - Escaped with a different item found in a Supply Chest: keep brought item if unused or add extracted item (+1 stock)!
   */
  resolveMatchItemInventory(params: {
    broughtItem: SurvivorItemId;
    finalItem: SurvivorItemId;
    escaped: boolean;
    depleted: boolean;
  }): void {
    const { broughtItem, finalItem, escaped, depleted } = params;
    let changed = false;

    if (broughtItem !== 'none') {
      const lostBrought = !escaped || depleted || finalItem !== broughtItem;
      if (lostBrought) {
        const cur = this.profile.itemInventory[broughtItem] ?? 0;
        if (cur > 0) {
          this.profile.itemInventory[broughtItem] = cur - 1;
          changed = true;
        }
      }
    }

    if (escaped && finalItem !== 'none' && finalItem !== broughtItem) {
      this.profile.itemInventory[finalItem] = (this.profile.itemInventory[finalItem] ?? 0) + 1;
      changed = true;
    }

    if (changed) {
      this.emit();
    }
  }

  getGrade(role: GameRole): GradeInfo {
    return computeGradeInfo(role === 'survivor' ? this.profile.survivorTotalPips : this.profile.killerTotalPips);
  }

  getRecommendedBotDifficulty(role: GameRole): BotDifficulty {
    const mmr = role === 'survivor' ? this.profile.survivorMMR : this.profile.killerMMR;
    return difficultyFromMMR(mmr);
  }

  /**
   * Purchases an available node on the active Bloodweb graph, applies rewards,
   * triggers The Entity consumption on higher levels, and auto-levels when cleared!
   */
  purchaseBloodwebNode(
    role: GameRole,
    nodeId: string,
  ): {
    ok: boolean;
    message: string;
    entityConsumed: number;
    leveledUp: boolean;
  } {
    const graph = this.profile.bloodweb[role];
    const node = graph.nodes.find((n) => n.id === nodeId);
    if (!node) return { ok: false, message: 'ไม่พบโหนดที่เลือก', entityConsumed: 0, leveledUp: false };
    if (node.state !== 'available') {
      return { ok: false, message: 'ต้องปลดล็อกโหนดที่เชื่อมต่อจากจุดศูนย์กลางก่อน!', entityConsumed: 0, leveledUp: false };
    }
    if (this.profile.bloodpoints < node.cost) {
      return {
        ok: false,
        message: `Ash Points ไม่เพียงพอ (ต้องการ ${node.cost.toLocaleString()} AP)`,
        entityConsumed: 0,
        leveledUp: false,
      };
    }

    this.profile.bloodpoints -= node.cost;
    node.state = 'purchased';
    graph.purchasesThisLevel += 1;

    let rewardText = node.title;
    if (node.kind === 'perk' && node.perkId && node.targetTier) {
      const prev = this.profile.perkTiers[node.perkId] ?? 1;
      if (node.targetTier > prev) {
        this.profile.perkTiers[node.perkId] = node.targetTier;
      }
      rewardText = `อัปเกรด ${ALL_PERKS_MAP[node.perkId].nameEn} เป็น Tier ${node.targetTier === 2 ? 'II' : 'III'}!`;
    } else if (node.kind === 'item' && node.itemId) {
      this.profile.itemInventory[node.itemId] = (this.profile.itemInventory[node.itemId] ?? 0) + 1;
      rewardText = `ได้รับ ${ITEM_BY_ID[node.itemId].nameTh} +1 (คลัง: ${this.profile.itemInventory[node.itemId]})`;
    } else if (node.kind === 'offering' && node.bpBonusPct) {
      this.profile.nextTrialBpBonusPct = Math.min(200, this.profile.nextTrialBpBonusPct + node.bpBonusPct);
      rewardText = `สะสมโบนัส AP รอบถัดไป +${node.bpBonusPct}% (รวม +${this.profile.nextTrialBpBonusPct}%)`;
    }

    // Authentic The Entity Awakening mechanic (awakens after 2 purchases on Level >= 2!)
    let entityConsumed = 0;
    const entityThreshold = graph.level >= 4 ? 2 : graph.level >= 2 ? 3 : 99;
    if (graph.purchasesThisLevel >= entityThreshold) {
      graph.entityAwakened = true;
      const unclaimed = graph.nodes
        .filter((n) => n.state === 'available' || n.state === 'locked')
        .sort((a, b) => b.ring - a.ring || b.cost - a.cost);
      if (unclaimed.length > 0) {
        // Entity greedily devours highest-ring remaining node (prefers opposite Perk if any!)
        const prey = unclaimed.find((n) => n.kind === 'perk') ?? unclaimed[0];
        prey.state = 'consumed';
        entityConsumed += 1;
        entityConsumed += pruneDisconnectedForEntity(graph);
      }
    }

    recomputeBloodwebAvailability(graph);

    // Check if Bloodweb Level is completely cleared!
    const remainingOpen = graph.nodes.filter((n) => n.state === 'available' || n.state === 'locked');
    let leveledUp = false;
    if (remainingOpen.length === 0) {
      leveledUp = true;
      if (role === 'survivor') {
        this.profile.survivorLevel += 1;
        this.profile.bloodweb.survivor = generateBloodwebGraph('survivor', this.profile.survivorLevel, this.profile.perkTiers);
      } else {
        this.profile.killerLevel += 1;
        this.profile.bloodweb.killer = generateBloodwebGraph('killer', this.profile.killerLevel, this.profile.perkTiers);
      }
      this.profile.iridescentShards += 150;
      rewardText += ` • เลื่อนระดับ Ashweb Lv.${role === 'survivor' ? this.profile.survivorLevel : this.profile.killerLevel} (+150 Shards!)`;
    }

    this.emit();
    return { ok: true, message: rewardText, entityConsumed, leveledUp };
  }

  /**
   * Awards Trial Bloodpoints, Shards, Grade Pips, and MMR after a completed 4v1 match!
   */
  recordTrialCompletion(params: {
    role: GameRole;
    categoryTotals: Partial<Record<AnyScoreCategory, number>>;
    escaped: boolean;
    sacrificedCount: number;
    gensCompleted: number;
    totalHooks: number;
    mode?: 'bots' | 'online';
    killerId?: KillerId;
    isVictory?: boolean;
    outcomeTitleTh?: string;
    escapedCount?: number;
  }): MatchProgressionReward {
    const keys: AnyScoreCategory[] =
      params.role === 'survivor'
        ? ['objectives', 'survival', 'altruism', 'boldness']
        : ['brutality', 'deviousness', 'hunter', 'sacrifice'];

    const categories = keys.map((key) => {
      const meta = SCORE_CATEGORY_META[key];
      const raw = Math.min(CATEGORY_BP_CAP, Math.max(0, Math.round(params.categoryTotals[key] ?? 0)));
      return {
        key,
        nameEn: meta.nameEn,
        nameTh: meta.nameTh,
        icon: meta.icon,
        points: raw,
        cap: CATEGORY_BP_CAP,
      };
    });

    const baseBp = categories.reduce((sum, c) => sum + c.points, 0);
    const bonusBpPct = this.profile.nextTrialBpBonusPct;
    const totalBpEarned = Math.round(baseBp * (1 + bonusBpPct / 100));
    const shardsEarned = Math.max(40, Math.min(280, Math.round(60 + totalBpEarned / 180)));

    // Reset consumable next-trial offering bonus once applied
    this.profile.nextTrialBpBonusPct = 0;
    this.profile.bloodpoints += totalBpEarned;
    this.profile.iridescentShards += shardsEarned;
    this.profile.trialsPlayed += 1;

    // Calculate Emblem Pip change (-1 / 0 / +1 / +2) & Separate MMR Delta!
    let pipChange: -1 | 0 | 1 | 2 = 0;
    let mmrDelta = 0;

    if (params.role === 'survivor') {
      if (params.escaped && baseBp >= 14000) pipChange = 2;
      else if (params.escaped || baseBp >= 10000) pipChange = 1;
      else if (baseBp >= 5000) pipChange = 0;
      else pipChange = -1;

      mmrDelta = params.escaped ? 24 : params.gensCompleted >= 4 ? -8 : -18;
    } else {
      if (params.sacrificedCount === 4 && baseBp >= 14000) pipChange = 2;
      else if (params.sacrificedCount >= 3 || baseBp >= 11000) pipChange = 1;
      else if (params.sacrificedCount === 2 || params.totalHooks >= 5) pipChange = 0;
      else pipChange = -1;

      mmrDelta =
        params.sacrificedCount === 4
          ? 28
          : params.sacrificedCount === 3
            ? 16
            : params.sacrificedCount === 2
              ? 0
              : params.sacrificedCount === 1
                ? -14
                : -24;
    }

    const gradeBefore = this.getGrade(params.role);
    const mmrBefore = params.role === 'survivor' ? this.profile.survivorMMR : this.profile.killerMMR;

    if (params.role === 'survivor') {
      this.profile.survivorTotalPips = Math.max(0, this.profile.survivorTotalPips + pipChange);
      this.profile.survivorMMR = Math.max(600, Math.min(2400, this.profile.survivorMMR + mmrDelta));
    } else {
      this.profile.killerTotalPips = Math.max(0, this.profile.killerTotalPips + pipChange);
      this.profile.killerMMR = Math.max(600, Math.min(2400, this.profile.killerMMR + mmrDelta));
    }

    const gradeAfter = this.getGrade(params.role);
    const mmrAfter = params.role === 'survivor' ? this.profile.survivorMMR : this.profile.killerMMR;

    this.profile.matchHistory.unshift({
      timestamp: Date.now(),
      mode: params.mode ?? 'bots',
      role: params.role,
      killerId: params.killerId ?? 'trapper',
      isVictory: params.isVictory ?? (params.role === 'survivor' ? params.escaped : params.sacrificedCount >= 3),
      outcomeTitleTh:
        params.outcomeTitleTh ??
        (params.role === 'survivor'
          ? params.escaped
            ? 'รอดชีวิต! (ESCAPED)'
            : 'ถูกสังเวย (SACRIFICED)'
          : params.sacrificedCount >= 3
            ? 'สังเวยสำเร็จ'
            : 'จบการล่า'),
      escapedCount: params.escapedCount ?? Math.max(0, 4 - params.sacrificedCount),
      sacrificedCount: params.sacrificedCount,
      gensCompleted: params.gensCompleted,
      totalBpEarned,
      pipChange,
      mmrDelta,
    });
    if (this.profile.matchHistory.length > 12) {
      this.profile.matchHistory.length = 12;
    }

    this.emit();

    return {
      role: params.role,
      categories,
      baseBp,
      bonusBpPct,
      totalBpEarned,
      shardsEarned,
      pipChange,
      gradeBefore,
      gradeAfter,
      mmrBefore,
      mmrAfter,
      mmrDelta,
    };
  }

  grantTutorialReward(drillId: string, bpReward: number): { firstClear: boolean; bpGranted: number } {
    const firstClear = !this.profile.completedDrills.includes(drillId);
    const bpGranted = firstClear ? bpReward : Math.round(bpReward * 0.35);
    if (firstClear) {
      this.profile.completedDrills.push(drillId);
      this.profile.iridescentShards += 100;
    }
    this.profile.bloodpoints += bpGranted;
    this.emit();
    return { firstClear, bpGranted };
  }

  exportSaveJson(): string {
    return JSON.stringify(this.profile, null, 2);
  }

  importSaveJson(raw: string): { ok: boolean; message: string } {
    try {
      const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
      if (typeof parsed.bloodpoints !== 'number' || !parsed.perkTiers) {
        return { ok: false, message: 'ไฟล์เซฟไม่ถูกต้อง (รูปแบบข้อมูลไม่ตรงกับ Ashes Before Dawn)' };
      }
      this.profile = this.hydrate(parsed);
      this.emit();
      return { ok: true, message: `นำเข้าข้อมูลเซฟสำเร็จ! (${this.profile.bloodpoints.toLocaleString()} AP)` };
    } catch {
      return { ok: false, message: 'ไม่สามารถอ่าน JSON ของไฟล์เซฟได้' };
    }
  }

  private createFreshProfile(): PlayerProfile {
    const perkTiers = createDefaultPerkTiers();
    return {
      version: 1,
      bloodpoints: 15000, // Starter BP so player can explore Bloodweb right away!
      iridescentShards: 250,
      survivorLevel: 1,
      killerLevel: 1,
      survivorTotalPips: 0,
      killerTotalPips: 0,
      survivorMMR: 1000,
      killerMMR: 1000,
      nextTrialBpBonusPct: 0,
      perkTiers,
      itemInventory: createDefaultInventory(),
      completedDrills: [],
      trialsPlayed: 0,
      unlockedOutfits: ['default_navy'],
      equippedOutfit: 'default_navy',
      matchHistory: [],
      bloodweb: {
        survivor: generateBloodwebGraph('survivor', 1, perkTiers),
        killer: generateBloodwebGraph('killer', 1, perkTiers),
      },
    };
  }

  private hydrate(raw: Partial<PlayerProfile>): PlayerProfile {
    const fresh = this.createFreshProfile();
    const perkTiers = { ...fresh.perkTiers, ...(raw.perkTiers ?? {}) };
    const survLevel = Math.max(1, Number(raw.survivorLevel ?? 1));
    const killLevel = Math.max(1, Number(raw.killerLevel ?? 1));
    return {
      version: 1,
      bloodpoints: Math.max(0, Math.round(Number(raw.bloodpoints ?? fresh.bloodpoints))),
      iridescentShards: Math.max(0, Math.round(Number(raw.iridescentShards ?? fresh.iridescentShards))),
      survivorLevel: survLevel,
      killerLevel: killLevel,
      survivorTotalPips: Math.max(0, Math.round(Number(raw.survivorTotalPips ?? 0))),
      killerTotalPips: Math.max(0, Math.round(Number(raw.killerTotalPips ?? 0))),
      survivorMMR: Math.max(600, Math.min(2400, Math.round(Number(raw.survivorMMR ?? 1000)))),
      killerMMR: Math.max(600, Math.min(2400, Math.round(Number(raw.killerMMR ?? 1000)))),
      nextTrialBpBonusPct: Math.max(0, Math.min(200, Math.round(Number(raw.nextTrialBpBonusPct ?? 0)))),
      perkTiers,
      itemInventory: { ...fresh.itemInventory, ...(raw.itemInventory ?? {}) },
      completedDrills: Array.isArray(raw.completedDrills) ? raw.completedDrills : [],
      trialsPlayed: Math.max(0, Math.round(Number(raw.trialsPlayed ?? 0))),
      unlockedOutfits: (() => {
        const set = new Set<SurvivorOutfitId>(['default_navy']);
        if (Array.isArray(raw.unlockedOutfits)) {
          for (const id of raw.unlockedOutfits) {
            if (id in OUTFIT_BY_ID) set.add(id as SurvivorOutfitId);
          }
        }
        return Array.from(set);
      })(),
      equippedOutfit:
        raw.equippedOutfit && raw.equippedOutfit in OUTFIT_BY_ID
          ? (raw.equippedOutfit as SurvivorOutfitId)
          : 'default_navy',
      matchHistory: Array.isArray(raw.matchHistory) ? raw.matchHistory.slice(0, 12) : [],
      bloodweb: {
        survivor: this.refreshBloodwebLabels(
          raw.bloodweb?.survivor?.nodes?.length
            ? raw.bloodweb.survivor
            : generateBloodwebGraph('survivor', survLevel, perkTiers),
          'survivor',
        ),
        killer: this.refreshBloodwebLabels(
          raw.bloodweb?.killer?.nodes?.length
            ? raw.bloodweb.killer
            : generateBloodwebGraph('killer', killLevel, perkTiers),
          'killer',
        ),
      },
    };
  }

  private refreshBloodwebLabels(graph: BloodwebGraph, role: GameRole): BloodwebGraph {
    for (const node of graph.nodes) {
      if (node.kind === 'hub') {
        node.subtitle = role === 'survivor' ? 'Survivor Ashweb' : 'Killer Ashweb';
      } else if (node.kind === 'perk' && node.perkId && ALL_PERKS_MAP[node.perkId]) {
        const pDef = ALL_PERKS_MAP[node.perkId];
        const tierRoman = node.targetTier === 3 ? 'III' : 'II';
        node.title = `${pDef.nameEn} (Tier ${tierRoman})`;
        node.subtitle = `อัปเกรดความแรง Perk ${pDef.nameTh} เป็นระดับ ${tierRoman}`;
      } else if (node.kind === 'offering') {
        const pct = node.bpBonusPct ?? 15;
        node.title =
          pct >= 35
            ? `Crimson Lantern (+${pct}% AP)`
            : pct >= 25
              ? `Forge Talisman (+${pct}% AP)`
              : `Ashen Seal (+${pct}% AP)`;
        node.subtitle = `โบนัส Ash Points +${pct}% ใน Trial รอบถัดไป (สะสมได้)`;
      }
    }
    return graph;
  }

  private load(): PlayerProfile {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return this.createFreshProfile();
      return this.hydrate(JSON.parse(raw) as Partial<PlayerProfile>);
    } catch {
      return this.createFreshProfile();
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.profile));
    } catch {
      // Ignore storage quota errors
    }
  }
}
