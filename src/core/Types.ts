import * as THREE from 'three';
import type { GameRole, HealthState, KillerId, MovementStance } from './GameConfig';
import type { MatchProgressionReward } from '../progression/ProgressionManager';

export interface PlayerCommand {
  moveForward: number; // -1..1
  moveRight: number;   // -1..1
  sprint: boolean;
  crouch: boolean;
  interact: boolean;
  secondaryAction: boolean; // Vault / Drop Pallet / Killer Power
  useItem: boolean;         // Right-Click / KeyF (Med-Kit, Flashlight, Toolbox Sabotage, Map, Key)
  attack: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
}

export type WorldObjectType =
  | 'generator'
  | 'hook'
  | 'pallet'
  | 'window'
  | 'exit_gate'
  | 'locker'
  | 'chest'
  | 'hatch_spot';

export interface WorldInteractable {
  id: string;
  type: WorldObjectType;
  labelTh: string;
  labelEn: string;
  actionHintTh: string;
  position: THREE.Vector3;
  rotationY: number;
  radius: number;
  mesh: THREE.Object3D;
  auraMesh?: THREE.Object3D;
  state: string;
  progress: number;
  zoneName: string;
}

export interface GeneratorEntity extends WorldInteractable {
  type: 'generator';
  state: 'incomplete' | 'completed' | 'blocked';
  pistons: THREE.Mesh[];
  lampLight: THREE.PointLight;
  bulbMeshes: THREE.Mesh[];
  spotlightCone?: THREE.Mesh;
  repairSlots: THREE.Vector3[];
  corruptCage?: THREE.Group;
  corruptTimer?: number;
  regressing?: boolean;
  activeRepairers?: number;
}

export interface PalletEntity extends WorldInteractable {
  type: 'pallet';
  state: 'up' | 'dropped' | 'broken';
  plankGroup: THREE.Group;
  colliderId?: string;
}

export interface WindowEntity extends WorldInteractable {
  type: 'window';
  state: 'open' | 'blocked';
  vaultNormal: THREE.Vector3;
  blockedTimer?: number;
}

export interface HookEntity extends WorldInteractable {
  type: 'hook';
  state: 'ready' | 'occupied' | 'sabotaged' | 'consumed';
  hookPoint: THREE.Vector3;
  lanternLight: THREE.PointLight;
  occupantId?: string | null;
  sabotageTimer?: number;
  sabotageProgress?: number;
}

export interface ExitGateEntity extends WorldInteractable {
  type: 'exit_gate';
  state: 'unpowered' | 'powered' | 'open';
  doorMesh: THREE.Mesh;
  switchPosition: THREE.Vector3;
  statusBulbs: THREE.Mesh[];
  gateLight: THREE.PointLight;
  escapeNormal: THREE.Vector3;
  doorColliderId?: string;
}

export type LockerDoorAnimMode = 'none' | 'slow' | 'fast' | 'killer_search' | 'killer_grab' | 'rattle';

export interface LockerEntity extends WorldInteractable {
  type: 'locker';
  state: 'empty' | 'occupied';
  leftDoor: THREE.Object3D;
  rightDoor: THREE.Object3D;
  crowsGroup?: THREE.Group;
  frontNormal: THREE.Vector3;
  occupantId?: string | null;
  doorAnimTimer?: number;
  doorAnimDuration?: number;
  doorAnimMode?: LockerDoorAnimMode;
  crowCount?: number;
}

export interface ChestEntity extends WorldInteractable {
  type: 'chest';
  state: 'closed' | 'opened';
  lidMesh: THREE.Mesh;
  searchProgress?: number;
}

export interface HatchSpotEntity extends WorldInteractable {
  type: 'hatch_spot';
  state: 'hidden' | 'closed' | 'open';
  lidMesh?: THREE.Mesh;
  hatchLight?: THREE.PointLight;
  mistColumn?: THREE.Mesh;
}

export interface MapZone {
  id: string;
  nameTh: string;
  nameEn: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface ActorState {
  id: string;
  name: string;
  isBot: boolean;
  role: GameRole;
  killerId?: KillerId;
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
  stance: MovementStance;
  health: HealthState;
  hookStages: number;
  velocity: THREE.Vector3;
  speed: number;
}

export interface SkillCheckSnapshot {
  active: boolean;
  kind: 'generator' | 'heal' | 'struggle';
  needleDeg: number;     // 0..360
  goodStartDeg: number;
  goodEndDeg: number;
  greatStartDeg: number;
  greatEndDeg: number;
  feedback: 'none' | 'great' | 'good' | 'miss';
  feedbackTimer: number;
}

export interface SurvivorHudCard {
  id: string;
  name: string;
  isPlayer: boolean;
  health: HealthState;
  hookStages: number;
  hookProgress: number;     // 0..1 remaining time in current stage
  bleedoutProgress: number; // 0..1 remaining bleedout
  activityLabel: string;
  inChase: boolean;
  carried: boolean;
}

export interface BearTrapEntity {
  id: string;
  position: THREE.Vector3;
  state: 'carried' | 'disarmed' | 'armed' | 'trapped';
  trappedSurvivorId: string | null;
  disarmProgress: number;
  escapeProgress: number;
  armedGraceTimer?: number;
  mesh: THREE.Group;
  leftJaw: THREE.Mesh;
  rightJaw: THREE.Mesh;
  auraMesh: THREE.Object3D;
}

export interface HatchetProjectile {
  id: string;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  age: number;
  mesh: THREE.Group;
}

export interface TrialSummary {
  finished: boolean;
  playerRole: GameRole;
  outcomeTitleTh: string;
  outcomeSubtitleTh: string;
  isVictory: boolean;
  escapedCount: number;
  sacrificedCount: number;
  hatchEscaped: boolean;
  egcTriggered: boolean;
  egcKills: number;
  gensCompleted: number;
  totalHooks: number;
  palletStuns: number;
  durationSeconds: number;
  survivors: Array<{ name: string; isPlayer: boolean; health: HealthState; hookStages: number }>;
  killerId?: KillerId;
  progression?: MatchProgressionReward;
  tutorialCompleted?: {
    titleTh: string;
    bpGranted: number;
    firstClear: boolean;
  };
}
