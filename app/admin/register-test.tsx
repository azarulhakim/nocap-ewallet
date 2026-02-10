import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, MAX_REFERRALS, generateReferralCode } from '../lib/constants';
import {
  supabase,
  supabaseAdmin,
  supabaseUrl,
  invokeEdgeFunction,
  testEdgeFunction,
  isUsingPlaceholderKeys,
  getConfigStatus,
} from '../lib/supabase';

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

interface TestStep {
  id: string;
  name: string;
  description: string;
  status: 'idle' | 'running' | 'success' | 'error' | 'warning' | 'skipped';
  message: string;
  details?: any;
  duration?: number;
}

const initialSteps: TestStep[] = [
  {
    id: 'config',
    name: 'API Configuration',
    description: 'Verify Supabase API keys are valid',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'validate_inputs',
    name: 'Validate Form Inputs',
    description: 'Test mobile, name, password, MyKAD validation',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'check_duplicate',
    name: 'Check Duplicate Mobile',
    description: 'Verify mobile number is not already registered',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'validate_referral',
    name: 'Validate Referral Code',
    description: 'Check referral code exists and has capacity',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'edge_health',
    name: 'Edge Function Health',
    description: 'Check if user-login edge function is deployed',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'edge_register',
    name: 'Edge Function Register',
    description: 'Attempt registration via edge function',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'verify_user',
    name: 'Verify User Created',
    description: 'Check user exists in database with correct data',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'verify_wallet',
    name: 'Verify Wallet Created',
    description: 'Check wallet was auto-created for new user',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'verify_referral',
    name: 'Verify Referral Code',
    description: 'Check new user has a unique referral code',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'test_login',
    name: 'Test Login with New Account',
    description: 'Verify the new account can log in with bcrypt password',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'cleanup',
    name: 'Cleanup Test Data',
    description: 'Remove test user and wallet from database',
    status: 'idle',
    message: 'Not started',
  },
];

