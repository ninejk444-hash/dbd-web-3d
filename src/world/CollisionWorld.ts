import * as THREE from 'three';
import { GAME_CONFIG } from '../core/GameConfig';

export interface BoxCollider {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  tag: 'wall' | 'prop' | 'pallet' | 'window_base' | 'boundary';
  blocksCamera: boolean;
  enabled: boolean;
}

export interface CylinderCollider {
  id: string;
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
  tag: 'tree' | 'prop' | 'hook';
  blocksCamera: boolean;
  enabled: boolean;
}

export class CollisionWorld {
  private boxes: BoxCollider[] = [];
  private cylinders: CylinderCollider[] = [];
  private boxMap = new Map<string, BoxCollider>();
  private nextId = 1;

  clear(): void {
    this.boxes = [];
    this.cylinders = [];
    this.boxMap.clear();
    this.nextId = 1;
  }

  addBox(
    cx: number,
    cy: number,
    cz: number,
    sizeX: number,
    sizeY: number,
    sizeZ: number,
    tag: BoxCollider['tag'] = 'wall',
    blocksCamera = true,
    customId?: string,
  ): string {
    const id = customId ?? `box_${this.nextId++}`;
    const col: BoxCollider = {
      id,
      minX: cx - sizeX * 0.5,
      maxX: cx + sizeX * 0.5,
      minY: cy - sizeY * 0.5,
      maxY: cy + sizeY * 0.5,
      minZ: cz - sizeZ * 0.5,
      maxZ: cz + sizeZ * 0.5,
      tag,
      blocksCamera,
      enabled: true,
    };
    this.boxes.push(col);
    this.boxMap.set(id, col);
    return id;
  }

  addRotatedBoxAsBounds(
    cx: number,
    cy: number,
    cz: number,
    sizeX: number,
    sizeY: number,
    sizeZ: number,
    rotY: number,
    tag: BoxCollider['tag'] = 'wall',
    blocksCamera = true,
    customId?: string,
  ): string {
    const cos = Math.abs(Math.cos(rotY));
    const sin = Math.abs(Math.sin(rotY));
    const boundX = sizeX * cos + sizeZ * sin;
    const boundZ = sizeX * sin + sizeZ * cos;
    return this.addBox(cx, cy, cz, boundX, sizeY, boundZ, tag, blocksCamera, customId);
  }

  addCylinder(
    x: number,
    z: number,
    radius: number,
    height = 4,
    tag: CylinderCollider['tag'] = 'tree',
    blocksCamera = false,
  ): string {
    const id = `cyl_${this.nextId++}`;
    this.cylinders.push({
      id,
      x,
      z,
      radius,
      minY: 0,
      maxY: height,
      tag,
      blocksCamera,
      enabled: true,
    });
    return id;
  }

  setBoxEnabled(id: string, enabled: boolean): void {
    const box = this.boxMap.get(id);
    if (box) {
      box.enabled = enabled;
    }
  }

