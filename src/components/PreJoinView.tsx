import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Mic,
  MicOff,
  Video,
  VideoOff,
} from 'lucide-react';
import {
  PASSCODE_MAX_LENGTH,
  PASSCODE_MIN_LENGTH,
  QUALITY_PRESETS,
  type RoomSummary,
  type VideoQualityPreset,
  type VirtualBackgroundId,
} from '../shared/types';
import { buildMeetingUrl } from '../lib/format';
import { useAudioLevel } from '../lib/audioMeter';
import {
  createVirtualBackgroundProcessor,
  type VirtualBackgroundController,
} from '../lib/virtualBackground';
import type { ThemeMode } from '../lib/storage';
import { ThemeToggle } from './ThemeToggle';
import { VirtualBackgroundPicker } from './VirtualBackgroundPicker';
import { RelayLogo } from './RelayLogo';
import { AvatarCircle } from './AvatarCircle';
import { AvatarPicker } from './AvatarPicker';

interface PreJoinViewProps {
  roomId: string;
  initialTitle: string;
  initialName: string;
  initialAvatarUrl: string;
  initialQuality: VideoQualityPreset;
  initialVirtualBackground: VirtualBackgroundId;
  initialPasscode: string;
  mirrorVideo: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onBack: () => void;
  onJoin: (payload: {
    name: string;
    avatarUrl?: string;
    title: string;
    audioEnabled: boolean;
    videoEnabled: boolean;
    quality: VideoQualityPreset;
    mirrorVideo: boolean;
    virtualBackground: VirtualBackgroundId;
    passcode?: string;
    localStream: MediaStream | null;
    selectedAudioDeviceId?: string;
    selectedVideoDeviceId?: string;
  }) => void;
}

