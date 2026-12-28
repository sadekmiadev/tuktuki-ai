/* ==========================================================================
   Tuktuki AI — Backend Server (Express + Google Gemini API)
   ========================================================================== */

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { buildSystemPrompt } = require("./knowledge");

const app = express();
app.disable("x-powered-by");
// Render sits behind a proxy; this makes req.ip usable for rate limiting.
app.set("trust proxy", 1);

const PORT = Number(process.env.PORT) || 5000;
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || "").trim();
// gemini-1.5-flash was shut down by Google. Change via GEMINI_MODEL env if needed.
const GEMINI_MODEL = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
// Thinking models are slow at their default thinking level.
// "minimal" keeps chat replies fast. Set GEMINI_THINKING_LEVEL to low/medium/
// high for deeper answers, or "off" to use the model default. Some models
// (Hydrogen, 3.8 Flash) reject "minimal", so it is only auto-applied to
// models known to support it; an explicit env value always wins.
const GEMINI_THINKING_LEVEL = (process.env.GEMINI_THINKING_LEVEL || "").trim().toLowerCase();
function thinkingLevelForModel(model = GEMINI_MODEL, effort) {
  // Gemma models reject thinkingConfig entirely.
  if (model.includes("gemma") || model.includes("hydrogen")) return null;
  // User effort picker wins: fast = minimal thinking, medium = low,
  // complex = high. Models that reject "minimal" get "low" instead.
  if (effort) {
    const supportsMinimal = ["gemini-helium", "flash-lite", "gemini-3.6-flash", "gemini-3.5-flash"];
    if (effort === "fast") return supportsMinimal.some((n) => model.includes(n)) ? "minimal" : "low";
    if (effort === "medium") return "low";
    if (effort === "complex") return "high";
  }
  if (GEMINI_THINKING_LEVEL) {
    return GEMINI_THINKING_LEVEL === "off" ? null : GEMINI_THINKING_LEVEL;
  }
  const supportsMinimal = ["gemini-helium", "flash-lite", "gemini-3.6-flash", "gemini-3.5-flash"];
  return supportsMinimal.some((name) => model.includes(name)) ? "minimal" : null;
}

