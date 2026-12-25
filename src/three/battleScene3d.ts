import * as THREE from 'three';
import { PART_BY_ID, RARITY_META, SPIRIT_SKILLS } from '../data/parts';
import {
  DASH_MIN_CHARGE,
  KO_POCKETS,
  type BattleState,
  type BeyEntity,
  type MangaImpactFX,
  type SpeedlinesFX,
} from '../game/physics';
import type { CustomStickerData, PartSlot, SpiritSkillDef } from '../types';
import { buildAssembledBey3D, buildPart3DGroup, type AssembledBey3D } from './beybladeModel';
import {
  createStudioEnvironment,
  getStadiumBowlTexture,
  getWoodWorkbenchTextures,
  makeAnodizedArmorMat,
  makeBrushedMetalMat,
} from './materials';

const BOWL_WORLD_RADIUS = 7.6;
const ARENA_SCALE = BOWL_WORLD_RADIUS / 205; // maps physics (-205..205) -> Three.js (-7.6..7.6)

function dishHeightAt(worldR: number): number {
  const frac = Math.min(1.08, Math.max(0, worldR / BOWL_WORLD_RADIUS));
  return Math.pow(frac, 2.05) * 1.82;
}

const spiritImageCache = new Map<string, HTMLImageElement>();
const spiritTexCache = new Map<string, THREE.Texture>();

