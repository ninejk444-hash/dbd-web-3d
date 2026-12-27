import * as THREE from 'three';
import type { KillerId } from '../core/GameConfig';
import type { SurvivorItemId } from '../items/ItemsData';
import {
  buildKillerHead,
  buildSculptedFoot,
  buildSculptedHand,
  buildSurvivorHead,
  createAnatomicalLimbMesh,
  createAnatomicalTorsoMesh,
} from './CharacterAnatomy';
import type { DBDAnimState } from './CharacterAnimationController';
import {
  createDefaultKinematicContext,
  type KinematicContext,
  updateBiomechanicalRig,
} from './CharacterKinematics';
import { TextureFactory } from './TextureFactory';

export interface KillerViewModelBundle {
  root: THREE.Group;
  primaryWeapon: THREE.Group;
  secondaryPower: THREE.Group | null;
}

export interface ArticulatedCharacterRig {
  root: THREE.Group;
  hips: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftUpperArm: THREE.Group;
  leftForearm: THREE.Group;
  leftHand: THREE.Group;
  rightUpperArm: THREE.Group;
  rightForearm: THREE.Group;
  rightHand: THREE.Group;
  leftThigh: THREE.Group;
  leftShin: THREE.Group;
  leftFoot: THREE.Group;
  rightThigh: THREE.Group;
  rightShin: THREE.Group;
  rightFoot: THREE.Group;
  baseHipY: number;
  killerId?: KillerId;
  handItems?: Record<Exclude<SurvivorItemId, 'none'>, THREE.Group>;
}

export function createAuraMaterial(hexColor: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: hexColor,
    transparent: true,
    opacity: 0.54,
    depthTest: false,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
}

/**
 * Safely disposes all geometries and materials inside a procedural Object3D hierarchy
 * while keeping shared TextureFactory singleton maps intact (zero WebGL leak across trials!).
 */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.Line) {
      obj.geometry?.dispose();
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        mat?.dispose();
      }
    }
  });
}

/**
 * Builds detailed 3D handheld Survivor item props (Med-Kit, Flashlight, Toolbox, Map, Skeleton Key)
 * mounted directly inside the Survivor's articulated right hand!
 */
function createSurvivorHandItems(): Record<Exclude<SurvivorItemId, 'none'>, THREE.Group> {
  const medRed = new THREE.MeshStandardMaterial({ color: 0xb82424, roughness: 0.52, metalness: 0.12 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xeee8dc, roughness: 0.65 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x5c646e, roughness: 0.34, metalness: 0.86 });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0xfff5cc,
    emissive: 0xffe49c,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const toolRed = new THREE.MeshStandardMaterial({ color: 0x8f2921, roughness: 0.62, metalness: 0.45 });
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xd8c79e, roughness: 0.92 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd9a848, roughness: 0.32, metalness: 0.88 });

  // 1. Med-Kit
  const medkit = new THREE.Group();
  const mkBox = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.22, 0.28), medRed);
  mkBox.position.set(0.02, -0.11, 0.02);
  const mkCrossA = new THREE.Mesh(new THREE.BoxGeometry(0.116, 0.09, 0.028), whiteMat);
  mkCrossA.position.set(0.02, -0.11, 0.02);
  const mkCrossB = new THREE.Mesh(new THREE.BoxGeometry(0.116, 0.028, 0.09), whiteMat);
  mkCrossB.position.set(0.02, -0.11, 0.02);
  const mkHandle = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.01, 6, 10, Math.PI), whiteMat);
  mkHandle.position.set(0.02, 0.0, 0.02);
  medkit.add(mkBox, mkCrossA, mkCrossB, mkHandle);
  medkit.visible = false;

  // 2. Flashlight (points forward along +Z when arm raises!)
  const flashlight = new THREE.Group();
  const flBody = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 0.24, 10), metalMat);
  flBody.rotation.x = Math.PI / 2;
  flBody.position.set(0, -0.02, 0.08);
  const flHead = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.024, 0.06, 10), metalMat);
  flHead.rotation.x = Math.PI / 2;
  flHead.position.set(0, -0.02, 0.21);
  const flLens = new THREE.Mesh(new THREE.CircleGeometry(0.031, 10), lensMat);
  flLens.position.set(0, -0.02, 0.242);
  flashlight.add(flBody, flHead, flLens);
  flashlight.visible = false;

  // 3. Toolbox
  const toolbox = new THREE.Group();
  const tbBox = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.2, 0.34), toolRed);
  tbBox.position.set(0.03, -0.12, 0.02);
  const tbLatch = new THREE.Mesh(new THREE.BoxGeometry(0.148, 0.04, 0.06), metalMat);
  tbLatch.position.set(0.03, -0.04, 0.02);
  const tbHandle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.011, 6, 10, Math.PI), metalMat);
  tbHandle.position.set(0.03, -0.01, 0.02);
  toolbox.add(tbBox, tbLatch, tbHandle);
  toolbox.visible = false;

  // 4. Rolled Map
  const map = new THREE.Group();
  const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.34, 10), paperMat);
  scroll.rotation.x = Math.PI * 0.42;
  scroll.position.set(0, -0.03, 0.08);
  map.add(scroll);
  map.visible = false;

  // 5. Skeleton Key
  const key = new THREE.Group();
  const kRing = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.009, 6, 10), goldMat);
  kRing.position.set(0, -0.02, 0.02);
  const kShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6), goldMat);
  kShaft.rotation.x = Math.PI / 2;
  kShaft.position.set(0, -0.02, 0.12);
  const kTeeth = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.032, 0.035), goldMat);
  kTeeth.position.set(0, -0.035, 0.17);
  key.add(kRing, kShaft, kTeeth);
  key.visible = false;

  return { medkit, flashlight, toolbox, map, key };
}

/**
 * 18-Joint High-Detail Biomechanical Articulated Humanoid — Survivor (1.72m)
 * Features anatomically sculpted Head (eyes, eyelids, brows, nose w/ nostrils, lips, ears, layered hair),
 * V-tapered Torso (trapezius, clavicles, open layered survival jacket, lapels, zipper, henley shirt, belt & buckle),
 * Muscular/Tapered Limbs, Real 5-Fingered Hands (w/ 3D held Item props!), and Detailed Laced Sneakers!
 */
export function createSurvivorRig(jacketColor = 0x384e68): ArticulatedCharacterRig {
  const root = new THREE.Group();
  const baseHipY = 0.92;
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc99a7c, roughness: 0.62, metalness: 0.04 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.82, metalness: 0.06 });
  const jacketTrimMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(jacketColor).multiplyScalar(0.68),
    roughness: 0.86,
  });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0x9b968e, roughness: 0.9 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x222833, roughness: 0.88 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x1e1612, roughness: 0.56, metalness: 0.14 });
  const buckleMat = new THREE.MeshStandardMaterial({ color: 0x9ca3ad, roughness: 0.32, metalness: 0.86 });
  const shoeUpperMat = new THREE.MeshStandardMaterial({ color: 0x272424, roughness: 0.72, metalness: 0.08 });
  const shoeSoleMat = new THREE.MeshStandardMaterial({ color: 0x121215, roughness: 0.94 });
  const laceMat = new THREE.MeshStandardMaterial({ color: 0xc8c2b6, roughness: 0.88 });

  // 1. Pelvis / Hips + Contoured Waistband + Leather Belt & Metallic Buckle
  const pelvis = createAnatomicalTorsoMesh(
    0.16,
    [
      [0.0, 0.128],
      [0.35, 0.156],
      [0.75, 0.152],
      [1.0, 0.142],
    ],
    pantsMat,
    1.14,
    0.84,
    14,
  );
  pelvis.position.y = -0.07;
  hips.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.154, 0.158, 0.046, 16), leatherMat);
  belt.scale.set(1.13, 1, 0.82);
  belt.position.y = 0.072;
  hips.add(belt);

  const beltBuckle = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.05, 0.022), buckleMat);
  beltBuckle.position.set(0, 0.072, 0.132);
  hips.add(beltBuckle);

  // 2. Lower Lumbar Spine -> Smooth Tapered Lower Jacket & Inner Henley Shirt
  const spine = new THREE.Group();
  spine.position.y = 0.085;
  hips.add(spine);

  const abdomenJacket = createAnatomicalTorsoMesh(
    0.26,
    [
      [0.0, 0.148],
      [0.45, 0.146],
      [0.85, 0.158],
      [1.0, 0.164],
    ],
    jacketMat,
    1.14,
    0.79,
    16,
  );
  abdomenJacket.position.y = -0.02;
  spine.add(abdomenJacket);

  // Curved inner henley shirt front panel hugging the elliptical waist contour smoothly
  const lowerShirtFront = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.148, 0.23, 12, 1, true, -0.32, 0.64),
    shirtMat,
  );
  lowerShirtFront.scale.set(1.14, 1, 0.815);
  lowerShirtFront.position.set(0, 0.11, 0);
  spine.add(lowerShirtFront);

  // 3. Upper Thoracic Chest (Seamless Contoured Jacket + Curved Inner Shirt, Slim Lapels, Pockets & Collar!)
  const chest = new THREE.Group();
  chest.position.y = 0.22;
  spine.add(chest);

  const chestCore = createAnatomicalTorsoMesh(
    0.36,
    [
      [0.0, 0.152],
      [0.16, 0.164],
      [0.45, 0.178],
      [0.74, 0.186],
      [0.92, 0.144],
      [1.0, 0.068],
    ],
    jacketMat,
    1.17,
    0.79,
    18,
  );
  chestCore.position.y = -0.04;
  chest.add(chestCore);

  // Curved elliptical inner shirt & henley buttons flush against chest curve (zero blocky plank!)
  const shirtFront = new THREE.Mesh(
    new THREE.CylinderGeometry(0.182, 0.162, 0.275, 14, 1, true, -0.31, 0.62),
    shirtMat,
  );
  shirtFront.scale.set(1.17, 1, 0.815);
  shirtFront.position.set(0, 0.128, 0);
  chest.add(shirtFront);
  for (let b = 0; b < 3; b++) {
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.0065, 0.0065, 0.006, 6), buckleMat);
    btn.rotation.x = Math.PI / 2;
    btn.position.set(0, 0.235 - b * 0.044, 0.148);
    chest.add(btn);
  }

  // Sleek slim lapels, subtle chest pockets & metallic zipper trim hugging the curved chest!
  for (const sx of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.118, 0.014), jacketTrimMat);
    lapel.position.set(sx * 0.072, 0.215, 0.136);
    lapel.rotation.set(0, sx * 0.28, -sx * 0.2);
    chest.add(lapel);

    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.056, 0.011), jacketTrimMat);
    pocket.position.set(sx * 0.112, 0.14, 0.128);
    pocket.rotation.y = sx * 0.38;
    chest.add(pocket);

    const zipperEdge = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.275, 0.009), buckleMat);
    zipperEdge.position.set(sx * 0.064, 0.128, 0.136);
    zipperEdge.rotation.y = sx * 0.28;
    chest.add(zipperEdge);
  }

  // Sculpted upturned jacket collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.086, 0.021, 8, 16, Math.PI * 1.48), jacketTrimMat);
  collar.rotation.x = Math.PI / 2;
  collar.rotation.z = Math.PI * 0.76;
  collar.position.set(0, 0.296, -0.01);
  chest.add(collar);

  // 4. Cervical Neck -> High-Detail Sculpted Human Head!
  const neck = new THREE.Group();
  neck.position.set(0, 0.308, 0.008);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.058, 0.0);
  neck.add(head);
  buildSurvivorHead(head, neck, skinMat, jacketColor);

  // 5. Articulated Sculpted Arms -> Tapered Forearms + Cuffs + REAL 5-Fingered Hands!
  let handItems: Record<Exclude<SurvivorItemId, 'none'>, THREE.Group> | undefined;
  const makeArm = (side: -1 | 1): { upper: THREE.Group; forearm: THREE.Group; hand: THREE.Group } => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.212, 0.248, 0);

    const shoulderCap = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 10), jacketMat);
    shoulderCap.scale.set(0.95, 1.0, 0.96);
    shoulderCap.castShadow = true;
    upper.add(shoulderCap);

    const bicep = createAnatomicalLimbMesh(
      0.28,
      [
        [0.0, 0.056],
        [0.32, 0.054],
        [0.65, 0.049],
        [1.0, 0.043],
      ],
      jacketMat,
      14,
    );
    upper.add(bicep);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.28, 0);
    upper.add(forearm);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), jacketMat);
    forearm.add(elbow);

    const lowerSleeve = createAnatomicalLimbMesh(
      0.215,
      [
        [0.0, 0.043],
        [0.25, 0.045],
        [0.72, 0.038],
        [1.0, 0.034],
      ],
      jacketMat,
      14,
    );
    forearm.add(lowerSleeve);

    // Rolled jacket wrist cuff exposing real skin wrist!
    const wristCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.039, 0.028, 10), jacketTrimMat);
    wristCuff.position.y = -0.21;
    forearm.add(wristCuff);

    const bareWrist = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.026, 0.035, 10), skinMat);
    bareWrist.position.y = -0.23;
    forearm.add(bareWrist);

    const hand = new THREE.Group();
    hand.position.set(0, -0.242, 0);
    forearm.add(hand);

    const sculptedHand = buildSculptedHand({
      side,
      skinMat,
      scale: 0.96,
      pose: side === 1 ? 'relaxed' : 'relaxed',
    });
    hand.add(sculptedHand);

    if (side === 1) {
      handItems = createSurvivorHandItems();
      for (const prop of Object.values(handItems)) {
        hand.add(prop);
      }
    }

    chest.add(upper);
    return { upper, forearm, hand };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // 6. Articulated Sculpted Legs (Quadriceps Thigh -> Patella Knee -> Calf Bulge -> Detailed Laced Sneaker!)
  const makeLeg = (side: -1 | 1): { thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.105, -0.04, 0);

    const upperLeg = createAnatomicalLimbMesh(
      0.43,
      [
        [0.0, 0.088],
        [0.25, 0.084],
        [0.65, 0.072],
        [1.0, 0.058],
      ],
      pantsMat,
      12,
    );
    thigh.add(upperLeg);

    const shin = new THREE.Group();
    shin.position.set(0, -0.43, 0);
    thigh.add(shin);

    // Seamless anatomical knee blend matching thigh/shin radius
    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), pantsMat);
    knee.scale.set(0.96, 1.0, 1.02);
    knee.position.z = 0.003;
    shin.add(knee);

    // Sculpted calf muscle tapering smoothly to narrow trouser ankle cuff!
    const calf = createAnatomicalLimbMesh(
      0.4,
      [
        [0.0, 0.058],
        [0.28, 0.066],
        [0.62, 0.054],
        [0.88, 0.044],
        [1.0, 0.042],
      ],
      pantsMat,
      12,
    );
    shin.add(calf);

    const foot = new THREE.Group();
    foot.position.set(0, -0.4, 0);
    shin.add(foot);

    const sneaker = buildSculptedFoot({
      side,
      style: 'sneaker',
      upperMat: shoeUpperMat,
      soleMat: shoeSoleMat,
      accentMat: laceMat,
      scale: 0.96,
      soleBottomY: -0.05,
    });
    foot.add(sneaker);

    hips.add(thigh);
    return { thigh, shin, foot };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftUpperArm: leftArm.upper,
    leftForearm: leftArm.forearm,
    leftHand: leftArm.hand,
    rightUpperArm: rightArm.upper,
    rightForearm: rightArm.forearm,
    rightHand: rightArm.hand,
    leftThigh: leftLeg.thigh,
    leftShin: leftLeg.shin,
    leftFoot: leftLeg.foot,
    rightThigh: rightLeg.thigh,
    rightShin: rightLeg.shin,
    rightFoot: rightLeg.foot,
    baseHipY,
    handItems,
  };
}

