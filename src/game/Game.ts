import * as THREE from 'three';
import { SpatialAudio } from '../audio/SpatialAudio';
import { EventBus } from '../core/EventBus';
import { GAME_CONFIG, type GameMode, type GameRole, type MapId, type TrialSettings } from '../core/GameConfig';
import { InputManager } from '../core/InputManager';
import {
  registerNativeBackHandler,
  requestMobileLandscapeFullscreen,
  setHapticsEnabled,
  shouldShowTouchHud,
  syncMobileUiBodyClass,
} from '../core/MobilePlatform';
import { type GameSettings, type MaxFpsLimit, SettingsManager } from '../core/SettingsManager';
import type { PalletEntity, WorldInteractable } from '../core/Types';
import { CharacterAssetManager } from '../engine/CharacterAssetManager';
import { RenderEngine } from '../engine/RenderEngine';
import { KILLER_BY_ID } from '../killers/KillersData';
import { MultiplayerClient } from '../net/MultiplayerClient';
import type { MatchStartPayload } from '../net/NetProtocol';
import { loadSavedLoadout } from '../perks/PerksData';
import { ProgressionManager } from '../progression/ProgressionManager';
import { TUTORIAL_DRILL_BY_ID, type TutorialDrillId } from '../progression/TutorialDrills';
import { BloodwebUI } from '../ui/BloodwebUI';
import { LoadingScreenUI } from '../ui/LoadingScreenUI';
import { LoadoutUI } from '../ui/LoadoutUI';
import { MobileTouchHUD } from '../ui/MobileTouchHUD';
import { ModelStudioUI } from '../ui/ModelStudioUI';
import { MultiplayerLobbyUI } from '../ui/MultiplayerLobbyUI';
import { SandboxHUD } from '../ui/SandboxHUD';
import { SettingsUI } from '../ui/SettingsUI';
import { CollisionWorld } from '../world/CollisionWorld';
import { generateRandomMapSeed } from '../world/DynamicMapSpawner';
import { type BuiltMap, MapBuilder } from '../world/MapBuilder';
import { DEFAULT_MAP_SEED, getMapLayout } from '../world/MapLayoutData';
import { OnlineTrialManager } from './OnlineTrialManager';
import { PlayerController } from './PlayerController';
import { TrialManager } from './TrialManager';

export class Game {
  private eventBus: EventBus;
  private renderEngine: RenderEngine;
  private collision: CollisionWorld;
  private mapBuilder: MapBuilder;
  private currentMapId: MapId = 'blackforge';
  private currentMapSeed: number = DEFAULT_MAP_SEED;
  private map: BuiltMap;
  private input: InputManager;
  private sandboxPlayer: PlayerController;
  private trialManager: TrialManager | null = null;
  private onlineTrialManager: OnlineTrialManager | null = null;
  private mpClient: MultiplayerClient;
  private mpLobbyUI: MultiplayerLobbyUI;
  private unsubscribeMpClient: () => void;
  private unsubscribeProgression!: () => void;
  private unsubscribeSettings!: () => void;
  private pendingMatchStart: MatchStartPayload | null = null;
  private wasReconnectingInTrial = false;
  private uiRootEl: HTMLElement;
  private audio: SpatialAudio;
  private assetManager: CharacterAssetManager;
  private hud: SandboxHUD;
  private mobileHud: MobileTouchHUD;
  private unsubscribeNativeBack!: () => void;
  private handleViewportResize = (): void => {
    syncMobileUiBodyClass(this.settingsManager?.get().touchControlsMode ?? 'auto');
  };
  private studioUI: ModelStudioUI;
  private loadoutUI: LoadoutUI;
  private bloodwebUI: BloodwebUI;
  private settingsManager: SettingsManager;
  private settingsUI: SettingsUI;
  private progression: ProgressionManager;
  private loadingUI: LoadingScreenUI;
  private sandboxCamFwd = new THREE.Vector3();
  private sandboxCamUp = new THREE.Vector3(0, 1, 0);

  private isLoading = false;
  private activeMode: GameMode = 'sandbox';
  private activeTrialSettings: TrialSettings | null = null;
  private uiMode: 'menu' | 'playing' | 'studio' | 'summary' = 'menu';
  private returnModeAfterStudio: 'menu' | 'playing' = 'menu';
  private summaryShown = false;

  private auraEnabled = false;
  private rafId = 0;
  private lastTime = 0;
  private lastRenderStamp = 0;
  private maxFps: MaxFpsLimit = 120;
  private elapsed = 0;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private currentFps = 60;
  private nearestInteractable: WorldInteractable | null = null;

