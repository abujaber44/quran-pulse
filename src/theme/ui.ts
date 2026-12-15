import { Platform } from 'react-native';

export const UI_COLORS = {
  background: '#17384d',
  surface: 'rgba(255,255,255,0.08)',
  darkBackground: '#0f1923',
  darkSurface: 'rgba(255,255,255,0.06)',
  primary: '#1f9d55',
  primarySoft: '#d7efe1',
  primaryDeep: '#123b36',
  text: '#FFFFFF',
  textMuted: 'rgba(255,255,255,0.6)',
  textLight: 'rgba(255,255,255,0.35)',
  border: 'rgba(255,255,255,0.15)',
  borderLight: 'rgba(255,255,255,0.08)',
  danger: '#e74c3c',
  warning: '#e0b900',
  friday: 'rgba(31,157,85,0.15)',
  white: '#ffffff',
  // Navigation and rows: the header matches the top of the screen gradient
  header: '#123b36',
  tabBar: '#0f2f33',
  tabActive: '#6fd3a0',
  tabInactive: 'rgba(255,255,255,0.55)',
  card: 'rgba(255,255,255,0.07)',
  cardBorder: 'rgba(255,255,255,0.09)',
  mint: '#5ddb92',
  mintSoft: 'rgba(93,219,146,0.14)',
  mintBorder: 'rgba(93,219,146,0.28)',
  gold: '#f5c778',
  goldSoft: 'rgba(245,199,120,0.13)',
  goldBorder: 'rgba(245,199,120,0.30)',
  textSoft: 'rgba(226,240,236,0.78)',
  divider: 'rgba(255,255,255,0.10)',
} as const;

export const UI_RADII = {
  sm: 14,
  md: 18,
  lg: 22,
  xl: 26,
} as const;

const iosShadow = (color: string, offsetY: number, opacity: number, radius: number) =>
  Platform.OS === 'ios'
    ? { shadowColor: color, shadowOffset: { width: 0, height: offsetY }, shadowOpacity: opacity, shadowRadius: radius }
    : {};

export const UI_SHADOWS = {
  card: {
    ...iosShadow('#000', 4, 0.15, 12),
  },
  input: {
    ...iosShadow('#000', 2, 0.1, 8),
  },
  floating: {
    ...iosShadow('#000', -4, 0.2, 16),
  },
} as const;

export const UI_GLASS = {
  light: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderColor: 'rgba(255,255,255,0.15)',
    borderWidth: 1,
  },
  dark: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
  },
  frosted: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderColor: 'rgba(255,255,255,0.15)',
    borderWidth: 1,
  },
  frostedDark: {
    backgroundColor: 'rgba(255,255,255,0.06)',
    borderColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
  },
  blurIntensity: 40,
} as const;

export const UI_GRADIENTS = {
  screenLight: ['#123b36', '#17384d', '#1a4a60'] as const,
  screenDark: ['#0a1520', '#0f1923', '#152030'] as const,
  heroLight: ['#123b36', '#17384d', '#1a4a60'] as const,
  heroDark: ['#080e14', '#0f1923', '#0a1520'] as const,
  primaryGlow: ['rgba(31,157,85,0.15)', 'rgba(31,157,85,0)'] as const,
} as const;
