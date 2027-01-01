import React, { useEffect, useRef, useState } from 'react';
import { Link2, Pause, Play, RotateCcw, Tv, X } from 'lucide-react';
import type { WatchTogetherState } from '../shared/types';

interface WatchTogetherPanelProps {
  watchState: WatchTogetherState;
  onSetVideo: (url: string, title?: string) => void;
  onSync: (patch: { isPlaying?: boolean; currentTime?: number }) => void;
  onClose: () => void;
}

export const WatchTogetherPanel: React.FC<WatchTogetherPanelProps> = ({
  watchState,
  onSetVideo,
  onSync,
  onClose,
}) => {
  const [urlInput, setUrlInput] = useState(watchState.url || '');
  const [error, setError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const syncingRef = useRef(false);

  // Sync HTML5 direct video element playback state
  useEffect(() => {
    const el = videoRef.current;
    if (!el || watchState.kind !== 'video' || !watchState.active) return;
    syncingRef.current = true;
    const elapsedSinceUpdate = watchState.isPlaying
      ? Math.max(0, (Date.now() - watchState.updatedAt) / 1000)
      : 0;
    const targetTime = watchState.currentTime + elapsedSinceUpdate;
    if (Math.abs(el.currentTime - targetTime) > 1.8) {
      el.currentTime = targetTime;
    }
    if (watchState.isPlaying) {
      void el.play().catch(() => undefined);
    } else {
      el.pause();
    }
    const timer = window.setTimeout(() => {
      syncingRef.current = false;
    }, 300);
    return () => window.clearTimeout(timer);
  }, [watchState]);

  // Best-effort YouTube iframe play/pause/seek postMessage sync
  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win || watchState.kind !== 'youtube' || !watchState.active) return;
    try {
      const cmd = watchState.isPlaying ? 'playVideo' : 'pauseVideo';
      win.postMessage(JSON.stringify({ event: 'command', func: cmd, args: [] }), '*');
      if (watchState.currentTime >= 0) {
        win.postMessage(
          JSON.stringify({
            event: 'command',
            func: 'seekTo',
            args: [Math.floor(watchState.currentTime), true],
          }),
          '*'
        );
      }
    } catch {
      // Ignore cross-origin postMessage restriction
    }
  }, [watchState.isPlaying, watchState.updatedAt, watchState.currentTime, watchState.kind, watchState.active]);

  const handleLoad = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = urlInput.trim();
    if (!cleaned) {
      setError('Paste a YouTube link or HTTPS video URL.');
      return;
    }
    setError('');
    onSetVideo(cleaned);
  };

  const ytEmbedUrl =
    watchState.active && watchState.kind === 'youtube' && watchState.videoId
      ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(
          watchState.videoId
        )}?enablejsapi=1&rel=0&modestbranding=1&autoplay=${watchState.isPlaying ? 1 : 0}`
      : '';

  return (
    <div className="flex h-full w-full flex-col overflow-hidden rounded-lg border border-white/10 bg-[#121212] text-white shadow-2xl">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] bg-[#0b0b0b] px-3 py-2">
        <div className="flex items-center gap-2 text-xs font-medium">
          <Tv className="h-4 w-4 text-red-400" aria-hidden="true" />
          <span>Watch Together</span>
          {watchState.active && watchState.updatedByName && (
            <span className="hidden text-[11px] text-neutral-400 sm:inline">
              · synced by {watchState.updatedByName}
            </span>
          )}
        </div>

        <form onSubmit={handleLoad} className="flex flex-1 items-center gap-1.5 sm:max-w-md">
          <div className="relative flex-1">
            <Link2 className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-500" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (error) setError('');
              }}
              placeholder="Paste YouTube or HTTPS .mp4 URL…"
              className="h-8 w-full rounded-md border border-white/10 bg-white/[0.05] pl-7 pr-2 text-xs text-white placeholder:text-neutral-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="h-8 shrink-0 rounded-md bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-500"
          >
            Load
          </button>
        </form>

        <div className="flex items-center gap-1">
          {watchState.active && (
            <>
              <button
                type="button"
                onClick={() => onSync({ isPlaying: !watchState.isPlaying, currentTime: videoRef.current?.currentTime ?? watchState.currentTime })}
                className="inline-flex h-8 items-center gap-1 rounded-md border border-white/10 bg-white/[0.05] px-2.5 text-xs hover:bg-white/[0.1]"
              >
                {watchState.isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{watchState.isPlaying ? 'Pause all' : 'Play all'}</span>
              </button>
              <button
                type="button"
                onClick={() => onSync({ currentTime: 0, isPlaying: true })}
                title="Restart for everyone"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/10 bg-white/[0.05] hover:bg-white/[0.1]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Watch Together"
            className="inline-flex h-8 items-center gap-1 rounded-md bg-white/[0.08] px-2.5 text-xs hover:bg-white/[0.15]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {error && (
        <p className="bg-red-500/15 px-3 py-1.5 text-xs text-red-300" role="alert">
          {error}
        </p>
      )}

      {/* Stage */}
      <div className="relative flex flex-1 items-center justify-center bg-black">
        {!watchState.active ? (
          <div className="px-6 text-center">
            <Tv className="mx-auto h-10 w-10 text-neutral-600" />
            <p className="mt-3 text-sm font-medium text-neutral-200">Watch a video together in sync</p>
            <p className="mt-1 text-xs text-neutral-500">
              Paste any YouTube link or direct HTTPS video URL above to play it for everyone in this call.
            </p>
          </div>
        ) : watchState.kind === 'youtube' && ytEmbedUrl ? (
          <iframe
            ref={iframeRef}
            src={ytEmbedUrl}
            title={watchState.title || 'Shared YouTube video'}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="h-full w-full border-0"
          />
        ) : (
          <video
            ref={videoRef}
            src={watchState.url}
            controls
            playsInline
            onPlay={() => {
              if (!syncingRef.current) {
                onSync({ isPlaying: true, currentTime: videoRef.current?.currentTime ?? 0 });
              }
            }}
            onPause={() => {
              if (!syncingRef.current) {
                onSync({ isPlaying: false, currentTime: videoRef.current?.currentTime ?? 0 });
              }
            }}
            onSeeked={() => {
              if (!syncingRef.current) {
                onSync({
                  isPlaying: !videoRef.current?.paused,
                  currentTime: videoRef.current?.currentTime ?? 0,
                });
              }
            }}
            className="h-full w-full bg-black object-contain"
          />
        )}
      </div>
    </div>
  );
};
