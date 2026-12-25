/**
 * Official YouTube IFrame Player API Controller.
 *
 * Terms of Service Compliance:
 * - Uses ONLY the official `https://www.youtube.com/iframe_api` (`YT.Player`).
 * - The mounted container (`#sonora-youtube-iframe-host`) MUST remain visible on screen
 *   whenever a YouTube video is active (`>= 240x135px` 16:9 viewport, never hidden,
 *   off-screen, or covered).
 * - Never extracts, downloads, or caches raw audio/video streams from YouTube.
 * - Background/screen-off playback is intentionally NOT bypassed: YouTube embeds pause
 *   when the app/WebView enters the background per YouTube Terms & mobile WebView policy.
 */

export interface YouTubePlayerCallbacks {
  onProgress: (positionMs: number, durationMs: number) => void;
  onStateChange: (status: 'playing' | 'paused' | 'buffering' | 'ended') => void;
  onEmbedRestricted: (failedVideoId: string, errorCode: number) => void;
}

interface YTPlayerInstance {
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  cueVideoById: (videoId: string, startSeconds?: number) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volumePercent: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (suggestedRate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        elementIdOrNode: string | HTMLElement,
        options: {
          width?: string | number;
          height?: string | number;
          videoId?: string;
          host?: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onError?: (event: { data: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

function isTestEnv(): boolean {
  return typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
}

let apiLoadPromise: Promise<boolean> | null = null;

function ensureYouTubeIframeApi(): Promise<boolean> {
  if (typeof window === 'undefined' || isTestEnv()) {
    return Promise.resolve(false);
  }
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(true);
  }
  if (apiLoadPromise) return apiLoadPromise;

  apiLoadPromise = new Promise<boolean>((resolve) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    const timeout = window.setTimeout(() => {
      resolve(Boolean(window.YT && typeof window.YT.Player === 'function'));
    }, 10_000);

    window.onYouTubeIframeAPIReady = () => {
      window.clearTimeout(timeout);
      if (typeof prevCallback === 'function') prevCallback();
      resolve(true);
    };

    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        window.clearTimeout(timeout);
        apiLoadPromise = null;
        resolve(false);
      };
      document.head.appendChild(tag);
    }
  });

  return apiLoadPromise;
}

class YouTubePlayerController {
  private player: YTPlayerInstance | null = null;
  private playerReady = false;
  private hostElement: HTMLElement | null = null;
  private callbacks: YouTubePlayerCallbacks | null = null;
  private currentVideoId: string | null = null;
  private candidates: string[] = [];
  private candidateIndex = 0;
  private desiredAutoPlay = true;
  private desiredVolume = 0.85;
  private desiredMuted = false;
  private desiredSpeed = 1.0;
  private progressTimer: number | null = null;
  private creating = false;
  private playerContainer: HTMLDivElement | null = null;

  registerCallbacks(cb: YouTubePlayerCallbacks): void {
    this.callbacks = cb;
  }

  attachHost(el: HTMLElement | null): void {
    if (this.hostElement === el) return;
    this.hostElement = el;
    if (el && this.playerContainer) {
      el.innerHTML = '';
      el.appendChild(this.playerContainer);
      return;
    }
    if (el && this.currentVideoId && !this.player && !this.creating) {
      void this.ensurePlayerAndPlay(this.currentVideoId, this.desiredAutoPlay);
    }
  }

  getActiveVideoId(): string | null {
    return this.currentVideoId;
  }

  loadTrackVideo(
    videoId: string,
    candidates: string[] | undefined,
    autoPlay: boolean,
    volume: number,
    muted: boolean,
    speed: number
  ): void {
    const cleanCandidates = Array.from(
      new Set([videoId, ...(candidates ?? [])].filter((id) => typeof id === 'string' && id.length === 11))
    );
    if (cleanCandidates.length === 0) return;

    this.candidates = cleanCandidates;
    this.candidateIndex = 0;
    this.currentVideoId = cleanCandidates[0] ?? videoId;
    this.desiredAutoPlay = autoPlay;
    this.desiredVolume = volume;
    this.desiredMuted = muted;
    this.desiredSpeed = speed;

    if (isTestEnv()) return;
    void this.ensurePlayerAndPlay(this.currentVideoId, autoPlay);
  }