export function preloadSpiritSprites3D(): void {
  const loader = new THREE.TextureLoader();
  for (const sk of Object.values(SPIRIT_SKILLS)) {
    if (!sk.spritePath) continue;
    if (!spiritImageCache.has(sk.spritePath)) {
      const img = new Image();
      img.src = sk.spritePath;
      spiritImageCache.set(sk.spritePath, img);
    }
    if (!spiritTexCache.has(sk.spritePath)) {
      const tex = loader.load(sk.spritePath);
      tex.colorSpace = THREE.SRGBColorSpace;
      spiritTexCache.set(sk.spritePath, tex);
    }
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

function getSpiritTexture(path: string): THREE.Texture | null {
  let tex = spiritTexCache.get(path);
  if (!tex && path) {
    tex = new THREE.TextureLoader().load(path);
    tex.colorSpace = THREE.SRGBColorSpace;
    spiritTexCache.set(path, tex);
  }
  return tex ?? null;
}

export interface BattleScene3DController {
  render(state: BattleState): void;
  screenToArenaCoords(clientX: number, clientY: number): { x: number; y: number };
  destroy(): void;
}

/**
 * 精工 3D Three.js 对战赛场渲染引擎（融合 方案 C 桌面实景玩具盘 + 方案 A 黄金齿轮竞技场 + 3D 动态运镜）：
 * - Zone 1 (low)：暖木工坊书桌 + 备用合金环木盒/螺丝刀 + 拉丝铝/亚克力战盘 + 橙青螺栓护栏
 * - Zone 2 (mid)：暗黑钛甲工作台 + 霓虹紫青网格盘 + 赛博氛围光
 * - Zone 3 (high)：精工钴蓝竞技场 + 48 齿黄金 X-treme 齿轮外轨 + 竞技场柱廊与聚光灯
 * - 真 3D 五层实体陀螺 + GLSL 刀锋高速残影 + 3D 能量拖尾/弹反护盾/元素漩涡/圣兽光柱 + 5 零件真实 3D 翻滚慢镜解体！
 */
export function createBattleScene3D(
  glCanvas: HTMLCanvasElement,
  fxCanvas: HTMLCanvasElement,
  opts: {
    riskLevel: 'low' | 'mid' | 'high';
    ringColor: string;
    playerPartIds: Record<PartSlot, string>;
    playerSticker: CustomStickerData | null;
    enemyPartIds: Record<PartSlot, string>;
  }
): BattleScene3DController {
  preloadSpiritSprites3D();

  const W = 640;
  const H = 480;
  glCanvas.width = W;
  glCanvas.height = H;
  fxCanvas.width = W;
  fxCanvas.height = H;

  const renderer = new THREE.WebGLRenderer({
    canvas: glCanvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = opts.riskLevel === 'low' ? 1.18 : 1.12;

  const scene = new THREE.Scene();
  const envTex = createStudioEnvironment(renderer);
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(38, W / H, 0.2, 120);
  camera.position.set(0, 14.5, 13.4);
  camera.lookAt(0, 0.4, 0.4);

  const fxCtx = fxCanvas.getContext('2d')!;
  const raycaster = new THREE.Raycaster();
  const bowlPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.45);
  const hitVec = new THREE.Vector3();

  // ==================== 1. ENVIRONMENT & THEMED STADIUM ====================
  buildThemedEnvironmentAndStadium(scene, opts.riskLevel);

  // ==================== 2. SCULPTED 3D BEYBLADES ====================
  const playerBey: AssembledBey3D = buildAssembledBey3D(opts.playerPartIds, opts.playerSticker);
  playerBey.root.scale.setScalar(0.76);
  scene.add(playerBey.root);

  const enemyBey: AssembledBey3D = buildAssembledBey3D(opts.enemyPartIds, null);
  enemyBey.root.scale.setScalar(0.76);
  scene.add(enemyBey.root);

  // Player glowing cyan ground ring + golden charge ring
  const playerRing = new THREE.Mesh(
    new THREE.RingGeometry(1.18, 1.38, 36),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
  );
  playerRing.rotation.x = -Math.PI / 2;
  scene.add(playerRing);

  const chargeArcGeo = new THREE.RingGeometry(1.42, 1.62, 36, 1, 0, Math.PI * 2);
  const chargeArcMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
  });
  const playerChargeRing = new THREE.Mesh(chargeArcGeo, chargeArcMat);
  playerChargeRing.rotation.x = -Math.PI / 2;
  scene.add(playerChargeRing);

  const enemyRing = new THREE.Mesh(
    new THREE.RingGeometry(1.12, 1.24, 32),
    new THREE.MeshBasicMaterial({ color: 0xfb7185, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
  );
  enemyRing.rotation.x = -Math.PI / 2;
  scene.add(enemyRing);

  // ==================== 3. 3D COMBAT VFX OBJECTS ====================
  // 3D Hexagonal Parry Shield Dome
  const parryShield = new THREE.Mesh(
    new THREE.CylinderGeometry(1.85, 2.05, 1.35, 6, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.36,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const parryWire = new THREE.Mesh(
    new THREE.CylinderGeometry(1.88, 2.08, 1.38, 6, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xe0f2fe, wireframe: true, transparent: true, opacity: 0.85 })
  );
  parryShield.add(parryWire);
  parryShield.visible = false;
  scene.add(parryShield);

  // 3D Aegis Reflect Barrier
  const aegisDome = new THREE.Mesh(
    new THREE.SphereGeometry(2.05, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshBasicMaterial({
      color: 0x10b981,
      wireframe: true,
      transparent: true,
      opacity: 0.72,
    })
  );
  aegisDome.visible = false;
  scene.add(aegisDome);

  // 3D Elemental Vortex & Summon Light Pillar + 3D Billboard Spirit Beast (player & enemy)
  const makeSpiritRig = () => {
    const vortexCanvas = document.createElement('canvas');
    vortexCanvas.width = 256;
    vortexCanvas.height = 256;
    const vctx = vortexCanvas.getContext('2d')!;
    vctx.translate(128, 128);
    for (let arm = 0; arm < 6; arm++) {
      const a0 = (arm * Math.PI * 2) / 6;
      vctx.strokeStyle = arm % 2 === 0 ? '#ffffff' : 'rgba(255,255,255,0.65)';
      vctx.lineWidth = arm % 2 === 0 ? 7 : 4;
      vctx.lineCap = 'round';
      vctx.beginPath();
      for (let s = 0; s <= 14; s++) {
        const f = s / 14;
        const r = 18 + f * 102;
        const a = a0 + f * 1.65;
        if (s === 0) vctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else vctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      vctx.stroke();
    }
    vctx.strokeStyle = '#ffffff';
    vctx.lineWidth = 4;
    vctx.beginPath();
    vctx.arc(0, 0, 114, 0, Math.PI * 2);
    vctx.stroke();
    const vortexTex = new THREE.CanvasTexture(vortexCanvas);

    const vortexMat = new THREE.MeshBasicMaterial({
      map: vortexTex,
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const vortex = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 5.6), vortexMat);
    vortex.rotation.x = -Math.PI / 2;
    vortex.visible = false;
    scene.add(vortex);

    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.55, 11, 24, 1, true), pillarMat);
    pillar.visible = false;
    scene.add(pillar);

    const spiritMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const spiritPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), spiritMat);
    spiritPlane.visible = false;
    scene.add(spiritPlane);

    return { vortex, vortexMat, pillar, pillarMat, spiritPlane, spiritMat };
  };
  const playerSpiritRig = makeSpiritRig();
  const enemySpiritRig = makeSpiritRig();

  // Dynamic 3D Aim Arrow & Enemy Red Telegraph Arrow (updated smoothly each frame)
  const aimGroup = new THREE.Group();
  const aimShaft = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.04, 1.0),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.88 })
  );
  const aimHead = new THREE.Mesh(
    new THREE.ConeGeometry(0.32, 0.65, 4),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.95 })
  );
  aimHead.rotation.x = Math.PI / 2;
  const aimRing = new THREE.Mesh(
    new THREE.RingGeometry(0.38, 0.52, 24),
    new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
  );
  aimRing.rotation.x = -Math.PI / 2;
  aimGroup.add(aimShaft, aimHead, aimRing);
  aimGroup.visible = false;
  scene.add(aimGroup);

  const enemyWarnGroup = new THREE.Group();
  const warnShaft = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.05, 1.0),
    new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.85 })
  );
  const warnHead = new THREE.Mesh(
    new THREE.ConeGeometry(0.34, 0.68, 4),
    new THREE.MeshBasicMaterial({ color: 0xf43f5e, transparent: true, opacity: 0.95 })
  );
  warnHead.rotation.x = Math.PI / 2;
  enemyWarnGroup.add(warnShaft, warnHead);
  enemyWarnGroup.visible = false;
  scene.add(enemyWarnGroup);

  // Motion Ribbon Trails (preallocated dynamic BufferGeometry ribbons!)
  const makeRibbon = (hex: number) => {
    const maxPts = 18;
    const positions = new Float32Array(maxPts * 2 * 3);
    const indices: number[] = [];
    for (let i = 0; i < maxPts - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    const mat = new THREE.MeshBasicMaterial({
      color: hex,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { mesh, geo, mat, positions, maxPts };
  };
  const playerRibbon = makeRibbon(0x22d3ee);
  const enemyRibbon = makeRibbon(0xfb7185);

  // Dynamic pools for 3D Shockwaves, Impact Bursts, Sparks, Crates, Lightning Arcs, and Burst Debris!
  const dynamicFxGroup = new THREE.Group();
  scene.add(dynamicFxGroup);

  // 3D Spark point cloud (zero-GC preallocated!)
  const MAX_SPARKS = 220;
  const sparkPositions = new Float32Array(MAX_SPARKS * 3);
  const sparkColors = new Float32Array(MAX_SPARKS * 3);
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(sparkColors, 3));
  const sparkMat = new THREE.PointsMaterial({
    size: 0.32,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sparkPoints = new THREE.Points(sparkGeo, sparkMat);
  sparkPoints.frustumCulled = false;
  scene.add(sparkPoints);

  // 3D Loot Crates map
  const crateMeshes = new Map<string, THREE.Group>();
  // 3D Burst KO 5-Part Debris Meshes
  const debrisMeshes: THREE.Group[] = [];
  let debrisBuilt = false;

  // Reusable shockwave pool
  const shockwavePool: THREE.Mesh[] = [];
  const swGeo = new THREE.TorusGeometry(1.0, 0.06, 8, 36);
  swGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(
      swGeo,
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    m.visible = false;
    scene.add(m);
    shockwavePool.push(m);
  }

  // Impact Starburst 3D Core pool
  const burstPool: THREE.Group[] = [];
  const burstCoreGeo = new THREE.OctahedronGeometry(0.45, 0);
  const burstSpikeGeo = new THREE.BoxGeometry(0.08, 0.08, 1.25);
  for (let i = 0; i < 6; i++) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(burstCoreGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    g.add(core);
    for (let s = 0; s < 8; s++) {
      const sp = new THREE.Mesh(
        burstSpikeGeo,
        new THREE.MeshBasicMaterial({ color: s % 2 === 0 ? 0xfbbf24 : 0xf43f5e, blending: THREE.AdditiveBlending, transparent: true })
      );
      const a = (s / 8) * Math.PI * 2;
      sp.rotation.y = a;
      sp.rotation.x = ((s % 3) - 1) * 0.4;
      g.add(sp);
    }
    g.visible = false;
    scene.add(g);
    burstPool.push(g);
  }

  // Lightning line pool
  const arcPool: THREE.Line[] = [];
  for (let i = 0; i < 8; i++) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(7 * 3), 3));
    const line = new THREE.Line(
      geo,
      new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.95 })
    );
    line.visible = false;
    scene.add(line);
    arcPool.push(line);
  }

  const updateRibbon = (
    rib: ReturnType<typeof makeRibbon>,
    b: BeyEntity,
    defaultColor: number
  ) => {
    const pts = b.trail;
    if (pts.length < 2 || !b.alive) {
      rib.mesh.visible = false;
      return;
    }
    rib.mesh.visible = true;
    rib.mat.color.set(b.activeSkill ? b.activeSkill.color : defaultColor);
    const count = Math.min(pts.length, rib.maxPts);
    for (let i = 0; i < rib.maxPts; i++) {
      const idx = Math.min(count - 1, i);
      const cur = pts[idx];
      const next = pts[Math.min(count - 1, idx + 1)];
      const prev = pts[Math.max(0, idx - 1)];
      const wx = cur.x * ARENA_SCALE;
      const wz = cur.y * ARENA_SCALE;
      const wy = dishHeightAt(Math.hypot(wx, wz)) + 0.42;

      const tx = (next.x - prev.x) || 1;
      const tz = (next.y - prev.y) || 0;
      const len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len;
      const nz = tx / len;
      const frac = i / Math.max(1, count - 1);
      const halfW = (b.dashBoostTimer > 0 ? 0.34 : 0.2) * frac;

      const base = i * 6;
      rib.positions[base] = wx + nx * halfW;
      rib.positions[base + 1] = wy;
      rib.positions[base + 2] = wz + nz * halfW;
      rib.positions[base + 3] = wx - nx * halfW;
      rib.positions[base + 4] = wy;
      rib.positions[base + 5] = wz - nz * halfW;
    }
    rib.geo.attributes.position.needsUpdate = true;
  };

  const updateSpiritRig = (
    rig: ReturnType<typeof makeSpiritRig>,
    b: BeyEntity,
    elapsed: number
  ) => {
    if (!b.alive || !b.activeSkill) {
      rig.vortex.visible = false;
      rig.pillar.visible = false;
      rig.spiritPlane.visible = false;
      return;
    }
    const sk = b.activeSkill;
    const wx = b.x * ARENA_SCALE;
    const wz = b.y * ARENA_SCALE;
    const wy = dishHeightAt(Math.hypot(wx, wz));
    const spinSign = b.stats.spin === 'right' ? 1 : -1;

    // 1. 3D Elemental Vortex under Beyblade
    rig.vortex.visible = true;
    rig.vortex.position.set(wx, wy + 0.14, wz);
    rig.vortex.rotation.z = -elapsed * 5.2 * spinSign;
    const vScale = sk.kind === 'gravity_domain' ? 1.55 : 1.0;
    rig.vortex.scale.setScalar(vScale);
    rig.vortexMat.color.set(sk.color);

    // 2. Vertical Light Pillar (first 0.95s of cast!)
    const totalDur = sk.duration + (b.stats.setEffects.includes('abyss_4pc') ? 1.0 : 0);
    const castAge = Math.max(0, totalDur - b.skillTimer);
    if (castAge < 1.05) {
      const p = castAge / 1.05;
      const alpha = p < 0.16 ? p / 0.16 : 1 - (p - 0.16) / 0.84;
      rig.pillar.visible = true;
      rig.pillar.position.set(wx, wy + 5.5, wz);
      rig.pillarMat.color.set(sk.color);
      rig.pillarMat.opacity = Math.max(0, alpha * 0.34);
    } else {
      rig.pillar.visible = false;
    }

    // 3. 3D Billboard Anime Spirit Beast surging cleanly behind/above the Beyblade!
    const spTex = getSpiritTexture(sk.spritePath);
    if (spTex) {
      rig.spiritPlane.visible = true;
      if (rig.spiritMat.map !== spTex) {
        rig.spiritMat.map = spTex;
        rig.spiritMat.needsUpdate = true;
      }
      const fade = b.skillTimer < 0.38 ? Math.max(0, b.skillTimer / 0.38) : 1;
      rig.spiritMat.opacity = fade * 0.94;
      rig.spiritPlane.position.set(wx, wy + 3.0 + Math.sin(elapsed * 6.5) * 0.22, wz - 0.8);
      rig.spiritPlane.lookAt(camera.position);
    }
  };

  // Project a 3D world point to 2D fxCanvas coordinates
  const projVec = new THREE.Vector3();
  const projectToScreen = (wx: number, wy: number, wz: number): { sx: number; sy: number } => {
    projVec.set(wx, wy, wz).project(camera);
    return {
      sx: (projVec.x * 0.5 + 0.5) * W,
      sy: (-projVec.y * 0.5 + 0.5) * H,
    };
  };

  const render = (state: BattleState) => {
    // 1. Dynamic 3D Camera Choreography!
    const cam = state.camera;
    const shakeX = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 0.045 : 0;
    const shakeY = state.shake > 0 ? (Math.random() - 0.5) * state.shake * 0.045 : 0;

    if (state.burstSlowMo) {
      // Dramatic low-angle orbiting slow-motion destruction camera!
      const p = 1 - state.burstSlowMo.timer / state.burstSlowMo.maxTimer;
      const orbitAng = p * 0.65;
      const fx = state.burstSlowMo.x * ARENA_SCALE * 0.55;
      const fz = state.burstSlowMo.y * ARENA_SCALE * 0.55;
      const dist = 14.5 - Math.sin(Math.min(1, p * 1.4) * Math.PI * 0.5) * 3.8;
      const elev = 10.6 - Math.sin(Math.min(1, p * 1.4) * Math.PI * 0.5) * 3.6;
      camera.position.set(
        fx + Math.sin(orbitAng) * dist + shakeX,
        elev + shakeY,
        fz + Math.cos(orbitAng) * dist
      );
      camera.lookAt(fx, 1.0, fz);
    } else {
      const baseDist = 18.8 / Math.max(0.95, cam.zoom);
      const pitchAng = state.phase === 'launch' ? 0.72 : 0.84; // Crisp 48° tactical 3/4 view!
      const focusX = cam.x * ARENA_SCALE * 0.85;
      const focusZ = cam.y * ARENA_SCALE * 0.85;
      camera.position.set(
        focusX + Math.sin(cam.roll * 4) * 1.6 + shakeX,
        Math.sin(pitchAng) * baseDist + shakeY,
        focusZ + Math.cos(pitchAng) * baseDist
      );
      camera.lookAt(focusX, 0.35, focusZ + 0.3);
      camera.rotation.z += cam.roll;
    }

    // 2. Sync 3D Beyblades onto parabolic curved stadium bowl!
    const syncBey = (bey3D: AssembledBey3D, b: BeyEntity, ringMesh: THREE.Mesh) => {
      bey3D.root.visible = b.alive;
      ringMesh.visible = b.alive;
      if (!b.alive) return;

      const wx = b.x * ARENA_SCALE;
      const wz = b.y * ARENA_SCALE;
      const wr = Math.hypot(wx, wz);
      const wy = dishHeightAt(wr);

      const rpmRatio = Math.max(0, Math.min(1, b.rpm / b.maxRpm));
      const wobbleAmp = rpmRatio < 0.38 ? (1 - rpmRatio / 0.38) * 0.28 : 0.03;
      const slopeTiltX = -(wz / BOWL_WORLD_RADIUS) * 0.24;
      const slopeTiltZ = (wx / BOWL_WORLD_RADIUS) * 0.24;
      const dashTiltX = b.vy * 0.00055;
      const dashTiltZ = -b.vx * 0.00055;

      bey3D.root.position.set(wx, wy + 0.04, wz);
      bey3D.root.rotation.x = slopeTiltX + dashTiltX + Math.sin(state.elapsed * 18) * wobbleAmp;
      bey3D.root.rotation.z = slopeTiltZ + dashTiltZ + Math.cos(state.elapsed * 16) * wobbleAmp;
      bey3D.spinGroup.rotation.y = -b.angle;
      bey3D.setSpinBlur(Math.max(0, (rpmRatio - 0.2) * 0.72));

      ringMesh.position.set(wx, wy + 0.07, wz);
    };

    syncBey(playerBey, state.player, playerRing);
    syncBey(enemyBey, state.enemy, enemyRing);

    // Player charge progress ring
    if (state.player.alive && state.player.dashCharge > 0.05) {
      const px = state.player.x * ARENA_SCALE;
      const pz = state.player.y * ARENA_SCALE;
      const py = dishHeightAt(Math.hypot(px, pz));
      playerChargeRing.visible = true;
      playerChargeRing.position.set(px, py + 0.09, pz);
      const isMax = state.player.dashCharge >= 0.95;
      chargeArcMat.color.setHex(isMax ? 0xfbbf24 : 0x7dd3fc);
      const s = 0.72 + state.player.dashCharge * 0.35;
      playerChargeRing.scale.setScalar(s);
    } else {
      playerChargeRing.visible = false;
    }

    // 3. Parry Shield & Aegis Dome
    if (state.player.alive && state.player.parryWindow > 0) {
      const px = state.player.x * ARENA_SCALE;
      const pz = state.player.y * ARENA_SCALE;
      parryShield.visible = true;
      parryShield.position.set(px, dishHeightAt(Math.hypot(px, pz)) + 0.78, pz);
      parryShield.rotation.y = state.elapsed * 4.5;
    } else {
      parryShield.visible = false;
    }

    const aegisOwner =
      state.player.activeSkill?.kind === 'aegis_reflect'
        ? state.player
        : state.enemy.activeSkill?.kind === 'aegis_reflect'
        ? state.enemy
        : null;
    if (aegisOwner && aegisOwner.alive) {
      const ax = aegisOwner.x * ARENA_SCALE;
      const az = aegisOwner.y * ARENA_SCALE;
      aegisDome.visible = true;
      aegisDome.position.set(ax, dishHeightAt(Math.hypot(ax, az)) + 0.1, az);
      aegisDome.rotation.y = state.elapsed * 2.2;
    } else {
      aegisDome.visible = false;
    }

    // 4. Elemental Vortex + Light Pillar + 3D Spirit Beast Billboard
    updateSpiritRig(playerSpiritRig, state.player, state.elapsed);
    updateSpiritRig(enemySpiritRig, state.enemy, state.elapsed);

    // 5. 3D Aim Arrow (grows with dashCharge!) & Enemy Telegraph
    if (state.phase === 'fighting' && state.aimActive && state.player.alive) {
      const p = state.player;
      let tx = state.aimX;
      let ty = state.aimY;
      const isMax = p.dashCharge >= 0.95;
      let colHex = isMax ? 0xfbbf24 : 0x22d3ee;

      if (state.enemy.alive && Math.hypot(state.enemy.x - tx, state.enemy.y - ty) < 36) {
        tx = state.enemy.x;
        ty = state.enemy.y;
        colHex = isMax ? 0xfbbf24 : 0xfb7185;
      }
      const dx = tx - p.x;
      const dy = ty - p.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 14) {
        const reach = (46 + p.dashCharge * 128) * ARENA_SCALE;
        const ux = dx / dist;
        const uy = dy / dist;
        const sx = p.x * ARENA_SCALE;
        const sz = p.y * ARENA_SCALE;
        const ex = sx + ux * reach;
        const ez = sz + uy * reach;
        const midX = (sx + ex) * 0.5;
        const midZ = (sz + ez) * 0.5;
        const sy = dishHeightAt(Math.hypot(midX, midZ)) + 0.38;
        const ey = dishHeightAt(Math.hypot(ex, ez)) + 0.38;

        aimGroup.visible = true;
        (aimShaft.material as THREE.MeshBasicMaterial).color.setHex(colHex);
        (aimHead.material as THREE.MeshBasicMaterial).color.setHex(colHex);
        (aimRing.material as THREE.MeshBasicMaterial).color.setHex(colHex);
        const ready = p.dashCharge >= DASH_MIN_CHARGE;
        (aimShaft.material as THREE.MeshBasicMaterial).opacity = ready ? 0.9 : 0.25;
        (aimHead.material as THREE.MeshBasicMaterial).opacity = ready ? 0.95 : 0.3;

        aimShaft.scale.set(1, 1, Math.max(0.2, reach - 0.65));
        aimShaft.position.set(midX, sy, midZ);
        aimShaft.rotation.y = Math.atan2(ux, uy);

        aimHead.position.set(ex, ey, ez);
        aimHead.rotation.set(Math.PI / 2, 0, -Math.atan2(ux, uy));

        aimRing.position.set(ex, ey - 0.12, ez);
      } else {
        aimGroup.visible = false;
      }
    } else {
      aimGroup.visible = false;
    }

    if (state.phase === 'fighting' && state.enemyTelegraph && state.enemy.alive) {
      const e = state.enemy;
      const tg = state.enemyTelegraph;
      const dx = tg.targetX - e.x;
      const dy = tg.targetY - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 16) {
        const reach = Math.min(dist, 145) * ARENA_SCALE;
        const ux = dx / dist;
        const uy = dy / dist;
        const sx = e.x * ARENA_SCALE;
        const sz = e.y * ARENA_SCALE;
        const ex = sx + ux * reach;
        const ez = sz + uy * reach;
        const midY = dishHeightAt(Math.hypot((sx + ex) * 0.5, (sz + ez) * 0.5)) + 0.42;
        enemyWarnGroup.visible = true;
        warnShaft.scale.set(1, 1, Math.max(0.2, reach - 0.6));
        warnShaft.position.set((sx + ex) * 0.5, midY, (sz + ez) * 0.5);
        warnShaft.rotation.y = Math.atan2(ux, uy);
        warnHead.position.set(ex, midY, ez);
        warnHead.rotation.set(Math.PI / 2, 0, -Math.atan2(ux, uy));
      } else {
        enemyWarnGroup.visible = false;
      }
    } else {
      enemyWarnGroup.visible = false;
    }

    // 6. 3D Motion Ribbons
    updateRibbon(playerRibbon, state.player, 0x22d3ee);
    updateRibbon(enemyRibbon, state.enemy, 0xfb7185);

    // 7. 3D Loot Crates
    const liveCrateIds = new Set(state.crates.map((c) => c.id));
    for (const [cid, mesh] of crateMeshes.entries()) {
      if (!liveCrateIds.has(cid)) {
        dynamicFxGroup.remove(mesh);
        crateMeshes.delete(cid);
      }
    }
    for (const c of state.crates) {
      let mesh = crateMeshes.get(c.id);
      if (!mesh) {
        const part = PART_BY_ID[c.partId];
        const rar = RARITY_META[part?.rarity ?? 'rare'];
        const col = new THREE.Color(rar.color).getHex();
        mesh = new THREE.Group();
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(0.75, 0.75, 0.75),
          makeAnodizedArmorMat(col, { metalness: 0.65, roughness: 0.2, emissive: col, emissiveIntensity: 0.45 })
        );
        box.castShadow = true;
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.62, 0.04, 8, 24),
          new THREE.MeshBasicMaterial({ color: col })
        );
        ring.rotation.x = Math.PI / 2;
        mesh.add(box, ring);
        dynamicFxGroup.add(mesh);
        crateMeshes.set(c.id, mesh);
      }
      const cx = c.x * ARENA_SCALE;
      const cz = c.y * ARENA_SCALE;
      mesh.position.set(cx, dishHeightAt(Math.hypot(cx, cz)) + 0.55 + Math.sin(c.pulse) * 0.16, cz);
      mesh.rotation.y = state.elapsed * 2.2;
    }

    // 8. 3D Shockwaves
    for (let i = 0; i < shockwavePool.length; i++) {
      const m = shockwavePool[i];
      const sw = state.shockwaves[i];
      if (!sw) {
        m.visible = false;
        continue;
      }
      m.visible = true;
      const wx = sw.x * ARENA_SCALE;
      const wz = sw.y * ARENA_SCALE;
      m.position.set(wx, dishHeightAt(Math.hypot(wx, wz)) + 0.32, wz);
      m.scale.setScalar(Math.max(0.2, sw.radius * ARENA_SCALE));
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.set(sw.color);
      mat.opacity = Math.max(0, sw.life / sw.maxLife) * 0.85;
    }

    // 9. 3D White-Hot Impact Bursts
    for (let i = 0; i < burstPool.length; i++) {
      const g = burstPool[i];
      const b = state.impactBursts[i];
      if (!b) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      const t = 1 - b.life / b.maxLife;
      const wx = b.x * ARENA_SCALE;
      const wz = b.y * ARENA_SCALE;
      g.position.set(wx, dishHeightAt(Math.hypot(wx, wz)) + 0.85, wz);
      g.rotation.y = b.rotation + t * 1.4;
      g.scale.setScalar(Math.max(0.2, b.radius * ARENA_SCALE * (0.45 + t * 0.75)));
    }

    // 10. 3D Sparks Point Cloud
    const sparkCount = Math.min(MAX_SPARKS, state.particles.length);
    const tmpCol = new THREE.Color();
    for (let i = 0; i < MAX_SPARKS; i++) {
      if (i < sparkCount) {
        const p = state.particles[i];
        const wx = p.x * ARENA_SCALE;
        const wz = p.y * ARENA_SCALE;
        const lifeFrac = p.life / p.maxLife;
        const wy = dishHeightAt(Math.hypot(wx, wz)) + 0.45 + Math.sin(lifeFrac * Math.PI) * 1.65;
        sparkPositions[i * 3] = wx;
        sparkPositions[i * 3 + 1] = wy;
        sparkPositions[i * 3 + 2] = wz;
        tmpCol.set(p.color);
        sparkColors[i * 3] = tmpCol.r;
        sparkColors[i * 3 + 1] = tmpCol.g;
        sparkColors[i * 3 + 2] = tmpCol.b;
      } else {
        sparkPositions[i * 3 + 1] = -999;
      }
    }
    sparkGeo.attributes.position.needsUpdate = true;
    sparkGeo.attributes.color.needsUpdate = true;

    // 11. 3D Energy Lightning Arcs + Spin-Steal Beam
    const allArcs = [...state.energyArcs];
    if (state.spinStealBeam) {
      allArcs.push({
        x1: state.spinStealBeam.fromX,
        y1: state.spinStealBeam.fromY,
        x2: state.spinStealBeam.toX,
        y2: state.spinStealBeam.toY,
        life: state.spinStealBeam.timer,
        maxLife: 0.3,
        color: state.spinStealBeam.color,
        seed: state.elapsed * 22,
      });
    }
    for (let i = 0; i < arcPool.length; i++) {
      const line = arcPool[i];
      const arc = allArcs[i];
      if (!arc) {
        line.visible = false;
        continue;
      }
      line.visible = true;
      const arr = line.geometry.attributes.position.array as Float32Array;
      for (let s = 0; s < 7; s++) {
        const f = s / 6;
        const j = s === 0 || s === 6 ? 0 : Math.sin(arc.seed + s * 9.3) * 0.42;
        const wx = (arc.x1 + (arc.x2 - arc.x1) * f) * ARENA_SCALE + j;
        const wz = (arc.y1 + (arc.y2 - arc.y1) * f) * ARENA_SCALE - j * 0.6;
        const wy = dishHeightAt(Math.hypot(wx, wz)) + 0.85 + Math.sin(f * Math.PI) * 0.65;
        arr[s * 3] = wx;
        arr[s * 3 + 1] = wy;
        arr[s * 3 + 2] = wz;
      }
      line.geometry.attributes.position.needsUpdate = true;
      (line.material as THREE.LineBasicMaterial).color.set(arc.color);
      (line.material as THREE.LineBasicMaterial).opacity = Math.max(0, arc.life / arc.maxLife);
    }

    // 12. Real 3D 5-Part Tumbling Burst KO Debris!
    if (state.debris.length > 0 && !debrisBuilt) {
      debrisBuilt = true;
      for (const d of state.debris) {
        const built = buildPart3DGroup(d.partId, null);
        built.group.scale.setScalar(0.76);
        dynamicFxGroup.add(built.group);
        debrisMeshes.push(built.group);
      }
    }
    for (let i = 0; i < debrisMeshes.length && i < state.debris.length; i++) {
      const d = state.debris[i];
      const m = debrisMeshes[i];
      const wx = d.x * ARENA_SCALE;
      const wz = d.y * ARENA_SCALE;
      const wy = dishHeightAt(Math.hypot(wx, wz)) + d.z * ARENA_SCALE * 1.1 + 0.15;
      m.position.set(wx, wy, wz);
      m.rotation.set(d.angle * 0.7, d.angle, d.angle * 0.45);
    }

    // Render 3D WebGL frame!
    renderer.render(scene, camera);

    // 13. Render crisp 2D Screen-Space Anime FX & HUD Overlay (speedlines, manga impact, markers, cut-in, launch bar)
    drawScreenOverlay2D(fxCtx, W, H, state, projectToScreen);
  };

  const screenToArenaCoords = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = glCanvas.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / (rect.width || 1)) * 2 - 1;
    const ndcY = -(((clientY - rect.top) / (rect.height || 1)) * 2 - 1);
    raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    if (raycaster.ray.intersectPlane(bowlPlane, hitVec)) {
      return {
        x: hitVec.x / ARENA_SCALE,
        y: hitVec.z / ARENA_SCALE,
      };
    }
    return { x: 0, y: 0 };
  };

  return {
    render,
    screenToArenaCoords,
    destroy() {
      envTex.dispose();
      renderer.dispose();
    },
  };
}

