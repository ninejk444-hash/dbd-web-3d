import * as THREE from 'three';
import type { KillerId } from '../core/GameConfig';

export type HandPose = 'relaxed' | 'grip' | 'claw';
export type FootStyle = 'boot' | 'sneaker' | 'barefoot';

/**
 * Generates an anatomically contoured limb segment (bicep, tapered forearm, muscular thigh, or sculpted calf)
 * using LatheGeometry wound strictly BOTTOM-TO-TOP (increasing Y) so Three.js face normals always point OUTWARD!
 * Origin sits at the TOP joint (y = 0) and extends downward to y = -length.
 */
export function createAnatomicalLimbMesh(
  length: number,
  profile: ReadonlyArray<readonly [number, number]>, // [t in 0..1 from top to bottom, radius]
  material: THREE.Material,
  radialSegments = 14,
  scaleX = 1,
  scaleZ = 1,
): THREE.Mesh {
  // Reverse profile so Y strictly increases from -length (bottom) -> 0 (top) for OUTWARD normals!
  const sorted = [...profile].sort((a, b) => b[0] - a[0]);
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, -sorted[0][0] * length),
    ...sorted.map(([t, r]) => new THREE.Vector2(Math.max(0.003, r), -t * length)),
    new THREE.Vector2(0.001, -sorted[sorted.length - 1][0] * length),
  ];
  const geo = new THREE.LatheGeometry(pts, radialSegments);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.scale.set(scaleX, 1, scaleZ);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Generates an anatomically tapered torso core (waist -> ribcage -> broad chest -> shoulder shelf)
 * extending upward from y = 0 to y = height (strictly increasing Y for OUTWARD normals + capped ends!).
 */
export function createAnatomicalTorsoMesh(
  height: number,
  profile: ReadonlyArray<readonly [number, number]>, // [t in 0..1 from waist to collarbone, radius]
  material: THREE.Material,
  scaleX = 1.15,
  scaleZ = 0.78,
  radialSegments = 18,
): THREE.Mesh {
  const sorted = [...profile].sort((a, b) => a[0] - b[0]);
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.001, sorted[0][0] * height),
    ...sorted.map(([t, r]) => new THREE.Vector2(Math.max(0.004, r), t * height)),
    new THREE.Vector2(0.001, sorted[sorted.length - 1][0] * height),
  ];
  const geo = new THREE.LatheGeometry(pts, radialSegments);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.scale.set(scaleX, 1, scaleZ);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds a single unified, organically contoured Human Head mesh (chin -> jawline -> cheeks ->
 * temples -> forehead -> skull crown) using smooth bottom-to-top LatheGeometry — zero puffy sphere seams!
 */
