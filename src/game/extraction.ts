import { PART_BY_ID, STARTER_PART_IDS } from '../data/parts';
import {
  SHOP_REFRESH_COST,
  generateShopOffers,
  getSafeBoxUpgradeCost,
  openShopBox,
  type ShopBoxDef,
} from '../data/shop';
import { ZONES, rollLootPartId } from '../data/zones';
import type {
  ExtractionRunState,
  FinishReason,
  OwnedPartInstance,
  PartSlot,
  PlayerSaveData,
  Rarity,
  ZoneDef,
} from '../types';

const SLOTS: PartSlot[] = ['core', 'attackRing', 'weightRing', 'shaft', 'tip'];
const MIN_DURABILITY_FLOOR = 5;
const MIN_MAX_DURABILITY = 25;

/**
 * 塔科夫/暗区风格维修疲劳系数：
 * 维修时永久扣除「损失耐久 × 材质疲劳系数 × 破损加重系数」的耐久上限
 * （例：精良配件 50/100 维修 → 损失 50×0.28×1.175 ≈ 16 → 只能修至 84/84！）
 */
const REPAIR_WEAR_RATIO: Record<Rarity, number> = {
  common: 0.34,
  rare: 0.28,
  epic: 0.23,
  legendary: 0.18,
};

const REPAIR_COST_RATE: Record<Rarity, number> = {
  common: 0.25,
  rare: 0.36,
  epic: 0.5,
  legendary: 0.68,
};

export interface RepairPreview {
  canRepair: boolean;
  missing: number;
  maxLoss: number;
  newMaxDurability: number;
  newDurability: number;
  cost: number;
}

