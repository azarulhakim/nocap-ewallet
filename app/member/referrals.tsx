import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Alert,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, MAX_REFERRALS } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore, User } from '../lib/store';
import { safeShare, copyToClipboard } from '../lib/shareUtils';
import { useReferralCommissionsRealtime } from '../lib/useRealtimeSubscription';

interface CommissionEarning {
  id: string;
  transaction_id: string;
  payer_id: string;
  level: number;
  amount: number;
  percentage: number;
  status: string;
  created_at: string;
  payer?: {
    full_name: string;
  };
  merchant?: {
    business_name: string;
  };
}

export default function ReferralsScreen() {
  const { user, wallet, referrals, setReferrals } = useAppStore();
  const [totalEarnings, setTotalEarnings] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [recentCommissions, setRecentCommissions] = useState<CommissionEarning[]>([]);

  // Real-time subscription for new commissions
  useReferralCommissionsRealtime(user?.id, (newCommission) => {
    console.log('Real-time: New commission earned:', newCommission.amount);
    
    // Add to recent commissions
    setRecentCommissions(prev => [newCommission, ...prev.slice(0, 9)]);
    
    // Update total earnings
    setTotalEarnings(prev => prev + newCommission.amount);
    
    // Show alert
    Alert.alert(
      'Commission Earned!',
      `You earned ${formatCurrency(newCommission.amount)} from a Level ${newCommission.level} referral purchase!`,
      [{ text: 'Awesome!' }]
    );
  });

  useEffect(() => {
    fetchReferrals();
    fetchCommissions();
  }, [user]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([fetchReferrals(), fetchCommissions()]);
    setRefreshing(false);
  };

  const fetchReferrals = async () => {
    if (!user) return;

    try {
      // Fetch referred users
      const { data: referredUsers } = await supabase
        .from('users')
        .select('*')
        .eq('referred_by', user.id);

      if (referredUsers) {
        setReferrals(referredUsers);
      }
    } catch (error) {
      console.error('Fetch referrals error:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchCommissions = async () => {
    if (!user) return;

    try {
      // Fetch commission earnings from new table
      const { data: commissions, error } = await supabase
        .from('referral_commissions')
        .select(`
          *,
          transactions:transaction_id (
            merchants:merchant_id (business_name)
          )
        `)
        .eq('earner_id', user.id)
        .gt('level', 0) // Only get referral commissions, not self-commissions
        .order('created_at', { ascending: false })
        .limit(20);

      if (commissions && !error) {
        // Calculate total earnings
        const total = commissions.reduce((sum, c) => sum + (parseFloat(c.amount as any) || 0), 0);
        setTotalEarnings(total);
        setRecentCommissions(commissions);
      }
    } catch (error) {
      console.error('Fetch commissions error:', error);
    }
  };



  const copyReferralCode = async () => {
    if (user?.referral_code) {
      await copyToClipboard(user.referral_code, 'Referral code copied to clipboard');
    }
  };

  const shareReferralCode = async () => {
    if (!user?.referral_code) return;

    await safeShare({
      message: `Join Nocap and earn rewards on every purchase! Use my referral code: ${user.referral_code}\n\nDownload the app now!`,
      title: 'Share Referral Code',
      fallbackMessage: 'Your referral code has been copied. Share it with friends to earn rewards!',
    });
  };


  const remainingReferrals = MAX_REFERRALS - (user?.referral_count || 0);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Referrals</Text>
        <Text style={styles.subtitle}>
          Earn commissions when your referrals make purchases
        </Text>
      </View>

      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Stats Cards */}
        <View style={styles.statsContainer}>
          <View style={styles.statCard}>
            <Ionicons name="people" size={28} color={COLORS.secondary} />
            <Text style={styles.statValue}>{referrals.length}</Text>
            <Text style={styles.statLabel}>Total Referrals</Text>
          </View>
          <View style={styles.statCard}>
            <Ionicons name="cash" size={28} color={COLORS.success} />
            <Text style={styles.statValue}>{formatCurrency(totalEarnings)}</Text>
            <Text style={styles.statLabel}>Total Earned</Text>
          </View>
          <View style={styles.statCard}>
            <Ionicons name="ticket" size={28} color={COLORS.info} />
            <Text style={styles.statValue}>{remainingReferrals}</Text>
            <Text style={styles.statLabel}>Slots Left</Text>
          </View>
        </View>

        {/* Referral Code Card */}
        <View style={styles.referralCodeCard}>
          <Text style={styles.referralCodeLabel}>Your Referral Code</Text>
          <View style={styles.referralCodeContainer}>
            <Text style={styles.referralCode}>{user?.referral_code || 'N/A'}</Text>
          </View>
          <View style={styles.referralActions}>
            <TouchableOpacity style={styles.referralActionButton} onPress={copyReferralCode}>
              <Ionicons name="copy" size={20} color={COLORS.secondary} />
              <Text style={styles.referralActionText}>Copy</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.referralActionButton} onPress={shareReferralCode}>
              <Ionicons name="share-social" size={20} color={COLORS.secondary} />
              <Text style={styles.referralActionText}>Share</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.progressContainer}>
            <View style={styles.progressBar}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${((user?.referral_count || 0) / MAX_REFERRALS) * 100}%` },
                ]}
              />
            </View>
            <Text style={styles.progressText}>
              {user?.referral_count || 0} / {MAX_REFERRALS} referrals used
            </Text>
          </View>
        </View>

        {/* How It Works */}
        <View style={styles.howItWorksSection}>
          <Text style={styles.sectionTitle}>How It Works</Text>
          <View style={styles.howItWorksCard}>
            <View style={styles.howItWorksItem}>
              <View style={styles.howItWorksIcon}>
                <Ionicons name="share" size={24} color={COLORS.secondary} />
              </View>
              <View style={styles.howItWorksContent}>
                <Text style={styles.howItWorksTitle}>Share Your Code</Text>
                <Text style={styles.howItWorksText}>
                  Share your unique referral code with friends and family
                </Text>
              </View>
            </View>
            <View style={styles.howItWorksDivider} />
            <View style={styles.howItWorksItem}>
              <View style={styles.howItWorksIcon}>
                <Ionicons name="person-add" size={24} color={COLORS.secondary} />
              </View>
              <View style={styles.howItWorksContent}>
                <Text style={styles.howItWorksTitle}>They Sign Up</Text>
                <Text style={styles.howItWorksText}>
                  When they register using your code, they become your referral
                </Text>
              </View>
            </View>
            <View style={styles.howItWorksDivider} />
            <View style={styles.howItWorksItem}>
              <View style={styles.howItWorksIcon}>
                <Ionicons name="wallet" size={24} color={COLORS.secondary} />
              </View>
              <View style={styles.howItWorksContent}>
                <Text style={styles.howItWorksTitle}>Earn Commissions</Text>
                <Text style={styles.howItWorksText}>
                  Earn a percentage of every purchase they make at merchants
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Referrals List */}
        <View style={styles.referralsListSection}>
          <Text style={styles.sectionTitle}>Your Referrals</Text>
          {referrals.length > 0 ? (
            referrals.map((referral, index) => (
              <View key={referral.id} style={styles.referralItem}>
                <View style={styles.referralAvatar}>
                  <Text style={styles.referralAvatarText}>
                    {referral.full_name.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={styles.referralInfo}>
                  <Text style={styles.referralName}>{referral.full_name}</Text>
                  <Text style={styles.referralDate}>
                    Joined {new Date(referral.created_at).toLocaleDateString()}
                  </Text>
                </View>
                <View style={styles.referralStatus}>
                  <Ionicons
                    name={referral.status === 'active' ? 'checkmark-circle' : 'time'}
                    size={20}
                    color={referral.status === 'active' ? COLORS.success : COLORS.warning}
                  />
                </View>
              </View>
            ))
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="people" size={48} color={COLORS.textMuted} />
              <Text style={styles.emptyText}>No referrals yet</Text>
              <Text style={styles.emptySubtext}>
                Share your referral code to start earning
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
    marginBottom: SPACING.xs,
  },
  subtitle: {
    color: COLORS.textSecondary,
    fontSize: 16,
  },
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    marginVertical: SPACING.md,
  },
  statCard: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    alignItems: 'center',
    marginHorizontal: SPACING.xs,
  },
  statValue: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
    marginTop: SPACING.sm,
  },
  statLabel: {
    color: COLORS.textSecondary,
    fontSize: 11,
    marginTop: SPACING.xs,
    textAlign: 'center',
  },
  referralCodeCard: {
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg,
    marginBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.secondary + '30',
  },
  referralCodeLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  referralCodeContainer: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  referralCode: {
    color: COLORS.secondary,
    fontSize: 32,
    fontWeight: '800',
    letterSpacing: 4,
  },
  referralActions: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  referralActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginHorizontal: SPACING.sm,
  },
  referralActionText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  progressContainer: {
    marginTop: SPACING.sm,
  },
  progressBar: {
    height: 8,
    backgroundColor: COLORS.surface,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.secondary,
    borderRadius: 4,
  },
  progressText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  howItWorksSection: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  howItWorksCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
  },
  howItWorksItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
  },
  howItWorksIcon: {
    width: 48,
    height: 48,
    borderRadius: BORDER_RADIUS.md,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  howItWorksContent: {
    flex: 1,
  },
  howItWorksTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 2,
  },
  howItWorksText: {
    color: COLORS.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  howItWorksDivider: {
    height: 1,
    backgroundColor: COLORS.border,
    marginVertical: SPACING.sm,
    marginLeft: 64,
  },
  referralsListSection: {
    paddingHorizontal: SPACING.lg,
  },
  referralItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  referralAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.secondary + '30',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  referralAvatarText: {
    color: COLORS.secondary,
    fontSize: 18,
    fontWeight: '700',
  },
  referralInfo: {
    flex: 1,
  },
  referralName: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  referralDate: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  referralStatus: {
    padding: SPACING.xs,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: SPACING.xl,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
  },
  emptyText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginTop: SPACING.md,
  },
  emptySubtext: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.xs,
  },
});
