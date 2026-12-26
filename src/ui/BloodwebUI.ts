import type { GameRole } from '../core/GameConfig';
import { KILLER_BY_ID } from '../killers/KillersData';
import { KILLER_PERKS, SURVIVOR_PERKS } from '../perks/PerksData';
import {
  type BloodwebNode,
  computeGradeInfo,
  difficultyFromMMR,
  type ProgressionManager,
  SURVIVOR_OUTFITS,
  type SurvivorOutfitId,
} from '../progression/ProgressionManager';
import {
  DBD_MENU_ICONS,
  getBloodwebNodeSvgInner,
  getItemIcon,
  getPerkIcon,
  renderGradeCrestSvg,
} from './DbdIcons';

export interface BloodwebAudioCallbacks {
  onPurchase: () => void;
  onEntityConsume: () => void;
  onLevelUp: () => void;
  onToast: (msg: string, duration?: number) => void;
  onClose?: () => void;
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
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

export class BloodwebUI {
  private backdropEl: HTMLElement;
  private cardEl: HTMLElement;
  private progression: ProgressionManager;
  private callbacks: BloodwebAudioCallbacks;
  private activeTab: GameRole | 'shop' | 'profile' = 'survivor';
  private hoveredNodeId: string | null = null;
  private statusBanner = '';
  private unsubscribeProg: () => void;
  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.isOpen()) {
      e.stopImmediatePropagation();
      this.close();
    }
  };

  constructor(
    parent: HTMLElement,
    progression: ProgressionManager,
    callbacks: BloodwebAudioCallbacks,
  ) {
    this.progression = progression;
    this.callbacks = callbacks;

    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'dbd-bloodweb-modal';
    this.backdropEl.className = 'manual-modal-backdrop hidden';
    this.backdropEl.innerHTML = `<div class="dbd-modal bloodweb-modal-card"></div>`;
    this.cardEl = this.backdropEl.querySelector('.bloodweb-modal-card')!;

    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) this.close();
    });
    window.addEventListener('keydown', this.onKeyDown);

    parent.appendChild(this.backdropEl);
    this.unsubscribeProg = this.progression.subscribe(() => {
      if (!this.backdropEl.classList.contains('hidden')) {
        this.render();
      }
    });
  }

  isOpen(): boolean {
    return !this.backdropEl.classList.contains('hidden');
  }

  open(tab?: GameRole | 'shop' | 'profile'): void {
    if (tab) this.activeTab = tab;
    this.hoveredNodeId = null;
    this.statusBanner = '';
    this.render();
    this.backdropEl.classList.remove('hidden');
  }

  close(): void {
    if (!this.isOpen()) return;
    this.backdropEl.classList.add('hidden');
    this.callbacks.onClose?.();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.unsubscribeProg();
    this.backdropEl.remove();
  }

  private render(): void {
    const prof = this.progression.getProfile();
    const survGrade = computeGradeInfo(prof.survivorTotalPips);
    const killGrade = computeGradeInfo(prof.killerTotalPips);

    const bodyHtml =
      this.activeTab === 'profile'
        ? this.renderProfileTab(prof, survGrade, killGrade)
        : this.activeTab === 'shop'
          ? this.renderShardsShopTab(prof)
          : this.renderBloodwebTab(this.activeTab);

    this.cardEl.innerHTML = `
      <div class="studio-header">
        <div>
          <div class="studio-kicker">THE BLOODWEB // SHRINE, OUTFITS &amp; PROGRESSION</div>
          <h2 class="studio-title">ใยเลือดพัฒนาตัวละคร (THE BLOODWEB) • ร้าน Shards &amp; โปรไฟล์</h2>
        </div>
        <div class="bw-header-currencies">
          <div class="currency-chip bp">${DBD_MENU_ICONS.bloodpoint}<strong>${prof.bloodpoints.toLocaleString()}</strong> <small>BP</small></div>
          <div class="currency-chip">${DBD_MENU_ICONS.shard}<strong>${prof.iridescentShards.toLocaleString()}</strong></div>
          <button id="bw-close-btn" class="studio-icon-btn">✕</button>
        </div>
      </div>

      <div class="bw-tabs-bar">
        <button id="bw-tab-surv" class="studio-tab ${this.activeTab === 'survivor' ? 'active' : ''}">${DBD_MENU_ICONS.survivorRole}<span>Survivor (Lv.${prof.survivorLevel})</span></button>
        <button id="bw-tab-kill" class="studio-tab ${this.activeTab === 'killer' ? 'active' : ''}">${DBD_MENU_ICONS.killerRole}<span>Killer (Lv.${prof.killerLevel})</span></button>
        <button id="bw-tab-shop" class="studio-tab ${this.activeTab === 'shop' ? 'active' : ''}">${DBD_MENU_ICONS.shard}<span>ร้าน Shards &amp; ชุด</span></button>
        <button id="bw-tab-prof" class="studio-tab ${this.activeTab === 'profile' ? 'active' : ''}">${DBD_MENU_ICONS.archives}<span>ประวัติ &amp; สำรองเซฟ</span></button>
      </div>

      ${this.statusBanner ? `<div class="bw-status-banner">${this.statusBanner}</div>` : ''}

      ${bodyHtml}
    `;

    this.bindEvents();
  }

  private renderBloodwebTab(role: GameRole): string {
    const prof = this.progression.getProfile();
    const graph = prof.bloodweb[role];
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));

    // Build deduplicated organic blood-vein SVG edges
    const seenEdges = new Set<string>();
    const edgesSvg: string[] = [];
    for (const node of graph.nodes) {
      for (const nid of node.neighbors) {
        const key = node.id < nid ? `${node.id}__${nid}` : `${nid}__${node.id}`;
        if (seenEdges.has(key)) continue;
        seenEdges.add(key);
        const other = byId.get(nid);
        if (!other) continue;

        let cls = 'bw-edge locked';
        if (node.state === 'consumed' || other.state === 'consumed') {
          cls = 'bw-edge consumed';
        } else if (node.state === 'purchased' && other.state === 'purchased') {
          cls = 'bw-edge purchased';
        } else if (
          (node.state === 'purchased' && other.state === 'available') ||
          (other.state === 'purchased' && node.state === 'available')
        ) {
          cls = 'bw-edge available';
        }
        edgesSvg.push(`<line x1="${node.x}" y1="${node.y}" x2="${other.x}" y2="${other.y}" class="${cls}" />`);
      }
    }

    // Build authentic DBD interactive SVG nodes (Diamond Perks, Hexagon Offerings, Circle Items, Center Tally Hub)
    const nodesSvg = graph.nodes
      .map((n) => {
        const affordable = n.state === 'available' && prof.bloodpoints >= n.cost;
        const isPerk = n.kind === 'perk';
        const isHub = n.kind === 'hub';
        const isOffering = n.kind === 'offering';
        const r = isHub ? 33 : isPerk ? 23 : 22;
        let shape: string;
        if (isPerk) {
          shape = `<rect x="${-r + 2}" y="${-r + 2}" width="${(r - 2) * 2}" height="${(r - 2) * 2}" rx="1" transform="rotate(45)" class="bw-node-shape" />`;
        } else if (isOffering) {
          shape = `<polygon points="0,-24 21,-12 21,12 0,24 -21,12 -21,-12" class="bw-node-shape" />`;
        } else {
          shape = `<circle r="${r}" class="bw-node-shape" />`;
        }

        const glyph = getBloodwebNodeSvgInner(n.kind, n.perkId, n.itemId, n.state === 'consumed');
        const costText = n.cost % 1000 === 0 ? `${n.cost / 1000}k` : `${(n.cost / 1000).toFixed(2).replace(/0$/, '')}k`;
        const costBadge =
          !isHub && (n.state === 'available' || n.state === 'locked')
            ? `<text y="${r + 15}" text-anchor="middle" class="bw-node-cost">${costText}</text>`
            : '';

        return `
          <g class="bw-node ${n.state} ${n.kind} ${affordable ? 'affordable' : ''}"
             data-node-id="${n.id}"
             transform="translate(${n.x}, ${n.y})">
            ${shape}
            ${glyph}
            ${costBadge}
          </g>
        `;
      })
      .join('');

    const inspected: BloodwebNode | undefined =
      graph.nodes.find((n) => n.id === this.hoveredNodeId) ??
      graph.nodes.find((n) => n.state === 'available') ??
      graph.nodes[0];

    const stateLabel: Record<BloodwebNode['state'], string> = {
      available: 'พร้อมปลดล็อก (คลิกเพื่อสังเวย Bloodpoints)',
      locked: 'ปิดผนึกอยู่ — ต้องปลดล็อกเส้นเลือดที่เชื่อมต่อก่อน',
      purchased: 'ครอบครองแล้ว ✓',
      consumed: 'ถูก The Entity กลืนกินไปแล้ว',
    };

    const rolePerks = role === 'survivor' ? SURVIVOR_PERKS : KILLER_PERKS;
    const perkTierStrip = rolePerks
      .map((p) => {
        const tier = prof.perkTiers[p.id] ?? 1;
        const roman = tier === 3 ? 'III' : tier === 2 ? 'II' : 'I';
        return `<span class="bw-perk-chip tier-${tier}" title="${p.nameEn} Tier ${roman}">${getPerkIcon(p.id)} ${p.nameEn} <strong>${roman}</strong></span>`;
      })
      .join('');

    return `
      <div class="bw-main-grid">
        <div class="bw-canvas-wrap">
          <div class="bw-canvas-meta">
            <span><strong>BLOODWEB LEVEL ${graph.level}</strong> // ${role === 'survivor' ? 'SURVIVOR' : 'KILLER'}</span>
            <span class="bw-entity-pill ${graph.entityAwakened ? 'awake' : ''}">
              ${graph.entityAwakened ? 'THE ENTITY AWAKENED — กำลังกลืนกินโหนดรอบนอก' : graph.level >= 2 ? 'THE ENTITY IS WATCHING...' : 'LV.1 — THE ENTITY ยังหลับใหลอยู่'}
            </span>
          </div>
          <svg viewBox="0 0 640 520" class="bw-svg">
            <defs>
              <radialGradient id="bwGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stop-color="rgba(185, 22, 22, 0.36)" />
                <stop offset="65%" stop-color="rgba(34, 6, 10, 0.14)" />
                <stop offset="100%" stop-color="rgba(0, 0, 0, 0)" />
              </radialGradient>
            </defs>
            <circle cx="320" cy="260" r="248" fill="url(#bwGlow)" />
            <circle cx="320" cy="260" r="88" class="bw-ring-guide" />
            <circle cx="320" cy="260" r="168" class="bw-ring-guide" />
            <circle cx="320" cy="260" r="244" class="bw-ring-guide" />
            ${edgesSvg.join('')}
            ${nodesSvg}
          </svg>
        </div>

        <div class="bw-side-panel">
          <div id="bw-inspector-box" class="bw-inspector">
            ${this.renderInspectorInner(inspected, stateLabel, prof.bloodpoints)}
          </div>

          <div class="bw-bonus-box">
            <div>โบนัส Bloodpoints รอบถัดไป: <strong>+${prof.nextTrialBpBonusPct}%</strong></div>
            <small>ได้จากการปลดล็อกโหนด Offering ทรงหกเหลี่ยมใน Bloodweb (ทำงานอัตโนมัติใน Trial ถัดไป)</small>
          </div>

          <div class="bw-perks-box">
            <div class="bw-insp-kicker">PERK TIERS (I → II → III เพิ่มประสิทธิภาพจริงในสนาม)</div>
            <div class="bw-perk-chips">${perkTierStrip}</div>
          </div>
        </div>
      </div>
    `;
  }

  private renderShardsShopTab(prof: ReturnType<ProgressionManager['getProfile']>): string {
    const upgradeablePerks = [...SURVIVOR_PERKS, ...KILLER_PERKS].filter(
      (p) => (prof.perkTiers[p.id] ?? 1) < 3,
    ).length;

    const outfitsHtml = SURVIVOR_OUTFITS.map((o) => {
      const owned = prof.unlockedOutfits.includes(o.id);
      const equipped = prof.equippedOutfit === o.id;
      const canBuy = owned || prof.iridescentShards >= o.shardCost;
      return `
        <button class="shop-outfit-card ${equipped ? 'equipped' : owned ? 'owned' : ''}" data-outfit-id="${o.id}" ${canBuy ? '' : 'disabled'}>
          <div class="shop-swatch" style="background:${o.cssColor}"></div>
          <div class="shop-outfit-body">
            <div class="shop-outfit-head">
              <strong>${o.nameTh}</strong>
              <span class="shop-price-pill ${equipped ? 'eq' : owned ? 'owned' : ''}">
                ${equipped ? '✓ กำลังสวมใส่' : owned ? 'สวมใส่' : `${o.shardCost} Shards`}
              </span>
            </div>
            <div class="shop-outfit-desc">${o.descTh}</div>
          </div>
        </button>
      `;
    }).join('');

    return `
      <div class="shop-layout">
        <div class="shop-section">
          <div class="bw-insp-kicker">SHRINE OF SECRETS // แลกเปลี่ยน IRIDESCENT SHARDS</div>
          <div class="shop-shrine-grid">
            <div class="shop-shrine-card">
              <div class="shop-shrine-title">${DBD_MENU_ICONS.bloodpoint} <strong>Bloodpoints Bundle (+15,000 BP)</strong></div>
              <p>นำ Iridescent Shards มาแลกเป็น Bloodpoints เพื่ออัปเกรด Bloodweb ได้ทันที</p>
              <button id="btn-shop-buy-bp" class="mini-btn primary" ${prof.iridescentShards < 250 ? 'disabled' : ''}>
                แลก 250 Shards → +15,000 BP
              </button>
            </div>
            <div class="shop-shrine-card">
              <div class="shop-shrine-title">${DBD_MENU_ICONS.loadout} <strong>Shrine Perk Tier Upgrade (+1 Tier)</strong></div>
              <p>อัปเกรด Perk สุ่มที่ยังไม่เต็ม Tier III ขึ้นอีก 1 ขั้นทันที (เหลือ ${upgradeablePerks} Perk ที่อัปได้)</p>
              <button id="btn-shop-buy-perk" class="mini-btn primary" ${prof.iridescentShards < 400 || upgradeablePerks === 0 ? 'disabled' : ''}>
                ${upgradeablePerks === 0 ? '✓ Perk เต็ม Tier III ครบแล้ว' : 'แลก 400 Shards → อัปเกรด Perk'}
              </button>
            </div>
          </div>
        </div>

        <div class="shop-section">
          <div class="bw-insp-kicker">SURVIVOR COSMETICS // ชุดแจ็คเก็ต 3D (แสดงผลจริงในเกมออฟไลน์ &amp; ออนไลน์)</div>
          <div class="shop-outfits-grid">${outfitsHtml}</div>
        </div>
      </div>
    `;
  }

  private renderProfileTab(
    prof: ReturnType<ProgressionManager['getProfile']>,
    survGrade: ReturnType<typeof computeGradeInfo>,
    killGrade: ReturnType<typeof computeGradeInfo>,
  ): string {
    const survDiff = difficultyFromMMR(prof.survivorMMR);
    const killDiff = difficultyFromMMR(prof.killerMMR);
    const diffTh = (d: string) => (d === 'easy' ? 'ง่าย' : d === 'hard' ? 'ยาก' : 'ปานกลาง');

    const historyHtml =
      prof.matchHistory.length === 0
        ? '<div class="prof-history-empty">ยังไม่มีประวัติการแข่งขัน — ลองจบ Trial สัก 1 รอบเพื่อบันทึกสถิติ!</div>'
        : prof.matchHistory
            .slice(0, 8)
            .map((h) => {
              const dt = new Date(h.timestamp);
              const dateStr = `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
              const kDef = KILLER_BY_ID[h.killerId] ?? KILLER_BY_ID.trapper;
              const pipStr = h.pipChange > 0 ? `+${h.pipChange}` : `${h.pipChange}`;
              const mmrStr = h.mmrDelta >= 0 ? `+${h.mmrDelta}` : `${h.mmrDelta}`;
              return `
                <div class="prof-hist-row ${h.isVictory ? 'win' : 'loss'}">
                  <span class="hist-badge ${h.mode}">${h.mode === 'online' ? 'ONLINE' : 'BOTS'}</span>
                  <span class="hist-role">${h.role === 'survivor' ? 'SURVIVOR' : kDef.nameEn.toUpperCase()}</span>
                  <span class="hist-result">${h.outcomeTitleTh}</span>
                  <span class="hist-meta">หนี ${h.escapedCount}/4 • +${h.totalBpEarned.toLocaleString()} BP • Pip ${pipStr} • MMR ${mmrStr}</span>
                  <span class="hist-date">${dateStr}</span>
                </div>
              `;
            })
            .join('');

    return `
      <div class="prof-grid">
        <div class="prof-card">
          <div class="prof-card-head">
            <span class="prof-grade-crest" style="border-color:${survGrade.colorHex};color:${survGrade.colorHex}">${renderGradeCrestSvg(survGrade)}<span>${survGrade.label}</span></span>
            <div>
              <h3>ฝั่งผู้รอดชีวิต (SURVIVOR)</h3>
              <small>Bloodweb Lv.${prof.survivorLevel} • Pip ${survGrade.pipsInGrade}/${survGrade.pipsRequired}</small>
            </div>
          </div>
          <div class="prof-mmr-row">
            <span>ค่าฝีมือจับคู่ (MMR แยกจาก Grade):</span>
            <strong>${prof.survivorMMR}</strong>
          </div>
          <div class="prof-mmr-sub">ความยากบอทแนะนำตาม MMR: <strong>ระดับ${diffTh(survDiff)}</strong></div>
        </div>

        <div class="prof-card">
          <div class="prof-card-head">
            <span class="prof-grade-crest" style="border-color:${killGrade.colorHex};color:${killGrade.colorHex}">${renderGradeCrestSvg(killGrade)}<span>${killGrade.label}</span></span>
            <div>
              <h3>ฝั่งฆาตกร (KILLER)</h3>
              <small>Bloodweb Lv.${prof.killerLevel} • Pip ${killGrade.pipsInGrade}/${killGrade.pipsRequired}</small>
            </div>
          </div>
          <div class="prof-mmr-row">
            <span>ค่าฝีมือจับคู่ (MMR แยกจาก Grade):</span>
            <strong>${prof.killerMMR}</strong>
          </div>
          <div class="prof-mmr-sub">ความยากบอทแนะนำตาม MMR: <strong>ระดับ${diffTh(killDiff)}</strong></div>
        </div>
      </div>

      <div class="prof-history-panel">
        <div class="bw-insp-kicker">MATCH HISTORY // ประวัติการแข่งขันล่าสุด (${prof.matchHistory.length} แมตช์)</div>
        <div class="prof-history-list">${historyHtml}</div>
      </div>

      <div class="prof-save-panel">
        <div class="bw-insp-kicker">SAVE ARCHIVE // EXPORT &amp; IMPORT (.JSON)</div>
        <div class="prof-save-stats">
          <span>Trial ที่เล่นแล้ว: <strong>${prof.trialsPlayed}</strong> รอบ</span>
          <span>ด่านฝึกสอนที่ผ่านแล้ว: <strong>${prof.completedDrills.length} / 3</strong> ด่าน</span>
        </div>
        <div class="prof-save-actions">
          <button id="bw-export-save" class="mini-btn primary">ดาวน์โหลดไฟล์เซฟ (.json)</button>
          <button id="bw-copy-save" class="mini-btn">คัดลอก Save JSON</button>
          <label class="mini-btn bw-import-label">
            นำเข้าไฟล์เซฟ (.json)
            <input id="bw-import-file" type="file" accept=".json,application/json" style="display:none" />
          </label>
        </div>
      </div>
    `;
  }

  private getInspectorIcon(node: BloodwebNode): string {
    if (node.state === 'consumed') return DBD_MENU_ICONS.entitySpider;
    if (node.kind === 'hub') return DBD_MENU_ICONS.tally5;
    if (node.kind === 'perk' && node.perkId) return getPerkIcon(node.perkId);
    if (node.kind === 'item' && node.itemId) return getItemIcon(node.itemId);
    return DBD_MENU_ICONS.bloodpoint;
  }

  private bindEvents(): void {
    this.cardEl.querySelector('#bw-close-btn')?.addEventListener('click', () => this.close());
    this.cardEl.querySelector('#bw-tab-surv')?.addEventListener('click', () => {
      this.activeTab = 'survivor';
      this.hoveredNodeId = null;
      this.render();
    });
    this.cardEl.querySelector('#bw-tab-kill')?.addEventListener('click', () => {
      this.activeTab = 'killer';
      this.hoveredNodeId = null;
      this.render();
    });
    this.cardEl.querySelector('#bw-tab-shop')?.addEventListener('click', () => {
      this.activeTab = 'shop';
      this.render();
    });
    this.cardEl.querySelector('#bw-tab-prof')?.addEventListener('click', () => {
      this.activeTab = 'profile';
      this.render();
    });

    this.cardEl.querySelector('#btn-shop-buy-bp')?.addEventListener('click', () => {
      const res = this.progression.exchangeShardsForBp(250, 15000);
      this.statusBanner = res.message;
      if (res.ok) this.callbacks.onPurchase();
      this.callbacks.onToast(res.message, 2.8);
      this.render();
    });

    this.cardEl.querySelector('#btn-shop-buy-perk')?.addEventListener('click', () => {
      const res = this.progression.purchaseShrinePerkUpgrade(400);
      this.statusBanner = res.message;
      if (res.ok) this.callbacks.onLevelUp();
      this.callbacks.onToast(res.message, 3.0);
      this.render();
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>('.shop-outfit-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const oid = btn.dataset.outfitId as SurvivorOutfitId;
        const res = this.progression.unlockOrEquipOutfit(oid);
        this.statusBanner = res.message;
        if (res.ok) {
          if (res.purchased) this.callbacks.onLevelUp();
          else this.callbacks.onPurchase();
        }
        this.callbacks.onToast(res.message, 2.8);
        this.render();
      });
    });

    const role = this.activeTab === 'killer' ? 'killer' : 'survivor';

    const buyNode = (nodeId: string) => {
      const res = this.progression.purchaseBloodwebNode(role, nodeId);
      if (!res.ok) {
        this.statusBanner = res.message;
        this.render();
        return;
      }
      this.statusBanner = `${res.message}${res.entityConsumed > 0 ? ` — The Entity กลืนกินไป ${res.entityConsumed} โหนด!` : ''}`;
      if (res.leveledUp) {
        this.callbacks.onLevelUp();
      } else {
        this.callbacks.onPurchase();
        if (res.entityConsumed > 0) {
          setTimeout(() => this.callbacks.onEntityConsume(), 220);
        }
      }
      this.callbacks.onToast(this.statusBanner, 3.0);
      this.render();
    };

    const stateLabel: Record<BloodwebNode['state'], string> = {
      available: 'พร้อมปลดล็อก (คลิกเพื่อสังเวย Bloodpoints)',
      locked: 'ปิดผนึกอยู่ — ต้องปลดล็อกเส้นเลือดที่เชื่อมต่อก่อน',
      purchased: 'ครอบครองแล้ว ✓',
      consumed: 'ถูก The Entity กลืนกินไปแล้ว',
    };

    const refreshInspector = (nodeId: string) => {
      const box = this.cardEl.querySelector('#bw-inspector-box');
      if (!box) return;
      const prof = this.progression.getProfile();
      const node = prof.bloodweb[role].nodes.find((n) => n.id === nodeId);
      box.innerHTML = this.renderInspectorInner(node, stateLabel, prof.bloodpoints);
      box.querySelector<HTMLButtonElement>('#bw-buy-inspected')?.addEventListener('click', (e) => {
        const id = (e.currentTarget as HTMLButtonElement).dataset.buyId;
        if (id) buyNode(id);
      });
    };

    this.cardEl.querySelectorAll<SVGGElement>('.bw-node').forEach((el) => {
      const id = el.dataset.nodeId!;
      el.addEventListener('mouseenter', () => {
        if (this.hoveredNodeId !== id) {
          this.hoveredNodeId = id;
          refreshInspector(id);
        }
      });
      el.addEventListener('click', () => {
        this.hoveredNodeId = id;
        const node = this.progression.getProfile().bloodweb[role].nodes.find((n) => n.id === id);
        if (node?.state === 'available') {
          buyNode(id);
        } else {
          refreshInspector(id);
        }
      });
    });

    this.cardEl.querySelector<HTMLButtonElement>('#bw-buy-inspected')?.addEventListener('click', (e) => {
      const id = (e.currentTarget as HTMLButtonElement).dataset.buyId;
      if (id) buyNode(id);
    });

    this.cardEl.querySelector('#bw-export-save')?.addEventListener('click', () => {
      const json = this.progression.exportSaveJson();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `dbd-web3d-save-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      this.statusBanner = 'ดาวน์โหลดไฟล์เซฟ (.json) สำเร็จแล้ว';
      this.render();
    });

    this.cardEl.querySelector('#bw-copy-save')?.addEventListener('click', async () => {
      const json = this.progression.exportSaveJson();
      const copied = await copyTextWithFallback(json);
      this.statusBanner = copied
        ? 'คัดลอก Save JSON ลงคลิปบอร์ดแล้ว'
        : '⚠️ ไม่สามารถคัดลอกอัตโนมัติได้ — กดปุ่มดาวน์โหลดไฟล์ .json แทน';
      this.render();
    });

    this.cardEl.querySelector<HTMLInputElement>('#bw-import-file')?.addEventListener('change', async (e) => {
      const input = e.target as HTMLInputElement;
      const file = input.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const res = this.progression.importSaveJson(text);
        this.statusBanner = res.message;
      } catch {
        this.statusBanner = '❌ ไม่สามารถอ่านไฟล์เซฟที่เลือกได้';
      } finally {
        input.value = '';
      }
      this.render();
    });
  }

  private renderInspectorInner(
    inspected: BloodwebNode | undefined,
    stateLabel: Record<BloodwebNode['state'], string>,
    currentBp: number,
  ): string {
    return `
      <div class="bw-insp-kicker">NODE INSPECTOR // คลิกโหนดเรืองแสงเพื่อปลดล็อก</div>
      ${
        inspected
          ? `
            <div class="bw-insp-head">
              <span class="bw-insp-ico">${this.getInspectorIcon(inspected)}</span>
              <div>
                <div class="bw-insp-title">${inspected.title}</div>
                <div class="bw-insp-state ${inspected.state}">${stateLabel[inspected.state]}</div>
              </div>
            </div>
            <p class="bw-insp-desc">${inspected.subtitle}</p>
            ${
              inspected.cost > 0
                ? `<div class="bw-insp-cost">ราคาสังเวย: <strong>▲ ${inspected.cost.toLocaleString()} BP</strong></div>`
                : ''
            }
            ${
              inspected.state === 'available'
                ? `<button id="bw-buy-inspected" data-buy-id="${inspected.id}" class="mini-btn primary bw-buy-btn" ${currentBp < inspected.cost ? 'disabled' : ''}>
                     ▲ ปลดล็อกโหนดนี้ (${inspected.cost.toLocaleString()} BP)
                   </button>`
                : ''
            }
          `
          : ''
      }
    `;
  }
}
