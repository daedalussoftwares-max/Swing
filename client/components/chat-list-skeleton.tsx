/**
 * Placeholder rows shown while the chat list loads for the first time
 * after launch (same idea as WhatsApp / Instagram shimmer rows).
 */

import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { Colors, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';

const ROWS = 8;

export function ChatListSkeleton() {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const pulse = useSharedValue(0.45);

  useEffect(() => {
    pulse.value = withRepeat(
      withTiming(1, { duration: 750, easing: Easing.inOut(Easing.ease) }),
      -1,
      true,
    );
  }, [pulse]);

  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <Animated.View style={pulseStyle} accessibilityLabel="Loading chats">
      {Array.from({ length: ROWS }).map((_, i) => (
        <View key={i}>
          <View style={styles.row}>
            <View style={[styles.avatar, { backgroundColor: c.surfaceAlt }]} />
            <View style={styles.lines}>
              <View style={styles.topLine}>
                <View
                  style={[
                    styles.name,
                    { width: `${40 + ((i * 17) % 25)}%`, backgroundColor: c.surfaceAlt },
                  ]}
                />
                <View style={[styles.time, { backgroundColor: c.surfaceAlt }]} />
              </View>
              <View
                style={[
                  styles.preview,
                  { width: `${70 + ((i * 11) % 25)}%`, backgroundColor: c.surfaceAlt },
                ]}
              />
              <View
                style={[
                  styles.preview,
                  { width: `${35 + ((i * 13) % 30)}%`, backgroundColor: c.surfaceAlt },
                ]}
              />
            </View>
          </View>
          {i < ROWS - 1 ? (
            <View style={[styles.separator, { backgroundColor: c.border }]} />
          ) : null}
        </View>
      ))}
    </Animated.View>
  );
}

// Mirrors ChatsScreen row metrics: 54pt avatar, 16pt inset, 12pt gap,
// headline + two subheadline lines, full-width hairline separator.
const AVATAR_SIZE = 54;

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    paddingVertical: 10,
    minHeight: AVATAR_SIZE + 20,
  },
  avatar: { width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2 },
  lines: { flex: 1, gap: 7 },
  topLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  name: { height: 14, borderRadius: 7 },
  time: { width: 44, height: 11, borderRadius: 5.5 },
  preview: { height: 11, borderRadius: 5.5 },
  separator: {
    height: StyleSheet.hairlineWidth,
  },
});
