// electron-main.js
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

let lastCpuInfo = getCpuTimes();

function getCpuAverage() {
  const cpus = os.cpus();
  if (!cpus) return { idle: 0, total: 0 };
  let user = 0, nice = 0, sys = 0, idle = 0, irq = 0;
  for (const cpu of cpus) {
    user += cpu.times.user;
    nice += cpu.times.nice;
    sys += cpu.times.sys;
    idle += cpu.times.idle;
    irq += cpu.times.irq;
  }
  const total = user + nice + sys + idle + irq;
  return { idle, total };
}

function getCpuTimes() {
  return getCpuAverage();
}

function getSystemCpuUsage() {
  const currentCpuInfo = getCpuTimes();
  const idleDiff = currentCpuInfo.idle - lastCpuInfo.idle;
  const totalDiff = currentCpuInfo.total - lastCpuInfo.total;
  lastCpuInfo = currentCpuInfo;
  if (totalDiff === 0) return 0;
  return (1 - idleDiff / totalDiff) * 100;
}

function writeToLogFile(message) {
  const logPath = path.join(__dirname, 'log.txt');
  const timestamp = new Date().toISOString();
  const entry = `[${timestamp}] ${message}\n`;
  try {
    fs.appendFileSync(logPath, entry, 'utf8');
  } catch (err) {
    console.error('Failed to write log file:', err);
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 950,
    height: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    title: "LMStudio Chatbot",
    autoHideMenuBar: true,
    backgroundColor: '#0a0a0a'
  });

  const devUrl = 'http://localhost:5173';
  const indexPath = path.join(__dirname, 'build', 'index.html');
  if (app.isPackaged) {
    win.loadFile(indexPath);
  } else {
    win.loadURL(devUrl);
  }
  writeToLogFile('Window created successfully');
}

app.whenReady().then(() => {
  writeToLogFile('Application startup initiated');

  ipcMain.handle('get-system-stats', async () => {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const ramPercentage = ((usedMem / totalMem) * 100).toFixed(1);
    
    const procMem = process.memoryUsage();
    const appRamMB = (procMem.rss / (1024 * 1024)).toFixed(1);
    
    const cpuUsage = getSystemCpuUsage();

    return {
      systemRam: {
        total: (totalMem / (1024*1024*1024)).toFixed(1) + ' GB',
        free: (freeMem / (1024*1024*1024)).toFixed(1) + ' GB',
        used: (usedMem / (1024*1024*1024)).toFixed(1) + ' GB',
        percentage: ramPercentage
      },
      appRam: appRamMB + ' MB',
      cpu: cpuUsage.toFixed(1) + '%'
    };
  });

  ipcMain.handle('write-log', async (event, message) => {
    writeToLogFile(message);
  });

  ipcMain.handle('save-data', async (event, dataStr) => {
    const dataPath = path.join(__dirname, 'data.txt');
    try {
      fs.writeFileSync(dataPath, dataStr, 'utf8');
      writeToLogFile('Successfully saved conversations data.txt');
    } catch (err) {
      writeToLogFile(`Error writing data.txt: ${err.message}`);
      throw err;
    }
  });

  ipcMain.handle('load-data', async () => {
    const dataPath = path.join(__dirname, 'data.txt');
    try {
      if (fs.existsSync(dataPath)) {
        writeToLogFile('Loaded conversations from data.txt');
        return fs.readFileSync(dataPath, 'utf8');
      }
      writeToLogFile('data.txt does not exist yet; returning empty data');
      return '';
    } catch (err) {
      writeToLogFile(`Error reading data.txt: ${err.message}`);
      return '';
    }
  });

  ipcMain.handle('save-config', async (event, configStr) => {
    const configPath = path.join(__dirname, 'saved configuration.txt');
    try {
      fs.writeFileSync(configPath, configStr, 'utf8');
      writeToLogFile('Saved configuration to saved configuration.txt');
    } catch (err) {
      writeToLogFile(`Error writing saved configuration.txt: ${err.message}`);
      throw err;
    }
  });

  ipcMain.handle('load-config', async () => {
    const configPath = path.join(__dirname, 'saved configuration.txt');
    try {
      if (fs.existsSync(configPath)) {
        writeToLogFile('Loaded configuration from saved configuration.txt');
        return fs.readFileSync(configPath, 'utf8');
      }
      return '';
    } catch (err) {
      writeToLogFile(`Error reading saved configuration.txt: ${err.message}`);
      return '';
    }
  });

  ipcMain.handle('write-modification', async (event, message) => {
    const modPath = path.join(__dirname, 'modification.txt');
    const timestamp = new Date().toISOString();
    const entry = `[${timestamp}] ${message}\n`;
    try {
      fs.appendFileSync(modPath, entry, 'utf8');
      writeToLogFile(`Modification logged: ${message}`);
    } catch (err) {
      writeToLogFile(`Error writing modification.txt: ${err.message}`);
    }
  });

  // Window Action Handlers
  ipcMain.handle('new-window', async () => {
    createWindow();
  });

  ipcMain.handle('exit-app', async () => {
    app.quit();
  });

  ipcMain.handle('toggle-fullscreen', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      const state = !win.isFullScreen();
      win.setFullScreen(state);
      return state;
    }
    return false;
  });

  ipcMain.handle('set-fullscreen', async (event, flag) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      win.setFullScreen(flag);
    }
  });

  ipcMain.handle('hide-window', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win) {
      win.hide();
    }
  });

  ipcMain.handle('select-directory', async () => {
    const { dialog } = require('electron');
    const result = await dialog.showOpenDialog({
      properties: ['openDirectory']
    });
    if (result.canceled) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('toggle-mcp-server', async (event, { enabled, folderPath, port }) => {
    if (enabled && folderPath) {
      startMcpServer(folderPath, port || 3000);
      return true;
    } else {
      stopMcpServer();
      return false;
    }
  });

  // Auto-start MCP if enabled in saved configuration
  const configPath = path.join(__dirname, 'saved configuration.txt');
  if (fs.existsSync(configPath)) {
    try {
      const configObj = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      if (configObj.mcpEnabled && configObj.mcpFolder) {
        startMcpServer(configObj.mcpFolder, configObj.mcpPort || 3000);
      }
    } catch (e) {
      console.error('Failed to parse config for MCP auto-start:', e);
    }
  }

  createWindow();
  
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  writeToLogFile('Application window-all-closed, quitting');
  stopMcpServer();
  if (process.platform !== 'darwin') app.quit();
});