// Multi-model routing: fast model for everyday chat, smart model for
// hard/coding questions (NVIDIA Nemotron), each backing up the other. The user can
// also pick a mode in the UI: auto / fast / smart / nvidia.
const FAST_MODEL = (process.env.FAST_MODEL || "gemini-3.5-flash-lite").trim();
const MODEL_MODES = new Set(["auto", "fast", "smart", "nvidia", "helium"]);
const HELIUM_MODEL = (process.env.HELIUM_MODEL || "gemini-helium").trim();
const IMAGE_MODEL = (process.env.IMAGE_MODEL || "gemini-2.5-flash-image").trim();
// Optional free image fallback: Cloudflare Workers AI (FLUX.1 schnell,
// ~170 free images/day). Set both env vars to enable.
const CF_ACCOUNT_ID = (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
const CF_API_TOKEN = (process.env.CLOUDFLARE_API_TOKEN || "").trim();

function chooseModelMode(requestedMode, message) {
  if (requestedMode && requestedMode !== "auto") return requestedMode;
  const text = String(message || "");
  const hardPattern = /```|\b(code|coding|debug|error|bug|function|program|script|algorithm|math|calculate|solve|explain in detail|step by step|essay|analysis)\b/i;
  if (text.length > 280 || hardPattern.test(text)) return "smart";
  return "fast";
}
// Optional fallback: if Gemini fails (e.g. model busy), answer via
// OpenRouter instead. Leave OPENROUTER_API_KEY empty to disable.
const OPENROUTER_API_KEY = (process.env.OPENROUTER_API_KEY || "").trim();
const OPENROUTER_MODEL = (
  process.env.OPENROUTER_MODEL || "nvidia/nemotron-3.5-super-vl:free"
).trim();
// Optional fast fallback via Groq (OpenAI-compatible API). Each free
// chat model has its own daily limit, so the chain tries them in turn
// before OpenRouter. Leave GROQ_API_KEY empty to disable.
const GROQ_API_KEY = (process.env.GROQ_API_KEY || "").trim();
const GROQ_MODELS = (process.env.GROQ_MODELS ||
  "openai/gpt-oss-120b,qwen/qwen3.8-27b")
  .split(",").map((m) => m.trim()).filter(Boolean);
const groqSteps = () => GROQ_MODELS.map((model) => ({
  provider: "groq", model,
  label: model.includes("qwen") ? "groq-qwen" : "groq-120b"
}));
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGIN || "*")
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

const LIMITS = {
  messageChars: 8000,
  historyItems: 20,
  historyItemChars: 8000,
  historyTotalChars: 40000,
  geminiTimeoutMs: 60000,
  rateWindowMs: 60 * 1000,
  rateMaxRequests: 20
};

if (!GEMINI_API_KEY) {
  console.warn(
    "\nWARNING: GEMINI_API_KEY is not set.\n" +
      "   Create backend/.env (copy backend/.env.example) and add your key.\n"
  );
}
if (ALLOWED_ORIGINS.includes("*") && process.env.NODE_ENV === "production") {
  console.warn(
    "WARNING: ALLOWED_ORIGIN is '*'. In production set it to your frontend origin, " +
      "e.g. https://sadekmiadev.github.io"
  );
}

/* ---------------- Middleware ---------------- */

app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store"
  });
  next();
});

app.use(
  cors({
    origin(origin, callback) {
      // Non-browser clients (curl, health checks) send no Origin header.
      if (!origin || ALLOWED_ORIGINS.includes("*") || ALLOWED_ORIGINS.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error("Origin not allowed by CORS"));
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
    maxAge: 86400
  })
);

// A chat payload never needs to be anywhere near 2 MB.
app.use(express.json({ limit: "6mb" })); // room for one uploaded image

/* ---------------- Rate limiting (per IP, in memory) ----------------
   Good enough for a single-instance deployment. If you scale to several
   instances, move this to Redis or your platform's rate limiter. */

const rateBuckets = new Map();

function rateLimit(req, res, next) {
  const now = Date.now();
  const key = req.ip || req.socket.remoteAddress || "unknown";
  let bucket = rateBuckets.get(key);

  if (!bucket || now - bucket.windowStart >= LIMITS.rateWindowMs) {
    bucket = { windowStart: now, count: 0 };
    rateBuckets.set(key, bucket);
  }
  bucket.count += 1;

  // Opportunistic cleanup so the map cannot grow forever.
  if (rateBuckets.size > 5000) {
    for (const [ip, value] of rateBuckets) {
      if (now - value.windowStart >= LIMITS.rateWindowMs) rateBuckets.delete(ip);
    }
  }

  if (bucket.count > LIMITS.rateMaxRequests) {
    const retryAfter = Math.ceil((LIMITS.rateWindowMs - (now - bucket.windowStart)) / 1000);
    res.set("Retry-After", String(retryAfter));
    return res.status(429).json({
      error: "Too many messages. Please wait a moment and try again."
    });
  }
  return next();
}

/* ---------------- Validation & Gemini payload ---------------- */

function validateChatPayload(body) {
  const { message, history, model, effort, customModel, image } = body || {};

  if (typeof message !== "string" || !message.trim()) {
    return { error: "A valid 'message' field is required." };
  }
  if (message.length > LIMITS.messageChars) {
    return { error: `Message is too long. Maximum ${LIMITS.messageChars} characters.` };
  }
  if (history !== undefined && !Array.isArray(history)) {
    return { error: "'history' must be an array." };
  }

  const cleanHistory = [];
  let totalChars = 0;

  for (const item of (history || []).slice(-LIMITS.historyItems)) {
    if (!item || typeof item.content !== "string") continue;
    if (item.role !== "user" && item.role !== "assistant") continue;

    const content = item.content.trim().slice(0, LIMITS.historyItemChars);
    if (!content) continue;

    totalChars += content.length;
    if (totalChars > LIMITS.historyTotalChars) break;
    cleanHistory.push({ role: item.role, content });
  }

  const cleanModel = MODEL_MODES.has(model) ? model : "auto";
  const cleanEffort = ["fast", "medium", "complex"].includes(effort) ? effort : "fast";
  // User-added models from the UI: provider + model ID only, strictly
  // validated so nothing else can be injected through this field.
  let cleanCustom = null;
  if (
    customModel &&
    (customModel.provider === "gemini" || customModel.provider === "openrouter" || customModel.provider === "groq") &&
    typeof customModel.modelId === "string" &&
    /^[A-Za-z0-9._\/:\-]{3,120}$/.test(customModel.modelId.trim())
  ) {
    cleanCustom = { provider: customModel.provider, modelId: customModel.modelId.trim() };
  }
  let cleanImage = null;
  if (
    image &&
    ["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(image.mimeType) &&
    typeof image.data === "string" &&
    image.data.length > 100 &&
    image.data.length <= 4_500_000 &&
    /^[A-Za-z0-9+/=\s]+$/.test(image.data)
  ) {
    cleanImage = { mimeType: image.mimeType, data: image.data.replace(/\s/g, "") };
  }
  return {
    image: cleanImage,
    message: message.trim(),
    history: cleanHistory,
    model: cleanModel,
    effort: cleanEffort,
    customModel: cleanCustom
  };
}

function buildGeminiContents(message, history, image) {
  const contents = [];

  const push = (role, text) => {
    const last = contents[contents.length - 1];
    // Gemini expects alternating user/model turns: merge consecutive
    // messages from the same side instead of sending an invalid sequence.
    if (last && last.role === role) {
      last.parts[0].text += `\n\n${text}`;
    } else {
      contents.push({ role, parts: [{ text }] });
    }
  };

  for (const item of history || []) {
    // A conversation must start with a user turn.
    if (contents.length === 0 && item.role === "assistant") continue;
    push(item.role === "assistant" ? "model" : "user", item.content);
  }
  push("user", message);
  if (image) {
    contents[contents.length - 1].parts.push({
      inlineData: { mimeType: image.mimeType, data: image.data }
    });
  }

  return contents;
}

class UpstreamError extends Error {
  constructor(status, publicMessage, upstreamStatus) {
    super(publicMessage);
    this.status = status;
    this.publicMessage = publicMessage;
    this.upstreamStatus = upstreamStatus;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Google returns 429/503 when the model is overloaded ("high demand").
// Those spikes are usually temporary, so retry a few times with backoff
// before showing the user an error.
// 429 (quota exhausted) is not retried: retrying only delays the
// OpenRouter fallback by seconds. Busy 5xx spikes get quick retries.
const RETRYABLE_UPSTREAM = new Set([500, 502, 503, 504]);
const GEMINI_MAX_ATTEMPTS = 3;

async function callGeminiOnce(contents, fetchImpl, model = GEMINI_MODEL, effort) {
  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    `${encodeURIComponent(model)}:generateContent`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIMITS.geminiTimeoutMs);

  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY
      },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
        contents,
        generationConfig: {
          // Lower than before: this bot answers factual questions about a
          // real company/person, so accuracy matters more than variety.
          temperature: 0.7,
          topP: 0.95,
          maxOutputTokens: 1024,
          ...(thinkingLevelForModel(model, effort)
            ? { thinkingConfig: { thinkingLevel: thinkingLevelForModel(model, effort) } }
            : {})
        }
        // No safetySettings override: Google's default thresholds apply.
      })
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new UpstreamError(504, "The AI service took too long to respond. Please try again.");
    }
    throw new UpstreamError(502, "Could not reach the AI service. Please try again.");
  } finally {
    clearTimeout(timer);
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    // Log the real reason server-side; never leak provider details
    // (model names, quota, key problems) to the browser.
    console.error(
      "Gemini API error:",
      response.status,
      data && data.error ? data.error.message : "(no error body)"
    );
    if (response.status === 429 || response.status === 503) {
      throw new UpstreamError(
        503,
        "The AI model is busy right now (high demand). Please wait a few seconds and try again.",
        response.status
      );
    }
    throw new UpstreamError(
      502,
      "The AI service could not answer right now. Please try again.",
      response.status
    );
  }

  const candidate = data && data.candidates && data.candidates[0];

  if (!candidate) {
    const blockReason = data && data.promptFeedback && data.promptFeedback.blockReason;
    console.error("Gemini returned no candidate. Block reason:", blockReason || "unknown");
    throw new UpstreamError(422, "I can't answer that one. Please rephrase your message and try again.");
  }

  const parts = candidate.content && candidate.content.parts;
  let text = Array.isArray(parts) ? parts.map((part) => part.text || "").join("") : "";

  if (!text.trim()) {
    throw new UpstreamError(422, "I couldn't generate a response for that. Please try rephrasing.");
  }

  if (candidate.finishReason === "MAX_TOKENS") {
    text += "\n\n_(Reply was cut off because it reached the length limit. Ask me to continue.)_";
  }

  return text;
}

async function callGeminiAPI(contents, options = {}) {
  const fetchImpl = options.fetchImpl || fetch;
  const model = options.model || GEMINI_MODEL;
  const sleepImpl = options.sleepImpl || sleep;
  let lastError;

  for (let attempt = 1; attempt <= GEMINI_MAX_ATTEMPTS; attempt += 1) {
    try {
      return await callGeminiOnce(contents, fetchImpl, model, options.effort);
    } catch (error) {
      lastError = error;
      const retryable =
        error instanceof UpstreamError && RETRYABLE_UPSTREAM.has(error.upstreamStatus);
      if (!retryable || attempt === GEMINI_MAX_ATTEMPTS) throw error;

      const delayMs = attempt * 1000; // 1s, then 2s
      console.warn(
        `Gemini busy (attempt ${attempt}/${GEMINI_MAX_ATTEMPTS}), retrying in ${delayMs / 1000}s...`
      );
      await sleepImpl(delayMs);
    }
  }

  throw lastError;
}


async function callOpenRouterAPI(contents, options = {}) {
  const isGroq = options.provider === "groq";
  const providerName = isGroq ? "Groq" : "OpenRouter";
  const endpoint = isGroq
    ? "https://api.groq.com/openai/v1/chat/completions"
    : "https://openrouter.ai/api/v1/chat/completions";
  const apiKey = isGroq ? GROQ_API_KEY : OPENROUTER_API_KEY;
  const openRouterModel = options.model || OPENROUTER_MODEL;
  const fetchImpl = options.fetchImpl || fetch;
  const messages = [
    { role: "system", content: buildSystemPrompt() },
    ...contents.map((item) => {
      const text = item.parts.map((part) => part.text || "").join("");
      const img = item.parts.find((part) => part.inlineData);
      return {
        role: item.role === "model" ? "assistant" : "user",
        content: img
          ? [
              { type: "text", text },
              { type: "image_url", image_url: { url: `data:${img.inlineData.mimeType};base64,${img.inlineData.data}` } }
            ]
          : text
      };
    })
  ];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIMITS.geminiTimeoutMs);

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...(isGroq ? {} : { "X-Title": "Tuktuki AI" })
      },
      signal: controller.signal,
      body: JSON.stringify({ model: openRouterModel, messages, temperature: 0.7 })
    });
  } catch (error) {
    if (error.name === "AbortError") {
      throw new UpstreamError(504, "The AI service took too long to respond. Please try again.");
    }
    throw new UpstreamError(502, "Could not reach the AI service. Please try again.");
  } finally {
    clearTimeout(timer);
  }

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    console.error(
      `${providerName} API error:`,
      response.status,
      data && data.error ? data.error.message : "(no error body)"
    );
    throw new UpstreamError(
      502,
      "The AI service could not answer right now. Please try again.",
      response.status
    );
  }

  const rawText =
    data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : "";
  const text = Array.isArray(rawText)
    ? rawText.map((part) => part.text || "").join("")
    : rawText;

  if (!text || !text.trim()) {
    throw new UpstreamError(422, "I couldn't generate a response for that. Please try rephrasing.");
  }

  return text;
}


function buildModelChain(mode, customModel) {
  // Manual selection: only the chosen model answers (tried twice for
  // busy moments). No silent fallback to another model.
  if (customModel) {
    const label = customModel.provider === "groq"
      ? (customModel.modelId.includes("qwen") ? "groq-qwen" : "groq-120b")
      : customModel.provider === "openrouter" ? "openrouter" : "gemini-custom";
    const step = { provider: customModel.provider, model: customModel.modelId, label };
    return [step, step, step];
  }
  if (mode === "nvidia") {
    const step = { provider: "openrouter", model: OPENROUTER_MODEL, label: "openrouter" };
    return [step, step, step];
  }
  if (mode === "helium") {
    const step = { provider: "gemini", model: HELIUM_MODEL, label: "gemini-helium" };
    return [step, step, step];
  }
  if (mode === "fast") {
    const step = { provider: "gemini", model: FAST_MODEL, label: "gemini-fast" };
    return [step, step, step];
  }
  if (mode === "smart") {
    // Auto hard questions: every top model in turn until one answers.
    return [{ provider: "gemini", model: HELIUM_MODEL, label: "gemini-helium" },
            ...groqSteps(),
            { provider: "openrouter", model: OPENROUTER_MODEL, label: "openrouter" },
            { provider: "openrouter", model: "z-ai/glm-5.3:free", label: "openrouter" },
            { provider: "gemini", model: FAST_MODEL, label: "gemini-fast" }];
  }
  // Auto everyday chat: Gemini first, then fast Groq models (each with
  // its own free daily limit), then the free OpenRouter models.
  return [{ provider: "gemini", model: FAST_MODEL, label: "gemini-fast" },
          ...groqSteps(),
          { provider: "openrouter", model: OPENROUTER_MODEL, label: "openrouter" },
          { provider: "openrouter", model: "z-ai/glm-5.3:free", label: "openrouter" }];
}


const LIMIT_MESSAGE =
  "This model has reached its free usage limit. Please select another model, or try again tomorrow.";
const FILE_MESSAGE =
  "This model could not read the attached file. Please select Auto mode, or choose Flash Lite, and try again.";
function chainError(lastError, mode, customModel, hasFile = false) {
  const manual = Boolean(customModel) || !["auto", "smart"].includes(mode);
  if (manual && hasFile) return new UpstreamError(400, FILE_MESSAGE);
  if (manual) return new UpstreamError(429, LIMIT_MESSAGE);
  return lastError || new UpstreamError(502, "The AI service could not answer right now. Please try again.");
}

async function getAIReply(contents, mode = "fast", effort = "fast", customModel = null, hasFile = false) {
  const chain = buildModelChain(mode, customModel);
  let lastError;
  for (const step of chain) {
    if (step.provider === "openrouter" && !OPENROUTER_API_KEY) continue;
    if (step.provider === "groq" && !GROQ_API_KEY) continue;
    // gpt-oss models are text-only; Qwen on Groq accepts images.
    if (step.provider === "groq" && !step.model.includes("qwen") &&
        contents.some((item) => item.parts.some((part) => part.inlineData))) continue;
    try {
      if (step.provider === "openrouter" || step.provider === "groq") {
        return { reply: await callOpenRouterAPI(contents, { model: step.model, provider: step.provider }), provider: step.label };
      }
      return {
        reply: await callGeminiAPI(contents, { model: step.model, effort }),
        provider: step.label
      };
    } catch (error) {
      lastError = error;
      console.warn(`Model step ${step.label} failed, trying next:`, error.publicMessage || error.message);
    }
  }
  throw chainError(lastError, mode, customModel, hasFile);
}

/* ---------------- Streaming (fast first token) ----------------
   The browser asks for text/event-stream and receives reply pieces as
   they are generated, instead of waiting for the full answer. */

async function* readSseDeltas(body, extract) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let index;
    while ((index = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      let parsed;
      try { parsed = JSON.parse(payload); } catch { continue; }
      const text = extract(parsed);
      if (text) yield text;
    }
  }
}

async function streamGemini(contents, onDelta, model = GEMINI_MODEL, effort) {
  const url =
    "https://generativelanguage.googleapis.com/v1beta/models/" +
    `${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIMITS.geminiTimeoutMs);
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
      signal: controller.signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemPrompt() }] },
        contents,
        generationConfig: {
          temperature: 0.7,
          topP: 0.95,
          maxOutputTokens: 1024,
          ...(thinkingLevelForModel(model, effort)
            ? { thinkingConfig: { thinkingLevel: thinkingLevelForModel(model, effort) } }
            : {})
        }
      })
    });
  } catch (error) {
    clearTimeout(timer);
    throw new UpstreamError(502, "Could not reach the AI service. Please try again.");
  }
  if (!response.ok || !response.body) {
    clearTimeout(timer);
    const data = await response.json().catch(() => null);
    console.error("Gemini stream error:", response.status,
      data && data.error ? data.error.message : "(no error body)");
    if (response.status === 429 || response.status === 503) {
      throw new UpstreamError(503,
        "The AI model is busy right now (high demand). Please wait a few seconds and try again.",
        response.status);
    }
    throw new UpstreamError(502,
      "The AI service could not answer right now. Please try again.", response.status);
  }
  let full = "";
  try {
    for await (const text of readSseDeltas(response.body, (data) => {
      const candidate = data && data.candidates && data.candidates[0];
      const parts = candidate && candidate.content && candidate.content.parts;
      return Array.isArray(parts) ? parts.map((part) => part.text || "").join("") : "";
    })) {
      full += text;
      onDelta(text);
    }
  } finally {
    clearTimeout(timer);
  }
  if (!full.trim()) {
    throw new UpstreamError(422, "I couldn't generate a response for that. Please try rephrasing.");
  }
  return full;
}

