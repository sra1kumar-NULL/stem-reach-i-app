/**
 * Every colour the app ships (ADR-0005). Pure and import-free so tests can read the real tokens.
 * `global.css` mirrors these per `@variant` through CSS_VAR_TO_COLOR; theme-contrast.test.ts checks
 * the mirror both ways and the WCAG pairs per mode. Components never contain colour literals or
 * raw `Nord.*`: they read `useTheme()` (Colors) or a uniwind class.
 */

/** Raw Nord palette (16 colours, https://www.nordtheme.com). */
export const Nord = {
  /** Polar Night — dark surfaces */
  nord0: '#2E3440',
  nord1: '#3B4252',
  nord2: '#434C5E',
  nord3: '#4C566A',
  /** Snow Storm — light surfaces, dark-mode text */
  nord4: '#D8DEE9',
  nord5: '#E5E9F0',
  nord6: '#ECEFF4',
  /** Frost — blues */
  nord7: '#8FBCBB',
  nord8: '#88C0D0',
  nord9: '#81A1C1',
  nord10: '#5E81AC',
  /** Aurora — accents */
  nord11: '#BF616A',
  nord12: '#D08770',
  nord13: '#EBCB8B',
  nord14: '#A3BE8C',
  nord15: '#B48EAD',
} as const;

const light = {
  text: Nord.nord0,
  background: Nord.nord6,
  backgroundElement: Nord.nord5,
  backgroundSelected: Nord.nord4,
  textSecondary: Nord.nord3,
  /** Control boundary (inputs, outline buttons): keeps >= 3:1 on adjacent surfaces. */
  border: Nord.nord3,
  /** Frost nord10 darkened (same hue): nord6 labels reach 4.82:1 (raw nord10 gave 3.50:1). */
  primary: '#4C6A91',
  /** Label, icon and spinner colour on a `primary` fill. */
  onPrimary: Nord.nord6,
  /** Solid destructive fill: white / nord6 labels reach 6.24:1 / 5.41:1 (raw nord11 gave 4.09:1). */
  destructive: '#A33F4A',
  /* Accent-coloured text on light surfaces (same Nord hue, lightness lowered for >= 4.5:1). */
  primaryText: '#446083',
  successText: '#526B3D',
  warnText: '#846017',
  dangerText: '#9C3F48',
  purpleText: '#7E5376',
} as const;

const dark = {
  text: Nord.nord6,
  background: Nord.nord0,
  backgroundElement: Nord.nord1,
  backgroundSelected: Nord.nord2,
  textSecondary: Nord.nord4,
  /** Nord3 outlines: the strongest Polar Night step that still reads as a line. */
  border: Nord.nord3,
  primary: '#4C6A91',
  onPrimary: Nord.nord6,
  destructive: '#A33F4A',
  /* Accent-coloured text on dark surfaces (same Nord hue, lightness raised for >= 4.5:1). */
  primaryText: '#ABBDD3',
  successText: '#BACEA9',
  warnText: '#EBCB8B',
  dangerText: '#E8BBC0',
  purpleText: '#D2BBCD',
} as const satisfies Record<keyof typeof light, string>;

export const Colors = { light, dark } as const;

export type ColorKey = keyof typeof light;
export type ColorScheme = keyof typeof Colors;

/**
 * The one mapping between the two styling channels: every CSS custom property declared in
 * `global.css` `@variant light` / `@variant dark`, and the Colors key whose value it must equal.
 */
export const CSS_VAR_TO_COLOR = {
  '--background': 'background',
  '--foreground': 'text',
  '--card': 'backgroundElement',
  '--popover': 'backgroundElement',
  '--popover-foreground': 'text',
  '--secondary': 'backgroundSelected',
  '--secondary-foreground': 'text',
  '--accent': 'backgroundSelected',
  '--accent-foreground': 'text',
  '--muted': 'backgroundElement',
  '--muted-foreground': 'textSecondary',
  '--border': 'border',
  '--input': 'border',
  '--primary': 'primary',
  '--primary-foreground': 'onPrimary',
  '--destructive': 'destructive',
  '--primary-text': 'primaryText',
  '--success-text': 'successText',
  '--warn-text': 'warnText',
  '--danger-text': 'dangerText',
  '--purple-text': 'purpleText',
} as const satisfies Record<`--${string}`, ColorKey>;

/** CSS variables with no Colors mirror, and why. */
export const CSS_ONLY = {
  '--ring': 'web focus ring (focus-visible); native draws no focus ring',
} as const satisfies Record<`--${string}`, string>;

/** Colors keys with no CSS variable, and why. */
export const JS_ONLY = {} as const satisfies Partial<Record<ColorKey, string>>;