/* ============================================================
   MCP Filesystem Server Implementation (SSE / HTTP JSON-RPC)
   ============================================================ */
const http = require('http');
let mcpServerInstance = null;

function startMcpServer(folderPath, port) {
  stopMcpServer();
  
  try {
    mcpServerInstance = http.createServer((req, res) => {
      // CORS headers
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }
      
      if (req.method === 'POST') {
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          try {
            const json = JSON.parse(body);
            handleMcpRequest(json, folderPath, (err, result) => {
              if (err) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ jsonrpc: '2.0', id: json.id, error: { code: -32603, message: err.message } }));
              } else {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ jsonrpc: '2.0', id: json.id, result }));
              }
            });
          } catch (e) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'Invalid JSON request' }));
          }
        });
      } else {
        if (req.url === '/sse') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive'
          });
          res.write('data: {"status":"connected"}\n\n');
        } else {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(`<h3>{K}ode MCP Server running on port ${port}</h3><p>Server Folder: <code>${folderPath}</code></p>`);
        }
      }
    });
    
    mcpServerInstance.listen(port, '127.0.0.1', () => {
      writeToLogFile(`MCP Filesystem Server started on port ${port} pointing to ${folderPath}`);
    });
    
    mcpServerInstance.on('error', (err) => {
      writeToLogFile(`MCP Server Error: ${err.message}`);
    });
  } catch (err) {
    writeToLogFile(`Failed to start MCP server: ${err.message}`);
  }
}

function stopMcpServer() {
  if (mcpServerInstance) {
    try {
      mcpServerInstance.close();
      writeToLogFile('MCP Server stopped');
    } catch (e) {
      console.error(e);
    }
    mcpServerInstance = null;
  }
}

function handleMcpRequest(json, folderPath, callback) {
  const method = json.method;
  const params = json.params || {};
  
  if (method === 'initialize') {
    return callback(null, {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'kode-filesystem-server', version: '1.0.0' }
    });
  }
  
  if (method === 'tools/list' || method === 'list') {
    return callback(null, {
      tools: [
        {
          name: 'list_directory',
          description: 'List contents of the allowed server folder',
          inputSchema: { type: 'object', properties: {} }
        },
        {
          name: 'read_file',
          description: 'Read content of a file inside the allowed server folder',
          inputSchema: {
            type: 'object',
            properties: {
              path: { type: 'string', description: 'Relative path of the file' }
            },
            required: ['path']
          }
        },
        {
          name: 'write_file',
          description: 'Write or overwrite content of a file inside the allowed server folder',
          inputSchema: {
            type: 'object',
            properties: {
              path: { type: 'string', description: 'Relative path of the file' },
              content: { type: 'string', description: 'Content to write' }
            },
            required: ['path', 'content']
          }
        }
      ]
    });
  }
  
  if (method === 'tools/call' || method === 'call') {
    const toolName = params.name;
    const args = params.arguments || {};
    
    if (toolName === 'list_directory') {
      fs.readdir(folderPath, { withFileTypes: true }, (err, files) => {
        if (err) return callback(err);
        const list = files.map(f => `${f.isDirectory() ? '📁' : '📄'} ${f.name}`).join('\n');
        callback(null, {
          content: [{ type: 'text', text: list || '(empty folder)' }]
        });
      });
      return;
    }
    
    if (toolName === 'read_file') {
      const relPath = args.path;
      if (!relPath || relPath.includes('..')) {
        return callback(new Error('Invalid path or directory traversal detected'));
      }
      const fullPath = path.join(folderPath, relPath);
      fs.readFile(fullPath, 'utf8', (err, data) => {
        if (err) return callback(err);
        callback(null, {
          content: [{ type: 'text', text: data }]
        });
      });
      return;
    }
    
    if (toolName === 'write_file') {
      const relPath = args.path;
      const content = args.content || '';
      if (!relPath || relPath.includes('..')) {
        return callback(new Error('Invalid path or directory traversal detected'));
      }
      const fullPath = path.join(folderPath, relPath);
      fs.writeFile(fullPath, content, 'utf8', (err) => {
        if (err) return callback(err);
        callback(null, {
          content: [{ type: 'text', text: `Successfully wrote file: ${relPath}` }]
        });
      });
      return;
    }
    
    return callback(new Error(`Unknown tool: ${toolName}`));
  }
  
  callback(null, {});
}



