import * as THREE from 'three';
import { GAME_CONFIG, type MapId } from '../core/GameConfig';
import { TextureFactory } from './TextureFactory';

function makeCanvasTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  srgb = true,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const cachedDecalTextures: Partial<Record<'blood' | 'stained' | 'rune' | 'moss_vine' | 'swamp_pool' | 'light_spill' | 'moon_shaft', THREE.CanvasTexture>> = {};

function getCachedDecalTexture(
  key: 'blood' | 'stained' | 'rune' | 'moss_vine' | 'swamp_pool' | 'light_spill' | 'moon_shaft',
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
): THREE.CanvasTexture {
  if (!cachedDecalTextures[key]) {
    cachedDecalTextures[key] = makeCanvasTexture(size, draw);
  }
  return cachedDecalTextures[key]!;
}

/**
 * Adds a Guiding Light beacon (caged fixture + soft floor light spill + readable PointLight)
 * at Main Building doorways & landmark thresholds so players can orient effortlessly in the fog.
 */
function addGuidingDoorwayBeacon(
  root: THREE.Group,
  x: number,
  y: number,
  z: number,
  colorHex: number,
  spillX: number,
  spillZ: number,
  intensity = 2.0,
  distance = 16,
): void {
  const spillTex = getCachedDecalTexture('light_spill', 128, (ctx, s) => {
    const c = s * 0.5;
    const g = ctx.createRadialGradient(c, c, 2, c, c, c);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.65)');
    g.addColorStop(0.45, 'rgba(255, 255, 255, 0.24)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

  const fixture = new THREE.Mesh(
    new THREE.SphereGeometry(0.18, 10, 10),
    new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 2.6,
      roughness: 0.2,
    }),
  );
  fixture.position.set(x, y, z);
  root.add(fixture);

  const pl = new THREE.PointLight(colorHex, intensity, distance, 1.65);
  pl.position.set(x, y - 0.15, z);
  root.add(pl);

  const floorSpill = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 5.6),
    new THREE.MeshBasicMaterial({
      map: spillTex,
      color: colorHex,
      transparent: true,
      opacity: 0.24,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  floorSpill.rotation.x = -Math.PI * 0.5;
  floorSpill.position.set(spillX, 0.085, spillZ);
  root.add(floorSpill);
}

/**
 * Projects a subtle angled Volumetric Moonlight God-Ray shaft + soft moonlit ground pool
 * onto main navigation walkways and key loop areas so players read directions & juke spots
 * effortlessly in the night mist without washing out the horror darkness.
 */
function addMoonlitWalkwayShaft(
  root: THREE.Group,
  x: number,
  z: number,
  moonColorHex: number,
  tiltX = 0.24,
  tiltZ = -0.18,
  poolRadius = 6.2,
  beamOpacity = 0.075,
): void {
  const spillTex = getCachedDecalTexture('light_spill', 128, (ctx, s) => {
    const c = s * 0.5;
    const g = ctx.createRadialGradient(c, c, 2, c, c, c);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.65)');
    g.addColorStop(0.45, 'rgba(255, 255, 255, 0.24)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

  // Soft moonlit patch illuminating the walkway/loop floor
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(poolRadius * 2, poolRadius * 2),
    new THREE.MeshBasicMaterial({
      map: spillTex,
      color: moonColorHex,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  pool.rotation.x = -Math.PI * 0.5;
  pool.position.set(x, 0.078, z);
  root.add(pool);

  const shaftTex = getCachedDecalTexture('moon_shaft', 128, (ctx, s) => {
    const g = ctx.createLinearGradient(0, 0, 0, s);
    g.addColorStop(0, 'rgba(255, 255, 255, 0)');
    g.addColorStop(0.22, 'rgba(255, 255, 255, 0.45)');
    g.addColorStop(0.7, 'rgba(255, 255, 255, 0.25)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

  // Subtle translucent volumetric shaft angled down from the night sky (seamless 360° vertical gradient)
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, poolRadius * 0.52, 16, 16, 1, true),
    new THREE.MeshBasicMaterial({
      map: shaftTex,
      color: moonColorHex,
      transparent: true,
      opacity: beamOpacity,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  shaft.position.set(x + tiltZ * -6.5, 7.6, z + tiltX * 6.5);
  shaft.rotation.set(tiltX, 0, tiltZ);
  root.add(shaft);
}

// =========================================================================
// 1. BIOME-SPECIFIC TREES (exact 0.45m trunk collider parity)
// =========================================================================
export function createBiomeTree(mapId: MapId, seed: number): THREE.Group {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  if (mapId === 'blackforge') {
    // Charred leafless industrial dead pine / burnt timber
    const barkMat = new THREE.MeshStandardMaterial({
      map: tex.barkSet.map,
      normalMap: tex.barkSet.normalMap,
      roughnessMap: tex.barkSet.roughnessMap,
      color: 0x262220,
      roughness: 0.95,
    });
    const needleMat = new THREE.MeshStandardMaterial({
      color: 0x151e22,
      roughness: 0.96,
    });

    const h = 5.6 + (seed % 5) * 0.85;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.38, h, 8), barkMat);
    trunk.position.y = h * 0.5;
    trunk.rotation.z = ((seed % 7) - 3) * 0.025;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    group.add(trunk);

    // Tiered dark pine cones (distinct industrial northern forest conifer silhouette!)
    for (let t = 0; t < 3; t++) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.75 - t * 0.42, 2.5 - t * 0.3, 7), needleMat);
      cone.position.y = h * 0.55 + t * 1.45;
      cone.rotation.y = seed + t * 0.9;
      cone.castShadow = true;
      group.add(cone);
    }
    return group;
  }

  if (mapId === 'blood_asylum') {
    // Twisted pale bone-gray Victorian asylum courtyard dead oak (no green leaves!)
    const barkMat = new THREE.MeshStandardMaterial({
      map: tex.barkSet.map,
      normalMap: tex.barkSet.normalMap,
      roughnessMap: tex.barkSet.roughnessMap,
      color: 0x5c5356,
      roughness: 0.92,
    });

    const h = 4.6 + (seed % 4) * 0.7;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.44, h, 8), barkMat);
    trunk.position.y = h * 0.5;
    trunk.rotation.z = ((seed % 5) - 2) * 0.045;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    group.add(trunk);

    // Wide gnarled leafless skeletal oak branches reaching outward
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + seed * 0.55;
      const len = 2.1 + ((seed + i) % 3) * 0.65;
      const br = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.14, len, 6), barkMat);
      br.position.set(Math.cos(angle) * 0.95, h * 0.8 + (i % 2) * 0.45, Math.sin(angle) * 0.95);
      br.rotation.z = -Math.cos(angle) * 0.95;
      br.rotation.x = Math.sin(angle) * 0.95;
      br.castShadow = true;
      group.add(br);

      // Forked upper dead twig
      const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.05, 1.35, 5), barkMat);
      twig.position.set(Math.cos(angle) * 1.85, h * 0.96 + (i % 2) * 0.5, Math.sin(angle) * 1.85);
      twig.rotation.z = -Math.cos(angle + 0.5) * 0.55;
      twig.rotation.x = Math.sin(angle + 0.5) * 0.55;
      group.add(twig);
    }
    return group;
  }

  // MAP 3 — WHISPERING CATACOMBS: Gnarled swamp willow with hanging dark emerald moss curtains!
  const barkMat = new THREE.MeshStandardMaterial({
    map: tex.barkSet.map,
    normalMap: tex.barkSet.normalMap,
    roughnessMap: tex.barkSet.roughnessMap,
    color: 0x263128,
    roughness: 0.96,
  });
  const mossMat = new THREE.MeshStandardMaterial({
    color: 0x1b3b2a,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });

  const h = 5.2 + (seed % 5) * 0.75;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.48, h, 8), barkMat);
  trunk.position.y = h * 0.5;
  trunk.rotation.z = ((seed % 7) - 3) * 0.04;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  // Mossy buttress roots around base
  for (let r = 0; r < 4; r++) {
    const a = (r / 4) * Math.PI * 2 + seed;
    const rootMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 1.1, 5), barkMat);
    rootMesh.position.set(Math.cos(a) * 0.34, 0.36, Math.sin(a) * 0.34);
    rootMesh.rotation.z = -Math.cos(a) * 0.58;
    rootMesh.rotation.x = Math.sin(a) * 0.58;
    group.add(rootMesh);
  }

  // Drooping willow branches + feathered ragged hanging moss strands
  const vineTex = getCachedDecalTexture('moss_vine', 128, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    for (let strand = 0; strand < 7; strand++) {
      const sx = 18 + strand * 15;
      const len = s * (0.48 + ((strand * 37) % 10) * 0.05);
      ctx.strokeStyle = strand % 2 === 0 ? 'rgba(26, 58, 38, 0.92)' : 'rgba(18, 42, 28, 0.85)';
      ctx.lineWidth = 4 - (strand % 2);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      for (let y = 12; y <= len; y += 14) {
        const sway = Math.sin(y * 0.08 + strand) * 5;
        ctx.lineTo(sx + sway, y);
      }
      ctx.stroke();
      // Small leafy moss tufts along each vine
      for (let y = 10; y < len - 10; y += 16) {
        const sway = Math.sin(y * 0.08 + strand) * 5;
        ctx.fillStyle = 'rgba(30, 68, 44, 0.78)';
        ctx.beginPath();
        ctx.ellipse(sx + sway + (y % 2 === 0 ? 3 : -3), y, 5, 3, 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
  const vineMat = new THREE.MeshStandardMaterial({
    map: vineTex,
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });

  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + seed * 0.8;
    const br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.13, 2.6, 6), barkMat);
    br.position.set(Math.cos(angle) * 1.05, h * 0.84, Math.sin(angle) * 1.05);
    br.rotation.z = -Math.cos(angle) * 1.05;
    br.rotation.x = Math.sin(angle) * 1.05;
    br.castShadow = true;
    group.add(br);

    // Organic feathered moss curtain draping downward from branch tips
    const veil = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 2.2 + (i % 2) * 0.55), vineMat);
    veil.position.set(Math.cos(angle) * 1.85, h * 0.64, Math.sin(angle) * 1.85);
    veil.rotation.y = angle + Math.PI * 0.5;
    group.add(veil);
  }

  const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(2.1, 1), mossMat);
  canopy.position.y = h + 0.3;
  canopy.scale.set(1.25, 0.62, 1.25);
  canopy.castShadow = true;
  group.add(canopy);

  return group;
}

