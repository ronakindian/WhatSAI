import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useTheme } from '../theme/ThemeContext';
import { GlassCard } from './GlassCard';
import type { PendingApproval } from '../types/api';

interface Props {
  approval: PendingApproval;
  onApprove: (id: string, editedText: string) => Promise<void>;
  onReject: (id: string) => Promise<void>;
}

export function DraftCard({ approval, onApprove, onReject }: Props) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState(approval.draftText);
  const [busy, setBusy] = useState(false);

  const handleApprove = async () => {
    if (!draft.trim() || busy) return;
    setBusy(true);
    try {
      await onApprove(approval.id, draft.trim());
    } finally {
      setBusy(false);
    }
  };

  const handleReject = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onReject(approval.id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassCard highlight contentStyle={styles.content} intensity={38}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
          {approval.contactName}
        </Text>
        <View style={[styles.pill, { backgroundColor: colors.primarySoft }]}>
          <Text style={[styles.pillText, { color: colors.primaryBright }]}>Draft</Text>
        </View>
      </View>

      <Text style={[styles.incomingText, { color: colors.textMuted }]} selectable numberOfLines={2}>
        “{approval.incomingText}”
      </Text>

      <TextInput
        style={[
          styles.input,
          {
            backgroundColor: colors.surfaceInput,
            color: colors.text,
            borderColor: colors.border,
          },
        ]}
        value={draft}
        onChangeText={setDraft}
        multiline
        placeholderTextColor={colors.textDim}
        editable={!busy}
      />

      <View style={styles.actions}>
        <Pressable onPress={() => void Clipboard.setStringAsync(draft)} hitSlop={8}>
          <Text style={[styles.copyLink, { color: colors.textMuted }]}>Copy</Text>
        </Pressable>
        <View style={styles.btnGroup}>
          <Pressable
            style={[styles.btn, { backgroundColor: colors.dangerSoft }, busy && styles.disabled]}
            onPress={handleReject}
            disabled={busy}
          >
            <Text style={[styles.rejectText, { color: colors.danger }]}>Skip</Text>
          </Pressable>
          <Pressable
            style={[styles.btn, { backgroundColor: colors.primary }, busy && styles.disabled]}
            onPress={handleApprove}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator size="small" color={colors.white} />
            ) : (
              <Text style={[styles.approveText, { color: colors.white }]}>Send</Text>
            )}
          </Pressable>
        </View>
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  content: { padding: 13, gap: 8 },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  title: { fontWeight: '700', fontSize: 14, flex: 1 },
  pill: { paddingHorizontal: 9, paddingVertical: 2, borderRadius: 999 },
  pillText: { fontSize: 10, fontWeight: '700' },
  incomingText: { fontSize: 12, fontStyle: 'italic' },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
    minHeight: 46,
    textAlignVertical: 'top',
  },
  actions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  copyLink: { fontSize: 12, fontWeight: '600' },
  btnGroup: { flexDirection: 'row', gap: 8 },
  btn: {
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 999,
    minWidth: 68,
    alignItems: 'center',
  },
  rejectText: { fontWeight: '600', fontSize: 12 },
  approveText: { fontWeight: '700', fontSize: 12 },
  disabled: { opacity: 0.6 },
});
