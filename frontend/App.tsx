import { useState, useEffect } from 'react';
import { View, ActivityIndicator, AppState } from 'react-native';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs';
import { FirebaseAuthTypes } from '@react-native-firebase/auth';
import { auth, db } from './src/config/firebase';

import WelcomeScreen from './src/screens/WelcomeScreen';
import SignupScreen from './src/screens/SignupScreen';
import LoginScreen from './src/screens/LoginScreen';
import PlayerDetailsScreen from './src/screens/PlayerDetailsScreen';
import HomeScreen from './src/screens/HomeScreen';
import ScanScreen from './src/screens/ScanScreen';
import DexScreen from './src/screens/DexScreen';
import ShopScreen from './src/screens/ShopScreen';
import ArenaScreen from './src/screens/ArenaScreen';
import BottomNav from './src/components/BottomNav';

// Global flag to track if the user explicitly exited
(global as any).hasExited = false;

const Stack = createNativeStackNavigator();
const Tab = createMaterialTopTabNavigator();
export const navigationRef = createNavigationContainerRef();

function MainSwiper() {
  return (
    <Tab.Navigator
      initialRouteName="HomeTab"
      tabBarPosition="bottom"
      tabBar={props => <BottomNav {...props} />}
      screenOptions={{
        swipeEnabled: true,
      }}
    >
      <Tab.Screen name="ShopTab" component={ShopScreen} />
      <Tab.Screen name="DexTab" component={DexScreen} />
      <Tab.Screen name="HomeTab" component={HomeScreen} />
      <Tab.Screen name="ScanTab" component={ScanScreen} />
      <Tab.Screen name="ArenaTab" component={ArenaScreen} />
    </Tab.Navigator>
  );
}

export default function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [initialRoute, setInitialRoute] = useState('Welcome');

  useEffect(() => {
    setIsLoading(false);
    
    // Listen for app state changes (background/foreground)
    const subscription = AppState.addEventListener('change', nextAppState => {
      if (nextAppState === 'active' && (global as any).hasExited) {
        (global as any).hasExited = false; // Reset the flag
        // App has come to the foreground after an explicit exit! Force a reboot.
        if (navigationRef.isReady()) {
          navigationRef.resetRoot({
            index: 0,
            routes: [{ name: 'Welcome' }],
          });
        }
      }
    });

    return () => {
      subscription.remove();
    };
  }, []);

  if (isLoading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#E6F4FE' }}>
        <ActivityIndicator size="large" color="#27B8A0" />
      </View>
    );
  }

  return (
    <NavigationContainer ref={navigationRef}>
      <Stack.Navigator 
        initialRouteName={initialRoute}
        screenOptions={{
          headerShown: false,
          animation: 'fade', // Smooth transitions between screens
        }}
      >
        <Stack.Screen name="Welcome" component={WelcomeScreen} />
        <Stack.Screen name="Signup" component={SignupScreen} />
        <Stack.Screen name="Login" component={LoginScreen} />
        <Stack.Screen name="PlayerDetails" component={PlayerDetailsScreen} />
        <Stack.Screen name="Home" component={MainSwiper} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}