  constructor(container: HTMLElement, uiRoot: HTMLElement) {
    this.uiRootEl = uiRoot;
    this.eventBus = new EventBus();
    this.loadingUI = new LoadingScreenUI(uiRoot);
    this.renderEngine = new RenderEngine(container);
    this.collision = new CollisionWorld();
    this.audio = new SpatialAudio();
    this.assetManager = new CharacterAssetManager();

    this.mapBuilder = new MapBuilder(this.renderEngine.scene, this.collision);
    this.map = this.mapBuilder.buildMap('blackforge');
    this.renderEngine.applyMapTheme(getMapLayout('blackforge').theme);

    this.input = new InputManager(this.renderEngine.renderer.domElement, this.eventBus);
    this.mobileHud = new MobileTouchHUD(uiRoot, this.input);
    this.unsubscribeNativeBack = registerNativeBackHandler(() => this.handleNativeBackButton());
    window.addEventListener('resize', this.handleViewportResize);
    window.addEventListener('orientationchange', this.handleViewportResize);

    // Sandbox & Model Studio character controller (also holds loaded .glb/.fbx templates!)
    this.sandboxPlayer = new PlayerController(
      this.renderEngine.scene,
      this.renderEngine.camera,
      this.collision,
      this.eventBus,
      this.map.survivorSpawns[0],
      'survivor',
    );

    this.progression = new ProgressionManager();
    this.settingsManager = new SettingsManager();

    this.settingsUI = new SettingsUI(uiRoot, this.settingsManager, {
      onTestSfx: () => this.audio.playTestSfx(),
      onTestMusic: () => this.audio.playTestTerror(),
      onToast: (msg, dur) => this.hud.showToast(msg, dur),
      onClose: () => this.syncModalBlockState(),
    });

    this.bloodwebUI = new BloodwebUI(uiRoot, this.progression, {
      onPurchase: () => {
        this.audio.init();
        this.audio.playBloodwebPurchase();
      },
      onEntityConsume: () => {
        this.audio.init();
        this.audio.playBloodwebEntityConsume();
      },
      onLevelUp: () => {
        this.audio.init();
        this.audio.playBloodwebLevelUp();
      },
      onToast: (msg, dur) => this.hud.showToast(msg, dur),
      onClose: () => this.syncModalBlockState(),
    });

    this.loadoutUI = new LoadoutUI(
      uiRoot,
      loadSavedLoadout(),
      this.progression,
      (updated) => {
        this.hud.updateLobbyLoadoutSummary(updated);
        this.mpLobbyUI.syncLoadoutIfInRoom();
      },
      (tab) => this.openBloodweb(tab),
      () => this.syncModalBlockState(),
    );

    this.mpClient = new MultiplayerClient();
    this.mpLobbyUI = new MultiplayerLobbyUI(uiRoot, this.mpClient, {
      getLoadout: () => this.loadoutUI.getLoadout(),
      getProgression: () => this.progression,
      onSelectKillerId: (id) => this.loadoutUI.setKillerId(id, false),
      onOpenLoadout: (tab) => this.openLoadout(tab),
      onToast: (msg, dur) => this.hud.showToast(msg, dur),
      onClose: () => this.syncModalBlockState(),
    });
    this.unsubscribeMpClient = this.mpClient.subscribe({
      onMatchStart: (payload) => {
        const isReconnectResume = this.wasReconnectingInTrial;
        this.wasReconnectingInTrial = false;
        if (this.isLoading) {
          this.pendingMatchStart = payload;
        } else {
          void this.startOnlineTrial(payload, isReconnectResume);
        }
      },
      onRoomState: (room) => {
        if (
          this.wasReconnectingInTrial &&
          room.phase !== 'playing' &&
          this.activeMode === 'online_trial' &&
          this.onlineTrialManager &&
          !this.summaryShown
        ) {
          this.wasReconnectingInTrial = false;
          this.hud.showToast('ℹ️ การแข่งขันจบรอบแล้วขณะที่คุณหลุดการเชื่อมต่อ — กลับสู่ห้องรอ', 3.8);
          this.returnToLobby(true);
          this.openMultiplayerLobby();
        }
      },
      onStatusChange: (status) => {
        if (this.activeMode !== 'online_trial' || !this.onlineTrialManager || this.summaryShown) return;
        if (status === 'reconnecting') {
          this.wasReconnectingInTrial = true;
          this.hud.showToast(
            '🔄 การเชื่อมต่อหลุดชั่วคราว — กำลังเชื่อมต่อกลับอัตโนมัติ (บอทเล่นแทนชั่วคราว)...',
            4.2,
          );
        } else if (status === 'disconnected' || status === 'error') {
          this.wasReconnectingInTrial = false;
          this.hud.showToast('🔴 ขาดการเชื่อมต่อจากเซิร์ฟเวอร์ออนไลน์ — กลับสู่หน้า Lobby', 3.6);
          this.returnToLobby();
        }
      },
      onReconnectFailed: (reason) => {
        this.wasReconnectingInTrial = false;
        if (this.activeMode === 'online_trial' && this.onlineTrialManager && !this.summaryShown) {
          this.hud.showToast(`⚠️ ${reason} — กลับสู่หน้า Lobby`, 3.8);
          this.returnToLobby();
        }
      },
    });

    this.hud = new SandboxHUD(
      uiRoot,
      {
        onStartTrial: (settings) => void this.startBotTrial(settings),
        onStartSandbox: (role, mapId) => this.startSandbox(role, mapId),
        onOpenMultiplayer: () => this.openMultiplayerLobby(),
        onResumeActive: () => this.resumeActiveSession(),
        onRestartActive: () => this.restartActiveSession(),
        onReturnToLobby: () => this.returnToLobby(),
        onOpenModelStudio: () => this.openModelStudio('menu'),
        onOpenLoadout: (tab) => this.openLoadout(tab),
        onOpenBloodweb: (tab) => this.openBloodweb(tab),
        onOpenSettings: () => this.openSettings(),
        onStartTutorial: (drillId) => this.startTutorialDrill(drillId),
        getLoadout: () => this.loadoutUI.getLoadout(),
        getProfile: () => this.progression.getProfile(),
        onSelectKillerId: (id) => this.loadoutUI.setKillerId(id, true),
        onToggleMute: () => {
          const nextMuted = !this.settingsManager.get().muted;
          this.settingsManager.update({ muted: nextMuted });
          return nextMuted;
        },
      },
      {
        generators: this.map.generators.length,
        hooks: this.map.hooks.length,
        pallets: this.map.pallets.length,
        windows: this.map.windows.length,
        exitGates: this.map.exitGates.length,
        lockers: this.map.lockers.length,
        chests: this.map.chests.length,
      },
    );
    this.hud.updateLobbyLoadoutSummary(this.loadoutUI.getLoadout());
    this.hud.updateLobbyProgression(this.progression.getProfile());
    this.unsubscribeProgression = this.progression.subscribe((profile) => {
      this.hud.updateLobbyProgression(profile);
      this.mpLobbyUI.syncLoadoutIfInRoom();
    });

    this.studioUI = new ModelStudioUI(uiRoot, {
      onClose: () => this.closeModelStudio(),
      onSwitchRole: (role) => {
        this.sandboxPlayer.setRole(role);
        this.refreshStudioPanel();
      },
      onSelectKillerPreset: (killerId) => {
        this.sandboxPlayer.setKillerPreset(killerId);
        this.sandboxPlayer.setRole('killer');
        this.refreshStudioPanel();
      },
      onRescanPublicModels: async () => {
        await this.scanAndLoadPublicModels(true);
      },
      onUploadCharacterFile: async (role, file) => {
        await this.loadLocalCharacterFile(role, file);
      },
      onUploadAnimFiles: async (role, files) => {
        await this.loadLocalAnimFiles(role, files);
      },
      onResetToFallback: (role) => {
        this.sandboxPlayer.setCustomAsset(role, null);
        this.refreshStudioPanel();
      },
      onFlipFacing: (role) => {
        this.sandboxPlayer.flipModelFacing(role);
        this.refreshStudioPanel();
      },
      onSelectAnimPreview: (state) => {
        this.sandboxPlayer.setPreviewAnimation(state);
        this.refreshStudioPanel();
      },
      onTogglePostProcessing: () => {
        const next = !this.settingsManager.get().postProcessing;
        this.settingsManager.update({ postProcessing: next });
        return next;
      },
    });

    // Apply persisted user settings live & subscribe for real-time updates
    this.applyLiveSettings(this.settingsManager.get());
    this.unsubscribeSettings = this.settingsManager.subscribe((s) => this.applyLiveSettings(s));

    this.bindUiHorrorAudio(uiRoot);
    window.addEventListener('pointerdown', this.handleFirstAudioUnlock, { passive: true });
    window.addEventListener('keydown', this.handleFirstAudioUnlock, { passive: true });
    this.bindEvents();
    this.lastTime = performance.now();
    this.loop(this.lastTime);

    // Show authentic Dead by Daylight boot loading screen before entering Lobby!
    void this.runBootLoadingSequence();
  }

