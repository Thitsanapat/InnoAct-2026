from io import BytesIO
from pathlib import Path
from threading import Lock


class LocalTranscriber:
    def __init__(self, model_path):
        from faster_whisper import WhisperModel

        path = Path(model_path).resolve()
        if not (path / 'model.bin').is_file():
            raise ValueError(f'Whisper model files not found in {path}')
        self.model = WhisperModel(str(path), device='cpu', compute_type='int8', local_files_only=True)
        self.lock = Lock()

    def transcribe(self, audio, stage=''):
        waveform = decode_clip(audio)
        prompt = None
        if stage == 'review':
            prompt = 'คำตอบสั้น ๆ ในภาษาไทย เช่น ใช่ค่ะ ไม่ใช่ค่ะ ถูกต้องค่ะ ขอเล่าใหม่ค่ะ'
        with self.lock:
            segments, _ = self.model.transcribe(
                waveform, language='th', beam_size=3, vad_filter=True,
                condition_on_previous_text=False, initial_prompt=prompt,
            )
            return ' '.join(segment.text.strip() for segment in segments if segment.avg_logprob >= -1.25)[:180]


def decode_clip(audio):
    import av
    import numpy as np

    limit = 15 * 16_000
    frames = []
    sample_count = 0
    resampler = av.AudioResampler(format='fltp', layout='mono', rate=16_000)
    try:
        with av.open(BytesIO(audio), mode='r') as stream:
            for frame in stream.decode(audio=0):
                for converted in resampler.resample(frame):
                    samples = converted.to_ndarray()[0][:limit - sample_count]
                    frames.append(samples)
                    sample_count += len(samples)
                    if sample_count == limit:
                        break
                if sample_count == limit:
                    break
    except (av.error.FFmpegError, IndexError) as error:
        raise ValueError('Cannot decode the supplied audio clip') from error
    if not frames:
        raise ValueError('The supplied audio clip has no samples')
    return np.concatenate(frames)
