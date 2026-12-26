import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { GAME_CONFIG, type GameRole } from '../core/GameConfig';
import {
  CharacterAnimationController,
  type DBDAnimState,
  inferDBDStateFromName,
} from './CharacterAnimationController';

export interface LoadedCharacterAsset {
  role: GameRole;
  sourceLabel: string;
  wrapper: THREE.Group;
  modelRoot: THREE.Object3D;
  animController: CharacterAnimationController;
  facingOffsetY: number;
  rawClips: THREE.AnimationClip[];
}

export interface ModelsManifestRole {
  model?: string;
  facingOffsetDeg?: number;
  heightMeters?: number;
  animations?: Partial<Record<DBDAnimState, string>>;
}

export interface ModelsManifest {
  survivor?: ModelsManifestRole;
  killer?: ModelsManifestRole;
}

export interface ModelScanResult {
  survivorModelPath: string | null;
  killerModelPath: string | null;
  survivorAnimPaths: Array<{ path: string; state?: DBDAnimState }>;
  killerAnimPaths: Array<{ path: string; state?: DBDAnimState }>;
  survivorFacingOffsetDeg?: number;
  survivorHeightMeters?: number;
  killerFacingOffsetDeg?: number;
  killerHeightMeters?: number;
  allFiles: string[];
  scannerActive: boolean;
}

/**
 * Loads photorealistic GLB / GLTF / FBX humanoid models + Mixamo skeletal animations
 * from `public/models/` (auto-discovered via Vite scanner or models.json) or live Drag & Drop.
 */
export class CharacterAssetManager {
  private gltfLoader = new GLTFLoader();
  private fbxLoader = new FBXLoader();

  async scanPublicModels(): Promise<ModelScanResult> {
    let files: string[] = [];
    let scannerActive = false;

    // 1. Try Vite dev scanner API (zero 404 errors when folder is empty!)
    try {
      const resp = await fetch('/api/models-scan', { cache: 'no-store' });
      if (resp.ok) {
        const contentType = resp.headers.get('content-type') ?? '';
        if (contentType.includes('application/json')) {
          const data = (await resp.json()) as { files?: string[] };
          if (Array.isArray(data.files)) {
            files = data.files;
            scannerActive = true;
          }
        }
      }
    } catch {
      // Static production build fallback below
    }

    // 2. Inspect optional models.json manifest for explicit overrides
    let manifest: ModelsManifest | null = null;
    try {
      const mResp = await fetch('/models/models.json', { cache: 'no-store' });
      const contentType = mResp.headers.get('content-type') ?? '';
      if (mResp.ok && contentType.includes('application/json')) {
        manifest = (await mResp.json()) as ModelsManifest;
      }
    } catch {
      // Ignore if manifest missing
    }

    const result: ModelScanResult = {
      survivorModelPath: null,
      killerModelPath: null,
      survivorAnimPaths: [],
      killerAnimPaths: [],
      survivorFacingOffsetDeg: manifest?.survivor?.facingOffsetDeg,
      survivorHeightMeters: manifest?.survivor?.heightMeters,
      killerFacingOffsetDeg: manifest?.killer?.facingOffsetDeg,
      killerHeightMeters: manifest?.killer?.heightMeters,
      allFiles: files,
      scannerActive,
    };

    const fileExists = (rel: string): boolean => {
      if (!rel.trim()) return false;
      if (scannerActive) {
        return files.some((f) => f.toLowerCase() === rel.toLowerCase());
      }
      return true;
    };

    // Priority 1: Explicit non-empty manifest paths (only if present when scanner is active)
    if (manifest?.survivor?.model && fileExists(manifest.survivor.model)) {
      result.survivorModelPath = `/models/${manifest.survivor.model}`;
    }
    if (manifest?.killer?.model && fileExists(manifest.killer.model)) {
      result.killerModelPath = `/models/${manifest.killer.model}`;
    }

    // Priority 2: Auto-detect any .glb/.gltf/.fbx files dropped into public/models/
    for (const rel of files) {
      const lower = rel.toLowerCase();
      const isAnimSubfolder = lower.startsWith('animations/') || lower.includes('/anim');

      if (isAnimSubfolder) {
        const fileName = lower.split('/').pop() ?? lower;
        const baseName = fileName.replace(/\.(glb|gltf|fbx)$/i, '');
        const inferred = inferDBDStateFromName(baseName) ?? undefined;
        if (/(killer|trapper|wraith|huntress|hillbilly)/i.test(lower)) {
          result.killerAnimPaths.push({ path: `/models/${rel}`, state: inferred });
        } else {
          result.survivorAnimPaths.push({ path: `/models/${rel}`, state: inferred });
        }
      } else {
        if (!result.survivorModelPath && /survivor/i.test(lower)) {
          result.survivorModelPath = `/models/${rel}`;
        } else if (!result.killerModelPath && /(killer|trapper|wraith|huntress|hillbilly)/i.test(lower)) {
          result.killerModelPath = `/models/${rel}`;
        }
      }
    }

    // Add explicit manifest animation clips if present
    if (manifest?.survivor?.animations) {
      for (const [st, rel] of Object.entries(manifest.survivor.animations)) {
        if (rel && fileExists(rel)) {
          const full = `/models/${rel}`;
          if (!result.survivorAnimPaths.some((a) => a.path === full)) {
            result.survivorAnimPaths.push({ path: full, state: st as DBDAnimState });
          }
        }
      }
    }
    if (manifest?.killer?.animations) {
      for (const [st, rel] of Object.entries(manifest.killer.animations)) {
        if (rel && fileExists(rel)) {
          const full = `/models/${rel}`;
          if (!result.killerAnimPaths.some((a) => a.path === full)) {
            result.killerAnimPaths.push({ path: full, state: st as DBDAnimState });
          }
        }
      }
    }

    return result;
  }

