import * as THREE from 'three';
import { type BotDifficulty, GAME_CONFIG } from '../core/GameConfig';
import type { BearTrapEntity, HatchSpotEntity } from '../core/Types';
import type { CharacterActor } from '../game/CharacterActor';
import type { TrackingPoint } from '../game/VisualEffects';
import {
  HUNTRESS_POWER_CONFIG,
  powerCooldownBlocksAttack,
  powerCooldownBlocksPower,
  TRAPPER_POWER_CONFIG,
} from '../killers/KillerPowerConfig';
import type { CollisionWorld } from '../world/CollisionWorld';
import type { BuiltMap } from '../world/MapBuilder';
import type { NavigationGrid } from './NavigationGrid';

export interface BotIntent {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  crouch: boolean;
  interact: boolean;
  secondary: boolean; // Survivor: Drop Pallet / Vault / Locker | Killer: Vault Window
  useItem?: boolean;  // Survivor: Med-Kit self-heal / Key Hatch unlock
  attack: boolean;
}

export interface BotWorldContext {
  map: BuiltMap;
  collision: CollisionWorld;
  nav: NavigationGrid;
  survivors: CharacterActor[];
  killer: CharacterActor;
  gensCompleted: number;
  gatesPowered: boolean;
  openHatch: HatchSpotEntity | null;
  egcActive: boolean;
  trackingHints: TrackingPoint[];
  difficulty: BotDifficulty;
  assignedRescuerId: string | null;
  bearTraps: BearTrapEntity[];
}

interface BotProfile {
  killerSightRange: number;
  killerMaxChaseTime: number;
  killerLungeRange: number;
  killerLeadSeconds: number;
  survivorFleeRange: number;
  survivorSkillCheckMissChance: number;
  survivorPalletDropDist: number;
  replanInterval: number;
}

const DIFFICULTY_PROFILES: Record<BotDifficulty, BotProfile> = {
  easy: {
    killerSightRange: 19,
    killerMaxChaseTime: 44,
    killerLungeRange: 1.95,
    killerLeadSeconds: 0.15,
    survivorFleeRange: 15,
    survivorSkillCheckMissChance: 0.18,
    survivorPalletDropDist: 4.0,
    replanInterval: 0.65,
  },
  normal: {
    killerSightRange: 26,
    killerMaxChaseTime: 30,
    killerLungeRange: 2.22,
    killerLeadSeconds: 0.55,
    survivorFleeRange: 19,
    survivorSkillCheckMissChance: 0.07,
    survivorPalletDropDist: 3.0,
    replanInterval: 0.42,
  },
  hard: {
    killerSightRange: 33,
    killerMaxChaseTime: 22,
    killerLungeRange: 2.38,
    killerLeadSeconds: 0.9,
    survivorFleeRange: 23,
    survivorSkillCheckMissChance: 0.02,
    survivorPalletDropDist: 2.35, // Precision Pallet Stun timing!
    replanInterval: 0.28,
  },
};

const FEELER_ANGLES = [0, 0.42, -0.42, 0.85, -0.85, 1.32, -1.32, 1.85, -1.85];

abstract class BaseBotBrain {
  protected path: THREE.Vector3[] = [];
  protected pathIndex = 0;
  protected replanTimer = 0;
  protected lastGoal = new THREE.Vector3(999, 0, 999);
  protected stuckTimer = 0;
  protected consecutiveStucks = 0;
  protected lastCheckPos = new THREE.Vector3();
  protected escapeSlideDir = new THREE.Vector2();
  protected escapeSlideTimer = 0;

  protected resetPath(): void {
    this.path = [];
    this.pathIndex = 0;
    this.replanTimer = 0;
  }

  /**
   * Computes obstacle-free steering using 0.75m wall-proof A* + String-Pulling + 9-Ray Local Avoidance.
   * Includes progressive stuck escalation so bots NEVER oscillate in doorway corners or crate pockets!
   */
  protected steerToward(
    actor: CharacterActor,
    targetX: number,
    targetZ: number,
    ctx: BotWorldContext,
    dt: number,
    replanInterval: number,
    avoidDroppedPallets = true,
  ): { x: number; z: number } {
    const bodyRadius = actor.role === 'killer' ? GAME_CONFIG.KILLER_RADIUS : GAME_CONFIG.SURVIVOR_RADIUS;
    const ax = actor.position.x;
    const az = actor.position.z;
    const directDist = Math.hypot(targetX - ax, targetZ - az);

    // 1. Progressive Stuck Recovery: detect corner/prop grinding and escalate cleanly
    this.stuckTimer += dt;
    if (this.stuckTimer >= 0.46) {
      const moved = Math.hypot(ax - this.lastCheckPos.x, az - this.lastCheckPos.z);
      this.lastCheckPos.copy(actor.position);
      this.stuckTimer = 0;
      if (moved >= 0.34) {
        this.consecutiveStucks = 0;
      } else if (moved < 0.22 && actor.speed > 0.25 && directDist > 0.9 && !actor.isBusy()) {
        this.consecutiveStucks += 1;
        if (this.consecutiveStucks >= 2) {
          // Gently steer out toward nearest guaranteed-open A* grid cell + alternate perpendicular slide
          const openCell = ctx.nav.snapToWalkable(ax, az, avoidDroppedPallets);
          const toOpenX = openCell.x - ax;
          const toOpenZ = openCell.z - az;
          const toOpenLen = Math.hypot(toOpenX, toOpenZ);
          if (toOpenLen > 0.15) {
            this.escapeSlideDir.set(toOpenX / toOpenLen, toOpenZ / toOpenLen);
          } else {
            const perpSign = this.consecutiveStucks % 2 === 0 ? 1 : -1;
            const ang = Math.atan2(targetZ - az, targetX - ax) + perpSign * Math.PI * 0.62;
            this.escapeSlideDir.set(Math.cos(ang), Math.sin(ang));
          }
          this.escapeSlideTimer = 0.42;
        } else {
          const openDir = this.findClearestOpenDirection(ax, az, targetX - ax, targetZ - az, ctx.collision, bodyRadius);
          this.escapeSlideDir.set(openDir.x, openDir.z);
          this.escapeSlideTimer = 0.34;
        }
        this.resetPath();
      }
    }

    if (this.escapeSlideTimer > 0) {
      this.escapeSlideTimer -= dt;
      return { x: this.escapeSlideDir.x, z: this.escapeSlideDir.y };
    }

    // 2. Direct movement ONLY when full body-width Walkable Line-of-Sight is 100% clear!
    if (
      directDist < 12 &&
      ctx.collision.hasWalkableLineOfSight(ax, az, targetX, targetZ, bodyRadius + 0.06, avoidDroppedPallets)
    ) {
      this.path = [];
      const dx = (targetX - ax) / (directDist || 1);
      const dz = (targetZ - az) / (directDist || 1);
      return this.applyLocalAvoidance(ax, az, dx, dz, ctx.collision, bodyRadius, avoidDroppedPallets);
    }

    // 3. Replan A* whenever timer expires, goal shifted meaningfully (>1.6m), or path exhausted
    this.replanTimer -= dt;
    const goalMoved = Math.hypot(targetX - this.lastGoal.x, targetZ - this.lastGoal.z) > 1.6;
    if (this.replanTimer <= 0 || goalMoved || this.path.length === 0 || this.pathIndex >= this.path.length) {
      this.lastGoal.set(targetX, 0, targetZ);
      let computed = ctx.nav.findPath(ax, az, targetX, targetZ, avoidDroppedPallets);
      if (!computed && avoidDroppedPallets) {
        // If boxed in by a dropped pallet, compute route through pallet so Killer can walk up & break it
        computed = ctx.nav.findPath(ax, az, targetX, targetZ, false);
      }
      this.path = computed ?? [];
      this.pathIndex = 0;
      this.replanTimer = replanInterval;
    }

    // 4. Advance waypoints (also skip ahead if later waypoint already has clear walkable LOS!)
    while (this.pathIndex < this.path.length - 1) {
      const nextWp = this.path[this.pathIndex + 1];
      if (ctx.collision.hasWalkableLineOfSight(ax, az, nextWp.x, nextWp.z, bodyRadius + 0.08, avoidDroppedPallets)) {
        this.pathIndex++;
        continue;
      }
      const wp = this.path[this.pathIndex];
      if (Math.hypot(wp.x - ax, wp.z - az) < 0.72) {
        this.pathIndex++;
      } else {
        break;
      }
    }

    if (this.pathIndex < this.path.length) {
      const wp = this.path[this.pathIndex];
      const d = Math.hypot(wp.x - ax, wp.z - az);
      if (d > 0.08) {
        const dx = (wp.x - ax) / d;
        const dz = (wp.z - az) / d;
        return this.applyLocalAvoidance(ax, az, dx, dz, ctx.collision, bodyRadius, avoidDroppedPallets);
      }
    }

    // Fallback: steer along clearest local open direction toward goal rather than grinding into a wall
    return this.findClearestOpenDirection(ax, az, targetX - ax, targetZ - az, ctx.collision, bodyRadius);
  }

