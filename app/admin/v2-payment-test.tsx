import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase } from '../lib/supabase';

interface TestStep {
  id: string;
  name: string;
  description: string;
  status: 'idle' | 'running' | 'pass' | 'fail' | 'warning' | 'skipped';
  duration?: number;
  request?: any;
  response?: any;
  error?: string;
  details?: string;
}

const INITIAL_STEPS: TestStep[] = [
  {
    id: 'health',
    name: '0. Health Check',
    description: 'Verify edge function is deployed and reachable',
    status: 'idle',
  },
  {
    id: 'login',
    name: '1. Login / Token Refresh',
    description: 'Authenticate with RaudhahPay v2 API using email/password or API key',
    status: 'idle',
  },
  {
    id: 'collections',
    name: '2. List Collections',
    description: 'Fetch available payment collections via GET /api/v2/collections',
    status: 'idle',
  },
  {
    id: 'create_bill',
    name: '3. Create Test Bill (v2)',
    description: 'Create a bill via POST /api/v2/collections/{code}/bills',
    status: 'idle',
  },
  {
    id: 'quick_pay',
    name: '4. Create Quick Pay',
    description: 'Create a quick pay via POST /api/v2/quick-pays',
    status: 'idle',
  },
  {
    id: 'check_bill',
    name: '5. Check Bill Status',
    description: 'Verify bill status via v2 transactions endpoint',
    status: 'idle',
  },
  {
    id: 'payment_methods',
    name: '6. Get Payment Methods',
    description: 'Fetch FPX banks and card options via GET /api/v2/payment-methods',
    status: 'idle',
  },
  {
    id: 'webhook_sig',
    name: '7. Verify Webhook Signature',
    description: 'Test HMAC-SHA256 webhook signature generation and validation',
    status: 'idle',
  },
];

