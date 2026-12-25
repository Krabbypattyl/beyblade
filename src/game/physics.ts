import { rollLootPartId } from '../data/zones';
import { sound } from './sound';
import { getCounterRelation } from './stats';
import type {
  ComputedBeyStats,
  FinishReason,
  PartSlot,
  SpiritSkillDef,
  ZoneDef,
} from '../types';

export type BattlePhase = 'launch' | 'fighting' | 'finished';
export type StanceMode = 'aggressive' | 'defensive';

export interface TrailNode {
  x: number;
  y: number;
  alpha: number;
  width: number;
}

export const DASH_FULL_CHARGE_SEC = 3.5;
export const DASH_MIN_CHARGE = 0.22;

export interface BeyEntity {
  id: 'player' | 'enemy';
  name: string;
  stats: ComputedBeyStats;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  rpm: number;
  maxRpm: number;
  lock: number;
  maxLock: number;
  resonance: number; // 0..100
  stance: StanceMode;
  /** 突袭冲刺蓄力比例（0..1，两次冲刺间隔越久冲刺越远，3.5s 达到上限 100%） */
  dashCharge: number;
  dashBoostTimer: number;
  lastDashPower: number;
  /** 瞬防弹反窗口与冷却（Parry Shield） */
  parryWindow: number;
  parryCooldown: number;
  edgeSavesLeft: number;
  activeSkill: SpiritSkillDef | null;
  skillTimer: number;
  hitFlash: number;
  alive: boolean;
  bursted: boolean;
  trail: TrailNode[];
}

export interface LootCrate {
  id: string;
  x: number;
  y: number;
  partId: string;
  ttl: number;
  pulse: number;
}

export interface BurstDebris {
  partId: string;
  slot: PartSlot;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  angle: number;
  vAngle: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  streak?: boolean;
}

export interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
  lineWidth: number;
}

/** GYRODASH 风格高对比度白热核 + 放射星芒撞击爆炸 */
export interface ImpactBurst {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  radius: number;
  color: string;
  rotation: number;
  spikes: number;
}

export interface EnergyArc {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
  color: string;
  seed: number;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  scale: number;
}

export interface SkillCutIn {
  owner: 'player' | 'enemy';
  skill: SpiritSkillDef;
  timer: number;
  maxTimer: number;
}

export interface BattleResult {
  winner: 'player' | 'enemy';
  reason: FinishReason;
  chestLootPartIds: string[];
  duration: number;
  playerRemainingRpmRatio: number;
}

export interface BurstSlowMo {
  x: number;
  y: number;
  timer: number;
  maxTimer: number;
  winner: 'player' | 'enemy';
}

export interface SpeedlinesFX {
  timer: number;
  maxTimer: number;
  color: string;
  intensity: number;
}

export interface MangaImpactFX {
  timer: number;
  maxTimer: number;
  x: number;
  y: number;
  color: string;
  accent: string;
  seed: number;
}

export interface SmokePuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface DynamicCameraState {
  zoom: number;
  targetZoom: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  roll: number;
  targetRoll: number;
  focusTimer: number;
}

export interface BattleState {
  phase: BattlePhase;
  arenaRadius: number;
  zone: ZoneDef;
  elapsed: number;
  hitstop: number;
  shake: number;
  burstSlowMo: BurstSlowMo | null;
  speedlines: SpeedlinesFX | null;
  mangaImpact: MangaImpactFX | null;
  smokePuffs: SmokePuff[];
  camera: DynamicCameraState;
  launchCursor: number;
  launchDir: number;
  launchGrade: '' | 'PERFECT' | 'GOOD' | 'NORMAL';
  /** 盘面悬停或拖拽瞄准坐标（盘内本地坐标系） */
  aimActive: boolean;
  aimDragging: boolean;
  aimX: number;
  aimY: number;
  /** 敌方冲刺前摇红色预警箭头（供玩家预判按弹反盾！） */
  enemyTelegraph: { targetX: number; targetY: number; timer: number; maxTimer: number } | null;
  player: BeyEntity;
  enemy: BeyEntity;
  crates: LootCrate[];
  crateSpawnTimer: number;
  chestLootPartIds: string[];
  debris: BurstDebris[];
  particles: Particle[];
  shockwaves: Shockwave[];
  impactBursts: ImpactBurst[];
  energyArcs: EnergyArc[];
  floatingTexts: FloatingText[];
  cutIn: SkillCutIn | null;
  spinStealBeam: { fromX: number; fromY: number; toX: number; toY: number; timer: number; color: string } | null;
  collisionCooldown: number;
  aiDashTimer: number;
  result: BattleResult | null;
}

const ARENA_RADIUS = 205;
const SLOTS: PartSlot[] = ['tip', 'shaft', 'weightRing', 'attackRing', 'core'];

export const KO_POCKETS = [
  { center: -Math.PI * 0.75, halfArc: 0.27 },
  { center: Math.PI * 0.25, halfArc: 0.27 },
];

export function isAngleInPocket(ang: number): boolean {
  for (const p of KO_POCKETS) {
    let diff = ang - p.center;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    if (Math.abs(diff) <= p.halfArc) return true;
  }
  return false;
}

function createEntity(
  id: 'player' | 'enemy',
  name: string,
  stats: ComputedBeyStats,
  startX: number,
  startY: number,
  carryRatio: number
): BeyEntity {
  const maxRpm = stats.maxRpm;
  const maxLock = stats.maxLock;
  return {
    id,
    name,
    stats,
    x: startX,
    y: startY,
    vx: 0,
    vy: 0,
    radius: 26,
    angle: Math.random() * Math.PI * 2,
    rpm: Math.round(maxRpm * carryRatio),
    maxRpm,
    lock: Math.round(maxLock * Math.max(0.75, carryRatio)),
    maxLock,
    resonance: 24 + (stats.setEffects.includes('abyss_4pc') ? 30 : 0),
    stance: stats.type === 'defense' ? 'defensive' : 'aggressive',
    dashCharge: 0.72,
    dashBoostTimer: 0,
    lastDashPower: 0,
    parryWindow: 0,
    parryCooldown: 0,
    edgeSavesLeft:
      (stats.traits.includes('edge_bounce_save') ? 1 : 0) +
      (stats.setEffects.includes('bastion_4pc') ? 1 : 0),
    activeSkill: null,
    skillTimer: 0,
    hitFlash: 0,
    alive: true,
    bursted: false,
    trail: [],
  };
}

export function createBattleState(
  playerName: string,
  playerStats: ComputedBeyStats,
  enemyName: string,
  enemyStats: ComputedBeyStats,
  zone: ZoneDef,
  carriedHpRatio = 1.0
): BattleState {
  const player = createEntity('player', playerName, playerStats, -112, 24, carriedHpRatio);
  const enemy = createEntity('enemy', enemyName, enemyStats, 112, -24, 1.0);

  return {
    phase: 'launch',
    arenaRadius: ARENA_RADIUS,
    zone,
    elapsed: 0,
    hitstop: 0,
    shake: 0,
    burstSlowMo: null,
    speedlines: null,
    mangaImpact: null,
    smokePuffs: [],
    camera: {
      zoom: 1.07,
      targetZoom: 1.07,
      x: 0,
      y: 0,
      targetX: 0,
      targetY: 0,
      roll: 0,
      targetRoll: 0,
      focusTimer: 0,
    },
    launchCursor: 0.1,
    launchDir: 1,
    launchGrade: '',
    aimActive: false,
    aimDragging: false,
    aimX: 0,
    aimY: 0,
    enemyTelegraph: null,
    player,
    enemy,
    crates: [],
    crateSpawnTimer: 5.5,
    chestLootPartIds: [],
    debris: [],
    particles: [],
    shockwaves: [],
    impactBursts: [],
    energyArcs: [],
    floatingTexts: [],
    cutIn: null,
    spinStealBeam: null,
    collisionCooldown: 0,
    aiDashTimer: 2.2,
    result: null,
  };
}

