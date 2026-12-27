interface AshFlake {
  x: number;
  y: number;
  r: number;
  depth: number;
  vy: number;
  vx: number;
  swayPhase: number;
  swayAmp: number;
  alpha: number;
  warm: boolean;
}

interface FireEmber {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  hue: number;
  wobblePhase: number;
  wobbleFreq: number;
}

interface SmokeWisp {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  alpha: number;
  crimson: boolean;
}

interface FogBank {
  x: number;
  y: number;
  rx: number;
  ry: number;
  vx: number;
  alpha: number;
  phase: number;
  tint: 'cold' | 'crimson' | 'warm';
}

// Pixel-locked anchors in normalized lobby-campfire-horror.jpg coordinates (16:9)
const CAMPFIRE_UV = { u: 0.398, v: 0.768 };
const MOON_UV = { u: 0.365, v: 0.115 };
const KILLER_AURA_UV = { u: 0.785, v: 0.215 };
const CLEAVER_UV = { u: 0.582, v: 0.855 };

/**
 * Real-time 60 FPS Living Horror Ashes Before Dawn Campfire Scene.
 * Renders the haunted Blackforge Forest Campfire & looming Ironjaw with:
 * - Subtle uneasy handheld camera breathing & smooth mouse parallax
 * - Pixel-locked dancing campfire flames & flickering blood-orange ground glow
 * - Rising embers, curling smoke & drifting charred ash flakes
 * - Sinister crimson Eclipse smoke coiling behind The Ironjaw's visor & shoulders
 * - Creeping corner tendrils + rare distant cold storm lightning flashes
 * - Subtle cold moonlight shafts & glinting forged iron poker edge
 */
export class CampfireBackdropAnimator {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private img: HTMLImageElement;
  private imgReady = false;

  private active = true;
  private rafId = 0;
  private lastNow = 0;
  private lastRenderStamp = 0;
  private maxFps = 120;
  private lowSpecMode = true;
  private mediumSpecMode = false;
  private elapsed = 0;
  private width = 1280;
  private height = 720;

  private targetMouseX = 0;
  private targetMouseY = 0;
  private smoothMouseX = 0;
  private smoothMouseY = 0;

  private ashFlakes: AshFlake[] = [];
  private embers: FireEmber[] = [];
  private smokes: SmokeWisp[] = [];
  private fogBanks: FogBank[] = [];

  private emberSpawnAccum = 0;
  private smokeSpawnAccum = 0;
  private killerSmokeAccum = 0;
  private lightningTimer = 6.5;
  private lightningFlash = 0;

  constructor(canvas: HTMLCanvasElement, fallbackImg: HTMLImageElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.img = fallbackImg;

    if (this.img.complete && this.img.naturalWidth > 0) {
      this.imgReady = true;
    } else {
      this.img.addEventListener('load', this.handleImgLoad);
    }

    this.handleResize();
    this.seedAtmosphere();

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('mousemove', this.handleMouseMove, { passive: true });

    this.lastNow = performance.now();
    this.startLoop();
  }

