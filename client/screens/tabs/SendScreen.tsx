/**
 * Send screen — "sticky note, swipe up":
 *
 *   ┌───────────────────────────────┐
 *   │ Send                 [⚙]  ✈ 4 │  large title, filters + balance
 *   │      To  Anyone · anywhere ⌄  │
 *   │    ┌─────────────────────┐    │
 *   │    │ Tell me one thing…  │    │  white paper note (soft shadow in
 *   │    │ Clear        42/500 │    │  light, hairline in dark), editable
 *   │    └─────────────────────┘    │
 *   │              ⌃                │
 *   │       Swipe up to send        │
 *   └───────────────────────────────┘
 *
 * Swipe the note up (it follows the finger) → its corners fold in and it
 * becomes a paper plane that hovers for a moment with a Cancel button →
 * then it takes off like a rocket and POST /v1/planes fires. Cancel
 * unfolds it back into the note. The text is kept after sending so it can
 * be re-used; "Clear" empties it. A "Plane sent!" modal (✕ to close) shows
 * the plane's live status.
 */

import * as Haptics from '@/lib/native/haptics';
import { Ionicons } from '@/lib/native/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useRouter } from '@/lib/router';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, {
  Easing,
  Extrapolation,
  FadeIn,
  FadeInDown,
  interpolate,
  runOnJS,
  useAnimatedKeyboard,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { PlaneBalance } from '@/components/plane-balance';
import { FilterChipRow } from '@/components/plane-filter-chips';
import { CountrySheet } from '@/components/plane-filter-country-sheet';
import {
  AGE_OPTIONS,
  type AgeOption,
  DEFAULT_FILTERS,
  DISTANCE_OPTIONS,
  type DistanceOption,
  GENDER_OPTIONS,
  type GenderOption,
  isDefaultFilters,
  loadSavedFilters,
  type PlaneFilterState,
  saveFilters,
  summarizeFilters,
  toApiFilters,
} from '@/components/plane-filter-model';
import { FlyingDots } from '@/components/plane-status';
import { TabNavHeader } from '@/components/tab-nav-header';
import { ThemedText } from '@/components/themed-text';
import { Colors, PRESSED_OPACITY, Radii, Spacing, Type } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus';
import { syncLocationIfNeeded } from '@/lib/location';
import { usePlaneBalance } from '@/lib/plane-balance-context';
import type { LiveSentPlane } from '@/lib/planes-mapper';
import { type LaunchResult, useSentPlanes } from '@/lib/sent-planes-context';
import { countryFlag, withFlag } from '@/lib/countries';

const MAX_LENGTH = 500;
/** Shortest note worth sending (server enforces the same). */
const MIN_LENGTH = 8;
/** Past this length the text shrinks so a full note still fits the paper. */
const LONG_NOTE = 220;
/** Drag the note up this far (or flick) to send. */
const SWIPE_SEND_PX = 120;
/** Upward flick speed (px/s) that sends even below the distance threshold. */
const SWIPE_SEND_VELOCITY = 1100;
/** How high the folded plane hovers while Cancel is offered. */
const HOVER_LIFT = 40;
const FOLD_MS = 520;
/** Time to change your mind before it takes off on its own. */
const UNDO_MS = 2500;
const LAUNCH_MS = 750;

type Phase = 'idle' | 'folded' | 'flying';

/** The plane the "sent" modal follows (key = temp id, id = real id). */
type SentInfo = {
  key: string;
  id: string;
};

/**
 * White "paper" that reads as a sheet on top of the page background:
 * lifted by a very soft layered shadow in light mode, outlined by a
 * hairline in dark mode (where shadows don't read).
 */
const PAPER = {
  light: {
    bg: '#FFFFFF',
    border: 'rgba(0,0,0,0.06)',
    fold: '#F2F2F7',
    shadow:
      '0px 1px 2px rgba(0,0,0,0.06), 0px 6px 16px rgba(0,0,0,0.06), 0px 18px 40px rgba(0,0,0,0.07)',
  },
  dark: {
    bg: '#1C1C1E',
    border: '#38383A',
    fold: '#2C2C2E',
    shadow: undefined,
  },
} as const;

type Palette = (typeof Colors)['light'];

type ToastState = {
  id: number;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  tone: 'danger' | 'warning' | 'success';
  /** Tap action (instead of just dismissing). */
  onPress?: () => void;
};

function toastForFailure(
  res: Extract<LaunchResult, { ok: false }>,
  id: number,
): ToastState {
  switch (res.code) {
    case 'NO_PLANES':
      return {
        id,
        icon: 'paper-plane-outline',
        title: "You're out of planes",
        body: 'Your note is still here. New planes arrive every 24 hours.',
        tone: 'warning',
      };
    case 'NETWORK':
      return {
        id,
        icon: 'cloud-offline-outline',
        title: "Couldn't reach Swing",
        body: 'Your letter is still here — check your connection and tap Send to retry.',
        tone: 'danger',
      };
    case 'INVALID_INPUT':
    case 'INVALID_BODY':
      return {
        id,
        icon: 'alert-circle-outline',
        title: "That plane couldn't take off",
        body: 'Check your note and filters, then try again.',
        tone: 'danger',
      };
    default:
      return {
        id,
        icon: 'alert-circle-outline',
        title: "Couldn't send your plane",
        body: 'Your letter is still here — tap Send to try again.',
        tone: 'danger',
      };
  }
}

