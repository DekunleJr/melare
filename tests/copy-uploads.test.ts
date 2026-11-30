import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { copyUploads } from "@/lib/copy-uploads";

describe("copying uploads into a backup", () => {
  let root: string;
  const at = (...parts: string[]) => path.join(root, ...parts);
  const inode = async (...parts: string[]) => (await stat(at(...parts), { bigint: true })).ino;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), "melare-backup-"));
    await copyUploads(root, at("live"));
    await writeFile(at("live", "a.webp"), "first");
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("keeps the first backup separate from the live files", async () => {
    await copyUploads(at("live"), at("one"));
    expect(await readFile(at("one", "a.webp"), "utf8")).toBe("first");
    expect(await inode("one", "a.webp")).not.toBe(await inode("live", "a.webp"));
  });

  it("shares unchanged files with the previous backup and copies new ones", async () => {
    await copyUploads(at("live"), at("one"));
    await writeFile(at("live", "b.webp"), "second");
    await copyUploads(at("live"), at("two"), at("one"));
    expect(await inode("two", "a.webp")).toBe(await inode("one", "a.webp"));
    expect(await readFile(at("two", "b.webp"), "utf8")).toBe("second");
  });

  it("keeps later backups complete after an older one is removed", async () => {
    await copyUploads(at("live"), at("one"));
    await copyUploads(at("live"), at("two"), at("one"));
    await rm(at("one"), { recursive: true });
    await rm(at("live"), { recursive: true });
    expect(await readFile(at("two", "a.webp"), "utf8")).toBe("first");
  });

  it("copies afresh when the previous backup differs or is missing", async () => {
    await copyUploads(at("live"), at("one"));
    await writeFile(at("one", "a.webp"), "damaged copy");
    await copyUploads(at("live"), at("two"), at("one"));
    await copyUploads(at("live"), at("three"), at("gone"));
    expect(await readFile(at("two", "a.webp"), "utf8")).toBe("first");
    expect(await readFile(at("three", "a.webp"), "utf8")).toBe("first");
  });
});
