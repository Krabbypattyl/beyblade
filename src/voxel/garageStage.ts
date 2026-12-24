import {
  applyOutlines,
  clamp,
  createStage,
  drawProjectedShadow,
  drawVolumeInverse,
  makeLight,
  packRgba,
  rotZXY,
  wrapAngle,
  type Volume,
} from 'ply2d';
import type { PartSlot } from '../types';

export interface GaragePartItem {
  slot: PartSlot;
  volume: Volume;
}

export interface GaragePreviewController {
  setParts(parts: GaragePartItem[], activeSlot?: PartSlot): void;
  setActiveSlot(slot: PartSlot): void;
  setGap(gapVoxels: number): void;
  setAutoSpin(radPerSec: number): void;
  destroy(): void;
}

const OUTLINE_OPTS = {
  outlineCol: packRgba(9, 13, 26, 255),
  creaseCol: packRgba(24, 34, 58, 220),
  creaseDepth: 2.2,
};

/**
 * 真正的「按 5 大零件实体分层展开」的 ply2d 改装台 3D 渲染器：
 * - 将 陀尖 / 中轴 / 重量环 / 攻击环 / 战神盖 5 个独立 Volume 绘制到同一个深度缓冲 Stage
 * - 展开间距（gap）只拉开部件与部件之间，每个零件自身 100% 完整实体不切片！
 * - 支持鼠标/触控 360° 拖拽旋转、惯性回弹、滑块控制 5 部件实体间距展开、高亮当前选中部件层
 */
