import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { generateMetadata } from "@/app/(public-event)/e/[slug]/page";

const ROOT = process.cwd();

function collectTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

const originalDatabaseUrl = process.env.DATABASE_URL;

afterEach(() => {
  if (originalDatabaseUrl === undefined) {
    delete process.env.DATABASE_URL;
  } else {
    process.env.DATABASE_URL = originalDatabaseUrl;
  }
});

describe("white-label microsite isolation ((public-event))", () => {
  const publicEventAppDir = path.join(ROOT, "src", "app", "(public-event)");
  const publicEventComponentsDir = path.join(
    ROOT,
    "src",
    "components",
    "public-event",
  );
  const allPublicFiles = [
    ...collectTsFiles(publicEventAppDir),
    ...collectTsFiles(publicEventComponentsDir),
  ];

  it("discovers public-event layout, page, and component files", () => {
    const relPaths = allPublicFiles.map((f) =>
      path.relative(ROOT, f).replace(/\\/g, "/"),
    );
    expect(relPaths).toContain("src/app/(public-event)/layout.tsx");
    expect(relPaths).toContain("src/app/(public-event)/e/[slug]/page.tsx");
    expect(relPaths).toContain(
      "src/components/public-event/microsite-view.tsx",
    );
    expect(relPaths).toContain(
      "src/components/public-event/rsvp-pass-card.tsx",
    );
  });

  it("contains ZERO platform navigation links, PlatformNavbar, Sign Out, or Organise branding", () => {
    const forbiddenPatterns: Array<{ label: string; regex: RegExp }> = [
      { label: "/dashboard route", regex: /\/dashboard\b/i },
      { label: "/venues route", regex: /\/venues\b/i },
      { label: "/events/ route", regex: /\/events\//i },
      { label: "PlatformNavbar", regex: /\bPlatformNavbar\b/ },
      { label: "Sign Out", regex: /\bSign Out\b/i },
      { label: "Organise brand", regex: /\borganise\b/i },
      { label: "AuthPanel / login link", regex: /\bAuthPanel\b|href=["']\/["']/ },
    ];

    for (const filePath of allPublicFiles) {
      const source = fs.readFileSync(filePath, "utf8");
      const rel = path.relative(ROOT, filePath).replace(/\\/g, "/");
      for (const { label, regex } of forbiddenPatterns) {
        expect(
          regex.test(source),
          `${rel} must not contain forbidden white-label reference: ${label}`,
        ).toBe(false);
      }
    }
  });

  it("contains ZERO duplicate <html> or <body> tags in (public-event) layout or components", () => {
    for (const filePath of allPublicFiles) {
      const source = fs.readFileSync(filePath, "utf8");
      const rel = path.relative(ROOT, filePath).replace(/\\/g, "/");
      expect(
        /<html\b|<\/html>|<body\b|<\/body>/i.test(source),
        `${rel} must not render duplicate <html> or <body> tags`,
      ).toBe(false);
    }
  });

  it("projects strictly public-safe DB fields without leaking budgets, checklists, audit logs, critic flags, or users", () => {
    const sensitiveFields = [
      /\btotalBudget\b/,
      /\bbudgetItems\b/,
      /\bchecklistItems\b/,
      /\bagentAuditLog\b/,
      /\bwasFixedByCritic\b/,
      /\busers\b/,
      /\bpasswordHash\b/,
    ];

    for (const filePath of allPublicFiles) {
      const source = fs.readFileSync(filePath, "utf8");
      const rel = path.relative(ROOT, filePath).replace(/\\/g, "/");
      for (const pattern of sensitiveFields) {
        expect(
          pattern.test(source),
          `${rel} must not select, reference, or serialize internal field ${pattern}`,
        ).toBe(false);
      }
    }
  });

  it("isolates generateMetadata <title> from root 'Organise' branding", async () => {
    const pagePath = path.join(
      ROOT,
      "src",
      "app",
      "(public-event)",
      "e",
      "[slug]",
      "page.tsx",
    );
    const pageSource = fs.readFileSync(pagePath, "utf8");

    expect(pageSource).toMatch(/export\s+async\s+function\s+generateMetadata/);
    expect(pageSource).toMatch(/title:\s*eventMeta\.title/);
    expect(pageSource).toMatch(/description:\s*eventMeta\.publicModules\.tagline/);

    // Verify build-time / unconfigured-DB fallback returns neutral title without "Organise"
    delete process.env.DATABASE_URL;
    const fallbackMeta = await generateMetadata({
      params: Promise.resolve({ slug: "demo-event" }),
    });
    expect(fallbackMeta.title).toBe("Event Details");
    expect(String(fallbackMeta.title).toLowerCase()).not.toContain("organise");
  });
});
