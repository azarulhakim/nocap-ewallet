import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  Modal,
} from 'react-native';

import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, generateReferralCode } from '../lib/constants';
import { supabase, invokeEdgeFunction } from '../lib/supabase';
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
const showAlert = (title: string, message: string, onOk?: () => void) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    if (onOk) onOk();
  } else {
    Alert.alert(title, message, [{ text: 'OK', onPress: onOk }]);
  }
};

// Simple hash function for fallback (not secure, but works without edge function)
const simpleHash = (str: string): string => {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return `simple_${Math.abs(hash).toString(16)}_${str.length}`;
};

// Loading Overlay Component
const LoadingOverlay = ({ visible, message }: { visible: boolean; message: string }) => {
  if (!visible) return null;
  
  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      statusBarTranslucent
    >
      <View style={styles.overlayContainer}>
        <View style={styles.overlayContent}>
          <ActivityIndicator size="large" color={COLORS.secondary} />
          <Text style={styles.overlayText}>{message}</Text>
          <Text style={styles.overlaySubtext}>Please do not close this page</Text>
        </View>
      </View>
    </Modal>
  );
};


export default function MerchantRegisterScreen() {
  const router = useRouter();
  const isSubmitting = useRef(false);
  
  const [formData, setFormData] = useState({
    // User info
    mobileNumber: '',
    password: '',
    confirmPassword: '',
    // Business info
    businessName: '',
    managerName: '',
    managerMykad: '',
    businessMobile: '',
    companyName: '',
    companyRegNumber: '',
    // Bank info
    businessAccountName: '',
    bankName: '',
    bankAccountNumber: '',
  });
  const [loading, setLoading] = useState(false);
  const [loadingMessage, setLoadingMessage] = useState('Submitting application...');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [step, setStep] = useState(1);

  const updateField = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: '' }));
    }
  };

  const validateStep1 = () => {
    const newErrors: Record<string, string> = {};
    
    if (!formData.businessName.trim()) {
      newErrors.businessName = 'Business name is required';
    }
    if (!formData.managerName.trim()) {
      newErrors.managerName = 'Manager name is required';
    }
    if (!formData.managerMykad.trim()) {
      newErrors.managerMykad = 'Manager MyKad is required';
    } else if (!/^\d{12}$/.test(formData.managerMykad.replace(/-/g, ''))) {
      newErrors.managerMykad = 'Enter a valid 12-digit MyKad number';
    }
    if (!formData.businessMobile.trim()) {
      newErrors.businessMobile = 'Business mobile is required';
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const validateStep2 = () => {
    const newErrors: Record<string, string> = {};
    
    if (!formData.companyName.trim()) {
      newErrors.companyName = 'Company name is required';
    }
    if (!formData.companyRegNumber.trim()) {
      newErrors.companyRegNumber = 'Company registration number is required';
    }
    if (!formData.businessAccountName.trim()) {
      newErrors.businessAccountName = 'Account name is required';
    }
    if (!formData.bankName.trim()) {
      newErrors.bankName = 'Bank name is required';
    }
    if (!formData.bankAccountNumber.trim()) {
      newErrors.bankAccountNumber = 'Bank account number is required';
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const validateStep3 = () => {
    const newErrors: Record<string, string> = {};
    
    if (!formData.mobileNumber.trim()) {
      newErrors.mobileNumber = 'Mobile number is required';
    } else if (!/^0\d{9,10}$/.test(formData.mobileNumber.replace(/\s/g, ''))) {
      newErrors.mobileNumber = 'Enter a valid Malaysian mobile number';
    }
    if (!formData.password.trim()) {
      newErrors.password = 'Password is required';
    } else if (formData.password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters';
    }
    if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match';
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleNext = () => {
    if (step === 1 && validateStep1()) {
      setStep(2);
    } else if (step === 2 && validateStep2()) {
      setStep(3);
    }
  };

  const handleBack = () => {
    if (step > 1) {
      setStep(step - 1);
    } else {
      router.back();
    }
  };

  // Check if mobile number already exists
  const checkMobileNumberExists = async (mobileNumber: string): Promise<{ exists: boolean; userId?: string; role?: string; hasMerchant?: boolean }> => {
    try {
      console.log('Checking if mobile number exists:', mobileNumber);
      
      const { data: existingUser, error } = await withTimeout(
        supabase
          .from('users')
          .select('id, role')
          .eq('mobile_number', mobileNumber)
          .maybeSingle(),
        8000,
        'Check timeout'
      );

      if (error) {
        console.log('Error checking mobile number:', error);
        // If there's an error, assume it doesn't exist and let the edge function handle it
        return { exists: false };
      }

      if (!existingUser) {
        console.log('Mobile number is available');
        return { exists: false };
      }

      console.log('Mobile number exists, user role:', existingUser.role);

      // Check if user already has a merchant profile
      const { data: merchantData } = await supabase
        .from('merchants')
        .select('id')
        .eq('user_id', existingUser.id)
        .maybeSingle();

      return {
        exists: true,
        userId: existingUser.id,
        role: existingUser.role,
        hasMerchant: !!merchantData,
      };
    } catch (err: any) {
      console.log('Exception checking mobile number:', err.message);
      // On timeout/error, let the edge function handle the check
      return { exists: false };
    }
  };

  // Try to create merchant via dedicated edge function
  const tryMerchantEdgeFunction = async (): Promise<{ success: boolean; userId?: string; merchantId?: string; referralCode?: string; error?: string }> => {
    try {
      console.log('Attempting merchant registration via edge function...');
      const { data, error } = await invokeEdgeFunction('merchant-register', {
        mobileNumber: formData.mobileNumber.replace(/\s/g, ''),
        password: formData.password,
        managerName: formData.managerName.trim(),
        managerMykad: formData.managerMykad.replace(/-/g, ''),
        businessName: formData.businessName.trim(),
        businessMobile: formData.businessMobile.replace(/\s/g, ''),
        companyName: formData.companyName.trim(),
        companyRegNumber: formData.companyRegNumber.trim(),
        businessAccountName: formData.businessAccountName.trim(),
        bankName: formData.bankName.trim(),
        bankAccountNumber: formData.bankAccountNumber.trim(),
      }, {
        timeoutMs: 25000,
        retries: 2,
      });

      if (error) {
        console.log('Edge function error:', error.message);
        return { success: false, error: error.message };
      }

      // Handle the response structure from edge function
      if (data?.success && data?.user?.id) {
        console.log('Edge function registration successful');
        return { 
          success: true, 
          userId: data.user.id,
          merchantId: data.merchant?.id,
          referralCode: data.user?.referral_code,
        };
      }

      return { success: false, error: data?.error || 'Unknown error' };
    } catch (err: any) {
      console.log('Edge function exception:', err.message);
      return { success: false, error: err.message };
    }
  };

  // Fallback: Create user directly in database
  const createUserDirectly = async (mobileNumber: string, password: string, fullName: string, referralCode: string): Promise<{ success: boolean; userId?: string; error?: string }> => {
    try {
      console.log('Creating user directly in database...');
      
      const passwordHash = simpleHash(password);
      
      const { data: newUser, error: insertError } = await withTimeout(
        supabase
          .from('users')
          .insert({
            mobile_number: mobileNumber,
            full_name: fullName,
            password_hash: passwordHash,
            role: 'merchant',
            status: 'pending',
            referral_code: referralCode,
            referral_count: 0,
          })
          .select()
          .single(),
        10000,
        'User creation timeout'
      );

      if (insertError) {
        console.error('Direct user creation error:', insertError);
        if (insertError.message?.includes('duplicate') || insertError.message?.includes('unique') || insertError.code === '23505') {
          return { success: false, error: 'This mobile number is already registered' };
        }
        return { success: false, error: insertError.message };
      }

      if (!newUser?.id) {
        return { success: false, error: 'Failed to create user' };
      }

      console.log('Direct user creation successful:', newUser.id);
      return { success: true, userId: newUser.id };
    } catch (err: any) {
      console.error('Direct creation exception:', err);
      return { success: false, error: err.message };
    }
  };

  const handleRegister = async () => {
    console.log('=== MERCHANT REGISTRATION STARTED ===');
    
    // Prevent double submission
    if (isSubmitting.current || loading) {
      console.log('Already submitting, ignoring duplicate request');
      return;
    }
    
    // Validate step 3
    if (!validateStep3()) {
      console.log('Validation failed');
      return;
    }
    
    console.log('Validation passed, starting registration...');

    isSubmitting.current = true;
    setLoading(true);
    setLoadingMessage('Checking account availability...');
    
    try {
      const mobileNumber = formData.mobileNumber.replace(/\s/g, '');
      
      // STEP 1: Check if mobile number already exists BEFORE attempting any creation
      const checkResult = await checkMobileNumberExists(mobileNumber);
      
      if (checkResult.exists) {
        console.log('Mobile number already exists:', checkResult);
        
        if (checkResult.hasMerchant) {
          showAlert('Already Registered', 'This mobile number is already registered as a merchant. Please log in instead.');
        } else if (checkResult.role === 'member') {
          showAlert('Account Exists', 'This mobile number is registered as a member. Please use a different mobile number for your merchant account, or contact support to upgrade your existing account.');
        } else {
          showAlert('Already Registered', 'This mobile number is already registered. Please log in or use a different number.');
        }
        return;
      }

      // STEP 2: Mobile number is available, proceed with registration
      setLoadingMessage('Submitting your application...');
      
      // Try the dedicated merchant-register edge function first
      const edgeResult = await tryMerchantEdgeFunction();

      if (edgeResult.success) {
        console.log('=== REGISTRATION SUCCESSFUL via Edge Function ===');
        console.log('User ID:', edgeResult.userId);
        console.log('Merchant ID:', edgeResult.merchantId);
        console.log('Referral Code:', edgeResult.referralCode);
        
        setLoading(false);
        
        showAlert(
          'Application Submitted!',
          'Your merchant application has been submitted for review. You will be notified once approved. You can then log in with your mobile number and password.',
          () => router.replace('/')
        );
        return;
      }

      // Edge function failed, check if it's a duplicate error from the edge function
      console.log('Edge function failed:', edgeResult.error);
      
      if (edgeResult.error?.toLowerCase().includes('already registered') || 
          edgeResult.error?.toLowerCase().includes('already exist') ||
          edgeResult.error?.toLowerCase().includes('mobile number already')) {
        showAlert('Already Registered', 'This mobile number is already registered. Please log in or use a different number.');
        return;
      }

      // STEP 3: Edge function failed for other reasons, try fallback
      console.log('Attempting fallback registration...');
      setLoadingMessage('Creating your account...');
      
      const referralCode = generateReferralCode(formData.managerName);
      
      // Fallback: Create user directly
      const directResult = await createUserDirectly(
        mobileNumber,
        formData.password,
        formData.managerName.trim(),
        referralCode
      );

      if (!directResult.success) {
        // Check if it's a duplicate error
        if (directResult.error?.toLowerCase().includes('already registered') ||
            directResult.error?.toLowerCase().includes('duplicate') ||
            directResult.error?.toLowerCase().includes('unique')) {
          showAlert('Already Registered', 'This mobile number is already registered. Please log in or use a different number.');
          return;
        }
        throw new Error(directResult.error || 'Failed to create account');
      }
      
      const userId = directResult.userId;
      console.log('User created directly:', userId);

      // Update user with additional fields
      setLoadingMessage('Setting up merchant profile...');
      
      const { error: updateUserError } = await withTimeout(
        supabase
          .from('users')
          .update({
            mykad_number: formData.managerMykad.replace(/-/g, ''),
            bank_name: formData.bankName.trim(),
            bank_account_number: formData.bankAccountNumber.trim(),
            referral_code: referralCode,
            status: 'pending',
          })
          .eq('id', userId),
        10000,
        'User update timeout'
      );

      if (updateUserError) {
        console.warn('User update warning:', updateUserError);
      }

      // Create merchant record
      console.log('Creating merchant record...');
      const { data: merchantData, error: merchantError } = await withTimeout(
        supabase
          .from('merchants')
          .insert({
            user_id: userId,
            business_name: formData.businessName.trim(),
            manager_name: formData.managerName.trim(),
            manager_mykad: formData.managerMykad.replace(/-/g, ''),
            business_mobile: formData.businessMobile.replace(/\s/g, ''),
            company_name: formData.companyName.trim(),
            company_registration_number: formData.companyRegNumber.trim(),
            business_account_name: formData.businessAccountName.trim(),
            bank_name: formData.bankName.trim(),
            bank_account_number: formData.bankAccountNumber.trim(),
            status: 'pending',
            commission_rate: 2.50,
            total_sales: 0,
            available_balance: 0,
          })
          .select()
          .single(),
        10000,
        'Merchant creation timeout'
      );

      if (merchantError) {
        console.error('Merchant creation error:', merchantError);
        // Try to clean up the user if merchant creation fails
        try {
          await supabase.from('users').delete().eq('id', userId);
        } catch (cleanupError) {
          console.warn('Cleanup error:', cleanupError);
        }
        throw new Error('Failed to create merchant profile. Please try again.');
      }

      console.log('Merchant created:', merchantData?.id);

      // Create wallet for the merchant
      setLoadingMessage('Setting up wallet...');
      
      const { error: walletError } = await withTimeout(
        supabase
          .from('wallets')
          .insert({
            user_id: userId,
            balance: 0,
            total_earned: 0,
            total_spent: 0,
          }),
        10000,
        'Wallet creation timeout'
      );

      if (walletError) {
        console.warn('Wallet creation warning:', walletError);
      }

      // Create default branch for the merchant
      if (merchantData?.id) {
        console.log('Creating default branch...');
        const { error: branchError } = await withTimeout(
          supabase
            .from('branches')
            .insert({
              merchant_id: merchantData.id,
              branch_name: 'Main Branch',
              address: '',
              is_active: true,
            }),
          10000,
          'Branch creation timeout'
        );

        if (branchError) {
          console.warn('Branch creation warning:', branchError);
        }
      }

      console.log('=== REGISTRATION SUCCESSFUL via Fallback ===');
      
      setLoading(false);
      
      showAlert(
        'Application Submitted!',
        'Your merchant application has been submitted for review. You will be notified once approved. You can then log in with your mobile number and password.',
        () => router.replace('/')
      );
      
    } catch (error: any) {
      console.error('=== REGISTRATION ERROR ===');
      console.error('Error:', error);
      setLoading(false);
      
      let errorMessage = error.message || 'An error occurred during registration. Please try again.';
      
      if (errorMessage.includes('timeout')) {
        errorMessage = 'The server is taking too long to respond. Please try again.';
      } else if (errorMessage.includes('duplicate') || errorMessage.includes('unique')) {
        errorMessage = 'This mobile number is already registered.';
      }
      
      showAlert('Registration Failed', errorMessage);
    } finally {
      isSubmitting.current = false;
      setLoading(false);
    }
  };

  const renderStepContent = () => {
    switch (step) {
      case 1:
        return (
          <View style={styles.form}>
            <Text style={styles.stepTitle}>Business Information</Text>
            <Input
              label="Business/Shop Name"
              placeholder="Enter your business name"
              value={formData.businessName}
              onChangeText={(v) => updateField('businessName', v)}
              icon="storefront"
              error={errors.businessName}
            />
            <Input
              label="Manager Name"
              placeholder="Enter manager's full name"
              value={formData.managerName}
              onChangeText={(v) => updateField('managerName', v)}
              autoCapitalize="words"
              icon="person"
              error={errors.managerName}
            />
            <Input
              label="Manager MyKad Number"
              placeholder="e.g., 900101010001"
              value={formData.managerMykad}
              onChangeText={(v) => updateField('managerMykad', v)}
              keyboardType="numeric"
              icon="card"
              error={errors.managerMykad}
              maxLength={14}
            />
            <Input
              label="Business Mobile Number"
              placeholder="e.g., 0123456789"
              value={formData.businessMobile}
              onChangeText={(v) => updateField('businessMobile', v)}
              keyboardType="phone-pad"
              icon="call"
              error={errors.businessMobile}
            />
          </View>
        );
      case 2:
        return (
          <View style={styles.form}>
            <Text style={styles.stepTitle}>Company & Bank Details</Text>
            <Input
              label="Company Name"
              placeholder="Enter registered company name"
              value={formData.companyName}
              onChangeText={(v) => updateField('companyName', v)}
              icon="business"
              error={errors.companyName}
            />
            <Input
              label="SSM Registration Number"
              placeholder="Enter company registration number"
              value={formData.companyRegNumber}
              onChangeText={(v) => updateField('companyRegNumber', v)}
              icon="document-text"
              error={errors.companyRegNumber}
            />
            <Input
              label="Business Account Name"
              placeholder="Name on bank account"
              value={formData.businessAccountName}
              onChangeText={(v) => updateField('businessAccountName', v)}
              icon="person-circle"
              error={errors.businessAccountName}
            />
            <Input
              label="Bank Name"
              placeholder="e.g., Maybank, CIMB"
              value={formData.bankName}
              onChangeText={(v) => updateField('bankName', v)}
              icon="business"
              error={errors.bankName}
            />
            <Input
              label="Bank Account Number"
              placeholder="Enter bank account number"
              value={formData.bankAccountNumber}
              onChangeText={(v) => updateField('bankAccountNumber', v)}
              keyboardType="numeric"
              icon="wallet"
              error={errors.bankAccountNumber}
            />
          </View>
        );
      case 3:
        return (
          <View style={styles.form}>
            <Text style={styles.stepTitle}>Account Credentials</Text>
            <Input
              label="Login Mobile Number"
              placeholder="e.g., 0123456789"
              value={formData.mobileNumber}
              onChangeText={(v) => updateField('mobileNumber', v)}
              keyboardType="phone-pad"
              icon="call"
              error={errors.mobileNumber}
            />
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
            <View style={styles.infoBox}>
              <Ionicons name="information-circle" size={20} color={COLORS.info} />
              <Text style={styles.infoText}>
                Your merchant application will be reviewed by our team. You will receive a notification once approved.
              </Text>
            </View>
          </View>
        );
      default:
        return null;
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {/* Loading Overlay */}
      <LoadingOverlay visible={loading} message={loadingMessage} />
      
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <TouchableOpacity style={styles.backButton} onPress={handleBack} disabled={loading}>
          <Ionicons name="arrow-back" size={24} color={loading ? COLORS.textMuted : COLORS.text} />
        </TouchableOpacity>

        <View style={styles.header}>
          <Text style={styles.logo}>NOCAP</Text>
          <Text style={styles.title}>Merchant Registration</Text>
          <Text style={styles.subtitle}>
            Register your business to accept Nocap payments
          </Text>
        </View>

        {/* Progress Steps */}
        <View style={styles.progressContainer}>
          {[1, 2, 3].map((s, index) => (
            <React.Fragment key={s}>
              <View style={styles.progressStep}>
                <View style={[styles.stepCircle, step >= s && styles.stepActive]}>
                  <Text style={[styles.stepNumber, step < s && styles.stepNumberInactive]}>
                    {s}
                  </Text>
                </View>
                <Text style={[styles.stepLabel, step >= s && styles.stepLabelActive]}>
                  {s === 1 ? 'Business' : s === 2 ? 'Company' : 'Account'}
                </Text>
              </View>
              {index < 2 && (
                <View style={[styles.progressLine, step > s && styles.progressLineActive]} />
              )}
            </React.Fragment>
          ))}
        </View>

        {renderStepContent()}

        <View style={styles.buttonContainer}>
          {step < 3 ? (
            <Button title="Continue" onPress={handleNext} fullWidth disabled={loading} />
          ) : (
            <Button
              title={loading ? "Submitting..." : "Submit Application"}
              onPress={handleRegister}
              loading={loading}
              disabled={loading}
              fullWidth
            />
          )}
        </View>

        <View style={styles.footer}>
          <Text style={styles.footerText}>Already have an account?</Text>
          <TouchableOpacity onPress={() => router.push('/auth/login')} disabled={loading}>
            <Text style={[styles.signInText, loading && { color: COLORS.textMuted }]}>Sign In</Text>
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
    fontSize: 24,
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
    width: 32,
    height: 32,
    borderRadius: 16,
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
    fontSize: 14,
    fontWeight: '700',
  },
  stepNumberInactive: {
    color: COLORS.textMuted,
  },
  stepLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    marginTop: SPACING.xs,
  },
  stepLabelActive: {
    color: COLORS.text,
  },
  progressLine: {
    width: 40,
    height: 2,
    backgroundColor: COLORS.border,
    marginHorizontal: SPACING.xs,
  },
  progressLineActive: {
    backgroundColor: COLORS.secondary,
  },
  form: {
    marginBottom: SPACING.md,
  },
  stepTitle: {
    color: COLORS.secondary,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  infoBox: {
    flexDirection: 'row',
    backgroundColor: COLORS.info + '15',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginTop: SPACING.sm,
  },
  infoText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 20,
    flex: 1,
    marginLeft: SPACING.sm,
  },
  buttonContainer: {
    marginTop: SPACING.md,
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
  // Loading Overlay Styles
  overlayContainer: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  overlayContent: {
    backgroundColor: COLORS.card,
    padding: SPACING.xl,
    borderRadius: BORDER_RADIUS.lg,
    alignItems: 'center',
    minWidth: 250,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 10,
  },
  overlayText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginTop: SPACING.md,
    textAlign: 'center',
  },
  overlaySubtext: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: SPACING.sm,
    textAlign: 'center',
  },
});
