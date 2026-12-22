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
import * as Clipboard from 'expo-clipboard';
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
  sent: colors.primary,
  failed: colors.danger,
  cancelled: colors.textMuted,
};

function defaultIsoPlusHour(): string {
  return new Date(Date.now() + 3_600_000).toISOString();
}

export function ScheduledScreen({ jobs, onRefresh }: Props) {
  const [filter, setFilter] = useState<Filter>('pending');
  const [modalVisible, setModalVisible] = useState(false);
  const [editingJob, setEditingJob] = useState<ScheduledMessage | null>(null);
  const [contact, setContact] = useState('');
  const [body, setBody] = useState('');
  const [scheduledFor, setScheduledFor] = useState(defaultIsoPlusHour());
  const [saving, setSaving] = useState(false);

  const filteredJobs = useMemo(() => {
    if (filter === 'all') return jobs;
    return jobs.filter((j) => j.status === filter);
  }, [jobs, filter]);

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
      Alert.alert('Missing fields', 'Please enter a contact, message text, and ISO timestamp.');
      return;
    }
    if (Number.isNaN(Date.parse(scheduledFor))) {
      Alert.alert('Invalid date', 'Use a valid ISO-8601 timestamp (e.g. 2026-12-22T09:00:00Z).');
      return;
    }

    setSaving(true);
    try {
      if (editingJob) {
        await apiClient.updateScheduled(editingJob.id, {
          contact: contact.trim(),
          text: body.trim(),
          scheduledFor: new Date(scheduledFor).toISOString(),
        });
      } else {
        await apiClient.createScheduled({
          contact: contact.trim(),
          text: body.trim(),
          scheduledFor: new Date(scheduledFor).toISOString(),
        });
      }
      setModalVisible(false);
      await onRefresh();
    } catch (err) {
      Alert.alert('Save Failed', err instanceof Error ? err.message : 'Could not save scheduled message.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = (job: ScheduledMessage) => {
    Alert.alert('Cancel scheduled message?', `Message to ${job.contactQuery} will not be sent.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel Job',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiClient.cancelScheduled(job.id);
            await onRefresh();
          } catch (err) {
            Alert.alert('Error', err instanceof Error ? err.message : 'Could not cancel job.');
          }
        },
      },
    ]);
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Scheduled Queue</Text>
        <Pressable style={styles.addBtn} onPress={openCreate}>
          <Ionicons name="add" size={20} color={colors.white} />
          <Text style={styles.addBtnText}>New</Text>
        </Pressable>
      </View>

      <View style={styles.filterRow}>
        {(['pending', 'all', 'sent', 'failed', 'cancelled'] as Filter[]).map((f) => (
          <Pressable
            key={f}
            style={[styles.filterChip, filter === f && styles.filterChipActive]}
            onPress={() => setFilter(f)}
          >
            <Text style={[styles.filterText, filter === f && styles.filterTextActive]}>
              {f.toUpperCase()}
            </Text>
          </Pressable>
        ))}
      </View>

      <FlatList
        data={filteredJobs}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <View style={styles.card}>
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
              Scheduled: {new Date(item.scheduledFor).toLocaleString()}
            </Text>
            {item.error ? (
              <Text style={styles.error} selectable>
                Error: {item.error}
              </Text>
            ) : null}
            <View style={styles.cardActions}>
              <Pressable
                style={styles.copyBtn}
                onPress={() => void Clipboard.setStringAsync(item.body)}
              >
                <Text style={styles.copyText}>Copy</Text>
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
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="time-outline" size={38} color={colors.textMuted} />
            <Text style={styles.emptyText}>No {filter === 'all' ? '' : filter} scheduled messages.</Text>
          </View>
        }
      />

      <Modal visible={modalVisible} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {editingJob ? 'Edit Scheduled Message' : 'Schedule Message'}
            </Text>
            <Text style={styles.label}>Contact (name, phone, or JID)</Text>
            <TextInput
              style={styles.input}
              value={contact}
              onChangeText={setContact}
              placeholder="Alice"
              placeholderTextColor={colors.textDim}
            />
            <Text style={styles.label}>Message</Text>
            <TextInput
              style={[styles.input, styles.multiline]}
              value={body}
              onChangeText={setBody}
              placeholder="Write your message…"
              placeholderTextColor={colors.textDim}
              multiline
            />
            <Text style={styles.label}>Send At (ISO-8601 UTC)</Text>
            <TextInput
              style={styles.input}
              value={scheduledFor}
              onChangeText={setScheduledFor}
              autoCapitalize="none"
              placeholder="2026-12-22T09:00:00Z"
              placeholderTextColor={colors.textDim}
            />
            <View style={styles.modalActions}>
              <Pressable style={styles.cancelBtn} onPress={() => setModalVisible(false)}>
                <Text style={styles.cancelText}>Close</Text>
              </Pressable>
              <Pressable style={styles.saveBtn} onPress={() => void handleSave()} disabled={saving}>
                <Text style={styles.saveText}>{saving ? 'Saving…' : 'Save'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { color: colors.text, fontSize: 18, fontWeight: '700' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  addBtnText: { color: colors.white, fontWeight: '700', fontSize: 13 },
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: colors.surfaceElevated,
  },
  filterChipActive: { backgroundColor: colors.primarySoft },
  filterText: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  filterTextActive: { color: colors.primary },
  listContent: { padding: 12, gap: 10, flexGrow: 1 },
  card: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 14,
    padding: 12,
    gap: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  contact: { color: colors.text, fontSize: 15, fontWeight: '700' },
  status: { fontSize: 11, fontWeight: '700' },
  body: { color: colors.text, fontSize: 14, lineHeight: 19 },
  meta: { color: colors.textMuted, fontSize: 12 },
  error: { color: colors.danger, fontSize: 12 },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
  copyBtn: {
    backgroundColor: colors.surfaceInput,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  copyText: { color: colors.textMuted, fontWeight: '600', fontSize: 13 },
  editBtn: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
  },
  editText: { color: colors.primary, fontWeight: '600', fontSize: 13 },
  cancelBtn: {
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
  },
  cancelText: { color: colors.danger, fontWeight: '600', fontSize: 13 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 60 },
  emptyText: { color: colors.textMuted, fontSize: 14 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.65)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    padding: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalTitle: { color: colors.text, fontSize: 17, fontWeight: '700', marginBottom: 4 },
  label: { color: colors.textMuted, fontSize: 12, marginTop: 4 },
  input: {
    backgroundColor: colors.surfaceInput,
    color: colors.text,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  multiline: { minHeight: 74, textAlignVertical: 'top' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 10 },
  saveBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderRadius: 8,
  },
  saveText: { color: colors.white, fontWeight: '700', fontSize: 13 },
});
