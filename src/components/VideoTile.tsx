import React, { useEffect, useRef, useState } from 'react';
import { Hand, MicOff, MonitorUp, Pin, PinOff } from 'lucide-react';
import type { ParticipantState } from '../shared/types';
import { useAudioLevel } from '../lib/audioMeter';
import { AvatarCircle } from './AvatarCircle';

interface VideoTileProps {
  participant: ParticipantState;
  stream: MediaStream | null;
  isLocal: boolean;
  mirrorVideo: boolean;
  isPinned: boolean;
  isSpotlighted?: boolean;
  onTogglePin: (peerId: string) => void;
  onAudioBlocked?: (peerId: string, blocked: boolean) => void;
  compact?: boolean;
  solo?: boolean;
  hideRemoteVideo?: boolean;
  handQueuePosition?: number | null;
}

export const VideoTile: React.FC<VideoTileProps> = ({
  participant,
  stream,
  isLocal,
  mirrorVideo,
  isPinned,
  isSpotlighted = false,
  onTogglePin,
  onAudioBlocked,
  compact = false,
  solo = false,
  hideRemoteVideo = false,
  handQueuePosition = null,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastVideoIdsRef = useRef<string>('');
  const lastAudioIdsRef = useRef<string>('');
  const [trackTick, setTrackTick] = useState(0);
  const audioLevel = useAudioLevel(stream, participant.audioEnabled);
  const isSpeaking = participant.audioEnabled && audioLevel > 0.16;

  // Subscribe to MediaStream addtrack/removetrack/ended/unmute so UI stays reactive without thrashing srcObject.
  useEffect(() => {
    if (!stream) return;
    const bump = () => setTrackTick((n) => n + 1);

    stream.addEventListener('addtrack', bump);
    stream.addEventListener('removetrack', bump);

    const tracks = stream.getTracks();
    for (const track of tracks) {
      track.addEventListener('unmute', bump);
      track.addEventListener('ended', bump);
    }

    return () => {
      stream.removeEventListener('addtrack', bump);
      stream.removeEventListener('removetrack', bump);
      for (const track of tracks) {
        track.removeEventListener('unmute', bump);
        track.removeEventListener('ended', bump);
      }
    };
  }, [stream, trackTick]);

  const videoTracks = stream ? stream.getVideoTracks().filter((t) => t.readyState === 'live') : [];
  const audioTracks = stream ? stream.getAudioTracks().filter((t) => t.readyState === 'live') : [];
  const videoTrackSig = videoTracks.map((t) => t.id).sort().join(',');
  const audioTrackSig = audioTracks.map((t) => t.id).sort().join(',');

  const hasLiveVideo =
    videoTracks.length > 0 &&
    (participant.videoEnabled || participant.screenSharing) &&
    !(hideRemoteVideo && !isLocal && !participant.screenSharing);
  const hasLiveAudio = !isLocal && audioTracks.length > 0;

  // Only reassign video srcObject when track IDs actually change to avoid decoder resets & freezes.
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !stream || !hasLiveVideo) {
      lastVideoIdsRef.current = '';
      return;
    }

    if (lastVideoIdsRef.current !== videoTrackSig || !el.srcObject) {
      lastVideoIdsRef.current = videoTrackSig;
      el.srcObject = new MediaStream(videoTracks);
      el.muted = true;
    }

    if (el.paused) {
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => undefined);
      }
    }
  }, [stream, hasLiveVideo, videoTrackSig, participant.screenSharing, trackTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dedicated remote audio element: only reassign srcObject when track IDs change.
  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl || isLocal) return;

    if (!stream || !hasLiveAudio) {
      lastAudioIdsRef.current = '';
      if (audioEl.srcObject) audioEl.srcObject = null;
      onAudioBlocked?.(participant.id, false);
      return;
    }

    if (lastAudioIdsRef.current !== audioTrackSig || !audioEl.srcObject) {
      lastAudioIdsRef.current = audioTrackSig;
      audioEl.srcObject = new MediaStream(audioTracks);
      audioEl.volume = 1;
      audioEl.muted = false;
    }

    if (audioEl.paused) {
      const playPromise = audioEl.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            onAudioBlocked?.(participant.id, false);
          })
          .catch(() => {
            onAudioBlocked?.(participant.id, true);
          });
      }
    }
  }, [stream, isLocal, hasLiveAudio, audioTrackSig, participant.id, participant.audioEnabled, trackTick, onAudioBlocked]); // eslint-disable-line react-hooks/exhaustive-deps

  const shouldMirror = isLocal && mirrorVideo && !participant.screenSharing;

  const avatarSizeClass = compact
    ? 'h-12 w-12 text-base'
    : solo
      ? 'h-32 w-32 text-4xl sm:h-44 sm:w-44 sm:text-5xl'
      : 'h-20 w-20 text-2xl sm:h-24 sm:w-24 sm:text-3xl';

  return (
    <div
      className={`group relative h-full w-full overflow-hidden rounded-md bg-[#222222] transition-shadow ${
        isSpeaking
          ? 'ring-2 ring-emerald-500'
          : isSpotlighted
            ? 'ring-2 ring-amber-400/80'
            : 'ring-1 ring-white/[0.06]'
      }`}
    >
      {/* Dedicated hidden audio element for remote participants so voice works even with camera off or during screen share */}
      {!isLocal && (
        <audio
          ref={audioRef}
          data-meeting-audio="true"
          autoPlay
          playsInline
        />
      )}

      {hasLiveVideo ? (
        <video
          ref={videoRef}
          data-meeting-video="true"
          data-screen-share={participant.screenSharing ? 'true' : undefined}
          autoPlay
          playsInline
          muted
          className={`h-full w-full ${
            participant.screenSharing ? 'bg-[#121212] object-contain' : 'object-cover'
          } ${shouldMirror ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[#222222] p-4">
          <AvatarCircle
            name={participant.name}
            color={participant.avatarColor}
            avatarUrl={participant.avatarUrl}
            className={`shadow-xl ring-4 ring-black/40 ${avatarSizeClass}`}
          />
          {!compact && participant.screenSharing && (
            <p className="mt-4 text-xs text-neutral-400">Connecting shared screen…</p>
          )}
          {!compact && !participant.screenSharing && hideRemoteVideo && !isLocal && (
            <p className="mt-3 text-[11px] font-medium text-sky-300/90">Audio-only mode</p>
          )}
          {!compact && !participant.screenSharing && participant.videoEnabled && !(hideRemoteVideo && !isLocal) && (
            <p className="mt-4 text-xs text-neutral-400">Connecting video…</p>
          )}
        </div>
      )}

      {/* Top right pin button on hover or when pinned */}
      <button
        type="button"
        onClick={() => onTogglePin(participant.id)}
        aria-label={isPinned ? `Unpin ${participant.name}` : `Pin ${participant.name}`}
        className={`absolute right-2.5 top-2.5 flex h-8 w-8 items-center justify-center rounded-md bg-black/65 text-white transition-opacity hover:bg-black/85 ${
          isPinned ? 'opacity-100' : 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100'
        }`}
      >
        {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
      </button>

      {/* Raised hand / Spotlight indicator */}
      {participant.handRaised && (
        <div className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded bg-amber-500/95 px-2 py-1 text-xs font-semibold text-neutral-950">
          <Hand className="h-3.5 w-3.5" aria-hidden="true" />
          {handQueuePosition ? (
            <span>
              #{handQueuePosition}
              {!compact ? ' in queue' : ''}
            </span>
          ) : (
            !compact && <span>Hand raised</span>
          )}
        </div>
      )}

      {!participant.handRaised && isSpotlighted && !compact && (
        <div className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded bg-black/70 px-2 py-0.5 text-[11px] font-medium text-amber-300">
          <span>Spotlight</span>
        </div>
      )}

      {/* Bottom-left minimal dark name label matching workspace aesthetic */}
      <div className="pointer-events-none absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded bg-black/65 px-2 py-0.5 text-xs text-white">
        {!participant.audioEnabled && (
          <MicOff className="h-3 w-3 shrink-0 text-red-400" aria-label="Muted" />
        )}
        {participant.screenSharing && (
          <MonitorUp className="h-3 w-3 shrink-0 text-emerald-400" aria-label="Sharing screen" />
        )}
        <span className="truncate font-normal">
          {participant.name}
          {isLocal ? ' (You)' : ''}
          {participant.screenSharing && !compact ? ' · Screen' : ''}
        </span>
        {participant.isSimulated && (
          <span className="shrink-0 rounded bg-amber-500/25 px-1 py-px text-[9px] font-semibold uppercase tracking-wide text-amber-300">
            Demo
          </span>
        )}
      </div>
    </div>
  );
};
