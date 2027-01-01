import React, { useEffect, useState } from 'react';
import { Clock, LayoutGrid, Megaphone, X } from 'lucide-react';
import type { BreakoutState, ParticipantState } from '../shared/types';

interface BreakoutRoomsPanelProps {
  open: boolean;
  breakoutState: BreakoutState;
  participants: ParticipantState[];
  selfId: string | null;
  canModerate: boolean;
  currentBreakoutId: string | null;
  onCreate: (roomCount: number, durationMinutes: number) => void;
  onAssign: (peerId: string, breakoutRoomId: string | null) => void;
  onJoinRoom: (breakoutRoomId: string | null) => void;
  onBroadcast: (text: string) => void;
  onCloseAll: () => void;
  onClosePanel: () => void;
}

export const BreakoutRoomsPanel: React.FC<BreakoutRoomsPanelProps> = ({
  open,
  breakoutState,
  participants,
  selfId,
  canModerate,
  currentBreakoutId,
  onCreate,
  onAssign,
  onJoinRoom,
  onBroadcast,
  onCloseAll,
  onClosePanel,
}) => {
  const [roomCount, setRoomCount] = useState(2);
  const [durationMin, setDurationMin] = useState(5);
  const [broadcastInput, setBroadcastInput] = useState('');
  const [remainingSec, setRemainingSec] = useState<number | null>(null);

  useEffect(() => {
    if (!breakoutState.active || !breakoutState.endsAt) {
      setRemainingSec(null);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.round((breakoutState.endsAt! - Date.now()) / 1000));
      setRemainingSec(left);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [breakoutState.active, breakoutState.endsAt]);

  if (!open) return null;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const handleBroadcast = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = broadcastInput.trim();
    if (!cleaned) return;
    onBroadcast(cleaned);
    setBroadcastInput('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Breakout Rooms"
      onClick={onClosePanel}
    >
      <div
        className="flex max-h-[82vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#181818] text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <LayoutGrid className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold">Breakout Rooms</h2>
            {remainingSec !== null && (
              <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 font-mono text-[11px] text-amber-300 tabular-nums">
                <Clock className="h-3 w-3" />
                {formatTimer(remainingSec)}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClosePanel}
            aria-label="Close breakout rooms dialog"
            className="rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {!breakoutState.active ? (
            canModerate ? (
              <div className="space-y-4">
                <p className="text-neutral-300">
                  Split participants evenly into smaller rooms for focused discussions. Audio and video stay isolated inside each room.
                </p>

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="block text-[11px] text-neutral-400">Number of rooms</span>
                    <input
                      type="number"
                      min={2}
                      max={8}
                      value={roomCount}
                      onChange={(e) => setRoomCount(Math.max(2, Math.min(8, Number(e.target.value) || 2)))}
                      className="h-9 w-full rounded-lg border border-white/15 bg-white/[0.05] px-3 text-sm text-white focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[11px] text-neutral-400">Auto-close timer (min)</span>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={durationMin}
                      onChange={(e) => setDurationMin(Math.max(0, Math.min(60, Number(e.target.value) || 0)))}
                      className="h-9 w-full rounded-lg border border-white/15 bg-white/[0.05] px-3 text-sm text-white focus:border-blue-500 focus:outline-none"
                    />
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => onCreate(roomCount, durationMin)}
                  className="h-10 w-full rounded-lg bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-500"
                >
                  Create &amp; Open {roomCount} Rooms
                </button>
              </div>
            ) : (
              <p className="py-6 text-center text-neutral-400">
                No breakout rooms are active right now. The host can split the meeting into groups anytime.
              </p>
            )
          ) : (
            <div className="space-y-4">
              {/* Main room jump */}
              <div className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2">
                <span className="font-medium text-neutral-200">Main Room</span>
                {currentBreakoutId !== null ? (
                  <button
                    type="button"
                    onClick={() => onJoinRoom(null)}
                    className="rounded bg-white/10 px-2.5 py-1 text-[11px] font-medium hover:bg-white/20"
                  >
                    Return to Main
                  </button>
                ) : (
                  <span className="text-[11px] text-emerald-400">You are here</span>
                )}
              </div>

              {/* Rooms list */}
              <div className="space-y-2">
                {breakoutState.rooms.map((room) => {
                  const members = participants.filter((p) => p.breakoutRoomId === room.id);
                  const isHere = currentBreakoutId === room.id;
                  const canJoin = canModerate || breakoutState.assignments[selfId || ''] === room.id;
                  return (
                    <div
                      key={room.id}
                      className="rounded-lg border border-white/[0.08] bg-white/[0.03] p-3"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">
                          {room.name}{' '}
                          <span className="font-normal text-neutral-400">({members.length})</span>
                        </span>
                        {isHere ? (
                          <span className="text-[11px] text-emerald-400">Active</span>
                        ) : canJoin ? (
                          <button
                            type="button"
                            onClick={() => onJoinRoom(room.id)}
                            className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-500"
                          >
                            Join
                          </button>
                        ) : null}
                      </div>
                      {members.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {members.map((m) => (
                            <span
                              key={m.id}
                              className="rounded bg-black/40 px-2 py-0.5 text-[11px] text-neutral-300"
                            >
                              {m.name}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Reassign controls for moderators */}
              {canModerate && (
                <>
                  <div className="space-y-1.5 border-t border-white/[0.08] pt-3">
                    <p className="text-[11px] font-medium text-neutral-400">Assign participants</p>
                    <div className="max-h-36 space-y-1.5 overflow-y-auto">
                      {participants.map((p) => (
                        <div key={p.id} className="flex items-center justify-between gap-2">
                          <span className="truncate text-neutral-200">
                            {p.name}
                            {p.id === selfId ? ' (You)' : ''}
                          </span>
                          <select
                            value={p.breakoutRoomId || ''}
                            onChange={(e) => onAssign(p.id, e.target.value || null)}
                            className="rounded border border-white/15 bg-[#121212] px-2 py-1 text-[11px] text-neutral-200"
                          >
                            <option value="">Main Room</option>
                            {breakoutState.rooms.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  <form onSubmit={handleBroadcast} className="flex gap-2 border-t border-white/[0.08] pt-3">
                    <input
                      type="text"
                      value={broadcastInput}
                      onChange={(e) => setBroadcastInput(e.target.value)}
                      placeholder="Broadcast message to all rooms…"
                      maxLength={240}
                      className="h-9 flex-1 rounded-lg border border-white/15 bg-white/[0.05] px-3 text-xs text-white placeholder:text-neutral-500 focus:border-blue-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex h-9 items-center gap-1 rounded-lg bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-500"
                    >
                      <Megaphone className="h-3.5 w-3.5" />
                      <span>Send</span>
                    </button>
                  </form>

                  <button
                    type="button"
                    onClick={onCloseAll}
                    className="h-9 w-full rounded-lg bg-red-600/90 text-xs font-semibold text-white hover:bg-red-500"
                  >
                    Close All Rooms &amp; Bring Everyone Back
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
