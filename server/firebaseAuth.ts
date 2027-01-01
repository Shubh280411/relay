import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request } from 'express';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

const DEFAULT_ADMIN_EMAIL = 'shubh280411@gmail.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CertCache | null = null;
let cachedProjectId: string | null = null;

function getFirebaseProjectId(): string {
  if (cachedProjectId) return cachedProjectId;
  const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
  if (fromEnv) {
    cachedProjectId = fromEnv;
    return fromEnv;
  }
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: unknown };
      if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        cachedProjectId = parsed.projectId.trim();
        return cachedProjectId;
      }
    }
  } catch {
    // Fallback empty below
  }
  return '';
}

export function getAllowedAdminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS?.trim();
  if (raw) {
    const list = raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (list.length > 0) return new Set(list);
  }
  return new Set([DEFAULT_ADMIN_EMAIL.toLowerCase()]);
}

async function fetchGoogleCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }
  const response = await fetch(GOOGLE_CERTS_URL, { method: 'GET' });
  if (!response.ok) {
    throw new Error(`Failed to fetch Firebase public certificates (${response.status}).`);
  }
  const certs = (await response.json()) as Record<string, string>;
  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(3600 * 6, Number(maxAgeMatch[1]))) : 3600;
  certCache = {
    certs,
    expiresAt: now + maxAgeSec * 1000,
  };
  return certs;
}

function base64UrlToBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name?: string;
}

export async function verifyFirebaseIdToken(token: string): Promise<VerifiedFirebaseUser | null> {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const projectId = getFirebaseProjectId();
  if (!projectId) return null;

  try {
    const header = JSON.parse(base64UrlToBuffer(parts[0]).toString('utf8')) as {
      alg?: unknown;
      kid?: unknown;
    };
    if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
      return null;
    }

    const payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8')) as {
      aud?: unknown;
      iss?: unknown;
      exp?: unknown;
      iat?: unknown;
      sub?: unknown;
      email?: unknown;
      email_verified?: unknown;
      name?: unknown;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) return null;

    let certs = await fetchGoogleCerts(false);
    let certPem = certs[header.kid];
    if (!certPem) {
      certs = await fetchGoogleCerts(true);
      certPem = certs[header.kid];
    }
    if (!certPem) return null;

    const signedData = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
    const signature = base64UrlToBuffer(parts[2]);
    const valid = crypto.verify('RSA-SHA256', signedData, certPem, signature);
    if (!valid) return null;

    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    return {
      uid: payload.sub,
      email,
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === 'string' ? payload.name.trim() : undefined,
    };
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return '';
  if (!header.toLowerCase().startsWith('bearer ')) return '';
  return header.slice(7).trim();
}

export async function verifyAdminRequest(
  req: Request
): Promise<{ ok: true; user: VerifiedFirebaseUser } | { ok: false; status: number; error: string }> {
  const token = extractBearerToken(req);
  if (!token) {
    return { ok: false, status: 401, error: 'Authentication required.' };
  }
  const user = await verifyFirebaseIdToken(token);
  if (!user) {
    return { ok: false, status: 401, error: 'Invalid or expired sign-in token.' };
  }
  if (!user.emailVerified || !user.email) {
    return { ok: false, status: 403, error: 'A verified email account is required for admin access.' };
  }
  const allowed = getAllowedAdminEmails();
  if (!allowed.has(user.email)) {
    return { ok: false, status: 403, error: 'You do not have permission to access the admin panel.' };
  }
  return { ok: true, user };
}

export async function verifyUserRequest(
  req: Request
): Promise<{ ok: true; user: VerifiedFirebaseUser } | { ok: false; status: number; error: string }> {
  const token = extractBearerToken(req);
  if (!token) {
    return { ok: false, status: 401, error: 'Please sign in first.' };
  }
  const user = await verifyFirebaseIdToken(token);
  if (!user) {
    return { ok: false, status: 401, error: 'Invalid or expired sign-in token.' };
  }
  return { ok: true, user };
}

