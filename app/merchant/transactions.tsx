import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDate } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import BranchSelector from '../components/BranchSelector';

interface MerchantTransaction {
  id: string;
  user_id: string;
  branch_id?: string;
  amount: number;
  platform_commission: number;
  referral_commission: number;
  merchant_amount: number;
  transaction_type: string;
  status: string;
  reference_number: string;
  description?: string;
  metadata?: any;
  created_at: string;
  users?: { full_name: string; mobile_number: string };
  branches?: { branch_name: string };
}

interface BranchSummary {
  branch_id: string;
  branch_name: string;
  gross: number;
  net: number;
  commPool: number;
  platformFee: number;
  count: number;
}

export default function MerchantTransactionsScreen() {
  const { merchant, branches } = useAppStore();
  const [transactions, setTransactions] = useState<MerchantTransaction[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'today' | 'week' | 'month'>('all');
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [expandedTx, setExpandedTx] = useState<string | null>(null);
  const [branchSummaries, setBranchSummaries] = useState<BranchSummary[]>([]);

  const fetchTransactions = async () => {
    if (!merchant) return;

    let query = supabase
      .from('transactions')
      .select('*, users(full_name, mobile_number), branches(branch_name)')
      .eq('merchant_id', merchant.id)
      .eq('transaction_type', 'payment')
      .order('created_at', { ascending: false });

    // Apply branch filter
    if (selectedBranchId) {
      query = query.eq('branch_id', selectedBranchId);
    }

    const now = new Date();
    if (filter === 'today') {
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      query = query.gte('created_at', today.toISOString());
    } else if (filter === 'week') {
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      query = query.gte('created_at', weekAgo.toISOString());
    } else if (filter === 'month') {
      const monthAgo = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());
      query = query.gte('created_at', monthAgo.toISOString());
    }

    const { data } = await query;
    if (data) {
      setTransactions(data);
      // Calculate branch summaries from fetched data
      calculateBranchSummaries(data);
    }
    setLoading(false);
  };

  const calculateBranchSummaries = (txs: MerchantTransaction[]) => {
    const branchMap: Record<string, BranchSummary> = {};
    
    for (const tx of txs) {
      const bid = tx.branch_id || 'unknown';
      const bName = tx.branches?.branch_name || 'Unknown Branch';
      
      if (!branchMap[bid]) {
        branchMap[bid] = {
          branch_id: bid,
          branch_name: bName,
          gross: 0,
          net: 0,
          commPool: 0,
          platformFee: 0,
          count: 0,
        };
      }
      
      const amt = Number(tx.amount || 0);
      const pComm = Number(tx.platform_commission || 0);
      const mAmt = Number(tx.merchant_amount || 0);
      let commPool = 0;
      try {
        const meta = typeof tx.metadata === 'string' ? JSON.parse(tx.metadata) : tx.metadata;
        commPool = meta?.commission_pool !== undefined ? Number(meta.commission_pool) : amt - mAmt - pComm;
      } catch {
        commPool = amt - mAmt - pComm;
      }
      
      branchMap[bid].gross += amt;
      branchMap[bid].net += mAmt;
      branchMap[bid].commPool += commPool;
      branchMap[bid].platformFee += pComm;
      branchMap[bid].count += 1;
    }
    
    const summaries = Object.values(branchMap).sort((a, b) => b.gross - a.gross);
    setBranchSummaries(summaries);
  };

  useEffect(() => {
    const timer = setTimeout(() => { fetchTransactions(); }, 1000);
    return () => clearTimeout(timer);
  }, [merchant?.id, filter, selectedBranchId]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchTransactions();
    setRefreshing(false);
  };

  // Compute summary stats
  const totalGross = transactions.reduce((sum, tx) => sum + Number(tx.amount || 0), 0);
  const totalPlatformFee = transactions.reduce((sum, tx) => sum + Number(tx.platform_commission || 0), 0);
  const totalNet = transactions.reduce((sum, tx) => sum + Number(tx.merchant_amount || 0), 0);
  
  let totalCommPool = 0;
  for (const tx of transactions) {
    try {
      const meta = typeof tx.metadata === 'string' ? JSON.parse(tx.metadata) : tx.metadata;
      if (meta?.commission_pool) {
        totalCommPool += Number(meta.commission_pool);
      } else {
        totalCommPool += Number(tx.amount || 0) - Number(tx.merchant_amount || 0) - Number(tx.platform_commission || 0);
      }
    } catch {
      totalCommPool += Number(tx.amount || 0) - Number(tx.merchant_amount || 0) - Number(tx.platform_commission || 0);
    }
  }

  const parseMeta = (tx: MerchantTransaction) => {
    try {
      return typeof tx.metadata === 'string' ? JSON.parse(tx.metadata) : (tx.metadata || {});
    } catch { return {}; }
  };

  const toggleExpand = (id: string) => {
    setExpandedTx(expandedTx === id ? null : id);
  };

  const selectedBranch = branches.find(b => b.id === selectedBranchId);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      <View style={styles.header}>
        <Text style={styles.title}>Sales History</Text>
        {selectedBranchId && (
          <TouchableOpacity
            style={styles.clearBranchButton}
            onPress={() => setSelectedBranchId(null)}
          >
            <Text style={styles.clearBranchText}>All Branches</Text>
            <Ionicons name="close-circle" size={16} color={COLORS.secondary} />
          </TouchableOpacity>
        )}
      </View>

      {/* Branch Selector - Compact chips */}
      <BranchSelector
        branches={branches}
        selectedBranchId={selectedBranchId}
        onSelectBranch={setSelectedBranchId}
        compact
      />

      {/* Summary Card - 4 columns */}
      <View style={styles.summaryCard}>
        {selectedBranchId && selectedBranch && (
          <View style={styles.summaryBranchLabel}>
            <Ionicons name="storefront" size={14} color={COLORS.secondary} />
            <Text style={styles.summaryBranchText}>{selectedBranch.branch_name}</Text>
          </View>
        )}
        <View style={styles.summaryRow}>
          <View style={styles.summaryItem}>
            <Text style={styles.summaryLabel}>Gross Sales</Text>
            <Text style={styles.summaryValue}>{formatCurrency(totalGross)}</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItem}>
            <Text style={styles.summaryLabel}>Comm. Pool</Text>
            <Text style={[styles.summaryValue, { color: COLORS.warning }]}>-{formatCurrency(totalCommPool)}</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItem}>
            <Text style={styles.summaryLabel}>Platform Fee</Text>
            <Text style={[styles.summaryValue, { color: COLORS.error }]}>-{formatCurrency(totalPlatformFee)}</Text>
          </View>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryItem}>
            <Text style={styles.summaryLabel}>Net Amount</Text>
            <Text style={[styles.summaryValue, { color: COLORS.success }]}>{formatCurrency(totalNet)}</Text>
          </View>
        </View>
      </View>

      {/* Branch Summary Cards (when viewing all branches) */}
      {!selectedBranchId && branchSummaries.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.branchSummaryScroll}
          contentContainerStyle={styles.branchSummaryContainer}
        >
          {branchSummaries.map((bs) => (
            <TouchableOpacity
              key={bs.branch_id}
              style={styles.branchSummaryCard}
              onPress={() => setSelectedBranchId(bs.branch_id)}
              activeOpacity={0.7}
            >
              <View style={styles.branchSummaryHeader}>
                <Ionicons name="storefront" size={16} color={COLORS.secondary} />
                <Text style={styles.branchSummaryName} numberOfLines={1}>{bs.branch_name}</Text>
              </View>
              <Text style={styles.branchSummaryGross}>{formatCurrency(bs.gross)}</Text>
              <View style={styles.branchSummaryRow}>
                <Text style={styles.branchSummaryLabel}>{bs.count} sales</Text>
                <Text style={[styles.branchSummaryLabel, { color: COLORS.success }]}>
                  Net: {formatCurrency(bs.net)}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      {/* Time Filters */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll} contentContainerStyle={styles.filterContainer}>
        {[
          { key: 'all', label: 'All Time' },
          { key: 'today', label: 'Today' },
          { key: 'week', label: 'This Week' },
          { key: 'month', label: 'This Month' },
        ].map((item) => (
          <TouchableOpacity
            key={item.key}
            style={[styles.filterChip, filter === item.key && styles.filterChipActive]}
            onPress={() => setFilter(item.key as any)}
          >
            <Text style={[styles.filterChipText, filter === item.key && styles.filterChipTextActive]}>{item.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {/* Transactions List */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.secondary} />}
        style={styles.transactionsList}
      >
        <Text style={styles.transactionsCount}>
          {transactions.length} transaction{transactions.length !== 1 ? 's' : ''}
          {selectedBranchId && selectedBranch ? ` at ${selectedBranch.branch_name}` : ''}
        </Text>

        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={COLORS.secondary} />
          </View>
        ) : transactions.length > 0 ? (
          transactions.map((tx) => {
            const meta = parseMeta(tx);
            const isExpanded = expandedTx === tx.id;
            const commPool = meta.commission_pool || (Number(tx.amount) - Number(tx.merchant_amount) - Number(tx.platform_commission));
            const selfCashback = meta.self_cashback || 0;
            const tierDistributions = meta.tier_distributions || [];
            const unclaimedAmount = meta.unclaimed_amount || 0;
            const branchCommRate = meta.branch_commission_rate;
            const platformFeeRate = meta.platform_fee_rate;

            return (
              <TouchableOpacity key={tx.id} style={styles.transactionCard} onPress={() => toggleExpand(tx.id)} activeOpacity={0.7}>
                <View style={styles.transactionHeader}>
                  <View style={styles.transactionIcon}>
                    <Ionicons name="cart" size={20} color={COLORS.success} />
                  </View>
                  <View style={styles.transactionInfo}>
                    <Text style={styles.customerName}>{tx.users?.full_name || 'Customer'}</Text>
                    <View style={styles.branchTag}>
                      <Ionicons name="storefront" size={10} color={COLORS.secondary} />
                      <Text style={styles.branchName}>{tx.branches?.branch_name || 'Branch'}</Text>
                    </View>
                  </View>
                  <View style={styles.transactionAmounts}>
                    <Text style={styles.grossAmount}>{formatCurrency(tx.amount)}</Text>
                    <Text style={styles.netAmountLabel}>Net: {formatCurrency(tx.merchant_amount)}</Text>
                  </View>
                </View>

                {/* Basic details always visible */}
                <View style={styles.transactionDetails}>
                  <View style={styles.detailItem}>
                    <Text style={styles.detailLabel}>Reference</Text>
                    <Text style={styles.detailValue}>{tx.reference_number}</Text>
                  </View>
                  <View style={styles.detailItem}>
                    <Text style={styles.detailLabel}>Commission Pool</Text>
                    <Text style={[styles.detailValue, { color: COLORS.warning }]}>-{formatCurrency(commPool)}</Text>
                  </View>
                  <View style={styles.detailItem}>
                    <Text style={styles.detailLabel}>Platform Fee</Text>
                    <Text style={[styles.detailValue, { color: COLORS.error }]}>-{formatCurrency(tx.platform_commission)}</Text>
                  </View>
                  <View style={styles.detailItem}>
                    <Text style={styles.detailLabel}>Date</Text>
                    <Text style={styles.detailValue}>{formatDate(tx.created_at)}</Text>
                  </View>
                </View>

                {/* Expanded commission breakdown */}
                {isExpanded && (
                  <View style={styles.expandedSection}>
                    <Text style={styles.expandedTitle}>Commission Breakdown</Text>
                    
                    {branchCommRate !== undefined && (
                      <View style={styles.rateRow}>
                        <Text style={styles.rateLabel}>Branch Commission Rate</Text>
                        <Text style={styles.rateValue}>{branchCommRate}%</Text>
                      </View>
                    )}
                    {platformFeeRate !== undefined && (
                      <View style={styles.rateRow}>
                        <Text style={styles.rateLabel}>Platform Fee Rate</Text>
                        <Text style={styles.rateValue}>{platformFeeRate}%</Text>
                      </View>
                    )}

                    <View style={styles.tierSection}>
                      <Text style={styles.tierSectionTitle}>Cashback Distribution</Text>
                      {tierDistributions.length > 0 ? (
                        tierDistributions.map((tier: any, idx: number) => (
                          <View key={idx} style={styles.tierRow}>
                            <View style={[styles.tierBadge, { backgroundColor: tier.level === 0 ? COLORS.secondary + '20' : COLORS.info + '20' }]}>
                              <Text style={[styles.tierBadgeText, { color: tier.level === 0 ? COLORS.secondary : COLORS.info }]}>
                                {tier.level === 0 ? 'Self' : `T${tier.level}`}
                              </Text>
                            </View>
                            <View style={styles.tierInfo}>
                              <Text style={styles.tierName}>{tier.earner_name || 'Member'}</Text>
                              <Text style={styles.tierPct}>{tier.percentage}% of pool</Text>
                            </View>
                            <Text style={styles.tierAmount}>{formatCurrency(tier.amount)}</Text>
                          </View>
                        ))
                      ) : (
                        <Text style={styles.noTierData}>No tier data available for this transaction</Text>
                      )}
                      
                      {unclaimedAmount > 0 && (
                        <View style={styles.tierRow}>
                          <View style={[styles.tierBadge, { backgroundColor: COLORS.textMuted + '20' }]}>
                            <Text style={[styles.tierBadgeText, { color: COLORS.textMuted }]}>--</Text>
                          </View>
                          <View style={styles.tierInfo}>
                            <Text style={styles.tierName}>Unclaimed (to platform)</Text>
                            <Text style={styles.tierPct}>Empty tiers</Text>
                          </View>
                          <Text style={styles.tierAmount}>{formatCurrency(unclaimedAmount)}</Text>
                        </View>
                      )}
                    </View>

                    {/* Financial Summary */}
                    <View style={styles.financialSummary}>
                      <View style={styles.financialRow}>
                        <Text style={styles.financialLabel}>Gross Payment</Text>
                        <Text style={styles.financialValue}>{formatCurrency(tx.amount)}</Text>
                      </View>
                      <View style={styles.financialRow}>
                        <Text style={styles.financialLabel}>Commission Pool</Text>
                        <Text style={[styles.financialValue, { color: COLORS.warning }]}>-{formatCurrency(commPool)}</Text>
                      </View>
                      <View style={styles.financialRow}>
                        <Text style={styles.financialLabel}>Platform Fee</Text>
                        <Text style={[styles.financialValue, { color: COLORS.error }]}>-{formatCurrency(tx.platform_commission)}</Text>
                      </View>
                      <View style={[styles.financialRow, styles.financialRowTotal]}>
                        <Text style={styles.financialTotalLabel}>Net to Merchant</Text>
                        <Text style={[styles.financialTotalValue, { color: COLORS.success }]}>{formatCurrency(tx.merchant_amount)}</Text>
                      </View>
                    </View>
                  </View>
                )}

                <View style={styles.cardFooter}>
                  <View style={[styles.statusBadge2, tx.status === 'completed' && styles.statusCompleted]}>
                    <Text style={styles.statusText2}>{tx.status.toUpperCase()}</Text>
                  </View>
                  <View style={styles.expandHint}>
                    <Text style={styles.expandHintText}>{isExpanded ? 'Tap to collapse' : 'Tap for details'}</Text>
                    <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={16} color={COLORS.textMuted} />
                  </View>
                </View>
              </TouchableOpacity>
            );
          })
        ) : (
          <View style={styles.emptyState}>
            <Ionicons name="receipt" size={64} color={COLORS.textMuted} />
            <Text style={styles.emptyText}>No transactions found</Text>
            <Text style={styles.emptySubtext}>
              {selectedBranchId
                ? `No transactions found for ${selectedBranch?.branch_name || 'this branch'}`
                : 'Transactions will appear here when customers make purchases'}
            </Text>
          </View>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>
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
  clearBranchButton: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: COLORS.secondary + '20', paddingHorizontal: SPACING.sm,
    paddingVertical: 4, borderRadius: BORDER_RADIUS.full,
  },
  clearBranchText: { color: COLORS.secondary, fontSize: 12, fontWeight: '600' },
  loadingContainer: { paddingVertical: SPACING.xl, alignItems: 'center' },
  
  // Summary
  summaryCard: { marginHorizontal: SPACING.lg, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.md, marginBottom: SPACING.md },
  summaryBranchLabel: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    marginBottom: SPACING.sm, paddingBottom: SPACING.sm,
    borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  summaryBranchText: { color: COLORS.secondary, fontSize: 13, fontWeight: '600' },
  summaryRow: { flexDirection: 'row', alignItems: 'center' },
  summaryItem: { flex: 1, alignItems: 'center' },
  summaryLabel: { color: COLORS.textSecondary, fontSize: 10, marginBottom: 2 },
  summaryValue: { color: COLORS.text, fontSize: 12, fontWeight: '700' },
  summaryDivider: { width: 1, height: 30, backgroundColor: COLORS.border },

  // Branch Summary Cards
  branchSummaryScroll: { maxHeight: 100, marginBottom: SPACING.sm },
  branchSummaryContainer: { paddingHorizontal: SPACING.lg, gap: SPACING.sm },
  branchSummaryCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, width: 160, borderWidth: 1, borderColor: COLORS.border,
  },
  branchSummaryHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  branchSummaryName: { color: COLORS.text, fontSize: 13, fontWeight: '600', flex: 1 },
  branchSummaryGross: { color: COLORS.secondary, fontSize: 16, fontWeight: '700', marginBottom: 4 },
  branchSummaryRow: { flexDirection: 'row', justifyContent: 'space-between' },
  branchSummaryLabel: { color: COLORS.textMuted, fontSize: 10 },

  // Filters
  filterScroll: { maxHeight: 50 },
  filterContainer: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.md },
  filterChip: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.full, marginRight: SPACING.sm },
  filterChipActive: { backgroundColor: COLORS.secondary },
  filterChipText: { color: COLORS.textSecondary, fontSize: 14 },
  filterChipTextActive: { color: COLORS.primary, fontWeight: '600' },
  
  // Transactions
  transactionsList: { flex: 1, paddingHorizontal: SPACING.lg },
  transactionsCount: { color: COLORS.textSecondary, fontSize: 14, marginBottom: SPACING.md },
  transactionCard: { backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.md, marginBottom: SPACING.md },
  transactionHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.md },
  transactionIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.success + '20', justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md },
  transactionInfo: { flex: 1 },
  customerName: { color: COLORS.text, fontSize: 16, fontWeight: '600' },
  branchTag: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: COLORS.secondary + '10', paddingHorizontal: 6,
    paddingVertical: 2, borderRadius: BORDER_RADIUS.sm,
    alignSelf: 'flex-start', marginTop: 3,
  },
  branchName: { color: COLORS.secondary, fontSize: 11, fontWeight: '500' },
  transactionAmounts: { alignItems: 'flex-end' },
  grossAmount: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  netAmountLabel: { color: COLORS.success, fontSize: 12, marginTop: 2 },
  transactionDetails: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, padding: SPACING.sm, marginBottom: SPACING.sm },
  detailItem: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  detailLabel: { color: COLORS.textSecondary, fontSize: 12 },
  detailValue: { color: COLORS.text, fontSize: 12, fontWeight: '500' },
  
  // Expanded section
  expandedSection: { marginTop: SPACING.sm, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: SPACING.md },
  expandedTitle: { color: COLORS.text, fontSize: 15, fontWeight: '600', marginBottom: SPACING.sm },
  rateRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  rateLabel: { color: COLORS.textSecondary, fontSize: 12 },
  rateValue: { color: COLORS.text, fontSize: 12, fontWeight: '600' },
  tierSection: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, padding: SPACING.sm, marginTop: SPACING.sm },
  tierSectionTitle: { color: COLORS.text, fontSize: 13, fontWeight: '600', marginBottom: SPACING.sm },
  tierRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  tierBadge: { width: 36, height: 24, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginRight: SPACING.sm },
  tierBadgeText: { fontSize: 10, fontWeight: '700' },
  tierInfo: { flex: 1 },
  tierName: { color: COLORS.text, fontSize: 12, fontWeight: '500' },
  tierPct: { color: COLORS.textMuted, fontSize: 10 },
  tierAmount: { color: COLORS.success, fontSize: 12, fontWeight: '600' },
  noTierData: { color: COLORS.textMuted, fontSize: 12, fontStyle: 'italic', paddingVertical: SPACING.sm },
  
  financialSummary: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, padding: SPACING.sm, marginTop: SPACING.sm },
  financialRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  financialLabel: { color: COLORS.textSecondary, fontSize: 13 },
  financialValue: { color: COLORS.text, fontSize: 13, fontWeight: '500' },
  financialRowTotal: { borderTopWidth: 1, borderTopColor: COLORS.border, marginTop: SPACING.xs, paddingTop: SPACING.sm },
  financialTotalLabel: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  financialTotalValue: { fontSize: 15, fontWeight: '700' },

  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: SPACING.xs },
  statusBadge2: { paddingHorizontal: SPACING.sm, paddingVertical: 4, borderRadius: BORDER_RADIUS.sm, backgroundColor: COLORS.warning + '20' },
  statusCompleted: { backgroundColor: COLORS.success + '20' },
  statusText2: { color: COLORS.success, fontSize: 10, fontWeight: '600' },
  expandHint: { flexDirection: 'row', alignItems: 'center' },
  expandHintText: { color: COLORS.textMuted, fontSize: 11, marginRight: 4 },
  
  emptyState: { alignItems: 'center', paddingVertical: SPACING.xl },
  emptyText: { color: COLORS.text, fontSize: 18, fontWeight: '600', marginTop: SPACING.md },
  emptySubtext: { color: COLORS.textSecondary, fontSize: 14, marginTop: SPACING.xs, textAlign: 'center', paddingHorizontal: SPACING.lg },
});
