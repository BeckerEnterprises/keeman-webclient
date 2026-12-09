import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const sha256 = (path: string) =>
  createHash("sha256").update(readFileSync(path)).digest("hex");

interface Manifest {
  go: string;
  sources: Record<string, string>;
  outputs: Record<string, string>;
}
const manifest = JSON.parse(
  readFileSync(join(root, "wasm", "build.json"), "utf8"),
) as Manifest;
const REBUILD = "rebuild with: pnpm --filter @keeman/ssh build";

interface Controls {
  feed(bytes: Uint8Array): void;
  eof(): void;
  close(): void;
}
interface Api {
  start(options: object, host: object): Controls;
}

describe("the built SSH core", () => {
  it("was built from the current sources", () => {
    const names = readdirSync(join(root, "go"))
      .filter(
        (name) =>
          name === "go.mod" ||
          name === "go.sum" ||
          (name.endsWith(".go") && !name.endsWith("_test.go")),
      )
      .sort();
    expect(Object.keys(manifest.sources), REBUILD).toEqual(names);
    for (const name of names)
      expect(sha256(join(root, "go", name)), `${name}: ${REBUILD}`).toBe(
        manifest.sources[name],
      );
  });

  it("matches the recorded results", () => {
    for (const [name, hash] of Object.entries(manifest.outputs))
      expect(sha256(join(root, "wasm", name)), name).toBe(hash);
  });

  it("loads without eval, as the CSP requires", () => {
    const loader = readFileSync(join(root, "wasm", "wasm_exec.js"), "utf8");
    expect(loader).not.toMatch(/\beval\s*\(|new Function|\bFunction\s*\(/);
  });

  it("starts a session that speaks SSH through the page", async () => {
    // The loader of the Go distribution defines globalThis.Go.
    await import(pathToFileURL(join(root, "wasm", "wasm_exec.js")).href);
    const GoClass = (
      globalThis as unknown as {
        Go: new () => {
          importObject: WebAssembly.Imports;
          run(i: object): Promise<void>;
        };
      }
    ).Go;
    const go = new GoClass();
    const { instance } = await WebAssembly.instantiate(
      readFileSync(join(root, "wasm", "ssh.wasm")),
      go.importObject,
    );
    void go.run(instance);
    const api = (globalThis as unknown as { keemanSsh: Api }).keemanSsh;

    const sent: Uint8Array[] = [];
    const ended = Promise.withResolvers<[string, string]>();
    const asked: string[] = [];
    const controls = api.start(
      {
        user: "deploy",
        cols: 80,
        rows: 24,
        command: "",
        hostKeyAlgorithms: [],
      },
      {
        send: (bytes: Uint8Array) => sent.push(bytes),
        hostKey: () => {
          asked.push("hostKey");
          return Promise.resolve(false);
        },
        password: () => {
          asked.push("password");
          return Promise.resolve(null);
        },
        interactive: () => Promise.resolve(null),
        banner: () => undefined,
        output: () => undefined,
        ready: () => undefined,
        end: (kind: string, detail: string) => {
          ended.resolve([kind, detail]);
        },
      },
    );
    // The client sends its identification first.
    await expect.poll(() => sent.length).toBeGreaterThan(0);
    expect(new TextDecoder().decode(sent[0])).toMatch(/^SSH-2\.0-.*\r\n$/);
    // The relay ends before any key exchange: nothing was asked.
    controls.feed(new TextEncoder().encode("SSH-2.0-OpenSSH_9.9\r\n"));
    controls.eof();
    expect(await ended.promise).toEqual(["disconnected", ""]);
    expect(asked).toEqual([]);
    controls.close();
  });
});
