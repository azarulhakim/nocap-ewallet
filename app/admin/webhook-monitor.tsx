
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl,
  StatusBar, ActivityIndicator, Dimensions, Platform, TextInput, Modal, Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COLORS, SPACING, BORDER_RADIUS, formatDateTime } from '../lib/constants';
import { invokeEdgeFunction } from '../lib/supabase';
import { showAlert, showAlertWithButtons } from '../lib/crossPlatformAlert';

const { width: SCREEN_WIDTH } = Dimensions.get('window');


interface WebhookEvent {
  id: string; event_type: string; source: string; method: string; url: string;
  headers: any; payload: any; processing_status: string;
  signature_valid: boolean | null; signature_computed: string | null; signature_received: string | null;
  error_message: string | null; topup_id: string | null; bill_code: string | null;
  payment_reference: string | null; response_status: number | null; response_body: any;
  processing_duration_ms: number | null; ip_address: string | null; user_agent: string | null;
  replay_of: string | null; replay_count: number; retry_count: number; max_retries: number;
  next_retry_at: string | null; retries_exhausted: boolean; last_retry_at: string | null;
  retry_history: any[]; retry_backoff_schedule: number[]; created_at: string; processed_at: string | null; metadata: any;
}

interface WebhookStats {
  total: number; byStatus: Record<string, number>; byEventType: Record<string, number>;
  bySource: Record<string, number>;
  signature: { valid: number; invalid: number; not_checked: number };
  performance: { avgDurationMs: number; maxDurationMs: number; minDurationMs: number; p95DurationMs: number };
  timeframes: { last_1h: { total: number; success: number; failed: number }; last_24h: { total: number; success: number; failed: number }; last_7d: { total: number; success: number; failed: number }; last_30d: { total: number; success: number; failed: number } };
  recentErrors: Array<{ id: string; error: string; created_at: string; event_type: string }>;
  successRate: { last_1h: number; last_24h: number; last_7d: number; last_30d: number };
  retry: { pending_retries: number; retries_exhausted: number; total_retried: number };
}

interface RetrySettings {
  auto_retry_enabled: { value: boolean; description: string; updated_at: string };
  retry_backoff_seconds: { value: number[]; description: string; updated_at: string };
  max_retry_attempts: { value: number; description: string; updated_at: string };
  retry_batch_size: { value: number; description: string; updated_at: string };
  admin_notification_on_exhausted: { value: boolean; description: string; updated_at: string };
  [key: string]: any;
}

interface RetryStats {
  pending_retries: number; due_now: number; exhausted: number;
  retried_24h: number; retried_7d: number; success_retries_7d: number; retry_success_rate: number;
}

interface AlertSettings {
  alert_enabled: { value: boolean };
  alert_failure_threshold: { value: number };
  alert_check_window_minutes: { value: number };
  alert_min_events_for_threshold: { value: number };
  alert_on_every_failure: { value: boolean };
  alert_cooldown_minutes: { value: number };
  [key: string]: any;
}

type TabKey = 'overview' | 'events' | 'failed' | 'retry' | 'alerts' | 'test';

const TABS: { key: TabKey; label: string; icon: string }[] = [
  { key: 'overview', label: 'Overview', icon: 'analytics' },
  { key: 'events', label: 'Events', icon: 'list' },
  { key: 'failed', label: 'Failed', icon: 'alert-circle' },
  { key: 'retry', label: 'Retry', icon: 'repeat' },
  { key: 'alerts', label: 'Alerts', icon: 'notifications' },
  { key: 'test', label: 'Test', icon: 'flask' },
];

