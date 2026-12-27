import assert from 'node:assert/strict';
import test from 'node:test';
import { KillerBotAI } from '../src/ai/BotControllers';
import { NavigationGrid } from '../src/ai/NavigationGrid';
import { DEFAULT_LOADOUT } from '../src/perks/PerksData';
import type { ServerToClientMessage } from '../src/net/NetProtocol';
import { generateBloodwebGraph, OUTFIT_BY_ID, ProgressionManager } from '../src/progression/ProgressionManager';
import * as THREE from 'three';
import { buildHeadlessMacMillanMap, buildHeadlessMap } from '../server/src/HeadlessMap';
import {
  computeBlinkChargeDistance,
  computeValidatedBlinkLanding,
  NURSE_BLINK_CONFIG,
} from '../src/game/NurseBlinkSystem';
import {
  HILLBILLY_POWER_CONFIG,
  HUNTRESS_POWER_CONFIG,
  TRAPPER_POWER_CONFIG,
  WRAITH_POWER_CONFIG,
} from '../src/killers/KillerPowerConfig';
import { KILLER_BY_ID } from '../src/killers/KillersData';
import { CollisionWorld } from '../src/world/CollisionWorld';
import { evaluateFairLoopMetrics, evaluateThreeGenSpread } from '../src/world/DynamicMapSpawner';
import { getDynamicMapLayout, MAPS_LIST } from '../src/world/MapLayoutData';
import { type ConnectedClient, RoomManager } from '../server/src/RoomManager';
import { ServerTrialSimulation, type SimParticipantSpec } from '../server/src/ServerTrialSimulation';

function makeMockClient(
  id: string,
  name: string,
  reconnectToken?: string,
): { client: ConnectedClient; sent: ServerToClientMessage[] } {
  const sent: ServerToClientMessage[] = [];
  const client: ConnectedClient = {
    id,
    reconnectToken: reconnectToken ?? `tok_${id}`,
    name,
    roomCode: null,
    send: (msg) => sent.push(msg),
    lastChatMs: 0,
  };
  return { client, sent };
}

function makeSim(opts?: {
  killerId?: 'trapper' | 'wraith' | 'huntress' | 'hillbilly' | 'nurse';
  killerPerks?: SimParticipantSpec['perks'];
  survivorPerks?: SimParticipantSpec['perks'];
  onFinished?: (payloads: Map<string, unknown>) => void;
}): ServerTrialSimulation {
  const killerId = opts?.killerId ?? 'trapper';
  const survivors: SimParticipantSpec[] = [0, 1, 2, 3].map((i) => ({
    actorId: `surv_${i + 1}`,
    name: i === 0 ? 'HumanSurv' : `BotSurv${i + 1}`,
    role: 'survivor',
    killerId,
    isBot: i !== 0,
    clientId: i === 0 ? 'cli_surv' : null,
    survivorItem: 'medkit',
    perks: i === 0 ? (opts?.survivorPerks ?? ['sprint_burst', 'lithe', 'dead_hard', 'kindred']) : [],
    perkTiers: { sprint_burst: 3, lithe: 3, dead_hard: 3, kindred: 3 },
    jacketColor: 0x3b5370,
  }));

  const killer: SimParticipantSpec = {
    actorId: 'killer_1',
    name: 'HumanKiller',
    role: 'killer',
    killerId,
    isBot: false,
    clientId: 'cli_killer',
    survivorItem: 'none',
    perks: opts?.killerPerks ?? ['barbecue_and_chilli', 'sloppy_butcher', 'jolt'],
    perkTiers: { barbecue_and_chilli: 3, sloppy_butcher: 3, jolt: 3 },
    jacketColor: 0x2a231e,
  };

  return new ServerTrialSimulation(
    {
      matchId: 'test_match_1',
      roomCode: 'TEST01',
      difficulty: 'normal',
      genRepairSeconds: 60,
      killerId,
      survivors,
      killer,
    },
    (payloads) => opts?.onFinished?.(payloads),
  );
}

test('RoomManager: malformed packets, self-rejoin, live rename, and summary join block', () => {
  const rm = new RoomManager();
  const host = makeMockClient('c1', 'HostOne');
  const guest = makeMockClient('c2', 'GuestTwo');
  rm.registerClient(host.client);
  rm.registerClient(guest.client);

  // Create room
  rm.handleMessage(host.client, {
    type: 'create_room',
    playerName: 'HostOne',
    settings: { difficulty: 'normal', genRepairSeconds: 60, botBackfill: true, isPublic: true },
    loadout: DEFAULT_LOADOUT,
    perkTiers: {},
    preferredRole: 'survivor',
  });
  const roomCode = host.client.roomCode!;
  assert.ok(roomCode && roomCode.length === 6);

  // Self-rejoin must NOT orphan/delete the room!
  rm.handleMessage(host.client, {
    type: 'join_room',
    roomCode,
    playerName: 'HostOne',
    loadout: DEFAULT_LOADOUT,
    perkTiers: {},
  });
  assert.equal(host.client.roomCode, roomCode);
  assert.equal(rm.getStats().rooms, 1);

  // Live rename via hello updates room member name
  rm.handleMessage(host.client, { type: 'hello', playerName: 'RenamedHost' });
  const lastRoomMsg = [...host.sent].reverse().find((m) => m.type === 'room_state');
  assert.ok(lastRoomMsg && lastRoomMsg.type === 'room_state');
  assert.equal(lastRoomMsg.room.survivorSlots[0].playerName, 'RenamedHost');

  // Invalid select_slot role and malformed input/ping must never throw
  assert.doesNotThrow(() => {
    rm.handleMessage(host.client, { type: 'select_slot', role: 'invalid_role' as 'survivor' });
    rm.handleMessage(host.client, { type: 'ping', clientTime: Number.NaN });
    rm.handleMessage(host.client, { type: 'input', input: null as never });
  });

  // Start match -> finish match via direct simulation end -> must NOT crash tickRoom when room.sim becomes null!
  rm.handleMessage(host.client, { type: 'start_match' });
  assert.equal(rm.getStats().activeMatches, 1);

  // Access internal room for deterministic end-of-match tick regression test (previously crashed with TypeError on room.sim.finished!)
  const internalRooms = (rm as unknown as { rooms: Map<string, { sim: ServerTrialSimulation | null; phase: string; snapshotAccumSec: number }> }).rooms;
  const room = internalRooms.get(roomCode)!;
  assert.ok(room.sim);
  for (const s of room.sim.survivors) {
    s.health = 'escaped';
  }
  room.snapshotAccumSec = 0; // Forces the exact branch where room.sim.finished used to throw TypeError!
  assert.doesNotThrow(() => {
    (rm as unknown as { tickRoom: (r: unknown) => void }).tickRoom(room);
  });
  assert.equal(room.phase, 'summary');
  assert.equal(room.sim, null);

  // Guest trying to join during 'summary' phase must be rejected (no soft-lock!)
  rm.handleMessage(guest.client, {
    type: 'join_room',
    roomCode,
    playerName: 'GuestTwo',
    loadout: DEFAULT_LOADOUT,
    perkTiers: {},
  });
  assert.equal(guest.client.roomCode, null);
  assert.ok(guest.sent.some((m) => m.type === 'error' && m.code === 'ROOM_SUMMARY'));

  rm.dispose();
});

test('ServerTrialSimulation: anti-wallhack strips opponent locker, perks & ammo counts', () => {
  const sim = makeSim({ killerId: 'huntress' });
  const surv = sim.survivors[0];
  const mapLockers = (sim as unknown as { map: { lockers: Array<{ id: string; state: string; occupantId: string | null }> } }).map.lockers;
  const locker = mapLockers[0];
  locker.state = 'occupied';
  locker.occupantId = surv.id;
  surv.insideLockerId = locker.id;
  surv.position.set(12, 0, -8);

  const killerScoped = sim.buildScopedSnapshotForClient('cli_killer')!;
  const survSeenByKiller = killerScoped.snapshot.actors.find((a) => a.id === surv.id)!;
  assert.equal(survSeenByKiller.insideLockerId, 'hidden');
  assert.equal(survSeenByKiller.y, -50);
  assert.deepEqual(survSeenByKiller.perks, []);
  assert.ok(killerScoped.snapshot.lockers.every((l) => l.occupantId === null && l.state === 'empty'));

  const survScoped = sim.buildScopedSnapshotForClient('cli_surv')!;
  const killerSeenBySurv = survScoped.snapshot.actors.find((a) => a.id === 'killer_1')!;
  assert.equal(killerSeenBySurv.hatchets, 0);
  assert.deepEqual(killerSeenBySurv.perks, []);
});