  /**
   * 9-Ray Reactive Steering Feelers: keeps bots smoothly weaving around trees, barrels,
   * hook poles, generators, and doorway edges in real time!
   */
  private applyLocalAvoidance(
    ax: number,
    az: number,
    dirX: number,
    dirZ: number,
    collision: CollisionWorld,
    radius: number,
    avoidPallets: boolean,
  ): { x: number; z: number } {
    const lookAhead = 1.45;
    if (collision.hasWalkableLineOfSight(ax, az, ax + dirX * lookAhead, az + dirZ * lookAhead, radius + 0.04, avoidPallets)) {
      return { x: dirX, z: dirZ };
    }

    const baseAngle = Math.atan2(dirZ, dirX);
    for (let i = 1; i < FEELER_ANGLES.length; i++) {
      const ang = baseAngle + FEELER_ANGLES[i];
      const rx = Math.cos(ang);
      const rz = Math.sin(ang);
      if (collision.hasWalkableLineOfSight(ax, az, ax + rx * lookAhead, az + rz * lookAhead, radius + 0.03, avoidPallets)) {
        return { x: rx, z: rz };
      }
    }

    // Shorter check if inside a tight doorway/loop
    const shortLook = 0.85;
    for (let i = 1; i < FEELER_ANGLES.length; i++) {
      const ang = baseAngle + FEELER_ANGLES[i];
      const rx = Math.cos(ang);
      const rz = Math.sin(ang);
      if (collision.hasWalkableLineOfSight(ax, az, ax + rx * shortLook, az + rz * shortLook, radius, avoidPallets)) {
        return { x: rx, z: rz };
      }
    }

    return { x: dirX, z: dirZ };
  }

  private findClearestOpenDirection(
    ax: number,
    az: number,
    prefX: number,
    prefZ: number,
    collision: CollisionWorld,
    radius: number,
  ): { x: number; z: number } {
    const baseAngle = Math.atan2(prefZ, prefX);
    let bestDir = { x: Math.cos(baseAngle), z: Math.sin(baseAngle) };
    let bestClearance = -1;

    for (let i = 0; i < 12; i++) {
      const ang = baseAngle + (i / 12) * Math.PI * 2;
      const rx = Math.cos(ang);
      const rz = Math.sin(ang);
      let clearDist = 0;
      for (const probe of [0.9, 1.7, 2.8, 4.0]) {
        if (collision.hasWalkableLineOfSight(ax, az, ax + rx * probe, az + rz * probe, radius, true)) {
          clearDist = probe;
        } else {
          break;
        }
      }
      // Prefer angles closer to preferred goal direction on ties
      const alignBonus = (rx * Math.cos(baseAngle) + rz * Math.sin(baseAngle)) * 0.45;
      if (clearDist + alignBonus > bestClearance) {
        bestClearance = clearDist + alignBonus;
        bestDir = { x: rx, z: rz };
      }
    }

    return bestDir;
  }
}

/**
 * Smart Survivor AI Bot:
 * - Navigates smoothly through Foundry doorways, Shack & Jungle Gyms using 0.75m Wall-Proof A*
 * - Actively loops toward safe upright Pallets & open Windows without ever running into walls or dead ends
 * - Times Pallet Drops for Pallet Stuns & Fast-Vaults Windows away from Killer
 * - Uses stealth/crouch when Terror Radius closes in without Killer Vision LOS
 * - Coordinates single-rescuer Unhooks, safe Heals, and Exit Gate escapes!
 */
export class SurvivorBotAI extends BaseBotBrain {
  private preferredGenId: string | null = null;
  private botSkillCheckTimer = 6 + Math.random() * 5;
  private loopTarget = new THREE.Vector3();
  private loopRetargetTimer = 0;

