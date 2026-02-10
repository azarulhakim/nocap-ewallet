import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Animated,
  SafeAreaView,
  StatusBar,
  Platform,
  Alert,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore } from '../lib/store';

type Step = 'create' | 'confirm' | 'success' | 'verify-remove';
type Mode = 'setup' | 'remove';

// Cross-platform alert
const showAlert = (title: string, message: string, onOk?: () => void) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    if (onOk) onOk();
  } else {
    Alert.alert(title, message, [{ text: 'OK', onPress: onOk }]);
  }
};

export default function PinSetupScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const redirectTo = (params.redirect as string) || '/member';
  const mode: Mode = (params.mode as Mode) || 'setup';
  
  const { user } = useAppStore();
  
  const [step, setStep] = useState<Step>(mode === 'remove' ? 'verify-remove' : 'create');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [verifyPin, setVerifyPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [remainingAttempts, setRemainingAttempts] = useState(5);
  
  const shakeAnimation = useRef(new Animated.Value(0)).current;
  const progressAnimation = useRef(new Animated.Value(0)).current;
  const successScale = useRef(new Animated.Value(0)).current;
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    // Focus input on mount
    setTimeout(() => inputRef.current?.focus(), 300);
  }, []);

  useEffect(() => {
    // Animate progress bar
    let progress = 0;
    if (mode === 'remove') {
      progress = step === 'verify-remove' ? 0.5 : 1;
    } else {
      progress = step === 'create' ? 0.5 : 1;
    }
    Animated.timing(progressAnimation, {
      toValue: progress,
      duration: 300,
      useNativeDriver: false,
    }).start();
  }, [step, mode]);

  // Handle success state and navigation
  useEffect(() => {
    if (step === 'success') {
      // Animate success icon
      Animated.spring(successScale, {
        toValue: 1,
        friction: 4,
        tension: 100,
        useNativeDriver: true,
      }).start();

      // Navigate after a brief delay
      const timer = setTimeout(() => {
        console.log('Navigating to:', redirectTo);
        router.replace(redirectTo as any);
      }, 1500);

      return () => clearTimeout(timer);
    }
  }, [step, redirectTo, router]);

  const shake = () => {
    Animated.sequence([
      Animated.timing(shakeAnimation, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: -10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  };

  const handlePinChange = (value: string) => {
    if (value.length <= 6 && /^\d*$/.test(value)) {
      if (step === 'create') {
        setPin(value);
      } else if (step === 'confirm') {
        setConfirmPin(value);
      } else if (step === 'verify-remove') {
        setVerifyPin(value);
      }
      setError('');

      // Auto-proceed when 6 digits entered
      if (value.length === 6) {
        setTimeout(() => handleSubmit(value), 150);
      }
    }
  };

  const handleSubmit = async (submittedPin?: string) => {
    const currentValue = submittedPin || getCurrentValue();
    
    if (currentValue.length !== 6) {
      setError('Please enter 6 digits');
      shake();
      return;
    }

    // Handle PIN removal verification
    if (step === 'verify-remove') {
      setLoading(true);
      setError('');
      
      try {
        if (!user?.id) {
          throw new Error('User not found. Please log in again.');
        }

        const { data, error: removeError } = await supabase.functions.invoke('pin-security', {
          body: {
            action: 'remove-pin',
            userId: user.id,
            pin: currentValue,
          },
        });

        if (removeError) {
          throw new Error(removeError.message || 'Failed to remove PIN');
        }

        if (data?.success) {
          setLoading(false);
          setStep('success');
        } else if (data?.locked) {
          setError(`Account locked. Try again in ${data.remainingMinutes} minutes.`);
          shake();
        } else if (data?.remainingAttempts !== undefined) {
          setRemainingAttempts(data.remainingAttempts);
          setError(`Incorrect PIN. ${data.remainingAttempts} attempts remaining.`);
          setVerifyPin('');
          shake();
        } else {
          throw new Error(data?.error || data?.message || 'Failed to remove PIN');
        }
      } catch (err: any) {
        console.error('PIN removal error:', err);
        setError(err.message || 'An error occurred. Please try again.');
        shake();
      } finally {
        setLoading(false);
      }
      return;
    }

    if (step === 'create') {
      // Check for weak PINs
      const weakPins = ['000000', '111111', '222222', '333333', '444444', '555555', '666666', '777777', '888888', '999999', '123456', '654321', '123123'];
      if (weakPins.includes(currentValue)) {
        setError('This PIN is too easy to guess. Please choose a stronger PIN.');
        setPin('');
        shake();
        return;
      }
      
      // Move to confirm step
      setStep('confirm');
      setConfirmPin('');
      setTimeout(() => inputRef.current?.focus(), 100);
      return;
    }

    // Confirm step - verify PINs match
    if (pin !== currentValue) {
      setError('PINs do not match. Please try again.');
      setConfirmPin('');
      shake();
      return;
    }

    // Set the PIN
    setLoading(true);
    setError('');

    try {
      if (!user?.id) {
        throw new Error('User not found. Please log in again.');
      }

      const { data, error: pinError } = await supabase.functions.invoke('pin-security', {
        body: {
          action: 'set-pin',
          userId: user.id,
          pin: currentValue,
        },
      });

      if (pinError) {
        throw new Error(pinError.message || 'Failed to set PIN');
      }

      if (data?.success) {
        setLoading(false);
        // Show success state - navigation will happen via useEffect
        setStep('success');
      } else {
        throw new Error(data?.error || 'Failed to set PIN');
      }
    } catch (err: any) {
      console.error('PIN setup error:', err);
      setError(err.message || 'An error occurred. Please try again.');
      setLoading(false);
      shake();
    }
  };

  const handleBack = () => {
    if (step === 'confirm') {
      setStep('create');
      setPin('');
      setConfirmPin('');
      setError('');
      setTimeout(() => inputRef.current?.focus(), 100);
    } else if (step === 'verify-remove') {
      router.back();
    }
  };

  const getCurrentValue = () => {
    if (step === 'create') return pin;
    if (step === 'confirm') return confirmPin;
    if (step === 'verify-remove') return verifyPin;
    return '';
  };

  const getTitle = () => {
    if (step === 'verify-remove') return 'Remove PIN';
    if (step === 'create') return 'Create Your PIN';
    if (step === 'confirm') return 'Confirm Your PIN';
    return '';
  };

  const getSubtitle = () => {
    if (step === 'verify-remove') {
      return 'Enter your current PIN to confirm removal. This will disable PIN security for your transactions.';
    }
    if (step === 'create') {
      return 'Set up a 6-digit PIN to secure your transactions. Choose something memorable but not easy to guess.';
    }
    if (step === 'confirm') {
      return 'Please re-enter your PIN to confirm. Make sure both entries match.';
    }
    return '';
  };

  const getSuccessMessage = () => {
    if (mode === 'remove') {
      return {
        title: 'PIN Removed',
        subtitle: 'Your transaction PIN has been removed.\nRedirecting to your profile...',
      };
    }
    return {
      title: 'PIN Created!',
      subtitle: 'Your secure PIN has been set successfully.\nRedirecting to your dashboard...',
    };
  };

  const renderPinDots = () => {
    const value = getCurrentValue();
    return (
      <Animated.View style={[styles.pinDotsContainer, { transform: [{ translateX: shakeAnimation }] }]}>
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <View
            key={index}
            style={[
              styles.pinDot,
              value.length > index && styles.pinDotFilled,
              error && styles.pinDotError,
            ]}
          />
        ))}
      </Animated.View>
    );
  };

  const renderKeypad = () => {
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'delete'];
    
    return (
      <View style={styles.keypad}>
        {keys.map((key, index) => (
          <TouchableOpacity
            key={index}
            style={[
              styles.keypadButton, 
              key === '' && styles.keypadButtonEmpty,
              loading && styles.keypadButtonDisabled,
            ]}
            onPress={() => {
              if (key === 'delete') {
                const value = getCurrentValue();
                handlePinChange(value.slice(0, -1));
              } else if (key !== '') {
                const value = getCurrentValue();
                handlePinChange(value + key);
              }
            }}
            disabled={key === '' || loading}
            activeOpacity={0.7}
          >
            {key === 'delete' ? (
              <Ionicons name="backspace-outline" size={28} color={COLORS.text} />
            ) : (
              <Text style={styles.keypadButtonText}>{key}</Text>
            )}
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  // Success screen
  if (step === 'success') {
    const successMsg = getSuccessMessage();
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="light-content" />
        <View style={styles.successContainer}>
          <Animated.View 
            style={[
              styles.successIconCircle,
              { 
                transform: [{ scale: successScale }],
                backgroundColor: mode === 'remove' ? COLORS.warning : COLORS.success,
              }
            ]}
          >
            <Ionicons 
              name={mode === 'remove' ? 'shield-outline' : 'checkmark'} 
              size={60} 
              color={COLORS.background} 
            />
          </Animated.View>
          <Text style={styles.successTitle}>{successMsg.title}</Text>
          <Text style={styles.successSubtitle}>{successMsg.subtitle}</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" />
      
      {/* Progress Bar */}
      <View style={styles.progressContainer}>
        <View style={styles.progressTrack}>
          <Animated.View 
            style={[
              styles.progressFill,
              {
                width: progressAnimation.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0%', '100%'],
                }),
                backgroundColor: mode === 'remove' ? COLORS.error : COLORS.secondary,
              },
            ]} 
          />
        </View>
        <Text style={styles.progressText}>
          {mode === 'remove' 
            ? 'Verify your identity'
            : `Step ${step === 'create' ? '1' : '2'} of 2`
          }
        </Text>
      </View>

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={handleBack} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
      </View>

      {/* Content */}
      <View style={styles.content}>
        {/* Icon */}
        <View style={styles.iconContainer}>
          <View style={[
            styles.iconCircle,
            mode === 'remove' && { 
              backgroundColor: COLORS.error + '15',
              borderColor: COLORS.error + '30',
            }
          ]}>
            <Ionicons 
              name={mode === 'remove' ? 'trash-outline' : (step === 'create' ? 'lock-closed' : 'shield-checkmark')} 
              size={40} 
              color={mode === 'remove' ? COLORS.error : COLORS.secondary} 
            />
          </View>
        </View>

        {/* Title & Subtitle */}
        <Text style={styles.title}>{getTitle()}</Text>
        <Text style={styles.subtitle}>{getSubtitle()}</Text>

        {/* PIN Dots */}
        {renderPinDots()}

        {/* Error Message */}
        {error ? (
          <View style={styles.errorContainer}>
            <Ionicons name="alert-circle" size={16} color={COLORS.error} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : (
          <View style={styles.errorPlaceholder} />
        )}

        {/* Hidden Input */}
        <TextInput
          ref={inputRef}
          style={styles.hiddenInput}
          value={getCurrentValue()}
          onChangeText={handlePinChange}
          keyboardType="number-pad"
          maxLength={6}
          secureTextEntry
          autoFocus
        />

        {/* Keypad */}
        {renderKeypad()}

        {/* Tips - only show for setup mode */}
        {mode === 'setup' && step === 'create' && (
          <View style={styles.tipsContainer}>
            <Text style={styles.tipsTitle}>PIN Tips:</Text>
            <View style={styles.tipRow}>
              <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
              <Text style={styles.tipText}>Avoid sequential numbers (123456)</Text>
            </View>
            <View style={styles.tipRow}>
              <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
              <Text style={styles.tipText}>Avoid repeated digits (111111)</Text>
            </View>
            <View style={styles.tipRow}>
              <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
              <Text style={styles.tipText}>Don't use your birthday</Text>
            </View>
          </View>
        )}

        {/* Warning for remove mode */}
        {mode === 'remove' && (
          <View style={styles.warningContainer}>
            <Ionicons name="warning" size={20} color={COLORS.warning} />
            <Text style={styles.warningText}>
              After removing your PIN, transactions will no longer require PIN verification.
            </Text>
          </View>
        )}

        {/* Loading Overlay */}
        {loading && (
          <View style={styles.loadingOverlay}>
            <View style={styles.loadingContent}>
              <View style={[
                styles.loadingSpinner,
                mode === 'remove' && { backgroundColor: COLORS.error + '20' }
              ]}>
                <Ionicons 
                  name={mode === 'remove' ? 'trash-outline' : 'lock-closed'} 
                  size={32} 
                  color={mode === 'remove' ? COLORS.error : COLORS.secondary} 
                />
              </View>
              <Text style={styles.loadingText}>
                {mode === 'remove' ? 'Removing PIN...' : 'Setting up your PIN...'}
              </Text>
            </View>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  progressContainer: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
  },
  progressTrack: {
    height: 4,
    backgroundColor: COLORS.border,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.secondary,
    borderRadius: 2,
  },
  progressText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: SPACING.xs,
    textAlign: 'right',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    height: 44,
  },
  backButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.xl,
  },
  iconContainer: {
    marginBottom: SPACING.lg,
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.secondary + '15',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: COLORS.secondary + '30',
  },
  title: {
    color: COLORS.text,
    fontSize: 26,
    fontWeight: '700',
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: SPACING.xl,
    paddingHorizontal: SPACING.md,
  },
  pinDotsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    marginBottom: SPACING.lg,
  },
  pinDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: COLORS.border,
    backgroundColor: 'transparent',
  },
  pinDotFilled: {
    backgroundColor: COLORS.secondary,
    borderColor: COLORS.secondary,
  },
  pinDotError: {
    borderColor: COLORS.error,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.error + '15',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.md,
    gap: SPACING.xs,
  },
  errorText: {
    color: COLORS.error,
    fontSize: 13,
    flex: 1,
  },
  errorPlaceholder: {
    height: 40,
    marginBottom: SPACING.md,
  },
  hiddenInput: {
    position: 'absolute',
    opacity: 0,
    height: 0,
    width: 0,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 320,
  },
  keypadButton: {
    width: '33.33%',
    aspectRatio: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keypadButtonEmpty: {
    backgroundColor: 'transparent',
  },
  keypadButtonDisabled: {
    opacity: 0.5,
  },
  keypadButtonText: {
    color: COLORS.text,
    fontSize: 32,
    fontWeight: '500',
  },
  tipsContainer: {
    marginTop: SPACING.lg,
    padding: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    width: '100%',
    maxWidth: 320,
  },
  tipsTitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: SPACING.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginBottom: 4,
  },
  tipText: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  warningContainer: {
    marginTop: SPACING.lg,
    padding: SPACING.md,
    backgroundColor: COLORS.warning + '15',
    borderRadius: BORDER_RADIUS.md,
    width: '100%',
    maxWidth: 320,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.warning + '30',
  },
  warningText: {
    color: COLORS.warning,
    fontSize: 13,
    flex: 1,
    lineHeight: 18,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingContent: {
    alignItems: 'center',
  },
  loadingSpinner: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.secondary + '20',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  loadingText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '500',
  },
  // Success screen styles
  successContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
  },
  successIconCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: COLORS.success,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xl,
  },
  successTitle: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '700',
    marginBottom: SPACING.md,
    textAlign: 'center',
  },
  successSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 16,
    textAlign: 'center',
    lineHeight: 24,
  },
});