/**
 * 18-Joint High-Detail Articulated Humanoid — The Ironjaw / Trapper (2.02m)
 * Sculpted bare scarred muscular upper torso, bloody riveted leather butcher's apron,
 * 3 iron spikes driven through traps, grinning bone mask with peering human eyes & 8 teeth,
 * 5-fingered fingerless-gloved hands, and heavy steel-toed combat work boots!
 */
export function createTrapperRig(): ArticulatedCharacterRig {
  const tex = TextureFactory.get();
  const root = new THREE.Group();
  const baseHipY = 1.07;
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0x947e70, roughness: 0.72, metalness: 0.05 });
  const apronMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    color: 0x2c221c,
    roughness: 0.84,
  });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1d1c20, roughness: 0.9 });
  const maskMat = new THREE.MeshStandardMaterial({ color: 0xdcd1ba, roughness: 0.52, metalness: 0.08 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x191310, roughness: 0.62, metalness: 0.16 });
  const metalMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    color: 0x626870,
    roughness: 0.34,
    metalness: 0.86,
  });
  const bloodMat = new THREE.MeshStandardMaterial({ color: 0x7a0808, roughness: 0.22, metalness: 0.12 });

  // 1. Pelvis + Heavy Leather Utility Belt + Hanging Iron Chain Rings + Butcher's Apron Skirt
  const pelvis = createAnatomicalTorsoMesh(
    0.2,
    [
      [0.0, 0.165],
      [0.45, 0.19],
      [1.0, 0.178],
    ],
    pantsMat,
    1.18,
    0.88,
    14,
  );
  pelvis.position.y = -0.09;
  hips.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.194, 0.198, 0.065, 16), leatherMat);
  belt.scale.set(1.18, 1, 0.86);
  belt.position.y = 0.075;
  hips.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.066, 0.03), metalMat);
  buckle.position.set(0, 0.075, 0.175);
  hips.add(buckle);

  // Heavy bloodied apron lower panel hanging over front of thighs
  const apronSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.42, 0.04), apronMat);
  apronSkirt.position.set(0, -0.13, 0.162);
  apronSkirt.castShadow = true;
  hips.add(apronSkirt);
  const apronBlood = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.045), bloodMat);
  apronBlood.position.set(0.04, -0.18, 0.164);
  hips.add(apronBlood);

  // 2. Lumbar Spine -> Muscular Lower Torso
  const spine = new THREE.Group();
  spine.position.y = 0.1;
  hips.add(spine);

  const lowerTorso = createAnatomicalTorsoMesh(
    0.28,
    [
      [0.0, 0.178],
      [0.5, 0.178],
      [1.0, 0.198],
    ],
    skinMat,
    1.18,
    0.84,
    16,
  );
  lowerTorso.position.y = -0.02;
  spine.add(lowerTorso);

  const apronWaist = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.27, 0.04), apronMat);
  apronWaist.position.set(0, 0.13, 0.166);
  spine.add(apronWaist);

  // 3. Broad Muscular Thoracic Chest (Sculpted V-Taper + Butcher's Leather Apron + Crossed Straps + 3 Iron Spikes!)
  const chest = new THREE.Group();
  chest.position.y = 0.24;
  spine.add(chest);

  const torso = createAnatomicalTorsoMesh(
    0.46,
    [
      [0.0, 0.184],
      [0.18, 0.205],
      [0.45, 0.232],
      [0.74, 0.248],
      [0.92, 0.188],
      [1.0, 0.095],
    ],
    skinMat,
    1.22,
    0.84,
    18,
  );
  torso.position.y = -0.04;
  chest.add(torso);

  // Broad muscular Trapezius slopes + Crossed Heavy Leather Harness Straps (clean flat masculine contour — ZERO round pec balls!)
  for (const side of [-1, 1]) {
    const trap = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.14, 4, 8), skinMat);
    trap.position.set(side * 0.145, 0.365, -0.015);
    trap.rotation.z = side * 1.12;
    chest.add(trap);

    // Crossed leather apron harness strap hugging shoulders & back
    const strapFront = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.14, 0.022), leatherMat);
    strapFront.position.set(side * 0.105, 0.34, 0.175);
    strapFront.rotation.x = -0.32;
    const strapTop = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.025, 0.26), leatherMat);
    strapTop.position.set(side * 0.115, 0.395, 0.01);
    const strapBack = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.38, 0.025), leatherMat);
    strapBack.position.set(side * 0.105, 0.2, -0.175);
    strapBack.rotation.z = side * 0.24;
    chest.add(strapFront, strapTop, strapBack);
  }

  // Butcher's heavy riveted leather apron chest bib flush across front torso
  const apronBib = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.3, 0.032), apronMat);
  apronBib.position.set(0, 0.148, 0.192);
  apronBib.castShadow = true;
  chest.add(apronBib);
  for (const rx of [-0.108, 0.108]) {
    const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.016, 8), metalMat);
    rivet.rotation.x = Math.PI / 2;
    rivet.position.set(rx, 0.276, 0.208);
    chest.add(rivet);
  }

  // Signature Iron Spikes jutting from collarbone & back
  for (const [sx, sy, sz, rz] of [
    [-0.24, 0.41, -0.05, 0.38],
    [0.24, 0.41, -0.05, -0.38],
    [0.14, 0.36, -0.17, -0.55],
  ]) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.29, 7), metalMat);
    spike.position.set(sx, sy, sz);
    spike.rotation.z = rz;
    spike.castShadow = true;
    chest.add(spike);
  }

  // 4. Neck & High-Detail Sculpted Masked Skull Head
  const neck = new THREE.Group();
  neck.position.set(0, 0.42, 0.02);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.065, 0);
  neck.add(head);
  buildKillerHead('trapper', head, neck, {
    skinMat,
    primaryMat: leatherMat,
    secondaryMat: maskMat,
    accentMat: metalMat,
    bloodMat,
  });

  // 5. Massive Muscular Arms -> Tapered Forearms + Fingerless Leather Gloves & 5-Fingered Hands!
  const makeArm = (side: -1 | 1): { upper: THREE.Group; forearm: THREE.Group; hand: THREE.Group } => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.282, 0.31, 0);

    const delt = new THREE.Mesh(new THREE.SphereGeometry(0.088, 12, 10), skinMat);
    delt.scale.set(1.0, 1.05, 0.96);
    delt.castShadow = true;
    upper.add(delt);

    const bicep = createAnatomicalLimbMesh(
      0.34,
      [
        [0.0, 0.086],
        [0.36, 0.082],
        [0.72, 0.07],
        [1.0, 0.058],
      ],
      skinMat,
      14,
    );
    upper.add(bicep);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.34, 0);
    upper.add(forearm);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.057, 10, 8), skinMat);
    forearm.add(elbow);

    const lower = createAnatomicalLimbMesh(
      0.3,
      [
        [0.0, 0.06],
        [0.26, 0.068],
        [0.68, 0.052],
        [1.0, 0.044],
      ],
      skinMat,
      12,
    );
    forearm.add(lower);

    // Leather wrist bracer
    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.11, 10), leatherMat);
    bracer.position.y = -0.22;
    forearm.add(bracer);

    const hand = new THREE.Group();
    hand.position.set(0, -0.3, 0);
    forearm.add(hand);

    const sculptedHand = buildSculptedHand({
      side,
      skinMat,
      gloveMat: leatherMat,
      fingerless: true,
      scale: 1.24,
      pose: side === 1 ? 'grip' : 'relaxed',
    });
    hand.add(sculptedHand);

    if (side === 1) {
      const cleaver = new THREE.Group();
      cleaver.position.set(0, -0.08, 0.07);
      cleaver.rotation.x = Math.PI * 0.42;
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.24, 8), leatherMat);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.45, 0.145), metalMat);
      blade.position.set(0, 0.3, 0.02);
      const bloodEdge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.35, 0.04), bloodMat);
      bloodEdge.position.set(0, 0.32, 0.08);
      cleaver.add(handle, blade, bloodEdge);
      hand.add(cleaver);
    }

    chest.add(upper);
    return { upper, forearm, hand };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // 6. Heavy Muscular Legs + Detailed Steel-Toed Industrial Work Boots!
  const makeLeg = (side: -1 | 1): { thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.135, -0.05, 0);

    const upperLeg = createAnatomicalLimbMesh(
      0.5,
      [
        [0.0, 0.11],
        [0.3, 0.104],
        [0.72, 0.088],
        [1.0, 0.072],
      ],
      pantsMat,
      12,
    );
    thigh.add(upperLeg);

    const shin = new THREE.Group();
    shin.position.set(0, -0.5, 0);
    thigh.add(shin);

    const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), leatherMat);
    kneePad.position.z = 0.014;
    shin.add(kneePad);

    const calf = createAnatomicalLimbMesh(
      0.46,
      [
        [0.0, 0.074],
        [0.3, 0.082],
        [0.7, 0.064],
        [1.0, 0.056],
      ],
      pantsMat,
      12,
    );
    shin.add(calf);

    const foot = new THREE.Group();
    foot.position.set(0, -0.46, 0);
    shin.add(foot);

    const boot = buildSculptedFoot({
      side,
      style: 'boot',
      upperMat: leatherMat,
      soleMat: pantsMat,
      accentMat: metalMat,
      scale: 1.24,
      soleBottomY: -0.06,
    });
    foot.add(boot);

    hips.add(thigh);
    return { thigh, shin, foot };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftUpperArm: leftArm.upper,
    leftForearm: leftArm.forearm,
    leftHand: leftArm.hand,
    rightUpperArm: rightArm.upper,
    rightForearm: rightArm.forearm,
    rightHand: rightArm.hand,
    leftThigh: leftLeg.thigh,
    leftShin: leftLeg.shin,
    leftFoot: leftLeg.foot,
    rightThigh: rightLeg.thigh,
    rightShin: rightLeg.shin,
    rightFoot: rightLeg.foot,
    baseHipY,
    killerId: 'trapper',
  };
}

/**
 * 18-Joint High-Detail Articulated Humanoid — The Phantom / Wraith (2.08m)
 * Emaciated skeletal ribcage torso, dorsal spine vertebrae, tattered shroud wraps,
 * gaunt skull face with glowing milky-cyan eyes & teeth, long 5-fingered clawed hands,
 * and gaunt ash-grey 5-toed bare feet!
 */
