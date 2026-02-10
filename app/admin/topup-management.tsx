
import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  StatusBar,
  ActivityIndicator,
  Dimensions,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDateTime } from '../lib/constants';
import { invokeEdgeFunction } from '../lib/supabase';
import { showAlert, showAlertWithButtons } from '../lib/crossPlatformAlert';

const { width: SCREEN_WIDTH } = Dimensions.get('window');


interface TopupStats {
  total: number;
  pending: number;
  completed: number;
  failed: number;
  expired: number;
  pending_null_bill: number;
  pending_with_bill: number;
  pending_old_24h: number;
  total_amount_completed: number;
  total_amount_pending: number;
  webhook_received_count: number;
  last_24h: { total: number; completed: number; pending: number; failed: number };
  last_7d: { total: number; completed: number; pending: number; failed: number };
}

interface RecentTopup {
  id: string;
  status: string;
  amount: number;
  bill_code: string | null;
  payment_reference: string;
  created_at: string;
  webhook_received: boolean;
  user_id: string;
}

interface CleanupResult {
  dry_run: boolean;
  hours_threshold: number;
  summary: {
    expired_null_bill: number;
    verified_paid: number;
    marked_failed: number;
    still_pending: number;
    total_with_bill_checked: number;
    total_processed: number;
  };
  expired_results: any[];
  verify_results: any[];
}

