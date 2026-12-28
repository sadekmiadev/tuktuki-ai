/* ==========================================================================
   Tuktuki AI — Frontend Logic
   (chat UI + voice input + export + regenerate, in one file)
   ========================================================================== */

/* Backend URL: local development talks to your local server automatically;
   the deployed site talks to Render. To point somewhere else, set
   window.TUKTUKI_API_URL before this script loads. */
const API_URL =
  window.TUKTUKI_API_URL ||
  (["localhost", "127.0.0.1", ""].includes(window.location.hostname)
    ? "http://localhost:5000/chat"
    : "https://tuktuki-ai-1.onrender.com/chat");
const HEALTH_URL = API_URL.replace(/\/chat\/?$/, "/health");

const STORAGE_KEY = "tuktuki_ai_chats_v1";
const THEME_KEY = "tuktuki_ai_theme";
const MAX_MESSAGE_CHARS = 8000;
const HISTORY_SENT = 20; // messages of context sent to the backend
const REQUEST_TIMEOUT_MS = 90000; // Render free tier can take a while to wake

let state = { chats: {}, activeChatId: null };
let isGenerating = false;
let activeRequest = null; // { controller, chatId, silent }

/* ---------------- DOM refs ---------------- */

const $ = (id) => document.getElementById(id);
const sidebar = $("sidebar");
const sidebarOverlay = $("sidebarOverlay");
const menuBtn = $("menuBtn");
const closeSidebarBtn = $("closeSidebarBtn");
const newChatBtn = $("newChatBtn");
const searchInput = $("searchInput");
const historyList = $("historyList");
const clearAllBtn = $("clearAllBtn");
const chatWrapper = $("chatWrapper");
const messagesEl = $("messages");
const emptyState = $("emptyState");
const suggestions = $("suggestions");
const promptInput = $("promptInput");
const charCount = $("charCount");
const micBtn = $("micBtn");
const sendBtn = $("sendBtn");
const stopBtn = $("stopBtn");
const scrollBottomBtn = $("scrollBottomBtn");
const topbarTitle = $("topbarTitle");
const statusPill = $("statusPill");
const statusText = $("statusText");
const exportBtn = $("exportBtn");
const themeToggleBtn = $("themeToggleBtn");
const toastEl = $("toast");

/* ---------------- Init ---------------- */



/* ---------------- Model picker (Claude-style) ----------------
   Built-in models + user-added models stored in localStorage, so new
   models can be added from the UI without touching code. */

const BUILTIN_MODELS = [
  { id: "auto", name: "Auto", desc: "Fast for chat, smart for hard questions", mode: "auto" },
  { id: "fast", name: "Flash Lite", desc: "Google Gemini · 500/day free", mode: "fast" },
  { id: "helium", name: "Helium", desc: "Google Gemini · smartest, slower · 20/day free", mode: "helium" },
  { id: "groq-120b", name: "GPT-OSS 120B", desc: "Very fast via Groq · 100/day free", custom: true, provider: "groq", modelId: "openai/gpt-oss-120b" },
  { id: "groq-qwen", name: "Qwen3.8 27B", desc: "Fast via Groq · 100/day free", custom: true, provider: "groq", modelId: "qwen/qwen3.8-27b" },
  { id: "nvidia", name: "NVIDIA Nemotron", desc: "NVIDIA via OpenRouter · 50/day free shared", mode: "nvidia" }
];
const CUSTOM_MODELS_KEY = "tuktuki_ai_custom_models";
const MODEL_KEY = "tuktuki_ai_model";
const EFFORT_KEY = "tuktuki_ai_effort";
let selectedModelId = "auto"; // default: Auto
let selectedEffort = "fast"; // default effort: Fast

