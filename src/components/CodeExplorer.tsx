import { useMemo, useState } from "react";
import { Check, Copy, Download, FileCode2, FileJson, FileText } from "lucide-react";
import type { BotConfig } from "../types";
import { generateBotProjectFiles } from "../lib/botCodeGenerator";
import type { GeneratedFile } from "../lib/botCodeGenerator";

interface CodeExplorerProps {
  config: BotConfig;
  onDownloadZip: () => void;
  isDownloading: boolean;
}

function FileIcon({ language }: { language: GeneratedFile["language"] }) {
  if (language === "json") return <FileJson className="w-4 h-4 text-[#94A3B8] shrink-0" />;
  if (language === "markdown") return <FileText className="w-4 h-4 text-[#94A3B8] shrink-0" />;
  return <FileCode2 className="w-4 h-4 text-[#94A3B8] shrink-0" />;
}

export function CodeExplorer({ config, onDownloadZip, isDownloading }: CodeExplorerProps) {
  const files = useMemo(() => generateBotProjectFiles(config), [config]);
  const [selectedPath, setSelectedPath] = useState<string>("index.js");
  const [copied, setCopied] = useState(false);

  const activeFile = files.find((f) => f.path === selectedPath) ?? files[0];
  const lines = useMemo(() => activeFile.content.split("\n"), [activeFile.content]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadSingle = () => {
    const blob = new Blob([activeFile.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = activeFile.path;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-[#F8FAFC]">
            Kode Bot Siap Pakai
          </h2>
          <p className="text-sm text-[#94A3B8] mt-1">
            Seluruh file di bawah otomatis menyesuaikan nama bot, prefix, warna embed, gaya bahasa, dan glosarium milikmu.
          </p>
        </div>
        <button
          type="button"
          onClick={onDownloadZip}
          disabled={isDownloading}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-60 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>{isDownloading ? "Menyiapkan..." : "Unduh Proyek (.zip)"}</span>
        </button>
      </div>

      <div className="flex flex-col lg:flex-row border border-[#262D3D] rounded-xl overflow-hidden bg-[#141820] min-h-[560px]">
        {/* File Tree */}
        <div className="lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-[#262D3D] bg-[#11151D]">
          <div className="px-4 py-3 border-b border-[#262D3D] text-xs font-medium text-[#64748B]">
            Struktur file ({files.length})
          </div>
          <div className="p-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-x-visible">
            {files.map((file) => {
              const active = file.path === activeFile.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-mono transition-colors text-left whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? "bg-[#1F2635] text-[#F8FAFC] font-medium"
                      : "text-[#94A3B8] hover:text-[#E2E8F0] hover:bg-[#171C26]"
                  }`}
                >
                  <FileIcon language={file.language} />
                  <span>{file.path}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Code Viewer */}
        <div className="flex-1 flex flex-col min-w-0">
          <div className="px-4 py-3 border-b border-[#262D3D] flex flex-wrap items-center justify-between gap-3 bg-[#171C26]">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-mono font-medium text-[#F8FAFC]">
                  {activeFile.path}
                </span>
                <span className="text-[#475569]" aria-hidden="true">·</span>
                <span className="text-xs text-[#64748B] font-mono tabular-nums">
                  {lines.length} baris
                </span>
              </div>
              <p className="text-xs text-[#94A3B8] mt-0.5 truncate">{activeFile.description}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#262D3D] hover:border-[#3E485E] text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? (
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
              <button
                type="button"
                onClick={handleDownloadSingle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#262D3D] hover:border-[#3E485E] text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh file</span>
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto bg-[#0D1016] p-4 max-h-[540px]">
            <pre className="text-[12.5px] leading-[1.65] font-mono text-[#E2E8F0] tabular-nums">
              <code>
                {lines.map((line, i) => (
                  <div key={i} className="flex gap-4">
                    <span className="w-8 text-right select-none text-[#475569] shrink-0">
                      {i + 1}
                    </span>
                    <span className="whitespace-pre">{line || " "}</span>
                  </div>
                ))}
              </code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
