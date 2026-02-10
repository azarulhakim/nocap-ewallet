import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency, formatDate } from '../lib/constants';

interface TransactionItemProps {
  type: 'payment' | 'topup' | 'commission' | 'withdrawal' | 'transfer';
  amount: number;
  description?: string;
  date: string;
  status: string;
  merchantName?: string;
  metadata?: {
    type?: 'incoming' | 'outgoing';
    sender_name?: string;
    recipient_name?: string;
    note?: string;
  };
  onPress?: () => void;
}

export const TransactionItem: React.FC<TransactionItemProps> = ({
  type,
  amount,
  description,
  date,
  status,
  merchantName,
  metadata,
  onPress,
}) => {
  const isIncomingTransfer = type === 'transfer' && metadata?.type === 'incoming';
  const isOutgoingTransfer = type === 'transfer' && metadata?.type === 'outgoing';

  const getIcon = (): keyof typeof Ionicons.glyphMap => {
    switch (type) {
      case 'payment': return 'card';
      case 'topup': return 'add-circle';
      case 'commission': return 'trending-up';
      case 'withdrawal': return 'arrow-down-circle';
      case 'transfer': return isIncomingTransfer ? 'arrow-down' : 'arrow-up';
      default: return 'swap-horizontal';
    }
  };

  const getIconColor = (): string => {
    switch (type) {
      case 'payment': return '#EF4444';
      case 'topup': return '#22C55E';
      case 'commission': return '#F5C518';
      case 'withdrawal': return '#3B82F6';
      case 'transfer': return isIncomingTransfer ? '#22C55E' : '#3B82F6';
      default: return '#71717A';
    }
  };

  const getAmountColor = (): string => {
    if (type === 'payment' || type === 'withdrawal' || isOutgoingTransfer) {
      return '#EF4444';
    }
    return '#22C55E';
  };

  const getAmountPrefix = (): string => {
    if (type === 'payment' || type === 'withdrawal' || isOutgoingTransfer) {
      return '-';
    }
    return '+';
  };

  const getTitle = (): string => {
    switch (type) {
      case 'payment': return merchantName || 'Payment';
      case 'topup': return 'Wallet Top Up';
      case 'commission': return 'Affiliate Commission';
      case 'withdrawal': return 'Withdrawal';
      case 'transfer':
        if (isIncomingTransfer) return `From ${metadata?.sender_name || 'User'}`;
        return `To ${metadata?.recipient_name || 'User'}`;
      default: return 'Transaction';
    }
  };

  return (
    <TouchableOpacity
      style={styles.container}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
    >
      <View style={[styles.iconContainer, { backgroundColor: getIconColor() + '15' }]}>
        <Ionicons name={getIcon()} size={20} color={getIconColor()} />
      </View>
      <View style={styles.details}>
        <Text style={styles.title}>{getTitle()}</Text>
        <Text style={styles.description}>
          {description || formatDate(date)}
        </Text>
        {status !== 'completed' && (
          <View style={[styles.statusBadge, status === 'pending' && styles.pendingBadge]}>
            <Text style={[styles.statusText, status === 'pending' && styles.pendingText]}>
              {status.toUpperCase()}
            </Text>
          </View>
        )}
      </View>
      <Text style={[styles.amount, { color: getAmountColor() }]}>
        {getAmountPrefix()}{formatCurrency(amount)}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#141414',
    borderRadius: 12,
    padding: 14,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#1C1C1F',
  },
  iconContainer: {
    width: 42,
    height: 42,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  details: {
    flex: 1,
  },
  title: {
    color: '#FAFAFA',
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 2,
  },
  description: {
    color: '#52525B',
    fontSize: 12,
  },
  amount: {
    fontSize: 15,
    fontWeight: '700',
  },
  statusBadge: {
    backgroundColor: 'rgba(34, 197, 94, 0.1)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  pendingBadge: {
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
  },
  statusText: {
    color: '#22C55E',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  pendingText: {
    color: '#F59E0B',
  },
});

export default TransactionItem;
