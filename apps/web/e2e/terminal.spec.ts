/**
 * SSH in the browser: one click connects through the relay of the test
 * server to a local SSH server. The first host key needs a confirmation
 * and is stored; a changed key stops before the password; locking ends
 * every session. The fixtures fail on any CSP violation (xterm.js).
 */
import {
  createAccountWithVault,
  entryRow,
  loginViaUi,
  nodeEntry,
  rootOf,
  unlockViaUi,
} from "./helpers";
import { expect, test } from "./fixtures";
import ssh2 from "ssh2";
import {
  SSH_PASSWORD,
  SSH_USER,
  startSshServer,
  testHostKey,
  type TestSshServer,
} from "./ssh-server";

// ssh2 is CommonJS: no named exports at run time.
const { utils } = ssh2;

let server: TestSshServer;

test.beforeEach(async () => {
  server = await startSshServer();
});
test.afterEach(async () => {
  await server.close();
});

async function accountWithServer(hostKeys: string[] = []) {
  const account = await createAccountWithVault("terminal");
  const entryId = await nodeEntry(
    account.device,
    account.vaultId,
    rootOf(account.device, account.vaultId),
    {
      title: "web01",
      username: SSH_USER,
      password: SSH_PASSWORD,
      ssh: {
        host: "127.0.0.1",
        port: server.port,
        path: "/var/www",
        hostKeys,
        privateKey: "",
      },
    },
  );
  return { account, entryId };
}

