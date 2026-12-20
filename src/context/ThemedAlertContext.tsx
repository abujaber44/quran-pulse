import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { initialWindowMetrics } from 'react-native-safe-area-context';
import { UI_COLORS } from '../theme/ui';
import { useLanguage } from '../i18n';
import DirectionRoot from '../components/DirectionRoot';

export type ThemedAlertVariant = 'info' | 'success' | 'danger';
type ThemedAlertButtonRole = 'default' | 'cancel' | 'destructive';
type IconName = React.ComponentProps<typeof Ionicons>['name'];

type ThemedAlertButton = {
  text: string;
  onPress?: () => void;
  role?: ThemedAlertButtonRole;
};

type ThemedAlertOptions = {
  title: string;
  message?: string;
  variant?: ThemedAlertVariant;
  dismissible?: boolean;
  buttons?: ThemedAlertButton[];
  icon?: IconName;
};

type ThemedToastOptions = {
  message: string;
  title?: string;
  variant?: ThemedAlertVariant;
  icon?: IconName;
  durationMs?: number;
};

type AlertState = Required<Pick<ThemedAlertOptions, 'title' | 'variant' | 'dismissible'>> &
  Omit<ThemedAlertOptions, 'title' | 'variant' | 'dismissible'> & {
    buttons: ThemedAlertButton[];
  };

type ToastState = ThemedToastOptions & { id: number; variant: ThemedAlertVariant };

type ThemedAlertContextValue = {
  showAlert: (options: ThemedAlertOptions) => void;
  hideAlert: () => void;
  showToast: (options: ThemedToastOptions) => void;
};

const ThemedAlertContext = createContext<ThemedAlertContextValue | undefined>(undefined);

// Colour, tint and icon of each kind of message
const VARIANT_STYLE: Record<ThemedAlertVariant, { color: string; tint: string; border: string; icon: IconName }> = {
  info: { color: UI_COLORS.gold, tint: UI_COLORS.goldSoft, border: UI_COLORS.goldBorder, icon: 'information' },
  success: { color: UI_COLORS.mint, tint: UI_COLORS.mintSoft, border: UI_COLORS.mintBorder, icon: 'checkmark' },
  danger: { color: '#ff7b6b', tint: 'rgba(231,76,60,0.16)', border: 'rgba(231,76,60,0.34)', icon: 'alert' },
};

const DEFAULT_BUTTON_KEY = {
  info: 'alertOk',
  success: 'alertGreat',
  danger: 'alertUnderstood',
} as const;

const TOAST_MS = 3200;

