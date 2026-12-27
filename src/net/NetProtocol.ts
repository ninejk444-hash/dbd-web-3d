import type { BotDifficulty, GameRole, HealthState, KillerId, MapId, MovementStance } from '../core/GameConfig';
import type { SkillCheckSnapshot } from '../core/Types';
import type { DBDAnimState } from '../engine/CharacterAnimationController';
import type { SurvivorItemId } from '../items/ItemsData';
import type { PowerCooldownKind } from '../killers/KillerPowerConfig';
import type { AnyPerkId, PlayerLoadout } from '../perks/PerksData';
import type { AnyScoreCategory, PerkTier } from '../progression/ProgressionManager';

export const NET_PROTOCOL_VERSION = 1;

export type RoomPhase = 'lobby' | 'playing' | 'summary';

export interface RoomSettings {
  difficulty: BotDifficulty;
  genRepairSeconds: 60 | 90;
  botBackfill: boolean;
  isPublic: boolean;
  mapId?: MapId | 'random';
}

export interface RoomSlotSnapshot {
  slotType: 'survivor' | 'killer';
  slotIndex: number; // 0..3 for survivor, 0 for killer
  actorId: string;   // surv_1..4 or killer_1
  clientId: string | null;
  playerName: string;
  isBot: boolean;
  isHost: boolean;
  ready: boolean;
  killerId: KillerId;
  survivorItem: SurvivorItemId;
  perks: AnyPerkId[];
  connected: boolean;
}

export interface RoomChatMessage {
  id: number;
  senderName: string;
  senderRole: GameRole | 'system';
  text: string;
  timestamp: number;
}

export interface RoomStateSnapshot {
  roomCode: string;
  hostClientId: string;
  phase: RoomPhase;
  settings: RoomSettings;
  survivorSlots: RoomSlotSnapshot[]; // always 4
  killerSlot: RoomSlotSnapshot;      // always 1
  humanCount: number;
  maxHumans: 5;
  chat: RoomChatMessage[];
}

export interface PublicRoomSummary {
  roomCode: string;
  hostName: string;
  humanCount: number;
  maxHumans: 5;
  phase: RoomPhase;
  killerId: KillerId;
  difficulty: BotDifficulty;
  genRepairSeconds: 60 | 90;
  botBackfill: boolean;
  mapId?: MapId | 'random';
}

export interface NetInputPacket {
  seq: number;
  yaw: number;
  pitch: number;
  moveForward: number; // -1..1
  moveRight: number;   // -1..1
  sprint: boolean;
  crouch: boolean;
  interact: boolean;
  secondary: boolean;
  useItem: boolean;
  attack: boolean;
}

export type NetDiscreteAction = 'space' | 'interact_tap' | 'ability';

export interface MatchStartPayload {
  matchId: string;
  roomCode: string;
  mapId?: MapId;
  mapSeed?: number;
  killerId: KillerId;
  genRepairSeconds: 60 | 90;
  difficulty: BotDifficulty;
  localActorId: string;
  localRole: GameRole;
  actorMeta: Array<{
    id: string;
    name: string;
    role: GameRole;
    killerId: KillerId;
    isBot: boolean;
    ownerClientId: string | null;
    jacketColor: number;
  }>;
}

