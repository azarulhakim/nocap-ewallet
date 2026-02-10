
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
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import {
  supabase,
  supabaseAdmin,
  supabaseUrl,
  invokeEdgeFunction,
  testEdgeFunction,
} from '../lib/supabase';
import { ensureWalletExists, simulateDirectTopup } from '../lib/walletUtils';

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
  { id: 'wallet_check', name: 'Validate Wallet', description: 'Check wallet exists for test user', status: 'idle', message: 'Not started' },
  { id: 'edge_health', name: 'Edge Function Health', description: 'Check raudhahpay-topup edge function', status: 'idle', message: 'Not started' },
  { id: 'create_bill', name: 'Create Bill API', description: 'Test create-bill action', status: 'idle', message: 'Not started' },
  { id: 'manual_verify', name: 'Manual Verify API', description: 'Test manual-verify action', status: 'idle', message: 'Not started' },
  { id: 'simulate_topup', name: 'Direct DB Simulation', description: 'Test simulateDirectTopup fallback', status: 'idle', message: 'Not started' },
  { id: 'balance_check', name: 'Verify Balance Updated', description: 'Check wallet balance increased', status: 'idle', message: 'Not started' },
  { id: 'tx_record', name: 'Verify Transaction Record', description: 'Check transaction was created in DB', status: 'idle', message: 'Not started' },
  { id: 'webhook_test', name: 'Webhook Callback Test', description: 'Test webhook processing endpoint', status: 'idle', message: 'Not started' },
];

