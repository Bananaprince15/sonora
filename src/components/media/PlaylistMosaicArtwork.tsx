import React from 'react';
import { ListMusic } from 'lucide-react';
import { resolveArtworkSrc } from '@/utils/artwork';

interface PlaylistMosaicArtworkProps {
  artworks: Array<string | null | undefined>;
  alt: string;
  size?: number;
  className?: string;
}

/**
 * Renders a crisp 2x2 artwork mosaic when 4+ unique covers exist,
 * falling back gracefully to 1 sharp cover or a minimal icon tile.
 */
export const PlaylistMosaicArtwork: React.FC<PlaylistMosaicArtworkProps> = ({
  artworks,
  alt,
  size = 56,
  className = '',
}) => {
  const unique = Array.from(
    new Set(
      artworks
        .map((u) => (u ? resolveArtworkSrc(u, 'thumb') : ''))
        .filter((u): u is string => Boolean(u && u.trim())),
    ),
  ).slice(0, 4);

  if (unique.length >= 4) {
    return (
      <div
        className={`sn-playlist-mosaic ${className}`.trim()}
        data-playlist-mosaic="true"
        aria-label={alt}
        style={{ width: size, height: size }}
      >
        {unique.map((src, idx) => (
          <img key={`${idx}-${src}`} src={src} alt="" loading="lazy" />
        ))}
      </div>
    );
  }

  if (unique.length >= 1) {
    return (
      <div
        className={`sn-playlist-mosaic sn-playlist-mosaic--single ${className}`.trim()}
        style={{ width: size, height: size }}
      >
        <img src={unique[0]} alt={alt} loading="lazy" />
      </div>
    );
  }

  return (
    <div
      className={`sn-playlist-mosaic sn-playlist-mosaic--empty ${className}`.trim()}
      aria-label={alt}
      style={{ width: size, height: size }}
    >
      <ListMusic size={Math.max(18, Math.round(size * 0.4))} />
    </div>
  );
};
