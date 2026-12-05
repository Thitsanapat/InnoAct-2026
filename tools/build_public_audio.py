"""Render the public audio assets with the MIT-licensed VachanaTTS model."""

import argparse
import json
import wave
from pathlib import Path

from vachanatts.config import SpeechConfig
from vachanatts.voice import Voice


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model_dir', type=Path, help='directory with speaker_config.json and voices/th_f_1.onnx')
    parser.add_argument('output_dir', type=Path, help='directory for generated WAV files')
    args = parser.parse_args()
    prompts = json.loads(Path(__file__).with_name('dispatch-prompts.json').read_text(encoding='utf-8'))
    voice = Voice.load(args.model_dir / 'voices' / 'th_f_1.onnx', args.model_dir / 'speaker_config.json')
    speech = SpeechConfig(volume=0.85, length_scale=1.02)
    args.output_dir.mkdir(parents=True, exist_ok=True)
    for name, words in prompts.items():
        path = args.output_dir / f'{name}.wav'
        with wave.open(str(path), 'wb') as output:
            voice.synthesize_wav(words, output, speech)
        with wave.open(str(path), 'rb') as output:
            print(f'{path.name}: {output.getnframes() / output.getframerate():.1f}s', flush=True)


if __name__ == '__main__':
    main()
