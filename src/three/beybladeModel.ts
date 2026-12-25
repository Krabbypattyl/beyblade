import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PART_BY_ID, STARTER_PART_IDS } from '../data/parts';
import type { CustomStickerData, PartDef, PartSlot } from '../types';
import {
  createStudioEnvironment,
  makeAnodizedArmorMat,
  makeBrushedMetalMat,
  makeCrystalGemMat,
  makeRubberMat,
  rgbToCss,
  rgbToHex,
} from './materials';

const STACK_ORDER: PartSlot[] = ['tip', 'shaft', 'weightRing', 'attackRing', 'core'];

/** 本地热加载的自定义 .glb 零件模型覆盖缓存 */
const customGlbOverrides = new Map<string, THREE.Group>();
const partThumbCache = new Map<string, string>();

const CHROME_SILVER = 0xe2e8f0;
const TITANIUM_DARK = 0x1e293b;
const OBSIDIAN_CORE = 0x0f172a;
const ANODIZED_GOLD = 0xf59e0b;

/**
 * 允许玩家拖入自定义 .glb / .gltf 模型热替换指定零件的 3D 外观
 */
export async function overridePartGlbFromFile(partId: string, file: File): Promise<void> {
  const buf = await file.arrayBuffer();
  const loader = new GLTFLoader();
  const gltf = await loader.parseAsync(buf, '');
  const root = gltf.scene;

  // 自动归一化尺寸并居中对齐到标准陀螺零件比例
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.z, 0.01);
  const part = PART_BY_ID[partId];
  const targetDiameter =
    part?.slot === 'attackRing'
      ? 3.15
      : part?.slot === 'weightRing'
      ? 2.45
      : part?.slot === 'core'
      ? 1.5
      : 1.15;
  const scale = targetDiameter / maxDim;
  root.scale.setScalar(scale);
  root.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });

  const wrapper = new THREE.Group();
  wrapper.add(root);
  customGlbOverrides.set(partId, wrapper);
  partThumbCache.delete(partId);
}

/**
 * 为战神盖顶面生成 256×256 高清徽章或玩家自定义贴纸贴图
 */
