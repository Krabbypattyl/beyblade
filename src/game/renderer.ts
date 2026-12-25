import { PART_BY_ID, RARITY_META, SPIRIT_SKILLS } from '../data/parts';
import {
  DASH_MIN_CHARGE,
  KO_POCKETS,
  type BattleState,
  type BeyEntity,
  type DynamicCameraState,
  type EnergyArc,
  type ImpactBurst,
  type MangaImpactFX,
  type SpeedlinesFX,
} from './physics';
import type { SpiritSkillDef } from '../types';
import type { BakedTurntable } from '../voxel/partAssets';

export interface ArenaRenderAssets {
  playerSheet: BakedTurntable;
  enemySheet: BakedTurntable;
  partSheets: Map<string, BakedTurntable>;
}

const spiritImageCache = new Map<string, HTMLImageElement>();

export function preloadSpiritSprites(): void {
  for (const sk of Object.values(SPIRIT_SKILLS)) {
    if (!sk.spritePath || spiritImageCache.has(sk.spritePath)) continue;
    const img = new Image();
    img.src = sk.spritePath;
    spiritImageCache.set(sk.spritePath, img);
  }
}

function getSpiritImage(path: string): HTMLImageElement | null {
  let img = spiritImageCache.get(path);
  if (!img && path) {
    img = new Image();
    img.src = path;
    spiritImageCache.set(path, img);
  }
  return img && img.complete && img.naturalWidth > 0 ? img : null;
}

/**
 * 将鼠标/触控屏幕坐标精确映射为陀螺盘本地物理坐标（完整兼容动态推拉与微倾镜头！）
 */
export function screenToArenaCoords(
  canvas: HTMLCanvasElement,
  clientX: number,
  clientY: number,
  arenaRadius: number,
  camera?: DynamicCameraState
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const px = ((clientX - rect.left) / (rect.width || 1)) * canvas.width;
  const py = ((clientY - rect.top) / (rect.height || 1)) * canvas.height;
  const camZoom = camera?.zoom ?? 1.0;
  const camX = camera?.x ?? 0;
  const camY = camera?.y ?? 0;
  const camRoll = camera?.roll ?? 0;
  const scaleFit = (Math.min(canvas.width, canvas.height) / (arenaRadius * 2.38)) * camZoom;

  const dx = px - canvas.width / 2;
  const dy = py - canvas.height / 2;
  const cosR = Math.cos(-camRoll);
  const sinR = Math.sin(-camRoll);
  const rx = dx * cosR - dy * sinR;
  const ry = dx * sinR + dy * cosR;

  return {
    x: rx / scaleFit + camX,
    y: ry / scaleFit + camY,
  };
}

/**
 * 全面升级版 Canvas 2D 战斗渲染器：
 * - 微缩桌面/工作台/遗迹实景底景（木桌+零件收纳盒 / 赛博金属台 / 圣兽石坛）
 * - 机械齿状分段护栏 + 外圈角度刻度 + 出生点方向箭头
 * - 实时半透明瞄准冲刺箭头（磁吸敌方/宝箱变色）+ 双边发光速度丝带拖尾
 * - GYRODASH 风格白热核+放射星芒碰撞爆发 + 速度拉伸火星
 * - 56×56 64 方向 ply2d 自转陀螺 + 5 大高清动漫圣兽精灵召唤
 */
