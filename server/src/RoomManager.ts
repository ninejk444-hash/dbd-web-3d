import type { BotDifficulty, GameRole, KillerId, MapId } from '../../src/core/GameConfig';
import type { SurvivorItemId } from '../../src/items/ItemsData';
import { KILLER_BY_ID } from '../../src/killers/KillersData';
import type {
  ClientToServerMessage,
  NetMatchEndPayload,
  PublicRoomSummary,
  RoomChatMessage,
  RoomPhase,
  RoomSettings,
  RoomSlotSnapshot,
  RoomStateSnapshot,
  ServerToClientMessage,
} from '../../src/net/NetProtocol';
import { ALL_PERKS_MAP, type AnyPerkId, DEFAULT_LOADOUT, type KillerPerkId, type PlayerLoadout, type SurvivorPerkId } from '../../src/perks/PerksData';
import type { PerkTier } from '../../src/progression/ProgressionManager';
import { generateRandomMapSeed } from '../../src/world/DynamicMapSpawner';
import { pickRandomMapId } from '../../src/world/MapLayoutData';
import { ServerTrialSimulation, type SimParticipantSpec } from './ServerTrialSimulation';

const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const VALID_KILLERS: KillerId[] = ['trapper', 'wraith', 'huntress', 'hillbilly', 'nurse'];
const VALID_ITEMS: SurvivorItemId[] = ['none', 'medkit', 'flashlight', 'toolbox', 'map', 'key'];
const VALID_DIFFS: BotDifficulty[] = ['easy', 'normal', 'hard'];
const VALID_MAPS: Array<MapId | 'random'> = ['blackforge', 'blood_asylum', 'graveyard_woods', 'random'];

const DEFAULT_SURVIVOR_ROSTER = [
  { name: 'Ethan', color: 0x3b5370 },
  { name: 'Sora', color: 0x7c3238 },
  { name: 'Nadia', color: 0x395c44 },
  { name: 'Lucas', color: 0x6f5830 },
];

export interface ConnectedClient {
  id: string;
  reconnectToken?: string;
  name: string;
  roomCode: string | null;
  send: (msg: ServerToClientMessage) => void;
  getBufferedAmount?: () => number;
  lastChatMs: number;
  controlWindowStartMs?: number;
  controlCountInWindow?: number;
}

interface RoomMember {
  clientId: string;
  name: string;
  role: GameRole;
  slotIndex: number; // 0..3 for survivor, 0 for killer
  ready: boolean;
  loadout: PlayerLoadout;
  perkTiers: Partial<Record<AnyPerkId, PerkTier>>;
}

interface GameRoom {
  roomCode: string;
  hostClientId: string;
  phase: RoomPhase;
  settings: RoomSettings;
  members: Map<string, RoomMember>;
  chat: RoomChatMessage[];
  nextChatId: number;
  sim: ServerTrialSimulation | null;
  simInterval: ReturnType<typeof setInterval> | null;
  lastStepTimeMs: number;
  physicsAccumSec: number;
  snapshotAccumSec: number;
  createdAtMs: number;
  lastActivityMs: number;
}

function sanitizeText(raw: string, maxLen: number, fallback = ''): string {
  const cleaned = String(raw ?? '')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

function sanitizeLoadout(raw?: Partial<PlayerLoadout>): PlayerLoadout {
  const item = raw?.survivorItem && VALID_ITEMS.includes(raw.survivorItem) ? raw.survivorItem : DEFAULT_LOADOUT.survivorItem;
  const killerId = raw?.killerId && VALID_KILLERS.includes(raw.killerId) ? raw.killerId : DEFAULT_LOADOUT.killerId;

  const survPerks: SurvivorPerkId[] = [];
  if (Array.isArray(raw?.survivorPerks)) {
    for (const p of raw.survivorPerks) {
      const def = ALL_PERKS_MAP[p as AnyPerkId];
      if (def && def.role === 'survivor' && !survPerks.includes(p as SurvivorPerkId) && survPerks.length < 4) {
        survPerks.push(p as SurvivorPerkId);
      }
    }
  } else {
    survPerks.push(...DEFAULT_LOADOUT.survivorPerks);
  }

  const killPerks: KillerPerkId[] = [];
  if (Array.isArray(raw?.killerPerks)) {
    for (const p of raw.killerPerks) {
      const def = ALL_PERKS_MAP[p as AnyPerkId];
      if (def && def.role === 'killer' && !killPerks.includes(p as KillerPerkId) && killPerks.length < 4) {
        killPerks.push(p as KillerPerkId);
      }
    }
  } else {
    killPerks.push(...DEFAULT_LOADOUT.killerPerks);
  }

  return {
    survivorItem: item,
    survivorPerks: survPerks,
    killerId,
    killerPerks: killPerks,
  };
}

function sanitizePerkTiers(raw?: Partial<Record<AnyPerkId, PerkTier>>): Partial<Record<AnyPerkId, PerkTier>> {
  const out: Partial<Record<AnyPerkId, PerkTier>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (k in ALL_PERKS_MAP) {
      out[k as AnyPerkId] = v === 3 ? 3 : v === 2 ? 2 : 1;
    }
  }
  return out;
}