  update(
    dt: number,
    actor: CharacterActor,
    ctx: BotWorldContext,
    onBotSkillCheckMiss: (genId: string, x: number, z: number) => void,
  ): BotIntent {
    const idleIntent: BotIntent = {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      crouch: false,
      interact: false,
      secondary: false,
      attack: false,
    };

    if (!actor.isPlayableOnMap() || actor.isBusy()) {
      return idleIntent;
    }

    const profile = DIFFICULTY_PROFILES[ctx.difficulty];
    const killer = ctx.killer;
    const distToKiller = Math.hypot(actor.position.x - killer.position.x, actor.position.z - killer.position.z);

    // 1. Carried -> Wiggle continuously!
    if (actor.carriedByKiller) {
      return { ...idleIntent, interact: true };
    }

    // 2. Hooked -> Wait / Struggle
    if (actor.health === 'hooked') {
      return idleIntent;
    }

    // 3. Dying -> Crawl into open Hatch if nearby, else Recover to 95% or crawl to cover!
    if (actor.health === 'dying') {
      if (ctx.openHatch) {
        const dHatch = Math.hypot(actor.position.x - ctx.openHatch.position.x, actor.position.z - ctx.openHatch.position.z);
        if (dHatch <= GAME_CONFIG.HATCH_INTERACT_RANGE) {
          return { ...idleIntent, interact: true };
        }
        if (dHatch <= 14) {
          const dir = this.steerToward(actor, ctx.openHatch.position.x, ctx.openHatch.position.z, ctx, dt, 0.5);
          return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
        }
      }
      if (actor.recoverProgress < GAME_CONFIG.RECOVER_MAX_PROGRESS && distToKiller > 5.5) {
        return { ...idleIntent, interact: true };
      }
      const awayX = actor.position.x - killer.position.x;
      const awayZ = actor.position.z - killer.position.z;
      const len = Math.hypot(awayX, awayZ) || 1;
      const goal = ctx.nav.snapToWalkable(actor.position.x + (awayX / len) * 6, actor.position.z + (awayZ / len) * 6);
      const dir = this.steerToward(actor, goal.x, goal.z, ctx, dt, 0.7);
      return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
    }

    // 4. Inside Locker -> Exit safely once Killer leaves OR before AFK Crows reach stage 2!
    if (actor.insideLockerId) {
      if (distToKiller > 17 || actor.lockerCrowCount >= 2) {
        return { ...idleIntent, secondary: true, sprint: distToKiller < 10 };
      }
      return idleIntent;
    }

    // 4.2. Trapped in The Trapper's Bear Trap -> Struggle immediately to escape!
    if (actor.trappedInId) {
      return { ...idleIntent, interact: true };
    }

    // 4.3. Rescue a teammate trapped in a Bear Trap if nearby & Killer isn't right on top!
    const trappedAlly = ctx.survivors.find(
      (s) =>
        s.id !== actor.id &&
        s.trappedInId !== null &&
        Math.hypot(s.position.x - killer.position.x, s.position.z - killer.position.z) > 9,
    );
    if (trappedAlly && (ctx.assignedRescuerId === actor.id || Math.hypot(trappedAlly.position.x - actor.position.x, trappedAlly.position.z - actor.position.z) < 12)) {
      const dAlly = Math.hypot(trappedAlly.position.x - actor.position.x, trappedAlly.position.z - actor.position.z);
      if (dAlly <= 2.05) {
        return { ...idleIntent, interact: true };
      }
      const dir = this.steerToward(actor, trappedAlly.position.x, trappedAlly.position.z, ctx, dt, profile.replanInterval);
      return { ...idleIntent, moveX: dir.x, moveZ: dir.z, sprint: true };
    }

    // 4.5. Last Survivor Hatch Escape Priority! (Hears Hatch within 22m or searches Hatch spots)
    if (ctx.openHatch) {
      const dHatch = Math.hypot(actor.position.x - ctx.openHatch.position.x, actor.position.z - ctx.openHatch.position.z);
      if (dHatch <= GAME_CONFIG.HATCH_INTERACT_RANGE) {
        return { ...idleIntent, interact: true };
      }
      if (dHatch <= 24 || !ctx.gatesPowered) {
        const dir = this.steerToward(actor, ctx.openHatch.position.x, ctx.openHatch.position.z, ctx, dt, profile.replanInterval);
        return { ...idleIntent, moveX: dir.x, moveZ: dir.z, sprint: true };
      }
    }

    // 5. Threat Assessment: Actively chased OR Killer has Vision LOS within flee range!
    // Cloaked Wraith is stealthy (reduced detection distance until very close or uncloaking!)
    const effectiveFleeRange =
      killer.killerId === 'wraith' && killer.isCloaked
        ? killer.cloakChannelTarget === 'uncloak'
          ? 12
          : 6.5
        : profile.survivorFleeRange;
    const killerSeesMe =
      distToKiller < effectiveFleeRange &&
      ctx.collision.hasVisionLineOfSight(actor.position.x, actor.position.z, killer.position.x, killer.position.z);
    const dangerClose = killer.killerId === 'wraith' && killer.isCloaked ? distToKiller < 5.5 : distToKiller < 10.5;

    if (actor.inChase || dangerClose || killerSeesMe) {
      return this.runChaseAndLoop(dt, actor, ctx, profile, distToKiller);
    }

    // 5.5. Hard Survivor Bots disarm visible armed Bear Traps when safe!
    if (ctx.difficulty === 'hard' && distToKiller > 14) {
      const armedTrap = ctx.bearTraps.find(
        (t) =>
          t.state === 'armed' &&
          Math.hypot(t.position.x - actor.position.x, t.position.z - actor.position.z) <= 2.6,
      );
      if (armedTrap) {
        const dTrap = Math.hypot(armedTrap.position.x - actor.position.x, armedTrap.position.z - actor.position.z);
        if (dTrap <= 1.8 && dTrap > 0.85) {
          return { ...idleIntent, interact: true };
        }
      }
    }

    // 6. Powered Exit Gates -> Open & Escape through open gate!
    if (ctx.gatesPowered) {
      const openGate = ctx.map.exitGates.find((g) => g.state === 'open');
      if (openGate) {
        // Walk straight through the opened gate corridor
        const entryPoint = openGate.mesh.position.clone().addScaledVector(openGate.escapeNormal, -1.2);
        const distToGate = Math.hypot(actor.position.x - openGate.mesh.position.x, actor.position.z - openGate.mesh.position.z);
        if (distToGate < 3.6) {
          const exitPoint = openGate.mesh.position.clone().addScaledVector(openGate.escapeNormal, 1.6);
          const dx = exitPoint.x - actor.position.x;
          const dz = exitPoint.z - actor.position.z;
          const len = Math.hypot(dx, dz) || 1;
          return { ...idleIntent, moveX: dx / len, moveZ: dz / len, sprint: true };
        }
        const dir = this.steerToward(actor, entryPoint.x, entryPoint.z, ctx, dt, profile.replanInterval);
        return { ...idleIntent, moveX: dir.x, moveZ: dir.z, sprint: true };
      }

      let bestGate = ctx.map.exitGates[0];
      let bestScore = -Infinity;
      for (const g of ctx.map.exitGates) {
        const kd = Math.hypot(g.switchPosition.x - killer.position.x, g.switchPosition.z - killer.position.z);
        const score = kd + g.progress * 32;
        if (score > bestScore) {
          bestScore = score;
          bestGate = g;
        }
      }

      const dGate = Math.hypot(
        actor.position.x - bestGate.switchPosition.x,
        actor.position.z - bestGate.switchPosition.z,
      );
      if (dGate <= 2.15) {
        return { ...idleIntent, interact: true };
      }
      const dir = this.steerToward(actor, bestGate.switchPosition.x, bestGate.switchPosition.z, ctx, dt, profile.replanInterval);
      return { ...idleIntent, moveX: dir.x, moveZ: dir.z, sprint: true };
    }

    // 7. Coordinated Altruism: Designated single rescuer navigates cleanly to Hooked/Dying ally
    if (ctx.assignedRescuerId === actor.id) {
      const needy = ctx.survivors.find(
        (s) => s.id !== actor.id && ((s.health === 'hooked' && s.sacrificeTimer <= 0) || (s.health === 'dying' && !s.carriedByKiller)),
      );
      if (needy) {
        const killerNearTarget = Math.hypot(needy.position.x - killer.position.x, needy.position.z - killer.position.z);
        const distToNeedy = Math.hypot(actor.position.x - needy.position.x, actor.position.z - needy.position.z);

        // Wait cautiously behind cover if Killer is camping hook closely
        if (needy.health === 'hooked' && killerNearTarget < 8 && needy.hookStageTimer > 15 && distToNeedy < 13) {
          return { ...idleIntent, crouch: true };
        }

        if (distToNeedy <= 2.05) {
          return { ...idleIntent, interact: true };
        }
        const dir = this.steerToward(actor, needy.position.x, needy.position.z, ctx, dt, profile.replanInterval);
        return { ...idleIntent, moveX: dir.x, moveZ: dir.z, sprint: distToKiller > 18 };
      }
    }

    // 8. Self-heal with Med-Kit when injured & safe, OR heal nearby Injured teammate
    if (distToKiller > 17) {
      if (actor.health === 'injured' && actor.equippedItem === 'medkit' && actor.itemCharges > 1) {
        return { ...idleIntent, useItem: true };
      }

      const injuredAlly = ctx.survivors.find(
        (s) =>
          s.id !== actor.id &&
          s.health === 'injured' &&
          !s.inChase &&
          Math.hypot(s.position.x - actor.position.x, s.position.z - actor.position.z) < 10.5,
      );
      if (injuredAlly) {
        const dAlly = Math.hypot(injuredAlly.position.x - actor.position.x, injuredAlly.position.z - actor.position.z);
        if (dAlly <= 1.85) {
          return { ...idleIntent, interact: true };
        }
        const dir = this.steerToward(actor, injuredAlly.position.x, injuredAlly.position.z, ctx, dt, profile.replanInterval);
        return { ...idleIntent, moveX: dir.x, moveZ: dir.z, sprint: false };
      }
    }

    // 9. Core Objective: Repair Generators (spread out cleanly to prevent 3-Gen!)
    const targetGen = this.pickBestGenerator(actor, ctx);
    if (targetGen) {
      const slot = this.pickClosestRepairSlot(actor, targetGen.repairSlots, ctx);
      const dGen = Math.hypot(actor.position.x - targetGen.position.x, actor.position.z - targetGen.position.z);
      if (dGen <= 2.2) {
        this.botSkillCheckTimer -= dt;
        if (this.botSkillCheckTimer <= 0) {
          this.botSkillCheckTimer = 6.5 + Math.random() * 5.5;
          if (Math.random() < profile.survivorSkillCheckMissChance) {
            onBotSkillCheckMiss(targetGen.id, targetGen.position.x, targetGen.position.z);
          }
        }
        return { ...idleIntent, interact: true };
      }

      const dir = this.steerToward(actor, slot.x, slot.z, ctx, dt, profile.replanInterval);
      const safeDir = this.deflectFromVisibleBearTraps(actor, dir.x, dir.z, ctx);
      const crouch = distToKiller < 18 && !actor.inChase;
      const sprint = distToKiller > 24;
      return { ...idleIntent, moveX: safeDir.x, moveZ: safeDir.z, sprint, crouch };
    }

    return idleIntent;
  }

