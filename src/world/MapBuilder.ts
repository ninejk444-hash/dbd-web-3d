import * as THREE from 'three';
import { GAME_CONFIG } from '../core/GameConfig';
import type {
  ChestEntity,
  ExitGateEntity,
  GeneratorEntity,
  HatchSpotEntity,
  HookEntity,
  LockerEntity,
  MapZone,
  PalletEntity,
  WindowEntity,
  WorldInteractable,
} from '../core/Types';
import {
  createChestModel,
  createDeadTree,
  createExitGateModel,
  createGeneratorModel,
  createHatchModel,
  createHookModel,
  createLockerModel,
  createPalletModel,
  createWindowModel,
} from '../engine/ProceduralModels';
import { TextureFactory } from '../engine/TextureFactory';
import type { CollisionWorld } from './CollisionWorld';
import { lookupZoneName, MACMILLAN_LAYOUT, type WallMaterialKind } from './MapLayoutData';

export interface BuiltMap {
  nameTh: string;
  nameEn: string;
  zones: MapZone[];
  generators: GeneratorEntity[];
  hooks: HookEntity[];
  pallets: PalletEntity[];
  windows: WindowEntity[];
  exitGates: ExitGateEntity[];
  lockers: LockerEntity[];
  chests: ChestEntity[];
  hatchSpots: HatchSpotEntity[];
  allInteractables: WorldInteractable[];
  survivorSpawns: THREE.Vector3[];
  killerSpawn: THREE.Vector3;
}

export class MapBuilder {
  private scene: THREE.Scene;
  private collision: CollisionWorld;
  private brickMat: THREE.MeshStandardMaterial;
  private metalWallMat: THREE.MeshStandardMaterial;
  private woodMat: THREE.MeshStandardMaterial;
  private concreteMat: THREE.MeshStandardMaterial;
  private ironMat: THREE.MeshStandardMaterial;

  private zones: MapZone[] = [];
  private generators: GeneratorEntity[] = [];
  private hooks: HookEntity[] = [];
  private pallets: PalletEntity[] = [];
  private windows: WindowEntity[] = [];
  private exitGates: ExitGateEntity[] = [];
  private lockers: LockerEntity[] = [];
  private chests: ChestEntity[] = [];
  private hatchSpots: HatchSpotEntity[] = [];

  constructor(scene: THREE.Scene, collision: CollisionWorld) {
    this.scene = scene;
    this.collision = collision;

    const tex = TextureFactory.get();
    this.brickMat = new THREE.MeshStandardMaterial({
      map: tex.brickSet.map,
      normalMap: tex.brickSet.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: tex.brickSet.roughnessMap,
      roughness: 0.92,
    });
    this.metalWallMat = new THREE.MeshStandardMaterial({
      map: tex.metalSet.map,
      normalMap: tex.metalSet.normalMap,
      normalScale: new THREE.Vector2(1.25, 1.25),
      roughnessMap: tex.metalSet.roughnessMap,
      roughness: 0.78,
      metalness: 0.48,
    });
    this.woodMat = new THREE.MeshStandardMaterial({
      map: tex.woodSet.map,
      normalMap: tex.woodSet.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: tex.woodSet.roughnessMap,
      roughness: 0.9,
    });
    this.concreteMat = new THREE.MeshStandardMaterial({
      map: tex.concreteSet.map,
      normalMap: tex.concreteSet.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.concreteSet.roughnessMap,
      roughness: 0.88,
    });
    this.ironMat = new THREE.MeshStandardMaterial({
      map: tex.ironSet.map,
      normalMap: tex.ironSet.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: tex.ironSet.roughnessMap,
      roughness: 0.72,
      metalness: 0.68,
    });
  }

