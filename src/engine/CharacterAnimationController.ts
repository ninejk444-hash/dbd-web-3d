import * as THREE from 'three';

export type DBDAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'crouch_idle'
  | 'crouch_walk'
  | 'injured_idle'
  | 'injured_walk'
  | 'injured_run'
  | 'crawl'
  | 'repair'
  | 'heal'
  | 'self_heal'
  | 'gate_switch'
  | 'search_chest'
  | 'pallet_drop'
  | 'vault'
  | 'attack'
  | 'kick'
  | 'pickup'
  | 'hook_place'
  | 'power_charge'
  | 'power_sprint'
  | 'carry'
  | 'carried'
  | 'stun'
  | 'hooked';

export const ALL_DBD_ANIM_STATES: ReadonlyArray<{ state: DBDAnimState; labelTh: string; labelEn: string }> = [
  { state: 'idle', labelTh: 'ยืนนิ่ง', labelEn: 'Idle' },
  { state: 'walk', labelTh: 'เดินปกติ', labelEn: 'Walk' },
  { state: 'run', labelTh: 'วิ่งสปรินต์', labelEn: 'Run' },
  { state: 'crouch_idle', labelTh: 'ย่อตัวนิ่ง', labelEn: 'Crouch Idle' },
  { state: 'crouch_walk', labelTh: 'ย่อตัวย่อง', labelEn: 'Crouch Walk' },
  { state: 'injured_idle', labelTh: 'บาดเจ็บ (ยืน)', labelEn: 'Injured Idle' },
  { state: 'injured_walk', labelTh: 'เดินกะเผลก', labelEn: 'Injured Walk' },
  { state: 'injured_run', labelTh: 'วิ่งกะเผลก', labelEn: 'Injured Run' },
  { state: 'crawl', labelTh: 'ล้มคลาน (Dying)', labelEn: 'Crawl' },
  { state: 'repair', labelTh: 'ซ่อม Generator', labelEn: 'Repair' },
  { state: 'heal', labelTh: 'รักษาเพื่อน', labelEn: 'Heal Ally' },
  { state: 'self_heal', labelTh: 'พันแผลตัวเอง', labelEn: 'Self-Heal' },
  { state: 'gate_switch', labelTh: 'สับสวิตช์ประตู', labelEn: 'Exit Gate' },
  { state: 'search_chest', labelTh: 'ค้นกล่องไอเทม', labelEn: 'Search Chest' },
  { state: 'pallet_drop', labelTh: 'ทิ้ง Pallet ขวาง', labelEn: 'Drop Pallet' },
  { state: 'vault', labelTh: 'กระโดดข้ามหน้าต่าง', labelEn: 'Vault' },
  { state: 'attack', labelTh: 'ฟันโจมตี (Killer)', labelEn: 'Attack' },
  { state: 'kick', labelTh: 'เตะพังไฟ / Pallet', labelEn: 'Kick / Break' },
  { state: 'pickup', labelTh: 'ก้มอุ้ม Survivor', labelEn: 'Pick Up' },
  { state: 'hook_place', labelTh: 'แขวนเหยื่อบน Hook', labelEn: 'Hook Place' },
  { state: 'power_charge', labelTh: 'ชาร์จพลังฆาตกร', labelEn: 'Killer Power' },
  { state: 'power_sprint', labelTh: 'พุ่งพลังสังหาร', labelEn: 'Power Sprint' },
  { state: 'carry', labelTh: 'อุ้ม Survivor เดิน', labelEn: 'Carry' },
  { state: 'carried', labelTh: 'ถูกอุ้มพาดบ่า', labelEn: 'Carried' },
  { state: 'stun', labelTh: 'มึนงง (Pallet Stun)', labelEn: 'Stun' },
  { state: 'hooked', labelTh: 'ถูกแขวนบน Hook', labelEn: 'Hooked' },
];

const FALLBACK_CHAIN: Record<DBDAnimState, DBDAnimState[]> = {
  idle: [],
  walk: ['run', 'idle'],
  run: ['walk', 'idle'],
  crouch_idle: ['crouch_walk', 'idle'],
  crouch_walk: ['crouch_idle', 'walk', 'idle'],
  injured_idle: ['idle'],
  injured_walk: ['walk', 'injured_idle', 'idle'],
  injured_run: ['run', 'injured_walk', 'walk', 'idle'],
  crawl: ['crouch_walk', 'idle'],
  repair: ['heal', 'crouch_idle', 'idle'],
  heal: ['repair', 'crouch_idle', 'idle'],
  self_heal: ['heal', 'crouch_idle', 'idle'],
  gate_switch: ['repair', 'idle'],
  search_chest: ['repair', 'crouch_idle', 'idle'],
  pallet_drop: ['vault', 'attack', 'run', 'idle'],
  vault: ['run', 'walk', 'idle'],
  attack: ['idle'],
  kick: ['attack', 'idle'],
  pickup: ['crouch_idle', 'idle'],
  hook_place: ['attack', 'carry', 'idle'],
  power_charge: ['attack', 'walk', 'idle'],
  power_sprint: ['run', 'walk', 'idle'],
  carry: ['walk', 'idle'],
  carried: ['hooked', 'idle'],
  stun: ['idle'],
  hooked: ['idle'],
};

