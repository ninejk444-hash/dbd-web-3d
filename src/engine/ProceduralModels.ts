import * as THREE from 'three';
import type { KillerId } from '../core/GameConfig';
import type { SurvivorItemId } from '../items/ItemsData';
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
 * 18-Joint Biomechanical Articulated Humanoid — Survivor (1.72m)
 * Features Pelvis, Lumbar Spine, Upper Chest, Neck, Sculpted Head, Shoulders, Elbows,
 * Wrists/Hands (with 3D held Item props!), Thighs, Knees, and Articulated Ankles/Boots.
 */
export function createSurvivorRig(jacketColor = 0x384e68): ArticulatedCharacterRig {
  const root = new THREE.Group();
  const baseHipY = 0.92;
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xc89a7c, roughness: 0.62, metalness: 0.04 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: jacketColor, roughness: 0.84, metalness: 0.06 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0x8d8983, roughness: 0.9 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x222730, roughness: 0.88 });
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x1b1512, roughness: 0.55, metalness: 0.15 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1b1410, roughness: 0.78 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x161414, roughness: 0.35 });

  // Pelvis / Waist + Belt
  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.145, 0.08, 6, 12), pantsMat);
  pelvis.scale.set(1.15, 0.9, 0.82);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.162, 0.055, 14), leatherMat);
  belt.scale.set(1.06, 1, 0.76);
  belt.position.y = 0.07;
  hips.add(belt);

  // Lower Lumbar Spine -> Abdomen
  const spine = new THREE.Group();
  spine.position.y = 0.08;
  hips.add(spine);

  const abdomen = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.145, 0.24, 14), shirtMat);
  abdomen.scale.set(1.05, 1, 0.76);
  abdomen.position.y = 0.12;
  abdomen.castShadow = true;
  spine.add(abdomen);

  // Upper Thoracic Chest (independent S-curve twist, breathing & turn banking!)
  const chest = new THREE.Group();
  chest.position.y = 0.22;
  spine.add(chest);

  const chestMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.18, 8, 14), jacketMat);
  chestMesh.scale.set(1.12, 1.0, 0.78);
  chestMesh.position.y = 0.12;
  chestMesh.castShadow = true;
  chestMesh.receiveShadow = true;
  chest.add(chestMesh);

  for (const sx of [-1, 1]) {
    const lapel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.4, 0.08), jacketMat);
    lapel.position.set(sx * 0.1, 0.05, 0.11);
    lapel.rotation.y = sx * 0.18;
    lapel.castShadow = true;
    chest.add(lapel);
  }
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.032, 8, 14, Math.PI * 1.45), jacketMat);
  collar.rotation.x = Math.PI / 2;
  collar.rotation.z = Math.PI * 0.78;
  collar.position.set(0, 0.3, -0.01);
  chest.add(collar);

  // Cervical Neck -> Head (allows smooth over-the-shoulder look-back!)
  const neck = new THREE.Group();
  neck.position.set(0, 0.33, 0.01);
  chest.add(neck);

  const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.054, 0.064, 0.1, 10), skinMat);
  neckMesh.position.y = 0.035;
  neckMesh.castShadow = true;
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.position.set(0, 0.075, 0.0);
  neck.add(head);

  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.112, 16, 14), skinMat);
  cranium.scale.set(0.92, 1.08, 1.0);
  cranium.position.set(0, 0.095, 0.01);
  cranium.castShadow = true;
  head.add(cranium);

  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), skinMat);
  jaw.scale.set(0.92, 0.9, 1.05);
  jaw.position.set(0, 0.035, 0.035);
  head.add(jaw);

  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.016, 0.042, 6), skinMat);
  nose.rotation.x = Math.PI * 0.45;
  nose.position.set(0, 0.085, 0.12);
  head.add(nose);

  for (const ex of [-0.036, 0.036]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 8), eyeMat);
    eye.position.set(ex, 0.105, 0.098);
    head.add(eye);
  }

  const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.119, 14, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), hairMat);
  hairCap.scale.set(0.95, 1.06, 1.04);
  hairCap.position.set(0, 0.11, -0.005);
  hairCap.castShadow = true;
  head.add(hairCap);

  // Articulated Arms (Shoulder -> UpperArm -> Elbow -> Forearm -> Wrist/Hand)
  let handItems: Record<Exclude<SurvivorItemId, 'none'>, THREE.Group> | undefined;
  const makeArm = (side: -1 | 1): { upper: THREE.Group; forearm: THREE.Group; hand: THREE.Group } => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.225, 0.25, 0);

    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 10), jacketMat);
    shoulder.castShadow = true;
    upper.add(shoulder);

    const bicep = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.22, 6, 10), jacketMat);
    bicep.position.y = -0.14;
    bicep.castShadow = true;
    upper.add(bicep);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.28, 0);
    upper.add(forearm);

    const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 8), jacketMat);
    forearm.add(elbow);

    const lowerArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.2, 6, 10), jacketMat);
    lowerArm.position.y = -0.12;
    lowerArm.castShadow = true;
    forearm.add(lowerArm);

    const hand = new THREE.Group();
    hand.position.set(0, -0.24, 0);
    forearm.add(hand);

    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.044, 8, 8), skinMat);
    palm.scale.set(0.85, 1.25, 0.65);
    palm.position.y = -0.02;
    hand.add(palm);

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

  // Articulated Legs (Hip -> Thigh -> Knee -> Shin -> Ankle/Boot)
  const makeLeg = (side: -1 | 1): { thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.105, -0.04, 0);

    const upperLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.34, 6, 12), pantsMat);
    upperLeg.position.y = -0.21;
    upperLeg.castShadow = true;
    thigh.add(upperLeg);

    const shin = new THREE.Group();
    shin.position.set(0, -0.43, 0);
    thigh.add(shin);

    const knee = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 10), pantsMat);
    shin.add(knee);

    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.32, 6, 12), pantsMat);
    calf.position.y = -0.2;
    calf.castShadow = true;
    shin.add(calf);

    const foot = new THREE.Group();
    foot.position.set(0, -0.4, 0);
    shin.add(foot);

    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.13, 6, 10), leatherMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.01, 0.06);
    boot.castShadow = true;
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
    handItems,
  };
}

