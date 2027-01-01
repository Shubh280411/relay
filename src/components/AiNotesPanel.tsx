import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Loader2,
  Mic,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  ChatMessage,
  MeetingSummaryNotes,
  TranscriptEntry,
} from '../shared/types';
import { formatClockTime, formatElapsed } from '../lib/format';
import {
  blobToBase64,
  buildTranscriptText,
  downloadTextFile,
  formatMeetingNotesMarkdown,
  formatMeetingNotesPlainText,
  sanitizeFilename,
} from '../lib/notesExport';

interface AiNotesPanelProps {
  roomId: string;
  roomTitle: string;
  durationSec: number;
  participants: string[];
  chatMessages: ChatMessage[];
  localStream: MediaStream | null;
  remoteStreams: Record<string, MediaStream>;
  transcript: TranscriptEntry[];
  summary: MeetingSummaryNotes | null;
  onAddEntry: (entry: TranscriptEntry) => void;
  onDeleteEntry: (id: string) => void;
  onSummaryChange: (summary: MeetingSummaryNotes | null) => void;
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const AiNotesPanel: React.FC<AiNotesPanelProps> = ({
  roomId,
  roomTitle,
  durationSec,
  participants,
  chatMessages,
  localStream,
  remoteStreams,
  transcript,
  summary,
  onAddEntry,
  onDeleteEntry,
  onSummaryChange,
}) => {
  const [isCapturing, setIsCapturing] = useState(false);
  const [captureSec, setCaptureSec] = useState(0);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [includeChat, setIncludeChat] = useState(true);
  const [noteDraft, setNoteDraft] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const tempMicStreamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cleanupCapture = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (tempMicStreamRef.current) {
      tempMicStreamRef.current.getTracks().forEach((t) => t.stop());
      tempMicStreamRef.current = null;
    }
    recorderRef.current = null;
    setIsCapturing(false);
    setCaptureSec(0);
  };