export default function RegisterTestScreen() {
  const router = useRouter();
  const [steps, setSteps] = useState<TestStep[]>(initialSteps);
  const [isRunning, setIsRunning] = useState(false);
  const [overallResult, setOverallResult] = useState<'idle' | 'success' | 'partial' | 'failed'>('idle');
  const [expandedStep, setExpandedStep] = useState<string | null>(null);
  const abortRef = useRef(false);

  // Test form data
  const [testMobile, setTestMobile] = useState('0198765432');
  const [testName, setTestName] = useState('Test Registration User');
  const [testPassword, setTestPassword] = useState('testpass123');
  const [testMykad, setTestMykad] = useState('900101010001');
  const [testReferralCode, setTestReferralCode] = useState('AHMAD001');
  const [autoCleanup, setAutoCleanup] = useState(true);

  // Track created user for cleanup
  const createdUserRef = useRef<{ userId: string; walletId: string | null } | null>(null);

  const updateStep = (id: string, updates: Partial<TestStep>) => {
    setSteps(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
  };

  const resetTests = () => {
    setSteps(initialSteps);
    setOverallResult('idle');
    createdUserRef.current = null;
    abortRef.current = false;
  };

  const updateRemainingAsSkipped = (fromId: string) => {
    let found = false;
    setSteps(prev => prev.map(s => {
      if (s.id === fromId) found = true;
      if (found && s.status === 'idle') {
        return { ...s, status: 'skipped', message: 'Skipped due to previous failure' };
      }
      return s;
    }));
  };

  const runAllTests = async () => {
    if (isRunning) return;
    setIsRunning(true);
    resetTests();

    let passCount = 0;
    let failCount = 0;
    let warnCount = 0;

    const track = (result: 'success' | 'warning' | 'error') => {
      if (result === 'error') failCount++;
      else if (result === 'warning') warnCount++;
      else passCount++;
    };

    // Step 1: Config
    track(await testConfig());
    if (abortRef.current) { setIsRunning(false); return; }

    // Step 2: Validate inputs
    track(await testValidateInputs());
    if (abortRef.current) { setIsRunning(false); return; }

    // Step 3: Check duplicate
    const dupResult = await testCheckDuplicate();
    track(dupResult);
    if (abortRef.current || dupResult === 'error') {
      updateRemainingAsSkipped('validate_referral');
      setOverallResult('failed');
      setIsRunning(false);
      return;
    }

    // Step 4: Validate referral
    const refResult = await testValidateReferral();
    track(refResult);

    // Step 5: Edge function health
    track(await testEdgeFunctionHealth());

    // Step 6: Edge function register
    const regResult = await testEdgeFunctionRegister();
    track(regResult);
    if (regResult === 'error') {
      updateRemainingAsSkipped('verify_user');
      setOverallResult('failed');
      setIsRunning(false);
      return;
    }

    // Step 7: Verify user
    track(await testVerifyUser());

    // Step 8: Verify wallet
    track(await testVerifyWallet());

    // Step 9: Verify referral code
    track(await testVerifyReferralCode());

    // Step 10: Test login
    track(await testLoginWithNewAccount());

    // Step 11: Cleanup
    if (autoCleanup) {
      track(await testCleanup());
    } else {
      updateStep('cleanup', { status: 'skipped', message: 'Auto-cleanup disabled' });
    }

    // Overall result
    if (failCount === 0 && warnCount === 0) {
      setOverallResult('success');
    } else if (failCount === 0) {
      setOverallResult('partial');
    } else {
      setOverallResult('failed');
    }

    setIsRunning(false);
  };

  // ========== Test Steps ==========

  const testConfig = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('config', { status: 'running', message: 'Checking API configuration...' });
    const start = Date.now();
    try {
      const usingPlaceholders = isUsingPlaceholderKeys();
      if (usingPlaceholders) {
        updateStep('config', { status: 'error', message: 'API keys are placeholders', duration: Date.now() - start });
        return 'error';
      }
      updateStep('config', {
        status: 'success',
        message: 'API keys are valid JWT tokens',
        details: { supabaseUrl, configValid: getConfigStatus().valid },
        duration: Date.now() - start,
      });
      return 'success';
    } catch (e: any) {
      updateStep('config', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testValidateInputs = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('validate_inputs', { status: 'running', message: 'Validating form inputs...' });
    const start = Date.now();
    const validations: { field: string; valid: boolean; message: string }[] = [];

    // Mobile
    const mobileClean = testMobile.replace(/\s/g, '');
    const mobileValid = /^0\d{9,10}$/.test(mobileClean);
    validations.push({ field: 'mobile', valid: mobileValid, message: mobileValid ? `Valid: ${mobileClean}` : `Invalid format: ${mobileClean}` });

    // Name
    const nameValid = testName.trim().length >= 3;
    validations.push({ field: 'name', valid: nameValid, message: nameValid ? `Valid: ${testName.trim()}` : 'Name too short (min 3 chars)' });

    // Password
    const pwValid = testPassword.length >= 6;
    validations.push({ field: 'password', valid: pwValid, message: pwValid ? `Valid: ${testPassword.length} chars` : 'Password too short (min 6 chars)' });

    // MyKAD
    const mykadClean = testMykad.replace(/-/g, '');
    const mykadValid = /^\d{12}$/.test(mykadClean);
    validations.push({ field: 'mykad', valid: mykadValid, message: mykadValid ? `Valid: ${mykadClean}` : `Invalid format: ${mykadClean}` });

    // Referral code
    const refValid = testReferralCode.trim().length > 0;
    validations.push({ field: 'referral', valid: refValid, message: refValid ? `Provided: ${testReferralCode}` : 'Referral code is empty' });

    const allValid = validations.every(v => v.valid);
    const duration = Date.now() - start;

    updateStep('validate_inputs', {
      status: allValid ? 'success' : 'error',
      message: allValid ? 'All inputs valid' : `${validations.filter(v => !v.valid).length} validation error(s)`,
      details: { validations },
      duration,
    });

    return allValid ? 'success' : 'error';
  };

  const testCheckDuplicate = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('check_duplicate', { status: 'running', message: 'Checking for duplicate mobile...' });
    const start = Date.now();
    try {
      const { data, error } = await supabaseAdmin
        .from('users')
        .select('id, full_name, role')
        .eq('mobile_number', testMobile.replace(/\s/g, ''))
        .maybeSingle();

      const duration = Date.now() - start;

      if (error) {
        updateStep('check_duplicate', { status: 'error', message: `DB error: ${error.message}`, details: error, duration });
        return 'error';
      }

      if (data) {
        updateStep('check_duplicate', {
          status: 'error',
          message: `Mobile already registered: ${data.full_name} (${data.role})`,
          details: { existingUser: data, suggestion: 'Use a different test mobile number' },
          duration,
        });
        return 'error';
      }

      updateStep('check_duplicate', {
        status: 'success',
        message: `Mobile ${testMobile} is available`,
        details: { mobile: testMobile, available: true },
        duration,
      });
      return 'success';
    } catch (e: any) {
      updateStep('check_duplicate', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testValidateReferral = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('validate_referral', { status: 'running', message: 'Validating referral code...' });
    const start = Date.now();
    try {
      const { data, error } = await supabaseAdmin
        .from('users')
        .select('id, full_name, referral_count')
        .eq('referral_code', testReferralCode.toUpperCase().trim())
        .maybeSingle();

      const duration = Date.now() - start;

      if (error) {
        updateStep('validate_referral', { status: 'error', message: `DB error: ${error.message}`, duration });
        return 'error';
      }

      if (!data) {
        updateStep('validate_referral', {
          status: 'error',
          message: `Referral code "${testReferralCode}" not found`,
          details: { suggestion: 'Use AHMAD001, SITI0001, or ADMIN001 for test accounts' },
          duration,
        });
        return 'error';
      }

      const hasCapacity = (data.referral_count || 0) < MAX_REFERRALS;

      updateStep('validate_referral', {
        status: hasCapacity ? 'success' : 'error',
        message: hasCapacity
          ? `Valid: ${data.full_name} (${data.referral_count || 0}/${MAX_REFERRALS} referrals)`
          : `Referral code at max capacity (${data.referral_count}/${MAX_REFERRALS})`,
        details: {
          referrerId: data.id,
          referrerName: data.full_name,
          currentCount: data.referral_count || 0,
          maxReferrals: MAX_REFERRALS,
          hasCapacity,
        },
        duration,
      });
      return hasCapacity ? 'success' : 'error';
    } catch (e: any) {
      updateStep('validate_referral', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testEdgeFunctionHealth = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('edge_health', { status: 'running', message: 'Checking edge function...' });
    const start = Date.now();
    try {
      const result = await testEdgeFunction('user-login');
      const duration = Date.now() - start;

      if (result.success) {
        updateStep('edge_health', {
          status: 'success',
          message: `Edge function reachable (${result.latency}ms)`,
          details: { latency: result.latency, status: result.details?.status },
          duration,
        });
        return 'success';
      } else {
        updateStep('edge_health', {
          status: 'warning',
          message: `Edge function issue: ${result.message}`,
          details: result.details,
          duration,
        });
        return 'warning';
      }
    } catch (e: any) {
      updateStep('edge_health', { status: 'warning', message: e.message, duration: Date.now() - start });
      return 'warning';
    }
  };

  const testEdgeFunctionRegister = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('edge_register', { status: 'running', message: 'Registering via edge function...' });
    const start = Date.now();
    try {
      const { data, error } = await invokeEdgeFunction('user-login', {
        action: 'register',
        mobile_number: testMobile.replace(/\s/g, ''),
        password: testPassword,
        full_name: testName.trim(),
        email: null,
        role: 'member',
        referral_code: testReferralCode.toUpperCase().trim(),
        mykad_number: testMykad.replace(/-/g, ''),
      }, { timeoutMs: 20000, retries: 1 });

      const duration = Date.now() - start;

      if (error) {
        updateStep('edge_register', {
          status: 'error',
          message: `Registration failed: ${error.message}`,
          details: { errorMessage: error.message },
          duration,
        });
        return 'error';
      }

      if (data?.success) {
        createdUserRef.current = {
          userId: data.user?.id,
          walletId: data.wallet?.id || null,
        };

        updateStep('edge_register', {
          status: 'success',
          message: `User created: ${data.user?.full_name}`,
          details: {
            userId: data.user?.id,
            role: data.user?.role,
            referralCode: data.user?.referral_code,
            hasWallet: !!data.wallet,
            walletBalance: data.wallet?.balance,
            passwordType: data.passwordType,
          },
          duration,
        });
        return 'success';
      } else {
        updateStep('edge_register', {
          status: 'error',
          message: data?.error || 'Registration returned success=false',
          details: data,
          duration,
        });
        return 'error';
      }
    } catch (e: any) {
      updateStep('edge_register', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testVerifyUser = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('verify_user', { status: 'running', message: 'Verifying user in database...' });
    const start = Date.now();
    try {
      const userId = createdUserRef.current?.userId;
      if (!userId) {
        updateStep('verify_user', { status: 'skipped', message: 'No user ID from registration', duration: Date.now() - start });
        return 'warning';
      }

      const { data, error } = await supabaseAdmin
        .from('users')
        .select('id, mobile_number, full_name, email, role, status, password_hash, mykad_number, referral_code, referred_by')
        .eq('id', userId)
        .single();

      const duration = Date.now() - start;

      if (error || !data) {
        updateStep('verify_user', { status: 'error', message: `User not found: ${error?.message || 'No data'}`, duration });
        return 'error';
      }

      const checks = [
        { field: 'mobile', expected: testMobile.replace(/\s/g, ''), actual: data.mobile_number, match: data.mobile_number === testMobile.replace(/\s/g, '') },
        { field: 'name', expected: testName.trim(), actual: data.full_name, match: data.full_name === testName.trim() },
        { field: 'role', expected: 'member', actual: data.role, match: data.role === 'member' },
        { field: 'status', expected: 'active', actual: data.status, match: data.status === 'active' },
        { field: 'password_type', expected: 'bcrypt', actual: data.password_hash?.startsWith('$2') ? 'bcrypt' : 'plain', match: data.password_hash?.startsWith('$2') },
        { field: 'mykad', expected: testMykad.replace(/-/g, ''), actual: data.mykad_number, match: data.mykad_number === testMykad.replace(/-/g, '') },
        { field: 'has_referral_code', expected: true, actual: !!data.referral_code, match: !!data.referral_code },
        { field: 'has_referred_by', expected: true, actual: !!data.referred_by, match: !!data.referred_by },
      ];

      const allMatch = checks.every(c => c.match);

      updateStep('verify_user', {
        status: allMatch ? 'success' : 'warning',
        message: allMatch ? 'All user fields verified' : `${checks.filter(c => !c.match).length} field(s) mismatch`,
        details: { checks, userId: data.id, referralCode: data.referral_code },
        duration,
      });
      return allMatch ? 'success' : 'warning';
    } catch (e: any) {
      updateStep('verify_user', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testVerifyWallet = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('verify_wallet', { status: 'running', message: 'Verifying wallet...' });
    const start = Date.now();
    try {
      const userId = createdUserRef.current?.userId;
      if (!userId) {
        updateStep('verify_wallet', { status: 'skipped', message: 'No user ID', duration: Date.now() - start });
        return 'warning';
      }

      const { data, error } = await supabaseAdmin
        .from('wallets')
        .select('*')
        .eq('user_id', userId)
        .single();

      const duration = Date.now() - start;

      if (error || !data) {
        updateStep('verify_wallet', {
          status: 'error',
          message: `Wallet not found: ${error?.message || 'No data'}`,
          details: { userId, suggestion: 'Wallet should be auto-created during registration' },
          duration,
        });
        return 'error';
      }

      const ownershipMatch = data.user_id === userId;
      const zeroBalance = parseFloat(data.balance) === 0;

      updateStep('verify_wallet', {
        status: ownershipMatch && zeroBalance ? 'success' : 'warning',
        message: ownershipMatch && zeroBalance
          ? `Wallet verified: RM ${parseFloat(data.balance).toFixed(2)}`
          : ownershipMatch ? 'Wallet found but non-zero balance' : 'Wallet user_id mismatch!',
        details: {
          walletId: data.id,
          userId: data.user_id,
          expectedUserId: userId,
          ownershipMatch,
          balance: data.balance,
          zeroBalance,
        },
        duration,
      });
      return ownershipMatch ? 'success' : 'error';
    } catch (e: any) {
      updateStep('verify_wallet', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testVerifyReferralCode = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('verify_referral', { status: 'running', message: 'Verifying referral code...' });
    const start = Date.now();
    try {
      const userId = createdUserRef.current?.userId;
      if (!userId) {
        updateStep('verify_referral', { status: 'skipped', message: 'No user ID', duration: Date.now() - start });
        return 'warning';
      }

      const { data, error } = await supabaseAdmin
        .from('users')
        .select('referral_code, referred_by')
        .eq('id', userId)
        .single();

      const duration = Date.now() - start;

      if (error || !data) {
        updateStep('verify_referral', { status: 'error', message: 'Could not fetch user', duration });
        return 'error';
      }

      const hasCode = !!data.referral_code && data.referral_code.length >= 6;
      const isUnique = data.referral_code !== testReferralCode;

      // Check uniqueness
      const { data: dupes } = await supabaseAdmin
        .from('users')
        .select('id')
        .eq('referral_code', data.referral_code);

      const uniqueInDb = (dupes?.length || 0) === 1;

      updateStep('verify_referral', {
        status: hasCode && isUnique && uniqueInDb ? 'success' : 'warning',
        message: hasCode
          ? `Referral code: ${data.referral_code} (${uniqueInDb ? 'unique' : 'DUPLICATE!'})`
          : 'No referral code generated',
        details: {
          referralCode: data.referral_code,
          codeLength: data.referral_code?.length,
          isUnique,
          uniqueInDb,
          referredBy: data.referred_by,
        },
        duration,
      });
      return hasCode && uniqueInDb ? 'success' : 'warning';
    } catch (e: any) {
      updateStep('verify_referral', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testLoginWithNewAccount = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('test_login', { status: 'running', message: 'Testing login with new account...' });
    const start = Date.now();
    try {
      const { data, error } = await invokeEdgeFunction('user-login', {
        mobile_number: testMobile.replace(/\s/g, ''),
        password: testPassword,
      }, { timeoutMs: 15000, retries: 1 });

      const duration = Date.now() - start;

      if (error) {
        updateStep('test_login', {
          status: 'error',
          message: `Login failed: ${error.message}`,
          details: { errorMessage: error.message },
          duration,
        });
        return 'error';
      }

      if (data?.success) {
        const passwordType = data.passwordType;
        const userIdMatch = data.user?.id === createdUserRef.current?.userId;

        updateStep('test_login', {
          status: userIdMatch ? 'success' : 'warning',
          message: userIdMatch
            ? `Login successful (${passwordType} password)`
            : 'Login succeeded but user ID mismatch',
          details: {
            userId: data.user?.id,
            expectedUserId: createdUserRef.current?.userId,
            userIdMatch,
            passwordType,
            role: data.user?.role,
            hasWallet: !!data.wallet,
            walletBalance: data.wallet?.balance,
          },
          duration,
        });
        return userIdMatch ? 'success' : 'warning';
      } else {
        updateStep('test_login', {
          status: 'error',
          message: data?.error || 'Login returned success=false',
          details: data,
          duration,
        });
        return 'error';
      }
    } catch (e: any) {
      updateStep('test_login', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testCleanup = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('cleanup', { status: 'running', message: 'Cleaning up test data...' });
    const start = Date.now();
    try {
      const userId = createdUserRef.current?.userId;
      if (!userId) {
        updateStep('cleanup', { status: 'skipped', message: 'No test user to clean up', duration: Date.now() - start });
        return 'success';
      }

      // Delete wallet first (foreign key)
      const { error: walletError } = await supabaseAdmin
        .from('wallets')
        .delete()
        .eq('user_id', userId);

      if (walletError) {
        console.warn('Wallet cleanup warning:', walletError);
      }

      // Delete user
      const { error: userError } = await supabaseAdmin
        .from('users')
        .delete()
        .eq('id', userId);

      const duration = Date.now() - start;

      if (userError) {
        updateStep('cleanup', {
          status: 'warning',
          message: `Cleanup partial: ${userError.message}`,
          details: { walletDeleted: !walletError, userDeleted: false, error: userError.message },
          duration,
        });
        return 'warning';
      }

      createdUserRef.current = null;

      updateStep('cleanup', {
        status: 'success',
        message: 'Test data cleaned up successfully',
        details: { walletDeleted: true, userDeleted: true },
        duration,
      });
      return 'success';
    } catch (e: any) {
      updateStep('cleanup', { status: 'warning', message: e.message, duration: Date.now() - start });
      return 'warning';
    }
  };

  // Manual cleanup button
  const handleManualCleanup = async () => {
    if (!createdUserRef.current?.userId) return;
    await testCleanup();
  };

  // ========== UI Helpers ==========

  const getStatusColor = (status: TestStep['status']) => {
    switch (status) {
      case 'success': return COLORS.success;
      case 'error': return COLORS.error;
      case 'warning': return COLORS.warning;
      case 'running': return COLORS.info;
      case 'skipped': return COLORS.textMuted;
      default: return COLORS.textMuted;
    }
  };

  const getStatusIcon = (status: TestStep['status']): keyof typeof Ionicons.glyphMap => {
    switch (status) {
      case 'success': return 'checkmark-circle';
      case 'error': return 'close-circle';
      case 'warning': return 'warning';
      case 'running': return 'sync';
      case 'skipped': return 'remove-circle';
      default: return 'ellipsis-horizontal-circle';
    }
  };

  const passCount = steps.filter(s => s.status === 'success').length;
  const failCount = steps.filter(s => s.status === 'error').length;
  const warnCount = steps.filter(s => s.status === 'warning').length;
  const totalRun = steps.filter(s => s.status !== 'idle').length;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.secondary} />
        </TouchableOpacity>
        <Text style={styles.title}>Registration Test</Text>
        <Text style={styles.subtitle}>
          End-to-end testing of the member registration flow
        </Text>
      </View>

      {/* Test Form Data */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Test Registration Data</Text>

        <View style={styles.inputRow}>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Mobile Number</Text>
            <TextInput
              style={styles.input}
              value={testMobile}
              onChangeText={setTestMobile}
              placeholder="0198765432"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="phone-pad"
              editable={!isRunning}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Password</Text>
            <TextInput
              style={styles.input}
              value={testPassword}
              onChangeText={setTestPassword}
              placeholder="testpass123"
              placeholderTextColor={COLORS.textMuted}
              editable={!isRunning}
            />
          </View>
        </View>

        <View style={styles.inputRow}>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Full Name</Text>
            <TextInput
              style={styles.input}
              value={testName}
              onChangeText={setTestName}
              placeholder="Test User"
              placeholderTextColor={COLORS.textMuted}
              editable={!isRunning}
            />
          </View>
        </View>

        <View style={styles.inputRow}>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>MyKAD Number</Text>
            <TextInput
              style={styles.input}
              value={testMykad}
              onChangeText={setTestMykad}
              placeholder="900101010001"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="numeric"
              editable={!isRunning}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Referral Code</Text>
            <TextInput
              style={styles.input}
              value={testReferralCode}
              onChangeText={t => setTestReferralCode(t.toUpperCase())}
              placeholder="AHMAD001"
              placeholderTextColor={COLORS.textMuted}
              autoCapitalize="characters"
              editable={!isRunning}
            />
          </View>
        </View>

        {/* Quick fill referral codes */}
        <View style={styles.quickFillRow}>
          <Text style={styles.quickFillLabel}>Referral codes:</Text>
          {['AHMAD001', 'SITI0001', 'ADMIN001'].map(code => (
            <TouchableOpacity
              key={code}
              style={[styles.quickFillButton, testReferralCode === code && styles.quickFillActive]}
              onPress={() => setTestReferralCode(code)}
              disabled={isRunning}
            >
              <Text style={[styles.quickFillText, testReferralCode === code && styles.quickFillTextActive]}>{code}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Auto cleanup toggle */}
        <TouchableOpacity
          style={styles.toggleRow}
          onPress={() => setAutoCleanup(!autoCleanup)}
          disabled={isRunning}
        >
          <Ionicons
            name={autoCleanup ? 'checkbox' : 'square-outline'}
            size={22}
            color={autoCleanup ? COLORS.secondary : COLORS.textMuted}
          />
          <Text style={styles.toggleText}>Auto-cleanup test data after tests</Text>
        </TouchableOpacity>
      </View>

      {/* Run Button */}
      <TouchableOpacity
        style={[styles.runButton, isRunning && styles.runButtonDisabled]}
        onPress={runAllTests}
        disabled={isRunning}
      >
        {isRunning ? (
          <View style={styles.runButtonContent}>
            <ActivityIndicator color={COLORS.primary} size="small" />
            <Text style={[styles.runButtonText, { marginLeft: 8 }]}>Running {totalRun}/{steps.length} Tests...</Text>
          </View>
        ) : (
          <View style={styles.runButtonContent}>
            <Ionicons name="play-circle" size={22} color={COLORS.primary} />
            <Text style={[styles.runButtonText, { marginLeft: 8 }]}>Run All Registration Tests</Text>
          </View>
        )}
      </TouchableOpacity>

      {/* Overall Result Banner */}
      {overallResult !== 'idle' && (
        <View style={[
          styles.overallBanner,
          overallResult === 'success' && styles.overallSuccess,
          overallResult === 'partial' && styles.overallPartial,
          overallResult === 'failed' && styles.overallFailed,
        ]}>
          <Ionicons
            name={overallResult === 'success' ? 'checkmark-circle' : overallResult === 'partial' ? 'warning' : 'close-circle'}
            size={24}
            color={overallResult === 'success' ? COLORS.success : overallResult === 'partial' ? COLORS.warning : COLORS.error}
          />
          <View style={styles.overallTextContainer}>
            <Text style={[
              styles.overallTitle,
              { color: overallResult === 'success' ? COLORS.success : overallResult === 'partial' ? COLORS.warning : COLORS.error }
            ]}>
              {overallResult === 'success' ? 'ALL TESTS PASSED' :
               overallResult === 'partial' ? 'TESTS PASSED WITH WARNINGS' :
               'SOME TESTS FAILED'}
            </Text>
            <Text style={styles.overallSubtitle}>
              {passCount} passed, {failCount} failed, {warnCount} warnings
            </Text>
          </View>
        </View>
      )}

      {/* Test Steps */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>
          Test Steps {totalRun > 0 ? `(${passCount}/${totalRun} passed)` : ''}
        </Text>

        {steps.map((step, index) => (
          <TouchableOpacity
            key={step.id}
            style={[styles.stepItem, index === steps.length - 1 && { borderBottomWidth: 0 }]}
            onPress={() => setExpandedStep(expandedStep === step.id ? null : step.id)}
            activeOpacity={0.7}
          >
            <View style={styles.stepHeader}>
              <View style={styles.stepNumberContainer}>
                <Text style={styles.stepNumber}>{index + 1}</Text>
              </View>

              <View style={styles.stepInfo}>
                <Text style={styles.stepName}>{step.name}</Text>
                <Text style={styles.stepDescription}>{step.description}</Text>
                <View style={styles.stepStatusRow}>
                  {step.status === 'running' ? (
                    <ActivityIndicator size="small" color={COLORS.info} />
                  ) : (
                    <Ionicons
                      name={getStatusIcon(step.status)}
                      size={16}
                      color={getStatusColor(step.status)}
                    />
                  )}
                  <Text style={[styles.stepMessage, { color: getStatusColor(step.status) }]}>
                    {step.message}
                  </Text>
                </View>
              </View>

              {step.duration !== undefined && (
                <Text style={styles.stepDuration}>{step.duration}ms</Text>
              )}

              {step.details && (
                <Ionicons
                  name={expandedStep === step.id ? 'chevron-up' : 'chevron-down'}
                  size={16}
                  color={COLORS.textMuted}
                />
              )}
            </View>

            {expandedStep === step.id && step.details && (
              <View style={styles.detailsBox}>
                <Text style={styles.detailsText}>
                  {JSON.stringify(step.details, null, 2)}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        ))}
      </View>

      {/* Manual Cleanup */}
      {createdUserRef.current && !autoCleanup && (
        <TouchableOpacity style={styles.cleanupButton} onPress={handleManualCleanup}>
          <Ionicons name="trash" size={18} color={COLORS.error} />
          <Text style={styles.cleanupButtonText}>Clean Up Test User</Text>
        </TouchableOpacity>
      )}

      {/* Registration Flow Diagram */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Registration Flow</Text>
        <View style={styles.flowDiagram}>
          {[
            { icon: 'create', label: 'User fills form (mobile, name, password, MyKAD)', color: COLORS.info },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'checkmark-done', label: 'Validate inputs + check duplicate mobile', color: COLORS.primary },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'gift', label: 'Validate referral code', color: COLORS.accent },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'cloud', label: 'Edge function: hash password + create user', color: COLORS.secondary },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'wallet', label: 'Auto-create wallet (RM 0.00)', color: COLORS.warning },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'key', label: 'Generate unique referral code', color: COLORS.info },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'home', label: 'Navigate to member dashboard', color: COLORS.success },
          ].map((item, i) => (
            <View key={i} style={styles.flowItem}>
              <Ionicons name={item.icon as any} size={item.icon === 'arrow-down' ? 16 : 20} color={item.color} />
              {item.label ? <Text style={[styles.flowLabel, { color: item.color }]}>{item.label}</Text> : null}
            </View>
          ))}
        </View>
      </View>

      {/* Tips */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Troubleshooting</Text>
        <View style={styles.tipItem}>
          <Ionicons name="information-circle" size={16} color={COLORS.info} />
          <Text style={styles.tipText}>
            If "Check Duplicate Mobile" fails, the test mobile number is already registered. Change it or clean up the existing user.
          </Text>
        </View>
        <View style={styles.tipItem}>
          <Ionicons name="information-circle" size={16} color={COLORS.info} />
          <Text style={styles.tipText}>
            The edge function hashes passwords with bcrypt. The "Test Login" step verifies bcrypt verification works correctly.
          </Text>
        </View>
        <View style={styles.tipItem}>
          <Ionicons name="information-circle" size={16} color={COLORS.info} />
          <Text style={styles.tipText}>
            Valid referral codes from sample data: AHMAD001, SITI0001, ADMIN001, KEDAI001, MART0001.
          </Text>
        </View>
      </View>

      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    padding: SPACING.lg,
    paddingTop: 60,
    paddingBottom: 40,
  },
  header: {
    marginBottom: SPACING.xl,
  },
  backButton: {
    marginBottom: SPACING.md,
    width: 40,
    height: 40,
    justifyContent: 'center',
  },
  title: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
  },
  section: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  inputRow: {
    flexDirection: 'row',
    gap: SPACING.md,
    marginBottom: SPACING.sm,
  },
  inputGroup: {
    flex: 1,
  },
  inputLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: SPACING.xs,
    fontWeight: '500',
  },
  input: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  quickFillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  quickFillLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  quickFillButton: {
    paddingVertical: 4,
    paddingHorizontal: SPACING.sm,
    borderRadius: BORDER_RADIUS.sm,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  quickFillActive: {
    backgroundColor: COLORS.secondary + '15',
    borderColor: COLORS.secondary,
  },
  quickFillText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontWeight: '500',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  quickFillTextActive: {
    color: COLORS.secondary,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.md,
    gap: SPACING.sm,
  },
  toggleText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  runButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  runButtonDisabled: {
    opacity: 0.7,
  },
  runButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  runButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '700',
  },
  overallBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.lg,
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.lg,
  },
  overallSuccess: {
    backgroundColor: COLORS.success + '15',
    borderWidth: 1,
    borderColor: COLORS.success + '40',
  },
  overallPartial: {
    backgroundColor: COLORS.warning + '15',
    borderWidth: 1,
    borderColor: COLORS.warning + '40',
  },
  overallFailed: {
    backgroundColor: COLORS.error + '15',
    borderWidth: 1,
    borderColor: COLORS.error + '40',
  },
  overallTextContainer: {
    marginLeft: SPACING.md,
    flex: 1,
  },
  overallTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  overallSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  stepItem: {
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  stepNumberContainer: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
    marginTop: 2,
  },
  stepNumber: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  stepInfo: {
    flex: 1,
  },
  stepName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  stepDescription: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 1,
  },
  stepStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.xs,
    gap: 4,
  },
  stepMessage: {
    fontSize: 12,
    flex: 1,
  },
  stepDuration: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    marginLeft: SPACING.sm,
    marginTop: 4,
  },
  detailsBox: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.sm,
    padding: SPACING.md,
    marginTop: SPACING.sm,
    marginLeft: 36,
  },
  detailsText: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    lineHeight: 15,
  },
  cleanupButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.error + '15',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.lg,
    gap: SPACING.sm,
  },
  cleanupButtonText: {
    color: COLORS.error,
    fontSize: 14,
    fontWeight: '600',
  },
  flowDiagram: {
    alignItems: 'center',
    gap: 4,
  },
  flowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  flowLabel: {
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
  },
  tipItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  tipText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    flex: 1,
  },
});
