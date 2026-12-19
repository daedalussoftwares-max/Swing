/**
 * Settings screen — opened from the profile tab.
 *
 * MVP toggles:
 *   - Sound effects        (mock — wired to `useUserSettings`)
 *   - Push notifications   (mock)
 *   - Dark mode            (overrides system theme)
 *   - Account deletion     (red, confirmation-guarded)
 *
 * Reads/writes to `UserSettingsContext`. Persistence (SecureStore)
 * is a follow-up.
 */

import { Ionicons } from '@/lib/native/vector-icons';
import { useRouter } from '@/lib/router';
import { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BlockingLoader } from '@/components/blocking-loader';
import { ThemedText } from '@/components/themed-text';
import { Colors, PRESSED_OPACITY, Radii, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { humanizeAuthError, useAuth } from '@/lib/auth-context';
import { LEGAL_URLS, openLegalPage, SUPPORT_EMAIL } from '@/lib/legal-links';
import { useUserSettings } from '@/lib/user-settings-context';

export default function SettingsScreen() {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const router = useRouter();
  const {
    sound,
    setSound,
    pushNotifications,
    setPushNotifications,
    themePref,
    setThemePref,
    user,
    deleteAccount,
  } = useUserSettings();
  const { signOut, deleteAccountRemote } = useAuth();
  const [deleting, setDeleting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const busy = deleting || signingOut;

  const isDarkMode = themePref === 'dark';

  const handleToggleDark = (next: boolean) => {
    setThemePref(next ? 'dark' : 'light');
  };

  const handleResetTheme = () => {
    setThemePref('system');
  };

  const confirmDelete = () => {
    Alert.alert(
      'Delete your account?',
      "This will permanently remove your profile, chats and planes. You can't undo this.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setDeleting(true);
            try {
              await deleteAccountRemote();
              deleteAccount();
              Alert.alert(
                'Account deleted',
                'Your account and data have been permanently removed.',
              );
            } catch (e) {
              Alert.alert(
                'Could not delete',
                humanizeAuthError(
                  e,
                  'Something went wrong. Try again when you are back online.',
                ),
              );
            } finally {
              setDeleting(false);
            }
          },
        },
      ],
    );
  };

  const pageBg = scheme === 'dark' ? c.background : c.surfaceAlt;

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.root, { backgroundColor: pageBg }]}
    >
      {/* Nav bar — standard iOS: back chevron, centred headline title */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={({ pressed }) => [
            styles.headerSide,
            pressed && { opacity: PRESSED_OPACITY },
          ]}
        >
          <Ionicons name="chevron-back" size={28} color={c.tint} />
        </Pressable>
        <ThemedText variant="headline" style={styles.title}>
          Settings
        </ThemedText>
        <View style={styles.headerSide} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        scrollEnabled={!busy}
      >
        {/* Account card */}
        <View style={[styles.accountCard, { backgroundColor: c.surface }]}>
          <View style={[styles.accountAvatar, { backgroundColor: c.tintMuted }]}>
            <ThemedText
              variant="title2"
              style={{ color: c.tintPressed }}
            >
              {user.name.charAt(0).toUpperCase()}
            </ThemedText>
          </View>
          <View style={styles.accountText}>
            <ThemedText variant="title3" numberOfLines={1}>
              {user.name}
            </ThemedText>
            <ThemedText
              variant="subheadline"
              style={{ color: c.textMuted }}
              numberOfLines={1}
            >
              @{user.username} · joined {new Date(user.joinedAt).toLocaleDateString()}
            </ThemedText>
          </View>
        </View>

        {/* Preferences */}
        <Section title="Preferences">
          <ToggleRow
            icon="volume-high"
            iconBg="#FF2D55"
            label="Sounds"
            description="Tap & send feedback inside Swing"
            value={sound}
            onValueChange={setSound}
          />
          <ToggleRow
            icon="notifications"
            iconBg="#FF3B30"
            label="Push notifications"
            description="New planes, accepts, reactions"
            value={pushNotifications}
            onValueChange={setPushNotifications}
          />
          <ToggleRow
            icon="moon"
            iconBg="#5856D6"
            label="Dark mode"
            description={
              themePref === 'system'
                ? 'Following system'
                : isDarkMode
                  ? 'On'
                  : 'Off'
            }
            value={isDarkMode}
            onValueChange={handleToggleDark}
            last={themePref === 'system'}
          />
          {themePref !== 'system' ? (
            <Pressable
              onPress={handleResetTheme}
              style={({ pressed }) => [
                styles.row,
                pressed && { backgroundColor: c.surfaceAlt },
              ]}
            >
              <View style={styles.iconSpacer} />
              <View style={styles.rowBody}>
                <ThemedText variant="body" style={{ color: c.tint }}>
                  Reset to system theme
                </ThemedText>
              </View>
            </Pressable>
          ) : null}
        </Section>

        {/* Privacy / support */}
        <Section title="About">
          <ListRow
            icon="lock-closed"
            iconBg="#007AFF"
            label="Privacy policy"
            onPress={() => void openLegalPage(LEGAL_URLS.privacy)}
          />
          <ListRow
            icon="document-text"
            iconBg="#8E8E93"
            label="Terms of service"
            onPress={() => void openLegalPage(LEGAL_URLS.terms)}
          />
          <ListRow
            icon="help-circle"
            iconBg="#34C759"
            label="Help & feedback"
            last
            onPress={() =>
              Alert.alert(
                'Help & feedback',
                `Email us at ${SUPPORT_EMAIL} — we read everything.`,
                [
                  { text: 'Close', style: 'cancel' },
                  {
                    text: 'Send email',
                    onPress: () =>
                      void openLegalPage(`mailto:${SUPPORT_EMAIL}?subject=Swing%20feedback`),
                  },
                ],
              )
            }
          />
        </Section>

        {/* Account */}
        <Section title="Account">
          <ListRow
            label="Log out"
            destructive
            onPress={() =>
              Alert.alert(
                'Log out?',
                "You'll need to sign in again with your email.",
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Log out',
                    style: 'destructive',
                    onPress: async () => {
                      setSigningOut(true);
                      try {
                        await signOut();
                        // AuthGuard redirects to /(auth)/splash.
                      } finally {
                        setSigningOut(false);
                      }
                    },
                  },
                ],
              )
            }
          />
          <ListRow
            label="Delete account"
            destructive
            last
            onPress={confirmDelete}
          />
        </Section>

        <View style={styles.footer}>
          <ThemedText variant="footnote" style={{ color: c.textMuted }}>
            Swing · v0.1.0
          </ThemedText>
        </View>
      </ScrollView>

      <BlockingLoader
        visible={busy}
        message={deleting ? 'Deleting account…' : 'Signing out…'}
      />
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------

