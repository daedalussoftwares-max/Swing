/**
 * Home screen — the inbox of received paper planes.
 *
 * Layout:
 *   ┌─────────────────────────────┐
 *   │ Swing ✈            🔔(3)    │  header
 *   │                             │
 *   │  ←  ┌────────────────┐  →   │  card carousel (fixed height)
 *   │     │   plane card   │      │  swipe between cards
 *   │     └────────────────┘      │
 *   │     ─── • • • • ───         │  animated page dots (smooth slide)
 *   │                             │
 *   └─────────────────────────────┘
 *
 * Card carousel uses a horizontal `Animated.FlatList`. `scrollX` (shared
 * value) drives the page-dot animation in real time so the active dot
 * smoothly slides between positions, not snap.
 */

import { Ionicons } from '@/lib/native/vector-icons';
import * as Haptics from '@/lib/native/haptics';
import { Image } from '@/lib/native/image';
import { useFocusEffect, useRouter } from '@/lib/router';
import { useIsFocused } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FlatList,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  interpolateColor,
  type SharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FriendsCelebration } from '@/components/friends-celebration';
import { PlaneCard } from '@/components/plane-card';
import { TabNavHeader } from '@/components/tab-nav-header';
import { TabSwipeRegion } from '@/components/tab-swipe-region';
import { ThemedText } from '@/components/themed-text';
import { WelcomeDialog } from '@/components/welcome-dialog';
import { Colors, PRESSED_OPACITY, Spacing, Type } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTabFocusFade } from '@/hooks/use-tab-focus-fade';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useAuth } from '@/lib/auth-context';
import { useChatsActions } from '@/lib/chats-context';
import { useInboxPlanes } from '@/lib/inbox-planes-context';
import { useNotifications } from '@/lib/notifications-context';
import { runFirstTimePermissionFlow } from '@/lib/permissions';
import { useSentPlanes } from '@/lib/sent-planes-context';
import { useUserSettings } from '@/lib/user-settings-context';
import type { Plane } from '@/types/plane';

/**
 * Per-user "we've already shown the welcome dialog" set. Persisted in
 * AsyncStorage so the dialog appears exactly once for a given account,
 * surviving app relaunches and hot reloads. Stored as an array of
 * user ids; we keep it tiny by design.
 */
const WELCOME_SEEN_KEY = 'swing/v1/home/welcome-seen';

