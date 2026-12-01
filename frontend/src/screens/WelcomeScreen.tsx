import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View, ImageBackground, SafeAreaView, Animated, TouchableOpacity } from 'react-native';
import { useState, useEffect, useRef } from 'react';
import { Audio } from 'expo-av';
import SoundManager from '../utils/SoundManager';
import { useUIFx } from '../hooks/useUIFx';
import { FontAwesome5 } from '@expo/vector-icons';
import { auth, db } from '../config/firebase';
import authModule from '@react-native-firebase/auth';
import { GoogleSignin } from '@react-native-google-signin/google-signin';

GoogleSignin.configure({
  webClientId: '483211755193-vpf7l8t8e9400990rifcpsnsqgsuv41r.apps.googleusercontent.com',
});

const LOADING_MESSAGES = [
  "Locating nearby potholes...",
  "Waking up the monsters...",
  "Calculating severity scores...",
  "Preparing the map...",
  "Almost ready..."
];

export default function WelcomeScreen({ navigation }: any) {
  const { playClick, playSuccess } = useUIFx();
  const [isLoaded, setIsLoaded] = useState(false);
  const [messageIndex, setMessageIndex] = useState(0);
  const loadingProgress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    SoundManager.playBackgroundMusic();
  }, []);

  useEffect(() => {
    Animated.timing(loadingProgress, {
      toValue: 100,
      duration: 5000,
      useNativeDriver: false,
    }).start(async () => {
      const user = auth().currentUser;
      if (user) {
        try {
          const userDoc = await db.collection('users').doc(user.uid).get();
          if (userDoc.exists && userDoc.data()?.playerName) {
            navigation.replace('Home');
          } else {
            navigation.replace('PlayerDetails');
          }
        } catch (error) {
          setIsLoaded(true);
        }
      } else {
        setIsLoaded(true);
      }
    });

    const interval = setInterval(() => {
      setMessageIndex((prev) => (prev + 1) % LOADING_MESSAGES.length);
    }, 1200);

    return () => clearInterval(interval);
  }, []);

  const barWidth = loadingProgress.interpolate({
    inputRange: [0, 100],
    outputRange: ['0%', '100%'],
  });

  const handleNavigate = (screen: string) => {
    playClick();
    navigation.navigate(screen);
  };

  const handleOAuthPlaceholder = (provider: string) => {
    playClick();
    alert(`Coming Soon! Pending ${provider} Cloud Console configuration.`);
  };

  const handleGoogleLogin = async () => {
    try {
      await GoogleSignin.hasPlayServices();
      const userInfo = await GoogleSignin.signIn();
      const idToken = userInfo.data?.idToken;
      if (!idToken) throw new Error('No ID token found');
      
      const { accessToken } = await GoogleSignin.getTokens();
      const credential = authModule.GoogleAuthProvider.credential(idToken, accessToken);
      const userCredential = await auth().signInWithCredential(credential);
      
      playSuccess();
      const userDoc = await db.collection('users').doc(userCredential.user.uid).get();
      if (userDoc.exists && userDoc.data()?.playerName) {
        navigation.replace('Home');
      } else {
        navigation.replace('PlayerDetails');
      }
    } catch (error: any) {
      console.error(error);
      if (error.code !== 'SIGN_IN_CANCELLED') {
        alert(error.message);
      }
    }
  };

  return (
    <ImageBackground 
      source={require('../../assets/psg_bg.png')} 
      style={styles.background}
      resizeMode="cover"
    >
      <SafeAreaView style={styles.container}>
        <View style={styles.contentWrapper}>
          <View style={styles.spacer} />

          {!isLoaded ? (
            <View style={styles.loadingContainer}>
              <Text style={styles.loadingText}>{LOADING_MESSAGES[messageIndex]}</Text>
              <View style={styles.progressBarBackground}>
                <Animated.View style={[styles.progressBarFill, { width: barWidth }]} />
              </View>
            </View>
          ) : (
            <View style={styles.authContainer}>
              
              {/* OAuth Buttons */}
              <TouchableOpacity style={[styles.button, styles.googleButton]} onPress={handleGoogleLogin}>
                <FontAwesome5 name="google" size={20} color="#000" style={styles.buttonIcon} />
                <Text style={styles.googleButtonText}>Continue with Google</Text>
              </TouchableOpacity>

              <TouchableOpacity style={[styles.button, styles.appleButton]} onPress={() => handleOAuthPlaceholder('Apple')}>
                <FontAwesome5 name="apple" size={24} color="#FFF" style={styles.buttonIcon} />
                <Text style={styles.appleButtonText}>Continue with Apple</Text>
              </TouchableOpacity>

              <View style={styles.dividerContainer}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>OR</Text>
                <View style={styles.dividerLine} />
              </View>

              {/* Email Signup */}
              <TouchableOpacity style={[styles.button, styles.emailButton]} onPress={() => handleNavigate('Signup')}>
                <FontAwesome5 name="envelope" size={20} color="#FFF" style={styles.buttonIcon} />
                <Text style={styles.emailButtonText}>Sign up with Email</Text>
              </TouchableOpacity>

              {/* Login Link */}
              <View style={styles.loginLinkContainer}>
                <Text style={styles.loginPromptText}>Already have an account? </Text>
                <TouchableOpacity onPress={() => handleNavigate('Login')}>
                  <Text style={styles.loginLinkText}>Log In</Text>
                </TouchableOpacity>
              </View>
              
            </View>
          )}
          
          <View style={styles.spacer} />
        </View>
        <StatusBar style="dark" />
      </SafeAreaView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  background: { flex: 1, width: '100%', height: '100%' },
  container: { flex: 1 },
  contentWrapper: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  spacer: { flex: 1 },
  
  loadingContainer: { alignItems: 'center', width: '90%', position: 'absolute', bottom: 60 },
  progressBarBackground: {
    width: '100%', height: 14, backgroundColor: 'rgba(255, 255, 255, 0.9)',
    borderRadius: 7, overflow: 'hidden', borderWidth: 2, borderColor: '#194A50',
  },
  progressBarFill: { height: '100%', backgroundColor: '#27B8A0', borderRadius: 5 },
  loadingText: {
    color: '#FFFFFF', marginBottom: 10, fontSize: 16, fontWeight: '800',
    textShadowColor: '#194A50', textShadowOffset: { width: 1, height: 1 }, textShadowRadius: 2,
  },

  authContainer: {
    width: '100%',
    alignItems: 'center',
    marginTop: 100, // Push below logo
  },
  button: {
    flexDirection: 'row',
    width: '100%',
    paddingVertical: 16,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.2,
    shadowRadius: 3,
    elevation: 4,
  },
  buttonIcon: {
    position: 'absolute',
    left: 24,
  },
  googleButton: { backgroundColor: '#FFFFFF' },
  googleButtonText: { color: '#000000', fontSize: 16, fontWeight: '700' },
  
  appleButton: { backgroundColor: '#000000' },
  appleButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  
  emailButton: { backgroundColor: '#27B8A0', borderWidth: 2, borderColor: '#194A50' },
  emailButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },

  dividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '80%',
    marginVertical: 10,
    marginBottom: 26,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#194A50',
    opacity: 0.5,
  },
  dividerText: {
    color: '#194A50',
    paddingHorizontal: 10,
    fontWeight: '800',
    fontSize: 12,
  },

  loginLinkContainer: {
    flexDirection: 'row',
    marginTop: 10,
  },
  loginPromptText: {
    color: '#E0E0E0',
    fontSize: 15,
    fontWeight: '600',
  },
  loginLinkText: {
    color: '#00FF41',
    fontSize: 15,
    fontWeight: '900',
    textDecorationLine: 'underline',
  }
});
