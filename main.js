const { app, BrowserWindow, ipcMain, Tray, Menu, globalShortcut, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');

const DATA_FILE = path.join(app.getPath('userData'), 'todo-data.json');
const STATE_FILE = path.join(app.getPath('userData'), 'window-state.json');

const DEFAULT_EXPANDED = { width: 920, height: 560 };
const MINI_WIDTH = 312;
const MINI_HEIGHT = 368;

let mainWindow = null;
let tray = null;
let isQuitting = false;

let winState = {
  collapsed: true,
  alwaysOnTop: true,
  hideCompleted: false,
  expandedSize: { ...DEFAULT_EXPANDED },
  miniPos: null,
  expandedPos: null
};

function readJsonSafe(filePath, fallback) {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (_) {}
  return fallback;
}

function writeJsonSafe(filePath, obj) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf8');
  } catch (_) {}
}

function loadWindowState() {
  const saved = readJsonSafe(STATE_FILE, null);
  if (saved) {
    winState = {
      ...winState,
      ...saved,
      expandedSize: {
        width: Math.max(540, saved.expandedSize?.width || DEFAULT_EXPANDED.width),
        height: Math.max(380, saved.expandedSize?.height || DEFAULT_EXPANDED.height)
      }
    };
  }
}

function saveWindowState() {
  writeJsonSafe(STATE_FILE, winState);
}

function clampToWorkArea(x, y, width, height) {
  const point = { x: x ?? 0, y: y ?? 0 };
  const display = screen.getDisplayNearestPoint(point) || screen.getPrimaryDisplay();
  const wa = display.workArea;
  const w = Math.min(width, wa.width - 16);
  const h = Math.min(height, wa.height - 16);
  let nx = x;
  let ny = y;
  if (nx == null || ny == null) {
    nx = wa.x + wa.width - w - 28;
    ny = wa.y + 44;
  } else {
    nx = Math.max(wa.x + 8, Math.min(wa.x + wa.width - w - 8, nx));
    ny = Math.max(wa.y + 8, Math.min(wa.y + wa.height - h - 8, ny));
  }
  return { x: Math.round(nx), y: Math.round(ny), width: Math.round(w), height: Math.round(h) };
}

function createTrayIcon() {
  const icoPath = path.join(__dirname, 'assets', 'NodeDial.ico');
  if (fs.existsSync(icoPath)) {
    return nativeImage.createFromPath(icoPath);
  }
  const pngPath = path.join(__dirname, 'assets', 'NodeDial.png');
  return nativeImage.createFromPath(pngPath);
}

function applyModeBounds(collapsed, miniHeightOverride) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const currentBounds = mainWindow.getBounds();

  if (collapsed) {
    // Save current expanded position & size before collapsing
    if (!winState.collapsed) {
      winState.expandedPos = { x: currentBounds.x, y: currentBounds.y };
      winState.expandedSize = {
        width: Math.max(540, currentBounds.width),
        height: Math.max(380, currentBounds.height)
      };
    }
    winState.collapsed = true;
    const targetH = miniHeightOverride ? Math.max(96, Math.min(480, Math.round(miniHeightOverride))) : MINI_HEIGHT;
    const anchorX = winState.miniPos ? winState.miniPos.x : currentBounds.x + currentBounds.width - MINI_WIDTH;
    const anchorY = winState.miniPos ? winState.miniPos.y : currentBounds.y;
    const next = clampToWorkArea(anchorX, anchorY, MINI_WIDTH, targetH);
    mainWindow.setBounds(next, false);
    winState.miniPos = { x: next.x, y: next.y };
  } else {
    if (winState.collapsed) {
      winState.miniPos = { x: currentBounds.x, y: currentBounds.y };
    }
    winState.collapsed = false;
    const targetW = winState.expandedSize.width;
    const targetH = winState.expandedSize.height;
    let anchorX = winState.expandedPos?.x;
    let anchorY = winState.expandedPos?.y;
    if (anchorX == null || anchorY == null) {
      const wa = screen.getPrimaryDisplay().workArea;
      anchorX = wa.x + Math.round((wa.width - targetW) / 2);
      anchorY = wa.y + Math.round((wa.height - targetH) / 2);
    }
    const next = clampToWorkArea(anchorX, anchorY, targetW, targetH);
    mainWindow.setBounds(next, false);
    mainWindow.focus();
    winState.expandedPos = { x: next.x, y: next.y };
  }
  saveWindowState();
}

