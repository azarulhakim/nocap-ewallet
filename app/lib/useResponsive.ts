import { useState, useEffect } from 'react';
import { Dimensions, Platform } from 'react-native';

export interface ResponsiveInfo {
  width: number;
  height: number;
  isWeb: boolean;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isSmallScreen: boolean;
  isMediumScreen: boolean;
  isLargeScreen: boolean;
  showSidebar: boolean;
  contentMaxWidth: number;
  sidebarWidth: number;
  columns: number;
  padding: number;
}

const BREAKPOINTS = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
};

export function useResponsive(): ResponsiveInfo {
  const [dimensions, setDimensions] = useState(() => Dimensions.get('window'));

  useEffect(() => {
    const subscription = Dimensions.addEventListener('change', ({ window }) => {
      setDimensions(window);
    });

    return () => subscription?.remove();
  }, []);

  const { width, height } = dimensions;
  const isWeb = Platform.OS === 'web';
  
  const isSmallScreen = width < BREAKPOINTS.sm;
  const isMediumScreen = width >= BREAKPOINTS.sm && width < BREAKPOINTS.lg;
  const isLargeScreen = width >= BREAKPOINTS.lg;
  
  const isMobile = isSmallScreen || (!isWeb && width < BREAKPOINTS.md);
  const isTablet = isMediumScreen && !isWeb;
  const isDesktop = isWeb && isLargeScreen;
  
  // Show sidebar on web when screen is large enough
  const showSidebar = isWeb && width >= BREAKPOINTS.md;
  
  // Content max width for centered layouts
  const contentMaxWidth = isLargeScreen ? 1200 : isMediumScreen ? 900 : width;
  
  // Sidebar width
  const sidebarWidth = isLargeScreen ? 260 : 220;
  
  // Grid columns
  const columns = isLargeScreen ? 4 : isMediumScreen ? 3 : 2;
  
  // Responsive padding
  const padding = isLargeScreen ? 32 : isMediumScreen ? 24 : 16;

  return {
    width,
    height,
    isWeb,
    isMobile,
    isTablet,
    isDesktop,
    isSmallScreen,
    isMediumScreen,
    isLargeScreen,
    showSidebar,
    contentMaxWidth,
    sidebarWidth,
    columns,
    padding,
  };
}

// Static helper for non-hook contexts
export function getResponsiveValue<T>(mobile: T, tablet: T, desktop: T): T {
  const { width } = Dimensions.get('window');
  const isWeb = Platform.OS === 'web';
  
  if (isWeb && width >= BREAKPOINTS.lg) return desktop;
  if (width >= BREAKPOINTS.sm) return tablet;
  return mobile;
}

export default useResponsive;