function buildBitChipTexture(part: PartDef, customSticker: CustomStickerData | null): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  // Deep jewel substrate
  const bg = ctx.createRadialGradient(cx, cy, 12, cx, cy, size * 0.5);
  bg.addColorStop(0, '#162544');
  bg.addColorStop(0.72, '#0a1020');
  bg.addColorStop(1, '#050811');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  if (customSticker && customSticker.size > 0 && customSticker.pixels.length > 0) {
    // 玩家自定义贴纸（小电视/传图/手绘）精印在发光晶核中心
    const gridN = customSticker.size;
    const pad = 34;
    const drawW = size - pad * 2;
    const cell = drawW / gridN;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.44, 0, Math.PI * 2);
    ctx.clip();

    for (let py = 0; py < gridN; py++) {
      for (let px = 0; px < gridN; px++) {
        const hex = customSticker.pixels[py * gridN + px];
        if (!hex) continue;
        ctx.fillStyle = hex;
        ctx.fillRect(pad + px * cell, pad + py * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
    ctx.restore();
  } else {
    // 原版精雕圣兽几何徽章
    const c1 = rgbToCss(part.asset.primaryColor);
    const c2 = rgbToCss(part.asset.secondaryColor);
    const c3 = rgbToCss(part.asset.accentColor);
    const shape = part.asset.proceduralShape;

    const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, 108);
    glow.addColorStop(0, c3);
    glow.addColorStop(0.42, c2);
    glow.addColorStop(0.85, c1);
    glow.addColorStop(1, 'rgba(9,13,22,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 108, 0, Math.PI * 2);
    ctx.fill();

    // Precision technical reticle ring
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, 96, 0, Math.PI * 2);
    ctx.stroke();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = '#090d16';
    ctx.lineWidth = 6;
    ctx.lineJoin = 'round';

    if (shape === 'core_wing' || shape === 'core_phoenix') {
      // Swept Eagle / Phoenix Wings Emblem
      ctx.beginPath();
      ctx.moveTo(0, -68);
      ctx.lineTo(22, -16);
      ctx.lineTo(78, -36);
      ctx.lineTo(44, 14);
      ctx.lineTo(66, 36);
      ctx.lineTo(0, 66);
      ctx.lineTo(-66, 36);
      ctx.lineTo(-44, 14);
      ctx.lineTo(-78, -36);
      ctx.lineTo(-22, -16);
      ctx.closePath();
      ctx.fillStyle = c1;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c3;
      ctx.beginPath();
      ctx.moveTo(0, -40);
      ctx.lineTo(16, 4);
      ctx.lineTo(0, 38);
      ctx.lineTo(-16, 4);
      ctx.closePath();
      ctx.fill();
    } else if (shape === 'core_shield') {
      // Hexagonal Bastion Fortress Crest
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 - Math.PI / 2;
        const px = Math.cos(a) * 68;
        const py = Math.sin(a) * 68;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = c1;
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = c3;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(0, -48); ctx.lineTo(0, 48);
      ctx.moveTo(-42, 0); ctx.lineTo(42, 0);
      ctx.stroke();
    } else if (shape === 'core_volt') {
      // Sharp Lightning Bolt Crest
      ctx.beginPath();
      ctx.moveTo(18, -72);
      ctx.lineTo(-42, 8);
      ctx.lineTo(-4, 8);
      ctx.lineTo(-20, 74);
      ctx.lineTo(46, -12);
      ctx.lineTo(6, -12);
      ctx.closePath();
      ctx.fillStyle = c3;
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'core_crown') {
      // Abyss Dragon Crown Emblem
      ctx.beginPath();
      ctx.moveTo(-64, 34);
      ctx.lineTo(-72, -38);
      ctx.lineTo(-28, -4);
      ctx.lineTo(0, -68);
      ctx.lineTo(28, -4);
      ctx.lineTo(72, -38);
      ctx.lineTo(64, 34);
      ctx.lineTo(0, 68);
      ctx.closePath();
      ctx.fillStyle = c1;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = c3;
      ctx.beginPath();
      ctx.arc(0, 6, 18, 0, Math.PI * 2);
      ctx.fill();
    } else if (shape === 'core_frost') {
      // 6-Point Ice Crystal Star
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 68, Math.sin(a) * 68);
        ctx.stroke();
      }
      ctx.fillStyle = c3;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (shape === 'core_crest') {
      // Shadow Owl Eyes & Crescent Crest
      ctx.beginPath();
      ctx.moveTo(-64, -46);
      ctx.lineTo(-24, -18);
      ctx.lineTo(0, -56);
      ctx.lineTo(24, -18);
      ctx.lineTo(64, -46);
      ctx.lineTo(46, 36);
      ctx.lineTo(0, 66);
      ctx.lineTo(-46, 36);
      ctx.closePath();
      ctx.fillStyle = '#1e1038';
      ctx.fill();
      ctx.strokeStyle = c2;
      ctx.stroke();
      ctx.fillStyle = c3;
      ctx.beginPath();
      ctx.ellipse(-22, 2, 14, 9, 0.25, 0, Math.PI * 2);
      ctx.ellipse(22, 2, 14, 9, -0.25, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Star Spark Core
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const r = i % 2 === 0 ? 68 : 30;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fillStyle = c2;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  // Outer machined metallic bezel highlight
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.46, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 构建单个高精 3D CAD 零件模型（每件零件皆由多子部件、倒角、镂空、金属/晶核多材质精密拼装）
 * 返回对象底部对齐 y = 0，并附带真实高度 height，方便精确堆叠与悬空拆解！
 */
export function buildPart3DGroup(
  partId: string,
  customSticker: CustomStickerData | null = null
): { group: THREE.Group; height: number } {
  const override = customGlbOverrides.get(partId);
  if (override) {
    const clone = override.clone(true);
    const box = new THREE.Box3().setFromObject(clone);
    const h = Math.max(0.35, box.max.y - box.min.y);
    return { group: clone, height: h };
  }

  const part = PART_BY_ID[partId] ?? PART_BY_ID[STARTER_PART_IDS.core];
  const c1 = rgbToHex(part.asset.primaryColor);
  const c2 = rgbToHex(part.asset.secondaryColor);
  const c3 = rgbToHex(part.asset.accentColor);
  const shape = part.asset.proceduralShape;

  const group = new THREE.Group();
  group.name = part.id;

  const armorPrimary = makeAnodizedArmorMat(c1, { metalness: 0.62, roughness: 0.22 });
  const armorSecondary = makeAnodizedArmorMat(c2, { metalness: 0.68, roughness: 0.2 });
  const chromeMat = makeBrushedMetalMat(CHROME_SILVER, 0.94, 0.18);
  const darkMetalMat = makeBrushedMetalMat(TITANIUM_DARK, 0.78, 0.34);
  const goldMat = makeBrushedMetalMat(ANODIZED_GOLD, 0.9, 0.2);
  const gemMat = makeCrystalGemMat(c3, 0.55);

  // ==================== 1. 陀尖 (PERFORMANCE TIP) ====================
  if (part.slot === 'tip') {
    const height = 0.62;
    if (shape === 'tip_flat' || shape === 'tip_vulcan') {
      // 精密星齿暴走底尖（倒角齿轮裙边 + 车削钢底盘）
      const gearPts: THREE.Vector2[] = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.28, 0.0),
        new THREE.Vector2(0.32, 0.12),
        new THREE.Vector2(0.24, 0.24),
        new THREE.Vector2(0.46, 0.42),
        new THREE.Vector2(0.46, 0.56),
        new THREE.Vector2(0.34, 0.62),
      ];
      const base = new THREE.Mesh(new THREE.LatheGeometry(gearPts, 24), armorPrimary);
      base.castShadow = true;
      group.add(base);

      // 6/8 颗精密外扩星齿抓地爪
      const teeth = shape === 'tip_vulcan' ? 8 : 6;
      for (let i = 0; i < teeth; i++) {
        const a = (i * Math.PI * 2) / teeth;
        const tooth = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 0.28, 0.24),
          i % 2 === 0 ? chromeMat : armorSecondary
        );
        tooth.position.set(Math.cos(a) * 0.42, 0.38, Math.sin(a) * 0.42);
        tooth.rotation.y = -a;
        tooth.castShadow = true;
        group.add(tooth);
      }
      const clutch = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.05, 10, 24), chromeMat);
      clutch.rotation.x = Math.PI / 2;
      clutch.position.y = 0.54;
      group.add(clutch);
    } else if (shape === 'tip_ball') {
      // 宽球稳盘陀尖（底部镜面镀铬轴承球 + 上方护裙）
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 16), chromeMat);
      ball.position.y = 0.24;
      ball.castShadow = true;
      group.add(ball);

      const cupPts = [
        new THREE.Vector2(0.18, 0.26),
        new THREE.Vector2(0.48, 0.46),
        new THREE.Vector2(0.5, 0.58),
        new THREE.Vector2(0.36, 0.62),
      ];
      const cup = new THREE.Mesh(new THREE.LatheGeometry(cupPts, 24), armorPrimary);
      cup.castShadow = true;
      group.add(cup);

      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 10, 24), armorSecondary);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.52;
      group.add(collar);
    } else if (shape === 'tip_needle') {
      // 极细疾风针尖（精钢锥针 + 4 片散热导流翼）
      const needle = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.36, 16), chromeMat);
      needle.rotation.x = Math.PI;
      needle.position.y = 0.18;
      needle.castShadow = true;
      group.add(needle);

      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.16, 0.36, 20), armorPrimary);
      body.position.y = 0.42;
      body.castShadow = true;
      group.add(body);

      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.28), gemMat);
        fin.position.set(Math.cos(a) * 0.34, 0.4, Math.sin(a) * 0.34);
        fin.rotation.y = -a;
        group.add(fin);
      }
    } else if (shape === 'tip_orbit') {
      // 苍龙星轨万向尖（底部紫金发光球 + 外围宽杯形护盘）
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 20, 14), gemMat);
      orb.position.y = 0.2;
      group.add(orb);
      const saucer = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.09, 12, 28), goldMat);
      saucer.rotation.x = Math.PI / 2;
      saucer.position.y = 0.34;
      group.add(saucer);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.22, 0.34, 20), armorPrimary);
      neck.position.y = 0.45;
      group.add(neck);
    } else if (shape === 'tip_skate') {
      // 磁悬浮滑行尖（宽碟形倒角滑盘）
      const discPts = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.42, 0.03),
        new THREE.Vector2(0.52, 0.14),
        new THREE.Vector2(0.26, 0.28),
        new THREE.Vector2(0.44, 0.56),
        new THREE.Vector2(0.34, 0.62),
      ];
      const disc = new THREE.Mesh(new THREE.LatheGeometry(discPts, 28), armorPrimary);
      disc.castShadow = true;
      group.add(disc);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.04, 10, 28), gemMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.13;
      group.add(ring);
    } else if (shape === 'tip_rubber') {
      // 橡胶急刹止滑尖
      const rubMat = makeRubberMat(c1);
      const tipRub = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.26, 0.34, 20), rubMat);
      tipRub.position.y = 0.17;
      group.add(tipRub);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.36, 0.28, 20), chromeMat);
      cap.position.y = 0.46;
      group.add(cap);
    } else {
      // 半圆平衡陀尖
      const pts = [
        new THREE.Vector2(0.01, 0.0),
        new THREE.Vector2(0.18, 0.06),
        new THREE.Vector2(0.26, 0.2),
        new THREE.Vector2(0.44, 0.52),
        new THREE.Vector2(0.36, 0.62),
      ];
      const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 24), armorPrimary);
      mesh.castShadow = true;
      group.add(mesh);
      const accent = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.045, 10, 24), chromeMat);
      accent.rotation.x = Math.PI / 2;
      accent.position.y = 0.38;
      group.add(accent);
    }
    return { group, height };
  }

  // ==================== 2. 中轴 (LOCK SHAFT) ====================
  if (part.slot === 'shaft') {
    const height = shape === 'shaft_low' ? 0.46 : 0.66;

    // Upper & Lower machined notched lock collars (matching concept art!)
    const collarGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.1, 16);
    const botCollar = new THREE.Mesh(collarGeo, chromeMat);
    botCollar.position.y = 0.06;
    botCollar.castShadow = true;
    group.add(botCollar);

    const topCollar = new THREE.Mesh(collarGeo, chromeMat);
    topCollar.position.y = height - 0.06;
    topCollar.castShadow = true;
    group.add(topCollar);

    // 6 notched teeth around bottom clutch plate
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      const notch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, 0.16), darkMetalMat);
      notch.position.set(Math.cos(a) * 0.58, 0.06, Math.sin(a) * 0.58);
      notch.rotation.y = -a;
      group.add(notch);
    }

    // Central steel spindle
    const spindle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, height - 0.04, 16),
      darkMetalMat
    );
    spindle.position.y = height * 0.5;
    group.add(spindle);

    if (shape === 'shaft_spring' || shape === 'shaft_cylinder') {
      // Real 3D Helical Coil Spring (TubeGeometry!)
      const helixPts: THREE.Vector3[] = [];
      const turns = 3.2;
      const segs = 56;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const a = t * turns * Math.PI * 2;
        const r = 0.38;
        helixPts.push(new THREE.Vector3(Math.cos(a) * r, 0.12 + t * (height - 0.24), Math.sin(a) * r));
      }
      const springCurve = new THREE.CatmullRomCurve3(helixPts);
      const springMesh = new THREE.Mesh(
        new THREE.TubeGeometry(springCurve, 56, 0.045, 8, false),
        shape === 'shaft_spring' ? goldMat : chromeMat
      );
      springMesh.castShadow = true;
      group.add(springMesh);
    } else if (shape === 'shaft_bearing') {
      // 6 Free-Spinning Chrome Bearing Balls in Glowing Cage
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI * 2) / 6;
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 12), chromeMat);
        ball.position.set(Math.cos(a) * 0.4, height * 0.5, Math.sin(a) * 0.4);
        group.add(ball);
      }
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.045, 10, 24), gemMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = height * 0.5;
      group.add(ring);
    } else if (shape === 'shaft_gyro') {
      // Floating Golden Gimbal Ring
      const gimbal = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.065, 12, 32), goldMat);
      gimbal.rotation.x = Math.PI / 2 + 0.18;
      gimbal.position.y = height * 0.5;
      group.add(gimbal);
      const coreRing = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.05, 10, 24), gemMat);
      coreRing.rotation.x = Math.PI / 2;
      coreRing.position.y = height * 0.5;
      group.add(coreRing);
    } else if (shape === 'shaft_blaze' || shape === 'shaft_low') {
      // Swept Jet Fins / Low Uppercut Blades
      const count = shape === 'shaft_blaze' ? 4 : 2;
      for (let i = 0; i < count; i++) {
        const a = (i * Math.PI * 2) / count;
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.54, height * 0.58, 0.14), armorPrimary);
        wing.position.set(Math.cos(a) * 0.54, height * 0.5, Math.sin(a) * 0.54);
        wing.rotation.y = -a + 0.35;
        wing.castShadow = true;
        group.add(wing);
      }
    } else if (shape === 'shaft_pulse') {
      // Triple glowing capacitor rings
      for (let i = 0; i < 3; i++) {
        const y = 0.18 + i * 0.15;
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.045, 10, 24), i === 1 ? gemMat : armorPrimary);
        coil.rotation.x = Math.PI / 2;
        coil.position.y = y;
        group.add(coil);
      }
    } else {
      // Hydraulic 3-piston damper struts
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI * 2) / 3;
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, height - 0.14, 10), chromeMat);
        rod.position.set(Math.cos(a) * 0.42, height * 0.5, Math.sin(a) * 0.42);
        group.add(rod);
      }
    }
    return { group, height };
  }

  // ==================== 3. 重量环 (CNC WEIGHT DISK) ====================
  if (part.slot === 'weightRing') {
    const height = 0.34;
    const outerR = shape === 'weight_heavy' ? 1.24 : shape === 'weight_wing' ? 1.06 : 1.15;
    const innerR = 0.52;

    // CNC Lathe Disc with 4 precision weight-cutout windows (just like concept render!)
    const discShape = new THREE.Shape();
    discShape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
    const centerHole = new THREE.Path();
    centerHole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
    discShape.holes.push(centerHole);

    // 4 machined arc-slot cutouts between inner hub and outer rim
    const slots = shape === 'weight_heavy' ? 6 : 4;
    for (let i = 0; i < slots; i++) {
      const a0 = (i * Math.PI * 2) / slots + 0.18;
      const a1 = ((i + 1) * Math.PI * 2) / slots - 0.18;
      const rA = innerR + 0.14;
      const rB = outerR - 0.22;
      if (rB > rA + 0.08) {
        const slotPath = new THREE.Path();
        slotPath.absarc(0, 0, rB, a0, a1, false);
        slotPath.absarc(0, 0, rA, a1, a0, true);
        slotPath.closePath();
        discShape.holes.push(slotPath);
      }
    }

    const discGeo = new THREE.ExtrudeGeometry(discShape, {
      depth: height - 0.08,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.04,
      bevelSegments: 2,
      curveSegments: 36,
    });
    discGeo.rotateX(Math.PI / 2);

    const discMat =
      shape === 'weight_singularity'
        ? makeBrushedMetalMat(0xd4af37, 0.92, 0.2)
        : shape === 'weight_coil' || shape === 'weight_twin'
        ? makeBrushedMetalMat(c2, 0.88, 0.24)
        : makeBrushedMetalMat(0xdbe4ef, 0.94, 0.2);

    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.y = height - 0.04;
    disc.castShadow = true;
    disc.receiveShadow = true;
    group.add(disc);

    // Perimeter machined weight lugs / turbo fins
    const lugCount =
      shape === 'weight_twin'
        ? 2
        : shape === 'weight_turbine'
        ? 6
        : shape === 'weight_heavy'
        ? 8
        : 4;
    for (let i = 0; i < lugCount; i++) {
      const a = (i * Math.PI * 2) / lugCount;
      const lugW = shape === 'weight_twin' ? 0.42 : shape === 'weight_turbine' ? 0.36 : 0.24;
      const lugD = shape === 'weight_twin' ? 0.68 : 0.34;
      const lug = new THREE.Mesh(
        new THREE.BoxGeometry(lugW, height * 0.88, lugD),
        shape === 'weight_singularity' ? armorPrimary : i % 2 === 0 ? chromeMat : armorSecondary
      );
      lug.position.set(Math.cos(a) * (outerR + 0.04), height * 0.5, Math.sin(a) * (outerR + 0.04));
      lug.rotation.y = -a + (shape === 'weight_turbine' ? 0.45 : 0);
      lug.castShadow = true;
      group.add(lug);
    }

    // Inner glowing accent collar for epic/legendary rings
    if (part.rarity === 'epic' || part.rarity === 'legendary') {
      const innerAccent = new THREE.Mesh(new THREE.TorusGeometry(innerR + 0.05, 0.04, 8, 28), gemMat);
      innerAccent.rotation.x = Math.PI / 2;
      innerAccent.position.y = height * 0.52;
      group.add(innerAccent);
    }
    return { group, height };
  }

  // ==================== 4. 攻击环 (SCULPTED MULTI-BLADE ATTACK RING) ====================
  if (part.slot === 'attackRing') {
    const height = 0.42;

    // 1. Dark anodized inner chassis lock ring
    const chassis = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.16, 12, 32),
      darkMetalMat
    );
    chassis.rotation.x = Math.PI / 2;
    chassis.position.y = height * 0.46;
    chassis.castShadow = true;
    group.add(chassis);

    const innerRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.76, 0.84, height * 0.72, 24, 1, true),
      chromeMat
    );
    innerRim.position.y = height * 0.44;
    group.add(innerRim);

    // 2. Sculpted outer blade profile with hollowed aerodynamic vents!
    const bladeCount =
      shape === 'ring_triblade'
        ? 3
        : shape === 'ring_eclipse'
        ? 2
        : shape === 'ring_fortress' || shape === 'ring_prism'
        ? 6
        : shape === 'ring_chainsaw'
        ? 10
        : 4;

    const bladeShape = new THREE.Shape();
    if (shape === 'ring_triblade') {
      // 3 Sweeping Curved Scythe Wings with hollow intake slot
      bladeShape.moveTo(0.86, -0.22);
      bladeShape.quadraticCurveTo(1.48, -0.34, 1.72, 0.34);
      bladeShape.quadraticCurveTo(1.48, 0.62, 1.05, 0.56);
      bladeShape.quadraticCurveTo(0.88, 0.38, 0.84, 0.12);
      bladeShape.closePath();
      const vent = new THREE.Path();
      vent.moveTo(1.06, 0.02);
      vent.lineTo(1.38, 0.16);
      vent.lineTo(1.22, 0.36);
      vent.lineTo(1.02, 0.22);
      vent.closePath();
      bladeShape.holes.push(vent);
    } else if (shape === 'ring_eclipse') {
      // Twin massive sweeping crescent dragon blades
      bladeShape.moveTo(0.86, -0.38);
      bladeShape.quadraticCurveTo(1.66, -0.45, 1.78, 0.48);
      bladeShape.quadraticCurveTo(1.45, 0.92, 0.92, 0.72);
      bladeShape.quadraticCurveTo(0.84, 0.25, 0.86, -0.38);
      bladeShape.closePath();
      const vent = new THREE.Path();
      vent.absellipse(1.26, 0.18, 0.22, 0.11, 0, Math.PI * 2, true, 0.45);
      bladeShape.holes.push(vent);
    } else if (shape === 'ring_fortress') {
      // 6 Interlocking Armored Bastion Plates
      bladeShape.moveTo(0.88, -0.34);
      bladeShape.lineTo(1.52, -0.38);
      bladeShape.quadraticCurveTo(1.64, 0, 1.52, 0.38);
      bladeShape.lineTo(0.88, 0.34);
      bladeShape.closePath();
    } else if (shape === 'ring_spiral') {
      // 4 Reverse-Curved Vortex Rubber-Clad Wings
      bladeShape.moveTo(0.86, 0.26);
      bladeShape.quadraticCurveTo(1.48, 0.36, 1.66, -0.32);
      bladeShape.quadraticCurveTo(1.36, -0.56, 0.88, -0.34);
      bladeShape.closePath();
    } else if (shape === 'ring_chainsaw') {
      // 10 Sharp Electric Chainsaw Teeth
      bladeShape.moveTo(0.92, -0.14);
      bladeShape.lineTo(1.64, -0.02);
      bladeShape.lineTo(1.44, 0.24);
      bladeShape.lineTo(0.92, 0.18);
      bladeShape.closePath();
    } else if (shape === 'ring_prism') {
      // 6 Faceted Ice Crystal Spears
      bladeShape.moveTo(0.88, -0.24);
      bladeShape.lineTo(1.68, 0.0);
      bladeShape.lineTo(0.88, 0.24);
      bladeShape.closePath();
    } else if (shape === 'ring_quadsaw') {
      // 4 Aggressive Solar Dragon Fangs
      bladeShape.moveTo(0.86, -0.28);
      bladeShape.lineTo(1.74, -0.1);
      bladeShape.lineTo(1.42, 0.14);
      bladeShape.lineTo(1.66, 0.36);
      bladeShape.lineTo(0.92, 0.42);
      bladeShape.closePath();
    } else {
      // 4 Sculpted Turbine / Hammer Blades
      bladeShape.moveTo(0.86, -0.28);
      bladeShape.quadraticCurveTo(1.44, -0.28, 1.58, 0.16);
      bladeShape.quadraticCurveTo(1.34, 0.46, 0.88, 0.36);
      bladeShape.closePath();
    }

    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: height - 0.12,
      bevelEnabled: true,
      bevelThickness: 0.055,
      bevelSize: 0.045,
      bevelSegments: 2,
      curveSegments: 18,
    });
    bladeGeo.rotateX(Math.PI / 2);

    const outerBladeMat = shape === 'ring_spiral' ? makeRubberMat(c2) : armorPrimary;
    for (let i = 0; i < bladeCount; i++) {
      const a = (i * Math.PI * 2) / bladeCount;
      const bladeMesh = new THREE.Mesh(
        bladeGeo,
        i % 2 === 0 ? outerBladeMat : armorPrimary
      );
      bladeMesh.rotation.y = a;
      bladeMesh.position.y = height - 0.055;
      bladeMesh.castShadow = true;
      bladeMesh.receiveShadow = true;
      group.add(bladeMesh);

      // Anodized gold / chrome chamfered strike fin accent on every blade!
      if (bladeCount <= 6) {
        const accentMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.46, 0.12, 0.14),
          part.rarity === 'legendary' || shape === 'ring_triblade' ? goldMat : armorSecondary
        );
        const aa = a + (shape === 'ring_spiral' ? -0.22 : 0.22);
        accentMesh.position.set(Math.cos(aa) * 1.38, height * 0.72, Math.sin(aa) * 1.38);
        accentMesh.rotation.y = -aa + 0.52;
        accentMesh.castShadow = true;
        group.add(accentMesh);

        // Micro chrome rivet stud
        const rivet = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8), chromeMat);
        rivet.position.set(Math.cos(a) * 1.06, height * 0.84, Math.sin(a) * 1.06);
        group.add(rivet);
      }
    }

    // Glowing energy jewel ring nestled inside the Attack Ring collar
    const glowRing = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.05, 10, 32), gemMat);
    glowRing.rotation.x = Math.PI / 2;
    glowRing.position.y = height * 0.78;
    group.add(glowRing);

    return { group, height };
  }

  // ==================== 5. 战神盖 (BIT-CHIP CORE) ====================
  const height = 0.34;

  // Machined chamfered hexagonal chrome lock bezel (matching concept render!)
  const hexShape = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const px = Math.cos(a) * 0.82;
    const py = Math.sin(a) * 0.82;
    if (i === 0) hexShape.moveTo(px, py);
    else hexShape.lineTo(px, py);
  }
  hexShape.closePath();
  const hexGeo = new THREE.ExtrudeGeometry(hexShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  hexGeo.rotateX(Math.PI / 2);
  const hexBase = new THREE.Mesh(hexGeo, chromeMat);
  hexBase.position.y = 0.18;
  hexBase.castShadow = true;
  group.add(hexBase);

  // 6 Micro corner bolts on the hexagonal bezel
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.05, 8), darkMetalMat);
    bolt.position.set(Math.cos(a) * 0.7, 0.23, Math.sin(a) * 0.7);
    group.add(bolt);
  }

  // Translucent tinted jewel collar
  const gemRing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.58, 0.65, 0.12, 24),
    makeCrystalGemMat(c1, 0.65)
  );
  gemRing.position.y = 0.25;
  group.add(gemRing);

  // Top Bit-Chip Emblem / Custom Sticker Face (crystal-clear glowing emblem!)
  const chipTex = buildBitChipTexture(part, customSticker);
  const faceMat = new THREE.MeshStandardMaterial({
    map: chipTex,
    emissiveMap: chipTex,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: customSticker ? 0.55 : 0.35,
    roughness: 0.14,
    metalness: 0.25,
  });
  const faceDisc = new THREE.Mesh(new THREE.CircleGeometry(0.56, 32), faceMat);
  faceDisc.rotation.x = -Math.PI / 2;
  faceDisc.position.y = 0.318;
  group.add(faceDisc);

  // Sculpted outer crest ears/wings for rare/epic/legendary cores
  if (shape === 'core_wing' || shape === 'core_phoenix' || shape === 'core_crown' || shape === 'core_volt') {
    const earCount = shape === 'core_crown' ? 6 : 2;
    for (let i = 0; i < earCount; i++) {
      const a = (i * Math.PI * 2) / earCount;
      const ear = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.1, 0.16),
        shape === 'core_crown' ? goldMat : armorSecondary
      );
      ear.position.set(Math.cos(a) * 0.86, 0.16, Math.sin(a) * 0.86);
      ear.rotation.y = -a;
      group.add(ear);
    }
  }

  return { group, height };
}