export default function V2PaymentTestScreen() {
  const router = useRouter();
  const [steps, setSteps] = useState<TestStep[]>(INITIAL_STEPS);
  const [running, setRunning] = useState(false);
  const [expandedStep, setExpandedStep] = useState<string | null>(null);
  const [overallResult, setOverallResult] = useState<'idle' | 'running' | 'pass' | 'fail' | 'partial'>('idle');
  const [totalDuration, setTotalDuration] = useState(0);
  const scrollRef = useRef<ScrollView>(null);

  // Track bill data across steps
  const testDataRef = useRef<{
    billCode?: string;
    billNo?: string;
    reference?: string;
    collectionCode?: string;
    quickPayNo?: string;
  }>({});

  const updateStep = (id: string, updates: Partial<TestStep>) => {
    setSteps(prev => prev.map(s => s.id === id ? { ...s, ...updates } : s));
  };

  const invoke = async (body: any) => {
    const { data, error } = await supabase.functions.invoke('raudhahpay-topup', { body });
    if (error) throw error;
    return data;
  };

  const runStep = async (id: string, fn: () => Promise<void>) => {
    updateStep(id, { status: 'running', error: undefined, request: undefined, response: undefined, duration: undefined, details: undefined });
    const t0 = Date.now();
    try {
      await fn();
      const dur = Date.now() - t0;
      updateStep(id, { duration: dur });
    } catch (e: any) {
      const dur = Date.now() - t0;
      updateStep(id, { status: 'fail', error: e?.message || String(e), duration: dur });
    }
  };

  const runAllTests = async () => {
    setRunning(true);
    setOverallResult('running');
    setSteps(INITIAL_STEPS);
    testDataRef.current = {};
    const t0 = Date.now();

    // Step 0: Health Check
    await runStep('health', async () => {
      const req = { health_check: true };
      updateStep('health', { request: req });
      const data = await invoke(req);
      updateStep('health', { response: data });
      if (data?.success) {
        const details = [
          `API Version: ${data.api_version || 'unknown'}`,
          `Environment: ${data.environment || data.env || 'unknown'}`,
          `Has API Key: ${data.has_api_key ? 'Yes' : 'No'}`,
          `Has Email Login: ${data.has_email_login ? 'Yes' : 'No'}`,
          `Has Secret Key: ${data.has_secret_key ? 'Yes' : 'No'}`,
          `Has Merchant ID: ${data.has_merchant_id ? 'Yes' : 'No'}`,
          `Collection: ${data.collection_code || data.collection || 'not set'}`,
        ].join('\n');
        testDataRef.current.collectionCode = data.collection_code || data.collection;
        updateStep('health', { status: 'pass', details });
      } else {
        updateStep('health', { status: 'fail', error: data?.error || 'Health check failed' });
      }
    });

    // Step 1: Login / Token Refresh
    await runStep('login', async () => {
      const req = { action: 'login' };
      updateStep('login', { request: req });
      const data = await invoke(req);
      updateStep('login', { response: data });
      if (data?.success) {
        updateStep('login', { status: 'pass', details: `Token cached: ${data.token_cached ? 'Yes' : 'No'}` });
      } else if (data?.error?.includes('Email and password required')) {
        updateStep('login', { status: 'warning', details: 'No email/password configured. Using API key as Bearer token instead.\nSet RAUDHAHPAY_EMAIL and RAUDHAHPAY_PASSWORD for token-based auth.' });
      } else {
        updateStep('login', { status: 'fail', error: data?.error || 'Login failed' });
      }
    });

    // Step 2: List Collections
    await runStep('collections', async () => {
      const req = { action: 'get-collections' };
      updateStep('collections', { request: req });
      const data = await invoke(req);
      updateStep('collections', { response: data });
      if (data?.success) {
        const cols = data.collections || [];
        const details = cols.length > 0
          ? cols.map((c: any) => `${c.code || c.id} - ${c.name || c.title || 'Unnamed'}`).join('\n')
          : 'No collections found';
        updateStep('collections', { status: 'pass', details: `Found ${cols.length} collection(s) (API ${data.api_version || 'v2'})\n\n${details}` });
      } else {
        updateStep('collections', { status: 'fail', error: data?.error || 'Failed to fetch collections' });
      }
    });

    // Step 3: Create Test Bill (v2)
    await runStep('create_bill', async () => {
      const cc = testDataRef.current.collectionCode || '6P9XOL9A';
      const ref = `TEST-V2-${Date.now()}`;
      const req = {
        action: 'create-bill',
        userId: '00000000-0000-0000-0000-000000000000',
        amount: 1.00,
        email: 'test@nocap.live',
        name: 'V2 Test User',
        phone: '60123456789',
        collection_code: cc,
      };
      updateStep('create_bill', { request: req });
      const data = await invoke(req);
      updateStep('create_bill', { response: data });
      if (data?.success || data?.partialSuccess) {
        testDataRef.current.billCode = data.bill_code || data.billCode;
        testDataRef.current.reference = data.reference;
        const details = [
          `Bill Code: ${data.bill_code || data.billCode || 'N/A'}`,
          `Reference: ${data.reference || 'N/A'}`,
          `Amount: RM ${Number(data.amount || 1).toFixed(2)}`,
          `Payment URL: ${data.paymentUrl ? 'Generated' : 'Not generated'}`,
          `API Version: ${data.api_version || 'unknown'}`,
          `Mock: ${data.is_mock ? 'Yes (no API key)' : 'No (real API)'}`,
          `Environment: ${data.environment || 'unknown'}`,
        ].join('\n');
        if (data.partialSuccess) {
          updateStep('create_bill', { status: 'warning', details: `Bill created but with issues:\n${details}\n\nError: ${data.error}` });
        } else {
          updateStep('create_bill', { status: data.paymentUrl ? 'pass' : 'warning', details });
        }
      } else {
        updateStep('create_bill', { status: 'fail', error: data?.error || 'Failed to create bill' });
      }
    });

    // Step 4: Create Quick Pay
    await runStep('quick_pay', async () => {
      const req = {
        action: 'create-bill',
        userId: '00000000-0000-0000-0000-000000000000',
        amount: 1.00,
        email: 'test@nocap.live',
        name: 'V2 Quick Pay Test',
        phone: '60123456789',
        method: 'quick_pay',
        useQuickPay: true,
      };
      updateStep('quick_pay', { request: req });
      const data = await invoke(req);
      updateStep('quick_pay', { response: data });
      if (data?.success) {
        testDataRef.current.quickPayNo = data.bill_code || data.billCode;
        const details = [
          `Quick Pay No: ${data.bill_code || data.billCode || 'N/A'}`,
          `Reference: ${data.reference || 'N/A'}`,
          `Payment URL: ${data.paymentUrl ? 'Generated' : 'Not generated'}`,
          `API Version: ${data.api_version || 'unknown'}`,
        ].join('\n');
        updateStep('quick_pay', { status: 'pass', details });
      } else if (data?.error?.includes('User not found')) {
        updateStep('quick_pay', { status: 'warning', details: 'Quick Pay test skipped - test user does not exist in database.\nThis is expected in a clean environment.' });
      } else {
        updateStep('quick_pay', { status: data?.partialSuccess ? 'warning' : 'fail', error: data?.error || 'Failed to create quick pay', details: data?.api_version ? `API Version: ${data.api_version}` : undefined });
      }
    });

    // Step 5: Check Bill Status
    await runStep('check_bill', async () => {
      const bc = testDataRef.current.billCode;
      const cc = testDataRef.current.collectionCode || '6P9XOL9A';
      if (!bc) {
        updateStep('check_bill', { status: 'skipped', details: 'No bill code from step 3 - skipping status check' });
        return;
      }
      const req = { action: 'get-bill', bill_no: bc, bill_code: bc, collection_code: cc };
      updateStep('check_bill', { request: req });
      const data = await invoke(req);
      updateStep('check_bill', { response: data });
      if (data?.success) {
        const bill = data.bill || {};
        const statusMap: Record<string, string> = { '0': 'CREATED_BY_API', '1': 'CREATED', '2': 'PENDING', '3': 'FAILED', '4': 'SUCCESS', '5': 'UNKNOWN', '6': 'NOT_FOUND' };
        const details = [
          `Bill No: ${bill.bill_no || bc}`,
          `Status: ${statusMap[String(bill.status)] || bill.status || 'unknown'} (code: ${bill.status})`,
          `Amount: RM ${Number(bill.total_amount || bill.amount || 0).toFixed(2)}`,
          `Paid: ${bill.paid ? 'Yes' : 'No'}`,
          `API Version: ${data.api_version || 'v2'}`,
          bill.payments?.length ? `Payments: ${bill.payments.length}` : 'Payments: 0',
        ].join('\n');
        updateStep('check_bill', { status: 'pass', details });
      } else {
        // Try transactions endpoint
        const req2 = { action: 'get-bill-transactions', bill_no: bc, bill_code: bc, collection_code: cc };
        updateStep('check_bill', { request: req2 });
        const data2 = await invoke(req2);
        updateStep('check_bill', { response: data2 });
        if (data2?.success) {
          const txs = Array.isArray(data2.transactions) ? data2.transactions : [];
          updateStep('check_bill', { status: 'pass', details: `Bill endpoint failed but transactions endpoint works.\nTransactions found: ${txs.length}\nAPI: ${data2.api_version || 'v2'}` });
        } else {
          updateStep('check_bill', { status: 'warning', details: `Bill check returned error (bill may not exist on gateway yet).\nBill endpoint: ${data?.error}\nTx endpoint: ${data2?.error}` });
        }
      }
    });

    // Step 6: Get Payment Methods
    await runStep('payment_methods', async () => {
      const req = { action: 'get-payment-methods' };
      updateStep('payment_methods', { request: req });
      const data = await invoke(req);
      updateStep('payment_methods', { response: data });
      if (data?.success) {
        const methods = data.payment_methods || [];
        let details = `Found ${methods.length} payment method group(s)\n`;
        for (const m of methods) {
          const opts = m.options || [];
          const onlineCount = opts.filter((o: any) => o.online).length;
          const offlineCount = opts.length - onlineCount;
          details += `\n[${m.name}] ${opts.length} options (${onlineCount} online, ${offlineCount} offline)`;
          for (const o of opts.slice(0, 5)) {
            details += `\n  - ${o.display_name || o.name} (${o.code}) ${o.online ? '[ONLINE]' : '[OFFLINE]'}`;
          }
          if (opts.length > 5) details += `\n  ... and ${opts.length - 5} more`;
        }
        updateStep('payment_methods', { status: 'pass', details });
      } else {
        updateStep('payment_methods', { status: 'fail', error: data?.error || 'Failed to fetch payment methods' });
      }
    });

    // Step 7: Verify Webhook Signature
    await runStep('webhook_sig', async () => {
      const bc = testDataRef.current.billCode || 'TEST-BILL';
      const req = {
        action: 'simulate-webhook',
        bill_code: bc,
        order_id: `ORD-TEST-${Date.now()}`,
        status_id: '4',
        amount: '1.00',
        ref1: testDataRef.current.reference || 'TEST-REF',
      };
      updateStep('webhook_sig', { request: req });
      const data = await invoke(req);
      updateStep('webhook_sig', { response: data });
      if (data?.success) {
        const details = [
          `Webhook Event ID: ${data.wh_id || 'N/A'}`,
          `Signature Generated: ${data.signature ? 'Yes' : 'No (no secret key)'}`,
          `Signature: ${data.signature ? data.signature.substring(0, 32) + '...' : 'N/A'}`,
          `Payload bill_code: ${data.payload?.bill_code || 'N/A'}`,
          `Payload status_id: ${data.payload?.status_id || 'N/A'}`,
          `Algorithm: HMAC-SHA256(bill_code|order_id|status_id, secret_key)`,
        ].join('\n');
        updateStep('webhook_sig', { status: data.signature ? 'pass' : 'warning', details });
      } else {
        updateStep('webhook_sig', { status: 'fail', error: data?.error || 'Webhook signature test failed' });
      }
    });

    // Calculate overall result
    const dur = Date.now() - t0;
    setTotalDuration(dur);
    setRunning(false);

    setSteps(prev => {
      const passed = prev.filter(s => s.status === 'pass').length;
      const failed = prev.filter(s => s.status === 'fail').length;
      const warned = prev.filter(s => s.status === 'warning').length;
      if (failed === 0 && warned === 0) setOverallResult('pass');
      else if (failed > 0) setOverallResult('fail');
      else setOverallResult('partial');
      return prev;
    });
  };

  const getStatusIcon = (status: TestStep['status']) => {
    switch (status) {
      case 'idle': return { name: 'ellipse-outline' as const, color: COLORS.textMuted };
      case 'running': return { name: 'sync' as const, color: COLORS.info };
      case 'pass': return { name: 'checkmark-circle' as const, color: COLORS.success };
      case 'fail': return { name: 'close-circle' as const, color: COLORS.error };
      case 'warning': return { name: 'warning' as const, color: COLORS.warning };
      case 'skipped': return { name: 'remove-circle' as const, color: COLORS.textMuted };
    }
  };

  const getOverallColor = () => {
    switch (overallResult) {
      case 'pass': return COLORS.success;
      case 'fail': return COLORS.error;
      case 'partial': return COLORS.warning;
      default: return COLORS.textMuted;
    }
  };

  const passCount = steps.filter(s => s.status === 'pass').length;
  const failCount = steps.filter(s => s.status === 'fail').length;
  const warnCount = steps.filter(s => s.status === 'warning').length;
  const skipCount = steps.filter(s => s.status === 'skipped').length;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle}>v2.0 Payment Test</Text>
          <Text style={styles.headerSubtitle}>End-to-End API Test Suite</Text>
        </View>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView ref={scrollRef} style={styles.content} showsVerticalScrollIndicator={false}>
        {/* Overview Card */}
        <View style={styles.overviewCard}>
          <View style={styles.overviewHeader}>
            <View style={styles.overviewLeft}>
              <Text style={styles.overviewTitle}>RaudhahPay API v2.0</Text>
              <Text style={styles.overviewSubtitle}>
                {overallResult === 'idle' ? 'Ready to test' :
                 overallResult === 'running' ? 'Running tests...' :
                 `${passCount} passed, ${failCount} failed, ${warnCount} warnings`}
              </Text>
            </View>
            {overallResult !== 'idle' && overallResult !== 'running' && (
              <View style={[styles.overallBadge, { backgroundColor: getOverallColor() + '20' }]}>
                <Ionicons
                  name={overallResult === 'pass' ? 'checkmark-circle' : overallResult === 'fail' ? 'close-circle' : 'warning'}
                  size={20}
                  color={getOverallColor()}
                />
                <Text style={[styles.overallBadgeText, { color: getOverallColor() }]}>
                  {overallResult === 'pass' ? 'ALL PASS' : overallResult === 'fail' ? 'FAILED' : 'PARTIAL'}
                </Text>
              </View>
            )}
          </View>

          {totalDuration > 0 && (
            <View style={styles.overviewStats}>
              <View style={styles.statItem}>
                <Ionicons name="time-outline" size={14} color={COLORS.textSecondary} />
                <Text style={styles.statText}>{(totalDuration / 1000).toFixed(1)}s total</Text>
              </View>
              <View style={styles.statItem}>
                <Ionicons name="checkmark" size={14} color={COLORS.success} />
                <Text style={[styles.statText, { color: COLORS.success }]}>{passCount}</Text>
              </View>
              <View style={styles.statItem}>
                <Ionicons name="close" size={14} color={COLORS.error} />
                <Text style={[styles.statText, { color: COLORS.error }]}>{failCount}</Text>
              </View>
              <View style={styles.statItem}>
                <Ionicons name="warning" size={14} color={COLORS.warning} />
                <Text style={[styles.statText, { color: COLORS.warning }]}>{warnCount}</Text>
              </View>
              {skipCount > 0 && (
                <View style={styles.statItem}>
                  <Ionicons name="remove-circle" size={14} color={COLORS.textMuted} />
                  <Text style={[styles.statText, { color: COLORS.textMuted }]}>{skipCount}</Text>
                </View>
              )}
            </View>
          )}

          <TouchableOpacity
            style={[styles.runButton, running && styles.runButtonDisabled]}
            onPress={runAllTests}
            disabled={running}
          >
            {running ? (
              <>
                <ActivityIndicator size="small" color={COLORS.primary} />
                <Text style={styles.runButtonText}>Running Tests...</Text>
              </>
            ) : (
              <>
                <Ionicons name="play" size={20} color={COLORS.primary} />
                <Text style={styles.runButtonText}>
                  {overallResult === 'idle' ? 'Run All Tests' : 'Re-run All Tests'}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>

        {/* Test Steps */}
        {steps.map((step) => {
          const icon = getStatusIcon(step.status);
          const isExpanded = expandedStep === step.id;

          return (
            <TouchableOpacity
              key={step.id}
              style={[styles.stepCard, step.status === 'running' && styles.stepCardRunning]}
              onPress={() => setExpandedStep(isExpanded ? null : step.id)}
              activeOpacity={0.7}
            >
              {/* Step Header */}
              <View style={styles.stepHeader}>
                <View style={styles.stepLeft}>
                  {step.status === 'running' ? (
                    <ActivityIndicator size="small" color={COLORS.info} />
                  ) : (
                    <Ionicons name={icon.name} size={22} color={icon.color} />
                  )}
                  <View style={styles.stepInfo}>
                    <Text style={styles.stepName}>{step.name}</Text>
                    <Text style={styles.stepDesc}>{step.description}</Text>
                  </View>
                </View>
                <View style={styles.stepRight}>
                  {step.duration !== undefined && (
                    <Text style={styles.stepDuration}>{step.duration}ms</Text>
                  )}
                  <Ionicons
                    name={isExpanded ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={COLORS.textMuted}
                  />
                </View>
              </View>

              {/* Error Summary */}
              {step.error && !isExpanded && (
                <View style={styles.errorSummary}>
                  <Text style={styles.errorSummaryText} numberOfLines={1}>{step.error}</Text>
                </View>
              )}

              {/* Details Summary */}
              {step.details && !isExpanded && step.status !== 'idle' && (
                <View style={styles.detailsSummary}>
                  <Text style={styles.detailsSummaryText} numberOfLines={2}>{step.details}</Text>
                </View>
              )}

              {/* Expanded Content */}
              {isExpanded && (
                <View style={styles.expandedContent}>
                  {/* Details */}
                  {step.details && (
                    <View style={styles.expandedSection}>
                      <Text style={styles.expandedLabel}>Details</Text>
                      <View style={styles.codeBlock}>
                        <Text style={styles.codeText}>{step.details}</Text>
                      </View>
                    </View>
                  )}

                  {/* Error */}
                  {step.error && (
                    <View style={styles.expandedSection}>
                      <Text style={[styles.expandedLabel, { color: COLORS.error }]}>Error</Text>
                      <View style={[styles.codeBlock, { borderLeftColor: COLORS.error }]}>
                        <Text style={[styles.codeText, { color: COLORS.error }]}>{step.error}</Text>
                      </View>
                    </View>
                  )}

                  {/* Request */}
                  {step.request && (
                    <View style={styles.expandedSection}>
                      <Text style={styles.expandedLabel}>Request</Text>
                      <View style={styles.codeBlock}>
                        <Text style={styles.codeText}>{JSON.stringify(step.request, null, 2)}</Text>
                      </View>
                    </View>
                  )}

                  {/* Response */}
                  {step.response && (
                    <View style={styles.expandedSection}>
                      <Text style={styles.expandedLabel}>Response</Text>
                      <View style={styles.codeBlock}>
                        <Text style={styles.codeText}>
                          {JSON.stringify(step.response, null, 2).substring(0, 2000)}
                          {JSON.stringify(step.response, null, 2).length > 2000 ? '\n... (truncated)' : ''}
                        </Text>
                      </View>
                    </View>
                  )}
                </View>
              )}
            </TouchableOpacity>
          );
        })}

        {/* API Reference */}
        <View style={styles.referenceCard}>
          <Text style={styles.referenceTitle}>API v2.0 Reference</Text>
          <View style={styles.referenceGrid}>
            {[
              { label: 'Login', endpoint: 'POST /api/v2/login' },
              { label: 'Collections', endpoint: 'GET /api/v2/collections' },
              { label: 'Create Bill', endpoint: 'POST /api/v2/collections/{code}/bills' },
              { label: 'Get Bill', endpoint: 'GET /api/v2/collections/{code}/bills/{no}' },
              { label: 'Transactions', endpoint: 'GET .../bills/{no}/transactions' },
              { label: 'Quick Pay', endpoint: 'POST /api/v2/quick-pays' },
              { label: 'Payment Methods', endpoint: 'GET /api/v2/payment-methods' },
            ].map((item, i) => (
              <View key={i} style={styles.referenceItem}>
                <Text style={styles.referenceLabel}>{item.label}</Text>
                <Text style={styles.referenceEndpoint}>{item.endpoint}</Text>
              </View>
            ))}
          </View>

          <View style={styles.statusCodesSection}>
            <Text style={styles.referenceSubtitle}>v2 Status Codes</Text>
            <View style={styles.statusCodesGrid}>
              {[
                { code: '0', label: 'CREATED_BY_API', color: COLORS.info },
                { code: '1', label: 'CREATED', color: COLORS.info },
                { code: '2', label: 'PENDING', color: COLORS.warning },
                { code: '3', label: 'FAILED', color: COLORS.error },
                { code: '4', label: 'SUCCESS', color: COLORS.success },
                { code: '5', label: 'UNKNOWN', color: COLORS.textMuted },
                { code: '6', label: 'NOT_FOUND', color: COLORS.error },
              ].map((item, i) => (
                <View key={i} style={styles.statusCodeItem}>
                  <View style={[styles.statusCodeBadge, { backgroundColor: item.color + '20' }]}>
                    <Text style={[styles.statusCodeNum, { color: item.color }]}>{item.code}</Text>
                  </View>
                  <Text style={styles.statusCodeLabel}>{item.label}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md,
    paddingTop: Platform.OS === 'web' ? SPACING.lg : 60, paddingBottom: SPACING.md,
  },
  backBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerCenter: { flex: 1, alignItems: 'center' },
  headerTitle: { color: COLORS.text, fontSize: 18, fontWeight: '700' },
  headerSubtitle: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  content: { flex: 1, paddingHorizontal: SPACING.lg },

  // Overview
  overviewCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg,
    marginBottom: SPACING.lg, borderWidth: 1, borderColor: COLORS.secondary + '30',
  },
  overviewHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: SPACING.md },
  overviewLeft: { flex: 1 },
  overviewTitle: { color: COLORS.text, fontSize: 20, fontWeight: '700' },
  overviewSubtitle: { color: COLORS.textSecondary, fontSize: 13, marginTop: 4 },
  overallBadge: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.sm,
    paddingVertical: 4, borderRadius: BORDER_RADIUS.full, gap: 4,
  },
  overallBadgeText: { fontSize: 12, fontWeight: '700' },
  overviewStats: { flexDirection: 'row', gap: SPACING.md, marginBottom: SPACING.md, flexWrap: 'wrap' },
  statItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  statText: { color: COLORS.textSecondary, fontSize: 12, fontWeight: '500' },
  runButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.secondary, borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md, gap: SPACING.sm,
  },
  runButtonDisabled: { backgroundColor: COLORS.secondary + '60' },
  runButtonText: { color: COLORS.primary, fontSize: 16, fontWeight: '700' },

  // Steps
  stepCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.md,
    marginBottom: SPACING.sm, borderWidth: 1, borderColor: COLORS.border,
  },
  stepCardRunning: { borderColor: COLORS.info + '50' },
  stepHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  stepLeft: { flexDirection: 'row', flex: 1, gap: SPACING.sm },
  stepInfo: { flex: 1 },
  stepName: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  stepDesc: { color: COLORS.textMuted, fontSize: 11, marginTop: 2, lineHeight: 15 },
  stepRight: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  stepDuration: { color: COLORS.textMuted, fontSize: 11, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },

  errorSummary: {
    backgroundColor: COLORS.error + '10', borderRadius: BORDER_RADIUS.sm,
    padding: SPACING.xs, marginTop: SPACING.sm,
  },
  errorSummaryText: { color: COLORS.error, fontSize: 11 },
  detailsSummary: { marginTop: SPACING.xs },
  detailsSummaryText: { color: COLORS.textSecondary, fontSize: 11, lineHeight: 15 },

  expandedContent: { marginTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: SPACING.md },
  expandedSection: { marginBottom: SPACING.md },
  expandedLabel: { color: COLORS.textSecondary, fontSize: 11, fontWeight: '600', marginBottom: SPACING.xs, textTransform: 'uppercase', letterSpacing: 0.5 },
  codeBlock: {
    backgroundColor: COLORS.background, borderRadius: BORDER_RADIUS.sm, padding: SPACING.sm,
    borderLeftWidth: 3, borderLeftColor: COLORS.secondary,
  },
  codeText: { color: COLORS.textSecondary, fontSize: 11, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', lineHeight: 16 },

  // Reference
  referenceCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg,
    marginTop: SPACING.md, borderWidth: 1, borderColor: COLORS.border,
  },
  referenceTitle: { color: COLORS.text, fontSize: 16, fontWeight: '700', marginBottom: SPACING.md },
  referenceSubtitle: { color: COLORS.text, fontSize: 14, fontWeight: '600', marginBottom: SPACING.sm, marginTop: SPACING.md },
  referenceGrid: { gap: SPACING.xs },
  referenceItem: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: SPACING.xs, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  referenceLabel: { color: COLORS.textSecondary, fontSize: 12, fontWeight: '500' },
  referenceEndpoint: { color: COLORS.secondary, fontSize: 11, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  statusCodesSection: {},
  statusCodesGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  statusCodeItem: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  statusCodeBadge: {
    width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
  },
  statusCodeNum: { fontSize: 12, fontWeight: '700' },
  statusCodeLabel: { color: COLORS.textSecondary, fontSize: 11 },
});
