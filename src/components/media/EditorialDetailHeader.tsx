import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, Play, Shuffle } from 'lucide-react';
import { Artwork } from '@/components/media/MediaPrimitives';
import { androidBridge } from '@/services/androidBridge';
import { extractArtworkPalette } from '@/utils/colorExtract';

export interface EditorialDetailHeaderProps {
  variant: 'album' | 'playlist' | 'liked' | 'artist';
  title: string;
  subtitle?: string;
  meta?: string;
  artworkUrl?: string | null;
  heroArtworkNode?: React.ReactNode;
  scrollContainerRef?: React.RefObject<HTMLElement | null>;
  onBack?: () => void;
  onPlay?: () => void;
  onShuffle?: () => void;
  playDisabled?: boolean;
  playLabel?: string;
  shuffleLabel?: string;
  accentHex?: string;
  extraActions?: React.ReactNode;
}

export const EditorialDetailHeader: React.FC<EditorialDetailHeaderProps> = ({
  variant,
  title,
  subtitle,
  meta,
  artworkUrl,
  heroArtworkNode,
  scrollContainerRef,
  onBack,
  onPlay,
  onShuffle,
  playDisabled = false,
  playLabel = 'Play',
  shuffleLabel = 'Shuffle',
  accentHex = '#0A84FF',
  extraActions,
}) => {
  const headerRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const [stickyVisible, setStickyVisible] = useState(false);
  const [pullPx, setPullPx] = useState(0);
  const [tintRgb, setTintRgb] = useState<string>('10, 132, 255');

  useEffect(() => {
    let active = true;
    if (!artworkUrl) {
      setTintRgb(variant === 'liked' ? '10, 132, 255' : '28, 28, 34');
      return;
    }
    void extractArtworkPalette(artworkUrl, title)
      .then((pal) => {
        if (!active) return;
        const hex = (pal.vibrantHex || pal.dominantHex || '#0A84FF').replace('#', '');
        if (hex.length === 6) {
          const r = parseInt(hex.slice(0, 2), 16) || 10;
          const g = parseInt(hex.slice(2, 4), 16) || 132;
          const b = parseInt(hex.slice(4, 6), 16) || 255;
          setTintRgb(`${r}, ${g}, ${b}`);
        }
      })
      .catch(() => {
        // fallback stays
      });
    return () => {
      active = false;
    };
  }, [artworkUrl, variant]);

  useEffect(() => {
    const getScrollTop = () => {
      const el = scrollContainerRef?.current;
      if (el) return el.scrollTop;
      const mobileMain = headerRef.current?.closest('.sn-mobile-scroll') as HTMLElement | null;
      if (mobileMain) return mobileMain.scrollTop;
      const mainPane = headerRef.current?.closest('main') as HTMLElement | null;
      if (mainPane) return mainPane.scrollTop;
      return typeof window !== 'undefined' ? window.scrollY : 0;
    };

    const targetEl =
      scrollContainerRef?.current ??
      (headerRef.current?.closest('.sn-mobile-scroll') as HTMLElement | null) ??
      (headerRef.current?.closest('main') as HTMLElement | null) ??
      (typeof window !== 'undefined' ? window : null);

    const onScroll = () => {
      const threshold = variant === 'artist' ? 210 : 230;
      setStickyVisible(getScrollTop() > threshold);
    };

    onScroll();
    targetEl?.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      targetEl?.removeEventListener('scroll', onScroll);
    };
  }, [scrollContainerRef, variant]);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (variant !== 'artist') return;
    const scroller =
      scrollContainerRef?.current ??
      (headerRef.current?.closest('.sn-mobile-scroll') as HTMLElement | null);
    if (scroller && scroller.scrollTop > 2) {
      touchStartYRef.current = null;
      return;
    }
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (variant !== 'artist' || touchStartYRef.current === null) return;
    const dy = (e.touches[0]?.clientY ?? touchStartYRef.current) - touchStartYRef.current;
    if (dy > 0) {
      setPullPx(Math.min(120, dy * 0.65));
    } else {
      setPullPx(0);
    }
  };

  const handleTouchEnd = () => {
    touchStartYRef.current = null;
    if (pullPx !== 0) setPullPx(0);
  };

  const heroPullScale = variant === 'artist' ? 1 + pullPx / 320 : 1;

  return (
    <div
      ref={headerRef}
      className={`sn-editorial-header sn-editorial-header--${variant}`}
      data-editorial-header={variant}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      <div
        className={`sn-editorial-sticky-bar ${stickyVisible ? 'sn-editorial-sticky-bar--visible' : ''}`.trim()}
        data-editorial-sticky-bar="true"
        data-sticky-visible={stickyVisible ? 'true' : 'false'}
      >
        {onBack ? (
          <button
            type="button"
            className="sn-editorial-sticky-bar__back"
            aria-label="Back"
            onClick={() => {
              androidBridge.triggerHaptic('tick');
              onBack();
            }}
          >
            <ChevronLeft size={22} />
          </button>
        ) : (
          <span style={{ width: 32 }} />
        )}
        <span className="sn-editorial-sticky-bar__title">{title}</span>
        {onPlay ? (
          <button
            type="button"
            className="sn-editorial-sticky-bar__play"
            aria-label={`Play ${title}`}
            disabled={playDisabled}
            style={{ backgroundColor: accentHex }}
            onClick={() => {
              androidBridge.triggerHaptic('confirm');
              onPlay();
            }}
          >
            <Play size={15} fill="#FFFFFF" strokeWidth={0} style={{ marginLeft: 1 }} />
          </button>
        ) : (
          <span style={{ width: 32 }} />
        )}
      </div>

      {variant === 'artist' ? (
        <div className="sn-editorial-artist-hero">
          <div
            className="sn-editorial-artist-hero__media"
            style={{
              transform: `scale(${heroPullScale})`,
              transition: pullPx > 0 ? 'none' : 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            {heroArtworkNode ?? (
              <Artwork src={artworkUrl} alt={title} size={420} fallbackKind="artist" />
            )}
          </div>
          <div
            className="sn-editorial-artist-hero__scrim"
            aria-hidden="true"
            style={{
              backgroundImage:
                'linear-gradient(180deg, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.34) 55%, #000000 100%)',
            }}
          />
          <div className="sn-editorial-artist-hero__content">
            <h1 className="sn-editorial-artist-hero__title">{title}</h1>
            {(subtitle || meta) && (
              <p className="sn-editorial-artist-hero__meta sn-tabular">
                {[subtitle, meta]
                  .filter(Boolean)
                  .flatMap((part) => String(part).split(' · '))
                  .map((seg, idx) => (
                    <React.Fragment key={idx}>
                      {idx > 0 && <span aria-hidden="true"> · </span>}
                      <span>{seg}</span>
                    </React.Fragment>
                  ))}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div
          className="sn-editorial-album-hero"
          style={{
            backgroundImage: `radial-gradient(circle at 50% 24%, rgba(${tintRgb}, 0.44) 0%, rgba(${tintRgb}, 0.14) 44%, #000000 84%)`,
          }}
        >
          <div className="sn-editorial-album-hero__art">
            {heroArtworkNode ?? (
              <Artwork
                src={artworkUrl}
                alt={title}
                size={230}
                fallbackKind={variant === 'album' ? 'album' : 'playlist'}
              />
            )}
          </div>
          <div className="sn-editorial-album-hero__copy">
            <h1 className="sn-editorial-album-hero__title">{title}</h1>
            {subtitle && (
              <div className="sn-editorial-album-hero__subtitle" style={{ color: accentHex }}>
                {subtitle}
              </div>
            )}
            {meta && (
              <div className="sn-editorial-album-hero__meta sn-tabular">
                {meta.split(' · ').map((seg, idx) => (
                  <React.Fragment key={idx}>
                    {idx > 0 && <span aria-hidden="true"> · </span>}
                    <span>{seg}</span>
                  </React.Fragment>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {(onPlay || onShuffle) && (
        <div className="sn-editorial-actions" data-editorial-actions="true">
          {onPlay && (
            <button
              type="button"
              className="sn-editorial-action-btn sn-editorial-action-btn--primary"
              style={{ backgroundColor: accentHex }}
              disabled={playDisabled}
              onClick={() => {
                androidBridge.triggerHaptic('confirm');
                onPlay();
              }}
            >
              <Play size={16} fill="#FFFFFF" strokeWidth={0} />
              <span>{playLabel}</span>
            </button>
          )}
          {onShuffle && (
            <button
              type="button"
              className="sn-editorial-action-btn sn-editorial-action-btn--secondary"
              style={{ color: accentHex }}
              disabled={playDisabled}
              onClick={() => {
                androidBridge.triggerHaptic('tick');
                onShuffle();
              }}
            >
              <Shuffle size={16} />
              <span>{shuffleLabel}</span>
            </button>
          )}
        </div>
      )}

      {extraActions && <div className="sn-editorial-extra-actions">{extraActions}</div>}
    </div>
  );
};
