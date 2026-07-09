// src/app.js
import axios from 'axios';

/* ============================================================
   State & Logging Helpers
   ============================================================ */
const messagesDiv   = document.getElementById('messages');
const form          = document.getElementById('chat-form');
const input         = document.getElementById('user-input');
const chatTitle     = document.getElementById('chat-title');
const modelBadge    = document.getElementById('model-badge');

let sessions = [];
let currentSessionId = null;
let chatHistory = []; // points to active session history array

let tokenUsage = {
  prompt: 0,
  completion: 0,
  total: 0
};

// Logging helper (writes to log.txt on disk)
function logAction(msg) {
  console.log(msg);
  if (window.api && window.api.writeLog) {
    window.api.writeLog(msg);
  }
}

// Modification logging helper (writes to modification.txt on disk)
function logModification(msg) {
  console.log(`[Modification] ${msg}`);
  if (window.api && window.api.writeModification) {
    window.api.writeModification(msg);
  }
}

// Persist conversations to data.txt
async function saveSessionsToDisk() {
  if (window.api && window.api.saveData) {
    try {
      const dataStr = JSON.stringify(sessions, null, 2);
      await window.api.saveData(dataStr);
    } catch (e) {
      logAction(`Error saving sessions to disk: ${e.message}`);
    }
  }
}

// Utility to load current configuration object
async function getSavedConfigObj() {
  let saved = {};
  if (window.api && window.api.loadConfig) {
    try {
      const configStr = await window.api.loadConfig();
      if (configStr) {
        saved = JSON.parse(configStr);
      }
    } catch (e) {
      console.error(e);
    }
  }
  return saved;
}

/* ============================================================
   Token Utilization Helpers
   ============================================================ */
function updateTokenUI() {
  document.getElementById('token-prompt').textContent = tokenUsage.prompt;
  document.getElementById('token-completion').textContent = tokenUsage.completion;
  document.getElementById('token-total').textContent = tokenUsage.total;
  // Mirror to status menu
  const sTokPrompt = document.getElementById('status-tok-prompt');
  const sTokCompletion = document.getElementById('status-tok-completion');
  const sTokTotal = document.getElementById('status-tok-total');
  if (sTokPrompt) sTokPrompt.textContent = tokenUsage.prompt;
  if (sTokCompletion) sTokCompletion.textContent = tokenUsage.completion;
  if (sTokTotal) sTokTotal.textContent = tokenUsage.total;
}

function resetTokenUsage() {
  tokenUsage.prompt = 0;
  tokenUsage.completion = 0;
  tokenUsage.total = 0;
  updateTokenUI();
  updateActiveSessionTokens();
}

function updateActiveSessionTokens() {
  const session = sessions.find(s => s.id === currentSessionId);
  if (session) {
    session.tokens = { ...tokenUsage };
    saveSessionsToDisk();
  }
}

function recalculateSessionTokens() {
  const session = sessions.find(s => s.id === currentSessionId);
  if (session && session.tokens) {
    tokenUsage = { ...session.tokens };
  } else {
    tokenUsage = { prompt: 0, completion: 0, total: 0 };
  }
  updateTokenUI();
}

/* ============================================================
   Backend & Config Settings
   ============================================================ */
const BACKENDS = {
  lmstudio: {
    name: 'LM Studio',
    url: 'http://127.0.0.1:1234/v1/chat/completions',
    model: 'gemma-3-12b-it',
    apiKey: ''
  },
  ollama: {
    name: 'Ollama',
    url: 'http://127.0.0.1:11434/api/chat',
    model: 'llama3'
  }
};

function getBackend() {
  const sel = document.getElementById('backend-select');
  return BACKENDS[sel ? sel.value : 'lmstudio'];
}

/* ============================================================
   Message UI Rendering
   ============================================================ */
function clearWelcome() {
  const welcome = messagesDiv.querySelector('.welcome-msg');
  if (welcome) welcome.remove();
}

function addMessage(content, role, attachments = []) {
  clearWelcome();
  const el = document.createElement('div');
  el.classList.add('message', role);
  
  // Message text container
  const textSpan = document.createElement('span');
  textSpan.textContent = content;
  el.appendChild(textSpan);

  // Render attachments inside bubble if present
  if (attachments && attachments.length > 0) {
    const attachDiv = document.createElement('div');
    attachDiv.className = 'msg-attachments';
    attachDiv.style.cssText = `
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
      margin-top: 0.5rem;
      border-top: 1px solid rgba(255,255,255,0.1);
      padding-top: 0.4rem;
    `;
    attachments.forEach(file => {
      const chip = document.createElement('div');
      chip.style.cssText = `
        background: rgba(255,255,255,0.12);
        padding: 0.2rem 0.5rem;
        border-radius: 6px;
        font-size: 0.72rem;
        color: #fff;
        display: flex;
        align-items: center;
        gap: 0.25rem;
      `;
      chip.innerHTML = `<span>${file.isFolder ? '📁' : '📄'}</span><span>${file.name}</span>`;
      attachDiv.appendChild(chip);
    });
    el.appendChild(attachDiv);
  }

  // Copy button
  const copyBtn = document.createElement('button');
  copyBtn.className = 'msg-copy-btn';
  copyBtn.title = 'Copy message';
  copyBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
  
  copyBtn.addEventListener('click', e => {
    e.stopPropagation();
    navigator.clipboard.writeText(content).then(() => {
      showToast('📋 Message copied to clipboard');
      copyBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
      setTimeout(() => {
        copyBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
      }, 2000);
    });
  });

  el.appendChild(copyBtn);
  messagesDiv.appendChild(el);
  messagesDiv.scrollTop = messagesDiv.scrollHeight;
  return el;
}

function addTypingIndicator() {
  clearWelcome();
  const el = document.createElement('div');
  el.classList.add('message', 'bot', 'typing');
  el.id = 'typing-indicator';
  el.innerHTML = '<div class="dots"><span></span><span></span><span></span></div>';
  messagesDiv.appendChild(el);
  messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

function removeTypingIndicator() {
  const el = document.getElementById('typing-indicator');
  if (el) el.remove();
}

/* ============================================================
   Send Message & API Calls
   ============================================================ */
async function sendMessage(userText) {
  // Capture current attachments to render and send
  const currentAttachments = [...attachedFiles];
  let promptContent = userText;
  
  if (currentAttachments.length > 0) {
    const attachMeta = currentAttachments.map(f => `[Attached ${f.isFolder ? 'Folder' : 'File'}: ${f.name}]`).join(' ');
    promptContent = `${attachMeta}\n${userText}`;
  }

  // Clear current attachments immediately
  attachedFiles = [];
  renderAttachmentPreviews();

  addMessage(userText, 'user', currentAttachments);
  chatHistory.push({ role: 'user', content: promptContent });

  const activeSession = sessions.find(s => s.id === currentSessionId);
  
  // Set automatic session name on the first message
  if (chatHistory.length === 1 && activeSession) {
    const generatedTitle = userText.slice(0, 36) + (userText.length > 36 ? '…' : '');
    activeSession.title = generatedTitle;
    chatTitle.textContent = generatedTitle;
    renderRecentChatsList();
    logAction(`Auto-renamed session ${currentSessionId} based on first message to "${generatedTitle}"`);
    logModification(`Chat session ${currentSessionId} title initialized to "${generatedTitle}"`);
  }

  addTypingIndicator();

  const cfg = getBackend();
  logAction(`Initiated query to ${cfg.name} (Model: ${cfg.model})`);

  try {
    let botReply = '';

    if (document.getElementById('backend-select').value === 'lmstudio') {
      const headers = { 'Content-Type': 'application/json' };
      if (cfg.apiKey) headers['Authorization'] = `Bearer ${cfg.apiKey}`;
      const res = await axios.post(cfg.url, {
        model: cfg.model,
        messages: chatHistory,
        temperature: 0.7,
        max_tokens: 1024
      }, { headers });
      botReply = res.data?.choices?.[0]?.message?.content || '(no response)';

      const usage = res.data?.usage;
      if (usage) {
        tokenUsage.prompt += usage.prompt_tokens || 0;
        tokenUsage.completion += usage.completion_tokens || 0;
        tokenUsage.total += usage.total_tokens || 0;
        updateTokenUI();
        updateActiveSessionTokens();
      }

    } else {
      const res = await axios.post(cfg.url, {
        model: cfg.model,
        messages: chatHistory,
        stream: false
      }, { headers: { 'Content-Type': 'application/json' } });
      botReply = res.data?.message?.content || '(no response)';

      const prompt_eval = res.data?.prompt_eval_count || 0;
      const eval_count = res.data?.eval_count || 0;
      tokenUsage.prompt += prompt_eval;
      tokenUsage.completion += eval_count;
      tokenUsage.total += (prompt_eval + eval_count);
      updateTokenUI();
      updateActiveSessionTokens();
    }

    removeTypingIndicator();
    addMessage(botReply, 'bot');
    chatHistory.push({ role: 'assistant', content: botReply });
    
    // Save updated history & tokens to data.txt
    saveSessionsToDisk();
    logAction(`Received successful response from ${cfg.name}`);

  } catch (err) {
    removeTypingIndicator();
    const msg = err?.response?.data?.error?.message || err.message || `${cfg.name} unavailable`;
    addMessage(`⚠️ ${msg}`, 'bot');
    logAction(`API Request Error on ${cfg.name}: ${msg}`);
  }
}

/* ============================================================
   Chat form submit
   ============================================================ */
form.addEventListener('submit', e => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  sendMessage(text);
});

