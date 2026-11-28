import { describe, expect, test } from "bun:test";
import { inviteLink } from "./invite-delivery";

describe("inviteLink", () => {
  test("lands on the accept page with the token query", () => {
    const previous = process.env.PUBLIC_APP_URL;
    process.env.PUBLIC_APP_URL = "https://app.example";
    expect(inviteLink("abc")).toBe("https://app.example/accept-invite?token=abc");
    process.env.PUBLIC_APP_URL = previous;
  });
});
