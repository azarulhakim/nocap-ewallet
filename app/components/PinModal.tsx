import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Animated,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase } from '../lib/supabase';

interface PinModalProps {
  visible: boolean;
  onClose: () => void;
  onSuccess: () => void;
  userId: string;
  mode: 'verify' | 'setup' | 'change';
  title?: string;
  subtitle?: string;
}

export default function PinModal({
  visible,
  onClose,
  onSuccess,
  userId,
  mode,
  title,
  subtitle,
}: PinModalProps) {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [step, setStep] = useState<'current' | 'new' | 'confirm'>('new');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [remainingAttempts, setRemainingAttempts] = useState(5);
  const shakeAnimation = useRef(new Animated.Value(0)).current;
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (visible) {
      setPin('');
      setConfirmPin('');
      setCurrentPin('');
      setError('');
      if (mode === 'change') {
        setStep('current');
      } else {
        setStep('new');
      }
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [visible, mode]);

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
      if (step === 'current') {
        setCurrentPin(value);
      } else if (step === 'new') {
        setPin(value);
      } else {
        setConfirmPin(value);
      }
      setError('');

      // Auto-submit when 6 digits entered
      if (value.length === 6) {
        setTimeout(() => handleSubmit(value), 100);
      }
    }
  };

  const handleSubmit = async (submittedPin?: string) => {
    const currentValue = submittedPin || (step === 'current' ? currentPin : step === 'new' ? pin : confirmPin);
    
    if (currentValue.length !== 6) {
      setError('Please enter 6 digits');
      shake();
      return;
    }

    setLoading(true);
    setError('');

    try {
      if (mode === 'verify') {
        // Verify existing PIN
        const { data, error: verifyError } = await supabase.functions.invoke('pin-security', {
          body: {
            action: 'verify-pin',
            userId,
            pin: currentValue,
          },
        });

        if (verifyError) throw new Error(verifyError.message);

        if (data.verified) {
          // Only call onSuccess - let parent handle closing
          onSuccess();
          // Don't call onClose here - parent will handle it
        } else if (data.locked) {
          setError(`PIN locked. Try again in ${data.remainingMinutes} minutes.`);
          shake();
        } else {
          setRemainingAttempts(data.remainingAttempts || 0);
          setError(`Incorrect PIN. ${data.remainingAttempts} attempts remaining.`);
          setPin('');
          shake();
        }

      } else if (mode === 'setup') {
        if (step === 'new') {
          // Move to confirm step - don't call API yet
          setStep('confirm');
          setConfirmPin('');
          setLoading(false);
          setTimeout(() => inputRef.current?.focus(), 100);
          return; // Important: return here to wait for confirm step
        } else {
          // step === 'confirm' - now verify and set PIN
          // Confirm PIN matches
          if (pin !== currentValue) {
            setError('PINs do not match');
            setConfirmPin('');
            shake();
            setLoading(false);
            return;
          }

          // Set new PIN
          console.log('Setting PIN for user:', userId);
          const { data, error: pinSetError } = await supabase.functions.invoke('pin-security', {
            body: {
              action: 'set-pin',
              userId,
              pin: currentValue,
            },
          });

          console.log('PIN set response:', { data, error: pinSetError });

          if (pinSetError) {
            throw new Error(pinSetError.message || 'Failed to set PIN');
          }

          if (data?.success) {
            onSuccess();
            onClose();
          } else {
            throw new Error(data?.error || 'Failed to set PIN');
          }
        }

      } else if (mode === 'change') {
        if (step === 'current') {
          // Verify current PIN first
          const { data, error: verifyError } = await supabase.functions.invoke('pin-security', {
            body: {
              action: 'verify-pin',
              userId,
              pin: currentValue,
            },
          });

          if (verifyError) throw new Error(verifyError.message);

          if (data.verified) {
            setStep('new');
            setPin('');
            setLoading(false);
            setTimeout(() => inputRef.current?.focus(), 100);
            return;
          } else if (data.locked) {
            setError(`PIN locked. Try again in ${data.remainingMinutes} minutes.`);
            shake();
          } else {
            setRemainingAttempts(data.remainingAttempts || 0);
            setError(`Incorrect PIN. ${data.remainingAttempts} attempts remaining.`);
            setCurrentPin('');
            shake();
          }
        } else if (step === 'new') {
          setStep('confirm');
          setConfirmPin('');
          setLoading(false);
          setTimeout(() => inputRef.current?.focus(), 100);
          return;
        } else {
          // step === 'confirm'
          if (pin !== currentValue) {
            setError('PINs do not match');
            setConfirmPin('');
            shake();
            setLoading(false);
            return;
          }

          const { data, error: pinChangeError } = await supabase.functions.invoke('pin-security', {
            body: {
              action: 'set-pin',
              userId,
              pin: currentValue,
              currentPin: currentPin,
            },
          });

          if (pinChangeError) throw new Error(pinChangeError.message);

          if (data?.success) {
            onSuccess();
            onClose();
          } else {
            throw new Error(data?.error || 'Failed to change PIN');
          }
        }
      }

    } catch (err: any) {
      console.error('PIN error:', err);

      setError(err.message || 'An error occurred');
      shake();
    } finally {
      setLoading(false);
    }
  };

  const getTitle = () => {
    if (title) return title;
    if (mode === 'verify') return 'Enter PIN';
    if (mode === 'setup') return step === 'confirm' ? 'Confirm PIN' : 'Create PIN';
    if (mode === 'change') {
      if (step === 'current') return 'Current PIN';
      if (step === 'new') return 'New PIN';
      return 'Confirm New PIN';
    }
    return 'Enter PIN';
  };

  const getSubtitle = () => {
    if (subtitle) return subtitle;
    if (mode === 'verify') return 'Enter your 6-digit PIN to continue';
    if (mode === 'setup') {
      return step === 'confirm' 
        ? 'Re-enter your PIN to confirm' 
        : 'Create a 6-digit PIN for secure transactions';
    }
    if (mode === 'change') {
      if (step === 'current') return 'Enter your current PIN';
      if (step === 'new') return 'Enter your new 6-digit PIN';
      return 'Re-enter your new PIN to confirm';
    }
    return '';
  };

  const getCurrentValue = () => {
    if (step === 'current') return currentPin;
    if (step === 'new') return pin;
    return confirmPin;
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
            style={[styles.keypadButton, key === '' && styles.keypadButtonEmpty]}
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
          >
            {key === 'delete' ? (
              <Ionicons name="backspace-outline" size={24} color={COLORS.text} />
            ) : (
              <Text style={styles.keypadButtonText}>{key}</Text>
            )}
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.modal}>
          {/* Header */}
          <View style={styles.header}>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={24} color={COLORS.text} />
            </TouchableOpacity>
          </View>

          {/* Content */}
          <View style={styles.content}>
            <View style={styles.iconContainer}>
              <Ionicons name="lock-closed" size={32} color={COLORS.secondary} />
            </View>

            <Text style={styles.title}>{getTitle()}</Text>
            <Text style={styles.subtitle}>{getSubtitle()}</Text>

            {renderPinDots()}

            {error ? (
              <Text style={styles.errorText}>{error}</Text>
            ) : (
              <View style={styles.errorPlaceholder} />
            )}

            {/* Hidden input for keyboard */}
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

            {renderKeypad()}

            {loading && (
              <View style={styles.loadingOverlay}>
                <ActivityIndicator size="large" color={COLORS.secondary} />
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'flex-end',
  },
  modal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: 40,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    padding: SPACING.md,
  },
  closeButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
  },
  iconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.secondary + '20',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  title: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.lg,
  },
  pinDotsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: SPACING.md,
    marginBottom: SPACING.md,
  },
  pinDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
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
  errorText: {
    color: COLORS.error,
    fontSize: 13,
    textAlign: 'center',
    height: 20,
    marginBottom: SPACING.sm,
  },
  errorPlaceholder: {
    height: 20,
    marginBottom: SPACING.sm,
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
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '500',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
});
