
import React from 'react';
import { View, Platform } from 'react-native';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../lib/constants';
import { useResponsive } from '../lib/useResponsive';
import WebSidebar from '../components/WebSidebar';
import { useAppStore } from '../lib/store';
import { clearSession } from '../lib/sessionStorage';
import { useRouter } from 'expo-router';

const MEMBER_NAV_ITEMS = [
  { name: 'index', title: 'Home', icon: 'home' as keyof typeof Ionicons.glyphMap, route: '/member' },
  { name: 'scan', title: 'Scan & Pay', icon: 'qr-code' as keyof typeof Ionicons.glyphMap, route: '/member/scan' },
  { name: 'wallet', title: 'Wallet', icon: 'wallet' as keyof typeof Ionicons.glyphMap, route: '/member/wallet' },
  { name: 'referrals', title: 'Referrals', icon: 'people' as keyof typeof Ionicons.glyphMap, route: '/member/referrals' },
  { name: 'profile', title: 'Profile', icon: 'person' as keyof typeof Ionicons.glyphMap, route: '/member/profile' },
  { name: 'transfer', title: 'Send Money', icon: 'send' as keyof typeof Ionicons.glyphMap, route: '/member/transfer' },
  { name: 'topup', title: 'Top Up', icon: 'add-circle' as keyof typeof Ionicons.glyphMap, route: '/member/topup' },
  { name: 'split-bill', title: 'Split Bill', icon: 'git-branch' as keyof typeof Ionicons.glyphMap, route: '/member/split-bill' },
  { name: 'notifications', title: 'Notifications', icon: 'notifications' as keyof typeof Ionicons.glyphMap, route: '/member/notifications' },
  { name: 'settings', title: 'Settings', icon: 'settings' as keyof typeof Ionicons.glyphMap, route: '/member/settings' },
  { name: 'support', title: 'Support', icon: 'help-circle' as keyof typeof Ionicons.glyphMap, route: '/member/support' },
];



export default function MemberLayout() {
  const { showSidebar, sidebarWidth } = useResponsive();
  const { logout } = useAppStore();
  const router = useRouter();

  const handleLogout = async () => {
    try {
      await clearSession();
      logout();
      router.replace('/');
    } catch (e) {
      logout();
      router.replace('/');
    }
  };

  const tabBar = (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: showSidebar
          ? { display: 'none' }
          : {
              backgroundColor: '#0E0E0E',
              borderTopColor: '#1C1C1F',
              borderTopWidth: 1,
              paddingBottom: 8,
              paddingTop: 8,
              height: 65,
            },
        tabBarActiveTintColor: '#F5C518',
        tabBarInactiveTintColor: '#3F3F46',
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="home" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="scan"
        options={{
          title: 'Scan',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="qr-code" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="wallet"
        options={{
          title: 'Wallet',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="wallet" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="referrals"
        options={{
          title: 'Affiliates',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="people" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen name="support" options={{ href: null }} />
      <Tabs.Screen name="edit-profile" options={{ href: null }} />
      <Tabs.Screen name="topup" options={{ href: null }} />
      <Tabs.Screen name="transfer" options={{ href: null }} />
      <Tabs.Screen name="notifications" options={{ href: null }} />
      <Tabs.Screen name="test-qr" options={{ href: null }} />
      <Tabs.Screen name="receipt" options={{ href: null }} />
      <Tabs.Screen name="split-bill" options={{ href: null }} />
      <Tabs.Screen name="payment-status" options={{ href: null }} />
      <Tabs.Screen name="payment-callback" options={{ href: null }} />
      <Tabs.Screen name="bank-details" options={{ href: null }} />
      <Tabs.Screen name="terms" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ href: null }} />

    </Tabs>
  );

  if (showSidebar) {
    return (
      <WebSidebar
        items={MEMBER_NAV_ITEMS}
        sidebarWidth={sidebarWidth}
        title="NOCAP"
        subtitle="Affiliate Portal"
        onLogout={handleLogout}
      >
        {tabBar}
      </WebSidebar>
    );
  }

  return tabBar;
}
