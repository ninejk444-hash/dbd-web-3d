export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';
export type ShadowQuality = 'off' | 'low' | 'medium' | 'high';
export type ParticleDensity = 'low' | 'medium' | 'high';
export type RenderScaleOption = 0.6 | 0.75 | 0.85 | 1.0;
export type TouchControlsMode = 'auto' | 'on' | 'off';
export type CrouchMode = 'toggle' | 'hold';
export type MaxFpsLimit = 30 | 60 | 120;

export type KeyAction =
  | 'moveForward'
  | 'moveBackward'
  | 'moveLeft'
  | 'moveRight'
  | 'sprint'
  | 'crouch'
  | 'interact'
  | 'secondary'
  | 'useItem'
  | 'ability'
  | 'auraToggle'
  | 'helpToggle'
  | 'studioToggle'
  | 'roleSwitch';

export type KeyBindings = Record<KeyAction, string>;

export interface GameSettings {
  version: 2;
  // Mouse, Touch & Camera
  mouseSensitivity: number; // 0.25..2.5 multiplier (1.0 = 0.0022 rad/px)
  touchSensitivity: number; // 0.4..2.5 multiplier for mobile camera swipe
  touchControlsMode: TouchControlsMode;
  touchButtonScale: number; // 0.8..1.25 scale for mobile touch controls
  touchHudOpacity: number; // 0.45..1.0 opacity for mobile touch controls
  hapticFeedback: boolean;
  invertY: boolean;
  fov: number; // 60..95 degrees
  crouchMode: CrouchMode;
  showFps: boolean;

  // Categorized Audio Mixer (0..1)
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
  ambienceVolume: number;
  muted: boolean;
  visualHeartbeat: boolean;

  // Graphics & Shadows (tuned for smooth low-spec PC performance by default!)
  graphicsPreset: GraphicsPreset;
  renderScale: RenderScaleOption;
  shadowQuality: ShadowQuality;
  postProcessing: boolean;
  particleDensity: ParticleDensity;
  maxFps: MaxFpsLimit;

  // Customizable Keybindings
  keybindings: KeyBindings;
}

export const KEY_ACTION_META: ReadonlyArray<{
  action: KeyAction;
  labelTh: string;
  labelEn: string;
  descTh: string;
}> = [
  { action: 'moveForward', labelTh: 'เดินหน้า', labelEn: 'Move Forward', descTh: 'เคลื่อนที่ไปข้างหน้า' },
  { action: 'moveBackward', labelTh: 'ถอยหลัง', labelEn: 'Move Backward', descTh: 'เคลื่อนที่ถอยหลัง' },
  { action: 'moveLeft', labelTh: 'เดินซ้าย', labelEn: 'Strafe Left', descTh: 'เคลื่อนที่ไปทางซ้าย' },
  { action: 'moveRight', labelTh: 'เดินขวา', labelEn: 'Strafe Right', descTh: 'เคลื่อนที่ไปทางขวา' },
  { action: 'sprint', labelTh: 'วิ่งเร็ว (Sprint)', labelEn: 'Sprint', descTh: 'วิ่งหนี (ทิ้งรอย Scratch Marks)' },
  { action: 'crouch', labelTh: 'ย่อตัว (Crouch)', labelEn: 'Crouch', descTh: 'ย่องเงียบลดเสียงฝีเท้า (Survivor)' },
  { action: 'interact', labelTh: 'โต้ตอบหลัก (Interact)', labelEn: 'Primary Action', descTh: 'ซ่อมไฟ / รักษา / ช่วยเพื่อน / อุ้ม / แขวน / เตะไฟ' },
  { action: 'secondary', labelTh: 'กระโดด / Pallet / Skill Check', labelEn: 'Secondary / Vault', descTh: 'กด Skill Check, ทิ้ง Pallet, ข้ามหน้าต่าง, เข้าตู้ Locker' },
  { action: 'useItem', labelTh: 'ใช้ไอเทม / พลัง Killer', labelEn: 'Item / Killer Power', descTh: 'กดร่วมกับคลิกขวา (Med-Kit, ไฟฉาย, กับดัก, ระฆัง, ขวาน, เลื่อย)' },
  { action: 'ability', labelTh: 'ใช้สกิล Perk (Last Stand)', labelEn: 'Active Ability', descTh: 'กดใช้ Last Stand รับการฟันขณะบาดเจ็บและกำลังวิ่ง' },
  { action: 'auraToggle', labelTh: 'เปิด/ปิด Aura Debug', labelEn: 'Toggle Aura Debug', descTh: 'ตรวจดูตำแหน่งวัตถุทั้งฉากผ่านกำแพง' },
  { action: 'helpToggle', labelTh: 'ซ่อน/แสดง คู่มือปุ่ม', labelEn: 'Toggle Controls HUD', descTh: 'ย่อหรือขยายกล่องคำอธิบายปุ่มมุมขวาบน' },
  { action: 'studioToggle', labelTh: 'เปิด Model & Anim Studio', labelEn: 'Model Studio', descTh: 'เข้าสู่ห้องพรีวิวและนำเข้าโมเดล 3D .GLB/.FBX' },
  { action: 'roleSwitch', labelTh: 'สลับฝั่ง / สลับกล้องเพื่อน', labelEn: 'Switch Role / Spectate', descTh: 'สลับฝั่งใน Sandbox หรือสลับกล้องเพื่อนหลังหนี/ถูกสังเวย' },
];