let uidCounter = 1;
export function makeUid(prefix = 'p'): string {
  uidCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${uidCounter.toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export function createPartInstance(partId: string): OwnedPartInstance {
  return {
    uid: makeUid('part'),
    partId,
    durability: 100,
    maxDurability: 100,
  };
}

export function createInitialSave(playerName = '飓风见习手'): PlayerSaveData {
  // 新手初始赠送 5 件制式基础装 + 12 件流派套装体验装（开局即可自由切 2件套/4件套体验套装共鸣！）
  const core = createPartInstance(STARTER_PART_IDS.core);
  const atk = createPartInstance(STARTER_PART_IDS.attackRing);
  const wgt = createPartInstance(STARTER_PART_IDS.weightRing);
  const shf = createPartInstance(STARTER_PART_IDS.shaft);
  const tip = createPartInstance(STARTER_PART_IDS.tip);

  const bonusParts = [
    // 烈风天鹰套（4件齐：开局直接体验 4件套【天鹰破锁】）
    createPartInstance('core_wind_eagle'),
    createPartInstance('atk_tempest_scythe'),
    createPartInstance('wgt_tempest_turbine'),
    createPartInstance('tip_flat_rush'),
    // 雷霆机甲套（2件：可秒切【电磁超载】）
    createPartInstance('core_thunder_volt'),
    createPartInstance('atk_thunder_saw'),
    createPartInstance('shf_thunder_pulse'),
    // 玄武重装套（2件：可秒切防御反震）
    createPartInstance('core_bastion_tortoise'),
    createPartInstance('atk_aegis_dome'),
    createPartInstance('tip_ball_anchor'),
    // 左旋吸转与额外特色散件
    createPartInstance('atk_rubber_vortex'),
    createPartInstance('wgt_bronze_flywheel'),
  ];

  // 默认把烈风天翼盖放入战神保险箱作为示范
  bonusParts[0].lockedInSafeBox = true;

  return {
    version: 2,
    playerName,
    scrap: 180,
    wins: 0,
    extractions: 0,
    totalValueExtracted: 0,
    safeBoxPartUid: bonusParts[0].uid,
    safeBoxPartUids: [bonusParts[0].uid],
    maxSafeBoxSlots: 1,
    customSticker: null,
    shopOffers: generateShopOffers(),
    inventory: [core, atk, wgt, shf, tip, ...bonusParts],
    loadout: {
      core: bonusParts[0].uid, // 烈风天翼盖 (烈风1)
      attackRing: bonusParts[1].uid, // 飓风三镰刃 (烈风2)
      weightRing: bonusParts[2].uid, // 烈风涡轮配重环 (烈风3)
      shaft: shf.uid,
      tip: bonusParts[3].uid, // 星齿暴走平底尖 (烈风4 -> 激活烈风4件套!)
      spin: 'right',
    },
  };
}

/**
 * 归一化旧存档，确保多格保险箱、黑市货架完整，并为 v1 老玩家发放一次性「配件扩充补给包」
 */
export function normalizeSave(save: PlayerSaveData): PlayerSaveData {
  if (!save.version || save.version < 2) {
    const ownedIds = new Set(save.inventory.map((i) => i.partId));
    const expansionGiftIds = [
      'wgt_tempest_turbine',
      'core_thunder_volt',
      'atk_thunder_saw',
      'shf_thunder_pulse',
      'tip_thunder_skate',
      'core_bastion_tortoise',
      'atk_aegis_dome',
      'wgt_bronze_flywheel',
    ];
    for (const pid of expansionGiftIds) {
      if (!ownedIds.has(pid)) {
        save.inventory.push(createPartInstance(pid));
      }
    }
    save.scrap += 160;
    save.shopOffers = generateShopOffers();
    save.version = 2;
  }

  if (!save.maxSafeBoxSlots || save.maxSafeBoxSlots < 1) {
    save.maxSafeBoxSlots = 1;
  }
  if (!Array.isArray(save.safeBoxPartUids)) {
    save.safeBoxPartUids = save.safeBoxPartUid ? [save.safeBoxPartUid] : [];
  }
  // 清理已不存在的 UID
  const validUids = new Set(save.inventory.map((i) => i.uid));
  save.safeBoxPartUids = save.safeBoxPartUids
    .filter((uid) => validUids.has(uid))
    .slice(0, save.maxSafeBoxSlots);
  save.safeBoxPartUid = save.safeBoxPartUids[0] ?? null;

  if (!Array.isArray(save.shopOffers) || save.shopOffers.length < 6) {
    save.shopOffers = generateShopOffers();
  }
  if (save.customSticker === undefined) {
    save.customSticker = null;
  }
  return save;
}

export function getSafeBoxUids(save: PlayerSaveData): string[] {
  normalizeSave(save);
  return save.safeBoxPartUids ?? [];
}

export function toggleSafeBoxPart(
  save: PlayerSaveData,
  uid: string
): { locked: boolean; message: string } {
  normalizeSave(save);
  const list = save.safeBoxPartUids!;
  const maxSlots = save.maxSafeBoxSlots ?? 1;
  const idx = list.indexOf(uid);
  if (idx >= 0) {
    list.splice(idx, 1);
    save.safeBoxPartUid = list[0] ?? null;
    return { locked: false, message: '已移出战神保险箱' };
  }
  if (list.length >= maxSlots) {
    // 满槽时替换最早锁定的那 1 格（如果是 1 格则直接切换，体验顺滑）
    list.shift();
  }
  list.push(uid);
  save.safeBoxPartUid = list[0] ?? null;
  return {
    locked: true,
    message: `已锁入战神保险箱（当前 ${list.length}/${maxSlots} 格受保护）`,
  };
}

/**
 * 破产低保：确保每个槽位至少有一件可用的零件（免费补发制式白装）
 */
export function ensureStarterFloor(save: PlayerSaveData): boolean {
  let replenished = false;
  for (const slot of SLOTS) {
    const equippedUid = save.loadout[slot];
    const hasEquipped = save.inventory.some((i) => i.uid === equippedUid);
    if (!hasEquipped) {
      const existingInSlot = save.inventory.find(
        (i) => PART_BY_ID[i.partId]?.slot === slot
      );
      if (existingInSlot) {
        save.loadout[slot] = existingInSlot.uid;
      } else {
        const freePart = createPartInstance(STARTER_PART_IDS[slot]);
        save.inventory.push(freePart);
        save.loadout[slot] = freePart.uid;
        replenished = true;
      }
    }
  }
  return replenished;
}

export function getEquippedPartIds(save: PlayerSaveData): Record<PartSlot, string> {
  ensureStarterFloor(save);
  const result = {} as Record<PartSlot, string>;
  for (const slot of SLOTS) {
    const inst = save.inventory.find((i) => i.uid === save.loadout[slot]);
    result[slot] = inst?.partId ?? STARTER_PART_IDS[slot];
  }
  return result;
}

export function getEquippedDurabilities(save: PlayerSaveData): Record<PartSlot, number> {
  ensureStarterFloor(save);
  const result = {} as Record<PartSlot, number>;
  for (const slot of SLOTS) {
    const inst = save.inventory.find((i) => i.uid === save.loadout[slot]);
    result[slot] = inst?.durability ?? 100;
  }
  return result;
}

/**
 * 战斗磨损：每场对局都会消耗已装备零件的当前耐久（胜利轻磨，战败/爆裂重损）
 */
export function applyEquippedBattleWear(
  save: PlayerSaveData,
  isVictory: boolean,
  finishReason: FinishReason
): number {
  const baseWear = isVictory
    ? finishReason === 'burst'
      ? 8
      : 5
    : finishReason === 'burst'
    ? 26
    : 15;

  let totalWear = 0;
  for (const slot of SLOTS) {
    const inst = save.inventory.find((i) => i.uid === save.loadout[slot]);
    if (!inst) continue;
    // 攻击环与陀尖受力最大，磨损略高 2 点
    const slotExtra = slot === 'attackRing' || slot === 'tip' ? 2 : 0;
    const before = inst.durability;
    inst.durability = Math.max(MIN_DURABILITY_FLOOR, inst.durability - (baseWear + slotExtra));
    totalWear += before - inst.durability;
  }
  return totalWear;
}

export function startExtractionRun(zoneId: string): ExtractionRunState {
  const zone = ZONES.find((z) => z.id === zoneId) ?? ZONES[0];
  return {
    active: true,
    zoneId: zone.id,
    round: 1,
    maxRounds: zone.maxRounds,
    lootBag: [],
    lootScrap: 0,
    carriedHpRatio: 1.0,
    defeatedCount: 0,
  };
}

export function resolveRoundVictory(
  run: ExtractionRunState,
  zone: ZoneDef,
  opponentPartIds: Record<PartSlot, string>,
  finishReason: FinishReason,
  chestLootPartIds: string[]
): { droppedEnemyParts: string[]; scrapGain: number } {
  // 击败对手：爆裂解体固定掉 2 件对手零件，其他胜利方式掉 1 件
  const enemySlots = [...SLOTS].sort(() => Math.random() - 0.5);
  const dropCount = finishReason === 'burst' ? 2 : 1;
  const droppedEnemyParts: string[] = [];

  for (let i = 0; i < dropCount; i++) {
    const partId = opponentPartIds[enemySlots[i]];
    if (partId) droppedEnemyParts.push(partId);
  }

  // 如果这一轮没捡到宝箱，高危区小概率额外掉落一件随机稀有件
  if (chestLootPartIds.length === 0 && Math.random() < 0.35) {
    chestLootPartIds.push(rollLootPartId(zone.rarityWeights));
  }

  const allLoot = [...droppedEnemyParts, ...chestLootPartIds];
  run.lootBag.push(...allLoot);

  const scrapGain = Math.round(
    (25 + run.round * 15 + (finishReason === 'burst' ? 20 : 0)) * zone.rewardMultiplier
  );
  run.lootScrap += scrapGain;
  run.defeatedCount += 1;
  // 下一轮会保留 78%~92% 的初始状态，制造“要不要见好就收”的搜打撤张力
  run.carriedHpRatio = Math.max(0.62, run.carriedHpRatio - 0.12);

  return { droppedEnemyParts: allLoot, scrapGain };
}

export function extractSafely(
  save: PlayerSaveData,
  run: ExtractionRunState
): { extractedParts: OwnedPartInstance[]; scrapAdded: number; totalValue: number } {
  const extractedParts = run.lootBag.map((id) => createPartInstance(id));
  save.inventory.push(...extractedParts);
  save.scrap += run.lootScrap;
  save.extractions += 1;

  const partValue = extractedParts.reduce(
    (sum, inst) => sum + (PART_BY_ID[inst.partId]?.scrapValue ?? 15),
    0
  );
  const totalValue = partValue + run.lootScrap;
  save.totalValueExtracted += totalValue;

  run.active = false;
  return { extractedParts, scrapAdded: run.lootScrap, totalValue };
}

export function resolveRunDefeat(
  save: PlayerSaveData,
  run: ExtractionRunState,
  zone: ZoneDef,
  finishReason: FinishReason
): {
  lostLootCount: number;
  lostEquippedPartIds: string[];
  replenishedStarter: boolean;
} {
  const lostLootCount = run.lootBag.length;
  const lostEquippedPartIds: string[] = [];

  // 战败清空未撤离战利品袋
  run.lootBag = [];
  run.lootScrap = 0;
  run.active = false;

  // 战败加重损耗已装备零件耐久
  applyEquippedBattleWear(save, false, finishReason);

  // 中/高危区：扣除未在保险箱内的自带零件
  if (zone.dropEquippedOnLose && zone.maxEquippedDrops > 0) {
    const dropCount =
      finishReason === 'burst'
        ? zone.maxEquippedDrops
        : Math.min(1, zone.maxEquippedDrops);

    const safeSet = new Set(getSafeBoxUids(save));
    const removableUids = SLOTS.map((slot) => save.loadout[slot]).filter((uid) => {
      if (safeSet.has(uid)) return false;
      const inst = save.inventory.find((i) => i.uid === uid);
      // 不扣除基础白装，避免无意义折腾
      return inst && PART_BY_ID[inst.partId]?.rarity !== 'common';
    });

    const shuffled = removableUids.sort(() => Math.random() - 0.5).slice(0, dropCount);
    for (const uid of shuffled) {
      const idx = save.inventory.findIndex((i) => i.uid === uid);
      if (idx >= 0) {
        lostEquippedPartIds.push(save.inventory[idx].partId);
        save.inventory.splice(idx, 1);
      }
    }
  }

  const replenishedStarter = ensureStarterFloor(save);
  return { lostLootCount, lostEquippedPartIds, replenishedStarter };
}

export function getPartScrapValue(inst: OwnedPartInstance): number {
  const base = PART_BY_ID[inst.partId]?.scrapValue ?? 10;
  // 上限越残旧，拆解所得合金越少（保底 45% 残值）
  const conditionFactor = 0.45 + 0.55 * (Math.max(0, inst.maxDurability) / 100);
  return Math.max(5, Math.round(base * conditionFactor));
}

export function dismantlePart(save: PlayerSaveData, uid: string): number {
  if (Object.values(save.loadout).includes(uid)) return 0;
  if (getSafeBoxUids(save).includes(uid)) return 0;
  const idx = save.inventory.findIndex((i) => i.uid === uid);
  if (idx < 0) return 0;
  const value = getPartScrapValue(save.inventory[idx]);
  save.inventory.splice(idx, 1);
  save.scrap += value;
  return value;
}

/**
 * 预览按勾选品质可一键拆解的未装备、未入保险箱零件
 */
export function previewBatchDismantle(
  save: PlayerSaveData,
  selectedRarities: Set<Rarity>
): { count: number; totalScrap: number; uids: string[] } {
  const equippedSet = new Set<string>([
    save.loadout.core,
    save.loadout.attackRing,
    save.loadout.weightRing,
    save.loadout.shaft,
    save.loadout.tip,
  ]);
  const safeSet = new Set(getSafeBoxUids(save));
  const uids: string[] = [];
  let totalScrap = 0;

  for (const inst of save.inventory) {
    if (equippedSet.has(inst.uid)) continue;
    if (safeSet.has(inst.uid)) continue;
    const def = PART_BY_ID[inst.partId];
    if (!def || !selectedRarities.has(def.rarity)) continue;
    uids.push(inst.uid);
    totalScrap += getPartScrapValue(inst);
  }

  return { count: uids.length, totalScrap, uids };
}

/**
 * 一键拆解所有未装备且未锁定保险箱的已勾选品质配件
 */
export function batchDismantleByRarities(
  save: PlayerSaveData,
  selectedRarities: Set<Rarity>
): { count: number; totalScrap: number } {
  const preview = previewBatchDismantle(save, selectedRarities);
  if (preview.count === 0) return { count: 0, totalScrap: 0 };
  const removeSet = new Set(preview.uids);
  save.inventory = save.inventory.filter((inst) => !removeSet.has(inst.uid));
  save.scrap += preview.totalScrap;
  return { count: preview.count, totalScrap: preview.totalScrap };
}

// ==================== 合金黑市商城操作 ====================

export function buyShopBox(
  save: PlayerSaveData,
  box: ShopBoxDef
): OwnedPartInstance | null {
  if (save.scrap < box.price) return null;
  save.scrap -= box.price;
  const partId = openShopBox(box);
  const inst = createPartInstance(partId);
  save.inventory.push(inst);
  return inst;
}

export function buyShopDirectOffer(
  save: PlayerSaveData,
  offerId: string
): OwnedPartInstance | null {
  normalizeSave(save);
  const offer = save.shopOffers?.find((o) => o.offerId === offerId);
  if (!offer || offer.sold || save.scrap < offer.price) return null;
  save.scrap -= offer.price;
  offer.sold = true;
  const inst = createPartInstance(offer.partId);
  save.inventory.push(inst);
  return inst;
}

export function refreshShopOffers(save: PlayerSaveData): boolean {
  normalizeSave(save);
  if (save.scrap < SHOP_REFRESH_COST) return false;
  save.scrap -= SHOP_REFRESH_COST;
  save.shopOffers = generateShopOffers();
  return true;
}

export function upgradeSafeBoxSlots(save: PlayerSaveData): number | null {
  normalizeSave(save);
  const cur = save.maxSafeBoxSlots ?? 1;
  const cost = getSafeBoxUpgradeCost(cur);
  if (cost === null || save.scrap < cost) return null;
  save.scrap -= cost;
  save.maxSafeBoxSlots = cur + 1;
  return save.maxSafeBoxSlots;
}

/**
 * 计算单个零件维修后的新上限与费用：
 * - 剩余耐久越低（missing 越大），单次维修永久扣除的上限越多（带破损加重系数）
 * - 高品质合金疲劳抗性更强（圣兽金 18% < 史诗 23% < 精良 28% < 制式 34%）
 */
export function previewPartRepair(inst: OwnedPartInstance): RepairPreview {
  const missing = Math.max(0, inst.maxDurability - inst.durability);
  if (missing <= 0) {
    return {
      canRepair: false,
      missing: 0,
      maxLoss: 0,
      newMaxDurability: inst.maxDurability,
      newDurability: inst.durability,
      cost: 0,
    };
  }

  const rarity: Rarity = PART_BY_ID[inst.partId]?.rarity ?? 'common';
  const wearRatio = REPAIR_WEAR_RATIO[rarity];
  // 破损越严重（missing 越高），结构疲劳惩罚越重；勤于保养则折损更少
  const severityFactor = 1 + 0.35 * (missing / 100);
  const rawLoss = Math.max(1, Math.round(missing * wearRatio * severityFactor));
  const flooredMax = Math.max(MIN_MAX_DURABILITY, inst.maxDurability - rawLoss);
  const newMaxDurability = Math.max(inst.durability, flooredMax);
  const actualGain = newMaxDurability - inst.durability;

  if (actualGain <= 0) {
    return {
      canRepair: false,
      missing,
      maxLoss: 0,
      newMaxDurability: inst.maxDurability,
      newDurability: inst.durability,
      cost: 0,
    };
  }

  const maxLoss = inst.maxDurability - newMaxDurability;
  const cost = Math.max(2, Math.ceil(actualGain * REPAIR_COST_RATE[rarity]));

  return {
    canRepair: true,
    missing,
    maxLoss,
    newMaxDurability,
    newDurability: newMaxDurability,
    cost,
  };
}

export function repairSinglePart(
  save: PlayerSaveData,
  uid: string
): { repaired: boolean; cost: number; maxLoss: number; newMax: number } {
  const inst = save.inventory.find((i) => i.uid === uid);
  if (!inst) return { repaired: false, cost: 0, maxLoss: 0, newMax: 0 };
  const p = previewPartRepair(inst);
  if (!p.canRepair || save.scrap < p.cost) {
    return { repaired: false, cost: p.cost, maxLoss: p.maxLoss, newMax: p.newMaxDurability };
  }
  save.scrap -= p.cost;
  inst.maxDurability = p.newMaxDurability;
  inst.durability = p.newDurability;
  return { repaired: true, cost: p.cost, maxLoss: p.maxLoss, newMax: p.newMaxDurability };
}

export function previewRepairAllEquipped(save: PlayerSaveData): {
  count: number;
  totalCost: number;
  totalMaxLoss: number;
} {
  let count = 0;
  let totalCost = 0;
  let totalMaxLoss = 0;
  for (const slot of SLOTS) {
    const inst = save.inventory.find((i) => i.uid === save.loadout[slot]);
    if (!inst) continue;
    const p = previewPartRepair(inst);
    if (p.canRepair) {
      count += 1;
      totalCost += p.cost;
      totalMaxLoss += p.maxLoss;
    }
  }
  return { count, totalCost, totalMaxLoss };
}

export function repairAllEquipped(save: PlayerSaveData): {
  count: number;
  cost: number;
  totalMaxLoss: number;
} {
  const preview = previewRepairAllEquipped(save);
  if (preview.count === 0 || save.scrap < preview.totalCost) {
    return { count: 0, cost: 0, totalMaxLoss: 0 };
  }
  save.scrap -= preview.totalCost;
  for (const slot of SLOTS) {
    const inst = save.inventory.find((i) => i.uid === save.loadout[slot]);
    if (!inst) continue;
    const p = previewPartRepair(inst);
    if (p.canRepair) {
      inst.maxDurability = p.newMaxDurability;
      inst.durability = p.newDurability;
    }
  }
  return {
    count: preview.count,
    cost: preview.totalCost,
    totalMaxLoss: preview.totalMaxLoss,
  };
}
