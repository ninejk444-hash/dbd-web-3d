import * as THREE from 'three';

function createCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function makeTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a real tangent-space Normal Map from a color/height canvas via a 3x3 Sobel kernel.
 */
function buildNormalFromCanvas(
  source: HTMLCanvasElement,
  strength = 2.4,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const w = source.width;
  const h = source.height;
  const srcCtx = source.getContext('2d')!;
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  const [outCanvas, outCtx] = createCanvas(w);
  const outImg = outCtx.createImageData(w, h);
  const out = outImg.data;

  const sampleHeight = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    const idx = (wy * w + wx) * 4;
    return (srcData[idx] * 0.299 + srcData[idx + 1] * 0.587 + srcData[idx + 2] * 0.114) / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sampleHeight(x - 1, y - 1);
      const t = sampleHeight(x, y - 1);
      const tr = sampleHeight(x + 1, y - 1);
      const l = sampleHeight(x - 1, y);
      const r = sampleHeight(x + 1, y);
      const bl = sampleHeight(x - 1, y + 1);
      const b = sampleHeight(x, y + 1);
      const br = sampleHeight(x + 1, y + 1);

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * w + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return makeTexture(outCanvas, repeatX, repeatY, false);
}

/**
 * Generates a Roughness Map derived from luminance (darker damp areas can be made glossy wet).
 */
function buildRoughnessFromCanvas(
  source: HTMLCanvasElement,
  minRough: number,
  maxRough: number,
  invert = false,
  repeatX = 1,
  repeatY = 1,
): THREE.CanvasTexture {
  const w = source.width;
  const h = source.height;
  const srcCtx = source.getContext('2d')!;
  const srcData = srcCtx.getImageData(0, 0, w, h).data;

  const [outCanvas, outCtx] = createCanvas(w);
  const outImg = outCtx.createImageData(w, h);
  const out = outImg.data;

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    let lum = (srcData[idx] * 0.299 + srcData[idx + 1] * 0.587 + srcData[idx + 2] * 0.114) / 255;
    if (invert) lum = 1 - lum;
    const v = Math.round((minRough + lum * (maxRough - minRough)) * 255);
    out[idx] = v;
    out[idx + 1] = v;
    out[idx + 2] = v;
    out[idx + 3] = 255;
  }

  outCtx.putImageData(outImg, 0, 0);
  return makeTexture(outCanvas, repeatX, repeatY, false);
}

export interface PBRTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface TextureLibrary {
  ground: THREE.CanvasTexture;
  groundSet: PBRTextureSet;
  foundryGroundSet: PBRTextureSet;
  asylumGroundSet: PBRTextureSet;
  asylumTileSet: PBRTextureSet;
  asylumWallSet: PBRTextureSet;
  catacombGroundSet: PBRTextureSet;
  catacombStoneSet: PBRTextureSet;
  cobblePathSet: PBRTextureSet;
  roadAsphaltSet: PBRTextureSet;
  brickWall: THREE.CanvasTexture;
  brickSet: PBRTextureSet;
  corrugatedMetal: THREE.CanvasTexture;
  metalSet: PBRTextureSet;
  woodPlank: THREE.CanvasTexture;
  woodSet: PBRTextureSet;
  concrete: THREE.CanvasTexture;
  concreteSet: PBRTextureSet;
  rustedIron: THREE.CanvasTexture;
  ironSet: PBRTextureSet;
  redLocker: THREE.CanvasTexture;
  lockerSet: PBRTextureSet;
  bark: THREE.CanvasTexture;
  barkSet: PBRTextureSet;
  redStain: THREE.CanvasTexture;
  fogWisp: THREE.CanvasTexture;
}

export class TextureFactory {
  private static instance: TextureLibrary | null = null;

