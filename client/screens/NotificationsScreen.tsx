/**
 * Notifications screen — opened by tapping the bell on the home header.
 *
 * Lists every event that ever happened to the user (plane accepts,
 * incoming planes, reactions, friend events, system messages).
 * Mocked for MVP; the data model matches what Firestore would emit so
 * swapping the source is the only change needed later.
 */

import { Ionicons } from '@/lib/native/vector-icons';
import { useRouter } from '@/lib/router';
import { useEffect } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Colors, PRESSED_OPACITY, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useNotifications } from '@/lib/notifications-context';
import type { Notification, NotificationKind } from '@/types/notification';

export default function NotificationsScreen() {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const router = useRouter();
  const { notifications, markRead, markAllRead, dismiss, clearAll, refresh } =
    useNotifications();

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Mark everything as read once the user lands here, mirroring how
  // Instagram clears the activity badge as soon as you open it.
  useEffect(() => {
    markAllRead();
  }, [markAllRead]);

  const handleOpen = (n: Notification) => {
    markRead(n.id);
    if (n.deepLink) {
      router.push(n.deepLink as Parameters<typeof router.push>[0]);
    }
  };

  const empty = notifications.length === 0;

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.root, { backgroundColor: c.background }]}
    >
      {/* Nav bar — iOS: back chevron, centred headline, text action */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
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
          Activity
        </ThemedText>
        <Pressable
          onPress={() => clearAll()}
          hitSlop={12}
          disabled={empty}
          style={({ pressed }) => [
            styles.headerSide,
            styles.headerRight,
            pressed && { opacity: PRESSED_OPACITY },
          ]}
        >
          <ThemedText
            variant="body"
            numberOfLines={1}
            style={{ color: empty ? c.textSubtle : c.tint }}
          >
            Clear all
          </ThemedText>
        </Pressable>
      </View>

      {empty ? (
        <View style={styles.empty}>
          <Ionicons
            name="notifications-off-outline"
            size={56}
            color={c.textSubtle}
            style={styles.emptyIcon}
          />
          <ThemedText variant="title2" style={styles.center}>
            No Activity Yet
          </ThemedText>
          <ThemedText
            variant="body"
            style={[styles.center, { color: c.textMuted }]}
          >
            Activity from your planes and chats will show up here.
          </ThemedText>
        </View>
      ) : (
        <FlatList
          data={notifications}
          keyExtractor={(n) => n.id}
          renderItem={({ item }) => (
            <NotificationRow
              notification={item}
              onPress={() => handleOpen(item)}
              onDismiss={() => dismiss(item.id)}
            />
          )}
          ItemSeparatorComponent={() => (
            <View style={[styles.separator, { backgroundColor: c.border }]} />
          )}
          contentContainerStyle={styles.listContent}
        />
      )}
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------

const ICON_SIZE = 40;

function NotificationRow({
  notification,
  onPress,
  onDismiss,
}: {
  notification: Notification;
  onPress: () => void;
  onDismiss: () => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];

  const { icon, tint } = iconFor(notification.kind, c);

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: c.surfaceAlt },
      ]}
    >
      {/* Unread dot sits in the leading gutter, like Mail. */}
      <View style={styles.dotSlot}>
        {!notification.read ? (
          <View style={[styles.unreadDot, { backgroundColor: c.tint }]} />
        ) : null}
      </View>

      <View style={[styles.iconWrap, { backgroundColor: tint + '1F' }]}>
        <Ionicons name={icon} size={20} color={tint} />
      </View>

      <View style={styles.rowText}>
        <View style={styles.titleLine}>
          <ThemedText
            variant="subheadline"
            style={styles.rowTitle}
            numberOfLines={2}
          >
            {notification.title}
          </ThemedText>
          <ThemedText variant="footnote" style={{ color: c.textMuted }}>
            {timeAgo(notification.createdAt)}
          </ThemedText>
        </View>
        {notification.body ? (
          <ThemedText
            variant="subheadline"
            style={{ color: c.textMuted }}
            numberOfLines={2}
          >
            {notification.body}
          </ThemedText>
        ) : null}
      </View>

      <Pressable
        onPress={onDismiss}
        hitSlop={10}
        accessibilityLabel="Dismiss"
        style={({ pressed }) => [
          styles.dismiss,
          pressed && { opacity: PRESSED_OPACITY },
        ]}
      >
        <Ionicons name="close" size={16} color={c.textSubtle} />
      </Pressable>
    </Pressable>
  );
}

function iconFor(
  kind: NotificationKind,
  c: (typeof Colors)['light'],
): { icon: keyof typeof Ionicons.glyphMap; tint: string } {
  switch (kind) {
    case 'plane-received':
      return { icon: 'paper-plane-outline', tint: c.tint };
    case 'plane-accepted':
      return { icon: 'checkmark-circle-outline', tint: c.success };
    case 'plane-rejected':
      return { icon: 'close-circle-outline', tint: c.danger };
    case 'message':
      return { icon: 'chatbubble-outline', tint: c.tint };
    case 'reaction':
      return { icon: 'heart-outline', tint: c.danger };
    case 'friend-online':
      return { icon: 'sparkles-outline', tint: c.success };
    case 'system':
      return { icon: 'information-circle-outline', tint: c.textMuted };
  }
}

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.round(ms / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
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
    minWidth: 72,
    height: 44,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  headerRight: { alignItems: 'flex-end', paddingRight: Spacing.sm },
  title: { flex: 1, textAlign: 'center' },
  listContent: {
    paddingBottom: Spacing['2xl'],
  },
  // Inset to the text column: dot gutter (8 + 12) + icon (40) + gap (12).
  separator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: Spacing.sm + Spacing.md + ICON_SIZE + Spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingLeft: Spacing.sm,
    paddingRight: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  dotSlot: {
    width: Spacing.md,
    height: ICON_SIZE,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  unreadDot: { width: 8, height: 8, borderRadius: 4 },
  iconWrap: {
    width: ICON_SIZE,
    height: ICON_SIZE,
    borderRadius: ICON_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: Spacing.md,
  },
  rowText: { flex: 1, gap: 2, minWidth: 0 },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
  },
  rowTitle: { flex: 1, fontWeight: '600' },
  dismiss: { paddingTop: 2, paddingLeft: Spacing.sm },

  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing['2xl'],
    paddingBottom: Spacing['3xl'],
  },
  emptyIcon: { marginBottom: Spacing.sm },
  center: { textAlign: 'center' },
});
