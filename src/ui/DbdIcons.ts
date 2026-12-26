import type { HealthState, KillerId } from '../core/GameConfig';
import type { SurvivorItemId } from '../items/ItemsData';
import type { AnyPerkId } from '../perks/PerksData';
import type { AnyScoreCategory, GradeInfo } from '../progression/ProgressionManager';

/**
 * Authentic Dead by Daylight Distressed Woodcut / Etched Monochrome SVG Icon Library.
 * Replaces cartoonish OS color emojis across all menus, HUDs, Bloodweb, Loadout & Lobby screens
 * with stark bone-white, crimson-accented horror iconography.
 */

function svg(body: string, cls = 'dbd-svg-ico', viewBox = '0 0 48 48'): string {
  return `<svg viewBox="${viewBox}" class="${cls}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;
}

export const DBD_MENU_ICONS = {
  // Iconic DBD Split Survivor / Killer Skull Emblem
  play: svg(`
    <path d="M24 5C14.5 5 8 11.8 8 21.5c0 5.4 2.4 9.5 5.4 12.1L14 41h9V5z" fill="currentColor" opacity="0.92"/>
    <path d="M15.5 21.5c1.8-1.4 4.2-1.4 5.5 0-1.3 1.4-3.7 1.4-5.5 0z" fill="#090708"/>
    <path d="M25 5c9.5 0 15 6.8 15 16.5 0 4.8-1.8 8.6-4.5 11.4l-.8 8.1h-9.7V5z" stroke="currentColor" stroke-width="2.2" fill="rgba(180,22,22,0.28)"/>
    <path d="M28.5 19.5l5.5-2.2-1.2 4.8-4.3-2.6z" fill="currentColor"/>
    <path d="M27.5 28.5l2.2 3.2M31 28.5l1.6 3.5M34.5 27.5l1.2 3.4" stroke="currentColor" stroke-width="2" stroke-linecap="square"/>
    <path d="M37 4L11 44" stroke="#d92626" stroke-width="2.6" stroke-linecap="square"/>
  `),

  // Online 4v1 Ritual Network / Interlocked Skulls
  multiplayer: svg(`
    <circle cx="24" cy="24" r="17" stroke="currentColor" stroke-width="1.8" stroke-dasharray="6 3" opacity="0.72"/>
    <path d="M24 9l3.2 7.5 8.1.9-6 5.4 1.7 7.9L24 26.8l-7 3.9 1.7-7.9-6-5.4 8.1-.9L24 9z" fill="none" stroke="#dc2626" stroke-width="2"/>
    <circle cx="24" cy="22" r="4.2" fill="currentColor"/>
    <path d="M18 35c1.5-3.5 3.6-5.2 6-5.2s4.5 1.7 6 5.2" stroke="currentColor" stroke-width="2.4"/>
    <circle cx="10" cy="14" r="2.4" fill="currentColor"/>
    <circle cx="38" cy="14" r="2.4" fill="currentColor"/>
    <circle cx="10" cy="34" r="2.4" fill="currentColor"/>
    <circle cx="38" cy="34" r="2.4" fill="currentColor"/>
  `),

  // Bloodweb Spider-Vein Emblem
  bloodweb: svg(`
    <circle cx="24" cy="24" r="18" stroke="currentColor" stroke-width="1.3" stroke-dasharray="3 4" opacity="0.5"/>
    <circle cx="24" cy="24" r="10.5" stroke="currentColor" stroke-width="1.3" opacity="0.65"/>
    <path d="M24 4v40M4 24h40M10 10l28 28M38 10L10 38" stroke="currentColor" stroke-width="1.5" opacity="0.68"/>
    <path d="M24 14l7.5 11.5a7.5 7.5 0 11-15 0L24 14z" fill="#dc2626" stroke="#f5eee6" stroke-width="1.8"/>
    <circle cx="24" cy="6" r="2.8" fill="currentColor"/>
    <circle cx="40" cy="24" r="2.8" fill="currentColor"/>
    <circle cx="10" cy="37" r="2.8" fill="currentColor"/>
  `),

  // Tutorial Ritual Candle / Eye Tome
  tutorial: svg(`
    <path d="M24 7c2.4 3.4 4.2 6 4.2 8.4a4.2 4.2 0 11-8.4 0c0-2.4 1.8-5 4.2-8.4z" fill="#f59e0b" stroke="currentColor" stroke-width="1.4"/>
    <rect x="20.5" y="20" width="7" height="19" fill="currentColor" opacity="0.9"/>
    <path d="M12 39h24l-3 4H15l-3-4z" fill="currentColor"/>
    <path d="M13 24c-3.5 1.5-5 4.5-5 8M35 24c3.5 1.5 5 4.5 5 8" stroke="currentColor" stroke-width="2" stroke-linecap="square" opacity="0.65"/>
  `),

  // Loadout: Tilted Perk Diamond + Crossed Blade
  loadout: svg(`
    <rect x="13" y="13" width="22" height="22" transform="rotate(45 24 24)" stroke="currentColor" stroke-width="2.4" fill="rgba(160,24,24,0.22)"/>
    <path d="M16 32L32 16M29 14l5 5-14 14-6 1 1-6 14-14z" stroke="currentColor" stroke-width="2" fill="currentColor" fill-opacity="0.25"/>
    <path d="M24 8l2 3h-4l2-3zM24 40l2-3h-4l2 3z" fill="currentColor"/>
  `),

  // Sandbox: Torn Realm Compass
  sandbox: svg(`
    <circle cx="24" cy="24" r="16" stroke="currentColor" stroke-width="2" stroke-dasharray="10 3"/>
    <path d="M24 6v5M24 37v5M6 24h5M37 24h5" stroke="currentColor" stroke-width="2.2"/>
    <path d="M24 11l4.8 13L24 37l-4.8-13L24 11z" stroke="currentColor" stroke-width="2"/>
    <path d="M24 11l4.8 13h-9.6L24 11z" fill="#dc2626"/>
    <circle cx="24" cy="24" r="2.2" fill="#f5eee6"/>
  `),

  // Model Studio: Skeletal Skull Wireframe
  studio: svg(`
    <path d="M24 7c-8.5 0-14 5.8-14 13.5 0 4.6 2 8.2 5 10.6V38h18v-6.9c3-2.4 5-6 5-10.6C38 12.8 32.5 7 24 7z" stroke="currentColor" stroke-width="2.2"/>
    <path d="M16 21l5 1.8-4.2 3.2L16 21zM32 21l-5 1.8 4.2 3.2L32 21z" fill="currentColor"/>
    <path d="M24 25l-2 4h4l-2-4z" fill="currentColor"/>
    <path d="M19 34v4M24 34v4M29 34v4" stroke="currentColor" stroke-width="2"/>
    <path d="M6 12l4-4M42 12l-4-4M6 36l4 4M42 36l-4 4" stroke="#dc2626" stroke-width="2"/>
  `),

  // Settings: Rusted Industrial Cog
  settings: svg(`
    <path d="M21 5h6l1.3 4.8c1.4.4 2.7 1 3.9 1.8l4.5-2.3 4.2 4.2-2.3 4.5c.8 1.2 1.4 2.5 1.8 3.9L45 23v6l-4.8 1.3c-.4 1.4-1 2.7-1.8 3.9l2.3 4.5-4.2 4.2-4.5-2.3c-1.2.8-2.5 1.4-3.9 1.8L27 47h-6l-1.3-4.8c-1.4-.4-2.7-1-3.9-1.8l-4.5 2.3-4.2-4.2 2.3-4.5c-.8-1.2-1.4-2.5-1.8-3.9L3 29v-6l4.8-1.3c.4-1.4 1-2.7 1.8-3.9l-2.3-4.5 4.2-4.2 4.5 2.3c1.2-.8 2.5-1.4 3.9-1.8L21 5z" stroke="currentColor" stroke-width="2.2" fill="currentColor" fill-opacity="0.14"/>
    <circle cx="24" cy="26" r="7.5" stroke="currentColor" stroke-width="2.4"/>
  `),

  // Archives / Manual: Entity Claw Hand Clutching Relic (authentic DBD Archives emblem!)
  archives: svg(`
    <path d="M12 20c1.2-6.5 6.8-11 13.5-11 6.4 0 11 4.2 11.5 9.8" stroke="currentColor" stroke-width="2.4" stroke-linecap="square"/>
    <path d="M15 17l4 5M21 12l1.5 7M28 12l-1 7M34 16l-3 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="square"/>
    <circle cx="24" cy="29" r="9.5" stroke="currentColor" stroke-width="2.2" fill="rgba(180,24,24,0.2)"/>
    <path d="M19 29c2.5-3 7.5-3 10 0-2.5 3-7.5 3-10 0z" fill="currentColor"/>
    <circle cx="24" cy="29" r="2.2" fill="#090708"/>
  `),

  // Sound On / Off
  soundOn: svg(`
    <path d="M8 19h8l10-8v26l-10-8H8V19z" fill="currentColor"/>
    <path d="M31 17c3.2 2.8 3.2 11.2 0 14M36 12c5.4 5 5.4 19 0 24" stroke="currentColor" stroke-width="2.6" stroke-linecap="square"/>
  `),
  soundOff: svg(`
    <path d="M8 19h8l10-8v26l-10-8H8V19z" fill="currentColor" opacity="0.55"/>
    <path d="M31 17l11 14M42 17L31 31" stroke="#ef4444" stroke-width="3" stroke-linecap="square"/>
  `),

  // Original Ashes Before Dawn Emblem (Crescent Eclipse + Forged Crimson Flame)
  tally5: svg(`
    <path d="M27.5 6C17 6.8 9 15.2 9 25.5 9 35.8 17.4 43 27.5 43c3.8 0 7.4-1.2 10.3-3.3-5.2.9-10.6-1-14-5.2-4.2-5.2-3.8-13 .9-18.1 3-3.2 7.2-4.8 11.4-4.2C33.5 8.1 30.7 6 27.5 6z" fill="currentColor" opacity="0.92"/>
    <path d="M29 13c3.5 5 8 8.8 8 15.2a8.2 8.2 0 11-16.4 0c0-3.6 1.8-6.6 4.2-9-.3 2.8 1.2 4.6 2.5 5.2-.4-3.6.3-7.6 1.7-11.4z" fill="#dc2626"/>
    <circle cx="36" cy="12" r="2" fill="#f59e0b"/>
    <circle cx="40" cy="18" r="1.4" fill="#ef4444"/>
  `, 'dbd-tally-svg'),

  // DBD Bloodpoints Crimson Triangle
  bloodpoint: svg(`
    <path d="M24 6L43 40H5L24 6z" fill="#dc2626" stroke="#ff7a70" stroke-width="2"/>
    <path d="M24 14L35 35H13L24 14z" fill="#7f1d1d" opacity="0.72"/>
  `, 'dbd-cur-svg'),

  // DBD Iridescent Shard Crystal (facet fills without global SVG ID so hidden modals never break url(#id)!)
  shard: svg(`
    <path d="M24 4l13 15-5 25H16L11 19 24 4z" fill="#7c3aed" stroke="#e9d5ff" stroke-width="2"/>
    <path d="M24 4l13 15H24V4z" fill="#c084fc" opacity="0.88"/>
    <path d="M24 19h13l-5 25h-8V19z" fill="#db2777" opacity="0.72"/>
    <path d="M24 4v40M11 19h26" stroke="#ffffff" stroke-width="1.2" opacity="0.45"/>
  `, 'dbd-cur-svg'),

  // Authentic DBD 4-Piston Industrial Generator Icon
  generator: svg(`
    <rect x="9" y="21" width="30" height="19" stroke="currentColor" stroke-width="2.4" fill="currentColor" fill-opacity="0.14"/>
    <path d="M13 21v-9h4v9M22 21v-11h4v11M31 21v-9h4v9" stroke="currentColor" stroke-width="2.2" fill="currentColor" fill-opacity="0.28"/>
    <path d="M7 40h34" stroke="currentColor" stroke-width="3.2"/>
    <path d="M15 27h18M15 33h18" stroke="currentColor" stroke-width="2"/>
    <path d="M24 5l3 4h-6l3-4z" fill="#dc2626"/>
  `, 'dbd-gen-svg'),

  // Exit Gate Powered Icon
  exitGate: svg(`
    <path d="M8 42V10h32v32" stroke="currentColor" stroke-width="3"/>
    <path d="M16 10v32M24 10v32M32 10v32" stroke="currentColor" stroke-width="2" opacity="0.65"/>
    <path d="M8 22h32" stroke="currentColor" stroke-width="2.4"/>
    <circle cx="42" cy="18" r="3" fill="#ef4444"/>
  `, 'dbd-gen-svg'),

  // The Hatch Icon
  hatch: svg(`
    <rect x="8" y="8" width="32" height="32" stroke="currentColor" stroke-width="2.6" fill="rgba(10,6,14,0.85)"/>
    <path d="M12 16h24M12 24h24M12 32h24" stroke="currentColor" stroke-width="2.2" opacity="0.7"/>
    <path d="M18 12l12 24" stroke="#a855f7" stroke-width="2.2" opacity="0.9"/>
  `),

  // Entity Spider-Claws for Chased Survivor Portraits (Left & Right)
  chaseClawLeft: svg(`
    <path d="M20 4C11 7 5 13 2 22c5-5 10-7 16-7" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    <path d="M20 17C10 19 4 25 2 33c5-5 11-7 17-6" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round"/>
    <path d="M20 31C11 33 6 38 4 45c5-4 10-6 15-5" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/>
  `, 'chase-claw-svg left', '0 0 22 48'),

  chaseClawRight: svg(`
    <path d="M2 4C11 7 17 13 20 22c-5-5-10-7-16-7" stroke="currentColor" stroke-width="2.4" fill="none" stroke-linecap="round"/>
    <path d="M2 17C12 19 18 25 20 33c-5-5-11-7-17-6" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round"/>
    <path d="M2 31C11 33 16 38 18 45c-5-4-10-6-15-5" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round"/>
  `, 'chase-claw-svg right', '0 0 22 48'),

  // Survivor & Killer Role Emblems
  survivorRole: svg(`
    <circle cx="24" cy="14" r="6.5" fill="currentColor"/>
    <path d="M12 41c1.2-10.5 5.4-16.5 12-16.5s10.8 6 12 16.5H12z" fill="currentColor"/>
    <path d="M19 25l5 7 5-7" stroke="#090708" stroke-width="2.2"/>
  `),
  killerRole: svg(`
    <path d="M24 6C15 6 10 12.2 10 20.5c0 5 2.2 8.8 5.2 11.4L16 40h16l.8-8.1C35.8 29.3 38 25.5 38 20.5 38 12.2 33 6 24 6z" fill="currentColor"/>
    <path d="M15 20l6.5 2-4.5 3.6L15 20zM33 20l-6.5 2 4.5 3.6L33 20z" fill="#090708"/>
    <path d="M24 25l-2.2 4.2h4.4L24 25z" fill="#090708"/>
    <path d="M18.5 34v6M24 34v6M29.5 34v6" stroke="#090708" stroke-width="2"/>
  `),
  botIcon: svg(`
    <rect x="11" y="13" width="26" height="22" stroke="currentColor" stroke-width="2.4" fill="currentColor" fill-opacity="0.14"/>
    <path d="M24 6v7M17 22h4M27 22h4M18 30h12" stroke="currentColor" stroke-width="2.4"/>
  `),
  flame: svg(`
    <path d="M25 5c5 7 11 12.5 11 22a12 12 0 11-24 0c0-5 2.5-9.5 6-13-.5 4 1.5 6.5 3.5 7.5-.5-5 1-11 3.5-16.5z" fill="currentColor"/>
  `),
  skull: svg(`
    <path d="M24 6C15.2 6 10 12 10 20c0 4.8 2.1 8.6 5.2 11v8h17.6v-8c3.1-2.4 5.2-6.2 5.2-11 0-8-5.2-14-14-14z" fill="currentColor"/>
    <circle cx="18.5" cy="21" r="3.4" fill="#0a0708"/>
    <circle cx="29.5" cy="21" r="3.4" fill="#0a0708"/>
    <path d="M24 25l-2 4h4l-2-4z" fill="#0a0708"/>
    <path d="M19 34v5M24 34v5M29 34v5" stroke="#0a0708" stroke-width="2"/>
  `),
  hook: svg(`
    <path d="M24 5v22c0 6.5-5 11.5-11 11.5-4.5 0-7.5-3.2-7.5-7.2 0-3 2-5.4 5-6" stroke="currentColor" stroke-width="3.4" stroke-linecap="square"/>
    <path d="M9.5 23l5 3-5 4" fill="currentColor"/>
    <path d="M24 14l14-7M24 20l13-2" stroke="#dc2626" stroke-width="2.2" opacity="0.85"/>
  `),
  entitySpider: svg(`
    <path d="M24 24L8 9M24 24L40 9M24 24L5 24M24 24L43 24M24 24L9 39M24 24L39 39" stroke="#ef4444" stroke-width="2.6" stroke-linecap="square"/>
    <path d="M24 24L13 5M24 24L35 5M24 24L14 43M24 24L34 43" stroke="#0a0405" stroke-width="4.5" stroke-linecap="square"/>
    <path d="M24 24L13 5M24 24L35 5M24 24L14 43M24 24L34 43" stroke="#b91c1c" stroke-width="1.6" stroke-linecap="square"/>
    <circle cx="24" cy="24" r="5" fill="#180507" stroke="#ef4444" stroke-width="2"/>
  `),
} as const;

export function getHealthStateIcon(health: HealthState): string {
  switch (health) {
    case 'healthy':
      return svg(`
        <circle cx="24" cy="14" r="6.5" fill="currentColor"/>
        <path d="M12 41c1.2-10 5.4-16 12-16s10.8 6 12 16H12z" fill="currentColor"/>
      `, 'dbd-health-svg');
    case 'injured':
      return svg(`
        <circle cx="24" cy="14" r="6.2" fill="currentColor"/>
        <path d="M12 41c1.2-9.5 5.4-15.5 12-15.5s10.8 6 12 15.5H12z" fill="currentColor" opacity="0.88"/>
        <path d="M11 10l26 26M15 26l14-12" stroke="#ef4444" stroke-width="3.2" stroke-linecap="square"/>
        <path d="M35 28c1.6 2.8 2.8 5 2.8 6.8a2.8 2.8 0 11-5.6 0c0-1.8 1.2-4 2.8-6.8z" fill="#dc2626"/>
      `, 'dbd-health-svg');
    case 'dying':
      return svg(`
        <path d="M7 33l10-7 9 3 10-4 5 5-7 7-11-1-10 3-6-6z" fill="currentColor"/>
        <circle cx="36" cy="20" r="5.2" fill="currentColor"/>
        <path d="M9 41h30" stroke="#ef4444" stroke-width="3.2" stroke-dasharray="10 3"/>
        <path d="M14 14l8 8M22 14l-8 8" stroke="#ef4444" stroke-width="2.8"/>
      `, 'dbd-health-svg');
    case 'hooked':
      return svg(`
        <path d="M24 4v25c0 5.8-4.5 10.5-10 10.5-4 0-6.5-2.8-6.5-6.2 0-2.5 1.8-4.8 4.4-5.4" stroke="currentColor" stroke-width="3.2" stroke-linecap="square"/>
        <path d="M10.5 25l4.8 2.8-4.8 3.6" fill="currentColor"/>
        <circle cx="31" cy="18" r="4.5" fill="currentColor"/>
        <path d="M26 24l10 2-2 15h-6l-2-17z" fill="currentColor" opacity="0.85"/>
        <path d="M37 6l-10 9M42 14l-9 5" stroke="#ef4444" stroke-width="2.4"/>
      `, 'dbd-health-svg');
    case 'sacrificed':
      return svg(`
        <path d="M24 7C16 7 11 12.4 11 20c0 4.5 2 8 4.8 10.3v7.2h16.4v-7.2C35 28 37 24.5 37 20c0-7.6-5-13-13-13z" fill="currentColor" opacity="0.55"/>
        <circle cx="19" cy="20" r="3" fill="#090708"/>
        <circle cx="29" cy="20" r="3" fill="#090708"/>
        <path d="M8 8l32 32M40 8L8 40" stroke="#dc2626" stroke-width="3.4" stroke-linecap="square"/>
      `, 'dbd-health-svg');
    case 'escaped':
      return svg(`
        <path d="M10 42V8h28v34" stroke="currentColor" stroke-width="2.6"/>
        <circle cx="24" cy="17" r="4.2" fill="currentColor"/>
        <path d="M24 22l5 6 5-2M24 22l-5 7-4 10M24 28l4 11" stroke="currentColor" stroke-width="3" stroke-linecap="square"/>
      `, 'dbd-health-svg');
  }
}

export function getKillerIcon(id: KillerId | 'random'): string {
  switch (id) {
    case 'trapper':
      // Iconic Serrated Bear Trap Jaws
      return svg(`
        <path d="M6 27c2-11 9.5-17 18-17s16 6 18 17H6z" stroke="currentColor" stroke-width="2.4" fill="currentColor" fill-opacity="0.14"/>
        <path d="M6 27l4-6 4 6 5-7 5 7 5-7 5 7 4-6 4 6" stroke="currentColor" stroke-width="2.4" stroke-linejoin="miter" fill="currentColor"/>
        <path d="M10 35h28" stroke="currentColor" stroke-width="3"/>
        <circle cx="24" cy="31" r="4.2" fill="#dc2626" stroke="currentColor" stroke-width="1.8"/>
      `, 'dbd-killer-svg');
    case 'wraith':
      // Iconic Skull Wailing Bell
      return svg(`
        <path d="M24 6v5" stroke="currentColor" stroke-width="3"/>
        <path d="M24 11c-8.5 0-13 6-13 15v8l-4 4h34l-4-4v-8c0-9-4.5-15-13-15z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="2.5"/>
        <circle cx="20" cy="23" r="2.5" fill="currentColor"/>
        <circle cx="28" cy="23" r="2.5" fill="currentColor"/>
        <path d="M21 38a3 3 0 006 0" fill="currentColor"/>
        <path d="M7 16c-2 4-2 9 0 13M41 16c2 4 2 9 0 13" stroke="#93c5fd" stroke-width="2" opacity="0.8"/>
      `, 'dbd-killer-svg');
    case 'huntress':
      // Iconic Blood-Notched Russian Hunting Hatchet
      return svg(`
        <path d="M13 40L32 10" stroke="currentColor" stroke-width="4" stroke-linecap="square"/>
        <path d="M28 11c6.5 1.5 11.5 6.5 13 13.5-5.5 2-11 1.5-15.5-1.5L28 11z" fill="currentColor" stroke="currentColor" stroke-width="2"/>
        <path d="M37 16l4 7.5" stroke="#dc2626" stroke-width="2.6"/>
        <path d="M21 15l5 3" stroke="currentColor" stroke-width="3"/>
      `, 'dbd-killer-svg');
    case 'hillbilly':
      // Iconic Roaring Chainsaw
      return svg(`
        <rect x="6" y="20" width="17" height="14" stroke="currentColor" stroke-width="2.4" fill="currentColor" fill-opacity="0.22"/>
        <path d="M10 20v-5h11v5" stroke="currentColor" stroke-width="2.4"/>
        <path d="M23 23h16c3 0 5 1.8 5 4s-2 4-5 4H23v-8z" stroke="currentColor" stroke-width="2.4" fill="currentColor" fill-opacity="0.16"/>
        <path d="M25 21l2 2 2-2 2 2 2-2 2 2 2-2 2 2M25 33l2-2 2 2 2-2 2 2 2-2 2 2 2-2" stroke="#f59e0b" stroke-width="1.8"/>
      `, 'dbd-killer-svg');
    case 'nurse':
      // Haunting Bone Saw + Spectral Blink Mist Rings
      return svg(`
        <path d="M10 38l9-9 4 4-9 9-4-4z" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="2.2"/>
        <path d="M19 29L37 11l4 4-18 18-4-4z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="2.3"/>
        <path d="M24 31l2-1 1 2 2-1 1 2 2-1 1 2 2-1 1 2 2-1" stroke="#dc2626" stroke-width="2.1"/>
        <circle cx="15" cy="15" r="6" stroke="#67e8f9" stroke-width="2" stroke-dasharray="4 3" opacity="0.9"/>
        <circle cx="15" cy="15" r="2.2" fill="#a5f3fc"/>
      `, 'dbd-killer-svg');
    case 'random':
      return svg(`
        <path d="M24 7l15 9v16l-15 9-15-9V16l15-9z" stroke="currentColor" stroke-width="2.2" fill="currentColor" fill-opacity="0.12"/>
        <path d="M19 19c0-3 2.2-5 5-5s5 2 5 4.8c0 2.5-2.2 3.8-4 5-1 .7-1.2 1.4-1.2 2.7" stroke="currentColor" stroke-width="2.8" stroke-linecap="square"/>
        <circle cx="23.8" cy="33" r="2.2" fill="#dc2626"/>
      `, 'dbd-killer-svg');
  }
}

export function getItemIcon(id: SurvivorItemId): string {
  switch (id) {
    case 'medkit':
      return svg(`
        <rect x="7" y="14" width="34" height="24" stroke="currentColor" stroke-width="2.5" fill="currentColor" fill-opacity="0.14"/>
        <path d="M17 14v-5h14v5" stroke="currentColor" stroke-width="2.5"/>
        <path d="M24 19v14M17 26h14" stroke="currentColor" stroke-width="4" stroke-linecap="square"/>
      `, 'dbd-item-svg');
    case 'flashlight':
      return svg(`
        <path d="M9 34l14-14 6 6-14 14-6-6z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="2.4"/>
        <path d="M23 20l5-7 7 7-7 5-5-5z" fill="currentColor"/>
        <path d="M32 9l8-4M36 14l9-1M37 20l7 3" stroke="#fde68a" stroke-width="2.2" stroke-linecap="square"/>
      `, 'dbd-item-svg');
    case 'toolbox':
      return svg(`
        <path d="M7 20h34v19H7V20z" stroke="currentColor" stroke-width="2.5" fill="currentColor" fill-opacity="0.16"/>
        <path d="M15 20l3-8h12l3 8" stroke="currentColor" stroke-width="2.4"/>
        <path d="M7 27h34" stroke="currentColor" stroke-width="2"/>
        <rect x="21" y="24" width="6" height="6" fill="currentColor"/>
      `, 'dbd-item-svg');
    case 'map':
      return svg(`
        <path d="M9 12l10-4 10 4 10-4v28l-10 4-10-4-10 4V12z" stroke="currentColor" stroke-width="2.4" fill="currentColor" fill-opacity="0.14"/>
        <path d="M19 8v28M29 12v28" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2"/>
        <path d="M14 23l4-4 6 5 8-6" stroke="#dc2626" stroke-width="2.4"/>
      `, 'dbd-item-svg');
    case 'key':
      return svg(`
        <circle cx="16" cy="24" r="8" stroke="currentColor" stroke-width="2.8" fill="currentColor" fill-opacity="0.15"/>
        <circle cx="16" cy="24" r="2.6" fill="currentColor"/>
        <path d="M24 24h18M34 24v7M40 24v6" stroke="currentColor" stroke-width="3" stroke-linecap="square"/>
      `, 'dbd-item-svg');
    case 'none':
      return svg(`
        <circle cx="24" cy="24" r="14" stroke="currentColor" stroke-width="2.2" opacity="0.5"/>
        <path d="M14 34L34 14" stroke="currentColor" stroke-width="2.6" opacity="0.65"/>
      `, 'dbd-item-svg');
  }
}

export function getPerkIcon(id: AnyPerkId): string {
  switch (id) {
    case 'sprint_burst':
      return svg(`
        <path d="M7 16h12M5 24h14M9 32h11" stroke="currentColor" stroke-width="2.2" opacity="0.65"/>
        <circle cx="31" cy="11" r="4.2" fill="currentColor"/>
        <path d="M29 16l-6 9 8 2-4 12M29 17l9 3M23 25l-7 8" stroke="currentColor" stroke-width="3.2" stroke-linecap="square"/>
      `, 'dbd-perk-svg');
    case 'kindred':
      return svg(`
        <path d="M8 22c4.5-7 10-10.5 16-10.5S35.5 15 40 22c-4.5 7-10 10.5-16 10.5S12.5 29 8 22z" stroke="currentColor" stroke-width="2.4" fill="currentColor" fill-opacity="0.14"/>
        <circle cx="24" cy="22" r="5" fill="currentColor"/>
        <circle cx="24" cy="22" r="2" fill="#090708"/>
        <path d="M24 33v8M16 37l8 4 8-4" stroke="currentColor" stroke-width="2.2"/>
      `, 'dbd-perk-svg');
    case 'windows_of_opportunity':
      return svg(`
        <rect x="9" y="9" width="30" height="30" stroke="currentColor" stroke-width="2.6" fill="currentColor" fill-opacity="0.12"/>
        <path d="M24 9v30M9 24h30" stroke="currentColor" stroke-width="2.4"/>
        <path d="M14 14l6 6M34 14l-5 5M15 34l5-5" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
      `, 'dbd-perk-svg');
    case 'bond':
      return svg(`
        <path d="M7 22l9-5 7 5-4 6-6-2-6 4v-8z" fill="currentColor" opacity="0.9"/>
        <path d="M41 26l-9 5-7-5 4-6 6 2 6-4v8z" fill="currentColor" opacity="0.9"/>
        <path d="M18 24h12" stroke="#090708" stroke-width="2"/>
        <circle cx="24" cy="11" r="3" stroke="currentColor" stroke-width="2"/>
        <circle cx="24" cy="37" r="3" stroke="currentColor" stroke-width="2"/>
      `, 'dbd-perk-svg');
    case 'lithe':
      return svg(`
        <path d="M7 33h34" stroke="currentColor" stroke-width="3"/>
        <circle cx="32" cy="12" r="3.8" fill="currentColor"/>
        <path d="M15 28l9-10 7 4 6-3M24 18l-2 11 9 8" stroke="currentColor" stroke-width="3" stroke-linecap="square"/>
        <path d="M8 18c5-4 10-5 15-4" stroke="currentColor" stroke-width="1.8" opacity="0.65"/>
      `, 'dbd-perk-svg');
    case 'dead_hard':
      return svg(`
        <path d="M24 7l15 6v12c0 9-6.2 14.5-15 17C15.2 39.5 9 34 9 25V13l15-6z" stroke="currentColor" stroke-width="2.4" fill="currentColor" fill-opacity="0.14"/>
        <path d="M16 25l5 5 11-12" stroke="currentColor" stroke-width="3.2" stroke-linecap="square"/>
        <path d="M12 11l24 26" stroke="#ef4444" stroke-width="2.2" opacity="0.85"/>
      `, 'dbd-perk-svg');
    case 'barbecue_and_chilli':
      return svg(`
        <path d="M24 6v24c0 5-3.8 8.5-8.5 8.5-3.5 0-6-2.5-6-5.8" stroke="currentColor" stroke-width="3"/>
        <path d="M31 11c5 5.5 8 10.5 8 16.5 0 5-3.8 8.5-8.2 8.5-4.4 0-7.8-3.5-7.8-8.2 0-3.2 1.6-6.2 4-8.8-.2 3 1 4.8 2.5 5.5 0-4.2.4-9 1.5-13.5z" fill="currentColor"/>
      `, 'dbd-perk-svg');
    case 'sloppy_butcher':
      return svg(`
        <path d="M12 37l10-10" stroke="currentColor" stroke-width="4.2" stroke-linecap="square"/>
        <path d="M19 24L33 10l8 8-14 14-8-8z" fill="currentColor"/>
        <circle cx="32" cy="17" r="2" fill="#090708"/>
        <path d="M35 30c1.8 3 3 5.2 3 7a3 3 0 11-6 0c0-1.8 1.2-4 3-7z" fill="#ef4444"/>
      `, 'dbd-perk-svg');
    case 'corrupt_intervention':
      return svg(`
        <rect x="14" y="19" width="20" height="17" stroke="currentColor" stroke-width="2.2" fill="currentColor" fill-opacity="0.15"/>
        <path d="M9 11l10 13-6 15M39 11L29 24l6 15M24 7v14" stroke="currentColor" stroke-width="3" stroke-linecap="square"/>
        <path d="M11 26l26-4" stroke="#ef4444" stroke-width="2.4"/>
      `, 'dbd-perk-svg');
    case 'jolt':
      return svg(`
        <path d="M27 6L13 26h10l-3 16 15-21H25l2-15z" fill="currentColor"/>
        <path d="M7 14l6 4M41 14l-6 4M8 34l5-3M40 34l-5-3" stroke="currentColor" stroke-width="2.2"/>
      `, 'dbd-perk-svg');
    case 'bitter_murmur':
      return svg(`
        <path d="M11 20c3-4.5 7.5-7 13-7s10 2.5 13 7c-3 4.5-7.5 7-13 7s-10-2.5-13-7z" stroke="currentColor" stroke-width="2.4"/>
        <circle cx="24" cy="20" r="3.6" fill="currentColor"/>
        <path d="M14 35c3.5-3.5 16.5-3.5 20 0M18 39c2.5-2 9.5-2 12 0" stroke="currentColor" stroke-width="2.4"/>
      `, 'dbd-perk-svg');
  }
}

export function getScoreCategoryIcon(cat: AnyScoreCategory): string {
  switch (cat) {
    case 'objectives':
      return DBD_MENU_ICONS.generator;
    case 'survival':
      return getPerkIcon('dead_hard');
    case 'altruism':
      return getPerkIcon('bond');
    case 'boldness':
      return getPerkIcon('jolt');
    case 'brutality':
      return getPerkIcon('sloppy_butcher');
    case 'deviousness':
      return getKillerIcon('trapper');
    case 'hunter':
      return getPerkIcon('kindred');
    case 'sacrifice':
      return DBD_MENU_ICONS.hook;
  }
}

export function getStatusEffectIcon(kind: 'exhausted' | 'mangled' | 'endurance' | 'bloodlust'): string {
  switch (kind) {
    case 'exhausted':
      return svg(`
        <path d="M24 39S9 29.5 9 18.5C9 12.5 13.5 9 18.5 9c2.8 0 4.6 1.5 5.5 3.5C24.9 10.5 26.7 9 29.5 9 34.5 9 39 12.5 39 18.5 39 29.5 24 39 24 39z" stroke="currentColor" stroke-width="2.4" fill="currentColor" fill-opacity="0.16"/>
        <path d="M26 14l-5 10h6l-4 11" stroke="currentColor" stroke-width="2.6"/>
      `, 'dbd-status-svg');
    case 'mangled':
      return svg(`
        <path d="M24 8c5.5 9 11 15 11 22a11 11 0 11-22 0c0-7 5.5-13 11-22z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="2.6"/>
        <path d="M16 24l16 8M32 24l-16 8" stroke="#ef4444" stroke-width="2.6"/>
      `, 'dbd-status-svg');
    case 'endurance':
      return svg(`
        <path d="M24 7l14 6v12c0 8.5-5.8 14-14 16.5C15.8 39 10 33.5 10 25V13l14-6z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="2.6"/>
        <path d="M24 14v18M17 22h14" stroke="currentColor" stroke-width="3"/>
      `, 'dbd-status-svg');
    case 'bloodlust':
      return svg(`
        <path d="M10 15l8 7 6-11 6 11 8-7-4 21H14l-4-21z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="2.4"/>
        <path d="M18 29l3 5 3-5 3 5 3-5" stroke="#ef4444" stroke-width="2.4"/>
      `, 'dbd-status-svg');
  }
}

export function renderGradeCrestSvg(grade: GradeInfo): string {
  const tierColors: Record<GradeInfo['tierName'], { bg: string; rim: string; glow: string }> = {
    Ash: { bg: '#232022', rim: '#8f8985', glow: 'rgba(143,137,133,0.35)' },
    Bronze: { bg: '#2e1b13', rim: '#c47b47', glow: 'rgba(196,123,71,0.45)' },
    Silver: { bg: '#20262e', rim: '#cfd8e3', glow: 'rgba(207,216,227,0.45)' },
    Gold: { bg: '#30240c', rim: '#eab308', glow: 'rgba(234,179,8,0.5)' },
    Crimson: { bg: '#360b1c', rim: '#f43f5e', glow: 'rgba(244,63,94,0.65)' },
  };
  const c = tierColors[grade.tierName];
  return `
    <svg viewBox="0 0 44 48" class="dbd-grade-crest-svg" style="filter:drop-shadow(0 0 8px ${c.glow})" aria-hidden="true">
      <path d="M22 3L40 10v16c0 10.5-7.5 16.5-18 20C11.5 42.5 4 36.5 4 26V10L22 3z" fill="${c.bg}" stroke="${c.rim}" stroke-width="2.4"/>
      <path d="M22 7.5L36 13v12.5c0 8.2-5.6 13.2-14 16-8.4-2.8-14-7.8-14-16V13l14-5.5z" fill="none" stroke="${c.rim}" stroke-width="1" opacity="0.45"/>
      <text x="22" y="29" text-anchor="middle" fill="#f5eee6" font-family="Cinzel, Oswald, serif" font-weight="800" font-size="14">${grade.roman}</text>
    </svg>
  `;
}

/**
 * Raw inner SVG path/shapes for placing inside Bloodweb <svg> nodes (centered at 0,0)
 */
export function getBloodwebNodeSvgInner(kind: 'hub' | 'perk' | 'item' | 'offering', perkId?: AnyPerkId, itemId?: SurvivorItemId, consumed?: boolean): string {
  if (consumed) {
    return `
      <g class="bw-svg-glyph consumed" transform="translate(-14,-14) scale(0.58)">
        <path d="M24 24L6 6M24 24L42 6M24 24L4 24M24 24L44 24M24 24L6 42M24 24L42 42" stroke="#b91c1c" stroke-width="3.2" stroke-linecap="square"/>
        <circle cx="24" cy="24" r="5" fill="#090304" stroke="#ef4444" stroke-width="2.2"/>
      </g>
    `;
  }
  if (kind === 'hub') {
    return `
      <g class="bw-svg-glyph hub" transform="translate(-16,-16) scale(0.67)">
        <path d="M10 9l1.2 30M18 7l.8 33M26.5 8l-.4 32M35 10l-1 29" stroke="#f5eee6" stroke-width="3.6" stroke-linecap="round"/>
        <path d="M5 20l38 11" stroke="#ef4444" stroke-width="4.2" stroke-linecap="round"/>
      </g>
    `;
  }
  if (kind === 'perk' && perkId) {
    const inner = getPerkIcon(perkId)
      .replace(/^<svg[^>]*>/, '')
      .replace(/<\/svg>$/, '');
    return `<g class="bw-svg-glyph perk" transform="translate(-13,-13) scale(0.54)">${inner}</g>`;
  }
  if (kind === 'item' && itemId) {
    const inner = getItemIcon(itemId)
      .replace(/^<svg[^>]*>/, '')
      .replace(/<\/svg>$/, '');
    return `<g class="bw-svg-glyph item" transform="translate(-13,-13) scale(0.54)">${inner}</g>`;
  }
  // Offering hex glyph (blood ritual flame / skull)
  return `
    <g class="bw-svg-glyph offering" transform="translate(-12,-12) scale(0.5)">
      <path d="M24 6L41 38H7L24 6z" fill="#dc2626" fill-opacity="0.45" stroke="#f5eee6" stroke-width="2.6"/>
      <circle cx="24" cy="27" r="4.5" fill="#f5eee6"/>
    </g>
  `;
}