async function readWelcomeSeen(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(WELCOME_SEEN_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

async function markWelcomeSeen(userId: string): Promise<void> {
  try {
    const list = await readWelcomeSeen();
    if (!list.includes(userId)) {
      list.push(userId);
      await AsyncStorage.setItem(WELCOME_SEEN_KEY, JSON.stringify(list));
    }
  } catch {
    /* best-effort */
  }
}

const AnimatedFlatList = Animated.createAnimatedComponent(FlatList<Plane>);

const CARD_HORIZONTAL_PADDING = Spacing.lg;
const CARD_AREA_HEIGHT = 480;

export default function HomeScreen() {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const { width } = useWindowDimensions();
  const listRef = useRef<FlatList<Plane>>(null);
  const [index, setIndex] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const fadeStyle = useTabFocusFade();
  const router = useRouter();
  const { acceptPlane } = useChatsActions();
  const {
    planes: inboxPlanes,
    refresh: refreshInbox,
    accept: acceptInboxPlane,
    reject: rejectInboxPlane,
    markAllSeen,
  } = useInboxPlanes();
  // Planes on screen count as seen — clears the Home tab dot.
  const isFocused = useIsFocused();
  useEffect(() => {
    if (isFocused) markAllSeen();
  }, [isFocused, markAllSeen]);
  const { unreadCount, refresh: refreshNotifications } = useNotifications();
  const { total: sentTotal } = useSentPlanes();

  useFocusEffect(
    useCallback(() => {
      void refreshInbox();
      void refreshNotifications();
      const id = setInterval(() => {
        void refreshInbox();
      }, 12_000);
      return () => clearInterval(id);
    }, [refreshInbox, refreshNotifications]),
  );
  const { user } = useUserSettings();
  // The seen-set is keyed by the *auth* account id (e.g. "u_17xxxxxx")
  // and NOT by the local user-settings id (which is always 'me' until
  // user-settings gets persisted per-account). Keying by auth id is
  // what makes the dialog show once per real account rather than once
  // ever across all signups on this device.
  const auth = useAuth();
  const authUserId = auth.status === 'signed-in' ? auth.user.id : null;

  // Welcome dialog — shown exactly once per auth account (persisted in
  // AsyncStorage). We delay the open slightly so it doesn't fight
  // the home tab's mount animations, and we *don't* set
  // `showWelcome=true` synchronously; instead we wait for the
  // AsyncStorage read so we never flash the dialog and then hide it.
  const [showWelcome, setShowWelcome] = useState(false);
  useEffect(() => {
    if (!authUserId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    (async () => {
      const seen = await readWelcomeSeen();
      if (cancelled) return;
      if (!seen.includes(authUserId)) {
        timer = setTimeout(() => {
          if (!cancelled) setShowWelcome(true);
        }, 500);
      }
    })();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [authUserId]);

  const closeWelcome = () => {
    setShowWelcome(false);
    if (authUserId) void markWelcomeSeen(authUserId);
    // Kick off the (sequenced, idempotent) notifications + location
    // permission flow. It's fire-and-forget — the UI doesn't block on
    // the prompt outcomes; we'll re-check granted state lazily when
    // the features that need them are actually used.
    void runFirstTimePermissionFlow();
  };
  // Locally rejected ids; combined with accepted-sender ids (derived from
  // `chats`) to filter the inbox. Using `chats` as part of the source of
  // truth means accepts done from the plane-detail screen also propagate
  // back here automatically.
  const visiblePlanes = inboxPlanes;

  const openPlane = useCallback(
    (plane: Plane) => {
      router.push(`/plane/${plane.id}`);
    },
    [router],
  );

  const openProfile = useCallback(
    (plane: Plane) => {
      router.push(`/profile/${plane.sender.id}`);
    },
    [router],
  );

  // Friends-celebration overlay shown for 3s between "tap Accept" and
  // "land in chat". The chat itself is created synchronously; we just
  // hold the celebration card on screen before navigating.
  const [celebrationFor, setCelebrationFor] = useState<{
    plane: Plane;
    chatId: string;
  } | null>(null);

  // The card has already played its fly-off + haptic by the time these
  // run; the inbox context removes the plane optimistically and rolls
  // back if the request fails.
  const visibleCount = visiblePlanes.length;
  const clampIndexAfterRemoval = useCallback(() => {
    setIndex((i) => Math.max(0, Math.min(i, visibleCount - 2)));
  }, [visibleCount]);

  const handleAccept = useCallback(
    async (plane: Plane) => {
      clampIndexAfterRemoval();
      try {
        const chatId = await acceptInboxPlane(plane.id);
        if (!chatId) return;
        const chat = await acceptPlane(plane, chatId);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setCelebrationFor({ plane, chatId: chat.id });
      } catch {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        void refreshInbox();
      }
    },
    [acceptInboxPlane, acceptPlane, refreshInbox, clampIndexAfterRemoval],
  );

  const dismissCelebration = () => {
    // Cancel-style exit — close the dialog, stay on home. The chat
    // thread has already been created, so the user can find it later
    // from the Chats tab whenever they're ready.
    setCelebrationFor(null);
  };

  const startCelebrationChat = () => {
    if (!celebrationFor) return;
    const { chatId } = celebrationFor;
    setCelebrationFor(null);
    router.push(`/chat/${chatId}`);
  };

  const handleReject = useCallback(
    async (plane: Plane) => {
      clampIndexAfterRemoval();
      try {
        await rejectInboxPlane(plane.id);
      } catch {
        void refreshInbox();
      }
    },
    [rejectInboxPlane, refreshInbox, clampIndexAfterRemoval],
  );

  // Live horizontal scroll offset. Drives the animated page dots so they
  // slide smoothly while the user is still dragging.
  const scrollX = useSharedValue(0);
  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollX.value = e.contentOffset.x;
    },
  });

  const handleMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const newIndex = Math.round(e.nativeEvent.contentOffset.x / width);
    if (newIndex !== index) setIndex(newIndex);
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setIndex(0);
    scrollX.value = 0;
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    await refreshInbox();
    setRefreshing(false);
  }, [scrollX, refreshInbox]);

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.root, { backgroundColor: c.background }]}
    >
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.refreshScroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={c.tint}
            colors={[c.tint]}
          />
        }
      >
      {/* Header is its own tab-swipe region. The card carousel below has
          its own horizontal FlatList for card-by-card swiping, so wrapping
          it in TabSwipeRegion would fight the FlatList's pan. Wrapping the
          header + dots as separate swipe regions gives the user "swipe
          anywhere except on a card to change tab" — Instagram-style. */}
      <TabSwipeRegion currentRoute="/">
        <Animated.View style={fadeStyle}>
          <TabNavHeader route="/" compact>
            <Image
              source={require('@/assets/images/swing-wordmark.png')}
              style={styles.brandLogo}
              contentFit="contain"
            />
            <View style={styles.headerActions}>
            <Pressable
              style={({ pressed }) => [
                styles.headerIconBtn,
                pressed && styles.pressed,
              ]}
              onPress={() => router.push('/planes')}
              accessibilityRole="button"
              accessibilityLabel="Your planes"
            >
              <Ionicons name="paper-plane-outline" size={24} color={c.text} />
              {sentTotal > 0 ? (
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: c.tint, borderColor: c.background },
                  ]}
                >
                  <ThemedText style={styles.badgeText}>
                    {sentTotal > 9 ? '9+' : sentTotal}
                  </ThemedText>
                </View>
              ) : null}
            </Pressable>

            <Pressable
              style={({ pressed }) => [
                styles.headerIconBtn,
                pressed && styles.pressed,
              ]}
              onPress={() => router.push('/notifications')}
              accessibilityRole="button"
              accessibilityLabel="Notifications"
            >
              <Ionicons
                name="notifications-outline"
                size={24}
                color={c.text}
              />
              {unreadCount > 0 ? (
                <View
                  style={[
                    styles.badge,
                    { backgroundColor: c.danger, borderColor: c.background },
                  ]}
                >
                  <ThemedText style={styles.badgeText}>
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </ThemedText>
                </View>
              ) : null}
            </Pressable>
          </View>
          </TabNavHeader>
        </Animated.View>
      </TabSwipeRegion>

      {/* Body fills the space between header and bottom-tab-bar, and
          vertically centres the (carousel + dots) block inside it.
          Wrapped in a TabSwipeRegion so the empty space above/below the
          carousel is a tab-swipe
          surface. The native FlatList still wins touches that start on a
          card itself, so card-to-card paging is unaffected. */}
      <TabSwipeRegion currentRoute="/" style={styles.body}>
      {/* Card carousel — horizontal paged FlatList. */}
      <View style={styles.carouselContainer}>
        {visiblePlanes.length === 0 ? (
          <View style={styles.emptyInbox}>
            <View style={[styles.emptyIcon, { backgroundColor: c.surfaceAlt }]}>
              <Ionicons name="paper-plane-outline" size={40} color={c.textMuted} />
            </View>
            <ThemedText variant="title2" style={styles.emptyTitle}>
              Inbox empty
            </ThemedText>
          </View>
        ) : (
          <AnimatedFlatList
            ref={listRef as React.RefObject<FlatList<Plane>>}
            data={visiblePlanes}
            keyExtractor={(p) => p.id}
            extraData={visiblePlanes.length}
            renderItem={({ item }) => (
              <View style={[styles.page, { width }]}>
                <PlaneCard
                  plane={item}
                  onOpen={openPlane}
                  onOpenProfile={openProfile}
                  onAccept={handleAccept}
                  onReject={handleReject}
                />
              </View>
            )}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={scrollHandler}
            scrollEventThrottle={16}
            onMomentumScrollEnd={handleMomentumEnd}
            decelerationRate="fast"
          />
        )}

      </View>

      {/* Animated page dots — each dot's width / colour interpolates as
          `scrollX` slides through page boundaries. Wrapped in a TabSwipeRegion
          so the bottom band below the cards is also a tab-swipe surface. */}
      {visiblePlanes.length > 0 ? (
      <View style={styles.dotsSwipe}>
        <View style={styles.dots}>
          {visiblePlanes.map((_, i) => (
            <PageDot
              key={i}
              index={i}
              pageWidth={width}
              scrollX={scrollX}
              activeColor={c.tint}
              inactiveColor={c.borderStrong}
            />
          ))}
        </View>
      </View>
      ) : null}
      </TabSwipeRegion>
      </ScrollView>

      {/* Mini-profile dialog shown after accepting a plane. The chat
          thread is already created; the user decides whether to dive
          into it now or dismiss and find it in the Chats tab later. */}
      <FriendsCelebration
        visible={celebrationFor !== null}
        sender={celebrationFor?.plane.sender ?? null}
        onDismiss={dismissCelebration}
        onStartChat={startCelebrationChat}
      />

      {/* First-visit welcome — invites the user to round out their
          profile (interests / status / bio) and warms up the native
          permission prompts. Only shows once per user per session. */}
      <WelcomeDialog
        visible={showWelcome}
        userName={user.name}
        onComplete={closeWelcome}
        onLater={closeWelcome}
      />
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// PageDot — single animated dot that grows / colours based on how close the
// scroll is to its index.
// ---------------------------------------------------------------------------

