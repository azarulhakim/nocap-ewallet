import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  StatusBar,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { useAppStore } from '../lib/store';
import { supabase } from '../lib/supabase';

const showAlert = (title: string, message: string, onOk?: () => void) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    if (onOk) onOk();
  } else {
    Alert.alert(title, message, [{ text: 'OK', onPress: onOk }]);
  }
};

export default function BusinessProfileScreen() {
  const router = useRouter();
  const { merchant, setMerchant } = useAppStore();

  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [businessName, setBusinessName] = useState(merchant?.business_name || '');
  const [managerName, setManagerName] = useState(merchant?.manager_name || '');
  const [businessMobile, setBusinessMobile] = useState(merchant?.business_mobile || '');
  const [companyName, setCompanyName] = useState(merchant?.company_name || '');

  const handleSave = async () => {
    if (!businessName.trim()) {
      showAlert('Missing Information', 'Business name is required.');
      return;
    }

    setSaving(true);
    try {
      const updates: any = {
        business_name: businessName.trim(),
        manager_name: managerName.trim(),
        business_mobile: businessMobile.trim(),
        company_name: companyName.trim(),
      };

      const { error } = await supabase
        .from('merchants')
        .update(updates)
        .eq('id', merchant?.id);

      if (error) throw error;

      if (merchant) {
        setMerchant({ ...merchant, ...updates });
      }

      setIsEditing(false);
      showAlert('Success', 'Business profile updated successfully.');
    } catch (e: any) {
      showAlert('Error', e.message || 'Failed to update business profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setBusinessName(merchant?.business_name || '');
    setManagerName(merchant?.manager_name || '');
    setBusinessMobile(merchant?.business_mobile || '');
    setCompanyName(merchant?.company_name || '');
    setIsEditing(false);
  };

  const infoRows = [
    { label: 'Business Name', value: merchant?.business_name, icon: 'storefront' as const },
    { label: 'Manager Name', value: merchant?.manager_name, icon: 'person' as const },
    { label: 'Business Mobile', value: merchant?.business_mobile, icon: 'call' as const },
    { label: 'Company Name', value: merchant?.company_name, icon: 'business' as const },
    { label: 'Registration No.', value: merchant?.company_registration_number, icon: 'document' as const },
    { label: 'Manager MyKad', value: merchant?.manager_mykad ? '****' + merchant.manager_mykad.slice(-4) : 'N/A', icon: 'card' as const },
    { label: 'Commission Rate', value: `${merchant?.commission_rate || 5}%`, icon: 'pricetag' as const },
    { label: 'Status', value: merchant?.status === 'approved' ? 'Verified' : 'Pending', icon: 'shield-checkmark' as const },
    { label: 'Member Since', value: merchant?.created_at ? new Date(merchant.created_at).toLocaleDateString('en-MY', { day: '2-digit', month: 'short', year: 'numeric' }) : 'N/A', icon: 'calendar' as const },
  ];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={COLORS.background} />

      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.title}>Business Profile</Text>
        {!isEditing ? (
          <TouchableOpacity onPress={() => setIsEditing(true)} style={styles.editHeaderButton}>
            <Ionicons name="create-outline" size={20} color={COLORS.secondary} />
          </TouchableOpacity>
        ) : (
          <View style={{ width: 40 }} />
        )}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} style={styles.content}>
        {/* Business Icon */}
        <View style={styles.businessCard}>
          <View style={styles.businessIconContainer}>
            <Ionicons name="storefront" size={48} color={COLORS.secondary} />
          </View>
          <Text style={styles.businessName}>{merchant?.business_name || 'Business'}</Text>
          <View style={[
            styles.statusBadge,
            { backgroundColor: merchant?.status === 'approved' ? COLORS.success + '20' : COLORS.warning + '20' }
          ]}>
            <Ionicons
              name={merchant?.status === 'approved' ? 'checkmark-circle' : 'time'}
              size={14}
              color={merchant?.status === 'approved' ? COLORS.success : COLORS.warning}
            />
            <Text style={[
              styles.statusText,
              { color: merchant?.status === 'approved' ? COLORS.success : COLORS.warning }
            ]}>
              {merchant?.status === 'approved' ? 'Verified Merchant' : 'Pending Verification'}
            </Text>
          </View>
        </View>

        {isEditing ? (
          /* Edit Mode */
          <View style={styles.formCard}>
            <Text style={styles.formTitle}>Edit Business Information</Text>

            <Text style={styles.inputLabel}>Business Name *</Text>
            <TextInput
              style={styles.input}
              value={businessName}
              onChangeText={setBusinessName}
              placeholder="Enter business name"
              placeholderTextColor={COLORS.textMuted}
            />

            <Text style={styles.inputLabel}>Manager Name</Text>
            <TextInput
              style={styles.input}
              value={managerName}
              onChangeText={setManagerName}
              placeholder="Enter manager name"
              placeholderTextColor={COLORS.textMuted}
            />

            <Text style={styles.inputLabel}>Business Mobile</Text>
            <TextInput
              style={styles.input}
              value={businessMobile}
              onChangeText={setBusinessMobile}
              placeholder="Enter business mobile"
              placeholderTextColor={COLORS.textMuted}
              keyboardType="phone-pad"
            />

            <Text style={styles.inputLabel}>Company Name</Text>
            <TextInput
              style={styles.input}
              value={companyName}
              onChangeText={setCompanyName}
              placeholder="Enter company name"
              placeholderTextColor={COLORS.textMuted}
            />

            <TouchableOpacity
              style={[styles.saveButton, saving && styles.saveButtonDisabled]}
              onPress={handleSave}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color={COLORS.primary} />
              ) : (
                <>
                  <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} />
                  <Text style={styles.saveButtonText}>Save Changes</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity style={styles.cancelButton} onPress={handleCancel}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        ) : (
          /* View Mode */
          <View style={styles.infoCard}>
            <Text style={styles.infoCardTitle}>Business Information</Text>
            {infoRows.map((row, index) => (
              <View key={index} style={[styles.infoRow, index === infoRows.length - 1 && { borderBottomWidth: 0 }]}>
                <View style={styles.infoRowLeft}>
                  <View style={styles.infoIconContainer}>
                    <Ionicons name={row.icon} size={18} color={COLORS.secondary} />
                  </View>
                  <Text style={styles.infoLabel}>{row.label}</Text>
                </View>
                <Text style={styles.infoValue}>{row.value || 'N/A'}</Text>
              </View>
            ))}
          </View>
        )}

        {/* SSM Certificate */}
        <View style={styles.ssmCard}>
          <Ionicons name="document-attach" size={24} color={COLORS.info} />
          <View style={styles.ssmContent}>
            <Text style={styles.ssmTitle}>SSM Certificate</Text>
            <Text style={styles.ssmText}>
              {merchant?.ssm_certificate_url ? 'Certificate uploaded' : 'No certificate uploaded yet'}
            </Text>
          </View>
          <Ionicons
            name={merchant?.ssm_certificate_url ? 'checkmark-circle' : 'alert-circle'}
            size={22}
            color={merchant?.ssm_certificate_url ? COLORS.success : COLORS.warning}
          />
        </View>

        <View style={{ height: 100 }} />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg, paddingTop: 60, paddingBottom: SPACING.md,
  },
  backButton: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: COLORS.card, justifyContent: 'center', alignItems: 'center',
  },
  title: { color: COLORS.text, fontSize: 20, fontWeight: '700' },
  editHeaderButton: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: COLORS.secondary + '15', justifyContent: 'center', alignItems: 'center',
  },
  content: { flex: 1, paddingHorizontal: SPACING.lg },
  businessCard: {
    alignItems: 'center', paddingVertical: SPACING.lg,
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, marginBottom: SPACING.lg,
  },
  businessIconContainer: {
    width: 96, height: 96, borderRadius: 48,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center', alignItems: 'center', marginBottom: SPACING.md,
  },
  businessName: { color: COLORS.text, fontSize: 22, fontWeight: '700', marginBottom: SPACING.sm },
  statusBadge: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, borderRadius: BORDER_RADIUS.full,
  },
  statusText: { fontSize: 12, fontWeight: '600', marginLeft: SPACING.xs },
  formCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg,
  },
  formTitle: { color: COLORS.text, fontSize: 18, fontWeight: '700', marginBottom: SPACING.lg },
  inputLabel: { color: COLORS.text, fontSize: 14, fontWeight: '600', marginBottom: SPACING.sm },
  input: {
    backgroundColor: COLORS.surface, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, color: COLORS.text, fontSize: 15,
    borderWidth: 1, borderColor: COLORS.border, marginBottom: SPACING.lg,
  },
  saveButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: COLORS.secondary, borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md, gap: SPACING.sm, marginBottom: SPACING.sm,
  },
  saveButtonDisabled: { opacity: 0.7 },
  saveButtonText: { color: COLORS.primary, fontSize: 16, fontWeight: '700' },
  cancelButton: { alignItems: 'center', padding: SPACING.md },
  cancelButtonText: { color: COLORS.textSecondary, fontSize: 14, fontWeight: '500' },
  infoCard: {
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg,
  },
  infoCardTitle: { color: COLORS.text, fontSize: 18, fontWeight: '700', marginBottom: SPACING.md },
  infoRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border,
  },
  infoRowLeft: { flexDirection: 'row', alignItems: 'center' },
  infoIconContainer: {
    width: 32, height: 32, borderRadius: BORDER_RADIUS.sm,
    backgroundColor: COLORS.secondary + '15',
    justifyContent: 'center', alignItems: 'center', marginRight: SPACING.sm,
  },
  infoLabel: { color: COLORS.textSecondary, fontSize: 14 },
  infoValue: { color: COLORS.text, fontSize: 14, fontWeight: '600', maxWidth: '50%', textAlign: 'right' },
  ssmCard: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.lg, marginBottom: SPACING.lg,
  },
  ssmContent: { flex: 1, marginLeft: SPACING.md },
  ssmTitle: { color: COLORS.text, fontSize: 15, fontWeight: '600' },
  ssmText: { color: COLORS.textSecondary, fontSize: 12, marginTop: 2 },
});
