import React, { useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CalendarPlus,
  Check,
  Cloud,
  Copy,
  Download,
  Eye,
  EyeOff,
  Link2,
  Lock,
  Monitor,
  Smartphone,
  Trash2,
  Video,
} from 'lucide-react';
import { APP_DOWNLOADS } from '../lib/downloads';
import {
  PASSCODE_MAX_LENGTH,
  PASSCODE_MIN_LENGTH,
  type RecentMeeting,
  type ScheduledMeeting,
} from '../shared/types';
import type { ThemeMode } from '../lib/storage';
import {
  buildMeetingUrl,
  extractRoomId,
  formatRelativeDay,
  formatScheduledDate,
} from '../lib/format';
import { buildGoogleCalendarUrl, downloadMeetingIcs } from '../lib/calendar';
import { ThemeToggle } from './ThemeToggle';
import { RelayLogo } from './RelayLogo';
import { AccountMenu } from './AccountMenu';
import { CloudLibraryModal } from './CloudLibraryModal';
import { PWAInstallButton } from './PWAInstallButton';

interface LandingViewProps {
  recentMeetings: RecentMeeting[];
  scheduledMeetings: ScheduledMeeting[];
  isCreatingRoom: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenAuth: () => void;
  onStartInstant: (passcode?: string) => void;
  onJoinRoom: (roomId: string, title?: string) => void;
  onScheduleMeeting: (
    title: string,
    scheduledFor: string,
    notes: string,
    passcode?: string
  ) => Promise<ScheduledMeeting>;
  onDeleteRecent: (roomId: string) => void;
  onDeleteScheduled: (id: string) => void;
  avatarUrl?: string;
  onAvatarChange?: (url: string) => void;
}

const HERO_IMAGE = '/src/assets/images/relay_hero_studio_1798103413964.jpg';
const IMAGE_GLOBAL_TOWNHALL = '/src/assets/images/relay_global_townhall_1798103414811.jpg';
const IMAGE_SCREEN_SHARE = '/src/assets/images/relay_collab_screenshare_1798103414095.jpg';
const IMAGE_AI_NOTES = '/src/assets/images/relay_ai_workspace_1798103412663.jpg';