export function createWraithRig(): ArticulatedCharacterRig {
  const tex = TextureFactory.get();
  const root = new THREE.Group();
  const baseHipY = 1.12;
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const ashSkin = new THREE.MeshStandardMaterial({ color: 0x45484f, roughness: 0.84, metalness: 0.08 });
  const wrapMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    color: 0x1b1d23,
    roughness: 0.94,
  });
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xd9d0bc, roughness: 0.5 });
  const glowEyeMat = new THREE.MeshStandardMaterial({
    color: 0xdcf4ff,
    emissive: 0xaee8ff,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const bellMat = new THREE.MeshStandardMaterial({ color: 0x72767e, roughness: 0.4, metalness: 0.84 });
  const clawMat = new THREE.MeshStandardMaterial({ color: 0x161418, roughness: 0.55 });

  // 1. Narrow Skeletal Pelvis + Tattered Loincloth Strips
  const pelvis = createAnatomicalTorsoMesh(
    0.18,
    [
      [0.0, 0.12],
      [0.5, 0.148],
      [1.0, 0.132],
    ],
    wrapMat,
    1.12,
    0.78,
    12,
  );
  pelvis.position.y = -0.08;
  hips.add(pelvis);

  for (const angle of [-0.5, 0, 0.5, 2.7, -2.7]) {
    const rag = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.44, 0.02), wrapMat);
    rag.position.set(Math.sin(angle) * 0.15, -0.22, Math.cos(angle) * 0.13);
    rag.rotation.y = angle;
    rag.castShadow = true;
    hips.add(rag);
  }

  // 2. Gaunt Sunken Abdomen + Spine Vertebrae
  const spine = new THREE.Group();
  spine.position.y = 0.1;
  hips.add(spine);

  const sunkenWaist = createAnatomicalTorsoMesh(
    0.26,
    [
      [0.0, 0.125],
      [0.45, 0.105],
      [1.0, 0.145],
    ],
    ashSkin,
    1.08,
    0.68,
    12,
  );
  spine.add(sunkenWaist);

  // 3. Emaciated Ribcage Thoracic Chest + Curved 3D Ribs + Exposed Spine + Tattered Mantle!
  const chest = new THREE.Group();
  chest.position.y = 0.24;
  spine.add(chest);

  const torso = createAnatomicalTorsoMesh(
    0.475,
    [
      [0.0, 0.132],
      [0.16, 0.146],
      [0.44, 0.176],
      [0.76, 0.194],
      [0.95, 0.15],
      [1.0, 0.068],
    ],
    ashSkin,
    1.14,
    0.72,
    14,
  );
  torso.position.y = -0.035;
  chest.add(torso);

  // Curved 3D White Bone Ribs arching around chest + Sternum + Dorsal Vertebrae!
  const sternum = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.26, 0.025), boneMat);
  sternum.position.set(0, 0.21, 0.138);
  chest.add(sternum);

  for (let r = 0; r < 5; r++) {
    const y = 0.08 + r * 0.062;
    const ribArc = new THREE.Mesh(new THREE.TorusGeometry(0.148 + r * 0.008, 0.011, 6, 14, Math.PI * 1.15), boneMat);
    ribArc.rotation.x = Math.PI / 2;
    ribArc.rotation.z = -Math.PI * 0.075;
    ribArc.scale.set(1.12, 0.78, 1);
    ribArc.position.set(0, y, 0.01);
    chest.add(ribArc);

    const vertebra = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.026, 0.042), boneMat);
    vertebra.position.set(0, y, -0.135);
    chest.add(vertebra);
  }

  // Draped dark tattered shoulder shroud (open in front so ribcage anatomy stands out clearly!)
  const shroudCape = new THREE.Mesh(
    new THREE.ConeGeometry(0.28, 0.56, 12, 1, true, Math.PI * 0.45, Math.PI * 1.1),
    wrapMat,
  );
  shroudCape.position.set(0, 0.18, -0.04);
  shroudCape.castShadow = true;
  chest.add(shroudCape);

  // 4. Sinewy Neck & Gaunt Skull Head
  const neck = new THREE.Group();
  neck.position.set(0, 0.44, 0.03);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.075, 0);
  neck.add(head);
  buildKillerHead('wraith', head, neck, {
    skinMat: ashSkin,
    primaryMat: wrapMat,
    secondaryMat: boneMat,
    accentMat: glowEyeMat,
    bloodMat: clawMat,
  });

  // 5. Long Spindly Arms + Bandaged Forearms + REAL Elongated 5-Fingered Clawed Hands!
  const makeArm = (side: -1 | 1): { upper: THREE.Group; forearm: THREE.Group; hand: THREE.Group } => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.245, 0.34, 0);

    const shoulderBone = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), ashSkin);
    upper.add(shoulderBone);

    const bicep = createAnatomicalLimbMesh(
      0.37,
      [
        [0.0, 0.06],
        [0.35, 0.052],
        [0.75, 0.044],
        [1.0, 0.04],
      ],
      ashSkin,
      10,
    );
    upper.add(bicep);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.37, 0);
    upper.add(forearm);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 8), ashSkin);
    forearm.add(elbow);

    const lower = createAnatomicalLimbMesh(
      0.32,
      [
        [0.0, 0.046],
        [0.28, 0.048],
        [0.75, 0.036],
        [1.0, 0.03],
      ],
      wrapMat,
      10,
    );
    forearm.add(lower);

    const hand = new THREE.Group();
    hand.position.set(0, -0.32, 0);
    forearm.add(hand);

    const clawHand = buildSculptedHand({
      side,
      skinMat: ashSkin,
      nailMat: clawMat,
      elongated: true,
      scale: 1.15,
      pose: side === 1 ? 'grip' : 'claw',
    });
    hand.add(clawHand);

    if (side === 1) {
      const axe = new THREE.Group();
      axe.position.set(0, -0.09, 0.07);
      axe.rotation.x = Math.PI * 0.44;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.64, 8), boneMat);
      shaft.position.y = 0.2;
      const skullHead = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), boneMat);
      skullHead.position.set(0, 0.46, 0.02);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.24, 0.16), bellMat);
      blade.position.set(0, 0.44, 0.12);
      axe.add(shaft, skullHead, blade);
      hand.add(axe);
    } else {
      const bell = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.18, 12), bellMat);
      bell.position.set(0, -0.09, 0.08);
      hand.add(bell);
    }

    chest.add(upper);
    return { upper, forearm, hand };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // 6. Long Lean Legs + Ash-Wrapped Shins + REAL 5-Toed Bare Feet!
  const makeLeg = (side: -1 | 1): { thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.115, -0.05, 0);

    const upperLeg = createAnatomicalLimbMesh(
      0.54,
      [
        [0.0, 0.076],
        [0.35, 0.068],
        [0.75, 0.056],
        [1.0, 0.048],
      ],
      wrapMat,
      10,
    );
    thigh.add(upperLeg);

    const shin = new THREE.Group();
    shin.position.set(0, -0.54, 0);
    thigh.add(shin);

    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), ashSkin);
    shin.add(knee);

    const calf = createAnatomicalLimbMesh(
      0.47,
      [
        [0.0, 0.05],
        [0.28, 0.056],
        [0.72, 0.042],
        [1.0, 0.036],
      ],
      ashSkin,
      10,
    );
    shin.add(calf);

    const foot = new THREE.Group();
    foot.position.set(0, -0.47, 0);
    shin.add(foot);

    const bareFoot = buildSculptedFoot({
      side,
      style: 'barefoot',
      upperMat: ashSkin,
      accentMat: clawMat,
      scale: 1.18,
      soleBottomY: -0.06,
    });
    foot.add(bareFoot);

    hips.add(thigh);
    return { thigh, shin, foot };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftUpperArm: leftArm.upper,
    leftForearm: leftArm.forearm,
    leftHand: leftArm.hand,
    rightUpperArm: rightArm.upper,
    rightForearm: rightArm.forearm,
    rightHand: rightArm.hand,
    leftThigh: leftLeg.thigh,
    leftShin: leftLeg.shin,
    leftFoot: leftLeg.foot,
    rightThigh: rightLeg.thigh,
    rightShin: rightLeg.shin,
    rightFoot: rightLeg.foot,
    baseHipY,
    killerId: 'wraith',
  };
}

/**
 * 18-Joint High-Detail Articulated Humanoid — The Woodsman / Huntress (1.98m)
 * Sculpted Slavic hunter tunic, fur shoulder mantle, belted hatchet holsters, layered peasant skirt,
 * Ceramic Hare Mask with rabbit snout, concave ears & peering human eyes over headscarf,
 * 5-fingered fingerless-gloved hands, and detailed laced forest boots!
 */
export function createHuntressRig(): ArticulatedCharacterRig {
  const tex = TextureFactory.get();
  const root = new THREE.Group();
  const baseHipY = 1.04;
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xbf9982, roughness: 0.68 });
  const coatMat = new THREE.MeshStandardMaterial({
    map: tex.woodSet.map,
    color: 0x2f3b35,
    roughness: 0.88,
  });
  const furMat = new THREE.MeshStandardMaterial({ color: 0x4b4036, roughness: 0.96 });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x3f2c25, roughness: 0.9 });
  const maskMat = new THREE.MeshStandardMaterial({ color: 0xe8e0d3, roughness: 0.46 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x201713, roughness: 0.64 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x161414, roughness: 0.9 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x7b828a, roughness: 0.32, metalness: 0.86 });
  const bloodMat = new THREE.MeshStandardMaterial({ color: 0x820c0c, roughness: 0.22 });

  // 1. Pelvis + Layered Peasant Skirt + Thick Hatchet Belt & Holstered Throwing Axes!
  const pelvis = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.42, 14), skirtMat);
  pelvis.position.y = -0.07;
  pelvis.castShadow = true;
  hips.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.195, 0.068, 16), leatherMat);
  belt.scale.set(1.1, 1, 0.84);
  belt.position.y = 0.082;
  hips.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.062, 0.025), metalMat);
  buckle.position.set(0, 0.082, 0.165);
  hips.add(buckle);

  for (const hx of [-0.21, 0.21]) {
    const hGrp = new THREE.Group();
    hGrp.position.set(hx, 0.02, 0.04);
    hGrp.rotation.z = hx > 0 ? -0.18 : 0.18;
    const hHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.24, 6), leatherMat);
    const hBlade = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.1, 0.11), metalMat);
    hBlade.position.set(0, -0.09, 0.04);
    hGrp.add(hHandle, hBlade);
    hips.add(hGrp);
  }

  // 2. Lumbar Spine -> Fitted Belted Tunic Waist
  const spine = new THREE.Group();
  spine.position.y = 0.095;
  hips.add(spine);

  const waist = createAnatomicalTorsoMesh(
    0.24,
    [
      [0.0, 0.165],
      [0.45, 0.155],
      [1.0, 0.178],
    ],
    coatMat,
    1.08,
    0.8,
    14,
  );
  spine.add(waist);

  // 3. Broad Rugged Hunter Chest + Fur Mantle Shawl + Crossed Leather Bandolier!
  const chest = new THREE.Group();
  chest.position.y = 0.22;
  spine.add(chest);

  const torso = createAnatomicalTorsoMesh(
    0.435,
    [
      [0.0, 0.168],
      [0.18, 0.184],
      [0.44, 0.202],
      [0.76, 0.212],
      [0.94, 0.162],
      [1.0, 0.085],
    ],
    coatMat,
    1.14,
    0.82,
    16,
  );
  torso.position.y = -0.035;
  chest.add(torso);

  // Draped ragged fur mantle across upper chest & shoulders
  const furMantle = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.052, 8, 16), furMat);
  furMantle.rotation.x = Math.PI / 2;
  furMantle.scale.set(1.22, 0.92, 1.0);
  furMantle.position.set(0, 0.34, -0.01);
  furMantle.castShadow = true;
  chest.add(furMantle);

  // Diagonal leather hatchet bandolier across torso
  const bandolier = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.44, 0.34), leatherMat);
  bandolier.position.set(0, 0.19, 0.01);
  bandolier.rotation.z = 0.56;
  chest.add(bandolier);

  // 4. Neck & High-Detail Hare-Mask Head
  const neck = new THREE.Group();
  neck.position.set(0, 0.4, 0.02);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.065, 0);
  neck.add(head);
  buildKillerHead('huntress', head, neck, {
    skinMat,
    primaryMat: coatMat,
    secondaryMat: maskMat,
    accentMat: metalMat,
    bloodMat,
  });

  // 5. Muscular Hunter Arms + Leather Bracers + REAL 5-Fingered Hands!
  const makeArm = (side: -1 | 1): { upper: THREE.Group; forearm: THREE.Group; hand: THREE.Group } => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.265, 0.3, 0);

    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 10), coatMat);
    shoulder.castShadow = true;
    upper.add(shoulder);

    const bicep = createAnatomicalLimbMesh(
      0.32,
      [
        [0.0, 0.072],
        [0.38, 0.068],
        [0.75, 0.058],
        [1.0, 0.05],
      ],
      coatMat,
      12,
    );
    upper.add(bicep);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.32, 0);
    upper.add(forearm);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), coatMat);
    forearm.add(elbow);

    const lower = createAnatomicalLimbMesh(
      0.28,
      [
        [0.0, 0.052],
        [0.28, 0.056],
        [0.72, 0.045],
        [1.0, 0.038],
      ],
      coatMat,
      12,
    );
    forearm.add(lower);

    const bracer = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.042, 0.1, 10), leatherMat);
    bracer.position.y = -0.21;
    forearm.add(bracer);

    const hand = new THREE.Group();
    hand.position.set(0, -0.28, 0);
    forearm.add(hand);

    const sculptedHand = buildSculptedHand({
      side,
      skinMat,
      gloveMat: leatherMat,
      fingerless: true,
      scale: 1.12,
      pose: side === 1 ? 'grip' : 'relaxed',
    });
    hand.add(sculptedHand);

    if (side === 1) {
      const axe = new THREE.Group();
      axe.position.set(0, -0.08, 0.07);
      axe.rotation.x = Math.PI * 0.42;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.72, 8), skirtMat);
      shaft.position.y = 0.26;
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.26, 0.22), metalMat);
      blade.position.set(0, 0.56, 0.1);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.22, 0.04), bloodMat);
      edge.position.set(0, 0.56, 0.2);
      axe.add(shaft, blade, edge);
      hand.add(axe);
    }

    chest.add(upper);
    return { upper, forearm, hand };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // 6. Rugged Hunter Legs + Detailed Laced Leather Forest Boots!
  const makeLeg = (side: -1 | 1): { thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.12, -0.05, 0);

    const upperLeg = createAnatomicalLimbMesh(
      0.49,
      [
        [0.0, 0.095],
        [0.35, 0.088],
        [0.75, 0.074],
        [1.0, 0.062],
      ],
      darkMat,
      12,
    );
    thigh.add(upperLeg);

    const shin = new THREE.Group();
    shin.position.set(0, -0.49, 0);
    thigh.add(shin);

    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.062, 8, 8), darkMat);
    shin.add(knee);

    const calf = createAnatomicalLimbMesh(
      0.44,
      [
        [0.0, 0.064],
        [0.3, 0.072],
        [0.72, 0.055],
        [1.0, 0.048],
      ],
      darkMat,
      12,
    );
    shin.add(calf);

    const foot = new THREE.Group();
    foot.position.set(0, -0.44, 0);
    shin.add(foot);

    const boot = buildSculptedFoot({
      side,
      style: 'boot',
      upperMat: leatherMat,
      soleMat: darkMat,
      accentMat: furMat,
      scale: 1.14,
      soleBottomY: -0.06,
    });
    foot.add(boot);

    hips.add(thigh);
    return { thigh, shin, foot };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftUpperArm: leftArm.upper,
    leftForearm: leftArm.forearm,
    leftHand: leftArm.hand,
    rightUpperArm: rightArm.upper,
    rightForearm: rightArm.forearm,
    rightHand: rightArm.hand,
    leftThigh: leftLeg.thigh,
    leftShin: leftLeg.shin,
    leftFoot: leftLeg.foot,
    rightThigh: rightLeg.thigh,
    rightShin: rightLeg.shin,
    rightFoot: rightLeg.foot,
    baseHipY,
    killerId: 'huntress',
  };
}

