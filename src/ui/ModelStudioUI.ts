import type { GameRole, KillerId } from '../core/GameConfig';
import { ALL_DBD_ANIM_STATES, type DBDAnimState } from '../engine/CharacterAnimationController';
import type { CharacterVisualInfo } from '../game/PlayerController';
import { KILLERS_LIST } from '../killers/KillersData';

export interface ModelStudioCallbacks {
  onClose: () => void;
  onSwitchRole: (role: GameRole) => void;
  onSelectKillerPreset?: (killerId: KillerId) => void;
  onRescanPublicModels: () => Promise<void>;
  onUploadCharacterFile: (role: GameRole, file: File) => Promise<void>;
  onUploadAnimFiles: (role: GameRole, files: FileList) => Promise<void>;
  onResetToFallback: (role: GameRole) => void;
  onFlipFacing: (role: GameRole) => void;
  onSelectAnimPreview: (state: DBDAnimState | null) => void;
  onTogglePostProcessing: () => boolean;
}

export class ModelStudioUI {
  private container: HTMLElement;
  private callbacks: ModelStudioCallbacks;
  private statusTextEl!: HTMLElement;
  private modelMetaEl!: HTMLElement;
  private clipsListEl!: HTMLElement;
  private animGridEl!: HTMLElement;
  private roleSurvBtn!: HTMLButtonElement;
  private roleKillBtn!: HTMLButtonElement;
  private killerPresetRow!: HTMLElement;
  private ppBtn!: HTMLButtonElement;
  private modelFileInput!: HTMLInputElement;
  private animFileInput!: HTMLInputElement;
  private currentRole: GameRole = 'survivor';
  private currentKillerId: KillerId = 'trapper';
  private activePreview: DBDAnimState | null = 'idle';
  private visible = false;

  constructor(parent: HTMLElement, callbacks: ModelStudioCallbacks) {
    this.callbacks = callbacks;
    this.container = document.createElement('div');
    this.container.id = 'dbd-model-studio';
    this.container.className = 'dbd-studio hidden';
    parent.appendChild(this.container);
    this.renderShell();
    this.bindDragAndDrop();
  }

