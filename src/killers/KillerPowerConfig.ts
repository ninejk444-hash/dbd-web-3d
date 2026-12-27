/**
 * Authentic Dead by Daylight Killer Power Rules, Timings, Speeds & Constraints.
 * Shared across Offline TrialManager, Authoritative ServerTrialSimulation,
 * OnlineTrialManager, KillerBotAI, CameraFeelController, and automated tests.
 */

export type PowerCooldownKind =
  | 'none'
  | 'trap_recover'
  | 'bell_cooldown'
  | 'bell_cancel'
  | 'hatchet_throw'
  | 'hatchet_cancel'
  | 'chainsaw_cancel'
  | 'chainsaw_sprint_end'
  | 'chainsaw_hit'
  | 'chainsaw_pallet';

export const TRAPPER_POWER_CONFIG = {
  MAX_CARRIED: 2,
  TOTAL_MAP_TRAPS: 6,
  SET_DURATION: 2.0,              // Authentic DBD 2.0s root to arm or reset a Bear Trap
  PICKUP_DURATION: 1.0,           // Authentic DBD 1.0s pickup lock
  POST_SET_COOLDOWN: 0.5,         // Brief stand-up recovery before M1 / next trap
  POST_SET_HASTE_SPEED: 4.95,     // Modern DBD basekit +7.5% Haste (4.6 -> 4.95 m/s)
  POST_SET_HASTE_DURATION: 5.0,   // 5.0s Haste after setting or resetting a trap
  MIN_TRAP_SPACING: 2.2,          // Cannot stack Bear Traps within 2.2m of another trap
  MIN_OBJECT_SPACING: 1.35,       // Cannot embed directly inside a Hook post or Generator
  SURVIVOR_TRIGGER_RADIUS: 0.78,
  SELF_TRIGGER_RADIUS: 0.62,      // Trapper can step in his own armed trap!
  SELF_TRAP_GRACE_SECONDS: 2.4,   // Grace window immediately after arming so Trapper can step back
  SELF_TRAP_STUN_SECONDS: 2.0,    // Stepping in own trap stuns Trapper & drops carried Survivor!
} as const;

export const WRAITH_POWER_CONFIG = {
  CLOAK_DURATION: 1.5,            // Authentic DBD 1.5s bell ring to Cloak
  UNCLOAK_DURATION: 3.0,          // Authentic DBD 3.0s bell ring to Uncloak
  CLOAKING_MOVE_SPEED: 3.68,      // 80% speed while ringing bell to Cloak
  UNCLOAKING_MOVE_SPEED: 1.6,     // Authentic DBD 35% (1.6 m/s) heavy slowdown while Uncloaking!
  CLOAKED_MOVE_SPEED: 6.0,        // Authentic DBD 150% (6.0 m/s) Undetectable speed
  UNCLOAK_BOOST_SPEED: 6.9,       // Authentic DBD 150% Surprise Lunge speed burst
  UNCLOAK_BOOST_DURATION: 1.0,    // 1.0s post-Uncloak burst window
  BELL_TRANSITION_COOLDOWN: 0.85, // Prevents instant re-cloak spam (does NOT block M1!)
  BELL_CANCEL_COOLDOWN: 0.35,     // Brief bell-lower lock when cancelling channel early
  STILL_INVIS_DELAY: 0.55,        // Standing still while Cloaked drops opacity 0.15 -> 0.05
  LIGHTBURN_STUN_SECONDS: 1.8,    // Flashlight blind while Cloaked forces Uncloak + stagger
} as const;

export const HUNTRESS_POWER_CONFIG = {
  MAX_HATCHETS: 5,
  MIN_WINDUP_SECONDS: 1.25,       // Authentic DBD 1.25s minimum wind-up before throw!
  FULL_WINDUP_SECONDS: 2.85,      // 1.25s min + 1.6s charge -> full-power laser chime
  MIN_WINDUP_FRAC: 1.25 / 2.85,   // ~0.4386 normalized progress threshold
  WINDUP_MOVE_SPEED: 3.08,        // Authentic DBD 77% (3.08 m/s) while winding / recovering
  POST_THROW_COOLDOWN: 2.0,       // Authentic DBD 2.0s post-throw cooldown (blocks M1 + next hatchet!)
  CANCEL_PUTAWAY_COOLDOWN: 1.0,   // Authentic DBD 1.0s put-away cooldown when cancelling windup!
  LOCKER_RELOAD_DURATION: 3.0,    // Authentic DBD 3.0s Locker Hatchet reload
  MIN_THROW_SPEED: 24.0,          // Lobbed arc velocity at min charge
  MAX_THROW_SPEED: 40.0,          // Authentic DBD 40 m/s max velocity at full charge
} as const;

