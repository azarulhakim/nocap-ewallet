import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Animated,
  ActivityIndicator,
  Platform,
  Vibration,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import { useLockScreen } from '../lib/lockScreenContext';

export default function PinLockScreen() {
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [remainingAttempts, setRemainingAttempts] = useState(5);
  const [isAccountLocked, setIsAccountLocked] = useState(false);
  const [lockMinutes, setLockMinutes] = useState(0);
  const [biometricLoading, setBiometricLoading] = useState(false);
  
  const shakeAnimation = useRef(new Animated.Value(0)).current;
  const fadeAnimation = useRef(new Animated.Value(0)).current;
  const scaleAnimation = useRef(new Animated.Value(0.9)).current;
  
  const { user } = useAppStore();
  const { unlock, isBiometricEnabled, isBiometricAvailable } = useLockScreen();

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnimation, {
        toValue: 1,
        duration: 300,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnimation, {
        toValue: 1,
        friction: 8,
        tension: 40,
        useNativeDriver: true,
      }),
    ]).start();

    if (isBiometricEnabled && isBiometricAvailable && Platform.OS !== 'web') {
      setTimeout(() => authenticateWithBiometrics(), 500);
    }
  }, [isBiometricEnabled, isBiometricAvailable]);

  const shake = () => {
    if (Platform.OS !== 'web') {
      try { Vibration.vibrate(100); } catch (e) {}
    }
    
    Animated.sequence([
      Animated.timing(shakeAnimation, { toValue: 15, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: -15, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: 15, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: -15, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  };

  const authenticateWithBiometrics = async () => {
    if (!isBiometricEnabled || !isBiometricAvailable || Platform.OS === 'web') return;
    try {
      setBiometricLoading(true);
      const LocalAuthentication = await import('expo-local-authentication').catch(() => null);
      if (!LocalAuthentication) return;
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Unlock Nocap Wallet',
        cancelLabel: 'Use PIN',
        disableDeviceFallback: true,
        fallbackLabel: 'Use PIN',
      });
      if (result.success) {
        if (Platform.OS !== 'web') { try { Vibration.vibrate(50); } catch (e) {} }
        unlock();
      }
    } catch (error) {
      console.log('Biometric auth error:', error);
    } finally {
      setBiometricLoading(false);
    }
  };

  const handlePinChange = (value: string) => {
    if (value.length <= 6 && /^\d*$/.test(value)) {
      setPin(value);
      setError('');
      if (value.length === 6) {
        setTimeout(() => verifyPin(value), 100);
      }
    }
  };

  const verifyPin = async (pinValue: string) => {
    if (!user?.id) return;
    setLoading(true);
    setError('');
    try {
      const { data, error: verifyError } = await supabase.functions.invoke('pin-security', {
        body: { action: 'verify-pin', userId: user.id, pin: pinValue },
      });
      if (verifyError) throw new Error(verifyError.message);
      if (data.verified) {
        if (Platform.OS !== 'web') { try { Vibration.vibrate(50); } catch (e) {} }
        unlock();
      } else if (data.locked) {
        setIsAccountLocked(true);
        setLockMinutes(data.remainingMinutes || 30);
        setError(`Too many attempts. Try again in ${data.remainingMinutes} minutes.`);
        setPin(''); shake();
      } else {
        setRemainingAttempts(data.remainingAttempts || 0);
        setError(`Incorrect PIN. ${data.remainingAttempts} attempts remaining.`);
        setPin(''); shake();
      }
    } catch (err: any) {
      setError('Verification failed. Please try again.');
      setPin(''); shake();
    } finally {
      setLoading(false);
    }
  };

  const handleKeyPress = (key: string) => {
    if (loading || isAccountLocked) return;
    if (key === 'delete') {
      setPin(prev => prev.slice(0, -1));
    } else if (key === 'biometric') {
      authenticateWithBiometrics();
    } else {
      handlePinChange(pin + key);
    }
  };

  const renderPinDots = () => (
    <Animated.View style={[styles.pinDotsContainer, { transform: [{ translateX: shakeAnimation }] }]}>
      {[0, 1, 2, 3, 4, 5].map((index) => (
        <View
          key={index}
          style={[
            styles.pinDot,
            pin.length > index && styles.pinDotFilled,
            error && pin.length === 0 && styles.pinDotError,
          ]}
        />
      ))}
    </Animated.View>
  );

  const renderKeypad = () => {
    const showBiometric = isBiometricEnabled && isBiometricAvailable && Platform.OS !== 'web';
    const keys = ['1','2','3','4','5','6','7','8','9', showBiometric ? 'biometric' : '', '0', 'delete'];
    return (
      <View style={styles.keypad}>
        {keys.map((key, index) => (
          <TouchableOpacity
            key={index}
            style={[styles.keypadButton, key === '' && styles.keypadButtonEmpty]}
            onPress={() => handleKeyPress(key)}
            disabled={key === '' || loading || isAccountLocked}
            activeOpacity={0.5}
          >
            {key === 'delete' ? (
              <Ionicons name="backspace-outline" size={26} color="#A1A1AA" />
            ) : key === 'biometric' ? (
              biometricLoading ? (
                <ActivityIndicator size="small" color="#F5C518" />
              ) : (
                <Ionicons name="finger-print" size={26} color="#F5C518" />
              )
            ) : key !== '' ? (
              <Text style={styles.keypadButtonText}>{key}</Text>
            ) : null}
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <Animated.View style={[styles.content, { opacity: fadeAnimation, transform: [{ scale: scaleAnimation }] }]}>
        {/* Logo */}
        <View style={styles.logoWrap}>
          <Text style={styles.logoText}>NOCAP</Text>
          <View style={styles.logoAccent} />
        </View>

        {/* Lock Icon */}
        <View style={styles.iconCircle}>
          <Ionicons name="lock-closed" size={28} color="#F5C518" />
        </View>

        <Text style={styles.title}>
          {isAccountLocked ? 'Account Locked' : 'Enter PIN'}
        </Text>
        <Text style={styles.subtitle}>
          {isAccountLocked 
            ? `Try again in ${lockMinutes} minutes`
            : user?.full_name || 'Verify your identity'
          }
        </Text>

        {renderPinDots()}

        {error ? (
          <View style={styles.errorContainer}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : (
          <View style={styles.errorPlaceholder} />
        )}

        {renderKeypad()}

        <View style={styles.securityInfo}>
          <Ionicons name="shield-checkmark" size={13} color="#3F3F46" />
          <Text style={styles.securityInfoText}>Protected session</Text>
        </View>

        {loading && (
          <View style={styles.loadingOverlay}>
            <ActivityIndicator size="large" color="#F5C518" />
            <Text style={styles.loadingText}>Verifying...</Text>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0A0A',
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingTop: 60,
    paddingBottom: 40,
  },
  logoWrap: {
    alignItems: 'center',
    marginBottom: 32,
  },
  logoText: {
    color: '#FAFAFA',
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: 6,
  },
  logoAccent: {
    width: 24,
    height: 2,
    backgroundColor: '#F5C518',
    borderRadius: 1,
    marginTop: 6,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 16,
    backgroundColor: 'rgba(245, 197, 24, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    borderWidth: 1,
    borderColor: 'rgba(245, 197, 24, 0.2)',
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#FAFAFA',
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    color: '#52525B',
    textAlign: 'center',
    marginBottom: 28,
  },
  pinDotsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    marginBottom: 12,
  },
  pinDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#27272A',
    backgroundColor: 'transparent',
  },
  pinDotFilled: {
    backgroundColor: '#F5C518',
    borderColor: '#F5C518',
  },
  pinDotError: {
    borderColor: '#EF4444',
  },
  errorContainer: {
    height: 24,
    marginBottom: 12,
    justifyContent: 'center',
  },
  errorText: {
    color: '#EF4444',
    fontSize: 13,
    fontWeight: '500',
    textAlign: 'center',
  },
  errorPlaceholder: {
    height: 24,
    marginBottom: 12,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 300,
  },
  keypadButton: {
    width: '33.33%',
    aspectRatio: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keypadButtonEmpty: {
    backgroundColor: 'transparent',
  },
  keypadButtonText: {
    color: '#FAFAFA',
    fontSize: 28,
    fontWeight: '500',
  },
  securityInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 20,
  },
  securityInfoText: {
    color: '#3F3F46',
    fontSize: 12,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(10, 10, 10, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: '#A1A1AA',
    fontSize: 14,
    marginTop: 12,
  },
});
