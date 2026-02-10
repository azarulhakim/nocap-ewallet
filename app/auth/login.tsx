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
  Linking,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase, supabaseAdmin, invokeEdgeFunction, isUsingPlaceholderKeys, getConfigStatus } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import { saveSession, clearSession } from '../lib/sessionStorage';
import { useResponsive } from '../lib/useResponsive';
import Button from '../components/Button';
import Input from '../components/Input';

// Helper for small delay
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Show alert cross-platform
const showAlert = (title: string, message: string, buttons?: { text: string; onPress?: () => void }[]) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    if (buttons && buttons.length > 0 && buttons[0].onPress) {
      buttons[0].onPress();
    }
  } else {
    Alert.alert(title, message, buttons);
  }
};


// Direct database login fallback when edge function fails
async function directDatabaseLogin(mobileNumber: string, password: string, role?: string) {
  console.log('Login: Attempting direct database login for:', mobileNumber);
  
  try {
    let query = supabaseAdmin
      .from('users')
      .select('*')
      .eq('mobile_number', mobileNumber);
    
    if (role) {
      query = query.eq('role', role);
    }
    
    const { data: users, error: userError } = await query.limit(1);
    
    if (userError) {
      console.error('Login: Database query error:', userError);
      throw new Error('Database error: ' + userError.message);
    }
    
    if (!users || users.length === 0) {
      console.log('Login: No user found with mobile:', mobileNumber);
      throw new Error('Invalid mobile number or password');
    }
    
    const user = users[0];
    console.log('Login: User found via direct query:', user.id, 'Role:', user.role);
    
    const storedHash = user.password_hash;
    const isBcryptHash = storedHash?.startsWith('$2a$') || storedHash?.startsWith('$2b$') || storedHash?.startsWith('$2y$');
    
    if (isBcryptHash) {
      console.warn('Login: Cannot verify bcrypt password in client fallback');
      throw new Error('Server authentication required. Please ensure edge functions are deployed.');
    }
    
    if (password !== storedHash) {
      console.log('Login: Password mismatch');
      throw new Error('Invalid mobile number or password');
    }
    
    if (user.status === 'suspended' || user.status === 'banned') {
      throw new Error('Your account has been suspended. Please contact support.');
    }
    
    if (user.status === 'pending' && user.role === 'merchant') {
      throw new Error('Your merchant account is pending approval.');
    }
    
    let wallet = null;
    if (user.role === 'member' || user.role === 'admin') {
      const { data: walletData, error: walletError } = await supabaseAdmin
        .from('wallets')
        .select('*')
        .eq('user_id', user.id)
        .limit(1)
        .single();
      
      if (walletError && walletError.code !== 'PGRST116') {
        console.warn('Login: Wallet fetch warning:', walletError);
      }
      
      wallet = walletData;
      console.log('Login: Wallet fetched:', wallet ? `Balance: ${wallet.balance}` : 'No wallet');
    }
    
    let merchant = null;
    let branches: any[] = [];
    
    if (user.role === 'merchant') {
      const { data: merchantData, error: merchantError } = await supabaseAdmin
        .from('merchants')
        .select('*')
        .eq('user_id', user.id)
        .limit(1)
        .single();
      
      if (merchantError && merchantError.code !== 'PGRST116') {
        console.warn('Login: Merchant fetch warning:', merchantError);
      }
      
      merchant = merchantData;
      
      if (merchant) {
        const { data: branchesData, error: branchesError } = await supabaseAdmin
          .from('branches')
          .select('*')
          .eq('merchant_id', merchant.id);
        
        if (!branchesError && branchesData) {
          branches = branchesData;
        }
      }
    }
    
    return {
      success: true,
      user: {
        id: user.id,
        mobile_number: user.mobile_number,
        mykad_number: user.mykad_number,
        full_name: user.full_name,
        email: user.email,
        profile_photo_url: user.profile_photo_url,
        mykad_verified: user.mykad_verified,
        role: user.role,
        bank_name: user.bank_name,
        bank_account_number: user.bank_account_number,
        referral_code: user.referral_code,
        referred_by: user.referred_by,
        referral_count: user.referral_count || 0,
        status: user.status,
        pin_hash: user.pin_hash,
        created_at: user.created_at,
      },
      wallet,
      merchant,
      branches,
    };
  } catch (error: any) {
    console.error('Login: Direct database login failed:', error);
    throw error;
  }
}

