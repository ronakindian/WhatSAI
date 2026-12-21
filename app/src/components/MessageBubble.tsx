import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/colors';
import type { AssistantTurn } from '../types/api';

interface Props {
  turn: AssistantTurn;
}

export function MessageBubble({ turn }: Props) {
  const isUser = turn.role === 'user';
  const time = new Date(turn.createdAt).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <View style={[styles.wrapper, isUser ? styles.alignEnd : styles.alignStart]}>
      <View style={[styles.bubble, isUser ? styles.userBubble : styles.assistantBubble]}>
        {turn.toolCalls.length > 0 && (
          <View style={styles.chipRow}>
            {turn.toolCalls.map((call, idx) => (
              <View
                key={`${call.name}-${idx}`}
                style={[styles.chip, call.ok ? styles.chipOk : styles.chipErr]}
              >
                <Text style={[styles.chipText, call.ok ? styles.chipTextOk : styles.chipTextErr]}>
                  {call.ok ? '✓' : '✕'} {call.name}
                </Text>
              </View>
            ))}
          </View>
        )}
        <Text style={styles.body}>{turn.content}</Text>
        <Text style={styles.time}>{time}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginVertical: 4,
    paddingHorizontal: 12,
  },
  alignEnd: {
    alignItems: 'flex-end',
  },
  alignStart: {
    alignItems: 'flex-start',
  },
  bubble: {
    maxWidth: '86%',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  userBubble: {
    backgroundColor: colors.userBubble,
    borderTopRightRadius: 4,
  },
  assistantBubble: {
    backgroundColor: colors.assistantBubble,
    borderTopLeftRadius: 4,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 6,
  },
  chip: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  chipOk: {
    backgroundColor: colors.primarySoft,
  },
  chipErr: {
    backgroundColor: colors.dangerSoft,
  },
  chipText: {
    fontSize: 11,
    fontWeight: '600',
  },
  chipTextOk: {
    color: colors.primary,
  },
  chipTextErr: {
    color: colors.danger,
  },
  body: {
    color: colors.text,
    fontSize: 15,
    lineHeight: 20,
  },
  time: {
    color: colors.textMuted,
    fontSize: 10,
    alignSelf: 'flex-end',
    marginTop: 4,
  },
});
