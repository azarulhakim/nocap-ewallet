
import React from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from '../lib/constants';
import { useResponsive } from '../lib/useResponsive';
import WebSidebar from '../components/WebSidebar';
import { useAppStore } from '../lib/store';
import { clearSession } from '../lib/sessionStorage';
import { useRouter } from 'expo-router';

const ADMIN_NAV_ITEMS = [
  { name: 'index', title: 'Dashboard', icon: 'grid' as keyof typeof Ionicons.glyphMap, route: '/admin' },
  { name: 'merchants', title: 'Merchants', icon: 'storefront' as keyof typeof Ionicons.glyphMap, route: '/admin/merchants' },
  { name: 'users', title: 'Users', icon: 'people' as keyof typeof Ionicons.glyphMap, route: '/admin/users' },
  { name: 'withdrawals', title: 'Withdrawals', icon: 'cash' as keyof typeof Ionicons.glyphMap, route: '/admin/withdrawals' },
  { name: 'reports', title: 'Reports', icon: 'bar-chart' as keyof typeof Ionicons.glyphMap, route: '/admin/reports' },
  { name: 'notifications', title: 'Notifications', icon: 'notifications' as keyof typeof Ionicons.glyphMap, route: '/admin/notifications' },
  { name: 'raudhahpay-config', title: 'Payment Gateway', icon: 'card' as keyof typeof Ionicons.glyphMap, route: '/admin/raudhahpay-config' },
  { name: 'payment-test', title: 'Payment Test', icon: 'flask' as keyof typeof Ionicons.glyphMap, route: '/admin/payment-test' },
  { name: 'webhook-logs', title: 'Webhook Logs', icon: 'document-text' as keyof typeof Ionicons.glyphMap, route: '/admin/webhook-logs' },
  { name: 'reconciliation', title: 'Reconciliation', icon: 'checkmark-done' as keyof typeof Ionicons.glyphMap, route: '/admin/reconciliation' },
  { name: 'security', title: 'Security', icon: 'shield-checkmark' as keyof typeof Ionicons.glyphMap, route: '/admin/security' },
  { name: 'function-tests', title: 'API Tests', icon: 'code-working' as keyof typeof Ionicons.glyphMap, route: '/admin/function-tests' },
  { name: 'logs', title: 'System Logs', icon: 'document-text' as keyof typeof Ionicons.glyphMap, route: '/admin/logs' },
  { name: 'settings', title: 'Settings', icon: 'settings' as keyof typeof Ionicons.glyphMap, route: '/admin/settings' },
];


export default function AdminLayout() {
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
        name="merchants"
        options={{
          title: 'Merchants',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="storefront" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="withdrawals"
        options={{
          title: 'Withdrawals',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="cash" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="function-tests"
        options={{
          title: 'API Tests',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="code-working" size={size} color={color} />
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
      {/* Hidden screens - accessible but not shown in tab bar */}
      <Tabs.Screen name="reports" options={{ href: null, title: 'Reports' }} />
      <Tabs.Screen name="notification-test" options={{ href: null, title: 'Notify' }} />
      <Tabs.Screen name="webhook-test" options={{ href: null, title: 'Webhook' }} />
      <Tabs.Screen name="edge-function-test" options={{ href: null, title: 'Edge Test' }} />
      <Tabs.Screen name="login-test" options={{ href: null, title: 'Login Test' }} />
      <Tabs.Screen name="register-test" options={{ href: null, title: 'Register Test' }} />
      <Tabs.Screen name="topup-test" options={{ href: null, title: 'Topup Test' }} />
      <Tabs.Screen name="topup-management" options={{ href: null, title: 'Topup Mgmt' }} />
      <Tabs.Screen name="webhook-monitor" options={{ href: null, title: 'Webhook Monitor' }} />
      <Tabs.Screen name="reconciliation" options={{ href: null, title: 'Reconciliation' }} />
      <Tabs.Screen name="users" options={{ href: null, title: 'Users' }} />
      <Tabs.Screen name="notifications" options={{ href: null, title: 'Notifications' }} />
      <Tabs.Screen name="security" options={{ href: null, title: 'Security' }} />
      <Tabs.Screen name="logs" options={{ href: null, title: 'Logs' }} />
      <Tabs.Screen name="payment-test" options={{ href: null, title: 'Payment Test' }} />
      <Tabs.Screen name="data-cleanup" options={{ href: null, title: 'Data Cleanup' }} />
      <Tabs.Screen name="raudhahpay-config" options={{ href: null, title: 'RaudhahPay Config' }} />
      <Tabs.Screen name="webhook-logs" options={{ href: null, title: 'Webhook Logs' }} />
      <Tabs.Screen name="v2-payment-test" options={{ href: null, title: 'V2 Payment Test' }} />
    </Tabs>





  );

  if (showSidebar) {
    return (
      <WebSidebar
        items={ADMIN_NAV_ITEMS}
        sidebarWidth={sidebarWidth}
        title="NOCAP"
        subtitle="Admin Panel"
        onLogout={handleLogout}
      >
        {tabBar}
      </WebSidebar>
    );
  }

  return tabBar;
}
