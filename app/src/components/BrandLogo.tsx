import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Image, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';

const logoMark = require('../../assets/splash-icon.png');

interface Props {
  size?: number;
  withTile?: boolean;
  float?: boolean;
}

export function BrandLogo({ size = 28, withTile = false, float = false }: Props) {
  const { colors } = useTheme();
  const y = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!float) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(y, {
          toValue: -6,
          duration: 2100,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(y, {
          toValue: 0,
          duration: 2100,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [float, y]);

  if (!withTile) {
    return (
      <Image
        source={logoMark}
        style={{ width: size, height: size }}
        resizeMode="contain"
      />
    );
  }

  return (
    <Animated.View
      style={[
        styles.tile,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.26),
          backgroundColor: colors.surfaceElevated,
          borderColor: colors.borderStrong,
          shadowColor: colors.primaryBright,
          transform: float ? [{ translateY: y }] : undefined,
        },
      ]}
    >
      <Image
        source={logoMark}
        style={{ width: size * 0.84, height: size * 0.84 }}
        resizeMode="contain"
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.24,
    shadowRadius: 16,
    elevation: 6,
  },
});
