/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import type {
  MeetingRecap,
  RecentMeeting,
  RoomSummary,
  ScheduledMeeting,
  VideoQualityPreset,
  VirtualBackgroundId,
} from './shared/types';
import {
  addScheduledMeeting,
  getRecentMeetings,
  getSavedAvatarUrl,
  getSavedDisplayName,
  getSavedMirrorVideo,
  getSavedQuality,
  getSavedTheme,
  getSavedVirtualBackground,
  getScheduledMeetings,
  removeRecentMeeting,
  removeScheduledMeeting,
  saveAvatarUrl,
  saveDisplayName,
  saveMirrorVideo,
  saveQuality,
  saveTheme,
  saveVirtualBackground,
  upsertRecentMeeting,
  type ThemeMode,
} from './lib/storage';
import { extractRoomId, formatElapsed } from './lib/format';
import { LandingView } from './components/LandingView';
import { PreJoinView } from './components/PreJoinView';
import { MeetingRoomView } from './components/MeetingRoomView';
import { RelayLogo } from './components/RelayLogo';
import { PostMeetingNotes } from './components/PostMeetingNotes';
import { AuthModal } from './components/AuthModal';
import { AdminPanel } from './components/AdminPanel';
import { SharedRecapView } from './components/SharedRecapView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { useAuth } from './contexts/AuthContext';
import {
  deleteCloudScheduledMeeting,
  listCloudScheduledMeetings,
  saveCloudScheduledMeeting,
} from './lib/scheduledMeetings';

type AppStage = 'landing' | 'prejoin' | 'room' | 'ended' | 'admin';

interface ActiveJoinPayload {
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
}

function setUrlRoomParam(roomId: string | null): void {
  const url = new URL(window.location.href);
  if (roomId) {
    url.searchParams.set('room', roomId);
    url.searchParams.delete('recap');
  } else {
    url.searchParams.delete('room');
  }
  window.history.replaceState({}, '', url.toString());
}

function getInitialRecapShareId(): string | null {
  try {
    const val = new URLSearchParams(window.location.search).get('recap')?.trim() || '';
    return /^[A-Za-z0-9_-]{12,64}$/.test(val) ? val : null;
  } catch {
    return null;
  }
}

function isAdminUrlRequested(): boolean {
  try {
    const path = window.location.pathname.toLowerCase();
    if (path === '/admin' || path === '/admin/') return true;
    const param = (new URLSearchParams(window.location.search).get('admin') || '').toLowerCase();
    return param === '1' || param === 'true';
  } catch {
    return false;
  }
}

function clearAdminFromUrl(): void {
  try {
    const url = new URL(window.location.href);
    if (url.pathname.toLowerCase() === '/admin' || url.pathname.toLowerCase() === '/admin/') {
      url.pathname = '/';
    }
    url.searchParams.delete('admin');
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history errors
  }
}

