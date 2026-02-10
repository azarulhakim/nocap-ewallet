import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  Modal,
  Platform,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COLORS, SPACING, BORDER_RADIUS, formatDateTime } from '../lib/constants';
import { supabase, invokeEdgeFunction } from '../lib/supabase';

const isWeb = Platform.OS === 'web';

// Status ID to human-readable mapping
const STATUS_MAP: Record<string, { label: string; color: string }> = {
  '1': { label: 'Pending', color: COLORS.warning },
  '2': { label: 'Processing', color: '#3B82F6' },
  '3': { label: 'Failed', color: COLORS.error },
  '4': { label: 'Paid / Completed', color: COLORS.success },
  '5': { label: 'Expired', color: COLORS.textMuted },
  'success': { label: 'Success', color: COLORS.success },
  'completed': { label: 'Completed', color: COLORS.success },
  'failed': { label: 'Failed', color: COLORS.error },
  'pending': { label: 'Pending', color: COLORS.warning },
  'paid': { label: 'Paid', color: COLORS.success },
};

const PROCESSING_STATUS_MAP: Record<string, { label: string; color: string; icon: string }> = {
  'received': { label: 'Received', color: '#3B82F6', icon: 'arrow-down-circle' },
  'processing': { label: 'Processing', color: COLORS.warning, icon: 'hourglass' },
  'success': { label: 'Success', color: COLORS.success, icon: 'checkmark-circle' },
  'failed': { label: 'Failed', color: COLORS.error, icon: 'close-circle' },
  'skipped': { label: 'Skipped', color: COLORS.textMuted, icon: 'remove-circle' },
};

interface WebhookEvent {
  id: string;
  event_type: string;
  source: string;
  method: string;
  url: string;
  payload: any;
  processing_status: string;
  signature_valid: boolean | null;
  signature_computed: string | null;
  signature_received: string | null;
  error_message: string | null;
  topup_id: string | null;
  bill_code: string | null;
  payment_reference: string | null;
  response_status: number | null;
  response_body: any;
  processing_duration_ms: number | null;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  processed_at: string | null;
  metadata: any;
  retry_count: number | null;
  max_retries: number | null;
  last_retry_at: string | null;
  next_retry_at: string | null;
  retry_exhausted: boolean | null;
}


type FilterStatus = 'all' | 'success' | 'failed' | 'processing' | 'received' | 'skipped';
type DateRange = 'all' | '1h' | '24h' | '7d' | '30d';

