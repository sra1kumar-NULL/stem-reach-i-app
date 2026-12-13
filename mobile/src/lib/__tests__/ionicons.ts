/// <reference types="node" />
import { readFileSync } from 'node:fs';

/** Ionicons glyph names shipped with @expo/vector-icons (for tests that name icons in pure helpers). Not a test file. */
const glyphs = JSON.parse(
  readFileSync(new URL('../../../node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json', import.meta.url), 'utf8'),
) as Record<string, number>;

export const isIonicon = (name: string): boolean => Object.hasOwn(glyphs, name);
