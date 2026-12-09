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

/*
 * Direction A, "Nord, but alive". Every hue is a Nord hue; lightness is adjusted per mode for
 * WCAG, like the `*Text` tokens. Neutrals outside Nord only for the dark page and the light card.
 */
const light = {
  /* Surface ladder: page -> card -> raised (answer box, options, chips inside a card). */
  text: Nord.nord0,
  background: Nord.nord5,
  backgroundElement: '#FFFFFF',
  backgroundSelected: Nord.nord6,
  textSecondary: Nord.nord3,
  /** Control boundary (inputs, outline buttons, unchecked boxes): >= 3:1 on card and page. */
  border: Nord.nord3,
  /** Decorative edge of non-interactive containers. No contrast requirement; never a control's only edge. */
  hairline: Nord.nord4,
  /** Progress-bar track (decorative; the fill carries the value). */
  track: Nord.nord4,

  /** The next action. Frost hue darkened so a white label reaches 4.5:1. */
  primary: '#3E6A84',
  /** Label, icon and spinner colour on a `primary` fill. */
  onPrimary: '#FFFFFF',
  /** `primary` at 15% alpha: selected rows, icon wells. */
  primarySoft: '#3E6A8426',
  /** Solid destructive fill and its label (white reaches 6.24:1). */
  destructive: '#A33F4A',
  onDestructive: '#FFFFFF',
  /** "Show answer". */
  reveal: Nord.nord13,
  onReveal: Nord.nord0,
  /** Progress bolt (icon). */
  progress: '#A67C1E',
  /** Streak flame (icon) and the streak number. */
  streak: '#B4583A',
  streakText: '#A04E33',

  /* Status: answer feedback and calendar day states only. */
  ok: '#5C7A47',
  onOk: '#FFFFFF',
  wrong: Nord.nord11,
  pending: '#9C7420',
  /** Missed is neutral, never red. */
  missed: '#6B7589',
  today: '#3E6A84',

  /* Accent-coloured text on light surfaces (same Nord hue, lightness lowered for >= 4.5:1). */
  primaryText: '#3E6A84',
  successText: '#4F6B3A',
  warnText: '#846017',
  dangerText: '#9C3F48',
  purpleText: '#7E5376',

  /* Subject identity: chip, progress fill, answered dots, topic rows. Never on answer options. */
  subjectPhysics: Nord.nord10,
  subjectChemistry: '#C0704F',
  subjectBiology: '#6E8F57',
  subjectGeneral: '#9A7192',
  subjectChemistryText: '#9A4F35',
  subjectBiologyText: '#4F6B3A',

  /* Flashcard self-grade buttons: the same fills in both modes, dark labels on the pastels. */
  ratingAgain: '#9C3F48',
  onRatingAgain: '#FFFFFF',
  ratingHard: Nord.nord13,
  onRatingHard: Nord.nord0,
  ratingGood: Nord.nord14,
  onRatingGood: Nord.nord0,
  ratingEasy: Nord.nord8,
  onRatingEasy: Nord.nord0,
} as const;

const dark = {
  text: Nord.nord6,
  background: '#1E222A',
  backgroundElement: Nord.nord0,
  backgroundSelected: Nord.nord1,
  textSecondary: '#C2CAD8',
  /** Nord3 outlines: the strongest Polar Night step that still reads as a line. */
  border: Nord.nord3,
  hairline: Nord.nord2,
  track: Nord.nord2,

  /** Polarity flips: a light Frost fill with a dark label. */
  primary: Nord.nord8,
  onPrimary: '#1E222A',
  primarySoft: '#88C0D026',
  destructive: '#A33F4A',
  onDestructive: '#FFFFFF',
  reveal: Nord.nord13,
  onReveal: '#1E222A',
  progress: Nord.nord13,
  streak: Nord.nord12,
  streakText: '#E3A893',

  ok: Nord.nord14,
  onOk: '#1E222A',
  wrong: Nord.nord11,
  pending: Nord.nord13,
  missed: '#7B88A1',
  today: Nord.nord8,

  /* Accent-coloured text on dark surfaces (same Nord hue, lightness raised for >= 4.5:1). */
  primaryText: Nord.nord8,
  successText: '#B6CCA3',
  warnText: Nord.nord13,
  dangerText: '#E8A3AA',
  purpleText: '#C9AAC3',

  subjectPhysics: Nord.nord8,
  subjectChemistry: Nord.nord12,
  subjectBiology: Nord.nord14,
  subjectGeneral: Nord.nord15,
  subjectChemistryText: '#E0A08B',
  subjectBiologyText: '#B1C89D',

  ratingAgain: '#9C3F48',
  onRatingAgain: '#FFFFFF',
  ratingHard: Nord.nord13,
  onRatingHard: '#1E222A',
  ratingGood: Nord.nord14,
  onRatingGood: '#1E222A',
  ratingEasy: Nord.nord8,
  onRatingEasy: '#1E222A',
} as const satisfies Record<keyof typeof light, string>;