test('ServerTrialSimulation: Skill Check cancel applies -8% regression and Dying-ally heal check modifies recoverProgress', () => {
  const sim = makeSim();
  const surv = sim.survivors[0];
  const mapGens = (sim as unknown as { map: { generators: Array<{ id: string; progress: number; state: string; position: { x: number; z: number } }> } }).map.generators;
  const gen = mapGens[0];
  gen.state = 'incomplete';
  gen.progress = 0.5;

  // Position survivor next to gen and simulate repairing on tick 1
  surv.position.set(gen.position.x + 1.0, 0, gen.position.z);
  sim.receiveInput('cli_surv', {
    seq: 1, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
    sprint: false, crouch: false, interact: true, secondary: false, useItem: false, attack: false,
  });
  sim.step(0.033);
  assert.equal(surv.repairingGenId, gen.id);

  // Force an active generator Skill Check, then let go of interact on tick 2 -> MUST miss & regress gen!
  const sc = surv.skillCheck as unknown as { active: boolean; kind: string; needleDeg: number };
  sc.active = true;
  sc.kind = 'generator';
  sc.needleDeg = 40;
  const progressBeforeCancel = gen.progress;

  sim.receiveInput('cli_surv', {
    seq: 2, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
    sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
  });
  sim.step(0.033);
  assert.ok(gen.progress < progressBeforeCancel - 0.07, `Expected >=7% gen regression on cancel, got ${progressBeforeCancel} -> ${gen.progress}`);

  // Dying-ally heal Skill Check modifies recoverProgress (not healProgress)
  const ally = sim.survivors[1];
  ally.health = 'dying';
  ally.recoverProgress = 0.4;
  ally.healProgress = 0;
  surv.healingTargetId = ally.id;
  (sim as unknown as { handleSkillCheckOutcome: (a: unknown, k: 'heal', o: 'great') => void }).handleSkillCheckOutcome(surv, 'heal', 'great');
  assert.ok(ally.recoverProgress > 0.45);
  assert.equal(ally.healProgress, 0);
});

test('ServerTrialSimulation: Sloppy Butcher Hemorrhage, BBQ Stage 3, Wraith Cloak guard, Hillbilly 144Hz Bump & Dying Exit Gate', () => {
  // 1. Sloppy Butcher Hemorrhage does NOT drain while being healed, DOES drain when idle
  const sim = makeSim();
  const surv = sim.survivors[0];
  const ally = sim.survivors[1];
  ally.health = 'injured';
  ally.mangledTimer = 40;
  ally.healProgress = 0.5;
  ally.position.set(0, 0, 0);
  surv.position.set(0.8, 0, 0);
  sim.receiveInput('cli_surv', {
    seq: 1, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
    sprint: false, crouch: false, interact: true, secondary: false, useItem: false, attack: false,
  });
  sim.step(0.05);
  assert.ok(ally.healProgress > 0.5, 'Healing progress must advance while actively healing under Mangled/Hemorrhage');

  const progressAfterHeal = ally.healProgress;
  sim.receiveInput('cli_surv', {
    seq: 2, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
    sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
  });
  sim.step(0.05);
  assert.ok(ally.healProgress < progressAfterHeal, 'Hemorrhage should regress healProgress once healing stops');

  // 2. Barbecue & Chilli triggers even on Stage 3 (death) hooks!
  const mapHooks = (sim as unknown as { map: { hooks: Array<{ id: string; state: string; hookPoint: { x: number; z: number }; position: { x: number; z: number }; rotationY: number }> } }).map.hooks;
  const hook = mapHooks[0];
  surv.hookStages = 2; // Next hook is Stage 3!
  // Put ally > 28m away from hook
  ally.position.set(hook.position.x + 35, 0, hook.position.z);
  (sim as unknown as { placeSurvivorOnHook: (s: unknown, h: unknown) => void }).placeSurvivorOnHook(surv, hook);
  assert.ok((sim as unknown as { bbqAuraTimer: number }).bbqAuraTimer > 0, 'BBQ & Chilli must trigger on 3rd Hook!');

  // 3. Dying (crawling) Survivor can escape through an Open Exit Gate!
  const simGate = makeSim();
  const crawler = simGate.survivors[0];
  const mapGates = (simGate as unknown as { map: { exitGates: Array<{ state: string; mesh: { position: { x: number; z: number } } }> } }).map.exitGates;
  const gate = mapGates[0];
  (simGate as unknown as { gatesPowered: boolean }).gatesPowered = true;
  gate.state = 'open';
  crawler.health = 'dying';
  crawler.position.set(gate.mesh.position.x, 0, gate.mesh.position.z);
  simGate.receiveInput('cli_surv', {
    seq: 1, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
    sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
  });
  simGate.step(0.033);
  assert.equal(crawler.health, 'escaped', 'Crawling survivor must be able to escape through an open Exit Gate');

  // 4. Wraith Cloaked interaction guard blocks picking up downed survivors while cloaked
  const simWraith = makeSim({ killerId: 'wraith' });
  simWraith.killer.isCloaked = true;
  const downed = simWraith.survivors[0];
  downed.health = 'dying';
  downed.position.set(simWraith.killer.position.x + 0.8, 0, simWraith.killer.position.z);
  const acted = (simWraith as unknown as { tryKillerContextAction: (k: unknown) => boolean }).tryKillerContextAction(simWraith.killer);
  assert.equal(acted, false, 'Cloaked Wraith must not pick up downed survivors while invisible');

  // 5. Hillbilly Wall Bump works at 144Hz (dt = 1/144)
  const simBilly = makeSim({ killerId: 'hillbilly' });
  simBilly.killer.chainsawSprinting = true;
  simBilly.killer.chainsawYaw = 0; // +Z directly into outer perimeter wall
  simBilly.killer.position.set(0, 0, 41.55);
  simBilly.receiveInput('cli_killer', {
    seq: 1, yaw: Math.PI, pitch: 0, moveForward: 0, moveRight: 0,
    sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: false,
  });
  simBilly.step(1 / 144);
  assert.ok(simBilly.killer.chainsawBumpTimer > 0, 'Hillbilly must trigger Wall Bump even at 144 FPS!');
});

test('ProgressionManager: Bloodweb caps perks per level and resolves item consumption/extraction', () => {
  const graphLv1 = generateBloodwebGraph('survivor', 1, {
    sprint_burst: 1, kindred: 1, windows_of_opportunity: 1, bond: 1, lithe: 1, dead_hard: 1,
    barbecue_and_chilli: 1, sloppy_butcher: 1, corrupt_intervention: 1, jolt: 1, bitter_murmur: 1,
  });
  const perkNodesLv1 = graphLv1.nodes.filter((n) => n.kind === 'perk');
  assert.ok(perkNodesLv1.length <= 2, `Expected <=2 perks on Lv1 Bloodweb, got ${perkNodesLv1.length}`);

  const pm = new ProgressionManager();
  const startMedkits = pm.getItemStock('medkit');
  const startKeys = pm.getItemStock('key');

  // Escaped with brought item intact -> stock unchanged
  pm.resolveMatchItemInventory({ broughtItem: 'medkit', finalItem: 'medkit', escaped: true, depleted: false });
  assert.equal(pm.getItemStock('medkit'), startMedkits);

  // Sacrificed with brought item -> consumes 1
  pm.resolveMatchItemInventory({ broughtItem: 'medkit', finalItem: 'medkit', escaped: false, depleted: false });
  assert.equal(pm.getItemStock('medkit'), startMedkits - 1);

  // Escaped with a Skeleton Key looted from a chest -> adds +1 key to inventory!
  pm.resolveMatchItemInventory({ broughtItem: 'none', finalItem: 'key', escaped: true, depleted: false });
  assert.equal(pm.getItemStock('key'), startKeys + 1);
});

test('KillerBotAI: Trapper continues placing trap at 120 FPS and Blinded Killer does not aimbot lunge', () => {
  const built = buildHeadlessMacMillanMap();
  const nav = new NavigationGrid(built.collision);
  const sim = makeSim({ killerId: 'trapper' });
  const bot = new KillerBotAI();

  // Trapper mid-place after 1 frame at 120 FPS (progress ~0.0052) must keep holding useItem!
  sim.killer.trapsCarried = 2;
  sim.killer.trapPlaceProgress = 0.0052;
  for (const s of sim.survivors) s.position.set(-40, 0, -40);
  sim.killer.position.set(35, 0, 35);

  const ctx = {
    map: built.map,
    collision: built.collision,
    nav,
    survivors: sim.survivors as unknown as never[],
    killer: sim.killer as unknown as never,
    gensCompleted: 0,
    gatesPowered: false,
    openHatch: null,
    egcActive: false,
    trackingHints: [],
    difficulty: 'normal' as const,
    assignedRescuerId: null,
    bearTraps: [],
  };

  const trapIntent = bot.update(1 / 120, sim.killer as unknown as never, ctx);
  assert.equal(trapIntent.useItem, true, 'Trapper Bot must continue placing trap at 120 FPS');

  // Blinded Killer Bot must NOT lunge even when Survivor stands right in front
  sim.killer.trapPlaceProgress = 0;
  sim.killer.blindTimer = 1.8;
  sim.survivors[0].position.set(sim.killer.position.x + 1.0, 0, sim.killer.position.z);
  const blindIntent = bot.update(1 / 60, sim.killer as unknown as never, ctx);
  assert.equal(blindIntent.attack, false, 'Blinded Killer Bot must not aimbot melee lunge');
});

