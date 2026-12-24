import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_BIN =
  '/Users/mac/.cache/hyperframes/chrome/chrome-headless-shell/mac_arm-158.0.8127.107/chrome-headless-shell-mac-arm64/chrome-headless-shell';
const GAME_URL = 'http://127.0.0.1:5173/';
const OUT_DIR = path.resolve('/Users/mac/Code/beyblade/promo-video/assets/footage');
const TMP_ROOT = '/tmp/beyblade-screencast-frames';
const CDP_PORT = 9236;
const VIEW_W = 1280;
const VIEW_H = 720;
const DPR = 1.5; // 1920x1080 exact retina capture

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.rmSync(TMP_ROOT, { recursive: true, force: true });
fs.mkdirSync(TMP_ROOT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        const cbs = this.listeners.get(msg.method);
        if (cbs) cbs.forEach((fn) => fn(msg.params));
      }
    });
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  off(method, fn) {
    const arr = this.listeners.get(method);
    if (!arr) return;
    const idx = arr.indexOf(fn);
    if (idx >= 0) arr.splice(idx, 1);
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.text}`);
    }
    return res.result?.value;
  }
  async clickSelector(selector) {
    const pt = await this.eval(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!pt) return false;
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
    await sleep(40);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
    return true;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

class ScreencastRecorder {
  constructor(cdp, name, outMp4, fps = 30) {
    this.cdp = cdp;
    this.name = name;
    this.outMp4 = outMp4;
    this.fps = fps;
    this.dir = path.join(TMP_ROOT, name);
    fs.rmSync(this.dir, { recursive: true, force: true });
    fs.mkdirSync(this.dir, { recursive: true });
    this.frames = [];
    this.startWall = 0;
    this.active = false;
    this._onFrame = this._onFrame.bind(this);
  }
  async start() {
    this.frames = [];
    this.active = true;
    this.startWall = performance.now();
    this.cdp.on('Page.screencastFrame', this._onFrame);
    await this.cdp.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: 1920,
      maxHeight: 1080,
      everyNthFrame: 1,
    });
  }
  elapsedSec() {
    return (performance.now() - this.startWall) / 1000;
  }
  _onFrame(params) {
    if (!this.active) return;
    const tSec = (performance.now() - this.startWall) / 1000;
    const idx = this.frames.length;
    const filePath = path.join(this.dir, `f_${String(idx).padStart(5, '0')}.jpg`);
    fs.writeFileSync(filePath, Buffer.from(params.data, 'base64'));
    this.frames.push({ filePath, tSec });
    this.cdp.send('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {});
  }
  async stop() {
    const endSec = this.elapsedSec();
    this.active = false;
    this.cdp.off('Page.screencastFrame', this._onFrame);
    await this.cdp.send('Page.stopScreencast').catch(() => {});
    if (this.frames.length < 2) {
      throw new Error(`Too few screencast frames captured for ${this.name}: ${this.frames.length}`);
    }

    // Build exact real-time concat list (1:1 real-time speed!)
    const lines = [];
    for (let i = 0; i < this.frames.length; i++) {
      const cur = this.frames[i];
      const nextT = i + 1 < this.frames.length ? this.frames[i + 1].tSec : endSec;
      const dur = Math.max(0.016, Math.min(0.5, nextT - cur.tSec));
      lines.push(`file '${cur.filePath.replace(/'/g, "'\\''")}'`);
      lines.push(`duration ${dur.toFixed(5)}`);
    }
    // FFmpeg concat demuxer requires repeating the final file
    lines.push(`file '${this.frames[this.frames.length - 1].filePath.replace(/'/g, "'\\''")}'`);
    const listPath = path.join(this.dir, 'concat.txt');
    fs.writeFileSync(listPath, lines.join('\n'));

    await new Promise((resolve, reject) => {
      const ff = spawn(
        'ffmpeg',
        [
          '-y',
          '-f', 'concat',
          '-safe', '0',
          '-i', listPath,
          '-vf', 'scale=1920:1080:flags=lanczos',
          '-r', String(this.fps),
          '-c:v', 'libx264',
          '-preset', 'fast',
          '-crf', '16',
          '-g', '15',
          '-keyint_min', '15',
          '-pix_fmt', 'yuv420p',
          '-movflags', '+faststart',
          this.outMp4,
        ],
        { stdio: ['ignore', 'ignore', 'pipe'] }
      );
      let err = '';
      ff.stderr.on('data', (d) => { err += d.toString(); });
      ff.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`ffmpeg failed (${code}): ${err.slice(-500)}`));
      });
    });

    const avgFps = (this.frames.length / Math.max(0.1, endSec)).toFixed(1);
    console.log(`Saved ${path.basename(this.outMp4)}: ${this.frames.length} raw frames -> ${endSec.toFixed(2)}s real-time @ 30fps (captured ${avgFps}fps)`);
    return { rawFrames: this.frames.length, durationSec: endSec };
  }
}

