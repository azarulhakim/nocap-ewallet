// Global state management for Nocap app
// Custom implementation to avoid import.meta.env issues with Zustand
import { useEffect, useState, useCallback } from 'react';

export interface User {
  id: string;
  mobile_number: string;
  mykad_number: string;
  full_name: string;
  email?: string;
  profile_photo_url?: string;
  mykad_verified?: boolean;
  mykad_verified_at?: string;
  role: 'member' | 'merchant' | 'admin';
  bank_name?: string;
  bank_account_number?: string;
  referral_code: string;
  referred_by?: string;
  referral_count: number;
  status: string;
  created_at: string;
}


export interface Wallet {
  id: string;
  user_id: string;
  balance: number;
  total_earned: number;
  total_spent: number;
  total_topup: number;
}


export interface Merchant {
  id: string;
  user_id: string;
  business_name: string;
  manager_name: string;
  manager_mykad: string;
  business_mobile: string;
  ssm_certificate_url?: string;
  company_name: string;
  company_registration_number: string;
  business_account_name: string;
  bank_name: string;
  bank_account_number: string;
  commission_rate: number;
  status: string;
  total_sales: number;
  available_balance: number;
  created_at: string;
}

export interface Branch {
  id: string;
  merchant_id: string;
  branch_name: string;
  address?: string;
  qr_code: string;
  qr_payload?: string;
  commission_rate?: number | null;
  is_active: boolean;
  created_at: string;
}



export interface BankAccount {
  id: string;
  merchant_id: string;
  bank_name: string;
  bank_code?: string;
  account_number: string;
  account_holder_name: string;
  nit?: string;
  nit_name?: string;
  swift_code?: string;
  branch_code?: string;
  branch_name?: string;
  is_primary: boolean;
  is_verified: boolean;
  verification_date?: string;
  status: string;
  created_at: string;
  updated_at: string;
}


export interface Transaction {
  id: string;
  user_id: string;
  merchant_id?: string;
  branch_id?: string;
  amount: number;
  platform_commission: number;
  referral_commission: number;
  merchant_amount: number;
  transaction_type: 'payment' | 'topup' | 'commission' | 'withdrawal' | 'transfer';
  status: string;
  reference_number: string;
  description?: string;
  metadata?: {
    type?: 'incoming' | 'outgoing';
    sender_id?: string;
    sender_name?: string;
    recipient_id?: string;
    recipient_name?: string;
    note?: string;
  };
  created_at: string;
  merchant?: Merchant;
  branch?: Branch;
}


export interface WithdrawalRequest {
  id: string;
  merchant_id: string;
  bank_account_id?: string;
  amount: number;
  fee: number;
  net_amount: number;
  bank_name: string;
  bank_account_number: string;
  account_name: string;
  status: 'pending' | 'processing' | 'approved' | 'rejected' | 'completed' | 'failed';
  reference_number?: string;
  transaction_reference?: string;
  admin_notes?: string;
  rejection_reason?: string;
  processed_by?: string;
  processed_at?: string;
  completed_at?: string;
  created_at: string;
  updated_at?: string;
  merchants?: Merchant;
}

export interface WithdrawalHistory {
  id: string;
  withdrawal_id: string;
  previous_status?: string;
  new_status: string;
  changed_by?: string;
  notes?: string;
  created_at: string;
  users?: { full_name: string };
}

interface AppState {
  // Auth state
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  
  // Wallet state
  wallet: Wallet | null;
  
  // Track which user the wallet belongs to (for extra safety)
  walletOwnerId: string | null;
  
  // Merchant state (for merchant users)
  merchant: Merchant | null;
  branches: Branch[];
  bankAccounts: BankAccount[];
  
  // Transactions
  transactions: Transaction[];
  
  // Referrals
  referrals: User[];
  
  // Admin state
  pendingMerchants: Merchant[];
  pendingWithdrawals: WithdrawalRequest[];
  platformCommissionRate: number;
}

interface AppActions {
  setUser: (user: User | null) => void;
  setWallet: (wallet: Wallet | null) => void;
  setMerchant: (merchant: Merchant | null) => void;
  setBranches: (branches: Branch[]) => void;
  setBankAccounts: (bankAccounts: BankAccount[]) => void;
  setTransactions: (transactions: Transaction[]) => void;
  setReferrals: (referrals: User[]) => void;
  setPendingMerchants: (merchants: Merchant[]) => void;
  setPendingWithdrawals: (withdrawals: WithdrawalRequest[]) => void;
  setPlatformCommissionRate: (rate: number) => void;
  setLoading: (loading: boolean) => void;
  logout: () => void;
  resetStore: () => void;
  updateWalletBalance: (amount: number) => void;
  addTransaction: (transaction: Transaction) => void;
  updateMerchantBalance: (amount: number) => void;
  clearUserData: () => void;
  forceWalletRefresh: () => void;
}

type Store = AppState & AppActions;