  private renderShell(): void {
    this.container.innerHTML = `
      <div class="studio-sidebar">
        <div class="studio-header">
          <div>
            <div class="studio-kicker">3D CHARACTER STUDIO // .GLB &amp; MIXAMO</div>
            <h2 class="studio-title">คลังโมเดล &amp; อนิเมชัน 3D</h2>
          </div>
          <button id="studio-close-btn" class="studio-icon-btn" title="ปิด [Esc / M]">✕</button>
        </div>

        <div class="studio-tip">
          ลากเมาส์บนฉาก 3D ด้านซ้ายเพื่อหมุนดูตัวละครรอบตัว 360° หรือ <strong>ลากวางไฟล์ .glb / .fbx</strong> ลงหน้าต่างนี้เพื่อทดสอบทันที!
        </div>

        <div class="studio-section">
          <div class="studio-label">1. เลือกฝั่งตัวละครที่กำลังพรีวิว</div>
          <div class="studio-role-tabs">
            <button id="studio-tab-survivor" class="studio-tab active">Survivor (1.72m)</button>
            <button id="studio-tab-killer" class="studio-tab">Killers (5 ตัว)</button>
          </div>
          <div id="studio-killer-presets" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;">
            ${KILLERS_LIST.map(
              (k) =>
                `<button class="studio-tab studio-killer-btn" data-killer="${k.id}" style="flex:1 1 30%;font-size:11px;padding:6px 6px;">${k.nameEn.replace(/^The\s+/, '')}</button>`,
            ).join('')}
          </div>
        </div>

        <div class="studio-section">
          <div class="studio-label">2. สถานะโมเดล & โหลดไฟล์คนจริง (.GLB / .GLTF / .FBX)</div>
          <div id="studio-model-meta" class="studio-meta-box">กำลังตรวจสอบ...</div>
          <div class="studio-btn-row">
            <button id="studio-rescan-btn" class="studio-btn primary">สแกนโฟลเดอร์ public/models/</button>
            <button id="studio-upload-model-btn" class="studio-btn">เลือกไฟล์โมเดล (.glb/.fbx)</button>
            <button id="studio-upload-anim-btn" class="studio-btn">เพิ่มไฟล์ท่า Mixamo แยก</button>
            <button id="studio-flip-btn" class="studio-btn">หมุนหน้า 180°</button>
            <button id="studio-reset-btn" class="studio-btn danger">ใช้ Fallback</button>
            <button id="studio-pp-btn" class="studio-btn">Post-FX: เปิด</button>
          </div>
          <input id="studio-file-model" type="file" accept=".glb,.gltf,.fbx" class="hidden" />
          <input id="studio-file-anims" type="file" accept=".glb,.gltf,.fbx" multiple class="hidden" />
          <div id="studio-status-msg" class="studio-status"></div>
        </div>

        <div class="studio-section">
          <div class="studio-label">3. คลิปอนิเมชันที่ตรวจพบในโมเดล</div>
          <div id="studio-clips-list" class="studio-clips-box">ยังไม่ได้โหลดไฟล์ .glb (ใช้ท่า Procedural 18 ข้อต่อ Biomechanical)</div>
        </div>

        <div class="studio-section">
          <div class="studio-label">4. ทดสอบท่าทางตัวละครทั้ง ${ALL_DBD_ANIM_STATES.length} ท่า (คลิกเพื่อดูสด)</div>
          <div id="studio-anim-grid" class="studio-anim-grid"></div>
        </div>

        <div class="studio-footer-path">
          วางไฟล์ถาวรที่: <code>public/models/survivor.glb</code> และ <code>public/models/killer.glb</code> (อ่านคู่มือใน <code>public/models/README.md</code>)
        </div>
      </div>
    `;

    this.statusTextEl = this.container.querySelector('#studio-status-msg')!;
    this.modelMetaEl = this.container.querySelector('#studio-model-meta')!;
    this.clipsListEl = this.container.querySelector('#studio-clips-list')!;
    this.animGridEl = this.container.querySelector('#studio-anim-grid')!;
    this.roleSurvBtn = this.container.querySelector('#studio-tab-survivor')!;
    this.roleKillBtn = this.container.querySelector('#studio-tab-killer')!;
    this.killerPresetRow = this.container.querySelector('#studio-killer-presets')!;
    this.ppBtn = this.container.querySelector('#studio-pp-btn')!;
    this.modelFileInput = this.container.querySelector('#studio-file-model')!;
    this.animFileInput = this.container.querySelector('#studio-file-anims')!;

    // Build 16 DBD animation buttons
    this.animGridEl.innerHTML = ALL_DBD_ANIM_STATES.map(
      (item) => `
        <button class="studio-anim-btn" data-anim="${item.state}">
          <span class="anim-th">${item.labelTh}</span>
          <span class="anim-en">${item.labelEn}</span>
        </button>
      `,
    ).join('');

    this.animGridEl.querySelectorAll<HTMLButtonElement>('.studio-anim-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const st = btn.dataset.anim as DBDAnimState;
        this.activePreview = st;
        this.callbacks.onSelectAnimPreview(st);
        this.highlightActiveAnim();
      });
    });

    this.container.querySelector('#studio-close-btn')?.addEventListener('click', () => {
      this.callbacks.onClose();
    });

    this.roleSurvBtn.addEventListener('click', () => this.callbacks.onSwitchRole('survivor'));
    this.roleKillBtn.addEventListener('click', () => this.callbacks.onSwitchRole('killer'));
    this.killerPresetRow.querySelectorAll<HTMLButtonElement>('.studio-killer-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kid = btn.dataset.killer as KillerId;
        this.callbacks.onSelectKillerPreset?.(kid);
      });
    });

    this.container.querySelector('#studio-rescan-btn')?.addEventListener('click', async () => {
      this.setStatus('กำลังสแกนโฟลเดอร์ public/models/ ...');
      await this.callbacks.onRescanPublicModels();
    });

    this.container.querySelector('#studio-upload-model-btn')?.addEventListener('click', () => {
      this.modelFileInput.value = '';
      this.modelFileInput.click();
    });

    this.container.querySelector('#studio-upload-anim-btn')?.addEventListener('click', () => {
      this.animFileInput.value = '';
      this.animFileInput.click();
    });

    this.modelFileInput.addEventListener('change', async () => {
      const file = this.modelFileInput.files?.[0];
      if (!file) return;
      this.setStatus(`กำลังโหลดโมเดล ${file.name} ...`);
      await this.callbacks.onUploadCharacterFile(this.currentRole, file);
    });

    this.animFileInput.addEventListener('change', async () => {
      const files = this.animFileInput.files;
      if (!files || files.length === 0) return;
      this.setStatus(`กำลังนำเข้าไฟล์ท่าอนิเมชัน ${files.length} ไฟล์ ...`);
      await this.callbacks.onUploadAnimFiles(this.currentRole, files);
    });

    this.container.querySelector('#studio-flip-btn')?.addEventListener('click', () => {
      this.callbacks.onFlipFacing(this.currentRole);
    });

    this.container.querySelector('#studio-reset-btn')?.addEventListener('click', () => {
      this.callbacks.onResetToFallback(this.currentRole);
      this.setStatus('สลับกลับไปใช้ตัวละคร Fallback Articulated แล้ว');
    });

    this.ppBtn.addEventListener('click', () => {
      const enabled = this.callbacks.onTogglePostProcessing();
      this.ppBtn.textContent = `Post-FX: ${enabled ? 'เปิด' : 'ปิด'}`;
    });
  }

  private onWindowDragOver = (e: DragEvent): void => {
    if (!this.visible) return;
    e.preventDefault();
  };

  private onWindowDrop = async (e: DragEvent): Promise<void> => {
    if (!this.visible) return;
    e.preventDefault();
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    const first = files[0];
    if (!/\.(glb|gltf|fbx)$/i.test(first.name)) {
      this.setStatus('รองรับเฉพาะไฟล์ .glb, .gltf หรือ .fbx เท่านั้นครับ');
      return;
    }
    this.setStatus(`กำลังนำเข้าไฟล์ที่ลากวาง: ${first.name} ...`);
    await this.callbacks.onUploadCharacterFile(this.currentRole, first);
  };

  private bindDragAndDrop(): void {
    window.addEventListener('dragover', this.onWindowDragOver);
    window.addEventListener('drop', this.onWindowDrop);
  }

  dispose(): void {
    window.removeEventListener('dragover', this.onWindowDragOver);
    window.removeEventListener('drop', this.onWindowDrop);
    this.container.remove();
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.container.classList.toggle('hidden', !visible);
  }

  setStatus(msg: string): void {
    this.statusTextEl.textContent = msg;
  }

  updateInfo(info: CharacterVisualInfo, activeAnim: DBDAnimState | null, postEnabled: boolean): void {
    this.currentRole = info.role;
    this.currentKillerId = info.killerId;
    this.activePreview = activeAnim ?? 'idle';

    this.roleSurvBtn.classList.toggle('active', info.role === 'survivor');
    this.roleKillBtn.classList.toggle('active', info.role === 'killer');
    this.killerPresetRow.querySelectorAll<HTMLButtonElement>('.studio-killer-btn').forEach((btn) => {
      btn.classList.toggle('active', info.role === 'killer' && btn.dataset.killer === this.currentKillerId);
    });
    this.ppBtn.textContent = `Post-FX: ${postEnabled ? 'เปิด' : 'ปิด'}`;

    if (info.isCustomModel && info.report) {
      this.modelMetaEl.innerHTML = `
        <div class="meta-badge custom">✓ โหลดโมเดลจริงสำเร็จ</div>
        <div><strong>แหล่งไฟล์:</strong> ${info.sourceLabel}</div>
        <div><strong>โครงกระดูก:</strong> ${info.report.boneCount} Bones • ${info.report.meshCount} Meshes • มุมหน้า ${info.facingOffsetDeg}°</div>
      `;

      const mappedHtml =
        info.report.mappedStates.length > 0
          ? info.report.mappedStates.map((s) => `<span class="clip-pill mapped">${s}</span>`).join('')
          : '<span class="clip-pill">ยังไม่พบคลิปท่าในไฟล์นี้ (กดเพิ่มไฟล์ท่า Mixamo แยกได้)</span>';

      this.clipsListEl.innerHTML = `
        <div class="clips-sub">จับคู่ท่าทางแล้ว (${info.report.mappedStates.length}/${ALL_DBD_ANIM_STATES.length}):</div>
        <div class="clips-wrap">${mappedHtml}</div>
      `;
    } else {
      this.modelMetaEl.innerHTML = `
        <div class="meta-badge fallback">FALLBACK ARTICULATED RIG</div>
        <div><strong>ตัวละครปัจจุบัน:</strong> ${info.sourceLabel}</div>
        <div class="meta-hint">วางไฟล์ <code>${info.role === 'survivor' ? 'survivor.glb' : 'killer.glb'}</code> ใน <code>public/models/</code> แล้วกดสแกน หรือลากวางไฟล์ได้เลย</div>
      `;
      this.clipsListEl.innerHTML =
        `โหมด Fallback รองรับพรีวิวครบทั้ง ${ALL_DBD_ANIM_STATES.length} ท่าด้วยระบบอนิเมชัน 18 ข้อต่อ Biomechanical • เมื่อโหลดไฟล์ <code>.glb/.fbx</code> ระบบจะสลับใช้ Skeletal Mixamo Animation อัตโนมัติ`;
    }

    this.highlightActiveAnim();
  }

  private highlightActiveAnim(): void {
    this.animGridEl.querySelectorAll<HTMLButtonElement>('.studio-anim-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.anim === this.activePreview);
    });
  }
}
