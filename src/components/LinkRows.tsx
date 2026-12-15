import React from 'react';
import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { UI_COLORS, UI_RADII } from '../theme/ui';
import Chevron from './Chevron';

export type LinkRow = {
  key: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
};

/** A compact list of places to go, used wherever a screen links to another. */
export default function LinkRows({ rows, style }: { rows: LinkRow[]; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.list, style]}>
      {rows.map((row, index) => (
        <TouchableOpacity
          key={row.key}
          style={[styles.row, index > 0 && styles.divider]}
          activeOpacity={0.7}
          onPress={row.onPress}
          accessibilityRole="button"
        >
          <Ionicons name={row.icon} size={20} color={UI_COLORS.tabActive} />
          <Text style={styles.label} numberOfLines={1}>{row.label}</Text>
          <Chevron size={16} color={UI_COLORS.textLight} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.sm,
    paddingHorizontal: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: UI_COLORS.divider,
  },
  label: {
    flex: 1,
    fontSize: 15,
    color: UI_COLORS.white,
  },
});
