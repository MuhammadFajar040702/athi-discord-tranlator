import {
  AudioPlayerStatus,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  createAudioPlayer,
  createAudioResource,
  entersState,
  joinVoiceChannel,
} from "@discordjs/voice";
import type { AudioPlayer, AudioResource, VoiceConnection } from "@discordjs/voice";
import { Quality, Ytdl, parsePlaylistId, parseVideoId } from "@distube/ytdl-core";
import type { VideoSummary } from "@distube/ytdl-core";
import { ChannelType, EmbedBuilder, PermissionFlagsBits } from "discord.js";
import type { ChatInputCommandInteraction, GuildMember, VoiceBasedChannel } from "discord.js";
import type { ChildProcess } from "node:child_process";
import {
  isSoundCloudUrl,
  resolveSoundCloudUrl,
  searchSoundCloudFullTrack,
  spawnAudioStreamProcess,
} from "./soundcloud.ts";
import { attachVoiceListener } from "./voiceListener.ts";

export type MusicSource = "youtube" | "spotify" | "soundcloud";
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
  streamUrl?: string;
  previewUrl?: string;
  isPreview?: boolean;
  searchQuery: string;
  requestedBy: string;
}

export interface ResolveMusicResponse {
  source: MusicSource;
  playlistTitle?: string;
  tracks: MusicTrack[];
}

export interface GuildQueueSnapshot {
  guildId: string;
  isPlaying: boolean;
  isPaused: boolean;
  volume: number;
  loopMode: MusicLoopMode;
  current: MusicTrack | null;
  upcoming: MusicTrack[];
  voiceChannelName: string | null;
}

const MAX_PLAYLIST_TRACKS = 25;
const MAX_QUEUE_SIZE = 100;
const IDLE_LEAVE_MS = 120_000;
const SPOTIFY_FETCH_TIMEOUT_MS = 8_000;

const SPOTIFY_ALLOWED_HOSTS = new Set(["open.spotify.com"]);
const SPOTIFY_PREVIEW_ALLOWED_HOSTS = new Set(["p.scdn.co"]);
const YOUTUBE_ALLOWED_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);

const yt = new Ytdl();

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "LIVE";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

interface SpotifyTarget {
  kind: "track" | "playlist" | "album";
  id: string;
}