/* ============================================================
   Multi-session management
   ============================================================ */
function renderRecentChatsList() {
  const list = document.getElementById('recent-list');
  list.innerHTML = '';
  
  sessions.forEach(session => {
    const li = document.createElement('li');
    li.className = 'recent-item';
    li.dataset.id = session.id;
    if (session.id === currentSessionId) {
      li.classList.add('active');
    }
    
    const span = document.createElement('span');
    span.className = 'recent-text';
    span.textContent = session.title;
    
    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'recent-delete-btn';
    deleteBtn.title = 'Delete chat';
    deleteBtn.textContent = '✕';
    
    li.appendChild(span);
    li.appendChild(deleteBtn);
    list.appendChild(li);
  });
}

function loadSession(id) {
  const session = sessions.find(s => s.id === id);
  if (!session) return;
  
  currentSessionId = id;
  chatHistory = session.history || [];
  chatTitle.textContent = session.title;
  
  recalculateSessionTokens();
  
  // Highlight active sidebar item
  document.querySelectorAll('.recent-item').forEach(li => {
    if (li.dataset.id === id) {
      li.classList.add('active');
    } else {
      li.classList.remove('active');
    }
  });
  
  // Render messages in chat window
  messagesDiv.innerHTML = '';
  if (chatHistory.length === 0) {
    messagesDiv.innerHTML = `
      <div class="welcome-msg">
        <div class="welcome-icon">🤖</div>
        <h2>How can I help you today?</h2>
        <p>Select a backend from the sidebar, then start chatting.</p>
      </div>`;
  } else {
    chatHistory.forEach(msg => {
      addMessage(msg.content, msg.role === 'user' ? 'user' : 'bot');
    });
  }
  
  logAction(`Loaded session: ${id} ("${session.title}")`);
}

function startNewSession() {
  currentSessionId = 'session_' + Date.now();
  chatHistory = [];
  resetTokenUsage();
  
  const newSession = {
    id: currentSessionId,
    title: 'New Conversation',
    history: [],
    tokens: { prompt: 0, completion: 0, total: 0 }
  };
  
  sessions.unshift(newSession);
  saveSessionsToDisk();
  
  renderRecentChatsList();
  loadSession(currentSessionId);
  
  logAction(`Created new session: ${currentSessionId}`);
  logModification(`Started new conversation session: ${currentSessionId}`);
}

function deleteSession(id) {
  const targetSession = sessions.find(s => s.id === id);
  const title = targetSession ? targetSession.title : 'Unknown';
  
  sessions = sessions.filter(s => s.id !== id);
  saveSessionsToDisk();
  renderRecentChatsList();
  
  logAction(`Deleted session: ${id}`);
  logModification(`Deleted conversation session: ${id} ("${title}")`);
  
  if (currentSessionId === id) {
    if (sessions.length > 0) {
      loadSession(sessions[0].id);
    } else {
      startNewSession();
    }
  }
}

// Side-bar Recent Chats List Event Delegation (Handles Chat Select + Delete)
document.getElementById('recent-list').addEventListener('click', e => {
  const recentItem = e.target.closest('.recent-item');
  if (!recentItem) return;

  const id = recentItem.dataset.id;

  if (e.target.classList.contains('recent-delete-btn')) {
    e.stopPropagation();
    deleteSession(id);
    return;
  }

  loadSession(id);
});

// Sidebar click: New Chat button
document.getElementById('new-chat-btn').addEventListener('click', () => {
  startNewSession();
});

/* ============================================================
   Nav Button Logic
   ============================================================ */
document.getElementById('recent-btn').addEventListener('click', function () {
  this.classList.toggle('active');
  const list = document.getElementById('recent-list');
  list.style.display = list.style.display === 'none' ? 'flex' : 'none';
});

document.getElementById('project-btn').addEventListener('click', function () {
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  this.classList.add('active');
  addMessage('📁 Projects panel — coming soon.', 'bot');
});

/* ============================================================
   Search Modal Logic
   ============================================================ */
const searchModal  = document.getElementById('search-modal');
const searchInput  = document.getElementById('search-input');
const searchResults = document.getElementById('search-results');

document.getElementById('search-btn').addEventListener('click', () => {
  searchModal.classList.remove('hidden');
  searchInput.value = '';
  searchResults.innerHTML = '<p class="search-hint">Type to search your chat history…</p>';
  setTimeout(() => searchInput.focus(), 50);
});

document.getElementById('search-close').addEventListener('click', () => {
  searchModal.classList.add('hidden');
});

searchModal.addEventListener('click', e => {
  if (e.target === searchModal) searchModal.classList.add('hidden');
});

searchInput.addEventListener('input', () => {
  const q = searchInput.value.trim().toLowerCase();
  if (!q) {
    searchResults.innerHTML = '<p class="search-hint">Type to search your chat history…</p>';
    return;
  }
  
  // Search across all stored session histories
  const matches = [];
  sessions.forEach(session => {
    session.history.forEach(m => {
      if (m.content.toLowerCase().includes(q)) {
        matches.push({ sessionTitle: session.title, sessionId: session.id, role: m.role, content: m.content });
      }
    });
  });

  if (!matches.length) {
    searchResults.innerHTML = '<p class="search-hint">No results found.</p>';
    return;
  }

  searchResults.innerHTML = matches.map(m =>
    `<div class="recent-item search-result-item" data-session-id="${m.sessionId}" style="margin-bottom:0.3rem; display:block;">
       <div style="font-size:0.7rem; opacity:0.6;">In "${m.sessionTitle}":</div>
       <strong>${m.role === 'user' ? '🧑' : '🤖'}</strong>
       ${m.content.slice(0, 100)}…
     </div>`
  ).join('');
});

// Clicking a search result jumps to that session
searchResults.addEventListener('click', e => {
  const item = e.target.closest('.search-result-item');
  if (item) {
    const sId = item.dataset.sessionId;
    loadSession(sId);
    searchModal.classList.add('hidden');
  }
});

/* ============================================================
   Settings Modal Logic
   ============================================================ */
const settingsModal  = document.getElementById('settings-modal');
const settingsForm   = document.getElementById('settings-form');

document.getElementById('settings-btn').addEventListener('click', async () => {
  document.getElementById('lmstudio-url').value   = BACKENDS.lmstudio.url;
  document.getElementById('lmstudio-model').value = BACKENDS.lmstudio.model;
  document.getElementById('lmstudio-api-key').value = BACKENDS.lmstudio.apiKey || '';
  document.getElementById('ollama-url').value   = BACKENDS.ollama.url;
  document.getElementById('ollama-model').value = BACKENDS.ollama.model;
  
  // Populate MCP settings
  const saved = await getSavedConfigObj();
  document.getElementById('mcp-enabled').checked = !!saved.mcpEnabled;
  document.getElementById('mcp-folder').value = saved.mcpFolder || '';
  document.getElementById('mcp-port').value = saved.mcpPort || 3000;
  updateMcpStatusUI(!!saved.mcpEnabled, saved.mcpPort || 3000);
  
  settingsModal.classList.remove('hidden');
});

// MCP folder select browse handler
const mcpFolderSelectBtn = document.getElementById('mcp-folder-select');
if (mcpFolderSelectBtn) {
  mcpFolderSelectBtn.addEventListener('click', async () => {
    if (window.api && window.api.selectDirectory) {
      const selected = await window.api.selectDirectory();
      if (selected) {
        document.getElementById('mcp-folder').value = selected;
      }
    }
  });
}

function updateMcpStatusUI(enabled, port) {
  const statusTxt = document.getElementById('mcp-status-text');
  const detailsDiv = document.getElementById('mcp-details-text');
  const endpointCode = document.getElementById('mcp-endpoint-code');
  if (statusTxt && detailsDiv && endpointCode) {
    if (enabled) {
      statusTxt.textContent = 'Active';
      statusTxt.style.color = '#4caf50';
      detailsDiv.style.display = 'block';
      endpointCode.textContent = `http://127.0.0.1:${port}`;
    } else {
      statusTxt.textContent = 'Offline';
      statusTxt.style.color = '#ff6060';
      detailsDiv.style.display = 'none';
    }
  }
}

function closeSettings() { settingsModal.classList.add('hidden'); }
document.getElementById('settings-cancel').addEventListener('click', closeSettings);
document.getElementById('settings-cancel-btn').addEventListener('click', closeSettings);

