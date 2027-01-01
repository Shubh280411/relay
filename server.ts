import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';
import {
  formatGeminiError,
  summarizeMeetingNotes,
  transcribeAudioClip,
  translateCaptionText,
} from './server/gemini.ts';
import {
  extractBearerToken,
  getAllowedAdminEmails,
  verifyAdminRequest,
  verifyFirebaseIdToken,
  verifyUserRequest,
} from './server/firebaseAuth.ts';
import {
  ALLOWED_RECORDING_TYPES,
  MAX_RECORDING_BYTES,
  RECORDINGS_DIR,
  deleteRecapRecord,
  generateShareId,
  getRecapByShareId,
  getRecordingMeta,
  listRecapsForOwner,
  normalizeBaseMime,
  registerRecordingMeta,
  resolveSafeRecordingPath,
  saveRecapRecord,
  toPublicRecap,
  type StoredMeetingSummary,
  type StoredTranscriptItem,
} from './server/recapStore.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const MAX_ROOM_PARTICIPANTS = 200;
const MAX_STAGE_SPEAKERS = 8;
const MAX_CHAT_HISTORY = 200;
const MAX_POLLS_PER_ROOM = 50;
const MAX_POLL_QUESTION_LENGTH = 200;
const MAX_POLL_OPTION_LENGTH = 80;
const MAX_POLL_OPTIONS = 6;
const MAX_ANNOTATIONS_PER_ROOM = 300;
const MAX_WHITEBOARD_ITEMS = 500;
const MAX_STROKE_POINTS = 500;
const MAX_ROOM_FILES = 25;
const MAX_CHAT_FILE_BYTES = 2 * 1024 * 1024; // 2 MB
const MAX_CHAT_FILE_BASE64_LEN = Math.ceil((MAX_CHAT_FILE_BYTES * 4) / 3) + 16;
const HOST_GRACE_PERIOD_MS = 60 * 1000;

const ALLOWED_ANNOTATION_TOOLS = new Set(['pen', 'highlighter', 'arrow', 'rect']);
const ALLOWED_WHITEBOARD_TYPES = new Set(['pen', 'highlighter', 'arrow', 'rect', 'text', 'sticky']);
const ALLOWED_ANNOTATION_COLORS = new Set([
  '#ef4444',
  '#f59e0b',
  '#10b981',
  '#3b82f6',
  '#ffffff',
  '#111827',
  '#2563eb',
  '#7c3aed',
  '#fef08a',
  '#bbf7d0',
  '#bfdbfe',
  '#fbcfe8',
  '#fed7aa',
]);
const ALLOWED_FILE_MIMES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const MAX_MESSAGE_LENGTH = 1000;
const MAX_CAPTION_LENGTH = 400;
const MAX_NAME_LENGTH = 48;
const MAX_TITLE_LENGTH = 80;
const MAX_WS_PAYLOAD_BYTES = 128 * 1024;
const RATE_LIMIT_WINDOW_MS = 5000;
const RATE_LIMIT_MAX_EVENTS = 160;
const PASSCODE_MIN_LENGTH = 4;
const PASSCODE_MAX_LENGTH = 16;
const PASSCODE_FAIL_WINDOW_MS = 60 * 1000;
const PASSCODE_MAX_FAILS = 8;

const ALLOWED_QUALITIES = new Set(['1080p', '720p', '480p']);
const ALLOWED_REACTIONS = new Set([
  'thumbs-up',
  'clap',
  'heart',
  'celebrate',
  'smile',
  'question',
]);
const AVATAR_PALETTE = [
  '#1d4ed8',
  '#0f766e',
  '#b45309',
  '#4338ca',
  '#be123c',
  '#0369a1',
  '#4d7c0f',
  '#6d28d9',
];

type ParticipantRole = 'host' | 'cohost' | 'speaker' | 'viewer';

interface ParticipantRecord {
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
  handRaisedAt: number | null;
  quality: '1080p' | '720p' | '480p';
  joinedAt: number;
  breakoutRoomId: string | null;
  isSimulated?: boolean;
}

interface WaitingPeerRecord {
  ws: WebSocket;
  meta: SocketMeta;
  id: string;
  name: string;
  avatarColor: string;
  avatarUrl?: string;
  requestedAt: number;
  joinParams: {
    audioEnabled: boolean;
    videoEnabled: boolean;
    screenSharing: boolean;
    handRaised: boolean;
    quality: '1080p' | '720p' | '480p';
    clientToken: string;
  };
}

interface ChatFileAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  url: string;
  isImage: boolean;
}

interface StoredFileRecord {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  buffer: Buffer;
  createdAt: number;
}

interface ChatRecord {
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

interface PollOptionRecord {
  id: string;
  text: string;
}

interface PollRecord {
  id: string;
  roomId: string;
  question: string;
  options: PollOptionRecord[];
  allowMultiple: boolean;
  isClosed: boolean;
  createdById: string;
  createdByName: string;
  createdAt: number;
  votes: Map<string, Set<string>>;
}

interface AnnotationStrokeRecord {
  id: string;
  senderId: string;
  senderName: string;
  tool: 'pen' | 'highlighter' | 'arrow' | 'rect';
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
  timestamp: number;
}

interface WhiteboardItemRecord {
  id: string;
  senderId: string;
  senderName: string;
  type: 'pen' | 'highlighter' | 'arrow' | 'rect' | 'text' | 'sticky';
  color: string;
  width: number;
  points?: Array<{ x: number; y: number }>;
  x?: number;
  y?: number;
  text?: string;
  timestamp: number;
}

interface BreakoutRoomInfo {
  id: string;
  name: string;
}

interface BreakoutBroadcast {
  text: string;
  senderName: string;
  timestamp: number;
}

interface BreakoutStateRecord {
  active: boolean;
  rooms: BreakoutRoomInfo[];
  assignments: Record<string, string>;
  endsAt: number | null;
  broadcastMessage: BreakoutBroadcast | null;
}

interface WatchTogetherStateRecord {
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

interface RoomPermissionsRecord {
  allowMic: boolean;
  allowCamera: boolean;
  allowAnnotation: boolean;
  allowChat: boolean;
}

interface RecordingStateRecord {
  active: boolean;
  startedById: string | null;
  startedByName: string;
  startedAt: number | null;
}

interface RoomRecord {
  id: string;
  title: string;
  hostId: string | null;
  hostTokenSalt: string | null;
  hostTokenHash: string | null;
  hostClientToken: string | null;
  hostGraceTimer: NodeJS.Timeout | null;
  coHostIds: Set<string>;
  coHostClientTokens: Set<string>;
  startedAt: number;
  passcodeSalt: string | null;
  passcodeHash: string | null;
  isLocked: boolean;
  waitingRoomEnabled: boolean;
  permissions: RoomPermissionsRecord;
  recordingState: RecordingStateRecord;
  waitingPeers: Map<string, WaitingPeerRecord>;
  spotlightPeerId: string | null;
  peers: Map<string, { ws: WebSocket; state: ParticipantRecord; clientToken: string }>;
  simulatedPeers: Map<string, ParticipantRecord>;
  peakMembers: number;
  attendeeNames: Set<string>;
  hadDemoMembers: boolean;
  messages: ChatRecord[];
  seenMessageIds: Set<string>;
  polls: PollRecord[];
  annotations: AnnotationStrokeRecord[];
  whiteboardOpen: boolean;
  whiteboardItems: WhiteboardItemRecord[];
  breakoutState: BreakoutStateRecord;
  breakoutTimer: NodeJS.Timeout | null;
  watchState: WatchTogetherStateRecord;
  files: Map<string, StoredFileRecord>;
}

interface AdminBanRecord {
  targetId: string;
  label: string;
  reason: string;
  bannedBy: string;
  bannedAt: number;
}

interface AdminPastMeetingRecord {
  roomId: string;
  title: string;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  peakMembers: number;
  attendeeNames: string[];
  hadDemoMembers: boolean;
}

interface SocketMeta {
  id: string;
  roomId: string | null;
  waitingRoomId: string | null;
  clientKey: string;
  rateTimestamps: number[];
  isAlive: boolean;
}

interface AdminRegisteredUserRecord {
  uid: string;
  email: string;
  name: string;
  emailVerified: boolean;
  firstSeenAt: number;
  lastSeenAt: number;
}

interface AdminScheduledMeetingRecord {
  roomId: string;
  title: string;
  scheduledFor: string;
  hostUid: string;
  hostName: string;
  hostEmail: string;
  hasPasscode: boolean;
  createdAt: number;
}

const ADMIN_STORE_DIR = path.resolve(process.cwd(), 'data');
const ADMIN_STORE_FILE = path.resolve(ADMIN_STORE_DIR, 'admin-state.json');
const MAX_PAST_MEETINGS = 200;
const MAX_SEEN_ATTENDEES = 5000;
const MAX_REGISTERED_USERS = 2000;
const MAX_SCHEDULED_TRACKED = 500;
const MAX_DEMO_BATCH = 100;

let totalMeetingsHeld = 0;
const seenAttendeeIds = new Set<string>();
const pastMeetings: AdminPastMeetingRecord[] = [];
const bannedEntries = new Map<string, AdminBanRecord>();
const registeredUsers = new Map<string, AdminRegisteredUserRecord>();
const scheduledMeetingsStore = new Map<string, AdminScheduledMeetingRecord>();
let adminSaveTimer: NodeJS.Timeout | null = null;

function loadAdminState(): void {
  try {
    if (!fs.existsSync(ADMIN_STORE_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(ADMIN_STORE_FILE, 'utf8')) as {
      totalMeetingsHeld?: unknown;
      seenAttendeeIds?: unknown;
      pastMeetings?: unknown;
      bans?: unknown;
      registeredUsers?: unknown;
      scheduledMeetings?: unknown;
    };
    if (typeof raw.totalMeetingsHeld === 'number' && Number.isFinite(raw.totalMeetingsHeld)) {
      totalMeetingsHeld = Math.max(0, Math.floor(raw.totalMeetingsHeld));
    }
    if (Array.isArray(raw.seenAttendeeIds)) {
      for (const id of raw.seenAttendeeIds) {
        if (typeof id === 'string' && id.trim()) seenAttendeeIds.add(id.trim());
      }
    }
    if (Array.isArray(raw.pastMeetings)) {
      for (const entry of raw.pastMeetings.slice(0, MAX_PAST_MEETINGS)) {
        if (entry && typeof entry === 'object' && typeof (entry as { roomId?: unknown }).roomId === 'string') {
          pastMeetings.push(entry as AdminPastMeetingRecord);
        }
      }
    }
    if (Array.isArray(raw.bans)) {
      for (const ban of raw.bans) {
        if (ban && typeof ban === 'object' && typeof (ban as { targetId?: unknown }).targetId === 'string') {
          const b = ban as AdminBanRecord;
          bannedEntries.set(b.targetId.toLowerCase(), b);
        }
      }
    }
    if (Array.isArray(raw.registeredUsers)) {
      for (const u of raw.registeredUsers.slice(0, MAX_REGISTERED_USERS)) {
        if (u && typeof u === 'object' && typeof (u as { uid?: unknown }).uid === 'string') {
          const rec = u as AdminRegisteredUserRecord;
          registeredUsers.set(rec.uid, rec);
        }
      }
    }
    if (Array.isArray(raw.scheduledMeetings)) {
      for (const m of raw.scheduledMeetings.slice(0, MAX_SCHEDULED_TRACKED)) {
        if (m && typeof m === 'object' && typeof (m as { roomId?: unknown }).roomId === 'string') {
          const rec = m as AdminScheduledMeetingRecord;
          scheduledMeetingsStore.set(rec.roomId, rec);
        }
      }
    }
  } catch {
    // Start fresh if store file cannot be parsed
  }
}

function scheduleSaveAdminState(): void {
  if (adminSaveTimer) return;
  adminSaveTimer = setTimeout(() => {
    adminSaveTimer = null;
    try {
      if (!ADMIN_STORE_FILE.startsWith(ADMIN_STORE_DIR + path.sep)) return;
      fs.mkdirSync(ADMIN_STORE_DIR, { recursive: true });
      const payload = {
        totalMeetingsHeld,
        seenAttendeeIds: Array.from(seenAttendeeIds).slice(-MAX_SEEN_ATTENDEES),
        pastMeetings: pastMeetings.slice(0, MAX_PAST_MEETINGS),
        bans: Array.from(bannedEntries.values()),
        registeredUsers: Array.from(registeredUsers.values())
          .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
          .slice(0, MAX_REGISTERED_USERS),
        scheduledMeetings: Array.from(scheduledMeetingsStore.values())
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, MAX_SCHEDULED_TRACKED),
      };
      fs.writeFileSync(ADMIN_STORE_FILE, JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      // Ignore write failures in read-only environments
    }
  }, 600);
  adminSaveTimer.unref();
}

function recordRegisteredUser(user: {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}): void {
  if (!user.uid) return;
  const now = Date.now();
  const existing = registeredUsers.get(user.uid);
  const cleanEmail = (user.email || existing?.email || '').trim().toLowerCase();
  const fallbackName = cleanEmail ? cleanEmail.split('@')[0] : 'Relay User';
  const cleanName = sanitizeText(user.name, MAX_NAME_LENGTH) || existing?.name || fallbackName;
  registeredUsers.set(user.uid, {
    uid: user.uid,
    email: cleanEmail,
    name: cleanName,
    emailVerified: user.emailVerified || Boolean(existing?.emailVerified),
    firstSeenAt: existing?.firstSeenAt ?? now,
    lastSeenAt: now,
  });
  scheduleSaveAdminState();
}

loadAdminState();

function archiveRoomMeeting(room: RoomRecord): void {
  if (room.attendeeNames.size === 0 && room.peakMembers === 0) return;
  const endedAt = Date.now();
  const durationSec = Math.max(0, Math.floor((endedAt - room.startedAt) / 1000));
  pastMeetings.unshift({
    roomId: room.id,
    title: room.title,
    startedAt: room.startedAt,
    endedAt,
    durationSec,
    peakMembers: room.peakMembers,
    attendeeNames: Array.from(room.attendeeNames).slice(0, 100),
    hadDemoMembers: room.hadDemoMembers,
  });
  if (pastMeetings.length > MAX_PAST_MEETINGS) {
    pastMeetings.length = MAX_PAST_MEETINGS;
  }
  scheduleSaveAdminState();
}

function isBannedIdentifier(value: string): AdminBanRecord | null {
  const key = value.trim().toLowerCase();
  if (!key) return null;
  return bannedEntries.get(key) ?? null;
}

const rooms = new Map<string, RoomRecord>();
const socketMeta = new WeakMap<WebSocket, SocketMeta>();
const passcodeFailures = new Map<string, number[]>();

function sanitizeText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function sanitizeMultilineText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .trim()
    .slice(0, maxLength);
}

function sanitizeFilenameForHeader(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'file';
}

function normalizeRoomId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (cleaned.length < 3 || cleaned.length > 48) return null;
  return cleaned;
}

function normalizePasscode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!cleaned) return '';
  if (cleaned.length < PASSCODE_MIN_LENGTH || cleaned.length > PASSCODE_MAX_LENGTH) return null;
  return cleaned;
}

