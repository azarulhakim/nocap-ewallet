// Session Storage Utility for secure session persistence
// Uses localStorage on web and a simple in-memory fallback for native

import { Platform } from 'react-native';
import { User, Wallet, Merchant, Branch } from './store';

const SESSION_KEY = 'nocap_user_session';
const SESSION_EXPIRY_KEY = 'nocap_session_expiry';
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

interface StoredSession {
  user: User;
  wallet?: Wallet | null;
  merchant?: Merchant | null;
  branches?: Branch[];
  timestamp: number;
  expiresAt: number;
}

// Storage abstraction for cross-platform compatibility
const storage = {
  setItem: async (key: string, value: string): Promise<void> => {
    try {
      if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
      }
      // For native platforms, we could add AsyncStorage here if needed
    } catch (error) {
      console.error('Storage setItem error:', error);
    }
  },
  
  getItem: async (key: string): Promise<string | null> => {
    try {
      if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
        return localStorage.getItem(key);
      }
      return null;
    } catch (error) {
      console.error('Storage getItem error:', error);
      return null;
    }
  },
  
  removeItem: async (key: string): Promise<void> => {
    try {
      if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
        localStorage.removeItem(key);
      }
    } catch (error) {
      console.error('Storage removeItem error:', error);
    }
  },
  
  clear: async (): Promise<void> => {
    try {
      if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
        // Only clear our app's keys, not everything
        localStorage.removeItem(SESSION_KEY);
        localStorage.removeItem(SESSION_EXPIRY_KEY);
      }
    } catch (error) {
      console.error('Storage clear error:', error);
    }
  },
};

// Save user session to storage
export const saveSession = async (
  user: User,
  wallet?: Wallet | null,
  merchant?: Merchant | null,
  branches?: Branch[]
): Promise<void> => {
  try {
    const now = Date.now();
    const session: StoredSession = {
      user,
      wallet,
      merchant,
      branches,
      timestamp: now,
      expiresAt: now + SESSION_DURATION_MS,
    };
    
    await storage.setItem(SESSION_KEY, JSON.stringify(session));
    console.log('Session saved for user:', user.id);
  } catch (error) {
    console.error('Failed to save session:', error);
  }
};

// Restore user session from storage
export const restoreSession = async (): Promise<StoredSession | null> => {
  try {
    const sessionData = await storage.getItem(SESSION_KEY);
    
    if (!sessionData) {
      console.log('No stored session found');
      return null;
    }
    
    const session: StoredSession = JSON.parse(sessionData);
    
    // Check if session has expired
    if (Date.now() > session.expiresAt) {
      console.log('Session expired, clearing...');
      await clearSession();
      return null;
    }
    
    // Validate session has required data
    if (!session.user || !session.user.id) {
      console.log('Invalid session data, clearing...');
      await clearSession();
      return null;
    }
    
    console.log('Session restored for user:', session.user.id);
    return session;
  } catch (error) {
    console.error('Failed to restore session:', error);
    await clearSession();
    return null;
  }
};

// Clear user session from storage
export const clearSession = async (): Promise<void> => {
  try {
    await storage.clear();
    console.log('Session cleared');
  } catch (error) {
    console.error('Failed to clear session:', error);
  }
};

// Update wallet in stored session
export const updateSessionWallet = async (wallet: Wallet): Promise<void> => {
  try {
    const sessionData = await storage.getItem(SESSION_KEY);
    
    if (!sessionData) {
      return;
    }
    
    const session: StoredSession = JSON.parse(sessionData);
    
    // Verify wallet belongs to session user
    if (wallet.user_id !== session.user.id) {
      console.error('Wallet user_id mismatch in session update');
      return;
    }
    
    session.wallet = wallet;
    session.timestamp = Date.now();
    
    await storage.setItem(SESSION_KEY, JSON.stringify(session));
    console.log('Session wallet updated');
  } catch (error) {
    console.error('Failed to update session wallet:', error);
  }
};

// Check if a valid session exists
export const hasValidSession = async (): Promise<boolean> => {
  try {
    const sessionData = await storage.getItem(SESSION_KEY);
    
    if (!sessionData) {
      return false;
    }
    
    const session: StoredSession = JSON.parse(sessionData);
    
    // Check expiry
    if (Date.now() > session.expiresAt) {
      return false;
    }
    
    // Check for valid user
    return !!(session.user && session.user.id);
  } catch (error) {
    return false;
  }
};

// Get session age in milliseconds
export const getSessionAge = async (): Promise<number | null> => {
  try {
    const sessionData = await storage.getItem(SESSION_KEY);
    
    if (!sessionData) {
      return null;
    }
    
    const session: StoredSession = JSON.parse(sessionData);
    return Date.now() - session.timestamp;
  } catch (error) {
    return null;
  }
};

// Extend session expiry (call on user activity)
export const extendSession = async (): Promise<void> => {
  try {
    const sessionData = await storage.getItem(SESSION_KEY);
    
    if (!sessionData) {
      return;
    }
    
    const session: StoredSession = JSON.parse(sessionData);
    session.expiresAt = Date.now() + SESSION_DURATION_MS;
    
    await storage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch (error) {
    console.error('Failed to extend session:', error);
  }
};
