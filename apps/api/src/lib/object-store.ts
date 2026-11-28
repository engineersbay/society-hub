import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { env } from "../config";
import { db } from "../db/client";
import { fileBlobs } from "../db/schema";

export type StoredObject = {
  bytes: Uint8Array;
  contentType: string;
  byteSize: number;
};

/** Prefer durable DB storage when the disk is ephemeral (/tmp) in production. */
export function resolveUploadBackend(): "database" | "filesystem" {
  const configured = process.env.UPLOAD_BACKEND?.trim().toLowerCase();
  if (configured === "database" || configured === "filesystem") {
    return configured;
  }
  if (env.isProduction && env.uploadDir.startsWith("/tmp")) {
    return "database";
  }
  return "filesystem";
}

async function toBytes(data: Blob | ArrayBuffer | Uint8Array | Buffer): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  if (typeof Buffer !== "undefined" && Buffer.isBuffer(data)) {
    return new Uint8Array(data);
  }
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  const buf = await data.arrayBuffer();
  return new Uint8Array(buf);
}

export async function putObject(
  relPath: string,
  data: Blob | ArrayBuffer | Uint8Array | Buffer,
  contentType: string,
): Promise<{ byteSize: number }> {
  const bytes = await toBytes(data);
  const backend = resolveUploadBackend();
  if (backend === "database") {
    const [existing] = await db
      .select({ blobPath: fileBlobs.blobPath })
      .from(fileBlobs)
      .where(eq(fileBlobs.blobPath, relPath))
      .limit(1);
    const row = {
      blobPath: relPath,
      contentType: contentType || "application/octet-stream",
      byteSize: bytes.byteLength,
      data: Buffer.from(bytes),
      isDeleted: false,
    };
    if (existing) {
      await db.update(fileBlobs).set(row).where(eq(fileBlobs.blobPath, relPath));
    } else {
      await db.insert(fileBlobs).values(row);
    }
    return { byteSize: bytes.byteLength };
  }

  const abs = join(env.uploadDir, relPath);
  await mkdir(join(abs, ".."), { recursive: true });
  await Bun.write(abs, bytes);
  return { byteSize: bytes.byteLength };
}

export async function getObject(relPath: string): Promise<StoredObject | null> {
  const backend = resolveUploadBackend();
  if (backend === "database") {
    const [row] = await db
      .select()
      .from(fileBlobs)
      .where(eq(fileBlobs.blobPath, relPath))
      .limit(1);
    if (!row || row.isDeleted) return null;
    const bytes = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data);
    return {
      bytes,
      contentType: row.contentType,
      byteSize: row.byteSize,
    };
  }

  const file = Bun.file(join(env.uploadDir, relPath));
  if (!(await file.exists())) return null;
  const buf = new Uint8Array(await file.arrayBuffer());
  return {
    bytes: buf,
    contentType: file.type || "application/octet-stream",
    byteSize: buf.byteLength,
  };
}

export async function objectExists(relPath: string): Promise<boolean> {
  return (await getObject(relPath)) !== null;
}

export function objectResponse(obj: StoredObject): Response {
  const body = Buffer.from(obj.bytes);
  return new Response(body, {
    headers: {
      "Content-Type": obj.contentType,
      "Content-Length": String(obj.byteSize),
      "Cache-Control": "private, max-age=60",
    },
  });
}
