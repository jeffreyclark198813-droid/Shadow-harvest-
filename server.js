import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const port = Number(process.env.PORT || 3000);
const staticDir = path.join(__dirname, "public");
app.disable("x-powered-by");
app.use(express.json({ limit: "256kb" }));
app.use(express.static(staticDir, { extensions: ["html"], maxAge: "1h" }));

const hits = new Map();
function rateLimit(req, res, next) {
  const key = req.ip || req.socket.remoteAddress || "unknown";
  const now = Date.now();
  const record = hits.get(key);
  if (!record || record.until < now) hits.set(key, { count: 1, until: now + 60_000 });
  else if (++record.count > Number(process.env.AI_RATE_LIMIT_PER_MINUTE || 12)) {
    return res.status(429).json({ code: "RATE_LIMIT", error: "Too many AI requests. Wait one minute and retry." });
  }
  next();
}
const gatewayReady = () => Boolean(process.env.KIMI_AGENTGW_API_KEY && process.env.KIMI_AGENTGW_BASE_URL);
const geminiReady = () => Boolean(process.env.GEMINI_API_KEY);
app.get("/api/health", (_req, res) => res.json({
  status: "ok", version: "3.0.0", timestamp: new Date().toISOString(),
  ai: { configured: gatewayReady() || geminiReady(), provider: gatewayReady() ? "kimi-gateway" : geminiReady() ? "gemini" : null,
    kimiGatewayConfigured: gatewayReady(), geminiConfigured: geminiReady() }
}));
async function callKimi(prompt, system) {
  const base = process.env.KIMI_AGENTGW_BASE_URL.replace(/\/+$/, "");
  const headers = { Authorization: `Bearer ${process.env.KIMI_AGENTGW_API_KEY}`, "Content-Type": "application/json" };
  if (process.env.APP_ID) headers["X-Kimi-App-Id"] = process.env.APP_ID;
  let model = process.env.KIMI_MODEL;
  if (!model) {
    const modelsRes = await fetch(`${base}/models`, { headers, signal: AbortSignal.timeout(15000) });
    if (!modelsRes.ok) throw Object.assign(new Error(`Gateway model discovery failed (HTTP ${modelsRes.status}). Check gateway URL and credentials.`), { status: modelsRes.status });
    const data = await modelsRes.json();
    model = data.default_model_id || data.data?.[0]?.id || data.models?.[0]?.id;
  }
  if (!model) throw new Error("The gateway returned no available model. Set KIMI_MODEL to a model ID enabled for this site.");
  const response = await fetch(`${base}/chat/completions`, {
    method: "POST", headers, signal: AbortSignal.timeout(60000),
    body: JSON.stringify({ model, messages: [{ role: "system", content: system || "You are a helpful assistant. Distinguish facts from assumptions." }, { role: "user", content: prompt }], temperature: 0.3 })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error?.message || data.message || `AI gateway returned HTTP ${response.status}`), { status: response.status });
  return data.choices?.[0]?.message?.content || "";
}
async function callGemini(prompt, system) {
  const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`;
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(60000),
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system || "You are a helpful assistant. Distinguish facts from assumptions." }] }, contents: [{ role: "user", parts: [{ text: prompt }] }] }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error?.message || `Gemini returned HTTP ${response.status}`), { status: response.status });
  return data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "";
}
app.post("/api/ai", rateLimit, async (req, res) => {
  const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
  const system = typeof req.body?.system === "string" ? req.body.system.slice(0, 8000) : "";
  if (!prompt || prompt.length > 30000) return res.status(400).json({ code: "INVALID_PROMPT", error: "Enter a prompt of 1–30,000 characters." });
  try {
    let text;
    if (gatewayReady()) text = await callKimi(prompt, system);
    else if (geminiReady()) text = await callGemini(prompt, system);
    else return res.status(503).json({ code: "AI_NOT_PROVISIONED", error: "No AI provider is configured. Add KIMI_AGENTGW_API_KEY and KIMI_AGENTGW_BASE_URL, or GEMINI_API_KEY, to the hosting provider's server-side environment variables, then redeploy." });
    return res.json({ text, provider: gatewayReady() ? "kimi-gateway" : "gemini" });
  } catch (error) {
    const status = error.status === 401 ? 503 : error.status === 429 ? 429 : error.status >= 500 ? 503 : 502;
    const code = error.status === 401 ? "AI_INVALID_CREDENTIALS" : error.status === 429 ? "AI_RATE_LIMIT" : "AI_UPSTREAM_ERROR";
    console.error("[ai]", code, error.message);
    return res.status(status).json({ code, error: error.message || "AI provider request failed." });
  }
});
app.get("*", (_req, res) => res.sendFile(path.join(staticDir, "index.html")));
app.listen(port, "0.0.0.0", () => console.log(`Shadow Harvest PWA listening on :${port}`));
