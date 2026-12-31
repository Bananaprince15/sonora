import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..', 'src');

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

describe('v0.5.9 de-slop audit', () => {
  const tsx = walk(root).filter((f) => f.endsWith('.tsx'));

  it('has no Sparkles icon or sparkle emoji anywhere in the UI', () => {
    for (const f of tsx) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/\bSparkles\b/);
      expect(src, f).not.toContain('✨');
    }
  });

  it('has no OFFICIAL RELEASE eyebrow badges', () => {
    for (const f of tsx) expect(readFileSync(f, 'utf8'), f).not.toContain('OFFICIAL RELEASE');
  });

  it('keeps gradients out of stylesheets (dock fade is inline TSX)', () => {
    const css = readFileSync(join(root, 'styles', 'mobile.css'), 'utf8');
    expect(css).not.toMatch(/linear-gradient|radial-gradient/);
    const layout = readFileSync(join(root, 'components', 'mobile', 'MobileLayout.tsx'), 'utf8');
    expect(layout).toContain('sn-lg-dock-fade');
  });

  it('applies Liquid Glass only to the dock/mini-player in the v0.5.9 block', () => {
    const css = readFileSync(join(root, 'styles', 'mobile.css'), 'utf8');
    const block = css.slice(css.indexOf('SONORA v0.5.9'));
    const glass = [...block.matchAll(/([^{}]+)\{[^}]*(?:blur\(28px\)|var\(--glass-blur\))[^}]*\}/g)].map((m) => m[1]);
    expect(glass.join(' ')).toMatch(/sn-lg-edge-dock/);
    expect(glass.join(' ')).not.toMatch(/sn-track-row|sn-ios-card|sn-home-/);
  });
});
