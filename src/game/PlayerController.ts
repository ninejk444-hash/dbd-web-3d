import * as THREE from 'three';
import type { EventBus } from '../core/EventBus';
import { GAME_CONFIG, type GameRole, type KillerId, type MovementStance } from '../core/GameConfig';
import type { ActorState, PlayerCommand } from '../core/Types';
import type { AnimationReport, DBDAnimState } from '../engine/CharacterAnimationController';
import type { LoadedCharacterAsset } from '../engine/CharacterAssetManager';
import { createDefaultKinematicContext, type KinematicContext } from '../engine/CharacterKinematics';
import {
  animateArticulatedRig,
  type ArticulatedCharacterRig,
  createKillerRedStain,
  createKillerRigById,
  createKillerViewModelById,
  createSurvivorRig,
  disposeObject3D,
} from '../engine/ProceduralModels';
import { KILLER_BY_ID } from '../killers/KillersData';
import type { CollisionWorld } from '../world/CollisionWorld';

export interface CharacterVisualInfo {
  role: GameRole;
  killerId: KillerId;
  isCustomModel: boolean;
  sourceLabel: string;
  facingOffsetDeg: number;
  report: AnimationReport | null;
}

export class PlayerController {
  public readonly state: ActorState;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private collision: CollisionWorld;
  private eventBus: EventBus;

  // Fallback articulated rigs (always ready when .glb is not yet dropped)
  private survivorFallbackRig: ArticulatedCharacterRig;
  private killerFallbackRig: ArticulatedCharacterRig;

  // Real loaded GLB/GLTF/FBX Mixamo character assets (override fallback automatically!)
  private customSurvivor: LoadedCharacterAsset | null = null;
  private customKiller: LoadedCharacterAsset | null = null;

  private killerViewModel: THREE.Group;
  private redStainGroup: THREE.Group;
  private studioKeyLight: THREE.PointLight;
  private studioRimLight: THREE.PointLight;

  private characterFacingYaw = 0;
  private prevFacingYaw = 0;
  private smoothTurnRate = 0;
  private smoothAccelLean = 0;
  private prevSpeed = 0;
  private weaponSwayX = 0;
  private weaponSwayY = 0;
  private prevCamYaw = 0;
  private prevCamPitch = 0;
  private survivorKinematics: KinematicContext = createDefaultKinematicContext(false);
  private killerKinematics: KinematicContext = createDefaultKinematicContext(true, 'trapper');
  private animTime = 0;
  private footstepAccum = 0;
  private attackSwingTimer = 0;
  private attackCooldown = 0;
  private smoothCamHeight = GAME_CONFIG.SURVIVOR_CAM_HEIGHT;

  // Model & Animation Studio showcase state
  private studioMode = false;
  private studioOrbitYaw = 0.4;
  private studioOrbitPitch = 0.14;
  private previewAnimOverride: DBDAnimState | null = null;
  private currentAnimState: DBDAnimState = 'idle';