export default function LoginScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const roleParam = params.role as string | undefined;
  const { isWeb, isLargeScreen } = useResponsive();
  
  const [mobileNumber, setMobileNumber] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<{ mobile?: string; password?: string }>({});
  const [showConfigWarning, setShowConfigWarning] = useState(false);
  
  const isSubmittingRef = useRef(false);
  
  const { setUser, setWallet, setMerchant, setBranches, resetStore } = useAppStore();

  useEffect(() => {
    const usingPlaceholders = isUsingPlaceholderKeys();
    setShowConfigWarning(usingPlaceholders);
    if (usingPlaceholders) {
      console.warn('Supabase API keys are placeholders! Login will fail until real keys are configured.');
    }
  }, []);

  const validateForm = () => {
    const newErrors: { mobile?: string; password?: string } = {};
    
    if (!mobileNumber.trim()) {
      newErrors.mobile = 'Mobile number is required';
    } else if (!/^0\d{9,10}$/.test(mobileNumber.replace(/\s/g, ''))) {
      newErrors.mobile = 'Enter a valid Malaysian mobile number';
    }
    
    if (!password.trim()) {
      newErrors.password = 'Password is required';
    } else if (password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters';
    }
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleLogin = async () => {
    if (isSubmittingRef.current || loading) {
      console.log('Login: Already submitting, ignoring...');
      return;
    }
    
    if (isUsingPlaceholderKeys()) {
      const configStatus = getConfigStatus();
      showAlert(
        'API Keys Not Configured',
        `Your Supabase API keys are invalid or placeholders.\n\n` +
        `To fix this:\n` +
        `1. Go to supabase.com/dashboard\n` +
        `2. Select your project\n` +
        `3. Go to Settings → API\n` +
        `4. Copy the "anon public" and "service_role" keys\n` +
        `5. Update app/lib/supabase.ts with these keys\n` +
        `6. Rebuild the app\n\n` +
        `Note: Keys should be JWT tokens (~200+ chars) starting with "eyJ"`
      );
      return;
    }
    
    if (!validateForm()) return;
    
    isSubmittingRef.current = true;
    setLoading(true);
    
    try {
      console.log('Login: Starting login process...');
      
      resetStore();
      await delay(100);
      
      const cleanMobile = mobileNumber.replace(/\s/g, '').trim();
      console.log('Login: Attempting login for:', cleanMobile);
      
      let responseData: any = null;
      let usedFallback = false;
      
      console.log('Login: Trying edge function...');
      const { data: edgeData, error: edgeError } = await invokeEdgeFunction('user-login', {
        mobile_number: cleanMobile,
        password: password,
        role: roleParam || null,
      }, {
        timeoutMs: 15000,
        retries: 2,
      });
      
      if (edgeError) {
        const errorMsg = edgeError.message || '';
        const isNetworkError = errorMsg.includes('fetch') || 
                              errorMsg.includes('network') ||
                              errorMsg.includes('timeout') ||
                              errorMsg.includes('abort') ||
                              errorMsg.includes('Unable to reach') ||
                              errorMsg.includes('CORS') ||
                              errorMsg.includes('not deployed') ||
                              errorMsg.includes('HTML') ||
                              errorMsg.includes('Invalid response') ||
                              errorMsg.includes('unavailable');
        
        console.log('Login: Edge function error:', errorMsg, 'isNetworkError:', isNetworkError);
        
        if (isNetworkError) {
          console.log('Login: Edge function unavailable, trying direct database login...');
          usedFallback = true;
          
          try {
            responseData = await directDatabaseLogin(cleanMobile, password, roleParam || undefined);
          } catch (dbError: any) {
            console.error('Login: Direct database login also failed:', dbError);
            throw dbError;
          }
        } else {
          throw edgeError;
        }

      } else if (edgeData) {
        if (!edgeData.success) {
          throw new Error(edgeData.error || 'Invalid mobile number or password');
        }
        responseData = edgeData;
      }
      
      if (!responseData || !responseData.success) {
        showAlert('Login Failed', 'Invalid mobile number or password');
        return;
      }
      
      if (usedFallback) {
        console.log('Login: Successfully logged in via direct database (fallback mode)');
      } else {
        console.log('Login: Successfully logged in via edge function');
      }

      const { user: userData, wallet: walletData, merchant: merchantData, branches: branchesData } = responseData;

      console.log('Login: User found:', userData.id, 'Role:', userData.role);

      console.log('Login: Setting user in store...');
      setUser(userData);

      await delay(50);

      let redirectPath = '/member';
      let walletToSave = null;
      
      if (userData.role === 'member' || userData.role === 'admin') {
        if (walletData) {
          if (walletData.user_id === userData.id) {
            console.log('Login: Setting wallet with balance:', walletData.balance, 'for user:', walletData.user_id);
            setWallet(walletData);
            walletToSave = walletData;
          } else {
            console.error('Login: Wallet user_id mismatch! Expected:', userData.id, 'Got:', walletData.user_id);
          }
        } else {
          console.log('Login: No wallet data received - home screen will create one');
        }
        
        if (userData.role === 'member') {
          redirectPath = '/member';
        } else {
          redirectPath = '/admin';
        }
      }

      if (userData.role === 'merchant') {
        if (merchantData) {
          setMerchant(merchantData);
        }
        if (branchesData && branchesData.length > 0) {
          setBranches(branchesData);
        }
        redirectPath = '/merchant';
      }

      try {
        console.log('Login: Saving session with wallet:', walletToSave ? 'yes' : 'no');
        await saveSession(userData, walletToSave, merchantData, branchesData || []);
        console.log('Login: Session saved successfully');
      } catch (sessionError) {
        console.warn('Login: Session save warning:', sessionError);
      }

      console.log('Login: Waiting before navigation...');
      await delay(300);

      console.log('Login: Navigating to', redirectPath);
      router.replace(redirectPath as any);

    } catch (error: any) {
      console.error('Login: Error:', error?.message || error);
      
      const errorMsg = error?.message || '';
      
      if (error?.name === 'AbortError' || errorMsg.includes('abort') || errorMsg.includes('timeout')) {
        showAlert('Connection Timeout', 'The server is taking too long to respond. Please try again.');
      } else if (errorMsg.includes('fetch') || errorMsg.includes('network') || errorMsg.includes('Unable to reach')) {
        showAlert('Network Error', 'Unable to connect to the server. Please check your internet connection and try again.');
      } else if (errorMsg.includes('Invalid mobile') || errorMsg.includes('Invalid credentials') || errorMsg.includes('password')) {
        showAlert('Login Failed', 'Invalid mobile number or password. Please try again.');
      } else if (errorMsg.includes('suspended') || errorMsg.includes('banned')) {
        showAlert('Account Suspended', errorMsg);
      } else if (errorMsg.includes('pending')) {
        showAlert('Account Pending', errorMsg);
      } else if (errorMsg.includes('Server authentication required')) {
        showAlert('Setup Required', 'Edge functions are not deployed. Please deploy the user-login edge function or use plain text passwords for testing.');
      } else {
        showAlert('Login Error', errorMsg || 'An error occurred during login. Please try again.');
      }
    } finally {
      setLoading(false);
      isSubmittingRef.current = false;
    }
  };

  const fillTestAccount = (mobile: string, pass: string) => {
    setMobileNumber(mobile);
    setPassword(pass);
  };

  const Container = Platform.OS === 'web' ? View : KeyboardAvoidingView;
  const containerProps = Platform.OS === 'web' ? {} : { behavior: 'padding' as const };

  return (
    <Container
      style={styles.container}
      {...containerProps}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          isWeb && styles.scrollContentWeb,
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[
          styles.formWrapper,
          isWeb && styles.formWrapperWeb,
          isLargeScreen && styles.formWrapperLarge,
        ]}>
          {/* Configuration Warning Banner */}
          {showConfigWarning && (
            <View style={styles.warningBanner}>
              <Ionicons name="warning" size={20} color="#FFA500" />
              <View style={styles.warningTextContainer}>
                <Text style={styles.warningTitle}>Configuration Required</Text>
                <Text style={styles.warningText}>
                  Supabase API keys are not configured. Please update app/lib/supabase.ts with your real API keys from the Supabase Dashboard.
                </Text>
              </View>
            </View>
          )}

          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
          >
            <Ionicons name="arrow-back" size={24} color={COLORS.text} />
          </TouchableOpacity>

          <View style={styles.header}>
            <Text style={styles.logo}>NOCAP</Text>
            <Text style={styles.title}>Welcome Back</Text>
            <Text style={styles.subtitle}>
              {roleParam === 'admin'
                ? 'Sign in to access the admin panel'
                : 'Sign in to continue to your account'}
            </Text>
          </View>

          <View style={styles.form}>
            <Input
              label="Mobile Number"
              placeholder="e.g., 0123456789"
              value={mobileNumber}
              onChangeText={setMobileNumber}
              keyboardType="phone-pad"
              icon="call"
              error={errors.mobile}
            />

            <Input
              label="Password"
              placeholder="Enter your password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              icon="lock-closed"
              error={errors.password}
            />

            <TouchableOpacity 
              style={styles.forgotPassword}
              onPress={() => router.push('/auth/forgot-password')}
            >
              <Text style={styles.forgotPasswordText}>Forgot Password?</Text>
            </TouchableOpacity>

            <Button
              title={loading ? "Signing In..." : "Sign In"}
              onPress={handleLogin}
              loading={loading}
              disabled={loading}
              fullWidth
              style={styles.loginButton}
            />
          </View>

          {!roleParam && (
            <View style={styles.footer}>
              <Text style={styles.footerText}>Don't have an account?</Text>
              <TouchableOpacity onPress={() => router.push('/auth/register')}>
                <Text style={styles.signUpText}>Sign Up</Text>
              </TouchableOpacity>
            </View>
          )}

          {!roleParam && (
            <View style={styles.merchantSection}>
              <View style={styles.divider}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>OR</Text>
                <View style={styles.dividerLine} />
              </View>
              <TouchableOpacity
                style={styles.merchantButton}
                onPress={() => router.push('/auth/merchant-register')}
              >
                <Ionicons name="storefront" size={20} color={COLORS.secondary} />
                <Text style={styles.merchantButtonText}>
                  Register as Merchant
                </Text>
              </TouchableOpacity>
            </View>
          )}
          
          {/* Test accounts section for development */}
          <View style={styles.testSection}>
            <Text style={styles.testSectionTitle}>Test Accounts (Dev Only)</Text>
            <View style={styles.testAccountsGrid}>
              <TouchableOpacity 
                style={styles.testAccountButton}
                onPress={() => fillTestAccount('0123456789', '123456')}
              >
                <Ionicons name="shield" size={16} color="#F59E0B" />
                <Text style={styles.testAccountText}>Admin</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.testAccountButton}
                onPress={() => fillTestAccount('0111111111', '111111')}
              >
                <Ionicons name="person" size={16} color="#3B82F6" />
                <Text style={styles.testAccountText}>Member</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.testAccountButton}
                onPress={() => fillTestAccount('0133333333', '333333')}
              >
                <Ionicons name="storefront" size={16} color="#F5C518" />
                <Text style={styles.testAccountText}>Merchant</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </ScrollView>
    </Container>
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
  scrollContentWeb: {
    alignItems: 'center',
    paddingTop: 40,
    paddingBottom: 60,
  },
  formWrapper: {
    width: '100%',
  },
  formWrapperWeb: {
    maxWidth: 480,
    width: '100%',
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.xl,
    padding: SPACING.xl,
    ...(Platform.OS === 'web' ? {
      boxShadow: '0 4px 24px rgba(0,0,0,0.08)',
    } as any : {}),
  },
  formWrapperLarge: {
    padding: 40,
  },
  warningBanner: {
    flexDirection: 'row',
    backgroundColor: '#FFA50020',
    borderWidth: 1,
    borderColor: '#FFA500',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
    alignItems: 'flex-start',
  },
  warningTextContainer: {
    flex: 1,
    marginLeft: SPACING.sm,
  },
  warningTitle: {
    color: '#FFA500',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
  },
  warningText: {
    color: '#FFA500',
    fontSize: 12,
    lineHeight: 18,
  },
  backButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    marginBottom: SPACING.lg,
  },
  header: {
    marginBottom: SPACING.xl,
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
    fontSize: 32,
    fontWeight: '700',
    marginBottom: SPACING.sm,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 16,
    lineHeight: 24,
  },
  form: {
    marginBottom: SPACING.xl,
  },
  forgotPassword: {
    alignSelf: 'flex-end',
    marginBottom: SPACING.lg,
  },
  forgotPasswordText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '500',
  },
  loginButton: {
    marginTop: SPACING.sm,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.xl,
  },
  footerText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  signUpText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  merchantSection: {
    marginTop: SPACING.md,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.border,
  },
  dividerText: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginHorizontal: SPACING.md,
  },
  merchantButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.card,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.secondary + '50',
  },
  merchantButtonText: {
    color: COLORS.secondary,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  testSection: {
    marginTop: SPACING.xl,
    padding: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  testSectionTitle: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
    marginBottom: SPACING.sm,
    fontWeight: '600',
  },
  testAccountsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  testAccountButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.sm,
  },
  testAccountText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginLeft: SPACING.xs,
    fontWeight: '500',
  },
});
