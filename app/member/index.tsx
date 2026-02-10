import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  StatusBar,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore, Transaction, Wallet, verifyWalletOwnership } from '../lib/store';
import { ensureWalletExists } from '../lib/walletUtils';
import { updateSessionWallet, restoreSession } from '../lib/sessionStorage';
import { useRealtimeSubscription } from '../lib/useRealtimeSubscription';
import { getUnreadNotificationCount } from '../lib/notifications';
import { useResponsive } from '../lib/useResponsive';
import WalletCard from '../components/WalletCard';
import TransactionItem from '../components/TransactionItem';



// Cross-platform alert helper
const showAlert = (title: string, message: string) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
  } else {
    Alert.alert(title, message);
  }
};

// Helper to delay execution
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export default function MemberHomeScreen() {
  const router = useRouter();
  const { user, wallet, setWallet, transactions, setTransactions, forceWalletRefresh } = useAppStore();
  const { isWeb, isLargeScreen, isMediumScreen, showSidebar } = useResponsive();
  const [refreshing, setRefreshing] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [syncMismatch, setSyncMismatch] = useState(false);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const syncIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastSyncRef = useRef<number>(0);
  const lastFetchUserIdRef = useRef<string | null>(null);
  const fetchInProgressRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const initialFetchDoneRef = useRef<boolean>(false);
  const retryCountRef = useRef<number>(0);
  const lastWalletUpdateRef = useRef<number>(0);
  const loginTimeRef = useRef<number>(Date.now());

  // Setup real-time subscriptions
  const { resubscribe } = useRealtimeSubscription({
    userId: user?.id,
    enabled: !!user?.id,
    onWalletChange: (newWallet) => {
      console.log('Real-time: Wallet balance updated to:', newWallet.balance);
      lastWalletUpdateRef.current = Date.now();
      updateSessionWallet(newWallet).catch(() => {});
      setRealtimeConnected(true);
      setIsOffline(false);
    },
    onTransactionChange: (transaction, eventType) => {
      console.log('Real-time: Transaction', eventType, transaction.id);
      if (eventType === 'INSERT' && transaction.status === 'completed') {
        if (transaction.transaction_type === 'topup') {
          showAlert('Top-up Successful!', `RM ${transaction.amount.toFixed(2)} has been added to your wallet.`);
        }
      }
    },
    onNotificationChange: (count) => {
      console.log('Real-time: Notification count updated to:', count);
      setUnreadCount(count);
    },
  });


  useEffect(() => {
    mountedRef.current = true;
    loginTimeRef.current = Date.now();
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadCachedWallet = async (userId: string): Promise<Wallet | null> => {
    try {
      const session = await restoreSession();
      if (session?.wallet && session.wallet.user_id === userId) {
        return session.wallet;
      }
    } catch (e) {}
    return null;
  };

  const fetchWalletData = async (userId: string, useCache = true): Promise<boolean> => {
    if (!mountedRef.current) return false;
    
    if (wallet && wallet.user_id === userId) {
      setIsLoading(false);
      setFetchError(null);
    } else if (useCache) {
      const cachedWallet = await loadCachedWallet(userId);
      if (cachedWallet && mountedRef.current) {
        setWallet(cachedWallet);
        setIsLoading(false);
        setFetchError(null);
      }
    }
    
    try {
      const { data: walletData, error } = await supabase
        .from('wallets')
        .select('id, user_id, balance, total_earned, total_spent, total_topup')
        .eq('user_id', userId)
        .maybeSingle();

      if (!mountedRef.current) return false;

      if (error) {
        if (wallet && wallet.user_id === userId) {
          setIsOffline(true);
          setFetchError(null);
          setIsLoading(false);
          return true;
        }
        retryCountRef.current++;
        if (retryCountRef.current >= 3) {
          setFetchError('Unable to connect. Pull down to retry.');
        } else {
          setFetchError('Loading...');
        }
        setIsLoading(false);
        return false;
      }

      setIsOffline(false);
      retryCountRef.current = 0;

      if (walletData) {
        if (walletData.user_id !== userId) return false;
        setWallet(walletData);
        setFetchError(null);
        setIsLoading(false);
        lastWalletUpdateRef.current = Date.now();
        updateSessionWallet(walletData).catch(() => {});
        return true;
      } else {
        await delay(500);
        const newWallet = await ensureWalletExists(userId);
        if (!mountedRef.current) return false;
        if (newWallet && newWallet.user_id === userId) {
          setWallet(newWallet);
          setFetchError(null);
          setIsLoading(false);
          lastWalletUpdateRef.current = Date.now();
          updateSessionWallet(newWallet).catch(() => {});
          return true;
        }
      }
      
      if (wallet && wallet.user_id === userId) {
        setIsOffline(true);
        setFetchError(null);
        setIsLoading(false);
        return true;
      }
      
      setFetchError('Failed to load wallet. Pull down to retry.');
      setIsLoading(false);
      return false;
    } catch (error: any) {
      if (!mountedRef.current) return false;
      if (wallet && wallet.user_id === userId) {
        setIsOffline(true);
        setFetchError(null);
        setIsLoading(false);
        return true;
      }
      const cachedWallet = await loadCachedWallet(userId);
      if (cachedWallet && mountedRef.current) {
        setWallet(cachedWallet);
        setIsOffline(true);
        setFetchError(null);
        setIsLoading(false);
        return true;
      }
      setFetchError('Network error. Pull down to retry.');
      setIsLoading(false);
      return false;
    }
  };

  const fetchTransactions = async (userId: string): Promise<boolean> => {
    if (!userId || !mountedRef.current) return false;
    try {
      const { data, error } = await supabase
        .from('transactions')
        .select('*, merchants(business_name), branches(branch_name)')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(10);

      if (!mountedRef.current) return false;
      if (error) return false;
      if (data) {
        const filteredTx = data.filter(tx => tx.user_id === userId);
        setTransactions(filteredTx as Transaction[]);
      }
      return true;
    } catch (err: any) {
      return false;
    }
  };

  const fetchData = async (forceRefresh = false) => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }
    if (fetchInProgressRef.current) return;
    fetchInProgressRef.current = true;
    const currentUserId = user.id;

    const userChanged = lastFetchUserIdRef.current !== null && lastFetchUserIdRef.current !== currentUserId;
    if (userChanged) {
      forceRefresh = true;
      setWallet(null);
    }
    lastFetchUserIdRef.current = currentUserId;

    try {
      const walletValid = wallet && wallet.user_id === currentUserId && verifyWalletOwnership();
      
      if (walletValid && !forceRefresh && !isInitialLoad) {
        setIsLoading(false);
        setFetchError(null);
        setTimeout(() => {
          if (mountedRef.current) fetchTransactions(currentUserId).catch(() => {});
        }, 500);
        fetchInProgressRef.current = false;
        return;
      }
      
      if (isInitialLoad || forceRefresh || !walletValid) {
        await fetchWalletData(currentUserId, !forceRefresh);
        if (mountedRef.current) setIsInitialLoad(false);
      } else {
        setIsLoading(false);
      }

      await delay(800);
      if (mountedRef.current) await fetchTransactions(currentUserId);
      
      setTimeout(() => {
        if (mountedRef.current) fetchUnreadCount(currentUserId);
      }, 2000);
      
      if (mountedRef.current) {
        setSyncMismatch(false);
        initialFetchDoneRef.current = true;
      }
    } catch (error) {
      setIsLoading(false);
    } finally {
      fetchInProgressRef.current = false;
    }
  };

  const syncWalletBalance = useCallback(async () => {
    if (!user?.id || !wallet) return;
    if (wallet.user_id !== user.id) {
      forceWalletRefresh();
      return;
    }
    const now = Date.now();
    if (now - lastSyncRef.current < 45000) return;
    lastSyncRef.current = now;

    try {
      const { data: serverWallet, error } = await supabase
        .from('wallets')
        .select('id, user_id, balance, total_earned, total_spent, total_topup')
        .eq('user_id', user.id)
        .single();

      if (error || !serverWallet) return;
      if (serverWallet.user_id !== user.id) return;

      setIsOffline(false);
      const localBalance = wallet.balance;
      const serverBalance = serverWallet.balance;

      if (Math.abs(localBalance - serverBalance) > 0.01) {
        setSyncMismatch(true);
        setWallet(serverWallet);
        lastWalletUpdateRef.current = Date.now();
        updateSessionWallet(serverWallet).catch(() => {});
        showAlert('Balance Updated', `Your wallet balance has been synced.\nPrevious: RM ${localBalance.toFixed(2)}\nCurrent: RM ${serverBalance.toFixed(2)}`);
        setTimeout(() => setSyncMismatch(false), 3000);
      }
    } catch (error) {}
  }, [user?.id, wallet?.balance, wallet?.user_id]);

  useEffect(() => {
    if (!user?.id) return;
    if (syncIntervalRef.current) clearInterval(syncIntervalRef.current);
    syncIntervalRef.current = setInterval(() => syncWalletBalance(), 45000);
    return () => {
      if (syncIntervalRef.current) {
        clearInterval(syncIntervalRef.current);
        syncIntervalRef.current = null;
      }
    };
  }, [user?.id, syncWalletBalance]);

  const fetchUnreadCount = async (userId: string) => {
    if (!userId) return;
    try {
      const count = await getUnreadNotificationCount(userId);
      setUnreadCount(count);
    } catch (e: any) {}
  };

  useEffect(() => {
    if (user?.id) {
      if (wallet && wallet.user_id !== user.id) {
        setWallet(null);
        setIsInitialLoad(true);
        setIsLoading(true);
      }
    }
  }, [user?.id]);

  useEffect(() => {
    if (wallet && wallet.user_id === user?.id) {
      lastWalletUpdateRef.current = Date.now();
    }
  }, [wallet?.balance, wallet?.user_id, user?.id]);

  useFocusEffect(
    useCallback(() => {
      const timeSinceLogin = Date.now() - loginTimeRef.current;
      const isJustAfterLogin = timeSinceLogin < 2000;
      const timeSinceLastUpdate = Date.now() - lastWalletUpdateRef.current;
      const hasRecentWalletUpdate = timeSinceLastUpdate < 5000 && wallet && wallet.user_id === user?.id;
      
      if (hasRecentWalletUpdate && !isInitialLoad) {
        setIsLoading(false);
        setFetchError(null);
        setTimeout(() => {
          if (mountedRef.current && user?.id) fetchTransactions(user.id).catch(() => {});
        }, 1500);
        return;
      }
      
      if (isJustAfterLogin && wallet && wallet.user_id === user?.id) {
        setIsLoading(false);
        setFetchError(null);
        setIsInitialLoad(false);
        initialFetchDoneRef.current = true;
        setTimeout(() => {
          if (mountedRef.current && user?.id) fetchTransactions(user.id).catch(() => {});
        }, 2000);
        return;
      }
      
      const initialDelay = initialFetchDoneRef.current ? 300 : 1500;
      const timer = setTimeout(() => fetchData(), initialDelay);
      return () => clearTimeout(timer);
    }, [user?.id, wallet?.balance])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    setFetchError(null);
    setIsOffline(false);
    retryCountRef.current = 0;
    await fetchData(true);
    setRefreshing(false);
  };

  const quickActions = [
    { icon: 'qr-code' as const, label: 'Scan & Pay', route: '/member/scan', color: '#F5C518' },
    { icon: 'git-branch' as const, label: 'Split Bill', route: '/member/split-bill', color: '#3B82F6' },
    { icon: 'send' as const, label: 'Send', route: '/member/transfer', color: '#22C55E' },
    { icon: 'add-circle' as const, label: 'Top Up', route: '/member/wallet', color: '#A855F7' },
  ];

  const displayBalance = (wallet && user && wallet.user_id === user.id) ? wallet.balance : 0;
  const displayTotalEarned = (wallet && user && wallet.user_id === user.id) ? wallet.total_earned : 0;
  const displayTotalSpent = (wallet && user && wallet.user_id === user.id) ? wallet.total_spent : 0;

  const headerPaddingTop = showSidebar ? 24 : 60;

  if (isLoading && !wallet) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0A0A0A" />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#F5C518" />
          <Text style={styles.loadingText}>Loading your wallet...</Text>
          {fetchError && (
            <TouchableOpacity style={styles.retryButton} onPress={onRefresh}>
              <Text style={styles.retryButtonText}>Tap to retry</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  }

  const renderContent = () => (
    <>
      <WalletCard
        balance={displayBalance}
        totalEarned={displayTotalEarned}
        totalSpent={displayTotalSpent}
        onTopUp={() => router.push('/member/wallet')}
        onHistory={() => router.push('/member/wallet')}
      />

      {/* Quick Actions */}
      <View style={styles.quickActions}>
        {quickActions.map((action, index) => (
          <TouchableOpacity
            key={index}
            style={styles.quickActionItem}
            onPress={() => router.push(action.route as any)}
          >
            <View style={[styles.quickActionIcon, { backgroundColor: action.color + '15' }]}>
              <Ionicons name={action.icon} size={22} color={action.color} />
            </View>
            <Text style={styles.quickActionLabel}>{action.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Affiliate Card */}
      <View style={styles.affiliateCard}>
        <View style={styles.affiliateHeader}>
          <View style={styles.affiliateBadge}>
            <Ionicons name="people" size={16} color="#0A0A0A" />
            <Text style={styles.affiliateBadgeText}>Affiliate</Text>
          </View>
          <TouchableOpacity onPress={() => router.push('/member/referrals')}>
            <Text style={styles.viewAllLink}>View All</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.referralCodeBox}>
          <View>
            <Text style={styles.referralLabel}>Your Referral Code</Text>
            <Text style={styles.referralCode}>{user?.referral_code || 'N/A'}</Text>
          </View>
          <TouchableOpacity style={styles.copyBtn}>
            <Ionicons name="copy-outline" size={18} color="#F5C518" />
          </TouchableOpacity>
        </View>
        <View style={styles.affiliateStats}>
          <View style={styles.affiliateStatItem}>
            <Text style={styles.affiliateStatValue}>{user?.referral_count || 0}</Text>
            <Text style={styles.affiliateStatLabel}>Referrals</Text>
          </View>
          <View style={styles.affiliateStatDivider} />
          <View style={styles.affiliateStatItem}>
            <Text style={styles.affiliateStatValue}>2%</Text>
            <Text style={styles.affiliateStatLabel}>Commission</Text>
          </View>
          <View style={styles.affiliateStatDivider} />
          <View style={styles.affiliateStatItem}>
            <Text style={[styles.affiliateStatValue, { color: '#22C55E' }]}>
              RM {(displayTotalEarned || 0).toFixed(0)}
            </Text>
            <Text style={styles.affiliateStatLabel}>Earned</Text>
          </View>
        </View>
      </View>

      {/* Transactions */}
      <View style={styles.transactionsSection}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Recent Activity</Text>
          <TouchableOpacity onPress={() => router.push('/member/wallet')}>
            <Text style={styles.seeAllText}>See All</Text>
          </TouchableOpacity>
        </View>
        {transactions.length > 0 ? (
          transactions.slice(0, isLargeScreen ? 8 : 5).map((tx) => (
            <TransactionItem
              key={tx.id}
              type={tx.transaction_type}
              amount={tx.amount}
              date={tx.created_at}
              status={tx.status}
              merchantName={(tx as any).merchants?.business_name}
            />
          ))
        ) : (
          <View style={styles.emptyState}>
            <View style={styles.emptyIcon}>
              <Ionicons name="receipt-outline" size={32} color="#3F3F46" />
            </View>
            <Text style={styles.emptyText}>No transactions yet</Text>
            <Text style={styles.emptySubtext}>Start by topping up your wallet</Text>
          </View>
        )}
      </View>

      {/* Promo Banner */}
      <View style={styles.promoBanner}>
        <View style={styles.promoContent}>
          <Text style={styles.promoTitle}>Grow Your Network</Text>
          <Text style={styles.promoText}>Share your referral code and earn commission on every transaction</Text>
          <TouchableOpacity style={styles.promoButton} onPress={() => router.push('/member/referrals')}>
            <Text style={styles.promoButtonText}>Share Code</Text>
            <Ionicons name="arrow-forward" size={16} color="#0A0A0A" />
          </TouchableOpacity>
        </View>
      </View>
    </>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0A0A0A" />
      
      {/* Header */}
      <View style={[styles.header, { paddingTop: headerPaddingTop }]}>
        <View>
          <Text style={styles.greeting}>Welcome back</Text>
          <Text style={styles.userName}>{user?.full_name || 'Member'}</Text>
        </View>
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={onRefresh}
            disabled={refreshing}
          >
            <Ionicons name="refresh" size={20} color={refreshing ? '#3F3F46' : '#A1A1AA'} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={() => router.push('/member/notifications')}
          >
            <Ionicons name="notifications-outline" size={20} color="#A1A1AA" />
            {unreadCount > 0 && (
              <View style={styles.notificationBadge}>
                <Text style={styles.notificationBadgeText}>{unreadCount <= 9 ? unreadCount : '9+'}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Banners */}
      {isOffline && !fetchError && (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline" size={16} color="#F59E0B" />
          <Text style={styles.offlineBannerText}>Showing cached data</Text>
        </View>
      )}

      {fetchError && !isLoading && (
        <TouchableOpacity style={styles.errorBanner} onPress={onRefresh}>
          <Ionicons name="warning" size={16} color="#EF4444" />
          <Text style={styles.errorBannerText}>{fetchError}</Text>
        </TouchableOpacity>
      )}

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#F5C518" />
        }
        contentContainerStyle={isLargeScreen ? styles.scrollContentLarge : undefined}
      >
        {isLargeScreen ? (
          <View style={styles.dashboardGrid}>
            <View style={styles.dashboardLeft}>
              {renderContent()}
            </View>
          </View>
        ) : (
          renderContent()
        )}
        <View style={{ height: 100 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0A0A',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: '#52525B',
    fontSize: 14,
    marginTop: 16,
  },
  retryButton: {
    marginTop: 20,
    paddingVertical: 10,
    paddingHorizontal: 24,
    backgroundColor: '#141414',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#1C1C1F',
  },
  retryButtonText: {
    color: '#F5C518',
    fontSize: 14,
    fontWeight: '600',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingBottom: 16,
  },
  greeting: {
    color: '#52525B',
    fontSize: 13,
    fontWeight: '500',
  },
  userName: {
    color: '#FAFAFA',
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: '#141414',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1C1C1F',
  },
  notificationBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#EF4444',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  notificationBadgeText: {
    color: '#FAFAFA',
    fontSize: 9,
    fontWeight: '700',
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginHorizontal: 16,
    borderRadius: 8,
    marginBottom: 8,
    gap: 8,
  },
  offlineBannerText: {
    color: '#F59E0B',
    fontSize: 13,
    fontWeight: '500',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    paddingVertical: 8,
    paddingHorizontal: 16,
    marginHorizontal: 16,
    borderRadius: 8,
    marginBottom: 8,
    gap: 8,
  },
  errorBannerText: {
    color: '#EF4444',
    fontSize: 13,
    fontWeight: '500',
    flex: 1,
  },
  scrollContentLarge: {
    paddingHorizontal: 16,
    maxWidth: 800,
  },
  dashboardGrid: {
    flexDirection: 'row',
  },
  dashboardLeft: {
    flex: 1,
  },
  // Quick Actions
  quickActions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  quickActionItem: {
    alignItems: 'center',
  },
  quickActionIcon: {
    width: 52,
    height: 52,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  quickActionLabel: {
    color: '#71717A',
    fontSize: 12,
    fontWeight: '500',
  },
  // Affiliate Card
  affiliateCard: {
    marginHorizontal: 16,
    backgroundColor: '#141414',
    borderRadius: 16,
    padding: 20,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#1C1C1F',
  },
  affiliateHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  affiliateBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5C518',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 6,
  },
  affiliateBadgeText: {
    color: '#0A0A0A',
    fontSize: 12,
    fontWeight: '700',
  },
  viewAllLink: {
    color: '#F5C518',
    fontSize: 13,
    fontWeight: '600',
  },
  referralCodeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0A0A0A',
    borderRadius: 10,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#1C1C1F',
  },
  referralLabel: {
    color: '#52525B',
    fontSize: 11,
    fontWeight: '500',
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  referralCode: {
    color: '#F5C518',
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: 3,
  },
  copyBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: 'rgba(245, 197, 24, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  affiliateStats: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  affiliateStatItem: {
    flex: 1,
    alignItems: 'center',
  },
  affiliateStatValue: {
    color: '#FAFAFA',
    fontSize: 18,
    fontWeight: '700',
  },
  affiliateStatLabel: {
    color: '#52525B',
    fontSize: 11,
    marginTop: 2,
    fontWeight: '500',
  },
  affiliateStatDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#1C1C1F',
  },
  // Transactions
  transactionsSection: {
    paddingHorizontal: 16,
    marginBottom: 20,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  sectionTitle: {
    color: '#FAFAFA',
    fontSize: 17,
    fontWeight: '700',
  },
  seeAllText: {
    color: '#F5C518',
    fontSize: 13,
    fontWeight: '600',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 40,
    backgroundColor: '#141414',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1C1C1F',
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: '#1C1C1F',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  emptyText: {
    color: '#A1A1AA',
    fontSize: 15,
    fontWeight: '600',
  },
  emptySubtext: {
    color: '#52525B',
    fontSize: 13,
    marginTop: 4,
  },
  // Promo Banner
  promoBanner: {
    marginHorizontal: 16,
    backgroundColor: '#141414',
    borderRadius: 16,
    padding: 24,
    borderWidth: 1,
    borderColor: 'rgba(245, 197, 24, 0.15)',
  },
  promoContent: {},
  promoTitle: {
    color: '#F5C518',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  promoText: {
    color: '#71717A',
    fontSize: 14,
    marginBottom: 16,
    lineHeight: 22,
  },
  promoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5C518',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 8,
    alignSelf: 'flex-start',
    gap: 6,
  },
  promoButtonText: {
    color: '#0A0A0A',
    fontSize: 14,
    fontWeight: '700',
  },
});