  private handleImgLoad = (): void => {
    this.imgReady = true;
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (!this.active) return;
    const nx = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
    const ny = (e.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    this.targetMouseX = Math.max(-1, Math.min(1, nx));
    this.targetMouseY = Math.max(-1, Math.min(1, ny));
  };

  private handleResize = (): void => {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const maxDpr = this.lowSpecMode ? 0.85 : this.mediumSpecMode ? 1.0 : 1.5;
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.width = w;
    this.height = h;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  setMaxFps(limit: number): void {
    this.maxFps = Math.max(30, Math.min(120, Math.round(limit)));
    this.lastRenderStamp = 0;
  }

  setGraphicsPreset(preset: 'low' | 'medium' | 'high' | 'ultra'): void {
    const nextLow = preset === 'low';
    const nextMed = preset === 'medium';
    if (this.lowSpecMode === nextLow && this.mediumSpecMode === nextMed) return;
    this.lowSpecMode = nextLow;
    this.mediumSpecMode = nextMed;
    this.handleResize();
    this.seedAtmosphere();
  }

  setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (active) {
      this.handleResize();
      this.lastNow = performance.now();
      this.startLoop();
    } else {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  private seedAtmosphere(): void {
    // Drifting dead-forest ash & glowing cinders (scaled down cleanly for low-spec CPUs!)
    const ashCount = this.lowSpecMode ? 42 : this.mediumSpecMode ? 72 : 115;
    this.ashFlakes = [];
    for (let i = 0; i < ashCount; i++) {
      const depth = i < ashCount * 0.56 ? 0.35 + Math.random() * 0.4 : 0.75 + Math.random() * 0.65;
      this.ashFlakes.push({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        r: (0.8 + Math.random() * 1.7) * depth,
        depth,
        vy: (10 + Math.random() * 20) * depth,
        vx: (8 + Math.random() * 16) * depth,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: (12 + Math.random() * 22) * depth,
        alpha: 0.16 + Math.random() * 0.38,
        warm: i % 6 === 0,
      });
    }

    const fogCount = this.lowSpecMode ? 6 : this.mediumSpecMode ? 11 : 18;
    this.fogBanks = [];
    for (let i = 0; i < fogCount; i++) {
      this.fogBanks.push({
        x: Math.random() * (this.width + 520) - 260,
        y: this.height * (0.46 + Math.random() * 0.54),
        rx: 240 + Math.random() * 340,
        ry: 55 + Math.random() * 105,
        vx: 7 + Math.random() * 15,
        alpha: 0.045 + Math.random() * 0.065,
        phase: Math.random() * Math.PI * 2,
        tint: i % 6 === 0 ? 'crimson' : i % 4 === 0 ? 'warm' : 'cold',
      });
    }

    this.embers = [];
    this.smokes = [];
  }

  private startLoop(): void {
    if (this.rafId) return;
    this.rafId = requestAnimationFrame(this.loop);
  }

  private computeCoverRect(): { x: number; y: number; w: number; h: number; scale: number } {
    const natW = this.img.naturalWidth || 1344;
    const natH = this.img.naturalHeight || 756;
    const baseCover = Math.max(this.width / natW, this.height / natH);
    const breathZoom = 1.055 + Math.sin(this.elapsed * 0.28) * 0.014;
    const scale = baseCover * breathZoom;

    const drawW = natW * scale;
    const drawH = natH * scale;
    const maxPanX = Math.max(0, (drawW - this.width) * 0.48);
    const maxPanY = Math.max(0, (drawH - this.height) * 0.48);

    const driftX = Math.sin(this.elapsed * 0.23) * Math.min(18, maxPanX * 0.48);
    const driftY = Math.cos(this.elapsed * 0.19) * Math.min(10, maxPanY * 0.55);
    const paraX = -this.smoothMouseX * Math.min(26, maxPanX * 0.6);
    const paraY = -this.smoothMouseY * Math.min(13, maxPanY * 0.68);

    const x = (this.width - drawW) * 0.5 + driftX + paraX;
    const y = (this.height - drawH) * 0.5 + driftY + paraY;
    return { x, y, w: drawW, h: drawH, scale };
  }

  private spawnEmber(fireX: number, fireY: number, scale: number, nearKiller = false): void {
    const cap = this.lowSpecMode ? 36 : this.mediumSpecMode ? 68 : 110;
    if (this.embers.length >= cap) return;
    this.embers.push({
      x: fireX + (Math.random() - 0.5) * (nearKiller ? 120 : 38) * scale,
      y: fireY + (Math.random() - 0.5) * (nearKiller ? 90 : 18) * scale,
      vx: (Math.random() - 0.35) * (nearKiller ? 18 : 30),
      vy: -(36 + Math.random() * (nearKiller ? 44 : 92)),
      size: 1.0 + Math.random() * 2.3,
      life: 0,
      maxLife: 1.7 + Math.random() * 2.6,
      hue: nearKiller ? 2 + Math.random() * 14 : 12 + Math.random() * 30,
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleFreq: 2.0 + Math.random() * 3.4,
    });
  }

  private spawnSmoke(x: number, y: number, scale: number, crimson: boolean): void {
    const cap = this.lowSpecMode ? 12 : this.mediumSpecMode ? 22 : 34;
    if (this.smokes.length >= cap) return;
    this.smokes.push({
      x: x + (Math.random() - 0.5) * (crimson ? 65 : 20) * scale,
      y: y - (crimson ? 10 : 28) * scale,
      vx: (crimson ? 12 : 8) + Math.random() * 14,
      vy: -(crimson ? 16 : 24) - Math.random() * 18,
      radius: (crimson ? 28 + Math.random() * 26 : 16 + Math.random() * 18) * scale,
      life: 0,
      maxLife: 3.2 + Math.random() * 2.4,
      alpha: crimson ? 0.085 + Math.random() * 0.07 : 0.075 + Math.random() * 0.06,
      crimson,
    });
  }

  /**
   * Draws gnarled, crooked, multi-joint Entity spider-claws subtly framing extreme screen corners
   */
  private drawEntityCornerClaws(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, intensity: number): void {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'miter';

    const claws: Array<{ pts: Array<[number, number]>; width: number; phase: number }> = [
      // Top-right corner crooked spider leg (stays strictly in outer corner, never crosses moon/face!)
      { pts: [[W + 10, -8], [W - 38, 22], [W - 58, 58], [W - 92, 72]], width: 5.2, phase: 0.4 },
      { pts: [[W + 8, 26], [W - 24, 52], [W - 34, 96], [W - 62, 118]], width: 4.0, phase: 1.7 },
      // Bottom-right corner crooked root/claw
      { pts: [[W + 10, H + 6], [W - 44, H - 18], [W - 76, H - 52], [W - 115, H - 62]], width: 5.5, phase: 2.3 },
      { pts: [[W + 6, H - 34], [W - 28, H - 64], [W - 44, H - 108]], width: 3.6, phase: 3.8 },
      // Top-left subtle dark shadow claw
      { pts: [[-10, -6], [34, 18], [52, 52], [82, 64]], width: 4.6, phase: 1.1 },
    ];

    for (const claw of claws) {
      const wiggle = Math.sin(t * 1.45 + claw.phase) * 4.5;
      const drawPath = () => {
        ctx.beginPath();
        claw.pts.forEach(([px, py], idx) => {
          const ox = idx === 0 ? 0 : wiggle * (idx * 0.45);
          const oy = idx === 0 ? 0 : Math.cos(t * 1.1 + claw.phase + idx) * 3.5;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px + ox, py + oy);
        });
      };

      // Obsidian outer body
      ctx.strokeStyle = `rgba(5, 2, 3, ${(0.62 + intensity * 0.34).toFixed(3)})`;
      ctx.lineWidth = claw.width;
      drawPath();
      ctx.stroke();

      // Subtle glowing ember-crimson inner crack
      ctx.strokeStyle = `rgba(185, 24, 20, ${(0.12 + intensity * 0.32).toFixed(3)})`;
      ctx.lineWidth = 1.1;
      drawPath();
      ctx.stroke();
    }
    ctx.restore();
  }

  private loop = (now: number): void => {
    if (!this.active) {
      this.rafId = 0;
      return;
    }
    this.rafId = requestAnimationFrame(this.loop);

    // Cap 2D lobby canvas FPS conservatively so low-spec laptops stay cool & responsive in menus
    const effectiveFps = Math.min(this.maxFps, this.lowSpecMode ? 30 : this.mediumSpecMode ? 45 : 60);
    const frameIntervalMs = 1000 / effectiveFps;
    if (this.lastRenderStamp > 0) {
      const sinceLastMs = now - this.lastRenderStamp;
      if (sinceLastMs < frameIntervalMs - 0.75) {
        return;
      }
      this.lastRenderStamp = now - Math.min(sinceLastMs % frameIntervalMs, frameIntervalMs * 0.5);
    } else {
      this.lastRenderStamp = now;
    }

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastNow) / 1000));
    this.lastNow = now;
    this.elapsed += dt;

