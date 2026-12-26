import type { KillerId } from '../core/GameConfig';
import type { SurvivorItemId } from '../items/ItemsData';
import type { DBDAnimState } from './CharacterAnimationController';
import type { ArticulatedCharacterRig } from './ProceduralModels';

export interface KinematicContext {
  /** Actual horizontal ground speed (m/s) — eliminates foot sliding! */
  speed: number;
  /** Signed turning rate (rad/s) for authentic turn banking & torso lag */
  turnRate: number;
  /** Forward acceleration (-1..1 normalized) for sprint lean & braking */
  accelLean: number;
  /** Relative camera look yaw offset from character facing (-PI..PI) for over-the-shoulder head tracking! */
  lookYawOffset: number;
  /** Relative camera look pitch (-0.8..0.8) for neck/head vertical tracking */
  lookPitch: number;
  /** Exact 0..1 progress of active Vault / Action lock / Lunge / Power charge */
  actionProgress: number;
  /** Survivor equipped item & active usage states */
  equippedItem: SurvivorItemId;
  flashlightActive: boolean;
  mapChanneling: boolean;
  keyChanneling: boolean;
  /** Hook stage (1, 2, or 3 ascending) — drives Stage 1 hang, 4% pull-up, Stage 2 claw struggle & Stage 3 impale */
  hookStages: number;
  /** 0..1 while Survivor is holding [E] in Stage 1 attempting 4% Kobe self-unhook */
  hookAttemptProgress: number;
  /** 0..1 during the 4.2s Stage 3 Entity Ascension cinematic */
  sacrificeAscendProgress: number;
  /** Active hit/landing/stun impulse values (0..1 decaying) */
  hitFlinch: number;
  landingSquash: number;
  /** Killer identity & power phase for signature locomotion/power poses */
  killerId?: KillerId;
  isKiller: boolean;
  isCloaked: boolean;
  hatchetWindup: number;
  chainsawCharge: number;
  chainsawSprinting: boolean;
  /** Persistent stride phase accumulator (mutated in-place per character) */
  stridePhase: number;
}

export function createDefaultKinematicContext(isKiller = false, killerId?: KillerId): KinematicContext {
  return {
    speed: 0,
    turnRate: 0,
    accelLean: 0,
    lookYawOffset: 0,
    lookPitch: 0,
    actionProgress: 0,
    equippedItem: 'none',
    flashlightActive: false,
    mapChanneling: false,
    keyChanneling: false,
    hookStages: 0,
    hookAttemptProgress: 0,
    sacrificeAscendProgress: 0,
    hitFlinch: 0,
    landingSquash: 0,
    killerId,
    isKiller,
    isCloaked: false,
    hatchetWindup: 0,
    chainsawCharge: 0,
    chainsawSprinting: false,
    stridePhase: Math.random() * Math.PI * 2,
  };
}

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * 18-Joint Biomechanical Procedural Human Animator for Dead by Daylight Web 3D.
 * Drives Pelvis, Lumbar Spine, Thoracic Chest, Cervical Neck, Head, Shoulders/Arms,
 * Elbows, Wrists/Hands, Thighs, Knees, and Heel-Strike/Toe-Off Ankles with:
 * - Velocity-locked stride phase (zero foot-sliding across Walk / Sprint / Hit Boost / Carry)
 * - Turn-rate banking roll + acceleration/braking torso lean
 * - Real-time over-the-shoulder Head + Chest Look-At tracking
 * - Authentic DBD Action Choreography across all 26 states + 4 Killer signature postures
 * - Upper-body additive overlays for Flashlight aiming, Map reading, Hit Flinch & Vault Landing!
 */
