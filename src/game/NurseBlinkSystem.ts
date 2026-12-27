import { GAME_CONFIG } from '../core/GameConfig';
import type { CollisionWorld } from '../world/CollisionWorld';

export const NURSE_BLINK_CONFIG = {
  MAX_CHARGES: 2,
  RECHARGE_SECONDS: 3.0,
  FIRST_CHARGE_MAX_SEC: 2.0,
  CHAIN_CHARGE_MAX_SEC: 1.0,
  MIN_BLINK_DIST: 2.5,
  FIRST_BLINK_MAX_DIST: 20.0,
  CHAIN_BLINK_MAX_DIST: 12.0,
  MIN_HOLD_TO_RELEASE_SEC: 0.06,
  CHAIN_WINDOW_SECONDS: 1.5,
  POST_SECOND_BLINK_WINDOW: 1.05,
  MAX_FULL_CHARGE_HOLD_SEC: 2.0,
  BLINK_LUNGE_DURATION: 0.3,
  BLINK_TRAVEL_SPEED: 42.0,
  BLINK_TRAVEL_MIN_SEC: 0.14,
  BLINK_TRAVEL_MAX_SEC: 0.34,
  CHARGE_MOVE_SPEED: 2.89,
  CHAIN_MOVE_SPEED: 1.35,
  FATIGUE_MOVE_SPEED: 0.96,
  FATIGUE_BASE_1_BLINK: 2.0,
  FATIGUE_BASE_2_BLINKS: 2.5,
  FATIGUE_ATTACK_BONUS: 1.0,
} as const;

export interface BlinkLandingResult {
  x: number;
  z: number;
  actualDist: number;
  piercedObstacle: boolean;
  snapped: boolean;
  blockedByThickWall: boolean;
  valid: boolean;
}

/**
 * Maps normalized charge [0..1] to target Blink distance in meters.
 * First Blink reaches 2.5m..20.0m (over 2.0s); Chain Blink #2 reaches 2.2m..12.0m (over 1.0s).
 */
export function computeBlinkChargeDistance(chargeFrac: number, isChainBlink: boolean): number {
  const clamped = Math.max(0, Math.min(1, chargeFrac));
  const minD = isChainBlink ? 2.2 : NURSE_BLINK_CONFIG.MIN_BLINK_DIST;
  const maxD = isChainBlink ? NURSE_BLINK_CONFIG.CHAIN_BLINK_MAX_DIST : NURSE_BLINK_CONFIG.FIRST_BLINK_MAX_DIST;
  return minD + clamped * (maxD - minD);
}

/**
 * Computes post-Blink Fatigue duration based on how many Blinks were chained and whether an attack was swung.
 */
export function computeNurseFatigueDuration(blinksUsed: number, swungAttack: boolean): number {
  const base =
    blinksUsed >= 2 ? NURSE_BLINK_CONFIG.FATIGUE_BASE_2_BLINKS : NURSE_BLINK_CONFIG.FATIGUE_BASE_1_BLINK;
  return base + (swungAttack ? NURSE_BLINK_CONFIG.FATIGUE_ATTACK_BONUS : 0);
}

function clampToMapBound(v: number): number {
  const limit = GAME_CONFIG.MAP_HALF_SIZE - GAME_CONFIG.KILLER_RADIUS - 0.55;
  return Math.max(-limit, Math.min(limit, v));
}

function isStandingSpotValid(x: number, z: number, collision: CollisionWorld): boolean {
  const limit = GAME_CONFIG.MAP_HALF_SIZE - GAME_CONFIG.KILLER_RADIUS - 0.55;
  if (Math.abs(x) > limit || Math.abs(z) > limit) return false;
  // includePallets = true so Nurse can Blink THROUGH dropped pallets but never lands stuck inside one!
  return !collision.isPointBlocked(x, z, GAME_CONFIG.KILLER_RADIUS + 0.04, true);
}

/**
 * Validated Nurse Blink Landing Resolver (shared by Client 3D, Offline Trial, and Authoritative Server):
 * - Allows piercing cleanly through walls, pallets, windows, and props when charged far enough!
 * - If aimed inside a solid obstacle:
 *   1) Checks backward along the ray to find the nearest valid spot BEFORE the obstacle.
 *   2) Checks only a small grace distance forward (+0.55m) for thin wall exit if already past midpoint.
 *   3) If the obstacle is thick and charge distance isn't enough to clear it, snaps cleanly to the
 *      closer valid side (or stays on the near side before the wall) — NEVER stuck inside geometry or void!
 */