    const mFactor = Math.min(1, dt * 3.5);
    this.smoothMouseX += (this.targetMouseX - this.smoothMouseX) * mFactor;
    this.smoothMouseY += (this.targetMouseY - this.smoothMouseY) * mFactor;

    // Rare ominous distant storm lightning flash
    this.lightningTimer -= dt;
    if (this.lightningTimer <= 0) {
      this.lightningFlash = 0.75 + Math.random() * 0.25;
      this.lightningTimer = 9 + Math.random() * 11;
    }
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.4);
    }

    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const rect = this.computeCoverRect();
    const t = this.elapsed;

    const fireX = rect.x + rect.w * CAMPFIRE_UV.u;
    const fireY = rect.y + rect.h * CAMPFIRE_UV.v;
    const moonX = rect.x + rect.w * MOON_UV.u;
    const moonY = rect.y + rect.h * MOON_UV.v;
    const killerX = rect.x + rect.w * KILLER_AURA_UV.u;
    const killerY = rect.y + rect.h * KILLER_AURA_UV.v;
    const cleaverX = rect.x + rect.w * CLEAVER_UV.u;
    const cleaverY = rect.y + rect.h * CLEAVER_UV.v;

    // 1. Base Horror Campfire Artwork
    ctx.fillStyle = '#040305';
    ctx.fillRect(0, 0, W, H);
    if (this.imgReady) {
      ctx.drawImage(this.img, rect.x, rect.y, rect.w, rect.h);
    }

    // Subtle cold storm lightning flash illuminating the dark woods
    if (this.lightningFlash > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const lg = ctx.createRadialGradient(moonX, moonY, 20, moonX, H * 0.35, W * 0.75);
      lg.addColorStop(0, `rgba(186, 214, 245, ${(this.lightningFlash * 0.32).toFixed(3)})`);
      lg.addColorStop(0.55, `rgba(120, 148, 188, ${(this.lightningFlash * 0.14).toFixed(3)})`);
      lg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }

    const flicker =
      1.0 +
      Math.sin(t * 9.5) * 0.11 +
      Math.sin(t * 18.2 + 1.3) * 0.08 +
      Math.cos(t * 28.4 + 0.4) * 0.05 +
      Math.sin(t * 3.1) * 0.07;

    // 2. Eerie Cold Ghostly Moonlight & Diagonal Forest Mist Shafts
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const moonPulse = 0.86 + Math.sin(t * 0.65) * 0.14;
    const moonGrad = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, 220 * rect.scale);
    moonGrad.addColorStop(0, `rgba(210, 228, 250, ${(0.24 * moonPulse).toFixed(3)})`);
    moonGrad.addColorStop(0.38, `rgba(100, 138, 185, ${(0.1 * moonPulse).toFixed(3)})`);
    moonGrad.addColorStop(1, 'rgba(20, 35, 65, 0)');
    ctx.fillStyle = moonGrad;
    ctx.beginPath();
    ctx.arc(moonX, moonY, 220 * rect.scale, 0, Math.PI * 2);
    ctx.fill();

    for (let i = 0; i < 3; i++) {
      const beamSwing = Math.sin(t * 0.3 + i * 2.2) * 30;
      const bx = moonX - 75 + i * 85 + beamSwing;
      const beamGrad = ctx.createLinearGradient(bx, 0, bx - 135, H * 0.8);
      beamGrad.addColorStop(0, 'rgba(155, 186, 225, 0.04)');
      beamGrad.addColorStop(0.55, 'rgba(110, 145, 190, 0.02)');
      beamGrad.addColorStop(1, 'rgba(60, 80, 120, 0)');
      ctx.fillStyle = beamGrad;
      ctx.beginPath();
      ctx.moveTo(bx - 30, 0);
      ctx.lineTo(bx + 52, 0);
      ctx.lineTo(bx - 80, H * 0.82);
      ctx.lineTo(bx - 195, H * 0.82);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 3. Curling Campfire Smoke & Crimson Killer Entity Wisps
    this.smokeSpawnAccum += dt;
    if (this.smokeSpawnAccum >= 0.22) {
      this.smokeSpawnAccum = 0;
      this.spawnSmoke(fireX, fireY, rect.scale, false);
    }
    this.killerSmokeAccum += dt;
    if (this.killerSmokeAccum >= 0.34) {
      this.killerSmokeAccum = 0;
      this.spawnSmoke(killerX, killerY, rect.scale, true);
    }

    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const sm = this.smokes[i];
      sm.life += dt;
      if (sm.life >= sm.maxLife) {
        this.smokes.splice(i, 1);
        continue;
      }
      const p = sm.life / sm.maxLife;
      sm.x += (sm.vx + Math.sin(t * 1.3 + i) * 14) * dt;
      sm.y += sm.vy * dt;
      const rad = sm.radius * (1 + p * 2.1);
      const a = sm.alpha * Math.sin(p * Math.PI);
      const sg = ctx.createRadialGradient(sm.x, sm.y, 1, sm.x, sm.y, rad);
      if (sm.crimson) {
        sg.addColorStop(0, `rgba(195, 28, 24, ${(a * 1.1).toFixed(3)})`);
        sg.addColorStop(0.5, `rgba(92, 10, 14, ${(a * 0.6).toFixed(3)})`);
        sg.addColorStop(1, 'rgba(20, 4, 6, 0)');
      } else {
        sg.addColorStop(0, `rgba(110, 102, 98, ${a.toFixed(3)})`);
        sg.addColorStop(0.55, `rgba(55, 58, 66, ${(a * 0.5).toFixed(3)})`);
        sg.addColorStop(1, 'rgba(20, 22, 28, 0)');
      }
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(sm.x, sm.y, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Additive Campfire Flames, Blood-Orange Ground Bounce, Killer Aura & Cleaver Glint
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Flickering firelight across mud & survivors
    const bounceR = 250 * rect.scale * (0.94 + flicker * 0.08);
    const bounceGrad = ctx.createRadialGradient(fireX, fireY + 12 * rect.scale, 4, fireX, fireY + 12 * rect.scale, bounceR);
    bounceGrad.addColorStop(0, `rgba(255, 132, 38, ${(0.29 * flicker).toFixed(3)})`);
    bounceGrad.addColorStop(0.3, `rgba(220, 62, 18, ${(0.16 * flicker).toFixed(3)})`);
    bounceGrad.addColorStop(0.66, `rgba(145, 22, 10, ${(0.06 * flicker).toFixed(3)})`);
    bounceGrad.addColorStop(1, 'rgba(80, 10, 4, 0)');
    ctx.fillStyle = bounceGrad;
    ctx.beginPath();
    ctx.arc(fireX, fireY + 12 * rect.scale, bounceR, 0, Math.PI * 2);
    ctx.fill();

    // Pulsing crimson dread halo behind Trapper's head & shoulders
    const kPulse = 0.72 + 0.28 * Math.sin(t * 2.1);
    const kRad = 185 * rect.scale * kPulse;
    const kGrad = ctx.createRadialGradient(killerX, killerY, 6, killerX, killerY, kRad);
    kGrad.addColorStop(0, `rgba(195, 22, 20, ${(0.18 * kPulse).toFixed(3)})`);
    kGrad.addColorStop(0.48, `rgba(115, 12, 16, ${(0.09 * kPulse).toFixed(3)})`);
    kGrad.addColorStop(1, 'rgba(40, 4, 6, 0)');
    ctx.fillStyle = kGrad;
    ctx.beginPath();
    ctx.arc(killerX, killerY, kRad, 0, Math.PI * 2);
    ctx.fill();

    // Faint periodic steel glint on the Trapper's blood-stained cleaver
    const glint = Math.pow(Math.max(0, Math.sin(t * 0.85)), 12);
    if (glint > 0.02) {
      const gr = 32 * rect.scale;
      const gg = ctx.createRadialGradient(cleaverX, cleaverY, 1, cleaverX, cleaverY, gr);
      gg.addColorStop(0, `rgba(255, 225, 215, ${(glint * 0.42).toFixed(3)})`);
      gg.addColorStop(0.45, `rgba(220, 42, 36, ${(glint * 0.2).toFixed(3)})`);
      gg.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = gg;
      ctx.beginPath();
      ctx.arc(cleaverX, cleaverY, gr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dancing Campfire Flame Tongues (trimmed on Low preset for crisp 2D canvas speed)
    const flameCount = this.lowSpecMode ? 6 : 11;
    for (let i = 0; i < flameCount; i++) {
      const norm = (i / Math.max(1, flameCount - 1)) * 2 - 1;
      const sway = Math.sin(t * (7.5 + i * 0.9) + i * 1.6) * 8 * rect.scale;
      const stretch = 0.8 + Math.sin(t * (10.8 + i * 1.2) + i) * 0.28;
      const baseX = fireX + norm * 19 * rect.scale;
      const baseY = fireY + 14 * rect.scale - (1 - Math.abs(norm)) * 4 * rect.scale;
      const flameH = (34 + (1 - Math.abs(norm)) * 32) * rect.scale * stretch;
      const flameW = (9 + (1 - Math.abs(norm)) * 7) * rect.scale;

      const fg = ctx.createLinearGradient(baseX, baseY + 4, baseX + sway, baseY - flameH);
      fg.addColorStop(0, 'rgba(255, 240, 185, 0.48)');
      fg.addColorStop(0.35, 'rgba(255, 128, 24, 0.42)');
      fg.addColorStop(0.75, 'rgba(205, 36, 12, 0.24)');
      fg.addColorStop(1, 'rgba(130, 12, 4, 0)');

      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(baseX - flameW, baseY);
      ctx.quadraticCurveTo(baseX - flameW * 0.45 + sway * 0.5, baseY - flameH * 0.55, baseX + sway, baseY - flameH);
      ctx.quadraticCurveTo(baseX + flameW * 0.45 + sway * 0.5, baseY - flameH * 0.55, baseX + flameW, baseY);
      ctx.closePath();
      ctx.fill();
    }

    // 5. Rising Glowing Campfire Sparks & Crimson Killer Embers
    this.emberSpawnAccum += dt;
    while (this.emberSpawnAccum >= 0.036) {
      this.emberSpawnAccum -= 0.036;
      this.spawnEmber(fireX, fireY, rect.scale, false);
      if (Math.random() < 0.28) {
        this.spawnEmber(killerX, killerY + 30 * rect.scale, rect.scale, true);
      }
    }

    for (let i = this.embers.length - 1; i >= 0; i--) {
      const em = this.embers[i];
      em.life += dt;
      if (em.life >= em.maxLife) {
        this.embers.splice(i, 1);
        continue;
      }
      const p = em.life / em.maxLife;
      const swirl = Math.sin(t * em.wobbleFreq + em.wobblePhase) * 32;
      const prevX = em.x;
      const prevY = em.y;
      em.x += (em.vx + swirl + 12) * dt;
      em.y += em.vy * (1 - p * 0.35) * dt;

      const fade = p < 0.12 ? p / 0.12 : 1 - (p - 0.12) / 0.88;
      const sparkle = 0.65 + 0.35 * Math.sin(t * 22 + em.wobblePhase);
      const a = Math.max(0, fade * sparkle);

      ctx.strokeStyle = `hsla(${em.hue}, 100%, 58%, ${(a * 0.72).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.8, em.size * (1 - p * 0.45));
      ctx.beginPath();
      ctx.moveTo(prevX, prevY);
      ctx.lineTo(em.x, em.y);
      ctx.stroke();

      ctx.fillStyle = `hsla(${em.hue + 14}, 100%, 80%, ${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(em.x, em.y, em.size * 0.7, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 6. Drifting Ground Mist & Crimson-Tinted Entity Fog Banks
    for (const fb of this.fogBanks) {
      fb.x += fb.vx * dt;
      if (fb.x - fb.rx > W + 80) {
        fb.x = -fb.rx - 60;
        fb.y = H * (0.48 + Math.random() * 0.52);
      }
      const bobY = fb.y + Math.sin(t * 0.42 + fb.phase) * 10;
      ctx.save();
      ctx.translate(fb.x, bobY);
      ctx.scale(1, fb.ry / fb.rx);
      const fg = ctx.createRadialGradient(0, 0, 10, 0, 0, fb.rx);
      if (fb.tint === 'crimson') {
        fg.addColorStop(0, `rgba(145, 22, 24, ${(fb.alpha * 0.75).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(60, 8, 12, 0)');
      } else if (fb.tint === 'warm') {
        fg.addColorStop(0, `rgba(215, 118, 56, ${(fb.alpha * 0.5).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(120, 48, 22, 0)');
      } else {
        fg.addColorStop(0, `rgba(135, 154, 178, ${fb.alpha.toFixed(3)})`);
        fg.addColorStop(0.55, `rgba(82, 98, 122, ${(fb.alpha * 0.45).toFixed(3)})`);
        fg.addColorStop(1, 'rgba(35, 45, 62, 0)');
      }
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.arc(0, 0, fb.rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 7. Drifting Charred Ash Flakes (Horror Atmosphere!)
    const windGust = Math.sin(t * 0.38) * 16 + Math.sin(t * 1.05) * 6;
    for (const af of this.ashFlakes) {
      af.y += af.vy * dt;
      af.x += (af.vx + windGust * af.depth + Math.sin(t * 1.4 + af.swayPhase) * af.swayAmp) * dt;
      if (af.y > H + 12) {
        af.y = -12;
        af.x = Math.random() * (W + 120) - 60;
      }
      if (af.x > W + 16) af.x = -16;
      if (af.x < -16) af.x = W + 16;

      const dFire = Math.hypot(af.x - fireX, af.y - fireY);
      const fireGlow = Math.max(0, 1 - dFire / (240 * rect.scale));
      if (af.warm || fireGlow > 0.25) {
        ctx.fillStyle = `rgba(255, ${Math.round(115 + fireGlow * 80)}, 55, ${(af.alpha * (0.7 + fireGlow * 0.6)).toFixed(3)})`;
      } else {
        ctx.fillStyle = `rgba(165, 160, 156, ${af.alpha.toFixed(3)})`;
      }
      ctx.beginPath();
      ctx.ellipse(af.x, af.y, af.r * 1.35, af.r * 0.72, af.swayPhase + t, 0, Math.PI * 2);
      ctx.fill();
    }

    // 8. Creeping Entity Spider-Tendrils in Top Corners (intensify during lightning!)
    this.drawEntityCornerClaws(ctx, W, H, t, 0.25 + this.lightningFlash * 0.75);
  };

  dispose(): void {
    this.active = false;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.img.removeEventListener('load', this.handleImgLoad);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('mousemove', this.handleMouseMove);
  }
}
