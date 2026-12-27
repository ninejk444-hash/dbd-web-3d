import * as THREE from 'three';
import type { ParticleDensity } from '../core/SettingsManager';

interface TimedDecal {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  lifetime: number;
  baseOpacity: number;
  position: THREE.Vector3;
}

interface NoiseBubble {
  group: THREE.Group;
  ring: THREE.Mesh;
  core: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  coreMat: THREE.MeshBasicMaterial;
  age: number;
  lifetime: number;
  position: THREE.Vector3;
  reason: string;
}

interface ParticleItem {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  gravity: number;
  drag: number;
  growRate: number;
  age: number;
  lifetime: number;
  baseOpacity: number;
  baseScale: number;
  bounceFloor: boolean;
}

interface SpiderLegRig {
  basePivot: THREE.Group;
  midPivot: THREE.Group;
  tipPivot: THREE.Group;
  angle: number;
  phase: number;
}

interface EntitySacrificeRig {
  group: THREE.Group;
  legs: SpiderLegRig[];
  mat: THREE.MeshStandardMaterial;
  emberLight: THREE.PointLight;
  age: number;
  lifetime: number;
}

interface HookEntityRig {
  hookId: string;
  group: THREE.Group;
  legs: SpiderLegRig[];
  mat: THREE.MeshStandardMaterial;
  emberLight: THREE.PointLight;
  clock: number;
  progress: number;
  stabFlash: number;
  pushback: number;
}

export interface TrackingPoint {
  x: number;
  z: number;
  age: number;
  kind: 'scratch' | 'blood' | 'noise';
}

function createScratchTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const x1 = 16 + Math.random() * 96;
    const y1 = 8 + Math.random() * 24;
    const x2 = x1 + (Math.random() - 0.5) * 44;
    const y2 = 96 + Math.random() * 24;
    const cx = (x1 + x2) * 0.5 + (Math.random() - 0.5) * 18;
    // Vivid fiery ember-crimson outer claw mark
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255, 62, 18, 0.98)' : 'rgba(255, 118, 28, 0.9)';
    ctx.lineWidth = 4.2 + Math.random() * 4.2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx, 64, x2, y2);
    ctx.stroke();

    // Hot golden-amber incandescent core for maximum legibility against cool dark floors
    ctx.strokeStyle = 'rgba(255, 206, 92, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo(cx, 64, x2, y2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBloodTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  for (let i = 0; i < 6; i++) {
    const x = 64 + (Math.random() - 0.5) * 46;
    const y = 64 + (Math.random() - 0.5) * 46;
    const r = 11 + Math.random() * 22;
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    // Vivid glistening arterial scarlet standing out sharply against cool desaturated terrain
    g.addColorStop(0, 'rgba(222, 18, 28, 0.98)');
    g.addColorStop(0.58, 'rgba(156, 10, 16, 0.86)');
    g.addColorStop(1, 'rgba(84, 0, 6, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Tiny wet specular glint so fresh blood reads clearly under moonlight
  ctx.fillStyle = 'rgba(255, 155, 165, 0.42)';
  ctx.beginPath();
  ctx.ellipse(58, 56, 7, 3.5, -0.4, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createEgcCrackTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  ctx.lineCap = 'round';
  for (let b = 0; b < 5; b++) {
    let x = 128;
    let y = 128;
    const baseAngle = (b / 5) * Math.PI * 2 + Math.random() * 0.5;
    for (let s = 0; s < 5; s++) {
      const ang = baseAngle + (Math.random() - 0.5) * 0.65;
      const len = 18 + Math.random() * 24;
      const nx = x + Math.cos(ang) * len;
      const ny = y + Math.sin(ang) * len;

      ctx.strokeStyle = 'rgba(255, 52, 14, 0.72)';
      ctx.lineWidth = Math.max(2, 10 - s * 1.6);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(nx, ny);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 198, 92, 0.92)';
      ctx.lineWidth = Math.max(1, 4 - s * 0.6);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(nx, ny);
      ctx.stroke();

      x = nx;
      y = ny;
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Phase 8 Zero-Leak Visual Effects & Particle Engine:
 * - Reuses shared GPU BufferGeometries across all decals, noise rings, particles & Entity claws!
 * - Real-time Particle Emitters: Generator Sparks, Blood Spray, Wraith Cloak Smoke, Wood Splinters.
 * - Articulated 3-Segment Obsidian-Crimson Entity Spider Legs for Hook Stage 2 Struggle & Stage 3/EGC Sacrifice!
 * - Authentic Scratch Marks, Blood Trails, Loud Noise Notifications, and Molten EGC Ground Cracks.
 */
export class VisualEffects {
  private scene: THREE.Scene;
  private scratchTex: THREE.CanvasTexture;
  private bloodTex: THREE.CanvasTexture;
  private egcCrackTex: THREE.CanvasTexture;

  // Shared GPU Geometries (allocated once, disposed cleanly on dispose() -> ZERO leaks!)
  private scratchGeo: THREE.PlaneGeometry;
  private bloodGeo: THREE.PlaneGeometry;
  private noiseRingGeo: THREE.TorusGeometry;
  private noiseCoreGeo: THREE.SphereGeometry;
  private sparkGeo: THREE.BoxGeometry;
  private dropletGeo: THREE.SphereGeometry;
  private smokeGeo: THREE.DodecahedronGeometry;
  private splinterGeo: THREE.BoxGeometry;
  private egcCrackGeo: THREE.PlaneGeometry;
  private clawCoxaGeo: THREE.CylinderGeometry;
  private clawFemurGeo: THREE.CylinderGeometry;
  private clawTipGeo: THREE.ConeGeometry;

  private scratches: TimedDecal[] = [];
  private bloodPools: TimedDecal[] = [];
  private noiseBubbles: NoiseBubble[] = [];
  private particles: ParticleItem[] = [];
  private egcCracks: THREE.Mesh[] = [];
  private egcCrackMat: THREE.MeshBasicMaterial | null = null;
  private entitySacrifices: EntitySacrificeRig[] = [];
  private hookEntityRigs = new Map<string, HookEntityRig>();

  private viewerIsKiller = false;
  private particleDensity: ParticleDensity = 'high';
  private egcIntensity = 0;
  private egcClock = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.scratchTex = createScratchTexture();
    this.bloodTex = createBloodTexture();
    this.egcCrackTex = createEgcCrackTexture();

    this.scratchGeo = new THREE.PlaneGeometry(1.55, 1.55);
    this.bloodGeo = new THREE.PlaneGeometry(1.02, 1.02);
    this.noiseRingGeo = new THREE.TorusGeometry(0.95, 0.08, 8, 24);
    this.noiseCoreGeo = new THREE.SphereGeometry(0.42, 12, 12);
    this.sparkGeo = new THREE.BoxGeometry(0.035, 0.035, 0.14);
    this.dropletGeo = new THREE.SphereGeometry(0.045, 6, 5);
    this.smokeGeo = new THREE.DodecahedronGeometry(0.24, 0);
    this.splinterGeo = new THREE.BoxGeometry(0.06, 0.03, 0.24);
    this.egcCrackGeo = new THREE.PlaneGeometry(1, 1);

    // 3-Segment Articulated Entity Spider Leg geometries (pivoted at base of each joint!)
    this.clawCoxaGeo = new THREE.CylinderGeometry(0.085, 0.135, 1.55, 6);
    this.clawCoxaGeo.translate(0, 0.775, 0);
    this.clawFemurGeo = new THREE.CylinderGeometry(0.055, 0.085, 1.45, 6);
    this.clawFemurGeo.translate(0, 0.725, 0);
    this.clawTipGeo = new THREE.ConeGeometry(0.06, 1.35, 5);
    this.clawTipGeo.translate(0, 0.675, 0);
  }

  setViewerIsKiller(isKiller: boolean): void {
    this.viewerIsKiller = isKiller;
    for (const s of this.scratches) {
      s.mesh.visible = isKiller;
    }
  }

  setParticleDensity(density: ParticleDensity): void {
    this.particleDensity = density;
  }

  private getDensityScale(): number {
    return this.particleDensity === 'low' ? 0.35 : this.particleDensity === 'medium' ? 0.68 : 1.0;
  }

  private getMaxParticles(): number {
    return this.particleDensity === 'low' ? 36 : this.particleDensity === 'medium' ? 95 : 165;
  }

  private pushParticle(item: ParticleItem): void {
    const cap = this.getMaxParticles();
    while (this.particles.length >= cap) {
      const oldest = this.particles.shift()!;
      this.scene.remove(oldest.mesh);
      oldest.mat.dispose();
    }
    this.scene.add(item.mesh);
    this.particles.push(item);
  }

  /**
   * Bright incandescent orange-gold electrical sparks (Generator repair, regression, Kick, Jolt, Skill Check Miss!)
   */
  spawnGeneratorSparks(x: number, y: number, z: number, count = 10, intense = false): void {
    const n = Math.max(1, Math.round(count * this.getDensityScale()));
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xfff0b2 : intense ? 0xff5a18 : 0xffaa33,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(
        x + (Math.random() - 0.5) * 0.55,
        y + (Math.random() - 0.5) * 0.22,
        z + (Math.random() - 0.5) * 0.55,
      );
      const speed = (intense ? 3.2 : 1.7) + Math.random() * (intense ? 3.6 : 2.1);
      const ang = Math.random() * Math.PI * 2;
      const vel = new THREE.Vector3(
        Math.cos(ang) * speed,
        (intense ? 2.8 : 1.6) + Math.random() * 2.4,
        Math.sin(ang) * speed,
      );
      const baseScale = intense ? 1.15 + Math.random() * 0.65 : 0.7 + Math.random() * 0.5;
      mesh.scale.setScalar(baseScale);

      this.pushParticle({
        mesh,
        mat,
        vel,
        gravity: 9.8,
        drag: 0.97,
        growRate: -0.35,
        age: 0,
        lifetime: (intense ? 0.55 : 0.36) + Math.random() * 0.25,
        baseOpacity: 0.95,
        baseScale,
        bounceFloor: true,
      });
    }
  }

  /**
   * Visceral crimson blood spray burst (Melee hit, Hatchet hit, Chainsaw Insta-Down, Bear Trap snap!)
   */
  spawnBloodSpray(x: number, y: number, z: number, count = 16): void {
    const n = Math.max(2, Math.round(count * this.getDensityScale()));
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xb50d0d : 0x7a0505,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.dropletGeo, mat);
      mesh.position.set(
        x + (Math.random() - 0.5) * 0.25,
        y + (Math.random() - 0.5) * 0.3,
        z + (Math.random() - 0.5) * 0.25,
      );
      const ang = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 3.4;
      const vel = new THREE.Vector3(
        Math.cos(ang) * spd,
        0.9 + Math.random() * 2.2,
        Math.sin(ang) * spd,
      );
      const baseScale = 0.65 + Math.random() * 1.1;
      mesh.scale.setScalar(baseScale);

      this.pushParticle({
        mesh,
        mat,
        vel,
        gravity: 11.2,
        drag: 0.96,
        growRate: -0.15,
        age: 0,
        lifetime: 0.45 + Math.random() * 0.3,
        baseOpacity: 0.9,
        baseScale,
        bounceFloor: false,
      });
    }
  }

  /**
   * Billowing charcoal & eerie ghostly mist around The Wraith during Cloak / Uncloak & stealth movement!
   */
  spawnCloakSmoke(x: number, y: number, z: number, uncloaking = false, count = 6): void {
    const n = Math.max(1, Math.round(count * this.getDensityScale()));
    for (let i = 0; i < n; i++) {
      const ghostly = i % 3 === 0;
      const mat = new THREE.MeshBasicMaterial({
        color: ghostly ? (uncloaking ? 0x9ec8e6 : 0x5c7c99) : 0x161920,
        transparent: true,
        opacity: ghostly ? 0.42 : 0.58,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.smokeGeo, mat);
      const ang = Math.random() * Math.PI * 2;
      const r = 0.18 + Math.random() * 0.42;
      mesh.position.set(x + Math.cos(ang) * r, y + Math.random() * 1.35, z + Math.sin(ang) * r);
      mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const vel = new THREE.Vector3(
        Math.cos(ang) * (0.45 + Math.random() * 0.7),
        0.55 + Math.random() * 0.75,
        Math.sin(ang) * (0.45 + Math.random() * 0.7),
      );
      const baseScale = 0.65 + Math.random() * 0.65;
      mesh.scale.setScalar(baseScale);

      this.pushParticle({
        mesh,
        mat,
        vel,
        gravity: -0.35, // Drifts upward into the fog!
        drag: 0.94,
        growRate: 1.45,
        age: 0,
        lifetime: 0.65 + Math.random() * 0.4,
        baseOpacity: ghostly ? 0.42 : 0.58,
        baseScale,
        bounceFloor: false,
      });
    }
  }

  /**
   * Wood splinters bursting outward when Killer shatters/chainsaws a Pallet!
   */
  spawnWoodSplinters(x: number, y: number, z: number, count = 14): void {
    const n = Math.max(2, Math.round(count * this.getDensityScale()));
    for (let i = 0; i < n; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? 0xa37648 : 0x6b4b2d,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.splinterGeo, mat);
      mesh.position.set(
        x + (Math.random() - 0.5) * 0.85,
        y + Math.random() * 0.4,
        z + (Math.random() - 0.5) * 0.85,
      );
      mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      const ang = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 3.4;
      const vel = new THREE.Vector3(Math.cos(ang) * spd, 1.8 + Math.random() * 2.8, Math.sin(ang) * spd);
      const baseScale = 0.75 + Math.random() * 0.85;
      mesh.scale.setScalar(baseScale);

      this.pushParticle({
        mesh,
        mat,
        vel,
        gravity: 12.0,
        drag: 0.96,
        growRate: 0,
        age: 0,
        lifetime: 0.6 + Math.random() * 0.35,
        baseOpacity: 0.92,
        baseScale,
        bounceFloor: true,
      });
    }
  }

  spawnScratchMark(x: number, z: number): void {
    const maxScratches = this.particleDensity === 'low' ? 50 : this.particleDensity === 'medium' ? 70 : 90;
    while (this.scratches.length >= maxScratches) {
      const oldest = this.scratches.shift()!;
      this.scene.remove(oldest.mesh);
      oldest.mat.dispose();
    }

    const mat = new THREE.MeshBasicMaterial({
      map: this.scratchTex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(this.scratchGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(
      x + (Math.random() - 0.5) * 0.9,
      0.095, // Above all indoor concrete/tile/wood floor meshes (y=0.06) & decals (y=0.085)!
      z + (Math.random() - 0.5) * 0.9,
    );
    mesh.visible = this.viewerIsKiller;
    this.scene.add(mesh);

    this.scratches.push({
      mesh,
      mat,
      age: 0,
      lifetime: 10.0,
      baseOpacity: 0.9,
      position: mesh.position.clone(),
    });
  }

  spawnBloodPool(x: number, z: number): void {
    const maxBlood = this.particleDensity === 'low' ? 36 : this.particleDensity === 'medium' ? 55 : 75;
    while (this.bloodPools.length >= maxBlood) {
      const oldest = this.bloodPools.shift()!;
      this.scene.remove(oldest.mesh);
      oldest.mat.dispose();
    }

    const mat = new THREE.MeshBasicMaterial({
      map: this.bloodTex,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(this.bloodGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(
      x + (Math.random() - 0.5) * 0.35,
      0.09, // Above all indoor concrete/tile/wood floor meshes (y=0.06) & floor decals (y=0.085)!
      z + (Math.random() - 0.5) * 0.35,
    );
    this.scene.add(mesh);

    this.bloodPools.push({
      mesh,
      mat,
      age: 0,
      lifetime: 14.0,
      baseOpacity: 0.94,
      position: mesh.position.clone(),
    });
  }

  spawnLoudNoise(x: number, y: number, z: number, reason: string, visibleToViewer = true): void {
    const group = new THREE.Group();
    group.position.set(x, Math.max(1.2, y), z);
    group.visible = visibleToViewer;

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff5a22,
      transparent: true,
      opacity: 0.92,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.noiseRingGeo, ringMat);
    group.add(ring);

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0xffc86b,
      transparent: true,
      opacity: 0.65,
      depthTest: false,
      depthWrite: false,
    });
    const core = new THREE.Mesh(this.noiseCoreGeo, coreMat);
    group.add(core);

    this.scene.add(group);
    this.noiseBubbles.push({
      group,
      ring,
      core,
      ringMat,
      coreMat,
      age: 0,
      lifetime: 4.5,
      position: new THREE.Vector3(x, y, z),
      reason,
    });
  }

  /**
   * Drives fiery molten Entity ground cracks across MacMillan Foundry during Endgame Collapse!
   */
  setEndgameCollapseIntensity(intensity: number): void {
    this.egcIntensity = Math.max(0, Math.min(1, intensity));
    if (this.egcIntensity > 0 && this.egcCracks.length === 0) {
      this.egcCrackMat = new THREE.MeshBasicMaterial({
        map: this.egcCrackTex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const coords: Array<[number, number, number]> = [
        [0, -34, 6.2], [0, 34, 6.2], [-14, -22, 5.2], [14, -22, 5.2],
        [-14, 22, 5.2], [14, 22, 5.2], [-26, -6, 5.4], [26, -6, 5.4],
        [-26, 8, 5.4], [26, 8, 5.4], [-4, -14, 4.8], [4, 14, 4.8],
        [0, 0, 5.8], [-32, -26, 4.6], [32, -26, 4.6], [-32, 26, 4.6], [32, 26, 4.6],
      ];
      for (const [cx, cz, size] of coords) {
        const mesh = new THREE.Mesh(this.egcCrackGeo, this.egcCrackMat);
        mesh.scale.set(size, size, 1);
        mesh.rotation.x = -Math.PI / 2;
        mesh.rotation.z = Math.random() * Math.PI * 2;
        mesh.position.set(cx, 0.055, cz);
        this.scene.add(mesh);
        this.egcCracks.push(mesh);
      }
    }
    if (this.egcCrackMat) {
      for (const c of this.egcCracks) c.visible = this.egcIntensity > 0;
    }
  }

  private buildArticulatedSpiderLeg(
    mat: THREE.MeshStandardMaterial,
    angle: number,
    radius: number,
    phase: number,
    fromAbove: boolean,
  ): SpiderLegRig {
    const basePivot = new THREE.Group();
    basePivot.position.set(
      Math.cos(angle) * radius,
      fromAbove ? 5.2 : 0,
      Math.sin(angle) * radius,
    );
    basePivot.rotation.y = -angle;

    const coxa = new THREE.Mesh(this.clawCoxaGeo, mat);
    basePivot.add(coxa);

    const midPivot = new THREE.Group();
    midPivot.position.set(0, 1.5, 0);
    basePivot.add(midPivot);

    const femur = new THREE.Mesh(this.clawFemurGeo, mat);
    midPivot.add(femur);

    const tipPivot = new THREE.Group();
    tipPivot.position.set(0, 1.4, 0);
    midPivot.add(tipPivot);

    const tip = new THREE.Mesh(this.clawTipGeo, mat);
    tipPivot.add(tip);

    if (fromAbove) {
      // Invert downward so legs descend ominously from the dark sky over Hook Stage 2!
      basePivot.rotation.z = Math.PI - 0.52;
      midPivot.rotation.z = 1.05;
      tipPivot.rotation.z = 0.85;
    }

    return { basePivot, midPivot, tipPivot, angle, phase };
  }

  /**
   * Iconic Dead by Daylight Giant Dark-Crimson Hook Bubble Notification visible across the entire map!
   */
  spawnHookBubble(x: number, y: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, Math.max(1.8, y), z);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xdc1420,
      transparent: true,
      opacity: 0.95,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(this.noiseRingGeo, ringMat);
    ring.scale.setScalar(1.45);
    group.add(ring);

    const coreMat = new THREE.MeshBasicMaterial({
      color: 0x160305,
      transparent: true,
      opacity: 0.78,
      depthTest: false,
      depthWrite: false,
    });
    const core = new THREE.Mesh(this.noiseCoreGeo, coreMat);
    core.scale.setScalar(1.65);
    group.add(core);

    this.scene.add(group);
    this.noiseBubbles.push({
      group,
      ring,
      core,
      ringMat,
      coreMat,
      age: 0,
      lifetime: 5.5,
      position: new THREE.Vector3(x, y, z),
      reason: 'Survivor Hooked!',
    });
  }

  /**
   * Synchronizes menacing articulated 3-segment Entity Spider Legs hovering above every Hook in Stage 2!
   * Descends closer as Hook Stage 2 drains, lunges inward on missed Struggle Skill Checks,
   * and recoils briefly when Survivor successfully pushes the claws back!
   */
  syncHookStage2EntityLegs(
    activeStage2Hooks: Array<{
      id: string;
      x: number;
      z: number;
      progress: number;
      stabFlash?: number;
      pushback?: number;
    }>,
  ): void {
    const activeIds = new Set(activeStage2Hooks.map((h) => h.id));

    for (const [hookId, rig] of this.hookEntityRigs.entries()) {
      if (!activeIds.has(hookId)) {
        this.scene.remove(rig.group);
        rig.mat.dispose();
        this.hookEntityRigs.delete(hookId);
      }
    }

    for (const h of activeStage2Hooks) {
      let rig = this.hookEntityRigs.get(h.id);
      if (!rig) {
        const group = new THREE.Group();
        group.position.set(h.x, 0, h.z);
        const mat = new THREE.MeshStandardMaterial({
          color: 0x0a0304,
          emissive: 0x9e180a,
          emissiveIntensity: 0.58,
          roughness: 0.28,
          metalness: 0.45,
        });
        const legs: SpiderLegRig[] = [];
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
          const leg = this.buildArticulatedSpiderLeg(mat, ang, 1.38, i * 1.35, true);
          group.add(leg.basePivot);
          legs.push(leg);
        }
        const emberLight = new THREE.PointLight(0xff3814, 2.2, 8, 1.6);
        emberLight.position.set(0, 2.8, 0);
        group.add(emberLight);

        this.scene.add(group);
        rig = {
          hookId: h.id,
          group,
          legs,
          mat,
          emberLight,
          clock: 0,
          progress: h.progress,
          stabFlash: 0,
          pushback: 0,
        };
        this.hookEntityRigs.set(h.id, rig);
      }
      rig.group.position.set(h.x, 0, h.z);
      rig.progress = Math.max(0, Math.min(1, h.progress));
      if ((h.stabFlash ?? 0) > rig.stabFlash) rig.stabFlash = h.stabFlash ?? 0;
      if ((h.pushback ?? 0) > rig.pushback) rig.pushback = h.pushback ?? 0;
    }
  }

  /**
   * Spawns dramatic 6-Leg Articulated Obsidian-Crimson Entity Spider Claws erupting,
   * curling inward to impale, and lifting upward on Hook Stage 3 Sacrifice OR EGC Timeout!
   */
  spawnEntitySacrificeBurst(x: number, z: number): void {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const mat = new THREE.MeshStandardMaterial({
      color: 0x0c0304,
      emissive: 0xc2220c,
      emissiveIntensity: 0.95,
      roughness: 0.28,
      metalness: 0.48,
      transparent: true,
      opacity: 1,
    });

    const legs: SpiderLegRig[] = [];
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const leg = this.buildArticulatedSpiderLeg(mat, ang, 1.35, i * 0.9, false);
      group.add(leg.basePivot);
      legs.push(leg);
    }

    const emberLight = new THREE.PointLight(0xff4218, 4.5, 11, 1.5);
    emberLight.position.set(0, 2.2, 0);
    group.add(emberLight);

    this.scene.add(group);
    this.entitySacrifices.push({
      group,
      legs,
      mat,
      emberLight,
      age: 0,
      lifetime: 4.8,
    });

    // Dramatic burst of molten embers & dark sacrifice smoke!
    this.spawnGeneratorSparks(x, 1.4, z, 22, true);
    this.spawnCloakSmoke(x, 0.8, z, false, 10);
  }

  /**
   * Returns active tracking points (Loud Noises, fresh Scratch Marks, fresh Blood) for Killer Bot AI!
   */
  getRecentTrackingHints(maxAge = 8.0): TrackingPoint[] {
    const pts: TrackingPoint[] = [];
    for (const n of this.noiseBubbles) {
      if (n.age <= maxAge) {
        pts.push({ x: n.position.x, z: n.position.z, age: n.age, kind: 'noise' });
      }
    }
    for (const s of this.scratches) {
      if (s.age <= maxAge) {
        pts.push({ x: s.position.x, z: s.position.z, age: s.age, kind: 'scratch' });
      }
    }
    for (const b of this.bloodPools) {
      if (b.age <= maxAge) {
        pts.push({ x: b.position.x, z: b.position.z, age: b.age, kind: 'blood' });
      }
    }
    return pts;
  }

  update(dt: number, camera: THREE.Camera): void {
    const tickDecals = (arr: TimedDecal[]): void => {
      for (let i = arr.length - 1; i >= 0; i--) {
        const d = arr[i];
        d.age += dt;
        if (d.age >= d.lifetime) {
          this.scene.remove(d.mesh);
          d.mat.dispose();
          arr.splice(i, 1);
        } else {
          const remain = 1 - d.age / d.lifetime;
          d.mat.opacity = d.baseOpacity * remain;
        }
      }
    };

    tickDecals(this.scratches);
    tickDecals(this.bloodPools);

    // Tick active GPU particles (sparks, blood droplets, cloak smoke, wood splinters)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.lifetime) {
        this.scene.remove(p.mesh);
        p.mat.dispose();
        this.particles.splice(i, 1);
        continue;
      }

      p.vel.y -= p.gravity * dt;
      p.vel.multiplyScalar(Math.pow(p.drag, dt * 60));
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.bounceFloor && p.mesh.position.y < 0.04) {
        p.mesh.position.y = 0.04;
        p.vel.y = Math.abs(p.vel.y) * 0.38;
        p.vel.x *= 0.65;
        p.vel.z *= 0.65;
      }

      const t = p.age / p.lifetime;
      p.mat.opacity = p.baseOpacity * (1 - t * t);
      const nextScale = Math.max(0.05, p.baseScale * (1 + p.growRate * t));
      p.mesh.scale.setScalar(nextScale);
      p.mesh.rotation.x += dt * 4.5;
      p.mesh.rotation.y += dt * 3.2;
    }

    // Tick Loud Noise Notification Rings
    for (let i = this.noiseBubbles.length - 1; i >= 0; i--) {
      const nb = this.noiseBubbles[i];
      nb.age += dt;
      if (nb.age >= nb.lifetime) {
        this.scene.remove(nb.group);
        nb.ringMat.dispose();
        nb.coreMat.dispose();
        this.noiseBubbles.splice(i, 1);
      } else {
        const t = nb.age / nb.lifetime;
        const pulse = 1 + Math.sin(nb.age * 9) * 0.14 + t * 1.4;
        nb.ring.scale.setScalar(pulse);
        nb.group.quaternion.copy(camera.quaternion);
        nb.ringMat.opacity = (1 - t) * 0.92;
        nb.coreMat.opacity = (1 - t) * 0.65;
      }
    }

    // Pulse Endgame Collapse molten ground cracks
    if (this.egcIntensity > 0 && this.egcCrackMat) {
      this.egcClock += dt;
      const pulse = 0.78 + Math.sin(this.egcClock * (2.5 + this.egcIntensity * 5.5)) * 0.22;
      this.egcCrackMat.opacity = Math.min(0.95, (0.22 + this.egcIntensity * 0.72) * pulse);
    }

    // Animate Hook Stage 2 hovering Entity Spider Legs (descend ominously, stab on miss, recoil on pushback!)
    for (const rig of this.hookEntityRigs.values()) {
      rig.clock += dt;
      rig.stabFlash = Math.max(0, rig.stabFlash - dt * 2.6);
      rig.pushback = Math.max(0, rig.pushback - dt * 2.4);

      const closeIn = rig.progress * 0.55;
      const stabDrive = rig.stabFlash * 0.65 - rig.pushback * 0.34;
      rig.group.position.y = -closeIn * 0.55 - rig.stabFlash * 0.42 + rig.pushback * 0.25;
      rig.mat.emissiveIntensity = 0.52 + rig.progress * 0.48 + rig.stabFlash * 1.15 + Math.sin(rig.clock * 4.5) * 0.16;
      rig.emberLight.intensity = 1.6 + rig.progress * 1.4 + rig.stabFlash * 2.4;

      for (const leg of rig.legs) {
        const sway = Math.sin(rig.clock * (2.6 + rig.progress * 1.8) + leg.phase);
        const stab = Math.sin(rig.clock * (4.8 + rig.progress * 2.4) + leg.phase * 1.3);
        leg.basePivot.rotation.z = Math.PI - 0.5 + sway * 0.14 - closeIn * 0.12 - stabDrive * 0.22;
        leg.midPivot.rotation.z = 1.02 + stab * 0.22 + closeIn * 0.18 + stabDrive * 0.36;
        leg.tipPivot.rotation.z = 0.85 + Math.cos(rig.clock * 3.8 + leg.phase) * 0.26 + stabDrive * 0.45;
      }
    }

    // Animate Articulated Entity Sacrifice Spider Legs (erupt -> curl & stab -> ascend to sky -> fade)
    for (let i = this.entitySacrifices.length - 1; i >= 0; i--) {
      const sp = this.entitySacrifices[i];
      sp.age += dt;
      if (sp.age >= sp.lifetime) {
        this.scene.remove(sp.group);
        sp.mat.dispose();
        this.entitySacrifices.splice(i, 1);
        continue;
      }

      const erupt = Math.min(1, sp.age / 0.55);
      const stabPhase = Math.max(0, Math.min(1, (sp.age - 0.55) / 0.8));
      const ascendPhase = Math.max(0, (sp.age - 1.55) / (sp.lifetime - 1.55));

      sp.group.scale.set(1, erupt, 1);
      sp.group.position.y = ascendPhase * ascendPhase * 7.5;
      sp.mat.opacity = Math.max(0, 1 - Math.max(0, (sp.age - 3.2) / 1.6));
      sp.emberLight.intensity = 4.5 * sp.mat.opacity;

      for (const leg of sp.legs) {
        const jitter = Math.sin(sp.age * 11 + leg.phase) * 0.08;
        // Outward flare during eruption, then snap inward to impale!
        leg.basePivot.rotation.z = -0.58 + stabPhase * 0.42 + jitter;
        leg.midPivot.rotation.z = 0.65 + stabPhase * 0.72 - jitter;
        leg.tipPivot.rotation.z = 0.48 + stabPhase * 0.85 + jitter * 1.3;
      }
    }
  }

  clearAll(): void {
    for (const s of this.scratches) {
      this.scene.remove(s.mesh);
      s.mat.dispose();
    }
    this.scratches = [];

    for (const b of this.bloodPools) {
      this.scene.remove(b.mesh);
      b.mat.dispose();
    }
    this.bloodPools = [];

    for (const p of this.particles) {
      this.scene.remove(p.mesh);
      p.mat.dispose();
    }
    this.particles = [];

    for (const n of this.noiseBubbles) {
      this.scene.remove(n.group);
      n.ringMat.dispose();
      n.coreMat.dispose();
    }
    this.noiseBubbles = [];

    for (const c of this.egcCracks) {
      this.scene.remove(c);
    }
    this.egcCracks = [];
    this.egcCrackMat?.dispose();
    this.egcCrackMat = null;
    this.egcIntensity = 0;

    for (const sp of this.entitySacrifices) {
      this.scene.remove(sp.group);
      sp.mat.dispose();
    }
    this.entitySacrifices = [];

    for (const rig of this.hookEntityRigs.values()) {
      this.scene.remove(rig.group);
      rig.mat.dispose();
    }
    this.hookEntityRigs.clear();
  }

  dispose(): void {
    this.clearAll();
    this.scratchTex.dispose();
    this.bloodTex.dispose();
    this.egcCrackTex.dispose();
    this.scratchGeo.dispose();
    this.bloodGeo.dispose();
    this.noiseRingGeo.dispose();
    this.noiseCoreGeo.dispose();
    this.sparkGeo.dispose();
    this.dropletGeo.dispose();
    this.smokeGeo.dispose();
    this.splinterGeo.dispose();
    this.egcCrackGeo.dispose();
    this.clawCoxaGeo.dispose();
    this.clawFemurGeo.dispose();
    this.clawTipGeo.dispose();
  }
}
