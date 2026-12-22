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
  connected: { label: 'WA Connected', color: colors.primaryBright, bg: colors.primarySoft },
  qr_ready: { label: 'Scan QR', color: colors.warning, bg: colors.warningSoft },
  connecting: { label: 'Connecting…', color: colors.info, bg: 'rgba(83,189,235,0.16)' },
  logged_out: { label: 'Logged Out', color: colors.danger, bg: colors.dangerSoft },
  disconnected: { label: 'Disconnected', color: colors.textMuted, bg: colors.surfaceElevated },
};

export function StatusBadge({ state, socketConnected = true, compact = false }: Props) {
  const meta = !socketConnected
    ? { label: 'Bridge Offline', color: colors.danger, bg: colors.dangerSoft }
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
    paddingVertical: 5,
    borderRadius: 999,
    gap: 6,
  },
  compact: {
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
});
