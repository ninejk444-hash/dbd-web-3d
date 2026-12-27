import type { EventBus } from './EventBus';
import {
  type CrouchMode,
  DEFAULT_KEYBINDINGS,
  type GameSettings,
  type KeyBindings,
} from './SettingsManager';
import type { PlayerCommand } from './Types';

const BASE_MOUSE_SENSITIVITY = 0.0022;

export class InputManager {
  private keys = new Set<string>();
  private mouseButtons = new Set<number>();
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private active = false;
  private studioMode = false;
  private modalBlocked = false;
  private pointerLocked = false;
  private draggingLook = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private targetElement: HTMLElement;
  private eventBus: EventBus;

  // Dynamic User Settings (Phase 8 + Mobile Edition)
  private sensitivity = BASE_MOUSE_SENSITIVITY;
  private touchSensitivity = BASE_MOUSE_SENSITIVITY * 2.1;
  private touchModeActive = false;
  private invertY = false;
  private crouchMode: CrouchMode = 'toggle';
  private keybindings: KeyBindings = { ...DEFAULT_KEYBINDINGS };

  // AAA Mobile Multi-Touch Virtual Controls State
  private virtualMoveForward = 0;
  private virtualMoveRight = 0;
  private virtualSprint = false;
  private virtualCrouch = false;
  private virtualInteract = false;
  private virtualSecondary = false;
  private virtualUseItem = false;
  private virtualAttack = false;
  private studioTouchId: number | null = null;
  private studioTouchX = 0;
  private studioTouchY = 0;

  private crouchToggled = false;
  private onRoleSwitchCallback?: () => void;
  private onAuraToggleCallback?: () => void;
  private onHelpToggleCallback?: () => void;
  private onInteractPressCallback?: () => void;
  private onSpacePressCallback?: () => void;
  private onAbilityPressCallback?: () => void;
  private onPauseCallback?: () => void;
  private onStudioToggleCallback?: () => void;
  private onStudioOrbitCallback?: (dx: number, dy: number) => void;

  constructor(targetElement: HTMLElement, eventBus: EventBus) {
    this.targetElement = targetElement;
    this.eventBus = eventBus;
    this.bindEvents();
  }

  applySettings(settings: GameSettings): void {
    this.sensitivity = BASE_MOUSE_SENSITIVITY * settings.mouseSensitivity;
    this.touchSensitivity = BASE_MOUSE_SENSITIVITY * 2.15 * settings.touchSensitivity;
    this.invertY = settings.invertY;
    this.crouchMode = settings.crouchMode;
    this.keybindings = { ...settings.keybindings };
    if (this.crouchMode === 'hold') {
      this.crouchToggled = false;
    }
  }

  setTouchModeActive(enabled: boolean): void {
    this.touchModeActive = enabled;
    if (!enabled) {
      this.clearVirtualControls();
    } else {
      this.exitPointerLock();
    }
  }

  isTouchModeActive(): boolean {
    return this.touchModeActive;
  }

  clearVirtualControls(): void {
    this.virtualMoveForward = 0;
    this.virtualMoveRight = 0;
    this.virtualSprint = false;
    this.virtualCrouch = false;
    this.virtualInteract = false;
    this.virtualSecondary = false;
    this.virtualUseItem = false;
    this.virtualAttack = false;
  }

  setVirtualStick(moveForward: number, moveRight: number, sprint: boolean): void {
    this.virtualMoveForward = Math.max(-1, Math.min(1, moveForward));
    this.virtualMoveRight = Math.max(-1, Math.min(1, moveRight));
    this.virtualSprint = sprint;
    if (sprint) {
      this.virtualCrouch = false;
      this.crouchToggled = false;
    }
  }

  setVirtualCrouch(crouch: boolean): void {
    this.virtualCrouch = crouch;
  }

  isVirtualCrouch(): boolean {
    return this.virtualCrouch;
  }

  setVirtualInteract(held: boolean): void {
    this.virtualInteract = held;
  }

  setVirtualSecondary(held: boolean): void {
    this.virtualSecondary = held;
  }

  setVirtualUseItem(held: boolean): void {
    this.virtualUseItem = held;
  }

  setVirtualAttack(held: boolean): void {
    this.virtualAttack = held;
  }

  addTouchLookDelta(pxDx: number, pxDy: number): void {
    if (!this.active || this.studioMode || this.modalBlocked) return;
    const dx = Math.max(-140, Math.min(140, pxDx));
    const dy = Math.max(-140, Math.min(140, pxDy));
    const ySign = this.invertY ? -1 : 1;
    this.lookDeltaX += dx * this.touchSensitivity;
    this.lookDeltaY += dy * this.touchSensitivity * ySign;
  }

