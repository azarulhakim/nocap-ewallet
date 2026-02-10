import { useEffect, useRef, useCallback } from 'react';
import { supabase } from './supabase';
import { useAppStore, Wallet, Transaction } from './store';
import { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js';

type SubscriptionType = 'wallet' | 'transactions' | 'notifications';

interface UseRealtimeSubscriptionOptions {
  userId: string | undefined;
  enabled?: boolean;
  onWalletChange?: (wallet: Wallet) => void;
  onTransactionChange?: (transaction: Transaction, eventType: 'INSERT' | 'UPDATE' | 'DELETE') => void;
  onNotificationChange?: (count: number) => void;
}

interface SubscriptionState {
  wallet: RealtimeChannel | null;
  transactions: RealtimeChannel | null;
  notifications: RealtimeChannel | null;
}

export function useRealtimeSubscription(options: UseRealtimeSubscriptionOptions) {
  const {
    userId,
    enabled = true,
    onWalletChange,
    onTransactionChange,
    onNotificationChange,
  } = options;

  const { setWallet, setTransactions, transactions } = useAppStore();
  const subscriptionsRef = useRef<SubscriptionState>({
    wallet: null,
    transactions: null,
    notifications: null,
  });
  const mountedRef = useRef(true);

  // Handle wallet changes
  const handleWalletChange = useCallback(
    (payload: RealtimePostgresChangesPayload<any>) => {
      if (!mountedRef.current) return;

      const newWallet = payload.new as Wallet;
      
      // Verify this wallet belongs to the current user
      if (newWallet && newWallet.user_id === userId) {
        console.log('Real-time: Wallet updated, new balance:', newWallet.balance);
        setWallet(newWallet);
        onWalletChange?.(newWallet);
      }
    },
    [userId, setWallet, onWalletChange]
  );

  // Handle transaction changes
  const handleTransactionChange = useCallback(
    (payload: RealtimePostgresChangesPayload<any>) => {
      if (!mountedRef.current) return;

      const eventType = payload.eventType as 'INSERT' | 'UPDATE' | 'DELETE';
      const newTransaction = payload.new as Transaction;
      const oldTransaction = payload.old as Transaction;

      // Verify this transaction belongs to the current user
      const transaction = newTransaction || oldTransaction;
      if (transaction && transaction.user_id !== userId) {
        return;
      }

      console.log('Real-time: Transaction', eventType, transaction?.id);

      if (eventType === 'INSERT' && newTransaction) {
        // Add new transaction to the beginning of the list
        setTransactions([newTransaction, ...transactions.filter(t => t.id !== newTransaction.id)]);
        onTransactionChange?.(newTransaction, eventType);
      } else if (eventType === 'UPDATE' && newTransaction) {
        // Update existing transaction
        setTransactions(
          transactions.map(t => (t.id === newTransaction.id ? newTransaction : t))
        );
        onTransactionChange?.(newTransaction, eventType);
      } else if (eventType === 'DELETE' && oldTransaction) {
        // Remove deleted transaction
        setTransactions(transactions.filter(t => t.id !== oldTransaction.id));
        onTransactionChange?.(oldTransaction, eventType);
      }
    },
    [userId, transactions, setTransactions, onTransactionChange]
  );

  // Handle notification changes
  const handleNotificationChange = useCallback(
    async (payload: RealtimePostgresChangesPayload<any>) => {
      if (!mountedRef.current || !userId) return;

      const notification = payload.new as any;
      
      // Verify this notification belongs to the current user
      if (notification && notification.user_id !== userId) {
        return;
      }

      console.log('Real-time: Notification change detected');

      // Fetch updated unread count
      try {
        const { count, error } = await supabase
          .from('push_notifications')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('read', false);

        if (!error && count !== null) {
          onNotificationChange?.(count);
        }
      } catch (e) {
        console.error('Error fetching notification count:', e);
      }
    },
    [userId, onNotificationChange]
  );

  // Subscribe to wallet changes
  const subscribeToWallet = useCallback(() => {
    if (!userId || subscriptionsRef.current.wallet) return;

    console.log('Real-time: Subscribing to wallet changes for user:', userId);

    const channel = supabase
      .channel(`wallet-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'wallets',
          filter: `user_id=eq.${userId}`,
        },
        handleWalletChange
      )
      .subscribe((status) => {
        console.log('Real-time: Wallet subscription status:', status);
      });

    subscriptionsRef.current.wallet = channel;
  }, [userId, handleWalletChange]);

  // Subscribe to transaction changes
  const subscribeToTransactions = useCallback(() => {
    if (!userId || subscriptionsRef.current.transactions) return;

    console.log('Real-time: Subscribing to transaction changes for user:', userId);

    const channel = supabase
      .channel(`transactions-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'transactions',
          filter: `user_id=eq.${userId}`,
        },
        handleTransactionChange
      )
      .subscribe((status) => {
        console.log('Real-time: Transactions subscription status:', status);
      });

    subscriptionsRef.current.transactions = channel;
  }, [userId, handleTransactionChange]);

  // Subscribe to notification changes
  const subscribeToNotifications = useCallback(() => {
    if (!userId || subscriptionsRef.current.notifications) return;

    console.log('Real-time: Subscribing to notification changes for user:', userId);

    const channel = supabase
      .channel(`notifications-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'push_notifications',
          filter: `user_id=eq.${userId}`,
        },
        handleNotificationChange
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'push_notifications',
          filter: `user_id=eq.${userId}`,
        },
        handleNotificationChange
      )
      .subscribe((status) => {
        console.log('Real-time: Notifications subscription status:', status);
      });

    subscriptionsRef.current.notifications = channel;
  }, [userId, handleNotificationChange]);

  // Unsubscribe from all channels
  const unsubscribeAll = useCallback(() => {
    console.log('Real-time: Unsubscribing from all channels');

    Object.entries(subscriptionsRef.current).forEach(([key, channel]) => {
      if (channel) {
        supabase.removeChannel(channel);
        subscriptionsRef.current[key as keyof SubscriptionState] = null;
      }
    });
  }, []);

  // Setup subscriptions when enabled and userId is available
  useEffect(() => {
    mountedRef.current = true;

    if (!enabled || !userId) {
      unsubscribeAll();
      return;
    }

    // Subscribe to all channels
    subscribeToWallet();
    subscribeToTransactions();
    subscribeToNotifications();

    // Cleanup on unmount or when dependencies change
    return () => {
      mountedRef.current = false;
      unsubscribeAll();
    };
  }, [enabled, userId, subscribeToWallet, subscribeToTransactions, subscribeToNotifications, unsubscribeAll]);

  // Return control functions
  return {
    unsubscribeAll,
    resubscribe: () => {
      unsubscribeAll();
      if (enabled && userId) {
        subscribeToWallet();
        subscribeToTransactions();
        subscribeToNotifications();
      }
    },
  };
}

// Simplified hook for just wallet updates
export function useWalletRealtime(userId: string | undefined, onUpdate?: (wallet: Wallet) => void) {
  const { setWallet } = useAppStore();
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!userId) return;

    console.log('useWalletRealtime: Setting up subscription for user:', userId);

    const channel = supabase
      .channel(`wallet-simple-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'wallets',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const newWallet = payload.new as Wallet;
          if (newWallet && newWallet.user_id === userId) {
            console.log('useWalletRealtime: Wallet updated, balance:', newWallet.balance);
            setWallet(newWallet);
            onUpdate?.(newWallet);
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [userId, setWallet, onUpdate]);
}

// Simplified hook for transaction updates
export function useTransactionsRealtime(
  userId: string | undefined,
  onInsert?: (transaction: Transaction) => void
) {
  const { transactions, setTransactions } = useAppStore();
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!userId) return;

    console.log('useTransactionsRealtime: Setting up subscription for user:', userId);

    const channel = supabase
      .channel(`transactions-simple-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'transactions',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const newTransaction = payload.new as Transaction;
          if (newTransaction && newTransaction.user_id === userId) {
            console.log('useTransactionsRealtime: New transaction:', newTransaction.id);
            setTransactions([newTransaction, ...transactions.filter(t => t.id !== newTransaction.id)]);
            onInsert?.(newTransaction);
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'transactions',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          const updatedTransaction = payload.new as Transaction;
          if (updatedTransaction && updatedTransaction.user_id === userId) {
            console.log('useTransactionsRealtime: Transaction updated:', updatedTransaction.id);
            setTransactions(
              transactions.map(t => (t.id === updatedTransaction.id ? updatedTransaction : t))
            );
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [userId, transactions, setTransactions, onInsert]);
}

// Hook for notification count updates
export function useNotificationCountRealtime(
  userId: string | undefined,
  onCountChange?: (count: number) => void
) {
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!userId) return;

    console.log('useNotificationCountRealtime: Setting up subscription for user:', userId);

    const fetchCount = async () => {
      try {
        const { count, error } = await supabase
          .from('push_notifications')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId)
          .eq('read', false);

        if (!error && count !== null) {
          onCountChange?.(count);
        }
      } catch (e) {
        console.error('Error fetching notification count:', e);
      }
    };

    const channel = supabase
      .channel(`notifications-count-${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'push_notifications',
          filter: `user_id=eq.${userId}`,
        },
        () => {
          fetchCount();
        }
      )
      .subscribe();

    channelRef.current = channel;

    // Initial fetch
    fetchCount();

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [userId, onCountChange]);
}

// Hook for merchant payment request updates
export function usePaymentRequestRealtime(
  merchantId: string | undefined,
  onPaymentReceived?: (paymentRequest: any) => void
) {
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!merchantId) return;

    console.log('usePaymentRequestRealtime: Setting up subscription for merchant:', merchantId);

    const channel = supabase
      .channel(`payment-requests-${merchantId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'payment_requests',
          filter: `merchant_id=eq.${merchantId}`,
        },
        (payload) => {
          const updatedRequest = payload.new as any;
          if (updatedRequest && updatedRequest.status === 'paid') {
            console.log('usePaymentRequestRealtime: Payment received:', updatedRequest.id);
            onPaymentReceived?.(updatedRequest);
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [merchantId, onPaymentReceived]);
}

// Hook for merchant transaction updates (incoming payments)
export function useMerchantTransactionsRealtime(
  merchantId: string | undefined,
  onNewPayment?: (transaction: any) => void
) {
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!merchantId) return;

    console.log('useMerchantTransactionsRealtime: Setting up subscription for merchant:', merchantId);

    const channel = supabase
      .channel(`merchant-transactions-${merchantId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'transactions',
          filter: `merchant_id=eq.${merchantId}`,
        },
        (payload) => {
          const newTransaction = payload.new as any;
          if (newTransaction && newTransaction.transaction_type === 'payment') {
            console.log('useMerchantTransactionsRealtime: New payment:', newTransaction.id);
            onNewPayment?.(newTransaction);
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [merchantId, onNewPayment]);
}

// Hook for merchant balance updates
export function useMerchantBalanceRealtime(
  merchantId: string | undefined,
  onBalanceChange?: (merchant: any) => void
) {
  const { setMerchant } = useAppStore();
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!merchantId) return;

    console.log('useMerchantBalanceRealtime: Setting up subscription for merchant:', merchantId);

    const channel = supabase
      .channel(`merchant-balance-${merchantId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'merchants',
          filter: `id=eq.${merchantId}`,
        },
        (payload) => {
          const updatedMerchant = payload.new as any;
          if (updatedMerchant) {
            console.log('useMerchantBalanceRealtime: Merchant updated, balance:', updatedMerchant.available_balance);
            setMerchant(updatedMerchant);
            onBalanceChange?.(updatedMerchant);
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [merchantId, setMerchant, onBalanceChange]);
}

// Hook for withdrawal status updates
export function useWithdrawalRealtime(
  merchantId: string | undefined,
  onStatusChange?: (withdrawal: any) => void
) {
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!merchantId) return;

    console.log('useWithdrawalRealtime: Setting up subscription for merchant:', merchantId);

    const channel = supabase
      .channel(`withdrawals-${merchantId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'withdrawals',
          filter: `merchant_id=eq.${merchantId}`,
        },
        (payload) => {
          const updatedWithdrawal = payload.new as any;
          if (updatedWithdrawal) {
            console.log('useWithdrawalRealtime: Withdrawal status changed:', updatedWithdrawal.status);
            onStatusChange?.(updatedWithdrawal);
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [merchantId, onStatusChange]);
}

// Hook for admin withdrawal updates
export function useAdminWithdrawalsRealtime(
  enabled: boolean,
  onNewRequest?: (withdrawal: any) => void,
  onStatusChange?: (withdrawal: any) => void
) {
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!enabled) return;

    console.log('useAdminWithdrawalsRealtime: Setting up subscription');

    const channel = supabase
      .channel('admin-withdrawals')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'withdrawals',
        },
        (payload) => {
          const newWithdrawal = payload.new as any;
          console.log('useAdminWithdrawalsRealtime: New withdrawal request:', newWithdrawal.id);
          onNewRequest?.(newWithdrawal);
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'withdrawals',
        },
        (payload) => {
          const updatedWithdrawal = payload.new as any;
          console.log('useAdminWithdrawalsRealtime: Withdrawal updated:', updatedWithdrawal.id);
          onStatusChange?.(updatedWithdrawal);
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [enabled, onNewRequest, onStatusChange]);
}

// Hook for referral commission updates
export function useReferralCommissionsRealtime(
  userId: string | undefined,
  onNewCommission?: (commission: any) => void
) {
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!userId) return;

    console.log('useReferralCommissionsRealtime: Setting up subscription for user:', userId);

    const channel = supabase
      .channel(`referral-commissions-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'referral_commissions',
          filter: `earner_id=eq.${userId}`,
        },
        (payload) => {
          const newCommission = payload.new as any;
          if (newCommission && newCommission.level > 0) {
            console.log('useReferralCommissionsRealtime: New commission earned:', newCommission.amount);
            onNewCommission?.(newCommission);
          }
        }
      )
      .subscribe();

    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [userId, onNewCommission]);
}