export function setAimTarget(
  state: BattleState,
  active: boolean,
  arenaX = 0,
  arenaY = 0,
  dragging = false
): void {
  state.aimActive = active;
  state.aimDragging = dragging;
  if (active) {
    state.aimX = arenaX;
    state.aimY = arenaY;
  }
}

export function triggerPlayerLaunch(state: BattleState): void {
  if (state.phase !== 'launch') return;
  const distFromCenter = Math.abs(state.launchCursor - 0.5);

  let rpmBoost = 1.0;
  let resBoost = 0;
  if (distFromCenter <= 0.085) {
    state.launchGrade = 'PERFECT';
    rpmBoost = 1.15;
    resBoost = 28;
    addFloatingText(state, state.player.x, state.player.y - 38, '完美发射! +15%转速', '#fbbf24', 1.25);
    spawnSparks(state, state.player.x, state.player.y, '#fbbf24', 30, 230, true);
    spawnShockwave(state, state.player.x, state.player.y, 120, '#fbbf24', 5);
    spawnSmokePuffs(state, state.player.x, state.player.y, 7, '#fef9c3');
    triggerSpeedlines(state, '#38bdf8', 0.58, 0.92);
    focusCamera(state, 1.16, state.player.x * 0.22, state.player.y * 0.22, -0.022, 0.42);
    state.shake = 8;
    sound.playLaunch('PERFECT');
  } else if (distFromCenter <= 0.2) {
    state.launchGrade = 'GOOD';
    rpmBoost = 1.06;
    resBoost = 14;
    addFloatingText(state, state.player.x, state.player.y - 34, '精准发射 +6%', '#38bdf8', 1.05);
    spawnSparks(state, state.player.x, state.player.y, '#38bdf8', 14, 150, true);
    spawnSmokePuffs(state, state.player.x, state.player.y, 5, '#e0f2fe');
    triggerSpeedlines(state, '#38bdf8', 0.36, 0.6);
    focusCamera(state, 1.1, 0, 0, 0.014, 0.32);
    sound.playLaunch('GOOD');
  } else {
    state.launchGrade = 'NORMAL';
    addFloatingText(state, state.player.x, state.player.y - 30, '发射入盘!', '#cbd5e1', 0.95);
    spawnSmokePuffs(state, state.player.x, state.player.y, 4, '#e2e8f0');
    focusCamera(state, 1.0, 0, 0, 0, 0.2);
    sound.playLaunch('NORMAL');
  }

  state.player.rpm = Math.min(Math.round(state.player.maxRpm * 1.18), Math.round(state.player.rpm * rpmBoost));
  state.player.resonance = Math.min(100, state.player.resonance + resBoost);

  const pSign = state.player.stats.spin === 'right' ? 1 : -1;
  state.player.vx = 140;
  state.player.vy = -125 * pSign;

  const eSign = state.enemy.stats.spin === 'right' ? 1 : -1;
  state.enemy.vx = -135;
  state.enemy.vy = 120 * eSign;

  state.phase = 'fighting';
}

/**
 * 玩家蓄力突袭冲刺：
 * - 间隔越久 dashCharge 越高（0.22 -> 1.0 上限），冲刺初速度、滑行距离与撞击威力同步成长！
 * - 传入 (targetX, targetY) 时（拖拽松手/点击盘面）：精准朝瞄准方向冲刺
 * - 未传坐标时（按 Q 或底部按钮）：智能索敌/抢箱
 */
export function triggerPlayerDash(
  state: BattleState,
  targetX?: number,
  targetY?: number
): boolean {
  if (state.phase !== 'fighting') return false;
  const p = state.player;
  if (!p.alive || p.dashCharge < DASH_MIN_CHARGE) return false;
  const usedCharge = p.dashCharge;
  executeDash(state, p, state.enemy, usedCharge, targetX, targetY);
  sound.playDash(usedCharge);
  return true;
}

/**
 * 瞬防弹反盾（Tap to Parry）：开启 0.42s 完美弹反窗口，挡下敌方撞击可反伤+偷转速+涨共鸣！
 */
export function triggerPlayerParry(state: BattleState): boolean {
  if (state.phase !== 'fighting') return false;
  const p = state.player;
  if (!p.alive || p.parryCooldown > 0 || p.parryWindow > 0) return false;
  p.parryWindow = 0.44 + (p.stats.setEffects.includes('shadow_4pc') ? 0.12 : 0);
  p.parryCooldown = Math.max(1.2, 2.3 - (p.stats.setEffects.includes('thunder_4pc') ? 0.65 : 0));
  // 瞬防瞬间略微稳住身位
  p.vx *= 0.55;
  p.vy *= 0.55;
  sound.playParryGuard();
  spawnShockwave(state, p.x, p.y, 54, '#38bdf8', 3);
  return true;
}

export function togglePlayerStance(state: BattleState): StanceMode {
  state.player.stance = state.player.stance === 'aggressive' ? 'defensive' : 'aggressive';
  sound.playUiClick();
  addFloatingText(
    state,
    state.player.x,
    state.player.y - 30,
    state.player.stance === 'aggressive' ? '暴走强攻!' : '稳盘守心!',
    state.player.stance === 'aggressive' ? '#f97316' : '#34d399',
    0.95
  );
  return state.player.stance;
}

export function triggerPlayerSkill(state: BattleState): boolean {
  if (state.phase !== 'fighting') return false;
  return activateSpiritSkill(state, state.player, state.enemy);
}