  private moveDir = new THREE.Vector3();
  private camPivot = new THREE.Vector3();
  private camDesired = new THREE.Vector3();
  private lookTarget = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    eventBus: EventBus,
    initialPosition: THREE.Vector3,
    initialRole: GameRole = 'survivor',
  ) {
    this.scene = scene;
    this.camera = camera;
    this.collision = collision;
    this.eventBus = eventBus;

    this.state = {
      id: 'local_player',
      name: 'Player',
      isBot: false,
      role: initialRole,
      killerId: 'trapper',
      position: initialPosition.clone(),
      yaw: 0,
      pitch: -0.18,
      stance: 'idle',
      health: 'healthy',
      hookStages: 0,
      velocity: new THREE.Vector3(),
      speed: 0,
    };

    this.survivorFallbackRig = createSurvivorRig(0x3a526e);
    this.killerFallbackRig = createKillerRigById('trapper');
    this.scene.add(this.survivorFallbackRig.root);
    this.scene.add(this.killerFallbackRig.root);

    this.killerViewModel = createKillerViewModelById('trapper').root;
    this.camera.add(this.killerViewModel);

    const stain = createKillerRedStain();
    this.redStainGroup = stain.group;
    this.scene.add(this.redStainGroup);

    // Dedicated cinematic key & rim lights activated ONLY during Model Studio 360° inspection
    this.studioKeyLight = new THREE.PointLight(0xe4f0ff, 5.2, 10, 1.3);
    this.studioKeyLight.userData.lightTier = 'studio';
    this.studioKeyLight.visible = false;
    this.scene.add(this.studioKeyLight);

    this.studioRimLight = new THREE.PointLight(0xff7852, 3.2, 9, 1.4);
    this.studioRimLight.userData.lightTier = 'studio';
    this.studioRimLight.visible = false;
    this.scene.add(this.studioRimLight);

    this.applyRoleVisuals();
  }

  setCustomAsset(role: GameRole, asset: LoadedCharacterAsset | null): void {
    const existing = role === 'survivor' ? this.customSurvivor : this.customKiller;
    if (existing) {
      this.scene.remove(existing.wrapper);
      existing.animController.dispose();
      disposeObject3D(existing.wrapper);
    }

    if (role === 'survivor') {
      this.customSurvivor = asset;
    } else {
      this.customKiller = asset;
    }

    if (asset) {
      this.scene.add(asset.wrapper);
      asset.wrapper.position.copy(this.state.position);
      asset.animController.playState(this.currentAnimState, 0);
    }

    this.applyRoleVisuals();
  }

  getCustomAsset(role: GameRole): LoadedCharacterAsset | null {
    return role === 'survivor' ? this.customSurvivor : this.customKiller;
  }

  flipModelFacing(role: GameRole): void {
    const asset = this.getCustomAsset(role);
    if (!asset) return;
    asset.facingOffsetY = (asset.facingOffsetY + Math.PI) % (Math.PI * 2);
  }

  setKillerPreset(killerId: KillerId): void {
    if (this.state.killerId === killerId) return;
    this.state.killerId = killerId;

    this.scene.remove(this.killerFallbackRig.root);
    disposeObject3D(this.killerFallbackRig.root);
    this.killerFallbackRig = createKillerRigById(killerId);
    this.killerFallbackRig.root.position.copy(this.state.position);
    this.killerFallbackRig.root.rotation.y = this.characterFacingYaw + Math.PI;
    this.scene.add(this.killerFallbackRig.root);

    this.camera.remove(this.killerViewModel);
    disposeObject3D(this.killerViewModel);
    this.killerViewModel = createKillerViewModelById(killerId).root;
    this.camera.add(this.killerViewModel);

    this.killerKinematics = createDefaultKinematicContext(true, killerId);
    this.applyRoleVisuals();
  }

  getVisualInfo(role: GameRole): CharacterVisualInfo {
    const asset = this.getCustomAsset(role);
    const killerId: KillerId = this.state.killerId ?? 'trapper';
    if (asset) {
      return {
        role,
        killerId,
        isCustomModel: true,
        sourceLabel: asset.sourceLabel,
        facingOffsetDeg: Math.round((asset.facingOffsetY * 180) / Math.PI),
        report: asset.animController.getReport(),
      };
    }
    const killerName = KILLER_BY_ID[killerId]?.nameEn ?? 'The Ironjaw';
    return {
      role,
      killerId,
      isCustomModel: false,
      sourceLabel:
        role === 'survivor'
          ? 'Fallback: Articulated Survivor (18 Joints Biomechanical)'
          : `Fallback: ${killerName} (18 Joints Biomechanical)`,
      facingOffsetDeg: 0,
      report: null,
    };
  }

  setStudioMode(enabled: boolean): void {
    this.studioMode = enabled;
    this.studioKeyLight.visible = enabled;
    this.studioRimLight.visible = enabled;
    if (enabled) {
      // Face camera nicely toward front-right 3/4 portrait angle of the character
      this.studioOrbitYaw = this.characterFacingYaw + 0.42;
      this.studioOrbitPitch = 0.1;
    } else {
      this.previewAnimOverride = null;
    }
    this.applyRoleVisuals();
  }

  isStudioMode(): boolean {
    return this.studioMode;
  }

  orbitStudioCamera(deltaYaw: number, deltaPitch: number): void {
    this.studioOrbitYaw -= deltaYaw;
    this.studioOrbitPitch = Math.max(-0.35, Math.min(0.65, this.studioOrbitPitch + deltaPitch));
  }

  setPreviewAnimation(state: DBDAnimState | null): void {
    this.previewAnimOverride = state;
    const targetState = state ?? 'idle';
    this.currentAnimState = targetState;
    const activeCustom = this.state.role === 'survivor' ? this.customSurvivor : this.customKiller;
    if (activeCustom) {
      activeCustom.animController.playState(targetState, 0.18);
    }
  }

  getPreviewAnimation(): DBDAnimState | null {
    return this.previewAnimOverride;
  }

  setRole(role: GameRole, teleportPosition?: THREE.Vector3): void {
    this.state.role = role;
    if (teleportPosition) {
      this.state.position.copy(teleportPosition);
    }
    this.state.pitch = role === 'killer' ? -0.04 : -0.2;
    this.characterFacingYaw = this.state.yaw;
    this.applyRoleVisuals();
    this.eventBus.emit('role:changed', { role });
  }

  private enabled = true;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.survivorFallbackRig.root.visible = false;
      this.killerFallbackRig.root.visible = false;
      if (this.customSurvivor) this.customSurvivor.wrapper.visible = false;
      if (this.customKiller) this.customKiller.wrapper.visible = false;
      this.killerViewModel.visible = false;
      this.redStainGroup.visible = false;
      this.studioKeyLight.visible = false;
      this.studioRimLight.visible = false;
    } else {
      this.applyRoleVisuals();
    }
  }

  private applyRoleVisuals(): void {
    if (!this.enabled) return;
    const isSurvivor = this.state.role === 'survivor';

    // In Model Studio mode, ALWAYS display full 3rd-person body (even for Killer!) so user can inspect their GLB
    const showSurvivor = isSurvivor;
    const showKillerBody = !isSurvivor && this.studioMode;

    this.survivorFallbackRig.root.visible = showSurvivor && !this.customSurvivor;
    if (this.customSurvivor) {
      this.customSurvivor.wrapper.visible = showSurvivor;
    }

    this.killerFallbackRig.root.visible = showKillerBody && !this.customKiller;
    if (this.customKiller) {
      this.customKiller.wrapper.visible = showKillerBody;
    }

    // FPS weapon viewmodel only shows when actively playing Killer in FPS
    this.killerViewModel.visible = !isSurvivor && !this.studioMode;
    this.redStainGroup.visible = !isSurvivor;
  }

  update(dt: number, cmd: PlayerCommand): void {
    this.animTime += dt;

    if (this.studioMode) {
      this.updateStudioShowcase(dt);
      return;
    }

    // 1. Update look yaw / pitch
    this.state.yaw -= cmd.lookDeltaX;
    this.state.pitch -= cmd.lookDeltaY;

    const minPitch = this.state.role === 'killer' ? -1.15 : -1.1;
    const maxPitch = this.state.role === 'killer' ? 1.15 : 0.45;
    this.state.pitch = Math.max(minPitch, Math.min(maxPitch, this.state.pitch));

    // 2. Movement relative to camera yaw
    const sinY = Math.sin(this.state.yaw);
    const cosY = Math.cos(this.state.yaw);
    const forwardX = -sinY;
    const forwardZ = -cosY;
    const rightX = cosY;
    const rightZ = -sinY;

    let mx = forwardX * cmd.moveForward + rightX * cmd.moveRight;
    let mz = forwardZ * cmd.moveForward + rightZ * cmd.moveRight;
    const mag = Math.hypot(mx, mz);
    const isMoving = mag > 0.01;
    if (isMoving) {
      mx /= mag;
      mz /= mag;
    }

    // 3. Stance & speed
    let targetSpeed = 0;
    let stance: MovementStance = 'idle';

    if (this.state.role === 'survivor') {
      if (!isMoving) {
        stance = cmd.crouch ? 'crouch' : 'idle';
        targetSpeed = 0;
      } else if (cmd.crouch) {
        stance = 'crouch';
        targetSpeed = GAME_CONFIG.SURVIVOR_CROUCH_SPEED;
      } else if (cmd.sprint) {
        stance = 'sprint';
        targetSpeed = GAME_CONFIG.SURVIVOR_SPRINT_SPEED;
      } else {
        stance = 'walk';
        targetSpeed = GAME_CONFIG.SURVIVOR_WALK_SPEED;
      }
    } else {
      stance = isMoving ? 'sprint' : 'idle';
      targetSpeed = isMoving ? GAME_CONFIG.KILLER_BASE_SPEED : 0;
    }

    // 4. Move with physical acceleration/deceleration inertia & collision solve
    const targetVx = mx * targetSpeed;
    const targetVz = mz * targetSpeed;
    const inertiaRate = isMoving ? 17 : 21;
    const alpha = 1 - Math.exp(-inertiaRate * dt);
    this.state.velocity.x += (targetVx - this.state.velocity.x) * alpha;
    this.state.velocity.z += (targetVz - this.state.velocity.z) * alpha;
    let actualSpeed = Math.hypot(this.state.velocity.x, this.state.velocity.z);
    if (!isMoving && actualSpeed < 0.04) {
      this.state.velocity.set(0, 0, 0);
      actualSpeed = 0;
    }

    this.state.stance = actualSpeed > 0.08 ? stance : cmd.crouch && this.state.role === 'survivor' ? 'crouch' : 'idle';
    this.state.speed = actualSpeed;

    const radius = this.state.role === 'survivor' ? GAME_CONFIG.SURVIVOR_RADIUS : GAME_CONFIG.KILLER_RADIUS;
    const height =
      this.state.role === 'survivor'
        ? stance === 'crouch'
          ? GAME_CONFIG.SURVIVOR_CROUCH_HEIGHT
          : GAME_CONFIG.SURVIVOR_HEIGHT
        : GAME_CONFIG.KILLER_HEIGHT;

    if (actualSpeed > 0.04) {
      this.state.position.x += this.state.velocity.x * dt;
      this.state.position.z += this.state.velocity.z * dt;
      this.collision.resolveMovement(this.state.position, radius, height);

      if (this.state.role === 'survivor') {
        const desiredFacing = Math.atan2(this.state.velocity.x, this.state.velocity.z);
        this.characterFacingYaw = this.lerpAngle(this.characterFacingYaw, desiredFacing, Math.min(1, dt * 13));
      } else {
        this.characterFacingYaw = this.state.yaw + Math.PI;
      }

      const strideInterval =
        this.state.role === 'killer' ? 0.52 : stance === 'sprint' ? 0.34 : stance === 'crouch' ? 0.62 : 0.48;
      this.footstepAccum += dt;
      if (this.footstepAccum >= strideInterval) {
        this.footstepAccum = 0;
        this.eventBus.emit('footstep', {
          role: this.state.role,
          sprint: stance === 'sprint',
          crouch: stance === 'crouch',
          x: this.state.position.x,
          z: this.state.position.z,
        });
      }
    } else {
      this.footstepAccum = 0.25;
      this.collision.resolveMovement(this.state.position, radius, height);
    }

    // Track turn banking & acceleration lean for biomechanical animator
    let yawDelta = this.characterFacingYaw - this.prevFacingYaw;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    const safeDt = Math.max(0.004, dt);
    this.smoothTurnRate += (Math.max(-6, Math.min(6, yawDelta / safeDt)) - this.smoothTurnRate) * (1 - Math.exp(-10 * dt));
    this.smoothAccelLean +=
      (Math.max(-1, Math.min(1, ((actualSpeed - this.prevSpeed) / safeDt) * 0.14)) - this.smoothAccelLean) *
      (1 - Math.exp(-10 * dt));
    this.prevFacingYaw = this.characterFacingYaw;
    this.prevSpeed = actualSpeed;

    // 5. Killer attack swing
    if (this.attackCooldown > 0) this.attackCooldown -= dt;
    if (this.attackSwingTimer > 0) this.attackSwingTimer = Math.max(0, this.attackSwingTimer - dt);
    if (this.state.role === 'killer' && cmd.attack && this.attackCooldown <= 0) {
      this.attackSwingTimer = 0.36;
      this.attackCooldown = 0.72;
    }

    // 6. Compute canonical DBD Animation State
    const desiredAnim = this.computeAnimState(isMoving, stance);
    this.driveCharacterVisuals(dt, desiredAnim);

    // 7. Camera update
    if (this.state.role === 'survivor') {
      this.updateSurvivorCamera(dt, stance === 'crouch');
    } else {
      this.updateKillerFPS(dt, isMoving);
    }
  }

  private computeAnimState(isMoving: boolean, stance: MovementStance): DBDAnimState {
    if (this.previewAnimOverride) return this.previewAnimOverride;
    if (this.state.role === 'killer') {
      if (this.attackSwingTimer > 0) return 'attack';
      return isMoving ? 'walk' : 'idle';
    }
    if (stance === 'crouch') {
      return isMoving ? 'crouch_walk' : 'crouch_idle';
    }
    if (stance === 'sprint') return 'run';
    if (stance === 'walk') return 'walk';
    return 'idle';
  }

  private driveCharacterVisuals(dt: number, desiredAnim: DBDAnimState): void {
    const isSurvivor = this.state.role === 'survivor';
    const customAsset = isSurvivor ? this.customSurvivor : this.customKiller;
    const fallbackRig = isSurvivor ? this.survivorFallbackRig : this.killerFallbackRig;
    const kin = isSurvivor ? this.survivorKinematics : this.killerKinematics;

    kin.speed = this.studioMode ? 0 : this.state.speed;
    kin.turnRate = this.studioMode ? 0 : this.smoothTurnRate;
    kin.accelLean = this.studioMode ? 0 : this.smoothAccelLean;
    if (!this.studioMode && isSurvivor) {
      let lookOff = this.state.yaw + Math.PI - this.characterFacingYaw;
      while (lookOff > Math.PI) lookOff -= Math.PI * 2;
      while (lookOff < -Math.PI) lookOff += Math.PI * 2;
      kin.lookYawOffset = lookOff;
      kin.lookPitch = -this.state.pitch * 0.6;
    } else {
      kin.lookYawOffset = 0;
      kin.lookPitch = 0;
    }
    kin.actionProgress = this.attackSwingTimer > 0 ? 1 - this.attackSwingTimer / 0.36 : 0;

    if (customAsset) {
      customAsset.wrapper.position.copy(this.state.position);
      customAsset.wrapper.rotation.y = this.characterFacingYaw + customAsset.facingOffsetY;
      customAsset.wrapper.rotation.z = this.studioMode ? 0 : Math.max(-0.16, Math.min(0.16, this.smoothTurnRate * 0.04));
      if (desiredAnim !== this.currentAnimState) {
        customAsset.animController.playState(desiredAnim, 0.2);
        this.currentAnimState = desiredAnim;
      }
      customAsset.animController.update(dt);
    } else {
      fallbackRig.root.position.copy(this.state.position);
      fallbackRig.root.rotation.y = this.characterFacingYaw;
      animateArticulatedRig(fallbackRig, desiredAnim, this.animTime, dt, kin);
      this.currentAnimState = desiredAnim;
    }

    // Keep Killer Red Stain synced even in Model Studio
    if (!isSurvivor) {
      const stainYaw = this.studioMode ? this.characterFacingYaw + Math.PI : this.state.yaw;
      this.redStainGroup.position.set(this.state.position.x, 0, this.state.position.z);
      this.redStainGroup.rotation.y = stainYaw;
    }
  }

  /**
   * 360-degree Close-Up Character Turntable Camera for Model & Animation Studio
   * Offsets look target to the camera's right so the character stands dead-center
   * in the unobstructed LEFT 3D pane beside the right-hand Studio sidebar!
   */
  private updateStudioShowcase(dt: number): void {
    const desiredAnim = this.previewAnimOverride ?? 'idle';
    this.driveCharacterVisuals(dt, desiredAnim);

    const charHeight = this.state.role === 'survivor' ? GAME_CONFIG.SURVIVOR_HEIGHT : GAME_CONFIG.KILLER_HEIGHT;
    const focusY = charHeight * 0.52;
    const dist = this.state.role === 'survivor' ? 2.95 : 3.45;

    const sinY = Math.sin(this.studioOrbitYaw);
    const cosY = Math.cos(this.studioOrbitYaw);
    const cosP = Math.cos(this.studioOrbitPitch);
    const sinP = Math.sin(this.studioOrbitPitch);

    // Camera right vector in XZ plane when looking from (sinY, cosY) toward origin is (cosY, -sinY)
    const rightX = cosY;
    const rightZ = -sinY;
    const frameShift = dist * 0.32;

    const cx = this.state.position.x + sinY * cosP * dist + rightX * frameShift;
    const cy = Math.max(0.55, focusY + sinP * dist);
    const cz = this.state.position.z + cosY * cosP * dist + rightZ * frameShift;

    this.camera.position.lerp(new THREE.Vector3(cx, cy, cz), Math.min(1, dt * 12));
    this.camera.lookAt(
      this.state.position.x + rightX * frameShift,
      focusY,
      this.state.position.z + rightZ * frameShift,
    );

    // Crisp moonlight key light in front + warm horror backlight rim behind character
    this.studioKeyLight.position.set(
      this.state.position.x + Math.sin(this.studioOrbitYaw + 0.5) * 2.5,
      charHeight + 0.65,
      this.state.position.z + Math.cos(this.studioOrbitYaw + 0.5) * 2.5,
    );
    this.studioRimLight.position.set(
      this.state.position.x - sinY * 2.2,
      charHeight * 0.85,
      this.state.position.z - cosY * 2.2,
    );
  }

  private updateSurvivorCamera(dt: number, crouching: boolean): void {
    const desiredHeight = crouching ? GAME_CONFIG.SURVIVOR_CAM_CROUCH_HEIGHT : GAME_CONFIG.SURVIVOR_CAM_HEIGHT;
    this.smoothCamHeight += (desiredHeight - this.smoothCamHeight) * Math.min(1, dt * 10);

    const yaw = this.state.yaw;
    const pitch = this.state.pitch;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const shoulderX = cosY * GAME_CONFIG.SURVIVOR_CAM_SHOULDER_OFFSET;
    const shoulderZ = -sinY * GAME_CONFIG.SURVIVOR_CAM_SHOULDER_OFFSET;

    this.camPivot.set(
      this.state.position.x + shoulderX * 0.5,
      this.state.position.y + this.smoothCamHeight,
      this.state.position.z + shoulderZ * 0.5,
    );

    const dist = GAME_CONFIG.SURVIVOR_CAM_DISTANCE;
    this.camDesired.set(
      this.camPivot.x + sinY * cosP * dist + shoulderX * 0.45,
      Math.max(0.32, this.camPivot.y - sinP * dist),
      this.camPivot.z + cosY * cosP * dist + shoulderZ * 0.45,
    );

    const hitT = this.collision.raycastCamera(this.camPivot, this.camDesired, 0.25);
    this.moveDir.subVectors(this.camDesired, this.camPivot).multiplyScalar(hitT);
    const finalCamPos = this.camPivot.clone().add(this.moveDir);
    finalCamPos.y = Math.max(0.35, finalCamPos.y);

    this.camera.position.copy(finalCamPos);

    this.lookTarget.set(
      this.camPivot.x - sinY * 2.0,
      this.camPivot.y + sinP * 1.4,
      this.camPivot.z - cosY * 2.0,
    );
    this.camera.lookAt(this.lookTarget);
  }

  private updateKillerFPS(dt: number, isMoving: boolean): void {
    const bobFreq = isMoving ? 8.2 : 1.6;
    const bobPhase = this.animTime * bobFreq;
    const headBobY = isMoving ? Math.sin(bobPhase * 2) * 0.042 : Math.sin(bobPhase) * 0.008;
    const headBobX = isMoving ? Math.cos(bobPhase) * 0.024 : 0;

    // Weapon inertial lag from mouse look velocity (gives heavy-metal weapon weight!)
    const yawVel = (this.state.yaw - this.prevCamYaw) / Math.max(0.004, dt);
    const pitchVel = (this.state.pitch - this.prevCamPitch) / Math.max(0.004, dt);
    this.prevCamYaw = this.state.yaw;
    this.prevCamPitch = this.state.pitch;
    const swayDamp = 1 - Math.exp(-9 * dt);
    this.weaponSwayX += (Math.max(-0.06, Math.min(0.06, -yawVel * 0.012)) - this.weaponSwayX) * swayDamp;
    this.weaponSwayY += (Math.max(-0.045, Math.min(0.045, -pitchVel * 0.01)) - this.weaponSwayY) * swayDamp;

    this.camera.position.set(
      this.state.position.x + Math.cos(this.state.yaw) * headBobX,
      this.state.position.y + GAME_CONFIG.KILLER_EYE_HEIGHT + headBobY,
      this.state.position.z - Math.sin(this.state.yaw) * headBobX,
    );

    const swingProgress = this.attackSwingTimer > 0 ? 1 - this.attackSwingTimer / 0.36 : 0;
    const slashArc = Math.sin(swingProgress * Math.PI);

    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.state.yaw;
    this.camera.rotation.x = this.state.pitch - slashArc * 0.04;
    this.camera.rotation.z = Math.cos(bobPhase) * (isMoving ? 0.012 : 0) + slashArc * 0.055;

    this.killerViewModel.position.set(
      0.36 + this.weaponSwayX - slashArc * 0.32 + Math.cos(bobPhase) * (isMoving ? 0.018 : 0.004),
      -0.34 + this.weaponSwayY - slashArc * 0.1 + Math.abs(Math.sin(bobPhase)) * (isMoving ? 0.022 : 0.005),
      -0.52 - slashArc * 0.2,
    );
    this.killerViewModel.rotation.set(
      0.1 + this.weaponSwayY * 2.2 - slashArc * 1.05,
      -0.18 + this.weaponSwayX * 2.4 + slashArc * 0.72,
      0.14 + slashArc * 0.62,
    );

    this.redStainGroup.position.set(this.state.position.x, 0, this.state.position.z);
    this.redStainGroup.rotation.y = this.state.yaw;
  }

  private lerpAngle(current: number, target: number, factor: number): number {
    let diff = target - current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * factor;
  }

  getPosition(): THREE.Vector3 {
    return this.state.position;
  }
}