/**
 * 18-Joint High-Detail Articulated Humanoid — The Ravager / Hillbilly (2.04m)
 * Hunched farmhand torso with denim overalls (bib, brass buttons, crossed shoulder straps),
 * unmistakable asymmetrical mutated horror face (glaring + drooping milky eye, crooked nose, snarling teeth),
 * thick bare muscular arms with 5-fingered gripping hands, and muddy steel-toed farm boots!
 */
export function createHillbillyRig(): ArticulatedCharacterRig {
  const tex = TextureFactory.get();
  const root = new THREE.Group();
  const baseHipY = 1.06;
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xa28672, roughness: 0.74 });
  const denimMat = new THREE.MeshStandardMaterial({ color: 0x283546, roughness: 0.88 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0x765b48, roughness: 0.92 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.76 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x151210, roughness: 0.94 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xb99142, roughness: 0.34, metalness: 0.82 });
  const sawBodyMat = new THREE.MeshStandardMaterial({ color: 0xc27a22, roughness: 0.48, metalness: 0.45 });
  const metalMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    color: 0x6c7278,
    roughness: 0.36,
    metalness: 0.86,
  });
  const bloodMat = new THREE.MeshStandardMaterial({ color: 0x8a0a0a, roughness: 0.22 });

  // 1. Pelvis + Denim Overalls Waist + Rope Belt
  const pelvis = createAnatomicalTorsoMesh(
    0.2,
    [
      [0.0, 0.16],
      [0.48, 0.184],
      [1.0, 0.172],
    ],
    denimMat,
    1.16,
    0.88,
    14,
  );
  pelvis.position.y = -0.09;
  hips.add(pelvis);

  const ropeBelt = new THREE.Mesh(new THREE.TorusGeometry(0.182, 0.018, 6, 16), shirtMat);
  ropeBelt.rotation.x = Math.PI / 2;
  ropeBelt.scale.set(1.16, 0.88, 1);
  ropeBelt.position.y = 0.08;
  hips.add(ropeBelt);

  // 2. Lumbar Spine -> Torso
  const spine = new THREE.Group();
  spine.position.y = 0.1;
  hips.add(spine);

  const abdomen = createAnatomicalTorsoMesh(
    0.25,
    [
      [0.0, 0.172],
      [0.5, 0.178],
      [1.0, 0.194],
    ],
    shirtMat,
    1.14,
    0.85,
    14,
  );
  spine.add(abdomen);

  // 3. Hunched Farmhand Chest + Torn Flannel Collar + Detailed Denim Overalls Bib, Pocket & Straps!
  const chest = new THREE.Group();
  chest.position.y = 0.22;
  spine.add(chest);

  const torso = createAnatomicalTorsoMesh(
    0.455,
    [
      [0.0, 0.184],
      [0.18, 0.198],
      [0.42, 0.218],
      [0.76, 0.232],
      [0.94, 0.178],
      [1.0, 0.095],
    ],
    shirtMat,
    1.18,
    0.86,
    16,
  );
  torso.position.y = -0.035;
  chest.add(torso);

  // Hunched asymmetrical mutated muscle hump on right trapezius
  const hump = new THREE.Mesh(new THREE.SphereGeometry(0.115, 10, 8), shirtMat);
  hump.scale.set(1.1, 0.9, 1.0);
  hump.position.set(0.11, 0.34, -0.07);
  chest.add(hump);

  // Front Denim Overalls Bib + Chest Pocket + Two Brass Buttons + Crossed Over-the-Shoulder Straps!
  const bib = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.05), denimMat);
  bib.position.set(0, 0.13, 0.182);
  bib.castShadow = true;
  chest.add(bib);

  const bibPocket = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.02), denimMat);
  bibPocket.position.set(0, 0.15, 0.208);
  chest.add(bibPocket);

  for (const side of [-1, 1]) {
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.015, 8), brassMat);
    btn.rotation.x = Math.PI / 2;
    btn.position.set(side * 0.11, 0.265, 0.21);
    chest.add(btn);

    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.44, 0.36), denimMat);
    strap.position.set(side * 0.115, 0.21, -0.005);
    strap.rotation.z = side * 0.08;
    chest.add(strap);
  }

  // Torn flannel shirt collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.026, 6, 14, Math.PI * 1.4), shirtMat);
  collar.rotation.x = Math.PI / 2;
  collar.rotation.z = Math.PI * 0.8;
  collar.position.set(0.02, 0.39, 0.02);
  chest.add(collar);

  // 4. Twisted Neck & Unmistakable Mutated Horror Face!
  const neck = new THREE.Group();
  neck.position.set(0.03, 0.41, 0.055);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.065, 0);
  neck.add(head);
  buildKillerHead('hillbilly', head, neck, {
    skinMat,
    primaryMat: denimMat,
    secondaryMat: shirtMat,
    accentMat: metalMat,
    bloodMat,
  });

  // 5. Bare Scarred Muscular Arms + Rolled Flannel Sleeves + REAL 5-Fingered Gripping Hands!
  const makeArm = (side: -1 | 1): { upper: THREE.Group; forearm: THREE.Group; hand: THREE.Group } => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.285, 0.31 + (side === 1 ? 0.03 : 0), 0);

    const sleeveCap = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), shirtMat);
    sleeveCap.castShadow = true;
    upper.add(sleeveCap);

    const shortSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.078, 0.14, 10), shirtMat);
    shortSleeve.position.y = -0.07;
    upper.add(shortSleeve);

    const bicep = createAnatomicalLimbMesh(
      0.34,
      [
        [0.0, 0.074],
        [0.42, 0.078],
        [0.75, 0.068],
        [1.0, 0.055],
      ],
      skinMat,
      12,
    );
    upper.add(bicep);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.34, 0);
    upper.add(forearm);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), skinMat);
    forearm.add(elbow);

    const lower = createAnatomicalLimbMesh(
      0.3,
      [
        [0.0, 0.058],
        [0.28, 0.065],
        [0.72, 0.05],
        [1.0, 0.042],
      ],
      skinMat,
      12,
    );
    forearm.add(lower);

    const hand = new THREE.Group();
    hand.position.set(0, -0.3, 0);
    forearm.add(hand);

    const sculptedHand = buildSculptedHand({
      side,
      skinMat,
      scale: 1.2,
      pose: 'grip',
    });
    hand.add(sculptedHand);

    if (side === 1) {
      const mallet = new THREE.Group();
      mallet.position.set(0, -0.08, 0.07);
      mallet.rotation.x = Math.PI * 0.42;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.56, 8), shirtMat);
      shaft.position.y = 0.2;
      const headBlock = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.11, 0.22), metalMat);
      headBlock.position.set(0, 0.46, 0.04);
      mallet.add(shaft, headBlock);
      hand.add(mallet);
    } else {
      const saw = new THREE.Group();
      saw.position.set(0, -0.07, 0.18);
      const motor = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.28), sawBodyMat);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.11, 0.58), metalMat);
      bar.position.set(0, -0.02, 0.4);
      const chainBlood = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.03, 0.48), bloodMat);
      chainBlood.position.set(0, 0.04, 0.4);
      saw.add(motor, bar, chainBlood);
      hand.add(saw);
    }

    chest.add(upper);
    return { upper, forearm, hand };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // 6. Heavy Denim Overalls Legs + Muddy Steel-Toed Farm Boots!
  const makeLeg = (side: -1 | 1): { thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.13, -0.05, 0);

    const upperLeg = createAnatomicalLimbMesh(
      0.5,
      [
        [0.0, 0.105],
        [0.35, 0.098],
        [0.75, 0.084],
        [1.0, 0.068],
      ],
      denimMat,
      12,
    );
    thigh.add(upperLeg);

    const shin = new THREE.Group();
    shin.position.set(0, -0.5, 0);
    thigh.add(shin);

    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.068, 8, 8), denimMat);
    shin.add(knee);

    const calf = createAnatomicalLimbMesh(
      0.45,
      [
        [0.0, 0.07],
        [0.3, 0.078],
        [0.72, 0.062],
        [1.0, 0.054],
      ],
      denimMat,
      12,
    );
    shin.add(calf);

    const foot = new THREE.Group();
    foot.position.set(0, -0.45, 0);
    shin.add(foot);

    const boot = buildSculptedFoot({
      side,
      style: 'boot',
      upperMat: bootMat,
      soleMat,
      accentMat: metalMat,
      scale: 1.22,
      soleBottomY: -0.06,
    });
    foot.add(boot);

    hips.add(thigh);
    return { thigh, shin, foot };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftUpperArm: leftArm.upper,
    leftForearm: leftArm.forearm,
    leftHand: leftArm.hand,
    rightUpperArm: rightArm.upper,
    rightForearm: rightArm.forearm,
    rightHand: rightArm.hand,
    leftThigh: leftLeg.thigh,
    leftShin: leftLeg.shin,
    leftFoot: leftLeg.foot,
    rightThigh: rightLeg.thigh,
    rightShin: rightLeg.shin,
    rightFoot: rightLeg.foot,
    baseHipY,
    killerId: 'hillbilly',
  };
}

/**
 * 18-Joint High-Detail Articulated Killer #5 — The Pale Matron / Nurse (1.96m floating)
 * Tailored 1950s asylum nurse uniform (fitted corset waist, pleated flared skirt, bloodied white apron w/ cross & back bow),
 * Wet-gauze shrouded head with unmistakable facial relief, neck ligature & starched Nurse Cap,
 * Slender arms with 5-fingered ghostly hands (Bone Saw + spectral Blink orb), and dangling 5-toed bare feet!
 */
