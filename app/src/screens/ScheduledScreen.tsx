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
import { useTheme } from '../theme/ThemeContext';
import type { ScheduledMessage, ScheduledStatus } from '../types/api';

type Filter = 'pending' | 'all' | 'sent' | 'failed' | 'cancelled';

interface Props {
  jobs: ScheduledMessage[];
  onRefresh: () => Promise<void>;
}

function defaultIsoPlusHour(): string {
  return new Date(Date.now() + 3_600_000).toISOString();
}

export function ScheduledScreen({ jobs, onRefresh }: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const tabClearance = Math.max(insets.bottom, 10) + 92;

  const [filter, setFilter] = useState<Filter>('pending');
  const [modalVisible, setModalVisible] = useState(false);
  const [editingJob, setEditingJob] = useState<ScheduledMessage | null>(null);
  const [contact, setContact] = useState('');
  const [body, setBody] = useState('');
  const [scheduledFor, setScheduledFor] = useState(defaultIsoPlusHour());
  const [saving, setSaving] = useState(false);

  const statusColor: Record<ScheduledStatus, string> = {
    pending: colors.warning,
    processing: colors.info,
    sent: colors.primaryBright,
    failed: colors.danger,
    cancelled: colors.textMuted,
  };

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
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <BlurView
          intensity={32}
          tint={isDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFill}
        />
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, { backgroundColor: colors.headerTint }]}
        />
        <View style={styles.headerRow}>
          <Text style={[styles.title, { color: colors.text }]}>Queue</Text>
          <Pressable
            style={[styles.addBtn, { backgroundColor: colors.primary }]}
            onPress={openCreate}
          >
            <Ionicons name="add" size={18} color={colors.white} />
            <Text style={[styles.addBtnText, { color: colors.white }]}>New</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.filterRow}>
        {(['pending', 'sent', 'failed', 'all'] as Filter[]).map((f) => {
          const active = filter === f;
          return (
            <Pressable
              key={f}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active ? colors.primarySoft : colors.surfaceElevated,
                  borderColor: active ? colors.primaryBorder : colors.border,
                },
              ]}
              onPress={() => setFilter(f)}
            >
              <Text
                style={[
                  styles.filterText,
                  { color: active ? colors.primaryBright : colors.textMuted },
                ]}
              >
                {f[0]!.toUpperCase() + f.slice(1)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <FlatList
        data={filteredJobs}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{
          paddingHorizontal: 14,
          paddingBottom: tabClearance,
          gap: 10,
          flexGrow: 1,
        }}
        renderItem={({ item, index }) => (
          <GlassCard contentStyle={styles.cardContent} intensity={30} delay={Math.min(index * 45, 220)}>
            <View style={styles.cardTop}>
              <Text style={[styles.contact, { color: colors.text }]}>{item.contactQuery}</Text>
              <Text style={[styles.status, { color: statusColor[item.status] }]}>
                {item.status.toUpperCase()}
              </Text>
            </View>
            <Text style={[styles.body, { color: colors.text }]} selectable>
              {item.body}
            </Text>
            <Text style={[styles.meta, { color: colors.textMuted }]} selectable>
              {new Date(item.scheduledFor).toLocaleString()}
            </Text>
            {item.error ? (
              <Text style={[styles.error, { color: colors.danger }]} selectable>
                {item.error}
              </Text>
            ) : null}
            <View style={styles.cardActions}>
              <Pressable
                style={[
                  styles.ghostBtn,
                  { backgroundColor: colors.glassHighlight, borderColor: colors.border },
                ]}
                onPress={() => void Clipboard.setStringAsync(item.body)}
              >
                <Text style={[styles.ghostText, { color: colors.textMuted }]}>Copy</Text>
              </Pressable>
              {item.status === 'pending' && (
                <>
                  <Pressable
                    style={[styles.editBtn, { backgroundColor: colors.primarySoft }]}
                    onPress={() => openEdit(item)}
                  >
                    <Text style={[styles.editText, { color: colors.primaryBright }]}>Edit</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.cancelBtn, { backgroundColor: colors.dangerSoft }]}
                    onPress={() => handleCancel(item)}
                  >
                    <Text style={[styles.cancelText, { color: colors.danger }]}>Cancel</Text>
                  </Pressable>
                </>
              )}
            </View>
          </GlassCard>
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="time-outline" size={34} color={colors.textDim} />
            <Text style={[styles.emptyText, { color: colors.textMuted }]}>Nothing queued.</Text>
          </View>
        }
      />

      <Modal visible={modalVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <BlurView
            intensity={25}
            tint={isDark ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
          <GlassCard style={styles.modalCard} intensity={50}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>
              {editingJob ? 'Edit message' : 'Schedule message'}
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.surfaceInput,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              value={contact}
              onChangeText={setContact}
              placeholder="Contact name or phone"
              placeholderTextColor={colors.textDim}
            />
            <TextInput
              style={[
                styles.input,
                styles.multiline,
                {
                  backgroundColor: colors.surfaceInput,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              value={body}
              onChangeText={setBody}
              placeholder="Message text…"
              placeholderTextColor={colors.textDim}
              multiline
            />
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.surfaceInput,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              value={scheduledFor}
              onChangeText={setScheduledFor}
              autoCapitalize="none"
              placeholder="2026-12-22T09:00:00Z"
              placeholderTextColor={colors.textDim}
            />
            <View style={styles.modalActions}>
              <Pressable
                style={[
                  styles.ghostBtn,
                  { backgroundColor: colors.glassHighlight, borderColor: colors.border },
                ]}
                onPress={() => setModalVisible(false)}
              >
                <Text style={[styles.ghostText, { color: colors.textMuted }]}>Close</Text>
              </Pressable>
              <Pressable
                style={[styles.saveBtn, { backgroundColor: colors.primary }]}
                onPress={() => void handleSave()}
                disabled={saving}
              >
                <Text style={[styles.saveText, { color: colors.white }]}>
                  {saving ? 'Saving…' : 'Save'}
                </Text>
              </Pressable>
            </View>
          </GlassCard>
        </View>
      </Modal>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  header: { overflow: 'hidden', borderBottomWidth: 1 },
  headerRow: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { fontSize: 19, fontWeight: '700', letterSpacing: -0.2 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  addBtnText: { fontWeight: '700', fontSize: 13 },
  filterRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingVertical: 12 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  filterText: { fontSize: 12, fontWeight: '600' },
  cardContent: { padding: 14, gap: 6 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  contact: { fontSize: 15, fontWeight: '700' },
  status: { fontSize: 10, fontWeight: '700', letterSpacing: 0.4 },
  body: { fontSize: 14, lineHeight: 20 },
  meta: { fontSize: 12 },
  error: { fontSize: 12 },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
  ghostBtn: { borderWidth: 1, paddingHorizontal: 13, paddingVertical: 6, borderRadius: 999 },
  ghostText: { fontWeight: '600', fontSize: 12 },
  editBtn: { paddingHorizontal: 13, paddingVertical: 6, borderRadius: 999 },
  editText: { fontWeight: '600', fontSize: 12 },
  cancelBtn: { paddingHorizontal: 13, paddingVertical: 6, borderRadius: 999 },
  cancelText: { fontWeight: '600', fontSize: 12 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingTop: 60 },
  emptyText: { fontSize: 14 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(5,10,16,0.52)', justifyContent: 'center', padding: 18 },
  modalCard: { borderRadius: 26 },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 10, fontSize: 14 },
  multiline: { minHeight: 74, textAlignVertical: 'top' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
  saveBtn: { paddingHorizontal: 20, paddingVertical: 8, borderRadius: 999 },
  saveText: { fontWeight: '700', fontSize: 13 },
});
