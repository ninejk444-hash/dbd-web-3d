import * as THREE from 'three';
import { GAME_CONFIG, type GameRole, type HealthState, type KillerId, type MovementStance } from '../../src/core/GameConfig';
import type { DBDAnimState } from '../../src/engine/CharacterAnimationController';
import type { VaultMotion } from '../../src/game/CharacterActor';
import { SkillCheckSystem } from '../../src/game/SkillCheckSystem';
import { ITEM_BY_ID, type SurvivorItemId } from '../../src/items/ItemsData';
import { powerCooldownBlocksInteract, type PowerCooldownKind } from '../../src/killers/KillerPowerConfig';
import type { NetActorState, NetInputPacket } from '../../src/net/NetProtocol';
import type { AnyPerkId } from '../../src/perks/PerksData';
import type { AnyScoreCategory, PerkTier } from '../../src/progression/ProgressionManager';

export interface ServerBearTrap {
  id: string;
  position: THREE.Vector3;
  state: 'carried' | 'disarmed' | 'armed' | 'trapped';
  trappedSurvivorId: string | null;
  disarmProgress: number;
  escapeProgress: number;
  armedGraceTimer?: number;
}

export interface ServerHatchetProjectile {
  id: string;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  age: number;
}

export const EMPTY_INPUT: NetInputPacket = {
  seq: 0,
  yaw: 0,
  pitch: -0.15,
  moveForward: 0,
  moveRight: 0,
  sprint: false,
  crouch: false,
  interact: false,
  secondary: false,
  useItem: false,
  attack: false,
};

/**
 * Headless Authoritative Actor on the Multiplayer Server.
 * Implements the exact data surface used by shared SurvivorBotAI / KillerBotAI
 * plus per-player networking, anti-cheat rate limits, Bloodpoints, and Skill Checks.
 */
export class ServerActor {
  public readonly id: string;
  public name: string;
  public readonly role: GameRole;
  public readonly killerId: KillerId;
  public isBot: boolean;
  public ownerClientId: string | null;
  public readonly jacketColor: number;

  // Spatial kinematics
  public readonly position = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3();
  public yaw = 0;
  public facingYaw = 0;
  public pitch = -0.15;
  public speed = 0;
  public stance: MovementStance = 'idle';

  // Authentic DBD Health & Hook states
  public health: HealthState = 'healthy';
  public hookStages = 0;
  public hookStageTimer: number = GAME_CONFIG.HOOK_STAGE_DURATION_SECONDS;
  public bleedoutTimer: number = GAME_CONFIG.DYING_BLEEDOUT_SECONDS;
  public recoverProgress = 0;
  public healProgress = 0;
  public wiggleProgress = 0;
  public antiCampProgress = 0;
  public hookAttemptProgress = 0;
  public sacrificeTimer = 0;

  // Items, Perks, Bloodweb Tiers & Status Effects
  public equippedItem: SurvivorItemId = 'none';
  public itemCharges = 0;
  public itemMaxCharges = 0;
  public perks: AnyPerkId[] = [];
  public perkTiers: Partial<Record<AnyPerkId, PerkTier>> = {};
  public exhaustedTimer = 0;
  public sprintBoostTimer = 0;
  public enduranceTimer = 0;
  public mangledTimer = 0;
  public blindProgress = 0;
  public blindTimer = 0;
  public flashlightActive = false;
  public flashlightAimYaw = 0;
  public mapChanneling = false;
  public keyChanneling = false;
  public selfHealProgress = 0;
  public keyUnlockProgress = 0;

