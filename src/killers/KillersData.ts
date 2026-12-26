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
    nameEn: 'The Ironjaw',
    nameTh: 'เดอะ ไอออนจอว์',
    realName: 'Victor Harrow',
    icon: '🪤',
    difficultyTh: 'มือใหม่',
    baseSpeed: 4.6,
    terrorRadius: 32,
    lullabyRadius: 0,
    powerNameEn: 'Jaw Snare',
    powerNameTh: 'กับดักเหล็ก (Jaw Snares)',
    powerDescTh: 'พกกับดักเหล็กได้สูงสุด 2 ชิ้น (รวม 6 ชิ้นในฉาก) วางดักตามจุด Loop/หน้าต่าง/Pallet เหยื่อเหยียบจะติดกับดักและบาดเจ็บทันที!',
    controlHintTh: 'คลิกขวา / F ค้าง: วางกับดัก • E ใกล้กับดัก: เก็บกับดัก',
  },
  {
    id: 'wraith',
    nameEn: 'The Phantom',
    nameTh: 'เดอะ แฟนทอม',
    realName: 'Damien Vale',
    icon: '🔔',
    difficultyTh: 'มือใหม่',
    baseSpeed: 4.6,
    terrorRadius: 32,
    lullabyRadius: 0,
    powerNameEn: 'Hollow Bell',
    powerNameTh: 'ระฆังวิญญาณ (Hollow Bell)',
    powerDescTh: 'สั่นระฆังเข้าสู่สถานะล่องหน (Cloak): พรางตัวเกือบโปร่งใส, Terror Radius 0m, วิ่งเร็ว 6.0 m/s และได้สปีดพุ่งโจมตีหลัง Uncloak!',
    controlHintTh: 'คลิกขวา / F ค้าง: สั่นระฆังเข้า/ออกสถานะล่องหน (Cloak)',
  },
  {
    id: 'huntress',
    nameEn: 'The Woodsman',
    nameTh: 'พรานขวานโลหิต',
    realName: 'Maren Kova',
    icon: '🪓',
    difficultyTh: 'ปานกลาง',
    baseSpeed: 4.4,
    terrorRadius: 20,
    lullabyRadius: 45,
    powerNameEn: 'Throwing Axes',
    powerNameTh: 'ขวานขว้างระยะไกล (5 เล่ม)',
    powerDescTh: 'ชาร์จแรงขว้างขวานโจมตีระยะไกลข้ามหน้าต่างหรือ Pallet ได้ เติมขวานได้ที่ตู้ Locker และมีเสียงร้องฮัม Lullaby ระยะ 45m!',
    controlHintTh: 'คลิกขวา / F ค้างแล้วปล่อย: ชาร์จขว้างขวาน • E ที่ตู้ Locker: เติมขวาน',
  },
  {
    id: 'hillbilly',
    nameEn: 'The Ravager',
    nameTh: 'เดอะ ราเวเจอร์',
    realName: 'Caleb Griggs',
    icon: '⛓️',
    difficultyTh: 'ขั้นสูง',
    baseSpeed: 4.6,
    terrorRadius: 32,
    lullabyRadius: 0,
    powerNameEn: 'Sawblade Rush',
    powerNameTh: 'เลื่อยคลั่งพุ่งสังหาร + Overdrive',
    powerDescTh: 'เร่งเลื่อยยนต์พุ่งด้วยความเร็วสูง 9.2–11.0 m/s ฟันทีเดียวล้มทันที (Insta-Down!) และตัดพัง Pallet ที่ขวางทางขาดกระจุย!',
    controlHintTh: 'คลิกขวา / F ค้าง: เร่งเครื่องและพุ่งด้วยเลื่อยยนต์',
  },
  {
    id: 'nurse',
    nameEn: 'The Pale Matron',
    nameTh: 'นางพยาบาลวิญญาณ (เนิร์ส)',
    realName: 'Clara Vance',
    icon: '🩺',
    difficultyTh: 'ขั้นสูงมาก',
    baseSpeed: 3.85,
    terrorRadius: 32,
    lullabyRadius: 0,
    powerNameEn: 'Spectral Blink',
    powerNameTh: 'วาร์ปทะลุสิ่งกีดขวาง (Blink • 2 ชาร์จ)',
    powerDescTh: 'เดินช้ากว่าเหยื่อ (3.85 m/s) แต่สามารถชาร์จวาร์ปทะลุกำแพงและสิ่งกีดขวางได้ไกลถึง 20m พร้อม Chain Blink ต่อเนื่องครั้งที่ 2 ก่อนติดอาการเหนื่อยหอบ (Fatigue)!',
    controlHintTh: 'คลิกขวา / F ค้างแล้วปล่อย: ชาร์จวาร์ป (Blink) • กดซ้ำใน 1.75 วิ: วาร์ปต่อเนื่อง (Chain Blink)',
  },
];

export const KILLER_BY_ID: Record<KillerId, KillerDef> = {
  trapper: KILLERS_LIST[0],
  wraith: KILLERS_LIST[1],
  huntress: KILLERS_LIST[2],
  hillbilly: KILLERS_LIST[3],
  nurse: KILLERS_LIST[4],
};

export function pickRandomKillerId(): KillerId {
  return KILLERS_LIST[Math.floor(Math.random() * KILLERS_LIST.length)].id;
}
