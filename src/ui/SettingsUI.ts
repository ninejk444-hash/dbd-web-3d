import {
  formatKeyCode,
  type GraphicsPreset,
  KEY_ACTION_META,
  type KeyAction,
  type MaxFpsLimit,
  type ParticleDensity,
  type RenderScaleOption,
  type SettingsManager,
  type ShadowQuality,
  type TouchControlsMode,
} from '../core/SettingsManager';
import { isMobileLayoutViewport, isNativeMobileApp } from '../core/MobilePlatform';

export type SettingsTab = 'controls' | 'audio' | 'graphics' | 'keybindings';

export interface SettingsUICallbacks {
  onTestSfx: () => void;
  onTestMusic: () => void;
  onToast: (msg: string, duration?: number) => void;
  onClose?: () => void;
}

const RESERVED_REBIND_CODES = new Set(['Escape', 'F5', 'F11', 'F12']);

export class SettingsUI {
  private backdropEl: HTMLElement;
  private cardEl: HTMLElement;
  private manager: SettingsManager;
  private callbacks: SettingsUICallbacks;
  private activeTab: SettingsTab = 'controls';
  private listeningAction: KeyAction | null = null;
  private visible = false;

  constructor(parent: HTMLElement, manager: SettingsManager, callbacks: SettingsUICallbacks) {
    this.manager = manager;
    this.callbacks = callbacks;

    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'dbd-settings-modal';
    this.backdropEl.className = 'manual-modal-backdrop hidden';
    this.backdropEl.innerHTML = `<div class="dbd-modal settings-modal-card"></div>`;
    this.cardEl = this.backdropEl.querySelector('.settings-modal-card')!;

    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) {
        this.close();
      }
    });

    window.addEventListener('keydown', this.handleRebindKeyDown, true);
    parent.appendChild(this.backdropEl);
    this.render();
  }

  open(tab?: SettingsTab): void {
    if (tab) this.activeTab = tab;
    this.listeningAction = null;
    this.visible = true;
    this.render();
    this.backdropEl.classList.remove('hidden');
  }

  close(): void {
    this.listeningAction = null;
    this.visible = false;
    this.backdropEl.classList.add('hidden');
    this.callbacks.onClose?.();
  }

  isOpen(): boolean {
    return this.visible;
  }

  isListeningForKey(): boolean {
    return this.listeningAction !== null;
  }

  private handleRebindKeyDown = (e: KeyboardEvent): void => {
    if (!this.visible) return;

    if (this.listeningAction) {
      e.preventDefault();
      e.stopPropagation();

      if (e.code === 'Escape') {
        this.listeningAction = null;
        this.render();
        return;
      }

      if (RESERVED_REBIND_CODES.has(e.code)) {
        this.callbacks.onToast(`⚠️ ปุ่ม ${formatKeyCode(e.code)} สงวนไว้สำหรับระบบ ไม่สามารถตั้งค่าได้`, 2.2);
        return;
      }

      const action = this.listeningAction;
      this.listeningAction = null;
      const { swappedWith } = this.manager.setKeybinding(action, e.code);
      const actionMeta = KEY_ACTION_META.find((m) => m.action === action);
      if (swappedWith) {
        const swappedMeta = KEY_ACTION_META.find((m) => m.action === swappedWith);
        this.callbacks.onToast(
          `⌨️ ตั้งปุ่ม ${actionMeta?.labelTh ?? action} เป็น [${formatKeyCode(e.code)}] (สลับกับ ${swappedMeta?.labelTh ?? swappedWith})`,
          2.6,
        );
      } else {
        this.callbacks.onToast(`⌨️ ตั้งปุ่ม ${actionMeta?.labelTh ?? action} เป็น [${formatKeyCode(e.code)}] แล้ว`, 2.0);
      }
      this.render();
      return;
    }

    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    }
  };

  private render(): void {
    const s = this.manager.get();
    const isMobile = isMobileLayoutViewport(s.touchControlsMode);
    if (isMobile && this.activeTab === 'keybindings') {
      this.activeTab = 'controls';
    }

    const mobileTouchRowsHtml = `
        <div class="set-row">
          <div class="set-info">
            <div class="set-label">โหมดปุ่มสัมผัสมือถือ (Mobile Touch HUD)</div>
            <div class="set-desc">จอยสติ๊กลอย + ปุ่มแอ็กชันสไตล์เกมมือถือ (เปิดอัตโนมัติบน Android หรือเปิดทดสอบบนคอมได้)</div>
          </div>
          <div class="set-control pill-toggle-group">
            ${(
              [
                ['auto', 'อัตโนมัติ'],
                ['on', 'เปิดตลอด'],
                ['off', 'ปิด'],
              ] as const
            )
              .map(
                ([id, label]) =>
                  `<button class="toggle-pill ${s.touchControlsMode === id ? 'active' : ''}" data-touchmode="${id}">${label}</button>`,
              )
              .join('')}
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">ความไวกล้องสัมผัส (Touch Look Sensitivity)</div>
            <div class="set-desc">ปรับความเร็วการปัดนิ้วหมุนกล้องบนหน้าจอมือถือ</div>
          </div>
          <div class="set-control range-wrap">
            <input id="set-touch-sens" type="range" min="0.4" max="2.5" step="0.05" value="${s.touchSensitivity.toFixed(2)}" />
            <span id="set-touch-sens-val" class="set-val-badge">${s.touchSensitivity.toFixed(2)}x</span>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">ขนาดปุ่มสัมผัสมือถือ (Button Scale)</div>
            <div class="set-desc">ขยายหรือย่อขนาดจอยสติ๊กและปุ่มกดให้พอดีกับนิ้วมือและขนาดหน้าจอ</div>
          </div>
          <div class="set-control range-wrap">
            <input id="set-touch-scale" type="range" min="80" max="125" step="5" value="${Math.round(s.touchButtonScale * 100)}" />
            <span id="set-touch-scale-val" class="set-val-badge">${Math.round(s.touchButtonScale * 100)}%</span>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">ความทึบปุ่มสัมผัส (HUD Opacity)</div>
            <div class="set-desc">ปรับความโปร่งใสของปุ่มสัมผัสมือถือเพื่อเพิ่มทัศนวิสัยในฉากมืด</div>
          </div>
          <div class="set-control range-wrap">
            <input id="set-touch-opacity" type="range" min="45" max="100" step="5" value="${Math.round(s.touchHudOpacity * 100)}" />
            <span id="set-touch-opacity-val" class="set-val-badge">${Math.round(s.touchHudOpacity * 100)}%</span>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">การสั่นสะเทือนมือถือ (Haptic Feedback)</div>
            <div class="set-desc">สั่นตอบสนองเมื่อฟันโจมตี กด Skill Check หรือโต้ตอบบน Android</div>
          </div>
          <div class="set-control">
            <button id="set-haptics" class="set-toggle-btn ${s.hapticFeedback ? 'on' : ''}">${s.hapticFeedback ? 'เปิด (ON)' : 'ปิด (OFF)'}</button>
          </div>
        </div>
    `;

    const desktopMouseRowsHtml = isNativeMobileApp()
      ? ''
      : `
        <div class="set-row">
          <div class="set-info">
            <div class="set-label">ความไวเมาส์ (Mouse Sensitivity)</div>
            <div class="set-desc">ปรับความเร็วการหมุนกล้องทั้งมุมมอง TPS (Survivor) และ FPS (Killer)</div>
          </div>
          <div class="set-control range-wrap">
            <input id="set-sens" type="range" min="0.25" max="2.5" step="0.05" value="${s.mouseSensitivity.toFixed(2)}" />
            <span id="set-sens-val" class="set-val-badge">${s.mouseSensitivity.toFixed(2)}x</span>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">รูปแบบปุ่มย่อตัว (Crouch Mode)</div>
            <div class="set-desc">สลับเปิด/ปิด (Toggle) หรือกดค้างไว้เพื่อย่อตัว (Hold)</div>
          </div>
          <div class="set-control pill-toggle-group">
            <button class="toggle-pill ${s.crouchMode === 'toggle' ? 'active' : ''}" data-crouch="toggle">สลับ (Toggle)</button>
            <button class="toggle-pill ${s.crouchMode === 'hold' ? 'active' : ''}" data-crouch="hold">กดค้าง (Hold)</button>
          </div>
        </div>
    `;

    const controlsTabHtml = `
      <div class="set-panel">
        ${isMobile ? mobileTouchRowsHtml : ''}

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">มุมมองกล้อง FOV (Field of View)</div>
            <div class="set-desc">มุมกว้างช่วยให้เห็น Killer รอบจุด Loop ง่ายขึ้น (ต้นฉบับ ~70°–87°)</div>
          </div>
          <div class="set-control range-wrap">
            <input id="set-fov" type="range" min="60" max="95" step="1" value="${s.fov}" />
            <span id="set-fov-val" class="set-val-badge">${s.fov}°</span>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">กลับแกน Y กล้อง (Invert Y-Axis)</div>
            <div class="set-desc">สลับทิศทางการเงยหน้า / ก้มหน้าเมื่อเลื่อนกล้องขึ้นลง</div>
          </div>
          <div class="set-control">
            <button id="set-invert-y" class="set-toggle-btn ${s.invertY ? 'on' : ''}">${s.invertY ? 'เปิด (Inverted)' : 'ปิด (ปกติ)'}</button>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">แสดงตัวนับเฟรมเรตและพิกัด (Show FPS)</div>
            <div class="set-desc">แสดงค่า FPS และตำแหน่ง X/Z มุมซ้ายบนขณะเล่น</div>
          </div>
          <div class="set-control">
            <button id="set-show-fps" class="set-toggle-btn ${s.showFps ? 'on' : ''}">${s.showFps ? 'แสดง (ON)' : 'ซ่อน (OFF)'}</button>
          </div>
        </div>

        ${desktopMouseRowsHtml}
        ${!isMobile ? mobileTouchRowsHtml : ''}
      </div>
    `;

    const audioTabHtml = `
      <div class="set-panel">
        <div class="set-row">
          <div class="set-info">
            <div class="set-label">เสียงรวมทั้งหมด (Master Volume)</div>
            <div class="set-desc">ควบคุมความดังรวมทุกหมวด พร้อมระบบ Limiter กันเสียงแตก</div>
          </div>
          <div class="set-control range-wrap">
            <input id="set-vol-master" type="range" min="0" max="100" step="1" value="${Math.round(s.masterVolume * 100)}" />
            <span id="set-vol-master-val" class="set-val-badge">${Math.round(s.masterVolume * 100)}%</span>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">เสียงเอฟเฟกต์รอบทิศทาง (3D SFX)</div>
            <div class="set-desc">เสียงฝีเท้า, กรีดร้อง, ฟันอาวุธ, ระฆัง Phantom, เลื่อยยนต์, กับดักเหล็ก, Skill Check</div>
          </div>
          <div class="set-control range-wrap">
            <input id="set-vol-sfx" type="range" min="0" max="100" step="1" value="${Math.round(s.sfxVolume * 100)}" />
            <span id="set-vol-sfx-val" class="set-val-badge">${Math.round(s.sfxVolume * 100)}%</span>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">ดนตรีประกอบ, เสียงหัวใจ &amp; เพลงไล่ล่า (Music &amp; Terror)</div>
            <div class="set-desc">ดนตรีประกอบหลอนเศร้า (Lobby/ในหมอก), เสียงหัวใจ Terror Radius, เพลง Chase และเสียงฮัม Lullaby 45m ของ Woodsman</div>
          </div>
          <div class="set-control range-wrap">
            <input id="set-vol-music" type="range" min="0" max="100" step="1" value="${Math.round(s.musicVolume * 100)}" />
            <span id="set-vol-music-val" class="set-val-badge">${Math.round(s.musicVolume * 100)}%</span>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">เสียงบรรยากาศ &amp; เครื่องปั่นไฟ 3D (Ambience)</div>
            <div class="set-desc">เสียงลมหมอก, เสียงเครื่องปั่นไฟ 3D ตามความคืบหน้า และเสียงฮัมของ The Hatch</div>
          </div>
          <div class="set-control range-wrap">
            <input id="set-vol-amb" type="range" min="0" max="100" step="1" value="${Math.round(s.ambienceVolume * 100)}" />
            <span id="set-vol-amb-val" class="set-val-badge">${Math.round(s.ambienceVolume * 100)}%</span>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">หัวใจเต้นบนหน้าอกผู้รอดชีวิต (Visual Terror Radius)</div>
            <div class="set-desc">แสดงหัวใจสีแดงเรืองแสงเต้นกลางหน้าอก Survivor ซิงก์กับเสียงหัวใจเต้นเมื่อ Killer เข้าใกล้</div>
          </div>
          <div class="set-control">
            <button id="set-visual-heart" class="set-toggle-btn ${s.visualHeartbeat ? 'on' : ''}">${s.visualHeartbeat ? 'เปิด (ON)' : 'ปิด (OFF)'}</button>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">ปิดเสียงทั้งหมดชั่วคราว (Mute Audio)</div>
            <div class="set-desc">ปิดเสียงทุกช่องอย่างรวดเร็ว (ซิงก์กับปุ่มลำโพงหน้า Lobby)</div>
          </div>
          <div class="set-control" style="display:flex;gap:8px;flex-wrap:wrap">
            <button id="set-mute-btn" class="set-toggle-btn ${s.muted ? 'danger' : 'on'}">${s.muted ? 'ปิดเสียงอยู่ (MUTED)' : 'เปิดเสียง (ON)'}</button>
            <button id="set-test-sfx" class="mini-btn">ทดสอบ SFX</button>
            <button id="set-test-music" class="mini-btn">ทดสอบ Terror</button>
          </div>
        </div>
      </div>
    `;

    const graphicsTabHtml = `
      <div class="set-panel">
        <div class="set-row">
          <div class="set-info">
            <div class="set-label">พรีเซ็ตคุณภาพกราฟิก (Graphics Preset)</div>
            <div class="set-desc">ค่าเริ่มต้นปรับให้เหมาะกับเครื่องสเปกต่ำเพื่อความลื่นไหลสูงสุด (เปลี่ยนได้ทันที)</div>
          </div>
          <div class="set-control pill-toggle-group">
            ${(
              [
                ['low', 'ต่ำ (ลื่นสุด)'],
                ['medium', 'กลาง (Med)'],
                ['high', 'สูง (High)'],
                ['ultra', 'สูงสุด (Ultra)'],
              ] as const
            )
              .map(
                ([id, label]) =>
                  `<button class="toggle-pill ${s.graphicsPreset === id ? 'active' : ''}" data-preset="${id}">${label}</button>`,
              )
              .join('')}
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">ความละเอียดฉาก 3D (Render Scale)</div>
            <div class="set-desc">ลดสเกลภาพ 3D ช่วยเพิ่ม FPS มหาศาลบนการ์ดจอออนบอร์ด โดยตัวหนังสือและ HUD ยังคมชัด 100%</div>
          </div>
          <div class="set-control pill-toggle-group">
            ${(
              [
                [0.6, '60% (ประหยัดสุด)'],
                [0.75, '75% (แนะนำ)'],
                [0.85, '85%'],
                [1.0, '100% (คมสุด)'],
              ] as const
            )
              .map(
                ([scale, label]) =>
                  `<button class="toggle-pill ${s.renderScale === scale ? 'active' : ''}" data-rscale="${scale}">${label}</button>`,
              )
              .join('')}
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">คุณภาพเงาแสงจันทร์ (Shadow Quality)</div>
            <div class="set-desc">ความละเอียดแผนที่เงา (ปิดเงาช่วยเพิ่ม FPS สูงสุดบนเครื่องสเปกประหยัด)</div>
          </div>
          <div class="set-control pill-toggle-group">
            ${(
              [
                ['off', 'ปิด'],
                ['low', 'ต่ำ (512)'],
                ['medium', 'กลาง (1024)'],
                ['high', 'สูง (2048)'],
              ] as const
            )
              .map(
                ([id, label]) =>
                  `<button class="toggle-pill ${s.shadowQuality === id ? 'active' : ''}" data-shadow="${id}">${label}</button>`,
              )
              .join('')}
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">Post-Processing (UnrealBloom &amp; Film Grain)</div>
            <div class="set-desc">เอฟเฟกต์แสงฟุ้งจากไฟ Generator/ตะขอ และเกรนฟิล์มสยองขวัญ</div>
          </div>
          <div class="set-control">
            <button id="set-postfx" class="set-toggle-btn ${s.postProcessing ? 'on' : ''}">${s.postProcessing ? 'เปิด (ON)' : 'ปิด (OFF)'}</button>
          </div>
        </div>

        <div class="set-row">
          <div class="set-info">
            <div class="set-label">ความหนาแน่นพาร์ติเคิลและหมอก (Particles &amp; Mist)</div>
            <div class="set-desc">ควบคุมจำนวนประกายไฟ Generator, ละอองเลือด, ควัน Cloak และหมอกเรี่ยพื้น</div>
          </div>
          <div class="set-control pill-toggle-group">
            ${(
              [
                ['low', 'ต่ำ'],
                ['medium', 'กลาง'],
                ['high', 'สูง'],
              ] as const
            )
              .map(
                ([id, label]) =>
                  `<button class="toggle-pill ${s.particleDensity === id ? 'active' : ''}" data-particles="${id}">${label}</button>`,
              )
              .join('')}
          </div>
        </div>
        <div class="set-row">
          <div class="set-info">
            <div class="set-label">จำกัดเฟรมเรตสูงสุด (Max FPS Limit)</div>
            <div class="set-desc">จำกัด FPS สูงสุดไว้ที่ 120 FPS (รองรับจอ 120Hz+ เต็มที่ และช่วยลดภาระการ์ดจอบนจอ 144Hz–240Hz)</div>
          </div>
          <div class="set-control pill-toggle-group">
            ${(
              [
                [30, '30 FPS'],
                [60, '60 FPS'],
                [120, '120 FPS (สูงสุด)'],
              ] as const
            )
              .map(
                ([fps, label]) =>
                  `<button class="toggle-pill ${s.maxFps === fps ? 'active' : ''}" data-maxfps="${fps}">${label}</button>`,
              )
              .join('')}
          </div>
        </div>
      </div>
    `;

    const keybindingsTabHtml = `
      <div class="set-panel">
        <div class="set-kb-hint">
          คลิกที่ปุ่มด้านขวาเพื่อตั้งคีย์ใหม่ (กด <kbd>Esc</kbd> เพื่อยกเลิก) • ปุ่มคลิกซ้าย (โจมตี/โต้ตอบ) และคลิกขวา (ใช้ไอเทม/พลัง Killer) ทำงานร่วมกันอัตโนมัติ
        </div>
        <div class="set-kb-grid">
          ${KEY_ACTION_META.map((item) => {
            const listening = this.listeningAction === item.action;
            const code = s.keybindings[item.action];
            return `
              <div class="set-kb-row ${listening ? 'listening' : ''}">
                <div class="set-kb-meta">
                  <div class="set-kb-title">${item.labelTh} <small>(${item.labelEn})</small></div>
                  <div class="set-kb-desc">${item.descTh}</div>
                </div>
                <button class="set-kb-btn ${listening ? 'listening' : ''}" data-action="${item.action}">
                  ${listening ? 'กดปุ่มที่ต้องการ...' : formatKeyCode(code)}
                </button>
              </div>
            `;
          }).join('')}
        </div>
        <div class="set-kb-actions">
          <button id="set-reset-kb" class="mini-btn">↺ รีเซ็ตเฉพาะปุ่มคีย์บอร์ด</button>
        </div>
      </div>
    `;

    const bodyHtml =
      this.activeTab === 'controls'
        ? controlsTabHtml
        : this.activeTab === 'audio'
          ? audioTabHtml
          : this.activeTab === 'graphics'
            ? graphicsTabHtml
            : keybindingsTabHtml;

    this.cardEl.innerHTML = `
      <div class="studio-header">
        <div>
          <div class="studio-kicker">SYSTEM SETTINGS // CONTROLS, AUDIO &amp; GRAPHICS</div>
          <h2 class="studio-title">${isMobile ? 'ตั้งค่าระบบสัมผัส เสียง 3D และกราฟิก' : 'ตั้งค่าระบบเกม เสียง 3D กราฟิก และปุ่มคีย์บอร์ด'}</h2>
        </div>
        <button id="set-close-btn" class="studio-icon-btn" title="ปิด [Esc]">✕</button>
      </div>

      <div class="lo-tabs-bar set-tabs-bar">
        <button class="studio-tab ${this.activeTab === 'controls' ? 'active' : ''}" data-tab="controls">${isMobile ? 'สัมผัส &amp; กล้อง' : 'เมาส์ &amp; กล้อง'}</button>
        <button class="studio-tab ${this.activeTab === 'audio' ? 'active' : ''}" data-tab="audio">ระดับเสียง 3D</button>
        <button class="studio-tab ${this.activeTab === 'graphics' ? 'active' : ''}" data-tab="graphics">กราฟิก &amp; เงา</button>
        ${isMobile ? '' : `<button class="studio-tab ${this.activeTab === 'keybindings' ? 'active' : ''}" data-tab="keybindings">ปุ่มคีย์บอร์ด</button>`}
      </div>

      <div class="set-scroll-body">${bodyHtml}</div>

      <div class="lo-footer">
        <button id="set-reset-all" class="mini-btn danger-btn">↺ รีเซ็ตการตั้งค่าทั้งหมด</button>
        <button id="set-done-btn" class="mini-btn primary">✓ บันทึกและปิดหน้าต่าง</button>
      </div>
    `;

    this.bindRenderedControls();
  }

  private bindRenderedControls(): void {
    this.cardEl.querySelector('#set-close-btn')?.addEventListener('click', () => this.close());
    this.cardEl.querySelector('#set-done-btn')?.addEventListener('click', () => this.close());

    this.cardEl.querySelector('#set-reset-all')?.addEventListener('click', () => {
      this.manager.resetAll();
      this.callbacks.onToast('↺ รีเซ็ตการตั้งค่าทั้งหมดกลับเป็นค่าเริ่มต้นแล้ว', 2.2);
      this.render();
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>('.set-tabs-bar .studio-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.listeningAction = null;
        this.activeTab = btn.dataset.tab as SettingsTab;
        this.render();
      });
    });

    // Tab 1: Controls & Mouse
    const sensInput = this.cardEl.querySelector<HTMLInputElement>('#set-sens');
    const sensVal = this.cardEl.querySelector('#set-sens-val');
    sensInput?.addEventListener('input', () => {
      const val = Number(sensInput.value);
      if (sensVal) sensVal.textContent = `${val.toFixed(2)}x`;
      this.manager.update({ mouseSensitivity: val });
    });

    const fovInput = this.cardEl.querySelector<HTMLInputElement>('#set-fov');
    const fovVal = this.cardEl.querySelector('#set-fov-val');
    fovInput?.addEventListener('input', () => {
      const val = Number(fovInput.value);
      if (fovVal) fovVal.textContent = `${val}°`;
      this.manager.update({ fov: val });
    });

    this.cardEl.querySelector('#set-invert-y')?.addEventListener('click', () => {
      this.manager.update({ invertY: !this.manager.get().invertY });
      this.render();
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>('[data-crouch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.manager.update({ crouchMode: btn.dataset.crouch === 'hold' ? 'hold' : 'toggle' });
        this.render();
      });
    });

    this.cardEl.querySelector('#set-show-fps')?.addEventListener('click', () => {
      this.manager.update({ showFps: !this.manager.get().showFps });
      this.render();
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>('[data-touchmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.manager.update({ touchControlsMode: btn.dataset.touchmode as TouchControlsMode });
        this.render();
      });
    });

    const touchSensInput = this.cardEl.querySelector<HTMLInputElement>('#set-touch-sens');
    const touchSensVal = this.cardEl.querySelector('#set-touch-sens-val');
    touchSensInput?.addEventListener('input', () => {
      const val = Number(touchSensInput.value);
      if (touchSensVal) touchSensVal.textContent = `${val.toFixed(2)}x`;
      this.manager.update({ touchSensitivity: val });
    });

    const touchScaleInput = this.cardEl.querySelector<HTMLInputElement>('#set-touch-scale');
    const touchScaleVal = this.cardEl.querySelector('#set-touch-scale-val');
    touchScaleInput?.addEventListener('input', () => {
      const pct = Number(touchScaleInput.value);
      if (touchScaleVal) touchScaleVal.textContent = `${pct}%`;
      this.manager.update({ touchButtonScale: pct / 100 });
    });

    const touchOpacityInput = this.cardEl.querySelector<HTMLInputElement>('#set-touch-opacity');
    const touchOpacityVal = this.cardEl.querySelector('#set-touch-opacity-val');
    touchOpacityInput?.addEventListener('input', () => {
      const pct = Number(touchOpacityInput.value);
      if (touchOpacityVal) touchOpacityVal.textContent = `${pct}%`;
      this.manager.update({ touchHudOpacity: pct / 100 });
    });

    this.cardEl.querySelector('#set-haptics')?.addEventListener('click', () => {
      this.manager.update({ hapticFeedback: !this.manager.get().hapticFeedback });
      this.render();
    });

    // Tab 2: Audio Mixer
    const bindVol = (
      id: string,
      valId: string,
      key: 'masterVolume' | 'sfxVolume' | 'musicVolume' | 'ambienceVolume',
    ) => {
      const input = this.cardEl.querySelector<HTMLInputElement>(id);
      const badge = this.cardEl.querySelector(valId);
      input?.addEventListener('input', () => {
        const pct = Number(input.value);
        if (badge) badge.textContent = `${pct}%`;
        this.manager.update({ [key]: pct / 100 });
      });
    };
    bindVol('#set-vol-master', '#set-vol-master-val', 'masterVolume');
    bindVol('#set-vol-sfx', '#set-vol-sfx-val', 'sfxVolume');
    bindVol('#set-vol-music', '#set-vol-music-val', 'musicVolume');
    bindVol('#set-vol-amb', '#set-vol-amb-val', 'ambienceVolume');

    this.cardEl.querySelector('#set-visual-heart')?.addEventListener('click', () => {
      this.manager.update({ visualHeartbeat: !this.manager.get().visualHeartbeat });
      this.render();
    });
    this.cardEl.querySelector('#set-mute-btn')?.addEventListener('click', () => {
      this.manager.update({ muted: !this.manager.get().muted });
      this.render();
    });
    this.cardEl.querySelector('#set-test-sfx')?.addEventListener('click', () => this.callbacks.onTestSfx());
    this.cardEl.querySelector('#set-test-music')?.addEventListener('click', () => this.callbacks.onTestMusic());

    // Tab 3: Graphics & Shadows
    this.cardEl.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.manager.applyGraphicsPreset(btn.dataset.preset as GraphicsPreset);
        this.render();
      });
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>('[data-rscale]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.rscale);
        const scale: RenderScaleOption = val === 0.6 ? 0.6 : val === 0.75 ? 0.75 : val === 0.85 ? 0.85 : 1.0;
        this.manager.update({ renderScale: scale });
        this.render();
      });
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>('[data-shadow]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.manager.update({ shadowQuality: btn.dataset.shadow as ShadowQuality });
        this.render();
      });
    });

    this.cardEl.querySelector('#set-postfx')?.addEventListener('click', () => {
      this.manager.update({ postProcessing: !this.manager.get().postProcessing });
      this.render();
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>('[data-particles]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.manager.update({ particleDensity: btn.dataset.particles as ParticleDensity });
        this.render();
      });
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>('[data-maxfps]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.dataset.maxfps);
        const clamped: MaxFpsLimit = val === 30 ? 30 : val === 60 ? 60 : 120;
        this.manager.update({ maxFps: clamped });
        this.render();
      });
    });

    // Tab 4: Keybindings
    this.cardEl.querySelectorAll<HTMLButtonElement>('.set-kb-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.action as KeyAction;
        this.listeningAction = this.listeningAction === act ? null : act;
        this.render();
      });
    });

    this.cardEl.querySelector('#set-reset-kb')?.addEventListener('click', () => {
      this.listeningAction = null;
      this.manager.resetKeybindings();
      this.callbacks.onToast('⌨️ รีเซ็ตปุ่มคีย์บอร์ดกลับเป็นค่าเริ่มต้นแล้ว', 2.0);
      this.render();
    });
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleRebindKeyDown, true);
    this.backdropEl.remove();
  }
}
