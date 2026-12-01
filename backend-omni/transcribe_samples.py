#!/usr/bin/env python3
"""
Transcribe all .wav files in the project's samples/ directory using whisper (if installed).

Usage:
  python transcribe_samples.py

If `whisper` is not installed, the script will print installation instructions.
"""
import os
import sys

SAMPLES_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'samples'))

def main():
    try:
        import whisper
    except Exception:
        print("whisper package not found. Install with:\n\n  pip install -U openai-whisper\n\nor see https://github.com/openai/whisper for alternatives.")
        sys.exit(2)

    model_name = os.environ.get('WHISPER_MODEL', 'tiny')
    print(f"Loading whisper model '{model_name}' (this may take a while)...")
    model = whisper.load_model(model_name)

    if not os.path.isdir(SAMPLES_DIR):
        print(f"Samples directory not found: {SAMPLES_DIR}")
        sys.exit(1)

    wavs = [f for f in os.listdir(SAMPLES_DIR) if f.lower().endswith('.wav')]
    if not wavs:
        print("No .wav files found in samples/")
        sys.exit(0)

    import soundfile as sf
    import numpy as np

    def resample_to_16000(audio, sr):
        if sr == 16000:
            return audio
        # Convert to mono
        if len(audio.shape) > 1:
            audio = np.mean(audio, axis=1)
        new_len = int(round(len(audio) * 16000 / sr))
        if new_len <= 0:
            return np.zeros(0, dtype=np.float32)
        # Simple linear resampling
        old_idx = np.linspace(0, len(audio) - 1, num=len(audio))
        new_idx = np.linspace(0, len(audio) - 1, num=new_len)
        resampled = np.interp(new_idx, old_idx, audio).astype(np.float32)
        return resampled

    for w in wavs:
        path = os.path.join(SAMPLES_DIR, w)
        print('\n' + '='*60)
        print(f"Transcribing: {w}")
        try:
            # Try reading the wav via soundfile to avoid ffmpeg dependency
            data, sr = sf.read(path, dtype='float32')
            audio = data
            if len(audio.shape) > 1:
                audio = np.mean(audio, axis=1)
            audio = resample_to_16000(audio, sr)
            if audio.size == 0:
                print(f"-> Skipped empty or unreadable file: {w}")
                continue
            # Whisper accepts numpy arrays as input
            res = model.transcribe(audio)
            text = res.get('text', '').strip()
            print(f"-> Text: {text}")
        except Exception as e:
            print(f"Failed to transcribe {w}: {e}")

if __name__ == '__main__':
    main()
