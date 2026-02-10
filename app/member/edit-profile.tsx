import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Image,
  ActivityIndicator,
  Platform,
  Alert,
  StatusBar,
  KeyboardAvoidingView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';
import { useAppStore } from '../lib/store';
import { supabase } from '../lib/supabase';

// Cross-platform alert
const showAlert = (title: string, message: string, onOk?: () => void) => {
  if (Platform.OS === 'web') {
    window.alert(`${title}\n\n${message}`);
    if (onOk) onOk();
  } else {
    Alert.alert(title, message, [{ text: 'OK', onPress: onOk }]);
  }
};

interface FormErrors {
  fullName?: string;
  email?: string;
  mykadNumber?: string;
}

export default function EditProfileScreen() {
  const router = useRouter();
  const { user, setUser } = useAppStore();
  
  // Form states
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [mykadNumber, setMykadNumber] = useState(user?.mykad_number || '');
  const [profilePhotoUrl, setProfilePhotoUrl] = useState(user?.profile_photo_url || '');
  const [mykadVerified, setMykadVerified] = useState(user?.mykad_verified || false);
  
  // Loading states
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [verifyingMykad, setVerifyingMykad] = useState(false);
  
  // Error states
  const [errors, setErrors] = useState<FormErrors>({});
  const [successMessage, setSuccessMessage] = useState('');
  
  // Track changes
  const [hasChanges, setHasChanges] = useState(false);

  useEffect(() => {
    // Check if any field has changed
    const changed = 
      fullName !== (user?.full_name || '') ||
      email !== (user?.email || '') ||
      mykadNumber !== (user?.mykad_number || '') ||
      profilePhotoUrl !== (user?.profile_photo_url || '');
    setHasChanges(changed);
  }, [fullName, email, mykadNumber, profilePhotoUrl, user]);

  // Validation functions
  const validateFullName = (name: string): string | undefined => {
    if (!name.trim()) {
      return 'Full name is required';
    }
    if (name.trim().length < 3) {
      return 'Full name must be at least 3 characters';
    }
    if (!/^[a-zA-Z\s@.'/-]+$/.test(name)) {
      return 'Full name can only contain letters, spaces, and common characters';
    }
    return undefined;
  };

  const validateEmail = (emailValue: string): string | undefined => {
    if (!emailValue.trim()) {
      return undefined; // Email is optional
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(emailValue)) {
      return 'Please enter a valid email address';
    }
    return undefined;
  };

  const validateMykadNumber = (mykad: string): string | undefined => {
    if (!mykad.trim()) {
      return 'MyKad number is required';
    }
    // Malaysian IC format: YYMMDD-PB-XXXX (12 digits)
    const cleanMykad = mykad.replace(/-/g, '');
    if (!/^\d{12}$/.test(cleanMykad)) {
      return 'MyKad number must be 12 digits';
    }
    // Basic date validation
    const year = parseInt(cleanMykad.substring(0, 2));
    const month = parseInt(cleanMykad.substring(2, 4));
    const day = parseInt(cleanMykad.substring(4, 6));
    
    if (month < 1 || month > 12) {
      return 'Invalid MyKad number (invalid month)';
    }
    if (day < 1 || day > 31) {
      return 'Invalid MyKad number (invalid day)';
    }
    return undefined;
  };

  const formatMykadNumber = (value: string): string => {
    // Remove all non-digits
    const digits = value.replace(/\D/g, '');
    
    // Format as XXXXXX-XX-XXXX
    if (digits.length <= 6) {
      return digits;
    } else if (digits.length <= 8) {
      return `${digits.slice(0, 6)}-${digits.slice(6)}`;
    } else {
      return `${digits.slice(0, 6)}-${digits.slice(6, 8)}-${digits.slice(8, 12)}`;
    }
  };

  const handleMykadChange = (value: string) => {
    const formatted = formatMykadNumber(value);
    setMykadNumber(formatted);
    
    // Clear verification status if MyKad is changed
    if (formatted !== user?.mykad_number) {
      setMykadVerified(false);
    }
    
    // Clear error when user starts typing
    if (errors.mykadNumber) {
      setErrors(prev => ({ ...prev, mykadNumber: undefined }));
    }
  };

  const handlePickImage = async () => {
    try {
      // Request permission
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      
      if (status !== 'granted') {
        showAlert('Permission Required', 'Please allow access to your photo library to upload a profile photo.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets[0]) {
        await uploadProfilePhoto(result.assets[0].uri);
      }
    } catch (error: any) {
      console.error('Image picker error:', error);
      showAlert('Error', 'Failed to pick image. Please try again.');
    }
  };

  const handleTakePhoto = async () => {
    try {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      
      if (status !== 'granted') {
        showAlert('Permission Required', 'Please allow access to your camera to take a profile photo.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets[0]) {
        await uploadProfilePhoto(result.assets[0].uri);
      }
    } catch (error: any) {
      console.error('Camera error:', error);
      showAlert('Error', 'Failed to take photo. Please try again.');
    }
  };

  const uploadProfilePhoto = async (uri: string) => {
    if (!user?.id) return;
    
    setUploadingPhoto(true);
    try {
      // Convert URI to blob for web, or use fetch for native
      const response = await fetch(uri);
      const blob = await response.blob();
      
      const fileExt = uri.split('.').pop()?.toLowerCase() || 'jpg';
      const fileName = `profile_${user.id}_${Date.now()}.${fileExt}`;
      const filePath = `profiles/${fileName}`;

      // Upload to Supabase storage
      const { data: uploadData, error: uploadError } = await supabase.storage
        .from('documents')
        .upload(filePath, blob, {
          contentType: `image/${fileExt}`,
          upsert: true,
        });

      if (uploadError) throw uploadError;

      // Get public URL
      const { data: urlData } = supabase.storage
        .from('documents')
        .getPublicUrl(filePath);

      const publicUrl = urlData.publicUrl;
      setProfilePhotoUrl(publicUrl);
      
      // Update database immediately
      const { error: updateError } = await supabase
        .from('users')
        .update({ 
          profile_photo_url: publicUrl,
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id);

      if (updateError) throw updateError;

      // Update local state
      setUser({ ...user, profile_photo_url: publicUrl });
      setSuccessMessage('Profile photo updated successfully!');
      setTimeout(() => setSuccessMessage(''), 3000);
    } catch (error: any) {
      console.error('Upload error:', error);
      showAlert('Upload Failed', error.message || 'Failed to upload profile photo. Please try again.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleVerifyMykad = async () => {
    // Validate MyKad first
    const mykadError = validateMykadNumber(mykadNumber);
    if (mykadError) {
      setErrors(prev => ({ ...prev, mykadNumber: mykadError }));
      return;
    }

    if (!user?.id) return;

    setVerifyingMykad(true);
    try {
      // In a real app, this would integrate with a KYC service
      // For now, we'll simulate verification with basic validation
      const cleanMykad = mykadNumber.replace(/-/g, '');
      
      // Simulate API call delay
      await new Promise(resolve => setTimeout(resolve, 1500));

      // Basic validation passed - mark as verified
      const { error } = await supabase
        .from('users')
        .update({ 
          mykad_number: cleanMykad,
          mykad_verified: true,
          mykad_verified_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id);

      if (error) throw error;

      setMykadVerified(true);
      setUser({ 
        ...user, 
        mykad_number: cleanMykad, 
        mykad_verified: true,
        mykad_verified_at: new Date().toISOString(),
      });
      setSuccessMessage('MyKad verified successfully!');
      setTimeout(() => setSuccessMessage(''), 3000);
    } catch (error: any) {
      console.error('Verification error:', error);
      showAlert('Verification Failed', error.message || 'Failed to verify MyKad. Please try again.');
    } finally {
      setVerifyingMykad(false);
    }
  };

  const handleSave = async () => {
    // Validate all fields
    const newErrors: FormErrors = {
      fullName: validateFullName(fullName),
      email: validateEmail(email),
      mykadNumber: validateMykadNumber(mykadNumber),
    };

    setErrors(newErrors);

    // Check if there are any errors
    if (Object.values(newErrors).some(error => error !== undefined)) {
      return;
    }

    if (!user?.id) return;

    setSaving(true);
    try {
      const cleanMykad = mykadNumber.replace(/-/g, '');
      
      // Check if MyKad changed and needs re-verification
      const mykadChanged = cleanMykad !== user.mykad_number;
      
      const updateData: any = {
        full_name: fullName.trim(),
        email: email.trim() || null,
        mykad_number: cleanMykad,
        updated_at: new Date().toISOString(),
      };

      // If MyKad changed, reset verification
      if (mykadChanged) {
        updateData.mykad_verified = false;
        updateData.mykad_verified_at = null;
      }

      const { error } = await supabase
        .from('users')
        .update(updateData)
        .eq('id', user.id);

      if (error) throw error;

      // Update local state
      setUser({ 
        ...user, 
        full_name: fullName.trim(),
        email: email.trim() || undefined,
        mykad_number: cleanMykad,
        mykad_verified: mykadChanged ? false : mykadVerified,
        mykad_verified_at: mykadChanged ? undefined : user.mykad_verified_at,
      });

      if (mykadChanged) {
        setMykadVerified(false);
      }

      setSuccessMessage('Profile updated successfully!');
      setHasChanges(false);
      setTimeout(() => setSuccessMessage(''), 3000);
    } catch (error: any) {
      console.error('Save error:', error);
      showAlert('Save Failed', error.message || 'Failed to save profile. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const showPhotoOptions = () => {
    if (Platform.OS === 'web') {
      handlePickImage();
    } else {
      Alert.alert(
        'Update Profile Photo',
        'Choose an option',
        [
          { text: 'Take Photo', onPress: handleTakePhoto },
          { text: 'Choose from Library', onPress: handlePickImage },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
    }
  };

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.primary} />
      
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity 
          style={styles.backButton} 
          onPress={() => router.back()}
        >
          <Ionicons name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Edit Profile</Text>
        <View style={styles.headerRight} />
      </View>

      <KeyboardAvoidingView 
        style={{ flex: 1 }} 
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView 
          style={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {/* Success Message */}
          {successMessage ? (
            <View style={styles.successBanner}>
              <Ionicons name="checkmark-circle" size={20} color={COLORS.success} />
              <Text style={styles.successText}>{successMessage}</Text>
            </View>
          ) : null}

          {/* Profile Photo Section */}
          <View style={styles.photoSection}>
            <Text style={styles.sectionTitle}>Profile Photo</Text>
            <View style={styles.photoContainer}>
              <TouchableOpacity 
                style={styles.photoWrapper}
                onPress={showPhotoOptions}
                disabled={uploadingPhoto}
              >
                {profilePhotoUrl ? (
                  <Image 
                    source={{ uri: profilePhotoUrl }} 
                    style={styles.profilePhoto}
                  />
                ) : (
                  <View style={styles.photoPlaceholder}>
                    <Text style={styles.photoPlaceholderText}>
                      {user?.full_name?.charAt(0).toUpperCase() || 'U'}
                    </Text>
                  </View>
                )}
                
                {uploadingPhoto ? (
                  <View style={styles.photoOverlay}>
                    <ActivityIndicator size="large" color={COLORS.secondary} />
                  </View>
                ) : (
                  <View style={styles.cameraButton}>
                    <Ionicons name="camera" size={18} color={COLORS.primary} />
                  </View>
                )}
              </TouchableOpacity>
              
              <View style={styles.photoInfo}>
                <Text style={styles.photoInfoTitle}>
                  {profilePhotoUrl ? 'Change Photo' : 'Add Photo'}
                </Text>
                <Text style={styles.photoInfoSubtitle}>
                  Tap to upload a new profile picture
                </Text>
              </View>
            </View>
          </View>

          {/* Personal Information Section */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Personal Information</Text>
            
            {/* Full Name */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Full Name *</Text>
              <View style={[
                styles.inputContainer,
                errors.fullName ? styles.inputError : null
              ]}>
                <Ionicons name="person-outline" size={20} color={COLORS.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  value={fullName}
                  onChangeText={(text) => {
                    setFullName(text);
                    if (errors.fullName) {
                      setErrors(prev => ({ ...prev, fullName: undefined }));
                    }
                  }}
                  placeholder="Enter your full name"
                  placeholderTextColor={COLORS.textMuted}
                  autoCapitalize="words"
                />
              </View>
              {errors.fullName && (
                <Text style={styles.errorText}>{errors.fullName}</Text>
              )}
            </View>

            {/* Email */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Email Address</Text>
              <View style={[
                styles.inputContainer,
                errors.email ? styles.inputError : null
              ]}>
                <Ionicons name="mail-outline" size={20} color={COLORS.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    if (errors.email) {
                      setErrors(prev => ({ ...prev, email: undefined }));
                    }
                  }}
                  placeholder="Enter your email (optional)"
                  placeholderTextColor={COLORS.textMuted}
                  keyboardType="email-address"
                  autoCapitalize="none"
                />
              </View>
              {errors.email && (
                <Text style={styles.errorText}>{errors.email}</Text>
              )}
            </View>

            {/* Mobile Number (Read-only) */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Mobile Number</Text>
              <View style={[styles.inputContainer, styles.inputDisabled]}>
                <Ionicons name="call-outline" size={20} color={COLORS.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={[styles.input, styles.inputTextDisabled]}
                  value={user?.mobile_number || ''}
                  editable={false}
                />
                <View style={styles.verifiedBadge}>
                  <Ionicons name="checkmark-circle" size={16} color={COLORS.success} />
                  <Text style={styles.verifiedText}>Verified</Text>
                </View>
              </View>
              <Text style={styles.helperText}>
                Contact support to change your mobile number
              </Text>
            </View>
          </View>

          {/* MyKad Verification Section */}
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Identity Verification</Text>
            <Text style={styles.sectionSubtitle}>
              Verify your MyKad for enhanced security and higher transaction limits
            </Text>
            
            {/* MyKad Number */}
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>MyKad Number *</Text>
              <View style={[
                styles.inputContainer,
                errors.mykadNumber ? styles.inputError : null,
                mykadVerified ? styles.inputVerified : null
              ]}>
                <Ionicons name="card-outline" size={20} color={COLORS.textMuted} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  value={mykadNumber}
                  onChangeText={handleMykadChange}
                  placeholder="XXXXXX-XX-XXXX"
                  placeholderTextColor={COLORS.textMuted}
                  keyboardType="numeric"
                  maxLength={14}
                  editable={!mykadVerified}
                />
                {mykadVerified && (
                  <View style={styles.verifiedBadge}>
                    <Ionicons name="shield-checkmark" size={16} color={COLORS.success} />
                    <Text style={styles.verifiedText}>Verified</Text>
                  </View>
                )}
              </View>
              {errors.mykadNumber && (
                <Text style={styles.errorText}>{errors.mykadNumber}</Text>
              )}
            </View>

            {/* Verification Status Card */}
            <View style={[
              styles.verificationCard,
              mykadVerified ? styles.verificationCardVerified : styles.verificationCardPending
            ]}>
              <View style={styles.verificationCardContent}>
                <View style={[
                  styles.verificationIcon,
                  { backgroundColor: mykadVerified ? COLORS.success + '20' : COLORS.warning + '20' }
                ]}>
                  <Ionicons 
                    name={mykadVerified ? 'shield-checkmark' : 'shield-outline'} 
                    size={24} 
                    color={mykadVerified ? COLORS.success : COLORS.warning} 
                  />
                </View>
                <View style={styles.verificationInfo}>
                  <Text style={styles.verificationTitle}>
                    {mykadVerified ? 'Identity Verified' : 'Verification Required'}
                  </Text>
                  <Text style={styles.verificationSubtitle}>
                    {mykadVerified 
                      ? `Verified on ${user?.mykad_verified_at ? new Date(user.mykad_verified_at).toLocaleDateString() : 'N/A'}`
                      : 'Verify your MyKad to unlock all features'
                    }
                  </Text>
                </View>
              </View>
              
              {!mykadVerified && (
                <TouchableOpacity
                  style={styles.verifyButton}
                  onPress={handleVerifyMykad}
                  disabled={verifyingMykad || !mykadNumber}
                >
                  {verifyingMykad ? (
                    <ActivityIndicator size="small" color={COLORS.primary} />
                  ) : (
                    <>
                      <Ionicons name="checkmark-circle" size={18} color={COLORS.primary} />
                      <Text style={styles.verifyButtonText}>Verify Now</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
            </View>

            {/* Benefits of Verification */}
            {!mykadVerified && (
              <View style={styles.benefitsCard}>
                <Text style={styles.benefitsTitle}>Benefits of Verification</Text>
                <View style={styles.benefitItem}>
                  <Ionicons name="checkmark" size={16} color={COLORS.success} />
                  <Text style={styles.benefitText}>Higher transaction limits</Text>
                </View>
                <View style={styles.benefitItem}>
                  <Ionicons name="checkmark" size={16} color={COLORS.success} />
                  <Text style={styles.benefitText}>Faster withdrawal processing</Text>
                </View>
                <View style={styles.benefitItem}>
                  <Ionicons name="checkmark" size={16} color={COLORS.success} />
                  <Text style={styles.benefitText}>Enhanced account security</Text>
                </View>
                <View style={styles.benefitItem}>
                  <Ionicons name="checkmark" size={16} color={COLORS.success} />
                  <Text style={styles.benefitText}>Access to premium features</Text>
                </View>
              </View>
            )}
          </View>

          {/* Save Button */}
          <View style={styles.buttonContainer}>
            <TouchableOpacity
              style={[
                styles.saveButton,
                (!hasChanges || saving) && styles.saveButtonDisabled
              ]}
              onPress={handleSave}
              disabled={!hasChanges || saving}
            >
              {saving ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <>
                  <Ionicons name="checkmark" size={20} color={COLORS.primary} />
                  <Text style={styles.saveButtonText}>Save Changes</Text>
                </>
              )}
            </TouchableOpacity>
            
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => router.back()}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingTop: 60,
    paddingBottom: SPACING.md,
    backgroundColor: COLORS.background,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
  },
  headerRight: {
    width: 40,
  },
  content: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.success + '20',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.lg,
  },
  successText: {
    color: COLORS.success,
    fontSize: 14,
    fontWeight: '500',
    marginLeft: SPACING.sm,
  },
  photoSection: {
    marginBottom: SPACING.lg,
  },
  sectionTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  sectionSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginTop: -SPACING.sm,
    marginBottom: SPACING.md,
  },
  photoContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.lg,
  },
  photoWrapper: {
    position: 'relative',
  },
  profilePhoto: {
    width: 80,
    height: 80,
    borderRadius: 40,
  },
  photoPlaceholder: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.secondary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoPlaceholderText: {
    color: COLORS.primary,
    fontSize: 32,
    fontWeight: '700',
  },
  photoOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 40,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cameraButton: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: COLORS.secondary,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: COLORS.card,
  },
  photoInfo: {
    flex: 1,
    marginLeft: SPACING.md,
  },
  photoInfoTitle: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  photoInfoSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  section: {
    marginBottom: SPACING.lg,
  },
  inputGroup: {
    marginBottom: SPACING.md,
  },
  inputLabel: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '500',
    marginBottom: SPACING.sm,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.md,
  },
  inputError: {
    borderColor: COLORS.error,
  },
  inputVerified: {
    borderColor: COLORS.success,
    backgroundColor: COLORS.success + '10',
  },
  inputDisabled: {
    backgroundColor: COLORS.surface,
  },
  inputIcon: {
    marginRight: SPACING.sm,
  },
  input: {
    flex: 1,
    color: COLORS.text,
    fontSize: 16,
    paddingVertical: SPACING.md,
  },
  inputTextDisabled: {
    color: COLORS.textSecondary,
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.success + '20',
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.sm,
  },
  verifiedText: {
    color: COLORS.success,
    fontSize: 12,
    fontWeight: '500',
    marginLeft: 4,
  },
  errorText: {
    color: COLORS.error,
    fontSize: 12,
    marginTop: SPACING.xs,
    marginLeft: SPACING.xs,
  },
  helperText: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginTop: SPACING.xs,
    marginLeft: SPACING.xs,
  },
  verificationCard: {
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  verificationCardVerified: {
    backgroundColor: COLORS.success + '15',
    borderWidth: 1,
    borderColor: COLORS.success + '30',
  },
  verificationCardPending: {
    backgroundColor: COLORS.warning + '15',
    borderWidth: 1,
    borderColor: COLORS.warning + '30',
  },
  verificationCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  verificationIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  verificationInfo: {
    flex: 1,
  },
  verificationTitle: {
    color: COLORS.text,
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 2,
  },
  verificationSubtitle: {
    color: COLORS.textSecondary,
    fontSize: 13,
  },
  verifyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginTop: SPACING.md,
  },
  verifyButtonText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '600',
    marginLeft: SPACING.xs,
  },
  benefitsCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.lg,
    padding: SPACING.md,
  },
  benefitsTitle: {
    color: COLORS.text,
    fontSize: 14,
    fontWeight: '600',
    marginBottom: SPACING.md,
  },
  benefitItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  benefitText: {
    color: COLORS.textSecondary,
    fontSize: 13,
    marginLeft: SPACING.sm,
  },
  buttonContainer: {
    marginTop: SPACING.md,
  },
  saveButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.sm,
  },
  saveButtonDisabled: {
    backgroundColor: COLORS.secondary + '50',
  },
  saveButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  cancelButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.md,
  },
  cancelButtonText: {
    color: COLORS.textSecondary,
    fontSize: 16,
  },
});