  private lastHoverTarget: Element | null = null;

  private handleUiPointerOver = (e: Event): void => {
    const target = (e.target as Element | null)?.closest('button, .bw-node, label.bw-import-label');
    if (!target || target === this.lastHoverTarget) return;
    this.lastHoverTarget = target;
    this.audio.playUiHover();
  };

  private handleUiPointerOut = (e: MouseEvent): void => {
    const target = (e.target as Element | null)?.closest('button, .bw-node, label.bw-import-label');
    if (target && target === this.lastHoverTarget) {
      const rel = (e.relatedTarget as Element | null)?.closest('button, .bw-node, label.bw-import-label');
      if (rel !== target) this.lastHoverTarget = null;
    }
  };

  private handleUiClick = (e: Event): void => {
    const target = (e.target as Element | null)?.closest('button, .bw-node, label.bw-import-label');
    if (!target) return;
    this.audio.init();
    const heavy = target.matches('.dbd-menu-tile, .drawer-launch-btn, .dbd-role-btn, .mini-btn.primary');
    this.audio.playUiClick(heavy);
  };

  private handleFirstAudioUnlock = (): void => {
    this.audio.init();
  };

  private bindUiHorrorAudio(uiRoot: HTMLElement): void {
    uiRoot.addEventListener('pointerover', this.handleUiPointerOver);
    uiRoot.addEventListener('pointerout', this.handleUiPointerOut);
    uiRoot.addEventListener('click', this.handleUiClick);
  }

  private syncModalBlockState(): void {
    const anyOpen =
      this.mpLobbyUI.isModalOpen() ||
      this.loadoutUI.isOpen() ||
      this.bloodwebUI.isOpen() ||
      !document.getElementById('dbd-settings-modal')?.classList.contains('hidden');
    this.input.setModalBlocked(anyOpen);
  }

  private openSettings(): void {
    if (this.isLoading) return;
    this.input.setModalBlocked(true);
    this.settingsUI.open();
  }

  private openLoadout(tab?: GameRole): void {
    if (this.isLoading) return;
    this.input.setModalBlocked(true);
    this.loadoutUI.open(tab);
  }

  private openBloodweb(tab?: GameRole | 'shop' | 'profile'): void {
    if (this.isLoading) return;
    this.input.setModalBlocked(true);
    this.bloodwebUI.open(tab);
  }

  private openMultiplayerLobby(inviteRoomCode?: string): void {
    if (this.isLoading) return;
    this.input.setModalBlocked(true);
    this.mpLobbyUI.open(true, inviteRoomCode);
  }

  private applyLiveSettings(s: GameSettings): void {
    this.renderEngine.applyGraphicsSettings({
      graphicsPreset: s.graphicsPreset,
      renderScale: s.renderScale,
      shadowQuality: s.shadowQuality,
      postProcessing: s.postProcessing,
      particleDensity: s.particleDensity,
      fov: s.fov,
    });
    this.input.applySettings(s);
    setHapticsEnabled(s.hapticFeedback);
    syncMobileUiBodyClass(s.touchControlsMode);
    this.mobileHud.setEnabled(shouldShowTouchHud(s.touchControlsMode));
    this.mobileHud.applyVisualSettings(s.touchButtonScale, s.touchHudOpacity);
    this.audio.applyMixerSettings({
      masterVolume: s.masterVolume,
      sfxVolume: s.sfxVolume,
      musicVolume: s.musicVolume,
      ambienceVolume: s.ambienceVolume,
      muted: s.muted,
    });
    this.trialManager?.setParticleDensity(s.particleDensity);
    this.onlineTrialManager?.setParticleDensity(s.particleDensity);
    this.hud.setShowFps(s.showFps);
    this.hud.setVisualHeartbeat(s.visualHeartbeat);
    this.hud.setMutedUI(s.muted);
    this.hud.applyKeybindings(s.keybindings);
    this.maxFps = s.maxFps;
    this.lastRenderStamp = 0;
    this.hud.setMaxFps(s.maxFps);
    this.hud.setGraphicsPreset(s.graphicsPreset);
  }

  private async runBootLoadingSequence(): Promise<void> {
    this.isLoading = true;
    try {
      await this.loadingUI.runSequence(
        'ASHES BEFORE DAWN • ENTERING BLACKFORGE REALM',
        'boot',
        [
          { label: 'กำลังโหลดพื้นผิว PBR, แสงจันทร์ IBL และระบบ Post-Processing...', targetPct: 30, delayMs: 180 },
          { label: 'กำลังจัดเตรียมแผนที่ Blackforge Foundry (84m × 84m)...', targetPct: 65, delayMs: 180 },
          {
            label: 'กำลังสแกนไฟล์โมเดลคนจริง (.GLB / .FBX) ใน public/models/...',
            targetPct: 90,
            delayMs: 140,
            work: async () => {
              await this.scanAndLoadPublicModels(false);
            },
          },
          { label: 'เชื่อมต่อเข้าสู่ Lobby แห่ง Ashes Before Dawn สำเร็จ...', targetPct: 100, delayMs: 120 },
        ],
      );
    } finally {
      this.isLoading = false;
    }

    if (this.pendingMatchStart) {
      const next = this.pendingMatchStart;
      this.pendingMatchStart = null;
      void this.startOnlineTrial(next);
      return;
    }

    // Auto-open Multiplayer Lobby & join if launched via shareable invite URL (?room=CODE)
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room')?.trim();
    if (inviteCode) {
      this.openMultiplayerLobby(inviteCode);
    }
  }

