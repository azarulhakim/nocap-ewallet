// Wallet utility functions for automatic wallet creation and management
import { supabase } from './supabase';
import { Wallet } from './store';

// Helper function to add delay
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

// Helper for fetch with timeout
const fetchWithTimeout = async <T>(
  operation: () => Promise<T>,
  timeoutMs: number = 15000
): Promise<T> => {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(new Error('Operation timed out'));
    }, timeoutMs);

    operation()
      .then((result) => {
        clearTimeout(timeoutId);
        resolve(result);
      })
      .catch((error) => {
        clearTimeout(timeoutId);
        reject(error);
      });
  });
};

/**
 * Ensures a wallet exists for the given user.
 * If a wallet doesn't exist, it creates one with initial balance of 0.
 * @param userId - The user ID to check/create wallet for
 * @returns The wallet data or null if creation failed
 */
export async function ensureWalletExists(userId: string): Promise<Wallet | null> {
  // Validate userId is provided and not empty
  if (!userId || typeof userId !== 'string' || userId.trim() === '') {
    console.error('ensureWalletExists: Invalid userId provided:', userId);
    return null;
  }

  const trimmedUserId = userId.trim();
  console.log('ensureWalletExists: Checking wallet for user:', trimmedUserId);

  // Add initial delay to avoid race conditions after login
  await delay(200);

  try {
    // First, try to fetch existing wallet with timeout
    const fetchResult = await fetchWithTimeout(async () => {
      return await supabase
        .from('wallets')
        .select('*')
        .eq('user_id', trimmedUserId)
        .maybeSingle();
    }, 20000);

    const { data: existingWallet, error: fetchError } = fetchResult;

    if (fetchError) {
      console.error('ensureWalletExists: Error fetching wallet:', fetchError.message);
      // Don't return null immediately - try to create wallet anyway
    }

    // If wallet exists, verify it belongs to the correct user
    if (existingWallet) {
      if (existingWallet.user_id !== trimmedUserId) {
        console.error('ensureWalletExists: CRITICAL - Wallet user_id mismatch!', {
          expected: trimmedUserId,
          received: existingWallet.user_id,
        });
        return null;
      }
      
      console.log('ensureWalletExists: Found existing wallet:', {
        walletId: existingWallet.id,
        userId: existingWallet.user_id,
        balance: existingWallet.balance,
      });
      return existingWallet as Wallet;
    }

    // Wallet doesn't exist, create one with 0 balance
    console.log('ensureWalletExists: Creating new wallet for user:', trimmedUserId);
    
    // Add delay before insert to avoid race conditions
    await delay(300);
    
    const createResult = await fetchWithTimeout(async () => {
      return await supabase
        .from('wallets')
        .insert({
          user_id: trimmedUserId,
          balance: 0,
          total_earned: 0,
          total_spent: 0,
        })
        .select()
        .single();
    }, 20000);

    const { data: newWallet, error: createError } = createResult;

    if (createError) {
      // If creation failed due to duplicate, try fetching again
      if (createError.code === '23505') {
        console.log('ensureWalletExists: Wallet already exists (race condition), fetching...');
        await delay(500);
        
        const retryResult = await fetchWithTimeout(async () => {
          return await supabase
            .from('wallets')
            .select('*')
            .eq('user_id', trimmedUserId)
            .single();
        }, 15000);
        
        const { data: retryWallet } = retryResult;
        
        if (retryWallet && retryWallet.user_id === trimmedUserId) {
          return retryWallet as Wallet;
        }
      }
      console.error('ensureWalletExists: Error creating wallet:', createError.message);
      return null;
    }

    // Verify the created wallet belongs to the correct user
    if (newWallet && newWallet.user_id !== trimmedUserId) {
      console.error('ensureWalletExists: CRITICAL - Created wallet has wrong user_id!');
      return null;
    }

    console.log('ensureWalletExists: Wallet created successfully:', {
      walletId: newWallet.id,
      userId: newWallet.user_id,
      balance: newWallet.balance,
    });
    return newWallet as Wallet;
  } catch (error: any) {
    console.error('ensureWalletExists: Unexpected error:', error?.message || error);
    
    // One more attempt after a longer delay
    try {
      console.log('ensureWalletExists: Attempting recovery fetch...');
      await delay(1000);
      
      const { data: recoveryWallet } = await supabase
        .from('wallets')
        .select('*')
        .eq('user_id', trimmedUserId)
        .maybeSingle();
      
      if (recoveryWallet && recoveryWallet.user_id === trimmedUserId) {
        console.log('ensureWalletExists: Recovery fetch successful');
        return recoveryWallet as Wallet;
      }
    } catch (recoveryError) {
      console.error('ensureWalletExists: Recovery fetch failed:', recoveryError);
    }
    
    return null;
  }
}

