/**
 * Type tokens (ADR-0005). Pure and import-free so tests can read them.
 *
 * Native: one font file per weight, with a matching `fontWeight`. Android ignores or faux-bolds
 * `fontWeight` on a custom family, so a weight only renders truly when its own file is named.
 * Web: the self-hosted `Nunito` / `Fredoka` stacks (`public/fonts/fonts.css`) plus the weight.
 * Weight is set only through `Type.*` (see theme.ts); a new weight is registered in
 * `hooks/use-app-fonts.ts` and `public/fonts/fonts.css` together.
 */

type Weight = '400' | '500' | '600' | '700';

export const NATIVE_TYPE = {
  body: { family: 'Nunito_400Regular', weight: '400' },
  bodySemi: { family: 'Nunito_600SemiBold', weight: '600' },
  bodyBold: { family: 'Nunito_700Bold', weight: '700' },
  headingMedium: { family: 'Fredoka_500Medium', weight: '500' },
  heading: { family: 'Fredoka_600SemiBold', weight: '600' },
  headingBold: { family: 'Fredoka_700Bold', weight: '700' },
} as const satisfies Record<string, { family: string; weight: Weight }>;

export type TypeKey = keyof typeof NATIVE_TYPE;
/** Every font family the native build must register (`useFonts` is checked against this). */
export type NativeFamily = (typeof NATIVE_TYPE)[TypeKey]['family'];

const SANS = 'var(--font-sans)';
const ROUNDED = 'var(--font-rounded)';

export const WEB_TYPE = {
  body: { family: SANS, weight: '400' },
  bodySemi: { family: SANS, weight: '600' },
  bodyBold: { family: SANS, weight: '700' },
  headingMedium: { family: ROUNDED, weight: '500' },
  heading: { family: ROUNDED, weight: '600' },
  headingBold: { family: ROUNDED, weight: '700' },
} as const satisfies Record<TypeKey, { family: string; weight: Weight }>;
