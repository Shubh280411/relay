import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  BarChart3,
  Check,
  Copy,
  Crown,
  Disc,
  Download,
  FileText,
  Hand,
  Heart,
  LayoutGrid,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  MoreHorizontal,
  PanelRight,
  Paperclip,
  Pause,
  PenLine,
  PenTool,
  PhoneOff,
  Pin,
  PinOff,
  Play,
  Search,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  Signal,
  SignalLow,
  SignalMedium,
  Sparkles,
  Square,
  Star,
  Subtitles,
  Tv,
  Unlock,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
  Users,
  Video,
  VideoOff,
  Volume2,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import {
  MAX_ROOM_PARTICIPANTS,
  MAX_STAGE_SPEAKERS,
  PASSCODE_MAX_LENGTH,
  PASSCODE_MIN_LENGTH,
  QUALITY_PRESETS,
  REACTION_LIST,
  type CaptionEvent,
  type ChatFileAttachment,
  type MeetingRecap,
  type MeetingSummaryNotes,
  type TranscriptEntry,
  type VideoQualityPreset,
  type VirtualBackgroundId,
} from '../shared/types';
import {
  buildMeetingUrl,
  formatClockTime,
  formatElapsed,
  getInitials,
} from '../lib/format';
import { useMeetingSession } from '../hooks/useMeetingSession';
import type { ThemeMode } from '../lib/storage';
import { VideoTile } from './VideoTile';
import { AvatarCircle } from './AvatarCircle';
import { ThemeToggle } from './ThemeToggle';
import { PollsPanel } from './PollsPanel';
import { AnnotationOverlay } from './AnnotationOverlay';
import { VirtualBackgroundPicker } from './VirtualBackgroundPicker';
import { RelayLogo } from './RelayLogo';
import { AiNotesPanel } from './AiNotesPanel';
import { WhiteboardPanel } from './WhiteboardPanel';
import { playRecordingAnnouncement } from '../lib/recordingVoice';
import { WatchTogetherPanel } from './WatchTogetherPanel';
import { LiveCaptionsBar } from './LiveCaptionsBar';
import { BreakoutRoomsPanel } from './BreakoutRoomsPanel';
import { WaitingRoomLobby } from './WaitingRoomLobby';
import { blobToBase64 } from '../lib/notesExport';
import { useLiveCaptions } from '../hooks/useLiveCaptions';

interface MeetingRoomViewProps {
  roomId: string;
  initialTitle: string;
  name: string;
  avatarUrl?: string;
  initialAudioEnabled: boolean;
  initialVideoEnabled: boolean;
  initialQuality: VideoQualityPreset;
  initialMirrorVideo: boolean;
  initialVirtualBackground: VirtualBackgroundId;
  initialPasscode: string;
  initialStream: MediaStream | null;
  selectedAudioDeviceId?: string;
  selectedVideoDeviceId?: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onMirrorChange: (mirror: boolean) => void;
  onQualityPersist: (quality: VideoQualityPreset) => void;
  onVirtualBackgroundPersist: (bg: VirtualBackgroundId) => void;
  onLeave: (recap: MeetingRecap) => void;
}

type SideTab = 'chat' | 'people' | 'polls' | 'notes' | null;
type LayoutMode = 'grid' | 'speaker';
type PeopleFilter = 'all' | 'stage' | 'hands' | 'audience';
type DockMenu = 'reactions' | 'backgrounds' | 'settings' | 'hostTools' | 'more' | 'end' | null;