test('ProgressionManager: Shards Shop (3D outfits, BP bundle, Shrine upgrade) and Match History', () => {
  const pm = new ProgressionManager();
  assert.equal(pm.getProfile().iridescentShards, 250);

  // Fresh player with 250 Shards cannot buy 600-Shard legendary outfit yet
  const tooEarly = pm.unlockOrEquipOutfit('entity_void');
  assert.equal(tooEarly.ok, false);

  // 1. Record match history entry & earn Shards through legitimate progression APIs
  const reward = pm.recordTrialCompletion({
    role: 'survivor',
    categoryTotals: { objectives: 3200, survival: 5000, altruism: 1500, boldness: 1200 },
    escaped: true,
    sacrificedCount: 1,
    gensCompleted: 5,
    totalHooks: 3,
    mode: 'online',
    killerId: 'huntress',
    isVictory: true,
    outcomeTitleTh: 'หลบหนีสำเร็จ',
    escapedCount: 3,
  });
  assert.ok(reward.shardsEarned > 0);
  const history = pm.getProfile().matchHistory;
  assert.equal(history.length, 1);
  assert.equal(history[0].mode, 'online');
  assert.equal(history[0].killerId, 'huntress');
  assert.equal(history[0].isVictory, true);
  assert.equal(history[0].escapedCount, 3);
  assert.equal(history[0].totalBpEarned, reward.totalBpEarned);

  // Earn extra Shards via Tutorial drills (+100 Shards each, +600 total)
  for (let i = 1; i <= 6; i++) {
    pm.grantTutorialReward(`drill_test_${i}`, 1000);
  }
  const shardsBeforeShop = pm.getProfile().iridescentShards;
  const bpBeforeShop = pm.getProfile().bloodpoints;
  assert.ok(shardsBeforeShop >= 900);

  // 2. Unlock & equip 3D Survivor outfit (crimson_leather = 200 Shards)
  const buyOutfit = pm.unlockOrEquipOutfit('crimson_leather');
  assert.equal(buyOutfit.ok, true);
  assert.equal(buyOutfit.purchased, true);
  assert.equal(pm.getProfile().equippedOutfit, 'crimson_leather');
  assert.equal(pm.getEquippedOutfitColor(), OUTFIT_BY_ID.crimson_leather.colorHex);
  assert.equal(pm.getProfile().iridescentShards, shardsBeforeShop - OUTFIT_BY_ID.crimson_leather.shardCost);

  // Re-equipping an already-owned outfit must be free
  const shardsAfterUnlock = pm.getProfile().iridescentShards;
  const reEquip = pm.unlockOrEquipOutfit('crimson_leather');
  assert.equal(reEquip.ok, true);
  assert.equal(reEquip.purchased, false);
  assert.equal(pm.getProfile().iridescentShards, shardsAfterUnlock);

  // 3. Exchange 250 Shards -> +15,000 BP
  const bpSwap = pm.exchangeShardsForBp(250, 15000);
  assert.equal(bpSwap.ok, true);
  assert.equal(pm.getProfile().bloodpoints, bpBeforeShop + 15000);
  assert.equal(pm.getProfile().iridescentShards, shardsAfterUnlock - 250);

  // 4. Shrine of Secrets Perk +1 Tier (400 Shards)
  const tiersBefore = Object.values(pm.getProfile().perkTiers).reduce((a, b) => a + b, 0);
  const shrine = pm.purchaseShrinePerkUpgrade(400);
  assert.equal(shrine.ok, true);
  const tiersAfter = Object.values(pm.getProfile().perkTiers).reduce((a, b) => a + b, 0);
  assert.equal(tiersAfter, tiersBefore + 1);

  // 5. Reject outfit purchase when remaining Shards < 600 (entity_void)
  assert.ok(pm.getProfile().iridescentShards < OUTFIT_BY_ID.entity_void.shardCost);
  const tooExpensive = pm.unlockOrEquipOutfit('entity_void');
  assert.equal(tooExpensive.ok, false);
});

test('RoomManager: Host kick_member removes guest and blocks non-Host kicks', () => {
  const rm = new RoomManager();
  const host = makeMockClient('h1', 'HostLeader');
  const guest = makeMockClient('g1', 'GuestPlayer');
  rm.registerClient(host.client);
  rm.registerClient(guest.client);

  rm.handleMessage(host.client, {
    type: 'create_room',
    playerName: 'HostLeader',
    settings: { difficulty: 'normal', genRepairSeconds: 60, botBackfill: true, isPublic: true },
    loadout: DEFAULT_LOADOUT,
    perkTiers: {},
    preferredRole: 'survivor',
  });
  const roomCode = host.client.roomCode!;
  rm.handleMessage(guest.client, {
    type: 'join_room',
    roomCode,
    playerName: 'GuestPlayer',
    loadout: DEFAULT_LOADOUT,
    perkTiers: {},
  });
  assert.equal(guest.client.roomCode, roomCode);

  // Non-host attempting to kick host must fail
  rm.handleMessage(guest.client, { type: 'kick_member', targetClientId: 'h1' });
  assert.equal(host.client.roomCode, roomCode);
  assert.ok(guest.sent.some((m) => m.type === 'error' && m.code === 'NOT_HOST'));

  // Host kicking guest succeeds and sends kicked + room_left
  rm.handleMessage(host.client, { type: 'kick_member', targetClientId: 'g1' });
  assert.equal(guest.client.roomCode, null);
  assert.ok(guest.sent.some((m) => m.type === 'kicked'));
  assert.ok(guest.sent.some((m) => m.type === 'room_left'));
  const latestRoom = [...host.sent].reverse().find((m) => m.type === 'room_state');
  assert.ok(latestRoom && latestRoom.type === 'room_state');
  assert.equal(latestRoom.room.humanCount, 1);

  rm.dispose();
});

test('RoomManager & ServerTrialSimulation: 25s disconnect grace & auto-reconnect reclaims actor from bot', () => {
  const rm = new RoomManager();
  const host = makeMockClient('c_orig', 'ReconnectHero', 'tok_secret_reclaim');
  rm.registerClient(host.client);

  rm.handleMessage(host.client, {
    type: 'create_room',
    playerName: 'ReconnectHero',
    settings: { difficulty: 'normal', genRepairSeconds: 60, botBackfill: true, isPublic: false },
    loadout: DEFAULT_LOADOUT,
    perkTiers: {},
    preferredRole: 'survivor',
  });
  const roomCode = host.client.roomCode!;
  rm.handleMessage(host.client, { type: 'start_match' });

  const internalRooms = (rm as unknown as { rooms: Map<string, { sim: ServerTrialSimulation | null; hostClientId: string }> }).rooms;
  const room = internalRooms.get(roomCode)!;
  assert.ok(room.sim);
  const surv1 = room.sim.survivors[0];
  assert.equal(surv1.isBot, false);
  assert.equal(surv1.ownerClientId, 'c_orig');

  // Unexpected disconnect -> room stays alive during 25s grace window & bot takes over surv_1
  rm.unregisterClient('c_orig');
  assert.equal(rm.getStats().rooms, 1);
  assert.equal(rm.getStats().activeMatches, 1);
  assert.equal(surv1.isBot, true);
  assert.equal(surv1.ownerClientId, null);

  // Bot ticks simulation cleanly while human is reconnecting
  assert.doesNotThrow(() => {
    room.sim!.step(0.033);
    room.sim!.step(0.033);
  });

  // Human reconnects on a brand-new WebSocket client using previous reconnectToken
  const rejoined = makeMockClient('c_rejoined', 'ReconnectHero', 'tok_next_session');
  rm.registerClient(rejoined.client);
  rm.handleMessage(rejoined.client, {
    type: 'reconnect',
    token: 'tok_secret_reclaim',
    playerName: 'ReconnectHero',
  });

  assert.equal(rejoined.client.roomCode, roomCode);
  assert.equal(room.hostClientId, 'c_rejoined');
  assert.equal(surv1.isBot, false);
  assert.equal(surv1.ownerClientId, 'c_rejoined');
  assert.ok(
    rejoined.sent.some((m) => m.type === 'match_start' && m.payload.localActorId === surv1.id),
    'Reconnecting client must receive match_start bound to reclaimed actor',
  );
  assert.ok(
    rejoined.sent.some((m) => m.type === 'state_snapshot'),
    'Reconnecting client must receive immediate state_snapshot',
  );

  // Replaying an already-used token must be rejected
  const intruder = makeMockClient('c_replay', 'ReplayBot', 'tok_other');
  rm.registerClient(intruder.client);
  rm.handleMessage(intruder.client, {
    type: 'reconnect',
    token: 'tok_secret_reclaim',
    playerName: 'ReplayBot',
  });
  assert.equal(intruder.client.roomCode, null);
  assert.ok(intruder.sent.some((m) => m.type === 'error' && m.code === 'RECONNECT_EXPIRED'));

  rm.dispose();
});

