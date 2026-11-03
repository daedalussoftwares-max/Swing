/**
 * Profile tab — the user's own profile, styled like Instagram but
 * with "Friends" instead of Followers/Following.
 *
 * Sections (top-to-bottom):
 *   1. Header strip (@username + settings gear)
 *   2. Avatar (tappable to change PFP) + stats row (Planes / Friends)
 *   3. Name + bio + tags
 *   4. Action buttons: [Edit profile] [Share] [Activity]
 *   5. Segment tabs: [Planes] [Friends] — switching swaps the list below
 *
 * State lives in:
 *   - `useUserSettings`  → user details + avatar
 *   - `useChats`         → friends
 *   - `useSentPlanes`    → planes sent
 */

import { Ionicons } from '@/lib/native/vector-icons';
import * as Haptics from '@/lib/native/haptics';
import * as ImagePicker from '@/lib/native/image-picker';
import { useRouter } from '@/lib/router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { BlockingLoader } from '@/components/blocking-loader';
import { HashtagEditor } from '@/components/hashtag-editor';
import { ImageViewerModal } from '@/components/image-viewer-modal';
import { SwipeSafePressable } from '@/components/swipe-safe-pressable';
import { TabNavHeader } from '@/components/tab-nav-header';
import {
  TabSwipeRegion,
  type SwipeDirection,
} from '@/components/tab-swipe-region';
import { ThemedText } from '@/components/themed-text';
import { Colors, PRESSED_OPACITY, Radii, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTabFocusFade } from '@/hooks/use-tab-focus-fade';
import { humanizeAuthError, useAuth } from '@/lib/auth-context';
import { useChatList, useChatsActions } from '@/lib/chats-context';
import { joinInterests, parseInterests } from '@/lib/interests';
import { authUserToLocalPatch } from '@/lib/profile-from-auth';
import { useSentPlanes } from '@/lib/sent-planes-context';
import { useUserSettings } from '@/lib/user-settings-context';
import type { Chat } from '@/types/chat';
import type { SentPlane } from '@/types/sent-plane';

type Segment = 'planes' | 'friends';

