/**
 * SSH sessions with their terminals. Sessions, xterm.js instances,
 * passwords and private keys stay here, outside the reactive state; the
 * store `terminals` holds only what the panel shows. A session can also
 * install the entry's public key on the host.
 */
import {
  ApiError,
  authorizedKeyLine,
  SshSession,
  sshKeyInfo,
  sshTarget,
  withHostKeys,
  type SshEnd,
  type SshValue,
} from "@keeman/core";
import type { WorkerLike } from "@keeman/core/argon2-worker";
import type { FitAddon } from "@xterm/addon-fit";
import type { Terminal } from "@xterm/xterm";
import { i18n } from "./i18n";
import { useServices } from "./services";
import { useTerminalsStore } from "./stores/terminals";
import { useToastStore } from "./stores/toast";
import { useVaultsStore } from "./stores/vaults";

interface Live {
  terminal: Terminal;
  fit: FitAddon;
  session: SshSession | undefined;
  /** Starts the session once the terminal has a size. */
  start: (() => void) | undefined;
  answerHostKey: ((trust: boolean) => void) | undefined;
}

const live = new Map<number, Live>();
let nextId = 1;
/** Raised by closing everything; an opening that started before is dropped. */
let epoch = 0;

/** A worker with the SSH core: one session, or one key to make or check. */
export function spawnSshWorker(): WorkerLike {
  const worker = new Worker(
    new URL("./workers/ssh.worker.ts", import.meta.url),
    { type: "module" },
  );
  return {
    postMessage: (message, transfer) => {
      worker.postMessage(message, transfer);
    },
    addEventListener: (type, listener) => {
      worker.addEventListener(type, (event) => {
        listener({
          data: event instanceof MessageEvent ? event.data : undefined,
        });
      });
    },
    terminate: () => {
      worker.terminate();
    },
  };
}

/** The browser WebSocket with binary messages. */
function relaySocket(url: string) {
  const socket = new WebSocket(url);
  socket.binaryType = "arraybuffer";
  return {
    send: (data: string | Uint8Array) => {
      // A copy owns a plain ArrayBuffer, as WebSocket.send wants.
      socket.send(typeof data === "string" ? data : data.slice());
    },
    close: (code?: number) => {
      socket.close(code);
    },
    onOpen: (listener: () => void) => {
      socket.addEventListener("open", () => {
        listener();
      });
    },
    onMessage: (listener: (data: unknown) => void) => {
      socket.addEventListener("message", (event: MessageEvent) => {
        listener(event.data);
      });
    },
    onClose: (listener: (code: number) => void) => {
      socket.addEventListener("close", (event: CloseEvent) => {
        listener(event.code);
      });
    },
  };
}

function t(key: string, values?: Record<string, unknown>): string {
  return values ? i18n.global.t(key, values) : i18n.global.t(key);
}

/** The end of a session as a line in the terminal. */
function endLine(end: SshEnd): string {
  return `\r\n\x1b[2m[${t(`terminal.end.${end.reason}`)}]\x1b[0m\r\n`;
}

/** Stores a trusted host key in the entry, if the access is unchanged. */
async function storeHostKey(
  vaultId: string,
  entryId: string,
  connected: { host: string; port: number },
  key: string,
): Promise<void> {
  const engine = useVaultsStore().engine();
  const edit = engine.editEntry(vaultId, entryId);
  const ssh: SshValue | undefined = edit?.draft.ssh;
  if (!edit || !ssh || ssh === "invalid") throw new Error("not stored");
  if (
    ssh.host.toLowerCase() !== connected.host.toLowerCase() ||
    ssh.port !== connected.port
  )
    throw new Error("access changed");
  const { keys, full } = withHostKeys(ssh.hostKeys, [key]);
  if (full) throw new Error("full");
  await engine.saveEntry(edit.base, {
    ...edit.draft,
    ssh: { ...ssh, hostKeys: keys },
  });
}

/**
 * Opens a terminal tab for the entry's SSH access. xterm.js loads with the
 * first terminal; the session starts when the panel shows it.
 */
