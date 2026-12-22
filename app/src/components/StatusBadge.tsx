import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import type { WhatsAppConnectionState } from '../types/api';

interface Props {
  state: WhatsAppConnectionState;
  socketConnected?: boolean;
  compact?: boolean;
}

export function StatusBadge({ state, socketConnected = true, compact = false }: Props) {
  const { colors } = useTheme();

  const meta = !socketConnected
    ? { label: 'Offline', color: colors.danger, bg: colors.dangerSoft }
    : state === 'connected'
      ? { label: 'Live', color: colors.primaryBright, bg: colors.primarySoft }
      : state === 'qr_ready'
        ? { label: 'Scan QR', color: colors.warning, bg: colors.warningSoft }
        : state === 'connecting'
          ? { label: 'Connecting', color: colors.info, bg: colors.glassHighlight }
          : state === 'logged_out'
            ? { label: 'Logged out', color: colors.danger, bg: colors.dangerSoft }
            : { label: 'Offline', color: colors.textMuted, bg: colors.surfaceInput };

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: meta.bg, borderColor: colors.border },
        compact && styles.compact,
      ]}
    >
      <View style={[styles.dot, { backgroundColor: meta.color }]} />
      <Text style={[styles.label, { color: meta.color }]} numberOfLines={1}>
        {meta.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    gap: 6,
  },
  compact: {
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  label: {
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
});
