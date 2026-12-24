export type PartSlot = 'core' | 'attackRing' | 'weightRing' | 'shaft' | 'tip';

export type BeyType = 'attack' | 'agility' | 'defense' | 'balance';

export type SpinDirection = 'right' | 'left';

export type SpinSupport = 'right' | 'left' | 'dual';

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

export type SkillKind = 'dash_burst' | 'aegis_reflect' | 'phantom_steal' | 'gravity_domain';

export interface SpiritSkillDef {
  id: string;
  name: string;
  spiritName: string;
  kind: SkillKind;
  color: string;
  accentColor: string;
  duration: number; // seconds
  description: string;
  /** 相对 public/ 的透明圣兽精灵立绘 PNG 路径 */
  spritePath: string;
}

export interface PartAssetSpec {
  voxPath?: string;
  slicePath?: string;
  sliceFrameWidth?: number;
  sliceFrameHeight?: number;
  proceduralShape: string;
  primaryColor: [number, number, number];
  secondaryColor: [number, number, number];
  accentColor: [number, number, number];
}

export interface PartStats {
  atk: number;
  sharpness: number;
  def: number;
  mass: number;
  agility: number;
  stamina: number;
  lockBonus: number;
  stealRate: number;
  chargeRate: number;
}

export type PartSetId =
  | 'set_tempest_eagle'
  | 'set_bastion_turtle'
  | 'set_shadow_owl'
  | 'set_solar_blaze'
  | 'set_abyss_dragon'
  | 'set_thunder_mech';

export interface SetBonusTier {
  requiredCount: 2 | 4;
  title: string;
  description: string;
  effectId: string;
}

export interface PartSetDef {
  id: PartSetId;
  name: string;
  icon: string;
  color: string;
  bgColor: string;
  themeDesc: string;
  tiers: [SetBonusTier, SetBonusTier];
}

export interface ActiveSetStatus {
  set: PartSetDef;
  count: number;
  activeTiers: SetBonusTier[];
}

export interface PartDef {
  id: string;
  name: string;
  slot: PartSlot;
  archetype: BeyType;
  rarity: Rarity;
  spinSupport: SpinSupport;
  setId?: PartSetId;
  stats: PartStats;
  traitLabel?: string;
  traitId?: string;
  skill?: SpiritSkillDef;
  layerHeight: number;
  asset: PartAssetSpec;
  scrapValue: number;
}

export interface OwnedPartInstance {
  uid: string;
  partId: string;
  durability: number;
  maxDurability: number;
  lockedInSafeBox?: boolean;
}

export interface BeyLoadout {
  core: string;
  attackRing: string;
  weightRing: string;
  shaft: string;
  tip: string;
  spin: SpinDirection;
}

export interface CustomStickerData {
  /** 唯一标识（用于缓存键） */
  id: string;
  name: string;
  /** 正方形边长（如 19 或 16） */
  size: number;
  /** 长度为 size*size 的 HEX 颜色字符串或空字符串 ''（透明） */
  pixels: string[];
}

export interface ShopDirectOffer {
  offerId: string;
  partId: string;
  price: number;
  sold: boolean;
}

export interface ComputedBeyStats {
  type: BeyType;
  spin: SpinDirection;
  powerScore: number;
  maxRpm: number;
  maxLock: number;
  mass: number;
  weightCap: number;
  overweight: boolean;
  maxSpeed: number;
  accel: number;
  atk: number;
  sharpness: number;
  def: number;
  tipFriction: number;
  airDrag: number;
  stealRate: number;
  chargeRate: number;
  skill: SpiritSkillDef;
  traits: string[];
  /** 已装备套装进度与激活的 2/4 件套效果 */
  activeSets: ActiveSetStatus[];
  /** 所有已激活的套装特效 ID（便于物理与渲染快速判定） */
  setEffects: string[];
  partDefs: Record<PartSlot, PartDef>;
}

export interface ZoneDef {
  id: string;
  name: string;
  subtitle: string;
  riskLevel: 'low' | 'mid' | 'high';
  maxRounds: number;
  dropEquippedOnLose: boolean;
  maxEquippedDrops: number;
  rarityWeights: Record<Rarity, number>;
  rewardMultiplier: number;
  arenaColor: string;
  ringColor: string;
}

export interface MirrorOpponent {
  id: string;
  name: string;
  title: string;
  isAsyncMirror: boolean;
  partIds: Record<PartSlot, string>;
  spin: SpinDirection;
  aiSkillLevel: number;
}

export type FinishReason = 'spin' | 'over' | 'burst';

export interface ExtractionRunState {
  active: boolean;
  zoneId: string;
  round: number;
  maxRounds: number;
  lootBag: string[];
  lootScrap: number;
  carriedHpRatio: number;
  defeatedCount: number;
}

export interface PlayerSaveData {
  version: number;
  playerName: string;
  scrap: number;
  wins: number;
  extractions: number;
  totalValueExtracted: number;
  /** 兼容旧存档单格字段 */
  safeBoxPartUid: string | null;
  /** 多格战神保险箱（商城可扩容至 2 格甚至 3 格） */
  safeBoxPartUids?: string[];
  maxSafeBoxSlots?: number;
  /** 自定义战神盖贴纸（null 表示使用战神盖原生圣兽纹章） */
  customSticker?: CustomStickerData | null;
  /** 当前黑市直购商品列表 */
  shopOffers?: ShopDirectOffer[];
  inventory: OwnedPartInstance[];
  loadout: BeyLoadout;
}
