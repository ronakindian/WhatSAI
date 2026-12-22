import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { colors } from '../theme/colors';
import type { PendingApproval } from '../types/api';

interface Props {
  approval: PendingApproval;
  onApprove: (id: string, editedText: string) => Promise<void>;
  onReject: (id: string) => Promise<void>;
}

export function DraftCard({ approval, onApprove, onReject }: Props) {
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
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Draft Reply • {approval.contactName}</Text>
        <View style={styles.pill}>
          <Text style={styles.pillText}>APPROVAL</Text>
        </View>
      </View>

      <Text style={styles.incomingLabel}>Incoming:</Text>
      <Text style={styles.incomingText} selectable>
        &ldquo;{approval.incomingText}&rdquo;
      </Text>

      <View style={styles.replyLabelRow}>
        <Text style={styles.incomingLabel}>Your Reply (editable):</Text>
        <Pressable
          onPress={() => void Clipboard.setStringAsync(draft)}
          hitSlop={8}
        >
          <Text style={styles.copyLink}>Copy</Text>
        </Pressable>
      </View>
      <TextInput
        style={styles.input}
        value={draft}
        onChangeText={setDraft}
        multiline
        placeholderTextColor={colors.textDim}
        editable={!busy}
      />

      <View style={styles.actions}>
        <Pressable
          style={[styles.btn, styles.rejectBtn, busy && styles.disabled]}
          onPress={handleReject}
          disabled={busy}
        >
          <Text style={styles.rejectText}>Reject</Text>
        </Pressable>
        <Pressable
          style={[styles.btn, styles.approveBtn, busy && styles.disabled]}
          onPress={handleApprove}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator size="small" color={colors.white} />
          ) : (
            <Text style={styles.approveText}>Approve &amp; Send</Text>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.warning,
    gap: 6,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: {
    color: colors.text,
    fontWeight: '700',
    fontSize: 14,
    flex: 1,
  },
  pill: {
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  pillText: {
    color: colors.warning,
    fontSize: 10,
    fontWeight: '700',
  },
  incomingLabel: {
    color: colors.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  replyLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  copyLink: {
    color: colors.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  incomingText: {
    color: colors.text,
    fontSize: 13,
    fontStyle: 'italic',
  },
  input: {
    backgroundColor: colors.surfaceInput,
    color: colors.text,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    minHeight: 54,
    textAlignVertical: 'top',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  btn: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    minWidth: 92,
    alignItems: 'center',
  },
  rejectBtn: {
    backgroundColor: colors.dangerSoft,
  },
  rejectText: {
    color: colors.danger,
    fontWeight: '600',
    fontSize: 13,
  },
  approveBtn: {
    backgroundColor: colors.primary,
  },
  approveText: {
    color: colors.white,
    fontWeight: '700',
    fontSize: 13,
  },
  disabled: {
    opacity: 0.6,
  },
});
