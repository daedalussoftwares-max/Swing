/**
 * Plane detail screen — opened by tapping a card in the home carousel.
 *
 * Shows the full sender info + the full (un-trimmed) message + the same
 * accept/reject actions that were on the card. Accepting from here
 * goes straight into the chat thread.
 *
 * Read-only variant:
 *   The same route is reused when opening one of the user's OWN sent
 *   planes from the /planes outbox. In that mode (`?readOnly=1`) we
 *   skip the accept/reject bar and render the recipient + delivery
 *   status instead of the sender.
 */

import { Ionicons } from '@/lib/native/vector-icons';
import * as Haptics from '@/lib/native/haptics';
import { useLocalSearchParams, useRouter } from '@/lib/router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { FriendsCelebration } from '@/components/friends-celebration';
import { ImageViewerModal } from '@/components/image-viewer-modal';
import { describeSentFilters } from '@/components/plane-filter-model';
import {
  FlyingDots,
  passedOnLabel,
  planeStatusMeta,
} from '@/components/plane-status';
import { ThemedText } from '@/components/themed-text';
import { Colors, PRESSED_OPACITY, Radii, Spacing, Type } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useChatsActions } from '@/lib/chats-context';
import { useInboxPlanes } from '@/lib/inbox-planes-context';
import { useSentPlanes } from '@/lib/sent-planes-context';
import type { LiveSentPlane } from '@/lib/planes-mapper';
import type { Plane } from '@/types/plane';
import { withFlag } from '@/lib/countries';

