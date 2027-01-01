import React, { useState } from 'react';
import { BarChart3, Check, Plus, Trash2 } from 'lucide-react';
import type { PollSummary } from '../shared/types';
import { formatClockTime } from '../lib/format';

interface PollsPanelProps {
  polls: PollSummary[];
  myVotes: Record<string, string[]>;
  isHost: boolean;
  onCreatePoll: (question: string, options: string[], allowMultiple: boolean) => void;
  onVote: (pollId: string, optionId: string) => void;
  onClosePoll: (pollId: string) => void;
}

export const PollsPanel: React.FC<PollsPanelProps> = ({
  polls,
  myVotes,
  isHost,
  onCreatePoll,
  onVote,
  onClosePoll,
}) => {
  const [showComposer, setShowComposer] = useState(false);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [formError, setFormError] = useState('');

  const handleOptionChange = (index: number, value: string) => {
    setOptions((prev) => prev.map((opt, i) => (i === index ? value : opt)));
    if (formError) setFormError('');
  };

  const handleAddOption = () => {
    if (options.length >= 6) return;
    setOptions((prev) => [...prev, '']);
  };

  const handleRemoveOption = (index: number) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const cleanQuestion = question.trim();
    const uniqueOptions: string[] = [];
    const seen = new Set<string>();
    for (const raw of options) {
      const text = raw.trim();
      if (!text) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      uniqueOptions.push(text);
    }

    if (!cleanQuestion) {
      setFormError('Enter a poll question.');
      return;
    }
    if (uniqueOptions.length < 2) {
      setFormError('Add at least two unique options.');
      return;
    }

    onCreatePoll(cleanQuestion, uniqueOptions, allowMultiple);
    setQuestion('');
    setOptions(['', '']);
    setAllowMultiple(false);
    setFormError('');
    setShowComposer(false);
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {/* Host composer header / toggle */}
      {isHost && (
        <div className="border-b border-white/10 p-3">
          {!showComposer ? (
            <button
              type="button"
              onClick={() => setShowComposer(true)}
              className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 text-xs font-medium text-white transition-colors hover:bg-blue-600"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Create live poll</span>
            </button>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label htmlFor="poll-question" className="block text-[11px] font-medium text-slate-300">
                  Question
                </label>
                <input
                  id="poll-question"
                  type="text"
                  value={question}
                  onChange={(e) => {
                    setQuestion(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="Ask everyone a question…"
                  maxLength={200}
                  className="mt-1 min-h-[36px] w-full rounded-lg border border-white/15 bg-[#0b0f17] px-2.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11px] font-medium text-slate-300">Options</span>
                {options.map((opt, index) => (
                  <div key={index} className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => handleOptionChange(index, e.target.value)}
                      placeholder={`Option ${index + 1}`}
                      maxLength={80}
                      className="min-h-[34px] flex-1 rounded-lg border border-white/15 bg-[#0b0f17] px-2.5 text-xs text-white placeholder:text-slate-500 focus:border-blue-500 focus:outline-none"
                    />
                    {options.length > 2 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveOption(index)}
                        aria-label={`Remove option ${index + 1}`}
                        className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}

                {options.length < 6 && (
                  <button
                    type="button"
                    onClick={handleAddOption}
                    className="inline-flex items-center gap-1 pt-1 text-[11px] font-medium text-blue-400 hover:text-blue-300"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>Add option</span>
                  </button>
                )}
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-slate-300">
                <input
                  type="checkbox"
                  checked={allowMultiple}
                  onChange={(e) => setAllowMultiple(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-500 bg-transparent text-blue-600 focus:ring-blue-500"
                />
                <span>Allow multiple choices</span>
              </label>

              {formError && (
                <p className="text-[11px] text-red-400" role="alert">
                  {formError}
                </p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  className="flex-1 rounded-lg bg-blue-700 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-600"
                >
                  Launch poll
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowComposer(false);
                    setFormError('');
                  }}
                  className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Polls list */}
      <div className="flex-1 space-y-4 overflow-y-auto p-3">
        {polls.length === 0 ? (
          <div className="py-10 text-center">
            <BarChart3 className="mx-auto h-7 w-7 text-slate-500" aria-hidden="true" />
            <p className="mt-2.5 text-sm font-medium text-slate-300">No polls yet</p>
            <p className="mt-1 text-xs text-slate-500">
              {isHost
                ? 'Launch a poll to collect live answers from everyone in the room.'
                : 'When the host launches a poll, you can vote here in real time.'}
            </p>
          </div>
        ) : (
          polls.map((poll) => {
            const totalOptionVotes = poll.options.reduce((sum, opt) => sum + opt.voteCount, 0);
            const selectedIds = myVotes[poll.id] ?? [];

            return (
              <article
                key={poll.id}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold leading-snug text-white">
                    {poll.question}
                  </p>
                </div>

                <p className="mt-1 text-[11px] text-slate-400 tabular-nums">
                  <span>{poll.isClosed ? 'Closed' : 'Open'}</span>
                  <span aria-hidden="true"> · </span>
                  <span>
                    {poll.totalVoters} {poll.totalVoters === 1 ? 'voter' : 'voters'}
                  </span>
                  {poll.allowMultiple && (
                    <>
                      <span aria-hidden="true"> · </span>
                      <span>Multi-select</span>
                    </>
                  )}
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono">{formatClockTime(poll.createdAt)}</span>
                </p>

                <div className="mt-3 space-y-2">
                  {poll.options.map((option) => {
                    const isSelected = selectedIds.includes(option.id);
                    const pct =
                      poll.totalVoters > 0
                        ? Math.round(
                            (option.voteCount /
                              (poll.allowMultiple ? Math.max(1, poll.totalVoters) : Math.max(1, totalOptionVotes))) *
                              100
                          )
                        : 0;

                    return (
                      <button
                        key={option.id}
                        type="button"
                        disabled={poll.isClosed}
                        onClick={() => onVote(poll.id, option.id)}
                        className={`relative w-full overflow-hidden rounded-lg border px-3 py-2 text-left transition-colors ${
                          isSelected
                            ? 'border-blue-500 bg-blue-500/10 text-white'
                            : 'border-white/10 bg-[#0b0f17]/70 text-slate-200 hover:border-white/25 hover:bg-white/5'
                        } disabled:cursor-default disabled:hover:border-white/10`}
                      >
                        {/* Compositor-only progress fill */}
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute inset-y-0 left-0 w-full transition-transform duration-300 ${
                            isSelected ? 'bg-blue-600/25' : 'bg-white/10'
                          }`}
                          style={{
                            transformOrigin: 'left center',
                            transform: `scaleX(${Math.min(1, pct / 100)})`,
                          }}
                        />

                        <span className="relative flex items-center justify-between gap-2 text-xs">
                          <span className="flex min-w-0 items-center gap-1.5 font-medium">
                            {isSelected && (
                              <Check className="h-3.5 w-3.5 shrink-0 text-blue-400" aria-hidden="true" />
                            )}
                            <span className="truncate">{option.text}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-slate-300 tabular-nums">
                            {pct}% ({option.voteCount})
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                {isHost && !poll.isClosed && (
                  <div className="mt-3 flex justify-end border-t border-white/10 pt-2.5">
                    <button
                      type="button"
                      onClick={() => onClosePoll(poll.id)}
                      className="text-xs font-medium text-slate-400 transition-colors hover:text-red-400"
                    >
                      Close poll
                    </button>
                  </div>
                )}
              </article>
            );
          })
        )}
      </div>
    </div>
  );
};
