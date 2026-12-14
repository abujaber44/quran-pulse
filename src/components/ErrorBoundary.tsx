import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import en from '../i18n/en';
import ar from '../i18n/ar';

/**
 * Shown instead of a blank app if rendering crashes. It sits above the language
 * provider, so it shows both languages.
 */
export default class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error('Unhandled render error:', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={styles.container}>
        <Text style={styles.title}>{en.error} · {ar.error}</Text>
        <TouchableOpacity style={styles.button} accessibilityRole="button" onPress={() => this.setState({ failed: false })}>
          <Text style={styles.buttonText}>{en.retry} · {ar.retry}</Text>
        </TouchableOpacity>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#17384d', padding: 24 },
  title: { color: '#fff', fontSize: 20, marginBottom: 20 },
  button: { backgroundColor: '#27ae60', borderRadius: 12, paddingHorizontal: 20, paddingVertical: 12 },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