function executeDash(
  state: BattleState,
  actor: BeyEntity,
  target: BeyEntity,
  chargeRatio: number,
  manualX?: number,
  manualY?: number
): void {
  let tx = target.x;
  let ty = target.y;

  if (manualX !== undefined && manualY !== undefined) {
    tx = manualX;
    ty = manualY;
    if (Math.hypot(target.x - tx, target.y - ty) < 36) {
      tx = target.x;
      ty = target.y;
    } else {
      for (const c of state.crates) {
        if (Math.hypot(c.x - tx, c.y - ty) < 34) {
          tx = c.x;
          ty = c.y;
          break;
        }
      }
    }
  } else if (actor.id === 'player' && state.crates.length > 0) {
    const c = state.crates[0];
    const dCrate = Math.hypot(c.x - actor.x, c.y - actor.y);
    const dEnemy = Math.hypot(target.x - actor.x, target.y - actor.y);
    if (dCrate < dEnemy * 0.85) {
      tx = c.x;
      ty = c.y;
    }
  }

  const clampedCharge = Math.max(DASH_MIN_CHARGE, Math.min(1, chargeRatio));
  const powerScale = 0.48 + Math.pow(clampedCharge, 0.9) * 1.12; // 0.72x (短距轻冲) -> 1.60x (满蓄超远重冲)
  const dx = tx - actor.x;
  const dy = ty - actor.y;
  const dist = Math.hypot(dx, dy) || 1;
  const impulse = (165 + actor.stats.maxSpeed * 0.48) * powerScale;

  actor.vx = actor.vx * 0.35 + (dx / dist) * impulse;
  actor.vy = actor.vy * 0.35 + (dy / dist) * impulse;
  actor.rpm = Math.max(80, actor.rpm - Math.round(24 + clampedCharge * 48));
  actor.resonance = Math.min(100, actor.resonance + Math.round(6 + clampedCharge * 9));
  actor.dashCharge = 0;
  actor.dashBoostTimer = 0.28 + clampedCharge * 0.46;
  actor.lastDashPower = clampedCharge;

  const isMax = clampedCharge >= 0.92;
  const col = isMax ? '#fbbf24' : actor.id === 'player' ? '#22d3ee' : '#fb7185';
  spawnSparks(state, actor.x, actor.y, col, isMax ? 24 : 13, isMax ? 235 : 170, true);
  spawnShockwave(state, actor.x, actor.y, isMax ? 96 : 62, col, isMax ? 4.2 : 2.8);
  if (clampedCharge >= 0.72) {
    spawnSmokePuffs(state, actor.x, actor.y, isMax ? 6 : 4, isMax ? '#fef3c7' : '#e0f2fe');
    if (actor.id === 'player') {
      triggerSpeedlines(state, col, isMax ? 0.44 : 0.28, isMax ? 0.85 : 0.55);
      focusCamera(state, isMax ? 1.11 : 1.06, actor.x * 0.16, actor.y * 0.16, (dx >= 0 ? 1 : -1) * 0.014, 0.3);
    }
  }
  if (isMax && actor.id === 'player') {
    addFloatingText(state, actor.x, actor.y - 34, '满蓄超距突袭!', '#fbbf24', 1.12);
  }
}

function activateSpiritSkill(state: BattleState, actor: BeyEntity, target: BeyEntity): boolean {
  if (!actor.alive || actor.resonance < 100 || actor.activeSkill) return false;
  const skill = actor.stats.skill;
  actor.resonance = 0;
  actor.activeSkill = skill;
  actor.skillTimer = skill.duration + (actor.stats.setEffects.includes('abyss_4pc') ? 1.0 : 0);
  actor.dashBoostTimer = 0.7;
  actor.rpm = Math.min(actor.maxRpm * 1.14, actor.rpm + 240);

  state.hitstop = 0.42;
  state.shake = 12;
  state.cutIn = {
    owner: actor.id,
    skill,
    timer: 1.75,
    maxTimer: 1.75,
  };
  sound.playSpiritSummon();

  addFloatingText(state, actor.x, actor.y - 46, `${skill.spiritName} · ${skill.name}!`, skill.color, 1.35);
  spawnSparks(state, actor.x, actor.y, skill.color, 46, 300, true);
  spawnSparks(state, actor.x, actor.y, skill.accentColor, 26, 220, true);
  spawnSmokePuffs(state, actor.x, actor.y, 8, skill.accentColor);
  triggerSpeedlines(state, skill.color, 1.15, 1.0);
  triggerMangaImpact(state, actor.x, actor.y, skill.color, skill.accentColor, 0.11);
  focusCamera(state, 1.17, actor.x * 0.26, actor.y * 0.26, actor.id === 'player' ? -0.022 : 0.022, 0.68);
  spawnShockwave(state, actor.x, actor.y, 185, skill.color, 6);
  spawnShockwave(state, actor.x, actor.y, 120, skill.accentColor, 4);
  spawnImpactBurst(state, actor.x, actor.y, 76, skill.color, 12);
  state.energyArcs.push({
    x1: actor.x,
    y1: actor.y,
    x2: target.x,
    y2: target.y,
    life: 0.48,
    maxLife: 0.48,
    color: skill.color,
    seed: Math.random() * 100,
  });

  if (skill.kind === 'dash_burst') {
    const dx = target.x - actor.x;
    const dy = target.y - actor.y;
    const dist = Math.hypot(dx, dy) || 1;
    actor.vx = (dx / dist) * 400;
    actor.vy = (dy / dist) * 400;
  } else if (skill.kind === 'aegis_reflect') {
    actor.vx *= 0.25;
    actor.vy *= 0.25;
  } else if (skill.kind === 'phantom_steal') {
    actor.vx *= 1.5;
    actor.vy *= 1.5;
  }

  return true;
}

