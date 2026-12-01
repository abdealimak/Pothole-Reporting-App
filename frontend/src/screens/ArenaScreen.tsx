import { StyleSheet, Text, View, SafeAreaView, TouchableOpacity, BackHandler } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useCallback } from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useUIFx } from '../hooks/useUIFx';
import { useNavigation, useFocusEffect } from '@react-navigation/native';

export default function ArenaScreen() {
  const { playClick } = useUIFx();
  const navigation = useNavigation();

  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        navigation.jumpTo('HomeTab');
        return true;
      };

      const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => subscription.remove();
    }, [navigation])
  );
  
  return (
    <View style={{flex:1, backgroundColor: '#000'}}>
      <LinearGradient colors={['#3A0F0A', '#000000']} style={StyleSheet.absoluteFillObject} />
      <SafeAreaView style={styles.safeArea}>
        
        <View style={styles.container}>
          <MaterialCommunityIcons name="sword-cross" size={100} color="#888" />
          <Text style={styles.title}>THE ARENA</Text>
          <Text style={styles.subtitle}>Currently Under Construction</Text>
          
          <View style={styles.messageBox}>
            <Text style={styles.messageText}>
              The combat zone is being prepared. Soon you will be able to pit your strongest asphalt monsters against other players!
            </Text>
          </View>
        </View>

      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 30,
  },
  title: {
    color: '#FFF',
    fontSize: 28,
    fontWeight: '900',
    letterSpacing: 4,
    marginTop: 20,
  },
  subtitle: {
    color: '#FF003C',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginTop: 10,
    marginBottom: 30,
  },
  messageBox: {
    backgroundColor: '#1A0A0A',
    padding: 20,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#2A1A1A',
  },
  messageText: {
    color: '#CCC',
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  }
});
