import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';

interface WalletCardProps {
  balance: number;
  totalEarned?: number;
  totalSpent?: number;
  onTopUp?: () => void;
  onHistory?: () => void;
  showActions?: boolean;
}

export const WalletCard: React.FC<WalletCardProps> = ({
  balance,
  totalEarned = 0,
  totalSpent = 0,
  onTopUp,
  onHistory,
  showActions = true,
}) => {
  return (
    <View style={styles.container}>
      {/* Top accent line */}
      <View style={styles.accentLine} />
      
      <View style={styles.header}>
        <View style={styles.logoContainer}>
          <Text style={styles.logo}>NOCAP</Text>
          <View style={styles.dot} />
          <Text style={styles.walletLabel}>WALLET</Text>
        </View>
        <View style={styles.walletIcon}>
          <Ionicons name="wallet" size={20} color="#F5C518" />
        </View>
      </View>

      <View style={styles.balanceSection}>
        <Text style={styles.balanceLabel}>Available Balance</Text>
        <Text style={styles.balanceAmount}>{formatCurrency(balance)}</Text>
      </View>

      <View style={styles.statsRow}>
        <View style={styles.statItem}>
          <View style={styles.statIconWrap}>
            <Ionicons name="arrow-down" size={12} color="#22C55E" />
          </View>
          <View>
            <Text style={styles.statLabel}>Earned</Text>
            <Text style={styles.statValue}>{formatCurrency(totalEarned)}</Text>
          </View>
        </View>
        <View style={styles.statDivider} />
        <View style={styles.statItem}>
          <View style={[styles.statIconWrap, { backgroundColor: 'rgba(239, 68, 68, 0.1)' }]}>
            <Ionicons name="arrow-up" size={12} color="#EF4444" />
          </View>
          <View>
            <Text style={styles.statLabel}>Spent</Text>
            <Text style={styles.statValue}>{formatCurrency(totalSpent)}</Text>
          </View>
        </View>
      </View>

      {showActions && (
        <View style={styles.actions}>
          <TouchableOpacity style={styles.actionButton} onPress={onTopUp}>
            <Ionicons name="add" size={18} color="#0A0A0A" />
            <Text style={styles.actionText}>Top Up</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.actionButtonOutline} onPress={onHistory}>
            <Ionicons name="time" size={18} color="#F5C518" />
            <Text style={styles.actionTextOutline}>History</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#141414',
    borderRadius: 16,
    padding: 24,
    marginHorizontal: SPACING.md,
    marginVertical: SPACING.sm,
    borderWidth: 1,
    borderColor: '#1C1C1F',
    overflow: 'hidden',
  },
  accentLine: {
    position: 'absolute',
    top: 0,
    left: 24,
    right: 24,
    height: 2,
    backgroundColor: '#F5C518',
    borderRadius: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  logoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logo: {
    color: '#FAFAFA',
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 3,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#F5C518',
    marginHorizontal: 8,
  },
  walletLabel: {
    color: '#52525B',
    fontSize: 11,
    letterSpacing: 2,
    fontWeight: '600',
  },
  walletIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: 'rgba(245, 197, 24, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  balanceSection: {
    marginBottom: 24,
  },
  balanceLabel: {
    color: '#52525B',
    fontSize: 13,
    marginBottom: 6,
    fontWeight: '500',
  },
  balanceAmount: {
    color: '#FAFAFA',
    fontSize: 36,
    fontWeight: '800',
    letterSpacing: -1,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
    paddingTop: 20,
    borderTopWidth: 1,
    borderTopColor: '#1C1C1F',
  },
  statItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  statIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 7,
    backgroundColor: 'rgba(34, 197, 94, 0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#1C1C1F',
    marginHorizontal: 16,
  },
  statLabel: {
    color: '#52525B',
    fontSize: 11,
    fontWeight: '500',
  },
  statValue: {
    color: '#D4D4D8',
    fontSize: 14,
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F5C518',
    paddingVertical: 12,
    borderRadius: 10,
    gap: 6,
  },
  actionText: {
    color: '#0A0A0A',
    fontSize: 14,
    fontWeight: '700',
  },
  actionButtonOutline: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#27272A',
    gap: 6,
  },
  actionTextOutline: {
    color: '#F5C518',
    fontSize: 14,
    fontWeight: '700',
  },
});

export default WalletCard;
