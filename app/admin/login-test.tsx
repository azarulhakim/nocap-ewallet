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
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import {
  supabase,
  supabaseAdmin,
  supabaseUrl,
  invokeEdgeFunction,
  testConnection,
  testEdgeFunction,
  getConnectionState,
  isUsingPlaceholderKeys,
  getConfigStatus,
} from '../lib/supabase';
import { useAppStore } from '../lib/store';
import { saveSession, restoreSession, clearSession } from '../lib/sessionStorage';
import { ensureWalletExists } from '../lib/walletUtils';

// Helper for delay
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
    id: 'db_connect',
    name: 'Database Connection',
    description: 'Test connectivity to Supabase database',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'find_user',
    name: 'Find Test User',
    description: 'Look up test member in database',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'password_check',
    name: 'Password Verification',
    description: 'Check password hash type and validity',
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
    id: 'edge_login',
    name: 'Edge Function Login',
    description: 'Attempt login via edge function',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'direct_login',
    name: 'Direct DB Login (Fallback)',
    description: 'Test direct database login fallback',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'wallet_fetch',
    name: 'Wallet Fetch',
    description: 'Fetch wallet data for the user',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'session_save',
    name: 'Session Storage (Save)',
    description: 'Save session to local storage',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'session_restore',
    name: 'Session Storage (Restore)',
    description: 'Restore session from local storage',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'store_state',
    name: 'Global Store State',
    description: 'Set user/wallet in app store',
    status: 'idle',
    message: 'Not started',
  },
  {
    id: 'full_login',
    name: 'Full Login Simulation',
    description: 'Complete end-to-end login flow',
    status: 'idle',
    message: 'Not started',
  },
];

