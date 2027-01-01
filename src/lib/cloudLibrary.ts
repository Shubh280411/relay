import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import type { MeetingActionItem, MeetingRecap, SavedMeetingRecord } from '../shared/types';
import { buildTranscriptText } from './notesExport';
import { db, handleFirestoreError, OperationType } from './firebase';

function formatActionItemLine(item: MeetingActionItem): string {
  const base = `${(item.owner || 'Team').trim()}: ${(item.task || '').trim()}`;
  return item.due?.trim() ? `${base} (${item.due.trim()})` : base;
}

function parseActionItemLine(line: string): MeetingActionItem {
  const colonIdx = line.indexOf(':');
  if (colonIdx === -1) {
    return { owner: 'Team', task: line.trim() };
  }
  const owner = line.slice(0, colonIdx).trim() || 'Team';
  let rest = line.slice(colonIdx + 1).trim();
  let due: string | undefined;
  const dueMatch = rest.match(/\(([^)]{1,60})\)\s*$/);
  if (dueMatch) {
    due = dueMatch[1].trim();
    rest = rest.slice(0, dueMatch.index).trim();
  }
  return { owner, task: rest, ...(due ? { due } : {}) };
}

export async function saveMeetingToCloud(
  userId: string,
  recap: MeetingRecap
): Promise<string> {
  const cleanRoomId =
    recap.roomId.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 48) || 'meeting-room';
  const safeRoomId = cleanRoomId.length >= 3 ? cleanRoomId : 'meeting-room';
  const transcriptText = buildTranscriptText(recap.transcript).slice(0, 48_000);
  const path = `users/${userId}/meetings`;

  const payload = {
    ownerId: userId,
    roomId: safeRoomId,
    title: (recap.title || 'HD Meeting').trim().slice(0, 120) || 'HD Meeting',
    durationSec: Math.max(0, Math.min(604800, Math.round(recap.durationSec || 0))),
    participants: (recap.participants || [])
      .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      .map((p) => p.trim().slice(0, 64))
      .slice(0, 50),
    headline: (recap.summary?.headline || '').trim().slice(0, 200),
    overview: (recap.summary?.overview || '').trim().slice(0, 2000),
    keyTakeaways: (recap.summary?.keyTakeaways || [])
      .map((s) => s.trim().slice(0, 500))
      .filter(Boolean)
      .slice(0, 20),
    decisions: (recap.summary?.decisions || [])
      .map((s) => s.trim().slice(0, 500))
      .filter(Boolean)
      .slice(0, 20),
    actionItems: (recap.summary?.actionItems || [])
      .map(formatActionItemLine)
      .map((s) => s.slice(0, 400))
      .filter(Boolean)
      .slice(0, 25),
    followUpQuestions: (recap.summary?.followUpQuestions || [])
      .map((s) => s.trim().slice(0, 400))
      .filter(Boolean)
      .slice(0, 15),
    transcriptText,
    chatCount: Math.max(0, Math.min(5000, recap.chatMessages?.length || 0)),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const docRef = await addDoc(collection(db, 'users', userId, 'meetings'), payload);
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listCloudMeetings(userId: string): Promise<SavedMeetingRecord[]> {
  const path = `users/${userId}/meetings`;
  try {
    const q = query(
      collection(db, 'users', userId, 'meetings'),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const createdAtVal = data.createdAt as Timestamp | undefined;
      const actionLines = Array.isArray(data.actionItems) ? data.actionItems : [];
      return {
        id: d.id,
        ownerId: String(data.ownerId || userId),
        roomId: String(data.roomId || ''),
        title: String(data.title || 'HD Meeting'),
        durationSec: typeof data.durationSec === 'number' ? data.durationSec : 0,
        participants: Array.isArray(data.participants) ? data.participants.map(String) : [],
        headline: String(data.headline || ''),
        overview: String(data.overview || ''),
        keyTakeaways: Array.isArray(data.keyTakeaways) ? data.keyTakeaways.map(String) : [],
        decisions: Array.isArray(data.decisions) ? data.decisions.map(String) : [],
        actionItems: actionLines.map((item) =>
          typeof item === 'string' ? parseActionItemLine(item) : { owner: 'Team', task: '' }
        ),
        followUpQuestions: Array.isArray(data.followUpQuestions)
          ? data.followUpQuestions.map(String)
          : [],
        transcriptText: String(data.transcriptText || ''),
        chatCount: typeof data.chatCount === 'number' ? data.chatCount : 0,
        createdAtMs: createdAtVal?.toMillis ? createdAtVal.toMillis() : Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteCloudMeeting(userId: string, meetingId: string): Promise<void> {
  const path = `users/${userId}/meetings/${meetingId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'meetings', meetingId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
