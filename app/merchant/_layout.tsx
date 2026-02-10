import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../lib/constants';
import { useResponsive } from '../lib/useResponsive';
import WebSidebar from '../components/WebSidebar';
import { useAppStore } from '../lib/store';
import { clearSession } from '../lib/sessionStorage';
import { useRouter } from 'expo-router';

const MERCHANT_NAV_ITEMS = [
  { name: 'index', title: 'Dashboard', icon: 'grid' as keyof typeof Ionicons.glyphMap, route: '/merchant' },
  { name: 'qr-payment', title: 'Receive Payment', icon: 'qr-code' as keyof typeof Ionicons.glyphMap, route: '/merchant/qr-payment' },
  { name: 'branches', title: 'Branches', icon: 'storefront' as keyof typeof Ionicons.glyphMap, route: '/merchant/branches' },
  { name: 'transactions', title: 'Sales History', icon: 'receipt' as keyof typeof Ionicons.glyphMap, route: '/merchant/transactions' },
  { name: 'withdraw', title: 'Withdraw', icon: 'cash' as keyof typeof Ionicons.glyphMap, route: '/merchant/withdraw' },
  { name: 'business-profile', title: 'Business Profile', icon: 'business' as keyof typeof Ionicons.glyphMap, route: '/merchant/business-profile' },
  { name: 'bank-details', title: 'Bank Details', icon: 'card' as keyof typeof Ionicons.glyphMap, route: '/merchant/bank-details' },
  { name: 'settings', title: 'Settings', icon: 'settings' as keyof typeof Ionicons.glyphMap, route: '/merchant/settings' },
  { name: 'support', title: 'Support', icon: 'help-circle' as keyof typeof Ionicons.glyphMap, route: '/merchant/support' },
];

export default function MerchantLayout() {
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
              backgroundColor: COLORS.surface,
              borderTopColor: COLORS.border,
              borderTopWidth: 1,
              paddingBottom: 8,
              paddingTop: 8,
              height: 65,
            },
        tabBarActiveTintColor: COLORS.secondary,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '500',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Dashboard',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="grid" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="qr-payment"
        options={{
          title: 'Receive',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="qr-code" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="branches"
        options={{
          title: 'Branches',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="storefront" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="transactions"
        options={{
          title: 'Sales',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="receipt" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="withdraw"
        options={{
          title: 'Withdraw',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="cash" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="settings" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen name="business-profile" options={{ href: null }} />
      <Tabs.Screen name="bank-details" options={{ href: null }} />
      <Tabs.Screen name="support" options={{ href: null }} />
    </Tabs>
  );

  if (showSidebar) {
    return (
      <WebSidebar
        items={MERCHANT_NAV_ITEMS}
        sidebarWidth={sidebarWidth}
        title="NOCAP"
        subtitle="Merchant Portal"
        onLogout={handleLogout}
      >
        {tabBar}
      </WebSidebar>
    );
  }

  return tabBar;
}