export interface NetActorState {
  id: string;
  name: string;
  role: GameRole;
  killerId: KillerId;
  isBot: boolean;
  ownerClientId: string | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
  facingYaw: number;
  pitch: number;
  speed: number;
  stance: MovementStance;
  anim: DBDAnimState;
  health: HealthState;
  hookStages: number;
  hookStageTimer?: number;
  bleedoutTimer?: number;
  recoverProgress?: number;
  healProgress?: number;
  wiggleProgress?: number;
  antiCampProgress?: number;
  hookAttemptProgress?: number;
  sacrificeTimer?: number;
  equippedItem: SurvivorItemId;
  itemCharges?: number;
  itemMaxCharges?: number;
  perks: AnyPerkId[];
  exhaustedTimer?: number;
  sprintBoostTimer?: number;
  enduranceTimer?: number;
  mangledTimer?: number;
  blindProgress?: number;
  blindTimer?: number;
  flashlightActive?: boolean;
  flashlightAimYaw?: number;
  mapChanneling?: boolean;
  keyChanneling?: boolean;
  carriedByKiller?: boolean;
  carryingSurvivorId?: string | null;
  hookedOnId?: string | null;
  insideLockerId?: string | null;
  lockerAfkCrows?: number;
  lockerAction?: 'none' | 'entering' | 'exiting' | 'grabbed';
  trappedInId?: string | null;
  // Combat, Chase & Action timers
  hitSpeedBoostTimer?: number;
  attackLungeTimer?: number;
  attackCooldownTimer?: number;
  stunTimer?: number;
  actionLockTimer?: number;
  actionLockKind?:
    | 'none'
    | 'pickup'
    | 'kick_gen'
    | 'break_pallet'
    | 'hook'
    | 'unhook'
    | 'locker'
    | 'locker_grab'
    | 'reload_hatchets'
    | 'pickup_trap'
    | 'grab_trapped';
  inChase?: boolean;
  bloodlustTier?: number;
  activityLabel?: string;
  // Killer unique powers (only serialized for the matching Killer — never bloated onto Survivors!)
  trapsCarried?: number;
  trapPlaceProgress?: number;
  trapperHasteTimer?: number;
  isCloaked?: boolean;
  cloakChannelProgress?: number;
  cloakChannelTarget?: 'cloak' | 'uncloak' | null;
  uncloakBoostTimer?: number;
  hatchets?: number;
  hatchetMax?: number;
  hatchetWindup?: number;
  hatchetWinding?: boolean;
  chainsawCharge?: number;
  chainsawSprinting?: boolean;
  overdriveCharge?: number;
  overdriveTimer?: number;
  chainsawBumpTimer?: number;
  chainsawBumpDuration?: number;
  powerCooldownTimer?: number;
  powerCooldownDuration?: number;
  powerCooldownKind?: PowerCooldownKind;
  blinkCharges?: number;
  blinkMaxCharges?: number;
  blinkCharge?: number;
  blinkCharging?: boolean;
  blinkTraveling?: boolean;
  blinkChainTimer?: number;
  blinkFatigueTimer?: number;
  blinkFatigueDuration?: number;
  blinkUsedCount?: number;
}

export interface NetWorldSnapshot {
  serverTime: number;
  tick: number;
  /** When true, world interactable arrays contain ONLY entities changed since this client's previous snapshot! */
  isDelta?: boolean;
  trialElapsed: number;
  gensCompleted: number;
  gatesPowered: boolean;
  egcActive: boolean;
  egcRemaining: number;
  egcSlowed: boolean;
  egcKills: number;
  totalHooks: number;
  palletStuns: number;
  hatchEscaped: boolean;
  corruptRemaining: number;
  bbqAuraTimer: number;
  bbqRevealIds: string[];
  bitterMurmurTimer: number;
  bitterRevealIds: string[];
  activeHatchId: string | null;
  activeHatchState: 'hidden' | 'closed' | 'open';
  actors: NetActorState[];
  generators: Array<{
    id: string;
    state: 'incomplete' | 'completed' | 'blocked';
    progress: number;
    regressing: boolean;
    activeRepairers: number;
    corruptTimer: number;
  }>;
  pallets: Array<{ id: string; state: 'up' | 'dropped' | 'broken' }>;
  windows: Array<{ id: string; state: 'open' | 'blocked'; blockedTimer: number }>;
  hooks: Array<{
    id: string;
    state: 'ready' | 'occupied' | 'sabotaged' | 'consumed';
    occupantId: string | null;
    sabotageTimer: number;
  }>;
  exitGates: Array<{ id: string; state: 'unpowered' | 'powered' | 'open'; progress: number }>;
  lockers: Array<{
    id: string;
    state: 'empty' | 'occupied';
    occupantId: string | null;
    doorAnimTimer: number;
    doorAnimDuration?: number;
    doorAnimMode?: 'none' | 'slow' | 'fast' | 'killer_search' | 'killer_grab' | 'rattle';
    crowCount?: number;
  }>;
  chests: Array<{ id: string; state: 'closed' | 'opened'; searchProgress: number }>;
  bearTraps: Array<{
    id: string;
    x: number;
    z: number;
    state: 'carried' | 'disarmed' | 'armed' | 'trapped';
    trappedSurvivorId: string | null;
  }>;
  hatchets: Array<{ id: string; x: number; y: number; z: number; vx: number; vy: number; vz: number }>;
  // Per-recipient personalized private state (anti-wallhack & authoritative feedback)
  lastProcessedInputSeq: number;
  localSkillCheck: SkillCheckSnapshot;
  localActiveAction: { label: string; progress: number } | null;
  localPromptTitle: string | null;
  localPromptSub: string | null;
  localTotalBp: number;
  humanCount: number;
}

