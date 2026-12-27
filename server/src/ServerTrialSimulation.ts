import * as THREE from 'three';
import { type BotIntent, type BotWorldContext, KillerBotAI, SurvivorBotAI } from '../../src/ai/BotControllers';
import { NavigationGrid } from '../../src/ai/NavigationGrid';
import { type BotDifficulty, GAME_CONFIG, type GameRole, type KillerId, type MapId, type MovementStance } from '../../src/core/GameConfig';
import type { BearTrapEntity, ExitGateEntity, GeneratorEntity, HatchSpotEntity, HookEntity, PalletEntity, SkillCheckSnapshot } from '../../src/core/Types';
import type { CharacterActor } from '../../src/game/CharacterActor';
import {
  computeLockerCrowCount,
  getLockerFrontPosition,
  getLockerInsidePosition,
  isInFrontOfLocker,
  triggerLockerDoorAnim,
} from '../../src/game/LockerSystem';
import {
  computeBlinkChargeDistance,
  computeNurseFatigueDuration,
  computeValidatedBlinkLanding,
  NURSE_BLINK_CONFIG,
} from '../../src/game/NurseBlinkSystem';
import { SkillCheckSystem } from '../../src/game/SkillCheckSystem';
import type { TrackingPoint } from '../../src/game/VisualEffects';
import { ITEM_BY_ID, pickRandomChestItem, type SurvivorItemId } from '../../src/items/ItemsData';
import {
  getPowerCooldownLabelTh,
  getPowerCooldownMoveSpeed,
  HILLBILLY_POWER_CONFIG,
  HUNTRESS_POWER_CONFIG,
  powerCooldownBlocksAttack,
  powerCooldownBlocksPower,
  TRAPPER_POWER_CONFIG,
  WRAITH_POWER_CONFIG,
} from '../../src/killers/KillerPowerConfig';
import { KILLER_BY_ID } from '../../src/killers/KillersData';
import type {
  MatchStartPayload,
  NetDiscreteAction,
  NetGameEvent,
  NetInputPacket,
  NetMatchEndPayload,
  NetWorldSnapshot,
} from '../../src/net/NetProtocol';
import type { AnyPerkId, KillerPerkId, SurvivorPerkId } from '../../src/perks/PerksData';
import { type AnyScoreCategory, CATEGORY_BP_CAP, type PerkTier, SCORE_CATEGORY_META } from '../../src/progression/ProgressionManager';
import type { CollisionWorld } from '../../src/world/CollisionWorld';
import { generateRandomMapSeed } from '../../src/world/DynamicMapSpawner';
import type { BuiltMap } from '../../src/world/MapBuilder';
import { buildHeadlessMap } from './HeadlessMap';
import { EMPTY_INPUT, ServerActor, type ServerBearTrap, type ServerHatchetProjectile } from './ServerActor';

export interface SimParticipantSpec {
  actorId: string;
  name: string;
  role: GameRole;
  killerId: KillerId;
  isBot: boolean;
  clientId: string | null;
  survivorItem: SurvivorItemId;
  perks: AnyPerkId[];
  perkTiers: Partial<Record<AnyPerkId, PerkTier>>;
  jacketColor: number;
}

export interface ServerSimConfig {
  matchId: string;
  roomCode: string;
  mapId?: MapId;
  mapSeed?: number;
  difficulty: BotDifficulty;
  genRepairSeconds: 60 | 90;
  killerId: KillerId;
  survivors: SimParticipantSpec[]; // length 4
  killer: SimParticipantSpec;
}

const EMPTY_SKILLCHECK: SkillCheckSnapshot = {
  active: false,
  kind: 'generator',
  needleDeg: 0,
  goodStartDeg: 140,
  goodEndDeg: 198,
  greatStartDeg: 140,
  greatEndDeg: 154,
  feedback: 'none',
  feedbackTimer: 0,
};

/**
 * Authoritative 4v1 Dead by Daylight Server Simulation (Phase 9).
 * Runs headless in Node.js with shared MacMillan Foundry CollisionWorld, NavigationGrid,
 * and Survivor/Killer AI Bot Backfill + Anti-Cheat input validation & anti-wallhack scoping.
 */
export class ServerTrialSimulation {
  public readonly matchId: string;
  public readonly roomCode: string;
  public readonly mapId: MapId;
  public readonly mapSeed: number;
  public readonly difficulty: BotDifficulty;
  public readonly genRepairSeconds: 60 | 90;

  private map: BuiltMap;
  private collision: CollisionWorld;
  private nav: NavigationGrid;

  public readonly survivors: ServerActor[] = [];
  public readonly killer: ServerActor;
  private actorByClientId = new Map<string, ServerActor>();
  private disconnectedActorByOldClient = new Map<string, string>();
  private survivorBots = new Map<string, SurvivorBotAI>();
  private killerBot = new KillerBotAI();

  private bearTraps: ServerBearTrap[] = [];
  private hatchets: ServerHatchetProjectile[] = [];
  private nextHatchetId = 1;
  private trackingHints: TrackingPoint[] = [];

  private tickCount = 0;
  private trialElapsed = 0;
  private gensCompleted = 0;
  private gatesPowered = false;
  private egcActive = false;
  private egcRemaining: number = GAME_CONFIG.ENDGAME_COLLAPSE_SECONDS;
  private egcSlowed = false;
  private egcKills = 0;
  private activeHatch: HatchSpotEntity | null = null;
  private hatchEscaped = false;
  private totalHooks = 0;
  private palletStuns = 0;
  public finished = false;

  private corruptRemaining = 0;
  private bbqAuraTimer = 0;
  private bbqRevealIds = new Set<string>();
  private bitterMurmurTimer = 0;
  private bitterRevealIds = new Set<string>();

  private genSparkTimer = 0;
  private cloakSmokeTimer = 0;
  private chainsawAudioTimer = 0;
  private nurseChargeAudioTimer = 0;
  private trapBlockToastTimer = 0;

  // Per-client event queues & delta snapshot baselines (anti-wallhack scoping + ~80% smaller snapshots!)
  private clientQueues = new Map<string, NetGameEvent[]>();
  private clientWorldDigests = new Map<string, Map<string, string>>();
  private clientSnapshotSeq = new Map<string, number>();
  private onMatchFinished: (payloads: Map<string, NetMatchEndPayload>) => void;

  constructor(config: ServerSimConfig, onMatchFinished: (payloads: Map<string, NetMatchEndPayload>) => void) {
    this.matchId = config.matchId;
    this.roomCode = config.roomCode;
    this.mapId = config.mapId ?? 'blackforge';
    this.mapSeed = config.mapSeed ?? generateRandomMapSeed();
    this.difficulty = config.difficulty;
    this.genRepairSeconds = config.genRepairSeconds;
    this.onMatchFinished = onMatchFinished;

    const built = buildHeadlessMap(this.mapId, this.mapSeed);
    this.map = built.map;
    this.collision = built.collision;
    this.nav = new NavigationGrid(this.collision);

    // Spawn 4 Survivors
    for (let i = 0; i < 4; i++) {
      const spec = config.survivors[i];
      const rawSpawn = this.map.survivorSpawns[i % this.map.survivorSpawns.length];
      const spawn = this.nav.snapToWalkable(rawSpawn.x, rawSpawn.z, true);
      const actor = new ServerActor({
        id: spec.actorId,
        name: spec.name,
        role: 'survivor',
        killerId: config.killerId,
        isBot: spec.isBot,
        ownerClientId: spec.clientId,
        spawnPos: spawn,
        jacketColor: spec.jacketColor,
      });

      if (spec.isBot) {
        this.survivorBots.set(actor.id, new SurvivorBotAI());
        const botItems: SurvivorItemId[] = ['medkit', 'toolbox', 'none', 'medkit'];
        actor.equipItem(botItems[i % botItems.length]);
        const botPerks: SurvivorPerkId[] =
          this.difficulty === 'hard'
            ? ['sprint_burst', 'kindred', 'lithe', 'bond']
            : this.difficulty === 'normal'
              ? ['kindred', 'lithe']
              : ['bond'];
        actor.setPerks(botPerks);
      } else {
        actor.equipItem(spec.survivorItem);
        actor.startItemId = spec.survivorItem;
        actor.setPerks(spec.perks, spec.perkTiers);
        if (spec.clientId) {
          this.actorByClientId.set(spec.clientId, actor);
          this.clientQueues.set(spec.clientId, []);
        }
        this.attachSkillCheck(actor);
      }
      this.survivors.push(actor);
    }

    // Spawn Killer
    const kSpec = config.killer;
    const kSpawn = this.nav.snapToWalkable(this.map.killerSpawn.x, this.map.killerSpawn.z, true);
    this.killer = new ServerActor({
      id: kSpec.actorId,
      name: kSpec.name,
      role: 'killer',
      killerId: config.killerId,
      isBot: kSpec.isBot,
      ownerClientId: kSpec.clientId,
      spawnPos: kSpawn,
      jacketColor: 0x2a231e,
    });

    if (kSpec.isBot) {
      const botKillerPerks: KillerPerkId[] =
        this.difficulty === 'hard'
          ? ['corrupt_intervention', 'barbecue_and_chilli', 'sloppy_butcher', 'jolt']
          : this.difficulty === 'normal'
            ? ['sloppy_butcher', 'bitter_murmur']
            : ['bitter_murmur'];
      this.killer.setPerks(botKillerPerks);
    } else {
      this.killer.setPerks(kSpec.perks, kSpec.perkTiers);
      if (kSpec.clientId) {
        this.actorByClientId.set(kSpec.clientId, this.killer);
        this.clientQueues.set(kSpec.clientId, []);
      }
    }

    if (this.killer.killerId === 'trapper') {
      this.spawnTrapperBearTraps();
    } else if (this.killer.killerId === 'huntress') {
      this.killer.hatchets = 5;
      this.killer.hatchetMax = 5;
    }

    // Apply Killer Perk: Corrupt Intervention
    if (this.killer.hasPerk('corrupt_intervention')) {
      const tier = this.killer.getPerkTier('corrupt_intervention');
      const corruptSec = tier === 3 ? 80 : tier === 2 ? 70 : 60;
      const farthest3 = [...this.map.generators]
        .sort(
          (a, b) =>
            Math.hypot(b.position.x - this.killer.position.x, b.position.z - this.killer.position.z) -
            Math.hypot(a.position.x - this.killer.position.x, a.position.z - this.killer.position.z),
        )
        .slice(0, 3);
      for (const g of farthest3) {
        g.state = 'blocked';
        g.corruptTimer = corruptSec;
      }
      this.corruptRemaining = corruptSec;
      this.emitToastAll(`🕸️ Eclipse Seal ทำงาน! The Eclipse ล็อก 3 Generator ไกลสุดนาน ${corruptSec} วิ`, 3.8);
    }
  }

  private attachSkillCheck(actor: ServerActor): void {
    actor.skillCheck = new SkillCheckSystem({
      onWarning: () => {
        if (actor.ownerClientId) {
          this.emitToClient(actor.ownerClientId, { type: 'sfx', kind: 'skillcheck_warn' });
        }
      },
      onResult: (kind, outcome) => this.handleSkillCheckOutcome(actor, kind, outcome),
    });
  }

  private spawnTrapperBearTraps(): void {
    this.killer.trapsCarried = 2;
    for (let i = 0; i < 6; i++) {
      const carried = i < 2;
      const pos = carried
        ? new THREE.Vector3(0, -10, 0)
        : this.nav.snapToWalkable(
            this.map.trapperMapTrapSpots[i - 2][0],
            this.map.trapperMapTrapSpots[i - 2][1],
            true,
          );
      this.bearTraps.push({
        id: `trap_${i + 1}`,
        position: pos,
        state: carried ? 'carried' : 'disarmed',
        trappedSurvivorId: null,
        disarmProgress: 0,
        escapeProgress: 0,
      });
    }
  }

  buildMatchStartPayload(clientId: string): MatchStartPayload | null {
    const localActor = this.actorByClientId.get(clientId);
    if (!localActor) return null;
    const allActors = [...this.survivors, this.killer];
    return {
      matchId: this.matchId,
      roomCode: this.roomCode,
      mapId: this.mapId,
      mapSeed: this.mapSeed,
      killerId: this.killer.killerId,
      genRepairSeconds: this.genRepairSeconds,
      difficulty: this.difficulty,
      localActorId: localActor.id,
      localRole: localActor.role,
      actorMeta: allActors.map((a) => ({
        id: a.id,
        name: a.name,
        role: a.role,
        killerId: a.killerId,
        isBot: a.isBot,
        ownerClientId: a.ownerClientId,
        jacketColor: a.jacketColor,
      })),
    };
  }

  getConnectedHumanCount(): number {
    return this.actorByClientId.size;
  }

  /**
   * Seamless Disconnect Resilience: immediately hands control to AI Bot Backfill
   * so the remaining players can finish the 4v1 Trial without interruption.
   */
  takeOverWithBot(clientId: string): void {
    const actor = this.actorByClientId.get(clientId);
    this.actorByClientId.delete(clientId);
    this.clientQueues.delete(clientId);
    this.clientWorldDigests.delete(clientId);
    this.clientSnapshotSeq.delete(clientId);
    if (!actor) return;

    this.disconnectedActorByOldClient.set(clientId, actor.id);
    const oldName = actor.name;
    actor.ownerClientId = null;
    actor.isBot = true;
    actor.latestInput = { ...EMPTY_INPUT };
    actor.skillCheck?.reset();
    actor.skillCheck = null;
    if (!actor.name.includes('(บอท)')) {
      actor.name = `${actor.name} (บอท)`;
    }

    if (actor.role === 'survivor' && !this.survivorBots.has(actor.id)) {
      this.survivorBots.set(actor.id, new SurvivorBotAI());
    }
    this.emitToastAll(`🤖 ${oldName} หลุดการเชื่อมต่อ — AI Bot เล่นแทนชั่วคราว (เชื่อมต่อกลับได้ใน 25 วิ)`, 3.4);
  }

  /**
   * Seamless Auto-Reconnect Reclaim: restores control of a temporarily bot-controlled actor
   * when the player reconnects within the grace window!
   */
  reclaimFromBot(oldClientId: string, newClientId: string, playerName: string): MatchStartPayload | null {
    if (this.finished) return null;
    const actorId = this.disconnectedActorByOldClient.get(oldClientId);
    if (!actorId) return null;

    const actor = actorId === this.killer.id ? this.killer : this.survivors.find((s) => s.id === actorId);
    if (!actor || actor.ownerClientId !== null) return null;

    this.disconnectedActorByOldClient.delete(oldClientId);
    actor.ownerClientId = newClientId;
    actor.isBot = false;
    actor.latestInput = { ...EMPTY_INPUT };
    // Reset monotonic input sequence baseline so the freshly reconnected client (seq=1) is accepted immediately!
    actor.lastProcessedInputSeq = 0;
    actor.name =
      actor.role === 'killer'
        ? `${playerName} (${KILLER_BY_ID[actor.killerId].nameEn})`
        : playerName;

    this.actorByClientId.set(newClientId, actor);
    this.clientQueues.set(newClientId, []);
    this.clientWorldDigests.delete(newClientId);
    this.clientSnapshotSeq.delete(newClientId);
    if (actor.role === 'survivor') {
      this.attachSkillCheck(actor);
    }

    this.emitToastAll(`🔄 ${playerName} เชื่อมต่อกลับมาควบคุมตัวละครแล้ว!`, 3.0);
    return this.buildMatchStartPayload(newClientId);
  }

  /**
   * Anti-Cheat Validated Continuous Input Receiver (Rule 12).
   * Clamps vectors, checks finite numbers, enforces packet rate limits and monotonic sequence IDs.
   */
  receiveInput(clientId: string, raw: NetInputPacket): void {
    if (this.finished) return;
    if (!raw || typeof raw !== 'object') return;
    const actor = this.actorByClientId.get(clientId);
    if (!actor || actor.isBot) return;

    const now = Date.now();
    if (now - actor.inputWindowStartMs >= 1000) {
      actor.inputWindowStartMs = now;
      actor.inputCountInWindow = 0;
    }
    actor.inputCountInWindow++;
    if (actor.inputCountInWindow > 95) {
      this.notifyAntiCheat(clientId, actor, 'ตรวจพบการส่งคำสั่งถี่ผิดปกติ (Input Rate Limit)');
      return;
    }

    if (
      !Number.isFinite(raw.seq) ||
      !Number.isFinite(raw.yaw) ||
      !Number.isFinite(raw.pitch) ||
      !Number.isFinite(raw.moveForward) ||
      !Number.isFinite(raw.moveRight)
    ) {
      this.notifyAntiCheat(clientId, actor, 'ปฏิเสธแพ็กเก็ตอินพุตที่ไม่ถูกต้อง (Invalid Input Values)');
      return;
    }

    if (raw.seq < actor.lastProcessedInputSeq) {
      return; // Ignore stale out-of-order input packet
    }

    const minP = actor.role === 'killer' ? -1.15 : -1.1;
    const maxP = actor.role === 'killer' ? 1.15 : 0.45;
    const clampedPitch = Math.max(minP, Math.min(maxP, raw.pitch));
    const clampedFwd = Math.max(-1, Math.min(1, raw.moveForward));
    const clampedRight = Math.max(-1, Math.min(1, raw.moveRight));

    // Normalize wrap-around yaw cleanly
    let normYaw = raw.yaw;
    if (Math.abs(normYaw) > 1000) normYaw = normYaw % (Math.PI * 2);

    actor.latestInput = {
      seq: Math.floor(raw.seq),
      yaw: normYaw,
      pitch: clampedPitch,
      moveForward: clampedFwd,
      moveRight: clampedRight,
      sprint: Boolean(raw.sprint),
      crouch: Boolean(raw.crouch),
      interact: Boolean(raw.interact),
      secondary: Boolean(raw.secondary),
      useItem: Boolean(raw.useItem),
      attack: Boolean(raw.attack),
    };
    actor.yaw = normYaw;
    actor.pitch = clampedPitch;
    actor.lastProcessedInputSeq = actor.latestInput.seq;
  }

  /**
   * Anti-Cheat Validated Discrete Action Receiver (Space / E tap / Q Dead Hard).
   */
  receiveAction(clientId: string, kind: NetDiscreteAction): void {
    if (this.finished) return;
    const actor = this.actorByClientId.get(clientId);
    if (!actor || actor.isBot) return;

    const now = Date.now();
    if (now - actor.actionWindowStartMs >= 1000) {
      actor.actionWindowStartMs = now;
      actor.actionCountInWindow = 0;
    }
    actor.actionCountInWindow++;
    if (actor.actionCountInWindow > 18) {
      this.notifyAntiCheat(clientId, actor, 'ตรวจพบการกดปุ่มเร็วเกินขอบเขต (Action Rate Limit)');
      return;
    }

    if (kind === 'space') {
      this.handleActorSpacePress(actor);
    } else if (kind === 'interact_tap') {
      this.handleActorKeyEPress(actor);
    } else if (kind === 'ability') {
      this.handleActorAbilityPress(actor);
    }
  }

  private notifyAntiCheat(clientId: string, actor: ServerActor, reason: string): void {
    const now = Date.now();
    if (now - actor.lastAntiCheatNoticeMs < 4000) return;
    actor.lastAntiCheatNoticeMs = now;
    this.emitToClient(clientId, { type: 'anticheat_notice', reason });
  }

  private emitToAll(ev: NetGameEvent): void {
    for (const q of this.clientQueues.values()) {
      q.push(ev);
    }
  }

  private emitToClient(clientId: string | null, ev: NetGameEvent): void {
    if (!clientId) return;
    const q = this.clientQueues.get(clientId);
    if (q) q.push(ev);
  }

  private emitToKiller(ev: NetGameEvent): void {
    if (this.killer.ownerClientId) {
      this.emitToClient(this.killer.ownerClientId, ev);
    }
  }

  private emitToSurvivors(ev: NetGameEvent): void {
    for (const s of this.survivors) {
      if (s.ownerClientId) {
        this.emitToClient(s.ownerClientId, ev);
      }
    }
  }

  private emitToOthers(excludeClientId: string | null, ev: NetGameEvent): void {
    for (const [cid, q] of this.clientQueues.entries()) {
      if (cid !== excludeClientId) q.push(ev);
    }
  }

  private emitToastAll(message: string, duration = 2.6): void {
    this.emitToAll({ type: 'toast', message, duration });
  }

  private emitToastSurvivors(message: string, duration = 2.6): void {
    this.emitToSurvivors({ type: 'toast', message, duration });
  }

  private emitToastTo(actor: ServerActor, message: string, duration = 2.4): void {
    if (actor.ownerClientId) {
      this.emitToClient(actor.ownerClientId, { type: 'toast', message, duration });
    }
  }

  private awardBP(actor: ServerActor, category: AnyScoreCategory, amount: number, labelTh: string): void {
    if (this.finished || actor.isBot || !actor.ownerClientId) return;
    if (SCORE_CATEGORY_META[category].role !== actor.role) return;
    const current = actor.scoreTotals[category] ?? 0;
    const granted = Math.min(CATEGORY_BP_CAP - current, Math.round(amount));
    if (granted <= 0) return;
    actor.scoreTotals[category] = current + granted;
    this.emitToClient(actor.ownerClientId, {
      type: 'bp_award',
      category,
      amount: granted,
      labelTh,
    });
  }

  private getExhaustedDuration(actor: ServerActor, id: AnyPerkId): number {
    const t = actor.getPerkTier(id);
    return t === 3 ? 40 : t === 2 ? 45 : 50;
  }

  private emitLoudNoise(x: number, y: number, z: number, reason: string, notifyAll = false): void {
    this.trackingHints.push({ x, z, age: 0, kind: 'noise' });
    const ev: NetGameEvent = { type: 'loud_noise', x, y, z, reason, notifyAll };
    if (notifyAll) {
      this.emitToAll(ev);
    } else {
      this.emitToKiller(ev);
    }
  }

  // =========================================================================
  // FIXED-TIMESTEP SERVER SIMULATION STEP (30 Hz)
  // =========================================================================
  step(dt: number): void {
    if (this.finished) return;
    this.tickCount++;
    this.trialElapsed += dt;

    // Age tracking hints (used by server AI Killer Bot)
    for (let i = this.trackingHints.length - 1; i >= 0; i--) {
      this.trackingHints[i].age += dt;
      if (this.trackingHints[i].age > 9.5) {
        this.trackingHints.splice(i, 1);
      }
    }

    // Reset per-tick transient fields
    for (const g of this.map.generators) {
      g.activeRepairers = 0;
    }
    for (const s of this.survivors) {
      s.activityLabel = '';
      s.activeAction = null;
      s.promptTitle = null;
      s.promptSub = null;
      s.prevRepairingGenId = s.repairingGenId;
      s.prevHealingTargetId = s.healingTargetId;
      s.repairingGenId = null;
      s.healingTargetId = null;
      s.beingHealedThisTick = false;
    }
    this.killer.activeAction = null;
    this.killer.promptTitle = null;
    this.killer.promptSub = null;

    const assignedRescuerId = this.pickDesignatedBotRescuer();
    const botCtx: BotWorldContext = {
      map: this.map,
      collision: this.collision,
      nav: this.nav,
      survivors: this.survivors as unknown as CharacterActor[],
      killer: this.killer as unknown as CharacterActor,
      gensCompleted: this.gensCompleted,
      gatesPowered: this.gatesPowered,
      openHatch: this.activeHatch && this.activeHatch.state === 'open' ? this.activeHatch : null,
      egcActive: this.egcActive,
      trackingHints: this.trackingHints,
      difficulty: this.difficulty,
      assignedRescuerId,
      bearTraps: this.bearTraps as unknown as BearTrapEntity[],
    };

    // 1. Step all 4 Survivors (Human or Bot Backfill)
    for (const surv of this.survivors) {
      this.updateActorTimers(dt, surv);
      if (!surv.isPlayableOnMap()) continue;

      if (surv.isBot) {
        let brain = this.survivorBots.get(surv.id);
        if (!brain) {
          brain = new SurvivorBotAI();
          this.survivorBots.set(surv.id, brain);
        }
        const intent = brain.update(dt, surv as unknown as CharacterActor, botCtx, (genId, gx, gz) => {
          const gen = this.map.generators.find((g) => g.id === genId);
          if (gen && gen.state === 'incomplete') {
            gen.progress = Math.max(0, gen.progress - 0.07);
          }
          this.emitToAll({ type: 'gen_sparks', x: gx, y: 1.32, z: gz, count: 18, explosion: true });
          this.emitToAll({ type: 'sfx', kind: 'explosion', x: gx, y: 1.4, z: gz, atten: 0.9 });
          this.emitLoudNoise(gx, 1.5, gz, 'บอทพลาด Skill Check!', false);
        });
        this.applySurvivorIntent(dt, surv, intent);
      } else {
        const intent = this.convertInputToIntent(surv.latestInput, surv);
        this.applySurvivorIntent(dt, surv, intent);
      }
    }

    // 1.5. Sloppy Butcher Hemorrhage (ONLY regress when Survivor is NOT actively being healed!)
    for (const surv of this.survivors) {
      if (surv.mangledTimer > 0 && !surv.beingHealedThisTick) {
        if (surv.healProgress > 0) {
          surv.healProgress = Math.max(0, surv.healProgress - dt * 0.025);
        }
        if (surv.selfHealProgress > 0) {
          surv.selfHealProgress = Math.max(0, surv.selfHealProgress - dt * 0.025);
        }
      }
    }

    // 2. Step Killer (Human or Bot Backfill)
    this.updateActorTimers(dt, this.killer);
    if (this.killer.isBot) {
      const intent = this.killerBot.update(dt, this.killer as unknown as CharacterActor, botCtx);
      this.applyKillerIntent(dt, this.killer, intent);
    } else {
      const intent = this.convertInputToIntent(this.killer.latestInput, this.killer);
      this.applyKillerIntent(dt, this.killer, intent);
    }

    // 3. Soft survivor separation
    this.resolveSoftSurvivorSeparation(dt);

    // 4. World Systems, Chase/Bloodlust, Skill Checks, Prompts & Match End
    this.updateWorldSystems(dt);
    this.updateChaseAndBloodlust(dt);
    this.updateSkillChecks(dt);

    for (const surv of this.survivors) {
      if (!surv.isBot) this.computeActorPrompt(surv);
    }
    if (!this.killer.isBot) {
      this.computeActorPrompt(this.killer);
    }

    this.checkMatchEnd();
  }

  private convertInputToIntent(inp: NetInputPacket, actor: ServerActor): BotIntent {
    const sinY = Math.sin(actor.yaw);
    const cosY = Math.cos(actor.yaw);
    const forwardX = -sinY;
    const forwardZ = -cosY;
    const rightX = cosY;
    const rightZ = -sinY;

    let mx = forwardX * inp.moveForward + rightX * inp.moveRight;
    let mz = forwardZ * inp.moveForward + rightZ * inp.moveRight;
    const mag = Math.hypot(mx, mz);
    if (mag > 0.01) {
      mx /= mag;
      mz /= mag;
    }

    return {
      moveX: mx,
      moveZ: mz,
      sprint: inp.sprint,
      crouch: inp.crouch,
      interact: inp.interact,
      secondary: inp.secondary,
      useItem: inp.useItem,
      attack: inp.attack,
    };
  }

  // =========================================================================
  // DISCRETE ACTIONS (SPACE / E / Q DEAD HARD)
  // =========================================================================
  private handleActorSpacePress(actor: ServerActor): void {
    if (actor.role === 'survivor' && actor.health === 'hooked' && actor.sacrificeTimer <= 0 && actor.antiCampProgress >= 1) {
      this.performSelfUnhook(actor, false);
      return;
    }
    if (actor.skillCheck && actor.skillCheck.triggerSpace()) {
      return;
    }
    if (actor.role === 'survivor' && actor.isPlayableOnMap()) {
      if (this.trySurvivorHatchEscape(actor)) return;
      this.trySurvivorSecondaryAction(actor, Boolean(actor.latestInput.sprint));
    } else if (actor.role === 'killer') {
      this.tryKillerContextAction(actor);
    }
  }

