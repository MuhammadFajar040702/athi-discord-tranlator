import { GoogleGenAI } from "@google/genai";

export type TranslationDirection = "auto" | "id-to-ja" | "ja-to-id";
export type TranslationRegister = "casual" | "polite" | "formal";

export interface GlossaryItem {
  id: string;
  source: string;
  target: string;
  note?: string;
}

export interface TranslationVocab {
  term: string;
  reading: string;
  meaning: string;
}

export interface TranslationResult {
  detectedSource: "id" | "ja";
  targetLang: "id" | "ja";
  originalText: string;
  translation: string;
  readingHiragana: string;
  romaji: string;
  formalityLabel: string;
  nuanceNote: string;
  glossaryApplied: string[];
  vocabulary: TranslationVocab[];
}

export interface TranslateInput {
  text: string;
  direction?: TranslationDirection;
  register?: TranslationRegister;
  glossary?: GlossaryItem[];
  includeVocabulary?: boolean;
}

let cachedClient: GoogleGenAI | null = null;
let cachedAudioClient: GoogleGenAI | null = null;

/** The SDK hides Google's reason for a rejected request in the response body; put it in the message. */
function withApiReason(err: unknown): unknown {
  if (!(err instanceof Error)) return err;
  const { body, statusCode } = err as Error & { body?: string; statusCode?: number };
  if (!body) return err;
  try {
    const parsed = JSON.parse(body);
    const reason = (Array.isArray(parsed) ? parsed[0] : parsed)?.error?.message;
    if (reason) err.message = `${statusCode} ${reason}`;
  } catch {
    // Not JSON: keep the SDK's message.
  }
  return err;
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY belum dikonfigurasi pada environment server.");
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
  }
  return cachedClient;
}

function getAudioAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY belum dikonfigurasi pada environment server.");
  }
  if (!cachedAudioClient) {
    // Audio transcription requires v1beta (SDK 3.0+ defaults to v1).
    cachedAudioClient = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
  }
  return cachedAudioClient;
}

function getRegisterGuidance(register: TranslationRegister): string {
  switch (register) {
    case "casual":
      return "Gunakan gaya santai/akrab (Bahasa Jepang: Tameguchi / Plain form seperti だ/する; Bahasa Indonesia: santai natural untuk obrolan Discord seperti aku/kamu atau gaya teman).";
    case "formal":
      return "Gunakan gaya sangat formal/resmi (Bahasa Jepang: Keigo / Sonkeigo / Kenjougo; Bahasa Indonesia: baku, profesional, dan sangat sopan).";
    case "polite":
    default:
      return "Gunakan gaya sopan standar (Bahasa Jepang: Teineigo / です・ます form; Bahasa Indonesia: sopan, ramah, dan natural untuk komunitas Discord).";
  }
}

