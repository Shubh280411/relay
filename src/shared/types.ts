export type VideoQualityPreset = '1080p' | '720p' | '480p';

export type ReactionKind = 'thumbs-up' | 'clap' | 'heart' | 'celebrate' | 'smile' | 'question';

export interface QualityConfig {
  id: VideoQualityPreset;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  frameRate: number;
  maxBitrate: number;
  description: string;
}

export const QUALITY_PRESETS: Record<VideoQualityPreset, QualityConfig> = {
  '1080p': {
    id: '1080p',
    label: '1080p Full HD',
    shortLabel: '1080p',
    width: 1920,
    height: 1080,
    frameRate: 30,
    maxBitrate: 3_500_000,
    description: 'Sharp studio clarity (3.5 Mbps)',
  },
  '720p': {
    id: '720p',
    label: '720p HD',
    shortLabel: '720p',
    width: 1280,
    height: 720,
    frameRate: 30,
    maxBitrate: 1_800_000,
    description: 'Balanced HD video (1.8 Mbps)',
  },
  '480p': {
    id: '480p',
    label: '480p Saver',
    shortLabel: '480p',
    width: 854,
    height: 480,
    frameRate: 24,
    maxBitrate: 800_000,
    description: 'Low-bandwidth connections (800 kbps)',
  },
};

export const REACTION_LIST: Array<{ id: ReactionKind; emoji: string; label: string }> = [
  { id: 'thumbs-up', emoji: '👍', label: 'Thumbs up' },
  { id: 'clap', emoji: '👏', label: 'Applause' },
  { id: 'heart', emoji: '❤️', label: 'Love' },
  { id: 'celebrate', emoji: '🎉', label: 'Celebrate' },
  { id: 'smile', emoji: '😄', label: 'Smile' },
  { id: 'question', emoji: '❓', label: 'Question' },
];

export const MAX_ROOM_PARTICIPANTS = 200;
export const MAX_STAGE_SPEAKERS = 8;
export const PASSCODE_MIN_LENGTH = 4;
export const PASSCODE_MAX_LENGTH = 16;

export type VirtualBackgroundId =
  | 'none'
  | 'blur-light'
  | 'blur-strong'
  | 'office'
  | 'loft'
  | 'studio'
  | 'nature';

export interface VirtualBackgroundOption {
  id: VirtualBackgroundId;
  label: string;
  kind: 'none' | 'blur' | 'image';
  imageUrl?: string;
}

export const VIRTUAL_BACKGROUNDS: VirtualBackgroundOption[] = [
  { id: 'none', label: 'None', kind: 'none' },
  { id: 'blur-light', label: 'Soft Blur', kind: 'blur' },
  { id: 'blur-strong', label: 'Deep Blur', kind: 'blur' },
  {
    id: 'office',
    label: 'Office',
    kind: 'image',
    imageUrl: '/src/assets/images/bg_modern_office_1798100023265.jpg',
  },
  {
    id: 'loft',
    label: 'Loft',
    kind: 'image',
    imageUrl: '/src/assets/images/bg_sunlit_loft_1798100023975.jpg',
  },
  {
    id: 'studio',
    label: 'Studio',
    kind: 'image',
    imageUrl: '/src/assets/images/bg_studio_library_1798100024863.jpg',
  },
  {
    id: 'nature',
    label: 'Alpine',
    kind: 'image',
    imageUrl: '/src/assets/images/bg_mountain_lake_1798100025417.jpg',
  },
];

export type ParticipantRole = 'host' | 'cohost' | 'speaker' | 'viewer';

export interface ParticipantState {
  id: string;
  name: string;
  avatarColor: string;
  avatarUrl?: string;
  role: ParticipantRole;
  onStage: boolean;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  handRaisedAt?: number | null;
  quality: VideoQualityPreset;
  joinedAt: number;
  breakoutRoomId?: string | null;
  isSimulated?: boolean;
}

export interface ChatFileAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  url: string;
  isImage: boolean;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  text: string;
  timestamp: number;
  recipientId?: string;
  recipientName?: string;
  isPrivate?: boolean;
  attachment?: ChatFileAttachment;
}

export interface WaitingParticipant {
  id: string;
  name: string;
  avatarColor: string;
  avatarUrl?: string;
  requestedAt: number;
}

export interface CaptionEvent {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  lang: string;
  translatedText?: string;
  isFinal: boolean;
  timestamp: number;
}

