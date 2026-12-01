import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View, Image, SafeAreaView, TouchableOpacity, Dimensions, Platform, Modal, Alert, TextInput, ActivityIndicator, StatusBar as RNStatusBar, BackHandler, Animated, Easing, AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState, useEffect, useCallback } from 'react';
import { Ionicons, MaterialCommunityIcons, FontAwesome5 } from '@expo/vector-icons';
import { useUIFx } from '../hooks/useUIFx';
import { Audio, Video, ResizeMode } from 'expo-av';
import SoundManager from '../utils/SoundManager';
import { auth, db, storage } from '../config/firebase';
import { MONSTER_DB, MonsterDef } from '../config/monsters';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import authModule from '@react-native-firebase/auth';

const FACTIONS = [
  { id: 'red', name: 'Asphalt Avengers', color: '#FF3B30', icon: 'fire' },
  { id: 'blue', name: 'Concrete Crusaders', color: '#007AFF', icon: 'water' },
  { id: 'green', name: 'Eco Pavers', color: '#34C759', icon: 'leaf' },
];

export default function HomeScreen({ route, navigation }: any) {
  const { playClick, playType, playSuccess } = useUIFx();
  
  // State for player details
  const [playerName, setPlayerName] = useState((route.params || {}).playerName || '');
  const [playerCity, setPlayerCity] = useState((route.params || {}).playerCity || '');
  const [teamColor, setTeamColor] = useState((route.params || {}).teamColor || '#00FF41');
  const [teamName, setTeamName] = useState((route.params || {}).teamName || '');
  const [profilePic, setProfilePic] = useState<string | null>(null);
  
  // Game State
  const [cp, setCp] = useState<number>(0);
  const [chests, setChests] = useState<any[]>([null, null, null, null]);
  const [monsters, setMonsters] = useState<any>({});
  const [equippedMonster, setEquippedMonster] = useState<string>('bug_flyer');
  const [stats, setStats] = useState<{ chestsOpened: number }>({ chestsOpened: 0 });
  const [showMissions, setShowMissions] = useState(false);
  const [showAnnouncements, setShowAnnouncements] = useState(false);
  
  // Chest Animation State
  const [chestModalVisible, setChestModalVisible] = useState(false);
  const [activeChest, setActiveChest] = useState<any>(null);
  const [activeChestIndex, setActiveChestIndex] = useState<number>(-1);
  const [animationPhase, setAnimationPhase] = useState<'ready' | 'opening' | 'rewards'>('ready');
  const [earnedCp, setEarnedCp] = useState(0);
  const [earnedMonster, setEarnedMonster] = useState<any>(null);

  // Animated Values
  const chestScale = React.useRef(new Animated.Value(0)).current;
  const chestShake = React.useRef(new Animated.Value(0)).current;
  const flashOpacity = React.useRef(new Animated.Value(0)).current;
  const rewardsOpacity = React.useRef(new Animated.Value(0)).current;
  const cardRotate = React.useRef(new Animated.Value(0)).current;
  
  // Jump Animation State
  const [isJumping, setIsJumping] = useState(false);
  const jumpVideoRef = React.useRef<Video>(null);
  const idleVideoRef = React.useRef<Video>(null);

  // Fix for iOS/Android video decoder freezing in the background
  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextAppState => {
      if (nextAppState === 'active') {
        // App woke up! Force the videos to wake up and play
        setIsJumping(false);
        idleVideoRef.current?.playAsync();
      }
    });

    return () => {
      subscription.remove();
    };
  }, []);

  const [videoKey, setVideoKey] = useState(Date.now().toString());

  useFocusEffect(
    useCallback(() => {
      setVideoKey(Date.now().toString());
      setIsJumping(false);
      
      setTimeout(() => {
        idleVideoRef.current?.playAsync();
      }, 300);
    }, [])
  );

  const [isLoading, setIsLoading] = useState(!(route.params || {}).playerName);
  const [showSettings, setShowSettings] = useState(false);
  
  // Settings Sub-views
  const [settingsView, setSettingsView] = useState<'menu' | 'edit_details' | 'change_avatar'>('menu');
  const [editName, setEditName] = useState('');
  const [editCity, setEditCity] = useState('');
  const [editFaction, setEditFaction] = useState(FACTIONS[0]);
  const [isSaving, setIsSaving] = useState(false);
  const [sound, setSound] = useState<Audio.Sound>();

  // Home Screen Chill Music
  useEffect(() => {
    SoundManager.playBackgroundMusic();
  }, [isLoading]);

  useEffect(() => {
    let unsubscribe: () => void;
    
    const fetchUser = async () => {
      if (auth().currentUser) {
        try {
          // Setup real-time listener for user doc
          unsubscribe = db.collection('users').doc(auth().currentUser!.uid).onSnapshot((userDoc) => {
            if (userDoc.exists) {
              const data = userDoc.data() || {};
              setPlayerName(data.playerName || '');
              setPlayerCity(data.playerCity || '');
              setTeamColor(data.teamColor || '#00FF41');
              setTeamName(data.teamName || '');
              setCp(data.cp || 0);
              setMonsters(data.monsters || {});
              setEquippedMonster(data.equippedMonster && MONSTER_DB[data.equippedMonster] ? data.equippedMonster : 'bug_flyer');
              setStats(data.stats || { chestsOpened: 0 });
              if (data.chests) {
                // Ensure array has exactly 4 items
                const paddedChests = [...data.chests, null, null, null, null].slice(0, 4);
                setChests(paddedChests);
              }
              if (data.profilePic) setProfilePic(data.profilePic);
            }
            setIsLoading(false);
          }, (error) => {
            console.error("Error listening to user data:", error);
            setIsLoading(false);
          });
        } catch (error) {
          console.error("Error setting up listener:", error);
          setIsLoading(false);
        }
      } else {
        setIsLoading(false);
      }
    };
    fetchUser();
    
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const handleSettings = () => {
    playClick();
    setSettingsView('menu');
    setShowSettings(true);
  };

  const handleLogout = async () => {
    playClick();
    Alert.alert(
      "Log Out",
      "Are you sure you want to log out?",
      [
        { text: "Cancel", style: "cancel", onPress: () => playClick() },
        { 
          text: "Log Out", 
          style: "destructive",
          onPress: async () => {
            try {
              try {
                await GoogleSignin.revokeAccess();
                await GoogleSignin.signOut();
              } catch (e) {
                // Ignore if not signed in with Google
              }
              await auth().signOut();
              setShowSettings(false);
              navigation.reset({ index: 0, routes: [{ name: 'Welcome' }] });
            } catch (error: any) {
              Alert.alert("Error", error.message);
            }
          }
        }
      ]
    );
  };

  const handleOpenChest = (chest: any, index: number) => {
    playClick();
    setActiveChest(chest);
    setActiveChestIndex(index);
    setAnimationPhase('ready');
    setChestModalVisible(true);
    
    // Calculate Rewards based on severity score
    const score = chest.score || 50;
    const calculatedCp = Math.floor(score * 2.5); // Example math
    setEarnedCp(calculatedCp);
    
    // Pick a monster based on severity score!
    let rolledRarity: 'Common' | 'Rare' | 'Epic' | 'Legendary' = 'Common';
    const roll = Math.random() * 100;
    
    if (score < 40) {
      // Very low score: 90% Common, 10% Rare
      rolledRarity = roll < 90 ? 'Common' : 'Rare';
    } else if (score >= 40 && score <= 70) {
      // Medium score: 60% Common, 30% Rare, 10% Epic
      if (roll < 60) rolledRarity = 'Common';
      else if (roll < 90) rolledRarity = 'Rare';
      else rolledRarity = 'Epic';
    } else {
      // High score (> 70): 20% Common, 40% Rare, 30% Epic, 10% Legendary
      if (roll < 20) rolledRarity = 'Common';
      else if (roll < 60) rolledRarity = 'Rare';
      else if (roll < 90) rolledRarity = 'Epic';
      else rolledRarity = 'Legendary';
    }
    
    const possibleMonsters = Object.values(MONSTER_DB).filter(m => m.rarity === rolledRarity);
    // Fallback just in case
    const pool = possibleMonsters.length > 0 ? possibleMonsters : Object.values(MONSTER_DB);
    
    setEarnedMonster(pool[Math.floor(Math.random() * pool.length)]);
    
    // Phase 1: Drop in chest
    Animated.spring(chestScale, {
      toValue: 1,
      friction: 5,
      tension: 40,
      useNativeDriver: true
    }).start();
  };

  const startChestOpening = () => {
    if (animationPhase !== 'ready') return;
    setAnimationPhase('opening');
    playType(); // Play some sound
    
    // 1. Shake
    Animated.sequence([
      Animated.timing(chestShake, { toValue: 1, duration: 100, useNativeDriver: true }),
      Animated.timing(chestShake, { toValue: -1, duration: 100, useNativeDriver: true }),
      Animated.timing(chestShake, { toValue: 1, duration: 100, useNativeDriver: true }),
      Animated.timing(chestShake, { toValue: 0, duration: 100, useNativeDriver: true }),
      
      // 2. Burst
      Animated.parallel([
        Animated.timing(chestScale, { toValue: 1.5, duration: 200, useNativeDriver: true }),
        Animated.sequence([
          Animated.timing(flashOpacity, { toValue: 1, duration: 100, useNativeDriver: true }),
          Animated.timing(flashOpacity, { toValue: 0, duration: 300, useNativeDriver: true }),
        ])
      ])
    ]).start(() => {
      // 3. Hide chest, show rewards
      chestScale.setValue(0);
      setAnimationPhase('rewards');
      playSuccess();
      
      Animated.parallel([
        Animated.timing(rewardsOpacity, { toValue: 1, duration: 500, useNativeDriver: true }),
        Animated.spring(cardRotate, { toValue: 1, friction: 8, tension: 20, useNativeDriver: true })
      ]).start();
    });
  };

  const claimRewards = async () => {
    playClick();
    
    // Update Firestore
    try {
      if (auth().currentUser) {
        const userRef = db.collection('users').doc(auth().currentUser!.uid);
        
        // Remove chest from array
        const updatedChests = [...chests];
        updatedChests[activeChestIndex] = null;
        
        // Add monster to map
        const updatedMonsters = { ...monsters };
        if (earnedMonster) {
          updatedMonsters[earnedMonster.id] = (updatedMonsters[earnedMonster.id] || 0) + 1;
        }
        
        await userRef.update({
          chests: updatedChests,
          cp: cp + earnedCp,
          monsters: updatedMonsters,
          'stats.chestsOpened': stats.chestsOpened + 1
        });
      }
    } catch (e) {
      console.error(e);
    }
    
    // Cleanup State
    setChestModalVisible(false);
    setActiveChest(null);
    chestScale.setValue(0);
    rewardsOpacity.setValue(0);
    cardRotate.setValue(0);
  };

  const handleCopyDevToken = async () => {
    try {
      if (auth().currentUser) {
        const token = await auth().currentUser!.getIdToken(true);
        console.log("----- FIREBASE DEV TOKEN -----");
        console.log(token);
        console.log("------------------------------");
        await Clipboard.setStringAsync(token);
        Alert.alert("Dev Token Copied", "Token copied to clipboard and printed to console.");
      }
    } catch (e: any) {
      console.error("Token Error:", e);
      Alert.alert("Error", "Failed to get token.");
    }
  };

  const handleSaveDetails = async () => {
    if (!editName || !editCity || !auth().currentUser) return;
    setIsSaving(true);
    try {
      await db.collection('users').doc(auth().currentUser!.uid).update({
        playerName: editName,
        playerCity: editCity,
        teamColor: editFaction.color,
        teamName: editFaction.name
      });
      setPlayerName(editName);
      setPlayerCity(editCity);
      setTeamColor(editFaction.color);
      setTeamName(editFaction.name);
      setSettingsView('menu');
      playSuccess();
    } catch (e: any) {
      Alert.alert("Error", e.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleLinkGoogle = async () => {
    try {
      setIsSaving(true);
      await GoogleSignin.hasPlayServices();
      const userInfo = await GoogleSignin.signIn();
      const idToken = userInfo.data?.idToken;
      if (!idToken) throw new Error('No ID token found');
      
      const { accessToken } = await GoogleSignin.getTokens();
      const credential = authModule.GoogleAuthProvider.credential(idToken, accessToken);
      
      await auth().currentUser?.linkWithCredential(credential);
      Alert.alert('Success', 'Google Account linked successfully!');
    } catch (error: any) {
      console.error(error);
      try {
        await GoogleSignin.signOut();
      } catch(e) {}
      
      if (error.code !== 'SIGN_IN_CANCELLED') {
        Alert.alert('Error', error.message);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleCustomAvatar = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.2, // Low quality to keep base64 string small
        base64: true, // Request base64 string
      });

      if (!result.canceled && result.assets[0].base64 && auth().currentUser) {
        setIsSaving(true);
        const base64Image = `data:image/jpeg;base64,${result.assets[0].base64}`;
        
        await db.collection('users').doc(auth().currentUser!.uid).update({
          profilePic: base64Image
        });
        setProfilePic(base64Image);
        setSettingsView('menu');
        playSuccess();
      }
    } catch (e: any) {
      Alert.alert("Upload Error", "Failed to update custom avatar.");
      console.error(e);
    } finally {
      setIsSaving(false);
    }
  };

  const handlePredefinedAvatar = async (color: string) => {
    if (!auth().currentUser) return;
    setIsSaving(true);
    try {
      await db.collection('users').doc(auth().currentUser!.uid).update({
        profilePic: color // Using color as predefined avatar indicator
      });
      setProfilePic(color);
      setSettingsView('menu');
      playSuccess();
    } catch (e: any) {
      Alert.alert("Error", e.message);
    } finally {
      setIsSaving(false);
    }
  };

  // Handle Hardware Back Button
  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        Alert.alert('Exit PitStop Go', 'Are you sure you want to exit?', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Exit', style: 'destructive', onPress: () => {
              // Reset the navigation stack to the splash screen before exiting!
              // Reset the root stack navigator to the splash screen before exiting!
              navigation.getParent()?.reset({ index: 0, routes: [{ name: 'Welcome' }] });
              setTimeout(() => BackHandler.exitApp(), 100);
          }},
        ]);
        return true; // Prevent default behavior (which would exit immediately)
      };

      const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);

      return () => subscription.remove();
    }, [])
  );

  if (isLoading) {
    return (
      <View style={[styles.safeArea, { justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ color: '#27B8A0' }}>Loading Profile...</Text>
      </View>
    );
  }

  // Determine avatar source and background
  const hasCustomPic = profilePic && (profilePic.startsWith('http') || profilePic.startsWith('data:image'));
  const hasPredefinedPic = profilePic && profilePic.startsWith('#');
  
  return (
    <View style={{ flex: 1 }}>
      <LinearGradient 
        colors={['#000000', '#000000', '#000000']} 
        style={{ flex: 1 }}
      >
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="light" />
        <View style={styles.container}>
        
        {/* --- HEADER --- */}
        <View style={styles.headerRow}>
          {/* Profile Info */}
          <View style={[styles.profileSection, { flexShrink: 1 }]}>
            <View style={[styles.avatarContainer, { borderColor: teamColor, backgroundColor: hasPredefinedPic ? profilePic : '#112211' }]}>
              {hasCustomPic ? (
                <Image source={{ uri: profilePic }} style={styles.avatarImage} />
              ) : hasPredefinedPic ? (
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                   <MaterialCommunityIcons name="account" size={32} color="#FFF" />
                </View>
              ) : (
                <Image source={require('../../assets/icon.png')} style={styles.avatarImage} />
              )}
            </View>
            <View style={[styles.profileTextContainer, { flexShrink: 1 }]}>
              <Text style={styles.playerName} numberOfLines={1} ellipsizeMode="tail">{(playerName || '').toUpperCase()}</Text>
              <Text style={[styles.playerLevel, { color: teamColor }]} numberOfLines={1} ellipsizeMode="tail">{(playerCity || '').toUpperCase()}</Text>
            </View>
          </View>

          {/* City Points and Settings */}
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={styles.pointsPill}>
              <MaterialCommunityIcons name="cards-diamond" size={16} color={teamColor} />
              <View style={[styles.pointsTextContainer, { flexDirection: 'row', alignItems: 'center' }]}>
                <Text style={[styles.pointsLabel, { marginBottom: 0, marginRight: 6, fontSize: 14 }]}>CP</Text>
                <Text style={styles.pointsValue}>{cp}</Text>
              </View>
            </View>
            
            <TouchableOpacity onPress={handleSettings} style={{ marginLeft: 15, padding: 5 }}>
              <MaterialCommunityIcons name="cog" size={26} color="#888" />
            </TouchableOpacity>
          </View>
        </View>

        {/* --- TOP ACTIONS --- */}
        <View style={styles.actionsRow}>
          <TouchableOpacity style={styles.actionBox} onPress={() => { playClick(); setShowMissions(true); }}>
            <MaterialCommunityIcons name="clipboard-list-outline" size={24} color={teamColor} />
            <Text style={styles.actionText}>MISSIONS</Text>
          </TouchableOpacity>
          
          <TouchableOpacity style={styles.actionBox} onPress={() => { playClick(); setShowAnnouncements(true); }}>
            <MaterialCommunityIcons name="bullhorn-outline" size={24} color={teamColor} />
            <Text style={styles.actionText}>ANNOUNCEMENTS</Text>
          </TouchableOpacity>
        </View>

        {/* --- CENTERPIECE (Character & Monster) --- */}
        <TouchableOpacity 
          activeOpacity={1} 
          style={[styles.centerStage, { borderColor: teamColor }]}
          onPress={() => {
            if (!isJumping) {
              setIsJumping(true);
              jumpVideoRef.current?.setPositionAsync(0);
              jumpVideoRef.current?.playAsync();
              // Fallback just in case the Android event drops
              setTimeout(() => setIsJumping(false), 2500);
            }
          }}
        >
          {/* IDLE VIDEO */}
          <Video
            key={`idle-${videoKey}`}
            ref={idleVideoRef}
            source={require('../../assets/boyandmonstervid.mp4')}
            style={[styles.characterImage, { opacity: isJumping ? 0 : 1 }]}
            resizeMode={ResizeMode.CONTAIN}
            shouldPlay={!isJumping}
            isLooping
            isMuted
            onLoad={() => {
              if (!isJumping) idleVideoRef.current?.playAsync();
            }}
          />
          
          {/* JUMP VIDEO */}
          <Video
            key={`jump-${videoKey}`}
            ref={jumpVideoRef}
            source={require('../../assets/characterjump.mp4')}
            style={[styles.characterImage, { position: 'absolute', opacity: isJumping ? 1 : 0, transform: [{ scale: 1.07 }, { translateY: -36 }] }]}
            resizeMode={ResizeMode.CONTAIN}
            shouldPlay={false}
            isLooping={false}
            isMuted={false}
            onLoad={() => {
              if (isJumping) jumpVideoRef.current?.playAsync();
            }}
            onPlaybackStatusUpdate={(status) => {
              if (status.isLoaded && (status.didJustFinish || (status.durationMillis && status.positionMillis >= status.durationMillis - 100))) {
                setIsJumping(false);
              }
            }}
          />
        </TouchableOpacity>

        {/* --- CRATES GRID --- */}
        <View style={styles.cratesSection}>
          <View style={styles.cratesGrid}>
            {chests.map((chest, index) => (
              <TouchableOpacity 
                key={index} 
                style={[styles.crateSlot, chest && { borderStyle: 'solid', borderColor: teamColor, backgroundColor: '#112211' }]}
                disabled={!chest}
                onPress={() => handleOpenChest(chest, index)}
              >
                {chest ? (
                  <>
                    <MaterialCommunityIcons name="treasure-chest" size={32} color={teamColor} />
                    <Text style={{color: teamColor, fontSize: 8, fontWeight: '900', marginTop: 5}}>{chest.size || 'REWARD'}</Text>
                  </>
                ) : (
                  <Text style={styles.crateEmptyText}>Empty Slot</Text>
                )}
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* --- BOTTOM NAVIGATION HAS BEEN MOVED TO A GLOBAL TAB BAR --- */}

        {/* --- SETTINGS MODAL --- */}
        <Modal
          visible={showSettings}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setShowSettings(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              
              <View style={styles.modalHeader}>
                {settingsView !== 'menu' && !isSaving ? (
                  <TouchableOpacity onPress={() => { playClick(); setSettingsView('menu'); }}>
                     <Ionicons name="arrow-back" size={28} color="#888" />
                  </TouchableOpacity>
                ) : <View style={{width: 28}} />}
                
                <Text style={styles.modalTitle}>
                  {settingsView === 'menu' ? 'SETTINGS' : settingsView === 'edit_details' ? 'EDIT DETAILS' : 'AVATAR'}
                </Text>
                
                <TouchableOpacity onPress={() => { playClick(); setShowSettings(false); }} disabled={isSaving}>
                  <Ionicons name="close-circle" size={28} color={isSaving ? "#444" : "#888"} />
                </TouchableOpacity>
              </View>

              {isSaving ? (
                <View style={{ padding: 40, alignItems: 'center' }}>
                  <ActivityIndicator size="large" color={teamColor} />
                  <Text style={{ color: '#FFF', marginTop: 15 }}>Saving changes...</Text>
                </View>
              ) : settingsView === 'menu' ? (
                <>
                  <TouchableOpacity style={styles.modalMenuItem} onPress={() => {
                    playClick();
                    setEditName(playerName);
                    setEditCity(playerCity);
                    const currentFaction = FACTIONS.find(f => f.color === teamColor) || FACTIONS[0];
                    setEditFaction(currentFaction);
                    setSettingsView('edit_details');
                  }}>
                    <MaterialCommunityIcons name="account-edit" size={22} color={teamColor} />
                    <Text style={styles.modalMenuItemText}>Edit Player Details</Text>
                  </TouchableOpacity>

                  <TouchableOpacity style={styles.modalMenuItem} onPress={() => {
                    playClick();
                    setSettingsView('change_avatar');
                  }}>
                    <MaterialCommunityIcons name="camera-image" size={22} color={teamColor} />
                    <Text style={styles.modalMenuItemText}>Change Profile Picture</Text>
                  </TouchableOpacity>

                  <View style={styles.modalDivider} />

                  <TouchableOpacity style={styles.modalMenuItem} onPress={handleCopyDevToken}>
                    <MaterialCommunityIcons name="developer-board" size={22} color="#00FF41" />
                    <Text style={[styles.modalMenuItemText, { color: '#00FF41' }]}>Copy Dev Token</Text>
                  </TouchableOpacity>

                  <View style={styles.modalDivider} />

                  <TouchableOpacity style={styles.modalMenuItem} onPress={handleLogout}>
                    <MaterialCommunityIcons name="logout-variant" size={22} color="#FF3B30" />
                    <Text style={[styles.modalMenuItemText, { color: '#FF3B30' }]}>Log Out</Text>
                  </TouchableOpacity>
                </>
              ) : settingsView === 'edit_details' ? (
                <View>
                  <Text style={styles.inputLabel}>Trainer Name</Text>
                  <TextInput 
                    style={styles.modalInput}
                    value={editName}
                    onChangeText={setEditName}
                    placeholderTextColor="#555"
                    maxLength={15}
                  />
                  <Text style={styles.inputLabel}>City</Text>
                  <TextInput 
                    style={styles.modalInput}
                    value={editCity}
                    onChangeText={setEditCity}
                    placeholderTextColor="#555"
                    maxLength={20}
                  />

                  <Text style={styles.inputLabel}>Select Faction</Text>
                  <View style={{flexDirection: 'row', justifyContent: 'space-between', marginBottom: 15}}>
                    {FACTIONS.map(f => (
                      <TouchableOpacity 
                        key={f.id}
                        style={[
                          {flex: 1, padding: 10, alignItems: 'center', borderWidth: 2, borderColor: '#EEE', borderRadius: 10, marginHorizontal: 5},
                          editFaction.id === f.id && {borderColor: f.color, backgroundColor: f.color + '20'}
                        ]}
                        onPress={() => { playClick(); setEditFaction(f); }}
                      >
                        <MaterialCommunityIcons name={f.icon as any} size={24} color={editFaction.id === f.id ? f.color : '#888'} />
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={styles.inputLabel}>Account Info</Text>
                  <View style={{backgroundColor: '#EEE', borderRadius: 10, padding: 10, marginBottom: 15}}>
                    <Text style={{color: '#555', fontSize: 12, fontWeight: '700'}}>Phone: {auth().currentUser?.phoneNumber || 'None'}</Text>
                    <Text style={{color: '#555', fontSize: 12, marginTop: 5, fontWeight: '700'}}>Email: {auth().currentUser?.email || 'None'}</Text>
                    {!auth().currentUser?.email && (
                      <TouchableOpacity onPress={handleLinkGoogle} style={{marginTop: 10, padding: 10, backgroundColor: '#DB4437', borderRadius: 8, alignItems: 'center', flexDirection: 'row', justifyContent: 'center'}}>
                        <Ionicons name="logo-google" size={16} color="#FFF" style={{marginRight: 8}} />
                        <Text style={{color: '#FFF', fontWeight: 'bold'}}>Link Google Account</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  <TouchableOpacity style={[styles.saveButton, { backgroundColor: editFaction.color }]} onPress={handleSaveDetails}>
                    <Text style={styles.saveButtonText}>SAVE DETAILS</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.avatarGrid}>
                  <Text style={styles.avatarSubtitle}>Select a Badge Color</Text>
                  <View style={styles.avatarRow}>
                    <TouchableOpacity style={[styles.avatarOption, { backgroundColor: '#FF3B30' }]} onPress={() => handlePredefinedAvatar('#FF3B30')} />
                    <TouchableOpacity style={[styles.avatarOption, { backgroundColor: '#007AFF' }]} onPress={() => handlePredefinedAvatar('#007AFF')} />
                    <TouchableOpacity style={[styles.avatarOption, { backgroundColor: '#34C759' }]} onPress={() => handlePredefinedAvatar('#34C759')} />
                    <TouchableOpacity style={[styles.avatarOption, { backgroundColor: '#FF9500' }]} onPress={() => handlePredefinedAvatar('#FF9500')} />
                  </View>

                  <View style={styles.modalDivider} />
                  
                  <TouchableOpacity style={[styles.saveButton, { backgroundColor: '#444' }]} onPress={handleCustomAvatar}>
                    <MaterialCommunityIcons name="image-plus" size={20} color="#FFF" style={{marginRight: 10}} />
                    <Text style={styles.saveButtonText}>UPLOAD FROM CAMERA ROLL</Text>
                  </TouchableOpacity>
                </View>
              )}

            </View>
          </View>
        </Modal>

        {/* --- MISSIONS MODAL --- */}
        <Modal
          visible={showMissions}
          transparent={true}
          animationType="slide"
          onRequestClose={() => setShowMissions(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View style={{width: 28}} />
                <Text style={styles.modalTitle}>MISSIONS</Text>
                <TouchableOpacity onPress={() => { playClick(); setShowMissions(false); }}>
                  <Ionicons name="close-circle" size={28} color="#888" />
                </TouchableOpacity>
              </View>

              <View style={{ paddingVertical: 10 }}>
                <View style={styles.missionItem}>
                  <MaterialCommunityIcons name="treasure-chest" size={24} color="#00FF41" />
                  <View style={{ marginLeft: 15, flex: 1 }}>
                    <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 16 }}>Chest Hunter</Text>
                    <Text style={{ color: '#888', fontSize: 12, marginTop: 2 }}>Open 10 Chests</Text>
                  </View>
                  <Text style={{ color: '#00FF41', fontWeight: '900' }}>{Math.min(stats.chestsOpened, 10)}/10</Text>
                </View>

                <View style={styles.missionItem}>
                  <MaterialCommunityIcons name="cards-diamond" size={24} color="#FFD700" />
                  <View style={{ marginLeft: 15, flex: 1 }}>
                    <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 16 }}>City Savior</Text>
                    <Text style={{ color: '#888', fontSize: 12, marginTop: 2 }}>Collect a total of 1000 CP</Text>
                  </View>
                  <Text style={{ color: '#FFD700', fontWeight: '900' }}>{Math.min(cp, 1000)}/1000</Text>
                </View>
              </View>
            </View>
          </View>
        </Modal>

        {/* --- ANNOUNCEMENTS MODAL --- */}
        <Modal
          visible={showAnnouncements}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setShowAnnouncements(false)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View style={{width: 28}} />
                <Text style={styles.modalTitle}>ANNOUNCEMENTS</Text>
                <TouchableOpacity onPress={() => { playClick(); setShowAnnouncements(false); }}>
                  <Ionicons name="close-circle" size={28} color="#888" />
                </TouchableOpacity>
              </View>

              <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                <MaterialCommunityIcons name="bell-sleep-outline" size={60} color="#444" />
                <Text style={{ color: '#FFF', fontWeight: '800', fontSize: 16, marginTop: 20 }}>No Announcements Yet</Text>
                <Text style={{ color: '#888', fontSize: 14, marginTop: 10, textAlign: 'center' }}>Keep fixing those potholes.{'\n'}Happy gaming!</Text>
              </View>
            </View>
          </View>
        </Modal>

        {/* --- CHEST REVEAL MODAL --- */}
        <Modal
          visible={chestModalVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setChestModalVisible(false)}
        >
          <View style={styles.chestModalOverlay}>
            
            {/* The Chest */}
            {animationPhase === 'ready' || animationPhase === 'opening' ? (
              <Animated.View style={[
                styles.chestContainer,
                { 
                  transform: [
                    { scale: chestScale },
                    { 
                      rotate: chestShake.interpolate({
                        inputRange: [-1, 1],
                        outputRange: ['-10deg', '10deg']
                      })
                    }
                  ] 
                }
              ]}>
                <TouchableOpacity activeOpacity={1} onPress={startChestOpening}>
                  <MaterialCommunityIcons name="treasure-chest" size={150} color={teamColor} />
                  {animationPhase === 'ready' && (
                    <Text style={styles.tapToOpenText}>TAP TO OPEN</Text>
                  )}
                </TouchableOpacity>
              </Animated.View>
            ) : null}

            {/* Flash Effect */}
            <Animated.View pointerEvents="none" style={[styles.flashOverlay, { opacity: flashOpacity }]} />

            {/* Rewards Phase */}
            {animationPhase === 'rewards' && (
              <Animated.View style={[styles.rewardsContainer, { opacity: rewardsOpacity }]}>
                <Text style={styles.rewardsTitle}>REWARDS UNLOCKED!</Text>
                
                <View style={styles.cpRewardCard}>
                  <MaterialCommunityIcons name="cards-diamond" size={40} color={teamColor} />
                  <Text style={styles.cpRewardText}>+{earnedCp} CP</Text>
                </View>

                {earnedMonster && (
                  <Animated.View style={[
                    styles.monsterCard,
                    { 
                      borderColor: earnedMonster.color,
                      transform: [
                        { scale: cardRotate },
                        { 
                          rotateY: cardRotate.interpolate({
                            inputRange: [0, 1],
                            outputRange: ['180deg', '0deg']
                          })
                        }
                      ] 
                    }
                  ]}>
                    <Image source={earnedMonster.image} style={{ width: 100, height: 100 }} resizeMode="contain" />
                    <Text style={[styles.monsterName, { color: earnedMonster.color }]}>{earnedMonster.name}</Text>
                    <Text style={styles.monsterSub}>NEW MONSTER!</Text>
                  </Animated.View>
                )}

                <TouchableOpacity style={[styles.claimButton, { backgroundColor: teamColor }]} onPress={claimRewards}>
                  <Text style={styles.claimButtonText}>CONTINUE</Text>
                </TouchableOpacity>
              </Animated.View>
            )}
          </View>
        </Modal>

      </View>
      </SafeAreaView>
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  container: {
    flex: 1,
    justifyContent: 'space-between',
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight || 40) + 10 : 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  profileSection: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatarContainer: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    overflow: 'hidden',
  },
  avatarImage: {
    width: '100%',
    height: '100%',
    opacity: 0.8,
  },
  profileTextContainer: {
    marginLeft: 12,
  },
  playerName: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 1,
  },
  playerLevel: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 2,
  },
  pointsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111A11',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: '#1A2A1A',
  },
  pointsTextContainer: {
    marginLeft: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pointsLabel: {
    color: '#888',
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 2,
  },
  pointsValue: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '900',
    textAlign: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginBottom: 10,
    zIndex: 10,
  },
  actionBox: {
    flex: 1,
    backgroundColor: '#0F140F',
    borderWidth: 1,
    borderColor: '#1A2A1A',
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 5,
  },
  actionText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 2,
    marginTop: 4,
  },
  centerStage: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
    marginBottom: 20,
    height: 430,
    marginHorizontal: 15,
    zIndex: 1,
  },
  characterImage: {
    width: '100%',
    height: '100%',
    zIndex: 10,
  },
  // --- CRATES GRID ---
  cratesSection: {
    paddingHorizontal: 15,
    marginBottom: 15,
  },
  cratesGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  crateSlot: {
    width: (Dimensions.get('window').width - 30 - 30) / 4, // 30 horizontal padding, 30 total gap space
    aspectRatio: 1, // Make it a square
    backgroundColor: '#0F140F',
    borderWidth: 2,
    borderColor: '#1A2A1A',
    borderStyle: 'dashed',
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  crateEmptyText: {
    color: '#444',
    fontSize: 10,
    fontWeight: '800',
    textAlign: 'center',
    paddingHorizontal: 2,
  },
  // --- SETTINGS MODAL ---
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '90%',
    backgroundColor: '#111A11',
    borderRadius: 20,
    padding: 20,
    borderWidth: 2,
    borderColor: '#1A2A1A',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 10,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  modalTitle: {
    color: '#FFF',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 2,
  },
  modalMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
  },
  modalMenuItemText: {
    color: '#DDD',
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 15,
  },
  modalDivider: {
    height: 1,
    backgroundColor: '#1A2A1A',
    marginVertical: 10,
  },
  inputLabel: {
    color: '#888',
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 5,
  },
  modalInput: {
    backgroundColor: '#0A0F0A',
    color: '#FFF',
    borderWidth: 1,
    borderColor: '#1A2A1A',
    borderRadius: 10,
    padding: 12,
    marginBottom: 15,
    fontSize: 16,
    fontWeight: '600'
  },
  saveButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 15,
    borderRadius: 10,
    marginTop: 10,
  },
  saveButtonText: {
    color: '#FFF',
    fontWeight: '900',
    fontSize: 14,
    letterSpacing: 1,
  },
  avatarGrid: {
    alignItems: 'center',
  },
  avatarSubtitle: {
    color: '#888',
    marginBottom: 15,
    fontWeight: '700'
  },
  avatarRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '100%',
    marginBottom: 15,
  },
  avatarOption: {
    width: 50,
    height: 50,
    borderRadius: 25,
    borderWidth: 2,
    borderColor: '#FFF',
  },
  missionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0F140F',
    padding: 15,
    borderRadius: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#1A2A1A',
  },
  // --- CHEST MODAL STYLES ---
  chestModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.9)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  chestContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tapToOpenText: {
    color: '#FFF',
    fontSize: 20,
    fontWeight: '900',
    marginTop: 20,
    letterSpacing: 2,
    textAlign: 'center',
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: {width: 0, height: 2},
    textShadowRadius: 4,
  },
  flashOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#FFF',
  },
  rewardsContainer: {
    alignItems: 'center',
    width: '100%',
    paddingHorizontal: 20,
  },
  rewardsTitle: {
    color: '#FFF',
    fontSize: 28,
    fontWeight: '900',
    marginBottom: 40,
    letterSpacing: 2,
    textAlign: 'center',
  },
  cpRewardCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#111A11',
    paddingVertical: 15,
    paddingHorizontal: 30,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: '#1A2A1A',
    marginBottom: 30,
  },
  cpRewardText: {
    color: '#FFF',
    fontSize: 24,
    fontWeight: '900',
    marginLeft: 15,
  },
  monsterCard: {
    width: 200,
    height: 280,
    backgroundColor: '#0A0F0A',
    borderRadius: 20,
    borderWidth: 3,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 40,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.8,
    shadowRadius: 10,
    elevation: 10,
  },
  monsterName: {
    fontSize: 24,
    fontWeight: '900',
    marginTop: 20,
    letterSpacing: 1,
  },
  monsterSub: {
    color: '#888',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 5,
    letterSpacing: 2,
  },
  claimButton: {
    paddingVertical: 18,
    paddingHorizontal: 50,
    borderRadius: 30,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 5,
    elevation: 6,
  },
  claimButtonText: {
    color: '#000',
    fontSize: 18,
    fontWeight: '900',
    letterSpacing: 2,
  }
});
