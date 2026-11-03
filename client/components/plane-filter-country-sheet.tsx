/**
 * Bottom-sheet country picker for the send-screen filters.
 * "Anywhere" (null) + the curated list from `lib/countries.ts`, with a
 * quick search box. iOS sheet look: grabber, centred title with a tint
 * "Done", search field, plain list with inset separators + checkmark.
 */

import * as Haptics from '@/lib/native/haptics';
import { Ionicons } from '@/lib/native/vector-icons';
import { memo, useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { Colors, PRESSED_OPACITY, Radii, Spacing, Type } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { COUNTRIES, withFlag } from '@/lib/countries';

type Props = {
  visible: boolean;
  value: string | null;
  onSelect: (country: string | null) => void;
  onClose: () => void;
};

type Row = { key: string; label: string; value: string | null };

const ANYWHERE: Row = { key: '__anywhere__', label: '🌍 Anywhere', value: null };
const ALL_ROWS: Row[] = [
  ANYWHERE,
  ...[...COUNTRIES].sort().map((c) => ({ key: c, label: withFlag(c), value: c })),
];

export function CountrySheet({ visible, value, onSelect, onClose }: Props) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  const { height } = useWindowDimensions();
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ALL_ROWS;
    return ALL_ROWS.filter(
      (r) => r.value !== null && r.label.toLowerCase().includes(q),
    );
  }, [query]);

  const close = useCallback(() => {
    setQuery('');
    onClose();
  }, [onClose]);

  const pick = useCallback(
    (v: string | null) => {
      void Haptics.selectionAsync();
      setQuery('');
      onSelect(v);
    },
    [onSelect],
  );

  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={close}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        <SafeAreaView
          edges={['bottom']}
          style={[
            styles.sheet,
            {
              backgroundColor: c.surface,
              maxHeight: height * 0.72,
            },
          ]}
        >
          <View style={[styles.handle, { backgroundColor: c.borderStrong }]} />
          <View style={styles.titleRow}>
            <View style={styles.titleSide} />
            <ThemedText variant="headline" style={styles.title} numberOfLines={1}>
              Country
            </ThemedText>
            <Pressable
              onPress={close}
              hitSlop={10}
              style={({ pressed }) => [styles.titleSide, { opacity: pressed ? PRESSED_OPACITY : 1 }]}
              accessibilityRole="button"
              accessibilityLabel="Done"
            >
              <ThemedText style={[styles.done, { color: c.tint }]}>Done</ThemedText>
            </Pressable>
          </View>
          <View style={[styles.search, { backgroundColor: c.surfaceAlt }]}>
            <Ionicons name="search" size={16} color={c.textMuted} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search"
              placeholderTextColor={c.textMuted}
              clearButtonMode="while-editing"
              style={[styles.searchInput, { color: c.text }]}
              autoCorrect={false}
              returnKeyType="search"
            />
          </View>
          <FlatList
            data={rows}
            keyExtractor={(r) => r.key}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <CountryRow
                row={item}
                selected={item.value === value}
                onPick={pick}
              />
            )}
            ListEmptyComponent={
              <ThemedText style={[styles.empty, { color: c.textMuted }]}>
                No match — try another name.
              </ThemedText>
            }
            contentContainerStyle={styles.list}
          />
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const CountryRow = memo(function CountryRow({
  row,
  selected,
  onPick,
}: {
  row: Row;
  selected: boolean;
  onPick: (v: string | null) => void;
}) {
  const scheme = useColorScheme() ?? 'light';
  const c = Colors[scheme];
  return (
    <Pressable
      onPress={() => onPick(row.value)}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: c.surfaceAlt },
      ]}
    >
      <View style={[styles.rowInner, { borderBottomColor: c.border }]}>
        <ThemedText variant="body" style={styles.rowLabel} numberOfLines={1}>
          {row.label}
        </ThemedText>
        {selected ? <Ionicons name="checkmark" size={20} color={c.tint} /> : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  sheet: {
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    paddingTop: 6,
    overflow: 'hidden',
  },
  // iOS sheet grabber.
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 5,
    borderRadius: 2.5,
    marginBottom: Spacing.sm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: Spacing.lg,
    marginBottom: Spacing.xs,
  },
  titleSide: { width: 64, alignItems: 'flex-end' },
  title: { flex: 1, textAlign: 'center' },
  done: { ...Type.headline },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radii.md,
  },
  searchInput: { flex: 1, ...Type.body, paddingVertical: 0 },
  list: { paddingBottom: Spacing.lg },
  row: { paddingLeft: Spacing.lg },
  rowInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    minHeight: 44,
    paddingVertical: 11,
    paddingRight: Spacing.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLabel: { flex: 1 },
  empty: { ...Type.subheadline, textAlign: 'center', paddingVertical: Spacing.xl },
});