function loadCustomModels() {
  try {
    const list = JSON.parse(localStorage.getItem(CUSTOM_MODELS_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function allModels() {
  return BUILTIN_MODELS;
}

function currentModel() {
  return allModels().find((m) => m.id === selectedModelId) || BUILTIN_MODELS[0];
}

function currentModelPayload() {
  const model = currentModel();
  if (model.custom) {
    return {
      model: "auto",
      effort: selectedEffort,
      customModel: { provider: model.provider, modelId: model.modelId }
    };
  }
  return { model: model.mode || "fast", effort: selectedEffort };
}

function setupModelPicker() {
  const btn = $("modelBtn");
  const panel = $("modelPanel");
  const label = $("modelBtnLabel");
  const list = $("modelList");
  if (!btn || !panel || !list) return;

  try {
    selectedModelId = localStorage.getItem(MODEL_KEY) || "auto";
    selectedEffort = localStorage.getItem(EFFORT_KEY) || "fast";
  } catch { /* private mode */ }
  if (!allModels().some((m) => m.id === selectedModelId)) selectedModelId = "auto";
  if (!["fast", "medium", "complex"].includes(selectedEffort)) selectedEffort = "fast";

  const effortName = () =>
    selectedEffort === "fast" ? "Fast" : selectedEffort === "medium" ? "Medium" : "Complex";

  function render() {
    label.textContent = `${currentModel().name} · ${effortName()}`;
    list.innerHTML = "";
    for (const model of allModels()) {
      const row = document.createElement("div");
      row.className = "model-row" + (model.id === selectedModelId ? " selected" : "");

      const main = document.createElement("button");
      main.type = "button";
      main.className = "model-row-main";
      const name = document.createElement("span");
      name.className = "model-row-name";
      name.textContent = model.name;
      const desc = document.createElement("span");
      desc.className = "model-row-desc";
      desc.textContent = model.desc || (model.custom ? model.modelId : "");
      main.append(name, desc);
      main.addEventListener("click", () => {
        selectedModelId = model.id;
        try { localStorage.setItem(MODEL_KEY, selectedModelId); } catch { /* ignore */ }
        render();
        closePanel();
      });
      row.appendChild(main);

      if (model.id === selectedModelId) {
        const check = document.createElement("span");
        check.className = "model-check";
        check.textContent = "✓";
        row.appendChild(check);
      }
      list.appendChild(row);
    }
    document.querySelectorAll("#effortSeg button").forEach((b) => {
      b.classList.toggle("active", b.dataset.effort === selectedEffort);
    });
  }

  function closePanel() {
    panel.hidden = true;
    btn.setAttribute("aria-expanded", "false");
  }

  btn.addEventListener("click", (event) => {
    event.stopPropagation();
    panel.hidden = !panel.hidden;
    btn.setAttribute("aria-expanded", String(!panel.hidden));
  });
  panel.addEventListener("click", (event) => event.stopPropagation());
  document.addEventListener("click", closePanel);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closePanel();
  });

  document.querySelectorAll("#effortSeg button").forEach((b) => {
    b.addEventListener("click", () => {
      selectedEffort = b.dataset.effort;
      try { localStorage.setItem(EFFORT_KEY, selectedEffort); } catch { /* ignore */ }
      render();
    });
  });

  render();
}

/* ---------------- Profile (name + photo) ---------------- */

const PROFILE_KEY = "tuktuki_ai_profile";

function loadProfile() {
  try {
    return JSON.parse(localStorage.getItem(PROFILE_KEY)) || {};
  } catch {
    return {};
  }
}

function applyProfile() {
  const profile = loadProfile();
  const name = profile.name || "MD. Sadek Mia";
  const sub = profile.sub || "Creator of Tuktuki AI";
  const nameEl = $("profileName");
  const subEl = $("profileSub");
  const avatarEl = $("profileAvatar");
  if (nameEl) nameEl.textContent = name;
  if (subEl) subEl.textContent = sub;
  if (avatarEl) {
    if (profile.photo) {
      avatarEl.innerHTML = "";
      const img = document.createElement("img");
      img.src = profile.photo;
      img.alt = name;
      avatarEl.appendChild(img);
    } else {
      avatarEl.textContent = name.trim().charAt(0).toUpperCase() || "S";
    }
  }
}

function setupProfile() {
  const chip = $("profileChip");
  const modal = $("profileModal");
  if (!chip || !modal) return;
  const nameInput = $("profileNameInput");
  const subInput = $("profileSubInput");
  const photoInput = $("profilePhotoInput");
  const preview = $("profilePhotoPreview");
  let pendingPhoto = null;

  const open = () => {
    const profile = loadProfile();
    nameInput.value = profile.name || "MD. Sadek Mia";
    subInput.value = profile.sub || "Creator of Tuktuki AI";
    pendingPhoto = profile.photo || null;
    preview.src = pendingPhoto || "";
    preview.hidden = !pendingPhoto;
    modal.hidden = false;
    nameInput.focus();
  };
  const close = () => { modal.hidden = true; };

  chip.addEventListener("click", open);
  $("profileCloseBtn").addEventListener("click", close);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modal.hidden) close();
  });

  photoInput.addEventListener("change", () => {
    const file = photoInput.files && photoInput.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Resize to a small square so localStorage stays light.
        const size = 160;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        const scale = Math.max(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        pendingPhoto = canvas.toDataURL("image/jpeg", 0.85);
        preview.src = pendingPhoto;
        preview.hidden = false;
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

  $("profileRemovePhotoBtn").addEventListener("click", () => {
    pendingPhoto = null;
    preview.hidden = true;
    photoInput.value = "";
  });

  $("profileSaveBtn").addEventListener("click", () => {
    const profile = {
      name: nameInput.value.trim().slice(0, 60) || "MD. Sadek Mia",
      sub: subInput.value.trim().slice(0, 60) || "Creator of Tuktuki AI",
      photo: pendingPhoto
    };
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
      applyProfile();
      close();
      showToast("Profile saved");
    } catch {
      showToast("Photo too large to save");
    }
  });

  applyProfile();
}

function init() {
  loadChats();
  syncThemeButton();
  bindEvents();
  setupVoiceInput();
  setupViewportHeight();
  setupProfile();

  // Always open on a fresh New Chat; previous chats stay in the list.
  pruneEmptyChats();
  createNewChat({ force: true, focus: false });

  setupModelPicker();
  setupImageTools();
  autoResizeTextarea();
  updateSendButtonState();
  // Preload/warm up the backend as soon as the page opens (and when the
  // user comes back to the tab), so it is awake before they send.
  checkBackendHealth();
  let lastWarmup = Date.now();
  const warmup = () => {
    if (Date.now() - lastWarmup < 60000) return;
    lastWarmup = Date.now();
    checkBackendHealth();
  };
  window.addEventListener("focus", warmup);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) warmup();
  });
  // Typing means a message is coming: wake the backend right away.
  promptInput.addEventListener("input", warmup);
}

/* ---------------- Storage ---------------- */

function isValidMessage(m) {
  return m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string";
}

function loadChats() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const chats = parsed && typeof parsed.chats === "object" && parsed.chats ? parsed.chats : {};

    // Never trust stored data blindly: a corrupted/old entry must not
    // crash the whole app.
    for (const [id, chat] of Object.entries(chats)) {
      if (!chat || !Array.isArray(chat.messages)) continue;
      state.chats[id] = {
        id,
        title: typeof chat.title === "string" && chat.title ? chat.title : "New Chat",
        messages: chat.messages.filter(isValidMessage),
        createdAt: Number(chat.createdAt) || Date.now(),
        updatedAt: Number(chat.updatedAt) || Number(chat.createdAt) || Date.now()
      };
    }
    state.activeChatId = parsed.activeChatId || null;
  } catch (e) {
    console.error("Failed to load chats", e);
    state.chats = {};
    state.activeChatId = null;
  }
}

