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
    powerDescTh: 'พกกับดักได้สูงสุด 2 ชิ้น (วาง 2.0 วิ ได้ Haste +7.5% นาน 5 วิ) ห้ามวางซ้อนใกล้กันเกิน 2.2m และระวังเหยียบกับดักตัวเองจนชะงัก/ทำเหยื่อหลุดบ่า!',
    controlHintTh: 'คลิกขวา / F ค้าง: วางหรือตั้งกับดักใหม่ (2.0 วิ) • E ใกล้กับดัก: เก็บกลับ',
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
    powerDescTh: 'ล่องหน 1.5 วิ (วิ่ง 6.0 m/s, ไร้ Terror Radius, ฟัน/อุ้มไม่ได้แต่พังไม้/ข้ามหน้าต่างได้) ปรากฏตัวใช้ 3.0 วิ (เดินช้า 1.6 m/s) แล้วได้พุ่ง 6.9 m/s นาน 1.0 วิ!',
    controlHintTh: 'คลิกขวา / F ค้าง: สั่นระฆังล่องหน (1.5 วิ) / ปรากฏตัว (3.0 วิ)',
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
    powerDescTh: 'ง้างขวานอย่างน้อย 1.25 วิ (เดินช้า 3.08 m/s) ปาไกลสุด 40 m/s หลังปามีคูลดาวน์ 2.0 วิ (ห้ามฟัน/ปาซ้ำ) กดคลิกซ้ายเพื่อยกเลิก (คูลดาวน์ 1.0 วิ) และเติมขวานที่ Locker 3.0 วิ!',
    controlHintTh: 'คลิกขวา / F ค้าง ≥1.25 วิแล้วปล่อย: ปาขวาน • คลิกซ้ายขณะง้าง: ยกเลิก • E ที่ Locker: เติมขวาน',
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
    powerDescTh: 'เร่งเลื่อย 2.5 วิ (Overdrive 2.0 วิ) พุ่ง 10.1–12.2 m/s ฟันทีเดียวล้ม! เลี้ยวโค้ง (Curve) ได้ 0.75 วิแรกก่อนล็อกมุมเลี้ยว มีคูลดาวน์เก็บเลื่อย 2.5 วิ และชนกำแพงชะงัก 2.5 วิ!',
    controlHintTh: 'คลิกขวา / F ค้าง: เร่งเครื่องและพุ่งด้วยเลื่อยยนต์ (ปล่อยเพื่อหยุด/คูลดาวน์)',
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
    powerDescTh: 'เดินช้ากว่าเหยื่อ (3.85 m/s) ชาร์จวาร์ปทะลุกำแพงได้ไกล 20m พร้อม Chain Blink ใน 1.5 วิ ก่อนติดอาการเหนื่อยหอบ (Fatigue 2.0–3.5 วิ เดิน 0.96 m/s) ฟื้นชาร์จ 3 วิ/ครั้งหลังหายเหนื่อย!',
    controlHintTh: 'คลิกขวา / F ค้างแล้วปล่อย: วาร์ป Blink • กดซ้ำใน 1.5 วิ: Chain Blink • คลิกซ้าย: ฟันพิเศษ',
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