// =========================================================================
// 2. BIOME-SPECIFIC CRATE PROPS (exact w x h x d collider footprint!)
// =========================================================================
export function createBiomeCrateProp(
  mapId: MapId,
  w: number,
  h: number,
  d: number,
  index: number,
): THREE.Group {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  if (mapId === 'blackforge') {
    const steelMat = new THREE.MeshStandardMaterial({
      map: tex.metalSet.map,
      normalMap: tex.metalSet.normalMap,
      roughnessMap: tex.metalSet.roughnessMap,
      color: index % 2 === 0 ? 0x62707c : 0x7d4c3b,
      roughness: 0.68,
      metalness: 0.62,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x262a30,
      roughness: 0.55,
      metalness: 0.8,
    });
    const hazardMat = new THREE.MeshStandardMaterial({
      color: 0xd49b2a,
      roughness: 0.65,
      metalness: 0.25,
    });

    if (index % 3 === 0) {
      // Industrial Steel Ore Hopper with glowing charcoal coal pile on top
      const hopper = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, h * 0.78, d * 0.96), steelMat);
      hopper.position.y = h * 0.39;
      hopper.castShadow = true;
      hopper.receiveShadow = true;
      group.add(hopper);

      const rim = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, 0.14, d * 1.02), frameMat);
      rim.position.y = h * 0.78;
      group.add(rim);

      const coalMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.95 });
      const coal = new THREE.Mesh(new THREE.DodecahedronGeometry(Math.min(w, d) * 0.42, 0), coalMat);
      coal.scale.set(1.1, 0.55, 1.1);
      coal.position.y = h * 0.85;
      coal.castShadow = true;
      group.add(coal);
    } else {
      // Riveted Corrugated Shipping Container / Industrial Crate with Yellow Hazard Band
      const body = new THREE.Mesh(new THREE.BoxGeometry(w * 0.96, h * 0.96, d * 0.96), steelMat);
      body.position.y = h * 0.48;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      // Corner steel posts & hazard stripe
      const band = new THREE.Mesh(new THREE.BoxGeometry(w * 0.99, 0.16, d * 0.99), hazardMat);
      band.position.y = 0.28;
      group.add(band);

      const topFrame = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, d), frameMat);
      topFrame.position.y = h - 0.06;
      group.add(topFrame);
    }
    return group;
  }

  if (mapId === 'blood_asylum') {
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0x7b858a,
      roughness: 0.42,
      metalness: 0.78,
    });
    const mattressMat = new THREE.MeshStandardMaterial({
      color: 0xc2b8ad,
      roughness: 0.92,
    });
    const bloodSheetMat = new THREE.MeshStandardMaterial({
      color: 0x6b1d22,
      roughness: 0.88,
    });
    const cabinetMat = new THREE.MeshStandardMaterial({
      map: tex.metalSet.map,
      color: 0x8ea39f,
      roughness: 0.62,
      metalness: 0.42,
    });

    if (index % 2 === 0) {
      // Tall Steel Hospital Medicine / Patient File Cabinet + Stacked Storage Boxes
      const cab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, h * 0.94, d * 0.92), cabinetMat);
      cab.position.y = h * 0.47;
      cab.castShadow = true;
      cab.receiveShadow = true;
      group.add(cab);

      // Recessed dark steel drawer seams & chrome handles
      const seamMat = new THREE.MeshStandardMaterial({ color: 0x1e2526, roughness: 0.8 });
      for (let r = 0; r < 3; r++) {
        const y = 0.42 + r * ((h * 0.85) / 3);
        const seam = new THREE.Mesh(new THREE.BoxGeometry(w * 0.97, 0.04, d * 0.95), seamMat);
        seam.position.y = y;
        group.add(seam);
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, d * 0.98), chromeMat);
        handle.position.y = y + 0.14;
        group.add(handle);
      }

      // Red cross hospital emblem on front/back
      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.44, d * 0.97), bloodSheetMat);
      crossV.position.set(0, h * 0.68, 0);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.14, d * 0.97), bloodSheetMat);
      crossH.position.set(0, h * 0.68, 0);
      group.add(crossV, crossH);
    } else {
      // Stacked Rusted Iron Asylum Hospital Bed / Surgical Gurney Barricade
      const frame = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.12, d * 0.94), chromeMat);
      frame.position.y = 0.62;
      frame.castShadow = true;
      group.add(frame);

      // 4 tubular iron bed legs
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.45, 6), chromeMat);
          leg.position.set(sx * (w * 0.42), 0.725, sz * (d * 0.44));
          leg.castShadow = true;
          group.add(leg);
        }
      }

      // Headboard & footboard bars
      for (const sz of [-1, 1]) {
        const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, w * 0.86, 6), chromeMat);
        topRail.rotation.z = Math.PI * 0.5;
        topRail.position.set(0, 1.42, sz * (d * 0.44));
        group.add(topRail);
      }

      // Stained mattress + draped blood-darkened sheet + upturned second mattress on top for cover height
      const mattress = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.28, d * 0.88), mattressMat);
      mattress.position.y = 0.82;
      mattress.castShadow = true;
      mattress.receiveShadow = true;
      group.add(mattress);

      const stain = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 0.05, d * 0.6), bloodSheetMat);
      stain.position.set(0.06, 0.97, 0.05);
      group.add(stain);

      // Tilted iron divider frame on top so survivor sight-line cover matches h (~1.9m)
      const privacyScreen = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, h * 0.48, 0.14), cabinetMat);
      privacyScreen.position.set(0, 1.38, 0);
      privacyScreen.rotation.y = (index % 2 === 0 ? 1 : -1) * 0.2;
      privacyScreen.castShadow = true;
      group.add(privacyScreen);
    }
    return group;
  }

  // MAP 3 — WHISPERING CATACOMBS: Carved Mossy Gothic Stone Sarcophagus / Crypt Monument
  const stoneMat = new THREE.MeshStandardMaterial({
    map: tex.catacombStoneSet.map,
    normalMap: tex.catacombStoneSet.normalMap,
    roughnessMap: tex.catacombStoneSet.roughnessMap,
    color: 0xa6b5ab,
    roughness: 0.9,
  });
  const darkStoneMat = new THREE.MeshStandardMaterial({
    color: 0x3b4740,
    roughness: 0.94,
  });
  const candleGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffd27d,
    emissive: 0xff9a2e,
    emissiveIntensity: 2.0,
    roughness: 0.3,
  });

  // Stepped stone plinth base
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(w * 1.0, 0.28, d * 1.0), darkStoneMat);
  plinth.position.y = 0.14;
  plinth.receiveShadow = true;
  plinth.castShadow = true;
  group.add(plinth);

  if (index % 2 === 0) {
    // Gothic Stone Sarcophagus + Carved Pedestal Cross
    const tomb = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, h * 0.56, d * 0.88), stoneMat);
    tomb.position.y = 0.28 + h * 0.28;
    tomb.castShadow = true;
    tomb.receiveShadow = true;
    group.add(tomb);

    const lid = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.22, d * 0.94), darkStoneMat);
    lid.position.y = 0.28 + h * 0.58;
    lid.castShadow = true;
    group.add(lid);

    // Tall carved stone gravestone / cross rising from one end
    const crossPost = new THREE.Mesh(new THREE.BoxGeometry(0.24, h * 0.52, 0.22), stoneMat);
    crossPost.position.set(0, 0.28 + h * 0.78, -d * 0.22);
    crossPost.castShadow = true;
    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.2, 0.2), stoneMat);
    crossBar.position.set(0, 0.28 + h * 0.88, -d * 0.22);
    crossBar.castShadow = true;
    group.add(crossPost, crossBar);
  } else {
    // Tall Weathered Crypt Mausoleum Block with Gothic Cornice & Flickering Candles
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, h * 0.82, d * 0.86), stoneMat);
    shaft.position.y = 0.28 + h * 0.41;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    group.add(shaft);

    const cap = new THREE.Mesh(new THREE.ConeGeometry(Math.min(w, d) * 0.62, 0.58, 4), darkStoneMat);
    cap.rotation.y = Math.PI * 0.25;
    cap.position.y = 0.28 + h * 0.82 + 0.29;
    cap.castShadow = true;
    group.add(cap);
  }

  // Tiny warm memorial wax candle flame atop every other tomb
  if (index % 2 === 0) {
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.22, 6), new THREE.MeshStandardMaterial({ color: 0xd8cdb8, roughness: 0.85 }));
    candle.position.set(w * 0.22, 0.28 + h * 0.69 + 0.11, d * 0.22);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 6), candleGlowMat);
    flame.position.set(w * 0.22, 0.28 + h * 0.69 + 0.25, d * 0.22);
    group.add(candle, flame);
  }

  return group;
}