/**
 * Gets the wallet for a specific user
 * @param userId - The user ID to get wallet for
 * @returns The wallet data or null
 */
export async function getWalletForUser(userId: string): Promise<Wallet | null> {
  if (!userId || typeof userId !== 'string' || userId.trim() === '') {
    console.error('getWalletForUser: Invalid userId provided:', userId);
    return null;
  }

  const trimmedUserId = userId.trim();

  try {
    const { data: wallet, error } = await fetchWithTimeout(async () => {
      return await supabase
        .from('wallets')
        .select('*')
        .eq('user_id', trimmedUserId)
        .maybeSingle();
    }, 15000);

    if (error) {
      console.error('getWalletForUser: Error:', error.message);
      return null;
    }

    // Verify the wallet belongs to the correct user
    if (wallet && wallet.user_id !== trimmedUserId) {
      console.error('getWalletForUser: CRITICAL - Wallet user_id mismatch!');
      return null;
    }

    return wallet as Wallet | null;
  } catch (error: any) {
    console.error('getWalletForUser: Unexpected error:', error?.message || error);
    return null;
  }
}

/**
 * Gets the wallet balance for a user, returning 0 if no wallet exists
 * @param userId - The user ID to get balance for
 * @returns The wallet balance or 0
 */
export async function getWalletBalance(userId: string): Promise<number> {
  if (!userId || typeof userId !== 'string' || userId.trim() === '') {
    return 0;
  }

  try {
    const { data: wallet, error } = await fetchWithTimeout(async () => {
      return await supabase
        .from('wallets')
        .select('balance, user_id')
        .eq('user_id', userId.trim())
        .maybeSingle();
    }, 15000);

    if (error || !wallet) {
      return 0;
    }

    // Verify the wallet belongs to the correct user
    if (wallet.user_id !== userId.trim()) {
      console.error('getWalletBalance: CRITICAL - Wallet user_id mismatch!');
      return 0;
    }

    return wallet.balance || 0;
  } catch (error) {
    console.error('getWalletBalance: Error:', error);
    return 0;
  }
}

/**
 * Creates a wallet for a new user during registration
 * Always creates with 0 balance
 * @param userId - The user ID to create wallet for
 * @returns The created wallet or null if creation failed
 */
export async function createWalletForNewUser(userId: string): Promise<Wallet | null> {
  if (!userId || typeof userId !== 'string' || userId.trim() === '') {
    console.error('createWalletForNewUser: Invalid userId provided:', userId);
    return null;
  }

  const trimmedUserId = userId.trim();

  try {
    // First check if wallet already exists
    const { data: existingWallet } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', trimmedUserId)
      .maybeSingle();

    if (existingWallet) {
      console.log('createWalletForNewUser: Wallet already exists for user:', trimmedUserId);
      if (existingWallet.user_id === trimmedUserId) {
        return existingWallet as Wallet;
      }
      return null;
    }

    // Add delay before insert
    await delay(200);

    // Create new wallet with 0 balance
    const { data: wallet, error } = await supabase
      .from('wallets')
      .insert({
        user_id: trimmedUserId,
        balance: 0,
        total_earned: 0,
        total_spent: 0,
      })
      .select()
      .single();

    if (error) {
      console.error('createWalletForNewUser: Error creating wallet:', error.message);
      return null;
    }

    // Verify the created wallet belongs to the correct user
    if (wallet && wallet.user_id !== trimmedUserId) {
      console.error('createWalletForNewUser: CRITICAL - Created wallet has wrong user_id!');
      return null;
    }

    console.log('createWalletForNewUser: Wallet created with balance:', wallet.balance);
    return wallet as Wallet;
  } catch (error: any) {
    console.error('createWalletForNewUser: Unexpected error:', error?.message || error);
    return null;
  }
}

/**
 * Refreshes wallet data from the database for a specific user
 * @param userId - The user ID to refresh wallet for
 * @returns The refreshed wallet data or null
 */