async function streamOpenRouter(contents, onDelta, model = OPENROUTER_MODEL, provider = "openrouter") {
  const isGroq = provider === "groq";
  const messages = [
    { role: "system", content: buildSystemPrompt() },
    ...contents.map((item) => {
      const text = item.parts.map((part) => part.text || "").join("");
      const img = item.parts.find((part) => part.inlineData);
      return {
        role: item.role === "model" ? "assistant" : "user",
        content: img
          ? [
              { type: "text", text },
              { type: "image_url", image_url: { url: `data:${img.inlineData.mimeType};base64,${img.inlineData.data}` } }
            ]
          : text
      };
    })
  ];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIMITS.geminiTimeoutMs);
  let response;
  try {
    response = await fetch(isGroq
      ? "https://api.groq.com/openai/v1/chat/completions"
      : "https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${isGroq ? GROQ_API_KEY : OPENROUTER_API_KEY}`,
        ...(isGroq ? {} : { "X-Title": "Tuktuki AI" })
      },
      signal: controller.signal,
      body: JSON.stringify({ model, messages, temperature: 0.7, stream: true })
    });
  } catch (error) {
    clearTimeout(timer);
    throw new UpstreamError(502, "Could not reach the AI service. Please try again.");
  }
  if (!response.ok || !response.body) {
    clearTimeout(timer);
    console.error(`${isGroq ? "Groq" : "OpenRouter"} stream error:`, response.status);
    throw new UpstreamError(502,
      "The AI service could not answer right now. Please try again.", response.status);
  }
  let full = "";
  try {
    for await (const text of readSseDeltas(response.body, (data) => {
      const choice = data && data.choices && data.choices[0];
      return (choice && choice.delta && choice.delta.content) || "";
    })) {
      full += text;
      onDelta(text);
    }
  } finally {
    clearTimeout(timer);
  }
  if (!full.trim()) {
    throw new UpstreamError(422, "I couldn't generate a response for that. Please try rephrasing.");
  }
  return full;
}