  // Killer Unique Power & Trap states
  public trapsCarried = 2;
  public trapPlaceProgress = 0;
  public trapperHasteTimer = 0;
  public trappedInId: string | null = null;
  public isCloaked = false;
  public cloakChannelProgress = 0;
  public cloakChannelTarget: 'cloak' | 'uncloak' | null = null;
  public uncloakBoostTimer = 0;
  public wraithStillTimer = 0;
  public wraithRequireBellRelease = false;
  public hatchets = 5;
  public hatchetMax = 5;
  public hatchetWindup = 0;
  public hatchetWinding = false;
  public hatchetCooldown = 0;
  public hatchetWindupChimed = false;
  public hatchetRequireRelease = false;
  public chainsawCharge = 0;
  public chainsawSprinting = false;
  public chainsawYaw = 0;
  public chainsawSprintElapsed = 0;
  public overdriveCharge = 0;
  public overdriveTimer = 0;
  public chainsawOverdriveGraceTimer = 0;
  public chainsawBumpTimer = 0;
  public chainsawBumpDuration = 2.5;
  // Unified DBD Post-Power / Cancel / Recovery Cooldown Lock
  public powerCooldownTimer = 0;
  public powerCooldownDuration = 0.5;
  public powerCooldownKind: PowerCooldownKind = 'none';
  // The Pale Matron (Nurse): Blink & Chain Blink + Post-Blink Fatigue states
  public blinkCharges = 2;
  public blinkMaxCharges = 2;
  public blinkRechargeTimer = 0;
  public blinkCharge = 0;
  public blinkCharging = false;
  public blinkChargeHoldTime = 0;
  public nurseFullHoldTimer = 0;
  public blinkTraveling = false;
  public blinkTravelTimer = 0;
  public blinkTravelDuration = 0.22;
  public readonly blinkStartPos = new THREE.Vector3();
  public readonly blinkTargetPos = new THREE.Vector3();
  public blinkChainTimer = 0;
  public blinkUsedCount = 0;
  public blinkSwungInChain = false;
  public blinkFatigueTimer = 0;
  public blinkFatigueDuration = 2.0;

  // Carry / Hook / Locker links
  public carriedByKiller = false;
  public carryingSurvivorId: string | null = null;
  public hookedOnId: string | null = null;
  public insideLockerId: string | null = null;

  // Combat, Chase & Action timers
  public hitSpeedBoostTimer = 0;
  public attackLungeTimer = 0;
  public attackCooldownTimer = 0;
  public stunTimer = 0;
  public actionLockTimer = 0;
  public actionLockTotalDuration = 1;
  public actionLockKind:
    | 'none'
    | 'pickup'
    | 'kick_gen'
    | 'break_pallet'
    | 'hook'
    | 'unhook'
    | 'locker'
    | 'reload_hatchets'
    | 'pickup_trap'
    | 'grab_trapped' = 'none';
  public actionLockTargetId: string | null = null;
  public vaultMotion: VaultMotion | null = null;
  public palletDropAnimTimer = 0;

  // Chase & Tracking timers
  public inChase = false;
  public chaseDuration = 0;
  public bloodlustTier = 0;
  public scratchTimer = 0;
  public bloodTimer = 0;
  public footstepAccum = 0;
  public activityLabel = '';
  public activeAnim: DBDAnimState = 'idle';
  public chaseWindowVaults = new Map<string, number>();

  // Per-player Authoritative Network, Skill Check, HUD Prompt & Scoring state
  public latestInput: NetInputPacket = { ...EMPTY_INPUT };
  public lastProcessedInputSeq = 0;
  public skillCheck: SkillCheckSystem | null = null;
  public repairingGenId: string | null = null;
  public prevRepairingGenId: string | null = null;
  public healingTargetId: string | null = null;
  public prevHealingTargetId: string | null = null;
  public beingHealedThisTick = false;
  public startItemId: SurvivorItemId = 'none';
  public itemDepletedThisMatch = false;
  public activeAction: { label: string; progress: number } | null = null;
  public promptTitle: string | null = null;
  public promptSub: string | null = null;
  public scoreTotals: Partial<Record<AnyScoreCategory, number>> = {};
  public bpChaseTimer = 0;
  public bpRepairProgressBucket = 0;

  // Anti-cheat packet rate counters
  public inputWindowStartMs = 0;
  public inputCountInWindow = 0;
  public actionWindowStartMs = 0;
  public actionCountInWindow = 0;
  public lastAntiCheatNoticeMs = 0;