settingsModal.addEventListener('click', e => {
  if (e.target === settingsModal) closeSettings();
});

settingsForm.addEventListener('submit', async e => {
  e.preventDefault();
  
  const newLMUrl = document.getElementById('lmstudio-url').value.trim();
  const newLMModel = document.getElementById('lmstudio-model').value.trim();
  const newLMApiKey = document.getElementById('lmstudio-api-key').value.trim();
  const newOlUrl = document.getElementById('ollama-url').value.trim();
  const newOlModel = document.getElementById('ollama-model').value.trim();
  const newBackend = document.getElementById('backend-select').value;
  
  // MCP variables
  const mcpEnabled = document.getElementById('mcp-enabled').checked;
  const mcpFolder = document.getElementById('mcp-folder').value.trim();
  const mcpPort = parseInt(document.getElementById('mcp-port').value) || 3000;
  
  // Track configuration modifications
  const mods = [];
  if (newLMUrl !== BACKENDS.lmstudio.url) {
    mods.push(`LM Studio URL modified from "${BACKENDS.lmstudio.url}" to "${newLMUrl}"`);
  }
  if (newLMModel !== BACKENDS.lmstudio.model) {
    mods.push(`LM Studio Model modified from "${BACKENDS.lmstudio.model}" to "${newLMModel}"`);
  }
  if (newLMApiKey !== BACKENDS.lmstudio.apiKey) {
    mods.push(`LM Studio API Key updated`);
  }
  if (newOlUrl !== BACKENDS.ollama.url) {
    mods.push(`Ollama URL modified from "${BACKENDS.ollama.url}" to "${newOlUrl}"`);
  }
  if (newOlModel !== BACKENDS.ollama.model) {
    mods.push(`Ollama Model modified from "${BACKENDS.ollama.model}" to "${newOlModel}"`);
  }
  
  const savedConfig = await getSavedConfigObj();
  if (mcpEnabled !== !!savedConfig.mcpEnabled) {
    mods.push(`MCP Filesystem Server toggled from ${!!savedConfig.mcpEnabled} to ${mcpEnabled}`);
  }
  if (mcpFolder !== (savedConfig.mcpFolder || '')) {
    mods.push(`MCP Server Folder changed from "${savedConfig.mcpFolder || ''}" to "${mcpFolder}"`);
  }
  if (mcpPort !== (savedConfig.mcpPort || 3000)) {
    mods.push(`MCP Server Port changed from ${savedConfig.mcpPort || 3000} to ${mcpPort}`);
  }
  
  // Apply update to memory state
  BACKENDS.lmstudio.url    = newLMUrl;
  BACKENDS.lmstudio.model  = newLMModel;
  BACKENDS.lmstudio.apiKey = newLMApiKey;
  BACKENDS.ollama.url      = newOlUrl;
  BACKENDS.ollama.model    = newOlModel;

  const configObj = {
    lmstudioUrl:   newLMUrl,
    lmstudioModel: newLMModel,
    lmstudioApiKey: newLMApiKey,
    ollamaUrl:     newOlUrl,
    ollamaModel:   newOlModel,
    backend:       newBackend,
    mcpEnabled:    mcpEnabled,
    mcpFolder:     mcpFolder,
    mcpPort:       mcpPort
  };

  // Persist config to saved configuration.txt
  if (window.api && window.api.saveConfig) {
    try {
      await window.api.saveConfig(JSON.stringify(configObj, null, 2));
      logAction('Saved configuration to saved configuration.txt');
    } catch (err) {
      logAction(`Error saving saved configuration.txt: ${err.message}`);
    }
  }

  // Trigger main thread server updates
  if (window.api && window.api.toggleMcpServer) {
    try {
      await window.api.toggleMcpServer({ enabled: mcpEnabled, folderPath: mcpFolder, port: mcpPort });
      if (mcpEnabled && mcpFolder) {
        showToast(`🔌 MCP Server is active on port ${mcpPort}`);
        pushNotification(`🔌 MCP Filesystem Server started on port ${mcpPort} pointing to: ${mcpFolder}`);
      } else {
        showToast('🔌 MCP Server stopped');
        pushNotification('🔌 MCP Filesystem Server has been stopped');
      }
    } catch (err) {
      logAction(`Error toggling MCP Server: ${err.message}`);
    }
  }

  // Write modifications to modification.txt
  if (mods.length > 0) {
    mods.forEach(mod => logModification(mod));
  } else {
    logModification('Settings saved with no changes');
  }

  updateModelBadge();
  updateStats();
  closeSettings();
  logAction('Settings updated and loaded');
});

/* ============================================================
   Backend select → update stats & log change
   ============================================================ */
function updateModelBadge() {
  const cfg = getBackend();
  modelBadge.textContent = cfg.model || cfg.name;
}

document.getElementById('backend-select').addEventListener('change', async () => {
  const cfg = getBackend();
  const currentSel = document.getElementById('backend-select').value;
  
  // Read existing saved configuration.txt to compare active backend change
  const saved = await getSavedConfigObj();
  const prevBackend = saved.backend || 'unknown';
  
  if (currentSel !== prevBackend) {
    logModification(`Active backend changed from "${prevBackend}" to "${currentSel}"`);
    saved.backend = currentSel;
    
    // Save updated active profile backend selection to saved configuration.txt
    if (window.api && window.api.saveConfig) {
      await window.api.saveConfig(JSON.stringify(saved, null, 2));
    }
  }
  
  updateModelBadge();
  updateStats();
  logAction(`Backend profile changed to ${cfg.name}`);
});

/* ============================================================
   Rename conversation (pencil icon)
   ============================================================ */
const renameBtn   = document.getElementById('rename-btn');
const renameInput = document.getElementById('rename-input');

function startRename() {
  renameInput.value = chatTitle.textContent;
  chatTitle.style.display   = 'none';
  renameBtn.style.display   = 'none';
  renameInput.classList.remove('hidden');
  renameInput.focus();
  renameInput.select();
}

function commitRename() {
  const newName = renameInput.value.trim();
  const session = sessions.find(s => s.id === currentSessionId);
  const oldName = session ? session.title : 'New Conversation';
  
  if (newName && newName !== oldName) {
    chatTitle.textContent = newName;
    if (session) {
      session.title = newName;
      saveSessionsToDisk();
      renderRecentChatsList();
      logAction(`Renamed current chat session to: "${newName}"`);
      logModification(`Renamed chat session ${currentSessionId} from "${oldName}" to "${newName}"`);
    }
  }
  renameInput.classList.add('hidden');
  chatTitle.style.display = '';
  renameBtn.style.display = '';
}

renameBtn.addEventListener('click', startRename);

renameInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
  if (e.key === 'Escape') {
    renameInput.value = chatTitle.textContent;
    commitRename();
  }
});

renameInput.addEventListener('blur', commitRename);

/* ============================================================
   Sidebar slide open / close toggle
   ============================================================ */
const sidebar        = document.getElementById('sidebar');
const sidebarOverlay = document.getElementById('sidebar-overlay');
const toggleBtn      = document.getElementById('sidebar-toggle');

let sidebarOpen = true;
toggleBtn.classList.add('open');

function openSidebar() {
  sidebar.classList.remove('collapsed');
  toggleBtn.classList.add('open');
  sidebarOverlay.style.display = 'none';
  sidebarOpen = true;
}

function closeSidebar() {
  sidebar.classList.add('collapsed');
  toggleBtn.classList.remove('open');
  sidebarOpen = false;
}

function toggleSidebar() {
  if (sidebarOpen) closeSidebar();
  else openSidebar();
}

toggleBtn.addEventListener('click', toggleSidebar);
sidebarOverlay.addEventListener('click', closeSidebar);

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'b') {
    e.preventDefault();
    toggleSidebar();
  }
});

/* ============================================================
   RIGHT PANEL – toggle, resize & font controls
   ============================================================ */
const rightPanel       = document.getElementById('right-panel');
const rightPanelToggle = document.getElementById('right-panel-toggle');
const resizer          = document.getElementById('right-panel-resizer');

let rightPanelOpen = true;

function openRightPanel() {
  rightPanel.classList.remove('collapsed');
  rightPanelToggle.classList.add('active');
  rightPanelOpen = true;
}
function closeRightPanel() {
  rightPanel.classList.add('collapsed');
  rightPanelToggle.classList.remove('active');
  rightPanelOpen = false;
}
function toggleRightPanel() {
  if (rightPanelOpen) closeRightPanel();
  else openRightPanel();
}

rightPanelToggle.addEventListener('click', toggleRightPanel);

/* ── Resizing Logic ── */
let isResizing = false;

resizer.addEventListener('mousedown', e => {
  isResizing = true;
  rightPanel.classList.add('resizing');
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';
  e.preventDefault();
});