export const Colors = { light, dark } as const;

export type ColorKey = keyof typeof light;
export type ColorScheme = keyof typeof Colors;

/**
 * Subject colour keys (fill = chip, bar, dots; text = labels on card and tints). Physics text is
 * the primary text and General text is the purple text, so there are no near-duplicate tokens.
 */
export const Subjects = {
  physics: { fill: 'subjectPhysics', text: 'primaryText' },
  chemistry: { fill: 'subjectChemistry', text: 'subjectChemistryText' },
  biology: { fill: 'subjectBiology', text: 'subjectBiologyText' },
  general: { fill: 'subjectGeneral', text: 'purpleText' },
} as const satisfies Record<string, { fill: ColorKey; text: ColorKey }>;

/** Status colour keys: answer feedback and calendar day states only, never navigation. */
export const Status = {
  ok: { fill: 'ok', on: 'onOk', text: 'successText' },
  wrong: { fill: 'wrong', text: 'dangerText' },
  pending: { fill: 'pending', text: 'warnText' },
  missed: { fill: 'missed', text: 'textSecondary' },
  today: { fill: 'today', text: 'primaryText' },
} as const satisfies Record<string, Partial<Record<'fill' | 'on' | 'text', ColorKey>>>;

/**
 * Scrims behind sheets and overlays, the same in both modes: the dark page colour, so a scrim
 * always dims (nord0 over the darker dark-mode page would lighten it).
 */
export const Scrims = {
  soft: '#1E222A66',
  base: '#1E222A99',
  strong: '#1E222AB3',
} as const;

/** Teacher student-list avatar fills (fixed; the initial is labelled with onAccent()). */
export const StudentAvatarFills = [Nord.nord15, Nord.nord7, Nord.nord12, Nord.nord10, Nord.nord13, Nord.nord11] as const;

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
  '--muted': 'backgroundSelected',
  '--muted-foreground': 'textSecondary',
  '--border': 'border',
  '--input': 'border',
  '--hairline': 'hairline',
  '--track': 'track',
  '--primary': 'primary',
  '--primary-foreground': 'onPrimary',
  '--destructive': 'destructive',
  '--destructive-foreground': 'onDestructive',
  '--reveal': 'reveal',
  '--on-reveal': 'onReveal',
  '--progress': 'progress',
  '--streak': 'streak',
  '--streak-text': 'streakText',
  '--ok': 'ok',
  '--on-ok': 'onOk',
  '--wrong': 'wrong',
  '--pending': 'pending',
  '--missed': 'missed',
  '--today': 'today',
  '--primary-text': 'primaryText',
  '--success-text': 'successText',
  '--warn-text': 'warnText',
  '--danger-text': 'dangerText',
  '--purple-text': 'purpleText',
  '--subject-physics': 'subjectPhysics',
  '--subject-chemistry': 'subjectChemistry',
  '--subject-biology': 'subjectBiology',
  '--subject-general': 'subjectGeneral',
  '--subject-chemistry-text': 'subjectChemistryText',
  '--subject-biology-text': 'subjectBiologyText',
  '--rating-again': 'ratingAgain',
  '--on-rating-again': 'onRatingAgain',
  '--rating-hard': 'ratingHard',
  '--on-rating-hard': 'onRatingHard',
  '--rating-good': 'ratingGood',
  '--on-rating-good': 'onRatingGood',
  '--rating-easy': 'ratingEasy',
  '--on-rating-easy': 'onRatingEasy',
} as const satisfies Record<`--${string}`, ColorKey>;

/** CSS variables with no Colors mirror, and why. */
export const CSS_ONLY = {
  '--ring': 'web focus ring (focus-visible); native draws no focus ring',
} as const satisfies Record<`--${string}`, string>;

/** Colors keys with no CSS variable, and why. */
export const JS_ONLY = {
  primarySoft: 'translucent (primary at 15% alpha); classes use bg-primary/15, and @variant colours are opaque R G B',
} as const satisfies Partial<Record<ColorKey, string>>;