export function createNurseRig(): ArticulatedCharacterRig {
  const root = new THREE.Group();
  const baseHipY = 1.12; // Floats hauntingly ~0.22m off the ground!
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const paleSkinMat = new THREE.MeshStandardMaterial({ color: 0xb0b3ad, roughness: 0.72 });
  const dressMat = new THREE.MeshStandardMaterial({ color: 0x566468, roughness: 0.88 });
  const apronMat = new THREE.MeshStandardMaterial({ color: 0xacb3af, roughness: 0.9 });
  const veilMat = new THREE.MeshStandardMaterial({ color: 0x8e9592, roughness: 0.94 });
  const bloodMat = new THREE.MeshStandardMaterial({ color: 0x6b1014, roughness: 0.32, metalness: 0.12 });
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x9aa4ae, roughness: 0.28, metalness: 0.88 });
  const darkNailMat = new THREE.MeshStandardMaterial({ color: 0x241d22, roughness: 0.55 });
  const spiritOrbMat = new THREE.MeshStandardMaterial({
    color: 0xa5f3fc,
    emissive: 0x22d3ee,
    emissiveIntensity: 1.8,
    transparent: true,
    opacity: 0.78,
    roughness: 0.2,
  });

  // 1. Flared Tattered 1950s Nurse Dress Skirt + Starched Blood-Stained Apron Hem + Back Tie Bow
  const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.74, 14, 1, true), dressMat);
  skirt.position.set(0, -0.32, 0);
  skirt.castShadow = true;
  hips.add(skirt);

  const waistBand = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.17, 0.06, 14), apronMat);
  waistBand.scale.set(1.06, 1, 0.82);
  waistBand.position.y = 0.06;
  hips.add(waistBand);

  // Back apron sash knot & trailing tails
  const sashBow = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.06, 0.05), apronMat);
  sashBow.position.set(0, 0.04, -0.15);
  hips.add(sashBow);

  const apronHem = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.5, 0.04), apronMat);
  apronHem.position.set(0, -0.22, 0.16);
  apronHem.rotation.x = -0.18;
  hips.add(apronHem);

  const bloodSplatter = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.046), bloodMat);
  bloodSplatter.position.set(0.04, -0.31, 0.175);
  bloodSplatter.rotation.x = -0.18;
  hips.add(bloodSplatter);

  // 2. Fitted Hourglass Nurse Waist
  const spine = new THREE.Group();
  spine.position.y = 0.08;
  hips.add(spine);

  const waist = createAnatomicalTorsoMesh(
    0.25,
    [
      [0.0, 0.152],
      [0.45, 0.132],
      [1.0, 0.156],
    ],
    dressMat,
    1.04,
    0.76,
    14,
  );
  spine.add(waist);

  // 3. Tailored Nurse Bodice + Apron Bib + Crossed Straps + Collar + Crimson Cross Emblem
  const chest = new THREE.Group();
  chest.position.y = 0.24;
  spine.add(chest);

  const torso = createAnatomicalTorsoMesh(
    0.395,
    [
      [0.0, 0.146],
      [0.18, 0.158],
      [0.45, 0.175],
      [0.76, 0.178],
      [0.95, 0.132],
      [1.0, 0.064],
    ],
    dressMat,
    1.08,
    0.78,
    16,
  );
  torso.position.y = -0.035;
  chest.add(torso);

  const bib = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.045), apronMat);
  bib.position.set(0, 0.145, 0.145);
  chest.add(bib);

  for (const side of [-1, 1]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.34, 0.28), apronMat);
    strap.position.set(side * 0.098, 0.18, 0.0);
    chest.add(strap);
  }

  const nurseCollar = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.022, 6, 14, Math.PI * 1.5), apronMat);
  nurseCollar.rotation.x = Math.PI / 2;
  nurseCollar.rotation.z = Math.PI * 0.75;
  nurseCollar.position.set(0, 0.34, 0.005);
  chest.add(nurseCollar);

  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.105, 0.015), bloodMat);
  crossV.position.set(0, 0.18, 0.172);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.028, 0.015), bloodMat);
  crossH.position.set(0, 0.18, 0.172);
  chest.add(crossV, crossH);

  // 4. Slender Neck w/ Ligature & Wet-Gauze Shrouded Head + Folded Nurse Cap!
  const neck = new THREE.Group();
  neck.position.set(0, 0.355, 0.015);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.075, 0.015);
  neck.add(head);
  buildKillerHead('nurse', head, neck, {
    skinMat: paleSkinMat,
    primaryMat: veilMat,
    secondaryMat: apronMat,
    accentMat: spiritOrbMat,
    bloodMat,
  });

  // 5. Puffed Nurse Sleeves -> Slender Bare Forearms -> REAL 5-Fingered Ghostly Hands!
  const makeArm = (side: -1 | 1) => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.225, 0.285, 0);

    // Puffed vintage nurse sleeve cap
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 10), dressMat);
    puff.castShadow = true;
    upper.add(puff);

    const sleeve = createAnatomicalLimbMesh(
      0.16,
      [
        [0.0, 0.068],
        [0.5, 0.062],
        [1.0, 0.048],
      ],
      dressMat,
      10,
    );
    upper.add(sleeve);

    const upperBare = createAnatomicalLimbMesh(
      0.32,
      [
        [0.0, 0.048],
        [0.5, 0.046],
        [1.0, 0.038],
      ],
      paleSkinMat,
      10,
    );
    upper.add(upperBare);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.32, 0);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 8), paleSkinMat);
    forearm.add(elbow);

    const fMesh = createAnatomicalLimbMesh(
      0.3,
      [
        [0.0, 0.04],
        [0.28, 0.044],
        [0.72, 0.033],
        [1.0, 0.026],
      ],
      paleSkinMat,
      10,
    );
    forearm.add(fMesh);

    // Gauze bandage wrapped around wrist
    const wristWrap = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.08, 10), veilMat);
    wristWrap.position.y = -0.24;
    forearm.add(wristWrap);

    const hand = new THREE.Group();
    hand.position.set(0, -0.3, 0);

    const ghostlyHand = buildSculptedHand({
      side,
      skinMat: paleSkinMat,
      nailMat: darkNailMat,
      elongated: true,
      scale: 0.98,
      pose: side === 1 ? 'grip' : 'claw',
    });
    hand.add(ghostlyHand);

    if (side === 1) {
      // Surgical Bone Saw in right hand
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.18, 8), bloodMat);
      handle.rotation.x = Math.PI / 2;
      handle.position.set(0, -0.07, 0.07);
      const sawBlade = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.08, 0.44), bladeMat);
      sawBlade.position.set(0, -0.07, 0.33);
      const bloodEdge = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.024, 0.38), bloodMat);
      bloodEdge.position.set(0, -0.105, 0.33);
      hand.add(handle, sawBlade, bloodEdge);
    } else {
      // Glowing Spectral Blink Orb clutched inside her 5 spectral fingers!
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 10), spiritOrbMat);
      orb.position.set(-side * 0.03, -0.1, 0.05);
      hand.add(orb);
    }

    forearm.add(hand);
    upper.add(forearm);
    chest.add(upper);
    return { upper, forearm, hand };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // 6. Slender Floating Legs + REAL 5-Toed Pale Bare Feet dangling hauntingly downward!
  const makeLeg = (side: -1 | 1) => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.095, -0.06, 0);
    const tMesh = createAnatomicalLimbMesh(
      0.36,
      [
        [0.0, 0.068],
        [0.5, 0.058],
        [1.0, 0.046],
      ],
      paleSkinMat,
      10,
    );
    thigh.add(tMesh);

    const shin = new THREE.Group();
    shin.position.set(0, -0.36, 0);
    const sMesh = createAnatomicalLimbMesh(
      0.38,
      [
        [0.0, 0.046],
        [0.3, 0.052],
        [0.75, 0.036],
        [1.0, 0.03],
      ],
      paleSkinMat,
      10,
    );
    shin.add(sMesh);

    const foot = new THREE.Group();
    foot.position.set(0, -0.38, 0);

    const bareFoot = buildSculptedFoot({
      side,
      style: 'barefoot',
      upperMat: paleSkinMat,
      accentMat: darkNailMat,
      scale: 0.94,
      soleBottomY: -0.04,
    });
    // Point toes hauntingly downward while floating above the floor!
    bareFoot.rotation.x = 0.58;
    foot.add(bareFoot);

    shin.add(foot);
    thigh.add(shin);
    hips.add(thigh);
    return { thigh, shin, foot };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  return {
    root,
    hips,
    spine,
    chest,
    neck,
    head,
    leftUpperArm: leftArm.upper,
    leftForearm: leftArm.forearm,
    leftHand: leftArm.hand,
    rightUpperArm: rightArm.upper,
    rightForearm: rightArm.forearm,
    rightHand: rightArm.hand,
    leftThigh: leftLeg.thigh,
    leftShin: leftLeg.shin,
    leftFoot: leftLeg.foot,
    rightThigh: rightLeg.thigh,
    rightShin: rightLeg.shin,
    rightFoot: rightLeg.foot,
    baseHipY,
    killerId: 'nurse',
  };
}

export function createKillerRigById(killerId: KillerId): ArticulatedCharacterRig {
  switch (killerId) {
    case 'wraith':
      return createWraithRig();
    case 'huntress':
      return createHuntressRig();
    case 'hillbilly':
      return createHillbillyRig();
    case 'nurse':
      return createNurseRig();
    case 'trapper':
    default:
      return createTrapperRig();
  }
}

const FALLBACK_KINEMATIC_CTX = createDefaultKinematicContext(false);

/**
 * 18-Joint Biomechanical Procedural Skeletal Animator (delegates to CharacterKinematics).
 * Accepts optional per-character KinematicContext for velocity-matched strides,
 * turn banking, over-the-shoulder look-at, 3D held items, and synchronized actions!
 */
export function animateArticulatedRig(
  rig: ArticulatedCharacterRig,
  state: DBDAnimState,
  time: number,
  dt: number,
  kinematics?: KinematicContext,
): void {
  if (kinematics) {
    updateBiomechanicalRig(rig, state, time, dt, kinematics);
    return;
  }
  FALLBACK_KINEMATIC_CTX.isKiller = Boolean(rig.killerId);
  FALLBACK_KINEMATIC_CTX.killerId = rig.killerId;
  FALLBACK_KINEMATIC_CTX.speed = 0;
  FALLBACK_KINEMATIC_CTX.turnRate = 0;
  FALLBACK_KINEMATIC_CTX.accelLean = 0;
  FALLBACK_KINEMATIC_CTX.lookYawOffset = 0;
  FALLBACK_KINEMATIC_CTX.lookPitch = 0;
  FALLBACK_KINEMATIC_CTX.actionProgress = 0;
  FALLBACK_KINEMATIC_CTX.hitFlinch = 0;
  FALLBACK_KINEMATIC_CTX.landingSquash = 0;
  updateBiomechanicalRig(rig, state, time, dt, FALLBACK_KINEMATIC_CTX);
}

/**
 * Helper to mount a clearly sculpted 5-fingered First-Person Killer forearm & hand onto FPS weapon/power viewmodels!
 */
function buildFpsKillerForearmHand(opts: {
  side: -1 | 1;
  skinMat: THREE.Material;
  gloveMat?: THREE.Material;
  sleeveMat?: THREE.Material;
  fingerless?: boolean;
  elongated?: boolean;
  pose?: 'grip' | 'claw';
}): THREE.Group {
  const grp = new THREE.Group();
  const armMat = opts.sleeveMat ?? opts.skinMat;
  const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.056, 0.34, 10), armMat);
  forearm.rotation.x = Math.PI / 2;
  forearm.position.set(opts.side * 0.01, -0.06, 0.2);
  grp.add(forearm);

  const hand = buildSculptedHand({
    side: opts.side,
    skinMat: opts.skinMat,
    gloveMat: opts.gloveMat,
    fingerless: opts.fingerless,
    elongated: opts.elongated,
    pose: opts.pose ?? 'grip',
    scale: 1.16,
  });
  // Orient hand forward along -Z (camera look direction) so thumb & 4 fingers visibly wrap the weapon/orb!
  hand.rotation.set(Math.PI * 0.5, 0, opts.side * 0.18);
  hand.position.set(0, -0.04, 0.04);
  grp.add(hand);
  return grp;
}

/**
 * First-Person Killer Weapon Viewmodel (High-Detail PBR Serrated Bloodied Cleaver + 5-Fingered Gloved Hand!)
 */
export function createKillerViewModel(): THREE.Group {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: 0x947e70, roughness: 0.72 });
  const gloveMat = new THREE.MeshStandardMaterial({
    color: 0x261f1c,
    normalMap: tex.ironSet.normalMap,
    roughness: 0.78,
  });
  const handleMat = new THREE.MeshStandardMaterial({
    map: tex.woodSet.map,
    normalMap: tex.woodSet.normalMap,
    color: 0x452b1b,
    roughness: 0.86,
  });
  const bladeMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    roughnessMap: tex.ironSet.roughnessMap,
    color: 0x828890,
    roughness: 0.32,
    metalness: 0.88,
  });
  const bloodMat = new THREE.MeshStandardMaterial({
    color: 0x7b0808,
    roughness: 0.18,
    metalness: 0.16,
  });

  // Sculpted Forearm + 5-Fingered Fingerless-Gloved Hand gripping cleaver handle!
  group.add(
    buildFpsKillerForearmHand({
      side: 1,
      skinMat,
      gloveMat,
      sleeveMat: skinMat,
      fingerless: true,
      pose: 'grip',
    }),
  );

  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.26, 10), handleMat);
  handle.position.set(0, 0.02, -0.04);
  handle.rotation.x = 0.25;
  group.add(handle);

  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.4, 0.145), bladeMat);
  blade.position.set(0, 0.27, -0.105);
  blade.rotation.x = 0.18;
  group.add(blade);

  // Rivets & notched back spine
  for (let i = 0; i < 3; i++) {
    const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.024, 6), bladeMat);
    rivet.rotation.z = Math.PI / 2;
    rivet.position.set(0, -0.02 + i * 0.055, -0.025 - i * 0.014);
    group.add(rivet);
  }

  // Wet glistening blood along cutting edge
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.3, 0.038), bloodMat);
  edge.position.set(0, 0.29, -0.162);
  edge.rotation.x = 0.18;
  group.add(edge);

  group.position.set(0.36, -0.34, -0.52);
  group.rotation.set(0.1, -0.18, 0.14);

  return group;
}