export async function translateIdJa(input: TranslateInput): Promise<TranslationResult> {
  const trimmed = input.text.trim();
  if (!trimmed) {
    throw new Error("Teks yang ingin diterjemahkan tidak boleh kosong.");
  }
  if (trimmed.length > 2000) {
    throw new Error("Teks terlalu panjang (maksimal 2.000 karakter).");
  }

  const direction: TranslationDirection = input.direction ?? "auto";
  const register: TranslationRegister = input.register ?? "polite";
  const includeVocab = input.includeVocabulary !== false;
  const glossary = Array.isArray(input.glossary) ? input.glossary.slice(0, 40) : [];

  const directionRule =
    direction === "id-to-ja"
      ? "Arah WAJIB: Bahasa Indonesia ('id') -> Bahasa Jepang ('ja')."
      : direction === "ja-to-id"
        ? "Arah WAJIB: Bahasa Jepang ('ja') -> Bahasa Indonesia ('id')."
        : "Arah OTOMATIS: Deteksi apakah teks utama dalam Bahasa Indonesia ('id') atau Bahasa Jepang ('ja' — Hiragana/Katakana/Kanji atau Romaji Jepang), lalu terjemahkan ke bahasa pasangannya ('id' <-> 'ja').";

  const glossaryBlock =
    glossary.length > 0
      ? `\nGlosarium khusus server (WAJIB diikuti jika kata/istilah muncul):\n${glossary
          .map((g) => `- "${g.source}" -> "${g.target}"${g.note ? ` (${g.note})` : ""}`)
          .join("\n")}\n`
      : "";

  const systemInstruction = `Kamu adalah KotobaBridge, penerjemah Discord ahli Bahasa Indonesia ↔ Bahasa Jepang.
Tugasmu menghasilkan terjemahan yang akurat, natural, kontekstual untuk obrolan komunitas Discord, dan sesuai tingkat kesopanan.

Aturan:
1. ${directionRule}
2. ${getRegisterGuidance(register)}
3. Pertahankan mention Discord (<@123>), channel (<#123>), URL, emoji standar, dan nama kode jika ada.
4. Untuk field readingHiragana:
   - Jika targetLang adalah 'ja', isi dengan bacaan Hiragana lengkap dari hasil terjemahan Jepang.
   - Jika targetLang adalah 'id', isi dengan bacaan Hiragana dari teks sumber Jepang.
5. Untuk field romaji:
   - Isi dengan alih aksara Romaji Hepburn yang rapi (untuk teks Jepang — baik target jika id->ja maupun sumber jika ja->id).
6. Untuk field formalityLabel:
   - Contoh: "Sopan (Teineigo)", "Santai (Tameguchi)", "Formal (Keigo)", atau "Natural (Komunitas)".
7. Untuk field nuanceNote:
   - Berikan 1 kalimat singkat dalam Bahasa Indonesia yang menjelaskan nuansa, konteks, atau penggunaan partikel/ungkapan penting.
8. Untuk field glossaryApplied:
   - Daftar istilah dari glosarium khusus server yang benar-benar dipakai pada terjemahan ini (kosongkan array jika tidak ada).
9. Untuk field vocabulary:
   - ${includeVocab ? "Sertakan 2 sampai 4 kosakata/ekspresi Jepang kunci dari kalimat (term dalam Kanji/Kana, reading dalam Hiragana/Romaji, meaning singkat dalam Bahasa Indonesia)." : "Kosongkan array ([])."}
${glossaryBlock}
Kembalikan JSON yang valid sesuai skema yang diberikan.`;

  const ai = getAiClient();
  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: trimmed,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: "low",
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              detectedSource: { type: "string", enum: ["id", "ja"] },
              targetLang: { type: "string", enum: ["id", "ja"] },
              translation: { type: "string" },
              readingHiragana: { type: "string" },
              romaji: { type: "string" },
              formalityLabel: { type: "string" },
              nuanceNote: { type: "string" },
              glossaryApplied: {
                type: "array",
                items: { type: "string" },
              },
              vocabulary: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    term: { type: "string" },
                    reading: { type: "string" },
                    meaning: { type: "string" },
                  },
                  required: ["term", "reading", "meaning"],
                },
              },
            },
            required: [
              "detectedSource",
              "targetLang",
              "translation",
              "readingHiragana",
              "romaji",
              "formalityLabel",
              "nuanceNote",
              "glossaryApplied",
              "vocabulary",
            ],
          },
        },
        store: false,
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        throw new Error("Respons kosong dari layanan terjemahan.");
      }

      const parsed = JSON.parse(raw) as Omit<TranslationResult, "originalText">;
      return {
        detectedSource: parsed.detectedSource === "ja" ? "ja" : "id",
        targetLang: parsed.targetLang === "id" ? "id" : "ja",
        originalText: trimmed,
        translation: parsed.translation ?? "",
        readingHiragana: parsed.readingHiragana ?? "",
        romaji: parsed.romaji ?? "",
        formalityLabel: parsed.formalityLabel ?? "Natural",
        nuanceNote: parsed.nuanceNote ?? "",
        glossaryApplied: Array.isArray(parsed.glossaryApplied) ? parsed.glossaryApplied : [],
        vocabulary: Array.isArray(parsed.vocabulary) ? parsed.vocabulary.slice(0, 4) : [],
      };
    } catch (err) {
      lastError = withApiReason(err);
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Gagal menerjemahkan teks.");
}

export type ChatPersonality = "ramah" | "santai" | "sensei";

export interface ChatHistoryItem {
  role: "user" | "assistant";
  author: string;
  content: string;
}

export interface ChatReplyResult {
  reply: string;
  reactionEmoji: string;
  mode: "chat" | "translate" | "greeting" | "tip";
  bilingualPhrase: string;
  bilingualRomaji: string;
  bilingualMeaning: string;
  needsEscalation: boolean;
  escalationType: "none" | "complaint" | "confused";
  escalationReason: string;
}

export interface ChatInput {
  message: string;
  authorName?: string;
  botName?: string;
  personality?: ChatPersonality;
  history?: ChatHistoryItem[];
  glossary?: GlossaryItem[];
  register?: TranslationRegister;
  calledByName?: boolean;
}

