import {
  MAT_CHROME,
  MAT_GLASS,
  MAT_MATTE,
  MAT_SATIN,
  applyOutlines,
  createStage,
  createVolume,
  decodeStripVolume,
  drawVolumeInverse,
  makeLight,
  packRgba,
  rotZXY,
  type Color3,
  type MaterialId,
  type Volume,
} from 'ply2d';
import { decodePng } from 'ply2d/importers/png';
import { parseVox } from 'ply2d/importers/vox';
import { PART_BY_ID, STARTER_PART_IDS } from '../data/parts';
import type { CustomStickerData, PartDef, PartSlot } from '../types';
import { hexToRgbTuple } from './sticker';

const STACK_ORDER: PartSlot[] = ['tip', 'shaft', 'weightRing', 'attackRing', 'core'];
const DEFAULT_GRID = 56;

const partVolumeCache = new Map<string, Volume>();
const partLoadPromises = new Map<string, Promise<Volume>>();
const partThumbCache = new Map<string, string>();
const turntableCache = new Map<string, BakedTurntable>();

export interface BakedTurntable {
  canvas: HTMLCanvasElement;
  frameSize: number;
  directions: number;
}

const OUTLINE_OPTS = {
  outlineCol: packRgba(9, 13, 26, 255),
  creaseCol: packRgba(24, 34, 58, 220),
  creaseDepth: 2.2,
};

/**
 * 尝试按优先级加载零件体素：
 * 1. MagicaVoxel .vox (public/parts/*.vox)
 * 2. 水平 PNG 切片条 (public/parts/*.png)
 * 3. 内置 56×56 精雕多材质体素回退（金属刃口、发光晶核、圣兽像素纹章、3D倒角）
 */
export async function loadPartVolume(partId: string): Promise<Volume> {
  const cached = partVolumeCache.get(partId);
  if (cached) return cached;

  const inflight = partLoadPromises.get(partId);
  if (inflight) return inflight;

  const part = PART_BY_ID[partId];
  const promise = (async (): Promise<Volume> => {
    if (!part) {
      return buildProceduralPartVolume(PART_BY_ID[STARTER_PART_IDS.core]);
    }

    // 1. 尝试加载 .vox
    if (part.asset.voxPath) {
      try {
        const res = await fetch(part.asset.voxPath);
        if (res.ok) {
          const ct = res.headers.get('content-type') ?? '';
          if (!ct.includes('text/html')) {
            const buf = await res.arrayBuffer();
            const bytes = new Uint8Array(buf);
            if (bytes.length > 8 && bytes[0] === 0x56 && bytes[1] === 0x4f && bytes[2] === 0x58) {
              const vol = parseVox(bytes, { name: part.id, normals: true });
              partVolumeCache.set(partId, vol);
              return vol;
            }
          }
        }
      } catch {
        // Fallback silently
      }
    }

    // 2. 尝试加载水平 PNG 切片条
    if (part.asset.slicePath) {
      try {
        const res = await fetch(part.asset.slicePath);
        if (res.ok) {
          const ct = res.headers.get('content-type') ?? '';
          if (!ct.includes('text/html')) {
            const bytes = new Uint8Array(await res.arrayBuffer());
            const img = await decodePng(bytes);
            const fw = part.asset.sliceFrameWidth ?? img.height;
            const fh = part.asset.sliceFrameHeight ?? img.height;
            const layers = Math.max(1, Math.floor(img.width / fw));
            const vol = decodeStripVolume(img, {
              name: part.id,
              w: fw,
              l: fh,
              h: layers,
            });
            partVolumeCache.set(partId, vol);
            return vol;
          }
        }
      } catch {
        // Fallback silently
      }
    }

    const vol = buildProceduralPartVolume(part);
    partVolumeCache.set(partId, vol);
    return vol;
  })();

  partLoadPromises.set(partId, promise);
  return promise;
}

export async function overridePartVolumeFromFile(partId: string, file: File): Promise<Volume> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let vol: Volume;
  if (file.name.toLowerCase().endsWith('.vox')) {
    vol = parseVox(bytes, { name: partId, normals: true });
  } else {
    const img = await decodePng(bytes);
    const fw = img.height;
    const layers = Math.max(1, Math.floor(img.width / fw));
    vol = decodeStripVolume(img, { name: partId, w: fw, l: fw, h: layers });
  }
  partVolumeCache.set(partId, vol);
  partThumbCache.delete(partId);
  for (const key of turntableCache.keys()) {
    if (key.includes(partId)) turntableCache.delete(key);
  }
  return vol;
}

export async function loadPartVolumesForBey(
  partIds: Record<PartSlot, string>,
  customSticker: CustomStickerData | null = null
): Promise<{ slot: PartSlot; volume: Volume }[]> {
  const vols = await Promise.all(
    STACK_ORDER.map(async (slot) => {
      const baseVol = await loadPartVolume(partIds[slot]);
      if (slot === 'core' && customSticker && customSticker.size > 0 && customSticker.pixels.length > 0) {
        return stampStickerOnCoreVolume(baseVol, customSticker);
      }
      return baseVol;
    })
  );
  return STACK_ORDER.map((slot, i) => ({ slot, volume: vols[i] }));
}

