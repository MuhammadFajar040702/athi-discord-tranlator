import type { BotConfig } from "../types";

export interface GeneratedFile {
  path: string;
  language: "javascript" | "json" | "markdown" | "env";
  description: string;
  content: string;
}

function hexToIntLiteral(hex: string): string {
  const cleaned = hex.replace(/[^0-9a-fA-F]/g, "").slice(0, 6);
  return `0x${(cleaned || "5865f2").toLowerCase()}`;
}

export function generateBotProjectFiles(config: BotConfig): GeneratedFile[] {
  const colorInt = hexToIntLiteral(config.embedColor);
  const safeName = config.botName.trim() || "KotobaBridge";
  const safePrefix = config.prefix.trim() || "!";

  const packageJson = {
    name: safeName.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-discord-bot",
    version: "1.0.0",
    description: `Bot Discord penerjemah Bahasa Indonesia <-> Bahasa Jepang (${safeName})`,
    type: "module",
    scripts: {
      start: "node index.js",
      deploy: "node deploy-commands.js",
    },
    dependencies: {
      "@discordjs/voice": "^0.19.2",
      "@distube/ytdl-core": "^5.2.3",
      "@google/genai": "^2.4.0",
      "discord.js": "^14.29.0",
      dotenv: "^17.2.3",
      "libsodium-wrappers": "^0.9.0",
      opusscript: "^0.1.1",
    },
    engines: {
      node: ">=22.0.0",
    },
  };

  const glossaryJson = JSON.stringify(
    config.glossary.map(({ source, target, note }) => ({
      source,
      target,
      ...(note ? { note } : {}),
    })),
    null,
    2
  );

  const envExample = `# Token bot dari Discord Developer Portal -> Bot
DISCORD_TOKEN=

# Application ID (Client ID) dari Discord Developer Portal -> General Information
DISCORD_CLIENT_ID=

# Opsional: ID Server untuk pendaftaran slash command instan saat testing
DISCORD_GUILD_ID=

# API Key dari Google AI Studio (Gemini)
GEMINI_API_KEY=

# Opsional: Daftar ID channel untuk terjemahan otomatis tanpa prefix (pisahkan dengan koma)
AUTO_TRANSLATE_CHANNELS=${config.autoTranslateChannelIds}

# Opsional: Discord User ID pemilik/admin untuk ditag otomatis saat ada keluhan atau anggota bingung
DISCORD_OWNER_ID=${config.supportOwnerId}
`;

  const translatorJs = `import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const glossaryPath = path.resolve(process.cwd(), "glossary.json");
let glossary = [];
try {
  if (fs.existsSync(glossaryPath)) {
    glossary = JSON.parse(fs.readFileSync(glossaryPath, "utf8"));
  }
} catch {
  glossary = [];
}

const REGISTER_GUIDE = {
  casual: "Gunakan gaya santai/akrab (Jepang: Tameguchi / Plain form; Indonesia: santai natural untuk obrolan Discord).",
  polite: "Gunakan gaya sopan standar (Jepang: Teineigo です・ます; Indonesia: sopan dan ramah).",
  formal: "Gunakan gaya sangat formal (Jepang: Keigo; Indonesia: baku dan profesional).",
};

/**
 * Menerjemahkan teks Bahasa Indonesia <-> Bahasa Jepang dengan Gemini Interactions API.
 * @param {object} options
 * @param {string} options.text
 * @param {"auto"|"id-to-ja"|"ja-to-id"} [options.direction="auto"]
 * @param {"casual"|"polite"|"formal"} [options.register="${config.defaultRegister}"]
 */
export async function translateText({
  text,
  direction = "auto",
  register = "${config.defaultRegister}",
}) {
  const directionRule =
    direction === "id-to-ja"
      ? "Arah WAJIB: Bahasa Indonesia ('id') -> Bahasa Jepang ('ja')."
      : direction === "ja-to-id"
        ? "Arah WAJIB: Bahasa Jepang ('ja') -> Bahasa Indonesia ('id')."
        : "Deteksi otomatis apakah teks berbahasa Indonesia ('id') atau Jepang ('ja'), lalu terjemahkan ke bahasa pasangannya.";

  const glossaryBlock =
    glossary.length > 0
      ? "\\nGlosarium khusus server (WAJIB diikuti bila kata muncul):\\n" +
        glossary
          .map((g) => \`- "\${g.source}" -> "\${g.target}"\${g.note ? \` (\${g.note})\` : ""}\`)
          .join("\\n")
      : "";

  const systemInstruction = \`Kamu adalah ${safeName}, penerjemah Discord ahli Bahasa Indonesia <-> Bahasa Jepang.
\${directionRule}
\${REGISTER_GUIDE[register] || REGISTER_GUIDE.polite}
Pertahankan mention Discord (<@id>), channel (<#id>), URL, dan emoji standar.
\${glossaryBlock}
Kembalikan JSON sesuai skema.\`;

  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    input: text,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: "low" },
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
          "vocabulary",
        ],
      },
    },
    store: false,
  });

  if (!interaction.output_text) {
    throw new Error("Respons kosong dari Gemini API.");
  }
  return JSON.parse(interaction.output_text);
}

const PERSONALITY_GUIDE = {
  ramah: "Gaya bicara ramah, hangat, dan natural seperti host komunitas Indonesia–Jepang di Discord.",
  santai: "Gaya bicara santai, akrab, dan seru seperti teman main game di Discord.",
  sensei: "Gaya bicara tutor/sensei yang suportif dan suka menyelipkan ungkapan Jepang pendek beserta artinya.",
};

/**
 * Balasan AI percakapan natural tanpa perlu slash command.
 */
export async function chatWithBot({
  message,
  authorName = "Anggota",
  botName = "${safeName}",
  personality = "${config.chatPersonality}",
  register = "${config.defaultRegister}",
  history = [],
  calledByName = false,
}) {
  const historyBlock =
    history.length > 0
      ? "\\nKonteks obrolan terakhir:\\n" +
        history.map((h) => \`\${h.role === "assistant" ? botName : h.author}: \${h.content}\`).join("\\n")
      : "";
  const nameCallRule = calledByName
    ? \`\\nPengguna baru saja memanggil namamu (\${botName}, juga akrab dipanggil "Athi")! Balas langsung dengan cepat, ramah, dan natural dalam Bahasa Jepang (jika dia berbahasa Jepang, sertakan padanan Indonesia) atau dalam Bahasa Indonesia (jika dia berbahasa Indonesia / hanya memanggil namamu, sertakan 1 ungkapan Bahasa Jepang natural + romaji + arti Indonesia).\`
    : "";

  const systemInstruction = \`Kamu adalah \${botName}, teman AI dwibahasa Indonesia <-> Jepang di Discord.
\${PERSONALITY_GUIDE[personality] || PERSONALITY_GUIDE.ramah}
\${REGISTER_GUIDE[register] || REGISTER_GUIDE.polite}
Balas singkat (1-3 kalimat), hangat, dan natural tanpa menyuruh pengguna memakai slash command.
Jika pengguna bertanya terjemahan atau menulis dalam bahasa pasangan, isi bilingualPhrase, bilingualRomaji, dan bilingualMeaning.\${nameCallRule}\${historyBlock}
Kembalikan JSON sesuai skema.\`;

  const interaction = await ai.interactions.create({
    model: "gemini-helium",
    input: \`\${authorName}: \${message}\`,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: "low" },
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          reply: { type: "string" },
          reactionEmoji: { type: "string" },
          bilingualPhrase: { type: "string" },
          bilingualRomaji: { type: "string" },
          bilingualMeaning: { type: "string" },
        },
        required: ["reply", "reactionEmoji", "bilingualPhrase", "bilingualRomaji", "bilingualMeaning"],
      },
    },
    store: false,
  });

  if (!interaction.output_text) {
    throw new Error("Respons kosong dari Gemini API.");
  }
  return JSON.parse(interaction.output_text);
}
`;

  const deployCommandsJs = `import "dotenv/config";
import { ChannelType, PermissionFlagsBits, REST, Routes, SlashCommandBuilder } from "discord.js";

const commands = [
  new SlashCommandBuilder()
    .setName("tr")
    .setDescription("Terjemahkan otomatis Bahasa Indonesia <-> Bahasa Jepang")
    .addStringOption((opt) =>
      opt.setName("teks").setDescription("Teks yang ingin diterjemahkan").setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName("gaya")
        .setDescription("Tingkat kesopanan bahasa")
        .addChoices(
          { name: "Sopan (Teineigo)", value: "polite" },
          { name: "Santai (Tameguchi)", value: "casual" },
          { name: "Formal (Keigo)", value: "formal" }
        )
    ),
  new SlashCommandBuilder()
    .setName("id2ja")
    .setDescription("Terjemahkan Bahasa Indonesia ke Bahasa Jepang")
    .addStringOption((opt) =>
      opt.setName("teks").setDescription("Kalimat Bahasa Indonesia").setRequired(true)
    )
    .addStringOption((opt) =>
      opt
        .setName("gaya")
        .setDescription("Tingkat kesopanan")
        .addChoices(
          { name: "Sopan (Teineigo)", value: "polite" },
          { name: "Santai (Tameguchi)", value: "casual" },
          { name: "Formal (Keigo)", value: "formal" }
        )
    ),
  new SlashCommandBuilder()
    .setName("ja2id")
    .setDescription("Terjemahkan Bahasa Jepang ke Bahasa Indonesia")
    .addStringOption((opt) =>
      opt.setName("teks").setDescription("Kalimat Bahasa Jepang (Kanji/Kana/Romaji)").setRequired(true)
    ),${
      config.enableRoleCommands
        ? `
  new SlashCommandBuilder()
    .setName("role")
    .setDescription("Kelola role anggota server (Manage Roles)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
    .addSubcommand((sub) =>
      sub
        .setName("tambah")
        .setDescription("Berikan role kepada anggota")
        .addUserOption((opt) => opt.setName("anggota").setDescription("Anggota target").setRequired(true))
        .addRoleOption((opt) => opt.setName("role").setDescription("Role yang diberikan").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("hapus")
        .setDescription("Cabut role dari anggota")
        .addUserOption((opt) => opt.setName("anggota").setDescription("Anggota target").setRequired(true))
        .addRoleOption((opt) => opt.setName("role").setDescription("Role yang dicabut").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub.setName("daftar").setDescription("Tampilkan daftar role di server ini")
    ),`
        : ""
    }${
      config.enableMessageCommands
        ? `
  new SlashCommandBuilder()
    .setName("pesan")
    .setDescription("Kelola pesan di channel ini (Manage Messages)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addSubcommand((sub) =>
      sub
        .setName("hapus")
        .setDescription("Hapus pesan terbaru secara massal (1-100)")
        .addIntegerOption((opt) =>
          opt.setName("jumlah").setDescription("Jumlah pesan (1-100)").setMinValue(1).setMaxValue(100).setRequired(true)
        )
        .addUserOption((opt) =>
          opt.setName("anggota").setDescription("Opsional: hanya hapus pesan dari anggota ini")
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("pin")
        .setDescription("Sematkan (pin) pesan berdasarkan ID")
        .addStringOption((opt) => opt.setName("message_id").setDescription("ID pesan Discord").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("unpin")
        .setDescription("Lepas sematan (unpin) pesan berdasarkan ID")
        .addStringOption((opt) => opt.setName("message_id").setDescription("ID pesan Discord").setRequired(true))
    ),`
        : ""
    }${
      config.enableAdminCommands
        ? `
  new SlashCommandBuilder()
    .setName("admin")
    .setDescription("Perintah administrasi server (Administrator)")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand((sub) =>
      sub.setName("info").setDescription("Tampilkan ringkasan informasi server")
    )
    .addSubcommand((sub) =>
      sub
        .setName("pengumuman")
        .setDescription("Kirim pengumuman berbentuk embed ke channel")
        .addChannelOption((opt) =>
          opt.setName("channel").setDescription("Channel tujuan").addChannelTypes(ChannelType.GuildText).setRequired(true)
        )
        .addStringOption((opt) => opt.setName("judul").setDescription("Judul pengumuman").setRequired(true))
        .addStringOption((opt) => opt.setName("isi").setDescription("Isi pengumuman").setRequired(true))
    )
    .addSubcommand((sub) =>
      sub
        .setName("kunci")
        .setDescription("Kunci atau buka channel teks")
        .addChannelOption((opt) =>
          opt.setName("channel").setDescription("Channel target").addChannelTypes(ChannelType.GuildText).setRequired(true)
        )
        .addStringOption((opt) =>
          opt
            .setName("status")
            .setDescription("Pilih aksi")
            .setRequired(true)
            .addChoices(
              { name: "Kunci channel", value: "lock" },
              { name: "Buka channel", value: "unlock" }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("slowmode")
        .setDescription("Atur jeda slowmode di channel saat ini")
        .addIntegerOption((opt) =>
          opt.setName("detik").setDescription("Durasi detik (0-21600)").setMinValue(0).setMaxValue(21600).setRequired(true)
        )
    ),`
        : ""
    }${
      config.enableMusicCommands
        ? `
  new SlashCommandBuilder()
    .setName("play")
    .setDescription("Putar musik dari YouTube atau Spotify di voice channel")
    .addStringOption((opt) =>
      opt.setName("query").setDescription("Judul lagu, link YouTube, atau link Spotify").setRequired(true)
    ),
  new SlashCommandBuilder()
    .setName("music")
    .setDescription("Kontrol pemutar musik YouTube & Spotify")
    .addSubcommand((sub) =>
      sub
        .setName("play")
        .setDescription("Putar lagu/playlist dari YouTube atau Spotify")
        .addStringOption((opt) =>
          opt.setName("query").setDescription("Judul lagu atau link").setRequired(true)
        )
    )
    .addSubcommand((sub) => sub.setName("pause").setDescription("Jeda lagu saat ini"))
    .addSubcommand((sub) => sub.setName("resume").setDescription("Lanjutkan lagu yang dijeda"))
    .addSubcommand((sub) => sub.setName("skip").setDescription("Lewati lagu saat ini"))
    .addSubcommand((sub) => sub.setName("stop").setDescription("Hentikan musik dan keluar dari voice channel"))
    .addSubcommand((sub) => sub.setName("queue").setDescription("Lihat antrean musik"))
    .addSubcommand((sub) => sub.setName("nowplaying").setDescription("Lihat lagu yang sedang diputar"))
    .addSubcommand((sub) =>
      sub
        .setName("volume")
        .setDescription("Atur volume musik (1-200%)")
        .addIntegerOption((opt) =>
          opt.setName("persen").setDescription("Persentase volume").setMinValue(1).setMaxValue(200).setRequired(true)
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("loop")
        .setDescription("Atur mode loop")
        .addStringOption((opt) =>
          opt
            .setName("mode")
            .setDescription("Mode pengulangan")
            .setRequired(true)
            .addChoices(
              { name: "Nonaktif", value: "off" },
              { name: "Ulangi Lagu Ini", value: "track" },
              { name: "Ulangi Antrean", value: "queue" }
            )
        )
    )
    .addSubcommand((sub) =>
      sub
        .setName("join")
        .setDescription("Arahkan bot masuk ke voice channel manapun")
        .addChannelOption((opt) =>
          opt
            .setName("channel")
            .setDescription("Voice atau Stage channel tujuan (opsional)")
            .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
            .setRequired(false)
        )
    )
    .addSubcommand((sub) => sub.setName("leave").setDescription("Keluarkan bot dari voice channel"))
    .addSubcommand((sub) => sub.setName("shuffle").setDescription("Acak urutan antrean musik")),
  new SlashCommandBuilder()
    .setName("join")
    .setDescription("Masuk ke voice channel manapun")
    .addChannelOption((opt) =>
      opt
        .setName("channel")
        .setDescription("Pilih voice/stage channel tujuan (kosongkan untuk channel tempatmu berada)")
        .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("leave")
    .setDescription("Keluarkan bot dari voice channel saat ini"),`
        : ""
    }
].map((cmd) => cmd.toJSON());

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
const guildId = process.env.DISCORD_GUILD_ID;

if (!token || !clientId) {
  console.error("DISCORD_TOKEN dan DISCORD_CLIENT_ID wajib diisi di file .env");
  process.exit(1);
}

const rest = new REST({ version: "10" }).setToken(token);

try {
  console.log("Mendaftarkan slash commands...");
  const route = guildId
    ? Routes.applicationGuildCommands(clientId, guildId)
    : Routes.applicationCommands(clientId);

  await rest.put(route, { body: commands });
  console.log("Slash commands berhasil didaftarkan!");
} catch (err) {
  console.error("Gagal mendaftarkan slash commands:", err);
  process.exit(1);
}
`;

  const indexJs = `import "dotenv/config";
import {
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  MessageFlags,
  Partials,
  PermissionFlagsBits,
} from "discord.js";
import { chatWithBot, translateText } from "./translator.js";
import { handleMusicCommand } from "./music.js";

const CONFIG = {
  botName: ${JSON.stringify(safeName)},
  prefix: ${JSON.stringify(safePrefix)},
  defaultRegister: ${JSON.stringify(config.defaultRegister)},
  embedColor: ${colorInt},
  showRomaji: ${config.showRomaji},
  showHiragana: ${config.showHiragana},
  showNuance: ${config.showNuance},
  showVocabulary: ${config.showVocabulary},
  enableReactionFlags: ${config.enableReactionFlags},
  enableSlashCommands: ${config.enableSlashCommands},
  enableRoleCommands: ${config.enableRoleCommands},
  enableMessageCommands: ${config.enableMessageCommands},
  enableAdminCommands: ${config.enableAdminCommands},
  enableNaturalChat: ${config.enableNaturalChat},
  chatPersonality: ${JSON.stringify(config.chatPersonality)},
  autoEmojiReaction: ${config.autoEmojiReaction},
  enableAutoEscalation: ${config.enableAutoEscalation},
  supportOwnerId: ${JSON.stringify(config.supportOwnerId)},
  enableMusicCommands: ${config.enableMusicCommands},
  defaultMusicVolume: ${config.defaultMusicVolume},
};

const channelHistory = new Map();
const channelCooldown = new Map();
const AMBIENT_COOLDOWN_MS = 4000;

function recordHistory(channelId, entry) {
  const list = channelHistory.get(channelId) || [];
  list.push(entry);
  if (list.length > 8) list.splice(0, list.length - 8);
  channelHistory.set(channelId, list);
}

function detectComplaintOrConfusion(text) {
  if (/(?:^|\\s)(keluhan|komplain|error|eror|bug|rusak|bermasalah|kendala|masalah|gagal|macet|lemot|lag|disconnect|terputus|laporkan)(?:\\s|[!?.,]|$)|(?:tidak|nggak|gak|ga|belum)\\s+(?:bisa|jalan|nyala|berfungsi|muncul|terdengar)|(?:panggil|tag|hubungi)\\s+(?:admin|owner|mod|pemilik)|エラー|不具合|動かない/i.test(text)) {
    return "complaint";
  }
  if (/(?:^|\\s)(bingung|kurang\\s+jelas|tidak\\s+jelas|gak\\s+jelas|ga\\s+ngerti|gak\\s+ngerti|nggak\\s+ngerti|tidak\\s+ngerti|ga\\s+paham|gak\\s+paham|nggak\\s+paham|tidak\\s+paham|belum\\s+paham|gimana\\s+caranya|caranya\\s+gimana)(?:\\s|[!?.,]|$)|わからない|分からない/i.test(text)) {
    return "confused";
  }
  return null;
}

function isCalledByName(text, botUsername, displayName) {
  const lower = text.toLowerCase();
  const names = new Set(["kotoba", "kotobabridge", "athanasia", "アタナシア", "コトバ"]);
  for (const candidate of [botUsername, displayName, CONFIG.botName]) {
    const clean = (candidate || "").trim().toLowerCase();
    if (clean.length >= 2) names.add(clean);
  }
  for (const name of names) {
    if (lower.includes(name)) return true;
  }
  if (/(?:^|[^\\p{L}\\p{N}])ath[iy](?:$|[^\\p{L}\\p{N}])/iu.test(text) || text.includes("アティ")) {
    return true;
  }
  return false;
}

const CREATOR_USERNAME = "fajar_472";

function isAskingAboutCreator(text) {
  return /siapa\\s+(?:sih\\s+|ya\\s+)?(?:yang\\s+)?(?:membuat|buat|bikin|ciptakan|pencipta|pembuat|creator|developer|dev|owner|pemilik|tuan|bikinnya)(?:mu|nya|\\s+kamu|\\s+bot|\\s+athi|\\s+athanasia|\\s+kotoba)?|(?:pembuat|pencipta|creator|developer|dev)\\s+(?:kamu|mu|bot|athi|athanasia|kotoba)|who\\s+(?:made|created|built)\\s+(?:you|this\\s+bot|athi|athanasia)|誰が作|作者|製作者|開発者|作った人|生みの親/i.test(text);
}

async function resolveCreatorTarget(guild) {
  if (guild) {
    const findUser = (members) => {
      for (const m of members.values()) {
        if (m.user.username.toLowerCase() === CREATOR_USERNAME.toLowerCase()) return m;
      }
      return null;
    };
    const cached = findUser(guild.members.cache);
    if (cached) return { tag: \`<@\${cached.id}>\`, userId: cached.id };
    try {
      const fetched = await guild.members.fetch({ query: CREATOR_USERNAME, limit: 5 });
      const found = findUser(fetched);
      if (found) return { tag: \`<@\${found.id}>\`, userId: found.id };
    } catch {}
    const envOwner = (process.env.DISCORD_OWNER_ID || CONFIG.supportOwnerId || "").trim();
    if (/^\\d{15,22}$/.test(envOwner)) return { tag: \`<@\${envOwner}>\`, userId: envOwner };
  }
  return { tag: \`@\${CREATOR_USERNAME}\`, userId: null };
}

function shouldRespondProactively(text, botUsername, displayName) {
  if (isCalledByName(text, botUsername, displayName)) {
    return true;
  }
  return /(?:^|\\s)(halo|hai|hello|hi|pagi|siang|sore|malam|ohayo|konnichiwa|konbanwa|makasih|terima kasih|arigato|otsukare|apa kabar|lagi apa|tolong|bantu)(?:\\s|[!?.,]|$)|bahasa jepang|bahasa indonesia|artinya|terjemah|日本語|おはよう|こんにちは|ありがとう|\\?$/i.test(text);
}

const AUTO_CHANNELS = new Set(
  (process.env.AUTO_TRANSLATE_CHANNELS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean)
);

const FLAG_DIRECTION = {
  "🇯🇵": "id-to-ja",
  "🇮🇩": "ja-to-id",
};

function createTranslationEmbed(result, sourceText, requester) {
  const isToJa = result.targetLang === "ja";
  const embed = new EmbedBuilder()
    .setColor(CONFIG.embedColor)
    .setTitle(isToJa ? "Indonesia → Jepang" : "Jepang → Indonesia")
    .setDescription(result.translation);

  if (CONFIG.showRomaji && result.romaji) {
    embed.addFields({
      name: isToJa ? "Romaji" : "Bacaan (Romaji)",
      value: result.romaji,
      inline: false,
    });
  }

  if (CONFIG.showHiragana && result.readingHiragana && result.readingHiragana !== result.translation) {
    embed.addFields({
      name: "Hiragana",
      value: result.readingHiragana,
      inline: false,
    });
  }

  if (CONFIG.showNuance && result.nuanceNote) {
    embed.addFields({
      name: "Catatan Nuansa",
      value: result.nuanceNote,
      inline: false,
    });
  }

  if (CONFIG.showVocabulary && Array.isArray(result.vocabulary) && result.vocabulary.length > 0) {
    embed.addFields({
      name: "Kosakata Kunci",
      value: result.vocabulary
        .slice(0, 4)
        .map((v) => \`• **\${v.term}** (\${v.reading}) — \${v.meaning}\`)
        .join("\\n"),
      inline: false,
    });
  }

  if (sourceText) {
    embed.addFields({
      name: "Teks Asli",
      value: sourceText.length > 400 ? sourceText.slice(0, 400) + "…" : sourceText,
      inline: false,
    });
  }

  embed.setFooter({
    text: \`\${requester ? requester + " · " : ""}\${CONFIG.botName} · \${result.formalityLabel}\`,
  });

  return embed;
}

async function handleRoleCommand(interaction) {
  if (!interaction.guild) {
    await interaction.reply({ content: "Perintah ini hanya berlaku di dalam server.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (
    !interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles) &&
    !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
  ) {
    await interaction.reply({ content: "Kamu butuh izin **Manage Roles**.", flags: MessageFlags.Ephemeral });
    return;
  }
  const me = interaction.guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    await interaction.reply({ content: "Bot belum memiliki izin **Manage Roles**.", flags: MessageFlags.Ephemeral });
    return;
  }
  const sub = interaction.options.getSubcommand();
  if (sub === "daftar") {
    const roles = interaction.guild.roles.cache
      .filter((r) => r.id !== interaction.guild.id)
      .sort((a, b) => b.position - a.position)
      .first(25);
    const embed = new EmbedBuilder()
      .setColor(CONFIG.embedColor)
      .setTitle(\`Daftar Role (\${interaction.guild.roles.cache.size - 1})\`)
      .setDescription(roles.length ? roles.map((r) => \`• \${r} — \${r.members.size} anggota\`).join("\\n") : "Belum ada role.");
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }
  const role = interaction.options.getRole("role", true);
  if (role.managed || role.position >= me.roles.highest.position) {
    await interaction.reply({ content: "Role tidak dapat diubah karena posisi hierarki bot lebih rendah atau role dikelola sistem.", flags: MessageFlags.Ephemeral });
    return;
  }
  const user = interaction.options.getUser("anggota", true);
  const member = await interaction.guild.members.fetch(user.id);
  if (sub === "tambah") {
    await member.roles.add(role, \`Oleh \${interaction.user.tag}\`);
    await interaction.reply(\`Role **\${role.name}** berhasil ditambahkan ke **\${user.username}**.\`);
  } else {
    await member.roles.remove(role, \`Oleh \${interaction.user.tag}\`);
    await interaction.reply(\`Role **\${role.name}** berhasil dicabut dari **\${user.username}**.\`);
  }
}

async function handleMessageCommand(interaction) {
  if (!interaction.guild || !interaction.channel?.isTextBased() || interaction.channel.isDMBased()) {
    await interaction.reply({ content: "Hanya bisa dipakai di channel teks server.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (
    !interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages) &&
    !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
  ) {
    await interaction.reply({ content: "Kamu butuh izin **Manage Messages**.", flags: MessageFlags.Ephemeral });
    return;
  }
  const me = interaction.guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ManageMessages)) {
    await interaction.reply({ content: "Bot belum memiliki izin **Manage Messages**.", flags: MessageFlags.Ephemeral });
    return;
  }
  const sub = interaction.options.getSubcommand();
  if (sub === "hapus") {
    const jumlah = interaction.options.getInteger("jumlah", true);
    const anggota = interaction.options.getUser("anggota");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    if (anggota) {
      const fetched = await interaction.channel.messages.fetch({ limit: Math.min(jumlah * 2, 100) });
      const targets = fetched.filter((m) => m.author.id === anggota.id).first(jumlah);
      const deleted = await interaction.channel.bulkDelete(targets, true);
      await interaction.editReply(\`Berhasil menghapus **\${deleted.size}** pesan dari \${anggota.username}.\`);
    } else {
      const deleted = await interaction.channel.bulkDelete(jumlah, true);
      await interaction.editReply(\`Berhasil menghapus **\${deleted.size}** pesan terbaru.\`);
    }
    return;
  }
  const msgId = interaction.options.getString("message_id", true).trim();
  const target = await interaction.channel.messages.fetch(msgId);
  if (sub === "pin") {
    await target.pin();
    await interaction.reply({ content: \`Pesan \\\`\${msgId}\\\` berhasil di-pin.\`, flags: MessageFlags.Ephemeral });
  } else {
    await target.unpin();
    await interaction.reply({ content: \`Sematan pesan \\\`\${msgId}\\\` dilepas.\`, flags: MessageFlags.Ephemeral });
  }
}

async function handleAdminCommand(interaction) {
  if (!interaction.guild) {
    await interaction.reply({ content: "Hanya bisa dipakai di dalam server.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    await interaction.reply({ content: "Kamu butuh izin **Administrator**.", flags: MessageFlags.Ephemeral });
    return;
  }
  const sub = interaction.options.getSubcommand();
  if (sub === "info") {
    const g = interaction.guild;
    await interaction.reply({
      embeds: [
        new EmbedBuilder()
          .setColor(CONFIG.embedColor)
          .setTitle(g.name)
          .addFields(
            { name: "Anggota", value: String(g.memberCount), inline: true },
            { name: "Channel", value: String(g.channels.cache.size), inline: true },
            { name: "Role", value: String(g.roles.cache.size - 1), inline: true },
            { name: "Boost Level", value: \`Level \${g.premiumTier}\`, inline: true }
          ),
      ],
    });
    return;
  }
  if (sub === "pengumuman") {
    const ch = interaction.options.getChannel("channel", true);
    const judul = interaction.options.getString("judul", true);
    const isi = interaction.options.getString("isi", true);
    await ch.send({
      embeds: [
        new EmbedBuilder()
          .setColor(CONFIG.embedColor)
          .setTitle(judul)
          .setDescription(isi)
          .setFooter({ text: \`Oleh \${interaction.user.username}\` })
          .setTimestamp(),
      ],
    });
    await interaction.reply({ content: \`Pengumuman dikirim ke \${ch}.\`, flags: MessageFlags.Ephemeral });
    return;
  }
  if (sub === "kunci") {
    const ch = interaction.options.getChannel("channel", true);
    const isLock = interaction.options.getString("status", true) === "lock";
    await ch.permissionOverwrites.edit(interaction.guild.roles.everyone, {
      SendMessages: isLock ? false : null,
    });
    await interaction.reply(isLock ? \`Channel \${ch} berhasil **dikunci**.\` : \`Channel \${ch} berhasil **dibuka**.\`);
    return;
  }
  if (sub === "slowmode") {
    const detik = interaction.options.getInteger("detik", true);
    await interaction.channel.setRateLimitPerUser(detik);
    await interaction.reply(detik === 0 ? "Slowmode dinonaktifkan." : \`Slowmode diatur ke **\${detik} detik**.\`);
  }
}

function createClient(withMessageContent) {
  const intents = withMessageContent
    ? [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildMessageReactions,
      ]
    : [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.GuildVoiceStates,
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.GuildMessageReactions,
      ];

  const client = new Client({
    intents,
    partials: [Partials.Message, Partials.Channel, Partials.Reaction],
  });

  client.once(Events.ClientReady, (readyClient) => {
    console.log(
      withMessageContent
        ? \`[\${CONFIG.botName}] Aktif sebagai \${readyClient.user.tag} (mode penuh + AI interaktif)\`
        : \`[\${CONFIG.botName}] Aktif sebagai \${readyClient.user.tag} (mode slash + mention/DM AI — aktifkan Message Content Intent untuk respons otomatis di channel)\`
    );
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;

    try {
      if (CONFIG.enableSlashCommands && ["tr", "id2ja", "ja2id"].includes(interaction.commandName)) {
        const text = interaction.options.getString("teks", true);
        const register = interaction.options.getString("gaya") || CONFIG.defaultRegister;
        const direction =
          interaction.commandName === "id2ja"
            ? "id-to-ja"
            : interaction.commandName === "ja2id"
              ? "ja-to-id"
              : "auto";
        await interaction.deferReply();
        const result = await translateText({ text, direction, register });
        await interaction.editReply({
          embeds: [createTranslationEmbed(result, text, interaction.user.username)],
        });
      } else if (CONFIG.enableRoleCommands && interaction.commandName === "role") {
        await handleRoleCommand(interaction);
      } else if (CONFIG.enableMessageCommands && interaction.commandName === "pesan") {
        await handleMessageCommand(interaction);
      } else if (CONFIG.enableAdminCommands && interaction.commandName === "admin") {
        await handleAdminCommand(interaction);
      } else if (CONFIG.enableMusicCommands && ["play", "music", "join", "leave"].includes(interaction.commandName)) {
        await handleMusicCommand(interaction, CONFIG.defaultMusicVolume);
      }
    } catch (err) {
      console.error(err);
      const msg = "Terjadi kesalahan saat menjalankan perintah.";
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(msg).catch(() => undefined);
      } else {
        await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => undefined);
      }
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot) return;
    const rawContent = message.content.trim();
    if (!rawContent || !client.user) return;

    const cmdContent = rawContent
      .replace(new RegExp(\`^<@!?\${client.user.id}>\\\\s*\`), "")
      .trim();

    const trPrefix = \`\${CONFIG.prefix}tr \`;
    const jaPrefix = \`\${CONFIG.prefix}ja \`;
    const idPrefix = \`\${CONFIG.prefix}id \`;

    if (cmdContent.startsWith(jaPrefix) || cmdContent.startsWith(idPrefix) || cmdContent.startsWith(trPrefix)) {
      const direction = cmdContent.startsWith(jaPrefix)
        ? "id-to-ja"
        : cmdContent.startsWith(idPrefix)
          ? "ja-to-id"
          : "auto";
      const text = cmdContent.slice(CONFIG.prefix.length + 3).trim();
      if (!text) return;
      try {
        await message.channel.sendTyping?.().catch(() => undefined);
        const result = await translateText({ text, direction, register: CONFIG.defaultRegister });
        await message.reply({
          embeds: [createTranslationEmbed(result, text, message.author.username)],
          allowedMentions: { repliedUser: false },
        });
      } catch (err) {
        console.error("Gagal memproses prefix:", err);
      }
      return;
    }

    if (CONFIG.enableMusicCommands && message.guild) {
      const p = CONFIG.prefix.toLowerCase();
      const lower = cmdContent.toLowerCase();
      if (lower === \`\${p}join\` || lower.startsWith(\`\${p}join \`)) {
        const arg = cmdContent.slice(p.length + 4).trim();
        const freshMember = await message.guild.members.fetch(message.author.id).catch(() => message.member);
        let vc = freshMember?.voice?.channel ?? null;
        if (arg) {
          const cleanId = arg.replace(/[<#>]/g, "").trim();
          const byId = message.guild.channels.cache.get(cleanId);
          const byName = message.guild.channels.cache.find((ch) => ch.isVoiceBased() && ch.name.toLowerCase().includes(arg.toLowerCase()));
          vc = (byId?.isVoiceBased() ? byId : null) || (byName?.isVoiceBased() ? byName : null);
        }
        if (!vc) {
          await message.reply(\`Masuk ke voice channel terlebih dahulu lalu ketik \\\`\${CONFIG.prefix}join\\\`, atau sebutkan nama/ID channel.\`);
          return;
        }
        const fakeInteraction = {
          guildId: message.guild.id,
          guild: message.guild,
          member: freshMember,
          commandName: "join",
          options: { getChannel: () => vc },
          reply: (payload) => message.reply(payload),
        };
        await handleMusicCommand(fakeInteraction, CONFIG.defaultMusicVolume);
        return;
      }
      if (lower === \`\${p}leave\` || lower === \`\${p}stop\`) {
        const fakeInteraction = {
          guildId: message.guild.id,
          guild: message.guild,
          commandName: "leave",
          options: { getSubcommand: () => "stop" },
          reply: (payload) => message.reply(payload),
        };
        await handleMusicCommand(fakeInteraction, CONFIG.defaultMusicVolume);
        return;
      }
    }

    if (!CONFIG.enableNaturalChat) return;

    const isDM = !message.guild;
    const isMentioned = message.mentions.has(client.user.id);
    const isReplyToBot =
      message.reference?.messageId != null &&
      message.mentions.repliedUser?.id === client.user.id;
    const isAutoChannel = AUTO_CHANNELS.has(message.channelId);
    const cleanText = rawContent.replace(new RegExp(\`<@!?\${client.user.id}>\`, "g"), "").trim() || "Halo!";
    const botDisplayName = message.guild?.members.me?.displayName || null;
    const calledByName = withMessageContent && isCalledByName(cleanText, client.user.username, botDisplayName);
    if (withMessageContent && isAskingAboutCreator(cleanText)) {
      const creator = await resolveCreatorTarget(message.guild);
      const isJa = /[\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9faf]/.test(cleanText);
      const replyContent = isJa
        ? \`私（アティ）を作ってくれたのは \${creator.tag} さんです！😊\`
        : \`Yang membuatku (Athi) adalah \${creator.tag}! 😊\`;
      await message.reply({
        content: replyContent,
        allowedMentions: { users: creator.userId ? [creator.userId] : [], repliedUser: true },
      });
      await message.react("😊").catch(() => undefined);
      return;
    }
    const escMatch = CONFIG.enableAutoEscalation && message.guild ? detectComplaintOrConfusion(cleanText) : null;
    const isProactive =
      withMessageContent &&
      (calledByName || Boolean(escMatch) || shouldRespondProactively(cleanText, client.user.username, botDisplayName));

    if (!isDM && !isMentioned && !isReplyToBot && !isAutoChannel && !isProactive) return;

    if (!isDM && !isMentioned && !isReplyToBot && !isAutoChannel && !calledByName && !escMatch) {
      const last = channelCooldown.get(message.channelId) || 0;
      if (Date.now() - last < AMBIENT_COOLDOWN_MS) return;
      channelCooldown.set(message.channelId, Date.now());
    }

    try {
      await message.channel.sendTyping?.().catch(() => undefined);
      const history = channelHistory.get(message.channelId) || [];
      const res = await chatWithBot({
        message: cleanText,
        authorName: message.author.username,
        botName: client.user.username,
        personality: CONFIG.chatPersonality,
        register: CONFIG.defaultRegister,
        history,
        calledByName,
      });

      recordHistory(message.channelId, { role: "user", author: message.author.username, content: cleanText });
      recordHistory(message.channelId, { role: "assistant", author: client.user.username, content: res.reply });

      const embeds = [];
      if (res.bilingualPhrase) {
        const card = new EmbedBuilder().setColor(CONFIG.embedColor).setDescription(\`**\${res.bilingualPhrase}**\`);
        if (res.bilingualRomaji) card.addFields({ name: "Romaji", value: res.bilingualRomaji });
        if (res.bilingualMeaning) card.addFields({ name: "Arti", value: res.bilingualMeaning });
        embeds.push(card);
      }
      let replyContent = res.reply;
      const allowedUsers = [];
      const esc = CONFIG.enableAutoEscalation && message.guild ? detectComplaintOrConfusion(cleanText) : null;
      const ownerId = process.env.DISCORD_OWNER_ID || CONFIG.supportOwnerId || message.guild?.ownerId || "";
      if (esc && ownerId && ownerId !== message.author.id) {
        allowedUsers.push(ownerId);
        replyContent = \`\${res.reply}\\n\\nMohon bantuannya <@\${ownerId}>\`;
        embeds.push(
          new EmbedBuilder()
            .setColor(esc === "complaint" ? 0xd97706 : CONFIG.embedColor)
            .setTitle(esc === "complaint" ? "Laporan Keluhan" : "Butuh Bantuan / Penjelasan")
            .setDescription(\`Anggota **\${message.author.username}** membutuhkan bantuan.\`)
        );
      }
      if (CONFIG.autoEmojiReaction && res.reactionEmoji) {
        await message.react(res.reactionEmoji).catch(() => undefined);
      }
      await message.reply({ content: replyContent, embeds, allowedMentions: { users: allowedUsers, repliedUser: false } });
    } catch (err) {
      console.error("Gagal membalas obrolan AI:", err?.message || err);
      if (calledByName || isMentioned || isDM || isReplyToBot) {
        const isJa = /[\\u3040-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9faf]/.test(cleanText);
        const msg = /429|rate limit|quota/i.test(String(err?.message || err))
          ? (isJa
              ? "はい、アティですよ！今AIの1日の無料上限に達しているため、リセット後にまた話しかけてくださいね。"
              : "Iya, Athi dengar kok! Maaf, kuota harian AI sedang penuh jadi aku belum bisa jawab pertanyaan bebas dulu sampai reset.")
          : (isJa
              ? "ごめんなさい、少し接続が不安定みたいです。もう一度呼んでみてくださいね。"
              : "Iya, Athi di sini! Maaf ada kendala sementara saat menghubungi AI — coba panggil lagi sebentar ya.");
        await message.react("👋").catch(() => undefined);
        await message.reply({ content: msg, allowedMentions: { users: [], repliedUser: true } }).catch(() => undefined);
      }
    }
  });

  if (withMessageContent) {

    if (CONFIG.enableReactionFlags) {
      client.on(Events.MessageReactionAdd, async (reaction, user) => {
        if (user.bot) return;
        const direction = FLAG_DIRECTION[reaction.emoji.name];
        if (!direction) return;

        try {
          const fullReaction = reaction.partial ? await reaction.fetch() : reaction;
          const msg = fullReaction.message.partial
            ? await fullReaction.message.fetch()
            : fullReaction.message;
          const text = msg.content.trim();
          if (!text) return;

          const result = await translateText({
            text,
            direction,
            register: CONFIG.defaultRegister,
          });
          await msg.reply({
            embeds: [createTranslationEmbed(result, "", \`Diminta \${user.username}\`)],
            allowedMentions: { repliedUser: false },
          });
        } catch (err) {
          console.error("Gagal menerjemahkan via reaksi:", err);
        }
      });
    }
  }

  return client;
}

if (!process.env.DISCORD_TOKEN) {
  console.error("DISCORD_TOKEN belum diisi di file .env");
  process.exit(1);
}

async function start() {
  const fullClient = createClient(true);
  try {
    await fullClient.login(process.env.DISCORD_TOKEN);
  } catch (err) {
    await fullClient.destroy().catch(() => undefined);
    if (String(err?.message || err).toLowerCase().includes("disallowed intents")) {
      console.warn(
        \`[\${CONFIG.botName}] Message Content Intent belum diaktifkan di Discord Developer Portal. Menjalankan dalam mode slash commands...\`
      );
      const fallbackClient = createClient(false);
      await fallbackClient.login(process.env.DISCORD_TOKEN);
      return;
    }
    throw err;
  }
}

start();
`;

  const musicJs = `import {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
} from "@discordjs/voice";
import { Quality, Ytdl, parsePlaylistId, parseVideoId } from "@distube/ytdl-core";
import { ChannelType, EmbedBuilder, PermissionFlagsBits } from "discord.js";
import { Readable } from "node:stream";

const yt = new Ytdl();
const queues = new Map();
const MAX_PLAYLIST_TRACKS = 25;

function formatDuration(sec) {
  if (!sec || !Number.isFinite(sec)) return "LIVE";
  const t = Math.floor(sec);
  const m = Math.floor(t / 60);
  const s = t % 60;
  return \`\${m}:\${String(s).padStart(2, "0")}\`;
}

function parseSpotifyTarget(raw) {
  const uri = raw.trim().match(/^spotify:(track|playlist|album):([a-zA-Z0-9]{10,32})$/);
  if (uri) return { kind: uri[1], id: uri[2] };
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== "https:" || u.hostname.toLowerCase() !== "open.spotify.com") return null;
    const m = u.pathname.match(/^(?:\\/intl-[a-z-]+)?\\/(track|playlist|album)\\/([a-zA-Z0-9]{10,32})(?:\\/|$)/);
    return m ? { kind: m[1], id: m[2] } : null;
  } catch {
    return null;
  }
}

async function fetchSpotify(target, requestedBy) {
  const embedUrl = \`https://open.spotify.com/embed/\${target.kind}/\${target.id}\`;
  const canonical = \`https://open.spotify.com/\${target.kind}/\${target.id}\`;
  const res = await fetch(embedUrl);
  if (res.ok) {
    const html = await res.text();
    const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\\s\\S]*?)<\\/script>/);
    if (match?.[1]) {
      const entity = JSON.parse(match[1])?.props?.pageProps?.state?.data?.entity;
      const thumb = entity?.coverArt?.sources?.[0]?.url || entity?.visualIdentity?.image?.[0]?.url || "";
      if (target.kind === "track" && entity) {
        const title = entity.title || entity.name || "";
        const artist = entity.artists?.map((a) => a.name).join(", ") || entity.subtitle || "Spotify";
        const previewUrl = entity.audioPreview?.url || "";
        if (title && previewUrl.startsWith("https://p.scdn.co/mp3-preview/")) {
          return {
            source: "spotify",
            tracks: [{
              title, artist, thumbnail: thumb,
              durationLabel: "0:30 (Preview)",
              source: "spotify", originalUrl: canonical,
              previewUrl, requestedBy,
            }],
          };
        }
      }
      if (Array.isArray(entity?.trackList) && entity.trackList.length) {
        const tracks = entity.trackList
          .slice(0, MAX_PLAYLIST_TRACKS)
          .map((t) => ({
            title: t.title || "Lagu Spotify",
            artist: t.subtitle || "Spotify",
            thumbnail: thumb,
            durationLabel: "0:30 (Preview)",
            source: "spotify", originalUrl: canonical,
            previewUrl: t.audioPreview?.url || "",
            requestedBy,
          }))
          .filter((t) => t.previewUrl.startsWith("https://p.scdn.co/mp3-preview/"));
        if (tracks.length) {
          return {
            source: "spotify",
            playlistTitle: entity.name || entity.title || "Playlist Spotify",
            tracks,
          };
        }
      }
    }
  }
  throw new Error("Preview audio Spotify tidak tersedia untuk link tersebut. Coba lagu/playlist publik lain.");
}

async function resolveTracks(query, requestedBy) {
  const sp = parseSpotifyTarget(query);
  if (!sp) {
    throw new Error("Mode musik khusus Spotify (tanpa login). Tempel link lagu, album, atau playlist open.spotify.com/...");
  }
  return fetchSpotify(sp, requestedBy);
}

function getGuildQueue(guildId, defaultVolume = 80) {
  if (!queues.has(guildId)) {
    const player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Pause } });
    const state = {
      connection: null, player, resource: null,
      current: null, tracks: [], volume: defaultVolume,
      loop: "off", textChannel: null,
    };
    player.on(AudioPlayerStatus.Idle, () => {
      if (state.current && state.loop === "track") state.tracks.unshift(state.current);
      else if (state.current && state.loop === "queue") state.tracks.push(state.current);
      state.current = null;
      void playNext(guildId, state);
    });
    queues.set(guildId, state);
  }
  return queues.get(guildId);
}

async function playNext(guildId, state) {
  const next = state.tracks.shift();
  if (!next) {
    state.current = null;
    setTimeout(() => {
      if (!state.current && state.connection) {
        state.connection.destroy();
        queues.delete(guildId);
      }
    }, 120000);
    return;
  }
  if (!next.previewUrl?.startsWith("https://p.scdn.co/mp3-preview/")) {
    return playNext(guildId, state);
  }
  const res = await fetch(next.previewUrl);
  if (!res.ok || !res.body) {
    return playNext(guildId, state);
  }
  const resource = createAudioResource(Readable.fromWeb(res.body), {
    inputType: StreamType.Arbitrary,
    inlineVolume: true,
  });
  resource.volume?.setVolume(state.volume / 100);
  state.current = next;
  state.resource = resource;
  state.player.play(resource);
}

export async function handleMusicCommand(interaction, defaultVolume = 80) {
  const guildId = interaction.guildId;
  const sub =
    interaction.commandName === "play"
      ? "play"
      : interaction.commandName === "join"
        ? "join"
        : interaction.commandName === "leave"
          ? "stop"
          : interaction.options.getSubcommand();
  const state = getGuildQueue(guildId, defaultVolume);

  if (sub === "join") {
    const selected = interaction.options.getChannel("channel", false);
    let vc = interaction.member?.voice?.channel ?? null;
    if (
      selected &&
      (selected.type === ChannelType.GuildVoice || selected.type === ChannelType.GuildStageVoice)
    ) {
      const fetched = await interaction.guild.channels.fetch(selected.id).catch(() => null);
      if (fetched?.isVoiceBased()) vc = fetched;
    }
    if (!vc) {
      await interaction.reply("Pilih voice channel pada opsi \`channel\` atau masuk ke voice channel terlebih dahulu.");
      return;
    }
    const me = interaction.guild.members.me;
    if (me && !vc.permissionsFor(me)?.has(PermissionFlagsBits.Connect)) {
      await interaction.reply(\`Bot tidak memiliki izin **Connect** di **\${vc.name}**.\`);
      return;
    }
    if (state.connection) state.connection.destroy();
    state.connection = joinVoiceChannel({
      channelId: vc.id, guildId,
      adapterCreator: vc.guild.voiceAdapterCreator,
      selfDeaf: true,
    });
    state.connection.on(VoiceConnectionStatus.Disconnected, () => {
      state.connection?.destroy();
      queues.delete(guildId);
    });
    state.connection.subscribe(state.player);
    await entersState(state.connection, VoiceConnectionStatus.Ready, 15000);
    await interaction.reply(\`Bot berhasil masuk ke voice channel **\${vc.name}** (<#\${vc.id}>).\`);
    return;
  }

  if (sub === "play") {
    let vc = interaction.member?.voice?.channel ?? null;
    if (!vc && state.connection?.joinConfig?.channelId) {
      const fetched = await interaction.guild.channels.fetch(state.connection.joinConfig.channelId).catch(() => null);
      if (fetched?.isVoiceBased()) vc = fetched;
    }
    if (!vc) {
      await interaction.reply("Masuk ke voice channel terlebih dahulu, atau panggil bot dengan \`/join <channel>\`.");
      return;
    }
    const me = interaction.guild.members.me;
    if (me && (!vc.permissionsFor(me)?.has(PermissionFlagsBits.Connect) || !vc.permissionsFor(me)?.has(PermissionFlagsBits.Speak))) {
      await interaction.reply("Bot memerlukan izin **Connect** dan **Speak** di voice channel tersebut.");
      return;
    }
    await interaction.deferReply();
    const query = interaction.options.getString("query", true);
    const resolved = await resolveTracks(query, interaction.user.username);
    state.textChannel = interaction.channel;

    if (!state.connection) {
      state.connection = joinVoiceChannel({
        channelId: vc.id, guildId,
        adapterCreator: vc.guild.voiceAdapterCreator,
        selfDeaf: true,
      });
      state.connection.on(VoiceConnectionStatus.Disconnected, () => {
        state.connection?.destroy();
        queues.delete(guildId);
      });
      state.connection.subscribe(state.player);
      await entersState(state.connection, VoiceConnectionStatus.Ready, 15000);
    }

    const wasIdle = !state.current;
    state.tracks.push(...resolved.tracks);
    if (wasIdle) await playNext(guildId, state);

    const track = resolved.tracks[0];
    const embed = new EmbedBuilder()
      .setColor(resolved.source === "spotify" ? 0x1db954 : ${colorInt})
      .setTitle(resolved.playlistTitle ? \`Playlist Ditambahkan (\${resolved.tracks.length} lagu)\` : wasIdle ? "Sedang Diputar" : "Ditambahkan ke Antrean")
      .setDescription(resolved.playlistTitle || \`**[\${track.title}](\${track.originalUrl})**\\n\${track.artist}\`);
    if (track?.thumbnail) embed.setThumbnail(track.thumbnail);
    await interaction.editReply({ embeds: [embed] });
    return;
  }

  if (sub === "skip") {
    state.player.stop(true);
    await interaction.reply("Melewati lagu saat ini.");
  } else if (sub === "pause") {
    state.player.pause(true);
    await interaction.reply("Musik dijeda.");
  } else if (sub === "resume") {
    state.player.unpause();
    await interaction.reply("Musik dilanjutkan.");
  } else if (sub === "stop") {
    state.tracks = [];
    state.current = null;
    state.player.stop(true);
    state.connection?.destroy();
    queues.delete(guildId);
    await interaction.reply("Musik dihentikan dan bot keluar dari voice channel.");
  } else if (sub === "volume") {
    const vol = interaction.options.getInteger("persen", true);
    state.volume = vol;
    state.resource?.volume?.setVolume(vol / 100);
    await interaction.reply(\`Volume diatur ke **\${vol}%**.\`);
  } else if (sub === "loop") {
    state.loop = interaction.options.getString("mode", true);
    await interaction.reply(\`Mode loop: **\${state.loop}**.\`);
  } else if (sub === "shuffle") {
    for (let i = state.tracks.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [state.tracks[i], state.tracks[j]] = [state.tracks[j], state.tracks[i]];
    }
    await interaction.reply("Antrean musik berhasil diacak.");
  } else if (sub === "nowplaying") {
    await interaction.reply(state.current ? \`Sedang diputar: **\${state.current.title}** (\${state.current.durationLabel})\` : "Tidak ada lagu yang sedang diputar.");
  } else if (sub === "queue") {
    const list = state.tracks.slice(0, 10).map((t, i) => \`\${i + 1}. \${t.title} (\${t.durationLabel})\`).join("\\n");
    await interaction.reply(state.current ? \`**Sekarang:** \${state.current.title}\\n\${list}\` : "Antrean kosong.");
  }
}
`;

  const readmeMd = `# ${safeName} — Bot Discord Penerjemah Indonesia ↔ Jepang, Musik & Moderasi

Bot Discord siap pakai menggunakan **discord.js v14**, **@discordjs/voice**, dan **Gemini API** untuk menerjemahkan Bahasa Indonesia ↔ Bahasa Jepang, berinteraksi secara natural, memutar musik dari **YouTube & Spotify**, serta mengelola role, pesan, dan administrasi server.

## Fitur Aktif
- **Obrolan AI Alami** tanpa perlu slash command (mention, DM, balasan, dan sapaan otomatis)
- **Auto-detect** Indonesia ↔ Jepang di channel yang ditentukan (\`AUTO_TRANSLATE_CHANNELS\`)
- **Slash Commands Terjemahan**: \`/tr\`, \`/id2ja\`, \`/ja2id\` dengan pilihan gaya bahasa (Santai / Sopan / Formal)
- **Pemutar Musik YouTube & Spotify**: \`/join [channel]\`, \`/leave\`, \`/play\`, \`/music join|leave|play|pause|resume|skip|stop|queue|nowplaying|volume|loop|shuffle\`
- **Manage Roles**: \`/role tambah\`, \`/role hapus\`, \`/role daftar\`
- **Manage Messages**: \`/pesan hapus\`, \`/pesan pin\`, \`/pesan unpin\`
- **Administrator**: \`/admin info\`, \`/admin pengumuman\`, \`/admin kunci\`, \`/admin slowmode\`
- **Prefix Commands**: \`${safePrefix}tr\`, \`${safePrefix}ja\`, \`${safePrefix}id\`
- **Reaksi Bendera**: Klik 🇯🇵 untuk terjemahkan ke Jepang, atau 🇮🇩 untuk terjemahkan ke Indonesia
- **Glosarium Khusus**: Edit file \`glossary.json\` untuk istilah unik servermu

## Langkah Menjalankan (Lokal / VPS / Railway)
1. Pastikan **Node.js >= 22** dan **FFmpeg** terpasang.
2. Instal dependensi:
   \`\`\`bash
   npm install
   \`\`\`
3. Salin \`.env.example\` menjadi \`.env\`, lalu isi \`DISCORD_TOKEN\`, \`DISCORD_CLIENT_ID\`, dan \`GEMINI_API_KEY\`.
4. Di **Discord Developer Portal → Bot**, aktifkan **Message Content Intent** (agar fitur respons otomatis di channel aktif).
5. Undang bot menggunakan izin **Connect & Speak** (musik), **Manage Roles**, **Manage Messages**, dan/atau **Administrator** sesuai kebutuhan.
6. Daftarkan slash commands:
   \`\`\`bash
   npm run deploy
   \`\`\`
7. Jalankan bot:
   \`\`\`bash
   npm start
   \`\`\`
`;

  return [
    {
      path: "index.js",
      language: "javascript",
      description: "Entry point utama bot Discord (slash commands, obrolan AI, musik, prefix, reaksi bendera).",
      content: indexJs,
    },
    {
      path: "music.js",
      language: "javascript",
      description: "Modul pemutar musik Discord Voice dengan dukungan YouTube (video/playlist) dan Spotify (track/playlist/album).",
      content: musicJs,
    },
    {
      path: "translator.js",
      language: "javascript",
      description: "Modul penerjemah dan obrolan AI Gemini Interactions API lengkap dengan dukungan glosarium dan register.",
      content: translatorJs,
    },
    {
      path: "deploy-commands.js",
      language: "javascript",
      description: "Script sekali jalan untuk mendaftarkan slash commands ke Discord.",
      content: deployCommandsJs,
    },
    {
      path: "glossary.json",
      language: "json",
      description: "Kamus istilah khusus server yang ikut diteruskan ke prompt penerjemah.",
      content: glossaryJson,
    },
    {
      path: "package.json",
      language: "json",
      description: "Manifest Node.js dan daftar dependensi discord.js, @discordjs/voice, ytdl-core, serta @google/genai.",
      content: JSON.stringify(packageJson, null, 2),
    },
    {
      path: ".env.example",
      language: "env",
      description: "Template environment variables. Salin menjadi .env dan isi token milikmu.",
      content: envExample,
    },
    {
      path: "README.md",
      language: "markdown",
      description: "Panduan singkat instalasi dan cara menjalankan bot.",
      content: readmeMd,
    },
  ];
}
