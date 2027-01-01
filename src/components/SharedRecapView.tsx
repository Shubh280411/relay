import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  Film,
  Loader2,
  Search,
  Users,
} from 'lucide-react';
import type { SharedRecapRecord } from '../shared/types';
import type { ThemeMode } from '../lib/storage';
import { formatClockTime, formatElapsed } from '../lib/format';
import { downloadTextFile, sanitizeFilename } from '../lib/notesExport';
import { RelayLogo } from './RelayLogo';
import { ThemeToggle } from './ThemeToggle';

interface SharedRecapViewProps {
  shareId: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onBack: () => void;
}

function buildSharedMarkdown(recap: SharedRecapRecord): string {
  const lines = [
    `# ${recap.title}`,
    `- Shared by: ${recap.ownerName}`,
    `- Date: ${new Date(recap.createdAt).toLocaleString()}`,
    `- Room Code: ${recap.roomId}`,
    `- Duration: ${formatElapsed(recap.durationSec)}`,
    recap.participants.length > 0 ? `- Participants: ${recap.participants.join(', ')}` : '',
    '',
  ];
  if (recap.summary?.headline) {
    lines.push(`## ${recap.summary.headline}`, '');
  }
  if (recap.summary?.overview) {
    lines.push(recap.summary.overview, '');
  }
  if (recap.summary?.keyTakeaways?.length) {
    lines.push('## Key Takeaways', ...recap.summary.keyTakeaways.map((t) => `- ${t}`), '');
  }
  if (recap.summary?.decisions?.length) {
    lines.push('## Decisions', ...recap.summary.decisions.map((d) => `- ${d}`), '');
  }
  if (recap.summary?.actionItems?.length) {
    lines.push(
      '## Action Items',
      ...recap.summary.actionItems.map((a) => `- **${a.owner}:** ${a.task}${a.due ? ` (${a.due})` : ''}`),
      ''
    );
  }
  if (recap.summary?.followUpQuestions?.length) {
    lines.push('## Open Questions', ...recap.summary.followUpQuestions.map((q) => `- ${q}`), '');
  }
  if (recap.transcript.length > 0) {
    lines.push(
      '## Transcript',
      '',
      ...recap.transcript.map((t) => `[${formatClockTime(t.timestamp)}] ${t.label}: ${t.text}`),
      ''
    );
  }
  return lines.join('\n');
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const SharedRecapView: React.FC<SharedRecapViewProps> = ({
  shareId,
  theme,
  onToggleTheme,
  onBack,
}) => {
  const [recap, setRecap] = useState<SharedRecapRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg('');
    fetch(`/api/recaps/${encodeURIComponent(shareId)}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as {
          recap?: SharedRecapRecord;
          error?: string;
        } | null;
        if (!res.ok || !data?.recap) {
          throw new Error(data?.error || 'This recap link could not be found.');
        }
        if (active) setRecap(data.recap);
      })
      .catch((err) => {
        if (active) {
          setErrorMsg(err instanceof Error ? err.message : 'Could not load recap.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shareId]);

  const filteredTranscript = useMemo(() => {
    if (!recap) return [];
    const q = search.trim().toLowerCase();
    if (!q) return recap.transcript;
    return recap.transcript.filter(
      (entry) =>
        entry.text.toLowerCase().includes(q) || entry.label.toLowerCase().includes(q)
    );
  }, [recap, search]);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const isAudioRecording = Boolean(recap?.recordingMimeType?.startsWith('audio/'));
  const recordingUrl = recap?.recordingId
    ? `/api/recordings/${encodeURIComponent(recap.recordingId)}`
    : '';

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#f4f7fb] text-slate-900 dark:bg-[#070b14] dark:text-slate-100">
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="animate-aurora-drift absolute -left-24 top-0 h-[420px] w-[420px] rounded-full bg-blue-400/20 blur-[100px] dark:bg-blue-600/20" />
        <div className="animate-aurora-drift-reverse absolute -right-24 top-28 h-[380px] w-[380px] rounded-full bg-indigo-400/18 blur-[110px] dark:bg-indigo-600/18" />
      </div>

      <header className="glass-header sticky top-0 z-20">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-200 dark:hover:bg-[#1e2736]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Relay Home</span>
            </button>
            <div className="hidden sm:block">
              <RelayLogo size="sm" />
            </div>
          </div>

          <div className="flex items-center gap-2">
            {recap && (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-200 dark:hover:bg-[#1e2736]"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy link'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    downloadTextFile(
                      `${sanitizeFilename(recap.title)}-recap.md`,
                      buildSharedMarkdown(recap),
                      'text/markdown;charset=utf-8'
                    )
                  }
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Download notes</span>
                  <span className="sm:hidden">.md</span>
                </button>
              </>
            )}
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 py-8 sm:py-10">
        {loading ? (
          <div className="glass-surface flex flex-col items-center justify-center rounded-2xl px-6 py-20 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-blue-600 dark:text-blue-400" />
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">
              Loading shared meeting recap…
            </p>
          </div>
        ) : errorMsg || !recap ? (
          <div className="glass-surface mx-auto max-w-lg rounded-2xl p-8 text-center">
            <FileText className="mx-auto h-9 w-9 text-slate-400 dark:text-slate-500" />
            <h1 className="mt-3 text-xl font-bold text-slate-900 dark:text-white">
              Recap unavailable
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              {errorMsg || 'This shareable link may have been deleted by the host.'}
            </p>
            <button
              type="button"
              onClick={onBack}
              className="mt-6 inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 text-sm font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Go to Relay</span>
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Title & Meta Card */}
            <section className="glass-surface rounded-2xl p-6 sm:p-8">
              <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                Shared Meeting Recap · Read-only link
              </p>
              <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
                {recap.title}
              </h1>
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
                <span>Hosted by {recap.ownerName}</span>
                <span>{new Date(recap.createdAt).toLocaleString()}</span>
                <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  {formatElapsed(recap.durationSec)}
                </span>
                <span className="font-mono">{recap.roomId}</span>
              </div>
              {recap.participants.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                  <Users className="mr-1 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span>{recap.participants.join(', ')}</span>
                </div>
              )}
            </section>

            {/* Recording Player */}
            {recordingUrl && (
              <section className="glass-surface rounded-2xl p-5 sm:p-6">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Film className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Cloud Recording
                      </h2>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {recap.recordingName || 'Meeting recording'}
                        {recap.recordingSize ? ` · ${formatFileSize(recap.recordingSize)}` : ''}
                        {recap.recordingDurationSec
                          ? ` · ${formatElapsed(recap.recordingDurationSec)}`
                          : ''}
                      </p>
                    </div>
                  </div>
                  <a
                    href={`${recordingUrl}?download=1`}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-200 dark:hover:bg-[#283448]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download recording</span>
                  </a>
                </div>

                {isAudioRecording ? (
                  <audio
                    controls
                    preload="metadata"
                    src={recordingUrl}
                    className="mt-2 w-full rounded-lg"
                  />
                ) : (
                  <div className="overflow-hidden rounded-xl bg-slate-950">
                    <video
                      controls
                      playsInline
                      preload="metadata"
                      src={recordingUrl}
                      className="max-h-[480px] w-full object-contain"
                    />
                  </div>
                )}
              </section>
            )}

            {/* AI Summary */}
            {recap.summary && (
              <section className="glass-surface space-y-5 rounded-2xl p-6 sm:p-8">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                    {recap.summary.headline || 'Meeting Summary'}
                  </h2>
                  {recap.summary.overview && (
                    <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {recap.summary.overview}
                    </p>
                  )}
                </div>

                <div className="grid gap-6 md:grid-cols-2">
                  {recap.summary.keyTakeaways.length > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Key Takeaways
                      </h3>
                      <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-slate-700 dark:text-slate-300">
                        {recap.summary.keyTakeaways.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {recap.summary.decisions.length > 0 && (
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Decisions
                      </h3>
                      <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-slate-700 dark:text-slate-300">
                        {recap.summary.decisions.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {recap.summary.actionItems.length > 0 && (
                  <div className="border-t border-slate-200/80 pt-5 dark:border-white/10">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Action Items
                    </h3>
                    <ul className="mt-2 space-y-2 text-sm text-slate-700 dark:text-slate-300">
                      {recap.summary.actionItems.map((item, idx) => (
                        <li
                          key={idx}
                          className="rounded-lg border border-slate-200/70 bg-white/60 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/[0.03]"
                        >
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {item.owner}:
                          </span>{' '}
                          {item.task}
                          {item.due ? (
                            <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">
                              · {item.due}
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {recap.summary.followUpQuestions.length > 0 && (
                  <div className="border-t border-slate-200/80 pt-5 dark:border-white/10">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Open Questions
                    </h3>
                    <ul className="mt-2 list-disc space-y-1.5 pl-4 text-sm text-slate-700 dark:text-slate-300">
                      {recap.summary.followUpQuestions.map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>
            )}

            {/* Searchable Transcript */}
            {recap.transcript.length > 0 && (
              <section className="glass-surface rounded-2xl p-6 sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Transcript ({recap.transcript.length})
                  </h2>
                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search transcript…"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="mt-4 max-h-[420px] space-y-3 overflow-y-auto pr-1">
                  {filteredTranscript.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                      No lines matched &ldquo;{search}&rdquo;.
                    </p>
                  ) : (
                    filteredTranscript.map((entry) => (
                      <div
                        key={entry.id}
                        className="rounded-lg border border-slate-200/70 bg-white/60 px-3.5 py-2.5 text-sm dark:border-white/10 dark:bg-white/[0.03]"
                      >
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {entry.label}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {formatClockTime(entry.timestamp)}
                          </span>
                        </div>
                        <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">
                          {entry.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
