/**
 * How an MCQ option looks and is announced (Direction A). Pure, so every state is tested: each
 * non-idle state has an icon and a spoken label, because colour is never the only signal. Status
 * colour only; subject colour never appears on options (ADR-0005 §5).
 */

export type OptionState = 'idle' | 'picked' | 'correct' | 'wrong-pick' | 'dimmed';

/** Ionicons glyph names (checked against the glyph map in option-visual.test.ts). */
export type OptionIcon = 'radio-button-on' | 'checkmark-circle' | 'close-circle' | 'ellipse-outline';

export interface OptionVisual {
  state: OptionState;
  /** "A" to "D". */
  letter: string;
  /** Leading icon; null while idle (the letter shows). */
  icon: OptionIcon | null;
  /** Appended to "A. option text" for screen readers; empty while idle. */
  a11y: string;
}

export interface OptionInput {
  index: number;
  /** The option the student picked (null before a pick; may be unknown for a remembered result). */
  selected: number | null | undefined;
  /** The graded answer, once it is back. */
  result: { is_correct: boolean; correct_option: number | null } | null | undefined;
}

export function optionVisual({ index, selected, result }: OptionInput): OptionVisual {
  const letter = 'ABCD'[index] ?? String(index + 1);
  const isPick = selected === index;
  if (result == null) {
    return isPick ? { state: 'picked', letter, icon: 'radio-button-on', a11y: ', selected' } : { state: 'idle', letter, icon: null, a11y: '' };
  }
  // A correct result without correct_option still tells us the pick was right.
  const correct = result.correct_option ?? (result.is_correct ? selected : null);
  if (correct === index) {
    return { state: 'correct', letter, icon: 'checkmark-circle', a11y: isPick ? ', your answer, correct' : ', correct answer' };
  }
  if (isPick && !result.is_correct) return { state: 'wrong-pick', letter, icon: 'close-circle', a11y: ', your answer, incorrect' };
  return { state: 'dimmed', letter, icon: 'ellipse-outline', a11y: ', not chosen' };
}