const ONE_SHOT_STATES = new Set<DBDAnimState>(['vault', 'attack', 'kick', 'pickup', 'hook_place', 'pallet_drop', 'stun']);

const STATE_NAME_PATTERNS: Array<{ state: DBDAnimState; patterns: RegExp[] }> = [
  { state: 'crouch_walk', patterns: [/crouch.*walk/i, /sneak.*walk/i, /crouched.*walk/i, /stealth.*walk/i] },
  { state: 'crouch_idle', patterns: [/crouch.*idle/i, /crouching/i, /crouch$/i, /sneak/i] },
  { state: 'injured_run', patterns: [/injured.*run/i, /hurt.*run/i, /limp.*run/i] },
  { state: 'injured_walk', patterns: [/injured.*walk/i, /injured/i, /limp/i, /hurt.*walk/i] },
  { state: 'injured_idle', patterns: [/injured.*idle/i, /hurt.*idle/i] },
  { state: 'crawl', patterns: [/crawl/i, /dying/i, /prone/i] },
  { state: 'self_heal', patterns: [/self.*heal/i, /bandage/i] },
  { state: 'gate_switch', patterns: [/lever/i, /switch/i, /gate/i, /pull/i] },
  { state: 'search_chest', patterns: [/chest/i, /rummage/i, /loot/i] },
  { state: 'pallet_drop', patterns: [/pallet/i, /shove/i, /push/i] },
  { state: 'repair', patterns: [/repair/i, /fix/i, /work.*device/i, /typing/i, /button/i, /gen/i] },
  { state: 'heal', patterns: [/heal/i, /revive/i, /kneel/i] },
  { state: 'vault', patterns: [/vault/i, /jump.*over/i, /hurdle/i, /jump/i] },
  { state: 'kick', patterns: [/kick/i, /stomp/i, /smash/i, /break/i] },
  { state: 'pickup', patterns: [/pick.*up/i, /lift/i] },
  { state: 'hook_place', patterns: [/hook.*place/i, /hoist/i] },
  { state: 'power_sprint', patterns: [/chainsaw/i, /charge.*run/i, /dash/i] },
  { state: 'power_charge', patterns: [/power/i, /throw/i, /bell/i, /windup/i] },
  { state: 'attack', patterns: [/attack/i, /slash/i, /swipe/i, /swing/i, /melee/i, /hit/i] },
  { state: 'carry', patterns: [/carry/i, /hold.*body/i] },
  { state: 'carried', patterns: [/carried/i, /wiggle/i, /shoulder.*struggle/i] },
  { state: 'stun', patterns: [/stun/i, /react/i, /recoil/i, /blind/i] },
  { state: 'hooked', patterns: [/hook/i, /hang/i, /struggle/i] },
  { state: 'run', patterns: [/\brun\b/i, /sprint/i, /jog/i, /chase/i, /fast.*run/i] },
  { state: 'walk', patterns: [/\bwalk\b/i, /walking/i, /patrol/i, /stride/i] },
  { state: 'idle', patterns: [/\bidle\b/i, /breathing/i, /standing/i, /wait/i] },
];

export interface AnimationReport {
  boneCount: number;
  meshCount: number;
  rawClipNames: string[];
  mappedStates: DBDAnimState[];
  activeState: DBDAnimState;
  activeClipName: string | null;
}

/**
 * Strips Mixamo horizontal root-motion drift (XZ translation on Hips/Root)
 * while preserving vertical Y bounce/crouch depth so animations loop smoothly in-place.
 */
export function stripMixamoRootMotion(clip: THREE.AnimationClip): THREE.AnimationClip {
  const cloned = clip.clone();
  for (const track of cloned.tracks) {
    if (!track.name.endsWith('.position')) continue;
    const boneLower = track.name.toLowerCase();
    const isRootBone =
      boneLower.includes('hips') ||
      boneLower.includes('root') ||
      boneLower.includes('pelvis') ||
      boneLower.includes('armature');
    if (!isRootBone) continue;

    const values = track.values;
    if (values.length < 3) continue;
    const baseX = values[0];
    const baseZ = values[2];
    for (let i = 0; i < values.length; i += 3) {
      values[i] = baseX;
      values[i + 2] = baseZ;
    }
  }
  return cloned;
}

