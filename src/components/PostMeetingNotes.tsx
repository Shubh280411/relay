import React, { useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Film,
  Link2,
  Loader2,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { MeetingRecap, MeetingSummaryNotes, TranscriptEntry } from '../shared/types';
import { formatClockTime } from '../lib/format';
import {
  blobToBase64,
  buildTranscriptText,
  downloadTextFile,
  formatMeetingNotesMarkdown,
  formatMeetingNotesPlainText,
  sanitizeFilename,
} from '../lib/notesExport';
import { saveMeetingToCloud } from '../lib/cloudLibrary';
import { useAuth } from '../contexts/AuthContext';

interface PostMeetingNotesProps {
  recap: MeetingRecap;
  onUpdateRecap: (next: MeetingRecap) => void;
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_RECORDING_UPLOAD_BYTES = 50 * 1024 * 1024;

function formatBytesShort(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const PostMeetingNotes: React.FC<PostMeetingNotesProps> = ({
  recap,
  onUpdateRecap,
}) => {
  const { user } = useAuth();
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [isSavingCloud, setIsSavingCloud] = useState(false);
  const [savedToCloud, setSavedToCloud] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Shareable recap & cloud recording state
  const recordingInputRef = useRef<HTMLInputElement | null>(null);
  const [attachedRecording, setAttachedRecording] = useState<{
    blob: Blob;
    name: string;
    mimeType: string;
    durationSec: number;
  } | null>(() =>
    recap.recordedBlob
      ? {
          blob: recap.recordedBlob,
          name: `${sanitizeFilename(recap.title || 'meeting')}.webm`,
          mimeType: (recap.recordedMimeType || recap.recordedBlob.type || 'video/webm').split(';')[0],
          durationSec: recap.recordedDurationSec || recap.durationSec || 0,
        }
      : null
  );
  const [isPublishingShare, setIsPublishingShare] = useState(false);
  const [publishStage, setPublishStage] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [shareError, setShareError] = useState('');
  const [shareCopied, setShareCopied] = useState(false);

  const hasContent = recap.transcript.length > 0 || recap.chatMessages.length > 0;

  const handleUploadAudio = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg('Audio file exceeds the 10 MB limit.');
      return;
    }

    setErrorMsg('');
    setIsTranscribing(true);
    try {
      const audioBase64 = await blobToBase64(file);
      const res = await fetch('/api/ai/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audioBase64,
          mimeType: file.type || 'audio/webm',
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        transcript?: string;
        error?: string;
      } | null;
      if (!res.ok) throw new Error(data?.error || 'Could not transcribe recording.');

      const text = (data?.transcript || '').trim();
      if (!text) {
        setErrorMsg('No clear speech detected in that file.');
        return;
      }

      const nextEntry: TranscriptEntry = {
        id: crypto.randomUUID(),
        timestamp: Date.now(),
        source: 'upload',
        label: file.name.slice(0, 36),
        text,
      };
      onUpdateRecap({
        ...recap,
        transcript: [...recap.transcript, nextEntry],
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Transcription failed.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleGenerateSummary = async () => {
    const transcriptText = buildTranscriptText(recap.transcript);
    if (!transcriptText && recap.chatMessages.length === 0) {
      setErrorMsg('Upload a meeting audio clip or include chat messages to generate a summary.');
      return;
    }

    setErrorMsg('');
    setIsSummarizing(true);
    try {
      const res = await fetch('/api/ai/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomTitle: recap.title,
          transcript: transcriptText,
          chatMessages: recap.chatMessages.map((m) => ({
            senderName: m.senderName,
            text: m.text,
          })),
          participants: recap.participants,
          durationSec: recap.durationSec,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        summary?: MeetingSummaryNotes;
        error?: string;
      } | null;
      if (!res.ok || !data?.summary) {
        throw new Error(data?.error || 'Could not generate AI summary.');
      }

      onUpdateRecap({ ...recap, summary: data.summary });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Summarization failed.');
    } finally {
      setIsSummarizing(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(formatMeetingNotesMarkdown(recap));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setErrorMsg('Could not copy notes.');
    }
  };

  const handleDownloadMd = () => {
    downloadTextFile(
      `${sanitizeFilename(recap.title)}-takeaways.md`,
      formatMeetingNotesMarkdown(recap),
      'text/markdown;charset=utf-8'
    );
  };

  const handleDownloadTxt = () => {
    downloadTextFile(
      `${sanitizeFilename(recap.title)}-takeaways.txt`,
      formatMeetingNotesPlainText(recap),
      'text/plain;charset=utf-8'
    );
  };

  const handleSaveToCloud = async () => {
    if (!user) {
      setErrorMsg('Sign in with a verified email to save meetings to your Cloud Library.');
      return;
    }
    setErrorMsg('');
    setIsSavingCloud(true);
    try {
      await saveMeetingToCloud(user.uid, recap);
      setSavedToCloud(true);
    } catch {
      setErrorMsg('Could not save meeting to Cloud Library.');
    } finally {
      setIsSavingCloud(false);
    }
  };

  const handleSelectRecording = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_RECORDING_UPLOAD_BYTES) {
      setShareError('Recording exceeds the 50 MB cloud storage limit.');
      return;
    }
    const baseMime = (file.type || '').split(';')[0].toLowerCase();
    const inferredMime =
      baseMime ||
      (file.name.toLowerCase().endsWith('.mp4')
        ? 'video/mp4'
        : file.name.toLowerCase().endsWith('.mp3')
          ? 'audio/mpeg'
          : file.name.toLowerCase().endsWith('.wav')
            ? 'audio/wav'
            : file.name.toLowerCase().endsWith('.m4a')
              ? 'audio/mp4'
              : file.name.toLowerCase().endsWith('.ogg')
                ? 'audio/ogg'
                : 'video/webm');
    setShareError('');
    setShareUrl('');
    setAttachedRecording({
      blob: file,
      name: file.name.slice(0, 80),
      mimeType: inferredMime,
      durationSec: recap.durationSec || 0,
    });
  };

  const handlePublishShareLink = async () => {
    if (!user) {
      setShareError('Sign in first to publish a shareable recap link.');
      return;
    }
    setShareError('');
    setIsPublishingShare(true);
    try {
      const token = await user.getIdToken();
      let recordingId: string | undefined;

      if (attachedRecording) {
        setPublishStage('Uploading recording…');
        const uploadRes = await fetch('/api/recaps/recording', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': attachedRecording.mimeType || 'video/webm',
            'X-File-Name': encodeURIComponent(attachedRecording.name),
            'X-Duration-Sec': String(Math.round(attachedRecording.durationSec || 0)),
          },
          body: attachedRecording.blob,
        });
        const uploadData = (await uploadRes.json().catch(() => null)) as {
          recordingId?: string;
          error?: string;
        } | null;
        if (!uploadRes.ok || !uploadData?.recordingId) {
          throw new Error(uploadData?.error || 'Could not upload recording.');
        }
        recordingId = uploadData.recordingId;
      }

      setPublishStage('Creating share link…');
      const recapRes = await fetch('/api/recaps', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          roomId: recap.roomId,
          title: recap.title,
          durationSec: recap.durationSec,
          participants: recap.participants,
          summary: recap.summary,
          transcript: recap.transcript,
          ...(recordingId ? { recordingId } : {}),
        }),
      });
      const recapData = (await recapRes.json().catch(() => null)) as {
        recap?: { shareId: string };
        error?: string;
      } | null;
      if (!recapRes.ok || !recapData?.recap?.shareId) {
        throw new Error(recapData?.error || 'Could not publish shareable link.');
      }

      const url = `${window.location.origin}/?recap=${encodeURIComponent(recapData.recap.shareId)}`;
      setShareUrl(url);
    } catch (err) {
      setShareError(err instanceof Error ? err.message : 'Failed to publish recap link.');
    } finally {
      setIsPublishingShare(false);
      setPublishStage('');
    }
  };

  const handleCopyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      setShareError('Could not copy link.');
    }
  };

  return (
    <div className="mt-6 space-y-4 border-t border-slate-200 pt-6 text-left dark:border-white/10">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            AI Meeting Notes & Takeaways
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {recap.transcript.length} transcript item{recap.transcript.length === 1 ? '' : 's'} ·{' '}
            {recap.chatMessages.length} chat message{recap.chatMessages.length === 1 ? '' : 's'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isTranscribing}
          className="inline-flex min-h-[34px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-200 dark:hover:bg-[#283448]"
        >
          {isTranscribing ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Upload className="h-3.5 w-3.5" />
          )}
          <span>{isTranscribing ? 'Transcribing…' : 'Upload audio'}</span>
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.webm,.mp3,.wav,.m4a,.ogg"
          onChange={(e) => void handleUploadAudio(e)}
          className="hidden"
        />
      </div>

      {errorMsg && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">
          {errorMsg}
        </p>
      )}

      {recap.summary && (
        <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-xs dark:border-blue-500/25 dark:bg-blue-950/25">
          <div>
            <p className="font-semibold text-slate-900 dark:text-white">{recap.summary.headline}</p>
            {recap.summary.overview && (
              <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">
                {recap.summary.overview}
              </p>
            )}
          </div>

          {recap.summary.keyTakeaways.length > 0 && (
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">Key Takeaways</h3>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                {recap.summary.keyTakeaways.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {recap.summary.decisions.length > 0 && (
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">Decisions</h3>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                {recap.summary.decisions.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {recap.summary.actionItems.length > 0 && (
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">Action Items</h3>
              <ul className="mt-1 space-y-1 text-slate-700 dark:text-slate-300">
                {recap.summary.actionItems.map((item, idx) => (
                  <li key={idx}>
                    <span className="font-semibold text-slate-900 dark:text-white">{item.owner}:</span>{' '}
                    {item.task}
                    {item.due ? <span className="text-slate-500 dark:text-slate-400"> · {item.due}</span> : null}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {recap.summary.followUpQuestions.length > 0 && (
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-slate-100">Open Questions</h3>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700 dark:text-slate-300">
                {recap.summary.followUpQuestions.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {!recap.summary && recap.transcript.length > 0 && (
        <div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-white/10 dark:bg-[#0b0f17]">
          {recap.transcript.map((entry) => (
            <div key={entry.id}>
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {entry.label}{' '}
                <span className="font-mono text-[10px] font-normal text-slate-500">
                  {formatClockTime(entry.timestamp)}
                </span>
              </span>
              <p className="text-slate-600 dark:text-slate-400">{entry.text}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => void handleGenerateSummary()}
          disabled={isSummarizing || !hasContent}
          className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-40 dark:bg-blue-600 dark:hover:bg-blue-500"
        >
          {isSummarizing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Summarizing…</span>
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              <span>{recap.summary ? 'Regenerate Summary' : 'Generate AI Summary'}</span>
            </>
          )}
        </button>

        {(recap.summary || recap.transcript.length > 0) && (
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-200 dark:hover:bg-[#283448]"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadMd}
              className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-200 dark:hover:bg-[#283448]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>.md</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadTxt}
              className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-200 dark:hover:bg-[#283448]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>.txt</span>
            </button>
          </div>
        )}
      </div>

      {user && (
        <button
          type="button"
          onClick={() => void handleSaveToCloud()}
          disabled={isSavingCloud || savedToCloud}
          className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-70 dark:border-blue-500/30 dark:bg-blue-950/30 dark:text-blue-300 dark:hover:bg-blue-950/50"
        >
          {isSavingCloud ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : savedToCloud ? (
            <Check className="h-3.5 w-3.5 text-emerald-500" />
          ) : (
            <Cloud className="h-3.5 w-3.5" />
          )}
          <span>
            {savedToCloud
              ? 'Saved to Cloud Library'
              : isSavingCloud
                ? 'Saving to Cloud Library…'
                : 'Save recap & notes to Cloud Library'}
          </span>
        </button>
      )}

      {/* Cloud Recording & Shareable Recap Link */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-white/10 dark:bg-white/[0.03]">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
              <Link2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span>Shareable Recap & Cloud Recording</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Create a read-only link with AI notes, transcript, and optional recording (up to 50 MB).
            </p>
          </div>
          <button
            type="button"
            onClick={() => recordingInputRef.current?.click()}
            disabled={isPublishingShare}
            className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-200 dark:hover:bg-[#283448]"
          >
            <Film className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{attachedRecording ? 'Change clip' : 'Attach recording'}</span>
          </button>
          <input
            ref={recordingInputRef}
            type="file"
            accept="video/webm,video/mp4,audio/webm,audio/mp4,audio/mpeg,audio/ogg,audio/wav,.webm,.mp4,.m4a,.mp3,.ogg,.wav"
            onChange={handleSelectRecording}
            className="hidden"
          />
        </div>

        {attachedRecording && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] dark:border-white/10 dark:bg-[#0b0f17]">
            <div className="min-w-0 truncate text-slate-700 dark:text-slate-300">
              <span className="font-medium text-slate-900 dark:text-white">{attachedRecording.name}</span>{' '}
              <span className="text-slate-500">({formatBytesShort(attachedRecording.blob.size)})</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setAttachedRecording(null);
                setShareUrl('');
              }}
              aria-label="Remove attached recording"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {shareError && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300" role="alert">
            {shareError}
          </p>
        )}

        {shareUrl ? (
          <div className="space-y-2">
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 dark:border-emerald-500/30 dark:bg-emerald-950/25">
              <input
                type="text"
                readOnly
                value={shareUrl}
                aria-label="Shareable recap link"
                className="min-w-0 flex-1 bg-transparent font-mono text-[11px] text-emerald-900 focus:outline-none dark:text-emerald-200"
              />
              <button
                type="button"
                onClick={() => void handleCopyShareUrl()}
                className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-md bg-emerald-700 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                {shareCopied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{shareCopied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400">
                Anyone with this link can view it. Manage it in Library → Shared Links.
              </span>
              <a
                href={shareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1 font-medium text-blue-700 hover:underline dark:text-blue-400"
              >
                <span>Open recap</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void handlePublishShareLink()}
            disabled={isPublishingShare || !user}
            className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            {isPublishingShare ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{publishStage || 'Publishing…'}</span>
              </>
            ) : (
              <>
                <Link2 className="h-3.5 w-3.5" />
                <span>
                  {!user
                    ? 'Sign in to publish shareable link'
                    : attachedRecording
                      ? 'Upload recording & create share link'
                      : 'Publish shareable recap link'}
                </span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
};
