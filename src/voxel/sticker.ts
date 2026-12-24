import type { CustomStickerData } from '../types';

export const STICKER_GRID_SIZE = 16;

function parsePresetGrid(
  id: string,
  name: string,
  rows: string[],
  palette: Record<string, string>
): CustomStickerData {
  const size = rows.length;
  const pixels: string[] = [];
  for (let y = 0; y < size; y++) {
    const row = rows[y];
    for (let x = 0; x < size; x++) {
      const ch = row[x] ?? '.';
      pixels.push(palette[ch] ?? '');
    }
  }
  return { id, name, size, pixels };
}

export const STICKER_PRESETS: CustomStickerData[] = [
  parsePresetGrid(
    'preset_bili_tv',
    '小电视蓝白徽章',
    [
      '....B......B....',
      '.....B....B.....',
      '......B..B......',
      '..BBBBBBBBBBBB..',
      '.BWWWWWWWWWWWWB.',
      '.BWBBBBBBBBBBWB.',
      '.BWBWWWWWWWWBWB.',
      '.BWBWBBWWBBWBWB.',
      '.BWBWWWWWWWWBWB.',
      '.BWBWWBWWBWWBWB.',
      '.BWBWWBBBBWWBWB.',
      '.BWBWWWWWWWWBWB.',
      '.BWBBBBBBBBBBWB.',
      '.BWWWWWWWWWWWWB.',
      '..BBBBBBBBBBBB..',
      '................',
    ],
    { B: '#22d3ee', W: '#f8fafc' }
  ),
  parsePresetGrid(
    'preset_lightning',
    '极速雷霆闪电',
    [
      '.......YYY......',
      '......YYYY......',
      '.....YYYY.......',
      '....YYYYY.......',
      '...YYYYY........',
      '..YYYYYYYYYYY...',
      '..YYYYYYYYYY....',
      '.......YYYY.....',
      '......YYYY......',
      '.....YYYY.......',
      '....YYYY........',
      '...YYYY.........',
      '..YYYY..........',
      '..YYY...........',
      '..YY............',
      '................',
    ],
    { Y: '#fde047' }
  ),
  parsePresetGrid(
    'preset_yinyang',
    '太极阴阳八卦',
    [
      '.....WWWWWW.....',
      '...WWWWWWWWBB...',
      '..WWWWWWWWBBBB..',
      '.WWWWWWWWBBBBBB.',
      '.WWWWWWBBBBBBBB.',
      'WWWWWBBWWBBBBBBB',
      'WWWWWBBWWBBBBBBB',
      'WWWWWWBBBBBBBBBB',
      'WWWWWWWWBBBBBBBB',
      'WWWWWWWWWWBBBBBB',
      'WWWWWWWWWWBBWBBB',
      '.WWWWWWWWWBBWBB.',
      '.WWWWWWWWBBBBBB.',
      '..WWWWWWBBBBBB..',
      '...WWWWBBBBBB...',
      '.....BBBBBB.....',
    ],
    { W: '#f8fafc', B: '#1e1b4b' }
  ),
  parsePresetGrid(
    'preset_sakura',
    '绯红樱花星芒',
    [
      '......PPPP......',
      '.....PPPPPP.....',
      '.....PPWWPP.....',
      '.PPP..PPPP..PPP.',
      'PPPPP.PYYP.PPPPP',
      'PPWWPPYYYYPPWWPP',
      '.PPPPYYYYYYPPPP.',
      '..PPYYYYYYYYPP..',
      '...PPYYYYYYPP...',
      '..PPPPYYYYPPPP..',
      '.PPWWP.YY.PWWPP.',
      '.PPPP..PP..PPPP.',
      '..PP..PPPP..PP..',
      '......PPPP......',
      '.......PP.......',
      '................',
    ],
    { P: '#f472b6', W: '#fbcfe8', Y: '#fef08a' }
  ),
  parsePresetGrid(
    'preset_skull',
    '暗盘烈焰骷髅',
    [
      '....RRRRRRRR....',
      '..RRWWWWWWWWRR..',
      '.RWWWWWWWWWWWWR.',
      '.RWWWWWWWWWWWWR.',
      'RWWWWWWWWWWWWWWR',
      'RWWDDDWWWWDDDWW R'.replace(' ', ''),
      'RWWDDDWWWWDDDWW R'.replace(' ', ''),
      'RWWDDDWWWWDDDWW R'.replace(' ', ''),
      'RWWWWWWDDWWWWWW R'.replace(' ', ''),
      '.RWWWWDDDDWWWWR.',
      '.RRWWWWWWWWWWWR.',
      '...RWWWWWWRWR...',
      '...RWWDWWDWWR...',
      '...RWWDWWDWWR...',
      '....RRRRRRRR....',
      '................',
    ],
    { W: '#f1f5f9', D: '#0f172a', R: '#f97316' }
  ),
  parsePresetGrid(
    'preset_crown',
    '战神王者金冠',
    [
      '................',
      '.......YY.......',
      '.Y....YYYY....Y.',
      'YY...YYYYYY...YY',
      'YYY..YYYYYY..YYY',
      'YYYY.YYRRYY.YYYY',
      'YYYYYYYRRYYYYYYY',
      'YYYYYYYYYYYYYYYY',
      'YYBBYYYYYYYYBBYY',
      'YYYYYYYYYYYYYYYY',
      '.YYYYYYYYYYYYYY.',
      '.YGGGGGGGGGGGGY.',
      '.YYYYYYYYYYYYYY.',
      '..YYYYYYYYYYYY..',
      '................',
      '................',
    ],
    { Y: '#fbbf24', R: '#ef4444', B: '#38bdf8', G: '#fef08a' }
  ),
];