  /**
   * Calm Survivors outside active Chase avoid walking straight onto obviously visible Bear Traps!
   */
  private deflectFromVisibleBearTraps(
    actor: CharacterActor,
    dirX: number,
    dirZ: number,
    ctx: BotWorldContext,
  ): { x: number; z: number } {
    for (const trap of ctx.bearTraps) {
      if (trap.state !== 'armed') continue;
      const dx = trap.position.x - actor.position.x;
      const dz = trap.position.z - actor.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.35 || d < 0.05) continue;
      const dot = (dx * dirX + dz * dirZ) / d;
      if (dot > 0.45) {
        // Sidestep perpendicularly around the armed Bear Trap
        const perpX = -dz / d;
        const perpZ = dx / d;
        const bx = dirX * 0.45 + perpX * 0.9;
        const bz = dirZ * 0.45 + perpZ * 0.9;
        const len = Math.hypot(bx, bz) || 1;
        return { x: bx / len, z: bz / len };
      }
    }
    return { x: dirX, z: dirZ };
  }

  private runChaseAndLoop(
    dt: number,
    actor: CharacterActor,
    ctx: BotWorldContext,
    profile: BotProfile,
    distToKiller: number,
  ): BotIntent {
    const killer = ctx.killer;

    // 1. Pallet Stun / Safe Drop check
    for (const pal of ctx.map.pallets) {
      if (pal.state !== 'up') continue;
      const dActor = Math.hypot(actor.position.x - pal.position.x, actor.position.z - pal.position.z);
      const dKiller = Math.hypot(killer.position.x - pal.position.x, killer.position.z - pal.position.z);
      if (dActor < 1.95 && dKiller <= profile.survivorPalletDropDist && dKiller > 0.35) {
        this.loopRetargetTimer = 0; // Pick next loop immediately after drop
        return {
          moveX: 0,
          moveZ: 0,
          sprint: true,
          crouch: false,
          interact: false,
          secondary: true,
          attack: false,
        };
      }
    }

    // 2. Fast Vault open Window when Killer is on the SAME side as Survivor!
    for (const win of ctx.map.windows) {
      if (win.state !== 'open') continue;
      const dActor = Math.hypot(actor.position.x - win.position.x, actor.position.z - win.position.z);
      if (dActor < 1.55 && distToKiller < 12) {
        const killerDot =
          (killer.position.x - win.position.x) * win.vaultNormal.x +
          (killer.position.z - win.position.z) * win.vaultNormal.z;
        const actorDot =
          (actor.position.x - win.position.x) * win.vaultNormal.x +
          (actor.position.z - win.position.z) * win.vaultNormal.z;
        if (Math.sign(killerDot) === Math.sign(actorDot)) {
          this.loopRetargetTimer = 0;
          return {
            moveX: 0,
            moveZ: 0,
            sprint: true,
            crouch: false,
            interact: false,
            secondary: true,
            attack: false,
          };
        }
      }
    }

    // 3. Score real tactical loop destinations (Upright Pallets, Open Windows, and Safe Map Anchors)
    this.loopRetargetTimer -= dt;
    const distToGoal = Math.hypot(actor.position.x - this.loopTarget.x, actor.position.z - this.loopTarget.z);
    if (this.loopRetargetTimer <= 0 || distToGoal < 2.1 || this.consecutiveStucks >= 2) {
      this.loopRetargetTimer = 1.15;
      const candidates: Array<{ pos: THREE.Vector3; bonus: number }> = [];

      // Candidate upright Pallets
      for (const pal of ctx.map.pallets) {
        if (pal.state === 'up') {
          candidates.push({ pos: pal.position, bonus: 9 });
        }
      }
      // Candidate open Windows (approach point slightly offset from sill)
      for (const win of ctx.map.windows) {
        if (win.state === 'open') {
          const actorSide =
            (actor.position.x - win.position.x) * win.vaultNormal.x +
              (actor.position.z - win.position.z) * win.vaultNormal.z >= 0
              ? 1
              : -1;
          const approach = win.position.clone().addScaledVector(win.vaultNormal, actorSide * 1.1);
          candidates.push({ pos: approach, bonus: 7 });
        }
      }
      // Safe open-field fallback anchors around all quadrants (never dead-end corners)
      const anchors: Array<[number, number]> = [
        [0, -14], [0, 14], [-15, 0], [15, 0],
        [-22, -16], [22, -16], [-22, 16], [22, 16],
        [0, 0], [-28, -28],
      ];
      for (const [ax, az] of anchors) {
        candidates.push({ pos: new THREE.Vector3(ax, 0, az), bonus: 1 });
      }

      let bestPos = this.loopTarget;
      let bestScore = -Infinity;

      // Vector pointing directly away from Killer
      const awayX = actor.position.x - killer.position.x;
      const awayZ = actor.position.z - killer.position.z;
      const awayLen = Math.hypot(awayX, awayZ) || 1;
      const normAwayX = awayX / awayLen;
      const normAwayZ = awayZ / awayLen;

      for (const c of candidates) {
        const dA = Math.hypot(c.pos.x - actor.position.x, c.pos.z - actor.position.z);
        if (dA < 3.5 || dA > 32) continue;
        const dK = Math.hypot(c.pos.x - killer.position.x, c.pos.z - killer.position.z);

        // Reject targets that require running straight toward Killer
        const toCandX = (c.pos.x - actor.position.x) / dA;
        const toCandZ = (c.pos.z - actor.position.z) / dA;
        const awayDot = toCandX * normAwayX + toCandZ * normAwayZ;
        if (awayDot < -0.15 && dK < 14) continue;

        // Avoid map edge corners (distance from center penalty if near ±36)
        const edgePenalty = (Math.abs(c.pos.x) > 33 || Math.abs(c.pos.z) > 33) ? 8 : 0;
        const score = dK * 1.25 + awayDot * 10 + c.bonus - dA * 0.45 - edgePenalty;
        if (score > bestScore) {
          bestScore = score;
          bestPos = c.pos;
        }
      }

      this.loopTarget.copy(ctx.nav.snapToWalkable(bestPos.x, bestPos.z, true));
    }

    const dir = this.steerToward(actor, this.loopTarget.x, this.loopTarget.z, ctx, dt, 0.28, true);
    return {
      moveX: dir.x,
      moveZ: dir.z,
      sprint: true,
      crouch: false,
      interact: false,
      secondary: false,
      attack: false,
    };
  }

  private pickBestGenerator(actor: CharacterActor, ctx: BotWorldContext) {
    const incomplete = ctx.map.generators.filter((g) => g.state === 'incomplete');
    if (incomplete.length === 0) return null;

    if (this.preferredGenId) {
      const current = incomplete.find((g) => g.id === this.preferredGenId);
      if (current) {
        const kDist = Math.hypot(current.position.x - ctx.killer.position.x, current.position.z - ctx.killer.position.z);
        if (kDist > 12) return current;
      }
    }

    let best = incomplete[0];
    let bestScore = -Infinity;
    for (const g of incomplete) {
      const dSelf = Math.hypot(g.position.x - actor.position.x, g.position.z - actor.position.z);
      const dKiller = Math.hypot(g.position.x - ctx.killer.position.x, g.position.z - ctx.killer.position.z);
      const crowdPenalty = (g.activeRepairers ?? 0) * 11;
      const score = dKiller * 1.2 - dSelf * 0.55 + g.progress * 26 - crowdPenalty;
      if (score > bestScore) {
        bestScore = score;
        best = g;
      }
    }
    this.preferredGenId = best.id;
    return best;
  }

  private pickClosestRepairSlot(actor: CharacterActor, slots: THREE.Vector3[], ctx: BotWorldContext): THREE.Vector3 {
    let best = slots[0];
    let bestScore = Infinity;
    for (const s of slots) {
      if (ctx.collision.isPointBlocked(s.x, s.z, 0.36, true)) continue;
      const d = Math.hypot(s.x - actor.position.x, s.z - actor.position.z);
      // Avoid stacking two Survivors on the exact same repair slot
      const occupied = ctx.survivors.some(
        (other) =>
          other.id !== actor.id &&
          other.isPlayableOnMap() &&
          Math.hypot(other.position.x - s.x, other.position.z - s.z) < 0.85,
      );
      const score = d + (occupied ? 6.5 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = s;
      }
    }
    return best;
  }
}

