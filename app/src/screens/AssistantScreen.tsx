import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import * as Clipboard from 'expo-clipboard';
import { File } from 'expo-file-system';
import { BrandLogo } from '../components/BrandLogo';
import { DraftCard } from '../components/DraftCard';
import { MessageBubble } from '../components/MessageBubble';
import { StatusBadge } from '../components/StatusBadge';
import { apiClient } from '../services/api';
import { colors } from '../theme/colors';
import type { AssistantTurn, PairingStatus, PendingApproval } from '../types/api';

const QUICK_PROMPTS = [
  'What are the latest messages today?',
  'Search chats',
  'Turn on busy mode reason In a meeting',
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
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const listRef = useRef<FlatList<AssistantTurn>>(null);
  const recorder = useAudioRecorder(RecordingPresets.LOW_QUALITY);

  useEffect(() => {
    if (!isRecording) {
      setRecordingSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isRecording]);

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
      const msg = err instanceof Error ? err.message : 'Failed to reach WhatSAI server.';
      onTurnsChange([
        ...nextTurns,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          content: `Error: ${msg}`,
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
    if (text) {
      setInput((prev) => (prev ? `${prev}${text}` : text));
    }
  };

  const startVoiceRecording = async () => {
    if (sending || isRecording) return;
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Microphone Permission Needed',
          'Allow microphone access to use voice commands.',
        );
        return;
      }

      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setIsRecording(true);
    } catch (err) {
      Alert.alert(
        'Recording Error',
        err instanceof Error ? err.message : 'Could not start voice recording.',
      );
    }
  };

  const cancelVoiceRecording = async () => {
    try {
      setIsRecording(false);
      await recorder.stop();
    } catch {
      // ignore stop errors on cancel
    }
  };

  const stopAndSendVoice = async () => {
    if (!isRecording || sending) return;
    setIsRecording(false);
    setSending(true);

    const placeholderId = `voice_local_${Date.now()}`;
    const placeholderUser: AssistantTurn = {
      id: placeholderId,
      role: 'user',
      content: '🎤 Transcribing voice command…',
      toolCalls: [],
      createdAt: new Date().toISOString(),
    };
    const withPlaceholder = [...turns, placeholderUser];
    onTurnsChange(withPlaceholder);

    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) {
        throw new Error('No audio recording was saved.');
      }

      const audioFile = new File(uri);
      const audioBase64 = await audioFile.base64();
      if (!audioBase64 || audioBase64.length < 16) {
        throw new Error('Recording was too short. Please hold/speak for a moment and try again.');
      }

      const response = await apiClient.sendAssistantVoice({
        audioBase64,
        mimeType: 'audio/m4a',
      });

      const updatedUser: AssistantTurn = {
        ...placeholderUser,
        content: `🎤 ${response.transcript}`,
      };
      onTurnsChange([
        ...turns,
        updatedUser,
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
          content: `Voice Error: ${msg}`,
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
    Alert.alert('Clear chat history?', 'This clears your WhatSAI command history on the server.', [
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
      Alert.alert('Send Blocked', err instanceof Error ? err.message : 'Could not send draft.');
    }
  };

  const handleReject = async (id: string) => {
    try {
      await apiClient.rejectDraft(id);
      await onRefreshApprovals();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Could not reject draft.');
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <BrandLogo size={28} />
          <Text style={styles.title}>WhatSAI</Text>
          <StatusBadge state={pairingStatus.state} socketConnected={socketConnected} compact />
        </View>
        <Pressable onPress={handleClear} hitSlop={10}>
          <Ionicons name="trash-outline" size={20} color={colors.textMuted} />
        </Pressable>
      </View>

      {pendingApprovals.length > 0 && (
        <View style={styles.approvalsWrap}>
          <ScrollView style={styles.approvalsScroll} contentContainerStyle={styles.approvalsContent}>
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
            <BrandLogo size={96} withTile />
            <Text style={styles.emptyTitle}>WhatSAI Command Center</Text>
            <Text style={styles.emptySubtitle}>
              Type, paste, or tap the mic to search chats, read messages, send with human typing delays, schedule texts, or toggle busy mode.
            </Text>
            <View style={styles.promptRow}>
              {QUICK_PROMPTS.map((prompt) => (
                <Pressable
                  key={prompt}
                  style={styles.promptChip}
                  onPress={() => void sendMessage(prompt)}
                >
                  <Text style={styles.promptText}>{prompt}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        }
      />

      {isRecording ? (
        <View style={styles.recordingBar}>
          <Pressable
            style={styles.cancelVoiceBtn}
            onPress={() => void cancelVoiceRecording()}
          >
            <Ionicons name="close" size={20} color={colors.danger} />
          </Pressable>
          <View style={styles.recordingStatus}>
            <View style={styles.recDot} />
            <Text style={styles.recordingText}>
              Listening… {formatDuration(recordingSeconds)}
            </Text>
          </View>
          <Pressable
            style={styles.stopSendBtn}
            onPress={() => void stopAndSendVoice()}
          >
            <Ionicons name="arrow-up" size={20} color={colors.white} />
            <Text style={styles.stopSendLabel}>Send</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.inputBar}>
          <Pressable style={styles.iconBtn} onPress={() => void handlePaste()} hitSlop={6}>
            <Ionicons name="clipboard-outline" size={20} color={colors.textMuted} />
          </Pressable>
          <TextInput
            style={styles.textInput}
            value={input}
            onChangeText={setInput}
            placeholder="Type or tap mic to speak…"
            placeholderTextColor={colors.textDim}
            multiline
            maxLength={2000}
          />
          {input.trim().length > 0 || sending ? (
            <Pressable
              style={[styles.sendBtn, (!input.trim() || sending) && styles.sendBtnDisabled]}
              onPress={() => void sendMessage()}
              disabled={!input.trim() || sending}
            >
              {sending ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Ionicons name="send" size={18} color={colors.white} />
              )}
            </Pressable>
          ) : (
            <Pressable
              style={[styles.sendBtn, styles.micBtn]}
              onPress={() => void startVoiceRecording()}
            >
              <Ionicons name="mic" size={20} color={colors.white} />
            </Pressable>
          )}
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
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
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  title: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
  },
  approvalsWrap: {
    maxHeight: 240,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  approvalsScroll: {
    paddingHorizontal: 12,
  },
  approvalsContent: {
    paddingVertical: 10,
    gap: 10,
  },
  listContent: {
    paddingVertical: 10,
    flexGrow: 1,
  },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 28,
    gap: 10,
  },
  emptyTitle: {
    color: colors.text,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptySubtitle: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  promptRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
  },
  promptChip: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
  },
  promptText: {
    color: colors.primaryBright,
    fontSize: 12,
    fontWeight: '600',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 8,
  },
  iconBtn: {
    width: 36,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textInput: {
    flex: 1,
    backgroundColor: colors.surfaceInput,
    color: colors.text,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    maxHeight: 110,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtn: {
    backgroundColor: colors.primaryDark,
  },
  sendBtnDisabled: {
    backgroundColor: colors.surfaceElevated,
  },
  recordingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.danger,
    gap: 10,
  },
  cancelVoiceBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.dangerSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingStatus: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  recDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.danger,
  },
  recordingText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  stopSendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
  },
  stopSendLabel: {
    color: colors.white,
    fontWeight: '700',
    fontSize: 13,
  },
});