export function ThemedAlertProvider({ children }: { children: React.ReactNode }) {
  const { t, isRTL } = useLanguage();
  const [alertState, setAlertState] = useState<AlertState | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastId = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const slide = useRef(new Animated.Value(0)).current;

  const hideAlert = useCallback(() => {
    setAlertState(null);
  }, []);

  const showAlert = useCallback((options: ThemedAlertOptions) => {
    const variant = options.variant || 'info';
    const buttons =
      options.buttons && options.buttons.length > 0
        ? options.buttons
        : [{ text: t[DEFAULT_BUTTON_KEY[variant]], role: 'default' as const }];

    setAlertState({
      title: options.title,
      message: options.message,
      variant,
      dismissible: options.dismissible ?? true,
      icon: options.icon,
      buttons,
    });
  }, [t]);

  const hideToast = useCallback(() => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    const id = toastId.current;
    Animated.timing(slide, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => {
      // A newer toast may have taken over while this one was leaving
      if (id === toastId.current) setToast(null);
    });
  }, [slide]);

  const showToast = useCallback((options: ThemedToastOptions) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastId.current += 1;
    setToast({ ...options, id: toastId.current, variant: options.variant || 'success' });
    slide.setValue(0);
    Animated.spring(slide, { toValue: 1, useNativeDriver: true, speed: 16, bounciness: 6 }).start();
    toastTimer.current = setTimeout(hideToast, options.durationMs ?? TOAST_MS);
  }, [hideToast, slide]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const handleButtonPress = useCallback((button: ThemedAlertButton) => {
    setAlertState(null);
    if (button.onPress) {
      setTimeout(() => {
        button.onPress?.();
      }, 0);
    }
  }, []);

  const value = useMemo(
    () => ({
      showAlert,
      hideAlert,
      showToast,
    }),
    [hideAlert, showAlert, showToast]
  );

  const look = alertState ? VARIANT_STYLE[alertState.variant] : VARIANT_STYLE.info;
  const hasDestructive = !!alertState?.buttons.some((button) => button.role === 'destructive');
  // A question about removing something reads as a warning, whatever the caller called it
  const badge = hasDestructive ? VARIANT_STYLE.danger : look;
  const badgeIcon: IconName = alertState?.icon ?? (hasDestructive ? 'trash-outline' : badge.icon);
  const useVerticalButtons = !!alertState && alertState.buttons.length > 2;
  const toastLook = toast ? VARIANT_STYLE[toast.variant] : VARIANT_STYLE.success;
  const toastTop = (initialWindowMetrics?.insets.top ?? 44) + 6;

  return (
    <ThemedAlertContext.Provider value={value}>
      {children}
      {toast ? (
        <View pointerEvents="box-none" style={[styles.toastLayer, { top: toastTop }]}>
          <View pointerEvents="box-none" style={[styles.toastRow, { direction: isRTL ? 'rtl' : 'ltr' }]}>
              <Animated.View
                style={{
                  opacity: slide,
                  transform: [{ translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] }) }],
                }}
              >
                <Pressable
                  onPress={hideToast}
                  accessibilityRole="alert"
                  style={[styles.toast, { borderColor: toastLook.border }]}
                >
                  <View style={[styles.toastBadge, { backgroundColor: toastLook.tint }]}>
                    <Ionicons name={toast.icon ?? toastLook.icon} size={17} color={toastLook.color} />
                  </View>
                  <View style={styles.toastText}>
                    {toast.title ? <Text style={styles.toastTitle} numberOfLines={1}>{toast.title}</Text> : null}
                    <Text style={styles.toastMessage} numberOfLines={2}>{toast.message}</Text>
                  </View>
                </Pressable>
              </Animated.View>
          </View>
        </View>
      ) : null}
      <Modal visible={!!alertState} transparent animationType="fade" onRequestClose={hideAlert}>
        <DirectionRoot>
          <Pressable
            style={styles.backdrop}
            onPress={() => {
              if (alertState?.dismissible) {
                hideAlert();
              }
            }}
          >
            <Pressable style={styles.card} onPress={() => undefined}>
              <View style={[styles.badge, { backgroundColor: badge.tint, borderColor: badge.border }]}>
                <Ionicons name={badgeIcon} size={26} color={badge.color} />
              </View>
              <Text style={styles.title}>{alertState?.title}</Text>
              {alertState?.message ? <Text style={styles.message}>{alertState.message}</Text> : null}

              <View
                style={[
                  styles.buttonsWrap,
                  useVerticalButtons ? styles.buttonsWrapVertical : styles.buttonsWrapHorizontal,
                ]}
              >
                {alertState?.buttons.map((button, index) => {
                  const role = button.role || 'default';
                  const buttonStyles = [
                    styles.buttonBase,
                    role === 'cancel'
                      ? styles.buttonCancel
                      : role === 'destructive'
                        ? styles.buttonDanger
                        : styles.buttonPrimary,
                    useVerticalButtons ? styles.buttonVertical : styles.buttonHorizontal,
                  ];
                  const textStyles = [
                    styles.buttonText,
                    role === 'cancel'
                      ? styles.buttonCancelText
                      : role === 'destructive'
                        ? styles.buttonDangerText
                        : styles.buttonPrimaryText,
                  ];

                  return (
                    <TouchableOpacity
                      key={`${button.text}-${index}`}
                      style={buttonStyles}
                      activeOpacity={0.85}
                      onPress={() => handleButtonPress(button)}
                    >
                      <Text style={textStyles}>{button.text}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </Pressable>
          </Pressable>
        </DirectionRoot>
      </Modal>
    </ThemedAlertContext.Provider>
  );
}

export function useThemedAlert() {
  const context = useContext(ThemedAlertContext);
  if (!context) {
    throw new Error('useThemedAlert must be used within ThemedAlertProvider');
  }
  return context;
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 14, 22, 0.62)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    alignItems: 'center',
    backgroundColor: '#12303f',
    borderRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.35,
    shadowRadius: 24,
    elevation: 12,
  },
  badge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: UI_COLORS.text,
    textAlign: 'center',
    marginBottom: 6,
  },
  message: {
    fontSize: 15,
    lineHeight: 22,
    color: UI_COLORS.textSoft,
    textAlign: 'center',
  },
  buttonsWrap: {
    marginTop: 20,
    gap: 10,
    alignSelf: 'stretch',
  },
  buttonsWrapHorizontal: {
    flexDirection: 'row',
  },
  buttonsWrapVertical: {
    flexDirection: 'column',
  },
  buttonBase: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'transparent',
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  buttonHorizontal: {
    flex: 1,
  },
  buttonVertical: {
    width: '100%',
  },
  buttonPrimary: {
    backgroundColor: UI_COLORS.mint,
  },
  buttonCancel: {
    backgroundColor: 'transparent',
    borderColor: 'rgba(255,255,255,0.20)',
  },
  buttonDanger: {
    backgroundColor: UI_COLORS.danger,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  buttonPrimaryText: {
    color: UI_COLORS.primaryDeep,
  },
  buttonCancelText: {
    color: UI_COLORS.text,
  },
  buttonDangerText: {
    color: UI_COLORS.white,
  },
  toastLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 1000,
  },
  toastRow: {
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 460,
    backgroundColor: '#0f2f33',
    borderWidth: 1,
    borderRadius: 999,
    paddingVertical: 9,
    paddingStart: 9,
    paddingEnd: 18,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.4,
    shadowRadius: 16,
    elevation: 10,
  },
  toastBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toastText: {
    flexShrink: 1,
  },
  toastTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: UI_COLORS.text,
  },
  toastMessage: {
    fontSize: 14,
    color: UI_COLORS.text,
  },
});
