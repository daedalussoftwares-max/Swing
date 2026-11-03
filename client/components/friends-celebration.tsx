/**
 * Celebration dialog shown the moment a plane is accepted.
 *
 * Shape: a centred modal card with the sender's mini-profile (avatar,
 * name, interests / hashtags) and a "you and {name} are now friends"
 * headline.
 *
 * Behaviour: the dialog is intentionally *passive* — it never auto-
 * navigates the user anywhere. We give them three explicit exits:
 *   - the X button (top-right)        → dismiss, stay where you are
 *   - "Not now" button (secondary)    → dismiss, stay where you are
 *   - "Start chatting" button (primary) → open the new chat thread
 *
 * The actual chat creation has already happened by the time this
 * mounts — this screen only sits between "tap Accept" and "land in
 * chat" so the user can decide if they want to dive in now or later.
 */

import { Ionicons } from '@/lib/native/vector-icons';
import { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { Avatar } from '@/components/avatar';
import { ThemedText } from '@/components/themed-text';
import { Colors, PRESSED_OPACITY, Radii, Spacing, Type } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import type { Sender } from '@/types/plane';

type Props = {
  visible: boolean;
  sender: Sender | null;
  /** Fired when the user closes the dialog without starting a chat
   *  (X button or "Not now"). Host keeps user where they were. */
  onDismiss: () => void;
  /** Fired when the user explicitly opts in to chat now. Host
   *  navigates into the new chat thread. */
  onStartChat: () => void;
};

export function FriendsCelebration({
  visible,
  sender,
  onDismiss,
  onStartChat,
}: Props) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];

  // Card fade / scale — keeps the entrance feeling celebratory.
  const opacity = useSharedValue(0);
  const scale = useSharedValue(0.9);

  useEffect(() => {
    if (!visible) {
      opacity.value = 0;
      scale.value = 0.9;
      return;
    }
    opacity.value = withTiming(1, {
      duration: 220,
      easing: Easing.out(Easing.cubic),
    });
    scale.value = withDelay(
      40,
      withTiming(1, {
        duration: 320,
        easing: Easing.out(Easing.back(1.2)),
      }),
    );
  }, [visible, opacity, scale]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  if (!sender) return null;

  const interests = (sender.interests ?? []).slice(0, 6);

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      statusBarTranslucent
      onRequestClose={onDismiss}
    >
      {/* Tap-outside-to-close — feels natural for a dialog. */}
      <Pressable style={styles.backdrop} onPress={onDismiss}>
        {/* Inner Pressable swallows taps so they don't dismiss the dialog. */}
        <Pressable onPress={() => {}}>
          <Animated.View
            style={[
              styles.card,
              scheme === 'dark' ? styles.cardDark : styles.cardLight,
              { backgroundColor: c.surface, borderColor: c.border },
              cardStyle,
            ]}
          >
            {/* X (close) — top-right corner */}
            <Pressable
              onPress={onDismiss}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [
                styles.closeBtn,
                {
                  backgroundColor: c.surfaceAlt,
                  opacity: pressed ? PRESSED_OPACITY : 1,
                },
              ]}
            >
              <Ionicons name="close" size={16} color={c.textMuted} />
            </Pressable>

            {/* Heart / sparkle topper */}
            <View
              style={[
                styles.sparkleRing,
                { backgroundColor: c.tintMuted, borderColor: c.surface },
              ]}
            >
              <Ionicons name="sparkles" size={20} color={c.tint} />
            </View>

            <View style={styles.avatarWrap}>
              <Avatar
                name={sender.name}
                uri={sender.avatarUrl}
                size={88}
                hasStatus
              />
            </View>

            <ThemedText variant="title2" style={styles.headline}>
              You and {sender.name} are now friends
            </ThemedText>
            <ThemedText
              variant="subheadline"
              style={[styles.sub, { color: c.textMuted }]}
            >
              {sender.city ? `${sender.city} · ` : ''}
              {sender.ageBadge}
              {sender.gender ? ` · ${sender.gender}` : ''}
            </ThemedText>

            {sender.bio ? (
              <ThemedText
                variant="body"
                style={[styles.bio, { color: c.text }]}
                numberOfLines={2}
              >
                {sender.bio}
              </ThemedText>
            ) : null}

            {interests.length > 0 ? (
              <View style={styles.tagsRow}>
                {interests.map((tag) => (
                  <View
                    key={tag}
                    style={[styles.tag, { backgroundColor: c.surfaceAlt }]}
                  >
                    <ThemedText
                      variant="footnote"
                      style={[styles.tagText, { color: c.textMuted }]}
                    >
                      #{tag}
                    </ThemedText>
                  </View>
                ))}
              </View>
            ) : null}

            <ThemedText
              variant="footnote"
              style={[styles.prompt, { color: c.textMuted }]}
            >
              Want to start chatting now?
            </ThemedText>

            <View style={styles.actions}>
              <Pressable
                onPress={onStartChat}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  {
                    backgroundColor: pressed ? c.tintPressed : c.tint,
                  },
                ]}
              >
                <Ionicons name="chatbubble-ellipses" size={18} color="#FFFFFF" />
                <ThemedText variant="headline" style={styles.primaryBtnText}>
                  Start chatting
                </ThemedText>
              </Pressable>
              <Pressable
                onPress={onDismiss}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  { opacity: pressed ? PRESSED_OPACITY : 1 },
                ]}
              >
                <ThemedText variant="body" style={{ color: c.tint }}>
                  Not now
                </ThemedText>
              </Pressable>
            </View>
          </Animated.View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing['2xl'],
    paddingBottom: Spacing.sm,
    borderRadius: 22,
  },
  cardLight: {
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 30,
    shadowOffset: { width: 0, height: 12 },
    elevation: 10,
  },
  cardDark: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  closeBtn: {
    position: 'absolute',
    top: Spacing.md,
    right: Spacing.md,
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  sparkleRing: {
    position: 'absolute',
    top: -20,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarWrap: {
    marginBottom: Spacing.lg,
  },
  headline: {
    textAlign: 'center',
  },
  sub: {
    marginTop: Spacing.xs,
    textAlign: 'center',
  },
  bio: {
    textAlign: 'center',
    marginTop: Spacing.md,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: Spacing.sm - 2,
    marginTop: Spacing.md,
  },
  tag: {
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: 3,
    borderRadius: Radii.pill,
  },
  tagText: { fontWeight: '500' },

  prompt: {
    marginTop: Spacing.xl,
    textAlign: 'center',
  },
  actions: {
    gap: Spacing.xs,
    marginTop: Spacing.md,
    width: '100%',
  },
  primaryBtn: {
    height: 50,
    borderRadius: Radii.button,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  primaryBtnText: {
    ...Type.headline,
    color: '#FFFFFF',
  },
  secondaryBtn: {
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
