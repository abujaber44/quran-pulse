import React from 'react';
import { StyleProp, StyleSheet, Text, TouchableOpacity, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { UI_COLORS, UI_RADII } from '../theme/ui';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={styles.header}>
      <Text style={styles.headerTitle} accessibilityRole="header">{title}</Text>
      {action && onAction ? (
        <TouchableOpacity onPress={onAction} accessibilityRole="button" hitSlop={10}>
          <Text style={styles.headerAction}>{action}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/** A small shortcut, laid out three to a row. */
export function Tile({
  icon,
  title,
  detail,
  badge,
  tone = 'mint',
  half = false,
  onPress,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  badge?: number;
  tone?: 'mint' | 'gold';
  /** Two to a row instead of three */
  half?: boolean;
  onPress: () => void;
}) {
  const color = tone === 'gold' ? UI_COLORS.gold : UI_COLORS.mint;
  return (
    <TouchableOpacity style={[styles.tile, half && styles.tileHalf]} activeOpacity={0.75} onPress={onPress} accessibilityRole="button">
      <View style={[styles.tileIcon, { backgroundColor: tone === 'gold' ? UI_COLORS.goldSoft : UI_COLORS.mintSoft }]}>
        <Ionicons name={icon} size={22} color={color} />
      </View>
      {badge ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      ) : null}
      <Text style={styles.tileTitle} numberOfLines={2}>{title}</Text>
      {detail ? <Text style={styles.tileDetail} numberOfLines={1}>{detail}</Text> : null}
    </TouchableOpacity>
  );
}

export function TileGrid({ children }: { children: React.ReactNode }) {
  return <View style={styles.grid}>{children}</View>;
}

/** Two overlapping squares make the eight-point star used to number surahs in a mushaf. */
export function NumberStar({ value }: { value: number }) {
  return (
    <View style={styles.star}>
      <View style={styles.starSquare} />
      <View style={[styles.starSquare, styles.starTurned]} />
      <Text style={styles.starNumber}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    padding: 16,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 10, marginBottom: 10 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: UI_COLORS.white },
  headerAction: { fontSize: 13, fontWeight: '600', color: UI_COLORS.mint },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 6 },
  tile: {
    flexBasis: '30%',
    flexGrow: 1,
    alignItems: 'center',
    backgroundColor: UI_COLORS.card,
    borderRadius: UI_RADII.lg,
    borderWidth: 1,
    borderColor: UI_COLORS.cardBorder,
    paddingVertical: 14,
    paddingHorizontal: 6,
    minHeight: 104,
  },
  tileHalf: { flexBasis: '45%' },
  tileIcon: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  badge: { position: 'absolute', top: 8, end: 8, minWidth: 22, height: 22, borderRadius: 11, backgroundColor: UI_COLORS.gold, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  badgeText: { fontSize: 12, fontWeight: '800', color: '#1d2b22' },
  tileTitle: { fontSize: 13, fontWeight: '700', color: UI_COLORS.white, textAlign: 'center' },
  tileDetail: { fontSize: 11, color: UI_COLORS.gold, marginTop: 2, textAlign: 'center' },
  star: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  starSquare: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 5,
    backgroundColor: UI_COLORS.mintSoft,
  },
  starTurned: { transform: [{ rotate: '45deg' }] },
  starNumber: { fontSize: 13, fontWeight: '800', color: UI_COLORS.mint },
});
