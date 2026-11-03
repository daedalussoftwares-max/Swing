/**
 * Heads-up banner for messages and planes that arrive while the app is open
 * (the OS push is suppressed in foreground). Messages show when that chat
 * isn't on screen; planes when the Home inbox isn't. Tap opens the chat /
 * plane; it auto-hides after a few seconds.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { Ionicons } from '@/lib/native/vector-icons';
import { ThemedText } from '@/components/themed-text';
import { Colors, Radii, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useChatsActions } from '@/lib/chats-context';
import { useInboxPlanes } from '@/lib/inbox-planes-context';
import { onRealtime } from '@/lib/realtime-ws';
import * as Haptics from '@/lib/native/haptics';
import { navigationRef } from '@/lib/router';

const VISIBLE_MS = 3500;

type Banner = {
  key: number;
  title: string;
  preview: string;
  avatarUrl?: string;
  avatarName: string;
  /** Show this icon instead of an avatar (system notices, e.g. refills). */
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  open: () => void;
};

export function InAppMessageBanner() {
  const { subscribeIncoming } = useChatsActions();
  const { subscribeArrivals } = useInboxPlanes();
  const insets = useSafeAreaInsets();
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const [current, setCurrent] = useState<Banner | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = null;
    setCurrent(null);
  }, []);

  const show = useCallback((banner: Omit<Banner, 'key'>) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCurrent({ ...banner, key: Date.now() });
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      hideTimer.current = null;
      setCurrent(null);
    }, VISIBLE_MS);
  }, []);

  // Rendered outside the navigator, so navigate via the root ref.
  useEffect(
    () =>
      subscribeIncoming((e) =>
        show({
          title: e.partnerName,
          preview: e.preview,
          avatarUrl: e.partnerAvatarUrl,
          avatarName: e.partnerName,
          label: `New message from ${e.partnerName}`,
          open: () => {
            if (navigationRef.isReady()) navigationRef.navigate('Chat', { chatId: e.chatId });
          },
        }),
      ),
    [subscribeIncoming, show],
  );

  useEffect(
    () =>
      subscribeArrivals((plane) => {
        // Already looking at the inbox — the card itself is the news.
        if (navigationRef.isReady() && navigationRef.getCurrentRoute()?.name === 'Home') return;
        show({
          title: `New paper plane from ${plane.sender.name}`,
          preview: plane.message,
          avatarUrl: plane.sender.avatarUrl,
          avatarName: plane.sender.name,
          label: `New plane from ${plane.sender.name}`,
          open: () => {
            if (navigationRef.isReady()) navigationRef.navigate('PlaneDetail', { id: plane.id });
          },
        });
      }),
    [subscribeArrivals, show],
  );

  // Planes refilled while the app is open (the push only goes to closed apps).
  useEffect(
    () =>
      onRealtime((type, data) => {
        if (type !== 'planes.refilled') return;
        const amount = (data as { amount?: number } | null)?.amount ?? 2;
        show({
          title: 'Your planes are back',
          preview: `You have ${amount} new planes. Write a note and send it off.`,
          avatarName: 'Swing',
          icon: 'paper-plane',
          label: 'Your planes are back',
          open: () => {
            if (navigationRef.isReady()) navigationRef.navigate('Main', { screen: 'Send' });
          },
        });
      }),
    [show],
  );

  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    [],
  );

  if (!current) return null;

  return (
    <View pointerEvents="box-none" style={[styles.host, { top: insets.top + 6 }]}>
      <Animated.View
        // Plain fade — no slide or spring bounce.
        entering={FadeIn.duration(180)}
        exiting={FadeOut.duration(150)}
        style={[
          styles.card,
          { backgroundColor: c.surface, borderColor: c.border, shadowColor: '#000' },
        ]}
      >
        <Pressable
          style={styles.row}
          onPress={() => {
            hide();
            current.open();
          }}
          accessibilityRole="button"
          accessibilityLabel={current.label}
        >
          {current.icon ? (
            <View style={[styles.icon, { backgroundColor: c.tintMuted }]}>
              <Ionicons name={current.icon} size={20} color={c.tint} />
            </View>
          ) : (
            <Avatar uri={current.avatarUrl} name={current.avatarName} size={40} />
          )}
          <View style={styles.text}>
            <ThemedText style={styles.name} numberOfLines={1}>
              {current.title}
            </ThemedText>
            <ThemedText style={[styles.preview, { color: c.textMuted }]} numberOfLines={2}>
              {current.preview}
            </ThemedText>
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    left: Spacing.md,
    right: Spacing.md,
    zIndex: 1000,
    elevation: 1000,
  },
  card: {
    borderRadius: Radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    shadowOpacity: 0.15,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    padding: Spacing.md,
  },
  text: { flex: 1 },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: { fontSize: 15, fontWeight: '700' },
  preview: { fontSize: 13, marginTop: 2 },
});
