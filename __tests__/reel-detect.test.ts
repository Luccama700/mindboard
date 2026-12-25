import { describe, expect, test } from "vitest";

import {
  buildReelDocument,
  dropReelPageDump,
  buildReelFailureDocument,
  embedFor,
  extractInstagramUrl,
  firstEmbed,
  isHtmlAttachment,
  isInstagramUrl,
  reelFailureNotePath,
  reelNotePath,
  reelRefFromCapture,
  reelThumbnailPath,
} from "@/app/lib/reels/detect";

describe("extractInstagramUrl", () => {
  test("matches the four share shapes and normalizes to /reel/<code>/", () => {
    for (const [input, code] of [
      ["https://www.instagram.com/reel/ABC123def/", "ABC123def"],
      ["https://instagram.com/reels/xy_Z-9/?igsh=track", "xy_Z-9"],
      ["check this https://www.instagram.com/p/CoolPost1/ out", "CoolPost1"],
      ["https://www.instagram.com/tv/LongVid99/", "LongVid99"],
    ] as const) {
      const ref = extractInstagramUrl(input);
      expect(ref?.shortcode).toBe(code);
      expect(ref?.url).toBe(`https://www.instagram.com/reel/${code}/`);
    }
  });

  test("ignores non-instagram and profile URLs", () => {
    expect(extractInstagramUrl("https://instagram.com/someuser")).toBeNull();
    expect(extractInstagramUrl("https://tiktok.com/@x/video/1")).toBeNull();
    expect(extractInstagramUrl("just a note, no link")).toBeNull();
    expect(isInstagramUrl("https://youtube.com/watch?v=x")).toBe(false);
  });

  test("finds the link inside a longer captured note body", () => {
    const note = "Saved from Instagram\n\nhttps://www.instagram.com/reel/GfX_1/\n\n#cooking";
    expect(extractInstagramUrl(note)?.shortcode).toBe("GfX_1");
  });
});

describe("reelRefFromCapture", () => {
  test("finds the link in inline note text", () => {
    const ref = reelRefFromCapture({
      text: "https://www.instagram.com/reel/Abc1/",
    });
    expect(ref?.shortcode).toBe("Abc1");
  });

  test("falls back to the shared file's text when the share was too big to inline", () => {
    // Instagram's share payload grew past the 20k inline cap on 2026-07-24:
    // the URL only exists inside the attachment text, which broke auto-enqueue.
    const dump =
      "x".repeat(30_000) +
      "\nhttps://www.instagram.com/reel/Dbn4HF2umd_/?igsh=track\n" +
      "y".repeat(30_000);
    const ref = reelRefFromCapture({ text: "", fileText: dump });
    expect(ref?.shortcode).toBe("Dbn4HF2umd_");
    expect(ref?.url).toBe("https://www.instagram.com/reel/Dbn4HF2umd_/");
  });

  test("inline text wins over the file text", () => {
    const ref = reelRefFromCapture({
      text: "https://www.instagram.com/reel/FromText/",
      fileText: "https://www.instagram.com/reel/FromFile/",
    });
    expect(ref?.shortcode).toBe("FromText");
  });

  test("null when neither carries a link", () => {
    expect(reelRefFromCapture({ text: "no links here" })).toBeNull();
    expect(reelRefFromCapture({ text: "", fileText: null })).toBeNull();
    expect(reelRefFromCapture({ text: "", fileText: "still no link" })).toBeNull();
  });
});

describe("firstEmbed (attachment fallback)", () => {
  test("pulls the embed target from an older attachment-style capture", () => {
    expect(firstEmbed("---\ntype: capture\n---\n\n![[2026-07-14 0524 Instagram.txt]]\n")).toBe(
      "2026-07-14 0524 Instagram.txt",
    );
    expect(firstEmbed("![[2026-07-14 0517 Instagram]]")).toBe("2026-07-14 0517 Instagram");
  });

  test("drops an alias or heading and returns null when there's no embed", () => {
    expect(firstEmbed("![[clip.txt|my clip]]")).toBe("clip.txt");
    expect(firstEmbed("just a note with no embed")).toBeNull();
  });
});

describe("reelNotePath / reelThumbnailPath", () => {
  test("note path is Reels/<safe title>.md with -N on retry", () => {
    expect(reelNotePath("Easy pasta trick")).toBe("Reels/Easy pasta trick.md");
    expect(reelNotePath("Easy pasta trick", 2)).toBe("Reels/Easy pasta trick -2.md");
  });

  test("falls back to 'reel' for empty/traversal titles", () => {
    expect(reelNotePath("../../etc/passwd")).toBe("Reels/reel.md");
    expect(reelNotePath("")).toBe("Reels/reel.md");
  });

  test("thumbnail path sits under Reels/attachments with a safe extension", () => {
    expect(reelThumbnailPath("Clip", "jpg")).toBe("Reels/attachments/Clip.jpg");
    expect(reelThumbnailPath("Clip", "gif/../x")).toBe("Reels/attachments/Clip.jpg");
    expect(reelThumbnailPath("Clip", "png", 3)).toBe("Reels/attachments/Clip -3.png");
  });

  test("embedFor takes the basename as a wikilink", () => {
    expect(embedFor("Reels/attachments/Clip.jpg")).toBe("![[Clip.jpg]]");
  });
});