test('Multi-Map Integrity: all 3 maps have reachable generators/gates, clear spawns, side-gate escape & online sync', () => {
  for (const layout of MAPS_LIST) {
    const built = buildHeadlessMap(layout.id);
    const nav = new NavigationGrid(built.collision);

    assert.equal(built.map.id, layout.id);
    assert.equal(built.map.generators.length, 7, `${layout.id} must have 7 generators`);
    assert.equal(built.map.hooks.length, 9, `${layout.id} must have 9 hooks`);
    assert.equal(built.map.pallets.length, 13, `${layout.id} must have 13 fair-budget pallets (12-16 range)`);
    assert.equal(built.map.windows.length, 7, `${layout.id} must have 7 windows`);
    assert.equal(built.map.exitGates.length, 2, `${layout.id} must have 2 exit gates`);

    // Every Survivor & Killer spawn must not be inside a solid collider
    assert.equal(
      built.collision.isPointBlocked(built.map.killerSpawn.x, built.map.killerSpawn.z, 0.44),
      false,
      `${layout.id} killerSpawn is blocked`,
    );
    for (let i = 0; i < built.map.survivorSpawns.length; i++) {
      const sp = built.map.survivorSpawns[i];
      assert.equal(
        built.collision.isPointBlocked(sp.x, sp.z, 0.36),
        false,
        `${layout.id} survivorSpawn[${i}] (${sp.x},${sp.z}) is blocked`,
      );
    }

    // A* NavigationGrid must route from killerSpawn to every generator & exit gate switch
    for (const gen of built.map.generators) {
      const slot = nav.snapToWalkable(gen.repairSlots[0].x, gen.repairSlots[0].z, true);
      const path = nav.findPath(built.map.killerSpawn.x, built.map.killerSpawn.z, slot.x, slot.z);
      assert.ok(path.length > 0, `${layout.id} cannot path to ${gen.id}`);
    }
    for (const gate of built.map.exitGates) {
      const sw = nav.snapToWalkable(gate.switchPosition.x, gate.switchPosition.z, true);
      const path = nav.findPath(built.map.killerSpawn.x, built.map.killerSpawn.z, sw.x, sw.z);
      assert.ok(path.length > 0, `${layout.id} cannot path to ${gate.id}`);
    }
  }

  // Side Exit Gate (West/East) escape test on blood_asylum + online RoomManager mapId sync
  const rm = new RoomManager();
  const host = makeMockClient('map_host', 'MapTester');
  rm.registerClient(host.client);
  rm.handleMessage(host.client, {
    type: 'create_room',
    playerName: 'MapTester',
    settings: { difficulty: 'normal', genRepairSeconds: 60, botBackfill: true, isPublic: true, mapId: 'blood_asylum' },
    loadout: DEFAULT_LOADOUT,
    perkTiers: {},
    preferredRole: 'survivor',
  });
  rm.handleMessage(host.client, { type: 'start_match' });
  const startMsg = host.sent.find((m) => m.type === 'match_start');
  assert.ok(startMsg && startMsg.type === 'match_start');
  assert.equal(startMsg.payload.mapId, 'blood_asylum');
  assert.ok(typeof startMsg.payload.mapSeed === 'number' && startMsg.payload.mapSeed > 0, 'match_start must include deterministic mapSeed');

  // Verify escaping through West side exit gate on blood_asylum works!
  const internalRooms = (rm as unknown as { rooms: Map<string, { sim: ServerTrialSimulation | null }> }).rooms;
  const sim = internalRooms.get(host.client.roomCode!)!.sim!;
  const westGate = (sim as unknown as { map: { exitGates: Array<{ state: string; mesh: { position: { x: number; z: number } } }> } }).map.exitGates[0];
  (sim as unknown as { gatesPowered: boolean }).gatesPowered = true;
  westGate.state = 'open';
  const surv = sim.survivors[0];
  surv.position.set(westGate.mesh.position.x + 1.0, 0, westGate.mesh.position.z + 1.8);
  sim.receiveInput('map_host', {
    seq: 1, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
    sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
  });
  sim.step(0.033);
  assert.equal(surv.health, 'escaped', 'Survivor must escape through West/East side Exit Gate on Crimson Asylum');

  rm.dispose();
});

test('Dynamic Spawning System: 14 gen nodes -> 7 anti-3-gen, RNG window flips, pallet swaps, chest spread & seed parity', () => {
  const testSeeds = [101, 2029, 31415, 77777, 98765, 420691, 555123, 888999, 1234567, 9999991];

  for (const baseLayout of MAPS_LIST) {
    assert.ok(baseLayout.dynamicSpawns, `${baseLayout.id} must define dynamicSpawns`);
    assert.ok(
      baseLayout.dynamicSpawns!.generatorNodes.length >= 12 &&
        baseLayout.dynamicSpawns!.generatorNodes.length <= 15,
      `${baseLayout.id} must have 12-15 generator candidate nodes`,
    );
    assert.ok(baseLayout.dynamicSpawns!.chestNodes.length >= 6, `${baseLayout.id} must have >= 6 chest nodes`);
    assert.ok(baseLayout.dynamicSpawns!.windowSwapGroups.length >= 3, `${baseLayout.id} must have >= 3 window flip groups`);
    assert.ok(baseLayout.dynamicSpawns!.palletChoiceGroups.length >= 8, `${baseLayout.id} must have >= 8 RNG pallet blocks`);

    const genSignatures = new Set<string>();
    const windowSignatures = new Set<string>();
    const palletSignatures = new Set<string>();
    const chestSignatures = new Set<string>();

    for (const seed of testSeeds) {
      const resolvedA = getDynamicMapLayout(baseLayout.id, seed);
      const resolvedB = getDynamicMapLayout(baseLayout.id, seed);
      assert.deepEqual(resolvedA.generators, resolvedB.generators);
      assert.deepEqual(resolvedA.windows, resolvedB.windows);
      assert.deepEqual(resolvedA.pallets, resolvedB.pallets);
      assert.deepEqual(resolvedA.chests, resolvedB.chests);

      assert.equal(resolvedA.generators.length, 7);
      assert.equal(resolvedA.chests.length, 3);
      assert.equal(resolvedA.pallets.length, 13);
      assert.equal(resolvedA.windows.length, 7);

      // Fair Looping Design Verification (Pallet Budget 12-16, No Double-Pallet Cheese, Anti-Infinite Windows, Mixed Height LOS!)
      const loopMetrics = evaluateFairLoopMetrics(resolvedA);
      assert.ok(
        loopMetrics.palletCount >= 12 && loopMetrics.palletCount <= 16,
        `${baseLayout.id} pallet count ${loopMetrics.palletCount} outside 12-16 budget`,
      );
      assert.ok(
        loopMetrics.minPalletPairDistance >= 11.5,
        `${baseLayout.id} seed=${seed} pallets spawned too close: ${loopMetrics.minPalletPairDistance.toFixed(2)}m`,
      );
      assert.ok(
        loopMetrics.minWindowPairDistance >= 10.0,
        `${baseLayout.id} seed=${seed} windows spawned too close (infinite risk): ${loopMetrics.minWindowPairDistance.toFixed(2)}m`,
      );
      assert.ok(
        loopMetrics.chestHighBlockerCount >= 10 && loopMetrics.overheadBlockerCount >= 10,
        `${baseLayout.id} must mix chest-high peek cover (${loopMetrics.chestHighBlockerCount}) and tall LOS blockers (${loopMetrics.overheadBlockerCount})`,
      );

      const metrics = evaluateThreeGenSpread(resolvedA.generators);
      assert.ok(
        metrics.minPairDistance >= 15.0,
        `${baseLayout.id} seed=${seed} minPairDistance too tight: ${metrics.minPairDistance.toFixed(2)}m`,
      );
      assert.ok(
        metrics.minTrianglePerimeter >= 52.0,
        `${baseLayout.id} seed=${seed} 3-gen triangle perimeter too tight: ${metrics.minTrianglePerimeter.toFixed(2)}m`,
      );
      assert.ok(
        metrics.minTriangleMaxEdge >= 20.0,
        `${baseLayout.id} seed=${seed} 3-gen cluster diameter too tight: ${metrics.minTriangleMaxEdge.toFixed(2)}m`,
      );

      genSignatures.add(resolvedA.generators.map((g) => `${g.x},${g.z}`).sort().join('|'));
      windowSignatures.add(resolvedA.windows.map((w) => `${w.cx},${w.cz}`).sort().join('|'));
      palletSignatures.add(resolvedA.pallets.map((p) => `${p.cx},${p.cz},${p.rotY.toFixed(2)}`).sort().join('|'));
      chestSignatures.add(resolvedA.chests.map((c) => `${c.cx},${c.cz}`).sort().join('|'));
    }

    assert.ok(genSignatures.size >= 4, `${baseLayout.id} generators did not vary across seeds`);
    assert.ok(windowSignatures.size >= 3, `${baseLayout.id} window flips did not vary across seeds`);
    assert.ok(palletSignatures.size >= 4, `${baseLayout.id} RNG pallet sub-spawns did not vary across seeds`);
    assert.ok(chestSignatures.size >= 3, `${baseLayout.id} chest positions did not vary across seeds`);

    for (const seed of [101, 31415, 888999]) {
      const built = buildHeadlessMap(baseLayout.id, seed);
      const nav = new NavigationGrid(built.collision);
      assert.equal(built.collision.isPointBlocked(built.map.killerSpawn.x, built.map.killerSpawn.z, 0.44), false);
      for (const sp of built.map.survivorSpawns) {
        assert.equal(built.collision.isPointBlocked(sp.x, sp.z, 0.36), false);
      }
      for (const gen of built.map.generators) {
        const slot = nav.snapToWalkable(gen.repairSlots[0].x, gen.repairSlots[0].z, true);
        const path = nav.findPath(built.map.killerSpawn.x, built.map.killerSpawn.z, slot.x, slot.z);
        assert.ok(path.length > 0, `${baseLayout.id} seed=${seed} cannot A* path to ${gen.id} at (${gen.position.x},${gen.position.z})`);
      }
    }
  }
});

