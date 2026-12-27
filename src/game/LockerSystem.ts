import * as THREE from 'three';
import { GAME_CONFIG } from '../core/GameConfig';
import type { LockerDoorAnimMode, LockerEntity } from '../core/Types';

export interface LockerTransitionState {
  lockerId: string;
  phase: 'entering' | 'exiting' | 'grabbed';
  fast: boolean;
  elapsed: number;
  duration: number;
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
}

/**
 * Checks whether an actor is standing within interaction range AND on the front door side
 * of a Locker (preventing unrealistic wall-clipping entry from behind the cabinet).
 */
export function isInFrontOfLocker(
  actorX: number,
  actorZ: number,
  lock: LockerEntity,
  maxRange: number = GAME_CONFIG.LOCKER_INTERACT_RANGE,
): boolean {
  const dx = actorX - lock.position.x;
  const dz = actorZ - lock.position.z;
  const dist = Math.hypot(dx, dz);
  if (dist > maxRange) return false;
  if (dist < 0.05) return true;
  const dot = (dx * lock.frontNormal.x + dz * lock.frontNormal.z) / dist;
  return dot > -0.12;
}

/**
 * Returns the exact standing position directly in front of a Locker's double doors.
 */
export function getLockerFrontPosition(lock: LockerEntity, distance = 1.04): THREE.Vector3 {
  return new THREE.Vector3(
    lock.position.x + lock.frontNormal.x * distance,
    0,
    lock.position.z + lock.frontNormal.z * distance,
  );
}

/**
 * Returns the exact hidden standing position inside the hollow locker cavity.
 */
export function getLockerInsidePosition(lock: LockerEntity): THREE.Vector3 {
  return new THREE.Vector3(
    lock.position.x - lock.frontNormal.x * 0.06,
    0,
    lock.position.z - lock.frontNormal.z * 0.06,
  );
}

/**
 * Computes the authentic DBD AFK Stillness Crow tier (0..3) from time hidden inside a locker.
 */
export function computeLockerCrowCount(afkSeconds: number): 0 | 1 | 2 | 3 {
  if (afkSeconds >= GAME_CONFIG.LOCKER_CROW_STAGE3_SECONDS) return 3;
  if (afkSeconds >= GAME_CONFIG.LOCKER_CROW_STAGE2_SECONDS) return 2;
  if (afkSeconds >= GAME_CONFIG.LOCKER_CROW_STAGE1_SECONDS) return 1;
  return 0;
}

/**
 * Triggers a locker door animation cleanly with duration and style metadata.
 */
export function triggerLockerDoorAnim(
  lock: LockerEntity,
  mode: LockerDoorAnimMode,
  duration: number,
): void {
  lock.doorAnimMode = mode;
  lock.doorAnimDuration = Math.max(0.2, duration);
  lock.doorAnimTimer = lock.doorAnimDuration;
}

/**
 * Animates both outer-hinged locker doors AND overhead 3D flapping Stillness Crows.
 * Shared identically between Solo (TrialManager) and Online (OnlineTrialManager).
 */
export function updateLockerVisuals(lock: LockerEntity, dt: number, animClock: number): void {
  // 1. Hinged Double-Door Swing Choreography
  if (lock.doorAnimTimer && lock.doorAnimTimer > 0) {
    const dur = Math.max(0.2, lock.doorAnimDuration ?? 0.65);
    lock.doorAnimTimer = Math.max(0, lock.doorAnimTimer - dt);
    const p = 1 - lock.doorAnimTimer / dur; // 0 -> 1
    const mode: LockerDoorAnimMode = lock.doorAnimMode ?? 'fast';

    let leftAngle = 0;
    let rightAngle = 0;

    if (mode === 'slow') {
      // Quiet stealth entry/exit: gently creaks ONLY the right door open (~64 deg), pauses briefly, closes softly
      const openCurve =
        p < 0.34
          ? Math.sin((p / 0.34) * Math.PI * 0.5)
          : p < 0.72
            ? 1.0
            : Math.cos(((p - 0.72) / 0.28) * Math.PI * 0.5);
      rightAngle = openCurve * 1.12;
      leftAngle = openCurve * 0.08;
    } else if (mode === 'fast') {
      // Rushed enter/exit: BOTH doors burst wide (~102 deg) then SLAM shut with a sharp metallic rebound rattle!
      if (p < 0.22) {
        const s = Math.sin((p / 0.22) * Math.PI * 0.5);
        leftAngle = -s * 1.72;
        rightAngle = s * 1.78;
      } else if (p < 0.68) {
        leftAngle = -1.72;
        rightAngle = 1.78;
      } else if (p < 0.84) {
        const c = 1 - (p - 0.68) / 0.16;
        leftAngle = -c * 1.72;
        rightAngle = c * 1.78;
      } else {
        // Metallic slam bounce
        const b = Math.sin(((p - 0.84) / 0.16) * Math.PI);
        leftAngle = -b * 0.24;
        rightAngle = b * 0.26;
      }
    } else if (mode === 'killer_search' || mode === 'killer_grab') {
      // Heavy Killer double-door yank wide open (~110 deg), holds open to look inside / pull Survivor out, then slams!
      const maxAngle = mode === 'killer_grab' ? 1.98 : 1.85;
      if (p < 0.18) {
        const s = Math.sin((p / 0.18) * Math.PI * 0.5);
        leftAngle = -s * maxAngle;
        rightAngle = s * maxAngle;
      } else if (p < 0.82) {
        leftAngle = -maxAngle;
        rightAngle = maxAngle;
      } else {
        const c = Math.cos(((p - 0.82) / 0.18) * Math.PI * 0.5);
        leftAngle = -c * maxAngle;
        rightAngle = c * maxAngle;
      }
    } else if (mode === 'rattle') {
      // Quick occupied-locker bump rattle ("Someone's already hiding in here!")
      const r = Math.abs(Math.sin(p * Math.PI * 2.5)) * (1 - p * 0.65);
      leftAngle = -r * 0.24;
      rightAngle = r * 0.28;
    }

    lock.leftDoor.rotation.y = leftAngle;
    lock.rightDoor.rotation.y = rightAngle;
  } else {
    lock.leftDoor.rotation.y = 0;
    lock.rightDoor.rotation.y = 0;
    if (lock.doorAnimMode && lock.doorAnimMode !== 'none') {
      lock.doorAnimMode = 'none';
    }
  }

  // 2. 3D Flapping AFK Stillness Crows circling above the locker
  const crowsGroup = lock.crowsGroup;
  if (crowsGroup) {
    const count = Math.max(0, Math.min(3, lock.crowCount ?? 0));
    crowsGroup.visible = count > 0;
    if (count > 0) {
      for (let i = 0; i < 3; i++) {
        const crow = crowsGroup.getObjectByName(`crow_${i}`);
        if (!crow) continue;
        crow.visible = i < count;
        if (i < count) {
          const speed = 2.2 + i * 0.45;
          const radius = 0.48 + i * 0.14;
          const angle = animClock * speed + i * ((Math.PI * 2) / 3);
          crow.position.set(
            Math.cos(angle) * radius,
            Math.sin(animClock * 4.5 + i * 2.1) * 0.11 + i * 0.14,
            Math.sin(angle) * radius,
          );
          crow.rotation.y = -angle;
          crow.rotation.z = 0.22;
          const flap = Math.sin(animClock * (14 + i * 2) + i) * 0.68;
          const wl = crow.getObjectByName('wing_l');
          const wr = crow.getObjectByName('wing_r');
          if (wl) wl.rotation.z = flap;
          if (wr) wr.rotation.z = -flap;
        }
      }
    }
  }
}