export const MeetingRoomView: React.FC<MeetingRoomViewProps> = ({
  roomId,
  initialTitle,
  name,
  avatarUrl,
  initialAudioEnabled,
  initialVideoEnabled,
  initialQuality,
  initialMirrorVideo,
  initialVirtualBackground,
  initialPasscode,
  initialStream,
  selectedAudioDeviceId,
  selectedVideoDeviceId,
  theme,
  onToggleTheme,
  onMirrorChange,
  onQualityPersist,
  onVirtualBackgroundPersist,
  onLeave,
}) => {
  const sessionConfig = useMemo(
    () => ({
      roomId,
      title: initialTitle,
      name,
      avatarUrl: avatarUrl || undefined,
      passcode: initialPasscode || undefined,
      audioEnabled: initialAudioEnabled,
      videoEnabled: initialVideoEnabled,
      quality: initialQuality,
      virtualBackground: initialVirtualBackground,
      localStream: initialStream,
      selectedAudioDeviceId,
      selectedVideoDeviceId,
    }),
    [
      roomId,
      initialTitle,
      name,
      avatarUrl,
      initialPasscode,
      initialAudioEnabled,
      initialVideoEnabled,
      initialQuality,
      initialVirtualBackground,
      initialStream,
      selectedAudioDeviceId,
      selectedVideoDeviceId,
    ]
  );

  const session = useMeetingSession(sessionConfig);

  // Open Participants sidebar by default on desktop to match the workspace layout
  const [sideTab, setSideTab] = useState<SideTab>(() =>
    typeof window !== 'undefined' && window.innerWidth >= 1024 ? 'people' : null
  );
  const [peopleFilter, setPeopleFilter] = useState<PeopleFilter>('all');
  const [peopleSearch, setPeopleSearch] = useState('');
  const [expandedPeerId, setExpandedPeerId] = useState<string | null>(null);
  const [showPeopleMore, setShowPeopleMore] = useState(false);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('grid');
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [mirrorVideo, setMirrorVideo] = useState(initialMirrorVideo);
  const [chatDraft, setChatDraft] = useState('');
  const [unreadChat, setUnreadChat] = useState(0);
  const [activeDockMenu, setActiveDockMenu] = useState<DockMenu>(null);
  const [showStats, setShowStats] = useState(false);
  const [showTitlePasscode, setShowTitlePasscode] = useState(false);
  const [confirmEndAll, setConfirmEndAll] = useState(false);
  const [isAnnotating, setIsAnnotating] = useState(false);
  const [passcodeDraft, setPasscodeDraft] = useState('');
  const [passcodeStatus, setPasscodeStatus] = useState('');
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [summaryNotes, setSummaryNotes] = useState<MeetingSummaryNotes | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [audioBlockedPeers, setAudioBlockedPeers] = useState<string[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [chatRecipientId, setChatRecipientId] = useState<string>('');
  const [uploadingFile, setUploadingFile] = useState(false);
  const [chatFileError, setChatFileError] = useState('');
  const [breakoutOpen, setBreakoutOpen] = useState(false);
  const [watchOpen, setWatchOpen] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [captionLang, setCaptionLang] = useState<'en-US' | 'hi-IN'>('en-US');
  const [captionTranslateTo, setCaptionTranslateTo] = useState<'none' | 'en' | 'hi'>('none');
  const [translatedCaptions, setTranslatedCaptions] = useState<Record<string, string>>({});
  const [recordingNoticeDismissedAt, setRecordingNoticeDismissedAt] = useState<number | null>(null);
  const [roomRecordingSeconds, setRoomRecordingSeconds] = useState<number>(0);

  const handleAudioBlocked = useCallback((peerId: string, blocked: boolean) => {
    setAudioBlockedPeers((prev) => {
      if (blocked) return prev.includes(peerId) ? prev : [...prev, peerId];
      if (!prev.includes(peerId)) return prev;
      return prev.filter((id) => id !== peerId);
    });
  }, []);

  const unlockRemoteAudio = useCallback(() => {
    const audioEls = Array.from(
      document.querySelectorAll('audio[data-meeting-audio="true"]')
    ).filter((el): el is HTMLAudioElement => el instanceof HTMLAudioElement);
    for (const el of audioEls) {
      el.muted = false;
      el.volume = 1;
      void el.play().catch(() => undefined);
    }
    setAudioBlockedPeers([]);
  }, []);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const chatFileInputRef = useRef<HTMLInputElement | null>(null);
  const prevMsgCountRef = useRef(0);
  const titlePopoverRef = useRef<HTMLDivElement | null>(null);
  const footerRef = useRef<HTMLElement | null>(null);
  const peopleMoreRef = useRef<HTMLDivElement | null>(null);
  const translatedIdsRef = useRef<Set<string>>(new Set());

  const toggleDockMenu = (menu: Exclude<DockMenu, null>) => {
    setActiveDockMenu((prev) => (prev === menu ? null : menu));
    setConfirmEndAll(false);
  };

  // Auto-open Watch Together panel when anyone in the room loads a synced video
  useEffect(() => {
    if (session.watchState.active) setWatchOpen(true);
  }, [session.watchState.active]);

  const canUseMic = session.canModerate || session.permissions.allowMic;
  const canUseCamera = session.canModerate || session.permissions.allowCamera;
  const canAnnotate = session.canModerate || session.permissions.allowAnnotation;
  const canChat = session.canModerate || session.permissions.allowChat;

  const isAnyRecording = session.isRecording || session.roomRecording.active;
  const activeRecordingSeconds = session.isRecording
    ? session.recordingSeconds
    : roomRecordingSeconds;
  const showRecordingBanner =
    session.roomRecording.active &&
    !session.isRecording &&
    recordingNoticeDismissedAt !== session.roomRecording.startedAt;

  // Automatically disable annotation overlay if host revokes annotation permission
  useEffect(() => {
    if (!canAnnotate && isAnnotating) {
      setIsAnnotating(false);
    }
  }, [canAnnotate, isAnnotating]);

  // Tick synced REC timer for all participants when someone is recording
  useEffect(() => {
    if (!session.roomRecording.active || !session.roomRecording.startedAt) {
      setRoomRecordingSeconds(0);
      return;
    }
    const update = () => {
      const secs = Math.max(
        0,
        Math.floor((Date.now() - (session.roomRecording.startedAt || Date.now())) / 1000)
      );
      setRoomRecordingSeconds(secs);
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [session.roomRecording.active, session.roomRecording.startedAt]);

  // Dual-engine Live Captions (Native Web Speech API + automatic Gemini AI fallback)
  const liveCaptions = useLiveCaptions({
    enabled: captionsEnabled,
    lang: captionLang,
    audioEnabled: session.audioEnabled,
    isOnStage: session.isOnStage,
    localStream: session.localStream,
    onCaption: session.sendCaption,
  });

  // Translate final captions via /api/ai/translate when translation is enabled
  useEffect(() => {
    if (!captionsEnabled || captionTranslateTo === 'none') return;
    const latestFinal = [...session.captions].reverse().find((c) => c.isFinal);
    if (!latestFinal) return;
    const cacheKey = `${latestFinal.id}:${captionTranslateTo}`;
    if (translatedIdsRef.current.has(cacheKey)) return;
    translatedIdsRef.current.add(cacheKey);
    fetch('/api/ai/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: latestFinal.text, targetLang: captionTranslateTo }),
    })
      .then((r) => r.json())
      .then((data: { translatedText?: string }) => {
        if (data.translatedText) {
          setTranslatedCaptions((prev) => ({ ...prev, [cacheKey]: data.translatedText! }));
        }
      })
      .catch(() => undefined);
  }, [captionsEnabled, captionTranslateTo, session.captions]);

  // Elapsed meeting timer (unlimited, counts upward forever)
  useEffect(() => {
    const update = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - session.startedAt) / 1000)));
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [session.startedAt]);

  // Track unread chat messages when chat tab is closed
  useEffect(() => {
    if (session.messages.length > prevMsgCountRef.current) {
      if (sideTab !== 'chat') {
        setUnreadChat((prev) => prev + (session.messages.length - prevMsgCountRef.current));
      } else {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }
    }
    prevMsgCountRef.current = session.messages.length;
  }, [session.messages.length, sideTab]);

  useEffect(() => {
    if (sideTab === 'chat') {
      setUnreadChat(0);
      chatEndRef.current?.scrollIntoView({ behavior: 'auto' });
    }
  }, [sideTab]);

  // Load devices when settings opens
  useEffect(() => {
    if (activeDockMenu !== 'settings') return;
    navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => {
        setAudioDevices(devices.filter((d) => d.kind === 'audioinput'));
        setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
      })
      .catch(() => undefined);
  }, [activeDockMenu]);

  // Fullscreen state sync
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Dismiss popovers on outside click
  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (showTitlePasscode && titlePopoverRef.current && !titlePopoverRef.current.contains(target)) {
        setShowTitlePasscode(false);
      }
      if (showPeopleMore && peopleMoreRef.current && !peopleMoreRef.current.contains(target)) {
        setShowPeopleMore(false);
      }
      if (activeDockMenu && (!footerRef.current || !footerRef.current.contains(target))) {
        // Keep popovers and top share bar clicks from dismissing active menu prematurely
        const el = event.target as HTMLElement | null;
        if (!el?.closest('[data-dock-popover="true"]') && !el?.closest('[data-share-bar="true"]')) {
          setActiveDockMenu(null);
          setConfirmEndAll(false);
        }
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [showTitlePasscode, showPeopleMore, activeDockMenu]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const key = event.key.toLowerCase();
      if (key === 'm') {
        event.preventDefault();
        session.toggleAudio();
      } else if (key === 'v') {
        event.preventDefault();
        void session.toggleVideo();
      } else if (key === 's') {
        event.preventDefault();
        void session.toggleScreenShare();
      } else if (key === 'h') {
        event.preventDefault();
        session.toggleHand();
      } else if (key === 'c') {
        event.preventDefault();
        setSideTab((prev) => (prev === 'chat' ? null : 'chat'));
      } else if (key === 'p') {
        event.preventDefault();
        setSideTab((prev) => (prev === 'people' ? null : 'people'));
      } else if (key === 'f') {
        event.preventDefault();
        void toggleFullscreen();
      } else if (key === 'escape') {
        setActiveDockMenu(null);
        setShowTitlePasscode(false);
        setShowPeopleMore(false);
        setShowStats(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [session]);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (rootRef.current) {
        await rootRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial
    }
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(buildMeetingUrl(roomId));
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleSendChat = (event: React.FormEvent) => {
    event.preventDefault();
    if (!chatDraft.trim()) return;
    session.sendChat(chatDraft, chatRecipientId || undefined);
    setChatDraft('');
  };

  const handleChatFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setChatFileError('File exceeds 2 MB limit.');
      return;
    }
    setChatFileError('');
    setUploadingFile(true);
    try {
      const dataBase64 = await blobToBase64(file);
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          dataBase64,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        attachment?: ChatFileAttachment;
        error?: string;
      } | null;
      if (!res.ok || !data?.attachment) {
        setChatFileError(data?.error || 'Could not upload file.');
        return;
      }
      session.sendChat(chatDraft.trim(), chatRecipientId || undefined, data.attachment);
      setChatDraft('');
    } catch {
      setChatFileError('File upload failed.');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleLeave = () => {
    const participantNames = Array.from(
      new Set(
        (session.participants.length > 0
          ? session.participants.map((p) => p.name)
          : [name]
        ).filter(Boolean)
      )
    );
    const recap: MeetingRecap = {
      roomId,
      title: session.roomTitle || initialTitle || 'HD Meeting',
      durationSec: elapsedSeconds,
      participants: participantNames,
      chatMessages: session.messages,
      transcript,
      summary: summaryNotes,
      ...(session.lastRecording
        ? {
            recordedBlob: session.lastRecording.blob,
            recordedMimeType: session.lastRecording.mimeType,
            recordedDurationSec: session.lastRecording.durationSec,
          }
        : {}),
    };
    session.leaveMeeting();
    onLeave(recap);
  };

  const handleTogglePin = (peerId: string) => {
    setPinnedId((prev) => {
      const next = prev === peerId ? null : peerId;
      if (next) setLayoutMode('speaker');
      return next;
    });
  };

  const handleMirrorToggle = (next: boolean) => {
    setMirrorVideo(next);
    onMirrorChange(next);
  };

  const handleQualitySelect = async (preset: VideoQualityPreset) => {
    onQualityPersist(preset);
    await session.changeQuality(preset);
  };

  const handleBackgroundSelect = async (bg: VirtualBackgroundId) => {
    onVirtualBackgroundPersist(bg);
    await session.changeVirtualBackground(bg);
  };

  const handleSaveRoomPasscode = (event: React.FormEvent) => {
    event.preventDefault();
    const cleaned = passcodeDraft.trim();
    if (
      cleaned &&
      (cleaned.length < PASSCODE_MIN_LENGTH || cleaned.length > PASSCODE_MAX_LENGTH)
    ) {
      setPasscodeStatus(`Use ${PASSCODE_MIN_LENGTH}–${PASSCODE_MAX_LENGTH} characters.`);
      return;
    }
    session.updateRoomPasscode(cleaned);
    setPasscodeDraft('');
    setPasscodeStatus(cleaned ? 'Passcode updated.' : 'Passcode removed.');
    window.setTimeout(() => setPasscodeStatus(''), 2500);
  };

  // Ensure local user always renders even during initial handshake
  const displayParticipants = useMemo(() => {
    if (session.participants.length > 0) return session.participants;
    return [
      {
        id: session.selfId || 'local',
        name,
        avatarColor: '#4f7a1e',
        avatarUrl: avatarUrl || undefined,
        role: 'host' as const,
        onStage: true,
        audioEnabled: session.audioEnabled,
        videoEnabled: session.videoEnabled,
        screenSharing: session.screenSharing,
        handRaised: session.handRaised,
        quality: session.quality,
        joinedAt: session.startedAt,
      },
    ];
  }, [session, name, avatarUrl]);

  const stageParticipants = useMemo(
    () => displayParticipants.filter((p) => p.onStage),
    [displayParticipants]
  );

  const audienceCount = displayParticipants.length - stageParticipants.length;

  // Ordered hand-raising queue (earliest hand raised is #1 next to speak)
  const raisedHandQueue = useMemo(() => {
    return displayParticipants
      .filter((p) => p.handRaised)
      .sort((a, b) => {
        const at = a.handRaisedAt ?? a.joinedAt;
        const bt = b.handRaisedAt ?? b.joinedAt;
        if (at !== bt) return at - bt;
        return a.joinedAt - b.joinedAt;
      });
  }, [displayParticipants]);

  const handQueuePositionMap = useMemo(() => {
    const map = new Map<string, number>();
    raisedHandQueue.forEach((p, idx) => {
      map.set(p.id, idx + 1);
    });
    return map;
  }, [raisedHandQueue]);

  const raisedHandCount = raisedHandQueue.length;

  const openPollsCount = useMemo(
    () => session.polls.filter((p) => !p.isClosed).length,
    [session.polls]
  );

  const filteredPeople = useMemo(() => {
    const query = peopleSearch.trim().toLowerCase();
    return displayParticipants
      .filter((p) => {
        if (peopleFilter === 'stage' && !p.onStage) return false;
        if (peopleFilter === 'hands' && !p.handRaised) return false;
        if (peopleFilter === 'audience' && p.onStage) return false;
        if (query && !p.name.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.handRaised !== b.handRaised) return a.handRaised ? -1 : 1;
        if (a.handRaised && b.handRaised) {
          const at = a.handRaisedAt ?? a.joinedAt;
          const bt = b.handRaisedAt ?? b.joinedAt;
          if (at !== bt) return at - bt;
        }
        if (a.onStage !== b.onStage) return a.onStage ? -1 : 1;
        if (a.role === 'host' && b.role !== 'host') return -1;
        if (b.role === 'host' && a.role !== 'host') return 1;
        return a.joinedAt - b.joinedAt;
      });
  }, [displayParticipants, peopleFilter, peopleSearch]);

  const activeScreenSharer = stageParticipants.find((p) => p.screenSharing);
  const hasActiveScreenShare = Boolean(activeScreenSharer);
  const canClearAnnotations = session.canModerate || session.screenSharing;

  const displayCaptions: CaptionEvent[] = useMemo(
    () =>
      session.captions.map((c) => {
        if (captionTranslateTo === 'none') return c;
        const translated = translatedCaptions[`${c.id}:${captionTranslateTo}`];
        return translated ? { ...c, translatedText: translated } : c;
      }),
    [session.captions, translatedCaptions, captionTranslateTo]
  );

  useEffect(() => {
    if (!hasActiveScreenShare) {
      setIsAnnotating(false);
    }
  }, [hasActiveScreenShare]);

  const spotlightParticipant =
    stageParticipants.find((p) => p.id === pinnedId) ||
    activeScreenSharer ||
    stageParticipants.find((p) => p.id === session.spotlightPeerId) ||
    (layoutMode === 'speaker' ? stageParticipants[0] : null);

  const isSpotlightView =
    (layoutMode === 'speaker' ||
      hasActiveScreenShare ||
      Boolean(pinnedId) ||
      Boolean(session.spotlightPeerId)) &&
    stageParticipants.length > 1 &&
    spotlightParticipant !== null;

  const gridColsClass = useMemo(() => {
    const count = stageParticipants.length;
    if (count <= 1) return 'grid-cols-1';
    if (count === 2) return 'grid-cols-1 md:grid-cols-2';
    if (count <= 4) return 'grid-cols-1 sm:grid-cols-2';
    if (count <= 6) return 'grid-cols-2 lg:grid-cols-3';
    return 'grid-cols-2 lg:grid-cols-4';
  }, [stageParticipants.length]);

  const getStreamForParticipant = (peerId: string): MediaStream | null => {
    const isLocal = peerId === session.selfId || peerId === 'local';
    if (isLocal) {
      return session.screenSharing && session.screenStream
        ? session.screenStream
        : session.localPreviewStream ?? session.localStream;
    }
    return session.remoteStreams[peerId] ?? null;
  };

  const inviteUrl = buildMeetingUrl(roomId);
  const isSecured = session.isLocked || session.requiresPasscode;

  const sidePanelTitle =
    sideTab === 'people'
      ? `Participants (${displayParticipants.length})`
      : sideTab === 'chat'
        ? 'Chat'
        : sideTab === 'polls'
          ? `Polls${openPollsCount > 0 ? ` (${openPollsCount})` : ''}`
          : 'AI Notes';

  if (session.waitingStatus === 'waiting' || session.waitingStatus === 'denied') {
    return (
      <WaitingRoomLobby
        roomTitle={session.roomTitle || initialTitle || 'HD Meeting'}
        roomId={roomId}
        status={session.waitingStatus}
        reason={session.waitingReason}
        onLeave={handleLeave}
      />
    );
  }

  return (
    <div
      ref={rootRef}
      className="relative flex h-[100dvh] w-screen flex-col overflow-hidden bg-[#0b0b0b] text-neutral-100"
    >
      {/* Top Workspace Bar */}
      <header className="relative z-30 flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] bg-[#0b0b0b] px-3 pt-[env(safe-area-inset-top)] sm:gap-4 sm:px-4">
        {/* Left: Brand + Meeting Title + Passcode Security Control */}
        <div ref={titlePopoverRef} className="relative flex min-w-0 items-center gap-2.5 sm:gap-3">
          <div className="flex shrink-0 items-center gap-1.5">
            <RelayLogo size="sm" showWordmark={false} variant="dark-surface" />
            <div className="hidden flex-col leading-none sm:flex">
              <span className="text-[9px] font-medium tracking-wide text-neutral-400">Relay</span>
              <span className="text-[11px] font-semibold tracking-tight text-white">Workplace</span>
            </div>
          </div>

          <h1 className="min-w-0 truncate text-xs font-medium text-neutral-200 sm:text-sm">
            {session.roomTitle}
          </h1>

          <button
            type="button"
            onClick={() => setShowTitlePasscode((prev) => !prev)}
            className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-[11px] font-medium transition-colors ${
              session.isLocked
                ? 'text-amber-400 hover:bg-white/[0.08]'
                : session.requiresPasscode
                  ? 'text-emerald-400 hover:bg-white/[0.08]'
                  : 'text-neutral-400 hover:bg-white/[0.08] hover:text-white'
            }`}
            aria-expanded={showTitlePasscode}
            aria-label="Meeting passcode and lock settings"
            title="Meeting passcode & lock settings"
          >
            {isSecured ? (
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="hidden md:inline">
              {session.isLocked ? 'Locked' : session.requiresPasscode ? 'PIN' : 'Passcode'}
            </span>
          </button>

          {isAnyRecording && (
            <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] font-medium text-red-400 tabular-nums">
              <Disc className="h-3 w-3 animate-pulse" aria-hidden="true" />
              <span>REC {formatElapsed(activeRecordingSeconds)}</span>
            </span>
          )}

          {showTitlePasscode && (
            <div className="animate-scale-in absolute left-0 top-full z-40 mt-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl border border-white/[0.12] bg-[#181818] p-4 shadow-2xl">
              <div className="flex items-start justify-between gap-2 border-b border-white/[0.08] pb-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-white">{session.roomTitle}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 font-mono text-[11px] text-neutral-400">
                    <span>{roomId}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyInvite()}
                      className="rounded p-0.5 text-neutral-400 hover:bg-white/10 hover:text-white"
                      aria-label="Copy invite link"
                    >
                      {copiedLink ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTitlePasscode(false)}
                  aria-label="Close security popover"
                  className="rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 space-y-3 text-xs">
                <div className="flex items-center justify-between rounded-lg bg-white/[0.05] px-2.5 py-2">
                  <span className="text-neutral-300">Room access</span>
                  <span
                    className={`font-medium ${
                      session.isLocked
                        ? 'text-amber-300'
                        : session.requiresPasscode
                          ? 'text-emerald-400'
                          : 'text-neutral-300'
                    }`}
                  >
                    {session.isLocked
                      ? 'Locked'
                      : session.requiresPasscode
                        ? 'Passcode set'
                        : 'Open'}
                  </span>
                </div>

                {session.isHost ? (
                  <>
                    <form onSubmit={handleSaveRoomPasscode} className="space-y-2">
                      <label htmlFor="title-passcode-input" className="block font-medium text-neutral-300">
                        Meeting passcode
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id="title-passcode-input"
                          type="password"
                          value={passcodeDraft}
                          onChange={(e) => {
                            setPasscodeDraft(e.target.value);
                            if (passcodeStatus) setPasscodeStatus('');
                          }}
                          placeholder={
                            session.requiresPasscode
                              ? 'New PIN (blank removes)'
                              : `Set ${PASSCODE_MIN_LENGTH}–${PASSCODE_MAX_LENGTH} char PIN`
                          }
                          maxLength={PASSCODE_MAX_LENGTH}
                          className="min-h-[36px] min-w-0 flex-1 rounded-lg border border-white/[0.14] bg-[#0e0e0e] px-2.5 text-xs text-white placeholder:text-neutral-500 focus:border-blue-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="min-h-[36px] shrink-0 rounded-lg bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-500"
                        >
                          {passcodeDraft.trim()
                            ? 'Save'
                            : session.requiresPasscode
                              ? 'Clear'
                              : 'Set'}
                        </button>
                      </div>
                      {passcodeStatus && (
                        <p className="text-[11px] text-emerald-400" role="status">
                          {passcodeStatus}
                        </p>
                      )}
                    </form>

                    <button
                      type="button"
                      onClick={() => session.toggleRoomLock()}
                      className={`inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors ${
                        session.isLocked
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                          : 'border-white/[0.14] bg-white/[0.05] text-neutral-200 hover:bg-white/[0.1]'
                      }`}
                    >
                      {session.isLocked ? (
                        <>
                          <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Unlock meeting</span>
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Lock meeting</span>
                        </>
                      )}
                    </button>
                  </>
                ) : (
                  <p className="text-[11px] leading-relaxed text-neutral-400">
                    Only the host can update the meeting passcode or lock the room.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: AI Notes CTA + Timer + View / Info / Fullscreen */}
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <span className="hidden font-mono text-[11px] text-neutral-400 tabular-nums lg:inline">
            {formatElapsed(elapsedSeconds)}
          </span>

          <button
            type="button"
            onClick={() => setCaptionsEnabled((prev) => !prev)}
            className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2 text-xs font-semibold transition-colors ${
              captionsEnabled
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                : 'border-white/[0.15] bg-[#161616] text-neutral-200 hover:bg-[#222222]'
            }`}
            aria-label={captionsEnabled ? 'Turn off live captions' : 'Turn on live captions'}
            aria-pressed={captionsEnabled}
            title="Toggle Live Captions (CC)"
          >
            <Subtitles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>CC</span>
          </button>

          <button
            type="button"
            onClick={() => setSideTab((prev) => (prev === 'notes' ? null : 'notes'))}
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors ${
              sideTab === 'notes'
                ? 'border-white/30 bg-white/15 text-white'
                : 'border-white/[0.18] bg-[#161616] text-neutral-100 hover:bg-[#222222]'
            }`}
            title="Open AI Notes & Transcription"
          >
            <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Start AI Notes</span>
            <span className="sm:hidden">Notes</span>
          </button>

          <button
            type="button"
            onClick={() => setLayoutMode((prev) => (prev === 'grid' ? 'speaker' : 'grid'))}
            className="hidden h-8 w-8 items-center justify-center rounded-md text-neutral-300 transition-colors hover:bg-white/[0.08] hover:text-white sm:inline-flex"
            title={layoutMode === 'grid' ? 'Switch to speaker view' : 'Switch to grid view'}
            aria-label="Toggle layout view"
          >
            <LayoutGrid className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => setShowStats((prev) => !prev)}
            className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${
              showStats
                ? 'bg-white/[0.14] text-white'
                : 'text-neutral-300 hover:bg-white/[0.08] hover:text-white'
            }`}
            aria-label="Live call quality and connection details"
            title="Live call quality & connection details"
          >
            {session.stats?.connectionQuality === 'poor' ? (
              <SignalLow className="h-4 w-4 text-red-400" aria-hidden="true" />
            ) : session.stats?.connectionQuality === 'fair' ? (
              <SignalMedium className="h-4 w-4 text-amber-400" aria-hidden="true" />
            ) : session.connectionStatus === 'reconnecting' ? (
              <WifiOff className="h-4 w-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Signal className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            )}
            {session.stats?.rttMs !== null && session.stats?.rttMs !== undefined && (
              <span className="hidden font-mono text-[10px] tabular-nums md:inline">
                {session.stats.rttMs}ms
              </span>
            )}
          </button>

          <div className="hidden sm:block">
            <ThemeToggle theme={theme} onToggle={onToggleTheme} variant="dark-surface" />
          </div>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="hidden h-8 w-8 items-center justify-center rounded-md text-neutral-300 transition-colors hover:bg-white/[0.08] hover:text-white sm:inline-flex"
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Audio Autoplay Unlock Banner (shown only if browser blocked remote sound) */}
      {audioBlockedPeers.length > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-emerald-500/25 bg-emerald-950/60 px-4 py-2 text-xs text-emerald-100">
          <span className="inline-flex items-center gap-2">
            <Volume2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <span>Browser paused meeting sound. Tap Enable audio to hear participants.</span>
          </span>
          <button
            type="button"
            onClick={unlockRemoteAudio}
            className="shrink-0 rounded-md bg-emerald-600 px-3 py-1 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
          >
            Enable audio
          </button>
        </div>
      )}

      {/* Error / reconnect banner */}
      {(session.errorMessage || session.connectionStatus === 'reconnecting') && (
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-amber-500/20 bg-amber-950/50 px-4 py-1.5 text-xs text-amber-200">
          <span>
            {session.errorMessage || 'Connection interrupted. Reconnecting to room…'}
          </span>
          {session.errorMessage && (
            <button
              type="button"
              onClick={session.clearError}
              aria-label="Dismiss message"
              className="rounded p-1 hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Live Network Quality Warning Banner with One-Tap Audio-Only */}
      {!session.audioOnly && session.networkWarning && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-950/70 px-3 py-1.5 text-xs text-amber-100 sm:px-4">
          <span className="inline-flex items-center gap-2">
            <SignalLow className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>{session.networkWarning}</span>
          </span>
          <button
            type="button"
            onClick={() => void session.toggleAudioOnly()}
            className="shrink-0 rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-neutral-950 transition-colors hover:bg-amber-400"
          >
            Switch to Audio-Only
          </button>
        </div>
      )}

      {/* Active Low-Bandwidth Audio-Only Banner */}
      {session.audioOnly && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-sky-500/25 bg-sky-950/60 px-3 py-1.5 text-xs text-sky-100 sm:px-4">
          <span className="inline-flex items-center gap-2">
            <AudioLines className="h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
            <span>Audio-Only low-bandwidth mode is active. Remote videos are paused to save data.</span>
          </span>
          <button
            type="button"
            onClick={() => void session.toggleAudioOnly()}
            className="shrink-0 rounded-md bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-sky-500"
          >
            Resume video
          </button>
        </div>
      )}

      {/* Zoom-style Recording in Progress Banner for Participants */}
      {showRecordingBanner && (
        <div
          role="alert"
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-red-500/30 bg-red-950/75 px-3 py-2 text-xs text-red-100 sm:px-4"
        >
          <span className="inline-flex items-center gap-2">
            <Disc className="h-4 w-4 shrink-0 animate-pulse text-red-400" aria-hidden="true" />
            <span>
              <strong className="font-semibold text-white">Recording in progress.</strong>{' '}
              {session.roomRecording.startedByName
                ? `${session.roomRecording.startedByName} is recording this meeting.`
                : 'This meeting is being recorded.'}
            </span>
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => playRecordingAnnouncement('start')}
              title="Play recording announcement"
              aria-label="Play recording announcement"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-white/15 bg-white/10 text-white hover:bg-white/20"
            >
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleLeave()}
              className="h-7 rounded-md border border-white/20 bg-transparent px-2.5 text-[11px] font-medium text-neutral-100 transition-colors hover:bg-white/10"
            >
              Leave
            </button>
            <button
              type="button"
              onClick={() => setRecordingNoticeDismissedAt(session.roomRecording.startedAt)}
              className="h-7 rounded-md bg-white px-2.5 text-[11px] font-semibold text-neutral-950 transition-colors hover:bg-neutral-200"
            >
              Got it
            </button>
          </div>
        </div>
      )}

      {/* Main Canvas + Right Workspace Sidebar */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <main className="relative flex min-w-0 flex-1 flex-col bg-[#0b0b0b] p-2">
          {/* Zoom-style Floating Top Screen-Sharing Toolbar + Green/Red Status Pill */}
          {session.screenSharing && (
            <div
              data-share-bar="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-30 flex flex-col items-center px-2"
            >
              <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-0.5 rounded-b-xl border border-t-0 border-white/[0.14] bg-[#1f1f1f]/95 px-2 py-1 shadow-2xl backdrop-blur-md">
                <button
                  type="button"
                  onClick={session.toggleAudio}
                  className={`flex h-11 min-w-[48px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[10px] font-medium transition-colors hover:bg-white/[0.1] ${
                    session.audioEnabled ? 'text-neutral-200' : 'text-red-400'
                  }`}
                  aria-label={session.audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
                >
                  {session.audioEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                  <span>{session.audioEnabled ? 'Audio' : 'Unmute'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void session.toggleVideo()}
                  className={`flex h-11 min-w-[48px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[10px] font-medium transition-colors hover:bg-white/[0.1] ${
                    session.videoEnabled ? 'text-neutral-200' : 'text-red-400'
                  }`}
                  aria-label={session.videoEnabled ? 'Stop video' : 'Start video'}
                >
                  {session.videoEnabled ? <Video className="h-4 w-4" /> : <VideoOff className="h-4 w-4" />}
                  <span>Video</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSideTab((prev) => (prev === 'people' ? null : 'people'))}
                  className={`flex h-11 min-w-[56px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[10px] font-medium transition-colors ${
                    sideTab === 'people'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-neutral-200 hover:bg-white/[0.1]'
                  }`}
                  aria-label="Toggle participants"
                >
                  <div className="flex items-center">
                    <Users className="h-4 w-4" />
                    <span className="ml-0.5 font-mono text-[9px] leading-none tabular-nums">
                      {displayParticipants.length}
                    </span>
                  </div>
                  <span>Participants</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSideTab((prev) => (prev === 'chat' ? null : 'chat'))}
                  className={`relative flex h-11 min-w-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[10px] font-medium transition-colors ${
                    sideTab === 'chat'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-neutral-200 hover:bg-white/[0.1]'
                  }`}
                  aria-label="Toggle chat"
                >
                  <div className="relative">
                    <MessageSquare className="h-4 w-4" />
                    {unreadChat > 0 && sideTab !== 'chat' && (
                      <span className="absolute -right-2 -top-1 rounded bg-blue-600 px-1 font-mono text-[8px] font-semibold leading-none text-white tabular-nums">
                        {unreadChat}
                      </span>
                    )}
                  </div>
                  <span>Chat</span>
                </button>

                <button
                  type="button"
                  onClick={() => void session.toggleScreenShare()}
                  className="flex h-11 min-w-[48px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[10px] font-medium text-emerald-400 transition-colors hover:bg-white/[0.1]"
                  title="Stop screen share"
                  aria-label="Screen sharing active"
                >
                  <span className="flex h-5 w-6 items-center justify-center rounded bg-emerald-500 text-neutral-950">
                    <MonitorUp className="h-3.5 w-3.5" />
                  </span>
                  <span>Share</span>
                </button>

                <button
                  type="button"
                  onClick={session.togglePauseScreenShare}
                  className={`flex h-11 min-w-[48px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[10px] font-medium transition-colors hover:bg-white/[0.1] ${
                    session.screenPaused ? 'text-amber-300' : 'text-neutral-200'
                  }`}
                  aria-label={session.screenPaused ? 'Resume screen share' : 'Pause screen share'}
                >
                  {session.screenPaused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                  <span>{session.screenPaused ? 'Resume' : 'Pause'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setLayoutMode((prev) => (prev === 'grid' ? 'speaker' : 'grid'))}
                  className="flex h-11 min-w-[46px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[10px] font-medium text-neutral-200 transition-colors hover:bg-white/[0.1]"
                  aria-label="Switch layout view"
                >
                  <LayoutGrid className="h-4 w-4" />
                  <span>Layout</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAnnotating((prev) => !prev)}
                  disabled={!canAnnotate}
                  className={`flex h-11 min-w-[52px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[10px] font-medium transition-colors disabled:opacity-40 ${
                    isAnnotating
                      ? 'bg-blue-600/30 text-blue-300'
                      : 'text-neutral-200 hover:bg-white/[0.1]'
                  }`}
                  aria-label="Toggle screen share annotations"
                  aria-pressed={isAnnotating}
                  title={canAnnotate ? 'Annotate screen' : 'Annotation disabled by host'}
                >
                  <PenLine className="h-4 w-4" />
                  <span>Annotate</span>
                </button>

                <button
                  type="button"
                  onClick={() => setSideTab((prev) => (prev ? null : 'people'))}
                  className="hidden h-11 min-w-[64px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[10px] font-medium text-neutral-200 transition-colors hover:bg-white/[0.1] sm:flex"
                  aria-label={sideTab ? 'Hide meeting panel' : 'Show meeting panel'}
                >
                  <PanelRight className="h-4 w-4" />
                  <span>{sideTab ? 'Focus' : 'Show meeting'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => toggleDockMenu('more')}
                  className={`flex h-11 min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[10px] font-medium transition-colors ${
                    activeDockMenu === 'more' ||
                    activeDockMenu === 'settings' ||
                    activeDockMenu === 'backgrounds'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-neutral-200 hover:bg-white/[0.1]'
                  }`}
                  aria-label="More meeting options"
                >
                  <MoreHorizontal className="h-4 w-4" />
                  <span>More</span>
                </button>
              </div>

              {/* Attached Green / Red Status Pill matching Zoom */}
              <div className="pointer-events-auto flex items-stretch overflow-hidden rounded-b-lg text-xs font-semibold shadow-xl">
                <div
                  className={`inline-flex items-center gap-1.5 px-3 py-1 ${
                    session.screenPaused
                      ? 'bg-amber-500 text-neutral-950'
                      : 'bg-[#22c55e] text-neutral-950'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    {session.screenPaused ? 'Screen share is paused' : 'You are screen sharing'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void session.toggleScreenShare()}
                  className="inline-flex items-center gap-1.5 bg-[#dc2626] px-3 py-1 text-white transition-colors hover:bg-[#b91c1c]"
                >
                  <Square className="h-2.5 w-2.5 fill-current" aria-hidden="true" />
                  <span>Stop share</span>
                </button>
              </div>
            </div>
          )}

          {/* Subtle viewer banner when a remote participant is sharing */}
          {!session.screenSharing && activeScreenSharer && (
            <div className="pointer-events-none absolute inset-x-0 top-3 z-20 flex justify-center px-3">
              <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#1b1b1b]/95 px-3 py-1.5 text-xs text-neutral-100 shadow-xl backdrop-blur-md">
                <MonitorUp className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span>Viewing {activeScreenSharer.name}&apos;s screen</span>
                {canAnnotate ? (
                  <button
                    type="button"
                    onClick={() => setIsAnnotating((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                      isAnnotating
                        ? 'bg-blue-600 text-white'
                        : 'bg-white/[0.1] text-white hover:bg-white/[0.2]'
                    }`}
                  >
                    <PenLine className="h-3 w-3" aria-hidden="true" />
                    <span>{isAnnotating ? 'Annotating' : 'Annotate'}</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] text-neutral-400">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>View only</span>
                  </span>
                )}
              </div>
            </div>
          )}

          {!session.isOnStage && (
            <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border border-white/[0.1] bg-[#1a1a1a] px-3 py-1.5 text-xs text-neutral-200">
              <span>
                Audience mode · {stageParticipants.length} on stage, {audienceCount} listening.
              </span>
              <button
                type="button"
                onClick={session.toggleHand}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  session.handRaised
                    ? 'bg-amber-500 text-neutral-950 hover:bg-amber-400'
                    : 'bg-white/10 text-white hover:bg-white/20'
                }`}
              >
                <Hand className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{session.handRaised ? 'Lower hand' : 'Raise hand'}</span>
              </button>
            </div>
          )}

          {session.breakoutState.active && (
            <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-500/25 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200">
              <div className="flex flex-wrap items-center gap-2">
                <LayoutGrid className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                <span className="font-medium">
                  {session.currentBreakoutId
                    ? session.breakoutState.rooms.find((r) => r.id === session.currentBreakoutId)?.name || 'Breakout Room'
                    : 'Main Room (Breakouts active)'}
                </span>
                {session.breakoutState.broadcastMessage && (
                  <span className="rounded bg-black/40 px-2 py-0.5 text-[11px] text-amber-200">
                    {session.breakoutState.broadcastMessage.senderName}: {session.breakoutState.broadcastMessage.text}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setBreakoutOpen(true)}
                className="rounded bg-emerald-600/30 px-2.5 py-0.5 text-[11px] font-medium text-emerald-100 hover:bg-emerald-600/50"
              >
                Manage Rooms
              </button>
            </div>
          )}

          {session.whiteboardOpen ? (
            <div className="relative h-full min-h-0 flex-1">
              <WhiteboardPanel
                items={session.whiteboardItems}
                selfId={session.selfId}
                selfName={name}
                canClear={session.canModerate}
                canDraw={canAnnotate}
                onAddItem={session.addWhiteboardItem}
                onUpdateItem={session.updateWhiteboardItem}
                onDeleteItem={session.deleteWhiteboardItem}
                onUndo={session.undoWhiteboard}
                onClear={session.clearWhiteboard}
                onClose={() => session.setWhiteboardOpen(false)}
              />
            </div>
          ) : watchOpen ? (
            <div className="relative h-full min-h-0 flex-1">
              <WatchTogetherPanel
                watchState={session.watchState}
                onSetVideo={session.setWatchVideo}
                onSync={session.syncWatchState}
                onClose={() => {
                  setWatchOpen(false);
                  if (session.watchState.active && session.canModerate) {
                    session.closeWatchTogether();
                  }
                }}
              />
            </div>
          ) : stageParticipants.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center rounded-md border border-white/[0.06] bg-[#222222] p-8 text-center">
              <Users className="h-8 w-8 text-neutral-400" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-white">No speakers on stage yet</p>
              <p className="mt-1 text-xs text-neutral-400">
                Raise your hand or ask the host to bring a speaker on stage.
              </p>
            </div>
          ) : isSpotlightView && spotlightParticipant ? (
            <div className="flex h-full min-h-0 flex-col gap-2 lg:flex-row">
              <div className="relative min-h-[220px] flex-1 lg:min-h-0">
                <VideoTile
                  participant={spotlightParticipant}
                  stream={getStreamForParticipant(spotlightParticipant.id)}
                  isLocal={spotlightParticipant.id === session.selfId || spotlightParticipant.id === 'local'}
                  mirrorVideo={mirrorVideo}
                  isPinned={pinnedId === spotlightParticipant.id}
                  isSpotlighted={session.spotlightPeerId === spotlightParticipant.id}
                  onTogglePin={handleTogglePin}
                  onAudioBlocked={handleAudioBlocked}
                  handQueuePosition={handQueuePositionMap.get(spotlightParticipant.id) ?? null}
                  solo
                />
                {activeScreenSharer && spotlightParticipant.id === activeScreenSharer.id && (
                  <AnnotationOverlay
                    strokes={session.annotations}
                    enabled={isAnnotating}
                    selfId={session.selfId || 'local'}
                    selfName={name}
                    canClearAll={canClearAnnotations}
                    isFullscreen={isFullscreen}
                    onToggleFullscreen={() => void toggleFullscreen()}
                    onAddStroke={session.addAnnotation}
                    onUndo={session.undoAnnotation}
                    onClearAll={session.clearAnnotations}
                    onClose={() => setIsAnnotating(false)}
                  />
                )}
              </div>

              <div className="flex h-28 shrink-0 gap-2 overflow-x-auto lg:h-full lg:w-52 lg:flex-col lg:overflow-y-auto">
                {stageParticipants
                  .filter((p) => p.id !== spotlightParticipant.id)
                  .map((participant) => (
                    <div key={participant.id} className="h-full w-40 shrink-0 lg:h-32 lg:w-full">
                      <VideoTile
                        participant={participant}
                        stream={getStreamForParticipant(participant.id)}
                        isLocal={participant.id === session.selfId || participant.id === 'local'}
                        mirrorVideo={mirrorVideo}
                        isPinned={pinnedId === participant.id}
                        isSpotlighted={session.spotlightPeerId === participant.id}
                        onTogglePin={handleTogglePin}
                        onAudioBlocked={handleAudioBlocked}
                        hideRemoteVideo={session.audioOnly}
                        handQueuePosition={handQueuePositionMap.get(participant.id) ?? null}
                        compact
                      />
                    </div>
                  ))}
              </div>
            </div>
          ) : (
            <div className={`grid h-full min-h-0 w-full gap-2 ${gridColsClass}`}>
              {stageParticipants.map((participant) => (
                <div key={participant.id} className="relative min-h-[200px] sm:min-h-0">
                  <VideoTile
                    participant={participant}
                    stream={getStreamForParticipant(participant.id)}
                    isLocal={participant.id === session.selfId || participant.id === 'local'}
                    mirrorVideo={mirrorVideo}
                    isPinned={pinnedId === participant.id}
                    isSpotlighted={session.spotlightPeerId === participant.id}
                    onTogglePin={handleTogglePin}
                    onAudioBlocked={handleAudioBlocked}
                    hideRemoteVideo={session.audioOnly}
                    handQueuePosition={handQueuePositionMap.get(participant.id) ?? null}
                    solo={stageParticipants.length === 1}
                  />
                  {activeScreenSharer && participant.id === activeScreenSharer.id && (
                    <AnnotationOverlay
                      strokes={session.annotations}
                      enabled={isAnnotating}
                      selfId={session.selfId || 'local'}
                      selfName={name}
                      canClearAll={canClearAnnotations}
                      isFullscreen={isFullscreen}
                      onToggleFullscreen={() => void toggleFullscreen()}
                      onAddStroke={session.addAnnotation}
                      onUndo={session.undoAnnotation}
                      onClearAll={session.clearAnnotations}
                      onClose={() => setIsAnnotating(false)}
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Floating Reactions Overlay */}
          <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center overflow-hidden">
            {session.reactions.map((reaction, idx) => {
              const meta = REACTION_LIST.find((r) => r.id === reaction.kind);
              const drift = (idx % 2 === 0 ? 1 : -1) * (12 + ((idx * 17) % 36));
              return (
                <div
                  key={reaction.id}
                  style={{ '--drift-x': `${drift}px` } as React.CSSProperties}
                  className="animate-reaction-float absolute bottom-0 flex flex-col items-center"
                >
                  <span className="text-3xl leading-none">{meta?.emoji || '👍'}</span>
                  <span className="mt-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-white">
                    {reaction.senderName}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Connection Details Popover */}
          {showStats && (
            <div className="animate-scale-in absolute right-4 top-4 z-20 w-72 rounded-xl border border-white/[0.12] bg-[#181818] p-4 shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                <h2 className="text-sm font-semibold text-white">Connection details</h2>
                <button
                  type="button"
                  onClick={() => setShowStats(false)}
                  aria-label="Close connection details"
                  className="rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <dl className="mt-3 space-y-2 text-xs">
                <div className="flex justify-between">
                  <dt className="text-neutral-400">Room ID</dt>
                  <dd className="font-mono text-neutral-100">{roomId}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-400">Signaling</dt>
                  <dd className="capitalize text-neutral-100">{session.connectionStatus}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-400">Call quality</dt>
                  <dd
                    className={`font-semibold capitalize ${
                      session.stats?.connectionQuality === 'poor'
                        ? 'text-red-400'
                        : session.stats?.connectionQuality === 'fair'
                          ? 'text-amber-400'
                          : 'text-emerald-400'
                    }`}
                  >
                    {session.stats?.connectionQuality || 'Connecting'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-400">Video output</dt>
                  <dd className="font-mono text-neutral-100 tabular-nums">
                    {session.audioOnly
                      ? 'Audio-Only'
                      : session.stats?.width && session.stats?.height
                        ? `${session.stats.width}×${session.stats.height}`
                        : 'Off'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-400">Frame rate</dt>
                  <dd className="font-mono text-neutral-100 tabular-nums">
                    {session.stats?.fps ? `${session.stats.fps} fps` : '—'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-400">Upload / Download</dt>
                  <dd className="font-mono text-neutral-100 tabular-nums">
                    {session.stats?.bitrateKbps || session.stats?.inboundBitrateKbps
                      ? `${session.stats?.bitrateKbps ?? 0} / ${session.stats?.inboundBitrateKbps ?? 0} kbps`
                      : '—'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-400">Round-trip time</dt>
                  <dd className="font-mono text-neutral-100 tabular-nums">
                    {session.stats?.rttMs !== null && session.stats?.rttMs !== undefined
                      ? `${session.stats.rttMs} ms`
                      : '—'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-400">Jitter</dt>
                  <dd className="font-mono text-neutral-100 tabular-nums">
                    {session.stats?.jitterMs !== null && session.stats?.jitterMs !== undefined
                      ? `${session.stats.jitterMs} ms`
                      : '—'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-400">Packet loss</dt>
                  <dd className="font-mono text-neutral-100 tabular-nums">
                    {session.stats?.packetLossPct !== undefined
                      ? `${session.stats.packetLossPct}%`
                      : '0%'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-neutral-400">Invite link</dt>
                  <dd>
                    <button
                      type="button"
                      onClick={() => void handleCopyInvite()}
                      className="text-blue-400 hover:underline"
                    >
                      {copiedLink ? 'Copied' : 'Copy'}
                    </button>
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={() => {
                  void session.toggleAudioOnly();
                  setShowStats(false);
                }}
                className={`mt-3 flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  session.audioOnly
                    ? 'bg-sky-600 text-white hover:bg-sky-500'
                    : 'border border-white/[0.12] bg-white/[0.06] text-neutral-100 hover:bg-white/[0.12]'
                }`}
              >
                <AudioLines className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{session.audioOnly ? 'Exit Audio-Only Mode' : 'Switch to Audio-Only (Low Data)'}</span>
              </button>
              <input
                type="text"
                readOnly
                value={inviteUrl}
                aria-label="Meeting invite URL"
                className="mt-2.5 w-full rounded-md border border-white/[0.1] bg-[#0e0e0e] px-2 py-1 font-mono text-[10px] text-neutral-300 focus:outline-none"
              />
            </div>
          )}

          {/* Settings Popover */}
          {activeDockMenu === 'settings' && (
            <div
              data-dock-popover="true"
              className={`animate-scale-in absolute left-1/2 z-40 w-80 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl border border-white/[0.12] bg-[#181818] p-4 shadow-2xl ${
                session.screenSharing ? 'top-24' : 'bottom-3'
              }`}
            >
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                <h2 className="text-sm font-semibold text-white">Meeting settings</h2>
                <button
                  type="button"
                  onClick={() => setActiveDockMenu(null)}
                  aria-label="Close settings"
                  className="rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-3 space-y-4 text-xs">
                <div>
                  <span className="block font-medium text-neutral-300">Video quality</span>
                  <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-[#0d0d0d] p-1">
                    {(['1080p', '720p', '480p'] as VideoQualityPreset[]).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => void handleQualitySelect(preset)}
                        className={`rounded-md py-1.5 font-medium transition-colors ${
                          session.quality === preset
                            ? 'bg-[#2c2c2c] text-white'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        {QUALITY_PRESETS[preset].shortLabel}
                      </button>
                    ))}
                  </div>
                </div>

                {videoDevices.length > 0 && (
                  <div>
                    <label htmlFor="room-camera-select" className="block font-medium text-neutral-300">
                      Camera
                    </label>
                    <select
                      id="room-camera-select"
                      onChange={(e) => void session.switchVideoDevice(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/[0.12] bg-[#0e0e0e] px-2.5 py-2 text-xs text-neutral-100 focus:border-blue-500 focus:outline-none"
                    >
                      {videoDevices.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Camera ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {audioDevices.length > 0 && (
                  <div>
                    <label htmlFor="room-mic-select" className="block font-medium text-neutral-300">
                      Microphone
                    </label>
                    <select
                      id="room-mic-select"
                      onChange={(e) => void session.switchAudioDevice(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/[0.12] bg-[#0e0e0e] px-2.5 py-2 text-xs text-neutral-100 focus:border-blue-500 focus:outline-none"
                    >
                      {audioDevices.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Microphone ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <label className="flex cursor-pointer items-center justify-between pt-1 text-neutral-200">
                  <span>Mirror self preview</span>
                  <input
                    type="checkbox"
                    checked={mirrorVideo}
                    onChange={(e) => handleMirrorToggle(e.target.checked)}
                    className="h-4 w-4 rounded border-neutral-500 bg-transparent text-blue-600 focus:ring-blue-500"
                  />
                </label>

                <p className="border-t border-white/[0.08] pt-2.5 text-[11px] text-neutral-400">
                  Shortcuts: M mute · V camera · S share · H hand · C chat · P participants · F fullscreen
                </p>
              </div>
            </div>
          )}

          {/* Virtual Backgrounds Popover */}
          {activeDockMenu === 'backgrounds' && (
            <div
              data-dock-popover="true"
              className={`animate-scale-in absolute left-1/2 z-40 w-80 max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl border border-white/[0.12] bg-[#181818] p-4 shadow-2xl ${
                session.screenSharing ? 'top-24' : 'bottom-3'
              }`}
            >
              <div className="mb-3 flex items-center justify-between border-b border-white/[0.08] pb-2.5">
                <h2 className="text-sm font-semibold text-white">Virtual background</h2>
                <button
                  type="button"
                  onClick={() => setActiveDockMenu(null)}
                  aria-label="Close virtual background picker"
                  className="rounded p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <VirtualBackgroundPicker
                value={session.virtualBackground}
                onChange={(bg) => void handleBackgroundSelect(bg)}
                variant="dark-surface"
              />
            </div>
          )}

          {/* Reactions Popover */}
          {activeDockMenu === 'reactions' && (
            <div
              data-dock-popover="true"
              className={`animate-scale-in absolute left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-white/[0.12] bg-[#181818] p-2 shadow-2xl ${
                session.screenSharing ? 'top-24' : 'bottom-3'
              }`}
            >
              {REACTION_LIST.map((reaction) => (
                <button
                  key={reaction.id}
                  type="button"
                  onClick={() => {
                    session.sendReaction(reaction.id);
                    setActiveDockMenu(null);
                  }}
                  aria-label={reaction.label}
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-xl transition-transform hover:scale-110 hover:bg-white/10"
                >
                  {reaction.emoji}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  session.toggleHand();
                  setActiveDockMenu(null);
                }}
                className={`ml-1 inline-flex h-10 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors ${
                  session.handRaised
                    ? 'bg-amber-500 text-neutral-950'
                    : 'bg-white/[0.08] text-white hover:bg-white/[0.14]'
                }`}
              >
                <Hand className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{session.handRaised ? 'Lower hand' : 'Raise hand'}</span>
              </button>
            </div>
          )}

          {/* Host & Co-Host Tools Popover */}
          {activeDockMenu === 'hostTools' && session.canModerate && (
            <div
              data-dock-popover="true"
              className={`animate-scale-in absolute left-1/2 z-40 max-h-[75vh] w-64 -translate-x-1/2 overflow-y-auto rounded-xl border border-white/[0.12] bg-[#181818] p-2 shadow-2xl ${
                session.screenSharing ? 'top-24' : 'bottom-3'
              }`}
            >
              <p className="px-2.5 py-1.5 text-[11px] font-semibold text-neutral-400">
                {session.isHost ? 'Host tools' : 'Co-host tools'}
              </p>
              <div className="space-y-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    session.muteAll();
                    setActiveDockMenu(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <MicOff className="h-4 w-4 text-neutral-300" />
                  <span>Mute all participants</span>
                </button>
                {raisedHandCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      session.lowerAllHands();
                      setActiveDockMenu(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-amber-200 hover:bg-white/[0.08]"
                  >
                    <Hand className="h-4 w-4" />
                    <span>Lower all hands ({raisedHandCount})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    session.toggleWaitingRoom();
                    setActiveDockMenu(null);
                  }}
                  className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <span className="flex items-center gap-2.5">
                    <UserCheck className="h-4 w-4 text-blue-400" />
                    <span>Waiting room</span>
                  </span>
                  <span className={`text-[10px] font-semibold ${session.waitingRoomEnabled ? 'text-emerald-400' : 'text-neutral-500'}`}>
                    {session.waitingRoomEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    session.toggleRoomLock();
                    setActiveDockMenu(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  {session.isLocked ? (
                    <Unlock className="h-4 w-4 text-amber-300" />
                  ) : (
                    <Lock className="h-4 w-4 text-neutral-300" />
                  )}
                  <span>{session.isLocked ? 'Unlock meeting' : 'Lock meeting'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBreakoutOpen(true);
                    setActiveDockMenu(null);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <LayoutGrid className="h-4 w-4 text-emerald-400" />
                  <span>Breakout rooms</span>
                </button>
                {session.isHost && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowTitlePasscode(true);
                      setActiveDockMenu(null);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                  >
                    <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    <span>Meeting passcode</span>
                  </button>
                )}

                <div className="my-1.5 border-t border-white/[0.08]" />
                <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                  Participant permissions
                </p>
                {[
                  {
                    key: 'allowMic' as const,
                    label: 'Unmute microphone',
                    enabled: session.permissions.allowMic,
                    Icon: session.permissions.allowMic ? Mic : MicOff,
                  },
                  {
                    key: 'allowCamera' as const,
                    label: 'Start camera',
                    enabled: session.permissions.allowCamera,
                    Icon: session.permissions.allowCamera ? Video : VideoOff,
                  },
                  {
                    key: 'allowAnnotation' as const,
                    label: 'Annotate & whiteboard',
                    enabled: session.permissions.allowAnnotation,
                    Icon: PenLine,
                  },
                  {
                    key: 'allowChat' as const,
                    label: 'Send chat messages',
                    enabled: session.permissions.allowChat,
                    Icon: MessageSquare,
                  },
                ].map(({ key, label, enabled, Icon }) => (
                  <button
                    key={key}
                    type="button"
                    role="switch"
                    aria-checked={enabled}
                    onClick={() => session.updatePermissions({ [key]: !enabled })}
                    className="flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 transition-colors hover:bg-white/[0.08]"
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon
                        className={`h-4 w-4 ${enabled ? 'text-emerald-400' : 'text-red-400'}`}
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                    </span>
                    <span
                      className={`inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                        enabled ? 'bg-emerald-500' : 'bg-neutral-600'
                      }`}
                    >
                      <span
                        className={`h-3 w-3 rounded-full bg-white transition-transform ${
                          enabled ? 'translate-x-3' : 'translate-x-0'
                        }`}
                      />
                    </span>
                  </button>
                ))}
                {session.canModerate && (
                  <>
                    <div className="my-1 border-t border-white/[0.08]" />
                    {confirmEndAll ? (
                      <div className="flex items-center gap-1.5 p-1">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmEndAll(false);
                            setActiveDockMenu(null);
                            session.endMeetingForAll();
                          }}
                          className="flex-1 rounded-lg bg-red-600 px-2 py-1.5 text-center font-semibold text-white hover:bg-red-500"
                        >
                          Confirm end
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmEndAll(false)}
                          className="rounded-lg border border-white/[0.15] px-2.5 py-1.5 text-neutral-200 hover:bg-white/[0.08]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmEndAll(true)}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-red-400 hover:bg-red-500/15"
                      >
                        <PhoneOff className="h-4 w-4" />
                        <span>End meeting for all</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* More Popover (cleanly grouped & scrollable on mobile) */}
          {activeDockMenu === 'more' && (
            <div
              data-dock-popover="true"
              className={`animate-scale-in absolute left-1/2 z-40 max-h-[70vh] w-[calc(100vw-1.5rem)] max-w-[280px] -translate-x-1/2 overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#181818] p-2.5 shadow-2xl sm:w-64 sm:rounded-xl sm:p-2 ${
                session.screenSharing ? 'top-24' : 'bottom-3'
              }`}
            >
              <div className="space-y-0.5 text-xs">
                {/* Mobile Quick Actions (hidden on sm+ because they live directly on desktop dock) */}
                <div className="mb-1.5 space-y-0.5 border-b border-white/[0.08] pb-1.5 sm:hidden">
                  <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                    Quick Controls
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSideTab((prev) => (prev === 'people' ? null : 'people'));
                      setActiveDockMenu(null);
                    }}
                    className="flex min-h-[40px] w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                  >
                    <span className="flex items-center gap-2.5">
                      <Users className="h-4 w-4 text-neutral-300" />
                      <span>Participants</span>
                    </span>
                    <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                      {displayParticipants.length}
                      {session.waitingList.length > 0 ? ` · ${session.waitingList.length} waiting` : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void session.toggleScreenShare();
                      setActiveDockMenu(null);
                    }}
                    className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                  >
                    <MonitorUp className={`h-4 w-4 ${session.screenSharing ? 'text-emerald-400' : 'text-neutral-300'}`} />
                    <span>{session.screenSharing ? 'Stop screen share' : 'Share screen'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveDockMenu('reactions')}
                    className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                  >
                    <Heart className={`h-4 w-4 ${session.handRaised ? 'text-amber-400' : 'text-neutral-300'}`} />
                    <span>Reactions & raise hand</span>
                  </button>
                  {session.canModerate && (
                    <button
                      type="button"
                      onClick={() => setActiveDockMenu('hostTools')}
                      className="flex min-h-[40px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                    >
                      <Shield className="h-4 w-4 text-amber-300" />
                      <span>{session.isHost ? 'Host tools' : 'Moderation'}</span>
                    </button>
                  )}
                </div>

                {/* Audio & Bandwidth */}
                <p className="px-2.5 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                  Audio & Data
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void session.toggleAudioOnly();
                    setActiveDockMenu(null);
                  }}
                  className="flex min-h-[38px] w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <span className="flex items-center gap-2.5">
                    <SignalLow className={`h-4 w-4 ${session.audioOnly ? 'text-sky-400' : 'text-neutral-300'}`} />
                    <span>Audio-only (Low data)</span>
                  </span>
                  <span className={`text-[10px] font-semibold ${session.audioOnly ? 'text-sky-400' : 'text-neutral-500'}`}>
                    {session.audioOnly ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void session.toggleNoiseCancellation();
                    setActiveDockMenu(null);
                  }}
                  className="flex min-h-[38px] w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <span className="flex items-center gap-2.5">
                    <AudioLines className="h-4 w-4 text-sky-400" />
                    <span>Crisp mic (Noise filter)</span>
                  </span>
                  <span className={`text-[10px] font-semibold ${session.noiseCancellationEnabled ? 'text-emerald-400' : 'text-neutral-500'}`}>
                    {session.noiseCancellationEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCaptionsEnabled((prev) => !prev);
                    setActiveDockMenu(null);
                  }}
                  className="flex min-h-[38px] w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <span className="flex items-center gap-2.5">
                    <Subtitles className="h-4 w-4 text-emerald-300" />
                    <span>Live captions (CC)</span>
                  </span>
                  <span className={`text-[10px] font-semibold ${captionsEnabled ? 'text-emerald-400' : 'text-neutral-500'}`}>
                    {captionsEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>

                <div className="my-1 border-t border-white/[0.08]" />
                <p className="px-2.5 pt-0.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
                  Collaborate
                </p>
                <button
                  type="button"
                  onClick={() => {
                    session.setWhiteboardOpen(!session.whiteboardOpen);
                    setActiveDockMenu(null);
                  }}
                  className="flex min-h-[38px] w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <span className="flex items-center gap-2.5">
                    <PenTool className="h-4 w-4 text-blue-400" />
                    <span>Whiteboard</span>
                  </span>
                  {session.whiteboardOpen && (
                    <span className="text-[10px] font-semibold text-emerald-400">ON</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWatchOpen((prev) => !prev);
                    setActiveDockMenu(null);
                  }}
                  className="flex min-h-[38px] w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <span className="flex items-center gap-2.5">
                    <Tv className="h-4 w-4 text-red-400" />
                    <span>Watch Together</span>
                  </span>
                  {watchOpen && (
                    <span className="text-[10px] font-semibold text-emerald-400">ON</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBreakoutOpen(true);
                    setActiveDockMenu(null);
                  }}
                  className="flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <LayoutGrid className="h-4 w-4 text-emerald-400" />
                  <span>Breakout rooms</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSideTab((prev) => (prev === 'polls' ? null : 'polls'));
                    setActiveDockMenu(null);
                  }}
                  className="flex min-h-[38px] w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <span className="flex items-center gap-2.5">
                    <BarChart3 className="h-4 w-4 text-neutral-300" />
                    <span>Polls</span>
                  </span>
                  {openPollsCount > 0 && (
                    <span className="font-mono text-[11px] text-neutral-400 tabular-nums">
                      {openPollsCount}
                    </span>
                  )}
                </button>

                <div className="my-1 border-t border-white/[0.08]" />
                <button
                  type="button"
                  onClick={() => {
                    void session.toggleRecording();
                    setActiveDockMenu(null);
                  }}
                  className="flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  {session.isRecording ? (
                    <Square className="h-4 w-4 fill-red-500 text-red-500" />
                  ) : (
                    <Disc className="h-4 w-4 text-neutral-300" />
                  )}
                  <span>{session.isRecording ? 'Stop recording' : 'Record meeting'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveDockMenu('backgrounds')}
                  className="flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <Sparkles className="h-4 w-4 text-neutral-300" />
                  <span>Virtual background</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSideTab((prev) => (prev === 'notes' ? null : 'notes'));
                    setActiveDockMenu(null);
                  }}
                  className="flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <FileText className="h-4 w-4 text-neutral-300" />
                  <span>AI Notes</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    session.toggleHand();
                    setActiveDockMenu(null);
                  }}
                  className="hidden min-h-[38px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08] sm:flex"
                >
                  <Hand className={`h-4 w-4 ${session.handRaised ? 'text-amber-400' : 'text-neutral-300'}`} />
                  <span>{session.handRaised ? 'Lower hand' : 'Raise hand'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLayoutMode((prev) => (prev === 'grid' ? 'speaker' : 'grid'));
                    setActiveDockMenu(null);
                  }}
                  className="flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08] sm:hidden"
                >
                  <LayoutGrid className="h-4 w-4 text-neutral-300" />
                  <span>{layoutMode === 'grid' ? 'Speaker view' : 'Grid view'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onToggleTheme();
                    setActiveDockMenu(null);
                  }}
                  className="flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08] sm:hidden"
                >
                  <Settings className="h-4 w-4 text-neutral-300" />
                  <span>Home theme: {theme === 'dark' ? 'Dark' : 'Light'}</span>
                </button>
                <div className="my-1 border-t border-white/[0.08]" />
                <button
                  type="button"
                  onClick={() => setActiveDockMenu('settings')}
                  className="flex min-h-[38px] w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-neutral-100 hover:bg-white/[0.08]"
                >
                  <Settings className="h-4 w-4 text-neutral-300" />
                  <span>Settings</span>
                </button>
              </div>
            </div>
          )}

          {/* End Meeting Popover — Host & Co-Hosts ONLY */}
          {activeDockMenu === 'end' && session.canModerate && (
            <div
              data-dock-popover="true"
              className="animate-scale-in absolute bottom-3 right-3 z-30 w-56 rounded-xl border border-white/[0.12] bg-[#181818] p-2 shadow-2xl"
            >
              <button
                type="button"
                onClick={() => {
                  setActiveDockMenu(null);
                  session.endMeetingForAll();
                }}
                className="flex w-full items-center justify-center rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-500"
              >
                End meeting for all
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveDockMenu(null);
                  handleLeave();
                }}
                className="mt-1.5 flex w-full items-center justify-center rounded-lg bg-white/[0.08] px-3 py-2 text-xs font-medium text-neutral-100 transition-colors hover:bg-white/[0.14]"
              >
                Leave meeting
              </button>
            </div>
          )}
        </main>

        {/* Right Workspace Sidebar */}
        {sideTab && (
          <aside className="absolute inset-y-0 right-0 z-20 flex w-full max-w-xs flex-col border-l border-white/[0.08] bg-[#181818] md:static md:w-[300px] md:shrink-0 lg:w-[320px]">
            {/* Clean centered panel title matching screenshot */}
            <div className="relative flex h-12 shrink-0 items-center justify-center border-b border-white/[0.07] px-10">
              <h2 className="truncate text-sm font-semibold text-white tabular-nums">
                {sidePanelTitle}
              </h2>
              <button
                type="button"
                onClick={() => setSideTab(null)}
                aria-label="Close side panel"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-neutral-400 hover:bg-white/[0.08] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {sideTab === 'chat' ? (
              <>
                <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
                  {session.messages.length === 0 ? (
                    <div className="py-12 text-center">
                      <p className="text-sm font-medium text-neutral-300">No messages yet</p>
                      <p className="mt-1 text-xs text-neutral-500">
                        Send a message to everyone, a private DM, or attach a file (up to 2 MB).
                      </p>
                    </div>
                  ) : (
                    session.messages.map((message) => {
                      const isSelf = message.senderId === session.selfId;
                      return (
                        <div key={message.id} className="space-y-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="truncate text-xs font-medium text-neutral-300">
                              {isSelf ? 'You' : message.senderName}
                              {message.isPrivate && (
                                <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                                  DM {isSelf ? `to ${message.recipientName || 'peer'}` : '(private)'}
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-neutral-500 tabular-nums">
                              {formatClockTime(message.timestamp)}
                            </span>
                          </div>
                          <div
                            className={`space-y-2 rounded-lg px-3 py-2 text-sm leading-relaxed text-neutral-100 ${
                              message.isPrivate
                                ? 'border border-amber-500/25 bg-amber-500/10'
                                : 'bg-[#242424]'
                            }`}
                          >
                            {message.text && (
                              <p className="whitespace-pre-wrap break-words">{message.text}</p>
                            )}
                            {message.attachment && (
                              <div className="space-y-1.5">
                                {message.attachment.isImage && (
                                  <img
                                    src={message.attachment.url}
                                    alt={message.attachment.name}
                                    className="max-h-40 rounded-md object-cover"
                                  />
                                )}
                                <a
                                  href={`${message.attachment.url}?download=1`}
                                  download={message.attachment.name}
                                  className="inline-flex max-w-full items-center gap-1.5 rounded border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11px] font-medium text-blue-300 hover:bg-black/50"
                                >
                                  <Download className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">{message.attachment.name}</span>
                                </a>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatEndRef} />
                </div>

                <form onSubmit={handleSendChat} className="space-y-2 border-t border-white/[0.07] p-3">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-neutral-400">To:</span>
                    <select
                      value={chatRecipientId}
                      onChange={(e) => setChatRecipientId(e.target.value)}
                      aria-label="Chat recipient"
                      className="flex-1 rounded border border-white/[0.12] bg-[#101010] px-2 py-1 text-[11px] text-neutral-200 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="">Everyone</option>
                      {displayParticipants
                        .filter((p) => p.id !== session.selfId && p.id !== 'local')
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (Private)
                          </option>
                        ))}
                    </select>
                  </div>

                  {chatFileError && (
                    <p className="text-[11px] text-red-400" role="alert">
                      {chatFileError}
                    </p>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => chatFileInputRef.current?.click()}
                      disabled={!canChat || uploadingFile}
                      aria-label="Attach file"
                      title={canChat ? 'Attach file (max 2 MB)' : 'Chat disabled by host'}
                      className="inline-flex h-[38px] w-[36px] shrink-0 items-center justify-center rounded-lg border border-white/[0.12] bg-[#0f0f0f] text-neutral-300 hover:bg-white/[0.08] disabled:opacity-40"
                    >
                      <Paperclip className="h-4 w-4" />
                    </button>
                    <input
                      ref={chatFileInputRef}
                      type="file"
                      disabled={!canChat}
                      onChange={(e) => void handleChatFileChange(e)}
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.md,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.zip"
                      className="hidden"
                    />
                    <input
                      type="text"
                      value={chatDraft}
                      disabled={!canChat}
                      onChange={(e) => setChatDraft(e.target.value)}
                      placeholder={
                        !canChat
                          ? 'Chat disabled by host'
                          : chatRecipientId
                            ? 'Private message…'
                            : 'Type message here…'
                      }
                      maxLength={1000}
                      className="min-h-[38px] flex-1 rounded-lg border border-white/[0.12] bg-[#0f0f0f] px-3 text-xs text-white placeholder:text-neutral-500 focus:border-blue-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    <button
                      type="submit"
                      aria-label="Send message"
                      disabled={!canChat || !chatDraft.trim()}
                      className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white transition-colors hover:bg-blue-500 disabled:opacity-40"
                    >
                      <Send className="h-4 w-4" />
                    </button>
                  </div>
                </form>
              </>
            ) : sideTab === 'polls' ? (
              <PollsPanel
                polls={session.polls}
                myVotes={session.myVotes}
                isHost={session.canModerate}
                onCreatePoll={session.createPoll}
                onVote={session.votePoll}
                onClosePoll={session.closePoll}
              />
            ) : sideTab === 'notes' ? (
              <AiNotesPanel
                roomId={roomId}
                roomTitle={session.roomTitle || initialTitle || 'HD Meeting'}
                durationSec={elapsedSeconds}
                participants={displayParticipants.map((p) => p.name)}
                chatMessages={session.messages}
                localStream={session.localStream}
                remoteStreams={session.remoteStreams}
                transcript={transcript}
                summary={summaryNotes}
                onAddEntry={(entry) => setTranscript((prev) => [...prev, entry])}
                onDeleteEntry={(id) =>
                  setTranscript((prev) => prev.filter((item) => item.id !== id))
                }
                onSummaryChange={setSummaryNotes}
              />
            ) : (
              <div className="flex flex-1 flex-col overflow-hidden">
                {/* Compact search & filters only when needed (more than 1 participant) */}
                {displayParticipants.length > 1 && (
                  <div className="space-y-2 border-b border-white/[0.06] px-3 py-2.5">
                    <div className="relative">
                      <Search
                        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-500"
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        value={peopleSearch}
                        onChange={(e) => setPeopleSearch(e.target.value)}
                        placeholder="Find a participant…"
                        aria-label="Search participants"
                        className="min-h-[32px] w-full rounded-lg border border-white/[0.08] bg-[#101010] pl-8 pr-3 text-xs text-white placeholder:text-neutral-500 focus:border-blue-500 focus:outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-4 gap-1 rounded-md bg-[#101010] p-0.5 text-[11px]">
                      {(['all', 'stage', 'hands', 'audience'] as PeopleFilter[]).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setPeopleFilter(f)}
                          className={`rounded py-1 font-medium capitalize transition-colors tabular-nums ${
                            peopleFilter === f
                              ? 'bg-[#2a2a2a] text-white'
                              : 'text-neutral-400 hover:text-white'
                          }`}
                        >
                          {f === 'hands'
                            ? `Hand (${raisedHandCount})`
                            : f === 'audience'
                              ? `Aud (${audienceCount})`
                              : f}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Waiting Room Queue for Host & Co-Host */}
                {session.canModerate && (session.waitingList.length > 0 || session.waitingRoomEnabled) && (
                  <div className="border-b border-white/[0.07] bg-blue-500/[0.06] px-3 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-blue-300">
                        Waiting room ({session.waitingList.length})
                      </span>
                      <div className="flex items-center gap-1.5">
                        {session.waitingList.length > 1 && (
                          <button
                            type="button"
                            onClick={session.admitAllWaiting}
                            className="rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white hover:bg-emerald-500"
                          >
                            Admit all
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={session.toggleWaitingRoom}
                          className="rounded border border-white/15 px-1.5 py-0.5 text-[10px] text-neutral-300 hover:bg-white/10"
                        >
                          {session.waitingRoomEnabled ? 'ON' : 'OFF'}
                        </button>
                      </div>
                    </div>
                    {session.waitingList.length > 0 && (
                      <ul className="mt-2 space-y-1.5">
                        {session.waitingList.map((wp) => (
                          <li key={wp.id} className="flex items-center justify-between gap-2 rounded bg-black/30 px-2 py-1.5">
                            <span className="truncate text-neutral-200">{wp.name}</span>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => session.admitPeer(wp.id)}
                                className="rounded bg-emerald-600 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-emerald-500"
                              >
                                Admit
                              </button>
                              <button
                                type="button"
                                onClick={() => session.denyPeer(wp.id)}
                                className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-neutral-300 hover:bg-red-500/30 hover:text-red-200"
                              >
                                Deny
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {/* Ordered Hand-Raising Speaker Queue */}
                {raisedHandQueue.length > 0 && (
                  <div className="border-b border-white/[0.07] bg-amber-500/[0.08] px-3 py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
                        <Hand className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Speaker queue ({raisedHandQueue.length})</span>
                      </span>
                      {session.canModerate && (
                        <button
                          type="button"
                          onClick={session.lowerAllHands}
                          className="rounded border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/25"
                        >
                          Lower all
                        </button>
                      )}
                    </div>
                    <ol className="mt-2 space-y-1.5">
                      {raisedHandQueue.map((queued, idx) => {
                        const isSelf = queued.id === session.selfId || queued.id === 'local';
                        const waitSec = queued.handRaisedAt
                          ? Math.max(0, Math.floor((Date.now() - queued.handRaisedAt) / 1000))
                          : 0;
                        const waitLabel =
                          waitSec < 15
                            ? 'just now'
                            : waitSec < 60
                              ? `${waitSec}s`
                              : `${Math.floor(waitSec / 60)}m`;
                        return (
                          <li
                            key={queued.id}
                            className="flex items-center justify-between gap-2 rounded-md bg-black/35 px-2 py-1.5"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px] font-bold tabular-nums ${
                                  idx === 0
                                    ? 'bg-amber-400 text-neutral-950'
                                    : 'bg-amber-500/20 text-amber-200'
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <p className="flex items-center gap-1.5 truncate font-medium text-neutral-100">
                                  <span className="truncate">
                                    {queued.name}
                                    {isSelf ? ' (me)' : ''}
                                  </span>
                                  {queued.isSimulated && (
                                    <span className="shrink-0 rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-300">
                                      Demo
                                    </span>
                                  )}
                                </p>
                                <p className="text-[10px] text-neutral-400">
                                  {idx === 0 ? 'Next to speak' : `#${idx + 1} in line`} · {waitLabel}
                                  {!queued.onStage ? ' · Audience' : ''}
                                </p>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {session.canModerate && !queued.onStage && (
                                <button
                                  type="button"
                                  onClick={() => session.promoteToStage(queued.id)}
                                  className="rounded bg-blue-600 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-blue-500"
                                >
                                  Stage
                                </button>
                              )}
                              {(session.canModerate || isSelf) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    isSelf ? session.toggleHand() : session.lowerPeerHand(queued.id)
                                  }
                                  className="rounded bg-white/10 px-2 py-0.5 text-[10px] font-medium text-neutral-200 hover:bg-white/20"
                                >
                                  Lower
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}

                {/* Minimal Zoom-style Participants List */}
                <ul className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-2.5">
                  {filteredPeople.length === 0 ? (
                    <li className="py-8 text-center text-xs text-neutral-500">
                      No participants match this filter.
                    </li>
                  ) : (
                    filteredPeople.map((participant) => {
                      const isSelf = participant.id === session.selfId || participant.id === 'local';
                      const isPinned = pinnedId === participant.id;
                      const isSpotlighted = session.spotlightPeerId === participant.id;
                      const isExpanded = expandedPeerId === participant.id;
                      const isTargetCoHost = session.coHostIds.includes(participant.id) || participant.role === 'cohost';
                      const roleSuffix =
                        participant.role === 'host' && isSelf
                          ? ' (Host, me)'
                          : participant.role === 'host'
                            ? ' (Host)'
                            : isTargetCoHost && isSelf
                              ? ' (Co-Host, me)'
                              : isTargetCoHost
                                ? ' (Co-Host)'
                                : isSelf
                                  ? ' (me)'
                                  : '';

                      return (
                        <li key={participant.id} className="rounded-lg transition-colors hover:bg-white/[0.04]">
                          <div className="flex items-center justify-between gap-2 px-2 py-2">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <AvatarCircle
                                name={participant.name}
                                color={participant.avatarColor}
                                avatarUrl={participant.avatarUrl}
                                className="h-7 w-7 text-[11px]"
                              />
                              <div className="min-w-0">
                                <p className="flex items-center gap-1.5 truncate text-xs font-medium text-neutral-100">
                                  <span className="truncate">
                                    {participant.name}
                                    <span className="font-normal text-neutral-400">{roleSuffix}</span>
                                  </span>
                                  {participant.isSimulated && (
                                    <span className="shrink-0 rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-300">
                                      Demo
                                    </span>
                                  )}
                                </p>
                                {(participant.screenSharing || isSpotlighted || !participant.onStage) && (
                                  <p className="text-[10px] text-neutral-400">
                                    {!participant.onStage
                                      ? 'Audience'
                                      : [
                                          isSpotlighted ? 'Spotlight' : '',
                                          participant.screenSharing ? 'Sharing' : '',
                                        ]
                                          .filter(Boolean)
                                          .join(' · ')}
                                  </p>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 items-center gap-1 text-neutral-400">
                              {participant.handRaised && (
                                <span
                                  className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1 py-0.5 font-mono text-[10px] font-semibold text-amber-300 tabular-nums"
                                  aria-label={`Hand raised #${handQueuePositionMap.get(participant.id) ?? ''}`}
                                >
                                  <Hand className="h-3 w-3" aria-hidden="true" />
                                  <span>{handQueuePositionMap.get(participant.id) ?? ''}</span>
                                </span>
                              )}
                              {participant.onStage && (
                                <>
                                  {participant.audioEnabled ? (
                                    <Mic className="h-3.5 w-3.5 text-neutral-400" aria-label="Mic on" />
                                  ) : (
                                    <MicOff className="h-3.5 w-3.5 text-red-400" aria-label="Muted" />
                                  )}
                                  {!participant.videoEnabled && (
                                    <VideoOff className="h-3.5 w-3.5 text-neutral-500" aria-label="Camera off" />
                                  )}
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedPeerId((prev) =>
                                    prev === participant.id ? null : participant.id
                                  )
                                }
                                aria-label={`More actions for ${participant.name}`}
                                className={`rounded p-1 transition-colors hover:bg-white/[0.1] hover:text-white ${
                                  isExpanded ? 'bg-white/[0.1] text-white' : ''
                                }`}
                              >
                                <MoreHorizontal className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {/* Expandable per-participant host, co-host, DM & pin actions */}
                          {isExpanded && (
                            <div className="flex flex-wrap items-center gap-1 px-2 pb-2 pl-11">
                              {participant.onStage && (
                                <button
                                  type="button"
                                  onClick={() => handleTogglePin(participant.id)}
                                  className="inline-flex items-center gap-1 rounded bg-white/[0.08] px-2 py-1 text-[10px] font-medium text-neutral-200 hover:bg-white/[0.14]"
                                >
                                  {isPinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                                  <span>{isPinned ? 'Unpin' : 'Pin'}</span>
                                </button>
                              )}

                              {!isSelf && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setChatRecipientId(participant.id);
                                    setSideTab('chat');
                                    setExpandedPeerId(null);
                                  }}
                                  className="inline-flex items-center gap-1 rounded bg-white/[0.08] px-2 py-1 text-[10px] font-medium text-blue-300 hover:bg-white/[0.14]"
                                >
                                  <MessageSquare className="h-3 w-3" />
                                  <span>DM</span>
                                </button>
                              )}

                              {isSelf && !session.isHost && participant.onStage && (
                                <button
                                  type="button"
                                  onClick={session.leaveStage}
                                  className="inline-flex items-center gap-1 rounded bg-white/[0.08] px-2 py-1 text-[10px] font-medium text-neutral-200 hover:bg-white/[0.14]"
                                >
                                  <UserMinus className="h-3 w-3" />
                                  <span>Step down</span>
                                </button>
                              )}

                              {session.canModerate && !isSelf && (
                                <>
                                  {!participant.onStage ? (
                                    <button
                                      type="button"
                                      onClick={() => session.promoteToStage(participant.id)}
                                      className="inline-flex items-center gap-1 rounded bg-blue-600/25 px-2 py-1 text-[10px] font-medium text-blue-300 hover:bg-blue-600/35"
                                    >
                                      <UserPlus className="h-3 w-3" />
                                      <span>Bring to stage</span>
                                    </button>
                                  ) : (
                                    <>
                                      {participant.audioEnabled && (participant.role !== 'host' || session.isHost) && (
                                        <button
                                          type="button"
                                          onClick={() => session.mutePeer(participant.id)}
                                          className="inline-flex items-center gap-1 rounded bg-white/[0.08] px-2 py-1 text-[10px] font-medium text-neutral-200 hover:bg-red-500/20 hover:text-red-300"
                                        >
                                          <MicOff className="h-3 w-3" />
                                          <span>Mute</span>
                                        </button>
                                      )}
                                      {participant.videoEnabled && (participant.role !== 'host' || session.isHost) && (
                                        <button
                                          type="button"
                                          onClick={() => session.stopPeerVideo(participant.id)}
                                          className="inline-flex items-center gap-1 rounded bg-white/[0.08] px-2 py-1 text-[10px] font-medium text-neutral-200 hover:bg-red-500/20 hover:text-red-300"
                                        >
                                          <VideoOff className="h-3 w-3" />
                                          <span>Stop cam</span>
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          session.setSpotlight(isSpotlighted ? null : participant.id)
                                        }
                                        className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[10px] font-medium ${
                                          isSpotlighted
                                            ? 'bg-amber-500/20 text-amber-200'
                                            : 'bg-white/[0.08] text-neutral-200 hover:bg-white/[0.14]'
                                        }`}
                                      >
                                        <Star className="h-3 w-3" />
                                        <span>{isSpotlighted ? 'Unspotlight' : 'Spotlight'}</span>
                                      </button>
                                      {participant.role !== 'host' && (session.isHost || !isTargetCoHost) && (
                                        <button
                                          type="button"
                                          onClick={() => session.demoteToAudience(participant.id)}
                                          className="inline-flex items-center gap-1 rounded bg-white/[0.08] px-2 py-1 text-[10px] font-medium text-neutral-300 hover:bg-white/[0.14]"
                                        >
                                          <UserMinus className="h-3 w-3" />
                                          <span>Audience</span>
                                        </button>
                                      )}
                                    </>
                                  )}

                                  {session.isHost && (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          session.setCoHost(participant.id, !isTargetCoHost);
                                          setExpandedPeerId(null);
                                        }}
                                        className="inline-flex items-center gap-1 rounded bg-blue-500/15 px-2 py-1 text-[10px] font-medium text-blue-300 hover:bg-blue-500/25"
                                      >
                                        <Shield className="h-3 w-3" />
                                        <span>{isTargetCoHost ? 'Remove co-host' : 'Make co-host'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          session.transferHost(participant.id);
                                          setExpandedPeerId(null);
                                        }}
                                        className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-1 text-[10px] font-medium text-amber-300 hover:bg-amber-500/25"
                                        aria-label={`Make ${participant.name} host`}
                                      >
                                        <Crown className="h-3 w-3" />
                                        <span>Make host</span>
                                      </button>
                                    </>
                                  )}

                                  {participant.role !== 'host' && (session.isHost || !isTargetCoHost) && (
                                    <button
                                      type="button"
                                      onClick={() => session.kickPeer(participant.id)}
                                      className="inline-flex items-center gap-1 rounded bg-red-500/15 px-2 py-1 text-[10px] font-medium text-red-300 hover:bg-red-500/25"
                                    >
                                      <UserX className="h-3 w-3" />
                                      <span>Remove</span>
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })
                  )}
                </ul>

                {/* Pinned 3-button Participants footer matching reference screenshot */}
                <div ref={peopleMoreRef} className="relative shrink-0 border-t border-white/[0.07] px-3 py-3">
                  {showPeopleMore && (
                    <div className="animate-scale-in absolute bottom-full right-3 mb-2 w-52 rounded-xl border border-white/[0.12] bg-[#202020] p-1.5 shadow-2xl">
                      <p className="px-2.5 py-1 text-[10px] font-medium text-neutral-400 tabular-nums">
                        Stage {stageParticipants.length}/{MAX_STAGE_SPEAKERS} · Room {displayParticipants.length}/{MAX_ROOM_PARTICIPANTS}
                      </p>
                      {session.canModerate && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              session.toggleRoomLock();
                              setShowPeopleMore(false);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-neutral-100 hover:bg-white/[0.08]"
                          >
                            {session.isLocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
                            <span>{session.isLocked ? 'Unlock meeting' : 'Lock meeting'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              session.toggleWaitingRoom();
                              setShowPeopleMore(false);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-neutral-100 hover:bg-white/[0.08]"
                          >
                            <UserCheck className="h-3.5 w-3.5 text-blue-400" />
                            <span>{session.waitingRoomEnabled ? 'Disable waiting room' : 'Enable waiting room'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              session.lowerAllHands();
                              setShowPeopleMore(false);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-neutral-100 hover:bg-white/[0.08]"
                          >
                            <Hand className="h-3.5 w-3.5" />
                            <span>Lower all hands</span>
                          </button>
                          {session.isHost && (
                            <button
                              type="button"
                              onClick={() => {
                                setShowTitlePasscode(true);
                                setShowPeopleMore(false);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-neutral-100 hover:bg-white/[0.08]"
                            >
                              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                              <span>Passcode settings</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setActiveDockMenu('hostTools');
                              setShowPeopleMore(false);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-neutral-100 hover:bg-white/[0.08]"
                          >
                            <Shield className="h-3.5 w-3.5 text-blue-400" />
                            <span>Participant permissions</span>
                          </button>
                          {session.canModerate && (
                            <>
                              <div className="my-1 border-t border-white/[0.08]" />
                              <button
                                type="button"
                                onClick={() => {
                                  setShowPeopleMore(false);
                                  session.endMeetingForAll();
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-red-400 hover:bg-red-500/15"
                              >
                                <PhoneOff className="h-3.5 w-3.5" />
                                <span>End meeting for all</span>
                              </button>
                            </>
                          )}
                        </>
                      )}
                      {!session.canModerate && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              session.toggleHand();
                              setShowPeopleMore(false);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-neutral-100 hover:bg-white/[0.08]"
                          >
                            <Hand className="h-3.5 w-3.5" />
                            <span>{session.handRaised ? 'Lower hand' : 'Raise hand'}</span>
                          </button>
                          {session.isOnStage && (
                            <button
                              type="button"
                              onClick={() => {
                                session.leaveStage();
                                setShowPeopleMore(false);
                              }}
                              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-neutral-100 hover:bg-white/[0.08]"
                            >
                              <UserMinus className="h-3.5 w-3.5" />
                              <span>Step down to audience</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyInvite()}
                      className="inline-flex min-h-[34px] items-center justify-center rounded-full bg-[#2a2a2a] px-3 text-xs font-medium text-white transition-colors hover:bg-[#383838]"
                    >
                      {copiedLink ? 'Copied' : 'Invite'}
                    </button>

                    {session.canModerate ? (
                      <button
                        type="button"
                        onClick={session.muteAll}
                        className="inline-flex min-h-[34px] items-center justify-center rounded-full bg-[#2a2a2a] px-3 text-xs font-medium text-white transition-colors hover:bg-[#383838]"
                      >
                        Mute all
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={session.toggleHand}
                        className={`inline-flex min-h-[34px] items-center justify-center rounded-full px-3 text-xs font-medium transition-colors ${
                          session.handRaised
                            ? 'bg-amber-500 text-neutral-950 hover:bg-amber-400'
                            : 'bg-[#2a2a2a] text-white hover:bg-[#383838]'
                        }`}
                      >
                        {session.handRaised ? 'Lower' : 'Hand'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowPeopleMore((prev) => !prev)}
                      className={`inline-flex min-h-[34px] items-center justify-center rounded-full px-3 text-xs font-medium transition-colors ${
                        showPeopleMore
                          ? 'bg-[#3d3d3d] text-white'
                          : 'bg-[#2a2a2a] text-white hover:bg-[#383838]'
                      }`}
                    >
                      More
                    </button>
                  </div>
                </div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Live Captions Floating Bar */}
      {captionsEnabled && (
        <LiveCaptionsBar
          captions={displayCaptions}
          lang={captionLang}
          translateTo={captionTranslateTo}
          engineMode={liveCaptions.engineMode}
          engineStatus={liveCaptions.engineStatus}
          errorText={liveCaptions.errorText}
          onChangeLang={setCaptionLang}
          onChangeTranslate={setCaptionTranslateTo}
          onToggleEngine={liveCaptions.toggleEngine}
          onRetry={liveCaptions.retry}
          onClose={() => setCaptionsEnabled(false)}
        />
      )}

      {/* Breakout Rooms Modal */}
      <BreakoutRoomsPanel
        open={breakoutOpen}
        breakoutState={session.breakoutState}
        participants={displayParticipants}
        selfId={session.selfId}
        canModerate={session.canModerate}
        currentBreakoutId={session.currentBreakoutId}
        onCreate={session.createBreakoutRooms}
        onAssign={session.assignBreakoutPeer}
        onJoinRoom={session.joinBreakoutRoom}
        onBroadcast={session.broadcastBreakout}
        onCloseAll={session.closeBreakoutRooms}
        onClosePanel={() => setBreakoutOpen(false)}
      />

      {/* Bottom 3-Zone Control Dock (simplified single-row 5-button layout on mobile, full dock on desktop) */}
      {!session.screenSharing && (
      <footer
        ref={footerRef}
        className="shrink-0 border-t border-white/[0.07] bg-[#0b0b0b] px-2 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] sm:px-4"
      >
        <div className="flex w-full flex-nowrap items-center justify-between gap-1">
          {/* Left Zone: Audio & Video */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={session.toggleAudio}
              className={`relative flex h-12 min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[11px] font-medium transition-colors hover:bg-white/[0.08] ${
                !canUseMic && !session.audioEnabled
                  ? 'text-neutral-500'
                  : session.audioEnabled
                    ? 'text-neutral-200'
                    : 'text-red-400'
              }`}
              aria-label={
                !canUseMic && !session.audioEnabled
                  ? 'Microphone disabled by host'
                  : session.audioEnabled
                    ? 'Mute microphone'
                    : 'Unmute microphone'
              }
              title={!canUseMic && !session.audioEnabled ? 'Microphone disabled by host' : undefined}
            >
              {session.audioEnabled ? (
                <Mic className="h-[18px] w-[18px]" />
              ) : !canUseMic ? (
                <span className="relative">
                  <MicOff className="h-[18px] w-[18px]" />
                  <Lock className="absolute -right-1.5 -top-1 h-2.5 w-2.5 text-amber-400" />
                </span>
              ) : (
                <MicOff className="h-[18px] w-[18px]" />
              )}
              <span>{session.audioEnabled ? 'Audio' : !canUseMic ? 'Locked' : 'Unmute'}</span>
            </button>

            <button
              type="button"
              onClick={() => void session.toggleVideo()}
              className={`relative flex h-12 min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[11px] font-medium transition-colors hover:bg-white/[0.08] ${
                !canUseCamera && !session.videoEnabled
                  ? 'text-neutral-500'
                  : session.videoEnabled
                    ? 'text-neutral-200'
                    : 'text-red-400'
              }`}
              aria-label={
                !canUseCamera && !session.videoEnabled
                  ? 'Camera disabled by host'
                  : session.videoEnabled
                    ? 'Stop video'
                    : 'Start video'
              }
              title={!canUseCamera && !session.videoEnabled ? 'Camera disabled by host' : undefined}
            >
              {session.videoEnabled ? (
                <Video className="h-[18px] w-[18px]" />
              ) : !canUseCamera ? (
                <span className="relative">
                  <VideoOff className="h-[18px] w-[18px]" />
                  <Lock className="absolute -right-1.5 -top-1 h-2.5 w-2.5 text-amber-400" />
                </span>
              ) : (
                <VideoOff className="h-[18px] w-[18px]" />
              )}
              <span>{!canUseCamera && !session.videoEnabled ? 'Locked' : 'Video'}</span>
            </button>
          </div>

          {/* Center Zone: Chat + More on mobile; full desktop controls on sm+ */}
          <div className="flex items-center justify-center gap-1">
            <button
              type="button"
              onClick={() => setSideTab((prev) => (prev === 'people' ? null : 'people'))}
              className={`relative hidden h-12 min-w-[66px] flex-col items-center justify-center gap-0.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors sm:flex ${
                sideTab === 'people'
                  ? 'bg-white/[0.1] text-white'
                  : 'text-neutral-200 hover:bg-white/[0.08]'
              }`}
              aria-label="Toggle participants"
            >
              <div className="relative flex items-center">
                <Users className="h-[18px] w-[18px]" />
                <span className="ml-0.5 font-mono text-[10px] leading-none text-neutral-300 tabular-nums">
                  {displayParticipants.length}
                </span>
                {raisedHandQueue.length > 0 ? (
                  <span
                    className="ml-1 inline-flex items-center rounded bg-amber-400 px-1 py-px font-mono text-[9px] font-bold leading-none text-neutral-950 tabular-nums"
                    aria-label={`${raisedHandQueue.length} raised hands`}
                  >
                    {raisedHandQueue.length}
                  </span>
                ) : (
                  session.waitingList.length > 0 && (
                    <span className="ml-1 h-2 w-2 rounded-full bg-amber-400" aria-hidden="true" />
                  )
                )}
              </div>
              <span>Participants</span>
            </button>

            <button
              type="button"
              onClick={() => setSideTab((prev) => (prev === 'chat' ? null : 'chat'))}
              className={`relative flex h-12 min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors ${
                sideTab === 'chat'
                  ? 'bg-white/[0.1] text-white'
                  : 'text-neutral-200 hover:bg-white/[0.08]'
              }`}
              aria-label="Toggle chat"
            >
              <div className="relative">
                <MessageSquare className="h-[18px] w-[18px]" />
                {unreadChat > 0 && sideTab !== 'chat' && (
                  <span className="absolute -right-2 -top-1 rounded bg-blue-600 px-1 py-px font-mono text-[9px] font-semibold leading-none text-white tabular-nums">
                    {unreadChat}
                  </span>
                )}
              </div>
              <span>Chat</span>
            </button>

            <button
              type="button"
              onClick={() => toggleDockMenu('reactions')}
              className={`hidden h-12 min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors sm:flex ${
                activeDockMenu === 'reactions' || session.handRaised
                  ? 'bg-white/[0.1] text-white'
                  : 'text-neutral-200 hover:bg-white/[0.08]'
              }`}
              aria-label="Reactions and raise hand"
            >
              <Heart
                className={`h-[18px] w-[18px] ${session.handRaised ? 'text-amber-400' : ''}`}
              />
              <span>React</span>
            </button>

            <button
              type="button"
              onClick={() => void session.toggleScreenShare()}
              className={`hidden h-12 min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors md:flex ${
                session.screenSharing
                  ? 'bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30'
                  : 'text-neutral-200 hover:bg-white/[0.08]'
              }`}
              aria-label={session.screenSharing ? 'Stop sharing screen' : 'Share screen'}
            >
              <MonitorUp className="h-[18px] w-[18px]" />
              <span>{session.screenSharing ? 'Stop' : 'Share'}</span>
            </button>

            {hasActiveScreenShare && (
              <button
                type="button"
                onClick={() => setIsAnnotating((prev) => !prev)}
                disabled={!canAnnotate}
                className={`flex h-12 min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-lg px-2 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                  isAnnotating
                    ? 'bg-blue-600/25 text-blue-300'
                    : 'text-neutral-200 hover:bg-white/[0.08]'
                }`}
                aria-label="Toggle screen share annotations"
                aria-pressed={isAnnotating}
                title={canAnnotate ? 'Annotate screen' : 'Annotation disabled by host'}
              >
                <PenLine className="h-[18px] w-[18px]" />
                <span>Annotate</span>
              </button>
            )}

            {session.canModerate && (
              <button
                type="button"
                onClick={() => toggleDockMenu('hostTools')}
                className={`hidden h-12 min-w-[60px] flex-col items-center justify-center gap-0.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors lg:flex ${
                  activeDockMenu === 'hostTools'
                    ? 'bg-white/[0.1] text-white'
                    : 'text-neutral-200 hover:bg-white/[0.08]'
                }`}
                aria-label={session.isHost ? 'Host tools' : 'Co-host tools'}
              >
                <Shield className="h-[18px] w-[18px]" />
                <span>{session.isHost ? 'Host tools' : 'Moderation'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => toggleDockMenu('more')}
              className={`relative flex h-12 min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-lg px-2.5 text-[11px] font-medium transition-colors ${
                activeDockMenu === 'more' ||
                activeDockMenu === 'settings' ||
                activeDockMenu === 'backgrounds'
                  ? 'bg-white/[0.1] text-white'
                  : 'text-neutral-200 hover:bg-white/[0.08]'
              }`}
              aria-label="More meeting options"
            >
              <div className="relative">
                <MoreHorizontal className="h-[18px] w-[18px]" />
                {(isAnyRecording ||
                  openPollsCount > 0 ||
                  session.waitingList.length > 0 ||
                  raisedHandQueue.length > 0 ||
                  session.audioOnly) && (
                  <span
                    className={`absolute -right-1.5 -top-0.5 h-2 w-2 rounded-full ${
                      isAnyRecording
                        ? 'bg-red-500'
                        : raisedHandQueue.length > 0 || session.waitingList.length > 0
                          ? 'bg-amber-400'
                          : session.audioOnly
                            ? 'bg-sky-400'
                            : 'bg-blue-500'
                    }`}
                  />
                )}
              </div>
              <span>More</span>
            </button>
          </div>

          {/* Right Zone: End / Leave */}
          <div className="flex items-center">
            <button
              type="button"
              onClick={() => {
                if (session.canModerate) {
                  toggleDockMenu('end');
                } else {
                  handleLeave();
                }
              }}
              className="flex h-12 min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-lg px-3 text-[11px] font-medium text-red-400 transition-colors hover:bg-red-500/15 hover:text-red-300"
              aria-label={session.canModerate ? 'End or leave meeting' : 'Leave meeting'}
            >
              <XCircle className="h-[18px] w-[18px]" />
              <span>{session.canModerate ? 'End' : 'Leave'}</span>
            </button>
          </div>
        </div>
      </footer>
      )}

      {/* Kicked / Ended Meeting Exit Overlay */}
      {session.exitReason && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-md">
          <div className="animate-scale-in w-full max-w-sm rounded-2xl border border-white/[0.12] bg-[#181818] p-6 text-center shadow-2xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-500/15 text-red-400">
              <PhoneOff className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-white">Meeting closed</h2>
            <p className="mt-1.5 text-sm text-neutral-300">{session.exitReason}</p>
            <button
              type="button"
              onClick={handleLeave}
              className="mt-6 inline-flex min-h-[42px] w-full items-center justify-center rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
            >
              Back to Home
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
