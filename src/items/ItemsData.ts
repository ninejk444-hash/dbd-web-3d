export type SurvivorItemId = 'none' | 'medkit' | 'flashlight' | 'toolbox' | 'map' | 'key';

export interface SurvivorItemDef {
  id: Exclude<SurvivorItemId, 'none'>;
  nameTh: string;
  nameEn: string;
  icon: string;
  maxCharges: number;
  descTh: string;
  usageHintTh: string;
}

export const SURVIVOR_ITEMS: ReadonlyArray<SurvivorItemDef> = [
  {
    id: 'medkit',
    nameTh: 'กล่องปฐมพยาบาล',
    nameEn: 'Med-Kit',
    icon: '🩹',
    maxCharges: 24,
    descTh: 'ใช้รักษาตัวเองเมื่อบาดเจ็บ (คลิกขวา / F ค้าง) หรือเร่งความเร็วรักษาเพื่อน +45%',
    usageHintTh: 'คลิกขวา / F ค้าง: รักษาตัวเอง (Self-Heal)',
  },
  {
    id: 'flashlight',
    nameTh: 'ไฟฉาย',
    nameEn: 'Flashlight',
    icon: '🔦',
    maxCharges: 12,
    descTh: 'ส่องลำแสงใส่ตา Killer (ระยะ 9m) ทำให้ตาบอด 2.2 วิ และทำ Flashlight Save ปล่อยเพื่อนที่ถูกอุ้มได้!',
    usageHintTh: 'คลิกขวา / F ค้าง: ส่องไฟฉายใส่ตา Killer',
  },
  {
    id: 'toolbox',
    nameTh: 'กล่องเครื่องมือ',
    nameEn: 'Toolbox',
    icon: '🧰',
    maxCharges: 20,
    descTh: 'เร่งความเร็วซ่อม Generator +50% อัตโนมัติ และกดคลิกขวา / F ใกล้ตะขอเพื่อพัง Hook ชั่วคราว 30 วิ',
    usageHintTh: 'ซ่อมไฟเร็ว +50% • คลิกขวา / F ใกล้ Hook: Sabotage',
  },
  {
    id: 'map',
    nameTh: 'แผนที่',
    nameEn: 'Map',
    icon: '🗺️',
    maxCharges: 20,
    descTh: 'กดคลิกขวา / F ค้างเพื่อเปิดเผย Aura ของ Generator, Exit Gate และ Hatch ทะลุกำแพงทั้งแผนที่',
    usageHintTh: 'คลิกขวา / F ค้าง: อ่าน Aura ของ Gen / Gate / Hatch',
  },
  {
    id: 'key',
    nameTh: 'กุญแจผี',
    nameEn: 'Skeleton Key',
    icon: '🗝️',
    maxCharges: 10,
    descTh: 'กดคลิกขวา / F ค้างเพื่อตรวจจับ Aura ของ Killer ในระยะ 24m และใช้ไขเปิด Hatch ที่ถูกปิดไปแล้วได้!',
    usageHintTh: 'คลิกขวา / F ค้าง: อ่าน Aura Killer / ไข Hatch ที่ปิดอยู่',
  },
];

export const ITEM_BY_ID: Record<Exclude<SurvivorItemId, 'none'>, SurvivorItemDef> = {
  medkit: SURVIVOR_ITEMS[0],
  flashlight: SURVIVOR_ITEMS[1],
  toolbox: SURVIVOR_ITEMS[2],
  map: SURVIVOR_ITEMS[3],
  key: SURVIVOR_ITEMS[4],
};

export function pickRandomChestItem(): Exclude<SurvivorItemId, 'none'> {
  const idx = Math.floor(Math.random() * SURVIVOR_ITEMS.length);
  return SURVIVOR_ITEMS[idx].id;
}