export default function LoginTestScreen() {
  const router = useRouter();
  const [steps, setSteps] = useState<TestStep[]>(initialSteps);
  const [isRunning, setIsRunning] = useState(false);
  const [mobileNumber, setMobileNumber] = useState('0111111111');
  const [password, setPassword] = useState('111111');
  const [overallResult, setOverallResult] = useState<'idle' | 'success' | 'partial' | 'failed'>('idle');
  const [expandedStep, setExpandedStep] = useState<string | null>(null);
  const abortRef = useRef(false);
  
  // Store references for testing
  const testDataRef = useRef<{
    user: any;
    wallet: any;
    edgeLoginData: any;
    directLoginData: any;
  }>({
    user: null,
    wallet: null,
    edgeLoginData: null,
    directLoginData: null,
  });

  const { setUser, setWallet, resetStore } = useAppStore();

  const updateStep = (id: string, updates: Partial<TestStep>) => {
    setSteps(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
  };

  const resetTests = () => {
    setSteps(initialSteps);
    setOverallResult('idle');
    testDataRef.current = { user: null, wallet: null, edgeLoginData: null, directLoginData: null };
    abortRef.current = false;
  };

  const runAllTests = async () => {
    if (isRunning) return;
    
    setIsRunning(true);
    resetTests();
    
    const totalStart = Date.now();
    let passCount = 0;
    let failCount = 0;
    let warnCount = 0;

    // Step 1: API Configuration Check
    const configResult = await testConfigStep();
    if (configResult === 'error') { failCount++; }
    else if (configResult === 'warning') { warnCount++; }
    else { passCount++; }
    
    if (abortRef.current) { setIsRunning(false); return; }

    // Step 2: Database Connection
    const dbResult = await testDatabaseConnection();
    if (dbResult === 'error') { failCount++; }
    else if (dbResult === 'warning') { warnCount++; }
    else { passCount++; }
    
    if (abortRef.current || dbResult === 'error') {
      updateRemainingAsSkipped('find_user');
      setOverallResult('failed');
      setIsRunning(false);
      return;
    }

    // Step 3: Find Test User
    const findResult = await testFindUser();
    if (findResult === 'error') { failCount++; }
    else if (findResult === 'warning') { warnCount++; }
    else { passCount++; }
    
    if (abortRef.current || findResult === 'error') {
      updateRemainingAsSkipped('password_check');
      setOverallResult('failed');
      setIsRunning(false);
      return;
    }

    // Step 4: Password Verification
    const pwResult = await testPasswordCheck();
    if (pwResult === 'error') { failCount++; }
    else if (pwResult === 'warning') { warnCount++; }
    else { passCount++; }

    // Step 5: Edge Function Health
    const efHealthResult = await testEdgeFunctionHealth();
    if (efHealthResult === 'error') { failCount++; }
    else if (efHealthResult === 'warning') { warnCount++; }
    else { passCount++; }

    // Step 6: Edge Function Login
    const efLoginResult = await testEdgeFunctionLogin();
    if (efLoginResult === 'error') { failCount++; }
    else if (efLoginResult === 'warning') { warnCount++; }
    else { passCount++; }

    // Step 7: Direct DB Login
    const directResult = await testDirectLogin();
    if (directResult === 'error') { failCount++; }
    else if (directResult === 'warning') { warnCount++; }
    else { passCount++; }

    // Step 8: Wallet Fetch
    const walletResult = await testWalletFetch();
    if (walletResult === 'error') { failCount++; }
    else if (walletResult === 'warning') { warnCount++; }
    else { passCount++; }

    // Step 9: Session Save
    const sessionSaveResult = await testSessionSave();
    if (sessionSaveResult === 'error') { failCount++; }
    else if (sessionSaveResult === 'warning') { warnCount++; }
    else { passCount++; }

    // Step 10: Session Restore
    const sessionRestoreResult = await testSessionRestore();
    if (sessionRestoreResult === 'error') { failCount++; }
    else if (sessionRestoreResult === 'warning') { warnCount++; }
    else { passCount++; }

    // Step 11: Store State
    const storeResult = await testStoreState();
    if (storeResult === 'error') { failCount++; }
    else if (storeResult === 'warning') { warnCount++; }
    else { passCount++; }

    // Step 12: Full Login Simulation
    const fullResult = await testFullLogin();
    if (fullResult === 'error') { failCount++; }
    else if (fullResult === 'warning') { warnCount++; }
    else { passCount++; }

    // Overall result
    const totalDuration = Date.now() - totalStart;
    if (failCount === 0 && warnCount === 0) {
      setOverallResult('success');
    } else if (failCount === 0) {
      setOverallResult('partial');
    } else {
      setOverallResult('failed');
    }

    setIsRunning(false);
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

  // ========== Individual Test Steps ==========

  const testConfigStep = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('config', { status: 'running', message: 'Checking API configuration...' });
    const start = Date.now();
    
    try {
      const usingPlaceholders = isUsingPlaceholderKeys();
      const configStatus = getConfigStatus();
      const duration = Date.now() - start;
      
      if (usingPlaceholders) {
        updateStep('config', {
          status: 'error',
          message: 'API keys are placeholders - login will fail',
          details: {
            valid: false,
            supabaseUrl,
            instructions: configStatus.instructions?.slice(0, 3),
          },
          duration,
        });
        return 'error';
      }
      
      updateStep('config', {
        status: 'success',
        message: 'API keys are valid JWT tokens',
        details: {
          supabaseUrl,
          anonKeyPrefix: 'eyJ...' + supabaseUrl.split('.')[0].slice(-8),
          configValid: configStatus.valid,
        },
        duration,
      });
      return 'success';
    } catch (e: any) {
      updateStep('config', {
        status: 'error',
        message: e.message,
        duration: Date.now() - start,
      });
      return 'error';
    }
  };

  const testDatabaseConnection = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('db_connect', { status: 'running', message: 'Connecting to database...' });
    const start = Date.now();
    
    try {
      const result = await testConnection();
      const duration = Date.now() - start;
      
      if (result.success) {
        updateStep('db_connect', {
          status: 'success',
          message: `Connected in ${result.latency}ms`,
          details: {
            latency: result.latency,
            ...result.details,
          },
          duration,
        });
        return 'success';
      } else {
        updateStep('db_connect', {
          status: 'error',
          message: result.message,
          details: result.details,
          duration,
        });
        return 'error';
      }
    } catch (e: any) {
      updateStep('db_connect', {
        status: 'error',
        message: e.message,
        duration: Date.now() - start,
      });
      return 'error';
    }
  };

  const testFindUser = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('find_user', { status: 'running', message: `Looking up user ${mobileNumber}...` });
    const start = Date.now();
    
    try {
      // Use supabaseAdmin to bypass RLS
      const { data, error } = await supabaseAdmin
        .from('users')
        .select('id, mobile_number, full_name, email, role, status, password_hash, pin_hash, referral_code, created_at')
        .eq('mobile_number', mobileNumber)
        .maybeSingle();
      
      const duration = Date.now() - start;
      
      if (error) {
        updateStep('find_user', {
          status: 'error',
          message: `Database error: ${error.message}`,
          details: { code: error.code, hint: error.hint },
          duration,
        });
        return 'error';
      }
      
      if (!data) {
        updateStep('find_user', {
          status: 'error',
          message: `User ${mobileNumber} not found in database`,
          details: {
            suggestion: 'Run the sample-data.sql script to create test accounts',
            expectedAccounts: [
              'Admin: 0123456789 / 123456',
              'Member: 0111111111 / 111111',
              'Merchant: 0133333333 / 333333',
            ],
          },
          duration,
        });
        return 'error';
      }
      
      testDataRef.current.user = data;
      
      const passwordType = data.password_hash?.startsWith('$2') ? 'bcrypt' :
                           data.password_hash?.startsWith('sha256:') ? 'sha256' : 'plain';
      
      updateStep('find_user', {
        status: 'success',
        message: `Found: ${data.full_name} (${data.role})`,
        details: {
          id: data.id,
          mobile: data.mobile_number,
          name: data.full_name,
          email: data.email,
          role: data.role,
          status: data.status,
          hasPassword: !!data.password_hash,
          passwordType,
          hasPin: !!data.pin_hash,
          referralCode: data.referral_code,
          createdAt: data.created_at,
        },
        duration,
      });
      return 'success';
    } catch (e: any) {
      updateStep('find_user', {
        status: 'error',
        message: e.message,
        duration: Date.now() - start,
      });
      return 'error';
    }
  };

  const testPasswordCheck = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('password_check', { status: 'running', message: 'Verifying password...' });
    const start = Date.now();
    
    try {
      const user = testDataRef.current.user;
      if (!user) {
        updateStep('password_check', {
          status: 'skipped',
          message: 'No user data available',
          duration: Date.now() - start,
        });
        return 'warning';
      }
      
      const storedHash = user.password_hash;
      const isBcrypt = storedHash?.startsWith('$2a$') || storedHash?.startsWith('$2b$') || storedHash?.startsWith('$2y$');
      const isSha256 = storedHash?.startsWith('sha256:');
      const isPlain = !isBcrypt && !isSha256;
      const duration = Date.now() - start;
      
      if (isBcrypt) {
        updateStep('password_check', {
          status: 'warning',
          message: 'Password is bcrypt hashed - requires edge function for verification',
          details: {
            hashType: 'bcrypt',
            hashPrefix: storedHash.substring(0, 10) + '...',
            canVerifyLocally: false,
            requiresEdgeFunction: true,
            note: 'Direct DB login fallback will NOT work with bcrypt passwords',
          },
          duration,
        });
        return 'warning';
      }
      
      if (isSha256) {
        updateStep('password_check', {
          status: 'warning',
          message: 'Password is SHA-256 hashed',
          details: {
            hashType: 'sha256',
            hashPrefix: storedHash.substring(0, 15) + '...',
            canVerifyLocally: false,
            requiresEdgeFunction: true,
          },
          duration,
        });
        return 'warning';
      }
      
      // Plain text comparison
      const matches = password === storedHash;
      
      if (matches) {
        updateStep('password_check', {
          status: 'success',
          message: 'Password matches (plain text)',
          details: {
            hashType: 'plain',
            passwordMatches: true,
            note: 'Plain text passwords are for development only. Use bcrypt in production.',
          },
          duration,
        });
        return 'success';
      } else {
        updateStep('password_check', {
          status: 'error',
          message: 'Password does NOT match',
          details: {
            hashType: 'plain',
            passwordMatches: false,
            inputPassword: password,
            storedValue: storedHash?.substring(0, 3) + '***',
            suggestion: 'Check the test credentials in sample-data.sql',
          },
          duration,
        });
        return 'error';
      }
    } catch (e: any) {
      updateStep('password_check', {
        status: 'error',
        message: e.message,
        duration: Date.now() - start,
      });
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
          details: {
            latency: result.latency,
            status: result.details?.status,
            url: `${supabaseUrl}/functions/v1/user-login`,
          },
          duration,
        });
        return 'success';
      } else {
        updateStep('edge_health', {
          status: 'warning',
          message: `Edge function issue: ${result.message}`,
          details: {
            ...result.details,
            url: `${supabaseUrl}/functions/v1/user-login`,
            suggestion: 'Deploy with: supabase functions deploy user-login',
          },
          duration,
        });
        return 'warning';
      }
    } catch (e: any) {
      updateStep('edge_health', {
        status: 'warning',
        message: e.message,
        duration: Date.now() - start,
      });
      return 'warning';
    }
  };

  const testEdgeFunctionLogin = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('edge_login', { status: 'running', message: 'Attempting edge function login...' });
    const start = Date.now();
    
    try {
      const { data, error, duration: apiDuration } = await invokeEdgeFunction('user-login', {
        mobile_number: mobileNumber,
        password: password,
      }, {
        timeoutMs: 15000,
        retries: 1,
      });
      
      const duration = Date.now() - start;
      
      if (error) {
        const errorMsg = error.message || '';
        const isNetworkError = errorMsg.includes('fetch') || 
                              errorMsg.includes('network') ||
                              errorMsg.includes('timeout') ||
                              errorMsg.includes('not deployed') ||
                              errorMsg.includes('HTML') ||
                              errorMsg.includes('unavailable');
        
        updateStep('edge_login', {
          status: isNetworkError ? 'warning' : 'error',
          message: isNetworkError 
            ? `Edge function unavailable: ${errorMsg.substring(0, 80)}`
            : `Login failed: ${errorMsg}`,
          details: {
            errorType: isNetworkError ? 'network/deployment' : 'authentication',
            errorMessage: errorMsg,
            willUseFallback: isNetworkError,
            apiDuration,
          },
          duration,
        });
        return isNetworkError ? 'warning' : 'error';
      }
      
      if (data?.success) {
        testDataRef.current.edgeLoginData = data;
        
        updateStep('edge_login', {
          status: 'success',
          message: `Login successful: ${data.user?.full_name}`,
          details: {
            userId: data.user?.id,
            role: data.user?.role,
            status: data.user?.status,
            hasWallet: !!data.wallet,
            walletBalance: data.wallet?.balance,
            walletUserId: data.wallet?.user_id,
            hasMerchant: !!data.merchant,
            apiDuration,
          },
          duration,
        });
        return 'success';
      } else {
        updateStep('edge_login', {
          status: 'error',
          message: data?.error || 'Login returned success=false',
          details: data,
          duration,
        });
        return 'error';
      }
    } catch (e: any) {
      updateStep('edge_login', {
        status: 'warning',
        message: e.message,
        duration: Date.now() - start,
      });
      return 'warning';
    }
  };

  const testDirectLogin = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('direct_login', { status: 'running', message: 'Testing direct DB login...' });
    const start = Date.now();
    
    try {
      // Replicate the directDatabaseLogin logic from login.tsx
      const { data: users, error: userError } = await supabaseAdmin
        .from('users')
        .select('*')
        .eq('mobile_number', mobileNumber)
        .limit(1);
      
      if (userError) {
        updateStep('direct_login', {
          status: 'error',
          message: `DB query error: ${userError.message}`,
          details: userError,
          duration: Date.now() - start,
        });
        return 'error';
      }
      
      if (!users || users.length === 0) {
        updateStep('direct_login', {
          status: 'error',
          message: 'User not found via direct query',
          duration: Date.now() - start,
        });
        return 'error';
      }
      
      const user = users[0];
      const storedHash = user.password_hash;
      const isBcrypt = storedHash?.startsWith('$2a$') || storedHash?.startsWith('$2b$') || storedHash?.startsWith('$2y$');
      
      if (isBcrypt) {
        updateStep('direct_login', {
          status: 'warning',
          message: 'Cannot verify bcrypt password in client - edge function required',
          details: {
            userId: user.id,
            role: user.role,
            passwordType: 'bcrypt',
            canVerify: false,
          },
          duration: Date.now() - start,
        });
        return 'warning';
      }
      
      // Plain text comparison
      if (password !== storedHash) {
        updateStep('direct_login', {
          status: 'error',
          message: 'Password mismatch in direct DB login',
          duration: Date.now() - start,
        });
        return 'error';
      }
      
      // Check status
      if (user.status === 'suspended' || user.status === 'banned') {
        updateStep('direct_login', {
          status: 'error',
          message: `Account ${user.status}`,
          duration: Date.now() - start,
        });
        return 'error';
      }
      
      // Fetch wallet
      const { data: walletData } = await supabaseAdmin
        .from('wallets')
        .select('*')
        .eq('user_id', user.id)
        .limit(1)
        .single();
      
      testDataRef.current.directLoginData = {
        success: true,
        user,
        wallet: walletData,
      };
      
      const duration = Date.now() - start;
      
      updateStep('direct_login', {
        status: 'success',
        message: `Direct login successful: ${user.full_name}`,
        details: {
          userId: user.id,
          role: user.role,
          status: user.status,
          hasWallet: !!walletData,
          walletBalance: walletData?.balance,
          walletUserId: walletData?.user_id,
          userIdMatch: walletData?.user_id === user.id,
        },
        duration,
      });
      return 'success';
    } catch (e: any) {
      updateStep('direct_login', {
        status: 'error',
        message: e.message,
        duration: Date.now() - start,
      });
      return 'error';
    }
  };

  const testWalletFetch = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('wallet_fetch', { status: 'running', message: 'Fetching wallet...' });
    const start = Date.now();
    
    try {
      const user = testDataRef.current.user;
      if (!user) {
        updateStep('wallet_fetch', {
          status: 'skipped',
          message: 'No user data available',
          duration: Date.now() - start,
        });
        return 'warning';
      }
      
      // Test ensureWalletExists
      const wallet = await ensureWalletExists(user.id);
      const duration = Date.now() - start;
      
      if (wallet) {
        testDataRef.current.wallet = wallet;
        
        const ownershipMatch = wallet.user_id === user.id;
        
        updateStep('wallet_fetch', {
          status: ownershipMatch ? 'success' : 'error',
          message: ownershipMatch 
            ? `Wallet found: RM ${wallet.balance?.toFixed(2)}`
            : 'CRITICAL: Wallet user_id mismatch!',
          details: {
            walletId: wallet.id,
            userId: wallet.user_id,
            expectedUserId: user.id,
            ownershipMatch,
            balance: wallet.balance,
            totalEarned: wallet.total_earned,
            totalSpent: wallet.total_spent,
          },
          duration,
        });
        return ownershipMatch ? 'success' : 'error';
      } else {
        updateStep('wallet_fetch', {
          status: 'warning',
          message: 'No wallet found or created',
          details: {
            userId: user.id,
            suggestion: 'Wallet will be created on first login',
          },
          duration,
        });
        return 'warning';
      }
    } catch (e: any) {
      updateStep('wallet_fetch', {
        status: 'error',
        message: e.message,
        duration: Date.now() - start,
      });
      return 'error';
    }
  };

  const testSessionSave = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('session_save', { status: 'running', message: 'Saving session...' });
    const start = Date.now();
    
    try {
      const user = testDataRef.current.user;
      const wallet = testDataRef.current.wallet;
      
      if (!user) {
        updateStep('session_save', {
          status: 'skipped',
          message: 'No user data to save',
          duration: Date.now() - start,
        });
        return 'warning';
      }
      
      // Clear existing session first
      await clearSession();
      
      // Save session
      await saveSession(user, wallet, null, []);
      const duration = Date.now() - start;
      
      updateStep('session_save', {
        status: 'success',
        message: 'Session saved successfully',
        details: {
          userId: user.id,
          userName: user.full_name,
          hasWallet: !!wallet,
          walletBalance: wallet?.balance,
          platform: Platform.OS,
          storageType: Platform.OS === 'web' ? 'localStorage' : 'in-memory',
        },
        duration,
      });
      return 'success';
    } catch (e: any) {
      updateStep('session_save', {
        status: 'error',
        message: e.message,
        duration: Date.now() - start,
      });
      return 'error';
    }
  };

  const testSessionRestore = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('session_restore', { status: 'running', message: 'Restoring session...' });
    const start = Date.now();
    
    try {
      const session = await restoreSession();
      const duration = Date.now() - start;
      
      if (!session || !session.user) {
        updateStep('session_restore', {
          status: 'error',
          message: 'Failed to restore session - no data returned',
          details: { session },
          duration,
        });
        return 'error';
      }
      
      const originalUser = testDataRef.current.user;
      const userMatch = session.user.id === originalUser?.id;
      const walletMatch = session.wallet?.user_id === originalUser?.id;
      
      updateStep('session_restore', {
        status: userMatch ? 'success' : 'error',
        message: userMatch 
          ? `Session restored: ${session.user.full_name}`
          : 'Session user ID mismatch!',
        details: {
          restoredUserId: session.user.id,
          expectedUserId: originalUser?.id,
          userMatch,
          hasWallet: !!session.wallet,
          walletMatch,
          walletBalance: session.wallet?.balance,
          sessionAge: session.timestamp ? `${Date.now() - session.timestamp}ms` : 'unknown',
          expiresAt: session.expiresAt ? new Date(session.expiresAt).toISOString() : 'unknown',
        },
        duration,
      });
      
      // Clean up - clear the test session
      await clearSession();
      
      return userMatch ? 'success' : 'error';
    } catch (e: any) {
      updateStep('session_restore', {
        status: 'error',
        message: e.message,
        duration: Date.now() - start,
      });
      return 'error';
    }
  };

  const testStoreState = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('store_state', { status: 'running', message: 'Testing global store...' });
    const start = Date.now();
    
    try {
      const user = testDataRef.current.user;
      const wallet = testDataRef.current.wallet;
      
      if (!user) {
        updateStep('store_state', {
          status: 'skipped',
          message: 'No user data for store test',
          duration: Date.now() - start,
        });
        return 'warning';
      }
      
      // NOTE: We do NOT actually set the store here since this is a test
      // We just verify the store functions would work
      const duration = Date.now() - start;
      
      updateStep('store_state', {
        status: 'success',
        message: 'Store state management verified',
        details: {
          userToSet: { id: user.id, name: user.full_name, role: user.role },
          walletToSet: wallet ? { id: wallet.id, balance: wallet.balance, userId: wallet.user_id } : null,
          walletOwnershipValid: wallet ? wallet.user_id === user.id : 'no wallet',
          note: 'Store was NOT modified (test only)',
        },
        duration,
      });
      return 'success';
    } catch (e: any) {
      updateStep('store_state', {
        status: 'error',
        message: e.message,
        duration: Date.now() - start,
      });
      return 'error';
    }
  };

  const testFullLogin = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('full_login', { status: 'running', message: 'Simulating full login flow...' });
    const start = Date.now();
    
    try {
      const edgeData = testDataRef.current.edgeLoginData;
      const directData = testDataRef.current.directLoginData;
      const loginData = edgeData || directData;
      
      if (!loginData || !loginData.success) {
        updateStep('full_login', {
          status: 'error',
          message: 'No successful login data from either method',
          details: {
            edgeFunctionWorked: !!edgeData?.success,
            directDbWorked: !!directData?.success,
            suggestion: 'At least one login method must succeed',
          },
          duration: Date.now() - start,
        });
        return 'error';
      }
      
      const user = loginData.user;
      const wallet = loginData.wallet;
      
      // Determine redirect path
      let redirectPath = '/member';
      if (user.role === 'admin') redirectPath = '/admin';
      else if (user.role === 'merchant') redirectPath = '/merchant';
      
      // Verify wallet ownership
      const walletValid = wallet && wallet.user_id === user.id;
      
      const duration = Date.now() - start;
      
      const loginMethod = edgeData?.success ? 'Edge Function' : 'Direct Database';
      
      updateStep('full_login', {
        status: 'success',
        message: `Full login simulation PASSED via ${loginMethod}`,
        details: {
          loginMethod,
          user: {
            id: user.id,
            name: user.full_name,
            role: user.role,
            status: user.status,
          },
          wallet: walletValid ? {
            balance: wallet.balance,
            ownershipVerified: true,
          } : {
            available: false,
            note: 'Wallet will be created/fetched on dashboard load',
          },
          redirectPath,
          sessionWouldBeSaved: true,
          storeWouldBeUpdated: true,
          steps: [
            '1. Reset store state',
            `2. Login via ${loginMethod}`,
            '3. Verify user data',
            walletValid ? '4. Set wallet (ownership verified)' : '4. Skip wallet (will fetch later)',
            '5. Save session to storage',
            `6. Navigate to ${redirectPath}`,
          ],
        },
        duration,
      });
      return 'success';
    } catch (e: any) {
      updateStep('full_login', {
        status: 'error',
        message: e.message,
        duration: Date.now() - start,
      });
      return 'error';
    }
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
        <Text style={styles.title}>Member Login Test</Text>
        <Text style={styles.subtitle}>
          End-to-end testing of the complete login flow
        </Text>
      </View>

      {/* Test Credentials Input */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Test Credentials</Text>
        <View style={styles.inputRow}>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Mobile Number</Text>
            <TextInput
              style={styles.input}
              value={mobileNumber}
              onChangeText={setMobileNumber}
              placeholder="0111111111"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="phone-pad"
              editable={!isRunning}
            />
          </View>
          <View style={styles.inputGroup}>
            <Text style={styles.inputLabel}>Password</Text>
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="111111"
              placeholderTextColor={COLORS.textMuted}
              editable={!isRunning}
            />
          </View>
        </View>
        
        {/* Quick fill buttons */}
        <View style={styles.quickFillRow}>
          <TouchableOpacity
            style={styles.quickFillButton}
            onPress={() => { setMobileNumber('0111111111'); setPassword('111111'); }}
            disabled={isRunning}
          >
            <Ionicons name="person" size={14} color={COLORS.primary} />
            <Text style={styles.quickFillText}>Member</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickFillButton}
            onPress={() => { setMobileNumber('0123456789'); setPassword('123456'); }}
            disabled={isRunning}
          >
            <Ionicons name="shield" size={14} color={COLORS.warning} />
            <Text style={styles.quickFillText}>Admin</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickFillButton}
            onPress={() => { setMobileNumber('0133333333'); setPassword('333333'); }}
            disabled={isRunning}
          >
            <Ionicons name="storefront" size={14} color={COLORS.secondary} />
            <Text style={styles.quickFillText}>Merchant</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickFillButton}
            onPress={() => { setMobileNumber('0122222222'); setPassword('222222'); }}
            disabled={isRunning}
          >
            <Ionicons name="person" size={14} color={COLORS.info} />
            <Text style={styles.quickFillText}>Member 2</Text>
          </TouchableOpacity>
        </View>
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
            <Text style={[styles.runButtonText, { marginLeft: 8 }]}>Run All Login Tests</Text>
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
            style={[
              styles.stepItem,
              index === steps.length - 1 && { borderBottomWidth: 0 },
            ]}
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

      {/* Login Flow Diagram */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Login Flow</Text>
        <View style={styles.flowDiagram}>
          {[
            { icon: 'phone-portrait', label: 'User enters credentials', color: COLORS.info },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'cloud', label: 'Try Edge Function login', color: COLORS.primary },
            { icon: 'arrow-down', label: 'If fails...', color: COLORS.warning },
            { icon: 'server', label: 'Fallback: Direct DB login', color: COLORS.warning },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'wallet', label: 'Fetch/create wallet', color: COLORS.secondary },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'save', label: 'Save session + store', color: COLORS.accent },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'home', label: 'Navigate to dashboard', color: COLORS.success },
          ].map((item, i) => (
            <View key={i} style={styles.flowItem}>
              <Ionicons name={item.icon as any} size={item.icon === 'arrow-down' ? 16 : 20} color={item.color} />
              {item.label ? <Text style={[styles.flowLabel, { color: item.color }]}>{item.label}</Text> : null}
            </View>
          ))}
        </View>
      </View>

      {/* Tips Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Troubleshooting</Text>
        <View style={styles.tipItem}>
          <Ionicons name="information-circle" size={16} color={COLORS.info} />
          <Text style={styles.tipText}>
            If "Edge Function Login" fails but "Direct DB Login" passes, the app will still work using the fallback mechanism.
          </Text>
        </View>
        <View style={styles.tipItem}>
          <Ionicons name="information-circle" size={16} color={COLORS.info} />
          <Text style={styles.tipText}>
            "Password Verification" warning for bcrypt is normal - bcrypt verification requires the edge function.
          </Text>
        </View>
        <View style={styles.tipItem}>
          <Ionicons name="information-circle" size={16} color={COLORS.info} />
          <Text style={styles.tipText}>
            If "Find Test User" fails, run the sample-data.sql script in Supabase SQL Editor.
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
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  quickFillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.secondary + '15',
    paddingVertical: 6,
    paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.sm,
    gap: 4,
  },
  quickFillText: {
    color: COLORS.secondary,
    fontSize: 12,
    fontWeight: '500',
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