export function createSculptedHumanHeadMesh(
  height: number,
  material: THREE.Material,
  scaleX = 0.9,
  scaleZ = 1.0,
): THREE.Mesh {
  const profile: ReadonlyArray<readonly [number, number]> = [
    [0.0, 0.001],   // Chin bottom apex
    [0.04, 0.044],  // Rounded chin
    [0.14, 0.068],  // Tapered jawline
    [0.3, 0.088],   // Lower cheek / jaw angle
    [0.48, 0.098],  // Cheekbone fullness
    [0.64, 0.102],  // Eye / temple width
    [0.78, 0.103],  // Forehead / upper cranium
    [0.9, 0.088],   // Upper skull curve
    [0.97, 0.052],  // Crown
    [1.0, 0.001],   // Top apex
  ];
  const pts = profile.map(([t, r]) => new THREE.Vector2(r, t * height));
  const geo = new THREE.LatheGeometry(pts, 20);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.scale.set(scaleX, 1, scaleZ);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Builds a clearly sculpted 5-fingered Human / Killer Hand:
 * - Tapered wrist + optional sleeve/glove cuff
 * - Contoured Palm (metacarpus) + inner thenar thumb-muscle pad + 4 dorsal knuckle bumps
 * - Opposable 2-segment Thumb angled naturally toward medial/grip side
 * - 4 distinct 2-segment Fingers (Index, Middle, Ring, Pinky) with authentic human length & curl
 * - Fingernails / claws + optional fingerless leather glove!
 *
 * Coordinate convention matches ArticulatedCharacterRig:
 * Origin (0,0,0) = Wrist joint; hand extends along -Y;
 * Thumb sits on front-medial (+Z, -side*X); Palm faces inward (-side*X).
 */
export function buildSculptedHand(opts: {
  side: -1 | 1;
  skinMat: THREE.Material;
  gloveMat?: THREE.Material;
  nailMat?: THREE.Material;
  cuffMat?: THREE.Material;
  scale?: number;
  pose?: HandPose;
  fingerless?: boolean;
  elongated?: boolean;
}): THREE.Group {
  const {
    side,
    skinMat,
    gloveMat,
    nailMat,
    cuffMat,
    scale = 1,
    pose = 'relaxed',
    fingerless = false,
    elongated = false,
  } = opts;

  const group = new THREE.Group();
  const palmMat = gloveMat ?? skinMat;
  const fingerProxMat = gloveMat && !fingerless ? gloveMat : skinMat;
  const fingerTipMat = gloveMat && !fingerless ? gloveMat : skinMat;
  const tipAccentMat =
    nailMat ??
    new THREE.MeshStandardMaterial({
      color: elongated ? 0x1a1515 : 0xdcb9a4,
      roughness: 0.42,
      metalness: elongated ? 0.12 : 0.04,
    });

  // 1. Wrist bone & optional cuff
  const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.029, 0.032, 10), palmMat);
  wrist.scale.set(0.84, 1, 1.15);
  wrist.position.set(0, -0.008, 0);
  wrist.castShadow = true;
  group.add(wrist);

  if (cuffMat) {
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.032, 0.026, 10), cuffMat);
    cuff.scale.set(0.88, 1, 1.14);
    cuff.position.set(0, 0.012, 0);
    group.add(cuff);
  }

  // 2. Sculpted Palm (flat metacarpus + inner thumb pad + dorsal tendon fullness)
  const palmH = elongated ? 0.095 : 0.082;
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.028, palmH, 0.076), palmMat);
  palm.position.set(0, -0.022 - palmH * 0.5, 0.002);
  palm.castShadow = true;
  group.add(palm);

  // Soften palm edges with rounded side/back bevel
  const palmRound = new THREE.Mesh(new THREE.SphereGeometry(0.041, 10, 8), palmMat);
  palmRound.scale.set(0.45, elongated ? 1.25 : 1.05, 1.0);
  palmRound.position.set(side * 0.003, -0.022 - palmH * 0.48, 0.002);
  group.add(palmRound);

  // Thenar eminence (fleshy muscle pad at base of thumb on inner palm)
  const thenar = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), palmMat);
  thenar.scale.set(0.85, 1.25, 1.05);
  thenar.position.set(-side * 0.011, -0.048, 0.026);
  group.add(thenar);

  // 3. Opposable 2-Segment Thumb (angled forward +Z and inward -side*X!)
  const thumbBase = new THREE.Group();
  thumbBase.position.set(-side * 0.012, -0.044, 0.038);
  const thumbCurlX = pose === 'grip' ? -0.52 : pose === 'claw' ? -0.35 : -0.25;
  const thumbCurlZ = pose === 'grip' ? -side * 0.58 : pose === 'claw' ? -side * 0.34 : -side * 0.28;
  thumbBase.rotation.set(thumbCurlX, side * 0.25, thumbCurlZ);
  group.add(thumbBase);

  const thumbLen1 = elongated ? 0.044 : 0.036;
  const thumbProx = new THREE.Mesh(new THREE.CapsuleGeometry(0.0115, thumbLen1 * 0.55, 4, 8), fingerProxMat);
  thumbProx.position.set(0, -thumbLen1 * 0.5, 0);
  thumbProx.castShadow = true;
  thumbBase.add(thumbProx);

  const thumbDistalGrp = new THREE.Group();
  thumbDistalGrp.position.set(0, -thumbLen1, 0);
  thumbDistalGrp.rotation.z = pose === 'grip' ? -side * 0.65 : -side * 0.32;
  thumbBase.add(thumbDistalGrp);

  const thumbLen2 = elongated ? 0.036 : 0.029;
  const thumbDist = new THREE.Mesh(new THREE.CapsuleGeometry(0.0098, thumbLen2 * 0.52, 4, 8), fingerTipMat);
  thumbDist.position.set(0, -thumbLen2 * 0.5, 0);
  thumbDistalGrp.add(thumbDist);

  const thumbNail = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.014, 0.011), tipAccentMat);
  thumbNail.position.set(side * 0.007, -thumbLen2 * 0.72, 0.002);
  thumbDistalGrp.add(thumbNail);

  // 4. Four Articulated Fingers (Index, Middle, Ring, Pinky)
  const fingerSpecs = [
    { z: 0.028, len: 0.072, r: 0.0095, spreadX: -0.09 },  // Index
    { z: 0.009, len: 0.082, r: 0.0098, spreadX: -0.02 },  // Middle (longest)
    { z: -0.01, len: 0.074, r: 0.0092, spreadX: 0.04 },   // Ring
    { z: -0.028, len: 0.058, r: 0.0078, spreadX: 0.11 },  // Pinky
  ];

  const knuckleY = -0.022 - palmH;
  for (let i = 0; i < fingerSpecs.length; i++) {
    const f = fingerSpecs[i];
    const lenScale = elongated ? 1.28 : 1.0;
    const proxLen = f.len * 0.54 * lenScale;
    const distLen = f.len * 0.46 * lenScale;

    // Distinct MCP Knuckle bump on dorsal ridge!
    const knuckle = new THREE.Mesh(new THREE.SphereGeometry(f.r * 1.18, 7, 6), palmMat);
    knuckle.position.set(side * 0.005, knuckleY + 0.004, f.z);
    group.add(knuckle);

    const fingerRoot = new THREE.Group();
    fingerRoot.position.set(0, knuckleY, f.z);
    const curl1 =
      pose === 'grip'
        ? -side * (0.82 + i * 0.05)
        : pose === 'claw'
          ? -side * (0.48 + i * 0.08)
          : -side * (0.22 + i * 0.05);
    fingerRoot.rotation.set(f.spreadX * (pose === 'claw' ? 1.8 : 0.7), 0, curl1);
    group.add(fingerRoot);

    const prox = new THREE.Mesh(new THREE.CapsuleGeometry(f.r, proxLen * 0.58, 4, 7), fingerProxMat);
    prox.position.set(0, -proxLen * 0.5, 0);
    prox.castShadow = true;
    fingerRoot.add(prox);

    const midJoint = new THREE.Group();
    midJoint.position.set(0, -proxLen, 0);
    const curl2 =
      pose === 'grip'
        ? -side * 1.12
        : pose === 'claw'
          ? -side * 0.92
          : -side * (0.28 + i * 0.05);
    midJoint.rotation.z = curl2;
    fingerRoot.add(midJoint);

    const pipBump = new THREE.Mesh(new THREE.SphereGeometry(f.r * 0.96, 6, 6), fingerTipMat);
    midJoint.add(pipBump);

    const dist = new THREE.Mesh(new THREE.CapsuleGeometry(f.r * 0.84, distLen * 0.55, 4, 7), fingerTipMat);
    dist.position.set(0, -distLen * 0.5, 0);
    dist.castShadow = true;
    midJoint.add(dist);

    if (elongated) {
      // Sharp skeletal / witchy claw tip for Wraith & Nurse
      const claw = new THREE.Mesh(new THREE.ConeGeometry(f.r * 0.65, 0.022, 5), tipAccentMat);
      claw.rotation.z = Math.PI;
      claw.position.set(0, -distLen - 0.006, 0);
      midJoint.add(claw);
    } else if (!gloveMat || fingerless) {
      const nail = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.011, f.r * 1.2), tipAccentMat);
      nail.position.set(side * (f.r * 0.65), -distLen * 0.74, 0);
      midJoint.add(nail);
    }
  }

  group.scale.setScalar(scale);
  return group;
}

/**
 * Builds an unmistakably sculpted Anatomical Foot or Detailed Boot/Sneaker!
 * - 'boot' / 'sneaker': Ankle cuff, ankle bones, thick lugged rubber sole with distinct heel block + arch cutout,
 *   sloped tongue with cross-laces, and anatomically asymmetric toe box + reinforced toe cap!
 * - 'barefoot': Sculpted heel, arched midfoot, ball of foot, Achilles ridge, and 5 distinct graduated toes!
 *
 * Local origin (0,0,0) = Ankle joint; bottom of sole/foot aligns cleanly to `soleBottomY`.
 */
