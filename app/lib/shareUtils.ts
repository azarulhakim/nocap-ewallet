import { Share, Platform, Alert } from 'react-native';
import * as Clipboard from 'expo-clipboard';

interface ShareOptions {
  message: string;
  title?: string;
  fallbackMessage?: string;
}

/**
 * Safely share content with fallback to clipboard copy
 * Handles Web Share API permission issues and unsupported browsers
 */
export const safeShare = async (options: ShareOptions): Promise<boolean> => {
  const { message, title, fallbackMessage } = options;

  try {
    // On web, check if share is available and handle permission issues
    if (Platform.OS === 'web') {
      // Check if navigator.share is available
      if (typeof navigator !== 'undefined' && navigator.share) {
        try {
          await navigator.share({
            title: title || 'Share',
            text: message,
          });
          return true;
        } catch (error: any) {
          // User cancelled or permission denied - fall back to clipboard
          if (error.name === 'AbortError') {
            // User cancelled - this is fine, no need to show fallback
            return false;
          }
          // Permission denied or other error - use clipboard fallback
          return await copyToClipboardFallback(message, fallbackMessage);
        }
      } else {
        // Share API not available - use clipboard
        return await copyToClipboardFallback(message, fallbackMessage);
      }
    }

    // On native platforms, use React Native Share
    const result = await Share.share({
      message,
      title,
    });

    if (result.action === Share.sharedAction) {
      return true;
    } else if (result.action === Share.dismissedAction) {
      return false;
    }

    return false;
  } catch (error: any) {
    console.error('Share error:', error);
    // Fall back to clipboard on any error
    return await copyToClipboardFallback(message, fallbackMessage);
  }
};

/**
 * Copy to clipboard as fallback when share fails
 */
const copyToClipboardFallback = async (
  message: string,
  customMessage?: string
): Promise<boolean> => {
  try {
    await Clipboard.setStringAsync(message);
    Alert.alert(
      'Copied to Clipboard',
      customMessage || 'The content has been copied to your clipboard. You can now paste it anywhere.',
      [{ text: 'OK' }]
    );
    return true;
  } catch (error) {
    console.error('Clipboard error:', error);
    Alert.alert(
      'Share Unavailable',
      'Unable to share or copy content. Please try again later.',
      [{ text: 'OK' }]
    );
    return false;
  }
};

/**
 * Copy text to clipboard with feedback
 */
export const copyToClipboard = async (text: string, successMessage?: string): Promise<boolean> => {
  try {
    await Clipboard.setStringAsync(text);
    Alert.alert('Copied!', successMessage || 'Copied to clipboard');
    return true;
  } catch (error) {
    console.error('Copy error:', error);
    Alert.alert('Error', 'Failed to copy to clipboard');
    return false;
  }
};
