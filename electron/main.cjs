// Electron main process: window, native menus and file dialogs.
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const isMac = process.platform === 'darwin';
const devUrl = process.env.VITE_DEV_SERVER_URL;
let win = null;
let dirty = false;
let startupFile = findFileArg(process.argv);

function findFileArg(argv) {
  const f = argv.slice(1).find((a) => a.toLowerCase().endsWith('.clpcb') && fs.existsSync(a));
  return f ? path.resolve(f) : null;
}

function readFile(p) {
  return { path: p, name: path.basename(p), text: fs.readFileSync(p, 'utf8') };
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 900,
    minHeight: 560,
    title: 'Copperleaf PCB',
    backgroundColor: '#14171b',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  if (devUrl) win.loadURL(devUrl);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  // Open external links in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file:') && !(devUrl && url.startsWith(devUrl))) e.preventDefault();
  });

  win.on('close', (e) => {
    if (!dirty) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['Cancel', 'Quit without saving'],
      defaultId: 0,
      cancelId: 0,
      message: 'You have unsaved changes.',
      detail: 'Quit anyway and lose your changes?',
    });
    if (choice === 0) e.preventDefault();
  });
}

function send(cmd) {
  if (win) win.webContents.send('menu', cmd);
}

function buildMenu() {
  const item = (label, cmd, accelerator) => ({ label, accelerator, click: () => send(cmd) });
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        item('New Board', 'new', 'CmdOrCtrl+N'),
        item('Open…', 'open', 'CmdOrCtrl+O'),
        item('Open Recent…', 'open-recent', 'CmdOrCtrl+Shift+O'),
        { type: 'separator' },
        item('Save', 'save', 'CmdOrCtrl+S'),
        item('Save As…', 'saveAs', 'CmdOrCtrl+Shift+S'),
        { type: 'separator' },
        item('Export Gerber + Drill (.zip)…', 'export-gerber', 'CmdOrCtrl+E'),
        item('Preview Manufacturing Files…', 'preview', 'CmdOrCtrl+Shift+P'),
        item('Print…', 'print', 'CmdOrCtrl+P'),
        { type: 'separator' },
        item('Export Bill of Materials…', 'export-bom'),
        item('Export Pick && Place…', 'export-pnp'),
        item('Export PCB SVG…', 'export-svg'),
        item('Export Schematic SVG…', 'export-sch-svg'),
        item('Export Netlist…', 'export-netlist'),
        { type: 'separator' },
        item('Import Schematic / Netlist…', 'import-schematic'),
        item('Import Footprints…', 'import-footprints'),
        item('Import Symbols…', 'import-symbols'),
        ...(isMac ? [] : [{ type: 'separator' }, { role: 'quit' }]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        item('Undo', 'undo', 'CmdOrCtrl+Z'),
        item('Redo', 'redo', isMac ? 'Cmd+Shift+Z' : 'Ctrl+Y'),
        { type: 'separator' },
        item('Cut', 'cut', 'CmdOrCtrl+X'),
        item('Copy', 'copy', 'CmdOrCtrl+C'),
        item('Paste', 'paste', 'CmdOrCtrl+V'),
        item('Duplicate', 'duplicate', 'CmdOrCtrl+D'),
        item('Select All', 'selectAll', 'CmdOrCtrl+A'),
        { type: 'separator' },
        item('Rotate (R)', 'rotate'),
        item('Flip to Other Side (F)', 'flip'),
        item('Delete (Del)', 'delete'),
      ],
    },
    {
      label: 'View',
      submenu: [
        item('Schematic', 'mode-sch', 'CmdOrCtrl+1'),
        item('PCB', 'mode-pcb', 'CmdOrCtrl+2'),
        { type: 'separator' },
        item('Zoom to Fit (Home)', 'zoomFit'),
        item('Zoom In', 'zoomIn', 'CmdOrCtrl+='),
        item('Zoom Out', 'zoomOut', 'CmdOrCtrl+-'),
        { type: 'separator' },
        { role: 'togglefullscreen' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }, { role: 'reload' }]),
      ],
    },
    {
      label: 'Tools',
      submenu: [
        item('Check Design (DRC / ERC)', 'drc', 'CmdOrCtrl+Shift+C'),
        item('Update PCB from Schematic', 'update-pcb', 'CmdOrCtrl+U'),
        item('Number Schematic Parts', 'annotate'),
        { type: 'separator' },
        item('New Footprint…', 'new-footprint'),
        item('New Symbol…', 'new-symbol'),
        { type: 'separator' },
        item('Select (S)', 'tool:select'),
        item('Trace (T)', 'tool:trace'),
        item('Via (V)', 'tool:via'),
        item('Pad (P)', 'tool:pad'),
        item('Text (X)', 'tool:text'),
        item('Copper Fill (G)', 'tool:fill'),
        item('Board Outline (O)', 'tool:outline'),
        item('Board Cut-out (K)', 'tool:cutout'),
        item('Measure (M)', 'tool:measure'),
      ],
    },
    {
      role: 'help',
      submenu: [item('Getting Started && Shortcuts', 'help', 'F1'), item('User Manual', 'manual'), item('About Copperleaf PCB', 'about')],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function toFilters(filters) {
  return (filters || []).map((f) => ({ name: f.name, extensions: f.extensions }));
}

ipcMain.handle('open-file', async (_e, filters, multi) => {
  const r = await dialog.showOpenDialog(win, { properties: multi ? ['openFile', 'multiSelections'] : ['openFile'], filters: toFilters(filters) });
  if (r.canceled) return null;
  return r.filePaths.map(readFile);
});

ipcMain.handle('save-file', async (_e, opts) => {
  let target = opts.path;
  if (!target) {
    const r = await dialog.showSaveDialog(win, { defaultPath: opts.defaultName, filters: toFilters(opts.filters) });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  const data = typeof opts.data === 'string' ? opts.data : Buffer.from(opts.data);
  fs.writeFileSync(target, data);
  if (target.endsWith('.clpcb')) app.addRecentDocument(target);
  return { path: target, name: path.basename(target) };
});

// Re-open a design from the recent-files list (only .clpcb files).
ipcMain.handle('read-path', (_e, p) => {
  if (typeof p !== 'string' || !p.toLowerCase().endsWith('.clpcb') || !fs.existsSync(p)) return null;
  app.addRecentDocument(p);
  return readFile(p);
});

ipcMain.on('set-dirty', (_e, v) => {
  dirty = !!v;
  if (win && isMac) win.setDocumentEdited(dirty);
});
ipcMain.on('set-title', (_e, t) => win && win.setTitle(String(t)));
ipcMain.on('open-external', (_e, url) => {
  if (/^https?:\/\//.test(url)) shell.openExternal(url);
});
ipcMain.handle('startup-file', () => {
  const f = startupFile;
  startupFile = null;
  return f ? readFile(f) : null;
});

// macOS: double-clicking a .clpcb file
app.on('open-file', (e, p) => {
  e.preventDefault();
  if (win && !win.webContents.isLoading()) win.webContents.send('open-path', readFile(p));
  else startupFile = p;
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
  app.on('second-instance', (_e, argv) => {
    const f = findFileArg(argv);
    if (win && f) win.webContents.send('open-path', readFile(f));
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    buildMenu();
    createWindow();
    app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
  });
  app.on('window-all-closed', () => app.quit());
}
