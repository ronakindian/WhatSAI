import React from 'react';
import { StyleSheet, View } from 'react-native';
import { colors } from '../theme/colors';

/**
 * Atmospheric dark slate backdrop with subtle ambient green & steel-blue light orbs
 * so frosted glass cards and the floating tab bar have real depth behind them.
 */
export function GlassBackdrop({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={styles.orbTopRight} />
      <View pointerEvents="none" style={styles.orbMiddleLeft} />
      <View pointerEvents="none" style={styles.orbBottomRight} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  orbTopRight: {
    position: 'absolute',
    top: -110,
    right: -90,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: colors.glowGreen,
  },
  orbMiddleLeft: {
    position: 'absolute',
    top: '34%',
    left: -130,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: colors.glowBlue,
  },
  orbBottomRight: {
    position: 'absolute',
    bottom: -90,
    right: -100,
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(54, 183, 90, 0.10)',
  },
});