  private bindEvents(): void {
    this.eventBus.on('footstep', ({ role, sprint, crouch }) => {
      this.audio.playFootstep(role, sprint, crouch);
    });
    this.eventBus.on('pointer:locked', ({ locked }) => {
      this.hud.setPointerLocked(locked, this.uiMode === 'playing');
    });

    this.input.setCallbacks({
      onRoleSwitch: () => {
        if (this.isLoading) return;
        if (this.activeMode === 'sandbox') {
          this.toggleSandboxRole();
        } else if (this.onlineTrialManager) {
          this.onlineTrialManager.handleRoleCycleSpectate();
        } else if (this.trialManager) {
          this.trialManager.handleRoleCycleSpectate();
        }
      },
      onAuraToggle: () => {
        if (!this.isLoading) this.toggleAuraDebug();
      },
      onHelpToggle: () => {
        if (!this.isLoading) this.hud.toggleControls();
      },
      onInteractPress: () => {
        if (this.isLoading) return;
        if (this.activeMode === 'sandbox') {
          this.handleSandboxInteract();
        } else if (this.onlineTrialManager) {
          this.onlineTrialManager.handleKeyEPress();
        } else if (this.trialManager) {
          this.trialManager.handleKeyEPress();
        }
      },
      onSpacePress: () => {
        if (this.isLoading) return;
        if (this.activeMode === 'sandbox') {
          this.handleSandboxInteract();
        } else if (this.onlineTrialManager) {
          this.onlineTrialManager.handleSpacePress();
        } else if (this.trialManager) {
          this.trialManager.handleSpacePress();
        }
      },
      onAbilityPress: () => {
        if (this.isLoading) return;
        if (this.activeMode === 'online_trial' && this.onlineTrialManager) {
          this.onlineTrialManager.handleAbilityPress();
        } else if (this.activeMode === 'trial_bots' && this.trialManager) {
          this.trialManager.handleAbilityPress();
        }
      },
      onPause: () => {
        if (!this.isLoading) this.pauseToMenu();
      },
      onStudioToggle: () => {
        if (this.isLoading) return;
        if (this.uiMode === 'studio') {
          this.closeModelStudio();
        } else if (this.activeMode === 'online_trial' && this.onlineTrialManager && !this.summaryShown) {
          this.hud.showToast('🛡️ ปิดใช้งาน Model Studio ระหว่างการแข่งขันออนไลน์ 4v1', 2.4);
        } else {
          this.openModelStudio(this.uiMode === 'playing' ? 'playing' : 'menu');
        }
      },
      onStudioOrbit: (dx, dy) => {
        this.sandboxPlayer.orbitStudioCamera(dx, dy);
      },
    });
  }

  private startTutorialDrill(drillId: TutorialDrillId): void {
    const def = TUTORIAL_DRILL_BY_ID[drillId];
    const loadout = this.loadoutUI.getLoadout();
    const settings: TrialSettings = {
      mode: 'trial_bots',
      playerRole: def.role,
      difficulty: drillId === 'beginner' ? 'easy' : 'normal',
      genRepairSeconds: 60,
      killerId: def.role === 'killer' ? loadout.killerId : 'trapper',
      loadout,
      tutorialDrillId: drillId,
    };
    void this.startBotTrial(settings);
  }

  private ensureMapLoaded(mapId: MapId, seed?: number): void {
    const targetSeed = seed ?? this.currentMapSeed;
    if (this.currentMapId === mapId && this.currentMapSeed === targetSeed && this.map) {
      return;
    }
    this.map = this.mapBuilder.buildMap(mapId, targetSeed);
    this.currentMapId = mapId;
    this.currentMapSeed = targetSeed;
    this.renderEngine.applyMapTheme(getMapLayout(mapId).theme);
    this.renderEngine.syncSceneLightBudget();
  }

  private async startBotTrial(settings: TrialSettings): Promise<void> {
    if (this.isLoading) return;
    this.isLoading = true;
    this.audio.init();
    this.audio.setSoundtrackMood('silent');
    this.input.resetCrouch();
    this.input.setActive(false);

    const targetMapId: MapId = settings.mapId ?? 'blackforge';
    const mapMeta = getMapLayout(targetMapId);
    const diffTh = settings.difficulty === 'easy' ? 'ง่าย' : settings.difficulty === 'hard' ? 'ยาก' : 'ปานกลาง';
    const kDef = KILLER_BY_ID[settings.killerId];
    const roleHeader = settings.tutorialDrillId
      ? `TRAINING DRILL • ${TUTORIAL_DRILL_BY_ID[settings.tutorialDrillId].levelLabelTh.toUpperCase()}`
      : settings.playerRole === 'survivor'
        ? `${mapMeta.nameEn.toUpperCase()} • 4v1 SURVIVOR TRIAL (ระดับ${diffTh})`
        : `${mapMeta.nameEn.toUpperCase()} • 4v1 ${kDef.nameEn.toUpperCase()} TRIAL (ระดับ${diffTh})`;

    try {
      await this.loadingUI.runSequence(roleHeader, settings.playerRole, [
        {
          label: `กำลังเตรียมแผนที่ ${mapMeta.nameTh} (${mapMeta.nameEn}) — 7 Generators • 9 Hooks • 13 Pallets...`,
          targetPct: 32,
          delayMs: 260,
          work: () => {
            if (this.trialManager) {
              this.trialManager.dispose();
              this.trialManager = null;
            }
            if (this.onlineTrialManager) {
              this.onlineTrialManager.dispose();
              this.onlineTrialManager = null;
              this.mpClient.leaveRoom();
            }
            const trialSeed = generateRandomMapSeed();
            this.ensureMapLoaded(targetMapId, trialSeed);
            this.activeMode = 'trial_bots';
            this.activeTrialSettings = { ...settings, mapId: targetMapId };
            this.summaryShown = false;
            this.sandboxPlayer.setEnabled(false);
          },
        },
        {
          label: 'กำลังคำนวณเส้นทาง AI A* Navigation Grid (0.75m) และอัญเชิญบอท 4v1...',
          targetPct: 76,
          delayMs: 300,
          work: () => {
            this.trialManager = new TrialManager(
              this.renderEngine.scene,
              this.renderEngine.camera,
              this.collision,
              this.map,
              this.audio,
              this.assetManager,
              this.progression,
              settings,
              this.sandboxPlayer.getCustomAsset('survivor'),
              this.sandboxPlayer.getCustomAsset('killer'),
              (msg, dur) => this.hud.showToast(msg, dur),
            );
            this.trialManager.setAuraDebug(this.auraEnabled);
            this.trialManager.setParticleDensity(this.settingsManager.get().particleDensity);
          },
        },
        {
          label: 'กำลังเตรียมเสียง Terror Radius, Skill Check และเข้าสู่หมอก...',
          targetPct: 100,
          delayMs: 240,
          work: () => {
            this.hud.configureControlsLegend('trial_bots', settings.playerRole, settings.killerId);
            this.uiMode = 'playing';
            this.hud.setMode('playing', true);
          },
        },
      ]);
    } finally {
      this.isLoading = false;
    }

    this.audio.setWorldAmbienceActive(true);
    this.audio.setSoundtrackMood('silent');
    this.input.setActive(true);
    this.input.requestPointerLock();
    this.hud.setPointerLocked(this.input.isPointerLocked(), true);
    this.audio.playRoleSwitchChime(settings.playerRole);

    this.hud.showToast(
      settings.playerRole === 'survivor'
        ? `🎲 สุ่มแผนที่ใหม่ (Seed #${this.currentMapSeed % 100000}) • 7/14 เครื่องปั่นไฟ (Anti-3-Gen) + สุ่มหน้าต่าง/ไม้พาเลท!`
        : `🎲 สุ่มแผนที่ใหม่ (Seed #${this.currentMapSeed % 100000}) • บท ${kDef.icon} ${kDef.nameEn} (${kDef.nameTh})`,
      4.4,
    );
  }

