import type { WorkerLike } from "../../src/crypto/argon2-worker";
import type { ToSshWorker } from "../../src/ssh/protocol";
import type { RelaySocket } from "../../src/ssh/relay";

/** A relay WebSocket driven by the test. */
export class FakeSocket implements RelaySocket {
  readonly sent: (string | Uint8Array)[] = [];
  closedWith: number | undefined;
  #open: (() => void) | undefined;
  #message: ((data: unknown) => void) | undefined;
  #close: ((code: number) => void) | undefined;

  constructor(readonly url: string) {}

  send(data: string | Uint8Array): void {
    this.sent.push(data);
  }
  close(code?: number): void {
    this.closedWith = code;
  }
  onOpen(listener: () => void): void {
    this.#open = listener;
  }
  onMessage(listener: (data: unknown) => void): void {
    this.#message = listener;
  }
  onClose(listener: (code: number) => void): void {
    this.#close = listener;
  }

  open(): void {
    this.#open?.();
  }
  receive(data: unknown): void {
    this.#message?.(data);
  }
  closeFromServer(code: number): void {
    this.#close?.(code);
  }
  /** The JSON messages sent. */
  get messages(): unknown[] {
    return this.sent.flatMap((m) =>
      typeof m === "string" ? [JSON.parse(m) as unknown] : [],
    );
  }
}

export function socketFactory(): {
  sockets: FakeSocket[];
  factory: (url: string) => FakeSocket;
} {
  const sockets: FakeSocket[] = [];
  return {
    sockets,
    factory: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
  };
}

/** The SSH worker as the page sees it. */
export class FakeWorker implements WorkerLike {
  readonly received: ToSshWorker[] = [];
  terminated = false;
  #message: ((event: { data?: unknown }) => void) | undefined;
  #error: ((event: { data?: unknown }) => void) | undefined;

  postMessage(message: unknown): void {
    this.received.push(message as ToSshWorker);
  }
  addEventListener(
    type: "message" | "error",
    listener: (event: { data?: unknown }) => void,
  ): void {
    if (type === "message") this.#message = listener;
    else this.#error = listener;
  }
  terminate(): void {
    this.terminated = true;
  }

  emit(data: unknown): void {
    this.#message?.({ data });
  }
  fail(): void {
    this.#error?.({});
  }
  of<T extends ToSshWorker["type"]>(
    type: T,
  ): Extract<ToSshWorker, { type: T }>[] {
    return this.received.filter(
      (m): m is Extract<ToSshWorker, { type: T }> => m.type === type,
    );
  }
}

export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
