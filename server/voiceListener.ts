import { EndBehaviorType } from "@discordjs/voice";
import type { VoiceConnection } from "@discordjs/voice";
import type { EmbedBuilder, VoiceBasedChannel } from "discord.js";
import OpusScript from "opusscript";
import { transcribeAudioWav } from "./translator.ts";

export interface VoiceCommandEvent {
  guildId: string;
  userId: string;
  username: string;
  rawTranscript: string;
  commandText: string;
  voiceChannel: VoiceBasedChannel;
  textChannel: {
    send: (payload: { content?: string; embeds?: EmbedBuilder[]; allowedMentions?: { users?: string[]; repliedUser?: boolean } }) => Promise<unknown>;
  } | null;
}

export type VoiceCommandHandler = (event: VoiceCommandEvent) => Promise<void>;

let commandHandler: VoiceCommandHandler | null = null;

export function setVoiceCommandHandler(handler: VoiceCommandHandler) {
  commandHandler = handler;
}

const SAMPLE_RATE = 16000;
const CHANNELS = 1;
const MIN_PCM_BYTES = SAMPLE_RATE * CHANNELS * 2 * 0.6; // ~0.6s minimum speech
const MAX_PCM_BYTES = SAMPLE_RATE * CHANNELS * 2 * 12; // cap at 12s per utterance
const USER_COOLDOWN_MS = 4_000;

const activeListeners = new WeakSet<VoiceConnection>();
const guildTranscribing = new Set<string>();
const userCooldown = new Map<string, number>();

function buildWavBuffer(pcm: Buffer, sampleRate = SAMPLE_RATE, channels = CHANNELS): Buffer {
  const byteRate = sampleRate * channels * 2;
  const blockAlign = channels * 2;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function extractWakeCommand(transcript: string): string | null {
  const trimmed = transcript.trim();
  if (!trimmed) return null;

  // Match wake words: Athi, Athy, Athanasia, Kotoba, アティ, アタナシア, コトバ (including common STT spellings like "ati")
  const wakeRegex =
    /(?:^|[^\p{L}\p{N}])(ath[iy]|ati|athanasia|atanasia|kotoba|kotobabridge|アティ|アタナシア|コトバ)(?:$|[^\p{L}\p{N}])/iu;
  const match = wakeRegex.exec(trimmed);
  if (!match) return null;

  const after = trimmed
    .slice(match.index + match[0].length)
    .replace(/^[\s,.:;!?。、]+/, "")
    .trim();
  const before = trimmed
    .slice(0, match.index)
    .replace(/[\s,.:;!?。、]+$/, "")
    .trim();

  // If the speaker said "Halo Athi, putar lagu X", prefer text after wake word; otherwise keep the full utterance
  if (after.length >= 2) return after;
  if (before.length >= 2) return before;
  return "halo";
}

export function attachVoiceListener(opts: {
  connection: VoiceConnection;
  voiceChannel: VoiceBasedChannel;
  getTextChannel: () => VoiceCommandEvent["textChannel"];
}) {
  const { connection, voiceChannel, getTextChannel } = opts;
  if (activeListeners.has(connection)) return;
  activeListeners.add(connection);

  const guildId = voiceChannel.guild.id;

  connection.receiver.speaking.on("start", (userId) => {
    if (!commandHandler) return;
    if (guildTranscribing.has(guildId)) return;

    const member = voiceChannel.guild.members.cache.get(userId);
    if (member?.user.bot) return;

    const coolKey = `${guildId}:${userId}`;
    const lastAt = userCooldown.get(coolKey) ?? 0;
    if (Date.now() - lastAt < USER_COOLDOWN_MS) return;

    const opusStream = connection.receiver.subscribe(userId, {
      end: {
        behavior: EndBehaviorType.AfterSilence,
        duration: 900,
      },
    });

    const decoder = new OpusScript(SAMPLE_RATE, CHANNELS, OpusScript.Application.AUDIO);
    const pcmChunks: Buffer[] = [];
    let totalBytes = 0;
    let finished = false;

    const cleanup = () => {
      if (finished) return;
      finished = true;
      try {
        decoder.delete();
      } catch {
        // Ignore already freed decoder
      }
    };

    opusStream.on("data", (chunk: Buffer) => {
      if (totalBytes >= MAX_PCM_BYTES) return;
      try {
        const decoded = decoder.decode(chunk);
        if (decoded && decoded.length > 0) {
          const buf = Buffer.from(decoded.buffer, decoded.byteOffset, decoded.byteLength);
          pcmChunks.push(buf);
          totalBytes += buf.length;
        }
      } catch {
        // Ignore malformed single Opus packet
      }
    });

    opusStream.on("error", () => {
      cleanup();
    });

    opusStream.on("end", async () => {
      cleanup();
      if (totalBytes < MIN_PCM_BYTES) return;
      if (!commandHandler || guildTranscribing.has(guildId)) return;

      guildTranscribing.add(guildId);
      userCooldown.set(coolKey, Date.now());

      try {
        const pcm = Buffer.concat(pcmChunks).subarray(0, MAX_PCM_BYTES);
        const wav = buildWavBuffer(pcm, SAMPLE_RATE, CHANNELS);
        const transcript = (await transcribeAudioWav(wav)).trim();
        if (!transcript) return;

        const commandText = extractWakeCommand(transcript);
        if (commandText === null) return;

        const resolvedMember =
          voiceChannel.guild.members.cache.get(userId) ??
          (await voiceChannel.guild.members.fetch(userId).catch(() => null));
        const username = resolvedMember?.user.username ?? "Anggota";

        await commandHandler({
          guildId,
          userId,
          username,
          rawTranscript: transcript,
          commandText,
          voiceChannel,
          textChannel: getTextChannel(),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!/429|rate limit|quota/i.test(msg)) {
          console.error("[KotobaBridge] Voice transcription error:", msg);
        }
      } finally {
        guildTranscribing.delete(guildId);
      }
    });
  });
}