export function updateBiomechanicalRig(
  rig: ArticulatedCharacterRig,
  state: DBDAnimState,
  time: number,
  dt: number,
  ctx: KinematicContext,
): void {
  // Update visible 3D handheld Survivor item prop in right hand (stowed while hooked, carried, or crawling!)
  if (rig.handItems) {
    const stowItem = state === 'hooked' || state === 'carried' || state === 'crawl';
    for (const [id, mesh] of Object.entries(rig.handItems)) {
      mesh.visible = !ctx.isKiller && !stowItem && ctx.equippedItem === id;
    }
  }

  // Advance velocity-locked stride phase so feet plant naturally without sliding!
  const isLocomotion =
    state === 'walk' ||
    state === 'run' ||
    state === 'crouch_walk' ||
    state === 'injured_walk' ||
    state === 'injured_run' ||
    state === 'carry' ||
    state === 'crawl' ||
    state === 'power_sprint';

  if (isLocomotion) {
    // Preview fallback speed if in Model Studio (speed === 0)
    const fallbackSpeed =
      state === 'run' || state === 'injured_run'
        ? 4.0
        : state === 'power_sprint'
          ? 9.2
          : state === 'crouch_walk'
            ? 1.15
            : state === 'crawl'
              ? 0.8
              : state === 'carry'
                ? 3.6
                : ctx.isKiller
                  ? 4.5
                  : 2.3;
    const effSpeed = ctx.speed > 0.08 ? ctx.speed : fallbackSpeed;
    const strideRadPerMeter =
      state === 'crawl'
        ? 5.2
        : state === 'crouch_walk'
          ? 4.6
          : state === 'run' || state === 'injured_run'
            ? 2.75
            : state === 'power_sprint'
              ? 1.75
              : ctx.isKiller
                ? 1.85
                : 2.9;
    ctx.stridePhase += effSpeed * strideRadPerMeter * dt;
  }

  const c = ctx.stridePhase;
  const s = Math.sin(c);
  const cs = Math.cos(c);

  // Target joint pose channels (18 articulated joints!)
  let rate = 14;
  let hipX = 0;
  let hipY = rig.baseHipY;
  let hipZ = 0;
  let hipPitch = 0;
  let hipYaw = 0;
  let hipRoll = 0;

  let spinePitch = 0;
  let spineYaw = 0;
  let spineRoll = 0;

  let chestPitch = 0;
  let chestYaw = 0;
  let chestRoll = 0;

  let neckPitch = 0;
  let neckYaw = 0;
  let headPitch = 0;
  let headYaw = 0;
  let headRoll = 0;

  let lThighX = 0;
  let lThighZ = 0;
  let rThighX = 0;
  let rThighZ = 0;
  let lShinX = 0.06;
  let rShinX = 0.06;
  let lFootX = 0;
  let rFootX = 0;

  let lArmX = 0.04;
  let lArmY = 0;
  let lArmZ = -0.1;
  let rArmX = 0.04;
  let rArmY = 0;
  let rArmZ = 0.1;
  let lForearmX = -0.22;
  let rForearmX = -0.22;
  let lHandX = 0;
  let lHandZ = 0;
  let rHandX = 0;
  let rHandZ = 0;

  let allowLookAt = false;
  let allowBanking = false;
  const kId = ctx.killerId ?? 'trapper';

  // Helper: authentic human knee + ankle stride kinematics
  const applyHumanGait = (
    phase: number,
    thighAmp: number,
    kneeSwing: number,
    kneeStance: number,
    anklePush: number,
    hipDrop: number,
  ): void => {
    const sinP = Math.sin(phase);
    const cosP = Math.cos(phase);
    // Asymmetric swing vs stance: faster knee tuck on recovery, slight cushion on heel-strike!
    const liftL = Math.max(0, cosP);
    const liftR = Math.max(0, -cosP);
    const strikeL = Math.max(0, Math.sin(phase - 0.55));
    const strikeR = Math.max(0, -Math.sin(phase - 0.55));

    hipY = rig.baseHipY - hipDrop + Math.abs(cosP) * (hipDrop * 1.45);
    hipX = sinP * 0.022;
    hipRoll = sinP * 0.055;
    hipYaw = sinP * 0.09;

    lThighX = -sinP * thighAmp;
    rThighX = sinP * thighAmp;
    lShinX = kneeStance + liftL * kneeSwing + strikeL * 0.16;
    rShinX = kneeStance + liftR * kneeSwing + strikeR * 0.16;

    // Ankle dorsiflexion on heel-strike (+), plantarflexion push-off on toe-off (-)
    lFootX = clamp(Math.sin(phase + 0.6) * anklePush - liftL * 0.18, -0.55, 0.45);
    rFootX = clamp(-Math.sin(phase + 0.6) * anklePush - liftR * 0.18, -0.55, 0.45);
  };

  switch (state) {
    case 'idle': {
      allowLookAt = true;
      const b = Math.sin(time * 2.05);
      const b2 = Math.sin(time * 0.72);
      const weightShift = Math.sin(time * 0.55);

      if (ctx.isKiller) {
        // Signature Killer Idle Postures!
        if (kId === 'wraith') {
          hipY = rig.baseHipY - 0.04 + b * 0.015;
          spinePitch = 0.16 + b * 0.02;
          chestPitch = 0.12 + b * 0.025;
          headPitch = -0.18;
          headRoll = Math.sin(time * 1.1) * 0.14;
          lArmX = -0.25 + b * 0.04;
          lForearmX = -0.52;
          rArmX = 0.1 + b * 0.03;
          rForearmX = -0.36;
        } else if (kId === 'hillbilly') {
          hipY = rig.baseHipY - 0.05 + b * 0.018;
          hipRoll = -0.07;
          spinePitch = 0.22 + b * 0.025;
          chestRoll = 0.12;
          headRoll = -0.22 + Math.sin(time * 1.5) * 0.06;
          lArmX = -0.22;
          lArmZ = -0.18;
          lForearmX = -0.68;
          rArmX = 0.15;
          rForearmX = -0.45;
        } else if (kId === 'huntress') {
          hipY = rig.baseHipY + b * 0.014;
          spinePitch = 0.05 + b * 0.018;
          chestPitch = 0.03 + b * 0.02;
          headRoll = Math.sin(time * 0.9) * 0.09; // Eerie humming head sway!
          headYaw = b2 * 0.16;
          lArmX = -0.08 + b * 0.03;
          lForearmX = -0.34;
          rArmX = 0.08 - b * 0.03;
          rForearmX = -0.42;
        } else if (kId === 'nurse') {
          // Haunting levitating hospital matron hover — feet never touch the floor!
          const floatBob = Math.sin(time * 2.2) * 0.085;
          hipY = rig.baseHipY + 0.08 + floatBob;
          spinePitch = 0.12 + b * 0.03;
          chestPitch = 0.08 + b * 0.025;
          headPitch = 0.18 + Math.sin(time * 1.4) * 0.05;
          headRoll = Math.sin(time * 1.15) * 0.14;
          lArmX = -0.32 + b * 0.06;
          lArmZ = -0.14;
          lForearmX = -0.62;
          rArmX = 0.14 + b * 0.04;
          rArmZ = 0.16;
          rForearmX = -0.34;
        } else {
          // The Trapper: heavy imposing breathing
          hipY = rig.baseHipY + b * 0.016;
          spinePitch = 0.05 + b * 0.02;
          chestPitch = 0.04 + b * 0.028;
          headYaw = b2 * 0.14;
          lArmX = 0.06 + b * 0.03;
          lArmZ = -0.15;
          lForearmX = -0.28;
          rArmX = 0.12 - b * 0.02;
          rArmZ = 0.16;
          rForearmX = -0.34;
        }
        lThighX = -0.06;
        rThighX = 0.08;
        lShinX = 0.1;
        rShinX = 0.08;
      } else {
        // Nervous Survivor Idle: subtle weight shift, chest breathing, alert scanning
        hipY = rig.baseHipY - 0.01 + b * 0.012;
        hipX = weightShift * 0.022;
        hipRoll = -weightShift * 0.035;
        spinePitch = 0.04 + b * 0.012;
        chestPitch = 0.03 + b * 0.02;
        chestRoll = weightShift * 0.03;
        headYaw = b2 * 0.22;
        headPitch = -0.02 + Math.sin(time * 1.1) * 0.03;
        lThighX = -0.04 + weightShift * 0.03;
        rThighX = 0.06 - weightShift * 0.03;
        lShinX = 0.1;
        rShinX = 0.08;
        lArmX = 0.05 + b * 0.025;
        rArmX = 0.05 - b * 0.025;
        lArmZ = -0.09;
        rArmZ = 0.09;
        lForearmX = -0.26;
        rForearmX = -0.28;
      }
      break;
    }

    case 'walk': {
      allowLookAt = true;
      allowBanking = true;
      if (ctx.isKiller) {
        if (kId === 'hillbilly') {
          // Asymmetric heavy limping farm brute gait!
          const limpDip = Math.pow(Math.max(0, s), 1.3) * 0.08;
          applyHumanGait(c, 0.56, 0.72, 0.12, 0.28, 0.05 + limpDip * 0.4);
          hipRoll = -0.08 + s * 0.09;
          spinePitch = 0.2;
          chestRoll = 0.11;
          chestYaw = -s * 0.16;
          headRoll = -0.2;
          lArmX = -0.26 - s * 0.18;
          lArmZ = -0.18;
          lForearmX = -0.78;
          rArmX = 0.14 + s * 0.36;
          rArmZ = 0.16;
          rForearmX = -0.45;
        } else if (kId === 'nurse') {
          // Eerie gliding float — tilts forward hauntingly with trailing legs!
          const floatBob = Math.sin(time * 3.1) * 0.095;
          hipY = rig.baseHipY + 0.12 + floatBob;
          spinePitch = 0.24;
          chestPitch = 0.12;
          headPitch = -0.12;
          headRoll = Math.sin(time * 1.8) * 0.12;
          lThighX = 0.32 + Math.sin(time * 2.6) * 0.08;
          rThighX = 0.24 - Math.sin(time * 2.6) * 0.08;
          lShinX = 0.45;
          rShinX = 0.38;
          lArmX = -0.44 + Math.sin(time * 2.4) * 0.08;
          lArmZ = -0.16;
          lForearmX = -0.72;
          rArmX = 0.22;
          rArmZ = 0.18;
          rForearmX = -0.38;
        } else if (kId === 'wraith') {
          // Fast eerie gliding predator stride (even smoother when Cloaked!)
          applyHumanGait(c, ctx.isCloaked ? 0.72 : 0.62, 0.85, 0.1, 0.34, 0.045);
          spinePitch = ctx.isCloaked ? 0.26 : 0.18;
          chestPitch = 0.14;
          chestYaw = -s * 0.2;
          headPitch = -0.22;
          headRoll = Math.sin(c * 0.5) * 0.12;
          lArmX = -0.32 - s * 0.24;
          lForearmX = -0.62;
          rArmX = 0.06 + s * 0.44;
          rForearmX = -0.38;
        } else {
          // Trapper / Huntress powerful stalking march
          applyHumanGait(c, 0.62, 0.78, 0.1, 0.3, 0.04);
          spinePitch = 0.1;
          chestPitch = 0.06;
          spineYaw = -s * 0.08;
          chestYaw = -s * 0.14;
          headPitch = -0.08;
          lArmX = s * 0.46;
          rArmX = -s * 0.34 + 0.12;
          lArmZ = -0.14;
          rArmZ = 0.16;
          lForearmX = -0.32 - Math.max(0, s) * 0.25;
          rForearmX = -0.42;
        }
      } else {
        // Natural Survivor Walk
        applyHumanGait(c, 0.52, 0.68, 0.08, 0.28, 0.025);
        spinePitch = 0.06;
        chestPitch = 0.04;
        spineYaw = -s * 0.07;
        chestYaw = -s * 0.12;
        lArmX = s * 0.44;
        rArmX = -s * 0.44;
        lForearmX = -0.28 - Math.max(0, s) * 0.26;
        rForearmX = -0.28 - Math.max(0, -s) * 0.26;
      }
      break;
    }

    case 'run': {
      allowLookAt = true;
      allowBanking = true;
      const speedBoostRatio = clamp((ctx.speed - 4.0) / 2.0, 0, 1);
      applyHumanGait(c, 0.88 + speedBoostRatio * 0.12, 1.24, 0.14, 0.42, 0.065);
      hipPitch = 0.08 + speedBoostRatio * 0.06;
      spinePitch = 0.16 + speedBoostRatio * 0.08;
      chestPitch = 0.14 + speedBoostRatio * 0.06;
      spineYaw = -s * 0.12;
      chestYaw = -s * 0.2;
      headPitch = -0.22 - speedBoostRatio * 0.06;
      lArmX = s * 0.88;
      rArmX = -s * 0.88;
      lArmZ = -0.14;
      rArmZ = 0.14;
      lForearmX = -1.08 - Math.max(0, s) * 0.24;
      rForearmX = -1.08 - Math.max(0, -s) * 0.24;
      break;
    }

    case 'crouch_idle': {
      allowLookAt = true;
      const b = Math.sin(time * 2.5);
      hipY = rig.baseHipY * 0.6 + b * 0.01;
      hipPitch = 0.12;
      spinePitch = 0.26;
      chestPitch = 0.16 + b * 0.02;
      headPitch = -0.34;
      headYaw = Math.sin(time * 0.9) * 0.22;
      lThighX = -1.06;
      rThighX = -0.84;
      lThighZ = -0.12;
      rThighZ = 0.12;
      lShinX = 1.62;
      rShinX = 1.38;
      lFootX = -0.42;
      rFootX = -0.36;
      lArmX = -0.38;
      rArmX = -0.36;
      lForearmX = -0.72;
      rForearmX = -0.7;
      break;
    }

    case 'crouch_walk': {
      allowLookAt = true;
      allowBanking = true;
      hipY = rig.baseHipY * 0.62 + Math.abs(cs) * 0.032;
      hipRoll = s * 0.07;
      hipYaw = s * 0.12;
      spinePitch = 0.28;
      chestPitch = 0.18;
      chestYaw = -s * 0.16;
      headPitch = -0.36;
      lThighX = -0.92 - s * 0.44;
      rThighX = -0.92 + s * 0.44;
      lThighZ = -0.1;
      rThighZ = 0.1;
      lShinX = 1.42 + Math.max(0, cs) * 0.42;
      rShinX = 1.42 + Math.max(0, -cs) * 0.42;
      lFootX = -0.35 + s * 0.18;
      rFootX = -0.35 - s * 0.18;
      lArmX = -0.36 + s * 0.32;
      rArmX = -0.36 - s * 0.32;
      lForearmX = -0.78;
      rForearmX = -0.78;
      break;
    }

    case 'injured_idle':
    case 'injured_walk':
    case 'injured_run': {
      allowLookAt = true;
      allowBanking = state !== 'injured_idle';
      const moving = state !== 'injured_idle';
      const isRun = state === 'injured_run';
      const breath = Math.sin(time * (isRun ? 6.4 : 3.8));
      // Sharp asymmetric limp drop whenever body weight lands on the injured right leg!
      const limpDip = moving ? Math.pow(Math.max(0, -s), 1.4) * (isRun ? 0.13 : 0.095) : 0;
      hipY = rig.baseHipY - 0.09 - limpDip + breath * 0.014;
      hipX = moving ? s * 0.035 : 0.02;
      hipRoll = 0.14 + (moving ? -s * 0.11 : breath * 0.02);
      hipYaw = moving ? s * 0.1 : 0.05;
      spinePitch = (isRun ? 0.24 : 0.18) + breath * 0.025;
      chestPitch = (isRun ? 0.18 : 0.14) + breath * 0.03;
      chestRoll = -0.09;
      chestYaw = moving ? -s * 0.16 - 0.08 : -0.08;
      headPitch = -0.18 - breath * 0.04;
      headRoll = 0.08;
      // Right hand clutched tightly over bleeding ribs/stomach
      rArmX = -0.68 + breath * 0.04;
      rArmZ = -0.38;
      rForearmX = -1.42;
      rHandZ = -0.25;
      // Left arm swings to counterbalance limping stride
      lArmX = moving ? s * (isRun ? 0.84 : 0.48) - 0.12 : -0.14;
      lArmZ = -0.16;
      lForearmX = isRun ? -0.96 : -0.54;
      // Asymmetric legs (left healthy stride vs shorter stiffer right drag)
      lThighX = moving ? -s * (isRun ? 0.88 : 0.56) : -0.12;
      rThighX = moving ? s * (isRun ? 0.56 : 0.34) + 0.08 : 0.15;
      lShinX = moving ? 0.14 + Math.max(0, cs) * (isRun ? 1.15 : 0.76) : 0.24;
      rShinX = moving ? 0.36 + Math.max(0, -cs) * (isRun ? 0.58 : 0.42) : 0.2;
      lFootX = moving ? Math.sin(c + 0.5) * 0.34 : 0.05;
      rFootX = moving ? -0.18 - Math.max(0, -cs) * 0.22 : -0.12;
      break;
    }

    case 'crawl': {
      const pullL = Math.max(0, cs);
      const pullR = Math.max(0, -cs);
      const crawling = ctx.speed > 0.05;
      const moveScale = crawling ? 1 : 0.22;
      hipY = 0.2 + Math.abs(s) * 0.028 * moveScale;
      hipRoll = s * 0.18 * moveScale;
      hipYaw = s * 0.2 * moveScale;
      spinePitch = 0.82;
      chestPitch = 0.64;
      chestYaw = -s * 0.26 * moveScale;
      neckPitch = -0.52;
      headPitch = -0.54 + Math.sin(time * 3.1) * 0.06;
      headYaw = -s * 0.16 * moveScale;
      lArmX = -1.35 - pullL * 0.42 * moveScale + s * 0.25 * moveScale;
      rArmX = -1.35 - pullR * 0.42 * moveScale - s * 0.25 * moveScale;
      lArmZ = -0.28;
      rArmZ = 0.28;
      lForearmX = -0.34 - pullR * 0.54 * moveScale;
      rForearmX = -0.34 - pullL * 0.54 * moveScale;
      lThighX = 0.22 - s * 0.34 * moveScale;
      rThighX = 0.22 + s * 0.34 * moveScale;
      lShinX = 0.48 + pullR * 0.52 * moveScale;
      rShinX = 0.48 + pullL * 0.52 * moveScale;
      lFootX = -0.45;
      rFootX = -0.45;
      break;
    }

    case 'repair': {
      // Kneeling Generator Mechanic: alternating wrench/wire work + paranoid Killer shoulder checks!
      const w = time * 7.2;
      const twist = Math.sin(w * 0.5);
      const scanWave = Math.sin(time * 0.88);
      const nervousScan = Math.abs(scanWave) > 0.72 ? Math.sign(scanWave) * 0.78 : scanWave * 0.22;
      hipY = rig.baseHipY * 0.66 + Math.sin(w * 0.5) * 0.015;
      hipRoll = twist * 0.045;
      spinePitch = 0.24;
      chestPitch = 0.16 + Math.sin(w) * 0.04;
      chestYaw = twist * 0.16;
      neckYaw = nervousScan * 0.45;
      headYaw = nervousScan * 0.65;
      headPitch = -0.14;
      lThighX = -0.96;
      rThighX = -0.62;
      lThighZ = -0.14;
      rThighZ = 0.12;
      lShinX = 1.48;
      rShinX = 1.22;
      lFootX = -0.4;
      rFootX = -0.32;
      lArmX = -1.06 + Math.sin(w) * 0.24;
      rArmX = -0.98 + Math.cos(w * 1.18) * 0.26;
      lArmZ = -0.18 + Math.cos(w * 0.5) * 0.09;
      rArmZ = 0.18 - Math.sin(w * 0.5) * 0.09;
      lForearmX = -0.84 + Math.cos(w) * 0.36;
      rForearmX = -0.88 + Math.sin(w * 1.25) * 0.38;
      lHandX = Math.sin(w * 2) * 0.3;
      rHandX = Math.cos(w * 2) * 0.3;
      break;
    }

    case 'heal': {
      // Crouching Ally Medic: gentle circular bandaging & pressure wrapping!
      const h = time * 5.6;
      hipY = rig.baseHipY * 0.62 + Math.sin(h * 0.5) * 0.012;
      spinePitch = 0.32;
      chestPitch = 0.22;
      chestYaw = Math.sin(h * 0.5) * 0.14;
      headPitch = 0.08;
      headYaw = Math.sin(time * 0.75) * 0.35;
      lThighX = -1.05;
      rThighX = -0.78;
      lShinX = 1.56;
      rShinX = 1.32;
      lFootX = -0.45;
      rFootX = -0.38;
      // Circular gauze wrapping motion
      lArmX = -0.92 + Math.sin(h) * 0.16;
      rArmX = -0.92 + Math.cos(h) * 0.16;
      lArmZ = 0.06 + Math.cos(h) * 0.14;
      rArmZ = -0.06 - Math.sin(h) * 0.14;
      lForearmX = -0.94 + Math.sin(h) * 0.22;
      rForearmX = -0.94 + Math.cos(h) * 0.22;
      break;
    }

    case 'self_heal': {
      // Standing/slightly crouched Self-Bandaging over injured torso with Med-Kit!
      const h = time * 6.2;
      hipY = rig.baseHipY * 0.86 + Math.sin(h * 0.5) * 0.012;
      spinePitch = 0.16;
      chestPitch = 0.14;
      headPitch = 0.24;
      headYaw = Math.sin(time * 1.1) * 0.38; // Nervous check while bandaging self!
      lThighX = -0.38;
      rThighX = -0.24;
      lShinX = 0.64;
      rShinX = 0.44;
      lArmX = -0.72 + Math.sin(h) * 0.14;
      lArmZ = 0.28 + Math.cos(h) * 0.1;
      lForearmX = -1.35 + Math.cos(h) * 0.18;
      rArmX = -0.74 - Math.sin(h) * 0.14;
      rArmZ = -0.32 - Math.cos(h) * 0.1;
      rForearmX = -1.32 - Math.sin(h) * 0.18;
      break;
    }

    case 'gate_switch': {
      // Standing upright pulling & holding the heavy Exit Gate wall lever!
      const p = time * 4.5;
      const pullStrain = Math.sin(p) * 0.05;
      hipY = rig.baseHipY - 0.03;
      spinePitch = 0.06 + pullStrain;
      chestPitch = 0.04;
      chestYaw = -0.22; // Body turned slightly sideways to keep eyes peeled behind!
      neckYaw = 0.35 + Math.sin(time * 1.2) * 0.32;
      headYaw = 0.35 + Math.sin(time * 1.2) * 0.38;
      lThighX = -0.14;
      rThighX = 0.16;
      lShinX = 0.22;
      rShinX = 0.12;
      // Right hand gripping high lever & pulling down
      rArmX = -1.62 + pullStrain * 2.2;
      rArmZ = 0.08;
      rForearmX = -0.48 + pullStrain * 1.8;
      // Left hand braced on switch box
      lArmX = -0.88;
      lArmZ = -0.12;
      lForearmX = -0.72;
      break;
    }

    case 'search_chest': {
      // Kneeling rummaging deep inside open Supply Chest
      const r = time * 7.6;
      hipY = rig.baseHipY * 0.56;
      spinePitch = 0.42;
      chestPitch = 0.28 + Math.sin(r * 0.5) * 0.04;
      headPitch = 0.16;
      headYaw = Math.sin(time * 1.0) * 0.45;
      lThighX = -1.16;
      rThighX = -1.04;
      lShinX = 1.72;
      rShinX = 1.6;
      lFootX = -0.45;
      rFootX = -0.45;
      lArmX = -1.12 + Math.sin(r) * 0.22;
      rArmX = -1.12 + Math.cos(r * 1.1) * 0.22;
      lArmZ = 0.08 + Math.sin(r * 0.7) * 0.14;
      rArmZ = -0.08 - Math.cos(r * 0.7) * 0.14;
      lForearmX = -0.62 + Math.cos(r) * 0.28;
      rForearmX = -0.62 + Math.sin(r) * 0.28;
      break;
    }

    case 'pallet_drop': {
      // Explosive one-shot shoulder/two-hand slam shoving a heavy wooden Pallet down!
      rate = 22;
      const p = ctx.actionProgress > 0.001 ? ctx.actionProgress : (time * 2.4) % 1;
      const push = Math.sin(p * Math.PI);
      const lean = p < 0.45 ? p / 0.45 : 1 - (p - 0.45) / 0.55;
      hipY = rig.baseHipY - 0.12 * push;
      hipZ = 0.14 * push;
      spinePitch = 0.34 * lean;
      chestPitch = 0.24 * push;
      chestYaw = -0.32 * push;
      lThighX = -0.48 * push;
      rThighX = 0.42 * push;
      lShinX = 0.62 * push;
      rShinX = 0.28 * push;
      lArmX = -1.45 * push;
      rArmX = -1.35 * push;
      lArmZ = -0.18;
      rArmZ = 0.18;
      lForearmX = -0.35 + 0.25 * push;
      rForearmX = -0.35 + 0.25 * push;
      break;
    }

    case 'vault': {
      // Synchronized 0..1 authentic DBD Parkour Vault (hand plant + sideways leg tuck + landing prep)!
      rate = 20;
      const p = ctx.actionProgress > 0.001 ? ctx.actionProgress : (time * 1.75) % 1;
      const arc = Math.sin(p * Math.PI);
      if (ctx.isKiller) {
        // Heavy methodical Killer step-over through window
        hipY = rig.baseHipY + arc * 0.22;
        hipRoll = Math.sin(p * Math.PI * 2) * 0.16;
        spinePitch = 0.24 * arc;
        chestPitch = 0.18 * arc;
        lThighX = -0.95 * Math.sin(clamp(p * 1.6, 0, 1) * Math.PI);
        rThighX = -0.95 * Math.sin(clamp((p - 0.35) * 1.6, 0, 1) * Math.PI);
        lShinX = 1.25 * arc;
        rShinX = 1.15 * arc;
        lArmX = -0.88 * arc;
        rArmX = -0.45 * arc;
        lForearmX = -0.5;
        rForearmX = -0.45;
      } else {
        // Athletic Survivor Speed Vault: left hand plants on sill, hips swing sideways over!
        const tuck = Math.pow(arc, 0.85);
        hipY = rig.baseHipY + arc * 0.38;
        hipRoll = -0.52 * tuck;
        hipYaw = 0.38 * tuck;
        spinePitch = 0.32 * tuck;
        chestPitch = 0.22 * tuck;
        chestRoll = 0.32 * tuck;
        headPitch = -0.22 * tuck;
        // Left hand reaches down & plants firmly on obstacle
        lArmX = -1.25 * tuck;
        lArmZ = -0.35 * tuck;
        lForearmX = -0.25;
        // Right arm flares for balance
        rArmX = -0.45 * tuck;
        rArmZ = 0.62 * tuck;
        rForearmX = -0.85;
        // Both knees tuck sharply sideways clearing the sill
        lThighX = -1.28 * tuck;
        rThighX = -1.04 * tuck;
        lThighZ = -0.28 * tuck;
        rThighZ = -0.18 * tuck;
        lShinX = 1.58 * tuck;
        rShinX = 1.42 * tuck;
        lFootX = -0.35 * tuck;
        rFootX = -0.35 * tuck;
      }
      break;
    }

    case 'attack': {
      // Multi-stage heavy Killer Lunge Windup -> Violent Diagonal Slash -> Blood Wipe Follow-through!
      rate = 24;
      const p = ctx.actionProgress > 0.001 ? ctx.actionProgress : (time * 1.45) % 1;
      const windup = p < 0.28 ? p / 0.28 : Math.max(0, 1 - (p - 0.28) / 0.24);
      const slash = p >= 0.24 && p <= 0.72 ? Math.sin(((p - 0.24) / 0.48) * Math.PI) : 0;
      const recover = p > 0.72 ? Math.sin(((p - 0.72) / 0.28) * Math.PI) : 0;

      hipY = rig.baseHipY - 0.06 * slash;
      hipYaw = -0.22 * windup + 0.34 * slash;
      spinePitch = 0.14 * slash;
      chestPitch = 0.18 * slash;
      chestYaw = -0.42 * windup + 0.68 * slash;
      headYaw = 0.25 * windup - 0.35 * slash;
      rArmX = -1.85 * windup + 0.85 * slash - 0.45 * recover;
      rArmZ = 0.58 * windup - 0.52 * slash + 0.2 * recover;
      rArmY = -0.35 * windup + 0.55 * slash;
      rForearmX = -0.85 * windup - 0.18 + 0.1 * slash - 0.65 * recover;
      rHandX = -0.3 * windup + 0.45 * slash;
      lArmX = 0.35 * slash - 0.25 * windup;
      lArmZ = -0.35 * slash;
      lForearmX = -0.55;
      lThighX = -0.28 * slash;
      rThighX = 0.32 * slash;
      lShinX = 0.36 * slash;
      break;
    }

    case 'kick': {
      // Heavy Killer Stomp / Kick for Damaging Generators & Breaking Pallets!
      rate = 20;
      const p = ctx.actionProgress > 0.001 ? ctx.actionProgress : (time * 1.15) % 1;
      // 2 heavy stomps within the break/kick duration (like real DBD!)
      const beat = (p * 2) % 1;
      const raise = beat < 0.42 ? Math.sin((beat / 0.42) * (Math.PI * 0.5)) : Math.max(0, 1 - (beat - 0.42) / 0.22);
      const stomp = beat >= 0.42 && beat < 0.75 ? Math.sin(((beat - 0.42) / 0.33) * Math.PI) : 0;

      hipY = rig.baseHipY - 0.05 * stomp + 0.03 * raise;
      hipRoll = -0.14 * raise + 0.06 * stomp;
      spinePitch = -0.14 * raise + 0.24 * stomp;
      chestPitch = -0.1 * raise + 0.18 * stomp;
      headPitch = 0.26;
      // Right leg lifts high then drives down violently!
      rThighX = -1.18 * raise - 0.45 * stomp;
      rShinX = 1.35 * raise + 0.12 * stomp;
      rFootX = -0.25 * raise + 0.38 * stomp;
      // Left leg braces firmly
      lThighX = 0.16 * raise;
      lShinX = 0.22 + 0.15 * stomp;
      // Arms balance the stomp
      lArmX = -0.45 * raise + 0.25 * stomp;
      lArmZ = -0.38 * raise;
      rArmX = 0.35 * raise - 0.2 * stomp;
      rArmZ = 0.32 * raise;
      lForearmX = -0.65;
      rForearmX = -0.55;
      break;
    }

    case 'pickup': {
      // Deep Killer bend-down scoop hoisting downed Survivor onto left shoulder!
      rate = 16;
      const p = ctx.actionProgress > 0.001 ? ctx.actionProgress : (time * 0.85) % 1;
      const bendDown = p < 0.45 ? Math.sin((p / 0.45) * (Math.PI * 0.5)) : Math.cos(((p - 0.45) / 0.55) * (Math.PI * 0.5));
      const hoist = p >= 0.45 ? (p - 0.45) / 0.55 : 0;

      hipY = rig.baseHipY - 0.38 * bendDown;
      spinePitch = 0.58 * bendDown;
      chestPitch = 0.48 * bendDown;
      headPitch = 0.22 * bendDown;
      lThighX = -0.82 * bendDown;
      rThighX = -0.66 * bendDown;
      lShinX = 1.25 * bendDown;
      rShinX = 1.05 * bendDown;
      lArmX = -1.25 * bendDown - 1.42 * hoist;
      lArmZ = 0.15 + 0.18 * hoist;
      lForearmX = -0.45 * bendDown - 1.2 * hoist;
      rArmX = -1.18 * bendDown + 0.12 * hoist;
      rForearmX = -0.55 * bendDown - 0.35 * hoist;
      break;
    }

    case 'hook_place': {
      // Killer lunges upward hoisting Survivor onto the iron Sacrificial Hook!
      rate = 18;
      const p = ctx.actionProgress > 0.001 ? ctx.actionProgress : (time * 1.1) % 1;
      const lift = Math.sin(p * Math.PI);
      hipY = rig.baseHipY + 0.06 * lift;
      spinePitch = -0.14 * lift;
      chestPitch = -0.12 * lift;
      headPitch = -0.24 * lift;
      lArmX = -2.25 * lift - 0.4 * (1 - lift);
      lArmZ = 0.14;
      lForearmX = -0.42;
      rArmX = -1.85 * lift;
      rForearmX = -0.52;
      lThighX = -0.2 * lift;
      rThighX = 0.22 * lift;
      break;
    }

    case 'power_charge': {
      // Signature Power Animation per Killer!
      if (kId === 'trapper') {
        // Kneeling low on one knee pressing Bear Trap jaws open!
        const work = Math.sin(time * 8.5);
        hipY = rig.baseHipY * 0.56;
        spinePitch = 0.45;
        chestPitch = 0.32;
        headPitch = 0.24;
        lThighX = -1.15;
        rThighX = -0.78;
        lShinX = 1.65;
        rShinX = 1.32;
        lArmX = -1.22 + work * 0.12;
        rArmX = -1.22 - work * 0.12;
        lArmZ = 0.14;
        rArmZ = -0.14;
        lForearmX = -0.68;
        rForearmX = -0.68;
      } else if (kId === 'wraith') {
        // Holding Wailing Bell high in front of chest & striking it rhythmically!
        const strike = Math.sin(time * 12.5);
        hipY = rig.baseHipY - 0.03;
        spinePitch = 0.14;
        chestPitch = 0.1;
        headPitch = -0.1;
        lArmX = -1.15;
        lArmZ = 0.32;
        lForearmX = -0.95;
        rArmX = -0.95 + strike * 0.36;
        rArmZ = -0.28 + strike * 0.24;
        rForearmX = -1.05 + strike * 0.32;
      } else if (kId === 'huntress') {
        // Athletic Hatchet Windup: left arm cocked high & back, chest twisted to aim!
        const w = ctx.hatchetWindup > 0.05 ? ctx.hatchetWindup : 0.75 + Math.sin(time * 4) * 0.2;
        hipY = rig.baseHipY - 0.04;
        chestYaw = -0.45 * w;
        spinePitch = -0.06 * w;
        headYaw = 0.42 * w;
        lArmX = -2.35 * w - 0.2;
        lArmZ = -0.35 * w;
        lForearmX = -0.95 * w;
        rArmX = 0.18;
        rForearmX = -0.45;
        lThighX = -0.18;
        rThighX = 0.2;
      } else {
        // Hillbilly revving Chainsaw violently at waist level!
        const vib = Math.sin(time * 38) * 0.06;
        hipY = rig.baseHipY - 0.08;
        spinePitch = 0.28;
        chestPitch = 0.22;
        chestRoll = 0.14 + vib;
        lArmX = -1.15 + vib;
        lArmZ = 0.18;
        lForearmX = -0.82;
        rArmX = -0.85 - vib;
        rArmZ = -0.25;
        rForearmX = -1.1;
      }
      break;
    }

    case 'power_sprint': {
      // Hillbilly Chainsaw Sprint / Wraith Uncloak Surge: hunched forward full-throttle charge!
      allowBanking = true;
      const vib = Math.sin(time * 44) * 0.05;
      applyHumanGait(c, 0.96, 1.28, 0.16, 0.44, 0.09);
      spinePitch = 0.32;
      chestPitch = 0.26;
      chestYaw = -s * 0.12;
      headPitch = -0.35;
      lArmX = -1.38 + vib;
      lArmZ = 0.22;
      lForearmX = -0.58;
      rArmX = -1.08 - vib;
      rArmZ = -0.22;
      rForearmX = -0.85;
      break;
    }

    case 'carry': {
      allowLookAt = true;
      allowBanking = true;
      const moving = ctx.speed > 0.15;
      if (moving) {
        applyHumanGait(c, 0.48, 0.56, 0.14, 0.24, 0.035);
      } else {
        hipY = rig.baseHipY - 0.03 + Math.sin(time * 2.4) * 0.012;
      }
      hipRoll = -0.1 + (moving ? s * 0.065 : 0);
      spinePitch = 0.08;
      chestPitch = 0.06;
      chestRoll = -0.05;
      chestYaw = 0.08 - (moving ? s * 0.09 : 0);
      headYaw = -0.08;
      lArmX = -1.45;
      lArmZ = 0.3;
      lForearmX = -1.28;
      rArmX = 0.14 + (moving ? -s * 0.32 : 0);
      rArmZ = 0.18;
      rForearmX = -0.38;
      break;
    }

    case 'carried': {
      const w = time * 9.8;
      const kick = Math.sin(w);
      hipY = 0.68 + Math.sin(w * 0.5) * 0.035;
      hipRoll = 0.44 + kick * 0.14;
      hipYaw = Math.cos(w * 0.5) * 0.2;
      spinePitch = 0.72;
      chestPitch = 0.58 + Math.sin(w * 0.5) * 0.08;
      chestYaw = -kick * 0.22;
      headPitch = -0.55;
      lArmX = -0.58 + kick * 0.38;
      rArmX = -0.58 - kick * 0.38;
      lArmZ = -0.24;
      rArmZ = 0.24;
      lForearmX = -0.78;
      rForearmX = -0.78;
      lThighX = -0.35 + kick * 0.5;
      rThighX = -0.35 - kick * 0.5;
      lShinX = 0.72 + Math.max(0, kick) * 0.55;
      rShinX = 0.72 + Math.max(0, -kick) * 0.55;
      lFootX = -0.3 + kick * 0.22;
      rFootX = -0.3 - kick * 0.22;
      break;
    }

    case 'stun': {
      const shake = Math.sin(time * 14) * 0.14;
      hipY = rig.baseHipY - 0.08;
      spinePitch = -0.16;
      chestPitch = -0.14;
      headPitch = -0.24;
      headYaw = shake * 2.4;
      headRoll = Math.cos(time * 11) * 0.16;
      lArmX = -1.32;
      rArmX = -1.32;
      lArmZ = 0.24;
      rArmZ = -0.24;
      lForearmX = -1.25;
      rForearmX = -1.25;
      lThighX = 0.12;
      rThighX = -0.16;
      lShinX = 0.24;
      rShinX = 0.32;
      break;
    }

    case 'hooked': {
      const isAscending = ctx.sacrificeAscendProgress > 0.001;
      const isStage2 = ctx.hookStages >= 2 && !isAscending;
      const pullAttempt = !isStage2 && !isAscending ? clamp(ctx.hookAttemptProgress, 0, 1) : 0;

      if (isAscending) {
        // Stage 3 Entity Ascension: violent impale arch (0..0.24) -> lifeless limp body hoisted into the sky!
        const p = ctx.sacrificeAscendProgress;
        if (p < 0.24) {
          const impale = Math.sin((p / 0.24) * Math.PI);
          hipY = rig.baseHipY + 0.88 + impale * 0.1;
          spinePitch = -0.34 * impale;
          chestPitch = -0.26 * impale;
          headPitch = -0.58 * impale;
          lArmX = -1.65 * impale;
          rArmX = -1.65 * impale;
          lArmZ = -0.78 * impale;
          rArmZ = 0.78 * impale;
          lForearmX = -0.25;
          rForearmX = -0.25;
          lThighX = 0.22 * impale;
          rThighX = -0.18 * impale;
          lShinX = 0.65;
          rShinX = 0.55;
        } else {
          const limpSway = Math.sin(time * 2.1) * 0.06;
          hipY = rig.baseHipY + 0.92;
          hipRoll = limpSway;
          spinePitch = 0.16;
          chestPitch = 0.2;
          headPitch = 0.58;
          headRoll = 0.22;
          lArmX = 0.14;
          rArmX = 0.16;
          lArmZ = -0.22;
          rArmZ = 0.22;
          lForearmX = -0.15;
          rForearmX = -0.15;
          lThighX = 0.12 + limpSway;
          rThighX = 0.08 - limpSway;
          lShinX = 0.34;
          rShinX = 0.28;
          lFootX = 0.35;
          rFootX = 0.35;
        }
        break;
      }

      const sway = Math.sin(time * (isStage2 ? 4.4 : 2.3)) * (isStage2 ? 0.12 : 0.065);
      const gasp = Math.sin(time * (isStage2 ? 7.2 : 3.9));
      // Aligns right shoulder directly onto the iron meat hook barb (y ≈ 2.26m)!
      hipY = rig.baseHipY + 0.88 + pullAttempt * 0.15;
      hipRoll = 0.09 + sway * 0.55;
      spinePitch = -0.08 + gasp * 0.05 - pullAttempt * 0.14;
      chestPitch = -0.05 + gasp * 0.06 - pullAttempt * 0.12;
      headPitch = isStage2 ? -0.42 + gasp * 0.14 : pullAttempt > 0.05 ? -0.35 : 0.16 + gasp * 0.12;
      headYaw = isStage2 ? Math.sin(time * 3.1) * 0.32 : Math.sin(time * 1.4) * 0.22;
      headRoll = 0.12 + sway * 0.4;

      if (isStage2) {
        // Stage 2 Struggle: both arms desperately shoving upward against descending Entity spider claws!
        lArmX = -2.42 + Math.sin(time * 9.5) * 0.28;
        rArmX = -2.38 - Math.sin(time * 9.5) * 0.28;
        lArmZ = -0.24;
        rArmZ = 0.24;
        lForearmX = -0.52 - Math.abs(Math.sin(time * 9.5)) * 0.25;
        rForearmX = -0.52 - Math.abs(Math.cos(time * 9.5)) * 0.25;
        lThighX = 0.24 + Math.sin(time * 6.5) * 0.32;
        rThighX = -0.14 - Math.sin(time * 6.5) * 0.32;
        lShinX = 0.68 + Math.max(0, Math.sin(time * 6.5)) * 0.52;
        rShinX = 0.58 + Math.max(0, -Math.sin(time * 6.5)) * 0.52;
      } else if (pullAttempt > 0.04) {
        // Stage 1 Attempting 4% Kobe Escape: BOTH hands grab the iron hook overhead and pull violently upward!
        const strain = Math.sin(time * 15) * 0.08 * pullAttempt;
        lArmX = -2.55 + strain;
        rArmX = -2.55 - strain;
        lArmZ = 0.18;
        rArmZ = -0.14;
        lForearmX = -0.85 - pullAttempt * 0.45;
        rForearmX = -0.85 - pullAttempt * 0.45;
        lThighX = -0.38 - pullAttempt * 0.45 + strain * 2;
        rThighX = -0.26 - pullAttempt * 0.38 - strain * 2;
        lShinX = 1.05 + pullAttempt * 0.42;
        rShinX = 0.92 + pullAttempt * 0.38;
      } else {
        // Stage 1 Impaled Hang: right shoulder pierced on hook, left hand clutching wound / reaching up, legs dangling in agony
        lArmX = -1.25 + gasp * 0.12;
        lArmZ = 0.28;
        lForearmX = -1.18;
        rArmX = -0.45 + gasp * 0.08;
        rArmZ = 0.24;
        rForearmX = -0.68;
        lThighX = 0.16 + sway * 1.4;
        rThighX = -0.06 - sway * 1.4;
        lShinX = 0.52 + Math.max(0, sway) * 0.42;
        rShinX = 0.44 + Math.max(0, -sway) * 0.42;
      }
      lFootX = 0.32;
      rFootX = 0.32;
      break;
    }
  }

  // =========================================================================
  // ADDITIVE LAYER 1: UPPER-BODY SURVIVOR ITEM POSES (Flashlight Aim / Map / Key)
  // =========================================================================
  if (!ctx.isKiller && state !== 'crawl' && state !== 'hooked' && state !== 'carried') {
    if (ctx.flashlightActive) {
      // Right arm raised forward aiming Flashlight beam cleanly at Killer's eyes!
      rArmX = -1.48;
      rArmZ = 0.06;
      rForearmX = -0.18;
      rHandX = 0.18;
      chestYaw += 0.16;
    } else if (ctx.mapChanneling) {
      // Holding open Map up with both hands while reading Auras!
      lArmX = -0.95;
      lArmZ = 0.22;
      lForearmX = -0.92;
      rArmX = -0.95;
      rArmZ = -0.22;
      rForearmX = -0.92;
      headPitch += 0.24;
    } else if (ctx.keyChanneling) {
      // Holding Skeleton Key forward channeling Aura
      rArmX = -1.18;
      rArmZ = -0.08;
      rForearmX = -0.52;
    } else if (
      ctx.equippedItem !== 'none' &&
      (state === 'idle' || state === 'walk' || state === 'run')
    ) {
      // Natural handheld carry posture so item never clips awkwardly into thigh
      rArmZ = Math.max(rArmZ, 0.16);
      rForearmX = Math.min(rForearmX, -0.42);
    }
  }

  // =========================================================================
  // ADDITIVE LAYER 2: TURN BANKING & ACCELERATION LEAN (360s & Tight Loops!)
  // =========================================================================
  if (allowBanking) {
    const bank = clamp(ctx.turnRate * 0.065, -0.26, 0.26);
    hipRoll += bank * 0.55;
    spineRoll += bank * 0.45;
    chestRoll += bank * 0.45;
    chestYaw += clamp(ctx.turnRate * 0.05, -0.25, 0.25);

    const lean = clamp(ctx.accelLean, -1, 1);
    spinePitch += lean * 0.1;
    chestPitch += lean * 0.08;
  }

  // =========================================================================
  // ADDITIVE LAYER 3: REAL-TIME OVER-THE-SHOULDER HEAD & NECK LOOK-AT!
  // =========================================================================
  if (allowLookAt) {
    const clampedYaw = clamp(ctx.lookYawOffset, -1.55, 1.55);
    const clampedPitch = clamp(ctx.lookPitch, -0.45, 0.45);
    chestYaw += clampedYaw * 0.22;
    neckYaw += clampedYaw * 0.34;
    headYaw += clampedYaw * 0.44;
    neckPitch += clampedPitch * 0.4;
    headPitch += clampedPitch * 0.55;
  }

  // =========================================================================
  // ADDITIVE LAYER 4: HIT FLINCH RECOIL & VAULT LANDING KNEE COMPRESSION
  // =========================================================================
  if (ctx.hitFlinch > 0.01) {
    const f = ctx.hitFlinch;
    hipY -= f * 0.08;
    spinePitch += f * 0.34;
    chestPitch += f * 0.24;
    chestRoll += f * 0.22;
    headPitch -= f * 0.26;
    lArmX -= f * 0.45;
    rArmX -= f * 0.45;
  }

  if (ctx.landingSquash > 0.01) {
    const q = ctx.landingSquash;
    hipY -= q * 0.18;
    spinePitch += q * 0.18;
    lThighX -= q * 0.42;
    rThighX -= q * 0.42;
    lShinX += q * 0.72;
    rShinX += q * 0.72;
    lFootX -= q * 0.24;
    rFootX -= q * 0.24;
  }

  // =========================================================================
  // EXPONENTIAL SPRING DAMPING TO ALL 18 JOINTS
  // =========================================================================
  rig.hips.position.x = damp(rig.hips.position.x, hipX, rate, dt);
  rig.hips.position.y = damp(rig.hips.position.y, hipY, rate, dt);
  rig.hips.position.z = damp(rig.hips.position.z, hipZ, rate, dt);
  rig.hips.rotation.x = damp(rig.hips.rotation.x, hipPitch, rate, dt);
  rig.hips.rotation.y = damp(rig.hips.rotation.y, hipYaw, rate, dt);
  rig.hips.rotation.z = damp(rig.hips.rotation.z, hipRoll, rate, dt);

  rig.spine.rotation.x = damp(rig.spine.rotation.x, spinePitch, rate, dt);
  rig.spine.rotation.y = damp(rig.spine.rotation.y, spineYaw, rate, dt);
  rig.spine.rotation.z = damp(rig.spine.rotation.z, spineRoll, rate, dt);

  rig.chest.rotation.x = damp(rig.chest.rotation.x, chestPitch, rate, dt);
  rig.chest.rotation.y = damp(rig.chest.rotation.y, chestYaw, rate, dt);
  rig.chest.rotation.z = damp(rig.chest.rotation.z, chestRoll, rate, dt);

  rig.neck.rotation.x = damp(rig.neck.rotation.x, neckPitch, rate, dt);
  rig.neck.rotation.y = damp(rig.neck.rotation.y, neckYaw, rate, dt);

  rig.head.rotation.x = damp(rig.head.rotation.x, headPitch, rate, dt);
  rig.head.rotation.y = damp(rig.head.rotation.y, headYaw, rate, dt);
  rig.head.rotation.z = damp(rig.head.rotation.z, headRoll, rate, dt);

  rig.leftThigh.rotation.x = damp(rig.leftThigh.rotation.x, lThighX, rate, dt);
  rig.leftThigh.rotation.z = damp(rig.leftThigh.rotation.z, lThighZ, rate, dt);
  rig.rightThigh.rotation.x = damp(rig.rightThigh.rotation.x, rThighX, rate, dt);
  rig.rightThigh.rotation.z = damp(rig.rightThigh.rotation.z, rThighZ, rate, dt);

  rig.leftShin.rotation.x = damp(rig.leftShin.rotation.x, lShinX, rate, dt);
  rig.rightShin.rotation.x = damp(rig.rightShin.rotation.x, rShinX, rate, dt);
  rig.leftFoot.rotation.x = damp(rig.leftFoot.rotation.x, lFootX, rate, dt);
  rig.rightFoot.rotation.x = damp(rig.rightFoot.rotation.x, rFootX, rate, dt);

  rig.leftUpperArm.rotation.x = damp(rig.leftUpperArm.rotation.x, lArmX, rate, dt);
  rig.leftUpperArm.rotation.y = damp(rig.leftUpperArm.rotation.y, lArmY, rate, dt);
  rig.leftUpperArm.rotation.z = damp(rig.leftUpperArm.rotation.z, lArmZ, rate, dt);
  rig.rightUpperArm.rotation.x = damp(rig.rightUpperArm.rotation.x, rArmX, rate, dt);
  rig.rightUpperArm.rotation.y = damp(rig.rightUpperArm.rotation.y, rArmY, rate, dt);
  rig.rightUpperArm.rotation.z = damp(rig.rightUpperArm.rotation.z, rArmZ, rate, dt);

  rig.leftForearm.rotation.x = damp(rig.leftForearm.rotation.x, lForearmX, rate, dt);
  rig.rightForearm.rotation.x = damp(rig.rightForearm.rotation.x, rForearmX, rate, dt);
  rig.leftHand.rotation.x = damp(rig.leftHand.rotation.x, lHandX, rate, dt);
  rig.leftHand.rotation.z = damp(rig.leftHand.rotation.z, lHandZ, rate, dt);
  rig.rightHand.rotation.x = damp(rig.rightHand.rotation.x, rHandX, rate, dt);
  rig.rightHand.rotation.z = damp(rig.rightHand.rotation.z, rHandZ, rate, dt);
}