export function stepBattle(state: BattleState, dtRaw: number, aiSkillLevel = 0.7): void {
  const realDt = Math.min(0.033, dtRaw);

  // 爆裂解体电影级慢镜头（Burst Slow-Mo）：冻帧结束后以 0.22x -> 0.58x 慢速播放解体飞散全过程
  let timeScale = 1.0;
  if (state.burstSlowMo && state.hitstop <= 0) {
    state.burstSlowMo.timer = Math.max(0, state.burstSlowMo.timer - realDt);
    const progress = 1 - state.burstSlowMo.timer / state.burstSlowMo.maxTimer;
    timeScale = progress < 0.55 ? 0.22 : 0.22 + ((progress - 0.55) / 0.45) * 0.48;
  }
  const dt = realDt * timeScale;

  if (state.cutIn) {
    state.cutIn.timer -= realDt;
    if (state.cutIn.timer <= 0) state.cutIn = null;
  }
  if (state.speedlines) {
    state.speedlines.timer -= realDt;
    if (state.speedlines.timer <= 0) state.speedlines = null;
  }
  if (state.mangaImpact) {
    state.mangaImpact.timer -= realDt;
    if (state.mangaImpact.timer <= 0) state.mangaImpact = null;
  }
  if (state.shake > 0) state.shake = Math.max(0, state.shake - realDt * 28);
  if (state.spinStealBeam) {
    state.spinStealBeam.timer -= realDt;
    if (state.spinStealBeam.timer <= 0) state.spinStealBeam = null;
  }
  updateCamera(state, realDt);

  if (state.phase === 'launch') {
    state.launchCursor += state.launchDir * realDt * 1.35;
    if (state.launchCursor >= 1) {
      state.launchCursor = 1;
      state.launchDir = -1;
    } else if (state.launchCursor <= 0) {
      state.launchCursor = 0;
      state.launchDir = 1;
    }
    state.player.angle += realDt * 4.5 * (state.player.stats.spin === 'right' ? 1 : -1);
    state.enemy.angle += realDt * 4.5 * (state.enemy.stats.spin === 'right' ? 1 : -1);
    updateParticles(state, realDt);
    updateSmokePuffs(state, realDt);
    updateShockwaves(state, realDt);
    updateImpactBursts(state, realDt);
    updateEnergyArcs(state, realDt);
    updateFloatingTexts(state, realDt);
    return;
  }

  if (state.hitstop > 0) {
    state.hitstop -= realDt;
    // 冻帧瞬间让冲击星芒和火花保持戏剧张力，仅微幅衰减
    updateImpactBursts(state, realDt * 0.25);
    return;
  }

  updateParticles(state, dt);
  updateSmokePuffs(state, dt);
  updateShockwaves(state, dt);
  updateImpactBursts(state, dt);
  updateEnergyArcs(state, dt);
  updateFloatingTexts(state, realDt * (state.burstSlowMo ? 0.55 : 1.0));
  updateDebris(state, dt);

  if (state.phase === 'finished') {
    const winner = state.result?.winner === 'player' ? state.player : state.enemy;
    if (winner.alive) {
      winner.angle += dt * 7 * (winner.stats.spin === 'right' ? 1 : -1);
      winner.vx *= Math.pow(0.95, dt * 60);
      winner.vy *= Math.pow(0.95, dt * 60);
      winner.x += winner.vx * dt;
      winner.y += winner.vy * dt;
    }
    // 慢镜头期间持续从解体碎片上飘落细碎余烬火星
    if (state.burstSlowMo && state.burstSlowMo.timer > 0.3 && Math.random() < 0.45 && state.debris.length > 0) {
      const d = state.debris[Math.floor(Math.random() * state.debris.length)];
      state.particles.push({
        x: d.x,
        y: d.y - d.z * 0.7,
        vx: (Math.random() - 0.5) * 60,
        vy: (Math.random() - 0.5) * 60 - 20,
        life: 0.4,
        maxLife: 0.4,
        size: 2.2,
        color: Math.random() < 0.5 ? '#fbbf24' : '#f43f5e',
        streak: true,
      });
    }
    decayTrail(state.player, dt);
    decayTrail(state.enemy, dt);
    return;
  }

  state.elapsed += dt;
  state.collisionCooldown = Math.max(0, state.collisionCooldown - dt);

  state.crateSpawnTimer -= dt;
  if (state.crateSpawnTimer <= 0 && state.crates.length < 2) {
    state.crateSpawnTimer = 7.2;
    const ang = Math.random() * Math.PI * 2;
    const dist = 48 + Math.random() * 95;
    state.crates.push({
      id: `crate_${Math.random().toString(36).slice(2, 7)}`,
      x: Math.cos(ang) * dist,
      y: Math.sin(ang) * dist,
      partId: rollLootPartId(state.zone.rarityWeights),
      ttl: 11,
      pulse: 0,
    });
  }

  // AI 决策：冲刺前先给出 0.52s 红色预警箭头，给玩家按「瞬防弹反」的博弈窗口！
  if (state.enemyTelegraph) {
    state.enemyTelegraph.timer -= dt;
    // 预警期间略微跟踪玩家轨迹，但最后 0.18s 锁定方向以便躲避或弹反
    if (state.enemyTelegraph.timer > 0.18) {
      state.enemyTelegraph.targetX = state.player.x;
      state.enemyTelegraph.targetY = state.player.y;
    }
    if (state.enemyTelegraph.timer <= 0) {
      const tg = state.enemyTelegraph;
      state.enemyTelegraph = null;
      if (state.enemy.alive) {
        executeDash(state, state.enemy, state.player, Math.max(0.65, state.enemy.dashCharge), tg.targetX, tg.targetY);
        sound.playDash(0.75);
      }
    }
  } else {
    state.aiDashTimer -= dt;
    if (state.enemy.resonance >= 100 && Math.random() < aiSkillLevel * dt * 2.5) {
      activateSpiritSkill(state, state.enemy, state.player);
    } else if (state.aiDashTimer <= 0 && state.enemy.dashCharge >= 0.55) {
      state.aiDashTimer = 3.0 - aiSkillLevel * 0.9 + Math.random() * 1.4;
      if (Math.random() < 0.42 + aiSkillLevel * 0.45) {
        state.enemyTelegraph = {
          targetX: state.player.x,
          targetY: state.player.y,
          timer: 0.52,
          maxTimer: 0.52,
        };
      }
    }
  }

  updateBeyPhysics(state, state.player, state.enemy, dt);
  updateBeyPhysics(state, state.enemy, state.player, dt);

  handleBeyCollision(state);
  updateCrates(state, dt);
  checkBattleFinish(state);
}

function decayTrail(b: BeyEntity, dt: number): void {
  for (let i = b.trail.length - 1; i >= 0; i--) {
    b.trail[i].alpha -= dt * 3.2;
    if (b.trail[i].alpha <= 0) b.trail.splice(i, 1);
  }
}