/**
 * 构建 3 个赛场专属高精 3D 竞技场环境与立体碗盘
 */
function buildThemedEnvironmentAndStadium(scene: THREE.Scene, riskLevel: 'low' | 'mid' | 'high'): void {
  const dishTex = getStadiumBowlTexture(riskLevel);

  // Curved parabolic stadium dish with exact planar UVs
  const rings = 26;
  const segs = 72;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let ri = 0; ri <= rings; ri++) {
    const frac = ri / rings;
    const r = frac * BOWL_WORLD_RADIUS;
    const y = dishHeightAt(r);
    for (let si = 0; si <= segs; si++) {
      const a = (si / segs) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      positions.push(x, y, z);
      uvs.push(0.5 + x / (BOWL_WORLD_RADIUS * 2), 0.5 + z / (BOWL_WORLD_RADIUS * 2));
    }
  }
  for (let ri = 0; ri < rings; ri++) {
    for (let si = 0; si < segs; si++) {
      const a = ri * (segs + 1) + si;
      const b = (ri + 1) * (segs + 1) + si;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, c, b, a, d, c);
    }
  }
  const dishGeo = new THREE.BufferGeometry();
  dishGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  dishGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  dishGeo.setIndex(indices);
  dishGeo.computeVertexNormals();

  const dishMat =
    riskLevel === 'low'
      ? new THREE.MeshPhysicalMaterial({
          map: dishTex,
          metalness: 0.42,
          roughness: 0.26,
          clearcoat: 0.85,
          clearcoatRoughness: 0.16,
          envMapIntensity: 1.25,
          side: THREE.DoubleSide,
        })
      : riskLevel === 'mid'
      ? new THREE.MeshStandardMaterial({
          map: dishTex,
          metalness: 0.68,
          roughness: 0.28,
          envMapIntensity: 1.15,
          side: THREE.DoubleSide,
        })
      : new THREE.MeshPhysicalMaterial({
          map: dishTex,
          metalness: 0.48,
          roughness: 0.24,
          clearcoat: 0.6,
          envMapIntensity: 1.3,
          side: THREE.DoubleSide,
        });

  const dishMesh = new THREE.Mesh(dishGeo, dishMat);
  dishMesh.receiveShadow = true;
  scene.add(dishMesh);

  // Outer sculpted stadium housing collar
  const housingMat =
    riskLevel === 'low'
      ? makeBrushedMetalMat(0xb8c7d9, 0.82, 0.28)
      : riskLevel === 'mid'
      ? makeBrushedMetalMat(0x1e293b, 0.85, 0.26)
      : makeBrushedMetalMat(0x1e3a5f, 0.75, 0.28);

  const housing = new THREE.Mesh(new THREE.TorusGeometry(BOWL_WORLD_RADIUS + 0.42, 0.56, 16, 72), housingMat);
  housing.rotation.x = Math.PI / 2;
  housing.position.y = 1.88;
  housing.receiveShadow = true;
  housing.castShadow = true;
  scene.add(housing);

  // Outer solid skirt wall down to ground
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(BOWL_WORLD_RADIUS + 0.85, BOWL_WORLD_RADIUS + 1.05, 1.95, 64, 1, true),
    housingMat
  );
  skirt.position.y = 0.96;
  scene.add(skirt);

  // Segmented Rim Bumpers (with exact KO_POCKETS openings!)
  const chromeBolt = makeBrushedMetalMat(0xe2e8f0, 0.95, 0.16);
  const segCount = 12;
  for (let i = 0; i < segCount; i++) {
    const a0 = (i * Math.PI * 2) / segCount - Math.PI;
    const arcLen = (Math.PI * 2) / segCount - 0.12;
    const mid = a0 + arcLen * 0.5;
    let inPocket = false;
    for (const p of KO_POCKETS) {
      let diff = mid - p.center;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) <= p.halfArc + 0.12) inPocket = true;
    }
    if (inPocket) continue;

    const bumperCol =
      riskLevel === 'low'
        ? i % 2 === 0
          ? 0xf97316
          : 0x0284c7
        : riskLevel === 'mid'
        ? i % 2 === 0
          ? 0x06b6d4
          : 0x9333ea
        : i % 2 === 0
        ? 0xf59e0b
        : 0x2563eb;

    const railGeo = new THREE.TorusGeometry(BOWL_WORLD_RADIUS + 0.5, 0.28, 12, 20, arcLen);
    const rail = new THREE.Mesh(
      railGeo,
      makeAnodizedArmorMat(bumperCol, {
        metalness: 0.45,
        roughness: 0.22,
        emissive: riskLevel === 'mid' ? bumperCol : 0x000000,
        emissiveIntensity: riskLevel === 'mid' ? 0.32 : 0,
      })
    );
    rail.rotation.x = Math.PI / 2;
    rail.rotation.z = -a0;
    rail.position.y = 2.38;
    rail.castShadow = true;
    scene.add(rail);

    // Chrome hex bolts at bumper ends
    const boltA = a0 + 0.06;
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.18, 6), chromeBolt);
    bolt.position.set(Math.cos(boltA) * (BOWL_WORLD_RADIUS + 0.5), 2.66, Math.sin(boltA) * (BOWL_WORLD_RADIUS + 0.5));
    scene.add(bolt);
  }

  // Red KO Pocket warning gates
  for (const p of KO_POCKETS) {
    const koGlow = new THREE.Mesh(
      new THREE.TorusGeometry(BOWL_WORLD_RADIUS + 0.45, 0.12, 8, 16, p.halfArc * 2),
      new THREE.MeshBasicMaterial({ color: 0xf43f5e })
    );
    koGlow.rotation.x = Math.PI / 2;
    koGlow.rotation.z = -(p.center - p.halfArc);
    koGlow.position.y = 2.22;
    scene.add(koGlow);
  }

  // ==================== ZONE-SPECIFIC DIORAMA & LIGHTING ====================
  if (riskLevel === 'low') {
    // 方案 C：微缩暖木工坊书桌实景（木纹桌面 + 零件收纳木盒 + 备用合金环 + 精密螺丝刀！）
    scene.background = new THREE.Color(0x2a1b12);
    scene.fog = new THREE.Fog(0x2a1b12, 24, 58);

    scene.add(new THREE.AmbientLight(0xfef3c7, 0.72));
    const deskLamp = new THREE.DirectionalLight(0xffedd5, 2.7);
    deskLamp.position.set(-10, 16, 10);
    deskLamp.castShadow = true;
    deskLamp.shadow.mapSize.set(1024, 1024);
    deskLamp.shadow.camera.near = 2;
    deskLamp.shadow.camera.far = 42;
    deskLamp.shadow.camera.left = -14;
    deskLamp.shadow.camera.right = 14;
    deskLamp.shadow.camera.top = 14;
    deskLamp.shadow.camera.bottom = -14;
    scene.add(deskLamp);

    const coolRim = new THREE.DirectionalLight(0x7dd3fc, 1.35);
    coolRim.position.set(12, 10, -8);
    scene.add(coolRim);

    const { map: woodMap, roughnessMap: woodRough } = getWoodWorkbenchTextures();
    const desk = new THREE.Mesh(
      new THREE.PlaneGeometry(66, 66),
      new THREE.MeshStandardMaterial({ map: woodMap, roughnessMap: woodRough, roughness: 0.68, metalness: 0.06 })
    );
    desk.rotation.x = -Math.PI / 2;
    desk.receiveShadow = true;
    scene.add(desk);

    // Background wooden parts organizer tray + gleaming CNC spare rings + screwdriver!
    const tray = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 1.0, 3.8),
      new THREE.MeshStandardMaterial({ color: 0x452716, roughness: 0.72 })
    );
    tray.position.set(-10.6, 0.5, -7.5);
    tray.rotation.y = 0.34;
    tray.castShadow = true;
    tray.receiveShadow = true;
    scene.add(tray);

    const spareMetal = makeBrushedMetalMat(0xe2e8f0, 0.94, 0.2);
    [
      [-10.4, -3.4],
      [-8.5, -4.3],
      [-7.2, -8.8],
    ].forEach(([sx, sz]) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.22, 12, 24), spareMetal);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(sx, 0.22, sz);
      ring.castShadow = true;
      scene.add(ring);
    });

    // Precision screwdriver resting on workbench
    const driverGroup = new THREE.Group();
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.2, 2.2, 12),
      makeAnodizedArmorMat(0x1e293b, { metalness: 0.2, roughness: 0.5 })
    );
    handle.rotation.z = Math.PI / 2;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.8, 10), spareMetal);
    rod.rotation.z = Math.PI / 2;
    rod.position.x = 2.4;
    driverGroup.add(handle, rod);
    driverGroup.position.set(-10.8, 0.24, 0.8);
    driverGroup.rotation.y = 0.52;
    scene.add(driverGroup);
  } else if (riskLevel === 'mid') {
    // 地下暗盘：赛博深空工作台 + 紫青能量柱
    scene.background = new THREE.Color(0x090c18);
    scene.fog = new THREE.Fog(0x090c18, 22, 54);

    scene.add(new THREE.AmbientLight(0x93c5fd, 0.65));
    const key = new THREE.DirectionalLight(0xe0f2fe, 2.2);
    key.position.set(8, 16, 10);
    key.castShadow = true;
    scene.add(key);

    const pCyan = new THREE.PointLight(0x22d3ee, 16, 30);
    pCyan.position.set(-8, 6, 4);
    scene.add(pCyan);
    const pViolet = new THREE.PointLight(0xa855f7, 16, 30);
    pViolet.position.set(8, 6, -4);
    scene.add(pViolet);

    const grid = new THREE.GridHelper(60, 44, 0x7c3aed, 0x131b30);
    grid.position.y = -0.02;
    scene.add(grid);
  } else {
    // 方案 A：飓风圣兽遗迹 · 精工金属黄金齿轮竞技场（Beyblade X X-treme Gear Rail + 聚光灯柱廊！）
    scene.background = new THREE.Color(0x0b1326);
    scene.fog = new THREE.Fog(0x0b1326, 24, 62);

    scene.add(new THREE.AmbientLight(0xdbeafe, 0.78));
    const arenaKey = new THREE.DirectionalLight(0xfffbeb, 2.6);
    arenaKey.position.set(10, 18, 11);
    arenaKey.castShadow = true;
    scene.add(arenaKey);

    const goldRim = new THREE.PointLight(0xfbbf24, 18, 34);
    goldRim.position.set(0, 7, -10);
    scene.add(goldRim);
    const cyanRim = new THREE.DirectionalLight(0x38bdf8, 1.8);
    cyanRim.position.set(-12, 8, -8);
    scene.add(cyanRim);

    // 48-Tooth Golden X-treme Gear Rail encircling the inner bowl wall!
    const goldRailMat = makeBrushedMetalMat(0xf59e0b, 0.92, 0.22);
    const cogCount = 48;
    const cogGeo = new THREE.BoxGeometry(0.32, 0.34, 0.42);
    for (let i = 0; i < cogCount; i++) {
      const a = (i * Math.PI * 2) / cogCount;
      const cog = new THREE.Mesh(cogGeo, goldRailMat);
      cog.position.set(Math.cos(a) * (BOWL_WORLD_RADIUS - 0.16), 1.88, Math.sin(a) * (BOWL_WORLD_RADIUS - 0.16));
      cog.rotation.y = -a;
      scene.add(cog);
    }

    // Colosseum outer floor & tournament spotlights pillars
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(36, 48),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.65, metalness: 0.35 })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8 + 0.25;
      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.42, 0.55, 13, 10),
        makeBrushedMetalMat(0x1e293b, 0.72, 0.35)
      );
      pillar.position.set(Math.cos(a) * 14.5, 6.5, Math.sin(a) * 14.5);
      scene.add(pillar);

      const capGlow = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 12, 10),
        new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xfbbf24 : 0x38bdf8 })
      );
      capGlow.position.set(Math.cos(a) * 14.5, 13.2, Math.sin(a) * 14.5);
      scene.add(capGlow);
    }
  }
}

