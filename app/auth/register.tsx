import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
  Animated,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, MAX_REFERRALS, generateReferralCode } from '../lib/constants';
import { supabase, invokeEdgeFunction } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import { saveSession, clearSession } from '../lib/sessionStorage';
import Button from '../components/Button';
import Input from '../components/Input';

// Helper function to add timeout to promises
const withTimeout = <T,>(promise: Promise<T>, ms: number, errorMessage: string): Promise<T> => {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(errorMessage)), ms)
    ),
  ]);
};

// Show alert cross-platform
const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
};

export default function RegisterScreen() {
  const router = useRouter();
  const { setUser, setWallet, resetStore } = useAppStore();
  
  // Prevent double-submission
  const isSubmittingRef = useRef(false);
  
  const [formData, setFormData] = useState({
    mobileNumber: '',
    mykadNumber: '',
    fullName: '',
    password: '',
    confirmPassword: '',
    referralCode: '',
    bankName: '',
    bankAccountNumber: '',
  });
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [step, setStep] = useState(1);
  
  // Success state
  const [registrationSuccess, setRegistrationSuccess] = useState(false);
  const [newReferralCode, setNewReferralCode] = useState('');
  const successScale = useState(new Animated.Value(0))[0];

  // Handle success animation and navigation
  useEffect(() => {
    if (registrationSuccess) {
      // Animate success icon
      Animated.spring(successScale, {
        toValue: 1,
        friction: 4,
        tension: 100,
        useNativeDriver: true,
      }).start();

      // Auto-navigate after 2 seconds to member main page (dashboard)
      const timer = setTimeout(() => {
        console.log('Auto-navigating to member main page...');
        router.replace('/member');
      }, 2000);

      return () => clearTimeout(timer);
    }
  }, [registrationSuccess]);

  const updateField = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const validateStep1 = () => {
    const newErrors: Record<string, string> = {};
    
    if (!formData.mobileNumber.trim()) {
      newErrors.mobileNumber = 'Mobile number is required';
    } else if (!/^0\d{9,10}$/.test(formData.mobileNumber.replace(/\s/g, ''))) {
      newErrors.mobileNumber = 'Enter a valid Malaysian mobile number';
    }
    
    if (!formData.mykadNumber.trim()) {
      newErrors.mykadNumber = 'MyKad number is required';
    } else if (!/^\d{12}$/.test(formData.mykadNumber.replace(/-/g, ''))) {
      newErrors.mykadNumber = 'Enter a valid 12-digit MyKad number';
    }
    
    if (!formData.fullName.trim()) {
      newErrors.fullName = 'Full name is required';
    } else if (formData.fullName.trim().length < 3) {
      newErrors.fullName = 'Name must be at least 3 characters';
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const validateStep2 = () => {
    const newErrors: Record<string, string> = {};
    
    if (!formData.password.trim()) {
      newErrors.password = 'Password is required';
    } else if (formData.password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters';
    }
    
    if (!formData.confirmPassword.trim()) {
      newErrors.confirmPassword = 'Please confirm your password';
    } else if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match';
    }
    
    if (!formData.referralCode.trim()) {
      newErrors.referralCode = 'Referral code is required';
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleNext = () => {
    if (step === 1 && validateStep1()) {
      setStep(2);
    }
  };

  const handleRegister = async () => {
    // Prevent double-submission
    if (isSubmittingRef.current || loading) {
      console.log('Registration: Already submitting, ignoring...');
      return;
    }
    
    console.log('=== CREATE ACCOUNT BUTTON PRESSED ===');
    
    // Validate step 2 fields
    const isValid = validateStep2();
    console.log('Validation result:', isValid);
    
    if (!isValid) {
      console.log('Validation failed, returning early');
      return;
    }
    
    isSubmittingRef.current = true;
    setLoading(true);
    
    try {
      // Step 1: Clear any existing session and reset store
      console.log('Registration: Clearing existing session...');
      try {
        await withTimeout(clearSession(), 5000, 'Session clear timeout');
      } catch (e) {
        console.warn('Registration: Session clear warning:', e);
      }
      resetStore();
      
      // Step 2: Check if mobile number already exists
      console.log('Registration: Checking if mobile number exists...');
      const { data: existingUser, error: existingError } = await withTimeout(
        supabase
          .from('users')
          .select('id')
          .eq('mobile_number', formData.mobileNumber.replace(/\s/g, ''))
          .maybeSingle(),
        10000,
        'Mobile check timeout'
      );

      if (existingError) {
        console.error('Registration: Mobile check error:', existingError);
      }

      if (existingUser) {
        showAlert('Error', 'This mobile number is already registered');
        return;
      }

      // Step 3: Validate referral code
      console.log('Registration: Validating referral code...');
      const { data: referrer, error: referrerError } = await withTimeout(
        supabase
          .from('users')
          .select('id, referral_count')
          .eq('referral_code', formData.referralCode.toUpperCase().trim())
          .maybeSingle(),
        10000,
        'Referral code validation timeout'
      );

      if (referrerError) {
        console.error('Registration: Referrer lookup error:', referrerError);
        showAlert('Error', 'Error validating referral code. Please try again.');
        return;
      }

      if (!referrer) {
        setErrors({ referralCode: 'Invalid referral code' });
        showAlert('Error', 'Invalid referral code. Please check and try again.');
        return;
      }

      // Check if referrer has reached max referrals
      if ((referrer.referral_count || 0) >= MAX_REFERRALS) {
        setErrors({ referralCode: 'This referral code has reached its maximum limit' });
        showAlert('Error', 'This referral code has reached its maximum limit of ' + MAX_REFERRALS + ' referrals.');
        return;
      }

      // Step 4: Generate unique referral code for new user
      const generatedReferralCode = generateReferralCode(formData.fullName);
      console.log('Registration: Generated new referral code:', generatedReferralCode);

      // Step 5: Create new user via edge function (with bcrypt password hashing)
      console.log('Registration: Creating new user via edge function...');
      
      const { data: registerResult, error: registerError } = await invokeEdgeFunction('user-login', {
        action: 'register',
        mobile_number: formData.mobileNumber.replace(/\s/g, ''),
        password: formData.password,
        full_name: formData.fullName.trim(),
        email: null,
        role: 'member',
        referral_code: formData.referralCode.toUpperCase().trim(),
      }, {
        timeoutMs: 15000,
        retries: 2,
      });

      if (registerError) {
        console.error('Registration: Edge function error:', registerError);
        showAlert('Error', registerError.message || 'Failed to create account. Please try again.');
        return;
      }

      if (!registerResult?.success) {
        console.error('Registration: Registration failed:', registerResult?.error);
        showAlert('Error', registerResult?.error || 'Failed to create account. Please try again.');
        return;
      }

      // Get the new user from the edge function response
      const newUser = {
        ...registerResult.user,
        mykad_number: formData.mykadNumber.replace(/-/g, ''),
        bank_name: formData.bankName || null,
        bank_account_number: formData.bankAccountNumber || null,
        referral_count: 0,
      };

      // Update user with additional fields (mykad, bank info, referral code) via direct database call
      try {
        await supabase
          .from('users')
          .update({
            mykad_number: formData.mykadNumber.replace(/-/g, ''),
            bank_name: formData.bankName || null,
            bank_account_number: formData.bankAccountNumber || null,
            referred_by: referrer.id,
            referral_code: generatedReferralCode,
          })
          .eq('id', newUser.id);
        
        newUser.referral_code = generatedReferralCode;
        newUser.referred_by = referrer.id;
      } catch (updateError) {
        console.warn('Registration: Error updating additional user fields:', updateError);
      }

      console.log('Registration: User created successfully:', newUser.id);

      // Step 6: Update referrer's referral count (non-blocking)
      console.log('Registration: Updating referrer count...');
      supabase
        .from('users')
        .update({ referral_count: (referrer.referral_count || 0) + 1 })
        .eq('id', referrer.id)
        .then(({ error }) => {
          if (error) {
            console.warn('Registration: Error updating referrer count:', error);
          } else {
            console.log('Registration: Referrer count updated');
          }
        });

      // Step 7: Set user in store FIRST
      console.log('Registration: Setting user in store...');
      setUser(newUser);

      // Step 8: Get or create wallet for new user
      console.log('Registration: Fetching/creating wallet...');
      let walletData = null;
      try {
        // First try to get existing wallet (edge function may have created one)
        const { data: existingWallet, error: walletFetchError } = await withTimeout(
          supabase
            .from('wallets')
            .select('*')
            .eq('user_id', newUser.id)
            .maybeSingle(),
          10000,
          'Wallet fetch timeout'
        );

        if (existingWallet && existingWallet.user_id === newUser.id) {
          console.log('Registration: Found existing wallet with balance:', existingWallet.balance);
          walletData = existingWallet;
        } else {
          // Create new wallet
          const { data: newWallet, error: walletError } = await withTimeout(
            supabase
              .from('wallets')
              .insert({
                user_id: newUser.id,
                balance: 0,
                total_earned: 0,
                total_spent: 0,
              })
              .select()
              .single(),
            10000,
            'Wallet creation timeout'
          );

          if (walletError) {
            console.warn('Registration: Wallet creation error:', walletError);
          } else if (newWallet && newWallet.user_id === newUser.id) {
            console.log('Registration: Wallet created with balance:', newWallet.balance);
            walletData = newWallet;
          }
        }

        if (walletData) {
          setWallet(walletData);
        }
      } catch (walletError) {
        console.warn('Registration: Wallet handling warning:', walletError);
        // Continue anyway - wallet can be created on next login
      }

      // Step 9: Save session
      try {
        await withTimeout(
          saveSession(newUser, walletData, null, []),
          5000,
          'Session save timeout'
        );
        console.log('Registration: Session saved');
      } catch (sessionError) {
        console.warn('Registration: Session save warning:', sessionError);
      }

      // Step 10: Show success screen
      console.log('Registration: Complete! Showing success screen...');
      setNewReferralCode(generatedReferralCode);
      setRegistrationSuccess(true);
      
    } catch (error: any) {
      console.error('Registration: Error:', error?.message || error);
      
      if (error?.message?.includes('timeout')) {
        showAlert('Connection Timeout', 'The server is taking too long to respond. Please try again.');
      } else {
        showAlert('Error', error?.message || 'An error occurred during registration. Please try again.');
      }
    } finally {
      setLoading(false);
      isSubmittingRef.current = false;
    }
  };

  const handleContinueToDashboard = () => {
    console.log('Manual navigation to member dashboard...');
    router.replace('/member');
  };

  // Success Screen
  if (registrationSuccess) {
    return (
      <View style={styles.successContainer}>
        <Animated.View 
          style={[
            styles.successIconCircle,
            { transform: [{ scale: successScale }] }
          ]}
        >
          <Ionicons name="checkmark" size={60} color={COLORS.background} />
        </Animated.View>
        
        <Text style={styles.successTitle}>Welcome to Nocap!</Text>
        <Text style={styles.successSubtitle}>
          Your account has been created successfully.
        </Text>
        
        <View style={styles.referralCodeBox}>
          <Text style={styles.referralCodeLabel}>Your Referral Code</Text>
          <Text style={styles.referralCodeValue}>{newReferralCode}</Text>
          <Text style={styles.referralCodeHint}>
            Share this code with friends to earn rewards!
          </Text>
        </View>

        <View style={styles.walletInfoBox}>
          <Ionicons name="wallet" size={24} color={COLORS.secondary} />
          <Text style={styles.walletInfoText}>
            Your wallet has been created with RM 0.00 balance.
            Top up to start making payments!
          </Text>
        </View>
        
        <Text style={styles.nextStepText}>
          You're all set! Start exploring your dashboard.
        </Text>
        
        <Button
          title="Go to Dashboard"
          onPress={handleContinueToDashboard}
          fullWidth
          style={styles.continueButton}
        />
        
        <Text style={styles.autoRedirectText}>
          Redirecting automatically in a few seconds...
        </Text>
      </View>
    );
  }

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
        <TouchableOpacity
          style={styles.backButton}
          onPress={() => (step === 1 ? router.back() : setStep(1))}
        >
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>

        <View style={styles.header}>
          <Text style={styles.logo}>NOCAP</Text>
          <Text style={styles.title}>Create Account</Text>
          <Text style={styles.subtitle}>
            Join Nocap and start earning rewards on every purchase
          </Text>
        </View>

        {/* Progress Steps */}
        <View style={styles.progressContainer}>
          <View style={styles.progressStep}>
            <View style={[styles.stepCircle, styles.stepActive]}>
              <Text style={styles.stepNumber}>1</Text>
            </View>
            <Text style={[styles.stepLabel, styles.stepLabelActive]}>
              Personal Info
            </Text>
          </View>
          <View style={[styles.progressLine, step >= 2 && styles.progressLineActive]} />
          <View style={styles.progressStep}>
            <View style={[styles.stepCircle, step >= 2 && styles.stepActive]}>
              <Text style={[styles.stepNumber, step < 2 && styles.stepNumberInactive]}>
                2
              </Text>
            </View>
            <Text style={[styles.stepLabel, step >= 2 && styles.stepLabelActive]}>
              Security
            </Text>
          </View>
        </View>

        {step === 1 ? (
          <View style={styles.form}>
            <Input
              label="Mobile Number"
              placeholder="e.g., 0123456789"
              value={formData.mobileNumber}
              onChangeText={(v) => updateField('mobileNumber', v)}
              keyboardType="phone-pad"
              icon="call"
              error={errors.mobileNumber}
            />

            <Input
              label="MyKad Number"
              placeholder="e.g., 900101010001"
              value={formData.mykadNumber}
              onChangeText={(v) => updateField('mykadNumber', v)}
              keyboardType="numeric"
              icon="card"
              error={errors.mykadNumber}
              maxLength={14}
            />

            <Input
              label="Full Name (as per MyKad)"
              placeholder="Enter your full name"
              value={formData.fullName}
              onChangeText={(v) => updateField('fullName', v)}
              autoCapitalize="words"
              icon="person"
              error={errors.fullName}
            />

            <Text style={styles.optionalLabel}>Optional Information</Text>

            <Input
              label="Bank Name"
              placeholder="e.g., Maybank, CIMB"
              value={formData.bankName}
              onChangeText={(v) => updateField('bankName', v)}
              icon="business"
            />

            <Input
              label="Bank Account Number"
              placeholder="Enter your bank account number"
              value={formData.bankAccountNumber}
              onChangeText={(v) => updateField('bankAccountNumber', v)}
              keyboardType="numeric"
              icon="wallet"
            />

            <Button
              title="Continue"
              onPress={handleNext}
              fullWidth
              style={styles.continueButton}
            />
          </View>
        ) : (
          <View style={styles.form}>
            <Input
              label="Password"
              placeholder="Create a password"
              value={formData.password}
              onChangeText={(v) => updateField('password', v)}
              secureTextEntry
              icon="lock-closed"
              error={errors.password}
            />

            <Input
              label="Confirm Password"
              placeholder="Re-enter your password"
              value={formData.confirmPassword}
              onChangeText={(v) => updateField('confirmPassword', v)}
              secureTextEntry
              icon="lock-closed"
              error={errors.confirmPassword}
            />

            <Input
              label="Referral Code"
              placeholder="Enter referral code"
              value={formData.referralCode}
              onChangeText={(v) => updateField('referralCode', v.toUpperCase())}
              autoCapitalize="characters"
              icon="gift"
              error={errors.referralCode}
            />

            <View style={styles.infoBox}>
              <Ionicons name="information-circle" size={20} color={COLORS.info} />
              <Text style={styles.infoText}>
                A referral code from an existing Nocap member is required to register.
                Each member can refer up to {MAX_REFERRALS} new members.
              </Text>
            </View>

            <Button
              title={loading ? "Creating Account..." : "Create Account"}
              onPress={handleRegister}
              loading={loading}
              disabled={loading}
              fullWidth
              style={styles.continueButton}
            />
          </View>
        )}

        <View style={styles.footer}>
          <Text style={styles.footerText}>Already have an account?</Text>
          <TouchableOpacity onPress={() => router.push('/auth/login')}>
            <Text style={styles.signInText}>Sign In</Text>
          </TouchableOpacity>
        </View>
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
  header: {
    marginBottom: SPACING.lg,
  },
  logo: {
    color: COLORS.secondary,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: 4,
    marginBottom: SPACING.md,
  },
  title: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '700',
    marginBottom: SPACING.sm,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 16,
    lineHeight: 24,
  },
  progressContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xl,
  },
  progressStep: {
    alignItems: 'center',
  },
  stepCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: COLORS.border,
  },
  stepActive: {
    backgroundColor: COLORS.secondary,
    borderColor: COLORS.secondary,
  },
  stepNumber: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  stepNumberInactive: {
    color: COLORS.textMuted,
  },
  stepLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: SPACING.xs,
  },
  stepLabelActive: {
    color: COLORS.text,
  },
  progressLine: {
    width: 60,
    height: 2,
    backgroundColor: COLORS.border,
    marginHorizontal: SPACING.sm,
  },
  progressLineActive: {
    backgroundColor: COLORS.secondary,
  },
  form: {
    marginBottom: SPACING.lg,
  },
  optionalLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '500',
    marginTop: SPACING.md,
    marginBottom: SPACING.sm,
  },
  continueButton: {
    marginTop: SPACING.md,
  },
  infoBox: {
    flexDirection: 'row',
    backgroundColor: COLORS.info + '15',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.lg,
  },
  infoText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    flex: 1,
    marginLeft: SPACING.sm,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: SPACING.lg,
  },
  footerText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  signInText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  // Success screen styles
  successContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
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
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  successSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 16,
    textAlign: 'center',
    marginBottom: SPACING.xl,
  },
  referralCodeBox: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    alignItems: 'center',
    width: '100%',
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.secondary + '30',
  },
  referralCodeLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: SPACING.sm,
  },
  referralCodeValue: {
    color: COLORS.secondary,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: 4,
    marginBottom: SPACING.sm,
  },
  referralCodeHint: {
    color: COLORS.textMuted,
    fontSize: 13,
    textAlign: 'center',
  },
  walletInfoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    width: '100%',
    marginBottom: SPACING.xl,
  },
  walletInfoText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    flex: 1,
    marginLeft: SPACING.sm,
    lineHeight: 20,
  },
  nextStepText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.lg,
  },
  autoRedirectText: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
    marginTop: SPACING.md,
  },
});