export default function TopupTestScreen() {
  const router = useRouter();
  const [steps, setSteps] = useState<TestStep[]>(initialSteps);
  const [isRunning, setIsRunning] = useState(false);
  const [testUserId, setTestUserId] = useState('');
  const [testAmount, setTestAmount] = useState('10');
  const [overallResult, setOverallResult] = useState<'idle' | 'success' | 'partial' | 'failed'>('idle');
  const [expandedStep, setExpandedStep] = useState<string | null>(null);
  const abortRef = useRef(false);

  const testDataRef = useRef<{
    userId: string;
    walletBefore: any;
    walletAfter: any;
    billReference: string;
    topupId: string;
    simulationRef: string;
  }>({
    userId: '',
    walletBefore: null,
    walletAfter: null,
    billReference: '',
    topupId: '',
    simulationRef: '',
  });

  const updateStep = (id: string, updates: Partial<TestStep>) => {
    setSteps(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
  };

  const resetTests = () => {
    setSteps(initialSteps);
    setOverallResult('idle');
    testDataRef.current = { userId: '', walletBefore: null, walletAfter: null, billReference: '', topupId: '', simulationRef: '' };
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

    const count = (r: string) => {
      if (r === 'error') failCount++;
      else if (r === 'warning') warnCount++;
      else passCount++;
    };

    // Step 1: Validate wallet
    const r1 = await testWalletCheck();
    count(r1);
    if (abortRef.current || r1 === 'error') {
      updateRemainingAsSkipped('edge_health');
      setOverallResult('failed');
      setIsRunning(false);
      return;
    }

    // Step 2: Edge function health
    const r2 = await testEdgeHealth();
    count(r2);

    // Step 3: Create bill
    const r3 = await testCreateBill();
    count(r3);

    // Step 4: Manual verify
    const r4 = await testManualVerify();
    count(r4);

    // Step 5: Direct DB simulation
    const r5 = await testSimulateTopup();
    count(r5);

    // Step 6: Balance check
    const r6 = await testBalanceCheck();
    count(r6);

    // Step 7: Transaction record
    const r7 = await testTransactionRecord();
    count(r7);

    // Step 8: Webhook test
    const r8 = await testWebhookCallback();
    count(r8);

    if (failCount === 0 && warnCount === 0) setOverallResult('success');
    else if (failCount === 0) setOverallResult('partial');
    else setOverallResult('failed');

    setIsRunning(false);
  };

  // ========== Individual Test Steps ==========

  const testWalletCheck = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('wallet_check', { status: 'running', message: 'Finding test user and wallet...' });
    const start = Date.now();

    try {
      // Find a test user
      let userId = testUserId.trim();
      if (!userId) {
        const { data: users } = await supabaseAdmin
          .from('users')
          .select('id, full_name, mobile_number, role')
          .eq('role', 'member')
          .limit(1);

        if (!users || users.length === 0) {
          updateStep('wallet_check', { status: 'error', message: 'No member users found in database', duration: Date.now() - start });
          return 'error';
        }
        userId = users[0].id;
        setTestUserId(userId);
      }

      testDataRef.current.userId = userId;

      // Get user info
      const { data: user } = await supabaseAdmin
        .from('users')
        .select('id, full_name, mobile_number, email')
        .eq('id', userId)
        .single();

      if (!user) {
        updateStep('wallet_check', { status: 'error', message: 'User not found with provided ID', duration: Date.now() - start });
        return 'error';
      }

      // Check wallet
      const wallet = await ensureWalletExists(userId);
      if (!wallet) {
        updateStep('wallet_check', { status: 'error', message: 'Failed to find or create wallet', duration: Date.now() - start });
        return 'error';
      }

      testDataRef.current.walletBefore = { ...wallet };

      updateStep('wallet_check', {
        status: 'success',
        message: `User: ${user.full_name}, Balance: ${formatCurrency(wallet.balance || 0)}`,
        details: {
          userId: user.id,
          name: user.full_name,
          mobile: user.mobile_number,
          walletId: wallet.id,
          balance: wallet.balance,
          totalEarned: wallet.total_earned,
          ownershipValid: wallet.user_id === userId,
        },
        duration: Date.now() - start,
      });
      return 'success';
    } catch (e: any) {
      updateStep('wallet_check', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testEdgeHealth = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('edge_health', { status: 'running', message: 'Checking raudhahpay-topup edge function...' });
    const start = Date.now();

    try {
      const result = await testEdgeFunction('raudhahpay-topup');
      const duration = Date.now() - start;

      if (result.success) {
        updateStep('edge_health', {
          status: 'success',
          message: `Edge function reachable (${result.latency}ms)`,
          details: { latency: result.latency, status: result.details?.status, url: `${supabaseUrl}/functions/v1/raudhahpay-topup` },
          duration,
        });
        return 'success';
      } else {
        updateStep('edge_health', {
          status: 'warning',
          message: `Edge function issue: ${result.message}`,
          details: { ...result.details, suggestion: 'Deploy with: supabase functions deploy raudhahpay-topup' },
          duration,
        });
        return 'warning';
      }
    } catch (e: any) {
      updateStep('edge_health', { status: 'warning', message: e.message, duration: Date.now() - start });
      return 'warning';
    }
  };

  const testCreateBill = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('create_bill', { status: 'running', message: 'Testing create-bill API...' });
    const start = Date.now();

    try {
      const amount = parseFloat(testAmount) || 10;
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'create-bill',
        userId: testDataRef.current.userId,
        user_id: testDataRef.current.userId,
        amount: amount,
        email: 'test@nocap.live',
        name: 'Test User',
        phone: '60123456789',
      }, { timeoutMs: 15000, retries: 1 });

      const duration = Date.now() - start;

      if (error) {
        const isNetwork = error.message?.includes('not deployed') || error.message?.includes('unavailable') || error.message?.includes('fetch');
        updateStep('create_bill', {
          status: isNetwork ? 'warning' : 'error',
          message: isNetwork ? `Edge function unavailable: ${error.message.substring(0, 80)}` : `Failed: ${error.message}`,
          details: { errorMessage: error.message, isNetworkError: isNetwork },
          duration,
        });
        return isNetwork ? 'warning' : 'error';
      }

      if (data?.success) {
        testDataRef.current.billReference = data.reference || '';
        testDataRef.current.topupId = data.topup_id || '';

        updateStep('create_bill', {
          status: 'success',
          message: `Bill created: ${data.reference}${data.is_mock ? ' (mock)' : ''}`,
          details: {
            reference: data.reference,
            topupId: data.topup_id,
            paymentUrl: data.payment_url || data.paymentUrl,
            amount: data.amount,
            isMock: data.is_mock,
            billNo: data.bill_no,
            collectionCode: data.collection_code,
          },
          duration,
        });
        return 'success';
      } else {
        updateStep('create_bill', {
          status: 'warning',
          message: data?.error || 'Create bill returned success=false',
          details: data,
          duration,
        });
        return 'warning';
      }
    } catch (e: any) {
      updateStep('create_bill', { status: 'warning', message: e.message, duration: Date.now() - start });
      return 'warning';
    }
  };

  const testManualVerify = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('manual_verify', { status: 'running', message: 'Testing manual-verify API...' });
    const start = Date.now();

    try {
      const ref = testDataRef.current.billReference;
      if (!ref) {
        updateStep('manual_verify', {
          status: 'skipped',
          message: 'No bill reference from create-bill step',
          duration: Date.now() - start,
        });
        return 'warning';
      }

      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'manual-verify',
        reference: ref,
      }, { timeoutMs: 15000, retries: 1 });

      const duration = Date.now() - start;

      if (error) {
        const isNetwork = error.message?.includes('not deployed') || error.message?.includes('unavailable');
        updateStep('manual_verify', {
          status: isNetwork ? 'warning' : 'error',
          message: isNetwork ? 'Edge function unavailable' : `Failed: ${error.message}`,
          duration,
        });
        return isNetwork ? 'warning' : 'error';
      }

      if (data?.success) {
        updateStep('manual_verify', {
          status: 'success',
          message: `Verify response: status=${data.status}`,
          details: {
            status: data.status,
            topupId: data.topup_id,
            amount: data.amount,
            billData: data.bill_data,
          },
          duration,
        });
        return 'success';
      } else {
        updateStep('manual_verify', {
          status: 'warning',
          message: data?.error || 'Manual verify returned error',
          details: data,
          duration,
        });
        return 'warning';
      }
    } catch (e: any) {
      updateStep('manual_verify', { status: 'warning', message: e.message, duration: Date.now() - start });
      return 'warning';
    }
  };

  const testSimulateTopup = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('simulate_topup', { status: 'running', message: 'Testing direct DB simulation fallback...' });
    const start = Date.now();

    try {
      const amount = parseFloat(testAmount) || 10;
      const result = await simulateDirectTopup(testDataRef.current.userId, amount, 'Test Bank');
      const duration = Date.now() - start;

      if (result.success) {
        testDataRef.current.simulationRef = result.reference || '';

        updateStep('simulate_topup', {
          status: 'success',
          message: `Simulation successful: +${formatCurrency(amount)}, Ref: ${result.reference}`,
          details: {
            reference: result.reference,
            amount: amount,
            newBalance: result.newBalance,
          },
          duration,
        });
        return 'success';
      } else {
        updateStep('simulate_topup', {
          status: 'error',
          message: result.error || 'Simulation failed',
          details: result,
          duration,
        });
        return 'error';
      }
    } catch (e: any) {
      updateStep('simulate_topup', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testBalanceCheck = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('balance_check', { status: 'running', message: 'Checking wallet balance...' });
    const start = Date.now();

    try {
      await delay(500);
      const { data: wallet } = await supabaseAdmin
        .from('wallets')
        .select('*')
        .eq('user_id', testDataRef.current.userId)
        .single();

      const duration = Date.now() - start;

      if (!wallet) {
        updateStep('balance_check', { status: 'error', message: 'Wallet not found after topup', duration });
        return 'error';
      }

      testDataRef.current.walletAfter = wallet;
      const before = testDataRef.current.walletBefore?.balance || 0;
      const after = wallet.balance;
      const expectedIncrease = parseFloat(testAmount) || 10;
      const actualIncrease = Number(after) - Number(before);
      const balanceCorrect = Math.abs(actualIncrease - expectedIncrease) < 0.01;

      updateStep('balance_check', {
        status: balanceCorrect ? 'success' : 'warning',
        message: balanceCorrect
          ? `Balance increased by ${formatCurrency(actualIncrease)} (correct)`
          : `Balance change: ${formatCurrency(actualIncrease)} (expected ${formatCurrency(expectedIncrease)})`,
        details: {
          balanceBefore: before,
          balanceAfter: after,
          expectedIncrease,
          actualIncrease,
          balanceCorrect,
          walletUserId: wallet.user_id,
          ownershipValid: wallet.user_id === testDataRef.current.userId,
        },
        duration,
      });
      return balanceCorrect ? 'success' : 'warning';
    } catch (e: any) {
      updateStep('balance_check', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testTransactionRecord = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('tx_record', { status: 'running', message: 'Checking transaction records...' });
    const start = Date.now();

    try {
      const ref = testDataRef.current.simulationRef;
      if (!ref) {
        updateStep('tx_record', { status: 'skipped', message: 'No simulation reference to check', duration: Date.now() - start });
        return 'warning';
      }

      const { data: tx, error } = await supabaseAdmin
        .from('transactions')
        .select('*')
        .eq('reference_number', ref)
        .maybeSingle();

      const duration = Date.now() - start;

      if (error) {
        updateStep('tx_record', { status: 'error', message: `DB error: ${error.message}`, duration });
        return 'error';
      }

      if (!tx) {
        updateStep('tx_record', {
          status: 'error',
          message: `Transaction not found for ref: ${ref}`,
          details: { reference: ref },
          duration,
        });
        return 'error';
      }

      const isValid = tx.user_id === testDataRef.current.userId &&
                       tx.transaction_type === 'topup' &&
                       tx.status === 'completed' &&
                       Number(tx.amount) === (parseFloat(testAmount) || 10);

      updateStep('tx_record', {
        status: isValid ? 'success' : 'warning',
        message: isValid ? `Transaction found: ${tx.reference_number}` : 'Transaction found but data mismatch',
        details: {
          id: tx.id,
          userId: tx.user_id,
          amount: tx.amount,
          type: tx.transaction_type,
          status: tx.status,
          reference: tx.reference_number,
          description: tx.description,
          createdAt: tx.created_at,
          userIdMatch: tx.user_id === testDataRef.current.userId,
          amountMatch: Number(tx.amount) === (parseFloat(testAmount) || 10),
        },
        duration,
      });
      return isValid ? 'success' : 'warning';
    } catch (e: any) {
      updateStep('tx_record', { status: 'error', message: e.message, duration: Date.now() - start });
      return 'error';
    }
  };

  const testWebhookCallback = async (): Promise<'success' | 'warning' | 'error'> => {
    updateStep('webhook_test', { status: 'running', message: 'Testing webhook callback processing...' });
    const start = Date.now();

    try {
      // Create a test topup request first
      const testRef = `WBTEST${Date.now()}`;
      const amount = parseFloat(testAmount) || 10;

      const { data: topup, error: insertError } = await supabaseAdmin
        .from('topup_requests')
        .insert({
          user_id: testDataRef.current.userId,
          amount: amount,
          payment_reference: testRef,
          payment_method: 'webhook_test',
          status: 'pending',
          provider_response: { test: true },
        })
        .select()
        .single();

      if (insertError || !topup) {
        updateStep('webhook_test', {
          status: 'error',
          message: `Failed to create test topup: ${insertError?.message || 'Unknown error'}`,
          duration: Date.now() - start,
        });
        return 'error';
      }

      // Now simulate webhook call
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'webhook',
        bill_no: 'TEST-BILL-' + Date.now(),
        ref1: testRef,
        amount: amount.toFixed(2),
        status: '4',
        paid: '1',
      }, { timeoutMs: 15000, retries: 1 });

      const duration = Date.now() - start;

      if (error) {
        const isNetwork = error.message?.includes('not deployed') || error.message?.includes('unavailable');
        updateStep('webhook_test', {
          status: isNetwork ? 'warning' : 'error',
          message: isNetwork ? 'Edge function unavailable for webhook test' : `Webhook failed: ${error.message}`,
          details: { errorMessage: error.message },
          duration,
        });
        // Clean up test topup
        await supabaseAdmin.from('topup_requests').delete().eq('id', topup.id);
        return isNetwork ? 'warning' : 'error';
      }

      if (data?.success) {
        // Verify topup was marked as completed
        const { data: updatedTopup } = await supabaseAdmin
          .from('topup_requests')
          .select('status')
          .eq('id', topup.id)
          .single();

        const wasProcessed = updatedTopup?.status === 'completed' || data.message?.includes('processed');

        updateStep('webhook_test', {
          status: wasProcessed ? 'success' : 'warning',
          message: wasProcessed
            ? `Webhook processed: ${data.message}, Amount: ${formatCurrency(amount)}`
            : `Webhook responded but status: ${updatedTopup?.status}`,
          details: {
            webhookResponse: data,
            topupStatus: updatedTopup?.status,
            newBalance: data.new_balance,
            testReference: testRef,
            idempotent: data.message?.includes('Already processed'),
          },
          duration,
        });
        return wasProcessed ? 'success' : 'warning';
      } else {
        updateStep('webhook_test', {
          status: 'warning',
          message: data?.error || 'Webhook returned error',
          details: data,
          duration,
        });
        return 'warning';
      }
    } catch (e: any) {
      updateStep('webhook_test', { status: 'error', message: e.message, duration: Date.now() - start });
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
        <Text style={styles.title}>Top-Up Flow Test</Text>
        <Text style={styles.subtitle}>
          End-to-end testing of the RaudhahPay top-up integration
        </Text>
      </View>

      {/* Test Configuration */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Test Configuration</Text>
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>User ID (leave empty for auto-detect)</Text>
          <TextInput
            style={styles.input}
            value={testUserId}
            onChangeText={setTestUserId}
            placeholder="Auto-detect first member user"
            placeholderTextColor={COLORS.textMuted}
            editable={!isRunning}
          />
        </View>
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Test Amount (RM)</Text>
          <TextInput
            style={styles.input}
            value={testAmount}
            onChangeText={setTestAmount}
            placeholder="10"
            placeholderTextColor={COLORS.textMuted}
            keyboardType="decimal-pad"
            editable={!isRunning}
          />
        </View>

        <View style={styles.quickFillRow}>
          <TouchableOpacity style={styles.quickFillButton} onPress={() => setTestAmount('10')} disabled={isRunning}>
            <Text style={styles.quickFillText}>RM 10</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickFillButton} onPress={() => setTestAmount('20')} disabled={isRunning}>
            <Text style={styles.quickFillText}>RM 20</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickFillButton} onPress={() => setTestAmount('50')} disabled={isRunning}>
            <Text style={styles.quickFillText}>RM 50</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickFillButton} onPress={() => setTestAmount('100')} disabled={isRunning}>
            <Text style={styles.quickFillText}>RM 100</Text>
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
            <Text style={[styles.runButtonText, { marginLeft: 8 }]}>Run All Top-Up Tests</Text>
          </View>
        )}
      </TouchableOpacity>

      {/* Overall Result */}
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
            <Text style={[styles.overallTitle, { color: overallResult === 'success' ? COLORS.success : overallResult === 'partial' ? COLORS.warning : COLORS.error }]}>
              {overallResult === 'success' ? 'ALL TESTS PASSED' : overallResult === 'partial' ? 'PASSED WITH WARNINGS' : 'SOME TESTS FAILED'}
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
                    <Ionicons name={getStatusIcon(step.status)} size={16} color={getStatusColor(step.status)} />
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
                <Ionicons name={expandedStep === step.id ? 'chevron-up' : 'chevron-down'} size={16} color={COLORS.textMuted} />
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

      {/* Top-Up Flow Diagram */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Top-Up Flow</Text>
        <View style={styles.flowDiagram}>
          {[
            { icon: 'cash', label: 'User selects amount & bank', color: COLORS.info },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'cloud', label: 'Create bill via RaudhahPay API', color: COLORS.primary },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'globe', label: 'User pays via FPX banking', color: COLORS.secondary },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'notifications', label: 'Webhook callback received', color: COLORS.warning },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'shield-checkmark', label: 'Verify signature & idempotency', color: COLORS.info },
            { icon: 'arrow-down', label: '', color: COLORS.textMuted },
            { icon: 'wallet', label: 'Credit wallet + create transaction', color: COLORS.success },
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
            If "Create Bill" shows mock response, the RAUDHAHPAY_API_KEY secret is not configured in Supabase.
          </Text>
        </View>
        <View style={styles.tipItem}>
          <Ionicons name="information-circle" size={16} color={COLORS.info} />
          <Text style={styles.tipText}>
            The "Direct DB Simulation" test adds real balance to the user's wallet. Use test accounts only.
          </Text>
        </View>
        <View style={styles.tipItem}>
          <Ionicons name="information-circle" size={16} color={COLORS.info} />
          <Text style={styles.tipText}>
            Webhook processing is idempotent - calling it multiple times with the same reference won't double-credit.
          </Text>
        </View>
      </View>

      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: SPACING.lg, paddingTop: 60, paddingBottom: 40 },
  header: { marginBottom: SPACING.xl },
  backButton: { marginBottom: SPACING.md, width: 40, height: 40, justifyContent: 'center' },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '700', marginBottom: SPACING.xs },
  subtitle: { color: COLORS.textSecondary, fontSize: 14, lineHeight: 20 },
  section: { backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.lg },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '600', marginBottom: SPACING.md },
  inputGroup: { marginBottom: SPACING.md },
  inputLabel: { color: COLORS.textSecondary, fontSize: 12, marginBottom: SPACING.xs, fontWeight: '500' },
  input: { backgroundColor: COLORS.background, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, color: COLORS.text, fontSize: 14, borderWidth: 1, borderColor: COLORS.border },
  quickFillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.sm },
  quickFillButton: { backgroundColor: COLORS.secondary + '15', paddingVertical: 6, paddingHorizontal: SPACING.md, borderRadius: BORDER_RADIUS.sm },
  quickFillText: { color: COLORS.secondary, fontSize: 12, fontWeight: '500' },
  runButton: { backgroundColor: COLORS.secondary, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, alignItems: 'center', marginBottom: SPACING.lg },
  runButtonDisabled: { opacity: 0.7 },
  runButtonContent: { flexDirection: 'row', alignItems: 'center' },
  runButtonText: { color: COLORS.primary, fontSize: 16, fontWeight: '700' },
  overallBanner: { flexDirection: 'row', alignItems: 'center', padding: SPACING.lg, borderRadius: BORDER_RADIUS.lg, marginBottom: SPACING.lg },
  overallSuccess: { backgroundColor: COLORS.success + '15', borderWidth: 1, borderColor: COLORS.success + '40' },
  overallPartial: { backgroundColor: COLORS.warning + '15', borderWidth: 1, borderColor: COLORS.warning + '40' },
  overallFailed: { backgroundColor: COLORS.error + '15', borderWidth: 1, borderColor: COLORS.error + '40' },
  overallTextContainer: { marginLeft: SPACING.md, flex: 1 },
  overallTitle: { fontSize: 16, fontWeight: '700' },
  overallSubtitle: { color: COLORS.textSecondary, fontSize: 13, marginTop: 2 },
  stepItem: { paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  stepHeader: { flexDirection: 'row', alignItems: 'flex-start' },
  stepNumberContainer: { width: 28, height: 28, borderRadius: 14, backgroundColor: COLORS.background, justifyContent: 'center', alignItems: 'center', marginRight: SPACING.sm, marginTop: 2 },
  stepNumber: { color: COLORS.textSecondary, fontSize: 12, fontWeight: '700' },
  stepInfo: { flex: 1 },
  stepName: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  stepDescription: { color: COLORS.textMuted, fontSize: 11, marginTop: 1 },
  stepStatusRow: { flexDirection: 'row', alignItems: 'center', marginTop: SPACING.xs, gap: 4 },
  stepMessage: { fontSize: 12, flex: 1 },
  stepDuration: { color: COLORS.textMuted, fontSize: 10, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', marginLeft: SPACING.sm, marginTop: 4 },
  detailsBox: { backgroundColor: COLORS.background, borderRadius: BORDER_RADIUS.sm, padding: SPACING.md, marginTop: SPACING.sm, marginLeft: 36 },
  detailsText: { color: COLORS.textSecondary, fontSize: 10, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', lineHeight: 15 },
  flowDiagram: { alignItems: 'center', gap: 4 },
  flowItem: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  flowLabel: { fontSize: 12, fontWeight: '500' },
  tipItem: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm, marginBottom: SPACING.md },
  tipText: { color: COLORS.textSecondary, fontSize: 12, lineHeight: 18, flex: 1 },
});