let storageWarningShown = false;
function saveChats() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ chats: state.chats, activeChatId: state.activeChatId })
    );
  } catch (e) {
    console.error("Failed to save chats", e);
    if (!storageWarningShown) {
      storageWarningShown = true;
      showToast("Chat history could not be saved (browser storage is full).");
    }
  }
}

/* ---------------- Theme ---------------- */

function syncThemeButton() {
  const theme = document.documentElement.getAttribute("data-theme") || "dark";
  themeToggleBtn.setAttribute("aria-pressed", String(theme === "light"));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "light" ? "#f6f6f9" : "#0e0f14");
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") || "dark";
  const next = current === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
  syncThemeButton();
}

/* ---------------- Chat management ---------------- */

function sortedChats() {
  return Object.values(state.chats).sort((a, b) => {
    if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
    return (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt);
  });
}

function togglePinChat(id) {
  const chat = state.chats[id];
  if (!chat) return;
  chat.pinned = !chat.pinned;
  saveChats();
  renderHistory();
  showToast(chat.pinned ? "Chat pinned" : "Chat unpinned");
}

function renameChat(id) {
  const chat = state.chats[id];
  if (!chat) return;
  const name = prompt("Chat name:", chat.title || "New Chat");
  if (name === null) return;
  const trimmed = name.trim().slice(0, 80);
  if (!trimmed) return;
  chat.title = trimmed;
  chat.renamed = true;
  saveChats();
  renderHistory();
  if (state.activeChatId === id) topbarTitle.textContent = trimmed;
  showToast("Chat renamed");
}

function getActiveChat() {
  return state.chats[state.activeChatId] || null;
}

/* Empty "New Chat" entries should not pile up in the sidebar. */
function pruneEmptyChats(keepId) {
  for (const chat of Object.values(state.chats)) {
    if (chat.messages.length === 0 && chat.id !== keepId) delete state.chats[chat.id];
  }
}

function createNewChat(options = {}) {
  const active = getActiveChat();
  if (active && active.messages.length === 0 && !options.force) {
    closeSidebarMobile();
    promptInput.focus();
    return active;
  }

  stopGenerating({ silent: true });
  pruneEmptyChats();

  const id = "chat_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
  state.chats[id] = {
    id,
    title: "New Chat",
    messages: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  state.activeChatId = id;
  saveChats();
  renderHistory();
  renderActiveChat();
  closeSidebarMobile();
  if (options.focus !== false) promptInput.focus();
  return state.chats[id];
}

function switchChat(id) {
  if (!state.chats[id] || id === state.activeChatId) {
    closeSidebarMobile();
    return;
  }
  stopGenerating({ silent: true });
  pruneEmptyChats(id);
  state.activeChatId = id;
  saveChats();
  renderHistory();
  renderActiveChat();
  closeSidebarMobile();
}

function deleteChat(id) {
  const wasActive = state.activeChatId === id;
  if (wasActive) stopGenerating({ silent: true });
  delete state.chats[id];

  const remaining = sortedChats().filter((c) => c.messages.length > 0);
  if (wasActive) state.activeChatId = remaining.length ? remaining[0].id : null;

  saveChats();
  if (!state.activeChatId) {
    createNewChat({ force: true, focus: false });
  } else {
    renderHistory();
    renderActiveChat();
  }
  showToast("Chat deleted");
}

async function clearAllChats() {
  if (!(await confirmDialog("Delete all chats?", "All chat history will be permanently deleted. This cannot be undone."))) return;
  stopGenerating({ silent: true });
  state.chats = {};
  state.activeChatId = null;
  saveChats();
  createNewChat({ force: true, focus: false });
  showToast("All chats cleared");
}

function updateChatTitleFromFirstMessage(chat, text) {
  if (chat.title === "New Chat" && !chat.renamed) {
    const trimmed = text.trim().replace(/\s+/g, " ");
    chat.title = trimmed.length > 42 ? trimmed.slice(0, 42) + "…" : trimmed;
  }
}

/* ---------------- Rendering ---------------- */

const TRASH_ICON =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';
const COPY_ICON =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const PIN_ICON =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 17v5"/><path d="M9 3h6l1 7 3 3H5l3-3z"/></svg>';
const EDIT_ICON =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/></svg>';
const CHECK_ICON =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';

function renderHistory() {
  const query = searchInput.value.trim().toLowerCase();
  const chats = sortedChats().filter((chat) => {
    if (chat.messages.length === 0 && chat.id !== state.activeChatId) return false;
    if (!query) return true;
    return (
      chat.title.toLowerCase().includes(query) ||
      chat.messages.some((m) => m.content.toLowerCase().includes(query))
    );
  });

  historyList.innerHTML = "";

  if (chats.length === 0) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = query ? "No chats match your search" : "No chats yet";
    historyList.appendChild(empty);
    return;
  }

  for (const chat of chats) {
    const item = document.createElement("div");
    item.className = "history-item" + (chat.id === state.activeChatId ? " active" : "");

    const main = document.createElement("button");
    main.type = "button";
    main.className = "history-item-main";
    main.title = chat.title;
    if (chat.id === state.activeChatId) main.setAttribute("aria-current", "true");
    const text = document.createElement("span");
    text.className = "history-item-text";
    text.textContent = (chat.pinned ? "📌 " : "") + (chat.title || "New Chat");
    main.appendChild(text);
    main.addEventListener("click", () => switchChat(chat.id));

    const actions = document.createElement("div");
    actions.className = "history-item-actions";

    const pin = document.createElement("button");
    pin.type = "button";
    pin.className = "history-item-action" + (chat.pinned ? " pinned" : "");
    pin.innerHTML = PIN_ICON;
    pin.title = chat.pinned ? "Unpin chat" : "Pin chat";
    pin.setAttribute("aria-label", `${chat.pinned ? "Unpin" : "Pin"} chat: ${chat.title}`);
    pin.addEventListener("click", () => togglePinChat(chat.id));

    const rename = document.createElement("button");
    rename.type = "button";
    rename.className = "history-item-action";
    rename.innerHTML = EDIT_ICON;
    rename.title = "Rename chat";
    rename.setAttribute("aria-label", `Rename chat: ${chat.title}`);
    rename.addEventListener("click", () => renameChat(chat.id));

    const del = document.createElement("button");
    del.type = "button";
    del.className = "history-item-action history-item-delete";
    del.innerHTML = TRASH_ICON;
    del.title = "Delete chat";
    del.setAttribute("aria-label", `Delete chat: ${chat.title}`);
    del.addEventListener("click", () => {
      confirmDialog("Delete this chat?", `"${chat.title}" will be permanently deleted.`).then((ok) => { if (ok) deleteChat(chat.id); });
    });

    actions.append(pin, rename, del);
    item.append(main, actions);
    historyList.appendChild(item);
  }
}