describe("buildReelDocument", () => {
  const base = {
    url: "https://www.instagram.com/reel/ABC/",
    title: "Knife skills",
    author: "chef.jo",
    caption: "3 cuts everyone should know",
    durationSec: 42,
    transcript: "First, the julienne.",
    stampIso: "2026-07-18 09:30",
  };

  test("carries frontmatter, source link, caption, and transcript", () => {
    const doc = buildReelDocument(base);
    expect(doc).toContain("type: reel");
    expect(doc).toContain('source: "https://www.instagram.com/reel/ABC/"');
    expect(doc).toContain("duration_sec: 42");
    expect(doc).toContain("[watch on instagram](https://www.instagram.com/reel/ABC/)");
    expect(doc).toContain("## Caption");
    expect(doc).toContain("## Transcript\n\nFirst, the julienne.");
  });

  test("renders frame descriptions + OCR under On screen, skipping empty frames", () => {
    const doc = buildReelDocument({
      ...base,
      thumbnailEmbed: "![[Knife skills.jpg]]",
      frames: [
        { at: "frame 1", describe: "hands dicing an onion", text: "JULIENNE" },
        { at: "frame 2", describe: "", text: "" },
      ],
    });
    expect(doc).toContain("![[Knife skills.jpg]]");
    expect(doc).toContain("## On screen");
    expect(doc).toContain("**frame 1** — hands dicing an onion");
    expect(doc).toContain("> JULIENNE");
    expect(doc).not.toContain("frame 2");
  });

  test("no-speech reel still produces a note via its caption", () => {
    const doc = buildReelDocument({ ...base, transcript: "" });
    expect(doc).toContain("_(no speech detected)_");
    expect(doc).toContain("## Caption");
  });
});

describe("reel failure record", () => {
  test("path is Reels/failed/<shortcode>.md, sanitized", () => {
    expect(reelFailureNotePath("GfX_1")).toBe("Reels/failed/GfX_1.md");
    expect(reelFailureNotePath("../evil")).toBe("Reels/failed/reel.md");
    expect(reelFailureNotePath("GfX_1", 2)).toBe("Reels/failed/GfX_1 -2.md");
  });

  test("document carries the link, error, and a retry hint", () => {
    const doc = buildReelFailureDocument({
      url: "https://www.instagram.com/reel/GfX_1/",
      error: "yt-dlp: video unavailable",
      stampIso: "2026-07-18 09:30",
    });
    expect(doc).toContain("type: reel-failed");
    expect(doc).toContain("[watch on instagram](https://www.instagram.com/reel/GfX_1/)");
    expect(doc).toContain("yt-dlp: video unavailable");
    expect(doc).toContain("process_reel");
  });
});

describe("dropReelPageDump", () => {
  const reel = { url: "https://www.instagram.com/reel/Abc1/", shortcode: "Abc1" };
  const dump = {
    text: "",
    source: "ios-share",
    title: "Instagram",
    file: { name: "Instagram.txt", base64: "eA==" },
    fileText: "<!DOCTYPE html><html><body>https://www.instagram.com/reel/Abc1/</body></html>",
  };

  test("drops an HTML dump once a reel link is out, and puts the link in the text", () => {
    const out = dropReelPageDump(dump, reel);
    expect(out.file).toBeNull();
    expect(out.fileText).toBeNull();
    expect(out.text).toBe(reel.url);
    expect(out.title).toBe("Instagram");
  });

  test("keeps the user's own text and does not repeat a link already in it", () => {
    const own = { ...dump, text: "for later https://instagram.com/reel/Abc1/?igsh=x" };
    expect(dropReelPageDump(own, reel).text).toBe(own.text);
    const note = { ...dump, text: "cooking idea" };
    expect(dropReelPageDump(note, reel).text).toBe(`cooking idea\n\n${reel.url}`);
  });

  test("passes through when there is no reel or the file is not HTML", () => {
    expect(dropReelPageDump(dump, null)).toBe(dump);
    const plain = { ...dump, fileText: "just a long plain text share" };
    expect(dropReelPageDump(plain, reel)).toBe(plain);
  });

  test("keeps a saved article that only embeds a reel", () => {
    const article = {
      ...dump,
      file: { name: "Instagram growth in 2026.html", base64: "eA==" },
      fileText:
        '<!DOCTYPE html><html><head><title>Instagram growth in 2026</title>' +
        '<link rel="canonical" href="https://example.com/article"></head><body>' +
        '<blockquote data-instgrm-permalink="https://www.instagram.com/reel/Abc1/"></blockquote></body></html>',
    };
    expect(dropReelPageDump(article, reel)).toBe(article);
  });

  test("knows Instagram's page by title, canonical link or og:url, whatever the file is called", () => {
    const named = { ...dump, file: { name: "Shared page.txt", base64: "eA==" } };
    for (const head of [
      "<title>Instagram</title>",
      '<link rel="canonical" href="https://www.instagram.com/reel/Abc1/">',
      '<meta content="https://www.instagram.com/reel/Abc1/" property="og:url">',
    ]) {
      const page = { ...named, fileText: `<!DOCTYPE html><html><head>${head}</head></html>` };
      expect(dropReelPageDump(page, reel).file).toBeNull();
    }
  });

  test("isHtmlAttachment reads the name and the opening of the text", () => {
    expect(isHtmlAttachment(null, "<html>")).toBe(false);
    expect(isHtmlAttachment({ name: "page.html" }, null)).toBe(true);
    expect(isHtmlAttachment({ name: "a.txt" }, "\uFEFF  <!doctype html><p>")).toBe(true);
    expect(isHtmlAttachment({ name: "a.txt" }, "<html lang=\"en\">")).toBe(true);
    expect(isHtmlAttachment({ name: "a.txt" }, "notes about <html> tags")).toBe(false);
    expect(isHtmlAttachment({ name: "a.txt" }, "plain words")).toBe(false);
  });
});
