import React from 'react';
import { View, StyleSheet, ViewStyle, Platform } from 'react-native';
import { useResponsive } from '../lib/useResponsive';

interface WebContainerProps {
  children: React.ReactNode;
  maxWidth?: number;
  style?: ViewStyle;
  noPadding?: boolean;
}

export const WebContainer: React.FC<WebContainerProps> = ({
  children,
  maxWidth,
  style,
  noPadding = false,
}) => {
  const { isWeb, contentMaxWidth, padding } = useResponsive();

  if (!isWeb) {
    return <View style={[styles.mobileContainer, style]}>{children}</View>;
  }

  return (
    <View style={[styles.webOuter, style]}>
      <View
        style={[
          styles.webInner,
          {
            maxWidth: maxWidth || contentMaxWidth,
            paddingHorizontal: noPadding ? 0 : padding,
          },
        ]}
      >
        {children}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  mobileContainer: {
    flex: 1,
  },
  webOuter: {
    flex: 1,
    alignItems: 'center',
  },
  webInner: {
    width: '100%',
    flex: 1,
  },
});

export default WebContainer;
