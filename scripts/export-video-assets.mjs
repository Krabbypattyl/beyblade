import fs from 'node:fs';
import path from 'node:path';
import {
  MAT_CHROME,
  MAT_GLASS,
  MAT_MATTE,
  MAT_SATIN,
  applyOutlines,
  createStage,
  createVolume,
  drawVolumeInverse,
  makeLight,
  packRgba,
  rotZXY,
} from 'ply2d';
import { encodePng } from 'ply2d/importers/png';

const OUT_DIR = '/Users/mac/Code/beyblade/promo-video/assets/game';
fs.mkdirSync(OUT_DIR, { recursive: true });

const GRID = 56;
const OBSIDIAN = [22, 30, 48];
const GUNMETAL = [66, 79, 102];
const CHROME_SILVER = [226, 236, 248];
const GOLD_TRIM = [250, 204, 21];

const OUTLINE_OPTS = {
  outlineCol: packRgba(9, 13, 26, 255),
  creaseCol: packRgba(24, 34, 58, 220),
  creaseDepth: 2.2,
};

function shade(c, k) {
  return [
    Math.min(255, Math.max(0, Math.round(c[0] * k))),
    Math.min(255, Math.max(0, Math.round(c[1] * k))),
    Math.min(255, Math.max(0, Math.round(c[2] * k))),
  ];
}

const EMBLEMS = {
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
};

const BILI_TV_ROWS = [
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
];