/**
 * 18-Joint Articulated Realistic Humanoid — The Trapper (2.02m)
 */
export function createTrapperRig(): ArticulatedCharacterRig {
  const tex = TextureFactory.get();
  const root = new THREE.Group();
  const baseHipY = 1.07;
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0x8f7c70, roughness: 0.72, metalness: 0.05 });
  const apronMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    color: 0x2a231e,
    roughness: 0.88,
  });
  const maskMat = new THREE.MeshStandardMaterial({ color: 0xd8ceb8, roughness: 0.56, metalness: 0.08 });
  const darkSocket = new THREE.MeshStandardMaterial({ color: 0x0b0808, roughness: 0.95 });
  const metalMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    normalMap: tex.ironSet.normalMap,
    color: 0x5c6268,
    roughness: 0.36,
    metalness: 0.84,
  });
  const bloodMat = new THREE.MeshStandardMaterial({ color: 0x7a0808, roughness: 0.22, metalness: 0.12 });

  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.1, 6, 12), apronMat);
  pelvis.scale.set(1.2, 0.9, 0.86);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const spine = new THREE.Group();
  spine.position.y = 0.1;
  hips.add(spine);

  const lowerTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.18, 0.26, 12), apronMat);
  lowerTorso.position.y = 0.13;
  lowerTorso.castShadow = true;
  spine.add(lowerTorso);

  const chest = new THREE.Group();
  chest.position.y = 0.24;
  spine.add(chest);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.225, 0.24, 8, 14), apronMat);
  torso.scale.set(1.16, 1.0, 0.84);
  torso.position.y = 0.14;
  torso.castShadow = true;
  chest.add(torso);

  for (const [sx, sy, sz, rz] of [
    [-0.24, 0.39, -0.05, 0.38],
    [0.24, 0.39, -0.05, -0.38],
    [0.14, 0.34, -0.16, -0.55],
  ]) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.28, 7), metalMat);
    spike.position.set(sx, sy, sz);
    spike.rotation.z = rz;
    spike.castShadow = true;
    chest.add(spike);
  }

  const neck = new THREE.Group();
  neck.position.set(0, 0.43, 0.02);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.04, 0);
  neck.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 14), skinMat);
  skull.scale.set(0.95, 1.12, 1.02);
  skull.position.y = 0.13;
  skull.castShadow = true;
  head.add(skull);

  const maskPlate = new THREE.Mesh(new THREE.SphereGeometry(0.132, 14, 12, -Math.PI * 0.35, Math.PI * 0.7, 0.35, 2.2), maskMat);
  maskPlate.position.set(0, 0.12, 0.025);
  maskPlate.rotation.y = Math.PI / 2;
  head.add(maskPlate);

  for (const ex of [-0.042, 0.042]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), darkSocket);
    eye.position.set(ex, 0.15, 0.135);
    head.add(eye);
  }
  const teethBar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.032, 0.02), darkSocket);
  teethBar.position.set(0, 0.065, 0.14);
  head.add(teethBar);

  const makeArm = (side: -1 | 1): { upper: THREE.Group; forearm: THREE.Group; hand: THREE.Group } => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.295, 0.3, 0);

    const delt = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 10), skinMat);
    delt.castShadow = true;
    upper.add(delt);

    const bicep = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.26, 6, 10), skinMat);
    bicep.position.y = -0.17;
    bicep.castShadow = true;
    upper.add(bicep);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.34, 0);
    upper.add(forearm);

    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.24, 6, 10), skinMat);
    lower.position.y = -0.14;
    lower.castShadow = true;
    forearm.add(lower);

    const hand = new THREE.Group();
    hand.position.set(0, -0.3, 0);
    forearm.add(hand);

    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), apronMat);
    hand.add(fist);

    if (side === 1) {
      const cleaver = new THREE.Group();
      cleaver.position.set(0, 0, 0.08);
      cleaver.rotation.x = Math.PI * 0.42;
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.22, 8), apronMat);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.44, 0.14), metalMat);
      blade.position.set(0, 0.3, 0.02);
      const bloodEdge = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.34, 0.04), bloodMat);
      bloodEdge.position.set(0, 0.32, 0.08);
      cleaver.add(handle, blade, bloodEdge);
      hand.add(cleaver);
    }

    chest.add(upper);
    return { upper, forearm, hand };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  const makeLeg = (side: -1 | 1): { thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.135, -0.05, 0);

    const upperLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.092, 0.4, 6, 12), apronMat);
    upperLeg.position.y = -0.25;
    upperLeg.castShadow = true;
    thigh.add(upperLeg);

    const shin = new THREE.Group();
    shin.position.set(0, -0.5, 0);
    thigh.add(shin);

    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.38, 6, 12), apronMat);
    calf.position.y = -0.24;
    calf.castShadow = true;
    shin.add(calf);

    const foot = new THREE.Group();
    foot.position.set(0, -0.48, 0);
    shin.add(foot);

    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.074, 0.15, 6, 10), darkSocket);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.01, 0.065);
    boot.castShadow = true;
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
 * 18-Joint Articulated Humanoid — The Wraith (Philip Ojomo, 2.08m)
 */
