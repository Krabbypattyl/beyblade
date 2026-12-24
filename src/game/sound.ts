import type { Rarity } from '../types';

/**
 * 零音频素材依赖的 Web Audio 程序化街机音效引擎（完全契合 B站 Toy 轻量化包体要求）
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private ensureCtx(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private playNoise(duration: number, filterFreq: number, q: number, gainPeak: number, type: BiquadFilterType = 'bandpass'): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufSize = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufSize * 0.45));
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.setValueAtTime(q, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    wave: OscillatorType,
    gainPeak: number,
    delay = 0
  ): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freqStart, t0);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  /** 拉绳发射音效 */
  public playLaunch(grade: 'PERFECT' | 'GOOD' | 'NORMAL'): void {
    this.playNoise(0.22, 1600, 1.4, 0.16, 'highpass');
    this.playTone(220, 740, 0.24, 'sawtooth', 0.11);
    if (grade === 'PERFECT') {
      this.playTone(523.25, 523.25, 0.22, 'triangle', 0.15, 0.05);
      this.playTone(659.25, 659.25, 0.24, 'triangle', 0.14, 0.1);
      this.playTone(1046.5, 1046.5, 0.32, 'sine', 0.16, 0.15);
    } else if (grade === 'GOOD') {
      this.playTone(440, 660, 0.2, 'triangle', 0.12, 0.06);
    }
  }

  /** 定向/自动突袭冲刺风鸣（蓄力越高音调越凌厉） */
  public playDash(charge = 0.6): void {
    this.playNoise(0.16 + charge * 0.1, 800 + charge * 600, 1.1, 0.12 + charge * 0.08, 'bandpass');
    this.playTone(280 + charge * 120, 760 + charge * 440, 0.15 + charge * 0.08, 'triangle', 0.11 + charge * 0.05);
  }

  /** 开启弹反护盾 */
  public playParryGuard(): void {
    this.playTone(520, 680, 0.09, 'sine', 0.09);
  }

  /** 完美弹反（Perfect Parry）清脆金属鸣响！ */
  public playParrySuccess(): void {
    this.playTone(1046.5, 1568, 0.24, 'triangle', 0.18);
    this.playTone(1568, 2093, 0.28, 'sine', 0.14, 0.04);
    this.playNoise(0.12, 3400, 2.2, 0.15, 'highpass');
  }

  /** 金属陀螺碰撞叮当声（随冲击力度自动分层） */
  public playClash(impact: number, isWall = false): void {
    if (isWall) {
      this.playTone(240, 150, 0.08, 'triangle', 0.07);
      this.playNoise(0.06, 1800, 2.0, 0.05);
      return;
    }
    const heavy = impact > 110;
    const base = heavy ? 1180 + Math.random() * 240 : 1480 + Math.random() * 280;
    // 双谐波金属共振叮当
    this.playTone(base, base * 0.86, heavy ? 0.2 : 0.13, 'triangle', heavy ? 0.16 : 0.1);
    this.playTone(base * 1.47, base * 1.32, heavy ? 0.16 : 0.1, 'sine', heavy ? 0.13 : 0.08);
    // 撞击低频实感 + 火星噪音
    if (heavy) {
      this.playTone(150, 52, 0.14, 'sawtooth', 0.14);
    }
    this.playNoise(heavy ? 0.12 : 0.07, heavy ? 2600 : 3200, 1.8, heavy ? 0.16 : 0.08);
  }

  /** 反向旋转齿轮吸转晶体音 */
  public playSpinSteal(): void {
    this.playTone(540, 1080, 0.18, 'sine', 0.09);
    this.playTone(810, 1420, 0.18, 'triangle', 0.06, 0.04);
  }

  /** 圣兽共鸣技召唤音效（热血拉升 + 低音轰鸣） */
  public playSpiritSummon(): void {
    this.playTone(110, 48, 0.55, 'sawtooth', 0.18);
    this.playNoise(0.35, 1100, 0.9, 0.16, 'bandpass');
    this.playTone(392, 784, 0.28, 'triangle', 0.14, 0.04);
    this.playTone(523.25, 1046.5, 0.34, 'triangle', 0.14, 0.12);
    this.playTone(784, 1568, 0.42, 'sine', 0.13, 0.2);
  }

  /** 爆裂解体 BURST KO 碎裂轰响 */
  public playBurstKO(): void {
    this.playNoise(0.45, 700, 0.7, 0.26, 'lowpass');
    this.playNoise(0.28, 3200, 1.5, 0.18, 'highpass');
    this.playTone(210, 38, 0.48, 'sawtooth', 0.2);
    this.playTone(1650, 620, 0.25, 'square', 0.08, 0.03);
  }

  /** 拾取零件箱 / 战利品 */
  public playCratePickup(): void {
    this.playTone(587.33, 587.33, 0.12, 'triangle', 0.12);
    this.playTone(880, 880, 0.18, 'triangle', 0.13, 0.08);
  }

  /** 商城开箱音效 */
  public playUnbox(rarity: Rarity): void {
    const notes =
      rarity === 'legendary'
        ? [523, 659, 784, 1046, 1318]
        : rarity === 'epic'
        ? [440, 554, 659, 880]
        : [392, 523, 659];
    notes.forEach((f, idx) => {
      this.playTone(f, f * 1.02, 0.22, 'triangle', 0.12, idx * 0.065);
    });
  }

  /** 轻巧 UI 点击/拆解反馈 */
  public playUiClick(): void {
    this.playTone(620, 740, 0.055, 'triangle', 0.06);
  }
}

export const sound = new SoundEngine();
