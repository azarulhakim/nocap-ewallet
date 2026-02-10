/**
 * Cross-platform Alert utility that works on both mobile (React Native) and web.
 * 
 * On mobile: Uses React Native's Alert.alert
 * On web: Uses window.confirm/window.alert with proper button handling
 */
import { Alert, Platform } from 'react-native';

interface AlertButton {
  text: string;
  onPress?: () => void;
  style?: 'default' | 'cancel' | 'destructive';
}

/**
 * Show a simple alert message (OK button only)
 */
export function showAlert(title: string, message: string, onDismiss?: () => void): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      window.alert(`${title}\n\n${message}`);
      onDismiss?.();
    }
  } else {
    Alert.alert(title, message, [
      { text: 'OK', onPress: onDismiss },
    ]);
  }
}

/**
 * Show an alert with custom buttons.
 * On web, uses window.confirm for 2-button dialogs and window.alert for single button.
 * For 3+ buttons, shows a confirm dialog with the last button as the confirm action.
 */
export function showAlertWithButtons(
  title: string,
  message: string,
  buttons: AlertButton[]
): void {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return;

    if (!buttons || buttons.length === 0) {
      window.alert(`${title}\n\n${message}`);
      return;
    }

    if (buttons.length === 1) {
      window.alert(`${title}\n\n${message}`);
      buttons[0].onPress?.();
      return;
    }

    if (buttons.length === 2) {
      // Two buttons: Cancel + Action
      const cancelBtn = buttons.find(b => b.style === 'cancel') || buttons[0];
      const actionBtn = buttons.find(b => b.style !== 'cancel') || buttons[1];
      
      const confirmed = window.confirm(`${title}\n\n${message}\n\nClick OK for "${actionBtn.text}" or Cancel for "${cancelBtn.text}"`);
      if (confirmed) {
        actionBtn.onPress?.();
      } else {
        cancelBtn.onPress?.();
      }
      return;
    }

    // 3+ buttons: Show options in the confirm message
    // Use a series of confirms for each non-cancel option
    const cancelBtn = buttons.find(b => b.style === 'cancel');
    const actionButtons = buttons.filter(b => b.style !== 'cancel');
    
    // Build options text
    const optionsText = actionButtons.map((btn, i) => `${i + 1}. ${btn.text}`).join('\n');
    const promptMessage = `${title}\n\n${message}\n\nOptions:\n${optionsText}\n${cancelBtn ? `\nClick Cancel to "${cancelBtn.text}"` : ''}`;
    
    // For 3 buttons (common pattern: Cancel, Try Again, Simulate)
    // We'll use confirm for the last (primary) action
    if (actionButtons.length >= 2) {
      // First ask about the primary action (last button)
      const primaryBtn = actionButtons[actionButtons.length - 1];
      const secondaryBtn = actionButtons[0];
      
      const wantPrimary = window.confirm(
        `${title}\n\n${message}\n\nClick OK for "${primaryBtn.text}" or Cancel for other options.`
      );
      
      if (wantPrimary) {
        primaryBtn.onPress?.();
        return;
      }
      
      // Ask about secondary action
      const wantSecondary = window.confirm(
        `Would you like to "${secondaryBtn.text}" instead?\n\nClick OK for "${secondaryBtn.text}" or Cancel to dismiss.`
      );
      
      if (wantSecondary) {
        secondaryBtn.onPress?.();
        return;
      }
      
      // User cancelled everything
      cancelBtn?.onPress?.();
      return;
    }
    
    // Single action + cancel
    const confirmed = window.confirm(promptMessage);
    if (confirmed && actionButtons.length > 0) {
      actionButtons[0].onPress?.();
    } else {
      cancelBtn?.onPress?.();
    }
  } else {
    Alert.alert(title, message, buttons);
  }
}

/**
 * Show a confirmation dialog (Yes/No pattern)
 */
export function showConfirm(
  title: string,
  message: string,
  onConfirm: () => void,
  onCancel?: () => void,
  confirmText: string = 'OK',
  cancelText: string = 'Cancel'
): void {
  showAlertWithButtons(title, message, [
    { text: cancelText, style: 'cancel', onPress: onCancel },
    { text: confirmText, onPress: onConfirm },
  ]);
}

export default {
  show: showAlert,
  withButtons: showAlertWithButtons,
  confirm: showConfirm,
};