  /**
   * Resolves horizontal circle-vs-AABB and circle-vs-cylinder collisions with smooth wall sliding
   * and subtle rounded corner beveling so Survivors & Killers hug tight loops without snagging on sharp corners.
   */
  resolveMovement(position: THREE.Vector3, radius: number, height: number): void {
    const bound = GAME_CONFIG.MAP_HALF_SIZE - radius - 0.35;

    // 4 iterations ensure silky-smooth corner hugging & multi-wall transitions
    for (let iter = 0; iter < 4; iter++) {
      // Clamp within map perimeter
      if (position.x < -bound) position.x = -bound;
      if (position.x > bound) position.x = bound;
      if (position.z < -bound) position.z = -bound;
      if (position.z > bound) position.z = bound;

      // Resolve against AABB boxes (with rounded corner beveling on walls & loop props!)
      for (let i = 0; i < this.boxes.length; i++) {
        const b = this.boxes[i];
        if (!b.enabled) continue;
        if (b.maxY <= position.y + 0.05 || b.minY >= position.y + height) continue;

        const sizeX = b.maxX - b.minX;
        const sizeZ = b.maxZ - b.minZ;
        // Minkowski rounded AABB: flat sides keep exact 0mm plane alignment while 90° corners curve smoothly!
        const bevel =
          b.tag === 'wall' || b.tag === 'prop'
            ? Math.min(0.14, sizeX * 0.22, sizeZ * 0.22)
            : 0;
        const innerMinX = b.minX + bevel;
        const innerMaxX = b.maxX - bevel;
        const innerMinZ = b.minZ + bevel;
        const innerMaxZ = b.maxZ - bevel;
        const effRadius = radius + bevel;

        const closestX = Math.max(innerMinX, Math.min(position.x, innerMaxX));
        const closestZ = Math.max(innerMinZ, Math.min(position.z, innerMaxZ));

        const dx = position.x - closestX;
        const dz = position.z - closestZ;
        const distSq = dx * dx + dz * dz;

        if (distSq < effRadius * effRadius) {
          if (distSq > 1e-8) {
            const dist = Math.sqrt(distSq);
            const push = effRadius - dist;
            position.x += (dx / dist) * push;
            position.z += (dz / dist) * push;
          } else {
            // Center is inside inner core; push out along shortest axis to exact outer face
            const penLeft = position.x - b.minX;
            const penRight = b.maxX - position.x;
            const penTop = position.z - b.minZ;
            const penBottom = b.maxZ - position.z;
            const minPen = Math.min(penLeft, penRight, penTop, penBottom);
            if (minPen === penLeft) position.x = b.minX - radius;
            else if (minPen === penRight) position.x = b.maxX + radius;
            else if (minPen === penTop) position.z = b.minZ - radius;
            else position.z = b.maxZ + radius;
          }
        }
      }

      // Resolve against cylinders (trees, poles, hooks)
      for (let i = 0; i < this.cylinders.length; i++) {
        const c = this.cylinders[i];
        if (!c.enabled) continue;
        if (c.maxY <= position.y + 0.05 || c.minY >= position.y + height) continue;

        const dx = position.x - c.x;
        const dz = position.z - c.z;
        const minDist = radius + c.radius;
        const distSq = dx * dx + dz * dz;

        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq) || 0.0001;
          const push = minDist - dist;
          position.x += (dx / dist) * push;
          position.z += (dz / dist) * push;
        }
      }
    }
  }

  /**
   * Raycast against camera-blocking AABBs so TPS camera smoothly pulls in front of walls.
   * Returns fraction t in [0, 1] along segment origin -> target.
   */
  raycastCamera(origin: THREE.Vector3, target: THREE.Vector3, margin = 0.28): number {
    const dirX = target.x - origin.x;
    const dirY = target.y - origin.y;
    const dirZ = target.z - origin.z;
    const length = Math.hypot(dirX, dirY, dirZ);
    if (length < 0.001) return 1;

    let closestT = 1.0;

    // Also clamp against perimeter boundary
    const half = GAME_CONFIG.MAP_HALF_SIZE - 0.35;
    if (Math.abs(target.x) > half) {
      const limitX = target.x > 0 ? half : -half;
      const t = (limitX - origin.x) / dirX;
      if (t > 0 && t < closestT) closestT = t;
    }
    if (Math.abs(target.z) > half) {
      const limitZ = target.z > 0 ? half : -half;
      const t = (limitZ - origin.z) / dirZ;
      if (t > 0 && t < closestT) closestT = t;
    }

    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (!b.enabled || !b.blocksCamera) continue;

      const t = this.intersectSegmentAABB(
        origin.x, origin.y, origin.z,
        dirX, dirY, dirZ,
        b.minX - margin, b.minY - 0.1, b.minZ - margin,
        b.maxX + margin, b.maxY + 0.1, b.maxZ + margin,
      );
      if (t !== null && t < closestT) {
        closestT = t;
      }
    }

    return Math.max(0.18, closestT);
  }

  private intersectSegmentAABB(
    ox: number, oy: number, oz: number,
    dx: number, dy: number, dz: number,
    minX: number, minY: number, minZ: number,
    maxX: number, maxY: number, maxZ: number,
  ): number | null {
    let tmin = 0.0;
    let tmax = 1.0;

    const axes: [number, number, number, number][] = [
      [ox, dx, minX, maxX],
      [oy, dy, minY, maxY],
      [oz, dz, minZ, maxZ],
    ];

    for (const [o, d, bmin, bmax] of axes) {
      if (Math.abs(d) < 1e-8) {
        if (o < bmin || o > bmax) return null;
      } else {
        const invD = 1 / d;
        let t1 = (bmin - o) * invD;
        let t2 = (bmax - o) * invD;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) return null;
      }
    }

    return tmin >= 0 && tmin <= 1 ? tmin : null;
  }

  getColliderCount(): { boxes: number; cylinders: number } {
    return { boxes: this.boxes.length, cylinders: this.cylinders.length };
  }

  /**
   * Checks if a horizontal disc at (x, z) overlaps any enabled solid collider.
   * Used by A* NavigationGrid and AI bot stuck-avoidance.
   */
  isPointBlocked(x: number, z: number, radius = 0.45, includePallets = false): boolean {
    const bound = GAME_CONFIG.MAP_HALF_SIZE - radius - 0.5;
    if (x < -bound || x > bound || z < -bound || z > bound) return true;

    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (!b.enabled) continue;
      if (!includePallets && b.tag === 'pallet') continue;
      if (b.maxY <= 0.1 || b.minY >= 2.0) continue;

      const closestX = Math.max(b.minX, Math.min(x, b.maxX));
      const closestZ = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - closestX;
      const dz = z - closestZ;
      if (dx * dx + dz * dz < radius * radius) return true;
    }

    for (let i = 0; i < this.cylinders.length; i++) {
      const c = this.cylinders[i];
      if (!c.enabled) continue;
      const dx = x - c.x;
      const dz = z - c.z;
      const minD = radius + c.radius;
      if (dx * dx + dz * dz < minD * minD) return true;
    }

    return false;
  }

  /**
   * Checks 2D eye-height Vision Line-of-Sight (blocked ONLY by tall walls/crates > 1.5m).
   * Killers & Survivors CAN see each other across low windows, generators, and pallets!
   */
  hasVisionLineOfSight(x1: number, z1: number, x2: number, z2: number): boolean {
    const dx = x2 - x1;
    const dz = z2 - z1;
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (!b.enabled || !b.blocksCamera) continue;
      if (b.maxY < 1.5) continue;
      const t = this.intersectSegmentAABB(
        x1, 1.45, z1,
        dx, 0, dz,
        b.minX, b.minY, b.minZ,
        b.maxX, b.maxY, b.maxZ,
      );
      if (t !== null && t > 0.02 && t < 0.98) {
        return false;
      }
    }
    return true;
  }

  /**
   * Alias kept for compatibility with existing callers.
   */
  hasLineOfSight(x1: number, z1: number, x2: number, z2: number): boolean {
    return this.hasVisionLineOfSight(x1, z1, x2, z2);
  }

  /**
   * Strict Walkable Clearance Raycast between (x1, z1) and (x2, z2) inflated by `radius`.
   * Checks EVERY solid BoxCollider (walls, window sills, generators, chests, lockers, crates,
   * and optionally dropped pallets) PLUS EVERY CylinderCollider (trees, hooks, barrels).
   * Guarantees a bot will NEVER try to walk straight through any obstacle!
   */
  hasWalkableLineOfSight(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    radius = 0.44,
    includePallets = true,
  ): boolean {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) return !this.isPointBlocked(x1, z1, radius, includePallets);

    // Check against every enabled BoxCollider expanded horizontally by `radius`
    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (!b.enabled) continue;
      if (!includePallets && b.tag === 'pallet') continue;
      if (b.maxY <= 0.1 || b.minY >= 2.0) continue;

      const t = this.intersectSegmentAABB(
        x1, 0.75, z1,
        dx, 0, dz,
        b.minX - radius, b.minY - 0.5, b.minZ - radius,
        b.maxX + radius, b.maxY + 0.5, b.maxZ + radius,
      );
      if (t !== null && t >= 0 && t <= 1) {
        return false;
      }
    }

    // Check segment-to-circle distance against every CylinderCollider (trees, hooks, barrels)
    for (let i = 0; i < this.cylinders.length; i++) {
      const c = this.cylinders[i];
      if (!c.enabled) continue;
      const proj = ((c.x - x1) * dx + (c.z - z1) * dz) / lenSq;
      const clampedT = Math.max(0, Math.min(1, proj));
      const closestX = x1 + dx * clampedT;
      const closestZ = z1 + dz * clampedT;
      const distX = c.x - closestX;
      const distZ = c.z - closestZ;
      const minD = c.radius + radius;
      if (distX * distX + distZ * distZ < minD * minD) {
        return false;
      }
    }

    return true;
  }

  /**
   * 3D Projectile collision check (used by The Huntress's Hunting Hatchets).
   * Respects actual collider heights so Hatchets fly cleanly over low windows & dropped pallets
   * while colliding with walls, tall crates, trees, and map boundaries!
   */
  hitsSolidProjectile(from: THREE.Vector3, to: THREE.Vector3, radius = 0.09): boolean {
    const bound = GAME_CONFIG.MAP_HALF_SIZE - 0.35;
    if (Math.abs(to.x) > bound || Math.abs(to.z) > bound || to.y <= 0.04) {
      return true;
    }

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;

    for (let i = 0; i < this.boxes.length; i++) {
      const b = this.boxes[i];
      if (!b.enabled) continue;
      const t = this.intersectSegmentAABB(
        from.x, from.y, from.z,
        dx, dy, dz,
        b.minX - radius, b.minY - radius, b.minZ - radius,
        b.maxX + radius, b.maxY + radius, b.maxZ + radius,
      );
      if (t !== null && t >= 0 && t <= 1) {
        return true;
      }
    }

    const lenSq = dx * dx + dz * dz;
    for (let i = 0; i < this.cylinders.length; i++) {
      const c = this.cylinders[i];
      if (!c.enabled) continue;
      const proj = lenSq > 1e-6 ? ((c.x - from.x) * dx + (c.z - from.z) * dz) / lenSq : 0;
      const clampedT = Math.max(0, Math.min(1, proj));
      const hitY = from.y + dy * clampedT;
      if (hitY < c.minY - radius || hitY > c.maxY + radius) continue;
      const closestX = from.x + dx * clampedT;
      const closestZ = from.z + dz * clampedT;
      const distX = c.x - closestX;
      const distZ = c.z - closestZ;
      const minD = c.radius + radius;
      if (distX * distX + distZ * distZ < minD * minD) {
        return true;
      }
    }

    return false;
  }
}