export function createWraithRig(): ArticulatedCharacterRig {
  const tex = TextureFactory.get();
  const root = new THREE.Group();
  const baseHipY = 1.12;
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const ashSkin = new THREE.MeshStandardMaterial({ color: 0x3b3d42, roughness: 0.86, metalness: 0.08 });
  const wrapMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    color: 0x1b1d22,
    roughness: 0.94,
  });
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xd6cdb8, roughness: 0.52 });
  const glowEyeMat = new THREE.MeshStandardMaterial({
    color: 0xdcf4ff,
    emissive: 0xaee8ff,
    emissiveIntensity: 2.2,
    roughness: 0.2,
  });
  const bellMat = new THREE.MeshStandardMaterial({ color: 0x6c6e74, roughness: 0.42, metalness: 0.82 });

  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.1, 6, 12), wrapMat);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const spine = new THREE.Group();
  spine.position.y = 0.1;
  hips.add(spine);

  const chest = new THREE.Group();
  chest.position.y = 0.24;
  spine.add(chest);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.175, 0.34, 8, 14), ashSkin);
  torso.scale.set(1.06, 1.0, 0.72);
  torso.position.y = 0.14;
  torso.castShadow = true;
  chest.add(torso);

  const shroud = new THREE.Mesh(new THREE.ConeGeometry(0.29, 0.56, 10, 1, true), wrapMat);
  shroud.position.set(0, 0.12, -0.02);
  shroud.castShadow = true;
  chest.add(shroud);

  for (let r = 0; r < 4; r++) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.02, 0.03), boneMat);
    rib.position.set(0, 0.04 + r * 0.075, 0.125);
    chest.add(rib);
  }

  const neck = new THREE.Group();
  neck.position.set(0, 0.46, 0.03);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.04, 0);
  neck.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), ashSkin);
  skull.scale.set(0.86, 1.18, 0.96);
  skull.position.y = 0.13;
  skull.castShadow = true;
  head.add(skull);

  const bandage = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.026, 6, 12), wrapMat);
  bandage.rotation.x = Math.PI * 0.45;
  bandage.position.set(0, 0.15, 0.01);
  head.add(bandage);

  for (const ex of [-0.038, 0.038]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), glowEyeMat);
    eye.position.set(ex, 0.15, 0.112);
    head.add(eye);
  }

  const makeArm = (side: -1 | 1): { upper: THREE.Group; forearm: THREE.Group; hand: THREE.Group } => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.245, 0.32, 0);
    const bicep = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.3, 6, 10), ashSkin);
    bicep.position.y = -0.18;
    bicep.castShadow = true;
    upper.add(bicep);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.37, 0);
    upper.add(forearm);
    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.28, 6, 10), wrapMat);
    lower.position.y = -0.15;
    lower.castShadow = true;
    forearm.add(lower);

    const hand = new THREE.Group();
    hand.position.set(0, -0.32, 0);
    forearm.add(hand);

    if (side === 1) {
      const axe = new THREE.Group();
      axe.position.set(0, 0, 0.08);
      axe.rotation.x = Math.PI * 0.44;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.62, 8), boneMat);
      shaft.position.y = 0.2;
      const skullHead = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), boneMat);
      skullHead.position.set(0, 0.46, 0.02);
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.24, 0.16), bellMat);
      blade.position.set(0, 0.44, 0.12);
      axe.add(shaft, skullHead, blade);
      hand.add(axe);
    } else {
      const bell = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.18, 10), bellMat);
      bell.position.set(0, -0.02, 0.06);
      hand.add(bell);
    }

    chest.add(upper);
    return { upper, forearm, hand };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  const makeLeg = (side: -1 | 1): { thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.115, -0.05, 0);
    const upperLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.44, 6, 10), wrapMat);
    upperLeg.position.y = -0.26;
    upperLeg.castShadow = true;
    thigh.add(upperLeg);

    const shin = new THREE.Group();
    shin.position.set(0, -0.54, 0);
    thigh.add(shin);
    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.42, 6, 10), ashSkin);
    calf.position.y = -0.25;
    calf.castShadow = true;
    shin.add(calf);

    const foot = new THREE.Group();
    foot.position.set(0, -0.5, 0);
    shin.add(foot);
    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.054, 0.13, 6, 8), wrapMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.01, 0.055);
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
    killerId: 'wraith',
  };
}

