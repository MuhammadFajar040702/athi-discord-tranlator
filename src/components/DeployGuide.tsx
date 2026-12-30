import { useState } from "react";
import { Check, Copy, ExternalLink, Download } from "lucide-react";
import type { BotConfig, BotRuntimeStatus } from "../types";

interface DeployGuideProps {
  config: BotConfig;
  runtimeStatus: BotRuntimeStatus | null;
  onDownloadZip: () => void;
  isDownloading: boolean;
}

const BASE_PERMISSIONS =
  (1n << 6n) | // Add Reactions
  (1n << 10n) | // View Channels
  (1n << 11n) | // Send Messages
  (1n << 14n) | // Embed Links
  (1n << 16n) | // Read Message History
  (1n << 38n); // Send Messages in Threads

const PERMISSION_FLAGS = {
  manageRoles: 1n << 28n,
  manageMessages: 1n << 13n,
  administrator: 1n << 3n,
  voiceMusic: (1n << 20n) | (1n << 21n), // Connect + Speak
} as const;

export function DeployGuide({
  config,
  runtimeStatus,
  onDownloadZip,
  isDownloading,
}: DeployGuideProps) {
  const [clientId, setClientId] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [grantManageRoles, setGrantManageRoles] = useState(config.enableRoleCommands);
  const [grantManageMessages, setGrantManageMessages] = useState(config.enableMessageCommands);
  const [grantAdministrator, setGrantAdministrator] = useState(config.enableAdminCommands);
  const [grantVoiceMusic, setGrantVoiceMusic] = useState(config.enableMusicCommands);

  let computedPermissions = BASE_PERMISSIONS;
  if (grantManageRoles) computedPermissions |= PERMISSION_FLAGS.manageRoles;
  if (grantManageMessages) computedPermissions |= PERMISSION_FLAGS.manageMessages;
  if (grantAdministrator) computedPermissions |= PERMISSION_FLAGS.administrator;
  if (grantVoiceMusic) computedPermissions |= PERMISSION_FLAGS.voiceMusic;
  const permissionsParam = computedPermissions.toString();

  const sanitizedClientId = clientId.replace(/\D/g, "");
  const inviteUrl =
    sanitizedClientId.length >= 16
      ? `https://discord.com/oauth2/authorize?client_id=${sanitizedClientId}&permissions=${permissionsParam}&scope=bot%20applications.commands`
      : "";

  const copyText = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const terminalCommands = `npm install
cp .env.example .env
# Isi DISCORD_TOKEN, DISCORD_CLIENT_ID, dan GEMINI_API_KEY pada file .env
npm run deploy
npm start`;

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#F8FAFC]">
            Panduan Deploy ke Server Discord
          </h2>
          <p className="text-sm text-[#94A3B8] mt-1">
            Ikuti 4 langkah berikut agar <span className="text-[#E2E8F0] font-medium">{config.botName || "KotobaBridge"}</span> aktif 24 jam di server Discord milikmu.
          </p>
        </div>
        <button
          type="button"
          onClick={onDownloadZip}
          disabled={isDownloading}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>{isDownloading ? "Menyiapkan..." : "Unduh Kode (.zip)"}</span>
        </button>
      </div>

      {/* Live Server Status (real backend check, no secrets exposed) */}
      <div className="p-4 rounded-xl border border-[#262D3D] bg-[#141820] grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <div className="text-xs text-[#64748B]">Mode server ini</div>
          <div className="text-sm font-medium text-[#F1F5F9] mt-1">
            {runtimeStatus?.running
              ? `Bot aktif (${runtimeStatus.tag})`
              : "Simulator & Studio Web"}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#64748B]">Layanan terjemahan</div>
          <div className="text-sm font-medium text-[#F1F5F9] mt-1">
            {runtimeStatus?.hasGeminiKey
              ? "Tersambung ke server"
              : "Perlu konfigurasi environment"}
          </div>
        </div>
        <div>
          <div className="text-xs text-[#64748B]">Bot token Discord</div>
          <div className="text-sm font-medium text-[#F1F5F9] mt-1">
            {runtimeStatus?.configured
              ? runtimeStatus.running
                ? runtimeStatus.intentMode === "slash-only"
                  ? `Aktif (${runtimeStatus.guildCount} server · slash commands)`
                  : `Terhubung (${runtimeStatus.guildCount} server)`
                : "Terdeteksi, menunggu koneksi"
              : "Belum dipasang di server ini"}
          </div>
        </div>
      </div>

      {runtimeStatus?.lastError && (
        <div className="p-3.5 rounded-lg border border-[#4D3B1D] bg-[#211A10] text-xs leading-relaxed text-[#FCD34D]">
          {runtimeStatus.lastError}
        </div>
      )}

      {/* Steps */}
      <div className="divide-y divide-[#262D3D] border-t border-b border-[#262D3D]">
        <div className="py-6 flex gap-4">
          <div className="text-sm font-mono font-semibold text-[#818CF8] tabular-nums shrink-0 w-7">
            01
          </div>
          <div className="space-y-2 min-w-0">
            <h3 className="text-base font-semibold text-[#F8FAFC]">
              Buat aplikasi bot di Discord Developer Portal
            </h3>
            <p className="text-sm leading-relaxed text-[#94A3B8]">
              Buka Developer Portal, klik <span className="text-[#E2E8F0]">New Application</span>, beri nama <span className="text-[#E2E8F0]">{config.botName || "KotobaBridge"}</span>, lalu salin <span className="text-[#E2E8F0]">Application ID (Client ID)</span> dari halaman General Information.
            </p>
            <a
              href="https://discord.com/developers/applications"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#818CF8] hover:text-[#A5B4FC] transition-colors"
            >
              <span>Buka Discord Developer Portal</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <div className="py-6 flex gap-4">
          <div className="text-sm font-mono font-semibold text-[#818CF8] tabular-nums shrink-0 w-7">
            02
          </div>
          <div className="space-y-2 min-w-0">
            <h3 className="text-base font-semibold text-[#F8FAFC]">
              Aktifkan Message Content Intent dan ambil Token
            </h3>
            <p className="text-sm leading-relaxed text-[#94A3B8]">
              Di menu <span className="text-[#E2E8F0]">Bot</span>, aktifkan opsi <span className="text-[#E2E8F0]">Message Content Intent</span> agar bot bisa membaca pesan di channel auto-translate dan reaksi bendera. Setelah itu klik <span className="text-[#E2E8F0]">Reset Token</span> dan simpan token tersebut hanya di file <span className="font-mono text-[#E2E8F0]">.env</span> atau panel Secrets host kamu.
            </p>
          </div>
        </div>

        <div className="py-6 flex gap-4">
          <div className="text-sm font-mono font-semibold text-[#818CF8] tabular-nums shrink-0 w-7">
            03
          </div>
          <div className="space-y-4 min-w-0 flex-1">
            <div>
              <h3 className="text-base font-semibold text-[#F8FAFC]">
                Buat link undangan (Invite URL) & pilih izin bot
              </h3>
              <p className="text-sm leading-relaxed text-[#94A3B8] mt-1">
                Masukkan <span className="text-[#E2E8F0]">Client ID</span> publik (angka saja, bukan token rahasia) dan centang izin moderasi/admin yang kamu perlukan.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <button
                type="button"
                aria-pressed={grantVoiceMusic}
                onClick={() => setGrantVoiceMusic((v) => !v)}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  grantVoiceMusic
                    ? "bg-[#1A2033] border-[#5865F2] text-[#F8FAFC]"
                    : "bg-[#141820] border-[#262D3D] hover:border-[#3E485E] text-[#CBD5E1]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Voice & Musik</span>
                  <span className="text-[11px] text-[#94A3B8]">
                    {grantVoiceMusic ? "Aktif" : "Nonaktif"}
                  </span>
                </div>
                <p className="text-[11px] text-[#94A3B8] mt-1">
                  Izin Connect & Speak untuk <span className="font-mono">/play</span> YouTube & Spotify.
                </p>
              </button>

              <button
                type="button"
                aria-pressed={grantManageRoles}
                onClick={() => setGrantManageRoles((v) => !v)}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  grantManageRoles
                    ? "bg-[#1A2033] border-[#5865F2] text-[#F8FAFC]"
                    : "bg-[#141820] border-[#262D3D] hover:border-[#3E485E] text-[#CBD5E1]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Manage Roles</span>
                  <span className="text-[11px] text-[#94A3B8]">
                    {grantManageRoles ? "Aktif" : "Nonaktif"}
                  </span>
                </div>
                <p className="text-[11px] text-[#94A3B8] mt-1">
                  Untuk perintah <span className="font-mono">/role</span> tambah, hapus, dan daftar.
                </p>
              </button>

              <button
                type="button"
                aria-pressed={grantManageMessages}
                onClick={() => setGrantManageMessages((v) => !v)}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  grantManageMessages
                    ? "bg-[#1A2033] border-[#5865F2] text-[#F8FAFC]"
                    : "bg-[#141820] border-[#262D3D] hover:border-[#3E485E] text-[#CBD5E1]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Manage Messages</span>
                  <span className="text-[11px] text-[#94A3B8]">
                    {grantManageMessages ? "Aktif" : "Nonaktif"}
                  </span>
                </div>
                <p className="text-[11px] text-[#94A3B8] mt-1">
                  Untuk perintah <span className="font-mono">/pesan</span> hapus massal, pin, dan unpin.
                </p>
              </button>

              <button
                type="button"
                aria-pressed={grantAdministrator}
                onClick={() => setGrantAdministrator((v) => !v)}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  grantAdministrator
                    ? "bg-[#1A2033] border-[#5865F2] text-[#F8FAFC]"
                    : "bg-[#141820] border-[#262D3D] hover:border-[#3E485E] text-[#CBD5E1]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">Administrator</span>
                  <span className="text-[11px] text-[#94A3B8]">
                    {grantAdministrator ? "Aktif" : "Nonaktif"}
                  </span>
                </div>
                <p className="text-[11px] text-[#94A3B8] mt-1">
                  Akses penuh termasuk <span className="font-mono">/admin</span> kunci, slowmode, pengumuman.
                </p>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1 max-w-md">
                <label htmlFor="client-id" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Application / Client ID
                </label>
                <input
                  id="client-id"
                  type="text"
                  inputMode="numeric"
                  value={clientId}
                  onChange={(e) => setClientId(e.target.value)}
                  placeholder="contoh: 1234567890123456789"
                  className="w-full rounded-lg bg-[#141820] border border-[#262D3D] focus:border-[#5865F2] focus:outline-none px-3.5 py-2 text-sm font-mono text-[#F1F5F9] placeholder-[#475569] tabular-nums"
                />
              </div>
              <div className="text-xs text-[#64748B] pb-2 font-mono tabular-nums">
                Permissions integer: <span className="text-[#CBD5E1]">{permissionsParam}</span>
              </div>
            </div>

            {inviteUrl ? (
              <div className="p-3.5 rounded-lg bg-[#141820] border border-[#262D3D] space-y-2.5">
                <div className="text-xs font-mono text-[#CBD5E1] break-all">{inviteUrl}</div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => void copyText(inviteUrl, "invite")}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#262D3D] hover:border-[#3E485E] text-xs font-medium text-[#E2E8F0] transition-colors cursor-pointer"
                  >
                    {copiedKey === "invite" ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span className="text-emerald-400">Link disalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Salin link</span>
                      </>
                    )}
                  </button>
                  <a
                    href={inviteUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#5865F2] hover:bg-[#4752C4] text-xs font-medium text-white transition-colors"
                  >
                    <span>Undang ke Discord</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ) : (
              <div className="text-xs text-[#64748B]">
                Izin dasar selalu disertakan: Lihat Channel, Kirim Pesan, Embed Link, Riwayat Pesan, Tambah Reaksi, Thread. Jika bot sudah ada di server, undang ulang lewat link baru untuk memperbarui izin.
              </div>
            )}
          </div>
        </div>

        <div className="py-6 flex gap-4">
          <div className="text-sm font-mono font-semibold text-[#818CF8] tabular-nums shrink-0 w-7">
            04
          </div>
          <div className="space-y-3 min-w-0 flex-1">
            <h3 className="text-base font-semibold text-[#F8FAFC]">
              Jalankan proyek Node.js secara lokal atau di hosting
            </h3>
            <p className="text-sm leading-relaxed text-[#94A3B8]">
              Ekstrak file ZIP hasil unduhan, pastikan Node.js versi 20 atau lebih baru terpasang, lalu jalankan perintah berikut (bisa di komputer lokal, VPS, Railway, atau Render):
            </p>
            <div className="relative rounded-lg bg-[#0D1016] border border-[#262D3D] p-4 overflow-x-auto">
              <button
                type="button"
                onClick={() => void copyText(terminalCommands, "cmd")}
                className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[#262D3D] hover:border-[#3E485E] bg-[#141820] text-xs text-[#CBD5E1] transition-colors cursor-pointer"
              >
                {copiedKey === "cmd" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Disalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin</span>
                  </>
                )}
              </button>
              <pre className="text-xs leading-relaxed font-mono text-[#E2E8F0] pr-20">
                <code>{terminalCommands}</code>
              </pre>
            </div>
            <p className="text-xs text-[#64748B]">
              Ingin menjalankan bot langsung di lingkungan ini? Tambahkan variabel <span className="font-mono">DISCORD_BOT_TOKEN</span> dan <span className="font-mono">DISCORD_CLIENT_ID</span> melalui panel Secrets pada platform.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
