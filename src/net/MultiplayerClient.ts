import type { GameRole } from '../core/GameConfig';
import { DEFAULT_NATIVE_SERVER_URL, isNativeMobileApp } from '../core/MobilePlatform';
import type { AnyPerkId, PlayerLoadout } from '../perks/PerksData';
import type { PerkTier } from '../progression/ProgressionManager';
import type {
  ClientToServerMessage,
  MatchStartPayload,
  NetDiscreteAction,
  NetGameEvent,
  NetInputPacket,
  NetMatchEndPayload,
  NetWorldSnapshot,
  PublicRoomSummary,
  RoomSettings,
  RoomStateSnapshot,
  ServerToClientMessage,
} from './NetProtocol';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'error';
export type ConnectionQuality = 'good' | 'fair' | 'poor';

export interface MultiplayerListeners {
  onStatusChange?: (status: ConnectionStatus, detail?: string) => void;
  onWelcome?: (clientId: string) => void;
  onRoomList?: (rooms: PublicRoomSummary[]) => void;
  onRoomState?: (room: RoomStateSnapshot) => void;
  onRoomLeft?: () => void;
  onKicked?: (reason: string) => void;
  onReconnectFailed?: (reason: string) => void;
  onMatchStart?: (payload: MatchStartPayload) => void;
  onSnapshot?: (snapshot: NetWorldSnapshot, events: NetGameEvent[]) => void;
  onMatchEnd?: (payload: NetMatchEndPayload) => void;
  onPingUpdate?: (pingMs: number) => void;
  onError?: (code: string, message: string) => void;
}

const SERVER_URL_STORAGE_KEY = 'dbd_web3d_mp_server_url_v1';
const PLAYER_NAME_STORAGE_KEY = 'dbd_web3d_mp_player_name_v1';

export function getDefaultServerUrl(): string {
  try {
    const saved = localStorage.getItem(SERVER_URL_STORAGE_KEY);
    if (saved && saved.trim()) {
      // If running inside a native Android APK, ignore stale localhost URLs and connect straight to cloud!
      const isLocalSaved = /^wss?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(saved.trim());
      if (!(isNativeMobileApp() && isLocalSaved)) {
        return saved.trim();
      }
    }
  } catch {
    // Ignore storage errors
  }
  if (isNativeMobileApp()) {
    return DEFAULT_NATIVE_SERVER_URL;
  }
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    // Same-origin /ws works on Vite dev proxy (5174 -> 3001), unified production server (PORT), and HTTPS cloud hosts!
    if (window.location.host && window.location.protocol !== 'capacitor:') {
      return `${proto}//${window.location.host}/ws`;
    }
    const host = window.location.hostname || 'localhost';
    return `${proto}//${host}:3001/ws`;
  }
  return 'ws://localhost:3001/ws';
}

export function saveServerUrl(url: string): void {
  try {
    localStorage.setItem(SERVER_URL_STORAGE_KEY, url.trim());
  } catch {
    // Ignore
  }
}

