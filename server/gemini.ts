import { GoogleGenAI } from '@google/genai';

// Shared server-side client for text summarization (gemini-helium)
export const geminiAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Dedicated v1beta client required for audio transcription (gemini-3.5-transcribe)
export const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

export interface SummaryResult {
  headline: string;
  overview: string;
  keyTakeaways: string[];
  decisions: string[];
  actionItems: Array<{ owner: string; task: string; due?: string }>;
  followUpQuestions: string[];
  generatedAt: number;
}

const SUMMARY_SCHEMA = {
  type: 'object',
  properties: {
    headline: {
      type: 'string',
      description: 'A crisp 5-10 word headline capturing the meeting theme.',
    },
    overview: {
      type: 'string',
      description: 'A concise 2-3 sentence executive summary of what was discussed.',
    },
    keyTakeaways: {
      type: 'array',
      items: { type: 'string' },
      description: '3-8 concise bullet points of the most important takeaways.',
    },
    decisions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Concrete decisions made during the meeting. Empty array if none.',
    },
    actionItems: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          owner: { type: 'string', description: 'Person responsible or "Team" if unspecified.' },
          task: { type: 'string', description: 'Clear action item to complete.' },
          due: { type: 'string', description: 'Due date or timeframe if mentioned, otherwise empty string.' },
        },
        required: ['owner', 'task'],
      },
      description: 'Action items extracted from the discussion. Empty array if none.',
    },
    followUpQuestions: {
      type: 'array',
      items: { type: 'string' },
      description: 'Open questions or items to revisit next time. Empty array if none.',
    },
  },
  required: ['headline', 'overview', 'keyTakeaways', 'decisions', 'actionItems', 'followUpQuestions'],
};

function sanitizeStringArray(value: unknown, maxItems = 12, maxLen = 400): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().slice(0, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

export async function transcribeAudioClip(
  audioBase64: string,
  mimeType: string,
  languageHint?: string
): Promise<string> {
  const hint =
    languageHint === 'hi-IN'
      ? ' Spoken language is primarily Hindi (or Hinglish). Transcribe accurately in Devanagari script or natural Hindi-English mix as spoken.'
      : languageHint === 'en-US'
        ? ' Spoken language is primarily English.'
        : '';

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.5-transcribe',
    input: [
      {
        type: 'audio',
        data: audioBase64,
        mime_type: mimeType,
      },
      {
        type: 'text',
        text: `Transcribe this meeting audio accurately with natural punctuation. If there is only silence, background noise, or no clear speech, return an empty string.${hint} If multiple speakers are distinguishable, separate paragraphs cleanly.`,
      },
    ],
    store: false,
  });

  const text = interaction.output_text?.trim() ?? '';
  return text;
}

export async function summarizeMeetingNotes(input: {
  roomTitle: string;
  transcript: string;
  chatLog: string;
  participants: string[];
  durationSec: number;
}): Promise<SummaryResult> {
  const mins = Math.max(1, Math.round((input.durationSec || 0) / 60));
  const promptParts = [
    `Meeting Title: ${input.roomTitle || 'HD Meeting'}`,
    `Duration: ~${mins} min`,
    input.participants.length > 0
      ? `Participants: ${input.participants.join(', ')}`
      : '',
    input.transcript ? `\n--- TRANSCRIPT ---\n${input.transcript}` : '',
    input.chatLog ? `\n--- CHAT MESSAGES ---\n${input.chatLog}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const interaction = await geminiAi.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are an expert executive meeting assistant. Analyze the provided meeting transcript and optional chat messages, then produce accurate, grounded meeting notes strictly based on what is present. Never fabricate facts, owners, or deadlines that were not mentioned. Use "Team" if an action item has no named owner.',
    input: promptParts,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: SUMMARY_SCHEMA,
    },
    store: false,
  });

  const rawJson = interaction.output_text?.trim() || '{}';
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawJson) as Record<string, unknown>;
  } catch {
    throw new Error('Could not parse structured meeting summary from AI response.');
  }

  const rawActions = Array.isArray(parsed.actionItems) ? parsed.actionItems : [];
  const actionItems = rawActions
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      owner: typeof item.owner === 'string' && item.owner.trim() ? item.owner.trim().slice(0, 60) : 'Team',
      task: typeof item.task === 'string' ? item.task.trim().slice(0, 300) : '',
      ...(typeof item.due === 'string' && item.due.trim()
        ? { due: item.due.trim().slice(0, 60) }
        : {}),
    }))
    .filter((item) => item.task.length > 0)
    .slice(0, 15);

  return {
    headline:
      typeof parsed.headline === 'string' && parsed.headline.trim()
        ? parsed.headline.trim().slice(0, 140)
        : input.roomTitle || 'Meeting Summary',
    overview:
      typeof parsed.overview === 'string' ? parsed.overview.trim().slice(0, 1200) : '',
    keyTakeaways: sanitizeStringArray(parsed.keyTakeaways, 12, 400),
    decisions: sanitizeStringArray(parsed.decisions, 12, 400),
    actionItems,
    followUpQuestions: sanitizeStringArray(parsed.followUpQuestions, 10, 300),
    generatedAt: Date.now(),
  };
}

export async function translateCaptionText(
  text: string,
  targetLang: string
): Promise<string> {
  const cleanText = text.trim().slice(0, 400);
  if (!cleanText) return '';
  const langName = targetLang === 'hi' ? 'Hindi (Devanagari script)' : 'English';
  const interaction = await geminiAi.interactions.create({
    model: 'gemini-helium',
    system_instruction:
      'You are a concise real-time meeting subtitle translator. Output ONLY the translated subtitle text with no quotes, explanations, or extra commentary.',
    input: `Translate this live meeting caption to ${langName}: ${cleanText}`,
    generation_config: {
      thinking_level: 'low',
    },
    store: false,
  });
  return (interaction.output_text ?? '').trim().slice(0, 500);
}

export function formatGeminiError(error: unknown): { status: number; message: string } {
  const errObj = error as { status?: number; message?: string; code?: string } | null;
  const status = typeof errObj?.status === 'number' ? errObj.status : 500;
  const msg = typeof errObj?.message === 'string' ? errObj.message : 'AI service error.';

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      message: 'AI notes are unavailable because no Gemini API key is configured in Settings > Secrets.',
    };
  }
  if (status === 401 || status === 403 || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: 'Gemini API key is invalid or unauthorized. Please check Settings > Secrets.',
    };
  }
  if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Gemini API quota reached. Please wait a moment or check your billing tier in Settings > Secrets.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 502,
    message: msg.slice(0, 240) || 'Failed to process AI request.',
  };
}
