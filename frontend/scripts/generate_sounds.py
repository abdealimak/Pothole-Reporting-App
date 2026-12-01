from pathlib import Path
import wave
import struct
import math

ASSETS_DIR = Path(__file__).resolve().parent.parent / "assets"

def generate_sound(filename, frequency, duration, volume=0.5, fade_out=True):
    sample_rate = 44100
    num_samples = int(sample_rate * duration)
    
    with wave.open(filename, 'w') as wav_file:
        wav_file.setnchannels(1) # mono
        wav_file.setsampwidth(2) # 2 bytes
        wav_file.setframerate(sample_rate)
        
        for i in range(num_samples):
            # Calculate sine wave value
            value = math.sin(2.0 * math.pi * frequency * (i / sample_rate))
            
            # Apply fade out if requested
            if fade_out:
                envelope = 1.0 - (i / num_samples)
                value *= envelope
                
            # Convert to 16-bit integer
            int_value = int(value * volume * 32767.0)
            data = struct.pack('<h', int_value)
            wav_file.writeframesraw(data)

def generate_success(filename):
    sample_rate = 44100
    dur1 = 0.15
    dur2 = 0.3
    num1 = int(sample_rate * dur1)
    num2 = int(sample_rate * dur2)
    
    with wave.open(filename, 'w') as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        
        # Tone 1
        for i in range(num1):
            val = math.sin(2.0 * math.pi * 523.25 * (i / sample_rate)) # C5
            val *= (1.0 - (i/num1)) # Fade out
            data = struct.pack('<h', int(val * 0.5 * 32767.0))
            wav_file.writeframesraw(data)
            
        # Tone 2
        for i in range(num2):
            val = math.sin(2.0 * math.pi * 783.99 * (i / sample_rate)) # G5
            val *= (1.0 - (i/num2))
            data = struct.pack('<h', int(val * 0.5 * 32767.0))
            wav_file.writeframesraw(data)

if __name__ == '__main__':
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    generate_sound(str(ASSETS_DIR / 'click.wav'), 1000, 0.05, 0.5)
    generate_sound(str(ASSETS_DIR / 'type.wav'), 800, 0.02, 0.2)
    generate_success(str(ASSETS_DIR / 'success.wav'))
    print(f"Sounds generated in {ASSETS_DIR} folder.")
