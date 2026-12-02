import { createContext, useContext, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

type ReviewStatus = 'ok' | 'issue';
export const ReviewContext = createContext<{ category: string; marks: Record<string, ReviewStatus>; setMark: (key: string, status: ReviewStatus) => void } | null>(null);

export const colors = {
  ink: '#17243a', muted: '#66758b', line: '#e0e7ef', surface: '#ffffff',
  background: '#f3f6fa', primary: '#2362db', primaryLight: '#edf4ff',
  green: '#10795a', greenLight: '#e7f7ee', warning: '#9c6300', warningLight: '#fff5db',
};

export function Case({ title, description, children, badge }: { title: string; description: string; children: ReactNode; badge?: string }) {
  const review = useContext(ReviewContext);
  const key = `${review?.category}:${title}`;
  const mark = review?.marks[key];
  return <View style={styles.card}>
    <View style={styles.cardHeading}>
      <Text style={styles.caseTitle}>{title}</Text>
      {badge ? <Text style={styles.badge}>{badge}</Text> : null}
    </View>
    <Text style={styles.description}>{description}</Text>
    {children}
    {review ? <View style={styles.reviewRow}>
      <Text style={styles.reviewLabel}>{mark === 'ok' ? '手动标记：正常' : mark === 'issue' ? '手动标记：异常' : '手动标记：未检查'}</Text>
      <Pressable onPress={() => review.setMark(key, 'ok')} style={[styles.reviewButton, mark === 'ok' && styles.reviewOk]}><Text style={styles.reviewButtonText}>正常</Text></Pressable>
      <Pressable onPress={() => review.setMark(key, 'issue')} style={[styles.reviewButton, mark === 'issue' && styles.reviewIssue]}><Text style={styles.reviewButtonText}>异常</Text></Pressable>
    </View> : null}
  </View>;
}

export function Action({ id, label, onPress, secondary, disabled }: { id?: string; label: string; onPress?: () => void; secondary?: boolean; disabled?: boolean }) {
  return <Pressable testID={id} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.action, secondary && styles.secondary, disabled && styles.disabled, pressed && styles.pressed]}>
    <Text style={[styles.actionText, secondary && styles.secondaryText]}>{label}</Text>
  </Pressable>;
}

export function Result({ id, children }: { id?: string; children: ReactNode }) {
  return <View style={styles.result}><Text testID={id} style={styles.resultText}>{children}</Text></View>;
}

export function Note({ children }: { children: ReactNode }) {
  return <View style={styles.note}><Text style={styles.noteText}>{children}</Text></View>;
}

export const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 16, gap: 12 },
  cardHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  caseTitle: { color: colors.ink, fontSize: 16, fontWeight: '700', flexShrink: 1 },
  description: { color: colors.muted, fontSize: 12, lineHeight: 19 },
  badge: { color: colors.primary, backgroundColor: colors.primaryLight, fontSize: 10, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  action: { minHeight: 38, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 8, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center' },
  secondary: { backgroundColor: colors.primaryLight },
  disabled: { opacity: 0.42 },
  pressed: { opacity: 0.7 },
  actionText: { color: '#ffffff', fontSize: 13, fontWeight: '700', textAlign: 'center' },
  secondaryText: { color: colors.primary },
  result: { backgroundColor: '#f5f8fc', borderRadius: 8, padding: 10 },
  resultText: { color: '#34465d', fontSize: 12, lineHeight: 18 },
  note: { backgroundColor: colors.warningLight, borderRadius: 8, padding: 10 },
  noteText: { color: colors.warning, fontSize: 12, lineHeight: 18 },
  reviewRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10 },
  reviewLabel: { flex: 1, color: colors.muted, fontSize: 11 },
  reviewButton: { paddingHorizontal: 10, paddingVertical: 6, backgroundColor: '#f2f5f9', borderRadius: 6 },
  reviewOk: { backgroundColor: '#c7f0d9' },
  reviewIssue: { backgroundColor: '#ffd9d9' },
  reviewButtonText: { color: colors.ink, fontSize: 11, fontWeight: '600' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  stack: { gap: 10 },
  sample: { backgroundColor: '#f5f8fc', borderRadius: 8, padding: 12, gap: 8 },
  label: { color: colors.ink, fontSize: 13, lineHeight: 19 },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 18 },
});
