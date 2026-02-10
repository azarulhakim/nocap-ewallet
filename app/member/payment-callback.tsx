import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Platform,
  ScrollView,
  Animated,
  Dimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { COLORS, SPACING, BORDER_RADIUS, formatCurrency } from '../lib/constants';
import { invokeEdgeFunction } from '../lib/supabase';
import { useAppStore } from '../lib/store';
import { ensureWalletExists } from '../lib/walletUtils';
import { restoreSession } from '../lib/sessionStorage';
import { parseRedirectParams, isPaymentSuccessful, isPaymentFailed } from '../lib/raudhahpayConfig';

const isWeb = Platform.OS === 'web';
const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

// Polling configuration
const POLL_INTERVAL_MS = 3000;
const POLL_MAX_ATTEMPTS = 30;
const SESSION_WAIT_MAX_MS = 15000;
const AUTO_REDIRECT_DELAY_MS = 5000;

type PaymentStatus = 'waiting-session' | 'verifying' | 'success' | 'failed' | 'timeout' | 'error';

// Confetti particle
interface ConfettiParticle {
  id: number;
  x: Animated.Value;
  y: Animated.Value;
  rotation: Animated.Value;
  opacity: Animated.Value;
  color: string;
  size: number;
}

const CONFETTI_COLORS = ['#10B981', '#6366F1', '#F59E0B', '#3B82F6', '#EC4899', '#8B5CF6', '#14B8A6', '#F97316'];