document.addEventListener('mousemove', e => {
  if (!isResizing) return;
  // Width is measured from the right side of the screen
  const newWidth = window.innerWidth - e.clientX;
  if (newWidth >= 220 && newWidth <= 650) {
    document.documentElement.style.setProperty('--right-panel-width', newWidth + 'px');
  }
});

document.addEventListener('mouseup', async () => {
  if (!isResizing) return;
  isResizing = false;
  rightPanel.classList.remove('resizing');
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  
  const currentWidth = getComputedStyle(document.documentElement).getPropertyValue('--right-panel-width').trim();
  if (currentWidth) {
    await updateConfigKeyValue('rightPanelWidth', currentWidth);
    logAction(`Right panel resized and saved to config: ${currentWidth}`);
    logModification(`Right panel width adjusted to ${currentWidth}`);
  }
});

/* ── Font Size Control ── */
const fontSizeSlider = document.getElementById('font-size-slider');
const fontSizeVal = document.getElementById('font-size-val');

if (fontSizeSlider) {
  fontSizeSlider.addEventListener('input', e => {
    const sz = e.target.value;
    fontSizeVal.textContent = sz + 'px';
    document.documentElement.style.setProperty('--app-font-size', sz + 'px');
  });

  fontSizeSlider.addEventListener('change', async e => {
    const sz = e.target.value;
    await updateConfigKeyValue('fontSize', sz + 'px');
    logAction(`Font size updated and saved to config: ${sz}px`);
    logModification(`App base font size adjusted to ${sz}px`);
  });
}

/* Helper to update single config key-value pair */
async function updateConfigKeyValue(key, value) {
  const saved = await getSavedConfigObj();
  saved[key] = value;
  if (window.api && window.api.saveConfig) {
    try {
      await window.api.saveConfig(JSON.stringify(saved, null, 2));
    } catch (e) {
      console.error('Error saving config key:', key, e);
    }
  }
}

/* ============================================================
   FILE & FOLDER ATTACHMENTS & COPY/PASTE LOGIC
   ============================================================ */
let attachedFiles = []; // Array of { name, type, size, path, isFolder }

const fileSelector = document.getElementById('file-selector');
const folderSelector = document.getElementById('folder-selector');
const previewContainer = document.getElementById('attachment-preview-container');
const attachFileBtn = document.getElementById('attach-file-btn');
const attachFolderBtn = document.getElementById('attach-folder-btn');

if (attachFileBtn) {
  attachFileBtn.addEventListener('click', () => {
    fileSelector.click();
  });
}

if (attachFolderBtn) {
  attachFolderBtn.addEventListener('click', () => {
    folderSelector.click();
  });
}

if (fileSelector) {
  fileSelector.addEventListener('change', e => {
    handleSelectedFiles(e.target.files, false);
    fileSelector.value = ''; // reset
  });
}

if (folderSelector) {
  folderSelector.addEventListener('change', e => {
    handleSelectedFiles(e.target.files, true);
    folderSelector.value = ''; // reset
  });
}

function handleSelectedFiles(filesList, isFolder) {
  for (let i = 0; i < filesList.length; i++) {
    const file = filesList[i];
    if (attachedFiles.some(f => f.name === file.name && f.size === file.size)) continue;
    
    attachedFiles.push({
      name: file.name,
      type: file.type || 'unknown',
      size: file.size,
      path: file.path || '',
      isFolder: isFolder
    });
    
    pushNotification(`📎 Attached ${isFolder ? 'folder item' : 'file'}: ${file.name}`);
  }
  renderAttachmentPreviews();
}

function renderAttachmentPreviews() {
  if (attachedFiles.length === 0) {
    previewContainer.innerHTML = '';
    previewContainer.classList.add('hidden');
    return;
  }
  
  previewContainer.classList.remove('hidden');
  previewContainer.innerHTML = attachedFiles.map((file, idx) => `
    <div class="attachment-chip" data-idx="${idx}">
      <span class="attachment-chip-icon">${file.isFolder ? '📁' : '📄'}</span>
      <span class="attachment-chip-name" title="${file.path || file.name}">${file.name}</span>
      <button type="button" class="attachment-chip-remove" data-idx="${idx}" title="Remove attachment">✕</button>
    </div>
  `).join('');
}

// Remove attachment handler
if (previewContainer) {
  previewContainer.addEventListener('click', e => {
    const btn = e.target.closest('.attachment-chip-remove');
    if (!btn) return;
    const idx = parseInt(btn.dataset.idx, 10);
    attachedFiles.splice(idx, 1);
    renderAttachmentPreviews();
  });
}

// Copy-Paste files handler on the input field
input.addEventListener('paste', e => {
  const items = e.clipboardData?.items;
  if (!items) return;
  
  let hasFiles = false;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.kind === 'file') {
      const file = item.getAsFile();
      if (file) {
        hasFiles = true;
        if (!attachedFiles.some(f => f.name === file.name && f.size === file.size)) {
          attachedFiles.push({
            name: file.name || `Pasted_File_${Date.now()}.${file.type.split('/')[1] || 'png'}`,
            type: file.type,
            size: file.size,
            path: '',
            isFolder: false
          });
        }
      }
    }
  }
  if (hasFiles) {
    e.preventDefault();
    renderAttachmentPreviews();
    showToast('📎 Clipboard file/image attached');
    pushNotification('📎 Clipboard file/image attached');
  }
});

// Drag and drop files onto the chat input form
const chatForm = document.getElementById('chat-form');
if (chatForm) {
  chatForm.addEventListener('dragover', e => {
    e.preventDefault();
    chatForm.style.borderColor = 'rgba(100,160,255,0.7)';
  });
  
  chatForm.addEventListener('dragleave', () => {
    chatForm.style.borderColor = '';
  });
  
  chatForm.addEventListener('drop', e => {
    e.preventDefault();
    chatForm.style.borderColor = '';
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      handleSelectedFiles(files, false);
    }
  });
}

/* ── Tab switching ── */
const rpTabBtns   = document.querySelectorAll('.rp-tab');
const rpContents  = document.querySelectorAll('.rp-content');

rpTabBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.tab;
    rpTabBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    rpContents.forEach(c => c.classList.add('hidden'));
    document.getElementById(`rp-${target}`).classList.remove('hidden');
    if (!rightPanelOpen) openRightPanel();
    logAction(`Right panel tab switched to "${target}"`);
  });
});

/* ── Live stats update ── */
function updateStats() {
  const cfg = getBackend();
  const backendSel = document.getElementById('backend-select');
  document.getElementById('stat-messages').textContent = chatHistory.length;
  document.getElementById('stat-backend').textContent  =
    backendSel.options[backendSel.selectedIndex].text.replace(/^\S+\s/, '');
  document.getElementById('stat-model').textContent    = cfg.model || '—';
  if (modelBadge) modelBadge.textContent = cfg.model || cfg.name;
  // Mirror to status menu AI section
  const sAiProvider = document.getElementById('status-ai-provider');
  const sAiModel    = document.getElementById('status-ai-model');
  const sAiEndpoint = document.getElementById('status-ai-endpoint');
  if (sAiProvider) sAiProvider.textContent = cfg.name || '—';
  if (sAiModel)    sAiModel.textContent    = cfg.model || '—';
  if (sAiEndpoint) { sAiEndpoint.textContent = cfg.url || '—'; sAiEndpoint.title = cfg.url || ''; }
}

form.addEventListener('submit', () => {
  setTimeout(updateStats, 100);
});

/* ── Review: Copy full chat ── */
document.getElementById('copy-chat-btn').addEventListener('click', () => {
  if (!chatHistory.length) return;
  const text = chatHistory
    .map(m => `${m.role === 'user' ? 'You' : 'AI'}: ${m.content}`)
    .join('\n\n');
  navigator.clipboard.writeText(text).then(() => {
    const btn = document.getElementById('copy-chat-btn');
    btn.textContent = '✅ Copied!';
    setTimeout(() => { btn.textContent = '📋 Copy Full Chat'; }, 2000);
    logAction('Copied chat history transcript to clipboard');
  });
});

/* ── Review: Clear chat ── */
document.getElementById('clear-chat-btn').addEventListener('click', () => {
  const activeSession = sessions.find(s => s.id === currentSessionId);
  if (activeSession) {
    activeSession.history = [];
    activeSession.title = 'New Conversation';
    activeSession.tokens = { prompt: 0, completion: 0, total: 0 };
    saveSessionsToDisk();
    
    chatHistory = [];
    resetTokenUsage();
    chatTitle.textContent = 'New Conversation';
    messagesDiv.innerHTML = `
      <div class="welcome-msg">
        <div class="welcome-icon">🤖</div>
        <h2>How can I help you today?</h2>
        <p>Select a backend from the sidebar, then start chatting.</p>
      </div>`;
    document.getElementById('review-summary').textContent = 'Start a conversation to see a summary here.';
    document.getElementById('review-keypoints').innerHTML = '<li class="rp-placeholder-item">Key topics will appear as you chat.</li>';
    
    renderRecentChatsList();
    updateStats();
    logAction(`Cleared history of session ${currentSessionId}`);
    logModification(`Cleared active conversation history of session ${currentSessionId}`);
  }
});