export const HILLBILLY_POWER_CONFIG = {
  REV_DURATION_NORMAL: 2.5,       // Authentic DBD 2.5s Chainsaw charge
  REV_DURATION_OVERDRIVE: 2.0,    // Authentic DBD -20% Overdrive charge (2.0s)
  REV_MOVE_SPEED: 3.68,           // Authentic DBD 80% (3.68 m/s) while revving
  SPRINT_SPEED_NORMAL: 10.12,     // Authentic DBD 220% (10.12 m/s) Chainsaw Sprint
  SPRINT_SPEED_OVERDRIVE: 12.2,   // Overdrive high-speed Chainsaw Sprint
  CURVE_WINDOW_SECONDS: 0.75,     // Authentic DBD 0.75s high-turn "Curve" window at sprint start!
  CURVE_TURN_RATE: 3.5,           // rad/s during initial 0.75s curve window
  CRUISE_TURN_RATE: 0.95,         // rad/s wide steering arc after 0.75s
  OVERDRIVE_DURATION: 20.0,       // Authentic DBD 20s Overdrive
  OVERDRIVE_DECAY_GRACE: 4.0,     // 4s grace before Overdrive gauge starts draining
  OVERDRIVE_REV_GAIN: 0.12,       // Charge/sec while revving
  OVERDRIVE_SPRINT_GAIN: 0.14,    // Charge/sec while sprinting
  OVERDRIVE_DECAY_RATE: 0.035,    // Drain/sec after grace expires
  CANCEL_REV_THRESHOLD: 0.18,     // Releasing rev above 18% triggers put-away M1 lock
  CANCEL_PUTAWAY_COOLDOWN: 0.85,  // Blocks M1 while lowering saw (still allows feather-revving!)
  SPRINT_END_COOLDOWN: 2.5,       // Authentic DBD 2.5s cooldown after cancelling Chainsaw Sprint
  HIT_COOLDOWN: 2.7,              // Authentic DBD 2.7s cooldown after Chainsaw Insta-Down hit
  PALLET_SHRED_COOLDOWN: 2.0,     // Cooldown after sawing through a dropped Pallet
  BUMP_STUN_DURATION: 2.5,        // Authentic DBD 2.5s Wall Bump (Tantrum) stun
  OVERDRIVE_COOLDOWN_MULT: 0.9,   // Authentic DBD -10% Chainsaw cooldowns during Overdrive
  RECOVERY_MOVE_SPEED: 2.3,       // 50% speed during Sprint-End / Pallet Shred cooldown
  HIT_RECOVERY_MOVE_SPEED: 1.84,  // 40% speed during Chainsaw Hit cooldown
  BUMP_MOVE_SPEED: 0.75,          // Stagger crawl speed during Wall Bump
} as const;

/** Whether a given PowerCooldownKind blocks Basic Attack (M1). */
export function powerCooldownBlocksAttack(kind: PowerCooldownKind): boolean {
  return kind !== 'none' && kind !== 'bell_cooldown';
}

/** Whether a given PowerCooldownKind blocks re-activating Power (M2/F). */
export function powerCooldownBlocksPower(kind: PowerCooldownKind): boolean {
  // Hillbilly 'chainsaw_cancel' allows feathering M2 back up while blocking M1!
  return kind !== 'none' && kind !== 'chainsaw_cancel';
}

/** Whether a given PowerCooldownKind blocks context interactions (Vault / Kick / Break / Pickup / Locker). */
export function powerCooldownBlocksInteract(kind: PowerCooldownKind): boolean {
  return kind !== 'none' && kind !== 'bell_cooldown';
}

/** Movement speed override during active Power Cooldown, or null to use normal speed. */
export function getPowerCooldownMoveSpeed(kind: PowerCooldownKind): number | null {
  switch (kind) {
    case 'hatchet_throw':
    case 'hatchet_cancel':
      return HUNTRESS_POWER_CONFIG.WINDUP_MOVE_SPEED;
    case 'chainsaw_sprint_end':
    case 'chainsaw_pallet':
      return HILLBILLY_POWER_CONFIG.RECOVERY_MOVE_SPEED;
    case 'chainsaw_hit':
      return HILLBILLY_POWER_CONFIG.HIT_RECOVERY_MOVE_SPEED;
    case 'bell_cancel':
      return WRAITH_POWER_CONFIG.CLOAKING_MOVE_SPEED;
    default:
      return null;
  }
}

/** Thai HUD label for active Killer Power Cooldown state. */
export function getPowerCooldownLabelTh(kind: PowerCooldownKind, remainingSec: number): string {
  const s = remainingSec.toFixed(1);
  switch (kind) {
    case 'trap_recover':
      return `🪤 ลุกขึ้นหลังวางกับดัก (${s}s)`;
    case 'bell_cooldown':
      return `🔔 ระฆังคูลดาวน์ (${s}s)`;
    case 'bell_cancel':
      return `🔔 ลดระฆังลง (${s}s)`;
    case 'hatchet_throw':
      return `🪓 คูลดาวน์หลังปาขวาน — ฟัน/ปาไม่ได้ (${s}s)`;
    case 'hatchet_cancel':
      return `🪓 เก็บขวานลง — ฟันไม่ได้ชั่วคราว (${s}s)`;
    case 'chainsaw_cancel':
      return `⛓️ ลดเลื่อยยนต์ลง — ฟัน M1 ไม่ได้ (${s}s)`;
    case 'chainsaw_sprint_end':
      return `⛓️ คูลดาวน์หลังพุ่งเลื่อยยนต์ (${s}s)`;
    case 'chainsaw_hit':
      return `⛓️🩸 เช็ดใบเลื่อยหลังสังหาร (${s}s)`;
    case 'chainsaw_pallet':
      return `⛓️💥 ฟื้นตัวหลังตัด Pallet (${s}s)`;
    default:
      return '';
  }
}