export interface BreakoutRoomInfo {
  id: string;
  name: string;
}

export interface BreakoutBroadcast {
  text: string;
  senderName: string;
  timestamp: number;
}

export interface BreakoutState {
  active: boolean;
  rooms: BreakoutRoomInfo[];
  assignments: Record<string, string>;
  endsAt: number | null;
  broadcastMessage?: BreakoutBroadcast | null;
}

export type WhiteboardItemType = 'pen' | 'highlighter' | 'arrow' | 'rect' | 'text' | 'sticky';

export interface WhiteboardItem {
  id: string;
  senderId: string;
  senderName: string;
  type: WhiteboardItemType;
  color: string;
  width: number;
  points?: AnnotationPoint[];
  x?: number;
  y?: number;
  text?: string;
  timestamp: number;
}

export interface WatchTogetherState {
  active: boolean;
  kind: 'youtube' | 'video';
  url: string;
  videoId?: string;
  title?: string;
  isPlaying: boolean;
  currentTime: number;
  updatedAt: number;
  updatedByName: string;
}

export interface ReactionEvent {
  id: string;
  senderId: string;
  senderName: string;
  kind: ReactionKind;
  timestamp: number;
}

export interface RoomSummary {
  roomId: string;
  title: string;
  participantCount: number;
  startedAt: number;
  exists: boolean;
  requiresPasscode?: boolean;
  isLocked?: boolean;
  waitingRoomEnabled?: boolean;
  hostToken?: string;
}

export interface TranscriptEntry {
  id: string;
  timestamp: number;
  source: 'recording' | 'upload' | 'note';
  label: string;
  text: string;
}

export interface MeetingActionItem {
  owner: string;
  task: string;
  due?: string;
}

export interface MeetingSummaryNotes {
  headline: string;
  overview: string;
  keyTakeaways: string[];
  decisions: string[];
  actionItems: MeetingActionItem[];
  followUpQuestions: string[];
  generatedAt: number;
}

export interface MeetingRecap {
  roomId: string;
  title: string;
  durationSec: number;
  participants: string[];
  chatMessages: ChatMessage[];
  transcript: TranscriptEntry[];
  summary: MeetingSummaryNotes | null;
  recordedBlob?: Blob | null;
  recordedMimeType?: string;
  recordedDurationSec?: number;
}

export interface SavedMeetingRecord {
  id: string;
  ownerId: string;
  roomId: string;
  title: string;
  durationSec: number;
  participants: string[];
  headline: string;
  overview: string;
  keyTakeaways: string[];
  decisions: string[];
  actionItems: MeetingActionItem[];
  followUpQuestions: string[];
  transcriptText: string;
  chatCount: number;
  createdAtMs: number;
}

export interface SharedRecapRecord {
  shareId: string;
  roomId: string;
  title: string;
  durationSec: number;
  participants: string[];
  summary: MeetingSummaryNotes | null;
  transcript: TranscriptEntry[];
  createdAt: number;
  ownerName: string;
  recordingId?: string;
  recordingName?: string;
  recordingMimeType?: string;
  recordingSize?: number;
  recordingDurationSec?: number;
}

export interface PollOption {
  id: string;
  text: string;
  voteCount: number;
}

export interface PollSummary {
  id: string;
  roomId: string;
  question: string;
  options: PollOption[];
  allowMultiple: boolean;
  isClosed: boolean;
  createdById: string;
  createdByName: string;
  createdAt: number;
  totalVoters: number;
}

export type AnnotationTool = 'pen' | 'highlighter' | 'arrow' | 'rect';

export interface AnnotationPoint {
  x: number;
  y: number;
}

export interface AnnotationStroke {
  id: string;
  senderId: string;
  senderName: string;
  tool: AnnotationTool;
  color: string;
  width: number;
  points: AnnotationPoint[];
  timestamp: number;
}

export const ANNOTATION_COLORS = [
  { hex: '#ef4444', label: 'Red' },
  { hex: '#f59e0b', label: 'Amber' },
  { hex: '#10b981', label: 'Green' },
  { hex: '#3b82f6', label: 'Blue' },
  { hex: '#ffffff', label: 'White' },
];

export const WHITEBOARD_COLORS = [
  { hex: '#111827', label: 'Black' },
  { hex: '#ef4444', label: 'Red' },
  { hex: '#f59e0b', label: 'Amber' },
  { hex: '#10b981', label: 'Green' },
  { hex: '#2563eb', label: 'Blue' },
  { hex: '#7c3aed', label: 'Violet' },
];