  static get(): TextureLibrary {
    if (this.instance) return this.instance;

    const groundSet = this.buildGroundSet();
    const foundryGroundSet = this.buildFoundryGroundSet();
    const asylumGroundSet = this.buildAsylumGroundSet();
    const asylumTileSet = this.buildAsylumTileSet();
    const asylumWallSet = this.buildAsylumWallSet();
    const catacombGroundSet = this.buildCatacombGroundSet();
    const catacombStoneSet = this.buildCatacombStoneSet();
    const cobblePathSet = this.buildCobblePathSet();
    const roadAsphaltSet = this.buildRoadAsphaltSet();
    const brickSet = this.buildBrickSet();
    const metalSet = this.buildCorrugatedMetalSet();
    const woodSet = this.buildWoodPlankSet();
    const concreteSet = this.buildConcreteSet();
    const ironSet = this.buildRustedIronSet();
    const lockerSet = this.buildRedLockerSet();
    const barkSet = this.buildBarkSet();

    this.instance = {
      ground: groundSet.map,
      groundSet,
      foundryGroundSet,
      asylumGroundSet,
      asylumTileSet,
      asylumWallSet,
      catacombGroundSet,
      catacombStoneSet,
      cobblePathSet,
      roadAsphaltSet,
      brickWall: brickSet.map,
      brickSet,
      corrugatedMetal: metalSet.map,
      metalSet,
      woodPlank: woodSet.map,
      woodSet,
      concrete: concreteSet.map,
      concreteSet,
      rustedIron: ironSet.map,
      ironSet,
      redLocker: lockerSet.map,
      lockerSet,
      bark: barkSet.map,
      barkSet,
      redStain: this.buildRedStain(),
      fogWisp: this.buildFogWisp(),
    };
    return this.instance;
  }

  private static buildGroundSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#1b221e';
    ctx.fillRect(0, 0, 256, 256);

    // Damp mud puddles (darker & glossy in roughness map) + moss patches
    for (let i = 0; i < 180; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 4 + Math.random() * 18;
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      const puddle = Math.random() > 0.55;
      g.addColorStop(0, puddle ? 'rgba(11, 14, 15, 0.72)' : 'rgba(38, 48, 35, 0.45)');
      g.addColorStop(1, 'rgba(22, 26, 23, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine dead grass tufts, pebbles, twigs
    for (let i = 0; i < 1400; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const shade = 26 + Math.floor(Math.random() * 38);
      ctx.fillStyle = `rgba(${shade + 2}, ${shade + 7}, ${shade - 3}, 0.6)`;
      ctx.fillRect(x, y, 1.5, Math.random() > 0.5 ? 3.5 : 1.5);
    }

    // Wet puddles look shiny (low roughness ~0.28) where dark, dry grass stays matte (~0.94)
    return {
      map: makeTexture(canvas, 22, 22, true),
      normalMap: buildNormalFromCanvas(canvas, 2.5, 22, 22),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.3, 0.96, false, 22, 22),
    };
  }

  /**
   * MAP 1 — BLACKFORGE FOUNDRY: Dark industrial cinder/slag yard with crushed iron dust & glossy oil slicks
   */
  private static buildFoundryGroundSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#1b1d20';
    ctx.fillRect(0, 0, 256, 256);

    // Oil slicks & rusted slag patches
    for (let i = 0; i < 140; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 5 + Math.random() * 18;
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      const roll = Math.random();
      if (roll < 0.45) {
        g.addColorStop(0, 'rgba(9, 11, 14, 0.78)');
      } else if (roll < 0.78) {
        g.addColorStop(0, 'rgba(72, 42, 28, 0.42)');
      } else {
        g.addColorStop(0, 'rgba(46, 50, 56, 0.45)');
      }
      g.addColorStop(1, 'rgba(24, 26, 30, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Crushed coal & cinder grit
    for (let i = 0; i < 1600; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const v = 22 + Math.floor(Math.random() * 44);
      const rust = Math.random() > 0.84;
      ctx.fillStyle = rust ? `rgba(${v + 28}, ${v + 8}, ${v - 2}, 0.62)` : `rgba(${v}, ${v + 2}, ${v + 5}, 0.58)`;
      ctx.fillRect(x, y, 1.5 + (i % 2) * 0.5, 1.5);
    }

    return {
      map: makeTexture(canvas, 20, 20, true),
      normalMap: buildNormalFromCanvas(canvas, 2.7, 20, 20),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.25, 0.94, false, 20, 20),
    };
  }

