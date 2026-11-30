/**
 * Last-known-good copies of finished session data.
 *
 * The deployment's shared egress is throttled often enough that a cold cache can
 * lose a whole race — Jolpica answers 429 and OpenF1's burst limiter refuses the
 * rest, so a finished round renders as "classification pending" until somebody
 * reloads. A completed session never changes, so the first successful read is
 * kept in the platform's R2 bucket and served when the upstreams are down.
 *
 * Same storage as the pre-race log (`lib/pre-race-log.ts`): the R2 binding on a
 * Worker, `.cache/archive/` under plain `next dev`, and memory as the last
 * resort. Unlike the log these entries are replaceable: a newer read overwrites
 * them, because a corrected classification should win.
 */

type ObjectBody = { json(): Promise<unknown> };
type Bucket = {
  get(key: string): Promise<ObjectBody | null>;
  put(key: string, value: string): Promise<unknown>;
};

const BINDING = "NEXT_INC_CACHE_R2_BUCKET";
const PREFIX = "bp-archive";
const keyFor = (key: string) => `${PREFIX}/${key}.json`;

let resolved: Promise<Bucket | null> | null = null;

function bucketStore(): Promise<Bucket | null> {
  if (!resolved) {
    resolved = (async () => {
      try {
        const { getCloudflareContext } = await import("@opennextjs/cloudflare");
        const ctx = await getCloudflareContext({ async: true });
        const candidate = ((ctx?.env ?? {}) as Record<string, unknown>)[BINDING] as
          | Bucket
          | undefined;
        if (
          candidate &&
          typeof candidate.get === "function" &&
          typeof candidate.put === "function"
        ) {
          return candidate;
        }
      } catch {
        // No Worker context: plain `next dev`.
      }
      return null;
    })();
  }
  return resolved;
}

type GlobalWithArchive = typeof globalThis & { __bpArchive?: Map<string, unknown> };

function memory(): Map<string, unknown> {
  const global = globalThis as GlobalWithArchive;
  if (!global.__bpArchive) global.__bpArchive = new Map();
  return global.__bpArchive;
}

function localPath(key: string): string {
  return `${process.env.ARCHIVE_DIR ?? ".cache/archive"}/${key.replace(/[^a-z0-9._-]+/gi, "_")}.json`;
}

export async function readArchive<T>(key: string): Promise<T | null> {
  const store = await bucketStore();
  if (store) {
    try {
      const object = await store.get(keyFor(key));
      if (object) return (await object.json()) as T;
    } catch (error) {
      console.warn(`[archive] ${key} read failed`, error);
    }
  }

  try {
    const { readFile } = await import("node:fs/promises");
    return JSON.parse(await readFile(localPath(key), "utf8")) as T;
  } catch {
    // No local copy: the normal case on a Worker.
  }

  const saved = memory().get(key);
  return saved === undefined ? null : (saved as T);
}

export async function writeArchive<T>(key: string, value: T): Promise<void> {
  memory().set(key, value);

  const store = await bucketStore();
  if (store) {
    try {
      await store.put(keyFor(key), JSON.stringify(value));
      return;
    } catch (error) {
      console.warn(`[archive] ${key} write failed`, error);
    }
  }

  try {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const path = localPath(key);
    const dir = path.slice(0, path.lastIndexOf("/")) || ".";
    await mkdir(dir, { recursive: true });
    await writeFile(path, JSON.stringify(value));
  } catch {
    // Memory only; nothing else to fall back on.
  }
}