// =========================================================================
// 3. BIOME-SPECIFIC CYLINDER PROPS (exact r = 0.42m collider parity!)
// =========================================================================
export function createBiomeCylinderProp(mapId: MapId, index: number): THREE.Group {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  if (mapId === 'blackforge') {
    // Ribbed 55-gallon industrial rusted oil / slag drum
    const colors = [0x4c2b24, 0x2f373f, 0x5d4423];
    const drumMat = new THREE.MeshStandardMaterial({
      map: tex.ironSet.map,
      color: colors[index % colors.length],
      roughness: 0.64,
      metalness: 0.62,
    });
    const ribMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.5, metalness: 0.8 });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1.06, 12), drumMat);
    body.position.y = 0.53;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    for (const ry of [0.22, 0.53, 0.84, 1.04]) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(0.355, 0.022, 6, 14), ribMat);
      rib.rotation.x = Math.PI * 0.5;
      rib.position.y = ry;
      group.add(rib);
    }

    // Every 3rd drum glows with warm burning foundry embers inside!
    if (index % 3 === 0) {
      const emberMat = new THREE.MeshStandardMaterial({
        color: 0xff6e1a,
        emissive: 0xff4500,
        emissiveIntensity: 2.2,
        roughness: 0.3,
      });
      const coals = new THREE.Mesh(new THREE.CircleGeometry(0.31, 10), emberMat);
      coals.rotation.x = -Math.PI * 0.5;
      coals.position.y = 1.055;
      group.add(coals);
    }
    return group;
  }

  if (mapId === 'blood_asylum') {
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0x8d979c, roughness: 0.36, metalness: 0.85 });
    const bioMat = new THREE.MeshStandardMaterial({ color: 0x992424, roughness: 0.55, metalness: 0.25 });

    if (index % 2 === 0) {
      // Wheeled IV Drip Stand with Hanging Crimson Blood Bag
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.08, 8), chromeMat);
      base.position.y = 0.04;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 1.95, 8), chromeMat);
      pole.position.y = 1.0;
      pole.castShadow = true;
      const crossHook = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.03), chromeMat);
      crossHook.position.y = 1.94;
      const bag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.07), bioMat);
      bag.position.set(0.15, 1.72, 0);
      group.add(base, pole, crossHook, bag);
    } else {
      // Biohazard Medical Waste Drum + Chrome Lid
      const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.29, 0.96, 12), bioMat);
      bin.position.y = 0.48;
      bin.castShadow = true;
      bin.receiveShadow = true;
      const stripe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.326, 0.32, 0.16, 12),
        new THREE.MeshStandardMaterial({ color: 0xd9c7a8, roughness: 0.7 }),
      );
      stripe.position.y = 0.62;
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 12), chromeMat);
      lid.position.y = 0.98;
      group.add(bin, stripe, lid);
    }
    return group;
  }

  // MAP 3 — WHISPERING CATACOMBS: Tilted Carved Stone Tombstone / Celtic Cross / Stone Lantern!
  const stoneMat = new THREE.MeshStandardMaterial({
    map: tex.catacombStoneSet.map,
    normalMap: tex.catacombStoneSet.normalMap,
    color: 0x9aa89f,
    roughness: 0.92,
  });

  const tiltZ = ((index % 5) - 2) * 0.075;
  const rotY = (index * 1.15) % (Math.PI * 2);
  group.rotation.y = rotY;

  if (index % 3 === 0) {
    // Weathered Gothic Celtic Stone Cross Headstone
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.42), stoneMat);
    base.position.y = 0.11;
    base.castShadow = true;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.48, 0.18), stoneMat);
    post.position.y = 0.85;
    post.rotation.z = tiltZ;
    post.castShadow = true;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.22, 0.18), stoneMat);
    arm.position.y = 1.18;
    arm.rotation.z = tiltZ;
    arm.castShadow = true;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.045, 6, 12), stoneMat);
    ring.position.y = 1.18;
    group.add(base, post, arm, ring);
  } else if (index % 3 === 1) {
    // Tilted Arched Carved Stone Gravestone
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.18, 0.36), stoneMat);
    base.position.y = 0.09;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.05, 0.18), stoneMat);
    slab.position.y = 0.66;
    slab.rotation.z = tiltZ;
    slab.castShadow = true;
    const arch = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.18, 12), stoneMat);
    arch.rotation.x = Math.PI * 0.5;
    arch.position.y = 1.18;
    arch.rotation.z = tiltZ;
    arch.castShadow = true;
    group.add(base, slab, arch);
  } else {
    // Carved Stone Cemetery Lantern with Glowing Emerald Spirit Flame
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 1.15, 6), stoneMat);
    pillar.position.y = 0.575;
    pillar.castShadow = true;
    const glowMat = new THREE.MeshStandardMaterial({
      color: 0x6ee7b7,
      emissive: 0x10b981,
      emissiveIntensity: 2.2,
      roughness: 0.25,
    });
    const lanternCore = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.32, 6), glowMat);
    lanternCore.position.y = 1.3;
    const roofCap = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.34, 6), stoneMat);
    roofCap.position.y = 1.62;
    roofCap.castShadow = true;
    group.add(pillar, lanternCore, roofCap);
  }

  return group;
}

