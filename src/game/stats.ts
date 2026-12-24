import { PART_BY_ID, SPIRIT_SKILLS, STARTER_PART_IDS } from '../data/parts';
import { PART_SETS } from '../data/sets';
import type {
  ActiveSetStatus,
  BeyType,
  ComputedBeyStats,
  PartDef,
  PartSetId,
  PartSlot,
  SpinDirection,
} from '../types';

const SLOTS: PartSlot[] = ['core', 'attackRing', 'weightRing', 'shaft', 'tip'];
export const RECOMMENDED_WEIGHT_CAP = 68;

/**
 * 数值平衡 + 套装共鸣核心计算器：
 * - 物理互斥：Mass 越高越抗击退，但最高移速 v_max ∝ 1 / sqrt(Mass) 下降
 * - 套装共鸣：装备同系列 2 件 / 4 件激活专属属性与实战触发特效
 */
export function computeBeyStats(
  partIds: Record<PartSlot, string>,
  spin: SpinDirection,
  partDurabilities?: Record<PartSlot, number>
): ComputedBeyStats {
  const partDefs = {} as Record<PartSlot, PartDef>;
  let atk = 0;
  let sharpness = 0;
  let def = 0;
  let mass = 0;
  let agility = 0;
  let stamina = 0;
  let lockBonus = 0;
  let stealRate = 0;
  let chargeRate = 0;

  const traits: string[] = [];
  const setCounts = new Map<PartSetId, number>();
  const archetypeVotes: Record<BeyType, number> = {
    attack: 0,
    agility: 0,
    defense: 0,
    balance: 0,
  };

  for (const slot of SLOTS) {
    const defItem = PART_BY_ID[partIds[slot]] ?? PART_BY_ID[STARTER_PART_IDS[slot]];
    partDefs[slot] = defItem;
    const s = defItem.stats;
    // 耐久性能衰减：>=70 发挥 100% 满性能；低于 70 随磨损平滑衰减（最低 72%）
    const dur = partDurabilities ? partDurabilities[slot] ?? 100 : 100;
    const durEff = dur >= 70 ? 1.0 : 0.72 + (Math.max(0, dur) / 70) * 0.28;

    atk += s.atk * durEff;
    sharpness += s.sharpness * durEff;
    def += s.def * durEff;
    mass += s.mass;
    agility += s.agility * durEff;
    stamina += s.stamina * durEff;
    lockBonus += s.lockBonus * durEff;
    stealRate += s.stealRate;
    chargeRate += s.chargeRate;

    if (defItem.traitId) traits.push(defItem.traitId);
    if (defItem.setId) {
      setCounts.set(defItem.setId, (setCounts.get(defItem.setId) ?? 0) + 1);
    }

    const voteWeight = slot === 'attackRing' || slot === 'tip' ? 2 : 1;
    archetypeVotes[defItem.archetype] += voteWeight;
  }

  // 统计已激活的 2件套 / 4件套
  const activeSets: ActiveSetStatus[] = [];
  const setEffects: string[] = [];
  for (const [setId, count] of setCounts.entries()) {
    const setDef = PART_SETS[setId];
    if (!setDef) continue;
    const activeTiers = setDef.tiers.filter((t) => count >= t.requiredCount);
    activeSets.push({ set: setDef, count, activeTiers });
    for (const tier of activeTiers) {
      setEffects.push(tier.effectId);
    }
  }
  activeSets.sort((a, b) => b.count - a.count);

  const hasSet = (id: string) => setEffects.includes(id);

  // 应用套装基础属性加成
  if (hasSet('tempest_2pc')) {
    atk *= 1.12;
  }
  if (hasSet('bastion_2pc')) {
    def *= 1.14;
    lockBonus += 18;
  }
  if (hasSet('solar_2pc')) {
    sharpness *= 1.16;
  }
  if (hasSet('abyss_2pc')) {
    atk *= 1.1;
    sharpness *= 1.1;
    def *= 1.1;
    agility *= 1.1;
    stamina *= 1.1;
    chargeRate *= 1.22;
  }

  // 自动流派判定
  let type: BeyType = 'balance';
  const sortedVotes = (['attack', 'agility', 'defense'] as const)
    .map((k) => ({ k, v: archetypeVotes[k] }))
    .sort((a, b) => b.v - a.v);
  if (sortedVotes[0].v >= 3 && sortedVotes[0].v > sortedVotes[1].v) {
    type = sortedVotes[0].k;
  }

  // 负重预算（雷霆机甲 2件套 负重上限 +6g → 74g！）
  const weightCap = RECOMMENDED_WEIGHT_CAP + (hasSet('thunder_2pc') ? 6 : 0);
  const normalizedMass = Math.max(30, mass);
  const overweight = normalizedMass > weightCap;
  const overweightPenalty = overweight ? 0.86 : 1.0;
  const massFactor = Math.sqrt(normalizedMass / 50);

  let maxSpeed = ((210 * (1 + agility * 0.0095)) / massFactor) * overweightPenalty;
  if (traits.includes('aero_glide')) maxSpeed *= 1.15;
  if (traits.includes('burst_accel')) maxSpeed *= 1.1;
  if (hasSet('shadow_2pc')) maxSpeed *= 1.1;

  let accel = ((360 * (1 + agility * 0.011)) / massFactor) * overweightPenalty;
  if (hasSet('thunder_2pc')) accel *= 1.14;

  // 陀尖摩擦与风阻
  let tipFriction = Math.max(22, 72 - stamina * 0.62 + (type === 'attack' ? 14 : 0));
  let airDrag = 0.012 + sharpness * 0.00018;
  if (traits.includes('bearing_spin')) {
    tipFriction *= 0.8;
    airDrag *= 0.85;
  }
  if (hasSet('shadow_4pc')) {
    airDrag *= 0.85;
  }

  let maxLock = Math.round(70 + lockBonus);
  if (traits.includes('anti_burst_guard')) maxLock = Math.round(maxLock * 1.18);

  const effectiveSteal = Math.min(
    0.92,
    stealRate +
      (traits.includes('spin_steal_boost') ? 0.25 : 0) +
      (hasSet('shadow_2pc') ? 0.2 : 0)
  );

  // 正反转适配（逆旋苍龙 4件套 免疫双旋惩罚）
  const atkRingSupport = partDefs.attackRing.spinSupport;
  const spinPenalty =
    !hasSet('abyss_4pc') && atkRingSupport !== 'dual' && atkRingSupport !== spin ? 0.92 : 1.0;

  const maxRpm = Math.round((2850 + stamina * 8.5) * spinPenalty);
  const setPowerBonus = setEffects.length * 18;
  const powerScore = Math.round(
    (atk * 1.5 + sharpness * 1.3 + def * 1.4 + agility * 1.35 + stamina * 1.2 + maxLock * 0.7) *
      spinPenalty +
      setPowerBonus
  );

  return {
    type,
    spin,
    powerScore,
    maxRpm,
    maxLock,
    mass: normalizedMass,
    weightCap,
    overweight,
    maxSpeed,
    accel,
    atk: atk * spinPenalty,
    sharpness: sharpness * spinPenalty,
    def,
    tipFriction,
    airDrag,
    stealRate: effectiveSteal,
    chargeRate: Math.max(0.8, chargeRate),
    skill: partDefs.core.skill ?? SPIRIT_SKILLS.spark_rush,
    traits,
    activeSets,
    setEffects,
    partDefs,
  };
}

/**
 * 流派三角克制说明：进攻 > 防御 > 敏捷 > 进攻
 */
export function getCounterRelation(a: BeyType, b: BeyType): {
  multiplier: number;
  label: string;
} {
  if (
    (a === 'attack' && b === 'defense') ||
    (a === 'defense' && b === 'agility') ||
    (a === 'agility' && b === 'attack')
  ) {
    return { multiplier: 1.12, label: '克制对手' };
  }
  if (
    (b === 'attack' && a === 'defense') ||
    (b === 'defense' && a === 'agility') ||
    (b === 'agility' && a === 'attack')
  ) {
    return { multiplier: 0.92, label: '被克制' };
  }
  return { multiplier: 1.0, label: '势均力敌' };
}