/**
 * 18-Joint Articulated Humanoid — The Huntress (Anna, 1.98m)
 */
export function createHuntressRig(): ArticulatedCharacterRig {
  const tex = TextureFactory.get();
  const root = new THREE.Group();
  const baseHipY = 1.04;
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const coatMat = new THREE.MeshStandardMaterial({
    map: tex.woodSet.map,
    color: 0x2c342f,
    roughness: 0.88,
  });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x3a2a24, roughness: 0.9 });
  const maskMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd2, roughness: 0.48 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x141212, roughness: 0.92 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x767c84, roughness: 0.34, metalness: 0.85 });
  const bloodMat = new THREE.MeshStandardMaterial({ color: 0x820c0c, roughness: 0.22 });

  const pelvis = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.38, 12), skirtMat);
  pelvis.position.y = -0.05;
  pelvis.castShadow = true;
  hips.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.195, 0.07, 12), darkMat);
  belt.position.y = 0.08;
  hips.add(belt);
  for (const hx of [-0.19, 0.19]) {
    const miniHatchet = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 0.09), metalMat);
    miniHatchet.position.set(hx, 0.02, 0.06);
    hips.add(miniHatchet);
  }

  const spine = new THREE.Group();
  spine.position.y = 0.09;
  hips.add(spine);

  const chest = new THREE.Group();
  chest.position.y = 0.22;
  spine.add(chest);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.195, 0.27, 8, 14), coatMat);
  torso.scale.set(1.1, 1.0, 0.8);
  torso.position.y = 0.12;
  torso.castShadow = true;
  chest.add(torso);

  const neck = new THREE.Group();
  neck.position.set(0, 0.42, 0.02);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.04, 0);
  neck.add(head);

  const veil = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 12), coatMat);
  veil.position.y = 0.12;
  veil.castShadow = true;
  head.add(veil);

  const mask = new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), maskMat);
  mask.scale.set(0.88, 1.08, 0.92);
  mask.position.set(0, 0.12, 0.045);
  head.add(mask);

  for (const ex of [-0.038, 0.038]) {
    const socket = new THREE.Mesh(new THREE.SphereGeometry(0.021, 8, 8), darkMat);
    socket.position.set(ex, 0.145, 0.145);
    head.add(socket);

    const ear = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.24, 6, 8), maskMat);
    ear.position.set(ex * 1.45, 0.36, 0.02);
    ear.rotation.z = ex > 0 ? -0.14 : 0.18;
    ear.rotation.x = 0.08;
    ear.castShadow = true;
    head.add(ear);
  }

  const makeArm = (side: -1 | 1): { upper: THREE.Group; forearm: THREE.Group; hand: THREE.Group } => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.26, 0.3, 0);
    const bicep = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.25, 6, 10), coatMat);
    bicep.position.y = -0.16;
    bicep.castShadow = true;
    upper.add(bicep);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.32, 0);
    upper.add(forearm);
    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.23, 6, 10), coatMat);
    lower.position.y = -0.13;
    lower.castShadow = true;
    forearm.add(lower);

    const hand = new THREE.Group();
    hand.position.set(0, -0.28, 0);
    forearm.add(hand);

    if (side === 1) {
      const axe = new THREE.Group();
      axe.position.set(0, 0, 0.08);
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

  const makeLeg = (side: -1 | 1): { thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.12, -0.05, 0);
    const upperLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.39, 6, 10), darkMat);
    upperLeg.position.y = -0.24;
    upperLeg.castShadow = true;
    thigh.add(upperLeg);

    const shin = new THREE.Group();
    shin.position.set(0, -0.49, 0);
    thigh.add(shin);
    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.37, 6, 10), darkMat);
    calf.position.y = -0.23;
    calf.castShadow = true;
    shin.add(calf);

    const foot = new THREE.Group();
    foot.position.set(0, -0.46, 0);
    shin.add(foot);
    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.14, 6, 8), darkMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.01, 0.06);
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
 * 18-Joint Articulated Humanoid — The Hillbilly (Max Thompson Jr., 2.04m)
 */