function updateBeyPhysics(state: BattleState, b: BeyEntity, other: BeyEntity, dt: number): void {
  if (!b.alive) {
    decayTrail(b, dt);
    return;
  }

  // 冲刺距离蓄能：两次冲刺间隔越久蓄能越高，3.5 秒达到上限 1.0（烈风2件套充能 +20%）
  const dashRegenMul = b.stats.setEffects.includes('tempest_2pc') ? 1.2 : 1.0;
  b.dashCharge = Math.min(1, b.dashCharge + (dt * dashRegenMul) / DASH_FULL_CHARGE_SEC);
  b.dashBoostTimer = Math.max(0, b.dashBoostTimer - dt);
  b.parryWindow = Math.max(0, b.parryWindow - dt);
  b.parryCooldown = Math.max(0, b.parryCooldown - dt);
  b.hitFlash = Math.max(0, b.hitFlash - dt * 4);
  if (!b.activeSkill) {
    b.resonance = Math.min(100, b.resonance + 6.5 * b.stats.chargeRate * dt);
  }

  if (b.activeSkill) {
    b.skillTimer -= dt;
    if (Math.random() < 0.65) {
      const a = Math.random() * Math.PI * 2;
      const rr = 14 + Math.random() * 24;
      state.particles.push({
        x: b.x + Math.cos(a) * rr,
        y: b.y + Math.sin(a) * rr - 10,
        vx: -Math.sin(a) * 95 + (Math.random() - 0.5) * 40,
        vy: Math.cos(a) * 55 - 50,
        life: 0.32 + Math.random() * 0.24,
        maxLife: 0.56,
        size: 2.5 + Math.random() * 3.2,
        color: Math.random() < 0.5 ? b.activeSkill.color : b.activeSkill.accentColor,
        streak: true,
      });
    }
    if (Math.random() < 0.12) {
      spawnShockwave(state, b.x, b.y, 75, b.activeSkill.color, 2.5);
    }
    if (b.activeSkill.kind === 'gravity_domain') {
      const dx = b.x - other.x;
      const dy = b.y - other.y;
      const dist = Math.hypot(dx, dy) || 1;
      if (dist < 210) {
        other.vx += (dx / dist) * 255 * dt;
        other.vy += (dy / dist) * 255 * dt;
        if (other.rpm > 120) {
          const drain = 110 * dt;
          other.rpm -= drain;
          b.rpm = Math.min(b.maxRpm * 1.12, b.rpm + drain * 0.7);
        }
        if (Math.random() < 0.22) {
          state.energyArcs.push({
            x1: other.x,
            y1: other.y,
            x2: b.x,
            y2: b.y,
            life: 0.22,
            maxLife: 0.22,
            color: b.activeSkill.color,
            seed: Math.random() * 100,
          });
        }
      }
    } else if (b.activeSkill.kind === 'phantom_steal') {
      const dx = other.x - b.x;
      const dy = other.y - b.y;
      const dist = Math.hypot(dx, dy) || 1;
      b.vx += (dx / dist) * 310 * dt;
      b.vy += (dy / dist) * 310 * dt;
      if (dist < 160 && Math.random() < 0.2) {
        state.energyArcs.push({
          x1: other.x,
          y1: other.y,
          x2: b.x,
          y2: b.y,
          life: 0.2,
          maxLife: 0.2,
          color: '#e879f9',
          seed: Math.random() * 100,
        });
      }
    }
    if (b.skillTimer <= 0) {
      b.activeSkill = null;
    }
  }

  const distFromCenter = Math.hypot(b.x, b.y);
  const nx = distFromCenter > 0.01 ? b.x / distFromCenter : 0;
  const ny = distFromCenter > 0.01 ? b.y / distFromCenter : 0;
  const bowlSlope = 215 * (distFromCenter / state.arenaRadius);
  let fx = -nx * bowlSlope;
  let fy = -ny * bowlSlope;

  const spinSign = b.stats.spin === 'right' ? 1 : -1;
  const tx = -ny * spinSign;
  const ty = nx * spinSign;

  const toEnemyX = other.x - b.x;
  const toEnemyY = other.y - b.y;
  const enemyDist = Math.hypot(toEnemyX, toEnemyY) || 1;

  if (b.stance === 'defensive' || b.activeSkill?.kind === 'aegis_reflect') {
    fx += -nx * 145 + tx * 35;
    fy += -ny * 145 + ty * 35;
  } else if (b.stats.type === 'attack') {
    const orbitErr = 92 - distFromCenter;
    fx += nx * orbitErr * 1.3 + tx * b.stats.accel * 0.45 + (toEnemyX / enemyDist) * 140;
    fy += ny * orbitErr * 1.3 + ty * b.stats.accel * 0.45 + (toEnemyY / enemyDist) * 140;
  } else if (b.stats.type === 'agility') {
    const orbitErr = 118 - distFromCenter;
    fx += nx * orbitErr * 1.15 + tx * b.stats.accel * 0.62 + (toEnemyX / enemyDist) * 70;
    fy += ny * orbitErr * 1.15 + ty * b.stats.accel * 0.62 + (toEnemyY / enemyDist) * 70;
  } else {
    const orbitErr = 70 - distFromCenter;
    fx += nx * orbitErr * 1.1 + tx * b.stats.accel * 0.42 + (toEnemyX / enemyDist) * 105;
    fy += ny * orbitErr * 1.1 + ty * b.stats.accel * 0.42 + (toEnemyY / enemyDist) * 105;
  }

  const rpmRatio = Math.max(0.1, b.rpm / b.maxRpm);
  b.vx += fx * dt * (0.45 + rpmRatio * 0.55);
  b.vy += fy * dt * (0.45 + rpmRatio * 0.55);

  const damp = b.stance === 'defensive' ? 0.965 : 0.988;
  b.vx *= Math.pow(damp, dt * 60);
  b.vy *= Math.pow(damp, dt * 60);

  const speed = Math.hypot(b.vx, b.vy);
  const dashCapMul =
    b.dashBoostTimer > 0 ? 1.12 + b.lastDashPower * 0.62 : 1.0;
  const maxSpd =
    b.stats.maxSpeed *
    (b.activeSkill?.kind === 'dash_burst' || b.activeSkill?.kind === 'phantom_steal'
      ? 1.48
      : dashCapMul);
  if (speed > maxSpd) {
    b.vx = (b.vx / speed) * maxSpd;
    b.vy = (b.vy / speed) * maxSpd;
  }

  b.x += b.vx * dt;
  b.y += b.vy * dt;

  // 记录丝带拖尾节点（高速移动或冲刺期间丝带更宽更亮）
  decayTrail(b, dt);
  if (speed > 75 || b.dashBoostTimer > 0) {
    b.trail.push({
      x: b.x,
      y: b.y + 4,
      alpha: b.dashBoostTimer > 0 ? 0.92 : Math.min(0.68, speed / 340),
      width: b.dashBoostTimer > 0 ? 18 : 11,
    });
    if (b.trail.length > 18) b.trail.shift();
  }

  const stanceFrictionMul = b.stance === 'aggressive' ? 1.14 : 0.84;
  const decay =
    (b.stats.tipFriction * stanceFrictionMul + speed * 0.14 + b.rpm * b.stats.airDrag) * dt;
  b.rpm = Math.max(0, b.rpm - decay);

  const visualOmega = 1.6 + Math.pow(rpmRatio, 0.72) * 11.8;
  b.angle += visualOmega * dt * spinSign;

  const newDist = Math.hypot(b.x, b.y);
  const limit = state.arenaRadius - b.radius * 0.72;
  if (newDist > limit) {
    const wallAng = Math.atan2(b.y, b.x);
    const outSpeed = (b.vx * b.x + b.vy * b.y) / (newDist || 1);

    if (isAngleInPocket(wallAng) && (outSpeed > 150 || newDist > state.arenaRadius + 14)) {
      if (b.edgeSavesLeft > 0) {
        b.edgeSavesLeft -= 1;
        b.vx = -Math.cos(wallAng) * 185;
        b.vy = -Math.sin(wallAng) * 185;
        b.x = Math.cos(wallAng) * (limit - 4);
        b.y = Math.sin(wallAng) * (limit - 4);
        addFloatingText(state, b.x, b.y - 26, '稳盘自救!', '#34d399', 1.05);
        spawnSparks(state, b.x, b.y, '#34d399', 14, 150, true);
        sound.playClash(80, true);
      } else {
        b.alive = false;
        addFloatingText(state, b.x, b.y - 24, '轰飞出盘!', '#f43f5e', 1.35);
        spawnSparks(state, b.x, b.y, '#f43f5e', 28, 230, true);
        spawnSmokePuffs(state, b.x, b.y, 9, '#ffe4e6');
        spawnImpactBurst(state, b.x, b.y, 68, '#f43f5e', 10);
        triggerMangaImpact(state, b.x, b.y, '#f43f5e', '#ffffff', 0.12);
        triggerSpeedlines(state, '#f43f5e', 0.72, 0.95);
        focusCamera(state, 1.28, b.x * 0.36, b.y * 0.36, (b.x >= 0 ? 1 : -1) * 0.032, 0.95);
        sound.playBurstKO();
        state.shake = 13;
        finishBattle(state, b.id === 'player' ? 'enemy' : 'player', 'over');
      }
      return;
    }

    const rnx = b.x / newDist;
    const rny = b.y / newDist;
    b.x = rnx * limit;
    b.y = rny * limit;
    const dot = b.vx * rnx + b.vy * rny;
    if (dot > 0) {
      b.vx -= 1.65 * dot * rnx;
      b.vy -= 1.65 * dot * rny;
      b.rpm = Math.max(0, b.rpm - 20);
      spawnSparks(state, b.x + rnx * 14, b.y + rny * 14, '#cbd5e1', 6, 110, true);
      if (dot > 70) sound.playClash(dot, true);
    }
  }
}

