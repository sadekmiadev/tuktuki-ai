/* Backend tests — run with: npm test   (no API key needed)
   GEMINI_API_KEY is forced empty so /chat tests the "not configured"
   path instead of calling Google. */
process.env.GEMINI_API_KEY = "";
process.env.ALLOWED_ORIGIN = "https://sadekmiadev.github.io";

const test = require("node:test");
const assert = require("node:assert/strict");
const { app, buildGeminiContents, validateChatPayload, callGeminiAPI, callOpenRouterAPI, LIMITS } = require("../server");

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

async function postChat(body, headers = {}) {
  return fetch(`${baseUrl}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body)
  });
}

test("GET /health reports healthy and unconfigured without a key", async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.status, "healthy");
  assert.equal(data.configured, false);
  assert.equal(res.headers.get("x-powered-by"), null);
});

test("POST /chat rejects an empty message", async () => {
  const res = await postChat({ message: "   " });
  assert.equal(res.status, 400);
});

test("POST /chat rejects an over-long message", async () => {
  const res = await postChat({ message: "a".repeat(LIMITS.messageChars + 1) });
  assert.equal(res.status, 400);
});

test("POST /chat rejects non-array history", async () => {
  const res = await postChat({ message: "hi", history: "nope" });
  assert.equal(res.status, 400);
});

test("POST /chat without an API key returns 503, not a leaked error", async () => {
  const res = await postChat({ message: "hello" });
  assert.equal(res.status, 503);
  const data = await res.json();
  assert.match(data.error, /not configured/i);
});

test("POST /chat rejects malformed JSON with 400", async () => {
  const res = await postChat("{not json");
  assert.equal(res.status, 400);
});

test("unknown routes return JSON 404", async () => {
  const res = await fetch(`${baseUrl}/does-not-exist`);
  assert.equal(res.status, 404);
  const data = await res.json();
  assert.equal(data.error, "Route not found.");
});

test("CORS allows the configured origin and blocks others", async () => {
  const allowed = await fetch(`${baseUrl}/health`, {
    headers: { Origin: "https://sadekmiadev.github.io" }
  });
  assert.equal(
    allowed.headers.get("access-control-allow-origin"),
    "https://sadekmiadev.github.io"
  );

  const blocked = await fetch(`${baseUrl}/health`, {
    headers: { Origin: "https://evil.example" }
  });
  assert.equal(blocked.status, 403);
});

test("validateChatPayload trims and caps history", () => {
  const history = Array.from({ length: 50 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: "x".repeat(100)
  }));
  history.push({ role: "system", content: "ignore me" });
  history.push({ role: "user", content: 42 });

  const result = validateChatPayload({ message: "  hello  ", history });
  assert.equal(result.message, "hello");
  assert.ok(result.history.length <= LIMITS.historyItems);
  assert.ok(result.history.every((m) => m.role === "user" || m.role === "assistant"));
});

test("buildGeminiContents alternates roles and starts with user", () => {
  const contents = buildGeminiContents("third", [
    { role: "assistant", content: "dropped: conversation must start with user" },
    { role: "user", content: "first" },
    { role: "user", content: "also first (merged)" },
    { role: "assistant", content: "second" }
  ]);

  assert.deepEqual(
    contents.map((c) => c.role),
    ["user", "model", "user"]
  );
  assert.match(contents[0].parts[0].text, /first/);
  assert.match(contents[0].parts[0].text, /also first/);
  assert.equal(contents[2].parts[0].text, "third");
});

test("callGeminiAPI retries when the model is busy (503), then succeeds", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls < 3) {
      return {
        ok: false,
        status: 503,
        json: async () => ({ error: { message: "high demand" } })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: "Hello!" }] } }]
      })
    };
  };

  const reply = await callGeminiAPI([{ role: "user", parts: [{ text: "hi" }] }], {
    fetchImpl,
    sleepImpl: async () => {}
  });
  assert.equal(reply, "Hello!");
  assert.equal(calls, 3);
});

test("callGeminiAPI gives a clear busy message after all retries", async () => {
  const fetchImpl = async () => ({
    ok: false,
    status: 503,
    json: async () => ({ error: { message: "high demand" } })
  });

  await assert.rejects(
    callGeminiAPI([{ role: "user", parts: [{ text: "hi" }] }], {
      fetchImpl,
      sleepImpl: async () => {}
    }),
    (error) => error.status === 503 && /busy/i.test(error.publicMessage)
  );
});

test("callOpenRouterAPI sends OpenAI-style messages and returns the reply", async () => {
  let seenUrl;
  let seenBody;
  const fetchImpl = async (url, init) => {
    seenUrl = url;
    seenBody = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: "Fallback reply" } }]
      })
    };
  };

  const reply = await callOpenRouterAPI(
    [
      { role: "user", parts: [{ text: "first" }] },
      { role: "model", parts: [{ text: "answer" }] },
      { role: "user", parts: [{ text: "second" }] }
    ],
    { fetchImpl }
  );

  assert.equal(reply, "Fallback reply");
  assert.match(seenUrl, /openrouter\.ai\/api\/v1\/chat\/completions/);
  assert.equal(seenBody.messages[0].role, "system");
  assert.deepEqual(
    seenBody.messages.slice(1).map((m) => m.role),
    ["user", "assistant", "user"]
  );
});
