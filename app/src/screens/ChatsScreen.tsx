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
import { useTheme } from '../theme/ThemeContext';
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

function displayChatTitle(chat: ChatSummary): string {
  if (chat.name && !chat.name.endsWith('@g.us') && !chat.name.endsWith('@lid')) {
    return chat.name;
  }
  if (chat.isGroup) return 'Group chat';
  return chat.phone ? `+${chat.phone}` : chat.name || chat.jid;
}

export function ChatsScreen({ lastIncomingMessage }: Props) {
  const { colors, isDark } = useTheme();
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
    const title = displayChatTitle(activeChat);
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
            <View style={styles.threadHeaderRow}>
              <Pressable
                onPress={() => setActiveChat(null)}
                style={[
                  styles.iconPill,
                  { backgroundColor: colors.glassHighlight, borderColor: colors.border },
                ]}
                hitSlop={8}
              >
                <Ionicons name="arrow-back" size={18} color={colors.text} />
              </Pressable>
              <View style={styles.threadInfo}>
                <Text style={[styles.threadName, { color: colors.text }]} numberOfLines={1} selectable>
                  {title}
                </Text>
                <Text style={[styles.threadSub, { color: colors.textMuted }]} numberOfLines={1} selectable>
                  {activeChat.isGroup
                    ? 'Group'
                    : activeChat.phone
                      ? `+${activeChat.phone}`
                      : activeChat.jid}
                </Text>
              </View>
              <Pressable
                style={[
                  styles.iconPill,
                  { backgroundColor: colors.glassHighlight, borderColor: colors.border },
                ]}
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
                  <View
                    style={[
                      styles.bubbleShell,
                      item.fromMe ? styles.meShell : styles.themShell,
                      { borderColor: item.fromMe ? colors.primaryBorder : colors.border },
                    ]}
                  >
                    <BlurView
                      intensity={28}
                      tint={isDark ? 'dark' : 'light'}
                      style={StyleSheet.absoluteFill}
                    />
                    <View
                      pointerEvents="none"
                      style={[
                        StyleSheet.absoluteFill,
                        { backgroundColor: item.fromMe ? colors.userBubble : colors.assistantBubble },
                      ]}
                    />
                    <View style={styles.bubbleInner}>
                      {!item.fromMe && item.senderName && activeChat.isGroup ? (
                        <Text style={[styles.senderName, { color: colors.info }]}>
                          {item.senderName}
                        </Text>
                      ) : null}
                      <Text
                        style={[
                          styles.msgBody,
                          { color: item.fromMe ? colors.userBubbleText : colors.text },
                        ]}
                        selectable
                      >
                        {item.body}
                      </Text>
                      <View style={styles.msgFooter}>
                        <Pressable onPress={() => void handleCopy(item.id, item.body)} hitSlop={8}>
                          <Ionicons
                            name={copiedId === item.id ? 'checkmark' : 'copy-outline'}
                            size={11}
                            color={
                              copiedId === item.id
                                ? item.fromMe
                                  ? colors.white
                                  : colors.primaryBright
                                : item.fromMe
                                  ? 'rgba(255,255,255,0.7)'
                                  : colors.textDim
                            }
                          />
                        </Pressable>
                        <Text
                          style={[
                            styles.msgTime,
                            { color: item.fromMe ? 'rgba(255,255,255,0.75)' : colors.textMuted },
                          ]}
                        >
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
                  <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                    No messages synced yet.
                  </Text>
                </View>
              }
            />
          )}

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
              <View style={styles.inputRow}>
                <Pressable style={styles.pasteBtn} onPress={() => void handlePaste()} hitSlop={6}>
                  <Ionicons name="clipboard-outline" size={18} color={colors.textMuted} />
                </Pressable>
                <TextInput
                  style={[styles.textInput, { color: colors.text }]}
                  value={replyText}
                  onChangeText={setReplyText}
                  placeholder={`Message ${title}…`}
                  placeholderTextColor={colors.textDim}
                  multiline
                  maxLength={2000}
                />
                <Pressable
                  style={[
                    styles.sendBtn,
                    {
                      backgroundColor:
                        !replyText.trim() || sending ? colors.surfaceInput : colors.primaryBright,
                    },
                  ]}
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
            <BrandLogo size={26} />
            <Text style={[styles.title, { color: colors.text }]}>Chats</Text>
          </View>
          <Pressable
            style={[
              styles.iconPill,
              { backgroundColor: colors.glassHighlight, borderColor: colors.border },
            ]}
            onPress={() => void fetchChats(query)}
            hitSlop={8}
          >
            <Ionicons name="refresh" size={17} color={colors.textMuted} />
          </Pressable>
        </View>
      </View>

      <View style={styles.searchOuter}>
        <View style={[styles.searchShell, { borderColor: colors.border }]}>
          <BlurView
            intensity={30}
            tint={isDark ? 'dark' : 'light'}
            style={StyleSheet.absoluteFill}
          />
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.surfaceInput }]}
          />
          <View style={styles.searchInner}>
            <Ionicons name="search" size={16} color={colors.textMuted} />
            <TextInput
              style={[styles.searchInput, { color: colors.text }]}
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
        contentContainerStyle={{
          paddingHorizontal: 14,
          paddingBottom: tabClearance + 24,
          gap: 8,
          flexGrow: 1,
        }}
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
            style={[
              styles.chatCard,
              { backgroundColor: colors.surfaceElevated, borderColor: colors.border },
            ]}
            onPress={() => {
              setActiveChat(item);
              setMessages([]);
              void fetchMessages(item);
            }}
          >
            <View
              style={[
                styles.avatar,
                { backgroundColor: item.isGroup ? '#2B5B84' : colors.primaryDark },
              ]}
            >
              <Ionicons
                name={item.isGroup ? 'people' : 'person'}
                size={18}
                color={colors.white}
              />
            </View>
            <View style={styles.chatBody}>
              <View style={styles.chatTop}>
                <Text style={[styles.chatName, { color: colors.text }]} numberOfLines={1}>
                  {displayChatTitle(item)}
                </Text>
                <Text style={[styles.chatTime, { color: colors.textDim }]}>
                  {formatShortTime(item.lastMessageAt)}
                </Text>
              </View>
              <View style={styles.chatBottom}>
                <Text style={[styles.chatPreview, { color: colors.textMuted }]} numberOfLines={1}>
                  {item.lastMessagePreview || 'No messages yet'}
                </Text>
                {item.unreadCount > 0 ? (
                  <View style={[styles.unreadBadge, { backgroundColor: colors.primaryBright }]}>
                    <Text style={[styles.unreadText, { color: colors.bgDeep }]}>
                      {item.unreadCount}
                    </Text>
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
                <Text style={[styles.emptyText, { color: colors.textMuted }]}>
                  No chats synced yet.
                </Text>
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
  header: { overflow: 'hidden', borderBottomWidth: 1 },
  headerRow: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  title: { fontSize: 19, fontWeight: '700', letterSpacing: -0.2 },
  iconPill: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchOuter: { paddingHorizontal: 14, paddingVertical: 10 },
  searchShell: { borderRadius: 999, overflow: 'hidden', borderWidth: 1 },
  searchInner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 9 },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 0 },
  chatCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 20,
    borderWidth: 1,
  },
  avatar: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  chatBody: { flex: 1, gap: 3 },
  chatTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  chatName: { fontSize: 15, fontWeight: '600', flex: 1 },
  chatTime: { fontSize: 11 },
  chatBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  chatPreview: { fontSize: 13, flex: 1 },
  unreadBadge: {
    borderRadius: 999,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: { fontSize: 11, fontWeight: '800' },
  threadHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
  threadInfo: { flex: 1 },
  threadName: { fontSize: 16, fontWeight: '700' },
  threadSub: { fontSize: 11 },
  msgList: { paddingVertical: 12, flexGrow: 1 },
  msgWrap: { marginVertical: 3, paddingHorizontal: 14 },
  alignEnd: { alignItems: 'flex-end' },
  alignStart: { alignItems: 'flex-start' },
  bubbleShell: { maxWidth: '84%', borderRadius: 18, overflow: 'hidden', borderWidth: 1 },
  meShell: { borderBottomRightRadius: 5 },
  themShell: { borderBottomLeftRadius: 5 },
  bubbleInner: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 },
  senderName: { fontSize: 11, fontWeight: '700', marginBottom: 2 },
  msgBody: { fontSize: 14, lineHeight: 20 },
  msgFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
  msgTime: { fontSize: 10 },
  composerWrap: { paddingHorizontal: 14, paddingTop: 6 },
  composerShell: { borderRadius: 28, overflow: 'hidden', borderWidth: 1 },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', paddingLeft: 8, paddingRight: 6, paddingVertical: 6, gap: 6 },
  pasteBtn: { width: 34, height: 38, alignItems: 'center', justifyContent: 'center' },
  textInput: { flex: 1, fontSize: 14, paddingHorizontal: 4, paddingVertical: 8, maxHeight: 100 },
  sendBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 10 },
  emptyText: { fontSize: 13, textAlign: 'center' },
});