export function renderBattleCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: BattleState,
  assets: ArenaRenderAssets
): void {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // 1. 绘制赛场专属微缩实景桌面背景
  drawTabletopDiorama(ctx, width, height, state);

  // 圣兽降临全屏氛围辉光
  const activeSpirit =
    state.player.activeSkill ?? state.enemy.activeSkill ?? state.cutIn?.skill ?? null;
  if (activeSpirit) {
    ctx.save();
    ctx.globalAlpha = 0.24 + Math.sin(state.elapsed * 12) * 0.05;
    const aura = ctx.createRadialGradient(width / 2, height / 2, 30, width / 2, height / 2, width * 0.58);
    aura.addColorStop(0, activeSpirit.color);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  const shakeX = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 1.45 : 0;
  const shakeY = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 1.45 : 0;

  // 统一动态推拉/微倾镜头（发射推镜、蓄力重冲、弹反/重撞、圣兽降临、敲飞出盘、破锁慢镜）
  const camZoom = state.camera.zoom;
  const camFocusX = state.camera.x;
  const camFocusY = state.camera.y;
  const camRoll = state.camera.roll;

  const scaleFit = (Math.min(width, height) / (state.arenaRadius * 2.38)) * camZoom;
  ctx.translate(width / 2 + shakeX, height / 2 + shakeY);
  if (Math.abs(camRoll) > 0.0005) ctx.rotate(camRoll);
  ctx.scale(scaleFit, scaleFit);
  ctx.translate(-camFocusX, -camFocusY);

  // 2. 机械分段陀螺盘
  drawStadium(ctx, state);

  // 3. 圣兽召唤法阵与领域特效
  drawSkillGroundEffects(ctx, state);

  // 4. 敌方冲刺前摇红色预警箭头 & 我方蓄力定向冲刺瞄准箭头
  if (state.phase === 'fighting' && state.enemyTelegraph && state.enemy.alive) {
    drawEnemyTelegraph(ctx, state);
  }
  if (state.phase === 'fighting' && state.aimActive && state.player.alive) {
    drawAimArrow(ctx, state);
  }

  // 5. 双边发光速度丝带拖尾（Motion Ribbon Trails）
  drawMotionRibbon(ctx, state.player, '#22d3ee', '#e0f2fe');
  drawMotionRibbon(ctx, state.enemy, '#fb7185', '#ffe4e6');

  // 6. 盘中摸金零件箱
  drawLootCrates(ctx, state);

  // 7. 冲击波
  for (const sw of state.shockwaves) {
    const alpha = Math.max(0, sw.life / sw.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = sw.color;
    ctx.lineWidth = sw.lineWidth * alpha;
    ctx.beginPath();
    ctx.arc(sw.x, sw.y, sw.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // 8. 反向吸转 & 圣兽闪电链
  if (state.spinStealBeam) {
    drawLightningArc(ctx, {
      x1: state.spinStealBeam.fromX,
      y1: state.spinStealBeam.fromY,
      x2: state.spinStealBeam.toX,
      y2: state.spinStealBeam.toY,
      life: state.spinStealBeam.timer,
      maxLife: 0.3,
      color: state.spinStealBeam.color,
      seed: state.elapsed * 20,
    });
  }
  for (const arc of state.energyArcs) {
    drawLightningArc(ctx, arc);
  }

  // 9. 按 Y 深度绘制两颗陀螺 + 圣兽精灵
  const entities: { e: BeyEntity; sheet: BakedTurntable }[] = [
    { e: state.player, sheet: assets.playerSheet },
    { e: state.enemy, sheet: assets.enemySheet },
  ].sort((a, b) => a.e.y - b.e.y);

  for (const item of entities) {
    if (item.e.alive) {
      drawBeyEntity(ctx, item.e, item.sheet, state.elapsed, state.phase === 'launch');
    }
  }

  // 10. 爆裂解体弹飞的 5 个独立 56×56 零件
  for (const d of state.debris) {
    const partSheet = assets.partSheets.get(d.partId);
    if (!partSheet) continue;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.42)';
    ctx.beginPath();
    ctx.ellipse(d.x, d.y + 8, 13, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    drawTurntableFrame(ctx, partSheet, d.angle, d.x, d.y - d.z * 0.78, 0.76);
    ctx.restore();
  }

  // 10.5. 动漫风格粗描边烟雾团（Comic Smoke Puffs）
  drawSmokePuffs(ctx, state);

  // 10.6. 圣兽降临垂直光柱（Light Pillar，仅前 0.85s 冲天爆发，不遮挡操作）
  drawSummonLightPillars(ctx, state);

  // 11. 高对比度白热核 + 放射星芒撞击爆发（GYRODASH 灵魂打击感！）
  for (const burst of state.impactBursts) {
    drawImpactBurst(ctx, burst);
  }

  // 12. 速度拉伸火星粒子
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of state.particles) {
    const alpha = Math.max(0, p.life / p.maxLife);
    ctx.globalAlpha = alpha;
    if (p.streak) {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1.4, p.size * 0.65);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.042, p.y - p.vy * 0.042);
      ctx.stroke();
    } else {
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
  }
  ctx.restore();

  // 13. 飘字提示
  for (const f of state.floatingTexts) {
    const alpha = Math.min(1, (f.life / f.maxLife) * 1.6);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `900 ${Math.round(14 * f.scale)}px "PingFang SC", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(8, 12, 24, 0.94)';
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
    ctx.restore();
  }

  ctx.restore();

  // 13.5. 屏幕空间：高对比漫画冲击帧（2-3帧瞬间热血爆发）+ 径向动漫速度线
  if (state.mangaImpact) {
    drawMangaImpactFrame(ctx, width, height, state.mangaImpact, state);
  }
  if (state.speedlines) {
    drawSpeedlines(ctx, width, height, state.speedlines, state.elapsed);
  }

  // 14. 屏幕空间（位于盘外左右桌面侧翼与顶部窄带，绝不遮挡盘内对战视野！）
  if (state.player.activeSkill) {
    drawSideSpiritSummon(ctx, width, height, 'player', state.player.activeSkill, state.elapsed, state.player.skillTimer);
  }
  if (state.enemy.activeSkill) {
    drawSideSpiritSummon(ctx, width, height, 'enemy', state.enemy.activeSkill, state.elapsed, state.enemy.skillTimer);
  }

  if (state.phase === 'fighting' && !state.burstSlowMo) {
    ctx.save();
    ctx.fillStyle = 'rgba(7, 11, 20, 0.72)';
    ctx.beginPath();
    ctx.roundRect(10, height - 30, 290, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 11px "PingFang SC", system-ui, sans-serif';
    ctx.fillText('按住盘面拖动瞄准→松手冲刺（蓄能越久冲越远）', 18, height - 15);
    ctx.restore();
  }

  if (state.phase === 'launch') {
    drawLaunchOverlay(ctx, width, height, state);
  }

  if (state.cutIn) {
    drawSpiritCutIn(ctx, width, height, state.cutIn, state.elapsed);
  }

  if (state.burstSlowMo) {
    drawBurstSlowMoOverlay(ctx, width, height, state.burstSlowMo);
  }
}

/**
 * 微缩桌面实景底景：给陀螺盘赋予实体玩具的比例感与桌面场景温度
 */
function drawTabletopDiorama(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: BattleState
): void {
  ctx.save();
  const risk = state.zone.riskLevel;

  if (risk === 'low') {
    // 街头铁盘：暖色木质书桌 + 拼接木纹 + 左上角零件收纳木盒 + 左下展示杯垫
    const woodGrad = ctx.createLinearGradient(0, 0, width, height);
    woodGrad.addColorStop(0, '#5a3d2b');
    woodGrad.addColorStop(0.5, '#4b3122');
    woodGrad.addColorStop(1, '#332016');
    ctx.fillStyle = woodGrad;
    ctx.fillRect(0, 0, width, height);

    // 木板拼缝与柔和木纹
    ctx.strokeStyle = 'rgba(20, 10, 4, 0.35)';
    ctx.lineWidth = 2;
    for (let y = 44; y < height; y += 58) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(255, 215, 170, 0.05)';
    ctx.lineWidth = 1;
    for (let y = 18; y < height; y += 22) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // 左上角：玩具零件收纳木盒 + 3 个彩色备用环
    ctx.fillStyle = '#2d1c12';
    ctx.strokeStyle = '#180d07';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(14, 14, 92, 62, 8);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#3f281a';
    ctx.fillRect(20, 20, 80, 50);
    const spareCols = ['#38bdf8', '#f97316', '#fbbf24'];
    spareCols.forEach((col, i) => {
      const sx = 35 + i * 24;
      const sy = 45;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(sx, sy, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.arc(sx, sy, 3.5, 0, Math.PI * 2);
      ctx.fill();
    });

    // 左下角：桌面备用陀螺杯垫
    ctx.fillStyle = '#26170f';
    ctx.strokeStyle = '#785038';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(52, height - 66, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(52, height - 66, 13, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.arc(52, height - 66, 5, 0, Math.PI * 2);
    ctx.fill();
  } else if (risk === 'mid') {
    // 地下暗盘：深灰赛博金属改装工作台 + 霓虹电路纹 + 警戒斜条
    ctx.fillStyle = '#111827';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(168, 85, 247, 0.12)';
    ctx.lineWidth = 1.5;
    for (let x = 24; x < width; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 24; y < height; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // 角落黑黄警戒斜条
    ctx.fillStyle = 'rgba(250, 204, 21, 0.25)';
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(14 + i * 18, 14, 10, 8);
      ctx.fillRect(width - 82 + i * 18, height - 22, 10, 8);
    }
  } else {
    // 飓风圣兽遗迹：暗金石雕祭坛 + 发光裂隙符文
    const stoneGrad = ctx.createRadialGradient(width / 2, height / 2, 60, width / 2, height / 2, width * 0.65);
    stoneGrad.addColorStop(0, '#2c1d18');
    stoneGrad.addColorStop(1, '#120a09');
    ctx.fillStyle = stoneGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(251, 191, 36, 0.16)';
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 14, width - 28, height - 28);
    ctx.strokeRect(22, 22, width - 44, height - 44);
  }

  // 右上角统一像素赛场铭牌
  ctx.fillStyle = 'rgba(9, 13, 24, 0.85)';
  ctx.strokeStyle = state.zone.ringColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(width - 118, 12, 104, 34, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = state.zone.ringColor;
  ctx.font = '900 11px "PingFang SC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(state.zone.name, width - 66, 26);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 10px monospace';
  ctx.fillText(`TIME ${state.elapsed.toFixed(1)}s`, width - 66, 40);

  // 四周轻度暗角聚焦陀螺盘主体
  const vig = ctx.createRadialGradient(width / 2, height / 2, height * 0.34, width / 2, height / 2, width * 0.7);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.48)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);

  ctx.restore();
}

/**
 * GYRODASH 启发：机械齿状红蓝分段护栏 + 外圈角度刻度 + 出生点发射箭头
 */
function drawStadium(ctx: CanvasRenderingContext2D, state: BattleState): void {
  const R = state.arenaRadius;

  ctx.save();
  // 陀螺盘实体厚底座与桌影
  ctx.beginPath();
  ctx.arc(0, 12, R + 24, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, R + 20, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#020617';
  ctx.stroke();

  // 碗内斜坡渐变
  const dishGrad = ctx.createRadialGradient(0, -10, 10, 0, 0, R);
  dishGrad.addColorStop(0, '#0c1425');
  dishGrad.addColorStop(0.45, '#15223a');
  dishGrad.addColorStop(0.84, '#223456');
  dishGrad.addColorStop(1, '#314468');
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.fillStyle = dishGrad;
  ctx.fill();

  // 36 道外圈精细角度刻度（Diegetic UI）
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI * 2) / 36;
    const major = i % 3 === 0;
    ctx.lineWidth = major ? 2 : 1;
    const r0 = major ? R - 13 : R - 7;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
    ctx.lineTo(Math.cos(a) * (R - 2), Math.sin(a) * (R - 2));
    ctx.stroke();
  }

  // 同心距离圈
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 1.5;
  for (const r of [46, 102, 156]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 盘心暗纹十字与徽记
  ctx.strokeStyle = `${state.zone.ringColor}28`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-R * 0.72, 0);
  ctx.lineTo(R * 0.72, 0);
  ctx.moveTo(0, -R * 0.72);
  ctx.lineTo(0, R * 0.72);
  ctx.stroke();

  ctx.fillStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.font = '900 13px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('BEY-ARENA', 0, 5);

  // 左右双方出生发射圈 + 方向箭头 (>>> / <<<)
  drawSpawnMarker(ctx, -112, 24, '#38bdf8', 1);
  drawSpawnMarker(ctx, 112, -24, '#fb7185', -1);

  // 机械齿状红/青分段护栏块（避开两个出界口）
  const segCount = 24;
  for (let i = 0; i < segCount; i++) {
    const a0 = (i * Math.PI * 2) / segCount - Math.PI;
    const a1 = ((i + 0.76) * Math.PI * 2) / segCount - Math.PI;
    const mid = (a0 + a1) / 2;

    let inPocket = false;
    for (const p of KO_POCKETS) {
      let diff = mid - p.center;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) <= p.halfArc + 0.04) inPocket = true;
    }
    if (inPocket) continue;

    ctx.lineWidth = 11;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = i % 2 === 0 ? state.zone.ringColor : '#f97316';
    ctx.beginPath();
    ctx.arc(0, 0, R + 7, a0, a1);
    ctx.stroke();

    // 护栏金属内高光边
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#090d16';
    ctx.beginPath();
    ctx.arc(0, 0, R + 2, a0, a1);
    ctx.stroke();
  }

  // 红色危险出界口凹槽与标示
  ctx.lineWidth = 5;
  ctx.setLineDash([7, 5]);
  ctx.strokeStyle = '#f43f5e';
  for (const p of KO_POCKETS) {
    ctx.beginPath();
    ctx.arc(0, 0, R + 7, p.center - p.halfArc, p.center + p.halfArc);
    ctx.stroke();
    const lx = Math.cos(p.center) * (R + 26);
    const ly = Math.sin(p.center) * (R + 26);
    ctx.fillStyle = '#fb7185';
    ctx.font = '900 10px "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('出界口', lx, ly + 3);
  }
  ctx.setLineDash([]);
  ctx.restore();
}

function drawSpawnMarker(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  dir: 1 | -1
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = `${color}44`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = `${color}55`;
  ctx.font = '900 12px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(dir > 0 ? '>>>' : '<<<', dir * 36, 4);
  ctx.restore();
}

/**
 * 敌方冲刺前摇红色预警箭头（给玩家按「瞬防弹反盾」的清晰读招信号！）
 */
function drawEnemyTelegraph(ctx: CanvasRenderingContext2D, state: BattleState): void {
  const tg = state.enemyTelegraph;
  if (!tg) return;
  const e = state.enemy;
  const dx = tg.targetX - e.x;
  const dy = tg.targetY - e.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 16) return;

  const progress = 1 - tg.timer / tg.maxTimer;
  const ux = dx / dist;
  const uy = dy / dist;
  const len = Math.min(dist, 145);
  const sx = e.x + ux * 28;
  const sy = e.y + uy * 28;
  const ex = e.x + ux * len;
  const ey = e.y + uy * len;
  const ang = Math.atan2(uy, ux);

  ctx.save();
  ctx.globalAlpha = 0.55 + Math.sin(state.elapsed * 32) * 0.3;
  ctx.strokeStyle = '#f43f5e';
  ctx.fillStyle = '#f43f5e';
  ctx.shadowColor = '#f43f5e';
  ctx.shadowBlur = 12;
  ctx.lineWidth = 4.5;
  ctx.setLineDash([9, 6]);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex - ux * 10, ey - uy * 10);
  ctx.stroke();
  ctx.setLineDash([]);

  // 箭头尖端
  ctx.save();
  ctx.translate(ex, ey);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(9, 0);
  ctx.lineTo(-9, -8);
  ctx.lineTo(-5, 0);
  ctx.lineTo(-9, 8);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 逐渐收拢的预警落点准星圈
  const ringR = Math.max(14, 38 * (1 - progress * 0.6));
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(ex, ey, ringR, 0, Math.PI * 2);
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.fillStyle = '#fecdd3';
  ctx.font = '900 11px "PingFang SC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('敌方突袭! 按[W]/弹反', ex, ey - ringR - 6);
  ctx.restore();
}

/**
 * 蓄力距离可视化瞄准箭头（GYRODASH 风格 + 间隔蓄力越久箭头与落点圈伸得越远！）
 */
function drawAimArrow(ctx: CanvasRenderingContext2D, state: BattleState): void {
  const p = state.player;
  let tx = state.aimX;
  let ty = state.aimY;
  const charge = p.dashCharge;
  const ready = charge >= DASH_MIN_CHARGE;
  const isMax = charge >= 0.95;

  let color = isMax ? '#fbbf24' : '#22d3ee';
  let lockRingPos: { x: number; y: number } | null = null;

  if (state.enemy.alive && Math.hypot(state.enemy.x - tx, state.enemy.y - ty) < 36) {
    tx = state.enemy.x;
    ty = state.enemy.y;
    color = isMax ? '#fbbf24' : '#fb7185';
    lockRingPos = { x: tx, y: ty };
  } else {
    for (const c of state.crates) {
      if (Math.hypot(c.x - tx, c.y - ty) < 34) {
        tx = c.x;
        ty = c.y;
        color = '#fbbf24';
        lockRingPos = { x: tx, y: ty };
        break;
      }
    }
  }

  const dx = tx - p.x;
  const dy = ty - p.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 14) return;

  // 核心视觉表达：箭头的预测冲刺射程随 dashCharge 从 54px 实时成长到 172px！
  const chargeReach = 46 + charge * 128;
  const ux = dx / dist;
  const uy = dy / dist;
  const startX = p.x + ux * 29;
  const startY = p.y + uy * 29;
  const endX = p.x + ux * chargeReach;
  const endY = p.y + uy * chargeReach;
  const ang = Math.atan2(uy, ux);

  ctx.save();
  ctx.globalAlpha = ready ? (state.aimDragging ? 0.94 : 0.78) : 0.25;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = ready ? (isMax ? 16 : 10) : 0;

  ctx.lineWidth = isMax ? 6 : ready ? 4.5 : 2.8;
  ctx.lineCap = 'round';
  ctx.setLineDash([10, 6]);
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(endX - ux * 10, endY - uy * 10);
  ctx.stroke();
  ctx.setLineDash([]);

  // 锐利箭头
  ctx.save();
  ctx.translate(endX, endY);
  ctx.rotate(ang);
  ctx.beginPath();
  ctx.moveTo(10, 0);
  ctx.lineTo(-10, -9);
  ctx.lineTo(-5, 0);
  ctx.lineTo(-10, 9);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 落点射程圈 + 实时蓄力百分比标签
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(endX, endY, isMax ? 15 : 11, 0, Math.PI * 2);
  ctx.stroke();

  ctx.shadowBlur = 0;
  ctx.font = '900 10px monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = isMax ? '#fef08a' : '#e0f2fe';
  ctx.fillText(isMax ? 'MAX 100%' : `${Math.round(charge * 100)}%`, endX, endY - 16);
  ctx.restore();

  if (lockRingPos) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.globalAlpha = ready ? 0.92 : 0.32;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.arc(lockRingPos.x, lockRingPos.y, 33 + Math.sin(state.elapsed * 14) * 2.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * 双边发光速度丝带拖尾（Motion Ribbon Trail）
 */
function drawMotionRibbon(
  ctx: CanvasRenderingContext2D,
  b: BeyEntity,
  outerColor: string,
  innerColor: string
): void {
  if (b.trail.length < 3) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const color = b.activeSkill ? b.activeSkill.color : outerColor;

  for (let i = 1; i < b.trail.length; i++) {
    const p0 = b.trail[i - 1];
    const p1 = b.trail[i];
    const frac = i / b.trail.length;
    const alpha = Math.max(0, Math.min(0.68, p1.alpha * frac * 0.72));
    if (alpha <= 0.02) continue;

    // 外层霓虹宽丝带
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, p1.width * frac);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();

    // 内层纯白/浅色速度芯线
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = innerColor;
    ctx.lineWidth = Math.max(1, p1.width * frac * 0.36);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * GYRODASH 风格白热核 + 放射尖刺星芒碰撞爆发
 */
function drawImpactBurst(ctx: CanvasRenderingContext2D, burst: ImpactBurst): void {
  const t = 1 - burst.life / burst.maxLife;
  const alpha = Math.max(0, 1 - t);
  const curR = burst.radius * (0.35 + t * 0.85);

  ctx.save();
  ctx.translate(burst.x, burst.y);
  ctx.rotate(burst.rotation + t * 0.4);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha;

  // 1. 外层放射红/橙锯齿星芒
  ctx.fillStyle = burst.color;
  ctx.beginPath();
  for (let i = 0; i < burst.spikes * 2; i++) {
    const a = (i * Math.PI) / burst.spikes;
    const r = i % 2 === 0 ? curR : curR * 0.34;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // 2. 中层金黄高亮星芒
  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  for (let i = 0; i < burst.spikes * 2; i++) {
    const a = (i * Math.PI) / burst.spikes + 0.16;
    const r = i % 2 === 0 ? curR * 0.68 : curR * 0.24;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();

  // 3. 中心纯白闪光热核
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(4, curR * 0.28 * (1 - t * 0.4)), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawSkillGroundEffects(ctx: CanvasRenderingContext2D, state: BattleState): void {
  for (const b of [state.player, state.enemy]) {
    if (!b.alive || !b.activeSkill) continue;
    const sk = b.activeSkill;
    const t = state.elapsed;
    const spinSign = b.stats.spin === 'right' ? 1 : -1;

    ctx.save();
    ctx.translate(b.x, b.y + 8);
    ctx.scale(1, 0.62);

    // 1. 元素漩涡底盘（Elemental Whirlpool Vortex：多层高速螺旋能量带）
    const rOuter = sk.kind === 'gravity_domain' ? 136 : 86;
    const vortexGrad = ctx.createRadialGradient(0, 0, 8, 0, 0, rOuter * 1.15);
    vortexGrad.addColorStop(0, `${sk.accentColor}66`);
    vortexGrad.addColorStop(0.45, `${sk.color}44`);
    vortexGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = vortexGrad;
    ctx.beginPath();
    ctx.arc(0, 0, rOuter * 1.15, 0, Math.PI * 2);
    ctx.fill();

    // 6 条高速旋转元素漩涡旋臂
    ctx.save();
    ctx.rotate(t * 5.2 * spinSign);
    ctx.lineCap = 'round';
    for (let arm = 0; arm < 6; arm++) {
      const baseA = (arm * Math.PI * 2) / 6;
      ctx.strokeStyle = arm % 2 === 0 ? sk.color : sk.accentColor;
      ctx.globalAlpha = arm % 2 === 0 ? 0.78 : 0.62;
      ctx.lineWidth = arm % 2 === 0 ? 4.2 : 2.6;
      ctx.beginPath();
      for (let s = 0; s <= 12; s++) {
        const frac = s / 12;
        const rad = 14 + frac * (rOuter - 12);
        const ang = baseA + frac * 1.45 * spinSign;
        const px = Math.cos(ang) * rad;
        const py = Math.sin(ang) * rad;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.restore();

    // 2. 六芒星召唤法阵外框
    ctx.save();
    ctx.rotate(-t * 2.6 * spinSign);
    ctx.strokeStyle = sk.color;
    ctx.shadowColor = sk.color;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 2.6;
    ctx.globalAlpha = 0.85;

    ctx.beginPath();
    ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.arc(0, 0, rOuter * 0.82, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    for (let tri = 0; tri < 2; tri++) {
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3 + tri * (Math.PI / 3);
        const px = Math.cos(a) * rOuter * 0.8;
        const py = Math.sin(a) * rOuter * 0.8;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.restore();

    if (sk.kind === 'gravity_domain') {
      ctx.strokeStyle = sk.accentColor;
      ctx.lineWidth = 2.8;
      for (let i = 0; i < 4; i++) {
        const start = -t * 5.2 + i * 1.57;
        ctx.beginPath();
        ctx.arc(0, 0, 52 + i * 26, start, start + 1.85);
        ctx.stroke();
      }
    }

    ctx.restore();
  }
}

/**
 * 圣兽降临垂直光柱（Light Pillar，模仿 Gyrobeast 召唤爆发感）
 */
function drawSummonLightPillars(ctx: CanvasRenderingContext2D, state: BattleState): void {
  for (const b of [state.player, state.enemy]) {
    if (!b.alive || !b.activeSkill) continue;
    const sk = b.activeSkill;
    const totalDur = sk.duration + (b.stats.setEffects.includes('abyss_4pc') ? 1.0 : 0);
    const elapsedSinceCast = Math.max(0, totalDur - b.skillTimer);
    if (elapsedSinceCast > 0.95) continue;

    const p = elapsedSinceCast / 0.95;
    const alpha = p < 0.15 ? p / 0.15 : 1 - (p - 0.15) / 0.85;
    const pillarW = 34 + (1 - p) * 28;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.max(0, alpha * 0.62);
    const grad = ctx.createLinearGradient(b.x - pillarW, b.y, b.x + pillarW, b.y);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.28, sk.color);
    grad.addColorStop(0.5, '#ffffff');
    grad.addColorStop(0.72, sk.color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(b.x - pillarW, b.y - 340, pillarW * 2, 354);
    ctx.restore();
  }
}

/**
 * 动漫卡通烟雾团（Cel-Shaded Comic Smoke Puffs）
 */
function drawSmokePuffs(ctx: CanvasRenderingContext2D, state: BattleState): void {
  if (state.smokePuffs.length === 0) return;
  ctx.save();
  for (const s of state.smokePuffs) {
    const t = Math.max(0, s.life / s.maxLife);
    ctx.globalAlpha = Math.min(0.92, t * 1.25);
    ctx.fillStyle = s.color;
    ctx.strokeStyle = '#090d16';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 径向动漫速度线（Radial Anime Speedlines）：框住外缘，中心 56% 保持通透！
 */
function drawSpeedlines(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fx: SpeedlinesFX,
  elapsed: number
): void {
  const frac = Math.max(0, fx.timer / fx.maxTimer);
  const alpha = Math.min(1, frac * 1.6) * fx.intensity * 0.68;
  if (alpha <= 0.02) return;

  const cx = width / 2;
  const cy = height / 2;
  const maxR = Math.hypot(cx, cy) * 1.08;
  const lineCount = 40;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalAlpha = alpha;
  for (let i = 0; i < lineCount; i++) {
    const jitter = Math.sin(i * 17.3 + Math.floor(elapsed * 28) * 1.7);
    const a = (i * Math.PI * 2) / lineCount + jitter * 0.035;
    const innerR = Math.min(width, height) * (0.37 + ((i * 7) % 5) * 0.038 + Math.abs(jitter) * 0.04);
    const halfSpread = 0.011 + ((i * 3) % 3) * 0.004;

    ctx.fillStyle = i % 3 === 0 ? '#ffffff' : fx.color;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
    ctx.lineTo(Math.cos(a - halfSpread) * maxR, Math.sin(a - halfSpread) * maxR);
    ctx.lineTo(Math.cos(a + halfSpread) * maxR, Math.sin(a + halfSpread) * maxR);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 高对比漫画冲击帧（2-3 帧瞬间热血定格闪爆，参考 Gyrobeast 漫画打击帧！）
 */
function drawMangaImpactFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fx: MangaImpactFX,
  state: BattleState
): void {
  const frac = Math.max(0, fx.timer / fx.maxTimer);
  if (frac <= 0.01) return;

  // 将物理撞击坐标映射到屏幕中心附近
  const scaleFit = (Math.min(width, height) / (state.arenaRadius * 2.38)) * state.camera.zoom;
  const sx = width / 2 + (fx.x - state.camera.x) * scaleFit;
  const sy = height / 2 + (fx.y - state.camera.y) * scaleFit;
  const maxR = Math.hypot(width, height);

  ctx.save();
  // 1. 瞬态高对比色调冲刷（仅持续 2-3 帧，轻透不糊眼）
  ctx.globalAlpha = frac * 0.34;
  ctx.fillStyle = frac > 0.55 ? fx.accent : fx.color;
  ctx.fillRect(0, 0, width, height);

  // 2. 漫画黑/白/主色交叉放射锐角尖刺（避开正中心陀螺主体）
  ctx.translate(sx, sy);
  ctx.globalAlpha = frac * 0.85;
  const spikes = 22;
  for (let i = 0; i < spikes; i++) {
    const a = (i * Math.PI * 2) / spikes + fx.seed;
    const inner = 54 + ((i * 19) % 38);
    const spread = i % 2 === 0 ? 0.048 : 0.026;
    ctx.fillStyle = i % 3 === 0 ? '#090d16' : i % 3 === 1 ? '#ffffff' : fx.color;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
    ctx.lineTo(Math.cos(a - spread) * maxR, Math.sin(a - spread) * maxR);
    ctx.lineTo(Math.cos(a + spread) * maxR, Math.sin(a + spread) * maxR);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawLootCrates(ctx: CanvasRenderingContext2D, state: BattleState): void {
  for (const c of state.crates) {
    const part = PART_BY_ID[c.partId];
    const rarity = RARITY_META[part?.rarity ?? 'rare'];
    const bob = Math.sin(c.pulse) * 3;
    ctx.save();
    ctx.translate(c.x, c.y + bob);

    ctx.strokeStyle = rarity.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 15 + Math.sin(c.pulse * 1.4) * 2.5, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-10, -10, 20, 20);
    ctx.strokeStyle = rarity.color;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(-10, -10, 20, 20);
    ctx.fillStyle = rarity.color;
    ctx.font = '900 12px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('箱', 0, 4);
    ctx.restore();
  }
}

function drawLightningArc(ctx: CanvasRenderingContext2D, arc: EnergyArc): void {
  const alpha = Math.max(0, arc.life / arc.maxLife);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = arc.color;
  ctx.shadowColor = arc.color;
  ctx.shadowBlur = 12;
  ctx.lineWidth = 3.2;

  const steps = 6;
  ctx.beginPath();
  ctx.moveTo(arc.x1, arc.y1);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const jitter = Math.sin(arc.seed + i * 9.7) * 16;
    const bx = arc.x1 + (arc.x2 - arc.x1) * t + jitter;
    const by = arc.y1 + (arc.y2 - arc.y1) * t - jitter * 0.6;
    ctx.lineTo(bx, by);
  }
  ctx.lineTo(arc.x2, arc.y2);
  ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

function drawBeyEntity(
  ctx: CanvasRenderingContext2D,
  b: BeyEntity,
  sheet: BakedTurntable,
  elapsed: number,
  isLaunchPhase = false
): void {
  const isPlayer = b.id === 'player';
  const rpmRatio = Math.max(0, Math.min(1, b.rpm / b.maxRpm));
  const spinSign = b.stats.spin === 'right' ? 1 : -1;

  const wobbleFactor = rpmRatio < 0.38 ? 1 - rpmRatio / 0.38 : 0;
  const wobbleX = Math.sin(elapsed * 22) * wobbleFactor * 4.2;
  const wobbleY = Math.cos(elapsed * 19) * wobbleFactor * 2.4;
  const wobbleTilt = Math.sin(elapsed * 16) * wobbleFactor * 0.22;

  ctx.save();

  // 1. 地面投影 + 强对比敌我识别底盘（我方：明亮青蓝聚光底座+实线双环；敌方：克制暗红虚线环）
  ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
  ctx.beginPath();
  ctx.ellipse(b.x + 2, b.y + 19, 29, 15, 0, 0, Math.PI * 2);
  ctx.fill();

  if (isPlayer) {
    // 玩家专属青色地面聚光晕，混战中一眼锁定自己！
    const spot = ctx.createRadialGradient(b.x, b.y + 14, 4, b.x, b.y + 14, 44);
    spot.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
    spot.addColorStop(0.65, 'rgba(34, 211, 238, 0.16)');
    spot.addColorStop(1, 'rgba(34, 211, 238, 0)');
    ctx.fillStyle = spot;
    ctx.beginPath();
    ctx.ellipse(b.x, b.y + 15, 44, 24, 0, 0, Math.PI * 2);
    ctx.fill();

    // 发射阶段及开局前 2 秒额外脉冲定位圈
    if (isLaunchPhase || elapsed < 2.2) {
      const pulse = (elapsed * 1.8) % 1;
      ctx.save();
      ctx.strokeStyle = '#7dd3fc';
      ctx.globalAlpha = (1 - pulse) * 0.85;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(b.x, b.y + 16, 28 + pulse * 26, 15 + pulse * 14, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 玩家醒目青白双层实线底环
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3.2;
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.ellipse(b.x, b.y + 17, 29, 15.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 玩家脚底冲刺蓄力进度弧（满蓄变金光）
    if (b.dashCharge > 0.05) {
      ctx.save();
      ctx.translate(b.x, b.y + 17);
      ctx.scale(1, 0.53);
      ctx.globalAlpha = 0.94;
      ctx.strokeStyle = b.dashCharge >= 0.95 ? '#fbbf24' : '#e0f2fe';
      ctx.lineWidth = b.dashCharge >= 0.95 ? 4.8 : 3.2;
      ctx.beginPath();
      ctx.arc(0, 0, 35, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * b.dashCharge);
      ctx.stroke();
      ctx.restore();
    }
  } else {
    // 敌方改为低饱和虚线红环，避免与玩家底环混淆
    ctx.save();
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.65)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.ellipse(b.x, b.y + 17, 27, 14, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }
  ctx.globalAlpha = 1;

  // 瞬防弹反盾激活光罩（Parry Window）
  if (b.parryWindow > 0) {
    ctx.save();
    ctx.translate(b.x, b.y - 2);
    ctx.rotate(-elapsed * 4.5);
    ctx.strokeStyle = '#e0f2fe';
    ctx.fillStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 18;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const px = Math.cos(a) * 39;
      const py = Math.sin(a) * 39;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if (b.activeSkill?.kind === 'aegis_reflect') {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(elapsed * 1.4);
    ctx.strokeStyle = '#34d399';
    ctx.fillStyle = 'rgba(16, 185, 129, 0.2)';
    ctx.shadowColor = '#10b981';
    ctx.shadowBlur = 16;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const px = Math.cos(a) * 44;
      const py = Math.sin(a) * 44;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  if (b.activeSkill?.kind === 'dash_burst') {
    ctx.save();
    ctx.translate(b.x, b.y + 4);
    ctx.strokeStyle = b.activeSkill.accentColor;
    ctx.shadowColor = b.activeSkill.color;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 2.6;
    for (let ring = 0; ring < 4; ring++) {
      const ry = -ring * 13;
      const rx = 24 + ring * 8 + Math.sin(elapsed * 18 + ring) * 3;
      ctx.globalAlpha = 0.78 - ring * 0.14;
      ctx.beginPath();
      ctx.ellipse(0, ry, rx, rx * 0.42, 0, elapsed * 10 + ring, elapsed * 10 + ring + Math.PI * 1.45);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (b.activeSkill?.kind === 'phantom_steal') {
    ctx.save();
    ctx.globalAlpha = 0.45;
    drawTurntableFrame(ctx, sheet, b.angle - 0.55, b.x - b.vx * 0.055, b.y - b.vy * 0.055 - 4, 0.94);
    drawTurntableFrame(ctx, sheet, b.angle - 1.1, b.x - b.vx * 0.11, b.y - b.vy * 0.11 - 4, 0.94);
    ctx.restore();
  }

  ctx.save();
  ctx.translate(b.x + wobbleX, b.y + 11 + wobbleY);
  if (wobbleTilt !== 0) ctx.rotate(wobbleTilt);
  drawTurntableFrame(ctx, sheet, b.angle, 0, -16, 0.96);

  if (rpmRatio > 0.3) {
    ctx.save();
    ctx.translate(0, -17);
    ctx.scale(1, 0.62);
    ctx.globalAlpha = Math.min(0.5, (rpmRatio - 0.25) * 0.6);
    ctx.strokeStyle = b.activeSkill
      ? b.activeSkill.accentColor
      : b.stats.spin === 'right'
      ? '#7dd3fc'
      : '#d8b4fe';
    ctx.lineWidth = b.activeSkill ? 3.5 : 2.2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const tipAng = b.angle + (i * Math.PI * 2) / 3;
      const trailArc = -spinSign * (0.36 + rpmRatio * 0.38);
      ctx.beginPath();
      ctx.arc(0, 0, 29, tipAng, tipAng + trailArc, spinSign > 0);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();

  if (b.hitFlash > 0.1) {
    ctx.globalAlpha = b.hitFlash * 0.42;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(b.x, b.y - 4, 25, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // 盘内只保留通透轻柔的能量光晕，绝不遮挡陀螺与箭头（巨幅高清精灵展示于盘外左右侧翼！）
  if (b.activeSkill) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.28 + Math.sin(elapsed * 14) * 0.08;
    const auraRing = ctx.createRadialGradient(b.x, b.y, 10, b.x, b.y, 44);
    auraRing.addColorStop(0, b.activeSkill.accentColor);
    auraRing.addColorStop(0.55, b.activeSkill.color);
    auraRing.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = auraRing;
    ctx.beginPath();
    ctx.arc(b.x, b.y, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 6. 敌我差异化锁紧度条（我方亮青描边，敌方暗红描边）
  const barW = 48;
  const lockRatio = Math.max(0, b.lock / b.maxLock);
  ctx.fillStyle = 'rgba(10, 15, 28, 0.9)';
  ctx.fillRect(b.x - barW / 2 - 1, b.y + 29, barW + 2, 7);
  ctx.strokeStyle = isPlayer ? '#38bdf8' : 'rgba(251, 113, 133, 0.65)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(b.x - barW / 2 - 1, b.y + 29, barW + 2, 7);
  ctx.fillStyle = lockRatio < 0.3 ? '#f43f5e' : isPlayer ? '#38bdf8' : '#fb923c';
  ctx.fillRect(b.x - barW / 2, b.y + 30, barW * lockRatio, 5);

  // 7. 玩家头顶常驻醒目浮标（「我方 ▼」青白高亮指针，绝不跟丢自己的陀螺！）
  if (isPlayer) {
    const bob = Math.sin(elapsed * 7) * 2.6;
    const tagY = b.y - 44 + bob;
    ctx.save();
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 10;

    // 醒目胶囊牌
    const pw = 38;
    const ph = 17;
    ctx.fillStyle = '#0ea5e9';
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(b.x - pw / 2, tagY - ph - 6, pw, ph, 6);
    ctx.fill();
    ctx.stroke();

    // 向下尖三角指针
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.moveTo(b.x, tagY + 1);
    ctx.lineTo(b.x - 6, tagY - 6);
    ctx.lineTo(b.x + 6, tagY - 6);
    ctx.closePath();
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 10px "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isLaunchPhase ? '你' : '我方', b.x, tagY - 11);
    ctx.restore();
  } else {
    // 敌方只给极简暗红小标「敌」，保持主次分明
    const tagY = b.y - 40;
    ctx.save();
    ctx.fillStyle = 'rgba(159, 18, 57, 0.85)';
    ctx.strokeStyle = 'rgba(253, 164, 175, 0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(b.x - 11, tagY - 14, 22, 14, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe4e6';
    ctx.font = '800 9px "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('敌', b.x, tagY - 4);
    ctx.restore();
  }

  ctx.restore();
}

function drawTurntableFrame(
  ctx: CanvasRenderingContext2D,
  sheet: BakedTurntable,
  angleRad: number,
  cx: number,
  cy: number,
  drawScale: number
): void {
  const norm = ((angleRad % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const idx = Math.floor((norm / (Math.PI * 2)) * sheet.directions) % sheet.directions;
  const sx = idx * sheet.frameSize;
  const dw = sheet.frameSize * drawScale;
  const dh = sheet.frameSize * drawScale;

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    sheet.canvas,
    sx,
    0,
    sheet.frameSize,
    sheet.frameSize,
    cx - dw / 2,
    cy - dh / 2,
    dw,
    dh
  );
}

function drawSpiritBeast(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  skill: SpiritSkillDef,
  elapsed: number,
  scale = 1.0
): void {
  ctx.save();
  ctx.translate(x, y);
  const breathe = 1 + Math.sin(elapsed * 8) * 0.04;
  ctx.scale(scale * breathe, scale * breathe);

  ctx.save();
  ctx.rotate(elapsed * 2.0);
  ctx.strokeStyle = skill.color;
  ctx.globalAlpha = 0.52;
  ctx.lineWidth = 2.4;
  ctx.setLineDash([12, 7]);
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, Math.PI * 2);
  ctx.stroke();
  ctx.rotate(-elapsed * 3.4);
  ctx.strokeStyle = skill.accentColor;
  ctx.globalAlpha = 0.45;
  ctx.setLineDash([6, 8]);
  ctx.beginPath();
  ctx.arc(0, 0, 44, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();

  const img = getSpiritImage(skill.spritePath);
  if (img) {
    ctx.save();
    ctx.shadowColor = skill.color;
    ctx.shadowBlur = 24;
    const drawSize = 128;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.16 + Math.sin(elapsed * 12) * 0.06;
    ctx.drawImage(img, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
    ctx.restore();
  } else {
    ctx.shadowColor = skill.color;
    ctx.shadowBlur = 20;
    ctx.fillStyle = `${skill.color}cc`;
    ctx.strokeStyle = skill.accentColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 32, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  ctx.shadowColor = skill.color;
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 12px "PingFang SC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.strokeStyle = 'rgba(7, 11, 20, 0.92)';
  ctx.lineWidth = 3.8;
  ctx.strokeText(`★ ${skill.spiritName} ★`, 0, -64);
  ctx.fillText(`★ ${skill.spiritName} ★`, 0, -64);

  ctx.restore();
}

function drawLaunchOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: BattleState
): void {
  const barW = Math.min(310, width * 0.72);
  const barH = 22;
  const bx = (width - barW) / 2;
  const by = height - 80;

  ctx.save();
  ctx.fillStyle = 'rgba(10, 15, 28, 0.92)';
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(bx - 16, by - 36, barW + 32, 74, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 13px "PingFang SC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('点击盘面 或 按 [空格] 拉条发射！瞄准金色完美区', width / 2, by - 14);

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(bx, by, barW, barH);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.fillRect(bx + barW * 0.3, by, barW * 0.4, barH);
  ctx.fillStyle = '#fbbf24';
  ctx.fillRect(bx + barW * 0.415, by, barW * 0.17, barH);

  const cx = bx + state.launchCursor * barW;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(cx - 3, by - 4, 6, barH + 8);
  ctx.restore();
}

/**
 * 盘外侧翼圣兽召唤立绘（我方浮现于左侧桌面，敌方浮现于右侧桌面——高清巨幅演出且 0 遮挡陀螺盘！）
 */
function drawSideSpiritSummon(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  owner: 'player' | 'enemy',
  skill: SpiritSkillDef,
  elapsed: number,
  remainSec: number
): void {
  const cx = owner === 'player' ? 74 : width - 74;
  const cy = height * 0.5 + Math.sin(elapsed * 5.5) * 6;
  const fadeAlpha = remainSec < 0.4 ? Math.max(0, remainSec / 0.4) : 1;

  ctx.save();
  ctx.globalAlpha = fadeAlpha;

  const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, 78);
  glow.addColorStop(0, `${skill.color}66`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, 78, 0, Math.PI * 2);
  ctx.fill();

  drawSpiritBeast(ctx, cx, cy, skill, elapsed, 0.95);

  ctx.fillStyle = 'rgba(7, 11, 20, 0.86)';
  ctx.strokeStyle = skill.color;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(cx - 46, cy + 62, 92, 20, 999);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 10px "PingFang SC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`${skill.name} ${remainSec.toFixed(1)}s`, cx, cy + 75);
  ctx.restore();
}

/**
 * 顶部紧凑必杀 Cut-In 飘带（只占最顶部 54px，彻底告别遮挡中央战场！）
 */
function drawSpiritCutIn(
  ctx: CanvasRenderingContext2D,
  width: number,
  _height: number,
  cutIn: NonNullable<BattleState['cutIn']>,
  elapsed: number
): void {
  const progress = 1 - cutIn.timer / cutIn.maxTimer;
  const alpha = progress < 0.12 ? progress / 0.12 : progress > 0.78 ? (1 - progress) / 0.22 : 1;
  const slideY = progress < 0.14 ? -(1 - progress / 0.14) * 56 : 0;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(0, slideY);

  const barH = 54;
  const grad = ctx.createLinearGradient(0, 0, width, 0);
  grad.addColorStop(0, 'rgba(7, 11, 20, 0.15)');
  grad.addColorStop(0.16, `${cutIn.skill.color}ee`);
  grad.addColorStop(0.5, '#0b1224f2');
  grad.addColorStop(0.84, `${cutIn.skill.color}ee`);
  grad.addColorStop(1, 'rgba(7, 11, 20, 0.15)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, barH);

  ctx.fillStyle = cutIn.skill.accentColor;
  ctx.fillRect(0, barH - 3, width, 3);

  ctx.strokeStyle = 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 8; i++) {
    const lx = ((elapsed * 950 + i * 110) % (width + 80)) - 80;
    const ly = 8 + ((i * 17) % (barH - 14));
    ctx.beginPath();
    ctx.moveTo(lx, ly);
    ctx.lineTo(lx + 64, ly);
    ctx.stroke();
  }

  const img = getSpiritImage(cutIn.skill.spritePath);
  if (img) {
    const iconX = cutIn.owner === 'player' ? width * 0.22 : width * 0.78;
    ctx.save();
    ctx.shadowColor = cutIn.skill.color;
    ctx.shadowBlur = 12;
    ctx.drawImage(img, iconX - 24, 3, 48, 48);
    ctx.restore();
  }

  ctx.textAlign = 'center';
  ctx.font = '800 11px "PingFang SC", system-ui, sans-serif';
  ctx.fillStyle = cutIn.skill.accentColor;
  ctx.fillText(
    `${cutIn.owner === 'player' ? '我方圣兽觉醒' : '敌方圣兽觉醒'} · ${cutIn.skill.spiritName}`,
    width / 2,
    18
  );

  ctx.font = 'italic 900 21px "PingFang SC", system-ui, sans-serif';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(7, 11, 20, 0.95)';
  ctx.strokeText(`「${cutIn.skill.name}」`, width / 2, 42);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`「${cutIn.skill.name}」`, width / 2, 42);

  ctx.restore();
}

/**
 * 爆裂解体电影级慢镜头宽银幕黑边与特写标语
 */
function drawBurstSlowMoOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  slowMo: NonNullable<BattleState['burstSlowMo']>
): void {
  const progress = 1 - slowMo.timer / slowMo.maxTimer;
  const barIn = Math.min(1, progress / 0.14);
  const barH = Math.round(34 * barIn);

  ctx.save();
  ctx.fillStyle = 'rgba(4, 7, 15, 0.92)';
  ctx.fillRect(0, 0, width, barH);
  ctx.fillRect(0, height - barH, width, barH);

  if (progress < 0.12) {
    ctx.fillStyle = `rgba(255, 255, 255, ${(1 - progress / 0.12) * 0.35})`;
    ctx.fillRect(0, 0, width, height);
  }

  if (barIn > 0.6) {
    const col = slowMo.winner === 'player' ? '#fbbf24' : '#fb7185';
    ctx.fillStyle = col;
    ctx.font = 'italic 900 15px "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      slowMo.winner === 'player'
        ? '★ BURST FINISH · 破锁爆裂解体慢镜特写 ★'
        : '✖ BURST KO · 我方陀螺破锁解体 ✖',
      width / 2,
      barH - 11
    );
    ctx.fillStyle = '#94a3b8';
    ctx.font = '700 11px monospace';
    ctx.fillText('SLOW-MOTION DESTRUCTION', width / 2, height - barH + 21);
  }
  ctx.restore();
}