export const STICKY_COLORS = ['#fef08a', '#bbf7d0', '#bfdbfe', '#fbcfe8', '#fed7aa'];

export interface RecentMeeting {
  roomId: string;
  title: string;
  lastJoinedAt: number;
  durationSec?: number;
}

export interface ScheduledMeeting {
  id: string;
  roomId: string;
  title: string;
  scheduledFor: string;
  notes: string;
  createdAt: number;
  hasPasscode?: boolean;
}

export interface RoomPermissions {
  allowMic: boolean;
  allowCamera: boolean;
  allowAnnotation: boolean;
  allowChat: boolean;
}

export const DEFAULT_ROOM_PERMISSIONS: RoomPermissions = {
  allowMic: true,
  allowCamera: true,
  allowAnnotation: true,
  allowChat: true,
};

export interface RecordingState {
  active: boolean;
  startedById: string | null;
  startedByName: string;
  startedAt: number | null;
}

export const EMPTY_RECORDING_STATE: RecordingState = {
  active: false,
  startedById: null,
  startedByName: '',
  startedAt: null,
};

export interface ClientToServerMessage {
  type:
    | 'room:join'
    | 'room:leave'
    | 'room:setPasscode'
    | 'room:setLocked'
    | 'room:setWaitingRoom'
    | 'room:setPermissions'
    | 'recording:setState'
    | 'waiting:admit'
    | 'waiting:admitAll'
    | 'waiting:deny'
    | 'peer:update'
    | 'host:muteAll'
    | 'host:mutePeer'
    | 'host:stopPeerVideo'
    | 'host:lowerAllHands'
    | 'host:lowerPeerHand'
    | 'host:kickPeer'
    | 'host:spotlight'
    | 'host:transfer'
    | 'host:setCoHost'
    | 'host:endMeeting'
    | 'rtc:offer'
    | 'rtc:answer'
    | 'rtc:ice'
    | 'chat:send'
    | 'reaction:send'
    | 'caption:send'
    | 'stage:promote'
    | 'stage:demote'
    | 'stage:leave'
    | 'poll:create'
    | 'poll:vote'
    | 'poll:close'
    | 'annotation:add'
    | 'annotation:undo'
    | 'annotation:clear'
    | 'whiteboard:add'
    | 'whiteboard:update'
    | 'whiteboard:delete'
    | 'whiteboard:undo'
    | 'whiteboard:clear'
    | 'whiteboard:setOpen'
    | 'breakout:create'
    | 'breakout:assign'
    | 'breakout:join'
    | 'breakout:broadcast'
    | 'breakout:close'
    | 'watch:set'
    | 'watch:sync'
    | 'ping';
  roomId?: string;
  hostToken?: string;
  clientToken?: string;
  name?: string;
  avatarUrl?: string;
  title?: string;
  passcode?: string;
  isLocked?: boolean;
  waitingRoomEnabled?: boolean;
  permissions?: Partial<RoomPermissions>;
  recordingActive?: boolean;
  isCoHost?: boolean;
  audioEnabled?: boolean;
  videoEnabled?: boolean;
  screenSharing?: boolean;
  handRaised?: boolean;
  quality?: VideoQualityPreset;
  targetId?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  text?: string;
  messageId?: string;
  recipientId?: string;
  attachment?: ChatFileAttachment;
  kind?: ReactionKind;
  lang?: string;
  isFinal?: boolean;
  question?: string;
  options?: string[];
  allowMultiple?: boolean;
  pollId?: string;
  optionId?: string;
  stroke?: AnnotationStroke;
  item?: WhiteboardItem;
  itemId?: string;
  patch?: { x?: number; y?: number; text?: string; color?: string };
  open?: boolean;
  roomCount?: number;
  durationMinutes?: number;
  assignments?: Record<string, string>;
  breakoutRoomId?: string | null;
  watchState?: Partial<WatchTogetherState>;
}

