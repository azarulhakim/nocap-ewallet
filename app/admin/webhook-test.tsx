import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  StatusBar,
  ActivityIndicator,
  Linking,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import { showAlert } from '../lib/crossPlatformAlert';

interface WebhookLog {
  id: string;
  source: string;
  payload: any;
  bill_code: string;
  reference: string;
  status: string;
  is_paid: boolean;
  processed: boolean;
  processed_at: string | null;
  error_message: string | null;
  created_at: string;
}

interface TestBill {
  billCode: string;
  paymentUrl: string;
  reference: string;
  transactionId: string;
  amount: number;
  createdAt: Date;
}

export default function WebhookTestScreen() {
  const { user } = useAppStore();
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [walletBalanceBefore, setWalletBalanceBefore] = useState<number | null>(null);
  const [walletBalanceAfter, setWalletBalanceAfter] = useState<number | null>(null);
  const [currentWalletBalance, setCurrentWalletBalance] = useState<number>(0);
  const [testBill, setTestBill] = useState<TestBill | null>(null);
  const [webhookLogs, setWebhookLogs] = useState<WebhookLog[]>([]);
  const [isMonitoring, setIsMonitoring] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<'idle' | 'pending' | 'completed' | 'failed'>('idle');
  const [statusMessage, setStatusMessage] = useState('');
  const [debugInfo, setDebugInfo] = useState<any>(null);
  const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const [testAmount] = useState(10); // Minimum RM10

  // Fetch current wallet balance
  const fetchWalletBalance = useCallback(async () => {
    if (!user?.id) return 0;
    
    try {
      const { data, error } = await supabase
        .from('wallets')
        .select('balance')
        .eq('user_id', user.id)
        .maybeSingle();
      
      if (error) {
        console.error('Error fetching wallet:', error);
        return 0;
      }
      
      // If no wallet exists, return 0
      if (!data) {
        return 0;
      }
      
      return data?.balance || 0;
    } catch (err) {
      console.error('Wallet fetch error:', err);
      return 0;
    }
  }, [user?.id]);


  // Fetch webhook logs
  const fetchWebhookLogs = useCallback(async (billCode?: string) => {
    try {
      let query = supabase
        .from('webhook_events')
        .select('*')
        .order('created_at', { ascending: false })

        .limit(20);
      
      if (billCode) {
        query = query.or(`bill_code.eq.${billCode},reference.ilike.%${billCode}%`);
      }
      
      const { data, error } = await query;
      
      if (error) {
        console.error('Error fetching webhook logs:', error);
        return [];
      }
      
      return data || [];
    } catch (err) {
      console.error('Webhook logs fetch error:', err);
      return [];
    }
  }, []);

  // Check payment status
  const checkPaymentStatus = useCallback(async () => {
    if (!testBill) return;
    
    try {
      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: {
          action: 'check-status',
          reference: testBill.reference,
          billCode: testBill.billCode,
          userId: user?.id,
        },
      });
      
      if (error) {
        console.error('Check status error:', error);
        return;
      }
      
      if (data?.status === 'completed') {
        setPaymentStatus('completed');
        setStatusMessage('Payment completed successfully!');
        const newBalance = await fetchWalletBalance();
        setWalletBalanceAfter(newBalance);
        setCurrentWalletBalance(newBalance);
        stopMonitoring();
      }
    } catch (err) {
      console.error('Payment status check error:', err);
    }
  }, [testBill, user?.id, fetchWalletBalance]);

  // Start monitoring for webhook
  const startMonitoring = useCallback(() => {
    if (pollingIntervalRef.current) {
      clearInterval(pollingIntervalRef.current);
    }
    
    setIsMonitoring(true);
    
    // Poll every 3 seconds
    pollingIntervalRef.current = setInterval(async () => {
      // Fetch webhook logs
      const logs = await fetchWebhookLogs(testBill?.billCode);
      setWebhookLogs(logs);
      
      // Check if we received a webhook for our bill
      if (testBill) {
        const matchingLog = logs.find(
          log => log.bill_code === testBill.billCode || 
                 log.reference === testBill.reference
        );
        
        if (matchingLog) {
          if (matchingLog.processed && matchingLog.is_paid) {
            setPaymentStatus('completed');
            setStatusMessage('Webhook received and processed! Payment credited.');
            const newBalance = await fetchWalletBalance();
            setWalletBalanceAfter(newBalance);
            setCurrentWalletBalance(newBalance);
            stopMonitoring();
          } else if (matchingLog.error_message) {
            setStatusMessage(`Webhook received but failed: ${matchingLog.error_message}`);
          } else if (matchingLog.is_paid) {
            setStatusMessage('Webhook received, processing...');
          }
        }
      }
      
      // Also check payment status directly
      await checkPaymentStatus();
    }, 3000);
  }, [testBill, fetchWebhookLogs, checkPaymentStatus, fetchWalletBalance]);

  // Stop monitoring
  const stopMonitoring = useCallback(() => {
    if (pollingIntervalRef.current) {
      clearInterval(pollingIntervalRef.current);
      pollingIntervalRef.current = null;
    }
    setIsMonitoring(false);
  }, []);

  // Create test bill
  const createTestBill = async () => {
    if (!user?.id) {
      showAlert('Error', 'User not logged in');
      return;
    }



    
    setLoading(true);
    setPaymentStatus('idle');
    setStatusMessage('');
    setWalletBalanceAfter(null);
    
    try {
      // Get current wallet balance before
      const balanceBefore = await fetchWalletBalance();
      setWalletBalanceBefore(balanceBefore);
      setCurrentWalletBalance(balanceBefore);
      
      // Create bill via edge function
      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: {
          action: 'create-bill',
          userId: user.id,
          amount: testAmount,
          email: user.email || 'test@nocap.app',
          name: user.full_name || 'Test User',
          phone: user.phone || '60123456789',
        },
      });
      
      if (error) {
        throw new Error(error.message || 'Failed to create bill');
      }
      
      if (!data?.success) {
        throw new Error(data?.error || 'Failed to create bill');
      }
      
      const newTestBill: TestBill = {
        billCode: data.billCode,
        paymentUrl: data.paymentUrl,
        reference: data.reference,
        transactionId: data.transactionId,
        amount: data.amount,
        createdAt: new Date(),
      };
      
      setTestBill(newTestBill);
      setPaymentStatus('pending');
      setStatusMessage('Bill created! Click the payment link to proceed.');
      
      // Start monitoring for webhook
      startMonitoring();
      
    } catch (err: any) {
      console.error('Create bill error:', err);
      showAlert('Error', err.message || 'Failed to create test bill');
      setPaymentStatus('failed');
      setStatusMessage(err.message || 'Failed to create test bill');
    } finally {
      setLoading(false);
    }
  };

  // Open payment URL
  const openPaymentUrl = async () => {
    if (!testBill?.paymentUrl) return;
    
    try {
      const canOpen = await Linking.canOpenURL(testBill.paymentUrl);
      if (canOpen) {
        await Linking.openURL(testBill.paymentUrl);
      } else {
        showAlert('Error', 'Cannot open payment URL');
      }
    } catch (err) {
      console.error('Open URL error:', err);
      showAlert('Error', 'Failed to open payment URL');
    }
  };




  // Manual verify payment
  const manualVerifyPayment = async () => {
    if (!testBill) return;
    
    setLoading(true);
    setStatusMessage('Verifying payment with RaudhahPay...');
    
    try {
      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: {
          action: 'manual-verify',
          reference: testBill.reference,
          billCode: testBill.billCode,
          userId: user?.id,
        },
      });
      
      if (error) {
        throw new Error(error.message || 'Verification failed');
      }
      
      if (data?.status === 'completed' || data?.status === 'already_completed') {
        setPaymentStatus('completed');
        setStatusMessage(data.message || 'Payment verified and credited!');
        setWalletBalanceAfter(data.walletBalance);
        setCurrentWalletBalance(data.walletBalance);
        stopMonitoring();
      } else {
        setStatusMessage(data?.message || 'Payment not yet confirmed by bank');
      }
    } catch (err: any) {
      console.error('Manual verify error:', err);
      setStatusMessage(err.message || 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  // Fetch debug info
  const fetchDebugInfo = async () => {
    try {
      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: { action: 'debug' },
      });
      
      if (!error && data) {
        setDebugInfo(data.debug);
      }
    } catch (err) {
      console.error('Debug info error:', err);
    }
  };

  // Reset test
  const resetTest = () => {
    stopMonitoring();
    setTestBill(null);
    setPaymentStatus('idle');
    setStatusMessage('');
    setWalletBalanceBefore(null);
    setWalletBalanceAfter(null);
  };

  // Initial load
  useEffect(() => {
    const init = async () => {
      const balance = await fetchWalletBalance();
      setCurrentWalletBalance(balance);
      const logs = await fetchWebhookLogs();
      setWebhookLogs(logs);
      await fetchDebugInfo();
    };
    init();
    
    return () => {
      stopMonitoring();
    };
  }, []);

  // Refresh handler
  const onRefresh = async () => {
    setRefreshing(true);
    const balance = await fetchWalletBalance();
    setCurrentWalletBalance(balance);
    const logs = await fetchWebhookLogs(testBill?.billCode);
    setWebhookLogs(logs);
    await fetchDebugInfo();
    setRefreshing(false);
  };

  const getStatusColor = () => {
    switch (paymentStatus) {
      case 'completed': return COLORS.success;
      case 'failed': return COLORS.error;
      case 'pending': return COLORS.warning;
      default: return COLORS.textSecondary;
    }
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleString();
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>Webhook Test</Text>
          <Text style={styles.headerSubtitle}>RaudhahPay Integration Test</Text>
        </View>
        <View style={[styles.statusIndicator, { backgroundColor: isMonitoring ? COLORS.success : COLORS.textMuted }]}>
          <Text style={styles.statusIndicatorText}>
            {isMonitoring ? 'MONITORING' : 'IDLE'}
          </Text>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.secondary}
          />
        }
      >
        {/* Current Wallet Balance */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Current Wallet Balance</Text>
          <View style={styles.balanceCard}>
            <Ionicons name="wallet" size={32} color={COLORS.secondary} />
            <Text style={styles.balanceAmount}>{formatCurrency(currentWalletBalance)}</Text>
          </View>
        </View>

        {/* Test Controls */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Test Payment Flow</Text>
          <View style={styles.card}>
            <Text style={styles.cardDescription}>
              Create a test bill for RM{testAmount.toFixed(2)} to verify the complete webhook integration.
              After payment, the webhook should automatically credit your wallet.
            </Text>
            
            {!testBill ? (
              <TouchableOpacity
                style={[styles.primaryButton, loading && styles.buttonDisabled]}
                onPress={createTestBill}
                disabled={loading}
              >
                {loading ? (
                  <ActivityIndicator color={COLORS.primary} />
                ) : (
                  <>
                    <Ionicons name="flash" size={20} color={COLORS.primary} />
                    <Text style={styles.primaryButtonText}>Create Test Bill (RM{testAmount})</Text>
                  </>
                )}
              </TouchableOpacity>
            ) : (
              <View style={styles.testBillInfo}>
                {/* Bill Details */}
                <View style={styles.billDetailRow}>
                  <Text style={styles.billDetailLabel}>Bill Code:</Text>
                  <Text style={styles.billDetailValue}>{testBill.billCode}</Text>
                </View>
                <View style={styles.billDetailRow}>
                  <Text style={styles.billDetailLabel}>Reference:</Text>
                  <Text style={styles.billDetailValue}>{testBill.reference}</Text>
                </View>
                <View style={styles.billDetailRow}>
                  <Text style={styles.billDetailLabel}>Amount:</Text>
                  <Text style={styles.billDetailValue}>{formatCurrency(testBill.amount)}</Text>
                </View>
                <View style={styles.billDetailRow}>
                  <Text style={styles.billDetailLabel}>Created:</Text>
                  <Text style={styles.billDetailValue}>
                    {testBill.createdAt.toLocaleTimeString()}
                  </Text>
                </View>

                {/* Payment URL */}
                <TouchableOpacity
                  style={styles.paymentUrlButton}
                  onPress={openPaymentUrl}
                >
                  <Ionicons name="open-outline" size={20} color={COLORS.text} />
                  <Text style={styles.paymentUrlText}>Open Payment Page</Text>
                </TouchableOpacity>

                {/* Status */}
                <View style={[styles.statusBadge, { backgroundColor: getStatusColor() + '20' }]}>
                  <View style={[styles.statusDot, { backgroundColor: getStatusColor() }]} />
                  <Text style={[styles.statusText, { color: getStatusColor() }]}>
                    {paymentStatus.toUpperCase()}
                  </Text>
                </View>

                {statusMessage ? (
                  <Text style={styles.statusMessage}>{statusMessage}</Text>
                ) : null}

                {/* Action Buttons */}
                <View style={styles.actionButtons}>
                  <TouchableOpacity
                    style={[styles.secondaryButton, loading && styles.buttonDisabled]}
                    onPress={manualVerifyPayment}
                    disabled={loading || paymentStatus === 'completed'}
                  >
                    <Ionicons name="refresh" size={18} color={COLORS.secondary} />
                    <Text style={styles.secondaryButtonText}>Verify Payment</Text>
                  </TouchableOpacity>
                  
                  <TouchableOpacity
                    style={styles.resetButton}
                    onPress={resetTest}
                  >
                    <Ionicons name="close" size={18} color={COLORS.error} />
                    <Text style={styles.resetButtonText}>Reset</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </View>

        {/* Balance Comparison */}
        {(walletBalanceBefore !== null || walletBalanceAfter !== null) && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Balance Comparison</Text>
            <View style={styles.balanceComparisonCard}>
              <View style={styles.balanceComparisonItem}>
                <Text style={styles.balanceComparisonLabel}>Before</Text>
                <Text style={styles.balanceComparisonValue}>
                  {walletBalanceBefore !== null ? formatCurrency(walletBalanceBefore) : '-'}
                </Text>
              </View>
              <Ionicons name="arrow-forward" size={24} color={COLORS.textMuted} />
              <View style={styles.balanceComparisonItem}>
                <Text style={styles.balanceComparisonLabel}>After</Text>
                <Text style={[
                  styles.balanceComparisonValue,
                  walletBalanceAfter !== null && styles.balanceComparisonValueSuccess
                ]}>
                  {walletBalanceAfter !== null ? formatCurrency(walletBalanceAfter) : '-'}
                </Text>
              </View>
              {walletBalanceBefore !== null && walletBalanceAfter !== null && (
                <View style={styles.balanceDiff}>
                  <Text style={styles.balanceDiffText}>
                    +{formatCurrency(walletBalanceAfter - walletBalanceBefore)}
                  </Text>
                </View>
              )}
            </View>
          </View>
        )}

        {/* Webhook Logs */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Webhook Logs</Text>
            {isMonitoring && (
              <View style={styles.liveIndicator}>
                <View style={styles.liveDot} />
                <Text style={styles.liveText}>LIVE</Text>
              </View>
            )}
          </View>
          
          {webhookLogs.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="document-text-outline" size={48} color={COLORS.textMuted} />
              <Text style={styles.emptyText}>No webhook logs yet</Text>
              <Text style={styles.emptySubtext}>
                Webhooks will appear here when RaudhahPay sends payment notifications
              </Text>
            </View>
          ) : (
            <View style={styles.logsContainer}>
              {webhookLogs.map((log) => (
                <View 
                  key={log.id} 
                  style={[
                    styles.logCard,
                    testBill && (log.bill_code === testBill.billCode || log.reference === testBill.reference) && styles.logCardHighlighted
                  ]}
                >
                  <View style={styles.logHeader}>
                    <View style={styles.logHeaderLeft}>
                      <View style={[
                        styles.logStatusDot,
                        { backgroundColor: log.processed ? COLORS.success : log.error_message ? COLORS.error : COLORS.warning }
                      ]} />
                      <Text style={styles.logBillCode}>{log.bill_code || 'Unknown'}</Text>
                    </View>
                    <Text style={styles.logTime}>{formatDate(log.created_at)}</Text>
                  </View>
                  
                  <View style={styles.logDetails}>
                    <Text style={styles.logDetailText}>
                      Reference: {log.reference || 'N/A'}
                    </Text>
                    <Text style={styles.logDetailText}>
                      Status: {log.status} | Paid: {log.is_paid ? 'Yes' : 'No'} | Processed: {log.processed ? 'Yes' : 'No'}
                    </Text>
                    {log.error_message && (
                      <Text style={styles.logError}>Error: {log.error_message}</Text>
                    )}
                    {log.processed_at && (
                      <Text style={styles.logProcessedAt}>
                        Processed at: {formatDate(log.processed_at)}
                      </Text>
                    )}
                  </View>
                </View>
              ))}
            </View>
          )}
        </View>

        {/* Debug Info */}
        {debugInfo && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Debug Information</Text>
            <View style={styles.debugCard}>
              <View style={styles.debugRow}>
                <Text style={styles.debugLabel}>Supabase URL:</Text>
                <Text style={styles.debugValue} numberOfLines={1}>
                  {debugInfo.supabaseUrl || 'N/A'}
                </Text>
              </View>
              <View style={styles.debugRow}>
                <Text style={styles.debugLabel}>Service Key:</Text>
                <Text style={[styles.debugValue, { color: debugInfo.hasServiceKey ? COLORS.success : COLORS.error }]}>
                  {debugInfo.hasServiceKey ? 'Configured' : 'Missing'}
                </Text>
              </View>
              <View style={styles.debugRow}>
                <Text style={styles.debugLabel}>Access Token:</Text>
                <Text style={[styles.debugValue, { color: debugInfo.hasAccessToken ? COLORS.success : COLORS.error }]}>
                  {debugInfo.hasAccessToken ? 'Configured' : 'Missing'}
                </Text>
              </View>
              <View style={styles.debugRow}>
                <Text style={styles.debugLabel}>Signature Key:</Text>
                <Text style={[styles.debugValue, { color: debugInfo.hasSignatureKey ? COLORS.success : COLORS.error }]}>
                  {debugInfo.hasSignatureKey ? 'Configured' : 'Missing'}
                </Text>
              </View>
              <View style={styles.debugRow}>
                <Text style={styles.debugLabel}>Collection Code:</Text>
                <Text style={styles.debugValue}>{debugInfo.collectionCode || 'N/A'}</Text>
              </View>
              <View style={styles.debugRow}>
                <Text style={styles.debugLabel}>Webhook URL:</Text>
                <Text style={styles.debugValue} numberOfLines={2}>
                  {debugInfo.webhookUrl || 'N/A'}
                </Text>
              </View>
            </View>
          </View>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingTop: 60,
    paddingBottom: SPACING.md,
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
  },
  headerSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: 2,
  },
  statusIndicator: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
  },
  statusIndicatorText: {
    color: COLORS.text,
    fontSize: 10,
    fontWeight: '700',
  },
  section: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  balanceCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  balanceAmount: {
    color: COLORS.text,
    fontSize: 32,
    fontWeight: '700',
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
  },
  cardDescription: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: SPACING.lg,
  },
  primaryButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  primaryButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '600',
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  testBillInfo: {
    gap: SPACING.sm,
  },
  billDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: SPACING.xs,
  },
  billDetailLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  billDetailValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
  },
  paymentUrlButton: {
    backgroundColor: COLORS.info,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  paymentUrlText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.sm,
    marginTop: SPACING.md,
    gap: SPACING.xs,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statusMessage: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.sm,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  secondaryButton: {
    flex: 1,
    backgroundColor: COLORS.secondary + '20',
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  secondaryButtonText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '600',
  },
  resetButton: {
    backgroundColor: COLORS.error + '20',
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
  },
  resetButtonText: {
    color: COLORS.error,
    fontSize: 14,
    fontWeight: '600',
  },
  balanceComparisonCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  balanceComparisonItem: {
    alignItems: 'center',
  },
  balanceComparisonLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  balanceComparisonValue: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  balanceComparisonValueSuccess: {
    color: COLORS.success,
  },
  balanceDiff: {
    position: 'absolute',
    bottom: -10,
    right: SPACING.lg,
    backgroundColor: COLORS.success,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm,
  },
  balanceDiffText: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  liveIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.success,
  },
  liveText: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.xl,
    alignItems: 'center',
  },
  emptyText: {
    color: COLORS.textSecondary,
    fontSize: 16,
    fontWeight: '500',
    marginTop: SPACING.md,
  },
  emptySubtext: {
    color: COLORS.textMuted,
    fontSize: 14,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  logsContainer: {
    gap: SPACING.sm,
  },
  logCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  logCardHighlighted: {
    borderColor: COLORS.secondary,
    borderWidth: 2,
  },
  logHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  logHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  logStatusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  logBillCode: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  logTime: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  logDetails: {
    gap: 2,
  },
  logDetailText: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  logError: {
    color: COLORS.error,
    fontSize: 12,
    marginTop: 4,
  },
  logProcessedAt: {
    color: COLORS.success,
    fontSize: 12,
    marginTop: 4,
  },
  debugCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
  },
  debugRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  debugLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  debugValue: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
    textAlign: 'right',
    marginLeft: SPACING.sm,
  },
});