  addInstantLookYawOffset(radians: number): void {
    if (!this.active || this.studioMode || this.modalBlocked) return;
    this.lookDeltaX += radians;
  }

  triggerVirtualInteractTap(): void {
    if (this.active && !this.studioMode && !this.modalBlocked) {
      this.onInteractPressCallback?.();
    }
  }

  triggerVirtualSpaceTap(): void {
    if (this.active && !this.studioMode && !this.modalBlocked) {
      this.onSpacePressCallback?.();
    }
  }

  triggerVirtualAbilityTap(): void {
    if (this.active && !this.studioMode && !this.modalBlocked) {
      this.onAbilityPressCallback?.();
    }
  }

  triggerVirtualRoleSwitch(): void {
    if (this.active && !this.studioMode && !this.modalBlocked) {
      this.onRoleSwitchCallback?.();
    }
  }

  triggerVirtualAuraToggle(): void {
    if (this.active && !this.studioMode && !this.modalBlocked) {
      this.onAuraToggleCallback?.();
    }
  }

  triggerVirtualPause(): void {
    if (this.active && !this.studioMode) {
      this.onPauseCallback?.();
    }
  }

  setModalBlocked(blocked: boolean): void {
    this.modalBlocked = blocked;
    if (blocked) {
      this.keys.clear();
      this.mouseButtons.clear();
      this.draggingLook = false;
    }
  }

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleBlur);
    this.targetElement.addEventListener('touchstart', this.handleStudioTouchStart, { passive: true });
    window.addEventListener('touchmove', this.handleStudioTouchMove, { passive: true });
    window.addEventListener('touchend', this.handleStudioTouchEnd, { passive: true });
    window.addEventListener('touchcancel', this.handleStudioTouchEnd, { passive: true });
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('pointerlockerror', this.handlePointerLockError);
  }

  private handleStudioTouchStart = (e: TouchEvent): void => {
    if (!this.studioMode || this.modalBlocked) return;
    if (this.studioTouchId !== null || e.changedTouches.length === 0) return;
    const t = e.changedTouches[0];
    this.studioTouchId = t.identifier;
    this.studioTouchX = t.clientX;
    this.studioTouchY = t.clientY;
  };

  private handleStudioTouchMove = (e: TouchEvent): void => {
    if (!this.studioMode || this.studioTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === this.studioTouchId) {
        const dx = Math.max(-120, Math.min(120, t.clientX - this.studioTouchX));
        const dy = Math.max(-120, Math.min(120, t.clientY - this.studioTouchY));
        this.studioTouchX = t.clientX;
        this.studioTouchY = t.clientY;
        this.onStudioOrbitCallback?.(dx * 0.01, dy * 0.007);
        break;
      }
    }
  };

  private handleStudioTouchEnd = (e: TouchEvent): void => {
    if (this.studioTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === this.studioTouchId) {
        this.studioTouchId = null;
        break;
      }
    }
  };

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.keys.clear();
      this.mouseButtons.clear();
      this.clearVirtualControls();
      this.draggingLook = false;
      this.exitPointerLock();
    }
  }

  setStudioMode(studio: boolean): void {
    this.studioMode = studio;
    this.draggingLook = false;
    if (studio) {
      this.keys.clear();
      this.mouseButtons.clear();
      this.exitPointerLock();
    }
  }

  isActive(): boolean {
    return this.active;
  }

  private isCodeBoundToAnyAction(code: string): boolean {
    return Object.values(this.keybindings).includes(code);
  }

  private isSprintCode(code: string): boolean {
    return (
      code === this.keybindings.sprint ||
      (this.keybindings.sprint === 'ShiftLeft' && code === 'ShiftRight' && !this.isCodeBoundToAnyAction('ShiftRight'))
    );
  }

  private isCrouchCode(code: string): boolean {
    return (
      code === this.keybindings.crouch ||
      (this.keybindings.crouch === 'ControlLeft' && code === 'KeyC' && !this.isCodeBoundToAnyAction('KeyC'))
    );
  }

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.active && !this.studioMode) {
      e.preventDefault();
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.modalBlocked) return;

    const code = e.code;
    const kb = this.keybindings;

    if (this.active && !this.studioMode) {
      // Prevent browser shortcuts (Ctrl+W/S/D/F/A/R, Tab, Space) from hijacking gameplay controls!
      const isCtrlCombo = e.ctrlKey && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyR', 'KeyE', 'KeyQ'].includes(code);
      if (isCtrlCombo || code === 'Tab' || code === 'Space' || code === kb.roleSwitch || code === kb.secondary) {
        e.preventDefault();
      }
    }

    if (!e.repeat) {
      if (code === kb.studioToggle && (this.active || this.studioMode)) {
        this.onStudioToggleCallback?.();
        return;
      }
      if (code === 'Escape') {
        if (this.studioMode) {
          this.onStudioToggleCallback?.();
          return;
        }
        if (this.active && !this.pointerLocked) {
          this.onPauseCallback?.();
          return;
        }
      }
      if (this.studioMode) return;

      if (this.active && this.crouchMode === 'toggle' && this.isCrouchCode(code)) {
        this.crouchToggled = !this.crouchToggled;
      }
      if (code === kb.roleSwitch && this.active) {
        this.onRoleSwitchCallback?.();
      }
      if (code === kb.auraToggle && this.active) {
        this.onAuraToggleCallback?.();
      }
      if (code === kb.helpToggle && this.active) {
        this.onHelpToggleCallback?.();
      }
      if (code === kb.secondary && this.active) {
        this.onSpacePressCallback?.();
      }
      if (code === kb.interact && this.active) {
        this.onInteractPressCallback?.();
      }
      if (
        (code === kb.ability ||
          (kb.ability === 'KeyQ' && code === 'KeyR' && !this.isCodeBoundToAnyAction('KeyR'))) &&
        this.active
      ) {
        this.onAbilityPressCallback?.();
      }
    }

    if (this.isSprintCode(code)) {
      this.crouchToggled = false;
    }

    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.modalBlocked) return;

    if (this.studioMode) {
      if (this.draggingLook) {
        const dx = Math.max(-120, Math.min(120, e.clientX - this.lastDragX));
        const dy = Math.max(-120, Math.min(120, e.clientY - this.lastDragY));
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        this.onStudioOrbitCallback?.(dx * 0.008, dy * 0.006);
      }
      return;
    }

    if (!this.active) return;

    const ySign = this.invertY ? -1 : 1;

    if (this.pointerLocked) {
      const dx = Math.max(-120, Math.min(120, e.movementX));
      const dy = Math.max(-120, Math.min(120, e.movementY));
      this.lookDeltaX += dx * this.sensitivity;
      this.lookDeltaY += dy * this.sensitivity * ySign;
    } else if (this.draggingLook) {
      const dx = Math.max(-120, Math.min(120, e.clientX - this.lastDragX));
      const dy = Math.max(-120, Math.min(120, e.clientY - this.lastDragY));
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.lookDeltaX += dx * this.sensitivity * 1.45;
      this.lookDeltaY += dy * this.sensitivity * 1.45 * ySign;
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.modalBlocked) return;

    if (this.studioMode) {
      if (e.target === this.targetElement) {
        this.draggingLook = true;
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
      }
      return;
    }

    if (!this.active) return;

    // First click while unlocked acquires pointer lock / drag-look without triggering an accidental M1 attack!
    if (!this.pointerLocked && e.target === this.targetElement) {
      this.draggingLook = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.requestPointerLock();
      return;
    }

    this.mouseButtons.add(e.button);
  };

  private handleMouseUp = (e: MouseEvent): void => {
    this.mouseButtons.delete(e.button);
    if (this.mouseButtons.size === 0 || this.studioMode) {
      this.draggingLook = false;
    }
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.mouseButtons.clear();
    this.draggingLook = false;
  };

  private handlePointerLockChange = (): void => {
    const wasLocked = this.pointerLocked;
    const locked = document.pointerLockElement === this.targetElement;
    this.pointerLocked = locked;
    if (!locked && wasLocked && this.active && !this.studioMode) {
      this.keys.clear();
      this.mouseButtons.clear();
      this.onPauseCallback?.();
    }
    this.eventBus.emit('pointer:locked', { locked });
  };

  private handlePointerLockError = (): void => {
    this.pointerLocked = false;
    this.eventBus.emit('pointer:locked', { locked: false });
  };

  isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  requestPointerLock(): void {
    if (this.studioMode || this.modalBlocked || this.touchModeActive) return;
    if (document.pointerLockElement === this.targetElement) return;
    try {
      const maybePromise = this.targetElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          // Silently fall back to drag-to-look in sandboxed/webview contexts
        });
      }
    } catch {
      // Ignore
    }
  }

  exitPointerLock(): void {
    try {
      if (document.pointerLockElement === this.targetElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // Ignore
    }
  }

  setCallbacks(callbacks: {
    onRoleSwitch?: () => void;
    onAuraToggle?: () => void;
    onHelpToggle?: () => void;
    onInteractPress?: () => void;
    onSpacePress?: () => void;
    onAbilityPress?: () => void;
    onPause?: () => void;
    onStudioToggle?: () => void;
    onStudioOrbit?: (dx: number, dy: number) => void;
  }): void {
    this.onRoleSwitchCallback = callbacks.onRoleSwitch;
    this.onAuraToggleCallback = callbacks.onAuraToggle;
    this.onHelpToggleCallback = callbacks.onHelpToggle;
    this.onInteractPressCallback = callbacks.onInteractPress;
    this.onSpacePressCallback = callbacks.onSpacePress;
    this.onAbilityPressCallback = callbacks.onAbilityPress;
    this.onPauseCallback = callbacks.onPause;
    this.onStudioToggleCallback = callbacks.onStudioToggle;
    this.onStudioOrbitCallback = callbacks.onStudioOrbit;
  }

  resetCrouch(): void {
    this.crouchToggled = false;
    this.virtualCrouch = false;
  }

  consumeCommand(): PlayerCommand {
    const canMove = this.active && !this.studioMode && !this.modalBlocked;
    const kb = this.keybindings;

    const arrowUpFree = !this.isCodeBoundToAnyAction('ArrowUp');
    const arrowDownFree = !this.isCodeBoundToAnyAction('ArrowDown');
    const arrowRightFree = !this.isCodeBoundToAnyAction('ArrowRight');
    const arrowLeftFree = !this.isCodeBoundToAnyAction('ArrowLeft');

    const kbForward =
      (this.keys.has(kb.moveForward) || (arrowUpFree && this.keys.has('ArrowUp')) ? 1 : 0) -
      (this.keys.has(kb.moveBackward) || (arrowDownFree && this.keys.has('ArrowDown')) ? 1 : 0);
    const kbRight =
      (this.keys.has(kb.moveRight) || (arrowRightFree && this.keys.has('ArrowRight')) ? 1 : 0) -
      (this.keys.has(kb.moveLeft) || (arrowLeftFree && this.keys.has('ArrowLeft')) ? 1 : 0);

    const hasVirtualStick = Math.abs(this.virtualMoveForward) > 0.04 || Math.abs(this.virtualMoveRight) > 0.04;
    const forward = hasVirtualStick ? this.virtualMoveForward : kbForward;
    const right = hasVirtualStick ? this.virtualMoveRight : kbRight;

    const sprint =
      this.virtualSprint ||
      this.keys.has(kb.sprint) ||
      (kb.sprint === 'ShiftLeft' && this.keys.has('ShiftRight') && !this.isCodeBoundToAnyAction('ShiftRight'));

    const crouchHeld =
      this.keys.has(kb.crouch) ||
      (kb.crouch === 'ControlLeft' && this.keys.has('KeyC') && !this.isCodeBoundToAnyAction('KeyC'));
    const crouch = !sprint && (this.virtualCrouch || (this.crouchMode === 'hold' ? crouchHeld : this.crouchToggled));

    const cmd: PlayerCommand = {
      moveForward: canMove ? forward : 0,
      moveRight: canMove ? right : 0,
      sprint: canMove && sprint,
      crouch: canMove && crouch,
      interact: canMove && (this.virtualInteract || this.mouseButtons.has(0) || this.keys.has(kb.interact)),
      secondaryAction: canMove && (this.virtualSecondary || this.keys.has(kb.secondary)),
      useItem: canMove && (this.virtualUseItem || this.mouseButtons.has(2) || this.keys.has(kb.useItem)),
      attack: canMove && (this.virtualAttack || this.mouseButtons.has(0)),
      lookDeltaX: canMove ? this.lookDeltaX : 0,
      lookDeltaY: canMove ? this.lookDeltaY : 0,
    };

    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    return cmd;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('blur', this.handleBlur);
    this.targetElement.removeEventListener('touchstart', this.handleStudioTouchStart);
    window.removeEventListener('touchmove', this.handleStudioTouchMove);
    window.removeEventListener('touchend', this.handleStudioTouchEnd);
    window.removeEventListener('touchcancel', this.handleStudioTouchEnd);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('pointerlockerror', this.handlePointerLockError);
  }
}