export function createHillbillyRig(): ArticulatedCharacterRig {
  const tex = TextureFactory.get();
  const root = new THREE.Group();
  const baseHipY = 1.06;
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const skinMat = new THREE.MeshStandardMaterial({ color: 0x9b8270, roughness: 0.75 });
  const denimMat = new THREE.MeshStandardMaterial({ color: 0x263240, roughness: 0.9 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0x725947, roughness: 0.92 });
  const sawBodyMat = new THREE.MeshStandardMaterial({ color: 0xc27a22, roughness: 0.48, metalness: 0.45 });
  const metalMat = new THREE.MeshStandardMaterial({
    map: tex.ironSet.map,
    color: 0x6c7278,
    roughness: 0.36,
    metalness: 0.86,
  });
  const bloodMat = new THREE.MeshStandardMaterial({ color: 0x8a0a0a, roughness: 0.22 });

  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.175, 0.1, 6, 12), denimMat);
  pelvis.castShadow = true;
  hips.add(pelvis);

  const spine = new THREE.Group();
  spine.position.y = 0.1;
  hips.add(spine);

  const chest = new THREE.Group();
  chest.position.y = 0.22;
  spine.add(chest);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.215, 0.27, 8, 14), shirtMat);
  torso.scale.set(1.15, 1.0, 0.85);
  torso.position.y = 0.13;
  torso.castShadow = true;
  chest.add(torso);

  const bib = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.26), denimMat);
  bib.position.set(0, 0.06, 0.04);
  chest.add(bib);

  const neck = new THREE.Group();
  neck.position.set(0.03, 0.43, 0.06);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.04, 0);
  neck.add(head);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), skinMat);
  skull.scale.set(1.04, 1.12, 0.98);
  skull.position.y = 0.12;
  skull.castShadow = true;
  head.add(skull);

  const makeArm = (side: -1 | 1): { upper: THREE.Group; forearm: THREE.Group; hand: THREE.Group } => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.285, 0.3, 0);
    const bicep = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.26, 6, 10), skinMat);
    bicep.position.y = -0.17;
    bicep.castShadow = true;
    upper.add(bicep);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.34, 0);
    upper.add(forearm);
    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.24, 6, 10), skinMat);
    lower.position.y = -0.14;
    lower.castShadow = true;
    forearm.add(lower);

    const hand = new THREE.Group();
    hand.position.set(0, -0.3, 0);
    forearm.add(hand);

    if (side === 1) {
      const mallet = new THREE.Group();
      mallet.position.set(0, 0, 0.08);
      mallet.rotation.x = Math.PI * 0.42;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.56, 8), shirtMat);
      shaft.position.y = 0.2;
      const headBlock = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.11, 0.22), metalMat);
      headBlock.position.set(0, 0.46, 0.04);
      mallet.add(shaft, headBlock);
      hand.add(mallet);
    } else {
      const saw = new THREE.Group();
      saw.position.set(0, 0, 0.18);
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

  const makeLeg = (side: -1 | 1): { thigh: THREE.Group; shin: THREE.Group; foot: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.13, -0.05, 0);
    const upperLeg = new THREE.Mesh(new THREE.CapsuleGeometry(0.088, 0.4, 6, 10), denimMat);
    upperLeg.position.y = -0.25;
    upperLeg.castShadow = true;
    thigh.add(upperLeg);

    const shin = new THREE.Group();
    shin.position.set(0, -0.5, 0);
    thigh.add(shin);
    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.38, 6, 10), denimMat);
    calf.position.y = -0.24;
    calf.castShadow = true;
    shin.add(calf);

    const foot = new THREE.Group();
    foot.position.set(0, -0.48, 0);
    shin.add(foot);
    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.15, 6, 8), shirtMat);
    boot.rotation.x = Math.PI / 2;
    boot.position.set(0, -0.01, 0.065);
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
 * 18-Joint Articulated Killer #5 — The Pale Matron (Nurse archetype, 1.96m floating)
 * Tattered asylum nurse dress, gauzy spectral bandage veil hood, glowing Blink left hand,
 * and serrated surgical Bone Saw in her right hand!
 */
