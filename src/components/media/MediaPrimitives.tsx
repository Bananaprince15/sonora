import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Disc3, ListMusic, Music2, User } from 'lucide-react';
import { AnimatedPlayIcon } from '@/components/media/MotionControls';
import { ArtworkUrlResolver, resolveArtworkSrc } from '@/utils/artwork';
import { SONORA_SPRING_SNAPPY, useMotionSafe } from '@/utils/motion';

export type ArtworkFallbackKind = 'track' | 'album' | 'artist' | 'playlist';

export interface ArtworkProps {
  src?: string | null;
  alt: string;
  size?: number | string;
  circle?: boolean;
  sharp?: boolean;
  eager?: boolean;
  fallbackKind?: ArtworkFallbackKind;
  fallbackIcon?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

export const Artwork: React.FC<ArtworkProps> = React.memo(({
  src,
  alt,
  size,
  circle = false,
  sharp = false,
  eager = false,
  fallbackKind = 'track',
  fallbackIcon,
  className = '',
  style,
}) => {
  const [candidateIdx, setCandidateIdx] = useState(0);
  useEffect(() => {
    setCandidateIdx(0);
  }, [src]);

  const sizeHint =
    typeof size === 'number'
      ? size <= 80
        ? 'thumb'
        : size >= 220
          ? 'full'
          : 'card'
      : size === '100%'
        ? 'full'
        : 'card';

  const candidates = ArtworkUrlResolver.getFallbackCandidates(src, sizeHint);
  const resolved = candidateIdx < candidates.length ? candidates[candidateIdx] ?? null : null;
  const shouldCropLetterbox = ArtworkUrlResolver.isLetterboxedYouTubeUrl(resolved);
  const iconSize = typeof size === 'number' ? Math.max(16, Math.round(size * 0.4)) : 32;

  const renderFallback = () => {
    if (fallbackIcon) return fallbackIcon;
    switch (fallbackKind) {
      case 'artist':
        return <User size={iconSize} />;
      case 'album':
        return <Disc3 size={iconSize} />;
      case 'playlist':
        return <ListMusic size={iconSize} />;
      default:
        return <Music2 size={iconSize} />;
    }
  };

  return (
    <div
      className={[
        'sn-artwork',
        circle ? 'sn-artwork--circle' : '',
        sharp ? 'sn-artwork--sharp' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        ...(size !== undefined ? { width: size, height: size } : {}),
        ...style,
      }}
    >
      {resolved ? (
        <img
          src={resolved}
          alt={alt}
          width={typeof size === 'number' ? size : sizeHint === 'thumb' ? 56 : 200}
          height={typeof size === 'number' ? size : sizeHint === 'thumb' ? 56 : 200}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          data-letterbox-crop={shouldCropLetterbox ? 'true' : undefined}
          style={
            shouldCropLetterbox
              ? { transform: 'scale(1.34)', objectFit: 'cover' }
              : undefined
          }
          onError={() => setCandidateIdx((idx) => idx + 1)}
        />
      ) : (
        renderFallback()
      )}
    </div>
  );
});
Artwork.displayName = 'Artwork';

export interface PlayFabProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'sm' | 'md' | 'lg';
  playing?: boolean;
}

export const PlayFab: React.FC<PlayFabProps> = ({
  size = 'md',
  playing = false,
  className = '',
  ...rest
}) => {
  const iconPx = size === 'sm' ? 16 : size === 'lg' ? 24 : 21;
  return (
    <button
      type="button"
      className={`sn-play-fab sn-play-fab--${size} ${className}`.trim()}
      {...rest}
    >
      <AnimatedPlayIcon isPlaying={playing} size={iconPx} />
    </button>
  );
};

export interface MediaCardProps {
  title: string;
  subtitle: string;
  artworkSrc?: string | null;
  circle?: boolean;
  fallbackKind?: ArtworkFallbackKind;
  fallbackIcon?: React.ReactNode;
  onClick: () => void;
  onPlay?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  playLabel?: string;
}

