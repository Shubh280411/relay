import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import type { ScheduledMeeting } from '../shared/types';
import { db, handleFirestoreError, OperationType } from './firebase';

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return cleaned.length >= 1 ? cleaned : `sched-${Date.now()}`;
}

function sanitizeRoomId(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 48);
  return cleaned.length >= 3 ? cleaned : 'meeting-room';
}

export async function listCloudScheduledMeetings(userId: string): Promise<ScheduledMeeting[]> {
  const path = `users/${userId}/scheduledMeetings`;
  try {
    const q = query(
      collection(db, 'users', userId, 'scheduledMeetings'),
      orderBy('scheduledFor', 'asc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const createdAtVal = data.createdAt as Timestamp | undefined;
      return {
        id: d.id,
        roomId: String(data.roomId || ''),
        title: String(data.title || 'Scheduled Meeting'),
        scheduledFor: String(data.scheduledFor || ''),
        notes: String(data.notes || ''),
        hasPasscode: Boolean(data.hasPasscode),
        createdAt: createdAtVal?.toMillis ? createdAtVal.toMillis() : Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCloudScheduledMeeting(
  userId: string,
  entry: ScheduledMeeting
): Promise<ScheduledMeeting> {
  const docId = sanitizeDocId(entry.id);
  const path = `users/${userId}/scheduledMeetings/${docId}`;
  const baseFields = {
    ownerId: userId,
    roomId: sanitizeRoomId(entry.roomId),
    title: (entry.title || 'Scheduled Meeting').trim().slice(0, 120) || 'Scheduled Meeting',
    scheduledFor: (entry.scheduledFor || '').trim().slice(0, 64) || new Date().toISOString().slice(0, 16),
    notes: (entry.notes || '').trim().slice(0, 1000),
    hasPasscode: Boolean(entry.hasPasscode),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'users', userId, 'scheduledMeetings', docId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, baseFields);
    } else {
      await setDoc(ref, {
        ...baseFields,
        createdAt: serverTimestamp(),
      });
    }
    return {
      id: docId,
      roomId: baseFields.roomId,
      title: baseFields.title,
      scheduledFor: baseFields.scheduledFor,
      notes: baseFields.notes,
      hasPasscode: baseFields.hasPasscode,
      createdAt: entry.createdAt || Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteCloudScheduledMeeting(
  userId: string,
  meetingId: string
): Promise<void> {
  const docId = sanitizeDocId(meetingId);
  const path = `users/${userId}/scheduledMeetings/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'scheduledMeetings', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
