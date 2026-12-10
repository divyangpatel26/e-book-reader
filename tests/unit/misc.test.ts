import { describe, expect, it } from "vitest";
import { ReadingTimer } from "@/lib/client/reading-timer";
import { hasPdfSignature, validateUploadMeta } from "@/lib/pdf/validate";
import { rateLimit, resetRateLimits } from "@/lib/rate-limit";
import { sanitizeText, titleFromFileName } from "@/lib/sanitize";
import { buildMatcher, buildPgPattern, findMatches } from "@/lib/search";
import { createFileToken, verifyFileToken } from "@/lib/signed-url";
import { computeStreak, longestStreak } from "@/lib/stats";

describe("upload validation", () => {
  const max = 200 * 1024 * 1024;
  it("accepts PDFs under the limit", () => {
    expect(validateUploadMeta({ name: "a.pdf", size: 1000, type: "application/pdf" }, max)).toBeNull();
  });
  it("rejects non-PDF types and extensions", () => {
    expect(validateUploadMeta({ name: "a.docx", size: 1000, type: "application/msword" }, max)?.code).toBe("not_pdf");
    expect(validateUploadMeta({ name: "a.pdf", size: 1000, type: "image/png" }, max)?.code).toBe("not_pdf");
  });
  it("rejects oversized and empty files", () => {
    expect(validateUploadMeta({ name: "a.pdf", size: max + 1, type: "application/pdf" }, max)?.code).toBe("too_large");
    expect(validateUploadMeta({ name: "a.pdf", size: 0, type: "application/pdf" }, max)?.code).toBe("empty");
  });
  it("checks the %PDF- file signature", () => {
    expect(hasPdfSignature(new TextEncoder().encode("%PDF-1.7\n..."))).toBe(true);
    expect(hasPdfSignature(new TextEncoder().encode("\n\n%PDF-1.4"))).toBe(true);
    expect(hasPdfSignature(new TextEncoder().encode("<html>%PD"))).toBe(false);
    expect(hasPdfSignature(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(false);
  });
});

describe("signed URLs", () => {
  it("round-trips and expires", () => {
    const now = Date.now();
    const t = createFileToken({ key: "users/u/books/b/original.pdf", contentType: "application/pdf" }, 60, now);
    expect(verifyFileToken(t, now)?.key).toBe("users/u/books/b/original.pdf");
    expect(verifyFileToken(t, now + 61_000)).toBeNull();
  });
  it("rejects tampering", () => {
    const t = createFileToken({ key: "users/u/a.pdf", contentType: "application/pdf" }, 60);
    const [data, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ key: "users/OTHER/a.pdf", contentType: "x", exp: 9e9 })).toString("base64url");
    expect(verifyFileToken(`${forged}.${sig}`)).toBeNull();
    expect(verifyFileToken(`${data}.AAAA`)).toBeNull();
  });
});

describe("sanitize", () => {
  it("strips markup and control characters", () => {
    expect(sanitizeText("<script>alert(1)</script>Hello\u0000 World")).toBe("alert(1)Hello World");
    expect(titleFromFileName("my_great__book.pdf")).toBe("my great book");
  });
});

describe("in-book search", () => {
  it("supports case-sensitive and whole-word matching", () => {
    const text = "The keeper kept the Keeper's ledger. Keepers keep.";
    expect(findMatches(1, text, buildMatcher("keeper", { caseSensitive: false, wholeWord: false })).length).toBe(3);
    expect(findMatches(1, text, buildMatcher("Keeper", { caseSensitive: true, wholeWord: false })).length).toBe(2);
    expect(findMatches(1, text, buildMatcher("keeper", { caseSensitive: false, wholeWord: true })).length).toBe(2);
  });
  it("escapes regex input", () => {
    expect(() => buildMatcher("a+(b", { caseSensitive: false, wholeWord: false })).not.toThrow();
    expect(buildPgPattern("c++", true)).toBe("\\mc\\+\\+\\M");
  });
  it("produces snippets with match offsets", () => {
    const [hit] = findMatches(3, "x".repeat(100) + " lighthouse " + "y".repeat(100), buildMatcher("lighthouse", { caseSensitive: false, wholeWord: false }));
    expect(hit.page).toBe(3);
    expect(hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength)).toBe("lighthouse");
  });
});

describe("statistics", () => {
  it("computes streaks", () => {
    const days = new Set(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-01"]);
    expect(computeStreak(days, "2026-12-10")).toBe(3); // yesterday still counts
    expect(computeStreak(new Set([...days, "2026-12-10"]), "2026-12-10")).toBe(4);
    expect(computeStreak(days, "2026-12-12")).toBe(0);
    expect(longestStreak(days)).toBe(3);
  });
});

describe("ReadingTimer", () => {
  it("only counts active, visible time and pauses when idle", () => {
    let now = 0;
    const t = new ReadingTimer({ idleTimeoutMs: 60_000, minPageDwellMs: 8000, now: () => now });
    t.setPage(1);
    now = 30_000;
    t.activity();
    expect(t.activeSeconds).toBe(30);
    now = 30_000 + 10 * 60_000; // walked away for 10 minutes
    expect(t.activeSeconds).toBe(90); // only up to the idle timeout
    t.setVisible(false);
    now += 60_000;
    expect(t.activeSeconds).toBe(90);
  });

  it("counts pages read only after a minimum dwell, not when jumping", () => {
    let now = 0;
    const t = new ReadingTimer({ idleTimeoutMs: 60_000, minPageDwellMs: 8000, now: () => now });
    t.setPage(1);
    now = 10_000;
    t.setPage(350); // jumped to the end
    now = 11_000;
    t.setPage(2);
    now = 30_000;
    t.activity();
    expect([...t.pagesRead].sort((a, b) => a - b)).toEqual([1, 2]);
  });
});

describe("rate limit", () => {
  it("blocks after the limit within a window", () => {
    resetRateLimits();
    const now = 1_000;
    for (let i = 0; i < 3; i++) expect(rateLimit("k", 3, 60_000, now).ok).toBe(true);
    expect(rateLimit("k", 3, 60_000, now).ok).toBe(false);
    expect(rateLimit("k", 3, 60_000, now + 61_000).ok).toBe(true);
  });
});
