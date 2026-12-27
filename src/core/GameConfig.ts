export const GAME_CONFIG = {
  // Map Dimensions (MacMillan Foundry: 84m x 84m playable area)
  MAP_HALF_SIZE: 42,
  MAP_SIZE: 84,
  WALL_HEIGHT: 4.6,

  // Authentic DBD Movement Speeds (meters / second)
  SURVIVOR_SPRINT_SPEED: 4.0,
  SURVIVOR_WALK_SPEED: 2.26,
  SURVIVOR_CROUCH_SPEED: 1.13,
  SURVIVOR_CRAWL_SPEED: 0.78,
  SURVIVOR_HIT_BOOST_SPEED: 6.0,
  SURVIVOR_HIT_BOOST_DURATION: 1.8,

  KILLER_BASE_SPEED: 4.6,
  KILLER_CARRY_SPEED: 3.68,
  KILLER_LUNGE_SPEED: 6.8,
  KILLER_HUNTRESS_SPEED: 4.4,
  KILLER_NURSE_SPEED: 3.85,

  // Bloodlust speed bonuses during sustained chase
  BLOODLUST_TIER1_TIME: 15,
  BLOODLUST_TIER2_TIME: 25,
  BLOODLUST_TIER3_TIME: 35,
  BLOODLUST_BONUS_PER_TIER: 0.2,

  // Collision Capsules
  SURVIVOR_RADIUS: 0.36,
  SURVIVOR_HEIGHT: 1.72,
  SURVIVOR_CROUCH_HEIGHT: 1.05,
  KILLER_RADIUS: 0.44,
  KILLER_HEIGHT: 2.02,

  // Camera Settings
  SURVIVOR_CAM_DISTANCE: 3.1,
  SURVIVOR_CAM_MIN_DISTANCE: 0.75,
  SURVIVOR_CAM_HEIGHT: 1.55,
  SURVIVOR_CAM_CROUCH_HEIGHT: 1.05,
  SURVIVOR_CAM_SHOULDER_OFFSET: 0.42,
  KILLER_EYE_HEIGHT: 1.84,

  // Trial Rules & Pacing
  GENERATORS_TOTAL: 7,
  GENERATORS_REQUIRED: 5,
  GENERATOR_REPAIR_SECONDS_DEFAULT: 60,
  GENERATOR_REPAIR_SECONDS_CLASSIC: 90,
  GENERATOR_KICK_DURATION: 1.6,
  GENERATOR_KICK_INSTANT_REGRESS: 0.05,
  GENERATOR_REGRESS_RATE: 0.0055, // progress/sec while regressing

  HOOK_STAGE_DURATION_SECONDS: 60,
  UNHOOK_ENDURANCE_DURATION: 5.0, // Basekit Borrowed Time anti-tunnel grace
  DYING_BLEEDOUT_SECONDS: 240,
  UNHOOK_DURATION: 1.2,
  HEAL_DURATION: 14,
  RECOVER_DURATION: 22,
  RECOVER_MAX_PROGRESS: 0.95,
  WIGGLE_ESCAPE_SECONDS: 15,

  // Combat, Looping & Interactions
  ATTACK_RANGE: 2.35,
  ATTACK_LUNGE_DURATION: 0.28,
  ATTACK_HIT_COOLDOWN: 2.35,
  ATTACK_MISS_COOLDOWN: 1.25,
  PICKUP_DURATION: 1.3,
  PALLET_STUN_RANGE: 2.15,
  PALLET_STUN_DURATION: 2.1,
  PALLET_BREAK_DURATION: 2.1,
  VAULT_FAST_DURATION: 0.55,
  VAULT_SLOW_DURATION: 0.95,
  VAULT_KILLER_DURATION: 1.45,
  WINDOW_MAX_CHASE_VAULTS: 3,
  WINDOW_BLOCK_DURATION: 30,

  // Authentic Dead by Daylight Locker System
  LOCKER_INTERACT_RANGE: 1.8,
  LOCKER_SLOW_ENTER_DURATION: 1.25,
  LOCKER_FAST_ENTER_DURATION: 0.52,
  LOCKER_SLOW_EXIT_DURATION: 1.2,
  LOCKER_FAST_EXIT_DURATION: 0.5,
  LOCKER_KILLER_SEARCH_DURATION: 1.5,
  LOCKER_KILLER_GRAB_DURATION: 1.45,
  LOCKER_CROW_STAGE1_SECONDS: 35,
  LOCKER_CROW_STAGE2_SECONDS: 50,
  LOCKER_CROW_STAGE3_SECONDS: 65,
  LOCKER_CROW_NOISE_INTERVAL: 8.0,

  EXIT_GATE_OPEN_SECONDS: 18,
  ENDGAME_COLLAPSE_SECONDS: 120,
  ENDGAME_SLOWDOWN_FACTOR: 0.5,
  TERROR_RADIUS_DEFAULT: 32,

  // Hatch & Anti-Face-Camp (Phase 4)
  HATCH_AUDIO_RANGE: 17,
  HATCH_INTERACT_RANGE: 2.15,
  ANTICAMP_RADIUS: 10.5,
  ANTICAMP_FILL_RATE_CLOSE: 0.11, // ~9s when face-camping (<4.5m)
  ANTICAMP_FILL_RATE_MID: 0.055,  // ~18s when proxy-camping (4.5m..10.5m)
  ANTICAMP_DECAY_RATE: 0.04,

  // Killer Red Stain
  RED_STAIN_DISTANCE: 5.2,
  RED_STAIN_ANGLE: Math.PI * 0.36,

  // Interaction Distance
  INTERACT_RANGE: 2.35,
} as const;

export type GameRole = 'survivor' | 'killer';
export type GameMode = 'trial_bots' | 'online_trial' | 'sandbox';
export type BotDifficulty = 'easy' | 'normal' | 'hard';
export type MovementStance = 'idle' | 'crouch' | 'walk' | 'sprint';
export type KillerId = 'trapper' | 'wraith' | 'huntress' | 'hillbilly' | 'nurse';
export type MapId = 'blackforge' | 'blood_asylum' | 'graveyard_woods';
export type HealthState = 'healthy' | 'injured' | 'dying' | 'hooked' | 'sacrificed' | 'escaped';

import type { PlayerLoadout } from '../perks/PerksData';
import type { TutorialDrillId } from '../progression/TutorialDrills';

export interface TrialSettings {
  mode: GameMode;
  playerRole: GameRole;
  difficulty: BotDifficulty;
  genRepairSeconds: 60 | 90;
  killerId: KillerId;
  mapId?: MapId;
  loadout: PlayerLoadout;
  tutorialDrillId?: TutorialDrillId;
}
