import { useEffect, useState } from 'react';

/**
 * Measures normalized microphone/audio volume (0 to 1) from a live MediaStream
 * using Web Audio API AnalyserNode.
 */
export function useAudioLevel(stream: MediaStream | null, enabled: boolean): number {
  const [level, setLevel] = useState(0);

  useEffect(() => {
    if (!stream || !enabled) {
      setLevel(0);
      return;
    }

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0 || !audioTracks[0].enabled) {
      setLevel(0);
      return;
    }

    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let source: MediaStreamAudioSourceNode | null = null;
    let rafId = 0;
    let lastUpdate = 0;
    let cancelled = false;

    try {
      const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      audioCtx = new AudioContextCtor();
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      source = audioCtx.createMediaStreamSource(stream);
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = (now: number) => {
        if (cancelled || !analyser) return;
        if (now - lastUpdate > 90) {
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i += 1) {
            sum += data[i] * data[i];
          }
          const rms = Math.sqrt(sum / data.length) / 255;
          const normalized = Math.min(1, rms * 2.8);
          setLevel(normalized);
          lastUpdate = now;
        }
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    } catch {
      setLevel(0);
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      try {
        source?.disconnect();
        analyser?.disconnect();
        void audioCtx?.close();
      } catch {
        // Ignore teardown errors
      }
    };
  }, [stream, enabled]);

  return level;
}