/* ============================================================
   System Stats Monitoring
   ============================================================ */
async function startSystemStatsMonitoring() {
  if (window.api && window.api.getSystemStats) {
    const fetchStats = async () => {
      try {
        const stats = await window.api.getSystemStats();
        document.getElementById('system-cpu').textContent = stats.cpu;
        document.getElementById('system-ram').textContent = `${stats.systemRam.used} / ${stats.systemRam.total} (${stats.systemRam.percentage}%)`;
        document.getElementById('app-ram').textContent = stats.appRam;
        // Mirror to status menu Machine section
        const sCpu    = document.getElementById('status-mach-cpu');
        const sRam    = document.getElementById('status-mach-ram');
        const sAppMem = document.getElementById('status-mach-appmem');
        if (sCpu)    sCpu.textContent    = stats.cpu;
        if (sRam)    sRam.textContent    = `${stats.systemRam.used} / ${stats.systemRam.total}`;
        if (sAppMem) sAppMem.textContent = stats.appRam;
      } catch (err) {
        console.error('Failed to fetch system stats:', err);
      }
    };
    await fetchStats();
    setInterval(fetchStats, 2000);
  } else {
    document.getElementById('system-cpu').textContent = 'N/A';
    document.getElementById('system-ram').textContent = 'N/A (Not in Electron)';
    document.getElementById('app-ram').textContent = 'N/A';
    const sCpu = document.getElementById('status-mach-cpu');
    const sRam = document.getElementById('status-mach-ram');
    const sAppMem = document.getElementById('status-mach-appmem');
    if (sCpu)    sCpu.textContent    = 'N/A';
    if (sRam)    sRam.textContent    = 'N/A';
    if (sAppMem) sAppMem.textContent = 'N/A';
  }
}

/* ============================================================
   Boot - Restore config and load data.txt
   ============================================================ */
window.addEventListener('load', async () => {
  input.focus();
  
  // 1. Restore configuration from saved configuration.txt
  let saved = {};
  if (window.api && window.api.loadConfig) {
    try {
      const configStr = await window.api.loadConfig();
      if (configStr) {
        saved = JSON.parse(configStr);
        logAction('Restored configuration from saved configuration.txt');
      } else {
        // Fallback: Populate initial defaults into saved configuration.txt
        saved = {
          lmstudioUrl:   BACKENDS.lmstudio.url,
          lmstudioModel: BACKENDS.lmstudio.model,
          lmstudioApiKey: BACKENDS.lmstudio.apiKey,
          ollamaUrl:     BACKENDS.ollama.url,
          ollamaModel:   BACKENDS.ollama.model,
          backend:       'lmstudio'
        };
        await window.api.saveConfig(JSON.stringify(saved, null, 2));
        logAction('Initialized saved configuration.txt with initial profile defaults');
      }
    } catch (e) {
      logAction(`Error reading saved configuration.txt: ${e.message}`);
    }
  }

  // Bind values to memory backend config profiles
  if (saved.lmstudioUrl)    BACKENDS.lmstudio.url    = saved.lmstudioUrl;
  if (saved.lmstudioModel)  BACKENDS.lmstudio.model  = saved.lmstudioModel;
  if (saved.lmstudioApiKey) BACKENDS.lmstudio.apiKey = saved.lmstudioApiKey;
  if (saved.ollamaUrl)      BACKENDS.ollama.url       = saved.ollamaUrl;
  if (saved.ollamaModel)    BACKENDS.ollama.model     = saved.ollamaModel;

  const sel = document.getElementById('backend-select');
  if (saved.backend) sel.value = saved.backend;

  // Restore panel width and font size
  if (saved.rightPanelWidth) {
    document.documentElement.style.setProperty('--right-panel-width', saved.rightPanelWidth);
  }
  if (saved.fontSize) {
    const fs = parseInt(saved.fontSize);
    if (fs >= 12 && fs <= 24) {
      document.documentElement.style.setProperty('--app-font-size', fs + 'px');
      const slider = document.getElementById('font-size-slider');
      if (slider) slider.value = fs;
      const fsVal = document.getElementById('font-size-val');
      if (fsVal) fsVal.textContent = fs + 'px';
    }
  }

  updateModelBadge();
  updateStats();
  startSystemStatsMonitoring();
  // Init status menu values after config is loaded
  setTimeout(updateStatusMenuValues, 500);

  // 2. Load conversations from data.txt
  if (window.api && window.api.loadData) {
    try {
      const dataStr = await window.api.loadData();
      if (dataStr) {
        sessions = JSON.parse(dataStr);
        logAction(`Loaded ${sessions.length} chats from data.txt`);
      } else {
        // First run fallback: Create pre-populated templates
        sessions = [
          {
            id: 'session_1',
            title: 'Explain neural networks',
            history: [
              { role: 'user', content: 'What is a neural network in simple terms?' },
              { role: 'assistant', content: 'A neural network is a machine learning model inspired by the structure and function of the human brain. It consists of layers of interconnected nodes (neurons) that process data, recognize patterns, and learn from experience.' }
            ],
            tokens: { prompt: 10, completion: 45, total: 55 }
          },
          {
            id: 'session_2',
            title: 'Python code review',
            history: [
              { role: 'user', content: 'Review my Python print code.' },
              { role: 'assistant', content: 'Your print code looks solid! You can write it as `print("Hello World")`.' }
            ],
            tokens: { prompt: 5, completion: 20, total: 25 }
          },
          {
            id: 'session_3',
            title: 'Write a cover letter',
            history: [
              { role: 'user', content: 'Can you help write a draft cover letter?' },
              { role: 'assistant', content: 'I would be happy to draft a cover letter. Please tell me the job title and key qualifications you wish to highlight.' }
            ],
            tokens: { prompt: 8, completion: 30, total: 38 }
          }
        ];
        await saveSessionsToDisk();
      }
    } catch (e) {
      logAction(`Error reading data.txt: ${e.message}`);
    }
  }

  // Load active session
  renderRecentChatsList();
  if (sessions.length > 0) {
    loadSession(sessions[0].id);
  } else {
    startNewSession();
  }
});

/* ============================================================
   NOTIFICATION SYSTEM
   ============================================================ */
const notifBtn      = document.getElementById('notif-btn');
const notifPanel    = document.getElementById('notif-panel');
const notifList     = document.getElementById('notif-list');
const notifEmpty    = document.getElementById('notif-empty');
const notifCount    = document.getElementById('notif-count');
const notifClearAll = document.getElementById('notif-clear-all');

let notifications = [];  // { id, msg, time, read }

function pushNotification(msg) {
  const n = { id: Date.now() + Math.random(), msg, time: new Date(), read: false };
  notifications.unshift(n);
  renderNotifications();
  updateNotifBadge();
  // Bell shake
  notifBtn.classList.remove('bell-shake');
  void notifBtn.offsetWidth; // force reflow
  notifBtn.classList.add('bell-shake');
  notifBtn.addEventListener('animationend', () => notifBtn.classList.remove('bell-shake'), { once: true });
}

function renderNotifications() {
  if (notifications.length === 0) {
    notifList.innerHTML = '';
    notifEmpty.style.display = 'flex';
    return;
  }
  notifEmpty.style.display = 'none';
  notifList.innerHTML = notifications.map(n => `
    <li class="notif-item ${n.read ? '' : 'unread'}" data-nid="${n.id}">
      <div class="notif-dot"></div>
      <div class="notif-body">
        <div class="notif-msg">${n.msg}</div>
        <div class="notif-time">${formatNotifTime(n.time)}</div>
      </div>
      <button class="notif-dismiss" title="Dismiss" data-nid="${n.id}">✕</button>
    </li>`).join('');
}

function updateNotifBadge() {
  const unread = notifications.filter(n => !n.read).length;
  if (unread > 0) {
    notifCount.textContent = unread > 99 ? '99+' : unread;
    notifCount.style.display = 'flex';
  } else {
    notifCount.style.display = 'none';
  }
}

function formatNotifTime(date) {
  const diff = (Date.now() - date) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return date.toLocaleDateString();
}

function markAllNotifRead() {
  notifications.forEach(n => n.read = true);
  updateNotifBadge();
  renderNotifications();
}

// Toggle notification panel
notifBtn.addEventListener('click', e => {
  e.stopPropagation();
  const isOpen = !notifPanel.classList.contains('hidden');
  notifPanel.classList.toggle('hidden', isOpen);
  if (!isOpen) markAllNotifRead();
});

// Dismiss single
notifList.addEventListener('click', e => {
  const btn = e.target.closest('.notif-dismiss');
  if (!btn) return;
  const nid = parseFloat(btn.dataset.nid);
  notifications = notifications.filter(n => n.id !== nid);
  renderNotifications();
  updateNotifBadge();
});

