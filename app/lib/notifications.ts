import { supabase } from './supabase';

export type NotificationType = 
  | 'transfer_received'
  | 'topup_success'
  | 'payment_success'
  | 'withdrawal_status'
  | 'merchant_payment'
  | 'referral_bonus'
  | 'system';

// Send push notification via edge function
export async function sendPushNotification(
  userId: string,
  title: string,
  body: string,
  notificationType: NotificationType,
  data?: Record<string, any>,
  relatedTransactionId?: string,
  relatedWithdrawalId?: string
): Promise<{ success: boolean; message: string; notification_id?: string }> {
  try {
    const { data: result, error } = await supabase.functions.invoke('send-push-notification', {
      body: {
        user_id: userId,
        title,
        body,
        notification_type: notificationType,
        data,
        related_transaction_id: relatedTransactionId,
        related_withdrawal_id: relatedWithdrawalId,
      },
    });

    if (error) {
      console.error('Error sending push notification:', error);
      return { success: false, message: error.message };
    }

    return result;
  } catch (error: any) {
    console.error('Error sending push notification:', error);
    return { success: false, message: error.message || 'Unknown error' };
  }
}

// Notification helper functions
export async function notifyTransferReceived(recipientUserId: string, senderName: string, amount: number, transactionId: string) {
  return sendPushNotification(recipientUserId, 'Money Received!', `You received RM ${amount.toFixed(2)} from ${senderName}`, 'transfer_received', { sender_name: senderName, amount }, transactionId);
}

export async function notifyTopupSuccess(userId: string, amount: number, transactionId: string) {
  return sendPushNotification(userId, 'Top-up Successful', `Your wallet has been topped up with RM ${amount.toFixed(2)}`, 'topup_success', { amount }, transactionId);
}

export async function notifyMerchantPayment(merchantUserId: string, customerName: string, amount: number, branchName: string, transactionId: string) {
  return sendPushNotification(merchantUserId, 'Payment Received!', `${customerName} paid RM ${amount.toFixed(2)} at ${branchName}`, 'merchant_payment', { customer_name: customerName, amount, branch_name: branchName }, transactionId);
}

export async function notifyPaymentSuccess(userId: string, merchantName: string, amount: number, transactionId: string) {
  return sendPushNotification(userId, 'Payment Successful', `You paid RM ${amount.toFixed(2)} to ${merchantName}`, 'payment_success', { merchant_name: merchantName, amount }, transactionId);
}

export async function notifyWithdrawalStatus(merchantUserId: string, amount: number, status: string, withdrawalId: string, reason?: string) {
  const statusMessages: Record<string, { title: string; body: string }> = {
    approved: { title: 'Withdrawal Approved', body: `Your withdrawal of RM ${amount.toFixed(2)} has been approved` },
    processing: { title: 'Withdrawal Processing', body: `Your withdrawal of RM ${amount.toFixed(2)} is being processed` },
    completed: { title: 'Withdrawal Completed', body: `Your withdrawal of RM ${amount.toFixed(2)} has been transferred to your bank` },
    rejected: { title: 'Withdrawal Rejected', body: `Your withdrawal of RM ${amount.toFixed(2)} was rejected${reason ? `: ${reason}` : ''}` },
    failed: { title: 'Withdrawal Failed', body: `Your withdrawal of RM ${amount.toFixed(2)} failed${reason ? `: ${reason}` : ''}` },
  };
  const message = statusMessages[status] || statusMessages.processing;
  return sendPushNotification(merchantUserId, message.title, message.body, 'withdrawal_status', { amount, status, reason }, undefined, withdrawalId);
}

export async function notifyReferralBonus(userId: string, referredUserName: string, bonusAmount: number, transactionId: string) {
  return sendPushNotification(userId, 'Referral Bonus!', `You earned RM ${bonusAmount.toFixed(2)} from ${referredUserName}'s activity`, 'referral_bonus', { referred_user_name: referredUserName, amount: bonusAmount }, transactionId);
}

// Database notification functions
export async function getUserNotifications(userId: string, limit: number = 50) {
  const { data, error } = await supabase.from('push_notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(limit);
  return { notifications: data || [], error };
}

export async function markNotificationAsRead(notificationId: string) {
  return supabase.from('push_notifications').update({ is_read: true, read_at: new Date().toISOString() }).eq('id', notificationId);
}

export async function markAllNotificationsAsRead(userId: string) {
  return supabase.from('push_notifications').update({ is_read: true, read_at: new Date().toISOString() }).eq('user_id', userId).eq('is_read', false);
}

export async function getUnreadNotificationCount(userId: string) {
  const { count } = await supabase.from('push_notifications').select('*', { count: 'exact', head: true }).eq('user_id', userId).eq('is_read', false);
  return count || 0;
}

export async function deleteNotification(notificationId: string) {
  return supabase.from('push_notifications').delete().eq('id', notificationId);
}