/**
 * High-IQ Killer AI Bot (The Trapper):
 * - NEVER walks into walls: strictly separates Vision LOS from Walkable LOS & uses 0.75m Wall-Proof A*
 * - Uses Predictive Interception (cuts off Survivors at doorways & Jungle Gyms)
 * - Actively VAULTS Windows when chasing a Survivor directly across a window opening
 * - Immediately BREAKS dropped Pallets blocking chase paths
 * - Carries downed Survivors cleanly through doorways to the nearest ready Sacrificial Hook
 * - Tracks Loud Noise Notifications, fresh Scratch Marks, and Blood Trails
 * - Prioritizes defending high-progress Generators & drops overly long chases!
 */
export class KillerBotAI extends BaseBotBrain {
  private chaseTargetId: string | null = null;
  private singleChaseTimer = 0;
  private lastKnownTargetPos = new THREE.Vector3();
  private lastKnownTimer = 0;
  private patrolIndex = 0;
  private investigatePoint: THREE.Vector3 | null = null;
  private investigateTimer = 0;
  private trapCooldown = 8;

  update(dt: number, killer: CharacterActor, ctx: BotWorldContext): BotIntent {
    const idleIntent: BotIntent = {
      moveX: 0,
      moveZ: 0,
      sprint: true,
      crouch: false,
      interact: false,
      secondary: false,
      useItem: false,
      attack: false,
    };

    if (this.trapCooldown > 0) this.trapCooldown = Math.max(0, this.trapCooldown - dt);

    if (killer.isBusy() || killer.chainsawBumpTimer > 0) {
      return { ...idleIntent, sprint: false };
    }

    // Flashlight Blind disorientation: blinded Bot Killer staggers & loses tracking!
    if (killer.blindTimer > 0) {
      const wobbleYaw = killer.facingYaw + Math.sin(killer.blindTimer * 5.2) * 0.9;
      return {
        ...idleIntent,
        moveX: Math.sin(wobbleYaw) * 0.5,
        moveZ: Math.cos(wobbleYaw) * 0.5,
        sprint: false,
      };
    }

    const profile = DIFFICULTY_PROFILES[ctx.difficulty];

    // 1. Carrying a Survivor -> Navigate cleanly around walls to nearest ready Hook!
    if (killer.carryingSurvivorId) {
      const hook = this.findNearestReadyHook(killer, ctx);
      if (hook) {
        const dHook = Math.hypot(killer.position.x - hook.position.x, killer.position.z - hook.position.z);
        if (
          dHook <= 2.25 &&
          ctx.collision.hasVisionLineOfSight(killer.position.x, killer.position.z, hook.position.x, hook.position.z)
        ) {
          return { ...idleIntent, interact: true };
        }
        const dir = this.steerToward(killer, hook.position.x, hook.position.z, ctx, dt, 0.35, true);
        return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
      }
    }

    // 1.5. THE TRAPPER: Highest priority — sprint straight to any Survivor snapped in a Bear Trap & Grab!
    if (killer.killerId === 'trapper') {
      const trappedSurv = ctx.survivors.find((s) => s.trappedInId !== null && s.isPlayableOnMap());
      if (trappedSurv) {
        const dTrap = Math.hypot(trappedSurv.position.x - killer.position.x, trappedSurv.position.z - killer.position.z);
        if (dTrap <= 2.15) {
          return { ...idleIntent, interact: true };
        }
        const dir = this.steerToward(killer, trappedSurv.position.x, trappedSurv.position.z, ctx, dt, 0.32, true);
        return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
      }
    }

    // 2. Nearby Dying Survivor -> Uncloak if Wraith, then Route cleanly around walls & Pick Up!
    const downed = ctx.survivors.find(
      (s) =>
        s.health === 'dying' &&
        !s.carriedByKiller &&
        Math.hypot(s.position.x - killer.position.x, s.position.z - killer.position.z) < 26,
    );
    if (downed) {
      const dDown = Math.hypot(downed.position.x - killer.position.x, downed.position.z - killer.position.z);
      if (killer.killerId === 'wraith' && killer.isCloaked && dDown < 6.0) {
        const dir = this.steerToward(killer, downed.position.x, downed.position.z, ctx, dt, 0.35, true);
        return { ...idleIntent, moveX: dir.x, moveZ: dir.z, useItem: true };
      }
      if (
        dDown <= 1.95 &&
        !killer.isCloaked &&
        ctx.collision.hasVisionLineOfSight(killer.position.x, killer.position.z, downed.position.x, downed.position.z)
      ) {
        return { ...idleIntent, interact: true };
      }
      const dir = this.steerToward(killer, downed.position.x, downed.position.z, ctx, dt, 0.35, true);
      return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
    }

    // 3. Break dropped Pallet immediately if standing right next to one blocking chase or route (with Vision LOS check!)
    // Note: Cloaked Wraith CAN break Pallets directly in authentic DBD!
    for (const pal of ctx.map.pallets) {
      if (pal.state !== 'dropped') continue;
      const dPal = Math.hypot(killer.position.x - pal.position.x, killer.position.z - pal.position.z);
      if (
        dPal <= 2.15 &&
        !killer.isPowerLockedForInteract() &&
        ctx.collision.hasVisionLineOfSight(killer.position.x, killer.position.z, pal.position.x, pal.position.z)
      ) {
        return { ...idleIntent, interact: true };
      }
    }

    // 3.5. Close Open Hatch immediately if Killer hears it nearby!
    if (ctx.openHatch && !killer.carryingSurvivorId) {
      const dHatch = Math.hypot(killer.position.x - ctx.openHatch.position.x, killer.position.z - ctx.openHatch.position.z);
      if (dHatch <= GAME_CONFIG.HATCH_INTERACT_RANGE + 0.15) {
        return { ...idleIntent, interact: true };
      }
      if (dHatch <= 20) {
        const dir = this.steerToward(killer, ctx.openHatch.position.x, ctx.openHatch.position.z, ctx, dt, profile.replanInterval, true);
        return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
      }
    }

    // 3.8. THE HUNTRESS: Reload at nearest empty Locker when completely out of Hatchets (unless right next to a Survivor!)
    if (killer.killerId === 'huntress' && killer.hatchets === 0) {
      const closeSurv = ctx.survivors.some(
        (s) =>
          (s.health === 'healthy' || s.health === 'injured') &&
          Math.hypot(s.position.x - killer.position.x, s.position.z - killer.position.z) < 7.5,
      );
      if (!closeSurv) {
        let bestLocker = null;
        let bestDist = Infinity;
        for (const lock of ctx.map.lockers) {
          if (lock.state !== 'empty') continue;
          const d = Math.hypot(killer.position.x - lock.position.x, killer.position.z - lock.position.z);
          if (d < bestDist) {
            bestDist = d;
            bestLocker = lock;
          }
        }
        if (bestLocker) {
          const faceX = bestLocker.position.x + bestLocker.frontNormal.x * 0.58;
          const faceZ = bestLocker.position.z + bestLocker.frontNormal.z * 0.58;
          if (
            bestDist <= 1.95 &&
            ctx.collision.hasVisionLineOfSight(killer.position.x, killer.position.z, faceX, faceZ)
          ) {
            return { ...idleIntent, interact: true };
          }
          const approach = bestLocker.position.clone().addScaledVector(bestLocker.frontNormal, 1.1);
          const dir = this.steerToward(killer, approach.x, approach.z, ctx, dt, 0.45, true);
          return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
        }
      }
    }

    // 4. Acquire or maintain active Survivor chase target
    const target = this.selectChaseTarget(dt, killer, ctx, profile);
    if (target) {
      const dTarget = Math.hypot(target.position.x - killer.position.x, target.position.z - killer.position.z);
      const clearStrikeLine = ctx.collision.hasVisionLineOfSight(
        killer.position.x,
        killer.position.z,
        target.position.x,
        target.position.z,
      );
      const walkableDirect = ctx.collision.hasWalkableLineOfSight(
        killer.position.x,
        killer.position.z,
        target.position.x,
        target.position.z,
        0.38,
        true,
      );
      const toTX = (target.position.x - killer.position.x) / (dTarget || 1);
      const toTZ = (target.position.z - killer.position.z) / (dTarget || 1);

      const activeCd = killer.powerCooldownTimer > 0 ? killer.powerCooldownKind : 'none';
      const botCanPower = killer.attackCooldownTimer <= 0 && !powerCooldownBlocksPower(activeCd);
      const botCanM1 = killer.attackCooldownTimer <= 0 && !powerCooldownBlocksAttack(activeCd);

      // === WRAITH CHASE LOGIC: Uncloak earlier (<=9.0m) for authentic 3.0s Uncloak slowdown, with hysteresis! ===
      if (killer.killerId === 'wraith' && botCanPower) {
        const finishingUncloak = killer.cloakChannelTarget === 'uncloak' && dTarget <= 13.0;
        if (killer.isCloaked && (dTarget <= 9.0 || finishingUncloak)) {
          const dir = this.steerToward(killer, target.position.x, target.position.z, ctx, dt, profile.replanInterval, true);
          return { ...idleIntent, moveX: dir.x, moveZ: dir.z, useItem: true };
        }
        if (!killer.isCloaked && dTarget > 15.0 && killer.uncloakBoostTimer <= 0) {
          const dir = this.steerToward(killer, target.position.x, target.position.z, ctx, dt, profile.replanInterval, true);
          return { ...idleIntent, moveX: dir.x, moveZ: dir.z, useItem: true };
        }
      }

      // === HUNTRESS CHASE LOGIC: Wind up >= 1.25s min threshold & Throw aimed Hatchet (respects 2.0s post-throw lock!) ===
      if (killer.killerId === 'huntress' && killer.hatchets > 0 && killer.hatchetCooldown <= 0 && botCanPower) {
        if (killer.hatchetWinding) {
          const releaseThreshold = ctx.difficulty === 'hard' ? 0.56 : 0.72;
          const leadT = Math.min(0.45, dTarget / 32);
          const aimX = target.position.x + Math.sin(target.facingYaw) * target.speed * leadT - killer.position.x;
          const aimZ = target.position.z + Math.cos(target.facingYaw) * target.speed * leadT - killer.position.z;
          const aimLen = Math.hypot(aimX, aimZ) || 1;
          if (!clearStrikeLine) {
            if (killer.hatchetWindup < 0.08) {
              return { ...idleIntent, moveX: toTX, moveZ: toTZ, useItem: false };
            }
            const dir = this.steerToward(killer, target.position.x, target.position.z, ctx, dt, 0.35, true);
            return { ...idleIntent, moveX: dir.x, moveZ: dir.z, useItem: true };
          }
          if (
            killer.hatchetWindup >= releaseThreshold ||
            (dTarget < 3.4 && killer.hatchetWindup >= HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC + 0.03)
          ) {
            return { ...idleIntent, moveX: aimX / aimLen, moveZ: aimZ / aimLen, useItem: false };
          }
          return { ...idleIntent, moveX: aimX / aimLen, moveZ: aimZ / aimLen, useItem: true };
        }
        if (dTarget >= 4.5 && dTarget <= 18.5 && clearStrikeLine) {
          return { ...idleIntent, moveX: toTX, moveZ: toTZ, useItem: true };
        }
      }

      // === HILLBILLY CHASE LOGIC: Chainsaw Sprint straight across open lanes (respects 2.5s rev & recovery!) ===
      if (killer.killerId === 'hillbilly') {
        if (killer.chainsawSprinting) {
          const fwdX = Math.sin(killer.chainsawYaw);
          const fwdZ = Math.cos(killer.chainsawYaw);
          const dot = toTX * fwdX + toTZ * fwdZ;
          const clearAhead = ctx.collision.hasWalkableLineOfSight(
            killer.position.x,
            killer.position.z,
            killer.position.x + fwdX * 3.4,
            killer.position.z + fwdZ * 3.4,
            0.48,
            false,
          );
          if (dot > 0.35 && clearAhead && dTarget < 22) {
            return { ...idleIntent, moveX: toTX, moveZ: toTZ, useItem: true };
          }
          return { ...idleIntent, moveX: toTX, moveZ: toTZ, useItem: false };
        }
        if (botCanPower && dTarget >= 5.2 && dTarget <= 18 && walkableDirect) {
          return { ...idleIntent, moveX: toTX, moveZ: toTZ, useItem: true };
        }
      }

      // === THE PALE MATRON (NURSE) CHASE LOGIC: Charge-to-Distance Blink THROUGH walls + 1.5s Chain Blink! ===
      if (killer.killerId === 'nurse' && killer.blinkFatigueTimer <= 0 && !killer.blinkTraveling) {
        const isChain = killer.blinkUsedCount > 0;
        const maxRange = isChain ? 12.0 : 20.0;
        const minRange = isChain ? 2.2 : 2.5;
        const leadSec = Math.min(0.45, dTarget / 22);
        const aimDx = target.position.x + Math.sin(target.facingYaw) * target.speed * leadSec - killer.position.x;
        const aimDz = target.position.z + Math.cos(target.facingYaw) * target.speed * leadSec - killer.position.z;
        const aimDist = Math.hypot(aimDx, aimDz) || 1;
        const aimNx = aimDx / aimDist;
        const aimNz = aimDz / aimDist;

        if (killer.blinkCharging) {
          const chargedDist = minRange + killer.blinkCharge * (maxRange - minRange);
          const desiredDist = Math.min(maxRange - 0.5, Math.max(minRange + 0.3, aimDist - 0.55));
          if (chargedDist >= desiredDist || killer.blinkCharge >= 0.96) {
            return { ...idleIntent, moveX: aimNx, moveZ: aimNz, useItem: false };
          }
          return { ...idleIntent, moveX: aimNx, moveZ: aimNz, useItem: true };
        }

        if (killer.blinkChainTimer > 0) {
          if (dTarget <= profile.killerLungeRange + 0.25 && clearStrikeLine) {
            return { ...idleIntent, moveX: toTX, moveZ: toTZ, attack: true };
          }
          if (killer.blinkCharges > 0 && dTarget >= 2.8 && dTarget <= 11.5) {
            return { ...idleIntent, moveX: aimNx, moveZ: aimNz, useItem: true };
          }
        } else if (botCanPower && killer.blinkCharges > 0 && dTarget >= 4.2 && dTarget <= 19.2) {
          return { ...idleIntent, moveX: aimNx, moveZ: aimNz, useItem: true };
        }
      }

      // Melee Lunge whenever target is in range with unobstructed vision line (and not Cloaked / in Power Cooldown!)
      if (!killer.isCloaked && botCanM1 && dTarget <= profile.killerLungeRange && clearStrikeLine) {
        return { ...idleIntent, moveX: toTX, moveZ: toTZ, attack: true };
      }

      // Smart Window Vault during Chase: if Survivor is on the opposite side of a nearby Window!
      for (const win of ctx.map.windows) {
        const dWin = Math.hypot(killer.position.x - win.position.x, killer.position.z - win.position.z);
        if (dWin <= 1.65) {
          const killerDot =
            (killer.position.x - win.position.x) * win.vaultNormal.x +
            (killer.position.z - win.position.z) * win.vaultNormal.z;
          const survDot =
            (target.position.x - win.position.x) * win.vaultNormal.x +
            (target.position.z - win.position.z) * win.vaultNormal.z;
          // Vault ONLY if Survivor is across this window and within 9m!
          if (Math.sign(killerDot) !== Math.sign(survDot) && dTarget < 9.5) {
            this.resetPath();
            return { ...idleIntent, secondary: true };
          }
        }
      }

      // Predictive Interception: lead target slightly along Survivor's velocity to cut off loops!
      let goalX = target.position.x;
      let goalZ = target.position.z;
      if (!walkableDirect && dTarget > 3.2 && target.speed > 1.0) {
        const leadDist = Math.min(4.2, target.speed * profile.killerLeadSeconds);
        const leadX = target.position.x + Math.sin(target.facingYaw) * leadDist;
        const leadZ = target.position.z + Math.cos(target.facingYaw) * leadDist;
        if (!ctx.collision.isPointBlocked(leadX, leadZ, 0.48, true)) {
          goalX = leadX;
          goalZ = leadZ;
        }
      }

      // Remember last seen position in case Survivor breaks LOS around a corner
      this.lastKnownTargetPos.copy(target.position);
      this.lastKnownTimer = 4.5;

      const dir = this.steerToward(killer, goalX, goalZ, ctx, dt, profile.replanInterval, true);
      return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
    }

    // 5. Pursue last known Survivor position around the corner if LOS was just broken
    if (this.lastKnownTimer > 0) {
      this.lastKnownTimer -= dt;
      const dLast = Math.hypot(killer.position.x - this.lastKnownTargetPos.x, killer.position.z - this.lastKnownTargetPos.z);
      if (dLast < 1.8) {
        this.lastKnownTimer = 0;
      } else {
        const dir = this.steerToward(killer, this.lastKnownTargetPos.x, this.lastKnownTargetPos.z, ctx, dt, profile.replanInterval, true);
        return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
      }
    }

    // 6. Kick nearby progressing Generator along patrol route (Cloaked Wraith CAN kick Gens in authentic DBD!)
    for (const gen of ctx.map.generators) {
      if (gen.state === 'incomplete' && gen.progress >= 0.08 && !gen.regressing) {
        const dGen = Math.hypot(killer.position.x - gen.position.x, killer.position.z - gen.position.z);
        if (
          dGen <= 2.25 &&
          !killer.isPowerLockedForInteract() &&
          ctx.collision.hasVisionLineOfSight(killer.position.x, killer.position.z, gen.position.x, gen.position.z)
        ) {
          return { ...idleIntent, interact: true };
        }
      }
    }

    // 6.5. PATROL POWER USAGE (Trapper sets/resets/picks up Bear Traps, Wraith Cloaks for 6.0 m/s patrol!)
    if (killer.killerId === 'trapper') {
      // Continue placing/resetting if already mid-set (works at 60/120/144+ FPS!)
      if (killer.trapPlaceProgress > 0.001) {
        return { ...idleIntent, useItem: true };
      }
      // Set a Bear Trap near upright Pallet or Window loop along patrol route (respects MIN_TRAP_SPACING!)
      if (killer.trapsCarried > 0 && this.trapCooldown <= 0 && killer.powerCooldownTimer <= 0) {
        const nearLoop =
          ctx.map.pallets.some(
            (p) => p.state === 'up' && Math.hypot(p.position.x - killer.position.x, p.position.z - killer.position.z) < 2.2,
          ) ||
          ctx.map.windows.some(
            (w) => Math.hypot(w.position.x - killer.position.x, w.position.z - killer.position.z) < 2.1,
          );
        const alreadyTrappedNearby = ctx.bearTraps.some(
          (t) =>
            t.state !== 'carried' &&
            Math.hypot(t.position.x - killer.position.x, t.position.z - killer.position.z) <
              Math.max(5.5, TRAPPER_POWER_CONFIG.MIN_TRAP_SPACING + 1.0),
        );
        if (nearLoop && !alreadyTrappedNearby) {
          this.trapCooldown = 14;
          return { ...idleIntent, useItem: true };
        }
      }
      // Pick up nearby disarmed trap when carrying < 2
      if (killer.trapsCarried < 2) {
        const nearDisarmed = ctx.bearTraps.find(
          (t) => t.state === 'disarmed' && Math.hypot(t.position.x - killer.position.x, t.position.z - killer.position.z) < 7.5,
        );
        if (nearDisarmed) {
          const dT = Math.hypot(nearDisarmed.position.x - killer.position.x, nearDisarmed.position.z - killer.position.z);
          if (dT <= 2.0) return { ...idleIntent, interact: true };
          const dir = this.steerToward(killer, nearDisarmed.position.x, nearDisarmed.position.z, ctx, dt, 0.45, true);
          return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
        }
      }
    }

    if (
      killer.killerId === 'wraith' &&
      !killer.isCloaked &&
      !killer.carryingSurvivorId &&
      killer.powerCooldownTimer <= 0 &&
      !killer.wraithRequireBellRelease
    ) {
      // Cloak up to patrol the map rapidly at 6.0 m/s!
      return { ...idleIntent, useItem: true };
    }

    // 7. Track fresh Loud Noise Notifications, Scratch Marks, and Blood Trails!
    if (this.investigateTimer > 0) {
      this.investigateTimer -= dt;
      if (this.consecutiveStucks >= 2) {
        this.investigatePoint = null;
        this.investigateTimer = 0;
      } else if (this.investigatePoint) {
        const dInv = Math.hypot(killer.position.x - this.investigatePoint.x, killer.position.z - this.investigatePoint.z);
        if (dInv < 2.2) {
          this.investigatePoint = null;
          this.investigateTimer = 0;
        } else {
          const dir = this.steerToward(killer, this.investigatePoint.x, this.investigatePoint.z, ctx, dt, profile.replanInterval, true);
          return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
        }
      }
    } else if (ctx.trackingHints.length > 0) {
      const bestHint = ctx.trackingHints.reduce((best, cur) => {
        const scoreCur = (cur.kind === 'noise' ? 24 : cur.kind === 'blood' ? 12 : 9) - cur.age * 1.4;
        const scoreBest = (best.kind === 'noise' ? 24 : best.kind === 'blood' ? 12 : 9) - best.age * 1.4;
        return scoreCur > scoreBest ? cur : best;
      });
      if (bestHint.age < 5.5) {
        this.investigatePoint = ctx.nav.snapToWalkable(bestHint.x, bestHint.z, true);
        this.investigateTimer = 7.5;
      }
    }

    // 8. Smart Patrol: Hunt Open Hatch OR Defend Powered Exit Gates OR Prioritize Highest-Progress Generators!
    if (ctx.openHatch) {
      const dir = this.steerToward(killer, ctx.openHatch.position.x, ctx.openHatch.position.z, ctx, dt, profile.replanInterval, true);
      return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
    }

    if (ctx.gatesPowered) {
      const dest = ctx.map.exitGates[this.patrolIndex % ctx.map.exitGates.length].switchPosition;
      if (Math.hypot(killer.position.x - dest.x, killer.position.z - dest.z) < 3.5) {
        this.patrolIndex = (this.patrolIndex + 1) % ctx.map.exitGates.length;
      }
      const dir = this.steerToward(killer, dest.x, dest.z, ctx, dt, profile.replanInterval, true);
      return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
    }

    const incompleteGens = ctx.map.generators
      .filter((g) => g.state === 'incomplete')
      .sort((a, b) => b.progress - a.progress);

    if (incompleteGens.length > 0) {
      if (this.consecutiveStucks >= 2) {
        this.patrolIndex = (this.patrolIndex + 1) % incompleteGens.length;
        this.consecutiveStucks = 0;
      }
      const gen = incompleteGens[this.patrolIndex % incompleteGens.length];
      // Pick first walkable repair slot next to the Generator (never the solid center!)
      const dest =
        gen.repairSlots.find((s) => !ctx.collision.isPointBlocked(s.x, s.z, 0.46, true)) ??
        ctx.nav.snapToWalkable(gen.position.x, gen.position.z, true);
      if (Math.hypot(killer.position.x - gen.position.x, killer.position.z - gen.position.z) < 3.2) {
        this.patrolIndex = (this.patrolIndex + 1) % incompleteGens.length;
      }
      const dir = this.steerToward(killer, dest.x, dest.z, ctx, dt, profile.replanInterval, true);
      return { ...idleIntent, moveX: dir.x, moveZ: dir.z };
    }

    return idleIntent;
  }

