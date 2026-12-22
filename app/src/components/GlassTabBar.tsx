import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';

const ICON_MAP: Record<
  string,
  {
    active: keyof typeof Ionicons.glyphMap;
    inactive: keyof typeof Ionicons.glyphMap;
    label: string;
  }
> = {
  Assistant: { active: 'sparkles', inactive: 'sparkles-outline', label: 'AI' },
  Chats: { active: 'chatbubbles', inactive: 'chatbubbles-outline', label: 'Chats' },
  Scheduled: { active: 'time', inactive: 'time-outline', label: 'Queue' },
  Safety: { active: 'shield-checkmark', inactive: 'shield-checkmark-outline', label: 'Safety' },
  Link: { active: 'qr-code', inactive: 'qr-code-outline', label: 'Link' },
};

function TabButton({
  label,
  iconName,
  focused,
  badge,
  onPress,
}: {
  label: string;
  iconName: keyof typeof Ionicons.glyphMap;
  focused: boolean;
  badge?: string | number;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const scale = useRef(new Animated.Value(focused ? 1 : 0.96)).current;

  useEffect(() => {
    Animated.spring(scale, {
      toValue: focused ? 1.03 : 0.96,
      friction: 6,
      tension: 120,
      useNativeDriver: true,
    }).start();
  }, [focused, scale]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={focused ? { selected: true } : {}}
      onPress={onPress}
      style={styles.tabPress}
    >
      <Animated.View
        style={[
          styles.tabItem,
          focused && {
            backgroundColor: colors.primarySoft,
            borderWidth: 1,
            borderColor: colors.primaryBorder,
          },
          { transform: [{ scale }] },
        ]}
      >
        <View style={styles.iconWrap}>
          <Ionicons
            name={iconName}
            size={20}
            color={focused ? colors.primaryBright : colors.textMuted}
          />
          {badge !== undefined ? (
            <View style={[styles.badge, { backgroundColor: colors.primaryBright }]}>
              <Text style={[styles.badgeText, { color: colors.bgDeep }]}>{String(badge)}</Text>
            </View>
          ) : null}
        </View>
        <Text
          style={[styles.label, { color: focused ? colors.primaryBright : colors.textMuted }]}
          numberOfLines={1}
        >
          {label}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

export function GlassTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const bottomOffset = Math.max(insets.bottom, 10);

  return (
    <View pointerEvents="box-none" style={[styles.outer, { bottom: bottomOffset }]}>
      <View
        style={[
          styles.pillShell,
          { borderColor: colors.borderStrong, shadowColor: colors.shadowColor },
        ]}
      >
        <BlurView
          intensity={48}
          tint={isDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFill}
        />
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.tabBarTint }]}
        />
        <View
          pointerEvents="none"
          style={[
            styles.topSheen,
            { backgroundColor: isDark ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.9)' },
          ]}
        />

        <View style={styles.row}>
          {state.routes.map((route, index) => {
            const focused = state.index === index;
            const meta = ICON_MAP[route.name] ?? {
              active: 'ellipse',
              inactive: 'ellipse-outline',
              label: route.name,
            };
            const badge = descriptors[route.key]?.options.tabBarBadge;

            return (
              <TabButton
                key={route.key}
                label={meta.label}
                iconName={focused ? meta.active : meta.inactive}
                focused={focused}
                badge={badge}
                onPress={() => {
                  const event = navigation.emit({
                    type: 'tabPress',
                    target: route.key,
                    canPreventDefault: true,
                  });
                  if (!focused && !event.defaultPrevented) {
                    navigation.navigate(route.name);
                  }
                }}
              />
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    position: 'absolute',
    left: 14,
    right: 14,
    alignItems: 'center',
  },
  pillShell: {
    width: '100%',
    height: 64,
    borderRadius: 32,
    overflow: 'hidden',
    borderWidth: 1,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.28,
    shadowRadius: 20,
    elevation: 14,
  },
  topSheen: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 1,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 6,
    gap: 2,
  },
  tabPress: { flex: 1 },
  tabItem: {
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  iconWrap: { position: 'relative' },
  badge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontSize: 9, fontWeight: '800' },
  label: { fontSize: 10, fontWeight: '600' },
});
