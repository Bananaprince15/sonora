import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Info, Link2, Maximize2, Minimize2, Tv, Volume2 } from 'lucide-react';
import { youtubePlayer } from '@/services/youtubePlayer';
import { extractTrackYouTubeId, isYouTubeTrack, usePlayerStore } from '@/stores/playerStore';
import { useUiStore } from '@/stores/uiStore';

/**
 * Visible Official YouTube IFrame Video Stage.
 *
 * Strictly complies with YouTube IFrame Player API Terms of Service:
 * - Always keeps the YouTube video player visible on screen (>= 256x144px 16:9 viewport)
 *   whenever a YouTube-sourced song is loaded.
 * - Never hides, masks, or overlays custom elements over the YouTube video surface or branding.
 * - Clearly discloses YouTube embed limits (pauses when screen locks / backgrounded).
 */
export const YouTubeStage: React.FC = () => {
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const youtubeTheaterOpen = usePlayerStore((s) => s.youtubeTheaterOpen);
  const setYoutubeTheaterOpen = usePlayerStore((s) => s.setYoutubeTheaterOpen);
  const bindCustomYouTubeVideo = usePlayerStore((s) => s.bindCustomYouTubeVideo);
  const fallbackCurrentTrackToPreview = usePlayerStore((s) => s.fallbackCurrentTrackToPreview);
  const pushToast = useUiStore((s) => s.pushToast);

  const hostRef = useRef<HTMLDivElement | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [customInput, setCustomInput] = useState('');

  const active = isYouTubeTrack(currentTrack);
  const videoId = extractTrackYouTubeId(currentTrack);
  const hasPreviewFallback = Boolean(
    currentTrack?.previewFallbackUri && currentTrack.previewFallbackUri.startsWith('https://')
  );

  useEffect(() => {
    youtubePlayer.attachHost(hostRef.current);
    return () => {
      youtubePlayer.attachHost(null);
    };
  }, []);

  const handleApplyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentTrack || !customInput.trim()) return;
    const ok = bindCustomYouTubeVideo(currentTrack.id, customInput.trim());
    if (ok) {
      setCustomInput('');
      setCustomOpen(false);
      pushToast({ tone: 'success', title: 'Switched YouTube video source' });
    } else {
      pushToast({ tone: 'warning', title: 'Invalid YouTube URL or 11-char video ID' });
    }
  };

  return (
    <aside
      aria-label="Official YouTube Video Player"
      aria-hidden={!active}
      className={[
        'sn-yt-stage',
        active ? 'sn-yt-stage--visible' : 'sn-yt-stage--idle',
        youtubeTheaterOpen ? 'sn-yt-stage--theater' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="sn-yt-stage__header">
        <div className="sn-yt-stage__badge">
          <span className="sn-live-dot" aria-hidden="true" />
          <Tv size={14} />
          <span>Full Track · YouTube</span>
        </div>

        <div className="sn-yt-stage__actions">
          {hasPreviewFallback && (
            <button
              type="button"
              className="sn-yt-stage__btn"
              aria-label="Switch to 30s audio preview"
              title="Close video & play 30s audio preview"
              onClick={() => {
                fallbackCurrentTrackToPreview();
                pushToast({ tone: 'info', title: 'Switched to 30s audio preview' });
              }}
            >
              <Volume2 size={15} />
            </button>
          )}

          <button
            type="button"
            className="sn-yt-stage__btn"
            aria-label="Switch YouTube video URL"
            title="Paste another official YouTube URL or video ID"
            onClick={() => setCustomOpen((v) => !v)}
          >
            <Link2 size={15} />
          </button>

          {videoId && (
            <a
              href={`https://www.youtube.com/watch?v=${videoId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="sn-yt-stage__btn"
              aria-label="Open on YouTube"
              title="Watch on YouTube"
            >
              <ExternalLink size={15} />
            </a>
          )}

          <button
            type="button"
            className="sn-yt-stage__btn"
            aria-label={youtubeTheaterOpen ? 'Dock YouTube player' : 'Expand YouTube theater'}
            onClick={() => setYoutubeTheaterOpen(!youtubeTheaterOpen)}
          >
            {youtubeTheaterOpen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      {/* Unobscured 16:9 Official YouTube IFrame Viewport */}
      <div className="sn-yt-stage__viewport">
        <div ref={hostRef} id="sonora-youtube-iframe-host" className="sn-yt-stage__host" />
      </div>

      {customOpen && currentTrack && (
        <form onSubmit={handleApplyCustom} className="sn-yt-stage__custom-form">
          <input
            type="text"
            className="sn-input"
            style={{ height: 36, fontSize: 12.5 }}
            placeholder="Paste YouTube URL or video ID…"
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
          />
          <button type="submit" className="sn-btn sn-btn--primary sn-btn--sm">
            Load
          </button>
        </form>
      )}

      <div className="sn-yt-stage__footnote">
        <Info size={12} style={{ flexShrink: 0 }} />
        <span>Visible per YouTube terms · Pauses when screen locks (use Audius or Local for background play)</span>
      </div>
    </aside>
  );
};
