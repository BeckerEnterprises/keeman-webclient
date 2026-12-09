/**
 * Client of the SSH relay `GET /v1/ssh`: authenticates, names the target and
 * then only passes bytes. One relay connection per SSH session; it never
 * reconnects on its own, because every connection is a new SSH login.
 */
import { ApiError } from "../api/errors";

/** A WebSocket with binary messages; the app adapts the browser's. */
export interface RelaySocket {
  send(data: string | Uint8Array): void;
  close(code?: number): void;
  onOpen(listener: () => void): void;
  /** Text as `string`, binary as `ArrayBuffer` or `Uint8Array`. */
  onMessage(listener: (data: unknown) => void): void;
  onClose(listener: (code: number) => void): void;
}

export type RelaySocketFactory = (url: string) => RelaySocket;

/** Why a relay connection ended. */
export type RelayEnd =
  /** The host or the server ended an established connection. */
  | "closed"
  | "not_allowed"
  | "unknown_host"
  | "refused"
  | "timeout"
  | "not_ssh"
  | "too_many"
  | "idle"
  /** The session is invalid or was revoked. */
  | "session"
  /** Relay off, server or network gone, or a protocol error. */
  | "unavailable";

const CLOSE_ENDS: Record<number, RelayEnd> = {
  4403: "not_allowed",
  4404: "unknown_host",
  4408: "timeout",
  4410: "idle",
  4429: "too_many",
  4502: "refused",
  4504: "timeout",
  4505: "not_ssh",
};
const CLOSE_UNAUTHORIZED = 4401;

export interface RelayOptions {
  /** `wss://…/v1/ssh`. */
  url: string;
  socket: RelaySocketFactory;
  /** A valid access token (refreshed if expired). */
  token(): Promise<string>;
  /** Refresh after `4401`; `false`: the session is gone. */
  refresh(): Promise<boolean>;
  /** In ASCII, as `relayHost` gives it. */
  host: string;
  port: number;
  onConnected(): void;
  onData(bytes: Uint8Array): void;
  onEnd(end: RelayEnd): void;
}

/**
 * The host as the relay takes it: a host name in ASCII (IDNA, like the
 * browser's URL parser), an IPv4 address or an IPv6 address without
 * brackets; `undefined` if the URL parser rejects it.
 */
export function relayHost(host: string): string | undefined {
  try {
    if (host.includes(":")) {
      const parsed = new URL(`http://[${host}]/`).hostname;
      return parsed.slice(1, -1);
    }
    const parsed = new URL(`http://${host}/`).hostname.replace(/\.$/, "");
    return parsed === "" ? undefined : parsed;
  } catch {
    return undefined;
  }
}

function bytesOf(data: unknown): Uint8Array | undefined {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return undefined;
}

function typeOf(data: unknown): string | undefined {
  if (typeof data !== "string") return undefined;
  try {
    const message: unknown = JSON.parse(data);
    if (typeof message === "object" && message !== null) {
      const type = (message as Record<string, unknown>).type;
      return typeof type === "string" ? type : undefined;
    }
  } catch {
    // Not JSON: ignored like an unknown message.
  }
  return undefined;
}

export class RelayConnection {
  readonly #options: RelayOptions;
  #socket: RelaySocket | undefined;
  #connected = false;
  #refreshed = false;
  #done = false;

  constructor(options: RelayOptions) {
    this.#options = options;
  }

  get connected(): boolean {
    return this.#connected && !this.#done;
  }

  open(): void {
    if (this.#socket || this.#done) return;
    this.#connect();
  }

  send(bytes: Uint8Array): void {
    if (this.connected) this.#socket?.send(bytes);
  }

  /** Ends the connection without reporting an end. */
  close(): void {
    if (this.#done) return;
    this.#done = true;
    const socket = this.#socket;
    this.#socket = undefined;
    socket?.close(1000);
  }

  #end(end: RelayEnd): void {
    if (this.#done) return;
    this.#done = true;
    const socket = this.#socket;
    this.#socket = undefined;
    socket?.close(1000);
    this.#options.onEnd(end);
  }

  #connect(): void {
    const options = this.#options;
    const socket = options.socket(options.url);
    this.#socket = socket;
    const current = () => this.#socket === socket && !this.#done;
    socket.onOpen(() => {
      void options.token().then(
        (token) => {
          if (current())
            socket.send(JSON.stringify({ type: "auth", access_token: token }));
        },
        (error: unknown) => {
          if (!current()) return;
          this.#end(
            error instanceof ApiError && error.status === 401
              ? "session"
              : "unavailable",
          );
        },
      );
    });
    socket.onMessage((data) => {
      if (!current()) return;
      if (this.#connected) {
        const bytes = bytesOf(data);
        if (bytes) options.onData(bytes);
        return;
      }
      const type = typeOf(data);
      if (type === "ready") {
        socket.send(
          JSON.stringify({
            type: "connect",
            host: options.host,
            port: options.port,
          }),
        );
      } else if (type === "connected") {
        this.#connected = true;
        options.onConnected();
      }
    });
    socket.onClose((code) => {
      if (!current()) return;
      this.#socket = undefined;
      if (code === CLOSE_UNAUTHORIZED && !this.#connected && !this.#refreshed) {
        this.#refreshed = true;
        void options.refresh().then(
          (ok) => {
            if (this.#done) return;
            if (ok) this.#connect();
            else this.#end("session");
          },
          () => {
            this.#end("unavailable");
          },
        );
        return;
      }
      if (code === CLOSE_UNAUTHORIZED) this.#end("session");
      else if (code === 1000 && this.#connected) this.#end("closed");
      else this.#end(CLOSE_ENDS[code] ?? "unavailable");
    });
  }
}
