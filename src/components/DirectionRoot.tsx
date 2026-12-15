import React from 'react';
import { View } from 'react-native';
import { useLanguage } from '../i18n';

/**
 * Mirrors the layout in Arabic without restarting the app. Pop-up windows are
 * separate native views, so each Modal wraps its content in this as well.
 */
export default function DirectionRoot({ children }: { children: React.ReactNode }) {
  const { isRTL } = useLanguage();
  return <View style={{ flex: 1, direction: isRTL ? 'rtl' : 'ltr' }}>{children}</View>;
}