/**
 * First-Person Killer Weapon + Power Off-Hand Viewmodel Bundle for all 5 Playable Killers (with 5-Fingered Hands!)
 */
export function createKillerViewModelById(killerId: KillerId): KillerViewModelBundle {
  const tex = TextureFactory.get();
  const root = new THREE.Group();

  const bladeMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    roughnessMap: tex.ironSet.roughnessMap,
    color: 0x828890,
    roughness: 0.32,
    metalness: 0.88,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: tex.woodSet.map,
    normalMap: tex.woodSet.normalMap,
    color: 0x4b301f,
    roughness: 0.85,
  });
  const bloodMat = new THREE.MeshStandardMaterial({
    color: 0x800a0a,
    roughness: 0.2,
    metalness: 0.14,
  });
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xd8ceb8, roughness: 0.54 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x261f1c, roughness: 0.8 });

  if (killerId === 'trapper') {
    const primaryWeapon = createKillerViewModel();
    root.add(primaryWeapon);

    const trapSkin = new THREE.MeshStandardMaterial({ color: 0x947e70, roughness: 0.72 });
    const trapHand = new THREE.Group();
    trapHand.add(
      buildFpsKillerForearmHand({
        side: -1,
        skinMat: trapSkin,
        gloveMat,
        sleeveMat: trapSkin,
        fingerless: true,
        pose: 'grip',
      }),
    );
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.02, 8, 14), bladeMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0.02, -0.01, -0.08);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8), bloodMat);
    plate.position.set(0.02, -0.01, -0.08);
    trapHand.add(ring, plate);
    trapHand.position.set(-0.34, -0.42, -0.56);
    trapHand.visible = false;
    root.add(trapHand);
    return { root, primaryWeapon, secondaryPower: trapHand };
  }

  if (killerId === 'wraith') {
    const ashSkin = new THREE.MeshStandardMaterial({ color: 0x45484f, roughness: 0.84 });
    const wrapMat = new THREE.MeshStandardMaterial({ color: 0x1b1d23, roughness: 0.92 });

    // Primary: Azarov's Skull-Spine Axe gripped by Wraith's 5-fingered clawed ash hand!
    const primaryWeapon = new THREE.Group();
    primaryWeapon.add(
      buildFpsKillerForearmHand({
        side: 1,
        skinMat: ashSkin,
        sleeveMat: wrapMat,
        elongated: true,
        pose: 'grip',
      }),
    );
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.52, 8), boneMat);
    shaft.position.set(0, 0.1, -0.04);
    shaft.rotation.x = 0.22;
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), boneMat);
    skull.position.set(0, 0.34, -0.1);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.26, 0.17), bladeMat);
    blade.position.set(0, 0.32, -0.19);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.22, 0.036), bloodMat);
    edge.position.set(0, 0.32, -0.26);
    primaryWeapon.add(shaft, skull, blade, edge);
    primaryWeapon.position.set(0.36, -0.34, -0.52);
    primaryWeapon.rotation.set(0.1, -0.18, 0.14);
    root.add(primaryWeapon);

    // Secondary: Hollow Bell held in Wraith's clawed left hand!
    const bellGroup = new THREE.Group();
    bellGroup.add(
      buildFpsKillerForearmHand({
        side: -1,
        skinMat: ashSkin,
        sleeveMat: wrapMat,
        elongated: true,
        pose: 'grip',
      }),
    );
    const bellCone = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 12), bladeMat);
    bellCone.position.set(0, 0.04, -0.04);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.16, 8), woodMat);
    handle.position.set(0, 0.2, -0.04);
    const striker = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.26, 6), boneMat);
    striker.position.set(0.11, 0.04, 0.0);
    striker.rotation.z = 0.55;
    bellGroup.add(bellCone, handle, striker);
    bellGroup.position.set(-0.36, -0.36, -0.55);
    root.add(bellGroup);

    return { root, primaryWeapon, secondaryPower: bellGroup };
  }

  if (killerId === 'huntress') {
    const huntSkin = new THREE.MeshStandardMaterial({ color: 0xbf9982, roughness: 0.68 });
    const coatSleeve = new THREE.MeshStandardMaterial({ color: 0x2f3b35, roughness: 0.88 });

    // Primary: Broad Woodcutter Axe gripped by 5-fingered hunter hand!
    const primaryWeapon = new THREE.Group();
    primaryWeapon.add(
      buildFpsKillerForearmHand({
        side: 1,
        skinMat: huntSkin,
        gloveMat,
        sleeveMat: coatSleeve,
        fingerless: true,
        pose: 'grip',
      }),
    );
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.58, 10), woodMat);
    shaft.position.set(0, 0.14, -0.04);
    shaft.rotation.x = 0.2;
    const headBlade = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.24, 0.22), bladeMat);
    headBlade.position.set(0, 0.38, -0.15);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.22, 0.04), bloodMat);
    edge.position.set(0, 0.38, -0.25);
    primaryWeapon.add(shaft, headBlade, edge);
    primaryWeapon.position.set(0.38, -0.35, -0.54);
    primaryWeapon.rotation.set(0.1, -0.16, 0.12);
    root.add(primaryWeapon);

    // Secondary: Left-Hand Throwing Hatchet held firmly in 5-fingered left hand!
    const hatchetHand = new THREE.Group();
    hatchetHand.add(
      buildFpsKillerForearmHand({
        side: -1,
        skinMat: huntSkin,
        gloveMat,
        sleeveMat: coatSleeve,
        fingerless: true,
        pose: 'grip',
      }),
    );
    const hatchetMesh = createHatchetProjectileModel();
    hatchetMesh.scale.setScalar(0.92);
    hatchetMesh.position.set(0, 0.04, -0.06);
    hatchetHand.add(hatchetMesh);
    hatchetHand.position.set(-0.34, -0.36, -0.52);
    hatchetHand.rotation.set(0.2, 0.25, -0.25);
    root.add(hatchetHand);

    return { root, primaryWeapon, secondaryPower: hatchetHand };
  }

  if (killerId === 'nurse') {
    const paleSkin = new THREE.MeshStandardMaterial({ color: 0xb0b3ad, roughness: 0.72 });
    const bandageMat = new THREE.MeshStandardMaterial({ color: 0x949c9a, roughness: 0.9 });

    // Primary: Serrated Surgical Bone Saw in Right 5-Fingered Ghostly Hand
    const primaryWeapon = new THREE.Group();
    primaryWeapon.add(
      buildFpsKillerForearmHand({
        side: 1,
        skinMat: paleSkin,
        sleeveMat: bandageMat,
        elongated: true,
        pose: 'grip',
      }),
    );
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.2, 8), woodMat);
    grip.position.set(0, -0.02, -0.03);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.08), bladeMat);
    guard.position.set(0, 0.08, -0.05);
    const sawBlade = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.44, 0.095), bladeMat);
    sawBlade.position.set(0, 0.3, -0.08);
    sawBlade.rotation.x = 0.16;
    const serratedBlood = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.38, 0.028), bloodMat);
    serratedBlood.position.set(0, 0.3, -0.125);
    serratedBlood.rotation.x = 0.16;
    primaryWeapon.add(grip, guard, sawBlade, serratedBlood);
    primaryWeapon.position.set(0.35, -0.34, -0.5);
    primaryWeapon.rotation.set(0.12, -0.18, 0.14);
    root.add(primaryWeapon);

    // Secondary: Sculpted 5-Fingered Spectral Spirit Hand clutching pulsing Blink Orb!
    const spiritHand = new THREE.Group();
    spiritHand.add(
      buildFpsKillerForearmHand({
        side: -1,
        skinMat: paleSkin,
        sleeveMat: bandageMat,
        elongated: true,
        pose: 'claw',
      }),
    );
    const blinkOrbMat = new THREE.MeshStandardMaterial({
      color: 0xcffafe,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.4,
      transparent: true,
      opacity: 0.72,
      roughness: 0.15,
    });
    const blinkOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 1), blinkOrbMat);
    blinkOrb.name = 'nurse_blink_orb';
    blinkOrb.position.set(0.03, 0.05, -0.09);
    spiritHand.add(blinkOrb);
    spiritHand.position.set(-0.34, -0.34, -0.52);
    spiritHand.rotation.set(0.15, 0.22, -0.12);
    root.add(spiritHand);

    return { root, primaryWeapon, secondaryPower: spiritHand };
  }

  // The Hillbilly: Right-hand Cattle Mallet + Left-hand Bloodied Chainsaw with 5-Fingered Bare Hands!
  const billySkin = new THREE.MeshStandardMaterial({ color: 0xa28672, roughness: 0.74 });
  const primaryWeapon = new THREE.Group();
  primaryWeapon.add(
    buildFpsKillerForearmHand({
      side: 1,
      skinMat: billySkin,
      sleeveMat: billySkin,
      pose: 'grip',
    }),
  );
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.48, 8), woodMat);
  shaft.position.set(0, 0.12, -0.04);
  shaft.rotation.x = 0.22;
  const hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.22), bladeMat);
  hammerHead.position.set(0, 0.36, -0.1);
  const bloodCap = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.105, 0.05), bloodMat);
  bloodCap.position.set(0, 0.36, -0.2);
  primaryWeapon.add(shaft, hammerHead, bloodCap);
  primaryWeapon.position.set(0.38, -0.36, -0.52);
  primaryWeapon.rotation.set(0.1, -0.18, 0.16);
  root.add(primaryWeapon);

  // Secondary: Iconic Bloodied Chainsaw gripped by left 5-fingered hand!
  const chainsaw = new THREE.Group();
  const sawHand = buildFpsKillerForearmHand({
    side: -1,
    skinMat: billySkin,
    sleeveMat: billySkin,
    pose: 'grip',
  });
  sawHand.position.set(-0.04, 0.05, 0.06);
  chainsaw.add(sawHand);
  const sawHousingMat = new THREE.MeshStandardMaterial({
    color: 0xc87a1e,
    roughness: 0.44,
    metalness: 0.5,
    emissive: 0x000000,
    emissiveIntensity: 0,
  });
  const motor = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.2, 0.32), sawHousingMat);
  motor.name = 'chainsaw_motor';
  const handleLoop = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.016, 6, 12), bladeMat);
  handleLoop.position.set(0, 0.1, 0.02);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.11, 0.62), bladeMat);
  bar.position.set(0, -0.02, -0.44);
  const chainBlood = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.03, 0.54), bloodMat);
  chainBlood.position.set(0, 0.04, -0.44);
  chainsaw.add(motor, handleLoop, bar, chainBlood);
  chainsaw.position.set(-0.34, -0.38, -0.56);
  chainsaw.rotation.set(0.06, 0.15, -0.08);
  root.add(chainsaw);

  return { root, primaryWeapon, secondaryPower: chainsaw };
}

/**
 * Ghostly Spectral Ground Target Reticle shown to The Pale Matron (Nurse) while charging Blink,
 * visualizing the exact validated landing coordinate (cyan = clear/pierced, crimson = thick wall blocked).
 */
export function createBlinkTargetReticle(): {
  group: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  coreMat: THREE.MeshBasicMaterial;
} {
  const group = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x67e8f9,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xa5f3fc,
    transparent: true,
    opacity: 0.32,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });

  const outerRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.62, 24), ringMat);
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.11;
  const innerDisc = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), coreMat);
  innerDisc.rotation.x = -Math.PI / 2;
  innerDisc.position.y = 0.105;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.45, 2.2, 12, 1, true), coreMat);
  beam.position.y = 1.15;

  group.add(outerRing, innerDisc, beam);
  group.visible = false;
  return { group, ringMat, coreMat };
}

/**
 * The Trapper's Steel Bear Trap (Animated serrated jaws + crimson Killer Aura!)
 */
