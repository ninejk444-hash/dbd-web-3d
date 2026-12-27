import * as THREE from 'three';
import { GAME_CONFIG } from '../core/GameConfig';
import type { LockerEntity } from '../core/Types';
import type { KillerViewModelBundle } from '../engine/ProceduralModels';
import type { CollisionWorld } from '../world/CollisionWorld';
import type { CharacterActor } from './CharacterActor';

function wrapAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Unified Realistic FPS Killer & TPS Survivor Camera + Weapon ViewModel Controller.
 * Shared across Offline 4v1 (TrialManager) and Online 4v1 (OnlineTrialManager) for 100% consistent feel:
 * - Stride-locked head bob & weight shift (synced to CharacterKinematics.stridePhase)
 * - Heavy mouse-look weapon inertia sway on both primary weapon & off-hand power item
 * - Multi-stage melee lunge slash + authentic DBD post-hit blood-wipe animation
 * - Action-synced FPS camera choreography (2-stomp kick jolts, pickup crouch-and-hoist, hook heave, trap crouch, chainsaw turn banking)
 * - Organic Survivor TPS landing knee-squash dip, hit flinch jolt, sprint boost pull-back & flashlight aim zoom
 */
export class CameraFeelController {
  private smoothCamHeight: number = GAME_CONFIG.SURVIVOR_CAM_HEIGHT;
  private smoothCamDist: number = GAME_CONFIG.SURVIVOR_CAM_DISTANCE;

  private prevKillerYaw = 0;
  private prevKillerPitch = 0;
  private killerCamInited = false;
  private weaponSwayX = 0;
  private weaponSwayY = 0;
  private smoothCamRoll = 0;
  private smoothCamKickPitch = 0;
  private smoothActionCamDip = 0;
  private smoothKillerFov = 70;
  private hatchetThrowRecoil = 0;

  private readonly camPivot = new THREE.Vector3();
  private readonly camDesired = new THREE.Vector3();
  private readonly camDiff = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly chestProjVec = new THREE.Vector3();

  triggerHatchetRecoil(): void {
    this.hatchetThrowRecoil = 1.0;
  }

