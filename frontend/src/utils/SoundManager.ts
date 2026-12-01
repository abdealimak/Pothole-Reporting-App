import { Audio } from 'expo-av';

class SoundManager {
  private static instance: SoundManager;
  private bgMusic: Audio.Sound | null = null;
  private isPlaying: boolean = false;

  private constructor() {}

  public static getInstance(): SoundManager {
    if (!SoundManager.instance) {
      SoundManager.instance = new SoundManager();
    }
    return SoundManager.instance;
  }

  public async playBackgroundMusic() {
    if (this.isPlaying && this.bgMusic) {
      return; // Already playing
    }

    try {
      await Audio.setAudioModeAsync({
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
        shouldDuckAndroid: true,
      });

      if (!this.bgMusic) {
        const { sound } = await Audio.Sound.createAsync(
          require('../../assets/bg_music.mp3'),
          { shouldPlay: true, isLooping: true, volume: 1.0 }
        );
        this.bgMusic = sound;
      } else {
        await this.bgMusic.playAsync();
      }
      this.isPlaying = true;
    } catch (error) {
      console.log("Error loading background music", error);
    }
  }

  public async stopBackgroundMusic() {
    if (this.bgMusic && this.isPlaying) {
      await this.bgMusic.stopAsync();
      this.isPlaying = false;
    }
  }
}

export default SoundManager.getInstance();
