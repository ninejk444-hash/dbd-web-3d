import type { BotDifficulty, GameRole, KillerId, MapId } from '../core/GameConfig';
import { CLOUD_SERVER_PRESETS } from '../core/MobilePlatform';
import { ITEM_BY_ID } from '../items/ItemsData';
import { KILLER_BY_ID, KILLERS_LIST } from '../killers/KillersData';
import type { ConnectionStatus, MultiplayerClient } from '../net/MultiplayerClient';
import type { PublicRoomSummary, RoomSettings, RoomSlotSnapshot, RoomStateSnapshot } from '../net/NetProtocol';
import { ALL_PERKS_MAP, type AnyPerkId, type PlayerLoadout } from '../perks/PerksData';
import type { PerkTier, ProgressionManager } from '../progression/ProgressionManager';
import { getMapLayout, MAPS_LIST } from '../world/MapLayoutData';
import { DBD_MENU_ICONS, getItemIcon, getKillerIcon, getPerkIcon } from './DbdIcons';

export interface MultiplayerLobbyCallbacks {
  getLoadout: () => PlayerLoadout;
  getProgression: () => ProgressionManager;
  onSelectKillerId: (id: KillerId) => void;
  onOpenLoadout: (tab?: GameRole) => void;
  onToast: (msg: string, duration?: number) => void;
  onClose: () => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback for non-HTTPS LAN URLs
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

/**
 * Custom Ritual 4v1 Online Multiplayer Lobby Modal (Kill Your Friends / Authoritative WebSocket).
 */
export class MultiplayerLobbyUI {
  private backdropEl: HTMLElement;
  private net: MultiplayerClient;
  private callbacks: MultiplayerLobbyCallbacks;
  private unsubscribeNet: () => void;

  private isOpen = false;
  private status: ConnectionStatus = 'disconnected';
  private statusDetail = 'ยังไม่ได้เชื่อมต่อเซิร์ฟเวอร์';
  private publicRooms: PublicRoomSummary[] = [];
  private room: RoomStateSnapshot | null = null;
  private pingMs = 0;

  private createRole: GameRole = 'survivor';
  private createSettings: RoomSettings = {
    difficulty: 'normal',
    genRepairSeconds: 60,
    botBackfill: true,
    isPublic: true,
    mapId: 'blackforge',
  };

