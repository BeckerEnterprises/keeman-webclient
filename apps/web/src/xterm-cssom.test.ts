import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { rewriteXterm } from "../xterm-cssom";

const require = createRequire(import.meta.url);
const bundle = readFileSync(
  require.resolve("@xterm/xterm/lib/xterm.mjs"),
  "utf8",
);

describe("xterm.js under the CSP", () => {
  it("rewrites every <style> element and style attribute to CSSOM", () => {
    expect(bundle).toContain('createElement("style")');
    const out = rewriteXterm(bundle);
    expect(out).not.toContain('createElement("style")');
    expect(out).not.toContain('setAttribute("style"');
    // The shim and its three uses.
    expect(out.match(/__keemanXtermStyle\(/g)).toHaveLength(4);
    expect(out).toContain("adoptedStyleSheets");
    expect(out).toContain("style.cssText+=");
  });

  it("stops the build when xterm.js no longer matches", () => {
    expect(() => rewriteXterm('document.createElement("style")')).toThrow(
      /matched 1 times, expected 3/,
    );
    const noAttribute = bundle.replace(
      /setAttribute\("style"/g,
      'setAttribute("title"',
    );
    expect(() => rewriteXterm(noAttribute)).toThrow(/expected 1/);
  });
});
