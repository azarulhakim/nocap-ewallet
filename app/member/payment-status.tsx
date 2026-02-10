
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  StatusBar,
  ActivityIndicator,
  Platform,
  Dimensions,
  AppState,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDateTime } from '../lib/constants';
import { invokeEdgeFunction } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import { showAlert } from '../lib/crossPlatformAlert';

const isWeb = Platform.OS === 'web';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

type StatusFilter = 'all' | 'pending' | 'completed' | 'failed';

interface TopupItem {
  id: string;
  status: string;
  amount: number;
  bill_code: string | null;
  payment_reference: string;
  payment_method: string | null;
  payment_url: string | null;
  created_at: string;
  updated_at: string;
  webhook_received_at: string | null;
  collection_code: string | null;
}

interface TopupSummary {
  total: number;
  pending: number;
  completed: number;
  failed: number;
  expired: number;
}

export default function PaymentStatusScreen() {
  const router = useRouter();
  const { user, wallet, setWallet } = useAppStore();
  
  const [topups, setTopups] = useState<TopupItem[]>([]);
  const [summary, setSummary] = useState<TopupSummary>({ total: 0, pending: 0, completed: 0, failed: 0, expired: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [batchVerifying, setBatchVerifying] = useState(false);
  
  // Auto-refresh timer
  const autoRefreshRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [autoRefreshEnabled, setAutoRefreshEnabled] = useState(true);
  const [lastRefreshed, setLastRefreshed] = useState<Date>(new Date());

  // Fetch topups
  const fetchTopups = useCallback(async (showLoader = false) => {
    if (!user) return;
    if (showLoader) setLoading(true);
    
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'get-user-topups',
        userId: user.id,
        limit: 50,
      });

      if (!error && data?.success) {
        setTopups(data.topups || []);
        setSummary(data.summary || { total: 0, pending: 0, completed: 0, failed: 0, expired: 0 });
        setLastRefreshed(new Date());
      }
    } catch (e) {
      console.error('Error fetching topups:', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  // Initial load
  useEffect(() => {
    fetchTopups(true);
  }, [fetchTopups]);

  // Auto-refresh every 10 seconds when there are pending items
  useEffect(() => {
    if (autoRefreshEnabled && summary.pending > 0) {
      autoRefreshRef.current = setInterval(() => {
        fetchTopups(false);
      }, 10000);
    }
    
    return () => {
      if (autoRefreshRef.current) {
        clearInterval(autoRefreshRef.current);
        autoRefreshRef.current = null;
      }
    };
  }, [autoRefreshEnabled, summary.pending, fetchTopups]);

  // Resume refresh when app comes to foreground
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'active') {
        fetchTopups(false);
      }
    });
    return () => subscription.remove();
  }, [fetchTopups]);

  // Verify single topup
  const handleVerify = async (topup: TopupItem) => {
    if (verifyingId) return;
    setVerifyingId(topup.id);
    
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'poll-verify',
        reference: topup.payment_reference,
        userId: user?.id,
      });

      if (error) {
        showAlert('Error', error.message || 'Failed to verify payment');
        return;
      }

      if (data?.status === 'completed') {
        showAlert(
          'Payment Confirmed!',
          `RM ${Number(topup.amount).toFixed(2)} has been added to your wallet.`
        );
        // Refresh wallet
        if (data.new_balance != null) {
          setWallet({ ...wallet, balance: data.new_balance } as any);
        }
      } else if (data?.status === 'failed') {
        showAlert('Payment Failed', 'This payment was not successful.');
      } else {
        showAlert(
          'Still Processing',
          data?.message || 'Payment is still being processed. Please wait and try again.'
        );
      }

      // Refresh the list
      await fetchTopups(false);
    } catch (e: any) {
      showAlert('Error', e.message || 'Verification failed');
    } finally {
      setVerifyingId(null);
    }
  };

  // Batch verify all pending
  const handleBatchVerify = async () => {
    if (!user || batchVerifying) return;
    setBatchVerifying(true);
    
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'verify-pending-topups',
        userId: user.id,
      });

      if (error) {
        showAlert('Error', error.message || 'Batch verification failed');
        return;
      }

      if (data?.verified > 0) {
        const totalAmount = data.results
          .filter((r: any) => r.status === 'completed' && !r.already_processed)
          .reduce((sum: number, r: any) => sum + Number(r.amount || 0), 0);
        
        showAlert(
          'Verification Complete',
          `${data.verified} payment(s) confirmed!\n${totalAmount > 0 ? `RM ${totalAmount.toFixed(2)} added to wallet.` : ''}`
        );
        
        if (data.current_balance != null) {
          setWallet({ ...wallet, balance: data.current_balance } as any);
        }
      } else {
        showAlert(
          'No Updates',
          `Checked ${data.total_checked || 0} pending payment(s). None have been confirmed yet.`
        );
      }

      await fetchTopups(false);
    } catch (e: any) {
      showAlert('Error', e.message || 'Batch verification failed');
    } finally {
      setBatchVerifying(false);
    }
  };


  const onRefresh = async () => {
    setRefreshing(true);
    await fetchTopups(false);
  };

  // Filter topups
  const filteredTopups = filter === 'all' 
    ? topups 
    : topups.filter(t => t.status === filter);

  const getStatusConfig = (status: string) => {
    switch (status) {
      case 'completed': return { color: COLORS.success, icon: 'checkmark-circle' as const, label: 'Completed', bg: COLORS.success + '15' };
      case 'pending': return { color: '#F59E0B', icon: 'time' as const, label: 'Pending', bg: '#F59E0B15' };
      case 'failed': return { color: COLORS.error, icon: 'close-circle' as const, label: 'Failed', bg: COLORS.error + '15' };
      case 'expired': return { color: COLORS.textMuted, icon: 'timer' as const, label: 'Expired', bg: COLORS.textMuted + '15' };
      default: return { color: COLORS.textMuted, icon: 'help-circle' as const, label: status, bg: COLORS.textMuted + '15' };
    }
  };

  const formatTimeAgo = (dateStr: string) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return formatDateTime(dateStr);
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Payment Status</Text>
        <TouchableOpacity 
          onPress={() => setAutoRefreshEnabled(!autoRefreshEnabled)} 
          style={[styles.autoRefreshButton, autoRefreshEnabled && summary.pending > 0 && styles.autoRefreshActive]}
        >
          <Ionicons 
            name={autoRefreshEnabled ? 'sync' : 'sync-outline'} 
            size={20} 
            color={autoRefreshEnabled && summary.pending > 0 ? COLORS.secondary : COLORS.textMuted} 
          />
        </TouchableOpacity>
      </View>

      {/* Summary Cards */}
      <View style={styles.summaryRow}>
        <View style={[styles.summaryCard, { borderLeftColor: COLORS.info }]}>
          <Text style={styles.summaryNumber}>{summary.total}</Text>
          <Text style={styles.summaryLabel}>Total</Text>
        </View>
        <View style={[styles.summaryCard, { borderLeftColor: '#F59E0B' }]}>
          <Text style={[styles.summaryNumber, { color: '#F59E0B' }]}>{summary.pending}</Text>
          <Text style={styles.summaryLabel}>Pending</Text>
        </View>
        <View style={[styles.summaryCard, { borderLeftColor: COLORS.success }]}>
          <Text style={[styles.summaryNumber, { color: COLORS.success }]}>{summary.completed}</Text>
          <Text style={styles.summaryLabel}>Done</Text>
        </View>
        <View style={[styles.summaryCard, { borderLeftColor: COLORS.error }]}>
          <Text style={[styles.summaryNumber, { color: COLORS.error }]}>{summary.failed}</Text>
          <Text style={styles.summaryLabel}>Failed</Text>
        </View>
      </View>

      {/* Batch Verify Button */}
      {summary.pending > 0 && (
        <TouchableOpacity 
          style={styles.batchVerifyButton}
          onPress={handleBatchVerify}
          disabled={batchVerifying}
        >
          {batchVerifying ? (
            <ActivityIndicator size="small" color={COLORS.primary} />
          ) : (
            <>
              <Ionicons name="shield-checkmark" size={18} color={COLORS.primary} />
              <Text style={styles.batchVerifyText}>Verify All Pending ({summary.pending})</Text>
            </>
          )}
        </TouchableOpacity>
      )}

      {/* Filter Tabs */}
      <View style={styles.filterRow}>
        {(['all', 'pending', 'completed', 'failed'] as StatusFilter[]).map((f) => (
          <TouchableOpacity
            key={f}
            style={[styles.filterTab, filter === f && styles.filterTabActive]}
            onPress={() => setFilter(f)}
          >
            <Text style={[styles.filterTabText, filter === f && styles.filterTabTextActive]}>
              {f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Auto-refresh indicator */}
      {autoRefreshEnabled && summary.pending > 0 && (
        <View style={styles.autoRefreshBanner}>
          <ActivityIndicator size="small" color={COLORS.secondary} />
          <Text style={styles.autoRefreshText}>
            Auto-refreshing every 10s  |  Last: {formatTimeAgo(lastRefreshed.toISOString())}
          </Text>
        </View>
      )}

      {/* Topup List */}
      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={COLORS.secondary} />
          <Text style={styles.loadingText}>Loading payment history...</Text>
        </View>
      ) : (
        <ScrollView
          style={styles.listContainer}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.secondary} />
          }
        >
          {filteredTopups.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="receipt-outline" size={64} color={COLORS.textMuted} />
              <Text style={styles.emptyTitle}>No Payments Found</Text>
              <Text style={styles.emptyText}>
                {filter === 'all' 
                  ? 'Your top-up history will appear here.'
                  : `No ${filter} payments found.`}
              </Text>
            </View>
          ) : (
            filteredTopups.map((topup) => {
              const statusConfig = getStatusConfig(topup.status);
              const isVerifying = verifyingId === topup.id;
              
              return (
                <View key={topup.id} style={styles.topupCard}>
                  {/* Status & Amount Row */}
                  <View style={styles.topupHeader}>
                    <View style={[styles.statusBadge, { backgroundColor: statusConfig.bg }]}>
                      <Ionicons name={statusConfig.icon} size={14} color={statusConfig.color} />
                      <Text style={[styles.statusText, { color: statusConfig.color }]}>
                        {statusConfig.label}
                      </Text>
                    </View>
                    <Text style={styles.topupAmount}>{formatCurrency(topup.amount)}</Text>
                  </View>

                  {/* Details */}
                  <View style={styles.topupDetails}>
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Reference</Text>
                      <Text style={styles.detailValue} numberOfLines={1}>{topup.payment_reference}</Text>
                    </View>
                    
                    {topup.bill_code && (
                      <View style={styles.detailRow}>
                        <Text style={styles.detailLabel}>Bill Code</Text>
                        <Text style={styles.detailValue}>{topup.bill_code}</Text>
                      </View>
                    )}
                    
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Date</Text>
                      <Text style={styles.detailValue}>{formatDateTime(topup.created_at)}</Text>
                    </View>
                    
                    {topup.payment_method && (
                      <View style={styles.detailRow}>
                        <Text style={styles.detailLabel}>Method</Text>
                        <Text style={styles.detailValue}>{topup.payment_method.toUpperCase()}</Text>
                      </View>
                    )}
                    
                    {topup.webhook_received_at && (
                      <View style={styles.detailRow}>
                        <Text style={styles.detailLabel}>Webhook</Text>
                        <View style={styles.webhookBadge}>
                          <Ionicons name="checkmark-circle" size={12} color={COLORS.success} />
                          <Text style={styles.webhookText}>Received</Text>
                        </View>
                      </View>
                    )}
                    
                    {!topup.bill_code && topup.status === 'pending' && (
                      <View style={styles.warningRow}>
                        <Ionicons name="warning" size={14} color="#F59E0B" />
                        <Text style={styles.warningText}>No bill created - API call may have failed</Text>
                      </View>
                    )}
                  </View>

                  {/* Verify Button for pending items */}
                  {topup.status === 'pending' && topup.bill_code && (
                    <TouchableOpacity
                      style={styles.verifyButton}
                      onPress={() => handleVerify(topup)}
                      disabled={isVerifying}
                    >
                      {isVerifying ? (
                        <ActivityIndicator size="small" color={COLORS.secondary} />
                      ) : (
                        <>
                          <Ionicons name="refresh" size={16} color={COLORS.secondary} />
                          <Text style={styles.verifyButtonText}>Check Payment Status</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  )}

                  {/* Time ago */}
                  <Text style={styles.timeAgo}>{formatTimeAgo(topup.created_at)}</Text>
                </View>
              );
            })
          )}
          
          <View style={{ height: 100 }} />
        </ScrollView>
      )}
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
  autoRefreshButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoRefreshActive: {
    backgroundColor: COLORS.secondary + '20',
  },
  summaryRow: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.md,
    gap: SPACING.sm,
  },
  summaryCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.sm,
    alignItems: 'center',
    borderLeftWidth: 3,
  },
  summaryNumber: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  summaryLabel: {
    color: COLORS.textMuted,
    fontSize: 10,
    fontWeight: '500',
    marginTop: 2,
  },
  batchVerifyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary,
    marginHorizontal: SPACING.md,
    marginBottom: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    borderRadius: BORDER_RADIUS.md,
    gap: SPACING.xs,
  },
  batchVerifyText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.md,
    marginBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  filterTab: {
    flex: 1,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.card,
    alignItems: 'center',
  },
  filterTabActive: {
    backgroundColor: COLORS.secondary + '20',
  },
  filterTabText: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  filterTabTextActive: {
    color: COLORS.secondary,
  },
  autoRefreshBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xs,
    marginHorizontal: SPACING.md,
    marginBottom: SPACING.sm,
    backgroundColor: COLORS.secondary + '10',
    borderRadius: BORDER_RADIUS.sm,
    gap: SPACING.xs,
  },
  autoRefreshText: {
    color: COLORS.secondary,
    fontSize: 11,
    fontWeight: '500',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.xl,
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.md,
  },
  listContainer: {
    flex: 1,
    paddingHorizontal: SPACING.md,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xl * 3,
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
    marginTop: SPACING.xs,
    textAlign: 'center',
  },
  topupCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  topupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.full,
    gap: 4,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  topupAmount: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
  },
  topupDetails: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.sm,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 3,
  },
  detailLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '500',
  },
  detailValue: {
    color: COLORS.text,
    fontSize: 12,
    fontWeight: '500',
    maxWidth: SCREEN_WIDTH * 0.55,
    textAlign: 'right',
  },
  webhookBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  webhookText: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: '500',
  },
  warningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.xs,
    gap: 4,
  },
  warningText: {
    color: '#F59E0B',
    fontSize: 11,
    fontWeight: '500',
  },
  verifyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary + '15',
    marginTop: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    gap: SPACING.xs,
  },
  verifyButtonText: {
    color: COLORS.secondary,
    fontSize: 13,
    fontWeight: '600',
  },
  timeAgo: {
    color: COLORS.textMuted,
    fontSize: 10,
    textAlign: 'right',
    marginTop: SPACING.xs,
  },
});
