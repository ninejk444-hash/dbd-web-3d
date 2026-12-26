import type { GameRole } from '../core/GameConfig';
import { DBD_MENU_ICONS } from './DbdIcons';

const SURVIVOR_TIPS_TH = [
  'อย่าวิ่งโดยไม่จำเป็น เพราะการวิ่งจะทิ้งรอย Scratch Marks สีเลือดบนพื้นและผนังให้ Killer แกะรอยได้ง่าย',
  'ฟังเสียงหัวใจ (Terror Radius) ให้ดี — ยิ่งเต้นถี่และหนัก แสดงว่าฆาตกรกำลังประชิดหลังคุณอยู่',
  'ซ่อม Generator ให้ครบ 5 จาก 7 เครื่อง เพื่อจ่ายไฟเปิดประตูทางออก Exit Gate ทั้งสองฝั่งของ Blackforge Foundry',
  'หากเพื่อนถูกแขวนบนตะขอ จงแบ่งหน้าที่ให้หนึ่งคนเข้าช่วยเหลือ ขณะที่คนอื่นเร่งซ่อมเครื่องปั่นไฟต่อ',
  'การทิ้ง Pallet กระแทกหน้า Killer จะทำให้มันมึนงง (Pallet Stun) และสามารถช่วยเพื่อนที่ถูกอุ้มให้หลุดทันที!',
  'ระวังอย่ากระโดดหน้าต่างเดิมซ้ำครบ 3 ครั้งระหว่างถูกไล่ล่า เพราะ The Eclipse จะปิดผนึกหน้าต่างชั่วคราว',
  'หากกด Skill Check พลาด เครื่องปั่นไฟจะระเบิด เสียความคืบหน้า และส่งเสียงเรียกฆาตกรมาหาทันที',
];

const KILLER_TIPS_TH = [
  'ไล่แกะรอย Scratch Marks สีส้มแดงและหยดเลือดสด (Blood Trails) เพื่อสะกดรอยตามเหยื่อในหมอกหนาทึบ',
  'อย่าจมปลักไล่เหยื่อคนเดิมนานเกินไป หากเหยื่อวน Loop เก่ง ให้ตัดใจไปกดดันเครื่องปั่นไฟที่ใกล้เสร็จแทน',
  'เมื่อฟันเหยื่อล้มลง (Dying) ให้รีบอุ้มไปแขวนบนตะขอสังเวย (Hook) ก่อนที่เหยื่อจะดิ้นหลุดจากบ่า',
  'เมื่อแขวนเหยื่อครบ 3 ขั้น หรือปล่อยเวลาหมดลง กรงเล็บแห่ง The Eclipse จะฉีกกระชากเหยื่อออกจากโลกนี้ทันที',
  'ใช้แสง Red Stain ด้านหน้าหลอกทิศทาง (Mind Game) ตามมุมอับและกำแพงเพื่อตัดเส้นทางหนีของเหยื่อ',
  'เตะทำลาย Generator ที่ถูกซ่อมค้างไว้ (กด E/Space) เพื่อให้เครื่องถดถอยและบีบเกมฝั่งผู้รอดชีวิต',
];

const GENERAL_TIPS_TH = [
  'แสงแรกคือความหวังเดียว (Outlast The Night) — ซ่อมเครื่องปั่นไฟ 5 เครื่องหรือล่าสังเวยเหยื่อก่อนรุ่งสาง',
  'คุณสามารถนำเข้าโมเดลตัวละคร 3D จริง (.glb / .fbx) พร้อมท่าทาง Mixamo ผ่านคลังโมเดล 3D (กด M)',
  'กด [V] ระหว่างการเล่นเพื่อเปิด/ปิด Aura ตรวจจับตำแหน่งเครื่องปั่นไฟ, ตะขอ และประตูใน Blackforge Foundry',
];

interface EmberParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  life: number;
  maxLife: number;
  hue: number;
  isAsh: boolean;
}

export interface LoadingStage {
  label: string;
  targetPct: number;
  delayMs: number;
  work?: () => void | Promise<void>;
}

/**
 * Authentic Dead by Daylight Full-Screen Cinematic Horror Loading Screen
 * Features The Trapper + Fiery 5-Tally artwork, creeping Entity corner tendrils,
 * igniting Offering hex slots, rising ash & blood-orange embers, and stark DBD progress bar.
 */
export class LoadingScreenUI {
  private root: HTMLElement;
  private overlayEl: HTMLElement;
  private emberCanvas: HTMLCanvasElement;
  private emberCtx: CanvasRenderingContext2D;
  private headerTagEl: HTMLElement;
  private statusEl: HTMLElement;
  private pctEl: HTMLElement;
  private fillEl: HTMLElement;
  private tipTitleEl: HTMLElement;
  private tipBodyEl: HTMLElement;