export function buildSculptedFoot(opts: {
  side: -1 | 1;
  style: FootStyle;
  upperMat: THREE.Material;
  soleMat?: THREE.Material;
  accentMat?: THREE.Material;
  scale?: number;
  soleBottomY?: number;
}): THREE.Group {
  const { side, style, upperMat, soleMat, accentMat, scale = 1, soleBottomY = -0.05 } = opts;
  const group = new THREE.Group();
  const footContent = new THREE.Group();
  footContent.scale.setScalar(scale);

  const rubberMat =
    soleMat ?? new THREE.MeshStandardMaterial({ color: 0x101012, roughness: 0.92, metalness: 0.05 });
  const detailMat =
    accentMat ?? new THREE.MeshStandardMaterial({ color: 0x463d35, roughness: 0.72, metalness: 0.25 });

  if (style === 'barefoot') {
    // 1. Ankle joint & Achilles tendon ridge
    const ankle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.039, 0.05, 10), upperMat);
    ankle.position.set(0, 0.015, -0.005);
    footContent.add(ankle);

    for (const mx of [-0.032, 0.032]) {
      const malleolus = new THREE.Mesh(new THREE.SphereGeometry(0.014, 7, 6), upperMat);
      malleolus.position.set(mx, 0.005, -0.008);
      footContent.add(malleolus);
    }

    // 2. Sculpted Heel + Arched Midfoot + Forefoot Ball
    const heel = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 8), upperMat);
    heel.scale.set(0.92, 0.85, 1.1);
    heel.position.set(0, -0.024, -0.022);
    heel.castShadow = true;
    footContent.add(heel);

    const arch = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.04, 0.115), upperMat);
    arch.position.set(0, -0.02, 0.045);
    arch.rotation.x = 0.16;
    arch.castShadow = true;
    footContent.add(arch);

    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.044, 10, 8), upperMat);
    ball.scale.set(1.02, 0.56, 1.05);
    ball.position.set(-side * 0.004, -0.031, 0.105);
    ball.castShadow = true;
    footContent.add(ball);

    // 3. Five Distinct Sculpted Toes (Hallux big toe on medial side -side*X!)
    const toeSpecs = [
      { medialOff: -0.026, z: 0.15, len: 0.04, r: 0.0125 },   // Big toe (Hallux)
      { medialOff: -0.008, z: 0.153, len: 0.036, r: 0.0095 }, // 2nd toe
      { medialOff: 0.008, z: 0.148, len: 0.032, r: 0.0088 },  // 3rd toe
      { medialOff: 0.022, z: 0.14, len: 0.027, r: 0.008 },    // 4th toe
      { medialOff: 0.034, z: 0.13, len: 0.022, r: 0.0072 },   // Pinky toe
    ];
    for (const t of toeSpecs) {
      const toe = new THREE.Mesh(new THREE.CapsuleGeometry(t.r, t.len * 0.55, 4, 7), upperMat);
      toe.rotation.x = Math.PI * 0.52;
      toe.position.set(side * t.medialOff, -0.035, t.z);
      toe.castShadow = true;
      footContent.add(toe);

      const toenail = new THREE.Mesh(new THREE.BoxGeometry(t.r * 1.1, 0.004, t.r * 1.1), detailMat);
      toenail.position.set(side * t.medialOff, -0.035 + t.r * 0.85, t.z + t.len * 0.25);
      footContent.add(toenail);
    }

    // Align bottom of bare foot (~ -0.048 * scale) precisely to soleBottomY
    footContent.position.y = soleBottomY + 0.048 * scale;
    group.add(footContent);
    return group;
  }

  // === DETAILED COMBAT / WORK BOOT OR SURVIVOR SNEAKER ===
  const isBoot = style === 'boot';

  // 1. Ankle collar cuff (taller laced shaft for work/combat boots, low padded collar for sneakers)
  const collarH = isBoot ? 0.095 : 0.048;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.055, collarH, 12), upperMat);
  collar.scale.set(0.95, 1, 1.08);
  collar.position.set(0, collarH * 0.5 - 0.015, -0.008);
  collar.castShadow = true;
  footContent.add(collar);

  const cuffPad = new THREE.Mesh(new THREE.TorusGeometry(0.051, 0.011, 6, 12), detailMat);
  cuffPad.rotation.x = Math.PI / 2;
  cuffPad.position.set(0, collarH - 0.016, -0.008);
  footContent.add(cuffPad);

  // 2. Sculpted Heel Counter Cup
  const heelCup = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.068, 0.076), upperMat);
  heelCup.position.set(0, -0.008, -0.022);
  heelCup.castShadow = true;
  footContent.add(heelCup);

  const heelRound = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.047, 0.068, 10), upperMat);
  heelRound.position.set(0, -0.008, -0.044);
  footContent.add(heelRound);

  // 3. Contoured Instep / Vamp & Tongue with Cross-Laces
  const vamp = new THREE.Mesh(new THREE.BoxGeometry(0.094, 0.056, 0.135), upperMat);
  vamp.position.set(0, -0.013, 0.055);
  vamp.rotation.x = 0.19;
  vamp.castShadow = true;
  footContent.add(vamp);

  // 3 Cross-Laces across the instep/tongue so shoes look unmistakably like real boots/sneakers!
  for (let i = 0; i < 3; i++) {
    const lace = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.008, 0.011), detailMat);
    lace.position.set(0, 0.022 - i * 0.012, 0.036 + i * 0.026);
    lace.rotation.x = 0.3;
    footContent.add(lace);
  }

  // 4. Anatomically Asymmetric Rounded Toe Box (+ reinforced cap on heavy boots)
  const toeBox = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), upperMat);
  toeBox.scale.set(0.98, 0.64, 1.32);
  toeBox.position.set(-side * 0.005, -0.025, 0.136);
  toeBox.castShadow = true;
  footContent.add(toeBox);

  if (isBoot) {
    const toeCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.053, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
      detailMat,
    );
    toeCap.scale.set(0.95, 0.56, 0.85);
    toeCap.rotation.x = Math.PI * 0.44;
    toeCap.position.set(-side * 0.005, -0.026, 0.158);
    footContent.add(toeCap);
  }

  // 5. Distinct Thick Outsole: Raised Heel Block + Arch Cutout + Front Lugged Tread Sole!
  const heelSole = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.024, 0.088), rubberMat);
  heelSole.position.set(0, -0.048, -0.024);
  heelSole.castShadow = true;
  footContent.add(heelSole);

  const archBridge = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.012, 0.062), rubberMat);
  archBridge.position.set(0, -0.042, 0.042);
  footContent.add(archBridge);

  const frontSole = new THREE.Mesh(new THREE.BoxGeometry(0.104, 0.02, 0.135), rubberMat);
  frontSole.position.set(-side * 0.004, -0.049, 0.125);
  frontSole.castShadow = true;
  footContent.add(frontSole);

  // Rounded front rubber bumper lip
  const frontTipSole = new THREE.Mesh(new THREE.CylinderGeometry(0.051, 0.052, 0.02, 10), rubberMat);
  frontTipSole.scale.set(1.0, 1, 0.72);
  frontTipSole.position.set(-side * 0.005, -0.049, 0.184);
  footContent.add(frontTipSole);

  // Align exact sole bottom (-0.060 * scale) to soleBottomY so every boot plants cleanly on y = 0!
  footContent.position.y = soleBottomY + 0.06 * scale;
  group.add(footContent);
  return group;
}

