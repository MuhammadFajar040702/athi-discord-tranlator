import {
  ChannelType,
  Client,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  MessageFlags,
  Partials,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
} from "discord.js";
import type {
  ChatInputCommandInteraction,
  GuildMember,
  MessageReaction,
  PartialMessageReaction,
  Role,
  TextChannel,
} from "discord.js";
import { chatWithBot, translateIdJa } from "./translator.ts";
import type {
  ChatHistoryItem,
  TranslationDirection,
  TranslationRegister,
  TranslationResult,
} from "./translator.ts";
import fs from "node:fs";
import path from "node:path";
import {
  buildNowPlayingEmbed,
  handleMusicSlashCommand,
  musicManager,
} from "./musicPlayer.ts";
import { setVoiceCommandHandler } from "./voiceListener.ts";

const channelHistory = new Map<string, ChatHistoryItem[]>();
const channelCooldown = new Map<string, number>();
const escalationCooldown = new Map<string, number>();
const AMBIENT_COOLDOWN_MS = 4000;
const ESCALATION_COOLDOWN_MS = 30_000;

const SUPPORT_STORE_PATH = path.resolve(process.cwd(), "data", "support-targets.json");
const supportTargets = new Map<string, string>();

function loadSupportTargets() {
  try {
    if (!fs.existsSync(SUPPORT_STORE_PATH)) return;
    const raw = JSON.parse(fs.readFileSync(SUPPORT_STORE_PATH, "utf8")) as Record<string, unknown>;
    for (const [guildId, userId] of Object.entries(raw)) {
      if (/^\d{15,22}$/.test(guildId) && typeof userId === "string" && /^\d{15,22}$/.test(userId)) {
        supportTargets.set(guildId, userId);
      }
    }
  } catch {
    // Ignore corrupted or missing file
  }
}

function saveSupportTarget(guildId: string, userId: string) {
  supportTargets.set(guildId, userId);
  try {
    const dir = path.dirname(SUPPORT_STORE_PATH);
    fs.mkdirSync(dir, { recursive: true });
    const obj: Record<string, string> = {};
    for (const [g, u] of supportTargets.entries()) {
      obj[g] = u;
    }
    fs.writeFileSync(SUPPORT_STORE_PATH, JSON.stringify(obj, null, 2), "utf8");
  } catch {
    // Keep in memory if filesystem write fails
  }
}

loadSupportTargets();

function resolveSupportTargetId(guildId: string, fallbackOwnerId: string | null): string | null {
  const custom = supportTargets.get(guildId);
  if (custom && /^\d{15,22}$/.test(custom)) return custom;
  const envOwner = process.env.DISCORD_OWNER_ID?.trim() ?? "";
  if (/^\d{15,22}$/.test(envOwner)) return envOwner;
  if (fallbackOwnerId && /^\d{15,22}$/.test(fallbackOwnerId)) return fallbackOwnerId;
  return null;
}

function detectComplaintOrConfusion(content: string): "complaint" | "confused" | null {
  const complaintPattern =
    /(?:^|\s)(keluhan|komplain|complaint|error|eror|bug|rusak|bermasalah|kendala|masalah|gagal|macet|lemot|lag|disconnect|terputus|kecewa|parah|jelek|rusak|report|laporkan)(?:\s|[!?.,]|$)|(?:tidak|nggak|gak|ga|tak|belum)\s+(?:bisa|jalan|nyala|berfungsi|muncul|terdengar|keluar|kedengeran)|(?:suaranya|lagunya|botnya|bot\s+nya)\s+(?:error|eror|mati|diam|hilang|macet|lag|gak\s+bisa|nggak\s+bisa|tidak\s+bisa)|(?:panggil|tag|hubungi)\s+(?:admin|owner|mod|moderator|pemilik)|エラー|不具合|動かない|聞こえない|困った|管理人/i;

  if (complaintPattern.test(content)) {
    return "complaint";
  }

  const confusedPattern =
    /(?:^|\s)(bingung|mumet|pusing|kurang\s+jelas|tidak\s+jelas|gak\s+jelas|ga\s+jelas|nggak\s+jelas|gimana\s+sih|gimana\s+caranya|bagaimana\s+caranya|caranya\s+gimana|maksudnya\s+apa|kok\s+bisa|ga\s+ngerti|gak\s+ngerti|nggak\s+ngerti|tidak\s+ngerti|g\s+ngerti|ga\s+paham|gak\s+paham|nggak\s+paham|tidak\s+paham|belum\s+paham|belum\s+ngerti|tidak\s+tahu|gak\s+tahu|ga\s+tahu|nggak\s+tahu|ada\s+yang\s+bisa\s+bantu)(?:\s|[!?.,]|$)|わからない|分からない|意味がわから|使い方がわから|どうすれば/i;

  if (confusedPattern.test(content)) {
    return "confused";
  }

  return null;
}

function recordHistory(channelId: string, item: ChatHistoryItem) {
  if (channelHistory.size > 200 && !channelHistory.has(channelId)) {
    const firstKey = channelHistory.keys().next().value;
    if (firstKey) channelHistory.delete(firstKey);
  }
  const existing = channelHistory.get(channelId) ?? [];
  existing.push(item);
  if (existing.length > 8) {
    existing.splice(0, existing.length - 8);
  }
  channelHistory.set(channelId, existing);
}

function isCalledByName(
  content: string,
  botUsername: string,
  displayName?: string | null
): boolean {
  const lower = content.toLowerCase();
  const candidates = new Set<string>([
    "kotoba",
    "kotobabridge",
    "athanasia",
    "アタナシア",
    "コトバ",
  ]);
  const usernameLower = botUsername.trim().toLowerCase();
  if (usernameLower.length >= 2) {
    candidates.add(usernameLower);
  }
  const displayLower = displayName?.trim().toLowerCase() ?? "";
  if (displayLower.length >= 2) {
    candidates.add(displayLower);
  }
  for (const name of candidates) {
    if (lower.includes(name)) return true;
  }
  // Word-boundary check for short nicknames "athi" / "athy" (e.g., "hai athi", "athi?", "アティ")
  if (/(?:^|[^\p{L}\p{N}])ath[iy](?:$|[^\p{L}\p{N}])/iu.test(content) || content.includes("アティ")) {
    return true;
  }
  return false;
}

const CREATOR_USERNAME = "fajar_472";

function isAskingAboutCreator(content: string): boolean {
  const pattern =
    /siapa\s+(?:sih\s+|ya\s+)?(?:yang\s+)?(?:membuat|buat|bikin|ciptakan|pencipta|pembuat|creator|developer|dev|owner|pemilik|tuan|bikinnya)(?:mu|nya|\s+kamu|\s+bot|\s+athi|\s+athanasia|\s+kotoba)?|(?:pembuat|pencipta|creator|developer|dev)\s+(?:kamu|mu|bot|athi|athanasia|kotoba)|who\s+(?:made|created|built)\s+(?:you|this\s+bot|athi|athanasia)|誰が作|作者|製作者|開発者|作った人|生みの親/i;
  return pattern.test(content);
}

