import { describe, expect, test } from "bun:test";
import { resolveUploadBackend } from "./object-store";

describe("object-store backend", () => {
  test("uses the filesystem outside production /tmp", () => {
    const previous = process.env.UPLOAD_BACKEND;
    delete process.env.UPLOAD_BACKEND;
    expect(resolveUploadBackend()).toBe("filesystem");
    if (previous === undefined) delete process.env.UPLOAD_BACKEND;
    else process.env.UPLOAD_BACKEND = previous;
  });

  test("honours an explicit UPLOAD_BACKEND", () => {
    const previous = process.env.UPLOAD_BACKEND;
    process.env.UPLOAD_BACKEND = "database";
    expect(resolveUploadBackend()).toBe("database");
    process.env.UPLOAD_BACKEND = "filesystem";
    expect(resolveUploadBackend()).toBe("filesystem");
    if (previous === undefined) delete process.env.UPLOAD_BACKEND;
    else process.env.UPLOAD_BACKEND = previous;
  });
});
