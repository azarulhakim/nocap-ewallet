import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  StatusBar,
  Dimensions,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';

const { width } = Dimensions.get('window');

interface PlatformStats {
  totalVolume: number;
  totalTransactions: number;
  platformEarnings: number;
  referralCommissions: number;
  averageTransactionValue: number;
  successRate: number;
}

interface MerchantPerformance {
  id: string;
  business_name: string;
  total_sales: number;
  transaction_count: number;
  average_sale: number;
  commission_paid: number;
}

interface UserGrowth {
  total_members: number;
  total_merchants: number;
  new_members_today: number;
  new_members_week: number;
  new_members_month: number;
  active_users_today: number;
}

interface TransactionBreakdown {
  payments: number;
  transfers: number;
  topups: number;
  withdrawals: number;
}

interface DailyStats {
  date: string;
  volume: number;
  transactions: number;
  earnings: number;
}

type TimeRange = 'today' | 'week' | 'month' | 'all';

export default function AdminReportsScreen() {
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [timeRange, setTimeRange] = useState<TimeRange>('month');
  
  const [platformStats, setPlatformStats] = useState<PlatformStats>({
    totalVolume: 0,
    totalTransactions: 0,
    platformEarnings: 0,
    referralCommissions: 0,
    averageTransactionValue: 0,
    successRate: 0,
  });
  
  const [merchantPerformance, setMerchantPerformance] = useState<MerchantPerformance[]>([]);
  const [userGrowth, setUserGrowth] = useState<UserGrowth>({
    total_members: 0,
    total_merchants: 0,
    new_members_today: 0,
    new_members_week: 0,
    new_members_month: 0,
    active_users_today: 0,
  });
  const [transactionBreakdown, setTransactionBreakdown] = useState<TransactionBreakdown>({
    payments: 0,
    transfers: 0,
    topups: 0,
    withdrawals: 0,
  });
  const [dailyStats, setDailyStats] = useState<DailyStats[]>([]);

  const getDateRange = useCallback((range: TimeRange) => {
    const now = new Date();
    let startDate: Date;
    
    switch (range) {
      case 'today':
        startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        break;
      case 'week':
        startDate = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        break;
      case 'month':
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
      case 'all':
      default:
        startDate = new Date(2020, 0, 1);
        break;
    }
    
    return { startDate: startDate.toISOString(), endDate: now.toISOString() };
  }, []);

  const fetchPlatformStats = useCallback(async () => {
    const { startDate, endDate } = getDateRange(timeRange);
    
    try {
      // Get all transactions in range
      const { data: transactions } = await supabase
        .from('transactions')
        .select('*')
        .gte('created_at', startDate)
        .lte('created_at', endDate);
      
      if (transactions) {
        const completedPayments = transactions.filter(t => t.transaction_type === 'payment' && t.status === 'completed');
        const allPayments = transactions.filter(t => t.transaction_type === 'payment');
        
        const totalVolume = completedPayments.reduce((sum, t) => sum + (t.amount || 0), 0);
        const platformEarnings = completedPayments.reduce((sum, t) => sum + (t.platform_commission || 0), 0);
        const referralCommissions = completedPayments.reduce((sum, t) => sum + (t.referral_commission || 0), 0);
        
        setPlatformStats({
          totalVolume,
          totalTransactions: completedPayments.length,
          platformEarnings,
          referralCommissions,
          averageTransactionValue: completedPayments.length > 0 ? totalVolume / completedPayments.length : 0,
          successRate: allPayments.length > 0 ? (completedPayments.length / allPayments.length) * 100 : 0,
        });
        
        // Transaction breakdown
        const payments = transactions.filter(t => t.transaction_type === 'payment' && t.status === 'completed').length;
        const transfers = transactions.filter(t => t.transaction_type === 'transfer' && t.status === 'completed').length;
        const topups = transactions.filter(t => t.transaction_type === 'topup' && t.status === 'completed').length;
        
        // Get withdrawals count
        const { count: withdrawalsCount } = await supabase
          .from('withdrawal_requests')
          .select('*', { count: 'exact', head: true })
          .eq('status', 'completed')
          .gte('created_at', startDate)
          .lte('created_at', endDate);
        
        setTransactionBreakdown({
          payments,
          transfers,
          topups,
          withdrawals: withdrawalsCount || 0,
        });
      }
    } catch (error) {
      console.error('Error fetching platform stats:', error);
    }
  }, [timeRange, getDateRange]);

  const fetchMerchantPerformance = useCallback(async () => {
    const { startDate, endDate } = getDateRange(timeRange);
    
    try {
      // Get all merchants
      const { data: merchants } = await supabase
        .from('merchants')
        .select('id, business_name, user_id')
        .eq('status', 'approved');
      
      if (!merchants) return;
      
      // Get transactions for each merchant
      const merchantStats: MerchantPerformance[] = [];
      
      for (const merchant of merchants) {
        const { data: transactions } = await supabase
          .from('transactions')
          .select('amount, platform_commission')
          .eq('merchant_id', merchant.id)
          .eq('transaction_type', 'payment')
          .eq('status', 'completed')
          .gte('created_at', startDate)
          .lte('created_at', endDate);
        
        if (transactions && transactions.length > 0) {
          const totalSales = transactions.reduce((sum, t) => sum + (t.amount || 0), 0);
          const commissionPaid = transactions.reduce((sum, t) => sum + (t.platform_commission || 0), 0);
          
          merchantStats.push({
            id: merchant.id,
            business_name: merchant.business_name,
            total_sales: totalSales,
            transaction_count: transactions.length,
            average_sale: totalSales / transactions.length,
            commission_paid: commissionPaid,
          });
        }
      }
      
      // Sort by total sales descending
      merchantStats.sort((a, b) => b.total_sales - a.total_sales);
      setMerchantPerformance(merchantStats.slice(0, 10)); // Top 10
    } catch (error) {
      console.error('Error fetching merchant performance:', error);
    }
  }, [timeRange, getDateRange]);

  const fetchUserGrowth = useCallback(async () => {
    try {
      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      
      // Total members
      const { count: totalMembers } = await supabase
        .from('users')
        .select('*', { count: 'exact', head: true })
        .eq('role', 'member');
      
      // Total merchants
      const { count: totalMerchants } = await supabase
        .from('merchants')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'approved');
      
      // New members today
      const { count: newMembersToday } = await supabase
        .from('users')
        .select('*', { count: 'exact', head: true })
        .eq('role', 'member')
        .gte('created_at', todayStart);
      
      // New members this week
      const { count: newMembersWeek } = await supabase
        .from('users')
        .select('*', { count: 'exact', head: true })
        .eq('role', 'member')
        .gte('created_at', weekAgo);
      
      // New members this month
      const { count: newMembersMonth } = await supabase
        .from('users')
        .select('*', { count: 'exact', head: true })
        .eq('role', 'member')
        .gte('created_at', monthStart);
      
      // Active users today (users with transactions today)
      const { data: activeTransactions } = await supabase
        .from('transactions')
        .select('user_id')
        .gte('created_at', todayStart);
      
      const uniqueActiveUsers = new Set(activeTransactions?.map(t => t.user_id) || []);
      
      setUserGrowth({
        total_members: totalMembers || 0,
        total_merchants: totalMerchants || 0,
        new_members_today: newMembersToday || 0,
        new_members_week: newMembersWeek || 0,
        new_members_month: newMembersMonth || 0,
        active_users_today: uniqueActiveUsers.size,
      });
    } catch (error) {
      console.error('Error fetching user growth:', error);
    }
  }, []);

  const fetchDailyStats = useCallback(async () => {
    try {
      const days = timeRange === 'today' ? 1 : timeRange === 'week' ? 7 : 30;
      const stats: DailyStats[] = [];
      
      for (let i = 0; i < days; i++) {
        const date = new Date();
        date.setDate(date.getDate() - i);
        const dayStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).toISOString();
        const dayEnd = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).toISOString();
        
        const { data: transactions } = await supabase
          .from('transactions')
          .select('amount, platform_commission')
          .eq('transaction_type', 'payment')
          .eq('status', 'completed')
          .gte('created_at', dayStart)
          .lt('created_at', dayEnd);
        
        const volume = transactions?.reduce((sum, t) => sum + (t.amount || 0), 0) || 0;
        const earnings = transactions?.reduce((sum, t) => sum + (t.platform_commission || 0), 0) || 0;
        
        stats.push({
          date: date.toISOString().split('T')[0],
          volume,
          transactions: transactions?.length || 0,
          earnings,
        });
      }
      
      setDailyStats(stats.reverse());
    } catch (error) {
      console.error('Error fetching daily stats:', error);
    }
  }, [timeRange]);

  const fetchAllData = useCallback(async () => {
    setLoading(true);
    await Promise.all([
      fetchPlatformStats(),
      fetchMerchantPerformance(),
      fetchUserGrowth(),
      fetchDailyStats(),
    ]);
    setLoading(false);
  }, [fetchPlatformStats, fetchMerchantPerformance, fetchUserGrowth, fetchDailyStats]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchAllData();
    setRefreshing(false);
  };

  const renderTimeRangeSelector = () => (
    <View style={styles.timeRangeContainer}>
      {(['today', 'week', 'month', 'all'] as TimeRange[]).map((range) => (
        <TouchableOpacity
          key={range}
          style={[styles.timeRangeButton, timeRange === range && styles.timeRangeButtonActive]}
          onPress={() => setTimeRange(range)}
        >
          <Text style={[styles.timeRangeText, timeRange === range && styles.timeRangeTextActive]}>
            {range === 'all' ? 'All Time' : range.charAt(0).toUpperCase() + range.slice(1)}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );

  const renderStatCard = (label: string, value: string, icon: string, color: string, subValue?: string) => (
    <View style={styles.statCard}>
      <View style={[styles.statIconContainer, { backgroundColor: color + '20' }]}>
        <Ionicons name={icon as any} size={24} color={color} />
      </View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
      {subValue && <Text style={styles.statSubValue}>{subValue}</Text>}
    </View>
  );

  const renderSimpleBarChart = () => {
    if (dailyStats.length === 0) return null;
    
    const maxVolume = Math.max(...dailyStats.map(d => d.volume), 1);
    
    return (
      <View style={styles.chartContainer}>
        <Text style={styles.chartTitle}>Daily Transaction Volume</Text>
        <View style={styles.barsContainer}>
          {dailyStats.slice(-7).map((day, index) => (
            <View key={day.date} style={styles.barWrapper}>
              <View style={styles.barContainer}>
                <View
                  style={[
                    styles.bar,
                    { height: `${(day.volume / maxVolume) * 100}%` },
                  ]}
                />
              </View>
              <Text style={styles.barLabel}>
                {new Date(day.date).toLocaleDateString('en-US', { weekday: 'short' }).charAt(0)}
              </Text>
            </View>
          ))}
        </View>
        <View style={styles.chartLegend}>
          <Text style={styles.chartLegendText}>
            Total: {formatCurrency(dailyStats.slice(-7).reduce((sum, d) => sum + d.volume, 0))}
          </Text>
        </View>
      </View>
    );
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={COLORS.secondary} />
        <Text style={styles.loadingText}>Loading reports...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>Reports & Analytics</Text>
          <Text style={styles.headerSubtitle}>Platform performance overview</Text>
        </View>
        <TouchableOpacity style={styles.refreshButton} onPress={onRefresh}>
          <Ionicons name="refresh" size={22} color={COLORS.text} />
        </TouchableOpacity>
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
        {/* Time Range Selector */}
        {renderTimeRangeSelector()}

        {/* Platform Overview */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Platform Earnings</Text>
          <View style={styles.earningsCard}>
            <View style={styles.earningsMain}>
              <Text style={styles.earningsLabel}>Total Earnings</Text>
              <Text style={styles.earningsValue}>{formatCurrency(platformStats.platformEarnings)}</Text>
              <Text style={styles.earningsSubtext}>
                from {platformStats.totalTransactions} transactions
              </Text>
            </View>
            <View style={styles.earningsDivider} />
            <View style={styles.earningsBreakdown}>
              <View style={styles.earningsRow}>
                <Text style={styles.earningsRowLabel}>Transaction Volume</Text>
                <Text style={styles.earningsRowValue}>{formatCurrency(platformStats.totalVolume)}</Text>
              </View>
              <View style={styles.earningsRow}>
                <Text style={styles.earningsRowLabel}>Referral Commissions</Text>
                <Text style={styles.earningsRowValue}>{formatCurrency(platformStats.referralCommissions)}</Text>
              </View>
              <View style={styles.earningsRow}>
                <Text style={styles.earningsRowLabel}>Avg Transaction</Text>
                <Text style={styles.earningsRowValue}>{formatCurrency(platformStats.averageTransactionValue)}</Text>
              </View>
              <View style={styles.earningsRow}>
                <Text style={styles.earningsRowLabel}>Success Rate</Text>
                <Text style={[styles.earningsRowValue, { color: COLORS.success }]}>
                  {platformStats.successRate.toFixed(1)}%
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Transaction Volume Chart */}
        <View style={styles.section}>
          {renderSimpleBarChart()}
        </View>

        {/* User Growth */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>User Growth</Text>
          <View style={styles.statsGrid}>
            {renderStatCard('Total Members', userGrowth.total_members.toString(), 'people', COLORS.info)}
            {renderStatCard('Total Merchants', userGrowth.total_merchants.toString(), 'storefront', COLORS.success)}
            {renderStatCard('New Today', userGrowth.new_members_today.toString(), 'person-add', COLORS.secondary)}
            {renderStatCard('Active Today', userGrowth.active_users_today.toString(), 'pulse', COLORS.warning)}
          </View>
          
          <View style={styles.growthCard}>
            <View style={styles.growthRow}>
              <View style={styles.growthItem}>
                <Text style={styles.growthLabel}>This Week</Text>
                <Text style={styles.growthValue}>+{userGrowth.new_members_week}</Text>
              </View>
              <View style={styles.growthDivider} />
              <View style={styles.growthItem}>
                <Text style={styles.growthLabel}>This Month</Text>
                <Text style={styles.growthValue}>+{userGrowth.new_members_month}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Transaction Breakdown */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Transaction Breakdown</Text>
          <View style={styles.breakdownCard}>
            <View style={styles.breakdownItem}>
              <View style={[styles.breakdownIcon, { backgroundColor: COLORS.success + '20' }]}>
                <Ionicons name="card" size={20} color={COLORS.success} />
              </View>
              <View style={styles.breakdownInfo}>
                <Text style={styles.breakdownLabel}>Payments</Text>
                <Text style={styles.breakdownValue}>{transactionBreakdown.payments}</Text>
              </View>
              <View style={[styles.breakdownBar, { backgroundColor: COLORS.success }]} />
            </View>
            
            <View style={styles.breakdownItem}>
              <View style={[styles.breakdownIcon, { backgroundColor: COLORS.info + '20' }]}>
                <Ionicons name="swap-horizontal" size={20} color={COLORS.info} />
              </View>
              <View style={styles.breakdownInfo}>
                <Text style={styles.breakdownLabel}>Transfers</Text>
                <Text style={styles.breakdownValue}>{transactionBreakdown.transfers}</Text>
              </View>
              <View style={[styles.breakdownBar, { backgroundColor: COLORS.info }]} />
            </View>
            
            <View style={styles.breakdownItem}>
              <View style={[styles.breakdownIcon, { backgroundColor: COLORS.secondary + '20' }]}>
                <Ionicons name="wallet" size={20} color={COLORS.secondary} />
              </View>
              <View style={styles.breakdownInfo}>
                <Text style={styles.breakdownLabel}>Top-ups</Text>
                <Text style={styles.breakdownValue}>{transactionBreakdown.topups}</Text>
              </View>
              <View style={[styles.breakdownBar, { backgroundColor: COLORS.secondary }]} />
            </View>
            
            <View style={styles.breakdownItem}>
              <View style={[styles.breakdownIcon, { backgroundColor: COLORS.warning + '20' }]}>
                <Ionicons name="cash" size={20} color={COLORS.warning} />
              </View>
              <View style={styles.breakdownInfo}>
                <Text style={styles.breakdownLabel}>Withdrawals</Text>
                <Text style={styles.breakdownValue}>{transactionBreakdown.withdrawals}</Text>
              </View>
              <View style={[styles.breakdownBar, { backgroundColor: COLORS.warning }]} />
            </View>
          </View>
        </View>

        {/* Top Merchants */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Top Performing Merchants</Text>
          {merchantPerformance.length > 0 ? (
            <View style={styles.merchantList}>
              {merchantPerformance.map((merchant, index) => (
                <View key={merchant.id} style={styles.merchantItem}>
                  <View style={styles.merchantRank}>
                    <Text style={styles.merchantRankText}>#{index + 1}</Text>
                  </View>
                  <View style={styles.merchantInfo}>
                    <Text style={styles.merchantName}>{merchant.business_name}</Text>
                    <Text style={styles.merchantStats}>
                      {merchant.transaction_count} transactions • Avg {formatCurrency(merchant.average_sale)}
                    </Text>
                  </View>
                  <View style={styles.merchantSales}>
                    <Text style={styles.merchantSalesValue}>{formatCurrency(merchant.total_sales)}</Text>
                    <Text style={styles.merchantCommission}>
                      -{formatCurrency(merchant.commission_paid)} fee
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="storefront-outline" size={48} color={COLORS.textMuted} />
              <Text style={styles.emptyStateText}>No merchant data available</Text>
            </View>
          )}
        </View>

        {/* Daily Stats Table */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Daily Summary</Text>
          <View style={styles.tableCard}>
            <View style={styles.tableHeader}>
              <Text style={[styles.tableHeaderCell, { flex: 1.5 }]}>Date</Text>
              <Text style={[styles.tableHeaderCell, { flex: 1 }]}>Txns</Text>
              <Text style={[styles.tableHeaderCell, { flex: 1.5 }]}>Volume</Text>
              <Text style={[styles.tableHeaderCell, { flex: 1.5 }]}>Earnings</Text>
            </View>
            {dailyStats.slice(-7).reverse().map((day) => (
              <View key={day.date} style={styles.tableRow}>
                <Text style={[styles.tableCell, { flex: 1.5 }]}>
                  {new Date(day.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                </Text>
                <Text style={[styles.tableCell, { flex: 1 }]}>{day.transactions}</Text>
                <Text style={[styles.tableCell, { flex: 1.5 }]}>{formatCurrency(day.volume)}</Text>
                <Text style={[styles.tableCell, styles.tableCellHighlight, { flex: 1.5 }]}>
                  {formatCurrency(day.earnings)}
                </Text>
              </View>
            ))}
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
  loadingContainer: {
    flex: 1,
    backgroundColor: COLORS.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: COLORS.textSecondary,
    fontSize: 16,
    marginTop: SPACING.md,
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
  refreshButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
  },
  timeRangeContainer: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
    gap: SPACING.sm,
  },
  timeRangeButton: {
    flex: 1,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.card,
    alignItems: 'center',
  },
  timeRangeButtonActive: {
    backgroundColor: COLORS.secondary,
  },
  timeRangeText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  timeRangeTextActive: {
    color: COLORS.primary,
  },
  section: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  earningsCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.secondary + '30',
  },
  earningsMain: {
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  earningsLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  earningsValue: {
    color: COLORS.success,
    fontSize: 36,
    fontWeight: '700',
    marginVertical: SPACING.xs,
  },
  earningsSubtext: {
    color: COLORS.textMuted,
    fontSize: 13,
  },
  earningsDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: SPACING.md,
  },
  earningsBreakdown: {
    gap: SPACING.sm,
  },
  earningsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  earningsRowLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  earningsRowValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -SPACING.xs,
  },
  statCard: {
    width: (width - SPACING.lg * 2 - SPACING.sm * 2) / 2,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    margin: SPACING.xs,
    alignItems: 'center',
  },
  statIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  statValue: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
  },
  statLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
    textAlign: 'center',
  },
  statSubValue: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  growthCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginTop: SPACING.sm,
  },
  growthRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  growthItem: {
    flex: 1,
    alignItems: 'center',
  },
  growthDivider: {
    width: 1,
    height: 40,
    backgroundColor: COLORS.border,
  },
  growthLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  growthValue: {
    color: COLORS.success,
    fontSize: 20,
    fontWeight: '700',
    marginTop: 2,
  },
  chartContainer: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
  },
  chartTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  barsContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    height: 120,
    gap: SPACING.sm,
  },
  barWrapper: {
    flex: 1,
    alignItems: 'center',
  },
  barContainer: {
    width: '100%',
    height: 100,
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.sm,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  bar: {
    width: '100%',
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.sm,
    minHeight: 4,
  },
  barLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: SPACING.xs,
  },
  chartLegend: {
    marginTop: SPACING.md,
    alignItems: 'center',
  },
  chartLegendText: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  breakdownCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
  },
  breakdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  breakdownIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  breakdownInfo: {
    flex: 1,
  },
  breakdownLabel: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
  },
  breakdownValue: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  breakdownBar: {
    width: 4,
    height: 24,
    borderRadius: 2,
  },
  merchantList: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    overflow: 'hidden',
  },
  merchantItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  merchantRank: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  merchantRankText: {
    color: COLORS.secondary,
    fontSize: 12,
    fontWeight: '700',
  },
  merchantInfo: {
    flex: 1,
  },
  merchantName: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  merchantStats: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  merchantSales: {
    alignItems: 'flex-end',
  },
  merchantSalesValue: {
    color: COLORS.success,
    fontSize: 14,
    fontWeight: '700',
  },
  merchantCommission: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 2,
  },
  emptyState: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.xl,
    alignItems: 'center',
  },
  emptyStateText: {
    color: COLORS.textMuted,
    fontSize: 14,
    marginTop: SPACING.md,
  },
  tableCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    overflow: 'hidden',
  },
  tableHeader: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  tableHeaderCell: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  tableCell: {
    color: COLORS.text,
    fontSize: 13,
  },
  tableCellHighlight: {
    color: COLORS.success,
    fontWeight: '600',
  },
});
