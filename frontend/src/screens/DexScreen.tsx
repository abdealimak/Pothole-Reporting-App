import { StatusBar } from 'expo-status-bar';
import { StyleSheet, Text, View, SafeAreaView, TouchableOpacity, ScrollView, Modal, Alert, Animated, Platform, StatusBar as RNStatusBar, BackHandler, Image, LayoutAnimation, UIManager } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { auth, db } from '../config/firebase';
import { useUIFx } from '../hooks/useUIFx';
import { useTeamColor } from '../hooks/useTeamColor';

import { MONSTER_DB, MonsterDef } from '../config/monsters';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const DISMANTLE_VALUES = {
  'Common': 10,
  'Rare': 50,
  'Epic': 200,
  'Legendary': 1000
};

export default function DexScreen() {
  const { playClick, playType, playSuccess } = useUIFx();
  const teamColor = useTeamColor();
  const navigation = useNavigation<any>();
  
  const [userMonsters, setUserMonsters] = useState<Record<string, number>>({});
  const [equippedMonster, setEquippedMonster] = useState<string>('bug_flyer');
  const [cp, setCp] = useState<number>(0);
  
  const [selectedMonster, setSelectedMonster] = useState<any>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const modalScale = useRef(new Animated.Value(0)).current;
  
  const [expandedCategories, setExpandedCategories] = useState<Record<string, boolean>>({
    'Common': true,
    'Rare': true,
    'Epic': true,
    'Legendary': true,
  });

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

  useEffect(() => {
    let unsubscribe: () => void;
    
    if (auth().currentUser) {
      unsubscribe = db.collection('users').doc(auth().currentUser!.uid).onSnapshot((docSnap) => {
        if (docSnap.exists) {
          const data = docSnap.data() || {};
          setUserMonsters(data.monsters || {});
          setEquippedMonster(data.equippedMonster && MONSTER_DB[data.equippedMonster] ? data.equippedMonster : 'bug_flyer');
          setCp(data.cp || 0);
        }
      });
    }
    
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const handleMonsterClick = (monster: MonsterDef, isUnlocked: boolean) => {
    playClick();
    setSelectedMonster({ monster, isUnlocked });
    setModalVisible(true);
    
    // Scale animation
    modalScale.setValue(0.5);
    Animated.spring(modalScale, {
      toValue: 1,
      friction: 6,
      tension: 50,
      useNativeDriver: true
    }).start();
  };

  const handleEquip = async () => {
    if (!selectedMonster || !selectedMonster.isUnlocked) return;
    playClick();
    
    if (auth().currentUser) {
      try {
        const userRef = db.collection('users').doc(auth().currentUser!.uid);
        await userRef.update({
          equippedMonster: selectedMonster.monster.id
        });
        Alert.alert("Equipped!", `${selectedMonster.monster.name} is now your buddy!`);
      } catch (e) {
        console.error(e);
      }
    }
  };

  const toggleCategory = (rarity: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedCategories(prev => ({ ...prev, [rarity]: !prev[rarity] }));
  };

  const renderRaritySection = (rarity: 'Common' | 'Rare' | 'Epic' | 'Legendary', color: string) => {
    const monstersInRarity = Object.values(MONSTER_DB).filter(m => m.rarity === rarity).sort((a, b) => a.release_order - b.release_order);
    
    let unlockedCount = 0;
    const totalCount = monstersInRarity.length;
    
    const cardRenders = monstersInRarity.map((monster) => {
      const defaultUnlocked = ['bug_flyer', 'purple_blob', 'mech_octopus', 'magma_golem'].includes(monster.id);
      const count = userMonsters[monster.id] !== undefined ? userMonsters[monster.id] : (defaultUnlocked ? 1 : 0);
      const isUnlocked = count > 0;
      if (isUnlocked) unlockedCount++;
      const isEquipped = equippedMonster === monster.id;
      
      return (
          <TouchableOpacity 
            activeOpacity={0.8}
            key={monster.id} 
            style={[
              styles.cardContainer,
              isUnlocked ? { borderColor: monster.color, shadowColor: monster.color, shadowOpacity: 0.6, shadowRadius: 8, elevation: 10 } : styles.lockedCardContainer,
              isEquipped && { transform: [{ scale: 1.05 }], borderColor: '#00FFFF', borderWidth: 3, shadowColor: '#00FFFF', shadowOpacity: 1, shadowRadius: 15, elevation: 15 }
            ]}
            onPress={() => handleMonsterClick(monster, isUnlocked)}
          >
            {isUnlocked ? (
              <>
                <Image 
                  source={monster.image} 
                  style={styles.cardImage} 
                  resizeMode="cover" 
                />
                
                {/* Rarity Badge Overlay */}
                <View style={[styles.rarityBadge, { backgroundColor: color }]}>
                  <Text style={styles.rarityBadgeText}>{rarity.charAt(0)}</Text>
                </View>

                {/* Name Banner Overlay */}
                <View style={styles.cardBanner}>
                  <Text style={styles.cardBannerText} numberOfLines={1}>
                    {monster.name.toUpperCase()}
                  </Text>
                </View>

                {/* Equipped Checkmark */}
                {isEquipped && (
                  <View style={styles.equippedBadge}>
                    <MaterialCommunityIcons name="check-circle" size={16} color="#00FFFF" />
                  </View>
                )}
              </>
            ) : (
              <>
                {monster.image ? (
                  <Image 
                    source={monster.image} 
                    style={[styles.cardImage, { tintColor: '#222', opacity: 0.8 }]} 
                    resizeMode="cover" 
                  />
                ) : (
                  <View style={styles.lockedIconWrapper} />
                )}
                
                <View style={styles.lockedOverlay}>
                  <MaterialCommunityIcons name="lock" size={32} color="#555" />
                  <Text style={styles.lockedText}>????</Text>
                </View>
              </>
            )}
          </TouchableOpacity>
      );
    });

    const isExpanded = expandedCategories[rarity];

    return (
      <View style={styles.sectionContainer} key={rarity}>
        <TouchableOpacity style={styles.sectionHeader} onPress={() => toggleCategory(rarity)} activeOpacity={0.7}>
          <Text style={[styles.sectionTitle, { color }]}>{rarity} ({unlockedCount}/{totalCount})</Text>
          <View style={[styles.sectionLine, { backgroundColor: color }]} />
          <Ionicons name={isExpanded ? "chevron-up" : "chevron-down"} size={20} color={color} style={{marginLeft: 10}} />
        </TouchableOpacity>
        
        {isExpanded && (
          <View style={styles.grid}>
            {cardRenders}
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={{flex:1, backgroundColor: '#000'}}>
      <LinearGradient colors={['#0A0F0A', '#000000']} style={StyleSheet.absoluteFillObject} />
      <SafeAreaView style={styles.safeArea}>
        
        {/* HEADER */}
        <View style={styles.header}>
          <Text style={[styles.headerTitle, { color: teamColor }]}>MONSTER DEX</Text>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent}>
          {renderRaritySection('Common', '#32CD32')}
          {renderRaritySection('Rare', '#FFD700')}
          {renderRaritySection('Epic', '#D900FF')}
          {renderRaritySection('Legendary', '#FF3B30')}
        </ScrollView>

        {/* LORE MODAL */}
        <Modal
          visible={modalVisible}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setModalVisible(false)}
        >
          <View style={styles.modalOverlay}>
            {selectedMonster && (
              <Animated.View style={[
                styles.modalContent,
                { borderColor: selectedMonster.isUnlocked ? selectedMonster.monster.color : '#333' },
                { transform: [{ scale: modalScale }] }
              ]}>
                
                <TouchableOpacity style={styles.closeBtn} onPress={() => { playType(); setModalVisible(false); }}>
                  <Ionicons name="close" size={28} color="#FFF" />
                </TouchableOpacity>

                {selectedMonster.isUnlocked ? (
                  // UNLOCKED VIEW - SPLIT LAYOUT
                  <View style={styles.modalSplit}>
                    {/* LEFT SIDE: Image */}
                    <View style={styles.modalLeft}>
                      <Image 
                        source={selectedMonster.monster.image} 
                        style={styles.modalLargeImage} 
                        resizeMode="contain" 
                      />
                    </View>
                    
                    {/* RIGHT SIDE: Details */}
                    <ScrollView style={styles.modalRight} contentContainerStyle={styles.modalRightContent} showsVerticalScrollIndicator={false}>
                      <Text style={[styles.modalMonsterName, { color: selectedMonster.monster.color }]}>{selectedMonster.monster.name.toUpperCase()}</Text>
                      
                      <View style={styles.typeBadge}>
                        <Text style={styles.typeText}>{selectedMonster.monster.type}</Text>
                      </View>
                      
                      <Text style={styles.loreText}>{selectedMonster.monster.lore}</Text>
                      
                      <View style={styles.statsContainer}>
                        <View style={styles.statRow}>
                          <Text style={styles.statLabel}>ATK</Text>
                          <View style={styles.statBarBg}><View style={[styles.statBarFill, { width: `${(selectedMonster.monster.attack / 150) * 100}%`, backgroundColor: '#FF4500' }]} /></View>
                        </View>
                        <View style={styles.statRow}>
                          <Text style={styles.statLabel}>DEF</Text>
                          <View style={styles.statBarBg}><View style={[styles.statBarFill, { width: `${(selectedMonster.monster.defense / 150) * 100}%`, backgroundColor: '#007AFF' }]} /></View>
                        </View>
                        <View style={styles.statRow}>
                          <Text style={styles.statLabel}>SPD</Text>
                          <View style={styles.statBarBg}><View style={[styles.statBarFill, { width: `${(selectedMonster.monster.speed / 150) * 100}%`, backgroundColor: '#FFD700' }]} /></View>
                        </View>
                        <View style={styles.statRow}>
                          <Text style={styles.statLabel}>HP</Text>
                          <View style={styles.statBarBg}><View style={[styles.statBarFill, { width: `${(selectedMonster.monster.health / 200) * 100}%`, backgroundColor: '#32CD32' }]} /></View>
                        </View>
                      </View>

                      <TouchableOpacity 
                        style={[styles.btn, equippedMonster === selectedMonster.monster.id ? styles.btnDisabled : [styles.btnEquip, { backgroundColor: teamColor }]]} 
                        disabled={equippedMonster === selectedMonster.monster.id}
                        onPress={handleEquip}
                      >
                        <Text style={[styles.btnText, equippedMonster === selectedMonster.monster.id && styles.btnTextLight]}>
                          {equippedMonster === selectedMonster.monster.id ? '✓ EQUIPPED' : 'EQUIP MONSTER'}
                        </Text>
                      </TouchableOpacity>
                    </ScrollView>
                  </View>
                ) : (
                  // LOCKED VIEW - SPLIT LAYOUT
                  <View style={styles.modalSplit}>
                    {/* LEFT SIDE: Silhouette Image */}
                    <View style={styles.modalLeft}>
                      {selectedMonster.monster.image ? (
                        <Image 
                          source={selectedMonster.monster.image} 
                          style={[styles.modalLargeImage, { tintColor: '#111', opacity: 0.8 }]} 
                          resizeMode="contain" 
                        />
                      ) : (
                        <MaterialCommunityIcons name="help" size={80} color="#222" />
                      )}
                      {/* Big Lock Overlay on Image */}
                      <View style={{position: 'absolute', justifyContent: 'center', alignItems: 'center'}}>
                        <MaterialCommunityIcons name="lock" size={64} color="rgba(255,255,255,0.1)" />
                      </View>
                    </View>
                    
                    {/* RIGHT SIDE: Locked Details */}
                    <ScrollView style={styles.modalRight} contentContainerStyle={styles.modalRightContent} showsVerticalScrollIndicator={false}>
                      <Text style={[styles.modalMonsterName, { color: '#555' }]}>????</Text>
                      
                      <View style={styles.typeBadge}>
                        <Text style={styles.typeText}>UNKNOWN</Text>
                      </View>
                      
                      <Text style={[styles.loreText, { color: '#666' }]}>
                        This monster's data is currently unknown. Discover it in City Chests to reveal its true form and stats.
                      </Text>
                      
                      <View style={[styles.statsContainer, { opacity: 0.3 }]}>
                        <View style={styles.statRow}>
                          <Text style={styles.statLabel}>ATK</Text>
                          <View style={styles.statBarBg}><View style={[styles.statBarFill, { width: '0%', backgroundColor: '#555' }]} /></View>
                        </View>
                        <View style={styles.statRow}>
                          <Text style={styles.statLabel}>DEF</Text>
                          <View style={styles.statBarBg}><View style={[styles.statBarFill, { width: '0%', backgroundColor: '#555' }]} /></View>
                        </View>
                        <View style={styles.statRow}>
                          <Text style={styles.statLabel}>SPD</Text>
                          <View style={styles.statBarBg}><View style={[styles.statBarFill, { width: '0%', backgroundColor: '#555' }]} /></View>
                        </View>
                        <View style={styles.statRow}>
                          <Text style={styles.statLabel}>HP</Text>
                          <View style={styles.statBarBg}><View style={[styles.statBarFill, { width: '0%', backgroundColor: '#555' }]} /></View>
                        </View>
                      </View>

                      <TouchableOpacity style={[styles.btn, styles.btnDisabled]} disabled>
                        <Text style={[styles.btnText, styles.btnTextLight]}>LOCKED</Text>
                      </TouchableOpacity>
                    </ScrollView>
                  </View>
                )}
                
              </Animated.View>
            )}
          </View>
        </Modal>

      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    paddingTop: Platform.OS === 'android' ? RNStatusBar.currentHeight : 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#1A2A1A',
  },
  headerTitle: {
    color: '#00FF41',
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: 2,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 50,
  },
  sectionContainer: {
    marginBottom: 30,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 15,
    paddingVertical: 5,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 1,
    marginRight: 10,
  },
  sectionLine: {
    flex: 1,
    height: 2,
    opacity: 0.3,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-start',
    marginHorizontal: -5,
  },
  cardContainer: {
    width: '30%',
    aspectRatio: 0.7, // Clash Royale card proportions
    margin: '1.6%',
    marginBottom: 20,
    borderRadius: 12,
    borderWidth: 2,
    overflow: 'hidden',
    backgroundColor: '#111',
  },
  lockedCardContainer: {
    backgroundColor: '#1A1A1A',
    borderWidth: 2,
    borderColor: '#333',
  },
  cardImage: {
    width: '100%',
    height: '96%',
  },
  rarityBadge: {
    position: 'absolute',
    top: 5,
    left: 5,
    width: 18,
    height: 18,
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  rarityBadgeText: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: 'bold',
  },
  cardBanner: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0,0,0,0.8)',
    paddingVertical: 6,
    paddingHorizontal: 4,
    alignItems: 'center',
  },
  cardBannerText: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: '900',
    textAlign: 'center',
    letterSpacing: 0.5,
  },
  lockedIconWrapper: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  lockedOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  lockedText: {
    color: '#777',
    fontWeight: 'bold',
    marginTop: 5,
  },
  equippedBadge: {
    position: 'absolute',
    top: 5,
    right: 5,
    backgroundColor: '#0F140F',
    borderRadius: 12,
    padding: 2,
    zIndex: 30,
  },
  
  // MODAL STYLES
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.85)', // Dark blur effect
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '95%',
    maxWidth: 600,
    height: 360, // Fixed horizontal height to match card size proportionally
    backgroundColor: '#111',
    borderRadius: 20,
    borderWidth: 2,
    overflow: 'hidden', // Contain the split layout
    elevation: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 1,
    shadowRadius: 20,
  },
  closeBtn: {
    position: 'absolute',
    top: 15,
    right: 15,
    zIndex: 50,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 20,
    padding: 5,
  },
  modalSplit: {
    flex: 1,
    flexDirection: 'row',
  },
  modalLeft: {
    flex: 1,
    backgroundColor: '#050505',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 10,
  },
  modalLargeImage: {
    width: '130%',
    height: '130%',
  },
  modalRight: {
    flex: 1.2,
    backgroundColor: '#161616',
  },
  modalRightContent: {
    padding: 15,
    paddingTop: 20,
    paddingBottom: 20,
  },
  modalLocked: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 30,
    backgroundColor: '#161616',
  },
  modalMonsterName: {
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 1,
    marginBottom: 5,
  },
  typeBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#333',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#555',
  },
  typeText: {
    color: '#CCC',
    fontSize: 10,
    fontWeight: 'bold',
    textTransform: 'uppercase',
  },
  loreText: {
    color: '#AAA',
    fontSize: 12,
    lineHeight: 18,
    marginBottom: 15,
  },
  statsContainer: {
    marginBottom: 15,
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  statLabel: {
    color: '#888',
    width: 35,
    fontSize: 10,
    fontWeight: 'bold',
  },
  statBarBg: {
    flex: 1,
    height: 6,
    backgroundColor: '#222',
    borderRadius: 3,
    overflow: 'hidden',
  },
  statBarFill: {
    height: '100%',
    borderRadius: 3,
  },
  btn: {
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  btnEquip: {
    backgroundColor: '#00FF41',
  },
  btnDisabled: {
    backgroundColor: '#333',
  },
  btnText: {
    color: '#000',
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 1,
  },
  btnTextLight: {
    color: '#888',
  },
});
