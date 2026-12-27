import * as THREE from 'three';
import { GAME_CONFIG, type MapId } from '../core/GameConfig';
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
  buildBiomeLandmarksAndTerrain,
  createBiomeCrateProp,
  createBiomeCylinderProp,
  createBiomeTree,
} from '../engine/MapBiomeProps';
import {
  createChestModel,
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
import {
  DEFAULT_MAP_SEED,
  getDynamicMapLayout,
  lookupZoneName,
  type MapLayoutBlueprint,
  type WallMaterialKind,
} from './MapLayoutData';

export interface BuiltMap {
  id: MapId;
  seed: number;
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
  trapperMapTrapSpots: Array<[number, number]>;
}

export class MapBuilder {
  private scene: THREE.Scene;
  private collision: CollisionWorld;
  private brickMat: THREE.MeshStandardMaterial;
  private metalWallMat: THREE.MeshStandardMaterial;
  private woodMat: THREE.MeshStandardMaterial;
  private concreteMat: THREE.MeshStandardMaterial;
  private ironMat: THREE.MeshStandardMaterial;
  private asylumWallMat: THREE.MeshStandardMaterial;
  private asylumTileMat: THREE.MeshStandardMaterial;
  private catacombStoneMat: THREE.MeshStandardMaterial;
  private cobbleMat: THREE.MeshStandardMaterial;
  private sharedMaterials: Set<THREE.Material>;
  private mapRoot: THREE.Group | null = null;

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
    this.asylumWallMat = new THREE.MeshStandardMaterial({
      map: tex.asylumWallSet.map,
      normalMap: tex.asylumWallSet.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: tex.asylumWallSet.roughnessMap,
      roughness: 0.88,
    });
    this.asylumTileMat = new THREE.MeshStandardMaterial({
      map: tex.asylumTileSet.map,
      normalMap: tex.asylumTileSet.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex.asylumTileSet.roughnessMap,
      roughness: 0.72,
      metalness: 0.08,
    });
    this.catacombStoneMat = new THREE.MeshStandardMaterial({
      map: tex.catacombStoneSet.map,
      normalMap: tex.catacombStoneSet.normalMap,
      normalScale: new THREE.Vector2(1.3, 1.3),
      roughnessMap: tex.catacombStoneSet.roughnessMap,
      roughness: 0.92,
    });
    this.cobbleMat = new THREE.MeshStandardMaterial({
      map: tex.cobblePathSet.map,
      normalMap: tex.cobblePathSet.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: tex.cobblePathSet.roughnessMap,
      roughness: 0.88,
    });
    this.sharedMaterials = new Set<THREE.Material>([
      this.brickMat,
      this.metalWallMat,
      this.woodMat,
      this.concreteMat,
      this.ironMat,
      this.asylumWallMat,
      this.asylumTileMat,
      this.catacombStoneMat,
      this.cobbleMat,
    ]);
  }

  clearCurrentMap(): void {
    if (this.mapRoot) {
      const disposedMats = new Set<THREE.Material>();
      this.mapRoot.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) {
            if (mat && !this.sharedMaterials.has(mat) && !disposedMats.has(mat)) {
              disposedMats.add(mat);
              mat.dispose();
            }
          }
        }
      });
      this.scene.remove(this.mapRoot);
      this.mapRoot = null;
    }
    this.collision.clear();
    this.zones = [];
    this.generators = [];
    this.hooks = [];
    this.pallets = [];
    this.windows = [];
    this.exitGates = [];
    this.lockers = [];
    this.chests = [];
    this.hatchSpots = [];
  }

  buildMacMillanFoundry(): BuiltMap {
    return this.buildMap('blackforge', DEFAULT_MAP_SEED);
  }

  buildMap(mapId: MapId = 'blackforge', seed: number = DEFAULT_MAP_SEED): BuiltMap {
    this.clearCurrentMap();
    const layout = getDynamicMapLayout(mapId, seed);

    // Apply per-map PBR material color tints
    this.brickMat.color.setHex(layout.theme.brickTint);
    this.metalWallMat.color.setHex(layout.theme.metalTint);
    this.woodMat.color.setHex(layout.theme.woodTint);
    this.concreteMat.color.setHex(layout.theme.groundTint);

    const root = new THREE.Group();
    root.name = `map_${layout.id}`;
    this.scene.add(root);
    this.mapRoot = root;

    this.zones = layout.zones.map((z) => ({ ...z }));
    this.buildGroundAndArchitectureVisuals(layout, root);
    this.buildWallsAndCratesFromLayout(layout, root);
    this.buildInteractablesFromLayout(layout, root);
    this.placeForestAndPropsFromLayout(layout, root);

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
      id: layout.id,
      seed,
      nameTh: layout.nameTh,
      nameEn: layout.nameEn,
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
      survivorSpawns: layout.survivorSpawns.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      killerSpawn: new THREE.Vector3(layout.killerSpawn[0], 0, layout.killerSpawn[1]),
      trapperMapTrapSpots: layout.trapperMapTrapSpots.map(([x, z]) => [x, z]),
    };
  }

  private getZoneName(x: number, z: number): string {
    return lookupZoneName(x, z, this.zones);
  }

  private materialFor(kind: WallMaterialKind): THREE.Material {
    if (kind === 'metal') return this.metalWallMat;
    if (kind === 'wood') return this.woodMat;
    if (kind === 'plaster') return this.asylumWallMat;
    if (kind === 'stone') return this.catacombStoneMat;
    return this.brickMat;
  }

  private addWall(
    root: THREE.Group,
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
    root.add(mesh);

    // Chest-high mindgame peek walls get a crisp flush coping ledge so players instantly read sightline height!
    if (height <= 1.55) {
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(lenX + 0.04, 0.09, lenZ + 0.04),
        this.concreteMat,
      );
      cap.position.set(cx, height + 0.045, cz);
      cap.receiveShadow = true;
      root.add(cap);
    }

    this.collision.addBox(cx, height * 0.5, cz, lenX, height, lenZ, 'wall', blocksCamera);
    return mesh;
  }

  private addCrateStack(
    root: THREE.Group,
    mapId: MapId,
    cx: number,
    cz: number,
    w = 1.6,
    h = 1.8,
    d = 1.6,
    index = 0,
    blocksCamera?: boolean,
  ): void {
    const prop = createBiomeCrateProp(mapId, w, h, d, index);
    prop.position.set(cx, 0, cz);
    root.add(prop);
    const camBlocks = blocksCamera ?? h >= 1.55;
    this.collision.addBox(cx, h * 0.5, cz, w, h, d, 'prop', camBlocks);
  }

  private buildGroundAndArchitectureVisuals(layout: MapLayoutBlueprint, root: THREE.Group): void {
    const tex = TextureFactory.get();
    const size = GAME_CONFIG.MAP_SIZE;

    // Distinct per-biome PBR ground terrain texture (industrial slag vs cracked hospital flagstones vs mossy graveyard earth)
    const groundSet =
      layout.id === 'blood_asylum'
        ? tex.asylumGroundSet
        : layout.id === 'graveyard_woods'
          ? tex.catacombGroundSet
          : tex.foundryGroundSet;

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(size + 36, size + 36),
      new THREE.MeshStandardMaterial({
        color: layout.theme.groundTint,
        map: groundSet.map,
        normalMap: groundSet.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: groundSet.roughnessMap,
        roughness: 0.92,
        metalness: 0.08,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    root.add(ground);

    for (const fl of layout.structures.floors) {
      const mat =
        fl.material === 'asylum_tile'
          ? this.asylumTileMat
          : fl.material === 'cobble'
            ? this.cobbleMat
            : fl.material === 'wood'
              ? this.woodMat
              : fl.material === 'brick'
                ? this.brickMat
                : this.concreteMat;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(fl.w, 0.06, fl.d), mat);
      mesh.position.set(fl.cx, 0.03, fl.cz);
      mesh.receiveShadow = true;
      root.add(mesh);
    }

    for (const rf of layout.structures.roofs) {
      const mat =
        rf.material === 'iron'
          ? this.ironMat
          : rf.material === 'wood'
            ? this.woodMat
            : rf.material === 'brick'
              ? this.brickMat
              : this.metalWallMat;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(rf.w, rf.h, rf.d), mat);
      mesh.position.set(rf.cx, rf.y, rf.cz);
      mesh.castShadow = true;
      root.add(mesh);
    }

    for (const lt of layout.structures.lights) {
      const pl = new THREE.PointLight(lt.color, lt.intensity, lt.distance, lt.decay);
      pl.userData.lightTier = 'decorative';
      pl.position.set(lt.x, lt.y, lt.z);
      root.add(pl);
    }

    // Build unmistakable per-map landmarks, rooftops, roads, puddles & perimeter accents!
    buildBiomeLandmarksAndTerrain(layout.id, root);
  }

  private buildWallsAndCratesFromLayout(layout: MapLayoutBlueprint, root: THREE.Group): void {
    for (const w of layout.walls) {
      const camBlocks = w.blocksCamera ?? w.height >= 1.55;
      this.addWall(root, w.cx, w.cz, w.lenX, w.lenZ, w.height, this.materialFor(w.material), camBlocks);
    }
    layout.crates.forEach((c, idx) => {
      this.addCrateStack(root, layout.id, c.cx, c.cz, c.w, c.h, c.d, idx, c.blocksCamera);
    });
  }

  private buildInteractablesFromLayout(layout: MapLayoutBlueprint, root: THREE.Group): void {
    // Windows (recessed 0.36m collider depth sits cleanly flush inside 0.38-0.45m walls for snag-free wall-hugging!)
    for (const w of layout.windows) {
      const { group, auraMesh } = createWindowModel(w.width);
      group.position.set(w.cx, 0, w.cz);
      group.rotation.y = w.rotY;
      root.add(group);
      this.collision.addRotatedBoxAsBounds(w.cx, 0.55, w.cz, w.width, 1.1, 0.36, w.rotY, 'window_base', false);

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
    for (const p of layout.pallets) {
      const { group, plankGroup, auraMesh } = createPalletModel();
      group.position.set(p.cx, 0, p.cz);
      group.rotation.y = p.rotY;
      root.add(group);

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
    for (const l of layout.lockers) {
      const { group, leftDoor, rightDoor, crowsGroup, auraMesh } = createLockerModel();
      group.position.set(l.cx, 0, l.cz);
      group.rotation.y = l.rotY;
      root.add(group);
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
        crowsGroup,
        frontNormal,
        doorAnimTimer: 0,
        doorAnimDuration: 0.65,
        doorAnimMode: 'none',
        crowCount: 0,
      });
    }

    // Chests
    for (const c of layout.chests) {
      const { group, lidMesh, auraMesh } = createChestModel();
      group.position.set(c.cx, 0, c.cz);
      group.rotation.y = c.rotY;
      root.add(group);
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
    for (const g of layout.generators) {
      const { group, pistons, lampLight, bulbMeshes, spotlightCone, corruptCage, auraMesh } = createGeneratorModel();
      group.position.set(g.x, 0, g.z);
      group.rotation.y = g.rotY;
      root.add(group);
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
        spotlightCone,
        corruptCage,
        repairSlots,
      });
    }

    // Hooks
    for (const h of layout.hooks) {
      const { group, hookPoint, lanternLight, auraMesh } = createHookModel();
      group.position.set(h.x, 0, h.z);
      group.rotation.y = h.rotY;
      root.add(group);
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
    for (const def of layout.exitGates) {
      const { group, doorMesh, statusBulbs, gateLight, auraMesh } = createExitGateModel();
      group.position.set(def.x, 0, def.z);
      group.rotation.y = def.rotY;
      root.add(group);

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
    layout.hatchSpots.forEach((pt, idx) => {
      const { group, lidMesh, hatchLight, mistColumn, auraMesh } = createHatchModel();
      group.position.set(pt.x, 0, pt.z);
      group.visible = idx === 0;
      root.add(group);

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

  private placeForestAndPropsFromLayout(layout: MapLayoutBlueprint, root: THREE.Group): void {
    layout.trees.forEach(([x, z], i) => {
      const tree = createBiomeTree(layout.id, i + 1);
      tree.position.set(x, 0, z);
      root.add(tree);
      this.collision.addCylinder(x, z, 0.45, 5.5, 'tree', false);
    });

    layout.barrels.forEach(([bx, bz], idx) => {
      const prop = createBiomeCylinderProp(layout.id, idx);
      prop.position.set(bx, 0, bz);
      root.add(prop);
      this.collision.addCylinder(bx, bz, 0.42, 1.1, 'prop', false);
    });

    // Distant silhouette tree ring OUTSIDE perimeter wall (trimmed count & no shadow casting for low-spec FPS!)
    const outerCount = layout.id === 'blood_asylum' ? 12 : layout.id === 'graveyard_woods' ? 24 : 18;
    for (let i = 0; i < outerCount; i++) {
      const angle = (i / outerCount) * Math.PI * 2;
      const dist = 48 + (i % 4) * 5;
      const tx = Math.cos(angle) * dist;
      const tz = Math.sin(angle) * dist;
      const tree = createBiomeTree(layout.id, i + 40);
      tree.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.castShadow = false;
        }
      });
      tree.position.set(tx, 0, tz);
      tree.scale.setScalar(1.35);
      root.add(tree);
    }
  }
}