// Streams via the routed model chain. If a step fails before any text
// arrives, the next model in the chain takes over automatically.
async function streamAIReply(contents, send, mode = "fast", effort = "fast", customModel = null, hasFile = false) {
  let sentAny = false;
  const onDelta = (provider) => (text) => {
    if (!sentAny) {
      sentAny = true;
      send("provider", { provider });
    }
    send("delta", { text });
  };
  const chain = buildModelChain(mode, customModel);
  let lastError;
  for (const step of chain) {
    if (step.provider === "openrouter" && !OPENROUTER_API_KEY) continue;
    if (step.provider === "groq" && !GROQ_API_KEY) continue;
    if (step.provider === "groq" && !step.model.includes("qwen") &&
        contents.some((item) => item.parts.some((part) => part.inlineData))) continue;
    try {
      if (step.provider === "openrouter" || step.provider === "groq") {
        const reply = await streamOpenRouter(contents, onDelta(step.label), step.model, step.provider);
        return { reply, provider: step.label };
      }
      const reply = await streamGemini(contents, onDelta(step.label), step.model, effort);
      return { reply, provider: step.label };
    } catch (error) {
      if (sentAny) throw error;
      lastError = error;
      console.warn(`Stream step ${step.label} failed, trying next:`, error.publicMessage || error.message);
    }
  }
  throw chainError(lastError, mode, customModel, hasFile);
}