function handleBeyCollision(state: BattleState): void {
  const a = state.player;
  const b = state.enemy;
  if (!a.alive || !b.alive) return;

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const minDist = a.radius + b.radius;
  if (dist >= minDist || dist === 0) return;

  const nx = dx / dist;
  const ny = dy / dist;

  const overlap = minDist - dist;
  const totalMass = a.stats.mass + b.stats.mass;
  a.x -= nx * overlap * (b.stats.mass / totalMass);
  a.y -= ny * overlap * (b.stats.mass / totalMass);
  b.x += nx * overlap * (a.stats.mass / totalMass);
  b.y += ny * overlap * (a.stats.mass / totalMass);

  if (state.collisionCooldown > 0) return;
  state.collisionCooldown = 0.24;

  const rvx = a.vx - b.vx;
  const rvy = a.vy - b.vy;
  const relNormalSpeed = Math.max(60, Math.abs(rvx * nx + rvy * ny) + 45);
  const reducedMass = (a.stats.mass * b.stats.mass) / totalMass;
  const impact = relNormalSpeed * (reducedMass / 26);

  const sameSpin = a.stats.spin === b.stats.spin;
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;

  // 完美弹反（Perfect Parry）判定：玩家开启弹反盾窗口瞬间接下敌方冲撞！
  if (a.parryWindow > 0) {
    a.parryWindow = 0;
    state.hitstop = 0.11;
    state.shake = 12;
    sound.playParrySuccess();

    const hasThunder4 = a.stats.setEffects.includes('thunder_4pc');
    b.vx = nx * (260 + impact * 1.45);
    b.vy = ny * (260 + impact * 1.45);
    b.lock = Math.max(0, b.lock - (18 + impact * 0.06 + (hasThunder4 ? 14 : 0)));
    b.rpm = Math.max(0, b.rpm - (170 + (hasThunder4 ? 65 : 0)));
    b.hitFlash = 1.0;

    a.vx *= 0.25;
    a.vy *= 0.25;
    a.rpm = Math.min(a.maxRpm * 1.12, a.rpm + 150);
    a.resonance = Math.min(100, a.resonance + 26);
    a.dashCharge = Math.min(1, a.dashCharge + (hasThunder4 ? 0.6 : 0.35));

    addFloatingText(
      state,
      midX,
      midY - 34,
      hasThunder4 ? '⚡ 雷霆反制! -14破锁' : '完美弹反 PERFECT PARRY!',
      hasThunder4 ? '#fde047' : '#22d3ee',
      1.32
    );
    if (hasThunder4) {
      state.energyArcs.push({
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        life: 0.38,
        maxLife: 0.38,
        color: '#fde047',
        seed: Math.random() * 100,
      });
    }
    spawnImpactBurst(state, midX, midY, 72, '#22d3ee', 12);
    spawnShockwave(state, a.x, a.y, 125, '#38bdf8', 5);
    spawnSparks(state, midX, midY, '#22d3ee', 28, 280, true);
    spawnSparks(state, midX, midY, '#fbbf24', 18, 220, true);
    spawnSmokePuffs(state, midX, midY, 7, '#e0f2fe');
    triggerMangaImpact(state, midX, midY, '#22d3ee', '#ffffff', 0.095);
    triggerSpeedlines(state, '#22d3ee', 0.44, 0.95);
    focusCamera(state, 1.18, midX * 0.25, midY * 0.25, -0.02, 0.36);

    if (b.lock <= 0 && b.alive) {
      triggerBurstKO(state, b, a);
    }
    return;
  }

  const relAB = getCounterRelation(a.stats.type, b.stats.type).multiplier;
  const relBA = getCounterRelation(b.stats.type, a.stats.type).multiplier;

  const applyHit = (
    attacker: BeyEntity,
    defender: BeyEntity,
    counterMul: number,
    dirX: number,
    dirY: number
  ) => {
    let atkPower = 1 + attacker.stats.atk * 0.014;
    let sharpPower = attacker.stats.sharpness * 0.24;

    if (attacker.dashBoostTimer > 0) {
      const bonus = 1 + attacker.lastDashPower * 0.35;
      atkPower *= bonus;
      sharpPower *= 1 + attacker.lastDashPower * 0.3;
      if (attacker.stats.setEffects.includes('tempest_4pc')) {
        atkPower *= 1.18;
        sharpPower *= 1.32;
        addFloatingText(state, midX, midY - 40, '🌪️ 天鹰破锁!', '#38bdf8', 1.1);
      }
    }
    if (attacker.stats.setEffects.includes('solar_4pc') && attacker.rpm < attacker.maxRpm * 0.55) {
      atkPower *= 1.3;
      sharpPower *= 1.25;
      spawnSparks(state, attacker.x, attacker.y, '#fb923c', 12, 180, true);
      addFloatingText(state, attacker.x, attacker.y - 36, '🔥 燃魂狂战!', '#fb923c', 1.08);
    }
    if (attacker.stats.traits.includes('low_rpm_frenzy') && attacker.rpm < attacker.maxRpm * 0.45) {
      atkPower *= 1.25;
    }
    if (attacker.stats.traits.includes('heavy_knockback') && attacker.stats.spin === 'right') {
      atkPower *= 1.18;
    }
    if (attacker.stats.traits.includes('uppercut_burst')) {
      sharpPower *= 1.15;
    }
    if (attacker.activeSkill?.kind === 'dash_burst') {
      atkPower *= 1.55;
      sharpPower *= 1.95;
    }

    const defMitigation = Math.min(0.55, defender.stats.def * 0.0085);
    const stanceDef = defender.stance === 'defensive' ? 0.78 : 1.0;
    const anchorMul =
      (defender.stats.traits.includes('iron_anchor') ? 0.78 : 1.0) *
      (defender.stats.setEffects.includes('bastion_2pc') ? 0.88 : 1.0);
    const spinKnockbackMul = sameSpin ? 1.0 : 0.58;

    let knockback =
      ((impact * atkPower * counterMul) / (defender.stats.mass * 0.032)) *
      (1 - defMitigation * 0.75) *
      stanceDef *
      anchorMul *
      spinKnockbackMul;

    let lockDmg =
      impact * 0.036 * (1 + sharpPower * 0.12) * counterMul * (1 - defMitigation) * (sameSpin ? 1.08 : 0.72);

    if (defender.activeSkill?.kind === 'aegis_reflect') {
      knockback *= 0.12;
      lockDmg *= 0.25;
      attacker.vx -= dirX * impact * 1.4;
      attacker.vy -= dirY * impact * 1.4;
      attacker.rpm = Math.max(0, attacker.rpm - 125);
      addFloatingText(state, midX, midY - 24, '气流壁反震!', '#10b981', 1.05);
    } else {
      defender.vx += dirX * knockback;
      defender.vy += dirY * knockback;
    }

    if (defender.stats.traits.includes('recoil_shield')) {
      attacker.rpm = Math.max(0, attacker.rpm - 36);
    }
    if (defender.stats.setEffects.includes('bastion_4pc')) {
      attacker.rpm = Math.max(0, attacker.rpm - 55);
      defender.lock = Math.min(defender.maxLock, defender.lock + 4);
      addFloatingText(state, defender.x, defender.y - 34, '🛡️ 不动如山!', '#34d399', 1.02);
    }
    if (attacker.stats.setEffects.includes('solar_2pc') && impact > 95) {
      defender.rpm = Math.max(0, defender.rpm - 45);
    }

    defender.lock = Math.max(0, defender.lock - lockDmg);
    defender.rpm = Math.max(0, defender.rpm - (35 + impact * 0.28) * (1 - defMitigation * 0.5));
    defender.hitFlash = 1.0;

    const chargeBonus = attacker.stats.traits.includes('double_charge') ? 1.3 : 1.0;
    attacker.resonance = Math.min(100, attacker.resonance + (16 + impact * 0.07) * attacker.stats.chargeRate * chargeBonus);
    defender.resonance = Math.min(100, defender.resonance + (11 + impact * 0.05) * defender.stats.chargeRate);
  };

  applyHit(a, b, relAB, nx, ny);
  applyHit(b, a, relBA, -nx, -ny);
  sound.playClash(impact, false);

  if (!sameSpin) {
    const high = a.rpm >= b.rpm ? a : b;
    const low = high === a ? b : a;
    const rpmDiff = high.rpm - low.rpm;
    if (rpmDiff > 40 && low.stats.stealRate > 0.04) {
      const skillBonus = low.activeSkill?.kind === 'phantom_steal' ? 1.85 : 1.0;
      const transfer = Math.min(240, rpmDiff * 0.18 * (0.6 + low.stats.stealRate) * skillBonus);
      high.rpm = Math.max(0, high.rpm - transfer);
      low.rpm = Math.min(low.maxRpm * 1.1, low.rpm + transfer * Math.min(0.9, 0.45 + low.stats.stealRate));
      const hasShadow4 = low.stats.setEffects.includes('shadow_4pc');
      if (hasShadow4) {
        low.resonance = Math.min(100, low.resonance + 10);
      }
      state.spinStealBeam = {
        fromX: high.x,
        fromY: high.y,
        toX: low.x,
        toY: low.y,
        timer: 0.3,
        color: low.id === 'player' ? '#22d3ee' : '#c084fc',
      };
      sound.playSpinSteal();
      addFloatingText(
        state,
        low.x,
        low.y - 30,
        hasShadow4 ? `🦉 夜幕虹吸 +${Math.round(transfer)}` : `吸转 +${Math.round(transfer)}`,
        '#22d3ee',
        0.98
      );
    }
    spawnImpactBurst(state, midX, midY, 36, '#22d3ee', 8);
    spawnSparks(state, midX, midY, '#22d3ee', 12, 180, true);
  } else {
    // 同向重撞：GYRODASH 风格白热核 + 放射星芒爆发 + 轻度顿帧！
    const heavy = impact > 110;
    spawnSparks(state, midX, midY, '#fbbf24', heavy ? 28 : 14, heavy ? 270 : 190, true);
    spawnSparks(state, midX, midY, '#fb7185', heavy ? 14 : 6, heavy ? 220 : 140, true);
    spawnImpactBurst(state, midX, midY, heavy ? 62 : 38, heavy ? '#f43f5e' : '#f97316', heavy ? 12 : 8);
    if (impact > 92) {
      spawnShockwave(state, midX, midY, heavy ? 105 : 75, '#fbbf24', heavy ? 4.5 : 3);
    }
    if (heavy) {
      state.hitstop = Math.max(state.hitstop, 0.055);
      state.shake = Math.max(state.shake, 9);
      spawnSmokePuffs(state, midX, midY, 6, '#fef3c7');
      triggerMangaImpact(state, midX, midY, '#f97316', '#ffffff', 0.085);
      focusCamera(state, 1.14, midX * 0.22, midY * 0.22, (nx >= 0 ? 1 : -1) * 0.018, 0.28);
      addFloatingText(state, midX, midY - 24, '重击!', '#fb923c', 1.12);
    }
  }

  if (b.lock <= 0 && a.lock <= 0) {
    if (a.rpm >= b.rpm) {
      a.lock = 8;
      triggerBurstKO(state, b, a);
    } else {
      b.lock = 8;
      triggerBurstKO(state, a, b);
    }
  } else if (b.lock <= 0 && b.alive) {
    triggerBurstKO(state, b, a);
  } else if (a.lock <= 0 && a.alive) {
    triggerBurstKO(state, a, b);
  }
}

