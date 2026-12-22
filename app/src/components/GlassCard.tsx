import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { colors } from '../theme/colors';

interface Props {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  intensity?: number;
  highlight?: boolean;
}

export function GlassCard({
  children,
  style,
  contentStyle,
  intensity = 34,
  highlight = false,
}: Props) {
  return (
    <View style={[styles.shell, highlight && styles.highlightShell, style]}>
      <BlurView intensity={intensity} tint="dark" style={StyleSheet.absoluteFill} />
      <View pointerEvents="none" style={styles.tint} />
      <View pointerEvents="none" style={styles.topSheen} />
      <View style={[styles.content, contentStyle]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: {
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  highlightShell: {
    borderColor: colors.primaryBorder,
  },
  tint: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.surfaceElevated,
  },
  topSheen: {
    position: 'absolute',
    top: 0,
    left: 14,
    right: 14,
    height: 1,
    backgroundColor: colors.borderStrong,
    opacity: 0.45,
  },
  content: {
    padding: 16,
    gap: 12,
  },
});