export type NetSfxKind =
  | 'footstep'
  | 'weapon_slash'
  | 'scream'
  | 'pallet_slam'
  | 'vault_scuff'
  | 'gen_complete'
  | 'gate_powered'
  | 'egc_start'
  | 'hatch_spawn'
  | 'hatch_close'
  | 'self_unhook'
  | 'chest_open'
  | 'hook_sabotage'
  | 'flashlight_blind'
  | 'dead_hard'
  | 'sprint_burst'
  | 'bear_trap_set'
  | 'bear_trap_snap'
  | 'wailing_bell'
  | 'hatchet_ready'
  | 'hatchet_throw'
  | 'hatchet_hit'
  | 'chainsaw_pulse'
  | 'chainsaw_bump'
  | 'overdrive'
  | 'nurse_charge'
  | 'nurse_blink'
  | 'nurse_fatigue'
  | 'explosion'
  | 'entity_roar'
  | 'hook_impale'
  | 'unhook_lift'
  | 'entity_stage2'
  | 'entity_stab'
  | 'hook_strain'
  | 'skillcheck_warn'
  | 'skillcheck_result'
  | 'locker_door'
  | 'stillness_crow'
  | 'muffled_breath';

export type NetGameEvent =
  | {
      type: 'sfx';
      kind: NetSfxKind;
      x?: number;
      y?: number;
      z?: number;
      atten?: number;
      flag?: boolean;
      flag2?: boolean;
      num?: number;
      str?: string;
      sourceActorId?: string;
    }
  | { type: 'loud_noise'; x: number; y: number; z: number; reason: string; notifyAll: boolean }
  | { type: 'scratch_mark'; x: number; z: number }
  | { type: 'blood_pool'; x: number; z: number }
  | { type: 'blood_spray'; x: number; y: number; z: number; count: number }
  | { type: 'gen_sparks'; x: number; y: number; z: number; count: number; explosion: boolean }
  | { type: 'wood_splinters'; x: number; y: number; z: number; count: number }
  | { type: 'cloak_smoke'; x: number; y: number; z: number; uncloaking: boolean; count: number }
  | { type: 'entity_sacrifice'; x: number; z: number }
  | { type: 'hook_bubble'; x: number; y: number; z: number }
  | { type: 'entity_claw_impulse'; actorId: string; isStab: boolean }
  | { type: 'toast'; message: string; duration?: number }
  | { type: 'bp_award'; category: AnyScoreCategory; amount: number; labelTh: string }
  | { type: 'anticheat_notice'; reason: string };

export interface NetMatchEndPayload {
  roomCode: string;
  playerRole: GameRole;
  killerId: KillerId;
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
  localEscaped: boolean;
  localEquippedItem?: SurvivorItemId;
  localItemDepleted?: boolean;
  categoryTotals: Partial<Record<AnyScoreCategory, number>>;
  survivors: Array<{ name: string; isPlayer: boolean; health: HealthState; hookStages: number }>;
}

// =========================================================================
// CLIENT -> SERVER MESSAGES
// =========================================================================
export type ClientToServerMessage =
  | { type: 'hello'; playerName: string }
  | { type: 'reconnect'; token: string; playerName: string }
  | { type: 'list_rooms' }
  | {
      type: 'create_room';
      playerName: string;
      settings: RoomSettings;
      loadout: PlayerLoadout;
      perkTiers: Partial<Record<AnyPerkId, PerkTier>>;
      preferredRole?: GameRole;
    }
  | {
      type: 'join_room';
      roomCode: string;
      playerName: string;
      loadout: PlayerLoadout;
      perkTiers: Partial<Record<AnyPerkId, PerkTier>>;
      preferredRole?: GameRole;
    }
  | { type: 'leave_room' }
  | { type: 'select_slot'; role: GameRole; slotIndex?: number }
  | {
      type: 'update_loadout';
      loadout: PlayerLoadout;
      perkTiers: Partial<Record<AnyPerkId, PerkTier>>;
    }
  | { type: 'update_room_settings'; settings: Partial<RoomSettings> }
  | { type: 'set_ready'; ready: boolean }
  | { type: 'kick_member'; targetClientId: string }
  | { type: 'chat'; text: string }
  | { type: 'start_match' }
  | { type: 'return_to_room_lobby' }
  | { type: 'input'; input: NetInputPacket }
  | { type: 'action'; kind: NetDiscreteAction }
  | { type: 'ping'; clientTime: number };

// =========================================================================
// SERVER -> CLIENT MESSAGES
// =========================================================================
export type ServerToClientMessage =
  | { type: 'welcome'; clientId: string; reconnectToken?: string; protocolVersion: number; serverTime: number }
  | { type: 'room_list'; rooms: PublicRoomSummary[] }
  | { type: 'room_state'; room: RoomStateSnapshot }
  | { type: 'room_left' }
  | { type: 'kicked'; reason: string }
  | { type: 'match_start'; payload: MatchStartPayload }
  | { type: 'state_snapshot'; snapshot: NetWorldSnapshot; events: NetGameEvent[] }
  | { type: 'game_events'; events: NetGameEvent[] }
  | { type: 'match_end'; payload: NetMatchEndPayload }
  | { type: 'pong'; clientTime: number; serverTime: number }
  | { type: 'error'; code: string; message: string };
