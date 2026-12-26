import type { KillerId } from '../core/GameConfig';

export interface KillerDef {
  id: KillerId;
  nameEn: string;
  nameTh: string;
  realName: string;
  icon: string;
  difficultyTh: string;
  baseSpeed: number;
  terrorRadius: number;
  lullabyRadius: number;
  powerNameEn: string;
  powerNameTh: string;
  powerDescTh: string;
  controlHintTh: string;
}

export const KILLERS_LIST: ReadonlyArray<KillerDef> = [
  {
    id: 'trapper',
    nameEn: 'The Trapper',
    nameTh: 'เดอะ แทร็ปเปอร์',
    realName: 'Evan MacMillan',
    icon: '🪤',
    difficultyTh: 'มือใหม่',
    baseSpeed: 4.6,
    terrorRadius: 32,
    lullabyRadius: 0,
    powerNameEn: 'Bear Trap',
    powerNameTh: 'กับดักหมี (Bear Traps)',
    powerDescTh: 'พกกับดักหมีได้สูงสุด 2 ชิ้น (รวม 6 ชิ้นในฉาก) วางดักตามจุด Loop/หน้าต่าง/Pallet เหยื่อเหยียบจะติดกับดักและบาดเจ็บทันที!',
    controlHintTh: 'คลิกขวา / F ค้าง: วางกับดัก • E ใกล้กับดัก: เก็บกับดัก',
  },
  {
    id: 'wraith',
    nameEn: 'The Wraith',
    nameTh: 'เดอะ เรธ',
    realName: 'Philip Ojomo',
    icon: '🔔',
    difficultyTh: 'มือใหม่',
    baseSpeed: 4.6,
    terrorRadius: 32,
    lullabyRadius: 0,
    powerNameEn: 'Wailing Bell',
    powerNameTh: 'ระฆังล่องหน (Wailing Bell)',
    powerDescTh: 'สั่นระฆังเข้าสู่สถานะล่องหน (Cloak): พรางตัวเกือบโปร่งใส, Terror Radius 0m, วิ่งเร็ว 6.0 m/s และได้สปีดพุ่งโจมตีหลัง Uncloak!',
    controlHintTh: 'คลิกขวา / F ค้าง: สั่นระฆังเข้า/ออกสถานะล่องหน (Cloak)',
  },
  {
    id: 'huntress',
    nameEn: 'The Huntress',
    nameTh: 'เดอะ ฮันเทรส',
    realName: 'Anna',
    icon: '🪓',
    difficultyTh: 'ปานกลาง',
    baseSpeed: 4.4,
    terrorRadius: 20,
    lullabyRadius: 45,
    powerNameEn: 'Hunting Hatchets',
    powerNameTh: 'ขวานขว้างระยะไกล (5 เล่ม)',
    powerDescTh: 'ชาร์จแรงขว้างขวานโจมตีระยะไกลข้ามหน้าต่างหรือ Pallet ได้ เติมขวานได้ที่ตู้ Locker และมีเสียงร้องฮัม Lullaby ระยะ 45m!',
    controlHintTh: 'คลิกขวา / F ค้างแล้วปล่อย: ชาร์จขว้างขวาน • E ที่ตู้ Locker: เติมขวาน',
  },
  {
    id: 'hillbilly',
    nameEn: 'The Hillbilly',
    nameTh: 'เดอะ ฮิลล์บิลลี่',
    realName: 'Max Thompson Jr.',
    icon: '⛓️',
    difficultyTh: 'ขั้นสูง',
    baseSpeed: 4.6,
    terrorRadius: 32,
    lullabyRadius: 0,
    powerNameEn: 'Chainsaw Sprint',
    powerNameTh: 'เลื่อยยนต์พุ่งสังหาร + Overdrive',
    powerDescTh: 'เร่งเลื่อยยนต์พุ่งด้วยความเร็วสูง 9.2–11.0 m/s ฟันทีเดียวล้มทันที (Insta-Down!) และตัดพัง Pallet ที่ขวางทางขาดกระจุย!',
    controlHintTh: 'คลิกขวา / F ค้าง: เร่งเครื่องและพุ่งด้วยเลื่อยยนต์',
  },
];

export const KILLER_BY_ID: Record<KillerId, KillerDef> = {
  trapper: KILLERS_LIST[0],
  wraith: KILLERS_LIST[1],
  huntress: KILLERS_LIST[2],
  hillbilly: KILLERS_LIST[3],
};

export function pickRandomKillerId(): KillerId {
  return KILLERS_LIST[Math.floor(Math.random() * KILLERS_LIST.length)].id;
}