  private embers: EmberParticle[] = [];
  private rafId = 0;
  private active = false;
  private displayPct = 0;
  private targetPct = 0;
  private lastFrameTime = 0;

  constructor(parent: HTMLElement) {
    this.root = parent;
    this.overlayEl = document.createElement('div');
    this.overlayEl.id = 'dbd-loading-screen';
    this.overlayEl.className = 'dbd-loading-screen hidden';
    this.overlayEl.innerHTML = `
      <div class="loading-bg-wrap">
        <img class="loading-bg-img" src="/images/loading-screen.jpg" alt="Ashes Before Dawn Loading" onerror="this.style.display='none'" />
        <div class="loading-bg-vignette"></div>
      </div>
      <div class="loading-entity-corners" aria-hidden="true"></div>
      <canvas id="loading-embers" class="loading-embers"></canvas>

      <div class="loading-top-bar">
        <div id="loading-header-tag" class="loading-header-tag">BLACKFORGE FOUNDRY // ENTERING THE FOG</div>
        <div class="loading-tally-pulse" aria-hidden="true">${DBD_MENU_ICONS.tally5}</div>
      </div>

      <div class="loading-bottom-dock">
        <div class="loading-offerings-row" aria-hidden="true">
          <div class="loading-offering-hex">${DBD_MENU_ICONS.survivorRole}</div>
          <div class="loading-offering-hex">${DBD_MENU_ICONS.bloodpoint}</div>
          <div class="loading-offering-hex">${DBD_MENU_ICONS.generator}</div>
          <div class="loading-offering-hex">${DBD_MENU_ICONS.hook}</div>
          <div class="loading-offering-hex">${DBD_MENU_ICONS.skull}</div>
        </div>

        <div class="loading-tip-card">
          <div id="loading-tip-title" class="loading-tip-title">ASHES BEFORE DAWN // SURVIVOR TIP</div>
          <div id="loading-tip-body" class="loading-tip-body"></div>
        </div>

        <div class="loading-progress-wrap">
          <div class="loading-status-row">
            <span id="loading-status-text" class="loading-status-text">กำลังเข้าสู่หมอกแห่งสุริยคราส...</span>
            <span id="loading-pct-text" class="loading-pct-text">0%</span>
          </div>
          <div class="loading-bar-track">
            <div id="loading-bar-fill" class="loading-bar-fill">
              <div class="loading-bar-spark"></div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.root.appendChild(this.overlayEl);

    this.emberCanvas = this.overlayEl.querySelector('#loading-embers')!;
    this.emberCtx = this.emberCanvas.getContext('2d')!;
    this.headerTagEl = this.overlayEl.querySelector('#loading-header-tag')!;
    this.statusEl = this.overlayEl.querySelector('#loading-status-text')!;
    this.pctEl = this.overlayEl.querySelector('#loading-pct-text')!;
    this.fillEl = this.overlayEl.querySelector('#loading-bar-fill')!;
    this.tipTitleEl = this.overlayEl.querySelector('#loading-tip-title')!;
    this.tipBodyEl = this.overlayEl.querySelector('#loading-tip-body')!;

    window.addEventListener('resize', this.resizeCanvas);
  }

  private resizeCanvas = (): void => {
    if (!this.active) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.emberCanvas.width = Math.round(w * dpr);
    this.emberCanvas.height = Math.round(h * dpr);
    this.emberCanvas.style.width = `${w}px`;
    this.emberCanvas.style.height = `${h}px`;
    this.emberCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  private pickTip(context: 'boot' | GameRole): { title: string; body: string } {
    if (context === 'survivor') {
      const body = SURVIVOR_TIPS_TH[Math.floor(Math.random() * SURVIVOR_TIPS_TH.length)];
      return { title: 'SURVIVOR LORE // เคล็ดลับเอาชีวิตรอด', body };
    }
    if (context === 'killer') {
      const body = KILLER_TIPS_TH[Math.floor(Math.random() * KILLER_TIPS_TH.length)];
      return { title: 'KILLER LORE // เคล็ดลับฝั่งฆาตกร', body };
    }
    const pool = [...GENERAL_TIPS_TH, ...SURVIVOR_TIPS_TH];
    const body = pool[Math.floor(Math.random() * pool.length)];
    return { title: 'ASHES BEFORE DAWN // OUTLAST THE NIGHT', body };
  }

  async runSequence(
    headerTag: string,
    tipContext: 'boot' | GameRole,
    stages: LoadingStage[],
  ): Promise<void> {
    this.show(headerTag, tipContext);

    try {
      for (const stage of stages) {
        this.statusEl.textContent = stage.label;
        this.targetPct = stage.targetPct;

        if (stage.work) {
          await this.waitFrame();
          await stage.work();
        }

        if (stage.delayMs > 0) {
          await this.sleep(stage.delayMs);
        }
      }

      this.targetPct = 100;
      this.displayPct = 100;
      this.applyProgressVisuals(100);
      this.statusEl.textContent = 'หมอกเปิดออกแล้ว — ยินดีต้อนรับสู่ดินแดนแห่ง Ashes Before Dawn...';
      await this.sleep(240);
    } finally {
      await this.hide();
    }
  }

  private show(headerTag: string, tipContext: 'boot' | GameRole): void {
    this.active = true;
    this.displayPct = 0;
    this.targetPct = 0;
    this.applyProgressVisuals(0);

    this.headerTagEl.textContent = headerTag;
    const tip = this.pickTip(tipContext);
    this.tipTitleEl.textContent = tip.title;
    this.tipBodyEl.textContent = tip.body;

    this.overlayEl.classList.remove('hidden', 'fading-out');
    this.resizeCanvas();
    this.seedEmbers();
    this.lastFrameTime = performance.now();
    cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(this.animate);
  }

  private async hide(): Promise<void> {
    this.overlayEl.classList.add('fading-out');
    await this.sleep(520);
    this.active = false;
    cancelAnimationFrame(this.rafId);
    this.overlayEl.classList.add('hidden');
    this.overlayEl.classList.remove('fading-out');
  }

  private seedEmbers(): void {
    this.embers = [];
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    for (let i = 0; i < 88; i++) {
      this.embers.push(this.createEmber(w, h, true));
    }
  }

  private createEmber(w: number, h: number, randomY: boolean): EmberParticle {
    const isAsh = Math.random() < 0.36;
    return {
      x: w * (0.06 + Math.random() * 0.88),
      y: randomY ? Math.random() * h : h + Math.random() * 60,
      vx: (Math.random() - 0.35) * (isAsh ? 22 : 36),
      vy: -(isAsh ? 16 + Math.random() * 34 : 34 + Math.random() * 82),
      size: isAsh ? 1.5 + Math.random() * 2.6 : 1.2 + Math.random() * 2.4,
      alpha: isAsh ? 0.22 + Math.random() * 0.34 : 0.45 + Math.random() * 0.55,
      life: 0,
      maxLife: 2.4 + Math.random() * 4.4,
      hue: 4 + Math.random() * 26,
      isAsh,
    };
  }

  private animate = (now: number): void => {
    if (!this.active) return;
    this.rafId = requestAnimationFrame(this.animate);

    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    if (this.displayPct < this.targetPct) {
      this.displayPct = Math.min(
        this.targetPct,
        this.displayPct + (this.targetPct - this.displayPct) * Math.min(1, dt * 6.5) + dt * 12,
      );
      this.applyProgressVisuals(this.displayPct);
    }

    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const ctx = this.emberCtx;
    ctx.clearRect(0, 0, w, h);

    for (let i = 0; i < this.embers.length; i++) {
      const e = this.embers[i];
      e.life += dt;
      e.x += (e.vx + Math.sin(now * 0.002 + i) * 16) * dt;
      e.y += e.vy * dt;

      if (e.life >= e.maxLife || e.y < -20) {
        this.embers[i] = this.createEmber(w, h, false);
        continue;
      }

      const fade = Math.sin((e.life / e.maxLife) * Math.PI);
      const a = e.alpha * fade;
      if (e.isAsh) {
        ctx.shadowBlur = 0;
        ctx.fillStyle = `rgba(175, 168, 162, ${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(e.x, e.y, e.size * 1.4, e.size * 0.7, i + now * 0.001, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `hsla(${e.hue}, 100%, 58%, ${a.toFixed(3)})`;
        ctx.shadowColor = `hsla(${e.hue}, 100%, 48%, ${Math.min(1, a * 1.2).toFixed(3)})`;
        ctx.shadowBlur = 9;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.shadowBlur = 0;
  };

  private applyProgressVisuals(pct: number): void {
    const clamped = Math.max(0, Math.min(100, pct));
    this.fillEl.style.width = `${clamped.toFixed(1)}%`;
    this.pctEl.textContent = `${Math.round(clamped)}%`;
  }

  private waitFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  dispose(): void {
    this.active = false;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.resizeCanvas);
    this.overlayEl.remove();
  }
}