export default function SendScreen() {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const paper = PAPER[scheme];
  const router = useRouter();
  const { height: windowHeight } = useWindowDimensions();
  const { count, nextRefillAt, refresh: refreshBalance } = usePlaneBalance();
  const { launch, sentPlanes, refresh: refreshSent } = useSentPlanes();

  useRefreshOnFocus(() => {
    void refreshBalance();
    void refreshSent();
  });

  const [message, setMessage] = useState('');
  const [filters, setFilters] = useState<PlaneFilterState>(DEFAULT_FILTERS);
  const [filtersLoaded, setFiltersLoaded] = useState(false);
  const [countryOpen, setCountryOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  /** idle → (swipe) folded: plane hovers, Cancel available → flying → idle */
  const [phase, setPhase] = useState<Phase>('idle');
  /** Plane shown in the "sent" confirmation (key = temp id, id = real id). */
  const [sent, setSent] = useState<SentInfo | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const toastSeq = useRef(0);

  useEffect(
    () => () => {
      for (const t of timers.current) clearTimeout(t);
    },
    [],
  );
  const later = useCallback((fn: () => void, ms: number) => {
    timers.current.push(setTimeout(fn, ms));
  }, []);
  const clearTimers = useCallback(() => {
    for (const t of timers.current) clearTimeout(t);
    timers.current = [];
  }, []);

  // ── Filters: restore last-used, persist on change ──────────────────────
  useEffect(() => {
    let cancelled = false;
    void loadSavedFilters().then((saved) => {
      if (cancelled) return;
      if (saved) setFilters(saved);
      setFiltersLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (filtersLoaded) void saveFilters(filters);
  }, [filters, filtersLoaded]);

  const setGender = useCallback(
    (gender: GenderOption) => setFilters((f) => ({ ...f, gender })),
    [],
  );
  const setAge = useCallback(
    (age: AgeOption) => setFilters((f) => ({ ...f, age })),
    [],
  );
  const setDistance = useCallback((distance: DistanceOption) => {
    setFilters((f) => ({ ...f, distance }));
    // Warm up location (and its permission prompt) now rather than at send.
    if (distance !== 'anywhere') void syncLocationIfNeeded({ prompt: true });
  }, []);
  const setCountry = useCallback((country: string | null) => {
    setFilters((f) => ({ ...f, country }));
    setCountryOpen(false);
  }, []);
  const resetFilters = useCallback(() => {
    void Haptics.selectionAsync();
    setFilters(DEFAULT_FILTERS);
  }, []);
  const openCountry = useCallback(() => {
    void Haptics.selectionAsync();
    Keyboard.dismiss();
    setCountryOpen(true);
  }, []);
  const closeCountry = useCallback(() => setCountryOpen(false), []);
  const openFilters = useCallback(() => {
    void Haptics.selectionAsync();
    Keyboard.dismiss();
    setFiltersOpen(true);
  }, []);
  const closeFilters = useCallback(() => setFiltersOpen(false), []);

  // ── Toast ──────────────────────────────────────────────────────────────
  const showToast = useCallback((t: Omit<ToastState, 'id'>) => {
    toastSeq.current += 1;
    setToast({ ...t, id: toastSeq.current });
  }, []);
  const hideToast = useCallback((id: number) => {
    setToast((t) => (t && t.id === id ? null : t));
  }, []);

  // ── Paper → plane → rocket animation (UI thread) ───────────────────────
  // dragY: note follows the finger; fold: corners fold in + paper narrows;
  // planeIn: the folded plane appears; lift: rocket launch; appear: the
  // fresh note fading back in.
  const dragY = useSharedValue(0);
  const fold = useSharedValue(0);
  const planeIn = useSharedValue(0);
  const lift = useSharedValue(0);
  const appear = useSharedValue(1);
  const shakeX = useSharedValue(0);

  const shake = useCallback(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    shakeX.value = withSequence(
      withTiming(-8, { duration: 50 }),
      withTiming(8, { duration: 60 }),
      withTiming(-5, { duration: 60 }),
      withTiming(0, { duration: 50 }),
    );
  }, [shakeX]);

  const springBack = useCallback(() => {
    dragY.value = withSpring(0, { damping: 14, stiffness: 180 });
  }, [dragY]);

  const resetNote = useCallback(() => {
    lift.value = 0;
    fold.value = 0;
    planeIn.value = 0;
    dragY.value = 0;
    appear.value = 0;
    appear.value = withTiming(1, { duration: 350 });
    setPhase('idle');
  }, [lift, fold, planeIn, dragY, appear]);

  /** Fires the request and the rocket at the same moment. */
  const takeOff = useCallback(() => {
    const text = message.trim();
    const l = launch(text, toApiFilters(filters));
    if (!l) {
      resetNote();
      return;
    }
    setPhase('flying');
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    lift.value = withTiming(
      1,
      { duration: LAUNCH_MS, easing: Easing.in(Easing.cubic) },
      (finished) => {
        if (finished) runOnJS(resetNote)();
      },
    );
    const flight: SentInfo = { key: l.tempId, id: l.tempId };
    later(() => setSent(flight), LAUNCH_MS + 150);

    void l.result.then((res) => {
      if (res.ok) {
        setSent((cur) => (cur && cur.key === l.tempId ? { ...cur, id: res.plane.id } : cur));
        return;
      }
      setSent((cur) => (cur && cur.key === l.tempId ? null : cur));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toastSeq.current += 1;
      setToast(toastForFailure(res, toastSeq.current));
      if (res.code === 'NO_PLANES') void refreshBalance();
    });
  }, [message, launch, filters, lift, resetNote, later, refreshBalance]);

  /** Swipe released past the threshold: fold the paper into a plane. */
  const onSwipeSend = useCallback(() => {
    const length = [...message.trim()].length;
    if (length < MIN_LENGTH) {
      springBack();
      shake();
      if (length > 0) {
        showToast({
          icon: 'create-outline',
          title: 'Write a little more',
          body: `A plane needs at least ${MIN_LENGTH} characters.`,
          tone: 'warning',
        });
      }
      return;
    }
    if (count <= 0) {
      springBack();
      showToast({
        icon: 'paper-plane-outline',
        title: "You're out of planes",
        body: refillLabel(nextRefillAt),
        tone: 'warning',
      });
      return;
    }
    Keyboard.dismiss();
    setPhase('folded');
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    dragY.value = withSpring(-HOVER_LIFT, { damping: 16, stiffness: 160 });
    fold.value = withTiming(1, { duration: FOLD_MS, easing: Easing.inOut(Easing.cubic) });
    planeIn.value = withDelay(
      FOLD_MS - 180,
      withSpring(1, { damping: 11, stiffness: 160 }),
    );
    later(() => void Haptics.selectionAsync(), FOLD_MS - 120);
    // Short window to change your mind, then it takes off on its own.
    later(takeOff, FOLD_MS + UNDO_MS);
  }, [message, count, nextRefillAt, springBack, shake, showToast, dragY, fold, planeIn, later, takeOff]);

  /** Cancel during the hover: unfold back into the note, nothing is sent. */
  const cancelLaunch = useCallback(() => {
    clearTimers();
    void Haptics.selectionAsync();
    planeIn.value = withTiming(0, { duration: 180 });
    fold.value = withDelay(80, withTiming(0, { duration: 380, easing: Easing.out(Easing.cubic) }));
    dragY.value = withSpring(0, { damping: 15, stiffness: 170 });
    setPhase('idle');
  }, [clearTimers, planeIn, fold, dragY]);

  // While a swipe-up is in progress, tab paging is paused so the pager can
  // never steal the rest of the gesture.
  const navigation = useNavigation();
  const lockTabSwipe = useCallback(
    (locked: boolean) => navigation.setOptions({ swipeEnabled: !locked }),
    [navigation],
  );

  // Swipe-up gesture (gesture-handler, runs on the UI thread). It activates
  // after 10px upward — before the tab pager's horizontal slop — and fails
  // on a mostly sideways or downward drag so normal tab swipes still work.
  // Once active, gesture-handler cancels the pager's touch natively.
  const swipeActive = useSharedValue(false);
  const swipeUp = Gesture.Pan()
    // No planes → sending is greyed out; the note can still be written.
    .enabled(phase === 'idle' && count > 0)
    .activeOffsetY(-10)
    .failOffsetY(12)
    .failOffsetX([-28, 28])
    .onStart(() => {
      swipeActive.value = true;
      runOnJS(lockTabSwipe)(true);
    })
    .onUpdate((e) => {
      // Rubber-band: follows the finger, resists the further it goes.
      const up = Math.min(0, e.translationY);
      dragY.value = up > -SWIPE_SEND_PX ? up : -SWIPE_SEND_PX + (up + SWIPE_SEND_PX) * 0.35;
    })
    .onEnd((e) => {
      if (e.translationY < -SWIPE_SEND_PX || e.velocityY < -SWIPE_SEND_VELOCITY) {
        runOnJS(onSwipeSend)();
      } else {
        dragY.value = withSpring(0, { damping: 14, stiffness: 180 });
      }
    })
    .onFinalize(() => {
      if (!swipeActive.value) return;
      swipeActive.value = false;
      runOnJS(lockTabSwipe)(false);
    });

  // Keyboard: Android edge-to-edge doesn't resize the window, so lift the
  // content by however much of the keyboard overlaps this screen.
  const keyboard = useAnimatedKeyboard({
    isStatusBarTranslucentAndroid: true,
    isNavigationBarTranslucentAndroid: true,
  });
  const bodyRef = useRef<View>(null);
  const bodyBottomGap = useSharedValue(0);
  const measureBody = useCallback(() => {
    bodyRef.current?.measureInWindow((_x, y, _w, h) => {
      bodyBottomGap.value = Math.max(0, windowHeight - (y + h));
    });
  }, [bodyBottomGap, windowHeight]);
  const keyboardStyle = useAnimatedStyle(() => ({
    paddingBottom: Math.max(0, keyboard.height.value - bodyBottomGap.value),
  }));

  const launchDistance = windowHeight;
  const noteStyle = useAnimatedStyle(() => ({
    opacity: appear.value,
    transform: [
      { translateX: shakeX.value },
      { translateY: dragY.value - lift.value * launchDistance },
      { scale: (1 - fold.value * 0.15) * (0.96 + appear.value * 0.04) },
    ],
  }));
  const paperStyle = useAnimatedStyle(() => ({
    opacity: interpolate(fold.value, [0, 0.75, 0.95], [1, 1, 0], Extrapolation.CLAMP),
    transform: [
      { scaleX: 1 - fold.value * 0.55 },
      { scaleY: 1 - fold.value * 0.3 },
    ],
  }));
  const cornerStyle = useAnimatedStyle(() => ({
    opacity: interpolate(fold.value, [0, 0.15], [0, 1], Extrapolation.CLAMP),
    transform: [{ scale: interpolate(fold.value, [0, 0.7], [0, 1], Extrapolation.CLAMP) }],
  }));
  const planeStyle = useAnimatedStyle(() => ({
    opacity: planeIn.value,
    transform: [
      { scale: 0.4 + planeIn.value * 0.6 - lift.value * 0.35 },
      { rotate: `${-45 + lift.value * 6}deg` },
    ],
  }));
  const trailStyle = useAnimatedStyle(() => ({
    opacity: interpolate(lift.value, [0, 0.1, 0.8, 1], [0, 0.9, 0.6, 0]),
    height: 20 + lift.value * 220,
  }));


  const sentPlane = sent ? sentPlanes.find((p) => p.id === sent.id) : undefined;
  const openAllPlanes = useCallback(() => {
    setSent(null);
    router.push('/planes');
  }, [router]);
  const closeSent = useCallback(() => setSent(null), []);

  // The confirmation is only for the "in flight" moment: once the plane is
  // caught (or runs out of time) close it and say what happened instead.
  const sentStatus = sentPlane?.status;
  useEffect(() => {
    if (!sent || !sentPlane) return;
    if (sentStatus === 'accepted') {
      setSent(null);
      const chatId = sentPlane.chatId;
      showToast({
        icon: 'paper-plane',
        title: `${sentPlane.recipient?.name ?? 'Someone'} caught your plane`,
        body: chatId ? 'Tap to say hi.' : 'Your chat is ready.',
        tone: 'success',
        onPress: chatId ? () => router.push(`/chat/${chatId}`) : undefined,
      });
    } else if (sentStatus === 'expired' || sentStatus === 'rejected') {
      setSent(null);
    }
  }, [sent, sentPlane, sentStatus, showToast, router]);

  // Leaving the Send tab closes it too (a Modal would float over other tabs).
  useFocusEffect(
    useCallback(() => () => setSent(null), []),
  );
  const clearNote = useCallback(() => {
    void Haptics.selectionAsync();
    setMessage('');
  }, []);
  const filtersActive = !isDefaultFilters(filters);
  const outOfPlanes = count <= 0;
  // iOS grouped sheet: grey page with white cells (light), dark page with
  // elevated grey cells (dark).
  const groupedBg = scheme === 'dark' ? c.surface : c.surfaceAlt;
  const cellBg = scheme === 'dark' ? c.surfaceAlt : c.surface;

  return (
    <SafeAreaView edges={['top']} style={[styles.root, { backgroundColor: c.background }]}>
      <TabNavHeader route="/send" title="Send">
        <IconButton
          icon="options-outline"
          label="Who can catch it"
          active={filtersActive}
          onPress={openFilters}
          c={c}
        />
        <PlaneBalance />
      </TabNavHeader>

      <Animated.View
        ref={bodyRef}
        onLayout={measureBody}
        style={[styles.body, keyboardStyle]}
      >
      <Pressable style={styles.flex} onPress={Keyboard.dismiss} accessible={false}>
        <Pressable
          onPress={openFilters}
          hitSlop={8}
          style={({ pressed }) => [
            styles.toChip,
            { backgroundColor: c.surfaceAlt, opacity: pressed ? PRESSED_OPACITY : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Change who can catch this plane"
        >
          <ThemedText style={[styles.toLabel, { color: c.textMuted }]}>To</ThemedText>
          <ThemedText style={[styles.toValue, { color: c.text }]} numberOfLines={1}>
            {summarizeFilters(filters)}
          </ThemedText>
          <Ionicons name="chevron-down" size={13} color={c.textMuted} />
        </Pressable>

        {/* The whole note + hint area takes the swipe, not just the paper. */}
        <GestureDetector gesture={swipeUp}>
        <View style={styles.flex}>
        <View style={styles.stage}>
          {/* Rocket trail under the plane while it climbs. */}
          <Animated.View style={[styles.trail, { backgroundColor: c.tint }, trailStyle]} />
          <Animated.View style={[styles.noteWrap, noteStyle]}>
            <Animated.View
              style={[
                styles.noteShadow,
                paper.shadow ? { backgroundColor: paper.bg, boxShadow: paper.shadow } : { backgroundColor: paper.bg },
                paperStyle,
              ]}
            >
            <View style={[styles.note, { backgroundColor: paper.bg, borderColor: paper.border }]}>
              <TextInput
                value={message}
                onChangeText={setMessage}
                editable={phase === 'idle'}
                placeholder="Tell a stranger something kind, weird, or true…"
                placeholderTextColor={c.textSubtle}
                multiline
                scrollEnabled={false}
                maxLength={MAX_LENGTH}
                textAlignVertical="top"
                style={[
                  styles.noteInput,
                  message.length > LONG_NOTE ? styles.noteInputLong : null,
                  { color: c.text },
                ]}
                accessibilityLabel="Your note"
              />
              <View style={styles.noteFooter}>
                {message.length > 0 && phase === 'idle' ? (
                  <Pressable
                    onPress={clearNote}
                    hitSlop={10}
                    accessibilityRole="button"
                    style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
                  >
                    <ThemedText style={[styles.clear, { color: c.tint }]}>Clear</ThemedText>
                  </Pressable>
                ) : (
                  <View />
                )}
                <ThemedText style={[styles.counter, { color: c.textMuted }]}>
                  {message.length}/{MAX_LENGTH}
                </ThemedText>
              </View>
              {/* Folding corners (the first two folds of a paper plane). */}
              <Animated.View
                pointerEvents="none"
                style={[styles.cornerLeft, { borderTopColor: paper.fold }, cornerStyle]}
              />
              <Animated.View
                pointerEvents="none"
                style={[styles.cornerRight, { borderTopColor: paper.fold }, cornerStyle]}
              />
            </View>
            </Animated.View>
            <Animated.View pointerEvents="none" style={[styles.foldedPlane, planeStyle]}>
              <Ionicons name="paper-plane" size={96} color={c.tint} />
            </Animated.View>
          </Animated.View>
        </View>

        {/* Always-visible action area right under the note. */}
        <View style={styles.actionArea}>
          {phase === 'folded' ? (
            <Animated.View entering={FadeIn.duration(200)} style={styles.cancelWrap}>
              <Pressable
                onPress={cancelLaunch}
                hitSlop={10}
                style={({ pressed }) => [
                  styles.cancelCircle,
                  { backgroundColor: c.surfaceAlt, opacity: pressed ? PRESSED_OPACITY : 1 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Cancel sending"
              >
                <Ionicons name="close" size={24} color={c.text} />
              </Pressable>
              <ThemedText style={[styles.cancelLabel, { color: c.text }]}>Cancel</ThemedText>
              <ThemedText style={[styles.launching, { color: c.textMuted }]}>
                Taking off in a moment…
              </ThemedText>
            </Animated.View>
          ) : phase === 'idle' ? (
            outOfPlanes ? (
              <NoPlanesHint
                nextRefillAt={nextRefillAt}
                onRefillDue={refreshBalance}
                c={c}
              />
            ) : (
              <SwipeHint color={c.tint} text={c.textMuted} onPress={onSwipeSend} />
            )
          ) : null}
        </View>
        </View>
        </GestureDetector>
      </Pressable>
      </Animated.View>

      {toast ? <SendToast key={toast.id} toast={toast} onHide={hideToast} c={c} /> : null}

      <SentModal
        visible={sent !== null}
        plane={sentPlane}
        onClose={closeSent}
        onSeeAll={openAllPlanes}
        c={c}
      />

      <FiltersSheet
        visible={filtersOpen}
        onClose={closeFilters}
        onReset={filtersActive ? resetFilters : undefined}
        background={groupedBg}
        c={c}
      >
        <FiltersCard
          filters={filters}
          onGender={setGender}
          onAge={setAge}
          onDistance={setDistance}
          onOpenCountry={openCountry}
          cellBg={cellBg}
          c={c}
        />
      </FiltersSheet>

      <CountrySheet
        visible={countryOpen}
        value={filters.country}
        onSelect={setCountry}
        onClose={closeCountry}
      />
    </SafeAreaView>
  );
}

// ── Swipe hint ──────────────────────────────────────────────────────────────

function SwipeHint({
  color,
  text,
  onPress,
}: {
  color: string;
  text: string;
  onPress: () => void;
}) {
  const bounce = useSharedValue(0);
  useEffect(() => {
    bounce.value = withRepeat(
      withSequence(
        withTiming(-10, { duration: 600, easing: Easing.out(Easing.quad) }),
        withTiming(0, { duration: 600, easing: Easing.in(Easing.quad) }),
      ),
      -1,
      false,
    );
  }, [bounce]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: bounce.value }] }));
  return (
    <Pressable
      onPress={onPress}
      hitSlop={12}
      style={styles.hint}
      accessibilityRole="button"
      accessibilityLabel="Send the note (or swipe it up)"
    >
      <Animated.View style={[styles.hintArrows, style]}>
        <Ionicons name="chevron-up" size={22} color={color} />
        <Ionicons name="chevron-up" size={22} color={color} style={styles.hintArrow2} />
      </Animated.View>
      <ThemedText style={[styles.hintText, { color: text }]}>Swipe up to send</ThemedText>
    </Pressable>
  );
}

function IconButton({
  icon,
  label,
  active,
  onPress,
  c,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active?: boolean;
  onPress: () => void;
  c: Palette;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.iconBtn,
        { backgroundColor: active ? c.tintMuted : c.surfaceAlt, opacity: pressed ? PRESSED_OPACITY : 1 },
      ]}
    >
      <Ionicons name={icon} size={18} color={active ? c.tint : c.text} />
      {active ? (
        <View style={[styles.filterDot, { backgroundColor: c.tint, borderColor: c.background }]} />
      ) : null}
    </Pressable>
  );
}

// ── Filters ─────────────────────────────────────────────────────────────────

const FiltersCard = memo(function FiltersCard({
  filters,
  onGender,
  onAge,
  onDistance,
  onOpenCountry,
  cellBg,
  c,
}: {
  filters: PlaneFilterState;
  onGender: (v: GenderOption) => void;
  onAge: (v: AgeOption) => void;
  onDistance: (v: DistanceOption) => void;
  onOpenCountry: () => void;
  cellBg: string;
  c: Palette;
}) {
  return (
    <View style={styles.filtersCard}>
      <ThemedText
        style={[styles.filtersSummary, { color: c.textMuted }]}
        numberOfLines={1}
      >
        {summarizeFilters(filters)}
      </ThemedText>

      <FilterChipRow
        label="Gender"
        icon="person-outline"
        options={GENDER_OPTIONS}
        value={filters.gender}
        onChange={onGender}
      />
      <FilterChipRow
        label="Age"
        icon="people-outline"
        options={AGE_OPTIONS}
        value={filters.age}
        onChange={onAge}
      />
      <FilterChipRow
        label="Distance"
        icon="navigate-outline"
        options={DISTANCE_OPTIONS}
        value={filters.distance}
        onChange={onDistance}
        hint={filters.distance !== 'anywhere' ? 'Uses your approx. location' : undefined}
      />

      <View style={styles.countryBlock}>
        <View style={styles.countryLabelRow}>
          <Ionicons name="globe-outline" size={13} color={c.textMuted} />
          <ThemedText style={[styles.countryLabel, { color: c.textMuted }]}>Country</ThemedText>
        </View>
        <Pressable
          onPress={onOpenCountry}
          accessibilityRole="button"
          accessibilityLabel="Choose country"
          style={({ pressed }) => [
            styles.countryBtn,
            { backgroundColor: pressed ? c.border : cellBg },
          ]}
        >
          <ThemedText variant="body" style={styles.flex} numberOfLines={1}>
            Country
          </ThemedText>
          <ThemedText
            variant="body"
            style={[styles.countryValue, { color: filters.country ? c.text : c.textMuted }]}
            numberOfLines={1}
          >
            {filters.country ? withFlag(filters.country) : 'Anywhere'}
          </ThemedText>
          <Ionicons name="chevron-forward" size={16} color={c.textSubtle} />
        </Pressable>
      </View>
    </View>
  );
});

/** "2 new planes in 5h 12m" — or a generic line when the time is unknown. */
function refillLabel(at: Date | null, now = Date.now()): string {
  if (!at) return 'New planes arrive every 24 hours.';
  const ms = at.getTime() - now;
  if (ms <= 60_000) return '2 new planes are landing now.';
  const mins = Math.ceil(ms / 60_000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `2 new planes in ${h > 0 ? `${h}h ` : ''}${m}m.`;
}

/**
 * Greyed-out send affordance shown while the balance is 0, with a live
 * countdown to the refill. Ticks every minute (and on returning to the app);
 * once the refill time passes it asks the server for the new balance, and
 * keeps retrying each tick until the planes show up.
 */
function NoPlanesHint({
  nextRefillAt,
  onRefillDue,
  c,
}: {
  nextRefillAt: Date | null;
  onRefillDue: () => void;
  c: Palette;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setNow(Date.now());
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);
  const due = nextRefillAt !== null && nextRefillAt.getTime() <= now;
  useEffect(() => {
    if (due) onRefillDue();
  }, [due, now, onRefillDue]);

  return (
    <View
      style={styles.hint}
      accessible
      accessibilityRole="text"
      accessibilityState={{ disabled: true }}
      accessibilityLabel={`No planes left. ${refillLabel(nextRefillAt, now)}`}
    >
      <View style={styles.hintArrows}>
        <Ionicons name="chevron-up" size={22} color={c.textSubtle} />
        <Ionicons name="chevron-up" size={22} color={c.textSubtle} style={styles.hintArrow2} />
      </View>
      <ThemedText style={[styles.hintText, { color: c.textSubtle }]}>No planes left</ThemedText>
      <ThemedText style={[styles.noPlanesSub, { color: c.textMuted }]}>
        {refillLabel(nextRefillAt, now)}
      </ThemedText>
    </View>
  );
}

// ── "Plane sent" confirmation ──────────────────────────────────────────────

function SentModal({
  visible,
  plane,
  onClose,
  onSeeAll,
  c,
}: {
  visible: boolean;
  plane?: LiveSentPlane;
  onClose: () => void;
  onSeeAll: () => void;
  c: Palette;
}) {
  const recipient = plane?.recipient;
  const location = recipient?.location ? locationWithFlag(recipient.location) : null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <Pressable style={styles.modalBackdrop} onPress={onClose} accessibilityLabel="Close" />
        <Animated.View
          entering={FadeInDown.springify().damping(16)}
          style={[styles.modalCard, { backgroundColor: c.surface }]}
        >
          <Pressable
            onPress={onClose}
            hitSlop={12}
            style={[styles.modalClose, { backgroundColor: c.surfaceAlt }]}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <Ionicons name="close" size={16} color={c.textMuted} />
          </Pressable>

          {recipient ? (
            <>
              <Avatar uri={recipient.avatarUrl} name={recipient.name} size={76} />
              <ThemedText style={[styles.modalKicker, { color: c.textMuted }]}>
                Your plane landed with
              </ThemedText>
              <ThemedText variant="title2" style={styles.modalName} numberOfLines={1}>
                {recipient.name}
              </ThemedText>
              <View style={styles.modalFacts}>
                <View style={[styles.modalFact, { backgroundColor: c.surfaceAlt }]}>
                  <Ionicons name="calendar-outline" size={13} color={c.textMuted} />
                  <ThemedText style={[styles.modalFactText, { color: c.text }]}>
                    {recipient.age != null ? `${recipient.age} yrs` : 'Age hidden'}
                  </ThemedText>
                </View>
                <View style={[styles.modalFact, { backgroundColor: c.surfaceAlt }]}>
                  <Ionicons name="location-outline" size={13} color={c.textMuted} />
                  <ThemedText style={[styles.modalFactText, { color: c.text }]} numberOfLines={1}>
                    {location ?? 'Somewhere'}
                  </ThemedText>
                </View>
              </View>
            </>
          ) : (
            <>
              <View style={[styles.modalPlane, { backgroundColor: c.tintMuted }]}>
                <Ionicons name="paper-plane" size={34} color={c.tint} />
              </View>
              <View style={styles.modalSearching}>
                <ThemedText variant="title2" style={styles.modalName}>Finding someone</ThemedText>
                <FlyingDots color={c.tint} />
              </View>
              <ThemedText style={[styles.modalKicker, { color: c.textMuted }]}>
                You&apos;ll see who caught it here and in your planes.
              </ThemedText>
            </>
          )}

          <Pressable
            onPress={onSeeAll}
            style={({ pressed }) => [
              styles.modalPrimary,
              { backgroundColor: pressed ? c.tintPressed : c.tint },
            ]}
            accessibilityRole="button"
          >
            <ThemedText style={styles.modalPrimaryLabel}>View all planes</ThemedText>
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}

/** "Mumbai, India" → "Mumbai, 🇮🇳 India" when the country is known. */
function locationWithFlag(location: string): string {
  const parts = location.split(',').map((p) => p.trim());
  const last = parts[parts.length - 1];
  const flag = countryFlag(last);
  if (!flag) return location;
  parts[parts.length - 1] = `${flag} ${last}`;
  return parts.join(', ');
}

// ── Filters sheet ───────────────────────────────────────────────────────────

function FiltersSheet({
  visible,
  onClose,
  onReset,
  background,
  c,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  /** Shown as a tint "Reset" in the sheet's nav bar when filters are set. */
  onReset?: () => void;
  background: string;
  c: Palette;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetRoot}>
        <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityLabel="Close filters" />
        <View
          style={[
            styles.sheet,
            { backgroundColor: background, paddingBottom: insets.bottom + Spacing.md },
          ]}
        >
          <View style={[styles.sheetHandle, { backgroundColor: c.borderStrong }]} />
          <View style={styles.sheetBar}>
            <View style={styles.sheetBarSide}>
              {onReset ? (
                <Pressable
                  onPress={onReset}
                  hitSlop={10}
                  accessibilityRole="button"
                  style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
                >
                  <ThemedText variant="body" style={{ color: c.tint }}>
                    Reset
                  </ThemedText>
                </Pressable>
              ) : null}
            </View>
            <ThemedText variant="headline" style={styles.sheetTitle} numberOfLines={1}>
              Who Catches It?
            </ThemedText>
            <View style={[styles.sheetBarSide, styles.sheetBarRight]}>
              <Pressable
                onPress={onClose}
                hitSlop={10}
                accessibilityRole="button"
                style={({ pressed }) => ({ opacity: pressed ? PRESSED_OPACITY : 1 })}
              >
                <ThemedText variant="headline" style={{ color: c.tint }}>
                  Done
                </ThemedText>
              </Pressable>
            </View>
          </View>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetContent}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// ── Toast ───────────────────────────────────────────────────────────────────

function SendToast({
  toast,
  onHide,
  c,
}: {
  toast: ToastState;
  onHide: (id: number) => void;
  c: Palette;
}) {
  const y = useSharedValue(-140);
  const id = toast.id;

  useEffect(() => {
    y.value = withSequence(
      withSpring(0, { damping: 16, stiffness: 180 }),
      withDelay(
        3800,
        withTiming(-140, { duration: 260 }, (finished) => {
          if (finished) runOnJS(onHide)(id);
        }),
      ),
    );
  }, [y, id, onHide]);

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: y.value }],
  }));

  const tint =
    toast.tone === 'success' ? c.success : toast.tone === 'warning' ? c.warning : c.danger;

  return (
    <Animated.View style={[styles.toastWrap, style]}>
      <Pressable
        onPress={() => {
          toast.onPress?.();
          y.value = withTiming(-140, { duration: 200 }, (finished) => {
            if (finished) runOnJS(onHide)(id);
          });
        }}
        style={[styles.toast, { backgroundColor: c.surface, borderColor: c.border }]}
        accessibilityRole={toast.onPress ? 'button' : undefined}
      >
        <View style={[styles.toastIcon, { backgroundColor: tint }]}>
          <Ionicons name={toast.icon} size={17} color="#fff" />
        </View>
        <View style={styles.flex}>
          <ThemedText style={styles.toastTitle} numberOfLines={2}>
            {toast.title}
          </ThemedText>
          <ThemedText style={[styles.toastBody, { color: c.textMuted }]}>{toast.body}</ThemedText>
        </View>
      </Pressable>
    </Animated.View>
  );
}