export interface AssembledBey3D {
  root: THREE.Group;
  spinGroup: THREE.Group;
  parts: Record<PartSlot, { group: THREE.Group; baseY: number; height: number }>;
  spinBlurMesh: THREE.Mesh;
  totalHeight: number;
  setExplodeGap(gap: number, activeSlot?: PartSlot): void;
  setSpinBlur(intensity: number): void;
}

/**
 * 组装完整 5 层 3D 陀螺（支持实机 3D 旋转、高速刀锋残影盘、以及工坊 5 层悬空拆解）
 */
export function buildAssembledBey3D(
  partIds: Record<PartSlot, string>,
  customSticker: CustomStickerData | null = null
): AssembledBey3D {
  const root = new THREE.Group();
  const spinGroup = new THREE.Group();
  root.add(spinGroup);

  const parts = {} as Record<PartSlot, { group: THREE.Group; baseY: number; height: number }>;
  let yCursor = 0;

  for (const slot of STACK_ORDER) {
    const built = buildPart3DGroup(partIds[slot], slot === 'core' ? customSticker : null);
    built.group.position.y = yCursor;
    spinGroup.add(built.group);
    parts[slot] = { group: built.group, baseY: yCursor, height: built.height };
    yCursor += built.height;
  }

  // High-speed translucent radial spin-blur ring around the Attack Ring blades!
  const atkDef = PART_BY_ID[partIds.attackRing] ?? PART_BY_ID[STARTER_PART_IDS.attackRing];
  const blurColor = new THREE.Color(rgbToHex(atkDef.asset.accentColor));
  const blurSecondary = new THREE.Color(rgbToHex(atkDef.asset.secondaryColor));

  const spinBlurMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColorA: { value: blurColor },
      uColorB: { value: blurSecondary },
      uOpacity: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ang = atan(p.y, p.x);
        float ring = smoothstep(0.56, 0.72, r) * (1.0 - smoothstep(0.84, 1.0, r));
        float streaks = 0.55 + 0.45 * sin(ang * 12.0 + r * 8.0);
        vec3 col = mix(uColorB, uColorA, smoothstep(0.6, 0.92, r));
        gl_FragColor = vec4(col, ring * streaks * uOpacity);
      }
    `,
  });
  const spinBlurMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.85, 3.85), spinBlurMat);
  spinBlurMesh.rotation.x = -Math.PI / 2;
  spinBlurMesh.position.y = parts.attackRing.baseY + parts.attackRing.height * 0.55;
  spinGroup.add(spinBlurMesh);

  const setExplodeGap = (gap: number, activeSlot?: PartSlot) => {
    const gapUnits = Math.max(0, gap) * 0.068;
    STACK_ORDER.forEach((slot, idx) => {
      const p = parts[slot];
      const lift = gapUnits > 0.04 && activeSlot === slot ? 0.09 : 0;
      p.group.position.y = p.baseY + idx * gapUnits + lift;
    });
    spinBlurMesh.visible = gapUnits < 0.02;
  };

  const setSpinBlur = (intensity: number) => {
    spinBlurMat.uniforms.uOpacity.value = Math.max(0, Math.min(0.68, intensity));
  };

  return {
    root,
    spinGroup,
    parts,
    spinBlurMesh,
    totalHeight: yCursor,
    setExplodeGap,
    setSpinBlur,
  };
}

// ==================== OFFSCREEN 3D PART THUMBNAIL BAKER ====================
let thumbRenderer: THREE.WebGLRenderer | null = null;
let thumbScene: THREE.Scene | null = null;
let thumbCamera: THREE.PerspectiveCamera | null = null;
let thumbAnchor: THREE.Group | null = null;

function ensureThumbBaker(): void {
  if (thumbRenderer) return;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  thumbRenderer = new THREE.WebGLRenderer({
    canvas: c,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  });
  thumbRenderer.setSize(128, 128, false);
  thumbRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  thumbRenderer.toneMappingExposure = 1.25;

  thumbScene = new THREE.Scene();
  thumbScene.environment = createStudioEnvironment(thumbRenderer);
  thumbScene.add(new THREE.AmbientLight(0xdbeafe, 0.85));

  const key = new THREE.DirectionalLight(0xfff7ed, 2.4);
  key.position.set(4, 7, 5);
  thumbScene.add(key);

  const rim = new THREE.DirectionalLight(0x38bdf8, 1.8);
  rim.position.set(-5, 3, -4);
  thumbScene.add(rim);

  thumbCamera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
  thumbAnchor = new THREE.Group();
  thumbScene.add(thumbAnchor);
}

/**
 * 实时烘焙单个 3D 零件的金属棚拍透明缩略图（替换原像素缩略图）
 */
export async function getPart3DThumbnailUrl(partId: string): Promise<string> {
  const cached = partThumbCache.get(partId);
  if (cached) return cached;

  ensureThumbBaker();
  if (!thumbRenderer || !thumbScene || !thumbCamera || !thumbAnchor) return '';

  thumbAnchor.clear();
  const built = buildPart3DGroup(partId, null);
  thumbAnchor.add(built.group);

  const box = new THREE.Box3().setFromObject(built.group);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(center);
  box.getSize(size);
  built.group.position.sub(center);
  built.group.rotation.y = 0.55;

  const radius = Math.max(size.x, size.y, size.z, 0.7) * 0.65;
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(17)) * 1.05;
  thumbCamera.position.set(0, dist * 0.64, dist * 0.88);
  thumbCamera.lookAt(0, 0, 0);

  thumbRenderer.setClearColor(0x000000, 0);
  thumbRenderer.render(thumbScene, thumbCamera);
  const url = thumbRenderer.domElement.toDataURL('image/png');
  partThumbCache.set(partId, url);
  return url;
}

export function clearPart3DThumbnailCache(partId?: string): void {
  if (partId) partThumbCache.delete(partId);
  else partThumbCache.clear();
}
