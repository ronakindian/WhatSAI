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
import { BlurView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GlassBackdrop } from '../components/GlassBackdrop';
import { GlassCard } from '../components/GlassCard';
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
  const insets = useSafeAreaInsets();
  const tabClearance = Math.max(insets.bottom, 10) + 96;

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
      Alert.alert('Update failed', err instanceof Error ? err.message : 'Try again.');
    }
  };

  const updateGuardrails = async (patch: Partial<GuardrailSettings>) => {
    try {
      await apiClient.updateGuardrails(patch);
      await onRefresh();
    } catch (err) {
      Alert.alert('Update failed', err instanceof Error ? err.message : 'Try again.');
    }
  };

  const addRule = async () => {
    if (!newRuleName.trim() || !newRuleJid.trim()) {
      Alert.alert('Missing details', 'Enter a name and phone number.');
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
      Alert.alert('Rule error', err instanceof Error ? err.message : 'Could not add rule.');
    }
  };

  const removeRule = async (id: string) => {
    try {
      await apiClient.deleteSafetyRule(id);
      await onRefresh();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not remove rule.');
    }
  };

  const usagePct =
    rateLimit.maxPerMinute > 0
      ? Math.min(100, Math.round((rateLimit.sentLastMinute / rateLimit.maxPerMinute) * 100))
      : 0;

  return (
    <GlassBackdrop>
      <View style={styles.header}>
        <BlurView intensity={32} tint="dark" style={StyleSheet.absoluteFill} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.headerTint]} />
        <Text style={styles.title}>Safety</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: tabClearance }}>
        <GlassCard>
          <Text style={styles.sectionTitle}>Busy mode</Text>

          <View style={styles.switchRow}>
            <View style={styles.switchLabelWrap}>
              <Text style={styles.label}>Auto-reply</Text>
              <Text style={styles.hint}>Reply naturally when you’re busy</Text>
            </View>
            <Switch
              value={busyMode.enabled}
              onValueChange={(v) => void updateBusy({ enabled: v })}
              trackColor={{ true: colors.primary, false: colors.surfaceInput }}
              thumbColor={colors.white}
            />
          </View>

          <View style={styles.switchRow}>
            <View style={styles.switchLabelWrap}>
              <Text style={styles.label}>Approve before sending</Text>
              <Text style={styles.hint}>Review drafts inside Assistant</Text>
            </View>
            <Switch
              value={busyMode.draftAndApprove}
              onValueChange={(v) => void updateBusy({ draftAndApprove: v })}
              trackColor={{ true: colors.primary, false: colors.surfaceInput }}
              thumbColor={colors.white}
            />
          </View>

          <TextInput
            style={styles.input}
            value={reason}
            onChangeText={setReason}
            placeholder="Busy reason (e.g. In a meeting until 5pm)"
            placeholderTextColor={colors.textDim}
          />

          <View style={styles.inlineRow}>
            <View style={styles.col}>
              <Text style={styles.fieldLabel}>Cooldown (min)</Text>
              <TextInput
                style={styles.input}
                value={cooldown}
                onChangeText={setCooldown}
                keyboardType="numeric"
              />
            </View>
            <Pressable
              style={styles.inlineSave}
              onPress={() =>
                void updateBusy({
                  reason: reason.trim(),
                  cooldownMinutes: Math.max(0, Number.parseInt(cooldown, 10) || 0),
                })
              }
            >
              <Text style={styles.primaryBtnText}>Save</Text>
            </Pressable>
          </View>
        </GlassCard>

        <GlassCard>
          <Text style={styles.sectionTitle}>Limits</Text>

          <View style={styles.rateBox}>
            <View style={styles.rateTop}>
              <Text style={styles.hint}>Last 60s</Text>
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
                    backgroundColor: usagePct >= 90 ? colors.danger : colors.primaryBright,
                  },
                ]}
              />
            </View>
          </View>

          <View style={styles.switchRow}>
            <View style={styles.switchLabelWrap}>
              <Text style={styles.label}>Group auto-replies</Text>
              <Text style={styles.hint}>Off by default</Text>
            </View>
            <Switch
              value={guardrails.allowGroupAutoReply}
              onValueChange={(v) => void updateGuardrails({ allowGroupAutoReply: v })}
              trackColor={{ true: colors.warning, false: colors.surfaceInput }}
              thumbColor={colors.white}
            />
          </View>

          <View style={styles.row3}>
            <View style={styles.col}>
              <Text style={styles.fieldLabel}>Max/min</Text>
              <TextInput
                style={styles.input}
                value={maxPerMin}
                onChangeText={setMaxPerMin}
                keyboardType="numeric"
              />
            </View>
            <View style={styles.col}>
              <Text style={styles.fieldLabel}>Min ms</Text>
              <TextInput
                style={styles.input}
                value={minDelay}
                onChangeText={setMinDelay}
                keyboardType="numeric"
              />
            </View>
            <View style={styles.col}>
              <Text style={styles.fieldLabel}>Max ms</Text>
              <TextInput
                style={styles.input}
                value={maxDelay}
                onChangeText={setMaxDelay}
                keyboardType="numeric"
              />
            </View>
          </View>

          <Pressable
            style={styles.primaryBtn}
            onPress={() =>
              void updateGuardrails({
                maxMessagesPerMinute: Math.max(1, Number.parseInt(maxPerMin, 10) || 10),
                minDelayMs: Math.max(0, Number.parseInt(minDelay, 10) || 2000),
                maxDelayMs: Math.max(0, Number.parseInt(maxDelay, 10) || 6000),
              })
            }
          >
            <Text style={styles.primaryBtnText}>Save limits</Text>
          </Pressable>

          <View style={styles.segmentRow}>
            {(['off', 'whitelist', 'blacklist'] as ListMode[]).map((mode) => (
              <Pressable
                key={mode}
                style={[styles.segmentBtn, guardrails.listMode === mode && styles.segmentBtnActive]}
                onPress={() => void updateGuardrails({ listMode: mode })}
              >
                <Text
                  style={[
                    styles.segmentText,
                    guardrails.listMode === mode && styles.segmentTextActive,
                  ]}
                >
                  {mode[0]!.toUpperCase() + mode.slice(1)}
                </Text>
              </Pressable>
            ))}
          </View>
        </GlassCard>

        <GlassCard>
          <Text style={styles.sectionTitle}>Contacts</Text>
          <TextInput
            style={styles.input}
            value={newRuleName}
            onChangeText={setNewRuleName}
            placeholder="Name"
            placeholderTextColor={colors.textDim}
          />
          <TextInput
            style={styles.input}
            value={newRuleJid}
            onChangeText={setNewRuleJid}
            placeholder="Phone or JID"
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
                  {t === 'whitelist' ? 'Allow' : 'Block'}
                </Text>
              </Pressable>
            ))}
          </View>
          <Pressable style={styles.primaryBtn} onPress={() => void addRule()}>
            <Text style={styles.primaryBtnText}>Add rule</Text>
          </Pressable>

          {safetyRules.map((rule) => (
            <View key={rule.id} style={styles.ruleRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>{rule.displayName}</Text>
                <Text style={styles.hint} selectable>
                  {rule.jid}
                </Text>
              </View>
              <View
                style={[
                  styles.ruleTag,
                  rule.ruleType === 'whitelist' ? styles.ruleWhite : styles.ruleBlack,
                ]}
              >
                <Text
                  style={{
                    color: rule.ruleType === 'whitelist' ? colors.primaryBright : colors.danger,
                    fontSize: 10,
                    fontWeight: '700',
                  }}
                >
                  {rule.ruleType === 'whitelist' ? 'ALLOW' : 'BLOCK'}
                </Text>
              </View>
              <Pressable onPress={() => void removeRule(rule.id)} hitSlop={8}>
                <Ionicons name="close-circle-outline" size={20} color={colors.textMuted} />
              </Pressable>
            </View>
          ))}
        </GlassCard>
      </ScrollView>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  header: {
    overflow: 'hidden',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  headerTint: { backgroundColor: 'rgba(14, 26, 38, 0.55)' },
  title: { color: colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.2 },
  sectionTitle: { color: colors.primaryBright, fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  switchLabelWrap: { flex: 1 },
  label: { color: colors.text, fontSize: 14, fontWeight: '600' },
  hint: { color: colors.textMuted, fontSize: 12 },
  fieldLabel: { color: colors.textMuted, fontSize: 11, marginBottom: 4 },
  input: {
    backgroundColor: colors.surfaceInput,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 9,
    fontSize: 14,
  },
  inlineRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  inlineSave: {
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingHorizontal: 20,
    paddingVertical: 11,
    alignItems: 'center',
  },
  row3: { flexDirection: 'row', gap: 8 },
  col: { flex: 1 },
  primaryBtn: {
    backgroundColor: colors.primary,
    borderRadius: 999,
    paddingVertical: 11,
    alignItems: 'center',
  },
  primaryBtnText: { color: colors.white, fontWeight: '700', fontSize: 13 },
  rateBox: {
    backgroundColor: colors.glassHighlight,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 11,
    borderRadius: 14,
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
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 8,
    borderRadius: 999,
    alignItems: 'center',
  },
  segmentBtnActive: { backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder },
  segmentText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  segmentTextActive: { color: colors.primaryBright },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: 10,
  },
  ruleTag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  ruleWhite: { backgroundColor: colors.primarySoft },
  ruleBlack: { backgroundColor: colors.dangerSoft },
});