export interface ServerToClientMessage {
  type:
    | 'room:state'
    | 'room:security'
    | 'room:permissions'
    | 'recording:state'
    | 'room:spotlight'
    | 'room:hostChanged'
    | 'room:cohostChanged'
    | 'room:forceMute'
    | 'room:forceStopVideo'
    | 'room:kicked'
    | 'room:ended'
    | 'waiting:status'
    | 'waiting:list'
    | 'peer:joined'
    | 'peer:left'
    | 'peer:updated'
    | 'rtc:offer'
    | 'rtc:answer'
    | 'rtc:ice'
    | 'chat:message'
    | 'reaction:event'
    | 'caption:event'
    | 'poll:created'
    | 'poll:updated'
    | 'annotation:added'
    | 'annotation:removed'
    | 'annotation:cleared'
    | 'whiteboard:added'
    | 'whiteboard:updated'
    | 'whiteboard:removed'
    | 'whiteboard:cleared'
    | 'whiteboard:open'
    | 'breakout:state'
    | 'breakout:broadcast'
    | 'watch:state'
    | 'error'
    | 'pong';
  selfId?: string;
  roomId?: string;
  title?: string;
  hostId?: string;
  coHostIds?: string[];
  startedAt?: number;
  requiresPasscode?: boolean;
  isLocked?: boolean;
  waitingRoomEnabled?: boolean;
  permissions?: RoomPermissions;
  recordingState?: RecordingState;
  waitingStatus?: 'waiting' | 'admitted' | 'denied';
  waitingList?: WaitingParticipant[];
  spotlightPeerId?: string | null;
  reason?: string;
  participants?: ParticipantState[];
  messages?: ChatMessage[];
  polls?: PollSummary[];
  poll?: PollSummary;
  annotations?: AnnotationStroke[];
  stroke?: AnnotationStroke;
  strokeId?: string;
  whiteboardOpen?: boolean;
  whiteboardItems?: WhiteboardItem[];
  whiteboardItem?: WhiteboardItem;
  whiteboardItemId?: string;
  breakoutState?: BreakoutState;
  breakoutBroadcast?: BreakoutBroadcast;
  watchState?: WatchTogetherState;
  caption?: CaptionEvent;
  participant?: ParticipantState;
  peerId?: string;
  targetId?: string;
  isCoHost?: boolean;
  fromId?: string;
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  message?: ChatMessage;
  reaction?: ReactionEvent;
  code?: string;
  error?: string;
}

export type ConnectionQualityGrade = 'excellent' | 'good' | 'fair' | 'poor';

export interface PeerConnectionStats {
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  inboundBitrateKbps?: number;
  rttMs: number | null;
  jitterMs?: number | null;
  packetsLost: number;
  packetLossPct?: number;
  connectionQuality?: ConnectionQualityGrade;
}

export interface AdminLiveMember {
  id: string;
  name: string;
  role: ParticipantRole;
  onStage: boolean;
  audioEnabled: boolean;
  videoEnabled: boolean;
  handRaised: boolean;
  joinedAt: number;
  clientToken: string;
  avatarUrl?: string;
  isSimulated: boolean;
}

export interface AdminLiveRoom {
  roomId: string;
  title: string;
  startedAt: number;
  isLocked: boolean;
  waitingRoomEnabled: boolean;
  waitingCount: number;
  isRecording: boolean;
  peakMembers: number;
  realMemberCount: number;
  demoMemberCount: number;
  members: AdminLiveMember[];
}

export interface AdminPastMeeting {
  roomId: string;
  title: string;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  peakMembers: number;
  attendeeNames: string[];
  hadDemoMembers: boolean;
}

export interface AdminBanEntry {
  targetId: string;
  label: string;
  reason: string;
  bannedBy: string;
  bannedAt: number;
}

export interface AdminRegisteredUser {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
  firstSeenAt: number;
  lastSeenAt: number;
}

export interface AdminScheduledMeeting {
  roomId: string;
  title: string;
  scheduledFor: string;
  hostUid: string;
  hostName: string;
  hostEmail: string;
  hasPasscode: boolean;
  createdAt: number;
}

export interface AdminOverview {
  totalMeetingsHeld: number;
  liveMeetingsCount: number;
  liveMembersCount: number;
  liveRealMembersCount: number;
  liveDemoMembersCount: number;
  totalUniqueAttendees: number;
  registeredUsersCount: number;
  scheduledMeetingsCount: number;
  bannedCount: number;
  liveRooms: AdminLiveRoom[];
  scheduledMeetings: AdminScheduledMeeting[];
  registeredUsers: AdminRegisteredUser[];
  pastMeetings: AdminPastMeeting[];
  bans: AdminBanEntry[];
}