// =========================================================================
// 4. MONUMENTAL BIOME LANDMARKS, ARCHITECTURE, ROADS, PUDDLES & PERIMETERS
// =========================================================================
export function buildBiomeLandmarksAndTerrain(mapId: MapId, root: THREE.Group): void {
  if (mapId === 'blackforge') {
    buildBlackforgeLandmarks(root);
  } else if (mapId === 'blood_asylum') {
    buildCrimsonAsylumLandmarks(root);
  } else {
    buildWhisperingCatacombsLandmarks(root);
  }
}

function buildBlackforgeLandmarks(root: THREE.Group): void {
  const tex = TextureFactory.get();
  const half = GAME_CONFIG.MAP_HALF_SIZE;

  const ironMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    color: 0x3b4048,
    roughness: 0.62,
    metalness: 0.78,
  });
  const brickMat = new THREE.MeshStandardMaterial({
    map: tex.brickSet.map,
    normalMap: tex.brickSet.normalMap,
    color: 0x825e56,
    roughness: 0.9,
  });
  const metalRoofMat = new THREE.MeshStandardMaterial({
    map: tex.metalSet.map,
    normalMap: tex.metalSet.normalMap,
    color: 0x454f59,
    roughness: 0.72,
    metalness: 0.56,
  });
  const hazardYellowMat = new THREE.MeshStandardMaterial({
    color: 0xd99b26,
    roughness: 0.58,
    metalness: 0.35,
  });
  const moltenMat = new THREE.MeshStandardMaterial({
    color: 0xff7b1c,
    emissive: 0xff4500,
    emissiveIntensity: 2.8,
    roughness: 0.35,
  });

  // 1. Factory Asphalt Access Roads (North Gate -> Foundry -> South Gate)
  const roadMat = new THREE.MeshStandardMaterial({
    map: tex.roadAsphaltSet.map,
    normalMap: tex.roadAsphaltSet.normalMap,
    roughnessMap: tex.roadAsphaltSet.roughnessMap,
    roughness: 0.85,
  });
  const northRoad = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 33.5), roadMat);
  northRoad.rotation.x = -Math.PI * 0.5;
  northRoad.position.set(0, 0.022, -24.8);
  northRoad.receiveShadow = true;
  root.add(northRoad);

  const southRoad = new THREE.Mesh(new THREE.PlaneGeometry(5.8, 33.5), roadMat);
  southRoad.rotation.x = -Math.PI * 0.5;
  southRoad.position.set(0, 0.022, 24.8);
  southRoad.receiveShadow = true;
  root.add(southRoad);

  // Cross concrete apron pads to West Timber & East Coal yards
  const apronMat = new THREE.MeshStandardMaterial({
    map: tex.concreteSet.map,
    normalMap: tex.concreteSet.normalMap,
    color: 0x727880,
    roughness: 0.88,
  });
  for (const sx of [-19, 19]) {
    const spur = new THREE.Mesh(new THREE.PlaneGeometry(18, 4.4), apronMat);
    spur.rotation.x = -Math.PI * 0.5;
    spur.position.set(sx, 0.02, 0);
    spur.receiveShadow = true;
    root.add(spur);
  }

  // 2. Twin Towering 19m Brick & Iron Smokestacks rising cleanly from the two Foundry pillars!
  const stacks: Array<{ x: number; z: number; h: number }> = [
    { x: -2.1, z: -2.8, h: 19.0 },
    { x: 2.1, z: -2.8, h: 15.5 },
  ];
  for (const st of stacks) {
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.86, st.h - 3.4, 12), brickMat);
    chimney.position.set(st.x, 3.4 + (st.h - 3.4) * 0.5, st.z);
    chimney.castShadow = true;
    root.add(chimney);

    // Riveted iron bands up the smokestack
    for (let y = 5.0; y < st.h; y += 3.0) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.76 - (y / st.h) * 0.14, 0.08, 6, 14), ironMat);
      band.rotation.x = Math.PI * 0.5;
      band.position.set(st.x, y, st.z);
      root.add(band);
    }

    // Glowing molten furnace collar at chimney base
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.32, 12), moltenMat);
    collar.position.set(st.x, 3.55, st.z);
    root.add(collar);
  }

  // 3. Overhead Industrial Sawtooth Roof Trusses & Yellow Overhead Gantry Crane (y = 4.6..8.2)
  for (const rz of [-4, 0, 4]) {
    const slope = new THREE.Mesh(new THREE.BoxGeometry(20.4, 0.16, 4.2), metalRoofMat);
    slope.position.set(0, 5.85, rz);
    slope.rotation.x = 0.34;
    slope.castShadow = true;
    root.add(slope);
  }
  const craneGirder = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.58, 0.65), hazardYellowMat);
  craneGirder.position.set(0, 4.95, 2.2);
  craneGirder.castShadow = true;
  root.add(craneGirder);

  const hoistBox = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.85, 1.2), ironMat);
  hoistBox.position.set(-4.2, 4.45, 2.2);
  root.add(hoistBox);

  // 4. Glowing Molten Slag Pit Trenches under Iron Grates (flush walkable floor y = 0.068)
  for (const gz of [-5.4, 5.6]) {
    const lava = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 1.35), moltenMat);
    lava.rotation.x = -Math.PI * 0.5;
    lava.position.set(0, 0.065, gz);
    root.add(lava);

    // Iron floor grate bars over the glowing slag
    for (let gx = -3.4; gx <= 3.45; gx += 0.42) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.03, 1.45), ironMat);
      bar.position.set(gx, 0.082, gz);
      root.add(bar);
    }
    const slagLight = new THREE.PointLight(0xff6b24, 2.6, 13, 1.7);
    slagLight.position.set(0, 0.9, gz);
    root.add(slagLight);
  }

  // 4.5. Guiding Doorway Work-Lamps on Main Foundry East & West entrances (clear warm landmark in blue fog!)
  addGuidingDoorwayBeacon(root, -10.35, 3.65, 0, 0xffa852, -11.6, 0, 2.3, 18);
  addGuidingDoorwayBeacon(root, 10.35, 3.65, 0, 0xffa852, 11.6, 0, 2.3, 18);
  // Warm amber skylight glow bar under sawtooth trusses so Main Foundry interior reads cleanly
  const foundryRoofGlow = new THREE.PointLight(0xffb56b, 2.2, 22, 1.5);
  foundryRoofGlow.position.set(0, 4.1, 0);
  root.add(foundryRoofGlow);

  // 4.6. Angled Silver-Blue Moonlight Shafts illuminating main factory roads & outer loop crossroads!
  addMoonlitWalkwayShaft(root, 0, -23.5, 0xa8d0ff, 0.22, -0.2, 6.4, 0.075);
  addMoonlitWalkwayShaft(root, 0, 23.5, 0xa8d0ff, 0.22, -0.2, 6.4, 0.075);
  addMoonlitWalkwayShaft(root, -22, 0, 0x9ec8ff, 0.22, -0.2, 5.6, 0.065);
  addMoonlitWalkwayShaft(root, 22, 0, 0x9ec8ff, 0.22, -0.2, 5.6, 0.065);
  addMoonlitWalkwayShaft(root, -23, -22, 0x9ec8ff, 0.22, -0.2, 5.2, 0.06);

  // 5. Four Corner Industrial Floodlight Towers outside perimeter + Distant Smokestack Horizon
  const towerCorners: Array<[number, number]> = [
    [-half - 1.5, -half - 1.5],
    [half + 1.5, -half - 1.5],
    [-half - 1.5, half + 1.5],
    [half + 1.5, half + 1.5],
  ];
  const lampBulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe4b5,
    emissive: 0xffb347,
    emissiveIntensity: 2.2,
  });
  for (const [tx, tz] of towerCorners) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.34, 15.5, 6), ironMat);
    mast.position.set(tx, 7.75, tz);
    root.add(mast);
    const lampHead = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.45, 0.65), lampBulbMat);
    lampHead.position.set(tx, 15.4, tz);
    lampHead.lookAt(0, 0, 0);
    root.add(lampHead);
  }

  // Distant industrial smokestack silhouettes outside perimeter
  const horizonMat = new THREE.MeshStandardMaterial({ color: 0x10151d, roughness: 0.95 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    const dist = 54 + (i % 2) * 8;
    const hStack = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.4, 24 + (i % 3) * 5, 8), horizonMat);
    hStack.position.set(Math.cos(a) * dist, 12, Math.sin(a) * dist);
    root.add(hStack);
  }
}

