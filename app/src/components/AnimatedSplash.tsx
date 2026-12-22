import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { BrandLogo } from './BrandLogo';

interface Props {
  onFinish: () => void;
}

/**
 * Mandatory 3-second launch animation (no skip button).
 * Displays the custom WhatSAI icon with "WhatSAI by Pratham".
 */
export function AnimatedSplash({ onFinish }: Props) {
  const { colors } = useTheme();

  const iconScale = useRef(new Animated.Value(0.45)).current;
  const iconOpacity = useRef(new Animated.Value(0)).current;
  const ringScale = useRef(new Animated.Value(0.7)).current;
  const ringOpacity = useRef(new Animated.Value(0.55)).current;
  const textOpacity = useRef(new Animated.Value(0)).current;
  const textTranslate = useRef(new Animated.Value(18)).current;
  const progress = useRef(new Animated.Value(0)).current;
  const containerOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    // 1. Entrance spring + glowing pulse ring + title slide-up
    Animated.parallel([
      Animated.spring(iconScale, {
        toValue: 1,
        friction: 5,
        tension: 65,
        useNativeDriver: true,
      }),
      Animated.timing(iconOpacity, {
        toValue: 1,
        duration: 450,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.loop(
        Animated.sequence([
          Animated.parallel([
            Animated.timing(ringScale, {
              toValue: 1.55,
              duration: 1450,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            }),
            Animated.timing(ringOpacity, {
              toValue: 0,
              duration: 1450,
              easing: Easing.out(Easing.quad),
              useNativeDriver: true,
            }),
          ]),
          Animated.parallel([
            Animated.timing(ringScale, { toValue: 0.72, duration: 0, useNativeDriver: true }),
            Animated.timing(ringOpacity, { toValue: 0.55, duration: 0, useNativeDriver: true }),
          ]),
        ]),
      ),
      Animated.sequence([
        Animated.delay(380),
        Animated.parallel([
          Animated.timing(textOpacity, {
            toValue: 1,
            duration: 550,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(textTranslate, {
            toValue: 0,
            duration: 550,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      ]),
      Animated.timing(progress, {
        toValue: 1,
        duration: 3000,
        easing: Easing.inOut(Easing.ease),
        useNativeDriver: false,
      }),
    ]).start();

    // 2. Enforce full 3.0s display before fading out
    const timer = setTimeout(() => {
      Animated.timing(containerOpacity, {
        toValue: 0,
        duration: 360,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start(() => onFinish());
    }, 3000);

    return () => clearTimeout(timer);
  }, [
    containerOpacity,
    iconOpacity,
    iconScale,
    onFinish,
    progress,
    ringOpacity,
    ringScale,
    textOpacity,
    textTranslate,
  ]);

  const progressWidth = progress.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <Animated.View
      style={[
        styles.overlay,
        { backgroundColor: colors.bg, opacity: containerOpacity },
      ]}
    >
      <View
        pointerEvents="none"
        style={[styles.ambientGlow, { backgroundColor: colors.primarySoft }]}
      />

      <View style={styles.center}>
        <View style={styles.logoArea}>
          <Animated.View
            style={[
              styles.pulseRing,
              {
                borderColor: colors.primaryBright,
                opacity: ringOpacity,
                transform: [{ scale: ringScale }],
              },
            ]}
          />
          <Animated.View
            style={{
              opacity: iconOpacity,
              transform: [{ scale: iconScale }],
            }}
          >
            <BrandLogo size={118} withTile />
          </Animated.View>
        </View>

        <Animated.View
          style={[
            styles.titleBlock,
            {
              opacity: textOpacity,
              transform: [{ translateY: textTranslate }],
            },
          ]}
        >
          <Text style={[styles.appName, { color: colors.text }]}>WhatSAI</Text>
          <Text style={[styles.subtitle, { color: colors.primaryBright }]}>
            by Pratham
          </Text>
        </Animated.View>

        <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
          <Animated.View
            style={[
              styles.progressFill,
              { backgroundColor: colors.primaryBright, width: progressWidth },
            ]}
          />
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ambientGlow: {
    position: 'absolute',
    width: 340,
    height: 340,
    borderRadius: 170,
    opacity: 0.45,
  },
  center: {
    alignItems: 'center',
    gap: 24,
  },
  logoArea: {
    width: 160,
    height: 160,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: 118,
    height: 118,
    borderRadius: 34,
    borderWidth: 2,
  },
  titleBlock: {
    alignItems: 'center',
    gap: 4,
  },
  appName: {
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  subtitle: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  progressTrack: {
    width: 168,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    marginTop: 8,
  },
  progressFill: {
    height: 4,
    borderRadius: 2,
  },
});
