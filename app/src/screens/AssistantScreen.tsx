import React, { useRef, useState } from 'react';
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
import { DraftCard } from '../components/DraftCard';
import { MessageBubble } from '../components/MessageBubble';
import { StatusBadge } from '../components/StatusBadge';
import { apiClient } from '../services/api';
import { colors } from '../theme/colors';
import type { AssistantTurn, PairingStatus, PendingApproval } from '../types/api';

const QUICK_PROMPTS = [
  'Search Alice',
  'Recent messages from Alice',
  'Turn on busy mode reason In a meeting',
];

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
  const listRef = useRef<FlatList<AssistantTurn>>(null);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;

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
          <Text style={styles.title}>WhatSAI Assistant</Text>
          <StatusBadge state={pairingStatus.state} socketConnected={socketConnected} compact />
        </View>
        <Pressable onPress={handleClear} hitSlop={10}>
          <Ionicons name="trash-outline" size={20} color={colors.textMuted} />
        </Pressable>
      </View>

      {pendingApprovals.length > 0 && (
        <View style={styles.approvalsWrap}>
          <ScrollView horizontal={false} style={styles.approvalsScroll} contentContainerStyle={styles.approvalsContent}>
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
            <Ionicons name="sparkles-outline" size={38} color={colors.primary} />
            <Text style={styles.emptyTitle}>Your WhatsApp AI Command Center</Text>
            <Text style={styles.emptySubtitle}>
              Search chats, read threads, send messages with human typing delays, schedule texts, or toggle busy mode.
            </Text>
            <View style={styles.promptRow}>
              {QUICK_PROMPTS.map((prompt) => (
                <Pressable key={prompt} style={styles.promptChip} onPress={() => void sendMessage(prompt)}>
                  <Text style={styles.promptText}>{prompt}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        }
      />

      <View style={styles.inputBar}>
        <TextInput
          style={styles.textInput}
          value={input}
          onChangeText={setInput}
          placeholder="Ask WhatSAI to search, send, or schedule…"
          placeholderTextColor={colors.textDim}
          multiline
          maxLength={2000}
        />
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
      </View>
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
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
  },
  promptText: {
    color: colors.primary,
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
  sendBtnDisabled: {
    backgroundColor: colors.surfaceElevated,
  },
});