export function createBearTrapModel(): {
  group: THREE.Group;
  leftJaw: THREE.Mesh;
  rightJaw: THREE.Mesh;
  auraMesh: THREE.Object3D;
} {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const steelMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    color: 0x45494e,
    roughness: 0.45,
    metalness: 0.84,
  });
  const rustMat = new THREE.MeshStandardMaterial({
    color: 0x612a1c,
    roughness: 0.72,
    metalness: 0.55,
  });

  // Base spring bar & center pressure plate
  const springBar = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.035, 0.12), steelMat);
  springBar.position.y = 0.025;
  springBar.castShadow = true;
  group.add(springBar);

  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.03, 10), rustMat);
  plate.position.y = 0.04;
  group.add(plate);

  // Two hinged serrated steel jaws (rotate around X to open flat or snap shut!)
  const jawGeo = new THREE.TorusGeometry(0.24, 0.026, 6, 12, Math.PI);
  const leftJaw = new THREE.Mesh(jawGeo, steelMat);
  leftJaw.position.set(0, 0.05, 0);
  leftJaw.rotation.x = -Math.PI * 0.45; // Flat open when armed
  leftJaw.castShadow = true;
  group.add(leftJaw);

  const rightJaw = new THREE.Mesh(jawGeo, steelMat);
  rightJaw.position.set(0, 0.05, 0);
  rightJaw.rotation.y = Math.PI;
  rightJaw.rotation.x = -Math.PI * 0.45;
  rightJaw.castShadow = true;
  group.add(rightJaw);

  const auraMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.36, 0.24, 12),
    createAuraMaterial(0xff3824),
  );
  auraMesh.position.y = 0.16;
  auraMesh.visible = false;
  group.add(auraMesh);

  return { group, leftJaw, rightJaw, auraMesh };
}

/**
 * The Huntress's Spinning Hunting Hatchet Projectile!
 */
export function createHatchetProjectileModel(): THREE.Group {
  const group = new THREE.Group();

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x543420, roughness: 0.85 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x9aa2aa, roughness: 0.3, metalness: 0.88 });
  const bloodMat = new THREE.MeshStandardMaterial({ color: 0x990b0b, roughness: 0.2 });

  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.38, 8), woodMat);
  handle.position.y = 0;
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.14, 0.15), steelMat);
  blade.position.set(0, 0.14, -0.07);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.13, 0.03), bloodMat);
  edge.position.set(0, 0.14, -0.14);

  group.add(handle, blade, edge);
  return group;
}

/**
 * Killer Red Stain (Authentic crimson light cone projected in front of Killer)
 */
export function createKillerRedStain(): { group: THREE.Group; light: THREE.SpotLight } {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const planeGeo = new THREE.PlaneGeometry(3.75, 5.0);
  const planeMat = new THREE.MeshBasicMaterial({
    map: tex.redStain,
    transparent: true,
    opacity: 0.84,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const decal = new THREE.Mesh(planeGeo, planeMat);
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(0, 0.092, -2.3); // Above all indoor concrete/tile/wood floor meshes!
  group.add(decal);

  const light = new THREE.SpotLight(0xff1414, 11.5, 6.8, Math.PI * 0.34, 0.7, 1.35);
  light.position.set(0, 1.3, 0.15);
  const target = new THREE.Object3D();
  target.position.set(0, 0.1, -4.4);
  group.add(target);
  light.target = target;
  group.add(light);

  return { group, light };
}

/**
 * Procedural Generator with PBR Normal + Roughness + Glowing Bulbs (Triggers Bloom!)
 */
let cachedSpotlightConeTex: THREE.CanvasTexture | null = null;
function getSpotlightConeTexture(): THREE.CanvasTexture {
  if (cachedSpotlightConeTex) return cachedSpotlightConeTex;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
  grad.addColorStop(0.32, 'rgba(255, 255, 255, 0.34)');
  grad.addColorStop(0.75, 'rgba(255, 255, 255, 0.09)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  cachedSpotlightConeTex = tex;
  return tex;
}

export function createGeneratorModel(): {
  group: THREE.Group;
  pistons: THREE.Mesh[];
  lampLight: THREE.PointLight;
  bulbMeshes: THREE.Mesh[];
  spotlightCone: THREE.Mesh;
  corruptCage: THREE.Group;
  auraMesh: THREE.Object3D;
} {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    roughnessMap: tex.ironSet.roughnessMap,
    color: 0x994a2a,
    roughness: 0.74,
    metalness: 0.56,
  });
  const darkMetal = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    color: 0x2b3036,
    roughness: 0.45,
    metalness: 0.82,
  });

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.24, 1.15), darkMetal);
  base.position.y = 0.12;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.92, 0.88), bodyMat);
  chassis.position.y = 0.7;
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  group.add(chassis);

  const pistons: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.32, 10), darkMetal);
    p.position.set(-0.42 + i * 0.28, 1.24, 0);
    p.castShadow = true;
    group.add(p);
    pistons.push(p);
  }

  // Tall Overhead Guiding Spotlight Mast (4.5m tall — visible above walls across the mist!)
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.06, 4.45, 10), darkMetal);
  mast.position.set(0.55, 2.68, 0);
  mast.castShadow = true;
  group.add(mast);

  const crossBar = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.08, 0.08), darkMetal);
  crossBar.position.set(0.55, 4.82, 0);
  group.add(crossBar);

  // Twin industrial spotlight reflector hoods pointing downward
  for (const hx of [-0.28, 0.28]) {
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.18, 8, 1, true), darkMetal);
    hood.position.set(0.55 + hx, 4.76, 0.06);
    hood.rotation.x = 0.22;
    group.add(hood);
  }

  const bulbMeshes: THREE.Mesh[] = [];
  for (const bx of [-0.36, -0.14, 0.14, 0.36]) {
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0x5c3a1e,
      emissive: 0xff6b24,
      emissiveIntensity: 1.45,
      roughness: 0.2,
    });
    const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.14, 0.18), bulbMat);
    bulb.position.set(0.55 + bx, 4.74, 0.08);
    group.add(bulb);
    bulbMeshes.push(bulb);
  }

  // Soft volumetric guiding spotlight shaft piercing down through the horror mist!
  const spotlightCone = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 2.35, 4.55, 16, 1, true),
    new THREE.MeshBasicMaterial({
      map: getSpotlightConeTexture(),
      color: 0xff8a3d,
      transparent: true,
      opacity: 0.15,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  spotlightCone.position.set(0.55, 2.45, 0.08);
  group.add(spotlightCone);

  const lampLight = new THREE.PointLight(0xff8438, 2.5, 18, 1.55);
  lampLight.userData.lightTier = 'gameplay';
  lampLight.position.set(0.55, 4.48, 0.22);
  group.add(lampLight);

  // Corrupt Intervention Entity Claws / Tendrils cage (hidden unless Perk blocks this Gen!)
  const corruptCage = new THREE.Group();
  const entityMat = new THREE.MeshStandardMaterial({
    color: 0x160708,
    emissive: 0xd9241c,
    emissiveIntensity: 1.15,
    roughness: 0.45,
  });
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    const claw = new THREE.Mesh(new THREE.ConeGeometry(0.11, 2.0, 5), entityMat);
    claw.position.set(Math.cos(ang) * 0.85, 0.92, Math.sin(ang) * 0.65);
    claw.rotation.z = Math.cos(ang) * 0.35;
    claw.rotation.x = -Math.sin(ang) * 0.35;
    corruptCage.add(claw);
  }
  corruptCage.visible = false;
  group.add(corruptCage);

  const auraMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.5, 1.4, 1.1),
    createAuraMaterial(0xff3322),
  );
  auraMesh.position.y = 0.85;
  auraMesh.visible = false;
  group.add(auraMesh);

  return { group, pistons, lampLight, bulbMeshes, spotlightCone, corruptCage, auraMesh };
}

/**
 * Procedural MacMillan Foundry Sacrificial Hook with rusted steel gusset,
 * articulated iron chain links, blood-stained curved meat hook, and caged foundry lantern.
 */
export function createHookModel(): {
  group: THREE.Group;
  hookPoint: THREE.Vector3;
  lanternLight: THREE.PointLight;
  auraMesh: THREE.Object3D;
} {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const ironMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    roughnessMap: tex.ironSet.roughnessMap,
    color: 0x453b38,
    roughness: 0.62,
    metalness: 0.8,
  });

  const bloodyIronMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    color: 0x5c1919,
    roughness: 0.42,
    metalness: 0.72,
  });

  // Heavy bolted foundry base pedestal
  const basePlate = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.14, 8), ironMat);
  basePlate.position.y = 0.07;
  basePlate.receiveShadow = true;
  basePlate.castShadow = true;
  group.add(basePlate);

  // Main forged vertical gallows post
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.115, 3.32, 10), ironMat);
  pole.position.y = 1.66;
  pole.castShadow = true;
  group.add(pole);

  // Diagonal foundry support brace
  const brace = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, 0.86), ironMat);
  brace.position.set(0, 2.86, 0.28);
  brace.rotation.x = -Math.PI * 0.25;
  brace.castShadow = true;
  group.add(brace);

  // Overhead horizontal gallows beam
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.13, 1.02), ironMat);
  arm.position.set(0, 3.22, 0.44);
  arm.castShadow = true;
  group.add(arm);

  // Iron pulley wheel at tip of beam
  const pulley = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 10), ironMat);
  pulley.rotation.z = Math.PI / 2;
  pulley.position.set(0, 3.12, 0.78);
  group.add(pulley);

  // Articulated 3D chain links hanging down from pulley to meat hook
  const linkGeo = new THREE.TorusGeometry(0.038, 0.012, 6, 10);
  for (let i = 0; i < 8; i++) {
    const link = new THREE.Mesh(linkGeo, ironMat);
    link.position.set(0, 3.04 - i * 0.078, 0.78);
    link.rotation.y = (i % 2) * (Math.PI / 2);
    group.add(link);
  }

  // Iconic DBD Curved Blood-Stained Meat Hook (barb points forward at +Z into Survivor's right shoulder!)
  const hookCurve = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.028, 8, 16, Math.PI * 1.32), bloodyIronMat);
  hookCurve.position.set(0, 2.28, 0.78);
  hookCurve.rotation.y = Math.PI / 2;
  hookCurve.rotation.z = Math.PI * 0.78;
  hookCurve.castShadow = true;
  group.add(hookCurve);

  // Sharp impaling hook barb tip protruding forward
  const barbTip = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.14, 7), bloodyIronMat);
  barbTip.position.set(0, 2.24, 0.94);
  barbTip.rotation.x = Math.PI * 0.36;
  group.add(barbTip);

  // Caged foundry horror lantern glowing above the hook
  const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.1, 6), ironMat);
  lanternCap.position.set(0, 3.04, 0.18);
  group.add(lanternCap);

  const lantern = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.21, 0.15),
    new THREE.MeshStandardMaterial({
      color: 0xff6b33,
      emissive: 0xff4214,
      emissiveIntensity: 2.3,
    }),
  );
  lantern.position.set(0, 2.89, 0.18);
  group.add(lantern);

  const lanternLight = new THREE.PointLight(0xff4c24, 1.8, 11, 1.8);
  lanternLight.userData.lightTier = 'hook';
  lanternLight.position.set(0, 2.84, 0.28);
  group.add(lanternLight);

  const auraMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.35, 3.25, 8),
    createAuraMaterial(0xff5522),
  );
  auraMesh.position.y = 1.62;
  auraMesh.visible = false;
  group.add(auraMesh);

  return { group, hookPoint: new THREE.Vector3(0, 2.26, 0.78), lanternLight, auraMesh };
}

export function createPalletModel(): {
  group: THREE.Group;
  plankGroup: THREE.Group;
  auraMesh: THREE.Object3D;
} {
  const tex = TextureFactory.get();
  const group = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({
    map: tex.woodSet.map,
    normalMap: tex.woodSet.normalMap,
    roughnessMap: tex.woodSet.roughnessMap,
    color: 0xd4a66e,
    emissive: 0x302112,
    emissiveIntensity: 0.32,
    roughness: 0.84,
  });

  const plankGroup = new THREE.Group();
  plankGroup.position.set(-0.92, 0.08, 0);

  for (let i = 0; i < 5; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 1.22), woodMat);
    slat.position.set(0, 0.2 + i * 0.38, 0);
    slat.castShadow = true;
    slat.receiveShadow = true;
    plankGroup.add(slat);
  }
  for (const sz of [-0.52, 0, 0.52]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.84, 0.1), woodMat);
    rail.position.set(-0.04, 0.96, sz);
    rail.castShadow = true;
    plankGroup.add(rail);
  }

  plankGroup.rotation.z = -0.14;
  group.add(plankGroup);

  const auraMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.85, 1.6, 1.25),
    createAuraMaterial(0xffd23f),
  );
  auraMesh.position.y = 0.85;
  auraMesh.visible = false;
  group.add(auraMesh);

  return { group, plankGroup, auraMesh };
}