async function main() {
  const profileDir = '/tmp/beyblade-rec-chrome-sc';
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(profileDir, { recursive: true });

  const chrome = spawn(
    CHROME_BIN,
    [
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${profileDir}`,
      `--window-size=${VIEW_W},${VIEW_H}`,
      '--no-sandbox',
      '--disable-gpu-sandbox',
      '--autoplay-policy=no-user-gesture-required',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );
  let chromeErr = '';
  chrome.stderr.on('data', (d) => { chromeErr += d.toString(); });

  let targetWs = null;
  for (let i = 0; i < 40; i++) {
    try {
      const list = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then((r) => r.json());
      const page = list.find((t) => t.type === 'page');
      if (page?.webSocketDebuggerUrl) {
        targetWs = page.webSocketDebuggerUrl;
        break;
      }
    } catch {}
    await sleep(150);
  }
  if (!targetWs) {
    chrome.kill();
    throw new Error('Could not connect to chrome-headless-shell CDP:\n' + chromeErr.slice(-800));
  }

  const cdp = new CDPClient(targetWs);
  await cdp.connect();

  try {
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: VIEW_W,
      height: VIEW_H,
      deviceScaleFactor: DPR,
      mobile: false,
    });

    await cdp.send('Page.navigate', { url: GAME_URL });
    await sleep(1800);
    await cdp.eval(`localStorage.clear();`);
    await cdp.send('Page.reload');
    await sleep(2000);

    // =========================================================================
    // CLIP 1: REAL GARAGE (real 3D ply2d 5-part explosion + slider + sticker studio)
    // =========================================================================
    console.log('Recording Clip 1: real_garage.mp4 ...');
    const rec1 = new ScreencastRecorder(cdp, 'garage', path.join(OUT_DIR, 'real_garage.mp4'), 30);
    await rec1.start();

    await sleep(750);
    // Smoothly expand 5 intact solid parts via spread slider 3 -> 13!
    for (let gap = 4; gap <= 13; gap++) {
      await cdp.eval(`(() => {
        const sl = document.querySelector('#spread-slider');
        if (sl) { sl.value = '${gap}'; sl.dispatchEvent(new Event('input', { bubbles: true })); }
      })()`);
      await sleep(70);
    }
    await sleep(700); // Hold full 5-part intact solid 3D spin!

    // Open Sticker Studio -> showcase presets -> stamp Bilibili TV!
    await cdp.clickSelector('#btn-open-sticker');
    await sleep(950);
    const tvSelector = await cdp.eval(`(() => {
      const btns = [...document.querySelectorAll('[data-sticker-preset]')];
      const tv = btns.find(b => /tv|bili|小电视/i.test((b.dataset.stickerPreset || '') + (b.textContent || ''))) || btns[0];
      return tv ? '[data-sticker-preset="' + tv.dataset.stickerPreset + '"]' : null;
    })()`);
    if (tvSelector) {
      await cdp.clickSelector(tvSelector);
    }
    await sleep(650);
    // Snap parts cleanly back together 13 -> 0 so user sees live 3D reassembly with custom TV sticker!
    for (let gap = 12; gap >= 0; gap -= 2) {
      await cdp.eval(`(() => {
        const sl = document.querySelector('#spread-slider');
        if (sl) { sl.value = '${gap}'; sl.dispatchEvent(new Event('input', { bubbles: true })); }
      })()`);
      await sleep(65);
    }
    await sleep(950);
    const garageInfo = await rec1.stop();

    // =========================================================================
    // CLIP 2: REAL COMBAT WIN (launch -> drag-charge dash -> parry -> spirit skill -> burst KO -> loot)
    // =========================================================================
    let bestCombat = null;
    for (let attempt = 1; attempt <= 4; attempt++) {
      console.log(`Recording Clip 2 (attempt ${attempt}): real_combat_win.mp4 ...`);
      await cdp.clickSelector('[data-nav="arena"]');
      await sleep(450);
      // If a modal is open, close it
      await cdp.clickSelector('#modal-back-garage');
      await sleep(300);
      await cdp.clickSelector('[data-nav="arena"]');
      await sleep(400);
      await cdp.clickSelector('[data-start-zone="street_dish"]');
      await sleep(1050);

      // Scroll arena + HUD + buttons dead-center in 1280x720
      await cdp.eval(`(() => {
        const c = document.querySelector('#battle-canvas');
        if (c) {
          const r = c.getBoundingClientRect();
          window.scrollTo(0, Math.max(0, window.scrollY + r.top - 110));
        }
      })()`);
      await sleep(250);

      const rec2 = new ScreencastRecorder(cdp, `combat_${attempt}`, path.join(OUT_DIR, 'real_combat_win.mp4'), 30);
      const events = {};
      await rec2.start();

      await sleep(350);
      await cdp.clickSelector('#battle-canvas'); // LAUNCH!
      events.launch = rec2.elapsedSec();
      await sleep(1400);

      // Perform a controlled drag-to-aim toward arena center (safe from KO pockets!)
      const box = await cdp.eval(`(() => {
        const c = document.querySelector('#battle-canvas');
        if (!c) return null;
        const r = c.getBoundingClientRect();
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      })()`);
      if (box) {
        events.dash1Start = rec2.elapsedSec();
        const sx = box.x + box.w * 0.42;
        const sy = box.y + box.h * 0.52;
        const ex = box.x + box.w * 0.56;
        const ey = box.y + box.h * 0.48;
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: sx, y: sy });
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: sx, y: sy, button: 'left', clickCount: 1 });
        for (let i = 1; i <= 14; i++) {
          await sleep(80);
          const t = i / 14;
          await cdp.send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x: sx + (ex - sx) * t,
            y: sy + (ey - sy) * t,
            buttons: 1,
          });
        }
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: ex, y: ey, button: 'left', clickCount: 1 });
        events.dash1Release = rec2.elapsedSec();
      }
      await sleep(700);

      let skillFired = false;
      let won = false;
      let parryClicked = false;
      for (let tick = 0; tick < 95; tick++) {
        const st = await cdp.eval(`(() => {
          const extractBtn = document.querySelector('#modal-extract');
          const failBtn = document.querySelector('#modal-back-garage');
          const skillBtn = document.querySelector('#btn-skill');
          const dashBtn = document.querySelector('#btn-dash');
          const parryBtn = document.querySelector('#btn-parry');
          const eLock = document.querySelector('#hud-e-lock-txt')?.textContent || '';
          const pRes = document.querySelector('#hud-p-res-txt')?.textContent || '';
          return {
            won: !!extractBtn,
            lost: !!failBtn && !extractBtn,
            skillReady: !!(skillBtn && !skillBtn.disabled),
            dashReady: !!(dashBtn && !dashBtn.disabled),
            parryReady: !!(parryBtn && !parryBtn.disabled),
            eLock,
            pRes,
          };
        })()`);

        if (st.won) {
          events.winModal = rec2.elapsedSec();
          won = true;
          await sleep(1900); // Hold real Loot + Safe Box + Extract modal cleanly!
          break;
        }
        if (st.lost) {
          events.lostModal = rec2.elapsedSec();
          break;
        }

        if (st.skillReady && !skillFired) {
          events.skill = rec2.elapsedSec();
          await cdp.clickSelector('#btn-skill');
          skillFired = true;
          await sleep(300);
          continue;
        }

        if (st.parryReady && (!parryClicked || tick % 10 === 4)) {
          if (!parryClicked) events.parry = rec2.elapsedSec();
          parryClicked = true;
          await cdp.clickSelector('#btn-parry');
        } else if (st.dashReady && tick % 8 === 2) {
          await cdp.clickSelector('#btn-dash');
        }
        await sleep(220);
      }

      const info = await rec2.stop();
      console.log(`Attempt ${attempt}:`, JSON.stringify({ won, skillFired, events, dur: Number(info.durationSec.toFixed(2)) }));
      if (won) {
        bestCombat = { attempt, won, skillFired, events, durationSec: info.durationSec };
        // Also record Clip 3: clicking Extract -> back to Garage -> real Tarkov Repair!
        console.log('Recording Clip 3: real_extract_repair.mp4 ...');
        const rec3 = new ScreencastRecorder(cdp, 'repair', path.join(OUT_DIR, 'real_extract_repair.mp4'), 30);
        await rec3.start();
        await sleep(300);
        await cdp.clickSelector('#modal-extract');
        await sleep(1100);
        await cdp.clickSelector('#modal-back-garage');
        await sleep(900);
        await cdp.eval(`window.scrollTo(0, 0);`);
        await sleep(400);
        await cdp.clickSelector('#btn-repair-all');
        await sleep(1200);
        const repairInfo = await rec3.stop();

        fs.writeFileSync(
          path.join(OUT_DIR, 'capture_manifest.json'),
          JSON.stringify({ garage: garageInfo, combat: bestCombat, repair: repairInfo }, null, 2)
        );
        break;
      }
    }

    if (!bestCombat) {
      throw new Error('Did not win in 4 attempts — please re-run');
    }
  } finally {
    cdp.close();
    chrome.kill();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