function getDefaultScheduleValue(): string {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  date.setMinutes(Math.ceil(date.getMinutes() / 15) * 15, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const LandingView: React.FC<LandingViewProps> = ({
  recentMeetings,
  scheduledMeetings,
  isCreatingRoom,
  theme,
  onToggleTheme,
  onOpenAuth,
  onStartInstant,
  onJoinRoom,
  onScheduleMeeting,
  onDeleteRecent,
  onDeleteScheduled,
  avatarUrl = '',
  onAvatarChange,
}) => {
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState('');
  const [heroImgError, setHeroImgError] = useState(false);

  const [scheduleTitle, setScheduleTitle] = useState('');
  const [scheduleTime, setScheduleTime] = useState(getDefaultScheduleValue);
  const [scheduleNotes, setScheduleNotes] = useState('');
  const [schedulePasscode, setSchedulePasscode] = useState('');
  const [showSchedulePasscode, setShowSchedulePasscode] = useState(false);
  const [scheduleError, setScheduleError] = useState('');
  const [scheduleSuccess, setScheduleSuccess] = useState('');
  const [lastScheduled, setLastScheduled] = useState<ScheduledMeeting | null>(null);
  const [isScheduling, setIsScheduling] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [showInstantPasscode, setShowInstantPasscode] = useState(false);
  const [instantPasscode, setInstantPasscode] = useState('');
  const [showInstantPasscodeText, setShowInstantPasscodeText] = useState(false);
  const [instantError, setInstantError] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);

  const handleInstantStart = () => {
    const cleanPin = showInstantPasscode ? instantPasscode.trim() : '';
    if (cleanPin && (cleanPin.length < PASSCODE_MIN_LENGTH || cleanPin.length > PASSCODE_MAX_LENGTH)) {
      setInstantError(`Passcode must be ${PASSCODE_MIN_LENGTH}–${PASSCODE_MAX_LENGTH} characters.`);
      return;
    }
    setInstantError('');
    onStartInstant(cleanPin || undefined);
  };

  const handleJoinSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const roomId = extractRoomId(joinInput);
    if (!roomId || roomId.length < 3) {
      setJoinError('Enter a valid room code or meeting link.');
      return;
    }
    setJoinError('');
    onJoinRoom(roomId);
  };

  const handleCopyInvite = async (roomId: string) => {
    try {
      await navigator.clipboard.writeText(buildMeetingUrl(roomId));
      setCopiedId(roomId);
      window.setTimeout(() => setCopiedId((curr) => (curr === roomId ? null : curr)), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleScheduleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanTitle = scheduleTitle.trim();
    const cleanPasscode = schedulePasscode.trim();
    if (!cleanTitle) {
      setScheduleError('Please add a meeting title.');
      return;
    }
    if (!scheduleTime) {
      setScheduleError('Please choose a date and time.');
      return;
    }
    if (
      cleanPasscode &&
      (cleanPasscode.length < PASSCODE_MIN_LENGTH || cleanPasscode.length > PASSCODE_MAX_LENGTH)
    ) {
      setScheduleError(`Passcode must be ${PASSCODE_MIN_LENGTH}–${PASSCODE_MAX_LENGTH} characters.`);
      return;
    }
    setScheduleError('');
    setIsScheduling(true);
    try {
      const created = await onScheduleMeeting(
        cleanTitle,
        scheduleTime,
        scheduleNotes.trim(),
        cleanPasscode || undefined
      );
      setLastScheduled(created);
      setScheduleTitle('');
      setScheduleNotes('');
      setSchedulePasscode('');
      setScheduleTime(getDefaultScheduleValue());
      setScheduleSuccess(
        cleanPasscode
          ? 'Meeting scheduled with passcode protection. Share the link and PIN separately.'
          : 'Meeting scheduled and invite link ready below.'
      );
    } catch (err) {
      setScheduleError(
        err instanceof Error ? err.message : 'Could not create the meeting room. Please try again.'
      );
    } finally {
      setIsScheduling(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#f4f7fb] text-slate-900 dark:bg-[#070b14] dark:text-slate-100">
      {/* Ambient Aurora Backdrop (GPU-composited, subtle for sharp text contrast) */}
      <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden="true">
        <div className="animate-aurora-drift absolute -left-32 -top-24 h-[460px] w-[460px] rounded-full bg-blue-400/20 blur-[100px] dark:bg-blue-600/20" />
        <div className="animate-aurora-drift-reverse absolute -right-24 top-32 h-[420px] w-[420px] rounded-full bg-indigo-400/18 blur-[110px] dark:bg-indigo-600/18" />
        <div className="animate-aurora-drift absolute bottom-0 left-1/3 h-[380px] w-[380px] rounded-full bg-sky-300/18 blur-[110px] dark:bg-sky-500/12" />
      </div>

      {/* Top Bar Contract: exactly 3 zones separated by gap-8 */}
      <header className="glass-header sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
          <a
            href="#top"
            aria-label="Relay home"
            className="shrink-0 whitespace-nowrap rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-500"
          >
            <RelayLogo size="md" />
          </a>

          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex dark:text-slate-400">
            <a href="#top" className="shrink-0 whitespace-nowrap transition-colors hover:text-slate-900 dark:hover:text-white">
              Start
            </a>
            <a href="#capabilities" className="shrink-0 whitespace-nowrap transition-colors hover:text-slate-900 dark:hover:text-white">
              Capabilities
            </a>
            <a href="#compare" className="shrink-0 whitespace-nowrap transition-colors hover:text-slate-900 dark:hover:text-white">
              Compare
            </a>
            <a href="#meetings" className="shrink-0 whitespace-nowrap transition-colors hover:text-slate-900 dark:hover:text-white">
              Meetings
            </a>
            <a href="#download-apps" className="shrink-0 whitespace-nowrap font-semibold text-blue-700 transition-colors hover:text-blue-900 dark:text-blue-400 dark:hover:text-blue-300">
              Get App
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            <PWAInstallButton variant="header" />
            <button
              type="button"
              onClick={() => setLibraryOpen(true)}
              aria-label="Open Cloud Library"
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:hover:bg-[#1e2736]"
            >
              <Cloud className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              <span className="hidden sm:inline">Library</span>
            </button>
            <ThemeToggle theme={theme} onToggle={onToggleTheme} />
            <AccountMenu
              onOpenAuth={onOpenAuth}
              avatarUrl={avatarUrl}
              onAvatarChange={onAvatarChange}
            />
            <button
              type="button"
              onClick={handleInstantStart}
              disabled={isCreatingRoom}
              className="shrink-0 whitespace-nowrap rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500 dark:focus-visible:ring-offset-[#0b0f17]"
            >
              {isCreatingRoom ? 'Starting…' : 'New Meeting'}
            </button>
          </div>
        </div>
      </header>

      <main id="top">
        {/* Hero Split */}
        <section className="mx-auto max-w-6xl px-6 pb-16 pt-12 lg:pb-20 lg:pt-16">
          <div className="grid items-stretch gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="flex flex-col justify-center lg:col-span-6">
              <p className="animate-fade-up text-sm font-medium text-slate-500 dark:text-slate-400">
                Free forever · Up to 1080p HD · Unlimited time
              </p>

              <h1
                className="animate-fade-up-delay-1 mt-4 max-w-xl font-bold tracking-tight text-slate-900 dark:text-white"
                style={{
                  fontSize: 'clamp(2.25rem, 4vw, 3.65rem)',
                  lineHeight: 1.08,
                  textWrap: 'balance',
                }}
              >
                HD video meetings with zero time limits.
              </h1>

              <p className="animate-fade-up-delay-2 mt-5 max-w-lg text-base leading-relaxed text-slate-600 dark:text-slate-300">
                Run 1-on-1 calls or team sessions directly in your browser with sharp 1080p video, screen sharing, AI notes, and free local recording—without a 40-minute cutoff.
              </p>

              <div className="animate-fade-up-delay-3 mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  onClick={handleInstantStart}
                  disabled={isCreatingRoom}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-blue-700/20 transition-all duration-200 hover:-translate-y-0.5 hover:bg-blue-800 hover:shadow-blue-700/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-blue-600 dark:shadow-blue-600/25 dark:hover:bg-blue-500 dark:focus-visible:ring-offset-[#070b14]"
                >
                  <Video className="h-4 w-4" aria-hidden="true" />
                  <span>{isCreatingRoom ? 'Creating Room…' : 'Start Instant Meeting'}</span>
                </button>

                <form onSubmit={handleJoinSubmit} className="flex flex-1 items-center gap-2 sm:max-w-xs">
                  <div className="relative flex-1">
                    <Link2
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={joinInput}
                      onChange={(e) => {
                        setJoinInput(e.target.value);
                        if (joinError) setJoinError('');
                      }}
                      placeholder="Enter code or link"
                      aria-label="Meeting code or link"
                      className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
                    />
                  </div>
                  <button
                    type="submit"
                    className="min-h-[44px] shrink-0 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:hover:bg-[#1e2736]"
                  >
                    Join
                  </button>
                </form>
              </div>

              {/* Native app downloads — front and center on the home page */}
              <div
                id="download-apps"
                className="animate-fade-up-delay-3 mt-6 rounded-2xl border border-slate-200/90 bg-white/75 p-4 shadow-sm dark:border-white/10 dark:bg-[#131a26]/80"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      Get the Relay app
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Windows &amp; Android — opens this Relay website directly
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={APP_DOWNLOADS.windows}
                      download
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 dark:bg-blue-600 dark:hover:bg-blue-500 dark:focus-visible:ring-offset-[#070b14]"
                    >
                      <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Windows .exe</span>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                    <a
                      href={APP_DOWNLOADS.android}
                      download
                      className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 dark:border-white/15 dark:bg-[#0f1623] dark:text-slate-100 dark:hover:bg-[#1e2736]"
                    >
                      <Smartphone className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                      <span>Android APK</span>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>

              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowInstantPasscode((prev) => !prev);
                    setInstantError('');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 transition-colors hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-400"
                >
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {showInstantPasscode
                      ? 'Hide optional passcode'
                      : 'Protect instant meeting with passcode'}
                  </span>
                </button>

                {showInstantPasscode && (
                  <div className="mt-2.5 flex max-w-xs items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        type={showInstantPasscodeText ? 'text' : 'password'}
                        value={instantPasscode}
                        onChange={(e) => {
                          setInstantPasscode(e.target.value);
                          if (instantError) setInstantError('');
                        }}
                        placeholder={`PIN or passcode (${PASSCODE_MIN_LENGTH}–${PASSCODE_MAX_LENGTH} chars)`}
                        maxLength={PASSCODE_MAX_LENGTH}
                        aria-label="Optional instant meeting passcode"
                        className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-3 pr-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#131a26] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowInstantPasscodeText((prev) => !prev)}
                        aria-label={showInstantPasscodeText ? 'Hide passcode' : 'Show passcode'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showInstantPasscodeText ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                )}

                {instantError && (
                  <p className="mt-1.5 text-xs text-red-700 dark:text-red-400" role="alert">
                    {instantError}
                  </p>
                )}
              </div>

              {joinError && (
                <p className="mt-2.5 text-sm text-red-700 dark:text-red-400" role="alert">
                  {joinError}
                </p>
              )}

              <p className="mt-6 text-xs text-slate-500 dark:text-slate-400">
                Guests join free with code or link — no sign-in needed · Sign in to host or schedule · 1080p WebRTC
              </p>
            </div>

            <div className="animate-fade-up-delay-2 relative lg:col-span-6">
              <div className="glass-surface group relative h-full min-h-[290px] overflow-hidden rounded-2xl p-2">
                <div className="relative h-full w-full overflow-hidden rounded-xl bg-slate-200 dark:bg-[#131a26]">
                  {!heroImgError ? (
                    <img
                      src={HERO_IMAGE}
                      alt="Minimalist glass studio desk showing an HD multi-person video call on a laptop"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgError(true)}
                      className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-200 via-slate-100 to-blue-50 p-8 text-center dark:from-[#131a26] dark:via-[#0f172a] dark:to-blue-950/40">
                      <Video className="h-10 w-10 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                      <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-100">Relay HD Video Stage</p>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Direct 1080p peer-to-peer rooms without time limits</p>
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/35 via-transparent to-transparent" />
                </div>
              </div>

              {/* Subtle floating glass readout chips */}
              <div className="glass-surface animate-float-slow pointer-events-none absolute -bottom-3 left-4 hidden rounded-xl px-3.5 py-2 sm:block">
                <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums dark:text-white">
                  1080p · 30 fps
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">Full HD WebRTC</p>
              </div>

              <div className="glass-surface animate-float-slow-delayed pointer-events-none absolute -top-3 right-4 hidden rounded-xl px-3.5 py-2 sm:block">
                <p className="font-mono text-xs font-semibold text-blue-700 tabular-nums dark:text-blue-300">
                  AI Notes
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">Live transcription</p>
              </div>
            </div>
          </div>

          {/* Full-width 4-column frosted summary strip */}
          <div className="glass-surface animate-fade-up-delay-3 mt-16 grid grid-cols-2 gap-6 rounded-2xl px-6 py-7 md:grid-cols-4 md:px-10">
            <div>
              <p className="font-mono text-2xl font-medium tracking-tight text-slate-900 tabular-nums dark:text-white">
                Unlimited
              </p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Meeting duration</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-medium tracking-tight text-slate-900 tabular-nums dark:text-white">
                1080p
              </p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Full HD video at 30 fps</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-medium tracking-tight text-slate-900 tabular-nums dark:text-white">
                $0
              </p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">No subscription or upsells</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-medium tracking-tight text-slate-900 tabular-nums dark:text-white">
                200
              </p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">Participants per room</p>
            </div>
          </div>
        </section>

        {/* Capabilities Visual Glass Showcase */}
        <section id="capabilities" className="py-20">
          <div className="mx-auto max-w-6xl px-6">
            <div className="max-w-2xl">
              <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                Everything needed for long, clear calls
              </h2>
              <p className="mt-3 text-base text-slate-600 dark:text-slate-300">
                Built around real browser media standards so meetings stay fast, private, and free from artificial limits.
              </p>
            </div>

            <div className="mt-12 grid gap-6 md:grid-cols-3">
              <article className="glass-card group overflow-hidden rounded-2xl p-2">
                <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-slate-200 dark:bg-[#131a26]">
                  <img
                    src={IMAGE_GLOBAL_TOWNHALL}
                    alt="Contemporary glass conference room hosting a large remote team call"
                    className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/30 via-transparent to-transparent" />
                </div>
                <div className="p-4">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    200-Person Rooms & HD Stage
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Host unlimited-length standups, classes, or town halls with up to 8 active 1080p speakers on stage.
                  </p>
                </div>
              </article>

              <article className="glass-card group overflow-hidden rounded-2xl p-2">
                <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-slate-200 dark:bg-[#131a26]">
                  <img
                    src={IMAGE_SCREEN_SHARE}
                    alt="Designer collaborating live over an ultrawide screen share"
                    className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/30 via-transparent to-transparent" />
                </div>
                <div className="p-4">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    Screen Share, Annotations & Polls
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Draw directly over shared screens in real time alongside live polls, chat, reactions, and raised hands.
                  </p>
                </div>
              </article>

              <article className="glass-card group overflow-hidden rounded-2xl p-2">
                <div className="relative aspect-[4/3] overflow-hidden rounded-xl bg-slate-200 dark:bg-[#131a26]">
                  <img
                    src={IMAGE_AI_NOTES}
                    alt="Studio microphone and tablet capturing live meeting audio for AI transcription"
                    className="h-full w-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/30 via-transparent to-transparent" />
                </div>
                <div className="p-4">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    AI Notes & Live Transcription
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                    Capture speech, summarize decisions and action items automatically, and export clean Markdown or text recaps.
                  </p>
                </div>
              </article>
            </div>

            <div className="glass-surface mt-6 grid gap-6 rounded-2xl p-6 md:grid-cols-2 md:p-8">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Free Local WebM Recording
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Save recordings straight to your device directly from the browser with zero cloud storage fees or limits.
                </p>
              </div>
              <div className="md:border-l md:border-slate-200/70 md:pl-8 dark:md:border-white/10">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Virtual Backgrounds & Passcode Locks
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  Switch between blur or curated HD backdrops and lock sensitive meetings behind an optional PIN passcode.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Comparison Table */}
        <section id="compare" className="py-20">
          <div className="mx-auto max-w-6xl px-6">
            <div className="max-w-2xl">
              <h2 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                How Relay compares to Zoom Free
              </h2>
              <p className="mt-3 text-base text-slate-600 dark:text-slate-300">
                Straight limits with no surprise upgrade prompts mid-conversation.
              </p>
            </div>

            <div className="glass-surface mt-10 overflow-x-auto rounded-2xl">
              <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 dark:border-white/10 dark:bg-white/5">
                    <th className="px-6 py-3.5 font-semibold text-slate-700 dark:text-slate-300">Capability</th>
                    <th className="px-6 py-3.5 font-semibold text-blue-700 dark:text-blue-400">Relay</th>
                    <th className="px-6 py-3.5 font-semibold text-slate-600 dark:text-slate-400">Zoom Basic (Free)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-white/10">
                  <tr className="hover:bg-slate-50/60 dark:hover:bg-white/5">
                    <td className="px-6 py-3.5 font-medium text-slate-900 dark:text-slate-100">Room capacity</td>
                    <td className="px-6 py-3.5 font-semibold text-slate-900 tabular-nums dark:text-white">Up to 200 (8 active HD stage)</td>
                    <td className="px-6 py-3.5 text-slate-600 tabular-nums dark:text-slate-400">100 participants</td>
                  </tr>
                  <tr className="hover:bg-slate-50/60 dark:hover:bg-white/5">
                    <td className="px-6 py-3.5 font-medium text-slate-900 dark:text-slate-100">Group meeting time limit</td>
                    <td className="px-6 py-3.5 font-semibold text-slate-900 tabular-nums dark:text-white">Unlimited</td>
                    <td className="px-6 py-3.5 text-slate-600 tabular-nums dark:text-slate-400">40 minutes</td>
                  </tr>
                  <tr className="hover:bg-slate-50/60 dark:hover:bg-white/5">
                    <td className="px-6 py-3.5 font-medium text-slate-900 dark:text-slate-100">Video quality</td>
                    <td className="px-6 py-3.5 font-semibold text-slate-900 tabular-nums dark:text-white">Up to 1080p Full HD · 30 fps</td>
                    <td className="px-6 py-3.5 text-slate-600 tabular-nums dark:text-slate-400">720p HD standard</td>
                  </tr>
                  <tr className="hover:bg-slate-50/60 dark:hover:bg-white/5">
                    <td className="px-6 py-3.5 font-medium text-slate-900 dark:text-slate-100">Guest join</td>
                    <td className="px-6 py-3.5 font-semibold text-slate-900 dark:text-white">No account needed (name only)</td>
                    <td className="px-6 py-3.5 text-slate-600 dark:text-slate-400">Browser sign-in prompts</td>
                  </tr>
                  <tr className="hover:bg-slate-50/60 dark:hover:bg-white/5">
                    <td className="px-6 py-3.5 font-medium text-slate-900 dark:text-slate-100">Account required to host</td>
                    <td className="px-6 py-3.5 font-semibold text-slate-900 dark:text-white">Free email or Google sign-in</td>
                    <td className="px-6 py-3.5 text-slate-600 dark:text-slate-400">Account required</td>
                  </tr>
                  <tr className="hover:bg-slate-50/60 dark:hover:bg-white/5">
                    <td className="px-6 py-3.5 font-medium text-slate-900 dark:text-slate-100">App installation</td>
                    <td className="px-6 py-3.5 font-semibold text-slate-900 dark:text-white">Browser native</td>
                    <td className="px-6 py-3.5 text-slate-600 dark:text-slate-400">Desktop client recommended</td>
                  </tr>
                  <tr className="hover:bg-slate-50/60 dark:hover:bg-white/5">
                    <td className="px-6 py-3.5 font-medium text-slate-900 dark:text-slate-100">Local recording</td>
                    <td className="px-6 py-3.5 font-semibold text-slate-900 dark:text-white">Built-in WebM download</td>
                    <td className="px-6 py-3.5 text-slate-600 dark:text-slate-400">Desktop client only</td>
                  </tr>
                  <tr className="hover:bg-slate-50/60 dark:hover:bg-white/5">
                    <td className="px-6 py-3.5 font-medium text-slate-900 dark:text-slate-100">Price</td>
                    <td className="px-6 py-3.5 font-semibold text-slate-900 tabular-nums dark:text-white">$0 forever</td>
                    <td className="px-6 py-3.5 text-slate-600 tabular-nums dark:text-slate-400">$0 limited / paid Pro</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Schedule & Recent Meetings */}
        <section id="meetings" className="py-20">
          <div className="mx-auto grid max-w-6xl gap-12 px-6 lg:grid-cols-12">
            {/* Schedule Form */}
            <div className="lg:col-span-5">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Schedule a meeting
              </h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                Reserve a shareable room code in advance. Your schedule stays saved in this browser.
              </p>

              <form onSubmit={handleScheduleSubmit} className="glass-surface mt-6 space-y-4 rounded-2xl p-6">
                <div>
                  <label htmlFor="schedule-title" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                    Meeting title
                  </label>
                  <input
                    id="schedule-title"
                    type="text"
                    value={scheduleTitle}
                    onChange={(e) => setScheduleTitle(e.target.value)}
                    placeholder="Weekly design review"
                    maxLength={80}
                    className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
                  />
                </div>

                <div>
                  <label htmlFor="schedule-time" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                    Date and time
                  </label>
                  <input
                    id="schedule-time"
                    type="datetime-local"
                    value={scheduleTime}
                    onChange={(e) => setScheduleTime(e.target.value)}
                    className="mt-1.5 min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100 dark:focus:border-blue-500 dark:[color-scheme:dark]"
                  />
                </div>

                <div>
                  <label htmlFor="schedule-notes" className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                    Agenda (optional)
                  </label>
                  <textarea
                    id="schedule-notes"
                    rows={2}
                    value={scheduleNotes}
                    onChange={(e) => setScheduleNotes(e.target.value)}
                    placeholder="Key topics or links for participants"
                    maxLength={240}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
                  />
                </div>

                <div>
                  <label htmlFor="schedule-passcode" className="flex items-center gap-1.5 text-sm font-medium text-slate-800 dark:text-slate-200">
                    <Lock className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" aria-hidden="true" />
                    <span>Passcode / PIN (optional)</span>
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="schedule-passcode"
                      type={showSchedulePasscode ? 'text' : 'password'}
                      value={schedulePasscode}
                      onChange={(e) => setSchedulePasscode(e.target.value)}
                      placeholder={`${PASSCODE_MIN_LENGTH}–${PASSCODE_MAX_LENGTH} characters to lock this room`}
                      maxLength={PASSCODE_MAX_LENGTH}
                      className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white pl-3 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 dark:border-white/15 dark:bg-[#0b0f17] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSchedulePasscode((prev) => !prev)}
                      aria-label={showSchedulePasscode ? 'Hide passcode' : 'Show passcode'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showSchedulePasscode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {scheduleError && (
                  <p className="text-sm text-red-700 dark:text-red-400" role="alert">
                    {scheduleError}
                  </p>
                )}
                {scheduleSuccess && (
                  <div className="space-y-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-500/30 dark:bg-emerald-950/25" role="status">
                    <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                      {scheduleSuccess}
                    </p>
                    {lastScheduled && (
                      <div className="flex flex-wrap items-center gap-2">
                        <a
                          href={buildGoogleCalendarUrl(lastScheduled)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50 dark:border-emerald-500/40 dark:bg-[#0b0f17] dark:text-emerald-300 dark:hover:bg-emerald-950/50"
                        >
                          <CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Google Calendar</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => downloadMeetingIcs(lastScheduled)}
                          className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 text-[11px] font-medium text-emerald-800 hover:bg-emerald-50 dark:border-emerald-500/40 dark:bg-[#0b0f17] dark:text-emerald-300 dark:hover:bg-emerald-950/50"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Download .ics</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isScheduling}
                  className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 disabled:opacity-60 dark:bg-blue-600 dark:hover:bg-blue-500 dark:focus-visible:ring-blue-500 dark:focus-visible:ring-offset-[#131a26]"
                >
                  <Calendar className="h-4 w-4" aria-hidden="true" />
                  <span>{isScheduling ? 'Creating link…' : 'Create Scheduled Link'}</span>
                </button>
              </form>
            </div>

            {/* Upcoming & Recent Lists */}
            <div className="space-y-10 lg:col-span-7">
              <div>
                <div className="flex items-baseline justify-between border-b border-slate-200 pb-3 dark:border-white/10">
                  <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Upcoming meetings</h3>
                  <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    {scheduledMeetings.length} saved
                  </span>
                </div>

                {scheduledMeetings.length === 0 ? (
                  <p className="py-6 text-sm text-slate-500 dark:text-slate-400">
                    No scheduled meetings yet. Create one using the form to generate a reusable invite link.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-white/10">
                    {scheduledMeetings.map((item) => (
                      <li key={item.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{item.title}</p>
                            {item.hasPasscode && (
                              <Lock
                                className="h-3.5 w-3.5 shrink-0 text-blue-700 dark:text-blue-400"
                                aria-label="Passcode protected"
                              />
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                            {formatScheduledDate(item.scheduledFor)} · <span className="font-mono">{item.roomId}</span>
                            {item.hasPasscode ? ' · PIN protected' : ''}
                          </p>
                          {item.notes && (
                            <p className="mt-1 truncate text-xs text-slate-600 dark:text-slate-400">{item.notes}</p>
                          )}
                        </div>
                        <div className="flex flex-wrap shrink-0 items-center gap-1.5">
                          <a
                            href={buildGoogleCalendarUrl(item)}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Add to Google Calendar"
                            aria-label={`Add ${item.title} to Google Calendar`}
                            className="inline-flex min-h-[38px] items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10"
                          >
                            <CalendarPlus className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                            <span className="hidden xl:inline">Google Cal</span>
                          </a>
                          <button
                            type="button"
                            onClick={() => downloadMeetingIcs(item)}
                            title="Download .ics calendar invite"
                            aria-label={`Download .ics invite for ${item.title}`}
                            className="inline-flex min-h-[38px] items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>.ics</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCopyInvite(item.roomId)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10"
                          >
                            {copiedId === item.roomId ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Copy link</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onJoinRoom(item.roomId, item.title)}
                            className="inline-flex min-h-[38px] items-center gap-1 whitespace-nowrap rounded-lg bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                          >
                            <span>Join</span>
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteScheduled(item.id)}
                            aria-label={`Remove ${item.title}`}
                            className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <div className="flex items-baseline justify-between border-b border-slate-200 pb-3 dark:border-white/10">
                  <h3 className="text-lg font-semibold text-slate-900 dark:text-white">Recent rooms</h3>
                  <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                    {recentMeetings.length} rooms
                  </span>
                </div>

                {recentMeetings.length === 0 ? (
                  <p className="py-6 text-sm text-slate-500 dark:text-slate-400">
                    Meetings you join will appear here so you can rejoin with a single click.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-white/10">
                    {recentMeetings.map((item) => (
                      <li key={item.roomId} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{item.title}</p>
                          <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                            <span className="font-mono">{item.roomId}</span> · {formatRelativeDay(item.lastJoinedAt)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCopyInvite(item.roomId)}
                            className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-white/15 dark:text-slate-200 dark:hover:bg-white/10"
                          >
                            {copiedId === item.roomId ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Copy link</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onJoinRoom(item.roomId, item.title)}
                            className="inline-flex min-h-[38px] items-center gap-1 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-900 transition-colors hover:bg-slate-50 dark:border-white/15 dark:bg-[#1e2736] dark:text-slate-100 dark:hover:bg-[#283448]"
                          >
                            <span>Rejoin</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteRecent(item.roomId)}
                            aria-label={`Remove ${item.title} from history`}
                            className="inline-flex h-[38px] w-[38px] items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Frequently Asked Questions (matches Schema.org FAQPage JSON-LD) */}
        <section id="faq" className="mx-auto max-w-6xl px-6 pb-16 pt-4">
          <div className="max-w-2xl">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Frequently asked questions
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Quick answers about switching from Zoom to Relay.
            </p>
          </div>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            <article className="glass-surface rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Is Relay a free Zoom alternative with no time limit?
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Yes. Relay lets you host 1-on-1 and group HD video meetings directly in your browser with no 40-minute time limit and no paid subscription required.
              </p>
            </article>
            <article className="glass-surface rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Do guests need an account or app install to join?
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                No. Guests can join any existing meeting using the room code or invite link by entering only their name (and the passcode if the host protected the room).
              </p>
            </article>
            <article className="glass-surface rounded-2xl p-5">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Does Relay support recording, AI notes, and calendar invites?
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Yes. Hosts can record meetings, generate AI summaries and transcripts, publish shareable recap links, and send Google Calendar or .ics invites with 15-minute reminders.
              </p>
            </article>
          </div>
        </section>

        {/* PC & Mobile App Download / Install Section */}
        <section id="download-app" className="mx-auto max-w-6xl px-6 pb-16">
          <PWAInstallButton variant="card" />
        </section>
      </main>

      <footer className="glass-header border-b-0 border-t border-slate-200/70 py-8 dark:border-white/10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-6 text-sm text-slate-500 sm:flex-row sm:items-center dark:text-slate-400">
          <div className="flex items-center gap-3">
            <RelayLogo size="sm" />
            <span>· Free HD meetings in your browser</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-white">Capabilities</a>
            <a href="#compare" className="hover:text-slate-900 dark:hover:text-white">Compare</a>
            <a href="#meetings" className="hover:text-slate-900 dark:hover:text-white">Meetings</a>
            <a href="#faq" className="hover:text-slate-900 dark:hover:text-white">FAQ</a>
          </div>
        </div>
      </footer>

      <CloudLibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        onOpenAuth={onOpenAuth}
      />
    </div>
  );
};
