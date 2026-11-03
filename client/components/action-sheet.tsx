/**
 * Lightweight bottom-sheet style modal for action menus.
 *
 * Used by:
 *   - ChatActionMenu (Pin / Delete / Block / Report)
 *   - SendModeSheet (Send / Send once / Cancel)
 *
 * Renders a dimmed backdrop + an iOS-style floating action group with a
 * separate Cancel card. Tap on the backdrop OR Cancel
 * dismisses; the host owns each row's `onPress`.
 */

import { Ionicons } from '@/lib/native/vector-icons';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Colors, Radii, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import * as Haptics from '@/lib/native/haptics';

export type ActionSheetItem = {
  id: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  /** Renders in danger red (e.g. Delete). */
  destructive?: boolean;
  /** Renders in tint color (highlights, e.g. primary action). */
  primary?: boolean;
  onPress: () => void;
  /** Optional sub-label rendered in muted text below the main label. */
  subtitle?: string;
};

type Props = {
  visible: boolean;
  title?: string;
  items: ActionSheetItem[];
  onClose: () => void;
  showCancel?: boolean;
};

export function ActionSheet({
  visible,
  title,
  items,
  onClose,
  showCancel = true,
}: Props) {
  const scheme = useColorScheme();
  const c = Colors[scheme];

  const colorFor = (item: ActionSheetItem) =>
    item.destructive ? c.danger : item.primary ? c.tint : c.text;

  // iOS action sheet: a floating rounded group of actions (label left,
  // icon right, hairline separators) and a separate Cancel card below.
  return (
    <Modal
      transparent
      animationType="slide"
      visible={visible}
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* Inner Pressable absorbs taps on the sheet body so they don't
            close the modal. */}
        <Pressable onPress={(e) => e.stopPropagation()}>
          <SafeAreaView edges={['bottom']} style={styles.safe}>
            <View style={[styles.group, { backgroundColor: c.surface }]}>
              {title ? (
                <View style={[styles.titleWrap, { borderBottomColor: c.border }]}>
                  <ThemedText variant="footnote" style={[styles.title, { color: c.textMuted }]}>
                    {title}
                  </ThemedText>
                </View>
              ) : null}

              {items.map((item, i) => (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    item.onPress();
                  }}
                  style={({ pressed }) => [
                    styles.item,
                    i < items.length - 1 && {
                      borderBottomWidth: StyleSheet.hairlineWidth,
                      borderBottomColor: c.border,
                    },
                    { backgroundColor: pressed ? c.surfaceAlt : 'transparent' },
                  ]}
                  accessibilityRole="button"
                >
                  <View style={styles.itemText}>
                    <ThemedText variant="body" style={{ color: colorFor(item) }}>
                      {item.label}
                    </ThemedText>
                    {item.subtitle ? (
                      <ThemedText variant="footnote" style={[styles.itemSub, { color: c.textMuted }]}>
                        {item.subtitle}
                      </ThemedText>
                    ) : null}
                  </View>
                  <Ionicons name={item.icon} size={22} color={colorFor(item)} />
                </Pressable>
              ))}
            </View>

            {showCancel ? (
              <Pressable
                onPress={onClose}
                style={({ pressed }) => [
                  styles.group,
                  styles.cancel,
                  { backgroundColor: pressed ? c.surfaceAlt : c.surface },
                ]}
                accessibilityRole="button"
              >
                <ThemedText variant="headline" style={{ color: c.text }}>
                  Cancel
                </ThemedText>
              </Pressable>
            ) : null}
          </SafeAreaView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  safe: {
    paddingHorizontal: Spacing.sm,
    paddingBottom: Spacing.sm,
    gap: Spacing.sm,
  },
  group: {
    borderRadius: Radii.button,
    overflow: 'hidden',
  },
  titleWrap: {
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: {
    textAlign: 'center',
    fontWeight: '600',
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.lg,
    minHeight: 56,
    paddingVertical: Spacing.md,
  },
  itemText: { flex: 1 },
  itemSub: { marginTop: 2 },
  cancel: {
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
