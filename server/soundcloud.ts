import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";

const SC_FETCH_TIMEOUT_MS = 10_000;
const SC_CLIENT_ID_TTL_MS = 6 * 60 * 60 * 1000;

const SC_API_HOST = "api-v2.soundcloud.com";
const SC_WEB_HOST = "soundcloud.com";

let cachedClientId: string | null = null;
let cachedClientIdAt = 0;

export interface SoundCloudResolvedTrack {
  id: number;
  title: string;
  artist: string;
  durationSec: number;
  permalinkUrl: string;
  artworkUrl: string;
  streamUrl: string;
  protocol: "progressive" | "hls";
}

function isAllowedSoundCloudHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === SC_WEB_HOST ||
    lower === `www.${SC_WEB_HOST}` ||
    lower === `m.${SC_WEB_HOST}` ||
    lower === SC_API_HOST ||
    lower === "a-v2.sndcdn.com" ||
    lower.endsWith(".sndcdn.com") ||
    lower.endsWith(".soundcloud.cloud")
  );
}

export function isSoundCloudUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const lower = parsed.hostname.toLowerCase();
    return lower === SC_WEB_HOST || lower === `www.${SC_WEB_HOST}` || lower === `m.${SC_WEB_HOST}`;
  } catch {
    return false;
  }
}

function assertAllowedHttpsUrl(raw: string): string {
  const parsed = new URL(raw);
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Protokol URL audio tidak diizinkan.");
  }
  if (!isAllowedSoundCloudHost(parsed.hostname)) {
    throw new Error("Host stream audio tidak diizinkan.");
  }
  return parsed.toString();
}

