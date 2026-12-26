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
  tex.anisotropy = 8;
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
    const [canvas, ctx] = createCanvas(512);
    ctx.fillStyle = '#1b221e';
    ctx.fillRect(0, 0, 512, 512);

    // Damp mud puddles (darker & glossy in roughness map) + moss patches
    for (let i = 0; i < 480; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const r = 8 + Math.random() * 34;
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
    for (let i = 0; i < 4200; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const shade = 26 + Math.floor(Math.random() * 38);
      ctx.fillStyle = `rgba(${shade + 2}, ${shade + 7}, ${shade - 3}, 0.6)`;
      ctx.fillRect(x, y, 2, Math.random() > 0.5 ? 5 : 2);
    }

    // Wet puddles look shiny (low roughness ~0.28) where dark, dry grass stays matte (~0.94)
    return {
      map: makeTexture(canvas, 22, 22, true),
      normalMap: buildNormalFromCanvas(canvas, 2.8, 22, 22),
      roughnessMap: buildRoughnessFromCanvas(canvas, 0.3, 0.96, false, 22, 22),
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
