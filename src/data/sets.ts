import type { PartSetDef, PartSetId } from '../types';

export const PART_SETS: Record<PartSetId, PartSetDef> = {
  set_tempest_eagle: {
    id: 'set_tempest_eagle',
    name: '烈风天鹰套',
    icon: '🌪️',
    color: '#38bdf8',
    bgColor: 'rgba(56, 189, 248, 0.14)',
    themeDesc: '高速强攻 · 蓄力冲刺破锁爆发流',
    tiers: [
      {
        requiredCount: 2,
        title: '疾风突袭',
        description: '攻击 +12%，突袭蓄力充能速率 +20%',
        effectId: 'tempest_2pc',
      },
      {
        requiredCount: 4,
        title: '天鹰破锁',
        description: '突袭冲刺期间破锁伤害额外 +32%，重击击退 +18%',
        effectId: 'tempest_4pc',
      },
    ],
  },
  set_bastion_turtle: {
    id: 'set_bastion_turtle',
    name: '玄武重装套',
    icon: '🛡️',
    color: '#34d399',
    bgColor: 'rgba(16, 185, 129, 0.14)',
    themeDesc: '极重稳盘 · 防爆裂反震持久流',
    tiers: [
      {
        requiredCount: 2,
        title: '玄甲稳盘',
        description: '防御 +14%，锁紧上限 +18，抗击退 +12%',
        effectId: 'bastion_2pc',
      },
      {
        requiredCount: 4,
        title: '不动如山',
        description: '盘缘防出界自救 +1 次，受击反震对手 55 转速并微幅稳锁',
        effectId: 'bastion_4pc',
      },
    ],
  },
  set_shadow_owl: {
    id: 'set_shadow_owl',
    name: '暗影夜枭套',
    icon: '🦉',
    color: '#c084fc',
    bgColor: 'rgba(168, 85, 247, 0.14)',
    themeDesc: '左旋游走 · 吸转反制弹反流',
    tiers: [
      {
        requiredCount: 2,
        title: '幽影掠速',
        description: '极速 +10%，反向吸转效率 +20%',
        effectId: 'shadow_2pc',
      },
      {
        requiredCount: 4,
        title: '夜幕虹吸',
        description: '完美弹反窗口 +0.12s，每次吸转额外获得 +10 共鸣能量',
        effectId: 'shadow_4pc',
      },
    ],
  },
  set_solar_blaze: {
    id: 'set_solar_blaze',
    name: '炽阳炎龙套',
    icon: '🔥',
    color: '#fb923c',
    bgColor: 'rgba(249, 115, 22, 0.15)',
    themeDesc: '狂战破界 · 低转速残血暴走反杀流',
    tiers: [
      {
        requiredCount: 2,
        title: '灼热压制',
        description: '锋利度 +16%，重击撞击额外附带灼烧转速伤害',
        effectId: 'solar_2pc',
      },
      {
        requiredCount: 4,
        title: '燃魂狂战',
        description: '转速低于 55% 时触发狂暴：攻击 +30%、破锁 +25%！',
        effectId: 'solar_4pc',
      },
    ],
  },
  set_abyss_dragon: {
    id: 'set_abyss_dragon',
    name: '逆旋苍龙套',
    icon: '🐉',
    color: '#fbbf24',
    bgColor: 'rgba(251, 191, 36, 0.16)',
    themeDesc: '圣兽终极 · 双旋全能引力共鸣流',
    tiers: [
      {
        requiredCount: 2,
        title: '双极共鸣',
        description: '全基础属性 +10%，共鸣充能速度 +22%',
        effectId: 'abyss_2pc',
      },
      {
        requiredCount: 4,
        title: '苍龙主宰',
        description: '开局自带 30% 共鸣能量，圣兽共鸣持续时间 +1.0s，正反双旋零惩罚',
        effectId: 'abyss_4pc',
      },
    ],
  },
  set_thunder_mech: {
    id: 'set_thunder_mech',
    name: '雷霆机甲套',
    icon: '⚡',
    color: '#fde047',
    bgColor: 'rgba(250, 204, 21, 0.14)',
    themeDesc: '轻量化电磁 · 高频弹反反击流',
    tiers: [
      {
        requiredCount: 2,
        title: '电磁超载',
        description: '机动加速 +14%，负重上限提升 +6g（68g → 74g）',
        effectId: 'thunder_2pc',
      },
      {
        requiredCount: 4,
        title: '雷霆反制',
        description: '完美弹反冷却 -0.65s，弹反成功追加 14 点雷击破锁并瞬间充能 60% 突袭！',
        effectId: 'thunder_4pc',
      },
    ],
  },
};

export const PART_SET_LIST: PartSetDef[] = Object.values(PART_SETS);
