import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import {
  Hash,
  RotateCcw,
  SendHorizontal,
  Loader2,
  CornerUpRight,
  Volume2,
  Pause,
  Play,
  SkipForward,
  Square,
  Repeat,
  Music2,
  ExternalLink,
} from "lucide-react";
import type {
  BotConfig,
  ChannelId,
  ChatMessage,
  ChatReplyResult,
  MusicLoopMode,
  MusicSource,
  MusicTrack,
  TranslationDirection,
  TranslationRegister,
  TranslationResult,
} from "../types";
import { AVATARS, INITIAL_MESSAGES, QUICK_PROMPTS } from "../lib/defaults";
import { Avatar } from "./Avatar";
import { DiscordEmbed } from "./DiscordEmbed";

interface DiscordSimulatorProps {
  config: BotConfig;
}

const CHANNELS: { id: ChannelId; name: string; topic: string; isVoice?: boolean }[] = [
  {
    id: "umum-id-jp",
    name: "umum-id-jp",
    topic: "Auto-translate aktif · Bahasa Indonesia ↔ Bahasa Jepang",
  },
  {
    id: "latihan-kanji",
    name: "latihan-kanji",
    topic: "Latihan membaca Kanji, Hiragana, dan Romaji",
  },
  {
    id: "musik-voice",
    name: "musik-voice",
    topic: "Pemutar musik YouTube & Spotify · ketik /play <judul atau link>",
    isVoice: true,
  },
  {
    id: "perintah-bot",
    name: "perintah-bot",
    topic: "Uji perintah /tr, /id2ja, /ja2id, /play, dan reaksi bendera",
  },
];

interface SimMusicState {
  current: MusicTrack | null;
  queue: MusicTrack[];
  isPaused: boolean;
  volume: number;
  loopMode: MusicLoopMode;
  voiceChannelName: string;
}

function getSafeExternalUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function formatCurrentTime(): string {
  const now = new Date();
  const h = String(now.getHours()).padStart(2, "0");
  const m = String(now.getMinutes()).padStart(2, "0");
  return `${h}:${m}`;
}

