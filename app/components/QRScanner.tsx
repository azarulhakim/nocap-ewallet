import React, { useState, useEffect, useRef } from 'react';
import { 
  View, 
  Text, 
  StyleSheet, 
  TouchableOpacity, 
  Modal, 
  Dimensions,
  TextInput,
  Animated,
  Easing,
  Platform,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { CameraView, useCameraPermissions, BarcodeScanningResult } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS } from '../lib/constants';

interface QRScannerProps {
  visible: boolean;
  onClose: () => void;
  onScan: (data: string) => void;
}

const { width } = Dimensions.get('window');
const SCAN_AREA_SIZE = width * 0.7;

export const QRScanner: React.FC<QRScannerProps> = ({
  visible,
  onClose,
  onScan,
}) => {
  const [permission, requestPermission] = useCameraPermissions();
  const [scanning, setScanning] = useState(true);
  const [manualEntry, setManualEntry] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [lastScannedData, setLastScannedData] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanLineAnim] = useState(new Animated.Value(0));
  const animationRef = useRef<Animated.CompositeAnimation | null>(null);
  const scanTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const processingRef = useRef(false);
  const cameraRef = useRef<any>(null);

  // Check if we're on web - camera scanning might not work well
  const isWeb = Platform.OS === 'web';

  useEffect(() => {
    if (visible) {
      // Reset state when modal opens
      setScanning(true);
      setHasScanned(false);
      setLastScannedData('');
      setManualEntry(false);
      setManualCode('');
      setIsProcessing(false);
      setCameraReady(false);
      setCameraError(null);
      processingRef.current = false;
      startScanAnimation();
      
      // On web, show a hint about manual entry after a delay
      if (isWeb) {
        scanTimeoutRef.current = setTimeout(() => {
          if (!hasScanned && !isProcessing) {
            // Show hint that manual entry might be easier on web
            console.log('Web platform detected - manual entry recommended');
          }
        }, 5000);
      }
    } else {
      // Clean up when modal closes
      setScanning(false);
      setTorchEnabled(false);
      setIsProcessing(false);
      setCameraReady(false);
      processingRef.current = false;
      if (animationRef.current) {
        animationRef.current.stop();
      }
      if (scanTimeoutRef.current) {
        clearTimeout(scanTimeoutRef.current);
      }
    }
    
    return () => {
      if (scanTimeoutRef.current) {
        clearTimeout(scanTimeoutRef.current);
      }
    };
  }, [visible]);

  const startScanAnimation = () => {
    scanLineAnim.setValue(0);
    animationRef.current = Animated.loop(
      Animated.sequence([
        Animated.timing(scanLineAnim, {
          toValue: 1,
          duration: 2000,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.timing(scanLineAnim, {
          toValue: 0,
          duration: 2000,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      ])
    );
    animationRef.current.start();
  };

  const scanLineTranslate = scanLineAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, SCAN_AREA_SIZE - 4],
  });

  const handleBarcodeScanned = (result: BarcodeScanningResult) => {
    // Prevent multiple scans using both state and ref
    if (hasScanned || !scanning || processingRef.current || isProcessing) {
      console.log('Scan ignored - already scanned or not scanning');
      return;
    }
    
    const scannedData = result.data;
    console.log('=== QR CODE SCANNED ===');
    console.log('Raw data:', scannedData);
    console.log('Barcode type:', result.type);
    console.log('Data length:', scannedData?.length);
    
    if (!scannedData || scannedData.trim() === '') {
      console.log('Empty scan data, ignoring');
      return;
    }
    
    // Mark as scanned immediately to prevent double scans
    processingRef.current = true;
    setIsProcessing(true);
    setHasScanned(true);
    setScanning(false);
    setLastScannedData(scannedData);
    
    // Provide haptic feedback if available
    try {
      const Haptics = require('expo-haptics');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      // Haptics not available
    }
    
    console.log('Calling onScan callback with data:', scannedData);
    
    // Call onScan with a small delay to ensure state is updated
    setTimeout(() => {
      onScan(scannedData);
    }, 100);
  };

  const handleManualSubmit = () => {
    const code = manualCode.trim();
    if (!code) {
      Alert.alert('Error', 'Please enter a QR code');
      return;
    }
    
    // Prevent double submission
    if (processingRef.current || isProcessing) {
      console.log('Already processing, ignoring');
      return;
    }
    
    console.log('=== MANUAL CODE SUBMITTED ===');
    console.log('Code:', code);
    
    // Mark as processing
    processingRef.current = true;
    setIsProcessing(true);
    setHasScanned(true);
    setLastScannedData(code);
    
    // Call onScan with a small delay
    setTimeout(() => {
      onScan(code);
    }, 100);
  };

  const handleRequestPermission = async () => {
    try {
      const result = await requestPermission();
      console.log('Permission request result:', result);
      if (!result.granted) {
        setCameraError('Camera permission was denied');
      }
    } catch (error) {
      console.error('Permission request error:', error);
      setCameraError('Failed to request camera permission');
    }
  };

  const toggleTorch = () => {
    setTorchEnabled(prev => !prev);
  };

  const resetScanner = () => {
    console.log('Resetting scanner');
    processingRef.current = false;
    setIsProcessing(false);
    setHasScanned(false);
    setScanning(true);
    setLastScannedData('');
    setCameraError(null);
    startScanAnimation();
  };

  const handleClose = () => {
    console.log('Closing scanner');
    processingRef.current = false;
    setIsProcessing(false);
    setHasScanned(false);
    setScanning(false);
    setLastScannedData('');
    setManualEntry(false);
    setManualCode('');
    setCameraError(null);
    onClose();
  };

  const handleCameraReady = () => {
    console.log('Camera is ready');
    setCameraReady(true);
    setCameraError(null);
  };

  const handleCameraError = (error: any) => {
    console.error('Camera error:', error);
    setCameraError('Camera failed to start. Please try manual entry.');
  };

  // Render permission states
  const renderPermissionContent = () => {
    if (!permission) {
      // Still loading permission status
      return (
        <View style={styles.permissionContainer}>
          <ActivityIndicator size="large" color={COLORS.secondary} />
          <Text style={styles.permissionText}>Loading camera...</Text>
        </View>
      );
    }

    if (!permission.granted) {
      // Permission denied or not yet requested
      return (
        <View style={styles.permissionContainer}>
          <View style={styles.permissionIcon}>
            <Ionicons name="camera-outline" size={64} color={COLORS.textMuted} />
          </View>
          <Text style={styles.permissionTitle}>Camera Access Required</Text>
          <Text style={styles.permissionText}>
            To scan QR codes, we need access to your camera. Your camera is only used for scanning merchant QR codes.
          </Text>
          
          {permission.canAskAgain ? (
            <TouchableOpacity 
              style={styles.permissionButton}
              onPress={handleRequestPermission}
            >
              <Ionicons name="camera" size={20} color={COLORS.primary} />
              <Text style={styles.permissionButtonText}>Enable Camera</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.permissionDeniedContainer}>
              <Ionicons name="warning" size={24} color={COLORS.warning} />
              <Text style={styles.permissionDeniedText}>
                Camera permission was denied. Please enable it in your device settings to scan QR codes.
              </Text>
              <TouchableOpacity 
                style={styles.settingsButton}
                onPress={() => setManualEntry(true)}
              >
                <Text style={styles.settingsButtonText}>Use Manual Entry Instead</Text>
              </TouchableOpacity>
            </View>
          )}

          <TouchableOpacity 
            style={styles.manualEntryLink}
            onPress={() => setManualEntry(true)}
          >
            <Ionicons name="keypad-outline" size={18} color={COLORS.secondary} />
            <Text style={styles.manualEntryLinkText}>Enter code manually</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return null;
  };

  // Render camera view
  const renderCameraView = () => {
    if (!permission?.granted) {
      return renderPermissionContent();
    }

    return (
      <>
        <View style={styles.cameraContainer}>
          {cameraError ? (
            <View style={styles.cameraErrorContainer}>
              <Ionicons name="alert-circle" size={48} color={COLORS.error} />
              <Text style={styles.cameraErrorText}>{cameraError}</Text>
              <TouchableOpacity 
                style={styles.retryButton}
                onPress={resetScanner}
              >
                <Text style={styles.retryButtonText}>Try Again</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.manualFallbackButton}
                onPress={() => setManualEntry(true)}
              >
                <Ionicons name="keypad" size={18} color={COLORS.secondary} />
                <Text style={styles.manualFallbackText}>Use Manual Entry</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <CameraView
              ref={cameraRef}
              style={styles.camera}
              facing="back"
              enableTorch={torchEnabled}
              barcodeScannerSettings={{
                barcodeTypes: ['qr'],
              }}
              onBarcodeScanned={scanning && !hasScanned && !isProcessing ? handleBarcodeScanned : undefined}
              onCameraReady={handleCameraReady}
            >
              {/* Loading overlay while camera initializes */}
              {!cameraReady && (
                <View style={styles.cameraLoadingOverlay}>
                  <ActivityIndicator size="large" color={COLORS.secondary} />
                  <Text style={styles.cameraLoadingText}>Starting camera...</Text>
                </View>
              )}
              
              {/* Overlay with scan area cutout */}
              <View style={styles.overlay}>
                <View style={styles.overlayTop} />
                <View style={styles.overlayMiddle}>
                  <View style={styles.overlaySide} />
                  <View style={styles.scanArea}>
                    <View style={[styles.corner, styles.topLeft]} />
                    <View style={[styles.corner, styles.topRight]} />
                    <View style={[styles.corner, styles.bottomLeft]} />
                    <View style={[styles.corner, styles.bottomRight]} />
                    
                    {scanning && !hasScanned && !isProcessing && cameraReady && (
                      <Animated.View 
                        style={[
                          styles.scanLine,
                          { transform: [{ translateY: scanLineTranslate }] }
                        ]} 
                      />
                    )}
                    
                    {(hasScanned || isProcessing) && (
                      <View style={styles.scannedOverlay}>
                        {isProcessing ? (
                          <ActivityIndicator size="large" color={COLORS.secondary} />
                        ) : (
                          <Ionicons name="checkmark-circle" size={64} color={COLORS.success} />
                        )}
                      </View>
                    )}
                  </View>
                  <View style={styles.overlaySide} />
                </View>
                <View style={styles.overlayBottom} />
              </View>
            </CameraView>
          )}
        </View>

        <View style={styles.instructions}>
          {isProcessing ? (
            <>
              <ActivityIndicator size="small" color={COLORS.secondary} style={{ marginBottom: SPACING.sm }} />
              <Text style={styles.instructionTitle}>Processing...</Text>
              <Text style={styles.instructionText}>Please wait while we verify the QR code</Text>
            </>
          ) : hasScanned ? (
            <>
              <Ionicons name="checkmark-circle" size={48} color={COLORS.success} />
              <Text style={styles.instructionTitle}>QR Code Scanned!</Text>
              <Text style={styles.instructionText}>Processing payment information...</Text>
              {lastScannedData && (
                <View style={styles.scannedDataContainer}>
                  <Text style={styles.scannedDataLabel}>Scanned Code:</Text>
                  <Text style={styles.scannedDataText} numberOfLines={2}>
                    {lastScannedData.length > 50 
                      ? `${lastScannedData.substring(0, 50)}...` 
                      : lastScannedData}
                  </Text>
                </View>
              )}
              <TouchableOpacity style={styles.rescanButton} onPress={resetScanner}>
                <Ionicons name="refresh" size={18} color={COLORS.secondary} />
                <Text style={styles.rescanButtonText}>Scan Another</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Ionicons name="qr-code" size={48} color={COLORS.secondary} />
              <Text style={styles.instructionTitle}>Position QR Code in Frame</Text>
              <Text style={styles.instructionText}>
                Align the merchant's QR code within the frame to scan
              </Text>
              {isWeb && (
                <View style={styles.webHint}>
                  <Ionicons name="information-circle" size={16} color={COLORS.info} />
                  <Text style={styles.webHintText}>
                    Having trouble? Try manual entry below
                  </Text>
                </View>
              )}
            </>
          )}
        </View>
      </>
    );
  };

  // Render manual entry view
  const renderManualEntry = () => (
    <View style={styles.manualEntryContainer}>
      <View style={styles.manualEntryIcon}>
        <Ionicons name="keypad" size={64} color={COLORS.secondary} />
      </View>
      <Text style={styles.manualEntryTitle}>Enter QR Code Manually</Text>
      <Text style={styles.manualEntrySubtitle}>
        Type the code displayed at the merchant's counter
      </Text>
      
      <View style={styles.inputContainer}>
        <TextInput
          style={styles.manualInput}
          value={manualCode}
          onChangeText={setManualCode}
          placeholder="Enter QR code (e.g., NOCAP-XXXX-XXXX)"
          placeholderTextColor={COLORS.textMuted}
          autoCapitalize="characters"
          autoCorrect={false}
          autoFocus={true}
          editable={!isProcessing}
          onSubmitEditing={handleManualSubmit}
          returnKeyType="done"
        />
      </View>

      <TouchableOpacity 
        style={[
          styles.submitButton,
          (!manualCode.trim() || isProcessing) && styles.submitButtonDisabled
        ]}
        onPress={handleManualSubmit}
        disabled={!manualCode.trim() || isProcessing}
      >
        {isProcessing ? (
          <ActivityIndicator size="small" color={COLORS.primary} />
        ) : (
          <Text style={styles.submitButtonText}>Submit Code</Text>
        )}
      </TouchableOpacity>

      <View style={styles.manualEntryHelp}>
        <Ionicons name="information-circle-outline" size={18} color={COLORS.textMuted} />
        <Text style={styles.manualEntryHelpText}>
          The code is usually displayed on the merchant's payment terminal or printed QR code (e.g., NOCAP-XXXXXXXX-XXXXXX)
        </Text>
      </View>

      {/* Quick test codes for development */}
      {__DEV__ && (
        <View style={styles.devSection}>
          <Text style={styles.devSectionTitle}>Dev: Quick Test</Text>
          <TouchableOpacity 
            style={styles.devButton}
            onPress={() => setManualCode('NOCAP-TEST-CODE')}
          >
            <Text style={styles.devButtonText}>Use Test Code</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={false}
      onRequestClose={handleClose}
    >
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
            <Ionicons name="close" size={28} color={COLORS.text} />
          </TouchableOpacity>
          <Text style={styles.title}>
            {manualEntry ? 'Enter Code' : 'Scan QR Code'}
          </Text>
          <TouchableOpacity 
            onPress={() => setManualEntry(!manualEntry)} 
            style={styles.modeButton}
            disabled={isProcessing}
          >
            <Ionicons 
              name={manualEntry ? "camera" : "keypad"} 
              size={24} 
              color={isProcessing ? COLORS.textMuted : COLORS.text} 
            />
          </TouchableOpacity>
        </View>

        {manualEntry ? renderManualEntry() : (
          permission?.granted ? renderCameraView() : renderPermissionContent()
        )}

        {/* Footer with torch toggle and manual entry (only show when camera is active) */}
        {!manualEntry && permission?.granted && !hasScanned && !isProcessing && !cameraError && (
          <View style={styles.footer}>
            <TouchableOpacity 
              style={[styles.flashButton, torchEnabled && styles.flashButtonActive]}
              onPress={toggleTorch}
            >
              <Ionicons 
                name={torchEnabled ? "flash" : "flash-outline"} 
                size={24} 
                color={torchEnabled ? COLORS.secondary : COLORS.text} 
              />
              <Text style={[styles.flashText, torchEnabled && styles.flashTextActive]}>
                {torchEnabled ? 'Flash On' : 'Flash Off'}
              </Text>
            </TouchableOpacity>
            
            <TouchableOpacity 
              style={styles.manualButton}
              onPress={() => setManualEntry(true)}
            >
              <Ionicons name="keypad-outline" size={24} color={COLORS.text} />
              <Text style={styles.flashText}>Manual Entry</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingTop: Platform.OS === 'ios' ? 50 : 30,
    paddingBottom: SPACING.md,
    backgroundColor: COLORS.background,
    zIndex: 10,
  },
  closeButton: {
    padding: SPACING.sm,
  },
  title: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
  },
  modeButton: {
    padding: SPACING.sm,
  },
  cameraContainer: {
    flex: 1,
    overflow: 'hidden',
  },
  camera: {
    flex: 1,
  },
  cameraLoadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  cameraLoadingText: {
    color: COLORS.text,
    fontSize: 14,
    marginTop: SPACING.md,
  },
  cameraErrorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
    backgroundColor: COLORS.background,
  },
  cameraErrorText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginTop: SPACING.md,
    marginBottom: SPACING.lg,
  },
  retryButton: {
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.md,
  },
  retryButtonText: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  manualFallbackButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
  },
  manualFallbackText: {
    color: COLORS.secondary,
    fontSize: 14,
    marginLeft: SPACING.xs,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
  },
  overlayTop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  overlayMiddle: {
    flexDirection: 'row',
    height: SCAN_AREA_SIZE,
  },
  overlaySide: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  overlayBottom: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  scanArea: {
    width: SCAN_AREA_SIZE,
    height: SCAN_AREA_SIZE,
    position: 'relative',
    overflow: 'hidden',
  },
  scannedOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  corner: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderColor: COLORS.secondary,
  },
  topLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderTopLeftRadius: 4,
  },
  topRight: {
    top: 0,
    right: 0,
    borderTopWidth: 3,
    borderRightWidth: 3,
    borderTopRightRadius: 4,
  },
  bottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderBottomLeftRadius: 4,
  },
  bottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 3,
    borderRightWidth: 3,
    borderBottomRightRadius: 4,
  },
  scanLine: {
    position: 'absolute',
    width: '100%',
    height: 2,
    backgroundColor: COLORS.secondary,
    shadowColor: COLORS.secondary,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 4,
    elevation: 4,
  },
  instructions: {
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
    paddingVertical: SPACING.lg,
    backgroundColor: COLORS.background,
  },
  instructionTitle: {
    color: COLORS.text,
    fontSize: 18,
    fontWeight: '600',
    marginTop: SPACING.md,
    marginBottom: SPACING.sm,
  },
  instructionText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
  webHint: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.info + '15',
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginTop: SPACING.md,
  },
  webHintText: {
    color: COLORS.info,
    fontSize: 12,
    marginLeft: SPACING.xs,
  },
  scannedDataContainer: {
    backgroundColor: COLORS.card,
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    marginTop: SPACING.md,
    width: '100%',
  },
  scannedDataLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: SPACING.xs,
  },
  scannedDataText: {
    color: COLORS.text,
    fontSize: 13,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  rescanButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: SPACING.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
  },
  rescanButtonText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '500',
    marginLeft: SPACING.xs,
  },
  // Permission styles
  permissionContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
  },
  permissionIcon: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: COLORS.card,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  permissionTitle: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  permissionText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: SPACING.lg,
  },
  permissionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xl,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.lg,
  },
  permissionButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '600',
    marginLeft: SPACING.sm,
  },
  permissionDeniedContainer: {
    alignItems: 'center',
    backgroundColor: COLORS.warning + '15',
    padding: SPACING.lg,
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.lg,
  },
  permissionDeniedText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginTop: SPACING.sm,
    marginBottom: SPACING.md,
  },
  settingsButton: {
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  settingsButtonText: {
    color: COLORS.secondary,
    fontSize: 14,
    fontWeight: '500',
  },
  manualEntryLink: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
  },
  manualEntryLinkText: {
    color: COLORS.secondary,
    fontSize: 14,
    marginLeft: SPACING.xs,
  },
  // Manual entry styles
  manualEntryContainer: {
    flex: 1,
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.xxl,
    alignItems: 'center',
  },
  manualEntryIcon: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: COLORS.secondary + '20',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.lg,
  },
  manualEntryTitle: {
    color: COLORS.text,
    fontSize: 22,
    fontWeight: '700',
    marginBottom: SPACING.sm,
  },
  manualEntrySubtitle: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: 'center',
    marginBottom: SPACING.xl,
  },
  inputContainer: {
    width: '100%',
    marginBottom: SPACING.lg,
  },
  manualInput: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
    color: COLORS.text,
    fontSize: 16,
    textAlign: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  submitButton: {
    backgroundColor: COLORS.secondary,
    paddingVertical: SPACING.md,
    paddingHorizontal: SPACING.xxl,
    borderRadius: BORDER_RADIUS.md,
    width: '100%',
    alignItems: 'center',
    minHeight: 50,
    justifyContent: 'center',
  },
  submitButtonDisabled: {
    opacity: 0.5,
  },
  submitButtonText: {
    color: COLORS.primary,
    fontSize: 16,
    fontWeight: '600',
  },
  manualEntryHelp: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: SPACING.xl,
    paddingHorizontal: SPACING.md,
  },
  manualEntryHelpText: {
    color: COLORS.textMuted,
    fontSize: 12,
    marginLeft: SPACING.sm,
    flex: 1,
    lineHeight: 18,
  },
  devSection: {
    marginTop: SPACING.xl,
    padding: SPACING.md,
    backgroundColor: COLORS.warning + '20',
    borderRadius: BORDER_RADIUS.md,
    alignItems: 'center',
  },
  devSectionTitle: {
    color: COLORS.warning,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: SPACING.sm,
  },
  devButton: {
    backgroundColor: COLORS.warning,
    paddingVertical: SPACING.xs,
    paddingHorizontal: SPACING.md,
    borderRadius: BORDER_RADIUS.sm,
  },
  devButtonText: {
    color: COLORS.primary,
    fontSize: 12,
    fontWeight: '500',
  },
  // Footer styles
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: SPACING.lg,
    backgroundColor: COLORS.background,
  },
  flashButton: {
    alignItems: 'center',
    padding: SPACING.sm,
  },
  flashButtonActive: {
    backgroundColor: COLORS.secondary + '20',
    borderRadius: BORDER_RADIUS.md,
  },
  flashText: {
    color: COLORS.text,
    fontSize: 12,
    marginTop: SPACING.xs,
  },
  flashTextActive: {
    color: COLORS.secondary,
  },
  manualButton: {
    alignItems: 'center',
    padding: SPACING.sm,
  },
});

export default QRScanner;