  updateKillerFPS(
    dt: number,
    animClock: number,
    camera: THREE.PerspectiveCamera,
    k: CharacterActor,
    viewModel: KillerViewModelBundle,
  ): void {
    if (!this.killerCamInited) {
      this.prevKillerYaw = k.yaw;
      this.prevKillerPitch = k.pitch;
      this.killerCamInited = true;
    }

    const yawDelta = wrapAngle(k.yaw - this.prevKillerYaw);
    const pitchDelta = k.pitch - this.prevKillerPitch;
    this.prevKillerYaw = k.yaw;
    this.prevKillerPitch = k.pitch;

    // 1. Heavy metallic weapon inertial lag from mouse look
    const swayDamp = 1 - Math.exp(-11 * dt);
    const targetSwayX = Math.max(-0.07, Math.min(0.07, -yawDelta * 1.15));
    const targetSwayY = Math.max(-0.055, Math.min(0.055, -pitchDelta * 0.95));
    this.weaponSwayX += (targetSwayX - this.weaponSwayX) * swayDamp;
    this.weaponSwayY += (targetSwayY - this.weaponSwayY) * swayDamp;

    this.hatchetThrowRecoil = Math.max(0, this.hatchetThrowRecoil - dt * 3.8);

    // 2. Stride-locked locomotion bob (Nurse floats silently with hypnotic hover instead of heavy boot stomps!)
    const moveBlend = Math.max(0, Math.min(1, k.kinematics.speed / 3.8));
    const phase = k.kinematics.stridePhase;
    const isChainsawSprint = k.chainsawSprinting;
    const isNurse = k.killerId === 'nurse';
    const bobAmpY = isNurse ? 0.024 : isChainsawSprint ? 0.062 : 0.044;
    const strideBobY = isNurse ? Math.sin(animClock * 3.0) * 0.028 : Math.abs(Math.sin(phase)) * bobAmpY;
    const strideBobX = isNurse ? Math.cos(animClock * 1.5) * 0.01 : Math.cos(phase) * (isChainsawSprint ? 0.026 : 0.016);
    const idleBreathY = Math.sin(animClock * 1.65) * (isNurse ? 0.018 : 0.008);
    const bobY = strideBobY * moveBlend + idleBreathY * (1 - moveBlend);
    const bobX = strideBobX * moveBlend;

    // 3. Action-synchronized camera dip, pitch kick, and roll!
    let targetDip = 0;
    let targetKickPitch = 0;
    let targetRoll = Math.cos(phase) * 0.013 * moveBlend;

    // Vault landing knee absorption
    if (k.landingSquashImpulse > 0) {
      targetDip -= k.landingSquashImpulse * 0.14;
    }

    // Locked actions (Kick Gen/Pallet, Pickup, Hook Place, Reload)
    if (k.actionLockTimer > 0 && k.actionLockTotalDuration > 0) {
      const p = Math.max(0, Math.min(1, 1 - k.actionLockTimer / k.actionLockTotalDuration));
      if (k.actionLockKind === 'kick_gen' || k.actionLockKind === 'break_pallet') {
        // Two heavy boot stomps with crisp impact jolts
        const stomp1 = Math.exp(-Math.pow((p - 0.34) / 0.075, 2));
        const stomp2 = Math.exp(-Math.pow((p - 0.78) / 0.075, 2));
        const stomp = Math.max(stomp1, stomp2);
        targetKickPitch -= 0.25 + stomp * 0.16;
        targetDip -= stomp * 0.11;
        targetRoll += (stomp1 * 0.045 - stomp2 * 0.055);
      } else if (k.actionLockKind === 'pickup' || k.actionLockKind === 'grab_trapped') {
        // Crouch down to grab Survivor, then heave up onto left shoulder!
        const bend = p < 0.48 ? Math.sin((p / 0.48) * Math.PI * 0.5) : Math.cos(((p - 0.48) / 0.52) * Math.PI * 0.5);
        targetDip -= bend * 0.56;
        targetKickPitch -= bend * 0.46;
        if (p >= 0.48) {
          targetRoll += Math.sin(((p - 0.48) / 0.52) * Math.PI) * 0.09;
        }
      } else if (k.actionLockKind === 'hook') {
        const lift = Math.sin(p * Math.PI);
        targetDip += lift * 0.12;
        targetKickPitch += lift * 0.17;
        targetRoll -= lift * 0.05;
      } else if (k.actionLockKind === 'pickup_trap') {
        const bend = Math.sin(p * Math.PI);
        targetDip -= bend * 0.48;
        targetKickPitch -= bend * 0.42;
      } else if (k.actionLockKind === 'locker') {
        // Lean slightly into the open locker doors to inspect, then pull back cleanly
        const peer = Math.sin(p * Math.PI);
        targetKickPitch -= peer * 0.1;
        targetRoll += Math.sin(p * Math.PI * 2) * 0.032;
      } else if (k.actionLockKind === 'locker_grab') {
        // Dramatic DBD Locker Grab: yank doors wide, grab hiding Survivor, heave onto left shoulder!
        const reach = p < 0.45 ? Math.sin((p / 0.45) * Math.PI * 0.5) : Math.cos(((p - 0.45) / 0.55) * Math.PI * 0.5);
        targetKickPitch -= reach * 0.14;
        targetDip -= reach * 0.12;
        if (p >= 0.42) {
          targetRoll += Math.sin(((p - 0.42) / 0.58) * Math.PI) * 0.12;
        }
      }
    }

    // Trapper crouching to set Bear Trap
    if (k.killerId === 'trapper' && k.trapPlaceProgress > 0.02) {
      const trapBlend = Math.min(1, k.trapPlaceProgress * 2.2);
      targetDip -= trapBlend * 0.52;
      targetKickPitch -= trapBlend * 0.44;
    }

    // Hillbilly Chainsaw Sprint banking roll & engine vibration!
    let chainsawShakeX = 0;
    let chainsawShakeY = 0;
    if (isChainsawSprint) {
      targetRoll += Math.max(-0.14, Math.min(0.14, -k.kinematics.turnRate * 0.06));
      chainsawShakeX = Math.sin(animClock * 42) * 0.008;
      chainsawShakeY = Math.cos(animClock * 37) * 0.008;
    }

    // Melee Lunge slash camera punch!
    let slashArc = 0;
    let windupPull = 0;
    if (k.attackLungeTimer > 0) {
      const p = 1 - k.attackLungeTimer / GAME_CONFIG.ATTACK_LUNGE_DURATION;
      if (p < 0.22) {
        windupPull = p / 0.22;
        targetRoll += windupPull * 0.035;
      } else {
        slashArc = Math.sin(((p - 0.22) / 0.78) * Math.PI);
        targetRoll -= slashArc * 0.085;
        targetKickPitch -= slashArc * 0.05;
      }
    }

    // Hatchet throw crisp kickback
    if (this.hatchetThrowRecoil > 0) {
      targetKickPitch += this.hatchetThrowRecoil * 0.07;
      targetRoll += this.hatchetThrowRecoil * 0.04;
    }

    // Stun / Chainsaw Bump jarring stagger
    let stunYaw = 0;
    if (k.stunTimer > 0 || k.chainsawBumpTimer > 0) {
      const stunAmt = k.stunTimer > 0 ? Math.min(1, k.stunTimer / 0.6) : Math.min(1, k.chainsawBumpTimer / 0.6);
      stunYaw = Math.sin(animClock * 24) * 0.085 * stunAmt;
      targetKickPitch -= 0.26 * stunAmt;
      targetRoll += Math.sin(animClock * 20) * 0.11 * stunAmt;
    }

    // The Pale Matron (Nurse): Post-Blink Fatigue dramatic head slump & dizzy gasping sway!
    if (k.killerId === 'nurse' && k.blinkFatigueTimer > 0) {
      const fatFrac = Math.min(1, k.blinkFatigueTimer / 0.45);
      targetKickPitch -= 0.58 * fatFrac;
      targetDip -= 0.26 * fatFrac;
      targetRoll += Math.sin(animClock * 4.2) * 0.08 * fatFrac;
    }

    // Dynamic FOV Warp for Nurse Blink/Fatigue, Hillbilly Sprint, Wraith Uncloak Boost & Trapper Haste!
    const desiredFov =
      k.killerId === 'nurse' && k.blinkTraveling
        ? 92
        : k.killerId === 'nurse' && k.blinkFatigueTimer > 0
          ? 65.5
          : k.killerId === 'nurse' && k.blinkCharging
            ? 70 + k.blinkCharge * 6
            : k.chainsawSprinting
              ? 80
              : k.killerId === 'wraith' && k.uncloakBoostTimer > 0
                ? 76
                : k.killerId === 'trapper' && k.trapperHasteTimer > 0
                  ? 72.5
                  : 70;
    this.smoothKillerFov += (desiredFov - this.smoothKillerFov) * (1 - Math.exp(-14 * dt));
    if (Math.abs(camera.fov - this.smoothKillerFov) > 0.08) {
      camera.fov = this.smoothKillerFov;
      camera.updateProjectionMatrix();
    }

    // Smooth camera response springs
    const camDamp = 1 - Math.exp(-13 * dt);
    this.smoothActionCamDip += (targetDip - this.smoothActionCamDip) * camDamp;
    this.smoothCamKickPitch += (targetKickPitch - this.smoothCamKickPitch) * camDamp;
    this.smoothCamRoll += (targetRoll - this.smoothCamRoll) * camDamp;

    // Lateral right vector for stride weight-shift offset
    const rightX = Math.cos(k.yaw);
    const rightZ = -Math.sin(k.yaw);
    camera.position.set(
      k.position.x + rightX * (bobX + chainsawShakeX),
      k.position.y + GAME_CONFIG.KILLER_EYE_HEIGHT + bobY + this.smoothActionCamDip + chainsawShakeY,
      k.position.z + rightZ * (bobX + chainsawShakeX),
    );
    camera.rotation.order = 'YXZ';
    camera.rotation.y = k.yaw + stunYaw;
    camera.rotation.x = Math.max(-1.35, Math.min(1.25, k.pitch + this.smoothCamKickPitch));
    camera.rotation.z = this.smoothCamRoll;

    // 4. Primary Weapon ViewModel Choreography (Slash + Authentic Blood Wipe + Sway!)
    const pw = viewModel.primaryWeapon;
    const cloakDip = k.isCloaked ? -0.14 : 0;
    let wx = 0.36 + this.weaponSwayX - bobX * 0.55;
    let wy = -0.34 + cloakDip + this.weaponSwayY + bobY * 0.45;
    let wz = -0.52;
    let wrx = 0.1 + this.weaponSwayY * 0.8;
    let wry = -0.18 + this.weaponSwayX * 1.1;
    let wrz = 0.14 - this.weaponSwayX * 0.7;

    if (k.attackLungeTimer > 0) {
      // Windup pull back -> violent diagonal slash across screen!
      wx += windupPull * 0.1 - slashArc * 0.46;
      wy += windupPull * 0.12 - slashArc * 0.12;
      wz += windupPull * 0.08 - slashArc * 0.24;
      wrx += windupPull * 0.48 - slashArc * 1.25;
      wry -= windupPull * 0.22 - slashArc * 0.85;
      wrz -= windupPull * 0.2 - slashArc * 0.72;
    } else if (k.attackCooldownTimer > 0) {
      if (k.attackHitLanded) {
        // Authentic DBD Post-Hit Blood Wipe Animation!
        const w = Math.max(0, Math.min(1, 1 - k.attackCooldownTimer / GAME_CONFIG.ATTACK_HIT_COOLDOWN));
        let lift = 0;
        let wipeStroke = 0;
        if (w < 0.22) {
          lift = w / 0.22;
        } else if (w < 0.75) {
          lift = 1;
          const wt = (w - 0.22) / 0.53;
          wipeStroke = Math.sin(wt * Math.PI);
        } else {
          lift = 1 - (w - 0.75) / 0.25;
        }
        // Raise weapon into center-front view, inspect & wipe blood along blade!
        wx += -0.22 * lift + Math.sin(wipeStroke * Math.PI) * 0.06;
        wy += 0.11 * lift - wipeStroke * 0.03;
        wz += 0.06 * lift;
        wrx += 0.32 * lift + wipeStroke * 0.16;
        wry += 0.92 * lift - wipeStroke * 0.28;
        wrz += 0.76 * lift + wipeStroke * 0.25;
      } else {
        // Missed swing: brief heavy recovery dip
        const m = Math.max(0, Math.min(1, k.attackCooldownTimer / GAME_CONFIG.ATTACK_MISS_COOLDOWN));
        const dip = Math.sin(m * Math.PI);
        wy -= dip * 0.14;
        wrx -= dip * 0.34;
        wrz += dip * 0.18;
      }
    } else if (k.actionLockTimer > 0) {
      // Slightly tuck primary weapon away during Kick / Pickup / Hook so focus is clear
      wy -= 0.12;
      wrx -= 0.22;
    } else if (
      k.powerCooldownTimer > 0 &&
      k.powerCooldownKind !== 'none' &&
      k.powerCooldownKind !== 'bell_cooldown'
    ) {
      // Visually dip primary weapon during post-power recovery so player physically feels M1 lockout!
      const cdFrac = Math.min(1, k.powerCooldownTimer / Math.max(0.15, k.powerCooldownDuration));
      const dip = Math.sin(cdFrac * Math.PI * 0.85);
      wy -= 0.11 * dip;
      wrx -= 0.24 * dip;
    }

    pw.position.set(wx, wy, wz);
    pw.rotation.set(wrx, wry, wrz);

    // 5. Off-Hand Signature Power ViewModel (with inertial look sway!)
    const sp = viewModel.secondaryPower;
    if (sp) {
      if (k.killerId === 'trapper') {
        sp.visible = k.trapPlaceProgress > 0.02;
        sp.position.set(
          -0.22 + this.weaponSwayX * 0.8,
          -0.34 - k.trapPlaceProgress * 0.16 + this.weaponSwayY * 0.8,
          -0.54,
        );
      } else if (k.killerId === 'wraith') {
        const ringing = k.cloakChannelTarget !== null;
        const ringSwing = ringing ? Math.sin(animClock * 16) * 0.32 : 0;
        sp.position.set(
          (ringing ? -0.16 : -0.36) + this.weaponSwayX * 0.85,
          (ringing ? -0.21 : -0.36) + this.weaponSwayY * 0.85 + bobY * 0.35,
          -0.54,
        );
        sp.rotation.set(0.08 + this.weaponSwayY * 0.6, 0.15 + this.weaponSwayX * 0.8, ringSwing);
      } else if (k.killerId === 'huntress') {
        const inThrowRecovery =
          k.powerCooldownTimer > 0 &&
          (k.powerCooldownKind === 'hatchet_throw' || k.powerCooldownKind === 'hatchet_cancel');
        sp.visible = (k.hatchets > 0 && !inThrowRecovery) || this.hatchetThrowRecoil > 0.05;
        const w = k.hatchetWindup;
        const throwSnap = this.hatchetThrowRecoil;
        sp.position.set(
          -0.34 + w * 0.12 + throwSnap * 0.22 + this.weaponSwayX * 0.85,
          -0.36 + w * 0.26 - throwSnap * 0.14 + this.weaponSwayY * 0.85 + bobY * 0.3,
          -0.52 + w * 0.14 - throwSnap * 0.28,
        );
        sp.rotation.set(0.2 - w * 1.15 - throwSnap * 1.35, 0.25 - w * 0.2, -0.25 - throwSnap * 0.3);
      } else if (k.killerId === 'hillbilly') {
        const rev = k.chainsawSprinting ? 1 : k.chainsawCharge;
        const inSawCd =
          k.powerCooldownTimer > 0 &&
          (k.powerCooldownKind === 'chainsaw_sprint_end' ||
            k.powerCooldownKind === 'chainsaw_hit' ||
            k.powerCooldownKind === 'chainsaw_pallet' ||
            k.powerCooldownKind === 'chainsaw_cancel');
        const cdDrop = inSawCd ? -0.18 * Math.min(1, k.powerCooldownTimer / 0.45) : 0;
        const vib = rev > 0.05 ? Math.sin(animClock * 58) * 0.015 * rev : 0;
        const vibY = rev > 0.05 ? Math.cos(animClock * 51) * 0.014 * rev : 0;
        sp.position.set(
          -0.34 + rev * 0.24 + vib + this.weaponSwayX * 0.9,
          -0.38 + rev * 0.14 + cdDrop + vibY + this.weaponSwayY * 0.9 + bobY * 0.4,
          -0.56 - (k.chainsawSprinting ? 0.14 : 0),
        );
        sp.rotation.set(
          0.06 - rev * 0.12 + (inSawCd ? -0.28 : 0),
          0.15 - rev * 0.15,
          -0.08 + vib * 2.2 - this.smoothCamRoll * 0.6,
        );
        const motorMesh = sp.getObjectByName('chainsaw_motor') as THREE.Mesh | undefined;
        if (motorMesh && motorMesh.material instanceof THREE.MeshStandardMaterial) {
          const od = k.overdriveTimer > 0;
          motorMesh.material.emissive.setHex(od ? 0xff4c12 : 0x000000);
          motorMesh.material.emissiveIntensity = od ? 1.4 + Math.sin(animClock * 12) * 0.4 : 0;
        }
      } else if (k.killerId === 'nurse') {
        const ch = k.blinkCharging ? Math.max(0.15, k.blinkCharge) : 0;
        const fatigueDrop = k.blinkFatigueTimer > 0 ? -0.22 : 0;
        const trembleX = ch > 0 ? Math.sin(animClock * 42) * 0.012 * ch : 0;
        const trembleY = ch > 0 ? Math.cos(animClock * 38) * 0.012 * ch : 0;
        sp.position.set(
          -0.34 + ch * 0.18 + trembleX + this.weaponSwayX * 0.9,
          -0.34 + ch * 0.22 + fatigueDrop + trembleY + this.weaponSwayY * 0.9 + bobY * 0.4,
          -0.52 - (k.blinkTraveling ? 0.16 : ch * 0.08),
        );
        sp.rotation.set(0.15 - ch * 0.55 + (k.blinkFatigueTimer > 0 ? 0.5 : 0), 0.22 - ch * 0.18, -0.12 + trembleX * 3);
        const orbMesh = sp.getObjectByName('nurse_blink_orb') as THREE.Mesh | undefined;
        if (orbMesh && orbMesh.material instanceof THREE.MeshStandardMaterial) {
          const hasCharge = k.blinkCharges > 0;
          const activeGlow = k.blinkTraveling ? 3.2 : ch > 0 ? 1.6 + ch * 2.2 : k.blinkChainTimer > 0 ? 2.4 : hasCharge ? 0.95 : 0.15;
          orbMesh.scale.setScalar(0.75 + ch * 0.65 + (k.blinkTraveling ? 0.5 : 0));
          orbMesh.rotation.y = animClock * (2 + ch * 8);
          orbMesh.material.emissive.setHex(k.blinkChainTimer > 0 ? 0x38bdf8 : 0x22d3ee);
          orbMesh.material.emissiveIntensity = activeGlow;
          orbMesh.material.opacity = k.blinkFatigueTimer > 0 ? 0.15 : 0.78;
        }
      }
    }
  }