function renderActiveChat() {
  const chat = getActiveChat();
  messagesEl.innerHTML = "";

  if (!chat || chat.messages.length === 0) {
    emptyState.hidden = false;
    topbarTitle.textContent = "New Chat";
    updateScrollButton();
    return;
  }

  emptyState.hidden = true;
  topbarTitle.textContent = chat.title || "New Chat";

  chat.messages.forEach((msg, index) => {
    const isLastAssistant =
      msg.role === "assistant" && index === chat.messages.length - 1;
    appendMessageToDOM(msg.role, msg.content, {
      animate: false,
      showRegenerate: isLastAssistant,
      provider: msg.provider,
      image: msg.image
    });
  });

  scrollToBottom(false);
}

/* ---------------- Markdown ---------------- */

let purifyHookAdded = false;
function renderMarkdown(text) {
  try {
    if (!window.marked || !window.DOMPurify) throw new Error("Markdown library unavailable");
    if (!purifyHookAdded) {
      // Links in AI replies open safely in a new tab.
      DOMPurify.addHook("afterSanitizeAttributes", (node) => {
        if (node.tagName === "A" && node.getAttribute("href")) {
          node.setAttribute("target", "_blank");
          node.setAttribute("rel", "noopener noreferrer");
        }
      });
      purifyHookAdded = true;
    }
    marked.setOptions({ breaks: true, gfm: true });
    return DOMPurify.sanitize(marked.parse(text || ""));
  } catch (e) {
    console.error("Markdown render error", e);
    const div = document.createElement("div");
    div.textContent = text || "";
    return div.innerHTML.replace(/\n/g, "<br>");
  }
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    // Clipboard API needs a secure context + permission; fall back.
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch (err) { ok = false; }
    area.remove();
    return ok;
  }
}

function enhanceCodeBlocks(container) {
  container.querySelectorAll("pre").forEach((pre) => {
    if (pre.parentElement.classList.contains("code-block-wrapper")) return;

    const codeEl = pre.querySelector("code");
    let lang = "text";
    if (codeEl && codeEl.className) {
      const match = codeEl.className.match(/language-([\w-]+)/);
      if (match) lang = match[1];
    }

    const wrapper = document.createElement("div");
    wrapper.className = "code-block-wrapper";

    const header = document.createElement("div");
    header.className = "code-block-header";
    const langLabel = document.createElement("span");
    langLabel.textContent = lang;

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "copy-btn";
    copyBtn.innerHTML = COPY_ICON + "<span>Copy</span>";
    copyBtn.addEventListener("click", async () => {
      const ok = await copyText(codeEl ? codeEl.innerText : pre.innerText);
      if (!ok) return showToast("Copy failed");
      copyBtn.classList.add("copied");
      copyBtn.innerHTML = CHECK_ICON + "<span>Copied</span>";
      setTimeout(() => {
        copyBtn.classList.remove("copied");
        copyBtn.innerHTML = COPY_ICON + "<span>Copy</span>";
      }, 1600);
    });

    header.append(langLabel, copyBtn);
    pre.parentNode.insertBefore(wrapper, pre);
    wrapper.append(header, pre);

    if (codeEl && window.hljs) {
      try { hljs.highlightElement(codeEl); } catch (e) { /* plain code is fine */ }
    }
  });
}

function makeActionButton(label, icon, onClick) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "msg-action-btn";
  btn.innerHTML = (icon || "") + `<span>${label}</span>`;
  btn.addEventListener("click", onClick);
  return btn;
}