function sanitizeRoomSettings(raw?: Partial<RoomSettings>, base?: RoomSettings): RoomSettings {
  const prev: RoomSettings = base ?? {
    difficulty: 'normal',
    genRepairSeconds: 60,
    botBackfill: true,
    isPublic: true,
    mapId: 'blackforge',
  };
  return {
    difficulty: raw?.difficulty && VALID_DIFFS.includes(raw.difficulty) ? raw.difficulty : prev.difficulty,
    genRepairSeconds: raw?.genRepairSeconds === 90 ? 90 : raw?.genRepairSeconds === 60 ? 60 : prev.genRepairSeconds,
    botBackfill: typeof raw?.botBackfill === 'boolean' ? raw.botBackfill : prev.botBackfill,
    isPublic: typeof raw?.isPublic === 'boolean' ? raw.isPublic : prev.isPublic,
    mapId: raw?.mapId && VALID_MAPS.includes(raw.mapId) ? raw.mapId : (prev.mapId ?? 'blackforge'),
  };
}

const MAX_ROOMS = 80;
const IDLE_ROOM_TTL_MS = 30 * 60 * 1000;
const RECONNECT_GRACE_MS = 25 * 1000;
const FIXED_SIM_STEP_SEC = 1 / 30;
const SNAPSHOT_INTERVAL_SEC = 1 / 20; // Crisp 20 Hz delta-compressed world snapshots
const BACKPRESSURE_SKIP_BYTES = 32 * 1024; // Skip redundant snapshots if socket send buffer exceeds 32 KB (prevents bufferbloat!)

interface ReconnectReservation {
  oldClientId: string;
  roomCode: string;
  member: RoomMember;
  wasHost: boolean;
  expiresAtMs: number;
}

export class RoomManager {
  private clients = new Map<string, ConnectedClient>();
  private rooms = new Map<string, GameRoom>();
  private reconnectTokens = new Map<string, ReconnectReservation>();
  private matchCounter = 1;

  registerClient(client: ConnectedClient): void {
    this.clients.set(client.id, client);
  }

  unregisterClient(clientId: string): void {
    const client = this.clients.get(clientId);
    if (client && client.roomCode) {
      this.leaveRoom(client, true);
    }
    this.clients.delete(clientId);
  }

  getStats(): { clients: number; rooms: number; activeMatches: number } {
    let activeMatches = 0;
    for (const r of this.rooms.values()) {
      if (r.phase === 'playing') activeMatches++;
    }
    return {
      clients: this.clients.size,
      rooms: this.rooms.size,
      activeMatches,
    };
  }

