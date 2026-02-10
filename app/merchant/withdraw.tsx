import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Modal,
  TextInput,
  StatusBar,
  RefreshControl,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDate, formatDateTime } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore, WithdrawalRequest, BankAccount } from '../lib/store';
import Button from '../components/Button';
import { showAlert, showConfirm } from '../lib/crossPlatformAlert';
import {
  useWithdrawalRealtime,
  useMerchantBalanceRealtime,
} from '../lib/useRealtimeSubscription';

type FilterStatus = 'all' | 'pending' | 'completed' | 'rejected';

interface WithdrawalSummary {
  total_withdrawn: number;
  total_pending: number;
  total_completed: number;
  total_rejected: number;
  count_pending: number;
  count_completed: number;
  count_rejected: number;
  count_total: number;
}

interface BranchEarning {
  id: string;
  branch_name: string;
  gross: number;
  net: number;
  count: number;
}

export default function WithdrawScreen() {
  const router = useRouter();
  const { merchant, setMerchant, branches, bankAccounts, setBankAccounts } = useAppStore();

  // State
  const [withdrawModalVisible, setWithdrawModalVisible] = useState(false);
  const [amount, setAmount] = useState('');
  const [selectedBankAccount, setSelectedBankAccount] = useState<BankAccount | null>(null);
  const [loading, setLoading] = useState(false);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [initialLoading, setInitialLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<FilterStatus>('all');
  const [summary, setSummary] = useState<WithdrawalSummary>({
    total_withdrawn: 0, total_pending: 0, total_completed: 0, total_rejected: 0,
    count_pending: 0, count_completed: 0, count_rejected: 0, count_total: 0,
  });
  const [branchEarnings, setBranchEarnings] = useState<BranchEarning[]>([]);
  const [showBranchEarnings, setShowBranchEarnings] = useState(false);

  // Detail modal
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [selectedWithdrawal, setSelectedWithdrawal] = useState<WithdrawalRequest | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // Real-time subscriptions
  useWithdrawalRealtime(merchant?.id, (updatedWithdrawal) => {
    setWithdrawals(prev =>
      prev.map(w => w.id === updatedWithdrawal.id ? updatedWithdrawal : w)
    );

    const statusMessages: Record<string, string> = {
      approved: 'Your withdrawal has been approved and will be processed soon.',
      processing: 'Your withdrawal is being processed.',
      completed: 'Your withdrawal has been completed! Check your bank account.',
      rejected: `Your withdrawal was rejected. ${updatedWithdrawal.admin_notes || ''} The amount has been refunded.`,
    };

    if (statusMessages[updatedWithdrawal.status]) {
      showAlert(
        `Withdrawal ${updatedWithdrawal.status.charAt(0).toUpperCase() + updatedWithdrawal.status.slice(1)}`,
        statusMessages[updatedWithdrawal.status]
      );
    }
  });

  useMerchantBalanceRealtime(merchant?.id, () => {});

  useEffect(() => {
    if (merchant?.id) {
      fetchAll();
    }
  }, [merchant?.id]);

  const fetchAll = async () => {
    try {
      await Promise.all([fetchBankAccounts(), fetchWithdrawals(), fetchBranchEarnings()]);
    } catch (e) {
      console.error('fetchAll error:', e);
    }
    setInitialLoading(false);
  };

  const fetchBankAccounts = async () => {
    if (!merchant?.id) return;
    try {
      const { data, error } = await supabase.functions.invoke('process-withdrawal', {
        body: { action: 'get-bank-accounts', merchantId: merchant.id }
      });
      
      if (error) {
        console.error('Edge function error fetching bank accounts:', error);
        return;
      }
      
      if (data?.success) {
        const accounts = data.bankAccounts || [];
        setBankAccounts(accounts);
        if (accounts.length > 0) {
          const primary = accounts.find((a: BankAccount) => a.is_primary);
          setSelectedBankAccount(primary || accounts[0] || null);
        }
      }
    } catch (error) {
      console.error('Error fetching bank accounts:', error);
    }
  };

  const fetchWithdrawals = async () => {
    if (!merchant?.id) return;
    try {
      const { data } = await supabase.functions.invoke('process-withdrawal', {
        body: { action: 'get-withdrawals', merchantId: merchant.id }
      });
      if (data?.success) {
        setWithdrawals(data.withdrawals || []);
        if (data.summary) {
          setSummary(data.summary);
        }
      }
    } catch (error) {
      console.error('Error fetching withdrawals:', error);
    }
  };

  const fetchBranchEarnings = async () => {
    if (!merchant?.id) return;
    try {
      const { data } = await supabase.functions.invoke('qr-payment', {
        body: { action: 'get-branch-stats', merchantId: merchant.id },
      });
      if (data?.success && data.branches) {
        const earnings: BranchEarning[] = data.branches
          .filter((b: any) => b.stats.count > 0)
          .map((b: any) => ({
            id: b.id,
            branch_name: b.branch_name,
            gross: b.stats.gross,
            net: b.stats.net,
            count: b.stats.count,
          }));
        setBranchEarnings(earnings);
      }
    } catch (error) {
      console.error('Error fetching branch earnings:', error);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchAll();
    if (merchant?.id) {
      const { data } = await supabase
        .from('merchants')
        .select('*')
        .eq('id', merchant.id)
        .single();
      if (data) setMerchant(data);
    }
    setRefreshing(false);
  };

  const hasBankDetails = bankAccounts.length > 0 || 
    (!!merchant?.bank_name && !!merchant?.bank_account_number);

  const handleWithdraw = async () => {
    const withdrawAmount = parseFloat(amount);

    if (isNaN(withdrawAmount) || withdrawAmount <= 0) {
      showAlert('Invalid Amount', 'Please enter a valid withdrawal amount');
      return;
    }

    if (withdrawAmount < 50) {
      showAlert('Minimum Amount', 'Minimum withdrawal amount is RM 50.00');
      return;
    }

    if (!merchant || withdrawAmount > (merchant.available_balance || 0)) {
      showAlert('Insufficient Balance', 'You do not have enough balance for this withdrawal');
      return;
    }

    if (!hasBankDetails) {
      showAlert('No Bank Account', 'Please add a bank account first before requesting a withdrawal');
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('process-withdrawal', {
        body: {
          action: 'request-withdrawal',
          merchantId: merchant.id,
          bankAccountId: selectedBankAccount?.id || null,
          amount: withdrawAmount,
        }
      });

      if (error) {
        throw new Error(typeof error === 'object' && error.message ? error.message : 'Failed to submit withdrawal');
      }
      if (!data?.success) throw new Error(data?.error || 'Failed to submit withdrawal');

      setMerchant({ ...merchant, available_balance: data.newBalance });
      setWithdrawals([data.withdrawal, ...withdrawals]);
      setWithdrawModalVisible(false);
      setAmount('');

      showAlert(
        'Request Submitted',
        `Your withdrawal request of ${formatCurrency(withdrawAmount)} has been submitted.\n\nReference: ${data.withdrawal.reference_number}\nFee: RM 1.00\nNet Amount: ${formatCurrency(withdrawAmount - 1)}\n\nProcessing time: 1-3 business days`
      );

      fetchWithdrawals();
    } catch (error: any) {
      showAlert('Error', error.message || 'Failed to submit withdrawal request');
    } finally {
      setLoading(false);
    }
  };

  const handleCancelWithdrawal = (withdrawal: WithdrawalRequest) => {
    if (withdrawal.status !== 'pending') {
      showAlert('Cannot Cancel', 'Only pending withdrawals can be cancelled');
      return;
    }

    showConfirm(
      'Cancel Withdrawal',
      `Are you sure you want to cancel this withdrawal of ${formatCurrency(withdrawal.amount)}?\n\nThe amount will be refunded to your available balance.`,
      async () => {
        setCancellingId(withdrawal.id);
        try {
          const { data, error } = await supabase.functions.invoke('process-withdrawal', {
            body: {
              action: 'cancel-withdrawal',
              withdrawalId: withdrawal.id,
              merchantId: merchant?.id,
            }
          });

          if (error) throw error;
          if (!data?.success) throw new Error(data?.error || 'Failed to cancel withdrawal');

          if (merchant && data.newBalance !== undefined) {
            setMerchant({ ...merchant, available_balance: data.newBalance });
          }

          setWithdrawals(prev =>
            prev.map(w => w.id === withdrawal.id ? { ...w, status: 'cancelled' as any } : w)
          );

          setDetailModalVisible(false);
          showAlert('Cancelled', 'Withdrawal cancelled and amount refunded to your balance');
          fetchWithdrawals();
        } catch (error: any) {
          showAlert('Error', error.message || 'Failed to cancel withdrawal');
        } finally {
          setCancellingId(null);
        }
      },
      undefined,
      'Cancel Withdrawal',
      'Keep It'
    );
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed': case 'approved': return COLORS.success;
      case 'rejected': case 'failed': case 'cancelled': return COLORS.error;
      case 'processing': return COLORS.info;
      default: return COLORS.warning;
    }
  };

  const getStatusIcon = (status: string): keyof typeof Ionicons.glyphMap => {
    switch (status) {
      case 'completed': case 'approved': return 'checkmark-circle';
      case 'rejected': case 'failed': case 'cancelled': return 'close-circle';
      case 'processing': return 'sync';
      default: return 'time';
    }
  };

  const filteredWithdrawals = filterStatus === 'all'
    ? withdrawals
    : withdrawals.filter(w => {
        if (filterStatus === 'pending') return w.status === 'pending' || w.status === 'processing';
        if (filterStatus === 'completed') return w.status === 'completed' || w.status === 'approved';
        if (filterStatus === 'rejected') return w.status === 'rejected' || w.status === 'failed' || (w.status as string) === 'cancelled';
        return true;
      });

  const pendingAmount = withdrawals
    .filter(w => w.status === 'pending' || w.status === 'processing')
    .reduce((sum, w) => sum + Number(w.amount || 0), 0);

  const totalBranchEarnings = branchEarnings.reduce((sum, b) => sum + b.net, 0);

  if (initialLoading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={COLORS.secondary} />
        <Text style={{ color: COLORS.textSecondary, marginTop: SPACING.md }}>Loading...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />

      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Withdrawals</Text>
        <TouchableOpacity
          style={styles.headerButton}
          onPress={() => router.push('/merchant/bank-details')}
        >
          <Ionicons name="card" size={20} color={COLORS.secondary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.secondary} />
        }
      >
        {/* Balance Card */}
        <View style={styles.balanceCard}>
          <View style={styles.balanceRow}>
            <View style={styles.balanceItem}>
              <Text style={styles.balanceLabel}>Available Balance</Text>
              <Text style={styles.balanceAmount}>
                {formatCurrency(merchant?.available_balance || 0)}
              </Text>
            </View>
            <View style={styles.balanceDivider} />
            <View style={styles.balanceItem}>
              <Text style={styles.balanceLabel}>Pending</Text>
              <Text style={[styles.balanceAmount, { color: COLORS.warning, fontSize: 20 }]}>
                {formatCurrency(pendingAmount)}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={[
              styles.withdrawButton,
              (merchant?.available_balance || 0) < 50 && styles.withdrawButtonDisabled,
            ]}
            onPress={() => setWithdrawModalVisible(true)}
            disabled={(merchant?.available_balance || 0) < 50}
          >
            <Ionicons name="cash-outline" size={20} color={COLORS.primary} />
            <Text style={styles.withdrawButtonText}>Request Withdrawal</Text>
          </TouchableOpacity>

          {(merchant?.available_balance || 0) < 50 && (
            <Text style={styles.minBalanceNote}>
              Minimum balance of RM 50.00 required for withdrawal
            </Text>
          )}
        </View>

        {/* Branch Earnings Breakdown */}
        {branchEarnings.length > 0 && (
          <View style={styles.branchEarningsSection}>
            <TouchableOpacity
              style={styles.branchEarningsHeader}
              onPress={() => setShowBranchEarnings(!showBranchEarnings)}
            >
              <View style={styles.branchEarningsHeaderLeft}>
                <Ionicons name="storefront" size={18} color={COLORS.secondary} />
                <Text style={styles.branchEarningsTitle}>Earnings by Branch</Text>
                <View style={styles.branchCountChip}>
                  <Text style={styles.branchCountChipText}>{branchEarnings.length}</Text>
                </View>
              </View>
              <View style={styles.branchEarningsHeaderRight}>
                <Text style={styles.branchEarningsTotalLabel}>Total Net</Text>
                <Text style={styles.branchEarningsTotalValue}>{formatCurrency(totalBranchEarnings)}</Text>
                <Ionicons
                  name={showBranchEarnings ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={COLORS.textMuted}
                />
              </View>
            </TouchableOpacity>

            {showBranchEarnings && (
              <View style={styles.branchEarningsList}>
                {branchEarnings.map((be, index) => {
                  const maxNet = branchEarnings[0]?.net || 1;
                  const barWidth = be.net > 0 ? Math.max((be.net / maxNet) * 100, 5) : 0;
                  return (
                    <View key={be.id} style={styles.branchEarningItem}>
                      <View style={styles.branchEarningRow}>
                        <View style={styles.branchEarningLeft}>
                          <View style={[
                            styles.branchEarningRank,
                            index === 0 && { backgroundColor: COLORS.secondary },
                          ]}>
                            <Text style={[
                              styles.branchEarningRankText,
                              index === 0 && { color: COLORS.primary },
                            ]}>
                              #{index + 1}
                            </Text>
                          </View>
                          <View style={styles.branchEarningInfo}>
                            <Text style={styles.branchEarningName}>{be.branch_name}</Text>
                            <Text style={styles.branchEarningCount}>{be.count} transactions</Text>
                          </View>
                        </View>
                        <View style={styles.branchEarningRight}>
                          <Text style={styles.branchEarningGross}>Gross: {formatCurrency(be.gross)}</Text>
                          <Text style={styles.branchEarningNet}>{formatCurrency(be.net)}</Text>
                        </View>
                      </View>
                      <View style={styles.branchEarningBarBg}>
                        <View style={[styles.branchEarningBar, { width: `${barWidth}%` }]} />
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}

        {/* Stats Cards */}
        <View style={styles.statsRow}>
          <View style={[styles.statCard, { borderLeftColor: COLORS.success }]}>
            <Text style={[styles.statValue, { color: COLORS.success }]}>
              {formatCurrency(summary.total_completed)}
            </Text>
            <Text style={styles.statLabel}>Total Withdrawn</Text>
            <Text style={styles.statCount}>{summary.count_completed} transactions</Text>
          </View>
          <View style={[styles.statCard, { borderLeftColor: COLORS.warning }]}>
            <Text style={[styles.statValue, { color: COLORS.warning }]}>
              {formatCurrency(summary.total_pending)}
            </Text>
            <Text style={styles.statLabel}>In Progress</Text>
            <Text style={styles.statCount}>{summary.count_pending} pending</Text>
          </View>
        </View>

        {/* Bank Account Quick View */}
        {bankAccounts.length > 0 && (
          <View style={styles.bankQuickView}>
            <View style={styles.bankQuickHeader}>
              <Text style={styles.bankQuickTitle}>Withdrawal Account</Text>
              <TouchableOpacity onPress={() => router.push('/merchant/bank-details')}>
                <Text style={styles.bankQuickManage}>Manage</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.bankQuickCard}>
              <Ionicons name="business" size={20} color={COLORS.secondary} />
              <View style={styles.bankQuickInfo}>
                <Text style={styles.bankQuickName}>
                  {selectedBankAccount?.bank_name || bankAccounts[0]?.bank_name}
                </Text>
                <Text style={styles.bankQuickAccount}>
                  ****{(selectedBankAccount?.account_number || bankAccounts[0]?.account_number || '').slice(-4)}
                  {' - '}
                  {selectedBankAccount?.account_holder_name || bankAccounts[0]?.account_holder_name}
                </Text>
              </View>
              {(selectedBankAccount?.is_primary || bankAccounts[0]?.is_primary) && (
                <View style={styles.primaryChip}>
                  <Text style={styles.primaryChipText}>Primary</Text>
                </View>
              )}
            </View>
          </View>
        )}

        {bankAccounts.length === 0 && (
          <TouchableOpacity
            style={styles.noBankCard}
            onPress={() => router.push('/merchant/bank-details')}
          >
            <Ionicons name="card-outline" size={32} color={COLORS.warning} />
            <View style={styles.noBankInfo}>
              <Text style={styles.noBankTitle}>No Bank Account</Text>
              <Text style={styles.noBankSubtitle}>Add a bank account to receive withdrawals</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={COLORS.textMuted} />
          </TouchableOpacity>
        )}

        {/* Withdrawal History */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Withdrawal History</Text>

          {/* Filter Tabs */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterRow}>
            {([
              { key: 'all', label: 'All', count: summary.count_total },
              { key: 'pending', label: 'Pending', count: summary.count_pending },
              { key: 'completed', label: 'Completed', count: summary.count_completed },
              { key: 'rejected', label: 'Rejected', count: summary.count_rejected },
            ] as const).map((filter) => (
              <TouchableOpacity
                key={filter.key}
                style={[
                  styles.filterTab,
                  filterStatus === filter.key && styles.filterTabActive,
                ]}
                onPress={() => setFilterStatus(filter.key)}
              >
                <Text style={[
                  styles.filterTabText,
                  filterStatus === filter.key && styles.filterTabTextActive,
                ]}>
                  {filter.label}
                </Text>
                {filter.count > 0 && (
                  <View style={[
                    styles.filterBadge,
                    filterStatus === filter.key && styles.filterBadgeActive,
                  ]}>
                    <Text style={[
                      styles.filterBadgeText,
                      filterStatus === filter.key && styles.filterBadgeTextActive,
                    ]}>
                      {filter.count}
                    </Text>
                  </View>
                )}
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Withdrawal List */}
          {filteredWithdrawals.length > 0 ? (
            filteredWithdrawals.map((withdrawal) => (
              <TouchableOpacity
                key={withdrawal.id}
                style={styles.withdrawalCard}
                onPress={() => {
                  setSelectedWithdrawal(withdrawal);
                  setDetailModalVisible(true);
                }}
              >
                <View style={styles.withdrawalHeader}>
                  <View style={[styles.withdrawalIcon, { backgroundColor: getStatusColor(withdrawal.status) + '20' }]}>
                    <Ionicons
                      name={getStatusIcon(withdrawal.status)}
                      size={22}
                      color={getStatusColor(withdrawal.status)}
                    />
                  </View>
                  <View style={styles.withdrawalInfo}>
                    <Text style={styles.withdrawalAmount}>
                      {formatCurrency(withdrawal.amount)}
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
                  <View style={[styles.statusBadge, { backgroundColor: getStatusColor(withdrawal.status) + '20' }]}>
                    <Text style={[styles.statusText, { color: getStatusColor(withdrawal.status) }]}>
                      {withdrawal.status.toUpperCase()}
                    </Text>
                  </View>
                </View>
                <View style={styles.withdrawalBank}>
                  <Ionicons name="business-outline" size={14} color={COLORS.textMuted} />
                  <Text style={styles.withdrawalBankText}>
                    {withdrawal.bank_name} - ****{(withdrawal.bank_account_number || '').slice(-4)}
                  </Text>
                </View>
                {withdrawal.admin_notes && (
                  <View style={styles.notesContainer}>
                    <Ionicons name="chatbubble-outline" size={12} color={COLORS.textSecondary} />
                    <Text style={styles.notesText}>{withdrawal.admin_notes}</Text>
                  </View>
                )}
              </TouchableOpacity>
            ))
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="wallet-outline" size={56} color={COLORS.textMuted} />
              <Text style={styles.emptyText}>
                {filterStatus === 'all' ? 'No withdrawal history' : `No ${filterStatus} withdrawals`}
              </Text>
              <Text style={styles.emptySubtext}>
                {filterStatus === 'all'
                  ? 'Your withdrawal requests will appear here'
                  : 'Try a different filter'}
              </Text>
            </View>
          )}
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>

      {/* Withdrawal Request Modal */}
      <Modal
        visible={withdrawModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setWithdrawModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modal}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Request Withdrawal</Text>
              <TouchableOpacity onPress={() => setWithdrawModalVisible(false)}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={styles.availableBalance}>
                <Text style={styles.availableBalanceLabel}>Available Balance</Text>
                <Text style={styles.availableBalanceAmount}>
                  {formatCurrency(merchant?.available_balance || 0)}
                </Text>
              </View>

              {/* Branch earnings in modal */}
              {branchEarnings.length > 1 && (
                <View style={styles.modalBranchEarnings}>
                  <Text style={styles.modalBranchTitle}>Balance from Branches</Text>
                  {branchEarnings.slice(0, 3).map((be) => (
                    <View key={be.id} style={styles.modalBranchRow}>
                      <View style={styles.modalBranchLeft}>
                        <Ionicons name="storefront" size={14} color={COLORS.secondary} />
                        <Text style={styles.modalBranchName}>{be.branch_name}</Text>
                      </View>
                      <Text style={styles.modalBranchAmount}>{formatCurrency(be.net)}</Text>
                    </View>
                  ))}
                  {branchEarnings.length > 3 && (
                    <Text style={styles.modalBranchMore}>
                      +{branchEarnings.length - 3} more branches
                    </Text>
                  )}
                </View>
              )}

              <View style={styles.amountInputContainer}>
                <Text style={styles.currencySymbol}>RM</Text>
                <TextInput
                  style={styles.amountInput}
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>

              <View style={styles.quickAmounts}>
                {[50, 100, 200, 500, 1000].map((amt) => (
                  <TouchableOpacity
                    key={amt}
                    style={[
                      styles.quickAmountButton,
                      amount === amt.toString() && styles.quickAmountButtonActive,
                    ]}
                    onPress={() => setAmount(amt.toString())}
                    disabled={amt > (merchant?.available_balance || 0)}
                  >
                    <Text style={[
                      styles.quickAmountText,
                      amount === amt.toString() && styles.quickAmountTextActive,
                      amt > (merchant?.available_balance || 0) && styles.quickAmountDisabled,
                    ]}>
                      RM {amt}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {(merchant?.available_balance || 0) >= 50 && (
                <TouchableOpacity
                  style={styles.withdrawAllButton}
                  onPress={() => setAmount(String(merchant?.available_balance || 0))}
                >
                  <Text style={styles.withdrawAllText}>Withdraw All ({formatCurrency(merchant?.available_balance || 0)})</Text>
                </TouchableOpacity>
              )}

              {/* Bank Account Selection */}
              <Text style={styles.selectLabel}>Withdraw to:</Text>
              {bankAccounts.length > 0 ? (
                <View style={styles.bankSelection}>
                  {bankAccounts.map((account) => (
                    <TouchableOpacity
                      key={account.id}
                      style={[
                        styles.bankSelectItem,
                        selectedBankAccount?.id === account.id && styles.bankSelectItemActive,
                      ]}
                      onPress={() => setSelectedBankAccount(account)}
                    >
                      <View style={[
                        styles.bankSelectRadio,
                        selectedBankAccount?.id === account.id && styles.bankSelectRadioActive,
                      ]}>
                        {selectedBankAccount?.id === account.id && (
                          <View style={styles.bankSelectRadioInner} />
                        )}
                      </View>
                      <View style={styles.bankSelectInfo}>
                        <Text style={styles.bankSelectName}>{account.bank_name}</Text>
                        <Text style={styles.bankSelectAccount}>
                          ****{account.account_number.slice(-4)} - {account.account_holder_name}
                        </Text>
                      </View>
                      {account.is_primary && (
                        <View style={styles.primaryBadgeSmall}>
                          <Text style={styles.primaryBadgeSmallText}>Primary</Text>
                        </View>
                      )}
                    </TouchableOpacity>
                  ))}
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.addBankPrompt}
                  onPress={() => {
                    setWithdrawModalVisible(false);
                    setTimeout(() => router.push('/merchant/bank-details'), 300);
                  }}
                >
                  <Ionicons name="add-circle" size={24} color={COLORS.secondary} />
                  <Text style={styles.addBankPromptText}>Add a bank account first</Text>
                </TouchableOpacity>
              )}

              {/* Fee Breakdown */}
              {amount && parseFloat(amount) >= 50 && (
                <View style={styles.feeBreakdown}>
                  <View style={styles.feeRow}>
                    <Text style={styles.feeLabel}>Withdrawal Amount</Text>
                    <Text style={styles.feeValue}>{formatCurrency(parseFloat(amount))}</Text>
                  </View>
                  <View style={styles.feeRow}>
                    <Text style={styles.feeLabel}>Processing Fee</Text>
                    <Text style={[styles.feeValue, { color: COLORS.error }]}>- RM 1.00</Text>
                  </View>
                  <View style={[styles.feeRow, styles.feeTotal]}>
                    <Text style={styles.feeTotalLabel}>You'll Receive</Text>
                    <Text style={styles.feeTotalValue}>
                      {formatCurrency(parseFloat(amount) - 1)}
                    </Text>
                  </View>
                </View>
              )}

              <View style={styles.infoBox}>
                <Ionicons name="information-circle" size={20} color={COLORS.info} />
                <Text style={styles.infoText}>
                  Withdrawals are processed within 1-3 business days after admin approval. A fee of RM 1.00 applies per withdrawal. Minimum: RM 50.00
                </Text>
              </View>

              <Button
                title="Submit Withdrawal Request"
                onPress={handleWithdraw}
                loading={loading}
                fullWidth
                disabled={!amount || parseFloat(amount) < 50 || !hasBankDetails}
              />

              <View style={{ height: 20 }} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Withdrawal Detail Modal */}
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
                <View style={styles.detailAmountDisplay}>
                  <Text style={styles.detailAmountLabel}>Amount</Text>
                  <Text style={styles.detailAmountValue}>
                    {formatCurrency(selectedWithdrawal.amount)}
                  </Text>
                  <View style={[
                    styles.detailStatusBadge,
                    { backgroundColor: getStatusColor(selectedWithdrawal.status) + '20' },
                  ]}>
                    <Ionicons
                      name={getStatusIcon(selectedWithdrawal.status)}
                      size={16}
                      color={getStatusColor(selectedWithdrawal.status)}
                    />
                    <Text style={[
                      styles.detailStatusText,
                      { color: getStatusColor(selectedWithdrawal.status) },
                    ]}>
                      {selectedWithdrawal.status.toUpperCase()}
                    </Text>
                  </View>
                </View>

                {/* Amount Breakdown */}
                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Amount Breakdown</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Gross Amount</Text>
                    <Text style={styles.detailValue}>{formatCurrency(selectedWithdrawal.amount)}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Processing Fee</Text>
                    <Text style={[styles.detailValue, { color: COLORS.error }]}>
                      - {formatCurrency(selectedWithdrawal.fee || 1)}
                    </Text>
                  </View>
                  <View style={[styles.detailRow, { borderBottomWidth: 0 }]}>
                    <Text style={[styles.detailLabel, { fontWeight: '600', color: COLORS.text }]}>Net Amount</Text>
                    <Text style={[styles.detailValue, { color: COLORS.success, fontWeight: '700' }]}>
                      {formatCurrency(selectedWithdrawal.net_amount || (Number(selectedWithdrawal.amount) - 1))}
                    </Text>
                  </View>
                </View>

                {/* Timeline */}
                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Timeline</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Requested</Text>
                    <Text style={styles.detailValue}>{formatDateTime(selectedWithdrawal.created_at)}</Text>
                  </View>
                  {selectedWithdrawal.processed_at && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Processed</Text>
                      <Text style={styles.detailValue}>{formatDateTime(selectedWithdrawal.processed_at)}</Text>
                    </View>
                  )}
                  {selectedWithdrawal.completed_at && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Completed</Text>
                      <Text style={styles.detailValue}>{formatDateTime(selectedWithdrawal.completed_at)}</Text>
                    </View>
                  )}
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Reference</Text>
                    <Text style={[styles.detailValue, { fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 12 }]}>
                      {selectedWithdrawal.reference_number || '-'}
                    </Text>
                  </View>
                </View>

                {/* Bank Details */}
                <View style={styles.detailSection}>
                  <Text style={styles.detailSectionTitle}>Bank Details</Text>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Bank</Text>
                    <Text style={styles.detailValue}>{selectedWithdrawal.bank_name}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Account</Text>
                    <Text style={styles.detailValue}>{selectedWithdrawal.bank_account_number}</Text>
                  </View>
                  <View style={styles.detailRow}>
                    <Text style={styles.detailLabel}>Name</Text>
                    <Text style={styles.detailValue}>{selectedWithdrawal.account_name}</Text>
                  </View>
                  {selectedWithdrawal.transaction_reference && (
                    <View style={styles.detailRow}>
                      <Text style={styles.detailLabel}>Bank Ref</Text>
                      <Text style={styles.detailValue}>{selectedWithdrawal.transaction_reference}</Text>
                    </View>
                  )}
                </View>

                {/* Admin Notes */}
                {selectedWithdrawal.admin_notes && (
                  <View style={styles.adminNotesBox}>
                    <View style={styles.adminNotesHeader}>
                      <Ionicons name="chatbubble" size={16} color={COLORS.info} />
                      <Text style={styles.adminNotesLabel}>Admin Notes</Text>
                    </View>
                    <Text style={styles.adminNotesText}>{selectedWithdrawal.admin_notes}</Text>
                  </View>
                )}

                {/* Cancel Button for pending withdrawals */}
                {selectedWithdrawal.status === 'pending' && (
                  <TouchableOpacity
                    style={styles.cancelButton}
                    onPress={() => handleCancelWithdrawal(selectedWithdrawal)}
                    disabled={cancellingId === selectedWithdrawal.id}
                  >
                    {cancellingId === selectedWithdrawal.id ? (
                      <ActivityIndicator color={COLORS.error} />
                    ) : (
                      <>
                        <Ionicons name="close-circle-outline" size={20} color={COLORS.error} />
                        <Text style={styles.cancelButtonText}>Cancel Withdrawal</Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}

                <View style={{ height: 20 }} />
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: SPACING.lg, paddingTop: 60, paddingBottom: SPACING.md,
  },
  title: { color: COLORS.text, fontSize: 28, fontWeight: '700' },
  headerButton: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: COLORS.secondary + '20', justifyContent: 'center', alignItems: 'center',
  },
  balanceCard: {
    marginHorizontal: SPACING.lg, backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.md,
  },
  balanceRow: { flexDirection: 'row', marginBottom: SPACING.lg },
  balanceItem: { flex: 1, alignItems: 'center' },
  balanceLabel: { color: COLORS.textSecondary, fontSize: 12, marginBottom: SPACING.xs },
  balanceAmount: { color: COLORS.secondary, fontSize: 24, fontWeight: '700' },
  balanceDivider: { width: 1, backgroundColor: COLORS.border },
  withdrawButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.secondary, paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md, gap: SPACING.sm,
  },
  withdrawButtonDisabled: { opacity: 0.4 },
  withdrawButtonText: { color: COLORS.primary, fontSize: 16, fontWeight: '700' },
  minBalanceNote: {
    color: COLORS.textMuted, fontSize: 11, textAlign: 'center', marginTop: SPACING.sm,
  },

  // Branch Earnings
  branchEarningsSection: {
    marginHorizontal: SPACING.lg, backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg, marginBottom: SPACING.md, overflow: 'hidden',
  },
  branchEarningsHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: SPACING.md,
  },
  branchEarningsHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  branchEarningsTitle: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  branchCountChip: {
    backgroundColor: COLORS.secondary + '20', paddingHorizontal: 6,
    paddingVertical: 1, borderRadius: 8,
  },
  branchCountChipText: { color: COLORS.secondary, fontSize: 11, fontWeight: '700' },
  branchEarningsHeaderRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  branchEarningsTotalLabel: { color: COLORS.textMuted, fontSize: 11 },
  branchEarningsTotalValue: { color: COLORS.success, fontSize: 14, fontWeight: '700' },
  branchEarningsList: {
    paddingHorizontal: SPACING.md, paddingBottom: SPACING.md,
    borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: SPACING.sm,
  },
  branchEarningItem: { marginBottom: SPACING.sm },
  branchEarningRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  branchEarningLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  branchEarningRank: {
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: COLORS.surface, justifyContent: 'center', alignItems: 'center',
    marginRight: SPACING.sm,
  },
  branchEarningRankText: { color: COLORS.textSecondary, fontSize: 11, fontWeight: '700' },
  branchEarningInfo: { flex: 1 },
  branchEarningName: { color: COLORS.text, fontSize: 13, fontWeight: '600' },
  branchEarningCount: { color: COLORS.textMuted, fontSize: 10 },
  branchEarningRight: { alignItems: 'flex-end' },
  branchEarningGross: { color: COLORS.textMuted, fontSize: 10 },
  branchEarningNet: { color: COLORS.success, fontSize: 13, fontWeight: '700' },
  branchEarningBarBg: { height: 3, backgroundColor: COLORS.surface, borderRadius: 2, overflow: 'hidden' },
  branchEarningBar: { height: 3, backgroundColor: COLORS.secondary, borderRadius: 2 },

  // Stats
  statsRow: {
    flexDirection: 'row', paddingHorizontal: SPACING.lg,
    gap: SPACING.sm, marginBottom: SPACING.md,
  },
  statCard: {
    flex: 1, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, borderLeftWidth: 3,
  },
  statValue: { fontSize: 16, fontWeight: '700' },
  statLabel: { color: COLORS.textSecondary, fontSize: 12, marginTop: 4 },
  statCount: { color: COLORS.textMuted, fontSize: 11, marginTop: 2 },
  bankQuickView: { paddingHorizontal: SPACING.lg, marginBottom: SPACING.md },
  bankQuickHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  bankQuickTitle: { color: COLORS.textSecondary, fontSize: 13, fontWeight: '500' },
  bankQuickManage: { color: COLORS.secondary, fontSize: 13, fontWeight: '600' },
  bankQuickCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md, padding: SPACING.md,
  },
  bankQuickInfo: { flex: 1 },
  bankQuickName: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  bankQuickAccount: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  primaryChip: {
    backgroundColor: COLORS.secondary + '30', paddingHorizontal: SPACING.sm,
    paddingVertical: 2, borderRadius: BORDER_RADIUS.sm,
  },
  primaryChipText: { color: COLORS.secondary, fontSize: 10, fontWeight: '600' },
  noBankCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.md,
    marginHorizontal: SPACING.lg, backgroundColor: COLORS.warning + '10',
    borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.warning + '30',
  },
  noBankInfo: { flex: 1 },
  noBankTitle: { color: COLORS.warning, fontSize: 14, fontWeight: '600' },
  noBankSubtitle: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  section: { paddingHorizontal: SPACING.lg, marginBottom: SPACING.lg },
  sectionTitle: { color: COLORS.text, fontSize: 18, fontWeight: '600', marginBottom: SPACING.md },
  filterRow: { marginBottom: SPACING.md },
  filterTab: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: COLORS.card, paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm, borderRadius: BORDER_RADIUS.full,
    marginRight: SPACING.sm,
  },
  filterTabActive: { backgroundColor: COLORS.secondary },
  filterTabText: { color: COLORS.textSecondary, fontSize: 13, fontWeight: '500' },
  filterTabTextActive: { color: COLORS.primary },
  filterBadge: {
    backgroundColor: COLORS.border, borderRadius: 10,
    minWidth: 20, height: 20, justifyContent: 'center', alignItems: 'center',
    paddingHorizontal: 6,
  },
  filterBadgeActive: { backgroundColor: COLORS.primary + '30' },
  filterBadgeText: { color: COLORS.textMuted, fontSize: 11, fontWeight: '600' },
  filterBadgeTextActive: { color: COLORS.primary },
  withdrawalCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.sm,
  },
  withdrawalHeader: { flexDirection: 'row', alignItems: 'center' },
  withdrawalIcon: {
    width: 44, height: 44, borderRadius: BORDER_RADIUS.md,
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md,
  },
  withdrawalInfo: { flex: 1 },
  withdrawalAmount: { color: COLORS.text, fontSize: 17, fontWeight: '700' },
  withdrawalDate: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  referenceNumber: { color: COLORS.textMuted, fontSize: 11, marginTop: 2 },
  statusBadge: { paddingHorizontal: SPACING.sm, paddingVertical: 4, borderRadius: BORDER_RADIUS.sm },
  statusText: { fontSize: 10, fontWeight: '600' },
  withdrawalBank: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.sm,
    padding: SPACING.sm, marginTop: SPACING.sm,
  },
  withdrawalBankText: { color: COLORS.textSecondary, fontSize: 12 },
  notesContainer: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 6,
    marginTop: SPACING.sm, paddingTop: SPACING.sm,
    borderTopWidth: 1, borderTopColor: COLORS.border,
  },
  notesText: { color: COLORS.textSecondary, fontSize: 13, flex: 1 },
  emptyState: { alignItems: 'center', paddingVertical: SPACING.xl * 2 },
  emptyText: { color: COLORS.text, fontSize: 16, fontWeight: '600', marginTop: SPACING.md },
  emptySubtext: { color: COLORS.textSecondary, fontSize: 14, marginTop: SPACING.xs },
  // Modal styles
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.8)', justifyContent: 'flex-end' },
  modal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl, borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg, paddingBottom: SPACING.xl + 20, maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  modalTitle: { color: COLORS.text, fontSize: 20, fontWeight: '700' },
  availableBalance: { alignItems: 'center', marginBottom: SPACING.md },
  availableBalanceLabel: { color: COLORS.textSecondary, fontSize: 14 },
  availableBalanceAmount: { color: COLORS.secondary, fontSize: 28, fontWeight: '700' },

  // Modal branch earnings
  modalBranchEarnings: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
  },
  modalBranchTitle: { color: COLORS.textSecondary, fontSize: 12, marginBottom: SPACING.sm },
  modalBranchRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: 4,
  },
  modalBranchLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  modalBranchName: { color: COLORS.text, fontSize: 13, fontWeight: '500' },
  modalBranchAmount: { color: COLORS.success, fontSize: 13, fontWeight: '600' },
  modalBranchMore: { color: COLORS.textMuted, fontSize: 11, marginTop: 4, textAlign: 'center' },

  amountInputContainer: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  currencySymbol: { color: COLORS.textSecondary, fontSize: 24, marginRight: SPACING.sm },
  amountInput: {
    color: COLORS.text, fontSize: 48, fontWeight: '700',
    minWidth: 150, textAlign: 'center',
  },
  quickAmounts: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  quickAmountButton: {
    width: '18%', paddingVertical: SPACING.sm,
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md, alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  quickAmountButtonActive: {
    backgroundColor: COLORS.secondary + '30', borderWidth: 1, borderColor: COLORS.secondary,
  },
  quickAmountText: { color: COLORS.textSecondary, fontSize: 12, fontWeight: '500' },
  quickAmountTextActive: { color: COLORS.secondary },
  quickAmountDisabled: { color: COLORS.textMuted },
  withdrawAllButton: {
    alignItems: 'center', paddingVertical: SPACING.sm, marginBottom: SPACING.md,
  },
  withdrawAllText: { color: COLORS.secondary, fontSize: 13, fontWeight: '600' },
  selectLabel: { color: COLORS.textSecondary, fontSize: 14, marginBottom: SPACING.sm },
  bankSelection: { marginBottom: SPACING.md },
  bankSelectItem: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.sm,
    borderWidth: 1, borderColor: 'transparent',
  },
  bankSelectItemActive: { borderColor: COLORS.secondary, backgroundColor: COLORS.secondary + '10' },
  bankSelectRadio: {
    width: 20, height: 20, borderRadius: 10, borderWidth: 2,
    borderColor: COLORS.textSecondary, marginRight: SPACING.md,
    justifyContent: 'center', alignItems: 'center',
  },
  bankSelectRadioActive: { borderColor: COLORS.secondary },
  bankSelectRadioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: COLORS.secondary },
  bankSelectInfo: { flex: 1 },
  bankSelectName: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  bankSelectAccount: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  primaryBadgeSmall: {
    backgroundColor: COLORS.secondary + '30', paddingHorizontal: SPACING.xs,
    paddingVertical: 2, borderRadius: BORDER_RADIUS.sm,
  },
  primaryBadgeSmallText: { color: COLORS.secondary, fontSize: 9, fontWeight: '600' },
  addBankPrompt: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.lg, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.secondary + '50', borderStyle: 'dashed',
  },
  addBankPromptText: { color: COLORS.secondary, fontSize: 14, fontWeight: '500' },
  feeBreakdown: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
  },
  feeRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    paddingVertical: SPACING.xs,
  },
  feeLabel: { color: COLORS.textSecondary, fontSize: 14 },
  feeValue: { color: COLORS.text, fontSize: 14, fontWeight: '500' },
  feeTotal: {
    borderTopWidth: 1, borderTopColor: COLORS.border,
    marginTop: SPACING.xs, paddingTop: SPACING.sm,
  },
  feeTotalLabel: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  feeTotalValue: { color: COLORS.success, fontSize: 16, fontWeight: '700' },
  infoBox: {
    flexDirection: 'row', backgroundColor: COLORS.info + '15',
    padding: SPACING.md, borderRadius: BORDER_RADIUS.md, marginBottom: SPACING.lg,
  },
  infoText: { color: COLORS.textSecondary, fontSize: 12, flex: 1, marginLeft: SPACING.sm, lineHeight: 18 },
  // Detail modal
  detailAmountDisplay: { alignItems: 'center', paddingVertical: SPACING.lg, marginBottom: SPACING.md },
  detailAmountLabel: { color: COLORS.textSecondary, fontSize: 14 },
  detailAmountValue: { color: COLORS.secondary, fontSize: 36, fontWeight: '700', marginVertical: SPACING.sm },
  detailStatusBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, borderRadius: BORDER_RADIUS.sm,
  },
  detailStatusText: { fontSize: 12, fontWeight: '600' },
  detailSection: { marginBottom: SPACING.lg },
  detailSectionTitle: { color: COLORS.secondary, fontSize: 14, fontWeight: '600', marginBottom: SPACING.sm },
  detailRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    paddingVertical: SPACING.xs, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  detailLabel: { color: COLORS.textSecondary, fontSize: 14 },
  detailValue: { color: COLORS.text, fontSize: 14, fontWeight: '500', maxWidth: '60%', textAlign: 'right' },
  adminNotesBox: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.md,
  },
  adminNotesHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: SPACING.xs },
  adminNotesLabel: { color: COLORS.info, fontSize: 13, fontWeight: '600' },
  adminNotesText: { color: COLORS.text, fontSize: 14, lineHeight: 20 },
  cancelButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACING.sm,
    backgroundColor: COLORS.error + '15', borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, borderWidth: 1, borderColor: COLORS.error + '30',
  },
  cancelButtonText: { color: COLORS.error, fontSize: 15, fontWeight: '600' },
});
