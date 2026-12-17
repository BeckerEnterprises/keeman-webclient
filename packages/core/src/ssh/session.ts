/**
 * One SSH session in the browser: the relay connection, the SSH
 * worker, the host key check and the login. The page supplies the terminal
 * and the dialogs.
 *
 * Rules: nothing is sent for the login before the host key is trusted; a
 * changed key ends the session; the entry's private key comes first, its
 * passphrase is first the entry's password; the stored password is used at
 * most once for the login, every further question is asked in the terminal.
 * Installing the public key logs in without the private key and runs a
 * fixed command.
 */
import type { WorkerLike } from "../crypto/argon2-worker";
import { utf8Decode, utf8Encode } from "../crypto/bytes";
import {
  authorizedKeysInstallCommand,
  sshRemoteCommand,
  type SshAccess,
} from "../model/ssh";
import {
  hostKeyAlgorithms,
  hostKeyFingerprint,
  hostKeyOf,
  isKnownKeyType,
  isTrustedHostKey,
  parseHostKey,
  type HostKey,
} from "./hostkeys";
import {
  parseFromSshWorker,
  type SshCoreEnd,
  type SshQuestion,
  type ToSshWorker,
} from "./protocol";
import {
  relayHost,
  RelayConnection,
  type RelayEnd,
  type RelaySocketFactory,
} from "./relay";

export type SshPhase = "connecting" | "verifying" | "login" | "open" | "ended";

export type SshEndReason =
  | RelayEnd
  | "host_key_changed"
  | "host_key_rejected"
  | "auth_failed"
  | "cancelled"
  | "exited"
  | "disconnected"
  | "invalid_host"
  | "error";

export interface SshEnd {
  reason: SshEndReason;
  /** Exit status of the shell, for `exited`. */
  exitStatus?: string;
  /** For `host_key_changed`: what the host showed and what is stored. */
  presented?: string;
  stored?: string[];
}

export interface SshTerminal {
  write(data: string | Uint8Array): void;
}

export interface HostKeyRequest {
  type: string;
  fingerprint: string;
}

export interface SshSessionOptions {
  relay: {
    url: string;
    socket: RelaySocketFactory;
    token(): Promise<string>;
    refresh(): Promise<boolean>;
  };
  spawnWorker(): WorkerLike;
  access: SshAccess;
  /** Login name and password, resolved as for copying. */
  username: string;
  password: string;
  cols: number;
  rows: number;
  terminal: SshTerminal;
  /** First connection: trust the shown key? */
  confirmHostKey(request: HostKeyRequest): Promise<boolean>;
  /** Stores a trusted key in the entry, if possible. */
  trustHostKey(key: string): Promise<void>;
  onPhase(phase: SshPhase, end?: SshEnd): void;
  /** Label of the password question in the terminal. */
  passwordLabel: string;
  /** Label of the question for the private key's passphrase. */
  passphraseLabel: string;
  /**
   * Install this `authorized_keys` line instead of opening a shell: login
   * without the private key, then the fixed install command.
   */
  install?: string;
}

/** Reads one line typed into the terminal, with or without echo. */
class LinePrompt {
  #text = "";
  #escape = false;
  readonly #echo: boolean;
  readonly #terminal: SshTerminal;
  readonly #done: (line: string | null) => void;

  constructor(
    echo: boolean,
    terminal: SshTerminal,
    done: (line: string | null) => void,
  ) {
    this.#echo = echo;
    this.#terminal = terminal;
    this.#done = done;
  }

