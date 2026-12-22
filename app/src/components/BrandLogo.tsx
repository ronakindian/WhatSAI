import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { colors } from '../theme/colors';

const logoMark = require('../../assets/splash-icon.png');

interface Props {
  size?: number;
  withTile?: boolean;
}

export function BrandLogo({ size = 28, withTile = false }: Props) {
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
    <View
      style={[
        styles.tile,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.26),
        },
      ]}
    >
      <Image
        source={logoMark}
        style={{ width: size * 0.84, height: size * 0.84 }}
        resizeMode="contain"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primaryBright,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 6,
  },
});
