import type { GameRole, KillerId } from '../core/GameConfig';
import { ITEM_BY_ID, SURVIVOR_ITEMS, type SurvivorItemId } from '../items/ItemsData';
import { KILLER_BY_ID, KILLERS_LIST } from '../killers/KillersData';
import {
  ALL_PERKS_MAP,
  KILLER_PERKS,
  type KillerPerkId,
  type PlayerLoadout,
  saveLoadout,
  SURVIVOR_PERKS,
  type SurvivorPerkId,
} from '../perks/PerksData';
import type { ProgressionManager } from '../progression/ProgressionManager';
import { DBD_MENU_ICONS, getItemIcon, getKillerIcon, getPerkIcon } from './DbdIcons';

export class LoadoutUI {
  private backdropEl: HTMLElement;
  private cardEl: HTMLElement;
  private loadout: PlayerLoadout;
  private progression: ProgressionManager;
  private activeTab: GameRole = 'survivor';
  private onChanged: (loadout: PlayerLoadout) => void;
  private onOpenBloodweb: (tab: GameRole) => void;
  private onClose?: () => void;
  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && this.isOpen()) {
      e.stopImmediatePropagation();
      this.close();
    }
  };

  constructor(
    parent: HTMLElement,
    initialLoadout: PlayerLoadout,
    progression: ProgressionManager,
    onChanged: (loadout: PlayerLoadout) => void,
    onOpenBloodweb: (tab: GameRole) => void,
    onClose?: () => void,
  ) {
    this.loadout = {
      survivorItem: initialLoadout.survivorItem,
      survivorPerks: [...initialLoadout.survivorPerks],
      killerId: initialLoadout.killerId,
      killerPerks: [...initialLoadout.killerPerks],
    };
    this.progression = progression;
    this.onChanged = onChanged;
    this.onOpenBloodweb = onOpenBloodweb;
    this.onClose = onClose;

    this.backdropEl = document.createElement('div');
    this.backdropEl.id = 'dbd-loadout-modal';
    this.backdropEl.className = 'manual-modal-backdrop hidden';
    this.backdropEl.innerHTML = `<div class="dbd-modal loadout-modal-card"></div>`;
    this.cardEl = this.backdropEl.querySelector('.loadout-modal-card')!;

    this.backdropEl.addEventListener('click', (e) => {
      if (e.target === this.backdropEl) this.close();
    });
    window.addEventListener('keydown', this.onKeyDown);

    parent.appendChild(this.backdropEl);
    this.render();
  }

  isOpen(): boolean {
    return !this.backdropEl.classList.contains('hidden');
  }

  open(tab?: GameRole): void {
    if (tab) this.activeTab = tab;
    if (this.loadout.survivorItem !== 'none' && this.progression.getItemStock(this.loadout.survivorItem) <= 0) {
      this.loadout.survivorItem = 'none';
      saveLoadout(this.loadout);
    }
    this.render();
    this.backdropEl.classList.remove('hidden');
  }

  close(): void {
    if (!this.isOpen()) return;
    this.backdropEl.classList.add('hidden');
    this.onClose?.();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.backdropEl.remove();
  }

  getLoadout(): PlayerLoadout {
    return {
      survivorItem: this.loadout.survivorItem,
      survivorPerks: [...this.loadout.survivorPerks],
      killerId: this.loadout.killerId,
      killerPerks: [...this.loadout.killerPerks],
    };
  }

  setKillerId(id: KillerId, silent = false): void {
    this.loadout.killerId = id;
    saveLoadout(this.loadout);
    if (!silent) {
      this.onChanged(this.getLoadout());
    }
    this.render();
  }

  private commit(): void {
    saveLoadout(this.loadout);
    this.onChanged(this.getLoadout());
    this.render();
  }

  private toggleSurvivorPerk(id: SurvivorPerkId): void {
    const idx = this.loadout.survivorPerks.indexOf(id);
    if (idx >= 0) {
      this.loadout.survivorPerks.splice(idx, 1);
    } else if (this.loadout.survivorPerks.length < 4) {
      this.loadout.survivorPerks.push(id);
    } else {
      this.loadout.survivorPerks.shift();
      this.loadout.survivorPerks.push(id);
    }
    this.commit();
  }

  private toggleKillerPerk(id: KillerPerkId): void {
    const idx = this.loadout.killerPerks.indexOf(id);
    if (idx >= 0) {
      this.loadout.killerPerks.splice(idx, 1);
    } else if (this.loadout.killerPerks.length < 4) {
      this.loadout.killerPerks.push(id);
    } else {
      this.loadout.killerPerks.shift();
      this.loadout.killerPerks.push(id);
    }
    this.commit();
  }

  private setSurvivorItem(id: SurvivorItemId): void {
    if (id !== 'none' && this.progression.getItemStock(id) <= 0) {
      return;
    }
    this.loadout.survivorItem = id;
    this.commit();
  }

  private render(): void {
    const isSurv = this.activeTab === 'survivor';
    const equippedPerks = isSurv ? this.loadout.survivorPerks : this.loadout.killerPerks;
    const itemDef = this.loadout.survivorItem !== 'none' ? ITEM_BY_ID[this.loadout.survivorItem] : null;
    const killerDef = KILLER_BY_ID[this.loadout.killerId];

    const equippedSlotsHtml = [0, 1, 2, 3]
      .map((slot) => {
        const pid = equippedPerks[slot];
        if (!pid) {
          return `<div class="lo-diamond empty"><span>+</span></div>`;
        }
        const def = ALL_PERKS_MAP[pid];
        const tier = this.progression.getPerkTier(pid);
        return `
          <div class="lo-diamond filled tier-${tier}" title="${def.nameEn} — ${def.nameTh}">
            <span>${getPerkIcon(pid)}</span>
          </div>
        `;
      })
      .join('');

    const itemsSectionHtml = isSurv
      ? `
        <div class="lo-section">
          <div class="lo-sec-title">1. SURVIVOR ITEM // เลือกไอเทมติดตัว (สูงสุด 1 ชิ้น)</div>
          <div class="lo-items-grid">
            <button class="lo-item-card ${this.loadout.survivorItem === 'none' ? 'selected' : ''}" data-item="none">
              <div class="lo-item-ico">${getItemIcon('none')}</div>
              <div class="lo-item-name">ไม่พกไอเทม</div>
              <div class="lo-item-desc">ไปค้นหาจากกล่อง Chest ภายในแผนที่ได้</div>
            </button>
            ${SURVIVOR_ITEMS.map((item) => {
              const stock = this.progression.getItemStock(item.id);
              const outOfStock = stock <= 0;
              return `
                <button class="lo-item-card ${this.loadout.survivorItem === item.id ? 'selected' : ''} ${outOfStock ? 'out-of-stock' : ''}" data-item="${item.id}" ${outOfStock ? 'disabled title="ไอเทมหมดคลัง — ซื้อเพิ่มได้ใน Bloodweb"' : ''}>
                  <div class="lo-item-top-row">
                    <span class="lo-item-ico">${getItemIcon(item.id)}</span>
                    <span class="lo-stock-pill">${outOfStock ? 'หมดคลัง' : `x${stock}`}</span>
                  </div>
                  <div class="lo-item-name">${item.nameTh} <small>(${item.nameEn})</small></div>
                  <div class="lo-item-desc">${item.descTh}</div>
                </button>
              `;
            }).join('')}
          </div>
        </div>
      `
      : `
        <div class="lo-section">
          <div class="lo-sec-title">1. KILLER ROSTER // เลือกฆาตกรที่จะเข้าสู่หมอก</div>
          <div class="lo-killers-grid">
            ${KILLERS_LIST.map(
              (k) => `
              <button class="lo-killer-card ${this.loadout.killerId === k.id ? 'selected' : ''}" data-killer="${k.id}">
                <div class="lo-killer-head">
                  <span class="lo-killer-ico">${getKillerIcon(k.id)}</span>
                  <div>
                    <div class="lo-killer-name">${k.nameEn.toUpperCase()} <small>(${k.nameTh})</small></div>
                    <div class="lo-killer-meta">ระดับ: ${k.difficultyTh} • ${k.baseSpeed} m/s • TR ${k.terrorRadius}m${k.lullabyRadius > 0 ? ` + Lullaby ${k.lullabyRadius}m` : ''}</div>
                  </div>
                </div>
                <div class="lo-killer-power"><strong>${k.powerNameEn}:</strong> ${k.powerDescTh}</div>
                <div class="lo-killer-hint">${k.controlHintTh}</div>
              </button>
            `,
            ).join('')}
          </div>
        </div>
      `;

    const perkPool = isSurv ? SURVIVOR_PERKS : KILLER_PERKS;
    const perksHtml = perkPool
      .map((p) => {
        const selected = (equippedPerks as string[]).includes(p.id);
        const tier = this.progression.getPerkTier(p.id);
        const tierRoman = tier === 3 ? 'III' : tier === 2 ? 'II' : 'I';
        const ticks = '<i></i>'.repeat(tier);
        return `
          <button class="lo-perk-card tier-${tier} ${selected ? 'selected' : ''}" data-perk="${p.id}">
            <div class="lo-perk-diamond tier-${tier}">
              <span class="perk-tier-ticks">${ticks}</span>
              <span>${getPerkIcon(p.id)}</span>
            </div>
            <div class="lo-perk-body">
              <div class="lo-perk-head">
                <strong>${p.nameEn}</strong>
                <span class="lo-perk-tag tier-${tier}">TIER ${tierRoman} • ${p.shortTag}</span>
              </div>
              <div class="lo-perk-th">${p.nameTh}</div>
              <div class="lo-perk-desc">${p.descTh}</div>
            </div>
          </button>
        `;
      })
      .join('');

    this.cardEl.innerHTML = `
      <div class="studio-header">
        <div>
          <div class="studio-kicker">LOADOUT // KILLERS, ITEMS &amp; PERKS</div>
          <h2 class="studio-title">จัดชุดฆาตกร ไอเทม และ Perk ก่อนเข้าสู่การไล่ล่า</h2>
        </div>
        <button id="lo-close-btn" class="studio-icon-btn">✕</button>
      </div>

      <div class="lo-tabs-bar">
        <button id="lo-tab-surv" class="studio-tab ${isSurv ? 'active' : ''}">${DBD_MENU_ICONS.survivorRole}<span>ฝั่งผู้รอดชีวิต (1 ไอเทม + 4 Perks)</span></button>
        <button id="lo-tab-kill" class="studio-tab ${!isSurv ? 'active' : ''}">${DBD_MENU_ICONS.killerRole}<span>ฝั่งฆาตกร (4 Killers + 4 Perks)</span></button>
      </div>

      <div class="lo-equipped-strip">
        ${
          isSurv
            ? `<div class="lo-equipped-item">
                 <span class="lo-eq-ico">${getItemIcon(this.loadout.survivorItem)}</span>
                 <div>
                   <div class="lo-eq-lbl">EQUIPPED ITEM</div>
                   <strong>${itemDef ? `${itemDef.nameTh} (${itemDef.nameEn})` : 'ไม่ได้พกไอเทม'}</strong>
                 </div>
               </div>`
            : `<div class="lo-equipped-item">
                 <span class="lo-eq-ico">${getKillerIcon(killerDef.id)}</span>
                 <div>
                   <div class="lo-eq-lbl">SELECTED KILLER // ${killerDef.powerNameEn}</div>
                   <strong>${killerDef.nameEn} (${killerDef.realName})</strong>
                 </div>
               </div>`
        }
        <div class="lo-diamonds-row">
          ${equippedSlotsHtml}
          <span class="lo-count-lbl">${equippedPerks.length} / 4 PERKS</span>
        </div>
      </div>

      ${itemsSectionHtml}

      <div class="lo-section">
        <div class="lo-sec-title">2. PERK LOADOUT // ติดตั้งได้สูงสุด 4 ช่อง (คลิกเพื่อติดตั้ง / ถอดออก)</div>
        <div class="lo-perks-grid">${perksHtml}</div>
      </div>

      <div class="lo-footer">
        <span>คลิกขวา / กด <kbd>F</kbd> ใช้ไอเทมหรือพลังพิเศษของ Killer • กด <kbd>Q</kbd> ใช้ Dead Hard</span>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button id="lo-open-bw-btn" class="mini-btn">${DBD_MENU_ICONS.bloodweb} อัปเกรดใน Bloodweb</button>
          <button id="lo-done-btn" class="mini-btn primary">✓ บันทึกและปิดหน้าต่าง</button>
        </div>
      </div>
    `;

    this.cardEl.querySelector('#lo-close-btn')?.addEventListener('click', () => this.close());
    this.cardEl.querySelector('#lo-done-btn')?.addEventListener('click', () => this.close());
    this.cardEl.querySelector('#lo-open-bw-btn')?.addEventListener('click', () => {
      this.close();
      this.onOpenBloodweb(this.activeTab);
    });
    this.cardEl.querySelector('#lo-tab-surv')?.addEventListener('click', () => {
      this.activeTab = 'survivor';
      this.render();
    });
    this.cardEl.querySelector('#lo-tab-kill')?.addEventListener('click', () => {
      this.activeTab = 'killer';
      this.render();
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>('.lo-item-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setSurvivorItem(btn.dataset.item as SurvivorItemId);
      });
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>('.lo-killer-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setKillerId(btn.dataset.killer as KillerId);
      });
    });

    this.cardEl.querySelectorAll<HTMLButtonElement>('.lo-perk-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pid = btn.dataset.perk!;
        if (isSurv) {
          this.toggleSurvivorPerk(pid as SurvivorPerkId);
        } else {
          this.toggleKillerPerk(pid as KillerPerkId);
        }
      });
    });
  }
}