  async loadCharacterFromUrl(
    role: GameRole,
    url: string,
    extraAnimPaths: Array<{ path: string; state?: DBDAnimState }> = [],
    sourceLabel?: string,
    opts?: { facingOffsetDeg?: number; heightMeters?: number },
  ): Promise<LoadedCharacterAsset> {
    // Guard against Vite/static SPA HTML fallback when a listed file does not exist
    const head = await fetch(url, { method: 'HEAD', cache: 'no-store' });
    const ct = head.headers.get('content-type') ?? '';
    if (!head.ok || ct.includes('text/html')) {
      throw new Error(`ไม่พบไฟล์โมเดลที่ ${url}`);
    }

    const ext = this.extractExtension(sourceLabel ?? url);
    const { object, clips } = await this.loadRawSceneAndClips(url, ext);
    return this.finalizeCharacterAsset(role, object, clips, extraAnimPaths, sourceLabel ?? url, opts);
  }

  async loadCharacterFromLocalFile(role: GameRole, file: File): Promise<LoadedCharacterAsset> {
    const blobUrl = URL.createObjectURL(file);
    try {
      const ext = this.extractExtension(file.name);
      const { object, clips } = await this.loadRawSceneAndClips(blobUrl, ext);
      return await this.finalizeCharacterAsset(role, object, clips, [], `Local: ${file.name}`);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }

  async loadExtraAnimationFromFile(
    target: LoadedCharacterAsset,
    file: File,
    explicitState?: DBDAnimState,
  ): Promise<string[]> {
    const blobUrl = URL.createObjectURL(file);
    try {
      const ext = this.extractExtension(file.name);
      const { clips } = await this.loadRawSceneAndClips(blobUrl, ext);
      const baseName = file.name.replace(/\.(glb|gltf|fbx)$/i, '');
      const state = explicitState ?? inferDBDStateFromName(baseName) ?? undefined;
      for (const c of clips) {
        if (!c.name || c.name.toLowerCase() === 'mixamo.com') {
          c.name = baseName;
        }
      }
      target.animController.registerClips(clips, state);
      return clips.map((c) => c.name);
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  }

  private async finalizeCharacterAsset(
    role: GameRole,
    modelRoot: THREE.Object3D,
    embeddedClips: THREE.AnimationClip[],
    extraAnimPaths: Array<{ path: string; state?: DBDAnimState }>,
    sourceLabel: string,
    opts?: { facingOffsetDeg?: number; heightMeters?: number },
  ): Promise<LoadedCharacterAsset> {
    const defaultHeight = role === 'survivor' ? GAME_CONFIG.SURVIVOR_HEIGHT : GAME_CONFIG.KILLER_HEIGHT;
    const targetHeight =
      opts?.heightMeters && Number.isFinite(opts.heightMeters) && opts.heightMeters > 0.4
        ? opts.heightMeters
        : defaultHeight;
    const facingOffsetY =
      opts?.facingOffsetDeg && Number.isFinite(opts.facingOffsetDeg)
        ? (opts.facingOffsetDeg * Math.PI) / 180
        : 0;
    const wrapper = new THREE.Group();
    wrapper.add(modelRoot);

    modelRoot.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) {
        const mesh = node as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && 'envMapIntensity' in m) {
            (m as THREE.MeshStandardMaterial).envMapIntensity = 0.9;
          }
        }
      }
    });

    modelRoot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(modelRoot);
    const size = new THREE.Vector3();
    box.getSize(size);
    const rawHeight = size.y > 0.01 ? size.y : targetHeight;
    const scale = targetHeight / rawHeight;
    modelRoot.scale.multiplyScalar(scale);

    modelRoot.updateMatrixWorld(true);
    const scaledBox = new THREE.Box3().setFromObject(modelRoot);
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);
    modelRoot.position.x -= center.x;
    modelRoot.position.z -= center.z;
    modelRoot.position.y -= scaledBox.min.y;

    const animController = new CharacterAnimationController(modelRoot, embeddedClips);

    const allClips: THREE.AnimationClip[] = [...embeddedClips];

    for (const animDef of extraAnimPaths) {
      try {
        const ext = this.extractExtension(animDef.path);
        const { clips } = await this.loadRawSceneAndClips(animDef.path, ext);
        const fileName = animDef.path.split('/').pop()?.replace(/\.(glb|gltf|fbx)$/i, '') ?? 'anim';
        for (const c of clips) {
          if (!c.name || c.name.toLowerCase() === 'mixamo.com') {
            c.name = fileName;
          }
          allClips.push(c);
        }
        animController.registerClips(clips, animDef.state);
      } catch (err) {
        console.warn(`[CharacterAssetManager] Skipped animation ${animDef.path}:`, err);
      }
    }

    return {
      role,
      sourceLabel,
      wrapper,
      modelRoot,
      animController,
      facingOffsetY,
      rawClips: allClips,
    };
  }

  /**
   * Safely clones a loaded SkinnedMesh GLB/FBX asset using SkeletonUtils.clone
   * so multiple AI Survivor Bots share the real Mixamo model with independent AnimationMixers!
   */
  cloneAssetInstance(template: LoadedCharacterAsset): LoadedCharacterAsset {
    const clonedModel = SkeletonUtils.clone(template.modelRoot);
    const wrapper = new THREE.Group();
    wrapper.add(clonedModel);
    const animController = new CharacterAnimationController(clonedModel, template.rawClips);
    return {
      role: template.role,
      sourceLabel: template.sourceLabel,
      wrapper,
      modelRoot: clonedModel,
      animController,
      facingOffsetY: template.facingOffsetY,
      rawClips: template.rawClips,
    };
  }

  private async loadRawSceneAndClips(
    url: string,
    ext: string,
  ): Promise<{ object: THREE.Object3D; clips: THREE.AnimationClip[] }> {
    if (ext === 'fbx') {
      const fbx = await this.fbxLoader.loadAsync(url);
      return { object: fbx, clips: fbx.animations ?? [] };
    }
    const gltf = await this.gltfLoader.loadAsync(url);
    return { object: gltf.scene, clips: gltf.animations ?? [] };
  }

  private extractExtension(pathOrName: string): string {
    const clean = pathOrName.split('?')[0].toLowerCase();
    if (clean.endsWith('.fbx')) return 'fbx';
    if (clean.endsWith('.gltf')) return 'gltf';
    return 'glb';
  }
}