/* ---------------- Routes ---------------- */

app.get("/", (req, res) => {
  res.json({
    status: "ok",
    message: "Tuktuki AI backend is running.",
    endpoints: ["POST /chat", "POST /image", "GET /health"]
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "healthy", configured: Boolean(GEMINI_API_KEY) });
});

app.post("/chat", rateLimit, async (req, res) => {
  const validated = validateChatPayload(req.body);
  if (validated.error) {
    return res.status(400).json({ error: validated.error });
  }

  if (!GEMINI_API_KEY) {
    console.error("Chat request rejected: GEMINI_API_KEY is not configured.");
    return res.status(503).json({
      error: "The AI service is not configured yet. Please try again later."
    });
  }

  const contents = buildGeminiContents(validated.message, validated.history, validated.image);
  const wantsStream = String(req.headers.accept || "").includes("text/event-stream");

  if (wantsStream) {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });
    const send = (event, data) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };
    try {
      const mode = chooseModelMode(validated.model, validated.message);
      const { provider } = await streamAIReply(contents, send, mode, validated.effort, validated.customModel, Boolean(validated.image));
      send("done", { provider });
    } catch (error) {
      const message = error instanceof UpstreamError
        ? error.publicMessage
        : "An unexpected error occurred. Please try again.";
      if (!(error instanceof UpstreamError)) console.error("Unexpected stream error:", error);
      send("error", { error: message });
    }
    return res.end();
  }

  try {
    const mode = chooseModelMode(validated.model, validated.message);
    const { reply, provider } = await getAIReply(contents, mode, validated.effort, validated.customModel, Boolean(validated.image));
    return res.json({ reply, provider });
  } catch (error) {
    if (error instanceof UpstreamError) {
      return res.status(error.status).json({ error: error.publicMessage });
    }
    console.error("Unexpected error in /chat:", error);
    return res.status(500).json({ error: "An unexpected error occurred. Please try again." });
  }
});