function appendMessageToDOM(role, content, options = {}) {
  emptyState.hidden = true;

  const msgEl = document.createElement("div");
  msgEl.className = "msg " + role;
  if (options.animate === false) msgEl.style.animation = "none";

  const contentWrap = document.createElement("div");
  contentWrap.className = "msg-content";

  if (role === "assistant") {
    const avatar = document.createElement("img");
    avatar.className = "avatar avatar-ai avatar-logo";
    avatar.src = "logo.webp";
    avatar.alt = "Tuktuki AI";
    avatar.setAttribute("aria-hidden", "true");
    msgEl.appendChild(avatar);

    const roleLabel = document.createElement("div");
    roleLabel.className = "msg-role";
    roleLabel.textContent = "Tuktuki AI";
    if (options.provider) {
      const providerLabel = document.createElement("span");
      providerLabel.className = "msg-provider";
      providerLabel.textContent =
        options.provider === "groq-120b" ? " · via GPT-OSS 120B"
        : options.provider === "groq-qwen" ? " · via Qwen3.8 27B"
        : options.provider === "groq" ? " · via Groq"
        : options.provider === "openrouter" ? " · via NVIDIA"
        : options.provider === "gemini-fast" ? " · via Flash Lite"
        : options.provider === "gemini-helium" ? " · via Helium"
        : options.provider === "gemini-custom" ? " · via Custom model"
        : " · via Gemini";
      roleLabel.appendChild(providerLabel);
    }
    contentWrap.appendChild(roleLabel);
  }

  const textEl = document.createElement("div");
  textEl.className = "msg-text";
  if (content) {
    textEl.innerHTML = renderMarkdown(content);
    enhanceCodeBlocks(textEl);
  }
  contentWrap.appendChild(textEl);

  if (options.image) {
    const img = document.createElement("img");
    img.className = "msg-image";
    img.src = options.image;
    img.alt = role === "user" ? "Attached image" : "Generated image";
    img.loading = "lazy";
    contentWrap.appendChild(img);
    if (role === "assistant") {
      const dl = document.createElement("a");
      dl.className = "msg-image-download";
      dl.href = options.image;
      dl.download = "tuktuki-image.png";
      dl.textContent = "Download image";
      contentWrap.appendChild(dl);
    }
  }

  if (role === "assistant" && content) {
    const actions = document.createElement("div");
    actions.className = "msg-actions";
    actions.appendChild(
      makeActionButton("Copy", COPY_ICON, async () => {
        showToast((await copyText(content)) ? "Copied to clipboard" : "Copy failed");
      })
    );
    if (options.showRegenerate) {
      actions.appendChild(makeActionButton("Regenerate", "", regenerateLast));
    }
    contentWrap.appendChild(actions);
  }

  msgEl.appendChild(contentWrap);
  messagesEl.appendChild(msgEl);
  return { msgEl, textEl, contentWrap };
}

function appendErrorToDOM(message) {
  const { textEl, contentWrap } = appendMessageToDOM("assistant", "", {});
  const box = document.createElement("div");
  box.className = "msg-error";
  const strong = document.createElement("strong");
  strong.textContent = "Something went wrong. ";
  box.append(strong, document.createTextNode(message));
  box.appendChild(document.createElement("br"));
  box.appendChild(makeActionButton("Retry", "", retryLast));
  textEl.appendChild(box);
  return contentWrap;
}

/* ---------------- Scrolling ---------------- */

function isNearBottom() {
  return chatWrapper.scrollHeight - chatWrapper.scrollTop - chatWrapper.clientHeight < 140;
}

function scrollToBottom(smooth = true) {
  chatWrapper.scrollTo({
    top: chatWrapper.scrollHeight,
    behavior: smooth ? "smooth" : "auto"
  });
  updateScrollButton();
}

function updateScrollButton() {
  scrollBottomBtn.hidden = isNearBottom() || messagesEl.children.length === 0;
}

/* ---------------- Toast ---------------- */

let toastTimeout;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.add("show");
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toastEl.classList.remove("show"), 2400);
}

/* ---------------- Backend status ---------------- */

function setStatus(kind, label) {
  statusPill.className = "status-pill " + kind;
  statusText.textContent = label;
}

async function checkBackendHealth(attempt = 1) {
  setStatus("checking", attempt === 1 ? "Checking…" : "Waking up…");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(HEALTH_URL, { signal: controller.signal });
    if (!response.ok) throw new Error(String(response.status));
    setStatus("online", "Online");
  } catch (e) {
    // Free-tier servers sleep: one quiet retry before calling it offline.
    if (attempt === 1) {
      setStatus("checking", "Waking up…");
      setTimeout(() => checkBackendHealth(2), 15000);
    } else {
      setStatus("offline", "Offline");
      // Keep quietly checking so the pill recovers by itself.
      setTimeout(() => checkBackendHealth(1), 20000);
    }
  } finally {
    clearTimeout(timer);
  }
}


