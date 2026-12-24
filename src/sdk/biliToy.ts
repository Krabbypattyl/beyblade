import type { MirrorOpponent, PlayerSaveData } from '../types';

const LOCAL_SAVE_KEY = 'beyblade_toy_save_v1';
const LOCAL_MIRROR_KEY = 'beyblade_toy_mirrors_v1';

interface BiliToyBridge {
  getCloudStorage?: (opts: { keys: string[] }) => Promise<Record<string, string>>;
  setCloudStorage?: (opts: { items: Record<string, string> }) => Promise<void>;
  get_cloud_storage?: (opts: { keys: string[] }) => Promise<Record<string, string>>;
  set_cloud_storage?: (opts: { items: Record<string, string> }) => Promise<void>;
  submitScore?: (opts: { board: string; score: number }) => Promise<void>;
  submit_score?: (opts: { board: string; score: number }) => Promise<void>;
  getUserInfo?: () => Promise<{ uid?: string; uname?: string }>;
}

declare global {
  interface Window {
    ToySDK?: BiliToyBridge;
    biliToy?: BiliToyBridge;
  }
}

/**
 * B站 Toy 云存档与排行榜适配层：
 * - 自动检测是否在 B站 Toy 容器内（window.ToySDK / window.biliToy）
 * - 本地开发或非容器环境无缝降级到 localStorage
 * - 内置写档防抖与 3 秒节流，严格规避 B站云存储流控（错误码 307044）
 */
class BiliToyAdapter {
  private lastCloudWriteAt = 0;
  private pendingSaveTimer: number | null = null;
  private readonly minCloudIntervalMs = 3500;

  private getBridge(): BiliToyBridge | null {
    return window.ToySDK ?? window.biliToy ?? null;
  }

  public isInBiliToy(): boolean {
    return this.getBridge() !== null;
  }

  public async getUserName(): Promise<string> {
    const bridge = this.getBridge();
    if (bridge?.getUserInfo) {
      try {
        const info = await bridge.getUserInfo();
        if (info?.uname) return info.uname;
      } catch {
        // Fallback to local name
      }
    }
    return '飓风见习手';
  }

  public async loadSave(): Promise<PlayerSaveData | null> {
    const bridge = this.getBridge();
    if (bridge) {
      try {
        const getter = bridge.getCloudStorage ?? bridge.get_cloud_storage;
        if (getter) {
          const res = await getter.call(bridge, { keys: [LOCAL_SAVE_KEY] });
          const raw = res?.[LOCAL_SAVE_KEY];
          if (raw) {
            const parsed = JSON.parse(raw) as PlayerSaveData;
            if (parsed && parsed.version === 1) {
              localStorage.setItem(LOCAL_SAVE_KEY, raw);
              return parsed;
            }
          }
        }
      } catch (err) {
        console.warn('[BiliToy] Cloud load failed, falling back to localStorage:', err);
      }
    }

    try {
      const raw = localStorage.getItem(LOCAL_SAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as PlayerSaveData;
      return parsed?.version === 1 ? parsed : null;
    } catch {
      return null;
    }
  }

  public save(data: PlayerSaveData, immediate = false): void {
    const serialized = JSON.stringify(data);
    try {
      localStorage.setItem(LOCAL_SAVE_KEY, serialized);
    } catch {
      // Ignore quota errors in private mode
    }

    const bridge = this.getBridge();
    if (!bridge) return;

    const flushCloud = async () => {
      this.lastCloudWriteAt = Date.now();
      const setter = bridge.setCloudStorage ?? bridge.set_cloud_storage;
      if (!setter) return;
      try {
        await setter.call(bridge, { items: { [LOCAL_SAVE_KEY]: serialized } });
      } catch (err) {
        console.warn('[BiliToy] Cloud save throttled or failed:', err);
      }
    };

    if (this.pendingSaveTimer !== null) {
      window.clearTimeout(this.pendingSaveTimer);
      this.pendingSaveTimer = null;
    }

    const elapsed = Date.now() - this.lastCloudWriteAt;
    if (immediate && elapsed >= this.minCloudIntervalMs) {
      void flushCloud();
    } else {
      const delay = Math.max(800, this.minCloudIntervalMs - elapsed);
      this.pendingSaveTimer = window.setTimeout(() => {
        this.pendingSaveTimer = null;
        void flushCloud();
      }, delay);
    }
  }

  public async submitExtractionScore(score: number): Promise<void> {
    const bridge = this.getBridge();
    if (!bridge) return;
    const submitter = bridge.submitScore ?? bridge.submit_score;
    if (!submitter) return;
    try {
      await submitter.call(bridge, { board: 'extraction_value', score: Math.floor(score) });
    } catch (err) {
      console.warn('[BiliToy] Leaderboard submit skipped:', err);
    }
  }

  /**
   * 异步镜像池：保存玩家自己的历史出战配置，供其他轮次作为“异步镜像对手”模拟
   * （在接入 B站共享存档 KV 后，可将此 key 切到共享存档实现跨玩家镜像互殴）
   */
  public recordAsyncMirror(mirror: MirrorOpponent): void {
    try {
      const existing = this.loadLocalMirrors();
      const next = [mirror, ...existing.filter((m) => m.id !== mirror.id)].slice(0, 12);
      localStorage.setItem(LOCAL_MIRROR_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }

  public loadLocalMirrors(): MirrorOpponent[] {
    try {
      const raw = localStorage.getItem(LOCAL_MIRROR_KEY);
      if (!raw) return [];
      return JSON.parse(raw) as MirrorOpponent[];
    } catch {
      return [];
    }
  }
}

export const biliToy = new BiliToyAdapter();