test.describe("SSH terminal", () => {
  test("connects with one click, asks for the first host key and stores it", async ({
    page,
    guard,
  }) => {
    guard.secrets.push(SSH_PASSWORD);
    const { account, entryId } = await accountWithServer();
    await loginViaUi(page, account);
    await entryRow(page, "web01").click();
    await page.getByTestId("detail-ssh-connect").click();

    const panel = page.getByTestId("terminal-panel");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("terminal-host-key-fingerprint")).toHaveText(
      server.fingerprint,
    );
    // Nothing for the login before the key is trusted.
    expect(server.passwords).toEqual([]);
    await page.getByTestId("terminal-host-key-trust").click();

    const screen = panel.getByTestId("terminal-screen");
    await expect(screen).toContainText("Welcome to web01");
    // The last row and column are inside the visible area, not cut off.
    const overflow = await screen.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const rows = element
        .querySelector(".xterm-screen")
        ?.getBoundingClientRect();
      return rows
        ? { bottom: rows.bottom - box.bottom, right: rows.right - box.right }
        : undefined;
    });
    expect(overflow?.bottom).toBeLessThanOrEqual(0);
    expect(overflow?.right).toBeLessThanOrEqual(0);
    await expect(panel.getByTestId("terminal-phase")).toHaveText("verbunden");
    expect(server.passwords).toEqual([SSH_PASSWORD]);
    expect(server.terms).toEqual(["xterm-256color"]);
    expect(server.commands).toEqual([`cd -- /var/www; exec "$SHELL" -l`]);

    await screen.click();
    await page.keyboard.type("echo hi");
    await page.keyboard.press("Enter");
    await expect(screen).toContainText("you typed: echo hi");
    expect(server.input()).toContain("echo hi\r");

    // The trusted key is in the entry, as other devices see it.
    await expect
      .poll(async () => {
        await account.device.engine.pull(account.vaultId);
        const ssh = account.device.engine.entry(account.vaultId, entryId)
          ?.values.ssh;
        return ssh && ssh !== "invalid" ? ssh.hostKeys : undefined;
      })
      .toEqual([server.hostKey]);

    // Collapsing keeps the session; expanding shows it again.
    await panel.getByTestId("terminal-collapse").click();
    await expect(screen).toBeHidden();
    await expect(panel.getByTestId("terminal-phase")).toHaveText("verbunden");
    await panel.getByTestId("terminal-collapse").click();
    await expect(screen).toContainText("you typed: echo hi");
    await screen.click();

    // Ending the shell closes the tab; the panel goes with the last one.
    await page.keyboard.type("exit");
    await page.keyboard.press("Enter");
    await expect(panel).toHaveCount(0);
    await expect.poll(() => server.ended()).toBe(1);

    // Connecting again asks nothing: the key is stored now.
    await page.getByTestId("detail-ssh-connect").click();
    await expect(panel.getByTestId("terminal-screen")).toContainText(
      "Welcome to web01",
    );
    await expect(page.getByTestId("terminal-host-key-fingerprint")).toHaveCount(
      0,
    );
    await panel.locator("[data-test^=terminal-close-]").click();
    await expect(panel).toHaveCount(0);
    await expect.poll(() => server.ended()).toBe(2);
  });

  test("stops on a changed host key before the password", async ({ page }) => {
    const other = testHostKey();
    const { account } = await accountWithServer([other.stored]);
    await loginViaUi(page, account);
    await entryRow(page, "web01").click();
    await page.getByTestId("detail-ssh-connect").click();

    const warning = page.getByTestId("terminal-host-key-changed");
    await expect(warning).toBeVisible();
    await expect(warning).toContainText(server.fingerprint);
    await expect(page.getByTestId("terminal-host-key-fingerprint")).toHaveCount(
      0,
    );
    await expect(page.getByTestId("terminal-screen")).toContainText(
      "Der Host-Schlüssel hat sich geändert",
    );
    // An end with a warning keeps its tab, to be read.
    await expect(page.getByTestId("terminal-reconnect")).toBeVisible();
    expect(server.passwords).toEqual([]);
  });

  test("locking ends every session and discards the terminal", async ({
    page,
  }) => {
    const known = await accountWithServer([server.hostKey]);
    await loginViaUi(page, known.account);
    await entryRow(page, "web01").click();
    await page.getByTestId("detail-ssh-connect").click();
    const screen = page.getByTestId("terminal-screen");
    await expect(screen).toContainText("Welcome to web01");

    await page.getByTestId("lock").click();
    await expect(page.getByTestId("terminal-panel")).toHaveCount(0);
    await expect.poll(() => server.ended()).toBe(1);
    await unlockViaUi(page, known.account.password);
    await expect(page.getByTestId("main-view")).toBeVisible();
    await expect(page.getByTestId("terminal-panel")).toHaveCount(0);
  });

  test("adds host keys in the editor from pasted lines", async ({ page }) => {
    const { account } = await accountWithServer();
    await loginViaUi(page, account);
    await entryRow(page, "web01").click();
    await page.getByTestId("detail-edit").click();
    const editor = page.getByTestId("entry-editor");
    await editor.getByTestId("editor-section").selectOption("ssh");
    const keys = editor.getByTestId("ssh-host-keys");
    await keys
      .getByTestId("ssh-host-keys-paste")
      .fill(`# 127.0.0.1 SSH-2.0\n127.0.0.1 ${server.hostKey}\nnot a key`);
    await keys.getByTestId("ssh-host-keys-add").click();
    await expect(keys.getByTestId("ssh-host-keys-result")).toHaveText(
      "Ein Schlüssel hinzugefügt. Eine Zeile ohne Schlüssel übergangen.",
    );
    await expect(keys.getByTestId("ssh-host-key")).toContainText(
      server.fingerprint,
    );
    await editor.getByTestId("editor-save").click();

    // Now the first connection asks nothing.
    await page.getByTestId("detail-ssh-connect").click();
    await expect(page.getByTestId("terminal-screen")).toContainText(
      "Welcome to web01",
    );
    await expect(page.getByTestId("terminal-host-key-fingerprint")).toHaveCount(
      0,
    );
  });

  test("generates a key, installs it on the host and then logs in with it", async ({
    page,
  }) => {
    const { account, entryId } = await accountWithServer([server.hostKey]);
    // What leaves the page, to look for the private key afterwards.
    const sent: string[] = [];
    page.on("request", (request) => {
      const body = request.postData();
      if (body) sent.push(body);
    });
    page.on("websocket", (socket) => {
      socket.on("framesent", (frame) => {
        if (typeof frame.payload === "string") sent.push(frame.payload);
      });
    });
    await loginViaUi(page, account);
    await entryRow(page, "web01").click();
    await page.getByTestId("detail-edit").click();
    const editor = page.getByTestId("entry-editor");
    await editor.getByTestId("editor-section").selectOption("ssh");
    const section = editor.getByTestId("ssh-key");
    await section.getByTestId("ssh-key-generate").click();
    await expect(section.getByTestId("ssh-key-type")).toHaveText("ssh-ed25519");
    const line = await section.getByTestId("ssh-key-line").textContent();
    expect(line).toMatch(/^ssh-ed25519 AAAA\S+ keeman \d{4}-\d{2}-\d{2}$/);
    await expect(section.getByTestId("ssh-key-fingerprint")).toHaveText(
      /^SHA256:/,
    );
    // The private key never shows as text.
    await expect(page.locator("body")).not.toContainText("PRIVATE KEY");
    // Installing uses the stored access: first save.
    await expect(section.getByTestId("ssh-key-install")).toBeDisabled();
    await expect(section.getByTestId("ssh-key-save-first")).toBeVisible();
    await editor.getByTestId("editor-save").click();

    // The detail shows the line to copy, installing is up to the editor.
    await expect(page.getByTestId("detail-ssh-key")).toContainText(
      "ssh-ed25519",
    );
    await expect(page.getByTestId("detail-ssh-line")).toHaveText(line ?? "");
    await expect(page.getByTestId("detail-ssh-install")).toHaveCount(0);

    // Install: a login with the password and the fixed command.
    await page.getByTestId("detail-edit").click();
    await editor.getByTestId("editor-section").selectOption("ssh");
    await section.getByTestId("ssh-key-install").click();
    await expect(page.getByTestId("toast")).toContainText(
      "Schlüssel hinterlegt",
    );
    await editor.getByTestId("editor-cancel").click();
    await expect(page.getByTestId("terminal-panel")).toHaveCount(0);
    expect(server.passwords).toEqual([SSH_PASSWORD]);
    expect(server.keyLogins()).toBe(0);
    const [type = "", data = ""] = (line ?? "").split(" ");
    expect(server.authorized).toEqual([`${type} ${data}`]);
    expect(server.commands[0]).toContain("~/.ssh/authorized_keys");

    // Connecting now logs in with the key, without the password.
    await page.getByTestId("detail-ssh-connect").click();
    const panel = page.getByTestId("terminal-panel");
    await expect(panel.getByTestId("terminal-screen")).toContainText(
      "Welcome to web01",
    );
    expect(server.keyLogins()).toBe(1);
    expect(server.passwords).toEqual([SSH_PASSWORD]);
    await panel.locator("[data-test^=terminal-close-]").click();

    // The key is in the entry for other devices, and nowhere in the traffic.
    await account.device.engine.pull(account.vaultId);
    const ssh = account.device.engine.entry(account.vaultId, entryId)?.values
      .ssh;
    const privateKey = ssh && ssh !== "invalid" ? ssh.privateKey : "";
    expect(privateKey).toContain("BEGIN OPENSSH PRIVATE KEY");
    const body = privateKey.split("\n").slice(1, -1).join("");
    for (const text of sent) {
      expect(text).not.toContain("PRIVATE KEY");
      expect(text).not.toContain(body.slice(40, 100));
    }
  });

  test("imports an encrypted key with its passphrase and logs in with it", async ({
    page,
  }) => {
    const pair = utils.generateKeyPairSync("ed25519", {
      passphrase: "Seepferdchen",
      cipher: "aes256-ctr",
      comment: "laptop",
    });
    const [type = "", data = ""] = pair.public.split(" ");
    server.authorized.push(`${type} ${data}`);
    const { account } = await accountWithServer([server.hostKey]);
    await loginViaUi(page, account);
    await entryRow(page, "web01").click();
    await page.getByTestId("detail-edit").click();
    const editor = page.getByTestId("entry-editor");
    await editor.getByTestId("editor-section").selectOption("ssh");
    const section = editor.getByTestId("ssh-key");
    await section.getByTestId("ssh-key-import").click();
    await section.getByTestId("ssh-key-import-text").fill(pair.private);
    await section.getByTestId("ssh-key-import-apply").click();
    const passphrase = section.getByTestId("ssh-key-import-passphrase");
    await expect(passphrase).toBeVisible();
    await passphrase.fill("falsch");
    await section.getByTestId("ssh-key-import-apply").click();
    await expect(section.getByTestId("ssh-key-error")).toHaveText(
      "Die Passphrase passt nicht.",
    );
    await passphrase.fill("Seepferdchen");
    await section.getByTestId("ssh-key-import-apply").click();
    // Stored decrypted, with the comment of the file where it is readable.
    await expect(section.getByTestId("ssh-key-line")).toHaveText(
      new RegExp(`^${type} ${data.replaceAll("+", "\\+")}`),
    );
    await editor.getByTestId("editor-save").click();

    await page.getByTestId("detail-ssh-connect").click();
    await expect(page.getByTestId("terminal-screen")).toContainText(
      "Welcome to web01",
    );
    expect(server.keyLogins()).toBe(1);
    expect(server.passwords).toEqual([]);
  });
});