export const PreJoinView: React.FC<PreJoinViewProps> = ({
  roomId,
  initialTitle,
  initialName,
  initialAvatarUrl,
  initialQuality,
  initialVirtualBackground,
  initialPasscode,
  mirrorVideo: initialMirror,
  theme,
  onToggleTheme,
  onBack,
  onJoin,
}) => {
  const [name, setName] = useState(initialName);
  const [avatarUrl, setAvatarUrl] = useState(initialAvatarUrl);
  const [title, setTitle] = useState(initialTitle);
  const [quality, setQuality] = useState<VideoQualityPreset>(initialQuality);
  const [virtualBackground, setVirtualBackground] = useState<VirtualBackgroundId>(
    initialVirtualBackground
  );
  const [passcode, setPasscode] = useState(initialPasscode);
  const [showPasscode, setShowPasscode] = useState(false);
  const [passcodeError, setPasscodeError] = useState('');
  const [isVerifyingPasscode, setIsVerifyingPasscode] = useState(false);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [mirrorVideo, setMirrorVideo] = useState(initialMirror);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [previewStream, setPreviewStream] = useState<MediaStream | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isLoadingMedia, setIsLoadingMedia] = useState(true);
  const [roomInfo, setRoomInfo] = useState<RoomSummary | null>(null);
  const [copied, setCopied] = useState(false);

  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedAudioId, setSelectedAudioId] = useState<string>('');
  const [selectedVideoId, setSelectedVideoId] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const bgProcessorRef = useRef<VirtualBackgroundController | null>(null);
  const joinedRef = useRef(false);

  const audioLevel = useAudioLevel(stream, audioEnabled);

  const refreshDevices = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const audios = devices.filter((d) => d.kind === 'audioinput');
      const videos = devices.filter((d) => d.kind === 'videoinput');
      setAudioDevices(audios);
      setVideoDevices(videos);
      if (!selectedAudioId && audios[0]?.deviceId) setSelectedAudioId(audios[0].deviceId);
      if (!selectedVideoId && videos[0]?.deviceId) setSelectedVideoId(videos[0].deviceId);
    } catch {
      // Ignore enumerate failure
    }
  }, [selectedAudioId, selectedVideoId]);

  const acquireMedia = useCallback(
    async (
      targetQuality: VideoQualityPreset,
      audioDeviceId?: string,
      videoDeviceId?: string
    ) => {
      setIsLoadingMedia(true);
      setMediaError(null);
      const preset = QUALITY_PRESETS[targetQuality];

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      try {
        const nextStream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: preset.width },
            height: { ideal: preset.height },
            frameRate: { ideal: preset.frameRate, max: 30 },
            deviceId: videoDeviceId ? { exact: videoDeviceId } : undefined,
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            deviceId: audioDeviceId ? { exact: audioDeviceId } : undefined,
          },
        });
        streamRef.current = nextStream;
        setStream(nextStream);
        setAudioEnabled(true);
        setVideoEnabled(true);
        await refreshDevices();
      } catch {
        // Fallback: try audio-only if camera failed
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          streamRef.current = audioOnly;
          setStream(audioOnly);
          setAudioEnabled(true);
          setVideoEnabled(false);
          setMediaError('Camera unavailable. Joining with microphone only.');
          await refreshDevices();
        } catch {
          streamRef.current = null;
          setStream(null);
          setAudioEnabled(false);
          setVideoEnabled(false);
          setMediaError('Camera and microphone access unavailable. You can still join, chat, and view HD video.');
        }
      } finally {
        setIsLoadingMedia(false);
      }
    },
    [refreshDevices]
  );

  useEffect(() => {
    void acquireMedia(initialQuality);
    return () => {
      if (bgProcessorRef.current) {
        bgProcessorRef.current.dispose();
        bgProcessorRef.current = null;
      }
      if (!joinedRef.current && streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [acquireMedia, initialQuality]);

  // Apply virtual background to preview stream while keeping raw stream untouched
  useEffect(() => {
    const hasVideo = Boolean(stream?.getVideoTracks().length);
    if (!stream || !hasVideo || virtualBackground === 'none') {
      if (bgProcessorRef.current) {
        bgProcessorRef.current.dispose();
        bgProcessorRef.current = null;
      }
      setPreviewStream(stream);
      return;
    }

    if (bgProcessorRef.current) {
      bgProcessorRef.current.setRawStream(stream);
      bgProcessorRef.current.setBackground(virtualBackground);
      setPreviewStream(bgProcessorRef.current.stream);
    } else {
      const processor = createVirtualBackgroundProcessor(stream, virtualBackground);
      bgProcessorRef.current = processor;
      setPreviewStream(processor.stream);
    }
  }, [stream, virtualBackground]);

  useEffect(() => {
    let active = true;
    fetch(`/api/rooms/${encodeURIComponent(roomId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: RoomSummary | null) => {
        if (!active || !data) return;
        setRoomInfo(data);
        if (data.exists && data.title && !initialTitle) {
          setTitle(data.title);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [roomId, initialTitle]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = previewStream;
    }
  }, [previewStream, videoEnabled]);

  const handleToggleAudio = () => {
    const next = !audioEnabled;
    setAudioEnabled(next);
    stream?.getAudioTracks().forEach((track) => {
      track.enabled = next;
    });
  };

  const handleToggleVideo = () => {
    const next = !videoEnabled;
    setVideoEnabled(next);
    stream?.getVideoTracks().forEach((track) => {
      track.enabled = next;
    });
  };

  const handleQualityChange = async (preset: VideoQualityPreset) => {
    setQuality(preset);
    const camTrack = stream?.getVideoTracks()[0];
    if (camTrack && camTrack.readyState === 'live') {
      const cfg = QUALITY_PRESETS[preset];
      try {
        await camTrack.applyConstraints({
          width: { ideal: cfg.width },
          height: { ideal: cfg.height },
          frameRate: { ideal: cfg.frameRate, max: 30 },
        });
      } catch {
        // Keep current track resolution if constraint not supported
      }
    }
  };

  const handleDeviceSwitch = async (kind: 'audio' | 'video', deviceId: string) => {
    if (kind === 'audio') {
      setSelectedAudioId(deviceId);
      await acquireMedia(quality, deviceId, selectedVideoId || undefined);
    } else {
      setSelectedVideoId(deviceId);
      await acquireMedia(quality, selectedAudioId || undefined, deviceId);
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(buildMeetingUrl(roomId));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanPasscode = passcode.trim();

    if (roomInfo?.requiresPasscode) {
      if (!cleanPasscode) {
        setPasscodeError('Please enter the meeting passcode to join.');
        return;
      }
      setPasscodeError('');
      setIsVerifyingPasscode(true);
      try {
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(roomId)}/verify-passcode`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ passcode: cleanPasscode }),
          }
        );
        const data = (await res.json().catch(() => null)) as {
          valid?: boolean;
          error?: string;
        } | null;
        if (!res.ok || !data?.valid) {
          setPasscodeError(data?.error || 'Incorrect meeting passcode.');
          return;
        }
      } catch {
        setPasscodeError('Could not verify passcode right now. Please try again.');
        return;
      } finally {
        setIsVerifyingPasscode(false);
      }
    } else if (cleanPasscode) {
      if (
        cleanPasscode.length < PASSCODE_MIN_LENGTH ||
        cleanPasscode.length > PASSCODE_MAX_LENGTH
      ) {
        setPasscodeError(
          `Use ${PASSCODE_MIN_LENGTH}–${PASSCODE_MAX_LENGTH} characters for the meeting passcode.`
        );
        return;
      }
      setPasscodeError('');
    }

    if (bgProcessorRef.current) {
      bgProcessorRef.current.dispose();
      bgProcessorRef.current = null;
    }

    joinedRef.current = true;
    const cleanName = name.trim() || 'Guest';
    onJoin({
      name: cleanName,
      avatarUrl: avatarUrl || undefined,
      title: title.trim() || 'HD Meeting',
      audioEnabled,
      videoEnabled: videoEnabled && Boolean(stream?.getVideoTracks().length),
      quality,
      mirrorVideo,
      virtualBackground,
      passcode: cleanPasscode || undefined,
      localStream: stream,
      selectedAudioDeviceId: selectedAudioId || undefined,
      selectedVideoDeviceId: selectedVideoId || undefined,
    });
  };

  const activeTrackSettings = stream?.getVideoTracks()[0]?.getSettings();
  const previewResText =
    activeTrackSettings?.width && activeTrackSettings?.height
      ? `${activeTrackSettings.width}×${activeTrackSettings.height}`
      : QUALITY_PRESETS[quality].shortLabel;

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#f4f7fb] text-slate-900 dark:bg-[#070b14] dark:text-slate-100">
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="animate-aurora-drift absolute -left-28 top-10 h-[400px] w-[400px] rounded-full bg-blue-400/18 blur-[100px] dark:bg-blue-600/20" />
        <div className="animate-aurora-drift-reverse absolute -right-24 bottom-10 h-[380px] w-[380px] rounded-full bg-indigo-400/16 blur-[110px] dark:bg-indigo-600/16" />
      </div>
      <header className="glass-header sticky top-0 z-20">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg text-sm font-medium text-slate-700 transition-colors hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:text-slate-300 dark:hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <RelayLogo size="sm" />
          </button>

          <p className="hidden items-center gap-1.5 text-sm text-slate-500 sm:flex dark:text-slate-400">
            {roomInfo?.requiresPasscode && (
              <Lock className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" aria-label="Passcode protected" />
            )}
            <span>
              Room <span className="font-mono text-slate-800 dark:text-slate-100">{roomId}</span>
            </span>
            {roomInfo?.exists && roomInfo.participantCount > 0 && (
              <span>· {roomInfo.participantCount} already inside</span>
            )}
          </p>

          <div className="flex shrink-0 items-center gap-2.5">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:hover:bg-[#1e2736]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Link copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy invite</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-10 lg:py-14">
        <div className="grid items-start gap-10 lg:grid-cols-12">
          {/* Camera preview */}
          <div className="animate-fade-up lg:col-span-7">
            <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/60 bg-[#0f172a] shadow-xl dark:border-white/12">
              {stream && videoEnabled && stream.getVideoTracks().length > 0 ? (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`h-full w-full object-cover ${mirrorVideo ? '-scale-x-100' : ''}`}
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center bg-[#0f172a] text-white">
                  <AvatarCircle
                    name={name || 'Guest'}
                    color="#1d4ed8"
                    avatarUrl={avatarUrl || undefined}
                    className="h-24 w-24 text-2xl ring-4 ring-white/10"
                  />
                  <p className="mt-4 text-sm text-slate-300">
                    {isLoadingMedia ? 'Connecting to camera…' : 'Camera is off'}
                  </p>
                </div>
              )}

              {/* Bottom scrim & controls */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent p-5">
                <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleToggleAudio}
                      className={`inline-flex h-11 min-w-[44px] items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors ${
                        audioEnabled
                          ? 'bg-white/15 text-white backdrop-blur-sm hover:bg-white/25'
                          : 'bg-red-600 text-white hover:bg-red-700'
                      }`}
                      aria-label={audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
                    >
                      {audioEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                      <span className="hidden sm:inline">{audioEnabled ? 'Mic on' : 'Muted'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleVideo}
                      className={`inline-flex h-11 min-w-[44px] items-center justify-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors ${
                        videoEnabled
                          ? 'bg-white/15 text-white backdrop-blur-sm hover:bg-white/25'
                          : 'bg-red-600 text-white hover:bg-red-700'
                      }`}
                      aria-label={videoEnabled ? 'Turn camera off' : 'Turn camera on'}
                    >
                      {videoEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                      <span className="hidden sm:inline">{videoEnabled ? 'Camera on' : 'Camera off'}</span>
                    </button>
                  </div>

                  <p className="font-mono text-xs text-slate-200 tabular-nums">
                    {videoEnabled && stream?.getVideoTracks().length ? previewResText : 'Audio mode'}
                  </p>
                </div>
              </div>
            </div>

            {/* Live microphone meter */}
            <div className="mt-4 flex items-center justify-between gap-4 border-b border-slate-200 pb-4 dark:border-white/10">
              <div className="flex flex-1 items-center gap-3">
                <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Mic check</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                  <div
                    className="h-full rounded-full bg-blue-700 transition-transform duration-75 dark:bg-blue-500"
                    style={{
                      transformOrigin: 'left center',
                      transform: `scaleX(${audioEnabled ? Math.max(0.02, audioLevel) : 0})`,
                    }}
                  />
                </div>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                <input
                  type="checkbox"
                  checked={mirrorVideo}
                  onChange={(e) => setMirrorVideo(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700 dark:border-white/20 dark:bg-[#131a26] dark:text-blue-500"
                />
                <span>Mirror preview</span>
              </label>
            </div>

            {mediaError && (
              <p className="mt-3 text-sm text-amber-800 dark:text-amber-300" role="status">
                {mediaError}
              </p>
            )}
          </div>

          {/* Join settings */}
          <form onSubmit={handleSubmit} className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-white/10 dark:bg-[#131a26]">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Ready to join?</h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Unlimited meeting time · Free HD peer-to-peer call
              </p>
            </div>

            <div className="space-y-4">
              <div>
                <label htmlFor="prejoin-name" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                  Your name
                </label>
                <input
                  id="prejoin-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your name"
                  maxLength={48}
                  required
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
                />
              </div>

              <AvatarPicker name={name || 'Guest'} value={avatarUrl} onChange={setAvatarUrl} />

              <div>
                <label htmlFor="prejoin-title" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                  Meeting title
                </label>
                <input
                  id="prejoin-title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="HD Meeting"
                  maxLength={80}
                  className="mt-1.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
                />
              </div>

              <div>
                <label
                  htmlFor="prejoin-passcode"
                  className="flex items-center gap-1.5 text-sm font-medium text-slate-800 dark:text-slate-200"
                >
                  <Lock
                    className={`h-3.5 w-3.5 ${
                      roomInfo?.requiresPasscode
                        ? 'text-blue-700 dark:text-blue-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {roomInfo?.requiresPasscode
                      ? 'Meeting passcode'
                      : 'Meeting passcode (optional)'}
                  </span>
                </label>
                <div className="relative mt-1.5">
                  <input
                    id="prejoin-passcode"
                    type={showPasscode ? 'text' : 'password'}
                    value={passcode}
                    onChange={(e) => {
                      setPasscode(e.target.value);
                      if (passcodeError) setPasscodeError('');
                    }}
                    placeholder={
                      roomInfo?.requiresPasscode
                        ? 'Enter passcode to join'
                        : `Set ${PASSCODE_MIN_LENGTH}–${PASSCODE_MAX_LENGTH} char PIN (optional)`
                    }
                    maxLength={PASSCODE_MAX_LENGTH}
                    required={Boolean(roomInfo?.requiresPasscode)}
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white pl-3.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((prev) => !prev)}
                    aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    {showPasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {passcodeError ? (
                  <p className="mt-1.5 text-xs text-red-700 dark:text-red-400" role="alert">
                    {passcodeError}
                  </p>
                ) : (
                  <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                    {roomInfo?.requiresPasscode
                      ? 'This meeting is protected with a passcode.'
                      : 'Add a PIN to secure this room. You can also update it from the meeting title bar.'}
                  </p>
                )}
                {roomInfo?.isLocked && (
                  <p className="mt-1.5 text-xs font-medium text-amber-700 dark:text-amber-400" role="status">
                    This meeting is currently locked by the host.
                  </p>
                )}
              </div>

              <div>
                <span className="block text-sm font-medium text-slate-800 dark:text-slate-200">Video quality</span>
                <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-black/30">
                  {(['1080p', '720p', '480p'] as VideoQualityPreset[]).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => void handleQualityChange(preset)}
                      className={`min-h-[38px] whitespace-nowrap rounded-md px-2 text-xs font-medium transition-colors ${
                        quality === preset
                          ? 'bg-white text-slate-900 shadow-sm dark:bg-[#1e2736] dark:text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                      }`}
                    >
                      {QUALITY_PRESETS[preset].shortLabel}
                    </button>
                  ))}
                </div>
                <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                  {QUALITY_PRESETS[quality].description}
                </p>
              </div>

              <VirtualBackgroundPicker
                value={virtualBackground}
                onChange={setVirtualBackground}
              />

              {videoDevices.length > 0 && (
                <div>
                  <label htmlFor="prejoin-camera" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                    Camera
                  </label>
                  <select
                    id="prejoin-camera"
                    value={selectedVideoId}
                    onChange={(e) => void handleDeviceSwitch('video', e.target.value)}
                    className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100 dark:focus:border-blue-500"
                  >
                    {videoDevices.map((device, index) => (
                      <option key={device.deviceId || index} value={device.deviceId}>
                        {device.label || `Camera ${index + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {audioDevices.length > 0 && (
                <div>
                  <label htmlFor="prejoin-mic" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                    Microphone
                  </label>
                  <select
                    id="prejoin-mic"
                    value={selectedAudioId}
                    onChange={(e) => void handleDeviceSwitch('audio', e.target.value)}
                    className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-700 focus:outline-none dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100 dark:focus:border-blue-500"
                  >
                    {audioDevices.map((device, index) => (
                      <option key={device.deviceId || index} value={device.deviceId}>
                        {device.label || `Microphone ${index + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={isVerifyingPasscode}
              className="inline-flex min-h-[46px] w-full items-center justify-center whitespace-nowrap rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500 dark:focus-visible:ring-offset-[#131a26]"
            >
              {isVerifyingPasscode ? 'Verifying passcode…' : 'Join Meeting'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
};