// Clear all
notifClearAll.addEventListener('click', () => {
  notifications = [];
  renderNotifications();
  updateNotifBadge();
});

// Close on outside click
document.addEventListener('click', e => {
  if (!notifPanel.contains(e.target) && e.target !== notifBtn) {
    notifPanel.classList.add('hidden');
  }
});

// Seed with a welcome notification after 1 second
setTimeout(() => {
  pushNotification('👋 Welcome to <strong>{K}ode</strong> v1.0.0 — AI Chat powered by LM Studio &amp; Ollama');
}, 1000);

/* ============================================================
   THEME TOGGLE (Ctrl + T)
   ============================================================ */
let isDarkTheme = true;

function toggleTheme() {
  isDarkTheme = !isDarkTheme;
  document.body.classList.toggle('light-theme', !isDarkTheme);
  logAction(`Theme switched to ${isDarkTheme ? 'dark' : 'light'} mode`);
  logModification(`Theme toggled: now ${isDarkTheme ? 'dark' : 'light'}`);
}

/* ============================================================
   HELP MODAL (F1)
   ============================================================ */
const helpModal = document.getElementById('help-modal');
const helpClose = document.getElementById('help-close');
const helpBtnEl = document.getElementById('help-btn');

function openHelp() {
  helpModal.classList.remove('hidden');
}
function closeHelp() {
  helpModal.classList.add('hidden');
}

helpBtnEl.addEventListener('click', openHelp);
helpClose.addEventListener('click', closeHelp);
helpModal.addEventListener('click', e => {
  if (e.target === helpModal) closeHelp();
});

/* ============================================================
   COMMAND PALETTE (Ctrl + K / Ctrl + P)
   ============================================================ */
const paletteModal   = document.getElementById('palette-modal');
const paletteInput   = document.getElementById('palette-input');
const paletteResults = document.getElementById('palette-results');
const paletteClose   = document.getElementById('palette-close');

// Complete command registry
const COMMANDS = [
  { label: 'New Chat',               shortcut: 'Ctrl+N',            action: () => startNewSession() },
  { label: 'New Window',             shortcut: 'Ctrl+Shift+N',      action: () => window.api?.newWindow() },
  { label: 'Open / Search Chats',    shortcut: 'Ctrl+O',            action: () => document.getElementById('search-btn').click() },
  { label: 'Save Chat to Disk',      shortcut: 'Ctrl+S',            action: () => saveSessionsToDisk() },
  { label: 'Export Chat as Text',    shortcut: 'Ctrl+Shift+S',      action: () => exportChatAsText() },
  { label: 'Close Current Chat',     shortcut: 'Ctrl+W',            action: () => deleteSession(currentSessionId) },
  { label: 'Exit Application',       shortcut: 'Ctrl+Q',            action: () => window.api?.exitApp() },
  { label: 'Help / Shortcuts',       shortcut: 'F1',                action: () => openHelp() },
  { label: 'Toggle Fullscreen',      shortcut: 'F11',               action: () => window.api?.toggleFullScreen() },
  { label: 'Regenerate Response',    shortcut: 'Ctrl+R',            action: () => regenerateLastResponse() },
  { label: 'Duplicate Chat',         shortcut: 'Ctrl+D',            action: () => duplicateCurrentSession() },
  { label: 'Clear Input Box',        shortcut: 'Ctrl+L',            action: () => { input.value = ''; input.focus(); } },
  { label: 'Clear Current Chat',     shortcut: 'Ctrl+Shift+Del',    action: () => document.getElementById('clear-chat-btn').click() },
  { label: 'Clear All History',      shortcut: 'Ctrl+Shift+H',      action: () => clearAllHistory() },
  { label: 'Toggle Sidebar',         shortcut: 'Ctrl+B',            action: () => toggleSidebar() },
  { label: 'Expand Sidebar',         shortcut: 'Ctrl+Shift+B',      action: () => openSidebar() },
  { label: 'Search Chats',           shortcut: 'Ctrl+F',            action: () => document.getElementById('search-btn').click() },
  { label: 'Rename Current Chat',    shortcut: 'F2',                action: () => startRename() },
  { label: 'Focus Sidebar',          shortcut: 'Ctrl+1',            action: () => sidebar.querySelector('.nav-btn').focus() },
  { label: 'Focus Chat Area',        shortcut: 'Ctrl+2',            action: () => messagesDiv.focus() },
  { label: 'Focus Input Box',        shortcut: 'Ctrl+3',            action: () => input.focus() },
  { label: 'Focus Right Panel',      shortcut: 'Ctrl+4',            action: () => { openRightPanel(); document.querySelector('.rp-tab').focus(); } },
  { label: 'Next Chat',              shortcut: 'Ctrl+Tab',          action: () => switchSessionRelative(1) },
  { label: 'Previous Chat',          shortcut: 'Ctrl+Shift+Tab',    action: () => switchSessionRelative(-1) },
  { label: 'Switch AI Model',        shortcut: 'Ctrl+M',            action: () => settingsModal.classList.remove('hidden') },
  { label: 'Switch to LM Studio',    shortcut: 'Ctrl+Shift+L',      action: () => switchBackend('lmstudio') },
  { label: 'Switch to Ollama',       shortcut: 'Ctrl+Shift+O',      action: () => switchBackend('ollama') },
  { label: 'Toggle Right Panel',     shortcut: 'Ctrl+J',            action: () => toggleRightPanel() },
  { label: 'Clear Activity Stats',   shortcut: 'Ctrl+Shift+J',      action: () => resetTokenUsage() },
  { label: 'Toggle Theme',           shortcut: 'Ctrl+T',            action: () => toggleTheme() },
  { label: 'Open Settings',          shortcut: 'Ctrl+,',            action: () => document.getElementById('settings-btn').click() },
  { label: 'Command Palette',        shortcut: 'Ctrl+K / Ctrl+P',   action: () => openPalette() },
  { label: 'Zoom In',                shortcut: 'Ctrl++',            action: () => adjustZoom(0.1) },
  { label: 'Zoom Out',               shortcut: 'Ctrl+-',            action: () => adjustZoom(-0.1) },
  { label: 'Reset Zoom',             shortcut: 'Ctrl+0',            action: () => resetZoom() },
  { label: 'Hide Window to Tray',    shortcut: 'Ctrl+H',            action: () => window.api?.hideWindow() },
  { label: 'Copy Full Chat',         shortcut: 'Ctrl+Shift+C',      action: () => document.getElementById('copy-chat-btn').click() },
  { label: 'Upload File',            shortcut: 'Ctrl+U',            action: () => showToast('📁 File upload coming soon') },
  { label: 'Upload Image',           shortcut: 'Ctrl+I',            action: () => showToast('🖼 Image upload coming soon') },
  { label: 'Global Search',          shortcut: 'Ctrl+Shift+F',      action: () => document.getElementById('search-btn').click() },
];

let paletteSelectedIdx = -1;

function openPalette() {
  paletteModal.classList.remove('hidden');
  paletteInput.value = '';
  paletteSelectedIdx = -1;
  renderPaletteResults(COMMANDS);
  setTimeout(() => paletteInput.focus(), 50);
}
function closePalette() {
  paletteModal.classList.add('hidden');
}

function renderPaletteResults(cmds) {
  paletteSelectedIdx = -1;
  paletteResults.innerHTML = cmds.length === 0
    ? '<p class="search-hint">No commands found.</p>'
    : cmds.map((c, i) =>
        `<div class="palette-result-item" data-idx="${i}">
          <span>${c.label}</span>
          <span class="palette-result-shortcut">${c.shortcut}</span>
        </div>`
      ).join('');
}

paletteInput.addEventListener('input', () => {
  const q = paletteInput.value.toLowerCase();
  const filtered = COMMANDS.filter(c =>
    c.label.toLowerCase().includes(q) || c.shortcut.toLowerCase().includes(q)
  );
  renderPaletteResults(filtered);
});

// Keyboard nav within palette
paletteInput.addEventListener('keydown', e => {
  const items = paletteResults.querySelectorAll('.palette-result-item');
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    paletteSelectedIdx = Math.min(paletteSelectedIdx + 1, items.length - 1);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    paletteSelectedIdx = Math.max(paletteSelectedIdx - 1, 0);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (paletteSelectedIdx >= 0 && items[paletteSelectedIdx]) {
      items[paletteSelectedIdx].click();
    } else if (items.length > 0) {
      items[0].click();
    }
    return;
  } else if (e.key === 'Escape') {
    closePalette();
    return;
  }
  items.forEach((el, i) => el.classList.toggle('selected', i === paletteSelectedIdx));
  if (items[paletteSelectedIdx]) {
    items[paletteSelectedIdx].scrollIntoView({ block: 'nearest' });
  }
});

