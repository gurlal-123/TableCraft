import { app, BrowserWindow, dialog, Menu, shell } from 'electron';
import os from 'os';
import path from 'path';

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow: BrowserWindow | null = null;
let activePort = Number(process.env.PORT || 3000);

function getLanUrls(port: number): string[] {
  const urls: string[] = [];
  const nets = os.networkInterfaces();
  for (const ifaces of Object.values(nets)) {
    if (!ifaces) continue;
    for (const iface of ifaces) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return Array.from(new Set(urls));
}

async function bootLocalServerAndWindow() {
  process.env.NODE_ENV = 'production';
  process.env.TABLECRAFT_NO_AUTOSTART = '1';
  process.env.TABLECRAFT_DATA_DIR = path.join(app.getPath('userData'), 'data');
  process.env.TABLECRAFT_DIST_DIR = path.resolve(__dirname, '../dist');

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const serverModule = require('./server.cjs') as {
    startServer: (customPort?: number) => Promise<{ port: number }>;
  };

  const started = await serverModule.startServer(activePort);
  activePort = started.port;

  mainWindow = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    title: 'TableCraft',
    icon: path.resolve(__dirname, '../public/icon-512.png'),
    autoHideMenuBar: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  await mainWindow.loadURL(`http://127.0.0.1:${activePort}`);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function buildAppMenu() {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: 'TableCraft',
      submenu: [
        {
          label: 'Multi-Device LAN URL & Storage Info',
          click: () => {
            const urls = getLanUrls(activePort);
            const urlText = urls.length > 0 ? urls.join('\n') : `http://localhost:${activePort}`;
            dialog.showMessageBox({
              type: 'info',
              title: 'TableCraft Host & Multi-Device Access',
              message: 'Local Host Server Running',
              detail: `Connect other laptops, tablets, or phones on the same Wi-Fi:\n\n${urlText}\n\nLocal Database Folder:\n${path.join(app.getPath('userData'), 'data')}`,
            });
          },
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  buildAppMenu();
  await bootLocalServerAndWindow();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await bootLocalServerAndWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
