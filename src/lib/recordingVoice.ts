// Plays a crisp Zoom-style chime and spoken voice announcement when recording starts or stops.

let lastAnnouncementAt = 0;

function playRecordingChime(kind: 'start' | 'stop'): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;
    const notes = kind === 'start' ? [523.25, 659.25] : [659.25, 493.88];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.26);
    });

    window.setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 900);
  } catch {
    // Autoplay policy or audio context unavailable
  }
}

export function playRecordingAnnouncement(kind: 'start' | 'stop'): void {
  const now = Date.now();
  // Prevent accidental double announcements within 1.2 seconds
  if (now - lastAnnouncementAt < 1200) return;
  lastAnnouncementAt = now;

  playRecordingChime(kind);

  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const synth = window.speechSynthesis;
    synth.cancel();

    const text = kind === 'start' ? 'Recording in progress.' : 'Recording stopped.';
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.98;
    utterance.pitch = 1;
    utterance.volume = 0.95;

    const voices = synth.getVoices();
    const preferred =
      voices.find((v) => v.lang.toLowerCase() === 'en-us' && /natural|samantha|aria|google/i.test(v.name)) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
      voices[0];
    if (preferred) {
      utterance.voice = preferred;
    }

    // Small delay so the chime finishes before the spoken voice begins
    window.setTimeout(() => {
      try {
        synth.speak(utterance);
      } catch {
        // Ignore speech synthesis errors on restricted mobile browsers
      }
    }, 280);
  } catch {
    // SpeechSynthesis unavailable
  }
}