  private async startOnlineTrial(payload: MatchStartPayload, isReconnectResume = false): Promise<void> {
    if (this.isLoading) {
      this.pendingMatchStart = payload;
      return;
    }
    this.isLoading = true;
    this.mpLobbyUI.close();
    this.loadoutUI.close();
    this.bloodwebUI.close();
    this.input.setModalBlocked(false);
    this.audio.init();
    this.audio.setSoundtrackMood('silent');
    this.input.resetCrouch();
    this.input.setActive(false);

    // Construct OnlineTrialManager IMMEDIATELY before any loading animation so zero initial snapshots/toasts are dropped!
    if (this.trialManager) {
      this.trialManager.dispose();
      this.trialManager = null;
    }
    if (this.onlineTrialManager) {
      this.onlineTrialManager.dispose();
      this.onlineTrialManager = null;
    }
    const targetMapId: MapId = payload.mapId ?? 'blackforge';
    const targetSeed = payload.mapSeed ?? DEFAULT_MAP_SEED;
    const mapMeta = getMapLayout(targetMapId);
    this.ensureMapLoaded(targetMapId, targetSeed);
    this.activeMode = 'online_trial';
    this.activeTrialSettings = null;
    this.summaryShown = false;
    this.sandboxPlayer.setEnabled(false);

    this.onlineTrialManager = new OnlineTrialManager(
      this.renderEngine.scene,
      this.renderEngine.camera,
      this.collision,
      this.map,
      this.audio,
      this.assetManager,
      this.progression,
      this.mpClient,
      payload,
      this.sandboxPlayer.getCustomAsset('survivor'),
      this.sandboxPlayer.getCustomAsset('killer'),
      (msg, dur) => this.hud.showToast(msg, dur),
    );
    this.onlineTrialManager.setParticleDensity(this.settingsManager.get().particleDensity);

    const kDef = KILLER_BY_ID[payload.killerId];
    const header =
      payload.localRole === 'survivor'
        ? `ONLINE 4v1 • ${mapMeta.nameEn.toUpperCase()} • ห้อง ${payload.roomCode}`
        : `ONLINE 4v1 • ${mapMeta.nameEn.toUpperCase()} • ${kDef.nameEn.toUpperCase()}`;

    try {
      await this.loadingUI.runSequence(header, payload.localRole, [
        {
          label: `เชื่อมต่อห้องออนไลน์ ${payload.roomCode} และซิงก์แผนที่ ${mapMeta.nameTh}...`,
          targetPct: 55,
          delayMs: 140,
        },
        {
          label: 'พร้อมเข้าสู่หมอก 4v1...',
          targetPct: 100,
          delayMs: 140,
          work: () => {
            this.hud.configureControlsLegend('online_trial', payload.localRole, payload.killerId);
            this.uiMode = 'playing';
            this.hud.setMode('playing', true);
          },
        },
      ]);
    } finally {
      this.isLoading = false;
    }

    this.audio.setWorldAmbienceActive(true);
    this.audio.setSoundtrackMood('silent');
    this.input.setActive(true);
    this.input.requestPointerLock();
    this.hud.setPointerLocked(this.input.isPointerLocked(), true);
    this.audio.playRoleSwitchChime(payload.localRole);
    this.hud.showToast(
      isReconnectResume
        ? `🔄 เชื่อมต่อกลับเข้าสู่ห้อง ${payload.roomCode} สำเร็จ — รับช่วงต่อจากบอทแล้ว!`
        : payload.localRole === 'survivor'
          ? `🌐 เข้าสู่เกมออนไลน์ 4v1 (ห้อง ${payload.roomCode}) — ซ่อมไฟครบ 5 เครื่องแล้วหลบหนี!`
          : `🌐 เข้าสู่เกมออนไลน์ 4v1 (ห้อง ${payload.roomCode}) — บทบาท ${kDef.icon} ${kDef.nameEn}!`,
      4.2,
    );
  }

  private startSandbox(role: GameRole, mapId?: MapId): void {
    if (this.isLoading) return;
    this.audio.init();
    this.input.resetCrouch();

    if (this.trialManager) {
      this.trialManager.dispose();
      this.trialManager = null;
    }
    if (this.onlineTrialManager) {
      this.onlineTrialManager.dispose();
      this.onlineTrialManager = null;
      this.mpClient.leaveRoom();
    }

    const targetSandboxMap = mapId ?? this.currentMapId;
    this.ensureMapLoaded(targetSandboxMap, generateRandomMapSeed());

    this.activeMode = 'sandbox';
    this.activeTrialSettings = null;
    this.sandboxPlayer.setEnabled(true);
    const spawn = role === 'killer' ? this.map.killerSpawn : this.map.survivorSpawns[0];
    this.sandboxPlayer.setRole(role, spawn);
    this.audio.playRoleSwitchChime(role);

    this.hud.configureControlsLegend('sandbox', role);
    this.uiMode = 'playing';
    this.audio.setWorldAmbienceActive(true);
    this.audio.setSoundtrackMood('silent');
    this.input.setActive(true);
    requestMobileLandscapeFullscreen();
    this.hud.setMode('playing', true);
    this.input.requestPointerLock();
    this.hud.setPointerLocked(this.input.isPointerLocked(), true);
    this.hud.showToast(`เข้าสู่โหมดสำรวจอิสระ: ${this.map.nameTh} (${this.map.nameEn}) — กด Tab สลับฝั่ง • กด M เปิด Studio`);
  }

  private resumeActiveSession(): void {
    if (this.isLoading) return;
    if (this.activeMode === 'trial_bots' && !this.trialManager) return;
    if (this.activeMode === 'online_trial' && !this.onlineTrialManager) return;
    this.uiMode = 'playing';
    this.audio.setWorldAmbienceActive(true);
    this.audio.setSoundtrackMood('silent');
    this.input.setActive(true);
    requestMobileLandscapeFullscreen();
    this.hud.setMode('playing', true);
    this.input.requestPointerLock();
    this.hud.setPointerLocked(this.input.isPointerLocked(), true);
  }

