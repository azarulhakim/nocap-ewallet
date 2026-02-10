import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
  TextInput,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { invokeEdgeFunction } from '../lib/supabase';
import Button from '../components/Button';
import Input from '../components/Input';

// Show alert cross-platform
const showAlert = (title: string, message: string, onOk?: () => void) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    onOk?.();
  } else {
    Alert.alert(title, message, [{ text: 'OK', onPress: onOk }]);
  }
};

type Step = 'mobile' | 'otp' | 'password' | 'success';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  
  const [step, setStep] = useState<Step>('mobile');
  const [mobileNumber, setMobileNumber] = useState('');
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [debugOtp, setDebugOtp] = useState('');
  
  const otpInputRefs = useRef<(TextInput | null)[]>([]);
  
  // Countdown timer for resend OTP
  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  const validateMobile = () => {
    if (!mobileNumber.trim()) {
      setError('Mobile number is required');
      return false;
    }
    if (!/^0\d{9,10}$/.test(mobileNumber.replace(/\s/g, ''))) {
      setError('Enter a valid Malaysian mobile number');
      return false;
    }
    setError('');
    return true;
  };

  const handleRequestOTP = async () => {
    if (!validateMobile()) return;
    
    setLoading(true);
    setError('');
    
    try {
      const { data, error: apiError } = await invokeEdgeFunction('reset-password', {
        action: 'request_otp',
        mobile_number: mobileNumber.replace(/\s/g, '').trim(),
      });
      
      if (apiError) {
        // Check if it's a network/deployment error
        const errorMsg = apiError.message || '';
        if (errorMsg.includes('fetch') || errorMsg.includes('network') || errorMsg.includes('Unable to reach') || errorMsg.includes('not deployed')) {
          throw new Error('Password reset service is not available. Please ensure the reset-password edge function is deployed. See DEPLOYMENT_GUIDE.md for instructions.');
        }
        throw apiError;
      }
      
      if (!data?.success) {
        throw new Error(data?.error || 'Failed to send OTP');
      }
      
      // For development - show debug OTP if SMS failed (dev_otp from edge function)
      if (data.dev_otp) {
        setDebugOtp(data.dev_otp);
      }
      
      setStep('otp');
      setCountdown(60); // 60 seconds before allowing resend
      showAlert('OTP Sent', data.message || 'Please check your SMS for the verification code.');
      
    } catch (err: any) {
      setError(err.message || 'Failed to send OTP. Please try again.');
    } finally {
      setLoading(false);
    }
  };


  const handleResendOTP = async () => {
    if (countdown > 0) return;
    
    setLoading(true);
    setError('');
    
    try {
      const { data, error: apiError } = await invokeEdgeFunction('reset-password', {
        action: 'resend_otp',
        mobile_number: mobileNumber.replace(/\s/g, '').trim(),
      });
      
      if (apiError) {
        throw apiError;
      }
      
      if (!data?.success) {
        throw new Error(data?.error || 'Failed to resend OTP');
      }
      
      if (data.debug_otp) {
        setDebugOtp(data.debug_otp);
      }
      
      setCountdown(60);
      setOtp(['', '', '', '', '', '']);
      showAlert('OTP Resent', 'A new verification code has been sent to your mobile.');
      
    } catch (err: any) {
      setError(err.message || 'Failed to resend OTP. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleOtpChange = (value: string, index: number) => {
    if (value.length > 1) {
      // Handle paste
      const digits = value.replace(/\D/g, '').slice(0, 6).split('');
      const newOtp = [...otp];
      digits.forEach((digit, i) => {
        if (index + i < 6) {
          newOtp[index + i] = digit;
        }
      });
      setOtp(newOtp);
      
      // Focus last filled input or next empty
      const lastIndex = Math.min(index + digits.length - 1, 5);
      otpInputRefs.current[lastIndex]?.focus();
    } else {
      const newOtp = [...otp];
      newOtp[index] = value.replace(/\D/g, '');
      setOtp(newOtp);
      
      // Auto-focus next input
      if (value && index < 5) {
        otpInputRefs.current[index + 1]?.focus();
      }
    }
  };

  const handleOtpKeyPress = (key: string, index: number) => {
    if (key === 'Backspace' && !otp[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyOTP = async () => {
    const otpCode = otp.join('');
    
    if (otpCode.length !== 6) {
      setError('Please enter the complete 6-digit code');
      return;
    }
    
    setLoading(true);
    setError('');
    
    try {
      const { data, error: apiError } = await invokeEdgeFunction('reset-password', {
        action: 'verify_otp',
        mobile_number: mobileNumber.replace(/\s/g, '').trim(),
        otp: otpCode,
      });
      
      if (apiError) {
        throw apiError;
      }
      
      if (!data?.success) {
        throw new Error(data?.error || 'Invalid OTP');
      }
      
      setStep('password');
      
    } catch (err: any) {
      setError(err.message || 'Invalid OTP. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async () => {
    if (!newPassword.trim()) {
      setError('Password is required');
      return;
    }
    
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }
    
    setLoading(true);
    setError('');
    
    try {
      const { data, error: apiError } = await invokeEdgeFunction('reset-password', {
        action: 'reset_password',
        mobile_number: mobileNumber.replace(/\s/g, '').trim(),
        new_password: newPassword,
      });
      
      if (apiError) {
        throw apiError;
      }
      
      if (!data?.success) {
        throw new Error(data?.error || 'Failed to reset password');
      }
      
      setStep('success');
      
    } catch (err: any) {
      setError(err.message || 'Failed to reset password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const renderMobileStep = () => (
    <>
      <View style={styles.header}>
        <Text style={styles.title}>Forgot Password</Text>
        <Text style={styles.subtitle}>
          Enter your registered mobile number and we'll send you a verification code to reset your password.
        </Text>
      </View>

      <View style={styles.form}>
        <Input
          label="Mobile Number"
          placeholder="e.g., 0123456789"
          value={mobileNumber}
          onChangeText={(text) => {
            setMobileNumber(text);
            setError('');
          }}
          keyboardType="phone-pad"
          icon="call"
          error={error}
        />

        <Button
          title={loading ? "Sending..." : "Send Verification Code"}
          onPress={handleRequestOTP}
          loading={loading}
          disabled={loading}
          fullWidth
          style={styles.submitButton}
        />
      </View>
    </>
  );

  const renderOtpStep = () => (
    <>
      <View style={styles.header}>
        <View style={styles.iconContainer}>
          <Ionicons name="mail-open" size={48} color={COLORS.secondary} />
        </View>
        <Text style={styles.title}>Verify OTP</Text>
        <Text style={styles.subtitle}>
          Enter the 6-digit code sent to{'\n'}
          <Text style={styles.mobileHighlight}>{mobileNumber}</Text>
        </Text>
      </View>

      <View style={styles.form}>
        <View style={styles.otpContainer}>
          {otp.map((digit, index) => (
            <TextInput
              key={index}
              ref={(ref) => (otpInputRefs.current[index] = ref)}
              style={[
                styles.otpInput,
                digit ? styles.otpInputFilled : null,
                error ? styles.otpInputError : null,
              ]}
              value={digit}
              onChangeText={(value) => handleOtpChange(value, index)}
              onKeyPress={({ nativeEvent }) => handleOtpKeyPress(nativeEvent.key, index)}
              keyboardType="number-pad"
              maxLength={6}
              selectTextOnFocus
            />
          ))}
        </View>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        
        {/* Debug OTP display for development */}
        {debugOtp ? (
          <View style={styles.debugContainer}>
            <Text style={styles.debugText}>Debug OTP: {debugOtp}</Text>
          </View>
        ) : null}

        <Button
          title={loading ? "Verifying..." : "Verify Code"}
          onPress={handleVerifyOTP}
          loading={loading}
          disabled={loading || otp.join('').length !== 6}
          fullWidth
          style={styles.submitButton}
        />

        <TouchableOpacity
          style={styles.resendContainer}
          onPress={handleResendOTP}
          disabled={countdown > 0 || loading}
        >
          <Text style={[styles.resendText, countdown > 0 && styles.resendTextDisabled]}>
            {countdown > 0 
              ? `Resend code in ${countdown}s` 
              : "Didn't receive the code? Resend"}
          </Text>
        </TouchableOpacity>
      </View>
    </>
  );

  const renderPasswordStep = () => (
    <>
      <View style={styles.header}>
        <View style={styles.iconContainer}>
          <Ionicons name="lock-open" size={48} color={COLORS.secondary} />
        </View>
        <Text style={styles.title}>Create New Password</Text>
        <Text style={styles.subtitle}>
          Your new password must be at least 6 characters long.
        </Text>
      </View>

      <View style={styles.form}>
        <Input
          label="New Password"
          placeholder="Enter new password"
          value={newPassword}
          onChangeText={(text) => {
            setNewPassword(text);
            setError('');
          }}
          secureTextEntry
          icon="lock-closed"
        />

        <Input
          label="Confirm Password"
          placeholder="Confirm new password"
          value={confirmPassword}
          onChangeText={(text) => {
            setConfirmPassword(text);
            setError('');
          }}
          secureTextEntry
          icon="lock-closed"
          error={error}
        />

        <Button
          title={loading ? "Resetting..." : "Reset Password"}
          onPress={handleResetPassword}
          loading={loading}
          disabled={loading}
          fullWidth
          style={styles.submitButton}
        />
      </View>
    </>
  );

  const renderSuccessStep = () => (
    <View style={styles.successContainer}>
      <View style={styles.successIconContainer}>
        <Ionicons name="checkmark-circle" size={80} color={COLORS.success} />
      </View>
      <Text style={styles.successTitle}>Password Reset!</Text>
      <Text style={styles.successSubtitle}>
        Your password has been reset successfully. You can now login with your new password.
      </Text>
      <Button
        title="Back to Login"
        onPress={() => router.replace('/auth/login')}
        fullWidth
        style={styles.submitButton}
      />
    </View>
  );

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {step !== 'success' && (
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => {
              if (step === 'mobile') {
                router.back();
              } else if (step === 'otp') {
                setStep('mobile');
                setOtp(['', '', '', '', '', '']);
                setError('');
              } else if (step === 'password') {
                setStep('otp');
                setError('');
              }
            }}
          >
            <Ionicons name="arrow-back" size={24} color={COLORS.text} />
          </TouchableOpacity>
        )}

        {/* Step Indicator */}
        {step !== 'success' && (
          <View style={styles.stepIndicator}>
            <View style={[styles.stepDot, step === 'mobile' && styles.stepDotActive]} />
            <View style={styles.stepLine} />
            <View style={[styles.stepDot, step === 'otp' && styles.stepDotActive]} />
            <View style={styles.stepLine} />
            <View style={[styles.stepDot, step === 'password' && styles.stepDotActive]} />
          </View>
        )}

        {step === 'mobile' && renderMobileStep()}
        {step === 'otp' && renderOtpStep()}
        {step === 'password' && renderPasswordStep()}
        {step === 'success' && renderSuccessStep()}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scrollContent: {
    flexGrow: 1,
    padding: SPACING.lg,
    paddingTop: 60,
  },
  backButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  stepIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xl,
  },
  stepDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: COLORS.border,
  },
  stepDotActive: {
    backgroundColor: COLORS.secondary,
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  stepLine: {
    width: 40,
    height: 2,
    backgroundColor: COLORS.border,
    marginHorizontal: SPACING.xs,
  },
  header: {
    marginBottom: SPACING.xl,
    alignItems: 'center',
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  title: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '700',
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  },
  mobileHighlight: {
    color: COLORS.secondary,
    fontWeight: '600',
  },
  form: {
    marginBottom: SPACING.xl,
  },
  submitButton: {
    marginTop: SPACING.md,
  },
  otpContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.lg,
  },
  otpInput: {
    width: 48,
    height: 56,
    borderWidth: 2,
    borderColor: COLORS.border,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.card,
    fontSize: 24,
    fontWeight: '700',
    textAlign: 'center',
    color: COLORS.text,
  },
  otpInputFilled: {
    borderColor: COLORS.secondary,
  },
  otpInputError: {
    borderColor: COLORS.error,
  },
  errorText: {
    color: COLORS.error,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.md,
  },
  debugContainer: {
    backgroundColor: COLORS.warning + '20',
    padding: SPACING.sm,
    borderRadius: BORDER_RADIUS.sm,
    marginBottom: SPACING.md,
  },
  debugText: {
    color: COLORS.warning,
    fontSize: 14,
    textAlign: 'center',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  resendContainer: {
    alignItems: 'center',
    marginTop: SPACING.lg,
  },
  resendText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '500',
  },
  resendTextDisabled: {
    color: COLORS.textMuted,
  },
  successContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: SPACING.xl,
  },
  successIconContainer: {
    marginBottom: SPACING.lg,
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
    lineHeight: 24,
    textAlign: 'center',
    marginBottom: SPACING.xl,
    paddingHorizontal: SPACING.lg,
  },
});
