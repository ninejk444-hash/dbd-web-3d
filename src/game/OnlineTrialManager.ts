import * as THREE from 'three';
import type { SpatialAudio } from '../audio/SpatialAudio';
import { GAME_CONFIG, type GameRole, type KillerId } from '../core/GameConfig';
import type { ParticleDensity } from '../core/SettingsManager';
import type {
  BearTrapEntity,
  ChestEntity,
  ExitGateEntity,
  GeneratorEntity,
  HatchetProjectile,
  HatchSpotEntity,
  HookEntity,
  LockerEntity,
  PalletEntity,
  PlayerCommand,
  SkillCheckSnapshot,
  TrialSummary,
  WindowEntity,
} from '../core/Types';
import type { CharacterAssetManager, LoadedCharacterAsset } from '../engine/CharacterAssetManager';
import {
  createBearTrapModel,
  createBlinkTargetReticle,
  createHatchetProjectileModel,
  createKillerViewModelById,
  disposeObject3D,
  type KillerViewModelBundle,
} from '../engine/ProceduralModels';
import {
  getPowerCooldownLabelTh,
  HUNTRESS_POWER_CONFIG,
  TRAPPER_POWER_CONFIG,
  WRAITH_POWER_CONFIG,
} from '../killers/KillerPowerConfig';
import { KILLER_BY_ID } from '../killers/KillersData';
import type { MultiplayerClient } from '../net/MultiplayerClient';
import type {
  MatchStartPayload,
  NetActorState,
  NetGameEvent,
  NetInputPacket,
  NetMatchEndPayload,
  NetWorldSnapshot,
} from '../net/NetProtocol';
import { ALL_PERKS_MAP } from '../perks/PerksData';
import type { ProgressionManager, ScoreFeedEvent } from '../progression/ProgressionManager';
import type { CollisionWorld } from '../world/CollisionWorld';
import type { BuiltMap } from '../world/MapBuilder';
import { lookupZoneName } from '../world/MapLayoutData';
import { CameraFeelController } from './CameraFeelController';
import { CharacterActor } from './CharacterActor';
import { updateLockerVisuals } from './LockerSystem';
import {
  computeBlinkChargeDistance,
  computeValidatedBlinkLanding,
  NURSE_BLINK_CONFIG,
} from './NurseBlinkSystem';
import type { KillerPowerHud, PerkHudStatus, TrialHudSnapshot } from './TrialManager';
import { VisualEffects } from './VisualEffects';

interface RemotePoseSample {
  recvMs: number;
  x: number;
  y: number;
  z: number;
  facingYaw: number;
  flashlightYaw: number;
}

interface ActorInterpTrack {
  targetPos: THREE.Vector3;
  targetFacingYaw: number;
  targetFlashlightYaw: number;
  samples: RemotePoseSample[];
}

interface PredictedInputRecord {
  seq: number;
  dt: number;
  yaw: number;
  moveForward: number;
  moveRight: number;
  speed: number;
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
 * Phase 9 Online Multiplayer 4v1 Client Trial Controller.
 * Streams validated player inputs to the Authoritative Node.js Server at 30 Hz,
 * interpolates remote players smoothly at 60 FPS, runs responsive local prediction
 * with smooth server reconciliation, and renders full 3D Spatial Audio, VFX & Auras.
 */
export class OnlineTrialManager {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private collision: CollisionWorld;
  private map: BuiltMap;
  private audio: SpatialAudio;
  private progression: ProgressionManager;
  private net: MultiplayerClient;
  private vfx: VisualEffects;
  private onToast: (msg: string, duration?: number) => void;

  public readonly startPayload: MatchStartPayload;
  private survivors: CharacterActor[] = [];
  private killer!: CharacterActor;
  private actorById = new Map<string, CharacterActor>();
  private interpTracks = new Map<string, ActorInterpTrack>();
  private localActor!: CharacterActor;
  private spectateIndex = 0;
  private killerViewModel: KillerViewModelBundle;

  // World dynamic synced meshes + O(1) lookup indices (eliminates O(N) .find() scans on every snapshot!)
  private bearTraps = new Map<string, BearTrapEntity>();
  private hatchets = new Map<string, HatchetProjectile>();
  private genById = new Map<string, GeneratorEntity>();
  private palletById = new Map<string, PalletEntity>();
  private windowById = new Map<string, WindowEntity>();
  private hookById = new Map<string, HookEntity>();
  private gateById = new Map<string, ExitGateEntity>();
  private lockerById = new Map<string, LockerEntity>();
  private chestById = new Map<string, ChestEntity>();

  // Latest authoritative world snapshot state + adaptive jitter-buffered interpolation timing
  private lastSnap: NetWorldSnapshot | null = null;
  private lastSnapReceivedAtMs = 0;
  private smoothedSnapIntervalMs = 50;
  private snapJitterMs = 8;
  private interpDelayMs = 78;
  private activeHatch: HatchSpotEntity | null = null;
  private scoreFeed: ScoreFeedEvent[] = [];
  private nextScoreEventId = 1;
  private localSkillCheck: SkillCheckSnapshot = { ...EMPTY_SKILLCHECK };
  private summary: TrialSummary | null = null;
  private trialFinished = false;
  private auraDebugOverride = false;
  private initialLocalItem: import('../items/ItemsData').SurvivorItemId | null = null;

  // Input streaming & true authoritative prediction / reconciliation (zero rubber-banding at high ping!)
  private inputSeq = 1;
  private inputSendAccum = 0;
  private lastSentButtons = '';
  private lastSentYaw = 0;
  private lastSentPitch = 0;
  private pendingInputs: PredictedInputRecord[] = [];
  private localSimPos = new THREE.Vector3();
  private localVisualError = new THREE.Vector3();
  private localReconcilePosTemp = new THREE.Vector3();

  // Camera & audio temps
  private animClock = 0;
  private camFeel = new CameraFeelController();
  private blinkReticle: { group: THREE.Group; ringMat: THREE.MeshBasicMaterial; coreMat: THREE.MeshBasicMaterial } | null = null;
  private camForward = new THREE.Vector3();
  private camUp = new THREE.Vector3(0, 1, 0);

  private unsubscribeNet: () => void;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    map: BuiltMap,
    audio: SpatialAudio,
    assetManager: CharacterAssetManager,
    progression: ProgressionManager,
    net: MultiplayerClient,
    startPayload: MatchStartPayload,
    customSurvivorTemplate: LoadedCharacterAsset | null,
    customKillerTemplate: LoadedCharacterAsset | null,
    onToast: (msg: string, duration?: number) => void,
  ) {
    this.scene = scene;
    this.camera = camera;
    this.collision = collision;
    this.map = map;
    this.audio = audio;
    this.progression = progression;
    this.net = net;
    this.startPayload = startPayload;
    this.onToast = onToast;

    this.vfx = new VisualEffects(scene);
    this.vfx.setViewerIsKiller(startPayload.localRole === 'killer');

    this.killerViewModel = createKillerViewModelById(startPayload.killerId);
    this.killerViewModel.root.visible = startPayload.localRole === 'killer';
    this.camera.add(this.killerViewModel.root);

    if (startPayload.killerId === 'nurse' && startPayload.localRole === 'killer') {
      this.blinkReticle = createBlinkTargetReticle();
      this.scene.add(this.blinkReticle.group);
    }

    this.indexMapInteractables();
    this.resetWorldInteractables();
    this.spawnActorsFromMeta(assetManager, customSurvivorTemplate, customKillerTemplate);

    this.unsubscribeNet = this.net.subscribe({
      onSnapshot: (snap, events) => this.handleServerSnapshot(snap, events),
      onMatchEnd: (payload) => this.handleServerMatchEnd(payload),
    });
  }

  private indexMapInteractables(): void {
    this.genById.clear();
    for (const g of this.map.generators) this.genById.set(g.id, g);
    this.palletById.clear();
    for (const p of this.map.pallets) this.palletById.set(p.id, p);
    this.windowById.clear();
    for (const w of this.map.windows) this.windowById.set(w.id, w);
    this.hookById.clear();
    for (const h of this.map.hooks) this.hookById.set(h.id, h);
    this.gateById.clear();
    for (const g of this.map.exitGates) this.gateById.set(g.id, g);
    this.lockerById.clear();
    for (const l of this.map.lockers) this.lockerById.set(l.id, l);
    this.chestById.clear();
    for (const c of this.map.chests) this.chestById.set(c.id, c);
  }