  private restartActiveSession(): void {
    if (this.isLoading) return;
    if (this.activeMode === 'trial_bots' && this.activeTrialSettings) {
      // Refresh latest Loadout edits when restarting a Bot Trial / Tutorial!
      const freshSettings: TrialSettings = {
        ...this.activeTrialSettings,
        loadout: this.loadoutUI.getLoadout(),
      };
      void this.startBotTrial(freshSettings);
    } else if (this.activeMode === 'sandbox') {
      this.startSandbox(this.sandboxPlayer.state.role);
    } else {
      this.returnToLobby();
    }
  }

  private returnToLobby(keepOnlineRoom = false): void {
    this.wasReconnectingInTrial = false;
    this.audio.silenceContinuousLoops();
    this.audio.setSoundtrackMood('lobby');
    if (this.trialManager) {
      this.trialManager.dispose();
      this.trialManager = null;
    }
    if (this.onlineTrialManager) {
      this.onlineTrialManager.dispose();
      this.onlineTrialManager = null;
      if (!keepOnlineRoom) {
        this.mpClient.leaveRoom();
      }
    }
    this.activeMode = 'sandbox';
    this.sandboxPlayer.setEnabled(true);
    this.uiMode = 'menu';
    this.input.setActive(false);
    this.hud.setMode('menu', false);
  }

  private pauseToMenu(): void {
    this.audio.silenceContinuousLoops();
    this.uiMode = 'menu';
    this.input.setActive(false);
    const canResume =
      this.activeMode === 'sandbox' ||
      (this.trialManager !== null && !this.summaryShown) ||
      (this.onlineTrialManager !== null && !this.summaryShown);
    this.audio.setSoundtrackMood(canResume ? 'silent' : 'lobby');
    const canRestart = this.activeMode !== 'online_trial';
    this.hud.setMode('menu', canResume, canRestart);
  }

  private async scanAndLoadPublicModels(userTriggered: boolean): Promise<void> {
    try {
      const scan = await this.assetManager.scanPublicModels();
      let loadedCount = 0;

      if (scan.survivorModelPath) {
        const asset = await this.assetManager.loadCharacterFromUrl(
          'survivor',
          scan.survivorModelPath,
          scan.survivorAnimPaths,
          scan.survivorModelPath,
          {
            facingOffsetDeg: scan.survivorFacingOffsetDeg,
            heightMeters: scan.survivorHeightMeters,
          },
        );
        this.sandboxPlayer.setCustomAsset('survivor', asset);
        loadedCount++;
      }

      if (scan.killerModelPath) {
        const asset = await this.assetManager.loadCharacterFromUrl(
          'killer',
          scan.killerModelPath,
          scan.killerAnimPaths,
          scan.killerModelPath,
          {
            facingOffsetDeg: scan.killerFacingOffsetDeg,
            heightMeters: scan.killerHeightMeters,
          },
        );
        this.sandboxPlayer.setCustomAsset('killer', asset);
        loadedCount++;
      }

      if (userTriggered) {
        if (loadedCount > 0) {
          this.studioUI.setStatus(`✅ พบและโหลดโมเดลจริงแล้ว ${loadedCount} ตัวจาก public/models/ (จะมีผลกับบอทในตาถัดไปทันที)`);
        } else {
          this.studioUI.setStatus(
            'ยังไม่พบไฟล์ survivor.glb หรือ killer.glb ใน public/models/ (วางไฟล์แล้วกดสแกนใหม่ หรือลากวางไฟล์ได้เลย)',
          );
        }
      }
      this.refreshStudioPanel();
    } catch (err) {
      console.error('[Game] Failed scanning models:', err);
      if (userTriggered) {
        this.studioUI.setStatus(`เกิดข้อผิดพลาดขณะโหลดโมเดล: ${(err as Error).message}`);
      }
    }
  }

  private async loadLocalCharacterFile(role: GameRole, file: File): Promise<void> {
    try {
      const asset = await this.assetManager.loadCharacterFromLocalFile(role, file);
      this.sandboxPlayer.setCustomAsset(role, asset);
      const report = asset.animController.getReport();
      this.studioUI.setStatus(
        `✅ โหลด ${file.name} สำเร็จ! (${report.boneCount} Bones, พบ ${report.rawClipNames.length} คลิป — เริ่มโหมดบอทเพื่อใช้กับทุกตัวได้เลย)`,
      );
      this.refreshStudioPanel();
    } catch (err) {
      console.error('[Game] Failed loading local model:', err);
      this.studioUI.setStatus(`❌ โหลดไฟล์ไม่สำเร็จ: ${(err as Error).message}`);
    }
  }

  private async loadLocalAnimFiles(role: GameRole, files: FileList): Promise<void> {
    const target = this.sandboxPlayer.getCustomAsset(role);
    if (!target) {
      this.studioUI.setStatus('⚠️ กรุณาโหลดโมเดลตัวละคร (.glb / .fbx) ก่อน แล้วค่อยนำเข้าไฟล์ท่า Mixamo แยกครับ');
      return;
    }

    let added = 0;
    for (const file of Array.from(files)) {
      try {
        const names = await this.assetManager.loadExtraAnimationFromFile(target, file);
        added += names.length;
      } catch (err) {
        console.warn(`[Game] Failed loading anim file ${file.name}:`, err);
      }
    }

    this.studioUI.setStatus(`✅ นำเข้าคลิปอนิเมชัน Mixamo เพิ่มสำเร็จ ${added} คลิป`);
    this.refreshStudioPanel();
  }

  private openModelStudio(returnTo: 'menu' | 'playing'): void {
    if (this.isLoading) return;
    this.returnModeAfterStudio = returnTo;
    this.uiMode = 'studio';
    this.audio.setSoundtrackMood('lobby');
    this.input.setStudioMode(true);
    this.sandboxPlayer.setKillerPreset(this.loadoutUI.getLoadout().killerId);
    this.sandboxPlayer.setEnabled(true);
    this.sandboxPlayer.setStudioMode(true);
    this.hud.setMode('studio', false);
    this.studioUI.setVisible(true);
    this.refreshStudioPanel();
  }

  private closeModelStudio(): void {
    this.studioUI.setVisible(false);
    this.sandboxPlayer.setStudioMode(false);
    this.input.setStudioMode(false);

    if ((this.activeMode === 'trial_bots' && this.trialManager) || (this.activeMode === 'online_trial' && this.onlineTrialManager)) {
      this.sandboxPlayer.setEnabled(false);
    }

    if (this.returnModeAfterStudio === 'playing') {
      this.uiMode = 'playing';
      this.audio.setSoundtrackMood('silent');
      this.input.setActive(true);
      this.hud.setMode('playing', true);
      this.input.requestPointerLock();
    } else {
      this.uiMode = 'menu';
      this.audio.setSoundtrackMood('lobby');
      this.input.setActive(false);
      this.hud.setMode('menu', this.trialManager !== null || this.onlineTrialManager !== null);
    }
  }

