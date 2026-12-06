/**
 * Theme entry point: re-exports the pure tokens in `palette.ts` / `typography.ts` (ADR-0005) and
 * adds the platform-dependent pieces (fonts per platform, `Type`).
 */

import '@/global.css';

import { Platform } from 'react-native';

import { Colors, Nord } from './palette';
import { NATIVE_TYPE, WEB_TYPE, type TypeKey } from './typography';

export { Colors, Nord } from './palette';
export type { ColorKey, ColorScheme } from './palette';
export type { NativeFamily, TypeKey } from './typography';

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

/**
 * Readable label/icon color (nord0 or nord6) for a SOLID accent fill — avatar
 * chips, status pills, pastel buttons — where the fill does not follow the
 * theme. Picks whichever has the higher WCAG contrast against the fill.
 * For accent *text on theme surfaces*, use the `--*-text` tokens instead.
 */
export function onAccent(fill: string): string {
  const toRgb = (hex: string) => {
    const h = hex.replace('#', '');
    return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const luminance = (rgb: number[]) => {
    const [r, g, b] = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrastWith = (fg: string) => {
    const [a, b] = [luminance(toRgb(fg)), luminance(toRgb(fill))].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  };
  return contrastWith(Nord.nord0) >= contrastWith(Nord.nord6) ? Nord.nord0 : Nord.nord6;
}

/** Semantic accent palette (Nord-derived) shared across light & dark mode. */
export const Accents = {
  /* Frost nord10 darkened (same hue) — mirrors the CSS `--primary`. nord6/white
     labels on it reach 4.82:1 / 5.56:1 (raw nord10 gave 3.50:1 / 4.03:1).
     This is a FILL colour: for primary-coloured text or icons on a theme
     surface use `Colors[scheme].primaryText` instead (2.25:1 on Polar Night). */
  primary: '#4C6A91',
  primarySoft: 'rgba(94, 129, 172, 0.18)',
  success: Nord.nord14,
  successSoft: 'rgba(163, 190, 140, 0.18)',
  warn: Nord.nord13,
  warnSoft: 'rgba(235, 203, 139, 0.18)',
  danger: Nord.nord11,
  /** Solid destructive FILL (mirrors the CSS `--destructive`, same in both modes). */
  destructive: Colors.light.destructive,
  dangerSoft: 'rgba(191, 97, 106, 0.18)',
  purple: Nord.nord15,
  purpleSoft: 'rgba(180, 142, 173, 0.18)',
  pink: Nord.nord12,
  pinkSoft: 'rgba(208, 135, 112, 0.18)',
  teal: Nord.nord7,
  tealSoft: 'rgba(143, 188, 187, 0.18)',
  /** Control boundary, same in both modes (mirrors Colors.*.border). */
  border: Nord.nord3,
} as const;

export const Fonts = Platform.select({
  ios: {
    /** Body font */
    sans: 'Nunito_400Regular',
    /** Headings — kid-friendly rounded font */
    rounded: 'Fredoka_600SemiBold',
    /** System fallbacks */
    serif: 'ui-serif',
    mono: 'ui-monospace',
  },
  android: {
    sans: 'Nunito_400Regular',
    rounded: 'Fredoka_600SemiBold',
    serif: 'serif',
    mono: 'monospace',
  },
  default: {
    sans: 'Nunito_400Regular',
    rounded: 'Fredoka_600SemiBold',
    serif: 'serif',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-sans)',
    rounded: 'var(--font-rounded)',
    serif: 'var(--font-serif)',
    mono: 'var(--font-mono)',
  },
});

type TypeStyle = { fontFamily: string; fontWeight: '400' | '500' | '600' | '700' };

/**
 * Text styles: the only place a font weight is set (ADR-0005). Native names the file for each
 * weight (no faux bold on Android); web uses the self-hosted stack plus the weight.
 */
export const Type = Object.fromEntries(
  Object.entries(Platform.OS === 'web' ? WEB_TYPE : NATIVE_TYPE).map(([key, t]) => [key, { fontFamily: t.family, fontWeight: t.weight }]),
) as { readonly [K in TypeKey]: Readonly<TypeStyle> };

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;
