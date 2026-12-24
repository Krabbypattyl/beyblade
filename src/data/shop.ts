import { PART_CATALOG } from './parts';
import { rollLootPartId } from './zones';
import type { Rarity, ShopDirectOffer } from '../types';

export interface ShopBoxDef {
  id: string;
  name: string;
  badge: string;
  price: number;
  accentColor: string;
  description: string;
  weights: Record<Rarity, number>;
}

export const SHOP_BOXES: ShopBoxDef[] = [
  {
    id: 'box_standard',
    name: '街头配件补给箱',
    badge: '高性价比',
    price: 60,
    accentColor: '#38bdf8',
    description: '必出 1 件随机部位零件，精良(蓝) 62% · 史诗(紫) 22% · 圣兽金 4%。',
    weights: { common: 12, rare: 62, epic: 22, legendary: 4 },
  },
  {
    id: 'box_epic',
    name: '暗盘史诗重铸箱',
    badge: '保底蓝装',
    price: 160,
    accentColor: '#c084fc',
    description: '剔除白装！精良(蓝) 35% · 史诗(紫) 50% · 圣兽金 15%，快速成型流派。',
    weights: { common: 0, rare: 35, epic: 50, legendary: 15 },
  },
  {
    id: 'box_legendary',
    name: '圣兽核心传奇金箱',
    badge: '金装40%',
    price: 360,
    accentColor: '#fbbf24',
    description: '顶级黑市货源！保底史诗(紫) 60%，圣兽金(金)高达 40%！',
    weights: { common: 0, rare: 0, epic: 60, legendary: 40 },
  },
];

export const SHOP_REFRESH_COST = 25;

export function getSafeBoxUpgradeCost(currentSlots: number): number | null {
  if (currentSlots <= 1) return 320;
  if (currentSlots === 2) return 680;
  return null;
}

const DIRECT_PRICE_BY_RARITY: Record<Rarity, number> = {
  common: 35,
  rare: 95,
  epic: 210,
  legendary: 460,
};

export function generateShopOffers(): ShopDirectOffer[] {
  const slots: Rarity[] = ['rare', 'rare', 'rare', 'epic', 'epic', 'legendary'];
  const pickedIds = new Set<string>();
  const offers: ShopDirectOffer[] = [];

  for (let i = 0; i < slots.length; i++) {
    const targetRarity = slots[i];
    const pool = PART_CATALOG.filter(
      (p) => p.rarity === targetRarity && !pickedIds.has(p.id)
    );
    const fallback = PART_CATALOG.filter((p) => p.rarity === targetRarity);
    const list = pool.length > 0 ? pool : fallback;
    const chosen = list[Math.floor(Math.random() * list.length)];
    pickedIds.add(chosen.id);
    offers.push({
      offerId: `offer_${Date.now().toString(36)}_${i}`,
      partId: chosen.id,
      price: DIRECT_PRICE_BY_RARITY[chosen.rarity],
      sold: false,
    });
  }

  return offers;
}

export function openShopBox(box: ShopBoxDef): string {
  return rollLootPartId(box.weights);
}
