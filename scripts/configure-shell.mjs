#!/usr/bin/env node
/**
 * Configure the Android (Capacitor) and Windows (Electron) shells automatically.
 *
 * The hosted Relay URL is resolved in this order (no prompt is ever shown in the apps):
 *   1. An explicit URL argument or RELAY_SERVER_URL / APP_URL env var
 *   2. deployment.json -> serverUrl
 *   3. GitHub repository homepage (api.github.com/repos/Shubh280411/relay)
 *
 * Usage:
 *   node scripts/configure-shell.mjs                 # auto-resolve
 *   node scripts/configure-shell.mjs https://...     # explicit override
 *   node scripts/configure-shell.mjs https://... --save   # also write deployment.json
 */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const REPO = 'Shubh280411/relay';
const deploymentPath = path.join(root, 'deployment.json');
const capacitorConfigPath = path.join(root, 'capacitor.config.json');
const electronDir = path.join(root, 'electron');

const deployment = JSON.parse(fs.readFileSync(deploymentPath, 'utf8'));
const capacitorConfig = JSON.parse(fs.readFileSync(capacitorConfigPath, 'utf8'));
const args = process.argv.slice(2);
const explicitArg = args.find((a) => !a.startsWith('--'));
const envUrl = process.env.RELAY_SERVER_URL || process.env.APP_URL || '';

async function githubHomepage() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://api.github.com/repos/${REPO}`, {
      signal: controller.signal,
      headers: { Accept: 'application/vnd.github+json' },
    });
    clearTimeout(timer);
    if (!res.ok) return '';
    const data = await res.json();
    return typeof data.homepage === 'string' ? data.homepage.trim() : '';
  } catch {
    return '';
  }
}

function normalizeUrl(input) {
  if (typeof input !== 'string' || !input.trim()) return null;
  let url;
  try {
    url = new URL(input.trim());
  } catch {
    throw new Error(`Invalid Relay server URL: "${input}" (expected http(s)://host)`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error(`Invalid Relay server URL protocol: "${url.protocol}"`);
  }
  return url.toString().replace(/\/+$/, '');
}

const rawUrl =
  explicitArg ??
  (envUrl || deployment.serverUrl || (await githubHomepage()) || '');
const serverUrl = normalizeUrl(rawUrl);
const cleartext = serverUrl?.startsWith('http://') ?? false;

if (args.includes('--save') && serverUrl) {
  deployment.serverUrl = serverUrl;
  fs.writeFileSync(deploymentPath, `${JSON.stringify(deployment, null, 2)}\n`, 'utf8');
}

capacitorConfig.android = {
  ...capacitorConfig.android,
  allowNavigation: ['*'],
};
if (serverUrl) {
  capacitorConfig.server = {
    url: serverUrl,
    cleartext,
    androidScheme: 'https',
  };
  delete capacitorConfig.startPath;
} else {
  delete capacitorConfig.server;
  capacitorConfig.startPath = 'relay-native.html';
}
fs.writeFileSync(capacitorConfigPath, `${JSON.stringify(capacitorConfig, null, 2)}\n`, 'utf8');

fs.mkdirSync(electronDir, { recursive: true });
fs.writeFileSync(
  path.join(electronDir, 'server-url.json'),
  `${JSON.stringify({ url: serverUrl, repo: REPO }, null, 2)}\n`,
  'utf8',
);

const androidCapacitorConfig = path.join(
  root,
  'android',
  'app',
  'src',
  'main',
  'assets',
  'capacitor.config.json',
);
if (fs.existsSync(androidCapacitorConfig)) {
  fs.writeFileSync(androidCapacitorConfig, `${JSON.stringify(capacitorConfig, null, 2)}\n`, 'utf8');
}

console.log(
  serverUrl
    ? `Relay shell configured for: ${serverUrl}`
    : 'No published Relay URL yet — apps will auto-detect it from GitHub (no input prompt).',
);