/* ---------------- Image generation ---------------- */

async function generateWithGemini(prompt, inputImage) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${IMAGE_MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
      signal: AbortSignal.timeout(120000),
      body: JSON.stringify({
        contents: [{
          role: "user",
          parts: [
            { text: prompt },
            ...(inputImage
              ? [{ inlineData: { mimeType: inputImage.mimeType, data: inputImage.data } }]
              : [])
          ]
        }],
        generationConfig: { responseModalities: ["TEXT", "IMAGE"] }
      })
    }
  );
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    console.error("Gemini image error:", response.status,
      data && data.error && data.error.message);
    throw new Error("gemini-image-failed");
  }
  const parts = (data && data.candidates && data.candidates[0] &&
    data.candidates[0].content && data.candidates[0].content.parts) || [];
  const imgPart = parts.find((part) => part.inlineData && part.inlineData.data);
  if (!imgPart) throw new Error("gemini-image-empty");
  const textPart = parts.find((part) => part.text);
  return {
    image: `data:${imgPart.inlineData.mimeType || "image/png"};base64,${imgPart.inlineData.data}`,
    text: textPart ? textPart.text : "",
    provider: "Gemini"
  };
}


async function enhanceImagePrompt(prompt, inputImage) {
  // Free image models understand detailed English prompts far better
  // than short Banglish instructions, so rewrite first with Flash Lite.
  // For edits, describe the uploaded image so the fallback generation
  // recreates a similar scene instead of something random.
  try {
    const instruction = inputImage
      ? `Look at this image. The user wants: "${prompt}". Write one detailed English image-generation prompt that recreates this same scene, person, pose and setting, improved as the user asked. Photorealistic, high quality. Reply with only the prompt.`
      : `Rewrite this image request as one detailed English image-generation prompt. Request: "${prompt}". Photorealistic unless another style is asked, high quality, detailed lighting. Reply with only the prompt.`;
    const contents = buildGeminiContents(instruction, [], inputImage || null);
    const reply = await callGeminiAPI(contents, { model: FAST_MODEL, effort: "fast" });
    const cleaned = reply.trim().slice(0, 900);
    return cleaned || prompt;
  } catch {
    return prompt;
  }
}

