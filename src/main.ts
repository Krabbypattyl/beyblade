import 'ply2d/style.css';
import './styles.css';

import {
  ARCHETYPE_META,
  PART_BY_ID,
  PART_CATALOG,
  RARITY_META,
  SLOT_META,
} from './data/parts';
import { PART_SETS, PART_SET_LIST } from './data/sets';
import {
  SHOP_BOXES,
  SHOP_REFRESH_COST,
  getSafeBoxUpgradeCost,
} from './data/shop';
import { ZONES, pickOpponentForRound } from './data/zones';
import {
  applyEquippedBattleWear,
  batchDismantleByRarities,
  buyShopBox,
  buyShopDirectOffer,
  createInitialSave,
  dismantlePart,
  extractSafely,
  getEquippedDurabilities,
  getEquippedPartIds,
  getPartScrapValue,
  getSafeBoxUids,
  normalizeSave,
  previewBatchDismantle,
  previewPartRepair,
  previewRepairAllEquipped,
  refreshShopOffers,
  repairAllEquipped,
  repairSinglePart,
  resolveRoundVictory,
  resolveRunDefeat,
  startExtractionRun,
  toggleSafeBoxPart,
  upgradeSafeBoxSlots,
} from './game/extraction';
import {
  DASH_MIN_CHARGE,
  createBattleState,
  setAimTarget,
  stepBattle,
  triggerPlayerDash,
  triggerPlayerLaunch,
  triggerPlayerParry,
  triggerPlayerSkill,
  type BattleState,
} from './game/physics';
import {
  preloadSpiritSprites,
  renderBattleCanvas,
  screenToArenaCoords,
  type ArenaRenderAssets,
} from './game/renderer';
import { sound } from './game/sound';
import { computeBeyStats, getCounterRelation } from './game/stats';
import { biliToy } from './sdk/biliToy';
import type {
  CustomStickerData,
  ExtractionRunState,
  MirrorOpponent,
  OwnedPartInstance,
  PartSetId,
  PartSlot,
  PlayerSaveData,
  Rarity,
} from './types';
import {
  createPartsGarageViewer,
  type GaragePreviewController,
} from './voxel/garageStage';
import {
  getBakedBeyTurntable,
  getBakedPartTurntable,
  getPartThumbnailUrl,
  loadPartVolumesForBey,
  overridePartVolumeFromFile,
} from './voxel/partAssets';
import {
  STICKER_GRID_SIZE,
  STICKER_PALETTE,
  STICKER_PRESETS,
  imageFileToSticker,
  renderStickerPreviewUrl,
} from './voxel/sticker';

const SLOTS: PartSlot[] = ['core', 'attackRing', 'weightRing', 'shaft', 'tip'];

type TabMode = 'garage' | 'shop' | 'arena';

interface ModalState {
  kind: 'round_win' | 'extracted' | 'defeat' | 'unbox';
  title: string;
  subtitle: string;
  lootIds: string[];
  extraLines: string[];
  canPushNext?: boolean;
  unboxedInstance?: OwnedPartInstance;
}

class BeybladeApp {
  private root: HTMLElement;
  private save!: PlayerSaveData;
  private tab: TabMode = 'garage';
  private activeSlot: PartSlot = 'attackRing';
  /** 5 个实体零件之间的展开间距（体素单位：0=紧密拼装，3=默认悬空展示，最大 14） */
  private partGap = 3;
  private batchRarities = new Set<Rarity>(['common']);

  // Sticker Studio modal state
  private stickerModalOpen = false;
  private setCodexOpen = false;
  private inventorySetFilter: 'all' | PartSetId = 'all';
  private paintColor = '#22d3ee';
  private paintPixels: string[] = Array(STICKER_GRID_SIZE * STICKER_GRID_SIZE).fill('');
  private isPainting = false;

  private garageViewer: GaragePreviewController | null = null;
  private run: ExtractionRunState | null = null;
  private currentOpponent: MirrorOpponent | null = null;
  private battle: BattleState | null = null;
  private arenaAssets: ArenaRenderAssets | null = null;
  private rafId: number | null = null;
  private lastFrameTs = 0;
  private modal: ModalState | null = null;
  private toastTimer: number | null = null;
  private resultHandled = false;

  constructor(root: HTMLElement) {
    this.root = root;
    this.bindGlobalKeys();
    window.addEventListener('pointerup', () => {
      this.isPainting = false;
    });
  }

  public async init(): Promise<void> {
    preloadSpiritSprites();
    const loaded = await biliToy.loadSave();
    const uname = await biliToy.getUserName();
    this.save = normalizeSave(loaded ?? createInitialSave(uname));
    this.save.playerName = loaded?.playerName || uname;
    this.syncPainterFromCurrentSticker();
    this.renderUI();
    await this.refreshGaragePreview();
  }

  private syncPainterFromCurrentSticker(): void {
    const cur = this.save.customSticker;
    if (cur && cur.size === STICKER_GRID_SIZE && cur.pixels.length === STICKER_GRID_SIZE * STICKER_GRID_SIZE) {
      this.paintPixels = [...cur.pixels];
    } else {
      this.paintPixels = [...STICKER_PRESETS[0].pixels];
    }
  }

  private persist(immediate = false): void {
    biliToy.save(this.save, immediate);
  }

