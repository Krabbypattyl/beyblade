import * as THREE from 'three';
import type { CustomStickerData, PartSlot } from '../types';
import { buildAssembledBey3D, type AssembledBey3D } from './beybladeModel';
import { createStudioEnvironment, makeBrushedMetalMat } from './materials';

export interface Garage3DController {
  setBuild(partIds: Record<PartSlot, string>, customSticker: CustomStickerData | null, activeSlot?: PartSlot): void;
  setActiveSlot(slot: PartSlot): void;
  setGap(gapVoxels: number): void;
  setAutoSpin(radPerSec: number): void;
  destroy(): void;
}

/**
 * 精雕模型展示级 Three.js 3D 改装工坊：
 * - CNC 同心拉丝发光旋转展台 + 中央蓝色全息定位激光束
 * - Studio HDRI 金属反射 + 暖金主光 / 冰青轮廓光双色棚拍布光
 * - 支持 360° 拖拽旋转、俯仰观察与 5 层完整实体零件滑块悬空拆解
 */
export function createGarageStage3D(
  canvas: HTMLCanvasElement,
  initial: {
    partIds: Record<PartSlot, string>;
    customSticker: CustomStickerData | null;
    activeSlot: PartSlot;
    gap: number;
    autoSpin: number;
  }
): Garage3DController {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.22;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0a101d);
  scene.fog = new THREE.Fog(0x0a101d, 10, 26);

  const envTex = createStudioEnvironment(renderer);
  scene.environment = envTex;

  const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);

  // Studio 3-point lighting (Warm Amber Key + Electric Cyan Rim + Soft Fill)
  scene.add(new THREE.AmbientLight(0xcbd5e1, 0.5));

  const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.5);
  keyLight.position.set(4.5, 8.5, 5.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimCyan = new THREE.DirectionalLight(0x38bdf8, 2.2);
  rimCyan.position.set(-5.5, 4.5, -4.5);
  scene.add(rimCyan);

  const rimWarm = new THREE.PointLight(0xf59e0b, 6.5, 14);
  rimWarm.position.set(3.2, 1.2, -3.2);
  scene.add(rimWarm);

  // Illuminated CNC Brushed Turntable Pedestal (matching approved concept render!)
  const pedGroup = new THREE.Group();
  const baseCylinder = new THREE.Mesh(
    new THREE.CylinderGeometry(2.35, 2.65, 0.34, 64),
    makeBrushedMetalMat(0x233044, 0.88, 0.26)
  );
  baseCylinder.position.y = -0.17;
  baseCylinder.receiveShadow = true;
  pedGroup.add(baseCylinder);

  // Precision etched turntable top plate
  const topPlate = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1, 2.15, 0.06, 64),
    makeBrushedMetalMat(0x162032, 0.92, 0.22)
  );
  topPlate.position.y = 0.03;
  topPlate.receiveShadow = true;
  pedGroup.add(topPlate);

  // Glowing dual cyan & warm amber illuminated perimeter rings
  const cyanArc = new THREE.Mesh(
    new THREE.TorusGeometry(2.12, 0.032, 12, 64),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
  );
  cyanArc.rotation.x = Math.PI / 2;
  cyanArc.position.y = 0.065;
  pedGroup.add(cyanArc);

  const innerRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.18, 0.02, 10, 48),
    new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.72 })
  );
  innerRing.rotation.x = Math.PI / 2;
  innerRing.position.y = 0.065;
  pedGroup.add(innerRing);

  // Warm amber accent dashes around outer turntable ring
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8;
    const tick = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.025, 0.045),
      new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0xfbbf24 : 0x38bdf8 })
    );
    tick.position.set(Math.cos(a) * 1.75, 0.068, Math.sin(a) * 1.75);
    tick.rotation.y = -a;
    pedGroup.add(tick);
  }
  scene.add(pedGroup);

  // Central blue holographic alignment beam (visible when parts are exploded apart!)
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const centerBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.09, 5.2, 16, 1, true), beamMat);
  centerBeam.position.y = 2.65;
  scene.add(centerBeam);

  // Subtle floor technical grid
  const grid = new THREE.GridHelper(18, 22, 0x1e3a5f, 0x101829);
  grid.position.y = -0.35;
  scene.add(grid);

  // Beyblade container
  const beyHolder = new THREE.Group();
  beyHolder.position.y = 0.22;
  scene.add(beyHolder);

  let currentBey: AssembledBey3D | null = null;
  let activeSlot: PartSlot = initial.activeSlot;
  let targetGap = initial.gap;
  let smoothGap = initial.gap;
  let autoSpin = initial.autoSpin;

  let yaw = 0.55;
  let yawVel = 0;
  let pitch = 0.44; // Elevated ~25 deg so Bit-Chip sticker & blades both shine!
  let dragging = false;
  let pointerId = -1;
  let lastX = 0;
  let lastY = 0;
  let destroyed = false;
  let rafId = 0;
  let lastMs = 0;

  const rebuildBey = (
    partIds: Record<PartSlot, string>,
    customSticker: CustomStickerData | null
  ) => {
    beyHolder.clear();
    currentBey = buildAssembledBey3D(partIds, customSticker);
    currentBey.setExplodeGap(smoothGap, activeSlot);
    beyHolder.add(currentBey.root);
  };

  rebuildBey(initial.partIds, initial.customSticker);

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width || 340));
    const h = Math.max(240, Math.round(rect.height || 345));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();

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
    if (!dragging || e.pointerId !== pointerId) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    const dYaw = dx * 0.013;
    yaw += dYaw;
    yawVel = Math.max(-10, Math.min(10, dYaw * 48));
    pitch = Math.max(0.14, Math.min(1.18, pitch + dy * 0.008));
  };
  const onUp = (e: PointerEvent) => {
    if (dragging && e.pointerId === pointerId) {
      dragging = false;
      canvas.releasePointerCapture?.(pointerId);
    }
  };

  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  ro?.observe(canvas);

  const tick = (nowMs: number) => {
    if (destroyed) return;
    const dt = lastMs === 0 ? 1 / 60 : Math.min(0.05, Math.max(0.001, (nowMs - lastMs) / 1000));
    lastMs = nowMs;

    if (!dragging) {
      if (Math.abs(yawVel) > 0.02) {
        yaw += yawVel * dt;
        yawVel *= Math.exp(-4.5 * dt);
      } else {
        yawVel = 0;
        yaw += autoSpin * dt;
      }
    }

    smoothGap += (targetGap - smoothGap) * (1 - Math.exp(-12 * dt));
    if (currentBey) {
      currentBey.spinGroup.rotation.y = yaw;
      currentBey.setExplodeGap(smoothGap, activeSlot);
      // Gentle hover float when disassembled
      beyHolder.position.y = 0.16 + (smoothGap > 0.3 ? Math.sin(nowMs * 0.0025) * 0.045 : 0);
    }

    // Show holographic alignment laser beam when exploded
    beamMat.opacity = Math.min(0.34, Math.max(0.04, smoothGap * 0.032));
    pedGroup.rotation.y = nowMs * 0.00022;

    // Frame the full height smoothly as gap expands from 0 to 14 (zero top clipping)
    const totalH = (currentBey?.totalHeight ?? 2.3) + smoothGap * 0.068 * 4;
    const focusY = 0.16 + totalH * 0.49;
    const dist = 5.5 + smoothGap * 0.44;
    camera.position.set(0, focusY + Math.sin(pitch) * dist, Math.cos(pitch) * dist);
    camera.lookAt(0, focusY, 0);

    renderer.render(scene, camera);
    rafId = requestAnimationFrame(tick);
  };

  rafId = requestAnimationFrame(tick);

  return {
    setBuild(partIds, customSticker, nextSlot) {
      if (nextSlot) activeSlot = nextSlot;
      rebuildBey(partIds, customSticker);
    },
    setActiveSlot(slot) {
      activeSlot = slot;
      currentBey?.setExplodeGap(smoothGap, activeSlot);
    },
    setGap(gapVoxels) {
      targetGap = Math.max(0, Math.min(14, gapVoxels));
    },
    setAutoSpin(radPerSec) {
      autoSpin = radPerSec;
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      envTex.dispose();
      renderer.dispose();
    },
  };
}