  useEffect(() => {
    return () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      cleanupCapture();
    };
  }, []);

  const transcribeBlob = async (blob: Blob, source: 'recording' | 'upload', label: string) => {
    if (blob.size === 0) {
      setErrorMsg('No audio was captured. Please try again.');
      return;
    }
    if (blob.size > MAX_UPLOAD_BYTES) {
      setErrorMsg('Audio clip exceeds the 10 MB limit. Try recording a shorter segment.');
      return;
    }

    setErrorMsg('');
    setIsTranscribing(true);
    try {
      const audioBase64 = await blobToBase64(blob);
      const res = await fetch('/api/ai/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: blob.type || 'audio/webm',
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        transcript?: string;
        error?: string;
      } | null;

      if (!res.ok) {
        throw new Error(data?.error || 'Could not transcribe audio.');
      }

      const text = (data?.transcript || '').trim();
      if (!text) {
        setErrorMsg('No clear speech was detected in that clip.');
        return;
      }

      onAddEntry({
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        source,
        label,
        text,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Transcription failed.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleToggleCapture = async () => {
    if (isCapturing && recorderRef.current) {
      recorderRef.current.stop();
      return;
    }

    setErrorMsg('');
    try {
      const audioCtx = new AudioContext();
      audioCtxRef.current = audioCtx;
      const dest = audioCtx.createMediaStreamDestination();
      let connectedTracks = 0;

      // Connect local mic track if available, otherwise request temporary mic stream
      const existingLocalAudio = localStream?.getAudioTracks().find((t) => t.readyState === 'live');
      if (existingLocalAudio) {
        const src = audioCtx.createMediaStreamSource(new MediaStream([existingLocalAudio]));
        src.connect(dest);
        connectedTracks += 1;
      } else {
        try {
          const micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          tempMicStreamRef.current = micStream;
          const src = audioCtx.createMediaStreamSource(micStream);
          src.connect(dest);
          connectedTracks += 1;
        } catch {
          // Proceed if remote tracks exist
        }
      }

      // Mix all live remote participants' audio
      Object.values(remoteStreams).forEach((stream) => {
        const track = stream.getAudioTracks().find((t) => t.readyState === 'live');
        if (track) {
          const src = audioCtx.createMediaStreamSource(new MediaStream([track]));
          src.connect(dest);
          connectedTracks += 1;
        }
      });

      if (connectedTracks === 0) {
        cleanupCapture();
        setErrorMsg('No active microphone or meeting audio detected. Allow mic access or upload an audio clip.');
        return;
      }

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : 'audio/mp4';

      const recorder = new MediaRecorder(dest.stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mimeType });
        const clipDuration = captureSec;
        cleanupCapture();
        void transcribeBlob(
          blob,
          'recording',
          `Audio clip${clipDuration > 0 ? ` (${formatElapsed(clipDuration)})` : ''}`
        );
      };

      recorder.start(1000);
      recorderRef.current = recorder;
      setIsCapturing(true);
      setCaptureSec(0);
      timerRef.current = window.setInterval(() => {
        setCaptureSec((prev) => prev + 1);
      }, 1000);
    } catch {
      cleanupCapture();
      setErrorMsg('Could not start audio capture in this browser.');
    }
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    void transcribeBlob(file, 'upload', file.name.slice(0, 36));
  };

  const handleAddNote = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = noteDraft.trim();
    if (!cleaned) return;
    onAddEntry({
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      source: 'note',
      label: 'Note',
      text: cleaned,
    });
    setNoteDraft('');
  };

  const handleSummarize = async () => {
    const transcriptText = buildTranscriptText(transcript);
    const relevantChat = includeChat ? chatMessages : [];
    if (!transcriptText && relevantChat.length === 0) {
      setErrorMsg('Record audio, upload a clip, add a note, or enable chat messages first.');
      return;
    }

    setErrorMsg('');
    setIsSummarizing(true);
    try {
      const res = await fetch('/api/ai/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomTitle,
          transcript: transcriptText,
          chatMessages: relevantChat.map((m) => ({
            senderName: m.senderName,
            text: m.text,
          })),
          participants,
          durationSec,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        summary?: MeetingSummaryNotes;
        error?: string;
      } | null;

      if (!res.ok || !data?.summary) {
        throw new Error(data?.error || 'Could not generate AI summary.');
      }

      onSummaryChange(data.summary);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Summarization failed.');
    } finally {
      setIsSummarizing(false);
    }
  };

  const getExportParams = () => ({
    title: roomTitle,
    roomId,
    durationSec,
    participants,
    summary,
    transcript,
  });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatMeetingNotesMarkdown(getExportParams()));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMsg('Could not copy to clipboard.');
    }
  };

  const handleDownloadMd = () => {
    downloadTextFile(
      `${sanitizeFilename(roomTitle)}-notes.md`,
      formatMeetingNotesMarkdown(getExportParams()),
      'text/markdown;charset=utf-8'
    );
  };

  const handleDownloadTxt = () => {
    downloadTextFile(
      `${sanitizeFilename(roomTitle)}-notes.txt`,
      formatMeetingNotesPlainText(getExportParams()),
      'text/plain;charset=utf-8'
    );
  };

  const canSummarize = transcript.length > 0 || (includeChat && chatMessages.length > 0);
  const canExport = Boolean(summary) || transcript.length > 0;

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Capture & Upload Controls */}
      <div className="space-y-2.5 border-b border-white/10 p-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleToggleCapture()}
            disabled={isTranscribing}
            className={`inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-colors disabled:opacity-50 ${
              isCapturing
                ? 'bg-red-600 text-white hover:bg-red-700'
                : 'bg-blue-700 text-white hover:bg-blue-600'
            }`}
          >
            {isCapturing ? (
              <>
                <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                <span className="font-mono tabular-nums">Stop & Transcribe ({formatElapsed(captureSec)})</span>
              </>
            ) : (
              <>
                <Mic className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Transcribe Audio</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isCapturing || isTranscribing}
            title="Upload audio clip to transcribe (max 10 MB)"
            aria-label="Upload audio clip"
            className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg border border-white/15 bg-white/5 text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-40"
          >
            <Upload className="h-4 w-4" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.webm,.mp3,.wav,.m4a,.ogg"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        <form onSubmit={handleAddNote} className="flex items-center gap-1.5">
          <input
            type="text"
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="Add a quick note…"
            maxLength={500}
            className="min-h-[34px] flex-1 rounded-lg border border-white/15 bg-[#0b0f17] px-2.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!noteDraft.trim()}
            aria-label="Add note"
            className="inline-flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20 disabled:opacity-35"
          >
            <Plus className="h-4 w-4" />
          </button>
        </form>

        <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-400">
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input
              type="checkbox"
              checked={includeChat}
              onChange={(e) => setIncludeChat(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-500 bg-transparent text-blue-600 focus:ring-blue-500"
            />
            <span>Include room chat ({chatMessages.length})</span>
          </label>
          <span className="font-mono tabular-nums">{transcript.length} items</span>
        </div>

        {isTranscribing && (
          <p className="flex items-center gap-1.5 text-xs text-blue-300" role="status">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <span>Transcribing audio with Gemini…</span>
          </p>
        )}

        {errorMsg && (
          <p className="rounded-md bg-red-950/60 px-2.5 py-1.5 text-xs text-red-300" role="alert">
            {errorMsg}
          </p>
        )}
      </div>

      {/* Scrollable Summary + Transcript */}
      <div className="flex-1 space-y-4 overflow-y-auto p-3">
        {summary && (
          <section className="space-y-2.5 rounded-xl border border-blue-500/25 bg-blue-950/25 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-blue-300">AI Summary</p>
                <h3 className="text-xs font-semibold text-white">{summary.headline}</h3>
              </div>
              <span className="shrink-0 font-mono text-[10px] text-slate-400">
                {formatClockTime(summary.generatedAt)}
              </span>
            </div>

            {summary.overview && (
              <p className="text-xs leading-relaxed text-slate-200">{summary.overview}</p>
            )}

            {summary.keyTakeaways.length > 0 && (
              <div>
                <h4 className="text-[11px] font-semibold text-slate-200">Key Takeaways</h4>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-300">
                  {summary.keyTakeaways.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {summary.decisions.length > 0 && (
              <div>
                <h4 className="text-[11px] font-semibold text-slate-200">Decisions</h4>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-300">
                  {summary.decisions.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            {summary.actionItems.length > 0 && (
              <div>
                <h4 className="text-[11px] font-semibold text-slate-200">Action Items</h4>
                <ul className="mt-1 space-y-1 text-xs text-slate-300">
                  {summary.actionItems.map((item, idx) => (
                    <li key={idx} className="rounded bg-black/25 px-2 py-1">
                      <span className="font-semibold text-white">{item.owner}:</span> {item.task}
                      {item.due ? <span className="text-slate-400"> · {item.due}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {summary.followUpQuestions.length > 0 && (
              <div>
                <h4 className="text-[11px] font-semibold text-slate-200">Open Questions</h4>
                <ul className="mt-1 list-disc space-y-1 pl-4 text-xs text-slate-300">
                  {summary.followUpQuestions.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        {transcript.length === 0 && !summary ? (
          <div className="py-8 text-center">
            <p className="text-xs font-medium text-slate-300">No transcript yet</p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              Capture meeting audio, upload a recording, or jot down notes to generate AI takeaways.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {transcript.map((entry) => (
              <article key={entry.id} className="group rounded-lg border border-white/10 bg-white/5 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] font-semibold text-slate-200">
                    {entry.label}
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                      {formatClockTime(entry.timestamp)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteEntry(entry.id)}
                      aria-label="Remove entry"
                      className="rounded p-0.5 text-slate-500 opacity-0 transition-opacity hover:bg-white/10 hover:text-red-300 focus-visible:opacity-100 group-hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-300">
                  {entry.text}
                </p>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Footer Actions: Summarize + Export */}
      <div className="space-y-2 border-t border-white/10 p-3">
        <button
          type="button"
          onClick={() => void handleSummarize()}
          disabled={isSummarizing || !canSummarize}
          className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-100 px-3 text-xs font-semibold text-slate-900 transition-colors hover:bg-white disabled:opacity-40"
        >
          {isSummarizing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              <span>Summarizing…</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{summary ? 'Regenerate AI Summary' : 'Generate AI Summary'}</span>
            </>
          )}
        </button>

        {canExport && (
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex min-h-[32px] items-center justify-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/10"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadMd}
              className="inline-flex min-h-[32px] items-center justify-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/10"
            >
              <Download className="h-3 w-3" />
              <span>.md</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadTxt}
              className="inline-flex min-h-[32px] items-center justify-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 text-[11px] font-medium text-slate-200 transition-colors hover:bg-white/10"
            >
              <Download className="h-3 w-3" />
              <span>.txt</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