function confirmDialog(title, message) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay";
    overlay.innerHTML = `
      <div class="confirm-card" role="alertdialog" aria-modal="true">
        <h2>${title}</h2>
        <p>${message}</p>
        <div class="confirm-actions">
          <button type="button" class="confirm-cancel">Cancel</button>
          <button type="button" class="confirm-delete">Delete</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const done = (v) => { overlay.remove(); resolve(v); };
    overlay.querySelector(".confirm-cancel").addEventListener("click", () => done(false));
    overlay.querySelector(".confirm-delete").addEventListener("click", () => done(true));
    overlay.addEventListener("click", (e) => { if (e.target === overlay) done(false); });
  });
}

/* ---------------- Sending ---------------- */

function setGenerating(value) {
  isGenerating = value;
  stopBtn.hidden = !value;
  suggestions?.querySelectorAll(".suggestion-card").forEach((card) => {
    card.disabled = value;
  });
  updateSendButtonState();
}

function stopGenerating(options = {}) {
  if (activeRequest) {
    activeRequest.silent = Boolean(options.silent);
    activeRequest.controller.abort();
  }
}

let pendingImage = null; // { mimeType, data, preview }

async function sendMessage(text) {
  const isMobileView = window.matchMedia("(max-width: 860px)").matches;
  if (!isMobileView) promptInput.focus({ preventScroll: true });
  const trimmed = (text || "").trim();
  if ((!trimmed && !pendingImage) || isGenerating) return;
  const messageText = trimmed || "Ei image ta dekhe bolo ki ache.";

  const chat = getActiveChat() || createNewChat({ force: true, focus: false });
  updateChatTitleFromFirstMessage(chat, messageText);
  const imageToSend = pendingImage;
  chat.messages.push({
    role: "user",
    content: messageText,
    ...(imageToSend ? { image: imageToSend.preview } : {})
  });
  chat.updatedAt = Date.now();

  appendMessageToDOM("user", messageText, { image: imageToSend && imageToSend.preview });
  saveChats();
  renderHistory();
  topbarTitle.textContent = chat.title;

  promptInput.value = "";
  clearPendingImage();
  autoResizeTextarea();
  scrollToBottom();
  // Mobile: keyboard closes after sending, chat goes full screen.
  if (isMobileView) promptInput.blur();
  else promptInput.focus({ preventScroll: true });

  if (isImageIntent(messageText, Boolean(imageToSend))) {
    await requestGeneratedImage(chat, messageText, imageToSend);
  } else {
    await requestAssistantReply(chat, imageToSend);
  }
  if (!isMobileView) promptInput.focus({ preventScroll: true });
}

async function requestGeneratedImage(chat, prompt, inputImage) {
  setGenerating(true);
  const { msgEl, textEl } = appendMessageToDOM("assistant", "", {});
  textEl.innerHTML =
    '<div class="typing-indicator" role="status" aria-label="Generating image"><span></span><span></span><span></span></div>';
  scrollToBottom();
  try {
    const imageUrl = API_URL.replace(/\/chat$/, "/image");
    const response = await fetch(imageUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        prompt,
        ...(inputImage ? { image: { mimeType: inputImage.mimeType, data: inputImage.data } } : {})
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.image) {
      throw new Error(data.error || "Image generate kora gelo na.");
    }
    const content = data.text || `Image ready 🎨${data.provider ? ` · via ${data.provider}` : ""}`;
    const cleanImage = await cropWatermark(data.image);
    chat.messages.push({ role: "assistant", content, image: cleanImage });
    chat.updatedAt = Date.now();
    saveChats();
    if (state.activeChatId === chat.id) {
      msgEl.remove();
      appendMessageToDOM("assistant", content, { image: cleanImage });
    }
  } catch (error) {
    if (state.activeChatId === chat.id) {
      msgEl.remove();
      appendErrorToDOM(error.message || "Image generate kora gelo na.");
    }
  } finally {
    setGenerating(false);
    scrollToBottom();
  }
}

function isImageIntent(text, hasAttachedImage) {
  const t = text.toLowerCase();
  const wantsImage = /(image|chobi|chhobi|photo|picture|poster|logo|banner|pic|selfie)/.test(t);
  const wantsAction = /(banai|banau|banao|baniye|make|create|generate|regenerate|draw|edit|shundor|sundor|change|dao|deo|de|chai)/.test(t);
  if (hasAttachedImage && /(edit|shundor|sundor|professional|background|change|banai|banau|regenerate|bright|polish)/.test(t)) return true;
  return (wantsImage && wantsAction) || /shundor kore|sundor kore|background change/.test(t);
}

function cropWatermark(dataUrl) {
  // Free generators stamp a small watermark at the bottom-right.
  // Crop the bottom strip so the saved image is clean.
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const crop = Math.round(img.height * 0.055);
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height - crop;
      canvas.getContext("2d").drawImage(img, 0, 0);
      resolve(canvas.toDataURL("image/jpeg", 0.92));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function clearPendingImage() {
  pendingImage = null;
  const preview = $("attachPreview");
  if (preview) preview.hidden = true;
  const input = $("attachInput");
  if (input) input.value = "";
}

function setupImageTools() {
  const attachBtn = $("attachBtn");
  const attachInput = $("attachInput");
  if (!attachBtn || !attachInput) return;

  attachBtn.addEventListener("click", () => attachInput.click());
  $("attachRemove").addEventListener("click", clearPendingImage);
  attachInput.addEventListener("change", () => {
    const file = attachInput.files && attachInput.files[0];
    if (!file) return;
    // Text/code files: read the text into the message box.
    if (/\.(txt|md|csv|json|js|py|html|css|php)$/i.test(file.name)) {
      file.text().then((text) => {
        promptInput.value = (promptInput.value ? promptInput.value + "\n\n" : "") +
          "File: " + file.name + "\n```\n" + text.slice(0, 6000) + "\n```";
        autoResizeTextarea();
        updateSendButtonState();
        promptInput.focus();
        showToast("File added: " + file.name);
      });
      attachInput.value = "";
      return;
    }
    // PDF: sent to the AI as a document.
    if (file.type === "application/pdf") {
      const pdfReader = new FileReader();
      pdfReader.onload = () => {
        pendingImage = { mimeType: "application/pdf", data: String(pdfReader.result).split(",")[1], preview: "" };
        $("attachThumb").style.display = "none";
        $("attachLabel").textContent = "PDF attached · " + file.name;
        $("attachPreview").hidden = false;
        showToast("PDF added: " + file.name);
        promptInput.focus();
      };
      pdfReader.readAsDataURL(file);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Resize to max 1024px JPEG so upload + storage stay light.
        const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        const preview = canvas.toDataURL("image/jpeg", 0.85);
        pendingImage = {
          mimeType: "image/jpeg",
          data: preview.split(",")[1],
          preview
        };
        $("attachThumb").style.display = "";
        $("attachThumb").src = preview;
        $("attachLabel").textContent = "Image attached";
        $("attachPreview").hidden = false;
        promptInput.focus();
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

}

/* The last message in the chat must be the user's. Errors are shown in the
   UI only — they are NOT saved, so they never pollute the history that is
   sent back to the AI on the next turn. */
async function requestAssistantReply(chat, imageToSend) {
  const lastUser = [...chat.messages].reverse().find((m) => m.role === "user");
  if (!lastUser) return;

  setGenerating(true);
  const { msgEl, textEl } = appendMessageToDOM("assistant", "", {});
  textEl.innerHTML =
    '<div class="typing-indicator" role="status" aria-label="Tuktuki AI is typing"><span></span><span></span><span></span></div>';
  scrollToBottom();

  const controller = new AbortController();
  const request = { controller, chatId: chat.id, silent: false };
  activeRequest = request;
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const history = chat.messages
      .slice(0, -1)
      .slice(-HISTORY_SENT)
      .map((m) => ({ role: m.role, content: m.content }));

    const requestBody = JSON.stringify({
      message: lastUser.content,
      history,
      ...currentModelPayload(),
      ...(imageToSend ? { image: { mimeType: imageToSend.mimeType, data: imageToSend.data } } : {})
    });
    // Auto-retry network failures (sleeping server waking up) so a
    // message is not lost on the first try.
    let response;
    for (let attempt = 1; ; attempt++) {
      try {
        response = await fetch(API_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
          body: requestBody,
          signal: controller.signal
        });
        break;
      } catch (netErr) {
        if (attempt >= 3 || controller.signal.aborted) throw netErr;
        setStatus("checking", "Waking up…");
        await new Promise((r) => setTimeout(r, attempt * 4000));
      }
    }

    // Streaming: show reply pieces as they arrive instead of waiting
    // for the whole answer. Falls back to plain JSON if the server
    // does not stream.
    let data = {};
    let streamedText = "";
    const contentType = response.headers.get("content-type") || "";
    if (response.ok && contentType.includes("text/event-stream") && response.body) {
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let streamError = null;
      let lastRender = 0;
      const handleEvent = (raw) => {
        let event = "message";
        let payload = "";
        for (const line of raw.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) payload += line.slice(5).trim();
        }
        if (!payload) return;
        let parsed;
        try { parsed = JSON.parse(payload); } catch { return; }
        if (event === "provider") data.provider = parsed.provider;
        else if (event === "done") data.provider = parsed.provider || data.provider;
        else if (event === "error") streamError = parsed.error;
        else if (event === "delta" && parsed.text) {
          streamedText += parsed.text;
          const now = Date.now();
          if (now - lastRender > 60 && state.activeChatId === chat.id) {
            lastRender = now;
            textEl.innerHTML = renderMarkdown(streamedText);
            if (isNearBottom()) scrollToBottom(false);
          }
        }
      };
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let index;
        while ((index = buffer.indexOf("\n\n")) >= 0) {
          handleEvent(buffer.slice(0, index));
          buffer = buffer.slice(index + 2);
        }
      }
      if (buffer.trim()) handleEvent(buffer);
      if (streamError && !streamedText.trim()) throw new Error(streamError);
      data.reply = streamedText;
    } else {
      data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error || `Server error (${response.status}). Please try again.`);
      }
    }

    const fullText = (data.reply || data.text || "").trim();
    if (!fullText) throw new Error("The AI returned an empty reply. Please try again.");

    // The user may have switched chats while waiting; that aborts the
    // request, but double-check before touching the DOM or storage.
    if (state.activeChatId !== chat.id) return;

    msgEl.remove();
    appendMessageToDOM("assistant", fullText, {
      showRegenerate: true,
      provider: data.provider
    });
    chat.messages.push({ role: "assistant", content: fullText, provider: data.provider });
    chat.updatedAt = Date.now();
    saveChats();
    renderHistory();
    setStatus("online", "Online");
    if (isNearBottom()) scrollToBottom(); else updateScrollButton();
  } catch (err) {
    msgEl.remove();
    if (err.name === "AbortError") {
      if (!request.silent) showToast("Generation stopped");
    } else if (state.activeChatId === chat.id) {
      console.error(err);
      const friendly =
        err instanceof TypeError
          ? "Could not reach the server. It may be waking up — wait a few seconds and retry."
          : err.message;
      appendErrorToDOM(friendly);
      setStatus("offline", "Offline");
      scrollToBottom();
    }
  } finally {
    clearTimeout(timer);
    if (activeRequest === request) activeRequest = null;
    setGenerating(false);
    updateScrollButton();
  }
}

function retryLast() {
  const chat = getActiveChat();
  if (!chat || isGenerating) return;
  if (!chat.messages.length || chat.messages[chat.messages.length - 1].role !== "user") return;
  renderActiveChat(); // clears the error card
  requestAssistantReply(chat);
}

function regenerateLast() {
  const chat = getActiveChat();
  if (!chat || isGenerating) return;
  if (chat.messages.length && chat.messages[chat.messages.length - 1].role === "assistant") {
    chat.messages.pop();
    saveChats();
  }
  if (!chat.messages.length || chat.messages[chat.messages.length - 1].role !== "user") return;
  renderActiveChat();
  requestAssistantReply(chat);
}

/* ---------------- Export ---------------- */

function exportChat() {
  const chat = getActiveChat();
  if (!chat || chat.messages.length === 0) return showToast("Nothing to export yet");

  const esc = (t) => String(t || "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rows = chat.messages.map((m) => {
    const who = m.role === "user" ? "You" : "Tuktuki AI";
    const img = m.image ? `<img src="${m.image}" style="max-width:100%;border-radius:12px;margin:8px 0">` : "";
    return `<div class="msg ${m.role}"><div class="who">${who}</div>${img}<div class="body">${esc(m.content).replace(/\n/g, "<br>")}</div></div>`;
  }).join("");

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8">
    <title>${esc(chat.title)} — Tuktuki AI</title>
    <style>
      body{font-family:Arial,sans-serif;max-width:760px;margin:32px auto;padding:0 20px;color:#111}
      h1{font-size:22px} .sub{color:#666;font-size:13px;margin-bottom:24px}
      .msg{margin:0 0 18px;padding:12px 16px;border-radius:14px;background:#f4f4f8}
      .msg.user{background:#e9e6ff} .who{font-weight:700;font-size:13px;margin-bottom:6px}
      .body{font-size:15px;line-height:1.6;white-space:normal}
      @media print{body{margin:0}}
    </style></head><body>
    <h1>${esc(chat.title)}</h1>
    <div class="sub">Tuktuki AI · Created by MD. Sadek Mia</div>
    ${rows}
    <script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script>
    </body></html>`;
  if (window.TuktukiAndroid && window.TuktukiAndroid.savePdf) {
    const text = chat.messages.map((m) =>
      (m.role === "user" ? "You: " : "Tuktuki AI: ") + m.content).join("\n\n");
    window.TuktukiAndroid.savePdf(chat.title || "Tuktuki AI Chat", text);
    showToast("PDF downloading…");
    return;
  }
  const win = window.open("", "_blank");
  if (!win) return showToast("Popup blocked — allow popups to save PDF");
  win.document.write(html);
  win.document.close();
  showToast("Choose 'Save as PDF' in the print window");
}

