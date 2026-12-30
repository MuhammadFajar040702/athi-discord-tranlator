import JSZip from "jszip";
import type { BotConfig } from "../types";
import { generateBotProjectFiles } from "./botCodeGenerator";

export async function downloadBotZip(config: BotConfig): Promise<void> {
  const zip = new JSZip();
  const folderName =
    (config.botName.trim() || "kotobabridge")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-") + "-discord-bot";
  const folder = zip.folder(folderName);
  if (!folder) return;

  const files = generateBotProjectFiles(config);
  for (const file of files) {
    folder.file(file.path, file.content);
  }

  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${folderName}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