test('Fair Looping Collision: chest-high peek LOS vs overhead wall block & smooth beveled corner sliding', () => {
  const cw = new CollisionWorld();
  // Chest-high peek wall (1.42m, blocksCamera=false) vs Tall Double-Back wall (3.5m, blocksCamera=true)
  cw.addBox(0, 0.71, 0, 4.0, 1.42, 0.4, 'wall', false);
  cw.addBox(10, 1.75, 0, 4.0, 3.5, 0.4, 'wall', true);

  // Vision LOS MUST pass over chest-high wall (so both sides can peek standing) and be BLOCKED by tall wall!
  assert.equal(cw.hasVisionLineOfSight(0, -3, 0, 3), true, 'Chest-high loop wall must allow standing peek LOS');
  assert.equal(cw.hasVisionLineOfSight(10, -3, 10, 3), false, 'Tall loop wall must block LOS for Double-Back mindgames');

  // Movement MUST still be blocked by chest-high wall!
  const posWalk = new THREE.Vector3(0, 0, 0.35);
  cw.resolveMovement(posWalk, 0.38, 1.72);
  assert.ok(posWalk.z >= 0.57, 'Chest-high wall must still solidly block walking');

  // Rounded corner beveling: hugging around box corner slides smoothly without getting pushed past flat face!
  const cornerCrate = new CollisionWorld();
  cornerCrate.addBox(0, 1.0, 0, 2.0, 2.0, 2.0, 'prop', true);
  // Flat face check (exact 0mm alignment: minX = -1, radius = 0.38 -> x = -1.38)
  const flatPos = new THREE.Vector3(-1.2, 0, 0);
  cornerCrate.resolveMovement(flatPos, 0.38, 1.72);
  assert.ok(Math.abs(flatPos.x - -1.38) < 0.002, `Flat face must align to -1.38m, got ${flatPos.x}`);
  // Corner clip check: diagonal corner hugs closer & smoother thanks to bevel instead of harsh sharp square snag
  const cornerPos = new THREE.Vector3(-1.22, 0, -1.22);
  cornerCrate.resolveMovement(cornerPos, 0.38, 1.72);
  const distFromSharpCorner = Math.hypot(cornerPos.x + 1.0, cornerPos.z + 1.0);
  assert.ok(distFromSharpCorner < 0.37, 'Beveled corner must curve smoothly inward compared to sharp 0.38m box corner');
});

test('The Pale Matron (Nurse): Charge-to-Distance, Wall Landing Validation, Chain Blink & Fatigue simulation', () => {
  // 1. Tradeoff: slower base walking speed than Survivor (3.85 < 4.0)
  assert.equal(KILLER_BY_ID.nurse.baseSpeed, 3.85);
  assert.ok(KILLER_BY_ID.nurse.baseSpeed < 4.0);

  // 2. Charge-to-Distance scaling (Blink #1 vs Chain Blink #2)
  assert.equal(computeBlinkChargeDistance(0, false), NURSE_BLINK_CONFIG.MIN_BLINK_DIST);
  assert.equal(computeBlinkChargeDistance(1, false), NURSE_BLINK_CONFIG.FIRST_BLINK_MAX_DIST);
  assert.ok(computeBlinkChargeDistance(0.5, false) > 10 && computeBlinkChargeDistance(0.5, false) < 12);
  assert.equal(computeBlinkChargeDistance(1, true), NURSE_BLINK_CONFIG.CHAIN_BLINK_MAX_DIST);

  // 3. Landing Validation / Raycasting: thin wall pierce vs thick wall insufficient-charge refusal!
  const cw = new CollisionWorld();
  cw.addBox(0, 2.0, 4.0, 10.0, 4.0, 0.42, 'wall', true); // Thin 0.42m wall at z = 4
  cw.addBox(0, 2.0, -5.0, 10.0, 4.0, 4.5, 'wall', true); // Thick 4.5m solid block from z=-7.25..-2.75

  // Piercing thin wall at z=4 with 7m charge -> lands cleanly on far side (z=7)!
  const thinPierce = computeValidatedBlinkLanding(0, 0, 0, 1, 7.0, 20.0, cw);
  assert.equal(thinPierce.valid, true);
  assert.equal(thinPierce.piercedObstacle, true);
  assert.ok(thinPierce.z > 6.5, `Expected landing beyond thin wall, got z=${thinPierce.z}`);
  assert.equal(cw.isPointBlocked(thinPierce.x, thinPierce.z, 0.44, true), false);

  // Aiming with insufficient 4.0m charge straight into the middle of the thick 4.5m block (z=-4) -> must NOT pierce!
  const thickBlocked = computeValidatedBlinkLanding(0, 0, 0, -1, 4.0, 20.0, cw);
  assert.equal(thickBlocked.blockedByThickWall, true);
  assert.ok(thickBlocked.z > -2.75, `Must snap to near side before thick block (z > -2.75), got z=${thickBlocked.z}`);
  assert.equal(cw.isPointBlocked(thickBlocked.x, thickBlocked.z, 0.44, true), false);

  // Charging enough (9.5m) cleanly clears the entire thick 4.5m block to z=-9.5!
  const thickPierce = computeValidatedBlinkLanding(0, 0, 0, -1, 9.5, 20.0, cw);
  assert.equal(thickPierce.valid, true);
  assert.equal(thickPierce.piercedObstacle, true);
  assert.ok(thickPierce.z < -8.0);
  assert.equal(cw.isPointBlocked(thickPierce.x, thickPierce.z, 0.44, true), false);

  // 4. Full ServerTrialSimulation: Charge -> Blink #1 -> Chain Blink #2 window -> Fatigue -> Recharge!
  const sim = makeSim({ killerId: 'nurse' });
  const nurse = sim.killer;
  nurse.position.set(0, 0, 16); // Open South yard facing North (-Z, yaw=0 -> facingYaw=PI -> dir=(0,-1))
  nurse.yaw = 0;

  // Step A: Hold useItem for 0.8s -> verify slowed charge speed & rising blinkCharge
  for (let i = 0; i < 16; i++) {
    sim.receiveInput('cli_killer', {
      seq: i + 1, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: false,
    });
    sim.step(0.05);
  }
  assert.equal(nurse.blinkCharging, true);
  assert.ok(nurse.blinkCharge >= 0.35, `Expected blinkCharge >= 0.35, got ${nurse.blinkCharge}`);
  assert.ok(nurse.speed <= NURSE_BLINK_CONFIG.CHARGE_MOVE_SPEED + 0.05, 'Nurse must move slowly while charging Blink');
  const preBlinkZ = nurse.position.z;

  // Step B: Release useItem -> Blink #1 executes & travels forward!
  sim.receiveInput('cli_killer', {
    seq: 20, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
    sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
  });
  sim.step(0.05);
  assert.equal(nurse.blinkTraveling, true);
  assert.equal(nurse.blinkCharges, 1);

  // Complete Blink #1 travel (~0.35s) -> enters Chain Blink window (1.75s)!
  for (let i = 0; i < 8; i++) sim.step(0.05);
  assert.equal(nurse.blinkTraveling, false);
  assert.ok(preBlinkZ - nurse.position.z >= 5.0, `Nurse should have blinked forward >= 5m, moved ${preBlinkZ - nurse.position.z}m`);
  assert.equal(nurse.blinkUsedCount, 1);
  assert.ok(nurse.blinkChainTimer > 1.2, `Expected ~1.75s chain window, got ${nurse.blinkChainTimer}`);

  // Step C: Charge & release Chain Blink #2 within the Chain Blink window!
  for (let i = 0; i < 8; i++) {
    sim.receiveInput('cli_killer', {
      seq: 30 + i, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: false,
    });
    sim.step(0.05);
  }
  assert.equal(nurse.blinkCharging, true);
  sim.receiveInput('cli_killer', {
    seq: 40, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
    sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
  });
  for (let i = 0; i < 10; i++) sim.step(0.05);
  assert.equal(nurse.blinkCharges, 0);
  assert.equal(nurse.blinkUsedCount, 2);

  // Step D: Let post-Blink #2 window expire -> enters Fatigue (~2.5s), cannot attack & moves slowly!
  for (let i = 0; i < 30; i++) sim.step(0.05);
  assert.ok(nurse.blinkFatigueTimer > 1.5, `Expected Nurse to enter Fatigue, got ${nurse.blinkFatigueTimer}`);
  sim.receiveInput('cli_killer', {
    seq: 60, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
    sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: true,
  });
  sim.step(0.05);
  assert.equal(nurse.attackLungeTimer, 0, 'Nurse must NOT be able to attack during Fatigue');
  assert.ok(nurse.speed <= NURSE_BLINK_CONFIG.FATIGUE_MOVE_SPEED + 0.05, 'Nurse must stumble slowly during Fatigue');
});