export async function openTerminal(
  vaultId: string,
  entryId: string,
  options: { install?: boolean } = {},
): Promise<void> {
  const store = useTerminalsStore();
  const detail = useVaultsStore().engine().entry(vaultId, entryId);
  const access = detail?.values.ssh;
  if (!detail || !access || access === "invalid") return;
  // Installing: the line of the entry's key for authorized_keys.
  const keyInfo = options.install ? sshKeyInfo(access.privateKey) : undefined;
  if (options.install && !keyInfo) return;
  const install = keyInfo ? authorizedKeyLine(keyInfo) : undefined;
  const username = detail.resolved.username.value;
  let password = detail.resolved.password.value;
  const writable = detail.summary.writable;
  const opened = epoch;
  const [{ Terminal }, { FitAddon }] = await Promise.all([
    import("@xterm/xterm"),
    import("@xterm/addon-fit"),
  ]);
  if (opened !== epoch) return;
  const id = nextId++;

  const terminal = new Terminal({
    cursorBlink: true,
    fontFamily: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace',
    fontSize: 14,
    scrollback: 1000,
    // Links of the host (OSC 8) are not opened.
    linkHandler: { activate: () => undefined },
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  const entry: Live = {
    terminal,
    fit,
    session: undefined,
    start: undefined,
    answerHostKey: undefined,
  };
  live.set(id, entry);

  entry.start = () => {
    entry.start = undefined;
    const { api } = useServices();
    const session = new SshSession({
      relay: {
        url: api.sshUrl,
        socket: relaySocket,
        token: () => api.socketToken(),
        refresh: async () => {
          try {
            await api.refresh();
            return true;
          } catch (error) {
            return !(error instanceof ApiError && error.status === 401);
          }
        },
      },
      spawnWorker: spawnSshWorker,
      access,
      username,
      password,
      cols: terminal.cols,
      rows: terminal.rows,
      terminal: {
        write: (data) => {
          terminal.write(data);
        },
      },
      confirmHostKey: (request) =>
        new Promise<boolean>((resolve) => {
          entry.answerHostKey = (trust) => {
            entry.answerHostKey = undefined;
            store.update(id, { hostKey: undefined });
            resolve(trust);
          };
          store.update(id, { hostKey: request });
        }),
      trustHostKey: (key) =>
        writable
          ? storeHostKey(vaultId, entryId, access, key)
          : Promise.resolve(),
      onPhase: (phase, end) => {
        store.update(id, { phase, end });
        if (!end) return;
        entry.answerHostKey?.(false);
        const done =
          end.reason === "exited" &&
          (install === undefined || (end.exitStatus ?? "0") === "0");
        if (install !== undefined && done)
          useToastStore().show("ssh.key.installed");
        // A shell that ended normally (exit, logout) or a key installed
        // closes its tab; any other end stays with its reason and the
        // output, so it can be read.
        if (done)
          queueMicrotask(() => {
            closeTerminal(id);
          });
        else if (install !== undefined && end.reason === "exited")
          terminal.write(
            `\r\n\x1b[2m[${t("ssh.key.installFailed", { status: end.exitStatus ?? "?" })}]\x1b[0m\r\n`,
          );
        else if (end.reason !== "closed") terminal.write(endLine(end));
      },
      passwordLabel: t("terminal.password"),
      passphraseLabel: t("terminal.passphrase"),
      ...(install === undefined ? {} : { install }),
    });
    password = "";
    entry.session = session;
    terminal.onData((data) => {
      session.input(data);
    });
    terminal.onBinary((data) => {
      session.input(Uint8Array.from(data, (c) => c.charCodeAt(0) & 0xff));
    });
    terminal.onResize(({ cols, rows }) => {
      session.resize(cols, rows);
    });
    terminal.writeln(
      t(install === undefined ? "terminal.connecting" : "terminal.installing", {
        target: sshTarget(access, username),
      }),
    );
    session.start();
  };

  // Ctrl+Shift+C copies the selection, Ctrl+Shift+V pastes (the browser's
  // paste event); everything else goes to the host.
  terminal.attachCustomKeyEventHandler((event) => {
    if (!(event.ctrlKey && event.shiftKey)) return true;
    if (event.code === "KeyC") {
      if (event.type === "keydown") {
        event.preventDefault();
        const selection = terminal.getSelection();
        if (selection !== "") void navigator.clipboard.writeText(selection);
      }
      return false;
    }
    return event.code !== "KeyV";
  });

  store.add({
    id,
    title:
      install === undefined
        ? sshTarget(access, username)
        : t("ssh.key.installTitle", { target: sshTarget(access, username) }),
    vaultId,
    entryId,
    phase: "connecting",
    end: undefined,
    hostKey: undefined,
  });
}

/** Shows the terminal in the element; starts its session the first time. */
export function attachTerminal(id: number, element: HTMLElement): void {
  const entry = live.get(id);
  if (!entry) return;
  const { terminal } = entry;
  if (terminal.element) element.appendChild(terminal.element);
  else terminal.open(element);
  fitTerminal(id);
  entry.start?.();
  terminal.focus();
}

export function fitTerminal(id: number): void {
  const entry = live.get(id);
  if (entry?.terminal.element?.isConnected) entry.fit.fit();
}

export function answerHostKey(id: number, trust: boolean): void {
  live.get(id)?.answerHostKey?.(trust);
}

/** A new session for a tab whose session ended. */
export function reconnectTerminal(id: number): void {
  const tab = useTerminalsStore().tabs.find((t) => t.id === id);
  if (!tab) return;
  closeTerminal(id);
  void openTerminal(tab.vaultId, tab.entryId);
}

export function closeTerminal(id: number): void {
  const entry = live.get(id);
  live.delete(id);
  entry?.session?.close();
  entry?.terminal.dispose();
  useTerminalsStore().remove(id);
}

/** Lock, logout: every session ends and every terminal is discarded. */
export function closeAllTerminals(): void {
  epoch += 1;
  for (const id of [...live.keys()]) closeTerminal(id);
  useTerminalsStore().reset();
}
