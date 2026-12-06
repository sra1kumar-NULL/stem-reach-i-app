// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ["dist/*", "src/components/ui/*", "src/components/ui/**/*"],
  },
  {
    rules: {
      // react-native Animated is built on reading Animated.Value refs during render
      // (interpolate() in style objects) — the React Compiler ref rule is incompatible
      // with this canonical RN API.
      "react-hooks/refs": "off",
      // Animated.timing() calls inside effects are not setState; the rule also flags
      // functional setState updaters in event handlers. False positives for this app.
      "react-hooks/set-state-in-effect": "off",
    },
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    rules: {
      // Metro cannot resolve the core barrel's `./contracts.js`-style re-exports, so a
      // runtime import from it passes typecheck and tests but breaks the app bundle.
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@stemreach/core",
              allowTypeImports: true,
              message: "Runtime imports must use a dependency-free subpath (@stemreach/core/srs, @stemreach/core/dates). Type-only imports are fine.",
            },
          ],
        },
      ],
    },
  },
]);