  private handleActorKeyEPress(actor: ServerActor): void {
    if (actor.role === 'survivor' && actor.health === 'hooked' && actor.sacrificeTimer <= 0 && actor.antiCampProgress >= 1) {
      this.performSelfUnhook(actor, false);
      return;
    }
    if (actor.role === 'survivor' && actor.isPlayableOnMap()) {
      this.trySurvivorHatchEscape(actor);
      return;
    }
    if (actor.role === 'killer') {
      this.tryKillerContextAction(actor);
    }
  }

  private handleActorAbilityPress(actor: ServerActor): void {
    if (actor.role !== 'survivor' || !actor.isPlayableOnMap()) return;
    if (!actor.hasPerk('dead_hard')) return;
    if (actor.health !== 'injured' || actor.stance !== 'sprint' || actor.exhaustedTimer > 0 || actor.isBusy()) {
      if (actor.exhaustedTimer > 0) {
        this.emitToastTo(actor, `⏳ Last Stand ยังติดสถานะ Exhausted (${Math.ceil(actor.exhaustedTimer)} วิ)`, 1.6);
      } else if (actor.health !== 'injured') {
        this.emitToastTo(actor, '🛡️ Last Stand ใช้ได้เฉพาะขณะบาดเจ็บ (Injured) และกำลังวิ่งเท่านั้น', 1.8);
      }
      return;
    }

    actor.enduranceTimer = 0.55;
    actor.exhaustedTimer = this.getExhaustedDuration(actor, 'dead_hard');
    this.emitToClient(actor.ownerClientId, { type: 'sfx', kind: 'dead_hard' });
    this.emitToastTo(actor, '🛡️ LAST STAND! สถานะ Endurance 0.55 วิ — รับการฟันแทนการล้ม!', 1.8);
  }

  private handleSkillCheckOutcome(
    actor: ServerActor,
    kind: 'generator' | 'heal' | 'struggle',
    outcome: 'great' | 'good' | 'miss',
  ): void {
    this.emitToClient(actor.ownerClientId, { type: 'sfx', kind: 'skillcheck_result', str: outcome });

    const genId = actor.repairingGenId ?? actor.prevRepairingGenId;
    const healId = actor.healingTargetId ?? actor.prevHealingTargetId;

    if (kind === 'generator' && genId) {
      const gen = this.map.generators.find((g) => g.id === genId);
      if (!gen || gen.state !== 'incomplete') return;
      if (outcome === 'great') {
        gen.progress = Math.min(1, gen.progress + 0.05);
        this.awardBP(actor, 'objectives', 300, 'Great Skill Check');
        this.emitToastTo(actor, '⚡ Great Skill Check! (+5% ความคืบหน้า)', 1.5);
      } else if (outcome === 'good') {
        this.awardBP(actor, 'objectives', 50, 'Good Skill Check');
      } else {
        gen.progress = Math.max(0, gen.progress - 0.08);
        this.emitToAll({ type: 'gen_sparks', x: gen.position.x, y: 1.32, z: gen.position.z, count: 22, explosion: true });
        // SpatialAudio.playSkillCheckResult('miss') already plays explosion locally for the triggering client
        this.emitToOthers(actor.ownerClientId, { type: 'sfx', kind: 'explosion', x: gen.position.x, y: 1.4, z: gen.position.z, atten: 0.9 });
        this.emitLoudNoise(gen.position.x, 1.5, gen.position.z, 'พลาด Skill Check!', false);
        this.emitToastTo(actor, '💥 พลาด Skill Check! Generator ระเบิดและแจ้งเตือนตำแหน่งให้ Killer', 2.4);
      }
    } else if (kind === 'heal' && healId) {
      const ally = this.survivors.find((s) => s.id === healId);
      if (!ally) return;
      if (ally.health === 'dying') {
        if (outcome === 'great') {
          ally.recoverProgress = Math.min(1, ally.recoverProgress + 0.08);
          this.awardBP(actor, 'altruism', 250, 'Great Heal Skill Check');
        } else if (outcome === 'good') {
          this.awardBP(actor, 'altruism', 50, 'Good Heal Skill Check');
        } else {
          ally.recoverProgress = Math.max(0, ally.recoverProgress - 0.1);
          this.emitLoudNoise(ally.position.x, 1.2, ally.position.z, 'พลาด Skill Check รักษา!', false);
        }
      } else {
        if (outcome === 'great') {
          ally.healProgress = Math.min(1, ally.healProgress + 0.06);
          this.awardBP(actor, 'altruism', 250, 'Great Heal Skill Check');
        } else if (outcome === 'good') {
          this.awardBP(actor, 'altruism', 50, 'Good Heal Skill Check');
        } else {
          ally.healProgress = Math.max(0, ally.healProgress - 0.1);
          this.emitLoudNoise(ally.position.x, 1.2, ally.position.z, 'พลาด Skill Check รักษา!', false);
        }
      }
    } else if (kind === 'struggle' && actor.health === 'hooked' && actor.sacrificeTimer <= 0) {
      if (outcome === 'good' || outcome === 'great') {
        this.emitToAll({ type: 'entity_claw_impulse', actorId: actor.id, isStab: false });
        this.awardBP(actor, 'survival', outcome === 'great' ? 150 : 100, 'Struggle ดันกรงเล็บ The Eclipse');
      } else {
        actor.hookStageTimer = Math.max(0, actor.hookStageTimer - 8);
        this.emitToAll({ type: 'entity_claw_impulse', actorId: actor.id, isStab: true });
        this.emitToAll({ type: 'sfx', kind: 'entity_stab', x: actor.position.x, y: 2.2, z: actor.position.z });
        this.emitToAll({ type: 'sfx', kind: 'scream', x: actor.position.x, y: 2.2, z: actor.position.z, atten: 0.85, flag: false });
        this.emitToAll({ type: 'blood_spray', x: actor.position.x, y: 2.1, z: actor.position.z, count: 12 });
        this.emitToastTo(actor, '🕷️ พลาด Struggle! กรงเล็บแห่ง The Eclipse แทงลงมา (-8 วินาที)', 1.9);
      }
    }
  }

  // =========================================================================
  // ACTOR TIMERS & LOCKED ACTIONS
  // =========================================================================
  private updateActorTimers(dt: number, actor: ServerActor): void {
    if (actor.hitSpeedBoostTimer > 0) actor.hitSpeedBoostTimer = Math.max(0, actor.hitSpeedBoostTimer - dt);
    if (actor.sprintBoostTimer > 0 && !actor.vaultMotion) actor.sprintBoostTimer = Math.max(0, actor.sprintBoostTimer - dt);
    if (actor.enduranceTimer > 0) actor.enduranceTimer = Math.max(0, actor.enduranceTimer - dt);
    if (actor.mangledTimer > 0) actor.mangledTimer = Math.max(0, actor.mangledTimer - dt);
    if (actor.blindTimer > 0) actor.blindTimer = Math.max(0, actor.blindTimer - dt);
    if (actor.blindProgress > 0 && actor.blindTimer <= 0) {
      actor.blindProgress = Math.max(0, actor.blindProgress - dt * 0.65);
    }
    if (actor.exhaustedTimer > 0 && actor.stance !== 'sprint') {
      actor.exhaustedTimer = Math.max(0, actor.exhaustedTimer - dt);
    }

    if (actor.attackCooldownTimer > 0) actor.attackCooldownTimer = Math.max(0, actor.attackCooldownTimer - dt);
    if (actor.stunTimer > 0) actor.stunTimer = Math.max(0, actor.stunTimer - dt);
    if (actor.palletDropAnimTimer > 0) actor.palletDropAnimTimer = Math.max(0, actor.palletDropAnimTimer - dt);
    if (actor.uncloakBoostTimer > 0) actor.uncloakBoostTimer = Math.max(0, actor.uncloakBoostTimer - dt);
    if (actor.trapperHasteTimer > 0) actor.trapperHasteTimer = Math.max(0, actor.trapperHasteTimer - dt);
    if (actor.hatchetCooldown > 0) actor.hatchetCooldown = Math.max(0, actor.hatchetCooldown - dt);
    if (actor.chainsawBumpTimer > 0) actor.chainsawBumpTimer = Math.max(0, actor.chainsawBumpTimer - dt);
    if (actor.powerCooldownTimer > 0) {
      actor.powerCooldownTimer = Math.max(0, actor.powerCooldownTimer - dt);
      if (actor.powerCooldownTimer <= 0) {
        actor.powerCooldownKind = 'none';
      }
    }
    if (actor.chainsawOverdriveGraceTimer > 0) {
      actor.chainsawOverdriveGraceTimer = Math.max(0, actor.chainsawOverdriveGraceTimer - dt);
    }
    if (actor.role === 'killer' && this.trapBlockToastTimer > 0) {
      this.trapBlockToastTimer = Math.max(0, this.trapBlockToastTimer - dt);
    }
    if (actor.role === 'killer') {
      for (const trap of this.bearTraps) {
        if (trap.armedGraceTimer && trap.armedGraceTimer > 0) {
          trap.armedGraceTimer = Math.max(0, trap.armedGraceTimer - dt);
        }
      }
    }

    // Authoritative Server: The Pale Matron (Nurse) Blink travel, Chain Blink window, Fatigue & Charge regen!
    if (actor.role === 'killer' && actor.killerId === 'nurse') {
      if (actor.blinkFatigueTimer > 0) {
        actor.blinkFatigueTimer = Math.max(0, actor.blinkFatigueTimer - dt);
        if (actor.blinkFatigueTimer <= 0) {
          actor.blinkUsedCount = 0;
          actor.blinkSwungInChain = false;
          actor.blinkChainTimer = 0;
        }
      } else if (actor.blinkTraveling) {
        actor.blinkTravelTimer = Math.max(0, actor.blinkTravelTimer - dt);
        const rawT = 1 - actor.blinkTravelTimer / Math.max(0.05, actor.blinkTravelDuration);
        const eased = 1 - Math.pow(1 - Math.min(1, rawT), 2);
        actor.position.x = actor.blinkStartPos.x + (actor.blinkTargetPos.x - actor.blinkStartPos.x) * eased;
        actor.position.z = actor.blinkStartPos.z + (actor.blinkTargetPos.z - actor.blinkStartPos.z) * eased;
        actor.position.y = 0;
        actor.speed = NURSE_BLINK_CONFIG.BLINK_TRAVEL_SPEED;
        actor.setAnimState('power_sprint');

        if (actor.blinkTravelTimer <= 0) {
          actor.position.set(actor.blinkTargetPos.x, 0, actor.blinkTargetPos.z);
          actor.blinkTraveling = false;
          actor.blinkUsedCount += 1;
          actor.blinkChainTimer =
            actor.blinkUsedCount >= 2
              ? NURSE_BLINK_CONFIG.POST_SECOND_BLINK_WINDOW
              : NURSE_BLINK_CONFIG.CHAIN_WINDOW_SECONDS;
          this.emitToAll({
            type: 'cloak_smoke',
            x: actor.position.x,
            y: 1.0,
            z: actor.position.z,
            uncloaking: true,
            count: 14,
          });
        }
      } else if (actor.blinkChainTimer > 0 && !actor.blinkCharging && actor.attackLungeTimer <= 0) {
        actor.blinkChainTimer = Math.max(0, actor.blinkChainTimer - dt);
        if (actor.blinkChainTimer <= 0) {
          const fatDur = computeNurseFatigueDuration(actor.blinkUsedCount, actor.blinkSwungInChain);
          actor.blinkFatigueDuration = fatDur;
          actor.blinkFatigueTimer = fatDur;
          this.emitToAll({
            type: 'sfx',
            kind: 'nurse_fatigue',
            x: actor.position.x,
            y: 1.5,
            z: actor.position.z,
          });
        }
      } else if (!actor.blinkCharging && actor.blinkUsedCount === 0 && actor.blinkCharges < actor.blinkMaxCharges) {
        actor.blinkRechargeTimer += dt;
        if (actor.blinkRechargeTimer >= NURSE_BLINK_CONFIG.RECHARGE_SECONDS) {
          actor.blinkRechargeTimer = 0;
          actor.blinkCharges = Math.min(actor.blinkMaxCharges, actor.blinkCharges + 1);
        }
      }
    }

    if (actor.overdriveTimer > 0) {
      actor.overdriveTimer = Math.max(0, actor.overdriveTimer - dt);
      if (actor.overdriveTimer <= 0) {
        actor.overdriveCharge = 0;
        this.emitToastTo(actor, '⛓️ สถานะ Overdrive สิ้นสุดลงแล้ว', 1.8);
      }
    } else if (
      actor.overdriveCharge > 0 &&
      actor.chainsawOverdriveGraceTimer <= 0 &&
      !actor.chainsawSprinting &&
      actor.chainsawCharge <= 0.02
    ) {
      actor.overdriveCharge = Math.max(0, actor.overdriveCharge - dt * HILLBILLY_POWER_CONFIG.OVERDRIVE_DECAY_RATE);
    }

    actor.flashlightActive = false;
    actor.mapChanneling = false;
    actor.keyChanneling = false;

    if (actor.vaultMotion) {
      actor.vaultMotion.elapsed += dt;
      const t = Math.min(1, actor.vaultMotion.elapsed / actor.vaultMotion.duration);
      actor.position.lerpVectors(actor.vaultMotion.startPos, actor.vaultMotion.endPos, t);
      actor.position.y = Math.sin(t * Math.PI) * 0.45;
      actor.setAnimState('vault');
      if (t >= 1) {
        actor.position.y = 0;
        actor.vaultMotion = null;
        this.collision.resolveMovement(
          actor.position,
          actor.role === 'killer' ? GAME_CONFIG.KILLER_RADIUS : GAME_CONFIG.SURVIVOR_RADIUS,
          actor.role === 'killer' ? GAME_CONFIG.KILLER_HEIGHT : GAME_CONFIG.SURVIVOR_HEIGHT,
        );
      }
      return;
    }

    if (actor.actionLockTimer > 0) {
      actor.actionLockTimer -= dt;
      if (actor.actionLockTimer <= 0) {
        this.completeLockedAction(actor);
      }
    }

    if (actor.role === 'killer' && actor.attackLungeTimer > 0) {
      actor.attackLungeTimer -= dt;
      const dx = Math.sin(actor.facingYaw);
      const dz = Math.cos(actor.facingYaw);
      actor.position.x += dx * GAME_CONFIG.KILLER_LUNGE_SPEED * dt;
      actor.position.z += dz * GAME_CONFIG.KILLER_LUNGE_SPEED * dt;
      this.collision.resolveMovement(actor.position, GAME_CONFIG.KILLER_RADIUS, GAME_CONFIG.KILLER_HEIGHT);

      if (this.tryResolveKillerMeleeHit(actor)) {
        actor.attackLungeTimer = 0;
        if (actor.killerId === 'nurse' && actor.blinkUsedCount > 0) {
          actor.attackCooldownTimer = 0;
          const fatDur = computeNurseFatigueDuration(actor.blinkUsedCount, true);
          actor.blinkFatigueDuration = fatDur;
          actor.blinkFatigueTimer = fatDur;
          actor.blinkChainTimer = 0;
          this.emitToAll({ type: 'sfx', kind: 'nurse_fatigue', x: actor.position.x, y: 1.5, z: actor.position.z });
        } else {
          actor.attackCooldownTimer = GAME_CONFIG.ATTACK_HIT_COOLDOWN;
        }
      } else if (actor.attackLungeTimer <= 0) {
        if (actor.killerId === 'nurse' && actor.blinkUsedCount > 0) {
          actor.attackCooldownTimer = 0;
          const fatDur = computeNurseFatigueDuration(actor.blinkUsedCount, true);
          actor.blinkFatigueDuration = fatDur;
          actor.blinkFatigueTimer = fatDur;
          actor.blinkChainTimer = 0;
          this.emitToAll({ type: 'sfx', kind: 'nurse_fatigue', x: actor.position.x, y: 1.5, z: actor.position.z });
        } else {
          actor.attackCooldownTimer = GAME_CONFIG.ATTACK_MISS_COOLDOWN;
        }
      }
    }
  }

