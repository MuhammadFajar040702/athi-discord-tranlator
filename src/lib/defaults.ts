import type { BotConfig, ChatMessage, GlossaryItem } from "../types";

export const AVATARS = {
  bot: "/src/assets/images/kotoba_bot_avatar_1798628489209.jpg",
  idUser: "/src/assets/images/user_avatar_id_1798628490109.jpg",
  jpUser: "/src/assets/images/user_avatar_jp_1798628489638.jpg",
} as const;

export const DEFAULT_GLOSSARY: GlossaryItem[] = [
  {
    id: "g-1",
    source: "mabar",
    target: "一緒にゲームしよう",
    note: "Istilah gaul komunitas game Indonesia",
  },
  {
    id: "g-2",
    source: "kopdar",
    target: "オフ会",
    note: "Pertemuan tatap muka anggota server",
  },
  {
    id: "g-3",
    source: "お疲れ様です",
    target: "Terima kasih atas kerja kerasnya",
    note: "Sapaan sopan setelah aktivitas atau kerja",
  },
];

export const DEFAULT_BOT_CONFIG: BotConfig = {
  botName: "KotobaBridge",
  prefix: "!",
  defaultRegister: "polite",
  embedColor: "#5865F2",
  showRomaji: true,
  showHiragana: true,
  showNuance: true,
  showVocabulary: true,
  enableReactionFlags: true,
  enableSlashCommands: true,
  enableRoleCommands: true,
  enableMessageCommands: true,
  enableAdminCommands: true,
  enableNaturalChat: true,
  chatPersonality: "ramah",
  autoEmojiReaction: true,
  enableMusicCommands: true,
  defaultMusicVolume: 80,
  enableAutoEscalation: true,
  supportOwnerId: "",
  supportOwnerLabel: "Admin Server",
  autoTranslateChannelIds: "",
  glossary: DEFAULT_GLOSSARY,
};