export default function WebhookMonitorScreen() {
  const router = useRouter();
  const autoRefreshRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);

  const [stats, setStats] = useState<WebhookStats | null>(null);
  const [events, setEvents] = useState<WebhookEvent[]>([]);
  const [eventsPage, setEventsPage] = useState(1);
  const [eventsTotalPages, setEventsTotalPages] = useState(1);
  const [eventsTotal, setEventsTotal] = useState(0);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  const [failedEvents, setFailedEvents] = useState<WebhookEvent[]>([]);
  const [failedLoading, setFailedLoading] = useState(false);
  const [replayingId, setReplayingId] = useState<string | null>(null);

  const [retrySettings, setRetrySettings] = useState<RetrySettings | null>(null);
  const [retryStats, setRetryStats] = useState<RetryStats | null>(null);
  const [retryQueue, setRetryQueue] = useState<WebhookEvent[]>([]);
  const [exhaustedEvents, setExhaustedEvents] = useState<WebhookEvent[]>([]);
  const [processingRetries, setProcessingRetries] = useState(false);
  const [settingUpdating, setSettingUpdating] = useState<string | null>(null);
  const [retrySettingsEnabled, setRetrySettingsEnabled] = useState(true);

  // Alert state
  const [alertSettings, setAlertSettings] = useState<AlertSettings | null>(null);
  const [alertHistory, setAlertHistory] = useState<any[]>([]);
  const [alertLoading, setAlertLoading] = useState(false);
  const [failureRateData, setFailureRateData] = useState<any>(null);
  const [checkingRate, setCheckingRate] = useState(false);

  const [testType, setTestType] = useState('success');
  const [testRef, setTestRef] = useState('');
  const [testBillCode, setTestBillCode] = useState('');
  const [testAmount, setTestAmount] = useState('10.00');
  const [testSending, setTestSending] = useState(false);
  const [testResult, setTestResult] = useState<any>(null);

  const [selectedEvent, setSelectedEvent] = useState<WebhookEvent | null>(null);
  const [eventDetail, setEventDetail] = useState<any>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showDetailModal, setShowDetailModal] = useState(false);

  // Data fetching
  const fetchStats = useCallback(async () => {
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'get-stats' });
      if (!error && data?.success) setStats(data.stats);
    } catch (e) { console.error('Error fetching stats:', e); }
  }, []);

  const fetchEvents = useCallback(async (page = 1) => {
    setEventsLoading(true);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', {
        action: 'get-events', page, pageSize: 20,
        statusFilter: statusFilter || undefined, eventTypeFilter: typeFilter || undefined,
        searchQuery: searchQuery || undefined,
      });
      if (!error && data?.success) {
        setEvents(data.events || []);
        setEventsPage(data.pagination?.page || 1);
        setEventsTotalPages(data.pagination?.totalPages || 1);
        setEventsTotal(data.pagination?.total || 0);
      }
    } catch (e) { console.error('Error fetching events:', e); }
    finally { setEventsLoading(false); }
  }, [statusFilter, typeFilter, searchQuery]);

  const fetchFailedDeliveries = useCallback(async () => {
    setFailedLoading(true);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'get-failed-deliveries', limit: 50 });
      if (!error && data?.success) setFailedEvents(data.events || []);
    } catch (e) { console.error('Error fetching failed:', e); }
    finally { setFailedLoading(false); }
  }, []);

  const fetchRetrySettings = useCallback(async () => {
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'get-retry-settings' });
      if (!error && data?.success) setRetrySettings(data.settings);
    } catch (e) { console.error('Error fetching retry settings:', e); }
  }, []);

  const fetchRetryStats = useCallback(async () => {
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'get-retry-stats' });
      if (!error && data?.success) {
        setRetryStats(data.stats);
        setRetrySettingsEnabled(data.settings?.auto_retry_enabled ?? true);
      }
    } catch (e) { console.error('Error fetching retry stats:', e); }
  }, []);

  const fetchRetryQueue = useCallback(async () => {
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'get-retry-queue', includeExhausted: true, limit: 50 });
      if (!error && data?.success) {
        setRetryQueue(data.queue || []);
        setExhaustedEvents(data.exhausted || []);
      }
    } catch (e) { console.error('Error fetching retry queue:', e); }
  }, []);

  const fetchAlertSettings = useCallback(async () => {
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'get-alert-settings' });
      if (!error && data?.success) setAlertSettings(data.settings);
    } catch (e) { console.error('Error fetching alert settings:', e); }
  }, []);

  const fetchAlertHistory = useCallback(async () => {
    setAlertLoading(true);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'get-alert-history', limit: 30 });
      if (!error && data?.success) setAlertHistory(data.alerts || []);
    } catch (e) { console.error('Error fetching alert history:', e); }
    finally { setAlertLoading(false); }
  }, []);

  const fetchAll = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);
    await Promise.all([fetchStats(), fetchEvents(1), fetchFailedDeliveries(), fetchRetryStats(), fetchRetrySettings(), fetchRetryQueue(), fetchAlertSettings(), fetchAlertHistory()]);
    setLoading(false);
    setRefreshing(false);
  }, [fetchStats, fetchEvents, fetchFailedDeliveries, fetchRetryStats, fetchRetrySettings, fetchRetryQueue, fetchAlertSettings, fetchAlertHistory]);

  useEffect(() => { fetchAll(true); }, []);

  useEffect(() => {
    if (autoRefresh) {
      autoRefreshRef.current = setInterval(() => {
        if (activeTab === 'overview') fetchStats();
        else if (activeTab === 'events') fetchEvents(eventsPage);
        else if (activeTab === 'failed') fetchFailedDeliveries();
        else if (activeTab === 'retry') { fetchRetryStats(); fetchRetryQueue(); }
        else if (activeTab === 'alerts') { fetchAlertHistory(); }
      }, 10000);
    } else {
      if (autoRefreshRef.current) clearInterval(autoRefreshRef.current);
    }
    return () => { if (autoRefreshRef.current) clearInterval(autoRefreshRef.current); };
  }, [autoRefresh, activeTab, eventsPage]);

  useEffect(() => { if (!loading) fetchEvents(1); }, [statusFilter, typeFilter]);

  const onRefresh = async () => { setRefreshing(true); await fetchAll(false); };

  // Actions
  const handleReplay = async (eventId: string) => {
    setReplayingId(eventId);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'replay-webhook', eventId });
      if (error) showAlert('Replay Failed', error.message || 'Unknown error');
      else if (data) {
        showAlert(data.success ? 'Replay Sent' : 'Replay Failed',
          data.success ? `Status: ${data.replay_status}\nDuration: ${data.replay_duration_ms}ms` : `Error: ${data.replay_error || 'Unknown'}`);
        fetchFailedDeliveries(); fetchEvents(eventsPage); fetchStats(); fetchRetryQueue();
      }
    } catch (e: any) { showAlert('Error', e.message || 'Replay failed'); }
    finally { setReplayingId(null); }
  };

  const handleSendTest = async () => {
    setTestSending(true); setTestResult(null);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', {
        action: 'send-test-webhook', testType, reference: testRef || undefined, billCode: testBillCode || undefined, amount: testAmount || '10.00',
      });
      setTestResult(error ? { success: false, error: error.message } : data);
      fetchEvents(1); fetchStats();
    } catch (e: any) { setTestResult({ success: false, error: e.message }); }
    finally { setTestSending(false); }
  };

  const handleViewDetail = async (event: WebhookEvent) => {
    setSelectedEvent(event); setShowDetailModal(true); setDetailLoading(true);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'get-event-detail', eventId: event.id });
      if (!error && data?.success) setEventDetail(data);
    } catch (e) { console.error('Error fetching event detail:', e); }
    finally { setDetailLoading(false); }
  };

  const handleUpdateSetting = async (key: string, value: any) => {
    setSettingUpdating(key);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'update-retry-settings', settingKey: key, settingValue: value });
      if (error) showAlert('Error', error.message || 'Failed to update setting');
      else if (data?.success) { fetchRetrySettings(); fetchRetryStats(); fetchAlertSettings(); }
    } catch (e: any) { showAlert('Error', e.message); }
    finally { setSettingUpdating(null); }
  };

  const handleUpdateAlertSetting = async (key: string, value: any) => {
    setSettingUpdating(key);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'update-alert-settings', settingKey: key, settingValue: value });
      if (error) showAlert('Error', error.message || 'Failed to update');
      else if (data?.success) fetchAlertSettings();
    } catch (e: any) { showAlert('Error', e.message); }
    finally { setSettingUpdating(null); }
  };

  const handleProcessRetries = async (dryRun = false, forceAll = false) => {
    setProcessingRetries(true);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'process-retries', dryRun, forceAll }, { timeoutMs: 60000 });
      if (error) showAlert('Error', error.message || 'Failed');
      else if (data) {
        if (dryRun) showAlert('Dry Run', `Would process ${data.would_process || 0} events.`);
        else { showAlert('Done', `Processed: ${data.processed}\nSucceeded: ${data.succeeded}\nFailed: ${data.failed}\nExhausted: ${data.exhausted}`); fetchRetryStats(); fetchRetryQueue(); fetchFailedDeliveries(); fetchStats(); }
      }
    } catch (e: any) { showAlert('Error', e.message); }
    finally { setProcessingRetries(false); }
  };

  const handleCheckFailureRate = async () => {
    setCheckingRate(true);
    try {
      const { data, error } = await invokeEdgeFunction('webhook-monitor', { action: 'check-failure-rate' });
      if (error) showAlert('Error', error.message);
      else if (data) {
        setFailureRateData(data);
        if (data.alert_sent) showAlert('Alert Sent', `Failure rate ${data.failure_rate}% exceeds threshold ${data.threshold}%. Admin notifications sent.`);
        else if (data.threshold_exceeded && data.cooldown_active) showAlert('Cooldown Active', `Threshold exceeded (${data.failure_rate}%) but alert cooldown active. ${data.cooldown_remaining_seconds}s remaining.`);
        fetchAlertHistory();
      }
    } catch (e: any) { showAlert('Error', e.message); }
    finally { setCheckingRate(false); }
  };

  // Helpers
  const getStatusColor = (status: string) => {
    const map: Record<string, string> = { success: COLORS.success, received: COLORS.info, processing: '#F59E0B', failed: COLORS.error, skipped: COLORS.textMuted, replayed: COLORS.primary };
    return map[status] || COLORS.textMuted;
  };
  const getStatusIcon = (status: string): any => {
    const map: Record<string, string> = { success: 'checkmark-circle', received: 'arrow-down-circle', processing: 'sync-circle', failed: 'close-circle', skipped: 'remove-circle', replayed: 'refresh-circle' };
    return map[status] || 'help-circle';
  };
  const getEventTypeIcon = (type: string): any => {
    const map: Record<string, string> = { payment_callback: 'card', test: 'flask', replay: 'refresh', auto_retry: 'repeat' };
    return map[type] || 'radio';
  };
  const formatDuration = (ms: number | null) => !ms ? '-' : ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
  const formatTimeAgo = (dateStr: string) => {
    const diffMs = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diffMs / 60000); const hrs = Math.floor(diffMs / 3600000); const days = Math.floor(diffMs / 86400000);
    if (mins < 1) return 'just now'; if (mins < 60) return `${mins}m ago`; if (hrs < 24) return `${hrs}h ago`; return `${days}d ago`;
  };
  const formatBackoff = (seconds: number) => seconds < 60 ? `${seconds}s` : seconds < 3600 ? `${Math.round(seconds / 60)}min` : `${(seconds / 3600).toFixed(1)}h`;

  if (loading) {
    return (
      <View style={[s.container, s.centerContent]}>
        <StatusBar barStyle="dark-content" />
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={s.loadingText}>Loading webhook monitor...</Text>
      </View>
    );
  }

  // ============ RENDER: OVERVIEW ============
  const renderOverview = () => {
    if (!stats) return <Text style={s.emptyText}>No stats available</Text>;
    return (
      <>
        <View style={s.section}>
          <Text style={s.sectionTitle}>Success Rate</Text>
          <View style={s.rateCardsRow}>
            {(['last_1h', 'last_24h', 'last_7d'] as const).map((tf) => {
              const rate = stats.successRate[tf]; const rateColor = rate >= 90 ? COLORS.success : rate >= 70 ? '#F59E0B' : COLORS.error;
              const label = tf === 'last_1h' ? '1h' : tf === 'last_24h' ? '24h' : '7d';
              return (<View key={tf} style={s.rateCard}><Text style={[s.rateValue, { color: rateColor }]}>{rate}%</Text><Text style={s.rateLabel}>{label}</Text><Text style={s.rateSub}>{stats.timeframes[tf].success}/{stats.timeframes[tf].total}</Text></View>);
            })}
          </View>
        </View>
        <View style={s.section}>
          <Text style={s.sectionTitle}>Key Metrics</Text>
          <View style={s.metricsGrid}>
            {[
              { icon: 'pulse', color: COLORS.info, value: stats.total, label: 'Total Events' },
              { icon: 'checkmark-done', color: COLORS.success, value: stats.byStatus.success || 0, label: 'Successful' },
              { icon: 'warning', color: COLORS.error, value: stats.byStatus.failed || 0, label: 'Failed' },
              { icon: 'speedometer', color: COLORS.primary, value: formatDuration(stats.performance.avgDurationMs), label: 'Avg Duration' },
            ].map((m, i) => (
              <View key={i} style={[s.metricCard, { borderLeftColor: m.color }]}>
                <Ionicons name={m.icon as any} size={20} color={m.color} />
                <Text style={[s.metricValue, { color: typeof m.value === 'number' && m.color !== COLORS.info ? m.color : COLORS.text }]}>{m.value}</Text>
                <Text style={s.metricLabel}>{m.label}</Text>
              </View>
            ))}
          </View>
        </View>
        {stats.retry && (
          <View style={s.section}>
            <Text style={s.sectionTitle}>Retry Status</Text>
            <View style={s.rateCardsRow}>
              <View style={[s.rateCard, { borderWidth: 1, borderColor: '#F59E0B30' }]}><Ionicons name="time" size={18} color="#F59E0B" /><Text style={[s.rateValue, { color: '#F59E0B', fontSize: 22 }]}>{stats.retry.pending_retries}</Text><Text style={s.rateLabel}>Pending</Text></View>
              <View style={[s.rateCard, { borderWidth: 1, borderColor: COLORS.error + '30' }]}><Ionicons name="close-circle" size={18} color={COLORS.error} /><Text style={[s.rateValue, { color: COLORS.error, fontSize: 22 }]}>{stats.retry.retries_exhausted}</Text><Text style={s.rateLabel}>Exhausted</Text></View>
              <View style={[s.rateCard, { borderWidth: 1, borderColor: COLORS.primary + '30' }]}><Ionicons name="repeat" size={18} color={COLORS.primary} /><Text style={[s.rateValue, { color: COLORS.primary, fontSize: 22 }]}>{stats.retry.total_retried}</Text><Text style={s.rateLabel}>Retried</Text></View>
            </View>
          </View>
        )}
        {stats.recentErrors.length > 0 && (
          <View style={s.section}>
            <Text style={s.sectionTitle}>Recent Errors</Text>
            {stats.recentErrors.slice(0, 5).map((err, idx) => (
              <View key={idx} style={s.errorItem}>
                <View style={s.errorHeader}><Ionicons name="close-circle" size={14} color={COLORS.error} /><Text style={s.errorTime}>{formatTimeAgo(err.created_at)}</Text><View style={s.errorTypeBadge}><Text style={s.errorTypeText}>{err.event_type}</Text></View></View>
                <Text style={s.errorMessage} numberOfLines={2}>{err.error}</Text>
              </View>
            ))}
          </View>
        )}
      </>
    );
  };

  // ============ RENDER: EVENTS ============
  const renderEvents = () => (
    <>
      <View style={s.section}>
        <View style={s.filterRow}>
          <View style={s.searchContainer}>
            <Ionicons name="search" size={16} color={COLORS.textMuted} />
            <TextInput style={s.searchInput} placeholder="Search ref or bill code..." placeholderTextColor={COLORS.textMuted} value={searchQuery} onChangeText={setSearchQuery} onSubmitEditing={() => fetchEvents(1)} returnKeyType="search" />
            {searchQuery ? <TouchableOpacity onPress={() => { setSearchQuery(''); fetchEvents(1); }}><Ionicons name="close-circle" size={16} color={COLORS.textMuted} /></TouchableOpacity> : null}
          </View>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.filterPills}>
          {['', 'success', 'failed', 'skipped', 'received', 'processing', 'replayed'].map((st) => (
            <TouchableOpacity key={st} style={[s.filterPill, statusFilter === st && s.filterPillActive]} onPress={() => setStatusFilter(st)}>
              <Text style={[s.filterPillText, statusFilter === st && s.filterPillTextActive]}>{st || 'All'}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <Text style={s.filterCount}>{eventsTotal} events found</Text>
      </View>
      <View style={s.section}>
        {eventsLoading ? <ActivityIndicator size="small" color={COLORS.primary} style={{ marginVertical: SPACING.lg }} /> :
        events.length === 0 ? <View style={s.emptyState}><Ionicons name="radio-outline" size={48} color={COLORS.textMuted} /><Text style={s.emptyText}>No webhook events found</Text></View> :
        events.map((event) => (
          <TouchableOpacity key={event.id} style={s.eventItem} onPress={() => handleViewDetail(event)} activeOpacity={0.7}>
            <View style={s.eventLeft}>
              <View style={[s.eventStatusDot, { backgroundColor: getStatusColor(event.processing_status) }]} />
              <View style={s.eventInfo}>
                <View style={s.eventTopRow}>
                  <Ionicons name={getEventTypeIcon(event.event_type) as any} size={12} color={COLORS.textSecondary} />
                  <Text style={s.eventType}>{event.event_type.replace('_', ' ')}</Text>
                  {event.signature_valid === true && <Ionicons name="shield-checkmark" size={11} color={COLORS.success} />}
                  {event.signature_valid === false && <Ionicons name="shield" size={11} color={COLORS.error} />}
                  {(event.retry_count || 0) > 0 && <View style={s.retryCountBadge}><Ionicons name="repeat" size={8} color={COLORS.primary} /><Text style={s.retryCountText}>{event.retry_count}</Text></View>}
                </View>
                <Text style={s.eventRef} numberOfLines={1}>{event.payment_reference || event.bill_code || event.id.substring(0, 12) + '...'}</Text>
                <Text style={s.eventTime}>{formatTimeAgo(event.created_at)}</Text>
              </View>
            </View>
            <View style={s.eventRight}>
              <View style={[s.eventStatusBadge, { backgroundColor: getStatusColor(event.processing_status) + '20' }]}><Text style={[s.eventStatusText, { color: getStatusColor(event.processing_status) }]}>{event.processing_status}</Text></View>
              {event.processing_duration_ms != null && <Text style={s.eventDuration}>{formatDuration(event.processing_duration_ms)}</Text>}
            </View>
          </TouchableOpacity>
        ))}
        {eventsTotalPages > 1 && (
          <View style={s.pagination}>
            <TouchableOpacity style={[s.pageButton, eventsPage <= 1 && s.pageButtonDisabled]} onPress={() => { if (eventsPage > 1) fetchEvents(eventsPage - 1); }} disabled={eventsPage <= 1}><Ionicons name="chevron-back" size={16} color={eventsPage <= 1 ? COLORS.textMuted : COLORS.primary} /></TouchableOpacity>
            <Text style={s.pageText}>Page {eventsPage} of {eventsTotalPages}</Text>
            <TouchableOpacity style={[s.pageButton, eventsPage >= eventsTotalPages && s.pageButtonDisabled]} onPress={() => { if (eventsPage < eventsTotalPages) fetchEvents(eventsPage + 1); }} disabled={eventsPage >= eventsTotalPages}><Ionicons name="chevron-forward" size={16} color={eventsPage >= eventsTotalPages ? COLORS.textMuted : COLORS.primary} /></TouchableOpacity>
          </View>
        )}
      </View>
    </>
  );

  // ============ RENDER: FAILED ============
  const renderFailed = () => (
    <View style={s.section}>
      <View style={s.failedHeader}><Text style={s.sectionTitle}>Failed Deliveries</Text><TouchableOpacity onPress={fetchFailedDeliveries} style={s.miniRefreshBtn}><Ionicons name="refresh" size={16} color={COLORS.primary} /></TouchableOpacity></View>
      <Text style={s.failedSubtext}>Events that failed and haven't been replayed.</Text>
      {failedLoading ? <ActivityIndicator size="small" color={COLORS.primary} style={{ marginVertical: SPACING.lg }} /> :
      failedEvents.length === 0 ? <View style={s.emptyState}><Ionicons name="checkmark-circle" size={48} color={COLORS.success} /><Text style={[s.emptyText, { color: COLORS.success }]}>No failed deliveries</Text></View> :
      <>
        <View style={s.failedCountBadge}><Ionicons name="alert-circle" size={14} color={COLORS.error} /><Text style={s.failedCountText}>{failedEvents.length} failed events</Text></View>
        {failedEvents.map((event) => (
          <View key={event.id} style={s.failedItem}>
            <View style={s.failedItemTop}>
              <View style={s.failedItemInfo}>
                <Text style={s.failedItemType}>{event.event_type.replace('_', ' ')}</Text>
                <Text style={s.failedItemRef} numberOfLines={1}>{event.payment_reference || event.bill_code || event.id.substring(0, 16)}</Text>
                <Text style={s.failedItemTime}>{formatDateTime(event.created_at)}</Text>
                {event.retries_exhausted && <View style={s.exhaustedBadge}><Ionicons name="close-circle" size={10} color={COLORS.error} /><Text style={s.exhaustedText}>Retries exhausted</Text></View>}
              </View>
              <TouchableOpacity style={[s.replayButton, replayingId === event.id && s.replayButtonDisabled]} onPress={() => handleReplay(event.id)} disabled={replayingId === event.id}>
                {replayingId === event.id ? <ActivityIndicator size="small" color={COLORS.primary} /> : <><Ionicons name="refresh" size={14} color={COLORS.primary} /><Text style={s.replayButtonText}>Replay</Text></>}
              </TouchableOpacity>
            </View>
            {event.error_message && <View style={s.failedErrorBox}><Text style={s.failedErrorText} numberOfLines={3}>{event.error_message}</Text></View>}
          </View>
        ))}
      </>}
    </View>
  );

  // ============ RENDER: RETRY ============
  const renderRetry = () => (
    <>
      <View style={s.section}>
        <Text style={s.sectionTitle}>Retry Statistics</Text>
        {retryStats ? (
          <View style={s.rateCardsRow}>
            <View style={[s.rateCard, { borderWidth: 1, borderColor: '#F59E0B30' }]}><Ionicons name="time" size={16} color="#F59E0B" /><Text style={[s.rateValue, { color: '#F59E0B', fontSize: 20 }]}>{retryStats.pending_retries}</Text><Text style={s.rateLabel}>Pending</Text></View>
            <View style={[s.rateCard, { borderWidth: 1, borderColor: COLORS.success + '30' }]}><Ionicons name="flash" size={16} color={COLORS.success} /><Text style={[s.rateValue, { color: COLORS.success, fontSize: 20 }]}>{retryStats.due_now}</Text><Text style={s.rateLabel}>Due Now</Text></View>
            <View style={[s.rateCard, { borderWidth: 1, borderColor: COLORS.error + '30' }]}><Ionicons name="close-circle" size={16} color={COLORS.error} /><Text style={[s.rateValue, { color: COLORS.error, fontSize: 20 }]}>{retryStats.exhausted}</Text><Text style={s.rateLabel}>Exhausted</Text></View>
          </View>
        ) : <ActivityIndicator size="small" color={COLORS.primary} />}
      </View>
      <View style={s.section}>
        <Text style={s.sectionTitle}>Process Retries</Text>
        <View style={s.retryButtonsRow}>
          <TouchableOpacity style={[s.retryActionBtn, { backgroundColor: COLORS.info + '15', borderColor: COLORS.info + '30' }]} onPress={() => handleProcessRetries(true)} disabled={processingRetries}>
            <Ionicons name="eye" size={16} color={COLORS.info} /><Text style={[s.retryActionBtnText, { color: COLORS.info }]}>Preview</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.retryActionBtn, { backgroundColor: COLORS.primary + '15', borderColor: COLORS.primary + '30' }]} onPress={() => handleProcessRetries(false, false)} disabled={processingRetries}>
            <Ionicons name="play" size={16} color={COLORS.primary} /><Text style={[s.retryActionBtnText, { color: COLORS.primary }]}>Process</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.retryActionBtn, { backgroundColor: '#F59E0B15', borderColor: '#F59E0B30' }]} onPress={() => handleProcessRetries(false, true)} disabled={processingRetries}>
            <Ionicons name="flash" size={16} color="#F59E0B" /><Text style={[s.retryActionBtnText, { color: '#F59E0B' }]}>Force All</Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={s.section}>
        <Text style={s.sectionTitle}>Retry Settings</Text>
        <View style={s.settingCard}>
          <View style={s.settingRow}><View style={s.settingInfo}><Text style={s.settingLabel}>Auto-Retry Enabled</Text><Text style={s.settingDesc}>Automatically retry failed webhooks</Text></View>
            <View style={s.settingControl}>{settingUpdating === 'auto_retry_enabled' ? <ActivityIndicator size="small" color={COLORS.primary} /> :
              <Switch value={retrySettings?.auto_retry_enabled?.value ?? retrySettingsEnabled} onValueChange={(val) => handleUpdateSetting('auto_retry_enabled', val)} trackColor={{ false: COLORS.border, true: COLORS.success + '60' }} thumbColor={retrySettings?.auto_retry_enabled?.value ? COLORS.success : COLORS.textMuted} />}
            </View>
          </View>
        </View>
        <View style={s.settingCard}>
          <View style={s.settingRow}><View style={s.settingInfo}><Text style={s.settingLabel}>Max Retry Attempts</Text></View>
            <View style={s.settingValueRow}>{[1, 2, 3, 5].map((n) => (
              <TouchableOpacity key={n} style={[s.settingValueBtn, (retrySettings?.max_retry_attempts?.value ?? 3) === n && s.settingValueBtnActive]} onPress={() => handleUpdateSetting('max_retry_attempts', n)} disabled={settingUpdating === 'max_retry_attempts'}>
                <Text style={[s.settingValueBtnText, (retrySettings?.max_retry_attempts?.value ?? 3) === n && s.settingValueBtnTextActive]}>{n}</Text>
              </TouchableOpacity>
            ))}</View>
          </View>
        </View>
        <View style={s.settingCard}>
          <Text style={s.settingLabel}>Backoff Schedule</Text>
          <View style={s.backoffDisplay}>
            {(retrySettings?.retry_backoff_seconds?.value || [60, 300, 1800]).map((sec: number, idx: number) => (
              <React.Fragment key={idx}>
                {idx > 0 && <Ionicons name="arrow-forward" size={12} color={COLORS.textMuted} style={{ marginHorizontal: 6 }} />}
                <View style={s.backoffStep}><Text style={s.backoffStepNum}>#{idx + 1}</Text><Text style={s.backoffStepValue}>{formatBackoff(sec)}</Text></View>
              </React.Fragment>
            ))}
          </View>
          <View style={s.backoffPresets}>{[
            { label: 'Fast', value: [30, 120, 600] }, { label: 'Default', value: [60, 300, 1800] }, { label: 'Slow', value: [300, 1800, 7200] },
          ].map((preset) => {
            const isActive = JSON.stringify(retrySettings?.retry_backoff_seconds?.value || [60, 300, 1800]) === JSON.stringify(preset.value);
            return (<TouchableOpacity key={preset.label} style={[s.backoffPresetBtn, isActive && s.backoffPresetBtnActive]} onPress={() => handleUpdateSetting('retry_backoff_seconds', preset.value)}>
              <Text style={[s.backoffPresetLabel, isActive && { color: COLORS.primary }]}>{preset.label}</Text>
            </TouchableOpacity>);
          })}</View>
        </View>
      </View>
      {retryQueue.length > 0 && (
        <View style={s.section}>
          <Text style={s.sectionTitle}>Retry Queue ({retryQueue.length})</Text>
          {retryQueue.slice(0, 10).map((event) => (
            <View key={event.id} style={[s.failedItem, { borderLeftColor: '#F59E0B' }]}>
              <View style={s.failedItemTop}>
                <View style={s.failedItemInfo}>
                  <Text style={s.failedItemType}>Retry #{(event.retry_count || 0) + 1}/{event.max_retries || 3}</Text>
                  <Text style={s.failedItemRef} numberOfLines={1}>{event.payment_reference || event.bill_code || event.id.substring(0, 16)}</Text>
                </View>
                <TouchableOpacity style={s.replayButton} onPress={() => handleReplay(event.id)} disabled={replayingId === event.id}>
                  {replayingId === event.id ? <ActivityIndicator size="small" color={COLORS.primary} /> : <><Ionicons name="play" size={14} color={COLORS.primary} /><Text style={s.replayButtonText}>Now</Text></>}
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      )}
    </>
  );

  // ============ RENDER: ALERTS ============
  const renderAlerts = () => {
    const alertEnabled = alertSettings?.alert_enabled?.value ?? true;
    const threshold = alertSettings?.alert_failure_threshold?.value ?? 20;
    const windowMin = alertSettings?.alert_check_window_minutes?.value ?? 60;
    const minEvents = alertSettings?.alert_min_events_for_threshold?.value ?? 5;
    const alertOnEvery = alertSettings?.alert_on_every_failure?.value ?? false;
    const cooldown = alertSettings?.alert_cooldown_minutes?.value ?? 15;

    return (
      <>
        {/* Current Failure Rate */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Failure Rate Monitor</Text>
          <View style={[s.settingCard, { borderWidth: 1, borderColor: failureRateData?.threshold_exceeded ? COLORS.error + '40' : COLORS.success + '40' }]}>
            {failureRateData ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACING.md }}>
                  <View style={{ alignItems: 'center', flex: 1 }}>
                    <Text style={{ fontSize: 36, fontWeight: '800', color: failureRateData.failure_rate > threshold ? COLORS.error : COLORS.success }}>{failureRateData.failure_rate}%</Text>
                    <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>Failure Rate</Text>
                  </View>
                  <View style={{ width: 1, height: 50, backgroundColor: COLORS.border }} />
                  <View style={{ alignItems: 'center', flex: 1 }}>
                    <Text style={{ fontSize: 20, fontWeight: '700', color: COLORS.error }}>{failureRateData.failed_events}</Text>
                    <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>Failed</Text>
                  </View>
                  <View style={{ width: 1, height: 50, backgroundColor: COLORS.border }} />
                  <View style={{ alignItems: 'center', flex: 1 }}>
                    <Text style={{ fontSize: 20, fontWeight: '700', color: COLORS.text }}>{failureRateData.total_events}</Text>
                    <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>Total</Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <Ionicons name={failureRateData.threshold_exceeded ? 'alert-circle' : 'checkmark-circle'} size={16} color={failureRateData.threshold_exceeded ? COLORS.error : COLORS.success} />
                  <Text style={{ fontSize: 13, color: failureRateData.threshold_exceeded ? COLORS.error : COLORS.success, fontWeight: '600' }}>
                    {failureRateData.threshold_exceeded ? `Threshold exceeded (>${threshold}%)` : `Within threshold (<=${threshold}%)`}
                  </Text>
                </View>
                {failureRateData.cooldown_active && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#F59E0B15', padding: 8, borderRadius: 8 }}>
                    <Ionicons name="time" size={14} color="#F59E0B" />
                    <Text style={{ fontSize: 12, color: '#F59E0B' }}>Alert cooldown active ({failureRateData.cooldown_remaining_seconds}s remaining)</Text>
                  </View>
                )}
                {failureRateData.alert_sent && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: COLORS.success + '15', padding: 8, borderRadius: 8, marginTop: 4 }}>
                    <Ionicons name="notifications" size={14} color={COLORS.success} />
                    <Text style={{ fontSize: 12, color: COLORS.success }}>Alert sent to {failureRateData.notified_admins} admin(s)</Text>
                  </View>
                )}
              </>
            ) : (
              <View style={{ alignItems: 'center', paddingVertical: SPACING.md }}>
                <Ionicons name="analytics-outline" size={32} color={COLORS.textMuted} />
                <Text style={{ fontSize: 13, color: COLORS.textMuted, marginTop: 8 }}>Click "Check Now" to evaluate failure rate</Text>
              </View>
            )}
          </View>
          <TouchableOpacity style={[s.sendTestButton, { backgroundColor: COLORS.info, marginTop: SPACING.sm }]} onPress={handleCheckFailureRate} disabled={checkingRate}>
            {checkingRate ? <ActivityIndicator size="small" color="#FFFFFF" /> : <><Ionicons name="pulse" size={16} color="#FFFFFF" /><Text style={s.sendTestButtonText}>Check Failure Rate Now</Text></>}
          </TouchableOpacity>
        </View>

        {/* Alert Settings */}
        <View style={s.section}>
          <Text style={s.sectionTitle}>Alert Configuration</Text>
          
          <View style={s.settingCard}>
            <View style={s.settingRow}><View style={s.settingInfo}><Text style={s.settingLabel}>Alerts Enabled</Text><Text style={s.settingDesc}>Send notifications when failures are detected</Text></View>
              <View style={s.settingControl}>{settingUpdating === 'alert_enabled' ? <ActivityIndicator size="small" color={COLORS.primary} /> :
                <Switch value={alertEnabled} onValueChange={(val) => handleUpdateAlertSetting('alert_enabled', val)} trackColor={{ false: COLORS.border, true: COLORS.success + '60' }} thumbColor={alertEnabled ? COLORS.success : COLORS.textMuted} />}
              </View>
            </View>
          </View>

          <View style={s.settingCard}>
            <View style={s.settingRow}><View style={s.settingInfo}><Text style={s.settingLabel}>Alert on Every Failure</Text><Text style={s.settingDesc}>Send push + in-app notification for each failed webhook</Text></View>
              <View style={s.settingControl}>{settingUpdating === 'alert_on_every_failure' ? <ActivityIndicator size="small" color={COLORS.primary} /> :
                <Switch value={alertOnEvery} onValueChange={(val) => handleUpdateAlertSetting('alert_on_every_failure', val)} trackColor={{ false: COLORS.border, true: COLORS.success + '60' }} thumbColor={alertOnEvery ? COLORS.success : COLORS.textMuted} />}
              </View>
            </View>
          </View>

          <View style={s.settingCard}>
            <View style={s.settingRow}><View style={s.settingInfo}><Text style={s.settingLabel}>Failure Rate Threshold</Text><Text style={s.settingDesc}>Alert when failure rate exceeds this %</Text></View>
              <View style={s.settingValueRow}>{[10, 20, 30, 50].map((n) => (
                <TouchableOpacity key={n} style={[s.settingValueBtn, threshold === n && s.settingValueBtnActive]} onPress={() => handleUpdateAlertSetting('alert_failure_threshold', n)} disabled={settingUpdating === 'alert_failure_threshold'}>
                  <Text style={[s.settingValueBtnText, threshold === n && s.settingValueBtnTextActive]}>{n}%</Text>
                </TouchableOpacity>
              ))}</View>
            </View>
          </View>

          <View style={s.settingCard}>
            <View style={s.settingRow}><View style={s.settingInfo}><Text style={s.settingLabel}>Check Window</Text><Text style={s.settingDesc}>Time window to evaluate failure rate</Text></View>
              <View style={s.settingValueRow}>{[15, 30, 60, 120].map((n) => (
                <TouchableOpacity key={n} style={[s.settingValueBtn, windowMin === n && s.settingValueBtnActive]} onPress={() => handleUpdateAlertSetting('alert_check_window_minutes', n)} disabled={settingUpdating === 'alert_check_window_minutes'}>
                  <Text style={[s.settingValueBtnText, windowMin === n && s.settingValueBtnTextActive]}>{n}m</Text>
                </TouchableOpacity>
              ))}</View>
            </View>
          </View>

          <View style={s.settingCard}>
            <View style={s.settingRow}><View style={s.settingInfo}><Text style={s.settingLabel}>Min Events for Threshold</Text><Text style={s.settingDesc}>Minimum events before threshold applies</Text></View>
              <View style={s.settingValueRow}>{[3, 5, 10, 20].map((n) => (
                <TouchableOpacity key={n} style={[s.settingValueBtn, minEvents === n && s.settingValueBtnActive]} onPress={() => handleUpdateAlertSetting('alert_min_events_for_threshold', n)} disabled={settingUpdating === 'alert_min_events_for_threshold'}>
                  <Text style={[s.settingValueBtnText, minEvents === n && s.settingValueBtnTextActive]}>{n}</Text>
                </TouchableOpacity>
              ))}</View>
            </View>
          </View>

          <View style={s.settingCard}>
            <View style={s.settingRow}><View style={s.settingInfo}><Text style={s.settingLabel}>Alert Cooldown</Text><Text style={s.settingDesc}>Min minutes between threshold alerts</Text></View>
              <View style={s.settingValueRow}>{[5, 15, 30, 60].map((n) => (
                <TouchableOpacity key={n} style={[s.settingValueBtn, cooldown === n && s.settingValueBtnActive]} onPress={() => handleUpdateAlertSetting('alert_cooldown_minutes', n)} disabled={settingUpdating === 'alert_cooldown_minutes'}>
                  <Text style={[s.settingValueBtnText, cooldown === n && s.settingValueBtnTextActive]}>{n}m</Text>
                </TouchableOpacity>
              ))}</View>
            </View>
          </View>
        </View>

        {/* Alert History */}
        <View style={s.section}>
          <View style={s.failedHeader}><Text style={s.sectionTitle}>Alert History</Text><TouchableOpacity onPress={fetchAlertHistory} style={s.miniRefreshBtn}><Ionicons name="refresh" size={16} color={COLORS.primary} /></TouchableOpacity></View>
          {alertLoading ? <ActivityIndicator size="small" color={COLORS.primary} style={{ marginVertical: SPACING.lg }} /> :
          alertHistory.length === 0 ? <View style={s.emptyState}><Ionicons name="notifications-off-outline" size={40} color={COLORS.textMuted} /><Text style={s.emptyText}>No alerts sent yet</Text></View> :
          alertHistory.map((alert, idx) => {
            const typeColors: Record<string, string> = { failure: COLORS.error, threshold: '#F59E0B', exhausted: COLORS.primary };
            const typeIcons: Record<string, string> = { failure: 'close-circle', threshold: 'trending-up', exhausted: 'repeat' };
            return (
              <View key={alert.id || idx} style={[s.failedItem, { borderLeftColor: typeColors[alert.alert_type] || COLORS.textMuted }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                  <Ionicons name={(typeIcons[alert.alert_type] || 'notifications') as any} size={14} color={typeColors[alert.alert_type] || COLORS.textMuted} />
                  <View style={[s.errorTypeBadge, { backgroundColor: (typeColors[alert.alert_type] || COLORS.textMuted) + '15' }]}>
                    <Text style={[s.errorTypeText, { color: typeColors[alert.alert_type] || COLORS.textMuted }]}>{alert.alert_type}</Text>
                  </View>
                  <Text style={s.errorTime}>{formatTimeAgo(alert.created_at)}</Text>
                  {alert.notified_admins?.length > 0 && <Text style={{ fontSize: 10, color: COLORS.textMuted }}>{alert.notified_admins.length} admin(s)</Text>}
                </View>
                <Text style={{ fontSize: 12, color: COLORS.text, lineHeight: 16 }} numberOfLines={3}>{alert.message}</Text>
                {alert.details?.failure_rate != null && (
                  <Text style={{ fontSize: 11, color: COLORS.textMuted, marginTop: 2 }}>Rate: {alert.details.failure_rate}% | Window: {alert.details.window_minutes || '-'}min</Text>
                )}
              </View>
            );
          })}
        </View>
      </>
    );
  };

  // ============ RENDER: TEST ============
  const renderTest = () => (
    <View style={s.section}>
      <Text style={s.sectionTitle}>Test Webhook Sender</Text>
      <View style={s.testTypeGrid}>
        {[
          { key: 'success', label: 'Success', icon: 'checkmark-circle', color: COLORS.success },
          { key: 'failed', label: 'Failed', icon: 'close-circle', color: COLORS.error },
          { key: 'pending', label: 'Pending', icon: 'time', color: '#F59E0B' },
          { key: 'invalid_signature', label: 'Bad Sig', icon: 'shield', color: COLORS.error },
          { key: 'missing_ref', label: 'No Ref', icon: 'help-circle', color: COLORS.textMuted },
        ].map((t) => (
          <TouchableOpacity key={t.key} style={[s.testTypeBtn, testType === t.key && { borderColor: t.color, backgroundColor: t.color + '10' }]} onPress={() => setTestType(t.key)}>
            <Ionicons name={t.icon as any} size={16} color={testType === t.key ? t.color : COLORS.textMuted} />
            <Text style={[s.testTypeBtnText, testType === t.key && { color: t.color }]}>{t.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={{ gap: SPACING.md, marginVertical: SPACING.lg }}>
        {[
          { label: 'Reference (optional)', value: testRef, onChange: setTestRef, placeholder: 'e.g. TOP1234567890' },
          { label: 'Bill Code (optional)', value: testBillCode, onChange: setTestBillCode, placeholder: 'e.g. BILL-123' },
          { label: 'Amount', value: testAmount, onChange: setTestAmount, placeholder: '10.00' },
        ].map((f, i) => (
          <View key={i}><Text style={s.testFieldLabel}>{f.label}</Text><TextInput style={s.testInput} placeholder={f.placeholder} placeholderTextColor={COLORS.textMuted} value={f.value} onChangeText={f.onChange} /></View>
        ))}
      </View>
      <TouchableOpacity style={[s.sendTestButton, testSending && s.sendTestButtonDisabled]} onPress={handleSendTest} disabled={testSending}>
        {testSending ? <ActivityIndicator size="small" color="#FFFFFF" /> : <><Ionicons name="send" size={16} color="#FFFFFF" /><Text style={s.sendTestButtonText}>Send Test Webhook</Text></>}
      </TouchableOpacity>
      {testResult && (
        <View style={[s.testResultCard, { borderColor: testResult.success ? COLORS.success : COLORS.error }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <Ionicons name={testResult.success ? 'checkmark-circle' : 'close-circle'} size={18} color={testResult.success ? COLORS.success : COLORS.error} />
            <Text style={{ fontSize: 15, fontWeight: '600', color: testResult.success ? COLORS.success : COLORS.error }}>{testResult.success ? 'Test Sent' : 'Test Failed'}</Text>
          </View>
          {testResult.response_status && <Text style={{ fontSize: 12, color: COLORS.textSecondary }}>HTTP {testResult.response_status} | {testResult.duration_ms}ms</Text>}
          {testResult.error && <Text style={{ fontSize: 12, color: COLORS.error, marginTop: 4 }}>{testResult.error}</Text>}
        </View>
      )}
    </View>
  );

  // ============ EVENT DETAIL MODAL ============
  const renderDetailModal = () => (
    <Modal visible={showDetailModal} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowDetailModal(false)}>
      <View style={s.modalContainer}>
        <View style={s.modalHeader}>
          <Text style={s.modalTitle}>Event Detail</Text>
          <TouchableOpacity onPress={() => setShowDetailModal(false)} style={s.modalCloseBtn}><Ionicons name="close" size={24} color={COLORS.text} /></TouchableOpacity>
        </View>
        <ScrollView style={s.modalContent} showsVerticalScrollIndicator={false}>
          {detailLoading ? <ActivityIndicator size="large" color={COLORS.primary} style={{ marginTop: 40 }} /> : selectedEvent ? (
            <>
              <View style={[s.detailStatusCard, { borderLeftColor: getStatusColor(selectedEvent.processing_status) }]}>
                <Ionicons name={getStatusIcon(selectedEvent.processing_status) as any} size={28} color={getStatusColor(selectedEvent.processing_status)} />
                <View style={{ flex: 1 }}><Text style={[s.detailStatusText, { color: getStatusColor(selectedEvent.processing_status) }]}>{selectedEvent.processing_status.toUpperCase()}</Text><Text style={s.detailId}>{selectedEvent.id}</Text></View>
              </View>
              <View style={s.detailSection}>
                <Text style={s.detailSectionTitle}>Basic Info</Text>
                {[['Event Type', selectedEvent.event_type], ['Source', selectedEvent.source], ['Created', formatDateTime(selectedEvent.created_at)],
                  selectedEvent.processing_duration_ms ? ['Duration', formatDuration(selectedEvent.processing_duration_ms)] : null,
                ].filter(Boolean).map(([label, value]: any, i: number) => (
                  <View key={i} style={s.detailRow}><Text style={s.detailLabel}>{label}</Text><Text style={s.detailValue}>{value}</Text></View>
                ))}
              </View>
              {selectedEvent.error_message && (
                <View style={s.detailSection}><Text style={[s.detailSectionTitle, { color: COLORS.error }]}>Error</Text><View style={s.detailErrorBox}><Text style={s.detailErrorText}>{selectedEvent.error_message}</Text></View></View>
              )}
              {selectedEvent.payload && Object.keys(selectedEvent.payload).length > 0 && (
                <View style={s.detailSection}><Text style={s.detailSectionTitle}>Payload</Text><View style={s.detailCodeBox}><Text style={s.detailCodeText}>{JSON.stringify(selectedEvent.payload, null, 2)}</Text></View></View>
              )}
              {selectedEvent.processing_status === 'failed' && (
                <TouchableOpacity style={s.detailReplayBtn} onPress={() => { setShowDetailModal(false); handleReplay(selectedEvent.id); }}>
                  <Ionicons name="refresh" size={18} color="#FFFFFF" /><Text style={s.detailReplayBtnText}>Replay This Webhook</Text>
                </TouchableOpacity>
              )}
              <View style={{ height: 40 }} />
            </>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );

  // ============ MAIN RENDER ============
  return (
    <View style={s.container}>
      <StatusBar barStyle="dark-content" />
      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} style={s.backButton}><Ionicons name="arrow-back" size={24} color={COLORS.text} /></TouchableOpacity>
        <Text style={s.headerTitle}>Webhook Monitor</Text>
        <View style={s.headerRight}>
          <TouchableOpacity onPress={() => setAutoRefresh(!autoRefresh)} style={[s.autoRefreshBtn, autoRefresh && s.autoRefreshBtnActive]}>
            <Ionicons name={autoRefresh ? 'radio' : 'radio-outline'} size={16} color={autoRefresh ? '#FFFFFF' : COLORS.textSecondary} />
            <Text style={[s.autoRefreshText, autoRefresh && { color: '#FFFFFF' }]}>{autoRefresh ? 'Live' : 'Auto'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onRefresh} style={s.refreshBtn}><Ionicons name="refresh" size={18} color={refreshing ? COLORS.textMuted : COLORS.text} /></TouchableOpacity>
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabBar} contentContainerStyle={{ paddingHorizontal: SPACING.xs }}>
        {TABS.map((tab) => (
          <TouchableOpacity key={tab.key} style={[s.tab, activeTab === tab.key && s.tabActive]} onPress={() => setActiveTab(tab.key)}>
            <Ionicons name={tab.icon as any} size={14} color={activeTab === tab.key ? COLORS.primary : COLORS.textMuted} />
            <Text style={[s.tabText, activeTab === tab.key && s.tabTextActive]}>{tab.label}</Text>
            {tab.key === 'failed' && failedEvents.length > 0 && <View style={s.tabBadge}><Text style={s.tabBadgeText}>{failedEvents.length}</Text></View>}
            {tab.key === 'retry' && retryStats && retryStats.pending_retries > 0 && <View style={[s.tabBadge, { backgroundColor: '#F59E0B' }]}><Text style={s.tabBadgeText}>{retryStats.pending_retries}</Text></View>}
            {tab.key === 'alerts' && alertHistory.length > 0 && <View style={[s.tabBadge, { backgroundColor: COLORS.info }]}><Text style={s.tabBadgeText}>{alertHistory.length}</Text></View>}
          </TouchableOpacity>
        ))}
      </ScrollView>
      <ScrollView showsVerticalScrollIndicator={false} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />}>
        {activeTab === 'overview' && renderOverview()}
        {activeTab === 'events' && renderEvents()}
        {activeTab === 'failed' && renderFailed()}
        {activeTab === 'retry' && renderRetry()}
        {activeTab === 'alerts' && renderAlerts()}
        {activeTab === 'test' && renderTest()}
        <View style={{ height: 100 }} />
      </ScrollView>
      {renderDetailModal()}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  centerContent: { alignItems: 'center', justifyContent: 'center' },
  loadingText: { color: COLORS.textSecondary, fontSize: 14, marginTop: SPACING.md },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SPACING.md, paddingTop: 56, paddingBottom: SPACING.sm, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: COLORS.text, fontSize: 18, fontWeight: '700' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  autoRefreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 16, backgroundColor: COLORS.background, borderWidth: 1, borderColor: COLORS.border },
  autoRefreshBtnActive: { backgroundColor: COLORS.success, borderColor: COLORS.success },
  autoRefreshText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  refreshBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.background, alignItems: 'center', justifyContent: 'center' },
  tabBar: { backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border, maxHeight: 44 },
  tab: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, paddingHorizontal: 10, gap: 3, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: COLORS.primary },
  tabText: { fontSize: 10, fontWeight: '500', color: COLORS.textMuted },
  tabTextActive: { color: COLORS.primary, fontWeight: '600' },
  tabBadge: { backgroundColor: COLORS.error, borderRadius: 8, minWidth: 16, height: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  tabBadgeText: { color: '#FFFFFF', fontSize: 9, fontWeight: '700' },
  section: { paddingHorizontal: SPACING.lg, marginTop: SPACING.lg },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '700', marginBottom: SPACING.md },
  rateCardsRow: { flexDirection: 'row', gap: SPACING.sm },
  rateCard: { flex: 1, backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.lg, padding: SPACING.md, alignItems: 'center' },
  rateValue: { fontSize: 28, fontWeight: '800' },
  rateLabel: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary, marginTop: 2 },
  rateSub: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  metricsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  metricCard: { width: (SCREEN_WIDTH - SPACING.lg * 2 - SPACING.sm) / 2 - 1, backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.lg, padding: SPACING.md, borderLeftWidth: 3 },
  metricValue: { fontSize: 22, fontWeight: '700', color: COLORS.text, marginTop: SPACING.xs },
  metricLabel: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  emptyState: { alignItems: 'center', paddingVertical: 40 },
  emptyText: { fontSize: 16, fontWeight: '600', color: COLORS.textSecondary, marginTop: SPACING.md },
  errorItem: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm, borderLeftWidth: 3, borderLeftColor: COLORS.error },
  errorHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  errorTime: { fontSize: 11, color: COLORS.textMuted },
  errorTypeBadge: { backgroundColor: COLORS.error + '15', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 4 },
  errorTypeText: { fontSize: 9, color: COLORS.error, fontWeight: '600' },
  errorMessage: { fontSize: 12, color: COLORS.text, lineHeight: 16 },
  filterRow: { marginBottom: SPACING.sm },
  searchContainer: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, paddingHorizontal: SPACING.md, height: 40, gap: SPACING.xs, borderWidth: 1, borderColor: COLORS.border },
  searchInput: { flex: 1, fontSize: 14, color: COLORS.text },
  filterPills: { flexDirection: 'row' },
  filterPill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: COLORS.surface, marginRight: SPACING.xs, borderWidth: 1, borderColor: COLORS.border },
  filterPillActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  filterPillText: { fontSize: 11, fontWeight: '500', color: COLORS.textSecondary },
  filterPillTextActive: { color: '#FFFFFF' },
  filterCount: { fontSize: 11, color: COLORS.textMuted, marginTop: SPACING.sm },
  eventItem: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.xs },
  eventLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: SPACING.sm },
  eventStatusDot: { width: 8, height: 8, borderRadius: 4 },
  eventInfo: { flex: 1 },
  eventTopRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 },
  eventType: { fontSize: 10, color: COLORS.textSecondary, fontWeight: '500', textTransform: 'capitalize' },
  eventRef: { fontSize: 12, color: COLORS.text, fontWeight: '500' },
  eventTime: { fontSize: 10, color: COLORS.textMuted, marginTop: 1 },
  eventRight: { alignItems: 'flex-end', gap: 3 },
  eventStatusBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  eventStatusText: { fontSize: 10, fontWeight: '600' },
  eventDuration: { fontSize: 10, color: COLORS.textMuted },
  retryCountBadge: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: COLORS.primary + '15', paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4 },
  retryCountText: { fontSize: 8, color: COLORS.primary, fontWeight: '700' },
  pagination: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: SPACING.md, marginTop: SPACING.md },
  pageButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: COLORS.border },
  pageButtonDisabled: { opacity: 0.4 },
  pageText: { fontSize: 12, color: COLORS.textSecondary },
  failedHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  miniRefreshBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center' },
  failedSubtext: { fontSize: 13, color: COLORS.textMuted, marginBottom: SPACING.md, lineHeight: 18 },
  failedCountBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: COLORS.error + '10', paddingHorizontal: 12, paddingVertical: 6, borderRadius: BORDER_RADIUS.md, marginBottom: SPACING.md, alignSelf: 'flex-start' },
  failedCountText: { fontSize: 12, color: COLORS.error, fontWeight: '600' },
  failedItem: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm, borderLeftWidth: 3, borderLeftColor: COLORS.error },
  failedItemTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  failedItemInfo: { flex: 1 },
  failedItemType: { fontSize: 10, color: COLORS.textSecondary, fontWeight: '500', textTransform: 'capitalize', marginBottom: 2 },
  failedItemRef: { fontSize: 12, color: COLORS.text, fontWeight: '500' },
  failedItemTime: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  exhaustedBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  exhaustedText: { fontSize: 10, color: COLORS.error, fontWeight: '600' },
  replayButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 6, borderRadius: BORDER_RADIUS.md, backgroundColor: COLORS.primary + '15', borderWidth: 1, borderColor: COLORS.primary + '30' },
  replayButtonDisabled: { opacity: 0.5 },
  replayButtonText: { fontSize: 12, color: COLORS.primary, fontWeight: '600' },
  failedErrorBox: { marginTop: SPACING.sm, backgroundColor: COLORS.error + '08', padding: SPACING.sm, borderRadius: BORDER_RADIUS.sm },
  failedErrorText: { fontSize: 11, color: COLORS.error, lineHeight: 15 },
  retryButtonsRow: { flexDirection: 'row', gap: SPACING.sm },
  retryActionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: BORDER_RADIUS.md, borderWidth: 1 },
  retryActionBtnText: { fontSize: 12, fontWeight: '600' },
  settingCard: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.sm },
  settingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  settingInfo: { flex: 1, marginRight: SPACING.md },
  settingLabel: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  settingDesc: { fontSize: 12, color: COLORS.textMuted, marginTop: 2, lineHeight: 16 },
  settingControl: {},
  settingValueRow: { flexDirection: 'row', gap: 6 },
  settingValueBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: BORDER_RADIUS.md, backgroundColor: COLORS.background, borderWidth: 1, borderColor: COLORS.border },
  settingValueBtnActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  settingValueBtnText: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary },
  settingValueBtnTextActive: { color: '#FFFFFF' },
  backoffDisplay: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginVertical: SPACING.md },
  backoffStep: { alignItems: 'center', backgroundColor: COLORS.background, paddingHorizontal: 12, paddingVertical: 8, borderRadius: BORDER_RADIUS.md },
  backoffStepNum: { fontSize: 10, color: COLORS.textMuted, fontWeight: '500' },
  backoffStepValue: { fontSize: 16, fontWeight: '700', color: COLORS.primary },
  backoffPresets: { flexDirection: 'row', gap: SPACING.sm },
  backoffPresetBtn: { flex: 1, paddingVertical: 8, borderRadius: BORDER_RADIUS.md, backgroundColor: COLORS.background, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center' },
  backoffPresetBtnActive: { borderColor: COLORS.primary, backgroundColor: COLORS.primary + '10' },
  backoffPresetLabel: { fontSize: 12, fontWeight: '600', color: COLORS.text },
  testTypeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.xs },
  testTypeBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 8, borderRadius: BORDER_RADIUS.md, backgroundColor: COLORS.surface, borderWidth: 1.5, borderColor: COLORS.border },
  testTypeBtnText: { fontSize: 12, fontWeight: '500', color: COLORS.textMuted },
  testFieldLabel: { fontSize: 12, fontWeight: '500', color: COLORS.textSecondary, marginBottom: 4 },
  testInput: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, paddingHorizontal: SPACING.md, height: 42, fontSize: 14, color: COLORS.text, borderWidth: 1, borderColor: COLORS.border },
  sendTestButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm, backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md, paddingVertical: 14, marginBottom: SPACING.lg },
  sendTestButtonDisabled: { opacity: 0.6 },
  sendTestButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  testResultCard: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, padding: SPACING.lg, borderWidth: 1, marginBottom: SPACING.lg },
  modalContainer: { flex: 1, backgroundColor: COLORS.background },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SPACING.lg, paddingTop: 56, paddingBottom: SPACING.md, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  modalTitle: { fontSize: 18, fontWeight: '700', color: COLORS.text },
  modalCloseBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  modalContent: { flex: 1, paddingHorizontal: SPACING.lg },
  detailStatusCard: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, marginTop: SPACING.lg, borderLeftWidth: 4 },
  detailStatusText: { fontSize: 16, fontWeight: '700' },
  detailId: { fontSize: 10, color: COLORS.textMuted, marginTop: 2 },
  detailSection: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, marginTop: SPACING.md },
  detailSectionTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text, marginBottom: SPACING.sm },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 4 },
  detailLabel: { fontSize: 13, color: COLORS.textSecondary, flex: 1 },
  detailValue: { fontSize: 13, color: COLORS.text, fontWeight: '500', flex: 1.5, textAlign: 'right' },
  detailErrorBox: { backgroundColor: COLORS.error + '08', padding: SPACING.md, borderRadius: BORDER_RADIUS.sm, borderLeftWidth: 3, borderLeftColor: COLORS.error },
  detailErrorText: { fontSize: 12, color: COLORS.error, lineHeight: 16 },
  detailCodeBox: { backgroundColor: COLORS.background, padding: SPACING.md, borderRadius: BORDER_RADIUS.sm },
  detailCodeText: { fontSize: 10, color: COLORS.text, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', lineHeight: 14 },
  detailReplayBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm, backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md, paddingVertical: 14, marginTop: SPACING.lg },
  detailReplayBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
});
