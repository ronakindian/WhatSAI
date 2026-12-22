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
import { BlurView } from 'expo-blur';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BrandLogo } from '../components/BrandLogo';
import { GlassBackdrop } from '../components/GlassBackdrop';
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
  return d.toDateString() === now.toDateString()
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function ChatsScreen({ lastIncomingMessage }: Props) {
  const insets = useSafeAreaInsets();
  const tabClearance = Math.max(insets.bottom, 10) + 74;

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

  const fetchChats = useCallback(
    async (q = query) => {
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
    },
    [query],
  );

  const fetchMessages = useCallback(async (chat: ChatSummary) => {
    setLoadingMessages(true);
    try {
      const res = await apiClient.getChatMessages(chat.jid, 50);
      setMessages(res.messages);
      if (res.chat) setActiveChat(res.chat);
    } catch (err) {
      Alert.alert('Load error', err instanceof Error ? err.message : 'Could not load messages.');
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => void fetchChats(query), 200);
    return () => clearTimeout(timer);
  }, [query, fetchChats]);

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

  const handleCopy = async (id: string, text: string) => {
    await Clipboard.setStringAsync(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  const handlePaste = async () => {
    const text = await Clipboard.getStringAsync();
    if (text) setReplyText((prev) => (prev ? `${prev}${text}` : text));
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
      Alert.alert('Send blocked', err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
    }
  };

  if (activeChat) {
    return (
      <GlassBackdrop>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={10}
        >
          <View style={styles.header}>
            <BlurView intensity={32} tint="dark" style={StyleSheet.absoluteFill} />
            <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.headerTint]} />
            <View style={styles.threadHeaderRow}>
              <Pressable onPress={() => setActiveChat(null)} style={styles.iconPill} hitSlop={8}>
                <Ionicons name="arrow-back" size={18} color={colors.text} />
              </Pressable>
              <View style={styles.threadInfo}>
                <Text style={styles.threadName} numberOfLines={1} selectable>
                  {activeChat.name}
                </Text>
                <Text style={styles.threadSub} numberOfLines={1} selectable>
                  {activeChat.isGroup
                    ? 'Group'
                    : activeChat.phone
                      ? `+${activeChat.phone}`
                      : activeChat.jid}
                </Text>
              </View>
              <Pressable
                style={styles.iconPill}
                onPress={() => void handleCopy('chat-id', activeChat.phone || activeChat.jid)}
                hitSlop={8}
              >
                <Ionicons
                  name={copiedId === 'chat-id' ? 'checkmark' : 'copy-outline'}
                  size={16}
                  color={copiedId === 'chat-id' ? colors.primaryBright : colors.textMuted}
                />
              </Pressable>
            </View>
          </View>

          {loadingMessages && messages.length === 0 ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={colors.primaryBright} />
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
                  <View style={[styles.bubbleShell, item.fromMe ? styles.meShell : styles.themShell]}>
                    <BlurView intensity={28} tint="dark" style={StyleSheet.absoluteFill} />
                    <View
                      pointerEvents="none"
                      style={[
                        StyleSheet.absoluteFill,
                        item.fromMe ? styles.meTint : styles.themTint,
                      ]}
                    />
                    <View style={styles.bubbleInner}>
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
                            size={11}
                            color={copiedId === item.id ? colors.primaryBright : colors.textDim}
                          />
                        </Pressable>
                        <Text style={styles.msgTime}>
                          {item.isAutoReply ? 'Auto · ' : ''}
                          {formatShortTime(item.timestamp)}
                        </Text>
                      </View>
                    </View>
                  </View>
                </View>
              )}
              ListEmptyComponent={
                <View style={styles.center}>
                  <Text style={styles.emptyText}>No messages synced yet.</Text>
                </View>
              }
            />
          )}

          <View style={[styles.composerWrap, { marginBottom: tabClearance }]}>
            <View style={styles.composerShell}>
              <BlurView intensity={42} tint="dark" style={StyleSheet.absoluteFill} />
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.composerTint]} />
              <View style={styles.inputRow}>
                <Pressable style={styles.pasteBtn} onPress={() => void handlePaste()} hitSlop={6}>
                  <Ionicons name="clipboard-outline" size={18} color={colors.textMuted} />
                </Pressable>
                <TextInput
                  style={styles.textInput}
                  value={replyText}
                  onChangeText={setReplyText}
                  placeholder={`Message ${activeChat.name}…`}
                  placeholderTextColor={colors.textDim}
                  multiline
                  maxLength={2000}
                />
                <Pressable
                  style={[styles.sendBtn, (!replyText.trim() || sending) && styles.sendDisabled]}
                  onPress={() => void handleSend()}
                  disabled={!replyText.trim() || sending}
                >
                  {sending ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <Ionicons name="arrow-up" size={19} color={colors.white} />
                  )}
                </Pressable>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </GlassBackdrop>
    );
  }

  return (
    <GlassBackdrop>
      <View style={styles.header}>
        <BlurView intensity={32} tint="dark" style={StyleSheet.absoluteFill} />
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.headerTint]} />
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <BrandLogo size={26} />
            <Text style={styles.title}>Chats</Text>
          </View>
          <Pressable style={styles.iconPill} onPress={() => void fetchChats(query)} hitSlop={8}>
            <Ionicons name="refresh" size={17} color={colors.textMuted} />
          </Pressable>
        </View>
      </View>

      <View style={styles.searchOuter}>
        <View style={styles.searchShell}>
          <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.searchTint]} />
          <View style={styles.searchInner}>
            <Ionicons name="search" size={16} color={colors.textMuted} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search chats…"
              placeholderTextColor={colors.textDim}
              autoCapitalize="none"
            />
            {query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={8}>
                <Ionicons name="close-circle" size={17} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>

      <FlatList
        data={chats}
        keyExtractor={(item) => item.jid}
        contentContainerStyle={{ paddingHorizontal: 14, paddingBottom: tabClearance + 20, gap: 8, flexGrow: 1 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.primaryBright}
            onRefresh={() => {
              setRefreshing(true);
              void fetchChats(query);
            }}
          />
        }
        renderItem={({ item }) => (
          <Pressable
            style={styles.chatCard}
            onPress={() => {
              setActiveChat(item);
              setMessages([]);
              void fetchMessages(item);
            }}
          >
            <View style={[styles.avatar, item.isGroup && styles.groupAvatar]}>
              <Ionicons
                name={item.isGroup ? 'people' : 'person'}
                size={18}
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
              <ActivityIndicator size="small" color={colors.primaryBright} />
            ) : (
              <>
                <Ionicons name="chatbubbles-outline" size={34} color={colors.textDim} />
                <Text style={styles.emptyText}>No chats synced yet.</Text>
              </>
            )}
          </View>
        }
      />
    </GlassBackdrop>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  title: { color: colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.2 },
  iconPill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.glassHighlight,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchOuter: { paddingHorizontal: 14, paddingVertical: 10 },
  searchShell: {
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchTint: { backgroundColor: colors.surfaceInput },
  searchInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 14, paddingVertical: 0 },
  chatCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 20,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.primaryDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  groupAvatar: { backgroundColor: '#2B5B84' },
  chatBody: { flex: 1, gap: 3 },
  chatTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  chatName: { color: colors.text, fontSize: 15, fontWeight: '600', flex: 1 },
  chatTime: { color: colors.textDim, fontSize: 11 },
  chatBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  chatPreview: { color: colors.textMuted, fontSize: 13, flex: 1 },
  unreadBadge: {
    backgroundColor: colors.primaryBright,
    borderRadius: 999,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: { color: colors.bgDeep, fontSize: 11, fontWeight: '800' },
  threadHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  threadInfo: { flex: 1 },
  threadName: { color: colors.text, fontSize: 16, fontWeight: '700' },
  threadSub: { color: colors.textMuted, fontSize: 11 },
  msgList: { paddingVertical: 12, flexGrow: 1 },
  msgWrap: { marginVertical: 3, paddingHorizontal: 14 },
  alignEnd: { alignItems: 'flex-end' },
  alignStart: { alignItems: 'flex-start' },
  bubbleShell: {
    maxWidth: '84%',
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
  },
  meShell: { borderColor: colors.primaryBorder, borderBottomRightRadius: 5 },
  themShell: { borderColor: colors.border, borderBottomLeftRadius: 5 },
  meTint: { backgroundColor: colors.userBubble },
  themTint: { backgroundColor: colors.assistantBubble },
  bubbleInner: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 },
  senderName: { color: colors.info, fontSize: 11, fontWeight: '700', marginBottom: 2 },
  msgBody: { color: colors.text, fontSize: 14, lineHeight: 20 },
  msgFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  msgTime: { color: colors.textMuted, fontSize: 10 },
  composerWrap: { paddingHorizontal: 14, paddingTop: 6 },
  composerShell: {
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  composerTint: { backgroundColor: 'rgba(20, 35, 50, 0.72)' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingLeft: 8,
    paddingRight: 6,
    paddingVertical: 6,
    gap: 6,
  },
  pasteBtn: { width: 34, height: 38, alignItems: 'center', justifyContent: 'center' },
  textInput: {
    flex: 1,
    color: colors.text,
    fontSize: 14,
    paddingHorizontal: 4,
    paddingVertical: 8,
    maxHeight: 100,
  },
  sendBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.primaryBright,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendDisabled: { backgroundColor: colors.surfaceInput },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  emptyText: { color: colors.textMuted, fontSize: 13, textAlign: 'center' },
});
