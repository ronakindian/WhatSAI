import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { BrandLogo } from '../components/BrandLogo';
import { apiClient } from '../services/api';
import { colors } from '../theme/colors';
import type { ChatSummary, MessageRecord } from '../types/api';

interface Props {
  lastIncomingMessage: MessageRecord | null;
}

function formatShortTime(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function ChatsScreen({ lastIncomingMessage }: Props) {
  const [query, setQuery] = useState('');
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [activeChat, setActiveChat] = useState<ChatSummary | null>(null);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const msgListRef = useRef<FlatList<MessageRecord>>(null);

  const fetchChats = useCallback(async (q = query) => {
    setLoading(true);
    try {
      const res = await apiClient.searchChats(q, 50);
      setChats(res.chats);
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [query]);

  const fetchMessages = useCallback(async (chat: ChatSummary) => {
    setLoadingMessages(true);
    try {
      const res = await apiClient.getChatMessages(chat.jid, 50);
      setMessages(res.messages);
      if (res.chat) setActiveChat(res.chat);
    } catch (err) {
      Alert.alert('Load Error', err instanceof Error ? err.message : 'Could not load messages.');
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchChats(query);
    }, 200);
    return () => clearTimeout(timer);
  }, [query, fetchChats]);

  // Live updates via Socket.IO
  useEffect(() => {
    if (!lastIncomingMessage) return;
    void fetchChats(query);
    if (activeChat && lastIncomingMessage.chatJid === activeChat.jid) {
      setMessages((prev) =>
        prev.some((m) => m.id === lastIncomingMessage.id)
          ? prev
          : [...prev, lastIncomingMessage],
      );
      setTimeout(() => msgListRef.current?.scrollToEnd({ animated: true }), 80);
    }
  }, [lastIncomingMessage, activeChat, query, fetchChats]);

  const openChat = (chat: ChatSummary) => {
    setActiveChat(chat);
    setMessages([]);
    void fetchMessages(chat);
  };

  const handleCopy = async (id: string, text: string) => {
    await Clipboard.setStringAsync(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  const handlePaste = async () => {
    const text = await Clipboard.getStringAsync();
    if (text) {
      setReplyText((prev) => (prev ? `${prev}${text}` : text));
    }
  };

  const handleSend = async () => {
    if (!activeChat || !replyText.trim() || sending) return;
    const text = replyText.trim();
    setSending(true);
    setReplyText('');
    try {
      await apiClient.sendMessage({ contact: activeChat.jid, text });
      await fetchMessages(activeChat);
      setTimeout(() => msgListRef.current?.scrollToEnd({ animated: true }), 100);
    } catch (err) {
      setReplyText(text);
      Alert.alert('Send Blocked', err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  if (activeChat) {
    return (
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={90}
      >
        <View style={styles.threadHeader}>
          <Pressable onPress={() => setActiveChat(null)} hitSlop={10} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </Pressable>
          <View style={styles.threadHeaderInfo}>
            <Text style={styles.threadName} numberOfLines={1} selectable>
              {activeChat.name}
            </Text>
            <Text style={styles.threadSub} numberOfLines={1} selectable>
              {activeChat.isGroup ? 'Group chat' : activeChat.phone ? `+${activeChat.phone}` : activeChat.jid}
            </Text>
          </View>
          <Pressable
            onPress={() => void handleCopy('chat-jid', activeChat.phone || activeChat.jid)}
            hitSlop={10}
          >
            <Ionicons
              name={copiedId === 'chat-jid' ? 'checkmark' : 'copy-outline'}
              size={18}
              color={copiedId === 'chat-jid' ? colors.primary : colors.textMuted}
            />
          </Pressable>
          <Pressable onPress={() => void fetchMessages(activeChat)} hitSlop={10}>
            <Ionicons name="refresh" size={19} color={colors.textMuted} />
          </Pressable>
        </View>

        {loadingMessages && messages.length === 0 ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : (
          <FlatList
            ref={msgListRef}
            data={messages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.msgList}
            onContentSizeChange={() => msgListRef.current?.scrollToEnd({ animated: false })}
            renderItem={({ item }) => (
              <View style={[styles.msgWrap, item.fromMe ? styles.alignEnd : styles.alignStart]}>
                <View style={[styles.msgBubble, item.fromMe ? styles.meBubble : styles.themBubble]}>
                  {!item.fromMe && item.senderName && activeChat.isGroup ? (
                    <Text style={styles.senderName}>{item.senderName}</Text>
                  ) : null}
                  <Text style={styles.msgBody} selectable>
                    {item.body}
                  </Text>
                  <View style={styles.msgFooter}>
                    <Pressable onPress={() => void handleCopy(item.id, item.body)} hitSlop={8}>
                      <Ionicons
                        name={copiedId === item.id ? 'checkmark' : 'copy-outline'}
                        size={12}
                        color={copiedId === item.id ? colors.primary : colors.textMuted}
                      />
                    </Pressable>
                    <Text style={styles.msgTime}>
                      {item.isAutoReply ? 'Auto • ' : ''}
                      {formatShortTime(item.timestamp)}
                    </Text>
                  </View>
                </View>
              </View>
            )}
            ListEmptyComponent={
              <View style={styles.center}>
                <Text style={styles.emptyText}>No indexed messages in this chat yet.</Text>
              </View>
            }
          />
        )}

        <View style={styles.inputBar}>
          <Pressable style={styles.iconBtn} onPress={() => void handlePaste()} hitSlop={6}>
            <Ionicons name="clipboard-outline" size={20} color={colors.textMuted} />
          </Pressable>
          <TextInput
            style={styles.textInput}
            value={replyText}
            onChangeText={setReplyText}
            placeholder={`Reply to ${activeChat.name}…`}
            placeholderTextColor={colors.textDim}
            multiline
            maxLength={2000}
          />
          <Pressable
            style={[styles.sendBtn, (!replyText.trim() || sending) && styles.sendBtnDisabled]}
            onPress={() => void handleSend()}
            disabled={!replyText.trim() || sending}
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

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <BrandLogo size={26} />
          <Text style={styles.title}>Chats</Text>
        </View>
        <Pressable onPress={() => void fetchChats(query)} hitSlop={10}>
          <Ionicons name="refresh" size={20} color={colors.textMuted} />
        </Pressable>
      </View>

      <View style={styles.searchWrap}>
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search contacts or message preview…"
          placeholderTextColor={colors.textDim}
          autoCapitalize="none"
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      <FlatList
        data={chats}
        keyExtractor={(item) => item.jid}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.primary}
            onRefresh={() => {
              setRefreshing(true);
              void fetchChats(query);
            }}
          />
        }
        renderItem={({ item }) => (
          <Pressable style={styles.chatRow} onPress={() => openChat(item)}>
            <View style={[styles.avatar, item.isGroup && styles.groupAvatar]}>
              <Ionicons
                name={item.isGroup ? 'people' : 'person'}
                size={20}
                color={colors.white}
              />
            </View>
            <View style={styles.chatBody}>
              <View style={styles.chatTop}>
                <Text style={styles.chatName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.chatTime}>{formatShortTime(item.lastMessageAt)}</Text>
              </View>
              <View style={styles.chatBottom}>
                <Text style={styles.chatPreview} numberOfLines={1}>
                  {item.lastMessagePreview || 'No messages yet'}
                </Text>
                {item.unreadCount > 0 ? (
                  <View style={styles.unreadBadge}>
                    <Text style={styles.unreadText}>{item.unreadCount}</Text>
                  </View>
                ) : null}
              </View>
            </View>
          </Pressable>
        )}
        ListEmptyComponent={
          <View style={styles.center}>
            {loading ? (
              <ActivityIndicator size="small" color={colors.primary} />
            ) : (
              <>
                <Ionicons name="chatbox-ellipses-outline" size={38} color={colors.textMuted} />
                <Text style={styles.emptyText}>
                  No indexed chats yet. Messages appear automatically as WhatsApp syncs.
                </Text>
              </>
            )}
          </View>
        }
      />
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
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    margin: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.surfaceInput,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, paddingVertical: 0 },
  chatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primaryDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupAvatar: { backgroundColor: '#2B5278' },
  chatBody: { flex: 1, gap: 3 },
  chatTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  chatName: { color: colors.text, fontSize: 15, fontWeight: '700', flex: 1 },
  chatTime: { color: colors.textMuted, fontSize: 11 },
  chatBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  chatPreview: { color: colors.textMuted, fontSize: 13, flex: 1 },
  unreadBadge: {
    backgroundColor: colors.primary,
    borderRadius: 999,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: { color: colors.bg, fontSize: 11, fontWeight: '700' },
  threadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: { padding: 2 },
  threadHeaderInfo: { flex: 1 },
  threadName: { color: colors.text, fontSize: 16, fontWeight: '700' },
  threadSub: { color: colors.textMuted, fontSize: 11 },
  msgList: { paddingVertical: 10, flexGrow: 1 },
  msgWrap: { marginVertical: 3, paddingHorizontal: 12 },
  alignEnd: { alignItems: 'flex-end' },
  alignStart: { alignItems: 'flex-start' },
  msgBubble: { maxWidth: '86%', borderRadius: 12, paddingHorizontal: 11, paddingVertical: 8 },
  meBubble: { backgroundColor: colors.userBubble, borderTopRightRadius: 3 },
  themBubble: { backgroundColor: colors.assistantBubble, borderTopLeftRadius: 3 },
  senderName: { color: colors.info, fontSize: 11, fontWeight: '700', marginBottom: 2 },
  msgBody: { color: colors.text, fontSize: 14, lineHeight: 19 },
  msgFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 5,
  },
  msgTime: { color: colors.textMuted, fontSize: 10 },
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
    fontSize: 14,
    maxHeight: 100,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { backgroundColor: colors.surfaceElevated },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  emptyText: { color: colors.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 19 },
});
