export interface NoiseFilterController {
  outputTrack: MediaStreamTrack;
  dispose: () => void;
}

/**
 * Builds a low-latency Web Audio API speech cleanup pipeline:
 * - High-pass filter (90 Hz) strips fan/AC/desk rumble.
 * - Notch/low-pass shaping (7.5 kHz) reduces keyboard clicks & static hiss.
 * - Gentle dynamics compressor evens out sudden background spikes.
 */
export function createNoiseCancellationChain(
  rawTrack: MediaStreamTrack
): NoiseFilterController | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(new MediaStream([rawTrack]));

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 95;
    highpass.Q.value = 0.7;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 7200;
    lowpass.Q.value = 0.7;

    const presenceBoost = ctx.createBiquadFilter();
    presenceBoost.type = 'peaking';
    presenceBoost.frequency.value = 2200;
    presenceBoost.Q.value = 1.0;
    presenceBoost.gain.value = 2.5;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -28;
    compressor.knee.value = 24;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.16;

    const destination = ctx.createMediaStreamDestination();

    source.connect(highpass);
    highpass.connect(presenceBoost);
    presenceBoost.connect(lowpass);
    lowpass.connect(compressor);
    compressor.connect(destination);

    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const outputTrack = destination.stream.getAudioTracks()[0];
    if (!outputTrack) {
      void ctx.close().catch(() => undefined);
      return null;
    }
    outputTrack.enabled = rawTrack.enabled;

    return {
      outputTrack,
      dispose: () => {
        try {
          source.disconnect();
          highpass.disconnect();
          presenceBoost.disconnect();
          lowpass.disconnect();
          compressor.disconnect();
          outputTrack.stop();
          void ctx.close().catch(() => undefined);
        } catch {
          // Ignore teardown errors
        }
      },
    };
  } catch {
    return null;
  }
}
