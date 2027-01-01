import type {
  MeetingSummaryNotes,
  TranscriptEntry,
} from '../shared/types';
import { formatClockTime, formatElapsed } from './format';

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Failed to read audio data.'));
        return;
      }
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio file.'));
    reader.readAsDataURL(blob);
  });
}

export function buildTranscriptText(entries: TranscriptEntry[]): string {
  return entries
    .map((entry) => `[${formatClockTime(entry.timestamp)}] ${entry.label}: ${entry.text}`)
    .join('\n\n');
}

export function formatMeetingNotesMarkdown(params: {
  title: string;
  roomId: string;
  durationSec: number;
  participants: string[];
  summary: MeetingSummaryNotes | null;
  transcript: TranscriptEntry[];
}): string {
  const lines: string[] = [];
  const heading = params.summary?.headline || params.title || 'Meeting Notes';
  lines.push(`# ${heading}`);
  lines.push('');
  lines.push(`- **Meeting:** ${params.title || 'HD Meeting'}`);
  lines.push(`- **Room Code:** \`${params.roomId}\``);
  lines.push(`- **Duration:** ${formatElapsed(params.durationSec)}`);
  if (params.participants.length > 0) {
    lines.push(`- **Participants:** ${params.participants.join(', ')}`);
  }
  lines.push(`- **Exported:** ${new Date().toLocaleString()}`);
  lines.push('');

  if (params.summary) {
    if (params.summary.overview) {
      lines.push('## Overview');
      lines.push(params.summary.overview);
      lines.push('');
    }
    if (params.summary.keyTakeaways.length > 0) {
      lines.push('## Key Takeaways');
      for (const item of params.summary.keyTakeaways) {
        lines.push(`- ${item}`);
      }
      lines.push('');
    }
    if (params.summary.decisions.length > 0) {
      lines.push('## Decisions');
      for (const item of params.summary.decisions) {
        lines.push(`- ${item}`);
      }
      lines.push('');
    }
    if (params.summary.actionItems.length > 0) {
      lines.push('## Action Items');
      for (const item of params.summary.actionItems) {
        const due = item.due ? ` *(due: ${item.due})*` : '';
        lines.push(`- [ ] **${item.owner}:** ${item.task}${due}`);
      }
      lines.push('');
    }
    if (params.summary.followUpQuestions.length > 0) {
      lines.push('## Open Questions');
      for (const item of params.summary.followUpQuestions) {
        lines.push(`- ${item}`);
      }
      lines.push('');
    }
  }

  if (params.transcript.length > 0) {
    lines.push('## Transcript & Notes');
    for (const entry of params.transcript) {
      lines.push(`**[${formatClockTime(entry.timestamp)}] ${entry.label}**`);
      lines.push(entry.text);
      lines.push('');
    }
  }

  return lines.join('\n').trim() + '\n';
}

export function formatMeetingNotesPlainText(params: {
  title: string;
  roomId: string;
  durationSec: number;
  participants: string[];
  summary: MeetingSummaryNotes | null;
  transcript: TranscriptEntry[];
}): string {
  return formatMeetingNotesMarkdown(params)
    .replace(/^#+\s*/gm, '')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/`/g, '')
    .replace(/^- \[ \] /gm, '[ ] ');
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function sanitizeFilename(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || 'relay-meeting';
}