export default function App() {
  const [stage, setStage] = useState<AppStage>('landing');
  const [activeRoomId, setActiveRoomId] = useState<string>('');
  const [activeRoomTitle, setActiveRoomTitle] = useState<string>('HD Meeting');
  const [displayName, setDisplayName] = useState<string>(() => getSavedDisplayName());
  const [avatarUrl, setAvatarUrl] = useState<string>(() => getSavedAvatarUrl());
  const [quality, setQuality] = useState<VideoQualityPreset>(() => getSavedQuality());
  const [mirrorVideo, setMirrorVideo] = useState<boolean>(() => getSavedMirrorVideo());
  const [virtualBackground, setVirtualBackground] = useState<VirtualBackgroundId>(() =>
    getSavedVirtualBackground()
  );
  const [activePasscode, setActivePasscode] = useState<string>('');
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme());
  const [recentMeetings, setRecentMeetings] = useState<RecentMeeting[]>(() => getRecentMeetings());

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    saveTheme(theme);
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };
  const [scheduledMeetings, setScheduledMeetings] = useState<ScheduledMeeting[]>(() =>
    getScheduledMeetings()
  );
  const { user, authReady } = useAuth();
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMessage, setAuthModalMessage] = useState('');
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const [isCreatingRoom, setIsCreatingRoom] = useState(false);
  const [joinPayload, setJoinPayload] = useState<ActiveJoinPayload | null>(null);
  const [lastRecap, setLastRecap] = useState<MeetingRecap | null>(null);
  const [activeShareId, setActiveShareId] = useState<string | null>(() => getInitialRecapShareId());
  const [adminUrlActive, setAdminUrlActive] = useState<boolean>(() => isAdminUrlRequested());
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminCheckDone, setAdminCheckDone] = useState(false);

  // Sync display name from signed-in account
  useEffect(() => {
    if (user?.displayName) {
      setDisplayName(user.displayName);
      saveDisplayName(user.displayName);
    }
  }, [user]);

  // Verify admin access against the server (also records real registered users)
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setIsAdmin(false);
      setAdminCheckDone(true);
      setStage((prev) => (prev === 'admin' ? 'landing' : prev));
      return;
    }

    let cancelled = false;
    setAdminCheckDone(false);
    void (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/admin/me', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          if (!cancelled) {
            setIsAdmin(false);
            setAdminCheckDone(true);
          }
          return;
        }
        const data = (await res.json()) as { isAdmin?: boolean };
        if (!cancelled) {
          const allowed = Boolean(data.isAdmin);
          setIsAdmin(allowed);
          setAdminCheckDone(true);
          if (allowed && adminUrlActive) {
            setStage('admin');
          } else if (!allowed) {
            setStage((prev) => (prev === 'admin' ? 'landing' : prev));
          }
        }
      } catch {
        if (!cancelled) {
          setIsAdmin(false);
          setAdminCheckDone(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user, adminUrlActive]);

  // Cross-device sync of scheduled meetings from Firestore (plus one-time local migration)
  useEffect(() => {
    if (!authReady) return;
    if (!user?.uid) {
      setScheduledMeetings(getScheduledMeetings());
      return;
    }

    let cancelled = false;
    const uid = user.uid;
    void (async () => {
      try {
        const cloudList = await listCloudScheduledMeetings(uid);
        if (cancelled) return;

        const cloudIds = new Set(cloudList.map((m) => m.id));
        const localOnly = getScheduledMeetings().filter((m) => !cloudIds.has(m.id));
        let merged = [...cloudList];

        if (localOnly.length > 0) {
          const migrated = await Promise.all(
            localOnly.slice(0, 15).map((item) =>
              saveCloudScheduledMeeting(uid, item).catch(() => null)
            )
          );
          for (const saved of migrated) {
            if (saved && !cloudIds.has(saved.id)) {
              cloudIds.add(saved.id);
              merged.push(saved);
            }
          }
        }

        if (cancelled) return;
        merged.sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
        setScheduledMeetings(merged);
        try {
          window.localStorage.setItem('relay_scheduled_meetings', JSON.stringify(merged));
        } catch {
          // Ignore storage quota errors
        }
      } catch {
        // Keep local cache if offline or Firestore temporarily unavailable
        if (!cancelled) {
          setScheduledMeetings(getScheduledMeetings());
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid]);

  const requireAuth = (message: string, action: () => void): boolean => {
    if (user) return true;
    setAuthModalMessage(message);
    setPendingAction(() => action);
    setAuthModalOpen(true);
    return false;
  };

  // Support deep links (?room=abc-def-ghi) directly into Pre-Join — zero-friction guest join (no sign-in required)
  useEffect(() => {
    if (stage !== 'landing' || activeShareId) return;
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('room');
    if (fromUrl) {
      const normalized = extractRoomId(fromUrl);
      if (normalized.length >= 3) {
        setActiveRoomId(normalized);
        setActiveRoomTitle('');
        setActivePasscode('');
        setStage('prejoin');
      }
    }
  }, [stage, activeShareId]);

  const createRoomOnServer = async (
    title: string,
    passcode?: string,
    scheduleMeta?: { scheduledFor: string }
  ): Promise<RoomSummary> => {
    const cleanPasscode = passcode?.trim() || '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (user) {
      try {
        const token = await user.getIdToken();
        headers.Authorization = `Bearer ${token}`;
      } catch {
        // Proceed without token if unavailable
      }
    }
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        title,
        ...(cleanPasscode ? { passcode: cleanPasscode } : {}),
        ...(scheduleMeta ? { isScheduled: true, scheduledFor: scheduleMeta.scheduledFor } : {}),
      }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(data?.error || 'Failed to create meeting room');
    }
    const room = (await res.json()) as RoomSummary;
    if (room.hostToken) {
      try {
        window.sessionStorage.setItem(`relay:hostToken:${room.roomId}`, room.hostToken);
      } catch {
        // Ignore storage errors
      }
    }
    return room;
  };

  const runCreateAndEnterInstant = async (passcode?: string) => {
    setIsCreatingRoom(true);
    try {
      const cleanPasscode = passcode?.trim() || '';
      const room = await createRoomOnServer('Instant HD Meeting', cleanPasscode);
      setActiveRoomId(room.roomId);
      setActiveRoomTitle(room.title);
      setActivePasscode(cleanPasscode);
      setUrlRoomParam(room.roomId);
      setStage('prejoin');
    } finally {
      setIsCreatingRoom(false);
    }
  };

  const handleStartInstant = async (passcode?: string) => {
    if (
      !requireAuth('Sign in to start an instant HD meeting.', () => {
        void runCreateAndEnterInstant(passcode);
      })
    ) {
      return;
    }
    await runCreateAndEnterInstant(passcode);
  };

  const handleJoinRoom = (roomId: string, title?: string) => {
    // Zero-friction guest join: no sign-in required to join existing meetings
    setActiveShareId(null);
    setActiveRoomId(roomId);
    setActiveRoomTitle(title || 'HD Meeting');
    setActivePasscode('');
    setUrlRoomParam(roomId);
    setStage('prejoin');
  };

  const handleScheduleMeeting = async (
    title: string,
    scheduledFor: string,
    notes: string,
    passcode?: string
  ): Promise<ScheduledMeeting> => {
    if (!user) {
      setAuthModalMessage('Sign in to schedule a meeting.');
      setPendingAction(null);
      setAuthModalOpen(true);
      throw new Error('Please sign in first to schedule a meeting.');
    }
    const room = await createRoomOnServer(title, passcode, { scheduledFor });
    const entry: ScheduledMeeting = {
      id: `${room.roomId}-${Date.now()}`,
      roomId: room.roomId,
      title,
      scheduledFor,
      notes,
      createdAt: Date.now(),
      hasPasscode: Boolean(room.requiresPasscode),
    };
    const localUpdated = addScheduledMeeting(entry);
    setScheduledMeetings(localUpdated);
    try {
      const saved = await saveCloudScheduledMeeting(user.uid, entry);
      setScheduledMeetings((prev) => {
        const next = prev.map((item) => (item.id === entry.id ? saved : item));
        next.sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
        try {
          window.localStorage.setItem('relay_scheduled_meetings', JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
      return saved;
    } catch {
      // Already saved locally; next sign-in/refresh will retry syncing
      return entry;
    }
  };

  const handleAvatarChange = (nextUrl: string) => {
    setAvatarUrl(nextUrl);
    saveAvatarUrl(nextUrl);
  };

  const handlePreJoinSubmit = (payload: ActiveJoinPayload) => {
    saveDisplayName(payload.name);
    saveAvatarUrl(payload.avatarUrl || '');
    saveQuality(payload.quality);
    saveMirrorVideo(payload.mirrorVideo);
    saveVirtualBackground(payload.virtualBackground);
    setDisplayName(payload.name);
    setAvatarUrl(payload.avatarUrl || '');
    setQuality(payload.quality);
    setMirrorVideo(payload.mirrorVideo);
    setVirtualBackground(payload.virtualBackground);
    setActivePasscode(payload.passcode || '');
    setActiveRoomTitle(payload.title);
    setJoinPayload(payload);
    setRecentMeetings(
      upsertRecentMeeting({
        roomId: activeRoomId,
        title: payload.title,
        lastJoinedAt: Date.now(),
      })
    );
    setStage('room');
  };

  const handleLeaveMeeting = (recap: MeetingRecap) => {
    setLastRecap(recap);
    setJoinPayload(null);
    setActivePasscode('');
    setRecentMeetings(
      upsertRecentMeeting({
        roomId: activeRoomId,
        title: recap.title || activeRoomTitle || 'HD Meeting',
        lastJoinedAt: Date.now(),
        durationSec: recap.durationSec,
      })
    );
    setStage('ended');
  };

  const handleBackHome = () => {
    setJoinPayload(null);
    setLastRecap(null);
    setActivePasscode('');
    setUrlRoomParam(null);
    setStage('landing');
  };

  const handleCloseSharedRecap = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete('recap');
    window.history.replaceState({}, '', url.toString());
    setActiveShareId(null);
    setStage('landing');
  };

  if (activeShareId && stage === 'landing') {
    return (
      <SharedRecapView
        shareId={activeShareId}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onBack={handleCloseSharedRecap}
      />
    );
  }

  const handleCloseAdmin = () => {
    clearAdminFromUrl();
    setAdminUrlActive(false);
    setStage('landing');
  };

  if (adminUrlActive && (stage === 'landing' || stage === 'admin')) {
    if (!authReady || (user && !adminCheckDone)) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#f4f7fb] px-6 text-slate-700 dark:bg-[#070b14] dark:text-slate-300">
          <div className="glass-surface rounded-2xl px-8 py-6 text-center text-sm">
            Verifying administrator access…
          </div>
        </div>
      );
    }

    if (!user) {
      return (
        <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#f4f7fb] px-6 text-slate-900 dark:bg-[#070b14] dark:text-slate-100">
          <div className="glass-surface w-full max-w-md rounded-2xl p-8 text-center">
            <div className="mb-4 flex justify-center">
              <RelayLogo size="lg" showWordmark={false} />
            </div>
            <h1 className="text-xl font-bold tracking-tight">Admin Console</h1>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
              Sign in with an authorized administrator account to view live stats, users, and meetings.
            </p>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setAuthModalMessage('Sign in with your administrator email to open the Admin Console.');
                  setPendingAction(null);
                  setAuthModalOpen(true);
                }}
                className="min-h-[42px] w-full rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                Sign in as Administrator
              </button>
              <button
                type="button"
                onClick={handleCloseAdmin}
                className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-200 dark:hover:bg-[#283448]"
              >
                Back to Relay
              </button>
            </div>
          </div>
          <AuthModal
            open={authModalOpen}
            initialMessage={authModalMessage}
            onClose={() => {
              setAuthModalOpen(false);
              setPendingAction(null);
            }}
            onSuccess={() => {
              setAuthModalOpen(false);
            }}
          />
        </div>
      );
    }

    if (!isAdmin) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#f4f7fb] px-6 text-slate-900 dark:bg-[#070b14] dark:text-slate-100">
          <div className="glass-surface w-full max-w-md rounded-2xl p-8 text-center">
            <h1 className="text-xl font-bold tracking-tight">Access restricted</h1>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
              Your account ({user.email || 'signed in'}) does not have administrator access.
            </p>
            <button
              type="button"
              onClick={handleCloseAdmin}
              className="mt-6 min-h-[42px] w-full rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              Back to Relay
            </button>
          </div>
        </div>
      );
    }

    return (
      <AdminPanel
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onBack={handleCloseAdmin}
        onJoinRoom={(roomId, title) => {
          clearAdminFromUrl();
          setAdminUrlActive(false);
          handleJoinRoom(roomId, title);
        }}
      />
    );
  }

  if (stage === 'admin' && isAdmin) {
    return (
      <AdminPanel
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onBack={handleCloseAdmin}
        onJoinRoom={(roomId, title) => handleJoinRoom(roomId, title)}
      />
    );
  }

  if (stage === 'prejoin' && activeRoomId) {
    return (
      <PreJoinView
        roomId={activeRoomId}
        initialTitle={activeRoomTitle}
        initialName={displayName}
        initialAvatarUrl={avatarUrl}
        initialQuality={quality}
        initialVirtualBackground={virtualBackground}
        initialPasscode={activePasscode}
        mirrorVideo={mirrorVideo}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onBack={handleBackHome}
        onJoin={handlePreJoinSubmit}
      />
    );
  }

  if (stage === 'room' && activeRoomId && joinPayload) {
    return (
      <MeetingRoomView
        roomId={activeRoomId}
        initialTitle={joinPayload.title}
        name={joinPayload.name}
        avatarUrl={joinPayload.avatarUrl}
        initialAudioEnabled={joinPayload.audioEnabled}
        initialVideoEnabled={joinPayload.videoEnabled}
        initialQuality={joinPayload.quality}
        initialMirrorVideo={joinPayload.mirrorVideo}
        initialVirtualBackground={joinPayload.virtualBackground}
        initialPasscode={joinPayload.passcode || ''}
        initialStream={joinPayload.localStream}
        selectedAudioDeviceId={joinPayload.selectedAudioDeviceId}
        selectedVideoDeviceId={joinPayload.selectedVideoDeviceId}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onMirrorChange={(next) => {
          setMirrorVideo(next);
          saveMirrorVideo(next);
        }}
        onQualityPersist={(next) => {
          setQuality(next);
          saveQuality(next);
        }}
        onVirtualBackgroundPersist={(next) => {
          setVirtualBackground(next);
          saveVirtualBackground(next);
        }}
        onLeave={handleLeaveMeeting}
      />
    );
  }

  if (stage === 'ended') {
    const durationSec = lastRecap?.durationSec ?? 0;
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[#f4f7fb] px-6 py-10 text-center text-slate-900 dark:bg-[#070b14] dark:text-slate-100">
        <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
          <div className="animate-aurora-drift absolute -left-24 top-10 h-[380px] w-[380px] rounded-full bg-blue-400/20 blur-[100px] dark:bg-blue-600/20" />
          <div className="animate-aurora-drift-reverse absolute -right-24 bottom-10 h-[380px] w-[380px] rounded-full bg-indigo-400/18 blur-[110px] dark:bg-indigo-600/18" />
        </div>
        <div className="glass-surface animate-scale-in w-full max-w-xl rounded-2xl p-8">
          <div className="mb-4 flex justify-center">
            <RelayLogo size="lg" showWordmark={false} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            You left the meeting
          </h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            {lastRecap?.title || activeRoomTitle || 'HD Meeting'} ·{' '}
            <span className="font-mono tabular-nums">{formatElapsed(durationSec)}</span>
          </p>

          {lastRecap && (
            <PostMeetingNotes
              recap={lastRecap}
              onUpdateRecap={setLastRecap}
            />
          )}

          <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
            <button
              type="button"
              onClick={() => handleJoinRoom(activeRoomId, activeRoomTitle)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center whitespace-nowrap rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              Rejoin Room
            </button>
            <button
              type="button"
              onClick={handleBackHome}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-100 dark:hover:bg-[#283448]"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <LandingView
        recentMeetings={recentMeetings}
        scheduledMeetings={scheduledMeetings}
        isCreatingRoom={isCreatingRoom}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenAuth={() => {
          setAuthModalMessage('');
          setPendingAction(null);
          setAuthModalOpen(true);
        }}
        onStartInstant={(passcode) => void handleStartInstant(passcode)}
        onJoinRoom={handleJoinRoom}
        onScheduleMeeting={handleScheduleMeeting}
        onDeleteRecent={(id) => setRecentMeetings(removeRecentMeeting(id))}
        onDeleteScheduled={(id) => {
          const target = scheduledMeetings.find((m) => m.id === id);
          setScheduledMeetings(removeScheduledMeeting(id));
          if (user?.uid) {
            void deleteCloudScheduledMeeting(user.uid, id).catch(() => undefined);
          }
          if (user && target?.roomId) {
            void user
              .getIdToken()
              .then((token) =>
                fetch(`/api/rooms/scheduled/${encodeURIComponent(target.roomId)}`, {
                  method: 'DELETE',
                  headers: { Authorization: `Bearer ${token}` },
                })
              )
              .catch(() => undefined);
          }
        }}
        avatarUrl={avatarUrl}
        onAvatarChange={handleAvatarChange}
      />
      <AuthModal
        open={authModalOpen}
        initialMessage={authModalMessage}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingAction(null);
        }}
        onSuccess={() => {
          const action = pendingAction;
          setPendingAction(null);
          if (action) action();
        }}
      />
      <OfflineIndicator />
    </>
  );
}
