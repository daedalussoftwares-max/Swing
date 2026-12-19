import { Pressable, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { LEGAL_URLS, openLegalPage } from '@/lib/legal-links';
import { Ionicons } from '@/lib/native/vector-icons';

/**
 * "I'm 18+ and agree to the Terms and Privacy Policy" checkbox shown on
 * sign-up. Play requires apps with user-generated content to get users to
 * accept the terms before they can post. The links open the hosted pages.
 */
export function TermsConsent({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => onChange(!checked)}
        hitSlop={10}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel="I am 18 or older and agree to the Terms of Service and Privacy Policy"
        style={styles.box}
      >
        <Ionicons
          name={checked ? 'checkbox' : 'square-outline'}
          size={22}
          color={checked ? c.tint : c.textMuted}
        />
      </Pressable>
      <ThemedText style={[styles.text, { color: c.textMuted }]}>
        <ThemedText style={[styles.text, { color: c.textMuted }]} onPress={() => onChange(!checked)}>
          I&apos;m 18 or older and agree to the{' '}
        </ThemedText>
        <ThemedText
          style={[styles.text, styles.link, { color: c.tint }]}
          onPress={() => void openLegalPage(LEGAL_URLS.terms)}
          accessibilityRole="link"
        >
          Terms of Service
        </ThemedText>
        <ThemedText style={[styles.text, { color: c.textMuted }]}> and </ThemedText>
        <ThemedText
          style={[styles.text, styles.link, { color: c.tint }]}
          onPress={() => void openLegalPage(LEGAL_URLS.privacy)}
          accessibilityRole="link"
        >
          Privacy Policy
        </ThemedText>
        <ThemedText style={[styles.text, { color: c.textMuted }]}>.</ThemedText>
      </ThemedText>
    </View>
  );
}

/** Passive notice under sign-in buttons (Google sign-in can create an account). */
export function TermsNotice() {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  return (
    <ThemedText style={[styles.notice, { color: c.textSubtle }]}>
      By continuing you confirm you&apos;re 18+ and agree to our{' '}
      <ThemedText
        style={[styles.notice, styles.link, { color: c.textMuted }]}
        onPress={() => void openLegalPage(LEGAL_URLS.terms)}
        accessibilityRole="link"
      >
        Terms
      </ThemedText>{' '}
      and{' '}
      <ThemedText
        style={[styles.notice, styles.link, { color: c.textMuted }]}
        onPress={() => void openLegalPage(LEGAL_URLS.privacy)}
        accessibilityRole="link"
      >
        Privacy Policy
      </ThemedText>
      .
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 4, marginBottom: 12 },
  box: { paddingTop: 1 },
  text: { fontSize: 13, lineHeight: 19, flexShrink: 1 },
  link: { fontWeight: '600', textDecorationLine: 'underline' },
  notice: { fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 12 },
});