export function createPartsGarageViewer(
  canvas: HTMLCanvasElement,
  initial: {
    parts: GaragePartItem[];
    activeSlot: PartSlot;
    gap: number;
    autoSpin: number;
  }
): GaragePreviewController {
  const aw = 104;
  const ah = 128;
  const scale = 3;
  const squash = 0.62;

  canvas.width = aw * scale;
  canvas.height = ah * scale;

  const stage = createStage(aw, ah);
  const offCanvas = document.createElement('canvas');
  offCanvas.width = aw;
  offCanvas.height = ah;
  const offCtx = offCanvas.getContext('2d')!;
  const offImg = offCtx.createImageData(aw, ah);
  const displayCtx = canvas.getContext('2d')!;

  let parts = initial.parts;
  let activeSlot = initial.activeSlot;
  let baseGap = initial.gap; // 0..14 voxels between adjacent parts
  let autoSpin = initial.autoSpin;

  let yaw = 0.55;
  let pitch = 0.04;
  let yawVel = 0;
  let hoverX = 0;
  let hoverY = 0;
  let hovering = false;
  let tiltPitch = 0;
  let tiltRoll = 0;

  let dragging = false;
  let pointerId = -1;
  let lastX = 0;
  let lastY = 0;
  let destroyed = false;
  let rafId = 0;
  let lastMs = 0;

  const render = () => {
    if (destroyed) return;
    stage.clear(0);

    const curGap = Math.max(0, baseGap);
    const totalPartH = parts.reduce((sum, p) => sum + p.volume.h, 0);
    const totalSpan = totalPartH + Math.max(0, parts.length - 1) * curGap;

    const M = rotZXY(yaw, pitch + tiltPitch, tiltRoll);
    const ox = aw * 0.5;
    // 居中垂直放置，让展开时上下 5 个部件都不会裁出画面
    const oy = ah * 0.5 + totalSpan * 0.44;
    const light = makeLight(
      [hovering ? -0.45 - hoverX * 0.35 : -0.45, hovering ? -0.5 - hoverY * 0.25 : -0.5, 0.8],
      squash,
      { ambient: 0.36, emissiveBoost: 1.48 }
    );

    // 1. 组装每个部件的独立 3D 变换实例（关键：每个部件拥有独立 partId，轮廓线清晰分离！）
    const instances: {
      vol: Volume;
      M: typeof M;
      bx: number;
      by: number;
      bz: number;
      partId: number;
    }[] = [];

    let zCursor = 0;
    parts.forEach((item, idx) => {
      const vol = item.volume;
      const [px, py, pz] = vol.pivot;
      // 部件局部坐标 (x - px, y - py, z - pz + zCursor) 经过旋转矩阵 M 映射到世界空间
      const lz = zCursor - pz;
      // 选中的槽位在展开状态下略微多浮起 1.2 体素，方便玩家一眼识别正在改装哪一层
      const highlightLift = curGap > 0.5 && item.slot === activeSlot ? 1.2 : 0;
      const zWorldLocal = lz + highlightLift;

      const bx = -(M[0] * px + M[1] * py) + M[2] * zWorldLocal;
      const by = -(M[3] * px + M[4] * py) + M[5] * zWorldLocal;
      const bz = -(M[6] * px + M[7] * py) + M[8] * zWorldLocal;

      instances.push({
        vol,
        M,
        bx,
        by,
        bz,
        partId: idx + 1,
      });

      zCursor += vol.h + curGap;
    });

    // 2. 投影地面柔和阴影
    if (instances.length > 0) {
      drawProjectedShadow(stage, instances, {
        originX: ox,
        originY: oy + 2,
        squash,
        nearCol: packRgba(8, 12, 24, 95),
        farCol: packRgba(8, 12, 24, 38),
      });
    }

    // 3. 逐部件光栅化进同一共享 Z-Buffer（部件之间真 3D 遮挡 + 各自保持实体不切片！）
    for (const inst of instances) {
      drawVolumeInverse(stage, inst.vol, inst, {
        originX: ox,
        originY: oy,
        squash,
        lift: 1.0,
        light,
      });
    }

    applyOutlines(stage, OUTLINE_OPTS);

    offImg.data.set(
      new Uint8ClampedArray(stage.buf32.buffer, stage.buf32.byteOffset, stage.buf32.byteLength)
    );
    offCtx.putImageData(offImg, 0, 0);
    displayCtx.clearRect(0, 0, canvas.width, canvas.height);
    displayCtx.imageSmoothingEnabled = false;
    displayCtx.drawImage(offCanvas, 0, 0, aw, ah, 0, 0, canvas.width, canvas.height);
  };

  const tick = (nowMs: number) => {
    if (destroyed) return;
    const dt = lastMs === 0 ? 1 / 60 : clamp((nowMs - lastMs) / 1000, 0.001, 0.05);
    lastMs = nowMs;

    if (!dragging) {
      if (Math.abs(yawVel) > 0.01) {
        yaw = wrapAngle(yaw + yawVel * dt);
        yawVel *= Math.exp(-5.0 * dt);
      } else {
        yawVel = 0;
        yaw = wrapAngle(yaw + autoSpin * dt);
      }
    }

    const targetTP = hovering ? -hoverY * 0.16 : 0;
    const targetTR = hovering ? hoverX * 0.16 : 0;
    const k = 1 - Math.exp(-10 * dt);
    tiltPitch += (targetTP - tiltPitch) * k;
    tiltRoll += (targetTR - tiltRoll) * k;

    render();
    rafId = requestAnimationFrame(tick);
  };

  const onDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    dragging = true;
    pointerId = e.pointerId;
    lastX = e.clientX;
    lastY = e.clientY;
    yawVel = 0;
    canvas.setPointerCapture?.(pointerId);
  };

  const onMove = (e: PointerEvent) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      hoverX = clamp(((e.clientX - rect.left) / rect.width) * 2 - 1, -1, 1);
      hoverY = clamp(((e.clientY - rect.top) / rect.height) * 2 - 1, -1, 1);
      hovering = true;
    }
    if (dragging && e.pointerId === pointerId) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      const dYaw = dx * 0.013;
      yaw = wrapAngle(yaw + dYaw);
      yawVel = clamp(dYaw * 46, -12, 12);
      pitch = clamp(pitch + dy * 0.006, -0.45, 0.45);
    }
  };

  const onUp = (e: PointerEvent) => {
    if (dragging && e.pointerId === pointerId) {
      dragging = false;
      canvas.releasePointerCapture?.(pointerId);
    }
  };

  const onLeave = () => {
    hovering = false;
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('pointerleave', onLeave);

  rafId = requestAnimationFrame(tick);

  return {
    setParts(nextParts, nextActiveSlot) {
      parts = nextParts;
      if (nextActiveSlot) activeSlot = nextActiveSlot;
    },
    setActiveSlot(slot) {
      activeSlot = slot;
    },
    setGap(gapVoxels) {
      baseGap = clamp(gapVoxels, 0, 14);
    },
    setAutoSpin(radPerSec) {
      autoSpin = radPerSec;
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(rafId);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      canvas.removeEventListener('pointerleave', onLeave);
    },
  };
}
