import type { SkillCheckSnapshot } from '../core/Types';

export type SkillCheckOutcome = 'great' | 'good' | 'miss';

export interface SkillCheckCallbacks {
  onWarning: () => void;
  onResult: (kind: 'generator' | 'heal' | 'struggle', outcome: SkillCheckOutcome) => void;
}

/**
 * Authentic Dead by Daylight Circular Skill Check System
 * Supports Generator Repair, Healing, and Hook Stage 2 Struggle Skill Checks
 * with pre-spawn warning chime (0.45s), rotating needle, Great/Good zones, and Miss penalties.
 */
export class SkillCheckSystem {
  private callbacks: SkillCheckCallbacks;
  private active = false;
  private warningPending = false;
  private warningTimer = 0;
  private cooldownTimer = 4.5;

  private kind: 'generator' | 'heal' | 'struggle' = 'generator';
  private needleDeg = 0;
  private needleSpeed = 280; // degrees/sec
  private goodStartDeg = 140;
  private goodEndDeg = 198;
  private greatStartDeg = 140;
  private greatEndDeg = 154;

  private feedback: SkillCheckSnapshot['feedback'] = 'none';
  private feedbackTimer = 0;

  constructor(callbacks: SkillCheckCallbacks) {
    this.callbacks = callbacks;
  }

  isActive(): boolean {
    return this.active;
  }

  reset(): void {
    this.active = false;
    this.warningPending = false;
    this.warningTimer = 0;
    this.cooldownTimer = 4.2 + Math.random() * 4.0;
    this.feedback = 'none';
    this.feedbackTimer = 0;
  }

  /**
   * Called each frame while the local Survivor is performing a Skill-Check-eligible activity.
   * Pass `null` when the player stops repairing/healing/struggling.
   */
  update(dt: number, eligibleKind: 'generator' | 'heal' | 'struggle' | null): void {
    if (this.feedbackTimer > 0) {
      this.feedbackTimer = Math.max(0, this.feedbackTimer - dt);
      if (this.feedbackTimer === 0) {
        this.feedback = 'none';
      }
    }

    // If player lets go of Generator/Heal while a Skill Check is active -> instant MISS (authentic DBD!)
    if (!eligibleKind) {
      if (this.active && this.kind !== 'struggle') {
        this.finishCheck('miss');
      }
      this.warningPending = false;
      this.cooldownTimer = Math.max(this.cooldownTimer, 3.0);
      return;
    }

    if (this.active) {
      this.needleDeg += this.needleSpeed * dt;
      if (this.needleDeg >= Math.min(355, this.goodEndDeg + 26)) {
        this.finishCheck('miss');
      }
      return;
    }

    if (this.warningPending) {
      this.warningTimer -= dt;
      if (this.warningTimer <= 0) {
        this.warningPending = false;
        this.spawnWheel(eligibleKind);
      }
      return;
    }

    this.cooldownTimer -= dt;
    if (this.cooldownTimer <= 0) {
      this.kind = eligibleKind;
      this.warningPending = true;
      this.warningTimer = 0.45;
      this.callbacks.onWarning();
    }
  }

  private spawnWheel(kind: 'generator' | 'heal' | 'struggle'): void {
    this.active = true;
    this.kind = kind;
    this.needleDeg = 0;
    this.needleSpeed = kind === 'struggle' ? 245 : 280;

    // Place Good Zone cleanly in the lower/left/right quadrant (between 115° and 245°)
    const goodWidth = kind === 'struggle' ? 68 : 56;
    const greatWidth = kind === 'struggle' ? 0 : 14;
    this.goodStartDeg = 115 + Math.random() * 130;
    this.goodEndDeg = this.goodStartDeg + goodWidth;
    this.greatStartDeg = this.goodStartDeg;
    this.greatEndDeg = this.goodStartDeg + greatWidth;
  }

  /**
   * Invoked when the player presses Space during an active Skill Check.
   * Returns true if Space was consumed by the Skill Check.
   */
  triggerSpace(): boolean {
    if (!this.active) return false;

    if (this.greatEndDeg > this.greatStartDeg && this.needleDeg >= this.greatStartDeg && this.needleDeg <= this.greatEndDeg) {
      this.finishCheck('great');
    } else if (this.needleDeg >= this.goodStartDeg && this.needleDeg <= this.goodEndDeg) {
      this.finishCheck('good');
    } else {
      this.finishCheck('miss');
    }
    return true;
  }

  private finishCheck(outcome: SkillCheckOutcome): void {
    const kind = this.kind;
    this.active = false;
    this.feedback = outcome;
    this.feedbackTimer = 1.15;
    this.cooldownTimer = kind === 'struggle' ? 2.8 : 5.2 + Math.random() * 5.2;
    this.callbacks.onResult(kind, outcome);
  }

  getSnapshot(): SkillCheckSnapshot {
    return {
      active: this.active,
      kind: this.kind,
      needleDeg: this.needleDeg,
      goodStartDeg: this.goodStartDeg,
      goodEndDeg: this.goodEndDeg,
      greatStartDeg: this.greatStartDeg,
      greatEndDeg: this.greatEndDeg,
      feedback: this.feedback,
      feedbackTimer: this.feedbackTimer,
    };
  }
}
