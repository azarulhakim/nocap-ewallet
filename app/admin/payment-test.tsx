
import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, TextInput, Platform, Linking,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDateTime } from '../lib/constants';
import { supabase, supabaseAdmin, invokeEdgeFunction, testEdgeFunction, supabaseUrl } from '../lib/supabase';

const isWeb = Platform.OS === 'web';
const delay = (ms: number) => new Promise(r => setTimeout(r, ms));

interface ChecklistStep {
  id: string;
  name: string;
  description: string;
  status: 'idle' | 'running' | 'success' | 'error' | 'warning' | 'skipped';
  message: string;
  details?: any;
  duration?: number;
}

const initialChecklist: ChecklistStep[] = [
  { id: 'health', name: 'Edge Function Health', description: 'Verify raudhahpay-topup is deployed and healthy', status: 'idle', message: '' },
  { id: 'find_user', name: 'Find Test User', description: 'Select a user for the test top-up', status: 'idle', message: '' },
  { id: 'create_bill', name: 'Create Bill', description: 'Call RaudhahPay API to create a payment bill (RM 1.00)', status: 'idle', message: '' },
  { id: 'payment_url', name: 'Payment URL', description: 'Display payment URL for admin to complete in sandbox', status: 'idle', message: '' },
  { id: 'poll_status', name: 'Poll Payment Status', description: 'Poll RaudhahPay API to check if payment is completed', status: 'idle', message: '' },
  { id: 'webhook_received', name: 'Webhook Received', description: 'Check if RaudhahPay sent a webhook callback', status: 'idle', message: '' },
  { id: 'wallet_credited', name: 'Wallet Credited', description: 'Verify the user wallet was credited with the top-up amount', status: 'idle', message: '' },
  { id: 'transaction_recorded', name: 'Transaction Recorded', description: 'Verify a transaction record was created in the database', status: 'idle', message: '' },
];

