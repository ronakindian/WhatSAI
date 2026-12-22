/**
 * Liquid-glass dark slate-navy palette sampled from the custom WhatSAI icon.
 */
export const colors = {
  // Deep atmospheric canvas
  bg: '#0A141E',
  bgDeep: '#070F17',

  // Translucent glass surfaces
  surface: 'rgba(18, 32, 46, 0.72)',
  surfaceElevated: 'rgba(26, 44, 60, 0.62)',
  surfaceInput: 'rgba(34, 54, 72, 0.62)',
  surfaceStrong: 'rgba(16, 29, 42, 0.88)',

  // Specular glass borders & highlights
  border: 'rgba(255, 255, 255, 0.11)',
  borderStrong: 'rgba(255, 255, 255, 0.20)',
  glassHighlight: 'rgba(255, 255, 255, 0.06)',
  glowGreen: 'rgba(79, 215, 107, 0.14)',
  glowBlue: 'rgba(70, 145, 215, 0.11)',

  // Brand green accents (from the icon bevel ring)
  primary: '#36B75A',
  primaryBright: '#4FD76B',
  primaryDark: '#22A150',
  primarySoft: 'rgba(79, 215, 107, 0.16)',
  primaryBorder: 'rgba(79, 215, 107, 0.34)',

  // Typography
  text: '#F2F6F9',
  textMuted: '#99ADBE',
  textDim: '#6B8194',

  // Semantic colors
  danger: '#FF6B7D',
  dangerSoft: 'rgba(255, 107, 125, 0.16)',
  warning: '#FBBF24',
  warningSoft: 'rgba(251, 191, 36, 0.16)',
  info: '#6BD2FF',

  // Chat bubbles
  userBubble: 'rgba(30, 122, 62, 0.78)',
  assistantBubble: 'rgba(27, 45, 62, 0.68)',

  white: '#FFFFFF',
} as const;