  private completeLockedAction(actor: ServerActor): void {
    const kind = actor.actionLockKind;
    const targetId = actor.actionLockTargetId;
    actor.actionLockKind = 'none';
    actor.actionLockTargetId = null;

    if (kind === 'break_pallet' && targetId) {
      const pal = this.map.pallets.find((p) => p.id === targetId);
      if (pal && pal.state === 'dropped') {
        pal.state = 'broken';
        if (pal.colliderId) this.collision.setBoxEnabled(pal.colliderId, false);
        this.emitToAll({ type: 'wood_splinters', x: pal.position.x, y: 0.72, z: pal.position.z, count: 16 });
        this.emitToAll({ type: 'sfx', kind: 'pallet_slam', x: pal.position.x, y: 0.7, z: pal.position.z, flag: false });
        this.killer.bloodlustTier = 0;
        this.killer.chaseDuration = 0;
        this.awardBP(actor, 'brutality', 150, 'พัง Pallet');
      }
    } else if (kind === 'kick_gen' && targetId) {
      const gen = this.map.generators.find((g) => g.id === targetId);
      if (gen && gen.state === 'incomplete') {
        gen.progress = Math.max(0, gen.progress - GAME_CONFIG.GENERATOR_KICK_INSTANT_REGRESS);
        gen.regressing = true;
        this.emitToAll({ type: 'gen_sparks', x: gen.position.x, y: 1.32, z: gen.position.z, count: 18, explosion: true });
        this.emitToAll({ type: 'sfx', kind: 'explosion', x: gen.position.x, y: 1.3, z: gen.position.z, atten: 0.55 });
        this.awardBP(actor, 'brutality', 150, 'เตะทำลาย Generator');
      }
    } else if (kind === 'pickup' && targetId) {
      const surv = this.survivors.find((s) => s.id === targetId);
      if (surv && surv.health === 'dying' && !surv.carriedByKiller) {
        surv.carriedByKiller = true;
        surv.wiggleProgress = 0;
        actor.carryingSurvivorId = surv.id;
        this.emitToastTo(surv, 'ถูก Killer อุ้มแล้ว! กด [E / คลิกซ้าย] ค้างไว้เพื่อดิ้น (Wiggle)', 3.0);
      }
    } else if (kind === 'hook' && targetId) {
      const hook = this.map.hooks.find((h) => h.id === targetId);
      const surv = this.survivors.find((s) => s.id === actor.carryingSurvivorId);
      if (hook && hook.state === 'ready' && surv) {
        this.placeSurvivorOnHook(surv, hook);
        actor.carryingSurvivorId = null;
      }
    } else if (kind === 'unhook' && targetId) {
      if (actor.health !== 'healthy' && actor.health !== 'injured') return;
      const surv = this.survivors.find((s) => s.id === targetId);
      if (surv && surv.health === 'hooked' && surv.sacrificeTimer <= 0) {
        const hook = this.map.hooks.find((h) => h.id === surv.hookedOnId);
        if (hook) {
          hook.state = 'ready';
          hook.occupantId = null;
        }
        surv.health = 'injured';
        surv.hookedOnId = null;
        surv.hookAttemptProgress = 0;
        surv.antiCampProgress = 0;
        surv.enduranceTimer = GAME_CONFIG.UNHOOK_ENDURANCE_DURATION;
        surv.hitSpeedBoostTimer = 1.1;
        surv.position.set(actor.position.x, 0, actor.position.z);
        this.collision.resolveMovement(surv.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
        this.emitToAll({ type: 'sfx', kind: 'unhook_lift', x: surv.position.x, y: 2.1, z: surv.position.z });
        this.emitLoudNoise(surv.position.x, 2.0, surv.position.z, `${surv.name} ถูกช่วยลงจากตะขอ!`, true);
        this.awardBP(actor, 'altruism', 1500, 'ช่วยเพื่อนลงจากตะขอ (Unhook)');
        this.emitToastAll(`🤝 ${actor.name} ช่วย ${surv.name} ลงจากตะขอแล้ว! (+Endurance 5 วิ)`, 2.6);
      }
    } else if (kind === 'reload_hatchets') {
      actor.hatchets = actor.hatchetMax;
      this.emitToAll({ type: 'sfx', kind: 'bear_trap_set', x: actor.position.x, y: 1.3, z: actor.position.z, atten: 0.85 });
      this.emitToastTo(actor, `🪓 เติมขวานขว้าง (Hunting Hatchets) ครบ ${actor.hatchetMax}/${actor.hatchetMax} เล่มแล้ว!`, 2.2);
    } else if (kind === 'pickup_trap' && targetId) {
      const trap = this.bearTraps.find((t) => t.id === targetId);
      if (trap && trap.state === 'disarmed' && actor.trapsCarried < 2) {
        trap.state = 'carried';
        actor.trapsCarried += 1;
        this.emitToAll({ type: 'sfx', kind: 'bear_trap_set', x: actor.position.x, y: 0.4, z: actor.position.z, atten: 0.85 });
        this.emitToastTo(actor, `🪤 เก็บกับดักหมีแล้ว (${actor.trapsCarried}/2 ชิ้นในมือ)`, 1.8);
      }
    } else if (kind === 'grab_trapped' && targetId) {
      const surv = this.survivors.find((s) => s.id === targetId);
      if (surv && surv.trappedInId) {
        const trap = this.bearTraps.find((t) => t.id === surv.trappedInId);
        if (trap) {
          trap.state = 'disarmed';
          trap.trappedSurvivorId = null;
          trap.escapeProgress = 0;
        }
        surv.trappedInId = null;
        surv.health = 'dying';
        surv.selfHealProgress = 0;
        surv.healProgress = 0;
        surv.carriedByKiller = true;
        surv.wiggleProgress = 0;
        actor.carryingSurvivorId = surv.id;
        if (this.corruptRemaining > 0) this.unblockCorruptGenerators();
        this.emitToAll({ type: 'sfx', kind: 'scream', x: surv.position.x, y: 1.4, z: surv.position.z, atten: 1, flag: false });
        this.awardBP(actor, 'hunter', 600, 'ดึงเหยื่อจากกับดัก (Trap Grab)');
        this.emitToastAll(`🪤😱 The Ironjaw ยก ${surv.name} ออกจากกับดักเหล็กขึ้นบ่าทันที!`, 2.8);
      }
    } else if (kind === 'locker_grab' && targetId) {
      const lock = this.map.lockers.find((l) => l.id === targetId);
      if (lock) {
        const hiding = lock.occupantId ? this.survivors.find((s) => s.id === lock.occupantId) : null;
        lock.state = 'empty';
        lock.occupantId = null;
        lock.crowCount = 0;
        if (hiding) {
          hiding.insideLockerId = null;
          hiding.lockerTransition = null;
          hiding.lockerAfkTimer = 0;
          hiding.lockerCrowCount = 0;
          hiding.lockerCrowNoiseTimer = 0;
          hiding.health = 'dying';
          hiding.selfHealProgress = 0;
          hiding.healProgress = 0;
          hiding.carriedByKiller = true;
          hiding.wiggleProgress = 0;
          actor.carryingSurvivorId = hiding.id;
          if (this.corruptRemaining > 0) this.unblockCorruptGenerators();
          this.awardBP(actor, 'hunter', 600, 'จับเหยื่อในตู้ Locker (Grab)');
          this.emitToastAll(`😱 Killer เปิดตู้จับ ${hiding.name} ออกมาอุ้มทันที!`, 3.0);
        }
      }
    } else if (kind === 'locker' && targetId) {
      this.emitToastTo(actor, '🚪 ตู้ Locker ว่างเปล่า', 1.4);
    }
  }

  private placeSurvivorOnHook(surv: ServerActor, hook: HookEntity): void {
    surv.carriedByKiller = false;
    surv.wiggleProgress = 0;
    surv.hookAttemptProgress = 0;
    surv.antiCampProgress = 0;
    surv.hookStages += 1;
    this.totalHooks += 1;
    surv.position.set(hook.hookPoint.x, 0, hook.hookPoint.z);
    surv.facingYaw = hook.rotationY;

    this.emitToAll({ type: 'sfx', kind: 'hook_impale', x: hook.hookPoint.x, y: 2.25, z: hook.hookPoint.z });
    this.emitToAll({ type: 'sfx', kind: 'scream', x: hook.hookPoint.x, y: 2.25, z: hook.hookPoint.z, atten: 1, flag: true });
    this.emitToAll({ type: 'blood_spray', x: hook.hookPoint.x, y: 2.2, z: hook.hookPoint.z, count: 20 });
    this.emitToAll({ type: 'blood_pool', x: hook.hookPoint.x, z: hook.hookPoint.z });
    this.emitToAll({ type: 'hook_bubble', x: hook.position.x, y: 2.4, z: hook.position.z });

    // Trigger Barbecue & Chilli on ALL hooks (including Stage 3 sacrifice hooks!)
    if (this.killer.hasPerk('barbecue_and_chilli')) {
      this.bbqRevealIds.clear();
      for (const other of this.survivors) {
        if (other.id === surv.id || !other.isPlayableOnMap() || other.insideLockerId) continue;
        const d = Math.hypot(other.position.x - hook.position.x, other.position.z - hook.position.z);
        if (d > 28) {
          this.bbqRevealIds.add(other.id);
        }
      }
      if (this.bbqRevealIds.size > 0) {
        const tier = this.killer.getPerkTier('barbecue_and_chilli');
        const bbqDur = tier === 3 ? 6.0 : tier === 2 ? 5.0 : 4.0;
        this.bbqAuraTimer = bbqDur;
        this.emitToastTo(
          this.killer,
          `🌶️ Hunter's Mark ตรวจพบ Survivor ไกลกว่า 28m จำนวน ${this.bbqRevealIds.size} คน (${bbqDur} วิ)!`,
          2.6,
        );
      }
    }

    if (surv.hookStages >= 3) {
      this.beginEntitySacrificeAscension(surv, hook, true);
      return;
    }

    surv.health = 'hooked';
    surv.hookedOnId = hook.id;
    surv.sacrificeTimer = 0;
    surv.hookStageTimer = GAME_CONFIG.HOOK_STAGE_DURATION_SECONDS;
    hook.state = 'occupied';
    hook.occupantId = surv.id;

    if (surv.hookStages === 2) {
      this.emitToAll({ type: 'sfx', kind: 'entity_stage2', x: hook.hookPoint.x, y: 2.3, z: hook.hookPoint.z });
    }

    this.awardBP(this.killer, 'sacrifice', 500, 'แขวนเหยื่อบน Hook');
    this.emitLoudNoise(hook.position.x, 2.4, hook.position.z, `${surv.name} ถูกแขวนบนตะขอ (Stage ${surv.hookStages})!`, true);
    this.emitToastAll(
      surv.hookStages === 2
        ? `🕷️ ${surv.name} ถูกแขวนครั้งที่ 2 (Stage 2) — The Eclipse ปรากฏตัวเหนือตะขอ!`
        : `🪝 ${surv.name} ถูกแขวนบนตะขอ (Stage 1/3)`,
      3.0,
    );
  }

  private beginEntitySacrificeAscension(surv: ServerActor, hook: HookEntity | undefined, fromThirdHook: boolean): void {
    surv.health = 'hooked';
    surv.hookStages = 3;
    surv.hookStageTimer = 0;
    surv.hookAttemptProgress = 0;
    surv.antiCampProgress = 0;
    surv.sacrificeTimer = 0.001;
    if (hook) {
      surv.hookedOnId = hook.id;
      surv.position.set(hook.hookPoint.x, 0, hook.hookPoint.z);
      surv.facingYaw = hook.rotationY;
      hook.state = 'occupied';
      hook.occupantId = surv.id;
    }

    const sx = hook?.hookPoint.x ?? surv.position.x;
    const sz = hook?.hookPoint.z ?? surv.position.z;
    this.emitToAll({ type: 'entity_sacrifice', x: sx, z: sz });
    this.emitToAll({ type: 'blood_spray', x: sx, y: 2.2, z: sz, count: 24 });
    this.emitToAll({ type: 'sfx', kind: 'entity_roar', x: sx, y: 2.3, z: sz });
    if (!fromThirdHook) {
      this.emitToAll({ type: 'sfx', kind: 'scream', x: sx, y: 2.3, z: sz, atten: 1, flag: true });
    }
    this.awardBP(this.killer, 'sacrifice', 1000, 'สังเวยแด่ The Eclipse');
    this.emitLoudNoise(sx, 2.6, sz, `${surv.name} กำลังถูก The Eclipse สังเวย!`, true);
    this.emitToastAll(
      fromThirdHook
        ? `💀 ${surv.name} ครบ Hook Stage 3 — The Eclipse ดึงร่างขึ้นสู่ท้องฟ้า!`
        : `💀 ${surv.name} หมดเวลาบนตะขอ — The Eclipse ดึงร่างสังเวยขึ้นสู่ท้องฟ้า!`,
      3.6,
    );
  }

  // =========================================================================
  // SURVIVOR SIMULATION
  // =========================================================================
  private applySurvivorIntent(dt: number, surv: ServerActor, intent: BotIntent): void {
    if (surv.isBusy()) {
      if (surv.actionLockKind === 'unhook' && surv.actionLockTimer > 0) {
        const target = this.survivors.find((s) => s.id === surv.actionLockTargetId);
        surv.activityLabel = 'ช่วยเพื่อน';
        surv.setAnimState('heal');
        surv.activeAction = {
          label: `กำลังช่วย ${target?.name ?? 'เพื่อน'} ลงจากตะขอ...`,
          progress: Math.max(0, Math.min(1, 1 - surv.actionLockTimer / Math.max(0.1, surv.actionLockTotalDuration))),
        };
      }
      return;
    }

    // 1. Hooked -> Stage 1 (4% Kobe + Anti-Camp), Stage 2 (Entity Claws + Struggle), Stage 3 (4.2s Entity Ascension!)
    if (surv.health === 'hooked') {
      surv.speed = 0;
      surv.setAnimState('hooked');
      const hook = this.map.hooks.find((h) => h.id === surv.hookedOnId);

      if (surv.sacrificeTimer > 0) {
        surv.activityLabel = 'กำลังถูกสังเวย';
        surv.sacrificeTimer += dt;
        const ascT = Math.max(0, (surv.sacrificeTimer - 0.95) / 3.25);
        surv.position.y = ascT * ascT * 8.4;
        if (surv.sacrificeTimer >= 4.2) {
          surv.health = 'sacrificed';
          surv.hookedOnId = null;
          surv.sacrificeTimer = 0;
          surv.position.y = 0;
          if (hook) {
            hook.state = 'consumed';
            hook.occupantId = null;
            this.emitToAll({ type: 'wood_splinters', x: hook.position.x, y: 2.0, z: hook.position.z, count: 12 });
            this.emitToAll({ type: 'sfx', kind: 'hook_sabotage', x: hook.position.x, y: 2.0, z: hook.position.z });
          }
        }
        return;
      }

      if (hook) {
        surv.position.set(hook.hookPoint.x, 0, hook.hookPoint.z);
        surv.facingYaw = hook.rotationY;
      }
      surv.bloodTimer -= dt;
      if (surv.bloodTimer <= 0) {
        surv.bloodTimer = 2.6;
        this.emitToAll({ type: 'blood_spray', x: surv.position.x, y: 2.05, z: surv.position.z, count: 3 });
        this.emitToAll({ type: 'blood_pool', x: surv.position.x, z: surv.position.z });
      }
      surv.activityLabel = `ถูกแขวน (Stage ${surv.hookStages})`;

      if (!this.gatesPowered) {
        const dKiller = Math.hypot(surv.position.x - this.killer.position.x, surv.position.z - this.killer.position.z);
        const allyNearHook = this.survivors.some(
          (other) =>
            other.id !== surv.id &&
            (other.health === 'healthy' || other.health === 'injured') &&
            Math.hypot(other.position.x - surv.position.x, other.position.z - surv.position.z) <= GAME_CONFIG.ANTICAMP_RADIUS,
        );
        if (dKiller <= GAME_CONFIG.ANTICAMP_RADIUS && !allyNearHook) {
          const fillRate = dKiller <= 4.5 ? GAME_CONFIG.ANTICAMP_FILL_RATE_CLOSE : GAME_CONFIG.ANTICAMP_FILL_RATE_MID;
          surv.antiCampProgress = Math.min(1, surv.antiCampProgress + fillRate * dt);
        } else {
          surv.antiCampProgress = Math.max(0, surv.antiCampProgress - GAME_CONFIG.ANTICAMP_DECAY_RATE * dt);
        }

        if (surv.isBot && surv.antiCampProgress >= 1) {
          this.performSelfUnhook(surv, false);
          return;
        }
      } else {
        surv.antiCampProgress = 0;
      }

      if (surv.hookStages === 1 && !surv.isBot && surv.antiCampProgress < 1) {
        if (intent.interact) {
          const started = surv.hookAttemptProgress <= 0.01;
          surv.hookAttemptProgress = Math.min(1, surv.hookAttemptProgress + dt / 1.4);
          if (started) {
            this.emitToAll({ type: 'sfx', kind: 'hook_strain', x: surv.position.x, y: 2.2, z: surv.position.z, flag: false });
          }
          surv.activeAction = {
            label: '🪝 กำลังพยายามดึงตัวเองหลุดจากตะขอ (โอกาส 4% — พลาดเสีย 20 วิ)',
            progress: surv.hookAttemptProgress,
          };
          if (surv.hookAttemptProgress >= 1) {
            surv.hookAttemptProgress = 0;
            if (Math.random() < 0.04) {
              this.performSelfUnhook(surv, true);
              return;
            }
            surv.hookStageTimer = Math.max(0.1, surv.hookStageTimer - 20);
            this.emitToAll({ type: 'sfx', kind: 'hook_strain', x: surv.position.x, y: 2.2, z: surv.position.z, flag: true });
            this.emitToAll({ type: 'sfx', kind: 'scream', x: surv.position.x, y: 2.2, z: surv.position.z, atten: 0.8, flag: false });
            this.emitToAll({ type: 'blood_spray', x: surv.position.x, y: 2.1, z: surv.position.z, count: 10 });
            this.emitToastTo(surv, '🩸 ดึงตัวเองหลุดไม่สำเร็จ! (-20 วินาที — ระวังเข้าสู่ระยะ The Eclipse)', 2.4);
          }
        } else {
          surv.hookAttemptProgress = Math.max(0, surv.hookAttemptProgress - dt * 2.5);
        }
      } else {
        surv.hookAttemptProgress = 0;
      }

      surv.hookStageTimer -= dt;
      if (surv.hookStageTimer <= 0) {
        if (surv.hookStages === 1) {
          surv.hookStages = 2;
          surv.hookStageTimer = GAME_CONFIG.HOOK_STAGE_DURATION_SECONDS;
          surv.hookAttemptProgress = 0;
          this.emitToAll({ type: 'entity_claw_impulse', actorId: surv.id, isStab: true });
          this.emitToAll({ type: 'sfx', kind: 'entity_stage2', x: surv.position.x, y: 2.3, z: surv.position.z });
          this.emitToAll({ type: 'sfx', kind: 'scream', x: surv.position.x, y: 2.2, z: surv.position.z, atten: 0.9, flag: false });
          this.emitToAll({ type: 'blood_spray', x: surv.position.x, y: 2.15, z: surv.position.z, count: 12 });
          this.awardBP(this.killer, 'sacrifice', 300, 'The Eclipse ปรากฏตัว (Stage 2)');
          this.emitToastAll(`🕷️ THE ECLIPSE ปรากฏตัว! ${surv.name} เข้าสู่ Hook Stage 2 — กด [Space] สู้กรงเล็บ!`, 3.0);
        } else {
          this.beginEntitySacrificeAscension(surv, hook, false);
        }
      }
      return;
    }

    // 2. Carried by Killer -> Wiggle
    if (surv.carriedByKiller) {
      surv.activityLabel = 'กำลังถูกอุ้ม';
      surv.setAnimState('carried');
      const sideX = Math.cos(this.killer.facingYaw) * 0.44;
      const sideZ = -Math.sin(this.killer.facingYaw) * 0.44;
      surv.position.set(this.killer.position.x + sideX, 1.12, this.killer.position.z + sideZ);
      surv.facingYaw = this.killer.facingYaw + Math.PI;

      if (intent.interact || intent.secondary) {
        surv.wiggleProgress += dt / GAME_CONFIG.WIGGLE_ESCAPE_SECONDS;
        surv.activeAction = { label: 'ดิ้นให้หลุด (Wiggle)', progress: surv.wiggleProgress };
        if (surv.wiggleProgress >= 1) {
          surv.carriedByKiller = false;
          surv.health = 'injured';
          surv.wiggleProgress = 0;
          surv.position.y = 0;
          this.collision.resolveMovement(surv.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
          surv.hitSpeedBoostTimer = 1.4;
          this.killer.carryingSurvivorId = null;
          this.killer.stunTimer = GAME_CONFIG.PALLET_STUN_DURATION;
          this.emitToAll({ type: 'sfx', kind: 'pallet_slam', x: this.killer.position.x, y: 1.5, z: this.killer.position.z, flag: true });
          this.awardBP(surv, 'survival', 500, 'ดิ้นหลุดจากบ่า Killer (Wiggle)');
          this.emitToastAll(`🔥 ${surv.name} ดิ้นหลุดจากบ่า Killer สำเร็จ!`, 2.8);
        }
      }
      return;
    }

    // 3. Inside Locker (Smooth Enter/Exit/Grab choreography + Muffled Breathing + AFK Stillness Crows!)
    if (surv.insideLockerId) {
      surv.speed = 0;
      surv.inChase = false;
      surv.flashlightActive = false;
      surv.mapChanneling = false;
      surv.keyChanneling = false;

      const lock = this.map.lockers.find((l) => l.id === surv.insideLockerId);
      if (!lock) {
        surv.insideLockerId = null;
        surv.lockerTransition = null;
        return;
      }

      if (surv.lockerTransition) {
        const tr = surv.lockerTransition;
        tr.elapsed += dt;
        const t = Math.max(0, Math.min(1, tr.elapsed / Math.max(0.05, tr.duration)));
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

        if (tr.phase === 'entering') {
          surv.activityLabel = tr.fast ? 'พุ่งเข้าตู้' : 'กำลังเข้าตู้';
          surv.position.set(
            tr.startX + (tr.targetX - tr.startX) * ease,
            0,
            tr.startZ + (tr.targetZ - tr.startZ) * ease,
          );
          const intoYaw = Math.atan2(lock.position.x - tr.startX, lock.position.z - tr.startZ);
          surv.facingYaw = t < 0.55 ? intoYaw : this.lerpAngle(intoYaw, tr.targetYaw, (t - 0.55) / 0.45);
          surv.setAnimState(tr.fast ? 'run' : 'walk');
          surv.activeAction = {
            label: tr.fast ? '💨 พุ่งเข้าตู้ Locker (เสียงดัง!)' : '🚪 ค่อยๆ เข้าซ่อนในตู้ Locker...',
            progress: t,
          };
          if (t >= 1) {
            surv.position.set(tr.targetX, 0, tr.targetZ);
            surv.facingYaw = tr.targetYaw;
            surv.lockerTransition = null;
          }
        } else if (tr.phase === 'exiting') {
          surv.activityLabel = tr.fast ? 'พุ่งออกจากตู้' : 'กำลังออกจากตู้';
          surv.position.set(
            tr.startX + (tr.targetX - tr.startX) * ease,
            0,
            tr.startZ + (tr.targetZ - tr.startZ) * ease,
          );
          surv.facingYaw = tr.targetYaw;
          surv.setAnimState(tr.fast ? 'run' : 'walk');
          surv.activeAction = {
            label: tr.fast ? '💨 พุ่งออกจากตู้ Locker (เสียงดัง!)' : '🚪 ค่อยๆ ออกจากตู้ Locker...',
            progress: t,
          };
          if (t >= 1) {
            surv.position.set(tr.targetX, 0, tr.targetZ);
            this.collision.resolveMovement(surv.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
            lock.state = 'empty';
            lock.occupantId = null;
            lock.crowCount = 0;
            surv.insideLockerId = null;
            surv.lockerTransition = null;
          }
        } else if (tr.phase === 'grabbed') {
          surv.activityLabel = 'ถูกจับคาตู้!';
          const front = getLockerFrontPosition(lock, 0.35 + ease * 0.42);
          surv.position.set(front.x, 0, front.z);
          surv.facingYaw = tr.targetYaw;
          surv.setAnimState('stun');
          surv.activeAction = { label: '😱 Killer เปิดตู้เจอตัวคุณแล้ว!', progress: t };
        }
        return;
      }

      // Fully hidden behind closed locker doors
      surv.activityLabel = surv.lockerCrowCount > 0 ? `ซ่อนในตู้ (อีกา ${surv.lockerCrowCount}/3)` : 'ซ่อนในตู้';
      const inside = getLockerInsidePosition(lock);
      surv.position.set(inside.x, 0, inside.z);
      surv.facingYaw = Math.atan2(lock.frontNormal.x, lock.frontNormal.z);

      if (surv.health === 'injured') {
        surv.lockerBreathTimer -= dt;
        if (surv.lockerBreathTimer <= 0) {
          surv.lockerBreathTimer = 3.1;
          this.emitToAll({
            type: 'sfx',
            kind: 'muffled_breath',
            x: lock.position.x,
            y: 1.5,
            z: lock.position.z,
            atten: 0.5,
            sourceActorId: surv.id,
          });
        }
      }

      surv.lockerAfkTimer += dt;
      const nextCrows = computeLockerCrowCount(surv.lockerAfkTimer);
      lock.crowCount = nextCrows;
      if (nextCrows > surv.lockerCrowCount) {
        surv.lockerCrowCount = nextCrows;
        this.emitToAll({
          type: 'sfx',
          kind: 'stillness_crow',
          x: lock.position.x,
          y: 2.75,
          z: lock.position.z,
          num: nextCrows,
        });
        this.emitToastTo(
          surv,
          nextCrows >= 3
            ? '🐦 อีกา 3 ตัวบินวนเหนือตู้แล้ว! ตำแหน่งของคุณถูกแจ้งเตือนให้ Killer!'
            : `🐦 แอบในตู้นานเกินไป! อีกาจับกลุ่มบนตู้แล้ว (${nextCrows}/3) รีบออกมา!`,
          3.2,
        );
      }
      if (surv.lockerCrowCount >= 3) {
        surv.lockerCrowNoiseTimer -= dt;
        if (surv.lockerCrowNoiseTimer <= 0) {
          surv.lockerCrowNoiseTimer = GAME_CONFIG.LOCKER_CROW_NOISE_INTERVAL;
          this.emitToAll({
            type: 'sfx',
            kind: 'stillness_crow',
            x: lock.position.x,
            y: 2.75,
            z: lock.position.z,
            num: 3,
          });
          this.emitLoudNoise(lock.position.x, 2.7, lock.position.z, '🐦 อีกาแจ้งตำแหน่ง! Survivor ซ่อนในตู้นานเกินไป', false);
        }
      }

      if (intent.secondary && surv.isBot) {
        this.startExitLocker(surv, intent.sprint);
      }
      return;
    }

    // 3.5. Trapped in Bear Trap
    if (surv.trappedInId) {
      const trap = this.bearTraps.find((t) => t.id === surv.trappedInId);
      if (!trap || trap.state !== 'trapped') {
        surv.trappedInId = null;
      } else {
        surv.speed = 0;
        surv.stance = 'idle';
        surv.activityLabel = 'ติดกับดักหมี!';
        surv.position.set(trap.position.x, 0, trap.position.z);
        surv.setAnimState('stun');
        if (intent.interact) {
          trap.escapeProgress += dt / 3.2;
          surv.activeAction = { label: '🪤 กำลังแงะกับดักหมีเพื่อหลุด!', progress: Math.min(1, trap.escapeProgress) };
          if (trap.escapeProgress >= 1) {
            trap.state = 'disarmed';
            trap.trappedSurvivorId = null;
            trap.escapeProgress = 0;
            surv.trappedInId = null;
            surv.hitSpeedBoostTimer = 0.9;
            this.emitToAll({ type: 'sfx', kind: 'bear_trap_set', x: trap.position.x, y: 0.3, z: trap.position.z, atten: 0.9 });
            this.awardBP(surv, 'survival', 400, 'หลุดจากกับดักเหล็ก');
            this.emitToastAll(`🔓 ${surv.name} แงะตัวเองหลุดจากกับดักหมีสำเร็จ!`, 2.4);
          }
        }
        return;
      }
    }

    // 4. Dying (Crawling & Recover)
    if (surv.health === 'dying') {
      surv.bleedoutTimer -= dt;
      surv.bloodTimer -= dt;
      if (surv.bloodTimer <= 0) {
        surv.bloodTimer = 1.9;
        this.trackingHints.push({ x: surv.position.x, z: surv.position.z, age: 0, kind: 'blood' });
        this.emitToAll({ type: 'blood_pool', x: surv.position.x, z: surv.position.z });
      }
      if (surv.bleedoutTimer <= 0) {
        surv.health = 'sacrificed';
        this.emitToastAll(`💀 ${surv.name} เสียเลือดหมดแล้ว!`, 3.0);
        return;
      }
      if (intent.interact && this.trySurvivorHatchEscape(surv)) return;

      if (intent.interact && surv.recoverProgress < GAME_CONFIG.RECOVER_MAX_PROGRESS) {
        surv.recoverProgress = Math.min(
          GAME_CONFIG.RECOVER_MAX_PROGRESS,
          surv.recoverProgress + dt / GAME_CONFIG.RECOVER_DURATION,
        );
        surv.speed = 0;
        surv.activityLabel = 'พักฟื้น';
        surv.setAnimState('crawl');
        surv.activeAction = {
          label: 'พักฟื้นตัวเอง (Recover — สูงสุด 95%)',
          progress: surv.recoverProgress,
        };
        return;
      }

      const moving = Math.hypot(intent.moveX, intent.moveZ) > 0.05;
      if (moving) {
        const sp = GAME_CONFIG.SURVIVOR_CRAWL_SPEED;
        surv.speed = sp;
        surv.position.x += intent.moveX * sp * dt;
        surv.position.z += intent.moveZ * sp * dt;
        this.collision.resolveMovement(surv.position, GAME_CONFIG.SURVIVOR_RADIUS, 0.55);
        surv.facingYaw = this.lerpAngle(surv.facingYaw, Math.atan2(intent.moveX, intent.moveZ), Math.min(1, dt * 8));

        // Dying (crawling) survivors can escape through open Exit Gates!
        if (this.gatesPowered) {
          for (const gate of this.map.exitGates) {
            if (gate.state !== 'open') continue;
            const dx = Math.abs(surv.position.x - gate.mesh.position.x);
            const dz = Math.abs(surv.position.z - gate.mesh.position.z);
            const isSideGate = Math.abs(Math.sin(gate.rotationY)) > 0.5;
            if (dx < (isSideGate ? 1.85 : 2.55) && dz < (isSideGate ? 2.55 : 1.85)) {
              surv.health = 'escaped';
              this.awardBP(surv, 'survival', 5000, 'คลานหลบหนีผ่าน Exit Gate สำเร็จ!');
              this.emitToAll({ type: 'sfx', kind: 'gen_complete', x: gate.mesh.position.x, y: 2.0, z: gate.mesh.position.z });
              this.emitToastAll(`🏃‍♂️ ${surv.name} คลานหลบหนีออกจากแผนที่สำเร็จ!`, 3.2);
              return;
            }
          }
        }
      } else {
        surv.speed = 0;
      }
      surv.setAnimState('crawl');
      return;
    }

    // 5. Injured blood droplets
    if (surv.health === 'injured') {
      surv.bloodTimer -= dt;
      if (surv.bloodTimer <= 0) {
        surv.bloodTimer = surv.mangledTimer > 0 ? 1.05 : 2.1;
        this.trackingHints.push({ x: surv.position.x, z: surv.position.z, age: 0, kind: 'blood' });
        this.emitToAll({ type: 'blood_pool', x: surv.position.x, z: surv.position.z });
      }
    }

    // 5.5. Equipped Survivor Item Use
    if (intent.useItem && surv.equippedItem !== 'none' && surv.itemCharges > 0) {
      if (this.trySurvivorUseItem(dt, surv)) return;
    }

    // 6. Bot Secondary Action
    if (surv.isBot && intent.secondary) {
      if (this.trySurvivorSecondaryAction(surv, intent.sprint)) return;
    }

    // 7. Primary Interact
    if (intent.interact) {
      if (this.trySurvivorPrimaryInteract(dt, surv)) {
        surv.speed = 0;
        return;
      }
    }

    // 8. Normal Movement
    const isMoving = Math.hypot(intent.moveX, intent.moveZ) > 0.05;
    let speed = 0;
    let stance: MovementStance = 'idle';

    if (!isMoving) {
      stance = intent.crouch ? 'crouch' : 'idle';
    } else if (surv.hitSpeedBoostTimer > 0 || surv.sprintBoostTimer > 0) {
      stance = 'sprint';
      speed = GAME_CONFIG.SURVIVOR_HIT_BOOST_SPEED;
    } else if (intent.crouch) {
      stance = 'crouch';
      speed = GAME_CONFIG.SURVIVOR_CROUCH_SPEED;
    } else if (intent.sprint) {
      stance = 'sprint';
      if (surv.hasPerk('sprint_burst') && surv.exhaustedTimer <= 0 && surv.sprintBoostTimer <= 0) {
        surv.sprintBoostTimer = 3.0;
        surv.exhaustedTimer = this.getExhaustedDuration(surv, 'sprint_burst');
        speed = GAME_CONFIG.SURVIVOR_HIT_BOOST_SPEED;
        this.emitToClient(surv.ownerClientId, { type: 'sfx', kind: 'sprint_burst' });
        this.emitToastTo(surv, '⚡ ADRENALINE SURGE! ความเร็ว 150% นาน 3 วินาที', 1.8);
      } else {
        speed = GAME_CONFIG.SURVIVOR_SPRINT_SPEED;
      }
    } else {
      stance = 'walk';
      speed = GAME_CONFIG.SURVIVOR_WALK_SPEED;
    }

    surv.stance = stance;
    surv.speed = speed;

    if (speed > 0) {
      surv.position.x += intent.moveX * speed * dt;
      surv.position.z += intent.moveZ * speed * dt;
      this.collision.resolveMovement(
        surv.position,
        GAME_CONFIG.SURVIVOR_RADIUS,
        stance === 'crouch' ? GAME_CONFIG.SURVIVOR_CROUCH_HEIGHT : GAME_CONFIG.SURVIVOR_HEIGHT,
      );
      surv.facingYaw = this.lerpAngle(surv.facingYaw, Math.atan2(intent.moveX, intent.moveZ), Math.min(1, dt * 13));

      // Scratch Marks (sent ONLY to Killer for anti-wallhack authenticity!)
      if (stance === 'sprint') {
        surv.scratchTimer -= dt;
        if (surv.scratchTimer <= 0) {
          surv.scratchTimer = 0.42;
          this.trackingHints.push({ x: surv.position.x, z: surv.position.z, age: 0, kind: 'scratch' });
          this.emitToKiller({ type: 'scratch_mark', x: surv.position.x, z: surv.position.z });
        }
      }

      // Spatial Footsteps
      const stride = stance === 'sprint' ? 0.34 : stance === 'crouch' ? 0.62 : 0.48;
      surv.footstepAccum += dt;
      if (surv.footstepAccum >= stride) {
        surv.footstepAccum = 0;
        this.emitToAll({
          type: 'sfx',
          kind: 'footstep',
          x: surv.position.x,
          y: 0.1,
          z: surv.position.z,
          flag: stance === 'sprint',
          flag2: stance === 'crouch',
          str: 'survivor',
          sourceActorId: surv.id,
        });
      }

      // Armed Bear Trap trigger
      for (const trap of this.bearTraps) {
        if (trap.state !== 'armed') continue;
        const dTrap = Math.hypot(surv.position.x - trap.position.x, surv.position.z - trap.position.z);
        if (dTrap <= 0.78) {
          trap.state = 'trapped';
          trap.trappedSurvivorId = surv.id;
          trap.escapeProgress = 0;
          surv.trappedInId = trap.id;
          surv.position.set(trap.position.x, 0, trap.position.z);
          surv.speed = 0;
          if (surv.health === 'healthy') surv.health = 'injured';
          this.emitToAll({ type: 'sfx', kind: 'bear_trap_snap', x: trap.position.x, y: 0.35, z: trap.position.z });
          this.emitToAll({ type: 'sfx', kind: 'scream', x: trap.position.x, y: 1.4, z: trap.position.z, flag: false });
          this.emitToAll({ type: 'blood_pool', x: trap.position.x, z: trap.position.z });
          this.emitToAll({ type: 'blood_spray', x: trap.position.x, y: 0.45, z: trap.position.z, count: 16 });
          this.awardBP(this.killer, 'deviousness', 1000, 'เหยื่อเหยียบกับดักเหล็ก (Trap Catch)');
          this.emitLoudNoise(trap.position.x, 1.5, trap.position.z, `${surv.name} เหยียบกับดักหมี!`, true);
          this.emitToastAll(`🪤 SNAP! ${surv.name} เหยียบกับดักเหล็กของ The Ironjaw!`, 3.0);
          return;
        }
      }

      // Open Exit Gate escape check
      if (this.gatesPowered) {
        for (const gate of this.map.exitGates) {
          if (gate.state !== 'open') continue;
          const dx = Math.abs(surv.position.x - gate.mesh.position.x);
          const dz = Math.abs(surv.position.z - gate.mesh.position.z);
          const isSideGate = Math.abs(Math.sin(gate.rotationY)) > 0.5;
          if (dx < (isSideGate ? 1.65 : 2.55) && dz < (isSideGate ? 2.55 : 1.65)) {
            surv.health = 'escaped';
            this.awardBP(surv, 'survival', 5000, 'หลบหนีผ่าน Exit Gate สำเร็จ!');
            this.emitToAll({ type: 'sfx', kind: 'gen_complete', x: gate.mesh.position.x, y: 2.0, z: gate.mesh.position.z });
            this.emitToastAll(`🏃‍♂️ ${surv.name} หลบหนีออกจากแผนที่สำเร็จ!`, 3.2);
            return;
          }
        }
      }
    }

    if (surv.health === 'injured') {
      if (stance === 'sprint') surv.setAnimState('injured_run');
      else if (stance === 'walk') surv.setAnimState('injured_walk');
      else if (stance === 'crouch') surv.setAnimState(isMoving ? 'crouch_walk' : 'crouch_idle');
      else surv.setAnimState('injured_idle');
    } else {
      if (stance === 'sprint') surv.setAnimState('run');
      else if (stance === 'walk') surv.setAnimState('walk');
      else if (stance === 'crouch') surv.setAnimState(isMoving ? 'crouch_walk' : 'crouch_idle');
      else surv.setAnimState('idle');
    }
  }

  private trySurvivorPrimaryInteract(dt: number, surv: ServerActor): boolean {
    if (this.trySurvivorHatchEscape(surv)) return true;

    // Free trapped ally
    for (const ally of this.survivors) {
      if (ally.id === surv.id || !ally.trappedInId) continue;
      if (Math.hypot(surv.position.x - ally.position.x, surv.position.z - ally.position.z) <= 2.15) {
        const trap = this.bearTraps.find((t) => t.id === ally.trappedInId);
        if (trap && trap.state === 'trapped') {
          trap.escapeProgress += dt / 1.8;
          surv.activityLabel = 'ช่วยเพื่อนจากกับดัก';
          surv.setAnimState('heal');
          surv.activeAction = { label: `🪤 กำลังแงะกับดักช่วย ${ally.name}`, progress: Math.min(1, trap.escapeProgress) };
          if (trap.escapeProgress >= 1) {
            trap.state = 'disarmed';
            trap.trappedSurvivorId = null;
            trap.escapeProgress = 0;
            ally.trappedInId = null;
            this.emitToAll({ type: 'sfx', kind: 'bear_trap_set', x: trap.position.x, y: 0.3, z: trap.position.z, atten: 0.9 });
            this.awardBP(surv, 'altruism', 500, 'ช่วยเพื่อนออกจากกับดักเหล็ก');
            this.emitToastAll(`🤝 ${surv.name} แงะกับดักหมีช่วย ${ally.name} สำเร็จ!`, 2.6);
          }
          return true;
        }
      }
    }

    // Disarm armed Bear Trap
    for (const trap of this.bearTraps) {
      if (trap.state !== 'armed') continue;
      const d = Math.hypot(surv.position.x - trap.position.x, surv.position.z - trap.position.z);
      if (d <= 1.85 && d > 0.72) {
        trap.disarmProgress = Math.min(1, trap.disarmProgress + dt / 2.2);
        surv.activityLabel = 'ปลดกับดักหมี';
        surv.setAnimState('search_chest');
        surv.facingYaw = Math.atan2(trap.position.x - surv.position.x, trap.position.z - surv.position.z);
        surv.activeAction = { label: '🔧 กำลังปลดชนวนกับดักหมี (Disarm)...', progress: trap.disarmProgress };
        if (trap.disarmProgress >= 1) {
          trap.state = 'disarmed';
          trap.disarmProgress = 0;
          this.emitToAll({ type: 'sfx', kind: 'bear_trap_set', x: trap.position.x, y: 0.3, z: trap.position.z, atten: 0.9 });
          this.awardBP(surv, 'boldness', 300, 'ปลดชนวนกับดักเหล็ก (Disarm)');
          this.emitLoudNoise(trap.position.x, 0.9, trap.position.z, 'กับดักหมีถูกปลดชนวน!', false);
          this.emitToastSurvivors(`🔧 ${surv.name} ปลดชนวนกับดักหมีสำเร็จ!`, 2.4);
        }
        return true;
      }
    }

    // Unhook ally (not allowed once Stage 3 Entity Ascension begins!)
    for (const ally of this.survivors) {
      if (ally.id === surv.id || ally.health !== 'hooked' || ally.sacrificeTimer > 0) continue;
      if (Math.hypot(surv.position.x - ally.position.x, surv.position.z - ally.position.z) <= 2.2) {
        surv.actionLockKind = 'unhook';
        surv.actionLockTargetId = ally.id;
        surv.actionLockTimer = GAME_CONFIG.UNHOOK_DURATION;
        surv.actionLockTotalDuration = GAME_CONFIG.UNHOOK_DURATION;
        surv.facingYaw = Math.atan2(ally.position.x - surv.position.x, ally.position.z - surv.position.z);
        surv.activityLabel = 'ช่วยเพื่อน';
        surv.setAnimState('heal');
        surv.activeAction = { label: `กำลังช่วย ${ally.name} ลงจากตะขอ...`, progress: 0 };
        return true;
      }
    }

    // Heal ally
    for (const ally of this.survivors) {
      if (ally.id === surv.id) continue;
      if (ally.health !== 'injured' && !(ally.health === 'dying' && !ally.carriedByKiller)) continue;
      if (Math.hypot(surv.position.x - ally.position.x, surv.position.z - ally.position.z) <= 2.0) {
        surv.activityLabel = 'รักษาเพื่อน';
        surv.setAnimState('heal');
        surv.facingYaw = Math.atan2(ally.position.x - surv.position.x, ally.position.z - surv.position.z);
        surv.healingTargetId = ally.id;
        ally.beingHealedThisTick = true;

        if (ally.health === 'dying') {
          ally.recoverProgress += dt / 8.0;
          surv.activeAction = { label: `กำลังพยุง ${ally.name} ลุกขึ้น`, progress: Math.min(1, ally.recoverProgress) };
          if (ally.recoverProgress >= 1) {
            ally.health = 'injured';
            ally.recoverProgress = 0;
            ally.healProgress = 0;
            this.awardBP(surv, 'altruism', 400, 'พยุงเพื่อนลุกขึ้น');
            this.emitToastSurvivors(`💚 ${surv.name} ช่วยพยุง ${ally.name} ลุกขึ้นแล้ว!`, 2.4);
          }
        } else {
          const medkitBonus = surv.equippedItem === 'medkit' && surv.itemCharges > 0 ? 1.45 : 1.0;
          const mangledPenalty = ally.mangledTimer > 0 ? 0.75 : 1.0;
          if (medkitBonus > 1) {
            surv.itemCharges = Math.max(0, surv.itemCharges - dt * 1.1);
            if (surv.itemCharges <= 0) {
              surv.itemDepletedThisMatch = true;
              surv.equipItem('none');
            }
          }
          ally.healProgress += (dt / GAME_CONFIG.HEAL_DURATION) * medkitBonus * mangledPenalty;
          surv.activeAction = {
            label: `กำลังรักษา ${ally.name}${medkitBonus > 1 ? ' (Med-Kit +45%)' : ''}${mangledPenalty < 1 ? ' (Mangled)' : ''}`,
            progress: Math.min(1, ally.healProgress),
          };
          if (ally.healProgress >= 1) {
            ally.health = 'healthy';
            ally.healProgress = 0;
            ally.selfHealProgress = 0;
            ally.mangledTimer = 0;
            this.awardBP(surv, 'altruism', 600, 'รักษาเพื่อนหายบาดเจ็บ (Heal)');
            this.emitToastSurvivors(`💚 ${surv.name} รักษา ${ally.name} หายบาดเจ็บแล้ว!`, 2.4);
          }
        }
        return true;
      }
    }

    // Repair Generator
    for (const gen of this.map.generators) {
      if (gen.state !== 'incomplete') continue;
      if (Math.hypot(surv.position.x - gen.position.x, surv.position.z - gen.position.z) <= 2.3) {
        if (surv.enduranceTimer > 0.6) surv.enduranceTimer = 0;
        gen.regressing = false;
        gen.activeRepairers = (gen.activeRepairers ?? 0) + 1;
        const coopMult = gen.activeRepairers >= 3 ? 0.75 : gen.activeRepairers === 2 ? 0.85 : 1.0;
        const hasToolbox = surv.equippedItem === 'toolbox' && surv.itemCharges > 0;
        const toolboxMult = hasToolbox ? 1.5 : 1.0;
        if (hasToolbox) {
          surv.itemCharges = Math.max(0, surv.itemCharges - dt * 1.15);
          if (surv.itemCharges <= 0) {
            surv.itemDepletedThisMatch = true;
            surv.equipItem('none');
            this.emitToastTo(surv, '🧰 กล่องเครื่องมือ (Toolbox) หมดพลังงานแล้ว', 1.8);
          }
        }
        const repairDelta = (dt / this.genRepairSeconds) * coopMult * toolboxMult;
        gen.progress = Math.min(1, gen.progress + repairDelta);
        surv.activityLabel = 'ซ่อมไฟ';
        surv.setAnimState('repair');
        surv.facingYaw = Math.atan2(gen.position.x - surv.position.x, gen.position.z - surv.position.z);
        surv.repairingGenId = gen.id;
        surv.bpRepairProgressBucket += repairDelta;
        if (surv.bpRepairProgressBucket >= 0.08) {
          surv.bpRepairProgressBucket -= 0.08;
          this.awardBP(surv, 'objectives', 160, 'ซ่อม Generator');
        }
        surv.activeAction = {
          label: `กำลังซ่อม ${gen.labelTh}${hasToolbox ? ' (Toolbox +50%)' : ''}`,
          progress: gen.progress,
        };
        if (gen.progress >= 1) {
          this.completeGenerator(gen);
        }
        return true;
      }
    }

    // Unlock Closed Hatch with Key
    if (
      this.activeHatch &&
      this.activeHatch.state === 'closed' &&
      surv.equippedItem === 'key' &&
      surv.itemCharges > 0 &&
      Math.hypot(surv.position.x - this.activeHatch.position.x, surv.position.z - this.activeHatch.position.z) <=
        GAME_CONFIG.HATCH_INTERACT_RANGE
    ) {
      return this.channelKeyUnlockHatch(dt, surv);
    }

    // Open Powered Exit Gate
    if (this.gatesPowered) {
      for (const gate of this.map.exitGates) {
        if (gate.state !== 'powered') continue;
        if (Math.hypot(surv.position.x - gate.switchPosition.x, surv.position.z - gate.switchPosition.z) <= 2.35) {
          gate.progress = Math.min(1, gate.progress + dt / GAME_CONFIG.EXIT_GATE_OPEN_SECONDS);
          surv.activityLabel = 'เปิดประตู';
          surv.setAnimState('gate_switch');
          surv.facingYaw = Math.atan2(gate.switchPosition.x - surv.position.x, gate.switchPosition.z - surv.position.z);
          surv.activeAction = { label: `กำลังเปิด ${gate.labelTh}`, progress: gate.progress };
          if (gate.progress >= 1) {
            this.awardBP(surv, 'objectives', 1250, 'เปิดประตู Exit Gate');
            this.openExitGate(gate);
          }
          return true;
        }
      }
    }

    // Search Supply Chest
    for (const chest of this.map.chests) {
      if (chest.state !== 'closed') continue;
      if (Math.hypot(surv.position.x - chest.position.x, surv.position.z - chest.position.z) <= 2.05) {
        chest.searchProgress = Math.min(1, (chest.searchProgress ?? 0) + dt / 3.8);
        surv.activityLabel = 'ค้นกล่อง';
        surv.setAnimState('search_chest');
        surv.facingYaw = Math.atan2(chest.position.x - surv.position.x, chest.position.z - surv.position.z);
        surv.activeAction = { label: `กำลังค้นหาไอเทมใน ${chest.labelTh}`, progress: chest.searchProgress };
        if (chest.searchProgress >= 1) {
          chest.state = 'opened';
          const lootId = pickRandomChestItem();
          const def = ITEM_BY_ID[lootId];
          surv.equipItem(lootId);
          this.emitToSurvivors({ type: 'sfx', kind: 'chest_open', x: chest.position.x, y: 0.7, z: chest.position.z });
          this.awardBP(surv, 'objectives', 250, 'ค้นกล่อง Chest');
          this.emitToastSurvivors(`📦 ${surv.name} ค้นกล่องพบ ${def.icon} ${def.nameTh} (${def.nameEn})!`, 3.2);
        }
        return true;
      }
    }

    return false;
  }

  private trySurvivorUseItem(dt: number, surv: ServerActor): boolean {
    const item = surv.equippedItem;

    if (item === 'medkit' && surv.health === 'injured') {
      surv.beingHealedThisTick = true;
      const mangledPenalty = surv.mangledTimer > 0 ? 0.75 : 1.0;
      surv.selfHealProgress += (dt / 15.0) * mangledPenalty;
      surv.itemCharges = Math.max(0, surv.itemCharges - dt * 1.45);
      surv.speed = 0;
      surv.activityLabel = 'รักษาตัวเอง';
      surv.setAnimState('self_heal');
      surv.activeAction = {
        label: `🩹 รักษาตัวเองด้วย Med-Kit${mangledPenalty < 1 ? ' (Mangled)' : ''}`,
        progress: Math.min(1, surv.selfHealProgress),
      };
      if (surv.selfHealProgress >= 1) {
        surv.health = 'healthy';
        surv.selfHealProgress = 0;
        surv.healProgress = 0;
        surv.mangledTimer = 0;
        this.awardBP(surv, 'survival', 400, 'รักษาตัวเองด้วย Med-Kit');
        this.emitToastSurvivors(`🩹 ${surv.name} รักษาตัวเองด้วย Med-Kit สำเร็จ!`, 2.4);
      }
      if (surv.itemCharges <= 0) {
        surv.itemDepletedThisMatch = true;
        surv.equipItem('none');
      }
      return true;
    }

    if (item === 'toolbox') {
      for (const hook of this.map.hooks) {
        if (hook.state !== 'ready') continue;
        if (Math.hypot(surv.position.x - hook.position.x, surv.position.z - hook.position.z) <= 2.2) {
          hook.sabotageProgress = Math.min(1, (hook.sabotageProgress ?? 0) + dt / 2.8);
          surv.itemCharges = Math.max(0, surv.itemCharges - dt * 2.2);
          surv.speed = 0;
          surv.activityLabel = 'พังตะขอ';
          surv.setAnimState('repair');
          surv.facingYaw = Math.atan2(hook.position.x - surv.position.x, hook.position.z - surv.position.z);
          surv.activeAction = { label: `🧰 กำลังทำลาย ${hook.labelTh} (Sabotage)`, progress: hook.sabotageProgress };
          if (hook.sabotageProgress >= 1) {
            hook.state = 'sabotaged';
            hook.sabotageTimer = 30;
            hook.sabotageProgress = 0;
            this.emitToAll({ type: 'gen_sparks', x: hook.position.x, y: 1.4, z: hook.position.z, count: 12, explosion: false });
            this.emitToAll({ type: 'sfx', kind: 'hook_sabotage', x: hook.position.x, y: 1.5, z: hook.position.z });
            this.awardBP(surv, 'boldness', 500, 'ทำลายตะขอ (Hook Sabotage)');
            this.emitLoudNoise(hook.position.x, 2.0, hook.position.z, 'ตะขอถูกทำลาย (Sabotage)!', true);
            this.emitToastAll(`🧰 ${surv.name} ทำลาย ${hook.labelTh} สำเร็จ! (ใช้ไม่ได้ 30 วินาที)`, 2.8);
          }
          if (surv.itemCharges <= 0) {
            surv.itemDepletedThisMatch = true;
            surv.equipItem('none');
          }
          return true;
        }
      }
      return false;
    }

    if (item === 'key') {
      if (
        this.activeHatch &&
        this.activeHatch.state === 'closed' &&
        Math.hypot(surv.position.x - this.activeHatch.position.x, surv.position.z - this.activeHatch.position.z) <=
          GAME_CONFIG.HATCH_INTERACT_RANGE
      ) {
        return this.channelKeyUnlockHatch(dt, surv);
      }
      surv.keyChanneling = true;
      surv.itemCharges = Math.max(0, surv.itemCharges - dt);
      if (surv.itemCharges <= 0) {
        surv.itemDepletedThisMatch = true;
        surv.equipItem('none');
      }
      return false;
    }

    if (item === 'map') {
      surv.mapChanneling = true;
      surv.itemCharges = Math.max(0, surv.itemCharges - dt);
      if (surv.itemCharges <= 0) {
        surv.itemDepletedThisMatch = true;
        surv.equipItem('none');
      }
      return false;
    }

    if (item === 'flashlight') {
      surv.flashlightActive = true;
      surv.flashlightAimYaw = !surv.isBot ? surv.yaw + Math.PI : surv.facingYaw;
      surv.itemCharges = Math.max(0, surv.itemCharges - dt);

      const aimX = Math.sin(surv.flashlightAimYaw);
      const aimZ = Math.cos(surv.flashlightAimYaw);
      const toKX = this.killer.position.x - surv.position.x;
      const toKZ = this.killer.position.z - surv.position.z;
      const dK = Math.hypot(toKX, toKZ);

      if (dK <= 9.5 && dK > 0.5 && this.killer.blindTimer <= 0) {
        const beamDot = (toKX * aimX + toKZ * aimZ) / dK;
        const killerFwdX = Math.sin(this.killer.facingYaw);
        const killerFwdZ = Math.cos(this.killer.facingYaw);
        const facingDot = (-toKX * killerFwdX - toKZ * killerFwdZ) / dK;
        const los = this.collision.hasVisionLineOfSight(surv.position.x, surv.position.z, this.killer.position.x, this.killer.position.z);

        if (beamDot > 0.84 && facingDot > 0.25 && los) {
          this.killer.blindProgress = Math.min(1, this.killer.blindProgress + dt / 1.25);
          surv.activeAction = { label: '🔦 กำลังส่องตา Killer (Blinding...)', progress: this.killer.blindProgress };
          if (this.killer.blindProgress >= 1) {
            this.killer.blindProgress = 0;
            this.killer.blindTimer = 2.2;
            this.emitToAll({ type: 'sfx', kind: 'flashlight_blind', x: this.killer.position.x, y: 1.7, z: this.killer.position.z });

            if (this.killer.carryingSurvivorId) {
              const saved = this.survivors.find((s) => s.id === this.killer.carryingSurvivorId);
              if (saved) {
                saved.carriedByKiller = false;
                saved.health = 'injured';
                saved.position.y = 0;
                this.collision.resolveMovement(saved.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
                saved.hitSpeedBoostTimer = 1.6;
                this.awardBP(surv, 'altruism', 1000, 'Flashlight Save ช่วยเพื่อน!');
                this.emitToastAll(`🔦⚡ FLASHLIGHT SAVE! ${surv.name} ส่องไฟฉายช่วย ${saved.name} หลุดจาก Killer!`, 3.6);
              }
              this.killer.carryingSurvivorId = null;
              this.killer.stunTimer = 1.9;
              this.killer.actionLockTimer = 0;
              this.killer.actionLockKind = 'none';
              this.killer.actionLockTargetId = null;
            } else if (
              this.killer.killerId === 'wraith' &&
              (this.killer.isCloaked || this.killer.cloakChannelTarget !== null)
            ) {
              this.killer.isCloaked = false;
              this.killer.cloakChannelTarget = null;
              this.killer.cloakChannelProgress = 0;
              this.killer.stunTimer = Math.max(this.killer.stunTimer, WRAITH_POWER_CONFIG.LIGHTBURN_STUN_SECONDS);
              this.emitToAll({
                type: 'cloak_smoke',
                x: this.killer.position.x,
                y: 0.9,
                z: this.killer.position.z,
                uncloaking: true,
                count: 18,
              });
              this.awardBP(surv, 'boldness', 650, 'Lightburn เผาผีล่องหน!');
              this.emitToastAll(`🔦🔥 LIGHTBURN! ${surv.name} ส่องไฟฉายกระชาก The Phantom ออกจากสถานะล่องหน!`, 3.0);
            } else {
              this.awardBP(surv, 'boldness', 400, 'ส่องไฟฉายตาบอด (Killer Blind)');
              this.emitToastAll(`🔦 KILLER BLINDED! ${surv.name} ส่องไฟฉายทำให้ Killer ตาบอดชั่วคราว!`, 2.6);
            }
          }
        }
      }

      if (surv.itemCharges <= 0) {
        surv.itemDepletedThisMatch = true;
        surv.equipItem('none');
      }
      return false;
    }

    return false;
  }

  private channelKeyUnlockHatch(dt: number, surv: ServerActor): boolean {
    if (!this.activeHatch) return false;
    surv.keyUnlockProgress = Math.min(1, surv.keyUnlockProgress + dt / 2.2);
    surv.speed = 0;
    surv.activityLabel = 'ไขเปิด Hatch';
    surv.setAnimState('search_chest');
    surv.activeAction = { label: '🗝️ กำลังใช้กุญแจผีไขเปิด Hatch...', progress: surv.keyUnlockProgress };
    if (surv.keyUnlockProgress >= 1) {
      surv.keyUnlockProgress = 0;
      this.activeHatch.state = 'open';
      surv.equipItem('none');
      this.emitToAll({ type: 'sfx', kind: 'self_unhook', x: this.activeHatch.position.x, y: 0.5, z: this.activeHatch.position.z });
      this.emitToastAll(`🗝️ ${surv.name} ใช้กุญแจผีไขเปิด Hatch ที่ถูกปิดได้สำเร็จ! รีบกระโดดลงไปเลย!`, 3.6);
    }
    return true;
  }

  private trySurvivorSecondaryAction(surv: ServerActor, sprintHeld = false): boolean {
    if (surv.health !== 'healthy' && surv.health !== 'injured') return false;
    if (surv.insideLockerId) {
      if (surv.lockerTransition) return true;
      this.startExitLocker(surv, sprintHeld);
      return true;
    }

    for (const pal of this.map.pallets) {
      if (Math.hypot(surv.position.x - pal.position.x, surv.position.z - pal.position.z) > 2.05) continue;
      if (pal.state === 'up') {
        this.dropPallet(pal, surv);
        return true;
      }
      if (pal.state === 'dropped') {
        this.startVaultAcross(surv, pal.position, pal.rotationY, surv.stance === 'sprint', pal.id);
        return true;
      }
    }

    for (const win of this.map.windows) {
      if (win.state !== 'open') continue;
      if (Math.hypot(surv.position.x - win.position.x, surv.position.z - win.position.z) > 1.75) continue;
      const isFast = surv.stance === 'sprint';
      this.startVaultAcross(surv, win.position, win.rotationY, isFast, win.id);

      if (surv.inChase) {
        const count = (surv.chaseWindowVaults.get(win.id) ?? 0) + 1;
        surv.chaseWindowVaults.set(win.id, count);
        if (count >= GAME_CONFIG.WINDOW_MAX_CHASE_VAULTS) {
          win.state = 'blocked';
          win.blockedTimer = GAME_CONFIG.WINDOW_BLOCK_DURATION;
          this.emitToastAll('🕸️ The Eclipse ล็อกหน้าต่างชั่วคราว (กระโดดซ้ำครบ 3 ครั้งระหว่างไล่ล่า)', 2.5);
        }
      }
      if (isFast) {
        this.emitLoudNoise(win.position.x, 1.4, win.position.z, 'กระโดดหน้าต่างเร็ว (Fast Vault)', false);
      }
      return true;
    }

    for (const lock of this.map.lockers) {
      if (!isInFrontOfLocker(surv.position.x, surv.position.z, lock, GAME_CONFIG.LOCKER_INTERACT_RANGE)) continue;

      if (lock.state !== 'empty') {
        triggerLockerDoorAnim(lock, 'rattle', 0.45);
        this.emitToAll({
          type: 'sfx',
          kind: 'locker_door',
          x: lock.position.x,
          y: 1.2,
          z: lock.position.z,
          str: 'rattle',
        });
        this.emitToastTo(surv, '🚪 มีเพื่อนซ่อนอยู่ในตู้นี้อยู่แล้ว!', 1.9);
        return true;
      }

      const fast = sprintHeld || surv.stance === 'sprint';
      const duration = fast ? GAME_CONFIG.LOCKER_FAST_ENTER_DURATION : GAME_CONFIG.LOCKER_SLOW_ENTER_DURATION;
      const inside = getLockerInsidePosition(lock);
      const outYaw = Math.atan2(lock.frontNormal.x, lock.frontNormal.z);

      lock.state = 'occupied';
      lock.occupantId = surv.id;
      lock.crowCount = 0;
      triggerLockerDoorAnim(lock, fast ? 'fast' : 'slow', duration);

      surv.insideLockerId = lock.id;
      surv.lockerAfkTimer = 0;
      surv.lockerCrowCount = 0;
      surv.lockerCrowNoiseTimer = 0;
      surv.lockerBreathTimer = 2.6;
      surv.inChase = false;
      surv.flashlightActive = false;
      surv.mapChanneling = false;
      surv.keyChanneling = false;
      surv.lockerTransition = {
        lockerId: lock.id,
        phase: 'entering',
        fast,
        elapsed: 0,
        duration,
        startX: surv.position.x,
        startZ: surv.position.z,
        targetX: inside.x,
        targetZ: inside.z,
        targetYaw: outYaw,
      };

      this.emitToAll({
        type: 'sfx',
        kind: 'locker_door',
        x: lock.position.x,
        y: 1.2,
        z: lock.position.z,
        str: fast ? 'fast' : 'slow',
      });
      if (fast) {
        this.emitLoudNoise(lock.position.x, 1.4, lock.position.z, '💥 พุ่งเข้าตู้เสียงดัง (Rushed Locker)', false);
      }
      this.emitToastTo(
        surv,
        fast
          ? '💥 พุ่งซ่อนในตู้ Locker! (เสียงดังแจ้ง Killer • ออร่าถูกซ่อน • ตาบอดในตู้)'
          : '🚪 ค่อยๆ ซ่อนตัวในตู้ Locker แล้ว (เงียบ • ซ่อนออร่า • กด Space ออกช้า / Shift+Space พุ่งออก)',
        2.6,
      );
      return true;
    }

    return false;
  }

  private startExitLocker(surv: ServerActor, fast: boolean): void {
    const lock = this.map.lockers.find((l) => l.id === surv.insideLockerId);
    if (!lock) {
      surv.insideLockerId = null;
      surv.lockerTransition = null;
      return;
    }
    const duration = fast ? GAME_CONFIG.LOCKER_FAST_EXIT_DURATION : GAME_CONFIG.LOCKER_SLOW_EXIT_DURATION;
    const front = getLockerFrontPosition(lock, 1.08);
    const outYaw = Math.atan2(lock.frontNormal.x, lock.frontNormal.z);

    lock.crowCount = 0;
    surv.lockerAfkTimer = 0;
    surv.lockerCrowCount = 0;
    surv.lockerCrowNoiseTimer = 0;
    triggerLockerDoorAnim(lock, fast ? 'fast' : 'slow', duration);
    surv.lockerTransition = {
      lockerId: lock.id,
      phase: 'exiting',
      fast,
      elapsed: 0,
      duration,
      startX: surv.position.x,
      startZ: surv.position.z,
      targetX: front.x,
      targetZ: front.z,
      targetYaw: outYaw,
    };

    this.emitToAll({
      type: 'sfx',
      kind: 'locker_door',
      x: lock.position.x,
      y: 1.2,
      z: lock.position.z,
      str: fast ? 'fast' : 'slow',
    });
    if (fast) {
      this.emitLoudNoise(lock.position.x, 1.4, lock.position.z, '💥 พุ่งออกจากตู้เสียงดัง (Rushed Exit)', false);
    }
  }

  private dropPallet(pal: PalletEntity, dropper: ServerActor): void {
    pal.state = 'dropped';
    dropper.palletDropAnimTimer = 0.44;
    dropper.facingYaw = Math.atan2(pal.position.x - dropper.position.x, pal.position.z - dropper.position.z);
    if (pal.colliderId) this.collision.setBoxEnabled(pal.colliderId, true);

    const distKiller = Math.hypot(this.killer.position.x - pal.position.x, this.killer.position.z - pal.position.z);
    if (distKiller <= GAME_CONFIG.PALLET_STUN_RANGE && this.killer.stunTimer <= 0) {
      this.killer.stunTimer = GAME_CONFIG.PALLET_STUN_DURATION;
      this.killer.attackLungeTimer = 0;
      this.killer.actionLockTimer = 0;
      this.killer.actionLockKind = 'none';
      this.killer.actionLockTargetId = null;
      this.killer.bloodlustTier = 0;
      this.killer.chaseDuration = 0;
      this.palletStuns += 1;

      const laneNormal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), pal.rotationY);
      const relX = this.killer.position.x - pal.position.x;
      const relZ = this.killer.position.z - pal.position.z;
      const side = relX * laneNormal.x + relZ * laneNormal.z >= 0 ? 1 : -1;
      this.killer.position.x = pal.position.x + laneNormal.x * side * 1.55;
      this.killer.position.z = pal.position.z + laneNormal.z * side * 1.55;
      this.collision.resolveMovement(this.killer.position, GAME_CONFIG.KILLER_RADIUS, GAME_CONFIG.KILLER_HEIGHT);
      this.emitToAll({ type: 'wood_splinters', x: pal.position.x, y: 0.9, z: pal.position.z, count: 10 });

      if (this.killer.carryingSurvivorId) {
        const saved = this.survivors.find((s) => s.id === this.killer.carryingSurvivorId);
        if (saved) {
          saved.carriedByKiller = false;
          saved.health = 'injured';
          saved.position.y = 0;
          this.collision.resolveMovement(saved.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
          saved.hitSpeedBoostTimer = 1.5;
          this.awardBP(dropper, 'altruism', 1000, 'Pallet Save ช่วยเพื่อน!');
          this.emitToastAll(`⚡ PALLET SAVE! ${dropper.name} ทุบ Pallet ช่วย ${saved.name} หลุดจาก Killer!`, 3.2);
        }
        this.killer.carryingSurvivorId = null;
      } else {
        this.awardBP(dropper, 'boldness', 1000, 'Pallet Stun!');
        this.emitToastAll(`💥 PALLET STUN! ${dropper.name} ทำ Killer มึนงง`, 2.4);
      }

      this.emitToAll({ type: 'sfx', kind: 'pallet_slam', x: pal.position.x, y: 0.9, z: pal.position.z, flag: true });
    } else {
      this.awardBP(dropper, 'boldness', 200, 'ทิ้ง Pallet ขวางทาง');
      this.emitToAll({ type: 'sfx', kind: 'pallet_slam', x: pal.position.x, y: 0.7, z: pal.position.z, flag: false });
    }

    this.emitLoudNoise(pal.position.x, 1.2, pal.position.z, 'ทิ้ง Pallet', false);
  }

  private startVaultAcross(
    actor: ServerActor,
    obstaclePos: THREE.Vector3,
    obstacleRotY: number,
    fast: boolean,
    obstacleId: string,
  ): void {
    const normal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), obstacleRotY);
    const relX = actor.position.x - obstaclePos.x;
    const relZ = actor.position.z - obstaclePos.z;
    const side = relX * normal.x + relZ * normal.z >= 0 ? 1 : -1;

    const startPos = actor.position.clone();
    const endPos = obstaclePos.clone().addScaledVector(normal, -side * 1.15);
    endPos.y = 0;

    const duration =
      actor.role === 'killer'
        ? GAME_CONFIG.VAULT_KILLER_DURATION
        : fast
          ? GAME_CONFIG.VAULT_FAST_DURATION
          : GAME_CONFIG.VAULT_SLOW_DURATION;

    actor.facingYaw = Math.atan2(endPos.x - startPos.x, endPos.z - startPos.z);
    actor.vaultMotion = { startPos, endPos, elapsed: 0, duration, windowId: obstacleId };
    this.emitToAll({ type: 'sfx', kind: 'vault_scuff', x: obstaclePos.x, y: 1.0, z: obstaclePos.z, flag: fast });

    if (actor.role === 'survivor' && fast) {
      this.awardBP(actor, 'boldness', 150, 'Fast Vault กระโดดเร็ว');
      if (actor.hasPerk('lithe') && actor.exhaustedTimer <= 0) {
        actor.sprintBoostTimer = 3.0;
        actor.exhaustedTimer = this.getExhaustedDuration(actor, 'lithe');
        this.emitToClient(actor.ownerClientId, { type: 'sfx', kind: 'sprint_burst' });
        this.emitToastTo(actor, '💨 FLEETFOOT! ความเร็ว 150% หลังกระโดดข้ามสิ่งกีดขวาง 3 วิ', 2.0);
      }
    }
  }

  // =========================================================================
  // KILLER SIMULATION (ALL 4 KILLERS + POWERS)
  // =========================================================================
  private applyKillerIntent(dt: number, killer: ServerActor, intent: BotIntent): void {
    const isHuman = !killer.isBot;

    if (killer.stunTimer > 0) {
      killer.chainsawSprinting = false;
      killer.chainsawCharge = 0;
      killer.chainsawSprintElapsed = 0;
      killer.hatchetWinding = false;
      killer.hatchetWindup = 0;
      killer.trapPlaceProgress = 0;
      killer.cloakChannelProgress = 0;
      killer.cloakChannelTarget = null;
      killer.blinkCharging = false;
      killer.blinkCharge = 0;
      killer.nurseFullHoldTimer = 0;
      killer.blinkTraveling = false;
      killer.blinkChainTimer = 0;
      killer.blinkUsedCount = 0;
      killer.speed = 0;
      killer.setAnimState('stun');
      killer.activeAction = { label: 'มึนงง (Stunned)', progress: 1 - killer.stunTimer / GAME_CONFIG.PALLET_STUN_DURATION };
      return;
    }

    if (killer.chainsawBumpTimer > 0) {
      const bumpMoving = Math.hypot(intent.moveX, intent.moveZ) > 0.05;
      const bumpSpd = bumpMoving ? HILLBILLY_POWER_CONFIG.BUMP_MOVE_SPEED : 0;
      killer.speed = bumpSpd;
      if (bumpSpd > 0) {
        killer.position.x += intent.moveX * bumpSpd * dt;
        killer.position.z += intent.moveZ * bumpSpd * dt;
        this.collision.resolveMovement(killer.position, GAME_CONFIG.KILLER_RADIUS, GAME_CONFIG.KILLER_HEIGHT);
      }
      if (isHuman) killer.facingYaw = killer.yaw + Math.PI;
      killer.setAnimState('stun');
      killer.activeAction = {
        label: `💥 เลื่อยยนต์ชนสิ่งกีดขวาง! (Chainsaw Bump • ${killer.chainsawBumpTimer.toFixed(1)}s)`,
        progress: 1 - killer.chainsawBumpTimer / Math.max(0.5, killer.chainsawBumpDuration),
      };
      return;
    }

    if (killer.actionLockTimer > 0) {
      const labelMap: Record<ServerActor['actionLockKind'], string> = {
        none: '',
        pickup: 'กำลังอุ้ม Survivor...',
        kick_gen: 'กำลังเตะทำลาย Generator...',
        break_pallet: 'กำลังพัง Pallet...',
        hook: 'กำลังแขวน Survivor บนตะขอ...',
        unhook: '',
        locker: '🚪 กำลังเปิดตรวจตู้ Locker...',
        locker_grab: '😱 กำลังดึง Survivor ออกจากตู้ Locker!',
        reload_hatchets: '🪓 กำลังเติมขวานขว้าง (5/5)...',
        pickup_trap: '🪤 กำลังเก็บกับดักหมี...',
        grab_trapped: '🪤 กำลังดึง Survivor ออกจากกับดักหมี...',
      };
      if (labelMap[killer.actionLockKind]) {
        killer.activeAction = {
          label: labelMap[killer.actionLockKind],
          progress: Math.max(0, Math.min(1, 1 - killer.actionLockTimer / Math.max(0.1, killer.actionLockTotalDuration))),
        };
      }
      if (killer.actionLockKind === 'kick_gen' || killer.actionLockKind === 'break_pallet') {
        killer.setAnimState('kick');
      } else if (
        killer.actionLockKind === 'pickup' ||
        killer.actionLockKind === 'grab_trapped' ||
        killer.actionLockKind === 'locker_grab'
      ) {
        killer.setAnimState('pickup');
      } else if (killer.actionLockKind === 'hook') {
        killer.setAnimState('hook_place');
      } else {
        killer.setAnimState('power_charge');
      }
      return;
    }

    if (killer.vaultMotion) return;

    let powerSpeedOverride: number | null = null;
    let powerBlocksAttack = false;

    const activePowerCd = killer.powerCooldownTimer > 0 ? killer.powerCooldownKind : 'none';
    if (activePowerCd !== 'none') {
      if (powerCooldownBlocksAttack(activePowerCd)) {
        powerBlocksAttack = true;
      }
      const cdMoveSpeed = getPowerCooldownMoveSpeed(activePowerCd);
      if (cdMoveSpeed !== null) {
        powerSpeedOverride = cdMoveSpeed;
      }
      if (activePowerCd !== 'bell_cooldown') {
        killer.activeAction = {
          label: getPowerCooldownLabelTh(activePowerCd, killer.powerCooldownTimer),
          progress: Math.max(0, Math.min(1, 1 - killer.powerCooldownTimer / Math.max(0.1, killer.powerCooldownDuration))),
        };
      }
    }

    const canUsePowerNow =
      killer.attackCooldownTimer <= 0 &&
      killer.attackLungeTimer <= 0 &&
      !powerCooldownBlocksPower(activePowerCd);

    if (!intent.useItem) {
      killer.wraithRequireBellRelease = false;
      killer.hatchetRequireRelease = false;
    }

    if (!killer.carryingSurvivorId) {
      // 1. THE TRAPPER
      if (killer.killerId === 'trapper') {
        const nearbyDisarmed = this.bearTraps.find(
          (t) =>
            t.state === 'disarmed' &&
            Math.hypot(t.position.x - killer.position.x, t.position.z - killer.position.z) <= 1.95,
        );

        if (intent.useItem && canUsePowerNow && (nearbyDisarmed || killer.trapsCarried > 0)) {
          let placementAllowed = true;
          let targetPos: THREE.Vector3 | null = null;

          if (nearbyDisarmed) {
            targetPos = nearbyDisarmed.position;
          } else {
            const aimYaw = isHuman ? killer.yaw + Math.PI : killer.facingYaw;
            const snapped = this.nav.snapToWalkable(
              killer.position.x + Math.sin(aimYaw) * 0.9,
              killer.position.z + Math.cos(aimYaw) * 0.9,
              true,
            );
            const tooCloseTrap = this.bearTraps.some(
              (t) =>
                t.state !== 'carried' &&
                Math.hypot(t.position.x - snapped.x, t.position.z - snapped.z) < TRAPPER_POWER_CONFIG.MIN_TRAP_SPACING,
            );
            const tooCloseObj =
              this.map.hooks.some(
                (h) => Math.hypot(h.position.x - snapped.x, h.position.z - snapped.z) < TRAPPER_POWER_CONFIG.MIN_OBJECT_SPACING,
              ) ||
              this.map.generators.some(
                (g) => Math.hypot(g.position.x - snapped.x, g.position.z - snapped.z) < TRAPPER_POWER_CONFIG.MIN_OBJECT_SPACING,
              );

            if (tooCloseTrap || tooCloseObj) {
              placementAllowed = false;
              killer.trapPlaceProgress = Math.max(0, killer.trapPlaceProgress - dt * 3.0);
              if (this.trapBlockToastTimer <= 0) {
                this.trapBlockToastTimer = 1.6;
                this.emitToastTo(
                  killer,
                  tooCloseTrap
                    ? `⚠️ ห้ามวางกับดักซ้อนใกล้กันเกิน ${TRAPPER_POWER_CONFIG.MIN_TRAP_SPACING}m!`
                    : '⚠️ วางกับดักทับตำแหน่งตะขอหรือเครื่องปั่นไฟไม่ได้!',
                  1.8,
                );
              }
            } else {
              targetPos = snapped;
            }
          }

          if (placementAllowed && targetPos) {
            killer.trapPlaceProgress = Math.min(1, killer.trapPlaceProgress + dt / TRAPPER_POWER_CONFIG.SET_DURATION);
            killer.speed = 0;
            killer.stance = 'idle';
            killer.setAnimState('power_charge');
            if (isHuman) killer.facingYaw = killer.yaw + Math.PI;
            killer.activeAction = {
              label: nearbyDisarmed
                ? '🪤 กำลังตั้งกับดักบนพื้นใหม่ (Resetting Trap • 2.0s)...'
                : `🪤 กำลังวางกับดักเหล็ก (2.0s) — เหลือ ${killer.trapsCarried}/${TRAPPER_POWER_CONFIG.MAX_CARRIED}`,
              progress: killer.trapPlaceProgress,
            };
            if (killer.trapPlaceProgress >= 1) {
              killer.trapPlaceProgress = 0;
              const trapToArm = nearbyDisarmed ?? this.bearTraps.find((t) => t.state === 'carried');
              if (trapToArm) {
                if (!nearbyDisarmed) {
                  trapToArm.position.set(targetPos.x, 0, targetPos.z);
                  killer.trapsCarried = Math.max(0, killer.trapsCarried - 1);
                }
                trapToArm.state = 'armed';
                trapToArm.disarmProgress = 0;
                trapToArm.escapeProgress = 0;
                trapToArm.armedGraceTimer = TRAPPER_POWER_CONFIG.SELF_TRAP_GRACE_SECONDS;
                killer.trapperHasteTimer = TRAPPER_POWER_CONFIG.POST_SET_HASTE_DURATION;
                killer.startPowerCooldown('trap_recover', TRAPPER_POWER_CONFIG.POST_SET_COOLDOWN);
                killer.bloodlustTier = 0;
                killer.chaseDuration = 0;
                this.emitToAll({ type: 'sfx', kind: 'bear_trap_set', x: trapToArm.position.x, y: 0.25, z: trapToArm.position.z });
                this.awardBP(killer, 'deviousness', 100, nearbyDisarmed ? 'ตั้งกับดักเหล็กใหม่' : 'วางกับดักเหล็ก (Jaw Snare)');
                this.emitToastTo(
                  killer,
                  `🪤 กับดักพร้อมใช้งาน! รับ Haste +7.5% (${TRAPPER_POWER_CONFIG.POST_SET_HASTE_DURATION} วิ) • เหลือในมือ ${killer.trapsCarried}/2`,
                  2.2,
                );
              }
            }
            return;
          }
        } else {
          killer.trapPlaceProgress = Math.max(0, killer.trapPlaceProgress - dt * 2.5);
        }

        if (killer.trapperHasteTimer > 0 && powerSpeedOverride === null) {
          powerSpeedOverride = TRAPPER_POWER_CONFIG.POST_SET_HASTE_SPEED;
        }
      }

      // 2. THE WRAITH
      if (killer.killerId === 'wraith') {
        if (intent.useItem && canUsePowerNow && !killer.wraithRequireBellRelease) {
          const want = killer.isCloaked ? 'uncloak' : 'cloak';
          if (killer.cloakChannelTarget !== want) {
            killer.cloakChannelTarget = want;
            killer.cloakChannelProgress = 0;
            this.emitToAll({
              type: 'sfx',
              kind: 'wailing_bell',
              x: killer.position.x,
              y: 1.6,
              z: killer.position.z,
              flag: want === 'uncloak',
            });
            this.emitToAll({
              type: 'cloak_smoke',
              x: killer.position.x,
              y: 0.35,
              z: killer.position.z,
              uncloaking: want === 'uncloak',
              count: 8,
            });
          }
          const duration = want === 'cloak' ? WRAITH_POWER_CONFIG.CLOAK_DURATION : WRAITH_POWER_CONFIG.UNCLOAK_DURATION;
          killer.cloakChannelProgress = Math.min(1, killer.cloakChannelProgress + dt / duration);
          powerSpeedOverride =
            want === 'cloak' ? WRAITH_POWER_CONFIG.CLOAKING_MOVE_SPEED : WRAITH_POWER_CONFIG.UNCLOAKING_MOVE_SPEED;
          powerBlocksAttack = true;
          this.cloakSmokeTimer -= dt;
          if (this.cloakSmokeTimer <= 0) {
            this.cloakSmokeTimer = 0.16;
            this.emitToAll({
              type: 'cloak_smoke',
              x: killer.position.x,
              y: 0.25,
              z: killer.position.z,
              uncloaking: want === 'uncloak',
              count: 4,
            });
          }
          killer.activeAction = {
            label:
              want === 'cloak'
                ? '🔔 กำลังสั่นระฆังล่องหน (Cloaking 1.5s • 3.68 m/s)...'
                : '🔔 กำลังสั่นระฆังปรากฏตัว (Uncloaking 3.0s • เดินช้า 1.6 m/s)...',
            progress: killer.cloakChannelProgress,
          };
          if (killer.cloakChannelProgress >= 1) {
            killer.isCloaked = want === 'cloak';
            killer.cloakChannelProgress = 0;
            killer.cloakChannelTarget = null;
            killer.wraithStillTimer = 0;
            killer.wraithRequireBellRelease = true;
            killer.startPowerCooldown('bell_cooldown', WRAITH_POWER_CONFIG.BELL_TRANSITION_COOLDOWN);
            if (!killer.isCloaked) {
              killer.uncloakBoostTimer = WRAITH_POWER_CONFIG.UNCLOAK_BOOST_DURATION;
              this.awardBP(killer, 'deviousness', 150, 'Hollow Bell ปรากฏตัว');
              this.emitToastTo(killer, '🔔 ปรากฏตัวแล้ว! รับสปีดพุ่งโจมตี Surprise Lunge (6.9 m/s • 1.0 วิ)!', 2.0);
            } else {
              killer.bloodlustTier = 0;
              killer.chaseDuration = 0;
              this.awardBP(killer, 'deviousness', 100, 'Hollow Bell ล่องหน');
              this.emitToastTo(killer, '👻 ล่องหนแล้ว (6.0 m/s, ไร้ Terror Radius) • ห้ามฟัน/อุ้ม แต่พังไม้และข้ามหน้าต่างได้!', 2.4);
            }
          }
        } else if (killer.cloakChannelTarget !== null) {
          if (killer.cloakChannelProgress >= 0.12) {
            killer.startPowerCooldown('bell_cancel', WRAITH_POWER_CONFIG.BELL_CANCEL_COOLDOWN);
          }
          killer.cloakChannelProgress = 0;
          killer.cloakChannelTarget = null;
        }

        if (killer.isCloaked) {
          powerBlocksAttack = true;
          if (powerSpeedOverride === null) powerSpeedOverride = WRAITH_POWER_CONFIG.CLOAKED_MOVE_SPEED;
          if (killer.speed < 0.2 && killer.cloakChannelTarget === null) {
            killer.wraithStillTimer = Math.min(2, killer.wraithStillTimer + dt);
          } else {
            killer.wraithStillTimer = 0;
          }
          this.cloakSmokeTimer -= dt;
          if (this.cloakSmokeTimer <= 0) {
            this.cloakSmokeTimer = 0.34;
            this.emitToSurvivors({ type: 'cloak_smoke', x: killer.position.x, y: 0.2, z: killer.position.z, uncloaking: false, count: 2 });
          }
        } else {
          killer.wraithStillTimer = 0;
          if (killer.uncloakBoostTimer > 0 && powerSpeedOverride === null) {
            powerSpeedOverride = WRAITH_POWER_CONFIG.UNCLOAK_BOOST_SPEED;
          }
        }
      }

      // 3. THE HUNTRESS
      if (killer.killerId === 'huntress') {
        if (killer.hatchetWinding && intent.attack) {
          killer.hatchetWinding = false;
          killer.hatchetWindup = 0;
          killer.hatchetWindupChimed = false;
          killer.hatchetRequireRelease = true;
          killer.hatchetCooldown = HUNTRESS_POWER_CONFIG.CANCEL_PUTAWAY_COOLDOWN;
          killer.startPowerCooldown('hatchet_cancel', HUNTRESS_POWER_CONFIG.CANCEL_PUTAWAY_COOLDOWN);
          powerBlocksAttack = true;
          powerSpeedOverride = HUNTRESS_POWER_CONFIG.WINDUP_MOVE_SPEED;
          this.emitToastTo(killer, '🪓 ยกเลิกง้างขวาน (เก็บขวาน 1.0 วิ — ฟันไม่ได้ชั่วคราว)', 1.6);
        } else if (
          intent.useItem &&
          killer.hatchets > 0 &&
          killer.hatchetCooldown <= 0 &&
          canUsePowerNow &&
          !killer.hatchetRequireRelease
        ) {
          killer.hatchetWinding = true;
          killer.hatchetWindup = Math.min(1, killer.hatchetWindup + dt / HUNTRESS_POWER_CONFIG.FULL_WINDUP_SECONDS);
          powerSpeedOverride = HUNTRESS_POWER_CONFIG.WINDUP_MOVE_SPEED;
          powerBlocksAttack = true;
          if (killer.hatchetWindup >= 0.98 && !killer.hatchetWindupChimed) {
            killer.hatchetWindupChimed = true;
            this.emitToClient(killer.ownerClientId, { type: 'sfx', kind: 'hatchet_ready' });
          }
          const readyToThrow = killer.hatchetWindup >= HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC;
          const remainMin = Math.max(
            0,
            (HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC - killer.hatchetWindup) * HUNTRESS_POWER_CONFIG.FULL_WINDUP_SECONDS,
          );
          killer.activeAction = {
            label:
              killer.hatchetWindup >= 0.98
                ? `🪓 ขวานชาร์จเต็มแรง 40 m/s! ปล่อยเพื่อขว้าง • คลิกซ้าย: ยกเลิก (${killer.hatchets}/${killer.hatchetMax})`
                : readyToThrow
                  ? `🪓 พร้อมปาขวาน! ปล่อยเพื่อขว้าง • คลิกซ้าย: ยกเลิก (${killer.hatchets}/${killer.hatchetMax})`
                  : `🪓 กำลังง้างขวาน (พร้อมปาใน ${remainMin.toFixed(1)}s • ${killer.hatchets}/${killer.hatchetMax})...`,
            progress: killer.hatchetWindup,
          };
        } else if (killer.hatchetWinding) {
          if (killer.hatchetWindup >= HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC && killer.hatchets > 0) {
            this.spawnHuntressHatchet(killer, killer.hatchetWindup, isHuman, intent);
            killer.hatchets = Math.max(0, killer.hatchets - 1);
            killer.hatchetCooldown = HUNTRESS_POWER_CONFIG.POST_THROW_COOLDOWN;
            killer.startPowerCooldown('hatchet_throw', HUNTRESS_POWER_CONFIG.POST_THROW_COOLDOWN);
            killer.bloodlustTier = 0;
            killer.chaseDuration = 0;
            powerBlocksAttack = true;
            powerSpeedOverride = HUNTRESS_POWER_CONFIG.WINDUP_MOVE_SPEED;
            this.emitToAll({ type: 'sfx', kind: 'hatchet_throw', x: killer.position.x, y: 1.6, z: killer.position.z });
            if (killer.hatchets === 0) {
              this.emitToastTo(killer, '🪓 ขวานหมดแล้ว! เดินไปที่ตู้ Locker (ออร่าสีฟ้า) แล้วกด [E] เพื่อเติมขวาน (3.0 วิ)', 2.8);
            }
          } else if (killer.hatchetWindup >= 0.08) {
            killer.hatchetCooldown = HUNTRESS_POWER_CONFIG.CANCEL_PUTAWAY_COOLDOWN;
            killer.startPowerCooldown('hatchet_cancel', HUNTRESS_POWER_CONFIG.CANCEL_PUTAWAY_COOLDOWN);
            powerBlocksAttack = true;
            powerSpeedOverride = HUNTRESS_POWER_CONFIG.WINDUP_MOVE_SPEED;
          }
          killer.hatchetWinding = false;
          killer.hatchetWindup = 0;
          killer.hatchetWindupChimed = false;
        }
      }

      // 4. THE HILLBILLY
      if (killer.killerId === 'hillbilly') {
        const isOverdrive = killer.overdriveTimer > 0;
        const cdMult = isOverdrive ? HILLBILLY_POWER_CONFIG.OVERDRIVE_COOLDOWN_MULT : 1.0;

        if (killer.chainsawSprinting) {
          killer.chainsawSprintElapsed += dt;
          killer.chainsawOverdriveGraceTimer = HILLBILLY_POWER_CONFIG.OVERDRIVE_DECAY_GRACE;

          if (!intent.useItem) {
            killer.chainsawSprinting = false;
            killer.chainsawCharge = 0;
            killer.chainsawSprintElapsed = 0;
            killer.startPowerCooldown('chainsaw_sprint_end', HILLBILLY_POWER_CONFIG.SPRINT_END_COOLDOWN * cdMult);
            powerBlocksAttack = true;
            powerSpeedOverride = HILLBILLY_POWER_CONFIG.RECOVERY_MOVE_SPEED;
          } else {
            const sprintSpeed = isOverdrive
              ? HILLBILLY_POWER_CONFIG.SPRINT_SPEED_OVERDRIVE
              : HILLBILLY_POWER_CONFIG.SPRINT_SPEED_NORMAL;
            const desiredYaw = isHuman
              ? killer.yaw + Math.PI
              : Math.hypot(intent.moveX, intent.moveZ) > 0.05
                ? Math.atan2(intent.moveX, intent.moveZ)
                : killer.chainsawYaw;

            let yawDiff = desiredYaw - killer.chainsawYaw;
            while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
            while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
            const turnRate =
              killer.chainsawSprintElapsed <= HILLBILLY_POWER_CONFIG.CURVE_WINDOW_SECONDS
                ? HILLBILLY_POWER_CONFIG.CURVE_TURN_RATE
                : HILLBILLY_POWER_CONFIG.CRUISE_TURN_RATE;
            const maxTurn = turnRate * dt;
            killer.chainsawYaw += Math.max(-maxTurn, Math.min(maxTurn, yawDiff));
            killer.facingYaw = killer.chainsawYaw;

            const targetX = killer.position.x + Math.sin(killer.chainsawYaw) * sprintSpeed * dt;
            const targetZ = killer.position.z + Math.cos(killer.chainsawYaw) * sprintSpeed * dt;
            killer.position.x = targetX;
            killer.position.z = targetZ;
            this.collision.resolveMovement(killer.position, GAME_CONFIG.KILLER_RADIUS, GAME_CONFIG.KILLER_HEIGHT);
            killer.speed = sprintSpeed;
            killer.stance = 'sprint';
            killer.setAnimState('power_sprint');

            this.chainsawAudioTimer -= dt;
            if (this.chainsawAudioTimer <= 0) {
              this.chainsawAudioTimer = 0.14;
              this.emitToAll({
                type: 'sfx',
                kind: 'chainsaw_pulse',
                x: killer.position.x,
                y: 1.3,
                z: killer.position.z,
                num: 1.0,
                flag: isOverdrive,
              });
            }

            if (!isOverdrive) {
              killer.overdriveCharge = Math.min(1, killer.overdriveCharge + dt * HILLBILLY_POWER_CONFIG.OVERDRIVE_SPRINT_GAIN);
              if (killer.overdriveCharge >= 1) {
                killer.overdriveTimer = HILLBILLY_POWER_CONFIG.OVERDRIVE_DURATION;
                this.emitToAll({ type: 'sfx', kind: 'overdrive', x: killer.position.x, y: 1.4, z: killer.position.z });
                this.emitToastTo(killer, '🔥 OVERDRIVE! ชาร์จเร็วขึ้น 20%, คูลดาวน์ลด 10%, พุ่ง 12.2 m/s นาน 20 วิ!', 3.2);
              }
            }

            const inCurve = killer.chainsawSprintElapsed <= HILLBILLY_POWER_CONFIG.CURVE_WINDOW_SECONDS;
            killer.activeAction = {
              label: isOverdrive
                ? `🔥⛓️ OVERDRIVE SPRINT (${sprintSpeed.toFixed(1)} m/s)${inCurve ? ' • CURVE!' : ''}`
                : `⛓️ CHAINSAW SPRINT (${sprintSpeed.toFixed(1)} m/s)${inCurve ? ' • CURVE!' : ' • ล็อกมุมเลี้ยว'}`,
              progress: 1,
            };

            // A. Insta-Down Survivor hit
            for (const surv of this.survivors) {
              if ((surv.health !== 'healthy' && surv.health !== 'injured') || surv.insideLockerId) continue;
              if (Math.hypot(surv.position.x - killer.position.x, surv.position.z - killer.position.z) <= 1.32) {
                killer.chainsawSprinting = false;
                killer.chainsawCharge = 0;
                killer.chainsawSprintElapsed = 0;
                killer.startPowerCooldown('chainsaw_hit', HILLBILLY_POWER_CONFIG.HIT_COOLDOWN * cdMult);
                killer.bloodlustTier = 0;
                killer.chaseDuration = 0;
                this.emitToAll({ type: 'sfx', kind: 'weapon_slash', x: surv.position.x, y: 1.2, z: surv.position.z, flag: true });
                this.emitToAll({ type: 'blood_pool', x: surv.position.x, z: surv.position.z });
                this.emitToAll({ type: 'blood_spray', x: surv.position.x, y: 1.15, z: surv.position.z, count: 22 });

                if (surv.enduranceTimer > 0 && surv.health === 'injured') {
                  surv.enduranceTimer = 0;
                  surv.hitSpeedBoostTimer = GAME_CONFIG.SURVIVOR_HIT_BOOST_DURATION;
                  this.emitToAll({ type: 'sfx', kind: 'dead_hard', x: surv.position.x, y: 1.2, z: surv.position.z });
                  this.emitToastAll(`🛡️ ENDURANCE! ${surv.name} รอดจากเลื่อยยนต์หวุดหวิด!`, 2.6);
                } else {
                  surv.health = 'dying';
                  surv.recoverProgress = 0;
                  surv.healProgress = 0;
                  surv.selfHealProgress = 0;
                  this.emitToAll({ type: 'sfx', kind: 'scream', x: surv.position.x, y: 1.4, z: surv.position.z, flag: false });
                  this.awardBP(killer, 'deviousness', 850, 'Chainsaw Insta-Down!');
                  if (this.corruptRemaining > 0) this.unblockCorruptGenerators();
                  this.emitToastAll(`⛓️💥 CHAINSAW INSTA-DOWN! ${surv.name} ถูกเลื่อยยนต์ฟันล้มทันที!`, 3.0);
                }
                return;
              }
            }

            // B. Shred Dropped Pallet
            for (const pal of this.map.pallets) {
              if (pal.state !== 'dropped') continue;
              if (Math.hypot(pal.position.x - killer.position.x, pal.position.z - killer.position.z) <= 1.55) {
                pal.state = 'broken';
                if (pal.colliderId) this.collision.setBoxEnabled(pal.colliderId, false);
                killer.chainsawSprinting = false;
                killer.chainsawCharge = 0;
                killer.chainsawSprintElapsed = 0;
                killer.bloodlustTier = 0;
                killer.chaseDuration = 0;
                killer.startPowerCooldown('chainsaw_pallet', HILLBILLY_POWER_CONFIG.PALLET_SHRED_COOLDOWN * cdMult);
                this.emitToAll({ type: 'wood_splinters', x: pal.position.x, y: 0.75, z: pal.position.z, count: 22 });
                this.emitToAll({ type: 'sfx', kind: 'pallet_slam', x: pal.position.x, y: 0.8, z: pal.position.z, flag: true });
                this.awardBP(killer, 'deviousness', 250, 'เลื่อยยนต์ตัด Pallet');
                this.emitToastAll(`⛓️💥 เลื่อยยนต์ตัดทำลาย ${pal.labelTh} ขาดกระจุยทันที!`, 2.2);
                return;
              }
            }

            // C. Wall Bump (framerate-independent threshold!)
            const stepDist = sprintSpeed * dt;
            if (Math.hypot(killer.position.x - targetX, killer.position.z - targetZ) > Math.max(0.015, stepDist * 0.42)) {
              const bumpDur = HILLBILLY_POWER_CONFIG.BUMP_STUN_DURATION * cdMult;
              killer.chainsawSprinting = false;
              killer.chainsawCharge = 0;
              killer.chainsawSprintElapsed = 0;
              killer.chainsawBumpDuration = bumpDur;
              killer.chainsawBumpTimer = bumpDur;
              this.emitToAll({ type: 'sfx', kind: 'chainsaw_bump', x: killer.position.x, y: 1.3, z: killer.position.z });
              this.emitToastTo(killer, `💥 เลื่อยยนต์กระแทกสิ่งกีดขวาง! ติดสถานะชะงัก ${bumpDur.toFixed(1)} วินาที`, 2.2);
            }
            return;
          }
        } else if (intent.useItem && canUsePowerNow) {
          if (killer.powerCooldownKind === 'chainsaw_cancel') {
            killer.powerCooldownTimer = 0;
            killer.powerCooldownKind = 'none';
          }
          const revTime = isOverdrive
            ? HILLBILLY_POWER_CONFIG.REV_DURATION_OVERDRIVE
            : HILLBILLY_POWER_CONFIG.REV_DURATION_NORMAL;
          killer.chainsawCharge = Math.min(1, killer.chainsawCharge + dt / revTime);
          killer.chainsawOverdriveGraceTimer = HILLBILLY_POWER_CONFIG.OVERDRIVE_DECAY_GRACE;
          powerSpeedOverride = HILLBILLY_POWER_CONFIG.REV_MOVE_SPEED;
          powerBlocksAttack = true;
          this.chainsawAudioTimer -= dt;
          if (this.chainsawAudioTimer <= 0) {
            this.chainsawAudioTimer = 0.16;
            this.emitToAll({
              type: 'sfx',
              kind: 'chainsaw_pulse',
              x: killer.position.x,
              y: 1.3,
              z: killer.position.z,
              num: killer.chainsawCharge,
              flag: isOverdrive,
            });
          }
          if (!isOverdrive) {
            killer.overdriveCharge = Math.min(1, killer.overdriveCharge + dt * HILLBILLY_POWER_CONFIG.OVERDRIVE_REV_GAIN);
            if (killer.overdriveCharge >= 1) {
              killer.overdriveTimer = HILLBILLY_POWER_CONFIG.OVERDRIVE_DURATION;
              this.emitToAll({ type: 'sfx', kind: 'overdrive', x: killer.position.x, y: 1.4, z: killer.position.z });
              this.emitToastTo(killer, '🔥 OVERDRIVE ACTIVATED! ชาร์จเร็วขึ้น 20%, คูลดาวน์ลด 10%, พุ่ง 12.2 m/s!', 3.0);
            }
          }
          killer.activeAction = {
            label: isOverdrive
              ? '🔥⛓️ กำลังเร่ง Overdrive Chainsaw (2.0s)...'
              : '⛓️ กำลังเร่งเครื่องเลื่อยยนต์ (Chainsaw Rev • 2.5s)...',
            progress: killer.chainsawCharge,
          };
          if (killer.chainsawCharge >= 1) {
            killer.chainsawSprinting = true;
            killer.chainsawSprintElapsed = 0;
            killer.bloodlustTier = 0;
            killer.chaseDuration = 0;
            killer.chainsawYaw = isHuman
              ? killer.yaw + Math.PI
              : Math.hypot(intent.moveX, intent.moveZ) > 0.05
                ? Math.atan2(intent.moveX, intent.moveZ)
                : killer.facingYaw;
            return;
          }
        } else {
          if (
            killer.chainsawCharge >= HILLBILLY_POWER_CONFIG.CANCEL_REV_THRESHOLD &&
            killer.powerCooldownTimer <= 0
          ) {
            killer.startPowerCooldown('chainsaw_cancel', HILLBILLY_POWER_CONFIG.CANCEL_PUTAWAY_COOLDOWN);
            powerBlocksAttack = true;
          }
          killer.chainsawCharge = Math.max(0, killer.chainsawCharge - dt * 1.15);
        }
      }

      // === 5. THE PALE MATRON (NURSE): Authoritative Blink, Landing Validation, 1.5s Chain Blink & Mandatory Fatigue! ===
      if (killer.killerId === 'nurse') {
        if (killer.blinkTraveling) {
          killer.activeAction = {
            label: killer.blinkUsedCount >= 1 ? '⚡ กำลัง Chain Blink ทะลุสิ่งกีดขวาง!' : '🩺 กำลังวาร์ปทะลุสิ่งกีดขวาง (Blink)...',
            progress: 1,
          };
          return;
        }

        if (killer.blinkFatigueTimer > 0) {
          powerSpeedOverride = NURSE_BLINK_CONFIG.FATIGUE_MOVE_SPEED;
          powerBlocksAttack = true;
          killer.activeAction = {
            label: `😮‍💨 อาการเหนื่อยหอบ (Fatigue • ${killer.blinkFatigueTimer.toFixed(1)}s — ฟัน/วาร์ปไม่ได้)`,
            progress: 1 - killer.blinkFatigueTimer / Math.max(0.5, killer.blinkFatigueDuration),
          };
        } else {
          const isChain = killer.blinkUsedCount > 0;
          const canCharge =
            killer.blinkCharges > 0 &&
            canUsePowerNow &&
            (!isChain || killer.blinkChainTimer > 0 || killer.blinkCharging);

          const forceReleaseFromMaxHold =
            killer.blinkCharging && killer.nurseFullHoldTimer >= NURSE_BLINK_CONFIG.MAX_FULL_CHARGE_HOLD_SEC;

          if (intent.useItem && canCharge && !forceReleaseFromMaxHold) {
            const maxChargeSec = isChain
              ? NURSE_BLINK_CONFIG.CHAIN_CHARGE_MAX_SEC
              : NURSE_BLINK_CONFIG.FIRST_CHARGE_MAX_SEC;
            killer.blinkCharging = true;
            killer.blinkChargeHoldTime += dt;
            killer.blinkCharge = Math.min(1, killer.blinkCharge + dt / maxChargeSec);
            if (killer.blinkCharge >= 0.999) {
              killer.nurseFullHoldTimer += dt;
            } else {
              killer.nurseFullHoldTimer = 0;
            }
            powerSpeedOverride = NURSE_BLINK_CONFIG.CHARGE_MOVE_SPEED;
            powerBlocksAttack = true;

            this.nurseChargeAudioTimer -= dt;
            if (this.nurseChargeAudioTimer <= 0) {
              this.nurseChargeAudioTimer = 0.22;
              this.emitToAll({
                type: 'sfx',
                kind: 'nurse_charge',
                x: killer.position.x,
                y: 1.5,
                z: killer.position.z,
                num: killer.blinkCharge,
              });
            }

            const desiredDist = computeBlinkChargeDistance(killer.blinkCharge, isChain);
            killer.activeAction = {
              label: isChain
                ? `⚡ ชาร์จ Chain Blink #2 (${desiredDist.toFixed(1)}m)`
                : `🩺 ชาร์จวาร์ป Blink (${desiredDist.toFixed(1)}m)`,
              progress: killer.blinkCharge,
            };
          } else if (killer.blinkCharging) {
            killer.blinkCharging = false;
            killer.nurseFullHoldTimer = 0;
            const aimYaw = isHuman
              ? killer.yaw + Math.PI
              : Math.hypot(intent.moveX, intent.moveZ) > 0.05
                ? Math.atan2(intent.moveX, intent.moveZ)
                : killer.facingYaw;
            const aimX = Math.sin(aimYaw);
            const aimZ = Math.cos(aimYaw);
            const desiredDist = computeBlinkChargeDistance(killer.blinkCharge, isChain);
            const maxDist = isChain
              ? NURSE_BLINK_CONFIG.CHAIN_BLINK_MAX_DIST
              : NURSE_BLINK_CONFIG.FIRST_BLINK_MAX_DIST;
            const landing = computeValidatedBlinkLanding(
              killer.position.x,
              killer.position.z,
              aimX,
              aimZ,
              desiredDist,
              maxDist,
              this.collision,
            );
            killer.blinkCharge = 0;
            killer.blinkChargeHoldTime = 0;

            if (landing.valid) {
              killer.blinkCharges = Math.max(0, killer.blinkCharges - 1);
              killer.blinkRechargeTimer = 0;
              killer.blinkChainTimer = 0;
              killer.bloodlustTier = 0;
              killer.chaseDuration = 0;
              killer.blinkStartPos.copy(killer.position);
              killer.blinkTargetPos.set(landing.x, 0, landing.z);
              killer.blinkTravelDuration = Math.max(
                NURSE_BLINK_CONFIG.BLINK_TRAVEL_MIN_SEC,
                Math.min(NURSE_BLINK_CONFIG.BLINK_TRAVEL_MAX_SEC, landing.actualDist / NURSE_BLINK_CONFIG.BLINK_TRAVEL_SPEED),
              );
              killer.blinkTravelTimer = killer.blinkTravelDuration;
              killer.blinkTraveling = true;
              killer.facingYaw = aimYaw;

              this.emitToAll({
                type: 'cloak_smoke',
                x: killer.position.x,
                y: 1.0,
                z: killer.position.z,
                uncloaking: false,
                count: 14,
              });
              this.emitToAll({
                type: 'sfx',
                kind: 'nurse_blink',
                x: killer.position.x,
                y: 1.5,
                z: killer.position.z,
                flag: isChain,
              });
              if (landing.piercedObstacle) {
                this.awardBP(killer, 'deviousness', 120, 'Blink ทะลุสิ่งกีดขวาง');
              }
              return;
            } else {
              this.emitToastTo(killer, '⚠️ ชาร์จระยะไม่พอทะลุกำแพงหนา — ลองชาร์จนานขึ้น!', 2.0);
            }
          } else if (killer.blinkChainTimer > 0) {
            powerSpeedOverride = NURSE_BLINK_CONFIG.CHAIN_MOVE_SPEED;
            const maxWin =
              killer.blinkUsedCount >= 2
                ? NURSE_BLINK_CONFIG.POST_SECOND_BLINK_WINDOW
                : NURSE_BLINK_CONFIG.CHAIN_WINDOW_SECONDS;
            killer.activeAction = {
              label:
                killer.blinkCharges > 0
                  ? `⚡ หน้าต่าง Chain Blink (${killer.blinkChainTimer.toFixed(1)}s) — คลิกขวา: วาร์ปซ้ำ • คลิกซ้าย: ฟัน!`
                  : `🗡️ หน้าต่างฟันหลังวาร์ป (${killer.blinkChainTimer.toFixed(1)}s) — คลิกซ้ายโจมตี!`,
              progress: Math.max(0, Math.min(1, killer.blinkChainTimer / maxWin)),
            };
          }
        }
      }
    }

    // Killer Bot window vault & context interact (blocked during power channel / recovery!)
    if (!isHuman && intent.secondary && !killer.carryingSurvivorId && !killer.isPowerLockedForInteract()) {
      for (const win of this.map.windows) {
        if (Math.hypot(killer.position.x - win.position.x, killer.position.z - win.position.z) <= 1.85) {
          this.startVaultAcross(killer, win.position, win.rotationY, false, win.id);
          return;
        }
      }
    }
    if (!isHuman && intent.interact && !killer.isPowerLockedForInteract()) {
      if (this.tryKillerContextAction(killer)) return;
    }

    // Basic Attack / Lunge
    if (!powerBlocksAttack && intent.attack && killer.attackCooldownTimer <= 0 && killer.attackLungeTimer <= 0) {
      if (!isHuman && Math.hypot(intent.moveX, intent.moveZ) > 0.05) {
        killer.facingYaw = Math.atan2(intent.moveX, intent.moveZ);
      } else if (isHuman) {
        killer.facingYaw = killer.yaw + Math.PI;
      }
      let lungeDur: number = GAME_CONFIG.ATTACK_LUNGE_DURATION;
      if (killer.killerId === 'nurse' && killer.blinkChainTimer > 0) {
        killer.blinkSwungInChain = true;
        killer.blinkChainTimer = 0;
        lungeDur = NURSE_BLINK_CONFIG.BLINK_LUNGE_DURATION;
      }
      killer.attackLungeTimer = lungeDur;
      killer.setAnimState('attack');
      this.emitToAll({ type: 'sfx', kind: 'weapon_slash', x: killer.position.x, y: 1.4, z: killer.position.z, flag: false });
      return;
    }

    // Movement
    const isMoving = Math.hypot(intent.moveX, intent.moveZ) > 0.05;
    const killerBase = KILLER_BY_ID[killer.killerId].baseSpeed;
    const bloodlustBonus =
      killer.carryingSurvivorId || killer.isCloaked ? 0 : killer.bloodlustTier * GAME_CONFIG.BLOODLUST_BONUS_PER_TIER;
    const baseSpeed =
      powerSpeedOverride !== null
        ? powerSpeedOverride
        : killer.carryingSurvivorId
          ? GAME_CONFIG.KILLER_CARRY_SPEED
          : killerBase + bloodlustBonus;
    const wipeSlow = killer.attackCooldownTimer > 0 ? 0.52 : 1.0;
    const speed = isMoving ? baseSpeed * wipeSlow : 0;

    killer.speed = speed;
    killer.stance = isMoving ? 'sprint' : 'idle';
    if (isHuman) {
      killer.facingYaw = killer.yaw + Math.PI;
    } else if (isMoving) {
      killer.facingYaw = this.lerpAngle(killer.facingYaw, Math.atan2(intent.moveX, intent.moveZ), Math.min(1, dt * 11));
    }

    if (speed > 0) {
      killer.position.x += intent.moveX * speed * dt;
      killer.position.z += intent.moveZ * speed * dt;
      this.collision.resolveMovement(killer.position, GAME_CONFIG.KILLER_RADIUS, GAME_CONFIG.KILLER_HEIGHT);

      // Authentic DBD Trapper Self-Trap Check!
      if (killer.killerId === 'trapper') {
        for (const trap of this.bearTraps) {
          if (trap.state !== 'armed') continue;
          const dSelf = Math.hypot(killer.position.x - trap.position.x, killer.position.z - trap.position.z);
          if (dSelf > 1.25 && (trap.armedGraceTimer ?? 0) > 0) {
            trap.armedGraceTimer = 0;
          }
          if ((trap.armedGraceTimer ?? 0) <= 0 && dSelf <= TRAPPER_POWER_CONFIG.SELF_TRIGGER_RADIUS) {
            trap.state = 'disarmed';
            trap.disarmProgress = 0;
            trap.escapeProgress = 0;
            killer.stunTimer = TRAPPER_POWER_CONFIG.SELF_TRAP_STUN_SECONDS;
            killer.trapPlaceProgress = 0;
            killer.attackLungeTimer = 0;
            killer.speed = 0;
            this.emitToAll({ type: 'sfx', kind: 'bear_trap_snap', x: trap.position.x, y: 0.35, z: trap.position.z });
            if (killer.carryingSurvivorId) {
              const dropped = this.survivors.find((s) => s.id === killer.carryingSurvivorId);
              killer.carryingSurvivorId = null;
              if (dropped) {
                dropped.carriedByKiller = false;
                dropped.health = 'injured';
                dropped.position.set(killer.position.x, 0, killer.position.z);
                this.collision.resolveMovement(dropped.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
                dropped.hitSpeedBoostTimer = 1.6;
                this.emitToastAll(`🪤💥 The Ironjaw เหยียบกับดักตัวเอง! ชะงัก 2.0 วิ และ ${dropped.name} หลุดจากบ่า!`, 3.2);
              }
            } else {
              this.emitToastTo(killer, '🪤💥 เหยียบกับดักเหล็กของตัวเอง! ติดสถานะชะงัก 2.0 วินาที', 2.4);
            }
            return;
          }
        }
      }

      if (killer.killerId !== 'nurse') {
        killer.footstepAccum += dt;
        if (killer.footstepAccum >= 0.5) {
          killer.footstepAccum = 0;
          this.emitToAll({
            type: 'sfx',
            kind: 'footstep',
            x: killer.position.x,
            y: 0.1,
            z: killer.position.z,
            flag: true,
            flag2: false,
            str: 'killer',
            sourceActorId: killer.id,
          });
        }
      }
    }

    if (killer.attackLungeTimer > 0) killer.setAnimState('attack');
    else if (killer.carryingSurvivorId) killer.setAnimState('carry');
    else if (killer.blinkFatigueTimer > 0) killer.setAnimState('stun');
    else if (
      killer.cloakChannelTarget !== null ||
      killer.hatchetWinding ||
      killer.chainsawCharge > 0.05 ||
      killer.blinkCharging
    ) {
      killer.setAnimState('power_charge');
    } else if ((killer.uncloakBoostTimer > 0 && isMoving) || killer.blinkTraveling) {
      killer.setAnimState('power_sprint');
    } else killer.setAnimState(isMoving ? 'walk' : 'idle');
  }

  private tryKillerContextAction(killer: ServerActor): boolean {
    if (killer.isBusy() || killer.isPowerLockedForInteract()) return false;

    if (killer.carryingSurvivorId) {
      for (const hook of this.map.hooks) {
        if (hook.state !== 'ready') continue;
        if (Math.hypot(killer.position.x - hook.position.x, killer.position.z - hook.position.z) <= 2.35) {
          killer.actionLockKind = 'hook';
          killer.actionLockTargetId = hook.id;
          killer.actionLockTimer = 0.85;
          killer.actionLockTotalDuration = 0.85;
          killer.facingYaw = Math.atan2(hook.position.x - killer.position.x, hook.position.z - killer.position.z);
          return true;
        }
      }
      return false;
    }

    if (this.activeHatch && this.activeHatch.state === 'open') {
      if (
        Math.hypot(killer.position.x - this.activeHatch.position.x, killer.position.z - this.activeHatch.position.z) <=
        GAME_CONFIG.HATCH_INTERACT_RANGE + 0.15
      ) {
        this.closeHatchByKiller();
        return true;
      }
    }

    if (killer.killerId === 'trapper') {
      for (const surv of this.survivors) {
        if (!surv.trappedInId) continue;
        if (Math.hypot(killer.position.x - surv.position.x, killer.position.z - surv.position.z) <= 2.2) {
          killer.actionLockKind = 'grab_trapped';
          killer.actionLockTargetId = surv.id;
          killer.actionLockTimer = 0.95;
          killer.actionLockTotalDuration = 0.95;
          killer.facingYaw = Math.atan2(surv.position.x - killer.position.x, surv.position.z - killer.position.z);
          return true;
        }
      }
    }

    for (const surv of this.survivors) {
      if (surv.health !== 'dying' || surv.carriedByKiller) continue;
      if (Math.hypot(killer.position.x - surv.position.x, killer.position.z - surv.position.z) <= 2.05) {
        if (killer.isCloaked) {
          this.emitToastTo(killer, '🔔 ต้องสั่นระฆังปรากฏตัว (Uncloak) ก่อนจึงจะอุ้มเหยื่อได้', 1.8);
          return false;
        }
        killer.actionLockKind = 'pickup';
        killer.actionLockTargetId = surv.id;
        killer.actionLockTimer = GAME_CONFIG.PICKUP_DURATION;
        killer.actionLockTotalDuration = GAME_CONFIG.PICKUP_DURATION;
        killer.facingYaw = Math.atan2(surv.position.x - killer.position.x, surv.position.z - killer.position.z);
        return true;
      }
    }

    for (const pal of this.map.pallets) {
      if (pal.state !== 'dropped') continue;
      if (Math.hypot(killer.position.x - pal.position.x, killer.position.z - pal.position.z) <= 2.25) {
        killer.actionLockKind = 'break_pallet';
        killer.actionLockTargetId = pal.id;
        killer.actionLockTimer = GAME_CONFIG.PALLET_BREAK_DURATION;
        killer.actionLockTotalDuration = GAME_CONFIG.PALLET_BREAK_DURATION;
        killer.facingYaw = Math.atan2(pal.position.x - killer.position.x, pal.position.z - killer.position.z);
        return true;
      }
    }

    for (const gen of this.map.generators) {
      if (gen.state !== 'incomplete' || gen.progress <= 0.02 || gen.regressing) continue;
      if (Math.hypot(killer.position.x - gen.position.x, killer.position.z - gen.position.z) <= 2.35) {
        killer.actionLockKind = 'kick_gen';
        killer.actionLockTargetId = gen.id;
        killer.actionLockTimer = GAME_CONFIG.GENERATOR_KICK_DURATION;
        killer.actionLockTotalDuration = GAME_CONFIG.GENERATOR_KICK_DURATION;
        killer.facingYaw = Math.atan2(gen.position.x - killer.position.x, gen.position.z - killer.position.z);
        return true;
      }
    }

    for (const win of this.map.windows) {
      if (Math.hypot(killer.position.x - win.position.x, killer.position.z - win.position.z) <= 1.75) {
        this.startVaultAcross(killer, win.position, win.rotationY, false, win.id);
        return true;
      }
    }

    for (const lock of this.map.lockers) {
      if (!isInFrontOfLocker(killer.position.x, killer.position.z, lock, 2.05)) continue;
      const doorFaceX = lock.position.x + lock.frontNormal.x * 0.58;
      const doorFaceZ = lock.position.z + lock.frontNormal.z * 0.58;
      if (!this.collision.hasVisionLineOfSight(killer.position.x, killer.position.z, doorFaceX, doorFaceZ)) {
        continue;
      }
      if (killer.isCloaked) {
        this.emitToastTo(killer, '🔔 ต้องปรากฏตัว (Uncloak) ก่อนจึงจะเปิดตรวจตู้ Locker ได้', 1.8);
        return false;
      }

      const frontPos = getLockerFrontPosition(lock, 1.05);
      killer.position.x = frontPos.x;
      killer.position.z = frontPos.z;
      killer.facingYaw = Math.atan2(lock.position.x - killer.position.x, lock.position.z - killer.position.z);
      this.emitToAll({
        type: 'sfx',
        kind: 'locker_door',
        x: lock.position.x,
        y: 1.2,
        z: lock.position.z,
        str: 'killer_open',
      });

      if (lock.state === 'occupied' && lock.occupantId) {
        const hiding = this.survivors.find((s) => s.id === lock.occupantId);
        const grabDur = GAME_CONFIG.LOCKER_KILLER_GRAB_DURATION;
        triggerLockerDoorAnim(lock, 'killer_grab', grabDur);
        killer.actionLockKind = 'locker_grab';
        killer.actionLockTargetId = lock.id;
        killer.actionLockTimer = grabDur;
        killer.actionLockTotalDuration = grabDur;
        if (hiding) {
          const outYaw = Math.atan2(lock.frontNormal.x, lock.frontNormal.z);
          hiding.lockerTransition = {
            lockerId: lock.id,
            phase: 'grabbed',
            fast: true,
            elapsed: 0,
            duration: grabDur,
            startX: hiding.position.x,
            startZ: hiding.position.z,
            targetX: frontPos.x,
            targetZ: frontPos.z,
            targetYaw: outYaw,
          };
          this.emitToAll({ type: 'sfx', kind: 'scream', x: lock.position.x, y: 1.4, z: lock.position.z, flag: false });
        }
      } else if (killer.killerId === 'huntress' && killer.hatchets < killer.hatchetMax) {
        triggerLockerDoorAnim(lock, 'killer_search', HUNTRESS_POWER_CONFIG.LOCKER_RELOAD_DURATION);
        killer.actionLockKind = 'reload_hatchets';
        killer.actionLockTargetId = lock.id;
        killer.actionLockTimer = HUNTRESS_POWER_CONFIG.LOCKER_RELOAD_DURATION;
        killer.actionLockTotalDuration = HUNTRESS_POWER_CONFIG.LOCKER_RELOAD_DURATION;
      } else {
        triggerLockerDoorAnim(lock, 'killer_search', GAME_CONFIG.LOCKER_KILLER_SEARCH_DURATION);
        killer.actionLockKind = 'locker';
        killer.actionLockTargetId = lock.id;
        killer.actionLockTimer = GAME_CONFIG.LOCKER_KILLER_SEARCH_DURATION;
        killer.actionLockTotalDuration = GAME_CONFIG.LOCKER_KILLER_SEARCH_DURATION;
      }
      return true;
    }

    if (killer.killerId === 'trapper' && killer.trapsCarried < TRAPPER_POWER_CONFIG.MAX_CARRIED) {
      for (const trap of this.bearTraps) {
        if (trap.state !== 'disarmed') continue;
        if (Math.hypot(killer.position.x - trap.position.x, killer.position.z - trap.position.z) <= 2.15) {
          killer.actionLockKind = 'pickup_trap';
          killer.actionLockTargetId = trap.id;
          killer.actionLockTimer = TRAPPER_POWER_CONFIG.PICKUP_DURATION;
          killer.actionLockTotalDuration = TRAPPER_POWER_CONFIG.PICKUP_DURATION;
          killer.facingYaw = Math.atan2(trap.position.x - killer.position.x, trap.position.z - killer.position.z);
          return true;
        }
      }
    }

    return false;
  }

  private spawnHuntressHatchet(killer: ServerActor, windup: number, isHuman: boolean, intent: BotIntent): void {
    const chargeNorm = Math.max(
      0,
      Math.min(1, (windup - HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC) / (1 - HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC)),
    );
    const speed =
      HUNTRESS_POWER_CONFIG.MIN_THROW_SPEED +
      chargeNorm * (HUNTRESS_POWER_CONFIG.MAX_THROW_SPEED - HUNTRESS_POWER_CONFIG.MIN_THROW_SPEED);
    const dir = new THREE.Vector3();
    if (isHuman) {
      // Derive exact FPS camera look direction from validated server yaw & pitch!
      const cosP = Math.cos(killer.pitch);
      dir.set(-Math.sin(killer.yaw) * cosP, Math.sin(killer.pitch), -Math.cos(killer.yaw) * cosP).normalize();
    } else {
      const aimYaw = Math.hypot(intent.moveX, intent.moveZ) > 0.05 ? Math.atan2(intent.moveX, intent.moveZ) : killer.facingYaw;
      dir.set(Math.sin(aimYaw), 0.04, Math.cos(aimYaw)).normalize();
    }

    const origin = new THREE.Vector3(killer.position.x, 1.56, killer.position.z).addScaledVector(dir, 0.55);
    this.hatchets.push({
      id: `hatchet_${this.nextHatchetId++}`,
      position: origin,
      velocity: dir.multiplyScalar(speed),
      age: 0,
    });
  }

  private tryResolveKillerMeleeHit(killer: ServerActor): boolean {
    const fwdX = Math.sin(killer.facingYaw);
    const fwdZ = Math.cos(killer.facingYaw);

    for (const surv of this.survivors) {
      if ((surv.health !== 'healthy' && surv.health !== 'injured') || surv.insideLockerId) continue;
      const dx = surv.position.x - killer.position.x;
      const dz = surv.position.z - killer.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > GAME_CONFIG.ATTACK_RANGE) continue;

      const dot = (dx * fwdX + dz * fwdZ) / (dist || 1);
      if (dot < 0.25 && dist > 1.1) continue;
      if (!this.collision.hasVisionLineOfSight(killer.position.x, killer.position.z, surv.position.x, surv.position.z)) continue;

      this.emitToAll({ type: 'sfx', kind: 'weapon_slash', x: surv.position.x, y: 1.25, z: surv.position.z, flag: true });
      this.emitToAll({ type: 'blood_pool', x: surv.position.x, z: surv.position.z });
      this.emitToAll({ type: 'blood_spray', x: surv.position.x, y: 1.15, z: surv.position.z, count: 18 });
      killer.bloodlustTier = 0;
      killer.chaseDuration = 0;

      if (surv.enduranceTimer > 0 && surv.health === 'injured') {
        surv.enduranceTimer = 0;
        surv.hitSpeedBoostTimer = GAME_CONFIG.SURVIVOR_HIT_BOOST_DURATION;
        this.emitToAll({ type: 'sfx', kind: 'dead_hard', x: surv.position.x, y: 1.25, z: surv.position.z });
        this.emitToastAll(`🛡️ ENDURANCE! ${surv.name} รับการฟันไว้ได้และพุ่งหนี!`, 2.6);
        return true;
      }

      const isBlinkSpecialAttack = killer.killerId === 'nurse' && killer.blinkUsedCount > 0;
      this.emitToAll({ type: 'sfx', kind: 'scream', x: surv.position.x, y: 1.25, z: surv.position.z, flag: false });
      if (killer.killerId === 'wraith' && killer.uncloakBoostTimer > 0) {
        this.awardBP(killer, 'deviousness', 500, 'Surprise Attack หลังล่องหน!');
      } else if (isBlinkSpecialAttack) {
        this.awardBP(killer, 'deviousness', 350, 'Blink โจมตีพิเศษ (Blink Strike)');
      }

      if (!isBlinkSpecialAttack && killer.hasPerk('sloppy_butcher')) {
        const sbTier = killer.getPerkTier('sloppy_butcher');
        surv.mangledTimer = sbTier === 3 ? 65 : sbTier === 2 ? 55 : 45;
      }

      if (surv.health === 'healthy') {
        surv.health = 'injured';
        surv.hitSpeedBoostTimer = GAME_CONFIG.SURVIVOR_HIT_BOOST_DURATION;
        this.awardBP(killer, 'brutality', 300, 'ฟันเหยื่อบาดเจ็บ (Hit)');
        this.emitToastAll(`🩸 ${surv.name} ถูกโจมตี! เข้าสู่สถานะบาดเจ็บ (Injured)`, 2.2);
      } else {
        surv.health = 'dying';
        surv.recoverProgress = 0;
        surv.healProgress = 0;
        surv.selfHealProgress = 0;
        this.awardBP(killer, 'brutality', 500, 'ฟันเหยื่อล้มลง (Down)');
        this.emitToastAll(`💥 ${surv.name} ล้มลงแล้ว! (Dying State)`, 2.4);

        if (this.corruptRemaining > 0) this.unblockCorruptGenerators();

        if (!isBlinkSpecialAttack && killer.hasPerk('jolt')) {
          const joltTier = killer.getPerkTier('jolt');
          const joltPct = joltTier === 3 ? 0.08 : joltTier === 2 ? 0.07 : 0.06;
          let exploded = 0;
          for (const gen of this.map.generators) {
            if (gen.state !== 'incomplete') continue;
            if (Math.hypot(gen.position.x - surv.position.x, gen.position.z - surv.position.z) <= 32) {
              gen.progress = Math.max(0, gen.progress - joltPct);
              gen.regressing = true;
              this.emitToAll({ type: 'gen_sparks', x: gen.position.x, y: 1.35, z: gen.position.z, count: 20, explosion: true });
              this.emitLoudNoise(gen.position.x, 1.8, gen.position.z, 'Overload ระเบิด Generator!', true);
              exploded++;
            }
          }
          if (exploded > 0) {
            this.emitToAll({ type: 'sfx', kind: 'explosion', x: surv.position.x, y: 1.4, z: surv.position.z, atten: 0.75 });
            this.emitToastAll(`💥 OVERLOAD ทำงาน! Generator รอบข้าง ${exploded} เครื่องระเบิดและถดถอย (-${Math.round(joltPct * 100)}%)`, 2.8);
          }
        }
      }
      return true;
    }
    return false;
  }

  private unblockCorruptGenerators(): void {
    this.corruptRemaining = 0;
    for (const g of this.map.generators) {
      if (g.state === 'blocked') {
        g.state = 'incomplete';
        g.corruptTimer = 0;
      }
    }
  }

  private completeGenerator(gen: GeneratorEntity): void {
    gen.state = 'completed';
    gen.progress = 1;
    gen.regressing = false;
    this.gensCompleted += 1;

    this.emitToAll({ type: 'gen_sparks', x: gen.position.x, y: 1.4, z: gen.position.z, count: 26, explosion: true });
    this.emitToAll({ type: 'sfx', kind: 'gen_complete', x: gen.position.x, y: 2.0, z: gen.position.z });
    for (const s of this.survivors) {
      if (!s.isBot && Math.hypot(s.position.x - gen.position.x, s.position.z - gen.position.z) < 8) {
        this.awardBP(s, 'objectives', 1250, 'ซ่อม Generator เสร็จสมบูรณ์!');
      }
    }
    this.emitLoudNoise(gen.position.x, 3.8, gen.position.z, `ซ่อม ${gen.labelTh} สำเร็จ!`, true);

    if (this.killer.hasPerk('bitter_murmur')) {
      this.bitterRevealIds.clear();
      const allFiveDone = this.gensCompleted >= GAME_CONFIG.GENERATORS_REQUIRED;
      for (const s of this.survivors) {
        if (!s.isPlayableOnMap() || s.insideLockerId) continue;
        if (allFiveDone || Math.hypot(s.position.x - gen.position.x, s.position.z - gen.position.z) <= 16) {
          this.bitterRevealIds.add(s.id);
        }
      }
      if (this.bitterRevealIds.size > 0) {
        const bmTier = this.killer.getPerkTier('bitter_murmur');
        const dur = allFiveDone ? (bmTier === 3 ? 12 : bmTier === 2 ? 10 : 8) : bmTier === 3 ? 6 : bmTier === 2 ? 5 : 4;
        this.bitterMurmurTimer = dur;
        this.emitToastTo(
          this.killer,
          allFiveDone
            ? `👁️‍🗨️ Dark Echo: เปิดเผย Aura ของผู้รอดชีวิตทุกคนทั้งแผนที่ ${dur} วินาที!`
            : `👁️‍🗨️ Dark Echo: ตรวจพบ Survivor ใกล้ ${gen.labelTh} นาน ${dur} วินาที!`,
          2.6,
        );
      }
    }

    const remaining = Math.max(0, GAME_CONFIG.GENERATORS_REQUIRED - this.gensCompleted);
    if (remaining > 0) {
      this.emitToastAll(`⚡ ซ่อม ${gen.labelTh} สำเร็จ! เหลืออีก ${remaining} เครื่อง`, 3.2);
    } else if (!this.gatesPowered) {
      this.powerExitGates('🚨 ซ่อม Generator ครบ 5 เครื่องแล้ว! ไปสับสวิตช์เปิดประตู Exit Gate เพื่อหลบหนี!');
    }
  }

  private powerExitGates(bannerMessage?: string): void {
    if (this.gatesPowered) return;
    this.gatesPowered = true;
    for (const gate of this.map.exitGates) {
      if (gate.state === 'unpowered') {
        gate.state = 'powered';
      }
    }
    this.emitToAll({ type: 'sfx', kind: 'gate_powered' });
    if (bannerMessage) this.emitToastAll(bannerMessage, 4.5);
  }

  private openExitGate(gate: ExitGateEntity): void {
    gate.state = 'open';
    gate.progress = 1;
    if (gate.doorColliderId) this.collision.setBoxEnabled(gate.doorColliderId, false);
    this.emitToAll({ type: 'sfx', kind: 'gate_powered' });
    this.emitLoudNoise(gate.switchPosition.x, 3.2, gate.switchPosition.z, `${gate.labelTh} เปิดออกแล้ว!`, true);
    this.triggerEndgameCollapse(
      `🔥 ${gate.labelTh} เปิดออกแล้ว! เริ่มนับถอยหลัง Dawn Collapse 2 นาที — รีบหลบหนีก่อน The Eclipse สังเวย!`,
    );
  }

  private triggerEndgameCollapse(message: string): void {
    if (this.egcActive) {
      this.emitToastAll(message, 3.6);
      return;
    }
    this.egcActive = true;
    this.egcRemaining = GAME_CONFIG.ENDGAME_COLLAPSE_SECONDS;
    this.emitToAll({ type: 'sfx', kind: 'egc_start' });
    this.emitToastAll(message, 4.6);
  }

  private trySurvivorHatchEscape(surv: ServerActor): boolean {
    if (!this.activeHatch || this.activeHatch.state !== 'open') return false;
    if (surv.carriedByKiller || surv.health === 'hooked' || !surv.isPlayableOnMap()) return false;
    if (
      Math.hypot(surv.position.x - this.activeHatch.position.x, surv.position.z - this.activeHatch.position.z) >
      GAME_CONFIG.HATCH_INTERACT_RANGE
    ) {
      return false;
    }
    surv.health = 'escaped';
    this.hatchEscaped = true;
    this.awardBP(surv, 'survival', 7000, 'หลบหนีผ่าน Hatch สำเร็จ!');
    this.emitToAll({ type: 'sfx', kind: 'gen_complete', x: this.activeHatch.position.x, y: 0.5, z: this.activeHatch.position.z });
    this.emitToastAll(`🕳️ ${surv.name} กระโดดลง Hatch หลบหนีพิเศษสำเร็จ!`, 3.8);
    return true;
  }

  private closeHatchByKiller(): void {
    if (!this.activeHatch || this.activeHatch.state !== 'open') return;
    this.activeHatch.state = 'closed';
    this.emitToAll({ type: 'sfx', kind: 'hatch_close', x: this.activeHatch.position.x, y: 0.4, z: this.activeHatch.position.z });
    this.awardBP(this.killer, 'deviousness', 500, 'เหยียบปิด Hatch');
    this.emitLoudNoise(this.activeHatch.position.x, 1.5, this.activeHatch.position.z, 'Killer ปิด Hatch แล้ว!', true);
    this.powerExitGates();
    this.triggerEndgameCollapse(
      '🔒 Killer เหยียบปิด Hatch แล้ว! ประตู Exit Gate เปิดไฟพร้อมใช้งาน และเริ่ม Dawn Collapse 2 นาที!',
    );
  }

  private performSelfUnhook(surv: ServerActor, isFourPercentKobe = false): void {
    const hook = this.map.hooks.find((h) => h.id === surv.hookedOnId);
    if (hook) {
      hook.state = 'ready';
      hook.occupantId = null;
    }
    surv.health = 'injured';
    surv.hookedOnId = null;
    surv.antiCampProgress = 0;
    surv.hookAttemptProgress = 0;
    surv.enduranceTimer = GAME_CONFIG.UNHOOK_ENDURANCE_DURATION;
    surv.hitSpeedBoostTimer = GAME_CONFIG.SURVIVOR_HIT_BOOST_DURATION;
    surv.position.y = 0;
    this.collision.resolveMovement(surv.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
    this.emitToAll({ type: 'sfx', kind: 'unhook_lift', x: surv.position.x, y: 2.1, z: surv.position.z });
    this.emitToAll({ type: 'sfx', kind: 'self_unhook', x: surv.position.x, y: 1.5, z: surv.position.z });
    this.awardBP(surv, 'survival', 1500, isFourPercentKobe ? 'ปลดตัวเอง 4% สำเร็จ! (Kobe!)' : 'ปลดตัวเองลงจากตะขอ (Self-Unhook)');
    this.emitLoudNoise(surv.position.x, 2.0, surv.position.z, `${surv.name} ปลดตัวเองลงจากตะขอ!`, true);
    this.emitToastAll(
      isFourPercentKobe
        ? `⚡ 4% KOBE!! ${surv.name} ดึงตัวเองหลุดจากตะขอได้อย่างปาฏิหาริย์! (+Endurance 5 วิ)`
        : `⚡ ANTI-FACE-CAMP! ${surv.name} ปลดตัวเองลงจากตะขอได้สำเร็จ! (+Endurance 5 วิ)`,
      3.4,
    );
  }

  // =========================================================================
  // WORLD SYSTEMS, HATCHETS, CHASE, SKILL CHECKS & MATCH END
  // =========================================================================
  private updateWorldSystems(dt: number): void {
    if (this.corruptRemaining > 0) {
      this.corruptRemaining = Math.max(0, this.corruptRemaining - dt);
      if (this.corruptRemaining <= 0) {
        this.unblockCorruptGenerators();
        this.emitToastAll('🕸️ Eclipse Seal หมดเวลาแล้ว — Generator ทุกเครื่องปลดล็อก!', 2.4);
      }
    }
    if (this.bbqAuraTimer > 0) {
      this.bbqAuraTimer = Math.max(0, this.bbqAuraTimer - dt);
      if (this.bbqAuraTimer <= 0) this.bbqRevealIds.clear();
    }
    if (this.bitterMurmurTimer > 0) {
      this.bitterMurmurTimer = Math.max(0, this.bitterMurmurTimer - dt);
      if (this.bitterMurmurTimer <= 0) this.bitterRevealIds.clear();
    }

    for (const h of this.map.hooks) {
      if (h.state === 'sabotaged' && h.sabotageTimer && h.sabotageTimer > 0) {
        h.sabotageTimer -= dt;
        if (h.sabotageTimer <= 0) {
          h.state = 'ready';
          h.sabotageTimer = 0;
        }
      }
    }

    this.updateHatchets(dt);

    // Generator regression & live welding sparks
    this.genSparkTimer -= dt;
    const emitSparks = this.genSparkTimer <= 0;
    if (emitSparks) this.genSparkTimer = 0.28 + Math.random() * 0.2;

    for (const gen of this.map.generators) {
      if (gen.state === 'incomplete' && gen.regressing && (gen.activeRepairers ?? 0) === 0) {
        gen.progress = Math.max(0, gen.progress - GAME_CONFIG.GENERATOR_REGRESS_RATE * dt);
        if (gen.progress <= 0) gen.regressing = false;
      }
      if (emitSparks && gen.state === 'incomplete') {
        if ((gen.activeRepairers ?? 0) > 0) {
          this.emitToAll({ type: 'gen_sparks', x: gen.position.x, y: 1.18, z: gen.position.z, count: 3, explosion: false });
        } else if (gen.regressing) {
          this.emitToAll({ type: 'gen_sparks', x: gen.position.x, y: 1.24, z: gen.position.z, count: 4, explosion: true });
        }
      }
    }

    for (const win of this.map.windows) {
      if (win.state === 'blocked' && win.blockedTimer !== undefined) {
        win.blockedTimer -= dt;
        if (win.blockedTimer <= 0) {
          win.state = 'open';
          win.blockedTimer = 0;
        }
      }
    }

    for (const lock of this.map.lockers) {
      if (lock.doorAnimTimer && lock.doorAnimTimer > 0) {
        lock.doorAnimTimer = Math.max(0, lock.doorAnimTimer - dt);
        if (lock.doorAnimTimer <= 0) {
          lock.doorAnimMode = 'none';
        }
      }
    }

    // Hatch Spawn Rule (1 active Survivor remaining)
    const aliveOnMap = this.survivors.filter((s) => s.isPlayableOnMap());
    if (!this.finished && !this.activeHatch && aliveOnMap.length === 1 && this.map.hatchSpots.length > 0) {
      const picked = this.map.hatchSpots[Math.floor(Math.random() * this.map.hatchSpots.length)];
      picked.state = 'open';
      this.activeHatch = picked;
      this.emitToAll({ type: 'sfx', kind: 'hatch_spawn' });
      this.emitToastAll(
        '🕳️ เหลือผู้รอดชีวิตคนสุดท้าย! ช่องทางหลบหนีพิเศษ (The Hatch) เปิดขึ้นแล้ว — ฟังเสียงฮัมเพื่อค้นหา!',
        4.6,
      );
    }

    // Endgame Collapse Countdown
    if (this.egcActive && !this.finished) {
      const anyVulnerable = this.survivors.some((s) => s.health === 'dying' || s.health === 'hooked');
      this.egcSlowed = anyVulnerable;
      const rate = anyVulnerable ? GAME_CONFIG.ENDGAME_SLOWDOWN_FACTOR : 1.0;
      this.egcRemaining = Math.max(0, this.egcRemaining - dt * rate);

      if (this.egcRemaining <= 0) {
        let victims = 0;
        for (const s of this.survivors) {
          if (!s.isPlayableOnMap()) continue;
          const alreadyAscending = s.sacrificeTimer > 0;
          if (s.hookedOnId) {
            const hook = this.map.hooks.find((h) => h.id === s.hookedOnId);
            if (hook) {
              hook.state = alreadyAscending ? 'consumed' : 'ready';
              hook.occupantId = null;
            }
          }
          s.carriedByKiller = false;
          s.hookedOnId = null;
          s.sacrificeTimer = 0;
          s.health = 'sacrificed';
          if (!alreadyAscending) {
            this.emitToAll({ type: 'entity_sacrifice', x: s.position.x, z: s.position.z });
            victims++;
          }
        }
        this.killer.carryingSurvivorId = null;
        this.egcKills += victims;
        if (victims > 0) {
          this.awardBP(this.killer, 'sacrifice', victims * 750, 'The Eclipse สังเวยช่วง Dawn Collapse');
          this.emitToAll({ type: 'sfx', kind: 'entity_roar' });
          this.emitToastAll(`🔥 หมดเวลา Dawn Collapse! The Eclipse สังเวยผู้ที่เหลือ ${victims} คน!`, 4.2);
        }
      }
    }
  }

  private updateHatchets(dt: number): void {
    for (let i = this.hatchets.length - 1; i >= 0; i--) {
      const h = this.hatchets[i];
      h.age += dt;
      const prev = h.position.clone();
      h.velocity.y -= 9.8 * dt;
      h.position.addScaledVector(h.velocity, dt);

      let hitSomething = false;
      for (const surv of this.survivors) {
        if ((surv.health !== 'healthy' && surv.health !== 'injured') || surv.insideLockerId) continue;
        const hDist = Math.hypot(h.position.x - surv.position.x, h.position.z - surv.position.z);
        if (hDist <= 0.6 && h.position.y >= 0.12 && h.position.y <= 1.88) {
          hitSomething = true;
          this.emitToAll({ type: 'blood_pool', x: surv.position.x, z: surv.position.z });
          this.emitToAll({ type: 'blood_spray', x: surv.position.x, y: 1.2, z: surv.position.z, count: 18 });
          this.emitToAll({ type: 'sfx', kind: 'hatchet_hit', x: surv.position.x, y: 1.25, z: surv.position.z, flag: true });

          if (surv.enduranceTimer > 0 && surv.health === 'injured') {
            surv.enduranceTimer = 0;
            surv.hitSpeedBoostTimer = GAME_CONFIG.SURVIVOR_HIT_BOOST_DURATION;
            this.emitToAll({ type: 'sfx', kind: 'dead_hard', x: surv.position.x, y: 1.25, z: surv.position.z });
            this.emitToastAll(`🛡️ ENDURANCE! ${surv.name} รับขวานขว้างไว้ได้และพุ่งหนี!`, 2.4);
          } else {
            this.emitToAll({ type: 'sfx', kind: 'scream', x: surv.position.x, y: 1.25, z: surv.position.z, flag: false });
            this.awardBP(this.killer, 'deviousness', 450, 'ปาขวานโดนเหยื่อ (Hatchet Hit)');
            if (surv.health === 'healthy') {
              surv.health = 'injured';
              surv.hitSpeedBoostTimer = GAME_CONFIG.SURVIVOR_HIT_BOOST_DURATION;
              this.emitToastAll(`🪓🩸 ขวานของ The Woodsman ปักเข้าที่ ${surv.name} (บาดเจ็บ)!`, 2.4);
            } else {
              surv.health = 'dying';
              surv.recoverProgress = 0;
              surv.healProgress = 0;
              surv.selfHealProgress = 0;
              if (this.corruptRemaining > 0) this.unblockCorruptGenerators();
              this.emitToastAll(`🪓💥 ขวานระยะไกลของ The Woodsman ฟัน ${surv.name} ล้มลง!`, 2.8);
            }
          }
          break;
        }
      }

      if (!hitSomething && (h.age > 3.5 || this.collision.hitsSolidProjectile(prev, h.position, 0.08))) {
        hitSomething = true;
        this.emitToAll({ type: 'sfx', kind: 'hatchet_hit', x: h.position.x, y: h.position.y, z: h.position.z, flag: false });
      }

      if (hitSomething) {
        this.hatchets.splice(i, 1);
      }
    }
  }

  private updateChaseAndBloodlust(dt: number): void {
    let anyInChase = false;
    for (const s of this.survivors) {
      if ((s.health !== 'healthy' && s.health !== 'injured') || s.insideLockerId) {
        s.inChase = false;
        s.chaseWindowVaults.clear();
        continue;
      }
      const d = Math.hypot(s.position.x - this.killer.position.x, s.position.z - this.killer.position.z);
      const los = d < 14 && this.collision.hasLineOfSight(this.killer.position.x, this.killer.position.z, s.position.x, s.position.z);
      if (los && (s.stance === 'sprint' || d < 8.5) && !this.killer.carryingSurvivorId && !this.killer.isCloaked) {
        s.inChase = true;
        s.activityLabel = s.activityLabel || 'กำลังโดนไล่';
        anyInChase = true;
      } else if (d > 18 || this.killer.carryingSurvivorId || this.killer.isCloaked) {
        s.inChase = false;
        s.chaseWindowVaults.clear();
      } else if (s.inChase) {
        anyInChase = true;
      }

      if (s.inChase && !s.isBot) {
        s.bpChaseTimer += dt;
        if (s.bpChaseTimer >= 3.0) {
          s.bpChaseTimer = 0;
          this.awardBP(s, 'boldness', 140, 'ถ่วงเวลาใน Chase');
        }
      } else {
        s.bpChaseTimer = 0;
      }
    }

    this.killer.inChase = anyInChase;
    if (anyInChase && !this.killer.isBot) {
      this.killer.bpChaseTimer += dt;
      if (this.killer.bpChaseTimer >= 3.0) {
        this.killer.bpChaseTimer = 0;
        this.awardBP(this.killer, 'hunter', 140, 'ไล่ล่าเหยื่อ (Chase)');
      }
    } else {
      this.killer.bpChaseTimer = 0;
    }

    const killerUsingPower =
      this.killer.isCloaked ||
      this.killer.cloakChannelTarget !== null ||
      this.killer.hatchetWinding ||
      this.killer.chainsawCharge > 0.05 ||
      this.killer.chainsawSprinting ||
      this.killer.blinkCharging ||
      this.killer.blinkTraveling ||
      this.killer.blinkFatigueTimer > 0 ||
      this.killer.trapPlaceProgress > 0.05;

    if (anyInChase && !this.killer.carryingSurvivorId && this.killer.stunTimer <= 0 && !killerUsingPower) {
      this.killer.chaseDuration += dt;
      if (this.killer.chaseDuration >= GAME_CONFIG.BLOODLUST_TIER3_TIME) this.killer.bloodlustTier = 3;
      else if (this.killer.chaseDuration >= GAME_CONFIG.BLOODLUST_TIER2_TIME) this.killer.bloodlustTier = 2;
      else if (this.killer.chaseDuration >= GAME_CONFIG.BLOODLUST_TIER1_TIME) this.killer.bloodlustTier = 1;
      else this.killer.bloodlustTier = 0;
    } else if (!killerUsingPower) {
      this.killer.chaseDuration = Math.max(0, this.killer.chaseDuration - dt * 2.5);
      if (this.killer.chaseDuration < GAME_CONFIG.BLOODLUST_TIER1_TIME) {
        this.killer.bloodlustTier = 0;
      }
    }
  }

  private updateSkillChecks(dt: number): void {
    for (const s of this.survivors) {
      if (!s.skillCheck) continue;
      if (this.finished || s.isBot) {
        s.skillCheck.update(dt, null);
        continue;
      }
      if (s.health === 'hooked' && s.hookStages === 2 && s.sacrificeTimer <= 0) {
        s.skillCheck.update(dt, 'struggle');
      } else if (s.repairingGenId) {
        s.skillCheck.update(dt, 'generator');
      } else if (s.healingTargetId) {
        s.skillCheck.update(dt, 'heal');
      } else {
        s.skillCheck.update(dt, null);
      }
    }
  }

  private pickDesignatedBotRescuer(): string | null {
    const needy = this.survivors.find(
      (s) => (s.health === 'hooked' && s.sacrificeTimer <= 0) || (s.health === 'dying' && !s.carriedByKiller),
    );
    if (!needy) return null;
    let bestId: string | null = null;
    let bestScore = Infinity;
    for (const s of this.survivors) {
      if (!s.isBot || s.id === needy.id) continue;
      if (s.health !== 'healthy' && s.health !== 'injured') continue;
      if (s.inChase) continue;
      const d = Math.hypot(s.position.x - needy.position.x, s.position.z - needy.position.z);
      const injuredPenalty = s.health === 'injured' ? 12 : 0;
      if (d + injuredPenalty < bestScore) {
        bestScore = d + injuredPenalty;
        bestId = s.id;
      }
    }
    return bestId;
  }

  private resolveSoftSurvivorSeparation(dt: number): void {
    const minSep = 0.64;
    for (let i = 0; i < this.survivors.length; i++) {
      const a = this.survivors[i];
      if (!a.isPlayableOnMap() || a.carriedByKiller || a.health === 'hooked' || a.insideLockerId || a.vaultMotion) continue;
      for (let j = i + 1; j < this.survivors.length; j++) {
        const b = this.survivors[j];
        if (!b.isPlayableOnMap() || b.carriedByKiller || b.health === 'hooked' || b.insideLockerId || b.vaultMotion) continue;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.001 && d < minSep) {
          const push = Math.min(0.18, (minSep - d) * 0.5 * Math.min(1, dt * 10));
          const nx = dx / d;
          const nz = dz / d;
          a.position.x -= nx * push;
          a.position.z -= nz * push;
          b.position.x += nx * push;
          b.position.z += nz * push;
          this.collision.resolveMovement(a.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
          this.collision.resolveMovement(b.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
        }
      }
    }
  }

  private computeActorPrompt(actor: ServerActor): void {
    if (!actor.isPlayableOnMap() || actor.isBusy()) return;

    if (actor.role === 'survivor') {
      if (actor.carriedByKiller) {
        actor.promptTitle = 'กำลังถูก Killer อุ้ม!';
        actor.promptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อดิ้น (Wiggle)';
        return;
      }
      if (actor.health === 'hooked') {
        if (actor.sacrificeTimer > 0) {
          actor.promptTitle = '💀 THE ECLIPSE กำลังสังเวย...';
          actor.promptSub = 'แสงแรกไม่เคยมาถึง (Claimed By The Eclipse)';
          return;
        }
        if (actor.antiCampProgress >= 1) {
          actor.promptTitle = '⚡ เกจ Anti-Face-Camp เต็ม 100%!';
          actor.promptSub = 'กด [Space / E] เพื่อปลดตัวเองลงจากตะขอทันที (+Endurance 5 วิ)!';
          return;
        }
        actor.promptTitle = `ถูกแขวนบนตะขอ (Hook Stage ${actor.hookStages}/3)`;
        actor.promptSub =
          actor.hookStages === 2
            ? 'กด [Space] ให้ตรงจังหวะ Struggle Skill Check เพื่อดันกรงเล็บ The Eclipse!'
            : 'รอเพื่อนมาช่วย (มองเห็นออร่าเพื่อนทั้งแผนที่) • หรือกด [E / คลิกซ้าย] ค้าง พยายามหลุด (4%)';
        return;
      }
      if (
        this.activeHatch &&
        this.activeHatch.state === 'open' &&
        Math.hypot(actor.position.x - this.activeHatch.position.x, actor.position.z - this.activeHatch.position.z) <=
          GAME_CONFIG.HATCH_INTERACT_RANGE
      ) {
        actor.promptTitle = 'ช่องทางหลบหนีพิเศษ (The Hatch)';
        actor.promptSub = 'กด [Space / E] กระโดดลง Hatch เพื่อหลบหนีทันที!';
        return;
      }
      if (
        this.activeHatch &&
        this.activeHatch.state === 'closed' &&
        actor.equippedItem === 'key' &&
        actor.itemCharges > 0 &&
        Math.hypot(actor.position.x - this.activeHatch.position.x, actor.position.z - this.activeHatch.position.z) <=
          GAME_CONFIG.HATCH_INTERACT_RANGE
      ) {
        actor.promptTitle = 'Hatch ถูกปิดอยู่ — มีกุญแจผี (Skeleton Key)!';
        actor.promptSub = 'กด [E / คลิกขวา / F] ค้างไว้เพื่อไขเปิด Hatch หลบหนี!';
        return;
      }
      if (actor.health === 'dying') {
        actor.promptTitle = 'สถานะล้ม (Dying State)';
        actor.promptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อพักฟื้น (Recover สูงสุด 95%) หรือคลานหนี';
        return;
      }
      if (actor.insideLockerId) {
        actor.promptTitle =
          actor.lockerCrowCount > 0
            ? `🚪 กำลังซ่อนในตู้ Locker • 🐦 อีกา (${actor.lockerCrowCount}/3)!`
            : '🚪 กำลังซ่อนตัวในตู้ Locker (ตาบอด — ซ่อนออร่า)';
        actor.promptSub =
          actor.lockerCrowCount >= 3
            ? '⚠️ อีกากำลังแจ้งตำแหน่งให้ Killer! กด [Space] ออกช้า หรือ [Shift + Space] พุ่งออกทันที!'
            : 'กด [Space] ค่อยๆ ออกจากตู้ (เงียบ) • กด [Shift + Space] พุ่งออกจากตู้เร็ว (เสียงดัง!)';
        return;
      }
      if (actor.trappedInId) {
        actor.promptTitle = '🪤 ติดกับดักหมี (Trapped!)';
        actor.promptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อแงะกับดักหมีให้หลุดก่อน Killer มาถึง!';
        return;
      }
      for (const ally of this.survivors) {
        if (ally.id === actor.id) continue;
        const d = Math.hypot(actor.position.x - ally.position.x, actor.position.z - ally.position.z);
        if (d <= 2.15 && ally.trappedInId) {
          actor.promptTitle = `🪤 ${ally.name} (ติดกับดักหมี!)`;
          actor.promptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อแงะกับดักช่วยเพื่อนทันที';
          return;
        }
        if (d <= 2.2 && ally.health === 'hooked' && ally.sacrificeTimer <= 0) {
          actor.promptTitle = `${ally.name} (ถูกแขวนบนตะขอ)`;
          actor.promptSub = 'กด [E / คลิกซ้าย] เพื่อช่วยเพื่อนลงจากตะขอ (Unhook)';
          return;
        }
        if (d <= 2.0 && (ally.health === 'injured' || (ally.health === 'dying' && !ally.carriedByKiller))) {
          actor.promptTitle = `${ally.name} (${ally.health === 'dying' ? 'ล้ม' : 'บาดเจ็บ'})`;
          actor.promptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อรักษาเพื่อน (Heal)';
          return;
        }
      }
      for (const trap of this.bearTraps) {
        if (trap.state !== 'armed') continue;
        const dT = Math.hypot(actor.position.x - trap.position.x, actor.position.z - trap.position.z);
        if (dT <= 1.9 && dT > 0.72) {
          actor.promptTitle = '🪤 กับดักหมีพร้อมทำงาน (Armed Bear Trap)';
          actor.promptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อปลดชนวนกับดัก (Disarm)';
          return;
        }
      }
      for (const gen of this.map.generators) {
        if (gen.state === 'completed') continue;
        if (Math.hypot(actor.position.x - gen.position.x, actor.position.z - gen.position.z) <= 2.3) {
          if (gen.state === 'blocked') {
            actor.promptTitle = `🕸️ ${gen.labelTh} (ถูก The Eclipse ล็อก!)`;
            actor.promptSub = `Eclipse Seal เหลือเวลาอีก ${Math.ceil(this.corruptRemaining)} วินาที`;
            return;
          }
          actor.promptTitle = `${gen.labelTh} (${Math.round(gen.progress * 100)}%)`;
          actor.promptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อซ่อม Generator • กด [Space] ตอนมี Skill Check';
          return;
        }
      }
      for (const chest of this.map.chests) {
        if (chest.state !== 'closed') continue;
        if (Math.hypot(actor.position.x - chest.position.x, actor.position.z - chest.position.z) <= 2.05) {
          actor.promptTitle = chest.labelTh;
          actor.promptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อค้นหาไอเทม';
          return;
        }
      }
      if (actor.equippedItem === 'toolbox' && actor.itemCharges > 0) {
        for (const hook of this.map.hooks) {
          if (hook.state !== 'ready') continue;
          if (Math.hypot(actor.position.x - hook.position.x, actor.position.z - hook.position.z) <= 2.2) {
            actor.promptTitle = `${hook.labelTh} — 🧰 Toolbox พร้อมใช้งาน`;
            actor.promptSub = 'กด [คลิกขวา / F] ค้างไว้เพื่อทำลายตะขอชั่วคราว (Sabotage 30 วิ)';
            return;
          }
        }
      }
      if (this.gatesPowered) {
        for (const gate of this.map.exitGates) {
          if (gate.state !== 'powered') continue;
          if (Math.hypot(actor.position.x - gate.switchPosition.x, actor.position.z - gate.switchPosition.z) <= 2.4) {
            actor.promptTitle = `${gate.labelTh} (${Math.round(gate.progress * 100)}%)`;
            actor.promptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อสับสวิตช์เปิดประตู';
            return;
          }
        }
      }
      for (const pal of this.map.pallets) {
        if (pal.state === 'broken') continue;
        if (Math.hypot(actor.position.x - pal.position.x, actor.position.z - pal.position.z) <= 2.05) {
          actor.promptTitle = pal.labelTh;
          actor.promptSub = pal.state === 'up' ? 'กด [Space] เพื่อทิ้ง Pallet ขวาง Killer' : 'กด [Space] เพื่อกระโดดข้าม Pallet';
          return;
        }
      }
      for (const win of this.map.windows) {
        if (Math.hypot(actor.position.x - win.position.x, actor.position.z - win.position.z) <= 1.75) {
          actor.promptTitle = win.labelTh;
          actor.promptSub = win.state === 'blocked' ? 'ถูก The Eclipse ล็อกชั่วคราว!' : 'กด [Space] เพื่อกระโดดข้ามหน้าต่าง (Vault)';
          return;
        }
      }
      for (const lock of this.map.lockers) {
        if (!isInFrontOfLocker(actor.position.x, actor.position.z, lock, GAME_CONFIG.LOCKER_INTERACT_RANGE)) continue;
        actor.promptTitle = lock.labelTh;
        actor.promptSub =
          lock.state === 'empty'
            ? 'กด [Space] ค่อยๆ เข้าซ่อน (เงียบ) • กด [Shift + Space] พุ่งเข้าเร็ว (เสียงดัง!)'
            : 'กด [Space] เพื่อลองเปิดตู้ Locker';
        return;
      }
    } else {
      // KILLER PROMPTS
      if (actor.isCloaked) {
        for (const win of this.map.windows) {
          if (Math.hypot(actor.position.x - win.position.x, actor.position.z - win.position.z) <= 1.75) {
            actor.promptTitle = win.labelTh;
            actor.promptSub = 'กด [E / Space] เพื่อข้ามหน้าต่าง (ขณะล่องหน)';
            return;
          }
        }
        return;
      }
      if (
        !actor.carryingSurvivorId &&
        this.activeHatch &&
        this.activeHatch.state === 'open' &&
        Math.hypot(actor.position.x - this.activeHatch.position.x, actor.position.z - this.activeHatch.position.z) <=
          GAME_CONFIG.HATCH_INTERACT_RANGE + 0.15
      ) {
        actor.promptTitle = 'ช่องทางหลบหนีพิเศษ (The Hatch — เปิดอยู่)';
        actor.promptSub = 'กด [E / Space] เหยียบปิด Hatch และเริ่ม Dawn Collapse ทันที!';
        return;
      }
      if (actor.carryingSurvivorId) {
        for (const h of this.map.hooks) {
          if (h.state !== 'ready') continue;
          if (Math.hypot(actor.position.x - h.position.x, actor.position.z - h.position.z) <= 2.35) {
            actor.promptTitle = h.labelTh;
            actor.promptSub = 'กด [E / Space] เพื่อแขวน Survivor บนตะขอ';
            return;
          }
        }
        actor.promptTitle = 'กำลังอุ้ม Survivor';
        actor.promptSub = 'เดินไปยังตะขอสีส้มเรืองแสง (Hook) เพื่อนำไปแขวนก่อนดิ้นหลุด!';
        return;
      }
      if (actor.killerId === 'trapper') {
        for (const s of this.survivors) {
          if (!s.trappedInId) continue;
          if (Math.hypot(actor.position.x - s.position.x, actor.position.z - s.position.z) <= 2.2) {
            actor.promptTitle = `🪤 ${s.name} (ติดกับดักหมี!)`;
            actor.promptSub = 'กด [E / Space] เพื่อยกขึ้นบ่าทันที (Grab)';
            return;
          }
        }
      }
      for (const s of this.survivors) {
        if (s.health !== 'dying' || s.carriedByKiller) continue;
        if (Math.hypot(actor.position.x - s.position.x, actor.position.z - s.position.z) <= 2.1) {
          actor.promptTitle = `${s.name} (ล้มอยู่บนพื้น)`;
          actor.promptSub = actor.isCloaked
            ? '🔔 กด [คลิกขวา/F] ปรากฏตัว (Uncloak) ก่อนเพื่ออุ้ม'
            : 'กด [E / Space] เพื่ออุ้มไปแขวน Hook';
          return;
        }
      }
      for (const pal of this.map.pallets) {
        if (pal.state !== 'dropped') continue;
        if (Math.hypot(actor.position.x - pal.position.x, actor.position.z - pal.position.z) <= 2.25) {
          actor.promptTitle = `${pal.labelTh} (ขวางทาง)`;
          actor.promptSub = 'กด [E / Space] เพื่อเตะทำลาย Pallet';
          return;
        }
      }
      for (const gen of this.map.generators) {
        if (gen.state !== 'incomplete' || gen.progress <= 0.02 || gen.regressing) continue;
        if (Math.hypot(actor.position.x - gen.position.x, actor.position.z - gen.position.z) <= 2.35) {
          actor.promptTitle = `${gen.labelTh} (${Math.round(gen.progress * 100)}%)`;
          actor.promptSub = 'กด [E / Space] เพื่อเตะทำลายความคืบหน้า Generator';
          return;
        }
      }
      for (const win of this.map.windows) {
        if (Math.hypot(actor.position.x - win.position.x, actor.position.z - win.position.z) <= 1.75) {
          actor.promptTitle = win.labelTh;
          actor.promptSub = 'กด [E / Space] เพื่อข้ามหน้าต่าง';
          return;
        }
      }
      for (const lock of this.map.lockers) {
        if (!isInFrontOfLocker(actor.position.x, actor.position.z, lock, 2.05)) continue;
        actor.promptTitle = lock.labelTh;
        actor.promptSub =
          actor.killerId === 'huntress' && actor.hatchets < actor.hatchetMax
            ? `กด [E / Space] เพื่อเติมขวานขว้าง (${actor.hatchets}/${actor.hatchetMax} → 5/5) หรือตรวจตู้`
            : 'กด [E / Space] เพื่อเปิดตรวจตู้ Locker (1.5 วิ)';
        return;
      }
      if (actor.killerId === 'trapper') {
        for (const trap of this.bearTraps) {
          if (trap.state !== 'disarmed') continue;
          if (Math.hypot(actor.position.x - trap.position.x, actor.position.z - trap.position.z) <= 2.15) {
            actor.promptTitle = '🪤 กับดักเหล็ก (ยังไม่กาง)';
            actor.promptSub =
              actor.trapsCarried < TRAPPER_POWER_CONFIG.MAX_CARRIED
                ? `[คลิกขวา/F] กางตั้งใหม่ตรงนี้ (2.0 วิ) • [E] เก็บขึ้นมือ (${actor.trapsCarried}/2)`
                : 'กด [คลิกขวา/F] ค้าง 2.0 วิ เพื่อกางตั้งใหม่ตรงนี้ (มือเต็ม 2/2)';
            return;
          }
        }
      }
    }
  }

  private checkMatchEnd(): void {
    if (this.finished) return;
    const activeCount = this.survivors.filter((s) => s.isPlayableOnMap()).length;
    if (activeCount > 0) return;

    this.finished = true;
    const escapedCount = this.survivors.filter((s) => s.health === 'escaped').length;
    const sacrificedCount = this.survivors.filter((s) => s.health === 'sacrificed').length;

    const payloads = new Map<string, NetMatchEndPayload>();
    for (const [clientId, actor] of this.actorByClientId.entries()) {
      let outcomeTitleTh = '';
      let outcomeSubtitleTh = '';
      let isVictory = false;
      const localEscaped = actor.role === 'survivor' && actor.health === 'escaped';

      if (actor.role === 'survivor') {
        isVictory = localEscaped;
        outcomeTitleTh = localEscaped ? 'รอดชีวิต! (ESCAPED)' : 'ถูกสังเวย (SACRIFICED)';
        outcomeSubtitleTh = `โหมดออนไลน์ 4v1 • หนีรอด ${escapedCount} คน • ถูกสังเวย ${sacrificedCount} คน`;
      } else {
        isVictory = sacrificedCount >= 3;
        outcomeTitleTh =
          sacrificedCount === 4
            ? 'การล่าสมบูรณ์แบบ! (MERCILESS KILLER)'
            : sacrificedCount >= 3
              ? 'สังเวยสำเร็จ! (RUTHLESS KILLER)'
              : sacrificedCount === 2
                ? 'เสมอภาค (BRUTAL KILLER)'
                : 'เหยื่อหลบหนีไปได้ (ECLIPSE DISPLEASED)';
        outcomeSubtitleTh = `โหมดออนไลน์ 4v1 • สังเวยได้ ${sacrificedCount} / 4 คน • หลบหนี ${escapedCount} คน`;
      }

      payloads.set(clientId, {
        roomCode: this.roomCode,
        playerRole: actor.role,
        killerId: this.killer.killerId,
        outcomeTitleTh,
        outcomeSubtitleTh,
        isVictory,
        escapedCount,
        sacrificedCount,
        hatchEscaped: this.hatchEscaped,
        egcTriggered: this.egcActive,
        egcKills: this.egcKills,
        gensCompleted: this.gensCompleted,
        totalHooks: this.totalHooks,
        palletStuns: this.palletStuns,
        durationSeconds: Math.round(this.trialElapsed),
        localEscaped,
        localEquippedItem: actor.role === 'survivor' ? actor.equippedItem : 'none',
        localItemDepleted: actor.role === 'survivor' ? actor.itemDepletedThisMatch : false,
        categoryTotals: { ...actor.scoreTotals },
        survivors: this.survivors.map((s) => ({
          name: s.name,
          isPlayer: !s.isBot,
          health: s.health,
          hookStages: s.hookStages,
        })),
      });
    }

    this.onMatchFinished(payloads);
  }

  /**
   * Builds per-recipient authoritative world snapshot (20 Hz) + flushes that client's event queue.
   * Strips sensitive opponent-only reveal arrays (anti-wallhack).
   */
  buildScopedSnapshotForClient(
    clientId: string,
    forceFull = false,
  ): { snapshot: NetWorldSnapshot; events: NetGameEvent[] } | null {
    const recipient = this.actorByClientId.get(clientId);
    if (!recipient) return null;

    const isKillerRecipient = recipient.role === 'killer';
    const allActors = [...this.survivors, this.killer].map((a) => {
      const net = a.toNetState();
      const isSelf = a.id === recipient.id;
      const isOpponent = a.role !== recipient.role;
      if (isOpponent) {
        // Anti-wallhack: never leak opponent perks, locker hiding spot, or killer ammo counts
        net.perks = [];
        if (isKillerRecipient && a.role === 'survivor') {
          if (a.insideLockerId && !a.lockerTransition) {
            // Hide both locker ID and exact coordinates while still hiding survivor mesh on Killer client
            net.insideLockerId = 'hidden';
            net.x = 0;
            net.y = -50;
            net.z = 0;
          } else if (!a.insideLockerId) {
            net.insideLockerId = null;
          }
        }
        if (!isKillerRecipient && a.role === 'killer') {
          if (a.killerId === 'trapper') net.trapsCarried = 0;
          if (a.killerId === 'huntress') {
            net.hatchets = 0;
            net.hatchetMax = 0;
          }
          if (a.killerId === 'nurse') {
            net.blinkCharges = 0;
            net.blinkMaxCharges = 0;
          }
        }
      } else if (!isSelf && a.role === 'survivor') {
        net.perks = [];
      }
      return net;
    });
    const events = this.clientQueues.get(clientId) ?? [];
    this.clientQueues.set(clientId, []);

    const localTotalBp = Object.values(recipient.scoreTotals).reduce((sum, v) => sum + (v ?? 0), 0);
    const hatchVisible = this.activeHatch && this.activeHatch.state !== 'hidden';

    // Delta Snapshot Compression:
    // Send full world interactables on snapshot #0, on reconnect (forceFull), and every 40th snapshot (~2s keyframe).
    // On intermediate frames, send ONLY interactables whose state/progress/timer changed since last snapshot!
    const snapIdx = this.clientSnapshotSeq.get(clientId) ?? 0;
    this.clientSnapshotSeq.set(clientId, snapIdx + 1);
    let digests = this.clientWorldDigests.get(clientId);
    const sendFull = forceFull || !digests || snapIdx === 0 || snapIdx % 40 === 0;
    if (!digests) {
      digests = new Map<string, string>();
      this.clientWorldDigests.set(clientId, digests);
    }

    const filterDelta = <T>(key: string, sig: string, item: T, out: T[]): void => {
      const prev = digests!.get(key);
      if (sendFull || prev !== sig) {
        digests!.set(key, sig);
        out.push(item);
      }
    };

    const generators: NetWorldSnapshot['generators'] = [];
    for (const g of this.map.generators) {
      const progress = Math.round(g.progress * 1000) / 1000;
      const regressing = Boolean(g.regressing);
      const activeRepairers = g.activeRepairers ?? 0;
      const corruptTimer = Math.round((g.corruptTimer ?? 0) * 10) / 10;
      filterDelta(
        `g:${g.id}`,
        `${g.state}|${progress}|${regressing ? 1 : 0}|${activeRepairers}|${corruptTimer}`,
        { id: g.id, state: g.state, progress, regressing, activeRepairers, corruptTimer },
        generators,
      );
    }

    const pallets: NetWorldSnapshot['pallets'] = [];
    for (const p of this.map.pallets) {
      filterDelta(`p:${p.id}`, p.state, { id: p.id, state: p.state }, pallets);
    }

    const windows: NetWorldSnapshot['windows'] = [];
    for (const w of this.map.windows) {
      const blockedTimer = Math.round((w.blockedTimer ?? 0) * 10) / 10;
      filterDelta(`w:${w.id}`, `${w.state}|${blockedTimer}`, { id: w.id, state: w.state, blockedTimer }, windows);
    }

    const hooks: NetWorldSnapshot['hooks'] = [];
    for (const h of this.map.hooks) {
      const occupantId = h.occupantId ?? null;
      const sabotageTimer = Math.round((h.sabotageTimer ?? 0) * 10) / 10;
      filterDelta(
        `h:${h.id}`,
        `${h.state}|${occupantId ?? ''}|${sabotageTimer}`,
        { id: h.id, state: h.state, occupantId, sabotageTimer },
        hooks,
      );
    }

    const exitGates: NetWorldSnapshot['exitGates'] = [];
    for (const g of this.map.exitGates) {
      const progress = Math.round(g.progress * 1000) / 1000;
      filterDelta(`e:${g.id}`, `${g.state}|${progress}`, { id: g.id, state: g.state, progress }, exitGates);
    }

    const lockers: NetWorldSnapshot['lockers'] = [];
    for (const l of this.map.lockers) {
      const state = isKillerRecipient ? 'empty' : l.state;
      const occupantId = isKillerRecipient ? null : (l.occupantId ?? null);
      const doorAnimTimer = Math.round((l.doorAnimTimer ?? 0) * 100) / 100;
      const doorAnimDuration = Math.round((l.doorAnimDuration ?? 0.65) * 100) / 100;
      const doorAnimMode = l.doorAnimMode ?? 'none';
      const crowCount = l.crowCount ?? 0;
      filterDelta(
        `l:${l.id}`,
        `${state}|${occupantId ?? ''}|${doorAnimTimer}|${doorAnimMode}|${crowCount}`,
        { id: l.id, state, occupantId, doorAnimTimer, doorAnimDuration, doorAnimMode, crowCount },
        lockers,
      );
    }

    const chests: NetWorldSnapshot['chests'] = [];
    for (const c of this.map.chests) {
      const searchProgress = Math.round((c.searchProgress ?? 0) * 1000) / 1000;
      filterDelta(`c:${c.id}`, `${c.state}|${searchProgress}`, { id: c.id, state: c.state, searchProgress }, chests);
    }

    const bearTraps: NetWorldSnapshot['bearTraps'] = [];
    for (const t of this.bearTraps) {
      const x = Math.round(t.position.x * 100) / 100;
      const z = Math.round(t.position.z * 100) / 100;
      filterDelta(
        `t:${t.id}`,
        `${x}|${z}|${t.state}|${t.trappedSurvivorId ?? ''}`,
        { id: t.id, x, z, state: t.state, trappedSurvivorId: t.trappedSurvivorId },
        bearTraps,
      );
    }

    const snapshot: NetWorldSnapshot = {
      serverTime: Date.now(),
      tick: this.tickCount,
      isDelta: !sendFull,
      trialElapsed: Math.round(this.trialElapsed * 100) / 100,
      gensCompleted: this.gensCompleted,
      gatesPowered: this.gatesPowered,
      egcActive: this.egcActive,
      egcRemaining: Math.round(this.egcRemaining * 100) / 100,
      egcSlowed: this.egcSlowed,
      egcKills: this.egcKills,
      totalHooks: this.totalHooks,
      palletStuns: this.palletStuns,
      hatchEscaped: this.hatchEscaped,
      corruptRemaining: Math.round(this.corruptRemaining * 10) / 10,
      bbqAuraTimer: isKillerRecipient ? Math.round(this.bbqAuraTimer * 10) / 10 : 0,
      bbqRevealIds: isKillerRecipient ? Array.from(this.bbqRevealIds) : [],
      bitterMurmurTimer: isKillerRecipient ? Math.round(this.bitterMurmurTimer * 10) / 10 : 0,
      bitterRevealIds: isKillerRecipient ? Array.from(this.bitterRevealIds) : [],
      activeHatchId: hatchVisible && this.activeHatch ? this.activeHatch.id : null,
      activeHatchState: hatchVisible && this.activeHatch ? this.activeHatch.state : 'hidden',
      actors: allActors,
      generators,
      pallets,
      windows,
      hooks,
      exitGates,
      lockers,
      chests,
      bearTraps,
      hatchets: this.hatchets.map((h) => ({
        id: h.id,
        x: Math.round(h.position.x * 100) / 100,
        y: Math.round(h.position.y * 100) / 100,
        z: Math.round(h.position.z * 100) / 100,
        vx: Math.round(h.velocity.x * 100) / 100,
        vy: Math.round(h.velocity.y * 100) / 100,
        vz: Math.round(h.velocity.z * 100) / 100,
      })),
      lastProcessedInputSeq: recipient.lastProcessedInputSeq,
      localSkillCheck: recipient.skillCheck ? recipient.skillCheck.getSnapshot() : EMPTY_SKILLCHECK,
      localActiveAction: recipient.activeAction,
      localPromptTitle: recipient.promptTitle,
      localPromptSub: recipient.promptSub,
      localTotalBp,
      humanCount: this.actorByClientId.size,
    };

    return { snapshot, events };
  }

  private lerpAngle(current: number, target: number, factor: number): number {
    let diff = target - current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * factor;
  }
}