/**
 * Adds a real sculpted human eye pair (recessed shadow socket, white sclera, colored iris, black pupil,
 * specular glint, upper & lower eyelids, and sculpted eyebrows) onto any head group!
 */
export function addSculptedEyePair(
  head: THREE.Group,
  opts: {
    skinMat: THREE.Material;
    browMat: THREE.Material;
    irisColor?: number;
    eyeX?: number;
    eyeY?: number;
    eyeZ?: number;
    eyeRadius?: number;
    angryTilt?: number;
    asymmetricDroopRight?: boolean;
  },
): void {
  const {
    skinMat,
    browMat,
    irisColor = 0x3b5368,
    eyeX = 0.036,
    eyeY = 0.11,
    eyeZ = 0.095,
    eyeRadius = 0.0145,
    angryTilt = 0.14,
    asymmetricDroopRight = false,
  } = opts;

  const socketMat = new THREE.MeshStandardMaterial({ color: 0x1b1210, roughness: 0.92 });
  const scleraMat = new THREE.MeshStandardMaterial({ color: 0xeae5dc, roughness: 0.28, metalness: 0.04 });
  const cloudyScleraMat = new THREE.MeshStandardMaterial({ color: 0xc2c6bc, roughness: 0.45 });
  const irisMat = new THREE.MeshStandardMaterial({ color: irisColor, roughness: 0.22 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x070709, roughness: 0.15 });
  const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  for (const side of [-1, 1] as const) {
    const isDroop = asymmetricDroopRight && side === 1;
    const x = side * eyeX;
    const y = eyeY + (isDroop ? -0.015 : 0);
    const z = eyeZ;
    const r = eyeRadius * (isDroop ? 1.18 : 1.0);

    // Dark eye socket shadow cup
    const socket = new THREE.Mesh(new THREE.SphereGeometry(r * 1.38, 10, 8), socketMat);
    socket.scale.set(1.25, 0.85, 0.55);
    socket.position.set(x, y, z - 0.004);
    head.add(socket);

    // White Sclera Eyeball
    const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 10), isDroop ? cloudyScleraMat : scleraMat);
    ball.position.set(x, y, z + 0.001);
    head.add(ball);

    // Colored Iris disc
    const iris = new THREE.Mesh(new THREE.CircleGeometry(r * 0.56, 10), irisMat);
    iris.position.set(x, y, z + r + 0.0015);
    head.add(iris);

    // Black Pupil
    const pupil = new THREE.Mesh(new THREE.CircleGeometry(r * 0.28, 8), pupilMat);
    pupil.position.set(x, y, z + r + 0.0022);
    head.add(pupil);

    // Crisp Specular Catchlight dot (instantly brings eyes to life!)
    const glint = new THREE.Mesh(new THREE.CircleGeometry(r * 0.11, 6), glintMat);
    glint.position.set(x + r * 0.2, y + r * 0.2, z + r + 0.0028);
    head.add(glint);

    // Upper & Lower Eyelid rims
    const upperLid = new THREE.Mesh(new THREE.BoxGeometry(r * 2.4, r * 0.45, r * 1.1), skinMat);
    upperLid.position.set(x, y + r * 0.88, z + 0.004);
    upperLid.rotation.z = side * (isDroop ? 0.28 : angryTilt * 0.4);
    head.add(upperLid);

    const lowerLid = new THREE.Mesh(new THREE.BoxGeometry(r * 2.1, r * 0.28, r * 0.9), skinMat);
    lowerLid.position.set(x, y - r * 0.85, z + 0.002);
    head.add(lowerLid);

    // Sculpted Eyebrow
    const brow = new THREE.Mesh(new THREE.BoxGeometry(r * 2.75, r * 0.44, r * 0.72), browMat);
    brow.position.set(x, y + r * 1.65, z + 0.01);
    brow.rotation.z = side * (isDroop ? 0.34 : angryTilt);
    brow.rotation.y = -side * 0.18;
    head.add(brow);
  }
}

/**
 * Adds a sculpted human nose (bridge + tip + left/right nostrils) + sculpted upper/lower lips + ears!
 */