export const DEFAULT_KEYBINDINGS: KeyBindings = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ShiftLeft',
  crouch: 'ControlLeft',
  interact: 'KeyE',
  secondary: 'Space',
  useItem: 'KeyF',
  ability: 'KeyQ',
  auraToggle: 'KeyV',
  helpToggle: 'KeyH',
  studioToggle: 'KeyM',
  roleSwitch: 'Tab',
};

export const DEFAULT_SETTINGS: GameSettings = {
  version: 2,
  mouseSensitivity: 1.0,
  touchSensitivity: 1.15,
  touchControlsMode: 'auto',
  touchButtonScale: 1.0,
  touchHudOpacity: 0.92,
  hapticFeedback: true,
  invertY: false,
  fov: 70,
  crouchMode: 'toggle',
  showFps: true,
  masterVolume: 0.8,
  sfxVolume: 0.9,
  musicVolume: 0.85,
  ambienceVolume: 0.8,
  muted: false,
  visualHeartbeat: true,
  graphicsPreset: 'low',
  renderScale: 0.75,
  shadowQuality: 'off',
  postProcessing: false,
  particleDensity: 'low',
  maxFps: 120,
  keybindings: { ...DEFAULT_KEYBINDINGS },
};

const STORAGE_KEY = 'dbd_web3d_settings_v1';

export function formatKeyCode(code: string): string {
  if (!code) return '—';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  switch (code) {
    case 'Space':
      return 'Space';
    case 'ShiftLeft':
      return 'L-Shift';
    case 'ShiftRight':
      return 'R-Shift';
    case 'ControlLeft':
      return 'L-Ctrl';
    case 'ControlRight':
      return 'R-Ctrl';
    case 'AltLeft':
      return 'L-Alt';
    case 'AltRight':
      return 'R-Alt';
    case 'Tab':
      return 'Tab';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'Backquote':
      return '`';
    case 'CapsLock':
      return 'Caps';
    default:
      return code;
  }
}

export class SettingsManager {
  private settings: GameSettings;
  private listeners = new Set<(settings: GameSettings) => void>();

  constructor() {
    this.settings = this.load();
  }

  get(): GameSettings {
    return {
      ...this.settings,
      keybindings: { ...this.settings.keybindings },
    };
  }

