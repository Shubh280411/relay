/* eslint-disable @typescript-eslint/no-require-imports */
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell, desktopCapturer } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const APP_NAME = 'Relay';
const REPO = 'Shubh280411/relay';
const cachePath = () => path.join(app.getPath('userData'), 'relay-server.json');
const bakedConfigPath = () => path.join(__dirname, 'server-url.json');
const offlinePage = () => path.join(__dirname, 'offline.html');

let mainWindow = null;
let activeServerUrl = null;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function normalizeUrl(input) {
  if (typeof input !== 'string' || !input.trim()) return null;
  try {
    const url = new URL(input.trim());
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return url.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function saveServerUrl(url) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(cachePath(), `${JSON.stringify({ url }, null, 2)}\n`, 'utf8');
}

function sameOrigin(url, originUrl) {
  if (!url || !originUrl) return false;
  try {
    return new URL(url).origin === new URL(originUrl).origin;
  } catch {
    return false;
  }
}

/** Auto-detect the hosted Relay URL from the repo's deployment.json or homepage. */
async function discoverServerUrl() {
  const cacheBust = `?t=${Date.now()}`;
  const candidates = await Promise.allSettled([
    fetch(`https://raw.githubusercontent.com/${REPO}/main/deployment.json${cacheBust}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => normalizeUrl(d && d.serverUrl)),
    fetch(`https://api.github.com/repos/${REPO}${cacheBust}`, {
      headers: { Accept: 'application/vnd.github+json' },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => normalizeUrl(d && d.homepage)),
  ]);
  for (const result of candidates) {
    if (result.status === 'fulfilled' && result.value) return result.value;
  }
  return null;
}

function applyPermissionHandlers(serverUrl) {
  const ses = session.defaultSession;
  const granted = new Set([
    'media',
    'display-capture',
    'clipboard-read',
    'clipboard-sanitized-write',
    'notifications',
    'fullscreen',
    'speaker-selection',
    'window-management',
  ]);

  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    callback(sameOrigin(details && details.requestingUrl, serverUrl) && granted.has(permission));
  });

  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    return granted.has(permission) && sameOrigin(requestingOrigin, serverUrl);
  });

  ses.setDisplayMediaRequestHandler((request, callback) => {
    if (!sameOrigin(request.securityOrigin, serverUrl)) {
      callback(null);
      return;
    }
    desktopCapturer
      .getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 } })
      .then((sources) => {
        if (!sources.length) {
          callback(null);
          return;
        }
        callback({
          video: sources[0],
          ...(request.audioRequested && process.platform === 'win32' ? { audio: 'loopback' } : {}),
        });
      })
      .catch(() => callback(null));
  });
}

async function loadApp(refresh = false) {
  if (refresh) {
    try {
      fs.rmSync(cachePath(), { force: true });
    } catch {
      // ignore
    }
  }

  activeServerUrl =
    normalizeUrl(readJson(cachePath()).url) ||
    normalizeUrl(readJson(bakedConfigPath()).url) ||
    (await discoverServerUrl());

  applyPermissionHandlers(activeServerUrl || 'https://invalid.local');

  if (!mainWindow || mainWindow.isDestroyed()) return;

  if (activeServerUrl) {
    saveServerUrl(activeServerUrl);
    try {
      await mainWindow.loadURL(activeServerUrl);
      return;
    } catch (error) {
      if (refresh) {
        dialog.showErrorBox('Relay', `Could not reach ${activeServerUrl}: ${error.message}`);
      }
    }
  }
  mainWindow.loadFile(offlinePage());
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    show: false,
    backgroundColor: '#0b0f17',
    title: APP_NAME,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (sameOrigin(url, activeServerUrl)) return { action: 'allow' };
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith('file://') || sameOrigin(url, activeServerUrl)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
  });

  loadApp();
}

function buildMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: APP_NAME,
        submenu: [
          {
            label: 'Reconnect to Relay',
            click: () => loadApp(true),
          },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'forceReload' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      { role: 'windowMenu' },
    ])
  );
}

ipcMain.handle('relay:retry', () => loadApp(true));

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    buildMenu();
    createMainWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
