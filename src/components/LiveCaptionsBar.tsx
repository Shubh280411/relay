import React from 'react';
import { Languages, MicOff, RefreshCw, Sparkles, Subtitles, X } from 'lucide-react';
import type { CaptionEvent } from '../shared/types';

export type CaptionEngineStatus =
  | 'idle'
  | 'listening'
  | 'ai-listening'
  | 'ai-processing'
  | 'muted'
  | 'audience'
  | 'error';

interface LiveCaptionsBarProps {
  captions: CaptionEvent[];
  lang: 'en-US' | 'hi-IN';
  translateTo: 'none' | 'en' | 'hi';
  engineMode: 'auto' | 'ai';
  engineStatus: CaptionEngineStatus;
  errorText?: string;
  onChangeLang: (lang: 'en-US' | 'hi-IN') => void;
  onChangeTranslate: (target: 'none' | 'en' | 'hi') => void;
  onToggleEngine: () => void;
  onRetry: () => void;
  onClose: () => void;
}

export const LiveCaptionsBar: React.FC<LiveCaptionsBarProps> = ({
  captions,
  lang,
  translateTo,
  engineMode,
  engineStatus,
  errorText,
  onChangeLang,
  onChangeTranslate,
  onToggleEngine,
  onRetry,
  onClose,
}) => {
  const recent = captions.slice(-2);

  const statusBadge = () => {
    if (engineStatus === 'muted') {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
          <MicOff className="h-2.5 w-2.5" aria-hidden="true" />
          Muted
        </span>
      );
    }
    if (engineStatus === 'audience') {
      return (
        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-neutral-300">
          Viewer
        </span>
      );
    }
    if (engineStatus === 'ai-listening' || engineStatus === 'ai-processing') {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
          <span className={`h-1.5 w-1.5 rounded-full bg-sky-400 ${engineStatus === 'ai-processing' ? 'animate-ping' : 'animate-pulse'}`} />
          {engineStatus === 'ai-processing' ? 'AI transcribing…' : 'AI Live'}
        </span>
      );
    }
    if (engineStatus === 'error') {
      return (
        <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-medium text-red-300">
          Issue
        </span>
      );
    }
    if (engineStatus === 'listening') {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
          Live
        </span>
      );
    }
    return null;
  };

  return (
    <div className="pointer-events-auto z-20 mx-auto mb-1.5 w-full max-w-3xl shrink-0 px-2 sm:px-3">
      <div className="rounded-xl border border-white/12 bg-black/90 px-3 py-2 text-white shadow-2xl backdrop-blur-md sm:px-4 sm:py-2.5">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-1.5">
          <div className="flex items-center gap-2 text-[11px] font-medium text-neutral-300">
            <Subtitles className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            <span>Live Captions</span>
            {statusBadge()}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleEngine}
              title={
                engineMode === 'ai'
                  ? 'Using Gemini AI live transcription (works on all browsers & phones)'
                  : 'Auto mode uses fast browser speech with automatic AI fallback'
              }
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                engineMode === 'ai'
                  ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                  : 'border-white/15 bg-white/[0.06] text-neutral-300 hover:bg-white/[0.12]'
              }`}
            >
              <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
              <span>{engineMode === 'ai' ? 'AI Mode' : 'Auto'}</span>
            </button>

            <select
              value={lang}
              onChange={(e) => onChangeLang(e.target.value as 'en-US' | 'hi-IN')}
              aria-label="Caption spoken language"
              className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-neutral-200 focus:outline-none"
            >
              <option value="en-US" className="bg-[#181818]">Speak: English</option>
              <option value="hi-IN" className="bg-[#181818]">Speak: Hindi</option>
            </select>

            <div className="flex items-center gap-1 rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5">
              <Languages className="h-3 w-3 text-blue-300" aria-hidden="true" />
              <select
                value={translateTo}
                onChange={(e) => onChangeTranslate(e.target.value as 'none' | 'en' | 'hi')}
                aria-label="Translate captions"
                className="bg-transparent text-[11px] text-neutral-200 focus:outline-none"
              >
                <option value="none" className="bg-[#181818]">No translate</option>
                <option value="en" className="bg-[#181818]">→ English</option>
                <option value="hi" className="bg-[#181818]">→ Hindi</option>
              </select>
            </div>

            {engineStatus === 'error' && (
              <button
                type="button"
                onClick={onRetry}
                aria-label="Retry live captions"
                className="inline-flex items-center gap-1 rounded border border-amber-400/40 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/30"
              >
                <RefreshCw className="h-2.5 w-2.5" aria-hidden="true" />
                Retry
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Turn off live captions"
              className="rounded p-0.5 text-neutral-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="min-h-[30px] space-y-1 text-sm leading-snug">
          {engineStatus === 'error' && errorText && (
            <p className="text-xs text-amber-200">{errorText}</p>
          )}
          {recent.length === 0 ? (
            engineStatus !== 'error' && (
              <p className="text-xs text-neutral-400">
                {engineStatus === 'muted'
                  ? 'Your mic is muted — unmute to caption your speech (others’ captions still show here).'
                  : engineStatus === 'audience'
                    ? 'Listening for speakers’ captions…'
                    : engineStatus === 'ai-listening' || engineStatus === 'ai-processing'
                      ? 'Speak normally — AI captions update every few seconds.'
                      : 'Listening for speech… speak clearly into your microphone.'}
              </p>
            )
          ) : (
            recent.map((cap) => (
              <div key={cap.id} className="leading-snug">
                <span className="mr-1.5 text-xs font-semibold text-emerald-300">
                  {cap.senderName}:
                </span>
                <span className={cap.isFinal ? 'text-white' : 'text-neutral-300'}>
                  {cap.text}
                </span>
                {cap.translatedText && (
                  <p className="mt-0.5 text-xs italic text-blue-200">{cap.translatedText}</p>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