  private async ensurePlayerAndPlay(videoId: string, autoPlay: boolean): Promise<void> {
    if (!this.hostElement) return;
    const loaded = await ensureYouTubeIframeApi();
    if (!loaded || !window.YT?.Player || !this.hostElement) return;

    if (this.player && this.playerReady) {
      this.applyAudioSettings();
      if (autoPlay) {
        this.player.loadVideoById(videoId, 0);
      } else {
        this.player.cueVideoById(videoId, 0);
      }
      return;
    }

    if (this.creating) return;
    this.creating = true;

    this.hostElement.innerHTML = '';
    const wrapper = document.createElement('div');
    wrapper.style.width = '100%';
    wrapper.style.height = '100%';

    const iframe = document.createElement('iframe');
    iframe.id = 'sonora-yt-iframe-el';
    iframe.style.width = '100%';
    iframe.style.height = '100%';
    iframe.style.border = '0';
    iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    iframe.setAttribute(
      'allow',
      'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen'
    );
    iframe.setAttribute('allowfullscreen', 'true');
    iframe.setAttribute('title', 'SONORA Official YouTube Player');

    const params = new URLSearchParams({
      enablejsapi: '1',
      autoplay: autoPlay ? '1' : '0',
      controls: '1',
      playsinline: '1',
      rel: '0',
      modestbranding: '1',
      iv_load_policy: '3',
    });
    iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?${params.toString()}`;

    wrapper.appendChild(iframe);
    this.playerContainer = wrapper;
    this.hostElement.appendChild(wrapper);

    this.player = new window.YT.Player(iframe, {
      events: {
        onReady: () => {
          this.creating = false;
          this.playerReady = true;
          const iframe = this.hostElement?.querySelector('iframe');
          if (iframe) {
            iframe.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
            iframe.setAttribute(
              'allow',
              'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen'
            );
            iframe.setAttribute('title', 'SONORA Official YouTube Player');
          }
          this.applyAudioSettings();
          if (this.currentVideoId) {
            if (this.desiredAutoPlay) {
              this.player?.loadVideoById(this.currentVideoId, 0);
            } else {
              this.player?.cueVideoById(this.currentVideoId, 0);
            }
          }
          this.startProgressLoop();
        },
        onStateChange: (evt) => {
          // YT.PlayerState: -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
          switch (evt.data) {
            case 1:
              this.callbacks?.onStateChange('playing');
              this.emitProgressOnce();
              break;
            case 2:
              this.callbacks?.onStateChange('paused');
              this.emitProgressOnce();
              break;
            case 3:
              this.callbacks?.onStateChange('buffering');
              break;
            case 0:
              this.callbacks?.onStateChange('ended');
              break;
            default:
              break;
          }
        },
        onError: (evt) => {
          // Error codes: 2 invalid param, 5 HTML5 error, 100 not found, 101/150/153 embed disabled
          const code = Number(evt.data ?? 150);
          const nextIdx = this.candidateIndex + 1;
          if (nextIdx < this.candidates.length) {
            this.candidateIndex = nextIdx;
            const fallbackId = this.candidates[nextIdx];
            if (fallbackId) {
              this.currentVideoId = fallbackId;
              this.player?.loadVideoById(fallbackId, 0);
              return;
            }
          }
          const failed = this.currentVideoId ?? videoId;
          this.stop();
          this.callbacks?.onEmbedRestricted(failed, code);
        },
      },
    });
  }

  private applyAudioSettings(): void {
    if (!this.player || !this.playerReady) return;
    try {
      this.player.setVolume(Math.round(Math.max(0, Math.min(1, this.desiredVolume)) * 100));
      if (this.desiredMuted || this.desiredVolume <= 0) {
        this.player.mute();
      } else {
        this.player.unMute();
      }
      this.player.setPlaybackRate(this.desiredSpeed);
    } catch {
      // Ignore transient iframe postMessage readiness errors
    }
  }

  private emitProgressOnce(): void {
    if (!this.player || !this.playerReady || !this.currentVideoId) return;
    try {
      const posSec = this.player.getCurrentTime?.() ?? 0;
      const durSec = this.player.getDuration?.() ?? 0;
      if (Number.isFinite(posSec)) {
        this.callbacks?.onProgress(
          Math.max(0, Math.round(posSec * 1000)),
          Number.isFinite(durSec) && durSec > 0 ? Math.round(durSec * 1000) : 0
        );
      }
    } catch {
      // ignore
    }
  }

  private startProgressLoop(): void {
    this.stopProgressLoop();
    this.progressTimer = window.setInterval(() => {
      this.emitProgressOnce();
    }, 250);
  }

  private stopProgressLoop(): void {
    if (this.progressTimer !== null) {
      window.clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
  }

  play(): void {
    this.desiredAutoPlay = true;
    if (this.player && this.playerReady) {
      try {
        this.player.playVideo();
      } catch {
        // ignore
      }
    } else if (this.currentVideoId) {
      void this.ensurePlayerAndPlay(this.currentVideoId, true);
    }
  }

  pause(): void {
    this.desiredAutoPlay = false;
    if (this.player && this.playerReady) {
      try {
        this.player.pauseVideo();
      } catch {
        // ignore
      }
    }
  }

  stop(): void {
    this.currentVideoId = null;
    this.candidates = [];
    this.candidateIndex = 0;
    this.desiredAutoPlay = false;
    if (this.player && this.playerReady) {
      try {
        this.player.stopVideo();
      } catch {
        // ignore
      }
    }
  }

  seekTo(positionMs: number): void {
    if (this.player && this.playerReady) {
      try {
        this.player.seekTo(Math.max(0, positionMs / 1000), true);
      } catch {
        // ignore
      }
    }
  }

  updateParams(volume: number, muted: boolean, speed: number): void {
    this.desiredVolume = volume;
    this.desiredMuted = muted;
    this.desiredSpeed = speed;
    this.applyAudioSettings();
  }
}

export const youtubePlayer = new YouTubePlayerController();

/** Extracts an 11-character YouTube videoId from a watch URL, youtu.be link, embed URL, or bare ID. */
export function parseYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.hostname.includes('youtu.be')) {
      const id = u.pathname.replace(/^\//, '').split('/')[0] ?? '';
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    const v = u.searchParams.get('v');
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const parts = u.pathname.split('/').filter(Boolean);
    const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'v');
    if (embedIdx >= 0) {
      const candidate = parts[embedIdx + 1] ?? '';
      return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
    }
  } catch {
    // not a URL
  }
  return null;
}