function triggerBurstKO(state: BattleState, loser: BeyEntity, winner: BeyEntity): void {
  loser.alive = false;
  loser.bursted = true;
  // 先给 0.24s 震撼破坏定格，随后进入 2.15s 电影级慢镜头特写解体！
  state.hitstop = 0.24;
  state.shake = 18;
  state.burstSlowMo = {
    x: loser.x,
    y: loser.y,
    timer: 2.15,
    maxTimer: 2.15,
    winner: winner.id,
  };
  sound.playBurstKO();

  addFloatingText(state, loser.x, loser.y - 42, '爆裂解体 BURST KO!', '#fbbf24', 1.48);
  spawnSparks(state, loser.x, loser.y, '#fbbf24', 56, 360, true);
  spawnSparks(state, loser.x, loser.y, '#f43f5e', 36, 290, true);
  spawnSmokePuffs(state, loser.x, loser.y, 11, '#fef08a');
  triggerMangaImpact(state, loser.x, loser.y, '#f43f5e', '#fef08a', 0.12);
  triggerSpeedlines(state, '#fbbf24', 0.85, 1.0);
  spawnShockwave(state, loser.x, loser.y, 195, '#fbbf24', 6.5);
  spawnShockwave(state, loser.x, loser.y, 138, '#f43f5e', 5);
  spawnImpactBurst(state, loser.x, loser.y, 102, '#f43f5e', 14);

  SLOTS.forEach((slot, i) => {
    const ang = (Math.PI * 2 * i) / SLOTS.length + (Math.random() - 0.5) * 0.35;
    const spd = 145 + Math.random() * 145;
    state.debris.push({
      partId: loser.stats.partDefs[slot].id,
      slot,
      x: loser.x,
      y: loser.y,
      z: 8 + i * 6,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      vz: 145 + i * 30,
      angle: Math.random() * Math.PI * 2,
      vAngle: (Math.random() - 0.5) * 16,
    });
  });

  finishBattle(state, winner.id, 'burst');
}

function updateCrates(state: BattleState, dt: number): void {
  for (let i = state.crates.length - 1; i >= 0; i--) {
    const c = state.crates[i];
    c.ttl -= dt;
    c.pulse += dt * 5;
    if (c.ttl <= 0) {
      state.crates.splice(i, 1);
      continue;
    }

    const dPlayer = Math.hypot(state.player.x - c.x, state.player.y - c.y);
    if (state.player.alive && dPlayer < state.player.radius + 17) {
      state.chestLootPartIds.push(c.partId);
      state.player.resonance = Math.min(100, state.player.resonance + 15);
      sound.playCratePickup();
      addFloatingText(state, c.x, c.y - 22, '搜刮到稀有零件!', '#fbbf24', 1.1);
      spawnSparks(state, c.x, c.y, '#fbbf24', 18, 165, true);
      spawnShockwave(state, c.x, c.y, 65, '#fbbf24', 3);
      state.crates.splice(i, 1);
      continue;
    }

    const dEnemy = Math.hypot(state.enemy.x - c.x, state.enemy.y - c.y);
    if (state.enemy.alive && dEnemy < state.enemy.radius + 17) {
      state.enemy.rpm = Math.min(state.enemy.maxRpm, state.enemy.rpm + 220);
      addFloatingText(state, c.x, c.y - 22, '对手抢走补给箱!', '#f43f5e', 0.95);
      state.crates.splice(i, 1);
    }
  }
}

function checkBattleFinish(state: BattleState): void {
  if (state.phase !== 'fighting') return;
  if (state.enemy.rpm <= 0 && state.enemy.alive) {
    state.enemy.alive = false;
    addFloatingText(state, state.enemy.x, state.enemy.y - 26, '对手停转!', '#38bdf8', 1.25);
    finishBattle(state, 'player', 'spin');
  } else if (state.player.rpm <= 0 && state.player.alive) {
    state.player.alive = false;
    addFloatingText(state, state.player.x, state.player.y - 26, '转速耗尽!', '#f43f5e', 1.25);
    finishBattle(state, 'enemy', 'spin');
  }
}

function finishBattle(state: BattleState, winner: 'player' | 'enemy', reason: FinishReason): void {
  if (state.phase === 'finished') return;
  state.phase = 'finished';
  state.result = {
    winner,
    reason,
    chestLootPartIds: [...state.chestLootPartIds],
    duration: state.elapsed,
    playerRemainingRpmRatio: Math.max(0, state.player.rpm / state.player.maxRpm),
  };
}