export function DiscordSimulator({ config }: DiscordSimulatorProps) {
  const [activeChannel, setActiveChannel] = useState<ChannelId>("umum-id-jp");
  const [messages, setMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [inputText, setInputText] = useState("");
  const [senderRole, setSenderRole] = useState<"id-user" | "jp-user">("id-user");
  const [interactionMode, setInteractionMode] = useState<"chat" | "translate">(
    config.enableNaturalChat ? "chat" : "translate"
  );
  const [direction, setDirection] = useState<TranslationDirection>("auto");
  const [register, setRegister] = useState<TranslationRegister>(config.defaultRegister);
  const [isTranslating, setIsTranslating] = useState(false);
  const [musicState, setMusicState] = useState<SimMusicState>({
    current: null,
    queue: [],
    isPaused: false,
    volume: config.defaultMusicVolume ?? 80,
    loopMode: "off",
    voiceChannelName: "Voice Lounge",
  });

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setRegister(config.defaultRegister);
  }, [config.defaultRegister]);

  useEffect(() => {
    setMusicState((prev) => ({ ...prev, volume: config.defaultMusicVolume ?? 80 }));
  }, [config.defaultMusicVolume]);

  useEffect(() => {
    if (!config.enableNaturalChat && interactionMode === "chat") {
      setInteractionMode("translate");
    }
  }, [config.enableNaturalChat, interactionMode]);

  const channelMeta = CHANNELS.find((c) => c.id === activeChannel) ?? CHANNELS[0];
  const visibleMessages = messages.filter((m) => m.channelId === activeChannel);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [visibleMessages.length, isTranslating]);

  const requestTranslation = async (
    text: string,
    targetDirection: TranslationDirection,
    targetRegister: TranslationRegister
  ): Promise<TranslationResult> => {
    const response = await fetch("/api/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text,
        direction: targetDirection,
        register: targetRegister,
        glossary: config.glossary,
        includeVocabulary: config.showVocabulary,
      }),
    });

    const data = (await response.json()) as TranslationResult & { error?: string };
    if (!response.ok) {
      throw new Error(data.error || "Gagal menerjemahkan pesan.");
    }
    return data;
  };

  const requestNaturalChat = async (
    text: string,
    authorName: string
  ): Promise<ChatReplyResult> => {
    const history = messages
      .filter((m) => m.channelId === activeChannel && !m.isPending && !m.isError)
      .slice(-8)
      .map((m) => ({
        role: m.authorRole === "bot" ? ("assistant" as const) : ("user" as const),
        author: m.authorName,
        content: m.chatReply?.reply || m.translationResult?.translation || m.content,
      }))
      .filter((h) => h.content.trim().length > 0);

    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        authorName,
        botName: config.botName || "KotobaBridge",
        personality: config.chatPersonality,
        register,
        history,
        glossary: config.glossary,
      }),
    });

    const data = (await response.json()) as ChatReplyResult & { error?: string };
    if (!response.ok) {
      throw new Error(data.error || "Gagal menghubungi layanan AI.");
    }
    return data;
  };

  const requestMusicResolve = async (
    query: string,
    requestedBy: string
  ): Promise<{ source: MusicSource; playlistTitle?: string; tracks: MusicTrack[] }> => {
    const response = await fetch("/api/music/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, requestedBy }),
    });
    const data = (await response.json()) as {
      source: MusicSource;
      playlistTitle?: string;
      tracks: MusicTrack[];
      error?: string;
    };
    if (!response.ok) {
      throw new Error(data.error || "Gagal memuat lagu dari YouTube atau Spotify.");
    }
    return data;
  };

  const handleMusicControl = (action: "toggle-pause" | "skip" | "stop" | "cycle-loop") => {
    setMusicState((prev) => {
      if (action === "toggle-pause") {
        if (!prev.current) return prev;
        return { ...prev, isPaused: !prev.isPaused };
      }
      if (action === "skip") {
        const next = prev.queue[0] ?? null;
        const rest = prev.queue.slice(1);
        if (prev.loopMode === "queue" && prev.current) {
          rest.push(prev.current);
        }
        return { ...prev, current: next, queue: rest, isPaused: false };
      }
      if (action === "stop") {
        return { ...prev, current: null, queue: [], isPaused: false };
      }
      const order: MusicLoopMode[] = ["off", "track", "queue"];
      const nextLoop = order[(order.indexOf(prev.loopMode) + 1) % order.length];
      return { ...prev, loopMode: nextLoop };
    });
  };

  const parseCommandFromText = (raw: string): {
    text: string;
    direction: TranslationDirection;
    commandBadge?: string;
  } => {
    const trimmed = raw.trim();
    const p = config.prefix || "!";

    if (trimmed.startsWith("/id2ja ")) {
      return { text: trimmed.slice(7).trim(), direction: "id-to-ja", commandBadge: "/id2ja" };
    }
    if (trimmed.startsWith("/ja2id ")) {
      return { text: trimmed.slice(7).trim(), direction: "ja-to-id", commandBadge: "/ja2id" };
    }
    if (trimmed.startsWith("/tr ")) {
      return { text: trimmed.slice(4).trim(), direction: "auto", commandBadge: "/tr" };
    }
    if (trimmed.startsWith(`${p}ja `)) {
      return {
        text: trimmed.slice(p.length + 3).trim(),
        direction: "id-to-ja",
        commandBadge: `${p}ja`,
      };
    }
    if (trimmed.startsWith(`${p}id `)) {
      return {
        text: trimmed.slice(p.length + 3).trim(),
        direction: "ja-to-id",
        commandBadge: `${p}id`,
      };
    }
    if (trimmed.startsWith(`${p}tr `)) {
      return {
        text: trimmed.slice(p.length + 3).trim(),
        direction: "auto",
        commandBadge: `${p}tr`,
      };
    }
    return { text: trimmed, direction };
  };

  const sendMessage = async (
    rawText: string,
    overrideDirection?: TranslationDirection,
    overrideRole?: "id-user" | "jp-user"
  ) => {
    const trimmed = rawText.trim();
    if (!trimmed || isTranslating) return;

    const parsed = parseCommandFromText(trimmed);
    const effectiveDirection = overrideDirection ?? parsed.direction;
    const role = overrideRole ?? senderRole;
    const authorName = role === "id-user" ? "Raka Pratama" : "Haruka Sato";
    const avatar = role === "id-user" ? AVATARS.idUser : AVATARS.jpUser;
    const time = formatCurrentTime();
    const userMsgId = `u-${Date.now()}`;
    const pendingBotId = `b-${Date.now() + 1}`;

    // Handle simulated music & voice commands (/join, /leave, /play, /music, !join, !play, ...)
    const lowerCmd = trimmed.toLowerCase();
    const p = (config.prefix || "!").toLowerCase();
    const isMusicCmd =
      lowerCmd === "/join" ||
      lowerCmd.startsWith("/join ") ||
      lowerCmd === "/leave" ||
      lowerCmd === `${p}join` ||
      lowerCmd.startsWith(`${p}join `) ||
      lowerCmd === `${p}leave` ||
      lowerCmd.startsWith("/play ") ||
      lowerCmd === "/play" ||
      lowerCmd.startsWith("/music") ||
      lowerCmd.startsWith(`${p}play `) ||
      lowerCmd.startsWith(`${p}p `) ||
      lowerCmd === `${p}skip` ||
      lowerCmd === `${p}pause` ||
      lowerCmd === `${p}resume` ||
      lowerCmd === `${p}stop` ||
      lowerCmd === `${p}queue` ||
      lowerCmd === `${p}np`;

    if (isMusicCmd) {
      const botName = config.botName || "KotobaBridge";
      const tokens = trimmed.split(/\s+/);
      const root = tokens[0].toLowerCase();
      let sub = "play";
      let argText = "";

      if (root === "/play" || root === `${p}play` || root === `${p}p`) {
        sub = "play";
        argText = trimmed.slice(tokens[0].length).trim();
      } else if (root === "/join" || root === `${p}join`) {
        sub = "join";
        argText = trimmed.slice(tokens[0].length).trim();
      } else if (root === "/leave" || root === `${p}leave`) {
        sub = "stop";
      } else if (root === "/music") {
        sub = (tokens[1] || "queue").toLowerCase();
        argText = tokens.slice(2).join(" ").trim();
      } else {
        sub = root.slice(p.length);
        argText = tokens.slice(1).join(" ").trim();
      }

      const userCmdMsg: ChatMessage = {
        id: userMsgId,
        channelId: activeChannel,
        authorName,
        authorRole: role,
        avatar,
        timestamp: time,
        content: trimmed,
        commandBadge: root === "/music" ? `/music ${sub}` : root,
      };

      if (!config.enableMusicCommands) {
        setMessages((prev) => [
          ...prev,
          userCmdMsg,
          {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "Fitur pemutar musik sedang dinonaktifkan pada tab Konfigurasi.",
            isError: true,
          },
        ]);
        setInputText("");
        return;
      }

      if (sub === "join") {
        const targetVc = argText || "Voice Lounge";
        setMusicState((prev) => ({ ...prev, voiceChannelName: targetVc }));
        setMessages((prev) => [
          ...prev,
          userCmdMsg,
          {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "",
            replyToId: userMsgId,
            replyToAuthor: authorName,
            replyToPreview: trimmed,
            systemEmbed: {
              title: "Terhubung ke Voice Channel",
              description: `Bot berhasil masuk ke ${targetVc}. Gunakan /play <judul atau link> untuk memutar musik atau /leave untuk keluar.`,
              accentColor: config.embedColor || "#5865F2",
              footer: `${botName} · Voice & Musik (simulasi)`,
            },
          },
        ]);
        setInputText("");
        return;
      }

      if (sub === "play") {
        if (!argText) {
          setMessages((prev) => [
            ...prev,
            userCmdMsg,
            {
              id: pendingBotId,
              channelId: activeChannel,
              authorName: botName,
              authorRole: "bot",
              avatar: AVATARS.bot,
              timestamp: time,
              content: "Contoh penggunaan: `/play YOASOBI Idol` atau `/play https://open.spotify.com/track/...`",
            },
          ]);
          setInputText("");
          return;
        }

        setMessages((prev) => [
          ...prev,
          userCmdMsg,
          {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "",
            replyToId: userMsgId,
            replyToAuthor: authorName,
            replyToPreview: trimmed,
            isPending: true,
          },
        ]);
        setInputText("");
        setIsTranslating(true);

        try {
          const resolved = await requestMusicResolve(argText, authorName);
          const startedImmediately = !musicState.current;
          const nextQueuePos = musicState.queue.length + 1;

          setMusicState((prev) => {
            if (!prev.current) {
              return {
                ...prev,
                current: resolved.tracks[0] ?? null,
                queue: [...prev.queue, ...resolved.tracks.slice(1)],
                isPaused: false,
              };
            }
            return {
              ...prev,
              queue: [...prev.queue, ...resolved.tracks],
            };
          });

          setMessages((prev) =>
            prev.map((m) =>
              m.id === pendingBotId
                ? {
                    ...m,
                    isPending: false,
                    musicCard: resolved.playlistTitle
                      ? {
                          kind: "playlist",
                          track: resolved.tracks[0],
                          playlistTitle: resolved.playlistTitle,
                          addedCount: resolved.tracks.length,
                          upcoming: resolved.tracks.slice(0, 5),
                          volume: musicState.volume,
                          loopMode: musicState.loopMode,
                          voiceChannelName: musicState.voiceChannelName,
                        }
                      : {
                          kind: startedImmediately ? "nowplaying" : "queued",
                          track: resolved.tracks[0],
                          queuePosition: nextQueuePos,
                          volume: musicState.volume,
                          loopMode: musicState.loopMode,
                          isPaused: false,
                          voiceChannelName: musicState.voiceChannelName,
                        },
                  }
                : m
            )
          );
        } catch (err) {
          const message =
            err instanceof Error ? err.message : "Gagal memuat lagu dari YouTube atau Spotify.";
          setMessages((prev) =>
            prev.map((m) =>
              m.id === pendingBotId
                ? { ...m, isPending: false, isError: true, content: message }
                : m
            )
          );
        } finally {
          setIsTranslating(false);
        }
        return;
      }

      let botReply: ChatMessage;
      if (sub === "pause") {
        handleMusicControl("toggle-pause");
        botReply = {
          id: pendingBotId,
          channelId: activeChannel,
          authorName: botName,
          authorRole: "bot",
          avatar: AVATARS.bot,
          timestamp: time,
          content: musicState.current
            ? musicState.isPaused
              ? "Musik dilanjutkan kembali."
              : "Musik dijeda. Gunakan `/music resume` untuk melanjutkan."
            : "Tidak ada lagu yang sedang diputar.",
        };
      } else if (sub === "resume") {
        setMusicState((prev) => ({ ...prev, isPaused: false }));
        botReply = {
          id: pendingBotId,
          channelId: activeChannel,
          authorName: botName,
          authorRole: "bot",
          avatar: AVATARS.bot,
          timestamp: time,
          content: musicState.current ? "Musik dilanjutkan kembali." : "Tidak ada musik yang sedang dijeda.",
        };
      } else if (sub === "skip") {
        const skippedTitle = musicState.current?.title;
        handleMusicControl("skip");
        botReply = {
          id: pendingBotId,
          channelId: activeChannel,
          authorName: botName,
          authorRole: "bot",
          avatar: AVATARS.bot,
          timestamp: time,
          content: skippedTitle ? `Melewati lagu **${skippedTitle}**.` : "Tidak ada lagu yang sedang diputar.",
        };
      } else if (sub === "stop") {
        handleMusicControl("stop");
        botReply = {
          id: pendingBotId,
          channelId: activeChannel,
          authorName: botName,
          authorRole: "bot",
          avatar: AVATARS.bot,
          timestamp: time,
          content: "Musik dihentikan, antrean dikosongkan, dan bot keluar dari voice channel.",
        };
      } else if (sub === "volume") {
        const nextVol = Math.min(200, Math.max(1, Number(argText) || musicState.volume));
        setMusicState((prev) => ({ ...prev, volume: nextVol }));
        botReply = {
          id: pendingBotId,
          channelId: activeChannel,
          authorName: botName,
          authorRole: "bot",
          avatar: AVATARS.bot,
          timestamp: time,
          content: `Volume musik diatur ke **${nextVol}%**.`,
        };
      } else if (sub === "loop") {
        const mode: MusicLoopMode =
          argText === "track" || argText === "queue" || argText === "off"
            ? argText
            : musicState.loopMode === "off"
              ? "track"
              : musicState.loopMode === "track"
                ? "queue"
                : "off";
        setMusicState((prev) => ({ ...prev, loopMode: mode }));
        botReply = {
          id: pendingBotId,
          channelId: activeChannel,
          authorName: botName,
          authorRole: "bot",
          avatar: AVATARS.bot,
          timestamp: time,
          content: `Mode loop diatur: **${mode === "off" ? "Nonaktif" : mode === "track" ? "Ulangi Lagu Ini" : "Ulangi Antrean"}**.`,
        };
      } else if (sub === "shuffle") {
        setMusicState((prev) => {
          const copy = [...prev.queue];
          for (let i = copy.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
          }
          return { ...prev, queue: copy };
        });
        botReply = {
          id: pendingBotId,
          channelId: activeChannel,
          authorName: botName,
          authorRole: "bot",
          avatar: AVATARS.bot,
          timestamp: time,
          content:
            musicState.queue.length >= 2
              ? `Antrean (${musicState.queue.length} lagu) berhasil diacak.`
              : "Minimal ada 2 lagu di antrean untuk mengacak.",
        };
      } else if (sub === "nowplaying" || sub === "np") {
        botReply = musicState.current
          ? {
              id: pendingBotId,
              channelId: activeChannel,
              authorName: botName,
              authorRole: "bot",
              avatar: AVATARS.bot,
              timestamp: time,
              content: "",
              musicCard: {
                kind: "nowplaying",
                track: musicState.current,
                volume: musicState.volume,
                loopMode: musicState.loopMode,
                isPaused: musicState.isPaused,
                voiceChannelName: "Voice Lounge",
              },
            }
          : {
              id: pendingBotId,
              channelId: activeChannel,
              authorName: botName,
              authorRole: "bot",
              avatar: AVATARS.bot,
              timestamp: time,
              content: "Belum ada lagu yang sedang diputar. Gunakan `/play <judul atau link>`.",
            };
      } else {
        botReply = {
          id: pendingBotId,
          channelId: activeChannel,
          authorName: botName,
          authorRole: "bot",
          avatar: AVATARS.bot,
          timestamp: time,
          content: "",
          musicCard: {
            kind: "queue",
            track: musicState.current ?? undefined,
            upcoming: musicState.queue,
            volume: musicState.volume,
            loopMode: musicState.loopMode,
            isPaused: musicState.isPaused,
            voiceChannelName: "Voice Lounge",
          },
        };
      }

      setMessages((prev) => [...prev, userCmdMsg, botReply]);
      setInputText("");
      return;
    }

    // Handle simulated moderation & admin commands locally
    if (
      lowerCmd.startsWith("/role") ||
      lowerCmd.startsWith("/pesan") ||
      lowerCmd.startsWith("/admin")
    ) {
      const botName = config.botName || "KotobaBridge";
      const cmdRoot = lowerCmd.split(/\s+/)[0];
      const userCmdMsg: ChatMessage = {
        id: userMsgId,
        channelId: activeChannel,
        authorName,
        authorRole: role,
        avatar,
        timestamp: time,
        content: trimmed,
        commandBadge: cmdRoot,
      };

      const parts = trimmed.split(/\s+/);
      const sub = (parts[1] || "").toLowerCase();
      let botReply: ChatMessage;

      if (cmdRoot === "/role") {
        if (!config.enableRoleCommands) {
          botReply = {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "Perintah /role sedang dinonaktifkan pada tab Konfigurasi.",
            isError: true,
          };
        } else if (sub === "tambah" || sub === "hapus") {
          const targetUser = parts[2] || "@anggota";
          const targetRole = parts.slice(3).join(" ") || "@Member";
          const isAdd = sub === "tambah";
          botReply = {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "",
            replyToId: userMsgId,
            replyToAuthor: authorName,
            replyToPreview: trimmed,
            systemEmbed: {
              title: isAdd ? "Role Ditambahkan" : "Role Dicabut",
              description: isAdd
                ? `Role ${targetRole} berhasil diberikan kepada ${targetUser}.`
                : `Role ${targetRole} berhasil dicabut dari ${targetUser}.`,
              accentColor: isAdd ? "#16A34A" : "#D97706",
              footer: `${botName} · Manage Roles (simulasi)`,
            },
          };
        } else {
          botReply = {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "",
            replyToId: userMsgId,
            replyToAuthor: authorName,
            replyToPreview: trimmed,
            systemEmbed: {
              title: "Daftar Role Server (4)",
              description: "Urutan posisi dari tertinggi ke terendah.",
              accentColor: config.embedColor || "#5865F2",
              fields: [
                { label: "@Admin", value: "2 anggota" },
                { label: "@Moderator", value: "4 anggota" },
                { label: "@Native JP", value: "28 anggota" },
                { label: "@Pelajar ID", value: "64 anggota" },
              ],
              footer: `${botName} · Manage Roles (simulasi)`,
            },
          };
        }
      } else if (cmdRoot === "/pesan") {
        if (!config.enableMessageCommands) {
          botReply = {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "Perintah /pesan sedang dinonaktifkan pada tab Konfigurasi.",
            isError: true,
          };
        } else if (sub === "hapus") {
          const parsedCount = Math.min(Math.max(Number(parts[2]) || 1, 1), 100);
          botReply = {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "",
            replyToId: userMsgId,
            replyToAuthor: authorName,
            replyToPreview: trimmed,
            systemEmbed: {
              title: "Pesan Dihapus",
              description: `Akan menghapus ${parsedCount} pesan terbaru di #${channelMeta.name} (pesan lebih dari 14 hari dilewati sesuai batas Discord).`,
              accentColor: "#D97706",
              footer: `${botName} · Manage Messages (simulasi)`,
            },
          };
        } else if (sub === "pin" || sub === "unpin") {
          const msgId = parts[2] || "1234567890";
          botReply = {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "",
            replyToId: userMsgId,
            replyToAuthor: authorName,
            replyToPreview: trimmed,
            systemEmbed: {
              title: sub === "pin" ? "Pesan Disematkan" : "Sematan Dilepas",
              description: `Pesan dengan ID ${msgId} di #${channelMeta.name} berhasil ${
                sub === "pin" ? "di-pin" : "di-unpin"
              }.`,
              accentColor: config.embedColor || "#5865F2",
              footer: `${botName} · Manage Messages (simulasi)`,
            },
          };
        } else {
          botReply = {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "Gunakan: /pesan hapus <1-100>, /pesan pin <message_id>, atau /pesan unpin <message_id>.",
          };
        }
      } else {
        if (!config.enableAdminCommands) {
          botReply = {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "Perintah /admin sedang dinonaktifkan pada tab Konfigurasi.",
            isError: true,
          };
        } else if (sub === "kunci") {
          const status = (parts[2] || "lock").toLowerCase();
          const isUnlock = status === "unlock" || status === "buka";
          botReply = {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "",
            replyToId: userMsgId,
            replyToAuthor: authorName,
            replyToPreview: trimmed,
            systemEmbed: {
              title: isUnlock ? "Channel Dibuka" : "Channel Dikunci",
              description: isUnlock
                ? `Channel #${channelMeta.name} kini dapat kembali menerima pesan dari @everyone.`
                : `Izin kirim pesan @everyone di #${channelMeta.name} dinonaktifkan sementara.`,
              accentColor: isUnlock ? "#16A34A" : "#DC2626",
              footer: `${botName} · Administrator (simulasi)`,
            },
          };
        } else if (sub === "slowmode") {
          const detik = Math.min(Math.max(Number(parts[2]) || 0, 0), 21600);
          botReply = {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "",
            replyToId: userMsgId,
            replyToAuthor: authorName,
            replyToPreview: trimmed,
            systemEmbed: {
              title: "Slowmode Diperbarui",
              description:
                detik === 0
                  ? `Slowmode di #${channelMeta.name} dinonaktifkan.`
                  : `Jeda kirim pesan di #${channelMeta.name} diatur ke ${detik} detik.`,
              accentColor: config.embedColor || "#5865F2",
              footer: `${botName} · Administrator (simulasi)`,
            },
          };
        } else {
          botReply = {
            id: pendingBotId,
            channelId: activeChannel,
            authorName: botName,
            authorRole: "bot",
            avatar: AVATARS.bot,
            timestamp: time,
            content: "",
            replyToId: userMsgId,
            replyToAuthor: authorName,
            replyToPreview: trimmed,
            systemEmbed: {
              title: "Komunitas ID-JP",
              description: "Ringkasan server untuk perintah /admin info.",
              accentColor: config.embedColor || "#5865F2",
              fields: [
                { label: "Total Anggota", value: "98" },
                { label: "Channel", value: "12" },
                { label: "Role", value: "4" },
                { label: "Boost Level", value: "Level 1" },
              ],
              footer: `${botName} · Administrator (simulasi)`,
            },
          };
        }
      }

      setMessages((prev) => [...prev, userCmdMsg, botReply]);
      setInputText("");
      return;
    }

    const useNaturalChat =
      !parsed.commandBadge &&
      !overrideDirection &&
      interactionMode === "chat" &&
      config.enableNaturalChat;

    const userMessage: ChatMessage = {
      id: userMsgId,
      channelId: activeChannel,
      authorName,
      authorRole: role,
      avatar,
      timestamp: time,
      content: trimmed,
      commandBadge: parsed.commandBadge,
      reactions:
        !useNaturalChat && config.enableReactionFlags
          ? [{ emoji: effectiveDirection === "ja-to-id" ? "🇮🇩" : "🇯🇵", count: 1 }]
          : [],
    };

    const pendingBotMsg: ChatMessage = {
      id: pendingBotId,
      channelId: activeChannel,
      authorName: config.botName || "KotobaBridge",
      authorRole: "bot",
      avatar: AVATARS.bot,
      timestamp: time,
      content: "",
      replyToId: userMsgId,
      replyToAuthor: authorName,
      replyToPreview: parsed.text || trimmed,
      isPending: true,
    };

    setMessages((prev) => [...prev, userMessage, pendingBotMsg]);
    setInputText("");
    setIsTranslating(true);

    try {
      if (useNaturalChat) {
        const chatRes = await requestNaturalChat(trimmed, authorName);
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id === userMsgId && config.autoEmojiReaction && chatRes.reactionEmoji) {
              return {
                ...m,
                reactions: [{ emoji: chatRes.reactionEmoji, count: 1 }],
              };
            }
            if (m.id === pendingBotId) {
              return {
                ...m,
                isPending: false,
                content: chatRes.reply,
                chatReply: chatRes,
              };
            }
            return m;
          })
        );
      } else {
        const result = await requestTranslation(
          parsed.text || trimmed,
          effectiveDirection,
          register
        );
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pendingBotId ? { ...m, isPending: false, translationResult: result } : m
          )
        );
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menghubungi layanan AI.";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === pendingBotId
            ? { ...m, isPending: false, isError: true, content: message }
            : m
        )
      );
    } finally {
      setIsTranslating(false);
    }
  };

  const handleReactionTranslate = async (msg: ChatMessage, emoji: "🇯🇵" | "🇮🇩") => {
    if (isTranslating || !msg.content.trim()) return;
    const targetDir: TranslationDirection = emoji === "🇯🇵" ? "id-to-ja" : "ja-to-id";
    const pendingBotId = `br-${Date.now()}`;
    const time = formatCurrentTime();

    setMessages((prev) => [
      ...prev.map((m) => {
        if (m.id !== msg.id) return m;
        const existing = m.reactions ?? [];
        const match = existing.find((r) => r.emoji === emoji);
        const nextReactions = match
          ? existing.map((r) =>
              r.emoji === emoji ? { ...r, count: r.count + 1, reacted: true } : r
            )
          : [...existing, { emoji, count: 1, reacted: true }];
        return { ...m, reactions: nextReactions };
      }),
      {
        id: pendingBotId,
        channelId: activeChannel,
        authorName: config.botName || "KotobaBridge",
        authorRole: "bot",
        avatar: AVATARS.bot,
        timestamp: time,
        content: "",
        replyToId: msg.id,
        replyToAuthor: msg.authorName,
        replyToPreview: msg.content,
        isPending: true,
      },
    ]);

    setIsTranslating(true);
    try {
      const result = await requestTranslation(msg.content, targetDir, register);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === pendingBotId ? { ...m, isPending: false, translationResult: result } : m
        )
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menerjemahkan via reaksi.";
      setMessages((prev) =>
        prev.map((m) =>
          m.id === pendingBotId
            ? { ...m, isPending: false, isError: true, content: message }
            : m
        )
      );
    } finally {
      setIsTranslating(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(inputText);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(inputText);
    }
  };

  const handleReset = () => {
    setMessages(INITIAL_MESSAGES);
  };

  return (
    <div className="flex flex-col lg:flex-row h-full min-h-[600px] border border-[#262D3D] rounded-xl overflow-hidden bg-[#151921]">
      {/* Channel Column */}
      <div className="lg:w-56 shrink-0 bg-[#12161E] border-b lg:border-b-0 lg:border-r border-[#262D3D] flex flex-col">
        <div className="px-4 py-3.5 border-b border-[#262D3D]">
          <div className="text-sm font-semibold text-[#F1F5F9] truncate">
            Komunitas ID-JP
          </div>
          <div className="text-[11px] text-[#64748B] mt-0.5">Simulasi server Discord</div>
        </div>

        <div className="p-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-x-visible">
          <div className="hidden lg:block px-2 pt-1.5 pb-1 text-[11px] font-medium text-[#64748B]">
            Channel teks
          </div>
          {CHANNELS.map((ch) => {
            const active = ch.id === activeChannel;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => setActiveChannel(ch.id)}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-md text-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? "bg-[#212735] text-[#F8FAFC] font-medium"
                    : "text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#191E28]"
                }`}
              >
                {ch.isVoice ? (
                  <Volume2 className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
                ) : (
                  <Hash className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
                )}
                <span>{ch.name}</span>
              </button>
            );
          })}
        </div>

        <div className="hidden lg:block mt-auto p-3 border-t border-[#262D3D] space-y-2.5">
          <div className="text-[11px] font-medium text-[#64748B]">Perintah aktif</div>
          <div className="space-y-1.5 text-xs font-mono text-[#94A3B8]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#CBD5E1]">/tr</span>
              <span className="font-sans text-[11px] text-[#64748B]">Auto</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#CBD5E1]">/id2ja</span>
              <span className="font-sans text-[11px] text-[#64748B]">ID → JA</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#CBD5E1]">/ja2id</span>
              <span className="font-sans text-[11px] text-[#64748B]">JA → ID</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#CBD5E1]">{config.prefix || "!"}tr</span>
              <span className="font-sans text-[11px] text-[#64748B]">Prefix</span>
            </div>
            {config.enableMusicCommands && (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#CBD5E1]">{config.prefix || "!"}join</span>
                  <span className="font-sans text-[11px] text-[#64748B]">Voice</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#CBD5E1]">{config.prefix || "!"}play</span>
                  <span className="font-sans text-[11px] text-[#64748B]">YT / Spotify</span>
                </div>
              </>
            )}
            {config.enableRoleCommands && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#CBD5E1]">/role</span>
                <span className="font-sans text-[11px] text-[#64748B]">Roles</span>
              </div>
            )}
            {config.enableMessageCommands && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#CBD5E1]">/pesan</span>
                <span className="font-sans text-[11px] text-[#64748B]">Messages</span>
              </div>
            )}
            {config.enableAdminCommands && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#CBD5E1]">/admin</span>
                <span className="font-sans text-[11px] text-[#64748B]">Admin</span>
              </div>
            )}
          </div>
          <div className="pt-2 border-t border-[#222836] flex items-center gap-2">
            <Avatar src={AVATARS.bot} alt={config.botName || "KotobaBridge"} size="sm" />
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#E2E8F0] truncate">
                {config.botName || "KotobaBridge"}
              </div>
              <div className="text-[11px] text-[#64748B]">
                Glosarium: <span className="tabular-nums">{config.glossary.length}</span> istilah
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Chat Viewport */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#1A1F2A]">
        {/* Channel Header */}
        <div className="px-5 py-3 border-b border-[#262D3D] flex items-center justify-between gap-4 bg-[#171C26]">
          <div className="flex items-center gap-2 min-w-0">
            <Hash className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
            <span className="text-sm font-semibold text-[#F8FAFC] whitespace-nowrap">
              {channelMeta.name}
            </span>
            <span className="hidden sm:inline text-[#475569]" aria-hidden="true">·</span>
            <span className="hidden sm:inline text-xs text-[#94A3B8] truncate">
              {channelMeta.topic}
            </span>
          </div>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Reset contoh percakapan"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {visibleMessages.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#64748B]">
              Belum ada pesan di #{channelMeta.name}. Kirim pesan pertama di bawah.
            </div>
          ) : (
            visibleMessages.map((msg) => {
              const isBot = msg.authorRole === "bot";
              return (
                <div key={msg.id} className="group">
                  {msg.replyToAuthor && (
                    <div className="flex items-center gap-1.5 pl-12 mb-1 text-xs text-[#64748B] truncate">
                      <CornerUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="font-medium text-[#94A3B8] shrink-0">
                        {msg.replyToAuthor}
                      </span>
                      <span className="truncate">{msg.replyToPreview}</span>
                    </div>
                  )}

                  <div className="flex items-start gap-3">
                    <Avatar src={msg.avatar} alt={msg.authorName} size="lg" className="mt-0.5" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span
                          className={`text-sm font-semibold ${
                            isBot ? "text-[#818CF8]" : "text-[#F1F5F9]"
                          }`}
                        >
                          {msg.authorName}
                        </span>
                        {isBot && (
                          <span className="text-[11px] font-medium text-[#818CF8]">Bot</span>
                        )}
                        <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
                          {msg.timestamp}
                        </span>
                        {msg.commandBadge && (
                          <span className="text-[11px] text-[#94A3B8] font-mono">
                            via {msg.commandBadge}
                          </span>
                        )}
                      </div>

                      {msg.isPending ? (
                        <div className="mt-2 inline-flex items-center gap-2 text-xs text-[#94A3B8]">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5865F2]" />
                          <span>Sedang menerjemahkan...</span>
                        </div>
                      ) : msg.isError ? (
                        <div className="mt-2 p-3 rounded-lg bg-[#2A191D] border border-[#5B2630] text-xs text-[#FCA5A5] max-w-xl">
                          {msg.content}
                        </div>
                      ) : msg.translationResult ? (
                        <DiscordEmbed result={msg.translationResult} config={config} />
                      ) : msg.chatReply ? (
                        <div className="mt-1 space-y-2 max-w-2xl">
                          <p className="text-[15px] leading-relaxed text-[#E2E8F0] whitespace-pre-wrap break-words font-jp">
                            {msg.chatReply.reply}
                          </p>
                          {msg.chatReply.bilingualPhrase && (
                            <div
                              className="rounded-lg bg-[#141820] border border-[#262D3D] p-3.5 space-y-1.5"
                              style={{
                                borderTop: `2px solid ${config.embedColor || "#5865F2"}`,
                              }}
                            >
                              <div className="text-sm font-semibold text-[#F8FAFC] font-jp">
                                {msg.chatReply.bilingualPhrase}
                              </div>
                              {msg.chatReply.bilingualRomaji && (
                                <div className="text-xs font-mono text-[#CBD5E1]">
                                  {msg.chatReply.bilingualRomaji}
                                </div>
                              )}
                              {msg.chatReply.bilingualMeaning && (
                                <div className="text-xs text-[#94A3B8]">
                                  {msg.chatReply.bilingualMeaning}
                                </div>
                              )}
                            </div>
                          )}
                          {config.enableAutoEscalation && msg.chatReply.needsEscalation && (
                            <div
                              className="rounded-lg bg-[#141820] border border-[#262D3D] p-3.5 space-y-1.5"
                              style={{
                                borderTop: `2px solid ${
                                  msg.chatReply.escalationType === "complaint" ? "#D97706" : "#5865F2"
                                }`,
                              }}
                            >
                              <div className="text-xs font-semibold text-[#F8FAFC]">
                                {msg.chatReply.escalationType === "complaint"
                                  ? "Laporan Keluhan"
                                  : "Butuh Bantuan / Penjelasan"}
                              </div>
                              <div className="text-xs text-[#CBD5E1]">
                                Mohon bantuannya{" "}
                                <span className="px-1.5 py-0.5 rounded bg-[#27315A] text-[#A5B4FC] font-medium">
                                  @{config.supportOwnerLabel || "Admin Server"}
                                </span>
                                {config.supportOwnerId ? (
                                  <span className="ml-1.5 text-[11px] font-mono text-[#64748B]">
                                    ({config.supportOwnerId})
                                  </span>
                                ) : null}
                              </div>
                              {msg.chatReply.escalationReason && (
                                <div className="text-xs text-[#94A3B8]">
                                  {msg.chatReply.escalationReason}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      ) : msg.musicCard ? (
                        <div
                          className="mt-2 max-w-xl rounded-lg bg-[#141820] border border-[#262D3D] p-4 space-y-3"
                          style={{
                            borderTop: `2px solid ${
                              msg.musicCard.track?.source === "spotify"
                                ? "#1DB954"
                                : config.embedColor || "#5865F2"
                            }`,
                          }}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="text-xs font-semibold text-[#F8FAFC] flex items-center gap-2">
                              <Music2 className="w-3.5 h-3.5 text-[#818CF8]" aria-hidden="true" />
                              <span>
                                {msg.musicCard.kind === "playlist"
                                  ? `Playlist Ditambahkan (${msg.musicCard.addedCount ?? 0} lagu)`
                                  : msg.musicCard.kind === "queued"
                                    ? `Ditambahkan ke Antrean (#${msg.musicCard.queuePosition ?? 1})`
                                    : msg.musicCard.kind === "queue"
                                      ? `Antrean Musik (${msg.musicCard.upcoming?.length ?? 0} menunggu)`
                                      : msg.musicCard.isPaused
                                        ? "Dijeda"
                                        : `Sedang Diputar · ${msg.musicCard.voiceChannelName}`}
                              </span>
                            </div>
                            {msg.musicCard.track && (
                              <span className="text-[11px] font-medium text-[#94A3B8] shrink-0">
                                {msg.musicCard.track.source === "spotify"
                                  ? "Spotify → YouTube"
                                  : "YouTube"}
                              </span>
                            )}
                          </div>

                          {msg.musicCard.playlistTitle && (
                            <div className="text-sm font-semibold text-[#F1F5F9]">
                              {msg.musicCard.playlistTitle}
                            </div>
                          )}

                          {msg.musicCard.track && msg.musicCard.kind !== "playlist" && (
                            <div className="flex items-start gap-3">
                              {msg.musicCard.track.thumbnail && (
                                <img
                                  src={msg.musicCard.track.thumbnail}
                                  alt={msg.musicCard.track.title}
                                  className="w-16 h-16 rounded-md object-cover shrink-0 border border-[#262D3D]"
                                  referrerPolicy="no-referrer"
                                />
                              )}
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="text-sm font-semibold text-[#F8FAFC] line-clamp-2">
                                  {msg.musicCard.track.title}
                                </div>
                                <div className="text-xs text-[#94A3B8] truncate">
                                  {msg.musicCard.track.artist}
                                </div>
                                <div className="flex items-center gap-3 text-[11px] text-[#64748B] font-mono tabular-nums pt-0.5">
                                  <span>{msg.musicCard.track.durationLabel}</span>
                                  <span>Vol {msg.musicCard.volume}%</span>
                                  {getSafeExternalUrl(msg.musicCard.track.originalUrl) && (
                                    <a
                                      href={getSafeExternalUrl(msg.musicCard.track.originalUrl)!}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 font-sans text-[#818CF8] hover:text-[#A5B4FC]"
                                    >
                                      <span>Buka</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}

                          {msg.musicCard.upcoming && msg.musicCard.upcoming.length > 0 && (
                            <div className="space-y-1.5 pt-2 border-t border-[#222836]">
                              {msg.musicCard.upcoming.slice(0, 6).map((t, idx) => (
                                <div
                                  key={`${t.id}-${idx}`}
                                  className="flex items-center justify-between gap-2 text-xs"
                                >
                                  <span className="text-[#CBD5E1] truncate">
                                    <span className="text-[#64748B] font-mono mr-1.5 tabular-nums">
                                      {idx + 1}.
                                    </span>
                                    {t.title}
                                  </span>
                                  <span className="text-[11px] text-[#64748B] font-mono tabular-nums shrink-0">
                                    {t.durationLabel}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {msg.musicCard.kind === "queue" &&
                            !msg.musicCard.track &&
                            (!msg.musicCard.upcoming || msg.musicCard.upcoming.length === 0) && (
                              <div className="text-xs text-[#64748B]">
                                Antrean kosong. Ketik <span className="font-mono text-[#CBD5E1]">/play &lt;judul atau link&gt;</span> untuk mulai memutar musik.
                              </div>
                            )}
                        </div>
                      ) : msg.systemEmbed ? (
                        <div
                          className="mt-2 max-w-lg rounded-lg bg-[#141820] border border-[#262D3D] p-4 space-y-2.5"
                          style={{
                            borderTop: `2px solid ${msg.systemEmbed.accentColor || config.embedColor || "#5865F2"}`,
                          }}
                        >
                          <div className="text-sm font-semibold text-[#F8FAFC]">
                            {msg.systemEmbed.title}
                          </div>
                          <p className="text-xs leading-relaxed text-[#CBD5E1]">
                            {msg.systemEmbed.description}
                          </p>
                          {msg.systemEmbed.fields && msg.systemEmbed.fields.length > 0 && (
                            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#222836]">
                              {msg.systemEmbed.fields.map((f) => (
                                <div key={f.label}>
                                  <div className="text-[11px] text-[#64748B]">{f.label}</div>
                                  <div className="text-xs font-medium text-[#E2E8F0] tabular-nums">
                                    {f.value}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="text-[11px] text-[#64748B] pt-1">
                            {msg.systemEmbed.footer}
                          </div>
                        </div>
                      ) : (
                        <>
                          <p
                            className={`mt-1 text-[15px] leading-relaxed text-[#E2E8F0] whitespace-pre-wrap break-words ${
                              msg.authorRole === "jp-user" ? "font-jp" : ""
                            }`}
                          >
                            {msg.content}
                          </p>
                          {msg.reactions && msg.reactions.length > 0 && msg.chatReply == null && (
                            <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                              {msg.reactions.map((rx, idx) => (
                                <span
                                  key={`${rx.emoji}-${idx}`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs bg-[#141820] border border-[#262D3D] text-[#E2E8F0]"
                                >
                                  <span>{rx.emoji}</span>
                                  <span className="text-[11px] text-[#94A3B8] tabular-nums">{rx.count}</span>
                                </span>
                              ))}
                            </div>
                          )}
                          {config.enableReactionFlags && (
                            <div className="mt-2 flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                disabled={isTranslating}
                                onClick={() => void handleReactionTranslate(msg, "🇯🇵")}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-[#141820] border border-[#262D3D] hover:border-[#475569] text-[#CBD5E1] transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                title="Terjemahkan ke Bahasa Jepang"
                              >
                                <span aria-hidden="true">🇯🇵</span>
                                <span>Ke Jepang</span>
                              </button>
                              <button
                                type="button"
                                disabled={isTranslating}
                                onClick={() => void handleReactionTranslate(msg, "🇮🇩")}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-[#141820] border border-[#262D3D] hover:border-[#475569] text-[#CBD5E1] transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
                                title="Terjemahkan ke Bahasa Indonesia"
                              >
                                <span aria-hidden="true">🇮🇩</span>
                                <span>Ke Indonesia</span>
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Active Voice Music Mini-Bar */}
        {musicState.current && (
          <div className="px-5 py-2.5 border-t border-[#262D3D] bg-[#12161E] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {musicState.current.thumbnail ? (
                <img
                  src={musicState.current.thumbnail}
                  alt={musicState.current.title}
                  className="w-8 h-8 rounded object-cover shrink-0 border border-[#262D3D]"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <Music2 className="w-4 h-4 text-[#818CF8] shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#F1F5F9] truncate">
                  {musicState.current.title}
                </div>
                <div className="text-[11px] text-[#64748B] truncate tabular-nums">
                  {musicState.current.source === "spotify" ? "Spotify" : "YouTube"} ·{" "}
                  {musicState.current.artist} · {musicState.queue.length} di antrean · Vol{" "}
                  {musicState.volume}%
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => handleMusicControl("toggle-pause")}
                className="p-1.5 rounded-md text-[#CBD5E1] hover:text-white hover:bg-[#1E2433] transition-colors cursor-pointer"
                title={musicState.isPaused ? "Lanjutkan" : "Jeda"}
                aria-label={musicState.isPaused ? "Lanjutkan" : "Jeda"}
              >
                {musicState.isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={() => handleMusicControl("skip")}
                className="p-1.5 rounded-md text-[#CBD5E1] hover:text-white hover:bg-[#1E2433] transition-colors cursor-pointer"
                title="Lewati lagu"
                aria-label="Lewati lagu"
              >
                <SkipForward className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleMusicControl("cycle-loop")}
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                  musicState.loopMode !== "off"
                    ? "text-[#818CF8] bg-[#1E2433]"
                    : "text-[#94A3B8] hover:text-white hover:bg-[#1E2433]"
                }`}
                title={`Loop: ${musicState.loopMode}`}
                aria-label={`Loop: ${musicState.loopMode}`}
              >
                <Repeat className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleMusicControl("stop")}
                className="p-1.5 rounded-md text-[#94A3B8] hover:text-[#F87171] hover:bg-[#2A191D] transition-colors cursor-pointer"
                title="Hentikan musik"
                aria-label="Hentikan musik"
              >
                <Square className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Composer Controls */}
        <div className="px-5 pt-3 pb-4 border-t border-[#262D3D] bg-[#161A23] space-y-2.5">
          {/* Control bar: Mode, Direction, Register, Sender */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0E1116] border border-[#262D3D]">
                <button
                  type="button"
                  onClick={() => setInteractionMode("chat")}
                  disabled={!config.enableNaturalChat}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-45 ${
                    interactionMode === "chat"
                      ? "bg-[#5865F2] text-white"
                      : "text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  Ngobrol AI
                </button>
                <button
                  type="button"
                  onClick={() => setInteractionMode("translate")}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    interactionMode === "translate"
                      ? "bg-[#5865F2] text-white"
                      : "text-[#94A3B8] hover:text-[#F1F5F9]"
                  }`}
                >
                  Terjemah
                </button>
              </div>

              {interactionMode === "translate" && (
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0E1116] border border-[#262D3D]">
                  {(
                    [
                      { value: "auto", label: "Auto" },
                      { value: "id-to-ja", label: "ID → JA" },
                      { value: "ja-to-id", label: "JA → ID" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setDirection(opt.value)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        direction === opt.value
                          ? "bg-[#262D3D] text-[#F8FAFC]"
                          : "text-[#94A3B8] hover:text-[#F1F5F9]"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0E1116] border border-[#262D3D]">
                {(
                  [
                    { value: "casual", label: "Santai" },
                    { value: "polite", label: "Sopan" },
                    { value: "formal", label: "Formal" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setRegister(opt.value)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      register === opt.value
                        ? "bg-[#262D3D] text-[#F8FAFC]"
                        : "text-[#94A3B8] hover:text-[#E2E8F0]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setSenderRole((r) => (r === "id-user" ? "jp-user" : "id-user"))}
                className="inline-flex items-center gap-2 text-xs text-[#94A3B8] hover:text-[#F8FAFC] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                title="Ganti pengirim simulasi"
              >
                <Avatar
                  src={senderRole === "id-user" ? AVATARS.idUser : AVATARS.jpUser}
                  alt={senderRole === "id-user" ? "Raka Pratama" : "Haruka Sato"}
                  size="sm"
                />
                <span>{senderRole === "id-user" ? "Raka (ID)" : "Haruka (JP)"}</span>
              </button>
            </div>
          </div>

          {/* Input Box */}
          <form onSubmit={handleSubmit} className="flex items-end gap-2">
            <textarea
              ref={inputRef}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={2}
              placeholder={
                interactionMode === "chat"
                  ? `Ngobrol langsung tanpa command di #${channelMeta.name} (misal: Halo, bahasa jepangnya selamat makan apa ya?)...`
                  : `Ketik pesan, /id2ja, /role daftar, /pesan hapus 5, atau /admin info di #${channelMeta.name}...`
              }
              className="flex-1 resize-none rounded-lg bg-[#0E1116] border border-[#262D3D] focus:border-[#5865F2] focus:outline-none px-3.5 py-2.5 text-sm text-[#F1F5F9] placeholder-[#64748B] font-sans"
              disabled={isTranslating}
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isTranslating}
              className="h-[42px] px-4 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-45 disabled:hover:bg-[#5865F2] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isTranslating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <SendHorizontal className="w-4 h-4" />
              )}
              <span>Kirim</span>
            </button>
          </form>

          {/* Quick prompts */}
          <div className="flex items-center gap-3 overflow-x-auto pb-0.5">
            <span className="text-[11px] text-[#64748B] shrink-0">Coba cepat:</span>
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => {
                setInteractionMode("chat");
                void sendMessage("Halo! Hari ini lagi sibuk nggak? Aku pengen belajar ngobrol bahasa Jepang santai.");
              }}
              className="text-xs text-[#CBD5E1] hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              Sapa bot
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => {
                setInteractionMode("chat");
                void sendMessage("Bahasa Jepangnya 'selamat makan' dan 'terima kasih makanannya' apa ya?");
              }}
              className="text-xs text-[#CBD5E1] hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              Tanya bahasa Jepang
            </button>
            {QUICK_PROMPTS.slice(0, 2).map((sample) => (
              <button
                key={sample.label}
                type="button"
                disabled={isTranslating}
                onClick={() => {
                  const nextRole = sample.direction === "ja-to-id" ? "jp-user" : "id-user";
                  setSenderRole(nextRole);
                  void sendMessage(sample.text, sample.direction, nextRole);
                }}
                className="text-xs text-[#94A3B8] hover:text-[#F8FAFC] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
              >
                {sample.label}
              </button>
            ))}
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => {
                setInteractionMode("chat");
                void sendMessage("Aku bingung cara pakai bot ini dan suaranya dari tadi nggak keluar, tolong bantu ya.");
              }}
              className="text-xs text-[#FCD34D] hover:text-[#FDE68A] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              Coba keluhan
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => {
                setActiveChannel("musik-voice");
                void sendMessage(`${config.prefix || "!"}join`);
              }}
              className="text-xs font-mono text-[#CBD5E1] hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              {config.prefix || "!"}join
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => {
                setActiveChannel("musik-voice");
                void sendMessage("/play YOASOBI Idol");
              }}
              className="text-xs font-mono text-[#CBD5E1] hover:text-white underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              /play YouTube
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => {
                setActiveChannel("musik-voice");
                void sendMessage("/play https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC");
              }}
              className="text-xs font-mono text-[#86EFAC] hover:text-[#BBF7D0] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              /play Spotify
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => void sendMessage("/role daftar")}
              className="text-xs font-mono text-[#94A3B8] hover:text-[#F8FAFC] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              /role daftar
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => void sendMessage("/pesan hapus 5")}
              className="text-xs font-mono text-[#94A3B8] hover:text-[#F8FAFC] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              /pesan hapus
            </button>
            <button
              type="button"
              disabled={isTranslating}
              onClick={() => void sendMessage("/admin info")}
              className="text-xs font-mono text-[#94A3B8] hover:text-[#F8FAFC] underline-offset-4 hover:underline transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 cursor-pointer"
            >
              /admin info
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
