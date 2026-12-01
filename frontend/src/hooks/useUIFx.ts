import { useEffect, useState } from 'react';
import { Audio } from 'expo-av';

export function useUIFx() {
  const [clickSound, setClickSound] = useState<Audio.Sound | null>(null);
  const [typeSound, setTypeSound] = useState<Audio.Sound | null>(null);
  const [successSound, setSuccessSound] = useState<Audio.Sound | null>(null);

  useEffect(() => {
    async function loadSounds() {
      try {
        const { sound: click } = await Audio.Sound.createAsync(require('../../assets/click.wav'));
        const { sound: type } = await Audio.Sound.createAsync(require('../../assets/type.wav'));
        const { sound: success } = await Audio.Sound.createAsync(require('../../assets/success.wav'));

        setClickSound(click);
        setTypeSound(type);
        setSuccessSound(success);
      } catch (e) {
        console.warn("Failed to load UI sounds", e);
      }
    }
    loadSounds();

    return () => {
      if (clickSound) clickSound.unloadAsync();
      if (typeSound) typeSound.unloadAsync();
      if (successSound) successSound.unloadAsync();
    };
  }, []);

  const playClick = async () => {
    if (clickSound) await clickSound.replayAsync();
  };

  const playType = async () => {
    if (typeSound) await typeSound.replayAsync();
  };

  const playSuccess = async () => {
    if (successSound) await successSound.replayAsync();
  };

  return { playClick, playType, playSuccess };
}