async function resolveCreatorTarget(
  guild: {
    id: string;
    members: {
      cache: Map<string, GuildMember>;
      fetch: (options: { query: string; limit: number }) => Promise<Map<string, GuildMember>>;
    };
  } | null
): Promise<{ tag: string; userId: string | null }> {
  if (guild) {
    const matchInMap = (members: Map<string, GuildMember>): GuildMember | undefined => {
      for (const member of members.values()) {
        if (member.user.username.toLowerCase() === CREATOR_USERNAME.toLowerCase()) {
          return member;
        }
      }
      return undefined;
    };

    const cached = matchInMap(guild.members.cache);
    if (cached) {
      return { tag: `<@${cached.id}>`, userId: cached.id };
    }

    try {
      const fetched = await guild.members.fetch({ query: CREATOR_USERNAME, limit: 5 });
      const found = matchInMap(fetched);
      if (found) {
        return { tag: `<@${found.id}>`, userId: found.id };
      }
    } catch {
      // Ignore fetch failure if guild members search is restricted
    }

    const configuredId = resolveSupportTargetId(guild.id, null);
    if (configuredId) {
      return { tag: `<@${configuredId}>`, userId: configuredId };
    }
  }

  return { tag: `@${CREATOR_USERNAME}`, userId: null };
}

function shouldRespondProactively(
  content: string,
  botUsername: string,
  displayName?: string | null
): boolean {
  // Mentioned by name in natural conversation
  if (isCalledByName(content, botUsername, displayName)) {
    return true;
  }

  // Greetings, thanks, or language/translation questions
  const triggerPattern =
    /(?:^|\s)(halo|hai|hello|hi|pagi|siang|sore|malam|ohayo|ohayou|konnichiwa|konbanwa|makasih|terima kasih|arigato|arigatou|otsukare|genki|oyasumi|apa kabar|lagi apa|tolong|bantu)(?:\s|[!?.,]|$)|bahasa jepang|bahasa indonesia|artinya|terjemah|gimana cara bilang|apa bahasa|日本語|インドネシア語|おはよう|こんにちは|こんばんは|ありがとう|お疲れ|元気|おやすみ|\?$/i;

  return triggerPattern.test(content);
}

export interface BotRuntimeStatus {
  configured: boolean;
  running: boolean;
  tag: string | null;
  guildCount: number;
  autoChannelCount: number;
  hasGeminiKey: boolean;
  intentMode: "full" | "slash-only" | null;
  lastError: string | null;
}

const FLAG_TO_DIRECTION: Record<string, TranslationDirection> = {
  "🇯🇵": "id-to-ja",
  "🇮🇩": "ja-to-id",
};

const state: BotRuntimeStatus = {
  configured: Boolean(process.env.DISCORD_BOT_TOKEN),
  running: false,
  tag: null,
  guildCount: 0,
  autoChannelCount: 0,
  hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
  intentMode: null,
  lastError: null,
};

