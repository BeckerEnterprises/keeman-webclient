/**
 * Making and checking private keys with the SSH core: each in an SSH
 * worker of its own, ended right after. The key never leaves the page.
 */
import type { WorkerLike } from "../crypto/argon2-worker";
import {
  parseFromSshWorker,
  type SshKeyResult,
  type ToSshWorker,
} from "./protocol";

function run(
  spawnWorker: () => WorkerLike,
  message: ToSshWorker,
): Promise<SshKeyResult> {
  const worker = spawnWorker();
  return new Promise<SshKeyResult>((resolve) => {
    const done = (result: SshKeyResult) => {
      worker.terminate();
      resolve(result);
    };
    worker.addEventListener("message", (event) => {
      const reply = parseFromSshWorker(event.data);
      if (reply?.type === "key") done(reply.result);
      else if (reply?.type === "failed") done({ ok: false, error: "failed" });
    });
    worker.addEventListener("error", () => {
      done({ ok: false, error: "failed" });
    });
    worker.postMessage(message, []);
  });
}

/** A new Ed25519 key in OpenSSH format. */
export function generateSshKey(
  spawnWorker: () => WorkerLike,
  comment: string,
): Promise<SshKeyResult> {
  return run(spawnWorker, { type: "generateKey", comment });
}

/**
 * A key to import (OpenSSH, PEM or PKCS#8), decrypted with the passphrase
 * if it needs one, unencrypted in OpenSSH format with `comment`.
 */
export function inspectSshKey(
  spawnWorker: () => WorkerLike,
  text: string,
  passphrase: string,
  comment: string,
): Promise<SshKeyResult> {
  return run(spawnWorker, { type: "inspectKey", text, passphrase, comment });
}