/**
 * 2D 屏幕空间动漫叠加层（仅绘制锐利文字标牌、速度线、漫画闪帧、发射条与电影黑边）
 */
function drawScreenOverlay2D(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: BattleState,
  projectToScreen: (wx: number, wy: number, wz: number) => { sx: number; sy: number }
): void {
  ctx.clearRect(0, 0, width, height);

  // 1. Manga Impact Frame (2-3 frames high-contrast flash)
  if (state.mangaImpact) {
    drawMangaImpact2D(ctx, width, height, state.mangaImpact, projectToScreen);
  }

  // 2. Radial Anime Speedlines
  if (state.speedlines) {
    drawSpeedlines2D(ctx, width, height, state.speedlines, state.elapsed);
  }

  // 3. Player "我方 ▼" & Enemy "敌" screen-projected beacons (never lose track in 3D!)
  if (state.player.alive) {
    const px = state.player.x * ARENA_SCALE;
    const pz = state.player.y * ARENA_SCALE;
    const py = dishHeightAt(Math.hypot(px, pz)) + 2.35;
    const { sx, sy } = projectToScreen(px, py, pz);
    const bob = Math.sin(state.elapsed * 7) * 2.5;
    ctx.save();
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#0284c7';
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(sx - 20, sy - 24 + bob, 40, 18, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.moveTo(sx, sy + 1 + bob);
    ctx.lineTo(sx - 5.5, sy - 6 + bob);
    ctx.lineTo(sx + 5.5, sy - 6 + bob);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 10px "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(state.phase === 'launch' ? '你' : '我方', sx, sy - 11 + bob);
    ctx.restore();
  }

  if (state.enemy.alive) {
    const ex = state.enemy.x * ARENA_SCALE;
    const ez = state.enemy.y * ARENA_SCALE;
    const ey = dishHeightAt(Math.hypot(ex, ez)) + 2.2;
    const { sx, sy } = projectToScreen(ex, ey, ez);
    ctx.save();
    ctx.fillStyle = 'rgba(159, 18, 57, 0.85)';
    ctx.strokeStyle = 'rgba(253, 164, 175, 0.8)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(sx - 11, sy - 18, 22, 14, 4);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffe4e6';
    ctx.font = '800 9px "PingFang SC", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('敌', sx, sy - 8);
    ctx.restore();
  }

  // 4. Floating Combat Callouts projected from 3D world coords
  for (const f of state.floatingTexts) {
    const fx = f.x * ARENA_SCALE;
    const fz = f.y * ARENA_SCALE;
    const fy = dishHeightAt(Math.hypot(fx, fz)) + 2.2;
    const { sx, sy } = projectToScreen(fx, fy, fz);
    const alpha = Math.min(1, (f.life / f.maxLife) * 1.6);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `900 ${Math.round(15 * f.scale)}px "PingFang SC", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = 'rgba(7, 11, 20, 0.95)';
    ctx.strokeText(f.text, sx, sy);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, sx, sy);
    ctx.restore();
  }

  // 5. Top-right Arena Name & Match Timer badge
  ctx.save();
  ctx.fillStyle = 'rgba(9, 13, 24, 0.82)';
  ctx.strokeStyle = state.zone.ringColor;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(width - 118, 12, 106, 34, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = state.zone.ringColor;
  ctx.font = '900 11px "PingFang SC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(state.zone.name, width - 65, 26);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 10px monospace';
  ctx.fillText(`TIME ${state.elapsed.toFixed(1)}s`, width - 65, 40);
  ctx.restore();

  // 6. Side-wing active spirit timer pills
  if (state.player.activeSkill) {
    drawSideSpiritBadge(ctx, 14, height * 0.5, state.player.activeSkill, state.player.skillTimer);
  }
  if (state.enemy.activeSkill) {
    drawSideSpiritBadge(ctx, width - 114, height * 0.5, state.enemy.activeSkill, state.enemy.skillTimer);
  }

  // 7. Bottom hint bar
  if (state.phase === 'fighting' && !state.burstSlowMo) {
    ctx.save();
    ctx.fillStyle = 'rgba(7, 11, 20, 0.72)';
    ctx.beginPath();
    ctx.roundRect(10, height - 30, 294, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 11px "PingFang SC", system-ui, sans-serif';
    ctx.fillText('按住 3D 盘面拖动瞄准→松手冲刺（蓄能越久冲越远）', 18, height - 15);
    ctx.restore();
  }

  // 8. Launch Timing Gauge
  if (state.phase === 'launch') {
    const barW = Math.min(310, width * 0.72);
    const barH = 22;
    const bx = (width - barW) / 2;
    const by = height - 78;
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

  // 9. Top 54px Spirit Cut-In Banner
  if (state.cutIn) {
    const cutIn = state.cutIn;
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
    const img = getSpiritImage(cutIn.skill.spritePath);
    if (img) {
      const iconX = cutIn.owner === 'player' ? width * 0.22 : width * 0.78;
      ctx.drawImage(img, iconX - 24, 3, 48, 48);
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

  // 10. Burst KO Cinema Letterbox
  if (state.burstSlowMo) {
    const slowMo = state.burstSlowMo;
    const progress = 1 - slowMo.timer / slowMo.maxTimer;
    const barIn = Math.min(1, progress / 0.14);
    const barH = Math.round(34 * barIn);
    ctx.save();
    ctx.fillStyle = 'rgba(4, 7, 15, 0.92)';
    ctx.fillRect(0, 0, width, barH);
    ctx.fillRect(0, height - barH, width, barH);
    if (barIn > 0.6) {
      ctx.fillStyle = slowMo.winner === 'player' ? '#fbbf24' : '#fb7185';
      ctx.font = 'italic 900 15px "PingFang SC", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        slowMo.winner === 'player'
          ? '★ BURST FINISH · 3D 破锁爆裂解体慢镜特写 ★'
          : '✖ BURST KO · 我方陀螺破锁解体 ✖',
        width / 2,
        barH - 11
      );
      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 11px monospace';
      ctx.fillText('3D SLOW-MOTION DESTRUCTION', width / 2, height - barH + 21);
    }
    ctx.restore();
  }
}

function drawSideSpiritBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  skill: SpiritSkillDef,
  remainSec: number
): void {
  ctx.save();
  ctx.fillStyle = 'rgba(7, 11, 20, 0.88)';
  ctx.strokeStyle = skill.color;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.roundRect(x, y - 16, 100, 32, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = skill.accentColor;
  ctx.font = '900 10px "PingFang SC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(skill.spiritName, x + 50, y - 3);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 10px monospace';
  ctx.fillText(`${remainSec.toFixed(1)}s`, x + 50, y + 10);
  ctx.restore();
}

function drawSpeedlines2D(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fx: SpeedlinesFX,
  elapsed: number
): void {
  const frac = Math.max(0, fx.timer / fx.maxTimer);
  const alpha = Math.min(1, frac * 1.5) * fx.intensity * 0.58;
  if (alpha <= 0.02) return;

  const cx = width / 2;
  const cy = height / 2;
  const maxR = Math.hypot(cx, cy) * 1.08;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.globalAlpha = alpha;
  for (let i = 0; i < 36; i++) {
    const jitter = Math.sin(i * 17.3 + Math.floor(elapsed * 28) * 1.7);
    const a = (i * Math.PI * 2) / 36 + jitter * 0.035;
    const innerR = Math.min(width, height) * (0.39 + ((i * 7) % 5) * 0.035);
    ctx.fillStyle = i % 3 === 0 ? '#ffffff' : fx.color;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * innerR, Math.sin(a) * innerR);
    ctx.lineTo(Math.cos(a - 0.011) * maxR, Math.sin(a - 0.011) * maxR);
    ctx.lineTo(Math.cos(a + 0.011) * maxR, Math.sin(a + 0.011) * maxR);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawMangaImpact2D(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fx: MangaImpactFX,
  projectToScreen: (wx: number, wy: number, wz: number) => { sx: number; sy: number }
): void {
  const frac = Math.max(0, fx.timer / fx.maxTimer);
  if (frac <= 0.01) return;
  const wx = fx.x * ARENA_SCALE;
  const wz = fx.y * ARENA_SCALE;
  const { sx, sy } = projectToScreen(wx, dishHeightAt(Math.hypot(wx, wz)) + 0.8, wz);
  const maxR = Math.hypot(width, height);

  ctx.save();
  ctx.globalAlpha = frac * 0.28;
  ctx.fillStyle = frac > 0.55 ? fx.accent : fx.color;
  ctx.fillRect(0, 0, width, height);

  ctx.translate(sx, sy);
  ctx.globalAlpha = frac * 0.78;
  for (let i = 0; i < 20; i++) {
    const a = (i * Math.PI * 2) / 20 + fx.seed;
    const inner = 56 + ((i * 17) % 34);
    const spread = i % 2 === 0 ? 0.042 : 0.022;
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