function parseSpotifyTarget(raw: string): SpotifyTarget | null {
  const trimmed = raw.trim();

  // Support spotify:track:<id> URI format
  const uriMatch = trimmed.match(/^spotify:(track|playlist|album):([a-zA-Z0-9]{10,32})$/);
  if (uriMatch) {
    return {
      kind: uriMatch[1] as SpotifyTarget["kind"],
      id: uriMatch[2],
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return null;
  }
  if (!SPOTIFY_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) {
    return null;
  }

  // Matches /track/<id> or /intl-id/track/<id>
  const pathMatch = parsed.pathname.match(
    /^(?:\/intl-[a-z-]+)?\/(track|playlist|album)\/([a-zA-Z0-9]{10,32})(?:\/|$)/
  );
  if (!pathMatch) {
    return null;
  }

  return {
    kind: pathMatch[1] as SpotifyTarget["kind"],
    id: pathMatch[2],
  };
}

function isAllowedYouTubeUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }
    return YOUTUBE_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isAllowedSpotifyPreviewUrl(raw: string | undefined | null): raw is string {
  if (!raw || typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:") return false;
    if (!SPOTIFY_PREVIEW_ALLOWED_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return parsed.pathname.startsWith("/mp3-preview/");
  } catch {
    return false;
  }
}

function pickBestThumbnail(
  thumbs: readonly { url: string; width?: number | undefined }[] | undefined
): string {
  if (!thumbs || thumbs.length === 0) return "";
  const sorted = [...thumbs].sort((a, b) => (b.width ?? 0) - (a.width ?? 0));
  return sorted[0]?.url ?? "";
}

function videoSummaryToTrack(v: VideoSummary, requestedBy: string): MusicTrack {
  const durationSec = v.lengthSeconds ?? 0;
  return {
    id: `yt-${v.id}`,
    title: v.title,
    artist: v.author?.name || "YouTube",
    durationSec,
    durationLabel: v.isLive ? "LIVE" : formatDuration(durationSec),
    thumbnail: pickBestThumbnail(v.thumbnails),
    source: "youtube",
    originalUrl: v.url,
    youtubeUrl: v.url,
    searchQuery: `${v.title} ${v.author?.name ?? ""}`.trim(),
    requestedBy,
  };
}

interface SpotifyEmbedArtist {
  name?: string;
}

interface SpotifyEmbedAudioPreview {
  url?: string;
  format?: string;
}

interface SpotifyEmbedTrack {
  uri?: string;
  title?: string;
  subtitle?: string;
  duration?: number;
  artists?: SpotifyEmbedArtist[];
  audioPreview?: SpotifyEmbedAudioPreview;
}

interface SpotifyEmbedEntity {
  name?: string;
  title?: string;
  subtitle?: string;
  duration?: number;
  artists?: SpotifyEmbedArtist[];
  audioPreview?: SpotifyEmbedAudioPreview;
  coverArt?: { sources?: { url?: string }[] };
  visualIdentity?: { image?: { url?: string }[] };
  trackList?: SpotifyEmbedTrack[];
}

function extractTrackIdFromUri(uri: string | undefined, fallback: string): string {
  if (!uri) return fallback;
  const parts = uri.split(":");
  const last = parts[parts.length - 1];
  return last && /^[a-zA-Z0-9]{10,32}$/.test(last) ? last : fallback;
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SPOTIFY_FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; KotobaBridge/1.0)",
        Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSpotifyTracks(
  target: SpotifyTarget,
  requestedBy: string
): Promise<ResolveMusicResponse> {
  const canonicalUrl = `https://open.spotify.com/${target.kind}/${target.id}`;
  const embedUrl = `https://open.spotify.com/embed/${target.kind}/${target.id}`;

  // Fetch public Spotify embed page metadata (no API keys / OAuth secrets needed)
  try {
    const res = await fetchWithTimeout(embedUrl);
    if (res.ok) {
      const html = await res.text();
      const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      if (match?.[1]) {
        const nextData = JSON.parse(match[1]) as {
          props?: { pageProps?: { state?: { data?: { entity?: SpotifyEmbedEntity } } } };
        };
        const entity = nextData.props?.pageProps?.state?.data?.entity;
        if (entity) {
          const coverUrl =
            entity.coverArt?.sources?.[0]?.url ||
            entity.visualIdentity?.image?.[0]?.url ||
            "";

          if (target.kind === "track") {
            const title = (entity.title || entity.name || "").trim();
            const artists = Array.isArray(entity.artists)
              ? entity.artists.map((a) => a.name).filter(Boolean).join(", ")
              : "";
            const artist = artists || entity.subtitle || "Spotify";
            const fullDur = entity.duration ? Math.round(entity.duration / 1000) : 0;

            if (title) {
              return {
                source: "spotify",
                tracks: [
                  {
                    id: `sp-${target.id}`,
                    title,
                    artist,
                    durationSec: fullDur,
                    durationLabel: fullDur > 0 ? formatDuration(fullDur) : "Full",
                    thumbnail: coverUrl,
                    source: "spotify",
                    originalUrl: canonicalUrl,
                    isPreview: false,
                    searchQuery: `${title} ${artist}`.trim(),
                    requestedBy,
                  },
                ],
              };
            }
          } else if (Array.isArray(entity.trackList) && entity.trackList.length > 0) {
            const playlistTitle = (entity.name || entity.title || "Playlist Spotify").trim();
            const tracks: MusicTrack[] = entity.trackList
              .slice(0, MAX_PLAYLIST_TRACKS)
              .map((t, index) => {
                const trackId = extractTrackIdFromUri(t.uri, `${target.id}-${index}`);
                const title = (t.title || "").trim();
                const artist = (t.subtitle || "Spotify").trim();
                const fullDur = t.duration ? Math.round(t.duration / 1000) : 0;
                return {
                  id: `sp-${trackId}`,
                  title,
                  artist,
                  durationSec: fullDur,
                  durationLabel: fullDur > 0 ? formatDuration(fullDur) : "Full",
                  thumbnail: coverUrl,
                  source: "spotify" as const,
                  originalUrl: trackId.includes("-")
                    ? canonicalUrl
                    : `https://open.spotify.com/track/${trackId}`,
                  isPreview: false,
                  searchQuery: `${title} ${artist}`.trim(),
                  requestedBy,
                };
              })
              .filter((t) => t.title.length > 0);

            if (tracks.length > 0) {
              return {
                source: "spotify",
                playlistTitle,
                tracks,
              };
            }
          }
        }
      }
    }
  } catch {
    // Fall through to oEmbed for single tracks
  }

  // Fallback to Spotify public oEmbed endpoint
  const oembedUrl = `https://open.spotify.com/oembed?url=${encodeURIComponent(canonicalUrl)}`;
  const oembedRes = await fetchWithTimeout(oembedUrl);
  if (!oembedRes.ok) {
    throw new Error("Tidak bisa membaca informasi lagu dari link Spotify tersebut. Pastikan lagu/playlist bersifat publik.");
  }

  const oembed = (await oembedRes.json()) as {
    title?: string;
    author_name?: string;
    thumbnail_url?: string;
  };
  const title = (oembed.title || "").trim();
  if (!title) {
    throw new Error("Metadata lagu Spotify tidak ditemukan.");
  }

  const artist = (oembed.author_name || "Spotify").trim();
  return {
    source: "spotify",
    tracks: [
      {
        id: `sp-${target.id}`,
        title,
        artist,
        durationSec: 0,
        durationLabel: "Spotify",
        thumbnail: oembed.thumbnail_url || "",
        source: "spotify",
        originalUrl: canonicalUrl,
        searchQuery: `${title} ${artist} audio`.trim(),
        requestedBy,
      },
    ],
  };
}

export async function resolveMusicTracks(
  rawQuery: string,
  requestedBy = "Anggota"
): Promise<ResolveMusicResponse> {
  const query = rawQuery.trim().slice(0, 300);
  if (!query) {
    throw new Error("Masukkan judul lagu, link Spotify, SoundCloud, atau YouTube.");
  }

  // 1. Spotify URL or URI -> read exact metadata & duration from Spotify, stream FULL audio via SoundCloud (zero login, zero 30s preview!)
  const spotifyTarget = parseSpotifyTarget(query);
  if (spotifyTarget) {
    return fetchSpotifyTracks(spotifyTarget, requestedBy);
  }

  // 2. Direct SoundCloud link -> FULL audio stream
  if (isSoundCloudUrl(query)) {
    const sc = await resolveSoundCloudUrl(query);
    return {
      source: "soundcloud",
      tracks: [
        {
          id: `sc-${sc.id}`,
          title: sc.title,
          artist: sc.artist,
          durationSec: sc.durationSec,
          durationLabel: formatDuration(sc.durationSec),
          thumbnail: sc.artworkUrl,
          source: "soundcloud",
          originalUrl: sc.permalinkUrl,
          streamUrl: sc.streamUrl,
          isPreview: false,
          searchQuery: `${sc.title} ${sc.artist}`.trim(),
          requestedBy,
        },
      ],
    };
  }

  // 3. YouTube URL -> fetch title via public YouTube oEmbed (zero login/bot-check) and stream FULL audio via SoundCloud
  if (isAllowedYouTubeUrl(query)) {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(query)}&format=json`;
    try {
      const oembedRes = await fetchWithTimeout(oembedUrl);
      if (oembedRes.ok) {
        const meta = (await oembedRes.json()) as {
          title?: string;
          author_name?: string;
          thumbnail_url?: string;
        };
        const title = (meta.title || "").trim();
        const artist = (meta.author_name || "").trim();
        if (title) {
          const cleanSearch = `${title} ${artist}`
            .replace(/\((?:official\s+)?(?:music\s+)?(?:video|audio|lyric|lyrics|mv|hd|4k)\)/gi, "")
            .trim();
          const sc = await searchSoundCloudFullTrack(cleanSearch);
          return {
            source: "youtube",
            tracks: [
              {
                id: `yt-${sc.id}`,
                title,
                artist: artist || sc.artist,
                durationSec: sc.durationSec,
                durationLabel: formatDuration(sc.durationSec),
                thumbnail: meta.thumbnail_url || sc.artworkUrl,
                source: "youtube",
                originalUrl: query,
                streamUrl: sc.streamUrl,
                isPreview: false,
                searchQuery: cleanSearch,
                requestedBy,
              },
            ],
          };
        }
      }
    } catch {
      // Fall through to general search
    }
  }

  // 4. Free-text search -> FULL track from SoundCloud (zero login, zero 30s preview!)
  const sc = await searchSoundCloudFullTrack(query);
  return {
    source: "soundcloud",
    tracks: [
      {
        id: `sc-${sc.id}`,
        title: sc.title,
        artist: sc.artist,
        durationSec: sc.durationSec,
        durationLabel: formatDuration(sc.durationSec),
        thumbnail: sc.artworkUrl,
        source: "soundcloud",
        originalUrl: sc.permalinkUrl,
        streamUrl: sc.streamUrl,
        isPreview: false,
        searchQuery: query,
        requestedBy,
      },
    ],
  };
}

export async function searchYouTubeTracks(
  rawQuery: string,
  limit = 5,
  requestedBy = "Anggota"
): Promise<MusicTrack[]> {
  const query = rawQuery.trim().slice(0, 200);
  if (!query) return [];
  const results = await yt.search(query, { limit: Math.min(Math.max(limit, 1), 10) });
  return results.map((v) => videoSummaryToTrack(v, requestedBy));
}

async function ensureYouTubeUrl(track: MusicTrack): Promise<string> {
  if (track.youtubeUrl && isAllowedYouTubeUrl(track.youtubeUrl)) {
    return track.youtubeUrl;
  }
  const results = await yt.search(track.searchQuery || track.title, { limit: 1 });
  const best = results[0];
  if (!best) {
    throw new Error(`Tidak menemukan sumber audio YouTube untuk "${track.title}".`);
  }
  track.youtubeUrl = best.url;
  if (!track.thumbnail) {
    track.thumbnail = pickBestThumbnail(best.thumbnails);
  }
  if (!track.durationSec && best.lengthSeconds) {
    track.durationSec = best.lengthSeconds;
    track.durationLabel = formatDuration(best.lengthSeconds);
  }
  return best.url;
}

export function buildNowPlayingEmbed(
  track: MusicTrack,
  opts?: {
    title?: string;
    queueLength?: number;
    volume?: number;
    loopMode?: MusicLoopMode;
    isPaused?: boolean;
  }
): EmbedBuilder {
  const isSpotify = track.source === "spotify";
  const isSoundCloud = track.source === "soundcloud";
  const color = isSpotify ? 0x1db954 : isSoundCloud ? 0xff5500 : 0x5865f2;
  const sourceLabel = isSpotify
    ? "Spotify (Full Audio)"
    : isSoundCloud
      ? "SoundCloud (Full Audio)"
      : "YouTube (Full Audio)";
  const statusPrefix = opts?.isPaused ? "Dijeda · " : "";

  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(opts?.title || `${statusPrefix}Sedang Diputar`)
    .setDescription(`**[${track.title}](${track.originalUrl})**\n${track.artist}`)
    .addFields(
      { name: "Durasi", value: track.durationLabel || "—", inline: true },
      { name: "Sumber", value: sourceLabel, inline: true },
      { name: "Diminta oleh", value: track.requestedBy, inline: true }
    );

  const footerBits = ["KotobaBridge Musik"];
  if (typeof opts?.volume === "number") footerBits.push(`Volume ${opts.volume}%`);
  if (opts?.loopMode && opts.loopMode !== "off") {
    footerBits.push(opts.loopMode === "track" ? "Loop Lagu" : "Loop Antrean");
  }
  if (typeof opts?.queueLength === "number" && opts.queueLength > 0) {
    footerBits.push(`${opts.queueLength} lagu di antrean`);
  }
  embed.setFooter({ text: footerBits.join(" · ") });

  if (track.thumbnail) {
    embed.setThumbnail(track.thumbnail);
  }

  return embed;
}

interface GuildMusicState {
  guildId: string;
  connection: VoiceConnection | null;
  player: AudioPlayer;
  resource: AudioResource | null;
  ffmpegProc: ChildProcess | null;
  voiceChannelId: string | null;
  voiceChannelName: string | null;
  textChannel: {
    send: (payload: {
      embeds?: EmbedBuilder[];
      content?: string;
      allowedMentions?: { users?: string[]; repliedUser?: boolean };
    }) => Promise<unknown>;
  } | null;
  current: MusicTrack | null;
  queue: MusicTrack[];
  volume: number;
  loopMode: MusicLoopMode;
  isPaused: boolean;
  idleTimer: NodeJS.Timeout | null;
  isAdvancing: boolean;
}

class GuildMusicManager {
  private readonly guilds = new Map<string, GuildMusicState>();

  private getOrCreate(guildId: string): GuildMusicState {
    const existing = this.guilds.get(guildId);
    if (existing) return existing;

    const player = createAudioPlayer({
      behaviors: {
        noSubscriber: NoSubscriberBehavior.Pause,
      },
    });

    const guildState: GuildMusicState = {
      guildId,
      connection: null,
      player,
      resource: null,
      ffmpegProc: null,
      voiceChannelId: null,
      voiceChannelName: null,
      textChannel: null,
      current: null,
      queue: [],
      volume: 80,
      loopMode: "off",
      isPaused: false,
      idleTimer: null,
      isAdvancing: false,
    };

    player.on(AudioPlayerStatus.Idle, () => {
      void this.handleTrackFinished(guildId);
    });

    player.on("error", (err) => {
      console.error(`[KotobaBridge] Audio player error (${guildId}):`, err.message);
      void guildState.textChannel
        ?.send({ content: `Kendala memutar audio: ${err.message}. Lanjut ke lagu berikutnya.` })
        .catch(() => undefined);
      void this.handleTrackFinished(guildId);
    });

    this.guilds.set(guildId, guildState);
    return guildState;
  }

  private clearIdleTimer(state: GuildMusicState) {
    if (state.idleTimer) {
      clearTimeout(state.idleTimer);
      state.idleTimer = null;
    }
  }

  private scheduleIdleLeave(state: GuildMusicState) {
    this.clearIdleTimer(state);
    state.idleTimer = setTimeout(() => {
      this.stop(state.guildId);
    }, IDLE_LEAVE_MS);
  }

  private async connectToVoice(
    state: GuildMusicState,
    voiceChannel: VoiceBasedChannel
  ): Promise<void> {
    if (
      state.connection &&
      state.voiceChannelId === voiceChannel.id &&
      state.connection.state.status !== VoiceConnectionStatus.Destroyed
    ) {
      return;
    }

    if (state.connection) {
      state.connection.destroy();
      state.connection = null;
    }

    const connection = joinVoiceChannel({
      channelId: voiceChannel.id,
      guildId: voiceChannel.guild.id,
      adapterCreator: voiceChannel.guild.voiceAdapterCreator,
      selfDeaf: false,
    });

    attachVoiceListener({
      connection,
      voiceChannel,
      getTextChannel: () => state.textChannel,
    });

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
      } catch {
        this.stop(state.guildId);
      }
    });

    connection.on(VoiceConnectionStatus.Destroyed, () => {
      this.clearIdleTimer(state);
      this.killFfmpeg(state);
      state.connection = null;
      state.voiceChannelId = null;
      state.voiceChannelName = null;
    });

    connection.subscribe(state.player);
    state.connection = connection;
    state.voiceChannelId = voiceChannel.id;
    state.voiceChannelName = voiceChannel.name;

    await entersState(connection, VoiceConnectionStatus.Ready, 15_000);
  }

  private async playNext(guildId: string, announce = true): Promise<MusicTrack | null> {
    const state = this.guilds.get(guildId);
    if (!state || state.isAdvancing) return null;

    const nextTrack = state.queue.shift() ?? null;
    if (!nextTrack) {
      state.current = null;
      state.resource = null;
      state.isPaused = false;
      this.scheduleIdleLeave(state);
      return null;
    }

    state.isAdvancing = true;
    this.clearIdleTimer(state);

    try {
      this.killFfmpeg(state);

      let streamUrl = nextTrack.streamUrl;
      if (!streamUrl) {
        const sc = await searchSoundCloudFullTrack(
          nextTrack.searchQuery || `${nextTrack.title} ${nextTrack.artist}`,
          nextTrack.durationSec > 0 ? nextTrack.durationSec : undefined
        );
        streamUrl = sc.streamUrl;
        nextTrack.streamUrl = streamUrl;
        if (!nextTrack.thumbnail && sc.artworkUrl) {
          nextTrack.thumbnail = sc.artworkUrl;
        }
        if ((!nextTrack.durationSec || nextTrack.durationSec <= 0) && sc.durationSec > 0) {
          nextTrack.durationSec = sc.durationSec;
          nextTrack.durationLabel = formatDuration(sc.durationSec);
        }
      }

      const ff = spawnAudioStreamProcess(streamUrl);
      state.ffmpegProc = ff;

      if (!ff.stdout) {
        throw new Error("Stream audio gagal dibuka.");
      }

      ff.stderr?.on("data", () => {
        // Consume stderr so ffmpeg never blocks
      });
      ff.on("error", (err: Error) => {
        console.error(`[KotobaBridge] FFmpeg error (${nextTrack.title}):`, err.message);
      });
      ff.stdout.on("error", (err: Error) => {
        console.error(`[KotobaBridge] Stream error (${nextTrack.title}):`, err.message);
      });

      const resource = createAudioResource(ff.stdout, {
        inputType: StreamType.Raw,
        inlineVolume: true,
      });
      resource.volume?.setVolume(state.volume / 100);

      state.current = nextTrack;
      state.resource = resource;
      state.isPaused = false;
      state.player.play(resource);

      if (announce && state.textChannel) {
        await state.textChannel
          .send({
            embeds: [
              buildNowPlayingEmbed(nextTrack, {
                queueLength: state.queue.length,
                volume: state.volume,
                loopMode: state.loopMode,
              }),
            ],
          })
          .catch(() => undefined);
      }

      return nextTrack;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal memuat audio.";
      console.error(`[KotobaBridge] Gagal memutar "${nextTrack.title}":`, msg);
      if (state.textChannel) {
        await state.textChannel
          .send({ content: `Gagal memutar **${nextTrack.title}**: ${msg}` })
          .catch(() => undefined);
      }
      state.current = null;
      state.isAdvancing = false;
      return this.playNext(guildId, announce);
    } finally {
      state.isAdvancing = false;
    }
  }

  private async handleTrackFinished(guildId: string) {
    const state = this.guilds.get(guildId);
    if (!state) return;

    const finished = state.current;
    if (finished) {
      if (state.loopMode === "track") {
        state.queue.unshift(finished);
      } else if (state.loopMode === "queue") {
        state.queue.push(finished);
      }
    }

    state.current = null;
    state.resource = null;
    await this.playNext(guildId, true);
  }

  async joinVoice(opts: {
    guildId: string;
    voiceChannel: VoiceBasedChannel;
    textChannel?: GuildMusicState["textChannel"];
  }): Promise<{ channelId: string; channelName: string }> {
    const state = this.getOrCreate(opts.guildId);
    if (opts.textChannel) {
      state.textChannel = opts.textChannel;
    }

    const me = opts.voiceChannel.guild.members.me;
    if (me) {
      const perms = opts.voiceChannel.permissionsFor(me);
      if (!perms?.has(PermissionFlagsBits.Connect)) {
        throw new Error(
          `Bot tidak memiliki izin **Connect** di voice channel **${opts.voiceChannel.name}**.`
        );
      }
    }

    this.clearIdleTimer(state);
    await this.connectToVoice(state, opts.voiceChannel);
    return {
      channelId: opts.voiceChannel.id,
      channelName: opts.voiceChannel.name,
    };
  }

  getVoiceChannelId(guildId: string): string | null {
    const state = this.guilds.get(guildId);
    if (!state?.connection || state.connection.state.status === VoiceConnectionStatus.Destroyed) {
      return null;
    }
    return state.voiceChannelId;
  }

  async enqueueAndPlay(opts: {
    guildId: string;
    voiceChannel: VoiceBasedChannel;
    textChannel: GuildMusicState["textChannel"];
    query: string;
    requestedBy: string;
  }): Promise<{
    resolved: ResolveMusicResponse;
    startedImmediately: boolean;
    queuePosition: number;
  }> {
    const state = this.getOrCreate(opts.guildId);
    state.textChannel = opts.textChannel;

    const me = opts.voiceChannel.guild.members.me;
    if (me) {
      const perms = opts.voiceChannel.permissionsFor(me);
      if (!perms?.has(PermissionFlagsBits.Connect) || !perms?.has(PermissionFlagsBits.Speak)) {
        throw new Error(
          `Bot tidak memiliki izin **Connect** dan **Speak** di voice channel **${opts.voiceChannel.name}**.`
        );
      }
    }

    const resolved = await resolveMusicTracks(opts.query, opts.requestedBy);
    await this.connectToVoice(state, opts.voiceChannel);

    const availableSlots = Math.max(0, MAX_QUEUE_SIZE - state.queue.length);
    if (availableSlots === 0) {
      throw new Error(`Antrean penuh (maksimal ${MAX_QUEUE_SIZE} lagu).`);
    }

    const toAdd = resolved.tracks.slice(0, availableSlots);
    const startIdx = state.queue.length + 1;
    state.queue.push(...toAdd);

    const startedImmediately = !state.current && state.player.state.status === AudioPlayerStatus.Idle;
    if (startedImmediately) {
      await this.playNext(opts.guildId, false);
    }

    return {
      resolved: { ...resolved, tracks: toAdd },
      startedImmediately,
      queuePosition: startIdx,
    };
  }

  private killFfmpeg(state: GuildMusicState) {
    if (state.ffmpegProc) {
      try {
        state.ffmpegProc.kill("SIGKILL");
      } catch {
        // Ignore already exited process
      }
      state.ffmpegProc = null;
    }
  }

  skip(guildId: string): MusicTrack | null {
    const state = this.guilds.get(guildId);
    if (!state || !state.current) return null;
    const skipped = state.current;
    if (state.loopMode === "track") {
      state.loopMode = "off";
    }
    this.killFfmpeg(state);
    state.player.stop(true);
    return skipped;
  }

  pause(guildId: string): boolean {
    const state = this.guilds.get(guildId);
    if (!state || !state.current || state.isPaused) return false;
    state.isPaused = state.player.pause(true);
    return state.isPaused;
  }

  resume(guildId: string): boolean {
    const state = this.guilds.get(guildId);
    if (!state || !state.current || !state.isPaused) return false;
    const ok = state.player.unpause();
    if (ok) state.isPaused = false;
    return ok;
  }

  stop(guildId: string): boolean {
    const state = this.guilds.get(guildId);
    if (!state) return false;
    this.clearIdleTimer(state);
    this.killFfmpeg(state);
    state.queue = [];
    state.current = null;
    state.resource = null;
    state.isPaused = false;
    state.player.stop(true);
    if (state.connection) {
      try {
        state.connection.destroy();
      } catch {
        // Ignore already-destroyed connection
      }
      state.connection = null;
    }
    state.voiceChannelId = null;
    state.voiceChannelName = null;
    return true;
  }

  setVolume(guildId: string, volumePercent: number): number {
    const state = this.getOrCreate(guildId);
    const clamped = Math.min(200, Math.max(1, Math.round(volumePercent)));
    state.volume = clamped;
    state.resource?.volume?.setVolume(clamped / 100);
    return clamped;
  }

  setLoop(guildId: string, mode: MusicLoopMode): MusicLoopMode {
    const state = this.getOrCreate(guildId);
    state.loopMode = mode;
    return mode;
  }

  shuffle(guildId: string): number {
    const state = this.guilds.get(guildId);
    if (!state || state.queue.length < 2) return 0;
    for (let i = state.queue.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [state.queue[i], state.queue[j]] = [state.queue[j], state.queue[i]];
    }
    return state.queue.length;
  }

  getSnapshot(guildId: string): GuildQueueSnapshot {
    const state = this.guilds.get(guildId);
    if (!state) {
      return {
        guildId,
        isPlaying: false,
        isPaused: false,
        volume: 80,
        loopMode: "off",
        current: null,
        upcoming: [],
        voiceChannelName: null,
      };
    }

    return {
      guildId,
      isPlaying: Boolean(state.current),
      isPaused: state.isPaused,
      volume: state.volume,
      loopMode: state.loopMode,
      current: state.current,
      upcoming: state.queue.slice(0, 15),
      voiceChannelName: state.voiceChannelName,
    };
  }

  destroyAll() {
    for (const guildId of this.guilds.keys()) {
      this.stop(guildId);
    }
  }
}

export const musicManager = new GuildMusicManager();

export async function handleMusicSlashCommand(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.guild) {
    await interaction.reply({
      content: "Perintah musik hanya dapat digunakan di dalam server.",
    });
    return;
  }

  const sub =
    interaction.commandName === "play"
      ? "play"
      : interaction.commandName === "join"
        ? "join"
        : interaction.commandName === "leave"
          ? "stop"
          : interaction.options.getSubcommand();
  const guildId = interaction.guild.id;

  if (sub === "join") {
    const selectedChannel = interaction.options.getChannel("channel", false);
    const member = interaction.member as GuildMember | null;
    let targetChannel: VoiceBasedChannel | null = null;

    if (
      selectedChannel &&
      (selectedChannel.type === ChannelType.GuildVoice ||
        selectedChannel.type === ChannelType.GuildStageVoice)
    ) {
      const fetched = await interaction.guild.channels.fetch(selectedChannel.id).catch(() => null);
      if (fetched && fetched.isVoiceBased()) {
        targetChannel = fetched;
      }
    } else if (member?.voice?.channel) {
      targetChannel = member.voice.channel;
    }

    if (!targetChannel) {
      await interaction.reply({
        content:
          "Pilih voice channel pada opsi `channel` atau masuk ke voice channel terlebih dahulu.",
      });
      return;
    }

    await interaction.deferReply();
    try {
      const textChannel =
        interaction.channel && "send" in interaction.channel
          ? (interaction.channel as {
              send: (payload: { embeds?: EmbedBuilder[]; content?: string }) => Promise<unknown>;
            })
          : null;

      await musicManager.joinVoice({
        guildId,
        voiceChannel: targetChannel,
        textChannel,
      });

      const embed = new EmbedBuilder()
        .setColor(0x5865f2)
        .setTitle("Terhubung ke Voice Channel")
        .setDescription(
          `Bot berhasil masuk ke **${targetChannel.name}** (<#${targetChannel.id}>).\nGunakan \`/play <judul atau link>\` untuk memutar musik atau \`/leave\` untuk keluar.`
        )
        .setFooter({ text: `Diminta oleh ${interaction.user.username} · KotobaBridge` });

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal masuk ke voice channel.";
      await interaction.editReply(`Gagal masuk ke voice channel: ${msg}`);
    }
    return;
  }

  if (sub === "play") {
    const member = interaction.member as GuildMember | null;
    let voiceChannel: VoiceBasedChannel | null = member?.voice?.channel ?? null;

    if (!voiceChannel) {
      const existingVcId = musicManager.getVoiceChannelId(guildId);
      if (existingVcId) {
        const fetched = await interaction.guild.channels.fetch(existingVcId).catch(() => null);
        if (fetched && fetched.isVoiceBased()) {
          voiceChannel = fetched;
        }
      }
    }

    if (!voiceChannel) {
      await interaction.reply({
        content:
          "Masuk ke voice channel terlebih dahulu, atau panggil bot dengan `/join <channel>`.",
      });
      return;
    }

    const query = interaction.options.getString("query", true).trim();
    await interaction.deferReply();

    try {
      const textChannel =
        interaction.channel && "send" in interaction.channel
          ? (interaction.channel as { send: (payload: { embeds?: EmbedBuilder[]; content?: string }) => Promise<unknown> })
          : null;

      const { resolved, startedImmediately, queuePosition } =
        await musicManager.enqueueAndPlay({
          guildId,
          voiceChannel,
          textChannel,
          query,
          requestedBy: interaction.user.username,
        });

      const snap = musicManager.getSnapshot(guildId);

      if (resolved.playlistTitle) {
        const firstTrack = resolved.tracks[0];
        const embed = new EmbedBuilder()
          .setColor(resolved.source === "spotify" ? 0x1db954 : 0x5865f2)
          .setTitle(`Playlist Ditambahkan (${resolved.tracks.length} lagu)`)
          .setDescription(
            `**${resolved.playlistTitle}**\nSumber: ${resolved.source === "spotify" ? "Spotify (Full Audio)" : resolved.source === "soundcloud" ? "SoundCloud (Full Audio)" : "YouTube (Full Audio)"}`
          )
          .setFooter({
            text: `KotobaBridge Musik · Diminta oleh ${interaction.user.username}`,
          });
        if (firstTrack?.thumbnail) embed.setThumbnail(firstTrack.thumbnail);
        await interaction.editReply({ embeds: [embed] });
        return;
      }

      const track = resolved.tracks[0];
      if (!track) {
        await interaction.editReply("Tidak ada lagu yang bisa ditambahkan.");
        return;
      }

      await interaction.editReply({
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
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Gagal memutar lagu.";
      await interaction.editReply(`Gagal memutar musik: ${msg}`);
    }
    return;
  }

  if (sub === "skip") {
    const skipped = musicManager.skip(guildId);
    await interaction.reply(
      skipped
        ? `Melewati lagu **${skipped.title}**.`
        : "Tidak ada lagu yang sedang diputar."
    );
    return;
  }

  if (sub === "pause") {
    const ok = musicManager.pause(guildId);
    await interaction.reply(
      ok ? "Musik dijeda. Gunakan `/music resume` untuk melanjutkan." : "Musik tidak sedang berjalan."
    );
    return;
  }

  if (sub === "resume") {
    const ok = musicManager.resume(guildId);
    await interaction.reply(
      ok ? "Musik dilanjutkan kembali." : "Tidak ada musik yang sedang dijeda."
    );
    return;
  }

  if (sub === "stop") {
    const ok = musicManager.stop(guildId);
    await interaction.reply(
      ok ? "Musik dihentikan, antrean dikosongkan, dan bot keluar dari voice channel." : "Bot sedang tidak memutar musik."
    );
    return;
  }

  if (sub === "volume") {
    const level = interaction.options.getInteger("persen", true);
    const actual = musicManager.setVolume(guildId, level);
    await interaction.reply(`Volume musik diatur ke **${actual}%**.`);
    return;
  }

  if (sub === "loop") {
    const mode = interaction.options.getString("mode", true) as MusicLoopMode;
    musicManager.setLoop(guildId, mode);
    const label =
      mode === "track"
        ? "Ulangi lagu saat ini"
        : mode === "queue"
          ? "Ulangi seluruh antrean"
          : "Nonaktif";
    await interaction.reply(`Mode loop diatur: **${label}**.`);
    return;
  }

  if (sub === "shuffle") {
    const count = musicManager.shuffle(guildId);
    await interaction.reply(
      count > 0 ? `Antrean (${count} lagu) berhasil diacak.` : "Minimal ada 2 lagu di antrean untuk mengacak."
    );
    return;
  }

  if (sub === "nowplaying") {
    const snap = musicManager.getSnapshot(guildId);
    if (!snap.current) {
      await interaction.reply("Belum ada lagu yang sedang diputar.");
      return;
    }
    await interaction.reply({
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

  if (sub === "queue") {
    const snap = musicManager.getSnapshot(guildId);
    if (!snap.current && snap.upcoming.length === 0) {
      await interaction.reply("Antrean musik sedang kosong. Gunakan `/play <judul atau link>` untuk menambahkan lagu.");
      return;
    }

    const lines: string[] = [];
    if (snap.current) {
      lines.push(
        `**Sedang diputar:** [${snap.current.title}](${snap.current.originalUrl}) (${snap.current.durationLabel})`
      );
    }
    if (snap.upcoming.length > 0) {
      lines.push("");
      lines.push("**Selanjutnya:**");
      snap.upcoming.slice(0, 10).forEach((t, idx) => {
        lines.push(`${idx + 1}. **${t.title}** — ${t.artist} (${t.durationLabel})`);
      });
    }

    const embed = new EmbedBuilder()
      .setColor(0x5865f2)
      .setTitle(`Antrean Musik (${snap.upcoming.length} menunggu)`)
      .setDescription(lines.join("\n"))
      .setFooter({
        text: `Volume ${snap.volume}% · Loop: ${snap.loopMode === "off" ? "Mati" : snap.loopMode === "track" ? "Lagu" : "Antrean"}`,
      });
    await interaction.reply({ embeds: [embed] });
  }
}