function stampStickerOnCoreVolume(baseVol: Volume, customSticker: CustomStickerData): Volume {
  const w = baseVol.w;
  const l = baseVol.l;
  const h = baseVol.h;
  const builder = createVolume(w, l, h);
  const { occ, rgb, mat, emi } = baseVol;

  for (let z = 0; z < h; z++) {
    for (let y = 0; y < l; y++) {
      for (let x = 0; x < w; x++) {
        const idx = z * w * l + y * w + x;
        if (!occ[idx]) continue;
        builder.set(
          x,
          y,
          z,
          [rgb[idx * 3], rgb[idx * 3 + 1], rgb[idx * 3 + 2]],
          (mat[idx] ?? MAT_SATIN) as MaterialId,
          Boolean(emi[idx])
        );
      }
    }
  }

  const topZ = h - 1;
  const cx = (w - 1) / 2;
  const cy = (l - 1) / 2;
  const stampSize = Math.min(19, Math.max(15, customSticker.size));
  const half = (stampSize - 1) / 2;
  const maxR = half + 0.6;

  for (let sy = 0; sy < stampSize; sy++) {
    for (let sx = 0; sx < stampSize; sx++) {
      const dx = sx - half;
      const dy = sy - half;
      if (Math.hypot(dx, dy) > maxR) continue;
      const srcX = Math.min(customSticker.size - 1, Math.floor((sx / stampSize) * customSticker.size));
      const srcY = Math.min(customSticker.size - 1, Math.floor((sy / stampSize) * customSticker.size));
      const hex = customSticker.pixels[srcY * customSticker.size + srcX];
      const vx = Math.round(cx + dx);
      const vy = Math.round(cy + dy);
      if (hex) {
        const rgbTuple = hexToRgbTuple(hex);
        if (rgbTuple) {
          const bright = rgbTuple[0] + rgbTuple[1] + rgbTuple[2] > 560;
          builder.set(vx, vy, topZ, rgbTuple, MAT_SATIN, bright);
          if (topZ > 0) builder.set(vx, vy, topZ - 1, rgbTuple, MAT_SATIN, false);
        }
      } else {
        builder.set(vx, vy, topZ, OBSIDIAN, MAT_MATTE, false);
      }
    }
  }

  return builder.build({
    normals: true,
    name: `${baseVol.name}_sticker`,
    pivot: [(w - 1) * 0.5, (l - 1) * 0.5, 0],
  });
}

export async function composeBeyVolume(
  partIds: Record<PartSlot, string>,
  layerGap = 0,
  customSticker: CustomStickerData | null = null
): Promise<Volume> {
  const parts = await loadPartVolumesForBey(partIds, customSticker);
  return mergeStackedVolumes(
    parts.map((p) => p.volume),
    layerGap,
    null
  );
}

export function mergeStackedVolumes(
  vols: Volume[],
  layerGap = 0,
  customSticker: CustomStickerData | null = null
): Volume {
  const maxW = Math.max(DEFAULT_GRID, ...vols.map((v) => v.w));
  const maxL = Math.max(DEFAULT_GRID, ...vols.map((v) => v.l));
  const totalH =
    vols.reduce((sum, v) => sum + v.h, 0) + Math.max(0, vols.length - 1) * layerGap;

  const builder = createVolume(maxW, maxL, totalH);
  let zCursor = 0;

  for (const v of vols) {
    const ox = Math.floor((maxW - v.w) / 2);
    const oy = Math.floor((maxL - v.l) / 2);
    const occ = v.occ;
    const rgb = v.rgb;
    const mat = v.mat;
    const emi = v.emi;

    for (let z = 0; z < v.h; z++) {
      for (let y = 0; y < v.l; y++) {
        for (let x = 0; x < v.w; x++) {
          const idx = z * v.w * v.l + y * v.w + x;
          if (!occ[idx]) continue;
          const color: Color3 = [rgb[idx * 3], rgb[idx * 3 + 1], rgb[idx * 3 + 2]];
          const material = (mat[idx] ?? MAT_SATIN) as MaterialId;
          const emissive = Boolean(emi[idx]);
          builder.set(x + ox, y + oy, z + zCursor, color, material, emissive);
        }
      }
    }
    zCursor += v.h + layerGap;
  }

  // 如果玩家启用了自定义贴纸，直接将贴纸像素精印在战神盖最顶 2 层圆盘表面！
  if (customSticker && customSticker.size > 0 && customSticker.pixels.length > 0) {
    const topZ = totalH - 1;
    const cx = (maxW - 1) / 2;
    const cy = (maxL - 1) / 2;
    const stampSize = Math.min(19, Math.max(15, customSticker.size));
    const half = (stampSize - 1) / 2;
    const maxR = half + 0.6;

    for (let sy = 0; sy < stampSize; sy++) {
      for (let sx = 0; sx < stampSize; sx++) {
        const dx = sx - half;
        const dy = sy - half;
        if (Math.hypot(dx, dy) > maxR) continue;

        const srcX = Math.min(
          customSticker.size - 1,
          Math.floor((sx / stampSize) * customSticker.size)
        );
        const srcY = Math.min(
          customSticker.size - 1,
          Math.floor((sy / stampSize) * customSticker.size)
        );
        const hex = customSticker.pixels[srcY * customSticker.size + srcX];
        const vx = Math.round(cx + dx);
        const vy = Math.round(cy + dy);

        // 先铺深色战神盖衬底再覆盖贴纸颜色，避免与原纹章重影
        if (hex) {
          const rgbTuple = hexToRgbTuple(hex);
          if (rgbTuple) {
            const bright = rgbTuple[0] + rgbTuple[1] + rgbTuple[2] > 560;
            builder.set(vx, vy, topZ, rgbTuple, MAT_SATIN, bright);
            if (topZ > 0) builder.set(vx, vy, topZ - 1, rgbTuple, MAT_SATIN, false);
          }
        } else {
          builder.set(vx, vy, topZ, OBSIDIAN, MAT_MATTE, false);
        }
      }
    }
  }

  return builder.build({
    normals: true,
    name: 'composed_bey',
    pivot: [(maxW - 1) * 0.5, (maxL - 1) * 0.5, 0],
  });
}

/**
 * 预烘焙 64 方向 96×96 高清旋转精灵表（Turntable Cache，自动包含自定义贴纸！）
 */
export async function getBakedBeyTurntable(
  partIds: Record<PartSlot, string>,
  directions = 64,
  frameSize = 96,
  customSticker: CustomStickerData | null = null
): Promise<BakedTurntable> {
  const stickerKey = customSticker ? `stk:${customSticker.id}:${customSticker.pixels.join('').length}` : 'stk:none';
  const cacheKey = `${STACK_ORDER.map((s) => partIds[s]).join('|')}|${stickerKey}@${directions}x${frameSize}`;
  const existing = turntableCache.get(cacheKey);
  if (existing) return existing;

  const vol = await composeBeyVolume(partIds, 0, customSticker);
  const baked = bakeVolumeTurntable(vol, directions, frameSize, 0.62);
  turntableCache.set(cacheKey, baked);
  return baked;
}