export function createWindowModel(width = 1.6): {
  group: THREE.Group;
  auraMesh: THREE.Object3D;
} {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const wallMat = new THREE.MeshStandardMaterial({
    map: tex.brickSet.map,
    normalMap: tex.brickSet.normalMap,
    roughnessMap: tex.brickSet.roughnessMap,
    roughness: 0.9,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: tex.woodSet.map,
    normalMap: tex.woodSet.normalMap,
    color: 0x8f755c,
    roughness: 0.9,
  });
  const chalkMat = new THREE.MeshStandardMaterial({
    color: 0xeef3f8,
    emissive: 0x7b93ad,
    emissiveIntensity: 0.72,
    roughness: 0.82,
  });

  const sillWall = new THREE.Mesh(new THREE.BoxGeometry(width, 1.0, 0.38), wallMat);
  sillWall.position.y = 0.5;
  sillWall.castShadow = true;
  sillWall.receiveShadow = true;
  group.add(sillWall);

  const ledge = new THREE.Mesh(new THREE.BoxGeometry(width + 0.08, 0.1, 0.46), woodMat);
  ledge.position.y = 1.03;
  group.add(ledge);

  const chalkStrip = new THREE.Mesh(new THREE.BoxGeometry(width * 0.82, 0.032, 0.5), chalkMat);
  chalkStrip.position.y = 1.09;
  group.add(chalkStrip);

  // Subtle weathered wooden side jambs framing the vaultable opening clearly
  for (const sx of [-1, 1]) {
    const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.85, 0.44), woodMat);
    jamb.position.set(sx * (width * 0.5 - 0.045), 1.98, 0);
    group.add(jamb);
  }

  const header = new THREE.Mesh(new THREE.BoxGeometry(width, 1.5, 0.38), wallMat);
  header.position.y = 3.55;
  header.castShadow = true;
  group.add(header);

  const auraMesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, 1.75, 0.55),
    createAuraMaterial(0xffe159),
  );
  auraMesh.position.y = 1.9;
  auraMesh.visible = false;
  group.add(auraMesh);

  return { group, auraMesh };
}

export function createExitGateModel(): {
  group: THREE.Group;
  doorMesh: THREE.Mesh;
  statusBulbs: THREE.Mesh[];
  gateLight: THREE.PointLight;
  auraMesh: THREE.Object3D;
} {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const frameMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    roughnessMap: tex.ironSet.roughnessMap,
    color: 0x45484f,
    roughness: 0.58,
    metalness: 0.76,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    map: tex.metalSet.map,
    normalMap: tex.metalSet.normalMap,
    roughnessMap: tex.metalSet.roughnessMap,
    color: 0x5c626d,
    roughness: 0.55,
    metalness: 0.7,
  });

  for (const px of [-2.4, 2.4]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.55, 4.8, 0.8), frameMat);
    pillar.position.set(px, 2.4, 0);
    pillar.castShadow = true;
    group.add(pillar);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.75, 0.9), frameMat);
  lintel.position.set(0, 4.65, 0);
  lintel.castShadow = true;
  group.add(lintel);

  const doorMesh = new THREE.Mesh(new THREE.BoxGeometry(4.25, 4.2, 0.3), doorMat);
  doorMesh.position.set(0, 2.1, 0);
  doorMesh.castShadow = true;
  doorMesh.receiveShadow = true;
  group.add(doorMesh);

  const switchBox = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.72, 0.3), frameMat);
  switchBox.position.set(2.4, 1.55, 0.52);
  group.add(switchBox);

  const statusBulbs: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.055, 10, 10),
      new THREE.MeshStandardMaterial({
        color: 0x2b1212,
        emissive: 0xff1e1e,
        emissiveIntensity: 0.65,
      }),
    );
    bulb.position.set(2.26 + i * 0.14, 1.82, 0.68);
    group.add(bulb);
    statusBulbs.push(bulb);
  }

  const gateLight = new THREE.PointLight(0xd93626, 1.5, 13, 1.75);
  gateLight.userData.lightTier = 'gameplay';
  gateLight.position.set(2.4, 3.4, 1.1);
  group.add(gateLight);

  const auraMesh = new THREE.Mesh(
    new THREE.BoxGeometry(5.2, 4.5, 1.0),
    createAuraMaterial(0xffffff),
  );
  auraMesh.position.y = 2.25;
  auraMesh.visible = false;
  group.add(auraMesh);

  return { group, doorMesh, statusBulbs, gateLight, auraMesh };
}

export function createLockerModel(): {
  group: THREE.Group;
  leftDoor: THREE.Object3D;
  rightDoor: THREE.Object3D;
  crowsGroup: THREE.Group;
  auraMesh: THREE.Object3D;
} {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x451816,
    roughness: 0.68,
    metalness: 0.52,
  });
  const interiorMat = new THREE.MeshStandardMaterial({
    color: 0x160a0a,
    roughness: 0.88,
    metalness: 0.35,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    map: tex.lockerSet.map,
    normalMap: tex.lockerSet.normalMap,
    roughnessMap: tex.lockerSet.roughnessMap,
    roughness: 0.62,
    metalness: 0.52,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x262428,
    roughness: 0.48,
    metalness: 0.78,
  });
  const handleMat = new THREE.MeshStandardMaterial({
    color: 0x8f8a80,
    roughness: 0.38,
    metalness: 0.88,
  });

  // Hollow steel locker shell (back, left, right, roof, floor) so open doors reveal the dark interior!
  const backPanel = new THREE.Mesh(new THREE.BoxGeometry(1.06, 2.36, 0.06), bodyMat);
  backPanel.position.set(0, 1.18, -0.4);
  backPanel.castShadow = true;
  backPanel.receiveShadow = true;
  group.add(backPanel);

  const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.36, 0.86), bodyMat);
  leftWall.position.set(-0.5, 1.18, 0);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  group.add(leftWall);

  const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.36, 0.86), bodyMat);
  rightWall.position.set(0.5, 1.18, 0);
  rightWall.castShadow = true;
  rightWall.receiveShadow = true;
  group.add(rightWall);

  const topRoof = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.08, 0.88), bodyMat);
  topRoof.position.set(0, 2.34, 0);
  topRoof.castShadow = true;
  group.add(topRoof);

  const floorPlate = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.06, 0.84), interiorMat);
  floorPlate.position.set(0, 0.03, 0);
  group.add(floorPlate);

  // Dark inner backing + top shelf + rusted coat bar for depth when Killer opens the locker
  const innerBack = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 2.22), interiorMat);
  innerBack.position.set(0, 1.18, -0.36);
  group.add(innerBack);

  const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.035, 0.68), trimMat);
  shelf.position.set(0, 1.98, -0.04);
  group.add(shelf);

  // Outer-edge hinged double doors (hinges at x = -0.49 and x = +0.49, z = +0.42!)
  const buildDoorHalf = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.49, 1.17, 0.42);

    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.485, 2.22, 0.05), doorMat);
    doorPanel.position.set(-side * 0.245, 0, 0.015);
    doorPanel.castShadow = true;
    doorPanel.receiveShadow = true;
    pivot.add(doorPanel);

    // Iconic DBD eye-level horizontal louvered vent slots
    for (let v = 0; v < 4; v++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.022, 0.02), trimMat);
      slat.position.set(-side * 0.245, 0.62 - v * 0.065, 0.045);
      slat.rotation.x = 0.25;
      pivot.add(slat);
    }

    // Center-edge brushed steel handle & latch plate
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.19, 0.045), handleMat);
    handle.position.set(-side * 0.43, 0.06, 0.055);
    pivot.add(handle);

    // Upper & lower hinge barrels
    for (const hy of [-0.82, 0.82]) {
      const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.09, 6), trimMat);
      hinge.position.set(0, hy, 0.02);
      pivot.add(hinge);
    }

    return pivot;
  };

  const leftDoor = buildDoorHalf(-1);
  const rightDoor = buildDoorHalf(1);
  group.add(leftDoor, rightDoor);

  // 3D AFK Stillness Crows orbiting above the locker (hidden until crowCount >= 1..3!)
  const crowsGroup = new THREE.Group();
  crowsGroup.position.set(0, 2.72, 0);
  crowsGroup.visible = false;
  const crowMat = new THREE.MeshStandardMaterial({
    color: 0x111218,
    roughness: 0.72,
    metalness: 0.2,
  });
  const beakMat = new THREE.MeshStandardMaterial({
    color: 0x4b4642,
    roughness: 0.55,
  });
  for (let c = 0; c < 3; c++) {
    const crowPivot = new THREE.Group();
    crowPivot.name = `crow_${c}`;
    crowPivot.visible = false;

    const body = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.26, 6), crowMat);
    body.rotation.x = Math.PI * 0.5;
    crowPivot.add(body);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.052, 6, 5), crowMat);
    head.position.set(0, 0.035, 0.13);
    crowPivot.add(head);

    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.075, 4), beakMat);
    beak.rotation.x = Math.PI * 0.5;
    beak.position.set(0, 0.03, 0.19);
    crowPivot.add(beak);

    const leftWing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.014, 0.11), crowMat);
    leftWing.name = 'wing_l';
    leftWing.position.set(-0.13, 0.02, 0.01);
    crowPivot.add(leftWing);

    const rightWing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.014, 0.11), crowMat);
    rightWing.name = 'wing_r';
    rightWing.position.set(0.13, 0.02, 0.01);
    crowPivot.add(rightWing);

    crowsGroup.add(crowPivot);
  }
  group.add(crowsGroup);

  const auraMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.12, 2.42, 0.92),
    createAuraMaterial(0x52c4ff),
  );
  auraMesh.position.y = 1.21;
  auraMesh.visible = false;
  group.add(auraMesh);

  return { group, leftDoor, rightDoor, crowsGroup, auraMesh };
}

export function createChestModel(): {
  group: THREE.Group;
  lidMesh: THREE.Mesh;
  auraMesh: THREE.Object3D;
} {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const woodMat = new THREE.MeshStandardMaterial({
    map: tex.woodSet.map,
    normalMap: tex.woodSet.normalMap,
    roughnessMap: tex.woodSet.roughnessMap,
    color: 0x735237,
    roughness: 0.84,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0x3b3f44,
    roughness: 0.42,
    metalness: 0.82,
  });

  const base = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.52, 0.68), woodMat);
  base.position.y = 0.26;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.16, 0.72), woodMat);
  lidMesh.position.set(0, 0.6, 0);
  lidMesh.castShadow = true;
  group.add(lidMesh);

  const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.08), bandMat);
  clasp.position.set(0, 0.52, 0.36);
  group.add(clasp);

  const auraMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.26, 0.78, 0.78),
    createAuraMaterial(0x3ce8b5),
  );
  auraMesh.position.y = 0.39;
  auraMesh.visible = false;
  group.add(auraMesh);

  return { group, lidMesh, auraMesh };
}

export function createHatchModel(): {
  group: THREE.Group;
  lidMesh: THREE.Mesh;
  hatchLight: THREE.PointLight;
  mistColumn: THREE.Mesh;
  auraMesh: THREE.Object3D;
} {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const ironMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    color: 0x3a3f46,
    roughness: 0.52,
    metalness: 0.8,
  });

  // Heavy square steel collar embedded in ground
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.12, 1.52), ironMat);
  frame.position.y = 0.06;
  frame.receiveShadow = true;
  group.add(frame);

  // Abyssal black void inside Hatch
  const voidCenter = new THREE.Mesh(
    new THREE.PlaneGeometry(1.18, 1.18),
    new THREE.MeshBasicMaterial({ color: 0x040508 }),
  );
  voidCenter.rotation.x = -Math.PI / 2;
  voidCenter.position.y = 0.125;
  group.add(voidCenter);

  // Hinged steel door lid pivoted at back edge (-Z)
  const lidGeo = new THREE.BoxGeometry(1.22, 0.08, 1.22);
  lidGeo.translate(0, 0, 0.61); // Pivot along hinge edge
  const lidMesh = new THREE.Mesh(lidGeo, ironMat);
  lidMesh.position.set(0, 0.14, -0.61);
  lidMesh.castShadow = true;
  group.add(lidMesh);

  // Eerie pale-amber swirling Entity escape glow rising from open Hatch
  const mistColumn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.62, 1.6, 12, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x9cd4ff,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  mistColumn.position.y = 0.9;
  mistColumn.visible = false;
  group.add(mistColumn);

  const hatchLight = new THREE.PointLight(0x88ccff, 0, 10, 1.7);
  hatchLight.userData.lightTier = 'gameplay';
  hatchLight.position.set(0, 0.85, 0);
  group.add(hatchLight);

  const auraMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.6, 0.55, 1.6),
    createAuraMaterial(0xc06bff),
  );
  auraMesh.position.y = 0.28;
  auraMesh.visible = false;
  group.add(auraMesh);

  return { group, lidMesh, hatchLight, mistColumn, auraMesh };
}

export function createDeadTree(seed: number): THREE.Group {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const barkMat = new THREE.MeshStandardMaterial({
    map: tex.barkSet.map,
    normalMap: tex.barkSet.normalMap,
    roughnessMap: tex.barkSet.roughnessMap,
    color: 0x2f2822,
    roughness: 0.94,
  });
  const canopyMat = new THREE.MeshStandardMaterial({
    color: 0x16221e,
    roughness: 0.95,
  });

  const h = 5.4 + (seed % 5) * 0.9;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.42, h, 9), barkMat);
  trunk.position.y = h * 0.5;
  trunk.rotation.z = ((seed % 7) - 3) * 0.03;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + seed * 0.7;
    const br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.12, 2.2, 6), barkMat);
    br.position.set(Math.cos(angle) * 0.65, h * 0.68 + (i % 2) * 0.7, Math.sin(angle) * 0.65);
    br.rotation.z = -Math.cos(angle) * 0.75;
    br.rotation.x = Math.sin(angle) * 0.75;
    br.castShadow = true;
    group.add(br);
  }

  const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(1.85, 1), canopyMat);
  crown.position.y = h + 0.35;
  crown.scale.set(1.15, 0.8, 1.15);
  crown.castShadow = true;
  group.add(crown);

  return group;
}