function parseAutoChannels(): Set<string> {
  const raw = process.env.DISCORD_AUTO_CHANNELS ?? "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

function buildEmbed(result: TranslationResult, authorLabel?: string): EmbedBuilder {
  const isToJa = result.targetLang === "ja";
  const directionText = isToJa ? "Indonesia → Jepang" : "Jepang → Indonesia";

  const embed = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(directionText)
    .setDescription(result.translation);

  if (result.romaji) {
    embed.addFields({
      name: isToJa ? "Romaji" : "Bacaan (Romaji)",
      value: result.romaji,
      inline: false,
    });
  }

  if (result.readingHiragana && result.readingHiragana !== result.translation) {
    embed.addFields({
      name: "Hiragana",
      value: result.readingHiragana,
      inline: false,
    });
  }

  if (result.nuanceNote) {
    embed.addFields({
      name: "Catatan Nuansa",
      value: result.nuanceNote,
      inline: false,
    });
  }

  if (result.vocabulary.length > 0) {
    embed.addFields({
      name: "Kosakata Kunci",
      value: result.vocabulary
        .map((v) => `• **${v.term}** (${v.reading}) — ${v.meaning}`)
        .join("\n"),
      inline: false,
    });
  }

  const footerParts = [`KotobaBridge`, result.formalityLabel];
  if (authorLabel) {
    footerParts.unshift(authorLabel);
  }
  embed.setFooter({ text: footerParts.join(" · ") });

  return embed;
}

function buildSlashCommands() {
  return [
    new SlashCommandBuilder()
      .setName("tr")
      .setDescription("Terjemahkan otomatis Bahasa Indonesia ↔ Bahasa Jepang")
      .addStringOption((opt) =>
        opt.setName("teks").setDescription("Teks yang ingin diterjemahkan").setRequired(true)
      )
      .addStringOption((opt) =>
        opt
          .setName("gaya")
          .setDescription("Tingkat kesopanan bahasa")
          .setRequired(false)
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
          .setRequired(false)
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
      ),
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
      ),
    new SlashCommandBuilder()
      .setName("pesan")
      .setDescription("Kelola pesan di channel ini (Manage Messages)")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addSubcommand((sub) =>
        sub
          .setName("hapus")
          .setDescription("Hapus pesan terbaru secara massal (1–100)")
          .addIntegerOption((opt) =>
            opt
              .setName("jumlah")
              .setDescription("Jumlah pesan yang dihapus (1–100)")
              .setMinValue(1)
              .setMaxValue(100)
              .setRequired(true)
          )
          .addUserOption((opt) =>
            opt.setName("anggota").setDescription("Opsional: hanya hapus pesan dari anggota ini")
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("pin")
          .setDescription("Sematkan (pin) pesan berdasarkan ID")
          .addStringOption((opt) =>
            opt.setName("message_id").setDescription("ID pesan Discord").setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("unpin")
          .setDescription("Lepas sematan (unpin) pesan berdasarkan ID")
          .addStringOption((opt) =>
            opt.setName("message_id").setDescription("ID pesan Discord").setRequired(true)
          )
      ),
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
          .setDescription("Kirim pengumuman resmi berbentuk embed ke channel")
          .addChannelOption((opt) =>
            opt
              .setName("channel")
              .setDescription("Channel teks tujuan")
              .addChannelTypes(ChannelType.GuildText)
              .setRequired(true)
          )
          .addStringOption((opt) => opt.setName("judul").setDescription("Judul pengumuman").setRequired(true))
          .addStringOption((opt) => opt.setName("isi").setDescription("Isi pengumuman").setRequired(true))
      )
      .addSubcommand((sub) =>
        sub
          .setName("kunci")
          .setDescription("Kunci atau buka izin kirim pesan pada channel")
          .addChannelOption((opt) =>
            opt
              .setName("channel")
              .setDescription("Channel teks target")
              .addChannelTypes(ChannelType.GuildText)
              .setRequired(true)
          )
          .addStringOption((opt) =>
            opt
              .setName("status")
              .setDescription("Pilih kunci atau buka")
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
          .setDescription("Atur jeda slowmode pada channel saat ini")
          .addIntegerOption((opt) =>
            opt
              .setName("detik")
              .setDescription("Durasi jeda (0 untuk menonaktifkan, maks 21600 detik)")
              .setMinValue(0)
              .setMaxValue(21600)
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("support")
          .setDescription("Atur akun yang ditag otomatis saat ada keluhan atau anggota bingung")
          .addUserOption((opt) =>
            opt
              .setName("akun")
              .setDescription("Akun Discord admin/pemilik yang akan ditag otomatis")
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("support-info")
          .setDescription("Cek akun yang sedang ditag otomatis untuk keluhan & bantuan")
      ),
    new SlashCommandBuilder()
      .setName("play")
      .setDescription("Putar lagu penuh (judul, Spotify, SoundCloud, atau YouTube) di voice channel")
      .addStringOption((opt) =>
        opt
          .setName("query")
          .setDescription("Judul lagu, link Spotify, SoundCloud, atau YouTube")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("music")
      .setDescription("Kontrol pemutar musik full lagu")
      .addSubcommand((sub) =>
        sub
          .setName("play")
          .setDescription("Putar atau tambahkan lagu/playlist penuh ke antrean")
          .addStringOption((opt) =>
            opt
              .setName("query")
              .setDescription("Judul lagu, link Spotify, SoundCloud, atau YouTube")
              .setRequired(true)
          )
      )
      .addSubcommand((sub) => sub.setName("pause").setDescription("Jeda lagu yang sedang diputar"))
      .addSubcommand((sub) => sub.setName("resume").setDescription("Lanjutkan lagu yang dijeda"))
      .addSubcommand((sub) => sub.setName("skip").setDescription("Lewati lagu saat ini"))
      .addSubcommand((sub) =>
        sub.setName("stop").setDescription("Hentikan musik, hapus antrean, dan keluar dari voice channel")
      )
      .addSubcommand((sub) => sub.setName("queue").setDescription("Tampilkan daftar antrean musik"))
      .addSubcommand((sub) => sub.setName("nowplaying").setDescription("Tampilkan lagu yang sedang diputar"))
      .addSubcommand((sub) =>
        sub
          .setName("volume")
          .setDescription("Atur volume musik (1–200%)")
          .addIntegerOption((opt) =>
            opt
              .setName("persen")
              .setDescription("Tingkat volume")
              .setMinValue(1)
              .setMaxValue(200)
              .setRequired(true)
          )
      )
      .addSubcommand((sub) =>
        sub
          .setName("loop")
          .setDescription("Atur mode pengulangan lagu atau antrean")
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
              .setDescription("Voice atau Stage channel tujuan (opsional, default channel tempatmu berada)")
              .addChannelTypes(ChannelType.GuildVoice, ChannelType.GuildStageVoice)
              .setRequired(false)
          )
      )
      .addSubcommand((sub) =>
        sub.setName("leave").setDescription("Keluarkan bot dari voice channel")
      )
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
      .setDescription("Keluarkan bot dari voice channel saat ini"),
  ].map((cmd) => cmd.toJSON());
}

async function handleSlashCommand(interaction: ChatInputCommandInteraction) {
  const text = interaction.options.getString("teks", true);
  const gaya = (interaction.options.getString("gaya") ?? "polite") as TranslationRegister;

  const direction: TranslationDirection =
    interaction.commandName === "id2ja"
      ? "id-to-ja"
      : interaction.commandName === "ja2id"
        ? "ja-to-id"
        : "auto";

  await interaction.deferReply();
  try {
    const result = await translateIdJa({ text, direction, register: gaya });
    const embed = buildEmbed(result, interaction.user.username);
    embed.addFields({
      name: "Teks Asli",
      value: text.length > 500 ? `${text.slice(0, 500)}…` : text,
      inline: false,
    });
    await interaction.editReply({ embeds: [embed] });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Terjadi kesalahan saat menerjemahkan.";
    await interaction.editReply({ content: `Gagal menerjemahkan: ${msg}` });
  }
}

async function handleRoleCommand(interaction: ChatInputCommandInteraction) {
  if (!interaction.guild) {
    await interaction.reply({ content: "Perintah ini hanya bisa digunakan di dalam server.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (
    !interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles) &&
    !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
  ) {
    await interaction.reply({ content: "Kamu memerlukan izin **Manage Roles** untuk memakai perintah ini.", flags: MessageFlags.Ephemeral });
    return;
  }

  const me = interaction.guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    await interaction.reply({ content: "Bot belum memiliki izin **Manage Roles** di server ini.", flags: MessageFlags.Ephemeral });
    return;
  }

  const sub = interaction.options.getSubcommand();
  if (sub === "daftar") {
    const roles = interaction.guild.roles.cache
      .filter((r) => r.id !== interaction.guild!.id)
      .sort((a, b) => b.position - a.position)
      .first(25);
    const desc =
      roles.length > 0
        ? roles.map((r) => `• ${r.toString()} — ${r.members.size} anggota`).join("\n")
        : "Belum ada role tambahan di server ini.";
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(`Daftar Role (${interaction.guild.roles.cache.size - 1})`)
      .setDescription(desc)
      .setFooter({ text: "KotobaBridge · Manage Roles" });
    await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    return;
  }

  const targetUser = interaction.options.getUser("anggota", true);
  const role = interaction.options.getRole("role", true) as Role;

  if (role.managed) {
    await interaction.reply({ content: "Role yang dikelola integrasi/bot lain tidak bisa diubah.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (role.position >= me.roles.highest.position) {
    await interaction.reply({
      content: `Role **${role.name}** berada di atas atau sejajar dengan posisi role bot. Pindahkan role bot lebih tinggi di Pengaturan Server.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  let member: GuildMember;
  try {
    member = await interaction.guild.members.fetch(targetUser.id);
  } catch {
    await interaction.reply({ content: "Anggota tidak ditemukan di server ini.", flags: MessageFlags.Ephemeral });
    return;
  }

  try {
    if (sub === "tambah") {
      await member.roles.add(role, `Ditambahkan oleh ${interaction.user.tag}`);
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0x16a34a)
            .setTitle("Role Ditambahkan")
            .setDescription(`Role ${role.toString()} berhasil diberikan kepada ${member.toString()}.`)
            .setFooter({ text: `Oleh ${interaction.user.username}` }),
        ],
      });
    } else {
      await member.roles.remove(role, `Dicabut oleh ${interaction.user.tag}`);
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xd97706)
            .setTitle("Role Dicabut")
            .setDescription(`Role ${role.toString()} berhasil dicabut dari ${member.toString()}.`)
            .setFooter({ text: `Oleh ${interaction.user.username}` }),
        ],
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Gagal mengubah role.";
    await interaction.reply({ content: `Gagal mengelola role: ${msg}`, flags: MessageFlags.Ephemeral });
  }
}

async function handleMessageCommand(interaction: ChatInputCommandInteraction) {
  if (!interaction.guild || !interaction.channel?.isTextBased() || interaction.channel.isDMBased()) {
    await interaction.reply({ content: "Perintah ini hanya bisa digunakan di channel teks server.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (
    !interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages) &&
    !interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)
  ) {
    await interaction.reply({ content: "Kamu memerlukan izin **Manage Messages** untuk memakai perintah ini.", flags: MessageFlags.Ephemeral });
    return;
  }

  const me = interaction.guild.members.me;
  if (!me?.permissions.has(PermissionFlagsBits.ManageMessages)) {
    await interaction.reply({ content: "Bot belum memiliki izin **Manage Messages** di server ini.", flags: MessageFlags.Ephemeral });
    return;
  }

  const sub = interaction.options.getSubcommand();
  const channel = interaction.channel as TextChannel;

  if (sub === "hapus") {
    const amount = interaction.options.getInteger("jumlah", true);
    const filterUser = interaction.options.getUser("anggota");
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      if (filterUser) {
        const fetched = await channel.messages.fetch({ limit: Math.min(amount * 2, 100) });
        const toDelete = fetched.filter((m) => m.author.id === filterUser.id).first(amount);
        const deleted = await channel.bulkDelete(toDelete, true);
        await interaction.editReply(`Berhasil menghapus **${deleted.size}** pesan dari ${filterUser.username}.`);
      } else {
        const deleted = await channel.bulkDelete(amount, true);
        await interaction.editReply(
          `Berhasil menghapus **${deleted.size}** pesan terbaru. (Pesan lebih dari 14 hari tidak dapat dihapus massal oleh Discord.)`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal menghapus pesan.";
      await interaction.editReply(`Gagal menghapus pesan: ${msg}`);
    }
    return;
  }

  const messageId = interaction.options.getString("message_id", true).trim();
  try {
    const targetMsg = await channel.messages.fetch(messageId);
    if (sub === "pin") {
      await targetMsg.pin();
      await interaction.reply({ content: `Pesan \`${messageId}\` berhasil disematkan (pin).`, flags: MessageFlags.Ephemeral });
    } else {
      await targetMsg.unpin();
      await interaction.reply({ content: `Sematan pada pesan \`${messageId}\` berhasil dilepas.`, flags: MessageFlags.Ephemeral });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Pesan tidak ditemukan atau gagal diubah.";
    await interaction.reply({ content: `Gagal memproses pesan: ${msg}`, flags: MessageFlags.Ephemeral });
  }
}

async function handleAdminCommand(interaction: ChatInputCommandInteraction) {
  if (!interaction.guild) {
    await interaction.reply({ content: "Perintah ini hanya bisa digunakan di dalam server.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    await interaction.reply({ content: "Kamu memerlukan izin **Administrator** untuk memakai perintah ini.", flags: MessageFlags.Ephemeral });
    return;
  }

  const sub = interaction.options.getSubcommand();
  if (sub === "info") {
    const guild = interaction.guild;
    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(guild.name)
      .addFields(
        { name: "Total Anggota", value: `${guild.memberCount}`, inline: true },
        { name: "Channel", value: `${guild.channels.cache.size}`, inline: true },
        { name: "Role", value: `${guild.roles.cache.size - 1}`, inline: true },
        { name: "Boost Level", value: `Level ${guild.premiumTier}`, inline: true }
      )
      .setFooter({ text: `ID: ${guild.id} · KotobaBridge Admin` });
    await interaction.reply({ embeds: [embed] });
    return;
  }

  if (sub === "pengumuman") {
    const target = interaction.options.getChannel("channel", true) as TextChannel;
    const judul = interaction.options.getString("judul", true);
    const isi = interaction.options.getString("isi", true);
    try {
      await target.send({
        embeds: [
          new EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle(judul)
            .setDescription(isi)
            .setFooter({ text: `Pengumuman oleh ${interaction.user.username}` })
            .setTimestamp(),
        ],
      });
      await interaction.reply({ content: `Pengumuman berhasil dikirim ke ${target.toString()}.`, flags: MessageFlags.Ephemeral });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal mengirim pengumuman.";
      await interaction.reply({ content: `Gagal mengirim pengumuman: ${msg}`, flags: MessageFlags.Ephemeral });
    }
    return;
  }

  if (sub === "kunci") {
    const target = interaction.options.getChannel("channel", true) as TextChannel;
    const mode = interaction.options.getString("status", true);
    const isLock = mode === "lock";
    try {
      await target.permissionOverwrites.edit(interaction.guild.roles.everyone, {
        SendMessages: isLock ? false : null,
      });
      await interaction.reply({
        content: isLock
          ? `Channel ${target.toString()} berhasil **dikunci** untuk @everyone.`
          : `Channel ${target.toString()} berhasil **dibuka kembali**.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal mengubah izin channel.";
      await interaction.reply({ content: `Gagal mengubah status channel: ${msg}`, flags: MessageFlags.Ephemeral });
    }
    return;
  }

  if (sub === "support") {
    const account = interaction.options.getUser("akun", true);
    saveSupportTarget(interaction.guild.id, account.id);
    await interaction.reply({
      content: `Berhasil! Jika ada keluhan atau anggota yang bingung di server ini, bot akan otomatis men-tag ${account.toString()}.`,
      allowedMentions: { users: [], repliedUser: false },
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === "support-info") {
    const targetId = resolveSupportTargetId(interaction.guild.id, interaction.guild.ownerId);
    await interaction.reply({
      content: targetId
        ? `Akun yang otomatis ditag saat ada keluhan/kebingungan: <@${targetId}>`
        : "Belum ada akun admin/pemilik yang dikonfigurasi.",
      allowedMentions: { users: [], repliedUser: false },
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  if (sub === "slowmode") {
    if (!interaction.channel?.isTextBased() || interaction.channel.isDMBased()) {
      await interaction.reply({ content: "Perintah slowmode hanya berlaku di channel teks server.", flags: MessageFlags.Ephemeral });
      return;
    }
    const seconds = interaction.options.getInteger("detik", true);
    try {
      await (interaction.channel as TextChannel).setRateLimitPerUser(seconds);
      await interaction.reply({
        content:
          seconds === 0
            ? "Slowmode pada channel ini berhasil **dinonaktifkan**."
            : `Slowmode diatur menjadi **${seconds} detik**.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal mengatur slowmode.";
      await interaction.reply({ content: `Gagal mengatur slowmode: ${msg}`, flags: MessageFlags.Ephemeral });
    }
  }
}

export function getBotRuntimeStatus(): BotRuntimeStatus {
  return {
    ...state,
    configured: Boolean(process.env.DISCORD_BOT_TOKEN),
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
  };
}

function isDisallowedIntentsError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return message.toLowerCase().includes("disallowed intents");
}

function createBotClient(withMessageContent: boolean, autoChannels: Set<string>): Client {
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
    state.running = true;
    state.tag = readyClient.user.tag;
    state.guildCount = readyClient.guilds.cache.size;
    state.intentMode = withMessageContent ? "full" : "slash-only";
    state.lastError = withMessageContent
      ? null
      : "Message Content Intent belum diaktifkan di Discord Developer Portal. Gunakan /join, /play, atau mention (@Bot !join) sekarang; aktifkan intent tersebut agar perintah prefix (!join, !play, !tr) langsung terbaca tanpa mention.";
    console.log(
      withMessageContent
        ? `[KotobaBridge] Bot aktif sebagai ${readyClient.user.tag} (mode penuh + obrolan AI otomatis)`
        : `[KotobaBridge] Bot aktif sebagai ${readyClient.user.tag} (mode slash + mention/DM AI — aktifkan Message Content Intent untuk respons otomatis di channel)`
    );
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    if (["tr", "id2ja", "ja2id"].includes(interaction.commandName)) {
      await handleSlashCommand(interaction);
    } else if (interaction.commandName === "role") {
      await handleRoleCommand(interaction);
    } else if (interaction.commandName === "pesan") {
      await handleMessageCommand(interaction);
    } else if (interaction.commandName === "admin") {
      await handleAdminCommand(interaction);
    } else if (
      interaction.commandName === "play" ||
      interaction.commandName === "music" ||
      interaction.commandName === "join" ||
      interaction.commandName === "leave"
    ) {
      await handleMusicSlashCommand(interaction);
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot) return;
    const rawContent = message.content.trim();
    if (!rawContent) return;

    const botUser = client.user;
    if (!botUser) return;

    const isDM = !message.guild;
    const isMentioned = message.mentions.has(botUser.id);
    const isReplyToBot =
      message.reference?.messageId != null &&
      message.mentions.repliedUser?.id === botUser.id;
    const isAutoChannel = autoChannels.has(message.channelId);

    // Strip optional leading bot mention so both "!join" and "@Bot !join" work seamlessly
    const cmdContent = rawContent
      .replace(new RegExp(`^<@!?${botUser.id}>\\s*`), "")
      .trim();

    // Explicit manual prefix commands (prefix: "!")
    const hasPrefix =
      cmdContent.startsWith("!tr ") ||
      cmdContent.startsWith("!ja ") ||
      cmdContent.startsWith("!id ");

    if (hasPrefix) {
      let direction: TranslationDirection = "auto";
      let text = cmdContent;
      if (cmdContent.startsWith("!ja ")) {
        direction = "id-to-ja";
        text = cmdContent.slice(4).trim();
      } else if (cmdContent.startsWith("!id ")) {
        direction = "ja-to-id";
        text = cmdContent.slice(4).trim();
      } else if (cmdContent.startsWith("!tr ")) {
        text = cmdContent.slice(4).trim();
      }
      if (!text) return;

      try {
        const result = await translateIdJa({ text, direction, register: "polite" });
        await message.reply({
          embeds: [buildEmbed(result, message.author.username)],
          allowedMentions: { repliedUser: false },
        });
      } catch (err) {
        console.error("[KotobaBridge] Gagal auto-translate:", err);
      }
      return;
    }

    // Music & Voice prefix commands (!join, !leave, !play, !skip, !pause, !resume, !stop, !queue, !np)
    if (message.guild) {
      const lower = cmdContent.toLowerCase();
      if (lower === "!join" || lower.startsWith("!join ")) {
        const arg = cmdContent.slice(5).trim();
        const freshMember = await message.guild.members
          .fetch(message.author.id)
          .catch(() => message.member);
        let targetChannel = freshMember?.voice?.channel ?? null;

        if (arg) {
          const cleanId = arg.replace(/[<#>]/g, "").trim();
          const byId =
            message.guild.channels.cache.get(cleanId) ??
            (await message.guild.channels.fetch(cleanId).catch(() => null));
          if (byId && byId.isVoiceBased()) {
            targetChannel = byId;
          } else {
            const needle = arg.toLowerCase();
            const byName = message.guild.channels.cache.find(
              (ch) => ch.isVoiceBased() && ch.name.toLowerCase().includes(needle)
            );
            if (byName && byName.isVoiceBased()) {
              targetChannel = byName;
            } else {
              await message.reply(`Voice channel **${arg}** tidak ditemukan di server ini.`);
              return;
            }
          }
        }

        if (!targetChannel) {
          await message.reply(
            "Masuk ke voice channel terlebih dahulu lalu ketik `!join`, atau sebutkan nama/ID channel (contoh: `!join Voice Lounge`)."
          );
          return;
        }

        try {
          const textChannel =
            "send" in message.channel
              ? (message.channel as {
                  send: (payload: { embeds?: EmbedBuilder[]; content?: string }) => Promise<unknown>;
                })
              : null;
          await musicManager.joinVoice({
            guildId: message.guild.id,
            voiceChannel: targetChannel,
            textChannel,
          });
          await message.reply(
            `Berhasil masuk ke voice channel **${targetChannel.name}** (<#${targetChannel.id}>).`
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Gagal masuk ke voice channel.";
          await message.reply(`Gagal masuk ke voice channel: ${msg}`);
        }
        return;
      }

      if (lower.startsWith("!play ") || lower.startsWith("!p ")) {
        const query = cmdContent.slice(cmdContent.indexOf(" ") + 1).trim();
        const freshMember = await message.guild.members
          .fetch(message.author.id)
          .catch(() => message.member);
        let voiceChannel = freshMember?.voice?.channel ?? null;
        if (!voiceChannel) {
          const existingVcId = musicManager.getVoiceChannelId(message.guild.id);
          if (existingVcId) {
            const fetched = await message.guild.channels.fetch(existingVcId).catch(() => null);
            if (fetched && fetched.isVoiceBased()) {
              voiceChannel = fetched;
            }
          }
        }
        if (!voiceChannel) {
          await message.reply("Masuk ke voice channel terlebih dahulu atau ketik `!join`.");
          return;
        }
        if (!query) return;
        try {
          const textChannel =
            "send" in message.channel
              ? (message.channel as {
                  send: (payload: { embeds?: EmbedBuilder[]; content?: string }) => Promise<unknown>;
                })
              : null;
          const { resolved, startedImmediately, queuePosition } = await musicManager.enqueueAndPlay({
            guildId: message.guild.id,
            voiceChannel,
            textChannel,
            query,
            requestedBy: message.author.username,
          });
          const snap = musicManager.getSnapshot(message.guild.id);
          if (resolved.playlistTitle) {
            await message.reply(
              `Playlist **${resolved.playlistTitle}** (${resolved.tracks.length} lagu penuh dari ${
                resolved.source === "spotify"
                  ? "Spotify"
                  : resolved.source === "soundcloud"
                    ? "SoundCloud"
                    : "YouTube"
              }) ditambahkan ke antrean.`
            );
            return;
          }
          const track = resolved.tracks[0];
          if (track) {
            await message.reply({
              embeds: [
                buildNowPlayingEmbed(track, {
                  title: startedImmediately
                    ? `Sedang Diputar di ${voiceChannel.name}`
                    : `Ditambahkan ke Antrean (#${queuePosition})`,
                  queueLength: snap.upcoming.length,
                  volume: snap.volume,
                  loopMode: snap.loopMode,
                }),
              ],
            });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Gagal memutar lagu.";
          await message.reply(`Gagal memutar musik: ${msg}`);
        }
        return;
      }

      if (lower === "!skip" || lower === "!s") {
        const skipped = musicManager.skip(message.guild.id);
        await message.reply(
          skipped ? `Melewati **${skipped.title}**.` : "Tidak ada lagu yang sedang diputar."
        );
        return;
      }
      if (lower === "!pause") {
        const ok = musicManager.pause(message.guild.id);
        await message.reply(ok ? "Musik dijeda." : "Musik tidak sedang berjalan.");
        return;
      }
      if (lower === "!resume") {
        const ok = musicManager.resume(message.guild.id);
        await message.reply(ok ? "Musik dilanjutkan." : "Tidak ada musik yang dijeda.");
        return;
      }
      if (lower === "!stop" || lower === "!leave") {
        const ok = musicManager.stop(message.guild.id);
        await message.reply(ok ? "Musik dihentikan dan bot keluar dari voice channel." : "Bot sedang tidak memutar musik.");
        return;
      }
      if (lower === "!queue" || lower === "!q") {
        const snap = musicManager.getSnapshot(message.guild.id);
        if (!snap.current && snap.upcoming.length === 0) {
          await message.reply("Antrean musik sedang kosong.");
          return;
        }
        const lines: string[] = [];
        if (snap.current) {
          lines.push(`**Sedang diputar:** ${snap.current.title} (${snap.current.durationLabel})`);
        }
        snap.upcoming.slice(0, 8).forEach((t, idx) => {
          lines.push(`${idx + 1}. ${t.title} — ${t.artist} (${t.durationLabel})`);
        });
        await message.reply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x5865f2)
              .setTitle(`Antrean Musik (${snap.upcoming.length} menunggu)`)
              .setDescription(lines.join("\n")),
          ],
        });
        return;
      }
      if (lower === "!np") {
        const snap = musicManager.getSnapshot(message.guild.id);
        if (!snap.current) {
          await message.reply("Belum ada lagu yang sedang diputar.");
          return;
        }
        await message.reply({
          embeds: [
            buildNowPlayingEmbed(snap.current, {
              queueLength: snap.upcoming.length,
              volume: snap.volume,
              loopMode: snap.loopMode,
              isPaused: snap.isPaused,
            }),
          ],
        });
        return;
      }
      if (lower.startsWith("!setsupport") || lower.startsWith("!setowner")) {
        const isAllowed =
          message.member?.permissions.has(PermissionFlagsBits.Administrator) ||
          message.guild.ownerId === message.author.id;
        if (!isAllowed) {
          await message.reply("Hanya **Administrator** atau pemilik server yang bisa mengatur akun bantuan.");
          return;
        }
        const mentionedUser = message.mentions.users.find((u) => u.id !== botUser.id);
        const rawId = cmdContent.split(/\s+/)[1]?.replace(/[<@!>]/g, "") ?? "";
        const targetId = mentionedUser?.id ?? (/^\d{15,22}$/.test(rawId) ? rawId : message.author.id);
        saveSupportTarget(message.guild.id, targetId);
        await message.reply({
          content: `Siap! Untuk selanjutnya, jika ada keluhan atau anggota yang bingung, bot akan langsung men-tag <@${targetId}>.`,
          allowedMentions: { users: [], repliedUser: false },
        });
        return;
      }
    }

    // Decide whether to respond naturally without commands
    const cleanText = rawContent.replace(new RegExp(`<@!?${botUser.id}>`, "g"), "").trim() || "Halo!";
    const botDisplayName = message.guild?.members.me?.displayName ?? null;
    const calledByName =
      withMessageContent && isCalledByName(cleanText, botUser.username, botDisplayName);
    const askingCreator = withMessageContent && isAskingAboutCreator(cleanText);

    // Direct creator attribution — always reply immediately & tag @fajar_472 without consuming AI quota
    if (askingCreator && (isDM || isMentioned || isReplyToBot || isAutoChannel || calledByName || withMessageContent)) {
      const creator = await resolveCreatorTarget(message.guild);
      const isJa = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9faf]/.test(cleanText);
      const replyContent = isJa
        ? `私（アティ）を作ってくれたのは ${creator.tag} さんです！😊`
        : `Yang membuatku (Athi) adalah ${creator.tag}! 😊`;
      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setDescription(
          isJa
            ? `**Pembuatku:** ${creator.tag}\n*Bahasa Indonesia: Yang membuatku (Athi) adalah ${creator.tag}.*`
            : `**私の作者は ${creator.tag} さんです**\n*Romaji: Watashi no sakusha wa @${CREATOR_USERNAME}-san desu*\n*Arti: Pembuatku adalah @${CREATOR_USERNAME}.*`
        );
      await message.reply({
        content: replyContent,
        embeds: [embed],
        allowedMentions: {
          users: creator.userId ? [creator.userId] : [],
          repliedUser: true,
        },
      });
      await message.react("😊").catch(() => undefined);
      recordHistory(message.channelId, {
        role: "user",
        author: message.author.username,
        content: cleanText,
      });
      recordHistory(message.channelId, {
        role: "assistant",
        author: botUser.username,
        content: replyContent,
      });
      return;
    }

    const localEscalation = message.guild ? detectComplaintOrConfusion(cleanText) : null;
    const isProactive =
      withMessageContent &&
      (calledByName ||
        Boolean(localEscalation) ||
        shouldRespondProactively(cleanText, botUser.username, botDisplayName));

    const shouldChat = isDM || isMentioned || isReplyToBot || isAutoChannel || isProactive;
    if (!shouldChat) return;

    // Gentle cooldown only for ambient proactive triggers (never rate-limit direct mentions/name-calls/DMs/replies or clear complaints)
    if (!isDM && !isMentioned && !isReplyToBot && !isAutoChannel && !calledByName && !localEscalation) {
      const lastSent = channelCooldown.get(message.channelId) ?? 0;
      if (Date.now() - lastSent < AMBIENT_COOLDOWN_MS) return;
      channelCooldown.set(message.channelId, Date.now());
    }

    try {
      const typingChannel = message.channel as { sendTyping?: () => Promise<void> };
      await typingChannel.sendTyping?.().catch(() => undefined);

      const history = channelHistory.get(message.channelId) ?? [];
      const result = await chatWithBot({
        message: cleanText,
        authorName: message.author.username,
        botName: botUser.username,
        personality: "ramah",
        register: "polite",
        history,
        calledByName,
      });

      recordHistory(message.channelId, {
        role: "user",
        author: message.author.username,
        content: cleanText,
      });
      recordHistory(message.channelId, {
        role: "assistant",
        author: botUser.username,
        content: result.reply,
      });

      const embeds: EmbedBuilder[] = [];
      if (result.bilingualPhrase) {
        const card = new EmbedBuilder()
          .setColor(0x5865f2)
          .setDescription(`**${result.bilingualPhrase}**`);
        if (result.bilingualRomaji) {
          card.addFields({ name: "Romaji", value: result.bilingualRomaji, inline: false });
        }
        if (result.bilingualMeaning) {
          card.addFields({ name: "Arti", value: result.bilingualMeaning, inline: false });
        }
        embeds.push(card);
      }

      // Check if we should tag the owner/admin for complaints or confusion
      const escalationKind: "complaint" | "confused" | null =
        localEscalation ?? (result.needsEscalation && result.escalationType !== "none" ? result.escalationType : null);

      const targetOwnerId = message.guild
        ? resolveSupportTargetId(message.guild.id, message.guild.ownerId)
        : null;

      let replyContent = result.reply;
      const allowedUsers: string[] = [];

      if (escalationKind && targetOwnerId && targetOwnerId !== message.author.id) {
        const cooldownKey = `${message.channelId}:${message.author.id}`;
        const lastEscalated = escalationCooldown.get(cooldownKey) ?? 0;
        if (Date.now() - lastEscalated >= ESCALATION_COOLDOWN_MS) {
          escalationCooldown.set(cooldownKey, Date.now());
          allowedUsers.push(targetOwnerId);

          const isComplaint = escalationKind === "complaint";
          const label = isComplaint ? "Laporan Keluhan" : "Butuh Bantuan / Penjelasan";
          const summary =
            result.escalationReason ||
            (isComplaint
              ? "Anggota melaporkan kendala atau keluhan di chat."
              : "Anggota terlihat bingung atau memerlukan penjelasan lebih lanjut.");

          replyContent = `${result.reply}\n\nMohon bantuannya <@${targetOwnerId}>`;
          embeds.push(
            new EmbedBuilder()
              .setColor(isComplaint ? 0xd97706 : 0x5865f2)
              .setTitle(label)
              .setDescription(summary)
              .addFields({ name: "Pelapor", value: message.author.username, inline: true })
              .setFooter({ text: "Notifikasi otomatis · KotobaBridge" })
          );
        }
      }

      if (result.reactionEmoji) {
        await message.react(result.reactionEmoji).catch(() => undefined);
      }

      await message.reply({
        content: replyContent,
        embeds,
        allowedMentions: {
          users: allowedUsers,
          repliedUser: false,
        },
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error("[KotobaBridge] Gagal merespons obrolan AI:", errMsg);

      // Never leave the user in silence when they directly called Athi / Athanasia or mentioned the bot
      if (calledByName || isMentioned || isDM || isReplyToBot) {
        const isJa = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9faf]/.test(cleanText);
        const isRateLimit = /429|rate limit|quota/i.test(errMsg);
        const onlyNameOrGreeting =
          /^(?:(?:hai|halo|hi|hello|hey|oi|oy|p|woi|permisi|pagi|siang|sore|malam|ohayo|ohayou|konnichiwa|konbanwa|おはよう|こんにちは|こんばんは|ねえ|ねー|やっほー)[\s,!.]*)*(?:athi|athy|athanasia|kotoba|kotobabridge|アティ|アタナシア|コトバ)[\s,!?.\p{P}]*(?:apa\s+kabar|lagi\s+apa|genki|元気(?:\s*ですか|\s*？|\?)?|online|aktif|disana|di\s+sana)?[\s,!?.\p{P}]*$/iu.test(
            cleanText
          );

        let fallbackReply: string;
        if (onlyNameOrGreeting) {
          fallbackReply = isJa
            ? "はい、アティですよ！呼びましたか？😊 今すぐお話しできますよ。（※AIの無料枠が上限中のため、簡単なあいさつのみ返信しています）"
            : "Iya, ada apa? Athi di sini! 😊 (*Watashi wa koko ni imasu yo!* — Saat ini kuota harian AI sedang penuh, jadi untuk sementara aku balas sapaan singkat dan perintah langsung seperti `!join`, `!play <link Spotify>`, atau tanya siapa pembuatku.)";
        } else if (isRateLimit) {
          fallbackReply = isJa
            ? "はい、アティですよ！ごめんなさい、今AIの1日の無料上限（429）に達しているため詳しい返答が少しお休み中です。リセット後にまた話しかけてくださいね！😊"
            : "Iya, Athi dengar kok! 😊 Maaf, saat ini kuota harian AI (batas gratis) sedang penuh jadi aku belum bisa menjawab pertanyaan bebas dulu. Setelah kuota reset aku bakal jawab normal lagi — sementara itu fitur `!join`, `!play <link Spotify>`, dan info pembuat tetap aktif!";
        } else {
          fallbackReply = isJa
            ? "ごめんなさい、少し接続が不安定みたいです。もう一度呼びかけてみてくださいね！"
            : "Iya, Athi di sini! Maaf, koneksiku ke AI sedang sedikit kendala barusan — coba panggil lagi sebentar ya.";
        }

        await message.react("👋").catch(() => undefined);
        await message
          .reply({
            content: fallbackReply,
            allowedMentions: { users: [], repliedUser: true },
          })
          .catch(() => undefined);
      }
    }
  });

  if (withMessageContent) {

    client.on(
      Events.MessageReactionAdd,
      async (reaction: MessageReaction | PartialMessageReaction, user) => {
        if (user.bot) return;
        const emojiName = reaction.emoji.name ?? "";
        const direction = FLAG_TO_DIRECTION[emojiName];
        if (!direction) return;

        try {
          const fullReaction = reaction.partial ? await reaction.fetch() : reaction;
          const msg = fullReaction.message.partial
            ? await fullReaction.message.fetch()
            : fullReaction.message;
          const text = msg.content.trim();
          if (!text) return;

          const result = await translateIdJa({ text, direction, register: "polite" });
          await msg.reply({
            embeds: [buildEmbed(result, `Diminta oleh ${user.username}`)],
            allowedMentions: { repliedUser: false },
          });
        } catch (err) {
          console.error("[KotobaBridge] Gagal reaction translate:", err);
        }
      }
    );
  }

  return client;
}

export async function startDiscordBotIfConfigured(): Promise<void> {
  const token = process.env.DISCORD_BOT_TOKEN?.trim();
  const clientId = process.env.DISCORD_CLIENT_ID?.trim();
  const autoChannels = parseAutoChannels();
  state.autoChannelCount = autoChannels.size;

  if (!token) {
    return;
  }

  // Handle voice commands spoken in voice chat when a speaker calls "Athi" / "Athanasia"
  setVoiceCommandHandler(async (evt) => {
    const channel = evt.textChannel;
    if (!channel) return;

    const heard = evt.rawTranscript.trim();
    const cmd = evt.commandText.trim();
    const lower = cmd.toLowerCase();
    const header = `**${evt.username}** (voice): "${heard}"`;

    // 1. Creator check
    if (isAskingAboutCreator(heard) || isAskingAboutCreator(cmd)) {
      const creator = await resolveCreatorTarget(evt.voiceChannel.guild);
      const isJa = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9faf]/.test(heard);
      const msg = isJa
        ? `${header}\n私（アティ）を作ってくれたのは ${creator.tag} さんです！😊`
        : `${header}\nYang membuatku (Athi) adalah ${creator.tag}! 😊`;
      await channel.send({
        content: msg,
        allowedMentions: { users: creator.userId ? [creator.userId] : [], repliedUser: false },
      });
      return;
    }

    // 2. Music controls: play / skip / pause / resume / stop / volume / queue
    const playMatch = cmd.match(
      /^(?:tolong\s+|coba\s+|bisa\s+)?(?:putar(?:kan|in)?|main(?:kan|in)?|setel(?:kan|in)?|nyalain|play|song|lagu|音楽|流して|再生して)\s+(.+)$/i
    );
    if (playMatch?.[1]) {
      const songQuery = playMatch[1]
        .replace(/^(?:lagu|musik|song)\s+/i, "")
        .replace(/[.!?。]+$/, "")
        .trim();
      if (songQuery) {
        try {
          const { resolved, startedImmediately, queuePosition } =
            await musicManager.enqueueAndPlay({
              guildId: evt.guildId,
              voiceChannel: evt.voiceChannel,
              textChannel: channel as {
                send: (payload: { embeds?: EmbedBuilder[]; content?: string }) => Promise<unknown>;
              },
              query: songQuery,
              requestedBy: `${evt.username} (voice)`,
            });
          const snap = musicManager.getSnapshot(evt.guildId);
          const track = resolved.tracks[0];
          if (track) {
            await channel.send({
              content: header,
              embeds: [
                buildNowPlayingEmbed(track, {
                  title: startedImmediately
                    ? `Sedang Diputar di ${evt.voiceChannel.name}`
                    : `Ditambahkan ke Antrean (#${queuePosition})`,
                  queueLength: snap.upcoming.length,
                  volume: snap.volume,
                  loopMode: snap.loopMode,
                }),
              ],
            });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : "Gagal memutar lagu.";
          await channel.send({ content: `${header}\nMaaf, gagal memutar **${songQuery}**: ${msg}` });
        }
        return;
      }
    }

    if (/^(?:skip|lewati|ganti(?:\s+lagu)?|selanjutnya|next|スキップ|次)$/i.test(lower)) {
      const skipped = musicManager.skip(evt.guildId);
      await channel.send({
        content: skipped
          ? `${header}\nLagu **${skipped.title}** dilewati.`
          : `${header}\nBelum ada lagu yang sedang diputar.`,
      });
      return;
    }

    if (/^(?:pause|jeda|berhenti\s+sebentar|一時停止)$/i.test(lower)) {
      const ok = musicManager.pause(evt.guildId);
      await channel.send({
        content: ok ? `${header}\nMusik dijeda.` : `${header}\nTidak ada lagu yang bisa dijeda.`,
      });
      return;
    }

    if (/^(?:resume|lanjut(?:kan)?|play\s+lagi|再開)$/i.test(lower)) {
      const ok = musicManager.resume(evt.guildId);
      await channel.send({
        content: ok ? `${header}\nMusik dilanjutkan.` : `${header}\nTidak ada lagu yang sedang dijeda.`,
      });
      return;
    }

    if (/^(?:stop|berhenti|matikan(?:\s+musik)?|diam|keluar|leave|bye|dadah|止めて|退出|バイバイ)$/i.test(lower)) {
      musicManager.stop(evt.guildId);
      await channel.send({
        content: `${header}\nSiap! Musik dihentikan dan Athi keluar dari voice channel.`,
      });
      return;
    }

    const volMatch = lower.match(/(?:volume|suara|keras(?:in)?|kecil(?:in)?)\s*(?:ke\s*)?(\d{1,3})/);
    if (volMatch?.[1]) {
      const vol = musicManager.setVolume(evt.guildId, Number(volMatch[1]));
      await channel.send({ content: `${header}\nVolume diatur ke **${vol}%**.` });
      return;
    }

    if (/^(?:antrean|antrian|queue|daftar\s+lagu)$/i.test(lower)) {
      const snap = musicManager.getSnapshot(evt.guildId);
      const list = snap.upcoming.length
        ? snap.upcoming.slice(0, 5).map((t, i) => `${i + 1}. **${t.title}**`).join("\n")
        : "Antrean kosong.";
      await channel.send({
        content: `${header}\n${snap.current ? `Sedang diputar: **${snap.current.title}**\n` : ""}${list}`,
      });
      return;
    }

    // 3. Natural Q&A / chat reply in the text channel
    try {
      const history = channelHistory.get(evt.guildId) ?? [];
      const res = await chatWithBot({
        message: cmd,
        authorName: evt.username,
        botName: state.tag?.split("#")[0] ?? "Athanasia",
        personality: "ramah",
        register: "polite",
        history,
        calledByName: true,
      });

      recordHistory(evt.guildId, { role: "user", author: evt.username, content: cmd });
      recordHistory(evt.guildId, { role: "assistant", author: "Athanasia", content: res.reply });

      const embeds: EmbedBuilder[] = [];
      if (res.bilingualPhrase) {
        const card = new EmbedBuilder().setColor(0x5865f2).setDescription(`**${res.bilingualPhrase}**`);
        if (res.bilingualRomaji) card.addFields({ name: "Romaji", value: res.bilingualRomaji });
        if (res.bilingualMeaning) card.addFields({ name: "Arti", value: res.bilingualMeaning });
        embeds.push(card);
      }

      await channel.send({
        content: `${header}\n${res.reply}`,
        embeds,
        allowedMentions: { users: [], repliedUser: false },
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      const isJa = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9faf]/.test(heard);
      const fallback = /429|rate limit|quota/i.test(errMsg)
        ? isJa
          ? "はい、アティです！声は聞こえましたが、今AIの無料上限に達しているため回答はお休み中です。音楽コマンド（再生・スキップ・停止など）はそのまま使えますよ！"
          : "Iya, Athi dengar suaramu! 😊 Kuota harian AI sedang penuh untuk menjawab pertanyaan bebas, tapi perintah suara musik seperti *\"Athi putar lagu ...\"*, *\"Athi skip\"*, *\"Athi pause\"*, atau *\"Athi keluar\"* langsung jalan!"
        : "Iya, Athi dengar kok! Maaf koneksiku ke AI sedang sedikit kendala barusan.";
      await channel.send({ content: `${header}\n${fallback}` });
    }
  });

  if (clientId) {
    try {
      const rest = new REST({ version: "10" }).setToken(token);
      await rest.put(Routes.applicationCommands(clientId), {
        body: buildSlashCommands(),
      });
      console.log("[KotobaBridge] Slash commands berhasil didaftarkan.");
    } catch (err) {
      console.error("[KotobaBridge] Gagal mendaftarkan slash commands:", err);
    }
  }

  const fullClient = createBotClient(true, autoChannels);
  try {
    await fullClient.login(token);
  } catch (err) {
    await fullClient.destroy().catch(() => undefined);

    if (isDisallowedIntentsError(err)) {
      console.warn(
        "[KotobaBridge] Message Content Intent belum diaktifkan di Discord Developer Portal. Menjalankan ulang bot dengan mode slash commands..."
      );
      const fallbackClient = createBotClient(false, autoChannels);
      try {
        await fallbackClient.login(token);
        return;
      } catch (fallbackErr) {
        await fallbackClient.destroy().catch(() => undefined);
        state.running = false;
        state.intentMode = null;
        state.lastError =
          fallbackErr instanceof Error ? fallbackErr.message : "Gagal login ke Discord.";
        console.error("[KotobaBridge] Login fallback error:", state.lastError);
        return;
      }
    }

    state.running = false;
    state.intentMode = null;
    state.lastError = err instanceof Error ? err.message : "Gagal login ke Discord.";
    console.error("[KotobaBridge] Login error:", state.lastError);
  }
}
