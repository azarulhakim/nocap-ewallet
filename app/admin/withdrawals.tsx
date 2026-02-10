import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  StatusBar,
  RefreshControl,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDate } from '../lib/constants';
import { supabase } from '../lib/supabase';

import { useAppStore, WithdrawalRequest, WithdrawalHistory } from '../lib/store';
import Button from '../components/Button';
import { useAdminWithdrawalsRealtime } from '../lib/useRealtimeSubscription';
import { showAlert } from '../lib/crossPlatformAlert';


interface WithdrawalStats {
  totalRequests: number;
  pendingCount: number;
  pendingAmount: number;
  processingCount: number;
  processingAmount: number;
  completedCount: number;
  completedAmount: number;
  rejectedCount: number;
  rejectedAmount: number;
}

export default function AdminWithdrawalsScreen() {
  const { user, pendingWithdrawals, setPendingWithdrawals } = useAppStore();
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'pending' | 'processing' | 'approved' | 'completed' | 'rejected' | 'all'>('pending');
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [stats, setStats] = useState<WithdrawalStats | null>(null);
  
  // Detail modal
  const [selectedWithdrawal, setSelectedWithdrawal] = useState<WithdrawalRequest | null>(null);
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [withdrawalHistory, setWithdrawalHistory] = useState<WithdrawalHistory[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  
  // Action state
  const [processing, setProcessing] = useState(false);
  const [adminNotes, setAdminNotes] = useState('');
  const [transactionReference, setTransactionReference] = useState('');
  const [actionModalVisible, setActionModalVisible] = useState(false);
  const [actionType, setActionType] = useState<'approve' | 'process' | 'complete' | 'reject'>('approve');

  // =========================================================================
  // FIX #1: Wrap fetchWithdrawals in useCallback so it's stable across renders
  // and can be safely used as a dependency in useEffect and real-time hooks.
  // =========================================================================
  const fetchWithdrawals = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('process-withdrawal', {
        body: { 
          action: 'admin-get-withdrawals',
          status: filter
        }
      });

      if (error) {
        console.error('Error fetching withdrawals:', error);
        return;
      }

      if (data?.success) {
        setWithdrawals(data.withdrawals || []);
        if (filter === 'pending') {
          setPendingWithdrawals(data.withdrawals || []);
        }
      } else {
        console.error('Fetch withdrawals failed:', data?.error);
        setWithdrawals([]);
      }
    } catch (error) {
      console.error('Error fetching withdrawals:', error);
      setWithdrawals([]);
    } finally {
      setLoading(false);
    }
  }, [filter, setPendingWithdrawals]);

  // =========================================================================
  // FIX #2: Wrap fetchStats in useCallback for the same stability reasons.
  // =========================================================================
  const fetchStats = useCallback(async () => {
    try {
      const { data, error } = await supabase.functions.invoke('process-withdrawal', {
        body: { action: 'get-withdrawal-stats' }
      });

      if (error) {
        console.error('Error fetching stats:', error);
        return;
      }

      if (data?.success) {
        setStats(data.stats);
      }
    } catch (error) {
      console.error('Error fetching stats:', error);
    }
  }, []);

  // =========================================================================
  // FIX #3 (PRIMARY FIX): Add useEffect to fetch data on mount AND when
  // the filter changes. This was the root cause of the infinite loading —
  // loading was set to true initially but fetchWithdrawals was never called.
  // =========================================================================
  useEffect(() => {
    fetchWithdrawals();
  }, [fetchWithdrawals]);

  // Fetch stats once on mount (stats are filter-independent)
  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  // =========================================================================
  // Real-time subscription for admin withdrawals.
  // Because fetchWithdrawals and fetchStats are now wrapped in useCallback,
  // the subscription won't be torn down and recreated on every render.
  // =========================================================================
  useAdminWithdrawalsRealtime(
    user?.role === 'admin',
    useCallback((newWithdrawal: any) => {
      console.log('Real-time: New withdrawal request:', newWithdrawal.id);
      // Refresh the list when a new withdrawal comes in
      fetchWithdrawals();
      fetchStats();
    }, [fetchWithdrawals, fetchStats]),
    useCallback((updatedWithdrawal: any) => {
      console.log('Real-time: Withdrawal updated:', updatedWithdrawal.id);
      // Update the withdrawal in the list
      setWithdrawals(prev => 
        prev.map(w => w.id === updatedWithdrawal.id ? { ...w, ...updatedWithdrawal } : w)
      );
      fetchStats();
    }, [fetchStats])
  );

  const fetchWithdrawalHistory = async (withdrawalId: string) => {
    setLoadingHistory(true);
    try {
      const { data, error } = await supabase.functions.invoke('process-withdrawal', {
        body: { 
          action: 'get-withdrawal-history',
          withdrawalId
        }
      });

      if (data?.success) {
        setWithdrawalHistory(data.history || []);
      }
    } catch (error) {
      console.error('Error fetching history:', error);
    } finally {
      setLoadingHistory(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchWithdrawals(), fetchStats()]);
    setRefreshing(false);
  };

  const openDetailModal = async (withdrawal: WithdrawalRequest) => {
    setSelectedWithdrawal(withdrawal);
    setDetailModalVisible(true);
    await fetchWithdrawalHistory(withdrawal.id);
  };

  const openActionModal = (type: 'approve' | 'process' | 'complete' | 'reject') => {
    setActionType(type);
    setAdminNotes('');
    setTransactionReference('');
    setActionModalVisible(true);
  };

  // =========================================================================
  // Process withdrawal via the (now fixed) edge function.
  // The edge function's 'process-withdrawal' action previously crashed with:
  //   "supabase.from(...).insert(...).catch is not a function"
  // because Supabase JS v2 query builders don't support .catch().
  // All .catch() calls have been replaced with proper { data, error } pattern.
  // =========================================================================
  const handleProcessWithdrawal = async () => {
    if (!selectedWithdrawal || !user) return;

    if (actionType === 'reject' && !adminNotes.trim()) {
      showAlert('Required', 'Please provide a reason for rejection');
      return;
    }

    if (actionType === 'complete' && !transactionReference.trim()) {
      showAlert('Required', 'Please enter the bank transaction reference');
      return;
    }

    setProcessing(true);
    try {
      let newStatus = '';
      switch (actionType) {
        case 'approve': newStatus = 'approved'; break;
        case 'process': newStatus = 'processing'; break;
        case 'complete': newStatus = 'completed'; break;
        case 'reject': newStatus = 'rejected'; break;
      }

      const { data, error } = await supabase.functions.invoke('process-withdrawal', {
        body: {
          action: 'process-withdrawal',
          withdrawalId: selectedWithdrawal.id,
          adminId: user.id,
          newStatus,
          adminNotes: adminNotes.trim() || null,
          transactionReference: transactionReference.trim() || null,
        }
      });

      if (error) {
        throw new Error(error.message || 'Edge function invocation failed');
      }

      if (!data?.success) {
        throw new Error(data?.error || 'Failed to process withdrawal');
      }

      // Update local state
      if (filter === 'pending' && newStatus !== 'pending') {
        setWithdrawals(prev => prev.filter(w => w.id !== selectedWithdrawal.id));
        setPendingWithdrawals(pendingWithdrawals.filter(w => w.id !== selectedWithdrawal.id));
      } else {
        setWithdrawals(prev =>
          prev.map(w => w.id === selectedWithdrawal.id ? (data.withdrawal || { ...w, status: newStatus }) : w)
        );
      }

      setActionModalVisible(false);
      setDetailModalVisible(false);
      
      const messages: Record<string, string> = {
        approve: 'Withdrawal approved successfully',
        process: 'Withdrawal marked as processing',
        complete: 'Withdrawal completed successfully',
        reject: 'Withdrawal rejected and amount refunded to merchant'
      };
      
      showAlert('Success', messages[actionType]);
      await fetchStats();
    } catch (error: any) {
      console.error('Process error:', error);
      showAlert('Error', error.message || 'Failed to process withdrawal');
    } finally {
      setProcessing(false);
    }
  };



  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed':
      case 'approved':
        return COLORS.success;
      case 'rejected':
      case 'failed':
        return COLORS.error;
      case 'processing':
        return COLORS.info;
      default:
        return COLORS.warning;
    }
  };

  const getStatusIcon = (status: string): keyof typeof Ionicons.glyphMap => {
    switch (status) {
      case 'completed':
      case 'approved':
        return 'checkmark-circle';
      case 'rejected':
      case 'failed':
        return 'close-circle';
      case 'processing':
        return 'sync';
      default:
        return 'time';
    }
  };

  const getActionButtons = (withdrawal: WithdrawalRequest) => {
    switch (withdrawal.status) {
      case 'pending':
        return (
          <View style={styles.actionButtons}>
            <Button
              title="Approve"
              onPress={() => openActionModal('approve')}
              style={{ flex: 1, marginRight: SPACING.sm }}
            />
            <Button
              title="Reject"
              onPress={() => openActionModal('reject')}
              variant="outline"
              style={{ flex: 1 }}
              textStyle={{ color: COLORS.error }}
            />
          </View>
        );
      case 'approved':
        return (
          <View style={styles.actionButtons}>
            <Button
              title="Mark Processing"
              onPress={() => openActionModal('process')}
              style={{ flex: 1 }}
            />
          </View>
        );
      case 'processing':
        return (
          <View style={styles.actionButtons}>
            <Button
              title="Mark Completed"
              onPress={() => openActionModal('complete')}
              style={{ flex: 1 }}
            />
          </View>
        );
      default:
        return null;
    }
  };

  const filters = [
    { key: 'pending', label: 'Pending', count: stats?.pendingCount },
    { key: 'processing', label: 'Processing', count: stats?.processingCount },
    { key: 'approved', label: 'Approved' },
    { key: 'completed', label: 'Completed', count: stats?.completedCount },
    { key: 'rejected', label: 'Rejected', count: stats?.rejectedCount },
    { key: 'all', label: 'All' },
  ];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Withdrawals</Text>
      </View>

      {/* Stats Cards */}
      {stats && (
        <ScrollView 
          horizontal 
          showsHorizontalScrollIndicator={false}
          style={styles.statsScroll}
          contentContainerStyle={styles.statsContainer}
        >
          <View style={[styles.statCard, { borderLeftColor: COLORS.warning }]}>
            <Text style={styles.statLabel}>Pending</Text>
            <Text style={styles.statAmount}>{formatCurrency(stats.pendingAmount)}</Text>
            <Text style={styles.statCount}>{stats.pendingCount} requests</Text>
          </View>
          <View style={[styles.statCard, { borderLeftColor: COLORS.info }]}>
            <Text style={styles.statLabel}>Processing</Text>
            <Text style={styles.statAmount}>{formatCurrency(stats.processingAmount)}</Text>
            <Text style={styles.statCount}>{stats.processingCount} requests</Text>
          </View>
          <View style={[styles.statCard, { borderLeftColor: COLORS.success }]}>
            <Text style={styles.statLabel}>Completed</Text>
            <Text style={styles.statAmount}>{formatCurrency(stats.completedAmount)}</Text>
            <Text style={styles.statCount}>{stats.completedCount} requests</Text>
          </View>
        </ScrollView>
      )}

      {/* Filters */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}
        contentContainerStyle={styles.filterContainer}
      >
        {filters.map((item) => (
          <TouchableOpacity
            key={item.key}
            style={[
              styles.filterChip,
              filter === item.key && styles.filterChipActive,
            ]}
            onPress={() => setFilter(item.key as any)}
          >
            <Text
              style={[
                styles.filterChipText,
                filter === item.key && styles.filterChipTextActive,
              ]}
            >
              {item.label}
              {item.count !== undefined && item.count > 0 && ` (${item.count})`}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.secondary}
          />
        }
        style={styles.withdrawalsList}
      >
        {loading ? (
          <View style={styles.loadingState}>
            <ActivityIndicator size="large" color={COLORS.secondary} />
            <Text style={styles.loadingText}>Loading withdrawals...</Text>
          </View>
        ) : withdrawals.length > 0 ? (
          <>
            <Text style={styles.withdrawalsCount}>
              {withdrawals.length} request{withdrawals.length !== 1 ? 's' : ''}
            </Text>

            {withdrawals.map((withdrawal) => (
              <TouchableOpacity
                key={withdrawal.id}
                style={styles.withdrawalCard}
                onPress={() => openDetailModal(withdrawal)}
              >
                <View style={styles.withdrawalHeader}>
                  <View style={[styles.withdrawalIcon, { backgroundColor: getStatusColor(withdrawal.status) + '20' }]}>
                    <Ionicons 
                      name={getStatusIcon(withdrawal.status)} 
                      size={24} 
                      color={getStatusColor(withdrawal.status)} 
                    />
                  </View>
                  <View style={styles.withdrawalInfo}>
                    <Text style={styles.merchantName}>
                      {withdrawal.merchants?.business_name || 'Merchant'}
                    </Text>
                    <Text style={styles.withdrawalDate}>
                      {formatDate(withdrawal.created_at)}
                    </Text>
                    {withdrawal.reference_number && (
                      <Text style={styles.referenceNumber}>
                        Ref: {withdrawal.reference_number}
                      </Text>
                    )}
                  </View>
                  <View style={styles.withdrawalAmountContainer}>
                    <Text style={styles.withdrawalAmount}>
                      {formatCurrency(withdrawal.amount)}
                    </Text>
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: getStatusColor(withdrawal.status) + '20' },
                      ]}
                    >
                      <Text
                        style={[styles.statusText, { color: getStatusColor(withdrawal.status) }]}
                      >
                        {withdrawal.status.toUpperCase()}
                      </Text>
                    </View>
                  </View>
                </View>
                <View style={styles.bankInfo}>
                  <Ionicons name="business-outline" size={14} color={COLORS.textSecondary} />
                  <Text style={styles.bankInfoText}>
                    {withdrawal.bank_name} - ****{withdrawal.bank_account_number?.slice(-4) || '****'} ({withdrawal.account_name})
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </>
        ) : (
          <View style={styles.emptyState}>
            <Ionicons name="wallet" size={64} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>No withdrawal requests</Text>
            <Text style={styles.emptySubtext}>
              {filter === 'all' ? 'No withdrawals found' : `No ${filter} withdrawals`}
            </Text>
          </View>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Detail Modal */}
      <Modal
        visible={detailModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setDetailModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Withdrawal Details</Text>
              <TouchableOpacity onPress={() => setDetailModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            {selectedWithdrawal && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.amountDisplay}>
                  <Text style={styles.amountLabel}>Amount Requested</Text>
                  <Text style={styles.amountValue}>
                    {formatCurrency(selectedWithdrawal.amount)}
                  </Text>
                  <View style={[
                    styles.detailStatusBadge,
                    { backgroundColor: getStatusColor(selectedWithdrawal.status) + '20' }
                  ]}>
                    <Text style={[
                      styles.detailStatusText,
                      { color: getStatusColor(selectedWithdrawal.status) }
                    ]}>
                      {selectedWithdrawal.status.toUpperCase()}
                    </Text>
                  </View>
                </View>

                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Merchant</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Business Name</Text>
                    <Text style={styles.detailValue}>
                      {selectedWithdrawal.merchants?.business_name || '-'}
                    </Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Manager</Text>
                    <Text style={styles.detailValue}>
                      {selectedWithdrawal.merchants?.manager_name || '-'}
                    </Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Contact</Text>
                    <Text style={styles.detailValue}>
                      {selectedWithdrawal.merchants?.business_mobile || '-'}
                    </Text>
                  </View>
                </View>

                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Bank Details</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Bank</Text>
                    <Text style={styles.detailValue}>{selectedWithdrawal.bank_name}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Account Number</Text>
                    <Text style={[styles.detailValue, styles.accountNumberText]}>
                      {selectedWithdrawal.bank_account_number}
                    </Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Account Name</Text>
                    <Text style={styles.detailValue}>{selectedWithdrawal.account_name}</Text>
                  </View>
                </View>

                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Request Info</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Reference</Text>
                    <Text style={styles.detailValue}>{selectedWithdrawal.reference_number || '-'}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Requested</Text>
                    <Text style={styles.detailValue}>{formatDate(selectedWithdrawal.created_at)}</Text>
                  </View>
                  {selectedWithdrawal.processed_at && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Processed</Text>
                      <Text style={styles.detailValue}>{formatDate(selectedWithdrawal.processed_at)}</Text>
                    </View>
                  )}
                  {selectedWithdrawal.completed_at && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Completed</Text>
                      <Text style={styles.detailValue}>{formatDate(selectedWithdrawal.completed_at)}</Text>
                    </View>
                  )}
                  {selectedWithdrawal.transaction_reference && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Bank Ref</Text>
                      <Text style={styles.detailValue}>{selectedWithdrawal.transaction_reference}</Text>
                    </View>
                  )}
                </View>

                {selectedWithdrawal.admin_notes && (
                  <View style={styles.existingNotes}>
                    <Text style={styles.existingNotesLabel}>Admin Notes:</Text>
                    <Text style={styles.existingNotesText}>
                      {selectedWithdrawal.admin_notes}
                    </Text>
                  </View>
                )}

                {/* History Section */}
                <View style={styles.historySection}>
                  <Text style={styles.detailSectionTitle}>Status History</Text>
                  {loadingHistory ? (
                    <ActivityIndicator size="small" color={COLORS.secondary} />
                  ) : withdrawalHistory.length > 0 ? (
                    <View style={styles.timeline}>
                      {withdrawalHistory.map((item, index) => (
                        <View key={item.id} style={styles.timelineItem}>
                          <View style={styles.timelineDot}>
                            <View style={[
                              styles.timelineDotInner,
                              { backgroundColor: getStatusColor(item.new_status) }
                            ]} />
                          </View>
                          {index < withdrawalHistory.length - 1 && (
                            <View style={styles.timelineLine} />
                          )}
                          <View style={styles.timelineContent}>
                            <Text style={styles.timelineStatus}>
                              {item.previous_status ? `${item.previous_status} → ` : ''}{item.new_status}
                            </Text>
                            <Text style={styles.timelineDate}>
                              {formatDate(item.created_at)}
                            </Text>
                            {item.notes && (
                              <Text style={styles.timelineNotes}>{item.notes}</Text>
                            )}
                          </View>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.noHistoryText}>No history available</Text>
                  )}
                </View>

                {/* Action Buttons */}
                {getActionButtons(selectedWithdrawal)}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* Action Modal */}
      <Modal
        visible={actionModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setActionModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.actionModal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {actionType === 'approve' && 'Approve Withdrawal'}
                {actionType === 'process' && 'Mark as Processing'}
                {actionType === 'complete' && 'Complete Withdrawal'}
                {actionType === 'reject' && 'Reject Withdrawal'}
              </Text>
              <TouchableOpacity onPress={() => setActionModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            {selectedWithdrawal && (
              <View>
                <View style={styles.actionAmountDisplay}>
                  <Text style={styles.actionAmountLabel}>Amount</Text>
                  <Text style={styles.actionAmountValue}>
                    {formatCurrency(selectedWithdrawal.amount)}
                  </Text>
                </View>

                {actionType === 'complete' && (
                  <View style={styles.inputSection}>
                    <Text style={styles.inputLabel}>Bank Transaction Reference *</Text>
                    <TextInput
                      style={styles.textInput}
                      value={transactionReference}
                      onChangeText={setTransactionReference}
                      placeholder="Enter bank reference number"
                      placeholderTextColor={COLORS.textMuted}
                    />
                  </View>
                )}

                <View style={styles.inputSection}>
                  <Text style={styles.inputLabel}>
                    Admin Notes {actionType === 'reject' ? '*' : '(optional)'}
                  </Text>
                  <TextInput
                    style={[styles.textInput, styles.textArea]}
                    value={adminNotes}
                    onChangeText={setAdminNotes}
                    placeholder={actionType === 'reject' ? 'Enter reason for rejection' : 'Add notes...'}
                    placeholderTextColor={COLORS.textMuted}
                    multiline
                    numberOfLines={3}
                    textAlignVertical="top"
                  />
                </View>

                {actionType === 'reject' && (
                  <View style={styles.warningBox}>
                    <Ionicons name="warning" size={20} color={COLORS.warning} />
                    <Text style={styles.warningText}>
                      Rejecting this withdrawal will refund {formatCurrency(selectedWithdrawal.amount)} back to the merchant's available balance.
                    </Text>
                  </View>
                )}

                <Button
                  title={
                    actionType === 'approve' ? 'Approve Withdrawal' :
                    actionType === 'process' ? 'Mark as Processing' :
                    actionType === 'complete' ? 'Complete Withdrawal' :
                    'Reject Withdrawal'
                  }
                  onPress={handleProcessWithdrawal}
                  loading={processing}
                  fullWidth
                  style={actionType === 'reject' ? { backgroundColor: COLORS.error } : undefined}
                />
              </View>
            )}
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
    paddingHorizontal: SPACING.lg,
    paddingTop: 60,
    paddingBottom: SPACING.md,
  },
  title: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '700',
  },
  statsScroll: {
    maxHeight: 100,
  },
  statsContainer: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.md,
  },
  statCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginRight: SPACING.md,
    minWidth: 140,
    borderLeftWidth: 3,
  },
  statLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
  },
  statAmount: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
    marginVertical: 4,
  },
  statCount: {
    color: COLORS.textMuted,
    fontSize: 11,
  },
  filterScroll: {
    maxHeight: 50,
  },
  filterContainer: {
    paddingHorizontal: SPACING.lg,
    paddingBottom: SPACING.md,
  },
  filterChip: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.full,
    marginRight: SPACING.sm,
  },
  filterChipActive: {
    backgroundColor: COLORS.secondary,
  },
  filterChipText: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  filterChipTextActive: {
    color: COLORS.primary,
    fontWeight: '600',
  },
  withdrawalsList: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
  },
  loadingState: {
    paddingVertical: SPACING['2xl'],
    alignItems: 'center',
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.md,
  },
  withdrawalsCount: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.md,
  },
  withdrawalCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  withdrawalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  withdrawalIcon: {
    width: 48,
    height: 48,
    borderRadius: BORDER_RADIUS.md,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  withdrawalInfo: {
    flex: 1,
  },
  merchantName: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  withdrawalDate: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  referenceNumber: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  withdrawalAmountContainer: {
    alignItems: 'flex-end',
  },
  withdrawalAmount: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '700',
  },
  statusBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.sm,
    marginTop: 4,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '600',
  },
  bankInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.sm,
    padding: SPACING.sm,
  },
  bankInfoText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginLeft: SPACING.xs,
    flex: 1,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: SPACING['2xl'],
  },
  emptyText: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginTop: SPACING.md,
  },
  emptySubtext: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.xs,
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
    maxHeight: '85%',
  },
  actionModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
    paddingBottom: SPACING.xl + 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  amountDisplay: {
    alignItems: 'center',
    paddingVertical: SPACING.lg,
    marginBottom: SPACING.md,
  },
  amountLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  amountValue: {
    color: COLORS.secondary,
    fontSize: 36,
    fontWeight: '700',
    marginVertical: SPACING.sm,
  },
  detailStatusBadge: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
    borderRadius: BORDER_RADIUS.sm,
  },
  detailStatusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  detailSection: {
    marginBottom: SPACING.lg,
  },
  detailSectionTitle: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: SPACING.xs,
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
    flex: 1,
    textAlign: 'right',
  },
  accountNumberText: {
    fontFamily: 'monospace',
    letterSpacing: 1,
  },
  existingNotes: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
  },
  existingNotesLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: SPACING.xs,
  },
  existingNotesText: {
    color: COLORS.text,
    fontSize: 14,
  },
  historySection: {
    marginBottom: SPACING.lg,
  },
  timeline: {
    marginTop: SPACING.sm,
  },
  timelineItem: {
    flexDirection: 'row',
    position: 'relative',
    paddingBottom: SPACING.md,
  },
  timelineDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
    zIndex: 1,
  },
  timelineDotInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  timelineLine: {
    position: 'absolute',
    left: 9,
    top: 20,
    bottom: 0,
    width: 2,
    backgroundColor: COLORS.border,
  },
  timelineContent: {
    flex: 1,
    paddingBottom: SPACING.sm,
  },
  timelineStatus: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
    textTransform: 'capitalize',
  },
  timelineDate: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  timelineNotes: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 4,
    fontStyle: 'italic',
  },
  noHistoryText: {
    color: COLORS.textMuted,
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: SPACING.md,
  },
  actionButtons: {
    flexDirection: 'row',
    marginTop: SPACING.md,
    marginBottom: SPACING.lg,
  },
  actionAmountDisplay: {
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  actionAmountLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  actionAmountValue: {
    color: COLORS.secondary,
    fontSize: 28,
    fontWeight: '700',
  },
  inputSection: {
    marginBottom: SPACING.md,
  },
  inputLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.sm,
  },
  textInput: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    color: COLORS.text,
    fontSize: 16,
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  warningBox: {
    flexDirection: 'row',
    backgroundColor: COLORS.warning + '15',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.lg,
  },
  warningText: {
    color: COLORS.warning,
    fontSize: 13,
    flex: 1,
    marginLeft: SPACING.sm,
    lineHeight: 18,
  },
});
