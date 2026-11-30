import { copyFile, link, mkdir, readdir, stat } from "node:fs/promises";
import path from "node:path";

/** Links `to` to the previous backup's copy. False when a fresh copy is needed. */
async function share(old: string, current: string, to: string): Promise<boolean> {
  try {
    const [a, b] = await Promise.all([stat(old), stat(current)]);
    if (a.size !== b.size) return false;
    await link(old, to);
    return true;
  } catch {
    // Not in the previous backup, or this disk does not support links.
    return false;
  }
}

/**
 * Copies a folder of uploaded files into a backup. A file the previous backup
 * already holds is shared with it through a hard link, so it takes no extra
 * space, yet each backup folder is still complete and can be deleted on its own.
 * Sharing is safe because an upload is never changed after it is saved (each one
 * gets a new random name). Links only join backups, never the live folder.
 */
export async function copyUploads(source: string, target: string, previous?: string) {
  await mkdir(target, { recursive: true });
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (previous && (await share(path.join(previous, entry.name), from, to))) continue;
    await copyFile(from, to).catch((error: NodeJS.ErrnoException) => {
      // Deleted by an administrator while the backup was running.
      if (error.code !== "ENOENT") throw error;
    });
  }
}