export default function ProfileScreen() {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const router = useRouter();
  const fadeStyle = useTabFocusFade();
  const auth = useAuth();
  const { user, updateUser } = useUserSettings();
  const interestTags = useMemo(
    () => parseInterests(user.interests),
    [user.interests],
  );
  const chats = useChatList();
  const { refresh: refreshChats } = useChatsActions();
  const { sentPlanes, total: planesSentTotal, refresh: refreshSent } = useSentPlanes();

  // Pull to refresh: profile (/v1/me), sent planes and friends together.
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([auth.refreshUser(), refreshSent(), refreshChats()]);
    } finally {
      setRefreshing(false);
    }
  }, [auth, refreshSent, refreshChats]);

  // Friends are accepted-chat partners that aren't blocked.
  const friends = useMemo(
    () => chats.filter((chat) => !chat.isBlocked),
    [chats],
  );

  const { width: screenWidth } = useWindowDimensions();
  const segmentPagerRef = useRef<FlatList<Segment>>(null);
  const [segment, setSegment] = useState<Segment>('planes');

  const goToSegment = useCallback((next: Segment) => {
    setSegment(next);
    const index = next === 'planes' ? 0 : 1;
    segmentPagerRef.current?.scrollToIndex({ index, animated: true });
  }, []);

  const handleConsumeSwipe = useCallback(
    (direction: SwipeDirection) => {
      // Finger left  → reveal Friends (segment to the right).
      if (direction === 'left' && segment === 'planes') {
        goToSegment('friends');
        return true;
      }
      // Finger right → back to Planes; only then fall through to Explore tab.
      if (direction === 'right' && segment === 'friends') {
        goToSegment('planes');
        return true;
      }
      return false;
    },
    [goToSegment, segment],
  );

  const handleSegmentPagerEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const index = Math.round(e.nativeEvent.contentOffset.x / screenWidth);
      setSegment(index === 0 ? 'planes' : 'friends');
    },
    [screenWidth],
  );
  // Tag overflow drawer — opens when the user taps the "+N" pill on the
  // profile header tag line. Lets them browse the full tag list and
  // jump into the editor without leaving the screen.
  const [showAllTags, setShowAllTags] = useState(false);
  const [showHashtagEditor, setShowHashtagEditor] = useState(false);
  const [tagDraft, setTagDraft] = useState<string[]>([]);
  const [savingTags, setSavingTags] = useState(false);
  const [avatarPreviewUri, setAvatarPreviewUri] = useState<string | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const openHashtagEditor = useCallback(() => {
    setTagDraft(interestTags);
    setShowHashtagEditor(true);
  }, [interestTags]);

  const handleHashtagClose = useCallback(async () => {
    setShowHashtagEditor(false);
    const interests = joinInterests(tagDraft);
    const current = joinInterests(interestTags);
    if (interests === current) return;

    if (auth.status !== 'signed-in') {
      updateUser({ interests });
      return;
    }

    setSavingTags(true);
    try {
      const saved = await auth.saveProfile({ interests });
      updateUser({
        ...authUserToLocalPatch(saved),
        interests: saved.interests ?? interests,
      });
    } catch (e) {
      Alert.alert(
        'Could not save',
        humanizeAuthError(e, 'Something went wrong. Try again.'),
      );
    } finally {
      setSavingTags(false);
    }
  }, [tagDraft, interestTags, auth, updateUser]);

  const pickAvatarFromGallery = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        'Permission needed',
        'Allow Swing to access your photos to change your profile picture.',
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (result.canceled || result.assets.length === 0) return;
    const asset = result.assets[0];
    updateUser({ avatarUri: asset.uri });

    if (auth.status !== 'signed-in') return;

    setUploadingAvatar(true);
    try {
      const saved = await auth.uploadAvatar(asset.uri, asset.mimeType ?? undefined);
      updateUser(authUserToLocalPatch(saved));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      Alert.alert(
        'Could not upload',
        humanizeAuthError(e, 'Something went wrong. Try again.'),
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const removeAvatar = async () => {
    if (auth.status !== 'signed-in') {
      updateUser({ avatarUri: undefined });
      return;
    }
    setUploadingAvatar(true);
    try {
      const saved = await auth.saveProfile({ avatarUrl: '' });
      updateUser(authUserToLocalPatch(saved));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      Alert.alert(
        'Could not remove',
        humanizeAuthError(e, 'Something went wrong. Try again.'),
      );
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleAvatarLongPress = () => {
    if (!user.avatarUri) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setAvatarPreviewUri(user.avatarUri);
  };

  const handleChangeAvatar = () => {
    Haptics.selectionAsync();
    if (user.avatarUri) {
      Alert.alert('Profile photo', undefined, [
        { text: 'Update photo', onPress: () => void pickAvatarFromGallery() },
        {
          text: 'Remove photo',
          style: 'destructive',
          onPress: () => void removeAvatar(),
        },
        { text: 'Cancel', style: 'cancel' },
      ]);
      return;
    }
    Alert.alert('Profile photo', undefined, [
      { text: 'Add photo', onPress: () => void pickAvatarFromGallery() },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const handleShare = async () => {
    try {
      await Share.share({
        message: `Find me on Swing — @${user.username}. Send me a paper plane: https://swing.app/u/${user.username}`,
      });
    } catch {
      // user cancelled — no-op
    }
  };

  return (
    <SafeAreaView
      edges={['top']}
      style={[styles.root, { backgroundColor: c.background }]}
    >
      <TabSwipeRegion currentRoute="/profile">
        <Animated.View style={fadeStyle}>
          <TabNavHeader route="/profile">
            {/* Username as the screen title, location as a footnote
                subtitle — like a large-title nav bar with a prompt. */}
            <View style={styles.headerLeft}>
              <ThemedText variant="title2" numberOfLines={1}>
                @{user.username}
              </ThemedText>
              {user.city || user.country ? (
                <View style={styles.headerSubRow}>
                  <Ionicons name="location" size={12} color={c.textMuted} />
                  <ThemedText
                    variant="footnote"
                    numberOfLines={1}
                    style={{ color: c.textMuted }}
                  >
                    {user.city ?? user.country}
                  </ThemedText>
                </View>
              ) : null}
            </View>

            <Pressable
              hitSlop={10}
              onPress={() => router.push('/settings')}
              accessibilityRole="button"
              accessibilityLabel="Settings"
              style={({ pressed }) => [
                styles.iconButton,
                { backgroundColor: c.surfaceAlt },
                pressed && { opacity: PRESSED_OPACITY },
              ]}
            >
              <Ionicons name="settings-outline" size={20} color={c.text} />
            </Pressable>
          </TabNavHeader>
        </Animated.View>
      </TabSwipeRegion>

      <TabSwipeRegion
        currentRoute="/profile"
        style={styles.fill}
        consumeSwipe={handleConsumeSwipe}
      >
        <Animated.View style={[styles.fill, fadeStyle]}>
          <ScrollView
            contentContainerStyle={styles.scroll}
            showsVerticalScrollIndicator={false}
            directionalLockEnabled
            nestedScrollEnabled
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={c.tint}
                colors={[c.tint]}
              />
            }
          >
            {/* Avatar + stats */}
            <View style={styles.topRow}>
              <View>
                <Avatar
                  uri={user.avatarUri}
                  name={user.name}
                  size={88}
                  hasStatus={(user.statusItems?.length ?? 0) > 0}
                  onPress={handleChangeAvatar}
                  onLongPress={handleAvatarLongPress}
                />
                {/* Edit pencil — sits in the bottom-right of the avatar so
                    users immediately know it's tappable. */}
                <Pressable
                  onPress={handleChangeAvatar}
                  hitSlop={6}
                  style={[
                    styles.avatarEdit,
                    {
                      backgroundColor: c.tint,
                      borderColor: c.background,
                    },
                  ]}
                >
                  <Ionicons name="camera" size={14} color="#FFFFFF" />
                </Pressable>
              </View>

              <View style={styles.stats}>
                <Stat
                  label="Planes"
                  value={planesSentTotal}
                  onPress={() => router.push('/planes')}
                />
                <Stat
                  label="Friends"
                  value={friends.length}
                  onPress={() => goToSegment('friends')}
                />
              </View>
            </View>

            {/* Name + bio + tags */}
            <View style={styles.about}>
              <ThemedText variant="title2">{user.name}</ThemedText>
              {user.age ? (
                <ThemedText variant="subheadline" style={{ color: c.textMuted }}>
                  {user.age} · {user.city ?? user.country}
                </ThemedText>
              ) : null}
              {user.bio ? (
                <ThemedText variant="body" style={styles.bio}>
                  {user.bio}
                </ThemedText>
              ) : null}
              {interestTags.length > 0 ? (
                <TagPillsLine
                  tags={interestTags}
                  onShowAll={() => setShowAllTags(true)}
                />
              ) : null}
            </View>

            {/* Action buttons — filled grey (iOS "gray" button style). */}
            <View style={styles.actions}>
              <ActionButton
                label="Edit profile"
                onPress={() => router.push('/profile/edit')}
              />
              <ActionButton
                label="Share"
                onPress={handleShare}
              />
              <ActionButton
                label="Activity"
                onPress={() => router.push('/notifications')}
              />
            </View>

            {/* Segment tabs — iOS segmented control */}
            <View style={[styles.segmentRow, { backgroundColor: c.surfaceAlt }]}>
              <SegmentTab
                label="Planes"
                active={segment === 'planes'}
                onPress={() => goToSegment('planes')}
              />
              <SegmentTab
                label="Friends"
                active={segment === 'friends'}
                onPress={() => goToSegment('friends')}
              />
            </View>

            <FlatList
              ref={segmentPagerRef}
              data={['planes', 'friends'] as const}
              keyExtractor={(item) => item}
              horizontal
              pagingEnabled
              scrollEnabled={false}
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onMomentumScrollEnd={handleSegmentPagerEnd}
              getItemLayout={(_, index) => ({
                length: screenWidth,
                offset: screenWidth * index,
                index,
              })}
              style={[styles.segmentPager, { marginHorizontal: -Spacing.lg }]}
              renderItem={({ item }) => (
                <View style={{ width: screenWidth, paddingHorizontal: Spacing.lg }}>
                  {item === 'planes' ? (
                    <PlanesSegment
                      planes={sentPlanes}
                      onSeeAll={() => router.push('/planes')}
                    />
                  ) : (
                    <FriendsSegment
                      friends={friends}
                      onOpenChat={(id) => router.push(`/chat/${id}`)}
                    />
                  )}
                </View>
              )}
            />

            <View style={{ height: Spacing.xl }} />
          </ScrollView>
        </Animated.View>
      </TabSwipeRegion>

      {/* "+N" overflow sheet — all tags + pencil to enter editor */}
      <AllTagsSheet
        visible={showAllTags}
        tags={interestTags}
        onClose={() => setShowAllTags(false)}
        onEdit={() => {
          setShowAllTags(false);
          openHashtagEditor();
        }}
      />

      {/* The actual editor sheet */}
      <HashtagEditor
        visible={showHashtagEditor}
        tags={tagDraft}
        onClose={() => void handleHashtagClose()}
        onChange={setTagDraft}
      />

      <BlockingLoader
        visible={savingTags || uploadingAvatar}
        message={uploadingAvatar ? 'Uploading photo…' : 'Saving tags…'}
      />

      {avatarPreviewUri ? (
        <ImageViewerModal
          uri={avatarPreviewUri}
          align="top"
          onClose={() => setAvatarPreviewUri(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

// ── All-tags bottom sheet ───────────────────────────────────────────────────

function AllTagsSheet({
  visible,
  tags,
  onClose,
  onEdit,
}: {
  visible: boolean;
  tags: string[];
  onClose: () => void;
  onEdit: () => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];

  return (
    <Modal
      transparent
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
    >
      <Pressable onPress={onClose} style={styles.tagsBackdrop} />
      <View
        style={[
          styles.tagsSheet,
          { backgroundColor: c.surface },
        ]}
      >
        <View
          style={[styles.tagsSheetHandle, { backgroundColor: c.borderStrong }]}
        />
        <View style={styles.tagsSheetHeader}>
          <ThemedText variant="title3" style={styles.tagsSheetTitle}>
            Your Tags
          </ThemedText>
          <Pressable
            onPress={() => {
              Haptics.selectionAsync();
              onEdit();
            }}
            hitSlop={10}
            style={({ pressed }) => [
              styles.tagsSheetEdit,
              { backgroundColor: c.tintMuted },
              pressed && { opacity: PRESSED_OPACITY },
            ]}
          >
            <Ionicons name="pencil" size={16} color={c.tint} />
          </Pressable>
        </View>

        {tags.length === 0 ? (
          <View style={styles.tagsSheetEmpty}>
            <ThemedText
              variant="subheadline"
              style={[styles.tagsSheetEmptyText, { color: c.textMuted }]}
            >
              No tags yet. Tap the pencil to add some.
            </ThemedText>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={styles.tagsSheetContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.tagsSheetWrap}>
              {tags.map((tag) => (
                <View
                  key={tag}
                  style={[
                    styles.tagsSheetPill,
                    { backgroundColor: c.surfaceAlt },
                  ]}
                >
                  <ThemedText
                    variant="subheadline"
                    style={[styles.tagsSheetPillText, { color: c.text }]}
                  >
                    #{tag}
                  </ThemedText>
                </View>
              ))}
            </View>
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------

/**
 * Single-line list of tag pills that gracefully ellipses when the tags
 * would overflow the available width. We measure the container width on
 * layout, then char-budget the tag list — anything that doesn't fit
 * collapses into a "+N" pill on the right.
 */
function TagPillsLine({
  tags,
  onShowAll,
}: {
  tags: string[];
  onShowAll?: () => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const [containerWidth, setContainerWidth] = useState(0);

  // Rough character budget — at ~7px per char + 24px pill chrome we can
  // fit about (width / 11) characters across the row. Tuned empirically.
  const CHAR_PX = 7;
  const PILL_CHROME_PX = 24;
  const GAP_PX = 6;
  const OVERFLOW_PILL_PX = 38; // "+N" pill

  let used = 0;
  const shown: string[] = [];
  if (containerWidth > 0) {
    for (let i = 0; i < tags.length; i++) {
      const t = tags[i];
      const w = t.length * CHAR_PX + PILL_CHROME_PX + (shown.length ? GAP_PX : 0);
      // Reserve room for the overflow pill if there are tags AFTER this one.
      const reserve = i < tags.length - 1 ? OVERFLOW_PILL_PX + GAP_PX : 0;
      if (used + w + reserve > containerWidth) break;
      shown.push(t);
      used += w;
    }
  } else {
    // First pass — render everything so onLayout reports the right width.
    shown.push(...tags);
  }
  const hiddenCount = tags.length - shown.length;

  return (
    <View
      style={styles.tags}
      onLayout={(e) => setContainerWidth(e.nativeEvent.layout.width)}
    >
      {shown.map((tag) => (
        <View
          key={tag}
          style={[
            styles.tag,
            { backgroundColor: c.surfaceAlt },
          ]}
        >
          <ThemedText
            variant="caption1"
            style={[styles.tagText, { color: c.textMuted }]}
            numberOfLines={1}
          >
            #{tag}
          </ThemedText>
        </View>
      ))}
      {hiddenCount > 0 ? (
        <Pressable
          onPress={() => {
            Haptics.selectionAsync();
            onShowAll?.();
          }}
          hitSlop={6}
          style={({ pressed }) => [
            styles.tag,
            { backgroundColor: c.tintMuted },
            pressed && { opacity: PRESSED_OPACITY },
          ]}
        >
          <ThemedText
            variant="caption1"
            style={[styles.tagText, { color: c.tintPressed }]}
          >
            +{hiddenCount}
          </ThemedText>
        </Pressable>
      ) : null}
    </View>
  );
}

function Stat({
  label,
  value,
  onPress,
}: {
  label: string;
  value: number;
  onPress?: () => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.stat,
        pressed && { opacity: PRESSED_OPACITY },
      ]}
    >
      <ThemedText variant="headline">{value}</ThemedText>
      <ThemedText variant="footnote" style={{ color: c.textMuted }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function ActionButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  // All three buttons (Edit profile / Share / Activity) share the iOS
  // "gray" filled style — tertiary fill, semibold label.
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionBtn,
        { backgroundColor: c.surfaceAlt },
        pressed && { opacity: PRESSED_OPACITY },
      ]}
    >
      <ThemedText
        variant="subheadline"
        numberOfLines={1}
        style={[styles.actionBtnText, { color: c.text }]}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

function SegmentTab({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  // iOS segmented control: the selected segment is a raised "thumb".
  const thumb = scheme === 'dark' ? c.borderStrong : c.surface;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      style={[
        styles.segmentTab,
        active && [styles.segmentThumb, { backgroundColor: thumb }],
      ]}
    >
      <ThemedText
        variant="subheadline"
        style={[styles.segmentLabel, { color: c.text }]}
      >
        {label}
      </ThemedText>
    </Pressable>
  );
}

// ── Planes segment ──────────────────────────────────────────────────────────

/**
 * Mini outbox shown inside the profile tab. Same Accepted + On air
 * buckets as the full /planes screen, but capped (3 entries per bucket).
 * Each bucket header has a chevron that navigates to /planes for the
 * full list.
 */
function PlanesSegment({
  planes,
  onSeeAll,
}: {
  planes: SentPlane[];
  onSeeAll: () => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const router = useRouter();

  const buckets = useMemo(() => {
    const accepted: SentPlane[] = [];
    const onAir: SentPlane[] = [];
    for (const p of planes) {
      if (p.status === 'accepted') accepted.push(p);
      else if (p.status === 'flying' || p.status === 'pending') onAir.push(p);
    }
    const sortNewestFirst = (a: SentPlane, b: SentPlane) =>
      new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime();
    accepted.sort(sortNewestFirst);
    onAir.sort(sortNewestFirst);
    return { accepted, onAir };
  }, [planes]);

  const visibleCount = buckets.accepted.length + buckets.onAir.length;

  if (visibleCount === 0) {
    return (
      <View
        style={[
          styles.emptyCard,
          { backgroundColor: c.surfaceAlt },
        ]}
      >
        <Ionicons name="paper-plane-outline" size={32} color={c.tint} />
        <ThemedText variant="headline" style={styles.emptyTitle}>
          No Planes Yet
        </ThemedText>
        <ThemedText variant="subheadline" style={[styles.emptySub, { color: c.textMuted }]}>
          Send your first plane from the Send tab.
        </ThemedText>
      </View>
    );
  }

  const openPlane = (plane: SentPlane) => {
    router.push({
      pathname: '/plane/[id]',
      params: { id: plane.id, readOnly: '1' },
    });
  };

  return (
    <View style={styles.segmentList}>
      <PlanesBucket
        title="Accepted"
        tint={c.success}
        icon="checkmark-circle"
        items={buckets.accepted.slice(0, 3)}
        total={buckets.accepted.length}
        onPressHeader={onSeeAll}
        onOpen={openPlane}
      />
      <PlanesBucket
        title="On air"
        tint={c.warning}
        icon="paper-plane"
        items={buckets.onAir.slice(0, 3)}
        total={buckets.onAir.length}
        onPressHeader={onSeeAll}
        onOpen={openPlane}
      />

      {planes.length > visibleCount + 0 ? (
        <Pressable
          onPress={onSeeAll}
          style={({ pressed }) => [
            styles.seeAll,
            pressed && { opacity: PRESSED_OPACITY },
          ]}
        >
          <ThemedText variant="subheadline" style={[styles.seeAllText, { color: c.tint }]}>
            See all {planes.length} planes
          </ThemedText>
          <Ionicons name="chevron-forward" size={14} color={c.tint} />
        </Pressable>
      ) : null}
    </View>
  );
}

function PlanesBucket({
  title,
  tint,
  icon,
  items,
  total,
  onPressHeader,
  onOpen,
}: {
  title: string;
  tint: string;
  icon: keyof typeof Ionicons.glyphMap;
  items: SentPlane[];
  total: number;
  onPressHeader: () => void;
  onOpen: (plane: SentPlane) => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];

  return (
    <View style={styles.bucket}>
      <View style={styles.bucketHeader}>
        <Ionicons name={icon} size={16} color={tint} />
        <ThemedText variant="subheadline" style={[styles.bucketTitle, { color: c.text }]}>
          {title}
        </ThemedText>
        <View style={[styles.bucketCount, { backgroundColor: tint + '1F' }]}>
          <ThemedText variant="caption1" style={[styles.bucketCountText, { color: tint }]}>
            {total}
          </ThemedText>
        </View>
        <Pressable onPress={onPressHeader} hitSlop={8} style={styles.bucketChevron}>
          <Ionicons name="chevron-forward" size={16} color={c.textSubtle} />
        </Pressable>
      </View>

      {items.length === 0 ? (
        <View
          style={[
            styles.bucketEmpty,
            { backgroundColor: c.surfaceAlt },
          ]}
        >
          <ThemedText
            variant="footnote"
            style={[styles.bucketEmptyText, { color: c.textMuted }]}
          >
            {title === 'Accepted'
              ? "No-one's accepted yet."
              : 'Nothing in the air.'}
          </ThemedText>
        </View>
      ) : (
        <View
          style={[
            styles.bucketList,
            {
              backgroundColor: scheme === 'dark' ? c.surface : c.surfaceAlt,
            },
          ]}
        >
          {items.map((plane, i) => (
            <View key={plane.id}>
              {i > 0 ? (
                <View
                  style={[styles.bucketSeparator, { backgroundColor: c.border }]}
                />
              ) : null}
              <SwipeSafePressable
                onPress={() => onOpen(plane)}
                style={styles.bucketRow}
              >
                <Avatar
                  name={plane.recipient?.name ?? plane.recipientName ?? '?'}
                  uri={plane.recipient?.avatarUrl}
                  size={32}
                />
                <View style={{ flex: 1 }}>
                  <ThemedText variant="subheadline" numberOfLines={2}>
                    {plane.message}
                  </ThemedText>
                  <ThemedText
                    variant="footnote"
                    style={[styles.bucketRowMeta, { color: c.textMuted }]}
                  >
                    {plane.recipientName ? `To ${plane.recipientName} · ` : ''}
                    {timeAgo(plane.sentAt)}
                  </ThemedText>
                </View>
                <Ionicons
                  name="chevron-forward"
                  size={16}
                  color={c.textSubtle}
                />
              </SwipeSafePressable>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

// ── Friends segment ─────────────────────────────────────────────────────────

function FriendsSegment({
  friends,
  onOpenChat,
}: {
  friends: Chat[];
  onOpenChat: (chatId: string) => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];

  if (friends.length === 0) {
    return (
      <View
        style={[
          styles.emptyCard,
          { backgroundColor: c.surfaceAlt },
        ]}
      >
        <Ionicons name="people-outline" size={32} color={c.tint} />
        <ThemedText variant="headline" style={styles.emptyTitle}>
          No Friends Yet
        </ThemedText>
        <ThemedText variant="subheadline" style={[styles.emptySub, { color: c.textMuted }]}>
          Accept a plane to make your first friend on Swing.
        </ThemedText>
      </View>
    );
  }

  return (
    <FlatList
      data={friends}
      keyExtractor={(c) => c.id}
      scrollEnabled={false} // ScrollView already scrolls
      ItemSeparatorComponent={() => (
        <View style={[styles.friendSeparator, { backgroundColor: c.border }]} />
      )}
      renderItem={({ item, index }) => (
        <SwipeSafePressable
          onPress={() => onOpenChat(item.id)}
          style={[
            styles.friendRow,
            index === 0 && {
              borderTopColor: c.border,
              borderTopWidth: StyleSheet.hairlineWidth,
            },
          ]}
        >
          <Avatar
            uri={item.partner.avatarUrl}
            name={item.partner.name}
            size={48}
            hasStatus={item.partner.hasStatus}
            online={item.partner.onlineNow}
          />
          <View style={{ flex: 1 }}>
            <ThemedText variant="headline" numberOfLines={1}>
              {item.partner.name}
            </ThemedText>
            <ThemedText
              variant="subheadline"
              style={[styles.friendSub, { color: c.textMuted }]}
              numberOfLines={1}
            >
              {item.partner.city ?? item.partner.country ?? 'On Swing'}
            </ThemedText>
          </View>
          <Ionicons
            name="chatbubble-ellipses-outline"
            size={20}
            color={c.tint}
          />
        </SwipeSafePressable>
      )}
    />
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const mins = Math.round(ms / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.round(hrs / 24);
  return `${days}d`;
}

// ── Styles ─────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  root: { flex: 1 },
  fill: { flex: 1 },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    marginRight: Spacing.md,
  },
  headerSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: Radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
  },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xl,
  },
  avatarEdit: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  stats: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  stat: {
    alignItems: 'center',
    gap: 1,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
  },

  about: {
    marginTop: Spacing.lg,
    gap: 2,
  },
  bio: { marginTop: Spacing.xs },
  tags: {
    flexDirection: 'row',
    // Single line — overflow is collapsed into a "+N" pill by
    // `TagPillsLine`, so wrapping is intentionally disabled.
    flexWrap: 'nowrap',
    gap: 6,
    marginTop: Spacing.sm,
    overflow: 'hidden',
  },
  tag: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.pill,
  },
  tagText: { fontWeight: '500' },

  actions: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginTop: Spacing.lg,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    paddingHorizontal: Spacing.sm,
    borderRadius: 12,
  },
  actionBtnText: { fontWeight: '600' },

  segmentRow: {
    flexDirection: 'row',
    marginTop: Spacing.xl,
    padding: 2,
    borderRadius: 9,
  },
  segmentPager: {
    marginTop: Spacing.sm,
  },
  segmentTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 32,
    borderRadius: 7,
  },
  segmentThumb: {
    shadowColor: '#000000',
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  segmentLabel: { fontWeight: '600' },

  segmentList: { marginTop: Spacing.md, gap: Spacing.xl },

  // Bucketed planes list (mirrors /planes screen, capped to 3 entries)
  bucket: { gap: Spacing.sm },
  bucketHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: Spacing.xs,
  },
  bucketChevron: {
    marginLeft: 'auto',
    padding: 4,
  },
  bucketTitle: {
    fontWeight: '600',
    flex: 1,
  },
  bucketCount: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Radii.pill,
  },
  bucketCountText: { fontWeight: '600' },
  bucketEmpty: {
    paddingVertical: Spacing.lg,
    paddingHorizontal: Spacing.md,
    borderRadius: Radii.button,
  },
  bucketEmptyText: { textAlign: 'center' },
  bucketList: {
    borderRadius: Radii.button,
    overflow: 'hidden',
  },
  bucketRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.lg,
  },
  // Inset to the text column: row padding (16) + avatar (32) + gap (12).
  bucketSeparator: {
    height: StyleSheet.hairlineWidth,
    marginLeft: Spacing.lg + 32 + Spacing.md,
  },
  bucketRowMeta: { marginTop: 2 },

  seeAll: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 44,
  },
  seeAllText: { fontWeight: '600' },

  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.xs,
  },
  friendSeparator: {
    height: StyleSheet.hairlineWidth,
    // Full-width separator that runs across the avatar column too — the
    // user wanted the divider to "cover till circle".
  },
  friendSub: { marginTop: 1 },

  emptyCard: {
    alignItems: 'center',
    gap: Spacing.xs,
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    marginTop: Spacing.lg,
    borderRadius: Radii.button,
  },
  emptyTitle: { marginTop: Spacing.sm },
  emptySub: { textAlign: 'center' },

  // All-tags overflow drawer (opens when "+N" pill is tapped)
  tagsBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  tagsSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '70%',
    borderTopLeftRadius: Radii.lg,
    borderTopRightRadius: Radii.lg,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.xl + Spacing.lg,
  },
  tagsSheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 5,
    borderRadius: 2.5,
    marginBottom: Spacing.md,
  },
  tagsSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: Spacing.lg,
  },
  tagsSheetTitle: {
    flex: 1,
  },
  tagsSheetEdit: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagsSheetContent: { paddingBottom: Spacing.sm },
  tagsSheetWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  tagsSheetPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Radii.pill,
  },
  tagsSheetPillText: { fontWeight: '500' },
  tagsSheetEmpty: {
    padding: Spacing.lg,
    alignItems: 'center',
  },
  tagsSheetEmptyText: { textAlign: 'center' },
});