export default function PaymentTestScreen() {
  const router = useRouter();
  const [checklist, setChecklist] = useState<ChecklistStep[]>(initialChecklist);
  const [isRunning, setIsRunning] = useState(false);
  const [testAmount, setTestAmount] = useState('1.00');
  const [overrideUserId, setOverrideUserId] = useState('');
  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);
  const [billCode, setBillCode] = useState<string | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const [topupId, setTopupId] = useState<string | null>(null);
  const [isPolling, setIsPolling] = useState(false);
  const [pollCount, setPollCount] = useState(0);
  const [webhookEvents, setWebhookEvents] = useState<any[]>([]);
  const [testUserId, setTestUserId] = useState<string | null>(null);
  const [testUserName, setTestUserName] = useState<string | null>(null);
  const [walletBefore, setWalletBefore] = useState<number | null>(null);
  const [walletAfter, setWalletAfter] = useState<number | null>(null);
  const [overallStatus, setOverallStatus] = useState<'idle' | 'running' | 'waiting' | 'success' | 'failed' | 'partial'>('idle');
  const [logs, setLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [expandedStep, setExpandedStep] = useState<string | null>(null);
  const [environment, setEnvironment] = useState<string>('unknown');
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const abortRef = useRef(false);

  // Diagnostics state
  const [isDiagnosing, setIsDiagnosing] = useState(false);
  const [diagResult, setDiagResult] = useState<any>(null);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [lastErrorDetails, setLastErrorDetails] = useState<any>(null);

  const addLog = useCallback((msg: string) => {
    const ts = new Date().toISOString().split('T')[1].split('.')[0];
    setLogs(prev => [...prev, `[${ts}] ${msg}`]);
  }, []);

  const updateStep = useCallback((id: string, updates: Partial<ChecklistStep>) => {
    setChecklist(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
  }, []);

  const resetTest = useCallback(() => {
    setChecklist(initialChecklist);
    setPaymentUrl(null);
    setBillCode(null);
    setReference(null);
    setTopupId(null);
    setIsPolling(false);
    setPollCount(0);
    setWebhookEvents([]);
    setTestUserId(null);
    setTestUserName(null);
    setWalletBefore(null);
    setWalletAfter(null);
    setOverallStatus('idle');
    setLogs([]);
    setLastErrorDetails(null);
    abortRef.current = false;
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  }, []);

  useEffect(() => {
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, []);

  // =========================================================================
  // DIAGNOSE API - Test all formats
  // =========================================================================
  const runDiagnostics = async () => {
    setIsDiagnosing(true);
    setDiagResult(null);
    setShowDiagnostics(true);
    addLog('=== RUNNING API DIAGNOSTICS ===');
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'diagnose-api',
        amount: parseFloat(testAmount) || 1,
        email: 'test@nocap.live',
        name: 'Diagnostic Test',
        phone: '60123456789',
      }, { timeoutMs: 60000 });
      if (error) {
        addLog(`Diagnostics error: ${error.message}`);
        setDiagResult({ success: false, error: error.message });
      } else {
        setDiagResult(data);
        if (data?.success) {
          addLog(`Diagnostics: Found working format: ${data.working_format}`);
        } else {
          addLog(`Diagnostics: No working format found. Check details.`);
        }
      }
    } catch (e: any) {
      addLog(`Diagnostics exception: ${e.message}`);
      setDiagResult({ success: false, error: e.message });
    } finally {
      setIsDiagnosing(false);
    }
  };

  // Step 1: Health check
  const stepHealth = async (): Promise<boolean> => {
    updateStep('health', { status: 'running', message: 'Checking edge function...' });
    const start = Date.now();
    addLog('Testing raudhahpay-topup edge function...');
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', { health_check: true });
      const dur = Date.now() - start;
      if (error) {
        addLog(`Health check failed: ${error.message}`);
        updateStep('health', { status: 'error', message: error.message, duration: dur });
        return false;
      }
      setEnvironment(data?.environment || 'unknown');
      addLog(`Health OK: ${data?.environment}, API key: ${data?.has_api_key ? 'configured' : 'MISSING'}, Collection: ${data?.collection_code}`);
      updateStep('health', {
        status: data?.has_api_key ? 'success' : 'warning',
        message: `${data?.environment} | API Key: ${data?.has_api_key ? 'Yes' : 'No'} | Collection: ${data?.collection_code}`,
        details: data, duration: dur,
      });
      return true;
    } catch (e: any) {
      updateStep('health', { status: 'error', message: e.message, duration: Date.now() - start });
      return false;
    }
  };

  // Step 2: Find test user
  const stepFindUser = async (): Promise<boolean> => {
    updateStep('find_user', { status: 'running', message: 'Finding test user...' });
    const start = Date.now();
    try {
      let userId = overrideUserId.trim();
      if (userId) {
        const { data: user } = await supabaseAdmin.from('users').select('id, full_name, role').eq('id', userId).single();
        if (!user) {
          updateStep('find_user', { status: 'error', message: 'User not found', duration: Date.now() - start });
          return false;
        }
        const { data: wallet } = await supabaseAdmin.from('wallets').select('balance').eq('user_id', userId).single();
        setTestUserId(userId);
        setTestUserName(user.full_name);
        setWalletBefore(Number(wallet?.balance || 0));
        addLog(`Using override user: ${user.full_name} (${user.role}), Balance: RM ${Number(wallet?.balance || 0).toFixed(2)}`);
        updateStep('find_user', {
          status: 'success', message: `${user.full_name} - Balance: ${formatCurrency(Number(wallet?.balance || 0))}`,
          details: { userId, name: user.full_name, role: user.role, balance: wallet?.balance }, duration: Date.now() - start,
        });
        return true;
      }
      const { data: users } = await supabaseAdmin.from('users').select('id, full_name, role').eq('role', 'member').eq('status', 'active').limit(10);
      if (!users || users.length === 0) {
        addLog('No active member users found');
        updateStep('find_user', { status: 'error', message: 'No active member users found. Create a test user first.', duration: Date.now() - start });
        return false;
      }
      const user = users[0];
      const { data: wallet } = await supabaseAdmin.from('wallets').select('balance').eq('user_id', user.id).single();
      setTestUserId(user.id);
      setTestUserName(user.full_name);
      setWalletBefore(Number(wallet?.balance || 0));
      addLog(`Auto-selected: ${user.full_name}, Balance: RM ${Number(wallet?.balance || 0).toFixed(2)}`);
      updateStep('find_user', {
        status: 'success', message: `${user.full_name} - Balance: ${formatCurrency(Number(wallet?.balance || 0))}`,
        details: { userId: user.id, name: user.full_name, balance: wallet?.balance, autoSelected: true }, duration: Date.now() - start,
      });
      return true;
    } catch (e: any) {
      updateStep('find_user', { status: 'error', message: e.message, duration: Date.now() - start });
      return false;
    }
  };

  // Step 3: Create bill
  const stepCreateBill = async (): Promise<boolean> => {
    updateStep('create_bill', { status: 'running', message: 'Creating payment bill...' });
    const start = Date.now();
    const amount = parseFloat(testAmount) || 1;
    addLog(`Creating bill: user=${testUserId}, amount=RM ${amount.toFixed(2)}`);
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'create-bill',
        user_id: testUserId,
        amount: amount,
        callback_url: 'https://nocap.live/member/payment-callback',
      }, { timeoutMs: 60000 }); // Long timeout for multi-format attempts
      const dur = Date.now() - start;
      if (error) {
        addLog(`Bill creation failed: ${error.message}`);
        updateStep('create_bill', { status: 'error', message: error.message, duration: dur });
        return false;
      }
      if (!data?.success) {
        const errorMsg = data?.error || 'Failed';
        const httpStatus = data?.http_status;
        addLog(`Bill creation returned error (HTTP ${httpStatus}): ${errorMsg}`);
        
        // Store detailed error for display
        setLastErrorDetails({
          error: errorMsg,
          http_status: httpStatus,
          request_body: data?.request_body_sent,
          details: data?.details,
          suggestion: data?.suggestion,
          reference: data?.reference,
        });

        updateStep('create_bill', {
          status: data?.is_mock || data?.simulated ? 'warning' : 'error',
          message: httpStatus ? `HTTP ${httpStatus}: ${errorMsg}` : errorMsg,
          details: {
            error: errorMsg,
            http_status: httpStatus,
            suggestion: data?.suggestion,
            request_body: data?.request_body_sent,
            api_base: data?.api_base,
            collection_code: data?.collection_code,
            attempted_formats: data?.details?.attempted_formats,
          },
          duration: dur,
        });
        if (data?.reference) {
          setReference(data.reference);
          setTopupId(data.topup_id);
        }
        return data?.is_mock || data?.simulated || false;
      }
      setPaymentUrl(data.payment_url || data.paymentUrl);
      setBillCode(data.bill_code || data.billCode);
      setReference(data.reference);
      setTopupId(data.topup_id);
      setLastErrorDetails(null);
      addLog(`Bill created: ${data.bill_code}, URL: ${(data.payment_url || '').substring(0, 60)}...`);
      updateStep('create_bill', {
        status: 'success',
        message: `Bill: ${data.bill_code} | Ref: ${data.reference}`,
        details: { bill_code: data.bill_code, reference: data.reference, topup_id: data.topup_id, payment_url: data.payment_url, environment: data.environment },
        duration: dur,
      });
      return true;
    } catch (e: any) {
      updateStep('create_bill', { status: 'error', message: e.message, duration: Date.now() - start });
      return false;
    }
  };

  // Step 4: Payment URL
  const stepPaymentUrl = async (): Promise<boolean> => {
    const start = Date.now();
    if (paymentUrl) {
      updateStep('payment_url', {
        status: 'success',
        message: 'Payment URL ready - open to complete payment',
        details: { url: paymentUrl }, duration: Date.now() - start,
      });
      addLog(`Payment URL: ${paymentUrl}`);
      return true;
    } else {
      updateStep('payment_url', {
        status: 'warning',
        message: 'No payment URL (mock mode or API key missing). Use "Simulate Success" to continue.',
        duration: Date.now() - start,
      });
      return false;
    }
  };

  // Step 5: Poll for payment status
  const startPolling = useCallback(() => {
    if (!reference) return;
    setIsPolling(true);
    setOverallStatus('waiting');
    updateStep('poll_status', { status: 'running', message: 'Polling for payment completion...' });
    addLog('Starting payment status polling (every 5s)...');
    let count = 0;
    const maxPolls = 60;

    const doPoll = async () => {
      count++;
      setPollCount(count);
      try {
        const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
          action: 'poll-verify',
          reference: reference,
          user_id: testUserId,
        });
        if (error) {
          addLog(`Poll #${count} error: ${error.message}`);
          return;
        }
        addLog(`Poll #${count}: status=${data?.status}`);
        updateStep('poll_status', {
          status: 'running',
          message: `Poll #${count}: ${data?.status || 'unknown'} ${data?.bill_status ? `(bill: ${data.bill_status})` : ''}`,
        });

        if (data?.status === 'completed') {
          setIsPolling(false);
          if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
          updateStep('poll_status', {
            status: 'success',
            message: `Payment confirmed after ${count} poll(s)! New balance: ${data.new_balance ? formatCurrency(Number(data.new_balance)) : 'N/A'}`,
            details: data,
          });
          setWalletAfter(data.new_balance ? Number(data.new_balance) : null);
          addLog(`Payment COMPLETED! New balance: RM ${Number(data.new_balance || 0).toFixed(2)}`);
          await verifyWebhookAndWallet();
          return;
        }
        if (data?.status === 'failed') {
          setIsPolling(false);
          if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
          updateStep('poll_status', { status: 'error', message: 'Payment failed' });
          addLog('Payment FAILED');
          setOverallStatus('failed');
          return;
        }
        if (count >= maxPolls) {
          setIsPolling(false);
          if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
          updateStep('poll_status', { status: 'warning', message: `Polling timeout after ${count} attempts` });
          addLog('Polling timeout');
        }
      } catch (e: any) {
        addLog(`Poll error: ${e.message}`);
      }
    };

    doPoll();
    pollRef.current = setInterval(doPoll, 5000);
  }, [reference, testUserId, addLog, updateStep]);

  // Verify webhook receipt and wallet credit
  const verifyWebhookAndWallet = async () => {
    updateStep('webhook_received', { status: 'running', message: 'Checking for webhook events...' });
    addLog('Checking webhook_events table...');
    await delay(1000);
    try {
      let query = supabase.from('webhook_events').select('*').order('created_at', { ascending: false }).limit(10);
      if (billCode) query = query.eq('bill_code', billCode);
      else if (reference) query = query.eq('payment_reference', reference);
      const { data: events } = await query;
      setWebhookEvents(events || []);
      if (events && events.length > 0) {
        const successEvent = events.find((e: any) => e.processing_status === 'success');
        const walletCredited = events.some((e: any) => e.metadata?.wallet_credited === true);
        addLog(`Found ${events.length} webhook event(s), success: ${!!successEvent}, wallet_credited: ${walletCredited}`);
        updateStep('webhook_received', {
          status: successEvent ? 'success' : 'warning',
          message: `${events.length} event(s) found | ${successEvent ? 'Webhook processed successfully' : 'No successful webhook yet'}`,
          details: { count: events.length, hasSuccess: !!successEvent, walletCredited },
        });
      } else {
        addLog('No webhook events found yet');
        updateStep('webhook_received', {
          status: 'warning',
          message: 'No webhook events found. Payment may have been verified via polling.',
        });
      }
    } catch (e: any) {
      updateStep('webhook_received', { status: 'warning', message: `Could not check: ${e.message}` });
    }

    updateStep('wallet_credited', { status: 'running', message: 'Checking wallet balance...' });
    try {
      const { data: wallet } = await supabaseAdmin.from('wallets').select('balance, total_topup').eq('user_id', testUserId).single();
      const newBalance = Number(wallet?.balance || 0);
      setWalletAfter(newBalance);
      const amount = parseFloat(testAmount) || 1;
      const expectedBalance = (walletBefore || 0) + amount;
      const isCorrect = Math.abs(newBalance - expectedBalance) < 0.01;
      addLog(`Wallet: Before=${(walletBefore || 0).toFixed(2)}, After=${newBalance.toFixed(2)}, Expected=${expectedBalance.toFixed(2)}`);
      updateStep('wallet_credited', {
        status: isCorrect ? 'success' : 'warning',
        message: isCorrect
          ? `Wallet credited: ${formatCurrency(walletBefore || 0)} -> ${formatCurrency(newBalance)} (+${formatCurrency(amount)})`
          : `Balance mismatch: expected ${formatCurrency(expectedBalance)}, got ${formatCurrency(newBalance)}`,
        details: { before: walletBefore, after: newBalance, expected: expectedBalance, amount, totalTopup: wallet?.total_topup },
      });
    } catch (e: any) {
      updateStep('wallet_credited', { status: 'error', message: e.message });
    }

    updateStep('transaction_recorded', { status: 'running', message: 'Checking transaction record...' });
    try {
      const { data: tx } = await supabaseAdmin.from('transactions').select('*')
        .eq('reference_number', reference).eq('transaction_type', 'topup').maybeSingle();
      if (tx) {
        addLog(`Transaction found: ${tx.reference_number}, status=${tx.status}, amount=RM ${Number(tx.amount).toFixed(2)}`);
        updateStep('transaction_recorded', {
          status: tx.status === 'completed' ? 'success' : 'warning',
          message: `Transaction: ${tx.reference_number} | Status: ${tx.status} | Amount: ${formatCurrency(Number(tx.amount))}`,
          details: { id: tx.id, reference: tx.reference_number, status: tx.status, amount: tx.amount, created_at: tx.created_at },
        });
      } else {
        addLog('Transaction record not found');
        updateStep('transaction_recorded', { status: 'warning', message: 'Transaction record not found yet' });
      }
    } catch (e: any) {
      updateStep('transaction_recorded', { status: 'error', message: e.message });
    }

    setChecklist(prev => {
      const hasErrors = prev.some(s => s.status === 'error');
      const allSuccess = prev.every(s => s.status === 'success' || s.status === 'idle');
      setOverallStatus(hasErrors ? 'failed' : allSuccess ? 'success' : 'partial');
      return prev;
    });
    setIsRunning(false);
  };

  // Run the test
  const runTest = async () => {
    if (isRunning) return;
    resetTest();
    setIsRunning(true);
    setOverallStatus('running');
    addLog('=== STARTING RAUDHAHPAY TOP-UP E2E TEST ===');

    const r1 = await stepHealth();
    if (!r1) { setOverallStatus('failed'); setIsRunning(false); return; }

    const r2 = await stepFindUser();
    if (!r2) { setOverallStatus('failed'); setIsRunning(false); return; }

    const r3 = await stepCreateBill();
    if (!r3) { setOverallStatus('failed'); setIsRunning(false); return; }

    await stepPaymentUrl();

    if (paymentUrl) {
      addLog('Waiting for payment completion. Open the payment URL to proceed.');
      setOverallStatus('waiting');
      startPolling();
    } else {
      addLog('No payment URL (mock mode). Simulating success...');
      updateStep('poll_status', { status: 'running', message: 'Simulating payment...' });
      try {
        const { data } = await invokeEdgeFunction('raudhahpay-topup', {
          action: 'simulate-success',
          userId: testUserId,
          amount: parseFloat(testAmount) || 1,
          reference: reference,
        });
        if (data?.success) {
          updateStep('poll_status', { status: 'success', message: `Simulated success! New balance: ${data.newBalance ? formatCurrency(data.newBalance) : 'N/A'}` });
          setWalletAfter(data.newBalance);
          addLog(`Simulation complete. New balance: RM ${Number(data.newBalance || 0).toFixed(2)}`);
          await verifyWebhookAndWallet();
        } else {
          updateStep('poll_status', { status: 'error', message: data?.error || 'Simulation failed' });
          setOverallStatus('failed');
          setIsRunning(false);
        }
      } catch (e: any) {
        updateStep('poll_status', { status: 'error', message: e.message });
        setOverallStatus('failed');
        setIsRunning(false);
      }
    }
  };

  const simulateSuccess = async () => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    setIsPolling(false);
    updateStep('poll_status', { status: 'running', message: 'Simulating payment success...' });
    addLog('Admin triggered simulate-success');
    try {
      const { data } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'simulate-success',
        userId: testUserId,
        amount: parseFloat(testAmount) || 1,
        reference: reference,
      });
      if (data?.success) {
        updateStep('poll_status', { status: 'success', message: `Simulated! Balance: ${data.newBalance ? formatCurrency(data.newBalance) : 'N/A'}` });
        setWalletAfter(data.newBalance);
        await verifyWebhookAndWallet();
      } else {
        updateStep('poll_status', { status: 'error', message: data?.error || 'Failed' });
      }
    } catch (e: any) {
      updateStep('poll_status', { status: 'error', message: e.message });
    }
  };

  const stopPolling = () => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
    setIsPolling(false);
    updateStep('poll_status', { status: 'warning', message: `Polling stopped after ${pollCount} attempt(s)` });
    addLog('Polling stopped by admin');
  };

  const openPaymentUrl = () => {
    if (paymentUrl) {
      if (isWeb) { window.open(paymentUrl, '_blank'); }
      else { Linking.openURL(paymentUrl); }
    }
  };

  const refreshWebhookEvents = async () => {
    try {
      let query = supabase.from('webhook_events').select('*').order('created_at', { ascending: false }).limit(10);
      if (billCode) query = query.eq('bill_code', billCode);
      else if (reference) query = query.eq('payment_reference', reference);
      const { data } = await query;
      setWebhookEvents(data || []);
    } catch (e) { /* ignore */ }
  };

  const getStatusColor = (status: ChecklistStep['status']) => {
    switch (status) {
      case 'success': return COLORS.success;
      case 'error': return COLORS.error;
      case 'warning': return COLORS.warning;
      case 'running': return COLORS.info;
      case 'skipped': return COLORS.textMuted;
      default: return COLORS.textMuted;
    }
  };

  const getStatusIcon = (status: ChecklistStep['status']): string => {
    switch (status) {
      case 'success': return 'checkmark-circle';
      case 'error': return 'close-circle';
      case 'warning': return 'warning';
      case 'running': return 'sync';
      case 'skipped': return 'remove-circle';
      default: return 'ellipsis-horizontal-circle';
    }
  };

  const passCount = checklist.filter(s => s.status === 'success').length;
  const failCount = checklist.filter(s => s.status === 'error').length;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={COLORS.secondary} />
        </TouchableOpacity>
        <View style={styles.headerBadge}>
          <Ionicons name="card" size={14} color="#FFF" />
          <Text style={styles.headerBadgeText}>E2E Top-Up Test</Text>
        </View>
        <Text style={styles.title}>RaudhahPay Payment Test</Text>
        <Text style={styles.subtitle}>
          End-to-end test: Create Bill {'->'} Pay {'->'} Webhook {'->'} Wallet Credit
        </Text>
        {environment !== 'unknown' && (
          <View style={[styles.envBadge, environment === 'sandbox' ? styles.envSandbox : styles.envProduction]}>
            <Text style={styles.envText}>{environment.toUpperCase()}</Text>
          </View>
        )}
      </View>

      {/* Flow Diagram */}
      <View style={styles.flowContainer}>
        {[
          { icon: 'receipt', label: 'Create Bill', active: checklist[2].status === 'success' },
          { icon: 'arrow-forward', label: '' },
          { icon: 'card', label: 'Pay', active: checklist[4].status === 'success' || overallStatus === 'waiting' },
          { icon: 'arrow-forward', label: '' },
          { icon: 'push', label: 'Webhook', active: checklist[5].status === 'success' },
          { icon: 'arrow-forward', label: '' },
          { icon: 'wallet', label: 'Credited', active: checklist[6].status === 'success' },
        ].map((item, i) => (
          <View key={i} style={styles.flowStep}>
            <Ionicons
              name={item.icon as any}
              size={item.icon === 'arrow-forward' ? 14 : 20}
              color={(item as any).active ? COLORS.secondary : COLORS.textMuted}
            />
            {item.label ? <Text style={[styles.flowLabel, (item as any).active && styles.flowLabelActive]}>{item.label}</Text> : null}
          </View>
        ))}
      </View>

      {/* Test Configuration */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="settings-outline" size={18} color={COLORS.text} />
          <Text style={styles.sectionTitle}>Test Configuration</Text>
        </View>
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Test Amount (RM)</Text>
          <View style={styles.amountRow}>
            <TextInput
              style={[styles.input, styles.amountInput, isWeb && { outlineStyle: 'none' } as any]}
              value={testAmount} onChangeText={setTestAmount}
              placeholder="1.00" placeholderTextColor={COLORS.textMuted}
              keyboardType="decimal-pad" editable={!isRunning}
            />
            <View style={styles.quickAmounts}>
              {['1.00', '5.00', '10.00'].map(amt => (
                <TouchableOpacity key={amt}
                  style={[styles.quickAmountBtn, testAmount === amt && styles.quickAmountBtnActive]}
                  onPress={() => setTestAmount(amt)} disabled={isRunning}
                >
                  <Text style={[styles.quickAmountText, testAmount === amt && styles.quickAmountTextActive]}>RM {amt}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>
        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>User ID Override (optional)</Text>
          <TextInput
            style={[styles.input, isWeb && { outlineStyle: 'none' } as any]}
            value={overrideUserId} onChangeText={setOverrideUserId}
            placeholder="Auto-detect active member" placeholderTextColor={COLORS.textMuted}
            editable={!isRunning}
          />
        </View>
      </View>

      {/* Action Buttons */}
      <View style={styles.actionRow}>
        <TouchableOpacity
          style={[styles.runButton, isRunning && styles.runButtonDisabled, { flex: 2 }]}
          onPress={runTest} disabled={isRunning} activeOpacity={0.8}
        >
          {isRunning ? (
            <View style={styles.runButtonContent}>
              <ActivityIndicator color="#FFF" size="small" />
              <Text style={styles.runButtonText}>Running...</Text>
            </View>
          ) : (
            <View style={styles.runButtonContent}>
              <Ionicons name="play-circle" size={22} color="#FFF" />
              <Text style={styles.runButtonText}>Run E2E Test</Text>
            </View>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.diagnoseButton, isDiagnosing && styles.runButtonDisabled]}
          onPress={runDiagnostics} disabled={isDiagnosing} activeOpacity={0.8}
        >
          {isDiagnosing ? (
            <ActivityIndicator color="#FFF" size="small" />
          ) : (
            <View style={styles.runButtonContent}>
              <Ionicons name="bug" size={18} color="#FFF" />
              <Text style={styles.runButtonText}>Diagnose</Text>
            </View>
          )}
        </TouchableOpacity>
      </View>

      {/* Overall Status Banner */}
      {overallStatus !== 'idle' && overallStatus !== 'running' && (
        <View style={[styles.banner,
          overallStatus === 'success' && styles.bannerSuccess,
          overallStatus === 'waiting' && styles.bannerWaiting,
          overallStatus === 'partial' && styles.bannerPartial,
          overallStatus === 'failed' && styles.bannerFailed,
        ]}>
          <Ionicons
            name={overallStatus === 'success' ? 'checkmark-circle' : overallStatus === 'waiting' ? 'hourglass' : overallStatus === 'partial' ? 'warning' : 'close-circle'}
            size={28}
            color={overallStatus === 'success' ? COLORS.success : overallStatus === 'waiting' ? COLORS.info : overallStatus === 'partial' ? COLORS.warning : COLORS.error}
          />
          <View style={styles.bannerTextContainer}>
            <Text style={[styles.bannerTitle, {
              color: overallStatus === 'success' ? COLORS.success : overallStatus === 'waiting' ? COLORS.info : overallStatus === 'partial' ? COLORS.warning : COLORS.error,
            }]}>
              {overallStatus === 'success' ? 'ALL STEPS PASSED' : overallStatus === 'waiting' ? 'WAITING FOR PAYMENT' : overallStatus === 'partial' ? 'PASSED WITH WARNINGS' : 'TEST FAILED'}
            </Text>
            <Text style={styles.bannerSubtitle}>
              {passCount} passed, {failCount} failed
            </Text>
          </View>
        </View>
      )}

      {/* HTTP 400 Error Details */}
      {lastErrorDetails && (
        <View style={styles.errorDetailCard}>
          <View style={styles.errorDetailHeader}>
            <Ionicons name="alert-circle" size={20} color={COLORS.error} />
            <Text style={styles.errorDetailTitle}>
              HTTP {lastErrorDetails.http_status || '400'} Error Details
            </Text>
          </View>
          <Text style={styles.errorDetailMsg}>{lastErrorDetails.error}</Text>
          {lastErrorDetails.suggestion && (
            <View style={styles.suggestionBox}>
              <Ionicons name="bulb" size={16} color={COLORS.warning} />
              <Text style={styles.suggestionText}>{lastErrorDetails.suggestion}</Text>
            </View>
          )}
          {lastErrorDetails.request_body && (
            <View style={styles.codeSection}>
              <Text style={styles.codeSectionTitle}>Request Body Sent:</Text>
              <View style={styles.codeBlock}>
                <Text style={styles.codeText} selectable>
                  {JSON.stringify(lastErrorDetails.request_body, null, 2)}
                </Text>
              </View>
            </View>
          )}
          {lastErrorDetails.details?.attempted_formats && (
            <View style={styles.codeSection}>
              <Text style={styles.codeSectionTitle}>All Formats Attempted:</Text>
              {lastErrorDetails.details.attempted_formats.map((fmt: any, i: number) => (
                <View key={i} style={[styles.formatResult, fmt.success ? styles.formatSuccess : styles.formatFail]}>
                  <View style={styles.formatHeader}>
                    <Ionicons name={fmt.success ? 'checkmark-circle' : 'close-circle'} size={14} color={fmt.success ? COLORS.success : COLORS.error} />
                    <Text style={styles.formatName}>{fmt.format}</Text>
                    <Text style={styles.formatStatus}>HTTP {fmt.status}</Text>
                  </View>
                  {fmt.error && <Text style={styles.formatError}>{fmt.error}</Text>}
                </View>
              ))}
            </View>
          )}
          <TouchableOpacity style={styles.diagnoseLinkBtn} onPress={runDiagnostics}>
            <Ionicons name="bug" size={16} color={COLORS.info} />
            <Text style={styles.diagnoseLinkText}>Run Full API Diagnostics</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Diagnostics Results */}
      {showDiagnostics && diagResult && (
        <View style={styles.section}>
          <TouchableOpacity style={styles.sectionHeader} onPress={() => setShowDiagnostics(!showDiagnostics)}>
            <Ionicons name="bug" size={18} color={diagResult.success ? COLORS.success : COLORS.error} />
            <Text style={styles.sectionTitle}>API Diagnostics</Text>
            <View style={[styles.diagBadge, { backgroundColor: diagResult.success ? COLORS.success + '20' : COLORS.error + '20' }]}>
              <Text style={[styles.diagBadgeText, { color: diagResult.success ? COLORS.success : COLORS.error }]}>
                {diagResult.success ? 'WORKING' : 'FAILING'}
              </Text>
            </View>
          </TouchableOpacity>

          {diagResult.message && (
            <Text style={[styles.diagMessage, { color: diagResult.success ? COLORS.success : COLORS.error }]}>
              {diagResult.message}
            </Text>
          )}

          {/* API Connectivity */}
          {diagResult.api_connectivity && (
            <View style={styles.diagSubsection}>
              <Text style={styles.diagSubtitle}>API Connectivity</Text>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>URL</Text>
                <Text style={styles.diagValue} selectable>{diagResult.api_connectivity.url}</Text>
              </View>
              <View style={styles.diagRow}>
                <Text style={styles.diagLabel}>Status</Text>
                <Text style={[styles.diagValue, { color: diagResult.api_connectivity.success ? COLORS.success : COLORS.error }]}>
                  HTTP {diagResult.api_connectivity.status || 'N/A'} - {diagResult.api_connectivity.success ? 'OK' : diagResult.api_connectivity.error}
                </Text>
              </View>
              {diagResult.api_connectivity.collections && (
                <View style={styles.diagRow}>
                  <Text style={styles.diagLabel}>Collections</Text>
                  <Text style={styles.diagValue}>{JSON.stringify(diagResult.api_connectivity.collections).substring(0, 100)}</Text>
                </View>
              )}
            </View>
          )}

          {/* Environment */}
          {diagResult.environment && (
            <View style={styles.diagSubsection}>
              <Text style={styles.diagSubtitle}>Environment</Text>
              {Object.entries(diagResult.environment).map(([key, val]: [string, any]) => (
                <View key={key} style={styles.diagRow}>
                  <Text style={styles.diagLabel}>{key}</Text>
                  <Text style={styles.diagValue}>{String(val)}</Text>
                </View>
              ))}
            </View>
          )}

          {/* Format Results */}
          {diagResult.format_results && diagResult.format_results.length > 0 && (
            <View style={styles.diagSubsection}>
              <Text style={styles.diagSubtitle}>Format Test Results</Text>
              {diagResult.format_results.map((fmt: any, i: number) => (
                <View key={i} style={[styles.formatResult, fmt.success ? styles.formatSuccess : styles.formatFail]}>
                  <View style={styles.formatHeader}>
                    <Ionicons name={fmt.success ? 'checkmark-circle' : 'close-circle'} size={16} color={fmt.success ? COLORS.success : COLORS.error} />
                    <Text style={[styles.formatName, { flex: 1 }]}>{fmt.format}</Text>
                    <Text style={styles.formatStatus}>HTTP {fmt.http_status || 'N/A'}</Text>
                  </View>
                  {fmt.error && <Text style={styles.formatError} numberOfLines={3}>{fmt.error}</Text>}
                  {fmt.error_details && (
                    <View style={styles.codeBlock}>
                      <Text style={styles.codeText} selectable>{JSON.stringify(fmt.error_details, null, 2)}</Text>
                    </View>
                  )}
                  {fmt.request_body && (
                    <View style={[styles.codeBlock, { marginTop: 4 }]}>
                      <Text style={[styles.codeText, { color: '#89B4FA' }]}>Request body:</Text>
                      <Text style={styles.codeText} selectable>{JSON.stringify(fmt.request_body, null, 2)}</Text>
                    </View>
                  )}
                  {fmt.bill_data && (
                    <View style={[styles.codeBlock, { marginTop: 4 }]}>
                      <Text style={[styles.codeText, { color: '#A6E3A1' }]}>Bill created:</Text>
                      <Text style={styles.codeText} selectable>{JSON.stringify(fmt.bill_data, null, 2)}</Text>
                    </View>
                  )}
                </View>
              ))}
            </View>
          )}

          {/* Recommendations */}
          {diagResult.recommendations && (
            <View style={styles.diagSubsection}>
              <Text style={styles.diagSubtitle}>Recommendations</Text>
              {diagResult.recommendations.map((rec: string, i: number) => (
                <View key={i} style={styles.recItem}>
                  <Text style={styles.recBullet}>{i + 1}.</Text>
                  <Text style={styles.recText}>{rec}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      )}

      {/* Payment URL Card */}
      {paymentUrl && (
        <View style={styles.paymentUrlCard}>
          <View style={styles.paymentUrlHeader}>
            <Ionicons name="link" size={20} color={COLORS.primary} />
            <Text style={styles.paymentUrlTitle}>Payment URL</Text>
          </View>
          <Text style={styles.paymentUrlText} numberOfLines={2} selectable>{paymentUrl}</Text>
          <View style={styles.paymentUrlActions}>
            <TouchableOpacity style={styles.openUrlBtn} onPress={openPaymentUrl}>
              <Ionicons name="open-outline" size={16} color="#FFF" />
              <Text style={styles.openUrlText}>Open Payment Page</Text>
            </TouchableOpacity>
            {isPolling && (
              <TouchableOpacity style={styles.stopPollBtn} onPress={stopPolling}>
                <Ionicons name="stop-circle" size={16} color={COLORS.error} />
                <Text style={[styles.openUrlText, { color: COLORS.error }]}>Stop Polling</Text>
              </TouchableOpacity>
            )}
          </View>
          {isPolling && (
            <View style={styles.pollingIndicator}>
              <ActivityIndicator size="small" color={COLORS.info} />
              <Text style={styles.pollingText}>Polling for payment... (#{pollCount})</Text>
            </View>
          )}
        </View>
      )}

      {/* Simulate Success Button */}
      {overallStatus === 'waiting' && reference && (
        <TouchableOpacity style={styles.simulateBtn} onPress={simulateSuccess}>
          <Ionicons name="flash" size={18} color="#FFF" />
          <Text style={styles.simulateBtnText}>Simulate Payment Success</Text>
        </TouchableOpacity>
      )}

      {/* Checklist */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="list" size={18} color={COLORS.text} />
          <Text style={styles.sectionTitle}>Test Checklist ({passCount}/{checklist.length})</Text>
        </View>
        {checklist.map((step, idx) => (
          <TouchableOpacity key={step.id}
            style={[styles.stepItem, idx === checklist.length - 1 && { borderBottomWidth: 0 }]}
            onPress={() => setExpandedStep(expandedStep === step.id ? null : step.id)}
            activeOpacity={0.7}
          >
            <View style={styles.stepHeader}>
              <View style={[styles.stepIcon, { backgroundColor: getStatusColor(step.status) + '20' }]}>
                {step.status === 'running' ? (
                  <ActivityIndicator size="small" color={COLORS.info} />
                ) : (
                  <Ionicons name={getStatusIcon(step.status) as any} size={18} color={getStatusColor(step.status)} />
                )}
              </View>
              <View style={styles.stepInfo}>
                <Text style={styles.stepName}>{step.name}</Text>
                <Text style={styles.stepDesc}>{step.description}</Text>
                {step.message ? (
                  <Text style={[styles.stepMessage, { color: getStatusColor(step.status) }]} numberOfLines={2}>{step.message}</Text>
                ) : null}
              </View>
              {step.details && (
                <Ionicons name={expandedStep === step.id ? 'chevron-up' : 'chevron-down'} size={14} color={COLORS.textMuted} />
              )}
            </View>
            {expandedStep === step.id && step.details && (
              <View style={styles.detailsBox}>
                <Text style={styles.detailsText}>{JSON.stringify(step.details, null, 2)}</Text>
              </View>
            )}
          </TouchableOpacity>
        ))}
      </View>

      {/* Webhook Event Chain */}
      {webhookEvents.length > 0 && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="git-network" size={18} color={COLORS.primary} />
            <Text style={styles.sectionTitle}>Webhook Event Chain ({webhookEvents.length})</Text>
            <TouchableOpacity onPress={refreshWebhookEvents} style={{ marginLeft: 'auto' }}>
              <Ionicons name="refresh" size={18} color={COLORS.primary} />
            </TouchableOpacity>
          </View>
          {webhookEvents.map((evt, idx) => (
            <View key={evt.id} style={styles.webhookEvent}>
              <View style={styles.webhookEventHeader}>
                <View style={[styles.webhookDot, {
                  backgroundColor: evt.processing_status === 'success' ? COLORS.success : evt.processing_status === 'failed' ? COLORS.error : COLORS.warning,
                }]} />
                <Text style={styles.webhookEventType}>{evt.event_type}</Text>
                <Text style={styles.webhookEventTime}>{formatDateTime(evt.created_at)}</Text>
              </View>
              <View style={styles.webhookEventDetails}>
                <Text style={styles.webhookDetail}>Status: <Text style={{ fontWeight: '600' }}>{evt.processing_status}</Text></Text>
                {evt.bill_code && <Text style={styles.webhookDetail}>Bill: {evt.bill_code}</Text>}
                {evt.metadata?.status_id && <Text style={styles.webhookDetail}>Payment Status: {evt.metadata.status_id}</Text>}
                {evt.signature_valid !== null && (
                  <Text style={[styles.webhookDetail, { color: evt.signature_valid ? COLORS.success : COLORS.error }]}>
                    Signature: {evt.signature_valid ? 'VALID' : 'INVALID'}
                  </Text>
                )}
                {evt.metadata?.wallet_credited !== undefined && (
                  <Text style={[styles.webhookDetail, { color: evt.metadata.wallet_credited ? COLORS.success : COLORS.textMuted }]}>
                    Wallet Credited: {evt.metadata.wallet_credited ? 'Yes' : 'No'}
                  </Text>
                )}
                {evt.processing_duration_ms && <Text style={styles.webhookDetail}>Duration: {evt.processing_duration_ms}ms</Text>}
                {evt.error_message && <Text style={[styles.webhookDetail, { color: COLORS.error }]}>Error: {evt.error_message}</Text>}
              </View>
              {idx < webhookEvents.length - 1 && <View style={styles.webhookConnector} />}
            </View>
          ))}
        </View>
      )}

      {/* Wallet Summary */}
      {walletBefore !== null && (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Ionicons name="wallet" size={18} color={COLORS.secondary} />
            <Text style={styles.sectionTitle}>Wallet Summary</Text>
          </View>
          <View style={styles.walletSummary}>
            <View style={styles.walletItem}>
              <Text style={styles.walletLabel}>Before</Text>
              <Text style={styles.walletValue}>{formatCurrency(walletBefore)}</Text>
            </View>
            <Ionicons name="arrow-forward" size={20} color={COLORS.textMuted} />
            <View style={styles.walletItem}>
              <Text style={styles.walletLabel}>After</Text>
              <Text style={[styles.walletValue, { color: COLORS.success }]}>
                {walletAfter !== null ? formatCurrency(walletAfter) : '...'}
              </Text>
            </View>
            <View style={styles.walletItem}>
              <Text style={styles.walletLabel}>Change</Text>
              <Text style={[styles.walletValue, { color: COLORS.success }]}>
                {walletAfter !== null ? `+${formatCurrency(walletAfter - walletBefore)}` : '...'}
              </Text>
            </View>
          </View>
        </View>
      )}

      {/* Quick Links */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Ionicons name="link" size={18} color={COLORS.text} />
          <Text style={styles.sectionTitle}>Related Pages</Text>
        </View>
        {[
          { title: 'Webhook Logs', desc: 'View all webhook callbacks', route: '/admin/webhook-logs', icon: 'document-text' },
          { title: 'RaudhahPay Config', desc: 'Configuration & diagnostics', route: '/admin/raudhahpay-config', icon: 'settings' },
          { title: 'Top-Up Management', desc: 'Manage all top-up requests', route: '/admin/topup-management', icon: 'cash' },
        ].map((link, i) => (
          <TouchableOpacity key={i} style={styles.linkItem} onPress={() => router.push(link.route as any)}>
            <View style={styles.linkIcon}>
              <Ionicons name={link.icon as any} size={18} color={COLORS.primary} />
            </View>
            <View style={styles.linkContent}>
              <Text style={styles.linkTitle}>{link.title}</Text>
              <Text style={styles.linkDesc}>{link.desc}</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
          </TouchableOpacity>
        ))}
      </View>

      {/* Raw Logs */}
      {logs.length > 0 && (
        <View style={styles.section}>
          <TouchableOpacity style={styles.sectionHeader} onPress={() => setShowLogs(!showLogs)}>
            <Ionicons name="terminal" size={18} color={COLORS.text} />
            <Text style={styles.sectionTitle}>Raw Logs ({logs.length})</Text>
            <Ionicons name={showLogs ? 'chevron-up' : 'chevron-down'} size={16} color={COLORS.textMuted} style={{ marginLeft: 'auto' }} />
          </TouchableOpacity>
          {showLogs && (
            <View style={styles.logsContainer}>
              {logs.map((log, i) => (
                <Text key={i} style={[styles.logLine,
                  log.includes('COMPLETED') || log.includes('success') || log.includes('OK') || log.includes('SUCCESS') ? styles.logSuccess : null,
                  log.includes('FAILED') || log.includes('error') || log.includes('failed') || log.includes('Error') ? styles.logError : null,
                  log.includes('===') ? styles.logHeader : null,
                ]}>{log}</Text>
              ))}
            </View>
          )}
        </View>
      )}

      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: SPACING.lg, paddingTop: 60, paddingBottom: 40 },
  header: { marginBottom: SPACING.lg },
  backBtn: { marginBottom: SPACING.md, width: 40, height: 40, justifyContent: 'center' },
  headerBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: COLORS.primary, paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm, alignSelf: 'flex-start', marginBottom: SPACING.sm,
  },
  headerBadgeText: { color: '#FFF', fontSize: 11, fontWeight: '700' },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '700', marginBottom: SPACING.xs },
  subtitle: { color: COLORS.textSecondary, fontSize: 14, lineHeight: 20 },
  envBadge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: BORDER_RADIUS.sm, marginTop: SPACING.sm },
  envSandbox: { backgroundColor: COLORS.warning + '20' },
  envProduction: { backgroundColor: COLORS.error + '20' },
  envText: { fontSize: 11, fontWeight: '700', color: COLORS.warning },
  flowContainer: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg, gap: 6,
    borderWidth: 1, borderColor: COLORS.border,
  },
  flowStep: { alignItems: 'center', gap: 4 },
  flowLabel: { fontSize: 10, color: COLORS.textMuted, fontWeight: '500' },
  flowLabelActive: { color: COLORS.secondary, fontWeight: '700' },
  section: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.border,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.md },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '600' },
  inputGroup: { marginBottom: SPACING.md },
  inputLabel: { color: COLORS.textSecondary, fontSize: 12, marginBottom: SPACING.xs, fontWeight: '500' },
  input: {
    backgroundColor: COLORS.background, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, color: COLORS.text, fontSize: 14,
    borderWidth: 1, borderColor: COLORS.border,
  },
  amountRow: { gap: SPACING.sm },
  amountInput: { fontSize: 18, fontWeight: '600' },
  quickAmounts: { flexDirection: 'row', gap: SPACING.sm },
  quickAmountBtn: {
    backgroundColor: COLORS.background, paddingVertical: 6, paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.sm, borderWidth: 1, borderColor: COLORS.border,
  },
  quickAmountBtnActive: { backgroundColor: COLORS.secondary + '15', borderColor: COLORS.secondary },
  quickAmountText: { color: COLORS.textSecondary, fontSize: 12, fontWeight: '500' },
  quickAmountTextActive: { color: COLORS.secondary, fontWeight: '700' },
  actionRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.lg },
  runButton: {
    backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, alignItems: 'center', flex: 1,
  },
  diagnoseButton: {
    backgroundColor: '#8B5CF6', borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, alignItems: 'center', flex: 1,
  },
  runButtonDisabled: { opacity: 0.7 },
  runButtonContent: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  runButtonText: { color: '#FFF', fontSize: 15, fontWeight: '700' },
  banner: {
    flexDirection: 'row', alignItems: 'center', padding: SPACING.lg,
    borderRadius: BORDER_RADIUS.lg, marginBottom: SPACING.lg, borderWidth: 1,
  },
  bannerSuccess: { backgroundColor: COLORS.success + '12', borderColor: COLORS.success + '40' },
  bannerWaiting: { backgroundColor: COLORS.info + '12', borderColor: COLORS.info + '40' },
  bannerPartial: { backgroundColor: COLORS.warning + '12', borderColor: COLORS.warning + '40' },
  bannerFailed: { backgroundColor: COLORS.error + '12', borderColor: COLORS.error + '40' },
  bannerTextContainer: { marginLeft: SPACING.md, flex: 1 },
  bannerTitle: { fontSize: 16, fontWeight: '700' },
  bannerSubtitle: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  // Error detail card
  errorDetailCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.error + '40',
  },
  errorDetailHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.sm },
  errorDetailTitle: { fontSize: 16, fontWeight: '700', color: COLORS.error },
  errorDetailMsg: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 18, marginBottom: SPACING.md },
  suggestionBox: {
    flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm,
    backgroundColor: COLORS.warning + '12', borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
  },
  suggestionText: { fontSize: 13, color: COLORS.text, flex: 1, lineHeight: 18 },
  codeSection: { marginBottom: SPACING.md },
  codeSectionTitle: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary, marginBottom: SPACING.xs },
  codeBlock: {
    backgroundColor: '#1a1a2e', borderRadius: BORDER_RADIUS.sm,
    padding: SPACING.md, maxHeight: 200,
  },
  codeText: {
    color: '#CDD6F4', fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', lineHeight: 15,
  },
  formatResult: {
    borderRadius: BORDER_RADIUS.md, padding: SPACING.md,
    marginBottom: SPACING.sm, borderWidth: 1,
  },
  formatSuccess: { backgroundColor: COLORS.success + '08', borderColor: COLORS.success + '30' },
  formatFail: { backgroundColor: COLORS.error + '08', borderColor: COLORS.error + '20' },
  formatHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  formatName: { fontSize: 12, fontWeight: '600', color: COLORS.text },
  formatStatus: { fontSize: 11, color: COLORS.textMuted, marginLeft: 'auto' },
  formatError: { fontSize: 11, color: COLORS.error, marginTop: 4, lineHeight: 15 },
  diagnoseLinkBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.info + '12', borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md, borderWidth: 1, borderColor: COLORS.info + '30',
  },
  diagnoseLinkText: { fontSize: 14, fontWeight: '600', color: COLORS.info },
  // Diagnostics
  diagBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: BORDER_RADIUS.sm, marginLeft: 'auto' },
  diagBadgeText: { fontSize: 11, fontWeight: '700' },
  diagMessage: { fontSize: 13, fontWeight: '600', marginBottom: SPACING.md },
  diagSubsection: { marginBottom: SPACING.lg, paddingTop: SPACING.sm, borderTopWidth: 1, borderTopColor: COLORS.border },
  diagSubtitle: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.sm },
  diagRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 4 },
  diagLabel: { fontSize: 12, color: COLORS.textMuted, width: 100 },
  diagValue: { fontSize: 12, color: COLORS.text, flex: 1, textAlign: 'right' },
  recItem: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.xs },
  recBullet: { fontSize: 12, color: COLORS.textMuted, fontWeight: '600', width: 18 },
  recText: { fontSize: 12, color: COLORS.textSecondary, flex: 1, lineHeight: 18 },
  // Payment URL
  paymentUrlCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg,
    borderWidth: 1, borderColor: COLORS.primary + '40',
  },
  paymentUrlHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.sm },
  paymentUrlTitle: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  paymentUrlText: { fontSize: 12, color: COLORS.textSecondary, marginBottom: SPACING.md, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  paymentUrlActions: { flexDirection: 'row', gap: SPACING.sm },
  openUrlBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: COLORS.primary, paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
  },
  stopPollBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: COLORS.error + '15', paddingHorizontal: SPACING.lg, paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md, borderWidth: 1, borderColor: COLORS.error + '30',
  },
  openUrlText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  pollingIndicator: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginTop: SPACING.md },
  pollingText: { fontSize: 12, color: COLORS.info },
  simulateBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: '#8B5CF6', borderRadius: BORDER_RADIUS.lg,
    paddingVertical: SPACING.md, marginBottom: SPACING.lg,
  },
  simulateBtnText: { color: '#FFF', fontSize: 15, fontWeight: '600' },
  stepItem: { paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  stepHeader: { flexDirection: 'row', alignItems: 'flex-start' },
  stepIcon: {
    width: 32, height: 32, borderRadius: 16,
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.sm,
  },
  stepInfo: { flex: 1 },
  stepName: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  stepDesc: { color: COLORS.textMuted, fontSize: 11, marginTop: 1 },
  stepMessage: { fontSize: 12, marginTop: SPACING.xs },
  detailsBox: {
    backgroundColor: COLORS.background, borderRadius: BORDER_RADIUS.sm,
    padding: SPACING.md, marginTop: SPACING.sm, marginLeft: 40,
  },
  detailsText: {
    color: COLORS.textSecondary, fontSize: 10,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', lineHeight: 15,
  },
  webhookEvent: { marginBottom: SPACING.sm, position: 'relative' },
  webhookEventHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  webhookDot: { width: 10, height: 10, borderRadius: 5 },
  webhookEventType: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  webhookEventTime: { fontSize: 11, color: COLORS.textMuted, marginLeft: 'auto' },
  webhookEventDetails: { marginLeft: 22, marginTop: 4 },
  webhookDetail: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 18 },
  webhookConnector: { position: 'absolute', left: 4, top: 22, bottom: -4, width: 2, backgroundColor: COLORS.border },
  walletSummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  walletItem: { alignItems: 'center' },
  walletLabel: { fontSize: 11, color: COLORS.textMuted, marginBottom: 4 },
  walletValue: { fontSize: 18, fontWeight: '700', color: COLORS.text },
  linkItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  linkIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.primary + '12', justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md },
  linkContent: { flex: 1 },
  linkTitle: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  linkDesc: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  logsContainer: { backgroundColor: '#1a1a2e', borderRadius: BORDER_RADIUS.sm, padding: SPACING.md, maxHeight: 300 },
  logLine: { color: '#a0a0b0', fontSize: 10, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', lineHeight: 16, marginBottom: 1 },
  logError: { color: '#ff6b6b' },
  logSuccess: { color: '#51cf66' },
  logHeader: { color: '#74c0fc', fontWeight: '700' },
});