export const STICKER_PALETTE = [
  '#f8fafc',
  '#0f172a',
  '#ef4444',
  '#f97316',
  '#fbbf24',
  '#22c55e',
  '#22d3ee',
  '#3b82f6',
  '#a855f7',
  '#f472b6',
  '',
];

/**
 * 将用户上传的任意图片（头像/表情包/Logo）自动居中裁剪并量化为 19×19 圆形贴纸
 */
export async function imageFileToSticker(file: File, size = 19): Promise<CustomStickerData> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    // 居中正方形裁切
    const side = Math.min(img.width, img.height);
    const sx = (img.width - side) / 2;
    const sy = (img.height - side) / 2;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

    const imgData = ctx.getImageData(0, 0, size, size).data;
    const pixels: string[] = [];
    const half = (size - 1) / 2;
    const maxR = half + 0.45;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dist = Math.hypot(x - half, y - half);
        const idx = (y * size + x) * 4;
        const a = imgData[idx + 3];
        if (dist > maxR || a < 90) {
          pixels.push('');
        } else {
          const r = imgData[idx].toString(16).padStart(2, '0');
          const g = imgData[idx + 1].toString(16).padStart(2, '0');
          const b = imgData[idx + 2].toString(16).padStart(2, '0');
          pixels.push(`#${r}${g}${b}`);
        }
      }
    }

    return {
      id: `upload_${Date.now().toString(36)}`,
      name: file.name.replace(/\.[^.]+$/, '').slice(0, 12) || '自定义图片贴纸',
      size,
      pixels,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function hexToRgbTuple(hex: string): [number, number, number] | null {
  if (!hex || hex.length < 7 || hex[0] !== '#') return null;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return null;
  return [r, g, b];
}

export function renderStickerPreviewUrl(sticker: CustomStickerData, pxScale = 4): string {
  const canvas = document.createElement('canvas');
  canvas.width = sticker.size * pxScale;
  canvas.height = sticker.size * pxScale;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (let y = 0; y < sticker.size; y++) {
    for (let x = 0; x < sticker.size; x++) {
      const hex = sticker.pixels[y * sticker.size + x];
      if (!hex) continue;
      ctx.fillStyle = hex;
      ctx.fillRect(x * pxScale, y * pxScale, pxScale, pxScale);
    }
  }
  return canvas.toDataURL('image/png');
}