export default function PlaneDetailScreen() {
  const { id, readOnly } = useLocalSearchParams<{
    id: string;
    readOnly?: string;
  }>();
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const pageBg = scheme === 'dark' ? c.background : c.surfaceAlt;
  const router = useRouter();
  const { acceptPlane } = useChatsActions();
  const {
    planes: inboxPlanes,
    accept: acceptInboxPlane,
    reject: rejectInboxPlane,
  } = useInboxPlanes();
  const { sentPlanes } = useSentPlanes();
  // Friends celebration sits between "Accept" and "/chat" — same UX
  // as the home carousel accept. NOTE: this `useState` must live above
  // any early returns or React will yell about hook-order changes.
  const [celebrationChatId, setCelebrationChatId] = useState<string | null>(
    null,
  );
  // Snapshot of the plane being accepted — the inbox removes it
  // optimistically, but we still need it for the celebration dialog.
  const [held, setHeld] = useState<Plane | null>(null);
  const [busy, setBusy] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);

  // Try the inbound mock list first; fall back to the user's own outbox
  // if `readOnly=1` is set (or if the id matches an outgoing plane).
  const incoming = id ? inboxPlanes.find((p) => p.id === id) : undefined;
  const outgoing = id ? sentPlanes.find((p) => p.id === id) : undefined;
  const isReadOnly = readOnly === '1' || (!incoming && !!outgoing);

  if (isReadOnly && outgoing) {
    return <SentPlaneDetail plane={outgoing} />;
  }

  const plane = incoming ?? (held && held.id === id ? held : undefined);
  if (!plane) {
    return (
      <SafeAreaView style={[styles.root, { backgroundColor: pageBg }]}>
        <View style={styles.notFound}>
          <ThemedText variant="body" style={{ color: c.textMuted }}>
            Plane not found.
          </ThemedText>
          <Pressable
            onPress={() => router.back()}
            hitSlop={12}
            style={({ pressed }) => pressed && { opacity: PRESSED_OPACITY }}
          >
            <ThemedText variant="body" style={{ color: c.tint, marginTop: Spacing.md }}>
              Go back
            </ThemedText>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const handleAccept = async () => {
    if (busy) return;
    setBusy(true);
    setHeld(plane);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      const chatId = await acceptInboxPlane(plane.id);
      if (!chatId) {
        setHeld(null);
        return;
      }
      const chat = await acceptPlane(plane, chatId);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCelebrationChatId(chat.id);
    } catch {
      // Inbox rolled the plane back; stay on screen.
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setHeld(null);
    } finally {
      setBusy(false);
    }
  };

  const dismissCelebration = () => {
    // Cancel-style exit — drop the dialog and bounce back to home.
    // The chat has already been created, so the user can find it in
    // the Chats tab later.
    setCelebrationChatId(null);
    router.back();
  };

  const startCelebrationChat = () => {
    if (!celebrationChatId) return;
    const chatId = celebrationChatId;
    setCelebrationChatId(null);
    // Replace so the back button from chat lands on home, not on this
    // intermediate detail screen.
    router.replace(`/chat/${chatId}`);
  };

  const handleReject = () => {
    if (busy) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    // Leave first; the inbox drops the plane optimistically (and restores
    // it on the home carousel if the request fails).
    router.back();
    rejectInboxPlane(plane.id).catch(() => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    });
  };

  const openProfile = () => {
    router.push(`/profile/${plane.sender.id}`);
  };

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.root, { backgroundColor: pageBg }]}
    >
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={({ pressed }) => [
            styles.headerBtn,
            pressed && { opacity: PRESSED_OPACITY },
          ]}
        >
          <Ionicons name="chevron-back" size={28} color={c.tint} />
        </Pressable>
        <ThemedText variant="headline">Paper plane</ThemedText>
        <View style={styles.headerBtn} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Sender card (tap → profile) */}
        <Pressable
          onPress={openProfile}
          style={({ pressed }) => [
            styles.senderCard,
            { backgroundColor: pressed ? c.border : c.surface },
          ]}
        >
          {/* Photo → full screen; the rest of the row → profile. */}
          <Avatar
            uri={plane.sender.avatarUrl}
            name={plane.sender.name}
            size={52}
            onPress={plane.sender.avatarUrl ? () => setPhotoOpen(true) : undefined}
          />
          <View style={styles.senderText}>
            <ThemedText variant="headline" numberOfLines={1}>
              {plane.sender.name}
            </ThemedText>
            <ThemedText
              variant="subheadline"
              style={[styles.senderMeta, { color: c.textMuted }]}
            >
              {[
                plane.sender.ageBadge || null,
                plane.sender.distanceKm > 0 ? `${plane.sender.distanceKm} km away` : null,
                [plane.sender.city, plane.sender.country ? withFlag(plane.sender.country) : null].filter(Boolean).join(', ') || null,
              ]
                .filter(Boolean)
                .join(' · ') || 'On Swing'}
            </ThemedText>
          </View>
          <Ionicons name="chevron-forward" size={17} color={c.textSubtle} />
        </Pressable>

        {/* The plane "paper" itself */}
        <Animated.View
          entering={FadeInDown.springify().damping(15)}
          style={[
            styles.paper,
            scheme === 'dark' ? styles.paperDark : styles.paperLight,
            { backgroundColor: c.surface, borderColor: c.border },
          ]}
        >
          <View style={styles.paperIconWrap}>
            <View style={[styles.paperIcon, { backgroundColor: c.tintMuted }]}>
              <Ionicons name="paper-plane" size={22} color={c.tint} />
            </View>
          </View>
          <ThemedText style={styles.message}>{plane.message}</ThemedText>

          <View style={[styles.divider, { backgroundColor: c.border }]} />

          <ThemedText
            variant="footnote"
            style={[styles.timestamp, { color: c.textMuted }]}
          >
            Sent {timeAgo(plane.sentAt)}
          </ThemedText>
        </Animated.View>
      </ScrollView>

      {/* Bottom action bar */}
      <View
        style={[
          styles.actionBar,
          { borderTopColor: c.border, backgroundColor: pageBg },
        ]}
      >
        <SpringButton
          onPress={handleReject}
          disabled={busy}
          style={[
            styles.actionButton,
            { backgroundColor: scheme === 'dark' ? c.surfaceAlt : c.surface },
          ]}
        >
          <Ionicons name="close" size={22} color={c.text} />
          <ThemedText variant="headline" style={{ color: c.text }}>
            Pass it on
          </ThemedText>
        </SpringButton>
        <SpringButton
          onPress={handleAccept}
          disabled={busy}
          style={[
            styles.actionButton,
            { backgroundColor: c.success, opacity: busy ? 0.6 : 1 },
          ]}
        >
          <Ionicons name="checkmark" size={22} color="#FFFFFF" />
          <ThemedText variant="headline" style={{ color: '#FFFFFF' }}>
            Accept
          </ThemedText>
        </SpringButton>
      </View>

      {/* Friends dialog — user picks whether to open the chat now or
          dismiss and continue browsing. No auto-navigation. */}
      <FriendsCelebration
        visible={celebrationChatId !== null}
        sender={plane.sender}
        onDismiss={dismissCelebration}
        onStartChat={startCelebrationChat}
      />

      {photoOpen && plane.sender.avatarUrl ? (
        <ImageViewerModal
          uri={plane.sender.avatarUrl}
          align="top"
          onClose={() => setPhotoOpen(false)}
        />
      ) : null}
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Read-only variant — used when the user opens one of their OWN sent
// planes from the outbox. No accept/reject; just the message + status.
// ---------------------------------------------------------------------------

