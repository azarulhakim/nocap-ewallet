import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, Platform } from 'react-native';
import { useRouter, usePathname } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';

interface NavItem {
  name: string;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  route: string;
}

interface WebSidebarProps {
  items: NavItem[];
  sidebarWidth?: number;
  title?: string;
  subtitle?: string;
  onLogout?: () => void;
  children: React.ReactNode;
}

export const WebSidebar: React.FC<WebSidebarProps> = ({
  items,
  sidebarWidth = 260,
  title = 'NOCAP',
  subtitle,
  onLogout,
  children,
}) => {
  const router = useRouter();
  const pathname = usePathname();

  const isActive = (route: string) => {
    if (route.endsWith('/index') || route === pathname) return true;
    const cleanRoute = route.replace('/index', '');
    return pathname === cleanRoute || pathname.startsWith(cleanRoute + '/');
  };

  return (
    <View style={styles.container}>
      {/* Sidebar */}
      <View style={[styles.sidebar, { width: sidebarWidth }]}>
        {/* Logo / Brand */}
        <View style={styles.brand}>
          <View style={styles.brandRow}>
            <Text style={styles.brandTitle}>{title}</Text>
            <View style={styles.brandDot} />
          </View>
          {subtitle && <Text style={styles.brandSubtitle}>{subtitle}</Text>}
        </View>

        {/* Navigation Items */}
        <ScrollView 
          style={styles.navList} 
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.navListContent}
        >
          {items.map((item) => {
            const active = isActive(item.route);
            return (
              <TouchableOpacity
                key={item.name}
                style={[styles.navItem, active && styles.navItemActive]}
                onPress={() => router.push(item.route as any)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={item.icon}
                  size={18}
                  color={active ? '#F5C518' : '#52525B'}
                  style={styles.navIcon}
                />
                <Text style={[styles.navItemText, active && styles.navItemTextActive]}>
                  {item.title}
                </Text>
                {active && <View style={styles.activeIndicator} />}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Footer */}
        <View style={styles.sidebarFooter}>
          {onLogout && (
            <TouchableOpacity style={styles.logoutButton} onPress={onLogout}>
              <Ionicons name="log-out-outline" size={18} color="#EF4444" />
              <Text style={styles.logoutText}>Sign Out</Text>
            </TouchableOpacity>
          )}
          <View style={styles.versionInfo}>
            <Text style={styles.versionText}>Nocap v1.0.0</Text>
          </View>
        </View>
      </View>

      {/* Main Content */}
      <View style={[styles.content, { marginLeft: sidebarWidth }]}>
        {children}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: '#0A0A0A',
  },
  sidebar: {
    position: Platform.OS === 'web' ? ('fixed' as any) : 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: '#0E0E0E',
    borderRightWidth: 1,
    borderRightColor: '#1C1C1F',
    zIndex: 100,
  },
  brand: {
    paddingHorizontal: 20,
    paddingTop: 28,
    paddingBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#1C1C1F',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandTitle: {
    color: '#FAFAFA',
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: 4,
  },
  brandDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#F5C518',
    marginLeft: 4,
  },
  brandSubtitle: {
    color: '#52525B',
    fontSize: 11,
    marginTop: 4,
    textTransform: 'uppercase',
    letterSpacing: 2,
    fontWeight: '600',
  },
  navList: {
    flex: 1,
  },
  navListContent: {
    paddingVertical: 12,
    paddingHorizontal: 10,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 8,
    marginBottom: 2,
    position: 'relative',
    ...(Platform.OS === 'web' ? {
      cursor: 'pointer',
      transition: 'background-color 0.15s ease',
    } as any : {}),
  },
  navItemActive: {
    backgroundColor: 'rgba(245, 197, 24, 0.08)',
  },
  navIcon: {
    marginRight: 12,
    width: 20,
  },
  navItemText: {
    color: '#52525B',
    fontSize: 14,
    fontWeight: '500',
    flex: 1,
  },
  navItemTextActive: {
    color: '#F5C518',
    fontWeight: '600',
  },
  activeIndicator: {
    width: 3,
    height: 20,
    backgroundColor: '#F5C518',
    borderRadius: 2,
    position: 'absolute',
    right: 0,
  },
  sidebarFooter: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderTopColor: '#1C1C1F',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    ...(Platform.OS === 'web' ? {
      cursor: 'pointer',
    } as any : {}),
  },
  logoutText: {
    color: '#EF4444',
    fontSize: 13,
    fontWeight: '500',
    marginLeft: 10,
  },
  versionInfo: {
    marginTop: 8,
  },
  versionText: {
    color: '#3F3F46',
    fontSize: 11,
  },
  content: {
    flex: 1,
    backgroundColor: '#0A0A0A',
  },
});

export default WebSidebar;
