import type { BotDifficulty, GameMode, GameRole, HealthState, KillerId, MapId, MovementStance, TrialSettings } from '../core/GameConfig';
import { isNativeMobileApp } from '../core/MobilePlatform';
import { DEFAULT_KEYBINDINGS, formatKeyCode, type KeyBindings } from '../core/SettingsManager';
import type { SkillCheckSnapshot, SurvivorHudCard, TrialSummary, WorldInteractable } from '../core/Types';
import type { PerkHudStatus, TrialHudSnapshot } from '../game/TrialManager';
import { ITEM_BY_ID } from '../items/ItemsData';
import { KILLER_BY_ID, KILLERS_LIST, pickRandomKillerId } from '../killers/KillersData';
import type { PlayerLoadout } from '../perks/PerksData';
import {
  computeGradeInfo,
  difficultyFromMMR,
  type PlayerProfile,
  SCORE_CATEGORY_META,
  type ScoreFeedEvent,
} from '../progression/ProgressionManager';
import {
  TUTORIAL_DRILLS,
  type TutorialDrillId,
  type TutorialHudSnapshot,
} from '../progression/TutorialDrills';
import { CampfireBackdropAnimator } from './CampfireBackdropAnimator';
import { getMapLayout, MAPS_LIST, pickRandomMapId } from '../world/MapLayoutData';
import {
  DBD_MENU_ICONS,
  getHealthStateIcon,
  getItemIcon,
  getKillerIcon,
  getPerkIcon,
  getScoreCategoryIcon,
  getStatusEffectIcon,
  renderGradeCrestSvg,
} from './DbdIcons';

export interface SandboxHudSnapshot {
  role: GameRole;
  stance: MovementStance;
  speed: number;
  zoneName: string;
  x: number;
  z: number;
  fps: number;
  auraEnabled: boolean;
  modelBadgeText: string;
  isCustomModel: boolean;
  nearby: WorldInteractable | null;
}

export interface LobbyCallbacks {
  onStartTrial: (settings: TrialSettings) => void;
  onStartSandbox: (role: GameRole, mapId?: MapId) => void;
  onOpenMultiplayer: () => void;
  onResumeActive: () => void;
  onRestartActive: () => void;
  onReturnToLobby: () => void;
  onOpenModelStudio: () => void;
  onOpenLoadout: (tab?: GameRole) => void;
  onOpenBloodweb: (tab?: GameRole | 'shop' | 'profile') => void;
  onOpenSettings: () => void;
  onStartTutorial: (drillId: TutorialDrillId) => void;
  getLoadout: () => PlayerLoadout;
  getProfile: () => PlayerProfile;
  onSelectKillerId: (id: KillerId) => void;
  onToggleMute: () => boolean;
}

function describeArc(cx: number, cy: number, r: number, startAngleDeg: number, endAngleDeg: number): string {
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const x1 = cx + r * Math.cos(toRad(startAngleDeg));
  const y1 = cy + r * Math.sin(toRad(startAngleDeg));
  const x2 = cx + r * Math.cos(toRad(endAngleDeg));
  const y2 = cy + r * Math.sin(toRad(endAngleDeg));
  const largeArc = endAngleDeg - startAngleDeg > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const rem = String(s % 60).padStart(2, '0');
  return `${m}:${rem}`;
}

const HEALTH_LABELS: Record<HealthState, { text: string; cls: string }> = {
  healthy: { text: 'ปกติ', cls: 'healthy' },
  injured: { text: 'บาดเจ็บ', cls: 'injured' },
  dying: { text: 'ใกล้ตาย', cls: 'dying' },
  hooked: { text: 'ถูกแขวน', cls: 'hooked' },
  sacrificed: { text: 'ถูกสังเวย', cls: 'sacrificed' },
  escaped: { text: 'หลบหนีแล้ว', cls: 'escaped' },
};

export class SandboxHUD {
  private root: HTMLElement;
  private selectedDifficulty: BotDifficulty | 'auto' = 'normal';
  private selectedGenSeconds: 60 | 90 = 60;
  private selectedKillerChoice: KillerId | 'random' = 'trapper';
  private selectedMapChoice: MapId | 'random' = 'blackforge';
  private getProfileFn: () => PlayerProfile;
  private onOpenBloodwebFn: (tab?: GameRole | 'shop' | 'profile') => void;

