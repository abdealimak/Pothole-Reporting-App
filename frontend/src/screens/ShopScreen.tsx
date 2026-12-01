import { 
  StyleSheet, Text, View, SafeAreaView, TouchableOpacity, 
  BackHandler, ScrollView, Image, ActivityIndicator, Modal, Alert, Platform, StatusBar as RNStatusBar, ImageBackground
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState, useEffect, useCallback } from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import Constants from 'expo-constants';
import { auth, db } from '../config/firebase';
import { useUIFx } from '../hooks/useUIFx';
import { useTeamColor } from '../hooks/useTeamColor';

const getBackendUrl = () => {
  const hostUri = Constants.expoConfig?.hostUri || '192.168.1.100:8081';
  const devIp = hostUri.split(':')[0];
  return process.env.EXPO_PUBLIC_API_URL || `http://${devIp}:8000/api/v1/shop`;
};

type ShopReward = {
  id: string;
  title: string;
  description: string;
  category: string;
  image_url: string;
  point_cost: number;
  stock: number | null;
  expires_at: string | null;
  rarity: string | null;
  government_partner: string | null;
  redemption_method: string;
};

type GroupedRewards = {
  featured: ShopReward[];
  government: ShopReward[];
  chests: ShopReward[];
};

export default function ShopScreen() {
  const { playClick, playSuccess, playError } = useUIFx();
  const navigation = useNavigation<any>();
  const teamColor = useTeamColor();

  const [cp, setCp] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [rewards, setRewards] = useState<GroupedRewards | null>(null);
  
  const [selectedReward, setSelectedReward] = useState<ShopReward | null>(null);
  const [isRedeeming, setIsRedeeming] = useState(false);
  const [redeemSuccessCode, setRedeemSuccessCode] = useState<string | null>(null);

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
    // 1. Listen to CP changes
    let unsubscribe: () => void;
    if (auth().currentUser) {
      unsubscribe = db.collection('users').doc(auth().currentUser!.uid).onSnapshot((doc) => {
        if (doc.exists) {
          setCp(doc.data()?.cp || 0);
        }
      });
    }

    // 2. Fetch Rewards
    fetchRewards();

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const fetchRewards = async () => {
    try {
      setLoading(true);
      const res = await fetch(`${getBackendUrl()}/rewards`);
      const data = await res.json();
      setRewards(data);
    } catch (err) {
      console.error("Failed to fetch shop rewards", err);
    } finally {
      setLoading(false);
    }
  };

  const handleRedeem = async () => {
    if (!selectedReward) return;
    
    if (cp < selectedReward.point_cost) {
      playError();
      Alert.alert("Insufficient Points", "You do not have enough City Points for this reward.");
      return;
    }

    try {
      setIsRedeeming(true);
      playClick();
      
      const user = auth().currentUser;
      if (!user) throw new Error("Not logged in");
      
      const token = await user.getIdToken();
      
      const res = await fetch(`${getBackendUrl()}/redeem`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ reward_id: selectedReward.id })
      });
      
      const data = await res.json();
      
      if (!res.ok) {
        throw new Error(data.detail || "Redemption failed");
      }
      
      playSuccess();
      if (data.redemption_code) {
        setRedeemSuccessCode(data.redemption_code);
      } else {
        // Must be a chest or direct injection
        Alert.alert("Success!", data.message);
        setSelectedReward(null);
      }
      
      // Refresh to update stock quantities
      fetchRewards();

    } catch (err: any) {
      playError();
      Alert.alert("Redemption Failed", err.message);
    } finally {
      setIsRedeeming(false);
    }
  };

  const getRarityColor = (rarity: string | null) => {
    switch (rarity?.toLowerCase()) {
      case 'legendary': return '#FF3B30'; // Red
      case 'epic': return '#D900FF'; // Purple
      case 'rare': return '#FFD700'; // Yellow
      default: return '#32CD32'; // Default Lime Green for Common/Default)
    }
  };

  const formatExpires = (isoString: string) => {
    const end = new Date(isoString).getTime();
    const now = Date.now();
    const diff = end - now;
    if (diff <= 0) return 'Expired';
    
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
    
    if (days > 0) return `Ends in ${days}d ${hours}h`;
    return `Ends in ${hours}h`;
  };

  const getChestImage = (rarity: string | null) => {
    switch (rarity?.toLowerCase()) {
      case 'legendary': return require('../../assets/images/legendary_chest.png');
      case 'epic': return require('../../assets/images/epic_chest.png');
      case 'rare': return require('../../assets/images/rare_chest.png');
      case 'common':
      default: 
        return require('../../assets/images/common_chest.png');
    }
  };

  const getRewardImage = (item: any) => {
    if (item.category === 'chest') return getChestImage(item.rarity);
    switch (item.image_url) {
      case 'featured_chest_pass': return require('../../assets/images/featured_chest_pass.png');
      case 'featured_metro_pass': return require('../../assets/images/featured_metro_pass.png');
      case 'civic_local_pass': return require('../../assets/images/civic_local_pass.png');
      case 'civic_metro_qr': return require('../../assets/images/civic_metro_qr.png');
      case 'civic_best_bus': return require('../../assets/images/civic_best_bus.png');
      case 'civic_tree': return require('../../assets/images/civic_tree.png');
      default: return null; // Fallback
    }
  };

  const renderFeatured = () => {
    if (!rewards?.featured?.length) return null;
    return (
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>FEATURED OFFERS</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
          {rewards.featured.map(item => (
            <TouchableOpacity 
              key={item.id} 
              style={[styles.featuredCard, { borderColor: getRarityColor(item.rarity) }]}
              onPress={() => { playClick(); setSelectedReward(item); }}
            >
              <Image source={getRewardImage(item)} style={styles.featuredImage} />
              <LinearGradient colors={['transparent', 'rgba(0,0,0,0.9)']} style={styles.featuredGradient} />
              
              {item.expires_at && (
                <View style={styles.timerBadge}>
                  <MaterialCommunityIcons name="timer-sand" size={12} color="#FFF" />
                  <Text style={styles.timerText}>{formatExpires(item.expires_at)}</Text>
                </View>
              )}

              <View style={styles.featuredContent}>
                <Text style={styles.featuredPartner}>{item.government_partner?.toUpperCase()}</Text>
                <Text style={styles.featuredTitle} numberOfLines={2}>{item.title}</Text>
                <View style={styles.priceTag}>
                  <Text style={styles.priceText}>{item.point_cost} CP</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    );
  };

  const renderGovernment = () => {
    if (!rewards?.government?.length) return null;
    return (
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>CIVIC REWARDS</Text>
        {rewards.government.map(item => (
          <TouchableOpacity 
            key={item.id} 
            style={[styles.govCard, { borderLeftColor: getRarityColor(item.rarity) }]}
            onPress={() => { playClick(); setSelectedReward(item); }}
          >
            <Image 
              source={getRewardImage(item)} 
              style={styles.govImage} 
            />
            <View style={styles.govContent}>
              <Text style={styles.govTitle} numberOfLines={1}>{item.title}</Text>
              <Text style={styles.govDesc} numberOfLines={2}>{item.description}</Text>
              <View style={styles.govFooter}>
                <Text style={[styles.govPartner, { color: getRarityColor(item.rarity) }]}>
                  {item.government_partner?.toUpperCase()}
                </Text>
                <Text style={styles.govPrice}>{item.point_cost} CP</Text>
              </View>
            </View>
          </TouchableOpacity>
        ))}
      </View>
    );
  };

  const renderChests = () => {
    if (!rewards?.chests?.length) return null;
    
    // Sort logically just in case (Common, Rare, Epic, Legendary)
    const sorted = [...rewards.chests].sort((a, b) => a.point_cost - b.point_cost);
    
    return (
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>CHEST STORE</Text>
        
        {/* Common and Rare */}
        <View style={styles.chestRowPair}>
          {sorted.slice(0, 2).map(item => (
            <TouchableOpacity 
              key={item.id} 
              style={[styles.chestCardHalf, { borderColor: getRarityColor(item.rarity) }]}
              onPress={() => { playClick(); setSelectedReward(item); }}
            >
              <Image source={getChestImage(item.rarity)} style={styles.chestImageSmall} />
              <Text style={[styles.chestTitle, { color: getRarityColor(item.rarity) }]}>{item.title.toUpperCase()}</Text>
              <View style={styles.priceTag}>
                <Text style={styles.priceText}>{item.point_cost} CP</Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>

        {/* Epic (Full width) */}
        {sorted[2] && (
          <TouchableOpacity 
            style={[styles.chestCardFull, { borderColor: getRarityColor(sorted[2].rarity) }]}
            onPress={() => { playClick(); setSelectedReward(sorted[2]); }}
          >
            <Image source={getChestImage(sorted[2].rarity)} style={styles.chestImageMedium} />
            <Text style={[styles.chestTitle, { color: getRarityColor(sorted[2].rarity), fontSize: 18 }]}>{sorted[2].title.toUpperCase()}</Text>
            <View style={styles.priceTag}>
              <Text style={styles.priceText}>{sorted[2].point_cost} CP</Text>
            </View>
          </TouchableOpacity>
        )}

        {/* Legendary (Massive full width) */}
        {sorted[3] && (
          <TouchableOpacity 
            style={[styles.chestCardLegendary, { borderColor: getRarityColor(sorted[3].rarity), shadowColor: getRarityColor(sorted[3].rarity), shadowOpacity: 0.5, shadowRadius: 20 }]}
            onPress={() => { playClick(); setSelectedReward(sorted[3]); }}
          >
            <Image source={getChestImage(sorted[3].rarity)} style={styles.chestImageLarge} />
            <Text style={[styles.chestTitle, { color: getRarityColor(sorted[3].rarity), fontSize: 24, letterSpacing: 4 }]}>{sorted[3].title.toUpperCase()}</Text>
            <View style={styles.priceTag}>
              <Text style={[styles.priceText, { fontSize: 18 }]}>{sorted[3].point_cost} CP</Text>
            </View>
          </TouchableOpacity>
        )}

      </View>
    );
  };

  return (
    <View style={{flex:1, backgroundColor: '#000'}}>
      <LinearGradient colors={['#0A0F0A', '#000000']} style={StyleSheet.absoluteFillObject} />
      <SafeAreaView style={styles.safeArea}>
        
        {/* Header */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>CITY SHOP</Text>
          <View style={[styles.cpPill, { borderColor: teamColor, backgroundColor: teamColor + '1A' }]}>
            <MaterialCommunityIcons name="cards-diamond" size={16} color={teamColor} style={{ marginRight: 6 }} />
            <Text style={[styles.cpText, { color: teamColor }]}>{cp} CP</Text>
          </View>
        </View>

        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color={teamColor} />
            <Text style={[styles.loadingText, { color: teamColor }]}>Syncing Rewards...</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {renderFeatured()}
            {renderGovernment()}
            {renderChests()}
            <View style={{height: 100}} />
          </ScrollView>
        )}

        {/* Redemption Modal */}
        <Modal
          visible={!!selectedReward}
          transparent
          animationType="slide"
          onRequestClose={() => !isRedeeming && setSelectedReward(null)}
        >
          <View style={styles.modalOverlay}>
            {selectedReward && !redeemSuccessCode && (
              <View style={[styles.modalCard, { borderColor: getRarityColor(selectedReward.rarity) }]}>
                <Image 
                  source={getRewardImage(selectedReward)} 
                  style={styles.modalImage} 
                />
                <TouchableOpacity 
                  style={styles.closeBtn} 
                  onPress={() => setSelectedReward(null)}
                  disabled={isRedeeming}
                >
                  <MaterialCommunityIcons name="close" size={24} color="#FFF" />
                </TouchableOpacity>

                <View style={styles.modalContent}>
                  <Text style={styles.modalPartner}>{selectedReward.government_partner?.toUpperCase() || 'PITSTOP GO'}</Text>
                  <Text style={styles.modalTitle}>{selectedReward.title}</Text>
                  
                  <View style={styles.modalDescBox}>
                    <Text style={styles.modalDesc}>{selectedReward.description}</Text>
                  </View>
                  
                  {selectedReward.stock !== null && (
                    <Text style={styles.modalStock}>Only {selectedReward.stock} remaining!</Text>
                  )}

                  <TouchableOpacity 
                    style={[
                      styles.redeemBtn, 
                      cp < selectedReward.point_cost && styles.redeemBtnDisabled,
                      { backgroundColor: getRarityColor(selectedReward.rarity) }
                    ]}
                    onPress={handleRedeem}
                    disabled={isRedeeming || cp < selectedReward.point_cost}
                  >
                    {isRedeeming ? (
                      <ActivityIndicator color="#000" />
                    ) : (
                      <Text style={styles.redeemBtnText}>REDEEM FOR {selectedReward.point_cost} CP</Text>
                    )}
                  </TouchableOpacity>
                  
                  {cp < selectedReward.point_cost && (
                    <Text style={styles.errorText}>You need {selectedReward.point_cost - cp} more CP</Text>
                  )}
                </View>
              </View>
            )}

            {redeemSuccessCode && (
              <View style={[styles.modalCard, { borderColor: teamColor }]}>
                <View style={styles.successHeader}>
                  <MaterialCommunityIcons name="check-decagram" size={60} color={teamColor} />
                  <Text style={styles.successTitle}>REWARD CLAIMED</Text>
                </View>
                <View style={styles.codeBox}>
                  <Text style={styles.codeLabel}>YOUR CLAIM CODE</Text>
                  <Text style={[styles.codeValue, { color: teamColor }]}>{redeemSuccessCode}</Text>
                </View>
                <Text style={styles.successDesc}>
                  Present this code to the respective authority or use it in their app to claim your benefit.
                </Text>
                <TouchableOpacity 
                  style={[styles.redeemBtn, { backgroundColor: teamColor, marginTop: 20 }]}
                  onPress={() => {
                    setRedeemSuccessCode(null);
                    setSelectedReward(null);
                  }}
                >
                  <Text style={styles.redeemBtnText}>DONE</Text>
                </TouchableOpacity>
              </View>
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
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: '#1A2A1A',
  },
  headerTitle: {
    color: '#FFF',
    fontSize: 24,
    fontWeight: '900',
    letterSpacing: 2,
  },
  cpPill: {
    backgroundColor: 'rgba(0, 255, 65, 0.1)',
    borderWidth: 1,
    borderColor: '#00FF41',
    paddingHorizontal: 15,
    paddingVertical: 5,
    borderRadius: 20,
    flexDirection: 'row',
    alignItems: 'center',
  },
  cpText: {
    color: '#00FF41',
    fontWeight: '800',
    fontSize: 16,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    color: '#00FF41',
    marginTop: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  scrollContent: {
    paddingBottom: 40,
  },
  section: {
    marginTop: 25,
  },
  sectionTitle: {
    color: '#888',
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 2,
    marginLeft: 20,
    marginBottom: 15,
  },
  hScroll: {
    paddingHorizontal: 20,
    gap: 15,
  },
  featuredCard: {
    width: 280,
    height: 180,
    borderRadius: 15,
    overflow: 'hidden',
    borderWidth: 2,
    backgroundColor: '#111',
  },
  featuredImage: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
    resizeMode: 'cover',
  },
  featuredGradient: {
    ...StyleSheet.absoluteFillObject,
  },
  timerBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(0,0,0,0.7)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#333',
  },
  timerText: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: '700',
    marginLeft: 4,
  },
  featuredContent: {
    position: 'absolute',
    bottom: 15,
    left: 15,
    right: 15,
  },
  featuredPartner: {
    color: '#AAA',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  featuredTitle: {
    color: '#FFF',
    fontSize: 18,
    fontWeight: '900',
    marginTop: 2,
    marginBottom: 8,
  },
  priceTag: {
    backgroundColor: 'rgba(0,0,0,0.8)',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#444',
  },
  priceText: {
    color: '#FFF',
    fontWeight: '900',
    fontSize: 14,
  },
  govCard: {
    flexDirection: 'row',
    backgroundColor: '#111A11',
    marginHorizontal: 20,
    marginBottom: 12,
    borderRadius: 12,
    borderLeftWidth: 4,
    overflow: 'hidden',
  },
  govImage: {
    width: 80,
    height: '100%',
    backgroundColor: '#222',
  },
  govContent: {
    flex: 1,
    padding: 12,
  },
  govTitle: {
    color: '#FFF',
    fontSize: 16,
    fontWeight: '800',
  },
  govDesc: {
    color: '#888',
    fontSize: 12,
    marginTop: 4,
    lineHeight: 16,
  },
  govFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  govPartner: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  govPrice: {
    color: '#FFF',
    fontWeight: '900',
    fontSize: 14,
  },
  chestRowPair: {
    flexDirection: 'row',
    paddingHorizontal: 20,
    gap: 15,
    marginBottom: 15,
  },
  chestCardHalf: {
    flex: 1,
    backgroundColor: '#111',
    borderRadius: 15,
    padding: 15,
    alignItems: 'center',
    borderWidth: 1,
  },
  chestCardFull: {
    backgroundColor: '#111',
    marginHorizontal: 20,
    borderRadius: 15,
    padding: 20,
    alignItems: 'center',
    borderWidth: 2,
    marginBottom: 15,
  },
  chestCardLegendary: {
    backgroundColor: '#1a1400',
    marginHorizontal: 20,
    borderRadius: 20,
    padding: 25,
    alignItems: 'center',
    borderWidth: 3,
    marginBottom: 15,
  },
  chestImageSmall: {
    width: 80,
    height: 80,
    marginBottom: 10,
    resizeMode: 'contain',
  },
  chestImageMedium: {
    width: 140,
    height: 140,
    marginBottom: 15,
    resizeMode: 'contain',
  },
  chestImageLarge: {
    width: 200,
    height: 200,
    marginBottom: 15,
    resizeMode: 'contain',
  },
  chestTitle: {
    fontSize: 14,
    fontWeight: '900',
    letterSpacing: 1,
    marginBottom: 8,
    textAlign: 'center',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    backgroundColor: '#111',
    borderRadius: 20,
    borderWidth: 2,
    overflow: 'hidden',
  },
  modalImage: {
    width: '100%',
    height: 200,
  },
  closeBtn: {
    position: 'absolute',
    top: 15,
    right: 15,
    backgroundColor: 'rgba(0,0,0,0.5)',
    borderRadius: 15,
    padding: 5,
  },
  modalContent: {
    padding: 20,
  },
  modalPartner: {
    color: '#888',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
  },
  modalTitle: {
    color: '#FFF',
    fontSize: 24,
    fontWeight: '900',
    marginTop: 5,
    marginBottom: 10,
  },
  modalDescBox: {
    backgroundColor: '#1A1A1A',
    padding: 15,
    borderRadius: 10,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#333',
  },
  modalDesc: {
    color: '#E0E0E0',
    fontSize: 15,
    lineHeight: 24,
    fontWeight: '500',
  },
  modalStock: {
    color: '#FF4444',
    fontSize: 12,
    fontWeight: '800',
    marginBottom: 15,
  },
  redeemBtn: {
    padding: 15,
    borderRadius: 12,
    alignItems: 'center',
  },
  redeemBtnDisabled: {
    opacity: 0.5,
  },
  redeemBtnText: {
    color: '#000',
    fontSize: 16,
    fontWeight: '900',
    letterSpacing: 1,
  },
  errorText: {
    color: '#FF4444',
    textAlign: 'center',
    marginTop: 10,
    fontWeight: '700',
  },
  successHeader: {
    alignItems: 'center',
    paddingTop: 30,
    paddingBottom: 20,
  },
  successTitle: {
    color: '#FFF',
    fontSize: 24,
    fontWeight: '900',
    marginTop: 10,
  },
  codeBox: {
    backgroundColor: '#000',
    marginHorizontal: 20,
    padding: 20,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#333',
  },
  codeLabel: {
    color: '#888',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 2,
    marginBottom: 5,
  },
  codeValue: {
    color: '#00FF41',
    fontSize: 32,
    fontWeight: '900',
    letterSpacing: 4,
  },
  successDesc: {
    color: '#CCC',
    textAlign: 'center',
    margin: 20,
    fontSize: 14,
    lineHeight: 22,
  }
});
