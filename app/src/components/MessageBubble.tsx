import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Clipboard from 'expo-clipboard';
import { useTheme } from '../theme/ThemeContext';
import type { AssistantTurn } from '../types/api';

interface Props {
  turn: AssistantTurn;
}

export function MessageBubble({ turn }: Props) {
  const { colors, isDark } = useTheme();
  const [copied, setCopied] = useState(false);
  const fade = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(10)).current;
  const scale = useRef(new Animated.Value(0.96)).current;

  const isUser = turn.role === 'user';
  const time = new Date(turn.createdAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const hasFailedAction = turn.toolCalls.some((call) => !call.ok);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fade, {
        toValue: 1,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(slide, {
        toValue: 0,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        friction: 7,
        tension: 95,
        useNativeDriver: true,
      }),
    ]).start();
  }, [fade, scale, slide]);

  const handleCopy = async () => {
    await Clipboard.setStringAsync(turn.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Animated.View
      style={[
        styles.wrapper,
        isUser ? styles.alignEnd : styles.alignStart,
        { opacity: fade, transform: [{ translateY: slide }, { scale }] },
      ]}
    >
      <View
        style={[
          styles.bubbleShell,
          isUser ? styles.userShell : styles.assistantShell,
          { borderColor: isUser ? colors.primaryBorder : colors.border },
        ]}
      >
        <BlurView
          intensity={isUser ? 22 : 34}
          tint={isDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFill}
        />
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: isUser ? colors.userBubble : colors.assistantBubble },
          ]}
        />
        <View style={styles.inner}>
          {hasFailedAction && (
            <View style={[styles.warnPill, { backgroundColor: colors.warningSoft }]}>
              <Ionicons name="alert-circle-outline" size={12} color={colors.warning} />
              <Text style={[styles.warnText, { color: colors.warning }]}>
                Couldn&apos;t complete one action
              </Text>
            </View>
          )}
          <Text
            style={[styles.body, { color: isUser ? colors.userBubbleText : colors.text }]}
            selectable
          >
            {turn.content}
          </Text>
          <View style={styles.footer}>
            <Pressable style={styles.copyBtn} onPress={() => void handleCopy()} hitSlop={8}>
              <Ionicons
                name={copied ? 'checkmark' : 'copy-outline'}
                size={12}
                color={
                  copied
                    ? isUser
                      ? colors.white
                      : colors.primaryBright
                    : isUser
                      ? 'rgba(255,255,255,0.72)'
                      : colors.textDim
                }
              />
            </Pressable>
            <Text
              style={[
                styles.time,
                { color: isUser ? 'rgba(255,255,255,0.75)' : colors.textMuted },
              ]}
            >
              {time}
            </Text>
          </View>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: { marginVertical: 4, paddingHorizontal: 14 },
  alignEnd: { alignItems: 'flex-end' },
  alignStart: { alignItems: 'flex-start' },
  bubbleShell: {
    maxWidth: '84%',
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
  },
  userShell: { borderBottomRightRadius: 6 },
  assistantShell: { borderBottomLeftRadius: 6 },
  inner: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 7 },
  warnPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginBottom: 6,
  },
  warnText: { fontSize: 11, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 21 },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  copyBtn: { padding: 1 },
  time: { fontSize: 10 },
});
