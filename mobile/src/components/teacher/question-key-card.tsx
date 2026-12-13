import { Ionicons } from '@expo/vector-icons';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Badge } from '@/components/question-editor/question-row';
import { Box } from '@/components/ui/box';
import { Type } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { questionKey } from '@/lib/day-questions';
import { softTint } from '@/lib/subject';
import type { TeacherQuestionDto } from '@stemreach/core';

/**
 * One question with its answer key, read-only (the teacher's day list). The correct option has a
 * check icon and the word "Correct" on the ok tint, never colour alone; the hint and explanation
 * follow with their own labels.
 */
function QuestionKeyCardBase({ question }: { question: TeacherQuestionDto }) {
  const theme = useTheme();
  const k = questionKey(question);
  return (
    <Box className="bg-card border border-hairline rounded-2xl p-4 gap-3">
      <View style={styles.badges}>
        {k.meta.map((m) => (
          <Badge key={m} label={m} tone="muted" />
        ))}
      </View>
      <Text style={[Type.bodySemi, styles.question, { color: theme.text }]}>{question.question_text}</Text>

      {k.options ? (
        <View style={styles.options}>
          {k.options.map((o) => (
            <View
              key={o.letter}
              accessible
              accessibilityLabel={`${o.letter}. ${o.text}${o.correct ? ', correct answer' : ''}`}
              style={[
                styles.option,
                o.correct
                  ? { backgroundColor: softTint(theme.ok), borderColor: theme.ok }
                  : { backgroundColor: theme.backgroundSelected, borderColor: 'transparent' },
              ]}
            >
              {o.correct ? (
                <Ionicons name="checkmark-circle" size={20} color={theme.ok} accessible={false} />
              ) : (
                <Text style={[Type.bodyBold, styles.letter, { color: theme.textSecondary }]}>{o.letter}</Text>
              )}
              <Text style={[Type.body, styles.optionText, { color: theme.text }]}>{o.text}</Text>
              {o.correct ? <Text style={[Type.bodyBold, styles.correctWord, { color: theme.successText }]}>Correct</Text> : null}
            </View>
          ))}
          {k.correct === null ? (
            <Text style={[Type.body, styles.small, { color: theme.textSecondary }]}>No correct option recorded.</Text>
          ) : null}
        </View>
      ) : (
        <View style={styles.block}>
          <Text style={[Type.bodyBold, styles.label, { color: theme.textSecondary }]}>Answer</Text>
          <Text style={[Type.body, styles.body, { color: theme.text }]}>{k.correct ?? 'No answer recorded.'}</Text>
        </View>
      )}

      {k.hint ? (
        <View style={styles.hintRow}>
          <Ionicons name="bulb-outline" size={16} color={theme.warnText} accessible={false} />
          <Text style={[Type.body, styles.body, styles.flex, { color: theme.text }]}>
            <Text style={[Type.bodyBold, { color: theme.textSecondary }]}>Hint: </Text>
            {k.hint}
          </Text>
        </View>
      ) : null}

      {k.explanation ? (
        <View style={styles.block}>
          <Text style={[Type.bodyBold, styles.label, { color: theme.textSecondary }]}>Explanation</Text>
          <Text style={[Type.body, styles.body, { color: theme.text }]}>{k.explanation}</Text>
        </View>
      ) : null}
    </Box>
  );
}

export const QuestionKeyCard = memo(QuestionKeyCardBase);

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  question: { fontSize: 16, lineHeight: 24 },
  options: { gap: 6 },
  option: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 12, paddingVertical: 8, paddingHorizontal: 12 },
  letter: { width: 20, textAlign: 'center', fontSize: 14 },
  optionText: { flex: 1, fontSize: 15, lineHeight: 22 },
  correctWord: { fontSize: 12 },
  small: { fontSize: 13 },
  block: { gap: 2 },
  label: { fontSize: 12 },
  body: { fontSize: 15, lineHeight: 23 },
  hintRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  flex: { flex: 1 },
});