function SentPlaneDetail({ plane }: { plane: LiveSentPlane }) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const pageBg = scheme === 'dark' ? c.background : c.surfaceAlt;
  const router = useRouter();
  const meta = planeStatusMeta(plane, c);
  const passed = passedOnLabel(plane);

  const searching = plane.status === 'flying';
  const recipientName = plane.recipient?.name ?? plane.recipientName;
  const recipientLocation = plane.recipient?.location;
  const recipientId = searching ? undefined : plane.recipient?.id;
  const filterLabel = describeSentFilters(plane.filters);
  const live = plane.status === 'flying' || plane.status === 'pending';
  const expiresIn = live && plane.expiresAt ? timeUntil(plane.expiresAt) : null;

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.root, { backgroundColor: pageBg }]}
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={({ pressed }) => [
            styles.headerBtn,
            pressed && { opacity: PRESSED_OPACITY },
          ]}
        >
          <Ionicons name="chevron-back" size={28} color={c.tint} />
        </Pressable>
        <ThemedText variant="headline">Your plane</ThemedText>
        <View style={styles.headerBtn} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Status / recipient card — tap → profile when delivered. */}
        <Pressable
          onPress={
            recipientId ? () => router.push(`/profile/${recipientId}`) : undefined
          }
          disabled={!recipientId}
          style={({ pressed }) => [
            styles.senderCard,
            {
              backgroundColor: pressed && recipientId ? c.border : c.surface,
            },
          ]}
        >
          <View style={[styles.avatar, { backgroundColor: meta.tint + '1F' }]}>
            {searching || !recipientName ? (
              <Ionicons name={meta.icon} size={22} color={meta.tint} />
            ) : (
              <ThemedText variant="title3" style={{ color: meta.tint }}>
                {recipientName.charAt(0).toUpperCase()}
              </ThemedText>
            )}
          </View>
          <View style={styles.senderText}>
            <View style={styles.statusRow}>
              <ThemedText variant="headline" style={[styles.statusLabel, { color: meta.tint }]}>
                {meta.label}
              </ThemedText>
              {meta.animated ? <FlyingDots color={meta.tint} /> : null}
            </View>
            <ThemedText
              variant="subheadline"
              style={[styles.senderMeta, { color: c.textMuted }]}
            >
              {searching
                ? 'Looking for the right person to catch it'
                : [recipientLocation, passed].filter(Boolean).join(' · ') ||
                  'Waiting on their reply'}
            </ThemedText>
          </View>
          {recipientId ? (
            <Ionicons name="chevron-forward" size={17} color={c.textSubtle} />
          ) : null}
        </Pressable>

        {/* The paper itself */}
        <Animated.View
          entering={FadeInDown.springify().damping(15)}
          style={[
            styles.paper,
            scheme === 'dark' ? styles.paperDark : styles.paperLight,
            { backgroundColor: c.surface, borderColor: c.border },
          ]}
        >
          <View style={styles.paperIconWrap}>
            <View style={[styles.paperIcon, { backgroundColor: c.tintMuted }]}>
              <Ionicons name="paper-plane" size={22} color={c.tint} />
            </View>
          </View>
          <ThemedText style={styles.message}>{plane.message}</ThemedText>

          <View style={[styles.divider, { backgroundColor: c.border }]} />

          <ThemedText
            variant="footnote"
            style={[styles.timestamp, { color: c.textMuted }]}
          >
            Sent {timeAgo(plane.sentAt)}
            {plane.respondedAt && plane.status === 'accepted'
              ? ` · accepted ${timeAgo(plane.respondedAt)}`
              : ''}
            {expiresIn ? ` · expires in ${expiresIn}` : ''}
          </ThemedText>
        </Animated.View>

        {/* Journey stats */}
        <View style={styles.group}>
          <ThemedText
            variant="footnote"
            style={[styles.groupHeader, { color: c.textMuted }]}
          >
            Journey
          </ThemedText>
          <View style={[styles.filtersCard, { backgroundColor: c.surface }]}>
            <View style={styles.filtersChips}>
              <FilterChip
                icon="airplane-outline"
                label={`${plane.hops ?? 0} ${(plane.hops ?? 0) === 1 ? 'stop' : 'stops'}`}
              />
              <FilterChip
                icon="return-up-forward-outline"
                label={passed ?? 'Not passed on yet'}
              />
              {filterLabel ? <FilterChip icon="options-outline" label={filterLabel} /> : (
                <FilterChip icon="earth-outline" label="Anyone, anywhere" />
              )}
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function FilterChip({
  icon,
  label,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  return (
    <View
      style={[styles.filterChip, { backgroundColor: c.surfaceAlt }]}
    >
      <Ionicons name={icon} size={13} color={c.textMuted} />
      <ThemedText variant="footnote" style={{ color: c.text }}>
        {label}
      </ThemedText>
    </View>
  );
}

function SpringButton({
  onPress,
  disabled,
  style,
  children,
}: {
  onPress: () => void;
  disabled?: boolean;
  style: React.ComponentProps<typeof Animated.View>['style'];
  children: React.ReactNode;
}) {
  const press = useSharedValue(1);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: press.value }],
  }));
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      onPressIn={() => {
        press.value = withSpring(0.94, { damping: 15, stiffness: 400 });
      }}
      onPressOut={() => {
        press.value = withSpring(1, { damping: 10, stiffness: 260 });
      }}
      style={styles.springWrap}
    >
      <Animated.View style={[style, animStyle]}>{children}</Animated.View>
    </Pressable>
  );
}

