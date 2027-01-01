import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  Hand,
  History,
  Lock,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  Video,
  VideoOff,
  AlertCircle,
} from 'lucide-react';
import type { AdminLiveMember, AdminLiveRoom, AdminOverview } from '../shared/types';
import { pickDemoNames, type DemoNameRegion } from '../data/demoNames';
import { pickDemoAvatarUrl } from '../data/avatarPresets';
import { useAuth } from '../contexts/AuthContext';
import type { ThemeMode } from '../lib/storage';
import { extractRoomId, formatElapsed } from '../lib/format';
import { RelayLogo } from './RelayLogo';
import { ThemeToggle } from './ThemeToggle';
import { AvatarCircle } from './AvatarCircle';

interface AdminRoomLookup extends AdminLiveRoom {
  exists: boolean;
}

type AdminTab = 'live' | 'scheduled' | 'users' | 'history' | 'bans' | 'demo';

const MAX_DEMO_BATCH = 100;
const MAX_ROOM_CAPACITY = 200;

interface AdminPanelProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onBack: () => void;
  onJoinRoom: (roomId: string, title?: string) => void;
}

function formatDateTime(ts: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  theme,
  onToggleTheme,
  onBack,
  onJoinRoom,
}) => {
  const { user } = useAuth();
  const [tab, setTab] = useState<AdminTab>('live');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Confirmations (no window.confirm)
  const [confirmEndRoomId, setConfirmEndRoomId] = useState<string | null>(null);
  const [confirmClearAllDemo, setConfirmClearAllDemo] = useState(false);

  // Ban form
  const [banTargetId, setBanTargetId] = useState('');
  const [banLabel, setBanLabel] = useState('');
  const [banReason, setBanReason] = useState('');
  const [isBanning, setIsBanning] = useState(false);

  // Add Demo Members form
  const [demoRoomInput, setDemoRoomInput] = useState<string>('');
  const [demoRoomTitle, setDemoRoomTitle] = useState('Global Demo Town Hall');
  const [demoRegion, setDemoRegion] = useState<DemoNameRegion | 'custom'>('mixed');
  const [demoCount, setDemoCount] = useState<number>(6);
  const [demoCustomNames, setDemoCustomNames] = useState('');
  const [demoPutOnStage, setDemoPutOnStage] = useState(true);
  const [demoRaiseHands, setDemoRaiseHands] = useState(true);
  const [demoUseAvatars, setDemoUseAvatars] = useState(true);
  const [isAddingDemo, setIsAddingDemo] = useState(false);
  const [lastDemoRoom, setLastDemoRoom] = useState<{ roomId: string; title: string } | null>(null);
  const [lookedUpRoom, setLookedUpRoom] = useState<AdminRoomLookup | null>(null);
  const [isLookingUpRoom, setIsLookingUpRoom] = useState(false);
  const [lookupError, setLookupError] = useState('');

  const noticeTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((text: string) => {
    setNotice(text);
    setError('');
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(''), 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const authFetch = useCallback(
    async (path: string, init?: RequestInit): Promise<Response> => {
      if (!user) throw new Error('Please sign in as an administrator.');
      const token = await user.getIdToken();
      return fetch(path, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(init?.headers || {}),
          Authorization: `Bearer ${token}`,
        },
      });
    },
    [user]
  );

  const fetchOverview = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await authFetch('/api/admin/overview');
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          throw new Error(data?.error || 'Could not load admin dashboard.');
        }
        const data = (await res.json()) as AdminOverview;
        setOverview(data);
        setLastUpdatedAt(Date.now());
        setError('');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not load admin dashboard.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [authFetch]
  );

  useEffect(() => {
    void fetchOverview(false);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchOverview(true);
      }
    }, 5000);
    return () => window.clearInterval(interval);
  }, [fetchOverview]);

  const handleCopy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(value);
      window.setTimeout(() => setCopiedId((prev) => (prev === value ? null : prev)), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleBanSubmit = async (event?: React.FormEvent, preset?: { targetId: string; label: string; reason: string }) => {
    event?.preventDefault();
    const targetId = (preset?.targetId ?? banTargetId).trim();
    const label = (preset?.label ?? banLabel).trim();
    const reason = (preset?.reason ?? banReason).trim() || 'Banned by administrator';

    if (!targetId) {
      setError('Enter a valid user or client ID to ban.');
      return;
    }

    setIsBanning(true);
    try {
      const res = await authFetch('/api/admin/bans', {
        method: 'POST',
        body: JSON.stringify({ targetId, label: label || targetId, reason }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; kickedCount?: number } | null;
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to ban ID.');
      }
      if (!preset) {
        setBanTargetId('');
        setBanLabel('');
        setBanReason('');
      }
      const kickedSuffix =
        data?.kickedCount && data.kickedCount > 0
          ? ` Kicked from ${data.kickedCount} active session${data.kickedCount > 1 ? 's' : ''}.`
          : '';
      showNotice(`Banned ${label || targetId}.${kickedSuffix}`);
      await fetchOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to ban ID.');
    } finally {
      setIsBanning(false);
    }
  };

  const handleQuickBanMember = (member: AdminLiveMember) => {
    const idToBan = member.clientToken || member.id;
    setTab('bans');
    setBanTargetId(idToBan);
    setBanLabel(member.name);
    setBanReason('');
    setNotice('');
    setError('');
  };

  const handleUnban = async (targetId: string, label: string) => {
    try {
      const res = await authFetch(`/api/admin/bans/${encodeURIComponent(targetId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || 'Failed to remove ban.');
      }
      showNotice(`Unbanned ${label}.`);
      await fetchOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove ban.');
    }
  };

  const handleEndRoom = async (room: AdminLiveRoom) => {
    try {
      const res = await authFetch(`/api/admin/meetings/${encodeURIComponent(room.roomId)}/end`, {
        method: 'POST',
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || 'Failed to end meeting.');
      }
      setConfirmEndRoomId(null);
      showNotice(`Ended "${room.title}" (${room.roomId}).`);
      await fetchOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to end meeting.');
    }
  };

  const handleClearRoomDemo = async (room: AdminLiveRoom) => {
    try {
      const res = await authFetch(
        `/api/admin/meetings/${encodeURIComponent(room.roomId)}/test-members`,
        { method: 'DELETE' }
      );
      const data = (await res.json().catch(() => null)) as { error?: string; removedCount?: number } | null;
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to clear demo members.');
      }
      showNotice(`Removed ${data?.removedCount ?? 0} demo member(s) from "${room.title}".`);
      await fetchOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear demo members.');
    }
  };

  const handleClearAllDemo = async () => {
    try {
      const res = await authFetch('/api/admin/test-members', { method: 'DELETE' });
      const data = (await res.json().catch(() => null)) as { error?: string; removedCount?: number } | null;
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to remove demo members.');
      }
      setConfirmClearAllDemo(false);
      showNotice(`Removed ${data?.removedCount ?? 0} demo member(s) across all rooms.`);
      await fetchOverview(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove demo members.');
    }
  };

  const fetchRoomLookup = useCallback(
    async (rawInput: string) => {
      const normalized = extractRoomId(rawInput);
      if (!normalized || normalized.length < 3) {
        setLookupError('Enter a valid room ID or link (at least 3 characters).');
        setLookedUpRoom(null);
        return;
      }
      setIsLookingUpRoom(true);
      setLookupError('');
      try {
        const res = await authFetch(`/api/admin/rooms/${encodeURIComponent(normalized)}`);
        const data = (await res.json().catch(() => null)) as (AdminRoomLookup & { error?: string }) | null;
        if (!res.ok || !data) {
          throw new Error(data?.error || 'Could not inspect room.');
        }
        setLookedUpRoom(data);
        setDemoRoomInput(data.roomId);
      } catch (err) {
        setLookupError(err instanceof Error ? err.message : 'Could not inspect room.');
        setLookedUpRoom(null);
      } finally {
        setIsLookingUpRoom(false);
      }
    },
    [authFetch]
  );

  const handleAddDemoMembers = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanedInput = demoRoomInput.trim();
    const normalized = cleanedInput ? extractRoomId(cleanedInput) : '';
    const targetRoom = normalized && normalized.length >= 3 ? normalized : '__new__';

    if (cleanedInput && targetRoom === '__new__') {
      setError('Enter a valid room ID (at least 3 characters), or leave it blank to create a new room.');
      return;
    }

    const existingNames = new Set<string>();
    if (targetRoom !== '__new__') {
      const match =
        (lookedUpRoom?.roomId === targetRoom ? lookedUpRoom : null) ||
        overview?.liveRooms.find((r) => r.roomId === targetRoom);
      match?.members.forEach((m) => existingNames.add(m.name.toLowerCase()));
    }

    let names: string[];
    if (demoRegion === 'custom') {
      names = demoCustomNames
        .split(/[\n,;]+/)
        .map((n) => n.trim())
        .filter(Boolean)
        .slice(0, MAX_DEMO_BATCH);
      if (names.length === 0) {
        setError('Please enter at least one custom name.');
        return;
      }
    } else {
      const safeCount = Math.min(MAX_DEMO_BATCH, Math.max(1, Number(demoCount) || 1));
      names = pickDemoNames(safeCount, demoRegion, existingNames);
    }

    const existingOffset = existingNames.size;
    const avatars = demoUseAvatars
      ? names.map((_, idx) => pickDemoAvatarUrl(existingOffset + idx))
      : [];

    setIsAddingDemo(true);
    try {
      const res = await authFetch(
        `/api/admin/meetings/${encodeURIComponent(targetRoom)}/test-members`,
        {
          method: 'POST',
          body: JSON.stringify({
            roomTitle: demoRoomTitle.trim() || 'Demo Test Room',
            names,
            ...(demoUseAvatars ? { avatars } : {}),
            putOnStage: demoPutOnStage,
            raiseSomeHands: demoRaiseHands,
          }),
        }
      );
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        roomId?: string;
        title?: string;
        addedCount?: number;
      } | null;
      if (!res.ok || !data?.roomId) {
        throw new Error(data?.error || 'Could not add demo members.');
      }
      setLastDemoRoom({ roomId: data.roomId, title: data.title || 'Demo Test Room' });
      setDemoRoomInput(data.roomId);
      if (demoRegion === 'custom') setDemoCustomNames('');
      showNotice(`Added ${data.addedCount ?? names.length} Demo member(s) to "${data.title || data.roomId}".`);
      await Promise.all([fetchOverview(true), fetchRoomLookup(data.roomId)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add demo members.');
    } finally {
      setIsAddingDemo(false);
    }
  };

  const filteredLiveRooms = useMemo(() => {
    const rooms = overview?.liveRooms ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      (room) =>
        room.title.toLowerCase().includes(q) ||
        room.roomId.toLowerCase().includes(q) ||
        room.members.some(
          (m) => m.name.toLowerCase().includes(q) || m.clientToken.toLowerCase().includes(q)
        )
    );
  }, [overview?.liveRooms, searchQuery]);

  const filteredHistory = useMemo(() => {
    const history = overview?.pastMeetings ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.roomId.toLowerCase().includes(q) ||
        item.attendeeNames.some((n) => n.toLowerCase().includes(q))
    );
  }, [overview?.pastMeetings, searchQuery]);

  const filteredScheduled = useMemo(() => {
    const list = overview?.scheduledMeetings ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.roomId.toLowerCase().includes(q) ||
        m.hostName.toLowerCase().includes(q) ||
        m.hostEmail.toLowerCase().includes(q)
    );
  }, [overview?.scheduledMeetings, searchQuery]);

  const filteredUsers = useMemo(() => {
    const list = overview?.registeredUsers ?? [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
    );
  }, [overview?.registeredUsers, searchQuery]);

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#f4f7fb] text-slate-900 dark:bg-[#070b14] dark:text-slate-100">
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="animate-aurora-drift absolute -left-32 -top-24 h-[420px] w-[420px] rounded-full bg-blue-400/18 blur-[100px] dark:bg-blue-600/18" />
        <div className="animate-aurora-drift-reverse absolute -right-24 top-32 h-[380px] w-[380px] rounded-full bg-indigo-400/15 blur-[110px] dark:bg-indigo-600/15" />
      </div>

      {/* Top Header */}
      <header className="glass-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3.5">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:hover:bg-[#1e2736]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Back</span>
            </button>
            <RelayLogo size="sm" showWordmark={false} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <Shield className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                <h1 className="truncate text-sm font-bold tracking-tight text-slate-900 sm:text-base dark:text-white">
                  Admin Console
                </h1>
              </div>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {user?.email || 'Administrator'}
                {lastUpdatedAt ? ` · Updated ${formatDateTime(lastUpdatedAt)}` : ''}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchOverview(true)}
              disabled={refreshing}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:hover:bg-[#1e2736]"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-8">
        {/* Inline Alerts */}
        {error && (
          <div
            role="alert"
            className="mb-5 flex items-center gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-500/30 dark:bg-red-950/40 dark:text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div
            role="status"
            className="mb-5 flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {/* KPI Grid */}
        <section className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
          <div className="glass-surface rounded-2xl p-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Radio className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <span>Live meetings</span>
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {overview?.liveMeetingsCount ?? '—'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Active right now</p>
          </div>

          <div className="glass-surface rounded-2xl p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Live members</p>
            <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-blue-700 dark:text-blue-400">
              {overview?.liveMembersCount ?? '—'}
            </p>
            <p className="mt-1 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
              {overview
                ? `${overview.liveRealMembersCount} real · ${overview.liveDemoMembersCount} demo`
                : 'Loading…'}
            </p>
          </div>

          <div className="glass-surface rounded-2xl p-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <UserCheck className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" aria-hidden="true" />
              <span>Registered users</span>
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {overview?.registeredUsersCount ?? '—'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Signed-in accounts</p>
          </div>

          <div className="glass-surface rounded-2xl p-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Calendar className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" aria-hidden="true" />
              <span>Scheduled</span>
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {overview?.scheduledMeetingsCount ?? '—'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Upcoming saved</p>
          </div>

          <div className="glass-surface rounded-2xl p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total meetings</p>
            <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {overview?.totalMeetingsHeld ?? '—'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              {overview ? `${overview.totalUniqueAttendees} unique guests` : 'Live + history'}
            </p>
          </div>

          <div className="glass-surface rounded-2xl p-4">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Banned IDs</p>
            <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-red-700 dark:text-red-400">
              {overview?.bannedCount ?? '—'}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Blocked from joining</p>
          </div>
        </section>

        {/* Navigation Tabs + Search */}
        <div className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white/80 p-1 dark:border-white/10 dark:bg-[#131a26]/80">
            {(
              [
                { id: 'live', label: `Live (${overview?.liveMeetingsCount ?? 0})`, icon: Users },
                { id: 'scheduled', label: `Scheduled (${overview?.scheduledMeetingsCount ?? 0})`, icon: Calendar },
                { id: 'users', label: `Users (${overview?.registeredUsersCount ?? 0})`, icon: UserCheck },
                { id: 'history', label: 'History', icon: History },
                { id: 'bans', label: `Bans (${overview?.bannedCount ?? 0})`, icon: Ban },
                { id: 'demo', label: 'Add Demo Members', icon: UserPlus },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex min-h-[36px] items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === id
                    ? 'bg-blue-700 text-white shadow-sm dark:bg-blue-600'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {(tab === 'live' || tab === 'scheduled' || tab === 'users' || tab === 'history') && (
            <div className="relative w-full lg:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  tab === 'users'
                    ? 'Search name, email, or UID…'
                    : 'Search room, code, or member…'
                }
                className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
              />
            </div>
          )}
        </div>

        {/* Loading skeleton */}
        {loading && !overview ? (
          <div className="glass-surface mt-6 rounded-2xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Loading live meetings and analytics…
          </div>
        ) : null}

        {/* TAB 1: Overview & Live */}
        {tab === 'live' && overview && (
          <section className="mt-6 space-y-4">
            {filteredLiveRooms.length === 0 ? (
              <div className="glass-surface rounded-2xl p-10 text-center">
                <Users className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                  {searchQuery ? 'No live meetings match your search' : 'No live meetings right now'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Active rooms and every member’s name appear here automatically every 5 seconds.
                </p>
              </div>
            ) : (
              filteredLiveRooms.map((room) => (
                <article key={room.roomId} className="glass-surface overflow-hidden rounded-2xl">
                  <div className="flex flex-col gap-3 border-b border-slate-200/80 bg-slate-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="truncate text-base font-bold text-slate-900 dark:text-white">
                          {room.title}
                        </h2>
                        <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                          {room.roomId}
                        </span>
                        {room.isRecording && (
                          <span className="inline-flex items-center gap-1 rounded bg-red-600/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-red-700 dark:bg-red-500/20 dark:text-red-300">
                            <span className="h-1.5 w-1.5 rounded-full bg-red-600 dark:bg-red-400" />
                            REC
                          </span>
                        )}
                        {room.isLocked && (
                          <span className="inline-flex items-center gap-1 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-white/10 dark:text-slate-300">
                            <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                            Locked
                          </span>
                        )}
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        <span>
                          Started {formatDateTime(room.startedAt)}
                        </span>
                        <span>
                          {room.realMemberCount} real
                          {room.demoMemberCount > 0 ? ` · ${room.demoMemberCount} demo` : ''}
                          {room.waitingCount > 0 ? ` · ${room.waitingCount} waiting` : ''}
                        </span>
                        <span>Peak {room.peakMembers}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onJoinRoom(room.roomId, room.title)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                      >
                        <span>Join</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>

                      {room.demoMemberCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleClearRoomDemo(room)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Clear Demo</span>
                        </button>
                      )}

                      {confirmEndRoomId === room.roomId ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleEndRoom(room)}
                            className="inline-flex min-h-[34px] items-center rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                          >
                            Confirm End
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmEndRoomId(null)}
                            className="inline-flex min-h-[34px] items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-200"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmEndRoomId(room.roomId)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-500/30 dark:bg-transparent dark:text-red-400 dark:hover:bg-red-950/40"
                        >
                          <span>End</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Members List */}
                  {room.members.length === 0 ? (
                    <p className="px-5 py-4 text-xs text-slate-500 dark:text-slate-400">
                      Only waiting-room guests currently in this room.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[620px] border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200/70 text-[11px] uppercase tracking-wide text-slate-500 dark:border-white/10 dark:text-slate-400">
                            <th className="px-5 py-2.5 font-semibold">Member</th>
                            <th className="px-4 py-2.5 font-semibold">Role</th>
                            <th className="px-4 py-2.5 font-semibold">Media</th>
                            <th className="px-4 py-2.5 font-semibold">Client ID</th>
                            <th className="px-5 py-2.5 text-right font-semibold">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
                          {room.members.map((member) => (
                            <tr
                              key={member.id}
                              className="hover:bg-slate-50/70 dark:hover:bg-white/[0.03]"
                            >
                              <td className="px-5 py-2.5">
                                <div className="flex items-center gap-2.5">
                                  <AvatarCircle
                                    name={member.name}
                                    color={member.isSimulated ? '#b45309' : '#1d4ed8'}
                                    avatarUrl={member.avatarUrl}
                                    className="h-7 w-7 text-[10px]"
                                  />
                                  <span className="font-medium text-slate-900 dark:text-slate-100">
                                    {member.name}
                                  </span>
                                  {member.isSimulated && (
                                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                                      Demo
                                    </span>
                                  )}
                                  {member.handRaised && (
                                    <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
                                      <Hand className="h-3 w-3" aria-hidden="true" />
                                      Hand
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2.5 capitalize text-slate-600 dark:text-slate-300">
                                {member.role}
                                {!member.onStage ? ' (Audience)' : ''}
                              </td>
                              <td className="px-4 py-2.5">
                                <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
                                  {member.audioEnabled ? (
                                    <Mic className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-label="Mic on" />
                                  ) : (
                                    <MicOff className="h-3.5 w-3.5 text-slate-400" aria-label="Mic muted" />
                                  )}
                                  {member.videoEnabled ? (
                                    <Video className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-label="Camera on" />
                                  ) : (
                                    <VideoOff className="h-3.5 w-3.5 text-slate-400" aria-label="Camera off" />
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(member.clientToken)}
                                  title="Copy ID"
                                  className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-400"
                                >
                                  <span>
                                    {member.clientToken.length > 16
                                      ? `${member.clientToken.slice(0, 14)}…`
                                      : member.clientToken}
                                  </span>
                                  <Copy className="h-3 w-3" aria-hidden="true" />
                                  {copiedId === member.clientToken && (
                                    <span className="font-sans text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                                      Copied
                                    </span>
                                  )}
                                </button>
                              </td>
                              <td className="px-5 py-2.5 text-right">
                                {!member.isSimulated ? (
                                  <button
                                    type="button"
                                    onClick={() => handleQuickBanMember(member)}
                                    className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-white px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50 dark:border-red-500/30 dark:bg-transparent dark:text-red-400 dark:hover:bg-red-950/40"
                                  >
                                    <Ban className="h-3 w-3" aria-hidden="true" />
                                    <span>Ban ID</span>
                                  </button>
                                ) : (
                                  <span className="text-[11px] text-slate-400">Simulated</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </article>
              ))
            )}
          </section>
        )}

        {/* TAB: Scheduled Meetings */}
        {tab === 'scheduled' && overview && (
          <section className="glass-surface mt-6 overflow-hidden rounded-2xl">
            {filteredScheduled.length === 0 ? (
              <div className="p-10 text-center">
                <Calendar className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                  {searchQuery ? 'No scheduled meetings match your search' : 'No scheduled meetings yet'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Meetings scheduled by hosts appear here automatically in real time.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wide text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
                      <th className="px-5 py-3 font-semibold">Meeting</th>
                      <th className="px-4 py-3 font-semibold">Scheduled For</th>
                      <th className="px-4 py-3 font-semibold">Host</th>
                      <th className="px-5 py-3 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.08]">
                    {filteredScheduled.map((item) => (
                      <tr key={item.roomId} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {item.title}
                            </span>
                            {item.hasPasscode && (
                              <Lock className="h-3 w-3 text-blue-600 dark:text-blue-400" aria-label="PIN protected" />
                            )}
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {item.roomId}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-slate-700 dark:text-slate-300">
                          {new Date(item.scheduledFor).toLocaleString()}
                        </td>
                        <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                          <p className="font-medium text-slate-900 dark:text-slate-100">{item.hostName || 'Host'}</p>
                          {item.hostEmail && (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.hostEmail}</p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => onJoinRoom(item.roomId, item.title)}
                            className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-blue-700 px-3 py-1 text-[11px] font-medium text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                          >
                            <span>Open</span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB: Registered Users */}
        {tab === 'users' && overview && (
          <section className="glass-surface mt-6 overflow-hidden rounded-2xl">
            {filteredUsers.length === 0 ? (
              <div className="p-10 text-center">
                <UserCheck className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                  {searchQuery ? 'No users match your search' : 'No registered users tracked yet'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Signed-in Relay accounts are recorded here automatically.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wide text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
                      <th className="px-5 py-3 font-semibold">User</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">First Seen</th>
                      <th className="px-4 py-3 font-semibold">Last Active</th>
                      <th className="px-5 py-3 text-right font-semibold">UID</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.08]">
                    {filteredUsers.map((u) => (
                      <tr key={u.uid} className="hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-2.5">
                            <AvatarCircle
                              name={u.name}
                              color="#2563eb"
                              className="h-7 w-7 text-[10px]"
                            />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-slate-900 dark:text-white">{u.name}</p>
                              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {u.email || '—'}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              u.emailVerified
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300'
                            }`}
                          >
                            {u.emailVerified ? 'Verified' : 'Unverified'}
                          </span>
                        </td>
                        <td className="px-4 py-3 tabular-nums text-slate-600 dark:text-slate-300">
                          {formatDateTime(u.firstSeenAt)}
                        </td>
                        <td className="px-4 py-3 tabular-nums text-slate-600 dark:text-slate-300">
                          {formatDateTime(u.lastSeenAt)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => void handleCopy(u.uid)}
                            className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-400"
                          >
                            <span>{u.uid.slice(0, 10)}…</span>
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            {copiedId === u.uid && (
                              <span className="font-sans text-[10px] text-emerald-600 dark:text-emerald-400">
                                Copied
                              </span>
                            )}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 2: History */}
        {tab === 'history' && overview && (
          <section className="glass-surface mt-6 overflow-hidden rounded-2xl">
            {filteredHistory.length === 0 ? (
              <div className="p-10 text-center">
                <Clock className="mx-auto h-8 w-8 text-slate-400" aria-hidden="true" />
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                  {searchQuery ? 'No past meetings match your search' : 'No completed meetings logged yet'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Ended and vacated meetings are archived automatically with full attendee names.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wide text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
                      <th className="px-5 py-3 font-semibold">Meeting</th>
                      <th className="px-4 py-3 font-semibold">Date & Duration</th>
                      <th className="px-4 py-3 font-semibold">Peak</th>
                      <th className="px-5 py-3 font-semibold">Attendees</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.08]">
                    {filteredHistory.map((item) => (
                      <tr key={`${item.roomId}-${item.endedAt}`} className="align-top hover:bg-slate-50/60 dark:hover:bg-white/[0.02]">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {item.title}
                            </span>
                            {item.hadDemoMembers && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                                Demo
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {item.roomId}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-slate-600 dark:text-slate-300">
                          <p>{formatDateTime(item.startedAt)}</p>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            Duration {formatElapsed(item.durationSec)}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                          {item.peakMembers}
                        </td>
                        <td className="px-5 py-3.5 text-slate-700 dark:text-slate-300">
                          {item.attendeeNames.length > 0 ? item.attendeeNames.join(', ') : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 3: Ban List */}
        {tab === 'bans' && overview && (
          <section className="mt-6 grid gap-6 lg:grid-cols-12">
            <form onSubmit={(e) => void handleBanSubmit(e)} className="glass-surface space-y-4 rounded-2xl p-5 lg:col-span-5">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Ban a user or client ID</h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Matching active participants are disconnected immediately and blocked from joining future rooms.
                </p>
              </div>

              <div>
                <label htmlFor="ban-target-id" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Client ID or Socket ID
                </label>
                <input
                  id="ban-target-id"
                  type="text"
                  value={banTargetId}
                  onChange={(e) => setBanTargetId(e.target.value)}
                  placeholder="Paste client ID from Live tab"
                  maxLength={128}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-600/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="ban-label" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Name / Label (optional)
                </label>
                <input
                  id="ban-label"
                  type="text"
                  value={banLabel}
                  onChange={(e) => setBanLabel(e.target.value)}
                  placeholder="Who does this ID belong to?"
                  maxLength={80}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-600/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="ban-reason" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Reason
                </label>
                <input
                  id="ban-reason"
                  type="text"
                  value={banReason}
                  onChange={(e) => setBanReason(e.target.value)}
                  placeholder="e.g. Disruptive behavior or spam"
                  maxLength={200}
                  className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-red-600 focus:outline-none focus:ring-2 focus:ring-red-600/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={isBanning}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-red-700 disabled:opacity-60"
              >
                <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isBanning ? 'Banning…' : 'Ban ID Immediately'}</span>
              </button>
            </form>

            <div className="glass-surface overflow-hidden rounded-2xl lg:col-span-7">
              <div className="border-b border-slate-200 px-5 py-3.5 dark:border-white/10">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Active bans ({overview.bans.length})
                </h3>
              </div>

              {overview.bans.length === 0 ? (
                <p className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  No banned IDs. Click “Ban ID” next to any live member to block them quickly.
                </p>
              ) : (
                <ul className="divide-y divide-slate-200/70 dark:divide-white/[0.08]">
                  {overview.bans.map((ban) => (
                    <li
                      key={ban.targetId}
                      className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {ban.label}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {ban.targetId}
                        </p>
                        <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                          {ban.reason} · <span className="text-slate-500 dark:text-slate-400">{formatDateTime(ban.bannedAt)} by {ban.bannedBy}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleUnban(ban.targetId, ban.label)}
                        className="inline-flex min-h-[34px] shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-100 dark:hover:bg-[#283448]"
                      >
                        Unban
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}

        {/* TAB 4: Add Demo Members with Room ID Lookup */}
        {tab === 'demo' && overview && (
          <section className="mt-6 grid gap-6 lg:grid-cols-12">
            <form onSubmit={(e) => void handleAddDemoMembers(e)} className="glass-surface space-y-4 rounded-2xl p-6 lg:col-span-6">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Add Demo / Test Members by Room ID
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Enter any Room ID to inspect who is currently inside and add simulated participants with studio portraits for testing layout, capacity, and the raised-hand queue. Simulated members always carry a clear <span className="font-semibold text-amber-700 dark:text-amber-300">Demo</span> label.
                </p>
              </div>

              {/* Room ID Input + Check */}
              <div>
                <label htmlFor="demo-room-id-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Room ID or invite link (leave blank to create new)
                </label>
                <div className="mt-1 flex gap-2">
                  <input
                    id="demo-room-id-input"
                    type="text"
                    value={demoRoomInput}
                    onChange={(e) => {
                      setDemoRoomInput(e.target.value);
                      if (lookupError) setLookupError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && demoRoomInput.trim()) {
                        e.preventDefault();
                        void fetchRoomLookup(demoRoomInput);
                      }
                    }}
                    placeholder="e.g. abc-def-ghi"
                    className="min-h-[40px] flex-1 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={isLookingUpRoom || !demoRoomInput.trim()}
                    onClick={() => void fetchRoomLookup(demoRoomInput)}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-100 dark:hover:bg-[#283448]"
                  >
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isLookingUpRoom ? 'Checking…' : 'Check'}</span>
                  </button>
                </div>
                {lookupError && (
                  <p className="mt-1 text-[11px] text-red-700 dark:text-red-400">{lookupError}</p>
                )}

                {overview.liveRooms.length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Live:</span>
                    {overview.liveRooms.map((r) => (
                      <button
                        key={r.roomId}
                        type="button"
                        onClick={() => void fetchRoomLookup(r.roomId)}
                        className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                          lookedUpRoom?.roomId === r.roomId
                            ? 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-300 dark:hover:bg-[#1e2736]'
                        }`}
                      >
                        {r.roomId} ({r.realMemberCount + r.demoMemberCount})
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {(!demoRoomInput.trim() || (lookedUpRoom && !lookedUpRoom.exists && lookedUpRoom.roomId === extractRoomId(demoRoomInput))) && (
                <div>
                  <label htmlFor="demo-room-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Room title (if creating new)
                  </label>
                  <input
                    id="demo-room-title"
                    type="text"
                    value={demoRoomTitle}
                    onChange={(e) => setDemoRoomTitle(e.target.value)}
                    maxLength={80}
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100"
                  />
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="demo-region" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Name pool
                  </label>
                  <select
                    id="demo-region"
                    value={demoRegion}
                    onChange={(e) => setDemoRegion(e.target.value as DemoNameRegion | 'custom')}
                    className="mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100"
                  >
                    <option value="mixed">Mixed (Indian + International)</option>
                    <option value="indian">Indian names</option>
                    <option value="international">International names</option>
                    <option value="custom">Custom names</option>
                  </select>
                </div>

                {demoRegion !== 'custom' && (
                  <div>
                    <label htmlFor="demo-count" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                      How many members? ({demoCount} · room max {MAX_ROOM_CAPACITY})
                    </label>
                    <input
                      id="demo-count"
                      type="range"
                      min={1}
                      max={MAX_DEMO_BATCH}
                      value={demoCount}
                      onChange={(e) => setDemoCount(Number(e.target.value))}
                      className="mt-3 w-full accent-blue-700 dark:accent-blue-500"
                    />
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {[10, 25, 50, 100].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setDemoCount(preset)}
                          className={`rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                            demoCount === preset
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-300'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {demoRegion === 'custom' && (
                <div>
                  <label htmlFor="demo-custom-names" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Custom names (comma or new line separated, max {MAX_DEMO_BATCH})
                  </label>
                  <textarea
                    id="demo-custom-names"
                    rows={4}
                    value={demoCustomNames}
                    onChange={(e) => setDemoCustomNames(e.target.value)}
                    placeholder={'Aarav Sharma\nSofia Martinez\nKenji Takahashi'}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100"
                  />
                </div>
              )}

              <div className="flex flex-col gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={demoUseAvatars}
                    onChange={(e) => setDemoUseAvatars(e.target.checked)}
                    className="h-4 w-4 rounded accent-blue-700 dark:accent-blue-500"
                  />
                  <span>Assign studio portrait profile photos</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={demoPutOnStage}
                    onChange={(e) => setDemoPutOnStage(e.target.checked)}
                    className="h-4 w-4 rounded accent-blue-700 dark:accent-blue-500"
                  />
                  <span>Put on stage if space (up to 8)</span>
                </label>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={demoRaiseHands}
                    onChange={(e) => setDemoRaiseHands(e.target.checked)}
                    className="h-4 w-4 rounded accent-blue-700 dark:accent-blue-500"
                  />
                  <span>Raise some hands for queue testing</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={isAddingDemo}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                  <span>{isAddingDemo ? 'Adding…' : 'Add Demo Members'}</span>
                </button>

                {lastDemoRoom && (
                  <button
                    type="button"
                    onClick={() => onJoinRoom(lastDemoRoom.roomId, lastDemoRoom.title)}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-100 dark:hover:bg-[#283448]"
                  >
                    <span>Open “{lastDemoRoom.title}”</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            </form>

            {/* Right column: Live Room Members Inspector + Global Clear */}
            <div className="space-y-4 lg:col-span-6">
              <div className="glass-surface overflow-hidden rounded-2xl">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-white/10">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                      {lookedUpRoom
                        ? `${lookedUpRoom.exists ? lookedUpRoom.title : 'New Room'} (${lookedUpRoom.roomId})`
                        : 'Room Member Inspector'}
                    </h3>
                    <p className="mt-0.5 text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {lookedUpRoom
                        ? lookedUpRoom.exists
                          ? `${lookedUpRoom.realMemberCount} real · ${lookedUpRoom.demoMemberCount} demo${lookedUpRoom.waitingCount > 0 ? ` · ${lookedUpRoom.waitingCount} waiting` : ''}`
                          : 'Room not started yet — adding members will create it.'
                        : 'Enter a Room ID and click Check to see who is currently inside.'}
                    </p>
                  </div>
                  {lookedUpRoom && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void fetchRoomLookup(lookedUpRoom.roomId)}
                        aria-label="Refresh room members"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-300"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isLookingUpRoom ? 'animate-spin' : ''}`} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onJoinRoom(lookedUpRoom.roomId, lookedUpRoom.title || 'HD Meeting')}
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg bg-blue-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-blue-800 dark:bg-blue-600"
                      >
                        <span>Open</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>

                {lookedUpRoom && lookedUpRoom.members.length > 0 ? (
                  <ul className="max-h-80 divide-y divide-slate-200/70 overflow-y-auto dark:divide-white/[0.08]">
                    {lookedUpRoom.members.map((m) => (
                      <li key={m.id} className="flex items-center justify-between gap-2 px-5 py-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <AvatarCircle
                            name={m.name}
                            color={m.isSimulated ? '#b45309' : '#1d4ed8'}
                            avatarUrl={m.avatarUrl}
                            className="h-8 w-8 text-[11px]"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                                {m.name}
                              </span>
                              {m.isSimulated && (
                                <span className="shrink-0 rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-800 dark:text-amber-300">
                                  Demo
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] capitalize text-slate-500 dark:text-slate-400">
                              {m.role}
                              {!m.onStage ? ' · Audience' : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 text-slate-400">
                          {m.handRaised && (
                            <Hand className="h-3.5 w-3.5 text-amber-500" aria-label="Hand raised" />
                          )}
                          {m.audioEnabled ? (
                            <Mic className="h-3.5 w-3.5 text-emerald-500" aria-label="Mic on" />
                          ) : (
                            <MicOff className="h-3.5 w-3.5" aria-label="Muted" />
                          )}
                          {m.videoEnabled ? (
                            <Video className="h-3.5 w-3.5 text-blue-500" aria-label="Camera on" />
                          ) : (
                            <VideoOff className="h-3.5 w-3.5" aria-label="Camera off" />
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    {lookedUpRoom
                      ? 'No members currently inside this room.'
                      : 'Select a live room chip on the left or paste any Room ID to inspect live members.'}
                  </p>
                )}

                {lookedUpRoom && lookedUpRoom.demoMemberCount > 0 && (
                  <div className="border-t border-slate-200 px-5 py-3 dark:border-white/10">
                    <button
                      type="button"
                      onClick={async () => {
                        await handleClearRoomDemo(lookedUpRoom);
                        await fetchRoomLookup(lookedUpRoom.roomId);
                      }}
                      className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Clear Demo Members in {lookedUpRoom.roomId}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="glass-surface rounded-2xl p-5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Total demo participants
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Simulated members do not open WebRTC media connections.
                    </p>
                  </div>
                  <p className="font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                    {overview.liveDemoMembersCount}
                  </p>
                </div>

                <div className="mt-4">
                  {confirmClearAllDemo ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await handleClearAllDemo();
                          if (lookedUpRoom) await fetchRoomLookup(lookedUpRoom.roomId);
                        }}
                        className="inline-flex min-h-[36px] items-center rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                      >
                        Confirm Remove All
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAllDemo(false)}
                        className="inline-flex min-h-[36px] items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-200"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={overview.liveDemoMembersCount === 0}
                      onClick={() => setConfirmClearAllDemo(true)}
                      className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 transition-colors hover:bg-amber-100 disabled:opacity-50 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Remove All Demo Members</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
