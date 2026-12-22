import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { BlurView } from 'expo-blur';
import * as Clipboard from 'expo-clipboard';
import { File } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BrandLogo } from '../components/BrandLogo';
import { DraftCard } from '../components/DraftCard';
import { GlassBackdrop } from '../components/GlassBackdrop';
import { MessageBubble } from '../components/MessageBubble';
import { StatusBadge } from '../components/StatusBadge';
import { apiClient } from '../services/api';
import { useTheme } from '../theme/ThemeContext';
import type { AssistantTurn, PairingStatus, PendingApproval } from '../types/api';

const QUICK_PROMPTS = [
  'Latest messages today',
  'Search chats',
  'Who created you?',
];

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface Props {
  pairingStatus: PairingStatus;
  socketConnected: boolean;
  turns: AssistantTurn[];
  pendingApprovals: PendingApproval[];
  onTurnsChange: (turns: AssistantTurn[]) => void;
  onRefreshApprovals: () => Promise<void>;
  onRefreshAll: () => Promise<void>;
}

export function AssistantScreen({
  pairingStatus,
  socketConnected,
  turns,
  pendingApprovals,
  onTurnsChange,
  onRefreshApprovals,
  onRefreshAll,
}: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const tabClearance = Math.max(insets.bottom, 10) + 74;

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const listRef = useRef<FlatList<AssistantTurn>>(null);
  const pulse = useRef(new Animated.Value(1)).current;
  const recorder = useAudioRecorder(RecordingPresets.LOW_QUALITY);

  useEffect(() => {
    if (!isRecording) {
      setRecordingSeconds(0);
      pulse.setValue(1);
      return;
    }
    const timer = setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.35, duration: 550, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 550, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => {
      clearInterval(timer);
      loop.stop();
    };
  }, [isRecording, pulse]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending || isRecording) return;

    setSending(true);
    setInput('');
    const optimisticUser: AssistantTurn = {
      id: `local_${Date.now()}`,
      role: 'user',
      content: text,
      toolCalls: [],
      createdAt: new Date().toISOString(),
    };
    const nextTurns = [...turns, optimisticUser];
    onTurnsChange(nextTurns);

    try {
      const response = await apiClient.sendAssistantMessage({ message: text });
      onTurnsChange([
        ...nextTurns,
        {
          id: response.turnId,
          role: 'assistant',
          content: response.reply,
          toolCalls: response.toolCalls,
          createdAt: new Date().toISOString(),
        },
      ]);
      await onRefreshAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach server.';
      onTurnsChange([
        ...nextTurns,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: `Couldn’t send request: ${msg}`,
          toolCalls: [],
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  const handlePaste = async () => {
    const text = await Clipboard.getStringAsync();
    if (text) setInput((prev) => (prev ? `${prev}${text}` : text));
  };

  const startVoiceRecording = async () => {
    if (sending || isRecording) return;
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Microphone needed', 'Allow microphone access for voice commands.');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setIsRecording(true);
    } catch (err) {
      Alert.alert(
        'Recording failed',
        err instanceof Error ? err.message : 'Could not start recording.',
      );
    }
  };

  const cancelVoiceRecording = async () => {
    try {
      setIsRecording(false);
      await recorder.stop();
    } catch {
      // ignore cancel errors
    }
  };

  const stopAndSendVoice = async () => {
    if (!isRecording || sending) return;
    setIsRecording(false);
    setSending(true);

    const placeholderUser: AssistantTurn = {
      id: `voice_local_${Date.now()}`,
      role: 'user',
      content: 'Listening…',
      toolCalls: [],
      createdAt: new Date().toISOString(),
    };
    onTurnsChange([...turns, placeholderUser]);

    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new Error('No audio recorded.');
      const audioBase64 = await new File(uri).base64();
      if (!audioBase64 || audioBase64.length < 16) {
        throw new Error('Recording was too short. Try again.');
      }

      const response = await apiClient.sendAssistantVoice({
        audioBase64,
        mimeType: 'audio/m4a',
      });

      onTurnsChange([
        ...turns,
        { ...placeholderUser, content: response.transcript },
        {
          id: response.turnId,
          role: 'assistant',
          content: response.reply,
          toolCalls: response.toolCalls,
          createdAt: new Date().toISOString(),
        },
      ]);
      await onRefreshAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Voice command failed.';
      onTurnsChange([
        ...turns,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: `Voice error: ${msg}`,
          toolCalls: [],
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  const handleClear = () => {
    Alert.alert('Clear chat?', 'Removes assistant history from the server.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiClient.clearAssistantHistory();
            onTurnsChange([]);
          } catch (err) {
            Alert.alert('Error', err instanceof Error ? err.message : 'Could not clear history.');
          }
        },
      },
    ]);
  };

  const handleApprove = async (id: string, editedText: string) => {
    try {
      await apiClient.approveDraft(id, { text: editedText });
      await onRefreshApprovals();
    } catch (err) {
      Alert.alert('Send blocked', err instanceof Error ? err.message : 'Could not send draft.');
    }
  };

  const handleReject = async (id: string) => {
    try {
      await apiClient.rejectDraft(id);
      await onRefreshApprovals();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not skip draft.');
    }
  };

  return (
    <GlassBackdrop>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={10}
      >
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
            <View style={styles.headerLeft}>
              <BrandLogo size={28} />
              <Text style={[styles.title, { color: colors.text }]}>WhatSAI</Text>
              <StatusBadge state={pairingStatus.state} socketConnected={socketConnected} compact />
            </View>
            {turns.length > 0 ? (
              <Pressable
                style={[
                  styles.iconPill,
                  { backgroundColor: colors.glassHighlight, borderColor: colors.border },
                ]}
                onPress={handleClear}
                hitSlop={8}
              >
                <Ionicons name="trash-outline" size={17} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
        </View>

        {pendingApprovals.length > 0 && (
          <View style={styles.approvalsWrap}>
            <ScrollView contentContainerStyle={styles.approvalsContent}>
              {pendingApprovals.map((approval) => (
                <DraftCard
                  key={approval.id}
                  approval={approval}
                  onApprove={handleApprove}
                  onReject={handleReject}
                />
              ))}
            </ScrollView>
          </View>
        )}

        <FlatList
          ref={listRef}
          data={turns}
          keyExtractor={(item) => item.id}
          renderItem={({ item }) => <MessageBubble turn={item} />}
          contentContainerStyle={styles.listContent}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          ListEmptyComponent={
            <View style={styles.empty}>
              <BrandLogo size={96} withTile float />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                Ask WhatSAI anything
              </Text>
              <Text style={[styles.emptySubtitle, { color: colors.textMuted }]}>
                Read chats, send or schedule messages, or tap the mic to speak.
              </Text>
              <View style={styles.promptRow}>
                {QUICK_PROMPTS.map((prompt) => (
                  <Pressable
                    key={prompt}
                    style={[
                      styles.promptChip,
                      {
                        backgroundColor: colors.surfaceElevated,
                        borderColor: colors.borderStrong,
                      },
                    ]}
                    onPress={() => void sendMessage(prompt)}
                  >
                    <Text style={[styles.promptText, { color: colors.primaryBright }]}>
                      {prompt}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          }
        />

        <View style={[styles.composerWrap, { marginBottom: tabClearance }]}>
          <View style={[styles.composerShell, { borderColor: colors.borderStrong }]}>
            <BlurView
              intensity={42}
              tint={isDark ? 'dark' : 'light'}
              style={StyleSheet.absoluteFill}
            />
            <View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: colors.composerTint }]}
            />

            {isRecording ? (
              <View style={styles.recordingRow}>
                <Pressable
                  style={[styles.cancelVoiceBtn, { backgroundColor: colors.dangerSoft }]}
                  onPress={() => void cancelVoiceRecording()}
                >
                  <Ionicons name="close" size={18} color={colors.danger} />
                </Pressable>
                <View style={styles.recordingStatus}>
                  <Animated.View
                    style={[
                      styles.recDot,
                      { backgroundColor: colors.danger, opacity: pulse },
                    ]}
                  />
                  <Text style={[styles.recordingText, { color: colors.text }]}>
                    Recording {formatDuration(recordingSeconds)}
                  </Text>
                </View>
                <Pressable
                  style={[styles.stopSendBtn, { backgroundColor: colors.primaryBright }]}
                  onPress={() => void stopAndSendVoice()}
                >
                  <Ionicons name="arrow-up" size={18} color={colors.white} />
                </Pressable>
              </View>
            ) : (
              <View style={styles.inputRow}>
                <Pressable style={styles.pasteBtn} onPress={() => void handlePaste()} hitSlop={6}>
                  <Ionicons name="clipboard-outline" size={18} color={colors.textMuted} />
                </Pressable>
                <TextInput
                  style={[styles.textInput, { color: colors.text }]}
                  value={input}
                  onChangeText={setInput}
                  placeholder="Message WhatSAI…"
                  placeholderTextColor={colors.textDim}
                  multiline
                  maxLength={2000}
                />
                {input.trim().length > 0 || sending ? (
                  <Pressable
                    style={[
                      styles.actionBtn,
                      {
                        backgroundColor:
                          !input.trim() || sending ? colors.surfaceInput : colors.primaryBright,
                      },
                    ]}
                    onPress={() => void sendMessage()}
                    disabled={!input.trim() || sending}
                  >
                    {sending ? (
                      <ActivityIndicator size="small" color={colors.white} />
                    ) : (
                      <Ionicons name="arrow-up" size={19} color={colors.white} />
                    )}
                  </Pressable>
                ) : (
                  <Pressable
                    style={[styles.actionBtn, { backgroundColor: colors.primary }]}
                    onPress={() => void startVoiceRecording()}
                  >
                    <Ionicons name="mic" size={19} color={colors.white} />
                  </Pressable>
                )}
              </View>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { overflow: 'hidden', borderBottomWidth: 1 },
  headerRow: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 },
  title: { fontSize: 19, fontWeight: '700', letterSpacing: -0.2 },
  iconPill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  approvalsWrap: { maxHeight: 220, paddingHorizontal: 14 },
  approvalsContent: { paddingTop: 10, gap: 10 },
  listContent: { paddingVertical: 12, flexGrow: 1 },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
    gap: 12,
  },
  emptyTitle: { fontSize: 20, fontWeight: '700', letterSpacing: -0.3, textAlign: 'center', marginTop: 6 },
  emptySubtitle: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  promptRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8 },
  promptChip: { borderWidth: 1, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999 },
  promptText: { fontSize: 12, fontWeight: '600' },
  composerWrap: { paddingHorizontal: 14, paddingTop: 6 },
  composerShell: { borderRadius: 28, overflow: 'hidden', borderWidth: 1 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', paddingLeft: 8, paddingRight: 6, paddingVertical: 6, gap: 6 },
  pasteBtn: { width: 34, height: 38, alignItems: 'center', justifyContent: 'center' },
  textInput: { flex: 1, fontSize: 15, paddingHorizontal: 4, paddingVertical: 8, maxHeight: 110 },
  actionBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  recordingRow: { flexDirection: 'row', alignItems: 'center', padding: 6, gap: 10 },
  cancelVoiceBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  recordingStatus: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  recDot: { width: 9, height: 9, borderRadius: 5 },
  recordingText: { fontSize: 14, fontWeight: '600' },
  stopSendBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