  private overlayEl!: HTMLElement;
  private resumeBannerEl!: HTMLElement;
  private restartTrialBtn!: HTMLButtonElement;
  private lockHintEl!: HTMLElement;
  private manualModalEl!: HTMLElement;
  private tutorialModalEl!: HTMLElement;
  private onWindowKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    if (!this.manualModalEl.classList.contains('hidden')) {
      this.manualModalEl.classList.add('hidden');
    } else if (!this.tutorialModalEl.classList.contains('hidden')) {
      this.tutorialModalEl.classList.add('hidden');
    }
  };
  private hudEl!: HTMLElement;
  private terrorOverlayEl!: HTMLElement;
  private injuryOverlayEl!: HTMLElement;
  private entityOverlayEl!: HTMLElement;
  private blindOverlayEl!: HTMLElement;
  private lockerOverlayEl!: HTMLElement;
  private visualHeartEl!: HTMLElement;
  private vhHeartWrapEl!: HTMLElement;
  private vhGlowEl!: HTMLElement;
  private vhRingEl!: HTMLElement;
  private vhLullabyEl!: HTMLElement;
  private vhVeinsEl!: SVGElement;
  private vhCoreEl!: SVGElement;
  private summaryOverlayEl!: HTMLElement;

  private modePillEl!: HTMLElement;
  private roleBadgeEl!: HTMLElement;
  private zoneEl!: HTMLElement;
  private perfEl!: HTMLElement;
  private spectateBannerEl!: HTMLElement;
  private egcBoxEl!: HTMLElement;
  private egcTimeEl!: HTMLElement;
  private egcSlowTagEl!: HTMLElement;
  private egcFillEl!: HTMLElement;
  private antiCampBoxEl!: HTMLElement;
  private antiCampLabelEl!: HTMLElement;
  private antiCampFillEl!: HTMLElement;
  private hookPanelEl!: HTMLElement;
  private hookStageTitleEl!: HTMLElement;
  private hookTimeEl!: HTMLElement;
  private hookFillEl!: HTMLElement;
  private hookSubHintEl!: HTMLElement;
  private survivorRosterEl!: HTMLElement;
  private genIconEl!: HTMLElement;
  private genCountNumEl!: HTMLElement;
  private genCountLabelEl!: HTMLElement;
  private itemCardEl!: HTMLElement;
  private killerPowerCardEl!: HTMLElement;
  private perksClusterEl!: HTMLElement;
  private bpFeedEl!: HTMLElement;
  private tutorialBoxEl!: HTMLElement;
  private statusEffectsEl!: HTMLElement;
  private stanceEl!: HTMLElement;
  private hatchPillEl!: HTMLElement;
  private bloodlustEl!: HTMLElement;
  private auraStatusEl!: HTMLElement;
  private modelStatusEl!: HTMLElement;
  private promptBoxEl!: HTMLElement;
  private promptTitleEl!: HTMLElement;
  private promptSubEl!: HTMLElement;
  private actionBarBoxEl!: HTMLElement;
  private actionBarLabelEl!: HTMLElement;
  private actionBarFillEl!: HTMLElement;
  private actionBarPctEl!: HTMLElement;
  private skillCheckBoxEl!: HTMLElement;
  private skillCheckGoodPathEl!: SVGPathElement;
  private skillCheckGoodInnerPathEl!: SVGPathElement;
  private skillCheckGreatPathEl!: SVGPathElement;
  private skillCheckNeedleEl!: SVGLineElement;
  private skillCheckFeedbackEl!: HTMLElement;
  private controlsPanelEl!: HTMLElement;
  private controlsHeaderEl!: HTMLElement;
  private controlsListEl!: HTMLElement;
  private scCenterKeyEl!: HTMLElement;
  private lobbyMuteBtn!: HTMLButtonElement;
  private crosshairEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private toastTimer = 0;
  private backdropAnimator: CampfireBackdropAnimator;

  private showFps = true;
  private visualHeartbeatEnabled = true;
  private activeKeybindings: KeyBindings = { ...DEFAULT_KEYBINDINGS };
  private lastLegendArgs: { mode: GameMode; role: GameRole; killerId: KillerId } = {
    mode: 'sandbox',
    role: 'survivor',
    killerId: 'trapper',
  };
  private lastItemHtml = '';
  private lastPowerHtml = '';
  private lastStatusHtml = '';
  private lastPerksHtml = '';
  private lastBpHtml = '';
  private lastTutHtml = '';
  private lastCardsHtml = '';
  private lastGenPowered: boolean | null = null;

  constructor(
    parent: HTMLElement,
    callbacks: LobbyCallbacks,
    counts: {
      generators: number;
      hooks: number;
      pallets: number;
      windows: number;
      exitGates: number;
      lockers: number;
      chests: number;
    },
  ) {
    this.root = document.createElement('div');
    this.root.id = 'dbd-hud-shell';
    this.getProfileFn = callbacks.getProfile;
    this.onOpenBloodwebFn = callbacks.onOpenBloodweb;
    this.root.innerHTML = `
      <div id="dbd-terror-vignette" class="dbd-terror-vignette"></div>
      <div id="dbd-injury-vignette" class="dbd-injury-vignette"></div>
      <div id="dbd-entity-vignette" class="dbd-entity-vignette"></div>
      <div id="dbd-blind-overlay" class="dbd-blind-overlay"></div>
      <div id="dbd-locker-vignette" class="dbd-locker-vignette" aria-hidden="true"></div>

      <!-- VISUAL TERROR RADIUS (ANATOMICAL BEATING HEART ON SURVIVOR CHEST) -->
      <div id="dbd-visual-heart" class="dbd-visual-heart hidden" aria-hidden="true">
        <div id="vh-lullaby" class="vh-lullaby-mist"></div>
        <div id="vh-ring" class="vh-ring"></div>
        <div id="vh-glow" class="vh-glow"></div>
        <div id="vh-heart-wrap" class="vh-heart-wrap">
          <svg class="vh-heart-svg" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <radialGradient id="dbdHeartGrad" cx="44%" cy="46%" r="60%">
                <stop offset="0%" stop-color="#ff6b6b" />
                <stop offset="38%" stop-color="#e11d2a" />
                <stop offset="76%" stop-color="#990b16" />
                <stop offset="100%" stop-color="#450409" />
              </radialGradient>
              <radialGradient id="dbdHeartCoreGrad" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="#fff0e6" stop-opacity="0.95" />
                <stop offset="45%" stop-color="#ff3b47" stop-opacity="0.72" />
                <stop offset="100%" stop-color="#b91c1c" stop-opacity="0" />
              </radialGradient>
              <linearGradient id="dbdAortaGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#ef4444" />
                <stop offset="100%" stop-color="#6b070f" />
              </linearGradient>
            </defs>
            <!-- Superior Vena Cava -->
            <path d="M40 44 C36 30, 35 20, 39 12 L49 14 C47 22, 48 31, 51 40 Z" fill="url(#dbdAortaGrad)" stroke="#ff8585" stroke-opacity="0.35" stroke-width="1.2" />
            <!-- Aortic Arch + 3 Arterial Branches -->
            <path d="M52 40 C50 24, 57 12, 70 14 C81 16, 84 26, 78 39 L69 37 C72 29, 71 23, 66 22 C61 21, 59 27, 61 39 Z" fill="url(#dbdAortaGrad)" stroke="#ff9494" stroke-opacity="0.45" stroke-width="1.2" />
            <path d="M59 15 L58 7 M66 13 L67 6 M74 16 L78 9" stroke="#d92632" stroke-width="3.6" stroke-linecap="round" />
            <!-- Pulmonary Artery Trunk -->
            <path d="M55 46 C62 36, 74 32, 88 34 L86 43 C76 42, 68 45, 63 52 Z" fill="#b91c28" stroke="#ff7a7a" stroke-opacity="0.35" stroke-width="1.1" />
            <!-- Main Anatomical Heart Ventricles & Atria -->
            <path d="M43 38 C29 41, 22 55, 27 71 C32 86, 48 99, 64 108 C71 112, 77 109, 80 101 C88 86, 94 70, 91 54 C89 44, 81 38, 70 38 C63 38, 56 41, 51 43 C48 40, 46 38, 43 38 Z" fill="url(#dbdHeartGrad)" stroke="#ff7b82" stroke-opacity="0.58" stroke-width="1.8" />
            <!-- Pulsing Inner Arterial Core -->
            <ellipse id="vh-core" cx="56" cy="65" rx="22" ry="25" fill="url(#dbdHeartCoreGrad)" opacity="0.55" />
            <!-- Branching Coronary Arteries & Veins (flare on each LUB beat!) -->
            <g id="vh-veins" stroke="#ffb3b3" stroke-linecap="round" fill="none" opacity="0.72">
              <path d="M56 46 C59 58, 63 72, 68 95" stroke-width="2.1" />
              <path d="M60 58 C51 64, 42 70, 35 79" stroke-width="1.5" />
              <path d="M63 69 C72 72, 79 77, 84 84" stroke-width="1.4" />
              <path d="M50 66 C48 76, 51 86, 56 95" stroke-width="1.2" />
              <path d="M66 53 C73 54, 81 58, 86 64" stroke-width="1.2" />
            </g>
          </svg>
        </div>
      </div>

      <!-- ASHES BEFORE DAWN CAMPFIRE MAIN MENU -->
      <div id="dbd-overlay" class="dbd-overlay campfire-lobby">
        <div class="campfire-bg-wrap">
          <img id="campfire-bg-img" class="campfire-bg-img" src="/images/lobby-campfire-horror.jpg" alt="Ashes Before Dawn Campfire Lobby" onerror="this.style.display='none'" />
          <canvas id="campfire-anim-canvas" class="campfire-anim-canvas"></canvas>
          <div class="campfire-bg-scrim"></div>
        </div>

        <!-- Top-Right Currency & Grade Bar -->
        <div class="campfire-top-right">
          <button id="btn-top-shards" class="currency-chip clickable" title="Soul Shards — คลิกเปิดร้าน Shards &amp; ชุดตัวละคร">
            ${DBD_MENU_ICONS.shard}<span id="lobby-shards-val">250</span>
          </button>
          <button id="btn-top-bp" class="currency-chip bp clickable" title="Ash Points — คลิกเปิด Ashweb">
            ${DBD_MENU_ICONS.bloodpoint}<span id="lobby-bp-val">15,000</span>
          </button>
          <button id="btn-top-profile" class="profile-chip clickable" title="คลิกดู Grade, MMR และสำรองเซฟ">
            <div class="profile-meta">
              <div class="profile-name" id="lobby-grade-label">Ash IV • Ash IV</div>
              <div class="profile-sub">THE ECLIPSE REALM // BLACKFORGE</div>
            </div>
            <div class="profile-badge" id="lobby-grade-badge"></div>
          </button>
        </div>

        <!-- Left Vertical Main Menu Stack -->
        <div class="campfire-menu-column">
          <div class="campfire-brand">
            <div class="brand-title-row">
              <div class="brand-kicker">ASHES BEFORE DAWN</div>
            </div>
            <div id="lobby-brand-sub" class="brand-sub">BLACKFORGE FOUNDRY • 3 MAPS • ${counts.generators} GENS • ${counts.hooks} HOOKS • ${counts.pallets} PALLETS</div>
          </div>

          <div id="dbd-resume-banner" class="resume-banner campfire-resume hidden">
            <span>พักการไล่ล่าชั่วคราว (PAUSED)</span>
            <div class="resume-actions">
              <button id="btn-resume-game" class="mini-btn primary">เล่นต่อ</button>
              <button id="btn-pause-settings" class="mini-btn">ตั้งค่า</button>
              <button id="btn-restart-trial" class="mini-btn">เริ่มใหม่</button>
              <button id="btn-pause-return-lobby" class="mini-btn danger">ออกแมตช์</button>
            </div>
          </div>

          <!-- Primary Expandable "เล่น" Tile -->
          <div class="dbd-menu-group open" id="menu-group-play">
            <button id="btn-toggle-play-drawer" class="dbd-menu-tile primary-tile">
              <span class="tile-emblem">${DBD_MENU_ICONS.play}</span>
              <span class="tile-text">
                <strong>เล่น</strong>
                <small>เข้าสู่การไล่ล่า 4v1 กับบอท (Play vs Bots)</small>
              </span>
              <span class="tile-caret">▾</span>
            </button>

            <div class="dbd-play-drawer" id="dbd-play-drawer">
              <button id="btn-mobile-match-config" class="mobile-config-summary-btn" type="button">
                <span class="mcs-dot"></span>
                <span id="mobile-match-summary" class="mcs-text">ปานกลาง • 60 วิ • Ironjaw • โรงหลอมเหล็ก</span>
                <span class="mcs-edit">ปรับแต่ง ▾</span>
              </button>
              <div class="drawer-config" id="dbd-drawer-config">
                <div class="mobile-config-head">
                  <span>⚙ ตั้งค่าการไล่ล่า 4v1 กับบอท</span>
                  <button id="btn-close-mobile-config" class="mini-btn primary" type="button">✓ เสร็จสิ้น</button>
                </div>
                <div class="drawer-row">
                  <span class="drawer-lbl">ความยากบอท:</span>
                  <div class="pill-toggle-group" id="diff-group">
                    <button class="toggle-pill" data-diff="easy">ง่าย</button>
                    <button class="toggle-pill active" data-diff="normal">ปานกลาง</button>
                    <button class="toggle-pill" data-diff="hard">ยาก</button>
                    <button class="toggle-pill" data-diff="auto" title="ปรับความยากบอทอัตโนมัติตามค่า MMR ของคุณ">ตาม MMR</button>
                  </div>
                </div>
                <div class="drawer-row">
                  <span class="drawer-lbl">เวลาซ่อมไฟ:</span>
                  <div class="pill-toggle-group" id="gen-time-group">
                    <button class="toggle-pill active" data-gentime="60">60 วิ</button>
                    <button class="toggle-pill" data-gentime="90">90 วิ (ต้นฉบับ)</button>
                  </div>
                </div>
                <div class="drawer-row killer-pick-row">
                  <span class="drawer-lbl">เลือกฆาตกร (KILLER):</span>
                  <div class="pill-toggle-group killer-pills" id="killer-pick-group">
                    ${KILLERS_LIST.map(
                      (k) => `<button class="toggle-pill ${k.id === 'trapper' ? 'active' : ''}" data-killer="${k.id}" title="${k.nameEn} — ${k.powerNameTh}">${getKillerIcon(k.id)}<span>${k.nameEn.replace('The ', '')}</span></button>`,
                    ).join('')}
                    <button class="toggle-pill" data-killer="random" title="สุ่ม Killer ทั้ง 5 ตัว">${getKillerIcon('random')}<span>สุ่ม</span></button>
                  </div>
                </div>
                <div class="drawer-row killer-pick-row">
                  <span class="drawer-lbl">เลือกแผนที่ (MAP):</span>
                  <div class="pill-toggle-group killer-pills" id="map-pick-group">
                    ${MAPS_LIST.map(
                      (m) => `<button class="toggle-pill ${m.id === 'blackforge' ? 'active' : ''}" data-map="${m.id}" title="${m.nameEn} — ${m.descTh}"><span>${m.shortLabelTh}</span></button>`,
                    ).join('')}
                    <button class="toggle-pill" data-map="random" title="สุ่มแผนที่ทั้ง 3 แบบ"><span>สุ่มแผนที่</span></button>
                  </div>
                </div>
              </div>

              <button id="btn-play-bots-survivor" class="drawer-launch-btn survivor">
                <span class="dl-icon">${DBD_MENU_ICONS.survivorRole}</span>
                <span>
                  <strong>เล่นฝั่งผู้รอดชีวิต (SURVIVOR 4v1)</strong>
                  <small>ร่วมมือกับ AI 3 คน ซ่อมไฟ 5 เครื่อง หนีตายจากฆาตกรในหมอก</small>
                </span>
              </button>

              <button id="btn-play-bots-killer" class="drawer-launch-btn killer">
                <span class="dl-icon" id="killer-launch-icon">${getKillerIcon('trapper')}</span>
                <span>
                  <strong id="killer-launch-title">เล่นฝั่งฆาตกร (THE IRONJAW)</strong>
                  <small id="killer-launch-sub">วางกับดักเหล็ก (Jaw Snares) ล่าเหยื่อ 4 คน สังเวยแด่ The Eclipse</small>
                </span>
              </button>
            </div>
          </div>

          <!-- Online Multiplayer 4v1 Custom Ritual Tile -->
          <button id="btn-open-multiplayer" class="dbd-menu-tile mp-menu-tile">
            <span class="tile-emblem">${DBD_MENU_ICONS.multiplayer}</span>
            <span class="tile-text">
              <strong>เล่นออนไลน์ 4v1</strong>
              <small>สร้างห้อง / เข้าด้วยรหัส Room Code • AI Bot Backfill • เซิร์ฟเวอร์กลาง</small>
            </span>
            <span class="tile-tag red">ONLINE</span>
          </button>

          <!-- Ashweb -->
          <button id="btn-open-bloodweb" class="dbd-menu-tile bloodweb-tile">
            <span class="tile-emblem">${DBD_MENU_ICONS.bloodweb}</span>
            <span class="tile-text">
              <strong>ใยเถ้าอัคคี<span class="pc-only-paren"> (Ashweb)</span></strong>
              <small id="lobby-bloodweb-summary">ใช้ Ash Points อัปเกรด Perk Tier I→III &amp; ปลดล็อกไอเทม</small>
            </span>
            <span class="tile-tag red">ASHWEB</span>
          </button>

          <!-- Loadout -->
          <button id="btn-open-loadout" class="dbd-menu-tile">
            <span class="tile-emblem">${DBD_MENU_ICONS.loadout}</span>
            <span class="tile-text">
              <strong>ชุดอุปกรณ์ &amp; ฆาตกร<span class="pc-only-paren"> (Loadout)</span></strong>
              <small id="lobby-loadout-summary">5 Killers • 5 Items • 11 Perks</small>
            </span>
          </button>

          <!-- Tutorial -->
          <button id="btn-open-tutorial" class="dbd-menu-tile">
            <span class="tile-emblem">${DBD_MENU_ICONS.tutorial}</span>
            <span class="tile-text">
              <strong>โหมดฝึกสอน<span class="pc-only-paren"> (Tutorial)</span></strong>
              <small id="lobby-tutorial-summary">เริ่มต้น • กลาง (Looping) • สูง (Killer) รับรางวัล AP</small>
            </span>
            <span class="tile-tag green">DRILLS</span>
          </button>

          <!-- Sandbox -->
          <button id="btn-sandbox-survivor" class="dbd-menu-tile">
            <span class="tile-emblem">${DBD_MENU_ICONS.sandbox}</span>
            <span class="tile-text">
              <strong>สำรวจแผนที่อิสระ<span class="pc-only-paren"> (Sandbox)</span></strong>
              <small id="lobby-sandbox-sub">เดินสำรวจแผนที่ที่เลือก สลับ TPS/FPS และทดสอบ Pallet</small>
            </span>
            <span class="tile-tag blue">FREE</span>
          </button>

          <!-- Model Studio -->
          <button id="btn-open-studio" class="dbd-menu-tile">
            <span class="tile-emblem">${DBD_MENU_ICONS.studio}</span>
            <span class="tile-text">
              <strong>คลังโมเดล 3D<span class="pc-only-paren"> &amp; อนิเมชัน</span></strong>
              <small>นำเข้าและพรีวิวไฟล์คนจริง .GLB / .FBX (Mixamo) 360°</small>
            </span>
            <span class="tile-tag orange">STUDIO</span>
          </button>

          <!-- Archives / Manual -->
          <button id="btn-open-manual" class="dbd-menu-tile">
            <span class="tile-emblem">${DBD_MENU_ICONS.archives}</span>
            <span class="tile-text">
              <strong>คลังเอกสาร<span class="pc-only-paren"> (The Archives)</span></strong>
              <small>กติกา Dawn Collapse, Hatch, Anti-Camp และคู่มือ Killer</small>
            </span>
          </button>

          <!-- Settings -->
          <button id="btn-open-settings" class="dbd-menu-tile">
            <span class="tile-emblem">${DBD_MENU_ICONS.settings}</span>
            <span class="tile-text">
              <strong>ตั้งค่าระบบ (Settings)</strong>
              <small>ความไวเมาส์, FOV, เสียง 3D แยกหมวด, กราฟิก และปุ่มคีย์บอร์ด</small>
            </span>
          </button>
        </div>

        <!-- Bottom-Left Authentic DBD Utility Dock -->
        <div class="campfire-bottom-bar">
          <button id="btn-lobby-mute" class="utility-btn" title="เปิด/ปิดเสียง">${DBD_MENU_ICONS.soundOn}<span>เสียง: เปิด</span></button>
          <button id="btn-lobby-settings" class="utility-btn" title="เปิดหน้าตั้งค่าเกม">${DBD_MENU_ICONS.settings}<span>ตั้งค่า</span></button>
          ${
            isNativeMobileApp()
              ? ''
              : `<a id="btn-download-apk" class="utility-btn apk-download-btn" href="/download/AshesBeforeDawn-Android.apk" download="AshesBeforeDawn-Android.apk" title="ดาวน์โหลดไฟล์ติดตั้ง Android .APK">📱<span>โหลด APK มือถือ</span></a>`
          }
          <span class="utility-pill">OUTLAST THE NIGHT // ASHES BEFORE DAWN 4v1</span>
        </div>

        <!-- Archives / Rules Modal -->
        <div id="dbd-manual-modal" class="manual-modal-backdrop hidden">
          <div class="dbd-modal manual-modal-card">
            <div class="studio-header">
              <div>
                <div class="studio-kicker">THE ARCHIVES // SURVIVOR &amp; KILLER COMPENDIUM</div>
                <h2 class="studio-title">คลังเอกสาร กติกาการไล่ล่า และช่วงท้ายเกม (Endgame)</h2>
              </div>
              <button id="btn-close-manual" class="studio-icon-btn">✕</button>
            </div>

            <div class="manual-grid">
              <div class="manual-card">
                <h3>${DBD_MENU_ICONS.flame} Dawn Collapse (2 นาที)</h3>
                <p>เริ่มนับถอยหลังทันทีเมื่อเปิด Exit Gate บานแรก หรือเมื่อ Killer เหยียบปิด Hatch เวลาจะ<strong>ชะลอลง 50%</strong> เมื่อมีผู้รอดชีวิตล้มหรือถูกแขวน หากหมดเวลา The Eclipse จะสังเวยผู้ที่เหลือทั้งหมดทันที</p>
              </div>
              <div class="manual-card">
                <h3>${DBD_MENU_ICONS.hatch} ระบบ The Hatch (หลบหนีพิเศษ)</h3>
                <p>เปิดอัตโนมัติเมื่อเหลือผู้รอดชีวิตคนสุดท้าย พร้อมเสียงฮัม 3D ให้ฟังหา Survivor กระโดดหนีได้แม้กำลังคลานอยู่ ส่วน Killer สามารถเหยียบปิด Hatch เพื่อเปิดไฟประตูและเริ่ม Dawn Collapse ได้ทันที</p>
              </div>
              <div class="manual-card">
                <h3>${DBD_MENU_ICONS.hook} Anti-Face-Camp</h3>
                <p>ก่อนประตูทางออกเปิดไฟ หาก Killer ยืนเฝ้าประชิดหน้าตะขอโดยไม่มีเพื่อนอยู่ใกล้ เกจ Anti-Face-Camp จะเพิ่มขึ้นจนเต็ม 100% ทำให้ผู้ถูกแขวนกด <kbd>Space / E</kbd> ปลดตัวเองลงจากตะขอได้ทันที</p>
              </div>
              <div class="manual-card">
                <h3>${DBD_MENU_ICONS.archives} คำศัพท์ 4v1 Survival Horror</h3>
                <ul>
                  <li><strong>Camping / Face Camping:</strong> เฝ้าใกล้หรือประชิดหน้าตะขอ</li>
                  <li><strong>Tunneling:</strong> เน้นไล่ล่าเหยื่อคนเดิมซ้ำจนถูกสังเวย</li>
                  <li><strong>Slugging:</strong> ปล่อยผู้รอดชีวิตล้มไว้บนพื้นแทนการอุ้มทันที</li>
                  <li><strong>Looping / Mind Game:</strong> วิ่งวนสิ่งกีดขวาง &amp; หลอกทิศทางด้วย Red Stain</li>
                  <li><strong>Gen Rush / Body Block:</strong> เร่งซ่อมไฟ / ใช้ตัวขวางทาง Killer</li>
                </ul>
              </div>
              <div class="manual-card">
                <h3>${DBD_MENU_ICONS.killerRole} คู่มือฆาตกรทั้ง 4 ตัว</h3>
                <ul>
                  <li><strong>The Ironjaw:</strong> วางกับดักเหล็กคุมจุด Loop/หน้าต่าง เหยื่อติดกับดักยกขึ้นบ่าได้ทันที</li>
                  <li><strong>The Phantom:</strong> สั่นระฆังล่องหน 6.0 m/s ไร้ Terror Radius แล้วโผล่พุ่งโจมตี</li>
                  <li><strong>The Woodsman:</strong> ขวานขว้าง 5 เล่มข้ามหน้าต่าง/Pallet + Lullaby 45m (เติมที่ Locker)</li>
                  <li><strong>The Ravager:</strong> เลื่อยยนต์พุ่ง 9.2–11.0 m/s ฟันทีเดียวล้ม + ตัด Pallet + Overdrive</li>
                </ul>
              </div>
              <div class="manual-card">
                <h3>${DBD_MENU_ICONS.bloodweb} Ash Points, Ashweb, Grade &amp; MMR</h3>
                <p><strong>Ash Points (AP)</strong> สะสมจาก 4 หมวดต่อฝั่ง (สูงสุดหมวดละ 10,000 AP) ใช้ซื้อโหนดใน <strong>Ashweb</strong> อัปเกรด Perk Tier I→II→III ส่วน <strong>Grade</strong> (Ash → Crimson) วัดความก้าวหน้าจาก Pip และ <strong>MMR</strong> แยกอิสระใช้ปรับความเก่งบอทอัตโนมัติ</p>
              </div>
            </div>
          </div>
        </div>

        <!-- Tutorial Drills Modal -->
        <div id="dbd-tutorial-modal" class="manual-modal-backdrop hidden">
          <div class="dbd-modal tutorial-modal-card">
            <div class="studio-header">
              <div>
                <div class="studio-kicker">ASHES BEFORE DAWN // TRAINING DRILLS</div>
                <h2 class="studio-title">เลือกด่านฝึกสอนในสนามจริง (รับรางวัล Ash Points)</h2>
              </div>
              <button id="btn-close-tutorial" class="studio-icon-btn">✕</button>
            </div>
            <div id="tutorial-drills-grid" class="tutorial-drills-grid"></div>
          </div>
        </div>
      </div>

      <!-- Post-Trial Summary Overlay -->
      <div id="dbd-summary-overlay" class="dbd-overlay hidden">
        <div id="dbd-summary-card" class="dbd-modal summary-modal"></div>
      </div>

      <!-- IN-GAME 4v1 TRIAL HUD -->
      <div id="dbd-hud" class="dbd-hud hidden">
        <div class="hud-top-left">
          <div id="hud-mode-pill" class="hud-phase-pill">4v1 TRIAL VS BOTS</div>
          <div id="hud-role-badge" class="hud-role-badge survivor">SURVIVOR</div>
          <div id="hud-zone" class="hud-zone">โรงหลอมเหล็กหลัก</div>
          <div id="hud-perf" class="hud-perf">60 FPS</div>
        </div>

        <!-- Top-Center Dawn Collapse Volcanic Bar -->
        <div id="hud-egc-bar" class="hud-egc-bar hidden">
          <div class="egc-header">
            <span class="egc-title">${DBD_MENU_ICONS.flame} DAWN COLLAPSE</span>
            <span id="hud-egc-slow" class="egc-slow-tag hidden">ชะลอเวลา 50%</span>
            <span id="hud-egc-time" class="egc-time">2:00</span>
          </div>
          <div class="egc-track">
            <div id="hud-egc-fill" class="egc-fill"></div>
          </div>
        </div>

        <div id="hud-spectate-banner" class="hud-spectate-banner hidden"></div>
        <div id="hud-tutorial-box" class="hud-tutorial-box hidden"></div>
        <div id="hud-survivor-roster" class="hud-survivor-roster hidden"></div>

        <!-- Right-Edge Ash Points Score Feed -->
        <div id="hud-bp-feed" class="hud-bp-feed"></div>

        <div id="hud-controls" class="hud-top-right">
          <div class="controls-header">ปุ่มควบคุม (กด H ซ่อน/แสดง)</div>
          <ul id="hud-controls-list"></ul>
        </div>

        <div id="hud-crosshair" class="hud-crosshair hidden"></div>
        <div id="hud-lock-hint" class="hud-lock-hint hidden">🖱️ คลิกกลางจอเพื่อล็อกเมาส์ควบคุมกล้อง (กด Esc พักเกม)</div>

        <!-- Authentic DBD Skill Check Wheel -->
        <div id="hud-skillcheck" class="hud-skillcheck hidden">
          <svg viewBox="0 0 160 160" class="sc-svg">
            <circle cx="80" cy="80" r="68" class="sc-aura" />
            <circle cx="80" cy="80" r="60" class="sc-track" />
            <path id="sc-good-arc" class="sc-good" d="" />
            <path id="sc-good-inner-arc" class="sc-good-inner" d="" />
            <path id="sc-great-arc" class="sc-great" d="" />
            <line id="sc-needle" x1="80" y1="80" x2="80" y2="10" class="sc-needle" />
            <circle cx="80" cy="80" r="5" class="sc-hub" />
          </svg>
          <div class="sc-center-key">SPACE</div>
        </div>
        <div id="hud-sc-feedback" class="hud-sc-feedback hidden"></div>

        <!-- Anti-Face-Camp Meter -->
        <div id="hud-anticamp" class="hud-anticamp hidden">
          <div id="hud-anticamp-label" class="anticamp-label">เกจ Anti-Face-Camp: 0%</div>
          <div class="anticamp-track">
            <div id="hud-anticamp-fill" class="anticamp-fill"></div>
          </div>
        </div>

        <!-- Center-Bottom Hook Sacrifice Bar (Stage 1 -> Stage 2 Midpoint -> Eclipse!) -->
        <div id="hud-hook-panel" class="hud-hook-panel hidden">
          <div class="hook-claw-wing left">${DBD_MENU_ICONS.chaseClawLeft}</div>
          <div class="hook-panel-core">
            <div class="hook-panel-head">
              <span id="hud-hook-stage-title" class="hook-stage-title">ถูกแขวนบนตะขอ — STAGE 1/3</span>
              <span id="hud-hook-time" class="hook-time">1:00</span>
            </div>
            <div class="hook-life-track">
              <div id="hud-hook-fill" class="hook-life-fill"></div>
              <div class="hook-midpoint-divider" title="จุดเปลี่ยนสู่ระยะที่ 2 (The Eclipse)"></div>
            </div>
            <div id="hud-hook-sub-hint" class="hook-sub-hint">มองเห็นออร่าเพื่อนทั้งแผนที่ • กด [E / คลิกซ้าย] ค้าง พยายามหลุด (4%)</div>
          </div>
          <div class="hook-claw-wing right">${DBD_MENU_ICONS.chaseClawRight}</div>
        </div>

        <!-- Action Progress Bar -->
        <div id="hud-action-bar" class="hud-action-bar hidden">
          <div class="action-bar-head">
            <span id="hud-action-label">กำลังซ่อม Generator</span>
            <span id="hud-action-pct">0%</span>
          </div>
          <div class="action-bar-track">
            <div id="hud-action-fill" class="action-bar-fill"></div>
          </div>
        </div>

        <div id="hud-prompt" class="hud-prompt hidden">
          <div id="hud-prompt-title" class="prompt-title"></div>
          <div id="hud-prompt-sub" class="prompt-sub"></div>
        </div>

        <!-- Bottom-Left Objective Counter, Item / Killer Power & Status Effects -->
        <div class="hud-bottom-left">
          <div class="bottom-left-row">
            <div class="gen-counter">
              <div id="hud-gen-icon" class="gen-icon">${DBD_MENU_ICONS.generator}</div>
              <div>
                <div id="hud-gen-num" class="gen-num">5</div>
                <div id="hud-gen-label" class="gen-label">Generators ที่ต้องซ่อม</div>
              </div>
            </div>
            <div id="hud-item-card" class="hud-item-card hidden"></div>
            <div id="hud-killer-power" class="hud-killer-power hidden"></div>
          </div>
          <div id="hud-status-effects" class="status-pills"></div>
          <div class="status-pills">
            <span id="hud-stance" class="pill">ยืนนิ่ง</span>
            <span id="hud-hatch-pill" class="pill hidden">The Hatch เปิดอยู่</span>
            <span id="hud-bloodlust" class="pill hidden">Bloodlust I</span>
            <span id="hud-model-status" class="pill">โมเดล [M]: Fallback</span>
            <span id="hud-aura-status" class="pill">Aura [V]: ปิด</span>
          </div>
        </div>

        <!-- Iconic Bottom-Right 4-Perk Diamond Cluster -->
        <div id="hud-perks-cluster" class="hud-perks-cluster hidden"></div>
      </div>

      <!-- Global Toast (visible across Playing, Lobby, Modals & Post-Match Summary!) -->
      <div id="hud-toast" class="hud-toast hidden"></div>
    `;
    parent.appendChild(this.root);

    this.overlayEl = this.root.querySelector('#dbd-overlay')!;
    this.resumeBannerEl = this.root.querySelector('#dbd-resume-banner')!;
    this.restartTrialBtn = this.root.querySelector('#btn-restart-trial')!;
    this.lockHintEl = this.root.querySelector('#hud-lock-hint')!;
    this.manualModalEl = this.root.querySelector('#dbd-manual-modal')!;
    this.tutorialModalEl = this.root.querySelector('#dbd-tutorial-modal')!;
    window.addEventListener('keydown', this.onWindowKeyDown);
    this.hudEl = this.root.querySelector('#dbd-hud')!;
    this.terrorOverlayEl = this.root.querySelector('#dbd-terror-vignette')!;
    this.injuryOverlayEl = this.root.querySelector('#dbd-injury-vignette')!;
    this.entityOverlayEl = this.root.querySelector('#dbd-entity-vignette')!;
    this.blindOverlayEl = this.root.querySelector('#dbd-blind-overlay')!;
    this.lockerOverlayEl = this.root.querySelector('#dbd-locker-vignette')!;
    this.visualHeartEl = this.root.querySelector('#dbd-visual-heart')!;
    this.vhHeartWrapEl = this.root.querySelector('#vh-heart-wrap')!;
    this.vhGlowEl = this.root.querySelector('#vh-glow')!;
    this.vhRingEl = this.root.querySelector('#vh-ring')!;
    this.vhLullabyEl = this.root.querySelector('#vh-lullaby')!;
    this.vhVeinsEl = this.root.querySelector('#vh-veins')!;
    this.vhCoreEl = this.root.querySelector('#vh-core')!;
    this.summaryOverlayEl = this.root.querySelector('#dbd-summary-overlay')!;

    this.modePillEl = this.root.querySelector('#hud-mode-pill')!;
    this.roleBadgeEl = this.root.querySelector('#hud-role-badge')!;
    this.zoneEl = this.root.querySelector('#hud-zone')!;
    this.perfEl = this.root.querySelector('#hud-perf')!;
    this.spectateBannerEl = this.root.querySelector('#hud-spectate-banner')!;
    this.egcBoxEl = this.root.querySelector('#hud-egc-bar')!;
    this.egcTimeEl = this.root.querySelector('#hud-egc-time')!;
    this.egcSlowTagEl = this.root.querySelector('#hud-egc-slow')!;
    this.egcFillEl = this.root.querySelector('#hud-egc-fill')!;
    this.antiCampBoxEl = this.root.querySelector('#hud-anticamp')!;
    this.antiCampLabelEl = this.root.querySelector('#hud-anticamp-label')!;
    this.antiCampFillEl = this.root.querySelector('#hud-anticamp-fill')!;
    this.hookPanelEl = this.root.querySelector('#hud-hook-panel')!;
    this.hookStageTitleEl = this.root.querySelector('#hud-hook-stage-title')!;
    this.hookTimeEl = this.root.querySelector('#hud-hook-time')!;
    this.hookFillEl = this.root.querySelector('#hud-hook-fill')!;
    this.hookSubHintEl = this.root.querySelector('#hud-hook-sub-hint')!;
    this.survivorRosterEl = this.root.querySelector('#hud-survivor-roster')!;
    this.genIconEl = this.root.querySelector('#hud-gen-icon')!;
    this.genCountNumEl = this.root.querySelector('#hud-gen-num')!;
    this.genCountLabelEl = this.root.querySelector('#hud-gen-label')!;
    this.itemCardEl = this.root.querySelector('#hud-item-card')!;
    this.killerPowerCardEl = this.root.querySelector('#hud-killer-power')!;
    this.perksClusterEl = this.root.querySelector('#hud-perks-cluster')!;
    this.bpFeedEl = this.root.querySelector('#hud-bp-feed')!;
    this.tutorialBoxEl = this.root.querySelector('#hud-tutorial-box')!;
    this.statusEffectsEl = this.root.querySelector('#hud-status-effects')!;
    this.stanceEl = this.root.querySelector('#hud-stance')!;
    this.hatchPillEl = this.root.querySelector('#hud-hatch-pill')!;
    this.bloodlustEl = this.root.querySelector('#hud-bloodlust')!;
    this.auraStatusEl = this.root.querySelector('#hud-aura-status')!;
    this.modelStatusEl = this.root.querySelector('#hud-model-status')!;
    this.promptBoxEl = this.root.querySelector('#hud-prompt')!;
    this.promptTitleEl = this.root.querySelector('#hud-prompt-title')!;
    this.promptSubEl = this.root.querySelector('#hud-prompt-sub')!;
    this.actionBarBoxEl = this.root.querySelector('#hud-action-bar')!;
    this.actionBarLabelEl = this.root.querySelector('#hud-action-label')!;
    this.actionBarFillEl = this.root.querySelector('#hud-action-fill')!;
    this.actionBarPctEl = this.root.querySelector('#hud-action-pct')!;
    this.skillCheckBoxEl = this.root.querySelector('#hud-skillcheck')!;
    this.skillCheckGoodPathEl = this.root.querySelector('#sc-good-arc')!;
    this.skillCheckGoodInnerPathEl = this.root.querySelector('#sc-good-inner-arc')!;
    this.skillCheckGreatPathEl = this.root.querySelector('#sc-great-arc')!;
    this.skillCheckNeedleEl = this.root.querySelector('#sc-needle')!;
    this.skillCheckFeedbackEl = this.root.querySelector('#hud-sc-feedback')!;
    this.controlsPanelEl = this.root.querySelector('#hud-controls')!;
    this.controlsHeaderEl = this.root.querySelector('#hud-controls .controls-header')!;
    this.controlsListEl = this.root.querySelector('#hud-controls-list')!;
    this.scCenterKeyEl = this.root.querySelector('#hud-skillcheck .sc-center-key')!;
    this.lobbyMuteBtn = this.root.querySelector<HTMLButtonElement>('#btn-lobby-mute')!;
    this.crosshairEl = this.root.querySelector('#hud-crosshair')!;
    this.toastEl = this.root.querySelector('#hud-toast')!;
    this.backdropAnimator = new CampfireBackdropAnimator(
      this.root.querySelector<HTMLCanvasElement>('#campfire-anim-canvas')!,
      this.root.querySelector<HTMLImageElement>('#campfire-bg-img')!,
    );

    // Accordion Play button toggle
    const playGroup = this.root.querySelector('#menu-group-play')!;
    this.root.querySelector('#btn-toggle-play-drawer')?.addEventListener('click', () => {
      playGroup.classList.toggle('open');
    });

    // Mobile Lobby expandable Match Config sheet toggle
    const drawerConfigEl = this.root.querySelector('#dbd-drawer-config');
    const mobileConfigBtn = this.root.querySelector('#btn-mobile-match-config');
    mobileConfigBtn?.addEventListener('click', () => {
      const opened = drawerConfigEl?.classList.toggle('mobile-open') ?? false;
      mobileConfigBtn.classList.toggle('open', opened);
    });
    this.root.querySelector('#btn-close-mobile-config')?.addEventListener('click', () => {
      drawerConfigEl?.classList.remove('mobile-open');
      mobileConfigBtn?.classList.remove('open');
    });

    const syncMobileMatchSummary = (): void => {
      const el = this.root.querySelector('#mobile-match-summary');
      if (!el) return;
      const diffTxt =
        this.selectedDifficulty === 'easy'
          ? 'ง่าย'
          : this.selectedDifficulty === 'hard'
            ? 'ยาก'
            : this.selectedDifficulty === 'auto'
              ? 'ตาม MMR'
              : 'ปานกลาง';
      const killerTxt =
        this.selectedKillerChoice === 'random'
          ? 'สุ่มฆาตกร'
          : KILLER_BY_ID[this.selectedKillerChoice].nameEn.replace('The ', '');
      const mapTxt =
        this.selectedMapChoice === 'random'
          ? 'สุ่มแมพ'
          : getMapLayout(this.selectedMapChoice).shortLabelTh;
      el.textContent = `${diffTxt} • ${this.selectedGenSeconds}วิ • ${killerTxt} • ${mapTxt}`;
    };

    // Difficulty toggles
    this.root.querySelectorAll<HTMLButtonElement>('#diff-group .toggle-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedDifficulty = btn.dataset.diff as BotDifficulty | 'auto';
        this.root.querySelectorAll('#diff-group .toggle-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        syncMobileMatchSummary();
      });
    });

    // Generator time toggles
    this.root.querySelectorAll<HTMLButtonElement>('#gen-time-group .toggle-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectedGenSeconds = (Number(btn.dataset.gentime) === 90 ? 90 : 60) as 60 | 90;
        this.root.querySelectorAll('#gen-time-group .toggle-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        syncMobileMatchSummary();
      });
    });

    // Killer selector toggles
    this.selectedKillerChoice = callbacks.getLoadout().killerId;
    this.syncKillerPickerUI();
    this.root.querySelectorAll<HTMLButtonElement>('#killer-pick-group .toggle-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pick = btn.dataset.killer as KillerId | 'random';
        this.selectedKillerChoice = pick;
        if (pick !== 'random') {
          callbacks.onSelectKillerId(pick);
        }
        this.syncKillerPickerUI();
        syncMobileMatchSummary();
      });
    });

    // Map selector toggles
    this.root.querySelectorAll<HTMLButtonElement>('#map-pick-group .toggle-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pick = btn.dataset.map as MapId | 'random';
        this.selectedMapChoice = pick;
        this.root.querySelectorAll('#map-pick-group .toggle-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        syncMobileMatchSummary();
        const subEl = this.root.querySelector('#lobby-brand-sub');
        if (subEl) {
          if (pick === 'random') {
            subEl.textContent = `RANDOM REALM (3 MAPS) • ${counts.generators} GENS • ${counts.hooks} HOOKS • ${counts.pallets} PALLETS`;
          } else {
            const layout = getMapLayout(pick);
            subEl.textContent = `${layout.nameEn.toUpperCase()} • ${counts.generators} GENS • ${counts.hooks} HOOKS • ${counts.pallets} PALLETS`;
          }
        }
      });
    });
    syncMobileMatchSummary();

    const resolveKillerId = (): KillerId =>
      this.selectedKillerChoice === 'random' ? pickRandomKillerId() : this.selectedKillerChoice;
    const resolveMapId = (): MapId =>
      this.selectedMapChoice === 'random' ? pickRandomMapId() : this.selectedMapChoice;
    const resolveDifficulty = (role: GameRole): BotDifficulty => {
      if (this.selectedDifficulty !== 'auto') return this.selectedDifficulty;
      const prof = callbacks.getProfile();
      return difficultyFromMMR(role === 'survivor' ? prof.survivorMMR : prof.killerMMR);
    };

    this.root.querySelector('#btn-play-bots-survivor')?.addEventListener('click', () => {
      const settings: TrialSettings = {
        mode: 'trial_bots',
        playerRole: 'survivor',
        difficulty: resolveDifficulty('survivor'),
        genRepairSeconds: this.selectedGenSeconds,
        killerId: resolveKillerId(),
        mapId: resolveMapId(),
        loadout: callbacks.getLoadout(),
      };
      callbacks.onStartTrial(settings);
    });

    this.root.querySelector('#btn-play-bots-killer')?.addEventListener('click', () => {
      const settings: TrialSettings = {
        mode: 'trial_bots',
        playerRole: 'killer',
        difficulty: resolveDifficulty('killer'),
        genRepairSeconds: this.selectedGenSeconds,
        killerId: resolveKillerId(),
        mapId: resolveMapId(),
        loadout: callbacks.getLoadout(),
      };
      callbacks.onStartTrial(settings);
    });

    this.root.querySelector('#btn-open-multiplayer')?.addEventListener('click', () => callbacks.onOpenMultiplayer());
    this.root.querySelector('#btn-open-bloodweb')?.addEventListener('click', () => callbacks.onOpenBloodweb('survivor'));
    this.root.querySelector('#btn-top-bp')?.addEventListener('click', () => callbacks.onOpenBloodweb('survivor'));
    this.root.querySelector('#btn-top-shards')?.addEventListener('click', () => callbacks.onOpenBloodweb('shop'));
    this.root.querySelector('#btn-top-profile')?.addEventListener('click', () => callbacks.onOpenBloodweb('profile'));

    this.root.querySelector('#btn-open-tutorial')?.addEventListener('click', () => {
      this.renderTutorialDrillsModal(callbacks.onStartTutorial);
      this.tutorialModalEl.classList.remove('hidden');
    });
    this.root.querySelector('#btn-close-tutorial')?.addEventListener('click', () => {
      this.tutorialModalEl.classList.add('hidden');
    });
    this.tutorialModalEl.addEventListener('click', (e) => {
      if (e.target === this.tutorialModalEl) this.tutorialModalEl.classList.add('hidden');
    });

    this.root.querySelector('#btn-open-loadout')?.addEventListener('click', () => callbacks.onOpenLoadout());
    this.root.querySelector('#btn-sandbox-survivor')?.addEventListener('click', () => callbacks.onStartSandbox('survivor', resolveMapId()));
    this.root.querySelector('#btn-open-studio')?.addEventListener('click', () => callbacks.onOpenModelStudio());
    this.root.querySelector('#btn-open-settings')?.addEventListener('click', () => callbacks.onOpenSettings());
    this.root.querySelector('#btn-lobby-settings')?.addEventListener('click', () => callbacks.onOpenSettings());
    this.root.querySelector('#btn-pause-settings')?.addEventListener('click', () => callbacks.onOpenSettings());

    this.root.querySelector('#btn-open-manual')?.addEventListener('click', () => {
      this.manualModalEl.classList.remove('hidden');
    });
    this.root.querySelector('#btn-close-manual')?.addEventListener('click', () => {
      this.manualModalEl.classList.add('hidden');
    });
    this.manualModalEl.addEventListener('click', (e) => {
      if (e.target === this.manualModalEl) {
        this.manualModalEl.classList.add('hidden');
      }
    });

    this.lobbyMuteBtn.addEventListener('click', () => {
      const muted = callbacks.onToggleMute();
      this.setMutedUI(muted);
    });

    this.root.querySelector('#btn-resume-game')?.addEventListener('click', () => callbacks.onResumeActive());
    this.root.querySelector('#btn-restart-trial')?.addEventListener('click', () => callbacks.onRestartActive());
    this.root.querySelector('#btn-pause-return-lobby')?.addEventListener('click', () => callbacks.onReturnToLobby());
  }

  setMode(mode: 'menu' | 'playing' | 'studio' | 'summary', canResume = false, canRestart = true): void {
    this.overlayEl.classList.toggle('hidden', mode !== 'menu');
    this.backdropAnimator.setActive(mode === 'menu');
    this.resumeBannerEl.classList.toggle('hidden', !(mode === 'menu' && canResume));
    this.restartTrialBtn.classList.toggle('hidden', !canRestart);
    this.manualModalEl.classList.add('hidden');
    this.tutorialModalEl.classList.add('hidden');
    this.hudEl.classList.toggle('hidden', mode !== 'playing');
    this.summaryOverlayEl.classList.toggle('hidden', mode !== 'summary');
    if (mode !== 'playing') {
      this.lockHintEl.classList.add('hidden');
      this.terrorOverlayEl.style.opacity = '0';
      this.injuryOverlayEl.style.opacity = '0';
      this.injuryOverlayEl.classList.remove('dying-pulse');
      this.entityOverlayEl.style.opacity = '0';
      this.blindOverlayEl.style.opacity = '0';
      this.lockerOverlayEl.classList.remove('active', 'danger');
      this.visualHeartEl.classList.add('hidden');
    }
  }

  setPointerLocked(locked: boolean, playing: boolean): void {
    this.lockHintEl.classList.toggle('hidden', !playing || locked);
  }

  updateLobbyProgression(profile: PlayerProfile): void {
    const bpEl = this.root.querySelector('#lobby-bp-val');
    const shardEl = this.root.querySelector('#lobby-shards-val');
    const gradeEl = this.root.querySelector('#lobby-grade-label');
    const badgeEl = this.root.querySelector('#lobby-grade-badge');
    const bwSubEl = this.root.querySelector('#lobby-bloodweb-summary');
    const tutSubEl = this.root.querySelector('#lobby-tutorial-summary');
    const survGrade = computeGradeInfo(profile.survivorTotalPips);
    const killGrade = computeGradeInfo(profile.killerTotalPips);
    const topGrade = survGrade.index >= killGrade.index ? survGrade : killGrade;

    if (bpEl) bpEl.textContent = profile.bloodpoints.toLocaleString();
    if (shardEl) shardEl.textContent = profile.iridescentShards.toLocaleString();
    if (gradeEl) {
      gradeEl.textContent = `SURV ${survGrade.label} • KILL ${killGrade.label}`;
    }
    if (badgeEl) {
      badgeEl.innerHTML = renderGradeCrestSvg(topGrade);
    }
    if (bwSubEl) {
      bwSubEl.textContent = `${profile.bloodpoints.toLocaleString()} AP • Surv Lv.${profile.survivorLevel} / Kill Lv.${profile.killerLevel}${profile.nextTrialBpBonusPct > 0 ? ` • +${profile.nextTrialBpBonusPct}% AP` : ''}`;
    }
    if (tutSubEl) {
      tutSubEl.textContent = `ผ่านแล้ว ${profile.completedDrills.length} / 3 ด่าน • รับรางวัล Ash Points ฟรี`;
    }
  }

  private renderTutorialDrillsModal(onStartTutorial: (drillId: TutorialDrillId) => void): void {
    const grid = this.root.querySelector('#tutorial-drills-grid');
    if (!grid) return;
    const completed = this.getProfileFn().completedDrills;

    grid.innerHTML = TUTORIAL_DRILLS.map((drill) => {
      const done = completed.includes(drill.id);
      const roleIcon = drill.role === 'survivor' ? DBD_MENU_ICONS.survivorRole : DBD_MENU_ICONS.killerRole;
      return `
        <div class="tut-drill-card ${done ? 'done' : ''}">
          <div class="tut-drill-head">
            <span class="tut-drill-lvl">${roleIcon} ${drill.levelLabelTh}</span>
            <span class="tut-drill-reward">${done ? '✓ ผ่านแล้ว' : `+${drill.bpReward.toLocaleString()} AP`}</span>
          </div>
          <h3>${drill.titleTh}</h3>
          <p>${drill.descTh}</p>
          <ul class="tut-steps-preview">
            ${drill.steps.map((s) => `<li>— ${s.labelTh}</li>`).join('')}
          </ul>
          <button class="mini-btn primary tut-launch-btn" data-drill="${drill.id}">
            เริ่มฝึกด่านนี้ (${drill.role === 'survivor' ? 'SURVIVOR' : 'KILLER'})
          </button>
        </div>
      `;
    }).join('');

    grid.querySelectorAll<HTMLButtonElement>('.tut-launch-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.tutorialModalEl.classList.add('hidden');
        onStartTutorial(btn.dataset.drill as TutorialDrillId);
      });
    });
  }

  private syncKillerPickerUI(): void {
    this.root.querySelectorAll<HTMLButtonElement>('#killer-pick-group .toggle-pill').forEach((b) => {
      b.classList.toggle('active', b.dataset.killer === this.selectedKillerChoice);
    });
    const iconEl = this.root.querySelector('#killer-launch-icon');
    const titleEl = this.root.querySelector('#killer-launch-title');
    const subEl = this.root.querySelector('#killer-launch-sub');
    if (!iconEl || !titleEl || !subEl) return;
    if (this.selectedKillerChoice === 'random') {
      iconEl.innerHTML = getKillerIcon('random');
      titleEl.textContent = 'เล่นฝั่งฆาตกร (สุ่มจาก 4 KILLERS)';
      subEl.textContent = 'สุ่มเล่น The Ironjaw / The Phantom / The Woodsman / The Ravager';
    } else {
      const def = KILLER_BY_ID[this.selectedKillerChoice];
      iconEl.innerHTML = getKillerIcon(def.id);
      titleEl.textContent = `เล่นฝั่งฆาตกร (${def.nameEn.toUpperCase()})`;
      subEl.textContent = `${def.powerNameTh} • ${def.controlHintTh}`;
    }
  }

  updateLobbyLoadoutSummary(loadout: PlayerLoadout): void {
    if (this.selectedKillerChoice !== 'random') {
      this.selectedKillerChoice = loadout.killerId;
      this.syncKillerPickerUI();
    }
    const el = this.root.querySelector('#lobby-loadout-summary');
    if (!el) return;
    const itemName = loadout.survivorItem !== 'none' ? ITEM_BY_ID[loadout.survivorItem].nameEn : 'No Item';
    const killerName = KILLER_BY_ID[loadout.killerId].nameEn;
    el.textContent = `Survivor: ${itemName} (${loadout.survivorPerks.length} Perks) • Killer: ${killerName} (${loadout.killerPerks.length} Perks)`;
  }

  setShowFps(show: boolean): void {
    this.showFps = show;
    this.perfEl.classList.toggle('hidden', !show);
  }

  setMaxFps(limit: number): void {
    this.backdropAnimator.setMaxFps(limit);
  }

  setGraphicsPreset(preset: 'low' | 'medium' | 'high' | 'ultra'): void {
    this.backdropAnimator.setGraphicsPreset(preset);
  }

  setVisualHeartbeat(enabled: boolean): void {
    this.visualHeartbeatEnabled = enabled;
    if (!enabled) {
      this.visualHeartEl.classList.add('hidden');
    }
  }

  setMutedUI(muted: boolean): void {
    this.lobbyMuteBtn.innerHTML = muted
      ? `${DBD_MENU_ICONS.soundOff}<span>เสียง: ปิด</span>`
      : `${DBD_MENU_ICONS.soundOn}<span>เสียง: เปิด</span>`;
  }

  applyKeybindings(kb: KeyBindings): void {
    this.activeKeybindings = { ...kb };
    this.scCenterKeyEl.textContent = formatKeyCode(kb.secondary).toUpperCase();
    this.controlsHeaderEl.textContent = `ปุ่มควบคุม (กด ${formatKeyCode(kb.helpToggle)} ซ่อน/แสดง)`;
    this.configureControlsLegend(
      this.lastLegendArgs.mode,
      this.lastLegendArgs.role,
      this.lastLegendArgs.killerId,
      kb,
    );
  }

  configureControlsLegend(
    mode: GameMode,
    role: GameRole,
    killerId: KillerId = 'trapper',
    kb: KeyBindings = this.activeKeybindings,
  ): void {
    this.lastLegendArgs = { mode, role, killerId };
    const kMove = `${formatKeyCode(kb.moveForward)} ${formatKeyCode(kb.moveLeft)} ${formatKeyCode(kb.moveBackward)} ${formatKeyCode(kb.moveRight)}`;
    const kSprint = formatKeyCode(kb.sprint);
    const kCrouch = formatKeyCode(kb.crouch);
    const kInteract = formatKeyCode(kb.interact);
    const kSec = formatKeyCode(kb.secondary);
    const kUse = formatKeyCode(kb.useItem);
    const kAbil = formatKeyCode(kb.ability);
    const kAura = formatKeyCode(kb.auraToggle);
    const kStudio = formatKeyCode(kb.studioToggle);
    const kRole = formatKeyCode(kb.roleSwitch);

    if (mode === 'sandbox') {
      this.controlsListEl.innerHTML = `
        <li><kbd>${kMove}</kbd> เคลื่อนที่ • <kbd>${kSprint}</kbd> วิ่ง</li>
        <li><kbd>${kCrouch}</kbd> ย่อตัว (Survivor)</li>
        <li><kbd>${kSec} / ${kInteract}</kbd> ทดสอบทิ้ง / ตั้ง Pallet</li>
        <li><kbd>${kRole}</kbd> สลับฝั่ง Survivor / Killer</li>
        <li><kbd>${kStudio}</kbd> เปิด Model &amp; Animation Studio</li>
        <li><kbd>${kAura}</kbd> เปิด/ปิด Aura ตรวจฉาก</li>
        <li><kbd>Esc</kbd> กลับหน้า Lobby / ตั้งค่า</li>
      `;
    } else if (role === 'survivor') {
      this.controlsListEl.innerHTML = `
        <li><kbd>${kMove}</kbd> เคลื่อนที่ • <kbd>${kSprint}</kbd> วิ่ง • <kbd>${kCrouch}</kbd> ย่อตัว</li>
        <li><kbd>${kInteract} / M1 ค้าง</kbd> ซ่อมไฟ / ช่วย / รักษา / ค้นกล่อง / ปลดกับดัก / เปิดประตู</li>
        <li><kbd>M2 / ${kUse} ค้าง</kbd> ใช้ไอเทม (Med-Kit / ไฟฉาย / Sabotage / Map / Key)</li>
        <li><kbd>${kSec}</kbd> Skill Check / Pallet / Vault / Locker / Hatch / ปลดตัว</li>
        <li><kbd>${kAbil}</kbd> Last Stand • <kbd>${kAura}</kbd> Aura • <kbd>${kStudio}</kbd> Studio • <kbd>Esc</kbd> พัก</li>
      `;
    } else {
      const kDef = KILLER_BY_ID[killerId];
      this.controlsListEl.innerHTML = `
        <li><kbd>${kMove}</kbd> ไล่ล่า (${kDef.baseSpeed} m/s + Bloodlust)</li>
        <li><kbd>M1</kbd> ฟันอาวุธ / พุ่ง Lunge โจมตี</li>
        <li><kbd>M2 / ${kUse}</kbd> ${kDef.powerNameTh} (${kDef.controlHintTh})</li>
        <li><kbd>${kInteract} / ${kSec}</kbd> อุ้ม / แขวน Hook / ปิด Hatch / พัง Pallet / เตะไฟ / ตู้ Locker</li>
        <li><kbd>${kAura}</kbd> Aura • <kbd>${kStudio}</kbd> Model Studio • <kbd>Esc</kbd> พัก / ตั้งค่า</li>
      `;
    }
  }

  toggleControls(): void {
    this.controlsPanelEl.classList.toggle('collapsed');
  }

  showToast(message: string, duration = 2.6): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.remove('hidden');
    this.toastTimer = duration;
  }

  public tickToast(dt: number): void {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.toastEl.classList.add('hidden');
      }
    }
  }

  updateSandbox(_dt: number, snap: SandboxHudSnapshot): void {
    this.survivorRosterEl.classList.add('hidden');
    this.spectateBannerEl.classList.add('hidden');
    this.egcBoxEl.classList.add('hidden');
    this.antiCampBoxEl.classList.add('hidden');
    this.hookPanelEl.classList.add('hidden');
    this.hatchPillEl.classList.add('hidden');
    this.itemCardEl.classList.add('hidden');
    this.killerPowerCardEl.classList.add('hidden');
    this.perksClusterEl.classList.add('hidden');
    this.bpFeedEl.innerHTML = '';
    this.tutorialBoxEl.classList.add('hidden');
    this.statusEffectsEl.innerHTML = '';
    this.lastItemHtml = '';
    this.lastPowerHtml = '';
    this.lastStatusHtml = '';
    this.lastPerksHtml = '';
    this.lastBpHtml = '';
    this.lastTutHtml = '';
    this.lastCardsHtml = '';
    this.blindOverlayEl.style.opacity = '0';
    this.actionBarBoxEl.classList.add('hidden');
    this.skillCheckBoxEl.classList.add('hidden');
    this.skillCheckFeedbackEl.classList.add('hidden');
    this.bloodlustEl.classList.add('hidden');
    this.terrorOverlayEl.style.opacity = '0';
    this.terrorOverlayEl.style.transform = 'scale(1)';
    this.visualHeartEl.classList.add('hidden');
    this.injuryOverlayEl.style.opacity = '0';
    this.injuryOverlayEl.classList.remove('dying-pulse');
    this.entityOverlayEl.style.opacity = '0';

    const isSurvivor = snap.role === 'survivor';
    this.modePillEl.textContent = 'SANDBOX // FREE EXPLORATION';
    this.modePillEl.classList.remove('online-pill');
    this.roleBadgeEl.textContent = isSurvivor
      ? 'SURVIVOR // THIRD PERSON'
      : 'KILLER: THE IRONJAW // FIRST PERSON';
    this.roleBadgeEl.className = `hud-role-badge ${isSurvivor ? 'survivor' : 'killer'}`;
    this.crosshairEl.classList.toggle('hidden', isSurvivor);

    this.zoneEl.textContent = snap.zoneName;
    if (this.showFps) {
      this.perfEl.textContent = `${snap.fps} FPS • X:${snap.x.toFixed(1)} Z:${snap.z.toFixed(1)}`;
    }
    if (this.lastGenPowered !== false) {
      this.lastGenPowered = false;
      this.genIconEl.innerHTML = DBD_MENU_ICONS.generator;
    }
    this.genCountNumEl.textContent = '5';
    this.genCountNumEl.classList.remove('powered');
    this.genCountLabelEl.textContent = 'GENERATORS IN REALM';

    const stanceLabel: Record<MovementStance, string> = {
      idle: 'ยืนนิ่ง',
      crouch: 'ย่อตัว',
      walk: 'เดิน',
      sprint: isSurvivor ? 'วิ่ง' : 'ไล่ล่า',
    };
    this.stanceEl.textContent = `${stanceLabel[snap.stance]} (${snap.speed.toFixed(2)} m/s)`;
    this.modelStatusEl.textContent = `โมเดล [${formatKeyCode(this.activeKeybindings.studioToggle)}]: ${snap.modelBadgeText}`;
    this.modelStatusEl.classList.toggle('custom-loaded', snap.isCustomModel);
    this.auraStatusEl.textContent = `Aura [${formatKeyCode(this.activeKeybindings.auraToggle)}]: ${snap.auraEnabled ? 'เปิดอยู่' : 'ปิด'}`;
    this.auraStatusEl.classList.toggle('active', snap.auraEnabled);

    if (snap.nearby) {
      this.promptBoxEl.classList.remove('hidden');
      this.promptTitleEl.textContent = `${snap.nearby.labelTh} (${snap.nearby.labelEn})`;
      this.promptSubEl.textContent =
        snap.nearby.type === 'pallet'
          ? snap.nearby.state === 'dropped'
            ? 'วางขวางอยู่ — กด [Space / E] ตั้งกลับ'
            : 'ตั้งอยู่ — กด [Space / E] ทดสอบทิ้ง Pallet'
          : snap.nearby.actionHintTh;
    } else {
      this.promptBoxEl.classList.add('hidden');
    }
  }

  updateTrial(
    _dt: number,
    snap: TrialHudSnapshot,
    fps: number,
    difficulty: BotDifficulty,
    auraEnabled: boolean,
    modelBadgeText: string,
    isCustomModel: boolean,
  ): void {
    this.survivorRosterEl.classList.remove('hidden');

    const diffLabel = difficulty === 'easy' ? 'ง่าย' : difficulty === 'hard' ? 'ยาก' : 'ปานกลาง';
    const isSurvivor = snap.playerRole === 'survivor';
    const kDef = KILLER_BY_ID[snap.killerId];
    if (snap.onlineInfo) {
      const qIcon =
        snap.onlineInfo.quality === 'poor' ? '🔴' : snap.onlineInfo.quality === 'fair' ? '🟡' : '🟢';
      const jitterPart =
        typeof snap.onlineInfo.jitterMs === 'number' && snap.onlineInfo.jitterMs > 0
          ? ` ±${snap.onlineInfo.jitterMs}ms`
          : '';
      const pingStr = snap.onlineInfo.pingMs > 0 ? `${qIcon} ${snap.onlineInfo.pingMs}ms${jitterPart}` : '...';
      this.modePillEl.textContent = `ONLINE 4v1 // ROOM ${snap.onlineInfo.roomCode} • ${snap.onlineInfo.humanCount}/5 • ${pingStr}`;
      this.modePillEl.classList.add('online-pill');
    } else {
      this.modePillEl.textContent = `THE TRIAL 4v1 // AI ${diffLabel}`;
      this.modePillEl.classList.remove('online-pill');
    }
    this.roleBadgeEl.textContent = isSurvivor
      ? 'SURVIVOR'
      : `${kDef.nameEn.toUpperCase()}`;
    this.roleBadgeEl.className = `hud-role-badge ${isSurvivor ? 'survivor' : 'killer'}`;
    this.crosshairEl.classList.toggle('hidden', isSurvivor);

    this.zoneEl.textContent = snap.zoneName;
    if (this.showFps) {
      this.perfEl.textContent = `${fps} FPS • X:${snap.x.toFixed(1)} Z:${snap.z.toFixed(1)}`;
    }

    // Endgame Collapse Burning Countdown Bar
    this.egcBoxEl.classList.toggle('hidden', !snap.egcActive);
    if (snap.egcActive) {
      const pct = Math.max(0, Math.min(100, (snap.egcRemaining / 120) * 100));
      this.egcFillEl.style.width = `${pct.toFixed(1)}%`;
      this.egcTimeEl.textContent = formatClock(snap.egcRemaining);
      this.egcSlowTagEl.classList.toggle('hidden', !snap.egcSlowed);
      this.egcBoxEl.classList.toggle('slowed', snap.egcSlowed);
      this.egcBoxEl.classList.toggle('critical', snap.egcRemaining <= 25);
    }

    // Hatch Status Pill
    if (snap.hatchState === 'open') {
      this.hatchPillEl.classList.remove('hidden');
      this.hatchPillEl.className = 'pill hatch-open';
      this.hatchPillEl.innerHTML = `${DBD_MENU_ICONS.hatch}<span>THE HATCH OPEN (ฟังเสียงฮัม)</span>`;
    } else if (snap.hatchState === 'closed') {
      this.hatchPillEl.classList.remove('hidden');
      this.hatchPillEl.className = 'pill hatch-closed';
      this.hatchPillEl.innerHTML = `${DBD_MENU_ICONS.hatch}<span>THE HATCH CLOSED</span>`;
    } else {
      this.hatchPillEl.classList.add('hidden');
    }

    // Anti-Face-Camp Meter
    const showAntiCamp = isSurvivor && snap.playerHealth === 'hooked' && snap.localAntiCampProgress > 0.01 && !snap.localHookHud?.ascending;
    this.antiCampBoxEl.classList.toggle('hidden', !showAntiCamp);
    if (showAntiCamp) {
      const pct = Math.min(100, Math.round(snap.localAntiCampProgress * 100));
      this.antiCampFillEl.style.width = `${pct}%`;
      this.antiCampBoxEl.classList.toggle('ready', snap.canSelfUnhook);
      this.antiCampLabelEl.textContent = snap.canSelfUnhook
        ? 'ANTI-FACE-CAMP 100% — กด [SPACE / E] ปลดตัวเองทันที!'
        : `ANTI-FACE-CAMP (KILLER เฝ้าตะขอ): ${pct}%`;
    }

    // Authentic Dead by Daylight Hook Sacrifice Bar (Stage 1 -> Stage 2 Midpoint -> Stage 3 Entity Ascension!)
    const hk = snap.localHookHud;
    this.hookPanelEl.classList.toggle('hidden', !hk);
    if (hk) {
      this.hookPanelEl.classList.toggle('stage-2', hk.stage === 2 && !hk.ascending);
      this.hookPanelEl.classList.toggle('stage-3', hk.ascending);
      this.hookFillEl.style.width = `${Math.max(0, Math.min(100, hk.totalLifeFrac * 100)).toFixed(1)}%`;
      if (hk.ascending) {
        this.hookStageTitleEl.textContent = 'THE ECLIPSE กำลังสังเวย... (STAGE 3)';
        this.hookTimeEl.textContent = 'SACRIFICED';
        this.hookSubHintEl.textContent = 'แสงแรกไม่เคยมาถึง — CLAIMED BY THE ECLIPSE';
      } else if (hk.stage === 2) {
        this.hookStageTitleEl.textContent = 'ระยะที่ 2 (STRUGGLE) — THE ECLIPSE กำลังจู่โจม!';
        this.hookTimeEl.textContent = formatClock(hk.remainingSec);
        this.hookSubHintEl.textContent = hk.canSelfUnhook
          ? 'เกจ Anti-Camp เต็ม 100%! กด [SPACE / E] ปลดตัวเองทันที!'
          : `กด [${formatKeyCode(this.activeKeybindings.secondary).toUpperCase()}] ให้ตรงจังหวะ Skill Check เพื่อดันกรงเล็บ The Eclipse!`;
      } else {
        this.hookStageTitleEl.textContent = 'ถูกแขวนบนตะขอ — ระยะที่ 1 (STAGE 1)';
        this.hookTimeEl.textContent = formatClock(hk.remainingSec);
        this.hookSubHintEl.textContent = hk.canSelfUnhook
          ? 'เกจ Anti-Camp เต็ม 100%! กด [SPACE / E] ปลดตัวเองทันที!'
          : `เห็นออร่าเพื่อนทั้งแผนที่ • กด [${formatKeyCode(this.activeKeybindings.interact).toUpperCase()} / คลิกซ้าย] ค้าง พยายามหลุด (4% / พลาด -20 วิ)`;
      }
    }

    // Spectate banner
    if (snap.spectatingName) {
      this.spectateBannerEl.classList.remove('hidden');
      this.spectateBannerEl.textContent = `SPECTATING: ${snap.spectatingName} • กด [TAB] สลับกล้องเพื่อนร่วมทีม`;
    } else {
      this.spectateBannerEl.classList.add('hidden');
    }

    // Generator counter / Exit Gate status
    if (this.lastGenPowered !== snap.gatesPowered) {
      this.lastGenPowered = snap.gatesPowered;
      this.genIconEl.innerHTML = snap.gatesPowered ? DBD_MENU_ICONS.exitGate : DBD_MENU_ICONS.generator;
    }
    if (snap.gatesPowered) {
      this.genCountNumEl.textContent = 'EXIT';
      this.genCountNumEl.classList.add('powered');
      this.genCountLabelEl.textContent = 'เปิดประตู EXIT GATE';
    } else {
      this.genCountNumEl.textContent = `${snap.gensRemaining}`;
      this.genCountNumEl.classList.remove('powered');
      this.genCountLabelEl.textContent = 'GENERATORS LEFT';
    }

    const stanceLabel: Record<MovementStance, string> = {
      idle: 'ยืนนิ่ง',
      crouch: 'ย่อตัว',
      walk: 'เดิน',
      sprint: isSurvivor ? 'วิ่ง' : 'ไล่ล่า',
    };
    this.stanceEl.textContent = `${stanceLabel[snap.playerStance]} (${snap.playerSpeed.toFixed(1)} m/s)`;

    if (!isSurvivor && snap.bloodlustTier > 0) {
      this.bloodlustEl.classList.remove('hidden');
      this.bloodlustEl.innerHTML = `${getStatusEffectIcon('bloodlust')}<span>BLOODLUST TIER ${snap.bloodlustTier}</span>`;
      this.bloodlustEl.classList.add('bloodlust');
    } else {
      this.bloodlustEl.classList.add('hidden');
    }

    this.modelStatusEl.textContent = `โมเดล [${formatKeyCode(this.activeKeybindings.studioToggle)}]: ${modelBadgeText}`;
    this.modelStatusEl.classList.toggle('custom-loaded', isCustomModel);
    this.auraStatusEl.textContent = `Aura [${formatKeyCode(this.activeKeybindings.auraToggle)}]: ${auraEnabled ? 'เปิดอยู่' : 'ปิด'}`;
    this.auraStatusEl.classList.toggle('active', auraEnabled);

    // Visceral Horror Vignettes (100% Beat-Synced Terror Heartbeat, Arterial Injury/Dying, Entity Claws, Blind)
    const hb = snap.heartbeat;
    const terrorAlpha = isSurvivor
      ? snap.terrorIntensity * (0.44 + hb.pulse * 0.5)
      : snap.bloodlustTier > 0
        ? Math.min(0.45, snap.bloodlustTier * 0.16)
        : 0;
    this.terrorOverlayEl.style.opacity = terrorAlpha.toFixed(3);
    if (isSurvivor && snap.terrorIntensity > 0.025) {
      const vigScale = 1 + hb.pulse * (0.01 + snap.terrorIntensity * 0.018);
      const vigBright = 0.92 + hb.pulse * 0.36;
      this.terrorOverlayEl.style.transform = `scale(${vigScale.toFixed(4)})`;
      this.terrorOverlayEl.style.filter = `brightness(${vigBright.toFixed(2)})`;
    } else {
      this.terrorOverlayEl.style.transform = 'scale(1)';
      this.terrorOverlayEl.style.filter = 'none';
    }
    this.renderVisualHeartbeat(snap);
    this.blindOverlayEl.style.opacity = `${snap.killerBlindedAlpha.toFixed(2)}`;
    const inLocker = isSurvivor && snap.playerInLocker;
    this.lockerOverlayEl.classList.toggle('active', inLocker);
    this.lockerOverlayEl.classList.toggle('danger', inLocker && (snap.terrorIntensity > 0.45 || snap.playerLockerCrows >= 2));

    const isDying = isSurvivor && snap.playerHealth === 'dying';
    const isHooked = isSurvivor && snap.playerHealth === 'hooked';
    const hurtOpacity = isDying ? '0.94' : isSurvivor && snap.playerHealth === 'injured' ? '0.58' : '0';
    this.injuryOverlayEl.style.opacity = hurtOpacity;
    this.injuryOverlayEl.classList.toggle('dying-pulse', isDying);

    const entityUrgency = isHooked
      ? snap.localHookHud?.ascending
        ? 1.0
        : snap.localHookHud?.stage === 2
          ? 0.9
          : 0.48
      : snap.egcActive && snap.egcRemaining <= 35
        ? Math.max(0.25, 1 - snap.egcRemaining / 35)
        : 0;
    this.entityOverlayEl.style.opacity = entityUrgency.toFixed(2);

    this.renderEquippedItem(snap);
    this.renderKillerPowerCard(snap);
    this.renderStatusEffects(snap);
    this.renderPerksCluster(snap.perksHud);
    this.renderBpFeed(snap.scoreFeed, snap.totalBpThisTrial);
    this.renderTutorialBox(snap.tutorialHud);
    this.renderSurvivorCards(snap.survivors);

    if (snap.activeAction) {
      this.actionBarBoxEl.classList.remove('hidden');
      this.actionBarLabelEl.textContent = snap.activeAction.label;
      const pct = Math.min(100, Math.round(snap.activeAction.progress * 100));
      this.actionBarPctEl.textContent = `${pct}%`;
      this.actionBarFillEl.style.width = `${pct}%`;
    } else {
      this.actionBarBoxEl.classList.add('hidden');
    }

    if (snap.promptTitle && !snap.localHookHud) {
      this.promptBoxEl.classList.remove('hidden');
      this.promptTitleEl.textContent = snap.promptTitle;
      this.promptSubEl.textContent = snap.promptSub ?? '';
    } else {
      this.promptBoxEl.classList.add('hidden');
    }

    this.renderSkillCheck(snap.skillCheck);
  }

  /**
   * Renders Dead by Daylight's Iconic Visual Terror Radius:
   * - Glowing anatomical heart locked to the Survivor's 3D chest projection
   * - Exact LUB-DUB scale, arterial vein flare, crimson aura & shockwave ring synced to SpatialAudio
   * - Soft misty Lullaby shimmer when The Huntress hums within 45m (outside her 20m Terror Radius)
   */
  private renderVisualHeartbeat(snap: TrialHudSnapshot): void {
    const chest = snap.survivorChestScreen;
    const showHeart =
      this.visualHeartbeatEnabled &&
      snap.playerRole === 'survivor' &&
      !snap.playerInLocker &&
      !snap.summary &&
      chest !== null &&
      chest.visible &&
      (snap.terrorIntensity > 0.025 || snap.lullabyIntensity > 0.04);

    if (!showHeart || !chest) {
      this.visualHeartEl.classList.add('hidden');
      return;
    }

    this.visualHeartEl.classList.remove('hidden');
    this.visualHeartEl.style.left = `${(chest.x * 100).toFixed(2)}%`;
    this.visualHeartEl.style.top = `${(chest.y * 100).toFixed(2)}%`;

    const intensity = snap.terrorIntensity;
    const hb = snap.heartbeat;
    const pulse = hb.pulse;

    // 1. Huntress 45m Lullaby ghostly mist aura around Survivor chest
    const lullabyAlpha = snap.lullabyIntensity > 0.04 ? Math.min(0.75, snap.lullabyIntensity * 0.8) : 0;
    this.vhLullabyEl.style.opacity = lullabyAlpha.toFixed(3);

    // 2. Red Anatomical Heart (active inside Killer Terror Radius)
    if (intensity > 0.025) {
      const baseScale = 0.72 + intensity * 0.36;
      const beatPop = 1 + pulse * (0.14 + intensity * 0.28);
      const finalScale = baseScale * beatPop;
      const beatTiltDeg = pulse * (intensity > 0.5 ? -3.2 : -1.5);
      const heartOpacity = Math.min(0.98, 0.24 + Math.pow(intensity, 0.72) * 0.62 + pulse * 0.24);
      const glowRadius = 8 + intensity * 22 + pulse * 18;

      this.vhHeartWrapEl.style.opacity = heartOpacity.toFixed(3);
      this.vhHeartWrapEl.style.transform = `scale(${finalScale.toFixed(3)}) rotate(${beatTiltDeg.toFixed(2)}deg)`;
      this.vhHeartWrapEl.style.filter = `drop-shadow(0 0 ${glowRadius.toFixed(1)}px rgba(239, 32, 44, ${(0.45 + intensity * 0.5).toFixed(2)})) brightness(${(0.9 + intensity * 0.22 + pulse * 0.35).toFixed(2)})`;

      // Coronary veins & arterial core flare brightly on every LUB-DUB peak
      this.vhVeinsEl.style.opacity = Math.min(1, 0.35 + intensity * 0.4 + pulse * 0.48).toFixed(2);
      this.vhCoreEl.style.opacity = Math.min(1, 0.22 + intensity * 0.45 + pulse * 0.55).toFixed(2);

      // Crimson chest aura bloom
      const glowScale = 0.75 + intensity * 0.55 + pulse * 0.45;
      const glowAlpha = Math.min(0.85, intensity * 0.48 + pulse * 0.38 * intensity);
      this.vhGlowEl.style.opacity = glowAlpha.toFixed(3);
      this.vhGlowEl.style.transform = `scale(${glowScale.toFixed(3)})`;

      // Expanding heartbeat shockwave ring on LUB peak when Killer is getting close!
      if (intensity > 0.2 && hb.shockwave < 0.98) {
        const ringScale = 0.72 + hb.shockwave * (1.15 + intensity * 0.65);
        const ringAlpha = (1 - hb.shockwave) * Math.min(0.85, (intensity - 0.15) * 0.95);
        this.vhRingEl.style.opacity = Math.max(0, ringAlpha).toFixed(3);
        this.vhRingEl.style.transform = `scale(${ringScale.toFixed(3)})`;
      } else {
        this.vhRingEl.style.opacity = '0';
      }
    } else {
      this.vhHeartWrapEl.style.opacity = '0';
      this.vhGlowEl.style.opacity = '0';
      this.vhRingEl.style.opacity = '0';
    }
  }

  private renderEquippedItem(snap: TrialHudSnapshot): void {
    if (snap.playerRole !== 'survivor' || snap.equippedItem === 'none') {
      this.itemCardEl.classList.add('hidden');
      this.lastItemHtml = '';
      return;
    }
    const def = ITEM_BY_ID[snap.equippedItem];
    const pct = snap.itemMaxCharges > 0 ? Math.max(0, Math.min(100, (snap.itemCharges / snap.itemMaxCharges) * 100)) : 0;
    this.itemCardEl.classList.remove('hidden');
    const useKey = formatKeyCode(this.activeKeybindings.useItem);
    const html = `
      <div class="item-card-ico">${getItemIcon(def.id)}</div>
      <div class="item-card-body">
        <div class="item-card-name">${def.nameEn.toUpperCase()} <small>[M2 / ${useKey}]</small></div>
        <div class="item-charge-track"><div class="item-charge-fill" style="width:${pct.toFixed(0)}%"></div></div>
      </div>
    `;
    if (html !== this.lastItemHtml) {
      this.lastItemHtml = html;
      this.itemCardEl.innerHTML = html;
    }
  }

  private renderKillerPowerCard(snap: TrialHudSnapshot): void {
    if (snap.playerRole !== 'killer') {
      this.killerPowerCardEl.classList.add('hidden');
      this.lastPowerHtml = '';
      return;
    }
    const p = snap.killerPowerHud;
    const isCloaked = p.killerId === 'wraith' && p.countText === 'CLOAKED';
    this.killerPowerCardEl.classList.remove('hidden');
    this.killerPowerCardEl.className = `hud-killer-power ${p.overdriveActive ? 'overdrive' : ''} ${isCloaked ? 'cloaked' : ''} ${p.cooldownActive ? 'cooldown' : ''} ${p.hasteActive ? 'haste' : ''}`;
    const html = `
      <div class="kp-icon">${getKillerIcon(p.killerId)}</div>
      <div class="kp-body">
        <div class="kp-head">
          <span class="kp-title">${p.powerNameTh}</span>
          <span class="kp-count">${p.countText}</span>
        </div>
        <div class="kp-charge-track"><div class="kp-charge-fill" style="width:${Math.max(0, Math.min(100, p.chargePct))}%"></div></div>
        <div class="kp-status">${p.statusText}</div>
      </div>
    `;
    if (html !== this.lastPowerHtml) {
      this.lastPowerHtml = html;
      this.killerPowerCardEl.innerHTML = html;
    }
  }

  private renderStatusEffects(snap: TrialHudSnapshot): void {
    const badges: string[] = [];
    if (snap.playerInLocker && snap.playerRole === 'survivor') {
      badges.push(`<span class="pill status-blindness"><span>👁️</span><span>BLINDNESS (ในตู้ Locker)</span></span>`);
      if (snap.playerLockerCrows > 0) {
        badges.push(`<span class="pill status-crows"><span>🐦</span><span>อีกา AFK (${snap.playerLockerCrows}/3)</span></span>`);
      }
    }
    if (snap.enduranceActive) {
      badges.push(`<span class="pill status-endurance">${getStatusEffectIcon('endurance')}<span>ENDURANCE</span></span>`);
    }
    if (snap.exhaustedSec > 0) {
      badges.push(`<span class="pill status-exhausted">${getStatusEffectIcon('exhausted')}<span>EXHAUSTED ${snap.exhaustedSec}s</span></span>`);
    }
    if (snap.mangledSec > 0) {
      badges.push(`<span class="pill status-mangled">${getStatusEffectIcon('mangled')}<span>MANGLED ${snap.mangledSec}s</span></span>`);
    }
    const html = badges.join('');
    if (html !== this.lastStatusHtml) {
      this.lastStatusHtml = html;
      this.statusEffectsEl.innerHTML = html;
    }
  }

  private renderPerksCluster(perks: PerkHudStatus[]): void {
    if (perks.length === 0) {
      this.perksClusterEl.classList.add('hidden');
      this.lastPerksHtml = '';
      return;
    }
    this.perksClusterEl.classList.remove('hidden');
    const slotNames = ['slot-top', 'slot-right', 'slot-bottom', 'slot-left'];
    const dhKey = formatKeyCode(this.activeKeybindings.ability);
    const html = perks
      .slice(0, 4)
      .map((p, idx) => {
        const cls = [
          'hud-perk-diamond',
          slotNames[idx],
          `tier-${p.tier}`,
          p.active ? 'active' : '',
          p.cooldownSec > 0 && !p.active ? 'cooling' : '',
          p.id === 'dead_hard' && p.ready ? 'dh-ready' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const badge =
          p.cooldownSec > 0
            ? `<span class="perk-cd">${p.cooldownSec}</span>`
            : p.id === 'dead_hard' && p.ready
              ? `<span class="perk-key">${dhKey}</span>`
              : '';
        const tierRoman = p.tier === 3 ? 'III' : p.tier === 2 ? 'II' : 'I';
        const ticks = '<i></i>'.repeat(p.tier);
        return `
          <div class="${cls}" title="${p.nameEn} Tier ${tierRoman} (${p.nameTh})">
            <span class="perk-tier-ticks">${ticks}</span>
            <span class="perk-ico">${getPerkIcon(p.id)}</span>
            ${badge}
          </div>
        `;
      })
      .join('');
    if (html !== this.lastPerksHtml) {
      this.lastPerksHtml = html;
      this.perksClusterEl.innerHTML = html;
    }
  }

  private renderBpFeed(events: ScoreFeedEvent[], totalBp: number): void {
    if (events.length === 0 && totalBp === 0) {
      if (this.lastBpHtml !== '') {
        this.lastBpHtml = '';
        this.bpFeedEl.innerHTML = '';
      }
      return;
    }
    const itemsHtml = events
      .map((ev) => {
        const meta = SCORE_CATEGORY_META[ev.category];
        const fade = ev.age > 2.4 ? Math.max(0, 1 - (ev.age - 2.4) / 0.8) : 1;
        return `
          <div class="bp-feed-item" style="opacity:${fade.toFixed(1)}">
            <span class="bp-cat-ico">${getScoreCategoryIcon(ev.category)}</span>
            <span class="bp-amt">+${ev.amount.toLocaleString()}</span>
            <span class="bp-lbl">${ev.labelTh}</span>
            <span class="bp-cat">${meta.nameEn}</span>
          </div>
        `;
      })
      .join('');
    const html = `
      <div class="bp-total-pill"><span class="bp-tri">▲</span><span>${totalBp.toLocaleString()} AP</span></div>
      ${itemsHtml}
    `;
    if (html !== this.lastBpHtml) {
      this.lastBpHtml = html;
      this.bpFeedEl.innerHTML = html;
    }
  }

  private renderTutorialBox(tut: TutorialHudSnapshot | null): void {
    if (!tut) {
      this.tutorialBoxEl.classList.add('hidden');
      this.lastTutHtml = '';
      return;
    }
    this.tutorialBoxEl.classList.remove('hidden');
    const html = `
      <div class="tut-hud-head">
        <span>${DBD_MENU_ICONS.tutorial} ${tut.levelLabelTh}</span>
        <span class="tut-hud-bp">+${tut.bpReward.toLocaleString()} AP</span>
      </div>
      <div class="tut-hud-list">
        ${tut.steps
          .map((s) => {
            const pctText = s.target > 1 ? ` (${Math.floor(s.current)}/${s.target})` : '';
            return `
              <div class="tut-hud-step ${s.done ? 'done' : ''}">
                <span>${s.done ? '■' : '□'}</span>
                <span>${s.labelTh}${pctText}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
    if (html !== this.lastTutHtml) {
      this.lastTutHtml = html;
      this.tutorialBoxEl.innerHTML = html;
    }
  }

  private renderSurvivorCards(cards: SurvivorHudCard[]): void {
    const html = cards
      .map((c) => {
        const meta = HEALTH_LABELS[c.health];
        const hooksHtml = [1, 2, 3]
          .map((n) => `<span class="hook-pip ${c.hookStages >= n ? 'filled' : ''}"></span>`)
          .join('');
        const subBar =
          c.health === 'hooked'
            ? `<div class="surv-timer-bar"><div class="surv-timer-fill hook" style="width:${Math.round(c.hookProgress * 100)}%"></div></div>`
            : c.health === 'dying'
              ? `<div class="surv-timer-bar"><div class="surv-timer-fill bleed" style="width:${Math.round(c.bleedoutProgress * 100)}%"></div></div>`
              : '';
        const chaseClaws = c.inChase
          ? `${DBD_MENU_ICONS.chaseClawLeft}${DBD_MENU_ICONS.chaseClawRight}`
          : '';
        return `
          <div class="surv-card ${meta.cls} ${c.inChase ? 'in-chase' : ''} ${c.isPlayer ? 'is-me' : ''}">
            <div class="surv-portrait-wrap">
              ${chaseClaws}
              <div class="surv-icon">${getHealthStateIcon(c.health)}</div>
            </div>
            <div class="surv-info">
              <div class="surv-name-row">
                <span class="surv-name">${c.name}</span>
                <span class="hook-pips" title="Hook Stages">${hooksHtml}</span>
              </div>
              <div class="surv-state-row">
                <span>${meta.text}</span>
                ${c.activityLabel ? `<span class="surv-act">${c.activityLabel}</span>` : ''}
              </div>
              ${subBar}
            </div>
          </div>
        `;
      })
      .join('');
    if (html !== this.lastCardsHtml) {
      this.lastCardsHtml = html;
      this.survivorRosterEl.innerHTML = html;
    }
  }

  private renderSkillCheck(sc: SkillCheckSnapshot): void {
    this.skillCheckBoxEl.classList.toggle('hidden', !sc.active);
    if (sc.active) {
      const goodArc = describeArc(80, 80, 60, sc.goodStartDeg, sc.goodEndDeg);
      this.skillCheckGoodPathEl.setAttribute('d', goodArc);
      this.skillCheckGoodInnerPathEl.setAttribute('d', goodArc);
      if (sc.greatEndDeg > sc.greatStartDeg) {
        this.skillCheckGreatPathEl.setAttribute('d', describeArc(80, 80, 60, sc.greatStartDeg, sc.greatEndDeg));
      } else {
        this.skillCheckGreatPathEl.setAttribute('d', '');
      }
      this.skillCheckNeedleEl.setAttribute('transform', `rotate(${sc.needleDeg.toFixed(1)} 80 80)`);
    }

    if (sc.feedback !== 'none' && sc.feedbackTimer > 0) {
      this.skillCheckFeedbackEl.classList.remove('hidden');
      this.skillCheckFeedbackEl.className = `hud-sc-feedback ${sc.feedback}`;
      this.skillCheckFeedbackEl.textContent =
        sc.feedback === 'great'
          ? 'GREAT SKILL CHECK // +5%'
          : sc.feedback === 'good'
            ? 'GOOD SKILL CHECK'
            : 'SKILL CHECK FAILED';
    } else {
      this.skillCheckFeedbackEl.classList.add('hidden');
    }
  }

  showMatchSummary(
    summary: TrialSummary,
    onPlayAgain: () => void,
    onBackToLobby: () => void,
    playAgainLabel = 'เข้าสู่หมอกอีกครั้ง',
  ): void {
    const mins = Math.floor(summary.durationSeconds / 60);
    const secs = String(summary.durationSeconds % 60).padStart(2, '0');
    const card = this.root.querySelector('#dbd-summary-card')!;

    const extras: string[] = [];
    if (summary.killerId) extras.push(KILLER_BY_ID[summary.killerId].nameEn.toUpperCase());
    if (summary.hatchEscaped) extras.push('ESCAPED THROUGH THE HATCH');
    if (summary.egcTriggered) extras.push(`DAWN COLLAPSE (SACRIFICED ${summary.egcKills})`);

    const progHtml = summary.progression
      ? `
        <div class="summary-progression-panel">
          <div class="sp-cats-grid">
            ${summary.progression.categories
              .map((c) => {
                const pct = Math.min(100, Math.round((c.points / c.cap) * 100));
                return `
                  <div class="sp-cat-card">
                    <div class="sp-cat-head">
                      <span>${getScoreCategoryIcon(c.key)} ${c.nameEn.toUpperCase()}</span>
                      <strong>+${c.points.toLocaleString()}</strong>
                    </div>
                    <div class="sp-cat-sub">${c.nameTh}</div>
                    <div class="sp-cat-bar"><div style="width:${pct}%"></div></div>
                  </div>
                `;
              })
              .join('')}
          </div>
          <div class="sp-reward-strip">
            <div class="sp-reward-chip bp">
              <span>ASH POINTS EARNED</span>
              <strong>+${summary.progression.totalBpEarned.toLocaleString()} AP${summary.progression.bonusBpPct > 0 ? ` (+${summary.progression.bonusBpPct}%)` : ''}</strong>
            </div>
            <div class="sp-reward-chip shard">
              <span>SOUL SHARDS</span>
              <strong>+${summary.progression.shardsEarned}</strong>
            </div>
            <div class="sp-reward-chip grade">
              <span>GRADE (${summary.progression.pipChange >= 0 ? `+${summary.progression.pipChange}` : summary.progression.pipChange} PIP)</span>
              <strong style="color:${summary.progression.gradeAfter.colorHex}">${summary.progression.gradeAfter.label}</strong>
            </div>
            <div class="sp-reward-chip mmr">
              <span>MMR (${summary.progression.mmrDelta >= 0 ? `+${summary.progression.mmrDelta}` : summary.progression.mmrDelta})</span>
              <strong>${summary.progression.mmrAfter}</strong>
            </div>
          </div>
        </div>
      `
      : '';

    card.innerHTML = `
      <div class="dbd-phase-tag">${summary.tutorialCompleted ? 'TRAINING DRILL COMPLETE' : summary.playerRole === 'survivor' ? 'SURVIVOR TRIAL TALLY' : 'KILLER TRIAL TALLY'}</div>
      <h1 class="summary-title ${summary.isVictory ? 'win' : 'loss'}">${summary.outcomeTitleTh}</h1>
      <div class="dbd-subtitle">${summary.outcomeSubtitleTh}${extras.length ? ` // ${extras.join(' • ')}` : ''}</div>

      ${progHtml}

      <div class="summary-stats-grid">
        <div class="s-stat"><strong>${summary.escapedCount} / 4</strong><span>หลบหนี (ESCAPED)</span></div>
        <div class="s-stat"><strong>${summary.sacrificedCount} / 4</strong><span>ถูกสังเวย (SACRIFICED)</span></div>
        <div class="s-stat"><strong>${summary.gensCompleted} / 5</strong><span>GENERATORS REPAIRED</span></div>
        <div class="s-stat"><strong>${summary.totalHooks}</strong><span>HOOK SACRIFICES</span></div>
        <div class="s-stat"><strong>${summary.palletStuns}</strong><span>PALLET STUNS</span></div>
        <div class="s-stat"><strong>${mins}:${secs}</strong><span>TRIAL DURATION</span></div>
      </div>

      <div class="summary-roster">
        ${summary.survivors
          .map((s) => {
            const m = HEALTH_LABELS[s.health];
            return `
              <div class="summary-row ${m.cls}">
                <span>${getHealthStateIcon(s.health)} ${s.name}</span>
                <span>Hook Stage ${s.hookStages}/3 • <strong>${m.text}</strong></span>
              </div>
            `;
          })
          .join('')}
      </div>

      <div class="summary-btn-row">
        <button id="btn-summary-bloodweb" class="dbd-role-btn compact-btn bloodweb-summary-btn">${DBD_MENU_ICONS.bloodweb}<span>เปิด Ashweb</span></button>
        <button id="btn-summary-again" class="dbd-role-btn survivor compact-btn">${DBD_MENU_ICONS.play}<span>${playAgainLabel}</span></button>
        <button id="btn-summary-lobby" class="dbd-role-btn killer compact-btn">${DBD_MENU_ICONS.tally5}<span>กลับกองไฟ</span></button>
      </div>
    `;

    card.querySelector('#btn-summary-bloodweb')?.addEventListener('click', () => {
      // Open Bloodweb directly on top of Summary so online players keep their room for Rematch!
      this.onOpenBloodwebFn(summary.playerRole);
    });
    card.querySelector('#btn-summary-again')?.addEventListener('click', onPlayAgain);
    card.querySelector('#btn-summary-lobby')?.addEventListener('click', onBackToLobby);
    this.setMode('summary', false);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onWindowKeyDown);
    this.backdropAnimator.dispose();
    this.root.remove();
  }
}