export default function TopupManagementScreen() {
  const router = useRouter();
  
  const [stats, setStats] = useState<TopupStats | null>(null);
  const [recentTopups, setRecentTopups] = useState<RecentTopup[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cleanupResult, setCleanupResult] = useState<CleanupResult | null>(null);
  const [runningCleanup, setRunningCleanup] = useState(false);
  const [cleanupMode, setCleanupMode] = useState<'preview' | 'results'>('preview');

  const fetchReport = useCallback(async (showLoader = false) => {
    if (showLoader) setLoading(true);
    
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'admin-topup-report',
      });

      if (!error && data?.success) {
        // Normalize stats from edge function response - handle both old and new formats
        const rawStats = data.stats || {};
        const normalizedStats: TopupStats = {
          total: rawStats.total ?? 0,
          pending: rawStats.pending ?? 0,
          completed: rawStats.completed ?? 0,
          failed: rawStats.failed ?? 0,
          expired: rawStats.expired ?? 0,
          pending_null_bill: rawStats.pending_null_bill ?? 0,
          pending_with_bill: rawStats.pending_with_bill ?? 0,
          pending_old_24h: rawStats.pending_old_24h ?? 0,
          total_amount_completed: rawStats.total_amount_completed ?? rawStats.completed_amount ?? 0,
          total_amount_pending: rawStats.total_amount_pending ?? rawStats.pending_amount ?? 0,
          webhook_received_count: rawStats.webhook_received_count ?? 0,
          last_24h: rawStats.last_24h ?? { total: 0, completed: 0, pending: 0, failed: 0 },
          last_7d: rawStats.last_7d ?? { total: 0, completed: 0, pending: 0, failed: 0 },
        };
        setStats(normalizedStats);
        // Handle both 'recent_topups' and 'recent' key names from edge function
        setRecentTopups(data.recent_topups || data.recent || []);
      }
    } catch (e) {
      console.error('Error fetching report:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);


  useEffect(() => {
    fetchReport(true);
  }, [fetchReport]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchReport(false);
  };

  // Run cleanup (dry run first, then actual)
  const handleCleanup = async (dryRun: boolean) => {
    setRunningCleanup(true);
    setCleanupMode(dryRun ? 'preview' : 'results');
    
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'cleanup-topups',
        hoursThreshold: 24,
        dryRun: dryRun,
      });

      if (error) {
        showAlert('Error', error.message || 'Cleanup failed');
        return;
      }

      if (data?.success) {
        // Normalize cleanup result to ensure summary exists with all expected fields
        const normalizedResult: CleanupResult = {
          dry_run: data.dry_run ?? false,
          hours_threshold: data.hours_threshold ?? 24,
          summary: {
            expired_null_bill: data.summary?.expired_null_bill ?? data.expired ?? 0,
            verified_paid: data.summary?.verified_paid ?? 0,
            marked_failed: data.summary?.marked_failed ?? 0,
            still_pending: data.summary?.still_pending ?? 0,
            total_with_bill_checked: data.summary?.total_with_bill_checked ?? 0,
            total_processed: data.summary?.total_processed ?? data.expired ?? 0,
          },
          expired_results: data.expired_results ?? [],
          verify_results: data.verify_results ?? [],
        };
        setCleanupResult(normalizedResult);
        
        if (!dryRun) {
          showAlert(
            'Cleanup Complete',
            `Expired: ${normalizedResult.summary.expired_null_bill}\nVerified Paid: ${normalizedResult.summary.verified_paid}\nMarked Failed: ${normalizedResult.summary.marked_failed}\nStill Pending: ${normalizedResult.summary.still_pending}`
          );
          // Refresh the report
          await fetchReport(false);
        }
      }

    } catch (e: any) {
      showAlert('Error', e.message || 'Cleanup failed');
    } finally {
      setRunningCleanup(false);
    }
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed': return COLORS.success;
      case 'pending': return '#F59E0B';
      case 'failed': return COLORS.error;
      case 'expired': return COLORS.textMuted;
      default: return COLORS.textMuted;
    }
  };

  const getStatusIcon = (status: string): any => {
    switch (status) {
      case 'completed': return 'checkmark-circle';
      case 'pending': return 'time';
      case 'failed': return 'close-circle';
      case 'expired': return 'timer';
      default: return 'help-circle';
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, styles.centerContent]}>
        <StatusBar barStyle="light-content" />
        <ActivityIndicator size="large" color={COLORS.secondary} />
        <Text style={styles.loadingText}>Loading topup report...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Top-up Management</Text>
        <TouchableOpacity onPress={onRefresh} style={styles.refreshButton}>
          <Ionicons name="refresh" size={20} color={refreshing ? COLORS.textMuted : COLORS.text} />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.secondary} />
        }
      >
        {/* Overview Stats */}
        {stats && (
          <>
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Overview</Text>
              <View style={styles.statsGrid}>
                <View style={[styles.statCard, { borderLeftColor: COLORS.info }]}>
                  <Text style={styles.statNumber}>{stats.total}</Text>
                  <Text style={styles.statLabel}>Total</Text>
                </View>
                <View style={[styles.statCard, { borderLeftColor: COLORS.success }]}>
                  <Text style={[styles.statNumber, { color: COLORS.success }]}>{stats.completed}</Text>
                  <Text style={styles.statLabel}>Completed</Text>
                </View>
                <View style={[styles.statCard, { borderLeftColor: '#F59E0B' }]}>
                  <Text style={[styles.statNumber, { color: '#F59E0B' }]}>{stats.pending}</Text>
                  <Text style={styles.statLabel}>Pending</Text>
                </View>
                <View style={[styles.statCard, { borderLeftColor: COLORS.error }]}>
                  <Text style={[styles.statNumber, { color: COLORS.error }]}>{stats.failed}</Text>
                  <Text style={styles.statLabel}>Failed</Text>
                </View>
              </View>
            </View>

            {/* Financial Summary */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Financial Summary</Text>
              <View style={styles.financialCard}>
                <View style={styles.financialRow}>
                  <Text style={styles.financialLabel}>Total Completed</Text>
                  <Text style={[styles.financialValue, { color: COLORS.success }]}>
                    {formatCurrency(stats.total_amount_completed)}
                  </Text>
                </View>
                <View style={styles.financialDivider} />
                <View style={styles.financialRow}>
                  <Text style={styles.financialLabel}>Total Pending</Text>
                  <Text style={[styles.financialValue, { color: '#F59E0B' }]}>
                    {formatCurrency(stats.total_amount_pending)}
                  </Text>
                </View>
                <View style={styles.financialDivider} />
                <View style={styles.financialRow}>
                  <Text style={styles.financialLabel}>Webhooks Received</Text>
                  <Text style={styles.financialValue}>{stats.webhook_received_count}</Text>
                </View>
              </View>
            </View>

            {/* Pending Breakdown */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Pending Breakdown</Text>
              <View style={styles.breakdownCard}>
                <View style={styles.breakdownRow}>
                  <View style={styles.breakdownIconRow}>
                    <View style={[styles.breakdownDot, { backgroundColor: COLORS.error }]} />
                    <Text style={styles.breakdownLabel}>No Bill Code (failed API)</Text>
                  </View>
                  <Text style={[styles.breakdownValue, { color: COLORS.error }]}>{stats.pending_null_bill}</Text>
                </View>
                <View style={styles.breakdownRow}>
                  <View style={styles.breakdownIconRow}>
                    <View style={[styles.breakdownDot, { backgroundColor: '#F59E0B' }]} />
                    <Text style={styles.breakdownLabel}>With Bill Code (verifiable)</Text>
                  </View>
                  <Text style={[styles.breakdownValue, { color: '#F59E0B' }]}>{stats.pending_with_bill}</Text>
                </View>
                <View style={styles.breakdownRow}>
                  <View style={styles.breakdownIconRow}>
                    <View style={[styles.breakdownDot, { backgroundColor: COLORS.textMuted }]} />
                    <Text style={styles.breakdownLabel}>Older than 24 hours</Text>
                  </View>
                  <Text style={styles.breakdownValue}>{stats.pending_old_24h}</Text>
                </View>
              </View>
            </View>

            {/* Last 24h / 7d Stats */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Activity</Text>
              <View style={styles.activityRow}>
                <View style={styles.activityCard}>
                  <Text style={styles.activityTitle}>Last 24 Hours</Text>
                  <Text style={styles.activityStat}>{stats.last_24h.total} total</Text>
                  <View style={styles.activityBreakdown}>
                    <Text style={[styles.activityMini, { color: COLORS.success }]}>
                      {stats.last_24h.completed} done
                    </Text>
                    <Text style={[styles.activityMini, { color: '#F59E0B' }]}>
                      {stats.last_24h.pending} pending
                    </Text>
                    <Text style={[styles.activityMini, { color: COLORS.error }]}>
                      {stats.last_24h.failed} failed
                    </Text>
                  </View>
                </View>
                <View style={styles.activityCard}>
                  <Text style={styles.activityTitle}>Last 7 Days</Text>
                  <Text style={styles.activityStat}>{stats.last_7d.total} total</Text>
                  <View style={styles.activityBreakdown}>
                    <Text style={[styles.activityMini, { color: COLORS.success }]}>
                      {stats.last_7d.completed} done
                    </Text>
                    <Text style={[styles.activityMini, { color: '#F59E0B' }]}>
                      {stats.last_7d.pending} pending
                    </Text>
                    <Text style={[styles.activityMini, { color: COLORS.error }]}>
                      {stats.last_7d.failed} failed
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </>
        )}

        {/* Cleanup Tool */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Cleanup Tool</Text>
          <View style={styles.cleanupCard}>
            <View style={styles.cleanupHeader}>
              <Ionicons name="construct" size={24} color={COLORS.secondary} />
              <View style={styles.cleanupHeaderText}>
                <Text style={styles.cleanupTitle}>Batch Cleanup & Verify</Text>
                <Text style={styles.cleanupDescription}>
                  Expires old pending topups with no bill code (24h+) and batch-verifies pending topups with bill codes against RaudhahPay API.
                </Text>
              </View>
            </View>

            <View style={styles.cleanupActions}>
              <TouchableOpacity
                style={[styles.cleanupButton, styles.cleanupPreviewButton]}
                onPress={() => handleCleanup(true)}
                disabled={runningCleanup}
              >
                {runningCleanup && cleanupMode === 'preview' ? (
                  <ActivityIndicator size="small" color={COLORS.info} />
                ) : (
                  <>
                    <Ionicons name="eye" size={16} color={COLORS.info} />
                    <Text style={[styles.cleanupButtonText, { color: COLORS.info }]}>Preview</Text>
                  </>
                )}
              </TouchableOpacity>
              
              <TouchableOpacity
                style={[styles.cleanupButton, styles.cleanupRunButton]}
                onPress={() => {
                  showAlertWithButtons(
                    'Run Cleanup',
                    'This will:\n1. Expire old pending topups (24h+) with no bill code\n2. Verify pending topups with bill codes against RaudhahPay\n\nProceed?',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Run Cleanup', style: 'destructive', onPress: () => handleCleanup(false) },
                    ]
                  );
                }}
                disabled={runningCleanup}
              >

                {runningCleanup && cleanupMode === 'results' ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="play" size={16} color="#FFFFFF" />
                    <Text style={[styles.cleanupButtonText, { color: '#FFFFFF' }]}>Run Cleanup</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {/* Cleanup Results */}
            {cleanupResult && (
              <View style={styles.cleanupResults}>
                <View style={styles.cleanupResultHeader}>
                  <Ionicons 
                    name={cleanupResult.dry_run ? 'eye' : 'checkmark-circle'} 
                    size={18} 
                    color={cleanupResult.dry_run ? COLORS.info : COLORS.success} 
                  />
                  <Text style={[styles.cleanupResultTitle, { color: cleanupResult.dry_run ? COLORS.info : COLORS.success }]}>
                    {cleanupResult.dry_run ? 'Preview Results' : 'Cleanup Complete'}
                  </Text>
                </View>
                
                <View style={styles.cleanupSummary}>
                  <View style={styles.cleanupSummaryRow}>
                    <Text style={styles.cleanupSummaryLabel}>
                      {cleanupResult.dry_run ? 'Would expire (no bill)' : 'Expired (no bill)'}
                    </Text>
                    <Text style={[styles.cleanupSummaryValue, { color: COLORS.textMuted }]}>
                      {cleanupResult.summary.expired_null_bill}
                    </Text>
                  </View>
                  <View style={styles.cleanupSummaryRow}>
                    <Text style={styles.cleanupSummaryLabel}>
                      {cleanupResult.dry_run ? 'Would verify as paid' : 'Verified as paid'}
                    </Text>
                    <Text style={[styles.cleanupSummaryValue, { color: COLORS.success }]}>
                      {cleanupResult.summary.verified_paid}
                    </Text>
                  </View>
                  <View style={styles.cleanupSummaryRow}>
                    <Text style={styles.cleanupSummaryLabel}>
                      {cleanupResult.dry_run ? 'Would mark failed' : 'Marked failed'}
                    </Text>
                    <Text style={[styles.cleanupSummaryValue, { color: COLORS.error }]}>
                      {cleanupResult.summary.marked_failed}
                    </Text>
                  </View>
                  <View style={styles.cleanupSummaryRow}>
                    <Text style={styles.cleanupSummaryLabel}>Still pending</Text>
                    <Text style={[styles.cleanupSummaryValue, { color: '#F59E0B' }]}>
                      {cleanupResult.summary.still_pending}
                    </Text>
                  </View>
                  <View style={[styles.cleanupSummaryRow, { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: SPACING.xs, marginTop: SPACING.xs }]}>
                    <Text style={[styles.cleanupSummaryLabel, { fontWeight: '600' }]}>Total processed</Text>
                    <Text style={[styles.cleanupSummaryValue, { fontWeight: '700' }]}>
                      {cleanupResult.summary.total_processed}
                    </Text>
                  </View>
                </View>

                {/* Detail items */}
                {cleanupResult.expired_results.length > 0 && (
                  <View style={styles.cleanupDetailSection}>
                    <Text style={styles.cleanupDetailTitle}>Expired Items</Text>
                    {cleanupResult.expired_results.map((item: any, idx: number) => (
                      <View key={idx} style={styles.cleanupDetailItem}>
                        <Text style={styles.cleanupDetailRef} numberOfLines={1}>{item.reference}</Text>
                        <Text style={styles.cleanupDetailAmount}>{formatCurrency(item.amount)}</Text>
                      </View>
                    ))}
                  </View>
                )}

                {cleanupResult.verify_results.length > 0 && (
                  <View style={styles.cleanupDetailSection}>
                    <Text style={styles.cleanupDetailTitle}>Verified Items</Text>
                    {cleanupResult.verify_results.map((item: any, idx: number) => (
                      <View key={idx} style={styles.cleanupDetailItem}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.cleanupDetailRef} numberOfLines={1}>{item.reference}</Text>
                          <Text style={[styles.cleanupDetailAction, { color: getStatusColor(item.action.includes('paid') ? 'completed' : item.action.includes('failed') ? 'failed' : 'pending') }]}>
                            {item.action}
                          </Text>
                        </View>
                        <Text style={styles.cleanupDetailAmount}>{formatCurrency(item.amount)}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </View>
            )}
          </View>
        </View>

        {/* Recent Topups */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Recent Top-ups</Text>
          {recentTopups.map((topup) => (
            <View key={topup.id} style={styles.topupItem}>
              <View style={styles.topupItemLeft}>
                <Ionicons name={getStatusIcon(topup.status)} size={20} color={getStatusColor(topup.status)} />
                <View style={styles.topupItemInfo}>
                  <Text style={styles.topupItemRef} numberOfLines={1}>{topup.payment_reference}</Text>
                  <Text style={styles.topupItemDate}>{formatDateTime(topup.created_at)}</Text>
                  {topup.bill_code && (
                    <Text style={styles.topupItemBill}>Bill: {topup.bill_code}</Text>
                  )}
                </View>
              </View>
              <View style={styles.topupItemRight}>
                <Text style={styles.topupItemAmount}>{formatCurrency(topup.amount)}</Text>
                <View style={styles.topupItemMeta}>
                  <View style={[styles.topupStatusDot, { backgroundColor: getStatusColor(topup.status) }]} />
                  <Text style={[styles.topupStatusText, { color: getStatusColor(topup.status) }]}>
                    {topup.status}
                  </Text>
                </View>
                {topup.webhook_received && (
                  <View style={styles.webhookIndicator}>
                    <Ionicons name="radio" size={10} color={COLORS.success} />
                    <Text style={styles.webhookIndicatorText}>webhook</Text>
                  </View>
                )}
              </View>
            </View>
          ))}
        </View>

        {/* Webhook Configuration Info */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Webhook Configuration</Text>
          <View style={styles.webhookInfoCard}>
            <View style={styles.webhookInfoRow}>
              <Ionicons name="information-circle" size={18} color={COLORS.info} />
              <Text style={styles.webhookInfoText}>
                The webhook URL now includes the Supabase anon key as a query parameter to bypass JWT verification. New bills created will use this updated URL.
              </Text>
            </View>
            <View style={[styles.webhookInfoRow, { marginTop: SPACING.sm }]}>
              <Ionicons name="shield-checkmark" size={18} color={COLORS.success} />
              <Text style={styles.webhookInfoText}>
                Webhook signature validation (HMAC-SHA512) is still active for security. The anon key only provides gateway access, not admin privileges.
              </Text>
            </View>
          </View>
        </View>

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
  centerContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingTop: 60,
    paddingBottom: SPACING.md,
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
  refreshButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
    marginBottom: SPACING.md,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    alignItems: 'center',
    borderLeftWidth: 3,
  },
  statNumber: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
  },
  statLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '500',
    marginTop: 2,
  },
  financialCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
  },
  financialRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
  },
  financialLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  financialValue: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  financialDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: SPACING.xs,
  },
  breakdownCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
  },
  breakdownRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
  },
  breakdownIconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  breakdownDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  breakdownLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  breakdownValue: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
  },
  activityRow: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  activityCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
  },
  activityTitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
  },
  activityStat: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  activityBreakdown: {
    gap: 2,
  },
  activityMini: {
    fontSize: 11,
    fontWeight: '500',
  },
  cleanupCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.secondary + '30',
  },
  cleanupHeader: {
    flexDirection: 'row',
    gap: SPACING.md,
    marginBottom: SPACING.md,
  },
  cleanupHeaderText: {
    flex: 1,
  },
  cleanupTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  cleanupDescription: {
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  cleanupActions: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  cleanupButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.sm + 2,
    borderRadius: BORDER_RADIUS.md,
    gap: SPACING.xs,
  },
  cleanupPreviewButton: {
    backgroundColor: COLORS.info + '15',
    borderWidth: 1,
    borderColor: COLORS.info + '30',
  },
  cleanupRunButton: {
    backgroundColor: COLORS.error,
  },
  cleanupButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  cleanupResults: {
    marginTop: SPACING.md,
    backgroundColor: COLORS.background,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
  },
  cleanupResultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  cleanupResultTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  cleanupSummary: {
    gap: 4,
  },
  cleanupSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cleanupSummaryLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  cleanupSummaryValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  cleanupDetailSection: {
    marginTop: SPACING.md,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.sm,
  },
  cleanupDetailTitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  cleanupDetailItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 3,
  },
  cleanupDetailRef: {
    color: COLORS.text,
    fontSize: 11,
    fontWeight: '500',
    maxWidth: SCREEN_WIDTH * 0.5,
  },
  cleanupDetailAmount: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '600',
  },
  cleanupDetailAction: {
    fontSize: 10,
    fontWeight: '500',
  },
  topupItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  topupItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    gap: SPACING.sm,
  },
  topupItemInfo: {
    flex: 1,
  },
  topupItemRef: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '500',
  },
  topupItemDate: {
    color: COLORS.textMuted,
    fontSize: 10,
    marginTop: 2,
  },
  topupItemBill: {
    color: COLORS.textSecondary,
    fontSize: 10,
    marginTop: 1,
  },
  topupItemRight: {
    alignItems: 'flex-end',
  },
  topupItemAmount: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '700',
  },
  topupItemMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  topupStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  topupStatusText: {
    fontSize: 10,
    fontWeight: '600',
  },
  webhookIndicator: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginTop: 2,
  },
  webhookIndicatorText: {
    color: COLORS.success,
    fontSize: 9,
    fontWeight: '500',
  },
  webhookInfoCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
  },
  webhookInfoRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  webhookInfoText: {
    flex: 1,
    color: COLORS.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
});
