import type {
  RecentMeeting,
  ScheduledMeeting,
  VideoQualityPreset,
  VirtualBackgroundId,
} from '../shared/types';

const KEYS = {
  displayName: 'relay_display_name',
  quality: 'relay_quality_preset',
  recentMeetings: 'relay_recent_meetings',
  scheduledMeetings: 'relay_scheduled_meetings',
  mirrorVideo: 'relay_mirror_video',
  theme: 'relay_theme',
  virtualBackground: 'relay_virtual_bg',
  avatarUrl: 'relay_avatar_url',
};

export type ThemeMode = 'light' | 'dark';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

export function getSavedDisplayName(): string {
  try {
    return window.localStorage.getItem(KEYS.displayName) || '';
  } catch {
    return '';
  }
}

export function saveDisplayName(name: string): void {
  try {
    window.localStorage.setItem(KEYS.displayName, name.trim().slice(0, 48));
  } catch {
    // Ignore
  }
}

export function getSavedQuality(): VideoQualityPreset {
  try {
    const value = window.localStorage.getItem(KEYS.quality);
    if (value === '1080p' || value === '720p' || value === '480p') return value;
    return '1080p';
  } catch {
    return '1080p';
  }
}

export function saveQuality(quality: VideoQualityPreset): void {
  try {
    window.localStorage.setItem(KEYS.quality, quality);
  } catch {
    // Ignore
  }
}

export function getSavedMirrorVideo(): boolean {
  try {
    const val = window.localStorage.getItem(KEYS.mirrorVideo);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function saveMirrorVideo(mirror: boolean): void {
  try {
    window.localStorage.setItem(KEYS.mirrorVideo, String(mirror));
  } catch {
    // Ignore
  }
}

export function getRecentMeetings(): RecentMeeting[] {
  const list = readJson<RecentMeeting[]>(KEYS.recentMeetings, []);
  return Array.isArray(list) ? list : [];
}

export function upsertRecentMeeting(entry: RecentMeeting): RecentMeeting[] {
  const current = getRecentMeetings().filter((item) => item.roomId !== entry.roomId);
  const next = [entry, ...current].slice(0, 12);
  writeJson(KEYS.recentMeetings, next);
  return next;
}

export function removeRecentMeeting(roomId: string): RecentMeeting[] {
  const next = getRecentMeetings().filter((item) => item.roomId !== roomId);
  writeJson(KEYS.recentMeetings, next);
  return next;
}

export function getScheduledMeetings(): ScheduledMeeting[] {
  const list = readJson<ScheduledMeeting[]>(KEYS.scheduledMeetings, []);
  return Array.isArray(list) ? list : [];
}

export function addScheduledMeeting(entry: ScheduledMeeting): ScheduledMeeting[] {
  const next = [entry, ...getScheduledMeetings()].sort((a, b) =>
    a.scheduledFor.localeCompare(b.scheduledFor)
  );
  writeJson(KEYS.scheduledMeetings, next);
  return next;
}

export function removeScheduledMeeting(id: string): ScheduledMeeting[] {
  const next = getScheduledMeetings().filter((item) => item.id !== id);
  writeJson(KEYS.scheduledMeetings, next);
  return next;
}

export function getSavedTheme(): ThemeMode {
  try {
    const val = window.localStorage.getItem(KEYS.theme);
    if (val === 'dark' || val === 'light') return val;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
    return 'light';
  } catch {
    return 'light';
  }
}

export function saveTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(KEYS.theme, theme);
  } catch {
    // Ignore
  }
}

const VALID_VIRTUAL_BGS = new Set<VirtualBackgroundId>([
  'none',
  'blur-light',
  'blur-strong',
  'office',
  'loft',
  'studio',
  'nature',
]);

export function getSavedVirtualBackground(): VirtualBackgroundId {
  try {
    const val = window.localStorage.getItem(KEYS.virtualBackground) as VirtualBackgroundId | null;
    if (val && VALID_VIRTUAL_BGS.has(val)) return val;
    return 'none';
  } catch {
    return 'none';
  }
}

export function saveVirtualBackground(bg: VirtualBackgroundId): void {
  try {
    window.localStorage.setItem(KEYS.virtualBackground, bg);
  } catch {
    // Ignore
  }
}

export function getSavedAvatarUrl(): string {
  try {
    return window.localStorage.getItem(KEYS.avatarUrl) || '';
  } catch {
    return '';
  }
}

export function saveAvatarUrl(url: string): void {
  try {
    const clean = url.trim();
    if (!clean) {
      window.localStorage.removeItem(KEYS.avatarUrl);
    } else {
      window.localStorage.setItem(KEYS.avatarUrl, clean);
    }
  } catch {
    // Ignore storage quota errors
  }
}

