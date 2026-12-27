import * as THREE from 'three';
import { GAME_CONFIG, type GameRole, type HealthState, type KillerId, type MovementStance } from '../core/GameConfig';
import type { DBDAnimState } from '../engine/CharacterAnimationController';
import type { LoadedCharacterAsset } from '../engine/CharacterAssetManager';
import { createDefaultKinematicContext, type KinematicContext } from '../engine/CharacterKinematics';
import {
  animateArticulatedRig,
  type ArticulatedCharacterRig,
  createAuraMaterial,
  createKillerRedStain,
  createKillerRigById,
  createSurvivorRig,
  disposeObject3D,
} from '../engine/ProceduralModels';
import { ITEM_BY_ID, type SurvivorItemId } from '../items/ItemsData';
import { powerCooldownBlocksInteract, type PowerCooldownKind } from '../killers/KillerPowerConfig';
import type { AnyPerkId } from '../perks/PerksData';
import type { LockerTransitionState } from './LockerSystem';

export interface VaultMotion {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  elapsed: number;
  duration: number;
  windowId: string;
}

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class CharacterActor {
  public readonly id: string;
  public name: string;
  public readonly role: GameRole;
  public readonly killerId: KillerId;
  public isBot: boolean;

  // Spatial kinematics
  public readonly position = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3();
  public yaw = 0;         // Look / camera yaw
  public facingYaw = 0;   // Body orientation yaw
  public pitch = -0.15;
  public speed = 0;
  public stance: MovementStance = 'idle';

  // Authentic DBD Health & Hook states
  public health: HealthState = 'healthy';
  public hookStages = 0;
  public hookStageTimer: number = GAME_CONFIG.HOOK_STAGE_DURATION_SECONDS;
  public bleedoutTimer: number = GAME_CONFIG.DYING_BLEEDOUT_SECONDS;
  public recoverProgress = 0; // 0..0.95
  public healProgress = 0;    // 0..1
  public wiggleProgress = 0;  // 0..1
  public antiCampProgress = 0; // 0..1 (Anti-Face-Camp self-unhook meter)
  public hookAttemptProgress = 0; // 0..1 (Stage 1 Attempt Escape 4% Kobe!)
  public sacrificeTimer = 0; // 0 = normal, >0..4.2s = Stage 3 Entity Ascension cinematic!
  public entityStabImpulse = 0; // 0..1 decaying (Stage 2 missed Struggle claw stab)
  public entityPushbackImpulse = 0; // 0..1 decaying (Stage 2 successful Struggle claw pushback)

  // Phase 5: Equipped Item, Perks & Status Effects
  public equippedItem: SurvivorItemId = 'none';
  public itemCharges = 0;
  public itemMaxCharges = 0;
  public perks: AnyPerkId[] = [];
  public exhaustedTimer = 0;     // 40s (Sprint Burst / Lithe / Dead Hard)
  public sprintBoostTimer = 0;   // 3.0s @ 150% speed
  public enduranceTimer = 0;     // 0.55s Dead Hard Endurance window
  public mangledTimer = 0;       // 60s Sloppy Butcher Mangled + Hemorrhage
  public blindProgress = 0;      // 0..1 Killer flashlight blind buildup
  public blindTimer = 0;         // 2.2s Killer blinded duration
  public flashlightActive = false;
  public flashlightAimYaw = 0;
  public mapChanneling = false;
  public keyChanneling = false;
  public selfHealProgress = 0;
  public keyUnlockProgress = 0;
  public beingHealedThisTick = false;

  // Phase 6: Killer Unique Power & Survivor Trap States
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
  public lockerTransition: LockerTransitionState | null = null;
  public lockerAction: 'none' | 'entering' | 'exiting' | 'grabbed' = 'none';
  public lockerAfkTimer = 0;
  public lockerCrowCount: 0 | 1 | 2 | 3 = 0;
  public lockerCrowNoiseTimer = 0;
  public lockerBreathTimer = 0;

  // Combat, Chase & Action timers
  public hitSpeedBoostTimer = 0;
  public attackLungeTimer = 0;
  public attackCooldownTimer = 0;
  public attackHitLanded = false;
  public stunTimer = 0;
  public actionLockTimer = 0;
  public actionLockTotalDuration = 1.0;
  public actionLockKind:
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

  // Window Entity-Blocker vault tracker
  public chaseWindowVaults = new Map<string, number>();

  // Biomechanical Kinematics & Physical Momentum State
  public readonly kinematics: KinematicContext;
  public hitFlinchImpulse = 0;
  public landingSquashImpulse = 0;
  private prevVisPos = new THREE.Vector3();
  private prevVisFacingYaw = 0;
  private prevMeasuredSpeed = 0;
  private smoothTurnRate = 0;
  private smoothAccelLean = 0;
  private smoothLookYaw = 0;
  private smoothLookPitch = 0;
  private prevHealth: HealthState = 'healthy';
  private prevWasVaulting = false;
  private syntheticVaultElapsed = 0;
  private visInitialized = false;

  // 3D Scene visuals
  public readonly rootGroup = new THREE.Group();
  private fallbackRig: ArticulatedCharacterRig;
  private customAsset: LoadedCharacterAsset | null = null;
  private redStainGroup: THREE.Group | null = null;
  private flashlightGroup: THREE.Group | null = null;
  private auraMesh: THREE.Mesh;
  private animTime = Math.random() * 10;
  private lastCloakOpacity = 1;

  constructor(
    scene: THREE.Scene,
    id: string,
    name: string,
    role: GameRole,
    isBot: boolean,
    spawnPos: THREE.Vector3,
    jacketColor = 0x3a526e,
    customAsset: LoadedCharacterAsset | null = null,
    killerId: KillerId = 'trapper',
  ) {
    this.id = id;
    this.name = name;
    this.role = role;
    this.killerId = killerId;
    this.isBot = isBot;
    this.position.copy(spawnPos);
    this.prevVisPos.copy(spawnPos);
    this.rootGroup.position.copy(spawnPos);
    this.kinematics = createDefaultKinematicContext(role === 'killer', role === 'killer' ? killerId : undefined);

    this.fallbackRig = role === 'survivor' ? createSurvivorRig(jacketColor) : createKillerRigById(killerId);
    this.rootGroup.add(this.fallbackRig.root);

    this.auraMesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.32, 1.0, 6, 10),
      createAuraMaterial(0xff3322),
    );
    this.auraMesh.position.y = 0.92;
    this.auraMesh.visible = false;
    this.rootGroup.add(this.auraMesh);

    if (role === 'killer') {
      const stain = createKillerRedStain();
      this.redStainGroup = stain.group;
      scene.add(this.redStainGroup);
    } else {
      const fg = new THREE.Group();
      const beamGeo = new THREE.ConeGeometry(1.15, 9.0, 16, 1, true);
      beamGeo.translate(0, -4.5, 0);
      beamGeo.rotateX(-Math.PI / 2);
      const beamMat = new THREE.MeshBasicMaterial({
        color: 0xfff0b8,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beamMesh = new THREE.Mesh(beamGeo, beamMat);
      fg.add(beamMesh);

      const spot = new THREE.SpotLight(0xfff1c4, 16, 12, Math.PI * 0.2, 0.55, 1.3);
      spot.position.set(0, 0, 0);
      const target = new THREE.Object3D();
      target.position.set(0, 0, 9);
      fg.add(target);
      spot.target = target;
      fg.add(spot);

      fg.visible = false;
      scene.add(fg);
      this.flashlightGroup = fg;
    }

    scene.add(this.rootGroup);
    if (customAsset) {
      this.setCustomAsset(customAsset);
    }
  }

  /**
   * Starts a locked action while recording total duration so procedural animations
   * (Kick / Pickup / Hook / Unhook) play perfectly synced 0..1 across the lock!
   */
  startActionLock(kind: CharacterActor['actionLockKind'], targetId: string | null, duration: number): void {
    this.actionLockKind = kind;
    this.actionLockTargetId = targetId;
    this.actionLockTimer = duration;
    this.actionLockTotalDuration = Math.max(0.1, duration);
  }

  startPowerCooldown(kind: PowerCooldownKind, duration: number): void {
    this.powerCooldownKind = kind;
    this.powerCooldownTimer = Math.max(0, duration);
    this.powerCooldownDuration = Math.max(0.1, duration);
  }

  /**
   * Smooth physical acceleration & deceleration inertia (responsive DBD weight without sluggishness!).
   */
  stepVelocityInertia(targetVx: number, targetVz: number, dt: number, accelRate = 18, decelRate = 22): void {
    const moving = Math.hypot(targetVx, targetVz) > 0.05;
    const rate = moving ? accelRate : decelRate;
    const alpha = 1 - Math.exp(-rate * dt);
    this.velocity.x += (targetVx - this.velocity.x) * alpha;
    this.velocity.z += (targetVz - this.velocity.z) * alpha;
    if (!moving && Math.hypot(this.velocity.x, this.velocity.z) < 0.04) {
      this.velocity.x = 0;
      this.velocity.z = 0;
    }
  }

  triggerHitFlinch(): void {
    this.hitFlinchImpulse = 1.0;
  }

  triggerLandingSquash(): void {
    this.landingSquashImpulse = 1.0;
  }

  triggerPalletDropAnim(): void {
    this.palletDropAnimTimer = 0.44;
  }

  setCustomAsset(asset: LoadedCharacterAsset | null): void {
    if (this.customAsset) {
      this.rootGroup.remove(this.customAsset.wrapper);
      this.customAsset.animController.dispose();
    }
    this.customAsset = asset;
    if (asset) {
      this.rootGroup.add(asset.wrapper);
      asset.animController.playState(this.activeAnim, 0);
    }
    this.fallbackRig.root.visible = !asset;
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

  setPerks(perks: AnyPerkId[]): void {
    this.perks = [...perks].slice(0, 4);
  }

  hasPerk(id: AnyPerkId): boolean {
    return this.perks.includes(id);
  }

  setAuraVisible(visible: boolean, hexColor = 0xff3322): void {
    this.auraMesh.visible = visible;
    if (visible) {
      (this.auraMesh.material as THREE.MeshBasicMaterial).color.setHex(hexColor);
    }
  }

  setCloakOpacity(opacity: number): void {
    const clamped = Math.max(0.05, Math.min(1, opacity));
    if (Math.abs(clamped - this.lastCloakOpacity) < 0.015) return;
    this.lastCloakOpacity = clamped;
    const isTranslucent = clamped < 0.98;
    const apply = (rootObj: THREE.Object3D) => {
      rootObj.traverse((child) => {
        if (!(child instanceof THREE.Mesh) || child === this.auraMesh) return;
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const mat of mats) {
          if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshBasicMaterial) {
            mat.transparent = isTranslucent;
            mat.opacity = clamped;
            mat.depthWrite = !isTranslucent;
          }
        }
      });
    };
    apply(this.fallbackRig.root);
    if (this.customAsset) {
      apply(this.customAsset.wrapper);
    }
  }

  isPlayableOnMap(): boolean {
    return this.health !== 'sacrificed' && this.health !== 'escaped';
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

  /** True when Killer is actively channeling a power or in a recovery window that forbids context interactions. */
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
    if (this.customAsset && desired !== this.activeAnim) {
      this.customAsset.animController.playState(desired, 0.16);
    }
    this.activeAnim = desired;
  }

  updateVisuals(dt: number, hideBodyForFirstPerson: boolean, isLocalPlayer = false): void {
    this.animTime += dt;
    if (this.palletDropAnimTimer > 0) {
      this.palletDropAnimTimer = Math.max(0, this.palletDropAnimTimer - dt);
    }

    // Detect health damage transitions automatically (works in both offline & online, incl. Chainsaw insta-down!)
    if (
      (this.prevHealth === 'healthy' && (this.health === 'injured' || this.health === 'dying')) ||
      (this.prevHealth === 'injured' && this.health === 'dying')
    ) {
      this.hitFlinchImpulse = 1.0;
    }
    this.prevHealth = this.health;

    // Detect Vault landing transition automatically -> Knee Absorption Squash!
    const isVaultingNow = this.vaultMotion !== null || this.activeAnim === 'vault';
    if (isVaultingNow && !this.vaultMotion) {
      this.syntheticVaultElapsed += dt;
    } else {
      this.syntheticVaultElapsed = 0;
    }
    if (this.prevWasVaulting && !isVaultingNow) {
      this.landingSquashImpulse = 1.0;
    }
    this.prevWasVaulting = isVaultingNow;

    // Decay spring impulse channels
    this.hitFlinchImpulse = Math.max(0, this.hitFlinchImpulse - dt * 3.4);
    this.landingSquashImpulse = Math.max(0, this.landingSquashImpulse - dt * 4.2);
    this.entityStabImpulse = Math.max(0, this.entityStabImpulse - dt * 2.5);
    this.entityPushbackImpulse = Math.max(0, this.entityPushbackImpulse - dt * 2.4);

    // Measure actual ground speed & angular turn rate from real world movement (eliminates foot-sliding!)
    if (!this.visInitialized) {
      this.prevVisPos.copy(this.position);
      this.prevVisFacingYaw = this.facingYaw;
      this.visInitialized = true;
    }

    const safeDt = Math.max(0.004, dt);
    const dispSpeed = Math.hypot(this.position.x - this.prevVisPos.x, this.position.z - this.prevVisPos.z) / safeDt;
    const measuredSpeed = dispSpeed < 16 ? dispSpeed : this.speed;
    const rawTurnRate = wrapAngle(this.facingYaw - this.prevVisFacingYaw) / safeDt;
    const rawAccel = (measuredSpeed - this.prevMeasuredSpeed) / safeDt;

    this.prevVisPos.copy(this.position);
    this.prevVisFacingYaw = this.facingYaw;
    this.prevMeasuredSpeed = measuredSpeed;

    const dampK = 1 - Math.exp(-10 * dt);
    this.smoothTurnRate += (Math.max(-6, Math.min(6, rawTurnRate)) - this.smoothTurnRate) * dampK;
    this.smoothAccelLean += (Math.max(-1, Math.min(1, rawAccel * 0.14)) - this.smoothAccelLean) * dampK;

    // Over-the-shoulder Head/Neck Look-At tracking for local Survivor (looks back at Killer!)
    let targetLookYaw = 0;
    let targetLookPitch = 0;
    if (isLocalPlayer && this.role === 'survivor' && !this.flashlightActive) {
      // Camera looks along (yaw + PI); compute signed offset relative to character facingYaw
      const camForwardYaw = this.yaw + Math.PI;
      targetLookYaw = wrapAngle(camForwardYaw - this.facingYaw);
      targetLookPitch = -this.pitch * 0.65;
    } else if (this.flashlightActive) {
      targetLookYaw = wrapAngle(this.flashlightAimYaw - this.facingYaw);
    }
    this.smoothLookYaw += (targetLookYaw - this.smoothLookYaw) * (1 - Math.exp(-11 * dt));
    this.smoothLookPitch += (targetLookPitch - this.smoothLookPitch) * (1 - Math.exp(-11 * dt));

    // Synchronized 0..1 Action Progress for one-shot choreographed animations!
    let actionProgress = 0;
    if (this.vaultMotion) {
      actionProgress = Math.min(1, this.vaultMotion.elapsed / Math.max(0.05, this.vaultMotion.duration));
    } else if (this.activeAnim === 'vault') {
      const estDur = this.role === 'killer' ? GAME_CONFIG.VAULT_KILLER_DURATION : 0.65;
      actionProgress = Math.min(1, this.syntheticVaultElapsed / estDur);
    } else if (this.palletDropAnimTimer > 0) {
      actionProgress = 1 - this.palletDropAnimTimer / 0.44;
    } else if (this.attackLungeTimer > 0) {
      actionProgress = 1 - this.attackLungeTimer / GAME_CONFIG.ATTACK_LUNGE_DURATION;
    } else if (this.actionLockTimer > 0 && this.actionLockTotalDuration > 0) {
      actionProgress = Math.max(0, Math.min(1, 1 - this.actionLockTimer / this.actionLockTotalDuration));
    }

    // Populate KinematicContext
    const k = this.kinematics;
    k.speed = measuredSpeed > 0.08 ? measuredSpeed : this.speed;
    k.turnRate = this.smoothTurnRate;
    k.accelLean = this.smoothAccelLean;
    k.lookYawOffset = this.smoothLookYaw;
    k.lookPitch = this.smoothLookPitch;
    k.actionProgress = actionProgress;
    k.equippedItem = this.equippedItem;
    k.flashlightActive = this.flashlightActive;
    k.mapChanneling = this.mapChanneling;
    k.keyChanneling = this.keyChanneling;
    k.hookStages = this.hookStages;
    k.hookAttemptProgress = this.hookAttemptProgress;
    k.sacrificeAscendProgress = this.sacrificeTimer > 0 ? Math.min(1, this.sacrificeTimer / 4.2) : 0;
    k.hitFlinch = Math.max(this.hitFlinchImpulse, this.entityStabImpulse * 0.85);
    k.landingSquash = this.landingSquashImpulse;
    k.isCloaked = this.isCloaked;
    k.hatchetWindup = this.hatchetWindup;
    k.chainsawCharge = this.chainsawCharge;
    k.chainsawSprinting = this.chainsawSprinting;

    const effectiveAnim: DBDAnimState = this.palletDropAnimTimer > 0 ? 'pallet_drop' : this.activeAnim;

    const hiddenClosedInLocker =
      Boolean(this.insideLockerId) &&
      !this.lockerTransition &&
      this.lockerAction === 'none';

    const visible =
      this.isPlayableOnMap() &&
      !hiddenClosedInLocker &&
      !hideBodyForFirstPerson;

    this.rootGroup.visible = visible;
    this.rootGroup.position.copy(this.position);

    if (this.customAsset) {
      this.customAsset.wrapper.visible = visible;
      this.customAsset.wrapper.rotation.y = this.facingYaw + this.customAsset.facingOffsetY;
      // Apply subtle turn banking & velocity-scaled Mixamo clip playback (eliminates foot-sliding on GLB too!)
      const bankRoll = Math.max(-0.18, Math.min(0.18, this.smoothTurnRate * 0.04));
      this.customAsset.wrapper.rotation.z = bankRoll;
      if (effectiveAnim === 'run' || effectiveAnim === 'injured_run') {
        this.customAsset.animController.setTimeScale(Math.max(0.7, Math.min(1.65, k.speed / 4.0)));
      } else if (effectiveAnim === 'walk' || effectiveAnim === 'injured_walk') {
        const refSpeed = this.role === 'killer' ? 4.5 : 2.26;
        this.customAsset.animController.setTimeScale(Math.max(0.65, Math.min(1.5, k.speed / refSpeed)));
      } else {
        this.customAsset.animController.setTimeScale(1.0);
      }
      this.customAsset.animController.update(dt);
      this.fallbackRig.root.visible = false;
    } else {
      this.fallbackRig.root.visible = visible;
      this.fallbackRig.root.rotation.y = this.facingYaw;
      if (visible) {
        animateArticulatedRig(this.fallbackRig, effectiveAnim, this.animTime, dt, k);
      }
    }

    if (this.redStainGroup) {
      this.redStainGroup.visible = this.isPlayableOnMap() && !this.isCloaked;
      this.redStainGroup.position.set(this.position.x, 0, this.position.z);
      this.redStainGroup.rotation.y = this.facingYaw + Math.PI;
    }

    if (this.flashlightGroup) {
      this.flashlightGroup.visible = this.flashlightActive && this.isPlayableOnMap();
      if (this.flashlightGroup.visible) {
        // Project flashlight beam from Survivor's raised right hand height!
        const handSideX = Math.cos(this.flashlightAimYaw) * 0.22;
        const handSideZ = -Math.sin(this.flashlightAimYaw) * 0.22;
        const fwdX = Math.sin(this.flashlightAimYaw) * 0.42;
        const fwdZ = Math.cos(this.flashlightAimYaw) * 0.42;
        this.flashlightGroup.position.set(
          this.position.x + handSideX + fwdX,
          this.position.y + 1.38,
          this.position.z + handSideZ + fwdZ,
        );
        this.flashlightGroup.rotation.y = this.flashlightAimYaw;
      }
    }
  }

  /**
   * Returns the exact 3D world position of this Survivor's chest cavity so the
   * Dead by Daylight Visual Terror Radius beating heart stays locked to the rib cage
   * across every stance (standing, crouching, repairing, crawling, vaulting, carried, hooked).
   */
  getChestWorldPosition(target: THREE.Vector3): THREE.Vector3 {
    if (!this.customAsset && this.fallbackRig.root.visible && !this.insideLockerId) {
      this.rootGroup.updateMatrixWorld(true);
      this.fallbackRig.chest.getWorldPosition(target);
      target.y += 0.08;
      return target;
    }

    let offsetY = 1.22;
    if (this.health === 'hooked') offsetY = 2.14;
    else if (this.carriedByKiller) offsetY = 0.16;
    else if (this.health === 'dying') offsetY = 0.26;
    else if (this.stance === 'crouch') offsetY = 0.86;
    else if (
      this.activeAnim === 'repair' ||
      this.activeAnim === 'heal' ||
      this.activeAnim === 'self_heal' ||
      this.activeAnim === 'search_chest'
    ) {
      offsetY = 0.96;
    }
    return target.set(this.position.x, this.position.y + offsetY, this.position.z);
  }

  dispose(scene: THREE.Scene): void {
    scene.remove(this.rootGroup);
    disposeObject3D(this.fallbackRig.root);
    this.auraMesh.geometry.dispose();
    (this.auraMesh.material as THREE.Material).dispose();
    if (this.redStainGroup) {
      scene.remove(this.redStainGroup);
      disposeObject3D(this.redStainGroup);
    }
    if (this.flashlightGroup) {
      scene.remove(this.flashlightGroup);
      disposeObject3D(this.flashlightGroup);
    }
    if (this.customAsset) {
      this.customAsset.animController.dispose();
    }
  }
}
