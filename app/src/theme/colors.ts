/**
 * Liquid-glass Dark & Light palettes derived from the custom WhatSAI icon.
 */
export type ThemeMode = 'dark' | 'light';

export interface ThemeColors {
  bg: string;
  bgDeep: string;
  surface: string;
  surfaceElevated: string;
  surfaceInput: string;
  surfaceStrong: string;
  headerTint: string;
  tabBarTint: string;
  composerTint: string;
  border: string;
  borderStrong: string;
  glassHighlight: string;
  glowGreen: string;
  glowBlue: string;
  primary: string;
  primaryBright: string;
  primaryDark: string;
  primarySoft: string;
  primaryBorder: string;
  text: string;
  textMuted: string;
  textDim: string;
  danger: string;
  dangerSoft: string;
  warning: string;
  warningSoft: string;
  info: string;
  userBubble: string;
  userBubbleText: string;
  assistantBubble: string;
  white: string;
  shadowColor: string;
}

export const darkColors: ThemeColors = {
  bg: '#0A141E',
  bgDeep: '#070F17',
  surface: 'rgba(18, 32, 46, 0.72)',
  surfaceElevated: 'rgba(24, 41, 56, 0.66)',
  surfaceInput: 'rgba(34, 54, 72, 0.64)',
  surfaceStrong: 'rgba(16, 29, 42, 0.88)',
  headerTint: 'rgba(12, 24, 36, 0.68)',
  tabBarTint: 'rgba(14, 26, 38, 0.78)',
  composerTint: 'rgba(18, 33, 48, 0.78)',
  border: 'rgba(255, 255, 255, 0.11)',
  borderStrong: 'rgba(255, 255, 255, 0.20)',
  glassHighlight: 'rgba(255, 255, 255, 0.06)',
  glowGreen: 'rgba(79, 215, 107, 0.06)',
  glowBlue: 'rgba(70, 145, 215, 0.055)',
  primary: '#36B75A',
  primaryBright: '#4FD76B',
  primaryDark: '#22A150',
  primarySoft: 'rgba(79, 215, 107, 0.16)',
  primaryBorder: 'rgba(79, 215, 107, 0.34)',
  text: '#F2F6F9',
  textMuted: '#99ADBE',
  textDim: '#6B8194',
  danger: '#FF6B7D',
  dangerSoft: 'rgba(255, 107, 125, 0.16)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251, 191, 36, 0.16)',
  info: '#6BD2FF',
  userBubble: 'rgba(30, 122, 62, 0.80)',
  userBubbleText: '#FFFFFF',
  assistantBubble: 'rgba(26, 44, 60, 0.72)',
  white: '#FFFFFF',
  shadowColor: '#000000',
};

export const lightColors: ThemeColors = {
  bg: '#ECF3F7',
  bgDeep: '#DFEAF1',
  surface: 'rgba(255, 255, 255, 0.78)',
  surfaceElevated: 'rgba(255, 255, 255, 0.74)',
  surfaceInput: 'rgba(255, 255, 255, 0.84)',
  surfaceStrong: 'rgba(255, 255, 255, 0.92)',
  headerTint: 'rgba(244, 249, 252, 0.78)',
  tabBarTint: 'rgba(255, 255, 255, 0.86)',
  composerTint: 'rgba(255, 255, 255, 0.86)',
  border: 'rgba(17, 33, 49, 0.10)',
  borderStrong: 'rgba(17, 33, 49, 0.16)',
  glassHighlight: 'rgba(17, 33, 49, 0.04)',
  glowGreen: 'rgba(54, 183, 90, 0.09)',
  glowBlue: 'rgba(70, 145, 215, 0.08)',
  primary: '#269E4B',
  primaryBright: '#1E8A40',
  primaryDark: '#1A7837',
  primarySoft: 'rgba(38, 158, 75, 0.12)',
  primaryBorder: 'rgba(38, 158, 75, 0.30)',
  text: '#102130',
  textMuted: '#4C6275',
  textDim: '#758A9C',
  danger: '#D9384D',
  dangerSoft: 'rgba(217, 56, 77, 0.12)',
  warning: '#C67B05',
  warningSoft: 'rgba(245, 158, 11, 0.14)',
  info: '#0B7AB8',
  userBubble: 'rgba(34, 161, 80, 0.92)',
  userBubbleText: '#FFFFFF',
  assistantBubble: 'rgba(255, 255, 255, 0.86)',
  white: '#FFFFFF',
  shadowColor: '#0E2438',
};

export const colors = darkColors;
