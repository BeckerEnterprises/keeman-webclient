/**
 * A small SSH server on 127.0.0.1 for the terminal tests: password login,
 * a PTY and a shell that echoes lines. The test server of KeeMan relays to
 * it because it runs with `dev_mode` (loopback only there).
 */
import { createHash } from "node:crypto";
import ssh2, { type ServerChannel } from "ssh2";

// ssh2 is CommonJS: no named exports at run time.
const { Server, utils } = ssh2;

export interface TestSshServer {
  port: number;
  /** `ssh-ed25519 AAAA…` as KeeMan stores it. */
  hostKey: string;
  fingerprint: string;
  passwords: string[];
  commands: string[];
  terms: string[];
  input: () => string;
  /** Client connections that ended. */
  ended: () => number;
  close(): Promise<void>;
}

export const SSH_USER = "deploy";
export const SSH_PASSWORD = "Seepferdchen 7!";

export function testHostKey(): { private: string; stored: string } {
  const pair = utils.generateKeyPairSync("ed25519");
  const [type = "", data = ""] = pair.public.split(" ");
  return { private: pair.private, stored: `${type} ${data}` };
}

function fingerprintOf(stored: string): string {
  const data = Buffer.from(stored.split(" ")[1] ?? "", "base64");
  return `SHA256:${createHash("sha256").update(data).digest("base64").replace(/=+$/, "")}`;
}

function shell(stream: ServerChannel, log: { input: string }): void {
  let line = "";
  stream.write("Welcome to web01\r\nweb01$ ");
  stream.on("data", (data: Buffer) => {
    const text = data.toString("utf8");
    log.input += text;
    for (const char of text) {
      if (char === "\r") {
        if (line === "exit") {
          stream.write("\r\nlogout\r\n");
          stream.exit(0);
          stream.end();
          return;
        }
        stream.write(`\r\nyou typed: ${line}\r\nweb01$ `);
        line = "";
      } else {
        line += char;
        stream.write(char);
      }
    }
  });
}

export async function startSshServer(
  key = testHostKey(),
): Promise<TestSshServer> {
  const passwords: string[] = [];
  const commands: string[] = [];
  const terms: string[] = [];
  const log = { input: "" };
  let ended = 0;
  const clients = new Set<{ end(): unknown }>();
  const server = new Server({ hostKeys: [key.private] }, (client) => {
    clients.add(client);
    client.on("authentication", (ctx) => {
      if (ctx.method !== "password") {
        ctx.reject(["password"]);
        return;
      }
      passwords.push(ctx.password);
      if (ctx.username === SSH_USER && ctx.password === SSH_PASSWORD)
        ctx.accept();
      else ctx.reject(["password"]);
    });
    client.on("ready", () => {
      client.on("session", (accept) => {
        const session = accept();
        session.on("pty", (acceptPty, _reject, info) => {
          terms.push(info.term);
          acceptPty();
        });
        session.on("window-change", (acceptChange) => {
          // Undefined at run time when the client wants no reply (as here).
          (acceptChange as (() => void) | undefined)?.();
        });
        session.on("shell", (acceptShell) => {
          shell(acceptShell(), log);
        });
        session.on("exec", (acceptExec, _reject, info) => {
          commands.push(info.command);
          shell(acceptExec(), log);
        });
      });
    });
    client.on("close", () => {
      clients.delete(client);
      ended += 1;
    });
    client.on("error", () => undefined);
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    port,
    hostKey: key.stored,
    fingerprint: fingerprintOf(key.stored),
    passwords,
    commands,
    terms,
    input: () => log.input,
    ended: () => ended,
    // Ends open connections too, e.g. a terminal still open at the end.
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        for (const client of clients) client.end();
      }),
  };
}