export function createNurseRig(): ArticulatedCharacterRig {
  const root = new THREE.Group();
  const baseHipY = 1.12; // Floats hauntingly ~0.22m off the ground!
  const hips = new THREE.Group();
  hips.position.y = baseHipY;
  root.add(hips);

  const dressMat = new THREE.MeshStandardMaterial({ color: 0x5c686a, roughness: 0.9 });
  const apronMat = new THREE.MeshStandardMaterial({ color: 0x9fa6a2, roughness: 0.92 });
  const veilMat = new THREE.MeshStandardMaterial({ color: 0x8a918e, roughness: 0.95 });
  const bloodMat = new THREE.MeshStandardMaterial({ color: 0x6b1014, roughness: 0.35, metalness: 0.12 });
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x9aa4ae, roughness: 0.28, metalness: 0.88 });
  const spiritOrbMat = new THREE.MeshStandardMaterial({
    color: 0xa5f3fc,
    emissive: 0x22d3ee,
    emissiveIntensity: 1.8,
    transparent: true,
    opacity: 0.78,
    roughness: 0.2,
  });

  // Tattered nurse skirt flaring downward around floating legs
  const skirt = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.78, 12, 1, true), dressMat);
  skirt.position.set(0, -0.32, 0);
  skirt.castShadow = true;
  hips.add(skirt);

  const apronHem = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.52, 0.14), apronMat);
  apronHem.position.set(0, -0.22, 0.13);
  hips.add(apronHem);

  const bloodSplatter = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.15), bloodMat);
  bloodSplatter.position.set(0.04, -0.32, 0.135);
  hips.add(bloodSplatter);

  const spine = new THREE.Group();
  spine.position.y = 0.08;
  hips.add(spine);

  const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.26, 12), dressMat);
  waist.position.y = 0.13;
  spine.add(waist);

  const chest = new THREE.Group();
  chest.position.y = 0.24;
  spine.add(chest);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.2, 8, 12), dressMat);
  torso.scale.set(1.06, 1.0, 0.78);
  torso.position.y = 0.14;
  torso.castShadow = true;
  chest.add(torso);

  const bib = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.18), apronMat);
  bib.position.set(0, 0.12, 0.09);
  chest.add(bib);

  // Subtle tattered nurse cross emblem on chest bib
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.11, 0.02), bloodMat);
  crossV.position.set(0, 0.17, 0.185);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.032, 0.02), bloodMat);
  crossH.position.set(0, 0.17, 0.185);
  chest.add(crossV, crossH);

  // Tilted ghostly shrouded head wrapped in hospital bandages & tattered nurse cap!
  const neck = new THREE.Group();
  neck.position.set(0, 0.36, 0.02);
  chest.add(neck);

  const head = new THREE.Group();
  head.position.set(0, 0.08, 0.02);
  neck.add(head);

  const shroudedHead = new THREE.Mesh(new THREE.SphereGeometry(0.132, 14, 12), veilMat);
  shroudedHead.scale.set(0.92, 1.12, 1.02);
  shroudedHead.position.y = 0.1;
  shroudedHead.castShadow = true;
  head.add(shroudedHead);

  // Draped shroud veil hanging down back & sides of head
  const veilBack = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 10), veilMat);
  veilBack.position.set(0, 0.03, -0.05);
  veilBack.rotation.x = 0.24;
  head.add(veilBack);

  // Vintage folded nurse cap perched on top of veil
  const cap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.07), apronMat);
  cap.position.set(0, 0.24, 0.02);
  cap.rotation.x = -0.22;
  head.add(cap);

  // Slender ghostly arms: Right carries serrated Bone Saw, Left channels spectral Blink orb!
  const makeArm = (side: -1 | 1) => {
    const upper = new THREE.Group();
    upper.position.set(side * 0.23, 0.28, 0);
    const uMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.24, 6, 8), dressMat);
    uMesh.position.y = -0.15;
    uMesh.castShadow = true;
    upper.add(uMesh);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.32, 0);
    const fMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.24, 6, 8), veilMat);
    fMesh.position.y = -0.14;
    fMesh.castShadow = true;
    forearm.add(fMesh);

    const hand = new THREE.Group();
    hand.position.set(0, -0.3, 0);
    const hMesh = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), veilMat);
    hand.add(hMesh);

    if (side === 1) {
      // Surgical Bone Saw in right hand
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.18, 8), bloodMat);
      handle.rotation.x = Math.PI / 2;
      handle.position.set(0, -0.02, 0.08);
      const sawBlade = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.08, 0.44), bladeMat);
      sawBlade.position.set(0, -0.02, 0.34);
      const bloodEdge = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.024, 0.38), bloodMat);
      bloodEdge.position.set(0, -0.055, 0.34);
      hand.add(handle, sawBlade, bloodEdge);
    } else {
      // Glowing Spectral Blink Orb swirling in left palm!
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), spiritOrbMat);
      orb.position.set(0, -0.03, 0.08);
      hand.add(orb);
    }

    forearm.add(hand);
    upper.add(forearm);
    chest.add(upper);
    return { upper, forearm, hand };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  const makeLeg = (side: -1 | 1) => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.1, -0.06, 0);
    const tMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.26, 6, 8), dressMat);
    tMesh.position.y = -0.18;
    thigh.add(tMesh);

    const shin = new THREE.Group();
    shin.position.set(0, -0.36, 0);
    const sMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.26, 6, 8), veilMat);
    sMesh.position.y = -0.18;
    shin.add(sMesh);

    const foot = new THREE.Group();
    foot.position.set(0, -0.38, 0);
    const fMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.12, 6, 8), veilMat);
    fMesh.rotation.x = Math.PI * 0.68; // Toes dangling downward while floating!
    fMesh.position.set(0, -0.04, 0.03);
    foot.add(fMesh);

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
 * First-Person Killer Weapon Viewmodel (High-Detail PBR Serrated Bloodied Cleaver)
 */