export default function WebhookLogsScreen() {
  const router = useRouter();
  const [events, setEvents] = useState<WebhookEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('all');
  const [filterDateRange, setFilterDateRange] = useState<DateRange>('24h');
  const [selectedEvent, setSelectedEvent] = useState<WebhookEvent | null>(null);
  const [showDetailModal, setShowDetailModal] = useState(false);
  const [showSimulateModal, setShowSimulateModal] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());
  const [stats, setStats] = useState({ total: 0, success: 0, failed: 0, pending: 0, sigValid: 0, sigInvalid: 0 });

  // Retry state
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryResult, setRetryResult] = useState<any>(null);
  const [processingRetries, setProcessingRetries] = useState(false);
  const [batchRetryResult, setBatchRetryResult] = useState<any>(null);

  // Simulate webhook form
  const [simBillCode, setSimBillCode] = useState('TEST-BILL-001');
  const [simOrderId, setSimOrderId] = useState('');
  const [simStatusId, setSimStatusId] = useState('4');
  const [simAmount, setSimAmount] = useState('10.00');
  const [simReference, setSimReference] = useState('');
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState<any>(null);
  const autoRefreshRef = useRef<ReturnType<typeof setInterval> | null>(null);


  // Fetch webhook events
  const fetchEvents = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);

    try {
      let query = supabase
        .from('webhook_events')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);

      // Apply status filter
      if (filterStatus !== 'all') {
        query = query.eq('processing_status', filterStatus);
      }

      // Apply date range filter
      if (filterDateRange !== 'all') {
        const now = new Date();
        let cutoff: Date;
        switch (filterDateRange) {
          case '1h': cutoff = new Date(now.getTime() - 60 * 60 * 1000); break;
          case '24h': cutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000); break;
          case '7d': cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000); break;
          case '30d': cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000); break;
          default: cutoff = new Date(0);
        }
        query = query.gte('created_at', cutoff.toISOString());
      }

      const { data, error } = await query;

      if (error) {
        console.error('Error fetching webhook events:', error);
      } else {
        setEvents(data || []);
        // Calculate stats
        const allEvents = data || [];
        setStats({
          total: allEvents.length,
          success: allEvents.filter(e => e.processing_status === 'success').length,
          failed: allEvents.filter(e => e.processing_status === 'failed').length,
          pending: allEvents.filter(e => e.processing_status === 'processing' || e.processing_status === 'received').length,
          sigValid: allEvents.filter(e => e.signature_valid === true).length,
          sigInvalid: allEvents.filter(e => e.signature_valid === false).length,
        });
      }
    } catch (e) {
      console.error('Error:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLastRefresh(new Date());
    }
  }, [filterStatus, filterDateRange]);

  // Initial load
  useEffect(() => {
    fetchEvents(true);
  }, [fetchEvents]);

  // Auto-refresh every 10 seconds
  useEffect(() => {
    if (autoRefresh) {
      autoRefreshRef.current = setInterval(() => {
        fetchEvents(false);
      }, 10000);
    }
    return () => {
      if (autoRefreshRef.current) {
        clearInterval(autoRefreshRef.current);
        autoRefreshRef.current = null;
      }
    };
  }, [autoRefresh, fetchEvents]);

  const handleManualRefresh = () => {
    setRefreshing(true);
    fetchEvents(false);
  };

  const handleSimulateWebhook = async () => {
    setSimulating(true);
    setSimResult(null);
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'simulate-webhook',
        bill_code: simBillCode,
        order_id: simOrderId || `ORD-${Date.now()}`,
        status_id: simStatusId,
        amount: simAmount,
        reference: simReference || undefined,
        ref1: simReference || undefined,
      });

      if (error) {
        setSimResult({ success: false, error: error.message });
      } else {
        setSimResult(data);
        // Refresh events to show the new simulated webhook
        setTimeout(() => fetchEvents(false), 1000);
      }
    } catch (e: any) {
      setSimResult({ success: false, error: e.message });
    } finally {
      setSimulating(false);
    }
  };

  // Retry a single failed webhook event
  const handleRetryEvent = async (eventId: string) => {
    setRetryingId(eventId);
    setRetryResult(null);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-retry-processor', {
        action: 'retry-single',
        event_id: eventId,
      });
      if (error) {
        setRetryResult({ success: false, error: error.message, event_id: eventId });
      } else {
        setRetryResult(data);
        setTimeout(() => fetchEvents(false), 1000);
      }
    } catch (e: any) {
      setRetryResult({ success: false, error: e.message, event_id: eventId });
    } finally {
      setRetryingId(null);
    }
  };

  // Process all pending retries
  const handleProcessAllRetries = async () => {
    setProcessingRetries(true);
    setBatchRetryResult(null);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-retry-processor', {
        action: 'process-retries',
        limit: 20,
      });
      if (error) {
        setBatchRetryResult({ success: false, error: error.message });
      } else {
        setBatchRetryResult(data);
        setTimeout(() => fetchEvents(false), 1500);
      }
    } catch (e: any) {
      setBatchRetryResult({ success: false, error: e.message });
    } finally {
      setProcessingRetries(false);
    }
  };

  // Reset exhausted retries for a single event
  const handleResetExhausted = async (eventId: string) => {
    try {
      await invokeEdgeFunction('webhook-retry-processor', {
        action: 'reset-exhausted',
        event_id: eventId,
      });
      setTimeout(() => fetchEvents(false), 500);
    } catch (e) {
      console.error('Reset failed:', e);
    }
  };


  const getStatusInfo = (statusId: string | number | undefined): { label: string; color: string } => {
    if (!statusId) return { label: 'Unknown', color: COLORS.textMuted };
    return STATUS_MAP[String(statusId)] || { label: String(statusId), color: COLORS.textMuted };
  };

  const getProcessingStatusInfo = (status: string) => {
    return PROCESSING_STATUS_MAP[status] || { label: status, color: COLORS.textMuted, icon: 'help-circle' };
  };

  const formatDuration = (ms: number | null): string => {
    if (!ms) return '-';
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  };

  const renderEventCard = (event: WebhookEvent) => {
    const processingInfo = getProcessingStatusInfo(event.processing_status);
    const statusId = event.metadata?.status_id || event.payload?.status_id || event.payload?.status;
    const statusInfo = getStatusInfo(statusId);
    const orderId = event.metadata?.order_id || event.payload?.order_id || event.payload?.orderId || '-';
    const amount = event.metadata?.amount || event.payload?.amount || '-';
    const walletCredited = event.metadata?.wallet_credited === true;
    const isTest = event.event_type === 'test';

    return (
      <TouchableOpacity
        key={event.id}
        style={[styles.eventCard, isTest && styles.eventCardTest]}
        onPress={() => { setSelectedEvent(event); setShowDetailModal(true); }}
        activeOpacity={0.7}
      >
        {/* Header Row */}
        <View style={styles.eventHeader}>
          <View style={styles.eventHeaderLeft}>
            <Ionicons
              name={processingInfo.icon as any}
              size={20}
              color={processingInfo.color}
            />
            <View style={[styles.processingBadge, { backgroundColor: processingInfo.color + '20' }]}>
              <Text style={[styles.processingBadgeText, { color: processingInfo.color }]}>
                {processingInfo.label}
              </Text>
            </View>
            {isTest && (
              <View style={[styles.processingBadge, { backgroundColor: '#8B5CF620' }]}>
                <Text style={[styles.processingBadgeText, { color: '#8B5CF6' }]}>TEST</Text>
              </View>
            )}
          </View>
          <Text style={styles.eventTime}>
            {formatDateTime(event.created_at)}
          </Text>
        </View>

        {/* Details Grid */}
        <View style={styles.eventDetails}>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Bill Code</Text>
            <Text style={styles.detailValue} numberOfLines={1}>
              {event.bill_code || '-'}
            </Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Order ID</Text>
            <Text style={styles.detailValue} numberOfLines={1}>{orderId}</Text>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Status ID</Text>
            <View style={[styles.statusBadge, { backgroundColor: statusInfo.color + '20' }]}>
              <Text style={[styles.statusBadgeText, { color: statusInfo.color }]}>
                {statusId ? `${statusId} - ${statusInfo.label}` : 'N/A'}
              </Text>
            </View>
          </View>
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Amount</Text>
            <Text style={styles.detailValueBold}>
              {amount !== '-' ? `RM ${Number(amount).toFixed(2)}` : '-'}
            </Text>
          </View>
        </View>

        {/* Footer Row */}
        <View style={styles.eventFooter}>
          {/* Signature Verification */}
          <View style={styles.footerItem}>
            {event.signature_valid === true ? (
              <View style={styles.sigBadge}>
                <Ionicons name="shield-checkmark" size={14} color={COLORS.success} />
                <Text style={[styles.sigText, { color: COLORS.success }]}>Sig Valid</Text>
              </View>
            ) : event.signature_valid === false ? (
              <View style={styles.sigBadge}>
                <Ionicons name="shield" size={14} color={COLORS.error} />
                <Text style={[styles.sigText, { color: COLORS.error }]}>Sig Failed</Text>
              </View>
            ) : (
              <View style={styles.sigBadge}>
                <Ionicons name="shield-outline" size={14} color={COLORS.textMuted} />
                <Text style={[styles.sigText, { color: COLORS.textMuted }]}>No Sig</Text>
              </View>
            )}
          </View>

          {/* Wallet Credited */}
          <View style={styles.footerItem}>
            {walletCredited ? (
              <View style={styles.sigBadge}>
                <Ionicons name="wallet" size={14} color={COLORS.success} />
                <Text style={[styles.sigText, { color: COLORS.success }]}>Credited</Text>
              </View>
            ) : event.processing_status === 'success' && event.metadata?.wallet_credited === false ? (
              <View style={styles.sigBadge}>
                <Ionicons name="wallet-outline" size={14} color={COLORS.textMuted} />
                <Text style={[styles.sigText, { color: COLORS.textMuted }]}>Not Credited</Text>
              </View>
            ) : (
              <View style={styles.sigBadge}>
                <Ionicons name="wallet-outline" size={14} color={COLORS.textMuted} />
                <Text style={[styles.sigText, { color: COLORS.textMuted }]}>-</Text>
              </View>
            )}
          </View>

          {/* Duration */}
          <View style={styles.footerItem}>
            <Ionicons name="time-outline" size={14} color={COLORS.textMuted} />
            <Text style={styles.footerText}>{formatDuration(event.processing_duration_ms)}</Text>
          </View>
        </View>

        {/* Error message if failed */}
        {event.error_message && (
          <View style={styles.errorRow}>
            <Ionicons name="alert-circle" size={14} color={COLORS.error} />
            <Text style={styles.errorText} numberOfLines={2}>{event.error_message}</Text>
          </View>
        )}

        {/* Retry Info & Button for failed events */}
        {event.processing_status === 'failed' && (
          <View style={styles.retryRow}>
            {event.retry_count != null && event.retry_count > 0 && (
              <Text style={styles.retryInfo}>
                Retries: {event.retry_count}/{event.max_retries || 3}
                {event.last_retry_at ? ` | Last: ${formatDateTime(event.last_retry_at)}` : ''}
              </Text>
            )}
            {event.retry_exhausted ? (
              <View style={styles.retryExhaustedRow}>
                <View style={styles.retryExhaustedBadge}>
                  <Ionicons name="alert" size={12} color={COLORS.error} />
                  <Text style={styles.retryExhaustedText}>Retries Exhausted</Text>
                </View>
                <TouchableOpacity
                  style={styles.resetRetryBtn}
                  onPress={(e) => { e.stopPropagation?.(); handleResetExhausted(event.id); }}
                >
                  <Ionicons name="refresh-circle" size={14} color={COLORS.warning} />
                  <Text style={styles.resetRetryText}>Reset</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={(e) => { e.stopPropagation?.(); handleRetryEvent(event.id); }}
                disabled={retryingId === event.id}
              >
                {retryingId === event.id ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <>
                    <Ionicons name="refresh" size={14} color={COLORS.primary} />
                    <Text style={styles.retryBtnText}>Retry</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        )}
      </TouchableOpacity>
    );
  };


  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={[styles.header, isWeb && { paddingTop: SPACING.lg }]}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Webhook Logs</Text>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={[styles.autoRefreshBtn, autoRefresh && styles.autoRefreshBtnActive]}
            onPress={() => setAutoRefresh(!autoRefresh)}
          >
            <Ionicons name="sync" size={16} color={autoRefresh ? COLORS.success : COLORS.textMuted} />
            <Text style={[styles.autoRefreshText, autoRefresh && { color: COLORS.success }]}>
              {autoRefresh ? 'Auto' : 'Off'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.refreshBtn} onPress={handleManualRefresh}>
            <Ionicons name="refresh" size={20} color={COLORS.primary} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        style={styles.content}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleManualRefresh} tintColor={COLORS.primary} />
        }
      >
        {/* Stats Cards */}
        <View style={styles.statsRow}>
          <View style={[styles.statCard, { borderLeftColor: COLORS.primary }]}>
            <Text style={styles.statValue}>{stats.total}</Text>
            <Text style={styles.statLabel}>Total</Text>
          </View>
          <View style={[styles.statCard, { borderLeftColor: COLORS.success }]}>
            <Text style={[styles.statValue, { color: COLORS.success }]}>{stats.success}</Text>
            <Text style={styles.statLabel}>Success</Text>
          </View>
          <View style={[styles.statCard, { borderLeftColor: COLORS.error }]}>
            <Text style={[styles.statValue, { color: COLORS.error }]}>{stats.failed}</Text>
            <Text style={styles.statLabel}>Failed</Text>
          </View>
          <View style={[styles.statCard, { borderLeftColor: COLORS.warning }]}>
            <Text style={[styles.statValue, { color: COLORS.warning }]}>{stats.sigInvalid}</Text>
            <Text style={styles.statLabel}>Sig Fail</Text>
          </View>
        </View>

        {/* Last Refresh */}
        <Text style={styles.lastRefreshText}>
          Last refreshed: {lastRefresh.toLocaleTimeString()} {autoRefresh ? '(auto-refreshing every 10s)' : ''}
        </Text>

        {/* Filters */}
        <View style={styles.filtersSection}>
          <Text style={styles.filterTitle}>Status Filter</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
            {(['all', 'success', 'failed', 'processing', 'received', 'skipped'] as FilterStatus[]).map((status) => (
              <TouchableOpacity
                key={status}
                style={[styles.filterChip, filterStatus === status && styles.filterChipActive]}
                onPress={() => setFilterStatus(status)}
              >
                <Text style={[styles.filterChipText, filterStatus === status && styles.filterChipTextActive]}>
                  {status === 'all' ? 'All' : status.charAt(0).toUpperCase() + status.slice(1)}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <Text style={[styles.filterTitle, { marginTop: SPACING.sm }]}>Date Range</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
            {([
              { key: '1h', label: 'Last Hour' },
              { key: '24h', label: 'Last 24h' },
              { key: '7d', label: 'Last 7 Days' },
              { key: '30d', label: 'Last 30 Days' },
              { key: 'all', label: 'All Time' },
            ] as { key: DateRange; label: string }[]).map((item) => (
              <TouchableOpacity
                key={item.key}
                style={[styles.filterChip, filterDateRange === item.key && styles.filterChipActive]}
                onPress={() => setFilterDateRange(item.key)}
              >
                <Text style={[styles.filterChipText, filterDateRange === item.key && styles.filterChipTextActive]}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Simulate Webhook Button */}
        <TouchableOpacity
          style={styles.simulateButton}
          onPress={() => setShowSimulateModal(true)}
        >
          <Ionicons name="flask" size={20} color="#FFFFFF" />
          <Text style={styles.simulateButtonText}>Simulate Webhook</Text>
        </TouchableOpacity>

        {/* Events List */}
        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={styles.loadingText}>Loading webhook events...</Text>
          </View>
        ) : events.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="document-text-outline" size={64} color={COLORS.textMuted} />
            <Text style={styles.emptyTitle}>No Webhook Events</Text>
            <Text style={styles.emptyText}>
              No webhook callbacks have been received yet. Use the "Simulate Webhook" button to test.
            </Text>
          </View>
        ) : (
          <>
            <Text style={styles.resultCount}>
              Showing {events.length} event{events.length !== 1 ? 's' : ''}
            </Text>
            {events.map(renderEventCard)}
          </>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Detail Modal */}
      <Modal
        visible={showDetailModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowDetailModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.detailModal}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Webhook Event Details</Text>
              <TouchableOpacity onPress={() => setShowDetailModal(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>
            {selectedEvent && (
              <ScrollView style={styles.modalContent} showsVerticalScrollIndicator={false}>
                {/* Processing Status */}
                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>Processing Status</Text>
                  <View style={[styles.modalStatusBadge, { backgroundColor: getProcessingStatusInfo(selectedEvent.processing_status).color + '20' }]}>
                    <Ionicons name={getProcessingStatusInfo(selectedEvent.processing_status).icon as any} size={20} color={getProcessingStatusInfo(selectedEvent.processing_status).color} />
                    <Text style={[styles.modalStatusText, { color: getProcessingStatusInfo(selectedEvent.processing_status).color }]}>
                      {getProcessingStatusInfo(selectedEvent.processing_status).label}
                    </Text>
                  </View>
                </View>

                {/* Key Info */}
                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>Key Information</Text>
                  {[
                    { label: 'Event ID', value: selectedEvent.id },
                    { label: 'Event Type', value: selectedEvent.event_type },
                    { label: 'Bill Code', value: selectedEvent.bill_code || '-' },
                    { label: 'Payment Ref', value: selectedEvent.payment_reference || '-' },
                    { label: 'Order ID', value: selectedEvent.metadata?.order_id || selectedEvent.payload?.order_id || '-' },
                    { label: 'Status ID', value: selectedEvent.metadata?.status_id || selectedEvent.payload?.status_id || '-' },
                    { label: 'Amount', value: selectedEvent.metadata?.amount ? `RM ${Number(selectedEvent.metadata.amount).toFixed(2)}` : '-' },
                    { label: 'Created', value: formatDateTime(selectedEvent.created_at) },
                    { label: 'Processed', value: selectedEvent.processed_at ? formatDateTime(selectedEvent.processed_at) : '-' },
                    { label: 'Duration', value: formatDuration(selectedEvent.processing_duration_ms) },
                    { label: 'IP Address', value: selectedEvent.ip_address || '-' },
                    { label: 'HTTP Status', value: selectedEvent.response_status ? String(selectedEvent.response_status) : '-' },
                  ].map((item, idx) => (
                    <View key={idx} style={styles.modalDetailRow}>
                      <Text style={styles.modalDetailLabel}>{item.label}</Text>
                      <Text style={styles.modalDetailValue} selectable>{item.value}</Text>
                    </View>
                  ))}
                </View>

                {/* Signature Verification */}
                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>Signature Verification</Text>
                  <View style={styles.modalDetailRow}>
                    <Text style={styles.modalDetailLabel}>Result</Text>
                    {selectedEvent.signature_valid === true ? (
                      <View style={[styles.sigBadge, { backgroundColor: COLORS.success + '20', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }]}>
                        <Ionicons name="shield-checkmark" size={16} color={COLORS.success} />
                        <Text style={[styles.sigText, { color: COLORS.success, fontWeight: '600' }]}>PASS</Text>
                      </View>
                    ) : selectedEvent.signature_valid === false ? (
                      <View style={[styles.sigBadge, { backgroundColor: COLORS.error + '20', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }]}>
                        <Ionicons name="shield" size={16} color={COLORS.error} />
                        <Text style={[styles.sigText, { color: COLORS.error, fontWeight: '600' }]}>FAIL</Text>
                      </View>
                    ) : (
                      <Text style={styles.modalDetailValue}>Not Verified</Text>
                    )}
                  </View>
                  <View style={styles.modalDetailRow}>
                    <Text style={styles.modalDetailLabel}>Method</Text>
                    <Text style={styles.modalDetailValue}>{selectedEvent.metadata?.signature_method || '-'}</Text>
                  </View>
                  {selectedEvent.signature_received && (
                    <View style={styles.modalDetailRow}>
                      <Text style={styles.modalDetailLabel}>Received</Text>
                      <Text style={[styles.modalDetailValue, { fontSize: 11 }]} selectable>{selectedEvent.signature_received}</Text>
                    </View>
                  )}
                  {selectedEvent.signature_computed && (
                    <View style={styles.modalDetailRow}>
                      <Text style={styles.modalDetailLabel}>Computed</Text>
                      <Text style={[styles.modalDetailValue, { fontSize: 11 }]} selectable>{selectedEvent.signature_computed}</Text>
                    </View>
                  )}
                </View>

                {/* Wallet Status */}
                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>Wallet Status</Text>
                  <View style={styles.modalDetailRow}>
                    <Text style={styles.modalDetailLabel}>Credited</Text>
                    <Text style={[styles.modalDetailValue, {
                      color: selectedEvent.metadata?.wallet_credited ? COLORS.success : COLORS.textMuted,
                      fontWeight: '600',
                    }]}>
                      {selectedEvent.metadata?.wallet_credited === true ? 'Yes' :
                       selectedEvent.metadata?.wallet_credited === false ? 'No' : '-'}
                    </Text>
                  </View>
                  {selectedEvent.metadata?.new_balance && (
                    <View style={styles.modalDetailRow}>
                      <Text style={styles.modalDetailLabel}>New Balance</Text>
                      <Text style={[styles.modalDetailValue, { color: COLORS.success }]}>
                        RM {Number(selectedEvent.metadata.new_balance).toFixed(2)}
                      </Text>
                    </View>
                  )}
                </View>

                {/* Error */}
                {selectedEvent.error_message && (
                  <View style={styles.modalSection}>
                    <Text style={styles.modalSectionTitle}>Error</Text>
                    <View style={styles.errorBox}>
                      <Text style={styles.errorBoxText} selectable>{selectedEvent.error_message}</Text>
                    </View>
                  </View>
                )}

                {/* Raw Payload */}
                <View style={styles.modalSection}>
                  <Text style={styles.modalSectionTitle}>Raw Payload</Text>
                  <View style={styles.codeBlock}>
                    <Text style={styles.codeText} selectable>
                      {JSON.stringify(selectedEvent.payload, null, 2)}
                    </Text>
                  </View>
                </View>

                {/* Response Body */}
                {selectedEvent.response_body && (
                  <View style={styles.modalSection}>
                    <Text style={styles.modalSectionTitle}>Response Body</Text>
                    <View style={styles.codeBlock}>
                      <Text style={styles.codeText} selectable>
                        {JSON.stringify(selectedEvent.response_body, null, 2)}
                      </Text>
                    </View>
                  </View>
                )}

                {/* Metadata */}
                {selectedEvent.metadata && (
                  <View style={styles.modalSection}>
                    <Text style={styles.modalSectionTitle}>Metadata</Text>
                    <View style={styles.codeBlock}>
                      <Text style={styles.codeText} selectable>
                        {JSON.stringify(selectedEvent.metadata, null, 2)}
                      </Text>
                    </View>
                  </View>
                )}

                <View style={{ height: 40 }} />
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Simulate Webhook Modal */}
      <Modal
        visible={showSimulateModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowSimulateModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.simulateModal}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Simulate Webhook</Text>
              <TouchableOpacity onPress={() => { setShowSimulateModal(false); setSimResult(null); }}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalContent} showsVerticalScrollIndicator={false}>
              <Text style={styles.simulateDescription}>
                Send a test webhook payload to the edge function. This will log a test event and generate the correct HMAC SHA256 signature for debugging.
              </Text>

              <Text style={styles.inputLabel}>Bill Code</Text>
              <TextInput
                style={[styles.input, isWeb && { outlineStyle: 'none' } as any]}
                value={simBillCode}
                onChangeText={setSimBillCode}
                placeholder="e.g., TEST-BILL-001"
                placeholderTextColor={COLORS.textMuted}
              />

              <Text style={styles.inputLabel}>Order ID (auto-generated if empty)</Text>
              <TextInput
                style={[styles.input, isWeb && { outlineStyle: 'none' } as any]}
                value={simOrderId}
                onChangeText={setSimOrderId}
                placeholder="Leave empty for auto-generated"
                placeholderTextColor={COLORS.textMuted}
              />

              <Text style={styles.inputLabel}>Status ID</Text>
              <View style={styles.statusOptions}>
                {[
                  { id: '1', label: 'Pending' },
                  { id: '2', label: 'Processing' },
                  { id: '3', label: 'Failed' },
                  { id: '4', label: 'Paid' },
                ].map((opt) => (
                  <TouchableOpacity
                    key={opt.id}
                    style={[styles.statusOption, simStatusId === opt.id && styles.statusOptionActive]}
                    onPress={() => setSimStatusId(opt.id)}
                  >
                    <Text style={[styles.statusOptionText, simStatusId === opt.id && styles.statusOptionTextActive]}>
                      {opt.id} - {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.inputLabel}>Amount (MYR)</Text>
              <TextInput
                style={[styles.input, isWeb && { outlineStyle: 'none' } as any]}
                value={simAmount}
                onChangeText={setSimAmount}
                placeholder="10.00"
                placeholderTextColor={COLORS.textMuted}
                keyboardType="decimal-pad"
              />

              <Text style={styles.inputLabel}>Payment Reference (optional - links to topup record)</Text>
              <TextInput
                style={[styles.input, isWeb && { outlineStyle: 'none' } as any]}
                value={simReference}
                onChangeText={setSimReference}
                placeholder="e.g., TOP1234567890ABCD"
                placeholderTextColor={COLORS.textMuted}
              />

              <TouchableOpacity
                style={[styles.sendButton, simulating && styles.sendButtonDisabled]}
                onPress={handleSimulateWebhook}
                disabled={simulating}
              >
                {simulating ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="send" size={18} color="#FFFFFF" />
                    <Text style={styles.sendButtonText}>Send Test Webhook</Text>
                  </>
                )}
              </TouchableOpacity>

              {/* Result */}
              {simResult && (
                <View style={[styles.simResultBox, simResult.success ? styles.simResultSuccess : styles.simResultError]}>
                  <Text style={styles.simResultTitle}>
                    {simResult.success ? 'Webhook Simulated Successfully' : 'Simulation Failed'}
                  </Text>
                  {simResult.signature && (
                    <View style={{ marginTop: SPACING.sm }}>
                      <Text style={styles.simResultLabel}>Generated Signature (SHA256):</Text>
                      <Text style={styles.simResultCode} selectable>{simResult.signature}</Text>
                    </View>
                  )}
                  {simResult.signature_message && (
                    <View style={{ marginTop: SPACING.xs }}>
                      <Text style={styles.simResultLabel}>Signature Input:</Text>
                      <Text style={styles.simResultCode} selectable>{simResult.signature_message}</Text>
                    </View>
                  )}
                  {simResult.webhook_event_id && (
                    <View style={{ marginTop: SPACING.xs }}>
                      <Text style={styles.simResultLabel}>Event ID:</Text>
                      <Text style={styles.simResultCode} selectable>{simResult.webhook_event_id}</Text>
                    </View>
                  )}
                  {simResult.error && (
                    <Text style={[styles.simResultCode, { color: COLORS.error, marginTop: SPACING.sm }]}>
                      {simResult.error}
                    </Text>
                  )}
                </View>
              )}

              <View style={{ height: 40 }} />
            </ScrollView>
          </View>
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingTop: 60,
    paddingBottom: SPACING.md,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  autoRefreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  autoRefreshBtnActive: {
    borderColor: COLORS.success,
    backgroundColor: COLORS.success + '10',
  },
  autoRefreshText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  refreshBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: COLORS.primary + '15',
  },
  content: {
    flex: 1,
    paddingHorizontal: SPACING.md,
  },
  statsRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.md,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    borderLeftWidth: 3,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.text,
  },
  statLabel: {
    fontSize: 11,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  lastRefreshText: {
    fontSize: 11,
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  filtersSection: {
    marginBottom: SPACING.md,
  },
  filterTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginBottom: SPACING.xs,
  },
  filterScroll: {
    flexDirection: 'row',
  },
  filterChip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: SPACING.sm,
  },
  filterChipActive: {
    backgroundColor: COLORS.primary,
    borderColor: COLORS.primary,
  },
  filterChipText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    fontWeight: '500',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  simulateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    backgroundColor: '#8B5CF6',
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    marginBottom: SPACING.md,
  },
  simulateButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  loadingContainer: {
    alignItems: 'center',
    paddingVertical: SPACING.xl * 2,
  },
  loadingText: {
    color: COLORS.textMuted,
    marginTop: SPACING.md,
    fontSize: 14,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: SPACING.xl * 2,
  },
  emptyTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginTop: SPACING.md,
  },
  emptyText: {
    color: COLORS.textMuted,
    fontSize: 14,
    textAlign: 'center',
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.xl,
  },
  resultCount: {
    fontSize: 13,
    color: COLORS.textMuted,
    marginBottom: SPACING.sm,
  },
  eventCard: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  eventCardTest: {
    borderColor: '#8B5CF640',
    borderStyle: 'dashed',
  },
  eventHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  eventHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  processingBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm,
  },
  processingBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  eventTime: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  eventDetails: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.sm,
    marginBottom: SPACING.sm,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 3,
  },
  detailLabel: {
    fontSize: 12,
    color: COLORS.textMuted,
    width: 80,
  },
  detailValue: {
    fontSize: 12,
    color: COLORS.text,
    flex: 1,
    textAlign: 'right',
  },
  detailValueBold: {
    fontSize: 13,
    color: COLORS.text,
    fontWeight: '600',
    flex: 1,
    textAlign: 'right',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  eventFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sigBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  sigText: {
    fontSize: 11,
    fontWeight: '500',
  },
  footerText: {
    fontSize: 11,
    color: COLORS.textMuted,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.xs,
    marginTop: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.error + '20',
  },
  errorText: {
    fontSize: 12,
    color: COLORS.error,
    flex: 1,
  },
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  detailModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '85%',
  },
  simulateModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '80%',
  },
  modalHandle: {
    width: 40,
    height: 4,
    backgroundColor: COLORS.border,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: SPACING.sm,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  modalContent: {
    padding: SPACING.lg,
  },
  modalSection: {
    marginBottom: SPACING.lg,
  },
  modalSectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: SPACING.sm,
  },
  modalStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    alignSelf: 'flex-start',
  },
  modalStatusText: {
    fontSize: 15,
    fontWeight: '600',
  },
  modalDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border + '50',
  },
  modalDetailLabel: {
    fontSize: 13,
    color: COLORS.textMuted,
    width: 100,
  },
  modalDetailValue: {
    fontSize: 13,
    color: COLORS.text,
    flex: 1,
    textAlign: 'right',
  },
  errorBox: {
    backgroundColor: COLORS.error + '10',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    borderLeftWidth: 3,
    borderLeftColor: COLORS.error,
  },
  errorBoxText: {
    fontSize: 13,
    color: COLORS.error,
    lineHeight: 18,
  },
  codeBlock: {
    backgroundColor: '#1E1E2E',
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
  },
  codeText: {
    fontSize: 11,
    color: '#CDD6F4',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    lineHeight: 16,
  },
  // Simulate form
  simulateDescription: {
    fontSize: 13,
    color: COLORS.textSecondary,
    lineHeight: 18,
    marginBottom: SPACING.lg,
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginBottom: SPACING.xs,
    marginTop: SPACING.md,
  },
  input: {
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  statusOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  statusOption: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  statusOptionActive: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primary + '15',
  },
  statusOptionText: {
    fontSize: 13,
    color: COLORS.textSecondary,
    fontWeight: '500',
  },
  statusOptionTextActive: {
    color: COLORS.primary,
    fontWeight: '600',
  },
  sendButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    backgroundColor: '#8B5CF6',
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    marginTop: SPACING.lg,
  },
  sendButtonDisabled: {
    opacity: 0.6,
  },
  sendButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
  },
  simResultBox: {
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginTop: SPACING.md,
    borderWidth: 1,
  },
  simResultSuccess: {
    backgroundColor: COLORS.success + '10',
    borderColor: COLORS.success + '30',
  },
  simResultError: {
    backgroundColor: COLORS.error + '10',
    borderColor: COLORS.error + '30',
  },
  simResultTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.text,
  },
  simResultLabel: {
    fontSize: 12,
    color: COLORS.textMuted,
    marginBottom: 2,
  },
  simResultCode: {
    fontSize: 11,
    color: COLORS.text,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    backgroundColor: COLORS.background,
    padding: SPACING.sm,
    borderRadius: BORDER_RADIUS.sm,
  },
  // Retry styles
  retryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: SPACING.sm,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  retryInfo: {
    fontSize: 11,
    color: COLORS.textMuted,
    flex: 1,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.primary + '12',
    borderWidth: 1,
    borderColor: COLORS.primary + '30',
  },
  retryBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.primary,
  },
  retryExhaustedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  retryExhaustedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderRadius: BORDER_RADIUS.sm,
    backgroundColor: COLORS.error + '12',
  },
  retryExhaustedText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.error,
  },
  resetRetryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderRadius: BORDER_RADIUS.sm,
    backgroundColor: COLORS.warning + '12',
    borderWidth: 1,
    borderColor: COLORS.warning + '30',
  },
  resetRetryText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.warning,
  },
});
