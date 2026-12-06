/** Source-agnostic player abstraction. Implementations: YouTube (lazy IFrame API), Local (HTML5 video/audio), Fake (tests). */

export interface PlayerEvents {
  onTime: (t: number) => void;
  onEnded: () => void;
  onReady: () => void;
  onError: (msg: string) => void;
}

export interface Player {
  /** Load a source. Resolves when ready to play. */
  load(source: PlayerSource): Promise<void>;
  play(): void;
  pause(): void;
  seek(t: number): void;
  /** Current playback time in seconds. */
  currentTime(): number;
  /** Total duration in seconds (NaN if unknown). */
  duration(): number;
  /** Playback rate. */
  setRate(r: number): void;
  getRate(): number;
  /** Event hooks. Call once; subsequent calls replace. */
  on(events: Partial<PlayerEvents>): void;
  /** Clean up: remove listeners, revoke object URLs, destroy iframes. */
  destroy(): void;
}

/** What the lesson engine passes to player.load(). */
export type PlayerSource =
  | { kind: 'youtube'; videoId: string }
  | { kind: 'local'; blobId: string; mime?: string; name?: string };

/** YouTube IFrame Player API loader. Only one script load per session. */
let ytApiPromise: Promise<void> | null = null;
let ytApiFailed = false;

function loadYouTubeApi(): Promise<void> {
  if (ytApiPromise) return ytApiPromise;
  if (ytApiFailed) return Promise.reject(new Error('YouTube API failed to load'));
  ytApiPromise = new Promise((resolve, reject) => {
    if ((window as any).YT?.Player) return resolve();
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.onerror = () => { ytApiFailed = true; reject(new Error('YouTube IFrame API script failed to load')); };
    const done = () => {
      const YT = (window as any).YT;
      if (YT?.Player) resolve();
      else {
        const check = setInterval(() => {
          if ((window as any).YT?.Player) { clearInterval(check); resolve(); }
        }, 50);
        setTimeout(() => { clearInterval(check); ytApiFailed = true; reject(new Error('YouTube API timed out')); }, 15000);
      }
    };
    tag.onload = done;
    document.head.appendChild(tag);
  });
  return ytApiPromise;
}

/** Reset on navigation (tests may want this). */
export function resetYtApiState(): void {
  ytApiPromise = null;
  ytApiFailed = false;
}

export function isYtApiAvailable(): boolean {
  return !ytApiFailed && typeof (window as any).YT?.Player === 'function';
}

