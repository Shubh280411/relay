import type { ScheduledMeeting } from '../shared/types';
import { buildMeetingUrl } from './format';

function parseScheduleDate(scheduledFor: string): Date {
  const parsed = new Date(scheduledFor);
  if (Number.isNaN(parsed.getTime())) {
    return new Date(Date.now() + 60 * 60 * 1000);
  }
  return parsed;
}

function toUtcCalendarStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function buildDescription(meeting: ScheduledMeeting, inviteUrl: string): string {
  const lines = [
    `Join Relay HD Meeting: ${inviteUrl}`,
    `Room Code: ${meeting.roomId}`,
    meeting.hasPasscode ? 'Passcode required (shared separately by host).' : 'Guests can join with just a name — no account needed.',
  ];
  if (meeting.notes.trim()) {
    lines.push('', `Agenda: ${meeting.notes.trim()}`);
  }
  return lines.join('\n');
}

export function buildGoogleCalendarUrl(meeting: ScheduledMeeting, durationMinutes = 60): string {
  const start = parseScheduleDate(meeting.scheduledFor);
  const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
  const inviteUrl = buildMeetingUrl(meeting.roomId);

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: meeting.title || 'Relay HD Meeting',
    dates: `${toUtcCalendarStamp(start)}/${toUtcCalendarStamp(end)}`,
    details: buildDescription(meeting, inviteUrl),
    location: inviteUrl,
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildIcsContent(meeting: ScheduledMeeting, durationMinutes = 60): string {
  const start = parseScheduleDate(meeting.scheduledFor);
  const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
  const now = new Date();
  const inviteUrl = buildMeetingUrl(meeting.roomId);
  const description = buildDescription(meeting, inviteUrl);
  const uid = `${meeting.id.replace(/[^a-zA-Z0-9_-]/g, '')}@relay-meeting`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Relay//HD Video Meetings//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${toUtcCalendarStamp(now)}`,
    `DTSTART:${toUtcCalendarStamp(start)}`,
    `DTEND:${toUtcCalendarStamp(end)}`,
    `SUMMARY:${escapeIcsText(meeting.title || 'Relay HD Meeting')}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    `LOCATION:${escapeIcsText(inviteUrl)}`,
    `URL:${inviteUrl}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(`Reminder: ${meeting.title || 'Relay HD Meeting'} starts in 15 minutes`)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}

export function downloadMeetingIcs(meeting: ScheduledMeeting, durationMinutes = 60): void {
  const content = buildIcsContent(meeting, durationMinutes);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const safeName = (meeting.title || 'relay-meeting')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'relay-meeting';
  anchor.href = url;
  anchor.download = `${safeName}.ics`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2500);
}
