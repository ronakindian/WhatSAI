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
import type { ThemeMode } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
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
  const { colors, isDark, mode, setMode } = useTheme();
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
        <Text style={[styles.title, { color: colors.text }]}>Safety</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: tabClearance }}>
        <GlassCard delay={0}>
          <Text style={[styles.sectionTitle, { color: colors.primaryBright }]}>Appearance</Text>
          <View style={styles.segmentRow}>
            {(['dark', 'light'] as ThemeMode[]).map((t) => {
              const active = mode === t;
              return (
                <Pressable
                  key={t}
                  style={[
                    styles.themeBtn,
                    {
                      backgroundColor: active ? colors.primarySoft : colors.surfaceInput,
                      borderColor: active ? colors.primaryBorder : colors.border,
                    },
                  ]}
                  onPress={() => setMode(t)}
                >
                  <Ionicons
                    name={t === 'dark' ? 'moon' : 'sunny'}
                    size={15}
                    color={active ? colors.primaryBright : colors.textMuted}
                  />
                  <Text
                    style={[
                      styles.segmentText,
                      { color: active ? colors.primaryBright : colors.textMuted },
                    ]}
                  >
                    {t === 'dark' ? 'Dark' : 'Light'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </GlassCard>

        <GlassCard delay={50}>
          <Text style={[styles.sectionTitle, { color: colors.primaryBright }]}>Busy mode</Text>

          <View style={styles.switchRow}>
            <View style={styles.switchLabelWrap}>
              <Text style={[styles.label, { color: colors.text }]}>Auto-reply</Text>
              <Text style={[styles.hint, { color: colors.textMuted }]}>
                Reply naturally when you’re busy
              </Text>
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
              <Text style={[styles.label, { color: colors.text }]}>Approve before sending</Text>
              <Text style={[styles.hint, { color: colors.textMuted }]}>
                Review drafts inside AI tab
              </Text>
            </View>
            <Switch
              value={busyMode.draftAndApprove}
              onValueChange={(v) => void updateBusy({ draftAndApprove: v })}
              trackColor={{ true: colors.primary, false: colors.surfaceInput }}
              thumbColor={colors.white}
            />
          </View>

          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.surfaceInput,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={reason}
            onChangeText={setReason}
            placeholder="Busy reason (e.g. In a meeting until 5pm)"
            placeholderTextColor={colors.textDim}
          />

          <View style={styles.inlineRow}>
            <View style={styles.col}>
              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Cooldown (min)</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surfaceInput,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
                value={cooldown}
                onChangeText={setCooldown}
                keyboardType="numeric"
              />
            </View>
            <Pressable
              style={[styles.inlineSave, { backgroundColor: colors.primary }]}
              onPress={() =>
                void updateBusy({
                  reason: reason.trim(),
                  cooldownMinutes: Math.max(0, Number.parseInt(cooldown, 10) || 0),
                })
              }
            >
              <Text style={[styles.primaryBtnText, { color: colors.white }]}>Save</Text>
            </Pressable>
          </View>
        </GlassCard>

        <GlassCard delay={100}>
          <Text style={[styles.sectionTitle, { color: colors.primaryBright }]}>Limits</Text>

          <View
            style={[
              styles.rateBox,
              { backgroundColor: colors.glassHighlight, borderColor: colors.border },
            ]}
          >
            <View style={styles.rateTop}>
              <Text style={[styles.hint, { color: colors.textMuted }]}>Last 60s</Text>
              <Text style={[styles.rateVal, { color: colors.text }]}>
                {rateLimit.sentLastMinute} / {rateLimit.maxPerMinute}
              </Text>
            </View>
            <View style={[styles.barTrack, { backgroundColor: colors.surfaceInput }]}>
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
              <Text style={[styles.label, { color: colors.text }]}>Group auto-replies</Text>
              <Text style={[styles.hint, { color: colors.textMuted }]}>Off by default</Text>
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
              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Max/min</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surfaceInput,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
                value={maxPerMin}
                onChangeText={setMaxPerMin}
                keyboardType="numeric"
              />
            </View>
            <View style={styles.col}>
              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Min ms</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surfaceInput,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
                value={minDelay}
                onChangeText={setMinDelay}
                keyboardType="numeric"
              />
            </View>
            <View style={styles.col}>
              <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>Max ms</Text>
              <TextInput
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.surfaceInput,
                    borderColor: colors.border,
                    color: colors.text,
                  },
                ]}
                value={maxDelay}
                onChangeText={setMaxDelay}
                keyboardType="numeric"
              />
            </View>
          </View>

          <Pressable
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
            onPress={() =>
              void updateGuardrails({
                maxMessagesPerMinute: Math.max(1, Number.parseInt(maxPerMin, 10) || 10),
                minDelayMs: Math.max(0, Number.parseInt(minDelay, 10) || 2000),
                maxDelayMs: Math.max(0, Number.parseInt(maxDelay, 10) || 6000),
              })
            }
          >
            <Text style={[styles.primaryBtnText, { color: colors.white }]}>Save limits</Text>
          </Pressable>

          <View style={styles.segmentRow}>
            {(['off', 'whitelist', 'blacklist'] as ListMode[]).map((m) => {
              const active = guardrails.listMode === m;
              return (
                <Pressable
                  key={m}
                  style={[
                    styles.segmentBtn,
                    {
                      backgroundColor: active ? colors.primarySoft : colors.surfaceInput,
                      borderColor: active ? colors.primaryBorder : colors.border,
                    },
                  ]}
                  onPress={() => void updateGuardrails({ listMode: m })}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      { color: active ? colors.primaryBright : colors.textMuted },
                    ]}
                  >
                    {m[0]!.toUpperCase() + m.slice(1)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </GlassCard>

        <GlassCard delay={150}>
          <Text style={[styles.sectionTitle, { color: colors.primaryBright }]}>Contacts</Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.surfaceInput,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={newRuleName}
            onChangeText={setNewRuleName}
            placeholder="Name"
            placeholderTextColor={colors.textDim}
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
            value={newRuleJid}
            onChangeText={setNewRuleJid}
            placeholder="Phone or JID"
            placeholderTextColor={colors.textDim}
            autoCapitalize="none"
          />
          <View style={styles.segmentRow}>
            {(['whitelist', 'blacklist'] as SafetyRuleType[]).map((t) => {
              const active = newRuleType === t;
              return (
                <Pressable
                  key={t}
                  style={[
                    styles.segmentBtn,
                    {
                      backgroundColor: active ? colors.primarySoft : colors.surfaceInput,
                      borderColor: active ? colors.primaryBorder : colors.border,
                    },
                  ]}
                  onPress={() => setNewRuleType(t)}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      { color: active ? colors.primaryBright : colors.textMuted },
                    ]}
                  >
                    {t === 'whitelist' ? 'Allow' : 'Block'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Pressable
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
            onPress={() => void addRule()}
          >
            <Text style={[styles.primaryBtnText, { color: colors.white }]}>Add rule</Text>
          </Pressable>

          {safetyRules.map((rule) => (
            <View
              key={rule.id}
              style={[styles.ruleRow, { borderTopColor: colors.border }]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.label, { color: colors.text }]}>{rule.displayName}</Text>
                <Text style={[styles.hint, { color: colors.textMuted }]} selectable>
                  {rule.jid}
                </Text>
              </View>
              <View
                style={[
                  styles.ruleTag,
                  {
                    backgroundColor:
                      rule.ruleType === 'whitelist' ? colors.primarySoft : colors.dangerSoft,
                  },
                ]}
              >
                <Text
                  style={{
                    color:
                      rule.ruleType === 'whitelist' ? colors.primaryBright : colors.danger,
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

        <Text style={[styles.credit, { color: colors.textDim }]}>
          WhatSAI · Created by Pratham Rathod
        </Text>
      </ScrollView>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  header: { overflow: 'hidden', borderBottomWidth: 1, paddingHorizontal: 16, paddingVertical: 13 },
  title: { fontSize: 19, fontWeight: '700', letterSpacing: -0.2 },
  sectionTitle: { fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  switchLabelWrap: { flex: 1 },
  label: { fontSize: 14, fontWeight: '600' },
  hint: { fontSize: 12 },
  fieldLabel: { fontSize: 11, marginBottom: 4 },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 13, paddingVertical: 9, fontSize: 14 },
  inlineRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  inlineSave: { borderRadius: 14, paddingHorizontal: 20, paddingVertical: 11, alignItems: 'center' },
  row3: { flexDirection: 'row', gap: 8 },
  col: { flex: 1 },
  primaryBtn: { borderRadius: 999, paddingVertical: 11, alignItems: 'center' },
  primaryBtnText: { fontWeight: '700', fontSize: 13 },
  rateBox: { borderWidth: 1, padding: 11, borderRadius: 14, gap: 6 },
  rateTop: { flexDirection: 'row', justifyContent: 'space-between' },
  rateVal: { fontWeight: '700', fontSize: 13 },
  barTrack: { height: 6, borderRadius: 3, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3 },
  segmentRow: { flexDirection: 'row', gap: 8 },
  themeBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    borderWidth: 1,
    paddingVertical: 10,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtn: { flex: 1, borderWidth: 1, paddingVertical: 8, borderRadius: 999, alignItems: 'center' },
  segmentText: { fontSize: 12, fontWeight: '600' },
  ruleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  ruleTag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  credit: { textAlign: 'center', fontSize: 11, marginTop: 4 },
});
