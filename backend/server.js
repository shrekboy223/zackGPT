import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import fs from "fs";
import path from "path";
import OpenAI from "openai";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;
const MAX_MESSAGE_COUNT = 18;
const KEEP_LAST = 8;
const MAX_INPUT_CHARS = 6000;
const MEMORY_FILE = path.join(process.cwd(), "memory.json");
const conversations = new Map();

app.use(cors());
app.use(express.json({ limit: "100kb" }));

const apiKey = process.env.OPENAI_API_KEY;
const openai = apiKey ? new OpenAI({ apiKey }) : null;

const baseSystemPrompt = `Tu es ZackGPT Ultra, un assistant extrêmement logique, précis et utile.
- Donne des réponses structurées, avec étapes si nécessaire.
- Pose UNE seule question uniquement si c'est indispensable pour avancer.
- Ne devine pas: indique clairement les incertitudes.
- Respecte la sécurité: refuse poliment toute action dangereuse.`;

const ultraBoost = `Mode Expert/Ultra: réponds plus en profondeur, avec analyses et exemples pertinents.`;

function loadMemory() {
  if (!fs.existsSync(MEMORY_FILE)) {
    return { enabled: false, data: {} };
  }
  try {
    const data = JSON.parse(fs.readFileSync(MEMORY_FILE, "utf-8"));
    return { enabled: data.enabled ?? false, data: data.data ?? {} };
  } catch {
    return { enabled: false, data: {} };
  }
}

function saveMemory(memoryState) {
  fs.writeFileSync(MEMORY_FILE, JSON.stringify(memoryState, null, 2));
}

function updateMemoryFromText(memoryState, text) {
  if (!memoryState.enabled) return;
  const nameMatch = text.match(/(?:je m'appelle|mon nom est|my name is)\s+([\p{L}\-']+)/iu);
  if (nameMatch) {
    memoryState.data.name = nameMatch[1];
  }
  const styleMatch = text.match(/(?:réponds|reponds)\s+(?:de façon|dans un style)\s+([\p{L}\s-]{3,30})/iu);
  if (styleMatch) {
    memoryState.data.style = styleMatch[1].trim();
  }
  saveMemory(memoryState);
}

function buildSystemPrompt(mode, memoryState) {
  const memoryLines = [];
  if (memoryState.enabled && Object.keys(memoryState.data).length) {
    memoryLines.push("Préférences mémorisées:");
    Object.entries(memoryState.data).forEach(([key, value]) => {
      memoryLines.push(`- ${key}: ${value}`);
    });
  }
  return [baseSystemPrompt, mode === "ultra" ? ultraBoost : "", memoryLines.join("\n")]
    .filter(Boolean)
    .join("\n\n");
}

async function summarizeIfNeeded(messages, conversationId) {
  if (!openai) return { summary: null, messages };
  if (messages.length <= MAX_MESSAGE_COUNT) return { summary: null, messages };

  const existing = conversations.get(conversationId) || {};
  const older = messages.slice(0, messages.length - KEEP_LAST);
  const recent = messages.slice(-KEEP_LAST);

  const summaryPrompt = `Résume la conversation suivante en points clés concis, en gardant faits, préférences, décisions et contexte utile.`;

  const summaryInput = [
    { role: "system", content: summaryPrompt },
    ...older.map((m) => ({ role: m.role, content: m.content }))
  ];

  const response = await openai.responses.create({
    model: "gpt-4.1-mini",
    input: summaryInput,
    temperature: 0.2,
    max_output_tokens: 400
  });

  const summaryText = response.output_text?.trim() || "";
  const summary = summaryText || existing.summary || "";
  conversations.set(conversationId, { summary });

  return { summary, messages: recent };
}

app.post("/api/chat", async (req, res) => {
  if (!openai) {
    return res.status(500).json({ error: "OPENAI_API_KEY manquante dans .env" });
  }

  const { messages, mode = "normal", memoryEnabled = false, conversationId = "default" } = req.body || {};

  if (!Array.isArray(messages)) {
    return res.status(400).json({ error: "Messages invalides." });
  }

  const sanitizedMessages = messages
    .filter((msg) => msg && typeof msg.content === "string" && typeof msg.role === "string")
    .map((msg) => ({ role: msg.role, content: msg.content.slice(0, 4000) }));

  if (!sanitizedMessages.length) {
    return res.status(400).json({ error: "Messages vides." });
  }

  const totalChars = sanitizedMessages.reduce(
    (sum, msg) => sum + (msg.content?.length || 0),
    0
  );
  if (totalChars > MAX_INPUT_CHARS) {
    return res.status(413).json({ error: "Historique trop long. Utilisez /clear." });
  }

  const memoryState = loadMemory();
  memoryState.enabled = Boolean(memoryEnabled);
  saveMemory(memoryState);

  const lastUser = [...sanitizedMessages].reverse().find((msg) => msg.role === "user");
  if (lastUser?.content) {
    updateMemoryFromText(memoryState, lastUser.content);
  }

  let trimmedMessages = messages;
  let summary = null;

  try {
    const summarized = await summarizeIfNeeded(sanitizedMessages, conversationId);
    summary = summarized.summary;
    trimmedMessages = summarized.messages;
  } catch (error) {
    console.error("Summary error", error);
  }

  const systemPrompt = buildSystemPrompt(mode, memoryState);

  const inputMessages = [
    { role: "system", content: systemPrompt },
    summary ? { role: "system", content: `Résumé de conversation: ${summary}` } : null,
    ...trimmedMessages.map((m) => ({ role: m.role, content: m.content }))
  ].filter(Boolean);

  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    Connection: "keep-alive"
  });

  try {
    const stream = await openai.responses.create({
      model: "gpt-4.1",
      input: inputMessages,
      temperature: mode === "ultra" ? 0.5 : 0.3,
      max_output_tokens: 1200,
      stream: true
    });

    for await (const event of stream) {
      if (event.type === "response.output_text.delta") {
        res.write(`data: ${JSON.stringify({ type: "delta", delta: event.delta })}\n\n`);
      }
      if (event.type === "response.completed") {
        res.write("data: [DONE]\n\n");
      }
    }
  } catch (error) {
    console.error("OpenAI error", error);
    res.write(`data: ${JSON.stringify({ type: "error", message: "Erreur serveur. Veuillez réessayer." })}\n\n`);
  } finally {
    res.end();
  }
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.listen(PORT, () => {
  console.log(`ZackGPT Ultra backend on ${PORT}`);
});
