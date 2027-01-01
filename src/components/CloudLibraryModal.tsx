import React, { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  Film,
  Link2,
  Loader2,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { SavedMeetingRecord, SharedRecapRecord } from '../shared/types';
import { deleteCloudMeeting, listCloudMeetings } from '../lib/cloudLibrary';
import { formatElapsed } from '../lib/format';
import { downloadTextFile, sanitizeFilename } from '../lib/notesExport';
import { useAuth } from '../contexts/AuthContext';

interface CloudLibraryModalProps {
  open: boolean;
  onClose: () => void;
  onOpenAuth: () => void;
}

function buildRecordMarkdown(record: SavedMeetingRecord): string {
  const lines = [
    `# ${record.title}`,
    `- Date: ${new Date(record.createdAtMs).toLocaleString()}`,
    `- Room Code: ${record.roomId}`,
    `- Duration: ${formatElapsed(record.durationSec)}`,
    record.participants.length > 0 ? `- Participants: ${record.participants.join(', ')}` : '',
    '',
  ];
  if (record.headline) lines.push(`## ${record.headline}`, '');
  if (record.overview) lines.push(record.overview, '');
  if (record.keyTakeaways.length > 0) {
    lines.push('## Key Takeaways', ...record.keyTakeaways.map((t) => `- ${t}`), '');
  }
  if (record.decisions.length > 0) {
    lines.push('## Decisions', ...record.decisions.map((d) => `- ${d}`), '');
  }
  if (record.actionItems.length > 0) {
    lines.push(
      '## Action Items',
      ...record.actionItems.map((a) => `- **${a.owner}:** ${a.task}${a.due ? ` (${a.due})` : ''}`),
      ''
    );
  }
  if (record.followUpQuestions.length > 0) {
    lines.push('## Follow-Up Questions', ...record.followUpQuestions.map((q) => `- ${q}`), '');
  }
  if (record.transcriptText) {
    lines.push('## Transcript', '', record.transcriptText, '');
  }
  return lines.join('\n');
}

export const CloudLibraryModal: React.FC<CloudLibraryModalProps> = ({
  open,
  onClose,
  onOpenAuth,
}) => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'notes' | 'links'>('notes');
  const [items, setItems] = useState<SavedMeetingRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [sharedItems, setSharedItems] = useState<SharedRecapRecord[]>([]);
  const [sharedLoading, setSharedLoading] = useState(false);
  const [sharedError, setSharedError] = useState('');
  const [deletingShareId, setDeletingShareId] = useState<string | null>(null);
  const [copiedShareId, setCopiedShareId] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !user) return;
    let active = true;
    setLoading(true);
    setErrorMsg('');
    listCloudMeetings(user.uid)
      .then((records) => {
        if (!active) return;
        setItems(records);
        setSelectedId((prev) => prev && records.some((r) => r.id === prev) ? prev : records[0]?.id ?? null);
      })
      .catch(() => {
        if (!active) return;
        setErrorMsg('Could not load saved meetings. Make sure you are signed in with a verified email.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, user]);

  useEffect(() => {
    if (!open || !user || activeTab !== 'links') return;
    let active = true;
    setSharedLoading(true);
    setSharedError('');
    void (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/recaps/mine', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json().catch(() => null)) as {
          recaps?: SharedRecapRecord[];
          error?: string;
        } | null;
        if (!res.ok) throw new Error(data?.error || 'Could not load shared links.');
        if (active) setSharedItems(data?.recaps ?? []);
      } catch (err) {
        if (active) {
          setSharedError(err instanceof Error ? err.message : 'Could not load shared links.');
        }
      } finally {
        if (active) setSharedLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [open, user, activeTab]);

  if (!open) return null;

  const filtered = items.filter((item) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      item.title.toLowerCase().includes(q) ||
      item.headline.toLowerCase().includes(q) ||
      item.roomId.toLowerCase().includes(q) ||
      item.participants.some((p) => p.toLowerCase().includes(q))
    );
  });

  const selected = filtered.find((r) => r.id === selectedId) ?? filtered[0] ?? null;

  const handleDelete = async (record: SavedMeetingRecord) => {
    if (!user) return;
    setDeletingId(record.id);
    setErrorMsg('');
    try {
      await deleteCloudMeeting(user.uid, record.id);
      setItems((prev) => prev.filter((item) => item.id !== record.id));
      if (selectedId === record.id) setSelectedId(null);
    } catch {
      setErrorMsg('Failed to delete saved meeting.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyShareLink = async (shareId: string) => {
    const url = `${window.location.origin}/?recap=${encodeURIComponent(shareId)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedShareId(shareId);
      window.setTimeout(() => setCopiedShareId((curr) => (curr === shareId ? null : curr)), 2000);
    } catch {
      setSharedError('Could not copy link.');
    }
  };

  const handleDeleteShared = async (shareId: string) => {
    if (!user) return;
    setDeletingShareId(shareId);
    setSharedError('');
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/recaps/${encodeURIComponent(shareId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || 'Could not delete shared link.');
      }
      setSharedItems((prev) => prev.filter((item) => item.shareId !== shareId));
    } catch (err) {
      setSharedError(err instanceof Error ? err.message : 'Could not delete shared link.');
    } finally {
      setDeletingShareId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Meeting Cloud Library"
      onClick={onClose}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#141414] dark:text-neutral-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <Cloud className="h-5 w-5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold">Meeting Cloud Library</h2>
              <p className="text-xs text-slate-500 dark:text-neutral-400">
                Saved AI summaries, transcripts, and action items synced to your account
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cloud library"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-neutral-400 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!user ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <Cloud className="h-10 w-10 text-slate-400 dark:text-neutral-500" />
            <h3 className="mt-3 text-base font-semibold">Sign in to access your Cloud Library</h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-neutral-400">
              All your past meeting summaries, transcripts, and action items stay privately saved under your Relay account.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="mt-5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
            >
              Sign in
            </button>
          </div>
        ) : (
          <>
            {/* Tab Switcher */}
            <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-2.5 dark:border-white/10">
              <button
                type="button"
                onClick={() => setActiveTab('notes')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === 'notes'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-neutral-300 dark:hover:bg-white/10'
                }`}
              >
                <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cloud Notes</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('links')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === 'links'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-neutral-300 dark:hover:bg-white/10'
                }`}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Shared Links</span>
                {sharedItems.length > 0 && (
                  <span className="ml-0.5 font-mono text-[10px] opacity-80">
                    ({sharedItems.length})
                  </span>
                )}
              </button>
            </div>

            {activeTab === 'links' ? (
              <div className="min-h-[420px] flex-1 overflow-y-auto p-5">
                {sharedError && (
                  <p className="mb-3 rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-300">
                    {sharedError}
                  </p>
                )}
                {sharedLoading ? (
                  <div className="flex items-center justify-center py-16 text-xs text-slate-500">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading shared recap links…
                  </div>
                ) : sharedItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-16 text-center">
                    <Link2 className="h-9 w-9 text-slate-400 dark:text-neutral-500" />
                    <p className="mt-3 text-sm font-medium text-slate-800 dark:text-neutral-200">
                      No shared recap links yet
                    </p>
                    <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-neutral-400">
                      After any meeting ends, click &ldquo;Publish shareable recap link&rdquo; to share notes and recordings with anyone.
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {sharedItems.map((item) => {
                      const shareHref = `${window.location.origin}/?recap=${encodeURIComponent(item.shareId)}`;
                      return (
                        <li
                          key={item.shareId}
                          className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-white/10 dark:bg-white/[0.03]"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                {item.title}
                              </p>
                              {item.recordingId && (
                                <span className="inline-flex items-center gap-1 rounded-md bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
                                  <Film className="h-2.5 w-2.5" aria-hidden="true" />
                                  Recording
                                </span>
                              )}
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-neutral-400">
                              {new Date(item.createdAt).toLocaleString()} ·{' '}
                              <span className="font-mono">{item.roomId}</span> ·{' '}
                              {formatElapsed(item.durationSec)}
                            </p>
                            {item.summary?.headline && (
                              <p className="mt-1 line-clamp-1 text-xs text-slate-600 dark:text-neutral-300">
                                {item.summary.headline}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleCopyShareLink(item.shareId)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.06] dark:text-neutral-200 dark:hover:bg-white/10"
                            >
                              {copiedShareId === item.shareId ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-500" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                            <a
                              href={shareHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-blue-600 px-2.5 text-xs font-medium text-white hover:bg-blue-500"
                            >
                              <span>Open</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                            <button
                              type="button"
                              onClick={() => void handleDeleteShared(item.shareId)}
                              disabled={deletingShareId === item.shareId}
                              aria-label={`Delete shared recap ${item.title}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-500/30 dark:text-red-400 dark:hover:bg-red-500/10"
                            >
                              {deletingShareId === item.shareId ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            ) : (
              <div className="grid min-h-[420px] flex-1 overflow-hidden md:grid-cols-12">
            {/* Left List */}
            <div className="flex flex-col border-b border-slate-200 md:col-span-5 md:border-b-0 md:border-r dark:border-white/10">
              <div className="p-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search saved meetings…"
                    className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs focus:border-blue-500 focus:outline-none dark:border-white/10 dark:bg-white/[0.04] dark:text-white"
                  />
                </div>
              </div>

              {errorMsg && (
                <p className="mx-3 mb-2 rounded-md bg-red-500/10 px-2.5 py-2 text-xs text-red-600 dark:text-red-300">
                  {errorMsg}
                </p>
              )}

              <div className="flex-1 overflow-y-auto px-2 pb-3">
                {loading ? (
                  <div className="flex items-center justify-center py-12 text-xs text-slate-500">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading library…
                  </div>
                ) : filtered.length === 0 ? (
                  <p className="px-3 py-10 text-center text-xs text-slate-500 dark:text-neutral-400">
                    No saved meetings yet. Click &ldquo;Save to Cloud&rdquo; after any meeting to keep its recap here.
                  </p>
                ) : (
                  <ul className="space-y-1">
                    {filtered.map((item) => {
                      const active = selected?.id === item.id;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedId(item.id)}
                            className={`w-full rounded-lg px-3 py-2.5 text-left transition-colors ${
                              active
                                ? 'bg-blue-600/10 text-blue-900 dark:bg-blue-500/15 dark:text-white'
                                : 'hover:bg-slate-100 dark:hover:bg-white/[0.05]'
                            }`}
                          >
                            <p className="truncate text-xs font-semibold">{item.title}</p>
                            <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-neutral-400">
                              {new Date(item.createdAtMs).toLocaleDateString()} ·{' '}
                              {formatElapsed(item.durationSec)}
                            </p>
                            {item.headline && (
                              <p className="mt-1 line-clamp-1 text-[11px] text-slate-600 dark:text-neutral-300">
                                {item.headline}
                              </p>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>

            {/* Right Detail */}
            <div className="flex flex-col overflow-y-auto p-5 md:col-span-7">
              {selected ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold">{selected.title}</h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-neutral-400">
                        {new Date(selected.createdAtMs).toLocaleString()} ·{' '}
                        <span className="font-mono">{selected.roomId}</span> ·{' '}
                        {formatElapsed(selected.durationSec)}
                      </p>
                      {selected.participants.length > 0 && (
                        <p className="mt-1 inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-neutral-400">
                          <Users className="h-3 w-3" />
                          <span>{selected.participants.join(', ')}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            `${sanitizeFilename(selected.title)}-notes.md`,
                            buildRecordMarkdown(selected),
                            'text/markdown;charset=utf-8'
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium hover:bg-slate-100 dark:border-white/10 dark:hover:bg-white/10"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>.md</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(selected)}
                        disabled={deletingId === selected.id}
                        aria-label="Delete saved meeting"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50 dark:border-red-500/30 dark:text-red-400 dark:hover:bg-red-500/10"
                      >
                        {deletingId === selected.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {(selected.headline || selected.overview) && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 text-xs dark:border-blue-500/25 dark:bg-blue-950/20">
                      {selected.headline && <p className="font-semibold">{selected.headline}</p>}
                      {selected.overview && (
                        <p className="mt-1 leading-relaxed text-slate-700 dark:text-neutral-300">
                          {selected.overview}
                        </p>
                      )}
                    </div>
                  )}

                  {selected.keyTakeaways.length > 0 && (
                    <div className="text-xs">
                      <h4 className="font-semibold">Key Takeaways</h4>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700 dark:text-neutral-300">
                        {selected.keyTakeaways.map((t, i) => (
                          <li key={i}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selected.decisions.length > 0 && (
                    <div className="text-xs">
                      <h4 className="font-semibold">Decisions</h4>
                      <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-700 dark:text-neutral-300">
                        {selected.decisions.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selected.actionItems.length > 0 && (
                    <div className="text-xs">
                      <h4 className="font-semibold">Action Items</h4>
                      <ul className="mt-1 space-y-1 text-slate-700 dark:text-neutral-300">
                        {selected.actionItems.map((a, i) => (
                          <li key={i}>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {a.owner}:
                            </span>{' '}
                            {a.task}
                            {a.due ? <span className="text-slate-500"> · {a.due}</span> : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selected.transcriptText && (
                    <div className="text-xs">
                      <h4 className="font-semibold">Transcript</h4>
                      <pre className="mt-1 max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 font-sans text-[11px] leading-relaxed text-slate-700 dark:border-white/10 dark:bg-black/30 dark:text-neutral-300">
                        {selected.transcriptText}
                      </pre>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-1 items-center justify-center text-xs text-slate-500 dark:text-neutral-400">
                  Select a saved meeting to view its summary and transcript.
                </div>
              )}
            </div>
          </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