function spawnSparks(
  state: BattleState,
  x: number,
  y: number,
  color: string,
  count: number,
  speed: number,
  streak = false
): void {
  for (let i = 0; i < count; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = speed * (0.35 + Math.random() * 0.85);
    const maxLife = 0.22 + Math.random() * 0.3;
    state.particles.push({
      x,
      y,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      life: maxLife,
      maxLife,
      size: 2.2 + Math.random() * 3.2,
      color,
      streak,
    });
  }
}

function spawnShockwave(
  state: BattleState,
  x: number,
  y: number,
  maxRadius: number,
  color: string,
  lineWidth = 3
): void {
  state.shockwaves.push({
    x,
    y,
    radius: 10,
    maxRadius,
    life: 0.42,
    maxLife: 0.42,
    color,
    lineWidth,
  });
}

function spawnImpactBurst(
  state: BattleState,
  x: number,
  y: number,
  radius: number,
  color: string,
  spikes = 10
): void {
  state.impactBursts.push({
    x,
    y,
    life: 0.26,
    maxLife: 0.26,
    radius,
    color,
    rotation: Math.random() * Math.PI * 2,
    spikes,
  });
}

function addFloatingText(
  state: BattleState,
  x: number,
  y: number,
  text: string,
  color: string,
  scale = 1
): void {
  state.floatingTexts.push({ x, y, text, color, life: 1.05, maxLife: 1.05, scale });
}

function updateShockwaves(state: BattleState, dt: number): void {
  for (let i = state.shockwaves.length - 1; i >= 0; i--) {
    const s = state.shockwaves[i];
    s.life -= dt;
    if (s.life <= 0) {
      state.shockwaves.splice(i, 1);
      continue;
    }
    const t = 1 - s.life / s.maxLife;
    s.radius = 10 + (s.maxRadius - 10) * (1 - Math.pow(1 - t, 2.4));
  }
}

function updateImpactBursts(state: BattleState, dt: number): void {
  for (let i = state.impactBursts.length - 1; i >= 0; i--) {
    state.impactBursts[i].life -= dt;
    if (state.impactBursts[i].life <= 0) state.impactBursts.splice(i, 1);
  }
}

function updateEnergyArcs(state: BattleState, dt: number): void {
  for (let i = state.energyArcs.length - 1; i >= 0; i--) {
    state.energyArcs[i].life -= dt;
    if (state.energyArcs[i].life <= 0) state.energyArcs.splice(i, 1);
  }
}

function updateParticles(state: BattleState, dt: number): void {
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      state.particles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= 0.92;
    p.vy *= 0.92;
  }
}

function updateFloatingTexts(state: BattleState, dt: number): void {
  for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
    const f = state.floatingTexts[i];
    f.life -= dt;
    if (f.life <= 0) {
      state.floatingTexts.splice(i, 1);
      continue;
    }
    f.y -= 34 * dt;
  }
}

function updateDebris(state: BattleState, dt: number): void {
  for (const d of state.debris) {
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    d.z += d.vz * dt;
    d.vz -= 420 * dt;
    if (d.z < 0) {
      d.z = 0;
      d.vz = Math.abs(d.vz) * 0.42;
      d.vx *= 0.72;
      d.vy *= 0.72;
    }
    d.angle += d.vAngle * dt;
  }
}

function triggerSpeedlines(state: BattleState, color: string, duration: number, intensity = 0.85): void {
  if (state.speedlines && state.speedlines.intensity > intensity && state.speedlines.timer > duration * 0.6) {
    return;
  }
  state.speedlines = { timer: duration, maxTimer: duration, color, intensity };
}

function triggerMangaImpact(
  state: BattleState,
  x: number,
  y: number,
  color: string,
  accent: string,
  duration = 0.09
): void {
  state.mangaImpact = {
    timer: duration,
    maxTimer: duration,
    x,
    y,
    color,
    accent,
    seed: Math.random() * 100,
  };
}

function spawnSmokePuffs(
  state: BattleState,
  x: number,
  y: number,
  count: number,
  color = '#f8fafc'
): void {
  for (let i = 0; i < count; i++) {
    const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const spd = 45 + Math.random() * 95;
    const maxLife = 0.34 + Math.random() * 0.24;
    state.smokePuffs.push({
      x: x + Math.cos(ang) * 8,
      y: y + Math.sin(ang) * 8,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      r: 7 + Math.random() * 9,
      life: maxLife,
      maxLife,
      color,
    });
  }
}

function updateSmokePuffs(state: BattleState, dt: number): void {
  for (let i = state.smokePuffs.length - 1; i >= 0; i--) {
    const s = state.smokePuffs[i];
    s.life -= dt;
    if (s.life <= 0) {
      state.smokePuffs.splice(i, 1);
      continue;
    }
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.vx *= Math.pow(0.9, dt * 60);
    s.vy *= Math.pow(0.9, dt * 60);
    s.r += 16 * dt;
  }
}

function focusCamera(
  state: BattleState,
  zoom: number,
  x: number,
  y: number,
  roll: number,
  holdSec: number
): void {
  if (state.burstSlowMo) return;
  const cam = state.camera;
  cam.targetZoom = Math.max(1.0, Math.min(1.4, zoom));
  cam.targetX = Math.max(-75, Math.min(75, x));
  cam.targetY = Math.max(-60, Math.min(60, y));
  cam.targetRoll = Math.max(-0.04, Math.min(0.04, roll));
  cam.focusTimer = Math.max(cam.focusTimer, holdSec);
}

function updateCamera(state: BattleState, realDt: number): void {
  const cam = state.camera;
  if (state.burstSlowMo) {
    const p = 1 - state.burstSlowMo.timer / state.burstSlowMo.maxTimer;
    const zoomCurve = p < 0.18 ? p / 0.18 : p < 0.82 ? 1.0 : Math.max(0, (1 - p) / 0.18);
    cam.targetZoom = 1.0 + zoomCurve * 0.36;
    cam.targetX = state.burstSlowMo.x * 0.42 * zoomCurve;
    cam.targetY = state.burstSlowMo.y * 0.42 * zoomCurve;
    cam.targetRoll = (state.burstSlowMo.x >= 0 ? 1 : -1) * 0.025 * zoomCurve;
  } else if (state.phase === 'launch') {
    cam.targetZoom = 1.07;
    cam.targetX = 0;
    cam.targetY = 0;
    cam.targetRoll = 0;
  } else if (cam.focusTimer > 0) {
    cam.focusTimer -= realDt;
  } else {
    // 常规实战：随双方距离轻微动态呼吸推拉，距离越近略微拉近增加压迫感！
    const d = Math.hypot(state.player.x - state.enemy.x, state.player.y - state.enemy.y);
    const proximityZoom = state.phase === 'fighting' && d < 120 ? (1 - d / 120) * 0.055 : 0;
    cam.targetZoom = 1.0 + proximityZoom;
    cam.targetX = (state.player.x + state.enemy.x) * 0.05;
    cam.targetY = (state.player.y + state.enemy.y) * 0.05;
    cam.targetRoll = 0;
  }

  const k = 1 - Math.exp(-9.5 * realDt);
  cam.zoom += (cam.targetZoom - cam.zoom) * k;
  cam.x += (cam.targetX - cam.x) * k;
  cam.y += (cam.targetY - cam.y) * k;
  cam.roll += (cam.targetRoll - cam.roll) * k;
}
