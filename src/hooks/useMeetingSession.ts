import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_ROOM_PERMISSIONS,
  EMPTY_RECORDING_STATE,
  QUALITY_PRESETS,
  type AnnotationStroke,
  type BreakoutState,
  type CaptionEvent,
  type ChatFileAttachment,
  type ChatMessage,
  type ClientToServerMessage,
  type ConnectionQualityGrade,
  type ParticipantState,
  type PeerConnectionStats,
  type PollSummary,
  type ReactionEvent,
  type ReactionKind,
  type RecordingState,
  type RoomPermissions,
  type ServerToClientMessage,
  type VideoQualityPreset,
  type VirtualBackgroundId,
  type WaitingParticipant,
  type WatchTogetherState,
  type WhiteboardItem,
} from '../shared/types';
import {
  createVirtualBackgroundProcessor,
  type VirtualBackgroundController,
} from '../lib/virtualBackground';
import {
  createNoiseCancellationChain,
  type NoiseFilterController,
} from '../lib/noiseCancellation';
import { playRecordingAnnouncement } from '../lib/recordingVoice';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

interface JoinOptions {
  roomId: string;
  title: string;
  name: string;
  avatarUrl?: string;
  passcode?: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  quality: VideoQualityPreset;
  virtualBackground: VirtualBackgroundId;
  localStream: MediaStream | null;
  selectedAudioDeviceId?: string;
  selectedVideoDeviceId?: string;
}

const EMPTY_BREAKOUT: BreakoutState = {
  active: false,
  rooms: [],
  assignments: {},
  endsAt: null,
  broadcastMessage: null,
};

const EMPTY_WATCH: WatchTogetherState = {
  active: false,
  kind: 'youtube',
  url: '',
  isPlaying: false,
  currentTime: 0,
  updatedAt: 0,
  updatedByName: '',
};

function getOrCreateClientToken(): string {
  try {
    const key = 'relay:clientToken';
    const existing = window.sessionStorage.getItem(key);
    if (existing && existing.length >= 16) return existing;
    const token = crypto.randomUUID();
    window.sessionStorage.setItem(key, token);
    return token;
  } catch {
    return crypto.randomUUID();
  }
}

function getStoredHostToken(roomId: string): string | undefined {
  try {
    return window.sessionStorage.getItem(`relay:hostToken:${roomId}`) || undefined;
  } catch {
    return undefined;
  }
}

async function applySenderBitrate(pc: RTCPeerConnection, maxBitrate: number): Promise<void> {
  const senders = pc.getSenders();
  for (const sender of senders) {
    if (sender.track?.kind !== 'video') continue;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = maxBitrate;
      await sender.setParameters(params);
    } catch {
      // Some browsers restrict setParameters before negotiation completes
    }
  }
}

export interface UseMeetingSessionReturn {
  connectionStatus: ConnectionStatus;
  errorMessage: string | null;
  selfId: string | null;
  hostId: string | null;
  coHostIds: string[];
  isHost: boolean;
  isCoHost: boolean;
  canModerate: boolean;
  isOnStage: boolean;
  roomTitle: string;
  requiresPasscode: boolean;
  isLocked: boolean;
  waitingRoomEnabled: boolean;
  permissions: RoomPermissions;
  roomRecording: RecordingState;
  waitingStatus: 'none' | 'waiting' | 'denied';
  waitingReason: string | null;
  waitingList: WaitingParticipant[];
  spotlightPeerId: string | null;
  exitReason: string | null;
  startedAt: number;
  participants: ParticipantState[];
  remoteStreams: Record<string, MediaStream>;
  localStream: MediaStream | null;
  localPreviewStream: MediaStream | null;
  screenStream: MediaStream | null;
  messages: ChatMessage[];
  polls: PollSummary[];
  myVotes: Record<string, string[]>;
  annotations: AnnotationStroke[];
  whiteboardOpen: boolean;
  whiteboardItems: WhiteboardItem[];
  breakoutState: BreakoutState;
  currentBreakoutId: string | null;
  watchState: WatchTogetherState;
  captions: CaptionEvent[];
  reactions: ReactionEvent[];
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  screenPaused: boolean;
  handRaised: boolean;
  noiseCancellationEnabled: boolean;
  audioOnly: boolean;
  networkWarning: string | null;
  quality: VideoQualityPreset;
  virtualBackground: VirtualBackgroundId;
  isRecording: boolean;
  recordingSeconds: number;
  lastRecording: { blob: Blob; mimeType: string; durationSec: number } | null;
  stats: PeerConnectionStats | null;
  toggleAudio: () => void;
  toggleVideo: () => Promise<void>;
  toggleAudioOnly: () => Promise<void>;
  toggleScreenShare: () => Promise<void>;
  togglePauseScreenShare: () => void;
  toggleHand: () => void;
  toggleNoiseCancellation: () => Promise<void>;
  changeQuality: (preset: VideoQualityPreset) => Promise<void>;
  changeVirtualBackground: (bg: VirtualBackgroundId) => Promise<void>;
  switchAudioDevice: (deviceId: string) => Promise<void>;
  switchVideoDevice: (deviceId: string) => Promise<void>;
  sendChat: (text: string, recipientId?: string, attachment?: ChatFileAttachment) => void;
  sendCaption: (text: string, lang: string, isFinal: boolean) => void;
  sendReaction: (kind: ReactionKind) => void;
  createPoll: (question: string, options: string[], allowMultiple: boolean) => void;
  votePoll: (pollId: string, optionId: string) => void;
  closePoll: (pollId: string) => void;
  addAnnotation: (stroke: AnnotationStroke) => void;
  undoAnnotation: () => void;
  clearAnnotations: () => void;
  setWhiteboardOpen: (open: boolean) => void;
  addWhiteboardItem: (item: WhiteboardItem) => void;
  updateWhiteboardItem: (
    itemId: string,
    patch: { x?: number; y?: number; text?: string; color?: string }
  ) => void;
  deleteWhiteboardItem: (itemId: string) => void;
  undoWhiteboard: () => void;
  clearWhiteboard: () => void;
  createBreakoutRooms: (roomCount: number, durationMinutes: number) => void;
  assignBreakoutPeer: (peerId: string, breakoutRoomId: string | null) => void;
  joinBreakoutRoom: (breakoutRoomId: string | null) => void;
  broadcastBreakout: (text: string) => void;
  closeBreakoutRooms: () => void;
  setWatchVideo: (url: string, title?: string) => void;
  syncWatchState: (patch: { isPlaying?: boolean; currentTime?: number }) => void;
  closeWatchTogether: () => void;
  updateRoomPasscode: (passcode: string) => void;
  toggleRoomLock: () => void;
  toggleWaitingRoom: () => void;
  updatePermissions: (patch: Partial<RoomPermissions>) => void;
  admitPeer: (peerId: string) => void;
  admitAllWaiting: () => void;
  denyPeer: (peerId: string) => void;
  muteAll: () => void;
  mutePeer: (peerId: string) => void;
  stopPeerVideo: (peerId: string) => void;
  lowerAllHands: () => void;
  lowerPeerHand: (peerId: string) => void;
  kickPeer: (peerId: string) => void;
  setSpotlight: (peerId: string | null) => void;
  setCoHost: (peerId: string, isCoHost: boolean) => void;
  transferHost: (peerId: string) => void;
  endMeetingForAll: () => void;
  promoteToStage: (peerId: string) => void;
  demoteToAudience: (peerId: string) => void;
  leaveStage: () => void;
  toggleRecording: () => Promise<void>;
  leaveMeeting: () => void;
  clearError: () => void;
}