paletteResults.addEventListener('click', e => {
  const item = e.target.closest('.palette-result-item');
  if (!item) return;
  const idx = parseInt(item.dataset.idx, 10);
  const q = paletteInput.value.toLowerCase();
  const filtered = COMMANDS.filter(c =>
    c.label.toLowerCase().includes(q) || c.shortcut.toLowerCase().includes(q)
  );
  if (filtered[idx]) {
    closePalette();
    filtered[idx].action();
    logAction(`Command executed via palette: "${filtered[idx].label}"`);
  }
});

paletteClose.addEventListener('click', closePalette);
paletteModal.addEventListener('click', e => {
  if (e.target === paletteModal) closePalette();
});

/* ============================================================
   TOAST NOTIFICATION HELPER
   ============================================================ */
function showToast(message, duration = 2500) {
  let toast = document.getElementById('app-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'app-toast';
    toast.style.cssText = `
      position: fixed; bottom: 1.5rem; left: 50%; transform: translateX(-50%) translateY(4px);
      background: rgba(30,35,60,0.92); backdrop-filter: blur(12px);
      color: #e8edf8; padding: 0.65rem 1.4rem; border-radius: 0.8rem;
      font-size: 0.88rem; font-family: 'Inter', sans-serif;
      border: 1px solid rgba(255,255,255,0.1);
      box-shadow: 0 8px 24px rgba(0,0,0,0.3);
      z-index: 9999; transition: opacity 0.25s ease, transform 0.25s ease;
      opacity: 0; pointer-events: none;
    `;
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.style.opacity = '1';
  toast.style.transform = 'translateX(-50%) translateY(0)';
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateX(-50%) translateY(4px)';
  }, duration);
}

/* ============================================================
   ZOOM CONTROLS
   ============================================================ */
let currentZoom = 1.0;
function adjustZoom(delta) {
  currentZoom = Math.min(2.0, Math.max(0.5, currentZoom + delta));
  document.body.style.zoom = currentZoom;
  showToast(`Zoom: ${Math.round(currentZoom * 100)}%`);
  logAction(`Zoom adjusted to ${Math.round(currentZoom * 100)}%`);
}
function resetZoom() {
  currentZoom = 1.0;
  document.body.style.zoom = 1.0;
  showToast('Zoom: 100%');
}

/* ============================================================
   EXPORT CHAT AS TEXT FILE
   ============================================================ */