export default function PaymentCallbackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    ref?: string; status?: string; billcode?: string;
    order_id?: string; status_id?: string; bill_code?: string;
  }>();
  const { user, wallet, setUser, setWallet } = useAppStore();

  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('waiting-session');
  const [statusMessage, setStatusMessage] = useState('Restoring your session...');
  const [amount, setAmount] = useState<number | null>(null);
  const [reference, setReference] = useState<string>('');
  const [billCode, setBillCode] = useState<string>('');
  const [gatewayStatusId, setGatewayStatusId] = useState<string>('');
  const [pollAttempt, setPollAttempt] = useState(0);
  const [newBalance, setNewBalance] = useState<number | null>(null);
  const [debugLog, setDebugLog] = useState<string[]>([]);
  const [showDebug, setShowDebug] = useState(false);
  const [redirectCountdown, setRedirectCountdown] = useState<number | null>(null);
  const [confettiParticles, setConfettiParticles] = useState<ConfettiParticle[]>([]);

  const pollActiveRef = useRef(true);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionWaitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const hasStartedRef = useRef(false);
  const resolvedUserIdRef = useRef<string | null>(null);

  // Animations
  const iconScale = useRef(new Animated.Value(0)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const balanceScale = useRef(new Animated.Value(0)).current;

  const addLog = useCallback((msg: string) => {
    const timestamp = new Date().toISOString().split('T')[1].split('.')[0];
    const logEntry = `[${timestamp}] ${msg}`;
    console.log(`[PaymentCallback] ${msg}`);
    setDebugLog(prev => [...prev.slice(-30), logEntry]);
  }, []);

  // =========================================================================
  // CONFETTI ANIMATION
  // =========================================================================
  const triggerConfetti = useCallback(() => {
    const particles: ConfettiParticle[] = [];
    const numParticles = 40;

    for (let i = 0; i < numParticles; i++) {
      particles.push({
        id: i,
        x: new Animated.Value(SCREEN_WIDTH / 2),
        y: new Animated.Value(-20),
        rotation: new Animated.Value(0),
        opacity: new Animated.Value(1),
        color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
        size: Math.random() * 8 + 4,
      });
    }

    setConfettiParticles(particles);

    particles.forEach((particle, index) => {
      const targetX = Math.random() * SCREEN_WIDTH;
      const targetY = SCREEN_HEIGHT + 50;
      const duration = 2000 + Math.random() * 1500;
      const delay = Math.random() * 400;

      Animated.parallel([
        Animated.timing(particle.x, {
          toValue: targetX,
          duration,
          delay,
          useNativeDriver: true,
        }),
        Animated.timing(particle.y, {
          toValue: targetY,
          duration,
          delay,
          useNativeDriver: true,
        }),
        Animated.timing(particle.rotation, {
          toValue: Math.random() * 720 - 360,
          duration,
          delay,
          useNativeDriver: true,
        }),
        Animated.timing(particle.opacity, {
          toValue: 0,
          duration: duration - 300,
          delay: delay + 300,
          useNativeDriver: true,
        }),
      ]).start();
    });

    // Clean up after animation
    setTimeout(() => setConfettiParticles([]), 4000);
  }, []);

  // =========================================================================
  // SUCCESS ANIMATION
  // =========================================================================
  const playSuccessAnimation = useCallback(() => {
    iconScale.setValue(0);
    contentOpacity.setValue(0);
    balanceScale.setValue(0);

    Animated.sequence([
      Animated.spring(iconScale, {
        toValue: 1,
        friction: 4,
        tension: 80,
        useNativeDriver: true,
      }),
      Animated.parallel([
        Animated.timing(contentOpacity, {
          toValue: 1,
          duration: 400,
          useNativeDriver: true,
        }),
        Animated.spring(balanceScale, {
          toValue: 1,
          friction: 5,
          tension: 60,
          useNativeDriver: true,
        }),
      ]),
    ]).start();

    triggerConfetti();
  }, [iconScale, contentOpacity, balanceScale, triggerConfetti]);

  // =========================================================================
  // EXTRACT PARAMETERS FROM URL
  // =========================================================================
  const extractParams = useCallback((): { ref: string; billcode: string; statusId: string; orderId: string } => {
    let ref = params.ref || '';
    let bc = params.billcode || params.bill_code || '';
    let sid = params.status_id || params.status || '';
    let oid = params.order_id || '';

    // On web, also parse from window.location (more reliable for redirects)
    if (isWeb && typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      ref = ref || urlParams.get('ref') || urlParams.get('reference') || urlParams.get('order_id') || '';
      bc = bc || urlParams.get('billcode') || urlParams.get('bill_code') || urlParams.get('bill_no') || '';
      sid = sid || urlParams.get('status_id') || urlParams.get('statusId') || urlParams.get('status') || '';
      oid = oid || urlParams.get('order_id') || urlParams.get('orderId') || '';

      // Also check hash params
      if (!ref && window.location.hash) {
        const hashParams = new URLSearchParams(window.location.hash.replace('#', '?'));
        ref = hashParams.get('ref') || hashParams.get('reference') || '';
      }

      // Also try parseRedirectParams helper
      if (!ref || !bc) {
        const redirectParams = parseRedirectParams();
        ref = ref || redirectParams.reference || '';
        bc = bc || redirectParams.billcode || '';
        sid = sid || redirectParams.statusId || '';
        oid = oid || redirectParams.orderId || '';
      }
    }

    return { ref, billcode: bc, statusId: sid, orderId: oid };
  }, [params]);

  // =========================================================================
  // SESSION RESOLUTION
  // =========================================================================
  const resolveUserId = useCallback(async (): Promise<string | null> => {
    if (user?.id) {
      addLog(`User found in store: ${user.id}`);
      return user.id;
    }
    addLog('User not in store, trying localStorage...');
    try {
      const session = await restoreSession();
      if (session?.user?.id) {
        addLog(`User found in localStorage: ${session.user.id}`);
        if (setUser && session.user) setUser(session.user as any);
        if (session.wallet && setWallet) setWallet(session.wallet as any);
        return session.user.id;
      }
    } catch (e: any) {
      addLog(`localStorage restore failed: ${e.message}`);
    }
    return null;
  }, [user, addLog, setUser, setWallet]);

  // =========================================================================
  // AUTO-REDIRECT COUNTDOWN
  // =========================================================================
  const startAutoRedirect = useCallback(() => {
    let countdown = Math.floor(AUTO_REDIRECT_DELAY_MS / 1000);
    setRedirectCountdown(countdown);

    countdownTimerRef.current = setInterval(() => {
      countdown -= 1;
      setRedirectCountdown(countdown);
      if (countdown <= 0) {
        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
        router.replace('/member/wallet');
      }
    }, 1000);

    redirectTimerRef.current = setTimeout(() => {
      // Safety fallback
    }, AUTO_REDIRECT_DELAY_MS + 1000);
  }, [router]);

  // =========================================================================
  // MAIN INITIALIZATION
  // =========================================================================
  useEffect(() => {
    if (hasStartedRef.current) return;
    hasStartedRef.current = true;

    const { ref, billcode, statusId, orderId } = extractParams();
    if (ref) { setReference(ref); addLog(`Reference: ${ref}`); }
    if (billcode) { setBillCode(billcode); addLog(`Bill code: ${billcode}`); }
    if (statusId) { setGatewayStatusId(statusId); addLog(`Status ID: ${statusId}`); }
    if (orderId) addLog(`Order ID: ${orderId}`);

    // If gateway already told us the status, use it as a hint
    if (statusId && isPaymentFailed(statusId)) {
      addLog('Gateway indicates payment failed');
    }

    initializeVerification(ref, billcode, statusId);

    return () => {
      pollActiveRef.current = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      if (sessionWaitTimerRef.current) clearTimeout(sessionWaitTimerRef.current);
      if (redirectTimerRef.current) clearTimeout(redirectTimerRef.current);
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    };
  }, []);

  // React to user becoming available
  useEffect(() => {
    if (user?.id && !resolvedUserIdRef.current) {
      addLog(`User became available: ${user.id}`);
      resolvedUserIdRef.current = user.id;
      if (paymentStatus === 'waiting-session') {
        const { ref } = extractParams();
        if (ref) startPolling(ref, user.id);
        else verifyPendingTopups(user.id);
      }
    }
  }, [user?.id]);

  const initializeVerification = async (ref: string, billcode: string, statusId: string) => {
    setPaymentStatus('waiting-session');
    setStatusMessage('Restoring your session...');

    const userId = await resolveUserId();
    if (userId) {
      resolvedUserIdRef.current = userId;
      addLog(`Session resolved, userId: ${userId}`);
      if (ref) startPolling(ref, userId);
      else if (billcode) startPolling(billcode, userId);
      else { addLog('No reference, checking pending topups...'); verifyPendingTopups(userId); }
      return;
    }

    addLog('Waiting for session restoration...');
    sessionWaitTimerRef.current = setTimeout(() => {
      if (!resolvedUserIdRef.current) {
        resolveUserId().then(retryUserId => {
          if (retryUserId) {
            resolvedUserIdRef.current = retryUserId;
            if (ref) startPolling(ref, retryUserId);
            else verifyPendingTopups(retryUserId);
          } else {
            setPaymentStatus('error');
            setStatusMessage(
              'Unable to restore your session. Your payment may still be processing.\n\n' +
              'Please return to the app and check your wallet balance.'
            );
          }
        });
      }
    }, SESSION_WAIT_MAX_MS);
  };

  // =========================================================================
  // POLLING
  // =========================================================================
  const startPolling = (ref: string, userId: string) => {
    pollActiveRef.current = true;
    setPollAttempt(0);
    setPaymentStatus('verifying');
    setStatusMessage('Verifying your payment...');
    addLog(`Starting polling for ref: ${ref}`);
    pollOnce(ref, userId, 0, Date.now());
  };

  const pollOnce = async (ref: string, userId: string, attempt: number, startTime: number) => {
    if (!pollActiveRef.current) return;
    if (attempt >= POLL_MAX_ATTEMPTS) {
      addLog(`Polling timed out after ${attempt} attempts`);
      setPaymentStatus('timeout');
      setStatusMessage('Payment verification timed out. Your wallet will be updated automatically once confirmed.');
      return;
    }
    setPollAttempt(attempt + 1);
    if (attempt < 3) setStatusMessage('Verifying your payment...');
    else if (attempt < 8) setStatusMessage('Checking with payment gateway...');
    else if (attempt < 15) setStatusMessage('Still waiting for confirmation...');
    else setStatusMessage('This is taking longer than usual...');

    try {
      addLog(`Poll attempt ${attempt + 1}...`);
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'poll-verify',
        reference: ref,
        userId: userId,
      });
      if (!pollActiveRef.current) return;
      if (error) { addLog(`Poll error: ${error.message}`); scheduleNextPoll(ref, userId, attempt + 1, startTime); return; }

      const status = data?.status;
      addLog(`Poll result: status=${status}, amount=${data?.amount}`);

      if (status === 'completed') {
        pollActiveRef.current = false;
        setAmount(data?.amount || null);
        addLog('Payment CONFIRMED!');
        try {
          const walletData = await ensureWalletExists(userId);
          if (walletData) { setWallet(walletData); setNewBalance(walletData.balance); addLog(`Wallet refreshed, balance: ${walletData.balance}`); }
        } catch (e: any) { addLog(`Wallet refresh error: ${e.message}`); }
        setPaymentStatus('success');
        setStatusMessage('Payment confirmed!');
        playSuccessAnimation();
        startAutoRedirect();
        return;
      }
      if (status === 'failed') {
        pollActiveRef.current = false;
        setPaymentStatus('failed');
        setStatusMessage('Payment was not successful. Please try again.');
        addLog('Payment FAILED');
        return;
      }
      if (data?.should_continue_polling !== false) scheduleNextPoll(ref, userId, attempt + 1, startTime);
      else { addLog('Server says stop polling'); setPaymentStatus('timeout'); setStatusMessage('Payment verification timed out. Your wallet will be updated automatically once confirmed.'); }
    } catch (e: any) {
      addLog(`Poll exception: ${e.message}`);
      if (pollActiveRef.current) scheduleNextPoll(ref, userId, attempt + 1, startTime);
    }
  };

  const scheduleNextPoll = (ref: string, userId: string, nextAttempt: number, startTime: number) => {
    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    pollTimerRef.current = setTimeout(() => pollOnce(ref, userId, nextAttempt, startTime), POLL_INTERVAL_MS);
  };

  const verifyPendingTopups = async (userId: string) => {
    addLog('Verifying pending topups...');
    setPaymentStatus('verifying');
    setStatusMessage('Checking for recent payments...');
    try {
      const { data, error } = await invokeEdgeFunction('raudhahpay-topup', {
        action: 'verify-pending-topups', userId,
      });
      if (!error && data?.verified > 0) {
        const completedResults = (data.results || []).filter((r: any) => r.status === 'completed' && !r.already_processed);
        const totalVerified = completedResults.reduce((sum: number, r: any) => sum + Number(r.amount || 0), 0);
        if (totalVerified > 0) {
          setAmount(totalVerified);
          addLog(`Verified ${completedResults.length} pending topup(s), total: ${totalVerified}`);
          try { const wd = await ensureWalletExists(userId); if (wd) { setWallet(wd); setNewBalance(wd.balance); } } catch (e: any) { addLog(`Wallet refresh error: ${e.message}`); }
          setPaymentStatus('success');
          setStatusMessage('Payment confirmed!');
          playSuccessAnimation();
          startAutoRedirect();
        } else {
          setPaymentStatus('timeout');
          setStatusMessage('No new payments confirmed yet. Your wallet will be updated automatically.');
        }
      } else {
        setPaymentStatus('timeout');
        setStatusMessage('Payment is still being processed. Your wallet will be updated automatically once confirmed.');
      }
    } catch (e: any) {
      addLog(`Verify pending error: ${e.message}`);
      setPaymentStatus('error');
      setStatusMessage('Unable to verify payment. Please check your wallet balance.');
    }
  };

  // =========================================================================
  // ACTIONS
  // =========================================================================
  const handleGoToWallet = () => {
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    router.replace('/member/wallet');
  };
  const handleGoToTopUp = () => router.replace('/member/topup');
  const handleGoHome = () => router.replace('/member');
  const handleRetryVerification = () => {
    const userId = resolvedUserIdRef.current || user?.id;
    if (!userId) {
      resolveUserId().then(id => {
        if (id) { resolvedUserIdRef.current = id; if (reference) startPolling(reference, id); else verifyPendingTopups(id); }
        else { setPaymentStatus('error'); setStatusMessage('Please log in and check your wallet balance.'); }
      });
      return;
    }
    if (reference) startPolling(reference, userId);
    else verifyPendingTopups(userId);
  };

  const getStatusIcon = (): { name: string; color: string; bgColor: string } => {
    switch (paymentStatus) {
      case 'success': return { name: 'checkmark-circle', color: COLORS.success, bgColor: COLORS.success + '15' };
      case 'failed': return { name: 'close-circle', color: COLORS.error, bgColor: COLORS.error + '15' };
      case 'timeout': return { name: 'time', color: COLORS.warning, bgColor: COLORS.warning + '15' };
      case 'error': return { name: 'alert-circle', color: COLORS.error, bgColor: COLORS.error + '15' };
      default: return { name: 'sync', color: COLORS.primary, bgColor: COLORS.primary + '15' };
    }
  };

  const icon = getStatusIcon();
  const isLoading = paymentStatus === 'verifying' || paymentStatus === 'waiting-session';

  return (
    <View style={styles.container}>
      {/* Confetti Layer */}
      {confettiParticles.map(particle => (
        <Animated.View
          key={particle.id}
          style={[
            styles.confettiParticle,
            {
              width: particle.size,
              height: particle.size * 1.5,
              backgroundColor: particle.color,
              borderRadius: particle.size / 4,
              transform: [
                { translateX: particle.x },
                { translateY: particle.y },
                { rotate: particle.rotation.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] }) },
              ],
              opacity: particle.opacity,
            },
          ]}
        />
      ))}

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.content}>
          {/* Status Icon */}
          <View style={styles.iconContainer}>
            {isLoading ? (
              <View style={styles.spinnerContainer}>
                <View style={styles.spinnerRing}>
                  <ActivityIndicator size="large" color={COLORS.primary} style={{ transform: [{ scale: 2 }] }} />
                </View>
                <View style={styles.spinnerPulse} />
              </View>
            ) : paymentStatus === 'success' ? (
              <Animated.View style={[styles.successIconCircle, { transform: [{ scale: iconScale }] }]}>
                <Ionicons name="checkmark" size={56} color="#FFFFFF" />
              </Animated.View>
            ) : (
              <View style={[styles.iconCircle, { backgroundColor: icon.bgColor }]}>
                <Ionicons name={icon.name as any} size={72} color={icon.color} />
              </View>
            )}
          </View>

          {/* Status Title */}
          {paymentStatus === 'success' ? (
            <Animated.View style={{ opacity: contentOpacity }}>
              <Text style={styles.successTitle}>Payment Successful!</Text>
            </Animated.View>
          ) : (
            <Text style={styles.title}>
              {paymentStatus === 'waiting-session' ? 'Restoring Session' :
               paymentStatus === 'verifying' ? 'Verifying Payment' :
               paymentStatus === 'failed' ? 'Payment Failed' :
               paymentStatus === 'timeout' ? 'Verification Pending' :
               'Verification Error'}
            </Text>
          )}

          {/* Status Message */}
          <Text style={styles.message}>{statusMessage}</Text>

          {/* Amount Display (Success) */}
          {paymentStatus === 'success' && amount != null && amount > 0 && (
            <Animated.View style={[styles.amountCard, { transform: [{ scale: balanceScale }] }]}>
              <Text style={styles.amountLabel}>Amount Credited</Text>
              <Text style={styles.amountValue}>+{formatCurrency(amount)}</Text>
            </Animated.View>
          )}

          {/* New Balance (Success) */}
          {paymentStatus === 'success' && newBalance !== null && (
            <Animated.View style={[styles.balanceCard, { opacity: contentOpacity }]}>
              <View style={styles.balanceRow}>
                <Ionicons name="wallet" size={20} color={COLORS.primary} />
                <Text style={styles.balanceLabel}>New Wallet Balance</Text>
              </View>
              <Text style={styles.balanceValue}>{formatCurrency(newBalance)}</Text>
            </Animated.View>
          )}

          {/* Reference */}
          {reference ? (
            <View style={styles.referenceCard}>
              <Text style={styles.referenceLabel}>Reference</Text>
              <Text style={styles.referenceValue} selectable>{reference}</Text>
            </View>
          ) : null}

          {/* Gateway Status Info */}
          {gatewayStatusId && paymentStatus !== 'success' && (
            <View style={styles.gatewayInfoCard}>
              <Ionicons name="information-circle" size={16} color={COLORS.textMuted} />
              <Text style={styles.gatewayInfoText}>
                Gateway status: {gatewayStatusId}{billCode ? ` | Bill: ${billCode}` : ''}
              </Text>
            </View>
          )}

          {/* Poll Progress */}
          {paymentStatus === 'verifying' && pollAttempt > 0 && (
            <View style={styles.progressContainer}>
              <View style={styles.progressBar}>
                <View style={[styles.progressFill, { width: `${Math.min((pollAttempt / POLL_MAX_ATTEMPTS) * 100, 100)}%` }]} />
              </View>
              <Text style={styles.pollProgress}>
                Checking... ({pollAttempt}/{POLL_MAX_ATTEMPTS})
              </Text>
            </View>
          )}

          {/* Auto-redirect countdown */}
          {paymentStatus === 'success' && redirectCountdown !== null && redirectCountdown > 0 && (
            <Animated.View style={[styles.redirectNote, { opacity: contentOpacity }]}>
              <Ionicons name="arrow-forward-circle" size={16} color={COLORS.primary} />
              <Text style={styles.redirectText}>
                Redirecting to wallet in {redirectCountdown}s...
              </Text>
            </Animated.View>
          )}

          {/* Action Buttons */}
          <View style={styles.actions}>
            {paymentStatus === 'success' && (
              <>
                <TouchableOpacity style={styles.primaryButton} onPress={handleGoToWallet}>
                  <Ionicons name="wallet" size={20} color="#FFFFFF" />
                  <Text style={styles.primaryButtonText}>Go to Wallet</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.secondaryButton} onPress={handleGoHome}>
                  <Text style={styles.secondaryButtonText}>Back to Home</Text>
                </TouchableOpacity>
              </>
            )}
            {paymentStatus === 'failed' && (
              <>
                <TouchableOpacity style={styles.primaryButton} onPress={handleGoToTopUp}>
                  <Ionicons name="refresh" size={20} color="#FFFFFF" />
                  <Text style={styles.primaryButtonText}>Try Again</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.secondaryButton} onPress={handleRetryVerification}>
                  <Ionicons name="search" size={18} color={COLORS.text} />
                  <Text style={styles.secondaryButtonText}>Re-check Status</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.tertiaryButton} onPress={handleGoHome}>
                  <Text style={styles.tertiaryButtonText}>Back to Home</Text>
                </TouchableOpacity>
              </>
            )}
            {(paymentStatus === 'timeout' || paymentStatus === 'error') && (
              <>
                <TouchableOpacity style={styles.primaryButton} onPress={handleRetryVerification}>
                  <Ionicons name="refresh" size={20} color="#FFFFFF" />
                  <Text style={styles.primaryButtonText}>Check Again</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.secondaryButton} onPress={handleGoToWallet}>
                  <Ionicons name="wallet" size={18} color={COLORS.text} />
                  <Text style={styles.secondaryButtonText}>Go to Wallet</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.tertiaryButton} onPress={handleGoHome}>
                  <Text style={styles.tertiaryButtonText}>Back to Home</Text>
                </TouchableOpacity>
              </>
            )}
            {isLoading && (
              <TouchableOpacity style={styles.cancelButton} onPress={handleGoHome}>
                <Text style={styles.cancelButtonText}>Cancel & Go Home</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Info Note */}
          {(paymentStatus === 'timeout' || paymentStatus === 'verifying') && (
            <View style={styles.infoNote}>
              <Ionicons name="information-circle" size={18} color={COLORS.info} />
              <Text style={styles.infoNoteText}>
                Your wallet will be updated automatically once the payment is confirmed by the bank. This usually takes a few seconds but can take up to a few minutes.
              </Text>
            </View>
          )}

          {/* Debug Toggle */}
          {debugLog.length > 0 && (
            <TouchableOpacity style={styles.debugToggle} onPress={() => setShowDebug(!showDebug)}>
              <Ionicons name="bug" size={14} color={COLORS.textMuted} />
              <Text style={styles.debugToggleText}>
                {showDebug ? 'Hide' : 'Show'} Debug Log ({debugLog.length})
              </Text>
            </TouchableOpacity>
          )}
          {showDebug && debugLog.length > 0 && (
            <View style={styles.debugContainer}>
              <Text style={styles.debugTitle}>Debug Log</Text>
              {debugLog.map((log, i) => (
                <Text key={i} style={styles.debugLine}>{log}</Text>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  scrollContent: { flexGrow: 1 },
  content: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: SPACING.xl, paddingTop: 80, paddingBottom: 40, minHeight: '100%' as any,
  },
  // Confetti
  confettiParticle: { position: 'absolute', zIndex: 100 },
  // Icon
  iconContainer: { marginBottom: SPACING.xl, width: 130, height: 130, alignItems: 'center', justifyContent: 'center' },
  spinnerContainer: { width: 130, height: 130, alignItems: 'center', justifyContent: 'center' },
  spinnerRing: { width: 100, height: 100, alignItems: 'center', justifyContent: 'center' },
  spinnerPulse: {
    position: 'absolute', width: 120, height: 120, borderRadius: 60,
    backgroundColor: COLORS.primary + '08', borderWidth: 2, borderColor: COLORS.primary + '20',
  },
  successIconCircle: {
    width: 120, height: 120, borderRadius: 60, backgroundColor: COLORS.success,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: COLORS.success, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.35, shadowRadius: 16, elevation: 10,
  },
  iconCircle: { width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center' },
  // Titles
  title: { color: COLORS.text, fontSize: 24, fontWeight: '700', textAlign: 'center', marginBottom: SPACING.sm },
  successTitle: { color: COLORS.success, fontSize: 26, fontWeight: '800', textAlign: 'center', marginBottom: SPACING.sm },
  message: { color: COLORS.textSecondary, fontSize: 15, textAlign: 'center', lineHeight: 22, marginBottom: SPACING.lg, maxWidth: 340 },
  // Amount
  amountCard: {
    backgroundColor: COLORS.success + '12', borderRadius: BORDER_RADIUS.xl, padding: SPACING.lg,
    alignItems: 'center', width: '100%', maxWidth: 300, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.success + '30',
  },
  amountLabel: { color: COLORS.success, fontSize: 13, fontWeight: '500', marginBottom: SPACING.xs },
  amountValue: { color: COLORS.success, fontSize: 40, fontWeight: '800' },
  // Balance
  balanceCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, padding: SPACING.lg,
    alignItems: 'center', width: '100%', maxWidth: 300, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
  },
  balanceRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, marginBottom: SPACING.xs },
  balanceLabel: { color: COLORS.textSecondary, fontSize: 13 },
  balanceValue: { color: COLORS.primary, fontSize: 30, fontWeight: '800' },
  // Reference
  referenceCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md, padding: SPACING.md,
    alignItems: 'center', width: '100%', maxWidth: 300, marginBottom: SPACING.md,
    borderWidth: 1, borderColor: COLORS.border,
  },
  referenceLabel: { color: COLORS.textMuted, fontSize: 11, marginBottom: 4 },
  referenceValue: { color: COLORS.text, fontSize: 13, fontWeight: '500', textAlign: 'center' },
  // Gateway info
  gatewayInfoCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.xs,
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.sm, padding: SPACING.sm,
    marginBottom: SPACING.md, borderWidth: 1, borderColor: COLORS.border,
  },
  gatewayInfoText: { color: COLORS.textMuted, fontSize: 11 },
  // Progress
  progressContainer: { width: '100%', maxWidth: 300, marginBottom: SPACING.lg, alignItems: 'center' },
  progressBar: {
    width: '100%', height: 4, backgroundColor: COLORS.border, borderRadius: 2, overflow: 'hidden', marginBottom: SPACING.xs,
  },
  progressFill: { height: '100%', backgroundColor: COLORS.primary, borderRadius: 2 },
  pollProgress: { color: COLORS.textMuted, fontSize: 12 },
  // Redirect
  redirectNote: {
    flexDirection: 'row', alignItems: 'center', gap: SPACING.xs,
    backgroundColor: COLORS.primary + '08', borderRadius: BORDER_RADIUS.md, padding: SPACING.sm,
    marginBottom: SPACING.md, borderWidth: 1, borderColor: COLORS.primary + '20',
  },
  redirectText: { color: COLORS.primary, fontSize: 13, fontWeight: '500' },
  // Actions
  actions: { width: '100%', maxWidth: 300, gap: SPACING.sm, marginTop: SPACING.md },
  primaryButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.primary, paddingVertical: 14, borderRadius: BORDER_RADIUS.md, gap: SPACING.sm,
    shadowColor: COLORS.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 4,
  },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  secondaryButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.card, paddingVertical: 14, borderRadius: BORDER_RADIUS.md,
    borderWidth: 1, borderColor: COLORS.border, gap: SPACING.xs,
  },
  secondaryButtonText: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  tertiaryButton: { alignItems: 'center', justifyContent: 'center', paddingVertical: SPACING.sm },
  tertiaryButtonText: { color: COLORS.textMuted, fontSize: 14 },
  cancelButton: {
    alignItems: 'center', justifyContent: 'center', paddingVertical: 14,
    borderRadius: BORDER_RADIUS.md, borderWidth: 1, borderColor: COLORS.border,
  },
  cancelButtonText: { color: COLORS.textSecondary, fontSize: 14, fontWeight: '500' },
  // Info
  infoNote: {
    flexDirection: 'row', alignItems: 'flex-start', backgroundColor: COLORS.info + '10',
    borderRadius: BORDER_RADIUS.md, padding: SPACING.md, marginTop: SPACING.lg, maxWidth: 340, gap: SPACING.sm,
  },
  infoNoteText: { flex: 1, color: COLORS.info, fontSize: 12, lineHeight: 17 },
  // Debug
  debugToggle: {
    flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: SPACING.xl,
    paddingVertical: SPACING.xs, paddingHorizontal: SPACING.sm,
  },
  debugToggleText: { color: COLORS.textMuted, fontSize: 11 },
  debugContainer: {
    width: '100%', maxWidth: 400, backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, marginTop: SPACING.sm, borderWidth: 1, borderColor: COLORS.border,
  },
  debugTitle: { color: COLORS.text, fontSize: 12, fontWeight: '700', marginBottom: SPACING.xs },
  debugLine: { color: COLORS.textMuted, fontSize: 10, fontFamily: isWeb ? 'monospace' : undefined, lineHeight: 16 },
});