function buildCrimsonAsylumLandmarks(root: THREE.Group): void {
  const tex = TextureFactory.get();
  const half = GAME_CONFIG.MAP_HALF_SIZE;

  const plasterMat = new THREE.MeshStandardMaterial({
    map: tex.asylumWallSet.map,
    normalMap: tex.asylumWallSet.normalMap,
    roughnessMap: tex.asylumWallSet.roughnessMap,
    color: 0xd6c6c8,
    roughness: 0.88,
  });
  const slateRoofMat = new THREE.MeshStandardMaterial({
    color: 0x221d24,
    roughness: 0.86,
    metalness: 0.18,
  });
  const ironFenceMat = new THREE.MeshStandardMaterial({
    color: 0x1d1c22,
    roughness: 0.55,
    metalness: 0.82,
  });
  const windowDarkMat = new THREE.MeshStandardMaterial({
    color: 0x0c0a0f,
    roughness: 0.3,
    metalness: 0.6,
  });
  const windowSickGlowMat = new THREE.MeshStandardMaterial({
    color: 0xa7f3d0,
    emissive: 0x34d399,
    emissiveIntensity: 1.4,
    roughness: 0.35,
  });
  const windowRedGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfca5a5,
    emissive: 0xdc2626,
    emissiveIntensity: 1.7,
    roughness: 0.35,
  });
  const redSignMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: 0x7f1d1d,
    emissiveIntensity: 1.1,
    roughness: 0.45,
  });

  // 1. Cracked Pale Stone Hospital Walkways (West Gate -> Main Ward -> East Gate + North/South spurs)
  const walkwayMat = new THREE.MeshStandardMaterial({
    map: tex.concreteSet.map,
    normalMap: tex.concreteSet.normalMap,
    color: 0xa3979b,
    roughness: 0.86,
  });
  for (const wx of [-26.5, 26.5]) {
    const path = new THREE.Mesh(new THREE.PlaneGeometry(31, 5.0), walkwayMat);
    path.rotation.x = -Math.PI * 0.5;
    path.position.set(wx, 0.022, 0);
    path.receiveShadow = true;
    root.add(path);
  }
  for (const wz of [-24.5, 24.5]) {
    const path = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 27), walkwayMat);
    path.rotation.x = -Math.PI * 0.5;
    path.position.set(0, 0.02, wz);
    path.receiveShadow = true;
    root.add(path);
  }

  // 2. Subtle Dried Blood Trail Decals on the Checkered Hospital Tiles
  const bloodDecalTex = getCachedDecalTexture('blood', 128, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const g = ctx.createRadialGradient(s * 0.5, s * 0.5, 4, s * 0.5, s * 0.5, s * 0.46);
    g.addColorStop(0, 'rgba(92, 10, 16, 0.82)');
    g.addColorStop(0.55, 'rgba(72, 12, 18, 0.45)');
    g.addColorStop(1, 'rgba(60, 8, 12, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(s * 0.5, s * 0.5, s * 0.44, s * 0.28, 0.25, 0, Math.PI * 2);
    ctx.fill();
  });
  const bloodDecalMat = new THREE.MeshBasicMaterial({
    map: bloodDecalTex,
    transparent: true,
    depthWrite: false,
  });
  const bloodSpots: Array<[number, number, number, number]> = [
    [0, -4.5, 3.6, 0.2],
    [5.2, 5.5, 3.0, 1.4],
    [-6.5, 4.2, 2.8, -0.6],
    [-28, 28, 3.4, 0.7],
    [27, -27, 3.2, -0.4],
  ];
  for (const [bx, bz, sc, rot] of bloodSpots) {
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(sc, sc), bloodDecalMat);
    decal.rotation.x = -Math.PI * 0.5;
    decal.rotation.z = rot;
    decal.position.set(bx, 0.072, bz);
    root.add(decal);
  }

  // 3. GRAND 2-STORY VICTORIAN MENTAL HOSPITAL UPPER FACADE + BARRED WINDOWS + CLOCK CUPOLA (y = 4.4..17.2m)
  const upperBandH = 4.0;
  const upperY = 4.4 + upperBandH * 0.5;
  // 4 upper-story walls resting atop Central Main Ward (22x22m)
  const northUpper = new THREE.Mesh(new THREE.BoxGeometry(22.4, upperBandH, 0.55), plasterMat);
  northUpper.position.set(0, upperY, -11);
  northUpper.castShadow = true;
  const southUpper = new THREE.Mesh(new THREE.BoxGeometry(22.4, upperBandH, 0.55), plasterMat);
  southUpper.position.set(0, upperY, 11);
  southUpper.castShadow = true;
  const westUpper = new THREE.Mesh(new THREE.BoxGeometry(0.55, upperBandH, 22.4), plasterMat);
  westUpper.position.set(-11, upperY, 0);
  westUpper.castShadow = true;
  const eastUpper = new THREE.Mesh(new THREE.BoxGeometry(0.55, upperBandH, 22.4), plasterMat);
  eastUpper.position.set(11, upperY, 0);
  eastUpper.castShadow = true;
  root.add(northUpper, southUpper, westUpper, eastUpper);

  // Horizontal cornice molding ledge separating 1st & 2nd stories
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(23.1, 0.32, 23.1), slateRoofMat);
  cornice.position.set(0, 4.48, 0);
  root.add(cornice);

  // 16 Recessed Second-Story Iron-Barred Asylum Patient Windows (4 per side)
  const winOffsets = [-7.2, -2.6, 2.6, 7.2];
  const buildBarredWindow = (x: number, z: number, rotY: number, glowIdx: number): void => {
    const wg = new THREE.Group();
    wg.position.set(x, upperY + 0.15, z);
    wg.rotation.y = rotY;
    const mat = glowIdx === 1 ? windowSickGlowMat : glowIdx === 2 ? windowRedGlowMat : windowDarkMat;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 2.25), mat);
    glass.position.z = 0.3;
    wg.add(glass);

    // 4 vertical iron asylum prison bars over each window
    for (const bx of [-0.62, -0.21, 0.21, 0.62]) {
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 2.32, 5), ironFenceMat);
      bar.position.set(bx, 0, 0.34);
      wg.add(bar);
    }
    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.18, 0.24), slateRoofMat);
    sill.position.set(0, -1.16, 0.34);
    wg.add(sill);
    root.add(wg);
  };
  winOffsets.forEach((off, idx) => {
    buildBarredWindow(off, -11, Math.PI, idx === 1 ? 1 : idx === 3 ? 2 : 0);
    buildBarredWindow(off, 11, 0, idx === 2 ? 2 : idx === 0 ? 1 : 0);
    buildBarredWindow(-11, off, -Math.PI * 0.5, idx === 1 ? 2 : 0);
    buildBarredWindow(11, off, Math.PI * 0.5, idx === 2 ? 1 : 0);
  });

  // Steep Mansard/Hip Dark Slate Hospital Roof + Central Clock/Bell Tower Cupola
  const roof = new THREE.Mesh(new THREE.ConeGeometry(16.2, 4.2, 4), slateRoofMat);
  roof.rotation.y = Math.PI * 0.25;
  roof.position.set(0, 10.5, 0);
  roof.castShadow = true;
  root.add(roof);

  // Iconic Asylum Clock/Bell Tower Cupola rising to 17.5m!
  const cupolaBase = new THREE.Mesh(new THREE.BoxGeometry(4.6, 3.6, 4.6), plasterMat);
  cupolaBase.position.set(0, 13.0, 0);
  cupolaBase.castShadow = true;
  root.add(cupolaBase);

  const clockGlowMat = new THREE.MeshStandardMaterial({
    color: 0xffe4e6,
    emissive: 0xf43f5e,
    emissiveIntensity: 1.6,
  });
  for (const [cx, cz, ry] of [
    [0, 2.34, 0],
    [0, -2.34, Math.PI],
    [2.34, 0, Math.PI * 0.5],
    [-2.34, 0, -Math.PI * 0.5],
  ] as Array<[number, number, number]>) {
    const face = new THREE.Mesh(new THREE.CircleGeometry(1.15, 14), clockGlowMat);
    face.position.set(cx, 13.2, cz);
    face.rotation.y = ry;
    root.add(face);
  }
  const cupolaSpire = new THREE.Mesh(new THREE.ConeGeometry(3.4, 3.6, 4), slateRoofMat);
  cupolaSpire.rotation.y = Math.PI * 0.25;
  cupolaSpire.position.set(0, 16.5, 0);
  root.add(cupolaSpire);

  // Red Medical Asylum Cross Emblems mounted over ALL 4 Main Ward Doors (West, East, North, South)!
  for (const sx of [-11.34, 11.34]) {
    const signBacking = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.35, 1.35), plasterMat);
    signBacking.position.set(sx, 4.75, 0);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.92, 0.28), redSignMat);
    crossV.position.set(sx, 4.75, 0);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.92), redSignMat);
    crossH.position.set(sx, 4.75, 0);
    root.add(signBacking, crossV, crossH);
  }
  for (const sz of [-11.34, 11.34]) {
    const signBacking = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.35, 0.14), plasterMat);
    signBacking.position.set(0, 4.75, sz);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.92, 0.22), redSignMat);
    crossV.position.set(0, 4.75, sz);
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.28, 0.22), redSignMat);
    crossH.position.set(0, 4.75, sz);
    root.add(signBacking, crossV, crossH);
  }

  // Hanging Flickering Fluorescent Tube Fixtures inside Main Ward corridors
  const fluorMat = new THREE.MeshStandardMaterial({
    color: 0xd1fae5,
    emissive: 0x6ee7b7,
    emissiveIntensity: 2.3,
  });
  for (const [fx, fz] of [
    [0, -6.2],
    [0, 6.2],
    [-6.2, 0],
    [6.2, 0],
    [-28, 28],
  ]) {
    const tube = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.26), fluorMat);
    tube.position.set(fx, 4.18, fz);
    root.add(tube);
  }

  // Guiding Entrance Transom Lights at ALL 4 Main Ward doors (pale cyan fluorescent spill onto hospital walkways!)
  addGuidingDoorwayBeacon(root, -11.3, 3.85, 0, 0x99f6e4, -12.6, 0, 2.2, 17);
  addGuidingDoorwayBeacon(root, 11.3, 3.85, 0, 0x99f6e4, 12.6, 0, 2.2, 17);
  addGuidingDoorwayBeacon(root, 0, 3.85, -11.3, 0x99f6e4, 0, -12.6, 2.2, 17);
  addGuidingDoorwayBeacon(root, 0, 3.85, 11.3, 0x99f6e4, 0, 12.6, 2.2, 17);
  // Crimson emergency beacon over SW Morgue doorway
  addGuidingDoorwayBeacon(root, -22.7, 3.45, 28, 0xf87171, -21.5, 28, 1.9, 15);

  // Cool Silver-Pale Moonlight Shafts on Asylum Walkways & Courtyards (high color contrast vs Red Blood/Scratch Marks!)
  addMoonlitWalkwayShaft(root, -25, 0, 0xcbd9eb, 0.24, 0.22, 6.2, 0.075);
  addMoonlitWalkwayShaft(root, 25, 0, 0xcbd9eb, 0.24, 0.22, 6.2, 0.075);
  addMoonlitWalkwayShaft(root, 0, -24, 0xcbd9eb, 0.24, 0.22, 5.8, 0.068);
  addMoonlitWalkwayShaft(root, 0, 24, 0xcbd9eb, 0.24, 0.22, 5.8, 0.068);
  addMoonlitWalkwayShaft(root, 27, -27, 0xd4e2f2, 0.24, 0.22, 5.2, 0.062);

  // 4. SW Morgue Pitched Hospital Roof & Chimney + NE Isolation Courtyard Overhead Cage Arches
  const morgueRoof = new THREE.Mesh(new THREE.ConeGeometry(7.8, 2.4, 4), slateRoofMat);
  morgueRoof.rotation.y = Math.PI * 0.25;
  morgueRoof.position.set(-28, 5.15, 28);
  morgueRoof.castShadow = true;
  root.add(morgueRoof);

  for (const cz of [-31, -27, -23]) {
    const archBar = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.16, 0.16), ironFenceMat);
    archBar.position.set(27, 4.1, cz);
    root.add(archBar);
  }

  // 5. Wrought-Iron Spiked Asylum Perimeter Fence Railings mounted atop all 4 outer walls (y = 4.6..5.7)
  const fenceY = GAME_CONFIG.WALL_HEIGHT + 0.65;
  const addFenceRun = (cx: number, cz: number, len: number, alongZ: boolean): void => {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(alongZ ? 0.12 : len, 0.1, alongZ ? len : 0.12),
      ironFenceMat,
    );
    rail.position.set(cx, fenceY + 0.45, cz);
    root.add(rail);
    const posts = Math.floor(len / 3.5);
    for (let i = 0; i <= posts; i++) {
      const offset = -len * 0.5 + (i / Math.max(1, posts)) * len;
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.3, 5), ironFenceMat);
      p.position.set(alongZ ? cx : cx + offset, fenceY, alongZ ? cz + offset : cz);
      root.add(p);
    }
  };
  addFenceRun(0, -half, GAME_CONFIG.MAP_SIZE, false);
  addFenceRun(0, half, GAME_CONFIG.MAP_SIZE, false);
  addFenceRun(-half, -22.5, 39, true);
  addFenceRun(-half, 22.5, 39, true);
  addFenceRun(half, -22.5, 39, true);
  addFenceRun(half, 22.5, 39, true);

  // Distant shadowed Hospital Annex silhouettes outside walls
  const wingMat = new THREE.MeshStandardMaterial({ color: 0x160d12, roughness: 0.94 });
  for (const [wx, wz, ww, wd, wh] of [
    [0, -58, 36, 12, 16],
    [0, 58, 34, 12, 15],
    [-58, -28, 14, 24, 14],
    [58, 28, 14, 24, 14],
  ]) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, wd), wingMat);
    wing.position.set(wx, wh * 0.5, wz);
    root.add(wing);
  }
}