  buildMacMillanFoundry(): BuiltMap {
    this.zones = MACMILLAN_LAYOUT.zones.map((z) => ({ ...z }));
    this.buildGroundAndArchitectureVisuals();
    this.buildWallsAndCratesFromLayout();
    this.buildInteractablesFromLayout();
    this.placeForestAndPropsFromLayout();

    const allInteractables: WorldInteractable[] = [
      ...this.generators,
      ...this.hooks,
      ...this.pallets,
      ...this.windows,
      ...this.exitGates,
      ...this.lockers,
      ...this.chests,
      ...this.hatchSpots,
    ];

    return {
      nameTh: MACMILLAN_LAYOUT.nameTh,
      nameEn: MACMILLAN_LAYOUT.nameEn,
      zones: this.zones,
      generators: this.generators,
      hooks: this.hooks,
      pallets: this.pallets,
      windows: this.windows,
      exitGates: this.exitGates,
      lockers: this.lockers,
      chests: this.chests,
      hatchSpots: this.hatchSpots,
      allInteractables,
      survivorSpawns: MACMILLAN_LAYOUT.survivorSpawns.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      killerSpawn: new THREE.Vector3(MACMILLAN_LAYOUT.killerSpawn[0], 0, MACMILLAN_LAYOUT.killerSpawn[1]),
    };
  }

  private getZoneName(x: number, z: number): string {
    return lookupZoneName(x, z, this.zones);
  }

  private materialFor(kind: WallMaterialKind): THREE.Material {
    if (kind === 'metal') return this.metalWallMat;
    if (kind === 'wood') return this.woodMat;
    return this.brickMat;
  }

  private addWall(
    cx: number,
    cz: number,
    lenX: number,
    lenZ: number,
    height = 3.8,
    material: THREE.Material = this.brickMat,
    blocksCamera = true,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(lenX, height, lenZ), material);
    mesh.position.set(cx, height * 0.5, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.collision.addBox(cx, height * 0.5, cz, lenX, height, lenZ, 'wall', blocksCamera);
    return mesh;
  }