  subscribe(fn: (settings: GameSettings) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  update(patch: Partial<Omit<GameSettings, 'version' | 'keybindings'>>): void {
    this.settings = {
      ...this.settings,
      ...patch,
      mouseSensitivity: this.clamp(
        patch.mouseSensitivity ?? this.settings.mouseSensitivity,
        0.25,
        2.5,
      ),
      touchSensitivity: this.clamp(
        patch.touchSensitivity ?? this.settings.touchSensitivity,
        0.4,
        2.5,
      ),
      touchButtonScale: this.clamp(
        patch.touchButtonScale ?? this.settings.touchButtonScale,
        0.8,
        1.25,
      ),
      touchHudOpacity: this.clamp(
        patch.touchHudOpacity ?? this.settings.touchHudOpacity,
        0.45,
        1.0,
      ),
      fov: Math.round(this.clamp(patch.fov ?? this.settings.fov, 60, 95)),
      masterVolume: this.clamp(patch.masterVolume ?? this.settings.masterVolume, 0, 1),
      sfxVolume: this.clamp(patch.sfxVolume ?? this.settings.sfxVolume, 0, 1),
      musicVolume: this.clamp(patch.musicVolume ?? this.settings.musicVolume, 0, 1),
      ambienceVolume: this.clamp(patch.ambienceVolume ?? this.settings.ambienceVolume, 0, 1),
    };
    this.emit();
  }

  applyGraphicsPreset(preset: GraphicsPreset): void {
    if (preset === 'low') {
      this.update({
        graphicsPreset: 'low',
        renderScale: 0.75,
        shadowQuality: 'off',
        postProcessing: false,
        particleDensity: 'low',
      });
    } else if (preset === 'medium') {
      this.update({
        graphicsPreset: 'medium',
        renderScale: 0.85,
        shadowQuality: 'low',
        postProcessing: false,
        particleDensity: 'medium',
      });
    } else if (preset === 'high') {
      this.update({
        graphicsPreset: 'high',
        renderScale: 1.0,
        shadowQuality: 'medium',
        postProcessing: true,
        particleDensity: 'high',
      });
    } else {
      this.update({
        graphicsPreset: 'ultra',
        renderScale: 1.0,
        shadowQuality: 'high',
        postProcessing: true,
        particleDensity: 'high',
      });
    }
  }

  setKeybinding(action: KeyAction, code: string): { swappedWith?: KeyAction } {
    const previousCode = this.settings.keybindings[action];
    let swappedWith: KeyAction | undefined;

    for (const key of Object.keys(this.settings.keybindings) as KeyAction[]) {
      if (key !== action && this.settings.keybindings[key] === code) {
        this.settings.keybindings[key] = previousCode;
        swappedWith = key;
        break;
      }
    }

    this.settings.keybindings[action] = code;
    this.emit();
    return { swappedWith };
  }

  resetKeybindings(): void {
    this.settings.keybindings = { ...DEFAULT_KEYBINDINGS };
    this.emit();
  }

  resetAll(): void {
    this.settings = {
      ...DEFAULT_SETTINGS,
      keybindings: { ...DEFAULT_KEYBINDINGS },
    };
    this.emit();
  }

  private clamp(val: number, min: number, max: number): number {
    if (!Number.isFinite(val)) return min;
    return Math.max(min, Math.min(max, val));
  }

  private emit(): void {
    this.save();
    const snap = this.get();
    for (const fn of this.listeners) {
      fn(snap);
    }
  }

  private load(): GameSettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return { ...DEFAULT_SETTINGS, keybindings: { ...DEFAULT_KEYBINDINGS } };
      }
      const parsed = JSON.parse(raw) as Partial<GameSettings> & { version?: number };
      // Migrate legacy v1 high-default settings cleanly to low-spec-friendly v2 graphics defaults
      // while preserving user's controls, audio mixer, FPS cap, and custom keybindings!
      const isV2 = parsed.version === 2;
      const validRenderScale: RenderScaleOption =
        parsed.renderScale === 0.6 ||
        parsed.renderScale === 0.75 ||
        parsed.renderScale === 0.85 ||
        parsed.renderScale === 1.0
          ? parsed.renderScale
          : DEFAULT_SETTINGS.renderScale;