export function useMeetingSession(options: JoinOptions | null): UseMeetingSessionReturn {
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selfId, setSelfId] = useState<string | null>(null);
  const [hostId, setHostId] = useState<string | null>(null);
  const [coHostIds, setCoHostIds] = useState<string[]>([]);
  const [isOnStage, setIsOnStage] = useState<boolean>(true);
  const [roomTitle, setRoomTitle] = useState<string>(options?.title || 'HD Meeting');
  const [requiresPasscode, setRequiresPasscode] = useState<boolean>(Boolean(options?.passcode));
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [waitingRoomEnabled, setWaitingRoomEnabled] = useState<boolean>(false);
  const [permissions, setPermissions] = useState<RoomPermissions>(DEFAULT_ROOM_PERMISSIONS);
  const [roomRecording, setRoomRecording] = useState<RecordingState>(EMPTY_RECORDING_STATE);
  const [waitingStatus, setWaitingStatus] = useState<'none' | 'waiting' | 'denied'>('none');
  const [waitingReason, setWaitingReason] = useState<string | null>(null);
  const [waitingList, setWaitingList] = useState<WaitingParticipant[]>([]);
  const [spotlightPeerId, setSpotlightPeerId] = useState<string | null>(null);
  const [exitReason, setExitReason] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number>(Date.now());
  const [participants, setParticipants] = useState<ParticipantState[]>([]);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [localStream, setLocalStream] = useState<MediaStream | null>(options?.localStream ?? null);
  const [localPreviewStream, setLocalPreviewStream] = useState<MediaStream | null>(
    options?.localStream ?? null
  );
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [polls, setPolls] = useState<PollSummary[]>([]);
  const [myVotes, setMyVotes] = useState<Record<string, string[]>>({});
  const [annotations, setAnnotations] = useState<AnnotationStroke[]>([]);
  const [whiteboardOpen, setWhiteboardOpenState] = useState<boolean>(false);
  const [whiteboardItems, setWhiteboardItems] = useState<WhiteboardItem[]>([]);
  const [breakoutState, setBreakoutState] = useState<BreakoutState>(EMPTY_BREAKOUT);
  const [currentBreakoutId, setCurrentBreakoutId] = useState<string | null>(null);
  const [watchState, setWatchState] = useState<WatchTogetherState>(EMPTY_WATCH);
  const [captions, setCaptions] = useState<CaptionEvent[]>([]);
  const [reactions, setReactions] = useState<ReactionEvent[]>([]);
  const [audioEnabled, setAudioEnabled] = useState<boolean>(options?.audioEnabled ?? true);
  const [videoEnabled, setVideoEnabled] = useState<boolean>(options?.videoEnabled ?? true);
  const [screenSharing, setScreenSharing] = useState<boolean>(false);
  const [screenPaused, setScreenPaused] = useState<boolean>(false);
  const [handRaised, setHandRaised] = useState<boolean>(false);
  const [noiseCancellationEnabled, setNoiseCancellationEnabled] = useState<boolean>(false);
  const [audioOnly, setAudioOnly] = useState<boolean>(false);
  const [networkWarning, setNetworkWarning] = useState<string | null>(null);
  const [quality, setQuality] = useState<VideoQualityPreset>(options?.quality ?? '1080p');
  const [virtualBackground, setVirtualBackground] = useState<VirtualBackgroundId>(
    options?.virtualBackground ?? 'none'
  );
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [lastRecording, setLastRecording] = useState<{
    blob: Blob;
    mimeType: string;
    durationSec: number;
  } | null>(null);
  const [stats, setStats] = useState<PeerConnectionStats | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const selfIdRef = useRef<string | null>(null);
  const participantsRef = useRef<ParticipantState[]>([]);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const makingOfferRef = useRef<Map<string, boolean>>(new Map());
  const ignoreOfferRef = useRef<Map<string, boolean>>(new Map());
  const disconnectTimersRef = useRef<Map<string, number>>(new Map());
  const iceQueuesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(options?.localStream ?? null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const bgProcessorRef = useRef<VirtualBackgroundController | null>(null);
  const noiseFilterRef = useRef<NoiseFilterController | null>(null);
  const passcodeRef = useRef<string>(options?.passcode || '');
  const clientTokenRef = useRef<string>(getOrCreateClientToken());
  const breakoutActiveRef = useRef<boolean>(false);
  const currentBreakoutRef = useRef<string | null>(null);

  const stateRef = useRef({
    onStage: true,
    audioEnabled: options?.audioEnabled ?? true,
    videoEnabled: options?.videoEnabled ?? true,
    screenSharing: false,
    handRaised: false,
    noiseCancellationEnabled: false,
    audioOnly: false,
    quality: (options?.quality ?? '1080p') as VideoQualityPreset,
    virtualBackground: (options?.virtualBackground ?? 'none') as VirtualBackgroundId,
  });

  const manuallyClosedRef = useRef(false);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingStartMsRef = useRef<number | null>(null);
  const recordingCanvasRafRef = useRef<number | null>(null);
  const recordingAudioCtxRef = useRef<AudioContext | null>(null);
  const prevBytesRef = useRef<{ bytes: number; timestamp: number }>({ bytes: 0, timestamp: 0 });
  const prevInboundBytesRef = useRef<{ bytes: number; timestamp: number }>({ bytes: 0, timestamp: 0 });
  const prevPacketRef = useRef<{ lost: number; received: number }>({ lost: 0, received: 0 });
  const poorStatsStreakRef = useRef<number>(0);
  const goodStatsStreakRef = useRef<number>(0);
  const videoBeforeAudioOnlyRef = useRef<boolean>(false);
  const permissionsRef = useRef<RoomPermissions>(DEFAULT_ROOM_PERMISSIONS);
  const hostIdRef = useRef<string | null>(null);
  const coHostIdsRef = useRef<string[]>([]);
  const roomRecordingActiveRef = useRef<boolean>(false);
  const selectedVideoDeviceRef = useRef<string | undefined>(options?.selectedVideoDeviceId);
  const selectedAudioDeviceRef = useRef<string | undefined>(options?.selectedAudioDeviceId);

  const sendSignal = useCallback((payload: ClientToServerMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const canConnectWithPeer = useCallback((peer: ParticipantState): boolean => {
    if (peer.id === selfIdRef.current) return false;
    if (peer.isSimulated) return false;
    if (!stateRef.current.onStage && !peer.onStage) return false;
    if (breakoutActiveRef.current) {
      const peerBreakout = peer.breakoutRoomId ?? null;
      return peerBreakout === currentBreakoutRef.current;
    }
    return true;
  }, []);

  const closePeerConnection = useCallback((peerId: string) => {
    const timer = disconnectTimersRef.current.get(peerId);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      disconnectTimersRef.current.delete(peerId);
    }
    makingOfferRef.current.delete(peerId);
    ignoreOfferRef.current.delete(peerId);
    const pc = peersRef.current.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      pc.close();
      peersRef.current.delete(peerId);
    }
    iceQueuesRef.current.delete(peerId);
    setRemoteStreams((prev) => {
      if (!(peerId in prev)) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
  }, []);

  const getActiveOutgoingAudioTrack = useCallback((): MediaStreamTrack | null => {
    if (stateRef.current.noiseCancellationEnabled && noiseFilterRef.current) {
      const filtered = noiseFilterRef.current.outputTrack;
      if (filtered.readyState === 'live') return filtered;
    }
    return localStreamRef.current?.getAudioTracks()[0] ?? null;
  }, []);

  const getActiveOutgoingVideoTrack = useCallback((): MediaStreamTrack | null => {
    const screenTrack = screenStreamRef.current?.getVideoTracks()[0];
    if (screenTrack && screenTrack.readyState === 'live') return screenTrack;
    if (stateRef.current.virtualBackground !== 'none') {
      const processed = bgProcessorRef.current?.stream.getVideoTracks()[0];
      if (processed && processed.readyState === 'live') return processed;
    }
    return localStreamRef.current?.getVideoTracks()[0] ?? null;
  }, []);

  const ensurePeerConnection = useCallback(
    (peerId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peersRef.current.set(peerId, pc);

      const audioTrack = stateRef.current.onStage ? getActiveOutgoingAudioTrack() : null;
      const videoTrack = stateRef.current.onStage ? getActiveOutgoingVideoTrack() : null;

      if (audioTrack) {
        pc.addTrack(audioTrack, localStreamRef.current ?? new MediaStream([audioTrack]));
      } else {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }

      if (videoTrack) {
        const ownerStream =
          screenStreamRef.current && screenStreamRef.current.getVideoTracks()[0] === videoTrack
            ? screenStreamRef.current
            : localStreamRef.current ?? new MediaStream([videoTrack]);
        pc.addTrack(videoTrack, ownerStream);
      } else {
        pc.addTransceiver('video', { direction: 'recvonly' });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal({
            type: 'rtc:ice',
            targetId: peerId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        const incomingTrack = event.track;
        if (incomingTrack.kind === 'video' && stateRef.current.audioOnly) {
          incomingTrack.enabled = false;
        }

        // Only update state when the track is genuinely new/different — NEVER on transient onmute jitter!
        setRemoteStreams((prev) => {
          const current = prev[peerId];
          const sameTrackPresent = current
            ?.getTracks()
            .some((t) => t.id === incomingTrack.id && t.readyState === 'live');
          if (sameTrackPresent) return prev;

          const existingTracks = current
            ? current
                .getTracks()
                .filter((t) => t.kind !== incomingTrack.kind && t.readyState !== 'ended')
            : [];
          const nextStream = new MediaStream([...existingTracks]);
          if (incomingTrack.readyState !== 'ended') {
            nextStream.addTrack(incomingTrack);
          }
          return { ...prev, [peerId]: nextStream };
        });

        incomingTrack.onended = () => {
          setRemoteStreams((prev) => {
            const existingStream = prev[peerId];
            if (!existingStream) return prev;
            const remaining = existingStream
              .getTracks()
              .filter((t) => t.id !== incomingTrack.id && t.readyState !== 'ended');
            return { ...prev, [peerId]: new MediaStream(remaining) };
          });
        };
      };

      // Resilient ICE/connection recovery so camera/voice don't stay dead after brief Wi-Fi/mobile dips
      pc.oniceconnectionstatechange = () => {
        const state = pc.iceConnectionState;
        const pendingTimer = disconnectTimersRef.current.get(peerId);
        if (state === 'connected' || state === 'completed') {
          if (pendingTimer !== undefined) {
            window.clearTimeout(pendingTimer);
            disconnectTimersRef.current.delete(peerId);
          }
          return;
        }
        if (state === 'failed') {
          if (pendingTimer !== undefined) {
            window.clearTimeout(pendingTimer);
            disconnectTimersRef.current.delete(peerId);
          }
          try {
            pc.restartIce();
          } catch {
            // Ignore restart failure on closing pc
          }
          return;
        }
        if (state === 'disconnected' && pendingTimer === undefined) {
          const timer = window.setTimeout(() => {
            disconnectTimersRef.current.delete(peerId);
            const activePc = peersRef.current.get(peerId);
            if (activePc && activePc.iceConnectionState === 'disconnected') {
              try {
                activePc.restartIce();
              } catch {
                // Ignore
              }
            }
          }, 2500);
          disconnectTimersRef.current.set(peerId, timer);
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          try {
            pc.restartIce();
          } catch {
            // Ignore
          }
        }
      };

      return pc;
    },
    [getActiveOutgoingAudioTrack, getActiveOutgoingVideoTrack, sendSignal]
  );

  const flushIceQueue = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queue = iceQueuesRef.current.get(peerId);
    if (!queue || queue.length === 0) return;
    iceQueuesRef.current.delete(peerId);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidate errors
      }
    }
  }, []);

  const sendSafeOffer = useCallback(
    async (peerId: string, pc: RTCPeerConnection) => {
      if (makingOfferRef.current.get(peerId)) return;
      try {
        makingOfferRef.current.set(peerId, true);
        await pc.setLocalDescription();
        if (pc.localDescription) {
          sendSignal({
            type: 'rtc:offer',
            targetId: peerId,
            sdp: pc.localDescription,
          });
        }
        await applySenderBitrate(pc, QUALITY_PRESETS[stateRef.current.quality].maxBitrate);
      } catch {
        // Perfect negotiation handles retries cleanly
      } finally {
        makingOfferRef.current.set(peerId, false);
      }
    },
    [sendSignal]
  );

  const initiateOffer = useCallback(
    async (peerId: string) => {
      const pc = ensurePeerConnection(peerId);
      await sendSafeOffer(peerId, pc);
    },
    [ensurePeerConnection, sendSafeOffer]
  );

  const replaceVideoTrackOnPeers = useCallback(
    async (newTrack: MediaStreamTrack | null, forceRenegotiate = false) => {
      const maxBitrate = QUALITY_PRESETS[stateRef.current.quality].maxBitrate;
      for (const [peerId, pc] of peersRef.current.entries()) {
        const videoTransceiver = pc
          .getTransceivers()
          .find((t) => t.sender.track?.kind === 'video' || t.receiver.track?.kind === 'video');
        let needsOffer = forceRenegotiate;

        if (videoTransceiver) {
          try {
            const hadTrack = Boolean(videoTransceiver.sender.track);
            const wasInactive =
              videoTransceiver.direction === 'recvonly' ||
              videoTransceiver.direction === 'inactive';

            if (newTrack && wasInactive) {
              videoTransceiver.direction = 'sendrecv';
              needsOffer = true;
            }
            if (newTrack && !hadTrack) needsOffer = true;
            await videoTransceiver.sender.replaceTrack(newTrack);
            await applySenderBitrate(pc, maxBitrate);
          } catch {
            needsOffer = true;
          }
        } else if (newTrack) {
          try {
            const ownerStream =
              screenStreamRef.current && screenStreamRef.current.getVideoTracks()[0] === newTrack
                ? screenStreamRef.current
                : localStreamRef.current ?? new MediaStream([newTrack]);
            pc.addTrack(newTrack, ownerStream);
            needsOffer = true;
          } catch {
            // Ignore errors on closing peer connections
          }
        }

        if (needsOffer && pc.signalingState === 'stable') {
          await sendSafeOffer(peerId, pc);
        }
      }
    },
    [sendSafeOffer]
  );

  const replaceAudioTrackOnPeers = useCallback(
    async (newTrack: MediaStreamTrack | null, forceRenegotiate = false) => {
      for (const [peerId, pc] of peersRef.current.entries()) {
        const audioTransceiver = pc
          .getTransceivers()
          .find((t) => t.sender.track?.kind === 'audio' || t.receiver.track?.kind === 'audio');
        let needsOffer = forceRenegotiate;

        if (audioTransceiver) {
          try {
            const hadTrack = Boolean(audioTransceiver.sender.track);
            const wasInactive =
              audioTransceiver.direction === 'recvonly' ||
              audioTransceiver.direction === 'inactive';

            if (newTrack && wasInactive) {
              audioTransceiver.direction = 'sendrecv';
              needsOffer = true;
            }
            if (newTrack && !hadTrack) needsOffer = true;
            await audioTransceiver.sender.replaceTrack(newTrack);
          } catch {
            needsOffer = true;
          }
        } else if (newTrack) {
          try {
            const owner = localStreamRef.current ?? new MediaStream([newTrack]);
            pc.addTrack(newTrack, owner);
            needsOffer = true;
          } catch {
            // Ignore closing pc
          }
        }

        if (needsOffer && pc.signalingState === 'stable') {
          await sendSafeOffer(peerId, pc);
        }
      }
    },
    [sendSafeOffer]
  );

  const reconcilePeerConnections = useCallback(
    (list: ParticipantState[]) => {
      const activeIds = new Set<string>();
      for (const p of list) {
        if (canConnectWithPeer(p)) {
          activeIds.add(p.id);
        }
      }
      for (const existingPeerId of Array.from(peersRef.current.keys())) {
        if (!activeIds.has(existingPeerId)) {
          closePeerConnection(existingPeerId);
        }
      }
      for (const p of list) {
        if (!activeIds.has(p.id)) continue;
        if (!peersRef.current.has(p.id) && selfIdRef.current) {
          if (selfIdRef.current.localeCompare(p.id) > 0) {
            void initiateOffer(p.id);
          }
        }
      }
    },
    [canConnectWithPeer, closePeerConnection, initiateOffer]
  );

  // Connect WebSocket signaling & handle room lifecycle
  useEffect(() => {
    if (!options) return;
    manuallyClosedRef.current = false;

    const connect = () => {
      if (manuallyClosedRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;

      setConnectionStatus(reconnectAttemptRef.current > 0 ? 'reconnecting' : 'connecting');
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttemptRef.current = 0;
        setConnectionStatus('connected');
        setErrorMessage(null);
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomId: options.roomId,
            title: options.title,
            name: options.name,
            avatarUrl: options.avatarUrl || undefined,
            passcode: passcodeRef.current || undefined,
            hostToken: getStoredHostToken(options.roomId),
            clientToken: clientTokenRef.current,
            audioEnabled: stateRef.current.audioEnabled,
            videoEnabled: stateRef.current.videoEnabled,
            screenSharing: stateRef.current.screenSharing,
            handRaised: stateRef.current.handRaised,
            quality: stateRef.current.quality,
          } satisfies ClientToServerMessage)
        );
      };

      ws.onmessage = async (event) => {
        let msg: ServerToClientMessage;
        try {
          msg = JSON.parse(event.data as string) as ServerToClientMessage;
        } catch {
          return;
        }

        if (msg.type === 'error') {
          setErrorMessage(msg.error || 'Connection error occurred.');
          if (
            msg.code === 'PASSCODE_REQUIRED' ||
            msg.code === 'PASSCODE_INVALID' ||
            msg.code === 'PASSCODE_LOCKED' ||
            msg.code === 'ROOM_LOCKED'
          ) {
            manuallyClosedRef.current = true;
            setConnectionStatus('disconnected');
            ws.close();
          }
          return;
        }

        if (msg.type === 'waiting:status') {
          if (msg.waitingStatus === 'waiting') {
            setWaitingStatus('waiting');
            if (msg.title) setRoomTitle(msg.title);
          } else if (msg.waitingStatus === 'admitted') {
            setWaitingStatus('none');
            setWaitingReason(null);
          } else if (msg.waitingStatus === 'denied') {
            manuallyClosedRef.current = true;
            setWaitingStatus('denied');
            setWaitingReason(msg.reason || 'Entry declined.');
            ws.close();
          }
          return;
        }

        if (msg.type === 'waiting:list' && msg.waitingList) {
          setWaitingList(msg.waitingList);
          return;
        }

        if (msg.type === 'room:security') {
          if (typeof msg.requiresPasscode === 'boolean') setRequiresPasscode(msg.requiresPasscode);
          if (typeof msg.isLocked === 'boolean') setIsLocked(msg.isLocked);
          if (typeof msg.waitingRoomEnabled === 'boolean') {
            setWaitingRoomEnabled(msg.waitingRoomEnabled);
          }
          return;
        }

        if (msg.type === 'room:permissions' && msg.permissions) {
          const prev = permissionsRef.current;
          const next = msg.permissions;
          permissionsRef.current = next;
          setPermissions(next);

          const selfMod =
            Boolean(selfIdRef.current && hostIdRef.current && selfIdRef.current === hostIdRef.current) ||
            Boolean(selfIdRef.current && coHostIdsRef.current.includes(selfIdRef.current));
          if (!selfMod) {
            if (prev.allowChat && !next.allowChat) {
              setErrorMessage('The host disabled participant chat.');
            } else if (prev.allowAnnotation && !next.allowAnnotation) {
              setErrorMessage('The host disabled annotations and whiteboard drawing.');
            }
          }
          return;
        }

        if (msg.type === 'recording:state' && msg.recordingState) {
          const incoming = msg.recordingState;
          const wasActive = roomRecordingActiveRef.current;
          roomRecordingActiveRef.current = incoming.active;
          setRoomRecording(incoming);
          if (!wasActive && incoming.active) {
            playRecordingAnnouncement('start');
          } else if (wasActive && !incoming.active) {
            playRecordingAnnouncement('stop');
          }
          return;
        }

        if (msg.type === 'room:spotlight') {
          setSpotlightPeerId(msg.spotlightPeerId ?? null);
          return;
        }

        if (msg.type === 'room:hostChanged' && msg.hostId) {
          hostIdRef.current = msg.hostId;
          setHostId(msg.hostId);
          if (msg.hostId === selfIdRef.current) {
            stateRef.current.onStage = true;
            setIsOnStage(true);
            setErrorMessage('You are now the meeting host.');
          } else if (msg.reason) {
            setErrorMessage(msg.reason);
          }
          return;
        }

        if (msg.type === 'room:cohostChanged' && msg.coHostIds) {
          coHostIdsRef.current = msg.coHostIds;
          setCoHostIds(msg.coHostIds);
          if (msg.reason) setErrorMessage(msg.reason);
          return;
        }

        if (msg.type === 'room:forceMute') {
          stateRef.current.audioEnabled = false;
          setAudioEnabled(false);
          localStreamRef.current?.getAudioTracks().forEach((t) => {
            t.enabled = false;
          });
          if (noiseFilterRef.current) noiseFilterRef.current.outputTrack.enabled = false;
          setErrorMessage(msg.reason || 'The host muted your microphone.');
          return;
        }

        if (msg.type === 'room:forceStopVideo') {
          stateRef.current.videoEnabled = false;
          setVideoEnabled(false);
          localStreamRef.current?.getVideoTracks().forEach((t) => {
            t.enabled = false;
          });
          setErrorMessage(msg.reason || 'The host turned off your camera.');
          return;
        }

        if (msg.type === 'room:kicked' || msg.type === 'room:ended') {
          manuallyClosedRef.current = true;
          setExitReason(
            msg.reason ||
              (msg.type === 'room:ended'
                ? 'The host ended this meeting.'
                : 'You were removed from the meeting.')
          );
          setConnectionStatus('disconnected');
          ws.close();
          return;
        }

        if (msg.type === 'room:state' && msg.selfId) {
          setWaitingStatus('none');
          selfIdRef.current = msg.selfId;
          setSelfId(msg.selfId);
          hostIdRef.current = msg.hostId ?? null;
          setHostId(msg.hostId ?? null);
          coHostIdsRef.current = msg.coHostIds ?? [];
          setCoHostIds(msg.coHostIds ?? []);
          if (msg.title) setRoomTitle(msg.title);
          if (typeof msg.requiresPasscode === 'boolean') setRequiresPasscode(msg.requiresPasscode);
          if (typeof msg.isLocked === 'boolean') setIsLocked(msg.isLocked);
          if (typeof msg.waitingRoomEnabled === 'boolean') {
            setWaitingRoomEnabled(msg.waitingRoomEnabled);
          }
          if (msg.permissions) {
            permissionsRef.current = msg.permissions;
            setPermissions(msg.permissions);
          }
          if (msg.recordingState) {
            const wasActive = roomRecordingActiveRef.current;
            roomRecordingActiveRef.current = msg.recordingState.active;
            setRoomRecording(msg.recordingState);
            if (!wasActive && msg.recordingState.active) {
              playRecordingAnnouncement('start');
            }
          }
          if (msg.waitingList) setWaitingList(msg.waitingList);
          setSpotlightPeerId(msg.spotlightPeerId ?? null);
          if (msg.startedAt) setStartedAt(msg.startedAt);
          if (typeof msg.whiteboardOpen === 'boolean') setWhiteboardOpenState(msg.whiteboardOpen);
          if (msg.whiteboardItems) setWhiteboardItems(msg.whiteboardItems);
          if (msg.breakoutState) {
            breakoutActiveRef.current = msg.breakoutState.active;
            setBreakoutState(msg.breakoutState);
          }
          if (msg.watchState) setWatchState(msg.watchState);
          if (msg.messages) setMessages(msg.messages);
          if (msg.polls) setPolls(msg.polls);
          if (msg.annotations) setAnnotations(msg.annotations);

          if (msg.participants) {
            participantsRef.current = msg.participants;
            setParticipants(msg.participants);
            const selfState = msg.participants.find((p) => p.id === msg.selfId);
            const selfOnStage = selfState ? selfState.onStage : true;
            stateRef.current.onStage = selfOnStage;
            setIsOnStage(selfOnStage);
            currentBreakoutRef.current = selfState?.breakoutRoomId ?? null;
            setCurrentBreakoutId(currentBreakoutRef.current);

            const selfMod =
              selfState?.role === 'host' || selfState?.role === 'cohost';

            if (!selfOnStage) {
              stateRef.current.audioEnabled = false;
              stateRef.current.videoEnabled = false;
              stateRef.current.screenSharing = false;
              setAudioEnabled(false);
              setVideoEnabled(false);
              setScreenSharing(false);
              localStreamRef.current?.getTracks().forEach((t) => {
                t.enabled = false;
              });
            } else if (!selfMod && msg.permissions) {
              if (!msg.permissions.allowMic && stateRef.current.audioEnabled) {
                stateRef.current.audioEnabled = false;
                setAudioEnabled(false);
                localStreamRef.current?.getAudioTracks().forEach((t) => {
                  t.enabled = false;
                });
                if (noiseFilterRef.current) noiseFilterRef.current.outputTrack.enabled = false;
              }
              if (!msg.permissions.allowCamera && stateRef.current.videoEnabled) {
                stateRef.current.videoEnabled = false;
                setVideoEnabled(false);
                localStreamRef.current?.getVideoTracks().forEach((t) => {
                  t.enabled = false;
                });
              }
            }

            reconcilePeerConnections(msg.participants);
          }
          return;
        }

        if (msg.type === 'peer:joined' && msg.participant) {
          const joined = msg.participant;
          setParticipants((prev) => {
            if (prev.some((p) => p.id === joined.id)) return prev;
            const next = [...prev, joined];
            participantsRef.current = next;
            return next;
          });
          if (canConnectWithPeer(joined) && selfIdRef.current && selfIdRef.current.localeCompare(joined.id) > 0) {
            void initiateOffer(joined.id);
          }
          return;
        }

        if (msg.type === 'peer:left' && msg.peerId) {
          closePeerConnection(msg.peerId);
          setParticipants((prev) => {
            const next = prev.filter((p) => p.id !== msg.peerId);
            participantsRef.current = next;
            return next;
          });
          return;
        }

        if (msg.type === 'peer:updated' && msg.participant) {
          const updated = msg.participant;
          const prevPeer = participantsRef.current.find((p) => p.id === updated.id);
          const nextList = participantsRef.current.map((p) => (p.id === updated.id ? updated : p));
          participantsRef.current = nextList;
          setParticipants(nextList);

          if (updated.role === 'host') setHostId(updated.id);

          if (updated.id === selfIdRef.current) {
            const wasOnStage = stateRef.current.onStage;
            stateRef.current.onStage = updated.onStage;
            setIsOnStage(updated.onStage);

            if (stateRef.current.handRaised !== updated.handRaised) {
              stateRef.current.handRaised = updated.handRaised;
              setHandRaised(updated.handRaised);
            }

            const prevBr = currentBreakoutRef.current;
            const nextBr = updated.breakoutRoomId ?? null;
            if (prevBr !== nextBr) {
              currentBreakoutRef.current = nextBr;
              setCurrentBreakoutId(nextBr);
              reconcilePeerConnections(nextList);
            }

            if (wasOnStage && !updated.onStage) {
              screenStreamRef.current?.getTracks().forEach((t) => t.stop());
              screenStreamRef.current = null;
              setScreenStream(null);
              stateRef.current.audioEnabled = false;
              stateRef.current.videoEnabled = false;
              stateRef.current.screenSharing = false;
              setAudioEnabled(false);
              setVideoEnabled(false);
              setScreenSharing(false);
              localStreamRef.current?.getTracks().forEach((t) => {
                t.enabled = false;
              });
              reconcilePeerConnections(nextList);
              void replaceAudioTrackOnPeers(null);
              void replaceVideoTrackOnPeers(null);
            } else if (!wasOnStage && updated.onStage) {
              reconcilePeerConnections(nextList);
            }
          } else if (
            prevPeer &&
            (prevPeer.onStage !== updated.onStage ||
              prevPeer.breakoutRoomId !== updated.breakoutRoomId)
          ) {
            reconcilePeerConnections(nextList);
          }
          return;
        }

        // Perfect Negotiation: eliminates offer glare that killed camera/audio automatically
        if (msg.type === 'rtc:offer' && msg.fromId && msg.sdp) {
          const fromId = msg.fromId;
          const pc = ensurePeerConnection(fromId);
          const polite = Boolean(selfIdRef.current && selfIdRef.current.localeCompare(fromId) < 0);
          const offerCollision =
            makingOfferRef.current.get(fromId) || pc.signalingState !== 'stable';
          const ignoreOffer = !polite && offerCollision;
          ignoreOfferRef.current.set(fromId, ignoreOffer);
          if (ignoreOffer) return;

          try {
            if (offerCollision) {
              await Promise.all([
                pc.setLocalDescription({ type: 'rollback' }),
                pc.setRemoteDescription(new RTCSessionDescription(msg.sdp)),
              ]);
            } else {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            }
            await flushIceQueue(fromId, pc);
            await pc.setLocalDescription();
            if (pc.localDescription) {
              sendSignal({
                type: 'rtc:answer',
                targetId: fromId,
                sdp: pc.localDescription,
              });
            }
            await applySenderBitrate(pc, QUALITY_PRESETS[stateRef.current.quality].maxBitrate);
          } catch {
            // Safe retry on next renegotiation
          }
          return;
        }

        if (msg.type === 'rtc:answer' && msg.fromId && msg.sdp) {
          const pc = peersRef.current.get(msg.fromId);
          if (!pc || pc.signalingState !== 'have-local-offer') return;
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            await flushIceQueue(msg.fromId, pc);
          } catch {
            // Ignore stale answer
          }
          return;
        }

        if (msg.type === 'rtc:ice' && msg.fromId && msg.candidate) {
          if (ignoreOfferRef.current.get(msg.fromId)) return;
          const pc = peersRef.current.get(msg.fromId);
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            } catch {
              // Ignore
            }
          } else {
            const existing = iceQueuesRef.current.get(msg.fromId) ?? [];
            existing.push(msg.candidate);
            iceQueuesRef.current.set(msg.fromId, existing);
          }
          return;
        }

        if (msg.type === 'chat:message' && msg.message) {
          const incoming = msg.message;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          return;
        }

        if (msg.type === 'caption:event' && msg.caption) {
          const cap = msg.caption;
          setCaptions((prev) => {
            // Remove stale interim entry from the same sender when a final caption lands
            const cleaned = cap.isFinal
              ? prev.filter((c) => c.id !== `interim-${cap.senderId}`)
              : prev;
            const idx = cleaned.findIndex((c) => c.id === cap.id);
            if (idx !== -1) {
              const copy = [...cleaned];
              copy[idx] = cap;
              return copy;
            }
            return [...cleaned.slice(-14), cap];
          });
          return;
        }

        if (msg.type === 'poll:created' && msg.poll) {
          const incoming = msg.poll;
          setPolls((prev) => {
            if (prev.some((p) => p.id === incoming.id)) return prev;
            return [incoming, ...prev];
          });
          return;
        }

        if (msg.type === 'poll:updated' && msg.poll) {
          const updated = msg.poll;
          setPolls((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
          return;
        }

        if (msg.type === 'annotation:added' && msg.stroke) {
          const incoming = msg.stroke;
          setAnnotations((prev) => {
            if (prev.some((s) => s.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          return;
        }

        if (msg.type === 'annotation:removed' && msg.strokeId) {
          const targetId = msg.strokeId;
          setAnnotations((prev) => prev.filter((s) => s.id !== targetId));
          return;
        }

        if (msg.type === 'annotation:cleared') {
          setAnnotations([]);
          return;
        }

        if (msg.type === 'whiteboard:open' && typeof msg.whiteboardOpen === 'boolean') {
          setWhiteboardOpenState(msg.whiteboardOpen);
          return;
        }

        if (msg.type === 'whiteboard:added' && msg.whiteboardItem) {
          const incoming = msg.whiteboardItem;
          setWhiteboardItems((prev) => {
            if (prev.some((i) => i.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          return;
        }

        if (msg.type === 'whiteboard:updated' && msg.whiteboardItem) {
          const updated = msg.whiteboardItem;
          setWhiteboardItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
          return;
        }

        if (msg.type === 'whiteboard:removed' && msg.whiteboardItemId) {
          setWhiteboardItems((prev) => prev.filter((i) => i.id !== msg.whiteboardItemId));
          return;
        }

        if (msg.type === 'whiteboard:cleared') {
          setWhiteboardItems([]);
          return;
        }

        if (msg.type === 'breakout:state' && msg.breakoutState) {
          breakoutActiveRef.current = msg.breakoutState.active;
          setBreakoutState(msg.breakoutState);
          if (!msg.breakoutState.active) {
            currentBreakoutRef.current = null;
            setCurrentBreakoutId(null);
          }
          reconcilePeerConnections(participantsRef.current);
          return;
        }

        if (msg.type === 'breakout:broadcast' && msg.breakoutBroadcast) {
          setBreakoutState((prev) => ({
            ...prev,
            broadcastMessage: msg.breakoutBroadcast ?? null,
          }));
          return;
        }

        if (msg.type === 'watch:state' && msg.watchState) {
          setWatchState(msg.watchState);
          return;
        }

        if (msg.type === 'reaction:event' && msg.reaction) {
          const reaction = msg.reaction;
          setReactions((prev) => [...prev.slice(-14), reaction]);
          window.setTimeout(() => {
            setReactions((prev) => prev.filter((item) => item.id !== reaction.id));
          }, 3000);
        }
      };

      ws.onclose = () => {
        if (manuallyClosedRef.current) {
          setConnectionStatus('disconnected');
          return;
        }
        setConnectionStatus('reconnecting');
        const delay = Math.min(8000, 1000 * Math.pow(1.5, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    const pingInterval = window.setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
    }, 20000);

    return () => {
      manuallyClosedRef.current = true;
      window.clearInterval(pingInterval);
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
      }
      wsRef.current?.close();
      for (const peerId of Array.from(peersRef.current.keys())) {
        closePeerConnection(peerId);
      }
    };
  }, [
    options?.roomId,
    options?.name,
    options?.title,
    canConnectWithPeer,
    closePeerConnection,
    ensurePeerConnection,
    flushIceQueue,
    initiateOffer,
    reconcilePeerConnections,
    replaceAudioTrackOnPeers,
    replaceVideoTrackOnPeers,
    sendSignal,
  ]);

  // Poll real WebRTC connection stats every 2s (RTT, jitter, packet loss %, bitrate, quality grade)
  useEffect(() => {
    const interval = window.setInterval(async () => {
      const localTrack = getActiveOutgoingVideoTrack();
      const settings = localTrack?.getSettings();
      let width = settings?.width ?? 0;
      let height = settings?.height ?? 0;
      let fps = Math.round(settings?.frameRate ?? 0);
      let bitrateKbps = 0;
      let inboundBitrateKbps = 0;
      let rttMs: number | null = null;
      let jitterMs: number | null = null;
      let packetsLost = 0;
      let packetsReceived = 0;
      let inboundBytes = 0;
      let inboundTimestamp = 0;

      const firstPc = peersRef.current.values().next().value;
      if (firstPc) {
        try {
          const report = await firstPc.getStats();
          report.forEach((stat) => {
            if (stat.type === 'outbound-rtp' && stat.kind === 'video') {
              if (stat.frameWidth) width = stat.frameWidth;
              if (stat.frameHeight) height = stat.frameHeight;
              if (stat.framesPerSecond) fps = Math.round(stat.framesPerSecond);
              if (typeof stat.bytesSent === 'number') {
                const prev = prevBytesRef.current;
                if (prev.timestamp > 0 && stat.timestamp > prev.timestamp) {
                  const dt = (stat.timestamp - prev.timestamp) / 1000;
                  bitrateKbps = Math.max(0, Math.round(((stat.bytesSent - prev.bytes) * 8) / dt / 1000));
                }
                prevBytesRef.current = { bytes: stat.bytesSent, timestamp: stat.timestamp };
              }
            }
            if (stat.type === 'candidate-pair' && stat.state === 'succeeded') {
              if (typeof stat.currentRoundTripTime === 'number') {
                rttMs = Math.round(stat.currentRoundTripTime * 1000);
              }
            }
            if (stat.type === 'inbound-rtp') {
              if (typeof stat.packetsLost === 'number') {
                packetsLost += Math.max(0, stat.packetsLost);
              }
              if (typeof stat.packetsReceived === 'number') {
                packetsReceived += Math.max(0, stat.packetsReceived);
              }
              if (typeof stat.bytesReceived === 'number') {
                inboundBytes += stat.bytesReceived;
                inboundTimestamp = Math.max(inboundTimestamp, stat.timestamp || 0);
              }
              if (typeof stat.jitter === 'number') {
                const j = Math.round(stat.jitter * 1000);
                jitterMs = jitterMs === null ? j : Math.max(jitterMs, j);
              }
            }
          });
        } catch {
          // Ignore stats read error
        }
      } else {
        prevBytesRef.current = { bytes: 0, timestamp: 0 };
        prevInboundBytesRef.current = { bytes: 0, timestamp: 0 };
        prevPacketRef.current = { lost: 0, received: 0 };
      }

      if (inboundTimestamp > 0) {
        const prevIn = prevInboundBytesRef.current;
        if (prevIn.timestamp > 0 && inboundTimestamp > prevIn.timestamp) {
          const dt = (inboundTimestamp - prevIn.timestamp) / 1000;
          inboundBitrateKbps = Math.max(
            0,
            Math.round(((inboundBytes - prevIn.bytes) * 8) / dt / 1000)
          );
        }
        prevInboundBytesRef.current = { bytes: inboundBytes, timestamp: inboundTimestamp };
      }

      const deltaLost = Math.max(0, packetsLost - prevPacketRef.current.lost);
      const deltaRecv = Math.max(0, packetsReceived - prevPacketRef.current.received);
      const totalDelta = deltaLost + deltaRecv;
      const packetLossPct = totalDelta > 0 ? Math.round((deltaLost / totalDelta) * 1000) / 10 : 0;
      prevPacketRef.current = { lost: packetsLost, received: packetsReceived };

      let connectionQuality: ConnectionQualityGrade = 'excellent';
      if (firstPc) {
        const rtt = rttMs ?? 0;
        if (rtt >= 320 || packetLossPct >= 7 || (jitterMs ?? 0) >= 80) {
          connectionQuality = 'poor';
        } else if (rtt >= 180 || packetLossPct >= 3 || (jitterMs ?? 0) >= 45) {
          connectionQuality = 'fair';
        } else if (rtt >= 90 || packetLossPct >= 1) {
          connectionQuality = 'good';
        }

        if (connectionQuality === 'poor') {
          poorStatsStreakRef.current += 1;
          goodStatsStreakRef.current = 0;
          if (poorStatsStreakRef.current >= 2 && !stateRef.current.audioOnly) {
            const detail =
              packetLossPct >= 7
                ? `${packetLossPct}% packet loss`
                : rttMs !== null
                  ? `${rttMs} ms ping`
                  : 'unstable link';
            setNetworkWarning(`Weak connection detected (${detail}). Switch to Audio-Only to keep voice clear.`);
          }
        } else {
          poorStatsStreakRef.current = 0;
          goodStatsStreakRef.current += 1;
          if (goodStatsStreakRef.current >= 2) {
            setNetworkWarning(null);
          }
        }
      } else {
        poorStatsStreakRef.current = 0;
        goodStatsStreakRef.current = 0;
        setNetworkWarning(null);
      }

      setStats({
        width,
        height,
        fps,
        bitrateKbps,
        inboundBitrateKbps,
        rttMs,
        jitterMs,
        packetsLost,
        packetLossPct,
        connectionQuality,
      });
    }, 2000);

    return () => window.clearInterval(interval);
  }, [getActiveOutgoingVideoTrack]);

  // Monitor unexpected local track termination (mobile call interruption / permission revoke)
  const toggleAudio = useCallback(() => {
    if (!stateRef.current.onStage) {
      setErrorMessage('You are in the audience. Raise your hand so the host can bring you on stage.');
      return;
    }
    const next = !stateRef.current.audioEnabled;
    const isModNow =
      Boolean(selfIdRef.current && hostIdRef.current && selfIdRef.current === hostIdRef.current) ||
      Boolean(selfIdRef.current && coHostIdsRef.current.includes(selfIdRef.current));
    if (next && !isModNow && !permissionsRef.current.allowMic) {
      setErrorMessage('The host has turned off participant microphones.');
      return;
    }
    stateRef.current.audioEnabled = next;
    setAudioEnabled(next);

    const stream = localStreamRef.current;
    const liveAudioTrack = stream?.getAudioTracks().find((t) => t.readyState === 'live');
    if (liveAudioTrack) {
      liveAudioTrack.enabled = next;
      if (noiseFilterRef.current) noiseFilterRef.current.outputTrack.enabled = next;
    } else if (next) {
      navigator.mediaDevices
        .getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            deviceId: selectedAudioDeviceRef.current
              ? { exact: selectedAudioDeviceRef.current }
              : undefined,
          },
        })
        .then(async (audioStream) => {
          const track = audioStream.getAudioTracks()[0];
          const combined = localStreamRef.current ?? new MediaStream();
          combined.getAudioTracks().forEach((old) => combined.removeTrack(old));
          combined.addTrack(track);
          localStreamRef.current = combined;
          setLocalStream(new MediaStream(combined.getTracks()));
          if (stateRef.current.noiseCancellationEnabled) {
            noiseFilterRef.current?.dispose();
            noiseFilterRef.current = createNoiseCancellationChain(track);
            await replaceAudioTrackOnPeers(noiseFilterRef.current?.outputTrack ?? track, true);
          } else {
            await replaceAudioTrackOnPeers(track, true);
          }
        })
        .catch(() => {
          stateRef.current.audioEnabled = false;
          setAudioEnabled(false);
          setErrorMessage('Microphone access was denied or unavailable.');
        });
    }

    sendSignal({ type: 'peer:update', audioEnabled: next });
  }, [replaceAudioTrackOnPeers, sendSignal]);

  const toggleNoiseCancellation = useCallback(async () => {
    const next = !stateRef.current.noiseCancellationEnabled;
    stateRef.current.noiseCancellationEnabled = next;
    setNoiseCancellationEnabled(next);

    const rawTrack = localStreamRef.current?.getAudioTracks().find((t) => t.readyState === 'live');
    if (!rawTrack) return;

    if (next) {
      try {
        await rawTrack.applyConstraints({
          noiseSuppression: true,
          echoCancellation: true,
          autoGainControl: true,
        });
      } catch {
        // Ignore constraint failure
      }
      noiseFilterRef.current?.dispose();
      const chain = createNoiseCancellationChain(rawTrack);
      noiseFilterRef.current = chain;
      if (chain) {
        chain.outputTrack.enabled = stateRef.current.audioEnabled;
        await replaceAudioTrackOnPeers(chain.outputTrack);
      }
    } else {
      noiseFilterRef.current?.dispose();
      noiseFilterRef.current = null;
      rawTrack.enabled = stateRef.current.audioEnabled;
      await replaceAudioTrackOnPeers(rawTrack);
    }
  }, [replaceAudioTrackOnPeers]);

  const toggleVideo = useCallback(async () => {
    if (!stateRef.current.onStage) {
      setErrorMessage('You are in the audience. Raise your hand so the host can bring you on stage.');
      return;
    }
    const next = !stateRef.current.videoEnabled;
    const isModNow =
      Boolean(selfIdRef.current && hostIdRef.current && selfIdRef.current === hostIdRef.current) ||
      Boolean(selfIdRef.current && coHostIdsRef.current.includes(selfIdRef.current));
    if (next && !isModNow && !permissionsRef.current.allowCamera) {
      setErrorMessage('The host has turned off participant cameras.');
      return;
    }
    if (next && stateRef.current.audioOnly) {
      stateRef.current.audioOnly = false;
      setAudioOnly(false);
      peersRef.current.forEach((pc) => {
        pc.getReceivers().forEach((receiver) => {
          if (receiver.track && receiver.track.kind === 'video') {
            receiver.track.enabled = true;
          }
        });
      });
    }
    stateRef.current.videoEnabled = next;
    setVideoEnabled(next);

    const stream = localStreamRef.current;
    const existingTrack = stream?.getVideoTracks().find((t) => t.readyState === 'live');

    if (existingTrack) {
      existingTrack.enabled = next;
      if (!stateRef.current.screenSharing) {
        sendSignal({ type: 'peer:update', videoEnabled: next });
      }
      return;
    }

    if (next) {
      const preset = QUALITY_PRESETS[stateRef.current.quality];
      try {
        const videoStream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: preset.width },
            height: { ideal: preset.height },
            frameRate: { ideal: preset.frameRate, max: 30 },
            deviceId: selectedVideoDeviceRef.current
              ? { exact: selectedVideoDeviceRef.current }
              : undefined,
          },
        });
        const newTrack = videoStream.getVideoTracks()[0];
        const combined = localStreamRef.current ?? new MediaStream();
        combined.getVideoTracks().forEach((old) => combined.removeTrack(old));
        combined.addTrack(newTrack);
        localStreamRef.current = combined;
        setLocalStream(new MediaStream(combined.getTracks()));
        if (stateRef.current.virtualBackground !== 'none') {
          if (bgProcessorRef.current) {
            bgProcessorRef.current.setRawStream(combined);
            bgProcessorRef.current.setBackground(stateRef.current.virtualBackground);
          } else {
            bgProcessorRef.current = createVirtualBackgroundProcessor(
              combined,
              stateRef.current.virtualBackground
            );
          }
          setLocalPreviewStream(bgProcessorRef.current.stream);
          if (!stateRef.current.screenSharing) {
            await replaceVideoTrackOnPeers(
              bgProcessorRef.current.stream.getVideoTracks()[0] ?? newTrack
            );
          }
        } else {
          setLocalPreviewStream(new MediaStream(combined.getTracks()));
          if (!stateRef.current.screenSharing) {
            await replaceVideoTrackOnPeers(newTrack);
          }
        }
      } catch {
        stateRef.current.videoEnabled = false;
        setVideoEnabled(false);
        setErrorMessage('Camera access was denied or no camera was detected.');
      }
    }

    sendSignal({ type: 'peer:update', videoEnabled: stateRef.current.videoEnabled });
  }, [replaceVideoTrackOnPeers, sendSignal]);

  const toggleAudioOnly = useCallback(async () => {
    const next = !stateRef.current.audioOnly;
    stateRef.current.audioOnly = next;
    setAudioOnly(next);

    // Pause or resume decoding of all incoming remote video tracks to save data & battery
    peersRef.current.forEach((pc) => {
      pc.getReceivers().forEach((receiver) => {
        if (receiver.track && receiver.track.kind === 'video') {
          receiver.track.enabled = !next;
        }
      });
    });

    if (next) {
      setNetworkWarning(null);
      videoBeforeAudioOnlyRef.current = stateRef.current.videoEnabled;
      if (stateRef.current.videoEnabled) {
        stateRef.current.videoEnabled = false;
        setVideoEnabled(false);
        const liveTrack = localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live');
        if (liveTrack) liveTrack.enabled = false;
        sendSignal({ type: 'peer:update', videoEnabled: false });
      }
    } else if (videoBeforeAudioOnlyRef.current && stateRef.current.onStage && !stateRef.current.videoEnabled) {
      videoBeforeAudioOnlyRef.current = false;
      await toggleVideo();
    }
  }, [sendSignal, toggleVideo]);

  // Initialize virtual background processor if selected in PreJoin
  useEffect(() => {
    const raw = localStreamRef.current;
    const hasVideo = Boolean(raw?.getVideoTracks().length);
    if (raw && hasVideo && stateRef.current.virtualBackground !== 'none') {
      const processor = createVirtualBackgroundProcessor(raw, stateRef.current.virtualBackground);
      bgProcessorRef.current = processor;
      setLocalPreviewStream(processor.stream);
    } else {
      setLocalPreviewStream(raw);
    }
    return () => {
      bgProcessorRef.current?.dispose();
      bgProcessorRef.current = null;
      noiseFilterRef.current?.dispose();
      noiseFilterRef.current = null;
    };
  }, []);

  const changeVirtualBackground = useCallback(
    async (bg: VirtualBackgroundId) => {
      stateRef.current.virtualBackground = bg;
      setVirtualBackground(bg);

      const raw = localStreamRef.current;
      const rawVideoTrack = raw?.getVideoTracks()[0] ?? null;

      if (!raw || !rawVideoTrack || bg === 'none') {
        bgProcessorRef.current?.dispose();
        bgProcessorRef.current = null;
        setLocalPreviewStream(raw ? new MediaStream(raw.getTracks()) : null);
        if (!stateRef.current.screenSharing) {
          await replaceVideoTrackOnPeers(rawVideoTrack);
        }
        return;
      }

      if (bgProcessorRef.current) {
        bgProcessorRef.current.setRawStream(raw);
        bgProcessorRef.current.setBackground(bg);
      } else {
        bgProcessorRef.current = createVirtualBackgroundProcessor(raw, bg);
      }
      setLocalPreviewStream(bgProcessorRef.current.stream);

      if (!stateRef.current.screenSharing) {
        const processedTrack = bgProcessorRef.current.stream.getVideoTracks()[0] ?? rawVideoTrack;
        await replaceVideoTrackOnPeers(processedTrack);
      }
    },
    [replaceVideoTrackOnPeers]
  );

  const stopScreenShare = useCallback(async () => {
    const screen = screenStreamRef.current;
    if (screen) {
      screen.getTracks().forEach((track) => track.stop());
      screenStreamRef.current = null;
      setScreenStream(null);
    }
    stateRef.current.screenSharing = false;
    setScreenSharing(false);
    setScreenPaused(false);
    const activeCamTrack =
      stateRef.current.virtualBackground !== 'none' && bgProcessorRef.current
        ? bgProcessorRef.current.stream.getVideoTracks()[0] ?? null
        : localStreamRef.current?.getVideoTracks()[0] ?? null;
    await replaceVideoTrackOnPeers(activeCamTrack);
    sendSignal({ type: 'peer:update', screenSharing: false });
  }, [replaceVideoTrackOnPeers, sendSignal]);

  const togglePauseScreenShare = useCallback(() => {
    const videoTrack = screenStreamRef.current?.getVideoTracks()[0];
    if (!videoTrack || !stateRef.current.screenSharing) return;
    const nextPaused = videoTrack.enabled;
    videoTrack.enabled = !nextPaused;
    setScreenPaused(nextPaused);
  }, []);

  const toggleScreenShare = useCallback(async () => {
    if (!stateRef.current.onStage) {
      setErrorMessage('You are in the audience. Raise your hand so the host can bring you on stage.');
      return;
    }
    if (stateRef.current.screenSharing) {
      await stopScreenShare();
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getDisplayMedia !== 'function'
    ) {
      setErrorMessage(
        'Screen sharing is not supported in this mobile browser. You can view shared screens here, or share from desktop Chrome/Edge.'
      );
      return;
    }

    let displayStream: MediaStream | null = null;
    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 30, max: 30 },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: true,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'AbortError' || name === 'NotAllowedError') return;
      try {
        displayStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: false,
        });
      } catch (fallbackErr) {
        const fbName = fallbackErr instanceof Error ? fallbackErr.name : '';
        if (fbName !== 'AbortError' && fbName !== 'NotAllowedError') {
          setErrorMessage('Could not start screen sharing in this browser.');
        }
        return;
      }
    }

    const videoTrack = displayStream?.getVideoTracks()[0];
    if (!videoTrack) return;
    videoTrack.contentHint = 'detail';
    videoTrack.onended = () => {
      void stopScreenShare();
    };

    screenStreamRef.current = displayStream;
    setScreenStream(displayStream);
    stateRef.current.screenSharing = true;
    setScreenSharing(true);
    setScreenPaused(false);

    await replaceVideoTrackOnPeers(videoTrack, true);
    sendSignal({ type: 'peer:update', screenSharing: true });
  }, [replaceVideoTrackOnPeers, sendSignal, stopScreenShare]);

  const toggleHand = useCallback(() => {
    const next = !stateRef.current.handRaised;
    stateRef.current.handRaised = next;
    setHandRaised(next);
    sendSignal({ type: 'peer:update', handRaised: next });
  }, [sendSignal]);

  const changeQuality = useCallback(
    async (preset: VideoQualityPreset) => {
      stateRef.current.quality = preset;
      setQuality(preset);
      const cfg = QUALITY_PRESETS[preset];

      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      if (camTrack && camTrack.readyState === 'live') {
        try {
          await camTrack.applyConstraints({
            width: { ideal: cfg.width },
            height: { ideal: cfg.height },
            frameRate: { ideal: cfg.frameRate, max: 30 },
          });
        } catch {
          // Closest match used
        }
      }

      for (const pc of peersRef.current.values()) {
        await applySenderBitrate(pc, cfg.maxBitrate);
      }

      sendSignal({ type: 'peer:update', quality: preset });
    },
    [sendSignal]
  );

  const switchAudioDevice = useCallback(
    async (deviceId: string) => {
      selectedAudioDeviceRef.current = deviceId;
      try {
        const nextStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { exact: deviceId },
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        const newTrack = nextStream.getAudioTracks()[0];
        newTrack.enabled = stateRef.current.audioEnabled;

        const current = localStreamRef.current ?? new MediaStream();
        current.getAudioTracks().forEach((old) => {
          current.removeTrack(old);
          old.stop();
        });
        current.addTrack(newTrack);
        localStreamRef.current = current;
        setLocalStream(new MediaStream(current.getTracks()));

        if (stateRef.current.noiseCancellationEnabled) {
          noiseFilterRef.current?.dispose();
          noiseFilterRef.current = createNoiseCancellationChain(newTrack);
          await replaceAudioTrackOnPeers(noiseFilterRef.current?.outputTrack ?? newTrack);
        } else {
          await replaceAudioTrackOnPeers(newTrack);
        }
      } catch {
        setErrorMessage('Could not switch microphone device.');
      }
    },
    [replaceAudioTrackOnPeers]
  );

  const switchVideoDevice = useCallback(
    async (deviceId: string) => {
      selectedVideoDeviceRef.current = deviceId;
      const cfg = QUALITY_PRESETS[stateRef.current.quality];
      try {
        const nextStream = await navigator.mediaDevices.getUserMedia({
          video: {
            deviceId: { exact: deviceId },
            width: { ideal: cfg.width },
            height: { ideal: cfg.height },
            frameRate: { ideal: cfg.frameRate, max: 30 },
          },
        });
        const newTrack = nextStream.getVideoTracks()[0];
        newTrack.enabled = stateRef.current.videoEnabled;

        const current = localStreamRef.current ?? new MediaStream();
        current.getVideoTracks().forEach((old) => {
          current.removeTrack(old);
          old.stop();
        });
        current.addTrack(newTrack);
        localStreamRef.current = current;
        setLocalStream(new MediaStream(current.getTracks()));
        if (stateRef.current.virtualBackground !== 'none' && bgProcessorRef.current) {
          bgProcessorRef.current.setRawStream(current);
          setLocalPreviewStream(bgProcessorRef.current.stream);
          if (!stateRef.current.screenSharing) {
            await replaceVideoTrackOnPeers(
              bgProcessorRef.current.stream.getVideoTracks()[0] ?? newTrack
            );
          }
        } else {
          setLocalPreviewStream(new MediaStream(current.getTracks()));
          if (!stateRef.current.screenSharing) {
            await replaceVideoTrackOnPeers(newTrack);
          }
        }
      } catch {
        setErrorMessage('Could not switch camera device.');
      }
    },
    [replaceVideoTrackOnPeers]
  );

  // ─── Actions ───
  const sendChat = useCallback(
    (text: string, recipientId?: string, attachment?: ChatFileAttachment) => {
      const isModNow =
        Boolean(selfIdRef.current && hostIdRef.current && selfIdRef.current === hostIdRef.current) ||
        Boolean(selfIdRef.current && coHostIdsRef.current.includes(selfIdRef.current));
      if (!isModNow && !permissionsRef.current.allowChat) {
        setErrorMessage('Chat has been disabled by the host.');
        return;
      }
      const cleaned = text.trim();
      if (!cleaned && !attachment) return;
      sendSignal({
        type: 'chat:send',
        text: cleaned,
        messageId: crypto.randomUUID(),
        ...(recipientId ? { recipientId } : {}),
        ...(attachment ? { attachment } : {}),
      });
    },
    [sendSignal]
  );

  const sendCaption = useCallback(
    (text: string, lang: string, isFinal: boolean) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      const senderId = selfIdRef.current || 'local';
      const selfParticipant = participantsRef.current.find((p) => p.id === senderId);
      const messageId = isFinal ? crypto.randomUUID() : `interim-${senderId}`;

      // Optimistic local echo so captions always render immediately even solo or during reconnect
      const localCaption: CaptionEvent = {
        id: messageId,
        senderId,
        senderName: selfParticipant?.name || 'You',
        text: cleaned,
        lang,
        isFinal,
        timestamp: Date.now(),
      };
      setCaptions((prev) => {
        const filtered = isFinal ? prev.filter((c) => c.id !== `interim-${senderId}`) : prev;
        const idx = filtered.findIndex((c) => c.id === messageId);
        if (idx !== -1) {
          const copy = [...filtered];
          copy[idx] = localCaption;
          return copy;
        }
        return [...filtered.slice(-14), localCaption];
      });

      sendSignal({
        type: 'caption:send',
        text: cleaned,
        lang,
        isFinal,
        messageId,
      });
    },
    [sendSignal]
  );

  const sendReaction = useCallback(
    (kind: ReactionKind) => sendSignal({ type: 'reaction:send', kind }),
    [sendSignal]
  );

  const promoteToStage = useCallback(
    (peerId: string) => sendSignal({ type: 'stage:promote', targetId: peerId }),
    [sendSignal]
  );

  const demoteToAudience = useCallback(
    (peerId: string) => sendSignal({ type: 'stage:demote', targetId: peerId }),
    [sendSignal]
  );

  const createPoll = useCallback(
    (question: string, options: string[], allowMultiple: boolean) =>
      sendSignal({ type: 'poll:create', question, options, allowMultiple }),
    [sendSignal]
  );

  const votePoll = useCallback(
    (pollId: string, optionId: string) => {
      const targetPoll = polls.find((p) => p.id === pollId);
      if (!targetPoll || targetPoll.isClosed) return;
      setMyVotes((prev) => {
        const current = prev[pollId] ?? [];
        if (targetPoll.allowMultiple) {
          const next = current.includes(optionId)
            ? current.filter((id) => id !== optionId)
            : [...current, optionId];
          return { ...prev, [pollId]: next };
        }
        return {
          ...prev,
          [pollId]: current.includes(optionId) ? [] : [optionId],
        };
      });
      sendSignal({ type: 'poll:vote', pollId, optionId });
    },
    [polls, sendSignal]
  );

  const closePoll = useCallback(
    (pollId: string) => sendSignal({ type: 'poll:close', pollId }),
    [sendSignal]
  );

  const addAnnotation = useCallback(
    (stroke: AnnotationStroke) => {
      const isModNow =
        Boolean(selfIdRef.current && hostIdRef.current && selfIdRef.current === hostIdRef.current) ||
        Boolean(selfIdRef.current && coHostIdsRef.current.includes(selfIdRef.current));
      if (!isModNow && !permissionsRef.current.allowAnnotation) {
        setErrorMessage('Annotation has been disabled by the host.');
        return;
      }
      setAnnotations((prev) => {
        if (prev.some((s) => s.id === stroke.id)) return prev;
        return [...prev, stroke];
      });
      sendSignal({ type: 'annotation:add', stroke });
    },
    [sendSignal]
  );

  const undoAnnotation = useCallback(() => {
    setAnnotations((prev) => {
      for (let i = prev.length - 1; i >= 0; i -= 1) {
        if (prev[i].senderId === selfIdRef.current) {
          const copy = [...prev];
          copy.splice(i, 1);
          return copy;
        }
      }
      return prev;
    });
    sendSignal({ type: 'annotation:undo' });
  }, [sendSignal]);

  const clearAnnotations = useCallback(() => sendSignal({ type: 'annotation:clear' }), [sendSignal]);

  const setWhiteboardOpen = useCallback(
    (open: boolean) => {
      setWhiteboardOpenState(open);
      sendSignal({ type: 'whiteboard:setOpen', open });
    },
    [sendSignal]
  );

  const addWhiteboardItem = useCallback(
    (item: WhiteboardItem) => {
      const isModNow =
        Boolean(selfIdRef.current && hostIdRef.current && selfIdRef.current === hostIdRef.current) ||
        Boolean(selfIdRef.current && coHostIdsRef.current.includes(selfIdRef.current));
      if (!isModNow && !permissionsRef.current.allowAnnotation) {
        setErrorMessage('Whiteboard drawing has been disabled by the host.');
        return;
      }
      setWhiteboardItems((prev) => (prev.some((i) => i.id === item.id) ? prev : [...prev, item]));
      sendSignal({ type: 'whiteboard:add', item });
    },
    [sendSignal]
  );

  const updateWhiteboardItem = useCallback(
    (itemId: string, patch: { x?: number; y?: number; text?: string; color?: string }) => {
      const isModNow =
        Boolean(selfIdRef.current && hostIdRef.current && selfIdRef.current === hostIdRef.current) ||
        Boolean(selfIdRef.current && coHostIdsRef.current.includes(selfIdRef.current));
      if (!isModNow && !permissionsRef.current.allowAnnotation) return;
      setWhiteboardItems((prev) =>
        prev.map((item) => (item.id === itemId ? { ...item, ...patch } : item))
      );
      sendSignal({ type: 'whiteboard:update', itemId, patch });
    },
    [sendSignal]
  );

  const deleteWhiteboardItem = useCallback(
    (itemId: string) => {
      const isModNow =
        Boolean(selfIdRef.current && hostIdRef.current && selfIdRef.current === hostIdRef.current) ||
        Boolean(selfIdRef.current && coHostIdsRef.current.includes(selfIdRef.current));
      if (!isModNow && !permissionsRef.current.allowAnnotation) return;
      setWhiteboardItems((prev) => prev.filter((item) => item.id !== itemId));
      sendSignal({ type: 'whiteboard:delete', itemId });
    },
    [sendSignal]
  );

  const undoWhiteboard = useCallback(() => {
    const isModNow =
      Boolean(selfIdRef.current && hostIdRef.current && selfIdRef.current === hostIdRef.current) ||
      Boolean(selfIdRef.current && coHostIdsRef.current.includes(selfIdRef.current));
    if (!isModNow && !permissionsRef.current.allowAnnotation) return;
    sendSignal({ type: 'whiteboard:undo' });
  }, [sendSignal]);
  const clearWhiteboard = useCallback(() => sendSignal({ type: 'whiteboard:clear' }), [sendSignal]);

  const createBreakoutRooms = useCallback(
    (roomCount: number, durationMinutes: number) =>
      sendSignal({ type: 'breakout:create', roomCount, durationMinutes }),
    [sendSignal]
  );

  const assignBreakoutPeer = useCallback(
    (peerId: string, breakoutRoomId: string | null) =>
      sendSignal({ type: 'breakout:assign', targetId: peerId, breakoutRoomId }),
    [sendSignal]
  );

  const joinBreakoutRoom = useCallback(
    (breakoutRoomId: string | null) =>
      sendSignal({ type: 'breakout:join', breakoutRoomId }),
    [sendSignal]
  );

  const broadcastBreakout = useCallback(
    (text: string) => sendSignal({ type: 'breakout:broadcast', text }),
    [sendSignal]
  );

  const closeBreakoutRooms = useCallback(() => sendSignal({ type: 'breakout:close' }), [sendSignal]);

  const setWatchVideo = useCallback(
    (url: string, title?: string) =>
      sendSignal({
        type: 'watch:set',
        watchState: { active: true, url, title },
      }),
    [sendSignal]
  );

  const syncWatchState = useCallback(
    (patch: { isPlaying?: boolean; currentTime?: number }) =>
      sendSignal({ type: 'watch:sync', watchState: patch }),
    [sendSignal]
  );

  const closeWatchTogether = useCallback(
    () => sendSignal({ type: 'watch:set', watchState: { active: false } }),
    [sendSignal]
  );

  const updateRoomPasscode = useCallback(
    (nextPasscode: string) => {
      const cleaned = nextPasscode.trim();
      passcodeRef.current = cleaned;
      sendSignal({ type: 'room:setPasscode', passcode: cleaned });
    },
    [sendSignal]
  );

  const toggleRoomLock = useCallback(
    () => sendSignal({ type: 'room:setLocked', isLocked: !isLocked }),
    [isLocked, sendSignal]
  );
  const updatePermissions = useCallback(
    (patch: Partial<RoomPermissions>) => {
      sendSignal({ type: 'room:setPermissions', permissions: patch });
    },
    [sendSignal]
  );

  const toggleWaitingRoom = useCallback(
    () => sendSignal({ type: 'room:setWaitingRoom', waitingRoomEnabled: !waitingRoomEnabled }),
    [sendSignal, waitingRoomEnabled]
  );

  const admitPeer = useCallback(
    (peerId: string) => sendSignal({ type: 'waiting:admit', targetId: peerId }),
    [sendSignal]
  );

  const admitAllWaiting = useCallback(() => sendSignal({ type: 'waiting:admitAll' }), [sendSignal]);

  const denyPeer = useCallback(
    (peerId: string) => sendSignal({ type: 'waiting:deny', targetId: peerId }),
    [sendSignal]
  );

  const muteAll = useCallback(() => sendSignal({ type: 'host:muteAll' }), [sendSignal]);
  const mutePeer = useCallback(
    (peerId: string) => sendSignal({ type: 'host:mutePeer', targetId: peerId }),
    [sendSignal]
  );
  const stopPeerVideo = useCallback(
    (peerId: string) => sendSignal({ type: 'host:stopPeerVideo', targetId: peerId }),
    [sendSignal]
  );
  const lowerAllHands = useCallback(() => sendSignal({ type: 'host:lowerAllHands' }), [sendSignal]);
  const lowerPeerHand = useCallback(
    (peerId: string) => sendSignal({ type: 'host:lowerPeerHand', targetId: peerId }),
    [sendSignal]
  );
  const kickPeer = useCallback(
    (peerId: string) => sendSignal({ type: 'host:kickPeer', targetId: peerId }),
    [sendSignal]
  );
  const setSpotlight = useCallback(
    (peerId: string | null) => sendSignal({ type: 'host:spotlight', targetId: peerId ?? '' }),
    [sendSignal]
  );
  const setCoHost = useCallback(
    (peerId: string, isCoHost: boolean) =>
      sendSignal({ type: 'host:setCoHost', targetId: peerId, isCoHost }),
    [sendSignal]
  );
  const transferHost = useCallback(
    (peerId: string) => sendSignal({ type: 'host:transfer', targetId: peerId }),
    [sendSignal]
  );
  const endMeetingForAll = useCallback(() => sendSignal({ type: 'host:endMeeting' }), [sendSignal]);
  const leaveStage = useCallback(() => sendSignal({ type: 'stage:leave' }), [sendSignal]);

  // ─── Recording ───
  const stopRecordingCleanup = useCallback(() => {
    if (recordingTimerRef.current !== null) {
      window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }
    if (recordingCanvasRafRef.current !== null) {
      cancelAnimationFrame(recordingCanvasRafRef.current);
      recordingCanvasRafRef.current = null;
    }
    if (recordingAudioCtxRef.current) {
      void recordingAudioCtxRef.current.close().catch(() => undefined);
      recordingAudioCtxRef.current = null;
    }
    setIsRecording(false);
    setRecordingSeconds(0);
  }, []);

  const toggleRecording = useCallback(async () => {
    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      return;
    }
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const audioCtx = new AudioContext();
      recordingAudioCtxRef.current = audioCtx;
      const destination = audioCtx.createMediaStreamDestination();

      const localAudio = getActiveOutgoingAudioTrack();
      if (localAudio) {
        const src = audioCtx.createMediaStreamSource(new MediaStream([localAudio]));
        src.connect(destination);
      }

      const drawFrame = () => {
        ctx.fillStyle = '#0b0f17';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const videoElements = Array.from(
          document.querySelectorAll('video[data-meeting-video="true"]')
        ).filter((el): el is HTMLVideoElement => el instanceof HTMLVideoElement && el.readyState >= 2);

        if (videoElements.length > 0) {
          const cols = Math.ceil(Math.sqrt(videoElements.length));
          const rows = Math.ceil(videoElements.length / cols);
          const cellW = canvas.width / cols;
          const cellH = canvas.height / rows;

          videoElements.forEach((video, idx) => {
            const col = idx % cols;
            const row = Math.floor(idx / cols);
            const x = col * cellW;
            const y = row * cellH;
            const vRatio = video.videoWidth / (video.videoHeight || 1);
            const cRatio = cellW / cellH;
            let drawW = cellW;
            let drawH = cellH;
            let offsetX = 0;
            let offsetY = 0;
            if (vRatio > cRatio) {
              drawH = cellW / vRatio;
              offsetY = (cellH - drawH) / 2;
            } else {
              drawW = cellH * vRatio;
              offsetX = (cellW - drawW) / 2;
            }
            ctx.drawImage(video, x + offsetX, y + offsetY, drawW, drawH);
          });
        } else {
          ctx.fillStyle = '#94a3b8';
          ctx.font = '600 28px sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(roomTitle, canvas.width / 2, canvas.height / 2);
        }

        recordingCanvasRafRef.current = requestAnimationFrame(drawFrame);
      };
      drawFrame();

      const captureStream = canvas.captureStream(30);
      destination.stream.getAudioTracks().forEach((track) => captureStream.addTrack(track));

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : 'video/webm';
      const recorder = new MediaRecorder(captureStream, {
        mimeType,
        videoBitsPerSecond: 2_500_000,
      });

      recordingChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordingChunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recordingChunksRef.current, { type: mimeType });
        const durationSec =
          recordingStartMsRef.current !== null
            ? Math.max(1, Math.round((Date.now() - recordingStartMsRef.current) / 1000))
            : 0;
        recordingStartMsRef.current = null;
        if (blob.size > 0) {
          setLastRecording({
            blob,
            mimeType: mimeType.split(';')[0] || 'video/webm',
            durationSec,
          });
        }
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `relay-${options?.roomId || 'meeting'}-${Date.now()}.webm`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
        stopRecordingCleanup();
        sendSignal({ type: 'recording:setState', recordingActive: false });
      };

      recordingStartMsRef.current = Date.now();
      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => prev + 1);
      }, 1000);
      // Broadcast recording state so every participant sees REC + hears "Recording in progress."
      sendSignal({ type: 'recording:setState', recordingActive: true });
    } catch {
      stopRecordingCleanup();
      setErrorMessage('Recording could not start in this browser.');
    }
  }, [getActiveOutgoingAudioTrack, isRecording, options?.roomId, roomTitle, sendSignal, stopRecordingCleanup]);

  const leaveMeeting = useCallback(() => {
    manuallyClosedRef.current = true;
    if (isRecording) {
      sendSignal({ type: 'recording:setState', recordingActive: false });
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    stopRecordingCleanup();
    bgProcessorRef.current?.dispose();
    bgProcessorRef.current = null;
    noiseFilterRef.current?.dispose();
    noiseFilterRef.current = null;
    screenStreamRef.current?.getTracks().forEach((t) => t.stop());
    screenStreamRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
    }
    wsRef.current?.close();
    for (const peerId of Array.from(peersRef.current.keys())) {
      closePeerConnection(peerId);
    }
  }, [closePeerConnection, stopRecordingCleanup]);

  const clearError = useCallback(() => setErrorMessage(null), []);

  const isHost = Boolean(selfId && hostId && selfId === hostId);
  const isCoHost = Boolean(selfId && coHostIds.includes(selfId) && !isHost);
  const canModerate = isHost || isCoHost;

  return {
    connectionStatus,
    errorMessage,
    selfId,
    hostId,
    coHostIds,
    isHost,
    isCoHost,
    canModerate,
    isOnStage,
    roomTitle,
    requiresPasscode,
    isLocked,
    waitingRoomEnabled,
    permissions,
    roomRecording,
    waitingStatus,
    waitingReason,
    waitingList,
    spotlightPeerId,
    exitReason,
    startedAt,
    participants,
    remoteStreams,
    localStream,
    localPreviewStream,
    screenStream,
    messages,
    polls,
    myVotes,
    annotations,
    whiteboardOpen,
    whiteboardItems,
    breakoutState,
    currentBreakoutId,
    watchState,
    captions,
    reactions,
    audioEnabled,
    videoEnabled,
    screenSharing,
    screenPaused,
    handRaised,
    noiseCancellationEnabled,
    audioOnly,
    networkWarning,
    quality,
    virtualBackground,
    isRecording,
    recordingSeconds,
    lastRecording,
    stats,
    toggleAudio,
    toggleVideo,
    toggleAudioOnly,
    toggleScreenShare,
    togglePauseScreenShare,
    toggleHand,
    toggleNoiseCancellation,
    changeQuality,
    changeVirtualBackground,
    switchAudioDevice,
    switchVideoDevice,
    sendChat,
    sendCaption,
    sendReaction,
    createPoll,
    votePoll,
    closePoll,
    addAnnotation,
    undoAnnotation,
    clearAnnotations,
    setWhiteboardOpen,
    addWhiteboardItem,
    updateWhiteboardItem,
    deleteWhiteboardItem,
    undoWhiteboard,
    clearWhiteboard,
    createBreakoutRooms,
    assignBreakoutPeer,
    joinBreakoutRoom,
    broadcastBreakout,
    closeBreakoutRooms,
    setWatchVideo,
    syncWatchState,
    closeWatchTogether,
    updateRoomPasscode,
    toggleRoomLock,
    toggleWaitingRoom,
    updatePermissions,
    admitPeer,
    admitAllWaiting,
    denyPeer,
    muteAll,
    mutePeer,
    stopPeerVideo,
    lowerAllHands,
    lowerPeerHand,
    kickPeer,
    setSpotlight,
    setCoHost,
    transferHost,
    endMeetingForAll,
    promoteToStage,
    demoteToAudience,
    leaveStage,
    toggleRecording,
    leaveMeeting,
    clearError,
  };
}
