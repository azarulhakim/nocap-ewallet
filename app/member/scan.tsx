import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  Alert,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  Animated,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { supabase } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import { ensureWalletExists } from '../lib/walletUtils';
import Button from '../components/Button';
import QRScanner from '../components/QRScanner';


interface ScannedBranch {
  id: string;
  branch_name: string;
  qr_code: string;
  merchant_id: string;
  merchants: {
    id: string;
    business_name: string;
    commission_rate: number;
    total_sales: number;
    available_balance: number;
    status: string;
  };
}

interface PaymentRequestData {
  presetAmount: number | null;
  paymentRequestId: string | null;
  description: string | null;
}

// Define modal types for clear state management
type ActiveModal = 'none' | 'scanner' | 'payment' | 'pin' | 'pin-setup' | 'success';
type PinSetupStep = 'create' | 'confirm';

// Timeout helper for async operations
const withTimeout = <T,>(promise: Promise<T>, timeoutMs: number, errorMessage: string): Promise<T> => {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(new Error(errorMessage));
    }, timeoutMs);
    
    promise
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

export default function ScanPayScreen() {
  const router = useRouter();
  const { user, wallet, setWallet, addTransaction } = useAppStore();

  // Single state for active modal - prevents conflicts
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  
  const [scannedBranch, setScannedBranch] = useState<ScannedBranch | null>(null);
  const [amount, setAmount] = useState('');
  const [loading, setLoading] = useState(false);
  const [processingQR, setProcessingQR] = useState(false);
  const [lastTransaction, setLastTransaction] = useState<any>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [walletLoading, setWalletLoading] = useState(false);

  
  // PIN states
  const [hasPin, setHasPin] = useState(false);
  const [pinRequiredAmount, setPinRequiredAmount] = useState(50);
  
  // PIN verification states
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const shakeAnimation = useRef(new Animated.Value(0)).current;

  // PIN setup states
  const [setupStep, setSetupStep] = useState<PinSetupStep>('create');
  const [setupPin, setSetupPin] = useState('');
  const [setupConfirmPin, setSetupConfirmPin] = useState('');
  const [setupError, setSetupError] = useState('');
  const [setupLoading, setSetupLoading] = useState(false);
  const setupShakeAnimation = useRef(new Animated.Value(0)).current;

  // Store payment amount for after PIN verification
  const pendingPaymentAmount = useRef<number>(0);
  
  // Ref to track if scan is being processed
  const isProcessingScan = useRef(false);

  // Payment request data (for dynamic QR codes)
  const [paymentRequestData, setPaymentRequestData] = useState<PaymentRequestData>({
    presetAmount: null,
    paymentRequestId: null,
    description: null,
  });
  const [isPresetAmount, setIsPresetAmount] = useState(false);

  // Platform commission rate
  const PLATFORM_COMMISSION_RATE = 2.5;

  useEffect(() => {
    // Only check PIN status if user is fully loaded
    if (user?.id) {
      checkPinStatus();
    }
  }, [user?.id]);

  const checkPinStatus = async (retryCount = 0) => {
    if (!user?.id) {
      console.log('No user ID, skipping PIN status check');
      return;
    }
    
    try {
      console.log('Checking PIN status for user:', user.id);
      const { data, error } = await withTimeout(
        supabase.functions.invoke('pin-security', {
          body: {
            action: 'check-status',
            userId: user.id,
          },
        }),
        10000,
        'PIN status check timeout'
      );
      
      if (error) {
        console.log('PIN status check error:', error.message);
        // Retry up to 2 times with exponential backoff
        if (retryCount < 2) {
          const delay = Math.pow(2, retryCount) * 1000; // 1s, 2s
          console.log(`Retrying PIN status check in ${delay}ms...`);
          setTimeout(() => checkPinStatus(retryCount + 1), delay);
          return;
        }
        // After retries, use defaults
        console.log('Using default PIN settings after failed retries');
        setHasPin(false);
        setPinRequiredAmount(50);
        return;
      }
      
      if (data) {
        console.log('PIN status response:', data);
        setHasPin(data.hasPin || false);
        setPinRequiredAmount(data.pinRequiredAmount || 50);
      }
    } catch (e: any) {
      console.log('Error checking PIN status:', e?.message || 'Unknown error');
      // Use defaults on error - don't block the user
      setHasPin(false);
      setPinRequiredAmount(50);
    }
  };


  const handleScan = async (qrData: string) => {
    // Prevent duplicate processing
    if (isProcessingScan.current) {
      console.log('Already processing a scan, ignoring');
      return;
    }
    
    // Close scanner modal first
    setActiveModal('none');
    
    if (!qrData || qrData.trim() === '') {
      Alert.alert('Invalid QR Code', 'The scanned QR code is empty.');
      return;
    }
    
    isProcessingScan.current = true;
    setProcessingQR(true);
    
    try {
      const cleanData = qrData.trim();
      console.log('=== QR SCAN PROCESSING ===');
      console.log('Raw scanned QR data:', cleanData);
      console.log('Data length:', cleanData.length);
      
      let qrCode = cleanData;
      let branchId: string | null = null;
      
      // Try to parse as JSON
      try {
        const parsed = JSON.parse(cleanData);
        console.log('Parsed as JSON:', parsed);
        if (parsed.type === 'NOCAP_PAYMENT' && parsed.code) {
          qrCode = parsed.code;
          branchId = parsed.branchId || null;
        } else if (parsed.branchId) {
          qrCode = parsed.branchId;
        } else if (parsed.code) {
          qrCode = parsed.code;
        }
      } catch {
        console.log('Not JSON, using raw data as QR code:', qrCode);
      }
      
      console.log('Verifying QR code:', qrCode);
      
      // Call verify-qr endpoint with timeout and retry
      let verifyData = null;
      let verifyError = null;
      let retryCount = 0;
      const maxRetries = 2;
      
      while (retryCount <= maxRetries) {
        try {
          const result = await withTimeout(
            supabase.functions.invoke('qr-payment', {
              body: {
                action: 'verify-qr',
                qrData: qrCode,
              },
            }),
            20000,
            'QR verification timeout. Please check your internet connection and try again.'
          );
          
          verifyData = result.data;
          verifyError = result.error;
          
          if (!verifyError && verifyData) {
            break; // Success, exit retry loop
          }
          
          if (verifyError) {
            console.log(`Verify attempt ${retryCount + 1} failed:`, verifyError);
          }
        } catch (e: any) {
          console.log(`Verify attempt ${retryCount + 1} exception:`, e?.message);
          verifyError = e;
        }
        
        retryCount++;
        if (retryCount <= maxRetries) {
          console.log(`Retrying in ${retryCount * 1000}ms...`);
          await new Promise(resolve => setTimeout(resolve, retryCount * 1000));
        }
      }

      console.log('Verify response:', verifyData, 'Error:', verifyError);

      if (verifyError) {
        throw new Error(verifyError.message || 'Failed to verify QR code. Please try again.');
      }

      if (!verifyData || !verifyData.success) {
        throw new Error(verifyData?.error || 'This QR code is not recognized. Please scan a valid merchant QR code.');
      }

      // Update PIN required amount from server
      if (verifyData.pinRequiredAmount) {
        setPinRequiredAmount(verifyData.pinRequiredAmount);
      }

      // Check for preset amount (dynamic QR code)
      if (verifyData.presetAmount && verifyData.presetAmount > 0) {
        setPaymentRequestData({
          presetAmount: verifyData.presetAmount,
          paymentRequestId: verifyData.paymentRequestId,
          description: verifyData.description,
        });
        setAmount(verifyData.presetAmount.toString());
        setIsPresetAmount(true);
      } else {
        setPaymentRequestData({
          presetAmount: null,
          paymentRequestId: null,
          description: null,
        });
        setAmount('');
        setIsPresetAmount(false);
      }

      // Fetch full branch data with timeout
      const { data: branchData, error: branchError } = await withTimeout(
        supabase
          .from('branches')
          .select('*, merchants(*)')
          .eq('id', verifyData.branch.id)
          .single(),
        15000,
        'Failed to load merchant information. Please try again.'
      );

      if (branchError || !branchData) {
        console.log('Branch fetch error:', branchError);
        // Use data from verify response as fallback
        const fallbackBranch = {
          id: verifyData.branch.id,
          branch_name: verifyData.branch.name,
          address: verifyData.branch.address,
          merchant_id: verifyData.merchant.id,
          qr_code: qrCode,
          merchants: {
            id: verifyData.merchant.id,
            business_name: verifyData.merchant.businessName,
            status: 'approved',
          },
        };
        setScannedBranch(fallbackBranch as any);
      } else {
        console.log('Branch found successfully:', branchData.branch_name);
        setScannedBranch(branchData as ScannedBranch);
      }
      
      setProcessingQR(false);
      isProcessingScan.current = false;
      
      // Show payment modal
      setActiveModal('payment');
      
    } catch (error: any) {
      console.error('Scan error:', error);
      setProcessingQR(false);
      isProcessingScan.current = false;
      
      Alert.alert(
        'Scan Failed',
        error.message || 'Failed to process QR code. Please try again.',
        [{ text: 'OK' }]
      );
    }
  };


  // Cross-platform alert helper that works on web and native
  const showAlert = (title: string, message: string) => {
    if (Platform.OS === 'web') {
      // On web, Alert.alert may not work reliably in all modal contexts
      // Set inline error AND try Alert.alert as backup
      setPaymentError(message);
      try { Alert.alert(title, message); } catch (e) { /* fallback to inline error */ }
    } else {
      Alert.alert(title, message);
    }
  };

  // Load wallet when payment modal opens (ensure it's available)
  useEffect(() => {
    if (activeModal === 'payment' && user?.id && !wallet) {
      setWalletLoading(true);
      ensureWalletExists(user.id).then((w) => {
        if (w) {
          setWallet(w);
        }
        setWalletLoading(false);
      }).catch(() => {
        setWalletLoading(false);
      });
    }
  }, [activeModal, user?.id, wallet]);

  // Safety timeout: reset loading state if stuck for more than 35 seconds
  useEffect(() => {
    if (loading) {
      const safetyTimer = setTimeout(() => {
        console.warn('Safety timeout: resetting loading state');
        setLoading(false);
        setPaymentError('Payment request timed out. Please check your transaction history.');
      }, 35000);
      return () => clearTimeout(safetyTimer);
    }
  }, [loading]);

  // Clear payment error when amount changes
  useEffect(() => {
    if (paymentError) {
      setPaymentError(null);
    }
  }, [amount]);

  const handlePayment = async () => {
    const paymentAmount = parseFloat(amount);
    
    // Clear any previous errors
    setPaymentError(null);
    
    console.log('=== handlePayment called ===');
    console.log('Amount:', paymentAmount);
    console.log('Wallet:', wallet ? { balance: wallet.balance } : 'null');
    console.log('ScannedBranch:', scannedBranch ? scannedBranch.id : 'null');
    console.log('PIN Required Amount:', pinRequiredAmount);
    console.log('Has PIN:', hasPin);
    console.log('Loading:', loading);
    
    if (isNaN(paymentAmount) || paymentAmount <= 0) {
      showAlert('Invalid Amount', 'Please enter a valid payment amount');
      return;
    }

    if (paymentAmount < 1) {
      showAlert('Minimum Amount', 'Minimum payment amount is RM 1.00');
      return;
    }

    if (!wallet) {
      showAlert('Wallet Not Loaded', 'Your wallet is still loading. Please wait a moment and try again.');
      // Try to load wallet
      if (user?.id) {
        setWalletLoading(true);
        const w = await ensureWalletExists(user.id);
        if (w) {
          setWallet(w);
        }
        setWalletLoading(false);
      }
      return;
    }

    if (paymentAmount > wallet.balance) {
      showAlert(
        'Insufficient Balance', 
        `You do not have enough balance for this payment.\n\nYour balance: ${formatCurrency(wallet.balance)}\nPayment amount: ${formatCurrency(paymentAmount)}`
      );
      return;
    }

    if (!scannedBranch) {
      showAlert('Error', 'No merchant selected. Please scan QR code again.');
      return;
    }
    
    // Check if PIN is required for this amount (>= pinRequiredAmount)
    const needsPinForAmount = paymentAmount >= pinRequiredAmount;
    console.log('Needs PIN for amount:', needsPinForAmount);
    
    if (needsPinForAmount) {
      // Store the payment amount for after PIN verification/setup
      pendingPaymentAmount.current = paymentAmount;
      console.log('PIN required, stored amount:', pendingPaymentAmount.current);
      
      if (hasPin) {
        // User has PIN - show verification modal
        setPin('');
        setPinError('');
        setActiveModal('pin');
      } else {
        // User doesn't have PIN - show setup modal
        setSetupStep('create');
        setSetupPin('');
        setSetupConfirmPin('');
        setSetupError('');
        setActiveModal('pin-setup');
      }
      return;
    }

    // Process payment directly if no PIN required (amount < pinRequiredAmount)
    console.log('No PIN required, processing payment directly');
    await processPayment(paymentAmount);
  };


  const processPayment = async (paymentAmount: number) => {
    setLoading(true);
    try {
      console.log('Processing payment:', {
        userId: user?.id,
        branchId: scannedBranch?.id,
        amount: paymentAmount,
      });

      const { data, error } = await withTimeout(
        supabase.functions.invoke('qr-payment', {
          body: {
            action: 'process-payment',
            userId: user?.id,
            branchId: scannedBranch?.id,
            amount: paymentAmount,
            description: paymentRequestData.description,
            pinVerified: true,
            paymentRequestId: paymentRequestData.paymentRequestId,
          },
        }),
        30000,
        'Payment processing timeout. Please check your transaction history to verify if payment was completed.'
      );

      console.log('Payment response:', data, 'Error:', error);
      if (error) {
        throw new Error(error.message || 'Payment processing failed');
      }

      if (!data || !data.success) {
        throw new Error(data?.error || 'Payment failed');
      }

      console.log('Payment successful:', data);


      // Calculate self commission (1/6 of payment)
      const selfCommission = data.transaction.selfCommission || (paymentAmount / 6);

      // Update local wallet state - balance already includes self commission from server
      setWallet({
        ...wallet!,
        balance: data.newBalance,
        total_spent: (wallet?.total_spent || 0) + paymentAmount,
        total_earned: (wallet?.total_earned || 0) + selfCommission,
      });

      // Add transaction to local state
      addTransaction({
        id: data.transaction.id,
        user_id: user?.id,
        merchant_id: scannedBranch?.merchant_id,
        branch_id: scannedBranch?.id,
        amount: paymentAmount,
        platform_commission: data.transaction.platformCommission,
        referral_commission: data.transaction.referralCommission,
        merchant_amount: data.transaction.merchantAmount,
        transaction_type: 'payment',
        status: 'completed',
        reference_number: data.transaction.reference,
        description: `Payment at ${data.merchant.name} - ${data.merchant.branch}`,
        created_at: new Date().toISOString(),
        merchants: scannedBranch?.merchants,
        branches: scannedBranch,
      });

      // Store last transaction for success modal
      setLastTransaction({
        amount: paymentAmount,
        merchant: data.merchant.name,
        branch: data.merchant.branch,
        reference: data.transaction.reference,
        newBalance: data.newBalance,
        platformCommission: data.transaction.platformCommission,
        selfCommission: selfCommission,
        referralCommission: data.transaction.referralCommission,
      });

      // Reset state
      setAmount('');
      setScannedBranch(null);
      setIsPresetAmount(false);
      setPaymentRequestData({
        presetAmount: null,
        paymentRequestId: null,
        description: null,
      });
      pendingPaymentAmount.current = 0;
      
      // Show success modal
      setActiveModal('success');
      
    } catch (error: any) {
      console.error('Payment error:', error);
      showAlert(
        'Payment Failed',
        error.message || 'An error occurred while processing your payment. Please try again.'
      );

    } finally {
      setLoading(false);
    }
  };

  // PIN verification functions
  const shake = () => {
    Animated.sequence([
      Animated.timing(shakeAnimation, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: -10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeAnimation, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  };

  const setupShake = () => {
    Animated.sequence([
      Animated.timing(setupShakeAnimation, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(setupShakeAnimation, { toValue: -10, duration: 50, useNativeDriver: true }),
      Animated.timing(setupShakeAnimation, { toValue: 10, duration: 50, useNativeDriver: true }),
      Animated.timing(setupShakeAnimation, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  };

  const handlePinChange = (value: string) => {
    if (value.length <= 6 && /^\d*$/.test(value)) {
      setPin(value);
      setPinError('');

      // Auto-submit when 6 digits entered
      if (value.length === 6) {
        verifyPin(value);
      }
    }
  };

  const verifyPin = async (pinValue: string) => {
    if (pinValue.length !== 6) {
      setPinError('Please enter 6 digits');
      shake();
      return;
    }

    setPinLoading(true);
    setPinError('');

    try {
      console.log('Verifying PIN...');
      const { data, error: verifyError } = await withTimeout(
        supabase.functions.invoke('pin-security', {
          body: {
            action: 'verify-pin',
            userId: user?.id,
            pin: pinValue,
          },
        }),
        15000,
        'PIN verification timeout. Please try again.'
      );

      console.log('PIN verification response:', data);

      if (verifyError) throw new Error(verifyError.message);

      if (data.verified) {
        console.log('PIN verified successfully!');
        console.log('Pending payment amount:', pendingPaymentAmount.current);
        
        // PIN verified - process payment
        const paymentAmount = pendingPaymentAmount.current;
        
        if (paymentAmount > 0) {
          // Close PIN modal and process payment
          setActiveModal('none');
          setPin('');
          
          // Small delay to ensure modal is closed
          setTimeout(() => {
            processPayment(paymentAmount);
          }, 100);
        } else {
          console.error('No pending payment amount!');
          setActiveModal('payment');
        }
      } else if (data.locked) {
        setPinError(`PIN locked. Try again in ${data.remainingMinutes} minutes.`);
        shake();
      } else {
        setPinError(`Incorrect PIN. ${data.remainingAttempts} attempts remaining.`);
        setPin('');
        shake();
      }

    } catch (err: any) {
      console.error('PIN verification error:', err);
      setPinError(err.message || 'An error occurred');
      shake();
    } finally {
      setPinLoading(false);
    }
  };

  const handlePinKeyPress = (key: string) => {
    if (key === 'delete') {
      setPin(prev => prev.slice(0, -1));
      setPinError('');
    } else if (pin.length < 6) {
      const newPin = pin + key;
      handlePinChange(newPin);
    }
  };

  const closePinModal = () => {
    setPin('');
    setPinError('');
    // Go back to payment modal
    setActiveModal('payment');
  };

  // PIN Setup functions
  const handleSetupPinChange = (value: string) => {
    if (value.length <= 6 && /^\d*$/.test(value)) {
      if (setupStep === 'create') {
        setSetupPin(value);
      } else {
        setSetupConfirmPin(value);
      }
      setSetupError('');

      // Auto-proceed when 6 digits entered
      if (value.length === 6) {
        setTimeout(() => handleSetupSubmit(value), 150);
      }
    }
  };

  const handleSetupSubmit = async (submittedPin?: string) => {
    const currentValue = submittedPin || (setupStep === 'create' ? setupPin : setupConfirmPin);
    
    if (currentValue.length !== 6) {
      setSetupError('Please enter 6 digits');
      setupShake();
      return;
    }

    if (setupStep === 'create') {
      // Check for weak PINs
      const weakPins = ['000000', '111111', '222222', '333333', '444444', '555555', '666666', '777777', '888888', '999999', '123456', '654321', '123123'];
      if (weakPins.includes(currentValue)) {
        setSetupError('This PIN is too easy to guess. Please choose a stronger PIN.');
        setSetupPin('');
        setupShake();
        return;
      }
      
      // Move to confirm step
      setSetupStep('confirm');
      setSetupConfirmPin('');
      return;
    }

    // Confirm step - verify PINs match
    if (setupPin !== currentValue) {
      setSetupError('PINs do not match. Please try again.');
      setSetupConfirmPin('');
      setupShake();
      return;
    }

    // Set the PIN
    setSetupLoading(true);
    setSetupError('');

    try {
      if (!user?.id) {
        throw new Error('User not found. Please log in again.');
      }

      const { data, error: pinError } = await withTimeout(
        supabase.functions.invoke('pin-security', {
          body: {
            action: 'set-pin',
            userId: user.id,
            pin: currentValue,
          },
        }),
        15000,
        'PIN setup timeout. Please try again.'
      );

      if (pinError) {
        throw new Error(pinError.message || 'Failed to set PIN');
      }

      if (data?.success) {
        console.log('PIN setup successful!');
        
        // Update local state
        setHasPin(true);
        
        // Reset setup states
        setSetupPin('');
        setSetupConfirmPin('');
        setSetupStep('create');
        setSetupLoading(false);
        
        // Close setup modal and process payment
        const paymentAmount = pendingPaymentAmount.current;
        setActiveModal('none');
        
        if (paymentAmount > 0) {
          // Small delay then process payment
          setTimeout(() => {
            processPayment(paymentAmount);
          }, 100);
        }
      } else {
        throw new Error(data?.error || 'Failed to set PIN');
      }
    } catch (err: any) {
      console.error('PIN setup error:', err);
      setSetupError(err.message || 'An error occurred. Please try again.');
      setSetupLoading(false);
      setupShake();
    }
  };

  const handleSetupKeyPress = (key: string) => {
    const currentValue = setupStep === 'create' ? setupPin : setupConfirmPin;
    
    if (key === 'delete') {
      if (setupStep === 'create') {
        setSetupPin(prev => prev.slice(0, -1));
      } else {
        setSetupConfirmPin(prev => prev.slice(0, -1));
      }
      setSetupError('');
    } else if (currentValue.length < 6) {
      handleSetupPinChange(currentValue + key);
    }
  };

  const handleSetupBack = () => {
    if (setupStep === 'confirm') {
      setSetupStep('create');
      setSetupPin('');
      setSetupConfirmPin('');
      setSetupError('');
    }
  };

  const closeSetupModal = () => {
    setSetupPin('');
    setSetupConfirmPin('');
    setSetupStep('create');
    setSetupError('');
    pendingPaymentAmount.current = 0;
    // Go back to payment modal
    setActiveModal('payment');
  };

  const handleQuickAmount = (quickAmount: string) => {
    // Don't allow changing amount if it's a preset amount from dynamic QR
    if (!isPresetAmount) {
      setAmount(quickAmount);
    }
  };

  const closePaymentModal = () => {
    setActiveModal('none');
    setAmount('');
    setScannedBranch(null);
    setIsPresetAmount(false);
    setPaymentRequestData({
      presetAmount: null,
      paymentRequestId: null,
      description: null,
    });
    pendingPaymentAmount.current = 0;
  };

  const calculateCommissions = (paymentAmount: number) => {
    const platformCommission = (paymentAmount * PLATFORM_COMMISSION_RATE) / 100;
    const selfCashback = paymentAmount / 6; // 1/6 of payment
    const referralCommission = user?.referred_by ? (paymentAmount / 6) : 0; // 1/6 of payment
    const merchantAmount = paymentAmount - platformCommission;
    
    return { platformCommission, selfCashback, referralCommission, merchantAmount };
  };

  const openScanner = () => {
    // Reset processing state before opening scanner
    isProcessingScan.current = false;
    setProcessingQR(false);
    setActiveModal('scanner');
  };

  const closeScanner = () => {
    setActiveModal('none');
    isProcessingScan.current = false;
    setProcessingQR(false);
  };

  const paymentAmount = parseFloat(amount) || 0;
  const requiresPin = paymentAmount >= pinRequiredAmount;

  // Render PIN dots for verification
  const renderPinDots = () => {
    return (
      <Animated.View style={[styles.pinDotsContainer, { transform: [{ translateX: shakeAnimation }] }]}>
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <View
            key={index}
            style={[
              styles.pinDot,
              pin.length > index && styles.pinDotFilled,
              pinError && styles.pinDotError,
            ]}
          />
        ))}
      </Animated.View>
    );
  };

  // Render PIN dots for setup
  const renderSetupPinDots = () => {
    const currentValue = setupStep === 'create' ? setupPin : setupConfirmPin;
    return (
      <Animated.View style={[styles.pinDotsContainer, { transform: [{ translateX: setupShakeAnimation }] }]}>
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <View
            key={index}
            style={[
              styles.pinDot,
              currentValue.length > index && styles.pinDotFilled,
              setupError && styles.pinDotError,
            ]}
          />
        ))}
      </Animated.View>
    );
  };

  // Render PIN keypad for verification
  const renderKeypad = () => {
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'delete'];
    
    return (
      <View style={styles.keypad}>
        {keys.map((key, index) => (
          <TouchableOpacity
            key={index}
            style={[styles.keypadButton, key === '' && styles.keypadButtonEmpty]}
            onPress={() => key !== '' && handlePinKeyPress(key)}
            disabled={key === '' || pinLoading}
          >
            {key === 'delete' ? (
              <Ionicons name="backspace-outline" size={24} color={COLORS.text} />
            ) : (
              <Text style={styles.keypadButtonText}>{key}</Text>
            )}
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  // Render PIN keypad for setup
  const renderSetupKeypad = () => {
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'delete'];
    
    return (
      <View style={styles.keypad}>
        {keys.map((key, index) => (
          <TouchableOpacity
            key={index}
            style={[styles.keypadButton, key === '' && styles.keypadButtonEmpty]}
            onPress={() => key !== '' && handleSetupKeyPress(key)}
            disabled={key === '' || setupLoading}
          >
            {key === 'delete' ? (
              <Ionicons name="backspace-outline" size={24} color={COLORS.text} />
            ) : (
              <Text style={styles.keypadButtonText}>{key}</Text>
            )}
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.title}>Scan & Pay</Text>
        <Text style={styles.subtitle}>
          Scan a merchant's QR code to make a payment
        </Text>
      </View>

      {/* Balance Display */}
      <View style={styles.balanceCard}>
        <Text style={styles.balanceLabel}>Available Balance</Text>
        <Text style={styles.balanceAmount}>
          {formatCurrency(wallet?.balance || 0)}
        </Text>
      </View>

      {/* Scan Button */}
      <TouchableOpacity
        style={styles.scanButton}
        onPress={openScanner}
        disabled={processingQR}
      >
        {processingQR ? (
          <>
            <View style={styles.scanIconContainer}>
              <ActivityIndicator size="large" color={COLORS.secondary} />
            </View>
            <Text style={styles.scanButtonText}>Processing QR Code...</Text>
            <Text style={styles.scanButtonSubtext}>
              Please wait while we verify the merchant
            </Text>
            <TouchableOpacity 
              style={styles.cancelProcessingButton}
              onPress={() => {
                setProcessingQR(false);
                isProcessingScan.current = false;
              }}
            >
              <Text style={styles.cancelProcessingText}>Cancel</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <View style={styles.scanIconContainer}>
              <Ionicons name="qr-code" size={80} color={COLORS.secondary} />
            </View>
            <Text style={styles.scanButtonText}>Tap to Scan QR Code</Text>
            <Text style={styles.scanButtonSubtext}>
              Position the QR code within the frame
            </Text>
          </>
        )}
      </TouchableOpacity>

      {/* Instructions */}
      <View style={styles.instructions}>
        <Text style={styles.instructionsTitle}>How to Pay</Text>
        <View style={styles.instructionItem}>
          <View style={styles.instructionNumber}>
            <Text style={styles.instructionNumberText}>1</Text>
          </View>
          <Text style={styles.instructionText}>
            Tap the scan button above
          </Text>
        </View>
        <View style={styles.instructionItem}>
          <View style={styles.instructionNumber}>
            <Text style={styles.instructionNumberText}>2</Text>
          </View>
          <Text style={styles.instructionText}>
            Point camera at merchant's QR code
          </Text>
        </View>
        <View style={styles.instructionItem}>
          <View style={styles.instructionNumber}>
            <Text style={styles.instructionNumberText}>3</Text>
          </View>
          <Text style={styles.instructionText}>
            Enter amount and confirm payment
          </Text>
        </View>
      </View>


      {/* Split Bill Link */}
      <TouchableOpacity 
        style={styles.splitBillLink}
        onPress={() => router.push('/member/split-bill')}
      >
        <Ionicons name="git-branch-outline" size={20} color={COLORS.secondary} />
        <Text style={styles.splitBillLinkText}>Split Bill with Friends</Text>
        <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
      </TouchableOpacity>

      {/* Test QR Codes Link */}
      <TouchableOpacity 
        style={styles.testQRLink}
        onPress={() => router.push('/member/test-qr')}
      >
        <Ionicons name="flask-outline" size={20} color={COLORS.info} />
        <Text style={styles.testQRLinkText}>View Test QR Codes</Text>
        <Ionicons name="chevron-forward" size={18} color={COLORS.textMuted} />
      </TouchableOpacity>


      {/* Commission Info */}
      <View style={styles.commissionInfo}>
        <Ionicons name="information-circle-outline" size={18} color={COLORS.textMuted} />
        <Text style={styles.commissionInfoText}>
          Platform fee: {PLATFORM_COMMISSION_RATE}% • PIN required for RM{pinRequiredAmount}+
        </Text>
      </View>

      {/* QR Scanner Modal */}
      <QRScanner
        visible={activeModal === 'scanner'}
        onClose={closeScanner}
        onScan={handleScan}
      />

      {/* Payment Modal - Amount Entry */}
      <Modal
        visible={activeModal === 'payment'}
        animationType="slide"
        transparent
        onRequestClose={closePaymentModal}
      >
        {/* Use View on web instead of KeyboardAvoidingView to prevent layout issues */}
        {Platform.OS === 'web' ? (
          <View style={styles.modalOverlay}>
            <View style={styles.paymentModal}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Enter Payment Amount</Text>
                <TouchableOpacity onPress={closePaymentModal} style={{ padding: 4 }}>
                  <Ionicons name="close" size={24} color={COLORS.text} />
                </TouchableOpacity>
              </View>

              {scannedBranch && (
                <View style={styles.merchantInfo}>
                  <View style={styles.merchantIconContainer}>
                    <Ionicons name="storefront" size={40} color={COLORS.secondary} />
                  </View>
                  <Text style={styles.merchantName}>
                    {scannedBranch.merchants?.business_name || 'Merchant'}
                  </Text>
                  <Text style={styles.branchName}>{scannedBranch.branch_name}</Text>
                  <View style={styles.verifiedBadge}>
                    <Ionicons name="shield-checkmark" size={14} color={COLORS.success} />
                    <Text style={styles.verifiedText}>Verified Merchant</Text>
                  </View>
                </View>
              )}

              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <View style={styles.amountInputContainer}>
                  <Text style={styles.amountLabel}>
                    {isPresetAmount ? 'Amount to Pay' : 'Payment Amount'}
                  </Text>
                  <View style={styles.amountInput}>
                    <Text style={styles.currencySymbol}>RM</Text>
                    <TextInput
                      style={[
                        styles.amountTextInput,
                        isPresetAmount && styles.amountTextInputDisabled
                      ]}
                      value={amount}
                      onChangeText={isPresetAmount ? undefined : setAmount}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      placeholderTextColor={COLORS.textMuted}
                      autoFocus={!isPresetAmount}
                      maxLength={10}
                      editable={!isPresetAmount}
                    />
                  </View>
                  {isPresetAmount && (
                    <Text style={styles.presetAmountNote}>
                      Amount set by merchant
                    </Text>
                  )}
                </View>

                <View style={styles.balanceInfo}>
                  <Ionicons name="wallet-outline" size={16} color={COLORS.textSecondary} />
                  <Text style={styles.balanceInfoText}>
                    Your balance: {walletLoading ? 'Loading...' : formatCurrency(wallet?.balance || 0)}
                  </Text>
                </View>

                {/* PIN Required Notice */}
                {requiresPin && (
                  <View style={[styles.pinNotice, !hasPin && styles.pinNoticeSetup]}>
                    <Ionicons name={hasPin ? "lock-closed" : "key"} size={16} color={hasPin ? COLORS.warning : COLORS.info} />
                    <Text style={[styles.pinNoticeText, !hasPin && styles.pinNoticeTextSetup]}>
                      {hasPin 
                        ? 'PIN verification required for this amount'
                        : 'PIN setup required for payments RM' + pinRequiredAmount + '+'}
                    </Text>
                  </View>
                )}

                {/* Quick Amount Buttons - Only show if not preset amount */}
                {!isPresetAmount && (
                  <>
                    <Text style={styles.quickAmountLabel}>Quick Select</Text>
                    <View style={styles.quickAmounts}>
                      {['10', '20', '50', '100'].map((quickAmount) => (
                        <TouchableOpacity
                          key={quickAmount}
                          style={[
                            styles.quickAmountButton,
                            amount === quickAmount && styles.quickAmountButtonActive
                          ]}
                          onPress={() => handleQuickAmount(quickAmount)}
                        >
                          <Text style={[
                            styles.quickAmountText,
                            amount === quickAmount && styles.quickAmountTextActive
                          ]}>
                            RM {quickAmount}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                )}

                {/* Payment Summary */}
                {amount && parseFloat(amount) > 0 && (
                  <View style={styles.paymentSummary}>
                    <View style={styles.summaryRow}>
                      <Text style={styles.summaryLabel}>Payment Amount</Text>
                      <Text style={styles.summaryValue}>
                        {formatCurrency(parseFloat(amount) || 0)}
                      </Text>
                    </View>
                    <View style={styles.summaryRow}>
                      <Text style={styles.summaryLabel}>Platform Fee ({PLATFORM_COMMISSION_RATE}%)</Text>
                      <Text style={styles.summaryValueSmall}>
                        {formatCurrency(calculateCommissions(parseFloat(amount) || 0).platformCommission)}
                      </Text>
                    </View>
                    <View style={styles.summaryRow}>
                      <Text style={styles.summaryLabelGreen}>Your Cashback (1/6)</Text>
                      <Text style={styles.summaryValueGreen}>
                        +{formatCurrency(calculateCommissions(parseFloat(amount) || 0).selfCashback)}
                      </Text>
                    </View>
                    {user?.referred_by && (
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabelGreen}>Referrer Earns (1/6)</Text>
                        <Text style={styles.summaryValueGreen}>
                          +{formatCurrency(calculateCommissions(parseFloat(amount) || 0).referralCommission)}
                        </Text>
                      </View>
                    )}
                    <View style={[styles.summaryRow, styles.summaryTotal]}>
                      <Text style={styles.summaryTotalLabel}>Merchant Receives</Text>
                      <Text style={styles.summaryTotalValue}>
                        {formatCurrency(calculateCommissions(parseFloat(amount) || 0).merchantAmount)}
                      </Text>
                    </View>
                  </View>
                )}

                {/* Inline Error Display */}
                {paymentError && (
                  <View style={styles.paymentErrorContainer}>
                    <Ionicons name="alert-circle" size={16} color={COLORS.error} />
                    <Text style={styles.paymentErrorText}>{paymentError}</Text>
                  </View>
                )}

                {/* Pay Button - Using TouchableOpacity directly for reliable web click handling */}
                <TouchableOpacity
                  style={[
                    styles.payButton,
                    (!amount || parseFloat(amount) <= 0 || loading || walletLoading) && styles.payButtonDisabled,
                  ]}
                  onPress={() => {
                    console.log('=== PAY BUTTON PRESSED (web) ===');
                    if (!amount || parseFloat(amount) <= 0 || loading || walletLoading) {
                      console.log('Button disabled, ignoring press');
                      return;
                    }
                    handlePayment();
                  }}
                  activeOpacity={0.7}
                  disabled={!amount || parseFloat(amount) <= 0 || loading || walletLoading}
                >
                  {loading ? (
                    <View style={styles.payButtonContent}>
                      <ActivityIndicator size="small" color={COLORS.white} />
                      <Text style={styles.payButtonText}>Processing...</Text>
                    </View>
                  ) : (
                    <Text style={styles.payButtonText}>
                      {requiresPin 
                        ? (hasPin 
                          ? `Verify PIN & Pay ${formatCurrency(paymentAmount)}` 
                          : `Set PIN & Pay ${formatCurrency(paymentAmount)}`) 
                        : `Pay ${formatCurrency(paymentAmount)}`}
                    </Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity 
                  style={styles.cancelButton}
                  onPress={closePaymentModal}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        ) : (
          <KeyboardAvoidingView 
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={styles.modalOverlay}
          >
            <View style={styles.paymentModal}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Enter Payment Amount</Text>
                <TouchableOpacity onPress={closePaymentModal}>
                  <Ionicons name="close" size={24} color={COLORS.text} />
                </TouchableOpacity>
              </View>

              {scannedBranch && (
                <View style={styles.merchantInfo}>
                  <View style={styles.merchantIconContainer}>
                    <Ionicons name="storefront" size={40} color={COLORS.secondary} />
                  </View>
                  <Text style={styles.merchantName}>
                    {scannedBranch.merchants?.business_name || 'Merchant'}
                  </Text>
                  <Text style={styles.branchName}>{scannedBranch.branch_name}</Text>
                  <View style={styles.verifiedBadge}>
                    <Ionicons name="shield-checkmark" size={14} color={COLORS.success} />
                    <Text style={styles.verifiedText}>Verified Merchant</Text>
                  </View>
                </View>
              )}

              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <View style={styles.amountInputContainer}>
                  <Text style={styles.amountLabel}>
                    {isPresetAmount ? 'Amount to Pay' : 'Payment Amount'}
                  </Text>
                  <View style={styles.amountInput}>
                    <Text style={styles.currencySymbol}>RM</Text>
                    <TextInput
                      style={[
                        styles.amountTextInput,
                        isPresetAmount && styles.amountTextInputDisabled
                      ]}
                      value={amount}
                      onChangeText={isPresetAmount ? undefined : setAmount}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      placeholderTextColor={COLORS.textMuted}
                      autoFocus={!isPresetAmount}
                      maxLength={10}
                      editable={!isPresetAmount}
                    />
                  </View>
                  {isPresetAmount && (
                    <Text style={styles.presetAmountNote}>
                      Amount set by merchant
                    </Text>
                  )}
                </View>

                <View style={styles.balanceInfo}>
                  <Ionicons name="wallet-outline" size={16} color={COLORS.textSecondary} />
                  <Text style={styles.balanceInfoText}>
                    Your balance: {walletLoading ? 'Loading...' : formatCurrency(wallet?.balance || 0)}
                  </Text>
                </View>

                {/* PIN Required Notice */}
                {requiresPin && (
                  <View style={[styles.pinNotice, !hasPin && styles.pinNoticeSetup]}>
                    <Ionicons name={hasPin ? "lock-closed" : "key"} size={16} color={hasPin ? COLORS.warning : COLORS.info} />
                    <Text style={[styles.pinNoticeText, !hasPin && styles.pinNoticeTextSetup]}>
                      {hasPin 
                        ? 'PIN verification required for this amount'
                        : 'PIN setup required for payments RM' + pinRequiredAmount + '+'}
                    </Text>
                  </View>
                )}

                {/* Quick Amount Buttons - Only show if not preset amount */}
                {!isPresetAmount && (
                  <>
                    <Text style={styles.quickAmountLabel}>Quick Select</Text>
                    <View style={styles.quickAmounts}>
                      {['10', '20', '50', '100'].map((quickAmount) => (
                        <TouchableOpacity
                          key={quickAmount}
                          style={[
                            styles.quickAmountButton,
                            amount === quickAmount && styles.quickAmountButtonActive
                          ]}
                          onPress={() => handleQuickAmount(quickAmount)}
                        >
                          <Text style={[
                            styles.quickAmountText,
                            amount === quickAmount && styles.quickAmountTextActive
                          ]}>
                            RM {quickAmount}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                )}

                {/* Payment Summary */}
                {amount && parseFloat(amount) > 0 && (
                  <View style={styles.paymentSummary}>
                    <View style={styles.summaryRow}>
                      <Text style={styles.summaryLabel}>Payment Amount</Text>
                      <Text style={styles.summaryValue}>
                        {formatCurrency(parseFloat(amount) || 0)}
                      </Text>
                    </View>
                    <View style={styles.summaryRow}>
                      <Text style={styles.summaryLabel}>Platform Fee ({PLATFORM_COMMISSION_RATE}%)</Text>
                      <Text style={styles.summaryValueSmall}>
                        {formatCurrency(calculateCommissions(parseFloat(amount) || 0).platformCommission)}
                      </Text>
                    </View>
                    <View style={styles.summaryRow}>
                      <Text style={styles.summaryLabelGreen}>Your Cashback (1/6)</Text>
                      <Text style={styles.summaryValueGreen}>
                        +{formatCurrency(calculateCommissions(parseFloat(amount) || 0).selfCashback)}
                      </Text>
                    </View>
                    {user?.referred_by && (
                      <View style={styles.summaryRow}>
                        <Text style={styles.summaryLabelGreen}>Referrer Earns (1/6)</Text>
                        <Text style={styles.summaryValueGreen}>
                          +{formatCurrency(calculateCommissions(parseFloat(amount) || 0).referralCommission)}
                        </Text>
                      </View>
                    )}
                    <View style={[styles.summaryRow, styles.summaryTotal]}>
                      <Text style={styles.summaryTotalLabel}>Merchant Receives</Text>
                      <Text style={styles.summaryTotalValue}>
                        {formatCurrency(calculateCommissions(parseFloat(amount) || 0).merchantAmount)}
                      </Text>
                    </View>
                  </View>
                )}

                {/* Inline Error Display */}
                {paymentError && (
                  <View style={styles.paymentErrorContainer}>
                    <Ionicons name="alert-circle" size={16} color={COLORS.error} />
                    <Text style={styles.paymentErrorText}>{paymentError}</Text>
                  </View>
                )}

                {/* Pay Button - Using TouchableOpacity for reliable native click handling */}
                <TouchableOpacity
                  style={[
                    styles.payButton,
                    (!amount || parseFloat(amount) <= 0 || loading || walletLoading) && styles.payButtonDisabled,
                  ]}
                  onPress={() => {
                    console.log('=== PAY BUTTON PRESSED (native) ===');
                    if (!amount || parseFloat(amount) <= 0 || loading || walletLoading) {
                      return;
                    }
                    handlePayment();
                  }}
                  activeOpacity={0.7}
                  disabled={!amount || parseFloat(amount) <= 0 || loading || walletLoading}
                >
                  {loading ? (
                    <View style={styles.payButtonContent}>
                      <ActivityIndicator size="small" color={COLORS.white} />
                      <Text style={styles.payButtonText}>Processing...</Text>
                    </View>
                  ) : (
                    <Text style={styles.payButtonText}>
                      {requiresPin 
                        ? (hasPin 
                          ? `Verify PIN & Pay ${formatCurrency(paymentAmount)}` 
                          : `Set PIN & Pay ${formatCurrency(paymentAmount)}`) 
                        : `Pay ${formatCurrency(paymentAmount)}`}
                    </Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity 
                  style={styles.cancelButton}
                  onPress={closePaymentModal}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        )}
      </Modal>


      {/* PIN Verification Modal */}
      <Modal
        visible={activeModal === 'pin'}
        animationType="slide"
        transparent
        onRequestClose={closePinModal}
      >
        <View style={styles.pinModalOverlay}>
          <View style={styles.pinModal}>
            {/* Header */}
            <View style={styles.pinModalHeader}>
              <TouchableOpacity onPress={closePinModal} style={styles.pinCloseButton}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            {/* Content */}
            <View style={styles.pinContent}>
              <View style={styles.pinIconContainer}>
                <Ionicons name="lock-closed" size={32} color={COLORS.secondary} />
              </View>

              <Text style={styles.pinTitle}>Enter PIN</Text>
              <Text style={styles.pinSubtitle}>
                PIN required for payments of RM{pinRequiredAmount} and above
              </Text>
              
              <Text style={styles.pinAmountText}>
                Amount: {formatCurrency(pendingPaymentAmount.current)}
              </Text>

              {renderPinDots()}

              {pinError ? (
                <Text style={styles.pinErrorText}>{pinError}</Text>
              ) : (
                <View style={styles.pinErrorPlaceholder} />
              )}

              {renderKeypad()}

              {pinLoading && (
                <View style={styles.pinLoadingOverlay}>
                  <ActivityIndicator size="large" color={COLORS.secondary} />
                  <Text style={styles.pinLoadingText}>Verifying PIN...</Text>
                </View>
              )}
            </View>
          </View>
        </View>
      </Modal>

      {/* PIN Setup Modal */}
      <Modal
        visible={activeModal === 'pin-setup'}
        animationType="slide"
        transparent
        onRequestClose={closeSetupModal}
      >
        <View style={styles.pinModalOverlay}>
          <View style={styles.pinSetupModal}>
            {/* Header */}
            <View style={styles.pinSetupHeader}>
              {setupStep === 'confirm' ? (
                <TouchableOpacity onPress={handleSetupBack} style={styles.pinBackButton}>
                  <Ionicons name="arrow-back" size={24} color={COLORS.text} />
                </TouchableOpacity>
              ) : (
                <View style={styles.pinBackButton} />
              )}
              <Text style={styles.pinSetupHeaderTitle}>
                Step {setupStep === 'create' ? '1' : '2'} of 2
              </Text>
              <TouchableOpacity onPress={closeSetupModal} style={styles.pinCloseButton}>
                <Ionicons name="close" size={24} color={COLORS.text} />
              </TouchableOpacity>
            </View>

            {/* Progress Bar */}
            <View style={styles.progressContainer}>
              <View style={styles.progressTrack}>
                <View 
                  style={[
                    styles.progressFill,
                    { width: setupStep === 'create' ? '50%' : '100%' }
                  ]} 
                />
              </View>
            </View>

            {/* Content */}
            <View style={styles.pinContent}>
              <View style={styles.pinIconContainer}>
                <Ionicons 
                  name={setupStep === 'create' ? 'key' : 'shield-checkmark'} 
                  size={32} 
                  color={COLORS.secondary} 
                />
              </View>

              <Text style={styles.pinTitle}>
                {setupStep === 'create' ? 'Create Your PIN' : 'Confirm Your PIN'}
              </Text>
              <Text style={styles.pinSubtitle}>
                {setupStep === 'create' 
                  ? 'Set up a 6-digit PIN to secure your transactions'
                  : 'Please re-enter your PIN to confirm'}
              </Text>
              
              <Text style={styles.pinAmountText}>
                Payment: {formatCurrency(pendingPaymentAmount.current)}
              </Text>

              {renderSetupPinDots()}

              {setupError ? (
                <View style={styles.setupErrorContainer}>
                  <Ionicons name="alert-circle" size={16} color={COLORS.error} />
                  <Text style={styles.setupErrorText}>{setupError}</Text>
                </View>
              ) : (
                <View style={styles.pinErrorPlaceholder} />
              )}

              {renderSetupKeypad()}

              {/* Tips - only show on create step */}
              {setupStep === 'create' && (
                <View style={styles.tipsContainer}>
                  <Text style={styles.tipsTitle}>PIN Tips:</Text>
                  <View style={styles.tipRow}>
                    <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
                    <Text style={styles.tipText}>Avoid sequential numbers (123456)</Text>
                  </View>
                  <View style={styles.tipRow}>
                    <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
                    <Text style={styles.tipText}>Avoid repeated digits (111111)</Text>
                  </View>
                </View>
              )}

              {setupLoading && (
                <View style={styles.pinLoadingOverlay}>
                  <ActivityIndicator size="large" color={COLORS.secondary} />
                  <Text style={styles.pinLoadingText}>Setting up your PIN...</Text>
                </View>
              )}
            </View>
          </View>
        </View>
      </Modal>

      {/* Success Modal */}
      <Modal
        visible={activeModal === 'success'}
        animationType="fade"
        transparent
        onRequestClose={() => setActiveModal('none')}
      >
        <View style={styles.successModalOverlay}>
          <View style={styles.successModal}>
            <View style={styles.successIcon}>
              <Ionicons name="checkmark-circle" size={80} color={COLORS.success} />
            </View>
            <Text style={styles.successTitle}>Payment Successful!</Text>
            {lastTransaction && (
              <>
                <Text style={styles.successAmount}>
                  {formatCurrency(lastTransaction.amount)}
                </Text>
                <Text style={styles.successMerchant}>
                  {lastTransaction.merchant}
                </Text>
                <Text style={styles.successBranch}>
                  {lastTransaction.branch}
                </Text>
                
                <View style={styles.successDetails}>
                  <View style={styles.successDetailRow}>
                    <Text style={styles.successDetailLabel}>Reference</Text>
                    <Text style={styles.successDetailValue}>{lastTransaction.reference}</Text>
                  </View>
                  <View style={styles.successDetailRow}>
                    <Text style={styles.successDetailLabel}>New Balance</Text>
                    <Text style={styles.successDetailValueHighlight}>
                      {formatCurrency(lastTransaction.newBalance)}
                    </Text>
                  </View>
                  {lastTransaction.selfCommission > 0 && (
                    <View style={styles.successDetailRow}>
                      <Text style={styles.successDetailLabelGreen}>Your Cashback (1/6)</Text>
                      <Text style={styles.successDetailValueGreen}>
                        +{formatCurrency(lastTransaction.selfCommission)}
                      </Text>
                    </View>
                  )}
                  {lastTransaction.referralCommission > 0 && (
                    <View style={styles.successDetailRow}>
                      <Text style={styles.successDetailLabelGreen}>Referrer Earned (1/6)</Text>
                      <Text style={styles.successDetailValueGreen}>
                        +{formatCurrency(lastTransaction.referralCommission)}
                      </Text>
                    </View>
                  )}
                </View>

              </>
            )}
            <Button
              title="Done"
              onPress={() => setActiveModal('none')}
              fullWidth
              style={{ marginTop: SPACING.lg }}
            />
          </View>
        </View>
      </Modal>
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
  balanceCard: {
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  balanceLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  balanceAmount: {
    color: COLORS.secondary,
    fontSize: 28,
    fontWeight: '700',
  },
  scanButton: {
    marginHorizontal: SPACING.lg,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.xl,
    padding: SPACING.xl,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: COLORS.secondary + '30',
    borderStyle: 'dashed',
  },
  scanIconContainer: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  scanButtonText: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  scanButtonSubtext: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  cancelProcessingButton: {
    marginTop: SPACING.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    backgroundColor: COLORS.error + '20',
    borderRadius: BORDER_RADIUS.md,
  },
  cancelProcessingText: {
    color: COLORS.error,
    fontSize: 14,
    fontWeight: '600',
  },
  instructions: {
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.xl,
  },
  instructionsTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  instructionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  instructionNumber: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.secondary,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  instructionNumberText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  instructionText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    flex: 1,
  },
  commissionInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.lg,
    padding: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
  },
  commissionInfoText: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginLeft: SPACING.xs,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'flex-end',
  },
  paymentModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
    paddingBottom: SPACING.xl + 20,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  modalTitle: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
  },
  merchantInfo: {
    alignItems: 'center',
    paddingVertical: SPACING.lg,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    marginBottom: SPACING.lg,
  },
  merchantIconContainer: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  merchantName: {
    color: COLORS.text,
    fontSize: 20,
    fontWeight: '700',
    marginTop: SPACING.sm,
    textAlign: 'center',
  },
  branchName: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginTop: SPACING.xs,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.success + '15',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: BORDER_RADIUS.full,
    marginTop: SPACING.sm,
  },
  verifiedText: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 4,
  },
  amountInputContainer: {
    marginBottom: SPACING.md,
  },
  amountLabel: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  amountInput: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
  },
  currencySymbol: {
    color: COLORS.textSecondary,
    fontSize: 28,
    marginRight: SPACING.sm,
    fontWeight: '600',
  },
  amountTextInput: {
    color: COLORS.text,
    fontSize: 48,
    fontWeight: '700',
    minWidth: 150,
    textAlign: 'center',
  },
  amountTextInputDisabled: {
    color: COLORS.secondary,
  },
  presetAmountNote: {
    color: COLORS.textMuted,
    fontSize: 12,
    textAlign: 'center',
    marginTop: SPACING.xs,
  },
  balanceInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  balanceInfoText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginLeft: SPACING.xs,
  },
  pinNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.warning + '15',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.md,
  },
  pinNoticeSetup: {
    backgroundColor: COLORS.info + '15',
  },
  pinNoticeText: {
    color: COLORS.warning,
    fontSize: 13,
    fontWeight: '500',
    marginLeft: SPACING.xs,
  },
  pinNoticeTextSetup: {
    color: COLORS.info,
  },
  quickAmountLabel: {
    color: COLORS.textSecondary,
    fontSize: 12,
    marginBottom: SPACING.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  quickAmounts: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.lg,
  },
  quickAmountButton: {
    flex: 1,
    backgroundColor: COLORS.card,
    paddingVertical: SPACING.sm,
    marginHorizontal: 4,
    borderRadius: BORDER_RADIUS.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  quickAmountButtonActive: {
    backgroundColor: COLORS.secondary + '20',
    borderColor: COLORS.secondary,
  },
  quickAmountText: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '600',
  },
  quickAmountTextActive: {
    color: COLORS.secondary,
  },
  paymentSummary: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.xs,
  },
  summaryLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  summaryLabelGreen: {
    color: COLORS.success,
    fontSize: 13,
  },
  summaryValue: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  summaryValueSmall: {
    color: COLORS.textMuted,
    fontSize: 13,
  },
  summaryValueGreen: {
    color: COLORS.success,
    fontSize: 13,
    fontWeight: '600',
  },
  summaryTotal: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.sm,
    marginTop: SPACING.xs,
    marginBottom: 0,
  },
  summaryTotalLabel: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
  },
  summaryTotalValue: {
    color: COLORS.secondary,
    fontSize: 16,
    fontWeight: '700',
  },
  cancelButton: {
    alignItems: 'center',
    paddingVertical: SPACING.md,
    marginTop: SPACING.sm,
  },
  cancelButtonText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    fontWeight: '500',
  },
  // PIN Modal Styles
  pinModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'flex-end',
  },
  pinModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: 40,
  },
  pinModalHeader: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    padding: SPACING.md,
  },
  pinCloseButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinContent: {
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
  },
  pinIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.secondary + '20',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  pinTitle: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: SPACING.xs,
  },
  pinSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.sm,
  },
  pinAmountText: {
    color: COLORS.secondary,
    fontSize: 18,
    fontWeight: '600',
    marginBottom: SPACING.lg,
  },
  pinDotsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: SPACING.md,
    marginBottom: SPACING.md,
  },
  pinDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COLORS.border,
    backgroundColor: 'transparent',
  },
  pinDotFilled: {
    backgroundColor: COLORS.secondary,
    borderColor: COLORS.secondary,
  },
  pinDotError: {
    borderColor: COLORS.error,
  },
  pinErrorText: {
    color: COLORS.error,
    fontSize: 13,
    textAlign: 'center',
    height: 20,
    marginBottom: SPACING.sm,
  },
  pinErrorPlaceholder: {
    height: 20,
    marginBottom: SPACING.sm,
  },
  keypad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    width: '100%',
    maxWidth: 300,
  },
  keypadButton: {
    width: '33.33%',
    aspectRatio: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keypadButtonEmpty: {
    backgroundColor: 'transparent',
  },
  keypadButtonText: {
    color: COLORS.text,
    fontSize: 28,
    fontWeight: '500',
  },
  pinLoadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    alignItems: 'center',
    justifyContent: 'center',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  pinLoadingText: {
    color: COLORS.text,
    fontSize: 16,
    marginTop: SPACING.md,
  },
  // PIN Setup Modal Styles
  pinSetupModal: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: 40,
    maxHeight: '95%',
  },
  pinSetupHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: SPACING.md,
  },
  pinSetupHeaderTitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
  },
  pinBackButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressContainer: {
    paddingHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
  },
  progressTrack: {
    height: 4,
    backgroundColor: COLORS.border,
    borderRadius: 2,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.secondary,
    borderRadius: 2,
  },
  setupErrorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.error + '15',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.sm,
    gap: SPACING.xs,
  },
  setupErrorText: {
    color: COLORS.error,
    fontSize: 13,
    flex: 1,
  },
  tipsContainer: {
    marginTop: SPACING.lg,
    padding: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    width: '100%',
    maxWidth: 300,
  },
  tipsTitle: {
    color: COLORS.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: SPACING.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginBottom: 4,
  },
  tipText: {
    color: COLORS.textMuted,
    fontSize: 12,
  },
  // Success Modal Styles
  successModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.lg,
  },
  successModal: {
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.xl,
    padding: SPACING.lg,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
  },
  successIcon: {
    marginBottom: SPACING.md,
  },
  successTitle: {
    color: COLORS.text,
    fontSize: 24,
    fontWeight: '700',
    marginBottom: SPACING.md,
  },
  successAmount: {
    color: COLORS.secondary,
    fontSize: 36,
    fontWeight: '700',
    marginBottom: SPACING.sm,
  },
  successMerchant: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
  },
  successBranch: {
    color: COLORS.textSecondary,
    fontSize: 14,
    marginBottom: SPACING.md,
  },
  successDetails: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    width: '100%',
  },
  successDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.xs,
  },
  successDetailLabel: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  successDetailLabelGreen: {
    color: COLORS.success,
    fontSize: 13,
  },
  successDetailValue: {
    color: COLORS.text,
    fontSize: 13,
    fontWeight: '500',
  },
  successDetailValueHighlight: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '700',
  },
  successDetailValueGreen: {
    color: COLORS.success,
    fontSize: 13,
    fontWeight: '600',
  },
  // Pay Button Styles
  payButton: {
    backgroundColor: COLORS.secondary,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.sm,
    minHeight: 52,
    cursor: Platform.OS === 'web' ? 'pointer' : undefined,
  } as any,
  payButtonDisabled: {
    backgroundColor: COLORS.secondary + '50',
    cursor: Platform.OS === 'web' ? 'not-allowed' : undefined,
  } as any,
  payButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
  },
  payButtonText: {
    color: COLORS.white,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  // Payment Error Styles
  paymentErrorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.error + '15',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.sm,
    gap: SPACING.xs,
  },
  paymentErrorText: {
    color: COLORS.error,
    fontSize: 13,
    flex: 1,
  },
  // Split Bill Link Styles
  splitBillLink: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.md,
    padding: SPACING.md,
    backgroundColor: COLORS.secondary + '10',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.secondary + '30',
  },
  splitBillLinkText: {
    flex: 1,
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '500',
    marginLeft: SPACING.sm,
  },
  // Test QR Link Styles
  testQRLink: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    padding: SPACING.md,
    backgroundColor: COLORS.info + '10',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.info + '30',
  },
  testQRLinkText: {
    flex: 1,
    color: COLORS.info,
    fontSize: 14,
    fontWeight: '500',
    marginLeft: SPACING.sm,
  },
});
