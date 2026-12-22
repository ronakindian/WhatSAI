import React, { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassBackdrop } from '../components/GlassBackdrop';
import { GlassCard } from '../components/GlassCard';
import { apiClient } from '../services/api';
import { colors } from '../theme/colors';
import type { ScheduledMessage, ScheduledStatus } from '../types/api';

type Filter = 'pending' | 'all' | 'sent' | 'failed' | 'cancelled';

interface Props {
  jobs: ScheduledMessage[];
  onRefresh: () => Promise<void>;
}

const STATUS_COLOR: Record<ScheduledStatus, string> = {
  pending: colors.warning,
  processing: colors.info,
  sent: colors.primaryBright,
  failed: colors.danger,
  cancelled: colors.textMuted,
};

function defaultIsoPlusHour(): string {
  return new Date(Date.now() + 3_600_000).toISOString();
}

export function ScheduledScreen({ jobs, onRefresh }: Props) {
  const insets = useSafeAreaInsets();
  const tabClearance = Math.max(insets.bottom, 10) + 92;

  const [filter, setFilter] = useState<Filter>('pending');
  const [modalVisible, setModalVisible] = useState(false);
  const [editingJob, setEditingJob] = useState<ScheduledMessage | null>(null);
  const [contact, setContact] = useState('');
  const [body, setBody] = useState('');
  const [scheduledFor, setScheduledFor] = useState(defaultIsoPlusHour());
  const [saving, setSaving] = useState(false);

  const filteredJobs = useMemo(
    () => (filter === 'all' ? jobs : jobs.filter((j) => j.status === filter)),
    [jobs, filter],
  );

  const openCreate = () => {
    setEditingJob(null);
    setContact('');
    setBody('');
    setScheduledFor(defaultIsoPlusHour());
    setModalVisible(true);
  };

  const openEdit = (job: ScheduledMessage) => {
    setEditingJob(job);
    setContact(job.contactQuery);
    setBody(job.body);
    setScheduledFor(job.scheduledFor);
    setModalVisible(true);
  };

  const handleSave = async () => {
    if (!contact.trim() || !body.trim() || !scheduledFor.trim()) {
      Alert.alert('Missing fields', 'Enter a contact, message, and ISO timestamp.');
      return;
    }
    if (Number.isNaN(Date.parse(scheduledFor))) {
      Alert.alert('Invalid date', 'Use ISO-8601 format (e.g. 2026-12-22T09:00:00Z).');
      return;
    }

    setSaving(true);
    try {
      const iso = new Date(scheduledFor).toISOString();
      if (editingJob) {
        await apiClient.updateScheduled(editingJob.id, {
          contact: contact.trim(),
          text: body.trim(),
          scheduledFor: iso,
        });
      } else {
        await apiClient.createScheduled({
          contact: contact.trim(),
          text: body.trim(),
          scheduledFor: iso,
        });
      }
      setModalVisible(false);
      await onRefresh();
    } catch (err) {
      Alert.alert('Save failed', err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = (job: ScheduledMessage) => {
    Alert.alert('Cancel message?', `To ${job.contactQuery}`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiClient.cancelScheduled(job.id);
            await onRefresh();
          } catch (err) {
            Alert.alert('Error', err instanceof Error ? err.message : 'Could not cancel.');
          }
        },
      },
    ]);
  };

  return (
    <GlassBackdrop>
      <View style={styles.header}>
        <BlurView intensity={32} tint="dark" style={StyleSheet.absoluteFill} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.headerTint]} />
        <View style={styles.headerRow}>
          <Text style={styles.title}>Queue</Text>
          <Pressable style={styles.addBtn} onPress={openCreate}>
            <Ionicons name="add" size={18} color={colors.white} />
            <Text style={styles.addBtnText}>New</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.filterRow}>
        {(['pending', 'sent', 'failed', 'all'] as Filter[]).map((f) => (
          <Pressable
            key={f}
            style={[styles.filterChip, filter === f && styles.filterChipActive]}
            onPress={() => setFilter(f)}
          >
            <Text style={[styles.filterText, filter === f && styles.filterTextActive]}>
              {f[0]!.toUpperCase() + f.slice(1)}
            </Text>
          </Pressable>
        ))}
      </View>

      <FlatList
        data={filteredJobs}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: tabClearance, gap: 10, flexGrow: 1 }}
        renderItem={({ item }) => (
          <GlassCard contentStyle={styles.cardContent} intensity={30}>
            <View style={styles.cardTop}>
              <Text style={styles.contact}>{item.contactQuery}</Text>
              <Text style={[styles.status, { color: STATUS_COLOR[item.status] }]}>
                {item.status.toUpperCase()}
              </Text>
            </View>
            <Text style={styles.body} selectable>
              {item.body}
            </Text>
            <Text style={styles.meta} selectable>
              {new Date(item.scheduledFor).toLocaleString()}
            </Text>
            {item.error ? (
              <Text style={styles.error} selectable>
                {item.error}
              </Text>
            ) : null}
            <View style={styles.cardActions}>
              <Pressable
                style={styles.ghostBtn}
                onPress={() => void Clipboard.setStringAsync(item.body)}
              >
                <Text style={styles.ghostText}>Copy</Text>
              </Pressable>
              {item.status === 'pending' && (
                <>
                  <Pressable style={styles.editBtn} onPress={() => openEdit(item)}>
                    <Text style={styles.editText}>Edit</Text>
                  </Pressable>
                  <Pressable style={styles.cancelBtn} onPress={() => handleCancel(item)}>
                    <Text style={styles.cancelText}>Cancel</Text>
                  </Pressable>
                </>
              )}
            </View>
          </GlassCard>
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="time-outline" size={34} color={colors.textDim} />
            <Text style={styles.emptyText}>Nothing queued.</Text>
          </View>
        }
      />

      <Modal visible={modalVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <BlurView intensity={25} tint="dark" style={StyleSheet.absoluteFill} />
          <GlassCard style={styles.modalCard} intensity={50}>
            <Text style={styles.modalTitle}>
              {editingJob ? 'Edit message' : 'Schedule message'}
            </Text>
            <TextInput
              style={styles.input}
              value={contact}
              onChangeText={setContact}
              placeholder="Contact name or phone"
              placeholderTextColor={colors.textDim}
            />
            <TextInput
              style={[styles.input, styles.multiline]}
              value={body}
              onChangeText={setBody}
              placeholder="Message text…"
              placeholderTextColor={colors.textDim}
              multiline
            />
            <TextInput
              style={styles.input}
              value={scheduledFor}
              onChangeText={setScheduledFor}
              autoCapitalize="none"
              placeholder="2026-12-22T09:00:00Z"
              placeholderTextColor={colors.textDim}
            />
            <View style={styles.modalActions}>
              <Pressable style={styles.ghostBtn} onPress={() => setModalVisible(false)}>
                <Text style={styles.ghostText}>Close</Text>
              </Pressable>
              <Pressable style={styles.saveBtn} onPress={() => void handleSave()} disabled={saving}>
                <Text style={styles.saveText}>{saving ? 'Saving…' : 'Save'}</Text>
              </Pressable>
            </View>
          </GlassCard>
        </View>
      </Modal>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  header: {
    overflow: 'hidden',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTint: { backgroundColor: 'rgba(14, 26, 38, 0.55)' },
  headerRow: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { color: colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.2 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  addBtnText: { color: colors.white, fontWeight: '700', fontSize: 13 },
  filterRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
  filterText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  filterTextActive: { color: colors.primaryBright },
  cardContent: { padding: 14, gap: 6 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  contact: { color: colors.text, fontSize: 15, fontWeight: '700' },
  status: { fontSize: 10, fontWeight: '700', letterSpacing: 0.4 },
  body: { color: colors.text, fontSize: 14, lineHeight: 20 },
  meta: { color: colors.textMuted, fontSize: 12 },
  error: { color: colors.danger, fontSize: 12 },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
  ghostBtn: {
    backgroundColor: colors.glassHighlight,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
  },
  ghostText: { color: colors.textMuted, fontWeight: '600', fontSize: 12 },
  editBtn: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
  },
  editText: { color: colors.primaryBright, fontWeight: '600', fontSize: 12 },
  cancelBtn: {
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
  },
  cancelText: { color: colors.danger, fontWeight: '600', fontSize: 12 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 60 },
  emptyText: { color: colors.textMuted, fontSize: 14 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(5,10,16,0.58)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: { borderRadius: 26 },
  modalTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  input: {
    backgroundColor: colors.surfaceInput,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
    fontSize: 14,
  },
  multiline: { minHeight: 74, textAlignVertical: 'top' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
  saveBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: 999,
  },
  saveText: { color: colors.white, fontWeight: '700', fontSize: 13 },
});