// ── Styles ──────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  actionArea: { height: 132, alignItems: 'center', justifyContent: 'center', paddingTop: Spacing.md },
  body: { flex: 1, paddingHorizontal: Spacing.lg, paddingBottom: Spacing.lg },
  cancelCircle: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  cancelLabel: { ...Type.headline, marginTop: Spacing.xs },
  cancelWrap: { alignItems: 'center', gap: 2 },
  clear: { ...Type.subheadline },
  cornerLeft: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 0,
    height: 0,
    borderTopWidth: 140,
    borderRightWidth: 140,
    borderRightColor: 'transparent',
  },
  cornerRight: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 0,
    height: 0,
    borderTopWidth: 140,
    borderLeftWidth: 140,
    borderLeftColor: 'transparent',
  },
  counter: { ...Type.footnote, fontVariant: ['tabular-nums'] },
  countryBlock: { gap: Spacing.sm },
  countryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    minHeight: 44,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 11,
    borderRadius: Radii.md,
  },
  // iOS grouped-list section header.
  countryLabel: { ...Type.footnote, textTransform: 'uppercase' },
  countryLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: Spacing.xs },
  countryValue: { flexShrink: 1, maxWidth: '60%' },
  filterDot: {
    position: 'absolute',
    top: 3,
    right: 3,
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
  },
  filtersCard: { gap: Spacing.xl },
  filtersSummary: { ...Type.subheadline, textAlign: 'center', marginTop: -Spacing.sm },
  flex: { flex: 1 },
  foldedPlane: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  hint: { alignItems: 'center', gap: Spacing.xs },
  hintArrow2: { marginTop: -12, opacity: 0.45 },
  hintArrows: { alignItems: 'center' },
  hintText: { ...Type.subheadline },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  launching: { ...Type.footnote },
  modalBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalCard: {
    width: '100%',
    maxWidth: 340,
    borderRadius: 22,
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing['2xl'],
    paddingBottom: Spacing.xl,
    alignItems: 'center',
    gap: Spacing.sm,
    boxShadow: '0px 12px 40px rgba(0,0,0,0.18)',
  },
  modalClose: { position: 'absolute', top: Spacing.md, right: Spacing.md, width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', zIndex: 1 },
  modalFact: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: Radii.pill, maxWidth: '100%' },
  modalFactText: { ...Type.footnote, fontWeight: '500', flexShrink: 1 },
  modalFacts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: Spacing.xs },
  modalKicker: { ...Type.footnote, textAlign: 'center', marginTop: Spacing.sm },
  modalName: { textAlign: 'center' },
  modalPlane: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  modalPrimary: { alignSelf: 'stretch', height: 50, borderRadius: Radii.button, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.lg },
  modalPrimaryLabel: { ...Type.headline, color: '#fff' },
  modalRoot: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.xl },
  modalSearching: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: Spacing.xs },
  // Carries the paper's shadow — outside the clipped `note`, since iOS
  // clips shadows on overflow:hidden views.
  noteShadow: {
    ...StyleSheet.absoluteFillObject,
    borderRadius: 20,
  },
  note: {
    flex: 1,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.xl,
    paddingTop: Spacing.xl,
    paddingBottom: Spacing.lg,
    overflow: 'hidden',
  },
  noteFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: Spacing.sm },
  noteInput: { flex: 1, fontSize: 18, lineHeight: 27, letterSpacing: -0.44, padding: 0, margin: 0 },
  noteInputLong: { fontSize: 15, lineHeight: 21, letterSpacing: -0.24 },
  noteWrap: { flex: 1, maxHeight: 400, alignItems: 'center', justifyContent: 'center' },
  noPlanesSub: { ...Type.footnote, textAlign: 'center' },
  root: { flex: 1 },
  sheet: {
    maxHeight: '85%',
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    paddingHorizontal: Spacing.lg,
    paddingTop: 6,
  },
  sheetBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheetBar: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginBottom: Spacing.md },
  sheetBarRight: { alignItems: 'flex-end' },
  sheetBarSide: { width: 72 },
  sheetContent: { paddingBottom: Spacing.lg },
  // iOS sheet grabber.
  sheetHandle: {
    alignSelf: 'center',
    width: 36,
    height: 5,
    borderRadius: 2.5,
    marginBottom: Spacing.sm,
  },
  sheetRoot: { flex: 1, justifyContent: 'flex-end' },
  sheetTitle: { flex: 1, textAlign: 'center' },
  stage: { flex: 1, minHeight: 140, alignItems: 'stretch', justifyContent: 'center' },
  toChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 14,
    marginTop: Spacing.xs,
    marginBottom: Spacing.lg,
    borderRadius: Radii.pill,
    alignSelf: 'center',
    maxWidth: '100%',
  },
  toLabel: { ...Type.subheadline },
  toValue: { ...Type.subheadline, fontWeight: '600', flexShrink: 1 },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: Radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    boxShadow: '0px 2px 6px rgba(0,0,0,0.06), 0px 10px 30px rgba(0,0,0,0.12)',
  },
  toastBody: { ...Type.subheadline, marginTop: 1 },
  toastIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastTitle: { ...Type.headline },
  toastWrap: {
    position: 'absolute',
    top: Spacing.sm,
    left: Spacing.lg,
    right: Spacing.lg,
  },
  trail: { position: 'absolute', alignSelf: 'center', bottom: '50%', width: 4, borderRadius: 2 },
});
