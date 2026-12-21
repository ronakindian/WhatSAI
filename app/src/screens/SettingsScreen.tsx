import React, { useEffect, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { apiClient } from '../services/api';
import { colors } from '../theme/colors';
import type {
  BusyModeSettings,
  GuardrailSettings,
  ListMode,
  RateLimitStatus,
  SafetyRule,
  SafetyRuleType,
} from '../types/api';

interface Props {
  busyMode: BusyModeSettings;
  guardrails: GuardrailSettings;
  safetyRules: SafetyRule[];
  rateLimit: RateLimitStatus;
  onRefresh: () => Promise<void>;
}

export function SettingsScreen({
  busyMode,
  guardrails,
  safetyRules,
  rateLimit,
  onRefresh,
}: Props) {
  const [reason, setReason] = useState(busyMode.reason);
  const [maxPerMin, setMaxPerMin] = useState(String(guardrails.maxMessagesPerMinute));
  const [minDelay, setMinDelay] = useState(String(guardrails.minDelayMs));
  const [maxDelay, setMaxDelay] = useState(String(guardrails.maxDelayMs));
  const [cooldown, setCooldown] = useState(String(busyMode.cooldownMinutes));

  const [newRuleName, setNewRuleName] = useState('');
  const [newRuleJid, setNewRuleJid] = useState('');
  const [newRuleType, setNewRuleType] = useState<SafetyRuleType>('whitelist');

  useEffect(() => {
    setReason(busyMode.reason);
    setCooldown(String(busyMode.cooldownMinutes));
  }, [busyMode.reason, busyMode.cooldownMinutes]);

  useEffect(() => {
    setMaxPerMin(String(guardrails.maxMessagesPerMinute));
    setMinDelay(String(guardrails.minDelayMs));
    setMaxDelay(String(guardrails.maxDelayMs));
  }, [guardrails.maxMessagesPerMinute, guardrails.minDelayMs, guardrails.maxDelayMs]);

  const updateBusy = async (patch: Partial<BusyModeSettings>) => {
    try {
      await apiClient.updateBusyMode(patch);
      await onRefresh();
    } catch (err) {
      Alert.alert('Update Failed', err instanceof Error ? err.message : 'Could not update busy mode.');
    }
  };

  const updateGuardrails = async (patch: Partial<GuardrailSettings>) => {
    try {
      await apiClient.updateGuardrails(patch);
      await onRefresh();
    } catch (err) {
      Alert.alert('Update Failed', err instanceof Error ? err.message : 'Could not update guardrails.');
    }
  };

  const saveBusyDetails = () =>
    void updateBusy({
      reason: reason.trim(),
      cooldownMinutes: Math.max(0, Number.parseInt(cooldown, 10) || 0),
    });

  const saveGuardrailNumbers = () =>
    void updateGuardrails({
      maxMessagesPerMinute: Math.max(1, Number.parseInt(maxPerMin, 10) || 10),
      minDelayMs: Math.max(0, Number.parseInt(minDelay, 10) || 2000),
      maxDelayMs: Math.max(0, Number.parseInt(maxDelay, 10) || 6000),
    });

  const addRule = async () => {
    if (!newRuleName.trim() || !newRuleJid.trim()) {
      Alert.alert('Missing details', 'Enter both a display name and phone number or JID.');
      return;
    }
    try {
      await apiClient.createSafetyRule({
        displayName: newRuleName.trim(),
        jid: newRuleJid.trim(),
        ruleType: newRuleType,
      });
      setNewRuleName('');
      setNewRuleJid('');
      await onRefresh();
    } catch (err) {
      Alert.alert('Rule Error', err instanceof Error ? err.message : 'Could not add rule.');
    }
  };

  const removeRule = async (id: string) => {
    try {
      await apiClient.deleteSafetyRule(id);
      await onRefresh();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not delete rule.');
    }
  };

  const usagePct =
    rateLimit.maxPerMinute > 0
      ? Math.min(100, Math.round((rateLimit.sentLastMinute / rateLimit.maxPerMinute) * 100))
      : 0;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.headerTitle}>Busy Mode &amp; Safety Rules</Text>

      {/* Busy Mode */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Smart Busy Mode</Text>

        <View style={styles.switchRow}>
          <View style={styles.switchLabelWrap}>
            <Text style={styles.label}>Enable Auto-Reply</Text>
            <Text style={styles.hint}>Replies naturally using recent chat context</Text>
          </View>
          <Switch
            value={busyMode.enabled}
            onValueChange={(v) => void updateBusy({ enabled: v })}
            trackColor={{ true: colors.primary, false: colors.surfaceInput }}
          />
        </View>

        <View style={styles.switchRow}>
          <View style={styles.switchLabelWrap}>
            <Text style={styles.label}>Draft &amp; Approve</Text>
            <Text style={styles.hint}>Hold replies for push review before sending</Text>
          </View>
          <Switch
            value={busyMode.draftAndApprove}
            onValueChange={(v) => void updateBusy({ draftAndApprove: v })}
            trackColor={{ true: colors.primary, false: colors.surfaceInput }}
          />
        </View>

        <Text style={styles.fieldLabel}>Busy Reason / Context</Text>
        <TextInput
          style={styles.input}
          value={reason}
          onChangeText={setReason}
          placeholder="e.g. In a deep focus block until 5pm"
          placeholderTextColor={colors.textDim}
        />

        <Text style={styles.fieldLabel}>Per-Contact Cooldown (minutes)</Text>
        <TextInput
          style={styles.input}
          value={cooldown}
          onChangeText={setCooldown}
          keyboardType="numeric"
        />

        <Pressable style={styles.primaryBtn} onPress={saveBusyDetails}>
          <Text style={styles.primaryBtnText}>Save Busy Context</Text>
        </Pressable>
      </View>

      {/* Anti-Ban Guardrails */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Anti-Ban Guardrails</Text>

        <View style={styles.rateBox}>
          <View style={styles.rateTop}>
            <Text style={styles.label}>Send Rate (last 60s)</Text>
            <Text style={styles.rateVal}>
              {rateLimit.sentLastMinute} / {rateLimit.maxPerMinute}
            </Text>
          </View>
          <View style={styles.barTrack}>
            <View
              style={[
                styles.barFill,
                {
                  width: `${usagePct}%`,
                  backgroundColor: usagePct >= 90 ? colors.danger : colors.primary,
                },
              ]}
            />
          </View>
        </View>

        <View style={styles.switchRow}>
          <View style={styles.switchLabelWrap}>
            <Text style={styles.label}>Allow Group Auto-Replies</Text>
            <Text style={styles.hint}>Blocked by default for safety</Text>
          </View>
          <Switch
            value={guardrails.allowGroupAutoReply}
            onValueChange={(v) => void updateGuardrails({ allowGroupAutoReply: v })}
            trackColor={{ true: colors.warning, false: colors.surfaceInput }}
          />
        </View>

        <View style={styles.row3}>
          <View style={styles.col}>
            <Text style={styles.fieldLabel}>Max / min</Text>
            <TextInput
              style={styles.input}
              value={maxPerMin}
              onChangeText={setMaxPerMin}
              keyboardType="numeric"
            />
          </View>
          <View style={styles.col}>
            <Text style={styles.fieldLabel}>Min delay ms</Text>
            <TextInput
              style={styles.input}
              value={minDelay}
              onChangeText={setMinDelay}
              keyboardType="numeric"
            />
          </View>
          <View style={styles.col}>
            <Text style={styles.fieldLabel}>Max delay ms</Text>
            <TextInput
              style={styles.input}
              value={maxDelay}
              onChangeText={setMaxDelay}
              keyboardType="numeric"
            />
          </View>
        </View>

        <Pressable style={styles.primaryBtn} onPress={saveGuardrailNumbers}>
          <Text style={styles.primaryBtnText}>Save Guardrails</Text>
        </Pressable>

        <Text style={[styles.fieldLabel, { marginTop: 8 }]}>Contact Filter Mode</Text>
        <View style={styles.segmentRow}>
          {(['off', 'whitelist', 'blacklist'] as ListMode[]).map((mode) => (
            <Pressable
              key={mode}
              style={[
                styles.segmentBtn,
                guardrails.listMode === mode && styles.segmentBtnActive,
              ]}
              onPress={() => void updateGuardrails({ listMode: mode })}
            >
              <Text
                style={[
                  styles.segmentText,
                  guardrails.listMode === mode && styles.segmentTextActive,
                ]}
              >
                {mode.toUpperCase()}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Whitelist / Blacklist */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Whitelist &amp; Blacklist Rules</Text>
        <TextInput
          style={styles.input}
          value={newRuleName}
          onChangeText={setNewRuleName}
          placeholder="Display name (e.g. Mom)"
          placeholderTextColor={colors.textDim}
        />
        <TextInput
          style={styles.input}
          value={newRuleJid}
          onChangeText={setNewRuleJid}
          placeholder="Phone or JID (e.g. 919876543210)"
          placeholderTextColor={colors.textDim}
          autoCapitalize="none"
        />
        <View style={styles.segmentRow}>
          {(['whitelist', 'blacklist'] as SafetyRuleType[]).map((t) => (
            <Pressable
              key={t}
              style={[styles.segmentBtn, newRuleType === t && styles.segmentBtnActive]}
              onPress={() => setNewRuleType(t)}
            >
              <Text style={[styles.segmentText, newRuleType === t && styles.segmentTextActive]}>
                {t.toUpperCase()}
              </Text>
            </Pressable>
          ))}
        </View>
        <Pressable style={styles.primaryBtn} onPress={() => void addRule()}>
          <Text style={styles.primaryBtnText}>Add Contact Rule</Text>
        </Pressable>

        {safetyRules.map((rule) => (
          <View key={rule.id} style={styles.ruleRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>{rule.displayName}</Text>
              <Text style={styles.hint}>{rule.jid}</Text>
            </View>
            <View
              style={[
                styles.ruleTag,
                rule.ruleType === 'whitelist' ? styles.ruleWhite : styles.ruleBlack,
              ]}
            >
              <Text
                style={{
                  color: rule.ruleType === 'whitelist' ? colors.primary : colors.danger,
                  fontSize: 10,
                  fontWeight: '700',
                }}
              >
                {rule.ruleType.toUpperCase()}
              </Text>
            </View>
            <Pressable onPress={() => void removeRule(rule.id)} hitSlop={8}>
              <Ionicons name="close-circle-outline" size={22} color={colors.textMuted} />
            </Pressable>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 14, gap: 14, paddingBottom: 32 },
  headerTitle: { color: colors.text, fontSize: 19, fontWeight: '700', marginBottom: 2 },
  card: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: 14,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionTitle: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  switchLabelWrap: { flex: 1 },
  label: { color: colors.text, fontSize: 14, fontWeight: '600' },
  hint: { color: colors.textMuted, fontSize: 12 },
  fieldLabel: { color: colors.textMuted, fontSize: 12 },
  input: {
    backgroundColor: colors.surfaceInput,
    color: colors.text,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  row3: { flexDirection: 'row', gap: 8 },
  col: { flex: 1, gap: 4 },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  primaryBtnText: { color: colors.white, fontWeight: '700', fontSize: 13 },
  rateBox: {
    backgroundColor: colors.surface,
    padding: 10,
    borderRadius: 10,
    gap: 6,
  },
  rateTop: { flexDirection: 'row', justifyContent: 'space-between' },
  rateVal: { color: colors.text, fontWeight: '700', fontSize: 13 },
  barTrack: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceInput, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  segmentRow: { flexDirection: 'row', gap: 8 },
  segmentBtn: {
    flex: 1,
    backgroundColor: colors.surfaceInput,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  segmentBtnActive: { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primary },
  segmentText: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  segmentTextActive: { color: colors.primary },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
  },
  ruleTag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  ruleWhite: { backgroundColor: colors.primarySoft },
  ruleBlack: { backgroundColor: colors.dangerSoft },
});
