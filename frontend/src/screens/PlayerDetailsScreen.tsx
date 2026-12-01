import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View, ImageBackground, SafeAreaView, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { useState } from 'react';
import { useUIFx } from '../hooks/useUIFx';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { auth, db } from '../config/firebase';
import { GoogleSignin } from '@react-native-google-signin/google-signin';

const FACTIONS = [
  { id: 'red', name: 'Asphalt Avengers', color: '#FF3B30', icon: 'fire' },
  { id: 'blue', name: 'Concrete Crusaders', color: '#007AFF', icon: 'water' },
  { id: 'green', name: 'Eco Pavers', color: '#34C759', icon: 'leaf' },
];

const STARTERS = [
  { id: 'pebble', name: 'Pebble', icon: 'hexagon-slice-6' },
  { id: 'sludge', name: 'Sludgy', icon: 'water-alert' },
  { id: 'cone', name: 'Conie', icon: 'traffic-cone' },
];

export default function PlayerDetailsScreen({ navigation }: any) {
  const { playClick, playType, playSuccess } = useUIFx();
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [faction, setFaction] = useState(FACTIONS[2]); // Default Green
  const [starter, setStarter] = useState(STARTERS[0]);
  const [isSaving, setIsSaving] = useState(false);
  
  // Phone Verification State
  const [callingCode, setCallingCode] = useState('91');
  const [phone, setPhone] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [confirmResult, setConfirmResult] = useState<any>(null);
  const [isPhoneVerified, setIsPhoneVerified] = useState(!!auth().currentUser?.phoneNumber);
  const [currentStep, setCurrentStep] = useState(1);

  const handleNext = () => {
    if (currentStep === 1) {
      if (name.trim() === '' || city.trim() === '') {
        alert("Please enter your Trainer Name and City.");
        return;
      }
    } else if (currentStep === 2) {
      if (!isPhoneVerified) {
        alert("Please verify your phone number to continue.");
        return;
      }
    }
    
    if (currentStep < 4) {
      playClick();
      setCurrentStep(currentStep + 1);
    } else {
      handleContinue();
    }
  };

  const handleBack = () => {
    if (currentStep > 1) {
      playClick();
      setCurrentStep(currentStep - 1);
    }
  };

  const renderProgressBar = () => {
    const steps = [1, 2, 3, 4];
    return (
      <View style={styles.progressContainer}>
        {steps.map((step, index) => (
          <View key={step} style={styles.stepWrapper}>
            <View style={[
              styles.stepCircle,
              currentStep >= step ? { borderColor: faction.color, backgroundColor: '#FFF' } : { borderColor: '#E0E0E0', backgroundColor: '#F9F9F9' }
            ]}>
              <Text style={[
                styles.stepText,
                currentStep >= step ? { color: faction.color } : { color: '#AAA' }
              ]}>{step}</Text>
            </View>
            {index < steps.length - 1 && (
              <View style={[
                styles.stepLine,
                currentStep > step ? { backgroundColor: faction.color } : { backgroundColor: '#E0E0E0' }
              ]} />
            )}
          </View>
        ))}
      </View>
    );
  };

  const handleSendOTP = async () => {
    if (!phone) {
      alert("Please enter a phone number.");
      return;
    }
    setIsSaving(true);
    const fullNumber = `+${callingCode}${phone}`;
    try {
      const confirmation = await auth().verifyPhoneNumber(fullNumber);
      setConfirmResult(confirmation);
      playSuccess();
      alert('OTP sent to ' + fullNumber);
    } catch (error: any) {
      console.error(error);
      alert("Error sending OTP: " + error.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleVerifyOTP = async () => {
    if (!verificationCode || !confirmResult) {
      alert("Please enter the verification code.");
      return;
    }
    setIsSaving(true);
    try {
      const credential = auth.PhoneAuthProvider.credential(confirmResult.verificationId, verificationCode);
      await auth().currentUser!.linkWithCredential(credential);
      setIsPhoneVerified(true);
      playSuccess();
      alert("Phone verified successfully!");
    } catch (error: any) {
      console.error(error);
      if (error.code === 'auth/credential-already-in-use') {
        alert("This phone number is already attached to another account. Please use a different number.");
      } else {
        alert("Invalid code: " + error.message);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleContinue = async () => {
    if (name.trim() === '' || city.trim() === '') {
      return; // Validation: Name and City required
    }
    if (!isPhoneVerified) {
      alert("Please verify your phone number to continue.");
      return;
    }
    
    setIsSaving(true);
    try {
      const user = auth().currentUser;
      if (user) {
        // Save to Firestore!
        await db.collection('users').doc(user.uid).set({
          playerName: name,
          playerCity: city,
          teamColor: faction.color,
          teamName: faction.name,
          starterId: starter.id,
          cp: 0,
          chests: [null, null, null, null], // 4 empty slots
          monsters: { [starter.id]: 1 },
          equippedMonster: starter.id,
          stats: { chestsOpened: 0 },
          createdAt: new Date().toISOString()
        });
      }
      
      playSuccess();
      // Pass all details to Home screen
      navigation.navigate('Home', { 
        playerName: name,
        playerCity: city,
        teamColor: faction.color,
        teamName: faction.name,
        starterId: starter.id
      });
    } catch (error: any) {
      console.error("Error saving profile:", error);
      alert("Failed to save profile: " + error.message);
    } finally {
      setIsSaving(false);
    }
  };

  const isFormValid = name.trim() !== '' && city.trim() !== '' && isPhoneVerified;

  return (
    <ImageBackground 
      source={require('../../assets/psg_bg.png')} 
      style={styles.background}
      resizeMode="cover"
    >
      <SafeAreaView style={styles.container}>
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.contentWrapper}
        >
          <ScrollView contentContainerStyle={styles.scrollContainer} showsVerticalScrollIndicator={false}>
            
            <View style={styles.formContainer}>
              <Text style={styles.title}>Official Registration</Text>
              <Text style={styles.subtitle}>Govt. Pothole Tracking Division</Text>
              
              {renderProgressBar()}

              {/* STEP 1: IDENTIFICATION */}
              {currentStep === 1 && (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>1. IDENTIFICATION</Text>
                  <TextInput 
                    style={styles.input} 
                    placeholder="Trainer Name" 
                    placeholderTextColor="#888" 
                    autoCapitalize="words"
                    value={name}
                    onChangeText={(text) => { setName(text); playType(); }}
                    maxLength={15}
                  />
                  <TextInput 
                    style={styles.input} 
                    placeholder="City Name" 
                    placeholderTextColor="#888"
                    autoCapitalize="words"
                    value={city}
                    onChangeText={(text) => { setCity(text); playType(); }}
                  />
                </View>
              )}

              {/* STEP 2: VERIFICATION */}
              {currentStep === 2 && (
                <View style={[styles.section, { marginTop: 20 }]}>
                  <Text style={styles.sectionTitle}>2. VERIFICATION</Text>
                  {isPhoneVerified ? (
                    <View style={styles.verifiedBox}>
                      <MaterialCommunityIcons name="check-circle" size={24} color="#34C759" />
                      <Text style={styles.verifiedText}>
                        Phone Verified: {auth().currentUser?.phoneNumber || phone}
                      </Text>
                    </View>
                  ) : (
                    <>
                      {!confirmResult ? (
                        <View style={styles.phoneInputRow}>
                          <View 
                            style={{
                              backgroundColor: '#F5F5F5', borderWidth: 1, borderColor: '#DDD', paddingVertical: 10,
                              paddingHorizontal: 15, borderRadius: 12, marginRight: 10, justifyContent: 'center',
                              alignItems: 'center', width: 70
                            }}
                          >
                            <TextInput 
                              style={{ fontSize: 16, fontWeight: 'bold', color: '#333' }}
                              value={`+${callingCode}`}
                              onChangeText={(t) => setCallingCode(t.replace('+', ''))}
                              keyboardType="phone-pad"
                              maxLength={4}
                            />
                          </View>
                          <TextInput 
                            style={[styles.input, { flex: 1, marginBottom: 0 }]} 
                            placeholder="9876543210" 
                            placeholderTextColor="#888"
                            keyboardType="phone-pad"
                            value={phone}
                            onChangeText={(text) => { setPhone(text); playType(); }}
                          />
                          <TouchableOpacity style={styles.otpButton} onPress={handleSendOTP} disabled={isSaving}>
                            <Text style={styles.otpButtonText}>{isSaving ? "..." : "SEND OTP"}</Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <View style={styles.phoneInputRow}>
                          <TextInput 
                            style={[styles.input, { flex: 1, marginBottom: 0 }]} 
                            placeholder="123456" 
                            placeholderTextColor="#888"
                            keyboardType="number-pad"
                            value={verificationCode}
                            onChangeText={(text) => { setVerificationCode(text); playType(); }}
                          />
                          <TouchableOpacity style={styles.otpButton} onPress={handleVerifyOTP} disabled={isSaving}>
                            <Text style={styles.otpButtonText}>{isSaving ? "..." : "VERIFY"}</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </>
                  )}
                </View>
              )}

              {/* STEP 3: FACTION */}
              {currentStep === 3 && (
                <View style={[styles.section, { marginTop: 20 }]}>
                  <Text style={styles.sectionTitle}>3. CHOOSE YOUR FACTION</Text>
                  <View style={styles.row}>
                    {FACTIONS.map((f) => (
                      <TouchableOpacity 
                        key={f.id}
                        style={[
                          styles.choiceBox, 
                          faction.id === f.id && { borderColor: f.color, backgroundColor: f.color + '20' }
                        ]}
                        onPress={() => { playClick(); setFaction(f); }}
                      >
                        <MaterialCommunityIcons name={f.icon as any} size={32} color={f.color} />
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Text style={[styles.choiceLabel, { color: faction.color }]}>{faction.name}</Text>
                </View>
              )}

              {/* STEP 4: STARTER */}
              {currentStep === 4 && (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>4. CHOOSE STARTER MONSTER</Text>
                  <View style={styles.row}>
                    {STARTERS.map((s) => (
                      <TouchableOpacity 
                        key={s.id}
                        style={[
                          styles.choiceBox, 
                          starter.id === s.id && { borderColor: faction.color, backgroundColor: faction.color + '20' }
                        ]}
                        onPress={() => { playClick(); setStarter(s); }}
                      >
                        <MaterialCommunityIcons name={s.icon as any} size={32} color={starter.id === s.id ? faction.color : '#888'} />
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Text style={styles.choiceLabel}>{starter.name}</Text>
                </View>
              )}

              {/* NAVIGATION BUTTONS */}
              <View style={styles.navRow}>
                {currentStep > 1 && (
                  <TouchableOpacity style={styles.navButtonBack} onPress={handleBack} disabled={isSaving}>
                    <Text style={styles.navButtonBackText}>BACK</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity 
                  style={[styles.button, { backgroundColor: faction.color, flex: currentStep === 1 ? 1 : 0.65, marginTop: 0 }]} 
                  onPress={handleNext}
                  disabled={isSaving}
                >
                  <Text style={styles.buttonText}>{isSaving ? "SAVING..." : currentStep === 4 ? "START ADVENTURE" : "NEXT STEP"}</Text>
                </TouchableOpacity>
              </View>
              
              <TouchableOpacity style={styles.backButton} onPress={async () => {
                playClick();
                try {
                  try {
                    await GoogleSignin.revokeAccess();
                    await GoogleSignin.signOut();
                  } catch (e) {}
                  await auth().signOut();
                } catch(e) {}
                navigation.reset({ index: 0, routes: [{ name: 'Welcome' }] });
              }}>
                <Text style={styles.backButtonText}>Cancel</Text>
              </TouchableOpacity>
            </View>

          </ScrollView>
        </KeyboardAvoidingView>
        <StatusBar style="dark" />
      </SafeAreaView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  background: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
  container: {
    flex: 1,
  },
  contentWrapper: {
    flex: 1,
  },
  scrollContainer: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    paddingHorizontal: 20,
  },
  formContainer: {
    width: '100%',
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    padding: 25,
    borderRadius: 30,
    borderWidth: 2,
    borderColor: '#194A50',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 5,
    elevation: 3,
  },
  phoneInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  otpButton: {
    backgroundColor: '#194A50',
    paddingVertical: 15,
    paddingHorizontal: 20,
    borderRadius: 12,
    marginLeft: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  otpButtonText: {
    color: '#FFF',
    fontWeight: 'bold',
    fontSize: 14,
  },
  verifiedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    padding: 15,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#34C759',
  },
  verifiedText: {
    marginLeft: 10,
    color: '#2E7D32',
    fontWeight: 'bold',
    fontSize: 16,
  },
  title: {
    color: '#111',
    fontSize: 24,
    fontWeight: '900',
    textAlign: 'center',
  },
  subtitle: {
    color: '#666',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 20,
    textAlign: 'center',
  },
  section: {
    marginBottom: 25,
  },
  sectionTitle: {
    color: '#194A50',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1,
    marginBottom: 10,
  },
  input: {
    width: '100%',
    backgroundColor: '#F0F0F0',
    color: '#333',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 15,
    marginBottom: 10,
    fontSize: 16,
    fontWeight: '700',
    borderWidth: 1,
    borderColor: '#CCC',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  choiceBox: {
    flex: 1,
    aspectRatio: 1,
    backgroundColor: '#F0F0F0',
    marginHorizontal: 5,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#E0E0E0',
  },
  choiceBoxActive: {
    borderColor: '#00FF41',
    backgroundColor: '#E0FFE5',
  },
  choiceLabel: {
    textAlign: 'center',
    marginTop: 8,
    fontWeight: '800',
    fontSize: 14,
    color: '#333',
  },
  button: {
    width: '100%',
    paddingVertical: 15,
    borderRadius: 25,
    alignItems: 'center',
    borderWidth: 2,
    marginTop: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 3,
    elevation: 4,
  },
  buttonDisabled: {
    backgroundColor: '#A0A0A0',
    borderColor: '#777',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 1,
  },
  backButton: {
    marginTop: 15,
    padding: 10,
    alignItems: 'center',
  },
  backButtonText: {
    color: '#888',
    fontSize: 14,
    fontWeight: '700',
  },
  progressContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 30,
    width: '100%',
  },
  stepWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  stepText: {
    fontWeight: '900',
    fontSize: 14,
  },
  stepLine: {
    height: 4,
    width: 40,
    zIndex: 1,
    marginHorizontal: -2,
  },
  navRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    marginTop: 20,
  },
  navButtonBack: {
    flex: 0.3,
    paddingVertical: 15,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F5F5F5',
    borderWidth: 2,
    borderColor: '#DDD',
  },
  navButtonBackText: {
    color: '#888',
    fontSize: 14,
    fontWeight: '800',
  },
});
