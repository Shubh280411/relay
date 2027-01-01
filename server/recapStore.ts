import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const MAX_RECORDING_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_SAVED_RECAPS = 200;
const MAX_RECORDING_FILES = 40;

const RECAPS_BASE_DIR = path.resolve(process.cwd(), 'data', 'recaps');
const RECAPS_JSON_PATH = path.resolve(RECAPS_BASE_DIR, 'recaps.json');
export const RECORDINGS_DIR = path.resolve(RECAPS_BASE_DIR, 'recordings');

export const ALLOWED_RECORDING_TYPES: Record<string, string> = {
  'video/webm': 'webm',
  'audio/webm': 'webm',
  'video/mp4': 'mp4',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
};

export interface StoredTranscriptItem {
  id: string;
  timestamp: number;
  source: 'live' | 'upload';
  label: string;
  text: string;
}

export interface StoredMeetingSummary {
  headline: string;
  overview: string;
  keyTakeaways: string[];
  decisions: string[];
  actionItems: Array<{ owner: string; task: string; due?: string }>;
  followUpQuestions: string[];
}

export interface StoredRecordingMeta {
  recordingId: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  durationSec: number;
  ownerUid: string;
  createdAt: number;
}

export interface StoredRecapRecord {
  shareId: string;
  roomId: string;
  title: string;
  durationSec: number;
  participants: string[];
  summary: StoredMeetingSummary | null;
  transcript: StoredTranscriptItem[];
  createdAt: number;
  ownerUid: string;
  ownerName: string;
  recordingId?: string;
  recordingName?: string;
  recordingMimeType?: string;
  recordingSize?: number;
  recordingDurationSec?: number;
}

interface RecapStoreState {
  recaps: StoredRecapRecord[];
  recordings: StoredRecordingMeta[];
}

const recapsMap = new Map<string, StoredRecapRecord>();
const recordingsMap = new Map<string, StoredRecordingMeta>();
let saveTimer: NodeJS.Timeout | null = null;
let loaded = false;

function ensureDirs(): void {
  if (!fs.existsSync(RECAPS_BASE_DIR)) fs.mkdirSync(RECAPS_BASE_DIR, { recursive: true });
  if (!fs.existsSync(RECORDINGS_DIR)) fs.mkdirSync(RECORDINGS_DIR, { recursive: true });
}

export function resolveSafeRecordingPath(filename: string): string | null {
  if (!/^[a-f0-9-]+\.(webm|mp4|m4a|mp3|ogg|wav)$/i.test(filename)) return null;
  const resolved = path.resolve(RECORDINGS_DIR, filename);
  if (!resolved.startsWith(RECORDINGS_DIR + path.sep)) return null;
  return resolved;
}

export function loadRecapStore(): void {
  if (loaded) return;
  loaded = true;
  ensureDirs();
  try {
    if (!fs.existsSync(RECAPS_JSON_PATH)) return;
    if (!RECAPS_JSON_PATH.startsWith(RECAPS_BASE_DIR + path.sep)) return;
    const raw = fs.readFileSync(RECAPS_JSON_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<RecapStoreState>;
    if (Array.isArray(parsed.recaps)) {
      for (const item of parsed.recaps.slice(0, MAX_SAVED_RECAPS)) {
        if (item && typeof item.shareId === 'string' && item.shareId.length >= 12) {
          recapsMap.set(item.shareId, item);
        }
      }
    }
    if (Array.isArray(parsed.recordings)) {
      for (const rec of parsed.recordings) {
        if (rec && typeof rec.recordingId === 'string' && typeof rec.filename === 'string') {
          recordingsMap.set(rec.recordingId, rec);
        }
      }
    }
  } catch {
    // Ignore corrupted cache on boot
  }
}

function scheduleSave(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      ensureDirs();
      if (!RECAPS_JSON_PATH.startsWith(RECAPS_BASE_DIR + path.sep)) return;
      const payload: RecapStoreState = {
        recaps: Array.from(recapsMap.values())
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(0, MAX_SAVED_RECAPS),
        recordings: Array.from(recordingsMap.values()),
      };
      fs.writeFileSync(RECAPS_JSON_PATH, JSON.stringify(payload), 'utf8');
    } catch {
      // Ignore transient disk errors
    }
  }, 400);
  saveTimer.unref();
}

