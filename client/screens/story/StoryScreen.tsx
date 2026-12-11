/**
 * Story viewer — a friend's live statuses, one photo at a time.
 *
 * Loads GET /v1/status/{userId} (friends only; the server returns 404 to
 * anyone else) and shows each photo for STORY_DURATION_MS with a progress
 * segment per item. The timer starts when the photo has loaded, so a slow
 * network doesn't skip it. Tap right → next, tap left → previous, swipe
 * down or ✕ → close. The last item ends the viewer.
 */

import { Ionicons } from '@/lib/native/vector-icons';
import * as Haptics from '@/lib/native/haptics';
import { Image } from '@/lib/native/image';
import { useLocalSearchParams, useRouter } from '@/lib/router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { ThemedText } from '@/components/themed-text';
import { Type } from '@/constants/theme';
import { listAccountStatus, type StatusItemResponse } from '@/lib/api/media-api';
import { useChatList } from '@/lib/chats-context';

const STORY_DURATION_MS = 5000;
const HEADER_BAR_HEIGHT = 52;

type LoadState =
  | { kind: 'loading' }
  | { kind: 'ready'; items: StatusItemResponse[] }
  | { kind: 'empty' }
  | { kind: 'error' };

export default function StoryViewerScreen() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  return <StoryViewerContent key={userId} userId={userId} />;
}

function StoryViewerContent({ userId }: { userId: string }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const chats = useChatList();
  const partner = useMemo(
    () => chats.find((ch) => ch.partner.id === userId)?.partner ?? null,
    [chats, userId],
  );

  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [index, setIndex] = useState(0);
  const [imageReady, setImageReady] = useState(false);
  // Bumped to restart the current item's timer (tap "back" on the first one).
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    let cancelled = false;
    listAccountStatus(userId)
      .then((items) => {
        if (cancelled) return;
        const visible = items.filter((it) => it.kind === 'image' && it.viewUrl);
        setLoad(visible.length ? { kind: 'ready', items: visible } : { kind: 'empty' });
      })
      .catch(() => {
        if (!cancelled) setLoad({ kind: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const items = load.kind === 'ready' ? load.items : [];
  const current = items[index];

  const progress = useSharedValue(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearTimer = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const close = useCallback(() => {
    clearTimer();
    cancelAnimation(progress);
    router.back();
  }, [clearTimer, progress, router]);

  const goTo = useCallback(
    (next: number) => {
      clearTimer();
      cancelAnimation(progress);
      if (next >= items.length) {
        close();
        return;
      }
      progress.value = 0;
      const target = Math.max(0, next);
      if (target === index) {
        setRunId((r) => r + 1);
        return;
      }
      setImageReady(false);
      setIndex(target);
    },
    [clearTimer, close, index, items.length, progress],
  );

  // Run the current item's timer once its photo is on screen.
  useEffect(() => {
    if (!current || !imageReady) return;
    progress.value = 0;
    progress.value = withTiming(1, { duration: STORY_DURATION_MS, easing: Easing.linear });
    timer.current = setTimeout(() => goTo(index + 1), STORY_DURATION_MS);
    return clearTimer;
  }, [current, imageReady, index, runId, goTo, clearTimer, progress]);

  // Leaving the app closes the viewer rather than letting it run unseen.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') close();
    });
    return () => sub.remove();
  }, [close]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dy > 24 && Math.abs(g.dx) < 30,
        onPanResponderRelease: (_, g) => {
          if (g.dy > 72 || g.vy > 0.65) {
            Haptics.selectionAsync();
            close();
          }
        },
      }),
    [close],
  );

  const name = partner?.name ?? '';
  const posted = current ? timeAgo(current.postedAt) : '';

  return (
    <View style={styles.root} {...panResponder.panHandlers}>
      {/* Photo */}
      <View style={styles.mediaArea}>
        {current ? (
          <Image
            key={current.id}
            source={{ uri: current.viewUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="contain"
            onLoad={() => setImageReady(true)}
            onError={() => goTo(index + 1)}
          />
        ) : null}
        {load.kind === 'loading' || (current && !imageReady) ? (
          <ActivityIndicator color="#fff" />
        ) : null}
        {load.kind === 'empty' || load.kind === 'error' ? (
          <View style={styles.message}>
            <Ionicons name="images-outline" size={40} color="rgba(255,255,255,0.6)" />
            <ThemedText style={styles.messageText}>
              {load.kind === 'empty' ? 'No status right now' : "Couldn't load this status"}
            </ThemedText>
          </View>
        ) : null}

        {/* Tap zones: left third → previous, rest → next. */}
        {current ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
            <View style={styles.tapRow}>
              <Pressable style={styles.tapPrev} onPress={() => goTo(index - 1)} accessibilityLabel="Previous" />
              <Pressable style={styles.tapNext} onPress={() => goTo(index + 1)} accessibilityLabel="Next" />
            </View>
          </View>
        ) : null}
      </View>

      {/* Top chrome */}
      <View style={[styles.topChrome, { paddingTop: insets.top }]} pointerEvents="box-none">
        <View style={styles.progressRow}>
          {(items.length ? items : [null]).map((it, i) => (
            <ProgressSegment
              key={it?.id ?? 'placeholder'}
              state={i < index ? 'done' : i === index ? 'active' : 'todo'}
              progress={progress}
            />
          ))}
        </View>
        <View style={styles.identityRow}>
          <Avatar name={name || 'Friend'} uri={partner?.avatarUrl} size={36} />
          <View style={styles.identityText}>
            <ThemedText style={styles.identityName} numberOfLines={1}>
              {name}
            </ThemedText>
            {posted ? <ThemedText style={styles.identityTime}>{posted}</ThemedText> : null}
          </View>
          <Pressable onPress={close} hitSlop={12} style={styles.closeCircle} accessibilityLabel="Close">
            <Ionicons name="close" size={20} color="#fff" />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function ProgressSegment({
  state,
  progress,
}: {
  state: 'done' | 'active' | 'todo';
  progress: SharedValue<number>;
}) {
  const fill = useAnimatedStyle(() => ({
    width: `${(state === 'done' ? 1 : state === 'active' ? progress.value : 0) * 100}%`,
  }));
  return (
    <View style={styles.progressTrack}>
      <Animated.View style={[styles.progressFill, fill]} />
    </View>
  );
}

/** "now", "5m", "3h" — statuses live for 24h. */
function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 60_000) return 'now';
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h`;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  mediaArea: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  tapRow: { flex: 1, flexDirection: 'row' },
  tapPrev: { flex: 1 },
  tapNext: { flex: 2 },
  message: { alignItems: 'center', gap: 12 },
  messageText: { ...Type.body, color: 'rgba(255,255,255,0.8)' },
  topChrome: { position: 'absolute', top: 0, left: 0, right: 0 },
  progressRow: { flexDirection: 'row', gap: 4, marginHorizontal: 12, marginTop: 4 },
  progressTrack: {
    flex: 1,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: 'rgba(255,255,255,0.3)',
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 1.5, backgroundColor: '#fff' },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    height: HEADER_BAR_HEIGHT,
  },
  identityText: { flex: 1, minWidth: 0 },
  identityName: { ...Type.subheadline, fontWeight: '600', color: '#fff' },
  identityTime: { ...Type.caption1, color: 'rgba(255,255,255,0.7)' },
  closeCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