      return {
        version: 2,
        mouseSensitivity: this.clamp(Number(parsed.mouseSensitivity ?? DEFAULT_SETTINGS.mouseSensitivity), 0.25, 2.5),
        touchSensitivity: this.clamp(Number(parsed.touchSensitivity ?? DEFAULT_SETTINGS.touchSensitivity), 0.4, 2.5),
        touchControlsMode:
          parsed.touchControlsMode === 'on' || parsed.touchControlsMode === 'off' || parsed.touchControlsMode === 'auto'
            ? parsed.touchControlsMode
            : DEFAULT_SETTINGS.touchControlsMode,
        touchButtonScale: this.clamp(Number(parsed.touchButtonScale ?? DEFAULT_SETTINGS.touchButtonScale), 0.8, 1.25),
        touchHudOpacity: this.clamp(Number(parsed.touchHudOpacity ?? DEFAULT_SETTINGS.touchHudOpacity), 0.45, 1.0),
        hapticFeedback: parsed.hapticFeedback !== undefined ? Boolean(parsed.hapticFeedback) : true,
        invertY: Boolean(parsed.invertY ?? DEFAULT_SETTINGS.invertY),
        fov: Math.round(this.clamp(Number(parsed.fov ?? DEFAULT_SETTINGS.fov), 60, 95)),
        crouchMode: parsed.crouchMode === 'hold' ? 'hold' : 'toggle',
        showFps: parsed.showFps !== undefined ? Boolean(parsed.showFps) : true,
        masterVolume: this.clamp(Number(parsed.masterVolume ?? DEFAULT_SETTINGS.masterVolume), 0, 1),
        sfxVolume: this.clamp(Number(parsed.sfxVolume ?? DEFAULT_SETTINGS.sfxVolume), 0, 1),
        musicVolume: this.clamp(Number(parsed.musicVolume ?? DEFAULT_SETTINGS.musicVolume), 0, 1),
        ambienceVolume: this.clamp(Number(parsed.ambienceVolume ?? DEFAULT_SETTINGS.ambienceVolume), 0, 1),
        muted: Boolean(parsed.muted ?? false),
        visualHeartbeat: parsed.visualHeartbeat !== undefined ? Boolean(parsed.visualHeartbeat) : true,
        graphicsPreset:
          isV2 &&
          (parsed.graphicsPreset === 'low' ||
            parsed.graphicsPreset === 'medium' ||
            parsed.graphicsPreset === 'high' ||
            parsed.graphicsPreset === 'ultra')
            ? parsed.graphicsPreset
            : DEFAULT_SETTINGS.graphicsPreset,
        renderScale: isV2 ? validRenderScale : DEFAULT_SETTINGS.renderScale,
        shadowQuality:
          isV2 &&
          (parsed.shadowQuality === 'off' ||
            parsed.shadowQuality === 'low' ||
            parsed.shadowQuality === 'medium' ||
            parsed.shadowQuality === 'high')
            ? parsed.shadowQuality
            : DEFAULT_SETTINGS.shadowQuality,
        postProcessing:
          isV2 && parsed.postProcessing !== undefined
            ? Boolean(parsed.postProcessing)
            : DEFAULT_SETTINGS.postProcessing,
        particleDensity:
          isV2 &&
          (parsed.particleDensity === 'low' ||
            parsed.particleDensity === 'medium' ||
            parsed.particleDensity === 'high')
            ? parsed.particleDensity
            : DEFAULT_SETTINGS.particleDensity,
        maxFps:
          parsed.maxFps === 30 || parsed.maxFps === 60 || parsed.maxFps === 120
            ? parsed.maxFps
            : DEFAULT_SETTINGS.maxFps,
        keybindings: (() => {
          const merged = { ...DEFAULT_KEYBINDINGS };
          if (parsed.keybindings && typeof parsed.keybindings === 'object') {
            for (const key of Object.keys(DEFAULT_KEYBINDINGS) as Array<keyof KeyBindings>) {
              const val = (parsed.keybindings as Record<string, unknown>)[key];
              if (typeof val === 'string' && val.length > 0 && val.length <= 24) {
                merged[key] = val;
              }
            }
          }
          return merged;
        })(),
      };
    } catch {
      return { ...DEFAULT_SETTINGS, keybindings: { ...DEFAULT_KEYBINDINGS } };
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Ignore storage quota issues
    }
  }
}
