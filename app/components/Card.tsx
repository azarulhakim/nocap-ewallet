import React from 'react';
import { View, ViewStyle, TouchableOpacity } from 'react-native';
import { COLORS, BORDER_RADIUS, SPACING } from '../lib/constants';

interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
  variant?: 'default' | 'elevated' | 'outlined';
}

export const Card: React.FC<CardProps> = ({
  children,
  style,
  onPress,
  variant = 'default',
}) => {
  const getCardStyle = (): ViewStyle => {
    const baseStyle: ViewStyle = {
      backgroundColor: '#141414',
      borderRadius: 12,
      padding: SPACING.md,
    };

    switch (variant) {
      case 'elevated':
        baseStyle.shadowColor = '#000';
        baseStyle.shadowOffset = { width: 0, height: 4 };
        baseStyle.shadowOpacity = 0.3;
        baseStyle.shadowRadius = 8;
        baseStyle.elevation = 4;
        break;
      case 'outlined':
        baseStyle.borderWidth = 1;
        baseStyle.borderColor = '#1C1C1F';
        break;
    }

    return baseStyle;
  };

  if (onPress) {
    return (
      <TouchableOpacity
        style={[getCardStyle(), style]}
        onPress={onPress}
        activeOpacity={0.7}
      >
        {children}
      </TouchableOpacity>
    );
  }

  return <View style={[getCardStyle(), style]}>{children}</View>;
};

export default Card;