type PageDotProps = {
  index: number;
  pageWidth: number;
  scrollX: SharedValue<number>;
  activeColor: string;
  inactiveColor: string;
};

function PageDot({ index, pageWidth, scrollX, activeColor, inactiveColor }: PageDotProps) {
  const animatedStyle = useAnimatedStyle(() => {
    // Three reference points: prev page centre, this dot's page centre,
    // next page centre. Width / colour peak when scroll is exactly on
    // this index, and decay to the inactive values one page away.
    const inputRange = [
      (index - 1) * pageWidth,
      index * pageWidth,
      (index + 1) * pageWidth,
    ];
    const width = interpolate(
      scrollX.value,
      inputRange,
      [7, 20, 7],
      Extrapolation.CLAMP,
    );
    const backgroundColor = interpolateColor(
      scrollX.value,
      inputRange,
      [inactiveColor, activeColor, inactiveColor],
    );
    return { width, backgroundColor };
  });

  return <Animated.View style={[styles.dot, animatedStyle]} />;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  flex: { flex: 1 },
  refreshScroll: {
    flexGrow: 1,
  },
  // Wordmark cropped to its ink (2:1), so the box has no empty margin and
  // the logo sits on the standard 16pt edge inset (8 header + 8 here).
  brandLogo: {
    height: 36,
    width: 72,
    marginLeft: Spacing.sm,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 0,
    marginLeft: 'auto',
  },
  // 44pt square hit area (HIG minimum) around a 24pt glyph.
  headerIconBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: { opacity: PRESSED_OPACITY },
  badge: {
    position: 'absolute',
    top: 5,
    right: 3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    ...Type.caption2,
    fontWeight: '600',
    lineHeight: 12,
    color: '#FFFFFF',
  },
  body: {
    flex: 1,
    justifyContent: 'center',
  },
  carouselContainer: {
    height: CARD_AREA_HEIGHT,
    position: 'relative',
  },
  page: {
    paddingHorizontal: CARD_HORIZONTAL_PADDING,
    // Room for the card's soft shadow to breathe above and below.
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xl,
  },
  emptyInbox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
    gap: Spacing.md,
  },
  emptyIcon: {
    width: 88,
    height: 88,
    borderRadius: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  emptyTitle: {
    textAlign: 'center',
  },
  dotsSwipe: {
    // Extra vertical padding turns the dots into a wider, more forgiving
    // swipe target. The whole body is also a TabSwipeRegion now, but this
    // band reads as the obvious "swipe here" spot.
    paddingVertical: Spacing.xs,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 7,
    paddingVertical: Spacing.md,
  },
  dot: {
    height: 7,
    borderRadius: 3.5,
  },
});