function hashSecret(secret: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(secret, salt, 64).toString('hex');
  return { salt, hash };
}

function verifySecret(secret: string, salt: string, expectedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(secret, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function isPasscodeLocked(key: string): boolean {
  const list = passcodeFailures.get(key);
  if (!list) return false;
  const cutoff = Date.now() - PASSCODE_FAIL_WINDOW_MS;
  const recent = list.filter((ts) => ts >= cutoff);
  if (recent.length === 0) {
    passcodeFailures.delete(key);
    return false;
  }
  passcodeFailures.set(key, recent);
  return recent.length >= PASSCODE_MAX_FAILS;
}

function recordPasscodeFailure(key: string): void {
  const now = Date.now();
  const cutoff = now - PASSCODE_FAIL_WINDOW_MS;
  const recent = (passcodeFailures.get(key) ?? []).filter((ts) => ts >= cutoff);
  recent.push(now);
  passcodeFailures.set(key, recent);
}

function clearPasscodeFailures(key: string): void {
  passcodeFailures.delete(key);
}

function generateRoomId(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(9);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 3).join('')}-${chars.slice(3, 6).join('')}-${chars.slice(6, 9).join('')}`;
}

function pickAvatarColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\/src\/assets\/images\/avatar_[a-z0-9_]+\.jpg$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.length <= 85_000 && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.length <= 500 && trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:') return parsed.toString();
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function extractYouTubeId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const match = parsed.pathname.match(/^\/(?:embed|shorts|live)\/([a-zA-Z0-9_-]{11})/);
      if (match) return match[1];
    }
    return null;
  } catch {
    return null;
  }
}

function isSafeHttpsVideoUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function createEmptyBreakoutState(): BreakoutStateRecord {
  return {
    active: false,
    rooms: [],
    assignments: {},
    endsAt: null,
    broadcastMessage: null,
  };
}

function createEmptyWatchState(): WatchTogetherStateRecord {
  return {
    active: false,
    kind: 'youtube',
    url: '',
    isPlaying: false,
    currentTime: 0,
    updatedAt: Date.now(),
    updatedByName: '',
  };
}

function createRoomRecord(
  roomId: string,
  title: string,
  passcodeHashObj: { salt: string; hash: string } | null,
  hostTokenHashObj: { salt: string; hash: string } | null
): RoomRecord {
  return {
    id: roomId,
    title,
    hostId: null,
    hostTokenSalt: hostTokenHashObj ? hostTokenHashObj.salt : null,
    hostTokenHash: hostTokenHashObj ? hostTokenHashObj.hash : null,
    hostClientToken: null,
    hostGraceTimer: null,
    coHostIds: new Set(),
    coHostClientTokens: new Set(),
    startedAt: Date.now(),
    passcodeSalt: passcodeHashObj ? passcodeHashObj.salt : null,
    passcodeHash: passcodeHashObj ? passcodeHashObj.hash : null,
    isLocked: false,
    waitingRoomEnabled: false,
    permissions: {
      allowMic: true,
      allowCamera: true,
      allowAnnotation: true,
      allowChat: true,
    },
    recordingState: {
      active: false,
      startedById: null,
      startedByName: '',
      startedAt: null,
    },
    waitingPeers: new Map(),
    spotlightPeerId: null,
    peers: new Map(),
    simulatedPeers: new Map(),
    peakMembers: 0,
    attendeeNames: new Set(),
    hadDemoMembers: false,
    messages: [],
    seenMessageIds: new Set(),
    polls: [],
    annotations: [],
    whiteboardOpen: false,
    whiteboardItems: [],
    breakoutState: createEmptyBreakoutState(),
    breakoutTimer: null,
    watchState: createEmptyWatchState(),
    files: new Map(),
  };
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(
  room: RoomRecord,
  payload: Record<string, unknown>,
  excludeId?: string
): void {
  const serialized = JSON.stringify(payload);
  for (const [peerId, peer] of room.peers.entries()) {
    if (excludeId && peerId === excludeId) continue;
    if (peer.ws.readyState === WebSocket.OPEN) {
      peer.ws.send(serialized);
    }
  }
}

function isPrimaryHost(room: RoomRecord, peerId: string): boolean {
  const peer = room.peers.get(peerId);
  return Boolean(peer && room.hostId === peerId && peer.state.role === 'host');
}

function isHostOrCoHost(room: RoomRecord, peerId: string): boolean {
  return isPrimaryHost(room, peerId) || room.coHostIds.has(peerId);
}

function notifyModeratorsWaitingList(room: RoomRecord): void {
  const list = Array.from(room.waitingPeers.values(), (wp) => ({
    id: wp.id,
    name: wp.name,
    avatarColor: wp.avatarColor,
    ...(wp.avatarUrl ? { avatarUrl: wp.avatarUrl } : {}),
    requestedAt: wp.requestedAt,
  }));
  const payload = {
    type: 'waiting:list',
    roomId: room.id,
    waitingList: list,
  };
  for (const [peerId, peer] of room.peers.entries()) {
    if (isHostOrCoHost(room, peerId)) {
      safeSend(peer.ws, payload);
    }
  }
}

function checkRateLimit(meta: SocketMeta): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  while (meta.rateTimestamps.length > 0 && meta.rateTimestamps[0] < cutoff) {
    meta.rateTimestamps.shift();
  }
  if (meta.rateTimestamps.length >= RATE_LIMIT_MAX_EVENTS) {
    return false;
  }
  meta.rateTimestamps.push(now);
  return true;
}

function serializePoll(poll: PollRecord): Record<string, unknown> {
  const counts = new Map<string, number>();
  for (const option of poll.options) {
    counts.set(option.id, 0);
  }
  for (const selected of poll.votes.values()) {
    for (const optionId of selected) {
      counts.set(optionId, (counts.get(optionId) ?? 0) + 1);
    }
  }
  return {
    id: poll.id,
    roomId: poll.roomId,
    question: poll.question,
    options: poll.options.map((opt) => ({
      id: opt.id,
      text: opt.text,
      voteCount: counts.get(opt.id) ?? 0,
    })),
    allowMultiple: poll.allowMultiple,
    isClosed: poll.isClosed,
    createdById: poll.createdById,
    createdByName: poll.createdByName,
    createdAt: poll.createdAt,
    totalVoters: poll.votes.size,
  };
}

function countStageSpeakers(room: RoomRecord): number {
  let count = 0;
  for (const peer of room.peers.values()) {
    if (peer.state.onStage) count += 1;
  }
  return count;
}

function countActiveScreenSharers(room: RoomRecord): number {
  let count = 0;
  for (const peer of room.peers.values()) {
    if (peer.state.screenSharing) count += 1;
  }
  return count;
}

function clampUnit(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(1, value));
}

function closeBreakoutRoomsForRoom(room: RoomRecord): void {
  if (room.breakoutTimer) {
    clearTimeout(room.breakoutTimer);
    room.breakoutTimer = null;
  }
  room.breakoutState = createEmptyBreakoutState();
  for (const peer of room.peers.values()) {
    if (peer.state.breakoutRoomId !== null) {
      peer.state.breakoutRoomId = null;
      broadcastToRoom(room, {
        type: 'peer:updated',
        roomId: room.id,
        participant: peer.state,
      });
    }
  }
  broadcastToRoom(room, {
    type: 'breakout:state',
    roomId: room.id,
    breakoutState: room.breakoutState,
  });
}

function completePeerJoin(
  room: RoomRecord,
  ws: WebSocket,
  meta: SocketMeta,
  params: {
    name: string;
    avatarColor: string;
    avatarUrl?: string;
    role: ParticipantRole;
    audioEnabled: boolean;
    videoEnabled: boolean;
    screenSharing: boolean;
    handRaised: boolean;
    quality: '1080p' | '720p' | '480p';
    clientToken: string;
  }
): void {
  const isHostOrCo = params.role === 'host' || params.role === 'cohost';
  const canAutoJoinStage = isHostOrCo || countStageSpeakers(room) < MAX_STAGE_SPEAKERS;
  const finalRole: ParticipantRole =
    params.role === 'host'
      ? 'host'
      : params.role === 'cohost'
        ? 'cohost'
        : canAutoJoinStage
          ? 'speaker'
          : 'viewer';

  if (finalRole === 'host') {
    if (room.hostGraceTimer) {
      clearTimeout(room.hostGraceTimer);
      room.hostGraceTimer = null;
    }
    room.hostId = meta.id;
    if (params.clientToken) room.hostClientToken = params.clientToken;
  } else if (finalRole === 'cohost') {
    room.coHostIds.add(meta.id);
    if (params.clientToken) room.coHostClientTokens.add(params.clientToken);
  }

  const allowMicOnJoin = isHostOrCo || room.permissions.allowMic;
  const allowCamOnJoin = isHostOrCo || room.permissions.allowCamera;

  const participant: ParticipantRecord = {
    id: meta.id,
    name: params.name,
    avatarColor: params.avatarColor,
    ...(params.avatarUrl ? { avatarUrl: params.avatarUrl } : {}),
    role: finalRole,
    onStage: canAutoJoinStage,
    audioEnabled: canAutoJoinStage && allowMicOnJoin ? params.audioEnabled : false,
    videoEnabled: canAutoJoinStage && allowCamOnJoin ? params.videoEnabled : false,
    screenSharing: canAutoJoinStage ? params.screenSharing : false,
    handRaised: params.handRaised,
    handRaisedAt: params.handRaised ? Date.now() : null,
    quality: params.quality,
    joinedAt: Date.now(),
    breakoutRoomId: null,
  };

  meta.waitingRoomId = null;
  meta.roomId = room.id;
  room.peers.set(meta.id, { ws, state: participant, clientToken: params.clientToken });

  // Track server-side attendance analytics
  room.attendeeNames.add(participant.name);
  const currentTotal = room.peers.size + room.simulatedPeers.size;
  if (currentTotal > room.peakMembers) room.peakMembers = currentTotal;
  if (params.clientToken && !seenAttendeeIds.has(params.clientToken)) {
    seenAttendeeIds.add(params.clientToken);
    if (seenAttendeeIds.size > MAX_SEEN_ATTENDEES) {
      const oldest = seenAttendeeIds.values().next().value;
      if (oldest) seenAttendeeIds.delete(oldest);
    }
    scheduleSaveAdminState();
  }

  const waitingList = isHostOrCo
    ? Array.from(room.waitingPeers.values(), (wp) => ({
        id: wp.id,
        name: wp.name,
        avatarColor: wp.avatarColor,
        requestedAt: wp.requestedAt,
      }))
    : undefined;

  const allParticipants: ParticipantRecord[] = [
    ...Array.from(room.peers.values(), (p) => p.state),
    ...Array.from(room.simulatedPeers.values()),
  ];

  safeSend(ws, {
    type: 'room:state',
    selfId: meta.id,
    roomId: room.id,
    title: room.title,
    hostId: room.hostId ?? undefined,
    coHostIds: Array.from(room.coHostIds),
    startedAt: room.startedAt,
    requiresPasscode: Boolean(room.passcodeHash),
    isLocked: room.isLocked,
    waitingRoomEnabled: room.waitingRoomEnabled,
    permissions: room.permissions,
    recordingState: room.recordingState,
    waitingList,
    spotlightPeerId: room.spotlightPeerId,
    participants: allParticipants,
    messages: room.messages,
    polls: room.polls.map(serializePoll),
    annotations: room.annotations,
    whiteboardOpen: room.whiteboardOpen,
    whiteboardItems: room.whiteboardItems,
    breakoutState: room.breakoutState,
    watchState: room.watchState,
  });

  broadcastToRoom(
    room,
    {
      type: 'peer:joined',
      roomId: room.id,
      participant,
    },
    meta.id
  );
}

function cleanupRoomTimers(room: RoomRecord): void {
  if (room.hostGraceTimer) {
    clearTimeout(room.hostGraceTimer);
    room.hostGraceTimer = null;
  }
  if (room.breakoutTimer) {
    clearTimeout(room.breakoutTimer);
    room.breakoutTimer = null;
  }
}

function leaveCurrentRoom(ws: WebSocket, meta: SocketMeta): void {
  // Remove from waiting room if waiting
  if (meta.waitingRoomId) {
    const waitingRoom = rooms.get(meta.waitingRoomId);
    meta.waitingRoomId = null;
    if (waitingRoom && waitingRoom.waitingPeers.delete(meta.id)) {
      notifyModeratorsWaitingList(waitingRoom);
    }
  }

  if (!meta.roomId) return;
  const room = rooms.get(meta.roomId);
  meta.roomId = null;
  if (!room) return;

  const leavingPeer = room.peers.get(meta.id);
  room.coHostIds.delete(meta.id);
  if (room.peers.delete(meta.id)) {
    broadcastToRoom(room, {
      type: 'peer:left',
      peerId: meta.id,
      roomId: room.id,
    });

    if (room.breakoutState.active && room.breakoutState.assignments[meta.id]) {
      delete room.breakoutState.assignments[meta.id];
      broadcastToRoom(room, {
        type: 'breakout:state',
        roomId: room.id,
        breakoutState: room.breakoutState,
      });
    }

    if (
      leavingPeer?.state.screenSharing &&
      countActiveScreenSharers(room) === 0 &&
      room.annotations.length > 0
    ) {
      room.annotations = [];
      broadcastToRoom(room, {
        type: 'annotation:cleared',
        roomId: room.id,
      });
    }

    if (room.spotlightPeerId === meta.id) {
      room.spotlightPeerId = null;
      broadcastToRoom(room, {
        type: 'room:spotlight',
        roomId: room.id,
        spotlightPeerId: null,
      });
    }

    if (room.recordingState.active && room.recordingState.startedById === meta.id) {
      room.recordingState = {
        active: false,
        startedById: null,
        startedByName: '',
        startedAt: null,
      };
      broadcastToRoom(room, {
        type: 'recording:state',
        roomId: room.id,
        recordingState: room.recordingState,
      });
    }

    // IMPORTANT FIX: Do NOT immediately hand host power to a random guest on a brief host disconnect.
    // Keep a grace period so the real host retains Host on refresh/reconnect.
    if (room.hostId === meta.id) {
      room.hostId = null;
      if (room.hostGraceTimer) {
        clearTimeout(room.hostGraceTimer);
        room.hostGraceTimer = null;
      }
      if (room.peers.size > 0) {
        room.hostGraceTimer = setTimeout(() => {
          const current = rooms.get(room.id);
          if (!current || current.hostId || current.peers.size === 0) return;
          current.hostGraceTimer = null;
          // Prefer promoting an existing Co-Host first; otherwise longest-standing peer
          const coHostPeer = Array.from(current.peers.values()).find((p) =>
            current.coHostIds.has(p.state.id)
          );
          const nextHost = coHostPeer ?? current.peers.values().next().value;
          if (nextHost) {
            current.hostId = nextHost.state.id;
            current.hostClientToken = nextHost.clientToken || null;
            current.coHostIds.delete(nextHost.state.id);
            nextHost.state.role = 'host';
            if (!nextHost.state.onStage && countStageSpeakers(current) < MAX_STAGE_SPEAKERS) {
              nextHost.state.onStage = true;
            }
            broadcastToRoom(current, {
              type: 'peer:updated',
              roomId: current.id,
              participant: nextHost.state,
            });
            broadcastToRoom(current, {
              type: 'room:hostChanged',
              roomId: current.id,
              hostId: nextHost.state.id,
              reason: `${nextHost.state.name} is now the host.`,
            });
          }
        }, HOST_GRACE_PERIOD_MS);
        room.hostGraceTimer.unref();
      }
    }
  }

  // Clean up empty room after 30 minutes
  if (room.peers.size === 0 && room.waitingPeers.size === 0) {
    setTimeout(() => {
      const current = rooms.get(room.id);
      if (current && current.peers.size === 0 && current.waitingPeers.size === 0) {
        archiveRoomMeeting(current);
        cleanupRoomTimers(current);
        current.simulatedPeers.clear();
        current.files.clear();
        rooms.delete(room.id);
      }
    }, 30 * 60 * 1000).unref();
  }
}

function isValidSessionDescription(sdp: unknown): sdp is { type: string; sdp?: string } {
  if (!sdp || typeof sdp !== 'object') return false;
  const record = sdp as Record<string, unknown>;
  return (
    (record.type === 'offer' ||
      record.type === 'answer' ||
      record.type === 'pranswer' ||
      record.type === 'rollback') &&
    (record.sdp === undefined || typeof record.sdp === 'string')
  );
}

function isValidIceCandidate(candidate: unknown): boolean {
  if (!candidate || typeof candidate !== 'object') return false;
  const record = candidate as Record<string, unknown>;
  return (
    (record.candidate === undefined || typeof record.candidate === 'string') &&
    (record.sdpMid === undefined || record.sdpMid === null || typeof record.sdpMid === 'string') &&
    (record.sdpMLineIndex === undefined ||
      record.sdpMLineIndex === null ||
      typeof record.sdpMLineIndex === 'number')
  );
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  const defaultJsonParser = express.json({ limit: '16kb' });
  app.use((req, res, next) => {
    if (
      req.path.startsWith('/api/ai/') ||
      req.path === '/api/recaps' ||
      req.path === '/api/recaps/recording' ||
      /^\/api\/rooms\/[^/]+\/files$/.test(req.path)
    ) {
      next();
      return;
    }
    defaultJsonParser(req, res, next);
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/robots.txt', (req, res) => {
    const baseUrl = (process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api/\nSitemap: ${baseUrl}/sitemap.xml\n`
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = (process.env.APP_URL?.trim() || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const today = new Date().toISOString().slice(0, 10);
    const safeUrl = baseUrl.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    res.type('application/xml').send(
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        `  <url>\n` +
        `    <loc>${safeUrl}/</loc>\n` +
        `    <lastmod>${today}</lastmod>\n` +
        `    <changefreq>weekly</changefreq>\n` +
        `    <priority>1.0</priority>\n` +
        `  </url>\n` +
        `</urlset>\n`
    );
  });

  app.post('/api/rooms', async (req, res) => {
    const requestedId = req.body?.roomId ? normalizeRoomId(req.body.roomId) : null;
    const roomId = requestedId ?? generateRoomId();
    const title = sanitizeText(req.body?.title, MAX_TITLE_LENGTH) || 'HD Meeting';
    const rawPasscode = req.body?.passcode;
    const parsedPasscode =
      rawPasscode === undefined || rawPasscode === null ? '' : normalizePasscode(rawPasscode);

    if (parsedPasscode === null) {
      res.status(400).json({
        error: `Passcode must be between ${PASSCODE_MIN_LENGTH} and ${PASSCODE_MAX_LENGTH} characters.`,
      });
      return;
    }

    const bearer = extractBearerToken(req);
    const verifiedUser = bearer ? await verifyFirebaseIdToken(bearer) : null;
    if (verifiedUser) {
      recordRegisteredUser(verifiedUser);
    }

    let issuedHostToken: string | undefined;
    if (!rooms.has(roomId)) {
      const hashed = parsedPasscode ? hashSecret(parsedPasscode) : null;
      issuedHostToken = crypto.randomBytes(24).toString('hex');
      const hostHashed = hashSecret(issuedHostToken);
      const room = createRoomRecord(roomId, title, hashed, hostHashed);
      if (typeof req.body?.waitingRoomEnabled === 'boolean') {
        room.waitingRoomEnabled = req.body.waitingRoomEnabled;
      }
      rooms.set(roomId, room);
      totalMeetingsHeld += 1;
      scheduleSaveAdminState();
    } else if (req.body?.title) {
      const existing = rooms.get(roomId);
      if (existing && existing.peers.size === 0 && !existing.passcodeHash) {
        existing.title = title;
      }
    }

    const room = rooms.get(roomId)!;

    if (req.body?.isScheduled === true && typeof req.body?.scheduledFor === 'string') {
      const cleanScheduledFor = req.body.scheduledFor.trim().slice(0, 64);
      if (cleanScheduledFor) {
        scheduledMeetingsStore.set(room.id, {
          roomId: room.id,
          title: room.title,
          scheduledFor: cleanScheduledFor,
          hostUid: verifiedUser?.uid || '',
          hostName:
            sanitizeText(verifiedUser?.name, MAX_NAME_LENGTH) ||
            (verifiedUser?.email ? verifiedUser.email.split('@')[0] : 'Host'),
          hostEmail: verifiedUser?.email || '',
          hasPasscode: Boolean(room.passcodeHash),
          createdAt: Date.now(),
        });
        scheduleSaveAdminState();
      }
    }

    res.status(201).json({
      roomId: room.id,
      title: room.title,
      participantCount: room.peers.size + room.simulatedPeers.size,
      startedAt: room.startedAt,
      exists: true,
      requiresPasscode: Boolean(room.passcodeHash),
      isLocked: room.isLocked,
      waitingRoomEnabled: room.waitingRoomEnabled,
      ...(issuedHostToken ? { hostToken: issuedHostToken } : {}),
    });
  });

  app.delete('/api/rooms/scheduled/:roomId', async (req, res) => {
    const token = extractBearerToken(req);
    const verified = token ? await verifyFirebaseIdToken(token) : null;
    if (!verified) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const roomId = normalizeRoomId(req.params.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room ID.' });
      return;
    }
    const existing = scheduledMeetingsStore.get(roomId);
    if (!existing) {
      res.json({ ok: true, removed: false });
      return;
    }
    const isAdminUser =
      verified.emailVerified &&
      Boolean(verified.email) &&
      getAllowedAdminEmails().has(verified.email);
    if (existing.hostUid && existing.hostUid !== verified.uid && !isAdminUser) {
      res.status(403).json({ error: 'Not authorized to remove this scheduled meeting.' });
      return;
    }
    scheduledMeetingsStore.delete(roomId);
    scheduleSaveAdminState();
    res.json({ ok: true, removed: true });
  });

  // ─── Protected Admin Panel Endpoints ───
  app.get('/api/admin/me', async (req, res) => {
    const token = extractBearerToken(req);
    if (!token) {
      res.json({ isAdmin: false, email: null });
      return;
    }
    const verified = await verifyFirebaseIdToken(token);
    if (!verified) {
      res.json({ isAdmin: false, email: null });
      return;
    }
    // Track every verified signed-in user in real server stats
    recordRegisteredUser(verified);
    if (!verified.emailVerified || !verified.email) {
      res.json({ isAdmin: false, email: verified.email || null });
      return;
    }
    const isAdmin = getAllowedAdminEmails().has(verified.email);
    res.json({ isAdmin, email: verified.email });
  });

  app.get('/api/admin/overview', async (req, res) => {
    const auth = await verifyAdminRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    let liveMembersCount = 0;
    let liveRealMembersCount = 0;
    let liveDemoMembersCount = 0;

    const liveRooms = Array.from(rooms.values())
      .filter((r) => r.peers.size > 0 || r.simulatedPeers.size > 0 || r.waitingPeers.size > 0)
      .map((room) => {
        const realMembers = Array.from(room.peers.values(), (p) => ({
          id: p.state.id,
          name: p.state.name,
          role: p.state.role,
          onStage: p.state.onStage,
          audioEnabled: p.state.audioEnabled,
          videoEnabled: p.state.videoEnabled,
          handRaised: p.state.handRaised,
          joinedAt: p.state.joinedAt,
          clientToken: p.clientToken || p.state.id,
          ...(p.state.avatarUrl ? { avatarUrl: p.state.avatarUrl } : {}),
          isSimulated: false,
        }));
        const demoMembers = Array.from(room.simulatedPeers.values(), (p) => ({
          id: p.id,
          name: p.name,
          role: p.role,
          onStage: p.onStage,
          audioEnabled: p.audioEnabled,
          videoEnabled: p.videoEnabled,
          handRaised: p.handRaised,
          joinedAt: p.joinedAt,
          clientToken: p.id,
          ...(p.avatarUrl ? { avatarUrl: p.avatarUrl } : {}),
          isSimulated: true,
        }));
        liveRealMembersCount += realMembers.length;
        liveDemoMembersCount += demoMembers.length;
        liveMembersCount += realMembers.length + demoMembers.length;
        return {
          roomId: room.id,
          title: room.title,
          startedAt: room.startedAt,
          isLocked: room.isLocked,
          waitingRoomEnabled: room.waitingRoomEnabled,
          waitingCount: room.waitingPeers.size,
          isRecording: room.recordingState.active,
          peakMembers: room.peakMembers,
          realMemberCount: realMembers.length,
          demoMemberCount: demoMembers.length,
          members: [...realMembers, ...demoMembers],
        };
      })
      .sort((a, b) => b.startedAt - a.startedAt);

    const sortedScheduled = Array.from(scheduledMeetingsStore.values()).sort((a, b) =>
      a.scheduledFor.localeCompare(b.scheduledFor)
    );
    const sortedUsers = Array.from(registeredUsers.values()).sort(
      (a, b) => b.lastSeenAt - a.lastSeenAt
    );

    res.json({
      totalMeetingsHeld: Math.max(totalMeetingsHeld, liveRooms.length + pastMeetings.length),
      liveMeetingsCount: liveRooms.length,
      liveMembersCount,
      liveRealMembersCount,
      liveDemoMembersCount,
      totalUniqueAttendees: seenAttendeeIds.size,
      registeredUsersCount: sortedUsers.length,
      scheduledMeetingsCount: sortedScheduled.length,
      bannedCount: bannedEntries.size,
      liveRooms,
      scheduledMeetings: sortedScheduled,
      registeredUsers: sortedUsers,
      pastMeetings: pastMeetings.slice(0, 100),
      bans: Array.from(bannedEntries.values()).sort((a, b) => b.bannedAt - a.bannedAt),
    });
  });

  app.get('/api/admin/rooms/:roomId', async (req, res) => {
    const auth = await verifyAdminRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const roomId = normalizeRoomId(req.params.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Enter a valid room ID (at least 3 characters).' });
      return;
    }
    const room = rooms.get(roomId);
    if (!room) {
      res.json({
        exists: false,
        roomId,
        title: '',
        startedAt: 0,
        isLocked: false,
        waitingRoomEnabled: false,
        waitingCount: 0,
        isRecording: false,
        peakMembers: 0,
        realMemberCount: 0,
        demoMemberCount: 0,
        members: [],
      });
      return;
    }
    const realMembers = Array.from(room.peers.values(), (p) => ({
      id: p.state.id,
      name: p.state.name,
      role: p.state.role,
      onStage: p.state.onStage,
      audioEnabled: p.state.audioEnabled,
      videoEnabled: p.state.videoEnabled,
      handRaised: p.state.handRaised,
      joinedAt: p.state.joinedAt,
      clientToken: p.clientToken || p.state.id,
      ...(p.state.avatarUrl ? { avatarUrl: p.state.avatarUrl } : {}),
      isSimulated: false,
    }));
    const demoMembers = Array.from(room.simulatedPeers.values(), (p) => ({
      id: p.id,
      name: p.name,
      role: p.role,
      onStage: p.onStage,
      audioEnabled: p.audioEnabled,
      videoEnabled: p.videoEnabled,
      handRaised: p.handRaised,
      joinedAt: p.joinedAt,
      clientToken: p.id,
      ...(p.avatarUrl ? { avatarUrl: p.avatarUrl } : {}),
      isSimulated: true,
    }));
    res.json({
      exists: true,
      roomId: room.id,
      title: room.title,
      startedAt: room.startedAt,
      isLocked: room.isLocked,
      waitingRoomEnabled: room.waitingRoomEnabled,
      waitingCount: room.waitingPeers.size,
      isRecording: room.recordingState.active,
      peakMembers: room.peakMembers,
      realMemberCount: realMembers.length,
      demoMemberCount: demoMembers.length,
      members: [...realMembers, ...demoMembers],
    });
  });

  app.post('/api/admin/bans', async (req, res) => {
    const auth = await verifyAdminRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const targetId = sanitizeText(req.body?.targetId, 128);
    if (!targetId) {
      res.status(400).json({ error: 'Please provide a valid user or client ID to ban.' });
      return;
    }
    const label = sanitizeText(req.body?.label, 80) || targetId;
    const reason = sanitizeText(req.body?.reason, 200) || 'Banned by administrator';

    const record: AdminBanRecord = {
      targetId,
      label,
      reason,
      bannedBy: auth.user.email,
      bannedAt: Date.now(),
    };
    const key = targetId.toLowerCase();
    bannedEntries.set(key, record);
    scheduleSaveAdminState();

    // Immediately kick any matching active participant from live rooms
    let kickedCount = 0;
    for (const room of rooms.values()) {
      for (const peer of Array.from(room.peers.values())) {
        if (
          peer.clientToken.toLowerCase() === key ||
          peer.state.id.toLowerCase() === key
        ) {
          kickedCount += 1;
          safeSend(peer.ws, {
            type: 'room:kicked',
            roomId: room.id,
            reason: `You have been banned from Relay: ${reason}`,
          });
          const pMeta = socketMeta.get(peer.ws);
          if (pMeta) leaveCurrentRoom(peer.ws, pMeta);
          peer.ws.close();
        }
      }
      for (const waiting of Array.from(room.waitingPeers.values())) {
        if (
          waiting.joinParams.clientToken.toLowerCase() === key ||
          waiting.id.toLowerCase() === key
        ) {
          room.waitingPeers.delete(waiting.id);
          waiting.meta.waitingRoomId = null;
          safeSend(waiting.ws, {
            type: 'waiting:status',
            roomId: room.id,
            waitingStatus: 'denied',
            reason: `You have been banned from Relay: ${reason}`,
          });
          notifyModeratorsWaitingList(room);
        }
      }
    }

    res.status(201).json({ ban: record, kickedCount });
  });

  app.delete('/api/admin/bans/:targetId', async (req, res) => {
    const auth = await verifyAdminRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const targetId = sanitizeText(req.params.targetId, 128).toLowerCase();
    const existed = bannedEntries.delete(targetId);
    if (existed) scheduleSaveAdminState();
    res.json({ ok: true, removed: existed });
  });

  app.post('/api/admin/meetings/:roomId/end', async (req, res) => {
    const auth = await verifyAdminRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const roomId = normalizeRoomId(req.params.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room ID.' });
      return;
    }
    const room = rooms.get(roomId);
    if (!room) {
      res.status(404).json({ error: 'Meeting room not found.' });
      return;
    }
    for (const peer of Array.from(room.peers.values())) {
      safeSend(peer.ws, {
        type: 'room:ended',
        roomId: room.id,
        reason: 'This meeting was ended by an administrator.',
      });
      const pMeta = socketMeta.get(peer.ws);
      if (pMeta) pMeta.roomId = null;
    }
    for (const waiting of room.waitingPeers.values()) {
      safeSend(waiting.ws, {
        type: 'room:ended',
        roomId: room.id,
        reason: 'This meeting was ended by an administrator.',
      });
      waiting.meta.waitingRoomId = null;
    }
    archiveRoomMeeting(room);
    cleanupRoomTimers(room);
    room.peers.clear();
    room.simulatedPeers.clear();
    room.waitingPeers.clear();
    room.files.clear();
    room.annotations = [];
    room.whiteboardItems = [];
    room.spotlightPeerId = null;
    rooms.delete(room.id);
    res.json({ ok: true });
  });

  app.post('/api/admin/meetings/:roomId/test-members', async (req, res) => {
    const auth = await verifyAdminRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const rawRoomId = req.params.roomId === '__new__' ? generateRoomId() : req.params.roomId;
    const roomId = normalizeRoomId(rawRoomId);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room ID.' });
      return;
    }
    let room = rooms.get(roomId);
    if (!room) {
      const title = sanitizeText(req.body?.roomTitle, MAX_TITLE_LENGTH) || 'Demo Test Room';
      room = createRoomRecord(roomId, title, null, null);
      rooms.set(roomId, room);
      totalMeetingsHeld += 1;
      scheduleSaveAdminState();
    }

    const rawNames = Array.isArray(req.body?.names) ? req.body.names : [];
    const rawAvatars = Array.isArray(req.body?.avatars) ? req.body.avatars : [];
    const raiseSomeHands = Boolean(req.body?.raiseSomeHands);
    const putOnStage = req.body?.putOnStage !== false;
    const added: ParticipantRecord[] = [];

    for (let i = 0; i < Math.min(rawNames.length, MAX_DEMO_BATCH); i += 1) {
      if (room.peers.size + room.simulatedPeers.size >= MAX_ROOM_PARTICIPANTS) break;
      const cleanName = sanitizeText(rawNames[i], MAX_NAME_LENGTH);
      if (!cleanName) continue;
      const cleanAvatar = sanitizeAvatarUrl(rawAvatars[i]);
      const simId = `demo-${crypto.randomUUID().slice(0, 8)}`;
      const stageOccupied =
        countStageSpeakers(room) +
        Array.from(room.simulatedPeers.values()).filter((p) => p.onStage).length;
      const onStage = putOnStage && stageOccupied < MAX_STAGE_SPEAKERS;
      const shouldRaiseHand = raiseSomeHands && Math.random() < 0.35;
      const now = Date.now() + added.length;

      const simPeer: ParticipantRecord = {
        id: simId,
        name: cleanName,
        avatarColor: pickAvatarColor(cleanName),
        ...(cleanAvatar ? { avatarUrl: cleanAvatar } : {}),
        role: onStage ? 'speaker' : 'viewer',
        onStage,
        audioEnabled: false,
        videoEnabled: false,
        screenSharing: false,
        handRaised: shouldRaiseHand,
        handRaisedAt: shouldRaiseHand ? now : null,
        quality: '720p',
        joinedAt: now,
        breakoutRoomId: null,
        isSimulated: true,
      };
      room.simulatedPeers.set(simId, simPeer);
      room.hadDemoMembers = true;
      room.attendeeNames.add(`${cleanName} (Demo)`);
      const totalNow = room.peers.size + room.simulatedPeers.size;
      if (totalNow > room.peakMembers) room.peakMembers = totalNow;
      added.push(simPeer);

      broadcastToRoom(room, {
        type: 'peer:joined',
        roomId: room.id,
        participant: simPeer,
      });
    }

    res.status(201).json({ roomId: room.id, title: room.title, addedCount: added.length, added });
  });

  app.delete('/api/admin/meetings/:roomId/test-members', async (req, res) => {
    const auth = await verifyAdminRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const roomId = normalizeRoomId(req.params.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room ID.' });
      return;
    }
    const room = rooms.get(roomId);
    if (!room) {
      res.status(404).json({ error: 'Meeting room not found.' });
      return;
    }
    const ids = Array.from(room.simulatedPeers.keys());
    room.simulatedPeers.clear();
    for (const id of ids) {
      broadcastToRoom(room, {
        type: 'peer:left',
        peerId: id,
        roomId: room.id,
      });
    }
    res.json({ ok: true, removedCount: ids.length });
  });

  app.delete('/api/admin/test-members', async (req, res) => {
    const auth = await verifyAdminRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    let removedCount = 0;
    for (const room of rooms.values()) {
      const ids = Array.from(room.simulatedPeers.keys());
      if (ids.length === 0) continue;
      removedCount += ids.length;
      room.simulatedPeers.clear();
      for (const id of ids) {
        broadcastToRoom(room, {
          type: 'peer:left',
          peerId: id,
          roomId: room.id,
        });
      }
    }
    res.json({ ok: true, removedCount });
  });

  // ─── Cloud Recordings & Shareable Recap Links ───
  const recapJsonParser = express.json({ limit: '512kb' });

  app.post('/api/recaps/recording', async (req, res) => {
    const auth = await verifyUserRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    const baseMime = normalizeBaseMime(req.headers['content-type']);
    const ext = ALLOWED_RECORDING_TYPES[baseMime];
    if (!ext) {
      res.status(400).json({ error: 'Unsupported recording format. Use WebM, MP4, M4A, MP3, OGG, or WAV.' });
      return;
    }

    const contentLength = Number(req.headers['content-length'] || 0);
    if (contentLength > MAX_RECORDING_BYTES) {
      res.status(413).json({ error: 'Recording exceeds the 50 MB cloud storage limit.' });
      return;
    }

    const rawNameHeader = typeof req.headers['x-file-name'] === 'string' ? req.headers['x-file-name'] : '';
    const originalName = sanitizeText(decodeURIComponent(rawNameHeader || `recording.${ext}`), 100) || `recording.${ext}`;
    const rawDurationHeader = Number(req.headers['x-duration-sec'] || 0);
    const durationSec = Number.isFinite(rawDurationHeader) && rawDurationHeader > 0
      ? Math.min(86400, Math.round(rawDurationHeader))
      : 0;

    if (!fs.existsSync(RECORDINGS_DIR)) {
      fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
    }
    const recordingId = crypto.randomUUID();
    const filename = `${recordingId}.${ext}`;
    const destPath = resolveSafeRecordingPath(filename);
    if (!destPath) {
      res.status(500).json({ error: 'Could not allocate storage path.' });
      return;
    }

    let bytesWritten = 0;
    let aborted = false;
    const writeStream = fs.createWriteStream(destPath);

    const failAndCleanup = (status: number, message: string) => {
      if (aborted) return;
      aborted = true;
      writeStream.destroy();
      try {
        if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
      } catch {
        // Ignore cleanup failure
      }
      if (!res.headersSent) {
        res.status(status).json({ error: message });
      }
    };

    req.on('data', (chunk: Buffer) => {
      if (aborted) return;
      bytesWritten += chunk.length;
      if (bytesWritten > MAX_RECORDING_BYTES) {
        failAndCleanup(413, 'Recording exceeds the 50 MB cloud storage limit.');
        req.destroy();
        return;
      }
      if (!writeStream.write(chunk)) {
        req.pause();
        writeStream.once('drain', () => {
          if (!aborted) req.resume();
        });
      }
    });

    req.on('end', () => {
      if (aborted) return;
      writeStream.end(() => {
        if (bytesWritten === 0) {
          failAndCleanup(400, 'Recording file is empty.');
          return;
        }
        registerRecordingMeta({
          recordingId,
          filename,
          originalName,
          mimeType: baseMime,
          size: bytesWritten,
          durationSec,
          ownerUid: auth.user.uid,
          createdAt: Date.now(),
        });
        res.status(201).json({
          recordingId,
          originalName,
          mimeType: baseMime,
          size: bytesWritten,
          durationSec,
        });
      });
    });

    req.on('error', () => {
      failAndCleanup(400, 'Upload interrupted before finishing.');
    });
    writeStream.on('error', () => {
      failAndCleanup(500, 'Could not save recording to disk.');
    });
  });

  app.get('/api/recordings/:recordingId', (req, res) => {
    const recordingId = String(req.params.recordingId || '').trim();
    if (!/^[a-f0-9-]{36}$/i.test(recordingId)) {
      res.status(400).json({ error: 'Invalid recording ID.' });
      return;
    }
    const meta = getRecordingMeta(recordingId);
    if (!meta) {
      res.status(404).json({ error: 'Recording not found.' });
      return;
    }
    const filePath = resolveSafeRecordingPath(meta.filename);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Recording file is no longer available.' });
      return;
    }

    const stat = fs.statSync(filePath);
    const total = stat.size;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', meta.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');

    if (req.query.download === '1') {
      const safeDownloadName = meta.originalName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || meta.filename;
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
    }

    const range = req.headers.range;
    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      const start = match && match[1] ? Number(match[1]) : 0;
      const end = match && match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
        res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
        return;
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }

    res.setHeader('Content-Length', String(total));
    fs.createReadStream(filePath).pipe(res);
  });

  app.get('/api/recaps/mine', async (req, res) => {
    const auth = await verifyUserRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const items = listRecapsForOwner(auth.user.uid).map(toPublicRecap);
    res.json({ recaps: items });
  });

  app.post('/api/recaps', recapJsonParser, async (req, res) => {
    const auth = await verifyUserRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const title = sanitizeText(body.title, MAX_TITLE_LENGTH) || 'Relay Meeting Recap';
    const roomId = normalizeRoomId(body.roomId) || 'meeting';
    const durationSec =
      typeof body.durationSec === 'number' && Number.isFinite(body.durationSec) && body.durationSec >= 0
        ? Math.min(86400 * 2, Math.round(body.durationSec))
        : 0;

    const participants = Array.isArray(body.participants)
      ? body.participants
          .map((p) => sanitizeText(p, MAX_NAME_LENGTH))
          .filter(Boolean)
          .slice(0, 100)
      : [];

    const transcript: StoredTranscriptItem[] = Array.isArray(body.transcript)
      ? body.transcript
          .slice(0, 400)
          .map((item) => {
            const entry = (item || {}) as Record<string, unknown>;
            const text = sanitizeText(entry.text, 1000);
            if (!text) return null;
            return {
              id: sanitizeText(entry.id, 64) || crypto.randomUUID(),
              timestamp:
                typeof entry.timestamp === 'number' && Number.isFinite(entry.timestamp)
                  ? entry.timestamp
                  : Date.now(),
              source: entry.source === 'upload' ? ('upload' as const) : ('live' as const),
              label: sanitizeText(entry.label, 48) || 'Speaker',
              text,
            };
          })
          .filter((entry): entry is StoredTranscriptItem => entry !== null)
      : [];

    let summary: StoredMeetingSummary | null = null;
    if (body.summary && typeof body.summary === 'object') {
      const s = body.summary as Record<string, unknown>;
      const toStrList = (arr: unknown) =>
        Array.isArray(arr)
          ? arr.map((x) => sanitizeText(x, 300)).filter(Boolean).slice(0, 20)
          : [];
      summary = {
        headline: sanitizeText(s.headline, 180),
        overview: sanitizeText(s.overview, 1000),
        keyTakeaways: toStrList(s.keyTakeaways),
        decisions: toStrList(s.decisions),
        actionItems: Array.isArray(s.actionItems)
          ? s.actionItems
              .slice(0, 25)
              .map((ai) => {
                const rec = (ai || {}) as Record<string, unknown>;
                const task = sanitizeText(rec.task, 260);
                if (!task) return null;
                return {
                  owner: sanitizeText(rec.owner, 60) || 'Team',
                  task,
                  due: sanitizeText(rec.due, 60) || undefined,
                };
              })
              .filter((ai): ai is { owner: string; task: string; due: string | undefined } => ai !== null)
          : [],
        followUpQuestions: toStrList(s.followUpQuestions),
      };
    }

    let recordingFields: {
      recordingId?: string;
      recordingName?: string;
      recordingMimeType?: string;
      recordingSize?: number;
      recordingDurationSec?: number;
    } = {};

    if (typeof body.recordingId === 'string' && body.recordingId.trim()) {
      const recMeta = getRecordingMeta(body.recordingId.trim());
      if (!recMeta || recMeta.ownerUid !== auth.user.uid) {
        res.status(403).json({ error: 'Invalid or unauthorized recording attachment.' });
        return;
      }
      recordingFields = {
        recordingId: recMeta.recordingId,
        recordingName: recMeta.originalName,
        recordingMimeType: recMeta.mimeType,
        recordingSize: recMeta.size,
        recordingDurationSec: recMeta.durationSec || durationSec,
      };
    }

    const shareId = generateShareId();
    const record = {
      shareId,
      roomId,
      title,
      durationSec,
      participants,
      summary,
      transcript,
      createdAt: Date.now(),
      ownerUid: auth.user.uid,
      ownerName: sanitizeText(auth.user.name || auth.user.email?.split('@')[0], MAX_NAME_LENGTH) || 'Host',
      ...recordingFields,
    };

    saveRecapRecord(record);
    res.status(201).json({ recap: toPublicRecap(record) });
  });

  app.get('/api/recaps/:shareId', (req, res) => {
    const shareId = String(req.params.shareId || '').trim();
    if (!/^[A-Za-z0-9_-]{12,64}$/.test(shareId)) {
      res.status(400).json({ error: 'Invalid recap link.' });
      return;
    }
    const record = getRecapByShareId(shareId);
    if (!record) {
      res.status(404).json({ error: 'This recap link was not found or has been deleted.' });
      return;
    }
    res.json({ recap: toPublicRecap(record) });
  });

  app.delete('/api/recaps/:shareId', async (req, res) => {
    const auth = await verifyUserRequest(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }
    const shareId = String(req.params.shareId || '').trim();
    const existing = getRecapByShareId(shareId);
    if (!existing) {
      res.status(404).json({ error: 'Recap not found.' });
      return;
    }
    const isAdminUser = auth.user.emailVerified && Boolean(auth.user.email) && getAllowedAdminEmails().has(auth.user.email);
    if (existing.ownerUid !== auth.user.uid && !isAdminUser) {
      res.status(403).json({ error: 'Only the recap owner can delete this link.' });
      return;
    }
    deleteRecapRecord(shareId);
    res.json({ ok: true });
  });

  app.get('/api/rooms/:roomId', (req, res) => {
    const roomId = normalizeRoomId(req.params.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room code format.' });
      return;
    }

    const room = rooms.get(roomId);
    if (!room) {
      res.json({
        roomId,
        title: 'HD Meeting',
        participantCount: 0,
        startedAt: Date.now(),
        exists: false,
        requiresPasscode: false,
        isLocked: false,
        waitingRoomEnabled: false,
      });
      return;
    }

    res.json({
      roomId: room.id,
      title: room.title,
      participantCount: room.peers.size,
      startedAt: room.startedAt,
      exists: true,
      requiresPasscode: Boolean(room.passcodeHash),
      isLocked: room.isLocked,
      waitingRoomEnabled: room.waitingRoomEnabled,
    });
  });

  app.post('/api/rooms/:roomId/verify-passcode', (req, res) => {
    const roomId = normalizeRoomId(req.params.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room code format.' });
      return;
    }
    const room = rooms.get(roomId);
    if (!room || !room.passcodeHash || !room.passcodeSalt) {
      res.json({ valid: true, requiresPasscode: false });
      return;
    }

    const ip = req.socket.remoteAddress || 'unknown';
    const failKey = `${ip}:${roomId}`;
    if (isPasscodeLocked(failKey)) {
      res.status(429).json({
        valid: false,
        error: 'Too many incorrect attempts. Please wait a minute and try again.',
      });
      return;
    }

    const submitted =
      typeof req.body?.passcode === 'string'
        ? req.body.passcode.replace(/[\u0000-\u001f\u007f]/g, '').trim()
        : '';

    if (!submitted || !verifySecret(submitted, room.passcodeSalt, room.passcodeHash)) {
      recordPasscodeFailure(failKey);
      res.status(401).json({
        valid: false,
        error: 'Incorrect meeting passcode.',
      });
      return;
    }

    clearPasscodeFailures(failKey);
    res.json({ valid: true, requiresPasscode: true });
  });

  // Upload chat file attachment (strict MIME allowlist, max 2 MB, stored in memory per room)
  app.post(
    '/api/rooms/:roomId/files',
    express.json({ limit: '4mb' }),
    (req, res) => {
      const roomId = normalizeRoomId(req.params.roomId);
      if (!roomId) {
        res.status(400).json({ error: 'Invalid meeting code.' });
        return;
      }
      const room = rooms.get(roomId);
      if (!room) {
        res.status(404).json({ error: 'Meeting room not found.' });
        return;
      }

      const rawName = sanitizeText(req.body?.name, 100) || 'attachment';
      const rawMime =
        typeof req.body?.mimeType === 'string'
          ? req.body.mimeType.split(';')[0].trim().toLowerCase()
          : '';
      const rawData = typeof req.body?.dataBase64 === 'string' ? req.body.dataBase64.trim() : '';

      if (!ALLOWED_FILE_MIMES.has(rawMime)) {
        res.status(400).json({
          error: 'Unsupported file type. Share PDF, images, TXT, CSV, Office docs, or ZIP.',
        });
        return;
      }
      if (!rawData || rawData.length > MAX_CHAT_FILE_BASE64_LEN) {
        res.status(400).json({ error: 'File exceeds the 2 MB chat upload limit.' });
        return;
      }

      const buffer = Buffer.from(rawData, 'base64');
      if (buffer.length === 0 || buffer.length > MAX_CHAT_FILE_BYTES) {
        res.status(400).json({ error: 'File exceeds the 2 MB chat upload limit.' });
        return;
      }

      if (room.files.size >= MAX_ROOM_FILES) {
        const oldestKey = room.files.keys().next().value;
        if (oldestKey) room.files.delete(oldestKey);
      }

      const fileId = crypto.randomUUID();
      room.files.set(fileId, {
        id: fileId,
        name: sanitizeFilenameForHeader(rawName),
        mimeType: rawMime,
        size: buffer.length,
        buffer,
        createdAt: Date.now(),
      });

      const attachment: ChatFileAttachment = {
        id: fileId,
        name: rawName,
        mimeType: rawMime,
        size: buffer.length,
        url: `/api/rooms/${encodeURIComponent(roomId)}/files/${encodeURIComponent(fileId)}`,
        isImage: rawMime.startsWith('image/'),
      };
      res.status(201).json({ attachment });
    }
  );

  app.get('/api/rooms/:roomId/files/:fileId', (req, res) => {
    const roomId = normalizeRoomId(req.params.roomId);
    const fileId = typeof req.params.fileId === 'string' ? req.params.fileId : '';
    if (!roomId || !/^[a-f0-9-]{8,64}$/i.test(fileId)) {
      res.status(400).json({ error: 'Invalid file request.' });
      return;
    }
    const room = rooms.get(roomId);
    const file = room?.files.get(fileId);
    if (!file) {
      res.status(404).json({ error: 'File not found or expired.' });
      return;
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', file.mimeType);
    const inlineAllowed = file.mimeType.startsWith('image/') && req.query.download !== '1';
    res.setHeader(
      'Content-Disposition',
      `${inlineAllowed ? 'inline' : 'attachment'}; filename="${file.name}"`
    );
    res.send(file.buffer);
  });

  // In-memory rate limiter for server-side Gemini AI endpoints (30 req/min/IP)
  const aiRateMap = new Map<string, number[]>();
  const AI_RATE_WINDOW_MS = 60 * 1000;
  const AI_RATE_MAX = 30;
  const checkAiRateLimit = (ip: string): boolean => {
    const now = Date.now();
    const cutoff = now - AI_RATE_WINDOW_MS;
    const recent = (aiRateMap.get(ip) ?? []).filter((ts) => ts >= cutoff);
    if (recent.length >= AI_RATE_MAX) {
      aiRateMap.set(ip, recent);
      return false;
    }
    recent.push(now);
    aiRateMap.set(ip, recent);
    return true;
  };

  const ALLOWED_AUDIO_MIMES = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/ogg',
    'audio/wav',
    'audio/x-wav',
    'audio/mp3',
    'audio/mpeg',
    'audio/m4a',
    'audio/x-m4a',
    'audio/aac',
    'audio/flac',
    'video/webm',
    'video/mp4',
  ]);
  const MAX_AUDIO_BASE64_LEN = 14_000_000;

  app.post('/api/ai/transcribe', express.json({ limit: '16mb' }), async (req, res) => {
    const ip = req.socket.remoteAddress || 'unknown';
    if (!checkAiRateLimit(ip)) {
      res.status(429).json({ error: 'Too many transcription requests. Please wait a minute.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'AI transcription is unavailable because GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const rawAudio = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
    const rawLang = typeof req.body?.lang === 'string' ? req.body.lang.trim().slice(0, 16) : undefined;
    const rawMime =
      typeof req.body?.mimeType === 'string'
        ? req.body.mimeType.split(';')[0].trim().toLowerCase()
        : '';
    const normalizedMime =
      rawMime === 'video/webm'
        ? 'audio/webm'
        : rawMime === 'video/mp4' || rawMime === 'audio/m4a' || rawMime === 'audio/x-m4a'
          ? 'audio/mp4'
          : rawMime === 'audio/x-wav'
            ? 'audio/wav'
            : rawMime === 'audio/mp3'
              ? 'audio/mpeg'
              : rawMime;

    if (!rawAudio || rawAudio.length > MAX_AUDIO_BASE64_LEN) {
      res.status(400).json({ error: 'Audio clip is missing or exceeds the 10 MB limit.' });
      return;
    }
    if (!ALLOWED_AUDIO_MIMES.has(rawMime) && !ALLOWED_AUDIO_MIMES.has(normalizedMime)) {
      res.status(400).json({ error: 'Unsupported audio format. Use WebM, MP3, WAV, M4A, or OGG.' });
      return;
    }

    try {
      const transcript = await transcribeAudioClip(rawAudio, normalizedMime, rawLang);
      res.json({ transcript });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/summarize', express.json({ limit: '256kb' }), async (req, res) => {
    const ip = req.socket.remoteAddress || 'unknown';
    if (!checkAiRateLimit(ip)) {
      res.status(429).json({ error: 'Too many summary requests. Please wait a minute.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'AI summarization is unavailable because GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const roomTitle = sanitizeText(req.body?.roomTitle, MAX_TITLE_LENGTH) || 'HD Meeting';
    const transcript =
      typeof req.body?.transcript === 'string'
        ? req.body.transcript.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, 60_000)
        : '';
    const rawChat: unknown[] = Array.isArray(req.body?.chatMessages)
      ? req.body.chatMessages.slice(-150)
      : [];
    const chatLog = rawChat
      .filter((m: unknown): m is { senderName?: unknown; text?: unknown } => Boolean(m) && typeof m === 'object')
      .map((m) => {
        const sender = sanitizeText(m.senderName, MAX_NAME_LENGTH) || 'Participant';
        const text = sanitizeText(m.text, MAX_MESSAGE_LENGTH);
        return text ? `${sender}: ${text}` : '';
      })
      .filter(Boolean)
      .join('\n')
      .slice(0, 30_000);

    const rawParticipants: unknown[] = Array.isArray(req.body?.participants)
      ? req.body.participants.slice(0, 50)
      : [];
    const participants = rawParticipants
      .filter((p: unknown): p is string => typeof p === 'string')
      .map((p) => sanitizeText(p, MAX_NAME_LENGTH))
      .filter(Boolean);
    const durationSec =
      typeof req.body?.durationSec === 'number' && Number.isFinite(req.body.durationSec)
        ? Math.max(0, Math.min(86400 * 7, Math.round(req.body.durationSec)))
        : 0;

    if (!transcript && !chatLog) {
      res.status(400).json({
        error: 'Add a transcript, record audio, or include chat messages before generating a summary.',
      });
      return;
    }

    try {
      const summary = await summarizeMeetingNotes({
        roomTitle,
        transcript,
        chatLog,
        participants,
        durationSec,
      });
      res.json({ summary });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  app.post('/api/ai/translate', express.json({ limit: '16kb' }), async (req, res) => {
    const ip = req.socket.remoteAddress || 'unknown';
    if (!checkAiRateLimit(ip)) {
      res.status(429).json({ error: 'Rate limit reached.' });
      return;
    }
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({ error: 'Translation unavailable without GEMINI_API_KEY.' });
      return;
    }
    const text = sanitizeText(req.body?.text, MAX_CAPTION_LENGTH);
    const targetLang = req.body?.targetLang === 'hi' ? 'hi' : 'en';
    if (!text) {
      res.json({ translatedText: '' });
      return;
    }
    try {
      const translatedText = await translateCaptionText(text, targetLang);
      res.json({ translatedText });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  server.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  const heartbeatInterval = setInterval(() => {
    for (const client of wss.clients) {
      const meta = socketMeta.get(client);
      if (!meta) continue;
      if (!meta.isAlive) {
        client.terminate();
        continue;
      }
      meta.isAlive = false;
      client.ping();
    }
  }, 25000);
  heartbeatInterval.unref();

  wss.on('connection', (ws: WebSocket, req) => {
    const id = crypto.randomUUID();
    const clientKey = req.socket.remoteAddress || 'unknown';
    const meta: SocketMeta = {
      id,
      roomId: null,
      waitingRoomId: null,
      clientKey,
      rateTimestamps: [],
      isAlive: true,
    };
    socketMeta.set(ws, meta);

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('message', (rawData) => {
      if (!checkRateLimit(meta)) {
        safeSend(ws, { type: 'error', error: 'Rate limit exceeded. Please slow down.' });
        return;
      }

      let msg: Record<string, unknown>;
      try {
        const parsed = JSON.parse(rawData.toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (type === 'ping') {
        safeSend(ws, { type: 'pong' });
        return;
      }

      if (type === 'room:join') {
        const roomId = normalizeRoomId(msg.roomId);
        if (!roomId) {
          safeSend(ws, { type: 'error', error: 'Invalid meeting code.' });
          return;
        }

        leaveCurrentRoom(ws, meta);

        let room = rooms.get(roomId);
        if (!room) {
          const initialPasscode = msg.passcode === undefined ? '' : normalizePasscode(msg.passcode);
          const hashed = initialPasscode ? hashSecret(initialPasscode) : null;
          room = createRoomRecord(
            roomId,
            sanitizeText(msg.title, MAX_TITLE_LENGTH) || 'HD Meeting',
            hashed,
            null
          );
          rooms.set(roomId, room);
        } else if (room.peers.size === 0 && !room.passcodeHash) {
          const updatedTitle = sanitizeText(msg.title, MAX_TITLE_LENGTH);
          if (updatedTitle) room.title = updatedTitle;
          if (typeof msg.passcode === 'string' && msg.passcode.trim()) {
            const parsed = normalizePasscode(msg.passcode);
            if (parsed) {
              const hashed = hashSecret(parsed);
              room.passcodeSalt = hashed.salt;
              room.passcodeHash = hashed.hash;
            }
          }
        }

        const clientToken = sanitizeText(msg.clientToken, 80);
        const suppliedHostToken = typeof msg.hostToken === 'string' ? msg.hostToken.trim() : '';

        // Strictly determine host identity so guests NEVER hijack host / "End meeting for all"
        const matchesHostToken =
          Boolean(room.hostTokenHash && room.hostTokenSalt && suppliedHostToken) &&
          verifySecret(suppliedHostToken, room.hostTokenSalt!, room.hostTokenHash!);
        const matchesHostClientToken = Boolean(
          room.hostClientToken && clientToken && clientToken === room.hostClientToken
        );
        const noHostAssignedEver = !room.hostTokenHash && !room.hostClientToken && room.peers.size === 0;
        const isHostJoiner = matchesHostToken || matchesHostClientToken || noHostAssignedEver;
        const isReturningCoHost = Boolean(
          !isHostJoiner && clientToken && room.coHostClientTokens.has(clientToken)
        );

        const banRecord =
          (clientToken ? isBannedIdentifier(clientToken) : null) ||
          isBannedIdentifier(meta.id);
        if (banRecord) {
          safeSend(ws, {
            type: 'error',
            code: 'BANNED',
            error: `You have been banned from Relay: ${banRecord.reason}`,
          });
          ws.close();
          return;
        }

        if (room.isLocked && room.peers.size > 0 && !isHostJoiner && !isReturningCoHost) {
          safeSend(ws, {
            type: 'error',
            code: 'ROOM_LOCKED',
            error: 'This meeting has been locked by the host.',
          });
          return;
        }

        // Enforce room passcode server-side
        if (room.passcodeHash && room.passcodeSalt && !isHostJoiner) {
          const failKey = `${meta.clientKey}:${room.id}`;
          if (isPasscodeLocked(failKey)) {
            safeSend(ws, {
              type: 'error',
              code: 'PASSCODE_LOCKED',
              error: 'Too many incorrect passcode attempts. Please wait a minute and try again.',
            });
            return;
          }
          const supplied =
            typeof msg.passcode === 'string'
              ? msg.passcode.replace(/[\u0000-\u001f\u007f]/g, '').trim()
              : '';
          if (!supplied) {
            safeSend(ws, {
              type: 'error',
              code: 'PASSCODE_REQUIRED',
              error: 'This meeting requires a passcode to join.',
            });
            return;
          }
          if (!verifySecret(supplied, room.passcodeSalt, room.passcodeHash)) {
            recordPasscodeFailure(failKey);
            safeSend(ws, {
              type: 'error',
              code: 'PASSCODE_INVALID',
              error: 'Incorrect meeting passcode.',
            });
            return;
          }
          clearPasscodeFailures(failKey);
        }

        if (room.peers.size >= MAX_ROOM_PARTICIPANTS) {
          safeSend(ws, {
            type: 'error',
            error: `This room has reached the ${MAX_ROOM_PARTICIPANTS}-participant limit.`,
          });
          return;
        }

        const qualityRaw =
          typeof msg.quality === 'string' && ALLOWED_QUALITIES.has(msg.quality)
            ? (msg.quality as '1080p' | '720p' | '480p')
            : '1080p';
        const joinName = sanitizeText(msg.name, MAX_NAME_LENGTH) || 'Guest';
        const joinAvatarUrl = sanitizeAvatarUrl(msg.avatarUrl);
        const avatarColor = pickAvatarColor(meta.id);

        // Waiting room enforcement: guests wait until Host or Co-Host admits them
        if (room.waitingRoomEnabled && !isHostJoiner && !isReturningCoHost) {
          meta.waitingRoomId = room.id;
          room.waitingPeers.set(meta.id, {
            ws,
            meta,
            id: meta.id,
            name: joinName,
            avatarColor,
            ...(joinAvatarUrl ? { avatarUrl: joinAvatarUrl } : {}),
            requestedAt: Date.now(),
            joinParams: {
              audioEnabled: Boolean(msg.audioEnabled),
              videoEnabled: Boolean(msg.videoEnabled),
              screenSharing: Boolean(msg.screenSharing),
              handRaised: Boolean(msg.handRaised),
              quality: qualityRaw,
              clientToken,
            },
          });
          safeSend(ws, {
            type: 'waiting:status',
            roomId: room.id,
            title: room.title,
            waitingStatus: 'waiting',
          });
          notifyModeratorsWaitingList(room);
          return;
        }

        // If host re-enters and another temporary host existed, reclaim primary host role cleanly
        if (isHostJoiner && room.hostId && room.hostId !== meta.id) {
          const prevHostPeer = room.peers.get(room.hostId);
          if (prevHostPeer) {
            prevHostPeer.state.role = prevHostPeer.state.onStage ? 'speaker' : 'viewer';
            broadcastToRoom(room, {
              type: 'peer:updated',
              roomId: room.id,
              participant: prevHostPeer.state,
            });
          }
        }

        completePeerJoin(room, ws, meta, {
          name: joinName,
          avatarColor,
          ...(joinAvatarUrl ? { avatarUrl: joinAvatarUrl } : {}),
          role: isHostJoiner ? 'host' : isReturningCoHost ? 'cohost' : 'speaker',
          audioEnabled: Boolean(msg.audioEnabled),
          videoEnabled: Boolean(msg.videoEnabled),
          screenSharing: Boolean(msg.screenSharing),
          handRaised: Boolean(msg.handRaised),
          quality: qualityRaw,
          clientToken,
        });
        return;
      }

      if (type === 'room:leave') {
        leaveCurrentRoom(ws, meta);
        return;
      }

      if (!meta.roomId) return;
      const room = rooms.get(meta.roomId);
      if (!room) return;
      const selfPeer = room.peers.get(meta.id);
      if (!selfPeer) return;

      const isHost = isPrimaryHost(room, meta.id);
      const canMod = isHostOrCoHost(room, meta.id);

      // ─── Security & Waiting Room ───
      if (type === 'room:setPasscode') {
        if (!isHost) {
          safeSend(ws, { type: 'error', error: 'Only the host can update the room passcode.' });
          return;
        }
        const parsed =
          msg.passcode === undefined || msg.passcode === null ? '' : normalizePasscode(msg.passcode);
        if (parsed === null) {
          safeSend(ws, {
            type: 'error',
            error: `Passcode must be ${PASSCODE_MIN_LENGTH}–${PASSCODE_MAX_LENGTH} characters, or empty to remove.`,
          });
          return;
        }
        if (parsed === '') {
          room.passcodeSalt = null;
          room.passcodeHash = null;
        } else {
          const hashed = hashSecret(parsed);
          room.passcodeSalt = hashed.salt;
          room.passcodeHash = hashed.hash;
        }
        broadcastToRoom(room, {
          type: 'room:security',
          roomId: room.id,
          requiresPasscode: Boolean(room.passcodeHash),
          isLocked: room.isLocked,
          waitingRoomEnabled: room.waitingRoomEnabled,
        });
        return;
      }

      if (type === 'room:setLocked') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can lock the meeting.' });
          return;
        }
        room.isLocked = Boolean(msg.isLocked);
        broadcastToRoom(room, {
          type: 'room:security',
          roomId: room.id,
          requiresPasscode: Boolean(room.passcodeHash),
          isLocked: room.isLocked,
          waitingRoomEnabled: room.waitingRoomEnabled,
        });
        return;
      }

      if (type === 'room:setWaitingRoom') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can toggle the waiting room.' });
          return;
        }
        room.waitingRoomEnabled = Boolean(msg.waitingRoomEnabled);
        broadcastToRoom(room, {
          type: 'room:security',
          roomId: room.id,
          requiresPasscode: Boolean(room.passcodeHash),
          isLocked: room.isLocked,
          waitingRoomEnabled: room.waitingRoomEnabled,
        });
        return;
      }

      if (type === 'room:setPermissions') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can change participant permissions.' });
          return;
        }
        const rawPerms =
          msg.permissions && typeof msg.permissions === 'object' && !Array.isArray(msg.permissions)
            ? (msg.permissions as Record<string, unknown>)
            : null;
        if (!rawPerms) return;

        const prevMic = room.permissions.allowMic;
        const prevCam = room.permissions.allowCamera;

        if (typeof rawPerms.allowMic === 'boolean') room.permissions.allowMic = rawPerms.allowMic;
        if (typeof rawPerms.allowCamera === 'boolean') room.permissions.allowCamera = rawPerms.allowCamera;
        if (typeof rawPerms.allowAnnotation === 'boolean') {
          room.permissions.allowAnnotation = rawPerms.allowAnnotation;
        }
        if (typeof rawPerms.allowChat === 'boolean') room.permissions.allowChat = rawPerms.allowChat;

        broadcastToRoom(room, {
          type: 'room:permissions',
          roomId: room.id,
          permissions: room.permissions,
        });

        // Immediately enforce mic/camera locks for non-moderators
        if (prevMic && !room.permissions.allowMic) {
          for (const peer of room.peers.values()) {
            if (peer.state.role === 'host' || peer.state.role === 'cohost') continue;
            if (peer.state.audioEnabled) {
              peer.state.audioEnabled = false;
              broadcastToRoom(room, {
                type: 'peer:updated',
                roomId: room.id,
                participant: peer.state,
              });
            }
            safeSend(peer.ws, {
              type: 'room:forceMute',
              roomId: room.id,
              reason: `${selfPeer.state.name} turned off participant microphones.`,
            });
          }
        }
        if (prevCam && !room.permissions.allowCamera) {
          for (const peer of room.peers.values()) {
            if (peer.state.role === 'host' || peer.state.role === 'cohost') continue;
            if (peer.state.videoEnabled) {
              peer.state.videoEnabled = false;
              broadcastToRoom(room, {
                type: 'peer:updated',
                roomId: room.id,
                participant: peer.state,
              });
            }
            safeSend(peer.ws, {
              type: 'room:forceStopVideo',
              roomId: room.id,
              reason: `${selfPeer.state.name} turned off participant cameras.`,
            });
          }
        }
        return;
      }

      if (type === 'recording:setState') {
        const nextActive = Boolean(msg.recordingActive);
        if (nextActive) {
          room.recordingState = {
            active: true,
            startedById: selfPeer.state.id,
            startedByName: selfPeer.state.name,
            startedAt: Date.now(),
          };
          broadcastToRoom(room, {
            type: 'recording:state',
            roomId: room.id,
            recordingState: room.recordingState,
          });
        } else if (
          canMod ||
          !room.recordingState.startedById ||
          room.recordingState.startedById === meta.id
        ) {
          room.recordingState = {
            active: false,
            startedById: null,
            startedByName: '',
            startedAt: null,
          };
          broadcastToRoom(room, {
            type: 'recording:state',
            roomId: room.id,
            recordingState: room.recordingState,
          });
        }
        return;
      }

      if (type === 'waiting:admit') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can admit participants.' });
          return;
        }
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const waiting = room.waitingPeers.get(targetId);
        if (!waiting) return;
        room.waitingPeers.delete(targetId);
        safeSend(waiting.ws, {
          type: 'waiting:status',
          roomId: room.id,
          waitingStatus: 'admitted',
        });
        completePeerJoin(room, waiting.ws, waiting.meta, {
          name: waiting.name,
          avatarColor: waiting.avatarColor,
          ...(waiting.avatarUrl ? { avatarUrl: waiting.avatarUrl } : {}),
          role: 'speaker',
          ...waiting.joinParams,
        });
        notifyModeratorsWaitingList(room);
        return;
      }

      if (type === 'waiting:admitAll') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can admit waiting participants.' });
          return;
        }
        const pending = Array.from(room.waitingPeers.values());
        room.waitingPeers.clear();
        for (const waiting of pending) {
          safeSend(waiting.ws, {
            type: 'waiting:status',
            roomId: room.id,
            waitingStatus: 'admitted',
          });
          completePeerJoin(room, waiting.ws, waiting.meta, {
            name: waiting.name,
            avatarColor: waiting.avatarColor,
            ...(waiting.avatarUrl ? { avatarUrl: waiting.avatarUrl } : {}),
            role: 'speaker',
            ...waiting.joinParams,
          });
        }
        notifyModeratorsWaitingList(room);
        return;
      }

      if (type === 'waiting:deny') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can deny participants.' });
          return;
        }
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const waiting = room.waitingPeers.get(targetId);
        if (!waiting) return;
        room.waitingPeers.delete(targetId);
        waiting.meta.waitingRoomId = null;
        safeSend(waiting.ws, {
          type: 'waiting:status',
          roomId: room.id,
          waitingStatus: 'denied',
          reason: 'The host declined your request to join this meeting.',
        });
        notifyModeratorsWaitingList(room);
        return;
      }

      // ─── Host & Co-Host Moderation ───
      if (type === 'host:muteAll') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can mute all participants.' });
          return;
        }
        for (const peer of room.peers.values()) {
          if (peer.state.id === meta.id) continue;
          if (!peer.state.audioEnabled) continue;
          peer.state.audioEnabled = false;
          broadcastToRoom(room, {
            type: 'peer:updated',
            roomId: room.id,
            participant: peer.state,
          });
          safeSend(peer.ws, {
            type: 'room:forceMute',
            roomId: room.id,
            reason: `${selfPeer.state.name} muted all participants.`,
          });
        }
        return;
      }

      if (type === 'host:mutePeer') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can mute participants.' });
          return;
        }
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.peers.get(targetId);
        if (!target || target.state.id === meta.id) return;
        if (target.state.role === 'host' && !isHost) return;
        target.state.audioEnabled = false;
        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: target.state,
        });
        safeSend(target.ws, {
          type: 'room:forceMute',
          roomId: room.id,
          reason: `${selfPeer.state.name} muted your microphone.`,
        });
        return;
      }

      if (type === 'host:stopPeerVideo') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can turn off cameras.' });
          return;
        }
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.peers.get(targetId);
        if (!target || target.state.id === meta.id) return;
        if (target.state.role === 'host' && !isHost) return;
        target.state.videoEnabled = false;
        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: target.state,
        });
        safeSend(target.ws, {
          type: 'room:forceStopVideo',
          roomId: room.id,
          reason: `${selfPeer.state.name} turned off your camera.`,
        });
        return;
      }

      if (type === 'host:lowerAllHands') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can lower all hands.' });
          return;
        }
        for (const peer of room.peers.values()) {
          if (!peer.state.handRaised) continue;
          peer.state.handRaised = false;
          peer.state.handRaisedAt = null;
          broadcastToRoom(room, {
            type: 'peer:updated',
            roomId: room.id,
            participant: peer.state,
          });
        }
        return;
      }

      if (type === 'host:lowerPeerHand') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can lower hands.' });
          return;
        }
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.peers.get(targetId);
        if (!target || !target.state.handRaised) return;
        target.state.handRaised = false;
        target.state.handRaisedAt = null;
        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: target.state,
        });
        return;
      }

      if (type === 'host:spotlight') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can set the spotlight.' });
          return;
        }
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        if (!targetId) {
          room.spotlightPeerId = null;
        } else {
          const target = room.peers.get(targetId);
          if (!target || !target.state.onStage) return;
          room.spotlightPeerId = room.spotlightPeerId === targetId ? null : targetId;
        }
        broadcastToRoom(room, {
          type: 'room:spotlight',
          roomId: room.id,
          spotlightPeerId: room.spotlightPeerId,
        });
        return;
      }

      if (type === 'host:kickPeer') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can remove participants.' });
          return;
        }
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.peers.get(targetId);
        if (!target || target.state.id === meta.id) return;
        // Co-hosts cannot remove the primary host or fellow co-hosts
        if (!isHost && (target.state.role === 'host' || room.coHostIds.has(targetId))) {
          safeSend(ws, { type: 'error', error: 'Co-hosts cannot remove the host or another co-host.' });
          return;
        }
        const targetMeta = socketMeta.get(target.ws);
        safeSend(target.ws, {
          type: 'room:kicked',
          roomId: room.id,
          reason: 'You were removed from the meeting by the host.',
        });
        if (targetMeta) leaveCurrentRoom(target.ws, targetMeta);
        return;
      }

      if (type === 'host:setCoHost') {
        if (!isHost) {
          safeSend(ws, { type: 'error', error: 'Only the primary host can assign co-hosts.' });
          return;
        }
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.peers.get(targetId);
        if (!target || target.state.id === meta.id) return;
        const makeCoHost = Boolean(msg.isCoHost);
        if (makeCoHost) {
          room.coHostIds.add(target.state.id);
          if (target.clientToken) room.coHostClientTokens.add(target.clientToken);
          target.state.role = 'cohost';
          target.state.onStage = true;
          safeSend(target.ws, {
            type: 'waiting:list',
            roomId: room.id,
            waitingList: Array.from(room.waitingPeers.values(), (wp) => ({
              id: wp.id,
              name: wp.name,
              avatarColor: wp.avatarColor,
              requestedAt: wp.requestedAt,
            })),
          });
        } else {
          room.coHostIds.delete(target.state.id);
          if (target.clientToken) room.coHostClientTokens.delete(target.clientToken);
          target.state.role = target.state.onStage ? 'speaker' : 'viewer';
        }
        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: target.state,
        });
        broadcastToRoom(room, {
          type: 'room:cohostChanged',
          roomId: room.id,
          targetId: target.state.id,
          isCoHost: makeCoHost,
          coHostIds: Array.from(room.coHostIds),
          reason: makeCoHost
            ? `${target.state.name} is now a co-host.`
            : `${target.state.name} is no longer a co-host.`,
        });
        return;
      }

      if (type === 'host:transfer') {
        if (!isHost) {
          safeSend(ws, { type: 'error', error: 'Only the host can assign a new host.' });
          return;
        }
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.peers.get(targetId);
        if (!target || target.state.id === meta.id) return;

        room.hostId = target.state.id;
        room.hostClientToken = target.clientToken || null;
        room.hostTokenHash = null;
        room.hostTokenSalt = null;
        room.coHostIds.delete(target.state.id);
        selfPeer.state.role = selfPeer.state.onStage ? 'speaker' : 'viewer';
        target.state.role = 'host';
        target.state.onStage = true;
        target.state.handRaised = false;
        target.state.handRaisedAt = null;

        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: selfPeer.state,
        });
        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: target.state,
        });
        broadcastToRoom(room, {
          type: 'room:hostChanged',
          roomId: room.id,
          hostId: target.state.id,
          reason: `${target.state.name} is now the host.`,
        });
        return;
      }

      if (type === 'host:endMeeting') {
        if (!canMod) {
          safeSend(ws, {
            type: 'error',
            error: 'Only the meeting host or co-host can end the meeting for everyone.',
          });
          return;
        }
        const endedByLabel = isHost ? 'host' : 'co-host';
        const peers = Array.from(room.peers.values());
        for (const peer of peers) {
          safeSend(peer.ws, {
            type: 'room:ended',
            roomId: room.id,
            reason: `The ${endedByLabel} ended this meeting for everyone.`,
          });
          const pMeta = socketMeta.get(peer.ws);
          if (pMeta) pMeta.roomId = null;
        }
        for (const waiting of room.waitingPeers.values()) {
          safeSend(waiting.ws, {
            type: 'room:ended',
            roomId: room.id,
            reason: 'The host ended this meeting.',
          });
          waiting.meta.waitingRoomId = null;
        }
        archiveRoomMeeting(room);
        cleanupRoomTimers(room);
        room.peers.clear();
        room.simulatedPeers.clear();
        room.waitingPeers.clear();
        room.files.clear();
        room.annotations = [];
        room.whiteboardItems = [];
        room.spotlightPeerId = null;
        rooms.delete(room.id);
        return;
      }

      // ─── Peer Media State & Stage ───
      if (type === 'peer:update') {
        const wasSharing = selfPeer.state.screenSharing;
        if (selfPeer.state.onStage) {
          if (typeof msg.audioEnabled === 'boolean') {
            if (msg.audioEnabled && !canMod && !room.permissions.allowMic) {
              selfPeer.state.audioEnabled = false;
              safeSend(ws, {
                type: 'error',
                error: 'The host has disabled participant microphones.',
              });
            } else {
              selfPeer.state.audioEnabled = msg.audioEnabled;
            }
          }
          if (typeof msg.videoEnabled === 'boolean') {
            if (msg.videoEnabled && !canMod && !room.permissions.allowCamera) {
              selfPeer.state.videoEnabled = false;
              safeSend(ws, {
                type: 'error',
                error: 'The host has disabled participant cameras.',
              });
            } else {
              selfPeer.state.videoEnabled = msg.videoEnabled;
            }
          }
          if (typeof msg.screenSharing === 'boolean') selfPeer.state.screenSharing = msg.screenSharing;
        }
        if (typeof msg.handRaised === 'boolean') {
          if (msg.handRaised && !selfPeer.state.handRaised) {
            selfPeer.state.handRaisedAt = Date.now();
          } else if (!msg.handRaised) {
            selfPeer.state.handRaisedAt = null;
          }
          selfPeer.state.handRaised = msg.handRaised;
        }
        if (typeof msg.quality === 'string' && ALLOWED_QUALITIES.has(msg.quality)) {
          selfPeer.state.quality = msg.quality as '1080p' | '720p' | '480p';
        }
        if (typeof msg.name === 'string') {
          const cleanName = sanitizeText(msg.name, MAX_NAME_LENGTH);
          if (cleanName) selfPeer.state.name = cleanName;
        }

        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: selfPeer.state,
        });

        if (
          wasSharing &&
          !selfPeer.state.screenSharing &&
          countActiveScreenSharers(room) === 0 &&
          room.annotations.length > 0
        ) {
          room.annotations = [];
          broadcastToRoom(room, {
            type: 'annotation:cleared',
            roomId: room.id,
          });
        }
        return;
      }

      if (type === 'stage:promote') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can bring participants on stage.' });
          return;
        }
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.peers.get(targetId);
        if (!target || target.state.onStage) return;
        if (countStageSpeakers(room) >= MAX_STAGE_SPEAKERS) {
          safeSend(ws, {
            type: 'error',
            error: `Stage is full (${MAX_STAGE_SPEAKERS}/${MAX_STAGE_SPEAKERS}). Move someone to the audience first.`,
          });
          return;
        }
        target.state.onStage = true;
        if (target.state.role === 'viewer') target.state.role = 'speaker';
        target.state.handRaised = false;
        target.state.handRaisedAt = null;
        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: target.state,
        });
        return;
      }

      if (type === 'stage:demote') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can move participants to the audience.' });
          return;
        }
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.peers.get(targetId);
        if (!target || target.state.id === room.hostId) return;
        if (!isHost && room.coHostIds.has(targetId)) return;
        const wasSharing = target.state.screenSharing;
        target.state.onStage = false;
        if (!room.coHostIds.has(targetId)) target.state.role = 'viewer';
        target.state.audioEnabled = false;
        target.state.videoEnabled = false;
        target.state.screenSharing = false;
        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: target.state,
        });
        if (room.spotlightPeerId === target.state.id) {
          room.spotlightPeerId = null;
          broadcastToRoom(room, {
            type: 'room:spotlight',
            roomId: room.id,
            spotlightPeerId: null,
          });
        }
        if (wasSharing && countActiveScreenSharers(room) === 0 && room.annotations.length > 0) {
          room.annotations = [];
          broadcastToRoom(room, {
            type: 'annotation:cleared',
            roomId: room.id,
          });
        }
        return;
      }

      if (type === 'stage:leave') {
        if (!selfPeer.state.onStage) return;
        const wasSharing = selfPeer.state.screenSharing;
        selfPeer.state.onStage = false;
        if (selfPeer.state.role !== 'host' && selfPeer.state.role !== 'cohost') {
          selfPeer.state.role = 'viewer';
        }
        selfPeer.state.audioEnabled = false;
        selfPeer.state.videoEnabled = false;
        selfPeer.state.screenSharing = false;
        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: selfPeer.state,
        });
        if (wasSharing && countActiveScreenSharers(room) === 0 && room.annotations.length > 0) {
          room.annotations = [];
          broadcastToRoom(room, {
            type: 'annotation:cleared',
            roomId: room.id,
          });
        }
        return;
      }

      // ─── WebRTC Signaling ───
      if (type === 'rtc:offer' || type === 'rtc:answer') {
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.peers.get(targetId);
        if (!target || targetId === meta.id || !isValidSessionDescription(msg.sdp)) return;
        safeSend(target.ws, {
          type,
          roomId: room.id,
          fromId: meta.id,
          sdp: msg.sdp,
        });
        return;
      }

      if (type === 'rtc:ice') {
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.peers.get(targetId);
        if (!target || targetId === meta.id || !isValidIceCandidate(msg.candidate)) return;
        safeSend(target.ws, {
          type: 'rtc:ice',
          roomId: room.id,
          fromId: meta.id,
          candidate: msg.candidate,
        });
        return;
      }

      // ─── Chat (Everyone, Private DM, File Attachments) ───
      if (type === 'chat:send') {
        if (!canMod && !room.permissions.allowChat) {
          safeSend(ws, { type: 'error', error: 'Chat has been disabled by the host.' });
          return;
        }
        const text = sanitizeText(msg.text, MAX_MESSAGE_LENGTH);
        let safeAttachment: ChatFileAttachment | undefined;
        if (msg.attachment && typeof msg.attachment === 'object') {
          const att = msg.attachment as Record<string, unknown>;
          const fileId = typeof att.id === 'string' ? att.id : '';
          const stored = room.files.get(fileId);
          if (stored) {
            safeAttachment = {
              id: stored.id,
              name: stored.name,
              mimeType: stored.mimeType,
              size: stored.size,
              url: `/api/rooms/${encodeURIComponent(room.id)}/files/${encodeURIComponent(stored.id)}`,
              isImage: stored.mimeType.startsWith('image/'),
            };
          }
        }
        if (!text && !safeAttachment) return;

        const clientMessageId = sanitizeText(msg.messageId, 64) || crypto.randomUUID();
        if (room.seenMessageIds.has(clientMessageId)) return;
        room.seenMessageIds.add(clientMessageId);

        const recipientId =
          typeof msg.recipientId === 'string' && msg.recipientId.trim()
            ? msg.recipientId.trim()
            : undefined;

        if (recipientId && recipientId !== meta.id) {
          const recipient = room.peers.get(recipientId);
          if (!recipient) {
            safeSend(ws, { type: 'error', error: 'That participant is no longer in the meeting.' });
            return;
          }
          const dmMessage: ChatRecord = {
            id: clientMessageId,
            roomId: room.id,
            senderId: selfPeer.state.id,
            senderName: selfPeer.state.name,
            senderColor: selfPeer.state.avatarColor,
            text,
            timestamp: Date.now(),
            recipientId: recipient.state.id,
            recipientName: recipient.state.name,
            isPrivate: true,
            ...(safeAttachment ? { attachment: safeAttachment } : {}),
          };
          // Strictly deliver ONLY to sender and recipient
          safeSend(ws, { type: 'chat:message', roomId: room.id, message: dmMessage });
          safeSend(recipient.ws, { type: 'chat:message', roomId: room.id, message: dmMessage });
          return;
        }

        const message: ChatRecord = {
          id: clientMessageId,
          roomId: room.id,
          senderId: selfPeer.state.id,
          senderName: selfPeer.state.name,
          senderColor: selfPeer.state.avatarColor,
          text,
          timestamp: Date.now(),
          ...(safeAttachment ? { attachment: safeAttachment } : {}),
        };

        room.messages.push(message);
        if (room.messages.length > MAX_CHAT_HISTORY) {
          const removed = room.messages.shift();
          if (removed) room.seenMessageIds.delete(removed.id);
        }

        broadcastToRoom(room, {
          type: 'chat:message',
          roomId: room.id,
          message,
        });
        return;
      }

      // ─── Live Captions ───
      if (type === 'caption:send') {
        const text = sanitizeText(msg.text, MAX_CAPTION_LENGTH);
        if (!text) return;
        const lang = sanitizeText(msg.lang, 16) || 'en-US';
        const captionPayload = {
          type: 'caption:event',
          roomId: room.id,
          caption: {
            id: sanitizeText(msg.messageId, 64) || crypto.randomUUID(),
            senderId: selfPeer.state.id,
            senderName: selfPeer.state.name,
            text,
            lang,
            isFinal: Boolean(msg.isFinal),
            timestamp: Date.now(),
          },
        };
        const senderBreakout = selfPeer.state.breakoutRoomId;
        for (const peer of room.peers.values()) {
          if (room.breakoutState.active && peer.state.breakoutRoomId !== senderBreakout) continue;
          safeSend(peer.ws, captionPayload);
        }
        return;
      }

      // ─── Polls ───
      if (type === 'poll:create') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can create polls.' });
          return;
        }
        const question = sanitizeText(msg.question, MAX_POLL_QUESTION_LENGTH);
        if (!question) {
          safeSend(ws, { type: 'error', error: 'Please enter a poll question.' });
          return;
        }
        if (!Array.isArray(msg.options)) return;
        const cleanedOptions: PollOptionRecord[] = [];
        const seenTexts = new Set<string>();
        for (const rawOpt of msg.options) {
          const text = sanitizeText(rawOpt, MAX_POLL_OPTION_LENGTH);
          if (!text) continue;
          const lower = text.toLowerCase();
          if (seenTexts.has(lower)) continue;
          seenTexts.add(lower);
          cleanedOptions.push({ id: crypto.randomUUID(), text });
          if (cleanedOptions.length >= MAX_POLL_OPTIONS) break;
        }
        if (cleanedOptions.length < 2) {
          safeSend(ws, { type: 'error', error: 'Add at least two unique options for a poll.' });
          return;
        }

        const poll: PollRecord = {
          id: crypto.randomUUID(),
          roomId: room.id,
          question,
          options: cleanedOptions,
          allowMultiple: Boolean(msg.allowMultiple),
          isClosed: false,
          createdById: selfPeer.state.id,
          createdByName: selfPeer.state.name,
          createdAt: Date.now(),
          votes: new Map(),
        };

        room.polls.unshift(poll);
        if (room.polls.length > MAX_POLLS_PER_ROOM) room.polls.pop();

        broadcastToRoom(room, {
          type: 'poll:created',
          roomId: room.id,
          poll: serializePoll(poll),
        });
        return;
      }

      if (type === 'poll:vote') {
        const pollId = typeof msg.pollId === 'string' ? msg.pollId : '';
        const optionId = typeof msg.optionId === 'string' ? msg.optionId : '';
        const poll = room.polls.find((p) => p.id === pollId);
        if (!poll || poll.isClosed) return;
        if (!poll.options.some((o) => o.id === optionId)) return;

        const existingVotes = poll.votes.get(meta.id) ?? new Set<string>();
        if (poll.allowMultiple) {
          if (existingVotes.has(optionId)) existingVotes.delete(optionId);
          else existingVotes.add(optionId);
          if (existingVotes.size === 0) poll.votes.delete(meta.id);
          else poll.votes.set(meta.id, existingVotes);
        } else {
          if (existingVotes.has(optionId)) poll.votes.delete(meta.id);
          else poll.votes.set(meta.id, new Set([optionId]));
        }

        broadcastToRoom(room, {
          type: 'poll:updated',
          roomId: room.id,
          poll: serializePoll(poll),
        });
        return;
      }

      if (type === 'poll:close') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can close polls.' });
          return;
        }
        const pollId = typeof msg.pollId === 'string' ? msg.pollId : '';
        const poll = room.polls.find((p) => p.id === pollId);
        if (!poll || poll.isClosed) return;
        poll.isClosed = true;
        broadcastToRoom(room, {
          type: 'poll:updated',
          roomId: room.id,
          poll: serializePoll(poll),
        });
        return;
      }

      // ─── Screen Share Annotations ───
      if (type === 'annotation:add') {
        if (!canMod && !room.permissions.allowAnnotation) {
          safeSend(ws, { type: 'error', error: 'Annotation has been disabled by the host.' });
          return;
        }
        const rawStroke = msg.stroke;
        if (!rawStroke || typeof rawStroke !== 'object' || Array.isArray(rawStroke)) return;
        const s = rawStroke as Record<string, unknown>;
        const tool = typeof s.tool === 'string' ? s.tool : '';
        const color = typeof s.color === 'string' ? s.color.toLowerCase() : '';
        const width =
          typeof s.width === 'number' && Number.isFinite(s.width)
            ? Math.max(1, Math.min(24, s.width))
            : 3;
        if (!ALLOWED_ANNOTATION_TOOLS.has(tool) || !ALLOWED_ANNOTATION_COLORS.has(color)) return;
        if (!Array.isArray(s.points) || s.points.length < 2) return;

        const points: Array<{ x: number; y: number }> = [];
        for (const pt of s.points) {
          if (!pt || typeof pt !== 'object') continue;
          const p = pt as Record<string, unknown>;
          const x = clampUnit(p.x);
          const y = clampUnit(p.y);
          if (x === null || y === null) continue;
          points.push({ x, y });
          if (points.length >= MAX_STROKE_POINTS) break;
        }
        if (points.length < 2) return;

        const strokeId = sanitizeText(s.id, 64) || crypto.randomUUID();
        if (room.annotations.some((existing) => existing.id === strokeId)) return;

        const stroke: AnnotationStrokeRecord = {
          id: strokeId,
          senderId: selfPeer.state.id,
          senderName: selfPeer.state.name,
          tool: tool as 'pen' | 'highlighter' | 'arrow' | 'rect',
          color,
          width,
          points,
          timestamp: Date.now(),
        };

        room.annotations.push(stroke);
        if (room.annotations.length > MAX_ANNOTATIONS_PER_ROOM) room.annotations.shift();

        broadcastToRoom(room, { type: 'annotation:added', roomId: room.id, stroke });
        return;
      }

      if (type === 'annotation:undo') {
        for (let i = room.annotations.length - 1; i >= 0; i -= 1) {
          if (room.annotations[i].senderId === meta.id) {
            const [removed] = room.annotations.splice(i, 1);
            broadcastToRoom(room, {
              type: 'annotation:removed',
              roomId: room.id,
              strokeId: removed.id,
            });
            break;
          }
        }
        return;
      }

      if (type === 'annotation:clear') {
        if (!canMod && !selfPeer.state.screenSharing) {
          safeSend(ws, {
            type: 'error',
            error: 'Only the host, co-host, or presenter can clear all annotations.',
          });
          return;
        }
        room.annotations = [];
        broadcastToRoom(room, { type: 'annotation:cleared', roomId: room.id });
        return;
      }

      // ─── Collaborative Whiteboard ───
      if (type === 'whiteboard:setOpen') {
        room.whiteboardOpen = Boolean(msg.open);
        broadcastToRoom(room, {
          type: 'whiteboard:open',
          roomId: room.id,
          whiteboardOpen: room.whiteboardOpen,
        });
        return;
      }

      if (type === 'whiteboard:add') {
        if (!canMod && !room.permissions.allowAnnotation) {
          safeSend(ws, { type: 'error', error: 'Whiteboard drawing has been disabled by the host.' });
          return;
        }
        const rawItem = msg.item;
        if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) return;
        const item = rawItem as Record<string, unknown>;
        const itemType = typeof item.type === 'string' ? item.type : '';
        const color = typeof item.color === 'string' ? item.color.toLowerCase() : '#111827';
        if (!ALLOWED_WHITEBOARD_TYPES.has(itemType)) return;
        const safeColor = ALLOWED_ANNOTATION_COLORS.has(color) ? color : '#111827';
        const width =
          typeof item.width === 'number' && Number.isFinite(item.width)
            ? Math.max(1, Math.min(24, item.width))
            : 3;

        const itemId = sanitizeText(item.id, 64) || crypto.randomUUID();
        if (room.whiteboardItems.some((x) => x.id === itemId)) return;

        let record: WhiteboardItemRecord;
        if (itemType === 'text' || itemType === 'sticky') {
          const x = clampUnit(item.x) ?? 0.2;
          const y = clampUnit(item.y) ?? 0.2;
          const text = sanitizeMultilineText(item.text, 300);
          record = {
            id: itemId,
            senderId: selfPeer.state.id,
            senderName: selfPeer.state.name,
            type: itemType as 'text' | 'sticky',
            color: safeColor,
            width,
            x,
            y,
            text,
            timestamp: Date.now(),
          };
        } else {
          if (!Array.isArray(item.points) || item.points.length < 2) return;
          const points: Array<{ x: number; y: number }> = [];
          for (const pt of item.points) {
            if (!pt || typeof pt !== 'object') continue;
            const p = pt as Record<string, unknown>;
            const x = clampUnit(p.x);
            const y = clampUnit(p.y);
            if (x === null || y === null) continue;
            points.push({ x, y });
            if (points.length >= MAX_STROKE_POINTS) break;
          }
          if (points.length < 2) return;
          record = {
            id: itemId,
            senderId: selfPeer.state.id,
            senderName: selfPeer.state.name,
            type: itemType as 'pen' | 'highlighter' | 'arrow' | 'rect',
            color: safeColor,
            width,
            points,
            timestamp: Date.now(),
          };
        }

        room.whiteboardItems.push(record);
        if (room.whiteboardItems.length > MAX_WHITEBOARD_ITEMS) {
          room.whiteboardItems.shift();
        }
        broadcastToRoom(room, {
          type: 'whiteboard:added',
          roomId: room.id,
          whiteboardItem: record,
        });
        return;
      }

      if (type === 'whiteboard:update') {
        if (!canMod && !room.permissions.allowAnnotation) return;
        const itemId = typeof msg.itemId === 'string' ? msg.itemId : '';
        const target = room.whiteboardItems.find((i) => i.id === itemId);
        if (!target || !msg.patch || typeof msg.patch !== 'object') return;
        const patch = msg.patch as Record<string, unknown>;
        if (typeof patch.x === 'number') {
          const x = clampUnit(patch.x);
          if (x !== null) target.x = x;
        }
        if (typeof patch.y === 'number') {
          const y = clampUnit(patch.y);
          if (y !== null) target.y = y;
        }
        if (typeof patch.text === 'string') {
          target.text = sanitizeMultilineText(patch.text, 300);
        }
        if (typeof patch.color === 'string' && ALLOWED_ANNOTATION_COLORS.has(patch.color.toLowerCase())) {
          target.color = patch.color.toLowerCase();
        }
        broadcastToRoom(room, {
          type: 'whiteboard:updated',
          roomId: room.id,
          whiteboardItem: target,
        });
        return;
      }

      if (type === 'whiteboard:delete') {
        if (!canMod && !room.permissions.allowAnnotation) return;
        const itemId = typeof msg.itemId === 'string' ? msg.itemId : '';
        const idx = room.whiteboardItems.findIndex((i) => i.id === itemId);
        if (idx === -1) return;
        const item = room.whiteboardItems[idx];
        if (!canMod && item.senderId !== meta.id) return;
        room.whiteboardItems.splice(idx, 1);
        broadcastToRoom(room, {
          type: 'whiteboard:removed',
          roomId: room.id,
          whiteboardItemId: itemId,
        });
        return;
      }

      if (type === 'whiteboard:undo') {
        if (!canMod && !room.permissions.allowAnnotation) return;
        for (let i = room.whiteboardItems.length - 1; i >= 0; i -= 1) {
          if (room.whiteboardItems[i].senderId === meta.id) {
            const [removed] = room.whiteboardItems.splice(i, 1);
            broadcastToRoom(room, {
              type: 'whiteboard:removed',
              roomId: room.id,
              whiteboardItemId: removed.id,
            });
            break;
          }
        }
        return;
      }

      if (type === 'whiteboard:clear') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can clear the whiteboard.' });
          return;
        }
        room.whiteboardItems = [];
        broadcastToRoom(room, { type: 'whiteboard:cleared', roomId: room.id });
        return;
      }

      // ─── Breakout Rooms ───
      if (type === 'breakout:create') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can create breakout rooms.' });
          return;
        }
        const roomCount =
          typeof msg.roomCount === 'number' && Number.isFinite(msg.roomCount)
            ? Math.max(2, Math.min(8, Math.round(msg.roomCount)))
            : 2;
        const durationMin =
          typeof msg.durationMinutes === 'number' && Number.isFinite(msg.durationMinutes)
            ? Math.max(0, Math.min(120, Math.round(msg.durationMinutes)))
            : 0;

        if (room.breakoutTimer) {
          clearTimeout(room.breakoutTimer);
          room.breakoutTimer = null;
        }

        const brRooms: BreakoutRoomInfo[] = Array.from({ length: roomCount }, (_, idx) => ({
          id: `br-${idx + 1}`,
          name: `Room ${idx + 1}`,
        }));

        const assignments: Record<string, string> = {};
        if (msg.assignments && typeof msg.assignments === 'object') {
          const validRoomIds = new Set(brRooms.map((r) => r.id));
          for (const [peerId, brId] of Object.entries(msg.assignments as Record<string, unknown>)) {
            if (room.peers.has(peerId) && typeof brId === 'string' && validRoomIds.has(brId)) {
              assignments[peerId] = brId;
            }
          }
        } else {
          // Auto-assign non-host participants evenly across rooms
          const peersList = Array.from(room.peers.values()).filter((p) => p.state.id !== meta.id);
          peersList.forEach((peer, idx) => {
            assignments[peer.state.id] = brRooms[idx % brRooms.length].id;
          });
        }

        const endsAt = durationMin > 0 ? Date.now() + durationMin * 60 * 1000 : null;
        room.breakoutState = {
          active: true,
          rooms: brRooms,
          assignments,
          endsAt,
          broadcastMessage: null,
        };

        for (const peer of room.peers.values()) {
          const assigned = assignments[peer.state.id] ?? null;
          peer.state.breakoutRoomId = assigned;
          broadcastToRoom(room, {
            type: 'peer:updated',
            roomId: room.id,
            participant: peer.state,
          });
        }

        if (endsAt) {
          room.breakoutTimer = setTimeout(() => {
            const current = rooms.get(room.id);
            if (current && current.breakoutState.active) {
              closeBreakoutRoomsForRoom(current);
            }
          }, durationMin * 60 * 1000);
          room.breakoutTimer.unref();
        }

        broadcastToRoom(room, {
          type: 'breakout:state',
          roomId: room.id,
          breakoutState: room.breakoutState,
        });
        return;
      }

      if (type === 'breakout:assign') {
        if (!canMod || !room.breakoutState.active) return;
        const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
        const target = room.peers.get(targetId);
        if (!target) return;
        const brId =
          typeof msg.breakoutRoomId === 'string' &&
          room.breakoutState.rooms.some((r) => r.id === msg.breakoutRoomId)
            ? msg.breakoutRoomId
            : null;
        if (brId) room.breakoutState.assignments[targetId] = brId;
        else delete room.breakoutState.assignments[targetId];
        target.state.breakoutRoomId = brId;
        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: target.state,
        });
        broadcastToRoom(room, {
          type: 'breakout:state',
          roomId: room.id,
          breakoutState: room.breakoutState,
        });
        return;
      }

      if (type === 'breakout:join') {
        if (!room.breakoutState.active) return;
        const brId =
          typeof msg.breakoutRoomId === 'string' &&
          room.breakoutState.rooms.some((r) => r.id === msg.breakoutRoomId)
            ? msg.breakoutRoomId
            : null;
        // Host/Co-Host can hop between any breakout room or main room; regular peers can return to Main or their assigned room
        if (!canMod && brId && room.breakoutState.assignments[meta.id] !== brId) {
          return;
        }
        selfPeer.state.breakoutRoomId = brId;
        broadcastToRoom(room, {
          type: 'peer:updated',
          roomId: room.id,
          participant: selfPeer.state,
        });
        return;
      }

      if (type === 'breakout:broadcast') {
        if (!canMod || !room.breakoutState.active) return;
        const text = sanitizeText(msg.text, 240);
        if (!text) return;
        const broadcastObj: BreakoutBroadcast = {
          text,
          senderName: selfPeer.state.name,
          timestamp: Date.now(),
        };
        room.breakoutState.broadcastMessage = broadcastObj;
        broadcastToRoom(room, {
          type: 'breakout:broadcast',
          roomId: room.id,
          breakoutBroadcast: broadcastObj,
        });
        return;
      }

      if (type === 'breakout:close') {
        if (!canMod) {
          safeSend(ws, { type: 'error', error: 'Only the host or co-host can close breakout rooms.' });
          return;
        }
        closeBreakoutRoomsForRoom(room);
        return;
      }

      // ─── YouTube / Video Watch Together ───
      if (type === 'watch:set') {
        const rawIncoming = msg.watchState;
        if (!rawIncoming || typeof rawIncoming !== 'object') return;
        const incoming = rawIncoming as Record<string, unknown>;
        if (!incoming.active) {
          room.watchState = createEmptyWatchState();
          broadcastToRoom(room, {
            type: 'watch:state',
            roomId: room.id,
            watchState: room.watchState,
          });
          return;
        }
        const rawUrl = typeof incoming.url === 'string' ? incoming.url.trim().slice(0, 500) : '';
        const ytId = extractYouTubeId(rawUrl);
        if (ytId) {
          room.watchState = {
            active: true,
            kind: 'youtube',
            url: rawUrl,
            videoId: ytId,
            title: sanitizeText(incoming.title, 100) || 'YouTube Video',
            isPlaying: true,
            currentTime: 0,
            updatedAt: Date.now(),
            updatedByName: selfPeer.state.name,
          };
        } else if (isSafeHttpsVideoUrl(rawUrl)) {
          room.watchState = {
            active: true,
            kind: 'video',
            url: rawUrl,
            title: sanitizeText(incoming.title, 100) || 'Shared Video',
            isPlaying: true,
            currentTime: 0,
            updatedAt: Date.now(),
            updatedByName: selfPeer.state.name,
          };
        } else {
          safeSend(ws, {
            type: 'error',
            error: 'Please enter a valid YouTube link or HTTPS video URL.',
          });
          return;
        }
        broadcastToRoom(room, {
          type: 'watch:state',
          roomId: room.id,
          watchState: room.watchState,
        });
        return;
      }

      if (type === 'watch:sync') {
        if (!room.watchState.active || !msg.watchState || typeof msg.watchState !== 'object') return;
        const incoming = msg.watchState as Record<string, unknown>;
        if (typeof incoming.isPlaying === 'boolean') {
          room.watchState.isPlaying = incoming.isPlaying;
        }
        if (typeof incoming.currentTime === 'number' && Number.isFinite(incoming.currentTime)) {
          room.watchState.currentTime = Math.max(0, Math.min(86400, incoming.currentTime));
        }
        room.watchState.updatedAt = Date.now();
        room.watchState.updatedByName = selfPeer.state.name;
        broadcastToRoom(room, {
          type: 'watch:state',
          roomId: room.id,
          watchState: room.watchState,
        });
        return;
      }

      // ─── Reactions ───
      if (type === 'reaction:send') {
        const kind = typeof msg.kind === 'string' ? msg.kind : '';
        if (!ALLOWED_REACTIONS.has(kind)) return;

        broadcastToRoom(room, {
          type: 'reaction:event',
          roomId: room.id,
          reaction: {
            id: crypto.randomUUID(),
            senderId: selfPeer.state.id,
            senderName: selfPeer.state.name,
            kind,
            timestamp: Date.now(),
          },
        });
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(ws, meta);
    });

    ws.on('error', () => {
      leaveCurrentRoom(ws, meta);
    });
  });

  if (isProduction) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Relay server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Relay server:', err);
  process.exit(1);
});
