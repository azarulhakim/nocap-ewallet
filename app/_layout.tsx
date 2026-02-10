import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar, View, StyleSheet, ActivityIndicator, Text, Platform } from "react-native";
import { useEffect, useState, useRef } from "react";
import { COLORS } from "./lib/constants";
import { LockScreenProvider, useLockScreen } from "./lib/lockScreenContext";
import { useAppStore } from "./lib/store";
import { restoreSession, clearSession, saveSession } from "./lib/sessionStorage";
import { supabase, queryWithTimeout, testConnection, getConnectionState } from "./lib/supabase";
import { ensureWalletExists } from "./lib/walletUtils";
import PinLockScreen from "./components/PinLockScreen";


// Polyfill fetch to prevent Supabase from trying to import @supabase/node-fetch
if (typeof globalThis.fetch === 'undefined') {
  // @ts-ignore
  globalThis.fetch = fetch;
}

// Inject web meta tags, SEO, and styles
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  // Viewport
  const existingViewport = document.querySelector('meta[name="viewport"]');
  if (existingViewport) {
    existingViewport.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
  } else {
    const viewport = document.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no';
    document.head.appendChild(viewport);
  }

  // Page title
  document.title = 'Nocap - Modern Digital E-Wallet';

  // Helper to create and append meta tags
  const setMeta = (attr: string, attrValue: string, content: string) => {
    let el = document.querySelector(`meta[${attr}="${attrValue}"]`) as HTMLMetaElement | null;
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute(attr, attrValue);
      document.head.appendChild(el);
    }
    el.setAttribute('content', content);
  };

  // SEO Meta Tags
  setMeta('name', 'description', 'Nocap - Modern digital e-wallet for seamless payments, transfers, and merchant transactions. Send money, pay merchants, and manage your finances securely.');
  setMeta('name', 'keywords', 'e-wallet, digital wallet, payments, money transfer, merchant payments, QR payments, fintech, nocap');
  setMeta('name', 'author', 'Nocap');
  setMeta('name', 'robots', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
  setMeta('name', 'theme-color', '#0A0A0A');
  setMeta('name', 'color-scheme', 'dark');
  setMeta('name', 'msapplication-TileColor', '#0A0A0A');

  // Canonical URL
  let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!canonical) {
    canonical = document.createElement('link');
    canonical.rel = 'canonical';
    document.head.appendChild(canonical);
  }
  canonical.href = 'https://nocap.life' + (typeof window !== 'undefined' ? window.location.pathname : '/');

  // Open Graph Tags
  setMeta('property', 'og:type', 'website');
  setMeta('property', 'og:url', 'https://nocap.life');
  setMeta('property', 'og:title', 'Nocap - Modern Digital E-Wallet');
  setMeta('property', 'og:description', 'Seamless payments, transfers, and merchant transactions. Send money, pay merchants, and manage your finances securely.');
  setMeta('property', 'og:image', 'https://nocap.life/assets/images/icon.png');
  setMeta('property', 'og:image:width', '512');
  setMeta('property', 'og:image:height', '512');
  setMeta('property', 'og:image:alt', 'Nocap E-Wallet Logo');
  setMeta('property', 'og:site_name', 'Nocap');
  setMeta('property', 'og:locale', 'en_US');

  // Twitter Card Tags
  setMeta('name', 'twitter:card', 'summary_large_image');
  setMeta('name', 'twitter:title', 'Nocap - Modern Digital E-Wallet');
  setMeta('name', 'twitter:description', 'Seamless payments, transfers, and merchant transactions. Manage your finances securely.');
  setMeta('name', 'twitter:image', 'https://nocap.life/assets/images/icon.png');
  setMeta('name', 'twitter:image:alt', 'Nocap E-Wallet Logo');

  // Apple Mobile Web App Tags
  setMeta('name', 'apple-mobile-web-app-capable', 'yes');
  setMeta('name', 'apple-mobile-web-app-status-bar-style', 'black-translucent');
  setMeta('name', 'apple-mobile-web-app-title', 'Nocap');

  // PWA Manifest Link
  let manifestLink = document.querySelector('link[rel="manifest"]') as HTMLLinkElement | null;
  if (!manifestLink) {
    manifestLink = document.createElement('link');
    manifestLink.rel = 'manifest';
    manifestLink.href = '/manifest.json';
    document.head.appendChild(manifestLink);
  }

  // Apple Touch Icon
  let appleIcon = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement | null;
  if (!appleIcon) {
    appleIcon = document.createElement('link');
    appleIcon.rel = 'apple-touch-icon';
    appleIcon.setAttribute('sizes', '180x180');
    appleIcon.href = '/assets/images/icon.png';
    document.head.appendChild(appleIcon);
  }

  // Preconnect to Supabase for performance
  const addPreconnect = (href: string) => {
    if (!document.querySelector(`link[rel="preconnect"][href="${href}"]`)) {
      const link = document.createElement('link');
      link.rel = 'preconnect';
      link.href = href;
      link.crossOrigin = 'anonymous';
      document.head.appendChild(link);
    }
  };
  addPreconnect('https://fonts.googleapis.com');
  addPreconnect('https://fonts.gstatic.com');

  // JSON-LD Structured Data
  let jsonLd = document.querySelector('script[type="application/ld+json"]');
  if (!jsonLd) {
    jsonLd = document.createElement('script');
    jsonLd.setAttribute('type', 'application/ld+json');
    jsonLd.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "WebApplication",
      "name": "Nocap",
      "alternateName": "Nocap E-Wallet",
      "url": "https://nocap.life",
      "description": "Modern digital e-wallet for seamless payments, transfers, and merchant transactions.",
      "applicationCategory": "FinanceApplication",
      "operatingSystem": "Web, iOS, Android",
      "offers": {
        "@type": "Offer",
        "price": "0",
        "priceCurrency": "MYR"
      },
      "creator": {
        "@type": "Organization",
        "name": "Nocap",
        "url": "https://nocap.life"
      }
    });
    document.head.appendChild(jsonLd);
  }

  // Inject CSS styles
  const style = document.createElement('style');
  style.textContent = `
    * { box-sizing: border-box; }
    html, body, #root, #main {
      height: 100%;
      margin: 0;
      padding: 0;
      overflow: hidden;
      background-color: #0A0A0A;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    }
    body {
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
    }
    ::-webkit-scrollbar {
      width: 4px;
    }
    ::-webkit-scrollbar-track {
      background: transparent;
    }
    ::-webkit-scrollbar-thumb {
      background: #27272A;
      border-radius: 2px;
    }
    ::-webkit-scrollbar-thumb:hover {
      background: #3F3F46;
    }
    * {
      scroll-behavior: smooth;
      -webkit-tap-highlight-color: transparent;
    }
    input:focus, textarea:focus {
      outline: 2px solid #F5C518;
      outline-offset: -2px;
    }
    button, [role="button"] {
      user-select: none;
      -webkit-user-select: none;
    }
    ::selection {
      background: rgba(245, 197, 24, 0.3);
      color: #FAFAFA;
    }
  `;
  document.head.appendChild(style);
}