  private selectChaseTarget(
    dt: number,
    killer: CharacterActor,
    ctx: BotWorldContext,
    profile: BotProfile,
  ): CharacterActor | null {
    const chaseable = ctx.survivors.filter(
      (s) => (s.health === 'healthy' || s.health === 'injured') && !s.insideLockerId,
    );

    if (this.chaseTargetId) {
      const cur = chaseable.find((s) => s.id === this.chaseTargetId);
      if (!cur) {
        this.chaseTargetId = null;
        this.singleChaseTimer = 0;
      } else {
        this.singleChaseTimer += dt;
        const d = Math.hypot(cur.position.x - killer.position.x, cur.position.z - killer.position.z);
        const hasVision = ctx.collision.hasVisionLineOfSight(
          killer.position.x,
          killer.position.z,
          cur.position.x,
          cur.position.z,
        );
        // Drop chase if Survivor broke LOS and got far, or chase dragged past patience limit
        if ((d > profile.killerSightRange + 6 && !hasVision) || this.singleChaseTimer > profile.killerMaxChaseTime) {
          this.chaseTargetId = null;
          this.singleChaseTimer = 0;
        } else {
          return cur;
        }
      }
    }

    let best: CharacterActor | null = null;
    let bestScore = -Infinity;

    for (const s of chaseable) {
      const d = Math.hypot(s.position.x - killer.position.x, s.position.z - killer.position.z);
      if (d > profile.killerSightRange) continue;

      const stealthFactor = s.stance === 'crouch' ? 0.62 : 1.0;
      if (d > profile.killerSightRange * stealthFactor) continue;

      const hasVision = ctx.collision.hasVisionLineOfSight(
        killer.position.x,
        killer.position.z,
        s.position.x,
        s.position.z,
      );
      // Hear nearby sprinting/injured breathing even around a corner (<7m), otherwise require Vision LOS!
      const audibleAroundCorner = d < (s.stance === 'sprint' || s.health === 'injured' ? 7.5 : 4.2);
      if (!hasVision && !audibleAroundCorner) continue;

      const injuredBonus = s.health === 'injured' ? 11 : 0;
      const score = 38 - d + injuredBonus;
      if (score > bestScore) {
        bestScore = score;
        best = s;
      }
    }

    if (best) {
      this.chaseTargetId = best.id;
      this.singleChaseTimer = 0;
    }
    return best;
  }

  private findNearestReadyHook(killer: CharacterActor, ctx: BotWorldContext) {
    let best = null;
    let bestDist = Infinity;
    for (const h of ctx.map.hooks) {
      if (h.state !== 'ready') continue;
      const d = Math.hypot(killer.position.x - h.position.x, killer.position.z - h.position.z);
      if (d < bestDist) {
        bestDist = d;
        best = h;
      }
    }
    return best;
  }
}