async function fetchScWithTimeout(url: string): Promise<Response> {
  const safeUrl = assertAllowedHttpsUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SC_FETCH_TIMEOUT_MS);
  try {
    return await fetch(safeUrl, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; KotobaBridge/1.0)",
        Accept: "application/json,text/html,*/*;q=0.8",
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function getSoundCloudClientId(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedClientId && Date.now() - cachedClientIdAt < SC_CLIENT_ID_TTL_MS) {
    return cachedClientId;
  }

  const pageRes = await fetchScWithTimeout("https://soundcloud.com");
  if (!pageRes.ok) {
    throw new Error(`Tidak bisa mengambil konfigurasi SoundCloud (HTTP ${pageRes.status}).`);
  }
  const html = await pageRes.text();
  const scriptUrls = [
    ...html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g),
  ]
    .map((m) => m[1])
    .filter((u): u is string => Boolean(u));

  for (const scriptUrl of scriptUrls.reverse().slice(0, 8)) {
    try {
      const jsRes = await fetchScWithTimeout(scriptUrl);
      if (!jsRes.ok) continue;
      const js = await jsRes.text();
      const match = js.match(/client_id[:=]["']([a-zA-Z0-9]{20,40})["']/);
      if (match?.[1]) {
        cachedClientId = match[1];
        cachedClientIdAt = Date.now();
        return cachedClientId;
      }
    } catch {
      // Continue scanning next bundle
    }
  }

  throw new Error("Tidak bisa menemukan public client_id SoundCloud.");
}

interface ScTranscoding {
  url?: string;
  snipped?: boolean;
  format?: {
    protocol?: string;
    mime_type?: string;
  };
}

interface ScTrackRaw {
  id?: number;
  title?: string;
  duration?: number;
  full_duration?: number;
  policy?: string;
  permalink_url?: string;
  artwork_url?: string | null;
  likes_count?: number;
  playback_count?: number;
  user?: { username?: string; avatar_url?: string };
  media?: { transcodings?: ScTranscoding[] };
}

const NOISE_KEYWORDS = [
  "1 hour",
  "10 hour",
  "hour loop",
  "1hr",
  "slowed",
  "reverb",
  "nightcore",
  "sped up",
  "speed up",
  "karaoke",
  "instrumental",
  "8d",
  "tik tok",
  "tiktok",
  "circuit remix",
  "bass boosted",
  "mashup",
  "ringtone",
];

function scoreCandidate(
  track: ScTrackRaw,
  queryLower: string,
  expectedDurationSec?: number
): number {
  const titleLower = (track.title || "").toLowerCase();
  const artistLower = (track.user?.username || "").toLowerCase();
  const combined = `${titleLower} ${artistLower}`;
  const durationSec = Math.round((track.full_duration || track.duration || 0) / 1000);

  let score = 0;

  // Strongly reject very short snippets (< 45s) unless expected duration is short
  if (durationSec < 45 && (!expectedDurationSec || expectedDurationSec > 60)) {
    score -= 200;
  }

  // Penalize noisy edits unless the user explicitly asked for them
  for (const kw of NOISE_KEYWORDS) {
    if (titleLower.includes(kw) && !queryLower.includes(kw)) {
      score -= 80;
    }
  }

  // Penalize cover/remix slightly if not requested (still allowed if no original exists)
  if ((titleLower.includes("remix") || titleLower.includes("cover")) && !queryLower.includes("remix") && !queryLower.includes("cover")) {
    score -= 30;
  }

  // Word overlap with query
  const words = queryLower
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  for (const w of words) {
    if (combined.includes(w)) {
      score += 12;
    }
  }

  // Duration closeness bonus (huge boost when matching a Spotify track's exact duration!)
  if (expectedDurationSec && expectedDurationSec >= 45) {
    const diff = Math.abs(durationSec - expectedDurationSec);
    if (diff <= 5) score += 120;
    else if (diff <= 15) score += 90;
    else if (diff <= 30) score += 50;
    else if (diff <= 60) score += 10;
    else if (diff > 180) score -= 90;
  } else {
    // Prefer standard full-song duration (90s to 480s)
    if (durationSec >= 90 && durationSec <= 480) score += 35;
    else if (durationSec > 900) score -= 50;
  }

  // Small popularity boost for cleaner uploads
  const likes = track.likes_count ?? 0;
  if (likes > 0) {
    score += Math.min(20, Math.log10(likes + 1) * 5);
  }

  return score;
}

function pickBestTranscoding(track: ScTrackRaw): ScTranscoding | null {
  const list = track.media?.transcodings ?? [];
  const fullOnly = list.filter((tc) => !tc.snipped && typeof tc.url === "string" && tc.url.length > 0);
  if (fullOnly.length === 0) return null;

  // Prefer progressive MP3 if available, otherwise HLS AAC/MP4, otherwise any full HLS
  return (
    fullOnly.find((tc) => tc.format?.protocol === "progressive" && tc.format?.mime_type?.includes("mpeg")) ||
    fullOnly.find((tc) => tc.format?.protocol === "progressive") ||
    fullOnly.find((tc) => tc.format?.protocol === "hls" && tc.format?.mime_type?.includes("mp4")) ||
    fullOnly.find((tc) => tc.format?.protocol === "hls") ||
    fullOnly[0] ||
    null
  );
}

async function resolveTranscodingUrl(
  transcoding: ScTranscoding,
  clientId: string
): Promise<{ streamUrl: string; protocol: "progressive" | "hls" }> {
  const rawUrl = transcoding.url;
  if (!rawUrl) {
    throw new Error("URL stream SoundCloud tidak ditemukan.");
  }
  const sep = rawUrl.includes("?") ? "&" : "?";
  const res = await fetchScWithTimeout(`${rawUrl}${sep}client_id=${encodeURIComponent(clientId)}`);
  if (!res.ok) {
    throw new Error(`Gagal memuat stream audio (HTTP ${res.status}).`);
  }
  const data = (await res.json()) as { url?: string };
  if (!data.url) {
    throw new Error("Endpoint audio SoundCloud tidak mengembalikan URL stream.");
  }
  const safeStreamUrl = assertAllowedHttpsUrl(data.url);
  const protocol: "progressive" | "hls" =
    transcoding.format?.protocol === "progressive" ? "progressive" : "hls";
  return { streamUrl: safeStreamUrl, protocol };
}

export async function searchSoundCloudFullTrack(
  rawQuery: string,
  expectedDurationSec?: number
): Promise<SoundCloudResolvedTrack> {
  const query = rawQuery.trim().slice(0, 200);
  if (!query) {
    throw new Error("Judul lagu tidak boleh kosong.");
  }

  let clientId = await getSoundCloudClientId();
  const makeSearchUrl = (cid: string) =>
    `https://${SC_API_HOST}/search/tracks?q=${encodeURIComponent(query)}&limit=15&client_id=${encodeURIComponent(cid)}`;

  let res = await fetchScWithTimeout(makeSearchUrl(clientId));
  if (res.status === 401 || res.status === 403) {
    clientId = await getSoundCloudClientId(true);
    res = await fetchScWithTimeout(makeSearchUrl(clientId));
  }
  if (!res.ok) {
    throw new Error(`Pencarian audio gagal (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as { collection?: ScTrackRaw[] };
  const candidates = (data.collection ?? []).filter(
    (t) => t.policy === "ALLOW" && Boolean(pickBestTranscoding(t))
  );

  if (candidates.length === 0) {
    throw new Error(`Tidak ditemukan audio penuh yang bisa diputar untuk "${query}".`);
  }

  const queryLower = query.toLowerCase();
  const ranked = [...candidates].sort(
    (a, b) =>
      scoreCandidate(b, queryLower, expectedDurationSec) -
      scoreCandidate(a, queryLower, expectedDurationSec)
  );

  let lastErr: unknown;
  for (const chosen of ranked.slice(0, 4)) {
    const tc = pickBestTranscoding(chosen);
    if (!tc) continue;
    try {
      const { streamUrl, protocol } = await resolveTranscodingUrl(tc, clientId);
      const durationSec = Math.round((chosen.full_duration || chosen.duration || 0) / 1000);
      const artwork = (chosen.artwork_url || chosen.user?.avatar_url || "").replace("-large", "-t500x500");
      return {
        id: chosen.id ?? Date.now(),
        title: (chosen.title || query).trim(),
        artist: (chosen.user?.username || "SoundCloud").trim(),
        durationSec,
        permalinkUrl: chosen.permalink_url || "https://soundcloud.com",
        artworkUrl: artwork,
        streamUrl,
        protocol,
      };
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(`Gagal membuka stream audio penuh untuk "${query}".`);
}

export async function resolveSoundCloudUrl(rawUrl: string): Promise<SoundCloudResolvedTrack> {
  if (!isSoundCloudUrl(rawUrl)) {
    throw new Error("URL SoundCloud tidak valid.");
  }

  let clientId = await getSoundCloudClientId();
  const makeResolveUrl = (cid: string) =>
    `https://${SC_API_HOST}/resolve?url=${encodeURIComponent(rawUrl)}&client_id=${encodeURIComponent(cid)}`;

  let res = await fetchScWithTimeout(makeResolveUrl(clientId));
  if (res.status === 401 || res.status === 403) {
    clientId = await getSoundCloudClientId(true);
    res = await fetchScWithTimeout(makeResolveUrl(clientId));
  }
  if (!res.ok) {
    throw new Error(`Tidak bisa memuat lagu SoundCloud tersebut (HTTP ${res.status}).`);
  }

  const raw = (await res.json()) as ScTrackRaw;
  if (raw.policy && raw.policy !== "ALLOW") {
    throw new Error("Lagu SoundCloud ini dibatasi (tidak tersedia penuh secara publik).");
  }
  const tc = pickBestTranscoding(raw);
  if (!tc) {
    throw new Error("Audio penuh tidak tersedia untuk link SoundCloud ini.");
  }

  const { streamUrl, protocol } = await resolveTranscodingUrl(tc, clientId);
  const durationSec = Math.round((raw.full_duration || raw.duration || 0) / 1000);
  const artwork = (raw.artwork_url || raw.user?.avatar_url || "").replace("-large", "-t500x500");

  return {
    id: raw.id ?? Date.now(),
    title: (raw.title || "Lagu SoundCloud").trim(),
    artist: (raw.user?.username || "SoundCloud").trim(),
    durationSec,
    permalinkUrl: raw.permalink_url || rawUrl,
    artworkUrl: artwork,
    streamUrl,
    protocol,
  };
}

/**
 * Spawn FFmpeg safely (no shell) to decode full progressive MP3 or HLS AAC stream into 48kHz stereo PCM.
 */
export function spawnAudioStreamProcess(streamUrl: string): ChildProcess {
  const safeUrl = assertAllowedHttpsUrl(streamUrl);
  return spawn(
    "ffmpeg",
    [
      "-reconnect",
      "1",
      "-reconnect_streamed",
      "1",
      "-reconnect_delay_max",
      "5",
      "-i",
      safeUrl,
      "-analyzeduration",
      "0",
      "-loglevel",
      "error",
      "-f",
      "s16le",
      "-ar",
      "48000",
      "-ac",
      "2",
      "pipe:1",
    ],
    {
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
}
