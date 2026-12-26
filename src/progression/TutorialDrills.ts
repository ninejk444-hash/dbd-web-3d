import type { GameRole } from '../core/GameConfig';

export type TutorialDrillId = 'beginner' | 'intermediate' | 'advanced';

export interface TutorialStepState {
  id: string;
  labelTh: string;
  current: number;
  target: number;
  done: boolean;
}

export interface TutorialDrillDef {
  id: TutorialDrillId;
  levelLabelTh: string;
  titleTh: string;
  role: GameRole;
  icon: string;
  descTh: string;
  bpReward: number;
  steps: Array<{ id: string; labelTh: string; target: number }>;
}

export const TUTORIAL_DRILLS: ReadonlyArray<TutorialDrillDef> = [
  {
    id: 'beginner',
    levelLabelTh: 'ระดับเริ่มต้น (Beginner)',
    titleTh: 'พื้นฐานผู้รอดชีวิต: เดิน ซ่อมไฟ Skill Check & ช่วยเพื่อน',
    role: 'survivor',
    icon: '🟢',
    descTh: 'ฝึกการเคลื่อนที่ ย่อตัวหลบเสียง ซ่อม Generator กดจังหวะ Skill Check และช่วยเหลือเพื่อนร่วมทีม (Killer บอทระดับง่าย)',
    bpReward: 5000,
    steps: [
      { id: 'crouch_walk', labelTh: 'กด [Ctrl/C] ย่อตัวเดินหลบซ่อน 2 วินาที', target: 2 },
      { id: 'gen_progress', labelTh: 'ซ่อม Generator รวมอย่างน้อย 30%', target: 30 },
      { id: 'skill_check', labelTh: 'กด [Space] ผ่าน Skill Check 1 ครั้ง', target: 1 },
      { id: 'altruism', labelTh: 'รักษาเพื่อนหรือช่วยเพื่อนลงจากตะขอ 1 ครั้ง', target: 1 },
    ],
  },
  {
    id: 'intermediate',
    levelLabelTh: 'ระดับกลาง (Intermediate)',
    titleTh: 'ศิลปะการ Looping: หน้าต่าง, Pallet Stun และการใช้ Perk/ไอเทม',
    role: 'survivor',
    icon: '🟡',
    descTh: 'ฝึกวิ่งวนสิ่งกีดขวางรับมือ Killer โดยตรง กระโดดข้ามหน้าต่าง ทิ้ง Pallet ขวางทาง และใช้ไอเทมหรือ Last Stand ในจังหวะสำคัญ',
    bpReward: 7500,
    steps: [
      { id: 'vault_window', labelTh: 'กด [Space] กระโดดข้ามหน้าต่าง (Window Vault) 2 ครั้ง', target: 2 },
      { id: 'drop_pallet', labelTh: 'ทิ้ง Pallet ขวางทางหรือทำ Pallet Stun ใส่ Killer 1 ครั้ง', target: 1 },
      { id: 'use_item_or_perk', labelTh: 'ใช้ไอเทม [คลิกขวา/F] หรือเปิดใช้ Perk [Q] 1 ครั้ง', target: 1 },
      { id: 'survive_chase', labelTh: 'ถ่วงเวลาในสถานะไล่ล่า (Chase) ครบ 15 วินาที', target: 15 },
    ],
  },
  {
    id: 'advanced',
    levelLabelTh: 'ระดับสูง (Advanced)',
    titleTh: 'ศาสตร์แห่ง Killer: พลังพิเศษ, การล่า, Hook & คุมช่วง Endgame',
    role: 'killer',
    icon: '🔴',
    descTh: 'สวมบท Killer ที่คุณเลือก ฝึกใช้พลังพิเศษ ไล่ฟันเหยื่อล้ม อุ้มแขวน Hook และกดดันพื้นที่ช่วงท้ายเกม!',
    bpReward: 10000,
    steps: [
      { id: 'use_killer_power', labelTh: 'ใช้พลังพิเศษของ Killer [คลิกขวา/F] 1 ครั้ง', target: 1 },
      { id: 'hit_survivor', labelTh: 'โจมตีโดน Survivor 2 ครั้ง (Melee หรือพลังพิเศษ)', target: 2 },
      { id: 'hook_survivor', labelTh: 'อุ้มและแขวน Survivor บนตะขอ (Hook) 1 ครั้ง', target: 1 },
      { id: 'pressure_object', labelTh: 'เตะทำลาย Generator, พัง Pallet หรือปิด Hatch 1 ครั้ง', target: 1 },
    ],
  },
];

export const TUTORIAL_DRILL_BY_ID: Record<TutorialDrillId, TutorialDrillDef> = {
  beginner: TUTORIAL_DRILLS[0],
  intermediate: TUTORIAL_DRILLS[1],
  advanced: TUTORIAL_DRILLS[2],
};

export interface TutorialHudSnapshot {
  drillId: TutorialDrillId;
  levelLabelTh: string;
  titleTh: string;
  bpReward: number;
  completed: boolean;
  steps: TutorialStepState[];
}