function buildWhisperingCatacombsLandmarks(root: THREE.Group): void {
  const tex = TextureFactory.get();
  const half = GAME_CONFIG.MAP_HALF_SIZE;

  const stoneMat = new THREE.MeshStandardMaterial({
    map: tex.catacombStoneSet.map,
    normalMap: tex.catacombStoneSet.normalMap,
    roughnessMap: tex.catacombStoneSet.roughnessMap,
    color: 0x9aaea2,
    roughness: 0.9,
  });
  const slateMat = new THREE.MeshStandardMaterial({
    color: 0x1d2624,
    roughness: 0.88,
    metalness: 0.14,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x1a2220,
    roughness: 0.58,
    metalness: 0.78,
  });
  const emeraldFireMat = new THREE.MeshStandardMaterial({
    color: 0x6ee7b7,
    emissive: 0x10b981,
    emissiveIntensity: 2.8,
    roughness: 0.25,
  });

  // 1. Winding Ancient Cemetery Cobblestone Avenues (North Gate -> Chapel -> Ritual Plaza -> East Gate)
  const cobbleMat = new THREE.MeshStandardMaterial({
    map: tex.cobblePathSet.map,
    normalMap: tex.cobblePathSet.normalMap,
    roughnessMap: tex.cobblePathSet.roughnessMap,
    roughness: 0.88,
  });
  const northCobble = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 30), cobbleMat);
  northCobble.rotation.x = -Math.PI * 0.5;
  northCobble.position.set(0, 0.022, -26);
  northCobble.receiveShadow = true;
  root.add(northCobble);

  const eastWestCobble = new THREE.Mesh(new THREE.PlaneGeometry(48, 4.4), cobbleMat);
  eastWestCobble.rotation.x = -Math.PI * 0.5;
  eastWestCobble.position.set(17, 0.022, 0);
  eastWestCobble.receiveShadow = true;
  root.add(eastWestCobble);

  // 2. Reflective Murky Emerald Swamp Bog Puddles (feathered organic edge blending smoothly into graveyard soil!)
  const poolTex = getCachedDecalTexture('swamp_pool', 256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const c = s * 0.5;
    const grad = ctx.createRadialGradient(c, c, s * 0.08, c, c, s * 0.48);
    grad.addColorStop(0, 'rgba(10, 46, 38, 0.94)');
    grad.addColorStop(0.55, 'rgba(12, 38, 32, 0.82)');
    grad.addColorStop(0.8, 'rgba(18, 34, 26, 0.42)');
    grad.addColorStop(1, 'rgba(18, 30, 22, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(c, c, s * 0.48, 0, Math.PI * 2);
    ctx.fill();

    // Subtle murky water ripple arcs
    ctx.strokeStyle = 'rgba(110, 231, 183, 0.16)';
    ctx.lineWidth = 2;
    for (const r of [0.16, 0.28, 0.37]) {
      ctx.beginPath();
      ctx.arc(c + 4, c - 3, s * r, 0.3, Math.PI * 1.45);
      ctx.stroke();
    }
  });
  const swampWaterMat = new THREE.MeshStandardMaterial({
    map: poolTex,
    color: 0x164a3e,
    emissive: 0x063628,
    emissiveIntensity: 0.48,
    roughness: 0.14,
    metalness: 0.68,
    transparent: true,
    depthWrite: false,
  });
  const puddles: Array<[number, number, number, number, number]> = [
    [-26, -15, 5.4, 3.8, 0.3],
    [-27, 13, 6.0, 4.0, -0.4],
    [1, 16, 5.2, 3.6, 0.5],
    [22, 13, 5.2, 3.6, -0.25],
    [16, -15, 4.8, 3.4, 0.7],
    [-5, -18, 4.4, 3.2, -0.6],
    [31, -13, 4.6, 3.2, 0.2],
    [-12, 30, 5.6, 4.0, 0.35],
  ];
  for (const [px, pz, rx, rz, rot] of puddles) {
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(rx * 2, rz * 2), swampWaterMat);
    pool.rotation.x = -Math.PI * 0.5;
    pool.rotation.z = rot;
    pool.position.set(px, 0.026, pz);
    pool.receiveShadow = true;
    root.add(pool);
  }

  // 3. ICONIC GOTHIC RUINED CHAPEL at (-13, 0): Steep Pitched Roof + 19m Bell Tower Spire + Stained Glass!
  // Steep A-frame pitched roof slabs (y = 4.35..9.6)
  for (const side of [-1, 1]) {
    const roofSlope = new THREE.Mesh(new THREE.BoxGeometry(18.6, 0.28, 9.8), slateMat);
    roofSlope.position.set(-13, 6.75, side * 4.2);
    roofSlope.rotation.x = side * 0.56;
    roofSlope.castShadow = true;
    root.add(roofSlope);
  }
  // Gable end stone triangles (West & East ends of Chapel)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-8.1, 0);
  gableShape.lineTo(8.1, 0);
  gableShape.lineTo(0, 5.1);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 0.45, bevelEnabled: false });
  for (const gx of [-22.2, -4.25]) {
    const gable = new THREE.Mesh(gableGeo, stoneMat);
    gable.rotation.y = Math.PI * 0.5;
    gable.position.set(gx, 4.3, 0);
    gable.castShadow = true;
    root.add(gable);
  }

  // Glowing Gothic Stained-Glass Rose Windows mounted high on both East & West Chapel Gables!
  const stainedTex = getCachedDecalTexture('stained', 128, (ctx, s) => {
    const cx = s * 0.5;
    const cy = s * 0.5;
    const g = ctx.createRadialGradient(cx, cy, 4, cx, cy, s * 0.48);
    g.addColorStop(0, '#ddd6fe');
    g.addColorStop(0.35, '#8b5cf6');
    g.addColorStop(0.7, '#10b981');
    g.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 4;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(a) * s * 0.48, cy + Math.sin(a) * s * 0.48);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, s * 0.24, 0, Math.PI * 2);
    ctx.stroke();
  });
  const stainedMat = new THREE.MeshStandardMaterial({
    map: stainedTex,
    emissiveMap: stainedTex,
    emissive: 0xa78bfa,
    emissiveIntensity: 1.9,
    roughness: 0.2,
    side: THREE.DoubleSide,
  });
  for (const [rx, ry] of [
    [-3.72, Math.PI * 0.5],
    [-22.28, -Math.PI * 0.5],
  ]) {
    const rose = new THREE.Mesh(new THREE.CircleGeometry(1.75, 18), stainedMat);
    rose.position.set(rx, 6.45, 0);
    rose.rotation.y = ry;
    root.add(rose);
  }

  // Towering 19m Gothic Bell Tower / Steeple rising cleanly over West Chapel Wall (-21.2, 0)
  const tower = new THREE.Mesh(new THREE.BoxGeometry(3.8, 8.6, 3.8), stoneMat);
  tower.position.set(-21.2, 8.5, 0);
  tower.castShadow = true;
  root.add(tower);

  const spire = new THREE.Mesh(new THREE.ConeGeometry(2.9, 6.4, 4), slateMat);
  spire.rotation.y = Math.PI * 0.25;
  spire.position.set(-21.2, 16.0, 0);
  spire.castShadow = true;
  root.add(spire);

  // Dramatic Crooked Iron Cross crowning the 19.5m Gothic Bell Tower!
  const spireCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.2, 0.18), ironMat);
  spireCrossV.position.set(-21.2, 19.9, 0);
  spireCrossV.rotation.z = 0.09;
  const spireCrossH = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.18, 0.18), ironMat);
  spireCrossH.position.set(-21.2, 20.35, 0);
  spireCrossH.rotation.z = 0.09;
  root.add(spireCrossV, spireCrossH);

  // 4. ANCIENT RUNIC RITUAL CIRCLE + 4 BURNING EMERALD BRAZIER OBELISKS at Ritual Clearing (11, 0)!
  const runeTex = getCachedDecalTexture('rune', 256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const c = s * 0.5;
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(c, c, s * 0.45, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, s * 0.34, 0, Math.PI * 2);
    ctx.stroke();
    // 6-pointed occult star geometry inside circle
    for (let t = 0; t < 2; t++) {
      ctx.beginPath();
      for (let i = 0; i <= 3; i++) {
        const a = (i / 3) * Math.PI * 2 + t * Math.PI;
        const px = c + Math.cos(a) * s * 0.34;
        const py = c + Math.sin(a) * s * 0.34;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  });
  const runeCircle = new THREE.Mesh(
    new THREE.PlaneGeometry(10.6, 10.6),
    new THREE.MeshBasicMaterial({
      map: runeTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    }),
  );
  runeCircle.rotation.x = -Math.PI * 0.5;
  runeCircle.position.set(11, 0.075, 0);
  root.add(runeCircle);

  // Tapered Obelisk Caps + Burning Emerald Braziers atop the 4 existing Ritual Monoliths!
  for (const [mx, mz] of [
    [6, -6],
    [16, -6],
    [6, 6],
    [16, 6],
  ]) {
    const obeliskTip = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.2, 4), stoneMat);
    obeliskTip.rotation.y = Math.PI * 0.25;
    obeliskTip.position.set(mx, 4.5, mz);
    obeliskTip.castShadow = true;
    root.add(obeliskTip);

    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.32, 0.36, 8), ironMat);
    bowl.position.set(mx, 5.7, mz);
    const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), emeraldFireMat);
    flame.scale.set(0.85, 1.45, 0.85);
    flame.position.set(mx, 6.22, mz);
    root.add(bowl, flame);
  }

  // Guiding Chapel Entrance Lanterns (ghostly cathedral violet spill) + Ritual Clearing Emerald Beacon!
  addGuidingDoorwayBeacon(root, -3.65, 3.55, 0, 0xc4b5fd, -2.4, 0, 2.4, 18);
  addGuidingDoorwayBeacon(root, -22.35, 3.55, 0, 0xc4b5fd, -23.6, 0, 2.3, 18);
  addGuidingDoorwayBeacon(root, 11, 4.4, 0, 0x34d399, 11, 0, 2.2, 19);
  addGuidingDoorwayBeacon(root, 22.65, 3.4, 28, 0xfbbf24, 21.5, 28, 1.8, 15);

  // Pale Silver-Cyan Moonlight Shafts lighting the Cobblestone Cemetery Avenues & Graveyard Loop Clearings!
  addMoonlitWalkwayShaft(root, 0, -24, 0xb8ebe0, 0.25, -0.1, 6.2, 0.075);
  addMoonlitWalkwayShaft(root, 2, 0, 0xb8ebe0, 0.25, -0.1, 5.6, 0.07);
  addMoonlitWalkwayShaft(root, 27, 0, 0xb8ebe0, 0.25, -0.1, 6.0, 0.072);
  addMoonlitWalkwayShaft(root, -27, 25, 0xb8ebe0, 0.25, -0.1, 5.0, 0.06);
  addMoonlitWalkwayShaft(root, -27, -25, 0xb8ebe0, 0.25, -0.1, 5.0, 0.06);

  // 5. SE Bone Shack Pitched Mossy Roof
  const shackRoof = new THREE.Mesh(new THREE.ConeGeometry(7.7, 2.6, 4), slateMat);
  shackRoof.rotation.y = Math.PI * 0.25;
  shackRoof.position.set(28, 5.2, 28);
  shackRoof.castShadow = true;
  root.add(shackRoof);

  // 6. Cemetery Perimeter Gothic Iron Spear Fence & Mossy Crypt Corner Pillars
  const fenceY = GAME_CONFIG.WALL_HEIGHT + 0.65;
  for (let i = -38; i <= 38; i += 6) {
    for (const edge of [-half, half]) {
      // Skip open North gate (z=-half, x near 0) and East gate (x=half, z near 0)
      if (!(edge === -half && Math.abs(i) < 4)) {
        const spearN = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.35, 5), ironMat);
        spearN.position.set(i, fenceY, edge);
        root.add(spearN);
      }
      if (!(edge === half && Math.abs(i) < 4)) {
        const spearE = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.35, 5), ironMat);
        spearE.position.set(edge, fenceY, i);
        root.add(spearE);
      }
    }
  }

  // Decorative non-blocking tilted tombstone rows nestled right along outer perimeter border (clear of all paths)
  for (let i = -34; i <= 34; i += 5.5) {
    if (Math.abs(i) < 5) continue;
    const miniGraveS = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.95, 0.16), stoneMat);
    miniGraveS.position.set(i, 0.45, half - 1.15);
    miniGraveS.rotation.z = ((Math.abs(i) % 3) - 1) * 0.12;
    root.add(miniGraveS);

    const miniGraveW = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.95, 0.58), stoneMat);
    miniGraveW.position.set(-half + 1.15, 0.45, i);
    miniGraveW.rotation.x = ((Math.abs(i) % 3) - 1) * 0.12;
    root.add(miniGraveW);
  }
}