// Initial state - used for resetting
const initialState: AppState = {
  user: null,
  isAuthenticated: false,
  isLoading: false,
  wallet: null,
  walletOwnerId: null,
  merchant: null,
  branches: [],
  bankAccounts: [],
  transactions: [],
  referrals: [],
  pendingMerchants: [],
  pendingWithdrawals: [],
  platformCommissionRate: 2.5,
};

// Simple global state using a singleton pattern
let globalState: AppState = { ...initialState };

// Track the current user ID to detect user changes
let currentUserId: string | null = null;

// Track if wallet needs refresh
let walletNeedsRefresh: boolean = true;

type Listener = () => void;
const listeners = new Set<Listener>();

const notifyListeners = () => {
  listeners.forEach(listener => listener());
};

// Helper function to completely reset all state
const resetAllState = () => {
  console.log('Store: Resetting all state to initial values');
  currentUserId = null;
  walletNeedsRefresh = true;
  globalState = { ...initialState };
};

// Helper function to clear all user-specific data
const clearUserSpecificData = () => {
  console.log('Store: Clearing all user-specific data');
  walletNeedsRefresh = true;
  globalState = {
    ...globalState,
    wallet: null,
    walletOwnerId: null,
    merchant: null,
    branches: [],
    bankAccounts: [],
    transactions: [],
    referrals: [],
  };
};

// Actions
const createActions = (): AppActions => ({
  setUser: (user: User | null) => {
    const previousUserId = currentUserId;
    const newUserId = user?.id || null;
    
    console.log('Store: setUser called', { previousUserId, newUserId });
    
    // CRITICAL: If user changed (including from one user to another), IMMEDIATELY clear all user-specific data
    if (previousUserId !== newUserId) {
      console.log('Store: User changed from', previousUserId, 'to', newUserId, '- CLEARING ALL DATA');
      
      // Clear user-specific data IMMEDIATELY
      globalState = {
        ...globalState,
        wallet: null,
        walletOwnerId: null,
        merchant: null,
        branches: [],
        bankAccounts: [],
        transactions: [],
        referrals: [],
      };
      
      walletNeedsRefresh = true;
    }
    
    // Update current user ID
    currentUserId = newUserId;
    
    // Set the user in state
    globalState = { ...globalState, user, isAuthenticated: !!user };
    console.log('Store: User set successfully, isAuthenticated:', !!user);
    notifyListeners();
  },
  
  setWallet: (wallet: Wallet | null) => {
    // Allow setting null wallet
    if (wallet === null) {
      console.log('Store: Clearing wallet');
      globalState = { ...globalState, wallet: null, walletOwnerId: null };
      walletNeedsRefresh = true;
      notifyListeners();
      return;
    }
    
    // CRITICAL: Verify the wallet belongs to the current user
    const expectedUserId = globalState.user?.id || currentUserId;
    
    if (!expectedUserId) {
      console.error('Store: Cannot set wallet - no current user');
      return;
    }
    
    if (wallet.user_id !== expectedUserId) {
      console.error('Store: CRITICAL - Wallet user_id mismatch! REJECTING wallet', {
        walletUserId: wallet.user_id,
        expectedUserId: expectedUserId,
        walletBalance: wallet.balance,
      });
      // CRITICAL: Do NOT set the wallet if user_id doesn't match
      return;
    }
    
    const normalizedWallet: Wallet = {
      ...wallet,
      balance: typeof wallet.balance === 'string' ? parseFloat(wallet.balance) : (wallet.balance || 0),
      total_earned: typeof wallet.total_earned === 'string' ? parseFloat(wallet.total_earned) : (wallet.total_earned || 0),
      total_spent: typeof wallet.total_spent === 'string' ? parseFloat(wallet.total_spent) : (wallet.total_spent || 0),
      total_topup: typeof wallet.total_topup === 'string' ? parseFloat(wallet.total_topup) : (wallet.total_topup || 0),
    };

    
    console.log('Store: Setting wallet for user:', normalizedWallet.user_id, 'Balance:', normalizedWallet.balance);
    globalState = { ...globalState, wallet: normalizedWallet, walletOwnerId: normalizedWallet.user_id };
    walletNeedsRefresh = false;
    notifyListeners();
  },

  
  setMerchant: (merchant: Merchant | null) => {
    // Allow setting null merchant
    if (merchant === null) {
      globalState = { ...globalState, merchant: null };
      notifyListeners();
      return;
    }
    
    // Verify the merchant belongs to the current user
    if (globalState.user && merchant.user_id !== globalState.user.id) {
      console.error('Store: Merchant user_id mismatch!');
      return;
    }
    
    globalState = { ...globalState, merchant };
    notifyListeners();
  },
  
  setBranches: (branches: Branch[]) => {
    globalState = { ...globalState, branches };
    notifyListeners();
  },
  
  setBankAccounts: (bankAccounts: BankAccount[]) => {
    globalState = { ...globalState, bankAccounts };
    notifyListeners();
  },
  
  setTransactions: (transactions: Transaction[]) => {
    // Filter transactions to only include those belonging to the current user
    if (globalState.user) {
      const userId = globalState.user.id;
      const filteredTransactions = transactions.filter(tx => tx.user_id === userId);
      if (filteredTransactions.length !== transactions.length) {
        console.warn('Store: Filtered out', transactions.length - filteredTransactions.length, 'transactions that don\'t belong to current user');
      }
      globalState = { ...globalState, transactions: filteredTransactions };
    } else {
      globalState = { ...globalState, transactions: [] };
    }
    notifyListeners();
  },
  
  setReferrals: (referrals: User[]) => {
    globalState = { ...globalState, referrals };
    notifyListeners();
  },
  
  setPendingMerchants: (pendingMerchants: Merchant[]) => {
    globalState = { ...globalState, pendingMerchants };
    notifyListeners();
  },
  
  setPendingWithdrawals: (pendingWithdrawals: WithdrawalRequest[]) => {
    globalState = { ...globalState, pendingWithdrawals };
    notifyListeners();
  },
  
  setPlatformCommissionRate: (platformCommissionRate: number) => {
    globalState = { ...globalState, platformCommissionRate };
    notifyListeners();
  },
  
  setLoading: (isLoading: boolean) => {
    globalState = { ...globalState, isLoading };
    notifyListeners();
  },
  
  logout: () => {
    console.log('Store: Logging out user:', currentUserId);
    resetAllState();
    console.log('Store: All state cleared');
    notifyListeners();
  },
  
  // Explicit reset function for use before login/registration
  resetStore: () => {
    console.log('Store: Explicit store reset requested');
    resetAllState();
    notifyListeners();
  },
  
  updateWalletBalance: (amount: number) => {
    if (globalState.wallet && globalState.user) {
      // Verify wallet belongs to current user before updating
      if (globalState.wallet.user_id !== globalState.user.id) {
        console.error('Store: Wallet user_id mismatch during balance update!');
        return;
      }
      
      globalState = {
        ...globalState,
        wallet: { ...globalState.wallet, balance: globalState.wallet.balance + amount },
      };
      notifyListeners();
    }
  },
  
  addTransaction: (transaction: Transaction) => {
    // Verify transaction belongs to current user
    if (globalState.user && transaction.user_id !== globalState.user.id) {
      console.error('Store: Attempted to add transaction for wrong user');
      return;
    }
    
    globalState = {
      ...globalState,
      transactions: [transaction, ...globalState.transactions],
    };
    notifyListeners();
  },
  
  updateMerchantBalance: (amount: number) => {
    if (globalState.merchant && globalState.user) {
      // Verify merchant belongs to current user
      if (globalState.merchant.user_id !== globalState.user.id) {
        console.error('Store: Merchant user_id mismatch during balance update!');
        return;
      }
      
      globalState = {
        ...globalState,
        merchant: { 
          ...globalState.merchant, 
          available_balance: globalState.merchant.available_balance + amount 
        },
      };
      notifyListeners();
    }
  },
  
  clearUserData: () => {
    console.log('Store: Explicitly clearing user data');
    clearUserSpecificData();
    notifyListeners();
  },
  
  forceWalletRefresh: () => {
    console.log('Store: Forcing wallet refresh');
    walletNeedsRefresh = true;
    globalState = { ...globalState, wallet: null, walletOwnerId: null };
    notifyListeners();
  },
});