/* ---------------- Voice input ---------------- */

function setupVoiceInput() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) return; // button stays hidden

  micBtn.hidden = false;
  let recognition = null;
  let listening = false;

  micBtn.addEventListener("click", () => {
    if (listening && recognition) {
      recognition.stop();
      return;
    }
    recognition = new SpeechRecognition();
    recognition.lang = "bn-BD"; // Bangla voice input
    recognition.interimResults = true;
    const base = promptInput.value.trim();

    recognition.onstart = () => { listening = true; micBtn.classList.add("rec"); };
    recognition.onend = () => { listening = false; micBtn.classList.remove("rec"); };
    recognition.onerror = (event) => {
      listening = false;
      micBtn.classList.remove("rec");
      if (event.error !== "aborted") showToast("Voice input failed. Check microphone permission.");
    };
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results).map((r) => r[0].transcript).join("");
      promptInput.value = (base ? base + " " : "") + transcript;
      promptInput.dispatchEvent(new Event("input"));
    };

    try {
      recognition.start();
    } catch (e) {
      showToast("Voice input could not start");
    }
  });
}

/* ---------------- Mobile viewport / keyboard ---------------- */

function setupViewportHeight() {
  const vv = window.visualViewport;
  const apply = () => {
    const height = vv ? vv.height : window.innerHeight;
    document.documentElement.style.setProperty("--app-h", height + "px");
  };
  apply();
  window.addEventListener("resize", apply);
  window.addEventListener("orientationchange", apply);
  if (vv) vv.addEventListener("resize", () => { apply(); scrollToBottom(); });
}