async function generateWithOvh(prompt) {
  // OVHcloud AI Endpoints: SDXL free, anonymous, 2 requests/minute.
  const response = await fetch(
    "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/images/generations",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(120000),
      body: JSON.stringify({
        model: "stable-diffusion-xl-base-v10",
        prompt,
        n: 1,
        size: "1024x1024",
        response_format: "b64_json"
      })
    }
  );
  const data = await response.json().catch(() => null);
  const b64 = data && data.data && data.data[0] && data.data[0].b64_json;
  if (!response.ok || !b64) {
    console.error("OVH image error:", response.status, JSON.stringify(data).slice(0, 300));
    throw new Error("ovh-failed");
  }
  return {
    image: `data:image/png;base64,${b64}`,
    text: "",
    provider: "OVH SDXL"
  };
}

async function generateWithCloudflare(prompt) {
  if (!CF_ACCOUNT_ID || !CF_API_TOKEN) throw new Error("cloudflare-not-configured");
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT_ID}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${CF_API_TOKEN}`
      },
      signal: AbortSignal.timeout(120000),
      body: JSON.stringify({ prompt, steps: 4 })
    }
  );
  const data = await response.json().catch(() => null);
  const b64 = data && data.result && data.result.image;
  if (!response.ok || !b64) {
    console.error("Cloudflare image error:", response.status,
      JSON.stringify(data && data.errors ? data.errors : data).slice(0, 300));
    throw new Error("cloudflare-failed");
  }
  return {
    image: `data:image/jpeg;base64,${b64}`,
    text: "",
    provider: "Cloudflare FLUX"
  };
}

app.post("/image", rateLimit, async (req, res) => {
  const prompt = req.body && typeof req.body.prompt === "string" ? req.body.prompt.trim() : "";
  const inputImage =
    req.body && req.body.image &&
    ["image/jpeg", "image/png", "image/webp"].includes(req.body.image.mimeType) &&
    typeof req.body.image.data === "string" &&
    req.body.image.data.length <= 4_500_000
      ? req.body.image
      : null;
  if (!prompt) return res.status(400).json({ error: "A valid 'prompt' field is required." });
  if (prompt.length > 2000) return res.status(400).json({ error: "Prompt is too long." });

  // Multi-model free chain: Gemini first (only one that can edit an
  // uploaded image), then Cloudflare FLUX, then OVH SDXL.
  // Even for edits, if Gemini is out of quota we still generate a
  // fresh image from the prompt instead of showing an error.
  let enhancedPrompt = null;
  const getEnhanced = async () => {
    if (!enhancedPrompt) enhancedPrompt = await enhanceImagePrompt(prompt, inputImage);
    return enhancedPrompt;
  };
  const attempts = [
    () => generateWithGemini(prompt, inputImage),
    async () => generateWithCloudflare(await getEnhanced()),
    async () => generateWithOvh(await getEnhanced())
  ];

  // Two rounds: free providers sometimes fail once (busy / rate limit),
  // so retry the whole chain after a short wait before giving up.
  for (let round = 0; round < 2; round++) {
    for (const attempt of attempts) {
      try {
        const result = await attempt();
        return res.json(result);
      } catch (error) {
        console.warn("Image provider failed, trying next:", error.message);
      }
    }
    if (round === 0) await new Promise((r) => setTimeout(r, 3000));
  }
  return res.status(502).json({
    error: inputImage
      ? "Image edit kora gelo na (limit shesh hote pare). Pore abar try koro."
      : "Image generate kora gelo na. Ektu pore abar try koro."
  });
});

/* ---------------- 404 + error handlers ---------------- */

app.use((req, res) => {
  res.status(404).json({ error: "Route not found." });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.message === "Origin not allowed by CORS") {
    return res.status(403).json({ error: "Origin not allowed." });
  }
  if (err && err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request is too large." });
  }
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({ error: "Request body must be valid JSON." });
  }
  console.error("Unhandled error:", err);
  return res.status(500).json({ error: "Internal server error." });
});

/* ---------------- Start server ---------------- */

if (require.main === module) {
  const server = app.listen(PORT, () => {
    console.log(`\nTuktuki AI backend running on http://localhost:${PORT}`);
    console.log(`   Model: ${GEMINI_MODEL}`);
    console.log(`   POST http://localhost:${PORT}/chat\n`);
  });

  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${PORT} is already in use. Change PORT in backend/.env.`);
    } else {
      console.error("Server failed to start:", error.message);
    }
    process.exit(1);
  });

  // Let Render (or any platform) stop us cleanly instead of killing
  // in-flight requests.
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.on(signal, () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 10000).unref();
    });
  }
}

module.exports = {
  app,
  buildGeminiContents,
  validateChatPayload,
  callGeminiAPI,
  callOpenRouterAPI,
  chooseModelMode,
  LIMITS
};