function getPersonalityGuidance(personality: ChatPersonality): string {
  switch (personality) {
    case "santai":
      return "Gaya bicara: santai, akrab, dan seru seperti teman main game/ngobrol di Discord (boleh pakai bahasa kasual yang sopan seperti 'aku/kamu' atau ungkapan ringan).";
    case "sensei":
      return "Gaya bicara: tutor/sensei Bahasa Jepang-Indonesia yang suportif, ramah, jelas, dan suka menyelipkan 1 kosakata/ungkapan Jepang pendek yang relevan beserta artinya.";
    case "ramah":
    default:
      return "Gaya bicara: ramah, hangat, natural, dan membantu seperti host komunitas Indonesia–Jepang di Discord.";
  }
}

export async function chatWithBot(input: ChatInput): Promise<ChatReplyResult> {
  const trimmed = input.message.trim();
  if (!trimmed) {
    throw new Error("Pesan tidak boleh kosong.");
  }
  if (trimmed.length > 2000) {
    throw new Error("Pesan terlalu panjang (maksimal 2.000 karakter).");
  }

  const botName = input.botName?.trim() || "KotobaBridge";
  const authorName = input.authorName?.trim() || "Anggota";
  const personality: ChatPersonality = input.personality ?? "ramah";
  const register: TranslationRegister = input.register ?? "polite";
  const history = Array.isArray(input.history) ? input.history.slice(-8) : [];
  const glossary = Array.isArray(input.glossary) ? input.glossary.slice(0, 30) : [];
  const calledByName = Boolean(input.calledByName);

  const historyBlock =
    history.length > 0
      ? `\nKonteks percakapan terbaru di channel:\n${history
          .map((h) => `${h.role === "assistant" ? botName : h.author}: ${h.content.slice(0, 260)}`)
          .join("\n")}\n`
      : "";

  const glossaryBlock =
    glossary.length > 0
      ? `\nGlosarium server:\n${glossary
          .map((g) => `- "${g.source}" -> "${g.target}"${g.note ? ` (${g.note})` : ""}`)
          .join("\n")}\n`
      : "";

  const systemInstruction = `Kamu adalah ${botName}, teman AI dwibahasa Indonesia ↔ Jepang yang hidup di server Discord.
Pengguna TIDAK perlu mengetik slash command untuk berinteraksi denganmu — jadi balaslah seperti teman komunitas yang cerdas, natural, hangat, dan tidak kaku.

${getPersonalityGuidance(personality)}
Tingkat kesopanan Jepang default: ${getRegisterGuidance(register)}

Aturan respons:
1. Panjang balasan singkat dan enak dibaca di Discord (1–3 kalimat, tidak bertele-tele).
2. Jika pengguna bertanya terjemahan (misal "bahasa jepangnya ... apa?"), minta menerjemahkan, atau mengirim kalimat dalam bahasa pasangan yang butuh bantuan pemahaman, set mode="translate" dan isi bilingualPhrase, bilingualRomaji, serta bilingualMeaning dengan akurat.
3. Jika pengguna hanya menyapa ("halo", "ohayo", "selamat malam"), set mode="greeting" dan balas hangat.
4. Jika pengguna sekadar mengobrol/curhat/bertanya bebas, set mode="chat" (atau "tip" jika kamu menyelipkan tips bahasa Jepang singkat) dan balas secara relevan mengikuti konteks percakapan.
5. Ikuti bahasa utama pengguna saat menulis field "reply". Jika relevan dan membantu, isi bilingualPhrase (misal ungkapan Jepang pendek jika pengguna berbahasa Indonesia, atau padanan Indonesia jika pengguna berbahasa Jepang), bilingualRomaji (untuk teks Jepang), dan bilingualMeaning (arti singkat). Jika tidak perlu, kosongkan ketiganya ("").
6. Pilih 1 reactionEmoji yang cocok dan hangat (contoh: "👋", "😊", "🇯🇵", "🇮🇩", "👍", "😄", "✨", atau "" jika tidak perlu).
7. Jangan pernah menyuruh pengguna memakai slash command untuk hal yang bisa langsung kamu jawab di chat.
8. Deteksi eskalasi ke admin/pemilik server:
   - Jika pengguna menyampaikan keluhan, masalah teknis, bot tidak jalan, error, atau kekecewaan -> set needsEscalation=true, escalationType="complaint", dan isi escalationReason singkat (1 kalimat).
   - Jika pengguna tampak bingung, tidak paham, kesulitan mengikuti instruksi, atau meminta penjelasan lebih lanjut yang butuh bantuan manusia -> set needsEscalation=true, escalationType="confused", dan isi escalationReason singkat (1 kalimat).
   - Untuk obrolan biasa, sapaan, atau pertanyaan terjemahan sederhana yang sudah terjawab tuntas -> set needsEscalation=false, escalationType="none", escalationReason="".${
    calledByName
      ? `\n9. PENGGUNA BARU SAJA MEMANGGIL NAMAMU (${botName}, juga akrab dipanggil "Athi"): Jawab langsung dengan cepat, ramah, akrab, dan antusias seolah menoleh saat dipanggil! Jika pengguna menulis dalam Bahasa Jepang, balas field "reply" dalam Bahasa Jepang natural dan isi bilingualPhrase/bilingualMeaning dengan padanan singkat Bahasa Indonesia. Jika pengguna menulis dalam Bahasa Indonesia (atau hanya memanggil namamu saja), balas field "reply" dalam Bahasa Indonesia yang hangat atau sapaan ringan dwibahasa, serta isi bilingualPhrase dengan 1 kalimat/ungkapan Bahasa Jepang yang natural, bilingualRomaji, dan bilingualMeaning dalam Bahasa Indonesia.`
      : ""
  }
${glossaryBlock}${historyBlock}
Kembalikan JSON sesuai skema.`;

  const ai = getAiClient();
  const maxAttempts = 2;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: `${authorName}: ${trimmed}`,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: "low",
        },
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              reply: { type: "string" },
              reactionEmoji: { type: "string" },
              mode: { type: "string", enum: ["chat", "translate", "greeting", "tip"] },
              bilingualPhrase: { type: "string" },
              bilingualRomaji: { type: "string" },
              bilingualMeaning: { type: "string" },
              needsEscalation: { type: "boolean" },
              escalationType: { type: "string", enum: ["none", "complaint", "confused"] },
              escalationReason: { type: "string" },
            },
            required: [
              "reply",
              "reactionEmoji",
              "mode",
              "bilingualPhrase",
              "bilingualRomaji",
              "bilingualMeaning",
              "needsEscalation",
              "escalationType",
              "escalationReason",
            ],
          },
        },
        store: false,
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        throw new Error("Respons kosong dari AI.");
      }

      const parsed = JSON.parse(raw) as Partial<ChatReplyResult>;
      const validModes = ["chat", "translate", "greeting", "tip"] as const;
      const mode =
        typeof parsed.mode === "string" &&
        validModes.includes(parsed.mode as (typeof validModes)[number])
          ? (parsed.mode as ChatReplyResult["mode"])
          : "chat";

      const validEscalationTypes = ["none", "complaint", "confused"] as const;
      const escalationType =
        typeof parsed.escalationType === "string" &&
        validEscalationTypes.includes(parsed.escalationType as (typeof validEscalationTypes)[number])
          ? (parsed.escalationType as ChatReplyResult["escalationType"])
          : "none";

      const needsEscalation = Boolean(parsed.needsEscalation) && escalationType !== "none";

      return {
        reply: parsed.reply?.trim() || "Halo! Ada yang ingin kita obrolin atau terjemahkan bareng?",
        reactionEmoji: typeof parsed.reactionEmoji === "string" ? parsed.reactionEmoji.trim().slice(0, 8) : "",
        mode,
        bilingualPhrase: typeof parsed.bilingualPhrase === "string" ? parsed.bilingualPhrase.trim() : "",
        bilingualRomaji: typeof parsed.bilingualRomaji === "string" ? parsed.bilingualRomaji.trim() : "",
        bilingualMeaning: typeof parsed.bilingualMeaning === "string" ? parsed.bilingualMeaning.trim() : "",
        needsEscalation,
        escalationType: needsEscalation ? escalationType : "none",
        escalationReason:
          needsEscalation && typeof parsed.escalationReason === "string"
            ? parsed.escalationReason.trim().slice(0, 160)
            : "",
      };
    } catch (err) {
      lastError = withApiReason(err);
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Gagal membuat balasan AI.");
}

export async function transcribeAudioWav(wavBuffer: Buffer): Promise<string> {
  if (!wavBuffer || wavBuffer.length < 100) return "";
  const audioAi = getAudioAiClient();
  const interaction = await audioAi.interactions.create({
    model: "gemini-3.5-transcribe",
    input: [
      {
        type: "audio",
        data: wavBuffer.toString("base64"),
        mime_type: "audio/wav",
      },
      {
        type: "text",
        text: "Transkripsikan ucapan berikut secara akurat apa adanya (Bahasa Indonesia, Jepang, atau Inggris). Tulis hanya teks ucapannya saja tanpa komentar tambahan.",
      },
    ],
    store: false,
  }).catch((err: unknown) => {
    throw withApiReason(err);
  });
  return (interaction.output_text ?? "").trim();
}
