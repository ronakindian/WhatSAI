import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

/**
 * Soft atmospheric backdrop with gently breathing light orbs behind frosted glass surfaces.
 */
export function GlassBackdrop({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const drift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(drift, {
          toValue: 1,
          duration: 6000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(drift, {
          toValue: 0,
          duration: 6000,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [drift]);

  const orb1Y = drift.interpolate({ inputRange: [0, 1], outputRange: [0, 26] });
  const orb2Y = drift.interpolate({ inputRange: [0, 1], outputRange: [0, -24] });

  return (
    <View style={[styles.root, { backgroundColor: colors.bg }]}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.orbTopRight,
          { backgroundColor: colors.glowGreen, transform: [{ translateY: orb1Y }] },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.orbMiddleLeft,
          { backgroundColor: colors.glowBlue, transform: [{ translateY: orb2Y }] },
        ]}
      />
      <Animated.View
        pointerEvents="none"
        style={[
          styles.orbBottomRight,
          { backgroundColor: colors.glowGreen, transform: [{ translateY: orb2Y }] },
        ]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  orbTopRight: {
    position: 'absolute',
    top: -180,
    right: -160,
    width: 440,
    height: 440,
    borderRadius: 220,
  },
  orbMiddleLeft: {
    position: 'absolute',
    top: '28%',
    left: -210,
    width: 420,
    height: 420,
    borderRadius: 210,
  },
  orbBottomRight: {
    position: 'absolute',
    bottom: -180,
    right: -160,
    width: 400,
    height: 400,
    borderRadius: 200,
  },
});
