import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View, TouchableOpacity, SafeAreaView, Dimensions, ActivityIndicator, Platform, Image } from 'react-native';
import { useState, useEffect, useRef, useCallback } from 'react';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect } from '@react-navigation/native';
import { BackHandler } from 'react-native';
import * as Location from 'expo-location';
import Constants from 'expo-constants';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useUIFx } from '../hooks/useUIFx';
import { useTeamColor } from '../hooks/useTeamColor';
import { auth, db } from '../config/firebase';

export default function ScanScreen({ navigation }: any) {
  const { playClick, playType, playSuccess } = useUIFx();
  const teamColor = useTeamColor();
  
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [locationPermission, requestLocationPermission] = Location.useForegroundPermissions();
  
  const [location, setLocation] = useState<Location.LocationObject | null>(null);
  const [streetName, setStreetName] = useState<string>('Detecting Location...');
  const [isScanning, setIsScanning] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [scanResult, setScanResult] = useState<any>(null);
  const [frozenImageUri, setFrozenImageUri] = useState<string | null>(null);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(0);

  const cameraRef = useRef<CameraView>(null);

  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        navigation.jumpTo('HomeTab');
        return true; // Prevent default behavior
      };

      const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => subscription.remove();
    }, [navigation])
  );

  useEffect(() => {
    (async () => {
      // If we don't have location permission, ask for it
      if (!locationPermission?.granted) {
        await requestLocationPermission();
      }
      
      // If granted, get current location
      if (locationPermission?.granted) {
        let currentLocation = await Location.getCurrentPositionAsync({});
        setLocation(currentLocation);
        
        // Reverse geocode to get street name
        let reverseGeocode = await Location.reverseGeocodeAsync({
          latitude: currentLocation.coords.latitude,
          longitude: currentLocation.coords.longitude
        });
        
        if (reverseGeocode.length > 0) {
          const address = reverseGeocode[0];
          setStreetName(address.street || address.name || address.city || 'Unknown Road');
        }
      }
    })();
  }, [locationPermission]);

  if (!cameraPermission || !locationPermission) {
    return <View style={styles.container}><ActivityIndicator size="large" color={teamColor} /></View>;
  }

  if (!cameraPermission.granted) {
    return (
      <View style={styles.permissionContainer}>
        <Text style={styles.permissionText}>We need your permission to show the camera</Text>
        <TouchableOpacity style={styles.permissionBtn} onPress={requestCameraPermission}>
          <Text style={styles.permissionBtnText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const handleScan = async () => {
    if (!cameraRef.current || !location) return;
    
    playClick();
    setIsScanning(true);
    
    try {
      // 1. Take a picture
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.8,
        base64: false,
      });

      if (!photo) throw new Error('Failed to capture photo');

      // Visually freeze the camera by displaying the captured photo
      setFrozenImageUri(photo.uri);
      
      // NOW show the loader
      setIsAnalyzing(true);

      // 2. Get Firebase ID token
      const user = auth().currentUser;
      if (!user) {
        throw new Error('You must be logged in to report a pothole.');
      }
      const token = await user.getIdToken();

      // 3. Prepare multipart form data
      const formData = new FormData();
      
      // React Native FormData requires this specific shape for files
      formData.append('image', {
        uri: photo.uri,
        name: 'pothole.jpg',
        type: 'image/jpeg',
      } as any);

      formData.append('latitude', location.coords.latitude.toString());
      formData.append('longitude', location.coords.longitude.toString());
      if (location.coords.altitude) {
        formData.append('altitude', location.coords.altitude.toString());
      }
      formData.append('captured_at', new Date().toISOString());
      formData.append('device_platform', Platform.OS);
      formData.append('is_mocked_gps', location.mocked ? 'true' : 'false');
      
      // Use EXPO_PUBLIC_API_URL if defined, otherwise fallback to the dev server IP
      const hostUri = Constants.expoConfig?.hostUri || '192.168.1.100:8081';
      const devIp = hostUri.split(':')[0];
      const backendUrl = process.env.EXPO_PUBLIC_API_URL || `http://${devIp}:8000/api/v1/reports/upload`;

      // 4. Send request to backend, but force a minimum 5 second wait for dramatic UI effect
      const minimumDelay = new Promise(resolve => setTimeout(resolve, 5000));
      
      const fetchPromise = fetch(backendUrl, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          // Don't set Content-Type here, let fetch handle the boundary for multipart/form-data
        },
        body: formData,
      });

      const [_, response] = await Promise.all([minimumDelay, fetchPromise]);

      const result = await response.json();

      if (!response.ok) {
        // Handle rejection from AI pipeline
        if (response.status === 422 && result.detail) {
           if (result.detail.message) {
             throw new Error(result.detail.message);
           } else if (Array.isArray(result.detail)) {
             // Pydantic validation error
             const errorMsg = result.detail.map((err: any) => `${err.loc.join('.')}: ${err.msg}`).join('\n');
             throw new Error(`Validation Error:\n${errorMsg}`);
           }
        }
        throw new Error(typeof result.detail === 'string' ? result.detail : JSON.stringify(result.detail) || 'Upload failed');
      }

      playSuccess();
      
      // Map the backend response to our state
      setScanResult({
        size: result.severity.label.toUpperCase(), // e.g. "CRITICAL"
        road_name: result.road_name || 'Unknown Road',
        severity: result.severity.score,
        is_duplicate: result.is_duplicate,
      });

      // Give the user a chest!
      if (!result.is_duplicate) {
        const userDocRef = db.collection('users').doc(user.uid);
        const userDocSnap = await userDocRef.get();
        if (userDocSnap.exists) {
          const chests = userDocSnap.data()?.chests || [null, null, null, null];
          const emptyIndex = chests.findIndex((c: any) => c === null);
          
          if (emptyIndex !== -1) {
            // Create a new chest
            chests[emptyIndex] = {
              id: Date.now().toString(),
              size: result.severity.label.toUpperCase(),
              score: result.severity.score,
              readyAt: Date.now() // Instant open for now
            };
            await userDocRef.update({ chests });
          } else {
            // Chest slots are full!
            // In a real game, maybe notify them
          }
        }
      }

      // Stop the loaders so the result screen appears!
      setIsAnalyzing(false);
      setIsScanning(false);

    } catch (error: any) {
      setIsScanning(false);
      setIsAnalyzing(false);
      // Wait for user to click Okay before unfreezing!
      import('react-native').then(({ Alert }) => {
        Alert.alert(
          'Scan Failed',
          `${error.message || 'An error occurred during scanning.'}\n\nPlease try again.`,
          [{ text: 'Okay', onPress: () => setFrozenImageUri(null) }]
        );
      });
      console.error('Scan Error:', error);
    }
  };

  const resetScan = () => {
    playType();
    setScanResult(null);
    setFrozenImageUri(null);
    setIsScanning(false);
    setIsAnalyzing(false);
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      
      <CameraView 
        style={styles.camera} 
        facing="back"
        ref={cameraRef}
        enableTorch={torchEnabled}
        zoom={zoomLevel}
      >
        {/* Top HUD */}
        <View style={styles.hudTop}>
          <MaterialCommunityIcons name="crosshairs-gps" size={20} color={teamColor} />
          <Text style={styles.hudText}>
            {location ? `${location.coords.latitude.toFixed(5)}, ${location.coords.longitude.toFixed(5)}` : 'Awaiting GPS...'}
          </Text>
        </View>
        
        <View style={styles.hudStreet}>
           <Text style={styles.hudStreetText}>{streetName.toUpperCase()}</Text>
        </View>

        {/* Center Target */}
        <View style={styles.targetContainer}>
          {!scanResult && !isAnalyzing && (
            <MaterialCommunityIcons name="scan-helper" size={250} color={teamColor + '66'} />
          )}
        </View>

        {/* Bottom Controls */}
        {!scanResult && (
          <View style={styles.hudBottom}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-evenly', width: '100%' }}>
              <TouchableOpacity 
                style={styles.sideButton} 
                onPress={() => { playClick(); setTorchEnabled(!torchEnabled); }}
              >
                <MaterialCommunityIcons name={torchEnabled ? 'flashlight' : 'flashlight-off'} size={24} color={teamColor} />
              </TouchableOpacity>

              <TouchableOpacity 
                style={[styles.scanButton, isScanning && styles.scanButtonDisabled, { borderColor: teamColor }]} 
                onPress={handleScan}
                disabled={isScanning}
              >
                <View style={[styles.scanButtonInner, { backgroundColor: teamColor }]} />
              </TouchableOpacity>

              <TouchableOpacity 
                style={styles.sideButton} 
                onPress={() => { 
                   playClick(); 
                   setZoomLevel(z => z === 0 ? 0.2 : z === 0.2 ? 0.4 : 0);
                }}
              >
                <Text style={{ color: teamColor, fontWeight: '900', fontSize: 16 }}>
                  {zoomLevel === 0 ? '1X' : zoomLevel === 0.2 ? '2X' : '3X'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </CameraView>

      {/* OVERLAYS (Guaranteed to render on top of CameraView natively) */}
      {frozenImageUri && (
        <Image 
          source={{ uri: frozenImageUri }} 
          style={StyleSheet.absoluteFillObject} 
          resizeMode="cover"
        />
      )}

      {isAnalyzing && (
        <View style={[StyleSheet.absoluteFillObject, { justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.4)' }]}>
          <View style={{ alignItems: 'center', backgroundColor: 'rgba(0,0,0,0.8)', padding: 40, borderRadius: 20, borderWidth: 1, borderColor: teamColor }}>
            <ActivityIndicator size="large" color={teamColor} />
            <Text style={{ color: teamColor, marginTop: 20, fontWeight: '900', letterSpacing: 2, fontSize: 18 }}>ANALYZING IMAGE...</Text>
            <Text style={{ color: '#AAA', marginTop: 8, fontSize: 12, letterSpacing: 1 }}>Running AI Models</Text>
          </View>
        </View>
      )}

      {scanResult && !isAnalyzing && (
        <View style={[StyleSheet.absoluteFillObject, { backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center', padding: 20 }]}>
          <View style={[styles.successModal, { borderColor: teamColor }]}>
            <View style={styles.modalHeader}>
              <MaterialCommunityIcons name="check-circle-outline" size={50} color={teamColor} />
              <Text style={styles.modalTitle}>SCAN SUCCESSFUL</Text>
            </View>
            
            <View style={styles.modalBody}>
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>SEVERITY SCORE</Text>
                <Text style={[styles.statValue, { color: teamColor }]}>{scanResult.severity}%</Text>
              </View>
              
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>POTHOLE TYPE</Text>
                <Text style={styles.statValue}>{scanResult.size}</Text>
              </View>
            </View>

            <View style={styles.messageBox}>
              <MaterialCommunityIcons 
                name={scanResult.is_duplicate ? "information-outline" : "treasure-chest"} 
                size={28} 
                color="#FFF" 
                style={{ marginBottom: 10 }} 
              />
              <Text style={styles.messageText}>
                {scanResult.is_duplicate 
                  ? "This pothole was already reported. You received verification points!" 
                  : "A chest is waiting for you on the home page!"}
              </Text>
            </View>

            <View style={styles.modalActions}>
              <TouchableOpacity 
                style={[styles.modalBtn, { backgroundColor: teamColor }]} 
                onPress={() => {
                  resetScan();
                  navigation.jumpTo('HomeTab');
                }}
              >
                <Text style={styles.modalBtnTextPrimary}>RETURN TO HOME</Text>
              </TouchableOpacity>

              <TouchableOpacity 
                style={[styles.modalBtn, styles.modalBtnSecondary]} 
                onPress={resetScan}
              >
                <Text style={styles.modalBtnTextSecondary}>SCAN ANOTHER</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  permissionContainer: {
    flex: 1,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  permissionText: {
    color: '#FFF',
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 20,
  },
  permissionBtn: {
    backgroundColor: '#00FF41',
    paddingVertical: 12,
    paddingHorizontal: 25,
    borderRadius: 8,
  },
  permissionBtnText: {
    color: '#000',
    fontWeight: '800',
  },
  camera: {
    flex: 1,
  },
  hudTop: {
    position: 'absolute',
    top: 50,
    left: 20,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  hudText: {
    color: '#00FF41',
    marginLeft: 8,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
  },
  hudStreet: {
    position: 'absolute',
    top: 90,
    left: 20,
    maxWidth: '50%', // Restrict width so it stays small on the left
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  hudStreetText: {
    color: '#FFF',
    fontWeight: '900',
    fontSize: 10, // Make text smaller
    letterSpacing: 1,
  },
  targetContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  hudBottom: {
    position: 'absolute',
    bottom: 50,
    width: '100%',
    alignItems: 'center',
  },
  scanButton: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(0, 255, 65, 0.3)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 4,
    borderColor: '#00FF41',
  },
  scanButtonDisabled: {
    borderColor: '#555',
  },
  sideButton: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#00FF41',
  },
  scanButtonInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#00FF41',
  },
  successModal: {
    backgroundColor: 'rgba(15, 15, 15, 0.95)',
    width: '100%',
    padding: 25,
    borderRadius: 20,
    borderWidth: 2,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.5,
    shadowRadius: 20,
    elevation: 10,
  },
  modalHeader: {
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    color: '#FFF',
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 2,
    marginTop: 10,
  },
  modalBody: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    marginBottom: 20,
  },
  statBox: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.05)',
    padding: 15,
    borderRadius: 12,
    alignItems: 'center',
    marginHorizontal: 5,
  },
  statLabel: {
    color: '#AAA',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 5,
  },
  statValue: {
    color: '#FFF',
    fontSize: 20,
    fontWeight: '900',
  },
  messageBox: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    width: '100%',
    padding: 15,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 25,
  },
  messageText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
    lineHeight: 20,
  },
  modalActions: {
    width: '100%',
    gap: 15,
  },
  modalBtn: {
    width: '100%',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBtnSecondary: {
    backgroundColor: 'transparent',
    borderWidth: 2,
    borderColor: '#555',
  },
  modalBtnTextPrimary: {
    color: '#000',
    fontWeight: '900',
    fontSize: 16,
    letterSpacing: 1,
  },
  modalBtnTextSecondary: {
    color: '#FFF',
    fontWeight: '800',
    fontSize: 16,
    letterSpacing: 1,
  }
});