  private refreshStudioPanel(): void {
    const info = this.sandboxPlayer.getVisualInfo(this.sandboxPlayer.state.role);
    this.studioUI.updateInfo(
      info,
      this.sandboxPlayer.getPreviewAnimation(),
      this.renderEngine.isPostProcessingEnabled(),
    );
  }

  private toggleSandboxRole(): void {
    const nextRole: GameRole = this.sandboxPlayer.state.role === 'survivor' ? 'killer' : 'survivor';
    this.input.resetCrouch();
    this.sandboxPlayer.setRole(nextRole);
    this.hud.configureControlsLegend('sandbox', nextRole);
    this.audio.playRoleSwitchChime(nextRole);
    this.hud.showToast(
      nextRole === 'survivor'
        ? 'สลับเป็นฝั่ง Survivor (TPS Orbit)'
        : 'สลับเป็นฝั่ง Killer: The Ironjaw (FPS + Red Stain)',
    );
  }

  private toggleAuraDebug(): void {
    if (this.activeMode === 'online_trial' && this.onlineTrialManager) {
      this.hud.showToast('🛡️ ปิดใช้งาน Aura Debug ในโหมดออนไลน์ 4v1 เพื่อความยุติธรรม (Anti-Wallhack)', 2.4);
      return;
    }
    this.auraEnabled = !this.auraEnabled;
    if (this.trialManager) {
      this.trialManager.setAuraDebug(this.auraEnabled);
    } else {
      for (const item of this.map.allInteractables) {
        if (item.auraMesh) item.auraMesh.visible = this.auraEnabled;
        if (item.type === 'hatch_spot') item.mesh.visible = this.auraEnabled || item.id === 'hatch_1';
      }
    }
    this.eventBus.emit('aura:toggled', { enabled: this.auraEnabled });
    this.hud.showToast(this.auraEnabled ? 'เปิดโหมด Aura Debug ทั้งฉากแล้ว' : 'ปิดโหมด Aura Debug แล้ว', 2.2);
  }

  private handleSandboxInteract(): void {
    if (!this.nearestInteractable) return;
    if (this.nearestInteractable.type === 'pallet') {
      const pallet = this.nearestInteractable as PalletEntity;
      if (pallet.state === 'up') {
        pallet.state = 'dropped';
        if (pallet.colliderId) this.collision.setBoxEnabled(pallet.colliderId, true);
        this.audio.playPalletSlam(false);
        this.hud.showToast(`ทดสอบทิ้ง ${pallet.labelTh} (กั้นทางเดินแล้ว)`);
      } else if (pallet.state === 'dropped') {
        pallet.state = 'up';
        if (pallet.colliderId) this.collision.setBoxEnabled(pallet.colliderId, false);
        this.hud.showToast(`ตั้ง ${pallet.labelTh} กลับสู่สภาพพร้อมใช้งาน`);
      }
    }
  }

  private findNearestInteractable(pos: THREE.Vector3): WorldInteractable | null {
    let best: WorldInteractable | null = null;
    let bestDist = Infinity;

    for (const obj of this.map.allInteractables) {
      if (!obj.mesh.visible) continue;
      const dist = Math.hypot(pos.x - obj.position.x, pos.z - obj.position.z);
      const maxRange = Math.max(GAME_CONFIG.INTERACT_RANGE, obj.radius);
      if (dist <= maxRange && dist < bestDist) {
        best = obj;
        bestDist = dist;
      }
    }
    return best;
  }

  private getCurrentZone(x: number, z: number): string {
    for (const zDef of this.map.zones) {
      if (x >= zDef.minX && x <= zDef.maxX && z >= zDef.minZ && z <= zDef.maxZ) {
        return `${zDef.nameTh} (${zDef.nameEn})`;
      }
    }
    return 'ป่าหมอกรอบนอก (Outer Woods)';
  }