  input(bytes: Uint8Array): boolean {
    for (const char of utf8Decode(bytes)) {
      if (this.#escape) {
        // Skips escape sequences such as cursor keys.
        if (/[@-~]/.test(char) && char !== "[" && char !== "O")
          this.#escape = false;
        continue;
      }
      if (char === "\x1b") {
        this.#escape = true;
      } else if (char === "\r" || char === "\n") {
        this.#terminal.write("\r\n");
        this.#done(this.#text);
        return true;
      } else if (char === "\x03" || char === "\x04") {
        this.#terminal.write("^C\r\n");
        this.#done(null);
        return true;
      } else if (char === "\x7f" || char === "\b") {
        if (this.#text !== "") {
          this.#text = Array.from(this.#text).slice(0, -1).join("");
          if (this.#echo) this.#terminal.write("\b \b");
        }
      } else if (char === "\x15") {
        if (this.#echo)
          this.#terminal.write("\b \b".repeat(Array.from(this.#text).length));
        this.#text = "";
      } else if (char >= " ") {
        this.#text += char;
        if (this.#echo) this.#terminal.write(char);
      }
    }
    return false;
  }
}

const CORE_REASONS: Record<SshCoreEnd, SshEndReason> = {
  closed: "exited",
  host_key_rejected: "host_key_rejected",
  auth_failed: "auth_failed",
  cancelled: "cancelled",
  disconnected: "disconnected",
  error: "error",
};

export class SshSession {
  readonly #options: SshSessionOptions;
  #relay: RelayConnection | undefined;
  #worker: WorkerLike | undefined;
  #phase: SshPhase = "connecting";
  #password: string;
  #passwordUsed = false;
  #prompt: LinePrompt | undefined;
  #size: { cols: number; rows: number };
  #started = false;
  #relayEnd: RelayEnd | undefined;
  #hostKeyEnd: SshEnd | undefined;

  constructor(options: SshSessionOptions) {
    this.#options = options;
    this.#password = options.password;
    this.#size = { cols: options.cols, rows: options.rows };
  }

  get phase(): SshPhase {
    return this.#phase;
  }

  /** A method, so that checks after an `await` are not narrowed away. */
  #ended(): boolean {
    return this.#phase === "ended";
  }

  start(): void {
    const options = this.#options;
    const host = relayHost(options.access.host);
    this.#options.onPhase("connecting");
    if (host === undefined) {
      this.#finish({ reason: "invalid_host" });
      return;
    }
    const worker = options.spawnWorker();
    this.#worker = worker;
    worker.addEventListener("message", (event) => {
      if (this.#worker === worker) this.#onWorker(event.data);
    });
    worker.addEventListener("error", () => {
      if (this.#worker === worker) this.#finish({ reason: "error" });
    });
    this.#relay = new RelayConnection({
      ...options.relay,
      host,
      port: options.access.port,
      onConnected: () => {
        const install = options.install;
        this.#post({
          type: "start",
          options: {
            user: options.username,
            cols: this.#size.cols,
            rows: this.#size.rows,
            command:
              install === undefined
                ? sshRemoteCommand(options.access)
                : authorizedKeysInstallCommand(install),
            hostKeyAlgorithms: hostKeyAlgorithms(options.access.hostKeys),
            useKey: install === undefined && options.access.privateKey !== "",
          },
        });
        this.#started = true;
      },
      onData: (bytes) => {
        this.#post({ type: "feed", bytes }, [bytes.buffer]);
      },
      onEnd: (end) => {
        this.#relayEnd = end;
        if (this.#started) this.#post({ type: "eof" });
        else this.#finish({ reason: end });
      },
    });
    this.#relay.open();
  }

  /** Keystrokes and pasted text from the terminal. */
  input(data: string | Uint8Array): void {
    const bytes = typeof data === "string" ? utf8Encode(data) : data;
    if (this.#prompt) {
      this.#prompt.input(bytes);
      return;
    }
    if (this.#phase === "open") this.#post({ type: "input", bytes });
  }

  resize(cols: number, rows: number): void {
    this.#size = { cols, rows };
    if (this.#started) this.#post({ type: "resize", cols, rows });
  }

  /** Ends the session (closing, lock, logout). */
  close(): void {
    this.#finish({ reason: "closed" });
  }

  #setPhase(phase: SshPhase): void {
    if (this.#phase === phase || this.#phase === "ended") return;
    this.#phase = phase;
    this.#options.onPhase(phase);
  }

  #post(message: ToSshWorker, transfer: Transferable[] = []): void {
    this.#worker?.postMessage(message, transfer);
  }

  #answer(id: number, value: unknown): void {
    this.#post({ type: "answer", id, value });
  }

  #finish(end: SshEnd): void {
    if (this.#phase === "ended") return;
    this.#phase = "ended";
    this.#password = "";
    this.#prompt = undefined;
    const worker = this.#worker;
    this.#worker = undefined;
    worker?.terminate();
    this.#relay?.close();
    this.#options.onPhase("ended", end);
  }

  #onWorker(data: unknown): void {
    const message = parseFromSshWorker(data);
    if (!message || this.#phase === "ended") return;
    switch (message.type) {
      case "send":
        this.#relay?.send(message.bytes);
        break;
      case "ask":
        void this.#ask(message.id, message.question);
        break;
      case "banner":
        this.#options.terminal.write(message.text.replace(/\r?\n/g, "\r\n"));
        break;
      case "output":
        this.#options.terminal.write(message.bytes);
        break;
      case "ready":
        this.#setPhase("open");
        break;
      case "end":
        this.#finish(this.#endOf(message.kind, message.detail));
        break;
      case "failed":
        this.#finish({ reason: "error" });
        break;
    }
  }

  #endOf(kind: SshCoreEnd, detail: string): SshEnd {
    if (kind === "host_key_rejected" && this.#hostKeyEnd)
      return this.#hostKeyEnd;
    if (kind === "disconnected" && this.#relayEnd)
      return {
        reason: this.#relayEnd === "closed" ? "disconnected" : this.#relayEnd,
      };
    if (kind === "closed")
      return detail === ""
        ? { reason: "exited" }
        : { reason: "exited", exitStatus: detail };
    return { reason: CORE_REASONS[kind] };
  }

  async #ask(id: number, question: SshQuestion): Promise<void> {
    let value: unknown;
    try {
      if (question.kind === "hostKey") {
        value = await this.#hostKey(question.keyType, question.wire);
      } else if (question.kind === "password") {
        this.#setPhase("login");
        value = await this.#passwordAnswer();
      } else if (question.kind === "privateKey") {
        this.#setPhase("login");
        // Only for a login with the key; never while installing it.
        value =
          this.#options.install === undefined
            ? this.#options.access.privateKey
            : null;
      } else if (question.kind === "passphrase") {
        this.#setPhase("login");
        value = await this.#passphrase(question.retry);
      } else {
        this.#setPhase("login");
        value = await this.#interactive(question);
      }
    } catch {
      value = null;
    }
    if (!this.#ended()) this.#answer(id, value);
  }

  async #hostKey(keyType: string, wire: Uint8Array): Promise<boolean> {
    this.#setPhase("verifying");
    const key = hostKeyOf(keyType, wire);
    const presented: HostKey | undefined = isKnownKeyType(keyType)
      ? parseHostKey(key)
      : undefined;
    if (!presented) {
      this.#hostKeyEnd = { reason: "host_key_rejected" };
      return false;
    }
    const stored = this.#options.access.hostKeys;
    if (stored.length > 0) {
      if (isTrustedHostKey(stored, presented)) return true;
      const fingerprints = await Promise.all(
        stored.flatMap((s) => {
          const parsed = parseHostKey(s);
          return parsed ? [hostKeyFingerprint(parsed)] : [];
        }),
      );
      this.#hostKeyEnd = {
        reason: "host_key_changed",
        presented: await hostKeyFingerprint(presented),
        stored: fingerprints,
      };
      return false;
    }
    const fingerprint = await hostKeyFingerprint(presented);
    if (this.#ended()) return false;
    if (!(await this.#options.confirmHostKey({ type: keyType, fingerprint }))) {
      this.#hostKeyEnd = { reason: "host_key_rejected" };
      return false;
    }
    if (this.#ended()) return false;
    await this.#options.trustHostKey(key).catch(() => undefined);
    return true;
  }

  /** The stored password once; after that the terminal asks. */
  #takePassword(): string | undefined {
    if (this.#passwordUsed || this.#password === "") return undefined;
    this.#passwordUsed = true;
    return this.#password;
  }

  /** First the entry's password (as in KeePassXC), then the terminal. */
  async #passphrase(retry: boolean): Promise<string | null> {
    if (!retry && this.#password !== "") return this.#password;
    return this.#readLine(`${this.#options.passphraseLabel}: `, false);
  }

  async #passwordAnswer(): Promise<string | null> {
    return (
      this.#takePassword() ??
      (await this.#readLine(`${this.#options.passwordLabel}: `, false))
    );
  }

  async #interactive(
    q: Extract<SshQuestion, { kind: "interactive" }>,
  ): Promise<string[] | null> {
    if (q.questions.length === 1 && q.echos[0] === false) {
      const stored = this.#takePassword();
      if (stored !== undefined) return [stored];
    }
    const terminal = this.#options.terminal;
    if (q.name !== "") terminal.write(`${q.name}\r\n`);
    if (q.instruction !== "")
      terminal.write(`${q.instruction.replace(/\r?\n/g, "\r\n")}\r\n`);
    const answers: string[] = [];
    for (const [i, text] of q.questions.entries()) {
      const line = await this.#readLine(text, q.echos[i] === true);
      if (line === null) return null;
      answers.push(line);
    }
    return answers;
  }

  #readLine(label: string, echo: boolean): Promise<string | null> {
    if (this.#ended()) return Promise.resolve(null);
    this.#options.terminal.write(label);
    return new Promise((resolve) => {
      this.#prompt = new LinePrompt(echo, this.#options.terminal, (line) => {
        this.#prompt = undefined;
        resolve(line);
      });
    });
  }
}
