import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import { useAppStore } from './store';

// Constants
const LOCK_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes

interface LockScreenContextType {
  isLocked: boolean;
  isBiometricEnabled: boolean;
  isBiometricAvailable: boolean;
  unlock: () => void;
  lock: () => void;
  setBiometricEnabled: (enabled: boolean) => void;
  checkBiometricAvailability: () => Promise<boolean>;
}

const LockScreenContext = createContext<LockScreenContextType | undefined>(undefined);

// Simple in-memory storage for lock screen state
let storedBiometricEnabled = false;
let lastActiveTime: number | null = null;

export function LockScreenProvider({ children }: { children: React.ReactNode }) {
  const [isLocked, setIsLocked] = useState(false);
  const [isBiometricEnabled, setIsBiometricEnabled] = useState(storedBiometricEnabled);
  const [isBiometricAvailable, setIsBiometricAvailable] = useState(false);
  const appStateRef = useRef<AppStateStatus>(AppState.currentState);
  const { user, isAuthenticated } = useAppStore();

  // Check if biometrics are available
  const checkBiometricAvailability = useCallback(async (): Promise<boolean> => {
    // Skip biometric check on web
    if (Platform.OS === 'web') {
      setIsBiometricAvailable(false);
      return false;
    }

    try {
      // Dynamic import to handle cases where the module isn't available
      const LocalAuthentication = await import('expo-local-authentication').catch(() => null);
      
      if (!LocalAuthentication) {
        console.log('expo-local-authentication not available');
        setIsBiometricAvailable(false);
        return false;
      }

      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();
      
      const available = hasHardware && isEnrolled;
      setIsBiometricAvailable(available);
      return available;
    } catch (error) {
      console.log('Biometric check error:', error);
      setIsBiometricAvailable(false);
      return false;
    }
  }, []);

  // Save biometric preference
  const setBiometricEnabledHandler = useCallback((enabled: boolean) => {
    storedBiometricEnabled = enabled;
    setIsBiometricEnabled(enabled);
  }, []);

  // Check if should lock based on background time
  const checkShouldLock = useCallback((): boolean => {
    if (!lastActiveTime) return false;
    const timeDiff = Date.now() - lastActiveTime;
    console.log('Time since last active:', timeDiff, 'ms, threshold:', LOCK_TIMEOUT_MS, 'ms');
    return timeDiff >= LOCK_TIMEOUT_MS;
  }, []);

  // Handle app state changes
  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      console.log('App state changed:', appStateRef.current, '->', nextAppState);
      
      // App going to background
      if (appStateRef.current === 'active' && nextAppState.match(/inactive|background/)) {
        lastActiveTime = Date.now();
        console.log('App going to background, saving time:', lastActiveTime);
      }

      // App coming to foreground
      if (appStateRef.current.match(/inactive|background/) && nextAppState === 'active') {
        console.log('App coming to foreground, isAuthenticated:', isAuthenticated, 'user:', !!user);
        
        // Only lock if user is authenticated
        if (isAuthenticated && user) {
          const shouldLock = checkShouldLock();
          console.log('Should lock:', shouldLock);
          
          if (shouldLock) {
            setIsLocked(true);
          }
        }
      }

      appStateRef.current = nextAppState;
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);

    return () => {
      subscription.remove();
    };
  }, [isAuthenticated, user, checkShouldLock]);

  // Initialize biometric availability check
  useEffect(() => {
    checkBiometricAvailability();
  }, [checkBiometricAvailability]);

  // Reset lock state when user logs out
  useEffect(() => {
    if (!isAuthenticated || !user) {
      setIsLocked(false);
      lastActiveTime = null;
    }
  }, [isAuthenticated, user]);

  // Unlock the app
  const unlock = useCallback(() => {
    console.log('Unlocking app');
    setIsLocked(false);
    lastActiveTime = Date.now();
  }, []);

  // Lock the app manually
  const lock = useCallback(() => {
    if (isAuthenticated && user) {
      console.log('Manually locking app');
      setIsLocked(true);
    }
  }, [isAuthenticated, user]);

  const value: LockScreenContextType = {
    isLocked,
    isBiometricEnabled,
    isBiometricAvailable,
    unlock,
    lock,
    setBiometricEnabled: setBiometricEnabledHandler,
    checkBiometricAvailability,
  };

  return (
    <LockScreenContext.Provider value={value}>
      {children}
    </LockScreenContext.Provider>
  );
}

export function useLockScreen() {
  const context = useContext(LockScreenContext);
  if (context === undefined) {
    throw new Error('useLockScreen must be used within a LockScreenProvider');
  }
  return context;
}