  private updateSandboxWorld(dt: number, elapsed: number): {
    distance: number;
    pos: { x: number; y: number; z: number } | null;
  } {
    const pPos = this.sandboxPlayer.getPosition();
    let nearestGenDist = 999;
    let nearestGenPos: { x: number; y: number; z: number } | null = null;

    for (let i = 0; i < this.map.generators.length; i++) {
      const gen = this.map.generators[i];
      const dist = Math.hypot(pPos.x - gen.position.x, pPos.z - gen.position.z);
      if (dist < nearestGenDist) {
        nearestGenDist = dist;
        nearestGenPos = { x: gen.position.x, y: 1.0, z: gen.position.z };
      }

      gen.lampLight.intensity = 1.65 + Math.sin(elapsed * 4.5 + i * 2.1) * 0.3;
      for (let p = 0; p < gen.pistons.length; p++) {
        gen.pistons[p].position.y = 1.22 + Math.sin(elapsed * 2.2 + i + p * 1.4) * 0.035;
      }
    }

    for (let i = 0; i < this.map.hooks.length; i++) {
      this.map.hooks[i].lanternLight.intensity = 1.45 + Math.sin(elapsed * 3.4 + i * 1.7) * 0.25;
    }

    for (const pal of this.map.pallets) {
      const targetRotZ = pal.state === 'dropped' ? -Math.PI * 0.5 : -0.14;
      pal.plankGroup.rotation.z += (targetRotZ - pal.plankGroup.rotation.z) * Math.min(1, dt * 16);
    }

    return { distance: nearestGenDist, pos: nearestGenPos };
  }

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);

    // Frame-rate cap (default max 120 FPS, jitter-tolerant so native 120Hz displays never halve to 60 FPS)
    const frameIntervalMs = 1000 / this.maxFps;
    if (this.lastRenderStamp > 0) {
      const sinceLastMs = now - this.lastRenderStamp;
      if (sinceLastMs < frameIntervalMs - 0.75) {
        return;
      }
      this.lastRenderStamp = now - Math.min(sinceLastMs % frameIntervalMs, frameIntervalMs * 0.5);
    } else {
      this.lastRenderStamp = now;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    this.fpsFrames++;
    this.fpsTimer += dt;
    if (this.fpsTimer >= 0.4) {
      this.currentFps = Math.min(this.maxFps, Math.round(this.fpsFrames / this.fpsTimer));
      this.fpsFrames = 0;
      this.fpsTimer = 0;
    }

    // Always tick global toast timer & adaptive melancholic horror soundtrack!
    this.hud.tickToast(dt);
    this.audio.updateSoundtrack(dt);

    // Pause simulation & skip redundant 3D GPU rendering while opaque loading screen is visible
    if (this.isLoading) {
      return;
    }

    const cmd = this.input.consumeCommand();
    const shouldRender3D = this.uiMode === 'playing' || this.uiMode === 'studio';
    this.mobileHud.setPlaying(this.uiMode === 'playing');
    if (shouldRender3D) {
      this.renderEngine.updateAtmosphere(dt, this.elapsed);
    }

    if (this.uiMode === 'studio') {
      this.sandboxPlayer.update(dt, cmd);
      this.updateSandboxWorld(dt, this.elapsed);
    } else if (this.activeMode === 'online_trial' && this.onlineTrialManager) {
      // Keep syncing snapshots/interpolating live world even when paused, but mute continuous audio when not playing!
      const isPlaying = this.uiMode === 'playing';
      const snap = this.onlineTrialManager.update(dt, cmd, isPlaying);
      if (isPlaying) {
        const visualInfo = this.sandboxPlayer.getVisualInfo(this.onlineTrialManager.startPayload.localRole);
        this.hud.updateTrial(
          dt,
          snap,
          this.currentFps,
          this.onlineTrialManager.startPayload.difficulty,
          false,
          visualInfo.isCustomModel ? 'GLB/FBX จริง' : 'Fallback 18-Joint',
          visualInfo.isCustomModel,
        );
        this.mobileHud.updateFromTrial(snap, true);
      }

      if (snap.summary && !this.summaryShown) {
        this.summaryShown = true;
        this.uiMode = 'summary';
        this.audio.silenceContinuousLoops();
        this.audio.setSoundtrackMood(snap.summary.isVictory ? 'summary_win' : 'summary_loss');
        this.input.setActive(false);
        this.hud.showMatchSummary(
          snap.summary,
          () => {
            this.returnToLobby(true);
            this.mpClient.returnToRoomLobby();
            this.openMultiplayerLobby();
          },
          () => this.returnToLobby(false),
          '🌐 กลับห้องออนไลน์ (Rematch)',
        );
      }
    } else if (this.activeMode === 'trial_bots' && this.trialManager && this.activeTrialSettings) {
      if (this.uiMode === 'playing') {
        const snap = this.trialManager.update(dt, cmd);
        const visualInfo = this.sandboxPlayer.getVisualInfo(this.activeTrialSettings.playerRole);

        this.hud.updateTrial(
          dt,
          snap,
          this.currentFps,
          this.activeTrialSettings.difficulty,
          this.auraEnabled,
          visualInfo.isCustomModel ? 'GLB/FBX จริง' : 'Fallback 18-Joint',
          visualInfo.isCustomModel,
        );
        this.mobileHud.updateFromTrial(snap, false);

        if (snap.summary && !this.summaryShown) {
          this.summaryShown = true;
          this.uiMode = 'summary';
          this.audio.silenceContinuousLoops();
          this.audio.setSoundtrackMood(snap.summary.isVictory ? 'summary_win' : 'summary_loss');
          this.input.setActive(false);
          const replaySettings = this.activeTrialSettings;
          this.hud.showMatchSummary(
            snap.summary,
            () => void this.startBotTrial(replaySettings),
            () => this.returnToLobby(),
          );
        }
      }
    } else if (this.uiMode === 'playing') {
      this.sandboxPlayer.update(dt, cmd);
      const nearestGen = this.updateSandboxWorld(dt, this.elapsed);
      this.renderEngine.camera.getWorldDirection(this.sandboxCamFwd);
      this.sandboxCamUp.set(0, 1, 0).applyQuaternion(this.renderEngine.camera.quaternion).normalize();
      this.audio.updateListener(this.renderEngine.camera.position, this.sandboxCamFwd, this.sandboxCamUp);
      this.audio.update(dt, {
        nearestGenDistance: nearestGen.distance,
        nearestGenProgress: 0.45,
        nearestGenPos: nearestGen.pos,
      });

      const pos = this.sandboxPlayer.getPosition();
      this.nearestInteractable = this.findNearestInteractable(pos);
      const visualInfo = this.sandboxPlayer.getVisualInfo(this.sandboxPlayer.state.role);

      this.hud.updateSandbox(dt, {
        role: this.sandboxPlayer.state.role,
        stance: this.sandboxPlayer.state.stance,
        speed: this.sandboxPlayer.state.speed,
        zoneName: this.getCurrentZone(pos.x, pos.z),
        x: pos.x,
        z: pos.z,
        fps: this.currentFps,
        auraEnabled: this.auraEnabled,
        modelBadgeText: visualInfo.isCustomModel ? 'GLB/FBX จริง' : 'Fallback 18-Joint',
        isCustomModel: visualInfo.isCustomModel,
        nearby: this.nearestInteractable,
      });
      this.mobileHud.updateFromSandbox(
        this.sandboxPlayer.state.role,
        this.nearestInteractable?.labelTh ?? null,
      );
    }

    if (shouldRender3D) {
      this.renderEngine.render();
    }
  };

  private handleNativeBackButton(): boolean {
    if (this.settingsUI.isOpen()) {
      this.settingsUI.close();
      return true;
    }
    if (this.loadoutUI.isOpen()) {
      this.loadoutUI.close();
      return true;
    }
    if (this.bloodwebUI.isOpen()) {
      this.bloodwebUI.close();
      return true;
    }
    if (this.mpLobbyUI.isModalOpen()) {
      this.mpLobbyUI.close();
      return true;
    }
    if (this.uiMode === 'studio') {
      this.closeModelStudio();
      return true;
    }
    if (this.uiMode === 'playing') {
      this.pauseToMenu();
      return true;
    }
    return false;
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.unsubscribeNativeBack();
    window.removeEventListener('resize', this.handleViewportResize);
    window.removeEventListener('orientationchange', this.handleViewportResize);
    this.mobileHud.dispose();
    window.removeEventListener('pointerdown', this.handleFirstAudioUnlock);
    window.removeEventListener('keydown', this.handleFirstAudioUnlock);
    this.uiRootEl.removeEventListener('pointerover', this.handleUiPointerOver);
    this.uiRootEl.removeEventListener('pointerout', this.handleUiPointerOut);
    this.uiRootEl.removeEventListener('click', this.handleUiClick);
    this.unsubscribeMpClient();
    this.unsubscribeProgression();
    this.unsubscribeSettings();
    this.mpLobbyUI.dispose();
    this.loadoutUI.dispose();
    this.bloodwebUI.dispose();
    this.studioUI.dispose();
    this.mpClient.disconnect(true);
    this.onlineTrialManager?.dispose();
    this.hud.dispose();
    this.settingsUI.dispose();
    this.loadingUI.dispose();
    this.trialManager?.dispose();
    this.input.dispose();
    this.audio.dispose();
    this.renderEngine.dispose();
    this.eventBus.clear();
  }
}
