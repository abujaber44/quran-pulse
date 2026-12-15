import React from 'react';
import { Ionicons } from '@expo/vector-icons';
import { useLanguage } from '../i18n';

/** A "next" or "back" arrow that points the other way in Arabic. */
export default function Chevron({ back, size, color }: { back?: boolean; size: number; color?: string }) {
  const { isRTL } = useLanguage();
  const left = isRTL ? !back : !!back;
  return <Ionicons name={left ? 'chevron-back' : 'chevron-forward'} size={size} color={color} />;
}