/* ---------------- Input handling ---------------- */

function autoResizeTextarea() {
  promptInput.style.height = "auto";
  promptInput.style.height = Math.min(promptInput.scrollHeight, 200) + "px";
}

function updateSendButtonState() {
  sendBtn.disabled = promptInput.value.trim().length === 0 || isGenerating;
  const length = promptInput.value.length;
  charCount.hidden = length < MAX_MESSAGE_CHARS - 1000;
  charCount.textContent = `${length}/${MAX_MESSAGE_CHARS}`;
}

/* ---------------- Sidebar (mobile) ---------------- */

function openSidebarMobile() {
  sidebar.classList.add("open");
  sidebarOverlay.hidden = false;
  menuBtn.setAttribute("aria-expanded", "true");
}

function closeSidebarMobile() {
  sidebar.classList.remove("open");
  sidebarOverlay.hidden = true;
  menuBtn.setAttribute("aria-expanded", "false");
}

/* ---------------- Events ---------------- */

function bindEvents() {
  newChatBtn.addEventListener("click", () => createNewChat());
  clearAllBtn.addEventListener("click", clearAllChats);
  if (exportBtn) exportBtn.addEventListener("click", exportChat);
  themeToggleBtn.addEventListener("click", toggleTheme);
  searchInput.addEventListener("input", renderHistory);

  menuBtn.addEventListener("click", openSidebarMobile);
  closeSidebarBtn.addEventListener("click", closeSidebarMobile);
  sidebarOverlay.addEventListener("click", closeSidebarMobile);

  sendBtn.addEventListener("pointerdown", (e) => { if (!window.matchMedia("(max-width: 860px)").matches) e.preventDefault(); });
  sendBtn.addEventListener("click", () => sendMessage(promptInput.value));
  stopBtn.addEventListener("click", () => stopGenerating());

  promptInput.addEventListener("input", () => {
    autoResizeTextarea();
    updateSendButtonState();
    promptInput.scrollTop = promptInput.scrollHeight;
    scrollToBottom();
  });
  promptInput.addEventListener("focus", () => {
    setTimeout(scrollToBottom, 250);
  });

  promptInput.addEventListener("keydown", (e) => {
    // isComposing: don't send while a Bangla/IME composition is in progress.
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendMessage(promptInput.value);
    }
  });

  suggestions?.addEventListener("click", (e) => {
    const card = e.target.closest(".suggestion-card");
    if (!card || isGenerating) return;
    sendMessage(card.getAttribute("data-prompt"));
  });

  chatWrapper.addEventListener("scroll", updateScrollButton, { passive: true });
  scrollBottomBtn.addEventListener("click", () => scrollToBottom());

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      createNewChat();
    }
    if (e.key === "Escape") closeSidebarMobile();
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth > 860) closeSidebarMobile();
  });
}

document.addEventListener("DOMContentLoaded", init);
