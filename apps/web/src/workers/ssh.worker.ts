/**
 * The SSH core (WebAssembly) for one session, or for making or checking one
 * private key. It gets bytes of the relay and answers to its questions from
 * the page, never the access token; the page terminates the worker when the
 * session ends or the key is done.
 */
import type { SshKeyResult, SshStartOptions, ToSshWorker } from "@keeman/core";
import "@keeman/ssh/wasm_exec.js";
import wasmUrl from "@keeman/ssh/ssh.wasm?url";

interface Controls {
  feed(bytes: Uint8Array): void;
  eof(): void;
  input(bytes: Uint8Array): void;
  resize(cols: number, rows: number): void;
  close(): void;
}

interface GoRuntime {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
}

const scope = self as unknown as {
  addEventListener(
    type: "message",
    listener: (event: MessageEvent) => void,
  ): void;
  postMessage(message: unknown, transfer?: Transferable[]): void;
  Go: new () => GoRuntime;
  keemanSsh?: {
    start(options: SshStartOptions, host: object): Controls;
    generateKey(comment: string): SshKeyResult;
    inspectKey(text: string, passphrase: string, comment: string): SshKeyResult;
  };
};

let controls: Controls | undefined;
let started = false;
/** Messages that arrive while the SSH core is still loading. */
const queued: ToSshWorker[] = [];
let nextId = 1;
const pending = new Map<number, (value: unknown) => void>();

function ask(question: object): Promise<unknown> {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    scope.postMessage({ type: "ask", id, question });
  });
}

function post(message: object, bytes?: Uint8Array): void {
  scope.postMessage(message, bytes ? [bytes.buffer] : []);
}

/** Loading starts with the worker, while the relay connects. */
const core = (async () => {
  const go = new scope.Go();
  const { instance } = await WebAssembly.instantiateStreaming(
    fetch(wasmUrl),
    go.importObject,
  );
  void go.run(instance);
  const api = scope.keemanSsh;
  if (!api) throw new Error("SSH core missing");
  return api;
})();
// Reported at "start"; avoids an unhandled rejection before that.
core.catch(() => undefined);

async function start(options: SshStartOptions): Promise<void> {
  const api = await core;
  controls = api.start(options, {
    send: (bytes: Uint8Array) => {
      post({ type: "send", bytes }, bytes);
    },
    hostKey: (keyType: string, wire: Uint8Array) =>
      ask({ kind: "hostKey", keyType, wire }),
    password: () => ask({ kind: "password" }),
    privateKey: () => ask({ kind: "privateKey" }),
    passphrase: (retry: boolean) => ask({ kind: "passphrase", retry }),
    interactive: (
      name: string,
      instruction: string,
      questions: string[],
      echos: boolean[],
    ) => ask({ kind: "interactive", name, instruction, questions, echos }),
    banner: (text: string) => {
      post({ type: "banner", text });
    },
    output: (bytes: Uint8Array) => {
      post({ type: "output", bytes }, bytes);
    },
    ready: () => {
      post({ type: "ready" });
    },
    end: (kind: string, detail: string) => {
      post({ type: "end", kind, detail });
    },
  });
  for (const message of queued.splice(0)) handle(message);
}

function handle(message: ToSshWorker): void {
  if (message.type === "answer") {
    const resolve = pending.get(message.id);
    pending.delete(message.id);
    resolve?.(message.value);
    return;
  }
  if (message.type === "start") {
    if (started) return;
    started = true;
    start(message.options).catch(() => {
      post({ type: "failed" });
    });
    return;
  }
  if (message.type === "generateKey" || message.type === "inspectKey") {
    core
      .then((api) => {
        const result =
          message.type === "generateKey"
            ? api.generateKey(message.comment)
            : api.inspectKey(message.text, message.passphrase, message.comment);
        post({ type: "key", result });
      })
      .catch(() => {
        post({ type: "failed" });
      });
    return;
  }
  if (!controls) {
    queued.push(message);
    return;
  }
  switch (message.type) {
    case "feed":
      controls.feed(message.bytes);
      break;
    case "eof":
      controls.eof();
      break;
    case "input":
      controls.input(message.bytes);
      break;
    case "resize":
      controls.resize(message.cols, message.rows);
      break;
    case "close":
      controls.close();
      break;
  }
}

scope.addEventListener("message", (event) => {
  handle(event.data as ToSshWorker);
});
