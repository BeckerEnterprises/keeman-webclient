import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/api/errors";
import { RelayConnection, relayHost, type RelayEnd } from "../../src/ssh/relay";
import { flush, socketFactory } from "./fakes";

function relay(
  options: {
    refresh?: () => Promise<boolean>;
    token?: () => Promise<string>;
  } = {},
) {
  const { sockets, factory } = socketFactory();
  const ends: RelayEnd[] = [];
  const data: Uint8Array[] = [];
  const onConnected = vi.fn();
  const connection = new RelayConnection({
    url: "wss://api.example.org/v1/ssh",
    socket: factory,
    token: options.token ?? (() => Promise.resolve("token-1")),
    refresh: options.refresh ?? (() => Promise.resolve(true)),
    host: "web01.example.org",
    port: 2222,
    onConnected,
    onData: (bytes) => data.push(bytes),
    onEnd: (end) => ends.push(end),
  });
  return { connection, sockets, ends, data, onConnected };
}

describe("SSH relay client", () => {
  it("authenticates, names the target and then passes bytes", async () => {
    const r = relay();
    r.connection.open();
    const socket = r.sockets[0];
    if (!socket) throw new Error("no socket");
    expect(socket.url).toBe("wss://api.example.org/v1/ssh");
    socket.open();
    await flush();
    expect(socket.messages).toEqual([
      { type: "auth", access_token: "token-1" },
    ]);
    // Bytes before `connected` are neither sent nor taken.
    r.connection.send(new Uint8Array([1]));
    socket.receive(new ArrayBuffer(2));
    socket.receive(JSON.stringify({ type: "ready" }));
    expect(socket.messages[1]).toEqual({
      type: "connect",
      host: "web01.example.org",
      port: 2222,
    });
    socket.receive("not json");
    socket.receive(JSON.stringify({ type: "something_new" }));
    socket.receive(JSON.stringify({ type: "connected" }));
    expect(r.onConnected).toHaveBeenCalledOnce();
    expect(r.connection.connected).toBe(true);
    socket.receive(new Uint8Array([83, 83, 72]).buffer);
    socket.receive(new Uint8Array([45]));
    socket.receive("text after connected is ignored");
    expect(r.data).toEqual([
      new Uint8Array([83, 83, 72]),
      new Uint8Array([45]),
    ]);
    r.connection.send(new Uint8Array([7, 8]));
    expect(socket.sent.at(-1)).toEqual(new Uint8Array([7, 8]));
    socket.closeFromServer(1000);
    expect(r.ends).toEqual(["closed"]);
  });

  it.each([
    [4403, "not_allowed"],
    [4404, "unknown_host"],
    [4408, "timeout"],
    [4410, "idle"],
    [4429, "too_many"],
    [4502, "refused"],
    [4504, "timeout"],
    [4505, "not_ssh"],
    [4400, "unavailable"],
    [1000, "unavailable"],
    [1001, "unavailable"],
    [1006, "unavailable"],
  ] as const)("maps close code %i to %s", (code, end) => {
    const r = relay();
    r.connection.open();
    r.sockets[0]?.closeFromServer(code);
    expect(r.ends).toEqual([end]);
  });

  it("refreshes once after 4401 before connected and tries again", async () => {
    const refresh = vi.fn(() => Promise.resolve(true));
    const r = relay({ refresh });
    r.connection.open();
    r.sockets[0]?.closeFromServer(4401);
    await flush();
    expect(r.sockets).toHaveLength(2);
    r.sockets[1]?.closeFromServer(4401);
    await flush();
    expect(refresh).toHaveBeenCalledOnce();
    expect(r.ends).toEqual(["session"]);
  });

  it("ends with session when the refresh fails or after connected", async () => {
    const failed = relay({ refresh: () => Promise.resolve(false) });
    failed.connection.open();
    failed.sockets[0]?.closeFromServer(4401);
    await flush();
    expect(failed.ends).toEqual(["session"]);

    const broken = relay({
      refresh: () => Promise.reject(new Error("offline")),
    });
    broken.connection.open();
    broken.sockets[0]?.closeFromServer(4401);
    await flush();
    expect(broken.ends).toEqual(["unavailable"]);

    const open = relay();
    open.connection.open();
    open.sockets[0]?.receive(JSON.stringify({ type: "connected" }));
    open.sockets[0]?.closeFromServer(4401);
    expect(open.ends).toEqual(["session"]);
  });

  it("ends when no token can be had", async () => {
    const gone = relay({
      token: () => Promise.reject(new ApiError(401, "session_invalid")),
    });
    gone.connection.open();
    gone.sockets[0]?.open();
    await flush();
    expect(gone.ends).toEqual(["session"]);

    const offline = relay({
      token: () => Promise.reject(new Error("offline")),
    });
    offline.connection.open();
    offline.sockets[0]?.open();
    await flush();
    expect(offline.ends).toEqual(["unavailable"]);
  });

  it("closes without reporting an end and ignores the old socket", async () => {
    const r = relay();
    r.connection.open();
    r.connection.open();
    expect(r.sockets).toHaveLength(1);
    const socket = r.sockets[0];
    r.connection.close();
    r.connection.close();
    expect(socket?.closedWith).toBe(1000);
    socket?.open();
    await flush();
    socket?.receive(JSON.stringify({ type: "connected" }));
    socket?.closeFromServer(4404);
    expect(r.ends).toEqual([]);
    expect(r.onConnected).not.toHaveBeenCalled();
    r.connection.open();
    expect(r.sockets).toHaveLength(1);
  });

  it("does not reconnect after a refresh when closed meanwhile", async () => {
    const r = relay();
    r.connection.open();
    r.sockets[0]?.closeFromServer(4401);
    r.connection.close();
    await flush();
    expect(r.sockets).toHaveLength(1);
    expect(r.ends).toEqual([]);
  });
});

describe("relay host", () => {
  it("gives host names in ASCII and addresses in canonical form", () => {
    expect(relayHost("web01.example.org")).toBe("web01.example.org");
    expect(relayHost("WEB01.Example.org.")).toBe("web01.example.org");
    expect(relayHost("bücher.example")).toBe("xn--bcher-kva.example");
    expect(relayHost("db_1.example.org")).toBe("db_1.example.org");
    expect(relayHost("192.0.2.10")).toBe("192.0.2.10");
    expect(relayHost("2001:DB8::1")).toBe("2001:db8::1");
    expect(relayHost("a b")).toBeUndefined();
    expect(relayHost("[::1")).toBeUndefined();
    expect(relayHost("::g")).toBeUndefined();
  });
});
