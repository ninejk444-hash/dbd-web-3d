import * as THREE from 'three';
import { type BotIntent, type BotWorldContext, KillerBotAI, SurvivorBotAI } from '../ai/BotControllers';
import { NavigationGrid } from '../ai/NavigationGrid';
import type { HeartbeatVisualState, SpatialAudio } from '../audio/SpatialAudio';
import { GAME_CONFIG, type GameRole, type KillerId, type MovementStance, type TrialSettings } from '../core/GameConfig';
import type { ParticleDensity } from '../core/SettingsManager';
import type {
  BearTrapEntity,
  ExitGateEntity,
  GeneratorEntity,
  HatchetProjectile,
  HatchSpotEntity,
  HookEntity,
  PalletEntity,
  PlayerCommand,
  SkillCheckSnapshot,
  SurvivorHudCard,
  TrialSummary,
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
import { ITEM_BY_ID, pickRandomChestItem, type SurvivorItemId } from '../items/ItemsData';
import {
  getPowerCooldownLabelTh,
  getPowerCooldownMoveSpeed,
  HILLBILLY_POWER_CONFIG,
  HUNTRESS_POWER_CONFIG,
  powerCooldownBlocksAttack,
  powerCooldownBlocksPower,
  TRAPPER_POWER_CONFIG,
  WRAITH_POWER_CONFIG,
} from '../killers/KillerPowerConfig';
import { KILLER_BY_ID } from '../killers/KillersData';
import { ALL_PERKS_MAP, type AnyPerkId, type KillerPerkId, type SurvivorPerkId } from '../perks/PerksData';
import {
  type AnyScoreCategory,
  CATEGORY_BP_CAP,
  type PerkTier,
  type ProgressionManager,
  SCORE_CATEGORY_META,
  type ScoreFeedEvent,
} from '../progression/ProgressionManager';
import {
  TUTORIAL_DRILL_BY_ID,
  type TutorialHudSnapshot,
  type TutorialStepState,
} from '../progression/TutorialDrills';
import type { CollisionWorld } from '../world/CollisionWorld';
import type { BuiltMap } from '../world/MapBuilder';
import { CameraFeelController } from './CameraFeelController';
import { CharacterActor } from './CharacterActor';
import {
  computeLockerCrowCount,
  getLockerFrontPosition,
  getLockerInsidePosition,
  isInFrontOfLocker,
  triggerLockerDoorAnim,
  updateLockerVisuals,
} from './LockerSystem';
import {
  computeBlinkChargeDistance,
  computeNurseFatigueDuration,
  computeValidatedBlinkLanding,
  NURSE_BLINK_CONFIG,
} from './NurseBlinkSystem';
import { SkillCheckSystem } from './SkillCheckSystem';
import { VisualEffects } from './VisualEffects';

export interface ActiveActionHud {
  label: string;
  progress: number; // 0..1
}

export interface PerkHudStatus {
  id: AnyPerkId;
  icon: string;
  nameEn: string;
  nameTh: string;
  tier: PerkTier;
  active: boolean;
  cooldownSec: number;
  ready: boolean;
}

export interface KillerPowerHud {
  killerId: KillerId;
  killerNameEn: string;
  killerNameTh: string;
  icon: string;
  powerNameTh: string;
  countText: string;
  statusText: string;
  chargePct: number;
  overdriveActive: boolean;
  cooldownActive?: boolean;
  hasteActive?: boolean;
  hintTh: string;
}

export interface TrialHudSnapshot {
  playerRole: GameRole;
  killerId: KillerId;
  killerPowerHud: KillerPowerHud;
  spectatingName: string | null;
  gensRemaining: number;
  gensTotal: number;
  gatesPowered: boolean;
  egcActive: boolean;
  egcRemaining: number;
  egcSlowed: boolean;
  hatchState: 'hidden' | 'open' | 'closed';
  localAntiCampProgress: number;
  canSelfUnhook: boolean;
  localHookHud: {
    stage: 1 | 2 | 3;
    remainingSec: number;
    maxSec: number;
    totalLifeFrac: number;
    attemptProgress: number;
    canAttemptEscape: boolean;
    canSelfUnhook: boolean;
    ascending: boolean;
  } | null;
  equippedItem: SurvivorItemId;
  itemCharges: number;
  itemMaxCharges: number;
  perksHud: PerkHudStatus[];
  exhaustedSec: number;
  mangledSec: number;
  enduranceActive: boolean;
  killerBlindedAlpha: number;
  survivors: SurvivorHudCard[];
  playerStance: MovementStance;
  playerSpeed: number;
  playerHealth: string;
  playerInChase: boolean;
  playerInLocker: boolean;
  playerLockerCrows: number;
  bloodlustTier: number;
  terrorIntensity: number;
  lullabyIntensity: number;
  heartbeat: HeartbeatVisualState;
  survivorChestScreen: { x: number; y: number; visible: boolean } | null;
  zoneName: string;
  x: number;
  z: number;
  promptTitle: string | null;
  promptSub: string | null;
  activeAction: ActiveActionHud | null;
  skillCheck: SkillCheckSnapshot;
  scoreFeed: ScoreFeedEvent[];
  totalBpThisTrial: number;
  tutorialHud: TutorialHudSnapshot | null;
  summary: TrialSummary | null;
  onlineInfo?: {
    roomCode: string;
    pingMs: number;
    jitterMs?: number;
    quality?: 'good' | 'fair' | 'poor';
    humanCount: number;
  };
}

const SURVIVOR_ROSTER = [
  { name: 'Ethan', color: 0x3b5370 },
  { name: 'Sora', color: 0x7c3238 },
  { name: 'Nadia', color: 0x395c44 },
  { name: 'Lucas', color: 0x6f5830 },
];

export class TrialManager {
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private collision: CollisionWorld;
  private map: BuiltMap;
  private audio: SpatialAudio;
  private assetManager: CharacterAssetManager;
  private progression: ProgressionManager;
  private nav: NavigationGrid;
  private vfx: VisualEffects;
  private skillCheck: SkillCheckSystem;

  private settings: TrialSettings;
  private survivors: CharacterActor[] = [];
  private killer!: CharacterActor;
  private localActor!: CharacterActor;
  private spectateIndex = 0;

  private survivorBots = new Map<string, SurvivorBotAI>();
  private killerBot = new KillerBotAI();
  private killerViewModel: KillerViewModelBundle;

  // Phase 6: Killer Power World Entities
  private bearTraps: BearTrapEntity[] = [];
  private hatchets: HatchetProjectile[] = [];
  private hatchetWindupChimed = false;
  private nextHatchetId = 1;
  private nurseChargeSfxTimer = 0;
  private blinkReticle: { group: THREE.Group; ringMat: THREE.MeshBasicMaterial; coreMat: THREE.MeshBasicMaterial } | null = null;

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
  private trialElapsed = 0;
  private trialFinished = false;
  private summary: TrialSummary | null = null;
  private auraDebugOverride = false;

  // Phase 5: Perk timers & reveal trackers
  private corruptRemaining = 0;
  private bbqAuraTimer = 0;
  private bbqRevealIds = new Set<string>();
  private bitterMurmurTimer = 0;
  private bitterRevealIds = new Set<string>();

  // Phase 7: Real-Time Bloodpoints (4 Categories/Side) & Interactive Tutorial Drills
  private scoreTotals: Partial<Record<AnyScoreCategory, number>> = {};
  private scoreFeed: ScoreFeedEvent[] = [];
  private nextScoreEventId = 1;
  private bpChaseTimer = 0;
  private bpRepairProgressBucket = 0;
  private tutorialSteps: TutorialStepState[] = [];
  private tutorialCompleted = false;

  // Local player UI feedback state
  private localActiveAction: ActiveActionHud | null = null;
  private localPromptTitle: string | null = null;
  private localPromptSub: string | null = null;
  private localRepairingGenId: string | null = null;
  private prevLocalRepairingGenId: string | null = null;
  private localHealingTargetId: string | null = null;
  private prevLocalHealingTargetId: string | null = null;
  private localBroughtItem: SurvivorItemId = 'none';
  private localItemDepleted = false;
  private camFeel = new CameraFeelController();
  private animClock = 0;
  private lastLocalSprintHeld = false;
  private onToast: (msg: string, duration?: number) => void;

  // Temp audio vectors & Phase 8 VFX timers
  private camForward = new THREE.Vector3();
  private camUp = new THREE.Vector3(0, 1, 0);
  private genSparkEmitTimer = 0;
  private cloakSmokeTimer = 0;
  private trapBlockToastTimer = 0;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    collision: CollisionWorld,
    map: BuiltMap,
    audio: SpatialAudio,
    assetManager: CharacterAssetManager,
    progression: ProgressionManager,
    settings: TrialSettings,
    customSurvivorTemplate: LoadedCharacterAsset | null,
    customKillerTemplate: LoadedCharacterAsset | null,
    onToast: (msg: string, duration?: number) => void,
  ) {
    this.scene = scene;
    this.camera = camera;
    this.collision = collision;
    this.map = map;
    this.audio = audio;
    this.assetManager = assetManager;
    this.progression = progression;
    this.settings = settings;
    this.onToast = onToast;

    this.vfx = new VisualEffects(scene);
    this.vfx.setViewerIsKiller(settings.playerRole === 'killer');
    this.resetWorldInteractables();
    this.nav = new NavigationGrid(collision);

    this.killerViewModel = createKillerViewModelById(settings.killerId);
    this.killerViewModel.root.visible = settings.playerRole === 'killer';
    this.camera.add(this.killerViewModel.root);

    if (settings.killerId === 'nurse' && settings.playerRole === 'killer') {
      this.blinkReticle = createBlinkTargetReticle();
      this.scene.add(this.blinkReticle.group);
    }

    this.skillCheck = new SkillCheckSystem({
      onWarning: () => this.audio.playSkillCheckWarning(),
      onResult: (kind, outcome) => this.handleLocalSkillCheckOutcome(kind, outcome),
    });

    this.spawnAllActors(customSurvivorTemplate, customKillerTemplate);
    this.initTutorialDrillIfNeeded();
  }

  private getPerkTier(id: AnyPerkId): PerkTier {
    return this.progression.getPerkTier(id);
  }

  private getExhaustedDuration(id: AnyPerkId): number {
    const t = this.getPerkTier(id);
    return t === 3 ? 40 : t === 2 ? 45 : 50;
  }

  private awardBP(category: AnyScoreCategory, amount: number, labelTh: string): void {
    if (this.trialFinished) return;
    if (SCORE_CATEGORY_META[category].role !== this.settings.playerRole) return;
    const current = this.scoreTotals[category] ?? 0;
    const granted = Math.min(CATEGORY_BP_CAP - current, Math.round(amount));
    if (granted <= 0) return;
    this.scoreTotals[category] = current + granted;
    this.scoreFeed.unshift({
      id: this.nextScoreEventId++,
      category,
      labelTh,
      amount: granted,
      age: 0,
    });
    if (this.scoreFeed.length > 5) {
      this.scoreFeed.pop();
    }
  }

  private initTutorialDrillIfNeeded(): void {
    const drillId = this.settings.tutorialDrillId;
    if (!drillId) return;
    const def = TUTORIAL_DRILL_BY_ID[drillId];
    this.tutorialSteps = def.steps.map((s) => ({
      id: s.id,
      labelTh: s.labelTh,
      current: 0,
      target: s.target,
      done: false,
    }));

    if (drillId === 'beginner') {
      // Place an injured ally nearby so beginner can practice Healing right away!
      const ally = this.survivors.find((s) => s.isBot);
      if (ally) {
        ally.health = 'injured';
        const near = this.nav.snapToWalkable(this.localActor.position.x + 3.2, this.localActor.position.z - 2.4, true);
        ally.position.set(near.x, 0, near.z);
      }
    } else if (drillId === 'intermediate') {
      // Bring Killer closer to Foundry loops & ensure Survivor has an item to practice with!
      const kPos = this.nav.snapToWalkable(this.localActor.position.x + 11, this.localActor.position.z - 9, true);
      this.killer.position.set(kPos.x, 0, kPos.z);
      if (this.localActor.equippedItem === 'none') {
        this.localActor.equipItem('flashlight');
      }
    } else if (drillId === 'advanced') {
      // Clear Corrupt Intervention so pre-completed & 60%-progressed training gens are never locked!
      if (this.corruptRemaining > 0) {
        this.unblockCorruptGenerators();
      }
      // Pre-complete 4 Generators so Killer practices late-game pressure & Endgame!
      let done = 0;
      for (const gen of this.map.generators) {
        if (done < 4) {
          gen.state = 'completed';
          gen.progress = 1;
          gen.corruptTimer = 0;
          if (gen.corruptCage) gen.corruptCage.visible = false;
          gen.lampLight.color.setHex(0xfff0cc);
          gen.lampLight.intensity = 4.5;
          if (gen.spotlightCone) {
            const cm = gen.spotlightCone.material as THREE.MeshBasicMaterial;
            cm.color.setHex(0xfff0cc);
            cm.opacity = 0.25;
          }
          for (const b of gen.bulbMeshes) {
            const mat = b.material as THREE.MeshStandardMaterial;
            mat.emissive.setHex(0xffdf9e);
            mat.emissiveIntensity = 2.6;
          }
          done++;
        } else if (done === 4) {
          gen.state = 'incomplete';
          gen.corruptTimer = 0;
          if (gen.corruptCage) gen.corruptCage.visible = false;
          gen.progress = 0.6;
          done++;
        }
      }
      this.gensCompleted = 4;
    }
  }

  private recordTutorialProgress(stepId: string, delta: number): void {
    if (!this.settings.tutorialDrillId || this.tutorialCompleted || this.trialFinished) return;
    const step = this.tutorialSteps.find((s) => s.id === stepId);
    if (!step || step.done) return;
    step.current = Math.min(step.target, step.current + delta);
    if (step.current >= step.target) {
      step.done = true;
      this.audio.playSelfUnhookSuccess();
      this.onToast(`✅ ผ่านภารกิจฝึกสอน: ${step.labelTh}`, 2.6);
      if (this.tutorialSteps.every((s) => s.done)) {
        this.completeTutorialDrill();
      }
    }
  }

  private completeTutorialDrill(): void {
    const drillId = this.settings.tutorialDrillId;
    if (!drillId || this.tutorialCompleted) return;
    this.tutorialCompleted = true;
    this.trialFinished = true;
    const def = TUTORIAL_DRILL_BY_ID[drillId];
    const grant = this.progression.grantTutorialReward(drillId, def.bpReward);
    this.audio.playGeneratorComplete();

    const escapedCount = this.survivors.filter((s) => s.health === 'escaped').length;
    const sacrificedCount = this.survivors.filter((s) => s.health === 'sacrificed').length;
    this.summary = {
      finished: true,
      playerRole: this.settings.playerRole,
      killerId: this.killer.killerId,
      outcomeTitleTh: `🎓 ผ่านด่านฝึกสอน! (${def.levelLabelTh})`,
      outcomeSubtitleTh: `${def.titleTh} • รับรางวัล +${grant.bpGranted.toLocaleString()} AP${grant.firstClear ? ' (+100 Shards ครั้งแรก!)' : ''}`,
      isVictory: true,
      escapedCount,
      sacrificedCount,
      hatchEscaped: this.hatchEscaped,
      egcTriggered: this.egcActive,
      egcKills: this.egcKills,
      gensCompleted: this.gensCompleted,
      totalHooks: this.totalHooks,
      palletStuns: this.palletStuns,
      durationSeconds: Math.round(this.trialElapsed),
      survivors: this.survivors.map((s) => ({
        name: s.name,
        isPlayer: !s.isBot,
        health: s.health,
        hookStages: s.hookStages,
      })),
      tutorialCompleted: {
        titleTh: def.titleTh,
        bpGranted: grant.bpGranted,
        firstClear: grant.firstClear,
      },
    };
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
      if (p.colliderId) {
        this.collision.setBoxEnabled(p.colliderId, false);
      }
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
      if (gate.doorColliderId) {
        this.collision.setBoxEnabled(gate.doorColliderId, true);
      }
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

    // Reset all Hatch spawn spots to hidden until only 1 Survivor remains!
    this.activeHatch = null;
    this.hatchEscaped = false;
    this.egcActive = false;
    this.egcRemaining = GAME_CONFIG.ENDGAME_COLLAPSE_SECONDS;
    this.egcSlowed = false;
    this.egcKills = 0;
    this.vfx.setEndgameCollapseIntensity(0);
    for (const h of this.map.hatchSpots) {
      h.state = 'hidden';
      h.mesh.visible = false;
      if (h.lidMesh) h.lidMesh.rotation.x = 0;
      if (h.hatchLight) h.hatchLight.intensity = 0;
      if (h.mistColumn) h.mistColumn.visible = false;
    }
  }

  private spawnAllActors(
    customSurvivorTemplate: LoadedCharacterAsset | null,
    customKillerTemplate: LoadedCharacterAsset | null,
  ): void {
    const playerIsSurvivor = this.settings.playerRole === 'survivor';

    for (let i = 0; i < 4; i++) {
      const def = SURVIVOR_ROSTER[i];
      const isBot = !(playerIsSurvivor && i === 0);
      const label = isBot ? `${def.name} (บอท)` : `${def.name} (คุณ)`;
      const rawSpawn = this.map.survivorSpawns[i % this.map.survivorSpawns.length];
      const spawn = this.nav.snapToWalkable(rawSpawn.x, rawSpawn.z, true);
      const customClone = customSurvivorTemplate
        ? this.assetManager.cloneAssetInstance(customSurvivorTemplate)
        : null;

      const jacketColor = isBot ? def.color : this.progression.getEquippedOutfitColor();
      const actor = new CharacterActor(
        this.scene,
        `surv_${i + 1}`,
        label,
        'survivor',
        isBot,
        spawn,
        jacketColor,
        customClone,
      );
      this.survivors.push(actor);

      if (isBot) {
        this.survivorBots.set(actor.id, new SurvivorBotAI());
        // Give bots realistic varied loadout items & perks
        const botItems: SurvivorItemId[] = ['medkit', 'toolbox', 'none', 'medkit'];
        actor.equipItem(botItems[i % botItems.length]);
        const botPerks: SurvivorPerkId[] =
          this.settings.difficulty === 'hard'
            ? ['sprint_burst', 'kindred', 'lithe', 'bond']
            : this.settings.difficulty === 'normal'
              ? ['kindred', 'lithe']
              : ['bond'];
        actor.setPerks(botPerks);
      } else {
        this.localActor = actor;
        const desiredItem = this.settings.loadout.survivorItem;
        const hasStock = desiredItem === 'none' || Boolean(this.settings.tutorialDrillId) || this.progression.getItemStock(desiredItem) > 0;
        const equipped = hasStock ? desiredItem : 'none';
        this.localBroughtItem = this.settings.tutorialDrillId ? 'none' : equipped;
        actor.equipItem(equipped);
        actor.setPerks(this.settings.loadout.survivorPerks);
      }
    }

    const killerIsBot = playerIsSurvivor;
    const killerCustom = customKillerTemplate
      ? this.assetManager.cloneAssetInstance(customKillerTemplate)
      : null;
    const killerDef = KILLER_BY_ID[this.settings.killerId];

    this.killer = new CharacterActor(
      this.scene,
      'killer_1',
      killerIsBot ? `${killerDef.nameEn} (บอท)` : `${killerDef.nameEn} (คุณ)`,
      'killer',
      killerIsBot,
      this.nav.snapToWalkable(this.map.killerSpawn.x, this.map.killerSpawn.z, true),
      0x2a231e,
      killerCustom,
      this.settings.killerId,
    );

    if (this.settings.killerId === 'trapper') {
      this.spawnTrapperBearTraps();
    } else if (this.settings.killerId === 'huntress') {
      this.killer.hatchets = 5;
      this.killer.hatchetMax = 5;
    }

    if (!killerIsBot) {
      this.localActor = this.killer;
      this.killer.pitch = -0.04;
      this.killer.setPerks(this.settings.loadout.killerPerks);
    } else {
      const botKillerPerks: KillerPerkId[] =
        this.settings.difficulty === 'hard'
          ? ['corrupt_intervention', 'barbecue_and_chilli', 'sloppy_butcher', 'jolt']
          : this.settings.difficulty === 'normal'
            ? ['sloppy_butcher', 'bitter_murmur']
            : ['bitter_murmur'];
      this.killer.setPerks(botKillerPerks);
    }

    // Apply Killer Perk: Corrupt Intervention (Tier I: 60s / II: 70s / III: 80s!)
    if (this.killer.hasPerk('corrupt_intervention')) {
      const corruptSec = this.getPerkTier('corrupt_intervention') === 3 ? 80 : this.getPerkTier('corrupt_intervention') === 2 ? 70 : 60;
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
        if (g.corruptCage) g.corruptCage.visible = true;
      }
      this.corruptRemaining = corruptSec;
      this.onToast(`🕸️ Eclipse Seal ทำงาน! The Eclipse ล็อก 3 Generator ที่อยู่ไกลที่สุดนาน ${corruptSec} วินาที`, 3.8);
    }
  }

  private spawnTrapperBearTraps(): void {
    this.killer.trapsCarried = 2;
    const mapTrapSpots: Array<[number, number]> = this.map.trapperMapTrapSpots;
    for (let i = 0; i < 6; i++) {
      const built = createBearTrapModel();
      const carried = i < 2;
      const pos = carried
        ? new THREE.Vector3(0, -10, 0)
        : this.nav.snapToWalkable(mapTrapSpots[i - 2][0], mapTrapSpots[i - 2][1], true);
      built.group.position.copy(pos);
      built.group.visible = !carried;
      this.scene.add(built.group);

      this.bearTraps.push({
        id: `trap_${i + 1}`,
        position: pos.clone(),
        state: carried ? 'carried' : 'disarmed',
        trappedSurvivorId: null,
        disarmProgress: 0,
        escapeProgress: 0,
        mesh: built.group,
        leftJaw: built.leftJaw,
        rightJaw: built.rightJaw,
        auraMesh: built.auraMesh,
      });
    }
  }

  setAuraDebug(enabled: boolean): void {
    this.auraDebugOverride = enabled;
  }

  setParticleDensity(density: ParticleDensity): void {
    this.vfx.setParticleDensity(density);
  }

  handleSpacePress(): void {
    if (this.trialFinished) return;

    // 0. Anti-Face-Camp Guaranteed Self-Unhook!
    if (
      this.localActor.role === 'survivor' &&
      this.localActor.health === 'hooked' &&
      this.localActor.sacrificeTimer <= 0 &&
      this.localActor.antiCampProgress >= 1
    ) {
      this.performSelfUnhook(this.localActor, false);
      return;
    }

    // 1. If Skill Check is active, Space ALWAYS triggers Skill Check!
    if (this.skillCheck.triggerSpace()) {
      return;
    }

    // 2. Survivor Hatch Jump (works even while Dying/crawling!) or Vault / Pallet Drop / Locker
    if (this.localActor.role === 'survivor' && this.localActor.isPlayableOnMap()) {
      if (this.trySurvivorHatchEscape(this.localActor)) return;
      this.trySurvivorSecondaryAction(this.localActor, this.lastLocalSprintHeld);
    } else if (this.localActor.role === 'killer') {
      this.tryKillerContextAction(this.localActor);
    }
  }

  handleKeyEPress(): void {
    if (this.trialFinished) return;
    if (
      this.localActor.role === 'survivor' &&
      this.localActor.health === 'hooked' &&
      this.localActor.sacrificeTimer <= 0 &&
      this.localActor.antiCampProgress >= 1
    ) {
      this.performSelfUnhook(this.localActor, false);
      return;
    }
    if (this.localActor.role === 'survivor' && this.localActor.isPlayableOnMap()) {
      this.trySurvivorHatchEscape(this.localActor);
      return;
    }
    if (this.localActor.role === 'killer') {
      this.tryKillerContextAction(this.localActor);
    }
  }

  /**
   * Active Perk Key [Q / R]: Dead Hard (Endurance burst while Injured & sprinting!)
   */
  handleAbilityPress(): void {
    if (this.trialFinished) return;
    const actor = this.localActor;
    if (actor.role !== 'survivor' || !actor.isPlayableOnMap()) return;
    if (!actor.hasPerk('dead_hard')) return;
    if (actor.health !== 'injured' || actor.stance !== 'sprint' || actor.exhaustedTimer > 0 || actor.isBusy()) {
      if (actor.exhaustedTimer > 0) {
        this.onToast(`⏳ Last Stand ยังติดสถานะ Exhausted (${Math.ceil(actor.exhaustedTimer)} วิ)`, 1.6);
      } else if (actor.health !== 'injured') {
        this.onToast('🛡️ Last Stand ใช้ได้เฉพาะขณะบาดเจ็บ (Injured) และกำลังวิ่งเท่านั้น', 1.8);
      }
      return;
    }

    actor.enduranceTimer = 0.55;
    actor.exhaustedTimer = this.getExhaustedDuration('dead_hard');
    this.audio.playDeadHardShield();
    this.recordTutorialProgress('use_item_or_perk', 1);
    this.onToast('🛡️ LAST STAND! สถานะ Endurance 0.55 วิ — รับการฟันแทนการล้ม!', 1.8);
  }

  handleRoleCycleSpectate(): void {
    if (this.localActor.role === 'survivor' && !this.localActor.isPlayableOnMap()) {
      this.spectateIndex = (this.spectateIndex + 1) % this.survivors.length;
    }
  }

  private handleLocalSkillCheckOutcome(
    kind: 'generator' | 'heal' | 'struggle',
    outcome: 'great' | 'good' | 'miss',
  ): void {
    this.audio.playSkillCheckResult(outcome);

    const genId = this.localRepairingGenId ?? this.prevLocalRepairingGenId;
    const healId = this.localHealingTargetId ?? this.prevLocalHealingTargetId;

    if (kind === 'generator' && genId) {
      const gen = this.map.generators.find((g) => g.id === genId);
      if (!gen || gen.state !== 'incomplete') return;
      if (outcome === 'great') {
        gen.progress = Math.min(1, gen.progress + 0.05);
        this.awardBP('objectives', 300, 'Great Skill Check');
        this.recordTutorialProgress('skill_check', 1);
        this.onToast('⚡ Great Skill Check! (+5% ความคืบหน้า)', 1.5);
      } else if (outcome === 'good') {
        this.awardBP('objectives', 50, 'Good Skill Check');
        this.recordTutorialProgress('skill_check', 1);
      } else if (outcome === 'miss') {
        gen.progress = Math.max(0, gen.progress - 0.08);
        this.vfx.spawnGeneratorSparks(gen.position.x, 1.32, gen.position.z, 22, true);
        this.emitLoudNoise(gen.position.x, 1.5, gen.position.z, 'พลาด Skill Check!');
        this.onToast('💥 พลาด Skill Check! Generator ระเบิดและแจ้งเตือนตำแหน่งให้ Killer', 2.4);
      }
    } else if (kind === 'heal' && healId) {
      const ally = this.survivors.find((s) => s.id === healId);
      if (!ally) return;
      if (ally.health === 'dying') {
        if (outcome === 'great') {
          ally.recoverProgress = Math.min(1, ally.recoverProgress + 0.08);
          this.awardBP('altruism', 250, 'Great Heal Skill Check');
          this.recordTutorialProgress('skill_check', 1);
        } else if (outcome === 'good') {
          this.awardBP('altruism', 50, 'Good Heal Skill Check');
          this.recordTutorialProgress('skill_check', 1);
        } else if (outcome === 'miss') {
          ally.recoverProgress = Math.max(0, ally.recoverProgress - 0.1);
          this.emitLoudNoise(ally.position.x, 1.2, ally.position.z, 'พลาด Skill Check รักษา!');
        }
      } else {
        if (outcome === 'great') {
          ally.healProgress = Math.min(1, ally.healProgress + 0.06);
          this.awardBP('altruism', 250, 'Great Heal Skill Check');
          this.recordTutorialProgress('skill_check', 1);
        } else if (outcome === 'good') {
          this.awardBP('altruism', 50, 'Good Heal Skill Check');
          this.recordTutorialProgress('skill_check', 1);
        } else if (outcome === 'miss') {
          ally.healProgress = Math.max(0, ally.healProgress - 0.1);
          this.emitLoudNoise(ally.position.x, 1.2, ally.position.z, 'พลาด Skill Check รักษา!');
        }
      }
    } else if (kind === 'struggle' && this.localActor.health === 'hooked' && this.localActor.sacrificeTimer <= 0) {
      if (outcome === 'good' || outcome === 'great') {
        this.localActor.entityPushbackImpulse = 1.0;
        this.awardBP('survival', outcome === 'great' ? 150 : 100, 'Struggle ดันกรงเล็บ The Eclipse');
      } else if (outcome === 'miss') {
        this.localActor.entityStabImpulse = 1.0;
        this.localActor.triggerHitFlinch();
        this.localActor.hookStageTimer = Math.max(0, this.localActor.hookStageTimer - 8);
        const pos = { x: this.localActor.position.x, y: 2.2, z: this.localActor.position.z };
        this.audio.playEntityClawStab(pos);
        this.audio.playSurvivorScream(0.85, pos, false);
        this.vfx.spawnBloodSpray(pos.x, 2.1, pos.z, 12);
        this.onToast('🕷️ พลาด Struggle! กรงเล็บแห่ง The Eclipse แทงลงมา (-8 วินาที)', 1.9);
      }
    }
  }

  private emitLoudNoise(x: number, y: number, z: number, reason: string, notifyAll = false): void {
    const visible = notifyAll || this.settings.playerRole === 'killer';
    this.vfx.spawnLoudNoise(x, y, z, reason, visible);
    if (visible) {
      this.audio.playLoudNoisePing({ x, y, z });
    }
  }

  update(dt: number, localCmd: PlayerCommand): TrialHudSnapshot {
    this.animClock += dt;
    this.lastLocalSprintHeld = localCmd.sprint;
    if (!this.trialFinished) {
      this.trialElapsed += dt;
    }

    // Reset per-frame transient flags
    for (const g of this.map.generators) {
      g.activeRepairers = 0;
    }
    for (const s of this.survivors) {
      s.activityLabel = '';
      s.beingHealedThisTick = false;
    }
    this.localActiveAction = null;
    this.localPromptTitle = null;
    this.localPromptSub = null;
    this.prevLocalRepairingGenId = this.localRepairingGenId;
    this.prevLocalHealingTargetId = this.localHealingTargetId;
    this.localRepairingGenId = null;
    this.localHealingTargetId = null;

    // Age out floating Bloodpoints score events
    for (let i = this.scoreFeed.length - 1; i >= 0; i--) {
      this.scoreFeed[i].age += dt;
      if (this.scoreFeed[i].age >= 3.2) {
        this.scoreFeed.splice(i, 1);
      }
    }

    // 1. Update look for Local Player
    if (!this.trialFinished) {
      this.localActor.yaw -= localCmd.lookDeltaX;
      this.localActor.pitch -= localCmd.lookDeltaY;
      const minP = this.localActor.role === 'killer' ? -1.15 : -1.1;
      const maxP = this.localActor.role === 'killer' ? 1.15 : 0.45;
      this.localActor.pitch = Math.max(minP, Math.min(maxP, this.localActor.pitch));
    }

    // 2. Determine single coordinated AI Rescuer so bots don't all stop repairing Generators at once
    const assignedRescuerId = this.pickDesignatedBotRescuer();
    const botCtx: BotWorldContext = {
      map: this.map,
      collision: this.collision,
      nav: this.nav,
      survivors: this.survivors,
      killer: this.killer,
      gensCompleted: this.gensCompleted,
      gatesPowered: this.gatesPowered,
      openHatch: this.activeHatch && this.activeHatch.state === 'open' ? this.activeHatch : null,
      egcActive: this.egcActive,
      trackingHints: this.vfx.getRecentTrackingHints(8.5),
      difficulty: this.settings.difficulty,
      assignedRescuerId,
      bearTraps: this.bearTraps,
    };

    // 3. Step all 4 Survivors (Local or Bot)
    for (const surv of this.survivors) {
      this.updateActorTimers(dt, surv);
      if (!surv.isPlayableOnMap()) continue;

      if (surv.isBot) {
        const brain = this.survivorBots.get(surv.id)!;
        const intent = brain.update(dt, surv, botCtx, (genId, gx, gz) => {
          const gen = this.map.generators.find((g) => g.id === genId);
          if (gen && gen.state === 'incomplete') {
            gen.progress = Math.max(0, gen.progress - 0.07);
          }
          const d = Math.hypot(this.localActor.position.x - gx, this.localActor.position.z - gz);
          this.vfx.spawnGeneratorSparks(gx, 1.32, gz, 18, true);
          this.audio.playExplosion(Math.max(0.15, 1 - d / 42), { x: gx, y: 1.4, z: gz });
          this.emitLoudNoise(gx, 1.5, gz, 'บอทพลาด Skill Check!', false);
        });
        this.applySurvivorIntent(dt, surv, intent, false);
      } else {
        const intent = this.convertLocalCommandToIntent(localCmd, surv);
        this.applySurvivorIntent(dt, surv, intent, true);
      }
    }

    // 3.5. Sloppy Butcher Hemorrhage: ONLY regress heal progress when NOT actively being healed!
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

    // 4. Step Killer (Local or Bot)
    this.updateActorTimers(dt, this.killer);
    if (this.killer.isBot) {
      const intent = this.killerBot.update(dt, this.killer, botCtx);
      this.applyKillerIntent(dt, this.killer, intent, false);
    } else {
      const intent = this.convertLocalCommandToIntent(localCmd, this.killer);
      this.applyKillerIntent(dt, this.killer, intent, true);
    }

    // 4.5. Soft Survivor-to-Survivor separation so bots never stack inside each other
    this.resolveSoftSurvivorSeparation(dt);

    // 5. Update World Systems (Generators regression, Hooks stages, Windows blockers, Gates, Chase & Bloodlust)
    this.updateWorldSystems(dt);
    this.updateChaseAndBloodlust(dt);
    this.updateSkillChecks(dt);
    this.updateAuras();
    this.checkMatchEnd();

    // 6. Update Visuals & Camera
    const isLocalKillerFPS = this.localActor.role === 'killer';
    for (const s of this.survivors) {
      s.updateVisuals(dt, false, s.id === this.localActor.id);
    }
    this.killer.updateVisuals(dt, isLocalKillerFPS, isLocalKillerFPS);
    this.updateCamera(dt);
    this.vfx.update(dt, this.camera);

    // 7. Sync 3D Audio Listener & Compute Terror Radius, 3D Generator/Hatch/Lullaby Audio!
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
    const egcUrgency = this.egcActive
      ? Math.max(0, Math.min(1, 1 - this.egcRemaining / GAME_CONFIG.ENDGAME_COLLAPSE_SECONDS))
      : 0;
    const localInChase =
      this.localActor.role === 'killer'
        ? this.killer.inChase
        : Boolean(focusSurv && focusSurv.inChase);
    const huntressLullabyDist =
      this.killer.killerId === 'huntress' && focusSurv
        ? Math.hypot(
            focusSurv.position.x - this.killer.position.x,
            focusSurv.position.z - this.killer.position.z,
          )
        : 999;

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
        this.killer.killerId === 'huntress'
          ? { x: this.killer.position.x, y: 1.75, z: this.killer.position.z }
          : null,
    });

    // 8. Build prompt for local player if not busy
    if (!this.trialFinished) {
      this.computeLocalPrompt();
    }

    return this.buildHudSnapshot(terrorIntensity, huntressLullabyDist, focusSurv);
  }

  private convertLocalCommandToIntent(cmd: PlayerCommand, actor: CharacterActor): BotIntent {
    const sinY = Math.sin(actor.yaw);
    const cosY = Math.cos(actor.yaw);
    const forwardX = -sinY;
    const forwardZ = -cosY;
    const rightX = cosY;
    const rightZ = -sinY;

    let mx = forwardX * cmd.moveForward + rightX * cmd.moveRight;
    let mz = forwardZ * cmd.moveForward + rightZ * cmd.moveRight;
    const mag = Math.hypot(mx, mz);
    if (mag > 0.01) {
      mx /= mag;
      mz /= mag;
    }

    return {
      moveX: mx,
      moveZ: mz,
      sprint: cmd.sprint,
      crouch: cmd.crouch,
      interact: cmd.interact,
      secondary: cmd.secondaryAction,
      useItem: cmd.useItem,
      attack: cmd.attack,
    };
  }

  private updateActorTimers(dt: number, actor: CharacterActor): void {
    if (actor.hitSpeedBoostTimer > 0) actor.hitSpeedBoostTimer = Math.max(0, actor.hitSpeedBoostTimer - dt);
    if (actor.sprintBoostTimer > 0 && !actor.vaultMotion) actor.sprintBoostTimer = Math.max(0, actor.sprintBoostTimer - dt);
    if (actor.enduranceTimer > 0) actor.enduranceTimer = Math.max(0, actor.enduranceTimer - dt);
    if (actor.mangledTimer > 0) actor.mangledTimer = Math.max(0, actor.mangledTimer - dt);
    if (actor.blindTimer > 0) actor.blindTimer = Math.max(0, actor.blindTimer - dt);
    if (actor.blindProgress > 0 && actor.blindTimer <= 0) {
      actor.blindProgress = Math.max(0, actor.blindProgress - dt * 0.65);
    }
    // Exhausted ONLY recovers while NOT sprinting (authentic DBD rule!)
    if (actor.exhaustedTimer > 0 && actor.stance !== 'sprint') {
      actor.exhaustedTimer = Math.max(0, actor.exhaustedTimer - dt);
    }

    if (actor.attackCooldownTimer > 0) actor.attackCooldownTimer = Math.max(0, actor.attackCooldownTimer - dt);
    if (actor.stunTimer > 0) actor.stunTimer = Math.max(0, actor.stunTimer - dt);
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

    // The Pale Matron (Nurse): Blink travel interpolation, Chain Blink expiry, Fatigue decay & Charge regen!
    if (actor.role === 'killer' && actor.killerId === 'nurse') {
      const distLocal = Math.hypot(
        actor.position.x - this.localActor.position.x,
        actor.position.z - this.localActor.position.z,
      );
      const atten = actor.id === this.localActor.id ? 1 : Math.max(0.1, 1 - distLocal / 34);
      const audioPos = actor.id === this.localActor.id ? null : { x: actor.position.x, y: 1.5, z: actor.position.z };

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
          this.vfx.spawnCloakSmoke(actor.position.x, 1.0, actor.position.z, true, 14);
        }
      } else if (actor.blinkChainTimer > 0 && !actor.blinkCharging && actor.attackLungeTimer <= 0) {
        actor.blinkChainTimer = Math.max(0, actor.blinkChainTimer - dt);
        if (actor.blinkChainTimer <= 0) {
          const fatDur = computeNurseFatigueDuration(actor.blinkUsedCount, actor.blinkSwungInChain);
          actor.blinkFatigueDuration = fatDur;
          actor.blinkFatigueTimer = fatDur;
          this.audio.playNurseFatigue(atten, audioPos);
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
        if (actor.id === this.localActor.id) {
          this.onToast('⛓️ สถานะ Overdrive สิ้นสุดลงแล้ว', 1.8);
        }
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

    // Handle active Vault interpolation across Window or dropped Pallet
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

    // Handle locked actions (Kick Gen, Break Pallet, Pickup, Hook, Unhook)
    if (actor.actionLockTimer > 0) {
      actor.actionLockTimer -= dt;
      if (actor.actionLockTimer <= 0) {
        this.completeLockedAction(actor);
      }
    }

    // Handle Killer Lunge forward burst + mid-swing hit detection
    if (actor.role === 'killer' && actor.attackLungeTimer > 0) {
      actor.attackLungeTimer -= dt;
      const dx = Math.sin(actor.facingYaw);
      const dz = Math.cos(actor.facingYaw);
      actor.position.x += dx * GAME_CONFIG.KILLER_LUNGE_SPEED * dt;
      actor.position.z += dz * GAME_CONFIG.KILLER_LUNGE_SPEED * dt;
      this.collision.resolveMovement(actor.position, GAME_CONFIG.KILLER_RADIUS, GAME_CONFIG.KILLER_HEIGHT);

      if (this.tryResolveKillerMeleeHit(actor)) {
        actor.attackLungeTimer = 0;
        actor.attackHitLanded = true;
        if (actor.killerId === 'nurse' && actor.blinkUsedCount > 0) {
          // Authentic DBD: Post-Blink Fatigue replaces normal weapon wipe (no double-penalty!)
          actor.attackCooldownTimer = 0;
          const fatDur = computeNurseFatigueDuration(actor.blinkUsedCount, true);
          actor.blinkFatigueDuration = fatDur;
          actor.blinkFatigueTimer = fatDur;
          actor.blinkChainTimer = 0;
          const distLocal = Math.hypot(
            actor.position.x - this.localActor.position.x,
            actor.position.z - this.localActor.position.z,
          );
          this.audio.playNurseFatigue(
            actor.id === this.localActor.id ? 1 : Math.max(0.12, 1 - distLocal / 30),
            actor.id === this.localActor.id ? null : { x: actor.position.x, y: 1.5, z: actor.position.z },
          );
        } else {
          actor.attackCooldownTimer = GAME_CONFIG.ATTACK_HIT_COOLDOWN;
        }
      } else if (actor.attackLungeTimer <= 0) {
        actor.attackHitLanded = false;
        if (actor.killerId === 'nurse' && actor.blinkUsedCount > 0) {
          actor.attackCooldownTimer = 0;
          const fatDur = computeNurseFatigueDuration(actor.blinkUsedCount, true);
          actor.blinkFatigueDuration = fatDur;
          actor.blinkFatigueTimer = fatDur;
          actor.blinkChainTimer = 0;
          const distLocal = Math.hypot(
            actor.position.x - this.localActor.position.x,
            actor.position.z - this.localActor.position.z,
          );
          this.audio.playNurseFatigue(
            actor.id === this.localActor.id ? 1 : Math.max(0.12, 1 - distLocal / 30),
            actor.id === this.localActor.id ? null : { x: actor.position.x, y: 1.5, z: actor.position.z },
          );
        } else {
          actor.attackCooldownTimer = GAME_CONFIG.ATTACK_MISS_COOLDOWN;
        }
      }
    }
  }

  private completeLockedAction(actor: CharacterActor): void {
    const kind = actor.actionLockKind;
    const targetId = actor.actionLockTargetId;
    actor.actionLockKind = 'none';
    actor.actionLockTargetId = null;

    if (kind === 'break_pallet' && targetId) {
      const pal = this.map.pallets.find((p) => p.id === targetId);
      if (pal && pal.state === 'dropped') {
        pal.state = 'broken';
        pal.plankGroup.visible = false;
        if (pal.colliderId) this.collision.setBoxEnabled(pal.colliderId, false);
        this.vfx.spawnWoodSplinters(pal.position.x, 0.72, pal.position.z, 16);
        this.audio.playPalletSlam(false, { x: pal.position.x, y: 0.7, z: pal.position.z });
        this.killer.bloodlustTier = 0;
        this.killer.chaseDuration = 0;
        if (actor.id === this.localActor.id) {
          this.awardBP('brutality', 150, 'พัง Pallet');
          this.recordTutorialProgress('pressure_object', 1);
        }
      }
    } else if (kind === 'kick_gen' && targetId) {
      const gen = this.map.generators.find((g) => g.id === targetId);
      if (gen && gen.state === 'incomplete') {
        gen.progress = Math.max(0, gen.progress - GAME_CONFIG.GENERATOR_KICK_INSTANT_REGRESS);
        gen.regressing = true;
        this.vfx.spawnGeneratorSparks(gen.position.x, 1.32, gen.position.z, 18, true);
        this.audio.playExplosion(0.55, { x: gen.position.x, y: 1.3, z: gen.position.z });
        if (actor.id === this.localActor.id) {
          this.awardBP('brutality', 150, 'เตะทำลาย Generator');
          this.recordTutorialProgress('pressure_object', 1);
        }
      }
    } else if (kind === 'pickup' && targetId) {
      const surv = this.survivors.find((s) => s.id === targetId);
      if (surv && surv.health === 'dying' && !surv.carriedByKiller) {
        surv.carriedByKiller = true;
        surv.wiggleProgress = 0;
        actor.carryingSurvivorId = surv.id;
        if (surv.id === this.localActor.id) {
          this.onToast('ถูก Killer อุ้มแล้ว! กด [E / คลิกซ้าย] ค้างไว้เพื่อดิ้น (Wiggle)', 3.0);
        }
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
        // Basekit Unhook Endurance (anti-tunnel grace!) + brief speed burst
        surv.enduranceTimer = GAME_CONFIG.UNHOOK_ENDURANCE_DURATION;
        surv.hitSpeedBoostTimer = 1.1;
        surv.position.set(actor.position.x, 0, actor.position.z);
        this.collision.resolveMovement(surv.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
        this.audio.playUnhookLift({ x: surv.position.x, y: 2.1, z: surv.position.z });
        this.emitLoudNoise(surv.position.x, 2.0, surv.position.z, `${surv.name} ถูกช่วยลงจากตะขอ!`, true);
        if (actor.id === this.localActor.id) {
          this.awardBP('altruism', 1500, 'ช่วยเพื่อนลงจากตะขอ (Unhook)');
          this.recordTutorialProgress('altruism', 1);
        }
        this.onToast(`🤝 ${actor.name} ช่วย ${surv.name} ลงจากตะขอแล้ว! (+Endurance 5 วิ)`, 2.6);
      }
    } else if (kind === 'reload_hatchets') {
      actor.hatchets = actor.hatchetMax;
      const isSelf = actor.id === this.localActor.id;
      const dLoc = Math.hypot(actor.position.x - this.localActor.position.x, actor.position.z - this.localActor.position.z);
      this.audio.playBearTrapSet(
        isSelf ? 0.85 : Math.max(0.08, 1 - dLoc / 28),
        isSelf ? null : { x: actor.position.x, y: 1.3, z: actor.position.z },
      );
      if (isSelf) {
        this.onToast(`🪓 เติมขวานขว้าง (Hunting Hatchets) ครบ ${actor.hatchetMax}/${actor.hatchetMax} เล่มแล้ว!`, 2.2);
      }
    } else if (kind === 'pickup_trap' && targetId) {
      const trap = this.bearTraps.find((t) => t.id === targetId);
      if (trap && trap.state === 'disarmed' && actor.trapsCarried < 2) {
        trap.state = 'carried';
        trap.mesh.visible = false;
        actor.trapsCarried += 1;
        const isSelf = actor.id === this.localActor.id;
        const dLoc = Math.hypot(actor.position.x - this.localActor.position.x, actor.position.z - this.localActor.position.z);
        this.audio.playBearTrapSet(
          isSelf ? 0.85 : Math.max(0.08, 1 - dLoc / 28),
          isSelf ? null : { x: actor.position.x, y: 0.4, z: actor.position.z },
        );
        if (isSelf) {
          this.onToast(`🪤 เก็บกับดักหมีแล้ว (${actor.trapsCarried}/2 ชิ้นในมือ)`, 1.8);
        }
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
        this.audio.playSurvivorScream(1, { x: surv.position.x, y: 1.4, z: surv.position.z }, false);
        if (actor.id === this.localActor.id) {
          this.awardBP('hunter', 600, 'ดึงเหยื่อจากกับดัก (Trap Grab)');
        }
        this.onToast(`🪤😱 The Ironjaw ยก ${surv.name} ออกจากกับดักเหล็กขึ้นบ่าทันที!`, 2.8);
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
          hiding.lockerAction = 'none';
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
          if (actor.id === this.localActor.id) {
            this.awardBP('hunter', 600, 'จับเหยื่อในตู้ Locker (Grab)');
          }
          this.onToast(`😱 Killer เปิดตู้จับ ${hiding.name} ออกมาอุ้มทันที!`, 3.0);
        }
      }
    } else if (kind === 'locker' && targetId) {
      const lock = this.map.lockers.find((l) => l.id === targetId);
      if (lock && actor.id === this.localActor.id) {
        this.onToast('🚪 ตู้ Locker ว่างเปล่า', 1.4);
      }
    }
  }

  private placeSurvivorOnHook(surv: CharacterActor, hook: HookEntity): void {
    surv.carriedByKiller = false;
    surv.wiggleProgress = 0;
    surv.hookAttemptProgress = 0;
    surv.antiCampProgress = 0;
    surv.hookStages += 1;
    this.totalHooks += 1;

    // Align Survivor facing outward from the gallows post, right shoulder pierced onto the curved iron meat hook!
    surv.position.set(hook.hookPoint.x, 0, hook.hookPoint.z);
    surv.facingYaw = hook.rotationY;
    surv.triggerHitFlinch();

    const hookAudioPos = { x: hook.hookPoint.x, y: 2.25, z: hook.hookPoint.z };
    this.audio.playHookImpale(hookAudioPos);
    this.audio.playSurvivorScream(1, hookAudioPos, true);
    this.vfx.spawnBloodSpray(hook.hookPoint.x, 2.2, hook.hookPoint.z, 20);
    this.vfx.spawnBloodPool(hook.hookPoint.x, hook.hookPoint.z);
    this.vfx.spawnHookBubble(hook.position.x, 2.4, hook.position.z);

    // Killer Perk: Barbecue & Chilli — triggers on ALL hooks (including Stage 3 sacrifice hooks!)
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
        const bbqDur = this.getPerkTier('barbecue_and_chilli') === 3 ? 6.0 : this.getPerkTier('barbecue_and_chilli') === 2 ? 5.0 : 4.0;
        this.bbqAuraTimer = bbqDur;
        if (this.settings.playerRole === 'killer') {
          this.onToast(`🌶️ Hunter's Mark ตรวจพบ Survivor ไกลกว่า 28m จำนวน ${this.bbqRevealIds.size} คน (${bbqDur} วิ)!`, 2.6);
        }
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
      this.audio.playEntityStage2Summon(hookAudioPos);
    }

    this.awardBP('sacrifice', 500, 'แขวนเหยื่อบน Hook');
    this.recordTutorialProgress('hook_survivor', 1);
    this.emitLoudNoise(hook.position.x, 2.4, hook.position.z, `${surv.name} ถูกแขวนบนตะขอ (Stage ${surv.hookStages})!`, true);
    this.onToast(
      surv.hookStages === 2
        ? `🕷️ ${surv.name} ถูกแขวนครั้งที่ 2 (Stage 2) — The Eclipse ปรากฏตัวเหนือตะขอ!`
        : `🪝 ${surv.name} ถูกแขวนบนตะขอ (Stage 1/3)`,
      3.0,
    );
  }

  /**
   * Triggers the authentic 4.2-second Dead by Daylight Stage 3 Entity Sacrifice Ascension cinematic:
   * 6 articulated spider claws erupt -> impale chest -> hoist Survivor high into the stormy sky -> shatter Hook permanently!
   */
  private beginEntitySacrificeAscension(surv: CharacterActor, hook: HookEntity | undefined, fromThirdHook: boolean): void {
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
    const audioPos = { x: sx, y: 2.3, z: sz };
    this.vfx.spawnEntitySacrificeBurst(sx, sz);
    this.vfx.spawnBloodSpray(sx, 2.2, sz, 24);
    this.audio.playEntitySacrificeRoar(audioPos);
    if (!fromThirdHook) {
      this.audio.playSurvivorScream(1, audioPos, true);
    }
    this.awardBP('sacrifice', 1000, 'สังเวยแด่ The Eclipse');
    this.recordTutorialProgress('hook_survivor', 1);
    this.emitLoudNoise(sx, 2.6, sz, `${surv.name} กำลังถูก The Eclipse สังเวย!`, true);
    this.onToast(
      fromThirdHook
        ? `💀 ${surv.name} ครบ Hook Stage 3 — The Eclipse ดึงร่างขึ้นสู่ท้องฟ้า!`
        : `💀 ${surv.name} หมดเวลาบนตะขอ — The Eclipse ดึงร่างสังเวยขึ้นสู่ท้องฟ้า!`,
      3.6,
    );
  }

  private applySurvivorIntent(
    dt: number,
    surv: CharacterActor,
    intent: BotIntent,
    isLocal: boolean,
  ): void {
    if (surv.isBusy()) {
      if (surv.actionLockKind === 'unhook' && surv.actionLockTimer > 0) {
        const target = this.survivors.find((s) => s.id === surv.actionLockTargetId);
        surv.activityLabel = 'ช่วยเพื่อน';
        surv.setAnimState('heal');
        if (isLocal) {
          this.localActiveAction = {
            label: `กำลังช่วย ${target?.name ?? 'เพื่อน'} ลงจากตะขอ...`,
            progress: Math.max(0, Math.min(1, 1 - surv.actionLockTimer / Math.max(0.1, surv.actionLockTotalDuration))),
          };
        }
      }
      return;
    }

    // 1. Hooked -> Stage 1 (4% Kobe Escape + Anti-Camp), Stage 2 (Entity Claws + Struggle), Stage 3 (Entity Ascension!)
    if (surv.health === 'hooked') {
      surv.velocity.set(0, 0, 0);
      surv.speed = 0;
      surv.setAnimState('hooked');

      const hook = this.map.hooks.find((h) => h.id === surv.hookedOnId);

      // Stage 3 Entity Ascension Cinematic (4.2s lift into the stormy sky -> shatter Hook permanently!)
      if (surv.sacrificeTimer > 0) {
        surv.activityLabel = 'กำลังถูกสังเวย';
        surv.sacrificeTimer += dt;
        const ascT = Math.max(0, (surv.sacrificeTimer - 0.95) / 3.25);
        surv.position.y = ascT * ascT * 8.4;
        if (Math.random() < dt * 7) {
          this.vfx.spawnGeneratorSparks(surv.position.x, surv.position.y + 1.8, surv.position.z, 2, true);
        }
        if (surv.sacrificeTimer >= 4.2) {
          surv.health = 'sacrificed';
          surv.hookedOnId = null;
          surv.sacrificeTimer = 0;
          surv.position.y = 0;
          if (hook) {
            // Authentic DBD rule: Sacrificial Hook shatters & becomes permanently consumed!
            hook.state = 'consumed';
            hook.occupantId = null;
            hook.mesh.rotation.z = 0.78;
            hook.lanternLight.intensity = 0;
            this.vfx.spawnWoodSplinters(hook.position.x, 2.0, hook.position.z, 12);
            this.audio.playHookSabotage({ x: hook.position.x, y: 2.0, z: hook.position.z });
          }
        }
        return;
      }

      // Keep impaled body locked tightly onto the meat hook & dripping blood onto floor!
      if (hook) {
        surv.position.set(hook.hookPoint.x, 0, hook.hookPoint.z);
        surv.facingYaw = hook.rotationY;
      }
      surv.bloodTimer -= dt;
      if (surv.bloodTimer <= 0) {
        surv.bloodTimer = 2.5;
        this.vfx.spawnBloodSpray(surv.position.x, 2.05, surv.position.z, 3);
        this.vfx.spawnBloodPool(surv.position.x, surv.position.z);
      }

      surv.activityLabel = `ถูกแขวน (Stage ${surv.hookStages})`;

      // Authentic Anti-Face-Camp Meter (active before Exit Gates are powered)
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

        // AI Survivor Bot automatically uses guaranteed Self-Unhook once meter hits 100%!
        if (surv.isBot && surv.antiCampProgress >= 1) {
          this.performSelfUnhook(surv, false);
          return;
        }
      } else {
        surv.antiCampProgress = 0;
      }

      // Authentic DBD Stage 1: Hold [E / M1] to Attempt Escape (4% Kobe Self-Unhook, fail = -20s!)
      if (surv.hookStages === 1 && !surv.isBot && surv.antiCampProgress < 1) {
        if (intent.interact) {
          const startedNow = surv.hookAttemptProgress <= 0.01;
          surv.hookAttemptProgress = Math.min(1, surv.hookAttemptProgress + dt / 1.4);
          if (startedNow) {
            this.audio.playHookAttemptStrain(false, { x: surv.position.x, y: 2.2, z: surv.position.z });
          }
          if (isLocal) {
            this.localActiveAction = {
              label: '🪝 กำลังพยายามดึงตัวเองหลุดจากตะขอ (โอกาส 4% — พลาดเสีย 20 วิ)',
              progress: surv.hookAttemptProgress,
            };
          }
          if (surv.hookAttemptProgress >= 1) {
            surv.hookAttemptProgress = 0;
            if (Math.random() < 0.04) {
              this.performSelfUnhook(surv, true);
              return;
            }
            surv.hookStageTimer = Math.max(0.1, surv.hookStageTimer - 20);
            surv.triggerHitFlinch();
            const pos = { x: surv.position.x, y: 2.2, z: surv.position.z };
            this.audio.playHookAttemptStrain(true, pos);
            this.audio.playSurvivorScream(0.8, pos, false);
            this.vfx.spawnBloodSpray(pos.x, 2.1, pos.z, 10);
            this.onToast('🩸 ดึงตัวเองหลุดไม่สำเร็จ! (-20 วินาที — ระวังเข้าสู่ระยะ The Eclipse)', 2.4);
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
          surv.entityStabImpulse = 0.85;
          const pos = { x: surv.position.x, y: 2.3, z: surv.position.z };
          this.audio.playEntityStage2Summon(pos);
          this.audio.playSurvivorScream(0.9, pos, false);
          this.vfx.spawnBloodSpray(pos.x, 2.15, pos.z, 12);
          this.awardBP('sacrifice', 300, 'The Eclipse ปรากฏตัว (Stage 2)');
          this.onToast(`🕷️ THE ECLIPSE ปรากฏตัว! ${surv.name} เข้าสู่ Hook Stage 2 — กด [Space] สู้กรงเล็บ!`, 3.0);
        } else {
          this.beginEntitySacrificeAscension(surv, hook, false);
        }
      }
      return;
    }

    // 2. Carried horizontally over Killer's left shoulder -> Wiggle!
    if (surv.carriedByKiller) {
      surv.velocity.set(0, 0, 0);
      surv.speed = 0;
      surv.activityLabel = 'กำลังถูกอุ้ม';
      surv.setAnimState('carried');
      const sideX = Math.cos(this.killer.facingYaw) * 0.44;
      const sideZ = -Math.sin(this.killer.facingYaw) * 0.44;
      surv.position.set(this.killer.position.x + sideX, 1.12, this.killer.position.z + sideZ);
      surv.facingYaw = this.killer.facingYaw + Math.PI;

      if (intent.interact || intent.secondary) {
        surv.wiggleProgress += dt / GAME_CONFIG.WIGGLE_ESCAPE_SECONDS;
        if (isLocal) {
          this.localActiveAction = { label: 'ดิ้นให้หลุด (Wiggle)', progress: surv.wiggleProgress };
        }
        if (surv.wiggleProgress >= 1) {
          // Wiggle Escape!
          surv.carriedByKiller = false;
          surv.health = 'injured';
          surv.wiggleProgress = 0;
          surv.position.y = 0;
          this.collision.resolveMovement(surv.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
          surv.hitSpeedBoostTimer = 1.4;
          this.killer.carryingSurvivorId = null;
          this.killer.stunTimer = GAME_CONFIG.PALLET_STUN_DURATION;
          this.audio.playPalletSlam(true, { x: this.killer.position.x, y: 1.5, z: this.killer.position.z });
          if (isLocal) this.awardBP('survival', 500, 'ดิ้นหลุดจากบ่า Killer (Wiggle)');
          this.onToast(`🔥 ${surv.name} ดิ้นหลุดจากบ่า Killer สำเร็จ!`, 2.8);
        }
      }
      return;
    }

    // 3. Inside Locker (Smooth Enter/Exit/Grab choreography + Muffled Breathing + AFK Stillness Crows!)
    if (surv.insideLockerId) {
      surv.velocity.set(0, 0, 0);
      surv.speed = 0;
      surv.inChase = false;
      surv.flashlightActive = false;
      surv.mapChanneling = false;
      surv.keyChanneling = false;

      const lock = this.map.lockers.find((l) => l.id === surv.insideLockerId);
      if (!lock) {
        surv.insideLockerId = null;
        surv.lockerTransition = null;
        surv.lockerAction = 'none';
        return;
      }

      if (surv.lockerTransition) {
        const tr = surv.lockerTransition;
        tr.elapsed += dt;
        const t = Math.max(0, Math.min(1, tr.elapsed / Math.max(0.05, tr.duration)));
        const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        surv.lockerAction = tr.phase;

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
          if (isLocal) {
            this.localActiveAction = {
              label: tr.fast ? '💨 พุ่งเข้าตู้ Locker (เสียงดัง!)' : '🚪 ค่อยๆ เข้าซ่อนในตู้ Locker...',
              progress: t,
            };
          }
          if (t >= 1) {
            surv.position.set(tr.targetX, 0, tr.targetZ);
            surv.facingYaw = tr.targetYaw;
            surv.lockerTransition = null;
            surv.lockerAction = 'none';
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
          if (isLocal) {
            this.localActiveAction = {
              label: tr.fast ? '💨 พุ่งออกจากตู้ Locker (เสียงดัง!)' : '🚪 ค่อยๆ ออกจากตู้ Locker...',
              progress: t,
            };
          }
          if (t >= 1) {
            surv.position.set(tr.targetX, 0, tr.targetZ);
            this.collision.resolveMovement(surv.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
            lock.state = 'empty';
            lock.occupantId = null;
            lock.crowCount = 0;
            surv.insideLockerId = null;
            surv.lockerTransition = null;
            surv.lockerAction = 'none';
          }
        } else if (tr.phase === 'grabbed') {
          surv.activityLabel = 'ถูกจับคาตู้!';
          const front = getLockerFrontPosition(lock, 0.35 + ease * 0.42);
          surv.position.set(front.x, 0, front.z);
          surv.facingYaw = tr.targetYaw;
          surv.setAnimState('stun');
          if (isLocal) {
            this.localActiveAction = { label: '😱 Killer เปิดตู้เจอตัวคุณแล้ว!', progress: t };
          }
        }
        return;
      }

      // Fully hidden behind closed red iron locker doors
      surv.lockerAction = 'none';
      surv.activityLabel = surv.lockerCrowCount > 0 ? `ซ่อนในตู้ (อีกา ${surv.lockerCrowCount}/3)` : 'ซ่อนในตู้';
      const inside = getLockerInsidePosition(lock);
      surv.position.set(inside.x, 0, inside.z);
      surv.facingYaw = Math.atan2(lock.frontNormal.x, lock.frontNormal.z);

      // Muffled injured breathing audible only at point-blank distance (< 5.5m)
      if (surv.health === 'injured') {
        surv.lockerBreathTimer -= dt;
        if (surv.lockerBreathTimer <= 0) {
          surv.lockerBreathTimer = 3.1;
          const dLocal = Math.hypot(lock.position.x - this.localActor.position.x, lock.position.z - this.localActor.position.z);
          if (dLocal <= 5.5 || isLocal) {
            this.audio.playMuffledBreath(isLocal ? 0.55 : Math.max(0.18, 1 - dLocal / 5.5), {
              x: lock.position.x,
              y: 1.5,
              z: lock.position.z,
            });
          }
        }
      }

      // Authentic DBD AFK Stillness Crows (35s -> 1, 50s -> 2, 65s -> 3 + periodic Loud Noise Notification!)
      surv.lockerAfkTimer += dt;
      const nextCrows = computeLockerCrowCount(surv.lockerAfkTimer);
      lock.crowCount = nextCrows;
      if (nextCrows > surv.lockerCrowCount) {
        surv.lockerCrowCount = nextCrows;
        this.audio.playStillnessCrow(nextCrows, { x: lock.position.x, y: 2.75, z: lock.position.z });
        if (isLocal) {
          this.onToast(
            nextCrows >= 3
              ? '🐦 อีกา 3 ตัวบินวนเหนือตู้แล้ว! ตำแหน่งของคุณถูกแจ้งเตือนให้ Killer!'
              : `🐦 แอบในตู้นานเกินไป! อีกาจับกลุ่มบนตู้แล้ว (${nextCrows}/3) รีบออกมา!`,
            3.2,
          );
        }
      }
      if (surv.lockerCrowCount >= 3) {
        surv.lockerCrowNoiseTimer -= dt;
        if (surv.lockerCrowNoiseTimer <= 0) {
          surv.lockerCrowNoiseTimer = GAME_CONFIG.LOCKER_CROW_NOISE_INTERVAL;
          this.audio.playStillnessCrow(3, { x: lock.position.x, y: 2.75, z: lock.position.z });
          this.emitLoudNoise(lock.position.x, 2.7, lock.position.z, '🐦 อีกาแจ้งตำแหน่ง! Survivor ซ่อนในตู้นานเกินไป', false);
        }
      }

      if (intent.secondary && surv.isBot) {
        this.startExitLocker(surv, intent.sprint);
      }
      return;
    }

    // 3.5. Immobilized inside The Trapper's Bear Trap!
    if (surv.trappedInId) {
      const trap = this.bearTraps.find((t) => t.id === surv.trappedInId);
      if (!trap || trap.state !== 'trapped') {
        surv.trappedInId = null;
      } else {
        surv.velocity.set(0, 0, 0);
        surv.speed = 0;
        surv.stance = 'idle';
        surv.activityLabel = 'ติดกับดักหมี!';
        surv.position.set(trap.position.x, 0, trap.position.z);
        surv.setAnimState('stun');
        if (intent.interact) {
          trap.escapeProgress += dt / 3.2;
          if (isLocal) {
            this.localActiveAction = { label: '🪤 กำลังแงะกับดักหมีเพื่อหลุด!', progress: Math.min(1, trap.escapeProgress) };
          }
          if (trap.escapeProgress >= 1) {
            trap.state = 'disarmed';
            trap.trappedSurvivorId = null;
            trap.escapeProgress = 0;
            surv.trappedInId = null;
            surv.hitSpeedBoostTimer = 0.9;
            this.audio.playBearTrapSet(0.9);
            if (isLocal) this.awardBP('survival', 400, 'หลุดจากกับดักเหล็ก');
            this.onToast(`🔓 ${surv.name} แงะตัวเองหลุดจากกับดักหมีสำเร็จ!`, 2.4);
          }
        }
        return;
      }
    }

    // 4. Dying (Crawling & Recovering)
    if (surv.health === 'dying') {
      surv.bleedoutTimer -= dt;
      surv.bloodTimer -= dt;
      if (surv.bloodTimer <= 0) {
        surv.bloodTimer = 1.9;
        this.vfx.spawnBloodPool(surv.position.x, surv.position.z);
      }

      if (surv.bleedoutTimer <= 0) {
        surv.health = 'sacrificed';
        this.onToast(`💀 ${surv.name} เสียเลือดหมดแล้ว!`, 3.0);
        return;
      }

      // Crawling Survivor can escape through an open Hatch!
      if (intent.interact && this.trySurvivorHatchEscape(surv)) {
        return;
      }

      if (intent.interact && surv.recoverProgress < GAME_CONFIG.RECOVER_MAX_PROGRESS) {
        surv.recoverProgress = Math.min(
          GAME_CONFIG.RECOVER_MAX_PROGRESS,
          surv.recoverProgress + dt / GAME_CONFIG.RECOVER_DURATION,
        );
        surv.velocity.set(0, 0, 0);
        surv.speed = 0;
        surv.activityLabel = 'พักฟื้น';
        surv.setAnimState('crawl');
        if (isLocal) {
          this.localActiveAction = {
            label: 'พักฟื้นตัวเอง (Recover — สูงสุด 95%)',
            progress: surv.recoverProgress,
          };
        }
        return;
      }

      const moving = Math.hypot(intent.moveX, intent.moveZ) > 0.05;
      const crawlTarget = moving ? GAME_CONFIG.SURVIVOR_CRAWL_SPEED : 0;
      surv.stepVelocityInertia(intent.moveX * crawlTarget, intent.moveZ * crawlTarget, dt, 12, 16);
      const crawlSpeed = Math.hypot(surv.velocity.x, surv.velocity.z);
      surv.speed = crawlSpeed;
      if (crawlSpeed > 0.03) {
        surv.position.x += surv.velocity.x * dt;
        surv.position.z += surv.velocity.z * dt;
        this.collision.resolveMovement(surv.position, GAME_CONFIG.SURVIVOR_RADIUS, 0.55);
        surv.facingYaw = this.lerpAngle(surv.facingYaw, Math.atan2(surv.velocity.x, surv.velocity.z), Math.min(1, dt * 8));

        // Dying (crawling) Survivors can escape through Open Exit Gates!
        if (this.gatesPowered) {
          for (const gate of this.map.exitGates) {
            if (gate.state !== 'open') continue;
            const dx = Math.abs(surv.position.x - gate.mesh.position.x);
            const dz = Math.abs(surv.position.z - gate.mesh.position.z);
            const isSideGate = Math.abs(Math.sin(gate.rotationY)) > 0.5;
            if (dx < (isSideGate ? 1.85 : 2.55) && dz < (isSideGate ? 2.55 : 1.85)) {
              surv.velocity.set(0, 0, 0);
              surv.health = 'escaped';
              if (isLocal) this.awardBP('survival', 5000, 'คลานหลบหนีผ่าน Exit Gate สำเร็จ!');
              this.audio.playGeneratorComplete({ x: gate.mesh.position.x, y: 2.0, z: gate.mesh.position.z });
              this.onToast(`🏃‍♂️ ${surv.name} คลานหลบหนีออกจากแผนที่สำเร็จ!`, 3.2);
              return;
            }
          }
        }
      }
      surv.setAnimState('crawl');
      return;
    }

    // 5. Injured Blood Trail droplets (Sloppy Butcher Hemorrhage doubles blood frequency!)
    if (surv.health === 'injured') {
      surv.bloodTimer -= dt;
      if (surv.bloodTimer <= 0) {
        surv.bloodTimer = surv.mangledTimer > 0 ? 1.05 : 2.1;
        this.vfx.spawnBloodPool(surv.position.x, surv.position.z);
      }
    }

    // 5.5. Equipped Survivor Item Usage (Right-Click / Key F): Med-Kit, Flashlight, Toolbox Sabotage, Map, Key!
    if (intent.useItem && surv.equippedItem !== 'none' && surv.itemCharges > 0) {
      if (this.trySurvivorUseItem(dt, surv, isLocal)) {
        return;
      }
    }

    // 6. Bot Secondary Action (Drop Pallet / Vault Window)
    if (surv.isBot && intent.secondary) {
      if (this.trySurvivorSecondaryAction(surv, intent.sprint)) return;
    }

    // 7. Continuous Primary Interact (Unhook -> Heal Ally -> Repair Gen -> Open Exit Gate)
    if (intent.interact) {
      if (this.trySurvivorPrimaryInteract(dt, surv, isLocal)) {
        surv.velocity.set(0, 0, 0);
        surv.speed = 0;
        return;
      }
    }

    // 8. Normal Movement (Healthy or Injured) with Physical Acceleration/Deceleration Inertia!
    const isMoving = Math.hypot(intent.moveX, intent.moveZ) > 0.05;
    let targetSpeed = 0;
    let stance: MovementStance = 'idle';

    if (!isMoving) {
      stance = intent.crouch ? 'crouch' : 'idle';
    } else if (surv.hitSpeedBoostTimer > 0 || surv.sprintBoostTimer > 0) {
      stance = 'sprint';
      targetSpeed = GAME_CONFIG.SURVIVOR_HIT_BOOST_SPEED;
    } else if (intent.crouch) {
      stance = 'crouch';
      targetSpeed = GAME_CONFIG.SURVIVOR_CROUCH_SPEED;
    } else if (intent.sprint) {
      stance = 'sprint';
      // Survivor Perk: Sprint Burst triggers on sprint start when not Exhausted!
      if (surv.hasPerk('sprint_burst') && surv.exhaustedTimer <= 0 && surv.sprintBoostTimer <= 0) {
        surv.sprintBoostTimer = 3.0;
        surv.exhaustedTimer = this.getExhaustedDuration('sprint_burst');
        targetSpeed = GAME_CONFIG.SURVIVOR_HIT_BOOST_SPEED;
        if (isLocal) {
          this.audio.playSprintBurstWhoosh();
          this.recordTutorialProgress('use_item_or_perk', 1);
          this.onToast('⚡ ADRENALINE SURGE! ความเร็ว 150% นาน 3 วินาที', 1.8);
        }
      } else {
        targetSpeed = GAME_CONFIG.SURVIVOR_SPRINT_SPEED;
      }
    } else {
      stance = 'walk';
      targetSpeed = GAME_CONFIG.SURVIVOR_WALK_SPEED;
    }

    surv.stepVelocityInertia(isMoving ? intent.moveX * targetSpeed : 0, isMoving ? intent.moveZ * targetSpeed : 0, dt, 18, 23);
    const speed = Math.hypot(surv.velocity.x, surv.velocity.z);
    const effectivelyMoving = speed > 0.08;
    surv.stance = effectivelyMoving ? stance : intent.crouch ? 'crouch' : 'idle';
    surv.speed = speed;

    if (speed > 0.04) {
      surv.position.x += surv.velocity.x * dt;
      surv.position.z += surv.velocity.z * dt;
      this.collision.resolveMovement(
        surv.position,
        GAME_CONFIG.SURVIVOR_RADIUS,
        surv.stance === 'crouch' ? GAME_CONFIG.SURVIVOR_CROUCH_HEIGHT : GAME_CONFIG.SURVIVOR_HEIGHT,
      );
      surv.facingYaw = this.lerpAngle(surv.facingYaw, Math.atan2(surv.velocity.x, surv.velocity.z), Math.min(1, dt * 13));

      if (isLocal && surv.stance === 'crouch') {
        this.recordTutorialProgress('crouch_walk', dt);
      }

      // Leave Scratch Marks when sprinting!
      if (surv.stance === 'sprint') {
        surv.scratchTimer -= dt;
        if (surv.scratchTimer <= 0) {
          surv.scratchTimer = 0.42;
          this.vfx.spawnScratchMark(surv.position.x, surv.position.z);
        }
      }

      // Spatial Footstep audio
      const stride = surv.stance === 'sprint' ? 0.34 : surv.stance === 'crouch' ? 0.62 : 0.48;
      surv.footstepAccum += dt;
      if (surv.footstepAccum >= stride) {
        surv.footstepAccum = 0;
        const distToLocal = Math.hypot(
          surv.position.x - this.localActor.position.x,
          surv.position.z - this.localActor.position.z,
        );
        const atten = isLocal ? 1 : Math.max(0, 1 - distToLocal / 16);
        this.audio.playFootstep(
          'survivor',
          surv.stance === 'sprint',
          surv.stance === 'crouch',
          atten,
          isLocal ? null : { x: surv.position.x, y: 0.1, z: surv.position.z },
        );
      }

      // Check if Survivor stepped onto an ARMED Bear Trap!
      for (const trap of this.bearTraps) {
        if (trap.state !== 'armed') continue;
        const dTrap = Math.hypot(surv.position.x - trap.position.x, surv.position.z - trap.position.z);
        if (dTrap <= 0.78) {
          trap.state = 'trapped';
          trap.trappedSurvivorId = surv.id;
          trap.escapeProgress = 0;
          surv.trappedInId = trap.id;
          surv.position.set(trap.position.x, 0, trap.position.z);
          surv.velocity.set(0, 0, 0);
          surv.speed = 0;
          surv.triggerHitFlinch();
          if (surv.health === 'healthy') {
            surv.health = 'injured';
          }
          const distLocal = Math.hypot(
            trap.position.x - this.localActor.position.x,
            trap.position.z - this.localActor.position.z,
          );
          const trapPos = { x: trap.position.x, y: 0.35, z: trap.position.z };
          this.audio.playBearTrapSnap(Math.max(0.35, 1 - distLocal / 40), trapPos);
          this.audio.playSurvivorScream(Math.max(0.35, 1 - distLocal / 40), { x: trap.position.x, y: 1.4, z: trap.position.z }, false);
          this.vfx.spawnBloodPool(trap.position.x, trap.position.z);
          this.vfx.spawnBloodSpray(trap.position.x, 0.45, trap.position.z, 16);
          this.awardBP('deviousness', 1000, 'เหยื่อเหยียบกับดักเหล็ก (Trap Catch)');
          this.emitLoudNoise(trap.position.x, 1.5, trap.position.z, `${surv.name} เหยียบกับดักหมี!`, true);
          this.onToast(`🪤 SNAP! ${surv.name} เหยียบกับดักเหล็กของ The Ironjaw!`, 3.0);
          return;
        }
      }

      // Check Escape through an Open Exit Gate!
      if (this.gatesPowered) {
        for (const gate of this.map.exitGates) {
          if (gate.state !== 'open') continue;
          const dx = Math.abs(surv.position.x - gate.mesh.position.x);
          const dz = Math.abs(surv.position.z - gate.mesh.position.z);
          const isSideGate = Math.abs(Math.sin(gate.rotationY)) > 0.5;
          if (dx < (isSideGate ? 1.65 : 2.55) && dz < (isSideGate ? 2.55 : 1.65)) {
            surv.velocity.set(0, 0, 0);
            surv.health = 'escaped';
            if (isLocal) this.awardBP('survival', 5000, 'หลบหนีผ่าน Exit Gate สำเร็จ!');
            this.audio.playGeneratorComplete({ x: gate.mesh.position.x, y: 2.0, z: gate.mesh.position.z });
            this.onToast(`🏃‍♂️ ${surv.name} หลบหนีออกจากแผนที่สำเร็จ!`, 3.2);
            return;
          }
        }
      }
    }

    // Drive authentic animation state
    if (surv.health === 'injured') {
      if (surv.stance === 'sprint') surv.setAnimState('injured_run');
      else if (surv.stance === 'walk') surv.setAnimState('injured_walk');
      else if (surv.stance === 'crouch') surv.setAnimState(effectivelyMoving ? 'crouch_walk' : 'crouch_idle');
      else surv.setAnimState('injured_idle');
    } else {
      if (surv.stance === 'sprint') surv.setAnimState('run');
      else if (surv.stance === 'walk') surv.setAnimState('walk');
      else if (surv.stance === 'crouch') surv.setAnimState(effectivelyMoving ? 'crouch_walk' : 'crouch_idle');
      else surv.setAnimState('idle');
    }
  }

  private trySurvivorPrimaryInteract(dt: number, surv: CharacterActor, isLocal: boolean): boolean {
    // 0. Jump into open Hatch immediately!
    if (this.trySurvivorHatchEscape(surv)) {
      return true;
    }

    // 0.5. Free a teammate trapped in The Trapper's Bear Trap!
    for (const ally of this.survivors) {
      if (ally.id === surv.id || !ally.trappedInId) continue;
      const d = Math.hypot(surv.position.x - ally.position.x, surv.position.z - ally.position.z);
      if (d <= 2.15) {
        const trap = this.bearTraps.find((t) => t.id === ally.trappedInId);
        if (trap && trap.state === 'trapped') {
          trap.escapeProgress += dt / 1.8;
          surv.activityLabel = 'ช่วยเพื่อนจากกับดัก';
          surv.setAnimState('heal');
          if (isLocal) {
            this.localActiveAction = { label: `🪤 กำลังแงะกับดักช่วย ${ally.name}`, progress: Math.min(1, trap.escapeProgress) };
          }
          if (trap.escapeProgress >= 1) {
            trap.state = 'disarmed';
            trap.trappedSurvivorId = null;
            trap.escapeProgress = 0;
            ally.trappedInId = null;
            this.audio.playBearTrapSet(0.9);
            if (isLocal) {
              this.awardBP('altruism', 500, 'ช่วยเพื่อนออกจากกับดักเหล็ก');
              this.recordTutorialProgress('altruism', 1);
            }
            this.onToast(`🤝 ${surv.name} แงะกับดักหมีช่วย ${ally.name} สำเร็จ!`, 2.6);
          }
          return true;
        }
      }
    }

    // 0.8. Disarm an armed Bear Trap safely!
    for (const trap of this.bearTraps) {
      if (trap.state !== 'armed') continue;
      const d = Math.hypot(surv.position.x - trap.position.x, surv.position.z - trap.position.z);
      if (d <= 1.85 && d > 0.72) {
        trap.disarmProgress = Math.min(1, trap.disarmProgress + dt / 2.2);
        surv.activityLabel = 'ปลดกับดักหมี';
        surv.setAnimState('search_chest');
        surv.facingYaw = Math.atan2(trap.position.x - surv.position.x, trap.position.z - surv.position.z);
        if (isLocal) {
          this.localActiveAction = { label: '🔧 กำลังปลดชนวนกับดักหมี (Disarm)...', progress: trap.disarmProgress };
        }
        if (trap.disarmProgress >= 1) {
          trap.state = 'disarmed';
          trap.disarmProgress = 0;
          this.audio.playBearTrapSet(0.9);
          if (isLocal) this.awardBP('boldness', 300, 'ปลดชนวนกับดักเหล็ก (Disarm)');
          this.emitLoudNoise(trap.position.x, 0.9, trap.position.z, 'กับดักหมีถูกปลดชนวน!', false);
          this.onToast(`🔧 ${surv.name} ปลดชนวนกับดักหมีสำเร็จ!`, 2.4);
        }
        return true;
      }
    }

    // 1. Unhook a hooked teammate (cannot rescue once Stage 3 Entity Ascension has begun!)
    for (const ally of this.survivors) {
      if (ally.id === surv.id || ally.health !== 'hooked' || ally.sacrificeTimer > 0) continue;
      const d = Math.hypot(surv.position.x - ally.position.x, surv.position.z - ally.position.z);
      if (d <= 2.2) {
        surv.startActionLock('unhook', ally.id, GAME_CONFIG.UNHOOK_DURATION);
        surv.velocity.set(0, 0, 0);
        surv.facingYaw = Math.atan2(ally.position.x - surv.position.x, ally.position.z - surv.position.z);
        surv.activityLabel = 'ช่วยเพื่อน';
        surv.setAnimState('heal');
        if (isLocal) {
          this.localActiveAction = { label: `กำลังช่วย ${ally.name} ลงจากตะขอ...`, progress: 0.5 };
        }
        return true;
      }
    }

    // 2. Heal an Injured or Dying teammate
    for (const ally of this.survivors) {
      if (ally.id === surv.id) continue;
      if (ally.health !== 'injured' && !(ally.health === 'dying' && !ally.carriedByKiller)) continue;
      const d = Math.hypot(surv.position.x - ally.position.x, surv.position.z - ally.position.z);
      if (d <= 2.0) {
        surv.activityLabel = 'รักษาเพื่อน';
        surv.setAnimState('heal');
        surv.facingYaw = Math.atan2(ally.position.x - surv.position.x, ally.position.z - surv.position.z);
        ally.beingHealedThisTick = true;

        if (ally.health === 'dying') {
          ally.recoverProgress += dt / 8.0; // Fast pick-up from Dying using existing recover progress
          if (isLocal) {
            this.localHealingTargetId = ally.id;
            this.localActiveAction = { label: `กำลังพยุง ${ally.name} ลุกขึ้น`, progress: Math.min(1, ally.recoverProgress) };
          }
          if (ally.recoverProgress >= 1) {
            ally.health = 'injured';
            ally.recoverProgress = 0;
            ally.healProgress = 0;
            if (isLocal) {
              this.awardBP('altruism', 400, 'พยุงเพื่อนลุกขึ้น');
              this.recordTutorialProgress('altruism', 1);
            }
            this.onToast(`💚 ${surv.name} ช่วยพยุง ${ally.name} ลุกขึ้นแล้ว!`, 2.4);
          }
        } else {
          const medkitBonus = surv.equippedItem === 'medkit' && surv.itemCharges > 0 ? 1.45 : 1.0;
          const mangledPenalty = ally.mangledTimer > 0 ? 0.75 : 1.0;
          if (medkitBonus > 1) {
            surv.itemCharges = Math.max(0, surv.itemCharges - dt * 1.1);
            if (surv.itemCharges <= 0) {
              if (isLocal) this.localItemDepleted = true;
              surv.equipItem('none');
            }
          }
          ally.healProgress += (dt / GAME_CONFIG.HEAL_DURATION) * medkitBonus * mangledPenalty;
          if (isLocal) {
            this.localHealingTargetId = ally.id;
            this.localActiveAction = {
              label: `กำลังรักษา ${ally.name}${medkitBonus > 1 ? ' (Med-Kit +45%)' : ''}${mangledPenalty < 1 ? ' (Mangled)' : ''}`,
              progress: Math.min(1, ally.healProgress),
            };
          }
          if (ally.healProgress >= 1) {
            ally.health = 'healthy';
            ally.healProgress = 0;
            ally.selfHealProgress = 0;
            ally.mangledTimer = 0;
            if (isLocal) {
              this.awardBP('altruism', 600, 'รักษาเพื่อนหายบาดเจ็บ (Heal)');
              this.recordTutorialProgress('altruism', 1);
            }
            this.onToast(`💚 ${surv.name} รักษา ${ally.name} หายบาดเจ็บแล้ว!`, 2.4);
          }
        }
        return true;
      }
    }

    // 3. Repair nearest incomplete Generator (Toolbox grants +50% speed!)
    for (const gen of this.map.generators) {
      if (gen.state !== 'incomplete') continue;
      const d = Math.hypot(surv.position.x - gen.position.x, surv.position.z - gen.position.z);
      if (d <= 2.3) {
        // Conspicuous action cancels basekit Unhook Endurance (authentic DBD rule)
        if (surv.enduranceTimer > 0.6) surv.enduranceTimer = 0;
        gen.regressing = false;
        gen.activeRepairers = (gen.activeRepairers ?? 0) + 1;
        const coopMult = gen.activeRepairers >= 3 ? 0.75 : gen.activeRepairers === 2 ? 0.85 : 1.0;
        const hasToolbox = surv.equippedItem === 'toolbox' && surv.itemCharges > 0;
        const toolboxMult = hasToolbox ? 1.5 : 1.0;
        if (hasToolbox) {
          surv.itemCharges = Math.max(0, surv.itemCharges - dt * 1.15);
          if (surv.itemCharges <= 0) {
            surv.equipItem('none');
            if (isLocal) this.onToast('🧰 กล่องเครื่องมือ (Toolbox) หมดพลังงานแล้ว', 1.8);
          }
        }
        const repairDelta = (dt / this.settings.genRepairSeconds) * coopMult * toolboxMult;
        gen.progress = Math.min(1, gen.progress + repairDelta);
        surv.activityLabel = 'ซ่อมไฟ';
        surv.setAnimState('repair');
        surv.facingYaw = Math.atan2(gen.position.x - surv.position.x, gen.position.z - surv.position.z);

        if (isLocal) {
          this.localRepairingGenId = gen.id;
          this.bpRepairProgressBucket += repairDelta;
          this.recordTutorialProgress('gen_progress', repairDelta * 100);
          if (this.bpRepairProgressBucket >= 0.08) {
            this.bpRepairProgressBucket -= 0.08;
            this.awardBP('objectives', 160, 'ซ่อม Generator');
          }
          this.localActiveAction = {
            label: `กำลังซ่อม ${gen.labelTh}${hasToolbox ? ' (Toolbox +50%)' : ''}`,
            progress: gen.progress,
          };
        }

        if (gen.progress >= 1) {
          this.completeGenerator(gen);
        }
        return true;
      }
    }

    // 3.5. Unlock Closed Hatch with Skeleton Key!
    if (
      this.activeHatch &&
      this.activeHatch.state === 'closed' &&
      surv.equippedItem === 'key' &&
      surv.itemCharges > 0
    ) {
      const dH = Math.hypot(surv.position.x - this.activeHatch.position.x, surv.position.z - this.activeHatch.position.z);
      if (dH <= GAME_CONFIG.HATCH_INTERACT_RANGE) {
        return this.channelKeyUnlockHatch(dt, surv, isLocal);
      }
    }

    // 4. Open Powered Exit Gate Switch
    if (this.gatesPowered) {
      for (const gate of this.map.exitGates) {
        if (gate.state !== 'powered') continue;
        const d = Math.hypot(surv.position.x - gate.switchPosition.x, surv.position.z - gate.switchPosition.z);
        if (d <= 2.35) {
          gate.progress = Math.min(1, gate.progress + dt / GAME_CONFIG.EXIT_GATE_OPEN_SECONDS);
          surv.activityLabel = 'เปิดประตู';
          surv.setAnimState('gate_switch');
          surv.facingYaw = Math.atan2(gate.switchPosition.x - surv.position.x, gate.switchPosition.z - surv.position.z);
          if (isLocal) {
            this.localActiveAction = { label: `กำลังเปิด ${gate.labelTh}`, progress: gate.progress };
          }
          if (gate.progress >= 1) {
            if (isLocal) this.awardBP('objectives', 1250, 'เปิดประตู Exit Gate');
            this.openExitGate(gate);
          }
          return true;
        }
      }
    }

    // 5. Search Supply Chest for Random Survivor Item (Med-Kit / Flashlight / Toolbox / Map / Key)
    for (const chest of this.map.chests) {
      if (chest.state !== 'closed') continue;
      const d = Math.hypot(surv.position.x - chest.position.x, surv.position.z - chest.position.z);
      if (d <= 2.05) {
        chest.searchProgress = Math.min(1, (chest.searchProgress ?? 0) + dt / 3.8);
        surv.activityLabel = 'ค้นกล่อง';
        surv.setAnimState('search_chest');
        surv.facingYaw = Math.atan2(chest.position.x - surv.position.x, chest.position.z - surv.position.z);
        if (isLocal) {
          this.localActiveAction = { label: `กำลังค้นหาไอเทมใน ${chest.labelTh}`, progress: chest.searchProgress };
        }
        if (chest.searchProgress >= 1) {
          chest.state = 'opened';
          const lootId = pickRandomChestItem();
          const def = ITEM_BY_ID[lootId];
          surv.equipItem(lootId);
          this.audio.playChestOpen();
          if (isLocal) this.awardBP('objectives', 250, 'ค้นกล่อง Chest');
          this.onToast(`📦 ${surv.name} ค้นกล่องพบ ${def.icon} ${def.nameTh} (${def.nameEn})!`, 3.2);
        }
        return true;
      }
    }

    return false;
  }

  /**
   * Handles Active Item Use (Right-Click / Key F) for all 5 Survivor Items!
   * Returns true if the item usage freezes movement (Self-Heal, Sabotage, Key Unlock);
   * returns false for movable channeling (Flashlight aim, Map aura, Key aura).
   */
  private trySurvivorUseItem(dt: number, surv: CharacterActor, isLocal: boolean): boolean {
    const item = surv.equippedItem;
    if (isLocal) {
      this.recordTutorialProgress('use_item_or_perk', 1);
    }

    // 1. Med-Kit: Self-Heal while Injured
    if (item === 'medkit' && surv.health === 'injured') {
      surv.beingHealedThisTick = true;
      const mangledPenalty = surv.mangledTimer > 0 ? 0.75 : 1.0;
      surv.selfHealProgress += (dt / 15.0) * mangledPenalty;
      surv.itemCharges = Math.max(0, surv.itemCharges - dt * 1.45);
      surv.velocity.set(0, 0, 0);
      surv.speed = 0;
      surv.activityLabel = 'รักษาตัวเอง';
      surv.setAnimState('self_heal');
      if (isLocal) {
        this.localActiveAction = {
          label: `🩹 รักษาตัวเองด้วย Med-Kit${mangledPenalty < 1 ? ' (Mangled)' : ''}`,
          progress: Math.min(1, surv.selfHealProgress),
        };
      }
      if (surv.selfHealProgress >= 1) {
        surv.health = 'healthy';
        surv.selfHealProgress = 0;
        surv.healProgress = 0;
        surv.mangledTimer = 0;
        if (isLocal) this.awardBP('survival', 400, 'รักษาตัวเองด้วย Med-Kit');
        this.onToast(`🩹 ${surv.name} รักษาตัวเองด้วย Med-Kit สำเร็จ!`, 2.4);
      }
      if (surv.itemCharges <= 0) {
        if (isLocal) this.localItemDepleted = true;
        surv.equipItem('none');
      }
      return true;
    }

    // 2. Toolbox: Sabotage nearby ready Sacrificial Hook (disables Hook for 30s!)
    if (item === 'toolbox') {
      for (const hook of this.map.hooks) {
        if (hook.state !== 'ready') continue;
        const d = Math.hypot(surv.position.x - hook.position.x, surv.position.z - hook.position.z);
        if (d <= 2.2) {
          hook.sabotageProgress = Math.min(1, (hook.sabotageProgress ?? 0) + dt / 2.8);
          surv.itemCharges = Math.max(0, surv.itemCharges - dt * 2.2);
          surv.velocity.set(0, 0, 0);
          surv.speed = 0;
          surv.activityLabel = 'พังตะขอ';
          surv.setAnimState('repair');
          surv.facingYaw = Math.atan2(hook.position.x - surv.position.x, hook.position.z - surv.position.z);
          if (isLocal) {
            this.localActiveAction = { label: `🧰 กำลังทำลาย ${hook.labelTh} (Sabotage)`, progress: hook.sabotageProgress };
          }
          if (hook.sabotageProgress >= 1) {
            hook.state = 'sabotaged';
            hook.sabotageTimer = 30;
            hook.sabotageProgress = 0;
            hook.mesh.rotation.z = 0.72;
            hook.lanternLight.intensity = 0;
            this.vfx.spawnGeneratorSparks(hook.position.x, 1.4, hook.position.z, 12, false);
            this.audio.playHookSabotage({ x: hook.position.x, y: 1.5, z: hook.position.z });
            if (isLocal) this.awardBP('boldness', 500, 'ทำลายตะขอ (Hook Sabotage)');
            this.emitLoudNoise(hook.position.x, 2.0, hook.position.z, 'ตะขอถูกทำลาย (Sabotage)!', true);
            this.onToast(`🧰 ${surv.name} ทำลาย ${hook.labelTh} สำเร็จ! (ใช้ไม่ได้ 30 วินาที)`, 2.8);
          }
          if (surv.itemCharges <= 0) surv.equipItem('none');
          return true;
        }
      }
      return false;
    }

    // 3. Key: Unlock Closed Hatch OR Read Killer Aura within 24m
    if (item === 'key') {
      if (this.activeHatch && this.activeHatch.state === 'closed') {
        const dH = Math.hypot(surv.position.x - this.activeHatch.position.x, surv.position.z - this.activeHatch.position.z);
        if (dH <= GAME_CONFIG.HATCH_INTERACT_RANGE) {
          return this.channelKeyUnlockHatch(dt, surv, isLocal);
        }
      }
      surv.keyChanneling = true;
      surv.itemCharges = Math.max(0, surv.itemCharges - dt);
      if (surv.itemCharges <= 0) surv.equipItem('none');
      return false;
    }

    // 4. Map: Reveal Generators, Exit Gates & Hatch Auras across entire map!
    if (item === 'map') {
      surv.mapChanneling = true;
      surv.itemCharges = Math.max(0, surv.itemCharges - dt);
      if (surv.itemCharges <= 0) surv.equipItem('none');
      return false;
    }

    // 5. Flashlight: Project 3D beam & Blind Killer (+ Flashlight Save if carrying!)
    if (item === 'flashlight') {
      surv.flashlightActive = true;
      surv.flashlightAimYaw = isLocal ? surv.yaw + Math.PI : surv.facingYaw;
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
        // Killer must be roughly facing toward the Flashlight beam
        const facingDot = (-toKX * killerFwdX - toKZ * killerFwdZ) / dK;
        const los = this.collision.hasVisionLineOfSight(surv.position.x, surv.position.z, this.killer.position.x, this.killer.position.z);

        if (beamDot > 0.84 && facingDot > 0.25 && los) {
          this.killer.blindProgress = Math.min(1, this.killer.blindProgress + dt / 1.25);
          if (isLocal) {
            this.localActiveAction = { label: '🔦 กำลังส่องตา Killer (Blinding...)', progress: this.killer.blindProgress };
          }
          if (this.killer.blindProgress >= 1) {
            this.killer.blindProgress = 0;
            this.killer.blindTimer = 2.2;
            this.audio.playFlashlightBlind();

            // FLASHLIGHT SAVE if Killer is carrying a Survivor!
            if (this.killer.carryingSurvivorId) {
              const saved = this.survivors.find((s) => s.id === this.killer.carryingSurvivorId);
              if (saved) {
                saved.carriedByKiller = false;
                saved.health = 'injured';
                saved.position.y = 0;
                this.collision.resolveMovement(saved.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
                saved.hitSpeedBoostTimer = 1.6;
                if (isLocal) this.awardBP('altruism', 1000, 'Flashlight Save ช่วยเพื่อน!');
                this.onToast(`🔦⚡ FLASHLIGHT SAVE! ${surv.name} ส่องไฟฉายช่วย ${saved.name} หลุดจาก Killer!`, 3.6);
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
              // Authentic DBD Lightburn: burning Cloaked/Uncloaking Wraith rips him out of Cloak with stagger!
              this.killer.isCloaked = false;
              this.killer.cloakChannelTarget = null;
              this.killer.cloakChannelProgress = 0;
              this.killer.setCloakOpacity(1.0);
              this.killer.stunTimer = Math.max(this.killer.stunTimer, WRAITH_POWER_CONFIG.LIGHTBURN_STUN_SECONDS);
              this.vfx.spawnCloakSmoke(this.killer.position.x, 0.9, this.killer.position.z, true, 18);
              if (isLocal) this.awardBP('boldness', 650, 'Lightburn เผาผีล่องหน!');
              this.onToast(`🔦🔥 LIGHTBURN! ${surv.name} ส่องไฟฉายกระชาก The Phantom ออกจากสถานะล่องหน!`, 3.0);
            } else {
              if (isLocal) this.awardBP('boldness', 400, 'ส่องไฟฉายตาบอด (Killer Blind)');
              this.onToast(`🔦 KILLER BLINDED! ${surv.name} ส่องไฟฉายทำให้ Killer ตาบอดชั่วคราว!`, 2.6);
            }
          }
        }
      }

      if (surv.itemCharges <= 0) {
        if (isLocal) this.localItemDepleted = true;
        surv.equipItem('none');
      }
      return false;
    }

    return false;
  }

  private channelKeyUnlockHatch(dt: number, surv: CharacterActor, isLocal: boolean): boolean {
    if (!this.activeHatch) return false;
    surv.keyUnlockProgress = Math.min(1, surv.keyUnlockProgress + dt / 2.2);
    surv.velocity.set(0, 0, 0);
    surv.speed = 0;
    surv.activityLabel = 'ไขเปิด Hatch';
    surv.setAnimState('search_chest');
    if (isLocal) {
      this.localActiveAction = { label: '🗝️ กำลังใช้กุญแจผีไขเปิด Hatch...', progress: surv.keyUnlockProgress };
    }
    if (surv.keyUnlockProgress >= 1) {
      surv.keyUnlockProgress = 0;
      this.activeHatch.state = 'open';
      surv.equipItem('none'); // Consumes Key on Hatch unlock
      this.audio.playSelfUnhookSuccess();
      this.onToast(`🗝️ ${surv.name} ใช้กุญแจผีไขเปิด Hatch ที่ถูกปิดได้สำเร็จ! รีบกระโดดลงไปเลย!`, 3.6);
    }
    return true;
  }

  private trySurvivorSecondaryAction(surv: CharacterActor, sprintHeld = false): boolean {
    if (surv.health !== 'healthy' && surv.health !== 'injured') return false;

    // Exit Locker if currently inside (and not mid-animation!)
    if (surv.insideLockerId) {
      if (surv.lockerTransition) return true;
      this.startExitLocker(surv, sprintHeld);
      return true;
    }

    // 1. Pallet Drop or Pallet Vault
    for (const pal of this.map.pallets) {
      const d = Math.hypot(surv.position.x - pal.position.x, surv.position.z - pal.position.z);
      if (d > 2.05) continue;

      if (pal.state === 'up') {
        this.dropPallet(pal, surv);
        return true;
      }
      if (pal.state === 'dropped') {
        this.startVaultAcross(surv, pal.position, pal.rotationY, surv.stance === 'sprint', pal.id);
        return true;
      }
    }

    // 2. Window Vault (with Entity Blocker after 3 vaults in Chase!)
    for (const win of this.map.windows) {
      if (win.state !== 'open') continue;
      const d = Math.hypot(surv.position.x - win.position.x, surv.position.z - win.position.z);
      if (d > 1.75) continue;

      const isFast = surv.stance === 'sprint';
      this.startVaultAcross(surv, win.position, win.rotationY, isFast, win.id);

      if (surv.inChase) {
        const count = (surv.chaseWindowVaults.get(win.id) ?? 0) + 1;
        surv.chaseWindowVaults.set(win.id, count);
        if (count >= GAME_CONFIG.WINDOW_MAX_CHASE_VAULTS) {
          win.state = 'blocked';
          win.blockedTimer = GAME_CONFIG.WINDOW_BLOCK_DURATION;
          this.onToast('🕸️ The Eclipse ล็อกหน้าต่างชั่วคราว (กระโดดซ้ำครบ 3 ครั้งระหว่างไล่ล่า)', 2.5);
        }
      }
      if (isFast) {
        this.emitLoudNoise(win.position.x, 1.4, win.position.z, 'กระโดดหน้าต่างเร็ว (Fast Vault)', false);
      }
      return true;
    }

    // 3. Enter Locker (Front-side only! Slow stealth vs Fast loud slam + Occupied door rattle!)
    for (const lock of this.map.lockers) {
      if (!isInFrontOfLocker(surv.position.x, surv.position.z, lock, GAME_CONFIG.LOCKER_INTERACT_RANGE)) continue;

      if (lock.state !== 'empty') {
        triggerLockerDoorAnim(lock, 'rattle', 0.45);
        this.audio.playLockerDoor('rattle', { x: lock.position.x, y: 1.2, z: lock.position.z });
        if (surv.id === this.localActor.id) {
          this.onToast('🚪 มีเพื่อนซ่อนอยู่ในตู้นี้อยู่แล้ว!', 1.9);
        }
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
      surv.lockerAction = 'entering';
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

      this.audio.playLockerDoor(fast ? 'fast' : 'slow', { x: lock.position.x, y: 1.2, z: lock.position.z });
      if (fast) {
        this.emitLoudNoise(lock.position.x, 1.4, lock.position.z, '💥 พุ่งเข้าตู้เสียงดัง (Rushed Locker)', false);
      }
      if (surv.id === this.localActor.id) {
        this.localActor.yaw = outYaw + Math.PI;
        this.localActor.pitch = -0.08;
        this.onToast(
          fast
            ? '💥 พุ่งซ่อนในตู้ Locker! (เสียงดังแจ้ง Killer • ออร่าถูกซ่อน • ตาบอดในตู้)'
            : '🚪 ค่อยๆ ซ่อนตัวในตู้ Locker แล้ว (เงียบ • ซ่อนออร่า • กด Space ออกช้า / Shift+Space พุ่งออก)',
          2.6,
        );
      }
      return true;
    }

    return false;
  }

  private startExitLocker(surv: CharacterActor, fast: boolean): void {
    const lock = this.map.lockers.find((l) => l.id === surv.insideLockerId);
    if (!lock) {
      surv.insideLockerId = null;
      surv.lockerTransition = null;
      surv.lockerAction = 'none';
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
    surv.lockerAction = 'exiting';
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

    this.audio.playLockerDoor(fast ? 'fast' : 'slow', { x: lock.position.x, y: 1.2, z: lock.position.z });
    if (fast) {
      this.emitLoudNoise(lock.position.x, 1.4, lock.position.z, '💥 พุ่งออกจากตู้เสียงดัง (Rushed Exit)', false);
    }
  }

  private dropPallet(pal: PalletEntity, dropper: CharacterActor): void {
    pal.state = 'dropped';
    dropper.triggerPalletDropAnim();
    dropper.facingYaw = Math.atan2(pal.position.x - dropper.position.x, pal.position.z - dropper.position.z);
    if (pal.colliderId) {
      this.collision.setBoxEnabled(pal.colliderId, true);
    }

    // Check Pallet Stun on Killer!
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

      // Push Killer cleanly out along the Pallet's open lane normal (never into flanking crates/walls!)
      const laneNormal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), pal.rotationY);
      const relX = this.killer.position.x - pal.position.x;
      const relZ = this.killer.position.z - pal.position.z;
      const side = relX * laneNormal.x + relZ * laneNormal.z >= 0 ? 1 : -1;
      this.killer.position.x = pal.position.x + laneNormal.x * side * 1.55;
      this.killer.position.z = pal.position.z + laneNormal.z * side * 1.55;
      this.collision.resolveMovement(this.killer.position, GAME_CONFIG.KILLER_RADIUS, GAME_CONFIG.KILLER_HEIGHT);
      this.vfx.spawnWoodSplinters(pal.position.x, 0.9, pal.position.z, 10);

      // PALLET SAVE if Killer was carrying a Survivor!
      if (this.killer.carryingSurvivorId) {
        const saved = this.survivors.find((s) => s.id === this.killer.carryingSurvivorId);
        if (saved) {
          saved.carriedByKiller = false;
          saved.health = 'injured';
          saved.position.y = 0;
          this.collision.resolveMovement(saved.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
          saved.hitSpeedBoostTimer = 1.5;
          if (dropper.id === this.localActor.id) {
            this.awardBP('altruism', 1000, 'Pallet Save ช่วยเพื่อน!');
          }
          this.onToast(`⚡ PALLET SAVE! ${dropper.name} ทุบ Pallet ช่วย ${saved.name} หลุดจาก Killer!`, 3.2);
        }
        this.killer.carryingSurvivorId = null;
      } else {
        if (dropper.id === this.localActor.id) {
          this.awardBP('boldness', 1000, 'Pallet Stun!');
        }
        this.onToast(`💥 PALLET STUN! ${dropper.name} ทำ Killer มึนงง`, 2.4);
      }

      if (dropper.id === this.localActor.id) {
        this.recordTutorialProgress('drop_pallet', 1);
      }
      this.audio.playPalletSlam(true, { x: pal.position.x, y: 0.9, z: pal.position.z });
    } else {
      if (dropper.id === this.localActor.id) {
        this.awardBP('boldness', 200, 'ทิ้ง Pallet ขวางทาง');
        this.recordTutorialProgress('drop_pallet', 1);
      }
      this.audio.playPalletSlam(false, { x: pal.position.x, y: 0.7, z: pal.position.z });
    }

    this.emitLoudNoise(pal.position.x, 1.2, pal.position.z, 'ทิ้ง Pallet', false);
  }

  private startVaultAcross(
    actor: CharacterActor,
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
    actor.vaultMotion = {
      startPos,
      endPos,
      elapsed: 0,
      duration,
      windowId: obstacleId,
    };
    this.audio.playVaultScuff(fast, { x: obstaclePos.x, y: 1.0, z: obstaclePos.z });

    if (actor.role === 'survivor' && actor.id === this.localActor.id) {
      if (obstacleId.startsWith('window_')) {
        this.recordTutorialProgress('vault_window', 1);
      }
      if (fast) {
        this.awardBP('boldness', 150, 'Fast Vault กระโดดเร็ว');
      }
    }

    // Survivor Perk: Lithe grants 150% speed for 3s after Fast Vault when not Exhausted!
    if (actor.role === 'survivor' && fast && actor.hasPerk('lithe') && actor.exhaustedTimer <= 0) {
      actor.sprintBoostTimer = 3.0;
      actor.exhaustedTimer = this.getExhaustedDuration('lithe');
      if (actor.id === this.localActor.id) {
        this.audio.playSprintBurstWhoosh();
        this.recordTutorialProgress('use_item_or_perk', 1);
        this.onToast('💨 FLEETFOOT! ความเร็ว 150% หลังกระโดดข้ามสิ่งกีดขวาง 3 วิ', 2.0);
      }
    }
  }

  private applyKillerIntent(dt: number, killer: CharacterActor, intent: BotIntent, isLocal: boolean): void {
    if (killer.stunTimer > 0) {
      killer.velocity.set(0, 0, 0);
      killer.speed = 0;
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
      if (this.blinkReticle) this.blinkReticle.group.visible = false;
      killer.setAnimState('stun');
      if (isLocal) {
        this.localActiveAction = {
          label: 'มึนงง (Stunned)',
          progress: 1 - killer.stunTimer / GAME_CONFIG.PALLET_STUN_DURATION,
        };
      }
      return;
    }

    if (killer.chainsawBumpTimer > 0) {
      const bumpMoving = Math.hypot(intent.moveX, intent.moveZ) > 0.05;
      const bumpSpd = bumpMoving ? HILLBILLY_POWER_CONFIG.BUMP_MOVE_SPEED : 0;
      killer.stepVelocityInertia(
        bumpMoving ? intent.moveX * bumpSpd : 0,
        bumpMoving ? intent.moveZ * bumpSpd : 0,
        dt,
        10,
        16,
      );
      killer.speed = Math.hypot(killer.velocity.x, killer.velocity.z);
      if (killer.speed > 0.04) {
        killer.position.x += killer.velocity.x * dt;
        killer.position.z += killer.velocity.z * dt;
        this.collision.resolveMovement(killer.position, GAME_CONFIG.KILLER_RADIUS, GAME_CONFIG.KILLER_HEIGHT);
      }
      if (isLocal) killer.facingYaw = killer.yaw + Math.PI;
      killer.setAnimState('stun');
      if (isLocal) {
        this.localActiveAction = {
          label: `💥 เลื่อยยนต์ชนสิ่งกีดขวาง! (Chainsaw Bump • ${killer.chainsawBumpTimer.toFixed(1)}s)`,
          progress: 1 - killer.chainsawBumpTimer / Math.max(0.5, killer.chainsawBumpDuration),
        };
      }
      return;
    }

    if (killer.actionLockTimer > 0) {
      killer.velocity.set(0, 0, 0);
      killer.speed = 0;
      const labelMap: Record<CharacterActor['actionLockKind'], string> = {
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
      const lockProgress = Math.max(0, Math.min(1, 1 - killer.actionLockTimer / Math.max(0.1, killer.actionLockTotalDuration)));
      if (isLocal && labelMap[killer.actionLockKind]) {
        this.localActiveAction = { label: labelMap[killer.actionLockKind], progress: lockProgress };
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

    // 0. PHASE 6: AUTHENTIC DBD KILLER POWERS & INTER-USE COOLDOWN CONSTRAINTS
    let powerSpeedOverride: number | null = null;
    let powerBlocksAttack = false;
    const distToLocal = Math.hypot(
      killer.position.x - this.localActor.position.x,
      killer.position.z - this.localActor.position.z,
    );
    const killerAudioAtten = isLocal ? 1 : Math.max(0.08, 1 - distToLocal / 34);

    // Universal post-power / put-away / recovery lock (blocks M1, re-cast & applies DBD recovery slow!)
    const activePowerCd = killer.powerCooldownTimer > 0 ? killer.powerCooldownKind : 'none';
    if (activePowerCd !== 'none') {
      if (powerCooldownBlocksAttack(activePowerCd)) {
        powerBlocksAttack = true;
      }
      const cdMoveSpeed = getPowerCooldownMoveSpeed(activePowerCd);
      if (cdMoveSpeed !== null) {
        powerSpeedOverride = cdMoveSpeed;
      }
      if (isLocal && activePowerCd !== 'bell_cooldown') {
        this.localActiveAction = {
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
      // === 1. THE TRAPPER (The Ironjaw): 2.0s Set / Reset-In-Place, Spacing Limits, +7.5% Haste & Self-Trap Risk ===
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
            const aimYaw = isLocal ? killer.yaw + Math.PI : killer.facingYaw;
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
              if (isLocal && this.trapBlockToastTimer <= 0) {
                this.trapBlockToastTimer = 1.6;
                this.onToast(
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
            killer.velocity.set(0, 0, 0);
            killer.speed = 0;
            killer.stance = 'idle';
            killer.setAnimState('power_charge');
            if (isLocal) {
              killer.facingYaw = killer.yaw + Math.PI;
              this.localActiveAction = {
                label: nearbyDisarmed
                  ? '🪤 กำลังตั้งกับดักบนพื้นใหม่ (Resetting Trap • 2.0s)...'
                  : `🪤 กำลังวางกับดักเหล็ก (2.0s) — เหลือ ${killer.trapsCarried}/${TRAPPER_POWER_CONFIG.MAX_CARRIED}`,
                progress: killer.trapPlaceProgress,
              };
            }
            if (killer.trapPlaceProgress >= 1) {
              killer.trapPlaceProgress = 0;
              const trapToArm = nearbyDisarmed ?? this.bearTraps.find((t) => t.state === 'carried');
              if (trapToArm) {
                if (!nearbyDisarmed) {
                  trapToArm.position.set(targetPos.x, 0, targetPos.z);
                  trapToArm.mesh.position.set(targetPos.x, 0, targetPos.z);
                  trapToArm.mesh.visible = true;
                  killer.trapsCarried = Math.max(0, killer.trapsCarried - 1);
                }
                trapToArm.state = 'armed';
                trapToArm.disarmProgress = 0;
                trapToArm.escapeProgress = 0;
                trapToArm.armedGraceTimer = TRAPPER_POWER_CONFIG.SELF_TRAP_GRACE_SECONDS;
                // Authentic DBD: +7.5% Haste for 5s, 0.5s stand-up lock, Bloodlust reset!
                killer.trapperHasteTimer = TRAPPER_POWER_CONFIG.POST_SET_HASTE_DURATION;
                killer.startPowerCooldown('trap_recover', TRAPPER_POWER_CONFIG.POST_SET_COOLDOWN);
                killer.bloodlustTier = 0;
                killer.chaseDuration = 0;
                this.audio.playBearTrapSet(killerAudioAtten, { x: trapToArm.position.x, y: 0.25, z: trapToArm.position.z });
                if (isLocal) {
                  this.awardBP('deviousness', 100, nearbyDisarmed ? 'ตั้งกับดักเหล็กใหม่' : 'วางกับดักเหล็ก (Jaw Snare)');
                  this.recordTutorialProgress('use_killer_power', 1);
                  this.onToast(
                    `🪤 กับดักพร้อมใช้งาน! รับ Haste +7.5% (${TRAPPER_POWER_CONFIG.POST_SET_HASTE_DURATION} วิ) • เหลือในมือ ${killer.trapsCarried}/2`,
                    2.2,
                  );
                }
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

      // === 2. THE WRAITH (The Phantom): 1.5s Cloak (3.68 m/s) vs 3.0s Uncloak (1.6 m/s!), 1.0s Boost (6.9 m/s) & Bell Cooldown ===
      if (killer.killerId === 'wraith') {
        if (intent.useItem && canUsePowerNow && !killer.wraithRequireBellRelease) {
          const want = killer.isCloaked ? 'uncloak' : 'cloak';
          if (killer.cloakChannelTarget !== want) {
            killer.cloakChannelTarget = want;
            killer.cloakChannelProgress = 0;
            this.audio.playWailingBell(
              want === 'uncloak',
              Math.max(0.2, 1 - distToLocal / 38),
              isLocal ? null : { x: killer.position.x, y: 1.6, z: killer.position.z },
            );
            this.vfx.spawnCloakSmoke(killer.position.x, 0.35, killer.position.z, want === 'uncloak', 8);
          }
          const duration = want === 'cloak' ? WRAITH_POWER_CONFIG.CLOAK_DURATION : WRAITH_POWER_CONFIG.UNCLOAK_DURATION;
          killer.cloakChannelProgress = Math.min(1, killer.cloakChannelProgress + dt / duration);
          powerSpeedOverride =
            want === 'cloak' ? WRAITH_POWER_CONFIG.CLOAKING_MOVE_SPEED : WRAITH_POWER_CONFIG.UNCLOAKING_MOVE_SPEED;
          powerBlocksAttack = true;
          this.cloakSmokeTimer -= dt;
          if (this.cloakSmokeTimer <= 0) {
            this.cloakSmokeTimer = 0.14;
            this.vfx.spawnCloakSmoke(killer.position.x, 0.25, killer.position.z, want === 'uncloak', 4);
          }

          if (isLocal) {
            this.localActiveAction = {
              label:
                want === 'cloak'
                  ? '🔔 กำลังสั่นระฆังล่องหน (Cloaking 1.5s • 3.68 m/s)...'
                  : '🔔 กำลังสั่นระฆังปรากฏตัว (Uncloaking 3.0s • เดินช้า 1.6 m/s)...',
              progress: killer.cloakChannelProgress,
            };
          }

          if (killer.cloakChannelProgress >= 1) {
            killer.isCloaked = want === 'cloak';
            killer.cloakChannelProgress = 0;
            killer.cloakChannelTarget = null;
            killer.wraithStillTimer = 0;
            killer.wraithRequireBellRelease = true;
            // Authentic DBD: brief 0.85s Bell Cooldown (prevents spam toggle, still allows immediate M1 lunge!)
            killer.startPowerCooldown('bell_cooldown', WRAITH_POWER_CONFIG.BELL_TRANSITION_COOLDOWN);
            if (isLocal) {
              this.recordTutorialProgress('use_killer_power', 1);
            }
            if (!killer.isCloaked) {
              killer.uncloakBoostTimer = WRAITH_POWER_CONFIG.UNCLOAK_BOOST_DURATION;
              if (isLocal) {
                this.awardBP('deviousness', 150, 'Hollow Bell ปรากฏตัว');
                this.onToast('🔔 ปรากฏตัวแล้ว! รับสปีดพุ่งโจมตี Surprise Lunge (6.9 m/s • 1.0 วิ)!', 2.0);
              }
            } else {
              killer.bloodlustTier = 0;
              killer.chaseDuration = 0;
              if (isLocal) {
                this.awardBP('deviousness', 100, 'Hollow Bell ล่องหน');
                this.onToast('👻 ล่องหนแล้ว (6.0 m/s, ไร้ Terror Radius) • ห้ามฟัน/อุ้ม แต่พังไม้และข้ามหน้าต่างได้!', 2.4);
              }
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
          if (!isLocal) {
            this.cloakSmokeTimer -= dt;
            if (this.cloakSmokeTimer <= 0) {
              this.cloakSmokeTimer = 0.28;
              this.vfx.spawnCloakSmoke(killer.position.x, 0.2, killer.position.z, false, 2);
            }
          }
        } else {
          killer.wraithStillTimer = 0;
          if (killer.uncloakBoostTimer > 0 && powerSpeedOverride === null) {
            powerSpeedOverride = WRAITH_POWER_CONFIG.UNCLOAK_BOOST_SPEED;
          }
        }

        // Authentic DBD Wraith shimmer: nearly invisible (0.05) when standing still Cloaked, 0.15 shimmer when moving!
        const cloakedBaseOp = killer.wraithStillTimer >= WRAITH_POWER_CONFIG.STILL_INVIS_DELAY ? 0.05 : 0.15;
        let targetOpacity = killer.isCloaked ? cloakedBaseOp : 1.0;
        if (killer.cloakChannelTarget === 'cloak') {
          targetOpacity = 1.0 - killer.cloakChannelProgress * (1.0 - 0.15);
        } else if (killer.cloakChannelTarget === 'uncloak') {
          targetOpacity = cloakedBaseOp + killer.cloakChannelProgress * (1.0 - cloakedBaseOp);
        }
        killer.setCloakOpacity(targetOpacity);
      }

      // === 3. THE HUNTRESS (The Woodsman): 1.25s Min Windup, M1 Cancel (1.0s Lock) & 2.0s Post-Throw Lock! ===
      if (killer.killerId === 'huntress') {
        if (killer.hatchetWinding && intent.attack) {
          // Authentic DBD: Left-Click while winding up CANCELS the Hatchet with 1.0s put-away cooldown (no instant M1!)
          killer.hatchetWinding = false;
          killer.hatchetWindup = 0;
          this.hatchetWindupChimed = false;
          killer.hatchetRequireRelease = true;
          killer.hatchetCooldown = HUNTRESS_POWER_CONFIG.CANCEL_PUTAWAY_COOLDOWN;
          killer.startPowerCooldown('hatchet_cancel', HUNTRESS_POWER_CONFIG.CANCEL_PUTAWAY_COOLDOWN);
          powerBlocksAttack = true;
          powerSpeedOverride = HUNTRESS_POWER_CONFIG.WINDUP_MOVE_SPEED;
          if (isLocal) {
            this.onToast('🪓 ยกเลิกง้างขวาน (เก็บขวาน 1.0 วิ — ฟันไม่ได้ชั่วคราว)', 1.6);
          }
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
          if (killer.hatchetWindup >= 0.98 && !this.hatchetWindupChimed) {
            this.hatchetWindupChimed = true;
            if (isLocal) this.audio.playHatchetWindupReady();
          }
          if (isLocal) {
            const readyToThrow = killer.hatchetWindup >= HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC;
            const remainMin = Math.max(
              0,
              (HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC - killer.hatchetWindup) * HUNTRESS_POWER_CONFIG.FULL_WINDUP_SECONDS,
            );
            this.localActiveAction = {
              label:
                killer.hatchetWindup >= 0.98
                  ? `🪓 ขวานชาร์จเต็มแรง 40 m/s! ปล่อยเพื่อขว้าง • คลิกซ้าย: ยกเลิก (${killer.hatchets}/${killer.hatchetMax})`
                  : readyToThrow
                    ? `🪓 พร้อมปาขวาน! ปล่อยเพื่อขว้าง • คลิกซ้าย: ยกเลิก (${killer.hatchets}/${killer.hatchetMax})`
                    : `🪓 กำลังง้างขวาน (พร้อมปาใน ${remainMin.toFixed(1)}s • ${killer.hatchets}/${killer.hatchetMax})...`,
              progress: killer.hatchetWindup,
            };
          }
        } else if (killer.hatchetWinding) {
          if (killer.hatchetWindup >= HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC && killer.hatchets > 0) {
            this.spawnHuntressHatchet(killer, killer.hatchetWindup, isLocal, intent);
            killer.hatchets = Math.max(0, killer.hatchets - 1);
            // Authentic DBD: 2.0s Post-Throw Cooldown blocks M1, next throw, and vault/interact!
            killer.hatchetCooldown = HUNTRESS_POWER_CONFIG.POST_THROW_COOLDOWN;
            killer.startPowerCooldown('hatchet_throw', HUNTRESS_POWER_CONFIG.POST_THROW_COOLDOWN);
            killer.bloodlustTier = 0;
            killer.chaseDuration = 0;
            powerBlocksAttack = true;
            powerSpeedOverride = HUNTRESS_POWER_CONFIG.WINDUP_MOVE_SPEED;
            this.audio.playHatchetThrow(killerAudioAtten, isLocal ? null : { x: killer.position.x, y: 1.6, z: killer.position.z });
            if (isLocal) {
              this.camFeel.triggerHatchetRecoil();
              this.recordTutorialProgress('use_killer_power', 1);
            }
            if (isLocal && killer.hatchets === 0) {
              this.onToast('🪓 ขวานหมดแล้ว! เดินไปที่ตู้ Locker (ออร่าสีฟ้า) แล้วกด [E] เพื่อเติมขวาน (3.0 วิ)', 2.8);
            }
          } else if (killer.hatchetWindup >= 0.08) {
            // Releasing before 1.25s min charge cancels with 1.0s put-away recovery (prevents fake-windup -> instant M1!)
            killer.hatchetCooldown = HUNTRESS_POWER_CONFIG.CANCEL_PUTAWAY_COOLDOWN;
            killer.startPowerCooldown('hatchet_cancel', HUNTRESS_POWER_CONFIG.CANCEL_PUTAWAY_COOLDOWN);
            powerBlocksAttack = true;
            powerSpeedOverride = HUNTRESS_POWER_CONFIG.WINDUP_MOVE_SPEED;
          }
          killer.hatchetWinding = false;
          killer.hatchetWindup = 0;
          this.hatchetWindupChimed = false;
        }
      }

      // === 4. THE HILLBILLY (The Ravager): 2.5s Rev, 0.75s Curve Window -> Lock, Authentic Post-Sprint / Hit / Put-Away Cooldowns! ===
      if (killer.killerId === 'hillbilly') {
        const isOverdrive = killer.overdriveTimer > 0;
        const cdMult = isOverdrive ? HILLBILLY_POWER_CONFIG.OVERDRIVE_COOLDOWN_MULT : 1.0;

        if (killer.chainsawSprinting) {
          killer.chainsawSprintElapsed += dt;
          killer.chainsawOverdriveGraceTimer = HILLBILLY_POWER_CONFIG.OVERDRIVE_DECAY_GRACE;

          if (!intent.useItem) {
            // Authentic DBD: Voluntary Chainsaw Sprint cancel -> 2.5s (2.25s OD) slowed recovery!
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
            const desiredYaw = isLocal
              ? killer.yaw + Math.PI
              : Math.hypot(intent.moveX, intent.moveZ) > 0.05
                ? Math.atan2(intent.moveX, intent.moveZ)
                : killer.chainsawYaw;

            // Authentic DBD Chainsaw Curve Window (first 0.75s high turn rate -> narrow cruise steering lock!)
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

            const stepX = Math.sin(killer.chainsawYaw) * sprintSpeed * dt;
            const stepZ = Math.cos(killer.chainsawYaw) * sprintSpeed * dt;
            const targetX = killer.position.x + stepX;
            const targetZ = killer.position.z + stepZ;

            killer.position.x = targetX;
            killer.position.z = targetZ;
            this.collision.resolveMovement(killer.position, GAME_CONFIG.KILLER_RADIUS, GAME_CONFIG.KILLER_HEIGHT);
            killer.speed = sprintSpeed;
            killer.stance = 'sprint';
            killer.setAnimState('power_sprint');
            this.audio.playChainsawPulse(
              1.0,
              isOverdrive,
              killerAudioAtten,
              isLocal ? null : { x: killer.position.x, y: 1.3, z: killer.position.z },
            );

            if (!isOverdrive) {
              killer.overdriveCharge = Math.min(1, killer.overdriveCharge + dt * HILLBILLY_POWER_CONFIG.OVERDRIVE_SPRINT_GAIN);
              if (killer.overdriveCharge >= 1) {
                killer.overdriveTimer = HILLBILLY_POWER_CONFIG.OVERDRIVE_DURATION;
                this.audio.playOverdriveActivate();
                if (isLocal) {
                  this.onToast('🔥 OVERDRIVE! ชาร์จเร็วขึ้น 20%, คูลดาวน์ลด 10%, พุ่ง 12.2 m/s นาน 20 วิ!', 3.2);
                }
              }
            }

            if (isLocal) {
              const inCurve = killer.chainsawSprintElapsed <= HILLBILLY_POWER_CONFIG.CURVE_WINDOW_SECONDS;
              this.localActiveAction = {
                label: isOverdrive
                  ? `🔥⛓️ OVERDRIVE SPRINT (${sprintSpeed.toFixed(1)} m/s)${inCurve ? ' • CURVE!' : ''}`
                  : `⛓️ CHAINSAW SPRINT (${sprintSpeed.toFixed(1)} m/s)${inCurve ? ' • CURVE!' : ' • ล็อกมุมเลี้ยว'}`,
                progress: 1,
              };
            }

            // A. Check Insta-Down Impact against Survivors! (Special Attack -> 2.7s / 2.43s OD recovery)
            for (const surv of this.survivors) {
              if (surv.health !== 'healthy' && surv.health !== 'injured') continue;
              if (surv.insideLockerId) continue;
              const dS = Math.hypot(surv.position.x - killer.position.x, surv.position.z - killer.position.z);
              if (dS <= 1.32) {
                killer.chainsawSprinting = false;
                killer.chainsawCharge = 0;
                killer.chainsawSprintElapsed = 0;
                killer.attackHitLanded = true;
                killer.startPowerCooldown('chainsaw_hit', HILLBILLY_POWER_CONFIG.HIT_COOLDOWN * cdMult);
                surv.triggerHitFlinch();
                killer.bloodlustTier = 0;
                killer.chaseDuration = 0;
                this.audio.playWeaponSlash(true, { x: surv.position.x, y: 1.2, z: surv.position.z });
                this.vfx.spawnBloodPool(surv.position.x, surv.position.z);
                this.vfx.spawnBloodSpray(surv.position.x, 1.15, surv.position.z, 22);

                if (surv.enduranceTimer > 0 && surv.health === 'injured') {
                  surv.enduranceTimer = 0;
                  surv.hitSpeedBoostTimer = GAME_CONFIG.SURVIVOR_HIT_BOOST_DURATION;
                  this.audio.playDeadHardShield();
                  this.onToast(`🛡️ ENDURANCE! ${surv.name} รอดจากเลื่อยยนต์หวุดหวิด!`, 2.6);
                } else {
                  surv.health = 'dying';
                  surv.recoverProgress = 0;
                  surv.healProgress = 0;
                  surv.selfHealProgress = 0;
                  this.audio.playSurvivorScream(1, { x: surv.position.x, y: 1.4, z: surv.position.z }, false);
                  if (isLocal) {
                    this.awardBP('deviousness', 850, 'Chainsaw Insta-Down!');
                    this.recordTutorialProgress('hit_survivor', 1);
                  }
                  if (this.corruptRemaining > 0) this.unblockCorruptGenerators();
                  this.onToast(`⛓️💥 CHAINSAW INSTA-DOWN! ${surv.name} ถูกเลื่อยยนต์ฟันล้มทันที!`, 3.0);
                }
                return;
              }
            }

            // B. Check Insta-Shred Impact against Dropped Pallets! (2.0s / 1.8s OD recovery)
            for (const pal of this.map.pallets) {
              if (pal.state !== 'dropped') continue;
              const dP = Math.hypot(pal.position.x - killer.position.x, pal.position.z - killer.position.z);
              if (dP <= 1.55) {
                pal.state = 'broken';
                pal.plankGroup.visible = false;
                if (pal.colliderId) this.collision.setBoxEnabled(pal.colliderId, false);
                killer.chainsawSprinting = false;
                killer.chainsawCharge = 0;
                killer.chainsawSprintElapsed = 0;
                killer.bloodlustTier = 0;
                killer.chaseDuration = 0;
                killer.startPowerCooldown('chainsaw_pallet', HILLBILLY_POWER_CONFIG.PALLET_SHRED_COOLDOWN * cdMult);
                this.vfx.spawnWoodSplinters(pal.position.x, 0.75, pal.position.z, 22);
                this.audio.playPalletSlam(true, { x: pal.position.x, y: 0.8, z: pal.position.z });
                if (isLocal) {
                  this.awardBP('deviousness', 250, 'เลื่อยยนต์ตัด Pallet');
                  this.recordTutorialProgress('pressure_object', 1);
                }
                this.onToast(`⛓️💥 เลื่อยยนต์ตัดทำลาย ${pal.labelTh} ขาดกระจุยทันที!`, 2.2);
                return;
              }
            }

            // C. Check Solid Wall / Tree Bump (2.5s / 2.25s OD Tantrum stagger, framerate-independent!)
            const stepDist = sprintSpeed * dt;
            const pushback = Math.hypot(killer.position.x - targetX, killer.position.z - targetZ);
            if (pushback > Math.max(0.015, stepDist * 0.42)) {
              const bumpDur = HILLBILLY_POWER_CONFIG.BUMP_STUN_DURATION * cdMult;
              killer.chainsawSprinting = false;
              killer.chainsawCharge = 0;
              killer.chainsawSprintElapsed = 0;
              killer.chainsawBumpDuration = bumpDur;
              killer.chainsawBumpTimer = bumpDur;
              this.audio.playChainsawBump({ x: killer.position.x, y: 1.3, z: killer.position.z });
              if (isLocal) {
                this.onToast(`💥 เลื่อยยนต์กระแทกสิ่งกีดขวาง! ติดสถานะชะงัก ${bumpDur.toFixed(1)} วินาที`, 2.2);
              }
            }
            return;
          }
        } else if (intent.useItem && canUsePowerNow) {
          // Seamless Feathering: pressing M2 during chainsaw_cancel resumes revving cleanly!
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
          this.audio.playChainsawPulse(
            killer.chainsawCharge,
            isOverdrive,
            killerAudioAtten,
            isLocal ? null : { x: killer.position.x, y: 1.3, z: killer.position.z },
          );

          if (!isOverdrive) {
            killer.overdriveCharge = Math.min(1, killer.overdriveCharge + dt * HILLBILLY_POWER_CONFIG.OVERDRIVE_REV_GAIN);
            if (killer.overdriveCharge >= 1) {
              killer.overdriveTimer = HILLBILLY_POWER_CONFIG.OVERDRIVE_DURATION;
              this.audio.playOverdriveActivate();
              if (isLocal) {
                this.onToast('🔥 OVERDRIVE ACTIVATED! ชาร์จเร็วขึ้น 20%, คูลดาวน์ลด 10%, พุ่ง 12.2 m/s!', 3.0);
              }
            }
          }

          if (isLocal) {
            this.localActiveAction = {
              label: isOverdrive
                ? '🔥⛓️ กำลังเร่ง Overdrive Chainsaw (2.0s)...'
                : '⛓️ กำลังเร่งเครื่องเลื่อยยนต์ (Chainsaw Rev • 2.5s)...',
              progress: killer.chainsawCharge,
            };
          }

          if (killer.chainsawCharge >= 1) {
            killer.chainsawSprinting = true;
            killer.chainsawSprintElapsed = 0;
            killer.bloodlustTier = 0;
            killer.chaseDuration = 0;
            if (isLocal) {
              this.recordTutorialProgress('use_killer_power', 1);
            }
            killer.chainsawYaw = isLocal
              ? killer.yaw + Math.PI
              : Math.hypot(intent.moveX, intent.moveZ) > 0.05
                ? Math.atan2(intent.moveX, intent.moveZ)
                : killer.facingYaw;
            return;
          }
        } else {
          // Releasing rev above 18% triggers 0.85s put-away lock against M1 (stops 99%-rev instant-M1 exploit!)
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

      // === 5. THE PALE MATRON (NURSE): Charge-to-Distance Blink, 2.0s Hold Limit, 1.5s Chain Window & Mandatory Fatigue! ===
      if (killer.killerId === 'nurse') {
        if (killer.blinkTraveling) {
          if (this.blinkReticle) this.blinkReticle.group.visible = false;
          if (isLocal) {
            this.localActiveAction = {
              label: killer.blinkUsedCount >= 1 ? '⚡ กำลัง Chain Blink ทะลุสิ่งกีดขวาง!' : '🩺 กำลังวาร์ปทะลุสิ่งกีดขวาง (Blink)...',
              progress: 1,
            };
          }
          return;
        }

        if (killer.blinkFatigueTimer > 0) {
          if (this.blinkReticle) this.blinkReticle.group.visible = false;
          powerSpeedOverride = NURSE_BLINK_CONFIG.FATIGUE_MOVE_SPEED;
          powerBlocksAttack = true;
          if (isLocal) {
            this.localActiveAction = {
              label: `😮‍💨 อาการเหนื่อยหอบ (Fatigue • ${killer.blinkFatigueTimer.toFixed(1)}s — ฟัน/วาร์ปไม่ได้)`,
              progress: 1 - killer.blinkFatigueTimer / Math.max(0.5, killer.blinkFatigueDuration),
            };
          }
        } else {
          const isChain = killer.blinkUsedCount > 0;
          const canCharge =
            killer.blinkCharges > 0 &&
            canUsePowerNow &&
            (!isChain || killer.blinkChainTimer > 0 || killer.blinkCharging);

          // Enforce authentic DBD full-charge hold limit (2.0s max at 100% -> auto-release Blink!)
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

            this.nurseChargeSfxTimer -= dt;
            if (this.nurseChargeSfxTimer <= 0) {
              this.nurseChargeSfxTimer = 0.22;
              this.audio.playNurseBlinkCharge(
                killer.blinkCharge,
                killerAudioAtten,
                isLocal ? null : { x: killer.position.x, y: 1.5, z: killer.position.z },
              );
            }

            const aimYaw = isLocal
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
            const preview = computeValidatedBlinkLanding(
              killer.position.x,
              killer.position.z,
              aimX,
              aimZ,
              desiredDist,
              maxDist,
              this.collision,
            );

            if (isLocal && this.blinkReticle) {
              this.blinkReticle.group.visible = true;
              this.blinkReticle.group.position.set(preview.x, 0, preview.z);
              const colorHex = !preview.valid || preview.blockedByThickWall ? 0xf87171 : preview.piercedObstacle ? 0x38bdf8 : 0x67e8f9;
              this.blinkReticle.ringMat.color.setHex(colorHex);
              this.blinkReticle.coreMat.color.setHex(colorHex);
            }

            if (isLocal) {
              this.localActiveAction = {
                label: isChain
                  ? `⚡ ชาร์จ Chain Blink #2 (${preview.actualDist.toFixed(1)}m)${preview.piercedObstacle ? ' • ทะลุกำแพง!' : ''}`
                  : `🩺 ชาร์จวาร์ป Blink (${preview.actualDist.toFixed(1)}m)${preview.piercedObstacle ? ' • ทะลุกำแพง!' : ''}`,
                progress: killer.blinkCharge,
              };
            }
          } else if (killer.blinkCharging) {
            killer.blinkCharging = false;
            killer.nurseFullHoldTimer = 0;
            if (this.blinkReticle) this.blinkReticle.group.visible = false;

            const aimYaw = isLocal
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

              this.vfx.spawnCloakSmoke(killer.position.x, 1.0, killer.position.z, false, 14);
              this.audio.playNurseBlinkWarp(
                isChain,
                killerAudioAtten,
                isLocal ? null : { x: killer.position.x, y: 1.5, z: killer.position.z },
              );
              if (isLocal) {
                this.recordTutorialProgress('use_killer_power', 1);
                if (landing.piercedObstacle) {
                  this.awardBP('deviousness', 120, 'Blink ทะลุสิ่งกีดขวาง');
                }
              }
              return;
            } else if (isLocal) {
              this.onToast('⚠️ ชาร์จระยะไม่พอทะลุกำแพงหนา — กดค้างนานขึ้นเพื่อข้ามสิ่งกีดขวาง!', 2.0);
            }
          } else {
            if (this.blinkReticle) this.blinkReticle.group.visible = false;
            if (killer.blinkChainTimer > 0) {
              powerSpeedOverride = NURSE_BLINK_CONFIG.CHAIN_MOVE_SPEED;
              if (isLocal) {
                const maxWin =
                  killer.blinkUsedCount >= 2
                    ? NURSE_BLINK_CONFIG.POST_SECOND_BLINK_WINDOW
                    : NURSE_BLINK_CONFIG.CHAIN_WINDOW_SECONDS;
                this.localActiveAction = {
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
      }
    }

    // 1. Killer Bot context interact & active Window Vaulting during Chase (blocked while channeling/recovering power!)
    if (!isLocal && intent.secondary && !killer.carryingSurvivorId && !killer.isPowerLockedForInteract()) {
      for (const win of this.map.windows) {
        if (Math.hypot(killer.position.x - win.position.x, killer.position.z - win.position.z) <= 1.85) {
          this.startVaultAcross(killer, win.position, win.rotationY, false, win.id);
          return;
        }
      }
    }

    if (!isLocal && intent.interact && !killer.isPowerLockedForInteract()) {
      if (this.tryKillerContextAction(killer)) return;
    }

    // 2. Killer Basic Attack / Lunge (strictly disabled while Cloaked, charging power, or in Power Cooldown!)
    if (!powerBlocksAttack && intent.attack && killer.attackCooldownTimer <= 0 && killer.attackLungeTimer <= 0) {
      if (!isLocal && Math.hypot(intent.moveX, intent.moveZ) > 0.05) {
        killer.facingYaw = Math.atan2(intent.moveX, intent.moveZ);
      } else if (isLocal) {
        killer.facingYaw = killer.yaw + Math.PI;
      }
      killer.attackHitLanded = false;
      killer.velocity.set(0, 0, 0);
      let lungeDur: number = GAME_CONFIG.ATTACK_LUNGE_DURATION;
      if (killer.killerId === 'nurse' && killer.blinkChainTimer > 0) {
        killer.blinkSwungInChain = true;
        killer.blinkChainTimer = 0;
        lungeDur = NURSE_BLINK_CONFIG.BLINK_LUNGE_DURATION;
      }
      killer.attackLungeTimer = lungeDur;
      killer.setAnimState('attack');
      this.audio.playWeaponSlash(false, isLocal ? null : { x: killer.position.x, y: 1.4, z: killer.position.z });
      return;
    }

    // 3. Killer Movement with Per-Killer Base Speed, Weighty Inertia, Carry penalty & Bloodlust!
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
    const targetSpeed = isMoving ? baseSpeed * wipeSlow : 0;

    killer.stepVelocityInertia(isMoving ? intent.moveX * targetSpeed : 0, isMoving ? intent.moveZ * targetSpeed : 0, dt, 16, 20);
    const speed = Math.hypot(killer.velocity.x, killer.velocity.z);
    const effectivelyMoving = speed > 0.12;

    killer.speed = speed;
    killer.stance = effectivelyMoving ? 'sprint' : 'idle';

    if (isLocal) {
      killer.facingYaw = killer.yaw + Math.PI;
    } else if (effectivelyMoving) {
      killer.facingYaw = this.lerpAngle(killer.facingYaw, Math.atan2(killer.velocity.x, killer.velocity.z), Math.min(1, dt * 11));
    }

    if (speed > 0.04) {
      killer.position.x += killer.velocity.x * dt;
      killer.position.z += killer.velocity.z * dt;
      this.collision.resolveMovement(killer.position, GAME_CONFIG.KILLER_RADIUS, GAME_CONFIG.KILLER_HEIGHT);

      // Authentic DBD Trapper Self-Trap Check! (Walking onto own armed trap snaps it -> 2.0s stun & drops carried Survivor!)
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
            killer.velocity.set(0, 0, 0);
            killer.speed = 0;
            this.audio.playBearTrapSnap(killerAudioAtten, { x: trap.position.x, y: 0.35, z: trap.position.z });
            if (killer.carryingSurvivorId) {
              const dropped = this.survivors.find((s) => s.id === killer.carryingSurvivorId);
              killer.carryingSurvivorId = null;
              if (dropped) {
                dropped.carriedByKiller = false;
                dropped.health = 'injured';
                dropped.position.set(killer.position.x, 0, killer.position.z);
                this.collision.resolveMovement(dropped.position, GAME_CONFIG.SURVIVOR_RADIUS, GAME_CONFIG.SURVIVOR_HEIGHT);
                dropped.hitSpeedBoostTimer = 1.6;
                this.onToast(`🪤💥 The Ironjaw เหยียบกับดักตัวเอง! ชะงัก 2.0 วิ และ ${dropped.name} หลุดจากบ่า!`, 3.2);
              }
            } else if (isLocal) {
              this.onToast('🪤💥 เหยียบกับดักเหล็กของตัวเอง! ติดสถานะชะงัก 2.0 วินาที', 2.4);
            }
            return;
          }
        }
      }

      if (killer.killerId !== 'nurse') {
        killer.footstepAccum += dt;
        if (killer.footstepAccum >= 0.5) {
          killer.footstepAccum = 0;
          const distToLocal = Math.hypot(
            killer.position.x - this.localActor.position.x,
            killer.position.z - this.localActor.position.z,
          );
          const atten = isLocal ? 1 : Math.max(0, 1 - distToLocal / 22);
          this.audio.playFootstep(
            'killer',
            true,
            false,
            atten,
            isLocal ? null : { x: killer.position.x, y: 0.1, z: killer.position.z },
          );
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
    } else if ((killer.uncloakBoostTimer > 0 && effectivelyMoving) || killer.blinkTraveling) {
      killer.setAnimState('power_sprint');
    } else killer.setAnimState(effectivelyMoving ? 'walk' : 'idle');
  }

  private tryKillerContextAction(killer: CharacterActor): boolean {
    if (killer.isBusy() || killer.isPowerLockedForInteract()) return false;

    // 1. If carrying Survivor -> Hook on nearest ready Hook!
    if (killer.carryingSurvivorId) {
      for (const hook of this.map.hooks) {
        if (hook.state !== 'ready') continue;
        const d = Math.hypot(killer.position.x - hook.position.x, killer.position.z - hook.position.z);
        if (d <= 2.35) {
          killer.startActionLock('hook', hook.id, 0.85);
          killer.facingYaw = Math.atan2(hook.position.x - killer.position.x, hook.position.z - killer.position.z);
          return true;
        }
      }
      return false;
    }

    // 1.5. Close Open Hatch (Allowed while Cloaked in authentic DBD!)
    if (!killer.carryingSurvivorId && this.activeHatch && this.activeHatch.state === 'open') {
      const dHatch = Math.hypot(
        killer.position.x - this.activeHatch.position.x,
        killer.position.z - this.activeHatch.position.z,
      );
      if (dHatch <= GAME_CONFIG.HATCH_INTERACT_RANGE + 0.15) {
        this.closeHatchByKiller();
        return true;
      }
    }

    // 1.7. The Trapper: Grab Trapped Survivor directly onto shoulder!
    if (killer.killerId === 'trapper') {
      for (const surv of this.survivors) {
        if (!surv.trappedInId) continue;
        const d = Math.hypot(killer.position.x - surv.position.x, killer.position.z - surv.position.z);
        if (d <= 2.2) {
          killer.startActionLock('grab_trapped', surv.id, 0.95);
          killer.facingYaw = Math.atan2(surv.position.x - killer.position.x, surv.position.z - killer.position.z);
          return true;
        }
      }
    }

    // 2. Pick up nearest Dying Survivor (FORBIDDEN while Cloaked in authentic DBD!)
    for (const surv of this.survivors) {
      if (surv.health !== 'dying' || surv.carriedByKiller) continue;
      const d = Math.hypot(killer.position.x - surv.position.x, killer.position.z - surv.position.z);
      if (d <= 2.05) {
        if (killer.isCloaked) {
          if (killer.id === this.localActor.id) {
            this.onToast('🔔 ต้องสั่นระฆังปรากฏตัว (Uncloak) ก่อนจึงจะอุ้มเหยื่อได้', 1.8);
          }
          return false;
        }
        killer.startActionLock('pickup', surv.id, GAME_CONFIG.PICKUP_DURATION);
        killer.facingYaw = Math.atan2(surv.position.x - killer.position.x, surv.position.z - killer.position.z);
        return true;
      }
    }

    // 3. Break dropped Pallet (Allowed while Cloaked in authentic DBD!)
    for (const pal of this.map.pallets) {
      if (pal.state !== 'dropped') continue;
      const d = Math.hypot(killer.position.x - pal.position.x, killer.position.z - pal.position.z);
      if (d <= 2.25) {
        killer.startActionLock('break_pallet', pal.id, GAME_CONFIG.PALLET_BREAK_DURATION);
        killer.facingYaw = Math.atan2(pal.position.x - killer.position.x, pal.position.z - killer.position.z);
        return true;
      }
    }

    // 4. Kick progressing incomplete Generator (Allowed while Cloaked in authentic DBD!)
    for (const gen of this.map.generators) {
      if (gen.state !== 'incomplete' || gen.progress <= 0.02 || gen.regressing) continue;
      const d = Math.hypot(killer.position.x - gen.position.x, killer.position.z - gen.position.z);
      if (d <= 2.35) {
        killer.startActionLock('kick_gen', gen.id, GAME_CONFIG.GENERATOR_KICK_DURATION);
        killer.facingYaw = Math.atan2(gen.position.x - killer.position.x, gen.position.z - killer.position.z);
        return true;
      }
    }

    // 5. Vault open Window slowly (Allowed while Cloaked in authentic DBD!)
    for (const win of this.map.windows) {
      const d = Math.hypot(killer.position.x - win.position.x, killer.position.z - win.position.z);
      if (d <= 1.75) {
        this.startVaultAcross(killer, win.position, win.rotationY, false, win.id);
        return true;
      }
    }

    // 6. Search Locker & Grab hiding Survivor (1.50s empty search / 1.45s dramatic grab / 3.0s Huntress reload!)
    for (const lock of this.map.lockers) {
      if (!isInFrontOfLocker(killer.position.x, killer.position.z, lock, 2.05)) continue;
      const doorFaceX = lock.position.x + lock.frontNormal.x * 0.58;
      const doorFaceZ = lock.position.z + lock.frontNormal.z * 0.58;
      if (!this.collision.hasVisionLineOfSight(killer.position.x, killer.position.z, doorFaceX, doorFaceZ)) {
        continue;
      }
      if (killer.isCloaked) {
        if (killer.id === this.localActor.id) {
          this.onToast('🔔 ต้องปรากฏตัว (Uncloak) ก่อนจึงจะเปิดตรวจตู้ Locker ได้', 1.8);
        }
        return false;
      }

      const frontPos = getLockerFrontPosition(lock, 1.05);
      killer.position.x = frontPos.x;
      killer.position.z = frontPos.z;
      killer.facingYaw = Math.atan2(lock.position.x - killer.position.x, lock.position.z - killer.position.z);
      this.audio.playLockerDoor('killer_open', { x: lock.position.x, y: 1.2, z: lock.position.z });

      if (lock.state === 'occupied' && lock.occupantId) {
        const hiding = this.survivors.find((s) => s.id === lock.occupantId);
        const grabDur = GAME_CONFIG.LOCKER_KILLER_GRAB_DURATION;
        triggerLockerDoorAnim(lock, 'killer_grab', grabDur);
        killer.startActionLock('locker_grab', lock.id, grabDur);
        if (hiding) {
          const outYaw = Math.atan2(lock.frontNormal.x, lock.frontNormal.z);
          hiding.lockerAction = 'grabbed';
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
          this.audio.playSurvivorScream(1, { x: lock.position.x, y: 1.4, z: lock.position.z }, false);
        }
      } else if (killer.killerId === 'huntress' && killer.hatchets < killer.hatchetMax) {
        triggerLockerDoorAnim(lock, 'killer_search', HUNTRESS_POWER_CONFIG.LOCKER_RELOAD_DURATION);
        killer.startActionLock('reload_hatchets', lock.id, HUNTRESS_POWER_CONFIG.LOCKER_RELOAD_DURATION);
      } else {
        triggerLockerDoorAnim(lock, 'killer_search', GAME_CONFIG.LOCKER_KILLER_SEARCH_DURATION);
        killer.startActionLock('locker', lock.id, GAME_CONFIG.LOCKER_KILLER_SEARCH_DURATION);
      }
      return true;
    }

    // 7. The Trapper: Pick up disarmed Bear Trap (up to 2 carried — 1.0s DBD exact!)
    if (killer.killerId === 'trapper' && killer.trapsCarried < TRAPPER_POWER_CONFIG.MAX_CARRIED) {
      for (const trap of this.bearTraps) {
        if (trap.state !== 'disarmed') continue;
        const d = Math.hypot(killer.position.x - trap.position.x, killer.position.z - trap.position.z);
        if (d <= 2.15) {
          killer.startActionLock('pickup_trap', trap.id, TRAPPER_POWER_CONFIG.PICKUP_DURATION);
          killer.facingYaw = Math.atan2(trap.position.x - killer.position.x, trap.position.z - killer.position.z);
          return true;
        }
      }
    }

    return false;
  }

  private spawnHuntressHatchet(
    killer: CharacterActor,
    windup: number,
    isLocal: boolean,
    intent: BotIntent,
  ): void {
    const chargeNorm = Math.max(
      0,
      Math.min(1, (windup - HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC) / (1 - HUNTRESS_POWER_CONFIG.MIN_WINDUP_FRAC)),
    );
    const speed =
      HUNTRESS_POWER_CONFIG.MIN_THROW_SPEED +
      chargeNorm * (HUNTRESS_POWER_CONFIG.MAX_THROW_SPEED - HUNTRESS_POWER_CONFIG.MIN_THROW_SPEED);
    const dir = new THREE.Vector3();
    if (isLocal) {
      this.camera.getWorldDirection(dir);
    } else {
      const aimYaw = Math.hypot(intent.moveX, intent.moveZ) > 0.05 ? Math.atan2(intent.moveX, intent.moveZ) : killer.facingYaw;
      dir.set(Math.sin(aimYaw), 0.04, Math.cos(aimYaw)).normalize();
    }

    const origin = new THREE.Vector3(killer.position.x, 1.56, killer.position.z).addScaledVector(dir, 0.55);
    const mesh = createHatchetProjectileModel();
    mesh.position.copy(origin);
    mesh.rotation.y = Math.atan2(dir.x, dir.z);
    this.scene.add(mesh);

    this.hatchets.push({
      id: `hatchet_${this.nextHatchetId++}`,
      position: origin,
      velocity: dir.multiplyScalar(speed),
      age: 0,
      mesh,
    });
  }

  private tryResolveKillerMeleeHit(killer: CharacterActor): boolean {
    const fwdX = Math.sin(killer.facingYaw);
    const fwdZ = Math.cos(killer.facingYaw);

    for (const surv of this.survivors) {
      if (surv.health !== 'healthy' && surv.health !== 'injured') continue;
      if (surv.insideLockerId) continue;

      const dx = surv.position.x - killer.position.x;
      const dz = surv.position.z - killer.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > GAME_CONFIG.ATTACK_RANGE) continue;

      const dot = (dx * fwdX + dz * fwdZ) / (dist || 1);
      if (dot < 0.25 && dist > 1.1) continue;

      // Prevent hitting Survivors through solid walls (still allows authentic window-reach hits!)
      if (!this.collision.hasVisionLineOfSight(killer.position.x, killer.position.z, surv.position.x, surv.position.z)) {
        continue;
      }

      // Hit confirmed!
      surv.triggerHitFlinch();
      const hitPos = { x: surv.position.x, y: 1.25, z: surv.position.z };
      this.audio.playWeaponSlash(true, hitPos);
      this.vfx.spawnBloodPool(surv.position.x, surv.position.z);
      this.vfx.spawnBloodSpray(surv.position.x, 1.15, surv.position.z, 18);
      killer.bloodlustTier = 0;
      killer.chaseDuration = 0;

      // Survivor Perk / Basekit Unhook Endurance Tanks the Hit!
      if (surv.enduranceTimer > 0 && surv.health === 'injured') {
        surv.enduranceTimer = 0;
        surv.hitSpeedBoostTimer = GAME_CONFIG.SURVIVOR_HIT_BOOST_DURATION;
        this.audio.playDeadHardShield();
        this.onToast(`🛡️ ENDURANCE! ${surv.name} รับการฟันไว้ได้และพุ่งหนี!`, 2.6);
        return true;
      }

      this.audio.playSurvivorScream(1, hitPos, false);

      const isBlinkSpecialAttack = killer.killerId === 'nurse' && killer.blinkUsedCount > 0;

      if (killer.id === this.localActor.id) {
        this.recordTutorialProgress('hit_survivor', 1);
        if (killer.killerId === 'wraith' && killer.uncloakBoostTimer > 0) {
          this.awardBP('deviousness', 500, 'Surprise Attack หลังล่องหน!');
        } else if (isBlinkSpecialAttack) {
          this.awardBP('deviousness', 350, 'Blink โจมตีพิเศษ (Blink Strike)');
        }
      }

      // Authentic DBD 6.5.0: Nurse Post-Blink Attack is a Special Attack (does NOT trigger Sloppy Butcher / Jolt!)
      if (!isBlinkSpecialAttack && killer.hasPerk('sloppy_butcher')) {
        const sbTier = this.getPerkTier('sloppy_butcher');
        surv.mangledTimer = sbTier === 3 ? 65 : sbTier === 2 ? 55 : 45;
      }

      if (surv.health === 'healthy') {
        surv.health = 'injured';
        surv.hitSpeedBoostTimer = GAME_CONFIG.SURVIVOR_HIT_BOOST_DURATION;
        this.awardBP('brutality', 300, 'ฟันเหยื่อบาดเจ็บ (Hit)');
        this.onToast(`🩸 ${surv.name} ถูกโจมตี! เข้าสู่สถานะบาดเจ็บ (Injured)`, 2.2);
      } else {
        surv.health = 'dying';
        surv.recoverProgress = 0;
        surv.healProgress = 0;
        surv.selfHealProgress = 0;
        this.awardBP('brutality', 500, 'ฟันเหยื่อล้มลง (Down)');
        this.onToast(`💥 ${surv.name} ล้มลงแล้ว! (Dying State)`, 2.4);

        // Unblock Corrupt Intervention immediately when first Survivor enters Dying!
        if (this.corruptRemaining > 0) {
          this.unblockCorruptGenerators();
        }

        // Killer Perk: Jolt (Basic Attack only — does NOT trigger on Nurse Blink Special Attack!)
        if (!isBlinkSpecialAttack && killer.hasPerk('jolt')) {
          const joltPct = this.getPerkTier('jolt') === 3 ? 0.08 : this.getPerkTier('jolt') === 2 ? 0.07 : 0.06;
          let exploded = 0;
          for (const gen of this.map.generators) {
            if (gen.state !== 'incomplete') continue;
            const dG = Math.hypot(gen.position.x - surv.position.x, gen.position.z - surv.position.z);
            if (dG <= 32) {
              gen.progress = Math.max(0, gen.progress - joltPct);
              gen.regressing = true;
              this.vfx.spawnGeneratorSparks(gen.position.x, 1.35, gen.position.z, 20, true);
              this.emitLoudNoise(gen.position.x, 1.8, gen.position.z, 'Overload ระเบิด Generator!', true);
              exploded++;
            }
          }
          if (exploded > 0) {
            this.audio.playExplosion(0.75, { x: surv.position.x, y: 1.4, z: surv.position.z });
            this.onToast(`💥 OVERLOAD ทำงาน! Generator รอบข้าง ${exploded} เครื่องระเบิดและถดถอย (-${Math.round(joltPct * 100)}%)`, 2.8);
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
        if (g.corruptCage) g.corruptCage.visible = false;
      }
    }
  }

  private completeGenerator(gen: GeneratorEntity): void {
    gen.state = 'completed';
    gen.progress = 1;
    gen.regressing = false;
    this.gensCompleted += 1;

    // Transform floodlights & volumetric cone to bright industrial white-gold guiding beacon!
    gen.lampLight.color.setHex(0xfff0cc);
    gen.lampLight.intensity = 5.0;
    if (gen.spotlightCone) {
      const cm = gen.spotlightCone.material as THREE.MeshBasicMaterial;
      cm.color.setHex(0xfff0cc);
      cm.opacity = 0.27;
    }
    for (const b of gen.bulbMeshes) {
      const m = b.material as THREE.MeshStandardMaterial;
      m.emissive.setHex(0xffdf9e);
      m.emissiveIntensity = 2.6;
    }

    this.vfx.spawnGeneratorSparks(gen.position.x, 1.4, gen.position.z, 26, true);
    this.audio.playGeneratorComplete({ x: gen.position.x, y: 2.0, z: gen.position.z });
    if (this.settings.playerRole === 'survivor') {
      const distLocal = Math.hypot(this.localActor.position.x - gen.position.x, this.localActor.position.z - gen.position.z);
      if (distLocal < 8) {
        this.awardBP('objectives', 1250, 'ซ่อม Generator เสร็จสมบูรณ์!');
      }
    }
    this.emitLoudNoise(gen.position.x, 3.8, gen.position.z, `ซ่อม ${gen.labelTh} สำเร็จ!`, true);

    // Killer Perk: Bitter Murmur (Tier I: 4s/8s, II: 5s/10s, III: 6s/12s!)
    if (this.killer.hasPerk('bitter_murmur')) {
      this.bitterRevealIds.clear();
      const allFiveDone = this.gensCompleted >= GAME_CONFIG.GENERATORS_REQUIRED;
      for (const s of this.survivors) {
        if (!s.isPlayableOnMap() || s.insideLockerId) continue;
        const d = Math.hypot(s.position.x - gen.position.x, s.position.z - gen.position.z);
        if (allFiveDone || d <= 16) {
          this.bitterRevealIds.add(s.id);
        }
      }
      if (this.bitterRevealIds.size > 0) {
        const bmTier = this.getPerkTier('bitter_murmur');
        const dur = allFiveDone ? (bmTier === 3 ? 12 : bmTier === 2 ? 10 : 8) : bmTier === 3 ? 6 : bmTier === 2 ? 5 : 4;
        this.bitterMurmurTimer = dur;
        if (this.settings.playerRole === 'killer') {
          this.onToast(
            allFiveDone
              ? `👁️‍🗨️ Dark Echo: เปิดเผย Aura ของผู้รอดชีวิตทุกคนทั้งแผนที่ ${dur} วินาที!`
              : `👁️‍🗨️ Dark Echo: ตรวจพบ Survivor ใกล้ ${gen.labelTh} นาน ${dur} วินาที!`,
            2.6,
          );
        }
      }
    }

    const remaining = Math.max(0, GAME_CONFIG.GENERATORS_REQUIRED - this.gensCompleted);
    if (remaining > 0) {
      this.onToast(`⚡ ซ่อม ${gen.labelTh} สำเร็จ! เหลืออีก ${remaining} เครื่อง`, 3.2);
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
        gate.gateLight.color.setHex(0xff5030);
        gate.gateLight.intensity = 3.2;
      }
    }
    this.audio.playExitGatePowered();
    if (bannerMessage) {
      this.onToast(bannerMessage, 4.5);
    }
  }

  private openExitGate(gate: ExitGateEntity): void {
    gate.state = 'open';
    gate.progress = 1;
    gate.gateLight.color.setHex(0x52ff8a);
    gate.gateLight.intensity = 3.8;
    if (gate.doorColliderId) {
      this.collision.setBoxEnabled(gate.doorColliderId, false);
    }
    this.audio.playExitGatePowered();
    this.emitLoudNoise(gate.switchPosition.x, 3.2, gate.switchPosition.z, `${gate.labelTh} เปิดออกแล้ว!`, true);
    this.triggerEndgameCollapse(`🔥 ${gate.labelTh} เปิดออกแล้ว! เริ่มนับถอยหลัง Dawn Collapse 2 นาที — รีบหลบหนีก่อน The Eclipse สังเวย!`);
  }

  private triggerEndgameCollapse(message: string): void {
    if (this.egcActive) {
      this.onToast(message, 3.6);
      return;
    }
    this.egcActive = true;
    this.egcRemaining = GAME_CONFIG.ENDGAME_COLLAPSE_SECONDS;
    this.audio.playEndgameCollapseStart();
    this.vfx.setEndgameCollapseIntensity(0.08);
    this.onToast(message, 4.6);
  }

  private trySurvivorHatchEscape(surv: CharacterActor): boolean {
    if (!this.activeHatch || this.activeHatch.state !== 'open') return false;
    if (surv.carriedByKiller || surv.health === 'hooked' || !surv.isPlayableOnMap()) return false;
    const d = Math.hypot(surv.position.x - this.activeHatch.position.x, surv.position.z - this.activeHatch.position.z);
    if (d > GAME_CONFIG.HATCH_INTERACT_RANGE) return false;

    surv.health = 'escaped';
    this.hatchEscaped = true;
    if (surv.id === this.localActor.id) {
      this.awardBP('survival', 7000, 'หลบหนีผ่าน Hatch สำเร็จ!');
    }
    this.audio.playGeneratorComplete();
    this.onToast(`🕳️ ${surv.name} กระโดดลง Hatch หลบหนีพิเศษสำเร็จ!`, 3.8);
    return true;
  }

  private closeHatchByKiller(): void {
    if (!this.activeHatch || this.activeHatch.state !== 'open') return;
    this.activeHatch.state = 'closed';
    this.audio.playHatchSlamClose({ x: this.activeHatch.position.x, y: 0.4, z: this.activeHatch.position.z });
    this.awardBP('deviousness', 500, 'เหยียบปิด Hatch');
    this.recordTutorialProgress('pressure_object', 1);
    this.emitLoudNoise(this.activeHatch.position.x, 1.5, this.activeHatch.position.z, 'Killer ปิด Hatch แล้ว!', true);
    this.powerExitGates();
    this.triggerEndgameCollapse(
      '🔒 Killer เหยียบปิด Hatch แล้ว! ประตู Exit Gate เปิดไฟพร้อมใช้งาน และเริ่ม Dawn Collapse 2 นาที!',
    );
  }

  private performSelfUnhook(surv: CharacterActor, isFourPercentKobe = false): void {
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
    this.audio.playUnhookLift({ x: surv.position.x, y: 2.1, z: surv.position.z });
    this.audio.playSelfUnhookSuccess();
    if (surv.id === this.localActor.id) {
      this.awardBP('survival', 1500, isFourPercentKobe ? 'ปลดตัวเอง 4% สำเร็จ! (Kobe!)' : 'ปลดตัวเองลงจากตะขอ (Self-Unhook)');
    }
    this.emitLoudNoise(
      surv.position.x,
      2.0,
      surv.position.z,
      `${surv.name} ปลดตัวเองลงจากตะขอ!`,
      true,
    );
    this.onToast(
      isFourPercentKobe
        ? `⚡ 4% KOBE!! ${surv.name} ดึงตัวเองหลุดจากตะขอได้อย่างปาฏิหาริย์! (+Endurance 5 วิ)`
        : `⚡ ANTI-FACE-CAMP! ${surv.name} ปลดตัวเองลงจากตะขอได้สำเร็จ! (+Endurance 5 วิ)`,
      3.4,
    );
  }

  private updateWorldSystems(dt: number): void {
    // 0. Phase 5: Perk timers (Corrupt Intervention, BBQ, Bitter Murmur, Sabotaged Hooks, Chest lids)
    if (this.corruptRemaining > 0) {
      this.corruptRemaining = Math.max(0, this.corruptRemaining - dt);
      if (this.corruptRemaining <= 0) {
        this.unblockCorruptGenerators();
        this.onToast('🕸️ Eclipse Seal หมดเวลาแล้ว — Generator ทุกเครื่องปลดล็อก!', 2.4);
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
          h.mesh.rotation.z = 0;
          h.lanternLight.intensity = 1.45;
        }
      }
    }
    for (const c of this.map.chests) {
      if (c.state === 'opened') {
        c.lidMesh.rotation.x += (-1.35 - c.lidMesh.rotation.x) * Math.min(1, dt * 8);
        c.lidMesh.position.y = 0.72;
        c.lidMesh.position.z = -0.25;
      }
    }

    // 0.5. Phase 6: Bear Trap Jaw Animation, Self-Trap Grace Decay & Flying Huntress Hatchet Physics
    for (const trap of this.bearTraps) {
      if (trap.armedGraceTimer && trap.armedGraceTimer > 0) {
        trap.armedGraceTimer = Math.max(0, trap.armedGraceTimer - dt);
      }
      if (trap.state === 'carried') continue;
      const targetJawX = trap.state === 'armed' ? -Math.PI * 0.45 : -0.16;
      trap.leftJaw.rotation.x += (targetJawX - trap.leftJaw.rotation.x) * Math.min(1, dt * 16);
      trap.rightJaw.rotation.x += (targetJawX - trap.rightJaw.rotation.x) * Math.min(1, dt * 16);
    }
    this.updateHatchets(dt);

    // 1. Generators regression, piston speed, live welding/regression sparks & lighting
    this.genSparkEmitTimer -= dt;
    const emitGenSparksNow = this.genSparkEmitTimer <= 0;
    if (emitGenSparksNow) {
      this.genSparkEmitTimer = 0.24 + Math.random() * 0.22;
    }

    for (let i = 0; i < this.map.generators.length; i++) {
      const gen = this.map.generators[i];
      if (gen.state === 'incomplete' && gen.regressing && (gen.activeRepairers ?? 0) === 0) {
        gen.progress = Math.max(0, gen.progress - GAME_CONFIG.GENERATOR_REGRESS_RATE * dt);
        if (gen.progress <= 0) gen.regressing = false;
      }

      if (emitGenSparksNow && gen.state === 'incomplete') {
        if ((gen.activeRepairers ?? 0) > 0) {
          this.vfx.spawnGeneratorSparks(gen.position.x, 1.18, gen.position.z, 3, false);
        } else if (gen.regressing) {
          this.vfx.spawnGeneratorSparks(gen.position.x, 1.24, gen.position.z, 4, true);
        }
      }

      const pistonSpeed = gen.state === 'completed' ? 14 : 2.2 + gen.progress * 9.5;
      for (let p = 0; p < gen.pistons.length; p++) {
        gen.pistons[p].position.y = 1.22 + Math.sin(this.animClock * pistonSpeed + i + p * 1.4) * 0.045;
      }

      if (gen.state === 'incomplete') {
        const flicker = 1.9 + gen.progress * 1.5 + Math.sin(this.animClock * (4.5 + gen.progress * 6) + i) * 0.28;
        gen.lampLight.intensity = flicker;
        if (gen.spotlightCone) {
          const cm = gen.spotlightCone.material as THREE.MeshBasicMaterial;
          cm.opacity = 0.13 + gen.progress * 0.08 + Math.sin(this.animClock * 4.5 + i) * 0.018;
        }
      }
    }

    // 1.5. Articulated Entity Spider Legs hovering above any Hook in Stage 2 (Struggle)!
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

    // 2. Pallets slam animation
    for (const pal of this.map.pallets) {
      if (pal.state === 'broken') continue;
      const targetRotZ = pal.state === 'dropped' ? -Math.PI * 0.5 : -0.14;
      pal.plankGroup.rotation.z += (targetRotZ - pal.plankGroup.rotation.z) * Math.min(1, dt * 16);
    }

    // 3. Windows Entity-Blocker cooldown
    for (const win of this.map.windows) {
      if (win.state === 'blocked' && win.blockedTimer !== undefined) {
        win.blockedTimer -= dt;
        if (win.blockedTimer <= 0) {
          win.state = 'open';
          win.blockedTimer = 0;
        }
      }
    }

    // 4. Exit Gate 3 status bulbs + smooth door slide open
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

    // 5. Locker hinged doors & overhead AFK Stillness Crows animation
    for (const lock of this.map.lockers) {
      updateLockerVisuals(lock, dt, this.animClock);
    }

    // 6. Hatch Spawn Rule: spawns & opens automatically when exactly 1 active Survivor remains!
    const aliveOnMap = this.survivors.filter((s) => s.isPlayableOnMap());
    if (!this.trialFinished && !this.activeHatch && aliveOnMap.length === 1 && this.map.hatchSpots.length > 0) {
      const picked = this.map.hatchSpots[Math.floor(Math.random() * this.map.hatchSpots.length)];
      picked.state = 'open';
      picked.mesh.visible = true;
      this.activeHatch = picked;
      this.audio.playHatchSpawn();
      this.onToast(
        '🕳️ เหลือผู้รอดชีวิตคนสุดท้าย! ช่องทางหลบหนีพิเศษ (The Hatch) เปิดขึ้นแล้ว — ฟังเสียงฮัมเพื่อค้นหา!',
        4.6,
      );
    }

    // Animate active Hatch lid, glowing mist beam & eerie light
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

    // 7. Endgame Collapse Countdown (120s, slows to 50% if any Survivor is Dying or Hooked!)
    if (this.egcActive && !this.trialFinished) {
      const anyVulnerable = this.survivors.some((s) => s.health === 'dying' || s.health === 'hooked');
      this.egcSlowed = anyVulnerable;
      const rate = anyVulnerable ? GAME_CONFIG.ENDGAME_SLOWDOWN_FACTOR : 1.0;
      this.egcRemaining = Math.max(0, this.egcRemaining - dt * rate);

      const elapsedFraction = 1 - this.egcRemaining / GAME_CONFIG.ENDGAME_COLLAPSE_SECONDS;
      this.vfx.setEndgameCollapseIntensity(0.08 + elapsedFraction * 0.92);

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
            this.vfx.spawnEntitySacrificeBurst(s.position.x, s.position.z);
            victims++;
          }
        }
        this.killer.carryingSurvivorId = null;
        this.egcKills += victims;
        if (victims > 0) {
          this.awardBP('sacrifice', victims * 750, 'The Eclipse สังเวยช่วง Dawn Collapse');
          this.audio.playEntitySacrificeRoar();
          this.onToast(`🔥 หมดเวลา Dawn Collapse! The Eclipse สังเวยผู้ที่เหลือ ${victims} คน!`, 4.2);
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
      h.mesh.position.copy(h.position);
      h.mesh.rotation.x -= dt * 19; // Rapid end-over-end axe spin!

      let hitSomething = false;

      // 1. Check Survivor hit!
      for (const surv of this.survivors) {
        if (surv.health !== 'healthy' && surv.health !== 'injured') continue;
        if (surv.insideLockerId) continue;
        const hDist = Math.hypot(h.position.x - surv.position.x, h.position.z - surv.position.z);
        if (hDist <= 0.6 && h.position.y >= 0.12 && h.position.y <= 1.88) {
          hitSomething = true;
          surv.triggerHitFlinch();
          const hitPos = { x: surv.position.x, y: 1.25, z: surv.position.z };
          this.vfx.spawnBloodPool(surv.position.x, surv.position.z);
          this.vfx.spawnBloodSpray(surv.position.x, 1.2, surv.position.z, 18);
          this.audio.playHatchetHit(true, 1, hitPos);

          if (surv.enduranceTimer > 0 && surv.health === 'injured') {
            surv.enduranceTimer = 0;
            surv.hitSpeedBoostTimer = GAME_CONFIG.SURVIVOR_HIT_BOOST_DURATION;
            this.audio.playDeadHardShield();
            this.onToast(`🛡️ ENDURANCE! ${surv.name} รับขวานขว้างไว้ได้และพุ่งหนี!`, 2.4);
          } else {
            this.audio.playSurvivorScream(1, hitPos, false);
            this.awardBP('deviousness', 450, 'ปาขวานโดนเหยื่อ (Hatchet Hit)');
            this.recordTutorialProgress('hit_survivor', 1);
            if (surv.health === 'healthy') {
              surv.health = 'injured';
              surv.hitSpeedBoostTimer = GAME_CONFIG.SURVIVOR_HIT_BOOST_DURATION;
              this.onToast(`🪓🩸 ขวานของ The Woodsman ปักเข้าที่ ${surv.name} (บาดเจ็บ)!`, 2.4);
            } else {
              surv.health = 'dying';
              surv.recoverProgress = 0;
              surv.healProgress = 0;
              surv.selfHealProgress = 0;
              if (this.corruptRemaining > 0) this.unblockCorruptGenerators();
              this.onToast(`🪓💥 ขวานระยะไกลของ The Woodsman ฟัน ${surv.name} ล้มลง!`, 2.8);
            }
          }
          break;
        }
      }

      // 2. Check Wall / Tree / Ground collision or expiration
      if (!hitSomething && (h.age > 3.5 || this.collision.hitsSolidProjectile(prev, h.position, 0.08))) {
        hitSomething = true;
        const dLocal = Math.hypot(h.position.x - this.localActor.position.x, h.position.z - this.localActor.position.z);
        this.audio.playHatchetHit(false, Math.max(0.1, 1 - dLocal / 28), {
          x: h.position.x,
          y: h.position.y,
          z: h.position.z,
        });
      }

      if (hitSomething) {
        this.scene.remove(h.mesh);
        disposeObject3D(h.mesh);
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
    }

    this.killer.inChase = anyInChase;
    const localChased =
      this.localActor.role === 'killer' ? this.killer.inChase : this.localActor.isPlayableOnMap() && this.localActor.inChase;
    if (localChased && !this.trialFinished) {
      if (this.localActor.role === 'survivor') {
        this.recordTutorialProgress('survive_chase', dt);
      }
      this.bpChaseTimer += dt;
      if (this.bpChaseTimer >= 3.0) {
        this.bpChaseTimer = 0;
        if (this.localActor.role === 'survivor') {
          this.awardBP('boldness', 140, 'ถ่วงเวลาใน Chase');
        } else {
          this.awardBP('hunter', 140, 'ไล่ล่าเหยื่อ (Chase)');
        }
      }
    } else {
      this.bpChaseTimer = 0;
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
    if (this.localActor.role !== 'survivor' || this.trialFinished) {
      this.skillCheck.update(dt, null);
      return;
    }

    if (this.localActor.health === 'hooked' && this.localActor.hookStages === 2 && this.localActor.sacrificeTimer <= 0) {
      this.skillCheck.update(dt, 'struggle');
    } else if (this.localRepairingGenId) {
      this.skillCheck.update(dt, 'generator');
    } else if (this.localHealingTargetId) {
      this.skillCheck.update(dt, 'heal');
    } else {
      this.skillCheck.update(dt, null);
    }
  }

  private updateAuras(): void {
    const isKiller = this.settings.playerRole === 'killer';
    const localSurv = !isKiller ? this.localActor : null;
    // Authentic DBD Locker Blindness: while hidden inside a locker, Survivor sees NO Auras!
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

    // Generators: Killer always sees incomplete/blocked Gens; Survivor sees them when channeling Map!
    for (const g of this.map.generators) {
      if (g.auraMesh) {
        g.auraMesh.visible =
          this.auraDebugOverride ||
          (isKiller && (g.state === 'incomplete' || g.state === 'blocked')) ||
          (mapActive && g.state === 'incomplete');
      }
    }

    // Hooks: visible to Killer while carrying a Survivor!
    const killerCarrying = isKiller && Boolean(this.killer.carryingSurvivorId);
    for (const h of this.map.hooks) {
      if (h.auraMesh) {
        h.auraMesh.visible = this.auraDebugOverride || (killerCarrying && h.state === 'ready');
      }
    }

    // Exit Gates: visible when powered OR when Survivor channels Map (suppressed by Locker Blindness)!
    for (const gate of this.map.exitGates) {
      if (gate.auraMesh) {
        gate.auraMesh.visible = this.auraDebugOverride || (!localBlindInLocker && (this.gatesPowered || mapActive));
      }
    }

    // Pallets & Windows: Windows of Opportunity (Tier I: 22m / II: 26m / III: 30m)!
    const wooRange = this.getPerkTier('windows_of_opportunity') === 3 ? 30 : this.getPerkTier('windows_of_opportunity') === 2 ? 26 : 22;
    for (const pal of this.map.pallets) {
      if (!pal.auraMesh) continue;
      const showWOO =
        hasWOO &&
        pal.state !== 'broken' &&
        localSurv !== null &&
        Math.hypot(pal.position.x - localSurv.position.x, pal.position.z - localSurv.position.z) <= wooRange;
      pal.auraMesh.visible = this.auraDebugOverride || showWOO;
    }
    for (const win of this.map.windows) {
      if (!win.auraMesh) continue;
      const showWOO =
        hasWOO &&
        win.state === 'open' &&
        localSurv !== null &&
        Math.hypot(win.position.x - localSurv.position.x, win.position.z - localSurv.position.z) <= wooRange;
      win.auraMesh.visible = this.auraDebugOverride || showWOO;
    }

    // Lockers: Huntress sees white Auras on empty Lockers when low on Hatchets (<= 2)!
    const huntressNeedsReload = isKiller && this.killer.killerId === 'huntress' && this.killer.hatchets <= 2;
    for (const lock of this.map.lockers) {
      if (lock.auraMesh) {
        lock.auraMesh.visible = this.auraDebugOverride || (huntressNeedsReload && lock.state === 'empty');
      }
    }
    for (const chest of this.map.chests) {
      if (chest.auraMesh) {
        chest.auraMesh.visible = this.auraDebugOverride;
      }
    }

    // Bear Traps: The Trapper always sees crimson Auras of all on-map traps!
    const isTrapperPlayer = isKiller && this.killer.killerId === 'trapper';
    for (const trap of this.bearTraps) {
      trap.auraMesh.visible = (this.auraDebugOverride || isTrapperPlayer) && trap.state !== 'carried';
    }

    // Hatch Aura: shown in Aura Debug OR when Survivor channels Map!
    for (const h of this.map.hatchSpots) {
      if (h.auraMesh) {
        h.auraMesh.visible = (this.auraDebugOverride || mapActive) && h.mesh.visible;
      }
    }

    // Survivor Auras:
    // - For Survivor player: Hooked/Dying teammates (crimson), Bond (<36m yellow), Kindred (all teammates while anyone hooked)
    // - For Killer player: Barbecue & Chilli (>28m after hook), Bitter Murmur (after Gen completion)
    for (const s of this.survivors) {
      if (isKiller) {
        // Authentic DBD: Lockers completely block ALL Killer Aura Reading (BBQ & Chilli, Bitter Murmur, etc.)!
        const revealed =
          !s.insideLockerId &&
          (s.trappedInId !== null ||
            (this.bbqAuraTimer > 0 && this.bbqRevealIds.has(s.id)) ||
            (this.bitterMurmurTimer > 0 && this.bitterRevealIds.has(s.id)));
        s.setAuraVisible(revealed && s.isPlayableOnMap(), 0xff2820);
      } else {
        if (s.id === this.localActor.id || !s.isPlayableOnMap() || localBlindInLocker) {
          s.setAuraVisible(false);
          continue;
        }
        if (s.health === 'hooked' || s.health === 'dying' || s.trappedInId !== null) {
          s.setAuraVisible(true, 0xff3b28);
        } else {
          const bondRange = this.getPerkTier('bond') === 3 ? 36 : this.getPerkTier('bond') === 2 ? 32 : 28;
          const d = Math.hypot(s.position.x - this.localActor.position.x, s.position.z - this.localActor.position.z);
          // Authentic DBD Basekit Rule: while YOU are hooked, you see ALL living teammates' Auras across the entire map!
          const isLocalHooked = localSurv?.health === 'hooked';
          const showAllyYellow = isLocalHooked || (hasBond && d <= bondRange) || kindredActive;
          s.setAuraVisible(showAllyYellow, 0xffd24c);
        }
      }
    }

    // Killer Aura (for Survivor player): Key channeling (<24m) OR Kindred (checks ALL hooked survivors!)
    if (!isKiller && localSurv) {
      const kindredRange = this.getPerkTier('kindred') === 3 ? 16 : this.getPerkTier('kindred') === 2 ? 14 : 12;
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

  private computeLocalPrompt(): void {
    const actor = this.localActor;
    if (!actor.isPlayableOnMap() || actor.isBusy()) return;

    if (actor.role === 'survivor') {
      if (actor.carriedByKiller) {
        this.localPromptTitle = 'กำลังถูก Killer อุ้ม!';
        this.localPromptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อดิ้น (Wiggle)';
        return;
      }
      if (actor.health === 'hooked') {
        if (actor.sacrificeTimer > 0) {
          this.localPromptTitle = '💀 THE ECLIPSE กำลังสังเวย...';
          this.localPromptSub = 'แสงแรกไม่เคยมาถึง (Claimed By The Eclipse)';
          return;
        }
        if (actor.antiCampProgress >= 1) {
          this.localPromptTitle = '⚡ เกจ Anti-Face-Camp เต็ม 100%!';
          this.localPromptSub = 'กด [Space / E] เพื่อปลดตัวเองลงจากตะขอทันที (+Endurance 5 วิ)!';
          return;
        }
        this.localPromptTitle = `ถูกแขวนบนตะขอ (Hook Stage ${actor.hookStages}/3)`;
        this.localPromptSub =
          actor.hookStages === 2
            ? 'กด [Space] ให้ตรงจังหวะ Struggle Skill Check เพื่อดันกรงเล็บ The Eclipse!'
            : 'รอเพื่อนมาช่วย (มองเห็นออร่าเพื่อนทั้งแผนที่) • หรือกด [E / คลิกซ้าย] ค้าง พยายามหลุด (4%)';
        return;
      }
      if (this.activeHatch && this.activeHatch.state === 'open') {
        const dH = Math.hypot(actor.position.x - this.activeHatch.position.x, actor.position.z - this.activeHatch.position.z);
        if (dH <= GAME_CONFIG.HATCH_INTERACT_RANGE) {
          this.localPromptTitle = 'ช่องทางหลบหนีพิเศษ (The Hatch)';
          this.localPromptSub = 'กด [Space / E] กระโดดลง Hatch เพื่อหลบหนีทันที!';
          return;
        }
      }
      if (
        this.activeHatch &&
        this.activeHatch.state === 'closed' &&
        actor.equippedItem === 'key' &&
        actor.itemCharges > 0
      ) {
        const dH = Math.hypot(actor.position.x - this.activeHatch.position.x, actor.position.z - this.activeHatch.position.z);
        if (dH <= GAME_CONFIG.HATCH_INTERACT_RANGE) {
          this.localPromptTitle = 'Hatch ถูกปิดอยู่ — มีกุญแจผี (Skeleton Key)!';
          this.localPromptSub = 'กด [E / คลิกขวา / F] ค้างไว้เพื่อไขเปิด Hatch หลบหนี!';
          return;
        }
      }
      if (actor.health === 'dying') {
        this.localPromptTitle = 'สถานะล้ม (Dying State)';
        this.localPromptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อพักฟื้น (Recover สูงสุด 95%) หรือคลานหนี';
        return;
      }
      if (actor.insideLockerId) {
        this.localPromptTitle =
          actor.lockerCrowCount > 0
            ? `🚪 กำลังซ่อนในตู้ Locker • 🐦 อีกา (${actor.lockerCrowCount}/3)!`
            : '🚪 กำลังซ่อนตัวในตู้ Locker (ตาบอด — ซ่อนออร่า)';
        this.localPromptSub =
          actor.lockerCrowCount >= 3
            ? '⚠️ อีกากำลังแจ้งตำแหน่งให้ Killer! กด [Space] ออกช้า หรือ [Shift + Space] พุ่งออกทันที!'
            : 'กด [Space] ค่อยๆ ออกจากตู้ (เงียบ) • กด [Shift + Space] พุ่งออกจากตู้เร็ว (เสียงดัง!)';
        return;
      }
      if (actor.trappedInId) {
        this.localPromptTitle = '🪤 ติดกับดักหมี (Trapped!)';
        this.localPromptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อแงะกับดักหมีให้หลุดก่อน Killer มาถึง!';
        return;
      }

      // Check nearby teammates to rescue from Bear Trap / unhook / heal
      for (const ally of this.survivors) {
        if (ally.id === actor.id) continue;
        const d = Math.hypot(actor.position.x - ally.position.x, actor.position.z - ally.position.z);
        if (d <= 2.15 && ally.trappedInId) {
          this.localPromptTitle = `🪤 ${ally.name} (ติดกับดักหมี!)`;
          this.localPromptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อแงะกับดักช่วยเพื่อนทันที';
          return;
        }
        if (d <= 2.2 && ally.health === 'hooked' && ally.sacrificeTimer <= 0) {
          this.localPromptTitle = `${ally.name} (ถูกแขวนบนตะขอ)`;
          this.localPromptSub = 'กด [E / คลิกซ้าย] เพื่อช่วยเพื่อนลงจากตะขอ (Unhook)';
          return;
        }
        if (d <= 2.0 && (ally.health === 'injured' || (ally.health === 'dying' && !ally.carriedByKiller))) {
          this.localPromptTitle = `${ally.name} (${ally.health === 'dying' ? 'ล้ม' : 'บาดเจ็บ'})`;
          this.localPromptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อรักษาเพื่อน (Heal)';
          return;
        }
      }

      // Check Armed Bear Traps (Disarm prompt!)
      for (const trap of this.bearTraps) {
        if (trap.state !== 'armed') continue;
        const dT = Math.hypot(actor.position.x - trap.position.x, actor.position.z - trap.position.z);
        if (dT <= 1.9 && dT > 0.72) {
          this.localPromptTitle = '🪤 กับดักหมีพร้อมทำงาน (Armed Bear Trap)';
          this.localPromptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อปลดชนวนกับดัก (Disarm — จะส่งเสียงแจ้งเตือน Killer)';
          return;
        }
      }

      // Check Generators (including Corrupt Intervention blocked notice!)
      for (const gen of this.map.generators) {
        if (gen.state === 'completed') continue;
        if (Math.hypot(actor.position.x - gen.position.x, actor.position.z - gen.position.z) <= 2.3) {
          if (gen.state === 'blocked') {
            this.localPromptTitle = `🕸️ ${gen.labelTh} (ถูก The Eclipse ล็อก!)`;
            this.localPromptSub = `Eclipse Seal เหลือเวลาอีก ${Math.ceil(this.corruptRemaining)} วินาที`;
            return;
          }
          this.localPromptTitle = `${gen.labelTh} (${Math.round(gen.progress * 100)}%)`;
          this.localPromptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อซ่อม Generator • กด [Space] ตอนมี Skill Check';
          return;
        }
      }

      // Check Supply Chests
      for (const chest of this.map.chests) {
        if (chest.state !== 'closed') continue;
        if (Math.hypot(actor.position.x - chest.position.x, actor.position.z - chest.position.z) <= 2.05) {
          this.localPromptTitle = chest.labelTh;
          this.localPromptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อค้นหาไอเทม (Med-Kit / ไฟฉาย / กล่องเครื่องมือ / แผนที่ / กุญแจ)';
          return;
        }
      }

      // Check Toolbox Hook Sabotage prompt
      if (actor.equippedItem === 'toolbox' && actor.itemCharges > 0) {
        for (const hook of this.map.hooks) {
          if (hook.state !== 'ready') continue;
          if (Math.hypot(actor.position.x - hook.position.x, actor.position.z - hook.position.z) <= 2.2) {
            this.localPromptTitle = `${hook.labelTh} — 🧰 Toolbox พร้อมใช้งาน`;
            this.localPromptSub = 'กด [คลิกขวา / F] ค้างไว้เพื่อทำลายตะขอชั่วคราว (Sabotage 30 วิ)';
            return;
          }
        }
      }

      // Check Powered Exit Gates
      if (this.gatesPowered) {
        for (const gate of this.map.exitGates) {
          if (gate.state !== 'powered') continue;
          if (Math.hypot(actor.position.x - gate.switchPosition.x, actor.position.z - gate.switchPosition.z) <= 2.4) {
            this.localPromptTitle = `${gate.labelTh} (${Math.round(gate.progress * 100)}%)`;
            this.localPromptSub = 'กด [E / คลิกซ้าย] ค้างไว้เพื่อสับสวิตช์เปิดประตู';
            return;
          }
        }
      }

      // Check Pallet / Window / Locker
      for (const pal of this.map.pallets) {
        if (pal.state === 'broken') continue;
        if (Math.hypot(actor.position.x - pal.position.x, actor.position.z - pal.position.z) <= 2.05) {
          this.localPromptTitle = pal.labelTh;
          this.localPromptSub = pal.state === 'up' ? 'กด [Space] เพื่อทิ้ง Pallet ขวาง Killer' : 'กด [Space] เพื่อกระโดดข้าม Pallet';
          return;
        }
      }
      for (const win of this.map.windows) {
        if (Math.hypot(actor.position.x - win.position.x, actor.position.z - win.position.z) <= 1.75) {
          this.localPromptTitle = win.labelTh;
          this.localPromptSub = win.state === 'blocked' ? 'ถูก The Eclipse ล็อกชั่วคราว!' : 'กด [Space] เพื่อกระโดดข้ามหน้าต่าง (Vault)';
          return;
        }
      }
      for (const lock of this.map.lockers) {
        if (!isInFrontOfLocker(actor.position.x, actor.position.z, lock, GAME_CONFIG.LOCKER_INTERACT_RANGE)) continue;
        this.localPromptTitle = lock.labelTh;
        this.localPromptSub =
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
            this.localPromptTitle = win.labelTh;
            this.localPromptSub = 'กด [E / Space] เพื่อข้ามหน้าต่าง (ขณะล่องหน)';
            return;
          }
        }
        return;
      }
      if (!actor.carryingSurvivorId && this.activeHatch && this.activeHatch.state === 'open') {
        const dH = Math.hypot(actor.position.x - this.activeHatch.position.x, actor.position.z - this.activeHatch.position.z);
        if (dH <= GAME_CONFIG.HATCH_INTERACT_RANGE + 0.15) {
          this.localPromptTitle = 'ช่องทางหลบหนีพิเศษ (The Hatch — เปิดอยู่)';
          this.localPromptSub = 'กด [E / Space] เหยียบปิด Hatch และเริ่ม Dawn Collapse ทันที!';
          return;
        }
      }

      if (actor.carryingSurvivorId) {
        for (const h of this.map.hooks) {
          if (h.state !== 'ready') continue;
          if (Math.hypot(actor.position.x - h.position.x, actor.position.z - h.position.z) <= 2.35) {
            this.localPromptTitle = h.labelTh;
            this.localPromptSub = 'กด [E / Space] เพื่อแขวน Survivor บนตะขอ';
            return;
          }
        }
        this.localPromptTitle = 'กำลังอุ้ม Survivor';
        this.localPromptSub = 'เดินไปยังตะขอสีส้มเรืองแสง (Hook) เพื่อนำไปแขวนก่อนดิ้นหลุด!';
        return;
      }

      if (actor.killerId === 'trapper') {
        for (const s of this.survivors) {
          if (!s.trappedInId) continue;
          if (Math.hypot(actor.position.x - s.position.x, actor.position.z - s.position.z) <= 2.2) {
            this.localPromptTitle = `🪤 ${s.name} (ติดกับดักหมี!)`;
            this.localPromptSub = 'กด [E / Space] เพื่อยกขึ้นบ่าทันที (Grab)';
            return;
          }
        }
      }

      for (const s of this.survivors) {
        if (s.health !== 'dying' || s.carriedByKiller) continue;
        if (Math.hypot(actor.position.x - s.position.x, actor.position.z - s.position.z) <= 2.1) {
          this.localPromptTitle = `${s.name} (ล้มอยู่บนพื้น)`;
          this.localPromptSub = actor.isCloaked
            ? '🔔 กด [คลิกขวา/F] ปรากฏตัว (Uncloak) ก่อนเพื่ออุ้ม'
            : 'กด [E / Space] เพื่ออุ้มไปแขวน Hook';
          return;
        }
      }

      for (const pal of this.map.pallets) {
        if (pal.state !== 'dropped') continue;
        if (Math.hypot(actor.position.x - pal.position.x, actor.position.z - pal.position.z) <= 2.25) {
          this.localPromptTitle = `${pal.labelTh} (ขวางทาง)`;
          this.localPromptSub = 'กด [E / Space] เพื่อเตะทำลาย Pallet';
          return;
        }
      }

      for (const gen of this.map.generators) {
        if (gen.state !== 'incomplete' || gen.progress <= 0.02 || gen.regressing) continue;
        if (Math.hypot(actor.position.x - gen.position.x, actor.position.z - gen.position.z) <= 2.35) {
          this.localPromptTitle = `${gen.labelTh} (${Math.round(gen.progress * 100)}%)`;
          this.localPromptSub = 'กด [E / Space] เพื่อเตะทำลายความคืบหน้า Generator';
          return;
        }
      }

      for (const win of this.map.windows) {
        if (Math.hypot(actor.position.x - win.position.x, actor.position.z - win.position.z) <= 1.75) {
          this.localPromptTitle = win.labelTh;
          this.localPromptSub = 'กด [E / Space] เพื่อข้ามหน้าต่าง';
          return;
        }
      }

      for (const lock of this.map.lockers) {
        if (!isInFrontOfLocker(actor.position.x, actor.position.z, lock, 2.05)) continue;
        this.localPromptTitle = lock.labelTh;
        this.localPromptSub =
          actor.killerId === 'huntress' && actor.hatchets < actor.hatchetMax
            ? `กด [E / Space] เพื่อเติมขวานขว้าง (${actor.hatchets}/${actor.hatchetMax} → 5/5) หรือตรวจตู้`
            : 'กด [E / Space] เพื่อเปิดตรวจตู้ Locker (1.5 วิ)';
        return;
      }

      if (actor.killerId === 'trapper') {
        for (const trap of this.bearTraps) {
          if (trap.state !== 'disarmed') continue;
          if (Math.hypot(actor.position.x - trap.position.x, actor.position.z - trap.position.z) <= 2.15) {
            this.localPromptTitle = '🪤 กับดักเหล็ก (ยังไม่กาง)';
            this.localPromptSub =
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
    if (this.trialFinished) return;
    const activeCount = this.survivors.filter((s) => s.isPlayableOnMap()).length;
    if (activeCount > 0) return;

    this.trialFinished = true;
    const escapedCount = this.survivors.filter((s) => s.health === 'escaped').length;
    const sacrificedCount = this.survivors.filter((s) => s.health === 'sacrificed').length;

    let outcomeTitleTh = '';
    let outcomeSubtitleTh = '';
    let isVictory = false;

    if (this.settings.playerRole === 'survivor') {
      const playerEscaped = this.localActor.health === 'escaped';
      isVictory = playerEscaped;
      outcomeTitleTh = playerEscaped ? 'รอดชีวิต! (ESCAPED)' : 'ถูกสังเวย (SACRIFICED)';
      outcomeSubtitleTh = `ผู้รอดชีวิตหนีรอด ${escapedCount} คน • ถูกสังเวย ${sacrificedCount} คน`;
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
      outcomeSubtitleTh = `สังเวยได้ ${sacrificedCount} / 4 คน • หลบหนี ${escapedCount} คน`;
    }

    const playerEscaped = this.settings.playerRole === 'survivor' && this.localActor.health === 'escaped';

    // Tutorial Drills should NEVER alter ranked Grade Pips, MMR, BP Offerings, or item stock if the match ends early!
    let progressionReward: TrialSummary['progression'] = undefined;
    if (!this.settings.tutorialDrillId) {
      progressionReward = this.progression.recordTrialCompletion({
        role: this.settings.playerRole,
        categoryTotals: this.scoreTotals,
        escaped: playerEscaped,
        sacrificedCount,
        gensCompleted: this.gensCompleted,
        totalHooks: this.totalHooks,
        mode: 'bots',
        killerId: this.killer.killerId,
        isVictory,
        outcomeTitleTh,
        escapedCount,
      });

      if (this.settings.playerRole === 'survivor') {
        this.progression.resolveMatchItemInventory({
          broughtItem: this.localBroughtItem,
          finalItem: this.localActor.equippedItem,
          escaped: playerEscaped,
          depleted: this.localItemDepleted,
        });
      }
    } else {
      outcomeTitleTh = '🎓 จบด่านฝึกสอนก่อนครบภารกิจ';
      outcomeSubtitleTh = 'ไม่เสียแต้ม Grade / MMR — กดเริ่มใหม่เพื่อฝึกทำภารกิจให้ครบทุกข้อ!';
    }

    this.summary = {
      finished: true,
      playerRole: this.settings.playerRole,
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
      survivors: this.survivors.map((s) => ({
        name: s.name,
        isPlayer: !s.isBot,
        health: s.health,
        hookStages: s.hookStages,
      })),
      progression: progressionReward,
    };
  }

  private updateCamera(dt: number): void {
    if (this.localActor.role === 'killer') {
      this.camFeel.updateKillerFPS(dt, this.animClock, this.camera, this.killer, this.killerViewModel);
      return;
    }

    // Survivor TPS Orbit Camera (or Spectate remaining bot if local player escaped/sacrificed)
    let focusActor = this.localActor;
    if (!focusActor.isPlayableOnMap()) {
      const alive = this.survivors.filter((s) => s.isPlayableOnMap());
      if (alive.length > 0) {
        focusActor = alive[this.spectateIndex % alive.length];
      }
    }

    const localLocker = this.localActor.insideLockerId
      ? (this.map.lockers.find((l) => l.id === this.localActor.insideLockerId) ?? null)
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
    if (alive.length > 0) {
      return alive[this.spectateIndex % alive.length];
    }
    return null;
  }

  private computeTerrorIntensity(focusSurv: CharacterActor | null): number {
    if (!focusSurv || !focusSurv.isPlayableOnMap()) return 0;
    // The Wraith is Undetectable (0m Terror Radius!) while Cloaked!
    if (this.killer.isCloaked) return 0;
    const radius = KILLER_BY_ID[this.killer.killerId].terrorRadius;
    const d = Math.hypot(
      focusSurv.position.x - this.killer.position.x,
      focusSurv.position.z - this.killer.position.z,
    );
    if (d >= radius) return focusSurv.inChase ? 0.65 : 0;
    const prox = Math.max(0, 1 - d / radius);
    // Authentic DBD 32m -> 24m -> 16m -> 8m audible & visual heartbeat curve!
    let intensity = Math.pow(prox, 1.32);
    if (focusSurv.inChase) {
      intensity = Math.max(intensity, 0.72);
    }
    return Math.min(1, intensity);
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
    if (!bestGen) {
      return { distance: 999, progress: 0, pos: null, regressing: false };
    }
    return {
      distance: bestDist,
      progress: bestGen.state === 'completed' ? 1 : bestGen.progress,
      pos: { x: bestGen.position.x, y: 1.0, z: bestGen.position.z },
      regressing: Boolean(bestGen.regressing),
    };
  }

  private getZoneName(x: number, z: number): string {
    for (const zDef of this.map.zones) {
      if (x >= zDef.minX && x <= zDef.maxX && z >= zDef.minZ && z <= zDef.maxZ) {
        return `${zDef.nameTh} (${zDef.nameEn})`;
      }
    }
    return 'ป่าหมอกรอบนอก (Outer Woods)';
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

    return {
      playerRole: this.settings.playerRole,
      killerId: this.killer.killerId,
      killerPowerHud: this.buildKillerPowerHud(),
      spectatingName,
      gensRemaining: Math.max(0, GAME_CONFIG.GENERATORS_REQUIRED - this.gensCompleted),
      gensTotal: GAME_CONFIG.GENERATORS_REQUIRED,
      gatesPowered: this.gatesPowered,
      egcActive: this.egcActive,
      egcRemaining: this.egcRemaining,
      egcSlowed: this.egcSlowed,
      hatchState: this.activeHatch ? this.activeHatch.state : 'hidden',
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
        isPlayer: !s.isBot,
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
      zoneName: this.getZoneName(this.localActor.position.x, this.localActor.position.z),
      x: this.localActor.position.x,
      z: this.localActor.position.z,
      promptTitle: this.localPromptTitle,
      promptSub: this.localPromptSub,
      activeAction: this.localActiveAction,
      skillCheck: this.skillCheck.getSnapshot(),
      scoreFeed: this.scoreFeed.map((e) => ({ ...e })),
      totalBpThisTrial: Object.values(this.scoreTotals).reduce((s, v) => s + (v ?? 0), 0),
      tutorialHud: this.settings.tutorialDrillId
        ? {
            drillId: this.settings.tutorialDrillId,
            levelLabelTh: TUTORIAL_DRILL_BY_ID[this.settings.tutorialDrillId].levelLabelTh,
            titleTh: TUTORIAL_DRILL_BY_ID[this.settings.tutorialDrillId].titleTh,
            bpReward: TUTORIAL_DRILL_BY_ID[this.settings.tutorialDrillId].bpReward,
            completed: this.tutorialCompleted,
            steps: this.tutorialSteps.map((st) => ({ ...st })),
          }
        : null,
      summary: this.summary,
    };
  }

  private buildKillerPowerHud(): KillerPowerHud {
    const k = this.killer;
    const def = KILLER_BY_ID[k.killerId];
    let countText = '';
    let statusText = '';
    let chargePct = 0;
    let overdriveActive = false;
    let cooldownActive = false;
    let hasteActive = false;
    const hasCd = k.powerCooldownTimer > 0 && k.powerCooldownKind !== 'none';

    if (k.killerId === 'trapper') {
      const armedCount = this.bearTraps.filter((t) => t.state === 'armed' || t.state === 'trapped').length;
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
                : `กำลังฟื้นชาร์จ Blink (${(NURSE_BLINK_CONFIG.RECHARGE_SECONDS - k.blinkRechargeTimer).toFixed(1)}s)...`;
      chargePct = k.blinkCharging
        ? Math.round(k.blinkCharge * 100)
        : k.blinkFatigueTimer > 0
          ? Math.round((1 - k.blinkFatigueTimer / Math.max(0.5, k.blinkFatigueDuration)) * 100)
          : k.blinkCharges < k.blinkMaxCharges && k.blinkUsedCount === 0
            ? Math.round(((k.blinkCharges + k.blinkRechargeTimer / NURSE_BLINK_CONFIG.RECHARGE_SECONDS) / k.blinkMaxCharges) * 100)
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
          ? Math.round((1 - k.chainsawBumpTimer / Math.max(0.5, k.chainsawBumpDuration)) * 100)
          : hasCd
            ? Math.round((1 - k.powerCooldownTimer / Math.max(0.1, k.powerCooldownDuration)) * 100)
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
    return actor.perks.map((id) => {
      const def = ALL_PERKS_MAP[id];
      let active = false;
      let cooldownSec = 0;
      let ready = true;

      if (id === 'sprint_burst' || id === 'lithe' || id === 'dead_hard') {
        cooldownSec = Math.ceil(actor.exhaustedTimer);
        active = id === 'dead_hard' ? actor.enduranceTimer > 0 : actor.sprintBoostTimer > 0;
        ready =
          cooldownSec === 0 &&
          (id !== 'dead_hard' || (actor.health === 'injured' && actor.stance === 'sprint'));
      } else if (id === 'kindred') {
        active = this.survivors.some((s) => s.health === 'hooked');
      } else if (id === 'windows_of_opportunity' || id === 'bond' || id === 'sloppy_butcher' || id === 'jolt') {
        active = true;
      } else if (id === 'corrupt_intervention') {
        active = this.corruptRemaining > 0;
        cooldownSec = Math.ceil(this.corruptRemaining);
        ready = active;
      } else if (id === 'barbecue_and_chilli') {
        active = this.bbqAuraTimer > 0;
        cooldownSec = Math.ceil(this.bbqAuraTimer);
      } else if (id === 'bitter_murmur') {
        active = this.bitterMurmurTimer > 0;
        cooldownSec = Math.ceil(this.bitterMurmurTimer);
      }

      return {
        id,
        icon: def.icon,
        nameEn: def.nameEn,
        nameTh: def.nameTh,
        tier: this.getPerkTier(id),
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
    this.camera.remove(this.killerViewModel.root);
    disposeObject3D(this.killerViewModel.root);
    if (this.blinkReticle) {
      this.scene.remove(this.blinkReticle.group);
      disposeObject3D(this.blinkReticle.group);
      this.blinkReticle = null;
    }
    for (const trap of this.bearTraps) {
      this.scene.remove(trap.mesh);
      disposeObject3D(trap.mesh);
    }
    this.bearTraps = [];
    for (const h of this.hatchets) {
      this.scene.remove(h.mesh);
      disposeObject3D(h.mesh);
    }
    this.hatchets = [];
    for (const s of this.survivors) {
      s.dispose(this.scene);
    }
    this.survivors = [];
    this.killer.dispose(this.scene);
    this.vfx.dispose();
    this.audio.silenceContinuousLoops();
  }
}
