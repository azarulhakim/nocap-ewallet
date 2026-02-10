import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  StatusBar,
  TextInput,
  ActivityIndicator,
  FlatList,
  RefreshControl,
  Platform,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import * as Clipboard from 'expo-clipboard';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import Button from '../components/Button';
import { showAlert, showConfirm } from '../lib/crossPlatformAlert';



// The Supabase project URL for webhook - using databasepad.com domain
const SUPABASE_FUNCTIONS_URL = 'https://sceusfpezishgtfuuyur.databasepad.com';
// Webhook URL - no action parameter needed as the function auto-detects RaudhahPay webhooks
const WEBHOOK_URL = `${SUPABASE_FUNCTIONS_URL}/functions/v1/raudhahpay-topup`;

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

export default function AdminSettingsScreen() {
  const router = useRouter();
  const { user, platformCommissionRate, setPlatformCommissionRate, logout } = useAppStore();
  const [commissionModalVisible, setCommissionModalVisible] = useState(false);
  const [webhookModalVisible, setWebhookModalVisible] = useState(false);
  const [webhookLogsModalVisible, setWebhookLogsModalVisible] = useState(false);
  const [newCommissionRate, setNewCommissionRate] = useState(Number(platformCommissionRate) || 2);

  const [loading, setLoading] = useState(false);
  const [webhookLoading, setWebhookLoading] = useState(false);
  const [webhookTestResult, setWebhookTestResult] = useState<any>(null);
  const [collectionCode, setCollectionCode] = useState('5nDdYpYh');

  const [webhookStatus, setWebhookStatus] = useState<'unknown' | 'configured' | 'not_configured'>('unknown');

  // Webhook logs state
  const [webhookLogs, setWebhookLogs] = useState<WebhookLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsRefreshing, setLogsRefreshing] = useState(false);
  const [logsTotal, setLogsTotal] = useState(0);
  const [logsOffset, setLogsOffset] = useState(0);
  const [selectedLogDetail, setSelectedLogDetail] = useState<WebhookLog | null>(null);
  
  // Filter state
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [filterStartDate, setFilterStartDate] = useState<string>('');
  const [filterEndDate, setFilterEndDate] = useState<string>('');
  const [showFilters, setShowFilters] = useState(false);

  // Retry state
  const [retryLoading, setRetryLoading] = useState(false);
  const [retryConfirmVisible, setRetryConfirmVisible] = useState(false);
  const [logToRetry, setLogToRetry] = useState<WebhookLog | null>(null);

  // Manual payment processing state
  const [manualProcessModalVisible, setManualProcessModalVisible] = useState(false);
  const [manualBillCode, setManualBillCode] = useState('');
  const [manualUserId, setManualUserId] = useState('');
  const [manualAmount, setManualAmount] = useState('');
  const [manualReference, setManualReference] = useState('');
  const [manualProcessLoading, setManualProcessLoading] = useState(false);
  const [pendingBills, setPendingBills] = useState<any[]>([]);
  const [pendingBillsLoading, setPendingBillsLoading] = useState(false);

  // Check bill status state
  const [checkStatusLoading, setCheckStatusLoading] = useState(false);
  const [billStatusResult, setBillStatusResult] = useState<any>(null);

  // RaudhahPay v2 Auth state
  const [v2AuthModalVisible, setV2AuthModalVisible] = useState(false);
  const [v2Email, setV2Email] = useState('');
  const [v2Password, setV2Password] = useState('');
  const [v2AuthLoading, setV2AuthLoading] = useState(false);
  const [v2TokenStatus, setV2TokenStatus] = useState<'unknown' | 'active' | 'expired' | 'none'>('unknown');
  const [v2AuthResult, setV2AuthResult] = useState<any>(null);
  const [v2HealthData, setV2HealthData] = useState<any>(null);

  // Fetch v2 health on mount
  const fetchV2Health = async () => {
    try {
      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: { health_check: true },
      });
      if (!error && data) {
        setV2HealthData(data);
        if (data.has_email_login) {
          setV2TokenStatus('active');
        } else if (data.has_api_key) {
          setV2TokenStatus('active');
        } else {
          setV2TokenStatus('none');
        }
      }
    } catch (e) {
      console.error('v2 health check error:', e);
    }
  };

  // Test v2 login
  const handleV2Login = async () => {
    setV2AuthLoading(true);
    setV2AuthResult(null);
    try {
      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: { action: 'login', email: v2Email || undefined, password: v2Password || undefined },
      });
      if (error) throw error;
      setV2AuthResult(data);
      if (data?.success) {
        setV2TokenStatus('active');
        showAlert('Success', 'Login successful! Token has been cached.');
      } else {
        showAlert('Login Failed', data?.error || 'Failed to authenticate with RaudhahPay v2 API');
      }
    } catch (e: any) {
      setV2AuthResult({ success: false, error: e.message });
      showAlert('Error', e.message || 'Failed to test login');
    } finally {
      setV2AuthLoading(false);
    }
  };

  // Refresh token
  const handleV2RefreshToken = async () => {
    setV2AuthLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: { action: 'refresh-token' },
      });
      if (error) throw error;
      if (data?.success) {
        setV2TokenStatus('active');
        showAlert('Token Refreshed', 'Bearer token has been refreshed successfully.');
      } else {
        showAlert('Refresh Failed', data?.error || 'Could not refresh token');
      }
    } catch (e: any) {
      showAlert('Error', e.message);
    } finally {
      setV2AuthLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
    fetchV2Health();
  }, []);


  const fetchSettings = async () => {
    // Fetch commission rate
    const { data } = await supabase
      .from('platform_settings')
      .select('setting_value')
      .eq('setting_key', 'platform_commission_rate')
      .maybeSingle();

    if (data) {
      const rate = parseFloat(data.setting_value);
      setPlatformCommissionRate(rate);
      setNewCommissionRate(rate);
    }

    // Fetch collection code
    const { data: collectionData } = await supabase
      .from('platform_settings')
      .select('setting_value')
      .eq('setting_key', 'raudhahpay_collection_code')
      .maybeSingle();

    if (collectionData?.setting_value) {
      setCollectionCode(collectionData.setting_value);
    }

    // Fetch webhook status
    const { data: webhookData } = await supabase
      .from('platform_settings')
      .select('setting_value')
      .eq('setting_key', 'raudhahpay_webhook_configured')
      .maybeSingle();

    if (webhookData?.setting_value === 'true') {
      setWebhookStatus('configured');
    } else {
      setWebhookStatus('not_configured');
    }
  };


  const fetchWebhookLogs = useCallback(async (refresh = false) => {
    if (refresh) {
      setLogsRefreshing(true);
      setLogsOffset(0);
    } else {
      setLogsLoading(true);
    }

    try {
      // Query webhook_events table (the actual table name in the database)
      let query = supabase
        .from('webhook_events')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(refresh ? 0 : logsOffset, (refresh ? 0 : logsOffset) + 19);

      // Apply filters - webhook_events uses 'processing_status' instead of 'is_paid'/'processed'
      if (filterStatus === 'paid') {
        query = query.eq('processing_status', 'success');
      } else if (filterStatus === 'pending') {
        query = query.in('processing_status', ['received', 'processing']);
      } else if (filterStatus === 'processed') {
        query = query.eq('processing_status', 'success');
      } else if (filterStatus === 'unprocessed') {
        query = query.neq('processing_status', 'success');
      }

      if (filterStartDate) {
        query = query.gte('created_at', filterStartDate);
      }
      if (filterEndDate) {
        query = query.lte('created_at', filterEndDate + 'T23:59:59');
      }

      const { data, error, count } = await query;

      if (error) {
        console.error('Error fetching webhook logs:', error);
        // If table doesn't exist, show empty state
        if (error.code === '42P01' || error.code === 'PGRST205' || error.message?.includes('does not exist')) {
          setWebhookLogs([]);
          setLogsTotal(0);
          return;
        }
        showAlert('Error', 'Failed to fetch webhook logs');

        return;
      }

      // Transform webhook_events data to match the WebhookLog interface
      const transformedData: WebhookLog[] = (data || []).map((event: any) => ({
        id: event.id,
        source: event.source || '',
        payload: event.payload || {},
        bill_code: event.bill_code || '',
        reference: event.payment_reference || '',
        status: event.processing_status || '',
        is_paid: event.processing_status === 'success',
        processed: event.processing_status === 'success',
        processed_at: event.processed_at,
        error_message: event.error_message,
        created_at: event.created_at,
      }));

      if (refresh || logsOffset === 0) {
        setWebhookLogs(transformedData);
      } else {
        setWebhookLogs(prev => [...prev, ...transformedData]);
      }
      setLogsTotal(count || 0);

    } catch (error) {
      console.error('Error fetching webhook logs:', error);
      // Show empty state on error
      setWebhookLogs([]);
      setLogsTotal(0);
    } finally {
      setLogsLoading(false);
      setLogsRefreshing(false);
    }
  }, [logsOffset, filterStatus, filterStartDate, filterEndDate]);


  const loadMoreLogs = () => {
    if (webhookLogs.length < logsTotal && !logsLoading) {
      setLogsOffset(prev => prev + 20);
    }
  };

  useEffect(() => {
    if (webhookLogsModalVisible) {
      fetchWebhookLogs(true);
    }
  }, [webhookLogsModalVisible, filterStatus, filterStartDate, filterEndDate]);

  useEffect(() => {
    if (logsOffset > 0) {
      fetchWebhookLogs();
    }
  }, [logsOffset]);

  // Retry webhook handler - use check-bill-status with autoProcess
  const handleRetryWebhook = async () => {
    if (!logToRetry) return;

    setRetryLoading(true);
    setRetryConfirmVisible(false);

    try {
      // Use check-bill-status action with autoProcess to retry processing
      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: {
          action: 'check-bill-status',
          billCode: logToRetry.bill_code,
          autoProcess: true,
        },
      });

      if (error) {
        showAlert('Retry Failed', error.message || 'Failed to retry webhook');
        return;
      }

      if (data?.success) {
        if (data.processed) {
          showAlert(
            'Retry Successful',
            `Payment processed successfully! Amount: RM${data.amount?.toFixed(2) || '0.00'}. New wallet balance: RM${data.newBalance?.toFixed(2) || '0.00'}`
          );
        } else if (data.alreadyProcessed) {
          showAlert(
            'Already Processed',
            'This transaction was already completed.'
          );
        } else if (!data.isPaid) {
          showAlert(
            'Payment Not Completed',
            'This payment has not been completed by the user yet.'
          );
        }
        
        // Refresh logs
        fetchWebhookLogs(true);
        setSelectedLogDetail(null);
      } else {
        showAlert(
          'Retry Failed',
          data?.error || 'Failed to process the webhook. Please check the error details.'
        );
      }
    } catch (error: any) {
      console.error('Retry webhook error:', error);
      showAlert('Error', error.message || 'An unexpected error occurred');
    } finally {
      setRetryLoading(false);
      setLogToRetry(null);
    }

  };


  // Show retry confirmation
  const showRetryConfirmation = (log: WebhookLog) => {
    setLogToRetry(log);
    setRetryConfirmVisible(true);
  };

  const handleUpdateCommission = async () => {
    setLoading(true);
    try {
      const { error } = await supabase
        .from('platform_settings')
        .update({
          setting_value: newCommissionRate.toString(),
          updated_at: new Date().toISOString(),
        })
        .eq('setting_key', 'platform_commission_rate');

      if (error) throw error;

      setPlatformCommissionRate(newCommissionRate);
      setCommissionModalVisible(false);
      Alert.alert('Success', 'Platform commission rate updated successfully');
    } catch (error) {
      console.error('Update commission error:', error);
      Alert.alert('Error', 'Failed to update commission rate');
    } finally {
      setLoading(false);
    }
  };


  const copyWebhookUrl = async () => {
    await Clipboard.setStringAsync(WEBHOOK_URL);
    Alert.alert('Copied!', 'Webhook URL copied to clipboard');
  };

  const testWebhook = async () => {
    setWebhookLoading(true);
    setWebhookTestResult(null);
    
    try {
      const testPayload = {
        bill_no: 'TEST-' + Date.now(),
        ref1: 'TEST-REF-' + Date.now(),
        amount: '10.00',
        status: '4',
        paid: '1',
        test: true,
      };

      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: { 
          action: 'webhook',
          ...testPayload 
        },
      });

      if (error) {
        setWebhookTestResult({
          success: false,
          error: error.message,
        });
      } else {
        setWebhookTestResult({
          success: true,
          data: data,
          message: 'Webhook endpoint is working correctly!',
        });
      }
    } catch (error: any) {
      setWebhookTestResult({
        success: false,
        error: error.message,
      });
    } finally {
      setWebhookLoading(false);
    }
  };

  const markWebhookConfigured = async () => {
    setWebhookLoading(true);
    try {
      // First check if the setting exists
      const { data: existing } = await supabase
        .from('platform_settings')
        .select('id')
        .eq('setting_key', 'raudhahpay_webhook_configured')
        .maybeSingle();

      let error;
      if (existing) {
        // Update existing record
        const result = await supabase
          .from('platform_settings')
          .update({
            setting_value: 'true',
            updated_at: new Date().toISOString(),
          })
          .eq('setting_key', 'raudhahpay_webhook_configured');
        error = result.error;
      } else {
        // Insert new record
        const result = await supabase
          .from('platform_settings')
          .insert({
            setting_key: 'raudhahpay_webhook_configured',
            setting_value: 'true',
            updated_at: new Date().toISOString(),
          });
        error = result.error;
      }

      if (error) throw error;

      setWebhookStatus('configured');
      Alert.alert('Success', 'Webhook marked as configured');
    } catch (error: any) {
      console.error('Error marking webhook configured:', error);
      Alert.alert('Error', 'Failed to update webhook status');
    } finally {
      setWebhookLoading(false);
    }
  };


  const updateCollectionCode = async () => {
    setWebhookLoading(true);
    try {
      // First check if the setting exists
      const { data: existing } = await supabase
        .from('platform_settings')
        .select('id')
        .eq('setting_key', 'raudhahpay_collection_code')
        .maybeSingle();

      let error;
      if (existing) {
        // Update existing record
        const result = await supabase
          .from('platform_settings')
          .update({
            setting_value: collectionCode,
            updated_at: new Date().toISOString(),
          })
          .eq('setting_key', 'raudhahpay_collection_code');
        error = result.error;
      } else {
        // Insert new record
        const result = await supabase
          .from('platform_settings')
          .insert({
            setting_key: 'raudhahpay_collection_code',
            setting_value: collectionCode,
            updated_at: new Date().toISOString(),
          });
        error = result.error;
      }

      if (error) throw error;

      Alert.alert('Success', 'Collection code updated successfully');
    } catch (error: any) {
      console.error('Error updating collection code:', error);
      Alert.alert('Error', 'Failed to update collection code');
    } finally {
      setWebhookLoading(false);
    }
  };


  // Fetch pending topup requests (was payment_bills)
  const fetchPendingBills = async () => {
    setPendingBillsLoading(true);
    try {
      const { data, error } = await supabase
        .from('topup_requests')
        .select('*, users(full_name, email)')
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(20);

      if (error) {
        console.error('Error fetching pending bills:', error);
        // Gracefully handle missing table
        if (error.code === 'PGRST205' || error.code === '42P01') {
          setPendingBills([]);
          return;
        }
        return;
      }

      // Transform topup_requests fields to match expected bill interface
      const transformed = (data || []).map((req: any) => ({
        ...req,
        bill_code: req.payment_reference || req.id?.substring(0, 8) || '',
        reference: req.payment_reference || '',
      }));
      setPendingBills(transformed);
    } catch (error) {
      console.error('Error fetching pending bills:', error);
      setPendingBills([]);
    } finally {
      setPendingBillsLoading(false);
    }
  };

  // Pre-fill form with pending bill data
  const selectPendingBill = (bill: any) => {
    setManualBillCode(bill.bill_code || bill.payment_reference || '');
    setManualUserId(bill.user_id || '');
    setManualAmount(bill.amount?.toString() || '');
    setManualReference(bill.reference || bill.payment_reference || '');
  };


  // Handle manual payment processing
  const handleManualProcess = async () => {
    if (!manualUserId || !manualAmount) {
      showAlert('Missing Information', 'Please enter User ID and Amount');
      return;
    }

    const amount = parseFloat(manualAmount);
    if (isNaN(amount) || amount <= 0) {
      showAlert('Invalid Amount', 'Please enter a valid amount');
      return;
    }

    setManualProcessLoading(true);

    try {
      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: {
          action: 'simulate-success',
          userId: manualUserId,
          amount: amount,
          reference: manualReference || `MANUAL-${Date.now()}`,
          billCode: manualBillCode || undefined,
        },
      });

      if (error) {
        throw new Error(error.message);
      }

      if (data?.success) {
        showAlert(
          'Payment Processed',
          `Successfully credited RM${amount.toFixed(2)} to user's wallet.\n\nNew Balance: RM${data.newBalance?.toFixed(2) || '0.00'}`
        );
        
        // Reset form and close modal
        setManualBillCode('');
        setManualUserId('');
        setManualAmount('');
        setManualReference('');
        setManualProcessModalVisible(false);
        
        // Refresh pending bills
        fetchPendingBills();
      } else {
        throw new Error(data?.error || 'Failed to process payment');
      }
    } catch (error: any) {
      console.error('Manual process error:', error);
      showAlert('Error', error.message || 'Failed to process payment');
    } finally {
      setManualProcessLoading(false);
    }
  };


  // Open manual process modal and fetch pending bills
  const openManualProcessModal = () => {
    setManualProcessModalVisible(true);
    setBillStatusResult(null);
    fetchPendingBills();
  };

  // Check bill status from RaudhahPay API
  const handleCheckBillStatus = async (autoProcess = false) => {
    if (!manualBillCode) {
      Alert.alert('Missing Bill Code', 'Please enter a bill code to check its status');
      return;
    }

    setCheckStatusLoading(true);
    setBillStatusResult(null);

    try {
      const { data, error } = await supabase.functions.invoke('raudhahpay-topup', {
        body: {
          action: 'check-bill-status',
          billCode: manualBillCode,
          autoProcess: autoProcess,
        },
      });

      if (error) {
        throw new Error(error.message);
      }

      setBillStatusResult(data);

      if (data?.success) {
        if (autoProcess && data.processed) {
          showAlert(
            'Payment Processed',
            `Successfully credited RM${data.amount?.toFixed(2) || '0.00'} to user's wallet.\n\nNew Balance: RM${data.newBalance?.toFixed(2) || '0.00'}`
          );
          // Reset form
          setManualBillCode('');
          setManualUserId('');
          setManualAmount('');
          setManualReference('');
          // Refresh pending bills
          fetchPendingBills();
        } else if (data.alreadyProcessed) {
          showAlert('Already Processed', 'This payment has already been processed.');
        }
      } else {
        showAlert('Error', data?.error || 'Failed to check bill status');
      }
    } catch (error: any) {
      console.error('Check bill status error:', error);
      showAlert('Error', error.message || 'Failed to check bill status');
      setBillStatusResult({ success: false, error: error.message });
    } finally {
      setCheckStatusLoading(false);
    }
  };




  const handleLogout = () => {
    const performLogout = async () => {
      try {
        // Sign out from Supabase
        await supabase.auth.signOut();
      } catch (e) {
        console.log('Supabase signout error (non-critical):', e);
      }
      // Clear local state
      logout();
      // Navigate to landing page
      router.replace('/');
    };

    // Use cross-platform confirm dialog
    showConfirm(
      'Logout',
      'Are you sure you want to logout?',
      performLogout
    );
  };






  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-MY', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const getStatusColor = (log: WebhookLog) => {
    if (log.processed) return COLORS.success;
    if (log.is_paid) return COLORS.warning;
    return COLORS.error;
  };

  const getStatusText = (log: WebhookLog) => {
    if (log.processed) return 'Processed';
    if (log.is_paid) return 'Paid (Pending)';
    return 'Not Paid';
  };

  const clearFilters = () => {
    setFilterStatus('all');
    setFilterStartDate('');
    setFilterEndDate('');
  };

  // Check if a log can be retried
  const canRetry = (log: WebhookLog) => {
    return !log.processed && log.is_paid;
  };

  const renderWebhookLogItem = ({ item }: { item: WebhookLog }) => (
    <TouchableOpacity 
      style={styles.logItem}
      onPress={() => setSelectedLogDetail(item)}
    >
      <View style={styles.logHeader}>
        <View style={styles.logTimestamp}>
          <Ionicons name="time-outline" size={14} color={COLORS.textMuted} />
          <Text style={styles.logTimestampText}>{formatDate(item.created_at)}</Text>
        </View>
        <View style={[styles.logStatusBadge, { backgroundColor: getStatusColor(item) + '20' }]}>
          <View style={[styles.logStatusDot, { backgroundColor: getStatusColor(item) }]} />
          <Text style={[styles.logStatusText, { color: getStatusColor(item) }]}>
            {getStatusText(item)}
          </Text>
        </View>
      </View>
      
      <View style={styles.logDetails}>
        <View style={styles.logDetailRow}>
          <Text style={styles.logDetailLabel}>Bill Code:</Text>
          <Text style={styles.logDetailValue}>{item.bill_code || '-'}</Text>
        </View>
        <View style={styles.logDetailRow}>
          <Text style={styles.logDetailLabel}>Reference:</Text>
          <Text style={styles.logDetailValue}>{item.reference || '-'}</Text>
        </View>
        <View style={styles.logDetailRow}>
          <Text style={styles.logDetailLabel}>RaudhahPay Status:</Text>
          <Text style={styles.logDetailValue}>{item.status || '-'}</Text>
        </View>
      </View>

      {item.error_message && (
        <View style={styles.logError}>
          <Ionicons name="alert-circle" size={14} color={COLORS.error} />
          <Text style={styles.logErrorText} numberOfLines={2}>{item.error_message}</Text>
        </View>
      )}

      <View style={styles.logFooter}>
        {canRetry(item) && (
          <TouchableOpacity 
            style={styles.retryButtonSmall}
            onPress={(e) => {
              e.stopPropagation();
              showRetryConfirmation(item);
            }}
          >
            <Ionicons name="refresh" size={14} color={COLORS.warning} />
            <Text style={styles.retryButtonSmallText}>Retry</Text>
          </TouchableOpacity>
        )}
        <View style={styles.logFooterRight}>
          <Text style={styles.viewDetailsText}>Tap to view details</Text>
          <Ionicons name="chevron-forward" size={16} color={COLORS.textMuted} />
        </View>
      </View>
    </TouchableOpacity>
  );

  const menuItems = [
    {
      icon: 'pricetag' as const,
      title: 'Platform Commission',
      subtitle: `Current: ${platformCommissionRate}%`,
      onPress: () => setCommissionModalVisible(true),
    },
    {
      icon: 'card' as const,
      title: 'RaudhahPay Webhook',
      subtitle: webhookStatus === 'configured' ? 'Configured' : 'Not configured',
      onPress: () => setWebhookModalVisible(true),
      badge: webhookStatus === 'configured' ? 'success' : 'warning',
    },
    {
      icon: 'list' as const,
      title: 'Webhook Logs',
      subtitle: 'View payment webhook history',
      onPress: () => setWebhookLogsModalVisible(true),
    },
    {
      icon: 'log-in' as const,
      title: 'Login Flow Test',
      subtitle: 'Test member login end-to-end',
      onPress: () => router.push('/admin/login-test'),
    },
    {
      icon: 'person-add' as const,
      title: 'Registration Flow Test',
      subtitle: 'Test member registration end-to-end',
      onPress: () => router.push('/admin/register-test'),
    },
    {
      icon: 'card' as const,
      title: 'Top-Up Flow Test',
      subtitle: 'Test RaudhahPay top-up end-to-end',
      onPress: () => router.push('/admin/topup-test'),
    },
    {
      icon: 'card' as const,
      title: 'QR Payment Pipeline Test',
      subtitle: 'E2E test: QR scan → pay → verify',
      onPress: () => router.push('/admin/payment-test'),
    },
    {
      icon: 'flask' as const,
      title: 'v2.0 API Payment Test',
      subtitle: 'End-to-end RaudhahPay v2 test suite',
      onPress: () => router.push('/admin/v2-payment-test'),
      badge: 'success',
    },

    {
      icon: 'nuclear' as const,
      title: 'Data Cleanup',
      subtitle: 'Reset all data for fresh testing',
      onPress: () => router.push('/admin/data-cleanup'),
      badge: 'warning',
    },
    {

      icon: 'bug' as const,
      title: 'Connectivity Test',
      subtitle: 'Test database & edge functions',
      onPress: () => router.push('/admin/edge-function-test'),
    },
    {
      icon: 'people' as const,
      title: 'User Management',
      subtitle: 'Manage members and merchants',
      onPress: () => router.push('/admin/users'),
    },
    {
      icon: 'analytics' as const,
      title: 'Reports & Analytics',
      subtitle: 'View platform statistics',
      onPress: () => router.push('/admin/reports'),
    },
    {
      icon: 'notifications' as const,
      title: 'Notifications',
      subtitle: 'Manage system notifications',
      onPress: () => router.push('/admin/notifications'),
    },
    {
      icon: 'shield-checkmark' as const,
      title: 'Security',
      subtitle: 'Admin security settings',
      onPress: () => router.push('/admin/security'),
    },
    {
      icon: 'document-text' as const,
      title: 'System Logs',
      subtitle: 'View activity logs',
      onPress: () => router.push('/admin/logs'),
    },
  ];



  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Settings</Text>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Admin Card */}
        <View style={styles.adminCard}>
          <View style={styles.adminIconContainer}>
            <Ionicons name="shield" size={40} color={COLORS.secondary} />
          </View>
          <Text style={styles.adminName}>{user?.full_name || 'Administrator'}</Text>
          <Text style={styles.adminRole}>Platform Administrator</Text>
          <View style={styles.adminBadge}>
            <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
            <Text style={styles.adminBadgeText}>Full Access</Text>
          </View>
        </View>

        {/* Commission Rate Card */}
        <View style={styles.commissionCard}>
          <View style={styles.commissionHeader}>
            <Ionicons name="pricetag" size={24} color={COLORS.secondary} />
            <Text style={styles.commissionTitle}>Platform Commission</Text>
          </View>
          <Text style={styles.commissionRate}>{platformCommissionRate}%</Text>
          <Text style={styles.commissionDescription}>
            This percentage is deducted from every successful transaction
          </Text>
          <TouchableOpacity
            style={styles.editButton}
            onPress={() => setCommissionModalVisible(true)}
          >
            <Ionicons name="create" size={18} color={COLORS.secondary} />
            <Text style={styles.editButtonText}>Edit Rate</Text>
          </TouchableOpacity>
        </View>

        {/* RaudhahPay Webhook Card */}
        <View style={[styles.commissionCard, { borderColor: webhookStatus === 'configured' ? COLORS.success + '30' : COLORS.warning + '30' }]}>
          <View style={styles.commissionHeader}>
            <Ionicons name="link" size={24} color={webhookStatus === 'configured' ? COLORS.success : COLORS.warning} />
            <Text style={styles.commissionTitle}>RaudhahPay Webhook</Text>
            <View style={[styles.statusBadge, { backgroundColor: webhookStatus === 'configured' ? COLORS.success + '20' : COLORS.warning + '20' }]}>
              <Text style={[styles.statusBadgeText, { color: webhookStatus === 'configured' ? COLORS.success : COLORS.warning }]}>
                {webhookStatus === 'configured' ? 'Active' : 'Setup Required'}
              </Text>
            </View>
          </View>
          <Text style={styles.commissionDescription}>
            {webhookStatus === 'configured' 
              ? 'Webhook is configured. Wallet top-ups will be credited automatically when payments are completed.'
              : 'Configure the webhook URL in RaudhahPay dashboard to enable automatic wallet crediting.'}
          </Text>
          <View style={styles.webhookButtonsRow}>
            <TouchableOpacity
              style={[styles.editButton, { flex: 1, marginRight: SPACING.sm }]}
              onPress={() => setWebhookModalVisible(true)}
            >
              <Ionicons name="settings" size={18} color={COLORS.secondary} />
              <Text style={styles.editButtonText}>Configure</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.editButton, { flex: 1, backgroundColor: COLORS.info + '20' }]}
              onPress={() => setWebhookLogsModalVisible(true)}
            >
              <Ionicons name="list" size={18} color={COLORS.info} />
              <Text style={[styles.editButtonText, { color: COLORS.info }]}>View Logs</Text>
            </TouchableOpacity>
          </View>
        </View>


        {/* Manual Payment Processing Card */}
        <View style={[styles.commissionCard, { borderColor: COLORS.warning + '30' }]}>
          <View style={styles.commissionHeader}>
            <Ionicons name="cash" size={24} color={COLORS.warning} />
            <Text style={styles.commissionTitle}>Manual Payment</Text>
            <View style={[styles.statusBadge, { backgroundColor: COLORS.warning + '20' }]}>
              <Text style={[styles.statusBadgeText, { color: COLORS.warning }]}>Admin Only</Text>
            </View>
          </View>
          <Text style={styles.commissionDescription}>
            Manually process payments when webhooks fail or for testing purposes. Use with caution.
          </Text>
          <TouchableOpacity
            style={[styles.editButton, { backgroundColor: COLORS.warning + '20' }]}
            onPress={openManualProcessModal}
          >
            <Ionicons name="add-circle" size={18} color={COLORS.warning} />
            <Text style={[styles.editButtonText, { color: COLORS.warning }]}>Process Payment</Text>
          </TouchableOpacity>
        </View>

        {/* RaudhahPay v2 Auth Card */}
        <View style={[styles.commissionCard, { borderColor: v2TokenStatus === 'active' ? COLORS.success + '30' : COLORS.info + '30' }]}>
          <View style={styles.commissionHeader}>
            <Ionicons name="key" size={24} color={COLORS.info} />
            <Text style={styles.commissionTitle}>RaudhahPay v2 Auth</Text>
            <View style={[styles.statusBadge, { 
              backgroundColor: v2TokenStatus === 'active' ? COLORS.success + '20' : 
                v2TokenStatus === 'none' ? COLORS.error + '20' : COLORS.warning + '20' 
            }]}>
              <Text style={[styles.statusBadgeText, { 
                color: v2TokenStatus === 'active' ? COLORS.success : 
                  v2TokenStatus === 'none' ? COLORS.error : COLORS.warning 
              }]}>
                {v2TokenStatus === 'active' ? 'Active' : v2TokenStatus === 'none' ? 'No Auth' : 'Unknown'}
              </Text>
            </View>
          </View>

          {/* Health data summary */}
          {v2HealthData && (
            <View style={{ backgroundColor: COLORS.background, borderRadius: BORDER_RADIUS.md, padding: SPACING.sm, marginBottom: SPACING.md }}>
              <View style={styles.logDetailRow}>
                <Text style={styles.logDetailLabel}>API Version</Text>
                <Text style={styles.logDetailValue}>{v2HealthData.api_version || '2.0'}</Text>
              </View>
              <View style={styles.logDetailRow}>
                <Text style={styles.logDetailLabel}>Environment</Text>
                <Text style={styles.logDetailValue}>{v2HealthData.environment || v2HealthData.env || 'unknown'}</Text>
              </View>
              <View style={styles.logDetailRow}>
                <Text style={styles.logDetailLabel}>API Key</Text>
                <Text style={[styles.logDetailValue, { color: v2HealthData.has_api_key ? COLORS.success : COLORS.error }]}>
                  {v2HealthData.has_api_key ? 'Configured' : 'Missing'}
                </Text>
              </View>
              <View style={styles.logDetailRow}>
                <Text style={styles.logDetailLabel}>Email Login</Text>
                <Text style={[styles.logDetailValue, { color: v2HealthData.has_email_login ? COLORS.success : COLORS.textMuted }]}>
                  {v2HealthData.has_email_login ? 'Configured' : 'Not set (optional)'}
                </Text>
              </View>
              <View style={styles.logDetailRow}>
                <Text style={styles.logDetailLabel}>Secret Key</Text>
                <Text style={[styles.logDetailValue, { color: v2HealthData.has_secret_key ? COLORS.success : COLORS.error }]}>
                  {v2HealthData.has_secret_key ? 'Configured' : 'Missing'}
                </Text>
              </View>
              <View style={styles.logDetailRow}>
                <Text style={styles.logDetailLabel}>Merchant ID</Text>
                <Text style={[styles.logDetailValue, { color: v2HealthData.has_merchant_id ? COLORS.success : COLORS.textMuted }]}>
                  {v2HealthData.has_merchant_id ? 'Configured' : 'Not set'}
                </Text>
              </View>
            </View>
          )}

          <Text style={styles.commissionDescription}>
            Configure email/password for token-based authentication, or use API key as Bearer token.
          </Text>

          <View style={styles.webhookButtonsRow}>
            <TouchableOpacity
              style={[styles.editButton, { flex: 1, marginRight: SPACING.sm }]}
              onPress={() => setV2AuthModalVisible(true)}
            >
              <Ionicons name="settings" size={18} color={COLORS.secondary} />
              <Text style={styles.editButtonText}>Configure</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.editButton, { flex: 1, backgroundColor: COLORS.info + '20' }]}
              onPress={handleV2RefreshToken}
              disabled={v2AuthLoading}
            >
              {v2AuthLoading ? (
                <ActivityIndicator size="small" color={COLORS.info} />
              ) : (
                <>
                  <Ionicons name="refresh" size={18} color={COLORS.info} />
                  <Text style={[styles.editButtonText, { color: COLORS.info }]}>Refresh Token</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>


        <View style={styles.menuSection}>
          {menuItems.map((item, index) => (
            <TouchableOpacity
              key={index}
              style={styles.menuItem}
              onPress={item.onPress}
            >
              <View style={styles.menuIconContainer}>
                <Ionicons name={item.icon} size={22} color={COLORS.secondary} />
              </View>
              <View style={styles.menuContent}>
                <Text style={styles.menuTitle}>{item.title}</Text>
                <Text style={styles.menuSubtitle}>{item.subtitle}</Text>
              </View>
              {item.badge && (
                <View style={[
                  styles.menuBadge, 
                  { backgroundColor: item.badge === 'success' ? COLORS.success + '20' : COLORS.warning + '20' }
                ]}>
                  <Ionicons 
                    name={item.badge === 'success' ? 'checkmark-circle' : 'alert-circle'} 
                    size={16} 
                    color={item.badge === 'success' ? COLORS.success : COLORS.warning} 
                  />
                </View>
              )}
              <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
            </TouchableOpacity>
          ))}
        </View>

        {/* Logout Button */}
        <TouchableOpacity style={styles.logoutButton} onPress={handleLogout}>
          <Ionicons name="log-out" size={22} color={COLORS.error} />
          <Text style={styles.logoutText}>Logout</Text>
        </TouchableOpacity>

        {/* App Version */}
        <Text style={styles.versionText}>Nocap Admin v1.0.0</Text>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Commission Rate Modal */}
      <Modal
        visible={commissionModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setCommissionModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Platform Commission Rate</Text>
              <TouchableOpacity onPress={() => setCommissionModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalDescription}>
              Set the global commission percentage that will be deducted from every successful transaction on the platform.
            </Text>

            <View style={styles.commissionDisplay}>
              <Text style={styles.commissionValue}>{newCommissionRate.toFixed(1)}%</Text>
            </View>

            <Slider
              style={styles.slider}
              minimumValue={0.5}
              maximumValue={10}
              step={0.5}
              value={newCommissionRate}
              onValueChange={setNewCommissionRate}
              minimumTrackTintColor={COLORS.secondary}
              maximumTrackTintColor={COLORS.border}
              thumbTintColor={COLORS.secondary}
            />

            <View style={styles.sliderLabels}>
              <Text style={styles.sliderLabel}>0.5%</Text>
              <Text style={styles.sliderLabel}>10%</Text>
            </View>

            <View style={styles.infoBox}>
              <Ionicons name="warning" size={20} color={COLORS.warning} />
              <Text style={styles.infoText}>
                Changing the commission rate will affect all future transactions. Existing transactions will not be affected.
              </Text>
            </View>

            <Button
              title="Save Changes"
              onPress={handleUpdateCommission}
              loading={loading}
              fullWidth
            />
          </View>
        </View>
      </Modal>

      {/* Webhook Configuration Modal */}
      <Modal
        visible={webhookModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setWebhookModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <ScrollView style={styles.webhookModal} showsVerticalScrollIndicator={false}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>RaudhahPay Webhook Setup</Text>
              <TouchableOpacity onPress={() => setWebhookModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalDescription}>
              Configure the webhook URL in your RaudhahPay dashboard to enable automatic wallet crediting when payments are completed.
            </Text>

            {/* Webhook URL Section */}
            <View style={styles.webhookSection}>
              <Text style={styles.webhookSectionTitle}>Webhook URL</Text>
              <Text style={styles.webhookSectionDescription}>
                Copy this URL and paste it in your RaudhahPay Collection settings under "Callback URL" or "Webhook URL".
              </Text>
              
              <View style={styles.webhookUrlContainer}>
                <Text style={styles.webhookUrl} numberOfLines={3}>
                  {WEBHOOK_URL}
                </Text>
              </View>
              
              <TouchableOpacity style={styles.copyButton} onPress={copyWebhookUrl}>
                <Ionicons name="copy" size={18} color={COLORS.text} />
                <Text style={styles.copyButtonText}>Copy Webhook URL</Text>
              </TouchableOpacity>
            </View>

            {/* Collection Code Section */}
            <View style={styles.webhookSection}>
              <Text style={styles.webhookSectionTitle}>Collection Code</Text>
              <Text style={styles.webhookSectionDescription}>
                Enter your RaudhahPay collection code (found in your RaudhahPay dashboard).
              </Text>
              
              <View style={styles.inputContainer}>
                <TextInput
                  style={styles.input}
                  value={collectionCode}
                  onChangeText={setCollectionCode}
                  placeholder="e.g., pGRGKSBB"
                  placeholderTextColor={COLORS.textMuted}
                />
                <TouchableOpacity 
                  style={styles.saveCodeButton}
                  onPress={updateCollectionCode}
                  disabled={webhookLoading}
                >
                  {webhookLoading ? (
                    <ActivityIndicator size="small" color={COLORS.text} />
                  ) : (
                    <Ionicons name="checkmark" size={20} color={COLORS.text} />
                  )}
                </TouchableOpacity>
              </View>
            </View>

            {/* Setup Instructions */}
            <View style={styles.webhookSection}>
              <Text style={styles.webhookSectionTitle}>Setup Instructions</Text>
              
              <View style={styles.instructionStep}>
                <View style={styles.stepNumber}>
                  <Text style={styles.stepNumberText}>1</Text>
                </View>
                <View style={styles.stepContent}>
                  <Text style={styles.stepTitle}>Login to RaudhahPay Dashboard</Text>
                  <Text style={styles.stepDescription}>
                    Go to https://dashboard.raudhahpay.com and login with your merchant account.
                  </Text>
                </View>
              </View>

              <View style={styles.instructionStep}>
                <View style={styles.stepNumber}>
                  <Text style={styles.stepNumberText}>2</Text>
                </View>
                <View style={styles.stepContent}>
                  <Text style={styles.stepTitle}>Navigate to Collections</Text>
                  <Text style={styles.stepDescription}>
                    Go to Collections and select your collection (e.g., "{collectionCode}").
                  </Text>
                </View>
              </View>

              <View style={styles.instructionStep}>
                <View style={styles.stepNumber}>
                  <Text style={styles.stepNumberText}>3</Text>
                </View>
                <View style={styles.stepContent}>
                  <Text style={styles.stepTitle}>Configure Callback URL</Text>
                  <Text style={styles.stepDescription}>
                    In the collection settings, find "Callback URL" or "Webhook URL" and paste the URL copied above.
                  </Text>
                </View>
              </View>

              <View style={styles.instructionStep}>
                <View style={styles.stepNumber}>
                  <Text style={styles.stepNumberText}>4</Text>
                </View>
                <View style={styles.stepContent}>
                  <Text style={styles.stepTitle}>Save Settings</Text>
                  <Text style={styles.stepDescription}>
                    Save the collection settings. The webhook is now configured!
                  </Text>
                </View>
              </View>
            </View>

            {/* Test Webhook Section */}
            <View style={styles.webhookSection}>
              <Text style={styles.webhookSectionTitle}>Test Webhook</Text>
              <Text style={styles.webhookSectionDescription}>
                Test if the webhook endpoint is working correctly.
              </Text>
              
              <TouchableOpacity 
                style={styles.testButton}
                onPress={testWebhook}
                disabled={webhookLoading}
              >
                {webhookLoading ? (
                  <ActivityIndicator size="small" color={COLORS.text} />
                ) : (
                  <>
                    <Ionicons name="flask" size={18} color={COLORS.text} />
                    <Text style={styles.testButtonText}>Test Webhook Endpoint</Text>
                  </>
                )}
              </TouchableOpacity>

              {webhookTestResult && (
                <View style={[
                  styles.testResult,
                  { backgroundColor: webhookTestResult.success ? COLORS.success + '15' : COLORS.error + '15' }
                ]}>
                  <Ionicons 
                    name={webhookTestResult.success ? 'checkmark-circle' : 'close-circle'} 
                    size={20} 
                    color={webhookTestResult.success ? COLORS.success : COLORS.error} 
                  />
                  <Text style={[
                    styles.testResultText,
                    { color: webhookTestResult.success ? COLORS.success : COLORS.error }
                  ]}>
                    {webhookTestResult.success 
                      ? webhookTestResult.message 
                      : `Error: ${webhookTestResult.error}`}
                  </Text>
                </View>
              )}
            </View>

            {/* Mark as Configured */}
            <View style={styles.webhookSection}>
              <View style={styles.infoBox}>
                <Ionicons name="information-circle" size={20} color={COLORS.info} />
                <Text style={styles.infoText}>
                  After configuring the webhook in RaudhahPay dashboard, click the button below to mark it as configured.
                </Text>
              </View>

              <Button
                title={webhookStatus === 'configured' ? 'Webhook Configured' : 'Mark as Configured'}
                onPress={markWebhookConfigured}
                loading={webhookLoading}
                fullWidth
                disabled={webhookStatus === 'configured'}
              />
            </View>

            <View style={{ height: 40 }} />
          </ScrollView>
        </View>
      </Modal>

      {/* Webhook Logs Modal */}
      <Modal
        visible={webhookLogsModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setWebhookLogsModalVisible(false)}
      >
        <View style={styles.logsModalOverlay}>
          <View style={styles.logsModal}>
            {/* Header */}
            <View style={styles.logsModalHeader}>
              <View>
                <Text style={styles.logsModalTitle}>Webhook Logs</Text>
                <Text style={styles.logsModalSubtitle}>
                  {logsTotal} total webhook calls
                </Text>
              </View>
              <TouchableOpacity 
                style={styles.closeButton}
                onPress={() => setWebhookLogsModalVisible(false)}
              >
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            {/* Filter Toggle */}
            <TouchableOpacity 
              style={styles.filterToggle}
              onPress={() => setShowFilters(!showFilters)}
            >
              <View style={styles.filterToggleLeft}>
                <Ionicons name="filter" size={18} color={COLORS.secondary} />
                <Text style={styles.filterToggleText}>Filters</Text>
                {(filterStatus !== 'all' || filterStartDate || filterEndDate) && (
                  <View style={styles.filterActiveIndicator} />
                )}
              </View>
              <Ionicons 
                name={showFilters ? 'chevron-up' : 'chevron-down'} 
                size={18} 
                color={COLORS.textMuted} 
              />
            </TouchableOpacity>

            {/* Filters Section */}
            {showFilters && (
              <View style={styles.filtersContainer}>
                {/* Status Filter */}
                <View style={styles.filterGroup}>
                  <Text style={styles.filterLabel}>Status</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.filterChips}>
                      {[
                        { value: 'all', label: 'All' },
                        { value: 'paid', label: 'Paid' },
                        { value: 'pending', label: 'Pending' },
                        { value: 'processed', label: 'Processed' },
                        { value: 'unprocessed', label: 'Unprocessed' },
                      ].map((option) => (
                        <TouchableOpacity
                          key={option.value}
                          style={[
                            styles.filterChip,
                            filterStatus === option.value && styles.filterChipActive,
                          ]}
                          onPress={() => setFilterStatus(option.value)}
                        >
                          <Text style={[
                            styles.filterChipText,
                            filterStatus === option.value && styles.filterChipTextActive,
                          ]}>
                            {option.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </ScrollView>
                </View>

                {/* Date Filters */}
                <View style={styles.dateFiltersRow}>
                  <View style={[styles.filterGroup, { flex: 1, marginRight: SPACING.sm }]}>
                    <Text style={styles.filterLabel}>Start Date</Text>
                    <TextInput
                      style={styles.dateInput}
                      value={filterStartDate}
                      onChangeText={setFilterStartDate}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor={COLORS.textMuted}
                    />
                  </View>
                  <View style={[styles.filterGroup, { flex: 1 }]}>
                    <Text style={styles.filterLabel}>End Date</Text>
                    <TextInput
                      style={styles.dateInput}
                      value={filterEndDate}
                      onChangeText={setFilterEndDate}
                      placeholder="YYYY-MM-DD"
                      placeholderTextColor={COLORS.textMuted}
                    />
                  </View>
                </View>

                {/* Clear Filters */}
                {(filterStatus !== 'all' || filterStartDate || filterEndDate) && (
                  <TouchableOpacity style={styles.clearFiltersButton} onPress={clearFilters}>
                    <Ionicons name="close-circle" size={16} color={COLORS.error} />
                    <Text style={styles.clearFiltersText}>Clear Filters</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}

            {/* Logs List */}
            {logsLoading && webhookLogs.length === 0 ? (
              <View style={styles.logsLoadingContainer}>
                <ActivityIndicator size="large" color={COLORS.secondary} />
                <Text style={styles.logsLoadingText}>Loading webhook logs...</Text>
              </View>
            ) : webhookLogs.length === 0 ? (
              <View style={styles.emptyLogsContainer}>
                <Ionicons name="document-text-outline" size={48} color={COLORS.textMuted} />
                <Text style={styles.emptyLogsText}>No webhook logs found</Text>
                <Text style={styles.emptyLogsSubtext}>
                  Webhook calls from RaudhahPay will appear here
                </Text>
              </View>
            ) : (
              <FlatList
                data={webhookLogs}
                renderItem={renderWebhookLogItem}
                keyExtractor={(item) => item.id}
                contentContainerStyle={styles.logsList}
                showsVerticalScrollIndicator={false}
                refreshControl={
                  <RefreshControl
                    refreshing={logsRefreshing}
                    onRefresh={() => fetchWebhookLogs(true)}
                    tintColor={COLORS.secondary}
                  />
                }
                onEndReached={loadMoreLogs}
                onEndReachedThreshold={0.5}
                ListFooterComponent={
                  logsLoading && webhookLogs.length > 0 ? (
                    <View style={styles.loadingMoreContainer}>
                      <ActivityIndicator size="small" color={COLORS.secondary} />
                    </View>
                  ) : null
                }
              />
            )}
          </View>
        </View>
      </Modal>

      {/* Log Detail Modal */}
      <Modal
        visible={!!selectedLogDetail}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedLogDetail(null)}
      >
        <View style={styles.modalOverlay}>
          <ScrollView style={styles.logDetailModal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Webhook Details</Text>
              <TouchableOpacity onPress={() => setSelectedLogDetail(null)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            {selectedLogDetail && (
              <>
                {/* Status Badge */}
                <View style={[
                  styles.detailStatusBadge, 
                  { backgroundColor: getStatusColor(selectedLogDetail) + '20' }
                ]}>
                  <Ionicons 
                    name={selectedLogDetail.processed ? 'checkmark-circle' : 'alert-circle'} 
                    size={20} 
                    color={getStatusColor(selectedLogDetail)} 
                  />
                  <Text style={[styles.detailStatusText, { color: getStatusColor(selectedLogDetail) }]}>
                    {getStatusText(selectedLogDetail)}
                  </Text>
                </View>

                {/* Retry Button for unprocessed paid webhooks */}
                {canRetry(selectedLogDetail) && (
                  <TouchableOpacity 
                    style={styles.retryButton}
                    onPress={() => showRetryConfirmation(selectedLogDetail)}
                    disabled={retryLoading}
                  >
                    {retryLoading ? (
                      <ActivityIndicator size="small" color={COLORS.text} />
                    ) : (
                      <>
                        <Ionicons name="refresh" size={20} color={COLORS.text} />
                        <Text style={styles.retryButtonText}>Retry Processing</Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}

                {/* Details */}
                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Basic Information</Text>
                  
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Timestamp</Text>
                    <Text style={styles.detailValue}>{formatDate(selectedLogDetail.created_at)}</Text>
                  </View>
                  
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Bill Code</Text>
                    <Text style={styles.detailValue}>{selectedLogDetail.bill_code || '-'}</Text>
                  </View>
                  
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Reference</Text>
                    <Text style={styles.detailValue}>{selectedLogDetail.reference || '-'}</Text>
                  </View>
                  
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>RaudhahPay Status</Text>
                    <Text style={styles.detailValue}>{selectedLogDetail.status || '-'}</Text>
                  </View>
                  
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Is Paid</Text>
                    <Text style={[
                      styles.detailValue, 
                      { color: selectedLogDetail.is_paid ? COLORS.success : COLORS.error }
                    ]}>
                      {selectedLogDetail.is_paid ? 'Yes' : 'No'}
                    </Text>
                  </View>
                  
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Processed</Text>
                    <Text style={[
                      styles.detailValue, 
                      { color: selectedLogDetail.processed ? COLORS.success : COLORS.warning }
                    ]}>
                      {selectedLogDetail.processed ? 'Yes' : 'No'}
                    </Text>
                  </View>

                  {selectedLogDetail.processed_at && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Processed At</Text>
                      <Text style={styles.detailValue}>{formatDate(selectedLogDetail.processed_at)}</Text>
                    </View>
                  )}
                </View>

                {/* Error Message */}
                {selectedLogDetail.error_message && (
                  <View style={styles.detailSection}>
                    <Text style={styles.detailSectionTitle}>Error Message</Text>
                    <View style={styles.errorBox}>
                      <Text style={styles.errorBoxText}>{selectedLogDetail.error_message}</Text>
                    </View>
                  </View>
                )}

                {/* Raw Payload */}
                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Raw Payload</Text>
                  <View style={styles.payloadBox}>
                    <Text style={styles.payloadText}>
                      {JSON.stringify(selectedLogDetail.payload, null, 2)}
                    </Text>
                  </View>
                </View>

                <View style={{ height: 40 }} />
              </>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* Retry Confirmation Modal */}
      <Modal
        visible={retryConfirmVisible}
        animationType="fade"
        transparent
        onRequestClose={() => {
          setRetryConfirmVisible(false);
          setLogToRetry(null);
        }}
      >
        <View style={styles.confirmModalOverlay}>
          <View style={styles.confirmModal}>
            <View style={styles.confirmIconContainer}>
              <Ionicons name="refresh-circle" size={48} color={COLORS.warning} />
            </View>
            <Text style={styles.confirmTitle}>Retry Webhook?</Text>
            <Text style={styles.confirmDescription}>
              This will attempt to find the matching transaction and credit the user's wallet if the payment was marked as paid.
            </Text>
            
            {logToRetry && (
              <View style={styles.confirmDetails}>
                <View style={styles.confirmDetailRow}>
                  <Text style={styles.confirmDetailLabel}>Bill Code:</Text>
                  <Text style={styles.confirmDetailValue}>{logToRetry.bill_code || '-'}</Text>
                </View>
                <View style={styles.confirmDetailRow}>
                  <Text style={styles.confirmDetailLabel}>Reference:</Text>
                  <Text style={styles.confirmDetailValue}>{logToRetry.reference || '-'}</Text>
                </View>
              </View>
            )}

            <View style={styles.confirmButtons}>
              <TouchableOpacity 
                style={styles.confirmCancelButton}
                onPress={() => {
                  setRetryConfirmVisible(false);
                  setLogToRetry(null);
                }}
              >
                <Text style={styles.confirmCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.confirmRetryButton}
                onPress={handleRetryWebhook}
                disabled={retryLoading}
              >
                {retryLoading ? (
                  <ActivityIndicator size="small" color={COLORS.text} />
                ) : (
                  <Text style={styles.confirmRetryText}>Retry</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Manual Payment Processing Modal */}
      <Modal
        visible={manualProcessModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setManualProcessModalVisible(false)}
      >
        <View style={styles.logsModalOverlay}>
          <View style={styles.logsModal}>
            {/* Header */}
            <View style={styles.logsModalHeader}>
              <View>
                <Text style={styles.logsModalTitle}>Manual Payment</Text>
                <Text style={styles.logsModalSubtitle}>
                  Process a payment manually
                </Text>
              </View>
              <TouchableOpacity 
                style={styles.closeButton}
                onPress={() => setManualProcessModalVisible(false)}
              >
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
              {/* Warning Banner */}
              <View style={styles.manualWarningBanner}>
                <Ionicons name="warning" size={20} color={COLORS.warning} />
                <Text style={styles.manualWarningText}>
                  This will directly credit the user's wallet. Use only for confirmed payments that weren't processed automatically.
                </Text>
              </View>

              {/* Pending Bills Section */}
              <View style={styles.manualSection}>
                <View style={styles.manualSectionHeader}>
                  <Text style={styles.manualSectionTitle}>Pending Bills</Text>
                  <TouchableOpacity 
                    style={styles.refreshButton}
                    onPress={fetchPendingBills}
                    disabled={pendingBillsLoading}
                  >
                    {pendingBillsLoading ? (
                      <ActivityIndicator size="small" color={COLORS.secondary} />
                    ) : (
                      <Ionicons name="refresh" size={18} color={COLORS.secondary} />
                    )}
                  </TouchableOpacity>
                </View>
                
                {pendingBillsLoading ? (
                  <View style={styles.pendingBillsLoading}>
                    <ActivityIndicator size="small" color={COLORS.secondary} />
                    <Text style={styles.pendingBillsLoadingText}>Loading pending bills...</Text>
                  </View>
                ) : pendingBills.length === 0 ? (
                  <View style={styles.noPendingBills}>
                    <Ionicons name="checkmark-circle" size={24} color={COLORS.success} />
                    <Text style={styles.noPendingBillsText}>No pending bills found</Text>
                  </View>
                ) : (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.pendingBillsList}>
                      {pendingBills.map((bill) => (
                        <TouchableOpacity
                          key={bill.id}
                          style={[
                            styles.pendingBillCard,
                            manualBillCode === bill.bill_code && styles.pendingBillCardSelected,
                          ]}
                          onPress={() => selectPendingBill(bill)}
                        >
                          <Text style={styles.pendingBillCode}>{bill.bill_code}</Text>
                          <Text style={styles.pendingBillAmount}>RM {parseFloat(bill.amount || 0).toFixed(2)}</Text>
                          <Text style={styles.pendingBillUser} numberOfLines={1}>
                            {bill.users?.full_name || 'Unknown'}
                          </Text>
                          <Text style={styles.pendingBillDate}>
                            {new Date(bill.created_at).toLocaleDateString()}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </ScrollView>
                )}
              </View>

              <View style={styles.manualSection}>
                <Text style={styles.manualSectionTitle}>Payment Details</Text>
                
                <View style={styles.manualFormGroup}>
                  <Text style={styles.manualFormLabel}>Bill Code (Optional)</Text>
                  <TextInput
                    style={styles.manualFormInput}
                    value={manualBillCode}
                    onChangeText={setManualBillCode}
                    placeholder="e.g., IY0W3T4U"
                    placeholderTextColor={COLORS.textMuted}
                  />
                </View>

                <View style={styles.manualFormGroup}>
                  <Text style={styles.manualFormLabel}>User ID *</Text>
                  <TextInput
                    style={styles.manualFormInput}
                    value={manualUserId}
                    onChangeText={setManualUserId}
                    placeholder="e.g., 01e3ca16-89f2-448c-9e37-bfbc7e2cb828"
                    placeholderTextColor={COLORS.textMuted}
                  />
                </View>

                <View style={styles.manualFormGroup}>
                  <Text style={styles.manualFormLabel}>Amount (RM) *</Text>
                  <TextInput
                    style={styles.manualFormInput}
                    value={manualAmount}
                    onChangeText={setManualAmount}
                    placeholder="e.g., 10.00"
                    placeholderTextColor={COLORS.textMuted}
                    keyboardType="decimal-pad"
                  />
                </View>

                <View style={styles.manualFormGroup}>
                  <Text style={styles.manualFormLabel}>Reference (Optional)</Text>
                  <TextInput
                    style={styles.manualFormInput}
                    value={manualReference}
                    onChangeText={setManualReference}
                    placeholder="e.g., TOPUP-MKQCN3JZ-BE8FJ7"
                    placeholderTextColor={COLORS.textMuted}
                  />
                </View>
              </View>

              {/* Check Bill Status Section */}
              <View style={styles.manualSection}>
                <Text style={styles.manualSectionTitle}>Check Bill Status</Text>
                <Text style={styles.checkStatusDescription}>
                  Verify the payment status directly from RaudhahPay's API before processing.
                </Text>
                
                <View style={styles.checkStatusButtonsRow}>
                  <TouchableOpacity
                    style={[
                      styles.checkStatusButton,
                      !manualBillCode && styles.checkStatusButtonDisabled,
                    ]}
                    onPress={() => handleCheckBillStatus(false)}
                    disabled={checkStatusLoading || !manualBillCode}
                  >
                    {checkStatusLoading ? (
                      <ActivityIndicator size="small" color={COLORS.text} />
                    ) : (
                      <>
                        <Ionicons name="search" size={18} color={COLORS.text} />
                        <Text style={styles.checkStatusButtonText}>Check Status</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>

                {/* Bill Status Result */}
                {billStatusResult && (
                  <View style={[
                    styles.billStatusResult,
                    { 
                      backgroundColor: billStatusResult.success 
                        ? (billStatusResult.isPaid ? COLORS.success + '15' : COLORS.warning + '15')
                        : COLORS.error + '15',
                      borderLeftColor: billStatusResult.success 
                        ? (billStatusResult.isPaid ? COLORS.success : COLORS.warning)
                        : COLORS.error,
                    }
                  ]}>
                    <View style={styles.billStatusHeader}>
                      <Ionicons 
                        name={billStatusResult.success 
                          ? (billStatusResult.isPaid ? 'checkmark-circle' : 'time') 
                          : 'close-circle'
                        } 
                        size={24} 
                        color={billStatusResult.success 
                          ? (billStatusResult.isPaid ? COLORS.success : COLORS.warning)
                          : COLORS.error
                        } 
                      />
                      <Text style={[
                        styles.billStatusTitle,
                        { 
                          color: billStatusResult.success 
                            ? (billStatusResult.isPaid ? COLORS.success : COLORS.warning)
                            : COLORS.error 
                        }
                      ]}>
                        {billStatusResult.success 
                          ? (billStatusResult.isPaid ? 'Payment Confirmed' : 'Payment Pending')
                          : 'Error Checking Status'
                        }
                      </Text>
                    </View>

                    {billStatusResult.success && (
                      <>
                        <View style={styles.billStatusDetails}>
                          <View style={styles.billStatusRow}>
                            <Text style={styles.billStatusLabel}>Bill Code:</Text>
                            <Text style={styles.billStatusValue}>{manualBillCode}</Text>
                          </View>
                          <View style={styles.billStatusRow}>
                            <Text style={styles.billStatusLabel}>Amount:</Text>
                            <Text style={styles.billStatusValue}>RM {parseFloat(billStatusResult.amount || 0).toFixed(2)}</Text>
                          </View>
                          <View style={styles.billStatusRow}>
                            <Text style={styles.billStatusLabel}>Status:</Text>
                            <Text style={[
                              styles.billStatusValue,
                              { color: billStatusResult.isPaid ? COLORS.success : COLORS.warning }
                            ]}>
                              {billStatusResult.isPaid ? 'PAID' : 'NOT PAID'}
                            </Text>
                          </View>
                          {billStatusResult.localBillInfo && (
                            <View style={styles.billStatusRow}>
                              <Text style={styles.billStatusLabel}>User ID:</Text>
                              <Text style={[styles.billStatusValue, { fontSize: 10 }]} numberOfLines={1}>
                                {billStatusResult.localBillInfo.user_id}
                              </Text>
                            </View>
                          )}
                        </View>


                        {/* Auto-process button if paid */}
                        {billStatusResult.isPaid && !billStatusResult.alreadyProcessed && !billStatusResult.processed && (
                          <TouchableOpacity
                            style={styles.autoProcessButton}
                            onPress={() => handleCheckBillStatus(true)}
                            disabled={checkStatusLoading}
                          >
                            {checkStatusLoading ? (
                              <ActivityIndicator size="small" color={COLORS.text} />
                            ) : (
                              <>
                                <Ionicons name="flash" size={18} color={COLORS.text} />
                                <Text style={styles.autoProcessButtonText}>
                                  Auto-Process & Credit Wallet
                                </Text>
                              </>
                            )}
                          </TouchableOpacity>
                        )}

                        {billStatusResult.alreadyProcessed && (
                          <View style={styles.alreadyProcessedBanner}>
                            <Ionicons name="checkmark-done" size={18} color={COLORS.success} />
                            <Text style={styles.alreadyProcessedText}>
                              This payment has already been processed.
                            </Text>
                          </View>
                        )}

                        {billStatusResult.processed && (
                          <View style={styles.processedSuccessBanner}>
                            <Ionicons name="checkmark-circle" size={18} color={COLORS.success} />
                            <Text style={styles.processedSuccessText}>
                              Payment processed! New balance: RM {billStatusResult.newBalance?.toFixed(2) || '0.00'}
                            </Text>
                          </View>
                        )}
                      </>
                    )}

                    {!billStatusResult.success && (
                      <Text style={styles.billStatusError}>
                        {billStatusResult.error || 'Failed to check bill status'}
                      </Text>
                    )}
                  </View>
                )}
              </View>

              {/* Pre-fill for specific bill */}
              <View style={styles.manualSection}>
                <TouchableOpacity
                  style={styles.prefillButton}
                  onPress={() => {
                    setManualBillCode('IY0W3T4U');
                    setManualUserId('01e3ca16-89f2-448c-9e37-bfbc7e2cb828');
                    setManualAmount('10');
                    setManualReference('TOPUP-MKQCN3JZ-BE8FJ7');
                    setBillStatusResult(null);
                  }}
                >
                  <Ionicons name="flash" size={18} color={COLORS.info} />
                  <Text style={styles.prefillButtonText}>Pre-fill Bill IY0W3T4U (RM10)</Text>
                </TouchableOpacity>
              </View>

              {/* Process Button */}
              <View style={styles.manualSection}>
                <TouchableOpacity
                  style={[
                    styles.processButton,
                    (!manualUserId || !manualAmount) && styles.processButtonDisabled,
                  ]}
                  onPress={handleManualProcess}
                  disabled={manualProcessLoading || !manualUserId || !manualAmount}
                >
                  {manualProcessLoading ? (
                    <ActivityIndicator size="small" color={COLORS.text} />
                  ) : (
                    <>
                      <Ionicons name="checkmark-circle" size={20} color={COLORS.text} />
                      <Text style={styles.processButtonText}>Process Payment</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>

              <View style={{ height: 40 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* RaudhahPay v2 Auth Modal */}
      <Modal
        visible={v2AuthModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setV2AuthModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <ScrollView style={styles.webhookModal} showsVerticalScrollIndicator={false}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>RaudhahPay v2 Auth</Text>
              <TouchableOpacity onPress={() => setV2AuthModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalDescription}>
              Configure email/password credentials for token-based authentication with RaudhahPay API v2.0. This is optional - you can also use the API key as a Bearer token.
            </Text>

            {/* Auth Method Info */}
            <View style={styles.webhookSection}>
              <Text style={styles.webhookSectionTitle}>Authentication Methods</Text>
              <View style={{ backgroundColor: COLORS.background, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.md }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.sm }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.success, marginRight: SPACING.sm }} />
                  <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: '600' }}>Method 1: Email + Password (Recommended)</Text>
                </View>
                <Text style={{ color: COLORS.textSecondary, fontSize: 12, lineHeight: 17, marginBottom: SPACING.md, paddingLeft: 16 }}>
                  Login via POST /api/v2/login to get a session token. Token is cached for 1 hour and auto-refreshed.
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.sm }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.info, marginRight: SPACING.sm }} />
                  <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: '600' }}>Method 2: API Key as Bearer Token</Text>
                </View>
                <Text style={{ color: COLORS.textSecondary, fontSize: 12, lineHeight: 17, paddingLeft: 16 }}>
                  Use RAUDHAHPAY_API_KEY directly as Bearer token. Simpler but may have rate limits.
                </Text>
              </View>
            </View>

            {/* Test Login */}
            <View style={styles.webhookSection}>
              <Text style={styles.webhookSectionTitle}>Test Login</Text>
              <Text style={styles.webhookSectionDescription}>
                Enter credentials to test the v2 login endpoint. These are sent to the edge function only (not stored in the browser).
              </Text>

              <View style={styles.manualFormGroup}>
                <Text style={styles.manualFormLabel}>Email</Text>
                <TextInput
                  style={styles.manualFormInput}
                  value={v2Email}
                  onChangeText={setV2Email}
                  placeholder="your@email.com"
                  placeholderTextColor={COLORS.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
              </View>

              <View style={styles.manualFormGroup}>
                <Text style={styles.manualFormLabel}>Password</Text>
                <TextInput
                  style={styles.manualFormInput}
                  value={v2Password}
                  onChangeText={setV2Password}
                  placeholder="your_password"
                  placeholderTextColor={COLORS.textMuted}
                  secureTextEntry
                />
              </View>

              <TouchableOpacity
                style={[styles.testButton, { marginBottom: SPACING.md }]}
                onPress={handleV2Login}
                disabled={v2AuthLoading}
              >
                {v2AuthLoading ? (
                  <ActivityIndicator size="small" color={COLORS.text} />
                ) : (
                  <>
                    <Ionicons name="log-in" size={18} color={COLORS.text} />
                    <Text style={styles.testButtonText}>Test Login</Text>
                  </>
                )}
              </TouchableOpacity>

              {v2AuthResult && (
                <View style={[
                  styles.testResult,
                  { backgroundColor: v2AuthResult.success ? COLORS.success + '15' : COLORS.error + '15' }
                ]}>
                  <Ionicons
                    name={v2AuthResult.success ? 'checkmark-circle' : 'close-circle'}
                    size={20}
                    color={v2AuthResult.success ? COLORS.success : COLORS.error}
                  />
                  <Text style={[
                    styles.testResultText,
                    { color: v2AuthResult.success ? COLORS.success : COLORS.error }
                  ]}>
                    {v2AuthResult.success
                      ? `Login successful! Token cached: ${v2AuthResult.token_cached ? 'Yes' : 'No'}`
                      : `Error: ${v2AuthResult.error}`}
                  </Text>
                </View>
              )}
            </View>

            {/* Setup Instructions */}
            <View style={styles.webhookSection}>
              <Text style={styles.webhookSectionTitle}>Setup via Supabase Secrets</Text>
              <Text style={styles.webhookSectionDescription}>
                To persist credentials, set them as Supabase secrets:
              </Text>
              <View style={styles.webhookUrlContainer}>
                <Text style={styles.webhookUrl}>
                  {`supabase secrets set RAUDHAHPAY_EMAIL=your@email.com\nsupabase secrets set RAUDHAHPAY_PASSWORD=your_password`}
                </Text>
              </View>
              <View style={[styles.infoBox, { marginTop: SPACING.sm }]}>
                <Ionicons name="shield-checkmark" size={18} color={COLORS.success} />
                <Text style={styles.infoText}>
                  Credentials are stored securely as environment variables and never exposed to the frontend.
                </Text>
              </View>
            </View>

            {/* Token Refresh */}
            <View style={styles.webhookSection}>
              <Text style={styles.webhookSectionTitle}>Token Management</Text>
              <Text style={styles.webhookSectionDescription}>
                Tokens are cached for 1 hour in the edge function. They auto-refresh on API calls. You can also manually refresh:
              </Text>
              <TouchableOpacity
                style={styles.testButton}
                onPress={handleV2RefreshToken}
                disabled={v2AuthLoading}
              >
                {v2AuthLoading ? (
                  <ActivityIndicator size="small" color={COLORS.text} />
                ) : (
                  <>
                    <Ionicons name="refresh" size={18} color={COLORS.text} />
                    <Text style={styles.testButtonText}>Force Token Refresh</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            <View style={{ height: 40 }} />
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}


const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 60,
    paddingBottom: SPACING.md,
  },
  title: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '700',
  },
  adminCard: {
    alignItems: 'center',
    paddingVertical: SPACING.lg,
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.lg,
  },
  adminIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  adminName: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  adminRole: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.sm,
  },
  adminBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.success + '20',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: BORDER_RADIUS.full,
  },
  adminBadgeText: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: '500',
    marginLeft: SPACING.xs,
  },
  commissionCard: {
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.secondary + '30',
  },
  commissionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
    flexWrap: 'wrap',
  },
  commissionTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
    flex: 1,
  },
  statusBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.full,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  commissionRate: {
    color: COLORS.secondary,
    fontSize: 48,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: SPACING.sm,
  },
  commissionDescription: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.md,
    lineHeight: 20,
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary + '20',
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
  },
  editButtonText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  webhookButtonsRow: {
    flexDirection: 'row',
  },
  menuSection: {
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    overflow: 'hidden',
    marginBottom: SPACING.lg,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  menuIconContainer: {
    width: 40,
    height: 40,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  menuContent: {
    flex: 1,
  },
  menuTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '500',
  },
  menuSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  menuBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.error + '15',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.md,
  },
  logoutText: {
    color: COLORS.error,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  versionText: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
    marginTop: SPACING.sm,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'flex-end',
  },
  modal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
    paddingBottom: SPACING.xl + 20,
  },
  webhookModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  modalDescription: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: SPACING.lg,
  },
  commissionDisplay: {
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  commissionValue: {
    color: COLORS.secondary,
    fontSize: 56,
    fontWeight: '700',
  },
  slider: {
    width: '100%',
    height: 40,
  },
  sliderLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.lg,
  },
  sliderLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  infoBox: {
    flexDirection: 'row',
    backgroundColor: COLORS.warning + '15',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.lg,
  },
  infoText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    flex: 1,
    marginLeft: SPACING.sm,
    lineHeight: 18,
  },
  webhookSection: {
    marginBottom: SPACING.lg,
    paddingBottom: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  webhookSectionTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  webhookSectionDescription: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: SPACING.md,
  },
  webhookUrlContainer: {
    backgroundColor: COLORS.background,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.sm,
  },
  webhookUrl: {
    color: COLORS.secondary,
    fontSize: 12,
    fontFamily: 'monospace',
    lineHeight: 18,
  },
  copyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
  },
  copyButtonText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  input: {
    flex: 1,
    backgroundColor: COLORS.background,
    color: COLORS.text,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    fontSize: 14,
    marginRight: SPACING.sm,
  },
  saveCodeButton: {
    backgroundColor: COLORS.secondary,
    width: 44,
    height: 44,
    borderRadius: BORDER_RADIUS.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  instructionStep: {
    flexDirection: 'row',
    marginBottom: SPACING.md,
  },
  stepNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.secondary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.sm,
  },
  stepNumberText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
  },
  stepContent: {
    flex: 1,
  },
  stepTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  stepDescription: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 16,
  },
  testButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.info + '20',
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
  },
  testButtonText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  testResult: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginTop: SPACING.sm,
  },
  testResultText: {
    fontSize: 13,
    marginLeft: SPACING.sm,
    flex: 1,
  },
  logsModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
  },
  logsModal: {
    flex: 1,
    backgroundColor: COLORS.surface,
    marginTop: 60,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
  },
  logsModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  logsModalTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  logsModalSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: 2,
  },
  closeButton: {
    padding: SPACING.xs,
  },
  filterToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  filterToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  filterToggleText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
    marginLeft: SPACING.sm,
  },
  filterActiveIndicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.secondary,
    marginLeft: SPACING.sm,
  },
  filtersContainer: {
    padding: SPACING.lg,
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  filterGroup: {
    marginBottom: SPACING.md,
  },
  filterLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '500',
    marginBottom: SPACING.xs,
  },
  filterChips: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  filterChip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: BORDER_RADIUS.full,
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterChipActive: {
    backgroundColor: COLORS.secondary + '20',
    borderColor: COLORS.secondary,
  },
  filterChipText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  filterChipTextActive: {
    color: COLORS.secondary,
    fontWeight: '500',
  },
  dateFiltersRow: {
    flexDirection: 'row',
  },
  dateInput: {
    backgroundColor: COLORS.background,
    color: COLORS.text,
    padding: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    fontSize: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  clearFiltersButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.sm,
  },
  clearFiltersText: {
    color: COLORS.error,
    fontSize: 13,
    fontWeight: '500',
    marginLeft: SPACING.xs,
  },
  logsLoadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
  },
  logsLoadingText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.md,
  },
  emptyLogsContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
  },
  emptyLogsText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginTop: SPACING.md,
  },
  emptyLogsSubtext: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: SPACING.xs,
    textAlign: 'center',
  },
  logsList: {
    padding: SPACING.lg,
  },
  logItem: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  logHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  logTimestamp: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logTimestampText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginLeft: SPACING.xs,
  },
  logStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.full,
  },
  logStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: SPACING.xs,
  },
  logStatusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  logDetails: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  logDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  logDetailLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  logDetailValue: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '500',
  },
  logError: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.error + '10',
    padding: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.sm,
  },
  logErrorText: {
    color: COLORS.error,
    fontSize: 11,
    marginLeft: SPACING.xs,
    flex: 1,
  },
  logFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  logFooterRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  viewDetailsText: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginRight: SPACING.xs,
  },
  retryButtonSmall: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.warning + '20',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
  },
  retryButtonSmallText: {
    color: COLORS.warning,
    fontSize: 11,
    fontWeight: '600',
    marginLeft: 4,
  },
  loadingMoreContainer: {
    paddingVertical: SPACING.md,
    alignItems: 'center',
  },
  logDetailModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
    maxHeight: '90%',
  },
  detailStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.md,
  },
  detailStatusText: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.warning,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.lg,
  },
  retryButtonText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  detailSection: {
    marginBottom: SPACING.lg,
  },
  detailSectionTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  detailLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  detailValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
  },
  errorBox: {
    backgroundColor: COLORS.error + '10',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.error,
  },
  errorBoxText: {
    color: COLORS.error,
    fontSize: 13,
    lineHeight: 18,
  },
  payloadBox: {
    backgroundColor: COLORS.background,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    maxHeight: 300,
  },
  payloadText: {
    color: COLORS.textSecondary,
    fontSize: 11,
    fontFamily: 'monospace',
    lineHeight: 16,
  },
  confirmModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  confirmModal: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.xl,
    padding: SPACING.xl,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
  },
  confirmIconContainer: {
    marginBottom: SPACING.md,
  },
  confirmTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  confirmDescription: {
    color: COLORS.textSecondary,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    marginBottom: SPACING.lg,
  },
  confirmDetails: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    width: '100%',
    marginBottom: SPACING.lg,
  },
  confirmDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  confirmDetailLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  confirmDetailValue: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '500',
  },
  confirmButtons: {
    flexDirection: 'row',
    width: '100%',
    gap: SPACING.md,
  },
  confirmCancelButton: {
    flex: 1,
    backgroundColor: COLORS.card,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    alignItems: 'center',
  },
  confirmCancelText: {
    color: COLORS.textSecondary,
    fontSize: 16,
    fontWeight: '600',
  },
  confirmRetryButton: {
    flex: 1,
    backgroundColor: COLORS.warning,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    alignItems: 'center',
  },
  confirmRetryText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  manualWarningBanner: {
    flexDirection: 'row',
    backgroundColor: COLORS.warning + '15',
    padding: SPACING.md,
    margin: SPACING.lg,
    marginBottom: 0,
    borderRadius: BORDER_RADIUS.md,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.warning,
  },
  manualWarningText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    flex: 1,
    marginLeft: SPACING.sm,
    lineHeight: 18,
  },
  manualSection: {
    padding: SPACING.lg,
    paddingTop: SPACING.md,
  },
  manualSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  manualSectionTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  refreshButton: {
    padding: SPACING.xs,
  },
  pendingBillsLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
  },
  pendingBillsLoadingText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginLeft: SPACING.sm,
  },
  noPendingBills: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.md,
    backgroundColor: COLORS.success + '10',
    borderRadius: BORDER_RADIUS.md,
  },
  noPendingBillsText: {
    color: COLORS.success,
    fontSize: 13,
    marginLeft: SPACING.sm,
  },
  pendingBillsList: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  pendingBillCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    minWidth: 140,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pendingBillCardSelected: {
    borderColor: COLORS.secondary,
    backgroundColor: COLORS.secondary + '10',
  },
  pendingBillCode: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  pendingBillAmount: {
    color: COLORS.secondary,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  pendingBillUser: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: 2,
  },
  pendingBillDate: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  manualFormGroup: {
    marginBottom: SPACING.md,
  },
  manualFormLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '500',
    marginBottom: SPACING.xs,
  },
  manualFormInput: {
    backgroundColor: COLORS.background,
    color: COLORS.text,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    fontSize: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  prefillButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.info + '15',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.info + '30',
  },
  prefillButtonText: {
    color: COLORS.info,
    fontSize: 14,
    fontWeight: '500',
    marginLeft: SPACING.sm,
  },
  processButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.success,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
  },
  processButtonDisabled: {
    backgroundColor: COLORS.success + '50',
  },
  processButtonText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  // Check Bill Status Styles
  checkStatusDescription: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: SPACING.md,
  },
  checkStatusButtonsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  checkStatusButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.info,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
  },
  checkStatusButtonDisabled: {
    backgroundColor: COLORS.info + '50',
  },
  checkStatusButtonText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  billStatusResult: {
    marginTop: SPACING.md,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    borderLeftWidth: 3,
  },
  billStatusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  billStatusTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  billStatusDetails: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  billStatusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  billStatusLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  billStatusValue: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '500',
  },
  billStatusError: {
    color: COLORS.error,
    fontSize: 13,
    marginTop: SPACING.xs,
  },
  autoProcessButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.success,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginTop: SPACING.sm,
  },
  autoProcessButtonText: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  alreadyProcessedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.success + '20',
    padding: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    marginTop: SPACING.sm,
  },
  alreadyProcessedText: {
    color: COLORS.success,
    fontSize: 13,
    marginLeft: SPACING.xs,
    flex: 1,
  },
  processedSuccessBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.success + '20',
    padding: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    marginTop: SPACING.sm,
  },
  processedSuccessText: {
    color: COLORS.success,
    fontSize: 13,
    fontWeight: '600',
    marginLeft: SPACING.xs,
    flex: 1,
  },
});
