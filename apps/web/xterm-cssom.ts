/**
 * Vite plugin: makes xterm.js 6.0 run under `style-src 'self'`.
 *
 * xterm.js creates `<style>` elements for its theme, cell size and scroll bar
 * and sets `style` attributes for 24-bit colours; the CSP blocks both. The
 * plugin rewrites the module while bundling: each `<style>` becomes a hidden
 * stand-in element whose text goes into a constructed style sheet
 * (`adoptedStyleSheets`), and the attribute becomes `style.cssText`. Both are
 * CSSOM, which the CSP allows. Every rewrite must match exactly as often as
 * expected, otherwise the build stops: a new xterm.js version needs a new look.
 */
import type { Plugin } from "vite";

/** Inserted at the top of the module. */
const STYLE_SHIM = `function __keemanXtermStyle(doc) {
  const el = doc.createElement("keeman-xterm-style");
  el.hidden = true;
  const sheet = new doc.defaultView.CSSStyleSheet();
  doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
  let text = "";
  Object.defineProperty(el, "textContent", {
    get: () => text,
    set: (value) => {
      text = String(value ?? "");
      sheet.replaceSync(text);
    },
  });
  const remove = el.remove.bind(el);
  el.remove = () => {
    doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((s) => s !== sheet);
    remove();
  };
  return el;
}
`;

interface Rewrite {
  pattern: RegExp;
  replace: string;
  count: number;
}

const REWRITES: Rewrite[] = [
  {
    // n.mainDocument.createElement("style"), this._document.createElement("style")
    pattern: /((?:this|[\w$]+)(?:\.[\w$]+)*)\.createElement\("style"\)/g,
    replace: "__keemanXtermStyle($1)",
    count: 3,
  },
  {
    // t.setAttribute("style",`${t.getAttribute("style")||""}${e};`)
    pattern:
      /([\w$]+)\.setAttribute\("style",`\$\{\1\.getAttribute\("style"\)\|\|""\}\$\{([\w$]+)\};`\)/g,
    replace: "$1.style.cssText+=`${$2};`",
    count: 1,
  },
];

/** Leftovers that would still violate the CSP. */
const FORBIDDEN = [
  /createElement\("style"\)/,
  /setAttribute\("style"/,
  /\.innerHTML\s*=/,
];

export function rewriteXterm(code: string): string {
  let out = code;
  for (const { pattern, replace, count } of REWRITES) {
    const found = out.match(pattern)?.length ?? 0;
    if (found !== count)
      throw new Error(
        `xterm-cssom: ${String(pattern)} matched ${String(found)} times, expected ${String(count)}`,
      );
    out = out.replace(pattern, replace);
  }
  for (const pattern of FORBIDDEN)
    if (pattern.test(out))
      throw new Error(`xterm-cssom: ${String(pattern)} is still in xterm.js`);
  return STYLE_SHIM + out;
}

export function xtermCssom(): Plugin {
  return {
    name: "keeman-xterm-cssom",
    enforce: "pre",
    transform(code, id) {
      if (!/[\\/]@xterm[\\/]xterm[\\/]lib[\\/]xterm\.mjs(\?|$)/.test(id))
        return null;
      return { code: rewriteXterm(code), map: null };
    },
  };
}
