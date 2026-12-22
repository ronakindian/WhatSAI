import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Clipboard from 'expo-clipboard';
import { colors } from '../theme/colors';
import type { AssistantTurn } from '../types/api';

interface Props {
  turn: AssistantTurn;
}

export function MessageBubble({ turn }: Props) {
  const [copied, setCopied] = useState(false);
  const isUser = turn.role === 'user';
  const time = new Date(turn.createdAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  // Keep messages clean & simple: only surface a friendly notice if an action actually failed.
  const hasFailedAction = turn.toolCalls.some((call) => !call.ok);

  const handleCopy = async () => {
    await Clipboard.setStringAsync(turn.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <View style={[styles.wrapper, isUser ? styles.alignEnd : styles.alignStart]}>
      <View style={[styles.bubbleShell, isUser ? styles.userShell : styles.assistantShell]}>
        <BlurView intensity={isUser ? 22 : 34} tint="dark" style={StyleSheet.absoluteFill} />
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, isUser ? styles.userTint : styles.assistantTint]}
        />
        <View style={styles.inner}>
          {hasFailedAction && (
            <View style={styles.warnPill}>
              <Ionicons name="alert-circle-outline" size={12} color={colors.warning} />
              <Text style={styles.warnText}>Couldn&apos;t complete one action</Text>
            </View>
          )}
          <Text style={styles.body} selectable>
            {turn.content}
          </Text>
          <View style={styles.footer}>
            <Pressable style={styles.copyBtn} onPress={() => void handleCopy()} hitSlop={8}>
              <Ionicons
                name={copied ? 'checkmark' : 'copy-outline'}
                size={12}
                color={copied ? colors.primaryBright : colors.textDim}
              />
            </Pressable>
            <Text style={styles.time}>{time}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginVertical: 4,
    paddingHorizontal: 14,
  },
  alignEnd: {
    alignItems: 'flex-end',
  },
  alignStart: {
    alignItems: 'flex-start',
  },
  bubbleShell: {
    maxWidth: '84%',
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: 1,
  },
  userShell: {
    borderColor: colors.primaryBorder,
    borderBottomRightRadius: 6,
  },
  assistantShell: {
    borderColor: colors.border,
    borderBottomLeftRadius: 6,
  },
  userTint: {
    backgroundColor: colors.userBubble,
  },
  assistantTint: {
    backgroundColor: colors.assistantBubble,
  },
  inner: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 7,
  },
  warnPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginBottom: 6,
  },
  warnText: {
    color: colors.warning,
    fontSize: 11,
    fontWeight: '600',
  },
  body: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 21,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 4,
  },
  copyBtn: {
    padding: 1,
  },
  time: {
    color: colors.textMuted,
    fontSize: 10,
  },
});