const actions = createActions();

// Hook to use the store - mimics Zustand's API
export function useAppStore(): Store;
export function useAppStore<T>(selector: (state: Store) => T): T;
export function useAppStore<T>(selector?: (state: Store) => T): T | Store {
  const [, forceUpdate] = useState(0);
  
  useEffect(() => {
    const listener = () => forceUpdate(n => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  
  const store: Store = { ...globalState, ...actions };
  
  if (selector) {
    return selector(store);
  }
  
  return store;
}

// Export getState for non-hook usage
export const getAppState = (): Store => ({ ...globalState, ...actions });

// Helper function to verify current wallet belongs to current user
export const verifyWalletOwnership = (): boolean => {
  if (!globalState.wallet || !globalState.user) {
    return false;
  }
  return globalState.wallet.user_id === globalState.user.id && 
         globalState.walletOwnerId === globalState.user.id;
};

// Helper function to get current user ID safely
export const getCurrentUserId = (): string | null => {
  return globalState.user?.id || null;
};

// Helper to check if user is authenticated
export const isUserAuthenticated = (): boolean => {
  return globalState.isAuthenticated && !!globalState.user;
};

// Helper to check if wallet needs refresh
export const doesWalletNeedRefresh = (): boolean => {
  return walletNeedsRefresh || !globalState.wallet || 
         (globalState.user && globalState.wallet?.user_id !== globalState.user.id);
};

// Export reset function for external use (login/registration)
export const resetStoreState = () => {
  resetAllState();
  notifyListeners();
};