export async function refreshWallet(userId: string): Promise<Wallet | null> {
  if (!userId || typeof userId !== 'string' || userId.trim() === '') {
    console.error('refreshWallet: Invalid userId provided:', userId);
    return null;
  }

  const trimmedUserId = userId.trim();
  console.log('refreshWallet: Refreshing wallet for user:', trimmedUserId);

  try {
    const { data: wallet, error } = await fetchWithTimeout(async () => {
      return await supabase
        .from('wallets')
        .select('*')
        .eq('user_id', trimmedUserId)
        .single();
    }, 15000);

    if (error) {
      console.error('refreshWallet: Error:', error.message);
      return null;
    }

    // Verify the wallet belongs to the correct user
    if (wallet && wallet.user_id !== trimmedUserId) {
      console.error('refreshWallet: CRITICAL - Wallet user_id mismatch!');
      return null;
    }

    console.log('refreshWallet: Successfully refreshed wallet, balance:', wallet.balance);
    return wallet as Wallet;
  } catch (error: any) {
    console.error('refreshWallet: Unexpected error:', error?.message || error);
    return null;
  }
}


/**
 * Simulate a top-up by directly updating the database.
 * Used as a fallback when the payment gateway edge function is unavailable.
 * This creates a transaction record and updates the wallet balance directly.
 * 
 * @param userId - The user ID to top up
 * @param amount - The amount to add
 * @param bankName - The bank name used (for reference)
 * @returns Object with success status, reference number, and new balance
 */
export async function simulateDirectTopup(
  userId: string,
  amount: number,
  bankName: string = 'Simulated'
): Promise<{
  success: boolean;
  reference?: string;
  newBalance?: number;
  error?: string;
}> {
  if (!userId || typeof userId !== 'string' || userId.trim() === '') {
    return { success: false, error: 'Invalid user ID' };
  }

  if (!amount || amount <= 0) {
    return { success: false, error: 'Invalid amount' };
  }

  const trimmedUserId = userId.trim();
  const reference = `SIM-${Date.now()}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

  console.log('simulateDirectTopup: Starting for user:', trimmedUserId, 'amount:', amount);

  try {
    // Step 1: Get current wallet
    const { data: wallet, error: walletError } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', trimmedUserId)
      .single();

    if (walletError || !wallet) {
      console.error('simulateDirectTopup: Wallet not found:', walletError?.message);
      return { success: false, error: 'Wallet not found. Please try again.' };
    }

    if (wallet.user_id !== trimmedUserId) {
      console.error('simulateDirectTopup: Wallet user_id mismatch!');
      return { success: false, error: 'Wallet ownership mismatch' };
    }

    const currentBalance = typeof wallet.balance === 'string' ? parseFloat(wallet.balance) : (wallet.balance || 0);
    const currentTopup = typeof wallet.total_topup === 'string' ? parseFloat(wallet.total_topup) : (wallet.total_topup || 0);
    const newBalance = currentBalance + amount;
    const newTotalTopup = currentTopup + amount;

    // Step 2: Create transaction record
    const { error: txError } = await supabase
      .from('transactions')
      .insert({
        user_id: trimmedUserId,
        amount: amount,
        platform_commission: 0,
        referral_commission: 0,
        merchant_amount: 0,
        transaction_type: 'topup',
        status: 'completed',
        reference_number: reference,
        description: `Top-up via ${bankName} (Simulated - Gateway Unavailable)`,
      });

    if (txError) {
      console.error('simulateDirectTopup: Error creating transaction:', txError.message);
      return { success: false, error: 'Failed to create transaction record: ' + txError.message };
    }

    // Step 3: Update wallet balance - update total_topup instead of total_earned
    const { error: updateError } = await supabase
      .from('wallets')
      .update({
        balance: newBalance,
        total_topup: newTotalTopup,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', trimmedUserId)
      .eq('id', wallet.id);


    if (updateError) {
      console.error('simulateDirectTopup: Error updating wallet:', updateError.message);
      return { success: false, error: 'Failed to update wallet balance: ' + updateError.message };
    }

    console.log('simulateDirectTopup: Success! New balance:', newBalance);
    return {
      success: true,
      reference,
      newBalance,
    };
  } catch (error: any) {
    console.error('simulateDirectTopup: Unexpected error:', error?.message || error);
    return { success: false, error: error?.message || 'Unexpected error during simulation' };
  }
}