export const MediaCard: React.FC<MediaCardProps> = React.memo(({
  title,
  subtitle,
  artworkSrc,
  circle = false,
  fallbackKind = 'album',
  fallbackIcon,
  onClick,
  onPlay,
  onContextMenu,
  playLabel,
}) => {
  const motionSafe = useMotionSafe();
  return (
    <motion.div
      role="button"
      tabIndex={0}
      className="sn-media-card"
      whileTap={motionSafe ? { scale: 0.97 } : undefined}
      transition={SONORA_SPRING_SNAPPY}
      onClick={onClick}
      onContextMenu={onContextMenu}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <div className="sn-media-card__art">
        <Artwork
          src={artworkSrc}
          alt={title}
          circle={circle}
          fallbackKind={fallbackKind}
          fallbackIcon={fallbackIcon}
        />
        {onPlay && (
          <PlayFab
            size="md"
            className="sn-media-card__play"
            aria-label={playLabel ?? `Play ${title}`}
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
          />
        )}
      </div>
      <div className="sn-media-card__title">{title}</div>
      <div className="sn-media-card__subtitle">{subtitle}</div>
    </motion.div>
  );
});
MediaCard.displayName = 'MediaCard';

export interface ShelfSectionProps {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  children: React.ReactNode;
}

export const ShelfSection: React.FC<ShelfSectionProps> = ({
  title,
  actionLabel,
  onAction,
  children,
}) => {
  return (
    <section className="sn-shelf">
      <div className="sn-shelf__header">
        <h2 className="sn-shelf__title">{title}</h2>
        {actionLabel && onAction && (
          <button type="button" className="sn-shelf__action" onClick={onAction}>
            {actionLabel}
          </button>
        )}
      </div>
      {children}
    </section>
  );
};

export interface ShortcutTileProps {
  title: string;
  artworkSrc?: string | null;
  icon?: React.ReactNode;
  accentBg?: string;
  onClick: () => void;
  onPlay?: () => void;
}

export const ShortcutTile: React.FC<ShortcutTileProps> = React.memo(({
  title,
  artworkSrc,
  icon,
  accentBg,
  onClick,
  onPlay,
}) => {
  const resolved = resolveArtworkSrc(artworkSrc);
  return (
    <div
      role="button"
      tabIndex={0}
      className="sn-shortcut-tile"
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick();
        }
      }}
    >
      <div
        className="sn-shortcut-tile__art"
        style={accentBg ? { background: accentBg, color: '#FFFFFF' } : undefined}
      >
        {resolved ? <img src={resolved} alt={title} width={56} height={56} loading="lazy" decoding="async" /> : icon ?? <Music2 size={22} />}
      </div>
      <span className="sn-shortcut-tile__label">{title}</span>
      {onPlay && (
        <PlayFab
          size="sm"
          className="sn-shortcut-tile__play"
          aria-label={`Play ${title}`}
          onClick={(e) => {
            e.stopPropagation();
            onPlay();
          }}
        />
      )}
    </div>
  );
});
ShortcutTile.displayName = 'ShortcutTile';

export interface EntityHeaderProps {
  typeLabel: string;
  title: string;
  description?: string;
  meta: React.ReactNode;
  artworkSrc?: string | null;
  circle?: boolean;
  fallbackKind?: ArtworkFallbackKind;
  fallbackIcon?: React.ReactNode;
  artworkBg?: string;
}

export const EntityHeader: React.FC<EntityHeaderProps> = ({
  typeLabel,
  title,
  description,
  meta,
  artworkSrc,
  circle = false,
  fallbackKind = 'album',
  fallbackIcon,
  artworkBg,
}) => {
  return (
    <header className="sn-entity-header">
      <div className="sn-entity-header__art">
        <Artwork
          src={artworkSrc}
          alt={title}
          circle={circle}
          fallbackKind={fallbackKind}
          fallbackIcon={fallbackIcon}
          style={artworkBg ? { background: artworkBg, color: '#FFFFFF' } : undefined}
        />
      </div>
      <div className="sn-entity-header__info">
        <span className="sn-entity-header__type">{typeLabel}</span>
        <h1 className="sn-entity-header__title">{title}</h1>
        {description && <p className="sn-entity-header__desc">{description}</p>}
        <div className="sn-entity-header__meta">{meta}</div>
      </div>
    </header>
  );
};
