import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function rgbToHex(rgb: [number, number, number]): number {
  return ((rgb[0] & 255) << 16) | ((rgb[1] & 255) << 8) | (rgb[2] & 255);
}

export function rgbToCss(rgb: [number, number, number], alpha = 1): string {
  return alpha >= 1
    ? `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`
    : `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
}

export function createStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.035).texture;
  pmrem.dispose();
  return envTex;
}

let cachedBrushedBump: THREE.CanvasTexture | null = null;
let cachedBrushedRough: THREE.CanvasTexture | null = null;

/**
 * 程序化 CNC 同心圆拉丝金属法线/粗糙度贴图（零外部文件，给重量盘与转盘赋予真实机加工高光）
 */
export function getBrushedMetalTextures(): {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  if (cachedBrushedBump && cachedBrushedRough) {
    return { bumpMap: cachedBrushedBump, roughnessMap: cachedBrushedRough };
  }

  const size = 512;
  const cBump = document.createElement('canvas');
  cBump.width = size;
  cBump.height = size;
  const bCtx = cBump.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const cRough = document.createElement('canvas');
  cRough.width = size;
  cRough.height = size;
  const rCtx = cRough.getContext('2d')!;
  rCtx.fillStyle = '#4a4a4a';
  rCtx.fillRect(0, 0, size, size);

  const cx = size / 2;
  const cy = size / 2;
  for (let r = 6; r < size * 0.5; r += 1.5) {
    const n = Math.sin(r * 1.9) * 26 + Math.cos(r * 5.3) * 14;
    const v = Math.max(40, Math.min(220, Math.round(128 + n)));
    bCtx.strokeStyle = `rgb(${v},${v},${v})`;
    bCtx.lineWidth = 1.2;
    bCtx.beginPath();
    bCtx.arc(cx, cy, r, 0, Math.PI * 2);
    bCtx.stroke();

    const rv = Math.max(36, Math.min(130, Math.round(74 + n * 0.65)));
    rCtx.strokeStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.lineWidth = 1.2;
    rCtx.beginPath();
    rCtx.arc(cx, cy, r, 0, Math.PI * 2);
    rCtx.stroke();
  }

  // Radial brushed sheen streaks
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2;
    const bright = i % 2 === 0 ? 155 : 100;
    bCtx.strokeStyle = `rgba(${bright},${bright},${bright},0.08)`;
    bCtx.lineWidth = 2;
    bCtx.beginPath();
    bCtx.moveTo(cx, cy);
    bCtx.lineTo(cx + Math.cos(a) * size * 0.5, cy + Math.sin(a) * size * 0.5);
    bCtx.stroke();
  }

  cachedBrushedBump = new THREE.CanvasTexture(cBump);
  cachedBrushedBump.wrapS = cachedBrushedBump.wrapT = THREE.RepeatWrapping;

  cachedBrushedRough = new THREE.CanvasTexture(cRough);
  cachedBrushedRough.wrapS = cachedBrushedRough.wrapT = THREE.RepeatWrapping;

  return { bumpMap: cachedBrushedBump, roughnessMap: cachedBrushedRough };
}

let cachedWoodColor: THREE.CanvasTexture | null = null;
let cachedWoodRough: THREE.CanvasTexture | null = null;

/**
 * 暖色手工木质工坊桌面纹理（用于第 1 关微缩桌面实景玩具盘）
 */
export function getWoodWorkbenchTextures(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  if (cachedWoodColor && cachedWoodRough) {
    return { map: cachedWoodColor, roughnessMap: cachedWoodRough };
  }

  const w = 1024;
  const h = 1024;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  const cr = document.createElement('canvas');
  cr.width = w;
  cr.height = h;
  const rctx = cr.getContext('2d')!;

  const plankH = 128;
  const baseTones = ['#785237', '#6c482f', '#80593c', '#634129', '#734d33', '#69452c', '#7c5538', '#66432b'];
  for (let p = 0; p < h / plankH; p++) {
    const y0 = p * plankH;
    const grad = ctx.createLinearGradient(0, y0, w, y0 + plankH);
    grad.addColorStop(0, baseTones[p % baseTones.length]);
    grad.addColorStop(0.5, baseTones[(p + 2) % baseTones.length]);
    grad.addColorStop(1, baseTones[(p + 1) % baseTones.length]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, y0, w, plankH);

    rctx.fillStyle = p % 2 === 0 ? '#969696' : '#a8a8a8';
    rctx.fillRect(0, y0, w, plankH);

    // Fine wood grain fibers
    for (let g = 0; g < 36; g++) {
      const gy = y0 + (g / 36) * plankH;
      const dark = g % 3 === 0;
      ctx.strokeStyle = dark ? 'rgba(30,15,5,0.14)' : 'rgba(255,222,185,0.08)';
      ctx.lineWidth = dark ? 1.8 : 1.1;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      for (let x = 0; x <= w; x += 64) {
        const wave = Math.sin(x * 0.008 + p * 2.1 + g * 0.45) * 4.2;
        ctx.lineTo(x, gy + wave);
      }
      ctx.stroke();
    }

    // Plank seam
    ctx.fillStyle = 'rgba(22, 10, 4, 0.55)';
    ctx.fillRect(0, y0, w, 3);
    rctx.fillStyle = '#dcdcdc';
    rctx.fillRect(0, y0, w, 4);
  }

  cachedWoodColor = new THREE.CanvasTexture(c);
  cachedWoodColor.colorSpace = THREE.SRGBColorSpace;
  cachedWoodColor.wrapS = cachedWoodColor.wrapT = THREE.RepeatWrapping;
  cachedWoodColor.repeat.set(3.2, 3.2);

  cachedWoodRough = new THREE.CanvasTexture(cr);
  cachedWoodRough.wrapS = cachedWoodRough.wrapT = THREE.RepeatWrapping;
  cachedWoodRough.repeat.set(3.2, 3.2);

  return { map: cachedWoodColor, roughnessMap: cachedWoodRough };
}

const bowlTexCache = new Map<string, THREE.CanvasTexture>();

/**
 * 赛场碗盘表面贴图（带真实细微旋转擦痕、战术标线与赛场专属色系）
 */
export function getStadiumBowlTexture(riskLevel: 'low' | 'mid' | 'high'): THREE.CanvasTexture {
  const existing = bowlTexCache.get(riskLevel);
  if (existing) return existing;

  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  if (riskLevel === 'low') {
    // 方案 C：实体拉丝铝/半透亚克力桌面战盘（高级冷灰银 + 细腻金属旋转磨痕）
    const g = ctx.createRadialGradient(cx, cy, 18, cx, cy, size * 0.5);
    g.addColorStop(0, '#9fb0c4');
    g.addColorStop(0.35, '#8c9fb5');
    g.addColorStop(0.75, '#6b7d94');
    g.addColorStop(0.93, '#4c5c72');
    g.addColorStop(1, '#2d3748');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    // Realistic concentric lathe & battle scuff marks
    for (let i = 0; i < 160; i++) {
      const r = 36 + ((i * 2.9) % 430);
      const a0 = (i * 1.37) % (Math.PI * 2);
      const span = 0.25 + ((i * 7) % 10) * 0.14;
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.11)';
      ctx.lineWidth = i % 5 === 0 ? 1.8 : 1.0;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a0 + span);
      ctx.stroke();
    }

    // Precision etched dish rings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.36)';
    [95, 215, 345, 438].forEach((r, idx) => {
      ctx.lineWidth = idx === 0 ? 4 : 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    });

    // Subtle crosshair
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 430, cy);
    ctx.lineTo(cx + 430, cy);
    ctx.moveTo(cx, cy - 430);
    ctx.lineTo(cx, cy + 430);
    ctx.stroke();
  } else if (riskLevel === 'mid') {
    // 第 2 关地下暗盘：深灰阳极氧化钛盘 + 霓虹紫青精密网格
    const g = ctx.createRadialGradient(cx, cy, 20, cx, cy, size * 0.5);
    g.addColorStop(0, '#131d33');
    g.addColorStop(0.65, '#192340');
    g.addColorStop(1, '#0b0f1e');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(168, 85, 247, 0.16)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= size; i += 48) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
    }

    [98, 220, 348, 442].forEach((r, idx) => {
      ctx.strokeStyle = idx % 2 === 0 ? 'rgba(56, 189, 248, 0.52)' : 'rgba(192, 132, 252, 0.42)';
      ctx.lineWidth = idx === 0 || idx === 3 ? 5 : 2.5;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    });
  } else {
    // 第 3 关飓风圣兽遗迹（方案 A 精工金属竞技场）：深邃钴蓝岩钢战盘 + 黄金赛事铭刻环
    const g = ctx.createRadialGradient(cx, cy, 16, cx, cy, size * 0.5);
    g.addColorStop(0, '#223656');
    g.addColorStop(0.55, '#1b2b47');
    g.addColorStop(0.86, '#132038');
    g.addColorStop(1, '#0c1324');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    // Subtle brushed battle tracks & radial stadium reflections
    for (let i = 0; i < 120; i++) {
      const r = 45 + ((i * 3.4) % 415);
      const a0 = (i * 1.91) % (Math.PI * 2);
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(147,197,253,0.1)' : 'rgba(251,191,36,0.08)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, a0, a0 + 0.5);
      ctx.stroke();
    }

    // Golden tournament concentric rings & 36 degree ticks
    [102, 224, 355, 444].forEach((r, idx) => {
      ctx.strokeStyle = idx === 3 ? '#fbbf24' : idx === 0 ? 'rgba(56,189,248,0.6)' : 'rgba(251,191,36,0.32)';
      ctx.lineWidth = idx === 3 ? 6 : 2.8;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    });

    ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
    for (let i = 0; i < 36; i++) {
      const a = (i * Math.PI * 2) / 36;
      const major = i % 3 === 0;
      ctx.lineWidth = major ? 3 : 1.5;
      const r0 = major ? 416 : 428;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * 442, cy + Math.sin(a) * 442);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  bowlTexCache.set(riskLevel, tex);
  return tex;
}

/**
 * 精工金属清漆装甲材质（PBR 高光 + 清晰倒角折光 + HDRI 环境反射）
 */
export function makeAnodizedArmorMat(
  color: number,
  opts: { metalness?: number; roughness?: number; emissive?: number; emissiveIntensity?: number } = {}
): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: opts.metalness ?? 0.58,
    roughness: opts.roughness ?? 0.24,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    envMapIntensity: 1.35,
  });
}

/**
 * CNC 拉丝合金材质（重量盘、金属刀锋、镀铬铆钉专用）
 */
export function makeBrushedMetalMat(
  color = 0xdbe4ef,
  metalness = 0.92,
  roughness = 0.24
): THREE.MeshStandardMaterial {
  const { bumpMap, roughnessMap } = getBrushedMetalTextures();
  return new THREE.MeshStandardMaterial({
    color,
    metalness,
    roughness,
    bumpMap,
    bumpScale: 0.015,
    roughnessMap,
    envMapIntensity: 1.45,
  });
}

/**
 * 蓝宝石/晶核透光材质（战神盖晶壳、发光导流晶槽专用）
 */
export function makeCrystalGemMat(color: number, emissiveIntensity = 0.55): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.12,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.86,
    emissive: color,
    emissiveIntensity,
    envMapIntensity: 1.6,
  });
}

/**
 * 哑光吸能橡胶材质（左旋橡胶环、急刹止滑底尖专用）
 */
export function makeRubberMat(color: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    metalness: 0.05,
    roughness: 0.82,
    envMapIntensity: 0.5,
  });
}