export function getSavedPlayerName(): string {
  try {
    const saved = localStorage.getItem(PLAYER_NAME_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim().slice(0, 20);
  } catch {
    // Ignore
  }
  return `Survivor-${Math.floor(100 + Math.random() * 900)}`;
}

export function savePlayerName(name: string): void {
  try {
    localStorage.setItem(PLAYER_NAME_STORAGE_KEY, name.trim().slice(0, 20));
  } catch {
    // Ignore
  }
}

/**
 * Typed WebSocket Client for Phase 9 Online Multiplayer 4v1.
 * Handles room management, loadout sync, real-time input streaming, and RTT ping telemetry.
 */
export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<MultiplayerListeners>();
  private status: ConnectionStatus = 'disconnected';
  private serverUrl = getDefaultServerUrl();
  private playerName = getSavedPlayerName();
  private clientId: string | null = null;
  private currentRoom: RoomStateSnapshot | null = null;
  private pingMs = 0;
  private lastRttMs = 0;
  private jitterMs = 0;
  private lastServerActivityMs = 0;
  private pingIntervalId: number | null = null;
  private reconnectToken: string | null = null;
  private pendingReconnectToken: string | null = null;
  private hadActiveRoom = false;
  private intentionalDisconnect = false;
  private reconnectAttempts = 0;
  private reconnectTimerId: number | null = null;
  // Faster initial recovery retries (all 5 attempts fit comfortably inside the server's 25s grace window!)
  private readonly reconnectDelaysMs = [450, 1000, 2000, 3500, 5000];
  private static readonly MAX_INPUT_BUFFER_BYTES = 16 * 1024;
  private static readonly STALE_WATCHDOG_MS = 8500;

  subscribe(listener: MultiplayerListeners): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  getClientId(): string | null {
    return this.clientId;
  }

  getCurrentRoom(): RoomStateSnapshot | null {
    return this.currentRoom;
  }

  getPingMs(): number {
    return this.pingMs;
  }

  getJitterMs(): number {
    return this.jitterMs;
  }

  getConnectionQuality(): ConnectionQuality {
    if (this.pingMs <= 0) return 'good';
    if (this.pingMs <= 95 && this.jitterMs <= 22) return 'good';
    if (this.pingMs <= 190 && this.jitterMs <= 50) return 'fair';
    return 'poor';
  }

  getServerUrl(): string {
    return this.serverUrl;
  }

  getPlayerName(): string {
    return this.playerName;
  }

  setPlayerName(name: string): void {
    const clean = name.trim().slice(0, 20) || 'Player';
    this.playerName = clean;
    savePlayerName(clean);
    if (this.status === 'connected') {
      this.send({ type: 'hello', playerName: clean });
    }
  }

  connect(url?: string, playerName?: string): void {
    if (url) {
      this.serverUrl = url.trim();
      saveServerUrl(this.serverUrl);
    }
    if (playerName) {
      this.playerName = playerName.trim().slice(0, 20) || this.playerName;
      savePlayerName(this.playerName);
    }

    this.disconnect(true);
    this.intentionalDisconnect = false;
    this.reconnectAttempts = 0;
    this.openSocket(false);
  }

  private openSocket(isReconnect: boolean): void {
    this.clearReconnectTimer();
    if (!isReconnect) {
      this.setStatus('connecting', `กำลังเชื่อมต่อ ${this.serverUrl}...`);
    } else {
      this.setStatus(
        'reconnecting',
        `กำลังเชื่อมต่อกลับอัตโนมัติ (${this.reconnectAttempts}/${this.reconnectDelaysMs.length})...`,
      );
    }

    try {
      const ws = new WebSocket(this.serverUrl);
      this.ws = ws;

      let hadConnectionError = false;

      ws.addEventListener('open', () => {
        if (this.ws !== ws) return;
        hadConnectionError = false;
        this.reconnectAttempts = 0;
        this.lastServerActivityMs = performance.now();
        this.setStatus('connected', `เชื่อมต่อ ${this.serverUrl} แล้ว`);
        if (this.pendingReconnectToken) {
          this.send({
            type: 'reconnect',
            token: this.pendingReconnectToken,
            playerName: this.playerName,
          });
        } else {
          this.send({ type: 'hello', playerName: this.playerName });
        }
        this.startPingLoop();
      });

      ws.addEventListener('message', (ev) => {
        if (this.ws !== ws) return;
        this.lastServerActivityMs = performance.now();
        this.handleRawMessage(String(ev.data ?? ''));
      });

      ws.addEventListener('close', () => {
        if (this.ws !== ws) return;
        this.stopPingLoop();
        this.ws = null;
        this.clientId = null;

        const tokenForRetry = this.pendingReconnectToken ?? this.reconnectToken;
        if (
          !this.intentionalDisconnect &&
          this.hadActiveRoom &&
          tokenForRetry &&
          this.reconnectAttempts < this.reconnectDelaysMs.length
        ) {
          this.pendingReconnectToken = tokenForRetry;
          const delayMs = this.reconnectDelaysMs[this.reconnectAttempts];
          this.reconnectAttempts += 1;
          this.setStatus(
            'reconnecting',
            `การเชื่อมต่อหลุดชั่วคราว — กำลังเชื่อมต่อกลับ (${this.reconnectAttempts}/${this.reconnectDelaysMs.length})...`,
          );
          this.reconnectTimerId = window.setTimeout(() => {
            this.reconnectTimerId = null;
            this.openSocket(true);
          }, delayMs);
          return;
        }

        this.currentRoom = null;
        this.hadActiveRoom = false;
        this.pendingReconnectToken = null;
        this.reconnectToken = null;
        if (hadConnectionError || isReconnect) {
          this.setStatus('error', `เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (${this.serverUrl}) — ตรวจสอบว่าเซิร์ฟเวอร์เปิดอยู่`);
        } else {
          this.setStatus('disconnected', 'ตัดการเชื่อมต่อจากเซิร์ฟเวอร์แล้ว');
        }
      });

      ws.addEventListener('error', () => {
        if (this.ws !== ws) return;
        hadConnectionError = true;
        const canAutoRetry =
          !this.intentionalDisconnect &&
          this.hadActiveRoom &&
          Boolean(this.pendingReconnectToken ?? this.reconnectToken) &&
          this.reconnectAttempts < this.reconnectDelaysMs.length;
        if (!canAutoRetry) {
          this.setStatus('error', `เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ (${this.serverUrl}) — ตรวจสอบว่าเซิร์ฟเวอร์เปิดอยู่`);
        }
      });
    } catch (err) {
      this.setStatus('error', `URL เซิร์ฟเวอร์ไม่ถูกต้อง: ${(err as Error).message}`);
    }
  }

  disconnect(silent = false): void {
    this.intentionalDisconnect = true;
    this.clearReconnectTimer();
    this.stopPingLoop();
    if (this.ws) {
      const prev = this.ws;
      this.ws = null;
      try {
        prev.close();
      } catch {
        // Ignore
      }
    }
    this.clientId = null;
    this.currentRoom = null;
    this.reconnectToken = null;
    this.pendingReconnectToken = null;
    this.hadActiveRoom = false;
    this.reconnectAttempts = 0;
    if (!silent) {
      this.setStatus('disconnected');
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimerId !== null) {
      window.clearTimeout(this.reconnectTimerId);
      this.reconnectTimerId = null;
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.lastServerActivityMs = performance.now();
    this.send({ type: 'ping', clientTime: performance.now() });
    this.pingIntervalId = window.setInterval(() => {
      if (this.status !== 'connected' || !this.ws) return;
      const now = performance.now();
      // Stale connection watchdog: if server goes completely silent for >8.5s (half-open mobile/Wi-Fi drop),
      // force-close immediately so fast auto-reconnect reclaims the actor within the 25s grace window!
      if (this.lastServerActivityMs > 0 && now - this.lastServerActivityMs > MultiplayerClient.STALE_WATCHDOG_MS) {
        try {
          this.ws.close(4000, 'Stale connection watchdog');
        } catch {
          // Ignore
        }
        return;
      }
      this.send({ type: 'ping', clientTime: now });
    }, 2000);
  }

  private stopPingLoop(): void {
    if (this.pingIntervalId !== null) {
      window.clearInterval(this.pingIntervalId);
      this.pingIntervalId = null;
    }
  }

  private setStatus(status: ConnectionStatus, detail?: string): void {
    this.status = status;
    for (const l of this.listeners) {
      l.onStatusChange?.(status, detail);
    }
  }

  private send(msg: ClientToServerMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  private handleRawMessage(raw: string): void {
    let msg: ServerToClientMessage;
    try {
      msg = JSON.parse(raw) as ServerToClientMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'welcome':
        this.clientId = msg.clientId;
        this.reconnectToken = msg.reconnectToken ?? null;
        for (const l of this.listeners) l.onWelcome?.(msg.clientId);
        break;
      case 'room_list':
        for (const l of this.listeners) l.onRoomList?.(msg.rooms);
        break;
      case 'room_state':
        this.currentRoom = msg.room;
        this.hadActiveRoom = true;
        this.pendingReconnectToken = null;
        for (const l of this.listeners) l.onRoomState?.(msg.room);
        break;
      case 'room_left':
        this.currentRoom = null;
        this.hadActiveRoom = false;
        this.pendingReconnectToken = null;
        for (const l of this.listeners) l.onRoomLeft?.();
        break;
      case 'kicked':
        this.currentRoom = null;
        this.hadActiveRoom = false;
        this.pendingReconnectToken = null;
        for (const l of this.listeners) l.onKicked?.(msg.reason);
        break;
      case 'match_start':
        this.hadActiveRoom = true;
        this.pendingReconnectToken = null;
        for (const l of this.listeners) l.onMatchStart?.(msg.payload);
        break;
      case 'state_snapshot':
        for (const l of this.listeners) l.onSnapshot?.(msg.snapshot, msg.events);
        break;
      case 'game_events':
        // Standalone events if sent outside snapshots
        break;
      case 'match_end':
        for (const l of this.listeners) l.onMatchEnd?.(msg.payload);
        break;
      case 'pong': {
        const rawRtt = performance.now() - msg.clientTime;
        if (!Number.isFinite(rawRtt) || rawRtt < 0 || rawRtt > 15_000) break;
        const rtt = Math.max(1, Math.round(rawRtt));
        if (this.lastRttMs > 0) {
          const delta = Math.abs(rtt - this.lastRttMs);
          this.jitterMs = Math.round(this.jitterMs * 0.75 + delta * 0.25);
        }
        this.lastRttMs = rtt;
        this.pingMs = this.pingMs === 0 ? rtt : Math.round(this.pingMs * 0.7 + rtt * 0.3);
        for (const l of this.listeners) l.onPingUpdate?.(this.pingMs);
        break;
      }
      case 'error': {
        const wasReconnecting = this.pendingReconnectToken !== null;
        if (
          wasReconnecting &&
          (msg.code === 'RECONNECT_EXPIRED' || msg.code === 'ROOM_NOT_FOUND' || msg.code === 'ROOM_FULL')
        ) {
          this.pendingReconnectToken = null;
          this.hadActiveRoom = false;
          this.currentRoom = null;
          this.send({ type: 'hello', playerName: this.playerName });
          for (const l of this.listeners) {
            l.onReconnectFailed?.(msg.message);
            l.onRoomLeft?.();
          }
        }
        for (const l of this.listeners) l.onError?.(msg.code, msg.message);
        break;
      }
    }
  }

  // Room & Match API
  listRooms(): void {
    this.send({ type: 'list_rooms' });
  }

  createRoom(
    settings: RoomSettings,
    loadout: PlayerLoadout,
    perkTiers: Partial<Record<AnyPerkId, PerkTier>>,
    preferredRole?: GameRole,
  ): void {
    this.send({
      type: 'create_room',
      playerName: this.playerName,
      settings,
      loadout,
      perkTiers,
      preferredRole,
    });
  }

  joinRoom(
    roomCode: string,
    loadout: PlayerLoadout,
    perkTiers: Partial<Record<AnyPerkId, PerkTier>>,
    preferredRole?: GameRole,
  ): void {
    this.send({
      type: 'join_room',
      roomCode: roomCode.trim().toUpperCase(),
      playerName: this.playerName,
      loadout,
      perkTiers,
      preferredRole,
    });
  }

  leaveRoom(): void {
    this.hadActiveRoom = false;
    this.pendingReconnectToken = null;
    this.send({ type: 'leave_room' });
  }

  kickMember(targetClientId: string): void {
    this.send({ type: 'kick_member', targetClientId });
  }

  selectSlot(role: GameRole, slotIndex?: number): void {
    this.send({ type: 'select_slot', role, slotIndex });
  }

  updateLoadout(loadout: PlayerLoadout, perkTiers: Partial<Record<AnyPerkId, PerkTier>>): void {
    this.send({ type: 'update_loadout', loadout, perkTiers });
  }

  updateRoomSettings(settings: Partial<RoomSettings>): void {
    this.send({ type: 'update_room_settings', settings });
  }

  setReady(ready: boolean): void {
    this.send({ type: 'set_ready', ready });
  }

  sendChat(text: string): void {
    const clean = text.trim();
    if (clean) this.send({ type: 'chat', text: clean });
  }

  startMatch(): void {
    this.send({ type: 'start_match' });
  }

  returnToRoomLobby(): void {
    this.send({ type: 'return_to_room_lobby' });
  }

  sendInput(input: NetInputPacket): void {
    // Upstream backpressure guard: skip redundant continuous input frames if browser WebSocket buffer is congested
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.ws.bufferedAmount > MultiplayerClient.MAX_INPUT_BUFFER_BYTES) return;
    this.send({ type: 'input', input });
  }

  sendAction(kind: NetDiscreteAction): void {
    this.send({ type: 'action', kind });
  }
}