// Helper function to add timeout to promises
const withTimeout = <T,>(promise: Promise<T>, ms: number, errorMessage: string): Promise<T> => {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(errorMessage)), ms)
    ),
  ]);
};

// Helper to delay execution
const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function SessionRestorer({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const segments = useSegments();
  const { user, wallet, setUser, setWallet, setMerchant, setBranches, isAuthenticated, resetStore } = useAppStore();
  const [isRestoring, setIsRestoring] = useState(true);
  const [restorationAttempted, setRestorationAttempted] = useState(false);
  const lastRestoredUserIdRef = useRef<string | null>(null);

  // Restore session on app launch
  useEffect(() => {
    const initSession = async () => {
      if (restorationAttempted) return;
      
      console.log('Session: Attempting to restore session...');
      setIsRestoring(true);
      
      try {
        // CRITICAL: Reset store to ensure clean state before restoration
        resetStore();
        lastRestoredUserIdRef.current = null;
        
        const session = await withTimeout(
          restoreSession(),
          5000,
          'Session restore timeout'
        );
        
        if (!session || !session.user) {
          console.log('Session: No valid session to restore');
          setRestorationAttempted(true);
          setIsRestoring(false);
          return;
        }
        
        console.log('Session: Found stored session for user:', session.user.id);
        
        // Add delay before database call
        await delay(300);
        
        // Validate session by checking if user still exists in database
        let userData = null;
        try {
          const { data, error: userError } = await withTimeout(
            supabase
              .from('users')
              .select('*')
              .eq('id', session.user.id)
              .single(),
            20000,
            'User validation timeout'
          );
          
          if (userError || !data) {
            console.log('Session: User validation failed, using cached user data');
            userData = session.user;
          } else {
            userData = data;
          }
        } catch (validationError: any) {
          console.warn('Session: User validation error:', validationError?.message);
          userData = session.user;
        }
        
        if (!userData) {
          console.log('Session: No user data available, clearing session...');
          await clearSession();
          setRestorationAttempted(true);
          setIsRestoring(false);
          return;
        }
        
        // Check if user is suspended
        if (userData.status === 'suspended') {
          console.log('Session: User account suspended, clearing session...');
          await clearSession();
          setRestorationAttempted(true);
          setIsRestoring(false);
          return;
        }
        
        // Session is valid, set user data
        console.log('Session: Valid, restoring user:', userData.full_name);
        setUser(userData);
        lastRestoredUserIdRef.current = userData.id;
        
        // For members and admins, first use cached wallet if available
        if (userData.role === 'member' || userData.role === 'admin') {
          if (session.wallet && session.wallet.user_id === userData.id) {
            console.log('Session: Using cached wallet with balance:', session.wallet.balance);
            setWallet(session.wallet);
          }
          
          // Then try to fetch fresh wallet data in background (non-blocking)
          setTimeout(async () => {
            try {
              console.log('Session: Background wallet refresh for user:', userData.id);
              
              const { data: walletData, error: walletError } = await supabase
                .from('wallets')
                .select('id, user_id, balance, total_earned, total_spent')
                .eq('user_id', userData.id)
                .maybeSingle();
              
              if (!walletError && walletData && walletData.user_id === userData.id) {
                console.log('Session: Background refresh - wallet balance:', walletData.balance);
                setWallet(walletData);
                saveSession(userData, walletData, null, []).catch(() => {});
              } else if (!walletData) {
                console.log('Session: No wallet found, creating...');
                const newWallet = await ensureWalletExists(userData.id);
                if (newWallet && newWallet.user_id === userData.id) {
                  setWallet(newWallet);
                  saveSession(userData, newWallet, null, []).catch(() => {});
                }
              }
            } catch (bgError: any) {
              console.warn('Session: Background wallet refresh failed:', bgError?.message);
            }
          }, 1500);
        }
        
        // Restore merchant data if applicable
        if (userData.role === 'merchant') {
          await delay(500);
          
          try {
            const { data: merchantData } = await withTimeout(
              supabase
                .from('merchants')
                .select('*')
                .eq('user_id', userData.id)
                .single(),
              20000,
              'Merchant fetch timeout'
            );
            
            if (merchantData && merchantData.status === 'approved' && merchantData.user_id === userData.id) {
              setMerchant(merchantData);
              
              await delay(500);
              
              try {
                const { data: branchesData } = await withTimeout(
                  supabase
                    .from('branches')
                    .select('*')
                    .eq('merchant_id', merchantData.id),
                  20000,
                  'Branches fetch timeout'
                );
                
                if (branchesData) {
                  setBranches(branchesData);
                }
              } catch (branchError: any) {
                console.warn('Session: Branches fetch warning:', branchError?.message || branchError);
              }
            }
          } catch (merchantError: any) {
            console.warn('Session: Merchant fetch warning:', merchantError?.message || merchantError);
          }
        }
        
        console.log('Session: Restoration complete');
      } catch (error: any) {
        console.error('Session: Restoration error:', error?.message || error);
        if (!error?.message?.includes('timeout') && !error?.message?.includes('fetch')) {
          try {
            await clearSession();
          } catch (e) {
            // Ignore clear errors
          }
          resetStore();
        }
      } finally {
        setRestorationAttempted(true);
        setIsRestoring(false);
      }
    };
    
    initSession();
  }, []);

  // Handle navigation based on auth state
  useEffect(() => {
    if (isRestoring || !restorationAttempted) return;
    
    const inAuthGroup = segments[0] === 'auth';
    const inMemberGroup = segments[0] === 'member';
    const inMerchantGroup = segments[0] === 'merchant';
    const inAdminGroup = segments[0] === 'admin';
    const isIndexPage = segments.length === 0 || (segments.length === 1 && segments[0] === '');
    
    if (isAuthenticated && user) {
      if (inAuthGroup || isIndexPage) {
        if (user.role === 'admin') {
          router.replace('/admin');
        } else if (user.role === 'merchant') {
          router.replace('/merchant');
        } else {
          router.replace('/member');
        }
      }
    }
  }, [isAuthenticated, user, segments, isRestoring, restorationAttempted]);

  // Show loading screen while restoring session
  if (isRestoring) {
    return (
      <View style={styles.loadingContainer}>
        <StatusBar barStyle="light-content" backgroundColor="#0A0A0A" />
        <View style={styles.loadingLogoWrap}>
          <Text style={styles.loadingLogo}>NOCAP</Text>
          <View style={styles.loadingAccent} />
        </View>
        <ActivityIndicator size="large" color="#F5C518" style={{ marginTop: 32 }} />
        <Text style={styles.loadingText}>Loading...</Text>
      </View>
    );
  }

  return <>{children}</>;
}

function AppContent() {
  const { isLocked } = useLockScreen();
  const { isAuthenticated, user } = useAppStore();

  const showLockScreen = isLocked && isAuthenticated && user;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0A0A0A" />
      
      {showLockScreen ? (
        <PinLockScreen />
      ) : (
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: COLORS.background },
            animation: Platform.OS === 'web' ? 'none' : 'slide_from_right',
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="auth/login" />
          <Stack.Screen name="auth/register" />
          <Stack.Screen name="auth/merchant-register" />
          <Stack.Screen name="auth/pin-setup" />
          <Stack.Screen name="member" options={{ headerShown: false }} />
          <Stack.Screen name="merchant" options={{ headerShown: false }} />
          <Stack.Screen name="admin" options={{ headerShown: false }} />
        </Stack>
      )}
    </View>
  );
}

export default function RootLayout() {
  return (
    <LockScreenProvider>
      <SessionRestorer>
        <AppContent />
      </SessionRestorer>
    </LockScreenProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0A0A',
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: '#0A0A0A',
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingLogoWrap: {
    alignItems: 'center',
  },
  loadingLogo: {
    color: '#FAFAFA',
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: 8,
  },
  loadingAccent: {
    width: 40,
    height: 3,
    backgroundColor: '#F5C518',
    borderRadius: 2,
    marginTop: 8,
  },
  loadingText: {
    color: '#52525B',
    fontSize: 13,
    marginTop: 16,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
});