export function addHumanFacialFeatures(
  head: THREE.Group,
  opts: {
    skinMat: THREE.Material;
    lipMat?: THREE.Material;
    scale?: number;
    crookedNose?: boolean;
    snarlingMouth?: boolean;
    teethMat?: THREE.Material;
  },
): void {
  const { skinMat, scale = 1, crookedNose = false, snarlingMouth = false, teethMat } = opts;
  const lipColor =
    opts.lipMat ?? new THREE.MeshStandardMaterial({ color: 0x9b5d56, roughness: 0.52, metalness: 0.05 });
  const darkMouthMat = new THREE.MeshStandardMaterial({ color: 0x260f10, roughness: 0.85 });
  const nostrilMat = new THREE.MeshStandardMaterial({ color: 0x3b221c, roughness: 0.9 });

  const feat = new THREE.Group();
  feat.scale.setScalar(scale);

  // 1. Sculpted Nose (Sleek Bridge + Rounded Tip + Subtle Nostril Wings)
  const noseGrp = new THREE.Group();
  noseGrp.position.set(0, 0.1, 0.095);
  if (crookedNose) {
    noseGrp.rotation.z = 0.24;
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.04, 0.022), skinMat);
  bridge.position.set(0, 0.006, 0.003);
  bridge.rotation.x = -0.22;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0115, 8, 8), skinMat);
  tip.scale.set(1.02, 0.85, 1.1);
  tip.position.set(0, -0.012, 0.015);
  noseGrp.add(bridge, tip);

  for (const nx of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.SphereGeometry(0.0072, 7, 6), skinMat);
    wing.position.set(nx * 0.0098, -0.015, 0.007);
    const hole = new THREE.Mesh(new THREE.SphereGeometry(0.0032, 6, 5), nostrilMat);
    hole.position.set(nx * 0.0065, -0.019, 0.009);
    noseGrp.add(wing, hole);
  }
  feat.add(noseGrp);

  // 2. Sculpted Mouth & Lips (or Snarling Exposed Teeth for Hillbilly!)
  if (snarlingMouth) {
    const maw = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.024, 0.02), darkMouthMat);
    maw.position.set(0.004, 0.05, 0.086);
    maw.rotation.z = -0.14;
    feat.add(maw);

    const upperLip = new THREE.Mesh(new THREE.BoxGeometry(0.066, 0.01, 0.018), lipColor);
    upperLip.position.set(0.004, 0.063, 0.09);
    upperLip.rotation.z = -0.12;
    const lowerLip = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.011, 0.018), lipColor);
    lowerLip.position.set(0.006, 0.037, 0.089);
    lowerLip.rotation.z = -0.16;
    feat.add(upperLip, lowerLip);

    const tMat = teethMat ?? new THREE.MeshStandardMaterial({ color: 0xd6caa2, roughness: 0.55 });
    for (let i = 0; i < 6; i++) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.0078, 0.01 + (i % 2) * 0.0035, 0.008), tMat);
      tooth.position.set(-0.02 + i * 0.0095, 0.051 + (i % 2 === 0 ? 0.004 : -0.004), 0.096);
      tooth.rotation.z = (i - 2.5) * 0.08;
      feat.add(tooth);
    }
  } else {
    const upperLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0052, 0.028, 4, 8), lipColor);
    upperLip.rotation.z = Math.PI / 2;
    upperLip.position.set(0, 0.056, 0.084);

    const mouthCrease = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.003, 0.008), darkMouthMat);
    mouthCrease.position.set(0, 0.052, 0.086);

    const lowerLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.006, 0.022, 4, 8), lipColor);
    lowerLip.rotation.z = Math.PI / 2;
    lowerLip.position.set(0, 0.047, 0.083);

    feat.add(upperLip, mouthCrease, lowerLip);
  }

  // 3. Sculpted Left & Right Ears nestled cleanly against head sides!
  for (const side of [-1, 1]) {
    const ear = new THREE.Group();
    ear.position.set(side * 0.09, 0.11, -0.004);
    ear.rotation.y = side * 0.25;

    const pinna = new THREE.Mesh(new THREE.TorusGeometry(0.019, 0.0058, 6, 10, Math.PI * 1.4), skinMat);
    pinna.rotation.y = Math.PI / 2;
    pinna.rotation.x = side > 0 ? 0.42 : -0.42;
    ear.add(pinna);

    const cup = new THREE.Mesh(new THREE.SphereGeometry(0.015, 7, 7), skinMat);
    cup.scale.set(0.42, 1.15, 0.82);
    ear.add(cup);

    const lobe = new THREE.Mesh(new THREE.SphereGeometry(0.0078, 6, 6), skinMat);
    lobe.position.set(0, -0.02, 0.002);
    ear.add(lobe);

    feat.add(ear);
  }

  head.add(feat);
}

/**
 * Builds a complete, anatomically sculpted Survivor Human Head (Cranium, Cheekbones, Jawline, Chin,
 * Eyes with Sclera/Iris/Pupil/Eyelids/Brows, Nose with Nostrils, Lips, Ears, and Layered Hair).
 */
export function buildSurvivorHead(
  head: THREE.Group,
  neck: THREE.Group,
  skinMat: THREE.Material,
  jacketColor: number,
): void {
  // Varied natural hair & eye tones derived deterministically from Survivor jacket color so all 4 Survivors look distinct!
  const hairPalette = [0x1c1410, 0x3b2416, 0x5c3c22, 0x18171c, 0x7a4f2c];
  const irisPalette = [0x3b5978, 0x4b6346, 0x593d28, 0x2c475c];
  const colorHash = Math.abs(jacketColor) % 97;
  const hairColor = hairPalette[colorHash % hairPalette.length];
  const irisColor = irisPalette[colorHash % irisPalette.length];

  const hairMat = new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.78 });

  // Anatomical Neck (smooth cylindrical throat connecting into clavicles)
  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.058, 0.115, 14), skinMat);
  neckMesh.position.set(0, 0.04, -0.004);
  neckMesh.castShadow = true;
  neck.add(neckMesh);

  // Unified Smooth Sculpted Human Head (chin -> jawline -> cheeks -> temples -> forehead -> skull dome)
  const headMesh = createSculptedHumanHeadMesh(0.228, skinMat, 0.9, 1.02);
  headMesh.position.set(0, 0.0, 0.0);
  head.add(headMesh);

  // Real Eyes (White Sclera, Colored Iris, Pupil, Glint, Eyelids & Sculpted Brows) + Nose + Lips + Ears!
  addSculptedEyePair(head, {
    skinMat,
    browMat: hairMat,
    irisColor,
    eyeX: 0.033,
    eyeY: 0.126,
    eyeZ: 0.096,
    eyeRadius: 0.0132,
    angryTilt: 0.05,
  });
  addHumanFacialFeatures(head, { skinMat, scale: 1.0 });

  // Clean Layered Hair tilted cleanly back above the hairline (y >= 0.185 in front) — ZERO eye/brow obstruction!
  const hairCrown = new THREE.Mesh(
    new THREE.SphereGeometry(0.113, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.46),
    hairMat,
  );
  hairCrown.scale.set(0.95, 0.96, 1.06);
  hairCrown.rotation.x = -0.28;
  hairCrown.position.set(0, 0.142, -0.008);
  hairCrown.castShadow = true;
  head.add(hairCrown);

  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.103, 14, 10), hairMat);
  hairBack.scale.set(0.94, 1.02, 0.84);
  hairBack.position.set(0, 0.116, -0.036);
  hairBack.castShadow = true;
  head.add(hairBack);

  // Soft swept forehead fringe high along the upper hairline + temple sideburns framing ears cleanly
  for (let i = 0; i < 4; i++) {
    const bang = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.034, 4, 6), hairMat);
    bang.position.set(-0.045 + i * 0.03, 0.194 - (i === 0 || i === 3 ? 0.01 : 0), 0.088);
    bang.rotation.set(0.52, 0, -0.26 + i * 0.16);
    head.add(bang);
  }
  for (const side of [-1, 1]) {
    const sideLock = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.068, 4, 8), hairMat);
    sideLock.position.set(side * 0.088, 0.144, -0.016);
    sideLock.rotation.z = side * 0.08;
    head.add(sideLock);
  }
}