function timeUntil(iso: string): string | null {
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m`;
  return `${Math.round(mins / 60)}h`;
}

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.round(ms / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return `${days}d ago`;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 44,
    paddingHorizontal: Spacing.xs,
  },
  headerBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl,
    gap: Spacing.xl,
  },
  senderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radii.button,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  senderText: {
    flex: 1,
  },
  statusLabel: {
    flexShrink: 1,
  },
  senderMeta: {
    marginTop: 2,
  },
  paper: {
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.lg,
    borderRadius: 22,
  },
  paperLight: {
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  paperDark: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  paperIconWrap: {
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  paperIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    ...Type.body,
    lineHeight: 26,
    textAlign: 'center',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginTop: Spacing.xl,
  },
  timestamp: {
    textAlign: 'center',
    marginTop: Spacing.md,
  },
  actionBar: {
    flexDirection: 'row',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    height: 50,
    borderRadius: Radii.button,
  },
  springWrap: { flex: 1 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs + 2 },
  notFound: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Read-only variant
  group: {
    gap: Spacing.sm - 2,
  },
  groupHeader: {
    textTransform: 'uppercase',
    paddingHorizontal: Spacing.lg,
  },
  filtersCard: {
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radii.button,
  },
  filtersChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm + 2,
    paddingVertical: Spacing.xs,
    borderRadius: Radii.pill,
  },
});
