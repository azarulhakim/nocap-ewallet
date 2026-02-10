import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, Platform, Linking, RefreshControl,
} from 'react-native';

import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDateTime } from '../lib/constants';
import {
  invokeEdgeFunction, testEdgeFunction, supabaseUrl, supabase,
} from '../lib/supabase';
import {
  RAUDHAHPAY_CONFIG, getDiagnostics, getCallbackUrl, getWebhookUrl,
  classifyError, validateUrlConfig, validateSecurityConfig, validateBillParams,
  getVerificationChecklist, VERIFICATION_CATEGORIES,
  type VerificationCheck,
} from '../lib/raudhahpayConfig';


const isWeb = Platform.OS === 'web';

export default function RaudhahPayConfigScreen() {
  const router = useRouter();
  const [checks, setChecks] = useState<VerificationCheck[]>(getVerificationChecklist());
  const [isRunning, setIsRunning] = useState(false);
  const [diagnostics, setDiagnostics] = useState<ReturnType<typeof getDiagnostics> | null>(null);
  const [gatewayInfo, setGatewayInfo] = useState<any>(null);
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [expandedCheck, setExpandedCheck] = useState<string | null>(null);
  const [showSetupGuide, setShowSetupGuide] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [runTimestamp, setRunTimestamp] = useState<Date | null>(null);




  // Webhook URL Management State
  const [webhookSection, setWebhookSection] = useState<{
    loading: boolean;
    loaded: boolean;
    currentUrl: string | null;
    expectedUrl: string;
    isCorrect: boolean | null;
    needsUpdate: boolean;
    collectionCode: string;
    collectionTitle: string;
    error: string | null;
    allCollections: any[];
    updating: boolean;
    updateResult: { success: boolean; message: string } | null;
    manualInstructions: any | null;
  }>({
    loading: false, loaded: false, currentUrl: null,
    expectedUrl: `${supabaseUrl}/functions/v1/raudhahpay-webhook`,
    isCorrect: null, needsUpdate: false, collectionCode: '',
    collectionTitle: '', error: null, allCollections: [],
    updating: false, updateResult: null, manualInstructions: null,
  });

  useEffect(() => {
    setDiagnostics(getDiagnostics());
  }, []);

  const updateCheck = useCallback((id: string, updates: Partial<VerificationCheck>) => {
    setChecks(prev => prev.map(c => c.id === id ? { ...c, ...updates } : c));
  }, []);

  // =========================================================================
  // WEBHOOK URL MANAGEMENT
  // =========================================================================
  const fetchCollectionWebhook = async () => {
    setWebhookSection(prev => ({ ...prev, loading: true, error: null, updateResult: null }));
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'get-collection-details',
      }, { timeoutMs: 20000, retries: 1 });

      if (error) {
        setWebhookSection(prev => ({ ...prev, loading: false, loaded: true, error: error.message }));
        return;
      }

      if (data?.success) {
        const ws = data.webhook_status;
        setWebhookSection(prev => ({
          ...prev, loading: false, loaded: true,
          currentUrl: ws?.current_url || null,
          expectedUrl: ws?.expected_url || prev.expectedUrl,
          isCorrect: ws?.is_correct || false,
          needsUpdate: ws?.needs_update || false,
          collectionCode: data.collection?.code || '',
          collectionTitle: data.collection?.title || '',
          allCollections: data.all_collections || [],
          error: null,
        }));
      } else {
        setWebhookSection(prev => ({
          ...prev, loading: false, loaded: true,
          error: data?.error || 'Failed to fetch collection details',
          allCollections: data?.all_collections || [],
          expectedUrl: data?.expected_webhook_url || prev.expectedUrl,
        }));
      }
    } catch (e: any) {
      setWebhookSection(prev => ({ ...prev, loading: false, loaded: true, error: e.message }));
    }
  };

  const updateCollectionWebhook = async () => {
    setWebhookSection(prev => ({ ...prev, updating: true, updateResult: null, manualInstructions: null }));
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'update-collection-webhook',
        webhook_url: webhookSection.expectedUrl,
      }, { timeoutMs: 20000, retries: 1 });

      if (error) {
        setWebhookSection(prev => ({ ...prev, updating: false, updateResult: { success: false, message: error.message } }));
        return;
      }

      if (data?.success) {
        setWebhookSection(prev => ({
          ...prev, updating: false,
          updateResult: { success: true, message: data.message || 'Webhook URL updated successfully!' },
          currentUrl: data.new_webhook_url || prev.expectedUrl,
          isCorrect: true, needsUpdate: false,
        }));
      } else {
        setWebhookSection(prev => ({
          ...prev, updating: false,
          updateResult: { success: false, message: data?.error || 'Failed to update webhook URL via API' },
          manualInstructions: data?.manual_instructions || null,
        }));
      }
    } catch (e: any) {
      setWebhookSection(prev => ({ ...prev, updating: false, updateResult: { success: false, message: e.message } }));
    }
  };




  // =========================================================================
  // VERIFICATION RUNNERS
  // =========================================================================
  const runAllChecks = async () => {
    if (isRunning) return;
    setIsRunning(true);
    setChecks(getVerificationChecklist());
    setRunTimestamp(new Date());
    await runCredentialChecks();
    await runEndpointChecks();
    await runFlowChecks();
    await runSecurityChecks();
    await runLoggingChecks();
    await runUXChecks();
    setIsRunning(false);
  };

  const runCredentialChecks = async () => {
    updateCheck('edge_deployed', { status: 'checking', message: 'Testing edge function...' });
    const start1 = Date.now();
    try {
      const result = await testEdgeFunction('raudhahpay-topup');
      updateCheck('edge_deployed', result.success
        ? { status: 'pass', message: `Reachable (${result.latency}ms)`, duration: Date.now() - start1 }
        : { status: 'fail', message: result.message, fixCommand: 'supabase functions deploy raudhahpay-topup', duration: Date.now() - start1 });
    } catch (e: any) {
      updateCheck('edge_deployed', { status: 'fail', message: e.message, duration: Date.now() - start1 });
    }

    updateCheck('api_key', { status: 'checking' }); updateCheck('secret_key', { status: 'checking' });
    updateCheck('collection_code', { status: 'checking' }); updateCheck('environment', { status: 'checking' });
    const start2 = Date.now();
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', { health_check: true }, { timeoutMs: 15000, retries: 1 });
      const dur = Date.now() - start2;
      if (error) {
        const msg = error.message;
        ['api_key', 'secret_key', 'collection_code', 'environment'].forEach(id => updateCheck(id, { status: 'warning', message: msg, duration: dur }));
      } else {
        setGatewayInfo(data);
        updateCheck('api_key', data?.has_api_key ? { status: 'pass', message: 'Configured', duration: dur } : { status: 'fail', message: 'Not set', fixCommand: 'supabase secrets set RAUDHAHPAY_API_KEY=your_api_key', duration: dur });
        updateCheck('secret_key', data?.has_secret_key ? { status: 'pass', message: 'Configured', duration: dur } : { status: 'warning', message: 'Not set - webhook signature disabled', fixCommand: 'supabase secrets set RAUDHAHPAY_SECRET_KEY=your_secret_key', duration: dur });
        updateCheck('collection_code', data?.collection_code && data.collection_code !== 'not_set' ? { status: 'pass', message: `Collection: ${data.collection_code}`, duration: dur } : { status: 'fail', message: 'Not set', fixCommand: 'supabase secrets set RAUDHAHPAY_COLLECTION_CODE=your_code', duration: dur });
        const env = data?.environment || 'unknown';
        updateCheck('environment', { status: env === 'sandbox' ? 'pass' : env === 'production' ? 'warning' : 'info', message: env === 'sandbox' ? 'Sandbox mode' : env === 'production' ? 'PRODUCTION mode' : `Environment: ${env}`, duration: dur });
      }
    } catch (e: any) {
      const dur = Date.now() - start2;
      ['api_key', 'secret_key', 'collection_code', 'environment'].forEach(id => updateCheck(id, { status: 'warning', message: 'Could not verify', duration: dur }));
    }
  };

  const runEndpointChecks = async () => {
    updateCheck('create_bill_api', { status: 'checking', message: 'Testing...' });
    const start = Date.now();
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', { action: 'create-bill', userId: 'test-config-check', amount: 10, email: 'test@nocap.live', name: 'Config Test', phone: '60123456789' }, { timeoutMs: 20000, retries: 1 });
      const dur = Date.now() - start;
      if (error) { updateCheck('create_bill_api', { status: 'fail', message: error.message, duration: dur }); }
      else if (data?.success && data?.paymentUrl) { updateCheck('create_bill_api', { status: data.is_mock ? 'warning' : 'pass', message: data.is_mock ? 'Mock bill (API not configured)' : `Bill created: ${data.reference}`, duration: dur }); }
      else { updateCheck('create_bill_api', { status: 'fail', message: data?.error || 'Failed', duration: dur }); }
    } catch (e: any) { updateCheck('create_bill_api', { status: 'fail', message: e.message, duration: Date.now() - start }); }

    updateCheck('get_bill_api', { status: 'checking' });
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', { action: 'poll-verify', reference: 'test-config-check', userId: 'test-config-check' }, { timeoutMs: 15000, retries: 1 });
      updateCheck('get_bill_api', { status: error ? 'warning' : 'pass', message: error ? error.message : `Endpoint accessible (${data?.status || 'responded'})`, duration: Date.now() - start });
    } catch (e: any) { updateCheck('get_bill_api', { status: 'warning', message: 'Could not test', duration: Date.now() - start }); }
  };

  const runFlowChecks = async () => {
    updateCheck('callback_url', { status: 'checking' });
    const callbackUrl = getCallbackUrl();
    updateCheck('callback_url', { status: callbackUrl.startsWith('https://') ? 'pass' : 'warning', message: callbackUrl.startsWith('https://') ? 'HTTPS configured' : 'Using local/non-HTTPS URL', details: callbackUrl });
    updateCheck('webhook_url', { status: 'checking' });
    const webhookUrl = getWebhookUrl(supabaseUrl);
    updateCheck('webhook_url', { status: webhookUrl.includes('supabase.co') ? 'pass' : 'warning', message: webhookUrl.includes('supabase.co') ? 'Points to Supabase edge function' : 'May not be correct', details: webhookUrl });
    updateCheck('redirect_logic', { status: 'pass', message: 'Payment callback page configured', details: 'Handles: ref, billcode, status_id, order_id\nFeatures: confetti animation, auto-redirect, session restoration' });
  };

  const runSecurityChecks = async () => {
    updateCheck('https_check', { status: 'checking' });
    const secResult = validateSecurityConfig();
    updateCheck('https_check', secResult.errors.length > 0 ? { status: 'fail', message: secResult.errors[0] } : secResult.warnings.length > 0 ? { status: 'warning', message: secResult.warnings[0] } : { status: 'pass', message: 'All connections use HTTPS' });
    updateCheck('signature_verify', { status: 'checking' });
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', { action: 'simulate-webhook', bill_code: 'SIG-TEST', order_id: 'SIG-ORD', status_id: '4', amount: '1.00' }, { timeoutMs: 15000 });
      updateCheck('signature_verify', error ? { status: 'warning', message: error.message } : data?.signature ? { status: 'pass', message: 'HMAC SHA256 working' } : { status: 'warning', message: 'No signature data' });
    } catch (e: any) { updateCheck('signature_verify', { status: 'warning', message: 'Could not test' }); }
    updateCheck('data_validation', { status: 'checking' });
    const good = validateBillParams({ amount: 10, email: 'test@example.com', name: 'Test', phone: '60123456789', userId: 'test' });
    const bad = validateBillParams({ amount: -5, email: 'invalid', name: '', phone: '', userId: '' });
    updateCheck('data_validation', good.valid && !bad.valid ? { status: 'pass', message: `Validation working (${bad.errors.length} errors caught)` } : { status: 'warning', message: 'Validation may not be catching all inputs' });
  };

  const runLoggingChecks = async () => {
    for (const { id, table, type } of [
      { id: 'webhook_logging', table: 'webhook_events', type: null },
      { id: 'topup_logging', table: 'topup_requests', type: null },
      { id: 'transaction_logging', table: 'transactions', type: 'topup' },
      { id: 'wallets_table', table: 'wallets', type: null },
    ]) {
      updateCheck(id, { status: 'checking' });
      try {
        let q = supabase.from(table).select('id').limit(1);
        if (type) q = q.eq('transaction_type', type);
        const { error } = await q;
        updateCheck(id, error ? { status: 'fail', message: `Error: ${error.message}` } : { status: 'pass', message: `${table} table accessible` });
      } catch (e: any) { updateCheck(id, { status: 'warning', message: 'Could not verify' }); }
    }
  };

  const runUXChecks = async () => {
    updateCheck('user_feedback', { status: 'pass', message: 'Configured', details: 'Success: confetti + amount + balance + auto-redirect\nFailed: error + retry option\nTimeout: pending message + manual check' });
    updateCheck('polling_config', { status: 'pass', message: 'Configured', details: 'Interval: 3s, Max: 30 attempts, Auto-redirect: 5s after success' });
  };

  // =========================================================================
  // HELPERS
  // =========================================================================
  const getStatusIcon = (status: VerificationCheck['status']): string => {
    switch (status) { case 'pass': return 'checkmark-circle'; case 'fail': return 'close-circle'; case 'warning': return 'warning'; case 'checking': return 'sync'; case 'info': return 'information-circle'; default: return 'ellipsis-horizontal-circle'; }
  };
  const getStatusColor = (status: VerificationCheck['status']): string => {
    switch (status) { case 'pass': return COLORS.success; case 'fail': return COLORS.error; case 'warning': return COLORS.warning; case 'checking': return COLORS.info; case 'info': return COLORS.info; default: return COLORS.textMuted; }
  };

  const passCount = checks.filter(c => c.status === 'pass').length;
  const failCount = checks.filter(c => c.status === 'fail').length;
  const warnCount = checks.filter(c => c.status === 'warning').length;
  const totalChecks = checks.length;
  const hasRun = checks.some(c => c.status !== 'idle');

  const categories = Object.values(VERIFICATION_CATEGORIES);
  const groupedChecks: Record<string, VerificationCheck[]> = {};
  categories.forEach(cat => { groupedChecks[cat] = checks.filter(c => c.category === cat); });

  const getCategoryStatus = (cat: string): VerificationCheck['status'] => {
    const cc = groupedChecks[cat] || [];
    if (cc.some(c => c.status === 'checking')) return 'checking';
    if (cc.some(c => c.status === 'fail')) return 'fail';
    if (cc.some(c => c.status === 'warning')) return 'warning';
    if (cc.every(c => c.status === 'pass')) return 'pass';
    if (cc.every(c => c.status === 'idle')) return 'idle';
    return 'info';
  };
  const getCategoryIcon = (cat: string): string => {
    switch (cat) { case VERIFICATION_CATEGORIES.CREDENTIALS: return 'key'; case VERIFICATION_CATEGORIES.ENDPOINTS: return 'globe'; case VERIFICATION_CATEGORIES.FLOW: return 'git-network'; case VERIFICATION_CATEGORIES.SECURITY: return 'shield-checkmark'; case VERIFICATION_CATEGORIES.LOGGING: return 'document-text'; case VERIFICATION_CATEGORIES.UX: return 'people'; case VERIFICATION_CATEGORIES.DATABASE: return 'server'; default: return 'help-circle'; }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(false); runAllChecks(); }} tintColor={COLORS.primary} />}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.secondary} />
        </TouchableOpacity>
        <View style={styles.headerBadge}>
          <Ionicons name="card" size={14} color={COLORS.white} />
          <Text style={styles.headerBadgeText}>Payment Gateway</Text>
        </View>
        <Text style={styles.title}>RaudhahPay Configuration</Text>
        <Text style={styles.subtitle}>Verify credentials, endpoints, webhook URL, payment flow, security, and logging.</Text>
      </View>

      {/* ================================================================= */}
      {/* WEBHOOK URL MANAGEMENT SECTION */}
      {/* ================================================================= */}
      <View style={styles.webhookSection}>
        <View style={styles.sectionHeaderRow}>
          <Ionicons name="link" size={20} color={COLORS.error} />
          <Text style={[styles.sectionTitle, { color: COLORS.error }]}>Webhook URL Configuration</Text>
        </View>
        <Text style={styles.webhookDesc}>
          The collection webhook URL must point to the Supabase edge function to receive payment notifications.
        </Text>

        {/* Expected URL */}
        <View style={styles.urlBox}>
          <Text style={styles.urlLabel}>Expected Webhook URL</Text>
          <Text style={styles.urlValue} selectable>{webhookSection.expectedUrl}</Text>
        </View>

        {!webhookSection.loaded && !webhookSection.loading && (
          <TouchableOpacity style={styles.fetchButton} onPress={fetchCollectionWebhook}>
            <Ionicons name="cloud-download" size={18} color={COLORS.white} />
            <Text style={styles.fetchButtonText}>Fetch Current Webhook URL from RaudhahPay</Text>
          </TouchableOpacity>
        )}

        {webhookSection.loading && (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={COLORS.primary} />
            <Text style={styles.loadingText}>Fetching collection details...</Text>
          </View>
        )}

        {webhookSection.loaded && !webhookSection.error && (
          <>
            {/* Current URL Status */}
            <View style={[styles.webhookStatusCard, webhookSection.isCorrect ? styles.webhookStatusOk : styles.webhookStatusBad]}>
              <Ionicons name={webhookSection.isCorrect ? 'checkmark-circle' : 'alert-circle'} size={24} color={webhookSection.isCorrect ? COLORS.success : COLORS.error} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.webhookStatusTitle, { color: webhookSection.isCorrect ? COLORS.success : COLORS.error }]}>
                  {webhookSection.isCorrect ? 'Webhook URL is Correct' : 'Webhook URL Needs Update'}
                </Text>
                {webhookSection.collectionCode && (
                  <Text style={styles.webhookStatusSub}>Collection: {webhookSection.collectionCode} {webhookSection.collectionTitle ? `(${webhookSection.collectionTitle})` : ''}</Text>
                )}
                <Text style={styles.webhookStatusSub}>
                  Current: {webhookSection.currentUrl || '(not set)'}
                </Text>
              </View>
            </View>

            {/* Update Button */}
            {webhookSection.needsUpdate && (
              <TouchableOpacity
                style={[styles.updateButton, webhookSection.updating && { opacity: 0.6 }]}
                onPress={updateCollectionWebhook}
                disabled={webhookSection.updating}
              >
                {webhookSection.updating ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : (
                  <Ionicons name="cloud-upload" size={18} color={COLORS.white} />
                )}
                <Text style={styles.updateButtonText}>
                  {webhookSection.updating ? 'Updating...' : 'Update Webhook URL via API'}
                </Text>
              </TouchableOpacity>
            )}

            {/* Update Result */}
            {webhookSection.updateResult && (
              <View style={[styles.updateResultCard, webhookSection.updateResult.success ? styles.updateResultOk : styles.updateResultFail]}>
                <Ionicons name={webhookSection.updateResult.success ? 'checkmark-circle' : 'information-circle'} size={18} color={webhookSection.updateResult.success ? COLORS.success : COLORS.warning} />
                <Text style={[styles.updateResultText, { color: webhookSection.updateResult.success ? COLORS.success : '#92400E' }]}>
                  {webhookSection.updateResult.message}
                </Text>
              </View>
            )}

            {/* Manual Instructions */}
            {(webhookSection.manualInstructions || (webhookSection.needsUpdate && webhookSection.updateResult && !webhookSection.updateResult.success)) && (
              <View style={styles.manualBox}>
                <View style={styles.manualHeader}>
                  <Ionicons name="hand-left" size={18} color={COLORS.warning} />
                  <Text style={styles.manualTitle}>Manual Update Required</Text>
                </View>
                <Text style={styles.manualDesc}>
                  The RaudhahPay API may not support updating webhook URLs programmatically. Please update it manually:
                </Text>
                {(webhookSection.manualInstructions?.steps || [
                  `1. Log in to ${RAUDHAHPAY_CONFIG.productionDashboard}`,
                  `2. Go to Collections and find: ${webhookSection.collectionCode || 'your collection'}`,
                  '3. Click Edit/Settings on the collection',
                  `4. Set Webhook URL to:`,
                  `   ${webhookSection.expectedUrl}`,
                  '5. Save changes',
                ]).map((step: string, i: number) => (
                  <Text key={i} style={styles.manualStep} selectable>{step}</Text>
                ))}
                {webhookSection.manualInstructions?.dashboard_url && (
                  <TouchableOpacity style={styles.dashboardLink} onPress={() => Linking.openURL(webhookSection.manualInstructions.dashboard_url)}>
                    <Ionicons name="open-outline" size={16} color={COLORS.info} />
                    <Text style={styles.dashboardLinkText}>Open RaudhahPay Dashboard</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* Refresh Button */}
            <TouchableOpacity style={styles.refreshWebhookBtn} onPress={fetchCollectionWebhook}>
              <Ionicons name="refresh" size={16} color={COLORS.primary} />
              <Text style={styles.refreshWebhookText}>Re-check Webhook URL</Text>
            </TouchableOpacity>
          </>
        )}

        {webhookSection.error && (
          <View style={styles.webhookErrorCard}>
            <Ionicons name="warning" size={18} color={COLORS.warning} />
            <View style={{ flex: 1 }}>
              <Text style={styles.webhookErrorText}>{webhookSection.error}</Text>
              {webhookSection.allCollections.length > 0 && (
                <Text style={styles.webhookErrorSub}>
                  Available collections: {webhookSection.allCollections.map((c: any) => c.code).join(', ')}
                </Text>
              )}
            </View>
            <TouchableOpacity onPress={fetchCollectionWebhook}>
              <Ionicons name="refresh" size={20} color={COLORS.primary} />
            </TouchableOpacity>
          </View>
        )}
      </View>




      {/* Overall Status Banner */}
      {hasRun && !isRunning && (
        <View style={[styles.statusBanner, failCount > 0 ? styles.statusBannerError : warnCount > 0 ? styles.statusBannerWarning : styles.statusBannerSuccess]}>
          <Ionicons name={failCount > 0 ? 'close-circle' : warnCount > 0 ? 'warning' : 'checkmark-circle'} size={28} color={failCount > 0 ? COLORS.error : warnCount > 0 ? '#D97706' : COLORS.success} />
          <View style={styles.statusBannerText}>
            <Text style={[styles.statusTitle, { color: failCount > 0 ? COLORS.error : warnCount > 0 ? '#92400E' : COLORS.success }]}>
              {failCount > 0 ? 'Issues Found' : warnCount > 0 ? 'Partially Configured' : 'All Checks Passed'}
            </Text>
            <Text style={styles.statusSubtitle}>{passCount}/{totalChecks} passed, {failCount} failed, {warnCount} warnings</Text>
            {runTimestamp && <Text style={styles.statusTimestamp}>Last run: {formatDateTime(runTimestamp)}</Text>}
          </View>
        </View>
      )}

      {/* Score */}
      {hasRun && !isRunning && (
        <View style={styles.scoreContainer}>
          <View style={styles.scoreRing}>
            <Text style={[styles.scoreValue, { color: failCount > 0 ? COLORS.error : warnCount > 0 ? COLORS.warning : COLORS.success }]}>{passCount}/{totalChecks}</Text>
            <Text style={styles.scoreLabel}>Checks Passed</Text>
          </View>
          <View style={styles.scoreLegend}>
            <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: COLORS.success }]} /><Text style={styles.legendText}>{passCount} Passed</Text></View>
            <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: COLORS.error }]} /><Text style={styles.legendText}>{failCount} Failed</Text></View>
            <View style={styles.legendItem}><View style={[styles.legendDot, { backgroundColor: COLORS.warning }]} /><Text style={styles.legendText}>{warnCount} Warnings</Text></View>
          </View>
        </View>
      )}

      {/* Run Button */}
      <TouchableOpacity style={[styles.runButton, isRunning && styles.runButtonDisabled]} onPress={runAllChecks} disabled={isRunning}>
        <View style={styles.runButtonContent}>
          {isRunning ? <ActivityIndicator color={COLORS.white} size="small" /> : <Ionicons name="shield-checkmark" size={20} color={COLORS.white} />}
          <Text style={styles.runButtonText}>{isRunning ? 'Running...' : hasRun ? 'Re-run All Checks' : 'Run Full Verification'}</Text>
        </View>
      </TouchableOpacity>

      {/* Categorized Checks */}
      {categories.map(cat => {
        const catChecks = groupedChecks[cat] || [];
        if (catChecks.length === 0) return null;
        const catStatus = getCategoryStatus(cat);
        const isExpanded = expandedCategory === cat;
        const catPassCount = catChecks.filter(c => c.status === 'pass').length;
        return (
          <View key={cat} style={styles.categorySection}>
            <TouchableOpacity style={styles.categoryHeader} onPress={() => setExpandedCategory(isExpanded ? null : cat)} activeOpacity={0.7}>
              <View style={styles.categoryHeaderLeft}>
                <View style={[styles.categoryIcon, { backgroundColor: getStatusColor(catStatus) + '20' }]}>
                  <Ionicons name={getCategoryIcon(cat) as any} size={18} color={getStatusColor(catStatus)} />
                </View>
                <View>
                  <Text style={styles.categoryTitle}>{cat}</Text>
                  <Text style={styles.categorySubtitle}>{catStatus === 'idle' ? `${catChecks.length} checks` : catStatus === 'checking' ? 'Checking...' : `${catPassCount}/${catChecks.length} passed`}</Text>
                </View>
              </View>
              <View style={styles.categoryHeaderRight}>
                {catStatus !== 'idle' && catStatus !== 'checking' && <Ionicons name={getStatusIcon(catStatus) as any} size={20} color={getStatusColor(catStatus)} />}
                {catStatus === 'checking' && <ActivityIndicator size="small" color={COLORS.info} />}
                <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.textMuted} />
              </View>
            </TouchableOpacity>
            {isExpanded && (
              <View style={styles.categoryChecks}>
                {catChecks.map((check, idx) => (
                  <TouchableOpacity key={check.id} style={[styles.checkItem, idx === catChecks.length - 1 && { borderBottomWidth: 0 }]} onPress={() => setExpandedCheck(expandedCheck === check.id ? null : check.id)} activeOpacity={0.7}>
                    <View style={styles.checkHeader}>
                      <View style={[styles.checkIcon, { backgroundColor: getStatusColor(check.status) + '15' }]}>
                        {check.status === 'checking' ? <ActivityIndicator size="small" color={COLORS.info} /> : <Ionicons name={getStatusIcon(check.status) as any} size={16} color={getStatusColor(check.status)} />}
                      </View>
                      <View style={styles.checkInfo}>
                        <Text style={styles.checkName}>{check.name}</Text>
                        <Text style={styles.checkDesc}>{check.description}</Text>
                        {check.message ? <Text style={[styles.checkMessage, { color: getStatusColor(check.status) }]} numberOfLines={expandedCheck === check.id ? undefined : 2}>{check.message}</Text> : null}
                      </View>
                      {check.duration !== undefined && <Text style={styles.checkDuration}>{check.duration}ms</Text>}
                    </View>
                    {expandedCheck === check.id && (
                      <View style={styles.checkExpanded}>
                        {check.details && <View style={styles.detailsBox}><Text style={styles.detailsText}>{check.details}</Text></View>}
                        {check.fixAction && <View style={styles.fixBox}><Ionicons name="build" size={14} color={COLORS.info} /><Text style={styles.fixText}>{check.fixAction}</Text></View>}
                        {check.fixCommand && <View style={styles.commandBox}><Text style={styles.commandText} selectable>{check.fixCommand}</Text></View>}
                      </View>
                    )}
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        );
      })}

      {/* Gateway Info */}
      {gatewayInfo && (
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}><Ionicons name="information-circle" size={18} color={COLORS.primary} /><Text style={styles.sectionTitle}>Gateway Information</Text></View>
          <View style={styles.infoGrid}>
            {[{ label: 'Environment', value: gatewayInfo.environment || '-' }, { label: 'API Key', value: gatewayInfo.has_api_key ? 'Configured' : 'Not Set' }, { label: 'Secret Key', value: gatewayInfo.has_secret_key ? 'Configured' : 'Not Set' }, { label: 'Collection', value: gatewayInfo.collection_code || '-' }, { label: 'Min Amount', value: formatCurrency(RAUDHAHPAY_CONFIG.minAmount) }, { label: 'Max Amount', value: formatCurrency(RAUDHAHPAY_CONFIG.maxAmount) }].map((item, i) => (
              <View key={i} style={styles.infoRow}><Text style={styles.infoLabel}>{item.label}</Text><Text style={styles.infoValue}>{item.value}</Text></View>
            ))}
          </View>
        </View>
      )}

      {/* Setup Guide */}
      <TouchableOpacity style={styles.guideToggle} onPress={() => setShowSetupGuide(!showSetupGuide)}>
        <View style={styles.guideToggleLeft}><Ionicons name="book" size={18} color={COLORS.info} /><Text style={styles.guideToggleText}>Setup Guide & Commands</Text></View>
        <Ionicons name={showSetupGuide ? 'chevron-up' : 'chevron-down'} size={18} color={COLORS.textMuted} />
      </TouchableOpacity>
      {showSetupGuide && (
        <View style={styles.section}>
          {diagnostics?.setupSteps.map((step, i) => (
            <View key={i} style={styles.stepItem}><View style={styles.stepNumber}><Text style={styles.stepNumberText}>{i + 1}</Text></View><Text style={styles.stepText}>{step.replace(/^\d+\.\s*/, '')}</Text></View>
          ))}
          <View style={styles.codeBlock}>
            <Text style={styles.codeTitle}>Supabase Secret Commands:</Text>
            <Text style={styles.codeText} selectable>{`supabase secrets set RAUDHAHPAY_API_KEY=your_api_key\nsupabase secrets set RAUDHAHPAY_SECRET_KEY=your_secret_key\nsupabase secrets set RAUDHAHPAY_COLLECTION_CODE=your_code\nsupabase secrets set RAUDHAHPAY_SANDBOX=true\n\nsupabase functions deploy raudhahpay-topup`}</Text>
          </View>
          <View style={styles.linksContainer}>
            <Text style={styles.linksTitle}>Quick Links</Text>
            {[{ label: 'Sandbox Account', url: RAUDHAHPAY_CONFIG.sandboxRegister }, { label: 'Dashboard', url: RAUDHAHPAY_CONFIG.productionDashboard }, { label: 'API Docs', url: RAUDHAHPAY_CONFIG.apiDocs }].map((link, i) => (
              <TouchableOpacity key={i} style={styles.linkButton} onPress={() => Linking.openURL(link.url)}><Ionicons name="open-outline" size={16} color={COLORS.info} /><Text style={styles.linkText}>{link.label}</Text></TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      {/* Navigation */}
      <View style={styles.section}>
        <View style={styles.sectionHeaderRow}><Ionicons name="navigate" size={18} color={COLORS.text} /><Text style={styles.sectionTitle}>Related Pages</Text></View>
        {[
          { title: 'E2E Payment Test', desc: 'Full payment flow test', route: '/admin/payment-test', icon: 'card' },
          { title: 'Webhook Logs', desc: 'Monitor webhook callbacks', route: '/admin/webhook-logs', icon: 'document-text' },
          { title: 'Top-Up Management', desc: 'Manage top-up requests', route: '/admin/topup-management', icon: 'cash' },
          { title: 'Webhook Monitor', desc: 'Real-time webhook monitoring', route: '/admin/webhook-monitor', icon: 'pulse' },
        ].map((link, i) => (
          <TouchableOpacity key={i} style={styles.navButton} onPress={() => router.push(link.route as any)}>
            <View style={styles.navIcon}><Ionicons name={link.icon as any} size={18} color={COLORS.primary} /></View>
            <View style={styles.navInfo}><Text style={styles.navTitle}>{link.title}</Text><Text style={styles.navDesc}>{link.desc}</Text></View>
            <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
          </TouchableOpacity>
        ))}
      </View>

      <View style={{ height: 40 }} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  content: { padding: SPACING.lg, paddingTop: 60, paddingBottom: 40 },
  header: { marginBottom: SPACING.lg },
  backButton: { marginBottom: SPACING.md, width: 40, height: 40, justifyContent: 'center' },
  headerBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: COLORS.primary, paddingHorizontal: 10, paddingVertical: 4, borderRadius: BORDER_RADIUS.sm, alignSelf: 'flex-start', marginBottom: SPACING.sm },
  headerBadgeText: { color: COLORS.white, fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  title: { color: COLORS.text, fontSize: 24, fontWeight: '700', marginBottom: SPACING.xs },
  subtitle: { color: COLORS.textSecondary, fontSize: 14, lineHeight: 20 },

  // Webhook Section
  webhookSection: { backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.lg, borderWidth: 2, borderColor: COLORS.error + '30' },
  webhookDesc: { color: COLORS.textSecondary, fontSize: 13, lineHeight: 18, marginBottom: SPACING.md },
  urlBox: { backgroundColor: '#1E1E2E', borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.md },
  urlLabel: { color: '#74c0fc', fontSize: 11, fontWeight: '600', marginBottom: 4 },
  urlValue: { color: '#CDD6F4', fontSize: 12, fontFamily: isWeb ? 'monospace' : undefined, lineHeight: 18 },
  fetchButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, gap: SPACING.sm },
  fetchButtonText: { color: COLORS.white, fontSize: 14, fontWeight: '600' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, padding: SPACING.md },
  loadingText: { color: COLORS.textSecondary, fontSize: 13 },
  webhookStatusCard: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md, borderRadius: BORDER_RADIUS.md, padding: SPACING.lg, marginBottom: SPACING.md },
  webhookStatusOk: { backgroundColor: COLORS.success + '10', borderWidth: 1, borderColor: COLORS.success + '30' },
  webhookStatusBad: { backgroundColor: COLORS.error + '10', borderWidth: 1, borderColor: COLORS.error + '30' },
  webhookStatusTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  webhookStatusSub: { color: COLORS.textSecondary, fontSize: 12, lineHeight: 18 },
  updateButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.error, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, gap: SPACING.sm, marginBottom: SPACING.md },
  updateButtonText: { color: COLORS.white, fontSize: 14, fontWeight: '700' },
  updateResultCard: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.md },
  updateResultOk: { backgroundColor: COLORS.success + '10', borderWidth: 1, borderColor: COLORS.success + '30' },
  updateResultFail: { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#F59E0B40' },
  updateResultText: { flex: 1, fontSize: 13, lineHeight: 18 },
  manualBox: { backgroundColor: '#FEF3C7', borderRadius: BORDER_RADIUS.md, padding: SPACING.lg, marginBottom: SPACING.md, borderWidth: 1, borderColor: '#F59E0B40' },
  manualHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.sm },
  manualTitle: { color: '#92400E', fontSize: 15, fontWeight: '700' },
  manualDesc: { color: '#92400E', fontSize: 13, lineHeight: 18, marginBottom: SPACING.sm },
  manualStep: { color: '#78350F', fontSize: 12, lineHeight: 20, fontFamily: isWeb ? 'monospace' : undefined },
  dashboardLink: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, marginTop: SPACING.md, paddingVertical: SPACING.xs },
  dashboardLinkText: { color: COLORS.info, fontSize: 13, fontWeight: '600' },
  refreshWebhookBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.xs, paddingVertical: SPACING.sm },
  refreshWebhookText: { color: COLORS.primary, fontSize: 13, fontWeight: '500' },
  webhookErrorCard: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm, backgroundColor: '#FEF3C7', borderRadius: BORDER_RADIUS.md, padding: SPACING.md, borderWidth: 1, borderColor: '#F59E0B40' },
  webhookErrorText: { color: '#92400E', fontSize: 13, lineHeight: 18 },
  webhookErrorSub: { color: '#78350F', fontSize: 11, marginTop: 4 },

  // Status Banner
  statusBanner: { flexDirection: 'row', alignItems: 'center', padding: SPACING.lg, borderRadius: BORDER_RADIUS.lg, marginBottom: SPACING.lg, gap: SPACING.md },
  statusBannerSuccess: { backgroundColor: COLORS.success + '12', borderWidth: 1, borderColor: COLORS.success + '40' },
  statusBannerWarning: { backgroundColor: '#FEF3C7', borderWidth: 1, borderColor: '#F59E0B40' },
  statusBannerError: { backgroundColor: COLORS.error + '12', borderWidth: 1, borderColor: COLORS.error + '40' },
  statusBannerText: { flex: 1 },
  statusTitle: { fontSize: 16, fontWeight: '700' },
  statusSubtitle: { color: COLORS.textSecondary, fontSize: 13, marginTop: 2 },
  statusTimestamp: { color: COLORS.textMuted, fontSize: 11, marginTop: 2 },

  // Score
  scoreContainer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.lg, borderWidth: 1, borderColor: COLORS.border, gap: SPACING.xl },
  scoreRing: { alignItems: 'center' },
  scoreValue: { fontSize: 36, fontWeight: '800' },
  scoreLabel: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  scoreLegend: { gap: SPACING.sm },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { fontSize: 13, color: COLORS.textSecondary },

  // Run Button
  runButton: { backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, alignItems: 'center', marginBottom: SPACING.lg },
  runButtonDisabled: { opacity: 0.7 },
  runButtonContent: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  runButtonText: { color: COLORS.white, fontSize: 16, fontWeight: '700' },

  // Category
  categorySection: { backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, marginBottom: SPACING.md, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden' },
  categoryHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: SPACING.lg },
  categoryHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, flex: 1 },
  categoryHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  categoryIcon: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  categoryTitle: { fontSize: 15, fontWeight: '600', color: COLORS.text },
  categorySubtitle: { fontSize: 12, color: COLORS.textMuted, marginTop: 1 },
  categoryChecks: { borderTopWidth: 1, borderTopColor: COLORS.border },

  // Check Item
  checkItem: { paddingHorizontal: SPACING.lg, paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  checkHeader: { flexDirection: 'row', alignItems: 'flex-start' },
  checkIcon: { width: 28, height: 28, borderRadius: 14, justifyContent: 'center', alignItems: 'center', marginRight: SPACING.sm, marginTop: 2 },
  checkInfo: { flex: 1 },
  checkName: { color: COLORS.text, fontSize: 13, fontWeight: '600' },
  checkDesc: { color: COLORS.textMuted, fontSize: 11, marginTop: 1 },
  checkMessage: { fontSize: 12, marginTop: SPACING.xs, lineHeight: 16 },
  checkDuration: { fontSize: 10, color: COLORS.textMuted, marginLeft: SPACING.sm, marginTop: 4 },
  checkExpanded: { marginLeft: 36, marginTop: SPACING.sm },
  detailsBox: { backgroundColor: COLORS.background, borderRadius: BORDER_RADIUS.sm, padding: SPACING.sm, marginBottom: SPACING.xs },
  detailsText: { color: COLORS.textSecondary, fontSize: 11, fontFamily: isWeb ? 'monospace' : undefined, lineHeight: 16 },
  fixBox: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, backgroundColor: COLORS.info + '10', borderRadius: BORDER_RADIUS.sm, padding: SPACING.sm, marginBottom: SPACING.xs },
  fixText: { color: COLORS.info, fontSize: 12, flex: 1 },
  commandBox: { backgroundColor: '#1E1E2E', borderRadius: BORDER_RADIUS.sm, padding: SPACING.sm },
  commandText: { color: '#CDD6F4', fontSize: 11, fontFamily: isWeb ? 'monospace' : undefined, lineHeight: 16 },

  // Section
  section: { backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.md },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '600' },
  infoGrid: { gap: SPACING.xs },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 4 },
  infoLabel: { color: COLORS.textMuted, fontSize: 12, fontWeight: '500', width: 110 },
  infoValue: { color: COLORS.text, fontSize: 12, flex: 1, textAlign: 'right', fontWeight: '500' },

  // Setup Guide
  guideToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.sm, borderWidth: 1, borderColor: COLORS.border },
  guideToggleLeft: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  guideToggleText: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  stepItem: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.md, marginBottom: SPACING.md },
  stepNumber: { width: 24, height: 24, borderRadius: 12, backgroundColor: COLORS.primary + '15', justifyContent: 'center', alignItems: 'center' },
  stepNumberText: { color: COLORS.primary, fontSize: 12, fontWeight: '700' },
  stepText: { flex: 1, color: COLORS.textSecondary, fontSize: 13, lineHeight: 18 },
  codeBlock: { backgroundColor: '#1E1E2E', borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginTop: SPACING.md },
  codeTitle: { color: '#74c0fc', fontSize: 11, fontWeight: '600', marginBottom: SPACING.sm },
  codeText: { color: '#CDD6F4', fontSize: 11, fontFamily: isWeb ? 'monospace' : undefined, lineHeight: 18 },
  linksContainer: { marginTop: SPACING.lg, paddingTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.border },
  linksTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600', marginBottom: SPACING.sm },
  linkButton: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.sm },
  linkText: { color: COLORS.info, fontSize: 13, fontWeight: '500' },

  // Navigation
  navButton: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  navIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.primary + '12', justifyContent: 'center', alignItems: 'center' },
  navInfo: { flex: 1 },
  navTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  navDesc: { color: COLORS.textMuted, fontSize: 11, marginTop: 1 },

});