function buildPart(slot, shape, layerHeight, c1, c2, c3, useTvSticker = false) {
  const w = GRID;
  const l = GRID;
  const h = Math.max(5, Math.round(layerHeight * 1.9));
  const cx = (w - 1) / 2;
  const cy = (l - 1) / 2;
  const cDeep = shade(c1, 0.55);
  const cLight = shade(c2, 1.15);
  const b = createVolume(w, l, h);

  const loop = (fn) => {
    for (let z = 0; z < h; z++) {
      for (let y = 0; y < l; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x - cx;
          const dy = y - cy;
          fn(x, y, z, dx, dy, Math.hypot(dx, dy), Math.atan2(dy, dx));
        }
      }
    }
  };

  if (slot === 'tip') {
    loop((x, y, z, _dx, _dy, r, ang) => {
      const t = h > 1 ? z / (h - 1) : 1;
      if (shape === 'tip_flat') {
        const teeth = z <= 2 ? Math.max(0, Math.cos(ang * 8)) * 1.8 : 0;
        const rad = 5.4 + t * 6.0 + teeth;
        if (r <= rad) {
          const isClutch = z === h - 1 && r > 7.8;
          const isRubberBase = z <= 1 && r <= 6.2;
          b.set(x, y, z, isRubberBase ? c3 : isClutch ? CHROME_SILVER : r > rad - 1.5 ? c2 : c1, isClutch ? MAT_CHROME : isRubberBase ? MAT_MATTE : MAT_SATIN, z === 0 && r > 4.6);
        }
      } else {
        const rad = z === 0 ? 1.7 : 2.1 + Math.pow(t, 1.15) * 9.5;
        if (r <= rad) {
          const isNeedle = z <= 1;
          const fin = Math.cos(ang * 4) > 0.72 && r > rad - 1.8 && z >= 2;
          b.set(x, y, z, isNeedle ? CHROME_SILVER : fin ? c3 : r > rad - 1.4 ? c2 : c1, isNeedle ? MAT_CHROME : MAT_SATIN, isNeedle || fin);
        }
      }
    });
  } else if (slot === 'shaft') {
    loop((x, y, z, _dx, _dy, r, ang) => {
      const isCollar = (z === 0 || z === h - 1) && r <= 12.6;
      if (shape === 'shaft_spring') {
        const isAxis = r <= 6.2;
        const coil = z > 0 && z < h - 1 && z % 2 === 1 && r >= 7.2 && r <= 12.2;
        const innerGlow = z > 0 && z < h - 1 && r >= 5.2 && r <= 6.5;
        if (isAxis || coil || isCollar) {
          b.set(x, y, z, coil ? GOLD_TRIM : innerGlow ? c3 : isCollar && r > 8.5 ? c1 : OBSIDIAN, coil ? MAT_CHROME : MAT_SATIN, innerGlow);
        }
      } else {
        const isAxis = r <= 5.8;
        const cage = (z === 0 || z === h - 1) && r >= 9.4 && r <= 12.8;
        const ballAng = ((ang % (Math.PI / 3)) + Math.PI / 3) % (Math.PI / 3) - Math.PI / 6;
        const isBall = r >= 6.4 && r <= 10.6 && Math.abs(ballAng) < 0.25 && z >= 1 && z <= h - 2;
        if (isAxis || cage || isBall) {
          b.set(x, y, z, isBall ? c3 : cage ? CHROME_SILVER : c1, isBall || cage ? MAT_CHROME : MAT_SATIN, isBall);
        }
      }
    });
  } else if (slot === 'weightRing') {
    loop((x, y, z, _dx, _dy, r, ang) => {
      const bevelInset = z === 0 || z === h - 1 ? 1.1 : 0;
      const innerRing = r >= 5.2 && r <= 7.8;
      const spoke = Math.abs(Math.sin(ang * 2)) < 0.2 && r >= 5.2 && r <= 15.2;
      if (shape === 'weight_heavy') {
        const armor = Math.cos(ang * 8) * 1.4;
        const outer = r >= 13.8 && r <= 22.4 - bevelInset + armor;
        if (innerRing || spoke || outer) {
          const energyChannel = outer && z >= 2 && z <= h - 3 && r > 20.0;
          const rivet = outer && z === h - 1 && Math.cos(ang * 8) > 0.9 && r > 16.5 && r < 19.8;
          b.set(x, y, z, energyChannel ? c2 : rivet ? GOLD_TRIM : outer ? CHROME_SILVER : GUNMETAL, MAT_CHROME, energyChannel);
        }
      } else {
        const wing = Math.sin(ang * 4 + r * 0.11) * 4.2;
        const outer = r >= 13.6 && r <= 19.2 - bevelInset + wing;
        if (innerRing || spoke || outer) {
          const tip = outer && r > 20.6;
          b.set(x, y, z, tip ? c3 : outer ? CHROME_SILVER : c1, MAT_CHROME, tip);
        }
      }
    });
  } else if (slot === 'attackRing') {
    loop((x, y, z, _dx, _dy, r, ang) => {
      const tZ = h > 1 ? z / (h - 1) : 0.5;
      const bevel = z === 0 ? 1.5 : z === h - 1 ? 1.2 : 0;
      const isTopRim = z >= h - 2;
      const isMidBand = z >= 2 && z <= h - 3;
      const coreMount = r >= 7.2 && r <= 11.4;

      if (shape === 'ring_triblade') {
        const sec = ((ang * 3 + r * 0.145) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const sweep = sec < 3.7 ? 10.8 * Math.pow(1 - sec / 3.7, 0.72) : -1.5;
        const maxR = 17.2 + sweep - bevel;
        const vent = sec > 1.1 && sec < 2.4 && r > 12.2 && r < 17.6 && z >= 1;
        if ((r >= 7.2 && r <= maxR && !vent) || coreMount) {
          const chromeBlade = sec < 0.72 && r > 15.0;
          const crystalVein = isTopRim && sec >= 0.72 && sec < 1.25 && r > 13.0 && r < maxR - 1.5;
          const upperCrest = isTopRim && sec < 2.2 && r > 14.5;
          const rivet = z === h - 1 && Math.abs(sec - 2.9) < 0.25 && r > 12.0 && r < 14.2;
          b.set(x, y, z, rivet ? GOLD_TRIM : crystalVein ? c3 : chromeBlade ? CHROME_SILVER : upperCrest ? cLight : r < 11.4 ? OBSIDIAN : tZ > 0.5 ? c2 : c1, chromeBlade || rivet ? MAT_CHROME : crystalVein ? MAT_GLASS : MAT_SATIN, crystalVein || (chromeBlade && r > 23.0));
        }
      } else if (shape === 'ring_spiral') {
        const sec = ((-ang * 4 + r * 0.16) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const wing = sec < 4.5 ? 7.2 * Math.sin((sec / 4.5) * Math.PI) : 0;
        const maxR = 18.8 + wing - bevel;
        const vent = sec > 1.9 && sec < 3.2 && r > 12.0 && r < 16.8;
        if ((r >= 7.2 && r <= maxR && !vent) || coreMount) {
          const rubberArc = r > maxR - 3.4 && sec > 0.5 && sec < 3.9;
          const neonVein = isTopRim && Math.abs(sec - 1.15) < 0.28 && r > 11.6 && r < maxR - 1.2;
          const chromeClaw = sec < 0.55 && r > 16.5;
          b.set(x, y, z, neonVein ? c3 : chromeClaw ? CHROME_SILVER : rubberArc ? c2 : r < 11.4 ? OBSIDIAN : c1, chromeClaw ? MAT_CHROME : rubberArc ? MAT_MATTE : MAT_SATIN, neonVein);
        }
      } else {
        const s4 = ((ang * 4 + r * 0.1) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const mainFang = s4 < 2.3 ? 10.2 * (1 - s4 / 2.3) : 0;
        const subFang = s4 >= 3.0 && s4 < 4.9 ? 5.6 * (1 - (s4 - 3.0) / 1.9) : 0;
        const maxR = 17.0 + Math.max(mainFang, subFang) - bevel;
        const vent = s4 > 2.15 && s4 < 3.05 && r > 11.8 && r < 16.4;
        if ((r >= 7.2 && r <= maxR && !vent) || coreMount) {
          const glowingTip = r > 22.8;
          const lavaChannel = isMidBand && Math.abs(r - 16.0) < 1.3 && s4 < 1.8;
          const goldSpine = isTopRim && s4 < 0.9 && r > 13.5 && r < 22.0;
          b.set(x, y, z, glowingTip || lavaChannel ? c3 : goldSpine ? GOLD_TRIM : r > 18.2 ? c2 : r < 11.4 ? OBSIDIAN : c1, goldSpine || glowingTip ? MAT_CHROME : MAT_SATIN, glowingTip || lavaChannel);
        }
      }
    });
  } else {
    const emblem = EMBLEMS[shape] ?? EMBLEMS.core_wing;
    const eSize = emblem.length;
    loop((x, y, z, dx, dy, r, ang) => {
      const isTop = z === h - 1;
      const isSubTop = z === h - 2;
      const hex = Math.cos(ang * 6) * 1.1;
      const outerR = (isTop ? 10.6 : z === 0 ? 12.6 : 12.0) + hex;
      let decoReach = 0;
      if (shape === 'core_wing') decoReach = Math.pow(Math.abs(Math.cos(ang * 2)), 1.6) * (isTop ? 2.6 : 3.8);
      else if (shape === 'core_crown') decoReach = Math.max(0, Math.cos(ang * 6)) * 3.4;
      if (r > outerR + decoReach) return;

      if (useTvSticker && (isTop || isSubTop)) {
        const gx = Math.round(dx + 7.5);
        const gy = Math.round(dy + 7.5);
        if (gx >= 0 && gx < 16 && gy >= 0 && gy < 16 && r <= 9.2) {
          const ch = BILI_TV_ROWS[gy][gx];
          if (ch === 'B') { b.set(x, y, z, [34, 211, 238], MAT_SATIN, isTop); return; }
          if (ch === 'W') { b.set(x, y, z, [248, 250, 252], MAT_SATIN, isTop); return; }
          b.set(x, y, z, OBSIDIAN, MAT_MATTE, false); return;
        }
      } else if (isTop || isSubTop) {
        const gx = Math.round(dx + (eSize - 1) / 2);
        const gy = Math.round(dy + (eSize - 1) / 2);
        if (gx >= 0 && gx < eSize && gy >= 0 && gy < eSize) {
          const ch = emblem[gy][gx];
          if (ch === '3') { b.set(x, y, z, c3, MAT_GLASS, true); return; }
          if (ch === '2') { b.set(x, y, z, cLight, MAT_SATIN, false); return; }
          if (ch === 'M') { b.set(x, y, z, CHROME_SILVER, MAT_CHROME, false); return; }
          if (ch === '1') { b.set(x, y, z, c1, MAT_SATIN, false); return; }
        }
      }
      const isBezel = r >= outerR - 2.0;
      const isBolt = isTop && isBezel && Math.cos(ang * 6) > 0.88;
      const isDecoTip = r > outerR + 0.6;
      b.set(x, y, z, isBolt || isDecoTip ? GOLD_TRIM : isBezel ? CHROME_SILVER : isTop ? OBSIDIAN : z >= 2 ? cDeep : c1, isBezel || isBolt || isDecoTip ? MAT_CHROME : MAT_SATIN, isDecoTip && isTop);
    });
  }

  return b.build({ normals: true, name: shape, pivot: [(w - 1) * 0.5, (l - 1) * 0.5, 0] });
}

function mergeParts(vols) {
  const totalH = vols.reduce((s, v) => s + v.h, 0);
  const b = createVolume(GRID, GRID, totalH);
  let zc = 0;
  for (const v of vols) {
    const { occ, rgb, mat, emi } = v;
    for (let z = 0; z < v.h; z++) {
      for (let y = 0; y < v.l; y++) {
        for (let x = 0; x < v.w; x++) {
          const idx = z * v.w * v.l + y * v.w + x;
          if (!occ[idx]) continue;
          b.set(x, y, z + zc, [rgb[idx * 3], rgb[idx * 3 + 1], rgb[idx * 3 + 2]], mat[idx], Boolean(emi[idx]));
        }
      }
    }
    zc += v.h;
  }
  return b.build({ normals: true, name: 'bey', pivot: [(GRID - 1) * 0.5, (GRID - 1) * 0.5, 0] });
}

function upscaleNearest(rgba, w, h, scale) {
  const nw = w * scale;
  const nh = h * scale;
  const out = new Uint8ClampedArray(nw * nh * 4);
  for (let y = 0; y < nh; y++) {
    const sy = Math.floor(y / scale);
    for (let x = 0; x < nw; x++) {
      const sx = Math.floor(x / scale);
      const si = (sy * w + sx) * 4;
      const di = (y * nw + x) * 4;
      out[di] = rgba[si];
      out[di + 1] = rgba[si + 1];
      out[di + 2] = rgba[si + 2];
      out[di + 3] = rgba[si + 3];
    }
  }
  return { width: nw, height: nh, data: out };
}

async function saveSingleView(vol, filename, frameSize = 96, yaw = 0.55, pitch = 0.08, scale = 4) {
  const stage = createStage(frameSize, frameSize);
  const squash = 0.62;
  const light = makeLight([-0.44, -0.5, 0.78], squash, { ambient: 0.36, emissiveBoost: 1.5 });
  const M = rotZXY(yaw, pitch, 0);
  const [px, py, pz] = vol.pivot;
  const bx = -(M[0] * px + M[1] * py + M[2] * pz);
  const by = -(M[3] * px + M[4] * py + M[5] * pz);
  const bz = -(M[6] * px + M[7] * py + M[8] * pz);
  stage.clear(0);
  drawVolumeInverse(stage, vol, { M, bx, by, bz, partId: 1 }, { originX: frameSize * 0.5, originY: frameSize * 0.5 + vol.h * 0.33, squash, lift: 1.0, light });
  applyOutlines(stage, OUTLINE_OPTS);
  const raw = new Uint8ClampedArray(stage.buf32.buffer, stage.buf32.byteOffset, stage.buf32.byteLength);
  const up = upscaleNearest(raw, frameSize, frameSize, scale);
  const png = await encodePng(up);
  fs.writeFileSync(path.join(OUT_DIR, filename), png);
  console.log('Saved', filename, `${up.width}x${up.height}`, `${Math.round(png.length / 1024)}KB`);
}

async function saveStrip(vol, filename, directions = 16, frameSize = 96, scale = 2) {
  const stage = createStage(frameSize, frameSize);
  const squash = 0.62;
  const light = makeLight([-0.44, -0.5, 0.78], squash, { ambient: 0.36, emissiveBoost: 1.5 });
  const outW = frameSize * directions;
  const raw = new Uint8ClampedArray(outW * frameSize * 4);
  const out32 = new Uint32Array(raw.buffer);
  const [px, py, pz] = vol.pivot;

  for (let d = 0; d < directions; d++) {
    const yaw = (d * Math.PI * 2) / directions;
    const M = rotZXY(yaw, 0.05, 0);
    const bx = -(M[0] * px + M[1] * py + M[2] * pz);
    const by = -(M[3] * px + M[4] * py + M[5] * pz);
    const bz = -(M[6] * px + M[7] * py + M[8] * pz);
    stage.clear(0);
    drawVolumeInverse(stage, vol, { M, bx, by, bz, partId: 1 }, { originX: frameSize * 0.5, originY: frameSize * 0.5 + vol.h * 0.33, squash, lift: 1.0, light });
    applyOutlines(stage, OUTLINE_OPTS);
    const xOff = d * frameSize;
    for (let y = 0; y < frameSize; y++) {
      out32.set(stage.buf32.subarray(y * frameSize, (y + 1) * frameSize), y * outW + xOff);
    }
  }
  const up = upscaleNearest(raw, outW, frameSize, scale);
  const png = await encodePng(up);
  fs.writeFileSync(path.join(OUT_DIR, filename), png);
  console.log('Saved', filename, `${up.width}x${up.height}`, `${Math.round(png.length / 1024)}KB`);
}

async function main() {
  const coreEagle = buildPart('core', 'core_wing', 3, [14, 165, 233], [56, 189, 248], [224, 242, 254], false);
  const coreTv = buildPart('core', 'core_wing', 3, [14, 165, 233], [56, 189, 248], [224, 242, 254], true);
  const coreDragon = buildPart('core', 'core_crown', 4, [217, 119, 6], [251, 191, 36], [254, 249, 195], false);
  const coreOwl = buildPart('core', 'core_crest', 3, [147, 51, 234], [192, 132, 252], [240, 171, 252], false);

  const atkScythe = buildPart('attackRing', 'ring_triblade', 4, [239, 68, 68], [249, 115, 22], [254, 215, 170]);
  const atkVortex = buildPart('attackRing', 'ring_spiral', 4, [6, 182, 212], [168, 85, 247], [207, 250, 254]);
  const atkSolar = buildPart('attackRing', 'ring_quadsaw', 5, [220, 38, 38], [245, 158, 11], [254, 240, 138]);

  const wgtTitan = buildPart('weightRing', 'weight_heavy', 4, [51, 65, 85], [16, 185, 129], [203, 213, 225]);
  const wgtAero = buildPart('weightRing', 'weight_wing', 3, [8, 145, 178], [34, 211, 238], [207, 250, 254]);

  const shfSpring = buildPart('shaft', 'shaft_spring', 4, [16, 185, 129], [250, 204, 21], [236, 253, 245]);
  const shfBearing = buildPart('shaft', 'shaft_bearing', 3, [124, 58, 237], [56, 189, 248], [253, 224, 71]);

  const tipFlat = buildPart('tip', 'tip_flat', 3, [234, 88, 12], [251, 146, 60], [254, 240, 138]);
  const tipNeedle = buildPart('tip', 'tip_needle', 3, [6, 182, 212], [34, 211, 238], [224, 242, 254]);

  // Individual 5 parts for Scene 1 Exploded View & Scene 5 Slow-Mo Burst!
  await saveSingleView(coreEagle, 'part_core_eagle.png', 78, 0.55, 0.08, 4);
  await saveSingleView(coreTv, 'part_core_tv.png', 78, 0.55, 0.08, 4);
  await saveSingleView(coreDragon, 'part_core_dragon.png', 78, 0.55, 0.08, 4);
  await saveSingleView(atkScythe, 'part_atk_scythe.png', 78, 0.55, 0.08, 4);
  await saveSingleView(atkVortex, 'part_atk_vortex.png', 78, 0.55, 0.08, 4);
  await saveSingleView(wgtTitan, 'part_wgt_titan.png', 78, 0.55, 0.08, 4);
  await saveSingleView(shfSpring, 'part_shf_spring.png', 78, 0.55, 0.08, 4);
  await saveSingleView(tipFlat, 'part_tip_flat.png', 78, 0.55, 0.08, 4);

  // Full composed Beyblades (stills + 16-frame spinning turntable strips!)
  const beyHero = mergeParts([tipFlat, shfSpring, wgtTitan, atkScythe, coreTv]);
  const beyVortex = mergeParts([tipNeedle, shfBearing, wgtAero, atkVortex, coreOwl]);
  const beyDragon = mergeParts([tipFlat, shfBearing, wgtTitan, atkSolar, coreDragon]);

  await saveSingleView(beyHero, 'bey_hero.png', 96, 0.55, 0.08, 4);
  await saveSingleView(beyVortex, 'bey_vortex.png', 96, 0.55, 0.08, 4);
  await saveSingleView(beyDragon, 'bey_dragon.png', 96, 0.55, 0.08, 4);

  await saveStrip(beyHero, 'bey_hero_strip.png', 16, 96, 2);
  await saveStrip(beyVortex, 'bey_vortex_strip.png', 16, 96, 2);
  await saveStrip(beyDragon, 'bey_dragon_strip.png', 16, 96, 2);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