  private nameInput!: HTMLInputElement;
  private urlInput!: HTMLInputElement;
  private connectBtn!: HTMLButtonElement;
  private statusPillEl!: HTMLElement;
  private browserViewEl!: HTMLElement;
  private roomViewEl!: HTMLElement;
  private publicRoomsListEl!: HTMLElement;
  private joinCodeInput!: HTMLInputElement;
  private roomCodeValueEl!: HTMLElement;
  private roomMetaBadgesEl!: HTMLElement;
  private survSlotsEl!: HTMLElement;
  private killerSlotEl!: HTMLElement;
  private hostControlsEl!: HTMLElement;
  private chatLogEl!: HTMLElement;
  private chatInput!: HTMLInputElement;
  private readyOrStartBtn!: HTMLButtonElement;
  private readyGuestBtn!: HTMLButtonElement;
  private pendingInviteCode: string | null = null;
  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.isOpen) {
      // Do not close if Loadout or Bloodweb is open on top of us
      const loadoutOpen = !document.getElementById('dbd-loadout-modal')?.classList.contains('hidden');
      const bwOpen = !document.getElementById('dbd-bloodweb-modal')?.classList.contains('hidden');
      const setOpen = !document.getElementById('dbd-settings-modal')?.classList.contains('hidden');
      if (loadoutOpen || bwOpen || setOpen) return;
      this.close();
    }
  };

  constructor(parent: HTMLElement, net: MultiplayerClient, callbacks: MultiplayerLobbyCallbacks) {
    this.net = net;
    this.callbacks = callbacks;

    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'dbd-mp-modal';
    this.backdropEl.className = 'manual-modal-backdrop mp-modal-backdrop hidden';
    this.backdropEl.innerHTML = this.buildTemplate();
    parent.appendChild(this.backdropEl);

    this.bindDomRefs();
    this.bindEvents();

    this.unsubscribeNet = this.net.subscribe({
      onStatusChange: (status, detail) => {
        this.status = status;
        if (detail) this.statusDetail = detail;
        this.renderConnectionBar();
        this.renderViews();
      },
      onWelcome: () => {
        this.renderConnectionBar();
        this.net.listRooms();
        if (this.pendingInviteCode) {
          const code = this.pendingInviteCode;
          this.pendingInviteCode = null;
          this.joinCodeInput.value = code;
          this.net.setPlayerName(this.nameInput.value);
          this.net.joinRoom(code, this.callbacks.getLoadout(), this.collectPerkTiers());
        }
      },
      onRoomList: (rooms) => {
        this.publicRooms = rooms;
        this.renderPublicRooms();
      },
      onRoomState: (room) => {
        this.room = room;
        this.renderViews();
      },
      onRoomLeft: () => {
        this.room = null;
        this.renderViews();
        this.net.listRooms();
      },
      onKicked: (reason) => {
        this.room = null;
        this.renderViews();
        this.callbacks.onToast(`🚫 ${reason}`, 3.6);
      },
      onReconnectFailed: (reason) => {
        this.room = null;
        this.renderViews();
        this.callbacks.onToast(`⚠️ ${reason}`, 3.4);
      },
      onPingUpdate: (ms) => {
        this.pingMs = ms;
        this.renderConnectionBar();
      },
      onError: (_code, message) => {
        this.callbacks.onToast(message, 3.2);
      },
    });
  }

  private buildTemplate(): string {
    return `
      <div class="dbd-modal mp-modal-card">
        <div class="studio-header">
          <div>
            <div class="studio-kicker">CUSTOM RITUAL // ONLINE 4v1 MULTIPLAYER</div>
            <h2 class="studio-title">ห้องพิธีกรรมออนไลน์ 4v1 — สร้างห้อง / เข้าร่วมด้วยรหัส &amp; AI Backfill</h2>
          </div>
          <button id="btn-mp-close" class="studio-icon-btn" title="ปิดหน้าต่าง">✕</button>
        </div>

        <!-- Connection & Identity Bar -->
        <div class="mp-connect-bar">
          <div class="mp-field">
            <label for="mp-player-name">ชื่อผู้เล่น (SURVIVOR / KILLER TAG)</label>
            <input id="mp-player-name" type="text" maxlength="20" value="${escapeHtml(this.net.getPlayerName())}" placeholder="ชื่อของคุณ..." />
          </div>
          <div class="mp-field mp-field-url">
            <label for="mp-server-url">เซิร์ฟเวอร์ (WEBSOCKET REALM URL)</label>
            <input id="mp-server-url" type="text" value="${escapeHtml(this.net.getServerUrl())}" placeholder="wss://dbd-web-3d-1.onrender.com/ws" />
            <div class="mp-preset-chips">
              ${CLOUD_SERVER_PRESETS.map(
                (p) => `<button type="button" class="mp-preset-chip" data-server-url="${p.url}">${p.labelTh}</button>`,
              ).join('')}
            </div>
          </div>
          <button id="btn-mp-connect" class="mini-btn primary mp-connect-btn">เชื่อมต่อ</button>
          <div id="mp-status-pill" class="mp-status-pill disconnected">OFFLINE</div>
        </div>

        <!-- VIEW A: ROOM BROWSER -->
        <div id="mp-browser-view" class="mp-browser-grid">
          <div class="mp-panel">
            <div class="mp-panel-head">
              <h3>สร้างห้องพิธีกรรมใหม่ (CREATE 4v1)</h3>
              <span class="mp-badge">HOST</span>
            </div>

            <div class="mp-config-row">
              <span>ฝั่งเริ่มต้นของคุณ:</span>
              <div class="pill-toggle-group" id="mp-create-role">
                <button class="toggle-pill active" data-role="survivor">${DBD_MENU_ICONS.survivorRole} Survivor</button>
                <button class="toggle-pill" data-role="killer">${DBD_MENU_ICONS.killerRole} Killer</button>
              </div>
            </div>

            <div class="mp-config-row">
              <span>แผนที่ (MAP):</span>
              <div class="pill-toggle-group" id="mp-create-map">
                ${MAPS_LIST.map(
                  (m) =>
                    `<button class="toggle-pill ${m.id === 'blackforge' ? 'active' : ''}" data-map="${m.id}" title="${m.descTh}">${m.shortLabelTh}</button>`,
                ).join('')}
                <button class="toggle-pill" data-map="random">สุ่ม</button>
              </div>
            </div>

            <div class="mp-config-row">
              <span>ความยาก AI Backfill:</span>
              <div class="pill-toggle-group" id="mp-create-diff">
                <button class="toggle-pill" data-diff="easy">ง่าย</button>
                <button class="toggle-pill active" data-diff="normal">ปานกลาง</button>
                <button class="toggle-pill" data-diff="hard">ยาก</button>
              </div>
            </div>

            <div class="mp-config-row">
              <span>เวลาซ่อมไฟ:</span>
              <div class="pill-toggle-group" id="mp-create-gentime">
                <button class="toggle-pill active" data-gentime="60">60 วิ</button>
                <button class="toggle-pill" data-gentime="90">90 วิ (ต้นฉบับ)</button>
              </div>
            </div>

            <div class="mp-config-row">
              <span>AI Bot Backfill (เติมช่องว่างอัตโนมัติ):</span>
              <div class="pill-toggle-group" id="mp-create-backfill">
                <button class="toggle-pill active" data-val="on">เปิดใช้งาน</button>
                <button class="toggle-pill" data-val="off">ปิด (ครบ 5 คนจริง)</button>
              </div>
            </div>

            <div class="mp-config-row">
              <span>การมองเห็นห้อง:</span>
              <div class="pill-toggle-group" id="mp-create-public">
                <button class="toggle-pill active" data-val="public">สาธารณะ</button>
                <button class="toggle-pill" data-val="private">ส่วนตัว (ใช้รหัส)</button>
              </div>
            </div>

            <button id="btn-mp-create-room" class="drawer-launch-btn killer mp-big-btn">
              <span class="dl-icon">${DBD_MENU_ICONS.multiplayer}</span>
              <span>
                <strong>สร้างห้องออนไลน์ 4v1 (CREATE ROOM)</strong>
                <small>รับรหัสห้อง 6 หลักสำหรับชวนเพื่อนเข้าสู่หมอกพร้อมกันทันที</small>
              </span>
            </button>
          </div>

          <div class="mp-panel">
            <div class="mp-panel-head">
              <h3>เข้าร่วมห้องด้วยรหัส (JOIN BY CODE)</h3>
              <button id="btn-mp-refresh-rooms" class="mini-btn">รีเฟรช</button>
            </div>

            <div class="mp-join-row">
              <input id="mp-join-code" type="text" maxlength="8" placeholder="กรอกรหัสห้อง เช่น FOG7K2" />
              <button id="btn-mp-join-code" class="mini-btn primary">เข้าห้อง</button>
            </div>

            <div class="mp-subhead">OPEN PUBLIC ROOMS // ห้องสาธารณะที่เปิดอยู่</div>
            <div id="mp-public-rooms-list" class="mp-rooms-list">
              <div class="mp-empty-hint">กดเชื่อมต่อเซิร์ฟเวอร์เพื่อดูรายการห้องออนไลน์...</div>
            </div>

            <div class="mp-server-hint">
              <strong>วิธีเล่นกับเพื่อน (LAN / Online):</strong> รัน <code>npm start</code> (โหมดผลิต) หรือ <code>npm run dev:all</code> (โหมดพัฒนา) แล้วแชร์ลิงก์ห้อง <code>?room=CODE</code> ให้เพื่อนเข้าเล่น 4v1 ได้ทันที
            </div>
          </div>
        </div>

        <!-- VIEW B: ACTIVE 4v1 ROOM LOBBY -->
        <div id="mp-room-view" class="mp-room-view hidden">
          <div class="mp-room-topbar">
            <div class="mp-code-box">
              <span class="mp-code-lbl">ROOM CODE</span>
              <strong id="mp-room-code-val">------</strong>
              <button id="btn-mp-copy-code" class="mini-btn">คัดลอกรหัส</button>
              <button id="btn-mp-copy-link" class="mini-btn">คัดลอกลิงก์ชวน</button>
            </div>
            <div id="mp-room-meta-badges" class="mp-room-badges"></div>
            <div class="mp-room-top-actions">
              <button id="btn-mp-open-loadout" class="mini-btn">${DBD_MENU_ICONS.loadout} ปรับ Loadout</button>
              <button id="btn-mp-leave-room" class="mini-btn danger">ออกจากห้อง</button>
            </div>
          </div>

          <div class="mp-lobby-main">
            <div class="mp-slots-col">
              <div class="mp-col-title">SURVIVORS (4 ช่อง) — คลิกช่องว่างเพื่อย้ายฝั่ง</div>
              <div id="mp-surv-slots" class="mp-surv-slots"></div>

              <div class="mp-col-title" style="margin-top:10px">THE KILLER (1 ช่อง)</div>
              <div id="mp-killer-slot"></div>
            </div>

            <div class="mp-side-col">
              <div id="mp-host-controls" class="mp-host-controls"></div>

              <div class="mp-chat-box">
                <div class="mp-col-title">ROOM CHAT // สื่อสารก่อนเข้าสู่หมอก</div>
                <div id="mp-chat-log" class="mp-chat-log"></div>
                <div class="mp-chat-input-row">
                  <input id="mp-chat-input" type="text" maxlength="160" placeholder="พิมพ์ข้อความคุยกับเพื่อนในห้อง..." />
                  <button id="btn-mp-chat-send" class="mini-btn primary">ส่ง</button>
                </div>
              </div>
            </div>
          </div>

          <div class="mp-room-footer">
            <div class="mp-anticheat-pill">AUTHORITATIVE SERVER // ตรวจสอบความเร็ว, ระยะตี, Skill Check และ Loadout ฝั่งเซิร์ฟเวอร์</div>
            <div class="mp-footer-btns">
              <button id="btn-mp-ready-guest" class="mini-btn primary hidden">✓ พร้อมเล่น (READY)</button>
              <button id="btn-mp-start-match" class="dbd-role-btn killer compact-btn hidden">${DBD_MENU_ICONS.play}<span>เริ่มเกมออนไลน์ 4v1</span></button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private bindDomRefs(): void {
    this.nameInput = this.backdropEl.querySelector('#mp-player-name')!;
    this.urlInput = this.backdropEl.querySelector('#mp-server-url')!;
    this.connectBtn = this.backdropEl.querySelector('#btn-mp-connect')!;
    this.statusPillEl = this.backdropEl.querySelector('#mp-status-pill')!;
    this.browserViewEl = this.backdropEl.querySelector('#mp-browser-view')!;
    this.roomViewEl = this.backdropEl.querySelector('#mp-room-view')!;
    this.publicRoomsListEl = this.backdropEl.querySelector('#mp-public-rooms-list')!;
    this.joinCodeInput = this.backdropEl.querySelector('#mp-join-code')!;
    this.roomCodeValueEl = this.backdropEl.querySelector('#mp-room-code-val')!;
    this.roomMetaBadgesEl = this.backdropEl.querySelector('#mp-room-meta-badges')!;
    this.survSlotsEl = this.backdropEl.querySelector('#mp-surv-slots')!;
    this.killerSlotEl = this.backdropEl.querySelector('#mp-killer-slot')!;
    this.hostControlsEl = this.backdropEl.querySelector('#mp-host-controls')!;
    this.chatLogEl = this.backdropEl.querySelector('#mp-chat-log')!;
    this.chatInput = this.backdropEl.querySelector('#mp-chat-input')!;
    this.readyOrStartBtn = this.backdropEl.querySelector('#btn-mp-start-match')!;
    this.readyGuestBtn = this.backdropEl.querySelector('#btn-mp-ready-guest')!;
  }

  private bindEvents(): void {
    this.backdropEl.querySelector('#btn-mp-close')?.addEventListener('click', () => this.close());
    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) this.close();
    });
    window.addEventListener('keydown', this.onKeyDown);

    this.connectBtn.addEventListener('click', () => {
      this.net.connect(this.urlInput.value, this.nameInput.value);
    });
    this.backdropEl.querySelectorAll<HTMLButtonElement>('.mp-preset-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const url = chip.dataset.serverUrl;
        if (!url) return;
        this.urlInput.value = url;
        this.net.connect(url, this.nameInput.value);
      });
    });
    this.nameInput.addEventListener('change', () => {
      this.net.setPlayerName(this.nameInput.value);
    });

    this.backdropEl.querySelectorAll<HTMLButtonElement>('#mp-create-role .toggle-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.createRole = btn.dataset.role as GameRole;
        this.backdropEl.querySelectorAll('#mp-create-role .toggle-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });
    this.backdropEl.querySelectorAll<HTMLButtonElement>('#mp-create-map .toggle-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.createSettings.mapId = btn.dataset.map as MapId | 'random';
        this.backdropEl.querySelectorAll('#mp-create-map .toggle-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });
    this.backdropEl.querySelectorAll<HTMLButtonElement>('#mp-create-diff .toggle-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.createSettings.difficulty = btn.dataset.diff as BotDifficulty;
        this.backdropEl.querySelectorAll('#mp-create-diff .toggle-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });
    this.backdropEl.querySelectorAll<HTMLButtonElement>('#mp-create-gentime .toggle-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.createSettings.genRepairSeconds = Number(btn.dataset.gentime) === 90 ? 90 : 60;
        this.backdropEl.querySelectorAll('#mp-create-gentime .toggle-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });
    this.backdropEl.querySelectorAll<HTMLButtonElement>('#mp-create-backfill .toggle-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.createSettings.botBackfill = btn.dataset.val === 'on';
        this.backdropEl.querySelectorAll('#mp-create-backfill .toggle-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });
    this.backdropEl.querySelectorAll<HTMLButtonElement>('#mp-create-public .toggle-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.createSettings.isPublic = btn.dataset.val === 'public';
        this.backdropEl.querySelectorAll('#mp-create-public .toggle-pill').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    this.backdropEl.querySelector('#btn-mp-create-room')?.addEventListener('click', () => {
      if (this.status !== 'connected') {
        this.callbacks.onToast('กรุณาเชื่อมต่อเซิร์ฟเวอร์ก่อนสร้างห้อง (รัน npm run server)', 3.0);
        this.net.connect(this.urlInput.value, this.nameInput.value);
        return;
      }
      this.net.setPlayerName(this.nameInput.value);
      this.net.createRoom(
        { ...this.createSettings },
        this.callbacks.getLoadout(),
        this.collectPerkTiers(),
        this.createRole,
      );
    });

    const doJoinByCode = () => {
      const code = this.joinCodeInput.value.trim().toUpperCase();
      if (!code) {
        this.callbacks.onToast('กรุณากรอกรหัสห้อง 6 หลัก', 2.2);
        return;
      }
      if (this.status !== 'connected') {
        this.callbacks.onToast('กรุณาเชื่อมต่อเซิร์ฟเวอร์ก่อนเข้าร่วมห้อง', 2.6);
        return;
      }
      this.net.setPlayerName(this.nameInput.value);
      this.net.joinRoom(code, this.callbacks.getLoadout(), this.collectPerkTiers());
    };

    this.backdropEl.querySelector('#btn-mp-join-code')?.addEventListener('click', doJoinByCode);
    this.joinCodeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doJoinByCode();
    });
    this.backdropEl.querySelector('#btn-mp-refresh-rooms')?.addEventListener('click', () => {
      this.net.listRooms();
    });

    this.backdropEl.querySelector('#btn-mp-copy-code')?.addEventListener('click', async () => {
      if (!this.room) return;
      const ok = await copyTextSafe(this.room.roomCode);
      this.callbacks.onToast(
        ok
          ? `คัดลอกรหัสห้อง ${this.room.roomCode} แล้ว — ส่งให้เพื่อนเข้าห้องได้เลย`
          : `รหัสห้องของคุณคือ ${this.room.roomCode} (คัดลอกด้วยมือหากเบราว์เซอร์บล็อก)`,
        2.8,
      );
    });

    this.backdropEl.querySelector('#btn-mp-copy-link')?.addEventListener('click', async () => {
      if (!this.room) return;
      const inviteUrl = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(this.room.roomCode)}`;
      const ok = await copyTextSafe(inviteUrl);
      this.callbacks.onToast(
        ok ? `คัดลอกลิงก์เชิญเข้าห้อง ${this.room.roomCode} แล้ว!` : `ลิงก์ห้อง: ${inviteUrl}`,
        3.0,
      );
    });

    this.backdropEl.querySelector('#btn-mp-open-loadout')?.addEventListener('click', () => {
      const myRole = this.getMySlot()?.slotType ?? 'survivor';
      this.callbacks.onOpenLoadout(myRole);
    });

    this.backdropEl.querySelector('#btn-mp-leave-room')?.addEventListener('click', () => {
      this.net.leaveRoom();
    });

    const sendChat = () => {
      const txt = this.chatInput.value.trim();
      if (!txt) return;
      this.net.sendChat(txt);
      this.chatInput.value = '';
    };
    this.backdropEl.querySelector('#btn-mp-chat-send')?.addEventListener('click', sendChat);
    this.chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendChat();
    });

    this.readyGuestBtn.addEventListener('click', () => {
      const mySlot = this.getMySlot();
      if (!mySlot) return;
      this.net.setReady(!mySlot.ready);
    });

    this.readyOrStartBtn.addEventListener('click', () => {
      this.net.startMatch();
    });
  }

  private collectPerkTiers(): Partial<Record<AnyPerkId, PerkTier>> {
    return { ...this.callbacks.getProgression().getProfile().perkTiers };
  }

  private getMySlot(): RoomSlotSnapshot | null {
    if (!this.room) return null;
    const myId = this.net.getClientId();
    if (!myId) return null;
    if (this.room.killerSlot.clientId === myId) return this.room.killerSlot;
    return this.room.survivorSlots.find((s) => s.clientId === myId) ?? null;
  }

  syncLoadoutIfInRoom(): void {
    if (this.room && this.status === 'connected') {
      this.net.updateLoadout(this.callbacks.getLoadout(), this.collectPerkTiers());
    }
  }

  open(autoConnect = true, inviteRoomCode?: string): void {
    this.isOpen = true;
    this.backdropEl.classList.remove('hidden');
    if (inviteRoomCode) {
      const clean = inviteRoomCode.trim().toUpperCase();
      if (clean) {
        this.joinCodeInput.value = clean;
        this.pendingInviteCode = clean;
      }
    }
    this.room = this.net.getCurrentRoom();
    this.status = this.net.getStatus();
    this.renderConnectionBar();
    this.renderViews();

    if (autoConnect && (this.status === 'disconnected' || this.status === 'error')) {
      this.net.connect(this.urlInput.value, this.nameInput.value);
    } else if (this.status === 'connected') {
      this.net.listRooms();
      if (this.pendingInviteCode) {
        const code = this.pendingInviteCode;
        this.pendingInviteCode = null;
        this.net.setPlayerName(this.nameInput.value);
        this.net.joinRoom(code, this.callbacks.getLoadout(), this.collectPerkTiers());
      }
    }
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.backdropEl.classList.add('hidden');
    this.callbacks.onClose();
  }

  isModalOpen(): boolean {
    return this.isOpen;
  }

  private renderConnectionBar(): void {
    this.statusPillEl.className = `mp-status-pill ${this.status}`;
    if (this.status === 'connected') {
      const jitter = this.net.getJitterMs();
      const q = this.net.getConnectionQuality();
      const qIcon = q === 'poor' ? '🔴' : q === 'fair' ? '🟡' : '🟢';
      const jitterText = jitter > 0 ? ` ±${jitter}ms` : '';
      const pingText = this.pingMs > 0 ? ` • ${qIcon} ${this.pingMs}ms${jitterText}` : '';
      this.statusPillEl.textContent = `CONNECTED${pingText}`;
      this.connectBtn.textContent = 'เชื่อมใหม่';
    } else if (this.status === 'connecting') {
      this.statusPillEl.textContent = 'CONNECTING...';
      this.connectBtn.textContent = 'กำลังต่อ...';
    } else if (this.status === 'reconnecting') {
      this.statusPillEl.textContent = 'RECONNECTING...';
      this.connectBtn.textContent = 'เชื่อมใหม่';
    } else if (this.status === 'error') {
      this.statusPillEl.textContent = 'OFFLINE (เปิด npm run server ก่อน)';
      this.connectBtn.textContent = 'ลองใหม่';
    } else {
      this.statusPillEl.textContent = this.statusDetail;
      this.connectBtn.textContent = 'เชื่อมต่อ';
    }
  }

  private renderViews(): void {
    const inRoom = this.room !== null && (this.status === 'connected' || this.status === 'reconnecting');
    this.browserViewEl.classList.toggle('hidden', inRoom);
    this.roomViewEl.classList.toggle('hidden', !inRoom);

    if (inRoom && this.room) {
      this.renderActiveRoom(this.room);
    } else {
      this.renderPublicRooms();
    }
  }

  private renderPublicRooms(): void {
    if (this.status !== 'connected') {
      this.publicRoomsListEl.innerHTML = `
        <div class="mp-empty-hint">
          ยังไม่ได้เชื่อมต่อเซิร์ฟเวอร์ — รันคำสั่ง <code>npm run server</code> แล้วกดปุ่ม <strong>เชื่อมต่อ</strong> ด้านบน
        </div>
      `;
      return;
    }
    if (this.publicRooms.length === 0) {
      this.publicRoomsListEl.innerHTML = `
        <div class="mp-empty-hint">ยังไม่มีห้องสาธารณะในขณะนี้ — กดสร้างห้องใหม่ทางด้านซ้ายได้เลย</div>
      `;
      return;
    }

    this.publicRoomsListEl.innerHTML = this.publicRooms
      .map((r) => {
        const kDef = KILLER_BY_ID[r.killerId];
        const mapLabel = r.mapId === 'random' ? 'สุ่มแผนที่' : getMapLayout(r.mapId).shortLabelTh;
        const statusTxt =
          r.phase === 'playing'
            ? 'IN TRIAL'
            : r.phase === 'summary'
              ? 'SUMMARY'
              : r.humanCount >= 5
                ? 'FULL'
                : 'OPEN';
        const canJoin = r.phase === 'lobby' && r.humanCount < 5;
        return `
          <div class="mp-public-room-row">
            <div class="mp-pr-info">
              <div class="mp-pr-head">
                <strong class="mp-pr-code">${escapeHtml(r.roomCode)}</strong>
                <span>โดย ${escapeHtml(r.hostName)}</span>
                <span class="mp-pr-status">${statusTxt}</span>
              </div>
              <div class="mp-pr-sub">
                ${r.humanCount}/5 ผู้เล่น • ${mapLabel} • ${kDef.nameEn} • ซ่อมไฟ ${r.genRepairSeconds} วิ • ${r.botBackfill ? 'AI Backfill' : '5 คนจริง'}
              </div>
            </div>
            <button class="mini-btn primary mp-join-public-btn" data-code="${escapeHtml(r.roomCode)}" ${canJoin ? '' : 'disabled'}>
              ${canJoin ? 'เข้าร่วม' : 'เต็ม/แข่งอยู่'}
            </button>
          </div>
        `;
      })
      .join('');

    this.publicRoomsListEl.querySelectorAll<HTMLButtonElement>('.mp-join-public-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const code = btn.dataset.code;
        if (!code) return;
        this.net.setPlayerName(this.nameInput.value);
        this.net.joinRoom(code, this.callbacks.getLoadout(), this.collectPerkTiers());
      });
    });
  }

  private renderActiveRoom(room: RoomStateSnapshot): void {
    const myId = this.net.getClientId();
    const isHost = myId === room.hostClientId;
    const diffTh = room.settings.difficulty === 'easy' ? 'ง่าย' : room.settings.difficulty === 'hard' ? 'ยาก' : 'ปานกลาง';

    const roomMapId = room.settings.mapId ?? 'blackforge';
    const roomMapLabel = roomMapId === 'random' ? 'RANDOM MAP' : getMapLayout(roomMapId).nameEn.toUpperCase();

    this.roomCodeValueEl.textContent = room.roomCode;
    this.roomMetaBadgesEl.innerHTML = `
      <span class="mp-badge">PLAYERS ${room.humanCount} / 5</span>
      <span class="mp-badge">${roomMapLabel}</span>
      <span class="mp-badge ${room.settings.botBackfill ? 'green' : ''}">${room.settings.botBackfill ? 'AI BACKFILL: ON' : 'AI BACKFILL: OFF'}</span>
      <span class="mp-badge">GEN ${room.settings.genRepairSeconds}s • AI ${diffTh}</span>
    `;

    this.survSlotsEl.innerHTML = room.survivorSlots
      .map((slot) => this.renderSlotCard(slot, myId))
      .join('');

    this.killerSlotEl.innerHTML = this.renderSlotCard(room.killerSlot, myId);

    this.backdropEl.querySelectorAll<HTMLButtonElement>('.mp-slot-switch-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const role = btn.dataset.role as GameRole;
        const idx = Number(btn.dataset.idx ?? 0);
        this.net.selectSlot(role, idx);
      });
    });

    if (isHost) {
      this.backdropEl.querySelectorAll<HTMLButtonElement>('.mp-kick-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cid = btn.dataset.clientId;
          if (cid) this.net.kickMember(cid);
        });
      });
    }

    const canPickKiller =
      room.killerSlot.clientId === myId || (isHost && room.killerSlot.clientId === null);
    if (canPickKiller) {
      this.killerSlotEl.querySelectorAll<HTMLButtonElement>('.mp-killer-pick-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const kid = btn.dataset.killer as KillerId;
          this.callbacks.onSelectKillerId(kid);
          this.syncLoadoutIfInRoom();
        });
      });
    }

    this.hostControlsEl.innerHTML = `
      <div class="mp-col-title">ROOM SETTINGS (${isHost ? 'HOST' : 'READ-ONLY'})</div>
      <div class="mp-host-grid">
        <div class="mp-config-row compact">
          <span>แผนที่:</span>
          <div class="pill-toggle-group">
            ${MAPS_LIST.map(
              (m) =>
                `<button class="toggle-pill mp-host-map ${roomMapId === m.id ? 'active' : ''}" data-map="${m.id}" ${isHost ? '' : 'disabled'}>${m.shortLabelTh}</button>`,
            ).join('')}
            <button class="toggle-pill mp-host-map ${roomMapId === 'random' ? 'active' : ''}" data-map="random" ${isHost ? '' : 'disabled'}>สุ่ม</button>
          </div>
        </div>
        <div class="mp-config-row compact">
          <span>ความยากบอท:</span>
          <div class="pill-toggle-group">
            ${(['easy', 'normal', 'hard'] as BotDifficulty[])
              .map(
                (d) =>
                  `<button class="toggle-pill mp-host-diff ${room.settings.difficulty === d ? 'active' : ''}" data-diff="${d}" ${isHost ? '' : 'disabled'}>${d === 'easy' ? 'ง่าย' : d === 'hard' ? 'ยาก' : 'ปานกลาง'}</button>`,
              )
              .join('')}
          </div>
        </div>
        <div class="mp-config-row compact">
          <span>เวลาซ่อมไฟ:</span>
          <div class="pill-toggle-group">
            <button class="toggle-pill mp-host-gen ${room.settings.genRepairSeconds === 60 ? 'active' : ''}" data-gen="60" ${isHost ? '' : 'disabled'}>60 วิ</button>
            <button class="toggle-pill mp-host-gen ${room.settings.genRepairSeconds === 90 ? 'active' : ''}" data-gen="90" ${isHost ? '' : 'disabled'}>90 วิ</button>
          </div>
        </div>
        <div class="mp-config-row compact">
          <span>AI Bot Backfill:</span>
          <div class="pill-toggle-group">
            <button class="toggle-pill mp-host-bf ${room.settings.botBackfill ? 'active' : ''}" data-val="on" ${isHost ? '' : 'disabled'}>เปิด</button>
            <button class="toggle-pill mp-host-bf ${!room.settings.botBackfill ? 'active' : ''}" data-val="off" ${isHost ? '' : 'disabled'}>ปิด</button>
          </div>
        </div>
        <div class="mp-config-row compact">
          <span>การมองเห็นห้อง:</span>
          <div class="pill-toggle-group">
            <button class="toggle-pill mp-host-pub ${room.settings.isPublic ? 'active' : ''}" data-val="public" ${isHost ? '' : 'disabled'}>สาธารณะ</button>
            <button class="toggle-pill mp-host-pub ${!room.settings.isPublic ? 'active' : ''}" data-val="private" ${isHost ? '' : 'disabled'}>ส่วนตัว</button>
          </div>
        </div>
      </div>
    `;

    if (isHost) {
      this.hostControlsEl.querySelectorAll<HTMLButtonElement>('.mp-host-map').forEach((b) => {
        b.addEventListener('click', () => {
          this.net.updateRoomSettings({ mapId: b.dataset.map as MapId | 'random' });
        });
      });
      this.hostControlsEl.querySelectorAll<HTMLButtonElement>('.mp-host-diff').forEach((b) => {
        b.addEventListener('click', () => {
          this.net.updateRoomSettings({ difficulty: b.dataset.diff as BotDifficulty });
        });
      });
      this.hostControlsEl.querySelectorAll<HTMLButtonElement>('.mp-host-gen').forEach((b) => {
        b.addEventListener('click', () => {
          this.net.updateRoomSettings({ genRepairSeconds: Number(b.dataset.gen) === 90 ? 90 : 60 });
        });
      });
      this.hostControlsEl.querySelectorAll<HTMLButtonElement>('.mp-host-bf').forEach((b) => {
        b.addEventListener('click', () => {
          this.net.updateRoomSettings({ botBackfill: b.dataset.val === 'on' });
        });
      });
      this.hostControlsEl.querySelectorAll<HTMLButtonElement>('.mp-host-pub').forEach((b) => {
        b.addEventListener('click', () => {
          this.net.updateRoomSettings({ isPublic: b.dataset.val === 'public' });
        });
      });
    }

    this.chatLogEl.innerHTML = room.chat
      .map((c) => {
        const cls = c.senderRole === 'system' ? 'sys' : c.senderRole === 'killer' ? 'killer' : 'surv';
        return `<div class="mp-chat-line ${cls}"><strong>${escapeHtml(c.senderName)}:</strong> ${escapeHtml(c.text)}</div>`;
      })
      .join('');
    this.chatLogEl.scrollTop = this.chatLogEl.scrollHeight;

    const mySlot = this.getMySlot();
    this.readyOrStartBtn.classList.toggle('hidden', !isHost);
    this.readyGuestBtn.classList.toggle('hidden', isHost || !mySlot);
    if (!isHost && mySlot) {
      this.readyGuestBtn.textContent = mySlot.ready ? '✕ ยกเลิกพร้อม (READY ✓)' : '✓ กดพร้อมเล่น (READY)';
      this.readyGuestBtn.classList.toggle('primary', !mySlot.ready);
    }
  }

  private renderSlotCard(slot: RoomSlotSnapshot, myClientId: string | null): string {
    const isMe = slot.clientId !== null && slot.clientId === myClientId;
    const isEmptyHuman = slot.clientId === null;
    const isHost = myClientId !== null && this.room?.hostClientId === myClientId;
    const kDef = KILLER_BY_ID[slot.killerId];

    const perksHtml = slot.perks
      .map((pId) => {
        const def = ALL_PERKS_MAP[pId];
        return def ? `<span class="mp-perk-chip" title="${def.nameEn}">${getPerkIcon(pId)}</span>` : '';
      })
      .join('');

    const itemHtml =
      slot.slotType === 'survivor' && !isEmptyHuman && slot.survivorItem !== 'none'
        ? `<span class="mp-item-chip">${getItemIcon(slot.survivorItem)} ${ITEM_BY_ID[slot.survivorItem].nameEn}</span>`
        : '';

    const killerPickBar =
      slot.slotType === 'killer' && (isMe || (isHost && isEmptyHuman))
        ? `<div class="mp-killer-picker">${KILLERS_LIST.map(
            (k) =>
              `<button class="toggle-pill mp-killer-pick-btn ${slot.killerId === k.id ? 'active' : ''}" data-killer="${k.id}">${getKillerIcon(k.id)} ${k.nameEn.replace('The ', '')}</button>`,
          ).join('')}</div>`
        : '';

    const slotGlyph =
      slot.slotType === 'killer'
        ? getKillerIcon(slot.killerId)
        : isEmptyHuman
          ? DBD_MENU_ICONS.botIcon
          : DBD_MENU_ICONS.survivorRole;

    return `
      <div class="mp-slot-card ${slot.slotType} ${isMe ? 'is-me' : ''} ${isEmptyHuman ? 'is-bot' : 'is-human'}">
        <div class="mp-slot-top">
          <div class="mp-slot-name">
            <span class="mp-slot-ico">${slotGlyph}</span>
            <strong>${escapeHtml(slot.playerName)}</strong>
            ${slot.isHost ? '<span class="mp-tag host">HOST</span>' : ''}
            ${isMe ? '<span class="mp-tag me">YOU</span>' : ''}
            ${isEmptyHuman && slot.isBot ? '<span class="mp-tag bot">AI BACKFILL</span>' : ''}
          </div>
          <div class="mp-slot-right">
            ${
              !isEmptyHuman
                ? `${
                    isHost && !isMe && slot.clientId
                      ? `<button class="mini-btn danger mp-kick-btn" data-client-id="${escapeHtml(slot.clientId)}" title="เชิญผู้เล่นนี้ออกจากห้อง">เตะออก</button>`
                      : ''
                  }<span class="mp-ready-pill ${slot.ready ? 'ready' : ''}">${slot.ready ? '✓ READY' : 'WAITING'}</span>`
                : `<button class="mini-btn mp-slot-switch-btn" data-role="${slot.slotType}" data-idx="${slot.slotIndex}">ย้ายมาช่องนี้</button>`
            }
          </div>
        </div>
        ${
          !isEmptyHuman
            ? `<div class="mp-slot-loadout">${itemHtml}${perksHtml || '<span class="mp-muted">ไม่มี Perk</span>'}</div>`
            : `<div class="mp-slot-loadout"><span class="mp-muted">${
                slot.isBot
                  ? slot.slotType === 'killer'
                    ? `AI จะควบคุม ${kDef.nameEn} ให้อัตโนมัติเมื่อเริ่มเกม`
                    : 'AI จะช่วยซ่อมไฟ, Loop และช่วยเพื่อนให้อัตโนมัติ'
                  : 'ช่องว่าง — รอผู้เล่นเข้าห้องด้วยรหัส'
              }</span></div>`
        }
        ${killerPickBar}
      </div>
    `;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.unsubscribeNet();
    this.backdropEl.remove();
  }
}