  constructor(opts: {
    id: string;
    name: string;
    role: GameRole;
    killerId: KillerId;
    isBot: boolean;
    ownerClientId: string | null;
    spawnPos: THREE.Vector3;
    jacketColor: number;
  }) {
    this.id = opts.id;
    this.name = opts.name;
    this.role = opts.role;
    this.killerId = opts.killerId;
    this.isBot = opts.isBot;
    this.ownerClientId = opts.ownerClientId;
    this.jacketColor = opts.jacketColor;
    this.position.copy(opts.spawnPos);
    if (opts.role === 'killer') {
      this.pitch = -0.04;
    }
  }

  equipItem(itemId: SurvivorItemId): void {
    this.equippedItem = itemId;
    if (itemId === 'none') {
      this.itemCharges = 0;
      this.itemMaxCharges = 0;
    } else {
      const def = ITEM_BY_ID[itemId];
      this.itemMaxCharges = def.maxCharges;
      this.itemCharges = def.maxCharges;
    }
  }

  setPerks(perks: AnyPerkId[], tiers?: Partial<Record<AnyPerkId, PerkTier>>): void {
    this.perks = [...perks].slice(0, 4);
    this.perkTiers = tiers ? { ...tiers } : {};
  }

  hasPerk(id: AnyPerkId): boolean {
    return this.perks.includes(id);
  }

  getPerkTier(id: AnyPerkId): PerkTier {
    const raw = this.perkTiers[id];
    if (raw === 3 || raw === 2 || raw === 1) return raw;
    return 1;
  }

  isPlayableOnMap(): boolean {
    return this.health !== 'sacrificed' && this.health !== 'escaped';
  }

  startPowerCooldown(kind: PowerCooldownKind, duration: number): void {
    this.powerCooldownKind = kind;
    this.powerCooldownTimer = Math.max(0, duration);
    this.powerCooldownDuration = Math.max(0.1, duration);
  }

  isBusy(): boolean {
    return (
      this.stunTimer > 0 ||
      this.actionLockTimer > 0 ||
      this.vaultMotion !== null ||
      this.blinkTraveling ||
      this.blinkFatigueTimer > 0 ||
      this.chainsawBumpTimer > 0
    );
  }

  isPowerLockedForInteract(): boolean {
    if (this.role !== 'killer') return false;
    return (
      this.trapPlaceProgress > 0.01 ||
      this.cloakChannelTarget !== null ||
      this.hatchetWinding ||
      this.chainsawSprinting ||
      this.chainsawCharge > 0.05 ||
      this.blinkCharging ||
      this.blinkTraveling ||
      this.blinkChainTimer > 0 ||
      this.blinkFatigueTimer > 0 ||
      (this.powerCooldownTimer > 0 && powerCooldownBlocksInteract(this.powerCooldownKind))
    );
  }

  setAnimState(desired: DBDAnimState): void {
    this.activeAnim = desired;
  }

