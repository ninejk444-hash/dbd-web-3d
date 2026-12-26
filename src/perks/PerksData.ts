import type { GameRole, KillerId } from '../core/GameConfig';
import type { SurvivorItemId } from '../items/ItemsData';

export type SurvivorPerkId =
  | 'sprint_burst'
  | 'kindred'
  | 'windows_of_opportunity'
  | 'bond'
  | 'lithe'
  | 'dead_hard';

export type KillerPerkId =
  | 'barbecue_and_chilli'
  | 'sloppy_butcher'
  | 'corrupt_intervention'
  | 'jolt'
  | 'bitter_murmur';

export type AnyPerkId = SurvivorPerkId | KillerPerkId;

export interface PerkDef {
  id: AnyPerkId;
  role: GameRole;
  nameEn: string;
  nameTh: string;
  icon: string;
  descTh: string;
  shortTag: string;
}

export const SURVIVOR_PERKS: ReadonlyArray<PerkDef> = [
  {
    id: 'sprint_burst',
    role: 'survivor',
    nameEn: 'Sprint Burst',
    nameTh: 'พุ่งทะยานเริ่มต้น',
    icon: '⚡',
    descTh: 'เมื่อเริ่มกดวิ่งจะพุ่งด้วยความเร็ว 150% (6.0 m/s) นาน 3 วินาที แล้วติดสถานะ Exhausted 40 วิ',
    shortTag: 'Exhaustion',
  },
  {
    id: 'kindred',
    role: 'survivor',
    nameEn: 'Kindred',
    nameTh: 'สายสัมพันธ์เพื่อนพ้อง',
    icon: '👁️',
    descTh: 'เมื่อมีเพื่อนถูกแขวนบนตะขอ จะเห็น Aura เพื่อนทุกคน และเห็น Aura ของ Killer ภายในระยะ 16m จากตะขอ',
    shortTag: 'Aura Info',
  },
  {
    id: 'windows_of_opportunity',
    role: 'survivor',
    nameEn: 'Windows of Opportunity',
    nameTh: 'หน้าต่างแห่งโอกาส',
    icon: '🪟',
    descTh: 'มองเห็น Aura สีเหลืองของ Pallet และ Window ทั้งหมดในระยะ 28m ทะลุกำแพง ช่วยวางแผน Looping',
    shortTag: 'Looping',
  },
  {
    id: 'bond',
    role: 'survivor',
    nameEn: 'Bond',
    nameTh: 'สายใยเชื่อมโยง',
    icon: '🤝',
    descTh: 'มองเห็น Aura ของเพื่อนร่วมทีมทั้งหมดที่อยู่ในระยะ 36m ตลอดเวลา ช่วยประสานงานซ่อมไฟและรักษา',
    shortTag: 'Team Aura',
  },
  {
    id: 'lithe',
    role: 'survivor',
    nameEn: 'Lithe',
    nameTh: 'ปราดเปรียวดุจสายลม',
    icon: '💨',
    descTh: 'หลังกระโดดข้ามหน้าต่างหรือ Pallet แบบเร็ว (Fast Vault) จะวิ่งเร็ว 150% นาน 3 วิ แล้วติด Exhausted 40 วิ',
    shortTag: 'Vault Speed',
  },
  {
    id: 'dead_hard',
    role: 'survivor',
    nameEn: 'Dead Hard',
    nameTh: 'อึดท้ามัจจุราช',
    icon: '🛡️',
    descTh: 'ขณะบาดเจ็บและกำลังวิ่ง กด [Q] เพื่อเข้าสู่สถานะ Endurance 0.55 วิ รับการฟันแทนการล้มแล้วพุ่งหนี! (Exhausted 40 วิ)',
    shortTag: 'Active [Q]',
  },
];

