import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { createServer as createViteServer } from "vite";
import { chatWithBot, translateIdJa } from "./server/translator.ts";
import type {
  ChatHistoryItem,
  ChatPersonality,
  GlossaryItem,
  TranslationDirection,
  TranslationRegister,
} from "./server/translator.ts";
import { getBotRuntimeStatus, startDiscordBotIfConfigured } from "./server/discordBot.ts";
import { resolveMusicTracks, searchYouTubeTracks } from "./server/musicPlayer.ts";

const app = express();
const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === "production";

app.use(express.json({ limit: "1mb" }));

app.get("/api/bot/status", (_req, res) => {
  res.json(getBotRuntimeStatus());
});

app.post("/api/translate", async (req, res) => {
  try {
    const body = req.body as {
      text?: unknown;
      direction?: unknown;
      register?: unknown;
      glossary?: unknown;
      includeVocabulary?: unknown;
    };

    if (typeof body.text !== "string" || !body.text.trim()) {
      res.status(400).json({ error: "Teks yang ingin diterjemahkan wajib diisi." });
      return;
    }

    const allowedDirections: TranslationDirection[] = ["auto", "id-to-ja", "ja-to-id"];
    const direction: TranslationDirection =
      typeof body.direction === "string" && allowedDirections.includes(body.direction as TranslationDirection)
        ? (body.direction as TranslationDirection)
        : "auto";

    const allowedRegisters: TranslationRegister[] = ["casual", "polite", "formal"];
    const register: TranslationRegister =
      typeof body.register === "string" && allowedRegisters.includes(body.register as TranslationRegister)
        ? (body.register as TranslationRegister)
        : "polite";

    const glossary: GlossaryItem[] = Array.isArray(body.glossary)
      ? body.glossary
          .filter(
            (item): item is GlossaryItem =>
              Boolean(item) &&
              typeof item === "object" &&
              typeof (item as GlossaryItem).source === "string" &&
              typeof (item as GlossaryItem).target === "string"
          )
          .slice(0, 40)
      : [];

    const result = await translateIdJa({
      text: body.text,
      direction,
      register,
      glossary,
      includeVocabulary: body.includeVocabulary !== false,
    });

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan saat menerjemahkan.";
    const status = message.includes("GEMINI_API_KEY") ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

app.post("/api/chat", async (req, res) => {
  try {
    const body = req.body as {
      message?: unknown;
      authorName?: unknown;
      botName?: unknown;
      personality?: unknown;
      register?: unknown;
      history?: unknown;
      glossary?: unknown;
      calledByName?: unknown;
    };

    if (typeof body.message !== "string" || !body.message.trim()) {
      res.status(400).json({ error: "Pesan tidak boleh kosong." });
      return;
    }

    const creatorQuestionPattern =
      /siapa\s+(?:sih\s+|ya\s+)?(?:yang\s+)?(?:membuat|buat|bikin|ciptakan|pencipta|pembuat|creator|developer|dev|owner|pemilik|tuan|bikinnya)(?:mu|nya|\s+kamu|\s+bot|\s+athi|\s+athanasia|\s+kotoba)?|(?:pembuat|pencipta|creator|developer|dev)\s+(?:kamu|mu|bot|athi|athanasia|kotoba)|who\s+(?:made|created|built)\s+(?:you|this\s+bot|athi|athanasia)|誰が作|作者|製作者|開発者|作った人|生みの親/i;
    if (creatorQuestionPattern.test(body.message)) {
      const isJa = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9faf]/.test(body.message);
      res.json({
        reply: isJa
          ? "私（アティ）を作ってくれたのは @fajar_472 さんです！😊"
          : "Yang membuatku (Athi) adalah @fajar_472! 😊",
        reactionEmoji: "😊",
        mode: "chat",
        bilingualPhrase: isJa
          ? "Yang membuatku (Athi) adalah @fajar_472."
          : "私の作者は @fajar_472 さんです",
        bilingualRomaji: isJa ? "" : "Watashi no sakusha wa @fajar_472-san desu",
        bilingualMeaning: isJa
          ? "Jawaban dalam Bahasa Indonesia."
          : "Pembuatku adalah @fajar_472.",
        needsEscalation: false,
        escalationType: "none",
        escalationReason: "",
      });
      return;
    }

    const allowedPersonalities: ChatPersonality[] = ["ramah", "santai", "sensei"];
    const personality: ChatPersonality =
      typeof body.personality === "string" &&
      allowedPersonalities.includes(body.personality as ChatPersonality)
        ? (body.personality as ChatPersonality)
        : "ramah";

    const allowedRegisters: TranslationRegister[] = ["casual", "polite", "formal"];
    const register: TranslationRegister =
      typeof body.register === "string" &&
      allowedRegisters.includes(body.register as TranslationRegister)
        ? (body.register as TranslationRegister)
        : "polite";

    const history: ChatHistoryItem[] = Array.isArray(body.history)
      ? body.history
          .filter(
            (item): item is ChatHistoryItem =>
              Boolean(item) &&
              typeof item === "object" &&
              ((item as ChatHistoryItem).role === "user" ||
                (item as ChatHistoryItem).role === "assistant") &&
              typeof (item as ChatHistoryItem).content === "string"
          )
          .slice(-8)
          .map((item) => ({
            role: item.role,
            author: typeof item.author === "string" ? item.author.slice(0, 48) : "Anggota",
            content: item.content.slice(0, 400),
          }))
      : [];

    const glossary: GlossaryItem[] = Array.isArray(body.glossary)
      ? body.glossary
          .filter(
            (item): item is GlossaryItem =>
              Boolean(item) &&
              typeof item === "object" &&
              typeof (item as GlossaryItem).source === "string" &&
              typeof (item as GlossaryItem).target === "string"
          )
          .slice(0, 30)
      : [];

    const result = await chatWithBot({
      message: body.message,
      authorName: typeof body.authorName === "string" ? body.authorName.slice(0, 48) : "Anggota",
      botName: typeof body.botName === "string" ? body.botName.slice(0, 48) : "KotobaBridge",
      personality,
      register,
      history,
      glossary,
      calledByName: body.calledByName === true,
    });

    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Terjadi kesalahan saat merespons pesan.";
    const status = message.includes("GEMINI_API_KEY") ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

app.post("/api/music/resolve", async (req, res) => {
  try {
    const body = req.body as {
      query?: unknown;
      mode?: unknown;
      requestedBy?: unknown;
    };

    if (typeof body.query !== "string" || !body.query.trim()) {
      res.status(400).json({ error: "Judul lagu, link YouTube, atau link Spotify wajib diisi." });
      return;
    }

    const query = body.query.trim().slice(0, 300);
    const requestedBy =
      typeof body.requestedBy === "string" && body.requestedBy.trim()
        ? body.requestedBy.trim().slice(0, 48)
        : "Anggota";

    if (body.mode === "search") {
      const tracks = await searchYouTubeTracks(query, 5, requestedBy);
      res.json({ source: "youtube", tracks });
      return;
    }

    const resolved = await resolveMusicTracks(query, requestedBy);
    res.json(resolved);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Gagal memuat lagu dari YouTube atau Spotify.";
    res.status(400).json({ error: message });
  }
});

async function bootstrap() {
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`[KotobaBridge] Server berjalan pada port ${PORT}`);
    void startDiscordBotIfConfigured();
  });
}

bootstrap().catch((err) => {
  console.error("[KotobaBridge] Gagal memulai server:", err);
  process.exit(1);
});
