const { app, BrowserWindow, Menu, protocol, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const APP_SCHEME = 'tabiledger';
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const ICON_PATH = path.resolve(__dirname, '..', 'build', 'icon.ico');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

let mainWindow = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

function isSafeExternalUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function isAllowedInAppUrl(rawUrl) {
  if (rawUrl.startsWith(`${APP_SCHEME}://`) || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
    return true;
  }
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl && rawUrl.startsWith(devUrl)) {
    return true;
  }
  return false;
}

function resolveDistFile(requestUrl) {
  const url = new URL(requestUrl);
  let relPath = decodeURIComponent(url.pathname || '/');
  if (relPath.startsWith('/')) {
    relPath = relPath.slice(1);
  }
  if (!relPath || relPath === 'index.html') {
    return path.join(DIST_DIR, 'index.html');
  }

  const candidate = path.resolve(DIST_DIR, relPath);
  const insideDist = candidate === DIST_DIR || candidate.startsWith(DIST_DIR + path.sep);
  if (insideDist && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return candidate;
  }

  // SPA fallback only for non-asset routes
  if (!path.extname(relPath)) {
    return path.join(DIST_DIR, 'index.html');
  }
  return null;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 920,
    minHeight: 640,
    title: 'TabiLedger',
    icon: fs.existsSync(ICON_PATH) ? ICON_PATH : undefined,
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  if (!process.env.VITE_DEV_SERVER_URL) {
    Menu.setApplicationMenu(null);
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedInAppUrl(url)) {
      event.preventDefault();
      if (isSafeExternalUrl(url)) {
        void shell.openExternal(url);
      }
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadURL(`${APP_SCHEME}://app/index.html`);
  }

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  mainWindow = win;
}

app.whenReady().then(() => {
  if (process.platform === 'win32') {
    app.setAppUserModelId('app.tabiledger.finance');
  }

  protocol.handle(APP_SCHEME, (request) => {
    const filePath = resolveDistFile(request.url);
    if (!filePath) {
      return new Response('Not Found', { status: 404 });
    }
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = fs.readFileSync(filePath);
    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
