import type { MirrorOpponent, PartSlot, Rarity, ZoneDef } from '../types';
import { PART_CATALOG } from './parts';

export const ZONES: ZoneDef[] = [
  {
    id: 'street_dish',
    name: '街头铁盘',
    subtitle: '低危摸金 · 战败不掉自带零件，仅掉本局拾取物',
    riskLevel: 'low',
    maxRounds: 3,
    dropEquippedOnLose: false,
    maxEquippedDrops: 0,
    rarityWeights: { common: 48, rare: 38, epic: 12, legendary: 2 },
    rewardMultiplier: 1.0,
    arenaColor: '#1e293b',
    ringColor: '#38bdf8',
  },
  {
    id: 'underground_pit',
    name: '地下暗盘',
    subtitle: '中危博弈 · 蓝紫装高爆率，战败随机掉 1 件未保险零件',
    riskLevel: 'mid',
    maxRounds: 4,
    dropEquippedOnLose: true,
    maxEquippedDrops: 1,
    rarityWeights: { common: 22, rare: 42, epic: 28, legendary: 8 },
    rewardMultiplier: 1.6,
    arenaColor: '#1f1633',
    ringColor: '#a855f7',
  },
  {
    id: 'hurricane_ruins',
    name: '飓风圣兽遗迹',
    subtitle: '高危死斗 · 圣兽金装出没，爆裂战败最多掉 2 件未保险零件',
    riskLevel: 'high',
    maxRounds: 5,
    dropEquippedOnLose: true,
    maxEquippedDrops: 2,
    rarityWeights: { common: 8, rare: 28, epic: 40, legendary: 24 },
    rewardMultiplier: 2.5,
    arenaColor: '#2a1612',
    ringColor: '#f59e0b',
  },
];

export const PRESET_OPPONENTS: MirrorOpponent[] = [
  {
    id: 'npc_rookie',
    name: '街头阿飞',
    title: '制式速攻手',
    isAsyncMirror: false,
    spin: 'right',
    aiSkillLevel: 0.45,
    partIds: {
      core: 'core_starter_spark',
      attackRing: 'atk_tempest_scythe',
      weightRing: 'wgt_starter_iron',
      shaft: 'shf_starter_std',
      tip: 'tip_flat_rush',
    },
  },
  {
    id: 'npc_eagle',
    name: '叶风·残影',
    title: '烈风天鹰 5件套',
    isAsyncMirror: true,
    spin: 'right',
    aiSkillLevel: 0.65,
    partIds: {
      core: 'core_wind_eagle',
      attackRing: 'atk_tempest_scythe',
      weightRing: 'wgt_tempest_turbine',
      shaft: 'shf_low_striker',
      tip: 'tip_flat_rush',
    },
  },
  {
    id: 'npc_thunder',
    name: '电弧技师·K',
    title: '雷霆机甲 5件套',
    isAsyncMirror: true,
    spin: 'right',
    aiSkillLevel: 0.7,
    partIds: {
      core: 'core_thunder_volt',
      attackRing: 'atk_thunder_saw',
      weightRing: 'wgt_thunder_coil',
      shaft: 'shf_thunder_pulse',
      tip: 'tip_thunder_skate',
    },
  },
  {
    id: 'npc_bastion',
    name: '铁壁老陈',
    title: '玄武重装 5件套',
    isAsyncMirror: true,
    spin: 'right',
    aiSkillLevel: 0.74,
    partIds: {
      core: 'core_bastion_tortoise',
      attackRing: 'atk_aegis_dome',
      weightRing: 'wgt_titan_bastion',
      shaft: 'shf_spring_guard',
      tip: 'tip_ball_anchor',
    },
  },
  {
    id: 'npc_solar',
    name: '赤炎狂战·烈',
    title: '炽阳炎龙 5件套',
    isAsyncMirror: true,
    spin: 'right',
    aiSkillLevel: 0.8,
    partIds: {
      core: 'core_solar_phoenix',
      attackRing: 'atk_solar_fang',
      weightRing: 'wgt_eccentric_smash',
      shaft: 'shf_blaze_recoil',
      tip: 'tip_jag_vulcan',
    },
  },
  {
    id: 'npc_owl',
    name: '夜幕吸能师',
    title: '暗影夜枭 5件套',
    isAsyncMirror: true,
    spin: 'left',
    aiSkillLevel: 0.84,
    partIds: {
      core: 'core_shadow_owl',
      attackRing: 'atk_rubber_vortex',
      weightRing: 'wgt_aero_feather',
      shaft: 'shf_free_bearing',
      tip: 'tip_needle_phantom',
    },
  },
  {
    id: 'npc_dragon',
    name: '战神·逆旋苍龙',
    title: '逆旋苍龙 终极满配',
    isAsyncMirror: true,
    spin: 'left',
    aiSkillLevel: 0.94,
    partIds: {
      core: 'core_abyss_dragon',
      attackRing: 'atk_abyss_eclipse',
      weightRing: 'wgt_abyss_singularity',
      shaft: 'shf_abyss_gyro',
      tip: 'tip_abyss_orbit',
    },
  },
];

export function rollLootPartId(weights: Record<Rarity, number>, preferredSlot?: PartSlot): string {
  const entries = Object.entries(weights) as [Rarity, number][];
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = Math.random() * total;
  let pickedRarity: Rarity = 'common';
  for (const [rarity, w] of entries) {
    r -= w;
    if (r <= 0) {
      pickedRarity = rarity;
      break;
    }
  }
  let pool = PART_CATALOG.filter((p) => p.rarity === pickedRarity && (!preferredSlot || p.slot === preferredSlot));
  if (pool.length === 0) {
    pool = PART_CATALOG.filter((p) => p.rarity === pickedRarity);
  }
  if (pool.length === 0) pool = PART_CATALOG;
  return pool[Math.floor(Math.random() * pool.length)].id;
}

export function pickOpponentForRound(
  zone: ZoneDef,
  round: number,
  asyncMirrors: MirrorOpponent[]
): MirrorOpponent {
  // 35% 概率在非第1轮遭遇玩家历史异步镜像
  if (round >= 2 && asyncMirrors.length > 0 && Math.random() < 0.35) {
    const m = asyncMirrors[Math.floor(Math.random() * asyncMirrors.length)];
    return {
      ...m,
      name: `${m.name} [异步镜像]`,
      isAsyncMirror: true,
      aiSkillLevel: Math.min(0.95, 0.55 + round * 0.1),
    };
  }

  const baseIdx =
    zone.riskLevel === 'low' ? 0 : zone.riskLevel === 'mid' ? 1 : 2;
  const idx = Math.min(PRESET_OPPONENTS.length - 1, baseIdx + Math.min(round - 1, 2));
  return PRESET_OPPONENTS[idx];
}
