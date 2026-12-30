import { useState } from "react";
import { Check, Copy, ArrowRight } from "lucide-react";
import type { BotConfig, TranslationResult } from "../types";

interface DiscordEmbedProps {
  result: TranslationResult;
  config: BotConfig;
}

export function DiscordEmbed({ result, config }: DiscordEmbedProps) {
  const [copiedField, setCopiedField] = useState<"translation" | "romaji" | null>(null);
  const isToJa = result.targetLang === "ja";

  const handleCopy = async (text: string, field: "translation" | "romaji") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <div
      className="mt-2 max-w-2xl rounded-lg bg-[#141820] border border-[#262D3D] overflow-hidden"
      style={{ borderTop: `2px solid ${config.embedColor || "#5865F2"}` }}
    >
      <div className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#94A3B8]">
            <span>{isToJa ? "Indonesia" : "Jepang"}</span>
            <ArrowRight className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
            <span className="text-[#E2E8F0]">{isToJa ? "Jepang" : "Indonesia"}</span>
            <span aria-hidden="true" className="text-[#475569]">·</span>
            <span className="text-[#94A3B8] font-normal">{result.formalityLabel}</span>
          </div>
          <button
            type="button"
            onClick={() => handleCopy(result.translation, "translation")}
            className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Salin terjemahan"
          >
            {copiedField === "translation" ? (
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
        </div>

        <p
          className={`text-[15px] leading-relaxed font-medium text-[#F8FAFC] ${
            isToJa ? "font-jp tracking-wide" : ""
          }`}
        >
          {result.translation}
        </p>

        {(config.showRomaji && result.romaji) ||
        (config.showHiragana && result.readingHiragana && result.readingHiragana !== result.translation) ? (
          <div className="pt-2.5 border-t border-[#222836] space-y-2">
            {config.showRomaji && result.romaji && (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-[#64748B] mb-0.5">
                    {isToJa ? "Romaji" : "Bacaan (Romaji)"}
                  </div>
                  <p className="text-xs leading-relaxed text-[#CBD5E1] font-mono break-words">
                    {result.romaji}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(result.romaji, "romaji")}
                  className="text-[#64748B] hover:text-[#E2E8F0] transition-colors shrink-0 p-1 cursor-pointer"
                  aria-label="Salin romaji"
                >
                  {copiedField === "romaji" ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            )}
            {config.showHiragana &&
              result.readingHiragana &&
              result.readingHiragana !== result.translation && (
                <div>
                  <div className="text-[11px] font-medium text-[#64748B] mb-0.5">Hiragana</div>
                  <p className="text-xs leading-relaxed text-[#CBD5E1] font-jp break-words">
                    {result.readingHiragana}
                  </p>
                </div>
              )}
          </div>
        ) : null}

        {config.showNuance && result.nuanceNote && (
          <div className="pt-2.5 border-t border-[#222836]">
            <div className="text-[11px] font-medium text-[#64748B] mb-0.5">Catatan nuansa</div>
            <p className="text-xs leading-relaxed text-[#94A3B8]">{result.nuanceNote}</p>
          </div>
        )}

        {config.showVocabulary && result.vocabulary.length > 0 && (
          <div className="pt-2.5 border-t border-[#222836]">
            <div className="text-[11px] font-medium text-[#64748B] mb-1.5">Kosakata kunci</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5">
              {result.vocabulary.map((item, idx) => (
                <div key={`${item.term}-${idx}`} className="text-xs leading-snug text-[#CBD5E1]">
                  <span className="font-jp font-semibold text-[#F1F5F9]">{item.term}</span>{" "}
                  <span className="text-[#64748B] font-jp">({item.reading})</span>{" "}
                  <span className="text-[#94A3B8]">— {item.meaning}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {result.glossaryApplied.length > 0 && (
          <div className="pt-2 border-t border-[#222836] text-[11px] text-[#64748B]">
            Glosarium dipakai: {result.glossaryApplied.join(", ")}
          </div>
        )}

        <div className="pt-1 flex items-center gap-1.5 text-[11px] text-[#64748B]">
          <span className="font-medium text-[#94A3B8]">{config.botName || "KotobaBridge"}</span>
          <span aria-hidden="true">·</span>
          <span>{result.formalityLabel}</span>
        </div>
      </div>
    </div>
  );
}