test('Authentic DBD Power Limitations & Cooldowns for ALL 5 Killers', () => {
  // === 1. THE TRAPPER: 2.0s set, +7.5% Haste (5s), 0.5s recover, spacing limit (>=2.2m) & Self-Trap drops carried Survivor! ===
  {
    const sim = makeSim({ killerId: 'trapper' });
    const trapper = sim.killer;
    trapper.position.set(0, 0, 18); // Open South yard clear of hooks/gens/other traps
    trapper.yaw = 0;

    // Hold useItem for 2.1s -> completes 2.0s Bear Trap set
    sim.receiveInput('cli_killer', {
      seq: 1, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: false,
    });
    for (let i = 0; i < 42; i++) sim.step(0.05);
    assert.equal(trapper.trapsCarried, 1, 'Trapper should have placed 1 trap');
    assert.ok(trapper.trapperHasteTimer > 4.0, 'Trapper must receive +7.5% Haste for 5s after setting trap');
    assert.equal(trapper.powerCooldownKind, 'trap_recover');
    assert.ok(trapper.powerCooldownTimer > 0.2);

    // Wait out 0.5s trap_recover cooldown, then try stacking a 2nd trap at the exact same spot -> MUST BE BLOCKED!
    sim.receiveInput('cli_killer', {
      seq: 2, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
    });
    for (let i = 0; i < 12; i++) sim.step(0.05);

    sim.receiveInput('cli_killer', {
      seq: 3, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: false,
    });
    for (let i = 0; i < 20; i++) sim.step(0.05);
    assert.equal(trapper.trapsCarried, 1, 'Trapper must NOT stack a 2nd trap within 2.2m of existing trap');

    // Expire trap grace timer, put a Survivor on Trapper's shoulder, and walk onto own armed trap -> Self-Trap Stun + Drop!
    const traps = (sim as unknown as { bearTraps: Array<{ state: string; armedGraceTimer?: number; position: THREE.Vector3 }> }).bearTraps;
    const armed = traps.find((t) => t.state === 'armed')!;
    armed.armedGraceTimer = 0;
    const surv = sim.survivors[0];
    surv.health = 'dying';
    surv.carriedByKiller = true;
    trapper.carryingSurvivorId = surv.id;
    trapper.position.set(armed.position.x, 0, armed.position.z + 0.5);
    sim.receiveInput('cli_killer', {
      seq: 4, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
    });
    sim.step(0.05);
    assert.ok(trapper.stunTimer >= TRAPPER_POWER_CONFIG.SELF_TRAP_STUN_SECONDS - 0.1, 'Trapper stepping on own trap must be stunned 2.0s');
    assert.equal(trapper.carryingSurvivorId, null, 'Stepping on own trap must drop carried Survivor');
    assert.equal(surv.health, 'injured', 'Dropped Survivor must break free injured');
    assert.equal(armed.state, 'disarmed', 'Self-snapped trap must become disarmed');
  }

  // === 2. THE WRAITH: 1.5s Cloak (3.68 m/s) vs 3.0s Uncloak (1.6 m/s!), Cloaked Pallet Break OK, 6.9 m/s Boost + instant M1 ===
  {
    const sim = makeSim({ killerId: 'wraith' });
    const wraith = sim.killer;
    wraith.position.set(0, 0, 18);
    wraith.yaw = 0;

    // Cloak takes 1.5s at 3.68 m/s
    sim.receiveInput('cli_killer', {
      seq: 1, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: false,
    });
    for (let i = 0; i < 32; i++) {
      sim.step(0.05);
      if (i === 10) {
        assert.ok(Math.abs(wraith.speed - WRAITH_POWER_CONFIG.CLOAKING_MOVE_SPEED) < 0.15, 'Cloaking speed must be ~3.68 m/s');
      }
    }
    assert.equal(wraith.isCloaked, true);
    assert.equal(wraith.powerCooldownKind, 'bell_cooldown');

    // Cloaked Wraith CAN break a dropped Pallet (authentic DBD!)
    const pal = (sim as unknown as { map: { pallets: Array<{ state: string; position: THREE.Vector3 }> } }).map.pallets[0];
    pal.state = 'dropped';
    wraith.position.set(pal.position.x + 1.0, 0, pal.position.z);
    const brokePal = (sim as unknown as { tryKillerContextAction: (k: unknown) => boolean }).tryKillerContextAction(wraith);
    assert.equal(brokePal, true, 'Cloaked Wraith must be allowed to break dropped Pallets');
    wraith.actionLockTimer = 0;
    wraith.actionLockKind = 'none';

    // Release button & let 0.85s bell_cooldown expire
    sim.receiveInput('cli_killer', {
      seq: 2, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
    });
    for (let i = 0; i < 20; i++) sim.step(0.05);

    // Uncloak takes 3.0s and heavily slows Wraith to 1.6 m/s!
    wraith.position.set(0, 0, 18);
    sim.receiveInput('cli_killer', {
      seq: 3, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: false,
    });
    for (let i = 0; i < 62; i++) {
      sim.step(0.05);
      if (i === 20) {
        assert.ok(
          Math.abs(wraith.speed - WRAITH_POWER_CONFIG.UNCLOAKING_MOVE_SPEED) < 0.12,
          `Uncloaking must heavily slow Wraith to 1.6 m/s, got ${wraith.speed}`,
        );
      }
    }
    assert.equal(wraith.isCloaked, false);
    assert.ok(wraith.uncloakBoostTimer > 0.7, 'Uncloaking must grant 1.0s Surprise Lunge speed boost');

    // Wraith MUST be able to M1 immediately during Uncloak Boost despite bell_cooldown!
    sim.receiveInput('cli_killer', {
      seq: 4, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: true,
    });
    sim.step(0.05);
    assert.ok(wraith.attackLungeTimer > 0, 'Wraith must be able to M1 lunge immediately after Uncloak');
  }

  // === 3. THE HUNTRESS: 1.25s Min Windup, M1 Cancel (1.0s Lock) & 2.0s Post-Throw Lock blocking M1 + next Hatchet! ===
  {
    const sim = makeSim({ killerId: 'huntress' });
    const huntress = sim.killer;
    huntress.position.set(0, 0, 18);
    huntress.yaw = 0;

    // A. Wind up for only 0.6s (< 1.25s min) and press Left-Click (M1) -> CANCELS into 1.0s hatchet_cancel (NO M1!)
    sim.receiveInput('cli_killer', {
      seq: 1, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: false,
    });
    for (let i = 0; i < 12; i++) sim.step(0.05);
    assert.equal(huntress.hatchetWinding, true);
    sim.receiveInput('cli_killer', {
      seq: 2, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: true,
    });
    sim.step(0.05);
    assert.equal(huntress.hatchets, 5, 'Cancelling windup must not consume Hatchet');
    assert.equal(huntress.powerCooldownKind, 'hatchet_cancel');
    assert.equal(huntress.attackLungeTimer, 0, 'Cancelling windup must NOT allow instant M1');

    // Wait out 1.0s cancel cooldown & release M2
    sim.receiveInput('cli_killer', {
      seq: 3, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
    });
    for (let i = 0; i < 24; i++) sim.step(0.05);

    // B. Wind up >= 1.35s (>= 1.25s min) and release -> THROWS Hatchet & triggers 2.0s hatchet_throw lockout!
    sim.receiveInput('cli_killer', {
      seq: 4, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: false,
    });
    for (let i = 0; i < 28; i++) sim.step(0.05);
    sim.receiveInput('cli_killer', {
      seq: 5, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
    });
    sim.step(0.05);
    assert.equal(huntress.hatchets, 4, 'Hatchet must be thrown after >= 1.25s windup');
    assert.equal(huntress.powerCooldownKind, 'hatchet_throw');
    assert.ok(huntress.powerCooldownTimer >= HUNTRESS_POWER_CONFIG.POST_THROW_COOLDOWN - 0.1);

    // Try instant M1 during 2.0s post-throw recovery -> MUST BE BLOCKED!
    sim.receiveInput('cli_killer', {
      seq: 6, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: true,
    });
    sim.step(0.05);
    assert.equal(huntress.attackLungeTimer, 0, 'Huntress must NOT instant-M1 during 2.0s post-throw cooldown');
    assert.ok(huntress.speed <= HUNTRESS_POWER_CONFIG.WINDUP_MOVE_SPEED + 0.1, 'Huntress must be slowed during 2.0s recovery');
  }

  // === 4. THE HILLBILLY: Partial Rev Put-Away M1 Lock (feathering OK), 2.5s Rev, 0.75s Curve -> Cruise, 2.5s Sprint-End Cooldown! ===
  {
    const sim = makeSim({ killerId: 'hillbilly' });
    const billy = sim.killer;
    billy.position.set(0, 0, 18);
    billy.yaw = 0;

    // A. Rev to ~40% (1.0s) then release -> triggers 0.85s chainsaw_cancel locking M1!
    sim.receiveInput('cli_killer', {
      seq: 1, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: false,
    });
    for (let i = 0; i < 20; i++) sim.step(0.05);
    sim.receiveInput('cli_killer', {
      seq: 2, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: true,
    });
    sim.step(0.05);
    assert.equal(billy.powerCooldownKind, 'chainsaw_cancel');
    assert.equal(billy.attackLungeTimer, 0, 'Hillbilly must NOT instant-M1 immediately after canceling rev');

    // Feathering: pressing M2 during chainsaw_cancel seamlessly resumes revving into Chainsaw Sprint!
    sim.receiveInput('cli_killer', {
      seq: 3, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: true, attack: false,
    });
    for (let i = 0; i < 55; i++) {
      sim.step(0.05);
      if (billy.chainsawSprinting) break;
    }
    assert.equal(billy.chainsawSprinting, true, 'Hillbilly must enter Chainsaw Sprint after full rev');

    // Release M2 voluntarily mid-sprint -> triggers 2.5s chainsaw_sprint_end blocking M1 & re-rev!
    sim.receiveInput('cli_killer', {
      seq: 4, yaw: 0, pitch: 0, moveForward: 1, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: true,
    });
    sim.step(0.05);
    assert.equal(billy.chainsawSprinting, false);
    assert.equal(billy.powerCooldownKind, 'chainsaw_sprint_end');
    assert.ok(billy.powerCooldownTimer >= HILLBILLY_POWER_CONFIG.SPRINT_END_COOLDOWN - 0.15);
    assert.equal(billy.attackLungeTimer, 0, 'Hillbilly must NOT M1 during 2.5s sprint recovery');
  }

  // === 5. THE NURSE: Post-Blink Special Attack (NO Sloppy Butcher, Fatigue replaces weapon wipe, no interaction skip!) ===
  {
    const sim = makeSim({ killerId: 'nurse', killerPerks: ['sloppy_butcher', 'jolt'] });
    const nurse = sim.killer;
    const surv = sim.survivors[0];
    nurse.position.set(0, 0, 18);
    nurse.yaw = 0;
    nurse.blinkUsedCount = 1;
    nurse.blinkChainTimer = NURSE_BLINK_CONFIG.CHAIN_WINDOW_SECONDS;
    surv.position.set(0, 0, 16.8); // Right in front of Nurse (-Z)

    // Context actions MUST be blocked during Chain Blink window (prevents Fatigue skip!)
    assert.equal(nurse.isPowerLockedForInteract(), true, 'Nurse must not vault/kick/pickup to skip Fatigue during Chain Window');

    // Lunge & hit Survivor during Post-Blink Chain Window -> Special Attack (no Sloppy Butcher) + direct 3.0s Fatigue (no wipe)!
    sim.receiveInput('cli_killer', {
      seq: 1, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
      sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: true,
    });
    for (let i = 0; i < 6; i++) sim.step(0.05);

    assert.equal(surv.health, 'injured', 'Blink attack must injure Survivor');
    assert.equal(surv.mangledTimer, 0, 'Nurse Blink Attack is a Special Attack and must NOT apply Sloppy Butcher Mangled');
    assert.equal(nurse.attackCooldownTimer, 0, 'Post-Blink Fatigue must replace standard weapon wipe (no double penalty)');
    assert.ok(nurse.blinkFatigueTimer >= 2.5, `Expected ~3.0s Fatigue after 1-Blink Hit, got ${nurse.blinkFatigueTimer}`);
  }
});