  private showToast(msg: string): void {
    const existing = document.querySelector('.toast');
    if (existing) existing.remove();
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    if (this.toastTimer) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => el.remove(), 2300);
  }

  private bindGlobalKeys(): void {
    window.addEventListener('keydown', (e) => {
      if (this.tab !== 'arena' || !this.battle || this.modal || this.stickerModalOpen) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (this.battle.phase === 'launch') {
          triggerPlayerLaunch(this.battle);
        } else if (this.battle.phase === 'fighting') {
          triggerPlayerSkill(this.battle);
        }
      } else if (e.key === 'q' || e.key === 'Q') {
        triggerPlayerDash(this.battle);
      } else if (e.key === 'w' || e.key === 'W') {
        triggerPlayerParry(this.battle);
      }
    });
  }

  private stopBattleLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private destroyGarageStack(): void {
    if (this.garageViewer) {
      this.garageViewer.destroy();
      this.garageViewer = null;
    }
  }

  private renderUI(): void {
    this.destroyGarageStack();
    if (this.tab !== 'arena') this.stopBattleLoop();

    const equippedIds = getEquippedPartIds(this.save);
    const equippedDurs = getEquippedDurabilities(this.save);
    const stats = computeBeyStats(equippedIds, this.save.loadout.spin, equippedDurs);
    const cloudBadge = biliToy.isInBiliToy() ? 'B站云存档已连' : '本地离线存档';

    let bodyHTML = '';
    if (this.tab === 'garage') bodyHTML = this.renderGarageHTML(equippedIds, stats);
    else if (this.tab === 'shop') bodyHTML = this.renderShopHTML();
    else bodyHTML = this.renderArenaHTML(stats);

    this.root.innerHTML = `
      <div class="app-shell">
        <header class="topbar">
          <div class="brand">
            <div class="brand-badge">旋</div>
            <div>
              <h1>飓风搜打撤 · 分层陀螺</h1>
              <small>ply2d 2.5D 体素改装 · 自定义贴纸 · 圣兽召唤</small>
            </div>
          </div>
          <div class="top-metrics">
            <span class="metric-pill">合金 <strong>${this.save.scrap}</strong></span>
            <span class="metric-pill">成功撤离 <strong>${this.save.extractions}</strong></span>
            <span class="metric-pill">${cloudBadge}</span>
            <button class="metric-pill sound-pill" id="btn-toggle-sound" title="切换街机合成音效">
              ${sound.isMuted() ? '🔇 静音' : '🔊 音效'}
            </button>
          </div>
          <nav class="nav-tabs">
            <button class="nav-btn ${this.tab === 'garage' ? 'active' : ''}" data-nav="garage">改装工坊</button>
            <button class="nav-btn ${this.tab === 'shop' ? 'active' : ''}" data-nav="shop">合金商城</button>
            <button class="nav-btn ${this.tab === 'arena' ? 'active' : ''}" data-nav="arena">出战摸金</button>
          </nav>
        </header>

        ${bodyHTML}
      </div>
      ${this.modal ? this.renderModalHTML(this.modal) : ''}
      ${this.stickerModalOpen ? this.renderStickerModalHTML() : ''}
      ${this.setCodexOpen ? this.renderSetCodexModalHTML() : ''}
    `;

    this.bindUIEvents();

    if (this.tab === 'garage') {
      void this.refreshGaragePreview();
      void this.populatePartThumbnails();
    } else if (this.tab === 'shop') {
      void this.populatePartThumbnails();
    } else if (this.battle && this.arenaAssets) {
      this.startBattleLoop();
    }
  }

  private renderGarageHTML(
    equippedIds: Record<PartSlot, string>,
    stats: ReturnType<typeof computeBeyStats>
  ): string {
    const typeInfo = ARCHETYPE_META[stats.type];
    const spinText = stats.spin === 'right' ? '正转 (右旋 · 爆发碰撞)' : '反转 (左旋 · 反向吸转)';
    const atkSupport = stats.partDefs.attackRing.spinSupport;
    const spinMismatch = atkSupport !== 'dual' && atkSupport !== stats.spin;

    const allSlotParts = this.save.inventory.filter(
      (inst) => PART_BY_ID[inst.partId]?.slot === this.activeSlot
    );
    const slotParts =
      this.inventorySetFilter === 'all'
        ? allSlotParts
        : allSlotParts.filter((inst) => PART_BY_ID[inst.partId]?.setId === this.inventorySetFilter);
    const activeEquippedUid = this.save.loadout[this.activeSlot];
    const activeEquippedPart = PART_BY_ID[equippedIds[this.activeSlot]];
    const batchPreview = previewBatchDismantle(this.save, this.batchRarities);
    const repairAllPreview = previewRepairAllEquipped(this.save);
    const allRarities: Rarity[] = ['common', 'rare', 'epic', 'legendary'];
    const safeUids = new Set(getSafeBoxUids(this.save));
    const maxSafeSlots = this.save.maxSafeBoxSlots ?? 1;

    const statBars = [
      { label: '攻击/击退', val: Math.round(stats.atk), max: 110, color: '#f97316' },
      { label: '破锁解体', val: Math.round(stats.sharpness), max: 95, color: '#f43f5e' },
      { label: '防御减伤', val: Math.round(stats.def), max: 110, color: '#10b981' },
      { label: '机动极速', val: Math.round(stats.maxSpeed), max: 320, color: '#22d3ee' },
      { label: '初始转速', val: stats.maxRpm, max: 3600, color: '#38bdf8' },
      { label: '锁紧上限', val: stats.maxLock, max: 185, color: '#fbbf24' },
    ];

    const weightSegments: { slot: PartSlot; label: string; mass: number; color: string }[] = [
      { slot: 'core', label: '盖', mass: stats.partDefs.core.stats.mass, color: '#fbbf24' },
      { slot: 'attackRing', label: '攻', mass: stats.partDefs.attackRing.stats.mass, color: '#f97316' },
      { slot: 'weightRing', label: '重', mass: stats.partDefs.weightRing.stats.mass, color: '#38bdf8' },
      { slot: 'shaft', label: '轴', mass: stats.partDefs.shaft.stats.mass, color: '#a855f7' },
      { slot: 'tip', label: '尖', mass: stats.partDefs.tip.stats.mass, color: '#10b981' },
    ];
    const totalMassSum = Math.max(1, weightSegments.reduce((s, x) => s + x.mass, 0));

    return `
      <main class="garage-grid">
        <section class="panel">
          <div class="stage-wrap">
            <div class="stage-overlay-top">
              <span class="tag" style="color:${typeInfo.color}">${typeInfo.label} · 克制${typeInfo.counters}</span>
              <span class="tag" style="color:#fbbf24">战力 ${stats.powerScore}</span>
            </div>
            <canvas id="garage-canvas"></canvas>
          </div>

          <div class="stage-controls">
            <button class="ctrl-btn ${stats.spin === 'right' ? 'active-right' : 'active-left'}" id="btn-toggle-spin">
              ${spinText}
            </button>
            <button class="ctrl-btn" id="btn-randomize-build" title="从已有库存随机组装一套陀螺">🎲 随机配装</button>
            <button class="ctrl-btn" id="btn-open-sticker">
              贴纸：${this.save.customSticker ? this.save.customSticker.name : '原版纹章'}
            </button>
            <button class="ctrl-btn gold" id="btn-go-arena">带着它出战 →</button>
          </div>

          <div class="spread-row">
            <span>按 5 部件拆解展开</span>
            <input type="range" id="spread-slider" min="0" max="14" step="1" value="${this.partGap}" />
            <span>${this.partGap === 0 ? '组装' : `+${this.partGap}`}</span>
          </div>

          ${
            spinMismatch
              ? `<div class="trait-line" style="margin-top:8px;color:#fda4af;background:rgba(244,63,94,0.14)">
                  注意：当前攻击环【${stats.partDefs.attackRing.name}】推荐${atkSupport === 'right' ? '正转' : '反转'}，反向装配性能 -8%
                </div>`
              : ''
          }

          <div class="skill-card" style="border-left-color:${stats.skill.color}">
            <div class="skill-spirit-thumb" style="border-color:${stats.skill.color}66">
              <img src="${stats.skill.spritePath}" alt="${stats.skill.spiritName}" />
            </div>
            <div class="skill-card-body">
              <div class="skill-card-head">
                <span style="color:${stats.skill.color}">圣兽共鸣技 · ${stats.skill.name}</span>
                <span style="font-size:11px;color:#cbd5e1">精灵：${stats.skill.spiritName}</span>
              </div>
              <p>${stats.skill.description}</p>
            </div>
          </div>

          <div class="set-panel">
            <div class="set-panel-head">
              <span>套装共鸣效果 (${stats.setEffects.length} 项已激活)</span>
              <button class="mini-btn primary" style="flex:0 0 auto;padding:3px 9px;font-size:11px" id="btn-open-set-codex">
                全 6 套图鉴
              </button>
            </div>
            ${
              stats.activeSets.length === 0
                ? `<div style="font-size:11px;color:#94a3b8">装备同系列 2 件 / 4 件零件即可激活专属套装共鸣！</div>`
                : stats.activeSets
                    .map(({ set, count }) => {
                      return `
                        <div class="set-entry" style="background:${set.bgColor};border-color:${set.color}55">
                          <div class="set-entry-head">
                            <span style="color:${set.color}">${set.icon} ${set.name}</span>
                            <span style="color:${count >= 2 ? '#fef08a' : '#94a3b8'}">${count} / 5 件</span>
                          </div>
                          ${set.tiers
                            .map((tier) => {
                              const on = count >= tier.requiredCount;
                              return `
                                <div class="set-tier-line ${on ? '' : 'locked'}">
                                  <span class="set-tier-badge" style="color:${on ? set.color : '#94a3b8'}">${tier.requiredCount}件${on ? '✓' : ''}</span>
                                  <span><strong>${tier.title}</strong>：${tier.description}</span>
                                </div>
                              `;
                            })
                            .join('')}
                        </div>
                      `;
                    })
                    .join('')
            }
          </div>

          <div class="stats-grid">
            ${statBars
              .map(
                (s) => `
              <div class="stat-row">
                <div class="stat-label"><span>${s.label}</span><strong>${s.val}</strong></div>
                <div class="stat-track">
                  <div class="stat-fill" style="width:${Math.min(100, (s.val / s.max) * 100)}%;background:${s.color}"></div>
                </div>
              </div>
            `
              )
              .join('')}
          </div>
          <div class="weight-breakdown">
            <div class="weight-head">
              <span>
                5 层配重 · <strong style="color:${stats.overweight ? '#fb7185' : '#fbbf24'}">${stats.mass}g / ${stats.weightCap}g</strong>
                ${stats.overweight ? '<em style="color:#fb7185;font-style:normal"> (超重 -14%极速)</em>' : ''}
              </span>
              <span>保险箱 ${safeUids.size}/${maxSafeSlots} 格 · 吸转 ${Math.round(stats.stealRate * 100)}%</span>
            </div>
            <div class="weight-bar ${stats.overweight ? 'overweight' : ''}">
              ${weightSegments
                .map(
                  (seg) =>
                    `<div class="weight-seg" style="width:${(seg.mass / totalMassSum) * 100}%;background:${seg.color}" title="${SLOT_META[seg.slot].short}：${seg.mass}g">${seg.label} ${seg.mass}g</div>`
                )
                .join('')}
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="slot-tabs">
            ${SLOTS.map((slot) => {
              const p = PART_BY_ID[equippedIds[slot]];
              const r = RARITY_META[p.rarity];
              const setIcon = p.setId ? `${PART_SETS[p.setId].icon} ` : '';
              return `
                <button class="slot-tab ${this.activeSlot === slot ? 'active' : ''}" data-slot="${slot}">
                  <strong style="color:${r.color}">${SLOT_META[slot].short}</strong>
                  <small>${setIcon}${p.name}</small>
                </button>
              `;
            }).join('')}
          </div>

          <div class="garage-toolbar">
            <div style="font-size:12px;color:#cbd5e1">
              <strong>${SLOT_META[this.activeSlot].label}</strong> · 显示 ${slotParts.length}/${allSlotParts.length} 件（全图鉴 ${PART_CATALOG.length} 件）
            </div>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <label class="vox-upload-label" title="直接加载本地 MagicaVoxel .vox 或水平 PNG 切片条替换当前已装备零件的外观">
                导入 .vox / 切片图替换【${activeEquippedPart.name}】
                <input type="file" id="vox-file-input" accept=".vox,.png" />
              </label>
              <button
                class="mini-btn ${repairAllPreview.count > 0 ? 'repair-btn' : ''}"
                id="btn-repair-all"
                ${repairAllPreview.count === 0 ? 'disabled' : ''}
                title="每次维修会根据当前破损程度永久降低零件耐久上限（类似塔科夫/暗区机制）"
              >
                ${
                  repairAllPreview.count > 0
                    ? `维修已装备 (-${repairAllPreview.totalCost}合金 · 上限-${repairAllPreview.totalMaxLoss})`
                    : '装备无需维修'
                }
              </button>
            </div>
          </div>

          <div class="batch-dismantle-bar">
            <div class="batch-checks">
              <span class="batch-title">一键拆解筛选：</span>
              ${allRarities
                .map((r) => {
                  const meta = RARITY_META[r];
                  const checked = this.batchRarities.has(r) ? 'checked' : '';
                  return `
                    <label class="rarity-check" style="color:${meta.color};border-color:${
                    checked ? meta.border : 'rgba(148,163,184,0.22)'
                  };background:${checked ? meta.bg : 'transparent'}">
                      <input type="checkbox" data-batch-rarity="${r}" ${checked} />
                      <span>${meta.label}</span>
                    </label>
                  `;
                })
                .join('')}
            </div>
            <button class="batch-btn" id="btn-batch-dismantle" ${
              batchPreview.count === 0 ? 'disabled' : ''
            } title="一键拆解全仓库中未装配且未锁入保险箱的已勾选品质配件">
              ${
                batchPreview.count > 0
                  ? `一键拆解 (${batchPreview.count}件 +${batchPreview.totalScrap}合金)`
                  : '一键拆解 (无可拆件)'
              }
            </button>
          </div>

          <div class="set-filter-bar">
            <button class="set-filter-btn ${this.inventorySetFilter === 'all' ? 'active' : ''}" data-filter-set="all">全部部位</button>
            ${PART_SET_LIST.map(
              (s) => `
              <button class="set-filter-btn ${this.inventorySetFilter === s.id ? 'active' : ''}" data-filter-set="${s.id}" style="${
                this.inventorySetFilter === s.id ? `border-color:${s.color};color:${s.color};background:${s.bgColor}` : ''
              }">${s.icon} ${s.name.replace('套', '')}</button>
            `
            ).join('')}
          </div>

          <div class="parts-list">
            ${
              slotParts.length === 0
                ? `<div style="grid-column:1/-1;padding:18px;text-align:center;color:#94a3b8;font-size:12px">当前部位暂无该套装零件，可前往【合金商城】或【出战摸金】获取！</div>`
                : ''
            }
            ${slotParts
              .map((inst) => {
                const def = PART_BY_ID[inst.partId];
                const rar = RARITY_META[def.rarity];
                const arch = ARCHETYPE_META[def.archetype];
                const setDef = def.setId ? PART_SETS[def.setId] : null;
                const isEquipped = inst.uid === activeEquippedUid;
                const isSafe = safeUids.has(inst.uid);
                const spinTag =
                  def.spinSupport === 'dual'
                    ? '双旋'
                    : def.spinSupport === 'right'
                    ? '右旋'
                    : '左旋';

                const rep = previewPartRepair(inst);
                const scrapVal = getPartScrapValue(inst);
                const curPct = Math.max(0, Math.min(100, inst.durability));
                const maxPct = Math.max(curPct, Math.min(100, inst.maxDurability));
                const lostPct = Math.max(0, 100 - maxPct);
                const durColor =
                  curPct < 45 ? '#f43f5e' : curPct < 70 ? '#fbbf24' : '#34d399';

                return `
                  <div class="part-card ${isEquipped ? 'equipped' : ''}">
                    <div class="part-card-top">
                      <div class="part-thumb" style="border-color:${rar.border}">
                        <img data-thumb-part="${def.id}" alt="${def.name}" />
                      </div>
                      <div class="part-meta">
                        <div class="part-name" style="color:${rar.color}">${def.name}</div>
                        <div class="part-sub">
                          <span>${rar.label}</span>·
                          <span style="color:${arch.color}">${arch.label}</span>·
                          <span>${def.stats.mass}g</span>·
                          <span>${spinTag}</span>
                        </div>
                        ${
                          setDef
                            ? `<div class="part-set-tag" style="color:${setDef.color};background:${setDef.bgColor};border-color:${setDef.color}66">${setDef.icon} ${setDef.name}</div>`
                            : ''
                        }
                        <div class="dur-row">
                          <div class="dur-track" title="当前耐久 ${inst.durability} / 可修上限 ${inst.maxDurability}（永久损耗 ${lostPct}）">
                            <div class="dur-fill" style="width:${curPct}%;background:${durColor}"></div>
                            ${
                              lostPct > 0
                                ? `<div class="dur-dead" style="width:${lostPct}%"></div>`
                                : ''
                            }
                          </div>
                          <span class="dur-txt" style="color:${durColor}">
                            ${inst.durability}/${inst.maxDurability}${inst.maxDurability < 100 ? '↓' : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                    ${def.traitLabel ? `<div class="trait-line">特性：${def.traitLabel}</div>` : ''}
                    <div class="part-actions">
                      <button class="mini-btn ${isEquipped ? '' : 'primary'}" data-equip="${inst.uid}" ${
                  isEquipped ? 'disabled' : ''
                }>
                        ${isEquipped ? '已装配' : '装配'}
                      </button>
                      ${
                        rep.canRepair
                          ? `<button class="mini-btn repair-btn" data-repair="${inst.uid}" title="维修后耐久变为 ${rep.newMaxDurability}/${rep.newMaxDurability}（永久降低上限 ${rep.maxLoss} 点）">
                              修→${rep.newMaxDurability} (${rep.cost})
                            </button>`
                          : ''
                      }
                      <button class="mini-btn ${isSafe ? 'safe' : ''}" data-safe="${inst.uid}">
                        ${isSafe ? '已锁' : '保险箱'}
                      </button>
                      ${
                        !isEquipped && !isSafe
                          ? `<button class="mini-btn danger" data-scrap="${inst.uid}">拆+${scrapVal}</button>`
                          : ''
                      }
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </section>
      </main>
    `;
  }

  private renderShopHTML(): string {
    normalizeSave(this.save);
    const offers = this.save.shopOffers ?? [];
    const curSafeSlots = this.save.maxSafeBoxSlots ?? 1;
    const upgradeCost = getSafeBoxUpgradeCost(curSafeSlots);

    return `
      <section class="panel">
        <div class="shop-section-head">
          <div>
            <h2>合金黑市 · 零件补给箱</h2>
            <small style="color:#94a3b8">消耗拆解与摸金获得的合金抽取稀有零件，冲刺圣兽金装！</small>
          </div>
          <span class="tag" style="color:#fbbf24">当前可用合金：${this.save.scrap}</span>
        </div>

        <div class="shop-boxes-grid">
          ${SHOP_BOXES.map(
            (box) => `
            <div class="shop-box-card" style="border-top:3px solid ${box.accentColor}">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <h3 style="color:${box.accentColor}">${box.name}</h3>
                <span class="tag" style="color:${box.accentColor}">${box.badge}</span>
              </div>
              <p>${box.description}</p>
              <button class="buy-btn" data-buy-box="${box.id}" ${
                this.save.scrap < box.price ? 'disabled' : ''
              }>
                开启补给箱 · ${box.price} 合金
              </button>
            </div>
          `
          ).join('')}
        </div>

        <div class="shop-section-head">
          <div>
            <h2>黑市限量直购</h2>
            <small style="color:#94a3b8">看中核心配件直接拿下，支持用合金随时刷新货架</small>
          </div>
          <button class="ctrl-btn" style="flex:0 0 auto" id="btn-refresh-shop" ${
            this.save.scrap < SHOP_REFRESH_COST ? 'disabled' : ''
          }>
            刷新货架 (${SHOP_REFRESH_COST} 合金)
          </button>
        </div>

        <div class="shop-offers-grid">
          ${offers
            .map((offer) => {
              const def = PART_BY_ID[offer.partId];
              if (!def) return '';
              const rar = RARITY_META[def.rarity];
              const arch = ARCHETYPE_META[def.archetype];
              const setDef = def.setId ? PART_SETS[def.setId] : null;
              return `
                <div class="part-card">
                  <div class="part-card-top">
                    <div class="part-thumb" style="border-color:${rar.border}">
                      <img data-thumb-part="${def.id}" alt="${def.name}" />
                    </div>
                    <div class="part-meta">
                      <div class="part-name" style="color:${rar.color}">${def.name}</div>
                      <div class="part-sub">
                        <span>${SLOT_META[def.slot].short}</span>·
                        <span>${rar.label}</span>·
                        <span style="color:${arch.color}">${arch.label}</span>
                      </div>
                      ${
                        setDef
                          ? `<div class="part-set-tag" style="color:${setDef.color};background:${setDef.bgColor};border-color:${setDef.color}66">${setDef.icon} ${setDef.name}</div>`
                          : ''
                      }
                    </div>
                  </div>
                  ${def.traitLabel ? `<div class="trait-line">特性：${def.traitLabel}</div>` : ''}
                  <button class="buy-btn" data-buy-offer="${offer.offerId}" ${
                    offer.sold || this.save.scrap < offer.price ? 'disabled' : ''
                  }>
                    ${offer.sold ? '已售罄' : `直购 · ${offer.price} 合金`}
                  </button>
                </div>
              `;
            })
            .join('')}
        </div>

        <div class="shop-upgrade-banner">
          <div>
            <strong style="font-size:15px;color:#6ee7b7">摸金黑科技 · 战神保险箱扩容（当前 ${curSafeSlots}/3 格）</strong>
            <div style="font-size:12px;color:#cbd5e1;margin-top:3px">
              扩容后可在高危赛场同时锁定多件核心零件，战败绝不掉落！
            </div>
          </div>
          <button class="buy-btn" id="btn-upgrade-safebox" ${
            upgradeCost === null || this.save.scrap < upgradeCost ? 'disabled' : ''
          }>
            ${upgradeCost === null ? '已扩满 (3/3 格)' : `扩容至 ${curSafeSlots + 1} 格 · ${upgradeCost} 合金`}
          </button>
        </div>
      </section>
    `;
  }

  private renderSetCodexModalHTML(): string {
    const ownedPartIds = new Set(this.save.inventory.map((i) => i.partId));
    const equippedIds = new Set(Object.values(getEquippedPartIds(this.save)));

    return `
      <div class="modal-backdrop" id="set-codex-backdrop">
        <div class="modal-card set-codex-modal">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div>
              <h2 style="margin:0">陀螺套装图鉴 · 6 大系列共鸣</h2>
              <small style="color:#94a3b8">全库共 ${PART_CATALOG.length} 件零件（每部位 9 件），集齐同系列 2 件 / 4 件解锁强力实战特效！</small>
            </div>
            <button class="mini-btn" style="flex:0 0 auto;padding:5px 12px" id="btn-close-set-codex">关闭</button>
          </div>

          <div class="set-codex-grid">
            ${PART_SET_LIST.map((set) => {
              const members = PART_CATALOG.filter((p) => p.setId === set.id);
              const ownedCount = members.filter((p) => ownedPartIds.has(p.id)).length;
              const eqCount = members.filter((p) => equippedIds.has(p.id)).length;
              return `
                <div class="set-codex-card" style="border-top:3px solid ${set.color}">
                  <div style="display:flex;justify-content:space-between;align-items:center">
                    <strong style="color:${set.color};font-size:14px">${set.icon} ${set.name}</strong>
                    <span style="font-size:11px;color:#cbd5e1">已拥有 ${ownedCount}/${members.length} · 装配 ${eqCount}</span>
                  </div>
                  <div style="font-size:11px;color:#94a3b8">${set.themeDesc}</div>
                  <div class="set-codex-parts">
                    ${members
                      .map((m) => {
                        const owned = ownedPartIds.has(m.id);
                        const eq = equippedIds.has(m.id);
                        return `<span class="set-codex-part-pill ${owned ? 'owned' : ''}">${SLOT_META[m.slot].short}·${m.name}${eq ? ' ✓' : ''}</span>`;
                      })
                      .join('')}
                  </div>
                  ${set.tiers
                    .map(
                      (tier) => `
                    <div class="set-tier-line ${eqCount >= tier.requiredCount ? '' : 'locked'}">
                      <span class="set-tier-badge" style="color:${set.color}">${tier.requiredCount}件</span>
                      <span><strong>${tier.title}</strong>：${tier.description}</span>
                    </div>
                  `
                    )
                    .join('')}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  private renderStickerModalHTML(): string {
    const activeId = this.save.customSticker?.id ?? 'none';

    return `
      <div class="modal-backdrop" id="sticker-backdrop">
        <div class="modal-card sticker-modal-card">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <h2>自定义陀螺贴纸工坊</h2>
            <button class="mini-btn" style="flex:0 0 auto;padding:5px 12px" id="btn-close-sticker">关闭</button>
          </div>
          <div style="font-size:12px;color:#94a3b8">
            贴纸会直接精印在战神盖顶层 3D 体素表面，在改装台与实战中随陀螺一同 60fps 旋转！
          </div>

          <div>
            <div style="font-size:12px;font-weight:700;margin-bottom:6px">1. 精选预设贴纸（一键切换）</div>
            <div class="sticker-presets-grid">
              <button class="sticker-preset-btn ${activeId === 'none' ? 'active' : ''}" data-sticker-clear="1">
                <div style="width:44px;height:44px;display:grid;place-items:center;border-radius:6px;background:#090d16;color:#94a3b8;font-size:11px">原版</div>
                <span>圣兽原纹</span>
              </button>
              ${STICKER_PRESETS.map((p) => {
                const url = renderStickerPreviewUrl(p, 3);
                return `
                  <button class="sticker-preset-btn ${activeId === p.id ? 'active' : ''}" data-sticker-preset="${p.id}">
                    <img src="${url}" alt="${p.name}" />
                    <span>${p.name.slice(0, 5)}</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <div style="font-size:12px;font-weight:700">2. 上传任意图片当贴纸（头像 / 表情包 / Logo）</div>
            <label class="vox-upload-label">
              选择图片 (PNG / JPG)
              <input type="file" id="sticker-image-input" accept="image/*" />
            </label>
          </div>

          <div>
            <div style="font-size:12px;font-weight:700;margin-bottom:6px">3. 16×16 像素贴纸手绘画板（点按或拖动绘制）</div>
            <div class="sticker-editor-row">
              <div class="pixel-grid" id="sticker-pixel-grid">
                ${this.paintPixels
                  .map(
                    (hex, idx) =>
                      `<div class="pixel-cell" data-px-idx="${idx}" style="background:${hex || '#090d16'}"></div>`
                  )
                  .join('')}
              </div>
              <div style="display:flex;flex-direction:column;gap:8px;flex:1;min-width:150px">
                <div style="font-size:11px;color:#94a3b8">选择画笔颜色（最后格为橡皮擦）：</div>
                <div class="palette-swatches">
                  ${STICKER_PALETTE.map(
                    (hex) => `
                    <button class="swatch-btn ${this.paintColor === hex ? 'active' : ''}"
                      data-swatch="${hex}"
                      title="${hex || '橡皮擦'}"
                      style="background:${hex || 'repeating-linear-gradient(45deg,#1e293b,#1e293b 4px,#475569 4px,#475569 8px)'}">
                    </button>
                  `
                  ).join('')}
                </div>
                <div style="display:flex;gap:6px;margin-top:4px">
                  <button class="mini-btn danger" id="btn-clear-canvas">清空画板</button>
                  <button class="mini-btn primary" id="btn-apply-painted">贴到陀螺上！</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderArenaHTML(stats: ReturnType<typeof computeBeyStats>): string {
    if (!this.run || !this.battle || !this.currentOpponent) {
      const safeUids = getSafeBoxUids(this.save);
      const safeNames = safeUids
        .map((uid) => {
          const inst = this.save.inventory.find((i) => i.uid === uid);
          return inst ? PART_BY_ID[inst.partId]?.name : null;
        })
        .filter(Boolean);

      return `
        <section class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:14px">
            <div>
              <h2 style="margin:0;font-size:18px">选择「搜打撤」赛场</h2>
              <small style="color:#94a3b8">击败对手爆裂抢零件 · 撞击场内补给箱摸金 · 每轮结束自由抉择“收陀带出”或“乘胜连战”</small>
            </div>
            <span class="tag" style="color:#34d399">
              战神保险箱 (${safeNames.length}/${this.save.maxSafeBoxSlots ?? 1})：${
                safeNames.length > 0 ? safeNames.join(' + ') : '未锁定（建议去工坊锁定核心零件）'
              }
            </span>
          </div>

          <div class="zones-grid">
            ${ZONES.map(
              (z) => `
              <div class="zone-card risk-${z.riskLevel}">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <h3>${z.name}</h3>
                  <span class="tag" style="color:${z.ringColor}">最多 ${z.maxRounds} 轮</span>
                </div>
                <p>${z.subtitle}</p>
                <div style="font-size:11px;color:#cbd5e1">
                  圣兽金爆率 <strong>${z.rarityWeights.legendary}%</strong> · 收益倍率 <strong>${z.rewardMultiplier}x</strong>
                </div>
                <button class="primary-cta" data-start-zone="${z.id}">
                  以「${ARCHETYPE_META[stats.type].label}」出战入盘
                </button>
              </div>
            `
            ).join('')}
          </div>
        </section>
      `;
    }

    const p = this.battle.player;
    const e = this.battle.enemy;
    const rel = getCounterRelation(p.stats.type, e.stats.type);
    const spinNote = p.stats.spin === e.stats.spin ? '同向硬碰（高爆裂）' : '正反互碰（触发吸转!）';

    return `
      <div class="battle-shell">
        <div class="hud-versus">
          <div class="fighter-hud player anime-hud">
            <div class="hud-portrait-wrap">
              <div id="hud-p-ring" class="hud-portrait-ring" style="--ring-col:${p.stats.skill.color};--res-pct:${Math.floor(p.resonance)}%">
                <div class="hud-portrait-inner">
                  <img src="${p.stats.skill.spritePath}" alt="${p.stats.skill.spiritName}" />
                </div>
              </div>
              <span id="hud-p-res-txt" class="hud-res-pill">${Math.floor(p.resonance)}%</span>
            </div>
            <div class="hud-stats-col">
              <div class="fighter-title">
                <div class="fighter-name-group">
                  <span class="fighter-name">${p.name}</span>
                  <small class="fighter-type-pill" style="color:${ARCHETYPE_META[p.stats.type].color};border-color:${ARCHETYPE_META[p.stats.type].color}55">${ARCHETYPE_META[p.stats.type].label}·${p.stats.spin === 'right' ? '正' : '反'}</small>
                  <span class="fighter-rel" style="color:#38bdf8">${rel.label}</span>
                </div>
                <strong id="hud-p-rpm-txt" class="hud-rpm-big" style="color:#7dd3fc">${Math.round(p.rpm)}</strong>
              </div>
              ${
                p.stats.activeSets.some((s) => s.activeTiers.length > 0)
                  ? `<div class="hud-set-row">${p.stats.activeSets
                      .filter((s) => s.activeTiers.length > 0)
                      .map(
                        (s) =>
                          `<span class="hud-set-chip" style="color:${s.set.color};background:${s.set.bgColor};border-color:${s.set.color}66">${s.set.icon} ${s.set.name.replace('套', '')}${s.activeTiers[s.activeTiers.length - 1].requiredCount}件</span>`
                      )
                      .join('')}</div>`
                  : ''
              }
              <div class="bar-line">
                <span>转速</span>
                <div class="bar-bg anime-bar"><div id="hud-p-rpm" class="bar-val" style="width:100%;background:linear-gradient(90deg,#0284c7,#38bdf8)"></div></div>
              </div>
              <div class="bar-line">
                <span>锁紧</span>
                <div class="bar-bg anime-bar"><div id="hud-p-lock" class="bar-val" style="width:100%;background:linear-gradient(90deg,#d97706,#fbbf24)"></div></div>
                <strong id="hud-p-lock-txt" class="hud-mini-num">${Math.round(p.lock)}</strong>
              </div>
              <div class="bar-line" style="display:none">
                <div class="bar-bg"><div id="hud-p-res" class="bar-val" style="width:24%"></div></div>
              </div>
            </div>
          </div>

          <div class="vs-center">
            <strong>第 ${this.run.round}/${this.run.maxRounds} 轮</strong>
            <span>${spinNote}</span>
            <div style="margin-top:4px;color:#fbbf24;font-weight:700" id="hud-bag-count">
              临时背包：${this.run.lootBag.length} 件零件
            </div>
          </div>

          <div class="fighter-hud enemy anime-hud">
            <div class="hud-stats-col">
              <div class="fighter-title">
                <strong id="hud-e-rpm-txt" class="hud-rpm-big" style="color:#fda4af">${Math.round(e.rpm)}</strong>
                <div class="fighter-name-group" style="justify-content:flex-end">
                  <small class="fighter-type-pill" style="color:${ARCHETYPE_META[e.stats.type].color};border-color:${ARCHETYPE_META[e.stats.type].color}55">${ARCHETYPE_META[e.stats.type].label}·${e.stats.spin === 'right' ? '正' : '反'}</small>
                  <span class="fighter-name">${e.name}</span>
                </div>
              </div>
              ${
                e.stats.activeSets.some((s) => s.activeTiers.length > 0)
                  ? `<div class="hud-set-row" style="justify-content:flex-end">${e.stats.activeSets
                      .filter((s) => s.activeTiers.length > 0)
                      .map(
                        (s) =>
                          `<span class="hud-set-chip" style="color:${s.set.color};background:${s.set.bgColor};border-color:${s.set.color}66">${s.set.icon} ${s.set.name.replace('套', '')}${s.activeTiers[s.activeTiers.length - 1].requiredCount}件</span>`
                      )
                      .join('')}</div>`
                  : ''
              }
              <div class="bar-line">
                <span>转速</span>
                <div class="bar-bg anime-bar"><div id="hud-e-rpm" class="bar-val" style="width:100%;background:linear-gradient(90deg,#e11d48,#fb7185)"></div></div>
              </div>
              <div class="bar-line">
                <span>锁紧</span>
                <div class="bar-bg anime-bar"><div id="hud-e-lock" class="bar-val" style="width:100%;background:linear-gradient(90deg,#d97706,#fbbf24)"></div></div>
                <strong id="hud-e-lock-txt" class="hud-mini-num">${Math.round(e.lock)}</strong>
              </div>
              <div class="bar-line" style="display:none">
                <div class="bar-bg"><div id="hud-e-res" class="bar-val" style="width:24%"></div></div>
              </div>
            </div>
            <div class="hud-portrait-wrap">
              <div id="hud-e-ring" class="hud-portrait-ring" style="--ring-col:${e.stats.skill.color};--res-pct:${Math.floor(e.resonance)}%">
                <div class="hud-portrait-inner">
                  <img src="${e.stats.skill.spritePath}" alt="${e.stats.skill.spiritName}" />
                </div>
              </div>
              <span id="hud-e-res-txt" class="hud-res-pill">${Math.floor(e.resonance)}%</span>
            </div>
          </div>
        </div>

        <div class="arena-box">
          <canvas id="battle-canvas" width="640" height="480"></canvas>
        </div>

        <div class="battle-controls">
          <button class="action-btn dash-btn" id="btn-dash">
            <span>⚡ 蓄力冲刺 [Q / 拖动盘面]</span>
            <small id="lbl-dash">蓄能 72% · 越久冲越远</small>
            <div class="dash-charge-track"><div id="hud-dash-bar" class="dash-charge-fill" style="width:72%"></div></div>
          </button>
          <button class="action-btn parry-btn" id="btn-parry">
            <span>🛡️ 瞬防弹反 [W]</span>
            <small id="lbl-parry">就绪 · 完美弹反反伤吸转</small>
          </button>
          <button class="action-btn skill-btn" id="btn-skill" disabled>
            <span>🔥 圣兽共鸣 · ${p.stats.skill.name} [空格]</span>
            <small id="lbl-skill">共鸣充能中（满 100% 召唤 ${p.stats.skill.spiritName}）</small>
          </button>
        </div>
      </div>
    `;
  }

  private renderModalHTML(m: ModalState): string {
    const chips = m.lootIds
      .map((id) => {
        const part = PART_BY_ID[id];
        const rar = RARITY_META[part?.rarity ?? 'common'];
        return `<span class="loot-chip" style="color:${rar.color};background:${rar.bg}">${part?.name ?? id}</span>`;
      })
      .join('');

    return `
      <div class="modal-backdrop">
        <div class="modal-card">
          <h2>${m.title}</h2>
          <div style="font-size:13px;color:#cbd5e1;line-height:1.5">${m.subtitle}</div>
          ${
            m.lootIds.length > 0
              ? `<div>
                  <div style="font-size:11px;color:#94a3b8;margin-bottom:6px">相关零件：</div>
                  <div class="loot-chips">${chips}</div>
                </div>`
              : ''
          }
          ${m.extraLines
            .map((line) => `<div style="font-size:12px;color:#fbbf24">${line}</div>`)
            .join('')}

          <div class="modal-actions">
            ${
              m.kind === 'round_win'
                ? `
              <button class="btn-extract" id="modal-extract">收陀撤离 · 带走战利品</button>
              <button class="btn-push" id="modal-next-round" ${m.canPushNext ? '' : 'disabled'}>
                ${m.canPushNext ? '乘胜连战 · 再战下轮 →' : '已打穿本赛场'}
              </button>
            `
                : m.kind === 'unbox' && m.unboxedInstance
                ? `
              <button class="btn-extract" id="modal-equip-unboxed">立即装配上阵</button>
              <button class="btn-push" id="modal-close-only">收进仓库继续逛</button>
            `
                : `
              <button class="btn-extract" id="modal-back-garage" style="grid-column:span 2">返回改装工坊</button>
            `
            }
          </div>
        </div>
      </div>
    `;
  }

  private bindUIEvents(): void {
    this.root.querySelector('#btn-toggle-sound')?.addEventListener('click', () => {
      const muted = sound.toggleMute();
      if (!muted) sound.playUiClick();
      this.renderUI();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.nav as TabMode;
        if (next !== 'arena' && this.run?.active && this.battle?.phase === 'fighting') {
          this.showToast('对局进行中，分出胜负后可撤离切换页面！');
          return;
        }
        this.tab = next;
        this.renderUI();
      });
    });

    // ==================== GARAGE EVENTS ====================
    this.root.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeSlot = btn.dataset.slot as PartSlot;
        this.renderUI();
      });
    });

    this.root.querySelector('#btn-toggle-spin')?.addEventListener('click', () => {
      this.save.loadout.spin = this.save.loadout.spin === 'right' ? 'left' : 'right';
      this.persist();
      this.renderUI();
    });

    this.root.querySelector('#btn-randomize-build')?.addEventListener('click', () => {
      for (const slot of SLOTS) {
        const pool = this.save.inventory.filter((inst) => PART_BY_ID[inst.partId]?.slot === slot);
        if (pool.length > 0) {
          this.save.loadout[slot] = pool[Math.floor(Math.random() * pool.length)].uid;
        }
      }
      const eq = getEquippedPartIds(this.save);
      const sup = PART_BY_ID[eq.attackRing]?.spinSupport;
      this.save.loadout.spin =
        sup === 'right' ? 'right' : sup === 'left' ? 'left' : Math.random() < 0.5 ? 'right' : 'left';
      sound.playUiClick();
      this.persist();
      this.showToast('已随机组装一套新配装！');
      this.renderUI();
    });

    this.root.querySelector('#btn-open-sticker')?.addEventListener('click', () => {
      this.syncPainterFromCurrentSticker();
      this.stickerModalOpen = true;
      this.renderUI();
    });

    this.root.querySelector('#btn-go-arena')?.addEventListener('click', () => {
      this.tab = 'arena';
      this.renderUI();
    });

    const slider = this.root.querySelector<HTMLInputElement>('#spread-slider');
    slider?.addEventListener('input', () => {
      this.partGap = parseInt(slider.value, 10) || 0;
      this.garageViewer?.setGap(this.partGap);
      const label = slider.nextElementSibling;
      if (label) label.textContent = this.partGap === 0 ? '组装' : `+${this.partGap}`;
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-equip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const uid = btn.dataset.equip!;
        this.save.loadout[this.activeSlot] = uid;
        sound.playUiClick();
        this.persist();
        this.renderUI();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-safe]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = toggleSafeBoxPart(this.save, btn.dataset.safe!);
        this.persist();
        this.showToast(res.message);
        this.renderUI();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-scrap]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const gained = dismantlePart(this.save, btn.dataset.scrap!);
        if (gained > 0) {
          this.persist();
          this.showToast(`拆解成功，获得 +${gained} 合金`);
          this.renderUI();
        }
      });
    });

    this.root.querySelector('#btn-open-set-codex')?.addEventListener('click', () => {
      sound.playUiClick();
      this.setCodexOpen = true;
      this.renderUI();
    });

    this.root.querySelector('#btn-close-set-codex')?.addEventListener('click', () => {
      this.setCodexOpen = false;
      this.renderUI();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-filter-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.filterSet as 'all' | PartSetId;
        this.inventorySetFilter = val;
        this.renderUI();
      });
    });

    this.root.querySelector('#btn-repair-all')?.addEventListener('click', () => {
      const res = repairAllEquipped(this.save);
      if (res.count > 0) {
        sound.playUiClick();
        this.persist(true);
        this.showToast(
          `维修完成 ${res.count} 件！消耗 ${res.cost} 合金，结构疲劳致上限永久 -${res.totalMaxLoss}`
        );
        this.renderUI();
      } else {
        this.showToast('当前装备无需维修，或合金不足');
      }
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-repair]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = repairSinglePart(this.save, btn.dataset.repair!);
        if (res.repaired) {
          sound.playUiClick();
          this.persist(true);
          this.showToast(
            `已修复至 ${res.newMax}/${res.newMax}（消耗 ${res.cost} 合金，上限永久 -${res.maxLoss}）`
          );
          this.renderUI();
        } else {
          this.showToast(`合金不足（需 ${res.cost} 合金）或已达当前上限`);
        }
      });
    });

    this.root.querySelectorAll<HTMLInputElement>('[data-batch-rarity]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const r = cb.dataset.batchRarity as Rarity;
        if (cb.checked) this.batchRarities.add(r);
        else this.batchRarities.delete(r);
        this.renderUI();
      });
    });

    this.root.querySelector('#btn-batch-dismantle')?.addEventListener('click', () => {
      const res = batchDismantleByRarities(this.save, this.batchRarities);
      if (res.count > 0) {
        sound.playUiClick();
        this.persist(true);
        this.showToast(`一键拆解成功：已分解 ${res.count} 件未装备配件，获得 +${res.totalScrap} 合金！`);
        this.renderUI();
      } else {
        this.showToast('没有符合所选品质的可拆解未装备配件');
      }
    });

    const voxInput = this.root.querySelector<HTMLInputElement>('#vox-file-input');
    voxInput?.addEventListener('change', async () => {
      const file = voxInput.files?.[0];
      if (!file) return;
      const equippedIds = getEquippedPartIds(this.save);
      const targetPartId = equippedIds[this.activeSlot];
      try {
        await overridePartVolumeFromFile(targetPartId, file);
        this.showToast(`已热加载自定义体素：${file.name}`);
        await this.refreshGaragePreview();
        await this.populatePartThumbnails();
      } catch (err) {
        console.error(err);
        this.showToast('解析失败：请确认是标准 MagicaVoxel .vox 或水平切片 .png');
      }
    });

    // ==================== SHOP EVENTS ====================
    this.root.querySelectorAll<HTMLButtonElement>('[data-buy-box]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const box = SHOP_BOXES.find((b) => b.id === btn.dataset.buyBox);
        if (!box) return;
        const inst = buyShopBox(this.save, box);
        if (!inst) {
          this.showToast('合金不足，去赛场摸金或拆解多余零件吧！');
          return;
        }
        this.persist(true);
        const def = PART_BY_ID[inst.partId];
        sound.playUnbox(def.rarity);
        this.modal = {
          kind: 'unbox',
          title: `开箱成功 · ${RARITY_META[def.rarity].label}零件！`,
          subtitle: `你从【${box.name}】中开出了【${def.name}】（${SLOT_META[def.slot].short} · ${ARCHETYPE_META[def.archetype].label}）！`,
          lootIds: [def.id],
          extraLines: def.traitLabel ? [`专属特性：${def.traitLabel}`] : [],
          unboxedInstance: inst,
        };
        this.renderUI();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-buy-offer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const inst = buyShopDirectOffer(this.save, btn.dataset.buyOffer!);
        if (!inst) {
          this.showToast('合金不足或商品已售罄');
          return;
        }
        this.persist(true);
        const def = PART_BY_ID[inst.partId];
        this.showToast(`已购入【${def.name}】并存入仓库！`);
        this.renderUI();
      });
    });

    this.root.querySelector('#btn-refresh-shop')?.addEventListener('click', () => {
      if (refreshShopOffers(this.save)) {
        this.persist();
        this.showToast('黑市货架已刷新！');
        this.renderUI();
      } else {
        this.showToast('合金不足以刷新货架');
      }
    });

    this.root.querySelector('#btn-upgrade-safebox')?.addEventListener('click', () => {
      const nextSlots = upgradeSafeBoxSlots(this.save);
      if (nextSlots !== null) {
        this.persist(true);
        this.showToast(`战神保险箱已扩容至 ${nextSlots} 格！可同时保护 ${nextSlots} 件核心零件`);
        this.renderUI();
      }
    });

    // ==================== STICKER STUDIO EVENTS ====================
    this.root.querySelector('#btn-close-sticker')?.addEventListener('click', () => {
      this.stickerModalOpen = false;
      this.renderUI();
    });

    this.root.querySelector('[data-sticker-clear]')?.addEventListener('click', () => {
      this.save.customSticker = null;
      this.persist(true);
      this.stickerModalOpen = false;
      this.showToast('已恢复战神盖原版圣兽纹章');
      this.renderUI();
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-sticker-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = STICKER_PRESETS.find((p) => p.id === btn.dataset.stickerPreset);
        if (!preset) return;
        this.save.customSticker = {
          id: preset.id,
          name: preset.name,
          size: preset.size,
          pixels: [...preset.pixels],
        };
        this.paintPixels = [...preset.pixels];
        this.persist(true);
        this.stickerModalOpen = false;
        this.showToast(`已贴上【${preset.name}】贴纸！`);
        this.renderUI();
      });
    });

    const stickerFileInput = this.root.querySelector<HTMLInputElement>('#sticker-image-input');
    stickerFileInput?.addEventListener('change', async () => {
      const file = stickerFileInput.files?.[0];
      if (!file) return;
      try {
        const sticker = await imageFileToSticker(file, 19);
        this.save.customSticker = sticker;
        this.persist(true);
        this.stickerModalOpen = false;
        this.showToast(`已将图片【${sticker.name}】精印至陀螺战神盖！`);
        this.renderUI();
      } catch (err) {
        console.error(err);
        this.showToast('图片解析失败，请尝试 PNG 或 JPG 图片');
      }
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-swatch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.paintColor = btn.dataset.swatch ?? '';
        this.root.querySelectorAll('.swatch-btn').forEach((s) => s.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    const applyPaintCell = (cell: HTMLElement) => {
      const idx = Number(cell.dataset.pxIdx);
      if (Number.isNaN(idx)) return;
      this.paintPixels[idx] = this.paintColor;
      cell.style.background = this.paintColor || '#090d16';
    };

    const grid = this.root.querySelector('#sticker-pixel-grid');
    grid?.addEventListener('pointerdown', (e) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>('.pixel-cell');
      if (!target) return;
      this.isPainting = true;
      applyPaintCell(target);
    });
    grid?.addEventListener('pointermove', (e) => {
      if (!this.isPainting) return;
      const target = (e.target as HTMLElement).closest<HTMLElement>('.pixel-cell');
      if (target) applyPaintCell(target);
    });

    this.root.querySelector('#btn-clear-canvas')?.addEventListener('click', () => {
      this.paintPixels.fill('');
      this.root.querySelectorAll<HTMLElement>('.pixel-cell').forEach((c) => {
        c.style.background = '#090d16';
      });
    });

    this.root.querySelector('#btn-apply-painted')?.addEventListener('click', () => {
      const painted: CustomStickerData = {
        id: `paint_${Date.now().toString(36)}`,
        name: '手绘专属贴纸',
        size: STICKER_GRID_SIZE,
        pixels: [...this.paintPixels],
      };
      this.save.customSticker = painted;
      this.persist(true);
      this.stickerModalOpen = false;
      this.showToast('手绘专属贴纸已贴到陀螺顶面！');
      this.renderUI();
    });

    // ==================== ARENA & MODAL EVENTS ====================
    this.root.querySelectorAll<HTMLButtonElement>('[data-start-zone]').forEach((btn) => {
      btn.addEventListener('click', () => {
        void this.beginExtractionZone(btn.dataset.startZone!);
      });
    });

    const battleCanvas = this.root.querySelector<HTMLCanvasElement>('#battle-canvas');
    let aimPointerId = -1;
    battleCanvas?.addEventListener('pointerdown', (e) => {
      if (!this.battle) return;
      if (this.battle.phase === 'launch') {
        triggerPlayerLaunch(this.battle);
      } else if (this.battle.phase === 'fighting') {
        aimPointerId = e.pointerId;
        battleCanvas.setPointerCapture?.(e.pointerId);
        const pt = screenToArenaCoords(
          battleCanvas,
          e.clientX,
          e.clientY,
          this.battle.arenaRadius,
          this.battle.camera
        );
        setAimTarget(this.battle, true, pt.x, pt.y, true);
      }
    });
    battleCanvas?.addEventListener('pointermove', (e) => {
      if (!this.battle || this.battle.phase !== 'fighting') return;
      const pt = screenToArenaCoords(
        battleCanvas,
        e.clientX,
        e.clientY,
        this.battle.arenaRadius,
        this.battle.camera
      );
      setAimTarget(this.battle, true, pt.x, pt.y, aimPointerId === e.pointerId);
    });
    battleCanvas?.addEventListener('pointerup', (e) => {
      if (!this.battle) return;
      if (aimPointerId === e.pointerId) {
        aimPointerId = -1;
        battleCanvas.releasePointerCapture?.(e.pointerId);
        if (this.battle.phase === 'fighting') {
          const pt = screenToArenaCoords(
            battleCanvas,
            e.clientX,
            e.clientY,
            this.battle.arenaRadius,
            this.battle.camera
          );
          triggerPlayerDash(this.battle, pt.x, pt.y);
          setAimTarget(this.battle, e.pointerType === 'mouse', pt.x, pt.y, false);
        }
      }
    });
    battleCanvas?.addEventListener('pointercancel', (e) => {
      if (aimPointerId === e.pointerId) {
        aimPointerId = -1;
        if (this.battle) setAimTarget(this.battle, false, 0, 0, false);
      }
    });
    battleCanvas?.addEventListener('pointerleave', () => {
      if (aimPointerId === -1 && this.battle) {
        setAimTarget(this.battle, false, 0, 0, false);
      }
    });

    this.root.querySelector('#btn-dash')?.addEventListener('click', () => {
      if (this.battle) triggerPlayerDash(this.battle);
    });

    this.root.querySelector('#btn-parry')?.addEventListener('click', () => {
      if (this.battle) triggerPlayerParry(this.battle);
    });

    this.root.querySelector('#btn-skill')?.addEventListener('click', () => {
      if (this.battle) triggerPlayerSkill(this.battle);
    });

    this.root.querySelector('#modal-extract')?.addEventListener('click', () => {
      if (!this.run) return;
      const res = extractSafely(this.save, this.run);
      this.persist(true);
      void biliToy.submitExtractionScore(this.save.totalValueExtracted);
      this.battle = null;
      this.currentOpponent = null;
      this.modal = {
        kind: 'extracted',
        title: '撤离成功！满载而归',
        subtitle: `安全带出 ${res.extractedParts.length} 件零件与 ${res.scrapAdded} 合金（本趟撤离估值 ${res.totalValue}），已同步至存档！`,
        lootIds: res.extractedParts.map((p) => p.partId),
        extraLines: ['可以前往改装工坊装配新零件，或去合金商城开箱/扩容保险箱！'],
      };
      this.renderUI();
    });

    this.root.querySelector('#modal-next-round')?.addEventListener('click', () => {
      if (!this.run) return;
      this.run.round += 1;
      this.modal = null;
      void this.launchCurrentRound();
    });

    this.root.querySelector('#modal-equip-unboxed')?.addEventListener('click', () => {
      const inst = this.modal?.unboxedInstance;
      if (inst) {
        const def = PART_BY_ID[inst.partId];
        if (def) {
          this.save.loadout[def.slot] = inst.uid;
          this.activeSlot = def.slot;
          this.persist(true);
          this.showToast(`已装配【${def.name}】！`);
        }
      }
      this.modal = null;
      this.tab = 'garage';
      this.renderUI();
    });

    this.root.querySelector('#modal-close-only')?.addEventListener('click', () => {
      this.modal = null;
      this.renderUI();
    });

    this.root.querySelector('#modal-back-garage')?.addEventListener('click', () => {
      this.modal = null;
      this.run = null;
      this.battle = null;
      this.currentOpponent = null;
      this.tab = 'garage';
      this.renderUI();
    });
  }

  private async refreshGaragePreview(): Promise<void> {
    const canvas = this.root.querySelector<HTMLCanvasElement>('#garage-canvas');
    if (!canvas) return;
    const equippedIds = getEquippedPartIds(this.save);
    const parts = await loadPartVolumesForBey(equippedIds, this.save.customSticker ?? null);
    const spinSpeed = this.save.loadout.spin === 'right' ? 1.45 : -1.45;

    this.destroyGarageStack();
    this.garageViewer = createPartsGarageViewer(canvas, {
      parts,
      activeSlot: this.activeSlot,
      gap: this.partGap,
      autoSpin: spinSpeed,
    });
  }

  private async populatePartThumbnails(): Promise<void> {
    const imgs = this.root.querySelectorAll<HTMLImageElement>('img[data-thumb-part]');
    await Promise.all(
      Array.from(imgs).map(async (img) => {
        const id = img.dataset.thumbPart;
        if (!id) return;
        img.src = await getPartThumbnailUrl(id);
      })
    );
  }

  private async beginExtractionZone(zoneId: string): Promise<void> {
    this.run = startExtractionRun(zoneId);
    const myParts = getEquippedPartIds(this.save);
    biliToy.recordAsyncMirror({
      id: `mirror_${Date.now()}`,
      name: this.save.playerName,
      title: '玩家历史镜像',
      isAsyncMirror: true,
      partIds: myParts,
      spin: this.save.loadout.spin,
      aiSkillLevel: 0.72,
    });
    await this.launchCurrentRound();
  }

  private async launchCurrentRound(): Promise<void> {
    if (!this.run) return;
    const zone = ZONES.find((z) => z.id === this.run!.zoneId) ?? ZONES[0];
    const mirrors = biliToy.loadLocalMirrors();
    const opp = pickOpponentForRound(zone, this.run.round, mirrors);
    this.currentOpponent = opp;

    const playerPartIds = getEquippedPartIds(this.save);
    const playerDurs = getEquippedDurabilities(this.save);
    const playerStats = computeBeyStats(playerPartIds, this.save.loadout.spin, playerDurs);
    const enemyStats = computeBeyStats(opp.partIds, opp.spin);

    const [playerSheet, enemySheet] = await Promise.all([
      getBakedBeyTurntable(playerPartIds, 64, 96, this.save.customSticker ?? null),
      getBakedBeyTurntable(opp.partIds, 64, 96, null),
    ]);

    const partSheets = new Map<string, Awaited<ReturnType<typeof getBakedPartTurntable>>>();
    const uniquePartIds = new Set([...Object.values(playerPartIds), ...Object.values(opp.partIds)]);
    await Promise.all(
      Array.from(uniquePartIds).map(async (pid) => {
        partSheets.set(pid, await getBakedPartTurntable(pid, 20, 76));
      })
    );

    this.arenaAssets = { playerSheet, enemySheet, partSheets };
    this.battle = createBattleState(
      this.save.playerName,
      playerStats,
      opp.name,
      enemyStats,
      zone,
      this.run.carriedHpRatio
    );
    this.resultHandled = false;
    this.renderUI();
  }

  private startBattleLoop(): void {
    this.stopBattleLoop();
    this.lastFrameTs = performance.now();

    const tick = (now: number) => {
      const dt = (now - this.lastFrameTs) / 1000;
      this.lastFrameTs = now;

      if (this.battle && this.arenaAssets && this.tab === 'arena') {
        stepBattle(this.battle, dt, this.currentOpponent?.aiSkillLevel ?? 0.7);
        const canvas = this.root.querySelector<HTMLCanvasElement>('#battle-canvas');
        const ctx = canvas?.getContext('2d');
        if (canvas && ctx) {
          renderBattleCanvas(ctx, canvas.width, canvas.height, this.battle, this.arenaAssets);
        }
        this.syncBattleHud();

        if (this.battle.phase === 'finished' && this.battle.result && !this.resultHandled) {
          this.resultHandled = true;
          const delayMs = this.battle.result.reason === 'burst' ? 2450 : 1050;
          window.setTimeout(() => this.onBattleFinished(), delayMs);
        }
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private syncBattleHud(): void {
    if (!this.battle || !this.run) return;
    const p = this.battle.player;
    const e = this.battle.enemy;

    const setBar = (id: string, pct: number, txtId: string, txt: string) => {
      const el = document.getElementById(id);
      if (el) el.style.width = `${Math.max(0, Math.min(100, pct))}%`;
      const tel = document.getElementById(txtId);
      if (tel) tel.textContent = txt;
    };

    setBar('hud-p-rpm', (p.rpm / p.maxRpm) * 100, 'hud-p-rpm-txt', `${Math.round(p.rpm)}`);
    setBar('hud-p-lock', (p.lock / p.maxLock) * 100, 'hud-p-lock-txt', `${Math.round(p.lock)}`);
    setBar('hud-p-res', p.resonance, 'hud-p-res-txt', `${Math.floor(p.resonance)}%`);

    setBar('hud-e-rpm', (e.rpm / e.maxRpm) * 100, 'hud-e-rpm-txt', `${Math.round(e.rpm)}`);
    setBar('hud-e-lock', (e.lock / e.maxLock) * 100, 'hud-e-lock-txt', `${Math.round(e.lock)}`);
    setBar('hud-e-res', e.resonance, 'hud-e-res-txt', `${Math.floor(e.resonance)}%`);

    const syncRing = (ringId: string, res: number) => {
      const ring = document.getElementById(ringId);
      if (!ring) return;
      ring.style.setProperty('--res-pct', `${Math.max(0, Math.min(100, res)).toFixed(1)}%`);
      ring.classList.toggle('res-full', res >= 100);
    };
    syncRing('hud-p-ring', p.resonance);
    syncRing('hud-e-ring', e.resonance);

    const bagEl = document.getElementById('hud-bag-count');
    if (bagEl) {
      bagEl.textContent = `临时背包：${this.run.lootBag.length + this.battle.chestLootPartIds.length} 件零件`;
    }

    const dashBtn = document.getElementById('btn-dash') as HTMLButtonElement | null;
    const dashLbl = document.getElementById('lbl-dash');
    const dashBar = document.getElementById('hud-dash-bar');
    if (dashBtn && dashLbl) {
      const pct = Math.round(p.dashCharge * 100);
      const canDash = this.battle.phase === 'fighting' && p.dashCharge >= DASH_MIN_CHARGE;
      const isMax = p.dashCharge >= 0.95;
      dashBtn.disabled = !canDash;
      dashBtn.classList.toggle('dash-max', isMax && canDash);
      dashLbl.textContent = !canDash
        ? `蓄能中 ${pct}%`
        : isMax
        ? '满蓄 100% MAX · 超远距离重冲!'
        : `蓄能 ${pct}%（等待更久冲更远）`;
      if (dashBar) {
        dashBar.style.width = `${pct}%`;
        dashBar.style.background = isMax ? '#fbbf24' : canDash ? '#22d3ee' : '#64748b';
      }
    }

    const parryBtn = document.getElementById('btn-parry') as HTMLButtonElement | null;
    const parryLbl = document.getElementById('lbl-parry');
    if (parryBtn && parryLbl) {
      const activeParry = p.parryWindow > 0;
      const onCd = p.parryCooldown > 0 && !activeParry;
      parryBtn.disabled = this.battle.phase !== 'fighting' || onCd;
      parryBtn.classList.toggle('parry-active', activeParry);
      parryBtn.classList.toggle('parry-warn', Boolean(this.battle.enemyTelegraph) && !onCd);
      parryLbl.textContent = activeParry
        ? '弹反护盾生效中！'
        : onCd
        ? `冷却 ${p.parryCooldown.toFixed(1)}s`
        : this.battle.enemyTelegraph
        ? '敌方正在蓄力突袭，快弹反！'
        : '就绪 · 完美弹反反伤吸转';
    }

    const skillBtn = document.getElementById('btn-skill') as HTMLButtonElement | null;
    const skillLbl = document.getElementById('lbl-skill');
    if (skillBtn && skillLbl) {
      const ready = this.battle.phase === 'fighting' && p.resonance >= 100 && !p.activeSkill;
      skillBtn.disabled = !ready;
      skillBtn.classList.toggle('ready-skill', ready);
      skillLbl.textContent = p.activeSkill
        ? `圣兽降临中 (${p.skillTimer.toFixed(1)}s)`
        : ready
        ? `已满 100%！立即召唤 ${p.stats.skill.spiritName}`
        : `共鸣充能 ${Math.floor(p.resonance)}%`;
    }
  }

  private onBattleFinished(): void {
    if (!this.battle?.result || !this.run || !this.currentOpponent) return;
    const res = this.battle.result;
    const zone = ZONES.find((z) => z.id === this.run!.zoneId) ?? ZONES[0];
    const reasonMap = {
      burst: '爆裂解体 BURST KO！',
      over: '轰飞出盘 OVER FINISH！',
      spin: '持久停转 SPIN FINISH！',
    };

    if (res.winner === 'player') {
      this.save.wins += 1;
      applyEquippedBattleWear(this.save, true, res.reason);
      const winLoot = resolveRoundVictory(
        this.run,
        zone,
        this.currentOpponent.partIds,
        res.reason,
        res.chestLootPartIds
      );
      this.persist();

      const canPush = this.run.round < this.run.maxRounds;
      this.modal = {
        kind: 'round_win',
        title: `第 ${this.run.round} 轮胜利 · ${reasonMap[res.reason]}`,
        subtitle: `你从【${this.currentOpponent.name}】及赛场宝箱搜刮到 ${winLoot.droppedEnemyParts.length} 件零件、+${winLoot.scrapGain} 合金！当前临时背包共 ${this.run.lootBag.length} 件待撤离。`,
        lootIds: this.run.lootBag,
        extraLines: [
          canPush
            ? `若继续深入第 ${this.run.round + 1} 轮，我方初始状态将按 ${Math.round(
                this.run.carriedHpRatio * 100
              )}% 继承；若翻车将丢失全部临时背包！`
            : '已打穿本赛场最终轮，立即收陀带走全部战利品！',
        ],
        canPushNext: canPush,
      };
    } else {
      const defeat = resolveRunDefeat(this.save, this.run, zone, res.reason);
      this.persist(true);
      const extraLines: string[] = [];
      const safeNames = getSafeBoxUids(this.save)
        .map((uid) => {
          const inst = this.save.inventory.find((i) => i.uid === uid);
          return inst ? PART_BY_ID[inst.partId]?.name : null;
        })
        .filter(Boolean);
      if (safeNames.length > 0) {
        extraLines.push(`战神保险箱成功保住了你的【${safeNames.join('、')}】！`);
      }
      if (defeat.replenishedStarter) {
        extraLines.push('已触发防破产低保：免费补发制式基础零件，可零成本再战！');
      }

      this.modal = {
        kind: 'defeat',
        title: `撤离失败 · ${reasonMap[res.reason]}`,
        subtitle: `本局丢失临时背包内 ${defeat.lostLootCount} 件零件${
          defeat.lostEquippedPartIds.length > 0
            ? `，且身上掉落了 ${defeat.lostEquippedPartIds.length} 件未保险零件！`
            : '（本赛场未掉落自带装备）。'
        }`,
        lootIds: defeat.lostEquippedPartIds,
        extraLines,
      };
    }

    this.renderUI();
  }
}

const app = new BeybladeApp(document.getElementById('app')!);
void app.init();
