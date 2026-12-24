import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHROME_BIN =
  '/Users/mac/.cache/hyperframes/chrome/chrome-headless-shell/mac_arm-158.0.8127.107/chrome-headless-shell-mac-arm64/chrome-headless-shell';
const GAME_URL = 'http://127.0.0.1:5173/';
const OUT_DIR = path.resolve('/Users/mac/Code/beyblade/promo-video/assets/footage');
const TMP_DIR = '/tmp/beyblade-spirit-burst-frames';
const CDP_PORT = 9237;
const VIEW_W = 1280;
const VIEW_H = 720;
const DPR = 1.5;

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
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text);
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
    await sleep(35);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
    return true;
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function main() {
  const profileDir = '/tmp/beyblade-rec-chrome-sb';
  fs.rmSync(profileDir, { recursive: true, force: true });
  fs.mkdirSync(profileDir, { recursive: true });
  fs.rmSync(TMP_DIR, { recursive: true, force: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });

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
    { stdio: 'ignore' }
  );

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

    for (let attempt = 1; attempt <= 5; attempt++) {
      await cdp.eval(`localStorage.clear();`);
      await cdp.send('Page.reload');
      await sleep(1500);
      await cdp.clickSelector('[data-nav="arena"]');
      await sleep(400);
      await cdp.clickSelector('[data-start-zone="underground_pit"]');
      await sleep(950);

      await cdp.eval(`(() => {
        const c = document.querySelector('#battle-canvas');
        if (c) {
          const r = c.getBoundingClientRect();
          window.scrollTo(0, Math.max(0, window.scrollY + r.top - 110));
        }
      })()`);
      await sleep(250);

      const dir = path.join(TMP_DIR, `a${attempt}`);
      fs.mkdirSync(dir, { recursive: true });
      const frames = [];
      const startWall = performance.now();
      let active = true;
      const onFrame = (params) => {
        if (!active) return;
        const tSec = (performance.now() - startWall) / 1000;
        const fp = path.join(dir, `f_${String(frames.length).padStart(5, '0')}.jpg`);
        fs.writeFileSync(fp, Buffer.from(params.data, 'base64'));
        frames.push({ fp, tSec });
        cdp.send('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {});
      };
      cdp.on('Page.screencastFrame', onFrame);
      await cdp.send('Page.startScreencast', {
        format: 'jpeg',
        quality: 92,
        maxWidth: 1920,
        maxHeight: 1080,
        everyNthFrame: 1,
      });

      await sleep(250);
      await cdp.clickSelector('#battle-canvas'); // LAUNCH!
      let skillTime = null;
      let endTime = null;
      let isBurst = false;
      let won = false;

      for (let tick = 0; tick < 120; tick++) {
        const st = await cdp.eval(`(() => {
          const modal = document.querySelector('.modal-card');
          const modalText = modal ? modal.textContent : '';
          const extractBtn = document.querySelector('#modal-extract');
          const skillBtn = document.querySelector('#btn-skill');
          const dashBtn = document.querySelector('#btn-dash');
          const parryBtn = document.querySelector('#btn-parry');
          return {
            hasModal: !!modal,
            won: !!extractBtn,
            isBurst: /破锁解体|BURST/i.test(modalText),
            skillReady: !!(skillBtn && !skillBtn.disabled),
            dashReady: !!(dashBtn && !dashBtn.disabled),
            parryReady: !!(parryBtn && !parryBtn.disabled),
          };
        })()`);

        if (st.hasModal) {
          endTime = (performance.now() - startWall) / 1000;
          won = st.won;
          isBurst = st.isBurst;
          await sleep(1100);
          break;
        }
        if (st.skillReady && skillTime === null) {
          skillTime = (performance.now() - startWall) / 1000;
          await cdp.clickSelector('#btn-skill');
          await sleep(300);
          continue;
        }
        if (st.parryReady && tick % 5 === 1) {
          await cdp.clickSelector('#btn-parry');
        } else if (st.dashReady && tick % 7 === 3) {
          await cdp.clickSelector('#btn-dash');
        }
        await sleep(180);
      }

      const endSec = (performance.now() - startWall) / 1000;
      active = false;
      cdp.off('Page.screencastFrame', onFrame);
      await cdp.send('Page.stopScreencast').catch(() => {});

      console.log(`Spirit attempt ${attempt}:`, { skillTime, endTime, won, isBurst, frames: frames.length, endSec: Number(endSec.toFixed(2)) });

      if (skillTime !== null || isBurst) {
        const lines = [];
        for (let i = 0; i < frames.length; i++) {
          const cur = frames[i];
          const nextT = i + 1 < frames.length ? frames[i + 1].tSec : endSec;
          const dur = Math.max(0.016, Math.min(0.5, nextT - cur.tSec));
          lines.push(`file '${cur.fp}'`);
          lines.push(`duration ${dur.toFixed(5)}`);
        }
        lines.push(`file '${frames[frames.length - 1].fp}'`);
        const listPath = path.join(dir, 'concat.txt');
        fs.writeFileSync(listPath, lines.join('\n'));
        const outMp4 = path.join(OUT_DIR, 'real_spirit_burst.mp4');
        await new Promise((resolve, reject) => {
          const ff = spawn(
            'ffmpeg',
            [
              '-y',
              '-f', 'concat',
              '-safe', '0',
              '-i', listPath,
              '-vf', 'scale=1920:1080:flags=lanczos',
              '-r', '30',
              '-c:v', 'libx264',
              '-preset', 'fast',
              '-crf', '16',
              '-g', '15',
              '-keyint_min', '15',
              '-pix_fmt', 'yuv420p',
              '-movflags', '+faststart',
              outMp4,
            ],
            { stdio: 'ignore' }
          );
          ff.on('close', (c) => (c === 0 ? resolve() : reject(new Error('ffmpeg ' + c))));
        });
        fs.writeFileSync(
          path.join(OUT_DIR, 'spirit_manifest.json'),
          JSON.stringify({ skillTime, endTime, won, isBurst, durationSec: endSec }, null, 2)
        );
        console.log(`Saved real_spirit_burst.mp4 (${endSec.toFixed(2)}s)!`);
        if (skillTime !== null && isBurst) break;
      }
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
