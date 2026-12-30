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

export interface BotConfig {
  botName: string;
  prefix: string;
  defaultRegister: TranslationRegister;
  embedColor: string;
  showRomaji: boolean;
  showHiragana: boolean;
  showNuance: boolean;
  showVocabulary: boolean;
  enableReactionFlags: boolean;
  enableSlashCommands: boolean;
  enableRoleCommands: boolean;
  enableMessageCommands: boolean;
  enableAdminCommands: boolean;
  enableNaturalChat: boolean;
  chatPersonality: "ramah" | "santai" | "sensei";
  autoEmojiReaction: boolean;
  enableMusicCommands: boolean;
  defaultMusicVolume: number;
  enableAutoEscalation: boolean;
  supportOwnerId: string;
  supportOwnerLabel: string;
  autoTranslateChannelIds: string;
  glossary: GlossaryItem[];
}

export type ChatPersonality = "ramah" | "santai" | "sensei";

export interface ChatReplyResult {
  reply: string;
  reactionEmoji: string;
  mode: "chat" | "translate" | "greeting" | "tip";
  bilingualPhrase: string;
  bilingualRomaji: string;
  bilingualMeaning: string;
  needsEscalation?: boolean;
  escalationType?: "none" | "complaint" | "confused";
  escalationReason?: string;
}

export interface BotRuntimeStatus {
  configured: boolean;
  running: boolean;
  tag: string | null;
  guildCount: number;
  autoChannelCount: number;
  hasGeminiKey: boolean;
  intentMode?: "full" | "slash-only" | null;
  lastError: string | null;
}

export interface SystemEmbedPayload {
  title: string;
  description: string;
  accentColor?: string;
  fields?: { label: string; value: string }[];
  footer: string;
}

export type MusicSource = "youtube" | "spotify";
export type MusicLoopMode = "off" | "track" | "queue";

export interface MusicTrack {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  durationLabel: string;
  thumbnail: string;
  source: MusicSource;
  originalUrl: string;
  youtubeUrl?: string;
  searchQuery: string;
  requestedBy: string;
}

export interface MusicCardPayload {
  kind: "nowplaying" | "queued" | "playlist" | "queue";
  track?: MusicTrack;
  playlistTitle?: string;
  addedCount?: number;
  queuePosition?: number;
  upcoming?: MusicTrack[];
  volume: number;
  loopMode: MusicLoopMode;
  isPaused?: boolean;
  voiceChannelName: string;
}

export type ChannelId = "umum-id-jp" | "latihan-kanji" | "musik-voice" | "perintah-bot";

export interface ChatMessage {
  id: string;
  channelId: ChannelId;
  authorName: string;
  authorRole: "id-user" | "jp-user" | "bot";
  avatar: string;
  timestamp: string;
  content: string;
  commandBadge?: string;
  replyToId?: string;
  replyToAuthor?: string;
  replyToPreview?: string;
  translationResult?: TranslationResult;
  chatReply?: ChatReplyResult;
  systemEmbed?: SystemEmbedPayload;
  musicCard?: MusicCardPayload;
  reactions?: { emoji: string; count: number; reacted?: boolean }[];
  isError?: boolean;
  isPending?: boolean;
}

export type ActiveTab = "simulator" | "code" | "config" | "deploy";