test('Online Netcode Stability: Delta Snapshots, Slim Payloads, TCP Backpressure & Reconnect Seq Reset', () => {
  // 1. Delta Snapshot compression drastically shrinks intermediate frames & sends only mutated world entities
  const sim = makeSim({ killerId: 'trapper' });
  const full = sim.buildScopedSnapshotForClient('cli_surv')!;
  assert.equal(full.snapshot.isDelta, false, 'First snapshot must be a full world keyframe');
  assert.ok(full.snapshot.generators.length >= 7);
  assert.ok(full.snapshot.pallets.length >= 10);

  // Confirm slim actor serialization omits unrelated Killer power fields from Survivor actors
  const survActor = full.snapshot.actors.find((a) => a.id === 'surv_1')!;
  assert.equal('chainsawCharge' in survActor, false, 'Survivor actor must omit unused Hillbilly fields');
  assert.equal('blinkCharges' in survActor, false, 'Survivor actor must omit unused Nurse fields');

  // Next tick with zero world changes -> delta frame must omit unchanged interactables & shrink payload by >50%!
  const deltaIdle = sim.buildScopedSnapshotForClient('cli_surv')!;
  assert.equal(deltaIdle.snapshot.isDelta, true, 'Second snapshot must be a delta frame');
  assert.equal(deltaIdle.snapshot.generators.length, 0, 'Unchanged generators omitted in delta');
  assert.equal(deltaIdle.snapshot.pallets.length, 0, 'Unchanged pallets omitted in delta');
  assert.equal(deltaIdle.snapshot.hooks.length, 0, 'Unchanged hooks omitted in delta');
  assert.equal(deltaIdle.snapshot.lockers.length, 0, 'Unchanged lockers omitted in delta');

  const fullBytes = JSON.stringify(full.snapshot).length;
  const deltaBytes = JSON.stringify(deltaIdle.snapshot).length;
  assert.ok(
    deltaBytes < fullBytes * 0.55,
    `Delta snapshot (${deltaBytes}B) should be <55% of full snapshot (${fullBytes}B)`,
  );

  // Mutating 1 pallet sends ONLY that 1 pallet in the next delta frame!
  const mapPallets = (sim as unknown as { map: { pallets: Array<{ id: string; state: string }> } }).map.pallets;
  mapPallets[0].state = 'dropped';
  const deltaMutated = sim.buildScopedSnapshotForClient('cli_surv')!;
  assert.equal(deltaMutated.snapshot.pallets.length, 1);
  assert.equal(deltaMutated.snapshot.pallets[0].id, mapPallets[0].id);
  assert.equal(deltaMutated.snapshot.pallets[0].state, 'dropped');

  // 2. Reconnect resets monotonic input sequence so freshly reconnected client (seq=1) is never silently dropped!
  sim.receiveInput('cli_surv', {
    seq: 500, yaw: 0.4, pitch: 0, moveForward: 1, moveRight: 0,
    sprint: true, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
  });
  assert.equal(sim.survivors[0].lastProcessedInputSeq, 500);
  sim.takeOverWithBot('cli_surv');
  const reclaimed = sim.reclaimFromBot('cli_surv', 'cli_surv_rejoined', 'HumanSurv');
  assert.ok(reclaimed);
  assert.equal(sim.survivors[0].lastProcessedInputSeq, 0, 'Reconnect must reset lastProcessedInputSeq to 0');
  sim.receiveInput('cli_surv_rejoined', {
    seq: 1, yaw: 1.2, pitch: 0, moveForward: 1, moveRight: 0,
    sprint: true, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
  });
  assert.equal(sim.survivors[0].lastProcessedInputSeq, 1, 'Reconnected client seq=1 input must be accepted immediately');

  // 3. RoomManager TCP Backpressure skips redundant snapshots when socket buffer is clogged WITHOUT dropping events!
  const rm = new RoomManager();
  let simulatedBufferBytes = 0;
  const sent: ServerToClientMessage[] = [];
  const client: ConnectedClient = {
    id: 'bp_host',
    reconnectToken: 'tok_bp',
    name: 'SlowWiFi',
    roomCode: null,
    send: (msg) => sent.push(msg),
    getBufferedAmount: () => simulatedBufferBytes,
    lastChatMs: 0,
  };
  rm.registerClient(client);
  rm.handleMessage(client, {
    type: 'create_room',
    playerName: 'SlowWiFi',
    settings: { difficulty: 'normal', genRepairSeconds: 60, botBackfill: true, isPublic: true },
    loadout: DEFAULT_LOADOUT,
    perkTiers: {},
    preferredRole: 'survivor',
  });
  rm.handleMessage(client, { type: 'start_match' });

  const internalRooms = (rm as unknown as { rooms: Map<string, { sim: ServerTrialSimulation | null }> }).rooms;
  const room = internalRooms.get(client.roomCode!)!;
  const broadcast = (rm as unknown as { broadcastSnapshots: (r: unknown, forceFull?: boolean) => void }).broadcastSnapshots.bind(rm);

  const countBefore = sent.filter((m) => m.type === 'state_snapshot').length;
  // Simulate congested TCP socket (> 32 KB) and emit a queued event on the sim
  simulatedBufferBytes = 64 * 1024;
  (room.sim as unknown as { emitToastAll: (msg: string, dur?: number) => void }).emitToastAll('Important Event!', 2.0);
  broadcast(room, false);
  assert.equal(
    sent.filter((m) => m.type === 'state_snapshot').length,
    countBefore,
    'Congested client must skip non-forced snapshot to prevent TCP bufferbloat',
  );

  // Once buffer drains, next snapshot delivers the preserved event!
  simulatedBufferBytes = 0;
  broadcast(room, false);
  const snaps = sent.filter((m) => m.type === 'state_snapshot');
  assert.equal(snaps.length, countBefore + 1);
  const lastSnap = snaps[snaps.length - 1];
  assert.ok(
    lastSnap.type === 'state_snapshot' &&
      lastSnap.events.some((e) => e.type === 'toast' && e.message === 'Important Event!'),
    'Events queued during backpressure skip must be preserved and delivered when buffer drains',
  );

  rm.dispose();
});