  /**
   * MAP 2 — CRIMSON ASYLUM: Overgrown cracked institutional concrete courtyard flagstones & dead lawn seams
   */
  private static buildAsylumGroundSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#332f32';
    ctx.fillRect(0, 0, 256, 256);

    const slabs = 4;
    const step = 256 / slabs;
    for (let r = 0; r < slabs; r++) {
      for (let c = 0; c < slabs; c++) {
        const tone = 56 + Math.floor(Math.random() * 20);
        ctx.fillStyle = `rgb(${tone + 6}, ${tone + 1}, ${tone + 3})`;
        ctx.fillRect(c * step + 2, r * step + 2, step - 4, step - 4);
      }
    }

    // Damp grime, moss seams, and subtle dried crimson courtyard stains
    for (let i = 0; i < 110; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 4 + Math.random() * 14;
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      const roll = Math.random();
      if (roll < 0.55) {
        g.addColorStop(0, 'rgba(20, 18, 22, 0.52)');
      } else if (roll < 0.85) {
        g.addColorStop(0, 'rgba(42, 48, 34, 0.45)');
      } else {
        g.addColorStop(0, 'rgba(92, 20, 26, 0.34)');
      }
      g.addColorStop(1, 'rgba(30, 28, 32, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dark flagstone joints + cracks
    ctx.strokeStyle = 'rgba(14, 12, 15, 0.85)';
    ctx.lineWidth = 2.2;
    for (let i = 0; i <= slabs; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i * step);
      ctx.lineTo(256, i * step);
      ctx.stroke();
    }

    // Dead weed tufts sprouting from paving cracks
    for (let i = 0; i < 550; i++) {
      const onVert = i % 2 === 0;
      const seam = Math.floor(Math.random() * slabs) * step;
      const x = onVert ? seam + (Math.random() - 0.5) * 10 : Math.random() * 256;
      const y = onVert ? Math.random() * 256 : seam + (Math.random() - 0.5) * 10;
      ctx.fillStyle = 'rgba(54, 46, 38, 0.55)';
      ctx.fillRect(x, y, 1.5, 2);
    }

    return {
      map: makeTexture(canvas, 18, 18, true),
      normalMap: buildNormalFromCanvas(canvas, 2.8, 18, 18),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.34, 0.94, false, 18, 18),
    };
  }

  /**
   * MAP 2 — CRIMSON ASYLUM INTERIOR FLOOR: Grimy checkered pale/mint-teal hospital ward ceramic tiles
   */
  private static buildAsylumTileSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    const tiles = 8;
    const tSize = 256 / tiles;
    for (let r = 0; r < tiles; r++) {
      for (let c = 0; c < tiles; c++) {
        const light = (r + c) % 2 === 0;
        const jitter = Math.floor(Math.random() * 14) - 7;
        ctx.fillStyle = light
          ? `rgb(${156 + jitter}, ${152 + jitter}, ${146 + jitter})`
          : `rgb(${84 + jitter}, ${106 + jitter}, ${104 + jitter})`;
        ctx.fillRect(c * tSize, r * tSize, tSize, tSize);

        // Grout lines
        ctx.strokeStyle = 'rgba(20, 22, 24, 0.72)';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(c * tSize + 0.5, r * tSize + 0.5, tSize - 1, tSize - 1);
      }
    }

    // Scuff grime & faint dried hospital blood streaks
    for (let i = 0; i < 42; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const rad = 6 + Math.random() * 22;
      const g = ctx.createRadialGradient(x, y, 1, x, y, rad);
      const bloody = Math.random() > 0.72;
      g.addColorStop(0, bloody ? 'rgba(98, 16, 20, 0.48)' : 'rgba(24, 26, 24, 0.42)');
      g.addColorStop(1, 'rgba(24, 24, 24, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cracked tiles
    ctx.strokeStyle = 'rgba(18, 16, 18, 0.75)';
    ctx.lineWidth = 1.2;
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      let x = Math.random() * 256;
      let y = Math.random() * 256;
      ctx.moveTo(x, y);
      for (let s = 0; s < 4; s++) {
        x += (Math.random() - 0.5) * 28;
        y += (Math.random() - 0.5) * 28;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    return {
      map: makeTexture(canvas, 6, 6, true),
      normalMap: buildNormalFromCanvas(canvas, 2.2, 6, 6),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.26, 0.78, false, 6, 6),
    };
  }

  /**
   * MAP 2 — CRIMSON ASYLUM WALLS: Peeling pale institutional plaster + faded teal wainscoting + grime/blood streaks
   */
  private static buildAsylumWallSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    // Upper peeling off-white institutional plaster
    ctx.fillStyle = '#9b958f';
    ctx.fillRect(0, 0, 256, 152);

    // Lower institutional faded teal-green hospital wainscoting
    ctx.fillStyle = '#48605f';
    ctx.fillRect(0, 152, 256, 104);

    // Dark wooden/metal chair rail molding separating upper & lower halves
    ctx.fillStyle = '#24292b';
    ctx.fillRect(0, 146, 256, 9);

    // Peeling plaster patches revealing dark concrete underneath
    for (let i = 0; i < 65; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const w = 6 + Math.random() * 26;
      const h = 4 + Math.random() * 22;
      ctx.fillStyle = Math.random() > 0.35 ? 'rgba(44, 42, 46, 0.42)' : 'rgba(130, 126, 118, 0.32)';
      ctx.fillRect(x, y, w, h);
    }

    // Water seepage & vertical rust/crimson streaks
    for (let i = 0; i < 34; i++) {
      const x = Math.random() * 256;
      const bloody = Math.random() > 0.78;
      ctx.fillStyle = bloody ? 'rgba(104, 18, 22, 0.42)' : 'rgba(22, 24, 22, 0.34)';
      ctx.fillRect(x, Math.random() * 80, 2 + Math.random() * 6, 80 + Math.random() * 176);
    }

    return {
      map: makeTexture(canvas, 2, 1, true),
      normalMap: buildNormalFromCanvas(canvas, 3.0, 2, 1),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.48, 0.94, true, 2, 1),
    };
  }

  /**
   * MAP 3 — WHISPERING CATACOMBS: Deep mossy graveyard loam, lush dark emerald moss & dead autumn forest leaves
   */
  private static buildCatacombGroundSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#152019';
    ctx.fillRect(0, 0, 256, 256);

    // Thick emerald moss mats & dark peat soil depressions
    for (let i = 0; i < 190; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 5 + Math.random() * 20;
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      const roll = Math.random();
      if (roll < 0.45) {
        g.addColorStop(0, 'rgba(32, 66, 44, 0.56)');
      } else if (roll < 0.78) {
        g.addColorStop(0, 'rgba(12, 19, 16, 0.74)');
      } else {
        g.addColorStop(0, 'rgba(54, 48, 30, 0.42)');
      }
      g.addColorStop(1, 'rgba(18, 26, 20, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Scattered dead leaves, lichen flecks & mossy blades
    for (let i = 0; i < 1500; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const roll = Math.random();
      if (roll < 0.5) {
        ctx.fillStyle = 'rgba(42, 82, 54, 0.52)';
      } else if (roll < 0.8) {
        ctx.fillStyle = 'rgba(84, 62, 34, 0.48)';
      } else {
        ctx.fillStyle = 'rgba(110, 128, 114, 0.36)';
      }
      ctx.fillRect(x, y, 2, 1.5);
    }

    return {
      map: makeTexture(canvas, 20, 20, true),
      normalMap: buildNormalFromCanvas(canvas, 2.7, 20, 20),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.36, 0.97, false, 20, 20),
    };
  }

  /**
   * MAP 3 — WHISPERING CATACOMBS WALLS: Weathered medieval mossy gothic ashlar limestone masonry
   */
  private static buildCatacombStoneSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#121a16';
    ctx.fillRect(0, 0, 256, 256);

    const rows = 6;
    const rowH = 256 / rows;
    for (let r = 0; r < rows; r++) {
      let x = -((r * 37) % 48);
      while (x < 256) {
        const w = 44 + ((r * 19 + Math.floor(x)) % 36);
        const shade = 58 + Math.floor(Math.random() * 34);
        ctx.fillStyle = `rgb(${shade - 4}, ${shade + 4}, ${shade})`;
        ctx.fillRect(x + 3, r * rowH + 3, w - 6, rowH - 6);

        // Chiseled stone bevel highlight & grime
        ctx.fillStyle = 'rgba(160, 178, 168, 0.14)';
        ctx.fillRect(x + 3, r * rowH + 3, w - 6, 4);
        ctx.fillStyle = 'rgba(12, 18, 15, 0.36)';
        ctx.fillRect(x + 3, r * rowH + rowH - 9, w - 6, 6);
        x += w;
      }
    }

    // Thick creeping graveyard moss patches
    for (let i = 0; i < 75; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const rad = 6 + Math.random() * 20;
      const g = ctx.createRadialGradient(x, y, 1, x, y, rad);
      g.addColorStop(0, 'rgba(36, 86, 52, 0.62)');
      g.addColorStop(1, 'rgba(24, 52, 34, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    return {
      map: makeTexture(canvas, 2, 1.4, true),
      normalMap: buildNormalFromCanvas(canvas, 4.4, 2, 1.4),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.56, 0.96, true, 2, 1.4),
    };
  }

  /**
   * MAP 3 — ANCIENT CEMETERY COBBLESTONE PATH
   */
  private static buildCobblePathSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#18241c';
    ctx.fillRect(0, 0, 256, 256);

    const rows = 8;
    const cols = 6;
    const rh = 256 / rows;
    const cw = 256 / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const cx = c * cw + off + cw * 0.5;
        const cy = r * rh + rh * 0.5;
        const tone = 68 + Math.floor(Math.random() * 34);
        ctx.fillStyle = `rgb(${tone - 2}, ${tone + 4}, ${tone + 2})`;
        ctx.beginPath();
        ctx.ellipse(cx, cy, cw * 0.4, rh * 0.38, (Math.random() - 0.5) * 0.16, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    return {
      map: makeTexture(canvas, 2, 6, true),
      normalMap: buildNormalFromCanvas(canvas, 3.8, 2, 6),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.42, 0.92, false, 2, 6),
    };
  }

  /**
   * MAP 1 — INDUSTRIAL FACTORY ASPHALT / CONCRETE ROAD WITH WORN YELLOW HAZARD STRIPES
   */
  private static buildRoadAsphaltSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#24282e';
    ctx.fillRect(0, 0, 256, 256);

    // Asphalt grain
    for (let i = 0; i < 3200; i++) {
      const v = 28 + Math.floor(Math.random() * 26);
      ctx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 4}, 0.5)`;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }

    // Worn yellow hazard edge lines along left/right edges
    ctx.fillStyle = 'rgba(186, 142, 42, 0.58)';
    ctx.fillRect(10, 0, 9, 256);
    ctx.fillRect(237, 0, 9, 256);

    // Dashed faded center line
    ctx.fillStyle = 'rgba(168, 152, 108, 0.34)';
    ctx.fillRect(125, 18, 6, 86);
    ctx.fillRect(125, 146, 6, 86);

    // Grime blotches weathering the lines
    for (let i = 0; i < 30; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      ctx.fillStyle = 'rgba(16, 18, 20, 0.46)';
      ctx.beginPath();
      ctx.arc(x, y, 8 + Math.random() * 22, 0, Math.PI * 2);
      ctx.fill();
    }

    return {
      map: makeTexture(canvas, 1, 5, true),
      normalMap: buildNormalFromCanvas(canvas, 2.4, 1, 5),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.34, 0.9, false, 1, 5),
    };
  }

  private static buildBrickSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#18181a';
    ctx.fillRect(0, 0, 256, 256);

    const rows = 8;
    const cols = 4;
    const brickH = 256 / rows;
    const brickW = 256 / cols;

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (brickW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * brickW + offset;
        const y = r * brickH;
        const base = 44 + Math.floor(Math.random() * 26);
        ctx.fillStyle = `rgb(${base + 18}, ${base + 3}, ${base - 4})`;
        ctx.fillRect(x + 2.5, y + 2.5, brickW - 5, brickH - 5);

        // Chipped edges & soot
        ctx.fillStyle = `rgba(12, 12, 14, ${0.18 + Math.random() * 0.28})`;
        ctx.fillRect(x + 2.5, y + 2.5, brickW - 5, brickH * 0.42);
      }
    }

    // Damp vertical streaks
    for (let i = 0; i < 28; i++) {
      const x = Math.random() * 256;
      ctx.fillStyle = 'rgba(7, 11, 10, 0.34)';
      ctx.fillRect(x, 0, 2 + Math.random() * 9, 256);
    }

    return {
      map: makeTexture(canvas, 2, 1.5, true),
      normalMap: buildNormalFromCanvas(canvas, 3.8, 2, 1.5),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.58, 0.96, true, 2, 1.5),
    };
  }

  private static buildCorrugatedMetalSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#262c33';
    ctx.fillRect(0, 0, 256, 256);

    const ribs = 16;
    const ribW = 256 / ribs;
    for (let i = 0; i < ribs; i++) {
      const x = i * ribW;
      const g = ctx.createLinearGradient(x, 0, x + ribW, 0);
      g.addColorStop(0, '#161b20');
      g.addColorStop(0.45, '#46505b');
      g.addColorStop(0.55, '#3b434d');
      g.addColorStop(1, '#14171c');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, ribW, 256);
    }

    // Rust corrosion blotches
    for (let i = 0; i < 75; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 6 + Math.random() * 24;
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      g.addColorStop(0, 'rgba(112, 52, 26, 0.6)');
      g.addColorStop(1, 'rgba(112, 52, 26, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    return {
      map: makeTexture(canvas, 2, 1.5, true),
      normalMap: buildNormalFromCanvas(canvas, 4.2, 2, 1.5),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.32, 0.88, true, 2, 1.5),
    };
  }

  private static buildWoodPlankSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#3b2c20';
    ctx.fillRect(0, 0, 256, 256);

    const planks = 6;
    const plankH = 256 / planks;
    for (let p = 0; p < planks; p++) {
      const y = p * plankH;
      const tone = 50 + Math.floor(Math.random() * 28);
      ctx.fillStyle = `rgb(${tone + 20}, ${tone + 7}, ${tone - 5})`;
      ctx.fillRect(0, y + 2, 256, plankH - 3);

      for (let g = 0; g < 16; g++) {
        ctx.fillStyle = `rgba(18, 11, 6, ${0.18 + Math.random() * 0.24})`;
        ctx.fillRect(0, y + 3 + Math.random() * (plankH - 6), 256, 1.6);
      }

      ctx.fillStyle = '#120c08';
      ctx.fillRect(0, y, 256, 2.5);

      ctx.fillStyle = '#1e1511';
      ctx.beginPath();
      ctx.arc(16, y + plankH * 0.5, 2.8, 0, Math.PI * 2);
      ctx.arc(240, y + plankH * 0.5, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    return {
      map: makeTexture(canvas, 1, 1, true),
      normalMap: buildNormalFromCanvas(canvas, 3.2, 1, 1),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.65, 0.96, true, 1, 1),
    };
  }

  private static buildConcreteSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#30353a';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 2800; i++) {
      const v = 36 + Math.floor(Math.random() * 32);
      ctx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 5}, 0.44)`;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }

    // Oil & damp stains on foundry floor
    for (let i = 0; i < 16; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 12 + Math.random() * 26;
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      g.addColorStop(0, 'rgba(14, 16, 18, 0.55)');
      g.addColorStop(1, 'rgba(14, 16, 18, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = 'rgba(10, 12, 14, 0.8)';
    ctx.lineWidth = 1.6;
    for (let c = 0; c < 5; c++) {
      ctx.beginPath();
      let x = Math.random() * 256;
      let y = Math.random() * 256;
      ctx.moveTo(x, y);
      for (let s = 0; s < 6; s++) {
        x += (Math.random() - 0.5) * 44;
        y += (Math.random() - 0.5) * 44;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    return {
      map: makeTexture(canvas, 4, 4, true),
      normalMap: buildNormalFromCanvas(canvas, 2.5, 4, 4),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.35, 0.92, false, 4, 4),
    };
  }

  private static buildRustedIronSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#332d2b';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 190; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 4 + Math.random() * 19;
      const rust = Math.random() > 0.35;
      ctx.fillStyle = rust ? 'rgba(122, 54, 26, 0.42)' : 'rgba(42, 46, 52, 0.48)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    return {
      map: makeTexture(canvas, 1, 1, true),
      normalMap: buildNormalFromCanvas(canvas, 3.0, 1, 1),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.34, 0.88, false, 1, 1),
    };
  }

  private static buildRedLockerSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#62221e';
    ctx.fillRect(0, 0, 256, 256);

    ctx.fillStyle = '#240b0a';
    ctx.fillRect(126, 0, 4, 256);

    ctx.fillStyle = '#180706';
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(28, 22 + i * 11, 74, 5);
      ctx.fillRect(154, 22 + i * 11, 74, 5);
      ctx.fillRect(28, 178 + i * 10, 74, 4);
      ctx.fillRect(154, 178 + i * 10, 74, 4);
    }

    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = 'rgba(25, 14, 12, 0.28)';
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 8 + Math.random() * 16, 2);
    }

    return {
      map: makeTexture(canvas, 1, 1, true),
      normalMap: buildNormalFromCanvas(canvas, 3.4, 1, 1),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.38, 0.85, true, 1, 1),
    };
  }

  private static buildBarkSet(): PBRTextureSet {
    const [canvas, ctx] = createCanvas(256);
    ctx.fillStyle = '#1e1a17';
    ctx.fillRect(0, 0, 256, 256);

    for (let i = 0; i < 95; i++) {
      const x = Math.random() * 256;
      ctx.fillStyle = Math.random() > 0.45 ? '#322922' : '#100d0b';
      ctx.fillRect(x, 0, 2 + Math.random() * 5, 256);
    }

    return {
      map: makeTexture(canvas, 1, 2, true),
      normalMap: buildNormalFromCanvas(canvas, 4.0, 1, 2),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.72, 0.98, true, 1, 2),
    };
  }

  private static buildRedStain(): THREE.CanvasTexture {
    const [canvas, ctx] = createCanvas(256);
    ctx.clearRect(0, 0, 256, 256);

    const grad = ctx.createRadialGradient(128, 232, 6, 128, 150, 145);
    grad.addColorStop(0, 'rgba(255, 28, 28, 0.88)');
    grad.addColorStop(0.45, 'rgba(220, 16, 18, 0.45)');
    grad.addColorStop(1, 'rgba(180, 0, 0, 0)');

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(128, 244);
    ctx.lineTo(14, 12);
    ctx.lineTo(242, 12);
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    ctx.restore();

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private static buildFogWisp(): THREE.CanvasTexture {
    const [canvas, ctx] = createCanvas(256);
    ctx.clearRect(0, 0, 256, 256);

    for (let i = 0; i < 9; i++) {
      const x = 128 + (Math.random() - 0.5) * 72;
      const y = 128 + (Math.random() - 0.5) * 44;
      const r = 55 + Math.random() * 68;
      const g = ctx.createRadialGradient(x, y, 4, x, y, r);
      g.addColorStop(0, 'rgba(155, 182, 212, 0.16)');
      g.addColorStop(0.6, 'rgba(110, 138, 170, 0.06)');
      g.addColorStop(1, 'rgba(90, 115, 145, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
}