function exportChatAsText() {
  if (!chatHistory.length) {
    showToast('⚠️ No messages to export');
    return;
  }
  const session = sessions.find(s => s.id === currentSessionId);
  const title = session ? session.title : 'Chat Export';
  const text = `LMChat Export — ${title}\n${'═'.repeat(50)}\n\n` +
    chatHistory.map(m => `[${m.role === 'user' ? 'You' : 'AI'}]\n${m.content}`).join('\n\n---\n\n');

  const blob = new Blob([text], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.replace(/[^a-z0-9]/gi, '_')}.txt`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`✅ Exported: ${a.download}`);
  logAction(`Exported chat "${title}" to text file`);
}

/* ============================================================
   DUPLICATE CURRENT CHAT SESSION
   ============================================================ */
function duplicateCurrentSession() {
  const src = sessions.find(s => s.id === currentSessionId);
  if (!src) return;
  const newId = 'session_' + Date.now();
  const copy = JSON.parse(JSON.stringify(src));
  copy.id = newId;
  copy.title = src.title + ' (Copy)';
  sessions.unshift(copy);
  saveSessionsToDisk();
  renderRecentChatsList();
  loadSession(newId);
  showToast(`📋 Duplicated: "${copy.title}"`);
  logAction(`Duplicated session "${src.title}" as "${copy.title}"`);
  logModification(`Duplicated session ${src.id} → ${newId}`);
}

/* ============================================================
   CLEAR ALL HISTORY
   ============================================================ */
function clearAllHistory() {
  if (!confirm('Clear ALL conversations? This cannot be undone.')) return;
  sessions = [];
  saveSessionsToDisk();
  logModification('All conversation history cleared');
  startNewSession();
  showToast('🗑 All history cleared');
}

/* ============================================================
   REGENERATE LAST RESPONSE
   ============================================================ */
async function regenerateLastResponse() {
  if (chatHistory.length < 2) {
    showToast('⚠️ Nothing to regenerate');
    return;
  }
  // Remove last assistant reply and re-send the last user message
  const lastUser = [...chatHistory].reverse().find(m => m.role === 'user');
  if (!lastUser) return;
  // Strip last assistant reply from history
  const lastAsstIdx = chatHistory.map(m => m.role).lastIndexOf('assistant');
  if (lastAsstIdx !== -1) chatHistory.splice(lastAsstIdx, 1);
  // Remove the last bot bubble from DOM
  const botBubbles = messagesDiv.querySelectorAll('.message.bot');
  if (botBubbles.length > 0) botBubbles[botBubbles.length - 1].remove();
  await sendMessage(lastUser.content);
  // Remove the duplicated user push inside sendMessage since we didn't remove it from history
  chatHistory.pop(); // remove the extra user push
  showToast('🔄 Regenerating…');
}

/* ============================================================
   SWITCH SESSION RELATIVE (Ctrl+Tab)
   ============================================================ */
function switchSessionRelative(dir) {
  if (!sessions.length) return;
  const idx = sessions.findIndex(s => s.id === currentSessionId);
  let next = idx + dir;
  if (next < 0) next = sessions.length - 1;
  if (next >= sessions.length) next = 0;
  loadSession(sessions[next].id);
}

/* ============================================================
   SWITCH BACKEND
   ============================================================ */
function switchBackend(key) {
  const sel = document.getElementById('backend-select');
  if (sel && BACKENDS[key]) {
    sel.value = key;
    sel.dispatchEvent(new Event('change'));
    showToast(`🔄 Switched to ${BACKENDS[key].name}`);
  }
}

/* ============================================================
   MASTER KEYBOARD SHORTCUT HANDLER
   ============================================================ */
let isGenerating = false;
let abortController = null;

document.addEventListener('keydown', async e => {
  const ctrl  = e.ctrlKey || e.metaKey;
  const shift = e.shiftKey;
  const alt   = e.altKey;
  const key   = e.key;
  const tag   = document.activeElement?.tagName;
  const inInput = (tag === 'INPUT' || tag === 'TEXTAREA');

  // ── Application ─────────────────────────────────────────────
  if (ctrl && !shift && !alt && key === 'n') { e.preventDefault(); startNewSession(); return; }
  if (ctrl && shift && !alt && key === 'N') { e.preventDefault(); window.api?.newWindow(); return; }
  if (ctrl && !shift && !alt && key === 'o') { e.preventDefault(); document.getElementById('search-btn').click(); return; }
  if (ctrl && !shift && !alt && key === 's') { e.preventDefault(); saveSessionsToDisk(); showToast('💾 Saved'); return; }
  if (ctrl && shift && !alt && key === 'S') { e.preventDefault(); exportChatAsText(); return; }
  if (ctrl && !shift && !alt && key === 'w') { e.preventDefault(); deleteSession(currentSessionId); return; }
  if (ctrl && !shift && !alt && key === 'q') { e.preventDefault(); window.api?.exitApp(); return; }
  if (key === 'F1') { e.preventDefault(); openHelp(); return; }
  if (key === 'F11') { e.preventDefault(); window.api?.toggleFullScreen(); return; }
  if (alt && !ctrl && !shift && key === 'Enter') { e.preventDefault(); window.api?.toggleFullScreen(); return; }

  // ── Chat & Input ─────────────────────────────────────────────
  if (key === 'Escape') {
    // Close any open modal first
    if (!helpModal.classList.contains('hidden')) { closeHelp(); return; }
    if (!paletteModal.classList.contains('hidden')) { closePalette(); return; }
    if (!document.getElementById('search-modal').classList.contains('hidden')) {
      document.getElementById('search-modal').classList.add('hidden'); return;
    }
    if (!document.getElementById('settings-modal').classList.contains('hidden')) {
      document.getElementById('settings-modal').classList.add('hidden'); return;
    }
    if (isGenerating && abortController) { abortController.abort(); isGenerating = false; showToast('⛔ Generation stopped'); }
    return;
  }
  if (ctrl && !shift && !alt && key === 'r' && !inInput) { e.preventDefault(); regenerateLastResponse(); return; }
  if (ctrl && !shift && !alt && key === 'd' && !inInput) { e.preventDefault(); duplicateCurrentSession(); return; }
  if (ctrl && !shift && !alt && key === 'l' && !inInput) { e.preventDefault(); input.value = ''; input.focus(); return; }
  if (ctrl && shift && !alt && key === 'Delete') { e.preventDefault(); document.getElementById('clear-chat-btn').click(); return; }
  if (ctrl && shift && !alt && key === 'H') { e.preventDefault(); clearAllHistory(); return; }

  // Force Send (Ctrl+Enter in the input field)
  if (ctrl && !shift && !alt && key === 'Enter' && inInput) {
    e.preventDefault();
    const text = input.value.trim();
    if (text) { input.value = ''; sendMessage(text); }
    return;
  }

  // ── Navigation & Sidebar ─────────────────────────────────────
  if (ctrl && !shift && !alt && key === 'b') { e.preventDefault(); toggleSidebar(); return; }
  if (ctrl && shift && !alt && key === 'B') { e.preventDefault(); openSidebar(); return; }
  if (ctrl && !shift && !alt && key === 'f') { e.preventDefault(); document.getElementById('search-btn').click(); return; }
  if (ctrl && shift && !alt && key === 'F') { e.preventDefault(); document.getElementById('search-btn').click(); return; }

  if (!inInput && key === 'Delete') {
    const activeItem = document.querySelector('.recent-item.active');
    if (activeItem) { e.preventDefault(); deleteSession(activeItem.dataset.id); }
    return;
  }
  if (!inInput && key === 'F2') { e.preventDefault(); startRename(); return; }

  if (ctrl && !shift && !alt && key === '1') { e.preventDefault(); sidebar.querySelector('.nav-btn')?.focus(); return; }
  if (ctrl && !shift && !alt && key === '2') { e.preventDefault(); messagesDiv.focus(); return; }
  if (ctrl && !shift && !alt && key === '3') { e.preventDefault(); input.focus(); return; }
  if (ctrl && !shift && !alt && key === '4') { e.preventDefault(); openRightPanel(); document.querySelector('.rp-tab')?.focus(); return; }
  if (ctrl && !shift && !alt && key === 'Tab') { e.preventDefault(); switchSessionRelative(1); return; }
  if (ctrl && shift && !alt && key === 'Tab') { e.preventDefault(); switchSessionRelative(-1); return; }
  if (alt && !ctrl && !shift && key === 'ArrowLeft') { e.preventDefault(); switchSessionRelative(-1); return; }
  if (alt && !ctrl && !shift && key === 'ArrowRight') { e.preventDefault(); switchSessionRelative(1); return; }

  // ── AI / Backend ─────────────────────────────────────────────
  if (ctrl && !shift && !alt && key === 'm') { e.preventDefault(); document.getElementById('settings-btn').click(); return; }
  if (ctrl && shift && !alt && key === 'L') { e.preventDefault(); switchBackend('lmstudio'); return; }
  if (ctrl && shift && !alt && key === 'O') { e.preventDefault(); switchBackend('ollama'); return; }

  // ── Activity Panel ───────────────────────────────────────────
  if (ctrl && !shift && !alt && key === 'j') { e.preventDefault(); toggleRightPanel(); return; }
  if (ctrl && shift && !alt && key === 'J') { e.preventDefault(); resetTokenUsage(); showToast('📊 Stats cleared'); return; }

  // ── Theme ────────────────────────────────────────────────────
  if (ctrl && !shift && !alt && key === 't') { e.preventDefault(); toggleTheme(); return; }

  // ── Settings ─────────────────────────────────────────────────
  if (ctrl && !shift && !alt && key === ',') { e.preventDefault(); document.getElementById('settings-btn').click(); return; }

  // ── Command Palette ──────────────────────────────────────────
  if (ctrl && !shift && !alt && key === 'k') { e.preventDefault(); openPalette(); return; }
  if (ctrl && !shift && !alt && key === 'p') { e.preventDefault(); openPalette(); return; }

  // ── Zoom ─────────────────────────────────────────────────────
  if (ctrl && !shift && !alt && key === '=') { e.preventDefault(); adjustZoom(0.1); return; }
  if (ctrl && !shift && !alt && key === '-') { e.preventDefault(); adjustZoom(-0.1); return; }
  if (ctrl && !shift && !alt && key === '0') { e.preventDefault(); resetZoom(); return; }

  // ── Window ───────────────────────────────────────────────────
  if (ctrl && !shift && !alt && key === 'h') { e.preventDefault(); window.api?.hideWindow(); return; }
  if (ctrl && shift && !alt && key === 'C') { e.preventDefault(); document.getElementById('copy-chat-btn').click(); return; }
  if (ctrl && !shift && !alt && key === 'u') { e.preventDefault(); showToast('📁 File upload — coming soon'); return; }
  if (ctrl && !shift && !alt && key === 'i') { e.preventDefault(); showToast('🖼 Image upload — coming soon'); return; }
});


/* ============================================================
   STATUS MENU CONTROLLER
   ============================================================ */
const statusBtn   = document.getElementById('status-btn');
const statusPanel = document.getElementById('status-menu-panel');

if (statusBtn && statusPanel) {
  statusBtn.addEventListener('click', async e => {
    e.stopPropagation();
    const isOpen = !statusPanel.classList.contains('hidden');
    // Close other floating panels
    notifPanel?.classList.add('hidden');
    statusPanel.classList.toggle('hidden', isOpen);
    if (!isOpen) {
      await updateStatusMenuValues();
    }
  });

  // Close on outside click
  document.addEventListener('click', e => {
    if (statusPanel && !statusPanel.contains(e.target) && e.target !== statusBtn && !statusBtn.contains(e.target)) {
      statusPanel.classList.add('hidden');
    }
  });
}

async function updateStatusMenuValues() {
  // ── AI Backend ──────────────────────────────────────────────
  const cfg = getBackend();
  const sAiProvider = document.getElementById('status-ai-provider');
  const sAiModel    = document.getElementById('status-ai-model');
  const sAiEndpoint = document.getElementById('status-ai-endpoint');
  const sAiPill     = document.getElementById('status-ai-pill');
  const sDotInd     = document.getElementById('status-dot-indicator');
  const sPulse      = document.getElementById('status-menu-pulse');

  if (sAiProvider) sAiProvider.textContent = cfg.name || '—';
  if (sAiModel)    sAiModel.textContent    = cfg.model || '—';
  if (sAiEndpoint) { sAiEndpoint.textContent = cfg.url || '—'; sAiEndpoint.title = cfg.url || ''; }

  // Quick reachability ping
  if (sAiPill) {
    sAiPill.textContent   = 'Checking…';
    sAiPill.className     = 'status-pill';
    sAiPill.style.cssText = 'background:rgba(255,193,7,.15);color:#ffc107;border:1px solid rgba(255,193,7,.3);';

    try {
      const controller  = new AbortController();
      const timeoutId   = setTimeout(() => controller.abort(), 2000);
      const baseUrl     = cfg.url.replace(/\/v1\/chat\/completions|\/api\/chat/i, '');
      await fetch(baseUrl, { signal: controller.signal, method: 'HEAD' }).catch(() =>
        fetch(baseUrl, { signal: controller.signal })
      );
      clearTimeout(timeoutId);

      sAiPill.textContent   = 'Online';
      sAiPill.className     = 'status-pill status-pill-online';
      sAiPill.style.cssText = '';
      if (sDotInd) { sDotInd.style.background = '#4caf50'; sDotInd.style.boxShadow = '0 0 5px #4caf50'; }
      if (sPulse)  { sPulse.style.backgroundColor = '#4caf50'; sPulse.style.boxShadow = '0 0 8px #4caf50'; }
    } catch {
      sAiPill.textContent   = 'Offline';
      sAiPill.className     = 'status-pill status-pill-offline';
      sAiPill.style.cssText = '';
      if (sDotInd) { sDotInd.style.background = '#f44336'; sDotInd.style.boxShadow = '0 0 5px #f44336'; }
      if (sPulse)  { sPulse.style.backgroundColor = '#f44336'; sPulse.style.boxShadow = '0 0 8px #f44336'; }
    }
  }

  // ── MCP Status ──────────────────────────────────────────────
  const saved = await getSavedConfigObj();
  const mcpEnabled = !!saved.mcpEnabled && !!saved.mcpFolder;
  const sMcpPill   = document.getElementById('status-mcp-pill');
  const sMcpPort   = document.getElementById('status-mcp-port');
  const sMcpFolder = document.getElementById('status-mcp-folder');

  if (sMcpPill) {
    sMcpPill.textContent = mcpEnabled ? 'Active' : 'Offline';
    sMcpPill.className   = mcpEnabled ? 'status-pill status-pill-online' : 'status-pill status-pill-offline';
  }
  if (sMcpPort)   sMcpPort.textContent   = saved.mcpPort || 3000;
  if (sMcpFolder) {
    sMcpFolder.textContent = saved.mcpFolder
      ? saved.mcpFolder.split(/[\\/]/).pop() || saved.mcpFolder
      : 'Not Set';
    sMcpFolder.title = saved.mcpFolder || 'No folder configured';
  }

  // ── Token Stats (already kept live via updateTokenUI) ───────
  const sTokPrompt     = document.getElementById('status-tok-prompt');
  const sTokCompletion = document.getElementById('status-tok-completion');
  const sTokTotal      = document.getElementById('status-tok-total');
  if (sTokPrompt)     sTokPrompt.textContent     = tokenUsage.prompt;
  if (sTokCompletion) sTokCompletion.textContent = tokenUsage.completion;
  if (sTokTotal)      sTokTotal.textContent      = tokenUsage.total;
}
