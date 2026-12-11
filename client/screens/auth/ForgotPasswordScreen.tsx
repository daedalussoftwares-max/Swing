/**
 * Forgot password — two steps on one screen:
 *   1. email → server emails a 6-digit code (same answer whether or not the
 *      account exists, so nobody can probe which emails are on Swing)
 *   2. code + new password → signed in; every other device is signed out.
 *
 * Same visual shell as Login (bordered form card, AuthField inputs).
 */

import { Ionicons } from '@/lib/native/vector-icons';
import * as Haptics from '@/lib/native/haptics';
import { failureProps, screen, track } from '@/lib/analytics';
import { useFocusEffect, useLocalSearchParams, useRouter } from '@/lib/router';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthField } from '@/components/auth-field';
import { DevErrorFootnote } from '@/components/dev-error-footnote';
import { ThemedText } from '@/components/themed-text';
import { Colors, Radii, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { humanizeAuthError, useAuth } from '@/lib/auth-context';

/** Matches the server's per-account cooldown between codes. */
const RESEND_AFTER_SEC = 60;

export default function ForgotPasswordScreen() {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();
  const { requestPasswordReset, resetPassword } = useAuth();

  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(params?.email ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [debugErr, setDebugErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useFocusEffect(
    useCallback(() => {
      screen('forgot_password');
    }, []),
  );

  useEffect(() => {
    track('forgot_password_opened');
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const sendCode = async () => {
    setError(null);
    setDebugErr(null);
    setBusy(true);
    try {
      await requestPasswordReset(email);
      track('password_reset_code_requested', { resend: step === 'code' });
      setStep('code');
      setResendIn(RESEND_AFTER_SEC);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      track('password_reset_failed', { step: 'request', ...failureProps(e) });
      setDebugErr(e);
      setError(humanizeAuthError(e, 'Could not send the code.'));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setBusy(false);
    }
  };

  const submitReset = async () => {
    setError(null);
    setDebugErr(null);
    setBusy(true);
    try {
      const user = await resetPassword(email, code, password);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace(user.profileComplete ? '/(tabs)' : '/(auth)/profile-setup');
    } catch (e) {
      track('password_reset_failed', { step: 'reset', ...failureProps(e) });
      setDebugErr(e);
      setError(humanizeAuthError(e, 'Could not reset your password.'));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setBusy(false);
    }
  };

  const canSend = email.trim().length > 3 && email.includes('@') && !busy;
  const canReset = code.replace(/\D/g, '').length === 6 && password.length >= 8 && !busy;

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.root, { backgroundColor: c.background }]}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.topBar}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={26} color={c.text} />
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.formCard,
              { backgroundColor: c.surface, borderColor: c.border },
            ]}
          >
            <ThemedText style={styles.title}>Reset password</ThemedText>

            {step === 'email' ? (
              <>
                <ThemedText style={[styles.copy, { color: c.textMuted }]}>
                  Enter the email you use for Swing. We&apos;ll send you a 6-digit
                  code.
                </ThemedText>
                <AuthField
                  label="Email"
                  value={email}
                  onChangeText={setEmail}
                  placeholder="you@swing.app"
                  keyboardType="email-address"
                  autoComplete="email"
                />
              </>
            ) : (
              <>
                <ThemedText style={[styles.copy, { color: c.textMuted }]}>
                  If there&apos;s a Swing account for{' '}
                  <ThemedText style={[styles.copyStrong, { color: c.text }]}>
                    {email.trim()}
                  </ThemedText>
                  , we sent it a code. It works for 15 minutes. Check your spam
                  folder too.
                </ThemedText>
                <AuthField
                  label="6-digit code"
                  value={code}
                  onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  keyboardType="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                />
                <AuthField
                  label="New password"
                  value={password}
                  onChangeText={setPassword}
                  placeholder="At least 8 characters"
                  secureTextEntry={!showPassword}
                  autoComplete="password-new"
                  rightAdornment={
                    <Pressable onPress={() => setShowPassword((s) => !s)} hitSlop={8}>
                      <Ionicons
                        name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={18}
                        color={c.textMuted}
                      />
                    </Pressable>
                  }
                />
              </>
            )}

            {error ? (
              <View
                style={[
                  styles.errorBox,
                  { backgroundColor: c.tintMuted, borderColor: c.danger + '33' },
                ]}
              >
                <Ionicons name="alert-circle-outline" size={16} color={c.danger} />
                <ThemedText style={[styles.errorText, { color: c.danger }]}>
                  {error}
                </ThemedText>
              </View>
            ) : null}
            <DevErrorFootnote error={debugErr} />

            {step === 'email' ? (
              <PrimaryButton
                label="Send code"
                enabled={canSend}
                busy={busy}
                onPress={sendCode}
                c={c}
              />
            ) : (
              <>
                <PrimaryButton
                  label="Set new password"
                  enabled={canReset}
                  busy={busy}
                  onPress={submitReset}
                  c={c}
                />
                <View style={styles.linksRow}>
                  <Pressable
                    onPress={() => {
                      setStep('email');
                      setCode('');
                      setError(null);
                    }}
                    hitSlop={6}
                    disabled={busy}
                  >
                    <ThemedText style={[styles.link, { color: c.textMuted }]}>
                      Change email
                    </ThemedText>
                  </Pressable>
                  <Pressable
                    onPress={sendCode}
                    hitSlop={6}
                    disabled={busy || resendIn > 0}
                  >
                    <ThemedText
                      style={[
                        styles.link,
                        { color: resendIn > 0 ? c.textSubtle : c.tint },
                      ]}
                    >
                      {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
                    </ThemedText>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function PrimaryButton({
  label,
  enabled,
  busy,
  onPress,
  c,
}: {
  label: string;
  enabled: boolean;
  busy: boolean;
  onPress: () => void;
  c: (typeof Colors)['light'];
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!enabled}
      style={({ pressed }) => [
        styles.primaryBtn,
        {
          backgroundColor: enabled ? c.tint : c.borderStrong,
          opacity: pressed && enabled ? 0.85 : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color="#fff" />
      ) : (
        <ThemedText style={styles.primaryBtnText}>{label}</ThemedText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  topBar: {
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.md,
  },
  formCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radii.lg,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.lg,
  },
  title: { fontSize: 22, fontWeight: '700', marginBottom: Spacing.sm },
  copy: { fontSize: 14, lineHeight: 20, marginBottom: Spacing.lg },
  copyStrong: { fontSize: 14, fontWeight: '600' },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: Spacing.xs,
    marginBottom: Spacing.md,
  },
  errorText: { fontSize: 12, flex: 1 },
  primaryBtn: {
    height: 50,
    borderRadius: Radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.sm,
  },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  linksRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: Spacing.lg,
  },
  link: { fontSize: 13, fontWeight: '600' },
});
