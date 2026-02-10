import React from 'react';
import {
  Pressable,
  Text,
  StyleSheet,
  ActivityIndicator,
  ViewStyle,
  TextStyle,
  Platform,
} from 'react-native';
import { COLORS, BORDER_RADIUS, SPACING } from '../lib/constants';

interface ButtonProps {
  title: string;
  onPress: () => void | Promise<void>;
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost';
  size?: 'small' | 'medium' | 'large';
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  style?: ViewStyle;
  textStyle?: TextStyle;
  fullWidth?: boolean;
}


export const Button: React.FC<ButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  size = 'medium',
  disabled = false,
  loading = false,
  icon,
  style,
  textStyle,
  fullWidth = false,
}) => {
  const handlePress = () => {
    console.log('Button pressed:', title);
    console.log('Button state - loading:', loading, 'disabled:', disabled);
    
    if (loading || disabled) {
      console.log('Button is disabled or loading, ignoring press');
      return;
    }
    
    console.log('Calling onPress handler...');
    onPress();
  };

  const getButtonStyle = (): ViewStyle => {
    const baseStyle: ViewStyle = {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
      cursor: Platform.OS === 'web' ? (disabled || loading ? 'not-allowed' : 'pointer') : undefined,
    };

    switch (size) {
      case 'small':
        baseStyle.paddingVertical = 8;
        baseStyle.paddingHorizontal = 16;
        break;
      case 'large':
        baseStyle.paddingVertical = 16;
        baseStyle.paddingHorizontal = 28;
        break;
      default:
        baseStyle.paddingVertical = 12;
        baseStyle.paddingHorizontal = 22;
    }

    switch (variant) {
      case 'secondary':
        baseStyle.backgroundColor = '#141414';
        baseStyle.borderWidth = 1;
        baseStyle.borderColor = '#F5C518';
        break;
      case 'outline':
        baseStyle.backgroundColor = 'transparent';
        baseStyle.borderWidth = 1;
        baseStyle.borderColor = '#27272A';
        break;
      case 'ghost':
        baseStyle.backgroundColor = 'transparent';
        break;
      default:
        baseStyle.backgroundColor = '#F5C518';
    }

    if (disabled || loading) {
      baseStyle.opacity = 0.5;
    }

    if (fullWidth) {
      baseStyle.width = '100%';
    }

    return baseStyle;
  };

  const getTextStyle = (): TextStyle => {
    const baseStyle: TextStyle = {
      fontWeight: '700',
    };

    switch (size) {
      case 'small':
        baseStyle.fontSize = 13;
        break;
      case 'large':
        baseStyle.fontSize = 17;
        break;
      default:
        baseStyle.fontSize = 15;
    }

    switch (variant) {
      case 'secondary':
        baseStyle.color = '#F5C518';
        break;
      case 'outline':
        baseStyle.color = '#FAFAFA';
        break;
      case 'ghost':
        baseStyle.color = '#FAFAFA';
        break;
      default:
        baseStyle.color = '#0A0A0A';
    }

    return baseStyle;
  };

  return (
    <Pressable
      style={({ pressed }) => [
        getButtonStyle(),
        pressed && !disabled && !loading && { opacity: 0.7 },
        style,
      ]}
      onPress={handlePress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading }}
    >
      {loading ? (
        <ActivityIndicator
          color={variant === 'primary' ? '#0A0A0A' : '#F5C518'}
          size="small"
        />
      ) : (
        <>
          {icon && <>{icon}</>}
          <Text style={[getTextStyle(), icon ? { marginLeft: SPACING.sm } : {}, textStyle]}>
            {title}
          </Text>
        </>
      )}
    </Pressable>
  );
};

export default Button;
