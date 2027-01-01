import React from 'react';
import { Clock, LogOut, ShieldAlert } from 'lucide-react';
import { RelayLogo } from './RelayLogo';

interface WaitingRoomLobbyProps {
  roomTitle: string;
  roomId: string;
  status: 'waiting' | 'denied';
  reason?: string | null;
  onLeave: () => void;
}

export const WaitingRoomLobby: React.FC<WaitingRoomLobbyProps> = ({
  roomTitle,
  roomId,
  status,
  reason,
  onLeave,
}) => {
  const isDenied = status === 'denied';
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#0b0b0b] px-6 text-center text-white">
      <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-[#161616] p-8 shadow-2xl">
        <div className="mb-5 flex justify-center">
          <RelayLogo size="md" showWordmark={false} />
        </div>

        <div
          className={`mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full ${
            isDenied ? 'bg-red-500/15 text-red-400' : 'bg-blue-500/15 text-blue-400'
          }`}
        >
          {isDenied ? (
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          ) : (
            <Clock className="h-6 w-6 animate-pulse" aria-hidden="true" />
          )}
        </div>

        <h1 className="text-xl font-semibold tracking-tight">
          {isDenied ? 'Entry declined' : 'Waiting for host to let you in'}
        </h1>
        <p className="mt-2 text-sm text-neutral-400">
          {isDenied
            ? reason || 'The host declined your request to join this meeting.'
            : `Please wait in the lobby for ${roomTitle || 'this meeting'}. You will join automatically once admitted.`}
        </p>

        <p className="mt-4 inline-block rounded-md bg-white/[0.05] px-3 py-1 font-mono text-xs text-neutral-300">
          {roomId}
        </p>

        <div className="mt-7">
          <button
            type="button"
            onClick={onLeave}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/[0.05] px-4 text-sm font-medium text-white transition-colors hover:bg-white/[0.1]"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{isDenied ? 'Back to Home' : 'Leave Waiting Room'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
