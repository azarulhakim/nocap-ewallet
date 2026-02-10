import React, { useEffect, useState, useCallback, useRef } from 'react';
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
  Animated,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore, Transaction } from '../lib/store';
import BranchSelector from '../components/BranchSelector';
import type { RealtimeChannel } from '@supabase/supabase-js';

const { width } = Dimensions.get('window');

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

interface SalesStats {
  today: number;
  todayCount: number;
  todayCommPool: number;
  todayPlatformFee: number;
  todayNet: number;
  week: number;
  weekCount: number;
  weekCommPool: number;
  weekPlatformFee: number;
  weekNet: number;
  month: number;
  monthCount: number;
  monthCommPool: number;
  monthPlatformFee: number;
  monthNet: number;
  allTime: {
    gross: number;
    commissionPool: number;
    platformFees: number;
    net: number;
    count: number;
  };
  avgCommissionRate: number;
}

interface BranchStat {
  id: string;
  branch_name: string;
  address: string | null;
  commission_rate: number | null;
  is_active: boolean;
  stats: {
    gross: number;
    net: number;
    commPool: number;
    platformFee: number;
    count: number;
  };
}

const defaultStats: SalesStats = {
  today: 0, todayCount: 0, todayCommPool: 0, todayPlatformFee: 0, todayNet: 0,
  week: 0, weekCount: 0, weekCommPool: 0, weekPlatformFee: 0, weekNet: 0,
  month: 0, monthCount: 0, monthCommPool: 0, monthPlatformFee: 0, monthNet: 0,
  allTime: { gross: 0, commissionPool: 0, platformFees: 0, net: 0, count: 0 },
  avgCommissionRate: 0,
};

