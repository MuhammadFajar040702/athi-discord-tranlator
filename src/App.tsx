import { useEffect, useState } from "react";
import {
  BookOpen,
  Code2,
  Download,
  Menu,
  MessageSquare,
  SlidersHorizontal,
  X,
} from "lucide-react";
import type { ActiveTab, BotConfig, BotRuntimeStatus } from "./types";
import { AVATARS, DEFAULT_BOT_CONFIG } from "./lib/defaults";
import { downloadBotZip } from "./lib/zipDownload";
import { Avatar } from "./components/Avatar";
import { DiscordSimulator } from "./components/DiscordSimulator";
import { CodeExplorer } from "./components/CodeExplorer";
import { ConfigPanel } from "./components/ConfigPanel";
import { DeployGuide } from "./components/DeployGuide";

const STORAGE_KEY = "kotobabridge_config_v1";

function loadInitialConfig(): BotConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_BOT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<BotConfig>;
    return {
      ...DEFAULT_BOT_CONFIG,
      ...parsed,
      glossary: Array.isArray(parsed.glossary) ? parsed.glossary : DEFAULT_BOT_CONFIG.glossary,
    };
  } catch {
    return DEFAULT_BOT_CONFIG;
  }
}

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof MessageSquare }[] = [
  { id: "simulator", label: "Simulasi Discord", icon: MessageSquare },
  { id: "code", label: "Kode Bot", icon: Code2 },
  { id: "config", label: "Konfigurasi", icon: SlidersHorizontal },
  { id: "deploy", label: "Panduan Deploy", icon: BookOpen },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>("simulator");
  const [config, setConfig] = useState<BotConfig>(loadInitialConfig);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [runtimeStatus, setRuntimeStatus] = useState<BotRuntimeStatus | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota issues
    }
  }, [config]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/bot/status")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: BotRuntimeStatus | null) => {
        if (!cancelled && data) {
          setRuntimeStatus(data);
        }
      })
      .catch(() => {
        // Leave null if unreachable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDownloadZip = async () => {
    setIsDownloading(true);
    try {
      await downloadBotZip(config);
    } finally {
      window.setTimeout(() => setIsDownloading(false), 300);
    }
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#0E1116] text-[#F1F5F9] flex">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <button
          type="button"
          aria-label="Tutup menu navigasi"
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 bg-black/60 z-30 md:hidden cursor-pointer"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-[#141820] border-r border-[#262D3D] flex flex-col transition-transform duration-200 md:static md:translate-x-0 shrink-0 ${
          mobileMenuOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="h-16 px-5 border-b border-[#262D3D] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar src={AVATARS.bot} alt="KotobaBridge" size="md" className="rounded-lg" />
            <span className="text-base font-bold tracking-tight text-[#F8FAFC] truncate">
              {config.botName || "KotobaBridge"}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="p-1.5 text-[#94A3B8] hover:text-white md:hidden cursor-pointer"
            aria-label="Tutup menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Navigasi utama">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeTab;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? "bg-[#202636] text-[#F8FAFC] font-medium"
                    : "text-[#94A3B8] hover:text-[#F1F5F9] hover:bg-[#191E28]"
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${active ? "text-[#818CF8]" : "text-[#64748B]"}`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#262D3D] space-y-2">
          <div className="text-xs font-medium text-[#94A3B8]">Pasangan bahasa</div>
          <div className="text-sm font-medium text-[#E2E8F0] font-jp">
            Indonesia ↔ 日本語
          </div>
          <div className="text-[11px] text-[#64748B] leading-relaxed">
            {runtimeStatus?.running
              ? `Bot aktif: ${runtimeStatus.tag}`
              : "Mode simulator aktif. Unduh kode untuk hosting 24/7."}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="h-16 px-4 sm:px-6 border-b border-[#262D3D] bg-[#0E1116] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="p-2 -ml-2 rounded-md text-[#94A3B8] hover:text-white md:hidden cursor-pointer"
              aria-label="Buka menu navigasi"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#64748B] whitespace-nowrap hidden sm:inline">
                {config.botName || "KotobaBridge"}
              </span>
              <span className="text-[#475569] hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-semibold text-[#F8FAFC] truncate">{activeNav.label}</h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleDownloadZip()}
            disabled={isDownloading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>{isDownloading ? "Menyiapkan..." : "Unduh Kode Bot"}</span>
          </button>
        </header>

        {/* Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-6 overflow-y-auto">
          {activeTab === "simulator" && (
            <div className="h-full max-w-6xl mx-auto flex flex-col gap-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold tracking-tight text-[#F8FAFC]">
                    Uji Bot Penerjemah Indonesia ↔ Jepang
                  </h2>
                  <p className="text-sm text-[#94A3B8]">
                    Uji obrolan AI, terjemahan (<span className="font-mono text-[#CBD5E1]">/tr</span>, <span className="font-mono text-[#CBD5E1]">/id2ja</span>, <span className="font-mono text-[#CBD5E1]">/ja2id</span>), musik (<span className="font-mono text-[#CBD5E1]">/play</span> YouTube & Spotify), role, pesan, dan admin.
                  </p>
                </div>
              </div>
              <div className="flex-1 min-h-[580px]">
                <DiscordSimulator config={config} />
              </div>
            </div>
          )}

          {activeTab === "code" && (
            <div className="max-w-6xl mx-auto">
              <CodeExplorer
                config={config}
                onDownloadZip={() => void handleDownloadZip()}
                isDownloading={isDownloading}
              />
            </div>
          )}

          {activeTab === "config" && (
            <div className="max-w-6xl mx-auto">
              <ConfigPanel config={config} onChange={setConfig} />
            </div>
          )}

          {activeTab === "deploy" && (
            <div className="max-w-6xl mx-auto">
              <DeployGuide
                config={config}
                runtimeStatus={runtimeStatus}
                onDownloadZip={() => void handleDownloadZip()}
                isDownloading={isDownloading}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
