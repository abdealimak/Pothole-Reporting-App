import React, { useEffect, useState } from 'react';
import { View, TouchableOpacity, Text, StyleSheet } from 'react-native';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { useUIFx } from '../hooks/useUIFx';
import { auth, db } from '../config/firebase';

export default function BottomNav({ state, descriptors, navigation }: any) {
  const { playClick, playSuccess } = useUIFx();
  const [teamColor, setTeamColor] = useState('#00FF41');

  useEffect(() => {
    // Fetch team color once to highlight the active tab
    const fetchColor = async () => {
      if (auth().currentUser) {
        const userDoc = await db.collection('users').doc(auth().currentUser!.uid).get();
        if (userDoc.exists) {
          setTeamColor(userDoc.data()?.teamColor || '#00FF41');
        }
      }
    };
    fetchColor();
  }, []);

  const routesMap = [
    { name: 'ShopTab', icon: 'storefront-outline', label: 'SHOP', type: 'material' },
    { name: 'DexTab', icon: 'book-open-outline', label: 'DEX', type: 'material' },
    { name: 'HomeTab', icon: 'person', label: 'PROFILE', type: 'ionicon' },
    { name: 'ScanTab', icon: 'qrcode-scan', label: 'SCAN', type: 'material' },
    { name: 'ArenaTab', icon: 'sword-cross', label: 'ARENA', type: 'material' },
  ];

  return (
    <View style={styles.bottomNav}>
      {routesMap.map((routeInfo, index) => {
        // Find the index of this route in the actual navigator state
        const routeIndex = state.routes.findIndex((r: any) => r.name === routeInfo.name);
        const isFocused = state.index === routeIndex;

        const onPress = () => {
          if (!isFocused && routeIndex !== -1) {
            playClick();
            navigation.navigate(routeInfo.name);
          } else if (isFocused) {
            playSuccess();
          }
        };

        return (
          <TouchableOpacity 
            key={routeInfo.name}
            style={[styles.navItem, isFocused && styles.navItemActive]} 
            onPress={onPress}
            activeOpacity={0.7}
          >
            {isFocused && (
              <View style={[styles.activeTopBorder, { backgroundColor: teamColor, shadowColor: teamColor }]} />
            )}
            
            {routeInfo.type === 'material' ? (
              <MaterialCommunityIcons 
                name={routeInfo.icon as any} 
                size={24} 
                color={isFocused ? teamColor : '#888'} 
              />
            ) : (
              <Ionicons 
                name={routeInfo.icon as any} 
                size={24} 
                color={isFocused ? teamColor : '#888'} 
              />
            )}
            
            <Text style={[styles.navText, isFocused ? { color: teamColor } : { color: '#888' }]}>
              {routeInfo.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bottomNav: {
    flexDirection: 'row',
    height: 80,
    backgroundColor: '#0F140F',
    borderTopWidth: 1,
    borderTopColor: '#1A2A1A',
    paddingBottom: 20, // safe area padding
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 10,
    position: 'relative',
  },
  navItemActive: {
    backgroundColor: '#152015',
  },
  navText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
    marginTop: 4,
  },
  activeTopBorder: {
    position: 'absolute',
    top: -1,
    width: '60%',
    height: 3,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.8,
    shadowRadius: 5,
    elevation: 5,
  }
});