  toNetState(): NetActorState {
    return {
      id: this.id,
      name: this.name,
      role: this.role,
      killerId: this.killerId,
      isBot: this.isBot,
      ownerClientId: this.ownerClientId,
      x: Math.round(this.position.x * 1000) / 1000,
      y: Math.round(this.position.y * 1000) / 1000,
      z: Math.round(this.position.z * 1000) / 1000,
      yaw: Math.round(this.yaw * 1000) / 1000,
      facingYaw: Math.round(this.facingYaw * 1000) / 1000,
      pitch: Math.round(this.pitch * 1000) / 1000,
      speed: Math.round(this.speed * 100) / 100,
      stance: this.stance,
      anim: this.palletDropAnimTimer > 0 ? 'pallet_drop' : this.activeAnim,
      health: this.health,
      hookStages: this.hookStages,
      hookStageTimer: Math.round(this.hookStageTimer * 100) / 100,
      bleedoutTimer: Math.round(this.bleedoutTimer * 100) / 100,
      recoverProgress: Math.round(this.recoverProgress * 1000) / 1000,
      healProgress: Math.round(this.healProgress * 1000) / 1000,
      wiggleProgress: Math.round(this.wiggleProgress * 1000) / 1000,
      antiCampProgress: Math.round(this.antiCampProgress * 1000) / 1000,
      hookAttemptProgress: Math.round(this.hookAttemptProgress * 1000) / 1000,
      sacrificeTimer: Math.round(this.sacrificeTimer * 100) / 100,
      equippedItem: this.equippedItem,
      itemCharges: Math.round(this.itemCharges * 100) / 100,
      itemMaxCharges: this.itemMaxCharges,
      perks: this.perks,
      exhaustedTimer: Math.round(this.exhaustedTimer * 10) / 10,
      sprintBoostTimer: Math.round(this.sprintBoostTimer * 10) / 10,
      enduranceTimer: Math.round(this.enduranceTimer * 10) / 10,
      mangledTimer: Math.round(this.mangledTimer * 10) / 10,
      blindProgress: Math.round(this.blindProgress * 100) / 100,
      blindTimer: Math.round(this.blindTimer * 100) / 100,
      flashlightActive: this.flashlightActive,
      flashlightAimYaw: Math.round(this.flashlightAimYaw * 1000) / 1000,
      mapChanneling: this.mapChanneling,
      keyChanneling: this.keyChanneling,
      carriedByKiller: this.carriedByKiller,
      carryingSurvivorId: this.carryingSurvivorId,
      hookedOnId: this.hookedOnId,
      insideLockerId: this.insideLockerId,
      trappedInId: this.trappedInId,
      hitSpeedBoostTimer: Math.round(this.hitSpeedBoostTimer * 100) / 100,
      attackLungeTimer: Math.round(this.attackLungeTimer * 100) / 100,
      attackCooldownTimer: Math.round(this.attackCooldownTimer * 100) / 100,
      stunTimer: Math.round(this.stunTimer * 100) / 100,
      actionLockTimer: Math.round(this.actionLockTimer * 100) / 100,
      actionLockKind: this.actionLockKind,
      inChase: this.inChase,
      bloodlustTier: this.bloodlustTier,
      activityLabel: this.activityLabel,
      trapsCarried: this.trapsCarried,
      trapPlaceProgress: Math.round(this.trapPlaceProgress * 100) / 100,
      trapperHasteTimer: Math.round(this.trapperHasteTimer * 100) / 100,
      isCloaked: this.isCloaked,
      cloakChannelProgress: Math.round(this.cloakChannelProgress * 100) / 100,
      cloakChannelTarget: this.cloakChannelTarget,
      uncloakBoostTimer: Math.round(this.uncloakBoostTimer * 100) / 100,
      hatchets: this.hatchets,
      hatchetMax: this.hatchetMax,
      hatchetWindup: Math.round(this.hatchetWindup * 100) / 100,
      hatchetWinding: this.hatchetWinding,
      chainsawCharge: Math.round(this.chainsawCharge * 100) / 100,
      chainsawSprinting: this.chainsawSprinting,
      overdriveCharge: Math.round(this.overdriveCharge * 100) / 100,
      overdriveTimer: Math.round(this.overdriveTimer * 10) / 10,
      chainsawBumpTimer: Math.round(this.chainsawBumpTimer * 100) / 100,
      chainsawBumpDuration: Math.round(this.chainsawBumpDuration * 100) / 100,
      powerCooldownTimer: Math.round(this.powerCooldownTimer * 100) / 100,
      powerCooldownDuration: Math.round(this.powerCooldownDuration * 100) / 100,
      powerCooldownKind: this.powerCooldownKind,
      blinkCharges: this.blinkCharges,
      blinkMaxCharges: this.blinkMaxCharges,
      blinkCharge: Math.round(this.blinkCharge * 100) / 100,
      blinkCharging: this.blinkCharging,
      blinkTraveling: this.blinkTraveling,
      blinkChainTimer: Math.round(this.blinkChainTimer * 100) / 100,
      blinkFatigueTimer: Math.round(this.blinkFatigueTimer * 100) / 100,
      blinkFatigueDuration: Math.round(this.blinkFatigueDuration * 100) / 100,
      blinkUsedCount: this.blinkUsedCount,
    };
  }
}
