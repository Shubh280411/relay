import { useCallback, useEffect, useRef, useState } from 'react';
import { blobToBase64 } from '../lib/notesExport';
import type { CaptionEngineStatus } from '../components/LiveCaptionsBar';

interface SpeechRecognitionResultAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0?: SpeechRecognitionResultAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // Continue
    }
  }
  return '';
}

interface UseLiveCaptionsOptions {
  enabled: boolean;
  lang: 'en-US' | 'hi-IN';
  audioEnabled: boolean;
  isOnStage: boolean;
  localStream: MediaStream | null;
  onCaption: (text: string, lang: string, isFinal: boolean) => void;
}

export function useLiveCaptions({
  enabled,
  lang,
  audioEnabled,
  isOnStage,
  localStream,
  onCaption,
}: UseLiveCaptionsOptions) {
  const [engineMode, setEngineMode] = useState<'auto' | 'ai'>('auto');
  const [autoFallbackToAi, setAutoFallbackToAi] = useState(false);
  const [engineStatus, setEngineStatus] = useState<CaptionEngineStatus>('idle');
  const [errorText, setErrorText] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);

  const onCaptionRef = useRef(onCaption);
  onCaptionRef.current = onCaption;

  const localStreamRef = useRef(localStream);
  localStreamRef.current = localStream;

  const lastFinalRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  const toggleEngine = useCallback(() => {
    setErrorText('');
    setAutoFallbackToAi(false);
    setEngineMode((prev) => (prev === 'auto' ? 'ai' : 'auto'));
  }, []);

  const retry = useCallback(() => {
    setErrorText('');
    setAutoFallbackToAi(false);
    setRetryNonce((n) => n + 1);
  }, []);

  // Derive non-listening states immediately
  useEffect(() => {
    if (!enabled) {
      setEngineStatus('idle');
      setErrorText('');
      return;
    }
    if (!isOnStage) {
      setEngineStatus('audience');
      setErrorText('');
      return;
    }
    if (!audioEnabled) {
      setEngineStatus('muted');
      setErrorText('');
    }
  }, [enabled, isOnStage, audioEnabled]);

  const useAiEngine = enabled && isOnStage && audioEnabled && (engineMode === 'ai' || autoFallbackToAi);
  const useNativeEngine = enabled && isOnStage && audioEnabled && !useAiEngine;

  // Engine A: Native Web Speech API with proper error handling, backoff restart, and auto AI fallback
  useEffect(() => {
    if (!useNativeEngine) return;

    const Rec = getSpeechRecognitionCtor();
    if (!Rec) {
      setAutoFallbackToAi(true);
      return;
    }

    let cancelled = false;
    let restartTimer: number | null = null;
    let fatalError = false;
    let transientErrorCount = 0;

    const rec = new Rec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = lang;

    const clearRestartTimer = () => {
      if (restartTimer !== null) {
        window.clearTimeout(restartTimer);
        restartTimer = null;
      }
    };

    const scheduleRestart = (delayMs: number) => {
      clearRestartTimer();
      if (cancelled || fatalError) return;
      restartTimer = window.setTimeout(() => {
        if (cancelled || fatalError) return;
        try {
          rec.start();
        } catch {
          // Ignore InvalidStateError if already running
        }
      }, delayMs);
    };

    rec.onstart = () => {
      if (cancelled) return;
      transientErrorCount = 0;
      setErrorText('');
      setEngineStatus('listening');
    };

    rec.onresult = (event) => {
      if (cancelled) return;
      let interimCombined = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript?.trim();
        if (!transcript) continue;
        if (result.isFinal) {
          const now = Date.now();
          const norm = transcript.toLowerCase();
          if (lastFinalRef.current.text === norm && now - lastFinalRef.current.at < 3500) {
            continue;
          }
          lastFinalRef.current = { text: norm, at: now };
          onCaptionRef.current(transcript, lang, true);
        } else {
          interimCombined = interimCombined ? `${interimCombined} ${transcript}` : transcript;
        }
      }
      if (interimCombined) {
        onCaptionRef.current(interimCombined, lang, false);
      }
    };

    rec.onerror = (event) => {
      if (cancelled) return;
      const code = event?.error || 'unknown';

      if (code === 'no-speech') {
        // Normal silence — keep going silently
        return;
      }

      if (code === 'not-allowed' || code === 'service-not-allowed') {
        // Browser or iframe blocked SpeechRecognition — try Gemini AI fallback using the live mic stream
        fatalError = true;
        clearRestartTimer();
        setAutoFallbackToAi(true);
        return;
      }

      if (code === 'audio-capture') {
        fatalError = true;
        clearRestartTimer();
        setEngineStatus('error');
        setErrorText('No working microphone found for live captions.');
        return;
      }

      if (code === 'network' || code === 'aborted') {
        transientErrorCount += 1;
        if (transientErrorCount >= 2) {
          fatalError = true;
          clearRestartTimer();
          setAutoFallbackToAi(true);
          return;
        }
        scheduleRestart(600);
        return;
      }

      // Unknown error — attempt AI fallback cleanly
      fatalError = true;
      clearRestartTimer();
      setAutoFallbackToAi(true);
    };

    rec.onend = () => {
      if (cancelled || fatalError) return;
      scheduleRestart(300);
    };

    setEngineStatus('listening');
    setErrorText('');
    try {
      rec.start();
    } catch {
      setAutoFallbackToAi(true);
    }

    return () => {
      cancelled = true;
      fatalError = true;
      clearRestartTimer();
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        rec.stop();
      } catch {
        // Ignore
      }
    };
  }, [useNativeEngine, lang, retryNonce]);

  // Engine B: Gemini AI Live Chunk Transcription fallback (works on mobile, Safari, Firefox, iframes)
  useEffect(() => {
    if (!useAiEngine) return;
    if (typeof MediaRecorder === 'undefined') {
      setEngineStatus('error');
      setErrorText('This browser does not support live audio captions.');
      return;
    }

    let cancelled = false;
    let activeRecorder: MediaRecorder | null = null;
    let cycleTimer: number | null = null;
    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let vadRaf: number | null = null;
    let ownedMicStream: MediaStream | null = null;
    let inFlight = false;
    let chunkHadSpeech = false;

    const cleanup = () => {
      cancelled = true;
      if (cycleTimer !== null) {
        window.clearTimeout(cycleTimer);
        cycleTimer = null;
      }
      if (vadRaf !== null) {
        window.cancelAnimationFrame(vadRaf);
        vadRaf = null;
      }
      if (activeRecorder && activeRecorder.state !== 'inactive') {
        try {
          activeRecorder.stop();
        } catch {
          // Ignore
        }
      }
      activeRecorder = null;
      if (audioCtx) {
        void audioCtx.close().catch(() => undefined);
        audioCtx = null;
      }
      if (ownedMicStream) {
        ownedMicStream.getTracks().forEach((t) => t.stop());
        ownedMicStream = null;
      }
    };

    const startAiLoop = async () => {
      try {
        let sourceTrack = localStreamRef.current
          ?.getAudioTracks()
          .find((t) => t.readyState === 'live');

        if (!sourceTrack) {
          ownedMicStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          sourceTrack = ownedMicStream.getAudioTracks()[0];
        }

        if (!sourceTrack || cancelled) {
          if (!cancelled) {
            setEngineStatus('error');
            setErrorText('Microphone is unavailable for live captions.');
          }
          return;
        }

        const audioOnlyStream = new MediaStream([sourceTrack]);
        const preferredMime = pickSupportedAudioMime();

        // Voice activity detection so we never spend API calls on silence
        const AudioCtx =
          window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          try {
            audioCtx = new AudioCtx();
            if (audioCtx.state === 'suspended') {
              void audioCtx.resume().catch(() => undefined);
            }
            const source = audioCtx.createMediaStreamSource(audioOnlyStream);
            analyser = audioCtx.createAnalyser();
            analyser.fftSize = 512;
            source.connect(analyser);
            const data = new Uint8Array(analyser.frequencyBinCount);
            const monitorVad = () => {
              if (cancelled || !analyser) return;
              if (audioCtx && audioCtx.state === 'suspended') {
                // On mobile/iOS browsers where AudioContext stays suspended, never drop speech silently
                chunkHadSpeech = true;
              } else {
                analyser.getByteTimeDomainData(data);
                let sumSq = 0;
                for (let i = 0; i < data.length; i += 1) {
                  const v = (data[i] - 128) / 128;
                  sumSq += v * v;
                }
                const rms = Math.sqrt(sumSq / data.length);
                if (rms > 0.01) chunkHadSpeech = true;
              }
              vadRaf = window.requestAnimationFrame(monitorVad);
            };
            monitorVad();
          } catch {
            // If AudioContext fails, default to sending chunks
            chunkHadSpeech = true;
          }
        } else {
          chunkHadSpeech = true;
        }

        if (!cancelled) {
          setErrorText('');
          setEngineStatus('ai-listening');
        }

        const uploadChunk = async (blob: Blob) => {
          if (cancelled || inFlight || blob.size < 1800) return;
          inFlight = true;
          setEngineStatus('ai-processing');
          try {
            const audioBase64 = await blobToBase64(blob);
            const mimeType = (blob.type || preferredMime || 'audio/webm').split(';')[0];
            const res = await fetch('/api/ai/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64, mimeType, lang }),
            });
            const data = (await res.json().catch(() => ({}))) as {
              transcript?: string;
              error?: string;
            };
            if (!res.ok) {
              if (res.status === 503 || res.status === 403) {
                setEngineStatus('error');
                setErrorText(data.error || 'AI captions unavailable right now.');
                cleanup();
                return;
              }
              if (res.status === 429 && !cancelled) {
                setErrorText('AI caption rate limit reached — pausing briefly.');
              }
              if (!cancelled) setEngineStatus('ai-listening');
              return;
            }
            const text = data.transcript?.trim();
            if (text && !cancelled) {
              setErrorText('');
              onCaptionRef.current(text, lang, true);
            }
            if (!cancelled) setEngineStatus('ai-listening');
          } catch {
            if (!cancelled) setEngineStatus('ai-listening');
          } finally {
            inFlight = false;
          }
        };

        const runCycle = () => {
          if (cancelled) return;
          const liveTrack = localStreamRef.current
            ?.getAudioTracks()
            .find((t) => t.readyState === 'live') ?? ownedMicStream?.getAudioTracks()[0];

          if (!liveTrack || liveTrack.readyState !== 'live') {
            setEngineStatus('error');
            setErrorText('Microphone disconnected. Unmute or tap Retry.');
            return;
          }

          const cycleStream = new MediaStream([liveTrack]);
          const chunks: Blob[] = [];
          const hadSpeechAtStart = !analyser;
          chunkHadSpeech = hadSpeechAtStart;

          let recorder: MediaRecorder;
          try {
            recorder = preferredMime
              ? new MediaRecorder(cycleStream, { mimeType: preferredMime })
              : new MediaRecorder(cycleStream);
          } catch {
            setEngineStatus('error');
            setErrorText('Could not start audio capture for live captions.');
            return;
          }

          activeRecorder = recorder;
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunks.push(ev.data);
          };
          recorder.onstop = () => {
            if (cancelled) return;
            const spoke = chunkHadSpeech;
            const mime = recorder.mimeType || preferredMime || 'audio/webm';
            const blob = new Blob(chunks, { type: mime });
            if (spoke) {
              void uploadChunk(blob);
            }
            runCycle();
          };

          try {
            recorder.start();
          } catch {
            setEngineStatus('error');
            setErrorText('Could not start microphone recorder for live captions.');
            return;
          }

          cycleTimer = window.setTimeout(() => {
            if (recorder.state !== 'inactive') {
              try {
                recorder.stop();
              } catch {
                // Ignore
              }
            }
          }, 4200);
        };

        runCycle();
      } catch {
        if (!cancelled) {
          setEngineStatus('error');
          setErrorText('Microphone permission denied. Allow mic access and tap Retry.');
        }
      }
    };

    void startAiLoop();
    return cleanup;
  }, [useAiEngine, lang, retryNonce]);

  return {
    engineMode,
    engineStatus,
    errorText,
    toggleEngine,
    retry,
  };
}
