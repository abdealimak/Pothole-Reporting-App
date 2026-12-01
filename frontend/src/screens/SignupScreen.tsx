import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View, ImageBackground, SafeAreaView, TextInput, TouchableOpacity, KeyboardAvoidingView, Platform, ScrollView, Alert } from 'react-native';
import { useState } from 'react';
import { useUIFx } from '../hooks/useUIFx';
import authModule from '@react-native-firebase/auth';
import { auth, db } from '../config/firebase';
import { Ionicons } from '@expo/vector-icons';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import * as AppleAuthentication from 'expo-apple-authentication';
import { getAuthErrorMessage } from '../utils/authErrors';

// Initialize Google Sign-In (You must replace with your actual webClientId from Firebase Console)
GoogleSignin.configure({
  webClientId: '483211755193-vpf7l8t8e9400990rifcpsnsqgsuv41r.apps.googleusercontent.com',
});

export default function SignupScreen({ navigation }: any) {
  const { playClick, playType, playSuccess } = useUIFx();
  const [isPhoneMode, setIsPhoneMode] = useState(false);
  const [callingCode, setCallingCode] = useState('91');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const [confirmResult, setConfirmResult] = useState<any>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSignup = async () => {
    setErrorMsg('');
    if (!email || !password || !confirmPassword) {
      setErrorMsg('Please fill in all fields.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setIsLoading(true);
    try {
      const userCredential = await auth().createUserWithEmailAndPassword(email, password);
      await userCredential.user.sendEmailVerification();
      playSuccess();
      setErrorMsg('');
      alert('Success! A verification email has been sent to ' + email + '. Please verify your email before logging in.');
      navigation.reset({ index: 0, routes: [{ name: 'Login' }] });
    } catch (error: any) {
      console.error(error);
      setErrorMsg(getAuthErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendOTP = async () => {
    setErrorMsg('');
    if (!phoneNumber) {
      setErrorMsg('Please enter your phone number.');
      return;
    }
    setIsLoading(true);
    const fullNumber = `+${callingCode}${phoneNumber}`;
    try {
      const confirmation = await auth().signInWithPhoneNumber(fullNumber);
      setConfirmResult(confirmation);
      playSuccess();
      alert('OTP sent to ' + fullNumber);
    } catch (error: any) {
      console.error(error);
      setErrorMsg(getAuthErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyOTP = async () => {
    setErrorMsg('');
    if (!verificationCode || !confirmResult) {
      setErrorMsg('Please enter the OTP.');
      return;
    }
    setIsLoading(true);
    try {
      const userCredential = await confirmResult.confirm(verificationCode);
      playSuccess();
      
      const userDoc = await db.collection('users').doc(userCredential.user.uid).get();
      if (userDoc.exists && userDoc.data()?.playerName) {
        navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
      } else {
        navigation.reset({ index: 0, routes: [{ name: 'PlayerDetails' }] });
      }
    } catch (error: any) {
      console.error(error);
      setErrorMsg(getAuthErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignup = async () => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      await GoogleSignin.hasPlayServices();
      const userInfo = await GoogleSignin.signIn();
      const idToken = userInfo.data?.idToken;
      if (!idToken) throw new Error('No ID token found');
      
      const { accessToken } = await GoogleSignin.getTokens();
      const credential = authModule.GoogleAuthProvider.credential(idToken, accessToken);
      const userCredential = await auth().signInWithCredential(credential);
      
      playSuccess();
      // Check if user exists in Firestore, if not go to onboarding
      const userDoc = await db.collection('users').doc(userCredential.user.uid).get();
      if (userDoc.exists && userDoc.data()?.playerName) {
        navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
      } else {
        navigation.reset({ index: 0, routes: [{ name: 'PlayerDetails' }] });
      }
    } catch (error: any) {
      console.error(error);
      if (error.code !== 'SIGN_IN_CANCELLED') {
        setErrorMsg(getAuthErrorMessage(error));
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleAppleLogin = async () => {
    playClick();
    Alert.alert("Coming Soon", "Sign in with Apple is not yet available.");
  };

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
            
            <TouchableOpacity style={styles.backButton} onPress={() => { playClick(); navigation.goBack(); }}>
              <Ionicons name="arrow-back" size={28} color="#194A50" />
            </TouchableOpacity>

            <View style={styles.formContainer}>
              <Text style={styles.title}>Create Account</Text>
              <Text style={styles.subtitle}>Join the PitStop Go Initiative</Text>

              {/* Mode Toggle */}
              <View style={styles.modeToggle}>
                <TouchableOpacity onPress={() => { setIsPhoneMode(false); playClick(); }}>
                  <Text style={[styles.inputLabel, { color: !isPhoneMode ? '#27B8A0' : '#888' }]}>Email Signup</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => { setIsPhoneMode(true); playClick(); }}>
                  <Text style={[styles.inputLabel, { color: isPhoneMode ? '#27B8A0' : '#888' }]}>Phone Verification</Text>
                </TouchableOpacity>
              </View>
              
              {errorMsg !== '' && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{errorMsg}</Text>
                </View>
              )}

              {!isPhoneMode ? (
                <>
                  <Text style={styles.inputLabel}>Email Address</Text>
                  <TextInput 
                    style={styles.input} 
                    placeholder="trainer@example.com" 
                    placeholderTextColor="#999" 
                    autoCapitalize="none"
                    keyboardType="email-address"
                    value={email}
                    onChangeText={(t) => { setEmail(t); playType(); }}
                  />

                  <Text style={styles.inputLabel}>Password</Text>
                  <TextInput 
                    style={styles.input} 
                    placeholder="At least 6 characters" 
                    placeholderTextColor="#999" 
                    secureTextEntry 
                    value={password}
                    onChangeText={(t) => { setPassword(t); playType(); }}
                  />

                  <Text style={styles.inputLabel}>Confirm Password</Text>
                  <TextInput 
                    style={styles.input} 
                    placeholder="Must match password" 
                    placeholderTextColor="#999" 
                    secureTextEntry 
                    value={confirmPassword}
                    onChangeText={(t) => { setConfirmPassword(t); playType(); }}
                  />
                  
                  <TouchableOpacity style={styles.button} onPress={handleSignup} disabled={isLoading}>
                    <Text style={styles.buttonText}>{isLoading ? "CREATING..." : "SIGN UP"}</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  {!confirmResult ? (
                    <>
                      <Text style={styles.inputLabel}>Phone Number</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 15 }}>
                        <View 
                          style={{
                            backgroundColor: '#F5F5F5',
                            borderWidth: 1,
                            borderColor: '#DDD',
                            paddingVertical: 14,
                            paddingHorizontal: 15,
                            borderRadius: 15,
                            marginRight: 10,
                            justifyContent: 'center',
                            alignItems: 'center',
                            width: 70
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
                          placeholderTextColor="#999" 
                          keyboardType="phone-pad"
                          value={phoneNumber}
                          onChangeText={(t) => { setPhoneNumber(t); playType(); }}
                        />
                      </View>
                      <TouchableOpacity style={styles.button} onPress={handleSendOTP} disabled={isLoading}>
                        <Text style={styles.buttonText}>{isLoading ? "SENDING..." : "SEND OTP"}</Text>
                      </TouchableOpacity>
                    </>
                  ) : (
                    <>
                      <Text style={styles.inputLabel}>Verification Code</Text>
                      <TextInput 
                        style={styles.input} 
                        placeholder="123456" 
                        placeholderTextColor="#999" 
                        keyboardType="number-pad"
                        value={verificationCode}
                        onChangeText={(t) => { setVerificationCode(t); playType(); }}
                      />
                      <TouchableOpacity style={styles.button} onPress={handleVerifyOTP} disabled={isLoading}>
                        <Text style={styles.buttonText}>{isLoading ? "VERIFYING..." : "VERIFY OTP"}</Text>
                      </TouchableOpacity>
                    </>
                  )}
                </>
              )}
              
              <View style={styles.dividerContainer}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>OR</Text>
                <View style={styles.dividerLine} />
              </View>

              <TouchableOpacity style={styles.ssoButton} onPress={handleGoogleSignup} disabled={isLoading}>
                <Ionicons name="logo-google" size={24} color="#DB4437" style={styles.ssoIcon} />
                <Text style={styles.ssoButtonText}>Continue with Google</Text>
              </TouchableOpacity>

              {Platform.OS === 'ios' && (
                <TouchableOpacity style={[styles.ssoButton, styles.appleButton]} onPress={handleAppleLogin} disabled={isLoading}>
                  <Ionicons name="logo-apple" size={24} color="#FFF" style={styles.ssoIcon} />
                  <Text style={[styles.ssoButtonText, { color: '#FFF' }]}>Continue with Apple</Text>
                </TouchableOpacity>
              )}
            </View>

          </ScrollView>
        </KeyboardAvoidingView>
        <StatusBar style="dark" />
      </SafeAreaView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  background: { flex: 1, width: '100%', height: '100%' },
  container: { flex: 1 },
  contentWrapper: { flex: 1 },
  scrollContainer: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  
  backButton: {
    position: 'absolute',
    top: 40,
    left: 20,
    zIndex: 10,
    padding: 10,
    backgroundColor: 'rgba(255,255,255,0.7)',
    borderRadius: 20,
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
    shadowOpacity: 0.3,
    shadowRadius: 5,
    elevation: 6,
    marginTop: 80,
  },
  title: { color: '#111', fontSize: 28, fontWeight: '900', textAlign: 'center' },
  subtitle: { color: '#666', fontSize: 14, fontWeight: '700', marginBottom: 25, textAlign: 'center' },
  
  errorBox: {
    backgroundColor: '#FFE5E5',
    padding: 10,
    borderRadius: 10,
    marginBottom: 15,
    borderWidth: 1,
    borderColor: '#FF3B30',
  },
  errorText: { color: '#FF3B30', fontSize: 12, fontWeight: '700', textAlign: 'center' },

  inputLabel: { color: '#194A50', fontSize: 12, fontWeight: '900', marginLeft: 5, marginBottom: 5 },
  input: {
    width: '100%',
    backgroundColor: '#F0F0F0',
    color: '#333',
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: 15,
    marginBottom: 20,
    fontSize: 16,
    fontWeight: '700',
    borderWidth: 1,
    borderColor: '#CCC',
  },
  
  button: {
    width: '100%',
    backgroundColor: '#27B8A0',
    paddingVertical: 15,
    borderRadius: 25,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#194A50',
    marginTop: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 5,
  },
  modeToggle: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#EEE',
    paddingBottom: 10,
  },
  buttonText: { color: '#FFFFFF', fontSize: 18, fontWeight: '900', letterSpacing: 1 },
  
  dividerContainer: { flexDirection: 'row', alignItems: 'center', marginVertical: 20 },
  dividerLine: { flex: 1, height: 1, backgroundColor: '#CCC' },
  dividerText: { marginHorizontal: 10, color: '#999', fontWeight: '900', fontSize: 12 },

  ssoButton: {
    width: '100%',
    backgroundColor: '#FFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 25,
    borderWidth: 2,
    borderColor: '#CCC',
    marginBottom: 10,
  },
  appleButton: {
    backgroundColor: '#000',
    borderColor: '#000',
  },
  ssoIcon: { position: 'absolute', left: 20 },
  ssoButtonText: { color: '#333', fontSize: 16, fontWeight: '800' },
});