const ICON_TILE = 29;

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  return (
    <View style={styles.section}>
      <ThemedText
        variant="footnote"
        style={[styles.sectionTitle, { color: c.textMuted }]}
      >
        {title}
      </ThemedText>
      <View style={[styles.sectionCard, { backgroundColor: c.surface }]}>
        {children}
      </View>
    </View>
  );
}

function IconTile({
  icon,
  bg,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  bg: string;
}) {
  return (
    <View style={[styles.iconTile, { backgroundColor: bg }]}>
      <Ionicons name={icon} size={17} color="#FFFFFF" />
    </View>
  );
}

function ToggleRow({
  icon,
  iconBg,
  label,
  description,
  value,
  onValueChange,
  last,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  iconBg: string;
  label: string;
  description?: string;
  value: boolean;
  onValueChange: (v: boolean) => void;
  last?: boolean;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  return (
    <View style={styles.row}>
      <IconTile icon={icon} bg={iconBg} />
      <View
        style={[
          styles.rowBody,
          !last && styles.rowSeparator,
          !last && { borderBottomColor: c.border },
        ]}
      >
        <View style={styles.rowText}>
          <ThemedText variant="body">{label}</ThemedText>
          {description ? (
            <ThemedText variant="footnote" style={{ color: c.textMuted }}>
              {description}
            </ThemedText>
          ) : null}
        </View>
        <Switch
          value={value}
          onValueChange={onValueChange}
          trackColor={{ false: c.borderStrong, true: c.success }}
          thumbColor="#FFFFFF"
          ios_backgroundColor={c.borderStrong}
        />
      </View>
    </View>
  );
}

function ListRow({
  icon,
  iconBg,
  label,
  destructive,
  last,
  onPress,
}: {
  icon?: keyof typeof Ionicons.glyphMap;
  iconBg?: string;
  label: string;
  destructive?: boolean;
  last?: boolean;
  onPress: () => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: c.surfaceAlt },
      ]}
    >
      {icon && iconBg ? <IconTile icon={icon} bg={iconBg} /> : null}
      <View
        style={[
          styles.rowBody,
          !last && styles.rowSeparator,
          !last && { borderBottomColor: c.border },
        ]}
      >
        <ThemedText
          variant="body"
          style={[styles.rowText, { color: destructive ? c.danger : c.text }]}
        >
          {label}
        </ThemedText>
        {!destructive ? (
          <Ionicons name="chevron-forward" size={16} color={c.textSubtle} />
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    height: 44,
  },
  headerSide: {
    width: 44,
    height: 44,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  title: { flex: 1, textAlign: 'center' },
  scroll: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    paddingBottom: Spacing['2xl'],
  },

  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: Radii.button,
    marginBottom: Spacing['2xl'],
  },
  accountAvatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accountText: { flex: 1, minWidth: 0, gap: 2 },

  section: { marginBottom: Spacing['2xl'] },
  sectionTitle: {
    marginLeft: Spacing.lg,
    marginBottom: Spacing.sm - 2,
  },
  sectionCard: {
    borderRadius: Radii.button,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: Spacing.lg,
    minHeight: 48,
  },
  iconTile: {
    width: ICON_TILE,
    height: ICON_TILE,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.lg,
  },
  iconSpacer: { width: ICON_TILE, marginRight: Spacing.lg },
  // Separator lives on the row body so the hairline is inset past the icon,
  // exactly like UITableView inset-grouped cells.
  rowBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'stretch',
    gap: Spacing.sm,
    paddingRight: Spacing.lg,
    paddingVertical: Spacing.md - 1,
    minHeight: 48,
  },
  rowSeparator: { borderBottomWidth: StyleSheet.hairlineWidth },
  rowText: { flex: 1, gap: 1 },

  footer: { alignItems: 'center', paddingTop: Spacing.sm },
});