export const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: "msg-welcome-1",
    channelId: "umum-id-jp",
    authorName: "Raka Pratama",
    authorRole: "id-user",
    avatar: AVATARS.idUser,
    timestamp: "19:42",
    content: "Halo semuanya! Malam ini jam 8 kita jadi mabar bareng teman-teman dari Tokyo?",
    reactions: [{ emoji: "🇯🇵", count: 1 }],
  },
  {
    id: "msg-welcome-2",
    channelId: "umum-id-jp",
    authorName: "KotobaBridge",
    authorRole: "bot",
    avatar: AVATARS.bot,
    timestamp: "19:42",
    content: "",
    replyToId: "msg-welcome-1",
    replyToAuthor: "Raka Pratama",
    replyToPreview: "Halo semuanya! Malam ini jam 8 kita jadi mabar bareng teman-teman dari Tokyo?",
    translationResult: {
      detectedSource: "id",
      targetLang: "ja",
      originalText: "Halo semuanya! Malam ini jam 8 kita jadi mabar bareng teman-teman dari Tokyo?",
      translation: "みなさん、こんにちは！今夜8時に東京の友達と一緒にゲームしますか？",
      readingHiragana: "みなさん、こんにちは！こんや8じにとうきょうのともだちといっしょにげーむしますか？",
      romaji: "Minasan, konnichiwa! Konya 8-ji ni Tōkyō no tomodachi to issho ni gēmu shimasu ka?",
      formalityLabel: "Sopan (Teineigo)",
      nuanceNote: "Istilah 'mabar' disesuaikan dari glosarium server menjadi いっしょにゲームする agar natural untuk penutur Jepang.",
      glossaryApplied: ["mabar"],
      vocabulary: [
        { term: "今夜", reading: "こんや / konya", meaning: "malam ini" },
        { term: "一緒に", reading: "いっしょに / issho ni", meaning: "bersama-sama" },
        { term: "友達", reading: "ともだち / tomodachi", meaning: "teman" },
      ],
    },
  },
  {
    id: "msg-welcome-3",
    channelId: "umum-id-jp",
    authorName: "Haruka Sato",
    authorRole: "jp-user",
    avatar: AVATARS.jpUser,
    timestamp: "19:44",
    content: "ぜひ参加したいです！お疲れ様です、ボイスチャンネルで待っていますね。",
    reactions: [{ emoji: "🇮🇩", count: 1 }],
  },
  {
    id: "msg-welcome-4",
    channelId: "umum-id-jp",
    authorName: "KotobaBridge",
    authorRole: "bot",
    avatar: AVATARS.bot,
    timestamp: "19:44",
    content: "",
    replyToId: "msg-welcome-3",
    replyToAuthor: "Haruka Sato",
    replyToPreview: "ぜひ参加したいです！お疲れ様です、ボイスチャンネルで待っていますね。",
    translationResult: {
      detectedSource: "ja",
      targetLang: "id",
      originalText: "ぜひ参加したいです！お疲れ様です、ボイスチャンネルで待っていますね。",
      translation: "Saya tentu ingin ikut! Terima kasih atas kerja kerasnya, saya tunggu di voice channel ya.",
      readingHiragana: "ぜひさんかしたいです！おつかれさまです、ぼいすちゃんねるでまっていますね。",
      romaji: "Zehi sanka shitai desu! Otsukaresama desu, boisu channeru de matte imasu ne.",
      formalityLabel: "Sopan (Teineigo)",
      nuanceNote: "Partikel ね (ne) di akhir kalimat memberi kesan hangat dan akrab dalam obrolan Discord.",
      glossaryApplied: ["お疲れ様です"],
      vocabulary: [
        { term: "ぜひ", reading: "zehi", meaning: "tentu / sangat ingin" },
        { term: "参加する", reading: "さんかする / sanka suru", meaning: "ikut serta / bergabung" },
        { term: "待っています", reading: "まっています / matte imasu", meaning: "sedang menunggu" },
      ],
    },
  },
  {
    id: "msg-kanji-1",
    channelId: "latihan-kanji",
    authorName: "Haruka Sato",
    authorRole: "jp-user",
    avatar: AVATARS.jpUser,
    timestamp: "18:10",
    content: "「一期一会」という言葉はとても大切だと思います。",
    reactions: [{ emoji: "🇮🇩", count: 1 }],
  },
  {
    id: "msg-music-1",
    channelId: "musik-voice",
    authorName: "KotobaBridge",
    authorRole: "bot",
    avatar: AVATARS.bot,
    timestamp: "19:30",
    content:
      "Putar musik langsung dari YouTube atau Spotify! Ketik /play <judul lagu atau link YouTube/Spotify>, atau coba tombol cepat di bawah. Perintah tersedia: /music pause, /music resume, /music skip, /music stop, /music queue, /music volume, /music loop, dan /music shuffle.",
  },
  {
    id: "msg-cmd-1",
    channelId: "perintah-bot",
    authorName: "KotobaBridge",
    authorRole: "bot",
    avatar: AVATARS.bot,
    timestamp: "12:00",
    content:
      "Coba kirim pesan Bahasa Indonesia atau Bahasa Jepang di bawah, atau gunakan perintah /tr, /id2ja, /ja2id, dan /play (YouTube & Spotify). Kamu juga bisa klik reaksi 🇯🇵 atau 🇮🇩 pada pesan mana pun untuk menerjemahkan.",
  },
];

export const EMBED_COLOR_PRESETS = [
  { label: "Discord Blurple", value: "#5865F2" },
  { label: "Indigo Malam", value: "#4F46E5" },
  { label: "Merah Sakura", value: "#E11D48" },
  { label: "Hijau Zamrud", value: "#16A34A" },
  { label: "Biru Laut", value: "#0284C7" },
] as const;

export const REGISTER_OPTIONS = [
  {
    value: "casual" as const,
    label: "Santai (Tameguchi)",
    desc: "Akrab untuk teman dekat, gaming, dan obrolan informal.",
  },
  {
    value: "polite" as const,
    label: "Sopan (Teineigo)",
    desc: "Bentuk です・ます yang ramah dan aman untuk semua server.",
  },
  {
    value: "formal" as const,
    label: "Formal (Keigo)",
    desc: "Sangat sopan untuk komunitas profesional, kerja, atau bisnis.",
  },
];

export const QUICK_PROMPTS = [
  {
    label: "Sapaan mabar",
    text: "Ayo kita mulai mabar sekarang, suara aku jelas nggak?",
    direction: "id-to-ja" as const,
  },
  {
    label: "Tanya jadwal Jepang",
    text: "来週の金曜日にオンライン勉強会を開いてもいいですか？",
    direction: "ja-to-id" as const,
  },
  {
    label: "Terima kasih sopan",
    text: "Terima kasih banyak sudah membantu menerjemahkan dokumen hari ini.",
    direction: "id-to-ja" as const,
  },
  {
    label: "Ungkapan harian",
    text: "今日はとても暑いですね。水分補給を忘れないでください！",
    direction: "ja-to-id" as const,
  },
];