test('Authentic DBD Locker System: Slow vs Fast Enter/Exit, Occupied Rattle, AFK Crows, 1.5s Empty Search & 1.45s Grab', () => {
  const sim = makeSim({ killerId: 'trapper' });
  const surv = sim.survivors[0];
  const ally = sim.survivors[1];
  const killer = sim.killer;
  const lockers = (sim as unknown as {
    map: {
      lockers: Array<{
        id: string;
        position: THREE.Vector3;
        frontNormal: THREE.Vector3;
        state: 'empty' | 'occupied';
        occupantId: string | null;
        doorAnimMode?: string;
        crowCount?: number;
      }>;
    };
  }).map.lockers;
  const lock = lockers[0];

  // Keep Killer far away during entry/crow tests
  killer.position.set(lock.position.x + 35, 0, lock.position.z + 35);

  // 1. Entering from behind the locker must be rejected (front-side only!)
  surv.position.set(
    lock.position.x - lock.frontNormal.x * 1.1,
    0,
    lock.position.z - lock.frontNormal.z * 1.1,
  );
  sim.receiveAction('cli_surv', 'space');
  assert.equal(surv.insideLockerId, null, 'Survivor must NOT phase into Locker from behind');

  // 2. Slow Silent Entry from front (sprint=false) -> 1.25s transition, doorAnimMode='slow', NO Loud Noise!
  surv.position.set(
    lock.position.x + lock.frontNormal.x * 1.05,
    0,
    lock.position.z + lock.frontNormal.z * 1.05,
  );
  sim.receiveInput('cli_surv', {
    seq: 1, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
    sprint: false, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
  });
  sim.buildScopedSnapshotForClient('cli_killer'); // clear queue
  sim.receiveAction('cli_surv', 'space');

  assert.equal(surv.insideLockerId, lock.id, 'Slow entry claims locker immediately');
  assert.equal(lock.doorAnimMode, 'slow', 'Slow entry plays slow single-door creak animation');
  assert.ok(surv.lockerTransition !== null && surv.lockerTransition.phase === 'entering', 'Entering transition active');
  const slowEnterEvents = sim.buildScopedSnapshotForClient('cli_killer')!.events;
  assert.equal(
    slowEnterEvents.some((e) => e.type === 'loud_noise'),
    false,
    'Slow stealth locker entry must NOT emit a Loud Noise Notification',
  );

  // Step through 1.3s to complete slow entry cleanly
  for (let i = 0; i < 26; i++) sim.step(0.05);
  assert.equal(surv.lockerTransition, null, 'Slow entry finishes cleanly after 1.25s');
  assert.equal(surv.insideLockerId, lock.id, 'Survivor remains hidden inside locker');
  assert.equal(surv.inChase, false, 'Hiding inside locker breaks Chase');

  // 3. Another Survivor trying to enter the SAME occupied locker rattles the doors cleanly!
  ally.position.set(
    lock.position.x + lock.frontNormal.x * 1.05,
    0,
    lock.position.z + lock.frontNormal.z * 1.05,
  );
  (sim as unknown as { trySurvivorSecondaryAction: (a: unknown, s: boolean) => boolean }).trySurvivorSecondaryAction(ally, false);
  assert.equal(ally.insideLockerId, null, 'Second Survivor cannot enter occupied locker');
  assert.equal(lock.doorAnimMode, 'rattle', 'Occupied locker triggers authentic door rattle animation');

  // 4. AFK Stillness Crows escalate 1 (35s) -> 2 (50s) -> 3 (65s + Loud Noise Notification to Killer!)
  for (let i = 0; i < 36; i++) sim.step(1.0);
  assert.equal(surv.lockerCrowCount, 1, '1st Stillness Crow spawns at >= 35s AFK in locker');
  assert.equal(lock.crowCount, 1);

  for (let i = 0; i < 15; i++) sim.step(1.0);
  assert.equal(surv.lockerCrowCount, 2, '2nd Stillness Crow spawns at >= 50s AFK in locker');

  sim.buildScopedSnapshotForClient('cli_killer'); // drain events
  for (let i = 0; i < 16; i++) sim.step(1.0);
  assert.equal(surv.lockerCrowCount, 3, '3rd Stillness Crow spawns at >= 65s AFK in locker');
  const crowAlertEvents = sim.buildScopedSnapshotForClient('cli_killer')!.events;
  assert.ok(
    crowAlertEvents.some((e) => e.type === 'loud_noise'),
    '3rd Stillness Crow must trigger Loud Noise Notification revealing the locker to Killer',
  );

  // 5. Fast Rushed Exit (sprint=true + Space) -> clears crows, plays fast slam, emits Loud Noise!
  sim.receiveInput('cli_surv', {
    seq: 2, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
    sprint: true, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
  });
  sim.receiveAction('cli_surv', 'space');
  assert.equal(surv.lockerCrowCount, 0, 'Exiting locker immediately disperses Stillness Crows');
  assert.equal(lock.crowCount, 0);
  assert.equal(lock.doorAnimMode, 'fast', 'Fast exit slams both doors wide');
  const fastExitEvents = sim.buildScopedSnapshotForClient('cli_killer')!.events;
  assert.ok(
    fastExitEvents.some((e) => e.type === 'loud_noise'),
    'Fast rushed locker exit must emit Loud Noise Notification to Killer',
  );
  for (let i = 0; i < 12; i++) sim.step(0.05);
  assert.equal(surv.insideLockerId, null, 'Survivor cleanly exits locker after 0.50s fast exit');
  assert.equal(lock.state, 'empty');

  // 6. Killer searching an EMPTY locker commits to authentic 1.50s search lock!
  killer.position.set(
    lock.position.x + lock.frontNormal.x * 1.05,
    0,
    lock.position.z + lock.frontNormal.z * 1.05,
  );
  sim.receiveAction('cli_killer', 'space');
  assert.equal(killer.actionLockKind, 'locker', 'Searching empty locker starts authentic locker search lock');
  assert.ok(killer.actionLockTimer >= 1.4, `Expected ~1.50s empty search lock, got ${killer.actionLockTimer}`);
  assert.equal(lock.doorAnimMode, 'killer_search');
  for (let i = 0; i < 32; i++) sim.step(0.05);
  assert.ok(killer.actionLockTimer <= 0, 'Empty search lock finishes cleanly');

  // 7. Fast Rushed Entry + Killer Dramatic 1.45s Locker Grab (even while Healthy -> straight to shoulder!)
  surv.health = 'healthy';
  surv.position.set(
    lock.position.x + lock.frontNormal.x * 1.05,
    0,
    lock.position.z + lock.frontNormal.z * 1.05,
  );
  killer.position.set(lock.position.x + 25, 0, lock.position.z + 25);
  sim.receiveInput('cli_surv', {
    seq: 3, yaw: 0, pitch: 0, moveForward: 0, moveRight: 0,
    sprint: true, crouch: false, interact: false, secondary: false, useItem: false, attack: false,
  });
  sim.receiveAction('cli_surv', 'space');
  const fastEnterEvents = sim.buildScopedSnapshotForClient('cli_killer')!.events;
  assert.ok(fastEnterEvents.some((e) => e.type === 'loud_noise'), 'Fast rushed entry emits Loud Noise');
  for (let i = 0; i < 12; i++) sim.step(0.05);
  assert.equal(surv.insideLockerId, lock.id);

  // Move Killer to front of occupied locker and open it -> 1.45s dramatic grab -> carries Survivor!
  killer.position.set(
    lock.position.x + lock.frontNormal.x * 1.05,
    0,
    lock.position.z + lock.frontNormal.z * 1.05,
  );
  sim.receiveAction('cli_killer', 'space');
  assert.equal(killer.actionLockKind, 'locker_grab', 'Opening occupied locker triggers 1.45s dramatic grab lock');
  assert.equal(lock.doorAnimMode, 'killer_grab');
  assert.equal(surv.lockerTransition?.phase, 'grabbed', 'Hiding Survivor is visibly exposed during grab');
  for (let i = 0; i < 32; i++) sim.step(0.05);
  assert.equal(surv.insideLockerId, null, 'Grabbed Survivor is removed from locker');
  assert.equal(surv.carriedByKiller, true, 'Grabbed Survivor is hoisted onto Killer shoulder');
  assert.equal(killer.carryingSurvivorId, surv.id);
  assert.equal(lock.state, 'empty');
});