export function computeValidatedBlinkLanding(
  originX: number,
  originZ: number,
  dirX: number,
  dirZ: number,
  desiredDist: number,
  maxAllowedDist: number,
  collision: CollisionWorld,
): BlinkLandingResult {
  const dirLen = Math.hypot(dirX, dirZ);
  if (dirLen < 1e-4) {
    return {
      x: originX,
      z: originZ,
      actualDist: 0,
      piercedObstacle: false,
      snapped: false,
      blockedByThickWall: false,
      valid: false,
    };
  }
  const nx = dirX / dirLen;
  const nz = dirZ / dirLen;
  const clampedDesired = Math.max(0.5, Math.min(maxAllowedDist, desiredDist));

  // Clamp ray endpoint within map perimeter
  const rawX = clampToMapBound(originX + nx * clampedDesired);
  const rawZ = clampToMapBound(originZ + nz * clampedDesired);
  const effDesiredDist = Math.hypot(rawX - originX, rawZ - originZ);

  const checkPierced = (tx: number, tz: number): boolean =>
    !collision.hasWalkableLineOfSight(originX, originZ, tx, tz, GAME_CONFIG.KILLER_RADIUS, true);

  // Case 1: Exact aimed point is clear & walkable!
  if (isStandingSpotValid(rawX, rawZ, collision)) {
    return {
      x: rawX,
      z: rawZ,
      actualDist: effDesiredDist,
      piercedObstacle: checkPierced(rawX, rawZ),
      snapped: false,
      blockedByThickWall: false,
      valid: effDesiredDist >= 0.75,
    };
  }

  // Case 2: Aimed point lands inside a wall/pillar/prop!
  // 2a. Scan backward from desiredDist -> 0.5m for nearest valid spot on the near side
  let backDist: number | null = null;
  let backX = originX;
  let backZ = originZ;
  for (let d = effDesiredDist - 0.16; d >= 0.45; d -= 0.16) {
    const sx = clampToMapBound(originX + nx * d);
    const sz = clampToMapBound(originZ + nz * d);
    if (isStandingSpotValid(sx, sz, collision)) {
      backDist = Math.hypot(sx - originX, sz - originZ);
      backX = sx;
      backZ = sz;
      break;
    }
  }

  // 2b. Scan forward ONLY a small tolerance (+0.55m) — allows exiting a thin 0.4m wall cleanly,
  // while strictly blocking piercing through thick structures when charge isn't sufficient!
  let fwdDist: number | null = null;
  let fwdX = rawX;
  let fwdZ = rawZ;
  const maxFwd = Math.min(maxAllowedDist, effDesiredDist + 0.55);
  for (let d = effDesiredDist + 0.14; d <= maxFwd + 0.001; d += 0.14) {
    const sx = clampToMapBound(originX + nx * d);
    const sz = clampToMapBound(originZ + nz * d);
    if (isStandingSpotValid(sx, sz, collision)) {
      fwdDist = Math.hypot(sx - originX, sz - originZ);
      fwdX = sx;
      fwdZ = sz;
      break;
    }
  }

  // Choose whichever valid side is closer to the aimed point!
  if (fwdDist !== null && (backDist === null || fwdDist - effDesiredDist < effDesiredDist - backDist)) {
    return {
      x: fwdX,
      z: fwdZ,
      actualDist: fwdDist,
      piercedObstacle: checkPierced(fwdX, fwdZ),
      snapped: true,
      blockedByThickWall: false,
      valid: fwdDist >= 0.75,
    };
  }

  if (backDist !== null && backDist >= 0.65) {
    return {
      x: backX,
      z: backZ,
      actualDist: backDist,
      piercedObstacle: checkPierced(backX, backZ),
      snapped: true,
      blockedByThickWall: fwdDist === null,
      valid: true,
    };
  }

  // Case 3: Tight corner cluster fallback — probe small concentric ring around target before cancelling
  for (const r of [0.55, 0.95]) {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const sx = clampToMapBound(rawX + Math.cos(a) * r);
      const sz = clampToMapBound(rawZ + Math.sin(a) * r);
      if (isStandingSpotValid(sx, sz, collision)) {
        const d = Math.hypot(sx - originX, sz - originZ);
        if (d <= maxAllowedDist + 0.6 && d >= 0.75) {
          return {
            x: sx,
            z: sz,
            actualDist: d,
            piercedObstacle: checkPierced(sx, sz),
            snapped: true,
            blockedByThickWall: false,
            valid: true,
          };
        }
      }
    }
  }

  // Insufficient charge to clear wall from point-blank -> do not pierce; stay safely at origin!
  return {
    x: originX,
    z: originZ,
    actualDist: 0,
    piercedObstacle: false,
    snapped: true,
    blockedByThickWall: true,
    valid: false,
  };
}