function createWindow() {
  loadWindowState();

  const initBounds = winState.collapsed
    ? clampToWorkArea(winState.miniPos?.x, winState.miniPos?.y, MINI_WIDTH, MINI_HEIGHT)
    : clampToWorkArea(
        winState.expandedPos?.x,
        winState.expandedPos?.y,
        winState.expandedSize.width,
        winState.expandedSize.height
      );

  mainWindow = new BrowserWindow({
    title: '',
    icon: path.join(__dirname, 'assets', 'NodeDial.ico'),
    x: initBounds.x,
    y: initBounds.y,
    width: initBounds.width,
    height: initBounds.height,
    frame: false,
    thickFrame: false,
    roundedCorners: false,
    autoHideMenuBar: true,
    transparent: true,
    resizable: false,
    focusable: true,
    alwaysOnTop: winState.alwaysOnTop,
    hasShadow: false,
    skipTaskbar: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.removeMenu();
  mainWindow.setSkipTaskbar(true);
  mainWindow.setAlwaysOnTop(winState.alwaysOnTop, 'floating');
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('moved', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const b = mainWindow.getBounds();
    if (winState.collapsed) {
      winState.miniPos = { x: b.x, y: b.y };
    } else {
      winState.expandedPos = { x: b.x, y: b.y };
    }
    saveWindowState();
  });

  mainWindow.on('resized', () => {
    if (!mainWindow || mainWindow.isDestroyed() || winState.collapsed) return;
    const b = mainWindow.getBounds();
    winState.expandedSize = { width: b.width, height: b.height };
    saveWindowState();
    mainWindow.webContents.send('window-resized', winState.expandedSize);
  });

  mainWindow.on('blur', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const [w, h] = mainWindow.getSize();
    mainWindow.setSize(w, h, false);
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('NodeDial · 桌面脑图待办 (Alt+Q 呼出)');

  const rebuildMenu = () => {
    const contextMenu = Menu.buildFromTemplate([
      {
        label: '展开脑图面板',
        click: () => {
          mainWindow.show();
          mainWindow.focus();
          applyModeBounds(false);
          mainWindow.webContents.send('mode-changed', { collapsed: false, expandedSize: winState.expandedSize });
        }
      },
      {
        label: '收起为迷你仪表',
        click: () => {
          mainWindow.show();
          applyModeBounds(true);
          mainWindow.webContents.send('mode-changed', { collapsed: true, expandedSize: winState.expandedSize });
        }
      },
      { type: 'separator' },
      {
        label: '始终置顶',
        type: 'checkbox',
        checked: winState.alwaysOnTop,
        click: (item) => {
          winState.alwaysOnTop = item.checked;
          mainWindow.setAlwaysOnTop(winState.alwaysOnTop, 'floating');
          saveWindowState();
          mainWindow.webContents.send('pin-changed', winState.alwaysOnTop);
        }
      },
      {
        label: '重置窗口位置与默认尺寸',
        click: () => {
          winState.expandedSize = { ...DEFAULT_EXPANDED };
          winState.miniPos = null;
          winState.expandedPos = null;
          saveWindowState();
          mainWindow.show();
          applyModeBounds(winState.collapsed);
          mainWindow.webContents.send('window-resized', winState.expandedSize);
        }
      },
      { type: 'separator' },
      {
        label: '退出 NodeDial',
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ]);
    tray.setContextMenu(contextMenu);
  };

  rebuildMenu();
  tray.on('click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (winState.collapsed) {
      mainWindow.showInactive();
      mainWindow.moveTop();
    } else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

// ================= IPC HANDLERS =================
ipcMain.handle('get-init-state', () => {
  const data = readJsonSafe(DATA_FILE, null);
  return {
    data,
    windowState: winState
  };
});

ipcMain.handle('save-data', (_e, todoData) => {
  writeJsonSafe(DATA_FILE, todoData);
  return true;
});

ipcMain.handle('set-mode', (_e, { collapsed, miniHeight }) => {
  applyModeBounds(collapsed, miniHeight);
  return {
    collapsed: winState.collapsed,
    expandedSize: winState.expandedSize
  };
});

ipcMain.handle('set-mini-height', (_e, height) => {
  if (!mainWindow || mainWindow.isDestroyed() || !winState.collapsed) return;
  const b = mainWindow.getBounds();
  const nextH = Math.max(96, Math.min(480, Math.round(height)));
  if (Math.abs(b.height - nextH) > 2) {
    mainWindow.setBounds({ x: b.x, y: b.y, width: MINI_WIDTH, height: nextH }, false);
  }
});

ipcMain.handle('set-expanded-size', (_e, { width, height }) => {
  if (!mainWindow || mainWindow.isDestroyed()) return winState.expandedSize;
  const b = mainWindow.getBounds();
  const next = clampToWorkArea(b.x, b.y, Math.max(540, width), Math.max(380, height));
  winState.expandedSize = { width: next.width, height: next.height };
  if (!winState.collapsed) {
    mainWindow.setBounds(next, false);
  }
  saveWindowState();
  return winState.expandedSize;
});

ipcMain.on('resize-window-live', (_e, { width, height }) => {
  if (!mainWindow || mainWindow.isDestroyed() || winState.collapsed) return;
  const b = mainWindow.getBounds();
  const nw = Math.max(540, Math.round(width));
  const nh = Math.max(380, Math.round(height));
  mainWindow.setBounds({ x: b.x, y: b.y, width: nw, height: nh }, false);
  winState.expandedSize = { width: nw, height: nh };
});

ipcMain.handle('commit-window-size', () => {
  saveWindowState();
  return winState.expandedSize;
});

ipcMain.handle('set-hide-completed', (_e, val) => {
  winState.hideCompleted = !!val;
  saveWindowState();
  return winState.hideCompleted;
});

ipcMain.handle('toggle-pin', () => {
  winState.alwaysOnTop = !winState.alwaysOnTop;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(winState.alwaysOnTop, 'floating');
  }
  saveWindowState();
  return winState.alwaysOnTop;
});

ipcMain.handle('hide-window', () => {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (winState.collapsed) {
        mainWindow.showInactive();
        mainWindow.moveTop();
      } else {
        mainWindow.show();
        mainWindow.focus();
      }
      mainWindow.setAlwaysOnTop(winState.alwaysOnTop, 'floating');
    }
  });

  app.whenReady().then(() => {
  createWindow();
  createTray();

  globalShortcut.register('Alt+Q', () => {
    if (!mainWindow) return;
    if (!mainWindow.isVisible()) {
      mainWindow.show();
      if (!winState.collapsed) mainWindow.focus();
    } else if (winState.collapsed) {
      applyModeBounds(false);
      mainWindow.focus();
      mainWindow.webContents.send('mode-changed', { collapsed: false, expandedSize: winState.expandedSize });
    } else {
      applyModeBounds(true);
      mainWindow.webContents.send('mode-changed', { collapsed: true, expandedSize: winState.expandedSize });
    }
  });
  });
}

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