  updateSurvivorTPS(
    dt: number,
    animClock: number,
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    localActor: CharacterActor,
    focusActor: CharacterActor,
    insideLocker: LockerEntity | null = null,
  ): void {
    // Authentic Dead by Daylight Locker Peeking Perspective!
    if (insideLocker && focusActor.id === localActor.id) {
      const outYaw = Math.atan2(insideLocker.frontNormal.x, insideLocker.frontNormal.z);
      const isClosedInside = !focusActor.lockerTransition && focusActor.lockerAction === 'none';

      if (isClosedInside) {
        // Eye-level vantage peering straight out through the red iron locker's louvered vent slats!
        // Clamp player look cleanly within +/- 68 deg of frontNormal so camera NEVER clips into the wall behind!
        const centerLookYaw = outYaw + Math.PI;
        const relYaw = wrapAngle(localActor.yaw - centerLookYaw);
        const clampedRelYaw = Math.max(-1.18, Math.min(1.18, relYaw));
        localActor.yaw = centerLookYaw + clampedRelYaw;
        const clampedPitch = Math.max(-0.42, Math.min(0.36, localActor.pitch));
        localActor.pitch = clampedPitch;

        const breathY = Math.sin(animClock * 1.9) * 0.011;
        camera.position.set(
          insideLocker.position.x + insideLocker.frontNormal.x * 0.54,
          1.62 + breathY,
          insideLocker.position.z + insideLocker.frontNormal.z * 0.54,
        );
        camera.rotation.order = 'YXZ';
        camera.rotation.y = localActor.yaw;
        camera.rotation.x = clampedPitch;
        camera.rotation.z = Math.sin(animClock * 0.95) * 0.008;
        return;
      }

      // Entering / Exiting / Grabbed transition: cinematic front-angle framing watching the double doors swing!
      const sideX = -insideLocker.frontNormal.z;
      const sideZ = insideLocker.frontNormal.x;
      const camX = insideLocker.position.x + insideLocker.frontNormal.x * 2.15 + sideX * 0.65;
      const camZ = insideLocker.position.z + insideLocker.frontNormal.z * 2.15 + sideZ * 0.65;
      this.camPivot.set(
        insideLocker.position.x + insideLocker.frontNormal.x * 0.45,
        1.35,
        insideLocker.position.z + insideLocker.frontNormal.z * 0.45,
      );
      this.camDesired.set(camX, 1.56, camZ);
      const hitT = collision.raycastCamera(this.camPivot, this.camDesired, 0.22);
      this.camDiff.subVectors(this.camDesired, this.camPivot).multiplyScalar(hitT);
      camera.position.copy(this.camPivot).add(this.camDiff);
      camera.lookAt(this.camPivot);
      return;
    }

    const isHooked = focusActor.health === 'hooked';
    const isAscending = isHooked && focusActor.sacrificeTimer > 0;
    const desiredHeight =
      focusActor.health === 'dying'
        ? 0.72
        : isHooked
          ? 2.22
          : focusActor.stance === 'crouch'
            ? GAME_CONFIG.SURVIVOR_CAM_CROUCH_HEIGHT
            : GAME_CONFIG.SURVIVOR_CAM_HEIGHT;
    this.smoothCamHeight += (desiredHeight - this.smoothCamHeight) * (1 - Math.exp(-10 * dt));

    // Dynamic TPS zoom: exhilarated pull-back on Sprint Boost / Hit Boost, over-the-shoulder tighten on Flashlight aim,
    // and dramatic wide horror framing when Hooked / Stage 2 Entity Claws / Stage 3 Ascension!
    let targetDist: number = GAME_CONFIG.SURVIVOR_CAM_DISTANCE;
    if (isAscending) {
      targetDist = 5.35;
    } else if (isHooked) {
      targetDist = focusActor.hookStages >= 2 ? 4.25 : 3.85;
    } else if (focusActor.flashlightActive) {
      targetDist -= 0.32;
    } else if (focusActor.sprintBoostTimer > 0 || focusActor.hitSpeedBoostTimer > 0) {
      targetDist += 0.34;
    } else if (focusActor.carriedByKiller) {
      targetDist += 0.28;
    }
    this.smoothCamDist += (targetDist - this.smoothCamDist) * (1 - Math.exp(-6.5 * dt));

    // Organic landing knee-squash dip, hit flinch jolt, Hook Entity stab tremor, and subtle footstep micro-bob!
    const moveBlend = isHooked ? 0 : Math.max(0, Math.min(1, focusActor.kinematics.speed / 3.8));
    const microBobY =
      moveBlend * Math.abs(Math.sin(focusActor.kinematics.stridePhase)) * 0.024 +
      (1 - moveBlend) * Math.sin(animClock * (isHooked ? 2.4 : 1.8)) * (isHooked ? 0.016 : 0.004);
    const landingDip = -focusActor.landingSquashImpulse * 0.14;
    const shakeStrength = Math.max(
      focusActor.hitFlinchImpulse * 0.06,
      focusActor.entityStabImpulse * 0.12,
      isAscending && focusActor.sacrificeTimer < 1.3 ? 0.075 : 0,
    );
    const flinchJolt = shakeStrength > 0.001 ? Math.sin(animClock * 42) * shakeStrength : 0;

    // During Stage 3 Ascension, smoothly pan camera upward watching The Entity drag the Survivor into the sky!
    const yaw = isAscending ? localActor.yaw + focusActor.sacrificeTimer * 0.28 : localActor.yaw;
    const pitch = isAscending ? Math.min(0.42, -0.18 + focusActor.sacrificeTimer * 0.16) : localActor.pitch;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const shoulderScale = isHooked ? 0.12 : 1.0;
    const shoulderX = cosY * GAME_CONFIG.SURVIVOR_CAM_SHOULDER_OFFSET * shoulderScale;
    const shoulderZ = -sinY * GAME_CONFIG.SURVIVOR_CAM_SHOULDER_OFFSET * shoulderScale;

    this.camPivot.set(
      focusActor.position.x + shoulderX * 0.45 + cosY * flinchJolt,
      focusActor.position.y + this.smoothCamHeight + landingDip + microBobY,
      focusActor.position.z + shoulderZ * 0.45 - sinY * flinchJolt,
    );

    const dist = this.smoothCamDist;
    this.camDesired.set(
      this.camPivot.x + sinY * cosP * dist + shoulderX * 0.45,
      Math.max(0.35, this.camPivot.y - sinP * dist),
      this.camPivot.z + cosY * cosP * dist + shoulderZ * 0.45,
    );

    const hitT = collision.raycastCamera(this.camPivot, this.camDesired, 0.25);
    this.camDiff.subVectors(this.camDesired, this.camPivot).multiplyScalar(hitT);
    camera.position.copy(this.camPivot).add(this.camDiff);
    camera.position.y = Math.max(0.35, camera.position.y);

    this.lookTarget.set(
      this.camPivot.x - sinY * 2.0,
      isHooked ? this.camPivot.y + (isAscending ? 0.45 : 0.12) + sinP * 1.1 : this.camPivot.y + sinP * 1.4,
      this.camPivot.z - cosY * 2.0,
    );
    camera.lookAt(this.lookTarget);
  }

  /**
   * Projects a Survivor's 3D chest position into normalized screen coordinates (0..1)
   * for the Dead by Daylight Visual Terror Radius glowing beating heart overlay!
   */
  projectSurvivorChest(
    camera: THREE.PerspectiveCamera,
    focusActor: CharacterActor,
  ): { x: number; y: number; visible: boolean } {
    if (!focusActor.isPlayableOnMap()) {
      return { x: 0.5, y: 0.52, visible: false };
    }
    camera.updateMatrixWorld();
    focusActor.getChestWorldPosition(this.chestProjVec);
    this.chestProjVec.project(camera);

    const inFront = this.chestProjVec.z >= -1 && this.chestProjVec.z <= 1;
    if (!inFront) {
      return { x: 0.5, y: 0.52, visible: false };
    }

    const sx = Math.max(0.08, Math.min(0.92, this.chestProjVec.x * 0.5 + 0.5));
    const sy = Math.max(0.1, Math.min(0.9, -this.chestProjVec.y * 0.5 + 0.5));
    return { x: sx, y: sy, visible: true };
  }
}
