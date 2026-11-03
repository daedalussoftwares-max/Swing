/**
 * Swing design tokens.
 *
 * Brand: warm & inviting. Peach / coral (matches the cursive wordmark)
 * paired with paper-white surfaces. One semantic accent for "send /
 * accept" actions, one for "reject / block".
 *
 * Use `Colors.light.foo` / `Colors.dark.foo` in components via the
 * `useThemeColor` hook so dark mode works automatically.
 */

import { Platform } from 'react-native';

const brand = {
  // Sampled directly from the cursive wordmark PNG — average of every
  // opaque coloured pixel in the letter strokes. The exact same hue
  // shows up in the logo so the brand reads identically wherever it
  // appears in the app (tabs, buttons, status rings, badges, etc).
  coral: '#FD425E',
  coralPressed: '#E0304C',
  coralTint: '#FFE0E5',
};

// Neutrals, separators and semantic colors follow Apple's system palette
// (label / secondaryLabel / systemGroupedBackground / systemRed …) so the
// app reads like a native iOS app on both platforms. Muted text is a touch
// darker than iOS secondaryLabel to keep body copy above 4.5:1 contrast.
export const Colors = {
  light: {
    text: '#1D1D1F',
    textMuted: '#6E6E73',
    textSubtle: '#AEAEB2',

    background: '#FFFFFF',
    surface: '#FFFFFF',
    surfaceAlt: '#F2F2F7', // systemGroupedBackground / fills

    border: '#E5E5EA', // separator (opaque)
    borderStrong: '#D1D1D6',

    tint: brand.coral,
    tintPressed: brand.coralPressed,
    tintMuted: brand.coralTint,

    success: '#34C759',
    danger: '#FF3B30',
    warning: '#FF9500',

    icon: '#8E8E93',
    tabIconDefault: '#8E8E93',
    tabIconSelected: brand.coral,
  },
  dark: {
    text: '#F5F5F7',
    textMuted: '#A1A1A6',
    textSubtle: '#636366',

    background: '#000000',
    surface: '#1C1C1E', // secondarySystemBackground
    surfaceAlt: '#2C2C2E', // tertiarySystemBackground

    border: '#38383A',
    borderStrong: '#48484A',

    // Same exact logo coral on dark too — keeps brand consistent
    // across light + dark. Pure black bg (#000) gives plenty of
    // contrast so we don't need a lighter variant.
    tint: brand.coral,
    tintPressed: brand.coralPressed,
    tintMuted: '#3A0F18',

    success: '#30D158',
    danger: '#FF453A',
    warning: '#FF9F0A',

    icon: '#8E8E93',
    tabIconDefault: '#8E8E93',
    tabIconSelected: brand.coral,
  },
};

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  '2xl': 32,
  '3xl': 48,
  '4xl': 64,
};

export const Radii = {
  sm: 6,
  md: 10,
  /** Buttons, text fields, list groups (iOS uses 10–14). */
  button: 14,
  lg: 16,
  xl: 24,
  pill: 999,
};

/**
 * iOS text styles (Dynamic Type "Large" sizes). Use these instead of ad-hoc
 * font sizes so hierarchy stays consistent:
 *   largeTitle — tab screen titles     headline   — row titles, buttons
 *   title1/2/3 — section + sheet titles body       — reading text
 *   subheadline — row previews          footnote   — meta, timestamps
 *   caption1/2 — badges, tab labels
 * Bold display sizes get slightly tighter tracking, as SF Pro does.
 */
export const Type = {
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700', letterSpacing: 0.37 },
  title1: { fontSize: 28, lineHeight: 34, fontWeight: '700', letterSpacing: 0.36 },
  title2: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: 0.35 },
  title3: { fontSize: 20, lineHeight: 25, fontWeight: '600', letterSpacing: 0.38 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600', letterSpacing: -0.41 },
  body: { fontSize: 17, lineHeight: 22, fontWeight: '400', letterSpacing: -0.41 },
  callout: { fontSize: 16, lineHeight: 21, fontWeight: '400', letterSpacing: -0.32 },
  subheadline: { fontSize: 15, lineHeight: 20, fontWeight: '400', letterSpacing: -0.24 },
  footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400', letterSpacing: -0.08 },
  caption1: { fontSize: 12, lineHeight: 16, fontWeight: '400', letterSpacing: 0 },
  caption2: { fontSize: 11, lineHeight: 13, fontWeight: '400', letterSpacing: 0.07 },
} as const;

/** Pressed-state opacity for text/icon buttons (iOS highlight). */
export const PRESSED_OPACITY = 0.55;

/** Spring presets — quick, slightly damped, no visible wobble (UIKit-like). */
export const Springs = {
  snappy: { damping: 20, stiffness: 260, mass: 1 },
  gentle: { damping: 22, stiffness: 180, mass: 1 },
} as const;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});