export const KILLER_PERKS: ReadonlyArray<PerkDef> = [
  {
    id: 'barbecue_and_chilli',
    role: 'killer',
    nameEn: 'Barbecue & Chilli',
    nameTh: 'บาร์บีคิวและพริก',
    icon: '🌶️',
    descTh: 'หลังแขวน Survivor บนตะขอ จะเห็น Aura สีแดงของ Survivor ทุกคนที่อยู่ห่างจากตะขอเกิน 28m นาน 5 วินาที',
    shortTag: 'Hook Aura',
  },
  {
    id: 'sloppy_butcher',
    role: 'killer',
    nameEn: 'Sloppy Butcher',
    nameTh: 'คนแล่เนื้อจอมโหด',
    icon: '🥩',
    descTh: 'การโจมตีพื้นฐานทำให้ Survivor ติด Mangled (รักษาช้าลง 25%) และ Hemorrhage (เลือดไหลถี่ขึ้น) นาน 60 วิ',
    shortTag: 'Anti-Heal',
  },
  {
    id: 'corrupt_intervention',
    role: 'killer',
    nameEn: 'Corrupt Intervention',
    nameTh: 'แทรกแซงต้องสาป',
    icon: '🕸️',
    descTh: 'เริ่มเกม The Entity ล็อก Generator ที่อยู่ไกลจาก Killer ที่สุด 3 เครื่องนาน 75 วินาที (ปลดล็อกเมื่อตีคนแรกหล่น)',
    shortTag: 'Early Block',
  },
  {
    id: 'jolt',
    role: 'killer',
    nameEn: 'Jolt',
    nameTh: 'กระชากไฟดับ',
    icon: '💥',
    descTh: 'เมื่อตี Survivor ล้มด้วยการโจมตีพื้นฐาน Generator ทุกเครื่องในระยะ 32m จะระเบิดทันที (-8%) และเริ่มถดถอย',
    shortTag: 'Gen Regress',
  },
  {
    id: 'bitter_murmur',
    role: 'killer',
    nameEn: 'Bitter Murmur',
    nameTh: 'เสียงกระซิบอาฆาต',
    icon: '👁️‍🗨️',
    descTh: 'เมื่อ Generator เสร็จ 1 เครื่อง เห็น Aura เหยื่อในระยะ 16m นาน 5 วิ และเมื่อครบ 5 เครื่อง เห็นทุกคนทั้งแผนที่ 10 วิ!',
    shortTag: 'Gen Aura',
  },
];

export const ALL_PERKS_MAP: Record<AnyPerkId, PerkDef> = [...SURVIVOR_PERKS, ...KILLER_PERKS].reduce(
  (acc, p) => {
    acc[p.id] = p;
    return acc;
  },
  {} as Record<AnyPerkId, PerkDef>,
);

export interface PlayerLoadout {
  survivorItem: SurvivorItemId;
  survivorPerks: SurvivorPerkId[]; // max 4
  killerId: KillerId;
  killerPerks: KillerPerkId[];     // max 4
}

const LOADOUT_STORAGE_KEY = 'dbd_web3d_loadout_v1';

export const DEFAULT_LOADOUT: PlayerLoadout = {
  survivorItem: 'flashlight',
  survivorPerks: ['windows_of_opportunity', 'kindred', 'lithe', 'dead_hard'],
  killerId: 'trapper',
  killerPerks: ['corrupt_intervention', 'barbecue_and_chilli', 'sloppy_butcher', 'jolt'],
};

export function loadSavedLoadout(): PlayerLoadout {
  try {
    const raw = localStorage.getItem(LOADOUT_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_LOADOUT,
        survivorPerks: [...DEFAULT_LOADOUT.survivorPerks],
        killerPerks: [...DEFAULT_LOADOUT.killerPerks],
      };
    }
    const parsed = JSON.parse(raw) as Partial<PlayerLoadout>;
    const validKillers: KillerId[] = ['trapper', 'wraith', 'huntress', 'hillbilly'];
    const killerId =
      parsed.killerId && validKillers.includes(parsed.killerId)
        ? parsed.killerId
        : DEFAULT_LOADOUT.killerId;
    return {
      survivorItem: parsed.survivorItem ?? DEFAULT_LOADOUT.survivorItem,
      survivorPerks: Array.isArray(parsed.survivorPerks) ? parsed.survivorPerks.slice(0, 4) : [...DEFAULT_LOADOUT.survivorPerks],
      killerId,
      killerPerks: Array.isArray(parsed.killerPerks) ? parsed.killerPerks.slice(0, 4) : [...DEFAULT_LOADOUT.killerPerks],
    };
  } catch {
    return {
      ...DEFAULT_LOADOUT,
      survivorPerks: [...DEFAULT_LOADOUT.survivorPerks],
      killerPerks: [...DEFAULT_LOADOUT.killerPerks],
    };
  }
}

export function saveLoadout(loadout: PlayerLoadout): void {
  try {
    localStorage.setItem(LOADOUT_STORAGE_KEY, JSON.stringify(loadout));
  } catch {
    // Ignore storage quota errors
  }
}
