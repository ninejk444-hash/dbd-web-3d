import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { GraphicsPreset, ParticleDensity, ShadowQuality } from '../core/SettingsManager';
import type { MapThemeBlueprint } from '../world/MapLayoutData';
import { TextureFactory } from './TextureFactory';

/**
 * Custom Horror Cinematic Post-Processing Shader
 * Applies subtle MacMillan blue-slate shadow grading, micro film grain,
 * and rich crimson preservation for blood & Red Stain.
 */
const HorrorGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrainAmount: { value: 0.032 },
    uShadowTint: { value: new THREE.Vector3(0.86, 0.94, 1.08) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uGrainAmount;
    uniform vec3 uShadowTint;
    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      // Subtle cinematic contrast & per-map shadow color grading
      float lum = dot(col, vec3(0.299, 0.587, 0.114));
      vec3 highlightTint = vec3(1.04, 1.02, 0.98);
      col *= mix(uShadowTint, highlightTint, smoothstep(0.08, 0.68, lum));

      // Color Contrast Discipline: gently desaturate dark muted walls/ground while preserving
      // vivid gameplay signal hues (Blood, Red Stain, Scratch Marks, Gold/Cyan Auras)!
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float chroma = maxC - minC;
      float signalMask = smoothstep(0.14, 0.34, chroma);
      vec3 gray = vec3(dot(col, vec3(0.299, 0.587, 0.114)));
      col = mix(mix(col, gray, 0.16), col, signalMask);

      // Boost vivid horror reds & warm embers (Red Stain, Blood Pools, Scratch Marks, Hook lanterns)
      float redness = max(0.0, col.r - max(col.g, col.b));
      col.r += redness * 0.2;
      float warmth = max(0.0, min(col.r, col.g) - col.b);
      col.rg += vec2(warmth * 0.08, warmth * 0.04);

      // Slight S-curve contrast without crushing silhouettes
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.16);

      // Animated cinematic horror film grain
      float grain = (rand(vUv * 540.0 + fract(uTime * 11.3)) - 0.5) * uGrainAmount;
      col += vec3(grain);

      gl_FragColor = vec4(max(col, 0.0), texel.a);
    }
  `,
};

interface FogWisp {
  mesh: THREE.Mesh;
  speedX: number;
  speedZ: number;
  baseY: number;
  phase: number;
}

export class RenderEngine {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private horrorPass: ShaderPass;
  private postProcessingEnabled = true;

  private container: HTMLElement;
  private mistParticles: THREE.Points;
  private mistPositions: Float32Array;
  private groundFogWisps: FogWisp[] = [];
  private hemiLight: THREE.HemisphereLight;
  private moonLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private moonMat!: THREE.MeshBasicMaterial;
  private haloMat!: THREE.MeshBasicMaterial;
  private moonMesh!: THREE.Mesh;
  private haloMesh!: THREE.Mesh;
  private fogWispMat!: THREE.MeshBasicMaterial;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private skyMeshes: THREE.Mesh[] = [];
  private contextLost = false;
  private activeWispCount = 28;
  private currentShadowQuality: ShadowQuality = 'high';
  private currentGraphicsPreset: GraphicsPreset = 'high';

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();

    // Haunting MacMillan Estate blue-slate night atmosphere
    const fogColor = new THREE.Color(0x0d1522);
    this.scene.background = fogColor;
    this.scene.fog = new THREE.FogExp2(0x0d1522, 0.022);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);

    this.camera = new THREE.PerspectiveCamera(70, w / h, 0.08, 175);
    this.scene.add(this.camera);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      container.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;padding:24px;background:#0a080c;color:#f4ede4;font-family:sans-serif;text-align:center;">
        <div><h2 style="color:#ef4444;margin-bottom:8px;">ไม่สามารถเริ่มต้น WebGL 3D ได้</h2>
        <p style="opacity:0.8;">กรุณาเปิดใช้งาน Hardware Acceleration ในเบราว์เซอร์ หรืออัปเดตไดรเวอร์การ์ดจอ</p></div>
      </div>`;
      throw err;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.24;
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    // 1. Procedural Moonlight IBL Environment Map for realistic PBR reflections on skin, metal & wet ground
    this.setupNightEnvironmentIBL();

    // 2. Key Moonlight + Cold Sky Fill + Subtle Back Rim Light (balanced horror clarity!)
    this.hemiLight = new THREE.HemisphereLight(0x5578a8, 0x1e2420, 0.96);
    this.scene.add(this.hemiLight);

    this.moonLight = new THREE.DirectionalLight(0x9bc2f2, 1.68);
    this.moonLight.position.set(36, 52, -28);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.width = 2048;
    this.moonLight.shadow.mapSize.height = 2048;
    this.moonLight.shadow.camera.near = 10;
    this.moonLight.shadow.camera.far = 145;
    const d = 52;
    this.moonLight.shadow.camera.left = -d;
    this.moonLight.shadow.camera.right = d;
    this.moonLight.shadow.camera.top = d;
    this.moonLight.shadow.camera.bottom = -d;
    this.moonLight.shadow.bias = -0.00045;
    this.moonLight.shadow.normalBias = 0.025;
    this.scene.add(this.moonLight);

    // Subtle warm distant rim light so silhouettes pop in the dark
    this.rimLight = new THREE.DirectionalLight(0x475c7a, 0.56);
    this.rimLight.position.set(-40, 24, 38);
    this.scene.add(this.rimLight);

    // 3. Night Sky Moon + Floating Ash Embers + Low Creeping Ground Mist
    this.createNightSky();
    const { points, positions } = this.createMistParticles();
    this.mistParticles = points;
    this.mistPositions = positions;
    this.scene.add(this.mistParticles);
    this.createGroundFogWisps();

    // 4. Cinematic Post-Processing Pipeline (Render -> UnrealBloom -> HorrorGrade -> Output)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.55, 0.8);
    this.composer.addPass(this.bloomPass);

    this.horrorPass = new ShaderPass(HorrorGradeShader);
    this.composer.addPass(this.horrorPass);

    this.composer.addPass(new OutputPass());

    window.addEventListener('resize', this.handleResize);
  }

  /**
   * Builds a procedural HDRI-like night skybox with moonlight hotspot via PMREMGenerator
   * so PBR metallic, wet mud, skin, and GLB character shaders reflect realistic night light.
   */
  private setupNightEnvironmentIBL(): void {
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x0c1421);

    // Horizon misty glow band
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(40, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0x162438, side: THREE.BackSide }),
    );
    envScene.add(skyDome);

    // Bright pale moon disc for crisp specular reflections on metal/eyes/wet mud
    const moonDisc = new THREE.Mesh(
      new THREE.SphereGeometry(5, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xd8ebff }),
    );
    moonDisc.position.set(18, 22, -16);
    envScene.add(moonDisc);

    // Warm foundry ember reflection from opposite side
    const warmBounce = new THREE.Mesh(
      new THREE.SphereGeometry(6, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0x4d2616 }),
    );
    warmBounce.position.set(-18, 5, 16);
    envScene.add(warmBounce);

    this.envRenderTarget = pmrem.fromScene(envScene, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    this.scene.environmentIntensity = 0.65;
    skyDome.geometry.dispose();
    (skyDome.material as THREE.Material).dispose();
    moonDisc.geometry.dispose();
    (moonDisc.material as THREE.Material).dispose();
    warmBounce.geometry.dispose();
    (warmBounce.material as THREE.Material).dispose();
    pmrem.dispose();
  }

  private createNightSky(): void {
    const moonGeo = new THREE.SphereGeometry(5.5, 24, 24);
    this.moonMat = new THREE.MeshBasicMaterial({
      color: 0xd9ebff,
      fog: false,
    });
    const moon = new THREE.Mesh(moonGeo, this.moonMat);
    moon.position.set(62, 68, -56);
    this.scene.add(moon);
    this.moonMesh = moon;
    this.skyMeshes.push(moon);

    const haloGeo = new THREE.SphereGeometry(12.5, 20, 20);
    this.haloMat = new THREE.MeshBasicMaterial({
      color: 0x456996,
      transparent: true,
      opacity: 0.24,
      fog: false,
    });
    const halo = new THREE.Mesh(haloGeo, this.haloMat);
    halo.position.copy(moon.position);
    this.scene.add(halo);
    this.haloMesh = halo;
    this.skyMeshes.push(halo);
  }

  /**
   * Dynamically re-themes sky, moon, fog density, lighting, shader grading, and mist wisps for the active map!
   */
  applyMapTheme(theme: MapThemeBlueprint): void {
    const fogColor = new THREE.Color(theme.fogColor);
    this.scene.background = fogColor;
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(fogColor);
      this.scene.fog.density = theme.fogDensity;
    } else {
      this.scene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity);
    }
    this.hemiLight.color.setHex(theme.hemiSkyColor);
    this.hemiLight.groundColor.setHex(theme.hemiGroundColor);
    this.moonLight.color.setHex(theme.moonLightColor);
    this.rimLight.color.setHex(theme.rimLightColor);
    this.moonMat?.color.setHex(theme.moonColor);
    this.haloMat?.color.setHex(theme.haloColor);
    if (this.moonMesh && this.haloMesh) {
      this.moonMesh.position.set(theme.moonPos[0], theme.moonPos[1], theme.moonPos[2]);
      this.haloMesh.position.copy(this.moonMesh.position);
      this.moonMesh.scale.setScalar(theme.moonScale);
      this.haloMesh.scale.setScalar(theme.moonScale);
    }
    const mistMat = this.mistParticles.material as THREE.PointsMaterial;
    mistMat.color.setHex(theme.mistColor);
    this.fogWispMat?.color.setHex(theme.mistColor);
    if (this.horrorPass?.uniforms?.uShadowTint) {
      (this.horrorPass.uniforms.uShadowTint.value as THREE.Vector3).set(
        theme.shadowTint[0],
        theme.shadowTint[1],
        theme.shadowTint[2],
      );
    }
  }

  private createMistParticles(): { points: THREE.Points; positions: Float32Array } {
    const count = 460;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 86;
      positions[i * 3 + 1] = 0.2 + Math.random() * 8.5;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 86;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const mat = new THREE.PointsMaterial({
      color: 0x99b3cc,
      size: 0.13,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });

    return { points: new THREE.Points(geo, mat), positions };
  }

  /**
   * Low creeping ground fog sheets (iconic DBD mist hovering over damp MacMillan soil)
   */
  private createGroundFogWisps(): void {
    const tex = TextureFactory.get().fogWisp;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.fogWispMat = mat;

    const geo = new THREE.PlaneGeometry(18, 18);
    for (let i = 0; i < 28; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      const baseY = 0.28 + (i % 4) * 0.22;
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = Math.random() * Math.PI * 2;
      mesh.position.set(
        (Math.random() - 0.5) * 76,
        baseY,
        (Math.random() - 0.5) * 76,
      );
      this.scene.add(mesh);
      this.groundFogWisps.push({
        mesh,
        speedX: 0.25 + Math.random() * 0.45,
        speedZ: 0.18 + Math.random() * 0.35,
        baseY,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  setPostProcessingEnabled(enabled: boolean): void {
    this.postProcessingEnabled = enabled;
  }

  isPostProcessingEnabled(): boolean {
    return this.postProcessingEnabled;
  }

  applyGraphicsSettings(opts: {
    graphicsPreset: GraphicsPreset;
    shadowQuality: ShadowQuality;
    postProcessing: boolean;
    particleDensity: ParticleDensity;
    fov: number;
  }): void {
    // 1. Live Camera FOV
    if (Math.abs(this.camera.fov - opts.fov) > 0.1) {
      this.camera.fov = opts.fov;
      this.camera.updateProjectionMatrix();
    }

    // 2. Pixel Ratio scaled by Graphics Preset
    const dpr = window.devicePixelRatio || 1;
    const maxDpr =
      opts.graphicsPreset === 'low'
        ? 1.0
        : opts.graphicsPreset === 'medium'
          ? 1.35
          : opts.graphicsPreset === 'high'
            ? 1.75
            : 2.0;
    const targetPr = Math.min(dpr, maxDpr);
    if (
      this.currentGraphicsPreset !== opts.graphicsPreset ||
      Math.abs(this.renderer.getPixelRatio() - targetPr) > 0.05
    ) {
      this.currentGraphicsPreset = opts.graphicsPreset;
      this.renderer.setPixelRatio(targetPr);
      this.composer.setPixelRatio(targetPr);
      this.handleResize();
    }

    // 3. Post-Processing toggle (Bloom + Horror Film Grain + CSS 35mm overlay)
    this.postProcessingEnabled = opts.postProcessing;
    const filmGrainEl = document.getElementById('horror-film-grain');
    if (filmGrainEl) {
      filmGrainEl.style.display = opts.postProcessing ? '' : 'none';
    }

    // 4. Shadow Quality (Off / 512 / 1024 / 2048)
    if (this.currentShadowQuality !== opts.shadowQuality) {
      const wasEnabled = this.renderer.shadowMap.enabled;
      const nextEnabled = opts.shadowQuality !== 'off';
      this.currentShadowQuality = opts.shadowQuality;

      this.renderer.shadowMap.enabled = nextEnabled;
      this.moonLight.castShadow = nextEnabled;
      if (nextEnabled) {
        const res = opts.shadowQuality === 'low' ? 512 : opts.shadowQuality === 'medium' ? 1024 : 2048;
        this.moonLight.shadow.mapSize.set(res, res);
      }
      if (this.moonLight.shadow.map) {
        this.moonLight.shadow.map.dispose();
        this.moonLight.shadow.map = null;
      }
      this.renderer.shadowMap.needsUpdate = true;

      if (wasEnabled !== nextEnabled) {
        this.scene.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m) m.needsUpdate = true;
          }
        });
      }
    }

    // 5. Atmosphere Mist & Ground Fog Wisp Density
    this.mistParticles.visible = opts.particleDensity !== 'low';
    this.activeWispCount =
      opts.particleDensity === 'low'
        ? Math.min(8, this.groundFogWisps.length)
        : opts.particleDensity === 'medium'
          ? Math.min(16, this.groundFogWisps.length)
          : this.groundFogWisps.length;
    for (let i = 0; i < this.groundFogWisps.length; i++) {
      this.groundFogWisps[i].mesh.visible = i < this.activeWispCount;
    }
  }

  updateAtmosphere(dt: number, elapsed: number): void {
    this.horrorPass.uniforms.uTime.value = elapsed;

    // Floating mist/ash embers (skip buffer upload when hidden on Low preset)
    if (this.mistParticles.visible) {
      const attr = this.mistParticles.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.mistPositions.length / 3; i++) {
        const idx = i * 3;
        this.mistPositions[idx] += Math.sin(elapsed * 0.25 + i) * 0.18 * dt;
        this.mistPositions[idx + 1] += (0.08 + (i % 3) * 0.04) * dt;
        this.mistPositions[idx + 2] += 0.22 * dt;

        if (this.mistPositions[idx + 1] > 9.5) this.mistPositions[idx + 1] = 0.25;
        if (this.mistPositions[idx + 2] > 43) this.mistPositions[idx + 2] = -43;
      }
      attr.needsUpdate = true;
    }

    // Slow drifting ground fog wisps (only update active wisps)
    for (let i = 0; i < this.activeWispCount; i++) {
      const wisp = this.groundFogWisps[i];
      wisp.mesh.position.x += wisp.speedX * dt;
      wisp.mesh.position.z += wisp.speedZ * dt;
      wisp.mesh.position.y = wisp.baseY + Math.sin(elapsed * 0.6 + wisp.phase) * 0.08;
      wisp.mesh.rotation.z += 0.018 * dt;

      if (wisp.mesh.position.x > 42) wisp.mesh.position.x = -42;
      if (wisp.mesh.position.z > 42) wisp.mesh.position.z = -42;
    }
  }

  render(): void {
    if (this.contextLost) return;
    if (this.postProcessingEnabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    console.warn('[RenderEngine] WebGL context lost — pausing render until restored');
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.setupNightEnvironmentIBL();
    this.handleResize();
    console.info('[RenderEngine] WebGL context restored');
  };

  private handleResize = (): void => {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  };

  dispose(): void {
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.mistParticles.geometry.dispose();
    (this.mistParticles.material as THREE.Material).dispose();
    if (this.groundFogWisps.length > 0) {
      this.groundFogWisps[0].mesh.geometry.dispose();
      (this.groundFogWisps[0].mesh.material as THREE.Material).dispose();
    }
    for (const m of this.skyMeshes) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.skyMeshes = [];
    this.envRenderTarget?.dispose();
    this.bloomPass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
