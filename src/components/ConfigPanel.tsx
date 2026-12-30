import { useState } from "react";
import type { FormEvent } from "react";
import { Plus, RotateCcw, Trash2 } from "lucide-react";
import type { BotConfig, GlossaryItem } from "../types";
import { DEFAULT_BOT_CONFIG, EMBED_COLOR_PRESETS, REGISTER_OPTIONS } from "../lib/defaults";

interface ConfigPanelProps {
  config: BotConfig;
  onChange: (next: BotConfig) => void;
}

export function ConfigPanel({ config, onChange }: ConfigPanelProps) {
  const [newSource, setNewSource] = useState("");
  const [newTarget, setNewTarget] = useState("");
  const [newNote, setNewNote] = useState("");

  const updateField = <K extends keyof BotConfig>(key: K, value: BotConfig[K]) => {
    onChange({ ...config, [key]: value });
  };

  const handleAddGlossary = (e: FormEvent) => {
    e.preventDefault();
    const source = newSource.trim();
    const target = newTarget.trim();
    if (!source || !target) return;

    const item: GlossaryItem = {
      id: `g-${Date.now()}`,
      source,
      target,
      note: newNote.trim() || undefined,
    };

    updateField("glossary", [...config.glossary, item]);
    setNewSource("");
    setNewTarget("");
    setNewNote("");
  };

  const handleRemoveGlossary = (id: string) => {
    updateField(
      "glossary",
      config.glossary.filter((g) => g.id !== id)
    );
  };

  const toggles: { key: keyof BotConfig; label: string; desc: string }[] = [
    {
      key: "showRomaji",
      label: "Tampilkan Romaji",
      desc: "Sertakan cara baca alfabet Latin (Hepburn) di embed terjemahan.",
    },
    {
      key: "showHiragana",
      label: "Tampilkan Hiragana",
      desc: "Tampilkan bacaan Hiragana lengkap untuk kalimat berkanji.",
    },
    {
      key: "showNuance",
      label: "Catatan Nuansa",
      desc: "Penjelasan singkat konteks, partikel, atau kesopanan dalam Bahasa Indonesia.",
    },
    {
      key: "showVocabulary",
      label: "Kosakata Kunci",
      desc: "Rangkum 2–4 kata Jepang penting agar anggota server sekalian belajar.",
    },
    {
      key: "enableReactionFlags",
      label: "Terjemahan via Reaksi Bendera",
      desc: "Klik 🇯🇵 untuk terjemahkan ke Jepang dan 🇮🇩 untuk ke Indonesia.",
    },
    {
      key: "enableSlashCommands",
      label: "Slash Commands (/tr, /id2ja, /ja2id)",
      desc: "Aktifkan perintah garis miring terjemahan di Discord.",
    },
    {
      key: "enableRoleCommands",
      label: "Manage Roles (/role tambah, hapus, daftar)",
      desc: "Kelola pemberian dan pencabutan role anggota langsung dari Discord.",
    },
    {
      key: "enableMessageCommands",
      label: "Manage Messages (/pesan hapus, pin, unpin)",
      desc: "Hapus pesan massal (maks 100) serta pin/unpin pesan penting.",
    },
    {
      key: "enableAdminCommands",
      label: "Administrator (/admin info, pengumuman, kunci, slowmode)",
      desc: "Kirim pengumuman embed, kunci/buka channel, atur slowmode, dan cek info server.",
    },
    {
      key: "enableNaturalChat",
      label: "Interaksi AI Tanpa Command",
      desc: "Bot merespons sapaan, pertanyaan, mention (@Bot), balasan, dan DM secara alami tanpa perlu slash command.",
    },
    {
      key: "autoEmojiReaction",
      label: "Reaksi Emoji Otomatis",
      desc: "Bot menambahkan reaksi emoji yang sesuai pada pesan yang direspons.",
    },
    {
      key: "enableMusicCommands",
      label: "Pemutar Musik (/play, /music — YouTube & Spotify)",
      desc: "Putar lagu dan playlist dari YouTube maupun Spotify langsung ke voice channel Discord lengkap dengan antrean, loop, volume, dan shuffle.",
    },
    {
      key: "enableAutoEscalation",
      label: "Auto-Tag Admin untuk Keluhan & Kebingungan",
      desc: "Bot otomatis men-tag akun pemilik/admin saat mendeteksi keluhan, kendala, atau anggota yang tampak bingung di chat.",
    },
  ];

  const personalityOptions: {
    value: BotConfig["chatPersonality"];
    label: string;
    desc: string;
  }[] = [
    {
      value: "ramah",
      label: "Ramah & Hangat",
      desc: "Seperti host komunitas Indonesia–Jepang yang sopan dan menyenangkan.",
    },
    {
      value: "santai",
      label: "Santai & Akrab",
      desc: "Ngobrol kasual dan seru seperti teman main game di Discord.",
    },
    {
      value: "sensei",
      label: "Tutor / Sensei",
      desc: "Suportif dan suka menyelipkan ungkapan Jepang pendek beserta artinya.",
    },
  ];

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#F8FAFC]">
            Konfigurasi & Glosarium
          </h2>
          <p className="text-sm text-[#94A3B8] mt-1">
            Perubahan disimpan otomatis di browser, langsung aktif di Simulasi Discord, dan ikut masuk ke Kode Bot yang kamu unduh.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange(DEFAULT_BOT_CONFIG)}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#262D3D] hover:border-[#3E485E] text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Kembalikan default</span>
        </button>
      </div>

      {/* Section 1: Identity & Behavior */}
      <section className="space-y-5 pb-8 border-b border-[#262D3D]">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">Identitas & Gaya Bahasa</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="bot-name" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Nama Bot
            </label>
            <input
              id="bot-name"
              type="text"
              value={config.botName}
              onChange={(e) => updateField("botName", e.target.value)}
              placeholder="KotobaBridge"
              className="w-full rounded-lg bg-[#141820] border border-[#262D3D] focus:border-[#5865F2] focus:outline-none px-3.5 py-2 text-sm text-[#F1F5F9]"
            />
          </div>
          <div>
            <label htmlFor="bot-prefix" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Prefix Perintah Manual
            </label>
            <input
              id="bot-prefix"
              type="text"
              maxLength={4}
              value={config.prefix}
              onChange={(e) => updateField("prefix", e.target.value)}
              placeholder="!"
              className="w-full rounded-lg bg-[#141820] border border-[#262D3D] focus:border-[#5865F2] focus:outline-none px-3.5 py-2 text-sm font-mono text-[#F1F5F9]"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="auto-channels"
            className="block text-xs font-medium text-[#94A3B8] mb-1.5"
          >
            ID Channel Auto-Translate (opsional, pisahkan dengan koma)
          </label>
          <input
            id="auto-channels"
            type="text"
            value={config.autoTranslateChannelIds}
            onChange={(e) => updateField("autoTranslateChannelIds", e.target.value)}
            placeholder="123456789012345678, 987654321098765432"
            className="w-full rounded-lg bg-[#141820] border border-[#262D3D] focus:border-[#5865F2] focus:outline-none px-3.5 py-2 text-sm font-mono text-[#F1F5F9] placeholder-[#475569]"
          />
          <p className="text-xs text-[#64748B] mt-1.5">
            Aktifkan Developer Mode di Discord → klik kanan channel → Salin ID Channel. Nilai ini otomatis masuk ke <span className="font-mono">.env.example</span>.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="support-owner-id" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Discord User ID Admin/Pemilik (opsional)
            </label>
            <input
              id="support-owner-id"
              type="text"
              inputMode="numeric"
              value={config.supportOwnerId}
              onChange={(e) => updateField("supportOwnerId", e.target.value.replace(/\D/g, ""))}
              placeholder="Kosong = otomatis tag pemilik server"
              className="w-full rounded-lg bg-[#141820] border border-[#262D3D] focus:border-[#5865F2] focus:outline-none px-3.5 py-2 text-sm font-mono text-[#F1F5F9] placeholder-[#475569] tabular-nums"
            />
            <p className="text-[11px] text-[#64748B] mt-1">
              Atau ketik <span className="font-mono">/admin support @akun</span> / <span className="font-mono">!setsupport @akun</span> langsung di Discord.
            </p>
          </div>
          <div>
            <label htmlFor="support-owner-label" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Label Sapaan Admin
            </label>
            <input
              id="support-owner-label"
              type="text"
              maxLength={32}
              value={config.supportOwnerLabel}
              onChange={(e) => updateField("supportOwnerLabel", e.target.value)}
              placeholder="Admin Server"
              className="w-full rounded-lg bg-[#141820] border border-[#262D3D] focus:border-[#5865F2] focus:outline-none px-3.5 py-2 text-sm text-[#F1F5F9]"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-[#94A3B8]">Kepribadian Obrolan AI</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {personalityOptions.map((opt) => {
              const selected = config.chatPersonality === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateField("chatPersonality", opt.value)}
                  className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    selected
                      ? "bg-[#1A2033] border-[#5865F2] text-[#F8FAFC]"
                      : "bg-[#141820] border-[#262D3D] hover:border-[#3E485E] text-[#CBD5E1]"
                  }`}
                >
                  <div className="text-sm font-medium">{opt.label}</div>
                  <div className="text-xs text-[#94A3B8] mt-1 leading-relaxed">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-[#94A3B8]">Tingkat Kesopanan Default</div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {REGISTER_OPTIONS.map((opt) => {
              const selected = config.defaultRegister === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateField("defaultRegister", opt.value)}
                  className={`p-3.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    selected
                      ? "bg-[#1A2033] border-[#5865F2] text-[#F8FAFC]"
                      : "bg-[#141820] border-[#262D3D] hover:border-[#3E485E] text-[#CBD5E1]"
                  }`}
                >
                  <div className="text-sm font-medium">{opt.label}</div>
                  <div className="text-xs text-[#94A3B8] mt-1 leading-relaxed">{opt.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-[#94A3B8]">Warna Aksen Embed Discord</div>
          <div className="flex flex-wrap items-center gap-2.5">
            {EMBED_COLOR_PRESETS.map((preset) => {
              const selected = config.embedColor.toLowerCase() === preset.value.toLowerCase();
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => updateField("embedColor", preset.value)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs transition-colors whitespace-nowrap cursor-pointer ${
                    selected
                      ? "border-[#E2E8F0] bg-[#1F2635] text-white font-medium"
                      : "border-[#262D3D] bg-[#141820] text-[#94A3B8] hover:text-white"
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-sm shrink-0"
                    style={{ backgroundColor: preset.value }}
                  />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 2: Embed & Trigger Toggles */}
      <section className="space-y-4 pb-8 border-b border-[#262D3D]">
        <h3 className="text-sm font-semibold text-[#F1F5F9]">Tampilan Embed & Fitur Bot</h3>
        <div className="divide-y divide-[#222836] border border-[#262D3D] rounded-xl bg-[#141820]">
          {toggles.map((item) => {
            const enabled = Boolean(config[item.key]);
            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-4 px-4 py-3.5"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#F1F5F9]">{item.label}</div>
                  <div className="text-xs text-[#94A3B8] mt-0.5">{item.desc}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() => updateField(item.key, !enabled)}
                  className={`relative w-11 h-6 rounded-full transition-colors shrink-0 cursor-pointer ${
                    enabled ? "bg-[#5865F2]" : "bg-[#2A3244]"
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white transition-transform duration-150 ${
                      enabled ? "translate-x-6" : "translate-x-1"
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>

        <div className="p-4 rounded-xl border border-[#262D3D] bg-[#141820] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <label htmlFor="music-volume" className="text-sm font-medium text-[#F1F5F9]">
              Volume Default Musik
            </label>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Dipakai saat pertama kali memutar lagu dari YouTube atau Spotify.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <input
              id="music-volume"
              type="range"
              min={10}
              max={150}
              step={5}
              value={config.defaultMusicVolume}
              onChange={(e) => updateField("defaultMusicVolume", Number(e.target.value))}
              className="w-36 accent-[#5865F2] cursor-pointer"
            />
            <span className="text-xs font-mono text-[#E2E8F0] tabular-nums w-10 text-right">
              {config.defaultMusicVolume}%
            </span>
          </div>
        </div>
      </section>

      {/* Section 3: Glossary */}
      <section className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#F1F5F9]">
            Glosarium Khusus Server ({config.glossary.length})
          </h3>
          <p className="text-xs text-[#94A3B8] mt-1">
            Pastikan istilah slang komunitas, nama panggilan, atau kata teknis selalu diterjemahkan konsisten.
          </p>
        </div>

        <form
          onSubmit={handleAddGlossary}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
        >
          <div className="sm:col-span-3">
            <label htmlFor="gloss-src" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
              Istilah asal
            </label>
            <input
              id="gloss-src"
              type="text"
              value={newSource}
              onChange={(e) => setNewSource(e.target.value)}
              placeholder="contoh: gaskeun"
              className="w-full rounded-lg bg-[#141820] border border-[#262D3D] focus:border-[#5865F2] focus:outline-none px-3 py-2 text-sm text-[#F1F5F9]"
            />
          </div>
          <div className="sm:col-span-4">
            <label htmlFor="gloss-tgt" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
              Terjemahan baku
            </label>
            <input
              id="gloss-tgt"
              type="text"
              value={newTarget}
              onChange={(e) => setNewTarget(e.target.value)}
              placeholder="contoh: 行こう！"
              className="w-full rounded-lg bg-[#141820] border border-[#262D3D] focus:border-[#5865F2] focus:outline-none px-3 py-2 text-sm font-jp text-[#F1F5F9]"
            />
          </div>
          <div className="sm:col-span-3">
            <label htmlFor="gloss-note" className="block text-[11px] font-medium text-[#94A3B8] mb-1">
              Catatan (opsional)
            </label>
            <input
              id="gloss-note"
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="Ajakan santai"
              className="w-full rounded-lg bg-[#141820] border border-[#262D3D] focus:border-[#5865F2] focus:outline-none px-3 py-2 text-sm text-[#F1F5F9]"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={!newSource.trim() || !newTarget.trim()}
              className="w-full h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-45 text-white text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah</span>
            </button>
          </div>
        </form>

        <div className="border border-[#262D3D] rounded-xl overflow-hidden bg-[#141820]">
          {config.glossary.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#64748B]">
              Glosarium masih kosong. Tambahkan istilah khusus server di formulir di atas.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#262D3D] text-xs font-medium text-[#64748B] bg-[#11151D]">
                    <th className="py-2.5 px-4">Istilah asal</th>
                    <th className="py-2.5 px-4">Terjemahan</th>
                    <th className="py-2.5 px-4">Catatan</th>
                    <th className="py-2.5 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#222836] text-sm">
                  {config.glossary.map((item) => (
                    <tr key={item.id} className="hover:bg-[#191E28] transition-colors">
                      <td className="py-2.5 px-4 text-[#F1F5F9] font-jp font-medium">
                        {item.source}
                      </td>
                      <td className="py-2.5 px-4 text-[#CBD5E1] font-jp">{item.target}</td>
                      <td className="py-2.5 px-4 text-xs text-[#94A3B8]">
                        {item.note || "—"}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveGlossary(item.id)}
                          className="p-1.5 rounded-md text-[#64748B] hover:text-[#F87171] hover:bg-[#2A191D] transition-colors cursor-pointer"
                          aria-label={`Hapus istilah ${item.source}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