/**
 * Builds each of the 5 Killers' signature, highly sculpted Horror Heads with unmistakable facial anatomy!
 */
export function buildKillerHead(
  killerId: KillerId,
  head: THREE.Group,
  neck: THREE.Group,
  mats: {
    skinMat: THREE.Material;
    primaryMat: THREE.Material;
    secondaryMat: THREE.Material;
    accentMat: THREE.Material;
    bloodMat: THREE.Material;
  },
): void {
  const { skinMat, primaryMat, secondaryMat, accentMat, bloodMat } = mats;
  const darkVoidMat = new THREE.MeshStandardMaterial({ color: 0x0a0707, roughness: 0.95 });

  if (killerId === 'trapper') {
    // Massive thick scarred neck with muscles
    const neckCol = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.094, 0.12, 12), skinMat);
    neckCol.position.y = 0.035;
    neckCol.castShadow = true;
    neck.add(neckCol);

    // Bald scarred cranium + jaw + ears
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.132, 18, 14), skinMat);
    skull.scale.set(0.95, 1.12, 1.02);
    skull.position.set(0, 0.135, -0.006);
    skull.castShadow = true;
    head.add(skull);

    const jaw = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.072, 0.09, 12), skinMat);
    jaw.position.set(0, 0.055, 0.025);
    head.add(jaw);

    for (const side of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.008, 6, 8, Math.PI * 1.35), skinMat);
      ear.rotation.y = Math.PI / 2;
      ear.position.set(side * 0.122, 0.12, -0.01);
      head.add(ear);
    }

    // Leather head-straps buckling mask around cranium
    const strapH = new THREE.Mesh(new THREE.TorusGeometry(0.131, 0.012, 6, 16), primaryMat);
    strapH.rotation.x = Math.PI / 2;
    strapH.position.set(0, 0.145, -0.004);
    const strapTop = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.01, 6, 16, Math.PI), primaryMat);
    strapTop.rotation.y = Math.PI / 2;
    strapTop.position.set(0, 0.145, -0.004);
    head.add(strapH, strapTop);

    // Iconic Sculpted Bone Grin Mask (Forehead Dome + Angry Brow + Cheeks + Nose Ridge + Jagged Grinning Jaw!)
    const maskForehead = new THREE.Mesh(
      new THREE.SphereGeometry(0.128, 16, 12, -Math.PI * 0.36, Math.PI * 0.72, 0.32, 1.1),
      secondaryMat,
    );
    maskForehead.rotation.y = Math.PI / 2;
    maskForehead.position.set(0, 0.135, 0.022);
    maskForehead.castShadow = true;
    head.add(maskForehead);

    // Heavy furrowed mask brow + cheekbones
    for (const side of [-1, 1]) {
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.024, 0.032), secondaryMat);
      brow.position.set(side * 0.044, 0.175, 0.132);
      brow.rotation.z = -side * 0.24;
      brow.rotation.y = -side * 0.22;
      head.add(brow);

      const cheekPlate = new THREE.Mesh(new THREE.SphereGeometry(0.056, 10, 8), secondaryMat);
      cheekPlate.scale.set(0.95, 0.85, 0.75);
      cheekPlate.position.set(side * 0.068, 0.1, 0.106);
      head.add(cheekPlate);
    }

    // Mask nasal bone & dark nasal slit
    const noseBridge = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.055, 0.036), secondaryMat);
    noseBridge.position.set(0, 0.128, 0.144);
    noseBridge.rotation.x = -0.18;
    const noseSlit = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.026, 4), darkVoidMat);
    noseSlit.position.set(0, 0.102, 0.155);
    head.add(noseBridge, noseSlit);

    // Recessed Eye Cutouts with real glaring human eyes deep inside!
    const glareEyeMat = new THREE.MeshStandardMaterial({ color: 0xe2d5c4, roughness: 0.3 });
    const glarePupilMat = new THREE.MeshBasicMaterial({ color: 0x0c0707 });
    for (const side of [-1, 1]) {
      const cut = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), darkVoidMat);
      cut.scale.set(1.25, 0.82, 0.65);
      cut.position.set(side * 0.044, 0.148, 0.132);
      head.add(cut);

      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 8), glareEyeMat);
      eye.position.set(side * 0.044, 0.148, 0.138);
      const pup = new THREE.Mesh(new THREE.CircleGeometry(0.005, 7), glarePupilMat);
      pup.position.set(side * 0.044, 0.148, 0.151);
      head.add(eye, pup);
    }

    // Recessed Dark Grin Cavity + 8 Individual Jagged Bone Teeth!
    const mouthCavity = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.042, 0.034), darkVoidMat);
    mouthCavity.position.set(0, 0.064, 0.132);
    head.add(mouthCavity);

    const chinGuard = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.028, 0.042), secondaryMat);
    chinGuard.position.set(0, 0.034, 0.126);
    head.add(chinGuard);

    for (let i = 0; i < 8; i++) {
      const x = -0.048 + i * 0.0138;
      const topTooth = new THREE.Mesh(new THREE.ConeGeometry(0.0068, 0.022, 4), secondaryMat);
      topTooth.rotation.x = Math.PI;
      topTooth.position.set(x, 0.075, 0.148);
      const botTooth = new THREE.Mesh(new THREE.ConeGeometry(0.0062, 0.019, 4), secondaryMat);
      botTooth.position.set(x + 0.004, 0.053, 0.148);
      head.add(topTooth, botTooth);
    }
    return;
  }

  if (killerId === 'wraith') {
    // Emaciated sinewy neck with exposed trachea & tendons
    const neckShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.058, 0.13, 10), skinMat);
    neckShaft.position.y = 0.045;
    neck.add(neckShaft);
    for (const side of [-1, 1]) {
      const tendon = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.1, 4, 6), skinMat);
      tendon.position.set(side * 0.03, 0.04, 0.025);
      tendon.rotation.z = side * 0.22;
      neck.add(tendon);
    }

    // Elongated Gaunt Skull + Hollow Cheeks + Protruding Zygomas + Skeletal Jaw
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.116, 16, 12), skinMat);
    cranium.scale.set(0.84, 1.18, 0.96);
    cranium.position.set(0, 0.145, -0.005);
    cranium.castShadow = true;
    head.add(cranium);

    for (const side of [-1, 1]) {
      const zygoma = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 8), skinMat);
      zygoma.scale.set(0.9, 0.72, 1.1);
      zygoma.position.set(side * 0.06, 0.105, 0.075);
      head.add(zygoma);
    }

    // Skeletal Nasal Cavity + Gaunt Chin & Open Grimacing Jaw with Teeth
    const noseBone = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.036, 0.022), skinMat);
    noseBone.position.set(0, 0.125, 0.104);
    const noseHole = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.022, 4), darkVoidMat);
    noseHole.position.set(0, 0.104, 0.108);
    head.add(noseBone, noseHole);

    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.056, 0.072), skinMat);
    jaw.position.set(0, 0.046, 0.044);
    const maw = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.028, 0.028), darkVoidMat);
    maw.position.set(0, 0.065, 0.09);
    head.add(jaw, maw);

    for (let i = 0; i < 6; i++) {
      const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.012, 0.008), secondaryMat);
      tooth.position.set(-0.023 + i * 0.0092, 0.072, 0.103);
      head.add(tooth);
    }

    // Sunken Hollow Orbits + Eerie Milky-Cyan Glowing Pupils!
    for (const side of [-1, 1]) {
      const orbit = new THREE.Mesh(new THREE.SphereGeometry(0.024, 10, 8), darkVoidMat);
      orbit.scale.set(1.15, 0.9, 0.65);
      orbit.position.set(side * 0.038, 0.148, 0.095);
      const glowEye = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 8), accentMat);
      glowEye.position.set(side * 0.038, 0.148, 0.106);
      head.add(orbit, glowEye);
    }

    // Layered Ragged Shroud Hood tilted cleanly behind brow so gaunt skull, glowing eyes & teeth stay 100% visible!
    const hoodBack = new THREE.Mesh(new THREE.SphereGeometry(0.126, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.54), primaryMat);
    hoodBack.scale.set(0.92, 1.12, 1.04);
    hoodBack.rotation.x = -0.64;
    hoodBack.position.set(0, 0.148, -0.028);
    hoodBack.castShadow = true;
    head.add(hoodBack);

    const browWrap = new THREE.Mesh(new THREE.TorusGeometry(0.104, 0.02, 6, 14), primaryMat);
    browWrap.rotation.x = Math.PI * 0.42;
    browWrap.rotation.z = 0.12;
    browWrap.position.set(0, 0.196, -0.004);
    head.add(browWrap);
    return;
  }

  if (killerId === 'huntress') {
    // Human neck & lower jawline visible beneath the ceramic Hare Mask!
    const neckCol = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.068, 0.11, 10), skinMat);
    neckCol.position.y = 0.04;
    neck.add(neckCol);

    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.124, 16, 12), skinMat);
    cranium.scale.set(0.92, 1.06, 0.98);
    cranium.position.set(0, 0.125, -0.005);
    head.add(cranium);

    const humanChin = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), skinMat);
    humanChin.scale.set(0.95, 0.86, 1.0);
    humanChin.position.set(0, 0.042, 0.058);
    head.add(humanChin);

    // Draped Babushka Headscarf / Forest Hood tilted cleanly behind the ceramic Hare Mask
    const scarfDome = new THREE.Mesh(new THREE.SphereGeometry(0.136, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), primaryMat);
    scarfDome.scale.set(0.98, 1.06, 1.04);
    scarfDome.rotation.x = -0.56;
    scarfDome.position.set(0, 0.136, -0.026);
    scarfDome.castShadow = true;
    head.add(scarfDome);

    const scarfDrape = new THREE.Mesh(new THREE.ConeGeometry(0.165, 0.28, 12, 1, true), primaryMat);
    scarfDrape.position.set(0, 0.03, -0.038);
    scarfDrape.rotation.x = 0.22;
    head.add(scarfDrape);

    // Iconic Sculpted Ceramic Hare Mask (Cheeks + Prominent Rabbit Snout + Cleft Nose + Fierce Peering Eyes + Concave Ears!)
    const maskFace = new THREE.Mesh(new THREE.SphereGeometry(0.118, 16, 14), secondaryMat);
    maskFace.scale.set(0.92, 1.06, 0.78);
    maskFace.position.set(0, 0.128, 0.052);
    maskFace.castShadow = true;
    head.add(maskFace);

    // Sculpted Rabbit Cheeks & Prominent Muzzle Snout
    for (const side of [-1, 1]) {
      const muzzleCheek = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), secondaryMat);
      muzzleCheek.scale.set(1.05, 0.85, 1.15);
      muzzleCheek.position.set(side * 0.036, 0.088, 0.126);
      head.add(muzzleCheek);

      // Painted dark tear / soot smudge below eyeholes
      const smudge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.038, 0.012), darkVoidMat);
      smudge.position.set(side * 0.04, 0.122, 0.138);
      smudge.rotation.z = side * 0.12;
      head.add(smudge);
    }

    const snoutTip = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), bloodMat);
    snoutTip.scale.set(1.15, 0.75, 0.95);
    snoutTip.position.set(0, 0.098, 0.162);
    const cleftLine = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.03, 0.016), darkVoidMat);
    cleftLine.position.set(0, 0.074, 0.152);
    head.add(snoutTip, cleftLine);

    // Hollow Mask Eyeholes with fierce pale eyes staring through!
    const peerEyeMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d8, roughness: 0.25 });
    const innerEarMat = new THREE.MeshStandardMaterial({ color: 0xb08b82, roughness: 0.78 });
    for (const side of [-1, 1]) {
      const hole = new THREE.Mesh(new THREE.SphereGeometry(0.023, 10, 8), darkVoidMat);
      hole.scale.set(1.18, 0.82, 0.6);
      hole.position.set(side * 0.042, 0.148, 0.134);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), peerEyeMat);
      eye.position.set(side * 0.042, 0.148, 0.138);
      const pup = new THREE.Mesh(new THREE.CircleGeometry(0.0048, 7), darkVoidMat);
      pup.position.set(side * 0.042, 0.148, 0.15);
      head.add(hole, eye, pup);

      // Sculpted Tall Ceramic Rabbit Ears with concave pink/bone inner groove (right ear slightly bent!)
      const earGrp = new THREE.Group();
      earGrp.position.set(side * 0.054, 0.235, 0.045);
      earGrp.rotation.z = side === 1 ? -0.22 : 0.14;
      earGrp.rotation.x = side === 1 ? 0.18 : 0.06;

      const earOuter = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.25, 6, 10), secondaryMat);
      earOuter.scale.set(1.0, 1.0, 0.58);
      earOuter.position.y = 0.14;
      earOuter.castShadow = true;
      earGrp.add(earOuter);

      const earInner = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.19, 4, 8), innerEarMat);
      earInner.scale.set(0.95, 1.0, 0.35);
      earInner.position.set(0, 0.135, 0.012);
      earGrp.add(earInner);

      head.add(earGrp);
    }
    return;
  }

  if (killerId === 'hillbilly') {
    // Twisted thick farmhand neck
    const neckCol = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.084, 0.115, 12), skinMat);
    neckCol.position.set(0, 0.038, 0);
    neckCol.rotation.z = -0.12;
    neck.add(neckCol);

    // Unified Sculpted Asymmetrical Mutated Human Head (no bulky spheres!)
    const headMesh = createSculptedHumanHeadMesh(0.26, skinMat, 0.96, 1.02);
    headMesh.rotation.z = -0.06;
    head.add(headMesh);

    // Subtle facial scar tissue ridge on right cheek
    const scarRidge = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.055, 4, 6), bloodMat);
    scarRidge.position.set(0.068, 0.115, 0.072);
    scarRidge.rotation.set(0.2, 0.3, -0.35);
    head.add(scarRidge);

    const hairMat = new THREE.MeshStandardMaterial({ color: 0x35251a, roughness: 0.92 });
    const teethMat = new THREE.MeshStandardMaterial({ color: 0xd8cba0, roughness: 0.56 });

    // Unmistakable Asymmetrical Eyes (1 fierce glaring eye + 1 swollen drooping milky eye!)
    addSculptedEyePair(head, {
      skinMat,
      browMat: hairMat,
      irisColor: 0x6b5836,
      eyeX: 0.036,
      eyeY: 0.144,
      eyeZ: 0.096,
      eyeRadius: 0.014,
      angryTilt: -0.22,
      asymmetricDroopRight: true,
    });

    // Crooked Nose + Twisted Snarling Mouth with Exposed Teeth + Ears!
    addHumanFacialFeatures(head, {
      skinMat,
      lipMat: bloodMat,
      scale: 1.12,
      crookedNose: true,
      snarlingMouth: true,
      teethMat,
    });

    // Patchy unkempt wisps of greasy hair
    for (let i = 0; i < 6; i++) {
      const tuft = new THREE.Mesh(new THREE.CapsuleGeometry(0.017, 0.062, 4, 6), hairMat);
      const ang = -1.6 + i * 0.65;
      tuft.position.set(Math.sin(ang) * 0.088, 0.23 - Math.abs(ang) * 0.02, Math.cos(ang) * 0.062 - 0.03);
      tuft.rotation.set(0.3, ang, (i % 2 === 0 ? 1 : -1) * 0.35);
      head.add(tuft);
    }
    return;
  }

  // === 5. THE PALE MATRON (NURSE): Tight Wet-Gauze Shrouded Face with Unmistakable Facial Relief, Neck Ligature & Nurse Cap! ===
  const slenderNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.054, 0.115, 12), skinMat);
  slenderNeck.position.y = 0.042;
  neck.add(slenderNeck);

  // Tight asylum rope/linen ligature wrapped around her throat
  const collarRope = new THREE.Mesh(new THREE.TorusGeometry(0.053, 0.012, 8, 14), primaryMat);
  collarRope.rotation.x = Math.PI / 2;
  collarRope.position.y = 0.03;
  neck.add(collarRope);

  // Unified taut wet-gauze shrouded head (smooth sculpted human silhouette under cloth!)
  const shroudedHead = createSculptedHumanHeadMesh(0.245, primaryMat, 0.88, 1.0);
  head.add(shroudedHead);

  // Clear facial relief pushing through the taut wet shroud (hollow darkened eye depressions, nose bridge, stitched mouth!)
  const gauzeShadowMat = new THREE.MeshStandardMaterial({ color: 0x3b4241, roughness: 0.96 });
  for (const side of [-1, 1]) {
    const eyeHollow = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), gauzeShadowMat);
    eyeHollow.scale.set(1.18, 0.8, 0.42);
    eyeHollow.position.set(side * 0.034, 0.136, 0.094);
    head.add(eyeHollow);
  }

  // Protruding Nose Bridge pressing under the tight hospital gauze
  const veiledNose = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.042, 7), primaryMat);
  veiledNose.rotation.x = Math.PI * 0.44;
  veiledNose.position.set(0, 0.11, 0.11);
  head.add(veiledNose);

  // Sunken stitched grimace mouth crease & blood seepage stain
  const mouthSeam = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.008, 0.012), gauzeShadowMat);
  mouthSeam.position.set(0, 0.058, 0.09);
  const mouthStain = new THREE.Mesh(new THREE.SphereGeometry(0.021, 8, 6), bloodMat);
  mouthStain.scale.set(1.25, 0.58, 0.25);
  mouthStain.position.set(0, 0.05, 0.09);
  head.add(mouthSeam, mouthStain);

  // Billowing rear hospital shroud veil
  const veilMain = new THREE.Mesh(new THREE.ConeGeometry(0.155, 0.36, 12, 1, true), primaryMat);
  veilMain.position.set(0, 0.02, -0.055);
  veilMain.rotation.x = 0.26;
  veilMain.castShadow = true;
  head.add(veilMain);

  // Crisp Folded Vintage 1950s Nurse Cap with Blood Cross Emblem!
  const capGroup = new THREE.Group();
  capGroup.position.set(0, 0.252, 0.01);
  capGroup.rotation.x = -0.2;
  const capFront = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.082, 0.024), secondaryMat);
  const capFoldL = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.068, 0.072), secondaryMat);
  capFoldL.position.set(-0.084, -0.005, -0.032);
  capFoldL.rotation.y = 0.28;
  const capFoldR = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.068, 0.072), secondaryMat);
  capFoldR.position.set(0.084, -0.005, -0.032);
  capFoldR.rotation.y = -0.28;
  const capCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.013, 0.04, 0.008), bloodMat);
  capCrossV.position.set(0, 0, 0.015);
  const capCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.013, 0.008), bloodMat);
  capCrossH.position.set(0, 0, 0.015);
  capGroup.add(capFront, capFoldL, capFoldR, capCrossV, capCrossH);
  head.add(capGroup);
}
