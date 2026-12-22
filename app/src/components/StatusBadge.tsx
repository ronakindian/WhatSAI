import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/colors';
import type { WhatsAppConnectionState } from '../types/api';

interface Props {
  state: WhatsAppConnectionState;
  socketConnected?: boolean;
  compact?: boolean;
}

const STATUS_META: Record<WhatsAppConnectionState, { label: string; color: string; bg: string }> = {
  connected: { label: 'Live', color: colors.primaryBright, bg: colors.primarySoft },
  qr_ready: { label: 'Scan QR', color: colors.warning, bg: colors.warningSoft },
  connecting: { label: 'Connecting', color: colors.info, bg: 'rgba(107,210,255,0.16)' },
  logged_out: { label: 'Logged out', color: colors.danger, bg: colors.dangerSoft },
  disconnected: { label: 'Offline', color: colors.textMuted, bg: colors.surfaceInput },
};

export function StatusBadge({ state, socketConnected = true, compact = false }: Props) {
  const meta = !socketConnected
    ? { label: 'Offline', color: colors.danger, bg: colors.dangerSoft }
    : STATUS_META[state];

  return (
    <View style={[styles.badge, { backgroundColor: meta.bg }, compact && styles.compact]}>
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
    borderColor: colors.border,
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
