# 0005 — Mobile design tokens, typography and motion

Status: **Proposed** · Date: 2026-12-06 · Supersedes: nothing · Superseded by: nothing

## Context

Pilot feedback: "the app looks very monotonous." One dusty blue did every job, cards did not separate
from the page (light mode 1.06:1), status icons failed 3:1, and emoji stood in for icons. AGENTS.md
records Nord, Fredoka and Nunito as stack choices. The app styles through two channels: uniwind classes
over CSS variables in `mobile/src/global.css`, and `useTheme()` colours from `constants/theme.ts`.
On Android, a custom font with only `fontWeight` set is faux-bolded or ignored. Installed APKs cannot be
updated over the air, so a visual defect stays on a phone until the student reinstalls.

## Decision

1. **Nord-derived palette.** Every hue is a Nord hue. Lightness may be adjusted per mode to meet WCAG
   (as the existing `--*-text` tokens are). Neutrals outside Nord are allowed only for page and card
   (`#1E222A` dark page, `#FFFFFF` light card). Replacing the hue family (e.g. Directions B/C) needs
   a new ADR and an AGENTS.md change.
2. **One source.** `mobile/src/constants/palette.ts` (pure, import-free) owns every hex.
   `global.css` mirrors it per `@variant` through one mapping table, and a parity test checks both
   directions. Components never contain colour literals or raw `Nord.*`. `onAccent()` is only for fills
   that do not follow the theme.
3. **Semantic, per-mode tokens.** `primary` is per mode and flips polarity (light fill on dark).
   Every label, icon and spinner on it uses `onPrimary` / `--primary-foreground`. The same rule
   applies to `reveal`/`onReveal` and `ok`/`onOk`.
4. **Boundaries.** `border`/`input` mark controls and keep at least 3:1 against adjacent surfaces
   (WCAG 1.4.11). `hairline` is the decorative edge of non-interactive containers, has no contrast
   requirement, and is never the only boundary of a control.
5. **Colour jobs.** Subject colour marks what is being studied (chip, progress fill, answered dots,
   summary topic rows, chapter icon) and never appears on answer options. Correct/wrong colours
   appear only on answer feedback and calendar day states, never on navigation. Primary is the next
   action. Missed is neutral, never red. Colour is never the only signal: every state also has an icon
   or shape and a text label.
6. **Subject comes from the API.** `SectionDto.subject?` carries the chapter's subject (optional,
   additive). Mobile maps it through a whitelist (`subjectKey`): unknown or missing → primary. Mobile
   never infers a subject from names. Adding a subject means a whitelist entry and palette tokens;
   older builds show primary.
7. **Typography.** Weight is set only through `Type.*` (`constants/typography.ts`). Native: one family
   per weight (Nunito 400/600/700, Fredoka 500/600/700) with a matching `fontWeight`. Web: the
   `Nunito`/`Fredoka` stack plus weight. Only registered weights; no 800. A new weight is registered in
   `use-app-fonts.ts` and `public/fonts/fonts.css` together.
8. **Motion.** `Animated` with `useNativeDriver: true`, transform and opacity only, always through
   `useReducedMotion()`. With reduced motion every change is instant and there is no confetti.
9. **Enforcement.** Tests over pure data: contrast per mode, CSS↔TS parity, font family↔weight.
   Source-scan guards: colour literals, emoji in UI chrome, native driver, font usage. Allowlists are
   per file with a reason, and a stale entry fails, so allowlists only shrink. Where `tsc` can enforce
   a rule, it does instead of a regex.

## Consequences

- Easier: a palette change is an edit to `palette.ts` and the CSS mirror, checked by CI. Light and
  dark mode are held to the same contrast bar. New screens inherit the rules through the guards.
- Harder: two styling channels remain, so every token is declared twice (the parity test keeps them
  equal). Any new primary-filled component must use `onPrimary`. Guards need allowlist upkeep.
- Cost to reverse: tokens are compiled in, so any visual change, including a revert, reaches phones
  only through a new APK (no OTA; Android refuses an older version without an uninstall). `subject?`
  stays in the contract permanently but is optional.
- Rejected: Direction B (Tailwind Slate) and C (Chalk & Marigold), because they replace Nord.
  Generating CSS from TS, because it adds a codegen step for a two-file mirror. Runtime or remote
  theming, because it adds infrastructure for no measured need.
