export type RarityType = 'Common' | 'Rare' | 'Epic' | 'Legendary';
export type MonsterType = 'Nature' | 'Poison' | 'Tech' | 'Fire' | 'Rock' | 'Water' | 'Electric' | 'Unknown';

export interface MonsterDef {
  id: string;
  name: string;
  image: any; // React Native require() path
  color: string;
  rarity: RarityType;
  lore: string;
  type: MonsterType;
  attack: number;
  defense: number;
  speed: number;
  health: number;
  release_order: number;
}

export const MONSTER_DB: Record<string, MonsterDef> = {
  // === COMMON (3) ===
  'bug_flyer': { 
    id: 'bug_flyer', 
    name: 'Buzzwing', 
    image: require('../../assets/monsters/purple_blob.png'), 
    color: '#32CD32', 
    rarity: 'Common', 
    lore: 'A hyperactive flying insect born from the neon lights of the city. Buzzwing darts around streetlamps at night, confusing drivers.',
    type: 'Nature',
    attack: 25,
    defense: 10,
    speed: 60,
    health: 40,
    release_order: 1
  },
  'purple_blob': { 
    id: 'purple_blob', 
    name: 'Grape Glop', 
    image: require('../../assets/monsters/mech_octopus.png'), 
    color: '#32CD32',
    rarity: 'Common', 
    lore: 'A squishy, sticky purple entity that usually gets stuck to the bottom of shoes. It is surprisingly friendly.',
    type: 'Poison',
    attack: 15,
    defense: 45,
    speed: 10,
    health: 70,
    release_order: 2
  },
  'common_dummy_1': { 
    id: 'common_dummy_1', 
    name: 'Unknown', 
    image: require('../../assets/icon.png'), 
    color: '#32CD32',
    rarity: 'Common', 
    lore: 'Find this monster in chests to unlock its secrets.',
    type: 'Unknown',
    attack: 0, defense: 0, speed: 0, health: 0,
    release_order: 3
  },
  
  // === RARE (3) ===
  'mech_octopus': { 
    id: 'mech_octopus', 
    name: 'Octo-Gear', 
    image: require('../../assets/monsters/bug_flyer.png'), 
    color: '#FFD700', 
    rarity: 'Rare', 
    lore: 'An advanced cephalopod cyborg engineered in the city\'s subterranean sewers. Its mechanical tentacles can pry open manhole covers.',
    type: 'Tech',
    attack: 55,
    defense: 50,
    speed: 35,
    health: 80,
    release_order: 4
  },
  'rare_dummy_1': { 
    id: 'rare_dummy_1', 
    name: 'Unknown', 
    image: require('../../assets/icon.png'), 
    color: '#FFD700', 
    rarity: 'Rare', 
    lore: 'Find this monster in chests to unlock its secrets.',
    type: 'Unknown',
    attack: 0, defense: 0, speed: 0, health: 0,
    release_order: 5
  },
  'rare_dummy_2': { 
    id: 'rare_dummy_2', 
    name: 'Unknown', 
    image: require('../../assets/icon.png'), 
    color: '#FFD700', 
    rarity: 'Rare', 
    lore: 'Find this monster in chests to unlock its secrets.',
    type: 'Unknown',
    attack: 0, defense: 0, speed: 0, health: 0,
    release_order: 6
  },
  
  // === EPIC (3) ===
  'magma_golem': { 
    id: 'magma_golem', 
    name: 'Igneous Titan', 
    image: require('../../assets/monsters/magma_golem.png'), 
    color: '#D900FF', 
    rarity: 'Epic', 
    lore: 'A behemoth forged from the deepest volcanic rock beneath the tectonic plates. Wherever it steps, the asphalt turns to molten lava.',
    type: 'Fire',
    attack: 85,
    defense: 90,
    speed: 20,
    health: 120,
    release_order: 7
  },
  'epic_dummy_1': { 
    id: 'epic_dummy_1', 
    name: 'Unknown', 
    image: require('../../assets/icon.png'), 
    color: '#D900FF', 
    rarity: 'Epic', 
    lore: 'Find this monster in chests to unlock its secrets.',
    type: 'Unknown',
    attack: 0, defense: 0, speed: 0, health: 0,
    release_order: 8
  },
  'epic_dummy_2': { 
    id: 'epic_dummy_2', 
    name: 'Unknown', 
    image: require('../../assets/icon.png'), 
    color: '#D900FF', 
    rarity: 'Epic', 
    lore: 'Find this monster in chests to unlock its secrets.',
    type: 'Unknown',
    attack: 0, defense: 0, speed: 0, health: 0,
    release_order: 9
  },

  // === LEGENDARY (3) ===
  'legendary_dummy_1': { 
    id: 'legendary_dummy_1', 
    name: 'Unknown', 
    image: require('../../assets/icon.png'), 
    color: '#FF3B30', 
    rarity: 'Legendary', 
    lore: 'Find this monster in chests to unlock its secrets.',
    type: 'Unknown',
    attack: 0, defense: 0, speed: 0, health: 0,
    release_order: 10
  },
  'legendary_dummy_2': { 
    id: 'legendary_dummy_2', 
    name: 'Unknown', 
    image: require('../../assets/icon.png'), 
    color: '#FF3B30', 
    rarity: 'Legendary', 
    lore: 'Find this monster in chests to unlock its secrets.',
    type: 'Unknown',
    attack: 0, defense: 0, speed: 0, health: 0,
    release_order: 11
  },
  'legendary_dummy_3': { 
    id: 'legendary_dummy_3', 
    name: 'Unknown', 
    image: require('../../assets/icon.png'), 
    color: '#FF3B30', 
    rarity: 'Legendary', 
    lore: 'Find this monster in chests to unlock its secrets.',
    type: 'Unknown',
    attack: 0, defense: 0, speed: 0, health: 0,
    release_order: 12
  }
};
