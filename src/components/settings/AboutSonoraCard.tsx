import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Cpu,
  Disc3,
  Layers,
  Quote,
  Sliders,
  Sparkles,
} from 'lucide-react';
import creatorAvatarUrl from '@/assets/creator_avatar.jpg';
import { CollapsibleSection, TactileSettingRow, triggerLightHaptic } from '@/components/settings/SettingsPrimitives';
import { useSystemDiagnostics } from '@/hooks/useSystemDiagnostics';
import { androidBridge } from '@/services/androidBridge';
import { getDynamicAppVersion } from '@/utils/appVersion';

const FEATURE_ROWS: { icon: React.ReactNode; label: string; value: string }[] = [
  { icon: <Disc3 size={15} />, label: 'Playback Engine', value: 'Media3 ExoPlayer' },
  { icon: <Sliders size={15} />, label: 'Audio Processing', value: '5-Band EQ · Bass Boost · Crossfade' },
  { icon: <Quote size={15} />, label: 'Lyrics', value: 'Synced & Offline Cached (LRCLIB)' },
  { icon: <Layers size={15} />, label: 'Architecture', value: 'Decoupled Multi-Server API' },
  { icon: <Sparkles size={15} />, label: 'Interface', value: 'Obsidian Dark · Frosted Glass' },
];

export const AboutSonoraCard: React.FC<{ defaultExpanded?: boolean }> = ({
  defaultExpanded = false,
}) => {
  const diagnostics = useSystemDiagnostics();
  const isAndroid = androidBridge.isAndroid();
  const deviceInfo = isAndroid ? androidBridge.getDeviceInfo() : null;
  const appVersion = getDynamicAppVersion(diagnostics.appInfo?.version);

  const [imgFailed, setImgFailed] = useState(false);
  const [avatarTapped, setAvatarTapped] = useState(false);
  const [avatarPressed, setAvatarPressed] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(defaultExpanded);
  const tapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (tapTimerRef.current !== null) {
        window.clearTimeout(tapTimerRef.current);
      }
    };
  }, []);

  const handleAvatarTap = () => {
    triggerLightHaptic();
    setAvatarTapped(true);
    if (tapTimerRef.current !== null) {
      window.clearTimeout(tapTimerRef.current);
    }
    tapTimerRef.current = window.setTimeout(() => setAvatarTapped(false), 360);
  };

  return (
    <section className="sn-about-card" aria-label="About Sonora">
      {/* Developer Profile Hero */}
      <div className="sn-about-hero">
        <button
          type="button"
          className="sn-about-avatar-btn"
          aria-label="Bosilu Dissanayake profile photo"
          data-pressed={avatarPressed ? 'true' : undefined}
          data-tapped={avatarTapped ? 'true' : undefined}
          onPointerDown={() => setAvatarPressed(true)}
          onPointerUp={() => setAvatarPressed(false)}
          onPointerLeave={() => setAvatarPressed(false)}
          onPointerCancel={() => setAvatarPressed(false)}
          onClick={handleAvatarTap}
        >
          {!imgFailed ? (
            <img
              src={creatorAvatarUrl}
              alt="Bosilu Dissanayake"
              className="sn-about-avatar-img"
              onError={() => setImgFailed(true)}
            />
          ) : (
            <span className="sn-about-avatar-fallback" aria-hidden="true">
              BD
            </span>
          )}
        </button>

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div style={{ fontSize: 17, fontWeight: 700, color: '#FFFFFF', letterSpacing: '-0.3px' }}>
            Bosilu Dissanayake
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            Creator &amp; Lead Developer
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#FFFFFF', letterSpacing: '-0.2px' }}>
              Sonora
            </span>
            <span className="sn-about-version-badge sn-tabular">v{appVersion}</span>
          </div>
        </div>
      </div>

      <div
        style={{
          padding: '0 16px 14px',
          fontSize: 13,
          lineHeight: 1.45,
          color: 'var(--text-secondary)',
        }}
      >
        Native full-length music playback powered by Media3 ExoPlayer.
      </div>

      {/* Feature Summary Rows */}
      {FEATURE_ROWS.map((row) => (
        <div key={row.label} className="sn-about-feature-row">
          <div className="sn-about-feature-row__left">
            <span style={{ color: '#0A84FF', display: 'inline-flex', flexShrink: 0 }}>
              {row.icon}
            </span>
            <span>{row.label}</span>
          </div>
          <span className="sn-about-feature-row__val">{row.value}</span>
        </div>
      ))}

      {/* Expandable Runtime Diagnostics */}
      <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)' }}>
        <TactileSettingRow
          style={{ borderBottom: 'none', minHeight: 50 }}
          onClick={() => setDetailsOpen((v) => !v)}
          aria-expanded={detailsOpen}
        >
          <span className="sn-settings-badge-neutral">
            <Cpu size={15} />
          </span>
          <div className="sn-ios-row__body">
            <span className="sn-ios-row__title" style={{ fontSize: 14.5 }}>
              Runtime &amp; Diagnostics
            </span>
          </div>
          <ChevronDown
            size={16}
            className={`sn-ios-row__chevron sn-chevron-rot ${detailsOpen ? 'sn-chevron-rot--open' : ''}`.trim()}
          />
        </TactileSettingRow>
        <CollapsibleSection open={detailsOpen}>
          <div
            className="font-mono sn-tabular"
            style={{
              padding: '0 16px 16px',
              fontSize: 12,
              color: 'var(--text-secondary)',
              display: 'flex',
              flexDirection: 'column',
              gap: 5,
            }}
          >
            <div>version: {appVersion}</div>
            <div>
              platform:{' '}
              {deviceInfo
                ? `Android ${deviceInfo.release} (API ${deviceInfo.sdkInt}, ${deviceInfo.model})`
                : diagnostics.appInfo
                  ? `${diagnostics.appInfo.platform} (${diagnostics.appInfo.arch})`
                  : 'Web Preview'}
            </div>
            <div>schema: {diagnostics.appInfo?.schemaVersion ?? 'room-v1 / sqlite-wal'}</div>
            {diagnostics.health && (
              <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                {diagnostics.health.subsystems.map((sub) => (
                  <div key={sub.id}>
                    <strong style={{ color: '#FFFFFF', fontWeight: 600 }}>{sub.name}</strong> — {sub.detail}
                  </div>
                ))}
              </div>
            )}
          </div>
        </CollapsibleSection>
      </div>
    </section>
  );
};