/** YouTube player implementation. */
export function createYouTubePlayer(container: HTMLElement): Player {
  let player: any = null;
  let events: PlayerEvents = { onTime: () => {}, onEnded: () => {}, onReady: () => {}, onError: () => {} };
  let currentRate = 1;
  let pollId: number | null = null;

  function pollTime() {
    if (!player) return;
    try {
      const t = player.getCurrentTime?.();
      if (typeof t === 'number' && Number.isFinite(t)) events.onTime(t);
    } catch {}
    pollId = window.requestAnimationFrame(pollTime);
  }

  return {
    async load(src: PlayerSource) {
      if (src.kind !== 'youtube') throw new Error('YouTube player needs a youtube source');
      await loadYouTubeApi();
      const YT = (window as any).YT;
      return new Promise<void>((resolve, reject) => {
        try {
          player = new YT.Player(container, {
            videoId: src.videoId,
            playerVars: {
              playsinline: 1,
              rel: 0,
              modestbranding: 1,
              iv_load_policy: 3,
              cc_load_policy: 0,
              fs: 1,
              controls: 0,
              disablekb: 1,
            },
            events: {
              onReady: () => {
                player.setPlaybackRate(currentRate);
                events.onReady();
                if (pollId === null) pollTime();
                resolve();
              },
              onStateChange: (e: any) => {
                if (e.data === YT.PlayerState.ENDED) events.onEnded();
              },
              onError: (e: any) => {
                const codes: Record<number, string> = {
                  2: 'Invalid YouTube video ID',
                  5: 'HTML5 player error',
                  100: 'Video not found',
                  101: 'Embedding disabled',
                  150: 'Embedding disabled',
                };
                events.onError(codes[e.data] ?? `YouTube error ${e.data}`);
              },
            },
          });
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    },
    play() { player?.playVideo?.(); },
    pause() { player?.pauseVideo?.(); },
    seek(t: number) { player?.seekTo?.(t, true); },
    currentTime() { return player?.getCurrentTime?.() ?? 0; },
    duration() { return player?.getDuration?.() ?? NaN; },
    setRate(r: number) { currentRate = r; player?.setPlaybackRate?.(r); },
    getRate() { return currentRate; },
    on(e) { events = { ...events, ...e }; },
    destroy() {
      if (pollId) { cancelAnimationFrame(pollId); pollId = null; }
      try { player?.destroy?.(); } catch {}
      player = null;
      container.innerHTML = '';
    },
  };
}

/** Local file (video/audio blob) player implementation. */
export function createLocalPlayer(container: HTMLElement): Player {
  let mediaEl: HTMLVideoElement | HTMLAudioElement | null = null;
  let blobUrl: string | null = null;
  let events: PlayerEvents = { onTime: () => {}, onEnded: () => {}, onReady: () => {}, onError: () => {} };
  let currentRate = 1;
  let pollId: number | null = null;

  function pollTime() {
    if (!mediaEl) return;
    events.onTime(mediaEl.currentTime);
    pollId = window.requestAnimationFrame(pollTime);
  }

  return {
    async load(src: PlayerSource) {
      if (src.kind !== 'local') throw new Error('Local player needs a local source');
      const { media } = await import('../../core/media.js');
      const url = await media.url(src.blobId);
      if (!url) throw new Error('Local video not found in storage');
      blobUrl = url;
      container.innerHTML = '';
      const isAudio = src.mime?.startsWith('audio/') ?? false;
      mediaEl = document.createElement(isAudio ? 'audio' : 'video');
      mediaEl.src = blobUrl;
      mediaEl.controls = false;
      mediaEl.setAttribute('playsinline', '');
      mediaEl.preload = 'metadata';
      container.appendChild(mediaEl);
      return new Promise<void>((resolve, reject) => {
        const onReady = () => {
          mediaEl!.playbackRate = currentRate;
          events.onReady();
          if (pollId === null) pollTime();
          resolve();
        };
        const onErr = () => {
          events.onError('Could not load local video/audio');
          reject(new Error('Local media load failed'));
        };
        mediaEl!.addEventListener('loadedmetadata', onReady, { once: true });
        mediaEl!.addEventListener('error', onErr, { once: true });
        mediaEl!.load();
      });
    },
    play() { mediaEl?.play?.().catch(() => {}); },
    pause() { mediaEl?.pause?.(); },
    seek(t: number) { if (mediaEl) mediaEl.currentTime = t; },
    currentTime() { return mediaEl?.currentTime ?? 0; },
    duration() { return mediaEl?.duration ?? NaN; },
    setRate(r: number) { currentRate = r; if (mediaEl) mediaEl.playbackRate = r; },
    getRate() { return currentRate; },
    on(e) { events = { ...events, ...e }; },
    destroy() {
      if (pollId) { cancelAnimationFrame(pollId); pollId = null; }
      if (mediaEl) {
        mediaEl.pause();
        mediaEl.src = '';
        mediaEl.remove();
      }
      if (blobUrl) { URL.revokeObjectURL(blobUrl); blobUrl = null; }
      mediaEl = null;
      container.innerHTML = '';
    },
  };
}

/** Factory: returns the right player for the source kind. */
export function createPlayer(sourceKind: 'youtube' | 'local', container: HTMLElement): Player {
  return sourceKind === 'youtube' ? createYouTubePlayer(container) : createLocalPlayer(container);
}

/** Fake player for tests. Fully synchronous, controllable. */
export function createFakePlayer(): Player & { _tick(dt: number): void; _setDuration(d: number): void; _end(): void } {
  let t = 0;
  let dur = 60;
  let rate = 1;
  let playing = false;
  let events: PlayerEvents = { onTime: () => {}, onEnded: () => {}, onReady: () => {}, onError: () => {} };
  let _tickId: number | null = null;

  function startPoll() {
    if (_tickId) return;
    _tickId = window.setInterval(() => {
      if (!playing) return;
      t = Math.min(dur, t + rate * 0.1);
      events.onTime(t);
      if (t >= dur) { playing = false; events.onEnded(); }
    }, 100);
  }

  function stopPoll() {
    if (_tickId) { clearInterval(_tickId); _tickId = null; }
  }

  return {
    async load() { events.onReady(); },
    play() { playing = true; startPoll(); },
    pause() { playing = false; },
    seek(s: number) { t = Math.max(0, Math.min(dur, s)); events.onTime(t); },
    currentTime() { return t; },
    duration() { return dur; },
    setRate(r: number) { rate = r; },
    getRate() { return rate; },
    on(e) { events = { ...events, ...e }; },
    destroy() { stopPoll(); },
    // test helpers:
    _tick(dt: number) { t = Math.max(0, Math.min(dur, t + dt * rate)); events.onTime(t); if (t >= dur) { playing = false; events.onEnded(); } },
    _setDuration(d: number) { dur = d; },
    _end() { t = dur; playing = false; events.onTime(t); events.onEnded(); },
  };
}