  handleMessage(client: ConnectedClient, msg: ClientToServerMessage): void {
    // Rate-limit control/lobby packets (input and action have dedicated anti-cheat limiters)
    if (msg.type !== 'input' && msg.type !== 'action' && msg.type !== 'ping') {
      const now = Date.now();
      const winStart = client.controlWindowStartMs ?? 0;
      if (now - winStart >= 1000) {
        client.controlWindowStartMs = now;
        client.controlCountInWindow = 0;
      }
      client.controlCountInWindow = (client.controlCountInWindow ?? 0) + 1;
      if (client.controlCountInWindow > 25) {
        client.send({ type: 'error', code: 'RATE_LIMITED', message: 'ส่งคำสั่งถี่เกินไป กรุณารอสักครู่' });
        return;
      }
    }

    switch (msg.type) {
      case 'hello': {
        const nextName = sanitizeText(msg.playerName, 20, client.name);
        client.name = nextName;
        if (client.roomCode) {
          const room = this.rooms.get(client.roomCode);
          const member = room?.members.get(client.id);
          if (room && member && member.name !== nextName) {
            member.name = nextName;
            room.lastActivityMs = Date.now();
            this.broadcastRoomState(room);
            this.broadcastPublicRoomListToIdle();
          }
        }
        client.send({ type: 'room_list', rooms: this.listPublicRooms() });
        break;
      }
      case 'reconnect': {
        this.handleReconnect(client, msg.token, msg.playerName);
        break;
      }
      case 'ping': {
        const clientTime = typeof msg.clientTime === 'number' && Number.isFinite(msg.clientTime) ? msg.clientTime : 0;
        client.send({ type: 'pong', clientTime, serverTime: Date.now() });
        break;
      }
      case 'list_rooms': {
        client.send({ type: 'room_list', rooms: this.listPublicRooms() });
        break;
      }
      case 'create_room': {
        this.createRoom(client, msg);
        break;
      }
      case 'join_room': {
        this.joinRoom(client, msg);
        break;
      }
      case 'leave_room': {
        this.leaveRoom(client, false);
        break;
      }
      case 'select_slot': {
        this.selectSlot(client, msg.role, msg.slotIndex);
        break;
      }
      case 'update_loadout': {
        this.updateLoadout(client, msg.loadout, msg.perkTiers);
        break;
      }
      case 'update_room_settings': {
        this.updateRoomSettings(client, msg.settings);
        break;
      }
      case 'set_ready': {
        this.setReady(client, Boolean(msg.ready));
        break;
      }
      case 'kick_member': {
        this.kickMember(client, msg.targetClientId);
        break;
      }
      case 'chat': {
        this.handleChat(client, msg.text);
        break;
      }
      case 'start_match': {
        this.startMatch(client);
        break;
      }
      case 'return_to_room_lobby': {
        this.returnToRoomLobby(client);
        break;
      }
      case 'input': {
        if (!msg.input || typeof msg.input !== 'object') return;
        const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
        if (room && room.phase === 'playing' && room.sim) {
          room.lastActivityMs = Date.now();
          room.sim.receiveInput(client.id, msg.input);
        }
        break;
      }
      case 'action': {
        if (typeof msg.kind !== 'string') return;
        const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
        if (room && room.phase === 'playing' && room.sim) {
          room.lastActivityMs = Date.now();
          room.sim.receiveAction(client.id, msg.kind);
        }
        break;
      }
    }
  }

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 100; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return `R${Date.now().toString(36).slice(-5).toUpperCase()}`;
  }

  private createRoom(
    client: ConnectedClient,
    msg: Extract<ClientToServerMessage, { type: 'create_room' }>,
  ): void {
    if (client.roomCode) {
      this.leaveRoom(client, false);
    }

    if (this.rooms.size >= MAX_ROOMS) {
      client.send({ type: 'error', code: 'SERVER_ROOMS_FULL', message: 'เซิร์ฟเวอร์มีห้องครบจำนวนสูงสุดแล้ว กรุณาเข้าร่วมห้องที่เปิดอยู่' });
      return;
    }

    client.name = sanitizeText(msg.playerName, 20, 'Host');
    const code = this.generateRoomCode();
    const role: GameRole = msg.preferredRole === 'killer' ? 'killer' : 'survivor';
    const now = Date.now();

    const room: GameRoom = {
      roomCode: code,
      hostClientId: client.id,
      phase: 'lobby',
      settings: sanitizeRoomSettings(msg.settings),
      members: new Map(),
      chat: [],
      nextChatId: 1,
      sim: null,
      simInterval: null,
      lastStepTimeMs: 0,
      physicsAccumSec: 0,
      snapshotAccumSec: 0,
      createdAtMs: now,
      lastActivityMs: now,
    };

    room.members.set(client.id, {
      clientId: client.id,
      name: client.name,
      role,
      slotIndex: 0,
      ready: true,
      loadout: sanitizeLoadout(msg.loadout),
      perkTiers: sanitizePerkTiers(msg.perkTiers),
    });

    this.rooms.set(code, room);
    client.roomCode = code;
    this.appendSystemChat(room, `สร้างห้อง ${code} สำเร็จ — แชร์รหัสนี้ให้เพื่อนเข้าร่วมเล่น 4v1!`);
    this.broadcastRoomState(room);
    this.broadcastPublicRoomListToIdle();
  }

  private joinRoom(
    client: ConnectedClient,
    msg: Extract<ClientToServerMessage, { type: 'join_room' }>,
  ): void {
    const code = sanitizeText(msg.roomCode, 10).toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      client.send({ type: 'error', code: 'ROOM_NOT_FOUND', message: `ไม่พบห้องรหัส "${code}" กรุณาตรวจสอบรหัสห้องอีกครั้ง` });
      return;
    }
    if (client.roomCode === code && room.members.has(client.id)) {
      client.send({ type: 'room_state', room: this.buildRoomSnapshot(room) });
      return;
    }
    if (room.phase === 'playing') {
      client.send({ type: 'error', code: 'MATCH_IN_PROGRESS', message: `ห้อง ${code} กำลังอยู่ในระหว่างการแข่งขัน กรุณารอจบตา` });
      return;
    }
    if (room.phase !== 'lobby') {
      client.send({ type: 'error', code: 'ROOM_SUMMARY', message: `ห้อง ${code} กำลังสรุปผลรอบก่อน กรุณารอหัวหน้าห้องกลับเข้าสู่ห้องรอ` });
      return;
    }
    if (room.members.size >= 5) {
      client.send({ type: 'error', code: 'ROOM_FULL', message: `ห้อง ${code} มีผู้เล่นครบ 5 คนแล้ว (4v1 เต็ม)` });
      return;
    }

    if (client.roomCode) {
      this.leaveRoom(client, false);
    }

    // Re-verify room still exists after leaving previous room
    if (this.rooms.get(code) !== room) {
      client.send({ type: 'error', code: 'ROOM_NOT_FOUND', message: `ห้อง ${code} ถูกปิดไปแล้ว` });
      return;
    }
    room.lastActivityMs = Date.now();

    client.name = sanitizeText(msg.playerName, 20, 'Player');
    const assigned = this.findOpenSlot(room, msg.preferredRole);
    if (!assigned) {
      client.send({ type: 'error', code: 'ROOM_FULL', message: 'ไม่มีช่องว่างในห้องแล้ว' });
      return;
    }

    room.members.set(client.id, {
      clientId: client.id,
      name: client.name,
      role: assigned.role,
      slotIndex: assigned.slotIndex,
      ready: false,
      loadout: sanitizeLoadout(msg.loadout),
      perkTiers: sanitizePerkTiers(msg.perkTiers),
    });
    client.roomCode = code;

    this.appendSystemChat(room, `${client.name} เข้าร่วมห้อง (${assigned.role === 'killer' ? 'ฝั่ง Killer' : `Survivor #${assigned.slotIndex + 1}`})`);
    this.broadcastRoomState(room);
    this.broadcastPublicRoomListToIdle();
  }

  private leaveRoom(client: ConnectedClient, isDisconnect: boolean): void {
    const code = client.roomCode;
    if (!code) return;
    client.roomCode = null;

    const room = this.rooms.get(code);
    if (!room) return;

    const member = room.members.get(client.id);
    const wasHost = room.hostClientId === client.id;
    room.members.delete(client.id);

    // Reserve seat & live actor for 25s on unexpected disconnect so Auto-Reconnect works seamlessly!
    if (isDisconnect && member && client.reconnectToken) {
      this.reconnectTokens.set(client.reconnectToken, {
        oldClientId: client.id,
        roomCode: code,
        member: { ...member },
        wasHost,
        expiresAtMs: Date.now() + RECONNECT_GRACE_MS,
      });
    }

    if (room.phase === 'playing' && room.sim) {
      room.sim.takeOverWithBot(client.id);
    }

    if (!isDisconnect) {
      client.send({ type: 'room_left' });
    }

    const hasPendingReconnect = this.hasActiveReconnectForRoom(code);
    if (room.members.size === 0 && !(isDisconnect && hasPendingReconnect)) {
      this.stopRoomSimulation(room);
      this.rooms.delete(code);
      this.broadcastPublicRoomListToIdle();
      return;
    }

    if (room.hostClientId === client.id) {
      const nextHost = room.members.values().next().value;
      if (nextHost) {
        room.hostClientId = nextHost.clientId;
        nextHost.ready = true;
        this.appendSystemChat(room, `${nextHost.name} ได้รับสิทธิ์เป็นหัวหน้าห้อง (Host) แทน`);
      }
    }

    if (member) {
      this.appendSystemChat(room, `${member.name} ออกจากห้องแล้ว`);
    }
    this.broadcastRoomState(room);
    this.broadcastPublicRoomListToIdle();
  }

  private findOpenSlot(room: GameRoom, preferredRole?: GameRole): { role: GameRole; slotIndex: number } | null {
    const killerTaken = Array.from(room.members.values()).some((m) => m.role === 'killer');
    const takenSurv = new Set(
      Array.from(room.members.values())
        .filter((m) => m.role === 'survivor')
        .map((m) => m.slotIndex),
    );

    if (preferredRole === 'killer' && !killerTaken) {
      return { role: 'killer', slotIndex: 0 };
    }
    for (let i = 0; i < 4; i++) {
      if (!takenSurv.has(i)) return { role: 'survivor', slotIndex: i };
    }
    if (!killerTaken) {
      return { role: 'killer', slotIndex: 0 };
    }
    return null;
  }

  private selectSlot(client: ConnectedClient, role: GameRole, slotIndex?: number): void {
    if (role !== 'survivor' && role !== 'killer') return;
    const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
    if (!room || room.phase !== 'lobby') return;
    const member = room.members.get(client.id);
    if (!member) return;
    room.lastActivityMs = Date.now();

    if (role === 'killer') {
      const occupant = Array.from(room.members.values()).find((m) => m.role === 'killer' && m.clientId !== client.id);
      if (occupant) {
        client.send({ type: 'error', code: 'SLOT_TAKEN', message: `ช่อง Killer มี ${occupant.name} เลือกอยู่แล้ว` });
        return;
      }
      member.role = 'killer';
      member.slotIndex = 0;
    } else {
      const takenSurv = new Set(
        Array.from(room.members.values())
          .filter((m) => m.role === 'survivor' && m.clientId !== client.id)
          .map((m) => m.slotIndex),
      );
      let targetIdx = typeof slotIndex === 'number' && slotIndex >= 0 && slotIndex <= 3 ? Math.floor(slotIndex) : -1;
      if (targetIdx === -1 || takenSurv.has(targetIdx)) {
        targetIdx = [0, 1, 2, 3].find((i) => !takenSurv.has(i)) ?? -1;
      }
      if (targetIdx === -1) {
        client.send({ type: 'error', code: 'SLOT_TAKEN', message: 'ฝั่ง Survivor ครบ 4 คนแล้ว' });
        return;
      }
      member.role = 'survivor';
      member.slotIndex = targetIdx;
    }

    this.broadcastRoomState(room);
    this.broadcastPublicRoomListToIdle();
  }

  private updateLoadout(
    client: ConnectedClient,
    loadout: PlayerLoadout,
    perkTiers: Partial<Record<AnyPerkId, PerkTier>>,
  ): void {
    const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
    if (!room || room.phase === 'playing') return;
    const member = room.members.get(client.id);
    if (!member) return;

    member.loadout = sanitizeLoadout(loadout);
    member.perkTiers = sanitizePerkTiers(perkTiers);
    this.broadcastRoomState(room);
    this.broadcastPublicRoomListToIdle();
  }

  private updateRoomSettings(client: ConnectedClient, partial: Partial<RoomSettings>): void {
    const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
    if (!room || room.phase !== 'lobby') return;
    if (room.hostClientId !== client.id) {
      client.send({ type: 'error', code: 'NOT_HOST', message: 'เฉพาะหัวหน้าห้อง (Host) เท่านั้นที่เปลี่ยนตั้งค่าห้องได้' });
      return;
    }
    room.settings = sanitizeRoomSettings(partial, room.settings);
    this.broadcastRoomState(room);
    this.broadcastPublicRoomListToIdle();
  }

  private setReady(client: ConnectedClient, ready: boolean): void {
    const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
    if (!room || room.phase !== 'lobby') return;
    const member = room.members.get(client.id);
    if (!member) return;
    member.ready = ready;
    this.broadcastRoomState(room);
  }

  private kickMember(client: ConnectedClient, targetClientId: string): void {
    const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
    if (!room || room.phase !== 'lobby') return;
    if (room.hostClientId !== client.id) {
      client.send({ type: 'error', code: 'NOT_HOST', message: 'เฉพาะหัวหน้าห้อง (Host) เท่านั้นที่เชิญผู้เล่นออกได้' });
      return;
    }
    if (!targetClientId || targetClientId === client.id) return;
    const targetMember = room.members.get(targetClientId);
    if (!targetMember) return;

    room.members.delete(targetClientId);
    room.lastActivityMs = Date.now();
    const targetClient = this.clients.get(targetClientId);
    if (targetClient) {
      targetClient.roomCode = null;
      targetClient.send({ type: 'kicked', reason: 'หัวหน้าห้องได้เชิญคุณออกจากห้องรอ' });
      targetClient.send({ type: 'room_left' });
    }
    this.appendSystemChat(room, `${targetMember.name} ถูกหัวหน้าห้องเชิญออกจากห้อง`);
    this.broadcastRoomState(room);
    this.broadcastPublicRoomListToIdle();
  }

  private hasActiveReconnectForRoom(roomCode: string): boolean {
    const now = Date.now();
    for (const [tok, res] of this.reconnectTokens.entries()) {
      if (now > res.expiresAtMs) {
        this.reconnectTokens.delete(tok);
        continue;
      }
      if (res.roomCode === roomCode) return true;
    }
    return false;
  }

  private handleReconnect(client: ConnectedClient, token: string, playerName: string): void {
    if (!token || typeof token !== 'string') return;
    const res = this.reconnectTokens.get(token);
    if (!res || Date.now() > res.expiresAtMs) {
      this.reconnectTokens.delete(token);
      client.send({ type: 'error', code: 'RECONNECT_EXPIRED', message: 'หมดเวลาเชื่อมต่อกลับเข้าห้องเดิมแล้ว' });
      return;
    }

    const room = this.rooms.get(res.roomCode);
    if (!room) {
      this.reconnectTokens.delete(token);
      client.send({ type: 'error', code: 'ROOM_NOT_FOUND', message: 'ห้องเดิมถูกปิดไปแล้ว' });
      return;
    }

    this.reconnectTokens.delete(token);
    const cleanName = sanitizeText(playerName, 20, res.member.name);
    client.name = cleanName;
    client.roomCode = room.roomCode;
    room.lastActivityMs = Date.now();

    const restoredMember: RoomMember = {
      ...res.member,
      clientId: client.id,
      name: cleanName,
    };

    // If reconnecting into lobby and original slot got taken, pick another open slot
    if (room.phase !== 'playing') {
      const slotTaken = Array.from(room.members.values()).some(
        (m) => m.role === restoredMember.role && m.slotIndex === restoredMember.slotIndex,
      );
      if (slotTaken) {
        const open = this.findOpenSlot(room, restoredMember.role);
        if (!open) {
          client.roomCode = null;
          client.send({ type: 'error', code: 'ROOM_FULL', message: 'ห้องเต็มแล้วขณะที่คุณหลุดการเชื่อมต่อ' });
          return;
        }
        restoredMember.role = open.role;
        restoredMember.slotIndex = open.slotIndex;
      }
    }

    room.members.set(client.id, restoredMember);
    if (room.members.size === 1 || res.wasHost) {
      room.hostClientId = client.id;
    }

    if (room.phase === 'playing' && room.sim) {
      const payload = room.sim.reclaimFromBot(res.oldClientId, client.id, cleanName);
      if (payload) {
        this.broadcastRoomState(room);
        client.send({ type: 'match_start', payload });
        const scoped = room.sim.buildScopedSnapshotForClient(client.id, true);
        if (scoped) {
          client.send({ type: 'state_snapshot', snapshot: scoped.snapshot, events: scoped.events });
        }
        this.broadcastPublicRoomListToIdle();
        return;
      }
    }

    this.appendSystemChat(room, `🔄 ${cleanName} เชื่อมต่อกลับเข้าห้องสำเร็จ`);
    this.broadcastRoomState(room);
    this.broadcastPublicRoomListToIdle();
  }

  private handleChat(client: ConnectedClient, text: string): void {
    const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
    if (!room) return;
    const now = Date.now();
    if (now - client.lastChatMs < 600) return;
    client.lastChatMs = now;

    const clean = sanitizeText(text, 160);
    if (!clean) return;
    const member = room.members.get(client.id);
    room.chat.push({
      id: room.nextChatId++,
      senderName: member?.name ?? client.name,
      senderRole: member?.role ?? 'survivor',
      text: clean,
      timestamp: now,
    });
    if (room.chat.length > 32) room.chat.shift();
    this.broadcastRoomState(room);
  }

  private appendSystemChat(room: GameRoom, text: string): void {
    room.chat.push({
      id: room.nextChatId++,
      senderName: 'The Eclipse',
      senderRole: 'system',
      text,
      timestamp: Date.now(),
    });
    if (room.chat.length > 32) room.chat.shift();
  }

  private startMatch(client: ConnectedClient): void {
    const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
    if (!room || room.phase !== 'lobby') return;
    if (room.hostClientId !== client.id) {
      client.send({ type: 'error', code: 'NOT_HOST', message: 'เฉพาะหัวหน้าห้อง (Host) เท่านั้นที่กดเริ่มเกมได้' });
      return;
    }

    if (!room.settings.botBackfill && room.members.size < 5) {
      client.send({
        type: 'error',
        code: 'NEED_PLAYERS_OR_BACKFILL',
        message: 'ปิด AI Bot Backfill อยู่ — ต้องมีผู้เล่นครบ 5 คน หรือเปิด AI Bot Backfill เพื่อให้บอทเติมช่องที่ว่าง',
      });
      return;
    }

    const hostMember = room.members.get(room.hostClientId);
    const killerMember = Array.from(room.members.values()).find((m) => m.role === 'killer') ?? null;
    const chosenKillerId: KillerId = killerMember?.loadout.killerId ?? hostMember?.loadout.killerId ?? 'trapper';

    // Assemble 4 Survivors (Humans + AI Bot Backfill!)
    const survivorSpecs: SimParticipantSpec[] = [];
    for (let i = 0; i < 4; i++) {
      const def = DEFAULT_SURVIVOR_ROSTER[i];
      const m = Array.from(room.members.values()).find((x) => x.role === 'survivor' && x.slotIndex === i);
      if (m) {
        survivorSpecs.push({
          actorId: `surv_${i + 1}`,
          name: m.name,
          role: 'survivor',
          killerId: chosenKillerId,
          isBot: false,
          clientId: m.clientId,
          survivorItem: m.loadout.survivorItem,
          perks: m.loadout.survivorPerks,
          perkTiers: m.perkTiers,
          jacketColor: def.color,
        });
      } else {
        survivorSpecs.push({
          actorId: `surv_${i + 1}`,
          name: `${def.name} (บอท)`,
          role: 'survivor',
          killerId: chosenKillerId,
          isBot: true,
          clientId: null,
          survivorItem: 'none',
          perks: [],
          perkTiers: {},
          jacketColor: def.color,
        });
      }
    }

    const killerDef = KILLER_BY_ID[chosenKillerId];
    const killerSpec: SimParticipantSpec = killerMember
      ? {
          actorId: 'killer_1',
          name: `${killerMember.name} (${killerDef.nameEn})`,
          role: 'killer',
          killerId: chosenKillerId,
          isBot: false,
          clientId: killerMember.clientId,
          survivorItem: 'none',
          perks: killerMember.loadout.killerPerks,
          perkTiers: killerMember.perkTiers,
          jacketColor: 0x2a231e,
        }
      : {
          actorId: 'killer_1',
          name: `${killerDef.nameEn} (บอท)`,
          role: 'killer',
          killerId: chosenKillerId,
          isBot: true,
          clientId: null,
          survivorItem: 'none',
          perks: [],
          perkTiers: {},
          jacketColor: 0x2a231e,
        };

    const matchId = `match_${room.roomCode}_${this.matchCounter++}`;
    const mapSeed = generateRandomMapSeed();
    const chosenMapId: MapId =
      room.settings.mapId === 'random'
        ? pickRandomMapId()
        : room.settings.mapId && room.settings.mapId !== 'blackforge'
          ? room.settings.mapId
          : 'blackforge';
    room.phase = 'playing';
    room.sim = new ServerTrialSimulation(
      {
        matchId,
        roomCode: room.roomCode,
        mapId: chosenMapId,
        mapSeed,
        difficulty: room.settings.difficulty,
        genRepairSeconds: room.settings.genRepairSeconds,
        killerId: chosenKillerId,
        survivors: survivorSpecs,
        killer: killerSpec,
      },
      (endPayloads) => this.handleMatchFinished(room, endPayloads),
    );

    this.broadcastRoomState(room);
    this.broadcastPublicRoomListToIdle();

    // Send personalized match_start to every member in the room
    for (const member of room.members.values()) {
      const cli = this.clients.get(member.clientId);
      const startPayload = room.sim.buildMatchStartPayload(member.clientId);
      if (cli && startPayload) {
        cli.send({ type: 'match_start', payload: startPayload });
      }
    }

    // Broadcast initial full keyframe snapshot immediately so clients render frame 1 right away
    this.broadcastSnapshots(room, true);

    // Run drift-compensated 30 Hz physics, broadcasting delta-compressed snapshots at steady 20 Hz!
    room.lastStepTimeMs = Date.now();
    room.physicsAccumSec = 0;
    room.snapshotAccumSec = 0;
    room.simInterval = setInterval(() => this.tickRoom(room), 33);
  }

  private tickRoom(room: GameRoom): void {
    if (!room.sim || room.phase !== 'playing') {
      this.stopRoomSimulation(room);
      return;
    }

    const now = Date.now();
    // Clamp elapsed frame delta to 100ms to prevent death-spirals under shared cloud vCPU throttling
    const elapsedSec = Math.min(0.1, Math.max(0.005, (now - room.lastStepTimeMs) / 1000));
    room.lastStepTimeMs = now;
    room.physicsAccumSec += elapsedSec;

    try {
      let steps = 0;
      if (room.physicsAccumSec < FIXED_SIM_STEP_SEC) {
        // Direct step when timer fires slightly early or when invoked synchronously in unit tests
        const stepDt = room.physicsAccumSec;
        room.physicsAccumSec = 0;
        room.sim.step(stepDt);
        room.snapshotAccumSec += stepDt;
      } else {
        while (room.physicsAccumSec >= FIXED_SIM_STEP_SEC && steps < 3) {
          room.physicsAccumSec -= FIXED_SIM_STEP_SEC;
          room.sim.step(FIXED_SIM_STEP_SEC);
          room.snapshotAccumSec += FIXED_SIM_STEP_SEC;
          steps++;
          if (!room.sim || room.phase !== 'playing' || room.sim.finished) {
            break;
          }
        }
        // Drop extreme leftover accumulator if server was frozen > 100ms
        if (room.physicsAccumSec > FIXED_SIM_STEP_SEC) {
          room.physicsAccumSec = 0;
        }
      }
    } catch (err) {
      console.error(`[RoomManager] Simulation error in room ${room.roomCode}:`, err);
      this.stopRoomSimulation(room);
      room.phase = 'lobby';
      this.appendSystemChat(room, '⚠️ เกิดข้อผิดพลาดชั่วคราวในห้องจำลอง — รีเซ็ตกลับห้องรอแล้ว');
      this.broadcastRoomState(room);
      this.broadcastPublicRoomListToIdle();
      return;
    }

    // Re-check because checkMatchEnd() synchronously triggers handleMatchFinished() -> stopRoomSimulation() -> room.sim = null
    if (!room.sim || room.phase !== 'playing') {
      return;
    }

    if (room.snapshotAccumSec >= SNAPSHOT_INTERVAL_SEC || room.sim.finished) {
      room.snapshotAccumSec = Math.max(0, room.snapshotAccumSec - SNAPSHOT_INTERVAL_SEC);
      if (room.snapshotAccumSec > SNAPSHOT_INTERVAL_SEC) {
        room.snapshotAccumSec = 0;
      }
      this.broadcastSnapshots(room, false);
    }
  }

  private broadcastSnapshots(room: GameRoom, forceFull = false): void {
    if (!room.sim) return;
    for (const member of room.members.values()) {
      const cli = this.clients.get(member.clientId);
      if (!cli) continue;
      // Backpressure protection: if a client's TCP send queue is clogged, skip intermediate state snapshots
      // WITHOUT draining their queued events (so sounds/toasts/hooks are preserved and bufferbloat never builds!)
      const buffered = cli.getBufferedAmount?.() ?? 0;
      if (!forceFull && !room.sim.finished && buffered > BACKPRESSURE_SKIP_BYTES) {
        continue;
      }
      const scoped = room.sim.buildScopedSnapshotForClient(member.clientId, forceFull);
      if (scoped) {
        cli.send({
          type: 'state_snapshot',
          snapshot: scoped.snapshot,
          events: scoped.events,
        });
      }
    }
  }

  private handleMatchFinished(room: GameRoom, endPayloads: Map<string, NetMatchEndPayload>): void {
    this.broadcastSnapshots(room, true);
    this.stopRoomSimulation(room);
    room.phase = 'summary';

    for (const [clientId, payload] of endPayloads.entries()) {
      const cli = this.clients.get(clientId);
      if (cli) {
        cli.send({ type: 'match_end', payload });
      }
    }

    this.appendSystemChat(room, 'จบเกม 4v1 แล้ว! กดกลับห้องรอเพื่อเล่นรอบถัดไปได้ทันที');
    this.broadcastRoomState(room);
    this.broadcastPublicRoomListToIdle();
  }

  private returnToRoomLobby(client: ConnectedClient): void {
    const room = client.roomCode ? this.rooms.get(client.roomCode) : undefined;
    if (!room) return;
    room.lastActivityMs = Date.now();
    if (room.phase === 'summary') {
      room.phase = 'lobby';
      for (const m of room.members.values()) {
        m.ready = m.clientId === room.hostClientId;
      }
      this.broadcastRoomState(room);
      this.broadcastPublicRoomListToIdle();
    } else if (room.phase === 'lobby') {
      client.send({ type: 'room_state', room: this.buildRoomSnapshot(room) });
    }
  }

  cleanupIdleRooms(): number {
    const now = Date.now();
    for (const [tok, res] of this.reconnectTokens.entries()) {
      if (now > res.expiresAtMs) this.reconnectTokens.delete(tok);
    }
    let removed = 0;
    for (const [code, room] of this.rooms.entries()) {
      const isEmpty = room.members.size === 0 && !this.hasActiveReconnectForRoom(code);
      const isStaleLobby = room.phase !== 'playing' && now - room.lastActivityMs > IDLE_ROOM_TTL_MS;
      const isStaleMatch = room.phase === 'playing' && now - room.lastActivityMs > 45 * 60 * 1000;
      if (isEmpty || isStaleLobby || isStaleMatch) {
        this.stopRoomSimulation(room);
        for (const m of room.members.values()) {
          const cli = this.clients.get(m.clientId);
          if (cli) {
            cli.roomCode = null;
            cli.send({ type: 'room_left' });
            cli.send({ type: 'error', code: 'ROOM_EXPIRED', message: `ห้อง ${code} ถูกปิดเนื่องจากไม่มีการใช้งานเป็นเวลานาน` });
          }
        }
        this.rooms.delete(code);
        removed++;
      }
    }
    if (removed > 0) {
      this.broadcastPublicRoomListToIdle();
    }
    return removed;
  }

  private stopRoomSimulation(room: GameRoom): void {
    if (room.simInterval) {
      clearInterval(room.simInterval);
      room.simInterval = null;
    }
    room.sim = null;
  }

  private buildRoomSnapshot(room: GameRoom): RoomStateSnapshot {
    const hostMember = room.members.get(room.hostClientId);
    const killerMember = Array.from(room.members.values()).find((m) => m.role === 'killer') ?? null;
    const activeKillerId: KillerId = killerMember?.loadout.killerId ?? hostMember?.loadout.killerId ?? 'trapper';

    const survivorSlots: RoomSlotSnapshot[] = [];
    for (let i = 0; i < 4; i++) {
      const def = DEFAULT_SURVIVOR_ROSTER[i];
      const m = Array.from(room.members.values()).find((x) => x.role === 'survivor' && x.slotIndex === i);
      if (m) {
        survivorSlots.push({
          slotType: 'survivor',
          slotIndex: i,
          actorId: `surv_${i + 1}`,
          clientId: m.clientId,
          playerName: m.name,
          isBot: false,
          isHost: m.clientId === room.hostClientId,
          ready: m.ready,
          killerId: activeKillerId,
          survivorItem: m.loadout.survivorItem,
          perks: m.loadout.survivorPerks,
          connected: true,
        });
      } else {
        survivorSlots.push({
          slotType: 'survivor',
          slotIndex: i,
          actorId: `surv_${i + 1}`,
          clientId: null,
          playerName: room.settings.botBackfill ? `${def.name} (AI Bot Backfill)` : 'ว่าง (รอผู้เล่น)',
          isBot: room.settings.botBackfill,
          isHost: false,
          ready: room.settings.botBackfill,
          killerId: activeKillerId,
          survivorItem: 'none',
          perks: [],
          connected: false,
        });
      }
    }

    const killerDef = KILLER_BY_ID[activeKillerId];
    const killerSlot: RoomSlotSnapshot = killerMember
      ? {
          slotType: 'killer',
          slotIndex: 0,
          actorId: 'killer_1',
          clientId: killerMember.clientId,
          playerName: killerMember.name,
          isBot: false,
          isHost: killerMember.clientId === room.hostClientId,
          ready: killerMember.ready,
          killerId: activeKillerId,
          survivorItem: 'none',
          perks: killerMember.loadout.killerPerks,
          connected: true,
        }
      : {
          slotType: 'killer',
          slotIndex: 0,
          actorId: 'killer_1',
          clientId: null,
          playerName: room.settings.botBackfill ? `${killerDef.nameEn} (AI Bot Backfill)` : 'ว่าง (รอผู้เล่น Killer)',
          isBot: room.settings.botBackfill,
          isHost: false,
          ready: room.settings.botBackfill,
          killerId: activeKillerId,
          survivorItem: 'none',
          perks: [],
          connected: false,
        };

    return {
      roomCode: room.roomCode,
      hostClientId: room.hostClientId,
      phase: room.phase,
      settings: { ...room.settings },
      survivorSlots,
      killerSlot,
      humanCount: room.members.size,
      maxHumans: 5,
      chat: [...room.chat],
    };
  }

  private broadcastRoomState(room: GameRoom): void {
    const snap = this.buildRoomSnapshot(room);
    for (const m of room.members.values()) {
      const cli = this.clients.get(m.clientId);
      if (cli) cli.send({ type: 'room_state', room: snap });
    }
  }

  private listPublicRooms(): PublicRoomSummary[] {
    const out: PublicRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (!room.settings.isPublic) continue;
      const host = room.members.get(room.hostClientId);
      const killerMember = Array.from(room.members.values()).find((m) => m.role === 'killer');
      out.push({
        roomCode: room.roomCode,
        hostName: host?.name ?? 'Host',
        humanCount: room.members.size,
        maxHumans: 5,
        phase: room.phase,
        killerId: killerMember?.loadout.killerId ?? host?.loadout.killerId ?? 'trapper',
        difficulty: room.settings.difficulty,
        genRepairSeconds: room.settings.genRepairSeconds,
        botBackfill: room.settings.botBackfill,
        mapId: room.settings.mapId ?? 'blackforge',
      });
    }
    return out;
  }

  private broadcastPublicRoomListToIdle(): void {
    const rooms = this.listPublicRooms();
    for (const cli of this.clients.values()) {
      if (!cli.roomCode) {
        cli.send({ type: 'room_list', rooms });
      }
    }
  }

  dispose(): void {
    for (const r of this.rooms.values()) {
      this.stopRoomSimulation(r);
    }
    this.rooms.clear();
  }
}
