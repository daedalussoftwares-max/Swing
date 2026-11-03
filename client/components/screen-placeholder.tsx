/**
 * Shared empty-state for tab screens that aren't built yet: large-title
 * header + a centred icon and message (defaults to "Coming soon").
 *
 * Wrapped in a TabSwipeRegion and the tab-focus fade so it behaves like
 * the other tabs.
 */

import { Ionicons } from '@/lib/native/vector-icons';
import type { ComponentProps } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TabNavHeader } from '@/components/tab-nav-header';
import { TabSwipeRegion, type TabRoute } from '@/components/tab-swipe-region';
import { ThemedText } from '@/components/themed-text';
import { Colors, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTabFocusFade } from '@/hooks/use-tab-focus-fade';

type IoniconName = ComponentProps<typeof Ionicons>['name'];

type Props = {
  /** Header large title (the tab name). */
  title: string;
  icon: IoniconName;
  currentRoute: TabRoute;
  /** Centred message under the icon. */
  message?: string;
};

export function ScreenPlaceholder({ title, icon, currentRoute, message = 'Coming soon' }: Props) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const fadeStyle = useTabFocusFade();

  return (
    <SafeAreaView edges={['top']} style={[styles.root, { backgroundColor: c.background }]}>
      <TabSwipeRegion currentRoute={currentRoute} style={styles.fill}>
        <TabNavHeader route={currentRoute} title={title} />
        <Animated.View style={[styles.body, fadeStyle]}>
          <View style={[styles.iconCircle, { backgroundColor: c.tintMuted }]}>
            <Ionicons name={icon} size={36} color={c.tint} />
          </View>
          <ThemedText variant="title2">{message}</ThemedText>
        </Animated.View>
      </TabSwipeRegion>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  fill: { flex: 1 },
  body: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xl,
    gap: Spacing.lg,
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