export default function MerchantDashboardScreen() {
  const router = useRouter();
  const { user, merchant, setMerchant, branches, setBranches } = useAppStore();
  const [refreshing, setRefreshing] = useState(false);
  const [loadingStats, setLoadingStats] = useState(false);
  const [salesStats, setSalesStats] = useState<SalesStats>(defaultStats);
  const [recentTxs, setRecentTxs] = useState<any[]>([]);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);
  const [branchPerformance, setBranchPerformance] = useState<BranchStat[]>([]);
  const [loadingBranchStats, setLoadingBranchStats] = useState(false);
  
  const [showUpdateIndicator, setShowUpdateIndicator] = useState(false);
  const [lastUpdateAmount, setLastUpdateAmount] = useState<number | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<string>('connecting');
  const balanceAnimValue = useRef(new Animated.Value(1)).current;
  const indicatorOpacity = useRef(new Animated.Value(0)).current;
  
  const mountTimeRef = useRef(Date.now());
  const lastFetchRef = useRef(0);
  const isFetchingRef = useRef(false);
  
  const merchantChannelRef = useRef<RealtimeChannel | null>(null);
  const transactionChannelRef = useRef<RealtimeChannel | null>(null);

  const selectedBranch = branches.find(b => b.id === selectedBranchId);

  const animateBalanceUpdate = (amountChange: number) => {
    setShowUpdateIndicator(true);
    setLastUpdateAmount(amountChange);
    
    Animated.sequence([
      Animated.timing(balanceAnimValue, { toValue: 1.08, duration: 200, useNativeDriver: true }),
      Animated.timing(balanceAnimValue, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    
    Animated.timing(indicatorOpacity, { toValue: 1, duration: 300, useNativeDriver: true }).start();
    
    setTimeout(() => {
      Animated.timing(indicatorOpacity, { toValue: 0, duration: 500, useNativeDriver: true }).start(() => {
        setShowUpdateIndicator(false);
        setLastUpdateAmount(null);
      });
    }, 4000);
  };

  useEffect(() => {
    if (!merchant?.id) return;

    const merchantChannel = supabase
      .channel(`merchant-updates-${merchant.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'merchants', filter: `id=eq.${merchant.id}` },
        (payload) => {
          if (payload.new && payload.old) {
            const newData = payload.new as any;
            const oldData = payload.old as any;
            const balanceChanged = newData.available_balance !== oldData.available_balance;
            const salesChanged = newData.total_sales !== oldData.total_sales;
            
            if (balanceChanged || salesChanged) {
              const amountChange = (newData.available_balance || 0) - (oldData.available_balance || 0);
              setMerchant({ ...merchant, available_balance: newData.available_balance, total_sales: newData.total_sales });
              if (amountChange > 0) animateBalanceUpdate(amountChange);
              fetchSalesStats(selectedBranchId);
              fetchBranchPerformance();
            }
          }
        }
      )
      .subscribe((status) => {
        setRealtimeStatus(status === 'SUBSCRIBED' ? 'connected' : status.toLowerCase());
      });

    merchantChannelRef.current = merchantChannel;

    const transactionChannel = supabase
      .channel(`merchant-transactions-${merchant.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'transactions', filter: `merchant_id=eq.${merchant.id}` },
        (payload) => {
          if (payload.new && (payload.new as any).transaction_type === 'payment') {
            fetchRecentTransactions(selectedBranchId);
            fetchBranchPerformance();
          }
        }
      )
      .subscribe();

    transactionChannelRef.current = transactionChannel;

    return () => {
      if (merchantChannelRef.current) { supabase.removeChannel(merchantChannelRef.current); merchantChannelRef.current = null; }
      if (transactionChannelRef.current) { supabase.removeChannel(transactionChannelRef.current); transactionChannelRef.current = null; }
    };
  }, [merchant?.id]);

  // Re-fetch when branch selection changes
  useEffect(() => {
    if (merchant?.id) {
      fetchSalesStats(selectedBranchId);
      fetchRecentTransactions(selectedBranchId);
    }
  }, [selectedBranchId, merchant?.id]);

  const fetchRecentTransactions = async (branchId: string | null = null) => {
    if (!merchant) return;
    try {
      let query = supabase
        .from('transactions')
        .select('*, users(full_name), branches(branch_name)')
        .eq('merchant_id', merchant.id)
        .eq('transaction_type', 'payment')
        .order('created_at', { ascending: false })
        .limit(10);

      if (branchId) {
        query = query.eq('branch_id', branchId);
      }

      const { data } = await query;
      if (data) setRecentTxs(data);
    } catch (error) {
      console.error('Error fetching transactions:', error);
    }
  };

  const fetchSalesStats = async (branchId: string | null = null) => {
    if (!merchant) return;
    try {
      setLoadingStats(true);
      const { data, error } = await supabase.functions.invoke('qr-payment', {
        body: { 
          action: 'get-merchant-sales', 
          merchantId: merchant.id,
          branchId: branchId || undefined,
        },
      });

      if (error) {
        console.error('Error fetching sales stats:', error);
        return;
      }

      if (data?.success) {
        setSalesStats({
          today: data.today || 0,
          todayCount: data.todayCount || 0,
          todayCommPool: data.todayCommPool || 0,
          todayPlatformFee: data.todayPlatformFee || 0,
          todayNet: data.todayNet || 0,
          week: data.week || 0,
          weekCount: data.weekCount || 0,
          weekCommPool: data.weekCommPool || 0,
          weekPlatformFee: data.weekPlatformFee || 0,
          weekNet: data.weekNet || 0,
          month: data.month || 0,
          monthCount: data.monthCount || 0,
          monthCommPool: data.monthCommPool || 0,
          monthPlatformFee: data.monthPlatformFee || 0,
          monthNet: data.monthNet || 0,
          allTime: data.allTime || { gross: 0, commissionPool: 0, platformFees: 0, net: 0, count: 0 },
          avgCommissionRate: data.avgCommissionRate || 0,
        });
      }
    } catch (error) {
      console.error('Error in fetchSalesStats:', error);
    } finally {
      setLoadingStats(false);
    }
  };

  const fetchBranchPerformance = async () => {
    if (!merchant) return;
    try {
      setLoadingBranchStats(true);
      const { data, error } = await supabase.functions.invoke('qr-payment', {
        body: { action: 'get-branch-stats', merchantId: merchant.id, period: 'month' },
      });
      if (data?.success && data.branches) {
        setBranchPerformance(data.branches);
      }
    } catch (error) {
      console.error('Error fetching branch stats:', error);
    } finally {
      setLoadingBranchStats(false);
    }
  };

  const fetchMerchantData = async () => {
    if (!merchant) return;
    try {
      const { data } = await supabase.from('merchants').select('*').eq('id', merchant.id).single();
      if (data) setMerchant(data);
    } catch (error) {
      console.error('Error fetching merchant:', error);
    }
  };

  const fetchData = async (isManualRefresh: boolean = false) => {
    if (!merchant) return;
    if (isFetchingRef.current) return;
    
    const now = Date.now();
    if (!isManualRefresh) {
      if (now - mountTimeRef.current < 3000 && branches.length > 0) return;
      if (now - lastFetchRef.current < 5000) return;
    }
    
    isFetchingRef.current = true;
    lastFetchRef.current = now;
    
    try {
      await fetchMerchantData();
      await delay(300);
      const { data: branchesData } = await supabase.from('branches').select('*').eq('merchant_id', merchant.id);
      if (branchesData) setBranches(branchesData);
      await delay(300);
      await fetchRecentTransactions(selectedBranchId);
      await delay(500);
      await fetchSalesStats(selectedBranchId);
      await fetchBranchPerformance();
    } catch (error) {
      console.error('Fetch error:', error);
    } finally {
      isFetchingRef.current = false;
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      if (merchant && !isFetchingRef.current) fetchData(false);
    }, 1500);
    return () => clearTimeout(timer);
  }, [merchant?.id]);

  useFocusEffect(
    useCallback(() => {
      if (Date.now() - mountTimeRef.current < 2000) return;
      fetchMerchantData();
      if (Date.now() - lastFetchRef.current > 10000) fetchData(false);
    }, [merchant?.id])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await fetchData(true);
    setRefreshing(false);
  };

  const getRealtimeStatusColor = () => {
    switch (realtimeStatus) {
      case 'connected': return COLORS.success;
      case 'connecting': return COLORS.warning;
      default: return COLORS.error;
    }
  };

  const at = salesStats.allTime;

  // Build branchStats map for BranchSelector
  const branchStatsMap: Record<string, { sales: number; count: number }> = {};
  for (const bp of branchPerformance) {
    branchStatsMap[bp.id] = { sales: bp.stats.gross, count: bp.stats.count };
  }

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      <View style={styles.header}>
        <View>
          <Text style={styles.greeting}>Welcome back,</Text>
          <Text style={styles.businessName}>{merchant?.business_name || 'Merchant'}</Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity style={styles.headerButton} onPress={onRefresh} disabled={refreshing}>
            <Ionicons name="refresh" size={22} color={refreshing ? COLORS.textMuted : COLORS.text} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.headerButton}>
            <Ionicons name="notifications" size={22} color={COLORS.text} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.secondary} />}
      >
        {/* Branch Selector */}
        <BranchSelector
          branches={branches}
          selectedBranchId={selectedBranchId}
          onSelectBranch={setSelectedBranchId}
          showStats
          branchStats={branchStatsMap}
          label="Viewing Data For"
        />

        {/* Branch indicator */}
        {selectedBranchId && selectedBranch && (
          <View style={styles.branchIndicator}>
            <Ionicons name="storefront" size={16} color={COLORS.secondary} />
            <Text style={styles.branchIndicatorText}>
              Showing data for: <Text style={styles.branchIndicatorName}>{selectedBranch.branch_name}</Text>
            </Text>
            <TouchableOpacity onPress={() => setSelectedBranchId(null)}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>
        )}

        {/* Balance Card */}
        <LinearGradient colors={['#1A1A1A', '#2A2A2A']} style={styles.balanceCard}>
          <View style={styles.balanceHeader}>
            <View style={styles.balanceLabelRow}>
              <Text style={styles.balanceLabel}>
                {selectedBranchId ? 'Branch Sales (All Time)' : 'Available Balance'}
              </Text>
              <View style={styles.realtimeIndicator}>
                <View style={[styles.realtimeDot, { backgroundColor: getRealtimeStatusColor() }]} />
                <Text style={styles.realtimeText}>{realtimeStatus === 'connected' ? 'Live' : realtimeStatus}</Text>
              </View>
            </View>
            <View style={styles.statusBadge}>
              <View style={[styles.statusDot, { backgroundColor: merchant?.status === 'approved' ? COLORS.success : COLORS.warning }]} />
              <Text style={styles.statusText}>{merchant?.status === 'approved' ? 'Active' : 'Pending'}</Text>
            </View>
          </View>
          
          <Animated.View style={{ transform: [{ scale: balanceAnimValue }] }}>
            <Text style={styles.balanceAmount}>
              {selectedBranchId 
                ? formatCurrency(at.gross)
                : formatCurrency(merchant?.available_balance || 0)
              }
            </Text>
          </Animated.View>
          
          {showUpdateIndicator && lastUpdateAmount !== null && (
            <Animated.View style={[styles.updateIndicator, { opacity: indicatorOpacity }]}>
              <Ionicons name="arrow-up-circle" size={18} color={COLORS.success} />
              <Text style={styles.updateIndicatorText}>+{formatCurrency(lastUpdateAmount)} received!</Text>
            </Animated.View>
          )}
          
          <View style={styles.balanceStats}>
            <View style={styles.balanceStat}>
              <Text style={styles.balanceStatLabel}>
                {selectedBranchId ? 'Gross Sales' : 'Gross Sales (All Time)'}
              </Text>
              <Text style={styles.balanceStatValue}>{formatCurrency(at.gross)}</Text>
            </View>
            <View style={styles.balanceStatDivider} />
            <View style={styles.balanceStat}>
              <Text style={styles.balanceStatLabel}>Net Received</Text>
              <Text style={[styles.balanceStatValue, { color: COLORS.success }]}>{formatCurrency(at.net)}</Text>
            </View>
          </View>
          {!selectedBranchId && (
            <TouchableOpacity style={styles.withdrawButton} onPress={() => router.push('/merchant/withdraw')}>
              <Text style={styles.withdrawButtonText}>Request Withdrawal</Text>
              <Ionicons name="arrow-forward" size={18} color={COLORS.primary} />
            </TouchableOpacity>
          )}
        </LinearGradient>

        {/* Commission Breakdown Card */}
        <View style={styles.commBreakdownCard}>
          <View style={styles.commBreakdownHeader}>
            <Ionicons name="pie-chart" size={20} color={COLORS.secondary} />
            <Text style={styles.commBreakdownTitle}>
              {selectedBranchId ? 'Branch Deductions' : 'All-Time Deductions'}
            </Text>
          </View>
          <View style={styles.commBreakdownRow}>
            <View style={styles.commBreakdownItem}>
              <Text style={styles.commBreakdownLabel}>Commission Pool</Text>
              <Text style={[styles.commBreakdownValue, { color: COLORS.warning }]}>-{formatCurrency(at.commissionPool)}</Text>
              <Text style={styles.commBreakdownSub}>Member cashback</Text>
            </View>
            <View style={styles.commBreakdownDivider} />
            <View style={styles.commBreakdownItem}>
              <Text style={styles.commBreakdownLabel}>Platform Fees</Text>
              <Text style={[styles.commBreakdownValue, { color: COLORS.error }]}>-{formatCurrency(at.platformFees)}</Text>
              <Text style={styles.commBreakdownSub}>Service fee</Text>
            </View>
          </View>
          <View style={styles.commBreakdownTotal}>
            <Text style={styles.commBreakdownTotalLabel}>Total Deducted</Text>
            <Text style={styles.commBreakdownTotalValue}>-{formatCurrency(at.commissionPool + at.platformFees)}</Text>
          </View>
        </View>

        {/* Sales Stats */}
        <View style={styles.statsSection}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              {selectedBranchId ? `${selectedBranch?.branch_name || 'Branch'} Sales` : 'Sales Overview'}
            </Text>
            {loadingStats && <ActivityIndicator size="small" color={COLORS.secondary} />}
          </View>
          <View style={styles.statsGrid}>
            {[
              { label: 'Today', gross: salesStats.today, net: salesStats.todayNet, count: salesStats.todayCount, icon: 'today' as const, color: COLORS.info },
              { label: 'This Week', gross: salesStats.week, net: salesStats.weekNet, count: salesStats.weekCount, icon: 'calendar' as const, color: COLORS.success },
              { label: 'This Month', gross: salesStats.month, net: salesStats.monthNet, count: salesStats.monthCount, icon: 'calendar-outline' as const, color: COLORS.secondary },
            ].map((stat, index) => (
              <View key={index} style={styles.statCard}>
                <View style={[styles.statIconContainer, { backgroundColor: stat.color + '20' }]}>
                  <Ionicons name={stat.icon} size={20} color={stat.color} />
                </View>
                <Text style={styles.statValue}>{formatCurrency(stat.gross)}</Text>
                <Text style={styles.statLabel}>{stat.label}</Text>
                <Text style={styles.statCount}>{stat.count} sales</Text>
                <Text style={[styles.statNet, { color: COLORS.success }]}>Net: {formatCurrency(stat.net)}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* Branch Performance Ranking (only when viewing all branches) */}
        {!selectedBranchId && branchPerformance.length > 1 && (
          <View style={styles.branchRankingSection}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Branch Performance</Text>
              <Text style={styles.sectionSubtitle}>This Month</Text>
            </View>
            {loadingBranchStats ? (
              <ActivityIndicator size="small" color={COLORS.secondary} style={{ paddingVertical: SPACING.md }} />
            ) : (
              branchPerformance.map((bp, index) => {
                const maxGross = branchPerformance[0]?.stats.gross || 1;
                const barWidth = bp.stats.gross > 0 ? Math.max((bp.stats.gross / maxGross) * 100, 5) : 0;
                return (
                  <TouchableOpacity
                    key={bp.id}
                    style={styles.branchRankCard}
                    onPress={() => setSelectedBranchId(bp.id)}
                    activeOpacity={0.7}
                  >
                    <View style={styles.branchRankHeader}>
                      <View style={styles.branchRankLeft}>
                        <View style={[styles.branchRankBadge, index === 0 && styles.branchRankBadgeTop]}>
                          <Text style={[styles.branchRankNumber, index === 0 && styles.branchRankNumberTop]}>
                            #{index + 1}
                          </Text>
                        </View>
                        <View style={styles.branchRankInfo}>
                          <Text style={styles.branchRankName}>{bp.branch_name}</Text>
                          <Text style={styles.branchRankAddress}>
                            {bp.stats.count} sales | Rate: {bp.commission_rate ?? 'default'}%
                          </Text>
                        </View>
                      </View>
                      <View style={styles.branchRankRight}>
                        <Text style={styles.branchRankGross}>{formatCurrency(bp.stats.gross)}</Text>
                        <Text style={styles.branchRankNet}>Net: {formatCurrency(bp.stats.net)}</Text>
                      </View>
                    </View>
                    {/* Progress bar */}
                    <View style={styles.branchRankBarBg}>
                      <View style={[styles.branchRankBar, { width: `${barWidth}%` }]} />
                    </View>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        )}

        {/* Commission Analytics */}
        <View style={styles.analyticsSection}>
          <Text style={styles.sectionTitle}>
            {selectedBranchId ? 'Branch Analytics' : 'Commission Analytics'}
          </Text>
          <View style={styles.analyticsCard}>
            <View style={styles.analyticsRow}>
              <View style={styles.analyticsItem}>
                <Ionicons name="trending-up" size={22} color={COLORS.info} />
                <Text style={styles.analyticsValue}>{salesStats.avgCommissionRate.toFixed(1)}%</Text>
                <Text style={styles.analyticsLabel}>
                  {selectedBranchId ? 'Commission Rate' : 'Avg Branch Rate'}
                </Text>
              </View>
              <View style={styles.analyticsDivider} />
              <View style={styles.analyticsItem}>
                <Ionicons name="people" size={22} color={COLORS.warning} />
                <Text style={styles.analyticsValue}>{formatCurrency(at.commissionPool)}</Text>
                <Text style={styles.analyticsLabel}>Total Cashback Paid</Text>
              </View>
              <View style={styles.analyticsDivider} />
              <View style={styles.analyticsItem}>
                <Ionicons name="shield-checkmark" size={22} color={COLORS.error} />
                <Text style={styles.analyticsValue}>{formatCurrency(at.platformFees)}</Text>
                <Text style={styles.analyticsLabel}>Platform Fees</Text>
              </View>
            </View>
            {/* Monthly breakdown */}
            <View style={styles.monthlyBreakdown}>
              <Text style={styles.monthlyTitle}>
                {selectedBranchId ? `${selectedBranch?.branch_name} - This Month` : 'This Month Breakdown'}
              </Text>
              <View style={styles.monthlyRow}>
                <Text style={styles.monthlyLabel}>Gross Sales</Text>
                <Text style={styles.monthlyValue}>{formatCurrency(salesStats.month)}</Text>
              </View>
              <View style={styles.monthlyRow}>
                <Text style={styles.monthlyLabel}>Commission Pool (cashback)</Text>
                <Text style={[styles.monthlyValue, { color: COLORS.warning }]}>-{formatCurrency(salesStats.monthCommPool)}</Text>
              </View>
              <View style={styles.monthlyRow}>
                <Text style={styles.monthlyLabel}>Platform Fee</Text>
                <Text style={[styles.monthlyValue, { color: COLORS.error }]}>-{formatCurrency(salesStats.monthPlatformFee)}</Text>
              </View>
              <View style={[styles.monthlyRow, styles.monthlyRowTotal]}>
                <Text style={styles.monthlyTotalLabel}>Net Received</Text>
                <Text style={[styles.monthlyTotalValue, { color: COLORS.success }]}>{formatCurrency(salesStats.monthNet)}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Quick Actions */}
        <View style={styles.quickActionsSection}>
          <Text style={styles.sectionTitle}>Quick Actions</Text>
          <View style={styles.quickActionsGrid}>
            {[
              { icon: 'storefront' as const, title: 'Branches', subtitle: `${branches.length} active`, route: '/merchant/branches' },
              { icon: 'receipt' as const, title: 'Transactions', subtitle: 'View all sales', route: '/merchant/transactions' },
              { icon: 'settings' as const, title: 'Settings', subtitle: 'Commission rate', route: '/merchant/settings' },
              { icon: 'cash' as const, title: 'Withdraw', subtitle: 'Request payout', route: '/merchant/withdraw' },
            ].map((action, i) => (
              <TouchableOpacity key={i} style={styles.quickActionCard} onPress={() => router.push(action.route as any)}>
                <Ionicons name={action.icon} size={28} color={COLORS.secondary} />
                <Text style={styles.quickActionTitle}>{action.title}</Text>
                <Text style={styles.quickActionSubtitle}>{action.subtitle}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Recent Transactions */}
        <View style={styles.recentSection}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              {selectedBranchId ? `${selectedBranch?.branch_name} Sales` : 'Recent Sales'}
            </Text>
            <TouchableOpacity onPress={() => router.push('/merchant/transactions')}>
              <Text style={styles.seeAllText}>See All</Text>
            </TouchableOpacity>
          </View>
          {recentTxs.length > 0 ? (
            recentTxs.slice(0, 5).map((tx) => {
              let commPool = 0;
              try {
                const meta = typeof tx.metadata === 'string' ? JSON.parse(tx.metadata) : tx.metadata;
                commPool = meta?.commission_pool || 0;
              } catch {}
              return (
                <View key={tx.id} style={styles.transactionItem}>
                  <View style={styles.transactionIcon}>
                    <Ionicons name="cart" size={20} color={COLORS.success} />
                  </View>
                  <View style={styles.transactionDetails}>
                    <Text style={styles.transactionCustomer}>{tx.users?.full_name || 'Customer'}</Text>
                    <Text style={styles.transactionBranch}>{tx.branches?.branch_name || 'Branch'}</Text>
                  </View>
                  <View style={styles.transactionAmount}>
                    <Text style={styles.transactionGross}>{formatCurrency(tx.amount)}</Text>
                    <Text style={styles.transactionNetText}>Net: {formatCurrency(tx.merchant_amount)}</Text>
                    <Text style={styles.transactionTime}>
                      {new Date(tx.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                  </View>
                </View>
              );
            })
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="receipt" size={48} color={COLORS.textMuted} />
              <Text style={styles.emptyText}>
                {selectedBranchId ? 'No sales for this branch' : 'No sales yet'}
              </Text>
            </View>
          )}
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SPACING.lg, paddingTop: 60, paddingBottom: SPACING.md },
  greeting: { color: COLORS.textSecondary, fontSize: 14 },
  businessName: { color: COLORS.text, fontSize: 22, fontWeight: '700' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.card, justifyContent: 'center', alignItems: 'center' },

  // Branch indicator
  branchIndicator: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginHorizontal: SPACING.lg, marginBottom: SPACING.sm,
    backgroundColor: COLORS.secondary + '15', borderRadius: BORDER_RADIUS.md,
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm,
  },
  branchIndicatorText: { color: COLORS.textSecondary, fontSize: 13, flex: 1 },
  branchIndicatorName: { color: COLORS.secondary, fontWeight: '600' },

  balanceCard: { marginHorizontal: SPACING.lg, borderRadius: BORDER_RADIUS.xl, padding: SPACING.lg, marginBottom: SPACING.md, borderWidth: 1, borderColor: COLORS.secondary + '30' },
  balanceHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm },
  balanceLabelRow: { flexDirection: 'row', alignItems: 'center' },
  balanceLabel: { color: COLORS.textSecondary, fontSize: 14 },
  realtimeIndicator: { flexDirection: 'row', alignItems: 'center', marginLeft: 10, backgroundColor: COLORS.surface, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  realtimeDot: { width: 6, height: 6, borderRadius: 3, marginRight: 4 },
  realtimeText: { color: COLORS.textSecondary, fontSize: 10, textTransform: 'capitalize' },
  statusBadge: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.surface, paddingHorizontal: SPACING.sm, paddingVertical: 4, borderRadius: BORDER_RADIUS.full },
  statusDot: { width: 8, height: 8, borderRadius: 4, marginRight: SPACING.xs },
  statusText: { color: COLORS.text, fontSize: 12, fontWeight: '500' },
  balanceAmount: { color: COLORS.secondary, fontSize: 36, fontWeight: '700', marginBottom: SPACING.sm },
  updateIndicator: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.success + '20', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderRadius: BORDER_RADIUS.md, marginBottom: SPACING.md },
  updateIndicatorText: { color: COLORS.success, fontSize: 14, fontWeight: '600', marginLeft: SPACING.sm },
  balanceStats: { flexDirection: 'row', marginBottom: SPACING.lg },
  balanceStat: { flex: 1 },
  balanceStatLabel: { color: COLORS.textSecondary, fontSize: 12, marginBottom: 2 },
  balanceStatValue: { color: COLORS.text, fontSize: 16, fontWeight: '600' },
  balanceStatDivider: { width: 1, backgroundColor: COLORS.border, marginHorizontal: SPACING.md },
  withdrawButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.secondary, paddingVertical: SPACING.md, borderRadius: BORDER_RADIUS.md },
  withdrawButtonText: { color: COLORS.primary, fontSize: 16, fontWeight: '600', marginRight: SPACING.sm },
  
  commBreakdownCard: { marginHorizontal: SPACING.lg, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg, marginBottom: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
  commBreakdownHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: SPACING.md },
  commBreakdownTitle: { color: COLORS.text, fontSize: 16, fontWeight: '600', marginLeft: SPACING.sm },
  commBreakdownRow: { flexDirection: 'row', marginBottom: SPACING.md },
  commBreakdownItem: { flex: 1, alignItems: 'center' },
  commBreakdownLabel: { color: COLORS.textSecondary, fontSize: 12, marginBottom: 4 },
  commBreakdownValue: { fontSize: 18, fontWeight: '700' },
  commBreakdownSub: { color: COLORS.textMuted, fontSize: 10, marginTop: 2 },
  commBreakdownDivider: { width: 1, backgroundColor: COLORS.border, marginHorizontal: SPACING.sm },
  commBreakdownTotal: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm },
  commBreakdownTotalLabel: { color: COLORS.textSecondary, fontSize: 14, fontWeight: '500' },
  commBreakdownTotalValue: { color: COLORS.error, fontSize: 16, fontWeight: '700' },

  statsSection: { paddingHorizontal: SPACING.lg, marginBottom: SPACING.lg },
  sectionTitle: { color: COLORS.text, fontSize: 18, fontWeight: '600', marginBottom: SPACING.md },
  sectionSubtitle: { color: COLORS.textMuted, fontSize: 12 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.md },
  statsGrid: { flexDirection: 'row', justifyContent: 'space-between' },
  statCard: { flex: 1, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginHorizontal: SPACING.xs, alignItems: 'center' },
  statIconContainer: { width: 40, height: 40, borderRadius: 20, justifyContent: 'center', alignItems: 'center', marginBottom: SPACING.sm },
  statValue: { color: COLORS.text, fontSize: 13, fontWeight: '700', marginBottom: 2 },
  statLabel: { color: COLORS.textSecondary, fontSize: 11 },
  statCount: { color: COLORS.textMuted, fontSize: 10, marginTop: 2 },
  statNet: { fontSize: 10, fontWeight: '600', marginTop: 2 },

  // Branch Performance Ranking
  branchRankingSection: { paddingHorizontal: SPACING.lg, marginBottom: SPACING.lg },
  branchRankCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginBottom: SPACING.sm,
  },
  branchRankHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm },
  branchRankLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  branchRankBadge: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: COLORS.surface, justifyContent: 'center', alignItems: 'center',
    marginRight: SPACING.sm,
  },
  branchRankBadgeTop: { backgroundColor: COLORS.secondary },
  branchRankNumber: { color: COLORS.textSecondary, fontSize: 12, fontWeight: '700' },
  branchRankNumberTop: { color: COLORS.primary },
  branchRankInfo: { flex: 1 },
  branchRankName: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  branchRankAddress: { color: COLORS.textMuted, fontSize: 11, marginTop: 1 },
  branchRankRight: { alignItems: 'flex-end' },
  branchRankGross: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  branchRankNet: { color: COLORS.success, fontSize: 11, marginTop: 1 },
  branchRankBarBg: {
    height: 4, backgroundColor: COLORS.surface, borderRadius: 2, overflow: 'hidden',
  },
  branchRankBar: {
    height: 4, backgroundColor: COLORS.secondary, borderRadius: 2,
  },

  analyticsSection: { paddingHorizontal: SPACING.lg, marginBottom: SPACING.lg },
  analyticsCard: { backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg },
  analyticsRow: { flexDirection: 'row', marginBottom: SPACING.md },
  analyticsItem: { flex: 1, alignItems: 'center' },
  analyticsValue: { color: COLORS.text, fontSize: 14, fontWeight: '700', marginTop: SPACING.xs },
  analyticsLabel: { color: COLORS.textSecondary, fontSize: 10, marginTop: 2, textAlign: 'center' },
  analyticsDivider: { width: 1, backgroundColor: COLORS.border, marginHorizontal: 4 },
  monthlyBreakdown: { backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md, padding: SPACING.md },
  monthlyTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600', marginBottom: SPACING.sm },
  monthlyRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  monthlyLabel: { color: COLORS.textSecondary, fontSize: 13 },
  monthlyValue: { color: COLORS.text, fontSize: 13, fontWeight: '500' },
  monthlyRowTotal: { borderTopWidth: 1, borderTopColor: COLORS.border, marginTop: SPACING.xs, paddingTop: SPACING.sm },
  monthlyTotalLabel: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  monthlyTotalValue: { fontSize: 16, fontWeight: '700' },

  quickActionsSection: { paddingHorizontal: SPACING.lg, marginBottom: SPACING.lg },
  quickActionsGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  quickActionCard: { width: (width - SPACING.lg * 3) / 2, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.md, alignItems: 'center' },
  quickActionTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600', marginTop: SPACING.sm },
  quickActionSubtitle: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  recentSection: { paddingHorizontal: SPACING.lg },
  seeAllText: { color: COLORS.secondary, fontSize: 14, fontWeight: '500' },
  transactionItem: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm },
  transactionIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.success + '20', justifyContent: 'center', alignItems: 'center', marginRight: SPACING.md },
  transactionDetails: { flex: 1 },
  transactionCustomer: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  transactionBranch: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
  transactionAmount: { alignItems: 'flex-end' },
  transactionGross: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  transactionNetText: { color: COLORS.success, fontSize: 11, marginTop: 1 },
  transactionTime: { color: COLORS.textSecondary, fontSize: 11, marginTop: 2 },
  emptyState: { alignItems: 'center', paddingVertical: SPACING.xl, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg },
  emptyText: { color: COLORS.textSecondary, fontSize: 16, marginTop: SPACING.md },
});
