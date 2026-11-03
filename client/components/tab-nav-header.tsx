/**
 * Shared tab-screen header chrome.
 *
 * iOS style: tab screens have no back button (the tab bar is the
 * navigation). Pass `title` for a large title (34pt bold) on the left;
 * `children` go on the right as header actions — or, without a title,
 * fill the row (e.g. the Home logo + icons).
 */

import { StyleSheet, View, type ViewStyle } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { type TabRoute } from '@/components/tab-swipe-region';

type Props = {
  /** Kept for call-site compatibility; tab headers no longer show a back button. */
  route: TabRoute;
  /** Large title shown on the left. */
  title?: string;
  children?: React.ReactNode;
  style?: ViewStyle;
  /** Tighter horizontal inset — home logo / icons flush to screen edges. */
  compact?: boolean;
};

export function TabNavHeader({ title, children, style, compact }: Props) {
  return (
    <View style={[styles.row, compact ? styles.rowCompact : null, style]}>
      {title ? (
        <View style={styles.titled}>
          <ThemedText variant="largeTitle" numberOfLines={1} style={styles.title}>
            {title}
          </ThemedText>
          {children ? <View style={styles.actions}>{children}</View> : null}
        </View>
      ) : (
        <View style={styles.content}>{children}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.sm,
    minHeight: 52,
  },
  rowCompact: {
    paddingHorizontal: Spacing.sm,
  },
  titled: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    minWidth: 0,
  },
  title: {
    flexShrink: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  content: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minWidth: 0,
  },
});