  private resetWorldInteractables(): void {
    for (const g of this.map.generators) {
      g.state = 'incomplete';
      g.progress = 0;
      g.regressing = false;
      g.activeRepairers = 0;
      g.corruptTimer = 0;
      if (g.corruptCage) g.corruptCage.visible = false;
      g.lampLight.color.setHex(0xff8438);
      g.lampLight.intensity = 2.0;
      if (g.spotlightCone) {
        const cm = g.spotlightCone.material as THREE.MeshBasicMaterial;
        cm.color.setHex(0xff8a3d);
        cm.opacity = 0.15;
      }
      for (const b of g.bulbMeshes) {
        const m = b.material as THREE.MeshStandardMaterial;
        m.emissive.setHex(0xff5a1f);
        m.emissiveIntensity = 0.85;
      }
    }
    for (const h of this.map.hooks) {
      h.state = 'ready';
      h.occupantId = null;
      h.sabotageTimer = 0;
      h.sabotageProgress = 0;
      h.mesh.rotation.z = 0;
      h.lanternLight.intensity = 1.45;
    }
    for (const c of this.map.chests) {
      c.state = 'closed';
      c.searchProgress = 0;
      c.lidMesh.rotation.x = 0;
      c.lidMesh.position.set(0, 0.6, 0);
    }
    for (const p of this.map.pallets) {
      p.state = 'up';
      p.plankGroup.visible = true;
      p.plankGroup.rotation.z = -0.14;
      if (p.colliderId) this.collision.setBoxEnabled(p.colliderId, false);
    }
    for (const w of this.map.windows) {
      w.state = 'open';
      w.blockedTimer = 0;
    }
    for (const gate of this.map.exitGates) {
      gate.state = 'unpowered';
      gate.progress = 0;
      gate.doorMesh.position.y = 2.1;
      gate.gateLight.color.setHex(0xd93626);
      gate.gateLight.intensity = 1.4;
      if (gate.doorColliderId) this.collision.setBoxEnabled(gate.doorColliderId, true);
      for (const b of gate.statusBulbs) {
        (b.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.3;
      }
    }
    for (const l of this.map.lockers) {
      l.state = 'empty';
      l.occupantId = null;
      l.leftDoor.rotation.y = 0;
      l.rightDoor.rotation.y = 0;
      l.doorAnimTimer = 0;
    }
    this.activeHatch = null;
    this.vfx.setEndgameCollapseIntensity(0);
    for (const h of this.map.hatchSpots) {
      h.state = 'hidden';
      h.mesh.visible = false;
      if (h.lidMesh) h.lidMesh.rotation.x = 0;
      if (h.hatchLight) h.hatchLight.intensity = 0;
      if (h.mistColumn) h.mistColumn.visible = false;
    }
  }

  private spawnActorsFromMeta(
    assetManager: CharacterAssetManager,
    customSurvivorTemplate: LoadedCharacterAsset | null,
    customKillerTemplate: LoadedCharacterAsset | null,
  ): void {
    let survIdx = 0;
    for (const meta of this.startPayload.actorMeta) {
      const spawn =
        meta.role === 'killer'
          ? this.map.killerSpawn.clone()
          : this.map.survivorSpawns[survIdx++ % this.map.survivorSpawns.length].clone();
      const customClone =
        meta.role === 'killer'
          ? customKillerTemplate
            ? assetManager.cloneAssetInstance(customKillerTemplate)
            : null
          : customSurvivorTemplate
            ? assetManager.cloneAssetInstance(customSurvivorTemplate)
            : null;

      const jacketColor =
        meta.role === 'survivor' && meta.id === this.startPayload.localActorId
          ? this.progression.getEquippedOutfitColor()
          : meta.jacketColor;
      const actor = new CharacterActor(
        this.scene,
        meta.id,
        meta.name,
        meta.role,
        meta.isBot,
        spawn,
        jacketColor,
        customClone,
        meta.killerId,
      );
      if (meta.role === 'killer') {
        actor.pitch = -0.04;
        this.killer = actor;
      } else {
        this.survivors.push(actor);
      }

      const nowMs = performance.now();
      this.actorById.set(actor.id, actor);
      this.interpTracks.set(actor.id, {
        targetPos: spawn.clone(),
        targetFacingYaw: 0,
        targetFlashlightYaw: 0,
        samples: [{ recvMs: nowMs, x: spawn.x, y: spawn.y, z: spawn.z, facingYaw: 0, flashlightYaw: 0 }],
      });

      if (actor.id === this.startPayload.localActorId) {
        this.localActor = actor;
        this.localSimPos.copy(spawn);
        this.localVisualError.set(0, 0, 0);
      }
    }
  }

  setAuraDebug(_enabled: boolean): void {
    // Anti-wallhack: Aura Debug is strictly disabled during Online 4v1 Multiplayer matches!
    this.auraDebugOverride = false;
  }

  setParticleDensity(density: ParticleDensity): void {
    this.vfx.setParticleDensity(density);
  }

  handleSpacePress(): void {
    if (this.trialFinished) return;
    this.net.sendAction('space');
  }

  handleKeyEPress(): void {
    if (this.trialFinished) return;
    this.net.sendAction('interact_tap');
  }

  handleAbilityPress(): void {
    if (this.trialFinished) return;
    this.net.sendAction('ability');
  }

  handleRoleCycleSpectate(): void {
    if (this.localActor.role === 'survivor' && !this.localActor.isPlayableOnMap()) {
      this.spectateIndex = (this.spectateIndex + 1) % Math.max(1, this.survivors.length);
    }
  }

  // =========================================================================
  // AUTHORITATIVE SNAPSHOT & EVENT INGESTION
  // =========================================================================
  private handleServerSnapshot(snap: NetWorldSnapshot, events: NetGameEvent[]): void {
    const nowMs = performance.now();
    if (this.lastSnapReceivedAtMs > 0) {
      const rawDeltaMs = Math.max(15, Math.min(240, nowMs - this.lastSnapReceivedAtMs));
      const deviation = Math.abs(rawDeltaMs - this.smoothedSnapIntervalMs);
      this.smoothedSnapIntervalMs = this.smoothedSnapIntervalMs * 0.85 + rawDeltaMs * 0.15;
      this.snapJitterMs = this.snapJitterMs * 0.82 + deviation * 0.18;
      // Adaptive interpolation buffer: absorbs network jitter smoothly without adding unnecessary delay!
      this.interpDelayMs = Math.max(65, Math.min(165, this.smoothedSnapIntervalMs + this.snapJitterMs * 1.6 + 14));
    }
    this.lastSnapReceivedAtMs = nowMs;
    this.lastSnap = snap;

    // 1. Apply Actor States + Authoritative Reconciliation (Local) + Jitter-Buffered Samples (Remote)
    for (const s of snap.actors) {
      const actor = this.actorById.get(s.id);
      if (!actor) continue;
      this.applyNetActorMetadata(actor, s);

      const track = this.interpTracks.get(s.id)!;
      const isLocal = s.id === this.localActor.id;

      if (isLocal) {
        track.targetPos.set(s.x, s.y, s.z);
        track.targetFacingYaw = s.facingYaw;
        track.targetFlashlightYaw = s.flashlightAimYaw ?? 0;

        // Drop all predicted inputs already acknowledged by the authoritative server
        const ackSeq = snap.lastProcessedInputSeq ?? 0;
        while (this.pendingInputs.length > 0 && this.pendingInputs[0].seq <= ackSeq) {
          this.pendingInputs.shift();
        }

        const forcedSnap =
          Boolean(s.carriedByKiller) ||
          s.health === 'hooked' ||
          Boolean(s.insideLockerId) ||
          Boolean(s.trappedInId) ||
          s.anim === 'vault' ||
          Boolean(s.blinkTraveling) ||
          Boolean(s.chainsawSprinting) ||
          (s.attackLungeTimer ?? 0) > 0 ||
          (s.actionLockTimer ?? 0) > 0 ||
          (s.stunTimer ?? 0) > 0;

        if (forcedSnap) {
          this.pendingInputs.length = 0;
          const jumpDist = Math.hypot(this.localSimPos.x - s.x, this.localSimPos.z - s.z);
          if (jumpDist > 1.6) {
            this.localVisualError.set(0, 0, 0);
          } else {
            this.localVisualError.set(
              this.localSimPos.x + this.localVisualError.x - s.x,
              this.localSimPos.y + this.localVisualError.y - s.y,
              this.localSimPos.z + this.localVisualError.z - s.z,
            );
          }
          this.localSimPos.set(s.x, s.y, s.z);
          actor.position.copy(this.localSimPos).add(this.localVisualError);
        } else {
          // True Client-Side Reconciliation: start from authoritative server pose and replay ONLY unacknowledged inputs!
          const reconciled = this.localReconcilePosTemp.set(s.x, s.y, s.z);
          const radius = actor.role === 'killer' ? GAME_CONFIG.KILLER_RADIUS : GAME_CONFIG.SURVIVOR_RADIUS;
          const height = actor.role === 'killer' ? GAME_CONFIG.KILLER_HEIGHT : GAME_CONFIG.SURVIVOR_HEIGHT;
          for (let i = 0; i < this.pendingInputs.length; i++) {
            const p = this.pendingInputs[i];
            if (p.speed <= 0.01 || p.dt <= 0) continue;
            const sinY = Math.sin(p.yaw);
            const cosY = Math.cos(p.yaw);
            let mx = -sinY * p.moveForward + cosY * p.moveRight;
            let mz = -cosY * p.moveForward - sinY * p.moveRight;
            const mag = Math.hypot(mx, mz);
            if (mag > 0.01) {
              mx /= mag;
              mz /= mag;
              reconciled.x += mx * p.speed * p.dt;
              reconciled.z += mz * p.speed * p.dt;
              this.collision.resolveMovement(reconciled, radius, height);
            }
          }

          const errX = this.localSimPos.x - reconciled.x;
          const errY = this.localSimPos.y - reconciled.y;
          const errZ = this.localSimPos.z - reconciled.z;
          const errDist = Math.hypot(errX, errZ);

          if (errDist > 2.8) {
            // Hard teleport / major server correction (e.g., Nurse Blink landing or initial spawn)
            this.localSimPos.copy(reconciled);
            this.localVisualError.set(0, 0, 0);
            actor.position.copy(this.localSimPos);
          } else if (errDist > 0.06 || Math.abs(errY) > 0.05) {
            // Smooth visual absorption — NEVER fights local walking speed or snaps harshly!
            this.localVisualError.x += errX;
            this.localVisualError.y += errY;
            this.localVisualError.z += errZ;
            const visMag = Math.hypot(this.localVisualError.x, this.localVisualError.z);
            if (visMag > 1.5) {
              const scale = 1.5 / visMag;
              this.localVisualError.x *= scale;
              this.localVisualError.z *= scale;
            }
            this.localSimPos.copy(reconciled);
          }
        }
      } else {
        track.targetPos.set(s.x, s.y, s.z);
        track.targetFacingYaw = s.facingYaw;
        track.targetFlashlightYaw = s.flashlightAimYaw ?? 0;

        const prevSample = track.samples.length > 0 ? track.samples[track.samples.length - 1] : null;
        const jump = prevSample ? Math.hypot(prevSample.x - s.x, prevSample.z - s.z) : 0;
        const sample: RemotePoseSample = {
          recvMs: nowMs,
          x: s.x,
          y: s.y,
          z: s.z,
          facingYaw: s.facingYaw,
          flashlightYaw: s.flashlightAimYaw ?? 0,
        };
        if (jump > 4.5) {
          // Teleport discontinuity (Nurse Blink / Hooked / Unhooked / Locker hide): reset buffer cleanly!
          track.samples.length = 0;
          track.samples.push(sample);
          actor.position.set(s.x, s.y, s.z);
          actor.facingYaw = s.facingYaw;
        } else {
          track.samples.push(sample);
          if (track.samples.length > 8) {
            track.samples.shift();
          }
        }
      }
    }

    // 2. Apply World Interactables via O(1) lookup maps (supports both full keyframes and compact delta snapshots!)
    for (const gs of snap.generators) {
      const g = this.genById.get(gs.id);
      if (!g) continue;
      const becameCompleted = g.state !== 'completed' && gs.state === 'completed';
      g.state = gs.state;
      g.progress = gs.progress;
      g.regressing = gs.regressing;
      g.activeRepairers = gs.activeRepairers;
      g.corruptTimer = gs.corruptTimer;
      if (g.corruptCage) g.corruptCage.visible = gs.state === 'blocked';
      if (becameCompleted) {
        g.lampLight.color.setHex(0xfff0cc);
        g.lampLight.intensity = 5.0;
        if (g.spotlightCone) {
          const cm = g.spotlightCone.material as THREE.MeshBasicMaterial;
          cm.color.setHex(0xfff0cc);
          cm.opacity = 0.27;
        }
        for (const b of g.bulbMeshes) {
          const m = b.material as THREE.MeshStandardMaterial;
          m.emissive.setHex(0xffdf9e);
          m.emissiveIntensity = 2.6;
        }
      }
    }

    for (const ps of snap.pallets) {
      const p = this.palletById.get(ps.id);
      if (!p) continue;
      const stateChanged = p.state !== ps.state;
      p.state = ps.state;
      p.plankGroup.visible = ps.state !== 'broken';
      if (stateChanged && p.colliderId) {
        this.collision.setBoxEnabled(p.colliderId, ps.state === 'dropped');
      }
    }

    for (const ws of snap.windows) {
      const w = this.windowById.get(ws.id);
      if (!w) continue;
      w.state = ws.state;
      w.blockedTimer = ws.blockedTimer;
    }

    for (const hs of snap.hooks) {
      const h = this.hookById.get(hs.id);
      if (!h) continue;
      h.state = hs.state;
      h.occupantId = hs.occupantId;
      h.sabotageTimer = hs.sabotageTimer;
      const broken = hs.state === 'sabotaged' || hs.state === 'consumed';
      h.mesh.rotation.z = hs.state === 'consumed' ? 0.78 : hs.state === 'sabotaged' ? 0.72 : 0;
      h.lanternLight.intensity = broken ? 0 : 1.45;
    }

    for (const es of snap.exitGates) {
      const gate = this.gateById.get(es.id);
      if (!gate) continue;
      const stateChanged = gate.state !== es.state;
      gate.state = es.state;
      gate.progress = es.progress;
      if (stateChanged && gate.doorColliderId) {
        this.collision.setBoxEnabled(gate.doorColliderId, es.state !== 'open');
      }
      if (es.state === 'open') {
        gate.gateLight.color.setHex(0x52ff8a);
        gate.gateLight.intensity = 3.8;
      } else if (es.state === 'powered') {
        gate.gateLight.color.setHex(0xff5030);
        gate.gateLight.intensity = 3.2;
      }
    }

    for (const ls of snap.lockers) {
      const l = this.lockerById.get(ls.id);
      if (!l) continue;
      l.state = ls.state;
      l.occupantId = ls.occupantId;
      l.doorAnimTimer = ls.doorAnimTimer;
      if (ls.doorAnimDuration !== undefined) l.doorAnimDuration = ls.doorAnimDuration;
      if (ls.doorAnimMode !== undefined) l.doorAnimMode = ls.doorAnimMode;
      if (ls.crowCount !== undefined) l.crowCount = ls.crowCount;
    }

    for (const cs of snap.chests) {
      const c = this.chestById.get(cs.id);
      if (!c) continue;
      c.state = cs.state;
      c.searchProgress = cs.searchProgress;
    }

    // Hatch sync
    this.activeHatch = null;
    for (const hs of this.map.hatchSpots) {
      if (snap.activeHatchId && hs.id === snap.activeHatchId) {
        hs.state = snap.activeHatchState;
        hs.mesh.visible = snap.activeHatchState !== 'hidden';
        this.activeHatch = hs;
      } else {
        hs.state = 'hidden';
        hs.mesh.visible = false;
      }
    }

    // Bear Traps sync
    for (const ts of snap.bearTraps) {
      let trap = this.bearTraps.get(ts.id);
      if (!trap) {
        const built = createBearTrapModel();
        this.scene.add(built.group);
        trap = {
          id: ts.id,
          position: new THREE.Vector3(ts.x, 0, ts.z),
          state: ts.state,
          trappedSurvivorId: ts.trappedSurvivorId,
          disarmProgress: 0,
          escapeProgress: 0,
          mesh: built.group,
          leftJaw: built.leftJaw,
          rightJaw: built.rightJaw,
          auraMesh: built.auraMesh,
        };
        this.bearTraps.set(ts.id, trap);
      }
      trap.state = ts.state;
      trap.trappedSurvivorId = ts.trappedSurvivorId;
      trap.position.set(ts.x, 0, ts.z);
      trap.mesh.position.set(ts.x, 0, ts.z);
      trap.mesh.visible = ts.state !== 'carried';
    }

    // Flying Huntress Hatchets sync
    const liveHatchetIds = new Set<string>();
    for (const hs of snap.hatchets) {
      liveHatchetIds.add(hs.id);
      let proj = this.hatchets.get(hs.id);
      if (!proj) {
        const mesh = createHatchetProjectileModel();
        mesh.position.set(hs.x, hs.y, hs.z);
        mesh.rotation.y = Math.atan2(hs.vx, hs.vz);
        this.scene.add(mesh);
        proj = {
          id: hs.id,
          position: new THREE.Vector3(hs.x, hs.y, hs.z),
          velocity: new THREE.Vector3(hs.vx, hs.vy, hs.vz),
          age: 0,
          mesh,
        };
        this.hatchets.set(hs.id, proj);
      } else {
        proj.position.set(hs.x, hs.y, hs.z);
        proj.velocity.set(hs.vx, hs.vy, hs.vz);
        proj.mesh.position.copy(proj.position);
      }
    }
    for (const [id, proj] of this.hatchets.entries()) {
      if (!liveHatchetIds.has(id)) {
        this.scene.remove(proj.mesh);
        disposeObject3D(proj.mesh);
        this.hatchets.delete(id);
      }
    }

    // Authoritative Skill Check sync (preserve smooth 60 FPS client needle progression without snapback!)
    const prevScActive = this.localSkillCheck.active;
    const prevNeedle = this.localSkillCheck.needleDeg;
    this.localSkillCheck = { ...snap.localSkillCheck };
    if (prevScActive && this.localSkillCheck.active && Math.abs(prevNeedle - snap.localSkillCheck.needleDeg) < 28) {
      this.localSkillCheck.needleDeg = Math.max(prevNeedle, snap.localSkillCheck.needleDeg);
    }

    // 3. Process Reliable One-Shot Audio, VFX, Toast & BP Events
    for (const ev of events) {
      this.processGameEvent(ev);
    }
  }

  private applyNetActorMetadata(actor: CharacterActor, s: NetActorState): void {
    const prevAnim = actor.activeAnim;
    const prevActionLock = actor.actionLockTimer;
    const prevAttackCd = actor.attackCooldownTimer;
    const prevHatchets = actor.hatchets;

    actor.name = s.name;
    actor.isBot = s.isBot;
    if (actor.id === this.localActor.id && this.initialLocalItem === null) {
      this.initialLocalItem = s.equippedItem;
    }

    actor.speed = s.speed;
    actor.stance = s.stance;
    actor.setAnimState(s.anim);
    if (s.anim === 'pallet_drop' && prevAnim !== 'pallet_drop') {
      actor.triggerPalletDropAnim();
    }
    actor.health = s.health;
    actor.hookStages = s.hookStages;
    actor.hookStageTimer = s.hookStageTimer ?? GAME_CONFIG.HOOK_STAGE_DURATION_SECONDS;
    actor.bleedoutTimer = s.bleedoutTimer ?? GAME_CONFIG.DYING_BLEEDOUT_SECONDS;
    actor.recoverProgress = s.recoverProgress ?? 0;
    actor.healProgress = s.healProgress ?? 0;
    actor.wiggleProgress = s.wiggleProgress ?? 0;
    actor.antiCampProgress = s.antiCampProgress ?? 0;
    actor.hookAttemptProgress = s.hookAttemptProgress ?? 0;
    actor.sacrificeTimer = s.sacrificeTimer ?? 0;
    actor.equippedItem = s.equippedItem;
    actor.itemCharges = s.itemCharges ?? 0;
    actor.itemMaxCharges = s.itemMaxCharges ?? 0;
    actor.perks = [...s.perks];
    actor.exhaustedTimer = s.exhaustedTimer ?? 0;
    actor.sprintBoostTimer = s.sprintBoostTimer ?? 0;
    actor.enduranceTimer = s.enduranceTimer ?? 0;
    actor.mangledTimer = s.mangledTimer ?? 0;
    actor.blindProgress = s.blindProgress ?? 0;
    actor.blindTimer = s.blindTimer ?? 0;
    actor.flashlightActive = Boolean(s.flashlightActive);
    actor.flashlightAimYaw = s.flashlightAimYaw ?? 0;
    actor.mapChanneling = Boolean(s.mapChanneling);
    actor.keyChanneling = Boolean(s.keyChanneling);
    actor.carriedByKiller = Boolean(s.carriedByKiller);
    actor.carryingSurvivorId = s.carryingSurvivorId ?? null;
    actor.hookedOnId = s.hookedOnId ?? null;
    actor.insideLockerId = s.insideLockerId ?? null;
    actor.lockerCrowCount = (Math.max(0, Math.min(3, s.lockerAfkCrows ?? 0)) as 0 | 1 | 2 | 3);
    actor.lockerAction = s.lockerAction ?? 'none';
    actor.trappedInId = s.trappedInId ?? null;
    actor.hitSpeedBoostTimer = s.hitSpeedBoostTimer ?? 0;
    const attackLunge = s.attackLungeTimer ?? 0;
    const attackCd = s.attackCooldownTimer ?? 0;
    actor.attackLungeTimer = attackLunge;
    if (attackCd > prevAttackCd + 0.15) {
      actor.attackHitLanded = attackCd > GAME_CONFIG.ATTACK_MISS_COOLDOWN + 0.2;
    } else if (attackLunge > 0) {
      actor.attackHitLanded = false;
    }
    actor.attackCooldownTimer = attackCd;
    actor.stunTimer = s.stunTimer ?? 0;
    const actionLock = s.actionLockTimer ?? 0;
    if (actionLock > prevActionLock + 0.12) {
      actor.actionLockTotalDuration = Math.max(0.35, actionLock);
    }
    actor.actionLockTimer = actionLock;
    actor.actionLockKind = s.actionLockKind ?? 'none';
    actor.inChase = Boolean(s.inChase);
    actor.bloodlustTier = s.bloodlustTier ?? 0;
    actor.activityLabel = s.activityLabel ?? '';

    actor.trapsCarried = s.trapsCarried ?? 0;
    actor.trapPlaceProgress = s.trapPlaceProgress ?? 0;
    actor.trapperHasteTimer = s.trapperHasteTimer ?? 0;
    actor.isCloaked = Boolean(s.isCloaked);
    actor.cloakChannelProgress = s.cloakChannelProgress ?? 0;
    actor.cloakChannelTarget = s.cloakChannelTarget ?? null;
    actor.uncloakBoostTimer = s.uncloakBoostTimer ?? 0;
    const nextHatchets = s.hatchets ?? 0;
    actor.hatchets = nextHatchets;
    if (actor.id === this.localActor.id && actor.role === 'killer' && actor.killerId === 'huntress' && nextHatchets < prevHatchets) {
      this.camFeel.triggerHatchetRecoil();
    }
    actor.hatchetMax = s.hatchetMax ?? 0;
    actor.hatchetWindup = s.hatchetWindup ?? 0;
    actor.hatchetWinding = Boolean(s.hatchetWinding);
    actor.chainsawCharge = s.chainsawCharge ?? 0;
    actor.chainsawSprinting = Boolean(s.chainsawSprinting);
    actor.overdriveCharge = s.overdriveCharge ?? 0;
    actor.overdriveTimer = s.overdriveTimer ?? 0;
    actor.chainsawBumpTimer = s.chainsawBumpTimer ?? 0;
    actor.chainsawBumpDuration = s.chainsawBumpDuration ?? 2.5;
    actor.powerCooldownTimer = s.powerCooldownTimer ?? 0;
    actor.powerCooldownDuration = s.powerCooldownDuration ?? 0.5;
    actor.powerCooldownKind = s.powerCooldownKind ?? 'none';
    actor.blinkCharges = s.blinkCharges ?? 2;
    actor.blinkMaxCharges = s.blinkMaxCharges ?? 2;
    actor.blinkCharge = s.blinkCharge ?? 0;
    actor.blinkCharging = Boolean(s.blinkCharging);
    actor.blinkTraveling = Boolean(s.blinkTraveling);
    actor.blinkChainTimer = s.blinkChainTimer ?? 0;
    actor.blinkFatigueTimer = s.blinkFatigueTimer ?? 0;
    actor.blinkFatigueDuration = s.blinkFatigueDuration ?? 2.5;
    actor.blinkUsedCount = s.blinkUsedCount ?? 0;

    // Sync Wraith authentic DBD shimmer opacity (0.05 still -> 0.15 moving shimmer!)
    if (actor.role === 'killer' && actor.killerId === 'wraith') {
      const cloakedBaseOp = actor.speed < 0.2 && actor.cloakChannelTarget === null ? 0.05 : 0.15;
      let opacity = actor.isCloaked ? cloakedBaseOp : 1.0;
      if (actor.cloakChannelTarget === 'cloak') {
        opacity = 1.0 - actor.cloakChannelProgress * (1.0 - 0.15);
      } else if (actor.cloakChannelTarget === 'uncloak') {
        opacity = cloakedBaseOp + actor.cloakChannelProgress * (1.0 - cloakedBaseOp);
      }
      actor.setCloakOpacity(opacity);
    }
  }

  private processGameEvent(ev: NetGameEvent): void {
    switch (ev.type) {
      case 'toast':
        this.onToast(ev.message, ev.duration ?? 2.6);
        break;
      case 'anticheat_notice':
        this.onToast(`🛡️ Server Anti-Cheat: ${ev.reason}`, 3.0);
        break;
      case 'bp_award':
        this.scoreFeed.unshift({
          id: this.nextScoreEventId++,
          category: ev.category,
          labelTh: ev.labelTh,
          amount: ev.amount,
          age: 0,
        });
        if (this.scoreFeed.length > 5) this.scoreFeed.pop();
        break;
      case 'loud_noise': {
        const visible = ev.notifyAll || this.startPayload.localRole === 'killer';
        this.vfx.spawnLoudNoise(ev.x, ev.y, ev.z, ev.reason, visible);
        if (visible) this.audio.playLoudNoisePing({ x: ev.x, y: ev.y, z: ev.z });
        break;
      }
      case 'scratch_mark':
        this.vfx.spawnScratchMark(ev.x, ev.z);
        break;
      case 'blood_pool':
        this.vfx.spawnBloodPool(ev.x, ev.z);
        break;
      case 'blood_spray':
        this.vfx.spawnBloodSpray(ev.x, ev.y, ev.z, ev.count);
        break;
      case 'gen_sparks':
        this.vfx.spawnGeneratorSparks(ev.x, ev.y, ev.z, ev.count, ev.explosion);
        break;
      case 'wood_splinters':
        this.vfx.spawnWoodSplinters(ev.x, ev.y, ev.z, ev.count);
        break;
      case 'cloak_smoke':
        this.vfx.spawnCloakSmoke(ev.x, ev.y, ev.z, ev.uncloaking, ev.count);
        break;
      case 'entity_sacrifice':
        this.vfx.spawnEntitySacrificeBurst(ev.x, ev.z);
        break;
      case 'hook_bubble':
        this.vfx.spawnHookBubble(ev.x, ev.y, ev.z);
        break;
      case 'entity_claw_impulse': {
        const target = this.actorById.get(ev.actorId);
        if (target) {
          if (ev.isStab) {
            target.entityStabImpulse = 1.0;
            target.triggerHitFlinch();
          } else {
            target.entityPushbackImpulse = 1.0;
          }
        }
        break;
      }
      case 'sfx':
        this.playSyncedSfx(ev);
        break;
    }
  }

  private playSyncedSfx(ev: Extract<NetGameEvent, { type: 'sfx' }>): void {
    const pos = ev.x !== undefined && ev.z !== undefined ? { x: ev.x, y: ev.y ?? 1.0, z: ev.z } : null;
    const listenActor = this.getFocusSurvivor() ?? this.localActor;
    const dist = pos ? Math.hypot(listenActor.position.x - pos.x, listenActor.position.z - pos.z) : 0;
    const isSelf = ev.sourceActorId === this.localActor.id;
    const isLocalKiller = this.localActor.role === 'killer';
    const attenScale = typeof ev.atten === 'number' ? Math.max(0.05, Math.min(1, ev.atten)) : 1;

    switch (ev.kind) {
      case 'footstep': {
        const role: GameRole = ev.str === 'killer' ? 'killer' : 'survivor';
        const maxD = role === 'killer' ? 22 : 16;
        const atten = isSelf ? 1 : Math.max(0, 1 - dist / maxD);
        if (atten > 0.04) {
          this.audio.playFootstep(role, Boolean(ev.flag), Boolean(ev.flag2), atten, isSelf ? null : pos);
        }
        break;
      }
      case 'weapon_slash':
        this.audio.playWeaponSlash(Boolean(ev.flag), isLocalKiller ? null : pos);
        break;
      case 'scream':
        this.audio.playSurvivorScream(Math.max(0.35, 1 - dist / 48) * attenScale, pos, Boolean(ev.flag));
        break;
      case 'pallet_slam':
        this.audio.playPalletSlam(Boolean(ev.flag), pos);
        break;
      case 'vault_scuff':
        this.audio.playVaultScuff(Boolean(ev.flag), pos);
        break;
      case 'gen_complete':
        this.audio.playGeneratorComplete(pos);
        break;
      case 'gate_powered':
        this.audio.playExitGatePowered();
        break;
      case 'egc_start':
        this.audio.playEndgameCollapseStart();
        break;
      case 'hatch_spawn':
        this.audio.playHatchSpawn();
        break;
      case 'hatch_close':
        this.audio.playHatchSlamClose(pos);
        break;
      case 'self_unhook':
        if (dist < 28 || !pos) this.audio.playSelfUnhookSuccess();
        break;
      case 'chest_open':
        if (dist < 18 || !pos) this.audio.playChestOpen();
        break;
      case 'hook_sabotage':
        this.audio.playHookSabotage(pos);
        break;
      case 'flashlight_blind':
        if (dist < 20 || !pos || isLocalKiller) this.audio.playFlashlightBlind();
        break;
      case 'dead_hard':
        if (dist < 18 || !pos) this.audio.playDeadHardShield();
        break;
      case 'sprint_burst':
        this.audio.playSprintBurstWhoosh();
        break;
      case 'bear_trap_set':
        this.audio.playBearTrapSet(Math.max(0.2, 1 - dist / 30) * attenScale, isLocalKiller ? null : pos);
        break;
      case 'bear_trap_snap':
        this.audio.playBearTrapSnap(Math.max(0.35, 1 - dist / 40) * attenScale, pos);
        break;
      case 'wailing_bell':
        this.audio.playWailingBell(Boolean(ev.flag), Math.max(0.2, 1 - dist / 38) * attenScale, isLocalKiller ? null : pos);
        break;
      case 'hatchet_ready':
        this.audio.playHatchetWindupReady();
        break;
      case 'hatchet_throw':
        this.audio.playHatchetThrow(Math.max(0.15, 1 - dist / 34) * attenScale, isLocalKiller ? null : pos);
        break;
      case 'hatchet_hit':
        this.audio.playHatchetHit(Boolean(ev.flag), Math.max(0.12, 1 - dist / 30) * attenScale, pos);
        break;
      case 'chainsaw_pulse':
        this.audio.playChainsawPulse(ev.num ?? 1, Boolean(ev.flag), Math.max(0.1, 1 - dist / 34) * attenScale, isLocalKiller ? null : pos);
        break;
      case 'chainsaw_bump':
        this.audio.playChainsawBump(isLocalKiller ? null : pos);
        break;
      case 'overdrive':
        if (isLocalKiller || dist < 24 || !pos) this.audio.playOverdriveActivate();
        break;
      case 'nurse_charge':
        this.audio.playNurseBlinkCharge(ev.num ?? 0.5, Math.max(0.1, 1 - dist / 38) * attenScale, isLocalKiller ? null : pos);
        break;
      case 'nurse_blink':
        this.audio.playNurseBlinkWarp(Boolean(ev.flag), Math.max(0.15, 1 - dist / 46) * attenScale, isLocalKiller ? null : pos);
        break;
      case 'nurse_fatigue':
        this.audio.playNurseFatigue(Math.max(0.12, 1 - dist / 28) * attenScale, isLocalKiller ? null : pos);
        break;
      case 'explosion':
        this.audio.playExplosion(Math.max(0.15, 1 - dist / 42) * attenScale, pos);
        break;
      case 'entity_roar':
        this.audio.playEntitySacrificeRoar(pos);
        break;
      case 'hook_impale':
        this.audio.playHookImpale(pos);
        break;
      case 'unhook_lift':
        this.audio.playUnhookLift(pos);
        break;
      case 'entity_stage2':
        this.audio.playEntityStage2Summon(pos);
        break;
      case 'entity_stab':
        this.audio.playEntityClawStab(pos);
        break;
      case 'hook_strain':
        this.audio.playHookAttemptStrain(Boolean(ev.flag), pos);
        break;
      case 'skillcheck_warn':
        this.audio.playSkillCheckWarning();
        break;
      case 'skillcheck_result':
        this.audio.playSkillCheckResult((ev.str as 'great' | 'good' | 'miss') ?? 'good');
        break;
      case 'locker_door': {
        const mode = (ev.str as 'slow' | 'fast' | 'killer_open' | 'rattle') ?? 'fast';
        this.audio.playLockerDoor(mode, pos);
        break;
      }
      case 'stillness_crow':
        this.audio.playStillnessCrow(ev.num ?? 1, pos);
        break;
      case 'muffled_breath':
        if (dist <= 5.5 || isSelf) {
          this.audio.playMuffledBreath(isSelf ? 0.55 : Math.max(0.18, 1 - dist / 5.5), pos);
        }
        break;
    }
  }

  private handleServerMatchEnd(payload: NetMatchEndPayload): void {
    if (this.trialFinished) return;
    this.trialFinished = true;

    const progressionReward = this.progression.recordTrialCompletion({
      role: payload.playerRole,
      categoryTotals: payload.categoryTotals,
      escaped: payload.localEscaped,
      sacrificedCount: payload.sacrificedCount,
      gensCompleted: payload.gensCompleted,
      totalHooks: payload.totalHooks,
      mode: 'online',
      killerId: payload.killerId,
      isVictory: payload.isVictory,
      outcomeTitleTh: payload.outcomeTitleTh,
      escapedCount: payload.escapedCount,
    });

    if (payload.playerRole === 'survivor') {
      this.progression.resolveMatchItemInventory({
        broughtItem: this.initialLocalItem ?? 'none',
        finalItem: payload.localEquippedItem ?? this.localActor.equippedItem,
        escaped: payload.localEscaped,
        depleted: Boolean(payload.localItemDepleted),
      });
    }

    this.summary = {
      finished: true,
      playerRole: payload.playerRole,
      killerId: payload.killerId,
      outcomeTitleTh: payload.outcomeTitleTh,
      outcomeSubtitleTh: payload.outcomeSubtitleTh,
      isVictory: payload.isVictory,
      escapedCount: payload.escapedCount,
      sacrificedCount: payload.sacrificedCount,
      hatchEscaped: payload.hatchEscaped,
      egcTriggered: payload.egcTriggered,
      egcKills: payload.egcKills,
      gensCompleted: payload.gensCompleted,
      totalHooks: payload.totalHooks,
      palletStuns: payload.palletStuns,
      durationSeconds: payload.durationSeconds,
      survivors: payload.survivors,
      progression: progressionReward,
    };
  }

  // =========================================================================
  // 60 FPS CLIENT UPDATE (INPUT STREAMING, PREDICTION, INTERPOLATION & RENDER)
  // =========================================================================
  update(dt: number, localCmd: PlayerCommand, playAudio = true): TrialHudSnapshot {
    this.animClock += dt;

    // Smoothly step visual choreography timers at 60+ FPS between 20 Hz server snapshots!
    for (const actor of this.actorById.values()) {
      if (actor.attackLungeTimer > 0) actor.attackLungeTimer = Math.max(0, actor.attackLungeTimer - dt);
      if (actor.attackCooldownTimer > 0) actor.attackCooldownTimer = Math.max(0, actor.attackCooldownTimer - dt);
      if (actor.actionLockTimer > 0) actor.actionLockTimer = Math.max(0, actor.actionLockTimer - dt);
      if (actor.stunTimer > 0) actor.stunTimer = Math.max(0, actor.stunTimer - dt);
      if (actor.chainsawBumpTimer > 0) actor.chainsawBumpTimer = Math.max(0, actor.chainsawBumpTimer - dt);
      if (actor.powerCooldownTimer > 0) {
        actor.powerCooldownTimer = Math.max(0, actor.powerCooldownTimer - dt);
        if (actor.powerCooldownTimer <= 0) actor.powerCooldownKind = 'none';
      }
      if (actor.trapperHasteTimer > 0) actor.trapperHasteTimer = Math.max(0, actor.trapperHasteTimer - dt);
      if (actor.uncloakBoostTimer > 0) actor.uncloakBoostTimer = Math.max(0, actor.uncloakBoostTimer - dt);
      if (actor.blinkFatigueTimer > 0) actor.blinkFatigueTimer = Math.max(0, actor.blinkFatigueTimer - dt);
      if (actor.hitSpeedBoostTimer > 0) actor.hitSpeedBoostTimer = Math.max(0, actor.hitSpeedBoostTimer - dt);
      if (actor.sacrificeTimer > 0) actor.sacrificeTimer = Math.min(4.2, actor.sacrificeTimer + dt);
    }

    // Age floating BP feed
    for (let i = this.scoreFeed.length - 1; i >= 0; i--) {
      this.scoreFeed[i].age += dt;
      if (this.scoreFeed[i].age >= 3.2) this.scoreFeed.splice(i, 1);
    }

    // 1. Instant 0ms local camera look
    if (!this.trialFinished) {
      this.localActor.yaw -= localCmd.lookDeltaX;
      this.localActor.pitch -= localCmd.lookDeltaY;
      const minP = this.localActor.role === 'killer' ? -1.15 : -1.1;
      const maxP = this.localActor.role === 'killer' ? 1.15 : 0.45;
      this.localActor.pitch = Math.max(minP, Math.min(maxP, this.localActor.pitch));

      // Smart adaptive input streaming: 20 Hz when moving/aiming, instant on button edge or fast turn, 4 Hz idle keepalive
      const btnSig = `${localCmd.moveForward},${localCmd.moveRight},${localCmd.sprint},${localCmd.crouch},${localCmd.interact},${localCmd.secondaryAction},${localCmd.useItem},${localCmd.attack}`;
      const isActiveInput =
        localCmd.moveForward !== 0 ||
        localCmd.moveRight !== 0 ||
        localCmd.interact ||
        localCmd.secondaryAction ||
        localCmd.useItem ||
        localCmd.attack;
      const aimMoved =
        Math.abs(this.localActor.yaw - this.lastSentYaw) > 0.035 ||
        Math.abs(this.localActor.pitch - this.lastSentPitch) > 0.035;
      const targetInterval = isActiveInput || aimMoved ? 1 / 20 : 0.25;
      this.inputSendAccum += dt;

      const predictedSpeed = this.computeLocalPredictedSpeed(localCmd);
      if (this.inputSendAccum >= targetInterval || btnSig !== this.lastSentButtons) {
        this.inputSendAccum = 0;
        this.lastSentButtons = btnSig;
        const qYaw = Math.round(this.localActor.yaw * 1000) / 1000;
        const qPitch = Math.round(this.localActor.pitch * 1000) / 1000;
        this.lastSentYaw = qYaw;
        this.lastSentPitch = qPitch;
        const seq = this.inputSeq++;
        const pkt: NetInputPacket = {
          seq,
          yaw: qYaw,
          pitch: qPitch,
          moveForward: localCmd.moveForward,
          moveRight: localCmd.moveRight,
          sprint: localCmd.sprint,
          crouch: localCmd.crouch,
          interact: localCmd.interact,
          secondary: localCmd.secondaryAction,
          useItem: localCmd.useItem,
          attack: localCmd.attack,
        };
        this.net.sendInput(pkt);
        this.pendingInputs.push({
          seq,
          dt: 0,
          yaw: qYaw,
          moveForward: localCmd.moveForward,
          moveRight: localCmd.moveRight,
          speed: predictedSpeed,
        });
        if (this.pendingInputs.length > 75) {
          this.pendingInputs.shift();
        }
      }

      // True 0ms-latency local prediction + smooth error-decay reconciliation
      this.predictAndReconcileLocalActor(dt, localCmd, predictedSpeed);
    }

    // 2. Jitter-Buffered Snapshot Timeline Interpolation for remote actors (silky 60-120 FPS even under ±60ms jitter!)
    const renderTimeMs = performance.now() - this.interpDelayMs;
    for (const [id, actor] of this.actorById.entries()) {
      if (id === this.localActor.id) {
        if (actor.flashlightActive) {
          actor.flashlightAimYaw = actor.yaw + Math.PI;
        }
        continue;
      }
      const track = this.interpTracks.get(id);
      if (!track || track.samples.length === 0) continue;
      const samples = track.samples;

      if (samples.length === 1) {
        const s0 = samples[0];
        actor.position.set(s0.x, s0.y, s0.z);
        actor.facingYaw = s0.facingYaw;
        actor.flashlightAimYaw = s0.flashlightYaw;
        continue;
      }

      // Find surrounding historical samples [s0, s1] bracketing renderTimeMs
      let idx = samples.length - 1;
      for (let i = 0; i < samples.length - 1; i++) {
        if (samples[i].recvMs <= renderTimeMs && samples[i + 1].recvMs >= renderTimeMs) {
          idx = i;
          break;
        }
      }

      if (idx < samples.length - 1) {
        const a = samples[idx];
        const b = samples[idx + 1];
        const span = Math.max(1, b.recvMs - a.recvMs);
        const t = Math.max(0, Math.min(1, (renderTimeMs - a.recvMs) / span));
        actor.position.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
        actor.facingYaw = this.lerpAngle(a.facingYaw, b.facingYaw, t);
        actor.flashlightAimYaw = this.lerpAngle(a.flashlightYaw, b.flashlightYaw, t);
      } else if (renderTimeMs < samples[0].recvMs) {
        const s0 = samples[0];
        actor.position.set(s0.x, s0.y, s0.z);
        actor.facingYaw = s0.facingYaw;
        actor.flashlightAimYaw = s0.flashlightYaw;
      } else {
        // Packet briefly delayed by internet jitter: gently extrapolate up to 85ms with velocity damping so actors NEVER freeze-lurch!
        const prev = samples[samples.length - 2];
        const last = samples[samples.length - 1];
        const segDtSec = Math.max(0.02, (last.recvMs - prev.recvMs) / 1000);
        const overSec = Math.min(0.085, Math.max(0, (renderTimeMs - last.recvMs) / 1000));
        const dampedOver = 0.085 * (1 - Math.exp(-overSec / 0.085));
        const vx = (last.x - prev.x) / segDtSec;
        const vz = (last.z - prev.z) / segDtSec;
        // Guard against wild extrapolation spikes
        const spd = Math.hypot(vx, vz);
        const maxSpd = 12.5;
        const scale = spd > maxSpd ? maxSpd / spd : 1;
        actor.position.set(
          last.x + vx * scale * dampedOver,
          last.y,
          last.z + vz * scale * dampedOver,
        );
        actor.facingYaw = this.lerpAngle(actor.facingYaw, last.facingYaw, Math.min(1, dt * 16));
        actor.flashlightAimYaw = this.lerpAngle(actor.flashlightAimYaw, last.flashlightYaw, Math.min(1, dt * 16));
      }
    }

    // 3. Smoothly advance local Skill Check needle at 60 FPS between 20 Hz server ticks
    if (this.localSkillCheck.active) {
      const needleSpeed = this.localSkillCheck.kind === 'struggle' ? 245 : 280;
      this.localSkillCheck.needleDeg = Math.min(358, this.localSkillCheck.needleDeg + needleSpeed * dt);
    }

    // 4. Smoothly animate world objects, Entity legs, Hatchets & EGC ground cracks
    this.updateWorldAnimations(dt);
    this.updateAuras();

    // 5. Update 3D character meshes, camera & VFX
    const isLocalKillerFPS = this.localActor.role === 'killer';
    for (const s of this.survivors) {
      s.updateVisuals(dt, false, s.id === this.localActor.id);
    }
    this.killer.updateVisuals(dt, isLocalKillerFPS, isLocalKillerFPS);
    this.updateCamera(dt);
    this.vfx.update(dt, this.camera);

    // 6. Sync 3D Spatial Audio Listener & continuous ambient/terror/chase/hatch/lullaby loops
    this.camera.getWorldDirection(this.camForward);
    this.camUp.set(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();
    this.audio.updateListener(this.camera.position, this.camForward, this.camUp);

    const focusSurv = this.getFocusSurvivor();
    const terrorIntensity = this.computeTerrorIntensity(focusSurv);
    const nearestGen = this.getNearestGeneratorAudioInfo(focusSurv ? focusSurv.position : this.localActor.position);
    const openHatchDist =
      this.activeHatch && this.activeHatch.state === 'open'
        ? Math.hypot(
            (focusSurv ? focusSurv.position.x : this.localActor.position.x) - this.activeHatch.position.x,
            (focusSurv ? focusSurv.position.z : this.localActor.position.z) - this.activeHatch.position.z,
          )
        : 999;
    const egcActive = Boolean(this.lastSnap?.egcActive);
    const egcRemaining = this.lastSnap?.egcRemaining ?? GAME_CONFIG.ENDGAME_COLLAPSE_SECONDS;
    const egcUrgency = egcActive ? Math.max(0, Math.min(1, 1 - egcRemaining / GAME_CONFIG.ENDGAME_COLLAPSE_SECONDS)) : 0;
    const localInChase =
      this.localActor.role === 'killer'
        ? this.killer.inChase
        : Boolean(focusSurv && focusSurv.inChase);
    const huntressLullabyDist =
      this.killer.killerId === 'huntress' && focusSurv
        ? Math.hypot(focusSurv.position.x - this.killer.position.x, focusSurv.position.z - this.killer.position.z)
        : 999;

    if (playAudio && !this.trialFinished) {
      this.audio.update(dt, {
        nearestGenDistance: nearestGen.distance,
        nearestGenProgress: nearestGen.progress,
        nearestGenPos: nearestGen.pos,
        nearestGenRegressing: nearestGen.regressing,
        terrorIntensity,
        inChase: localInChase,
        openHatchDistance: openHatchDist,
        openHatchPos:
          this.activeHatch && this.activeHatch.state === 'open'
            ? { x: this.activeHatch.position.x, y: 0.4, z: this.activeHatch.position.z }
            : null,
        egcUrgency,
        huntressLullabyDist,
        huntressPos:
          this.killer.killerId === 'huntress' ? { x: this.killer.position.x, y: 1.75, z: this.killer.position.z } : null,
      });
    }

    return this.buildHudSnapshot(terrorIntensity, huntressLullabyDist, focusSurv);
  }

  private computeLocalPredictedSpeed(cmd: PlayerCommand): number {
    const actor = this.localActor;
    if (!actor.isPlayableOnMap()) return 0;
    if (cmd.moveForward === 0 && cmd.moveRight === 0) return 0;
    if (cmd.interact && this.lastSnap?.localActiveAction) return 0;

    if (actor.role === 'survivor') {
      if (actor.health === 'dying') return GAME_CONFIG.SURVIVOR_CRAWL_SPEED;
      if (actor.sprintBoostTimer > 0 || actor.hitSpeedBoostTimer > 0) {
        return GAME_CONFIG.SURVIVOR_SPRINT_SPEED * 1.5;
      }
      if (actor.mapChanneling || actor.keyChanneling || actor.flashlightActive) {
        return GAME_CONFIG.SURVIVOR_WALK_SPEED;
      }
      if (cmd.crouch) return GAME_CONFIG.SURVIVOR_CROUCH_SPEED;
      return cmd.sprint ? GAME_CONFIG.SURVIVOR_SPRINT_SPEED : GAME_CONFIG.SURVIVOR_WALK_SPEED;
    }

    // Killer authoritative speed matching ServerTrialSimulation
    const baseSpeed = KILLER_BY_ID[actor.killerId as KillerId]?.baseSpeed ?? 4.6;
    if (actor.trapPlaceProgress > 0.01) return 0;
    if (actor.blinkFatigueTimer > 0) return NURSE_BLINK_CONFIG.FATIGUE_MOVE_SPEED;
    if (actor.blinkCharging) return NURSE_BLINK_CONFIG.CHARGE_MOVE_SPEED;
    if (actor.cloakChannelTarget !== null) {
      return actor.cloakChannelTarget === 'uncloak'
        ? WRAITH_POWER_CONFIG.UNCLOAKING_MOVE_SPEED
        : WRAITH_POWER_CONFIG.CLOAKING_MOVE_SPEED;
    }
    if (actor.uncloakBoostTimer > 0) return WRAITH_POWER_CONFIG.UNCLOAK_BOOST_SPEED;
    if (actor.isCloaked) return WRAITH_POWER_CONFIG.CLOAKED_MOVE_SPEED;
    if (actor.hatchetWinding) return HUNTRESS_POWER_CONFIG.WINDUP_MOVE_SPEED;
    if (actor.chainsawCharge > 0.02) return 3.68;

    let spd = actor.carryingSurvivorId ? GAME_CONFIG.KILLER_CARRY_SPEED : baseSpeed;
    if (actor.attackCooldownTimer > 0) spd *= 0.45;
    if (actor.bloodlustTier > 0 && !actor.carryingSurvivorId) spd += actor.bloodlustTier * 0.2;
    if (actor.trapperHasteTimer > 0) spd = Math.max(spd, TRAPPER_POWER_CONFIG.POST_SET_HASTE_SPEED);
    return spd;
  }

  private predictAndReconcileLocalActor(dt: number, cmd: PlayerCommand, predictedSpeed: number): void {
    const actor = this.localActor;
    const track = this.interpTracks.get(actor.id);
    if (!track) return;

    const lockedOnServer =
      !actor.isPlayableOnMap() ||
      actor.health === 'hooked' ||
      actor.carriedByKiller ||
      Boolean(actor.insideLockerId) ||
      Boolean(actor.trappedInId) ||
      actor.stunTimer > 0 ||
      actor.actionLockTimer > 0 ||
      actor.activeAnim === 'vault' ||
      actor.chainsawBumpTimer > 0 ||
      actor.chainsawSprinting ||
      actor.blinkTraveling ||
      actor.attackLungeTimer > 0;

    if (!lockedOnServer && predictedSpeed > 0.05) {
      const sinY = Math.sin(actor.yaw);
      const cosY = Math.cos(actor.yaw);
      let mx = -sinY * cmd.moveForward + cosY * cmd.moveRight;
      let mz = -cosY * cmd.moveForward - sinY * cmd.moveRight;
      const mag = Math.hypot(mx, mz);
      if (mag > 0.01) {
        mx /= mag;
        mz /= mag;
        this.localSimPos.x += mx * predictedSpeed * dt;
        this.localSimPos.z += mz * predictedSpeed * dt;
        this.collision.resolveMovement(
          this.localSimPos,
          actor.role === 'killer' ? GAME_CONFIG.KILLER_RADIUS : GAME_CONFIG.SURVIVOR_RADIUS,
          actor.role === 'killer' ? GAME_CONFIG.KILLER_HEIGHT : GAME_CONFIG.SURVIVOR_HEIGHT,
        );
        if (this.pendingInputs.length > 0) {
          const latest = this.pendingInputs[this.pendingInputs.length - 1];
          latest.dt += dt;
          latest.speed = predictedSpeed;
        }
        if (actor.role === 'survivor') {
          actor.facingYaw = this.lerpAngle(actor.facingYaw, Math.atan2(mx, mz), Math.min(1, dt * 14));
        }
      }
    } else if (lockedOnServer) {
      const lockAlpha = 1 - Math.exp(-22 * dt);
      this.localSimPos.lerp(track.targetPos, lockAlpha);
    }

    // Exponentially decay any visual reconciliation offset without ever fighting live movement!
    const errDecay = Math.exp(-14 * dt);
    this.localVisualError.multiplyScalar(errDecay);
    if (this.localVisualError.lengthSq() < 0.00002) {
      this.localVisualError.set(0, 0, 0);
    }
    actor.position.copy(this.localSimPos).add(this.localVisualError);

    if (actor.role === 'killer') {
      actor.facingYaw = actor.yaw + Math.PI;
      if (this.blinkReticle) {
        if (actor.killerId === 'nurse' && actor.blinkCharging) {
          const isChain = actor.blinkUsedCount > 0;
          const aimX = Math.sin(actor.facingYaw);
          const aimZ = Math.cos(actor.facingYaw);
          const desiredDist = computeBlinkChargeDistance(actor.blinkCharge, isChain);
          const maxDist = isChain
            ? NURSE_BLINK_CONFIG.CHAIN_BLINK_MAX_DIST
            : NURSE_BLINK_CONFIG.FIRST_BLINK_MAX_DIST;
          const preview = computeValidatedBlinkLanding(
            actor.position.x,
            actor.position.z,
            aimX,
            aimZ,
            desiredDist,
            maxDist,
            this.collision,
          );
          this.blinkReticle.group.visible = true;
          this.blinkReticle.group.position.set(preview.x, 0, preview.z);
          const colorHex = !preview.valid || preview.blockedByThickWall ? 0xf87171 : preview.piercedObstacle ? 0x38bdf8 : 0x67e8f9;
          this.blinkReticle.ringMat.color.setHex(colorHex);
          this.blinkReticle.coreMat.color.setHex(colorHex);
        } else {
          this.blinkReticle.group.visible = false;
        }
      }
    }
  }

  private updateWorldAnimations(dt: number): void {
    // Generators pistons & lights
    for (let i = 0; i < this.map.generators.length; i++) {
      const gen = this.map.generators[i];
      const pistonSpeed = gen.state === 'completed' ? 14 : 2.2 + gen.progress * 9.5;
      for (let p = 0; p < gen.pistons.length; p++) {
        gen.pistons[p].position.y = 1.22 + Math.sin(this.animClock * pistonSpeed + i + p * 1.4) * 0.045;
      }
      if (gen.state === 'incomplete') {
        gen.lampLight.intensity = 1.9 + gen.progress * 1.5 + Math.sin(this.animClock * (4.5 + gen.progress * 6) + i) * 0.28;
        if (gen.spotlightCone) {
          const cm = gen.spotlightCone.material as THREE.MeshBasicMaterial;
          cm.opacity = 0.13 + gen.progress * 0.08 + Math.sin(this.animClock * 4.5 + i) * 0.018;
        }
      }
    }

    // Stage 2 Hook Entity Spider Legs (anchored to hookPoint, reactive to claw stab & pushback!)
    const stage2Hooks: Array<{
      id: string;
      x: number;
      z: number;
      progress: number;
      stabFlash: number;
      pushback: number;
    }> = [];
    for (const s of this.survivors) {
      if (s.health === 'hooked' && s.hookStages === 2 && s.sacrificeTimer <= 0 && s.hookedOnId) {
        const hk = this.map.hooks.find((h) => h.id === s.hookedOnId);
        if (hk) {
          stage2Hooks.push({
            id: hk.id,
            x: hk.hookPoint.x,
            z: hk.hookPoint.z,
            progress: 1 - s.hookStageTimer / GAME_CONFIG.HOOK_STAGE_DURATION_SECONDS,
            stabFlash: s.entityStabImpulse,
            pushback: s.entityPushbackImpulse,
          });
        }
      }
    }
    this.vfx.syncHookStage2EntityLegs(stage2Hooks);

    // Pallets slam smooth rotation
    for (const pal of this.map.pallets) {
      if (pal.state === 'broken') continue;
      const targetRotZ = pal.state === 'dropped' ? -Math.PI * 0.5 : -0.14;
      pal.plankGroup.rotation.z += (targetRotZ - pal.plankGroup.rotation.z) * Math.min(1, dt * 16);
    }

    // Exit Gate bulbs & sliding doors
    for (const gate of this.map.exitGates) {
      for (let i = 0; i < gate.statusBulbs.length; i++) {
        const threshold = (i + 1) * 0.25;
        const mat = gate.statusBulbs[i].material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = gate.progress >= threshold ? 2.6 : gate.state === 'powered' ? 0.55 : 0.15;
      }
      if (gate.state === 'open') {
        gate.doorMesh.position.y += (6.2 - gate.doorMesh.position.y) * Math.min(1, dt * 2.5);
      }
    }

    // Locker hinged doors & overhead AFK Stillness Crows
    for (const lock of this.map.lockers) {
      updateLockerVisuals(lock, dt, this.animClock);
    }

    // Chest lids
    for (const c of this.map.chests) {
      if (c.state === 'opened') {
        c.lidMesh.rotation.x += (-1.35 - c.lidMesh.rotation.x) * Math.min(1, dt * 8);
        c.lidMesh.position.y = 0.72;
        c.lidMesh.position.z = -0.25;
      }
    }

    // Bear Trap jaws
    for (const trap of this.bearTraps.values()) {
      if (trap.state === 'carried') continue;
      const targetJawX = trap.state === 'armed' ? -Math.PI * 0.45 : -0.16;
      trap.leftJaw.rotation.x += (targetJawX - trap.leftJaw.rotation.x) * Math.min(1, dt * 16);
      trap.rightJaw.rotation.x += (targetJawX - trap.rightJaw.rotation.x) * Math.min(1, dt * 16);
    }

    // Interpolate flying Hatchets smoothly between snapshots
    for (const h of this.hatchets.values()) {
      h.velocity.y -= 9.8 * dt;
      h.position.addScaledVector(h.velocity, dt);
      h.mesh.position.copy(h.position);
      h.mesh.rotation.x -= dt * 19;
    }

    // Hatch mist & lid
    if (this.activeHatch) {
      const isOpen = this.activeHatch.state === 'open';
      if (this.activeHatch.lidMesh) {
        const targetRot = isOpen ? -Math.PI * 0.58 : 0;
        this.activeHatch.lidMesh.rotation.x += (targetRot - this.activeHatch.lidMesh.rotation.x) * Math.min(1, dt * 8);
      }
      if (this.activeHatch.mistColumn) {
        this.activeHatch.mistColumn.visible = isOpen;
        if (isOpen) this.activeHatch.mistColumn.rotation.y += dt * 1.2;
      }
      if (this.activeHatch.hatchLight) {
        this.activeHatch.hatchLight.intensity = isOpen ? 2.4 + Math.sin(this.animClock * 5) * 0.45 : 0;
      }
    }

    // Endgame Collapse ground cracks
    if (this.lastSnap?.egcActive) {
      const elapsedFrac = 1 - this.lastSnap.egcRemaining / GAME_CONFIG.ENDGAME_COLLAPSE_SECONDS;
      this.vfx.setEndgameCollapseIntensity(0.08 + elapsedFrac * 0.92);
    } else {
      this.vfx.setEndgameCollapseIntensity(0);
    }
  }

  private updateAuras(): void {
    const isKiller = this.startPayload.localRole === 'killer';
    const localSurv = !isKiller ? this.localActor : null;
    const localBlindInLocker = Boolean(localSurv?.insideLockerId) && !this.auraDebugOverride;
    const mapActive = !localBlindInLocker && Boolean(localSurv?.mapChanneling);
    const keyActive = !localBlindInLocker && Boolean(localSurv?.keyChanneling);
    const hasWOO = !localBlindInLocker && Boolean(localSurv?.hasPerk('windows_of_opportunity'));
    const hasBond = !localBlindInLocker && Boolean(localSurv?.hasPerk('bond'));
    const hookedSurvs = this.survivors.filter((s) => s.health === 'hooked');
    const kindredActive =
      !localBlindInLocker &&
      hookedSurvs.length > 0 &&
      (Boolean(localSurv?.hasPerk('kindred')) || hookedSurvs.some((s) => s.hasPerk('kindred')));
    const gatesPowered = Boolean(this.lastSnap?.gatesPowered);

    for (const g of this.map.generators) {
      if (g.auraMesh) {
        g.auraMesh.visible =
          this.auraDebugOverride ||
          (isKiller && (g.state === 'incomplete' || g.state === 'blocked')) ||
          (mapActive && g.state === 'incomplete');
      }
    }

    const killerCarrying = isKiller && Boolean(this.killer.carryingSurvivorId);
    for (const h of this.map.hooks) {
      if (h.auraMesh) h.auraMesh.visible = this.auraDebugOverride || (killerCarrying && h.state === 'ready');
    }

    for (const gate of this.map.exitGates) {
      if (gate.auraMesh) gate.auraMesh.visible = this.auraDebugOverride || (!localBlindInLocker && (gatesPowered || mapActive));
    }

    const wooTier = this.progression.getPerkTier('windows_of_opportunity');
    const wooRange = wooTier === 3 ? 30 : wooTier === 2 ? 26 : 22;
    for (const pal of this.map.pallets) {
      if (!pal.auraMesh) continue;
      const show =
        hasWOO &&
        pal.state !== 'broken' &&
        localSurv !== null &&
        Math.hypot(pal.position.x - localSurv.position.x, pal.position.z - localSurv.position.z) <= wooRange;
      pal.auraMesh.visible = this.auraDebugOverride || show;
    }
    for (const win of this.map.windows) {
      if (!win.auraMesh) continue;
      const show =
        hasWOO &&
        win.state === 'open' &&
        localSurv !== null &&
        Math.hypot(win.position.x - localSurv.position.x, win.position.z - localSurv.position.z) <= wooRange;
      win.auraMesh.visible = this.auraDebugOverride || show;
    }

    const huntressNeedsReload = isKiller && this.killer.killerId === 'huntress' && this.killer.hatchets <= 2;
    for (const lock of this.map.lockers) {
      if (lock.auraMesh) lock.auraMesh.visible = this.auraDebugOverride || (huntressNeedsReload && lock.state === 'empty');
    }
    for (const chest of this.map.chests) {
      if (chest.auraMesh) chest.auraMesh.visible = this.auraDebugOverride;
    }

    const isTrapperPlayer = isKiller && this.killer.killerId === 'trapper';
    for (const trap of this.bearTraps.values()) {
      trap.auraMesh.visible = (this.auraDebugOverride || isTrapperPlayer) && trap.state !== 'carried';
    }

    for (const h of this.map.hatchSpots) {
      if (h.auraMesh) h.auraMesh.visible = (this.auraDebugOverride || mapActive) && h.mesh.visible;
    }

    const bbqSet = new Set(this.lastSnap?.bbqRevealIds ?? []);
    const bitterSet = new Set(this.lastSnap?.bitterRevealIds ?? []);
    const bbqActive = (this.lastSnap?.bbqAuraTimer ?? 0) > 0;
    const bitterActive = (this.lastSnap?.bitterMurmurTimer ?? 0) > 0;

    for (const s of this.survivors) {
      if (isKiller) {
        const revealed =
          !s.insideLockerId &&
          (s.trappedInId !== null || (bbqActive && bbqSet.has(s.id)) || (bitterActive && bitterSet.has(s.id)));
        s.setAuraVisible(revealed && s.isPlayableOnMap(), 0xff2820);
      } else {
        if (s.id === this.localActor.id || !s.isPlayableOnMap() || localBlindInLocker) {
          s.setAuraVisible(false);
          continue;
        }
        if (s.health === 'hooked' || s.health === 'dying' || s.trappedInId !== null) {
          s.setAuraVisible(true, 0xff3b28);
        } else {
          const bondTier = this.progression.getPerkTier('bond');
          const bondRange = bondTier === 3 ? 36 : bondTier === 2 ? 32 : 28;
          const d = Math.hypot(s.position.x - this.localActor.position.x, s.position.z - this.localActor.position.z);
          const isLocalHooked = localSurv?.health === 'hooked';
          const showAllyYellow = isLocalHooked || (hasBond && d <= bondRange) || kindredActive;
          s.setAuraVisible(showAllyYellow, 0xffd24c);
        }
      }
    }

    if (!isKiller && localSurv) {
      const kindredTier = this.progression.getPerkTier('kindred');
      const kindredRange = kindredTier === 3 ? 16 : kindredTier === 2 ? 14 : 12;
      const dKiller = Math.hypot(this.killer.position.x - localSurv.position.x, this.killer.position.z - localSurv.position.z);
      const keyReveal = keyActive && dKiller <= 24;
      const kindredReveal =
        kindredActive &&
        hookedSurvs.some(
          (hs) => Math.hypot(this.killer.position.x - hs.position.x, this.killer.position.z - hs.position.z) <= kindredRange,
        );
      this.killer.setAuraVisible(keyReveal || kindredReveal, 0xff2222);
    } else {
      this.killer.setAuraVisible(false);
    }
  }

  private updateCamera(dt: number): void {
    if (this.localActor.role === 'killer') {
      this.camFeel.updateKillerFPS(dt, this.animClock, this.camera, this.killer, this.killerViewModel);
      return;
    }

    let focusActor = this.localActor;
    if (!focusActor.isPlayableOnMap()) {
      const alive = this.survivors.filter((s) => s.isPlayableOnMap());
      if (alive.length > 0) focusActor = alive[this.spectateIndex % alive.length];
    }

    const localLocker = this.localActor.insideLockerId
      ? (this.lockerById.get(this.localActor.insideLockerId) ?? null)
      : null;
    this.camFeel.updateSurvivorTPS(
      dt,
      this.animClock,
      this.camera,
      this.collision,
      this.localActor,
      focusActor,
      localLocker,
    );
  }

  private getFocusSurvivor(): CharacterActor | null {
    if (this.localActor.role === 'killer') return null;
    if (this.localActor.isPlayableOnMap()) return this.localActor;
    const alive = this.survivors.filter((s) => s.isPlayableOnMap());
    if (alive.length > 0) return alive[this.spectateIndex % alive.length];
    return null;
  }

  private computeTerrorIntensity(focusSurv: CharacterActor | null): number {
    if (!focusSurv || !focusSurv.isPlayableOnMap()) return 0;
    if (this.killer.isCloaked) return 0;
    const radius = KILLER_BY_ID[this.killer.killerId].terrorRadius;
    const d = Math.hypot(focusSurv.position.x - this.killer.position.x, focusSurv.position.z - this.killer.position.z);
    if (d >= radius) return focusSurv.inChase ? 0.65 : 0;
    const prox = Math.max(0, 1 - d / radius);
    let intensity = Math.pow(prox, 1.32);
    if (focusSurv.inChase) {
      intensity = Math.max(intensity, 0.72);
    }
    return Math.min(1, intensity);
  }

  private getNearestGeneratorAudioInfo(pos: THREE.Vector3): {
    distance: number;
    progress: number;
    pos: { x: number; y: number; z: number } | null;
    regressing: boolean;
  } {
    let bestDist = 999;
    let bestGen: GeneratorEntity | null = null;
    for (const g of this.map.generators) {
      const d = Math.hypot(pos.x - g.position.x, pos.z - g.position.z);
      if (d < bestDist) {
        bestDist = d;
        bestGen = g;
      }
    }
    if (!bestGen) return { distance: 999, progress: 0, pos: null, regressing: false };
    return {
      distance: bestDist,
      progress: bestGen.state === 'completed' ? 1 : bestGen.progress,
      pos: { x: bestGen.position.x, y: 1.0, z: bestGen.position.z },
      regressing: Boolean(bestGen.regressing),
    };
  }

  private buildHudSnapshot(
    terrorIntensity: number,
    huntressLullabyDist: number,
    focusSurv: CharacterActor | null,
  ): TrialHudSnapshot {
    let spectatingName: string | null = null;
    if (this.localActor.role === 'survivor' && !this.localActor.isPlayableOnMap() && !this.trialFinished && focusSurv) {
      spectatingName = focusSurv.name;
    }

    const lullabyIntensity =
      this.killer.killerId === 'huntress' && huntressLullabyDist < 45
        ? Math.pow(Math.max(0, 1 - huntressLullabyDist / 45), 1.15)
        : 0;
    const survivorChestScreen = focusSurv ? this.camFeel.projectSurvivorChest(this.camera, focusSurv) : null;

    const snap = this.lastSnap;
    const gensCompleted = snap?.gensCompleted ?? 0;

    return {
      playerRole: this.startPayload.localRole,
      killerId: this.killer.killerId,
      killerPowerHud: this.buildKillerPowerHud(),
      spectatingName,
      gensRemaining: Math.max(0, GAME_CONFIG.GENERATORS_REQUIRED - gensCompleted),
      gensTotal: GAME_CONFIG.GENERATORS_REQUIRED,
      gatesPowered: Boolean(snap?.gatesPowered),
      egcActive: Boolean(snap?.egcActive),
      egcRemaining: snap?.egcRemaining ?? GAME_CONFIG.ENDGAME_COLLAPSE_SECONDS,
      egcSlowed: Boolean(snap?.egcSlowed),
      hatchState: snap?.activeHatchState ?? 'hidden',
      localAntiCampProgress: this.localActor.role === 'survivor' ? this.localActor.antiCampProgress : 0,
      canSelfUnhook:
        this.localActor.role === 'survivor' &&
        this.localActor.health === 'hooked' &&
        this.localActor.sacrificeTimer <= 0 &&
        this.localActor.antiCampProgress >= 1,
      localHookHud:
        this.localActor.role === 'survivor' && this.localActor.health === 'hooked'
          ? {
              stage: (Math.min(3, Math.max(1, this.localActor.hookStages)) as 1 | 2 | 3),
              remainingSec: Math.max(0, this.localActor.hookStageTimer),
              maxSec: GAME_CONFIG.HOOK_STAGE_DURATION_SECONDS,
              totalLifeFrac:
                this.localActor.sacrificeTimer > 0
                  ? 0
                  : this.localActor.hookStages === 1
                    ? 0.5 + 0.5 * Math.max(0, this.localActor.hookStageTimer / GAME_CONFIG.HOOK_STAGE_DURATION_SECONDS)
                    : 0.5 * Math.max(0, this.localActor.hookStageTimer / GAME_CONFIG.HOOK_STAGE_DURATION_SECONDS),
              attemptProgress: this.localActor.hookAttemptProgress,
              canAttemptEscape:
                this.localActor.hookStages === 1 &&
                this.localActor.sacrificeTimer <= 0 &&
                this.localActor.antiCampProgress < 1,
              canSelfUnhook: this.localActor.sacrificeTimer <= 0 && this.localActor.antiCampProgress >= 1,
              ascending: this.localActor.sacrificeTimer > 0,
            }
          : null,
      equippedItem: this.localActor.role === 'survivor' ? this.localActor.equippedItem : 'none',
      itemCharges: this.localActor.role === 'survivor' ? this.localActor.itemCharges : 0,
      itemMaxCharges: this.localActor.role === 'survivor' ? this.localActor.itemMaxCharges : 0,
      perksHud: this.buildPerksHudStatus(),
      exhaustedSec: Math.ceil(this.localActor.exhaustedTimer),
      mangledSec: Math.ceil(this.localActor.mangledTimer),
      enduranceActive: this.localActor.enduranceTimer > 0,
      killerBlindedAlpha:
        this.localActor.role === 'killer'
          ? this.killer.blindTimer > 0
            ? Math.min(0.95, 0.45 + (this.killer.blindTimer / 2.2) * 0.55)
            : this.killer.blindProgress * 0.45
          : 0,
      survivors: this.survivors.map((s) => ({
        id: s.id,
        name: s.name,
        isPlayer: s.id === this.localActor.id,
        health: s.health,
        hookStages: s.hookStages,
        hookProgress: Math.max(0, s.hookStageTimer / GAME_CONFIG.HOOK_STAGE_DURATION_SECONDS),
        bleedoutProgress: Math.max(0, s.bleedoutTimer / GAME_CONFIG.DYING_BLEEDOUT_SECONDS),
        activityLabel: s.activityLabel,
        inChase: s.inChase,
        carried: s.carriedByKiller,
      })),
      playerStance: this.localActor.stance,
      playerSpeed: this.localActor.speed,
      playerHealth: this.localActor.health,
      playerInChase: this.localActor.inChase,
      playerInLocker: Boolean(this.localActor.insideLockerId),
      playerLockerCrows: this.localActor.lockerCrowCount,
      bloodlustTier: this.killer.bloodlustTier,
      terrorIntensity,
      lullabyIntensity,
      heartbeat: this.audio.getHeartbeatState(),
      survivorChestScreen,
      zoneName: lookupZoneName(this.localActor.position.x, this.localActor.position.z, this.map.zones),
      x: this.localActor.position.x,
      z: this.localActor.position.z,
      promptTitle: snap?.localPromptTitle ?? null,
      promptSub: snap?.localPromptSub ?? null,
      activeAction: snap?.localActiveAction ?? null,
      skillCheck: { ...this.localSkillCheck },
      scoreFeed: this.scoreFeed.map((e) => ({ ...e })),
      totalBpThisTrial: snap?.localTotalBp ?? 0,
      tutorialHud: null,
      summary: this.summary,
      onlineInfo: {
        roomCode: this.startPayload.roomCode,
        pingMs: this.net.getPingMs(),
        jitterMs: this.net.getJitterMs(),
        quality: this.net.getConnectionQuality(),
        humanCount: snap?.humanCount ?? 1,
      },
    };
  }

  private buildKillerPowerHud(): KillerPowerHud {
    const k = this.killer;
    const def = KILLER_BY_ID[k.killerId as KillerId];
    let countText = '';
    let statusText = '';
    let chargePct = 0;
    let overdriveActive = false;
    let cooldownActive = false;
    let hasteActive = false;
    const hasCd = k.powerCooldownTimer > 0 && k.powerCooldownKind !== 'none';

    if (k.killerId === 'trapper') {
      const armedCount = Array.from(this.bearTraps.values()).filter(
        (t) => t.state === 'armed' || t.state === 'trapped',
      ).length;
      hasteActive = k.trapperHasteTimer > 0;
      cooldownActive = hasCd;
      countText = hasteActive
        ? `⚡ ${k.trapsCarried}/2`
        : hasCd
          ? `⏳ ${k.powerCooldownTimer.toFixed(1)}s`
          : `${k.trapsCarried} / 2`;
      statusText = hasCd
        ? getPowerCooldownLabelTh(k.powerCooldownKind, k.powerCooldownTimer)
        : hasteActive
          ? `⚡ Haste +7.5% (${k.trapperHasteTimer.toFixed(1)}s) • วางทำงานอยู่ ${armedCount} ชิ้น`
          : `วางทำงานอยู่ ${armedCount} ชิ้น • [คลิกขวา/F] วาง/ตั้งใหม่ (2.0s) • ระวังเหยียบเอง!`;
      chargePct =
        k.trapPlaceProgress > 0
          ? Math.round(k.trapPlaceProgress * 100)
          : hasteActive
            ? Math.round((k.trapperHasteTimer / TRAPPER_POWER_CONFIG.POST_SET_HASTE_DURATION) * 100)
            : Math.round((k.trapsCarried / 2) * 100);
    } else if (k.killerId === 'wraith') {
      hasteActive = k.uncloakBoostTimer > 0;
      cooldownActive = hasCd && k.powerCooldownKind === 'bell_cancel';
      countText = k.isCloaked
        ? 'CLOAKED'
        : k.uncloakBoostTimer > 0
          ? `⚡ ${k.uncloakBoostTimer.toFixed(1)}s`
          : hasCd
            ? `⏳ ${k.powerCooldownTimer.toFixed(1)}s`
            : 'VISIBLE';
      statusText = k.isCloaked
        ? 'ล่องหน 6.0 m/s • Terror 0m • Uncloak ใช้ 3.0 วิ (เดินช้า 1.6 m/s)'
        : k.uncloakBoostTimer > 0
          ? '⚡ Surprise Lunge Boost 6.9 m/s — ฟันโจมตีได้ทันที!'
          : hasCd
            ? getPowerCooldownLabelTh(k.powerCooldownKind, k.powerCooldownTimer)
            : 'กด [คลิกขวา/F] ค้าง 1.5 วิ เพื่อสั่นระฆังล่องหน';
      chargePct =
        k.cloakChannelTarget !== null
          ? Math.round(k.cloakChannelProgress * 100)
          : k.uncloakBoostTimer > 0
            ? Math.round((k.uncloakBoostTimer / WRAITH_POWER_CONFIG.UNCLOAK_BOOST_DURATION) * 100)
            : k.isCloaked
              ? 100
              : 0;
    } else if (k.killerId === 'huntress') {
      cooldownActive = hasCd;
      countText = hasCd ? `⏳ ${k.powerCooldownTimer.toFixed(1)}s` : `${k.hatchets} / ${k.hatchetMax}`;
      statusText = hasCd
        ? getPowerCooldownLabelTh(k.powerCooldownKind, k.powerCooldownTimer)
        : k.hatchets === 0
          ? 'ขวานหมด! ไปเติมที่ตู้ Locker (3.0 วิ) [E]'
          : k.hatchetWinding
            ? k.hatchetWindup >= HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC
              ? 'พร้อมขว้าง! ปล่อยเพื่อปา • คลิกซ้าย: ยกเลิก (คูลดาวน์ 1.0s)'
              : 'กำลังง้างขวาน (ต้องชาร์จ ≥1.25s ก่อนปล่อย)...'
            : 'กด [คลิกขวา/F] ค้าง ≥1.25s เพื่อปา • คูลดาวน์หลังปา 2.0s';
      chargePct = hasCd
        ? Math.round((1 - k.powerCooldownTimer / Math.max(0.1, k.powerCooldownDuration)) * 100)
        : k.hatchetWinding
          ? Math.round(k.hatchetWindup * 100)
          : Math.round((k.hatchets / k.hatchetMax) * 100);
    } else if (k.killerId === 'nurse') {
      overdriveActive = k.blinkChainTimer > 0;
      cooldownActive = k.blinkFatigueTimer > 0;
      countText =
        k.blinkFatigueTimer > 0
          ? `😮‍💨 ${k.blinkFatigueTimer.toFixed(1)}s`
          : k.blinkChainTimer > 0
            ? `⚡ ${k.blinkChainTimer.toFixed(1)}s`
            : `${k.blinkCharges} / ${k.blinkMaxCharges}`;
      statusText =
        k.blinkFatigueTimer > 0
          ? 'อาการเหนื่อยหอบ (Fatigue • 0.96 m/s) — ห้ามฟัน/วาร์ป/โต้ตอบ'
          : k.blinkCharging
            ? 'กำลังชาร์จวาร์ป (2.89 m/s) — ปล่อยปุ่มเพื่อวาร์ป!'
            : k.blinkChainTimer > 0
              ? k.blinkCharges > 0
                ? '⚡ Chain Blink (1.5s)! คลิกขวา: วาร์ปครั้งที่ 2 • คลิกซ้าย: ฟัน!'
                : '🗡️ คลิกซ้ายฟันพิเศษก่อนติด Fatigue!'
              : k.blinkCharges > 0
                ? 'เดินช้า (3.85 m/s) • กด [คลิกขวา/F] ค้างเพื่อชาร์จวาร์ป (Blink)'
                : 'กำลังฟื้นฟูชาร์จ Blink (3.0 วิ/ชาร์จ)...';
      chargePct = k.blinkCharging
        ? Math.round(k.blinkCharge * 100)
        : k.blinkFatigueTimer > 0
          ? Math.round((1 - Math.min(1, k.blinkFatigueTimer / Math.max(0.5, k.blinkFatigueDuration))) * 100)
          : Math.round((k.blinkCharges / k.blinkMaxCharges) * 100);
    } else {
      overdriveActive = k.overdriveTimer > 0;
      cooldownActive = hasCd || k.chainsawBumpTimer > 0;
      countText =
        k.chainsawBumpTimer > 0
          ? `💥 ${k.chainsawBumpTimer.toFixed(1)}s`
          : hasCd
            ? `⏳ ${k.powerCooldownTimer.toFixed(1)}s`
            : overdriveActive
              ? `🔥 ${Math.ceil(k.overdriveTimer)}s`
              : `${Math.round(k.overdriveCharge * 100)}% OD`;
      statusText =
        k.chainsawBumpTimer > 0
          ? `💥 ชนสิ่งกีดขวาง (Tantrum • ${k.chainsawBumpTimer.toFixed(1)}s)`
          : hasCd
            ? getPowerCooldownLabelTh(k.powerCooldownKind, k.powerCooldownTimer)
            : k.chainsawSprinting
              ? overdriveActive
                ? '🔥 OVERDRIVE SPRINT (12.2 m/s) — ฟันทีเดียวล้ม!'
                : 'CHAINSAW SPRINT (10.1 m/s) — ฟันทีเดียวล้ม!'
              : overdriveActive
                ? '🔥 Overdrive พร้อม! เร่ง 2.0s / คูลดาวน์ -10% • [คลิกขวา/F]'
                : 'กด [คลิกขวา/F] ค้าง 2.5s เพื่อพุ่งเลื่อยยนต์ (Curve 0.75s แรก)';
      chargePct =
        k.chainsawBumpTimer > 0
          ? Math.round((1 - Math.min(1, k.chainsawBumpTimer / Math.max(0.5, k.chainsawBumpDuration))) * 100)
          : hasCd
            ? Math.round((1 - Math.min(1, k.powerCooldownTimer / Math.max(0.1, k.powerCooldownDuration))) * 100)
            : k.chainsawSprinting
              ? 100
              : k.chainsawCharge > 0
                ? Math.round(k.chainsawCharge * 100)
                : Math.round(k.overdriveCharge * 100);
    }

    return {
      killerId: k.killerId,
      killerNameEn: def.nameEn,
      killerNameTh: def.nameTh,
      icon: def.icon,
      powerNameTh: def.powerNameTh,
      countText,
      statusText,
      chargePct,
      overdriveActive,
      cooldownActive,
      hasteActive,
      hintTh: def.controlHintTh,
    };
  }

  private buildPerksHudStatus(): PerkHudStatus[] {
    const actor = this.localActor;
    const snap = this.lastSnap;
    return actor.perks.map((id) => {
      const def = ALL_PERKS_MAP[id];
      let active = false;
      let cooldownSec = 0;
      let ready = true;

      if (id === 'sprint_burst' || id === 'lithe' || id === 'dead_hard') {
        cooldownSec = Math.ceil(actor.exhaustedTimer);
        active = id === 'dead_hard' ? actor.enduranceTimer > 0 : actor.sprintBoostTimer > 0;
        ready =
          cooldownSec === 0 && (id !== 'dead_hard' || (actor.health === 'injured' && actor.stance === 'sprint'));
      } else if (id === 'kindred') {
        active = this.survivors.some((s) => s.health === 'hooked');
      } else if (id === 'windows_of_opportunity' || id === 'bond' || id === 'sloppy_butcher' || id === 'jolt') {
        active = true;
      } else if (id === 'corrupt_intervention') {
        const rem = snap?.corruptRemaining ?? 0;
        active = rem > 0;
        cooldownSec = Math.ceil(rem);
        ready = active;
      } else if (id === 'barbecue_and_chilli') {
        const rem = snap?.bbqAuraTimer ?? 0;
        active = rem > 0;
        cooldownSec = Math.ceil(rem);
      } else if (id === 'bitter_murmur') {
        const rem = snap?.bitterMurmurTimer ?? 0;
        active = rem > 0;
        cooldownSec = Math.ceil(rem);
      }

      return {
        id,
        icon: def.icon,
        nameEn: def.nameEn,
        nameTh: def.nameTh,
        tier: this.progression.getPerkTier(id),
        active,
        cooldownSec,
        ready,
      };
    });
  }

  private lerpAngle(current: number, target: number, factor: number): number {
    let diff = target - current;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    return current + diff * factor;
  }

  dispose(): void {
    this.unsubscribeNet();
    this.camera.remove(this.killerViewModel.root);
    disposeObject3D(this.killerViewModel.root);
    if (this.blinkReticle) {
      this.scene.remove(this.blinkReticle.group);
      disposeObject3D(this.blinkReticle.group);
      this.blinkReticle = null;
    }
    for (const trap of this.bearTraps.values()) {
      this.scene.remove(trap.mesh);
      disposeObject3D(trap.mesh);
    }
    this.bearTraps.clear();
    for (const h of this.hatchets.values()) {
      this.scene.remove(h.mesh);
      disposeObject3D(h.mesh);
    }
    this.hatchets.clear();
    for (const s of this.survivors) {
      s.dispose(this.scene);
    }
    this.survivors = [];
    this.killer?.dispose(this.scene);
    this.vfx.dispose();
    this.audio.silenceContinuousLoops();
  }
}
