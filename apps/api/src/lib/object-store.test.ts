import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type BlobRow = {
  blobPath: string;
  contentType: string;
  byteSize: number;
  data: Buffer;
  isDeleted: boolean;
};

const store = new Map<string, BlobRow>();

mock.module("../config", () => ({
  env: {
    get isProduction() {
      return process.env.NODE_ENV === "production";
    },
    get uploadDir() {
      return process.env.UPLOAD_DIR ?? "./uploads";
    },
  },
}));

mock.module("../db/client", () => ({
  db: {
    select: (_cols?: unknown) => ({
      from: (_table: unknown) => ({
        where: (_condition: unknown) => ({
          limit: async (_n: number) => [...store.values()].slice(0, 1),
        }),
      }),
    }),
    insert: (_table: unknown) => ({
      values: async (row: BlobRow) => {
        store.set(row.blobPath, { ...row });
      },
    }),
    update: (_table: unknown) => ({
      set: (row: BlobRow) => ({
        where: async (_condition: unknown) => {
          store.set(row.blobPath, { ...row });
        },
      }),
    }),
  },
}));

const { getObject, objectExists, objectResponse, putObject, resolveUploadBackend } =
  await import("./object-store");

describe("resolveUploadBackend", () => {
  const prevBackend = process.env.UPLOAD_BACKEND;
  const prevNodeEnv = process.env.NODE_ENV;
  const prevUploadDir = process.env.UPLOAD_DIR;

  afterEach(() => {
    if (prevBackend === undefined) delete process.env.UPLOAD_BACKEND;
    else process.env.UPLOAD_BACKEND = prevBackend;
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevUploadDir === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = prevUploadDir;
  });

  test("defaults to filesystem outside production /tmp", () => {
    delete process.env.UPLOAD_BACKEND;
    process.env.NODE_ENV = "development";
    process.env.UPLOAD_DIR = "./uploads";
    expect(resolveUploadBackend()).toBe("filesystem");
  });

  test("honours an explicit UPLOAD_BACKEND", () => {
    process.env.UPLOAD_BACKEND = "database";
    expect(resolveUploadBackend()).toBe("database");
    process.env.UPLOAD_BACKEND = "filesystem";
    expect(resolveUploadBackend()).toBe("filesystem");
  });

  test("uses database in production when uploadDir is under /tmp", () => {
    delete process.env.UPLOAD_BACKEND;
    process.env.NODE_ENV = "production";
    process.env.UPLOAD_DIR = "/tmp/societyhub-uploads";
    expect(resolveUploadBackend()).toBe("database");
  });
});

describe("object-store filesystem", () => {
  let uploadRoot: string;
  let previousBackend: string | undefined;
  let previousUploadDir: string | undefined;

  beforeEach(async () => {
    uploadRoot = await mkdtemp(join(tmpdir(), "societyhub-obj-"));
    previousBackend = process.env.UPLOAD_BACKEND;
    previousUploadDir = process.env.UPLOAD_DIR;
    process.env.UPLOAD_BACKEND = "filesystem";
    process.env.UPLOAD_DIR = uploadRoot;
    store.clear();
  });

  afterEach(async () => {
    if (previousBackend === undefined) delete process.env.UPLOAD_BACKEND;
    else process.env.UPLOAD_BACKEND = previousBackend;
    if (previousUploadDir === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = previousUploadDir;
    await rm(uploadRoot, { recursive: true, force: true });
  });

  test("putObject and getObject round-trip bytes on disk", async () => {
    const rel = "tenants/t1/proof.png";
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const stored = await putObject(rel, bytes, "image/png");
    expect(stored.byteSize).toBe(4);

    const got = await getObject(rel);
    expect(got).not.toBeNull();
    expect(got!.byteSize).toBe(4);
    expect(got!.contentType).toBe("image/png");
    expect([...got!.bytes]).toEqual([1, 2, 3, 4]);
    expect(await objectExists(rel)).toBe(true);
  });

  test("getObject returns null when the file is missing", async () => {
    expect(await getObject("missing/path.bin")).toBeNull();
    expect(await objectExists("missing/path.bin")).toBe(false);
  });

  test("putObject accepts ArrayBuffer, Blob, and Buffer", async () => {
    const ab = new Uint8Array([9, 8, 7]).buffer;
    await putObject("ab.bin", ab, "application/octet-stream");
    const fromAb = await getObject("ab.bin");
    expect([...fromAb!.bytes]).toEqual([9, 8, 7]);

    const blob = new Blob([new Uint8Array([5, 6])], { type: "image/jpeg" });
    await putObject("blob.jpg", blob, "image/jpeg");
    const fromBlob = await getObject("blob.jpg");
    expect([...fromBlob!.bytes]).toEqual([5, 6]);

    await putObject("buf.bin", Buffer.from([4, 3]), "application/octet-stream");
    const fromBuf = await getObject("buf.bin");
    expect([...fromBuf!.bytes]).toEqual([4, 3]);
  });
});

describe("object-store database", () => {
  let previousBackend: string | undefined;

  beforeEach(() => {
    previousBackend = process.env.UPLOAD_BACKEND;
    process.env.UPLOAD_BACKEND = "database";
    store.clear();
  });

  afterEach(() => {
    if (previousBackend === undefined) delete process.env.UPLOAD_BACKEND;
    else process.env.UPLOAD_BACKEND = previousBackend;
  });

  test("inserts a new blob and reads it back", async () => {
    const rel = "tenants/t1/doc.pdf";
    const bytes = Buffer.from("hello-pdf");
    const stored = await putObject(rel, bytes, "application/pdf");
    expect(stored.byteSize).toBe(9);
    expect(store.get(rel)?.contentType).toBe("application/pdf");

    const got = await getObject(rel);
    expect(got).not.toBeNull();
    expect(got!.contentType).toBe("application/pdf");
    expect(Buffer.from(got!.bytes).toString("utf8")).toBe("hello-pdf");
    expect(await objectExists(rel)).toBe(true);
  });

  test("updates an existing blob path", async () => {
    const rel = "tenants/t1/replace.png";
    store.set(rel, {
      blobPath: rel,
      contentType: "image/png",
      byteSize: 1,
      data: Buffer.from([1]),
      isDeleted: false,
    });
    await putObject(rel, new Uint8Array([2, 3]), "image/png");
    expect([...store.get(rel)!.data]).toEqual([2, 3]);
    expect(store.get(rel)!.byteSize).toBe(2);
  });

  test("getObject returns null for missing or soft-deleted rows", async () => {
    expect(await getObject("gone.bin")).toBeNull();

    store.set("gone.bin", {
      blobPath: "gone.bin",
      contentType: "application/octet-stream",
      byteSize: 1,
      data: Buffer.from([1]),
      isDeleted: true,
    });
    expect(await getObject("gone.bin")).toBeNull();
    expect(await objectExists("gone.bin")).toBe(false);
  });

  test("defaults empty contentType on insert", async () => {
    const rel = "tenants/t1/raw.bin";
    await putObject(rel, new Uint8Array([0]), "");
    expect(store.get(rel)?.contentType).toBe("application/octet-stream");
  });
});

describe("objectResponse", () => {
  test("returns bytes with content headers", async () => {
    const res = objectResponse({
      bytes: new Uint8Array([10, 20]),
      contentType: "image/png",
      byteSize: 2,
    });
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Content-Length")).toBe("2");
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=60");
    const body = new Uint8Array(await res.arrayBuffer());
    expect([...body]).toEqual([10, 20]);
  });
});
