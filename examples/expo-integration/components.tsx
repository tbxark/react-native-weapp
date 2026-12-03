import { Pressable, StyleSheet, Text, View } from 'react-native';

export function Action({ label, onPress, disabled, testID }: any) {
  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export function Section({ title, children }: any) {
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{title}</Text>
      {children}
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f3f5fa' },
  content: { padding: 24, gap: 16 },
  title: { fontSize: 26, fontWeight: 'bold', color: '#1f2937' },
  heading: { fontSize: 18, fontWeight: 'bold', color: '#1f2937' },
  text: { fontSize: 15, lineHeight: 22, color: '#374151' },
  result: { fontSize: 13, lineHeight: 20, color: '#374151' },
  section: { padding: 16, gap: 12, backgroundColor: '#ffffff', borderRadius: 10 },
  button: {
    alignSelf: 'flex-start',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#3155c6',
    borderRadius: 6,
  },
  buttonText: { color: '#ffffff', fontWeight: 'bold' },
  disabled: { opacity: 0.5 },
});