export function createKillerViewModel(): THREE.Group {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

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

  // Forearm + Gloved Hand wrapping handle
  const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.34, 6, 10), gloveMat);
  arm.rotation.x = Math.PI / 2;
  arm.position.set(0.02, -0.09, 0.18);
  group.add(arm);

  const fist = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), gloveMat);
  fist.position.set(0, -0.04, -0.01);
  group.add(fist);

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
 * First-Person Killer Weapon + Power Off-Hand Viewmodel Bundle for all 4 Playable Killers!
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

    // Off-hand miniature Bear Trap silhouette shown while setting trap
    const trapHand = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.02, 8, 14), bladeMat);
    ring.rotation.x = Math.PI / 2;
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 8), bloodMat);
    trapHand.add(ring, plate);
    trapHand.position.set(-0.34, -0.42, -0.56);
    trapHand.visible = false;
    root.add(trapHand);
    return { root, primaryWeapon, secondaryPower: trapHand };
  }

  if (killerId === 'wraith') {
    // Primary: Azarov's Skull-Spine Axe
    const primaryWeapon = new THREE.Group();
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

    // Secondary: Wailing Bell in left hand!
    const bellGroup = new THREE.Group();
    const bellCone = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.24, 12), bladeMat);
    bellCone.position.set(0, 0.04, 0);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.16, 8), woodMat);
    handle.position.set(0, 0.2, 0);
    const striker = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.26, 6), boneMat);
    striker.position.set(0.11, 0.04, 0.04);
    striker.rotation.z = 0.55;
    bellGroup.add(bellCone, handle, striker);
    bellGroup.position.set(-0.36, -0.36, -0.55);
    root.add(bellGroup);

    return { root, primaryWeapon, secondaryPower: bellGroup };
  }

  if (killerId === 'huntress') {
    // Primary: Broad Woodcutter Axe
    const primaryWeapon = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.3, 6, 10), gloveMat);
    arm.rotation.x = Math.PI / 2;
    arm.position.set(0.02, -0.08, 0.18);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.58, 10), woodMat);
    shaft.position.set(0, 0.14, -0.04);
    shaft.rotation.x = 0.2;
    const headBlade = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.24, 0.22), bladeMat);
    headBlade.position.set(0, 0.38, -0.15);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.22, 0.04), bloodMat);
    edge.position.set(0, 0.38, -0.25);
    primaryWeapon.add(arm, shaft, headBlade, edge);
    primaryWeapon.position.set(0.38, -0.35, -0.54);
    primaryWeapon.rotation.set(0.1, -0.16, 0.12);
    root.add(primaryWeapon);

    // Secondary: Left-Hand Throwing Hatchet (raises & tilts back on windup!)
    const hatchetHand = createHatchetProjectileModel();
    hatchetHand.scale.setScalar(0.9);
    hatchetHand.position.set(-0.34, -0.36, -0.52);
    hatchetHand.rotation.set(0.2, 0.25, -0.25);
    root.add(hatchetHand);

    return { root, primaryWeapon, secondaryPower: hatchetHand };
  }

  if (killerId === 'nurse') {
    // Primary: Serrated Surgical Bone Saw in Right Hand
    const primaryWeapon = new THREE.Group();
    const bandageMat = new THREE.MeshStandardMaterial({ color: 0x949c9a, roughness: 0.9 });
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.2, 8), woodMat);
    grip.position.set(0, -0.02, 0.04);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.08), bladeMat);
    guard.position.set(0, 0.08, -0.02);
    const sawBlade = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.44, 0.095), bladeMat);
    sawBlade.position.set(0, 0.3, -0.05);
    sawBlade.rotation.x = 0.16;
    const serratedBlood = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.38, 0.028), bloodMat);
    serratedBlood.position.set(0, 0.3, -0.095);
    serratedBlood.rotation.x = 0.16;
    const wrist = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.22, 6, 8), bandageMat);
    wrist.rotation.x = Math.PI / 2;
    wrist.position.set(0, -0.07, 0.16);
    primaryWeapon.add(wrist, grip, guard, sawBlade, serratedBlood);
    primaryWeapon.position.set(0.35, -0.34, -0.5);
    primaryWeapon.rotation.set(0.12, -0.18, 0.14);
    root.add(primaryWeapon);

    // Secondary: Bandaged Left Spirit Hand clutching pulsing Spectral Blink Energy!
    const spiritHand = new THREE.Group();
    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.22, 6, 8), bandageMat);
    forearm.rotation.x = Math.PI * 0.42;
    forearm.position.set(0, -0.06, 0.12);
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), bandageMat);
    palm.scale.set(1.0, 0.75, 1.2);
    palm.position.set(0, 0.02, -0.02);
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
    blinkOrb.position.set(0.02, 0.09, -0.06);
    spiritHand.add(forearm, palm, blinkOrb);
    spiritHand.position.set(-0.34, -0.34, -0.52);
    spiritHand.rotation.set(0.15, 0.22, -0.12);
    root.add(spiritHand);

    return { root, primaryWeapon, secondaryPower: spiritHand };
  }

  // The Hillbilly: Right-hand Cattle Mallet + Left-hand Bloodied Chainsaw!
  const primaryWeapon = new THREE.Group();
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

  // Secondary: Iconic Bloodied Chainsaw in left hand (vibrates & raises to center on Sprint!)
  const chainsaw = new THREE.Group();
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
  leftDoor: THREE.Mesh;
  rightDoor: THREE.Mesh;
  auraMesh: THREE.Object3D;
} {
  const tex = TextureFactory.get();
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x451816,
    roughness: 0.68,
    metalness: 0.52,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    map: tex.lockerSet.map,
    normalMap: tex.lockerSet.normalMap,
    roughnessMap: tex.lockerSet.roughnessMap,
    roughness: 0.62,
    metalness: 0.52,
  });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.35, 0.85), bodyMat);
  body.position.y = 1.175;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const leftDoor = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.24, 0.06), doorMat);
  leftDoor.position.set(-0.25, 1.17, 0.44);
  group.add(leftDoor);

  const rightDoor = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.24, 0.06), doorMat);
  rightDoor.position.set(0.25, 1.17, 0.44);
  group.add(rightDoor);

  const auraMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 2.4, 0.9),
    createAuraMaterial(0x52c4ff),
  );
  auraMesh.position.y = 1.2;
  auraMesh.visible = false;
  group.add(auraMesh);

  return { group, leftDoor, rightDoor, auraMesh };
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
