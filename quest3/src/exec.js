import { execFile } from "node:child_process";

const MAX_BUFFER = 64 * 1024 * 1024;

/**
 * Exécute un binaire externe (yt-dlp, ffprobe, ffmpeg) avec timeout.
 * Résout toujours — l'appelant décide quoi faire d'un code non nul.
 */
export function run(cmd, args, { timeoutMs = 60_000 } = {}) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { timeout: timeoutMs, maxBuffer: MAX_BUFFER, windowsHide: true },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          code: error ? (error.code ?? 1) : 0,
          stdout: stdout ?? "",
          stderr: stderr ?? "",
          error,
        });
      }
    );
  });
}

const available = new Map();

/** Vérifie (avec cache) qu'un binaire est présent dans le PATH. */
export async function hasBinary(cmd) {
  if (available.has(cmd)) return available.get(cmd);
  const probeArg = cmd === "yt-dlp" ? "--version" : "-version";
  const res = await run(cmd, [probeArg], { timeoutMs: 10_000 });
  available.set(cmd, res.ok);
  return res.ok;
}