export async function getBakedPartTurntable(
  partId: string,
  directions = 20,
  frameSize = 76
): Promise<BakedTurntable> {
  const cacheKey = `part:${partId}@${directions}x${frameSize}`;
  const existing = turntableCache.get(cacheKey);
  if (existing) return existing;

  const vol = await loadPartVolume(partId);
  const baked = bakeVolumeTurntable(vol, directions, frameSize, 0.62);
  turntableCache.set(cacheKey, baked);
  return baked;
}

export function bakeVolumeTurntable(
  vol: Volume,
  directions = 64,
  frameSize = 96,
  squash = 0.62
): BakedTurntable {
  const stage = createStage(frameSize, frameSize);
  const light = makeLight([-0.44, -0.5, 0.78], squash, { ambient: 0.34, emissiveBoost: 1.5 });
  const outW = frameSize * directions;
  const data = new Uint8ClampedArray(outW * frameSize * 4);
  const out32 = new Uint32Array(data.buffer);
  const ox = frameSize * 0.5;
  const oy = frameSize * 0.5 + vol.h * 0.33;
  const [px, py, pz] = vol.pivot;

  for (let d = 0; d < directions; d++) {
    const yaw = (d * Math.PI * 2) / directions;
    const M = rotZXY(yaw, 0, 0);
    const bx = -(M[0] * px + M[1] * py + M[2] * pz);
    const by = -(M[3] * px + M[4] * py + M[5] * pz);
    const bz = -(M[6] * px + M[7] * py + M[8] * pz);

    stage.clear(0);
    drawVolumeInverse(
      stage,
      vol,
      { M, bx, by, bz, partId: 1 },
      { originX: ox, originY: oy, squash, lift: 1.0, light }
    );
    applyOutlines(stage, OUTLINE_OPTS);

    const xOff = d * frameSize;
    for (let y = 0; y < frameSize; y++) {
      out32.set(stage.buf32.subarray(y * frameSize, (y + 1) * frameSize), y * outW + xOff);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = frameSize;
  const ctx = canvas.getContext('2d')!;
  const imgData = new ImageData(data, outW, frameSize);
  ctx.putImageData(imgData, 0, 0);

  return { canvas, frameSize, directions };
}

export async function getPartThumbnailUrl(partId: string): Promise<string> {
  const cached = partThumbCache.get(partId);
  if (cached) return cached;

  const baked = await getBakedPartTurntable(partId, 1, 76);
  const url = baked.canvas.toDataURL('image/png');
  partThumbCache.set(partId, url);
  return url;
}

// =========================================================================
// 56×56 精雕体素零件库：手绘圣兽像素纹章 + 3D倒角立体刃面 + 金属铆钉 + 水晶发光槽
// =========================================================================

const OBSIDIAN: Color3 = [22, 30, 48];
const GUNMETAL: Color3 = [66, 79, 102];
const CHROME_SILVER: Color3 = [226, 236, 248];
const GOLD_TRIM: Color3 = [250, 204, 21];

function shade(c: Color3, k: number): Color3 {
  return [
    Math.min(255, Math.max(0, Math.round(c[0] * k))),
    Math.min(255, Math.max(0, Math.round(c[1] * k))),
    Math.min(255, Math.max(0, Math.round(c[2] * k))),
  ];
}

// 15×15 手绘圣兽战神盖纹章像素图（. = 透明底, 1 = 主色, 2 = 高光/羽翼, 3 = 发光圣兽眼/晶核, M = 镀铬银）
const EMBLEMS: Record<string, string[]> = {
  core_wing: [
    '......MMM......',
    '....MM232MM....',
    '..MM2233322MM..',
    '.M22211311222M.',
    'M2211123211122M',
    'M2112233322112M',
    '.M12231313221M.',
    '..M231131132M..',
    '...M1123211M...',
    '....M22322M....',
    '....M12321M....',
    '.....M232M.....',
    '.....M131M.....',
    '......M3M......',
    '.......M.......',
  ],
  core_shield: [
    '....MMMMMMM....',
    '..MM1122211MM..',
    '.M11223332211M.',
    '.M12233333221M.',
    'M1233211123321M',
    'M2232133312322M',
    'M2331333331332M',
    'M2331333331332M',
    'M2232133312322M',
    'M1233211123321M',
    '.M12233333221M.',
    '.M11223332211M.',
    '..MM1122211MM..',
    '....MMMMMMM....',
    '...............',
  ],
  core_crest: [
    '..M.........M..',
    '.M2M.......M2M.',
    '.M22MM...MM22M.',
    '..M212MMM212M..',
    '..M111222111M..',
    '.M12331213321M.',
    '.M13331213331M.',
    '.M12331213321M.',
    '..M1111M1111M..',
    '..M211MMM112M..',
    '...M211M112M...',
    '....M21112M....',
    '.....M222M.....',
    '......MMM......',
    '...............',
  ],
  core_crown: [
    'M......3......M',
    'M2....232....2M',
    'M22..22322..22M',
    '.M22212321222M.',
    '.M12223332221M.',
    '..M213333312M..',
    '..M233131332M..',
    '.M22313331322M.',
    '.M12331313321M.',
    '..M213333312M..',
    '..M122232221M..',
    '...M2212122M...',
    '....MM222MM....',
    '......MMM......',
    '...............',
  ],
  core_hex: [
    '......MMM......',
    '.....M232M.....',
    '....M22322M....',
    '...M1233321M...',
    '..M123232321M..',
    '.M22321312322M.',
    'M2333333333332M',
    '.M22321312322M.',
    '..M123232321M..',
    '...M1233321M...',
    '....M22322M....',
    '.....M232M.....',
    '......MMM......',
    '...............',
    '...............',
  ],
  core_phoenix: [
    '......333......',
    '....3323233....',
    '..32221312223..',
    '.3221123211223.',
    '321122333221123',
    '.M12233333221M.',
    '..M233131332M..',
    '..M123333321M..',
    '...M2233322M...',
    '....M12321M....',
    '...M2213122M...',
    '..M22..3..22M..',
    '..M....3....M..',
    '...............',
    '...............',
  ],
  core_volt: [
    '........MM3....',
    '.......M23M....',
    '......M233M....',
    '.....M233M.....',
    '....M233M......',
    '...M2333333M...',
    '..M23333332M...',
    '...MMMM233M....',
    '......M233M....',
    '.....M233M.....',
    '....M233M......',
    '...M232M.......',
    '...M3MM........',
    '...............',
    '...............',
  ],
  core_frost: [
    '.......3.......',
    '.....M232M.....',
    '..M..M232M..M..',
    '..M2M.232.M2M..',
    '...M2233322M...',
    '.MM223333322MM.',
    '323333333333323',
    '.MM223333322MM.',
    '...M2233322M...',
    '..M2M.232.M2M..',
    '..M..M232M..M..',
    '.....M232M.....',
    '.......3.......',
    '...............',
    '...............',
  ],
};

function buildProceduralPartVolume(part: PartDef): Volume {
  const w = DEFAULT_GRID;
  const l = DEFAULT_GRID;
  const h = Math.max(5, Math.round(part.layerHeight * 1.9));
  const cx = (w - 1) / 2;
  const cy = (l - 1) / 2;
  const [c1, c2, c3] = [
    part.asset.primaryColor,
    part.asset.secondaryColor,
    part.asset.accentColor,
  ];
  const cDeep = shade(c1, 0.55);
  const cLight = shade(c2, 1.15);
  const shape = part.asset.proceduralShape;
  const b = createVolume(w, l, h);

  const forEachCell = (
    fn: (x: number, y: number, z: number, dx: number, dy: number, r: number, ang: number) => void
  ) => {
    for (let z = 0; z < h; z++) {
      for (let y = 0; y < l; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const r = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          fn(x, y, z, dx, dy, r, ang);
        }
      }
    }
  };

  // ==================== 1. 陀尖 (TIP, Z≈6) ====================
  if (part.slot === 'tip') {
    forEachCell((x, y, z, _dx, _dy, r, ang) => {
      const t = h > 1 ? z / (h - 1) : 1;
      if (shape === 'tip_flat') {
        const teeth = z <= 2 ? Math.max(0, Math.cos(ang * 8)) * 1.8 : 0;
        const rad = 5.4 + t * 6.0 + teeth;
        if (r <= rad) {
          const isClutch = z === h - 1 && r > 7.8;
          const isRubberBase = z <= 1 && r <= 6.2;
          b.set(
            x,
            y,
            z,
            isRubberBase ? c3 : isClutch ? CHROME_SILVER : r > rad - 1.5 ? c2 : c1,
            isClutch ? MAT_CHROME : isRubberBase ? MAT_MATTE : MAT_SATIN,
            z === 0 && r > 4.6
          );
        }
      } else if (shape === 'tip_ball') {
        const sphereR = Math.sin(0.32 + t * 1.18) * 10.6;
        const collar = z >= h - 2 && r <= 12.2;
        if (r <= sphereR || collar) {
          const isSteelBall = z <= 2;
          const groove = z === h - 1 && Math.cos(ang * 6) > 0.6 && r > 9.5;
          b.set(
            x,
            y,
            z,
            isSteelBall ? CHROME_SILVER : groove ? c3 : collar ? c2 : c1,
            isSteelBall ? MAT_CHROME : MAT_SATIN,
            groove
          );
        }
      } else if (shape === 'tip_needle') {
        const rad = z === 0 ? 1.7 : 2.1 + Math.pow(t, 1.15) * 9.5;
        if (r <= rad) {
          const isNeedle = z <= 1;
          const fin = Math.cos(ang * 4) > 0.72 && r > rad - 1.8 && z >= 2;
          b.set(
            x,
            y,
            z,
            isNeedle ? CHROME_SILVER : fin ? c3 : r > rad - 1.4 ? c2 : c1,
            isNeedle ? MAT_CHROME : MAT_SATIN,
            isNeedle || fin
          );
        }
      } else if (shape === 'tip_vulcan') {
        const spikes = Math.pow(Math.max(0, Math.cos(ang * 6)), 1.6) * (z <= 2 ? 3.2 : 2.0);
        const rad = 5.6 + t * 6.0 + spikes;
        if (r <= rad) {
          const lavaTip = z <= 1 && r > 5.0;
          b.set(
            x,
            y,
            z,
            lavaTip ? c3 : z === h - 1 && r > 8.2 ? CHROME_SILVER : r > rad - 1.5 ? c2 : c1,
            z === h - 1 && r > 8.2 ? MAT_CHROME : MAT_SATIN,
            lavaTip
          );
        }
      } else if (shape === 'tip_orbit') {
        const cup = z >= 1 && z <= 3 && r >= 7.5 && r <= 12.6;
        const centerBall = r <= 5.2 + t * 4.0;
        if (cup || centerBall) {
          const isOrb = z <= 2 && r <= 5.0;
          const rim = cup && r > 11.0;
          b.set(
            x,
            y,
            z,
            isOrb ? c3 : rim ? GOLD_TRIM : cup ? c2 : c1,
            rim ? MAT_CHROME : isOrb ? MAT_GLASS : MAT_SATIN,
            isOrb || (rim && z === 2)
          );
        }
      } else if (shape === 'tip_skate') {
        const disc = z <= 2 ? 8.2 + z * 1.1 : 6.0 + t * 6.0;
        if (r <= disc) {
          const edge = z <= 1 && r > 6.8;
          b.set(
            x,
            y,
            z,
            edge ? c3 : z === 0 ? CHROME_SILVER : r > disc - 1.6 ? c2 : c1,
            z === 0 ? MAT_CHROME : MAT_SATIN,
            edge
          );
        }
      } else if (shape === 'tip_rubber') {
        const ribs = Math.cos(ang * 10) * 0.9;
        const rad = 5.0 + t * 5.8 + ribs;
        if (r <= rad) {
          const rubberGrip = z <= 2;
          b.set(
            x,
            y,
            z,
            rubberGrip ? c1 : z === h - 1 ? CHROME_SILVER : c2,
            rubberGrip ? MAT_MATTE : MAT_CHROME,
            false
          );
        }
      } else {
        const rad = 3.1 + t * 7.8;
        if (r <= rad) {
          const ring = z === Math.floor(h / 2) && r > rad - 1.6;
          b.set(x, y, z, z === 0 ? CHROME_SILVER : ring ? c3 : c1, z === 0 ? MAT_CHROME : MAT_SATIN, ring);
        }
      }
    });
    return b.build({ normals: true, name: part.id });
  }

  // ==================== 2. 中轴 (SHAFT, Z≈6~7) ====================
  if (part.slot === 'shaft') {
    forEachCell((x, y, z, dx, dy, r, ang) => {
      const isCollar = (z === 0 || z === h - 1) && r <= 12.6;
      if (shape === 'shaft_spring') {
        const isAxis = r <= 6.2;
        const coil = z > 0 && z < h - 1 && z % 2 === 1 && r >= 7.2 && r <= 12.2;
        const innerGlow = z > 0 && z < h - 1 && r >= 5.2 && r <= 6.5;
        if (isAxis || coil || isCollar) {
          b.set(
            x,
            y,
            z,
            coil ? GOLD_TRIM : innerGlow ? c3 : isCollar && r > 8.5 ? c1 : OBSIDIAN,
            coil ? MAT_CHROME : MAT_SATIN,
            innerGlow
          );
        }
      } else if (shape === 'shaft_bearing') {
        const isAxis = r <= 5.8;
        const cage = (z === 0 || z === h - 1) && r >= 9.4 && r <= 12.8;
        const ballAng = ((ang % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3) - Math.PI / 6;
        const isBall = r >= 6.4 && r <= 10.6 && Math.abs(ballAng) < 0.25 && z >= 1 && z <= h - 2;
        if (isAxis || cage || isBall) {
          b.set(
            x,
            y,
            z,
            isBall ? c3 : cage ? CHROME_SILVER : c1,
            isBall || cage ? MAT_CHROME : MAT_SATIN,
            isBall
          );
        }
      } else if (shape === 'shaft_low') {
        const wing = Math.pow(Math.abs(Math.cos(ang * 2)), 1.8) * 7.5;
        if (r <= 7.2 + wing) {
          const edge = r > 11.2;
          b.set(
            x,
            y,
            z,
            edge ? c3 : r > 7.4 ? c2 : OBSIDIAN,
            edge ? MAT_CHROME : MAT_SATIN,
            edge && z >= h - 2
          );
        }
      } else if (shape === 'shaft_blaze') {
        const vents = Math.pow(Math.max(0, Math.cos(ang * 4)), 1.6) * 5.8;
        if (r <= 7.8 + vents) {
          const jet = r > 10.6 && z >= 1 && z <= h - 2;
          b.set(x, y, z, jet ? c3 : r > 8.0 ? c2 : c1, r > 11.4 ? MAT_CHROME : MAT_SATIN, jet);
        }
      } else if (shape === 'shaft_gyro') {
        const isAxis = r <= 5.2;
        const gimbal = r >= 9.0 && r <= 12.6 && Math.abs(z - Math.floor(h / 2)) <= 1;
        const pillar = Math.abs(Math.cos(ang * 2)) > 0.86 && r >= 5.2 && r <= 12.6;
        if (isAxis || gimbal || pillar || isCollar) {
          b.set(
            x,
            y,
            z,
            gimbal ? GOLD_TRIM : pillar ? c2 : isAxis ? c3 : OBSIDIAN,
            gimbal ? MAT_CHROME : MAT_SATIN,
            isAxis && z === Math.floor(h / 2)
          );
        }
      } else if (shape === 'shaft_pulse') {
        const ringBand = (z === 1 || z === Math.floor(h / 2) || z === h - 2) && r <= 12.4;
        if (r <= 6.8 || ringBand) {
          const glow = ringBand && r > 9.8;
          b.set(x, y, z, glow ? c2 : ringBand ? c1 : OBSIDIAN, glow ? MAT_GLASS : MAT_SATIN, glow);
        }
      } else if (shape === 'shaft_hydraulic') {
        const piston = Math.abs(Math.sin(ang * 3)) < 0.25 && r >= 6.0 && r <= 11.8;
        if (r <= 6.4 || piston || isCollar) {
          b.set(
            x,
            y,
            z,
            piston ? CHROME_SILVER : isCollar ? c1 : c2,
            piston ? MAT_CHROME : MAT_SATIN,
            false
          );
        }
      } else {
        const fin = (Math.abs(dx) <= 2.4 || Math.abs(dy) <= 2.4) && r <= 12.2;
        if (r <= 7.2 || fin || isCollar) {
          const bolt = isCollar && Math.cos(ang * 4) > 0.85 && r > 9.4;
          b.set(
            x,
            y,
            z,
            bolt ? CHROME_SILVER : fin && r > 7.2 ? c2 : r <= 5.2 ? OBSIDIAN : c1,
            bolt ? MAT_CHROME : MAT_SATIN,
            false
          );
        }
      }
    });
    return b.build({ normals: true, name: part.id });
  }

  // ==================== 3. 重量/防御环 (WEIGHT RING, Z≈6) ====================
  if (part.slot === 'weightRing') {
    forEachCell((x, y, z, _dx, _dy, r, ang) => {
      const bevelInset = z === 0 || z === h - 1 ? 1.1 : 0;
      const innerRing = r >= 5.2 && r <= 7.8;
      const spoke = Math.abs(Math.sin(ang * 2)) < 0.2 && r >= 5.2 && r <= 15.2;

      if (shape === 'weight_heavy') {
        const armor = Math.cos(ang * 8) * 1.4;
        const outer = r >= 13.8 && r <= 22.4 - bevelInset + armor;
        if (innerRing || spoke || outer) {
          const energyChannel = outer && z >= 2 && z <= h - 3 && r > 20.0;
          const rivet = outer && z === h - 1 && Math.cos(ang * 8) > 0.9 && r > 16.5 && r < 19.8;
          b.set(
            x,
            y,
            z,
            energyChannel ? c2 : rivet ? GOLD_TRIM : outer ? CHROME_SILVER : GUNMETAL,
            MAT_CHROME,
            energyChannel
          );
        }
      } else if (shape === 'weight_twin') {
        const hammer = Math.pow(Math.max(0, Math.cos(ang * 2)), 1.4) * 6.5;
        const outer = r >= 12.6 && r <= 17.6 - bevelInset + hammer;
        if (innerRing || spoke || outer) {
          const head = outer && r > 19.2;
          const stripe = outer && z === Math.floor(h / 2) && r > 18.0;
          b.set(
            x,
            y,
            z,
            stripe ? c3 : head ? GOLD_TRIM : outer ? c2 : GUNMETAL,
            MAT_CHROME,
            stripe
          );
        }
      } else if (shape === 'weight_wing') {
        const wing = Math.sin(ang * 4 + r * 0.11) * 4.2;
        const outer = r >= 13.6 && r <= 19.2 - bevelInset + wing;
        if (innerRing || spoke || outer) {
          const tip = outer && r > 20.6;
          b.set(x, y, z, tip ? c3 : outer ? CHROME_SILVER : c1, MAT_CHROME, tip);
        }
      } else if (shape === 'weight_turbine') {
        const blade = Math.sin(ang * 6 + r * 0.16) * 3.8;
        const outer = r >= 12.6 && r <= 19.6 - bevelInset + blade;
        if (innerRing || spoke || outer) {
          const tip = outer && r > 21.0;
          b.set(x, y, z, tip ? c3 : outer ? c2 : CHROME_SILVER, MAT_CHROME, tip);
        }
      } else if (shape === 'weight_coil') {
        const coil = r >= 13.4 && r <= 20.6 - bevelInset;
        const slot = Math.cos(ang * 10) > 0.72 && r > 15.2 && r < 18.8;
        if (innerRing || spoke || (coil && !slot)) {
          const spark = coil && z === Math.floor(h / 2) && r > 18.8;
          b.set(x, y, z, spark ? c2 : coil ? c1 : GUNMETAL, MAT_CHROME, spark);
        }
      } else if (shape === 'weight_singularity') {
        const wave = Math.cos(ang * 4 - r * 0.12) * 2.6;
        const outer = r >= 13.0 && r <= 21.4 - bevelInset + wave;
        if (innerRing || spoke || outer) {
          const orb = outer && z === Math.floor(h / 2) && r > 19.8;
          b.set(x, y, z, orb ? c3 : outer && r > 17.5 ? GOLD_TRIM : c1, MAT_CHROME, orb);
        }
      } else if (shape === 'weight_flywheel') {
        const spoke6 = Math.abs(Math.sin(ang * 3)) < 0.22 && r >= 5.2 && r <= 16.0;
        const rim = r >= 15.0 && r <= 21.6 - bevelInset;
        if (innerRing || spoke6 || rim) {
          b.set(x, y, z, rim && r > 19.6 ? c2 : rim ? c1 : GUNMETAL, MAT_CHROME, false);
        }
      } else {
        const vent = Math.abs(Math.cos(ang * 4)) > 0.68 && r > 10.4 && r < 15.6;
        const outer = r >= 5.2 && r <= 19.8 - bevelInset && !vent;
        if (outer) {
          const rim = r > 17.2;
          const trim = z === Math.floor(h / 2) && r > 18.2 && Math.cos(ang * 8) > 0.5;
          b.set(x, y, z, trim ? GOLD_TRIM : rim ? CHROME_SILVER : GUNMETAL, MAT_CHROME, false);
        }
      }
    });
    return b.build({ normals: true, name: part.id });
  }

  // ==================== 4. 攻击环 (ATTACK RING, Z≈8~10) ====================
  if (part.slot === 'attackRing') {
    forEachCell((x, y, z, _dx, _dy, r, ang) => {
      const tZ = h > 1 ? z / (h - 1) : 0.5;
      // 3D 上下斜切倒角：中层最宽、顶底略收，呈现真实立体金属战环轮廓！
      const bevel = (z === 0 ? 1.5 : z === h - 1 ? 1.2 : 0);
      const isTopRim = z >= h - 2;
      const isMidBand = z >= 2 && z <= h - 3;
      const coreMount = r >= 7.2 && r <= 11.4;

      if (shape === 'ring_triblade') {
        // 飓风三镰刃：3 把多层渐变立体镰刀 + 铬银利刃 + 水晶风槽 + 金色导风脊！
        const sec = ((ang * 3 + r * 0.145) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const sweep = sec < 3.7 ? 10.8 * Math.pow(1 - sec / 3.7, 0.72) : -1.5;
        const maxR = 17.2 + sweep - bevel;
        const vent = sec > 1.1 && sec < 2.4 && r > 12.2 && r < 17.6 && z >= 1;
        if ((r >= 7.2 && r <= maxR && !vent) || coreMount) {
          const chromeBlade = sec < 0.72 && r > 15.0;
          const crystalVein = isTopRim && sec >= 0.72 && sec < 1.25 && r > 13.0 && r < maxR - 1.5;
          const upperCrest = isTopRim && sec < 2.2 && r > 14.5;
          const rivet = z === h - 1 && Math.abs(sec - 2.9) < 0.25 && r > 12.0 && r < 14.2;
          b.set(
            x,
            y,
            z,
            rivet
              ? GOLD_TRIM
              : crystalVein
              ? c3
              : chromeBlade
              ? CHROME_SILVER
              : upperCrest
              ? cLight
              : r < 11.4
              ? OBSIDIAN
              : tZ > 0.5
              ? c2
              : c1,
            chromeBlade || rivet ? MAT_CHROME : crystalVein ? MAT_GLASS : MAT_SATIN,
            crystalVein || (chromeBlade && r > 23.0)
          );
        }
      } else if (shape === 'ring_fortress') {
        // 磐石圆盾环：6 面立体堡垒护盾 + 镀铬撞角 + 发光翡翠护盾晶柱
        const sec = ((ang * 6) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const shield = Math.sin(sec * 0.5) * 3.0;
        const maxR = 23.2 + shield - bevel;
        const seam = sec < 0.34 && r > 13.0 && z >= 2;
        const vent = sec > 2.4 && sec < 3.9 && r > 12.4 && r < 16.4;
        if ((r >= 7.2 && r <= maxR && !seam && !vent) || coreMount) {
          const outerArmor = r > 19.8;
          const crystalCore = isTopRim && r > 17.0 && r < 20.0 && Math.abs(sec - Math.PI) < 0.65;
          const cornerStud = isMidBand && r > 21.8 && Math.abs(sec - Math.PI) < 0.4;
          b.set(
            x,
            y,
            z,
            crystalCore
              ? c3
              : cornerStud
              ? GOLD_TRIM
              : outerArmor
              ? CHROME_SILVER
              : r < 11.8
              ? OBSIDIAN
              : isTopRim
              ? c2
              : c1,
            outerArmor || cornerStud ? MAT_CHROME : crystalCore ? MAT_GLASS : MAT_SATIN,
            crystalCore
          );
        }
      } else if (shape === 'ring_spiral') {
        // 逆旋吸能橡胶环：逆时针 4 翼旋涡 + 紫黑厚实吸能橡胶外弧 + 霓虹青能量脉络
        const sec = ((-ang * 4 + r * 0.16) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const wing = sec < 4.5 ? 7.2 * Math.sin((sec / 4.5) * Math.PI) : 0;
        const maxR = 18.8 + wing - bevel;
        const vent = sec > 1.9 && sec < 3.2 && r > 12.0 && r < 16.8;
        if ((r >= 7.2 && r <= maxR && !vent) || coreMount) {
          const rubberArc = r > maxR - 3.4 && sec > 0.5 && sec < 3.9;
          const neonVein = isTopRim && Math.abs(sec - 1.15) < 0.28 && r > 11.6 && r < maxR - 1.2;
          const chromeClaw = sec < 0.55 && r > 16.5;
          b.set(
            x,
            y,
            z,
            neonVein
              ? c3
              : chromeClaw
              ? CHROME_SILVER
              : rubberArc
              ? c2
              : r < 11.4
              ? OBSIDIAN
              : c1,
            chromeClaw ? MAT_CHROME : rubberArc ? MAT_MATTE : MAT_SATIN,
            neonVein
          );
        }
      } else if (shape === 'ring_quadsaw') {
        // 炽阳破界双刃：4 主巨牙 + 4 副烈焰齿 + 熔岩发光晶槽 + 黄金护甲脊
        const s4 = ((ang * 4 + r * 0.1) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const mainFang = s4 < 2.3 ? 10.2 * (1 - s4 / 2.3) : 0;
        const subFang = s4 >= 3.0 && s4 < 4.9 ? 5.6 * (1 - (s4 - 3.0) / 1.9) : 0;
        const maxR = 17.0 + Math.max(mainFang, subFang) - bevel;
        const vent = s4 > 2.15 && s4 < 3.05 && r > 11.8 && r < 16.4;
        if ((r >= 7.2 && r <= maxR && !vent) || coreMount) {
          const glowingTip = r > 22.8;
          const lavaChannel = isMidBand && Math.abs(r - 16.0) < 1.3 && s4 < 1.8;
          const goldSpine = isTopRim && s4 < 0.9 && r > 13.5 && r < 22.0;
          b.set(
            x,
            y,
            z,
            glowingTip || lavaChannel
              ? c3
              : goldSpine
              ? GOLD_TRIM
              : r > 18.2
              ? c2
              : r < 11.4
              ? OBSIDIAN
              : c1,
            goldSpine || glowingTip ? MAT_CHROME : MAT_SATIN,
            glowingTip || lavaChannel
          );
        }
      } else if (shape === 'ring_chainsaw') {
        // 高频链锯电磁环：10 颗锐利高频电锯齿 + 蓝青电弧导槽
        const s10 = ((ang * 10 + r * 0.08) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const tooth = s10 < 3.6 ? 5.6 * (1 - s10 / 3.6) : 0;
        const maxR = 19.2 + tooth - bevel;
        const vent = Math.abs(Math.cos(ang * 5)) > 0.72 && r > 12.2 && r < 16.4;
        if ((r >= 7.2 && r <= maxR && !vent) || coreMount) {
          const sawTip = r > 22.0;
          const arcRing = isTopRim && r > 15.0 && r < 17.6;
          b.set(
            x,
            y,
            z,
            sawTip ? CHROME_SILVER : arcRing ? c2 : r < 11.4 ? OBSIDIAN : c1,
            sawTip ? MAT_CHROME : arcRing ? MAT_GLASS : MAT_SATIN,
            arcRing || (sawTip && s10 < 0.7)
          );
        }
      } else if (shape === 'ring_prism') {
        // 极寒六棱晶刃环：6 把对称水晶棱柱 + 镀铬冰脊
        const s6 = ((ang * 6) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const crystal = Math.pow(Math.sin(s6 * 0.5), 0.75) * 6.8;
        const maxR = 18.6 + crystal - bevel;
        if ((r >= 7.2 && r <= maxR) || coreMount) {
          const frostTip = r > 22.6;
          const prismRidge = isTopRim && Math.abs(s6 - Math.PI) < 0.45 && r > 12.8;
          b.set(
            x,
            y,
            z,
            frostTip || prismRidge ? c3 : r > 17.5 ? c2 : r < 11.4 ? OBSIDIAN : c1,
            frostTip ? MAT_GLASS : MAT_SATIN,
            frostTip || prismRidge
          );
        }
      } else if (shape === 'ring_eclipse') {
        // 苍龙蚀日龙刃：双极弯月巨刃 + 暗金龙骨 + 紫金圣光槽
        const s2 = ((ang * 2 + r * 0.14) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const dragonArc = s2 < 4.4 ? 9.6 * Math.sin((s2 / 4.4) * Math.PI) : 1.5;
        const maxR = 17.6 + dragonArc - bevel;
        const vent = s2 > 1.8 && s2 < 3.0 && r > 12.4 && r < 16.8;
        if ((r >= 7.2 && r <= maxR && !vent) || coreMount) {
          const goldEdge = r > maxR - 2.6;
          const auraVein = isTopRim && r > 14.0 && r < 17.0 && s2 < 3.8;
          b.set(
            x,
            y,
            z,
            auraVein ? c3 : goldEdge ? GOLD_TRIM : r > 16.5 ? c2 : r < 11.4 ? OBSIDIAN : c1,
            goldEdge ? MAT_CHROME : auraVein ? MAT_GLASS : MAT_SATIN,
            auraVein || (goldEdge && r > 24.5)
          );
        }
      } else if (shape === 'ring_hammer') {
        // 重锤撞角环：4 个厚实钝击防撞块
        const s4 = ((ang * 4) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const block = s4 > 1.2 && s4 < 4.9 ? 4.4 : 0.8;
        const maxR = 19.6 + block - bevel;
        if ((r >= 7.2 && r <= maxR) || coreMount) {
          const bumper = r > 21.8;
          b.set(
            x,
            y,
            z,
            bumper ? c2 : r > 18.0 ? CHROME_SILVER : r < 11.4 ? OBSIDIAN : c1,
            r > 18.0 ? MAT_CHROME : MAT_SATIN,
            false
          );
        }
      } else {
        // 四方制式环：精工 4 翼航空涡轮战环（深蓝机械底 + 银色涡轮刃 + 青色导流灯带）
        const s4 = ((ang * 4 + r * 0.085) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const wing = s4 < 3.8 ? 6.4 * Math.pow(1 - s4 / 3.8, 0.65) : 0;
        const maxR = 18.8 + wing - bevel;
        const vent = s4 > 1.7 && s4 < 3.0 && r > 12.2 && r < 17.2;
        if ((r >= 7.2 && r <= maxR && !vent) || coreMount) {
          const cyanStrip = isTopRim && s4 < 0.62 && r > 13.5 && r < maxR - 1.2;
          const chromeTip = r > 21.0;
          b.set(
            x,
            y,
            z,
            cyanStrip
              ? [56, 189, 248]
              : chromeTip
              ? CHROME_SILVER
              : r < 11.4
              ? OBSIDIAN
              : s4 < 1.9
              ? c2
              : c1,
            chromeTip ? MAT_CHROME : MAT_SATIN,
            cyanStrip
          );
        }
      }
    });
    return b.build({ normals: true, name: part.id });
  }

  // ==================== 5. 战神盖 / 圣兽核 (CORE, Z≈6~7) ====================
  const emblem = EMBLEMS[shape] ?? EMBLEMS.core_hex;
  const eSize = emblem.length; // 15

  forEachCell((x, y, z, dx, dy, r, ang) => {
    const isTop = z === h - 1;
    const isSubTop = z === h - 2;
    const hex = Math.cos(ang * 6) * 1.1;
    const outerR = (isTop ? 10.6 : z === 0 ? 12.6 : 12.0) + hex;

    // 额外翼展/龙角装饰轮廓
    let decoReach = 0;
    if (shape === 'core_wing') {
      decoReach = Math.pow(Math.abs(Math.cos(ang * 2)), 1.6) * (isTop ? 2.6 : 3.8);
    } else if (shape === 'core_crown') {
      decoReach = Math.max(0, Math.cos(ang * 6)) * 3.4;
    }

    if (r > outerR + decoReach) return;

    // 顶面 15×15 精绘圣兽纹章映射
    if (isTop || isSubTop) {
      const gx = Math.round(dx + (eSize - 1) / 2);
      const gy = Math.round(dy + (eSize - 1) / 2);
      if (gx >= 0 && gx < eSize && gy >= 0 && gy < eSize) {
        const ch = emblem[gy][gx];
        if (ch !== '.') {
          if (ch === '3') {
            b.set(x, y, z, c3, MAT_GLASS, true);
            return;
          }
          if (ch === '2') {
            b.set(x, y, z, cLight, MAT_SATIN, false);
            return;
          }
          if (ch === 'M') {
            b.set(x, y, z, CHROME_SILVER, MAT_CHROME, false);
            return;
          }
          if (ch === '1') {
            b.set(x, y, z, c1, MAT_SATIN, false);
            return;
          }
        }
      }
    }

    // 战神盖镀铬六角外锁环 + 6 颗铆钉 + 深色内底衬托圣兽纹章
    const isBezel = r >= outerR - 2.0;
    const isBolt = isTop && isBezel && Math.cos(ang * 6) > 0.88;
    const isDecoTip = r > outerR + 0.6;
    b.set(
      x,
      y,
      z,
      isBolt || isDecoTip
        ? GOLD_TRIM
        : isBezel
        ? CHROME_SILVER
        : isTop
        ? OBSIDIAN
        : z >= 2
        ? cDeep
        : c1,
      isBezel || isBolt || isDecoTip ? MAT_CHROME : MAT_SATIN,
      isDecoTip && isTop
    );
  });

  return b.build({ normals: true, name: part.id });
}
