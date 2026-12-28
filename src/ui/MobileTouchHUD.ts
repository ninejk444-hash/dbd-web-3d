import type { GameRole } from '../core/GameConfig';
import type { InputManager } from '../core/InputManager';
import { triggerHaptic } from '../core/MobilePlatform';
import type { TrialHudSnapshot } from '../game/TrialManager';
import { ITEM_BY_ID, type SurvivorItemId } from '../items/ItemsData';

const M_ICONS = {
  aura: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.8"/></svg>`,
  swap: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4"/></svg>`,
  pause: `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.2"/><rect x="14" y="5" width="4" height="14" rx="1.2"/></svg>`,
  crouch: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="14" cy="6" r="2.2"/><path d="M12 10l-3 3.5 3.5 2.5-1.5 4M12 10l3.5 1.8L18 15M8.5 16.5L5.5 20"/></svg>`,
  lookBack: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>`,
  slash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 4L9 14"/><path d="M14 4h5v5"/><path d="M5 19l4-4"/><path d="M7 13l4 4"/><path d="M4 11c2.5-3.5 6.5-6 11-7" opacity="0.55"/></svg>`,
  vault: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18h16"/><path d="M12 14V5"/><path d="M7 9l5-4 5 4"/></svg>`,
  locker: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="1.5"/><line x1="12" y1="3" x2="12" y2="21"/><line x1="7" y1="7" x2="9.5" y2="7"/><line x1="14.5" y1="7" x2="17" y2="7"/><circle cx="10" cy="13" r="0.8" fill="currentColor"/><circle cx="14" cy="13" r="0.8" fill="currentColor"/></svg>`,
  gear: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v3m0 14v3M4.9 4.9l2.1 2.1m10 10l2.1 2.1M2 12h3m14 0h3M4.9 19.1l2.1-2.1m10-10l2.1-2.1"/></svg>`,
  heal: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  hook: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11a4 4 0 1 1-4-4"/><path d="M8 10l1.5 1.8"/></svg>`,
  gate: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M9 4v16M15 4v16M4 12h16"/></svg>`,
  hand: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11V6a1.5 1.5 0 0 0-3 0v4M15 10V5a1.5 1.5 0 0 0-3 0v5M12 10V6a1.5 1.5 0 0 0-3 0v7l-1.8-1.8a1.5 1.5 0 0 0-2.1 2.1l4.4 5.2A4 4 0 0 0 12.6 20H15a4 4 0 0 0 4-4v-5a1.5 1.5 0 0 0-1-1.4z"/></svg>`,
  bolt: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></svg>`,
};

export interface MobileHudTrialContext {
  role: GameRole;
  isSandbox: boolean;
  isOnline: boolean;
  promptTitle: string | null;
  activeAction: { label: string; progress: number } | null;
  skillCheckActive: boolean;
  equippedItem: SurvivorItemId;
  itemCharges: number;
  itemMaxCharges: number;
  killerPowerCount: string;
  killerPowerPct: number;
  killerPowerName: string;
  killerPowerCooldown: boolean;
  abilityReady: boolean;
  canSwitchRoleOrSpectate: boolean;
  isDyingOrHooked: boolean;
  health: string;
}

/**
 * AAA Studio Dual-Stick Mobile Touch HUD (Dead by Daylight Mobile / Identity V ergonomics).
 * Features:
 * - Floating virtual left analog thumbstick with outer-ring Auto-Sprint + upward Auto-Run lock
 * - Multi-touch 360° smooth right-half camera orbit pad
 * - Ergonomic right-thumb radial action cluster with Hold + Drag-to-Aim on Attack & Power/Item
 * - Smart Tap-to-Lock on continuous Survivor channels (Repair/Heal/Gate/Recover) that auto-cancels on move
 * - Giant tactile Skill Check tap target + 180° quick look-behind button + haptic feedback
 */
export class MobileTouchHUD {
  private root: HTMLElement;
  private input: InputManager;

  private stickZoneEl!: HTMLElement;
  private stickBaseEl!: HTMLElement;
  private stickKnobEl!: HTMLElement;
  private stickLockBadgeEl!: HTMLElement;
  private lookZoneEl!: HTMLElement;

  private crouchBtn!: HTMLButtonElement;
  private lookBackBtn!: HTMLButtonElement;
  private interactBtn!: HTMLButtonElement;
  private interactLabelEl!: HTMLElement;
  private interactIconEl!: HTMLElement;
  private interactRingEl!: SVGCircleElement;
  private attackBtn!: HTMLButtonElement;
  private powerBtn!: HTMLButtonElement;
  private powerLabelEl!: HTMLElement;
  private powerBadgeEl!: HTMLElement;
  private powerRingEl!: SVGCircleElement;
  private secondaryBtn!: HTMLButtonElement;
  private secondaryIconEl!: HTMLElement;
  private secondaryLabelEl!: HTMLElement;
  private lastInteractIconKey = '';
  private lastSecondaryIconKey = '';
  private stickSprintingNow = false;
  private abilityBtn!: HTMLButtonElement;
  private skillCheckBtn!: HTMLButtonElement;
  private pauseBtn!: HTMLButtonElement;
  private switchBtn!: HTMLButtonElement;
  private auraBtn!: HTMLButtonElement;

  private enabled = false;
  private playing = false;
  private currentRole: GameRole = 'survivor';

  // Left stick multi-touch tracking
  private stickPointerId: number | null = null;
  private stickOriginX = 0;
  private stickOriginY = 0;
  private autoRunLocked = false;
  private readonly stickMaxRadius = 52;

  // Right camera orbit multi-touch tracking
  private lookPointerId: number | null = null;
  private lastLookX = 0;
  private lastLookY = 0;

  // Drag-to-aim tracking on Attack & Power buttons
  private attackPointerId: number | null = null;
  private attackLastX = 0;
  private attackLastY = 0;
  private powerPointerId: number | null = null;
  private powerLastX = 0;
  private powerLastY = 0;

  // Smart tap-to-toggle channel lock on Interact (for Repair/Heal/Gate/Recover)
  private interactHeld = false;
  private interactLocked = false;
  private canLockCurrentInteract = false;
  private lookBackActive = false;
  private onParentSkillCheckTap = (e: PointerEvent): void => {
    if (!this.enabled || !this.playing) return;
    const target = e.target as HTMLElement | null;
    if (!target?.closest('#hud-skillcheck')) return;
    e.preventDefault();
    e.stopPropagation();
    this.input.triggerVirtualSpaceTap();
    triggerHaptic('medium');
  };

  constructor(parent: HTMLElement, input: InputManager) {
    this.input = input;
    this.root = document.createElement('div');
    this.root.id = 'mobile-touch-hud';
    this.root.className = 'mobile-touch-hud hidden';
    parent.appendChild(this.root);

    this.renderShell();
    this.bindControls();
  }

  private renderShell(): void {
    const ringCircumference = 2 * Math.PI * 30;
    this.root.innerHTML = `
      <div id="m-stick-zone" class="m-stick-zone" aria-label="Movement Joystick">
        <div id="m-stick-base" class="m-stick-base">
          <div class="m-stick-arrows" aria-hidden="true"><span>▲</span><span>►</span><span>▼</span><span>◄</span></div>
          <div class="m-stick-sprint-arc"></div>
          <div id="m-stick-lock-badge" class="m-stick-lock-badge">⚡ ล็อกวิ่ง</div>
          <div id="m-stick-knob" class="m-stick-knob"></div>
        </div>
      </div>

      <div id="m-look-zone" class="m-look-zone" aria-label="Camera Look Pad"></div>

      <div class="m-top-utility">
        <button id="m-btn-aura" class="m-util-btn hidden" title="Aura">${M_ICONS.aura}</button>
        <button id="m-btn-switch" class="m-util-btn hidden" title="สลับฝั่ง/กล้อง">${M_ICONS.swap}</button>
        <button id="m-btn-pause" class="m-util-btn" title="พักเกม">${M_ICONS.pause}</button>
      </div>

      <div class="m-left-cluster">
        <button id="m-btn-crouch" class="m-side-pill" type="button">
          <span class="m-btn-ic">${M_ICONS.crouch}</span>
          <span class="m-btn-tx">ย่อตัว</span>
        </button>
        <button id="m-btn-lookback" class="m-side-pill" type="button">
          <span class="m-btn-ic">${M_ICONS.lookBack}</span>
          <span class="m-btn-tx">มองหลัง</span>
        </button>
      </div>

      <div class="m-right-cluster">
        <button id="m-btn-ability" class="m-diamond-btn hidden" type="button">
          <span class="m-diamond-inner">${M_ICONS.bolt}</span>
        </button>

        <button id="m-btn-secondary" class="m-action-btn secondary" type="button">
          <span id="m-sec-icon" class="m-btn-ic">${M_ICONS.vault}</span>
          <span id="m-sec-label" class="m-btn-tx">ข้าม/ไม้</span>
        </button>

        <button id="m-btn-power" class="m-action-btn power" type="button">
          <svg class="m-ring-svg" viewBox="0 0 68 68">
            <circle class="m-ring-track" cx="34" cy="34" r="30" />
            <circle id="m-power-ring" class="m-ring-fill" cx="34" cy="34" r="30"
              stroke-dasharray="${ringCircumference.toFixed(1)}"
              stroke-dashoffset="${ringCircumference.toFixed(1)}" />
          </svg>
          <span id="m-power-badge" class="m-power-badge"></span>
          <span id="m-power-label" class="m-btn-tx">พลัง</span>
        </button>

        <button id="m-btn-interact" class="m-action-btn interact" type="button">
          <svg class="m-ring-svg" viewBox="0 0 68 68">
            <circle class="m-ring-track" cx="34" cy="34" r="30" />
            <circle id="m-interact-ring" class="m-ring-fill amber" cx="34" cy="34" r="30"
              stroke-dasharray="${ringCircumference.toFixed(1)}"
              stroke-dashoffset="${ringCircumference.toFixed(1)}" />
          </svg>
          <span id="m-interact-icon" class="m-btn-ic">${M_ICONS.hand}</span>
          <span id="m-interact-label" class="m-btn-tx">โต้ตอบ</span>
        </button>

        <button id="m-btn-attack" class="m-action-btn attack hidden" type="button">
          <span class="m-btn-ic">${M_ICONS.slash}</span>
          <span class="m-btn-tx">ฟัน / พุ่ง</span>
        </button>
      </div>

      <button id="m-btn-skillcheck" class="m-skillcheck-tap hidden" type="button">
        <span class="m-sc-ring"></span>
        <span class="m-sc-title">แตะ!</span>
        <span class="m-sc-sub">SKILL CHECK</span>
      </button>

      <div id="m-rotate-guard" class="m-rotate-guard" aria-hidden="true">
        <div class="m-rotate-card">
          <div class="m-rotate-icon">📱↻</div>
          <div class="m-rotate-title">กรุณาหมุนมือถือเป็นแนวนอน</div>
          <div class="m-rotate-sub">ASHES BEFORE DAWN ออกแบบมาสำหรับจอกว้างแนวนอน (Landscape)</div>
        </div>
      </div>
    `;

    this.stickZoneEl = this.root.querySelector('#m-stick-zone')!;
    this.stickBaseEl = this.root.querySelector('#m-stick-base')!;
    this.stickKnobEl = this.root.querySelector('#m-stick-knob')!;
    this.stickLockBadgeEl = this.root.querySelector('#m-stick-lock-badge')!;
    this.lookZoneEl = this.root.querySelector('#m-look-zone')!;

    this.crouchBtn = this.root.querySelector('#m-btn-crouch')!;
    this.lookBackBtn = this.root.querySelector('#m-btn-lookback')!;
    this.interactBtn = this.root.querySelector('#m-btn-interact')!;
    this.interactLabelEl = this.root.querySelector('#m-interact-label')!;
    this.interactIconEl = this.root.querySelector('#m-interact-icon')!;
    this.interactRingEl = this.root.querySelector('#m-interact-ring')!;
    this.attackBtn = this.root.querySelector('#m-btn-attack')!;
    this.powerBtn = this.root.querySelector('#m-btn-power')!;
    this.powerLabelEl = this.root.querySelector('#m-power-label')!;
    this.powerBadgeEl = this.root.querySelector('#m-power-badge')!;
    this.powerRingEl = this.root.querySelector('#m-power-ring')!;
    this.secondaryBtn = this.root.querySelector('#m-btn-secondary')!;
    this.secondaryIconEl = this.root.querySelector('#m-sec-icon')!;
    this.secondaryLabelEl = this.root.querySelector('#m-sec-label')!;
    this.abilityBtn = this.root.querySelector('#m-btn-ability')!;
    this.skillCheckBtn = this.root.querySelector('#m-btn-skillcheck')!;
    this.pauseBtn = this.root.querySelector('#m-btn-pause')!;
    this.switchBtn = this.root.querySelector('#m-btn-switch')!;
    this.auraBtn = this.root.querySelector('#m-btn-aura')!;
  }

  private bindControls(): void {
    // 1. Floating Left Analog Stick (Walk / Auto-Sprint / Auto-Run Lock)
    this.stickZoneEl.addEventListener('pointerdown', (e) => {
      if (this.stickPointerId !== null) return;
      e.preventDefault();
      this.stickPointerId = e.pointerId;
      this.stickZoneEl.setPointerCapture?.(e.pointerId);
      if (this.autoRunLocked) {
        this.autoRunLocked = false;
        this.stickLockBadgeEl.classList.remove('locked');
        this.stickKnobEl.style.transform = 'translate(0px, 0px)';
        this.input.setVirtualStick(0, 0, false);
      }
      this.cancelInteractLockOnMove();

      const zoneRect = this.stickZoneEl.getBoundingClientRect();
      const localX = Math.max(66, Math.min(zoneRect.width - 66, e.clientX - zoneRect.left));
      const localY = Math.max(66, Math.min(zoneRect.height - 66, e.clientY - zoneRect.top));
      this.stickOriginX = e.clientX;
      this.stickOriginY = e.clientY;
      this.stickBaseEl.style.left = `${localX}px`;
      this.stickBaseEl.style.top = `${localY}px`;
      this.stickBaseEl.style.bottom = 'auto';
      this.stickBaseEl.classList.add('active');
      this.updateStickVector(0, 0);
    });

    this.stickZoneEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stickPointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.stickOriginX;
      const dy = e.clientY - this.stickOriginY;
      this.updateStickVector(dx, dy);
    });

    const endStick = (e: PointerEvent) => {
      if (e.pointerId !== this.stickPointerId) return;
      const dy = e.clientY - this.stickOriginY;
      const dx = e.clientX - this.stickOriginX;
      this.stickPointerId = null;
      this.stickBaseEl.classList.remove('active', 'sprinting');

      // Swipe far up & release into auto-run lock zone -> lock hands-free sprint!
      if (dy < -78 && Math.abs(dx) < 42) {
        this.autoRunLocked = true;
        this.stickSprintingNow = true;
        this.stickLockBadgeEl.classList.add('locked');
        this.stickKnobEl.style.transform = `translate(0px, -${this.stickMaxRadius}px)`;
        this.input.setVirtualStick(1, 0, true);
        triggerHaptic('light');
        return;
      }

      this.stickSprintingNow = false;
      this.stickKnobEl.style.transform = 'translate(0px, 0px)';
      this.input.setVirtualStick(0, 0, false);
    };
    this.stickZoneEl.addEventListener('pointerup', endStick);
    this.stickZoneEl.addEventListener('pointercancel', endStick);

    // 2. Smooth Right-Half 360° Touch Camera Orbit Pad
    this.lookZoneEl.addEventListener('pointerdown', (e) => {
      if (this.lookPointerId !== null) return;
      e.preventDefault();
      this.lookPointerId = e.pointerId;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;
      this.lookZoneEl.setPointerCapture?.(e.pointerId);
    });

    this.lookZoneEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.lastLookX;
      const dy = e.clientY - this.lastLookY;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;
      this.input.addTouchLookDelta(dx, dy);
    });

    const endLook = (e: PointerEvent) => {
      if (e.pointerId !== this.lookPointerId) return;
      this.lookPointerId = null;
    };
    this.lookZoneEl.addEventListener('pointerup', endLook);
    this.lookZoneEl.addEventListener('pointercancel', endLook);

    // 3. Crouch Toggle (Survivor)
    this.crouchBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.autoRunLocked) {
        this.autoRunLocked = false;
        this.stickLockBadgeEl.classList.remove('locked');
        this.stickKnobEl.style.transform = 'translate(0px, 0px)';
        this.input.setVirtualStick(0, 0, false);
      }
      const next = !this.input.isVirtualCrouch();
      this.input.setVirtualCrouch(next);
      this.crouchBtn.classList.toggle('active', next);
      triggerHaptic('tap');
    });

    // 4. Quick 180° Look-Behind (Hold to glance behind during Survivor chases!)
    this.lookBackBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.lookBackActive) {
        this.lookBackActive = true;
        this.lookBackBtn.classList.add('active');
        this.input.addInstantLookYawOffset(Math.PI);
        triggerHaptic('tap');
      }
    });
    const endLookBack = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.lookBackActive) {
        this.lookBackActive = false;
        this.lookBackBtn.classList.remove('active');
        this.input.addInstantLookYawOffset(-Math.PI);
      }
    };
    this.lookBackBtn.addEventListener('pointerup', endLookBack);
    this.lookBackBtn.addEventListener('pointercancel', endLookBack);
    this.lookBackBtn.addEventListener('pointerleave', endLookBack);

    // 5. Context-Aware Interact Button (Tap-to-Toggle on Repair/Heal/Gate/Recover + instant tap actions!)
    let interactDownStamp = 0;
    this.interactBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      interactDownStamp = performance.now();
      this.interactHeld = true;
      this.interactBtn.classList.add('pressed');
      if (this.interactLocked) {
        // Second tap cancels locked channel cleanly
        this.interactLocked = false;
        this.input.setVirtualInteract(false);
        this.interactBtn.classList.remove('locked');
        triggerHaptic('tap');
        return;
      }
      this.input.setVirtualInteract(true);
      this.input.triggerVirtualInteractTap();
      triggerHaptic('light');
    });
    const endInteract = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.interactHeld) return;
      this.interactHeld = false;
      this.interactBtn.classList.remove('pressed');
      const heldMs = performance.now() - interactDownStamp;
      // Quick tap on a continuous Survivor progress bar (Repair/Heal/Gate/Recover) locks hold smoothly!
      if (heldMs < 260 && this.canLockCurrentInteract && this.currentRole === 'survivor') {
        this.interactLocked = true;
        this.interactBtn.classList.add('locked');
        this.input.setVirtualInteract(true);
      } else if (!this.interactLocked) {
        this.input.setVirtualInteract(false);
      }
    };
    this.interactBtn.addEventListener('pointerup', endInteract);
    this.interactBtn.addEventListener('pointercancel', endInteract);

    // 6. Killer Attack / Lunge Button (Hold + Drag-to-Aim!)
    this.attackBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.attackPointerId = e.pointerId;
      this.attackLastX = e.clientX;
      this.attackLastY = e.clientY;
      this.attackBtn.setPointerCapture?.(e.pointerId);
      this.attackBtn.classList.add('pressed');
      this.input.setVirtualAttack(true);
      triggerHaptic('medium');
    });
    this.attackBtn.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.attackPointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.attackLastX;
      const dy = e.clientY - this.attackLastY;
      this.attackLastX = e.clientX;
      this.attackLastY = e.clientY;
      this.input.addTouchLookDelta(dx * 0.9, dy * 0.85);
    });
    const endAttack = (e: PointerEvent) => {
      if (e.pointerId !== this.attackPointerId) return;
      this.attackPointerId = null;
      this.attackBtn.classList.remove('pressed');
      this.input.setVirtualAttack(false);
    };
    this.attackBtn.addEventListener('pointerup', endAttack);
    this.attackBtn.addEventListener('pointercancel', endAttack);

    // 7. Killer Power / Survivor Item Button (Hold + Drag-to-Aim for Blink/Hatchet/Chainsaw/Flashlight!)
    this.powerBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.powerPointerId = e.pointerId;
      this.powerLastX = e.clientX;
      this.powerLastY = e.clientY;
      this.powerBtn.setPointerCapture?.(e.pointerId);
      this.powerBtn.classList.add('pressed');
      this.input.setVirtualUseItem(true);
      triggerHaptic('light');
    });
    this.powerBtn.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.powerPointerId) return;
      e.preventDefault();
      const dx = e.clientX - this.powerLastX;
      const dy = e.clientY - this.powerLastY;
      this.powerLastX = e.clientX;
      this.powerLastY = e.clientY;
      this.input.addTouchLookDelta(dx * 0.9, dy * 0.85);
    });
    const endPower = (e: PointerEvent) => {
      if (e.pointerId !== this.powerPointerId) return;
      this.powerPointerId = null;
      this.powerBtn.classList.remove('pressed');
      this.input.setVirtualUseItem(false);
    };
    this.powerBtn.addEventListener('pointerup', endPower);
    this.powerBtn.addEventListener('pointercancel', endPower);

    // 8. Secondary Action (Vault / Drop Pallet / Locker / Wiggle / Struggle)
    this.secondaryBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.secondaryBtn.classList.add('pressed');
      this.input.setVirtualSecondary(true);
      this.input.triggerVirtualSpaceTap();
      triggerHaptic('light');
    });
    const endSecondary = (e: PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      this.secondaryBtn.classList.remove('pressed');
      this.input.setVirtualSecondary(false);
    };
    this.secondaryBtn.addEventListener('pointerup', endSecondary);
    this.secondaryBtn.addEventListener('pointercancel', endSecondary);

    // 9. Active Perk (Dead Hard / Last Stand)
    this.abilityBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.input.triggerVirtualAbilityTap();
      triggerHaptic('medium');
    });

    // 10. Giant Skill Check Tap Target (plus direct tap anywhere on the Skill Check wheel!)
    this.skillCheckBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.input.triggerVirtualSpaceTap();
      triggerHaptic('medium');
    });
    this.root.parentElement?.addEventListener('pointerdown', this.onParentSkillCheckTap);

    // 11. Top Utility Bar (Pause / Role Switch / Aura)
    this.pauseBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.resetTransientTouches();
      this.input.triggerVirtualPause();
      triggerHaptic('tap');
    });
    this.switchBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.input.triggerVirtualRoleSwitch();
      triggerHaptic('tap');
    });
    this.auraBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.input.triggerVirtualAuraToggle();
      triggerHaptic('tap');
    });
  }

  private updateStickVector(rawDx: number, rawDy: number): void {
    const dist = Math.hypot(rawDx, rawDy);
    const clampedDist = Math.min(this.stickMaxRadius, dist);
    const ang = Math.atan2(rawDy, rawDx);
    const kx = dist > 0.01 ? Math.cos(ang) * clampedDist : 0;
    const ky = dist > 0.01 ? Math.sin(ang) * clampedDist : 0;
    this.stickKnobEl.style.transform = `translate(${kx.toFixed(1)}px, ${ky.toFixed(1)}px)`;

    const normMag = clampedDist / this.stickMaxRadius;
    if (normMag < 0.14) {
      this.stickSprintingNow = false;
      this.stickBaseEl.classList.remove('sprinting');
      this.input.setVirtualStick(0, 0, false);
      return;
    }

    const moveRight = Math.cos(ang) * Math.min(1, normMag * 1.12);
    const moveForward = -Math.sin(ang) * Math.min(1, normMag * 1.12);
    const sprinting = normMag >= 0.68;
    this.stickSprintingNow = sprinting;
    this.stickBaseEl.classList.toggle('sprinting', sprinting);
    this.stickLockBadgeEl.classList.toggle('ready', rawDy < -78 && Math.abs(rawDx) < 42);
    if (sprinting) {
      this.crouchBtn.classList.remove('active');
    }
    this.input.setVirtualStick(moveForward, moveRight, sprinting);
  }

  private cancelInteractLockOnMove(): void {
    if (this.interactLocked) {
      this.interactLocked = false;
      this.interactBtn.classList.remove('locked');
      this.input.setVirtualInteract(false);
    }
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.input.setTouchModeActive(enabled);
    document.body.classList.toggle('is-mobile-touch', enabled);
    if (!enabled) {
      this.resetTransientTouches();
    }
    this.syncVisibility();
  }

  applyVisualSettings(buttonScale: number, hudOpacity: number): void {
    const clampedScale = Math.max(0.8, Math.min(1.25, buttonScale));
    const clampedOpacity = Math.max(0.45, Math.min(1, hudOpacity));
    this.root.style.setProperty('--m-btn-scale', clampedScale.toFixed(2));
    this.root.style.setProperty('--m-hud-opacity', clampedOpacity.toFixed(2));
  }

  setPlaying(playing: boolean): void {
    this.playing = playing;
    if (!playing) {
      this.resetTransientTouches();
    }
    this.syncVisibility();
  }

  private syncVisibility(): void {
    this.root.classList.toggle('hidden', !(this.enabled && this.playing));
  }

  resetTransientTouches(): void {
    this.stickPointerId = null;
    this.lookPointerId = null;
    this.attackPointerId = null;
    this.powerPointerId = null;
    this.autoRunLocked = false;
    this.interactHeld = false;
    this.interactLocked = false;
    this.lookBackActive = false;
    this.stickBaseEl.classList.remove('active', 'sprinting');
    this.stickLockBadgeEl.classList.remove('locked', 'ready');
    this.stickKnobEl.style.transform = 'translate(0px, 0px)';
    this.crouchBtn.classList.remove('active');
    this.lookBackBtn.classList.remove('active');
    this.interactBtn.classList.remove('pressed', 'locked');
    this.attackBtn.classList.remove('pressed');
    this.powerBtn.classList.remove('pressed');
    this.secondaryBtn.classList.remove('pressed');
    this.input.clearVirtualControls();
  }

  updateFromTrial(snap: TrialHudSnapshot, isOnline: boolean): void {
    if (!this.enabled || !this.playing) return;
    const isKiller = snap.playerRole === 'killer';
    const localSurv = snap.survivors.find((s) => s.isPlayer);
    const deadHardReady = snap.perksHud.some((p) => p.id === 'dead_hard' && p.ready);
    const canSpectate = !isKiller && Boolean(snap.spectatingName);

    this.applyContext({
      role: snap.playerRole,
      isSandbox: false,
      isOnline,
      promptTitle: snap.promptTitle,
      activeAction: snap.activeAction,
      skillCheckActive: snap.skillCheck.active,
      equippedItem: snap.equippedItem,
      itemCharges: snap.itemCharges,
      itemMaxCharges: snap.itemMaxCharges,
      killerPowerCount: snap.killerPowerHud.countText,
      killerPowerPct: snap.killerPowerHud.chargePct,
      killerPowerName: snap.killerPowerHud.killerId === 'nurse'
        ? 'วาร์ป'
        : snap.killerPowerHud.killerId === 'huntress'
          ? 'ขว้างขวาน'
          : snap.killerPowerHud.killerId === 'wraith'
            ? 'ระฆัง'
            : snap.killerPowerHud.killerId === 'hillbilly'
              ? 'เลื่อยยนต์'
              : 'วางกับดัก',
      killerPowerCooldown: Boolean(snap.killerPowerHud.cooldownActive),
      abilityReady: deadHardReady,
      canSwitchRoleOrSpectate: canSpectate,
      isDyingOrHooked: Boolean(localSurv && (localSurv.health === 'dying' || localSurv.health === 'hooked')),
      health: snap.playerHealth,
    });
  }

  updateFromSandbox(role: GameRole, promptTitle: string | null): void {
    if (!this.enabled || !this.playing) return;
    this.applyContext({
      role,
      isSandbox: true,
      isOnline: false,
      promptTitle,
      activeAction: null,
      skillCheckActive: false,
      equippedItem: 'none',
      itemCharges: 0,
      itemMaxCharges: 0,
      killerPowerCount: '',
      killerPowerPct: 0,
      killerPowerName: 'พลัง',
      killerPowerCooldown: false,
      abilityReady: false,
      canSwitchRoleOrSpectate: true,
      isDyingOrHooked: false,
      health: 'healthy',
    });
  }

  private applyContext(ctx: MobileHudTrialContext): void {
    this.currentRole = ctx.role;
    const isKiller = ctx.role === 'killer';
    const ringCircumference = 2 * Math.PI * 30;

    // 1. Role-specific buttons
    this.attackBtn.classList.toggle('hidden', !isKiller);
    this.crouchBtn.classList.toggle('hidden', isKiller);
    this.lookBackBtn.classList.toggle('hidden', isKiller);
    this.switchBtn.classList.toggle('hidden', !ctx.canSwitchRoleOrSpectate);
    this.auraBtn.classList.toggle('hidden', ctx.isOnline);

    // 2. Active Perk Diamond (Survivor Dead Hard)
    this.abilityBtn.classList.toggle('hidden', isKiller || !ctx.abilityReady);
    this.abilityBtn.classList.toggle('ready', ctx.abilityReady);

    // 3. Skill Check Giant Tap Overlay
    this.skillCheckBtn.classList.toggle('hidden', !ctx.skillCheckActive);

    // 4. Context-Aware Interact Button
    const prompt = ctx.promptTitle ?? '';
    const hasAction = Boolean(ctx.activeAction || prompt);
    this.canLockCurrentInteract =
      !isKiller &&
      Boolean(
        ctx.activeAction ||
          /ซ่อม|รักษา|เปิดประตู|ฟื้นตัว|ค้นกล่อง|ช่วย/.test(prompt),
      );
    if (!this.canLockCurrentInteract && this.interactLocked) {
      this.interactLocked = false;
      this.interactBtn.classList.remove('locked');
      this.input.setVirtualInteract(false);
    }

    this.interactBtn.classList.toggle('highlighted', hasAction);
    const shortActionLabel = ctx.activeAction
      ? ctx.activeAction.label.slice(0, 10)
      : /ซ่อม/.test(prompt)
        ? 'ซ่อมไฟ'
        : /ช่วย/.test(prompt)
          ? 'ช่วยเพื่อน'
          : /รักษา/.test(prompt)
            ? 'รักษา'
            : /ฟื้นตัว|Recover/.test(prompt)
              ? 'ฟื้นตัว'
              : /ประตู/.test(prompt)
                ? 'เปิดประตู'
                : /อุ้ม/.test(prompt)
                  ? 'อุ้ม'
                  : /แขวน/.test(prompt)
                    ? 'แขวน'
                    : /เตะ/.test(prompt)
                      ? 'เตะไฟ'
                      : /ทำลาย|พัง/.test(prompt)
                        ? 'พังไม้'
                        : /กล่อง/.test(prompt)
                          ? 'ค้นกล่อง'
                          : /ขวาน/.test(prompt)
                            ? 'เติมขวาน'
                            : /กับดัก/.test(prompt)
                              ? 'เก็บกับดัก'
                              : /ปลด/.test(prompt)
                                ? 'ปลดกับดัก'
                                : 'โต้ตอบ';
    this.interactLabelEl.textContent = this.interactLocked ? 'กำลังทำ...' : shortActionLabel;
    const nextInteractIconKey = /ซ่อม|เตะ/.test(shortActionLabel)
      ? 'gear'
      : /รักษา|ช่วย|ฟื้น/.test(shortActionLabel)
        ? 'heal'
        : /แขวน|อุ้ม/.test(shortActionLabel)
          ? 'hook'
          : /ประตู/.test(shortActionLabel)
            ? 'gate'
            : 'hand';
    if (nextInteractIconKey !== this.lastInteractIconKey) {
      this.lastInteractIconKey = nextInteractIconKey;
      this.interactIconEl.innerHTML = M_ICONS[nextInteractIconKey];
    }

    const actPct = ctx.activeAction ? Math.max(0, Math.min(1, ctx.activeAction.progress)) : 0;
    this.interactRingEl.style.strokeDashoffset = (ringCircumference * (1 - actPct)).toFixed(1);

    // 5. Secondary Button (Vault / Pallet / Locker / Hatch / Wiggle) + Fast-Rush indicator when sprinting!
    const secHighlight = /ข้าม|หน้าต่าง|แผ่นไม้|Pallet|ตู้|Locker|Hatch|ดิ้น/.test(prompt);
    this.secondaryBtn.classList.toggle('highlighted', secHighlight);
    const rush = !isKiller && this.stickSprintingNow;
    const isInLockerPrompt = /กำลังซ่อน.*ตู้|ออกจากตู้/.test(prompt);
    const isNearLockerPrompt = !isInLockerPrompt && /ตู้|Locker/.test(prompt);
    this.secondaryLabelEl.textContent = /ดิ้น/.test(prompt)
      ? 'ดิ้นหนี!'
      : isInLockerPrompt
        ? rush
          ? 'พุ่งออก!'
          : 'ออกตู้'
        : /แผ่นไม้|Pallet/.test(prompt)
          ? 'ทิ้งไม้'
          : /หน้าต่าง/.test(prompt)
            ? rush
              ? 'ข้ามเร็ว!'
              : 'ข้าม'
            : isNearLockerPrompt
              ? isKiller
                ? 'ตรวจตู้'
                : rush
                  ? 'พุ่งซ่อน!'
                  : 'ซ่อนตู้'
              : /Hatch/.test(prompt)
                ? 'Hatch'
                : isKiller
                  ? 'ข้าม/ตู้'
                  : 'ข้าม/ไม้';
    const nextSecIconKey = isInLockerPrompt || isNearLockerPrompt ? 'locker' : 'vault';
    if (nextSecIconKey !== this.lastSecondaryIconKey) {
      this.lastSecondaryIconKey = nextSecIconKey;
      this.secondaryIconEl.innerHTML = M_ICONS[nextSecIconKey];
    }

    // 6. Power / Item Button
    if (isKiller) {
      this.powerBtn.classList.remove('hidden');
      this.powerBtn.classList.toggle('cooldown', ctx.killerPowerCooldown);
      this.powerLabelEl.textContent = ctx.killerPowerName;
      this.powerBadgeEl.textContent = ctx.killerPowerCount;
      const pFrac = Math.max(0, Math.min(1, ctx.killerPowerPct / 100));
      this.powerRingEl.style.strokeDashoffset = (ringCircumference * (1 - pFrac)).toFixed(1);
    } else {
      const equipped = ctx.equippedItem;
      const hasItem = equipped !== 'none' && ctx.itemCharges > 0.01;
      this.powerBtn.classList.toggle('hidden', !hasItem);
      if (equipped !== 'none' && ctx.itemCharges > 0.01) {
        const def = ITEM_BY_ID[equipped];
        const frac = ctx.itemMaxCharges > 0 ? Math.max(0, Math.min(1, ctx.itemCharges / ctx.itemMaxCharges)) : 0;
        this.powerLabelEl.textContent =
          equipped === 'medkit'
            ? 'รักษาเอง'
            : equipped === 'flashlight'
              ? 'ไฟฉาย'
              : equipped === 'toolbox'
                ? 'เครื่องมือ'
                : equipped === 'map'
                  ? 'แผนที่'
                  : 'กุญแจ';
        this.powerBadgeEl.textContent = def.icon;
        this.powerRingEl.style.strokeDashoffset = (ringCircumference * (1 - frac)).toFixed(1);
      }
    }
  }

  dispose(): void {
    this.resetTransientTouches();
    this.root.parentElement?.removeEventListener('pointerdown', this.onParentSkillCheckTap);
    document.body.classList.remove('is-mobile-touch');
    this.root.remove();
  }
}