  private addCrateStack(cx: number, cz: number, w = 1.6, h = 1.8, d = 1.6): void {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.woodMat);
    mesh.position.set(cx, h * 0.5, cz);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.collision.addBox(cx, h * 0.5, cz, w, h, d, 'prop', true);
  }

  private buildGroundAndArchitectureVisuals(): void {
    const tex = TextureFactory.get();
    const size = GAME_CONFIG.MAP_SIZE;

    // Ground plane with full PBR Normal + Roughness
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(size + 36, size + 36),
      new THREE.MeshStandardMaterial({
        map: tex.groundSet.map,
        normalMap: tex.groundSet.normalMap,
        normalScale: new THREE.Vector2(1.1, 1.1),
        roughnessMap: tex.groundSet.roughnessMap,
        roughness: 0.92,
        metalness: 0.08,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Main Foundry floor, steel roof rafters & warm overhead light
    const foundryFloor = new THREE.Mesh(new THREE.BoxGeometry(20.2, 0.06, 16.2), this.concreteMat);
    foundryFloor.position.set(0, 0.03, 0);
    foundryFloor.receiveShadow = true;
    this.scene.add(foundryFloor);

    for (const rz of [-6, -2, 2, 6]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(20.4, 0.25, 0.35), this.ironMat);
      beam.position.set(0, 4.3 + 0.12, rz);
      beam.castShadow = true;
      this.scene.add(beam);
    }

    const foundryLight = new THREE.PointLight(0xffb066, 3.2, 20, 1.6);
    foundryLight.position.set(0, 3.8, 0);
    this.scene.add(foundryLight);

    // Killer Shack floor, slanted roof & amber bulb
    const shackFloor = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.06, 10.2), this.woodMat);
    shackFloor.position.set(-28, 0.03, -28);
    shackFloor.receiveShadow = true;
    this.scene.add(shackFloor);

    const shackRoof = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.2, 10.8), this.metalWallMat);
    shackRoof.position.set(-28, 3.8 + 0.12, -28);
    shackRoof.castShadow = true;
    this.scene.add(shackRoof);

    const shackLight = new THREE.PointLight(0xff8c42, 2.2, 14, 1.8);
    shackLight.position.set(-28, 3.2, -28);
    this.scene.add(shackLight);
  }

  private buildWallsAndCratesFromLayout(): void {
    for (const w of MACMILLAN_LAYOUT.walls) {
      this.addWall(w.cx, w.cz, w.lenX, w.lenZ, w.height, this.materialFor(w.material), w.blocksCamera ?? true);
    }
    for (const c of MACMILLAN_LAYOUT.crates) {
      this.addCrateStack(c.cx, c.cz, c.w, c.h, c.d);
    }
  }

  private buildInteractablesFromLayout(): void {
    // Windows
    for (const w of MACMILLAN_LAYOUT.windows) {
      const { group, auraMesh } = createWindowModel(w.width);
      group.position.set(w.cx, 0, w.cz);
      group.rotation.y = w.rotY;
      this.scene.add(group);
      this.collision.addRotatedBoxAsBounds(w.cx, 0.55, w.cz, w.width, 1.1, 0.42, w.rotY, 'window_base', false);

      const normal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), w.rotY);
      this.windows.push({
        id: w.id,
        type: 'window',
        labelTh: `หน้าต่างกระโดดข้าม #${w.index}`,
        labelEn: `Window Vault #${w.index}`,
        actionHintTh: 'กด [Space] กระโดดข้ามหน้าต่าง (Vault)',
        position: new THREE.Vector3(w.cx, 0, w.cz),
        rotationY: w.rotY,
        radius: 1.5,
        mesh: group,
        auraMesh,
        state: 'open',
        progress: 0,
        zoneName: this.getZoneName(w.cx, w.cz),
        vaultNormal: normal,
      });
    }

    // Pallets
    for (const p of MACMILLAN_LAYOUT.pallets) {
      const { group, plankGroup, auraMesh } = createPalletModel();
      group.position.set(p.cx, 0, p.cz);
      group.rotation.y = p.rotY;
      this.scene.add(group);

      const colliderId = this.collision.addRotatedBoxAsBounds(
        p.cx,
        0.65,
        p.cz,
        1.9,
        1.3,
        1.15,
        p.rotY,
        'pallet',
        false,
        `pallet_col_${p.index}`,
      );
      this.collision.setBoxEnabled(colliderId, false);

      this.pallets.push({
        id: p.id,
        type: 'pallet',
        labelTh: `ไม้พาเลท #${p.index}`,
        labelEn: `Pallet #${p.index}`,
        actionHintTh: 'กด [Space / E] ทดสอบทิ้ง/ตั้ง Pallet',
        position: new THREE.Vector3(p.cx, 0, p.cz),
        rotationY: p.rotY,
        radius: 1.9,
        mesh: group,
        auraMesh,
        state: 'up',
        progress: 0,
        zoneName: this.getZoneName(p.cx, p.cz),
        plankGroup,
        colliderId,
      });
    }

    // Lockers
    for (const l of MACMILLAN_LAYOUT.lockers) {
      const { group, leftDoor, rightDoor, auraMesh } = createLockerModel();
      group.position.set(l.cx, 0, l.cz);
      group.rotation.y = l.rotY;
      this.scene.add(group);
      this.collision.addRotatedBoxAsBounds(l.cx, 1.2, l.cz, 1.08, 2.4, 0.88, l.rotY, 'prop', true);
      const frontNormal = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), l.rotY);

      this.lockers.push({
        id: l.id,
        type: 'locker',
        labelTh: `ตู้ซ่อนตัว #${l.index}`,
        labelEn: `Locker #${l.index}`,
        actionHintTh: 'เข้าซ่อน / ค้นตู้ (Locker)',
        position: new THREE.Vector3(l.cx, 0, l.cz),
        rotationY: l.rotY,
        radius: 1.5,
        mesh: group,
        auraMesh,
        state: 'empty',
        progress: 0,
        zoneName: this.getZoneName(l.cx, l.cz),
        leftDoor,
        rightDoor,
        frontNormal,
      });
    }

    // Chests
    for (const c of MACMILLAN_LAYOUT.chests) {
      const { group, lidMesh, auraMesh } = createChestModel();
      group.position.set(c.cx, 0, c.cz);
      group.rotation.y = c.rotY;
      this.scene.add(group);
      this.collision.addRotatedBoxAsBounds(c.cx, 0.35, c.cz, 1.2, 0.7, 0.72, c.rotY, 'prop', false);

      this.chests.push({
        id: c.id,
        type: 'chest',
        labelTh: `กล่องไอเทม #${c.index}`,
        labelEn: `Supply Chest #${c.index}`,
        actionHintTh: 'กด [E] ค้นหาไอเทม',
        position: new THREE.Vector3(c.cx, 0, c.cz),
        rotationY: c.rotY,
        radius: 1.5,
        mesh: group,
        auraMesh,
        state: 'closed',
        progress: 0,
        zoneName: this.getZoneName(c.cx, c.cz),
        lidMesh,
      });
    }

    // Generators
    for (const g of MACMILLAN_LAYOUT.generators) {
      const { group, pistons, lampLight, bulbMeshes, corruptCage, auraMesh } = createGeneratorModel();
      group.position.set(g.x, 0, g.z);
      group.rotation.y = g.rotY;
      this.scene.add(group);
      this.collision.addRotatedBoxAsBounds(g.x, 0.7, g.z, 1.6, 1.4, 1.2, g.rotY, 'prop', false);

      const slotOffsets = [
        new THREE.Vector3(0, 0, 1.15),
        new THREE.Vector3(0, 0, -1.15),
        new THREE.Vector3(1.3, 0, 0),
        new THREE.Vector3(-1.3, 0, 0),
      ];
      const repairSlots = slotOffsets.map((off) =>
        off.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), g.rotY).add(new THREE.Vector3(g.x, 0, g.z)),
      );

      this.generators.push({
        id: g.id,
        type: 'generator',
        labelTh: `เครื่องปั่นไฟ #${g.index}`,
        labelEn: `Generator #${g.index}`,
        actionHintTh: 'ซ่อม Generator / เตะทำลาย',
        position: new THREE.Vector3(g.x, 0, g.z),
        rotationY: g.rotY,
        radius: 2.1,
        mesh: group,
        auraMesh,
        state: 'incomplete',
        progress: 0,
        zoneName: this.getZoneName(g.x, g.z),
        pistons,
        lampLight,
        bulbMeshes,
        corruptCage,
        repairSlots,
      });
    }

    // Hooks
    for (const h of MACMILLAN_LAYOUT.hooks) {
      const { group, hookPoint, lanternLight, auraMesh } = createHookModel();
      group.position.set(h.x, 0, h.z);
      group.rotation.y = h.rotY;
      this.scene.add(group);
      this.collision.addCylinder(h.x, h.z, 0.34, 3.2, 'hook', false);

      const worldHookPoint = hookPoint
        .clone()
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), h.rotY)
        .add(new THREE.Vector3(h.x, 0, h.z));

      this.hooks.push({
        id: h.id,
        type: 'hook',
        labelTh: `ตะขอสังเวย #${h.index}`,
        labelEn: `Sacrificial Hook #${h.index}`,
        actionHintTh: 'แขวน Survivor / ช่วยเพื่อน',
        position: new THREE.Vector3(h.x, 0, h.z),
        rotationY: h.rotY,
        radius: 1.9,
        mesh: group,
        auraMesh,
        state: 'ready',
        progress: 0,
        zoneName: this.getZoneName(h.x, h.z),
        hookPoint: worldHookPoint,
        lanternLight,
      });
    }

    // Exit Gates
    for (const def of MACMILLAN_LAYOUT.exitGates) {
      const { group, doorMesh, statusBulbs, gateLight, auraMesh } = createExitGateModel();
      group.position.set(def.x, 0, def.z);
      group.rotation.y = def.rotY;
      this.scene.add(group);

      const doorColliderId = this.collision.addRotatedBoxAsBounds(
        def.x,
        2.2,
        def.z,
        4.6,
        4.4,
        0.7,
        def.rotY,
        'wall',
        true,
        `${def.id}_door_col`,
      );

      const switchOffset = new THREE.Vector3(2.4, 0, 0.9)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), def.rotY)
        .add(new THREE.Vector3(def.x, 0, def.z));

      const escapeNormal = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), def.rotY);

      this.exitGates.push({
        id: def.id,
        type: 'exit_gate',
        labelTh: def.labelTh,
        labelEn: def.labelEn,
        actionHintTh: 'สับสวิตช์เปิดประตูเมื่อซ่อมไฟครบ 5 เครื่อง',
        position: switchOffset,
        rotationY: def.rotY,
        radius: 2.5,
        mesh: group,
        auraMesh,
        state: 'unpowered',
        progress: 0,
        zoneName: this.getZoneName(def.x, def.z),
        doorMesh,
        switchPosition: switchOffset,
        statusBulbs,
        gateLight,
        escapeNormal,
        doorColliderId,
      });
    }

    // Hatch Spots
    MACMILLAN_LAYOUT.hatchSpots.forEach((pt, idx) => {
      const { group, lidMesh, hatchLight, mistColumn, auraMesh } = createHatchModel();
      group.position.set(pt.x, 0, pt.z);
      group.visible = idx === 0;
      this.scene.add(group);

      this.hatchSpots.push({
        id: pt.id,
        type: 'hatch_spot',
        labelTh: `ช่องทางหลบหนีพิเศษ (The Hatch) #${pt.index}`,
        labelEn: `The Hatch #${pt.index}`,
        actionHintTh: 'กระโดดลง Hatch เพื่อหลบหนี (Survivor) / ปิด Hatch (Killer)',
        position: new THREE.Vector3(pt.x, 0, pt.z),
        rotationY: 0,
        radius: 2.0,
        mesh: group,
        auraMesh,
        lidMesh,
        hatchLight,
        mistColumn,
        state: idx === 0 ? 'closed' : 'hidden',
        progress: 0,
        zoneName: this.getZoneName(pt.x, pt.z),
      });
    });
  }

  private placeForestAndPropsFromLayout(): void {
    MACMILLAN_LAYOUT.trees.forEach(([x, z], i) => {
      const tree = createDeadTree(i + 1);
      tree.position.set(x, 0, z);
      this.scene.add(tree);
      this.collision.addCylinder(x, z, 0.45, 5.5, 'tree', false);
    });

    const barrelMat = new THREE.MeshStandardMaterial({
      color: 0x3b2a26,
      roughness: 0.72,
      metalness: 0.55,
    });
    for (const [bx, bz] of MACMILLAN_LAYOUT.barrels) {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 1.05, 10), barrelMat);
      barrel.position.set(bx, 0.525, bz);
      barrel.castShadow = true;
      barrel.receiveShadow = true;
      this.scene.add(barrel);
      this.collision.addCylinder(bx, bz, 0.42, 1.1, 'prop', false);
    }

    // Distant silhouette forest ring OUTSIDE perimeter wall (pure visual depth in fog)
    for (let i = 0; i < 36; i++) {
      const angle = (i / 36) * Math.PI * 2;
      const dist = 48 + (i % 4) * 5;
      const tx = Math.cos(angle) * dist;
      const tz = Math.sin(angle) * dist;
      const tree = createDeadTree(i + 40);
      tree.position.set(tx, 0, tz);
      tree.scale.setScalar(1.35);
      this.scene.add(tree);
    }
  }
}