export function retargetClipToRoot(
  clip: THREE.AnimationClip,
  targetRoot: THREE.Object3D,
): THREE.AnimationClip {
  const boneLookup = new Map<string, string>();
  const normalizeBoneKey = (name: string): string =>
    name
      .replace(/^mixamorig\d*[:_]?/i, '')
      .replace(/^Armature\|/i, '')
      .replace(/[^a-z0-9]/gi, '')
      .toLowerCase();

  targetRoot.traverse((obj) => {
    if (obj.name) {
      boneLookup.set(obj.name, obj.name);
      boneLookup.set(normalizeBoneKey(obj.name), obj.name);
    }
  });

  const clean = stripMixamoRootMotion(clip);
  for (const track of clean.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx <= 0) continue;
    const nodeName = track.name.slice(0, dotIdx);
    const property = track.name.slice(dotIdx);

    if (boneLookup.has(nodeName)) continue;

    const leaf = nodeName.includes('/') ? nodeName.split('/').pop()! : nodeName;
    const key = normalizeBoneKey(leaf);
    const matched = boneLookup.get(key);
    if (matched) {
      track.name = `${matched}${property}`;
    }
  }
  return clean;
}

export function inferDBDStateFromName(clipName: string): DBDAnimState | null {
  for (const entry of STATE_NAME_PATTERNS) {
    for (const regex of entry.patterns) {
      if (regex.test(clipName)) return entry.state;
    }
  }
  return null;
}

export class CharacterAnimationController {
  public readonly mixer: THREE.AnimationMixer;
  private root: THREE.Object3D;
  private actions = new Map<DBDAnimState, THREE.AnimationAction>();
  private clipNames = new Map<DBDAnimState, string>();
  private rawClipNames: string[] = [];
  private activeState: DBDAnimState = 'idle';
  private activeAction: THREE.AnimationAction | null = null;
  private activeClipName: string | null = null;
  private boneCount = 0;
  private meshCount = 0;

  constructor(root: THREE.Object3D, initialClips: THREE.AnimationClip[] = []) {
    this.root = root;
    this.mixer = new THREE.AnimationMixer(root);

    root.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) this.boneCount++;
      if ((obj as THREE.Mesh).isMesh) this.meshCount++;
    });

    if (initialClips.length > 0) {
      this.registerClips(initialClips);
    }
  }

  registerClips(clips: THREE.AnimationClip[], explicitState?: DBDAnimState): void {
    for (const rawClip of clips) {
      if (!rawClip || rawClip.tracks.length === 0) continue;
      const clip = retargetClipToRoot(rawClip, this.root);
      const name = rawClip.name || explicitState || 'clip';
      if (!this.rawClipNames.includes(name)) {
        this.rawClipNames.push(name);
      }

      const targetState = explicitState ?? inferDBDStateFromName(name);
      if (targetState) {
        this.bindClipToState(targetState, clip, name);
      } else if (this.actions.size === 0) {
        this.bindClipToState('idle', clip, name);
      }
    }

    if (!this.activeAction && this.actions.size > 0) {
      this.playState('idle', 0);
    }
  }

  private bindClipToState(state: DBDAnimState, clip: THREE.AnimationClip, label: string): void {
    const existing = this.actions.get(state);
    if (existing) {
      existing.stop();
    }
    const action = this.mixer.clipAction(clip);
    if (ONE_SHOT_STATES.has(state)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
    } else {
      action.setLoop(THREE.LoopRepeat, Infinity);
    }
    this.actions.set(state, action);
    this.clipNames.set(state, label);
  }

  private resolveAvailableState(desired: DBDAnimState): DBDAnimState | null {
    if (this.actions.has(desired)) return desired;
    for (const fallback of FALLBACK_CHAIN[desired]) {
      if (this.actions.has(fallback)) return fallback;
    }
    const first = this.actions.keys().next();
    return first.done ? null : first.value;
  }

  playState(desired: DBDAnimState, fadeDuration = 0.2, timeScale = 1.0): void {
    const resolved = this.resolveAvailableState(desired);
    if (!resolved) {
      this.activeState = desired;
      return;
    }

    const nextAction = this.actions.get(resolved)!;
    nextAction.timeScale = timeScale;

    if (this.activeAction === nextAction && !ONE_SHOT_STATES.has(resolved)) {
      this.activeState = desired;
      return;
    }

    nextAction.reset();
    nextAction.setEffectiveWeight(1);
    nextAction.play();

    if (this.activeAction && this.activeAction !== nextAction && fadeDuration > 0) {
      this.activeAction.crossFadeTo(nextAction, fadeDuration, false);
    } else if (this.activeAction && this.activeAction !== nextAction) {
      this.activeAction.stop();
    }

    this.activeAction = nextAction;
    this.activeState = desired;
    this.activeClipName = this.clipNames.get(resolved) ?? null;
  }

  setTimeScale(scale: number): void {
    if (this.activeAction) {
      this.activeAction.timeScale = scale;
    }
  }

  update(dt: number): void {
    this.mixer.update(dt);
  }

  getReport(): AnimationReport {
    return {
      boneCount: this.boneCount,
      meshCount: this.meshCount,
      rawClipNames: [...this.rawClipNames],
      mappedStates: Array.from(this.actions.keys()),
      activeState: this.activeState,
      activeClipName: this.activeClipName,
    };
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
    this.actions.clear();
  }
}