export function normalizeBaseMime(rawMime: unknown): string {
  if (typeof rawMime !== 'string') return '';
  return rawMime.split(';')[0].trim().toLowerCase();
}

export function generateShareId(): string {
  return crypto.randomBytes(16).toString('base64url');
}

export function registerRecordingMeta(meta: StoredRecordingMeta): void {
  loadRecapStore();
  recordingsMap.set(meta.recordingId, meta);
  // Keep disk bounded by removing oldest unreferenced recordings beyond cap
  if (recordingsMap.size > MAX_RECORDING_FILES) {
    const referenced = new Set<string>();
    for (const recap of recapsMap.values()) {
      if (recap.recordingId) referenced.add(recap.recordingId);
    }
    const sorted = Array.from(recordingsMap.values()).sort((a, b) => a.createdAt - b.createdAt);
    for (const candidate of sorted) {
      if (recordingsMap.size <= MAX_RECORDING_FILES) break;
      if (!referenced.has(candidate.recordingId)) {
        deleteRecordingFile(candidate.recordingId);
      }
    }
  }
  scheduleSave();
}

export function getRecordingMeta(recordingId: string): StoredRecordingMeta | null {
  loadRecapStore();
  return recordingsMap.get(recordingId) ?? null;
}

export function deleteRecordingFile(recordingId: string): void {
  loadRecapStore();
  const meta = recordingsMap.get(recordingId);
  if (!meta) return;
  recordingsMap.delete(recordingId);
  const filePath = resolveSafeRecordingPath(meta.filename);
  if (filePath && fs.existsSync(filePath)) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // Ignore unlink failure
    }
  }
  scheduleSave();
}

export function saveRecapRecord(record: StoredRecapRecord): void {
  loadRecapStore();
  recapsMap.set(record.shareId, record);
  if (recapsMap.size > MAX_SAVED_RECAPS) {
    const oldest = Array.from(recapsMap.values()).sort((a, b) => a.createdAt - b.createdAt)[0];
    if (oldest) {
      recapsMap.delete(oldest.shareId);
      if (oldest.recordingId) deleteRecordingFile(oldest.recordingId);
    }
  }
  scheduleSave();
}

export function getRecapByShareId(shareId: string): StoredRecapRecord | null {
  loadRecapStore();
  return recapsMap.get(shareId) ?? null;
}

export function listRecapsForOwner(ownerUid: string): StoredRecapRecord[] {
  loadRecapStore();
  return Array.from(recapsMap.values())
    .filter((item) => item.ownerUid === ownerUid)
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function deleteRecapRecord(shareId: string): boolean {
  loadRecapStore();
  const existing = recapsMap.get(shareId);
  if (!existing) return false;
  recapsMap.delete(shareId);
  if (existing.recordingId) {
    const stillUsed = Array.from(recapsMap.values()).some((r) => r.recordingId === existing.recordingId);
    if (!stillUsed) {
      deleteRecordingFile(existing.recordingId);
    }
  }
  scheduleSave();
  return true;
}

export function toPublicRecap(record: StoredRecapRecord) {
  return {
    shareId: record.shareId,
    roomId: record.roomId,
    title: record.title,
    durationSec: record.durationSec,
    participants: record.participants,
    summary: record.summary,
    transcript: record.transcript,
    createdAt: record.createdAt,
    ownerName: record.ownerName,
    ...(record.recordingId
      ? {
          recordingId: record.recordingId,
          recordingName: record.recordingName,
          recordingMimeType: record.recordingMimeType,
          recordingSize: record.recordingSize,
          recordingDurationSec: record.recordingDurationSec,
        }
      : {}),
  };
}
