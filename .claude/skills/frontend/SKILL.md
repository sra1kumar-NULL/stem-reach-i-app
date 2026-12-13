---
name: frontend
description: Use when working on the mobile/ Expo + React Native app or any UI — React components, screens, the student feed pager, TypeScript in the client, Nord/Fredoka/Nunito styling, and accessibility (labels, roles, touch targets, text scaling, contrast).
---

# Frontend

Applies to `mobile/` — an Expo + React Native + TypeScript app with role-gated student and
teacher experiences.

## React and React Native

- One app, two experiences. Route by role, but keep the role check coming from the verified
  session — never let a client-side flag decide what a user may see as the only protection.
- The student feed is a vertical, snap-scrolling, reels-style pager over MCQs and flip cards. Use
  the existing pager rather than a new list implementation; swipe feel is a feature.
- Derive state, don't mirror it. If a value can be computed from props or a store selector, do not
  hold it in `useState`.
- Every async call needs all four: loading, empty, error, and success. "No revision today yet" is a
  real state, not an error.
- Effects that fetch must handle unmount and out-of-order responses.
- Motion: React Native `Animated` with `useNativeDriver: true` (transform and opacity only), always
  through `useReducedMotion()` (`hooks/use-reduced-motion.ts`). With reduced motion every change is
  instant and there is no confetti. No flashing, no autoplaying sound.
- The audience is students aged 15–16. The UI is bright and rounded, not childish — Nord palette,
  Fredoka headings, Nunito body, Ionicons. No mascots, and no emoji in UI chrome (labels, buttons,
  badges, empty states); question content may contain emoji. A new screen that looks like a
  different product is a defect.
- Keep client-side logic to presentation. Scoring, streak rules, and feed composition are the API's
  job; duplicating them in the app guarantees the two drift apart.

## Design tokens (ADR-0005)

`docs/ADR/0005-mobile-design-tokens.md` is the rule; tests enforce it.

- **No colour literals** in `src/app` or `src/components`: no hex, `rgb()`/`rgba()`, `white`/`black`,
  `text-white`/`bg-white`/`text-black`, and no raw `Nord.*`. Every colour is a token in
  `constants/palette.ts` (`Colors.light/dark`) mirrored per `@variant` in `global.css` (parity is
  tested both ways); read it with `useTheme()` or a uniwind class. A new colour is added to both.
- **`onPrimary`**: `primary` flips polarity per mode (light fill with a dark label in dark mode). Every
  label, icon and spinner on a primary fill uses `theme.onPrimary` / `text-primary-foreground`, never
  a fixed light colour. Same for `reveal`/`onReveal` and `ok`/`onOk`. `onAccent()` is only for fills
  that do not follow the theme.
- **`hairline` vs `border`**: `border`/`input` mark controls (inputs, outline buttons, unchecked
  boxes) and keep >= 3:1 against adjacent surfaces. `hairline` is the decorative edge of
  non-interactive containers and is never the only boundary of a control.
- **Surfaces**: page (`background`) -> card (`backgroundElement`) -> raised (`backgroundSelected`).
  Something inside a card uses raised, not card.
- **Weight only via `Type.*`** (`constants/typography.ts`): native names one file per weight (Nunito
  400/600/700, Fredoka 500/600/700) with a matching `fontWeight`. No bare `fontFamily`, no
  `fontWeight` literal, no `font-extrabold`/800. A new weight is registered in `use-app-fonts.ts`
  and `public/fonts/fonts.css` together.
- Colour is never the only signal; subject colour never on answer options; correct/wrong colour never
  on navigation; missed is neutral, never red.
- Guard allowlists (`lib/__tests__/*`) name file and reason and fail when stale: they only shrink.

## TypeScript

- `strict` is on. No `any`, no `@ts-ignore` without a comment explaining why, no widening a
  contract type to make a call site compile.
- Model API responses with the types from `core/`. Do not redeclare them in `mobile/`.
- Discriminated unions beat optional booleans: `{ kind: 'loading' } | { kind: 'error'; ... }`
  makes illegal states unrepresentable.
- Keep prop types and component contracts explicit. Prefer composition over a growing config prop.

## Accessibility

This app is used by students aged 15–16 in real classrooms, including students with disabilities
and users on older or cheaper devices. Treat accessibility as a requirement, not a polish pass.

- **Labels** — every interactive element has an `accessibilityLabel` that a teacher would read
  aloud, not a raw id or an emoji alone. Decorative images get `accessibilityElementsHidden` or
  `importantForAccessibility="no"`.
- **Roles and traits** — set `accessibilityRole` correctly: `button` for presses, `header` for
  headings, `progressbar` for the progress bar, `adjustable` for swipers.
- **State** — expose selected/disabled/checked through `accessibilityState`, so TalkBack and
  VoiceOver announce "selected, 3 of 5" rather than just the label.
- **Announcements** — live regions for async results: answer feedback, submission success, and
  error toasts must be announced, not only animated.
- **Touch targets** — at least 44×44pt. Check the small chips, the close buttons, and the pager dots.
- **Text scaling** — respect OS font scaling; no fixed heights that clip at larger sizes. Verify the
  layout does not break at the largest accessibility sizes.
- **Contrast** — WCAG AA in both modes: 4.5:1 for text, 3:1 for icons, rings, state fills and control
  borders. New token pairs go into `lib/__tests__/theme-contrast.test.ts`.
- **Focus order** — logical left-to-right, top-to-bottom, and never trapped. Back must go back.
- **Motion and sound** — no flashing, no autoplaying sound, nothing startling; honour the OS
  "remove animations" setting through `useReducedMotion()`.
- **Not colour-only** — correct/incorrect feedback must carry an icon or text, since colour-blind
  students must also see the result.

## Checks before calling it done

- `npm run typecheck` clean.
- Every new state has a testable render path: loading, empty, error, success.
- Reviewed once with the screen reader on, or with the accessibility inspector.
