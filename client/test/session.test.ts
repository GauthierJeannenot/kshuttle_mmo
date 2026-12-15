import { describe, expect, it } from "vitest";
import type { ClientMessage } from "../../shared/protocol";
import { PROTOCOL_VERSION } from "../../shared/protocol";
import { GameSession } from "../src/game/session";
import { Connection, reconnectDelay, type SocketLike } from "../src/net/connection";
import { TICK_MS } from "../src/config";
import { entity, openZone } from "./helpers";

class FakeSender {
  isOpen = true;
  sent: ClientMessage[] = [];
  send(msg: ClientMessage) {
    if (!this.isOpen) return false;
    this.sent.push(msg);
    return true;
  }
}

function readySession() {
  const sender = new FakeSender();
  const session = new GameSession(sender);
  session.onMessage({ t: "welcome", protocol: PROTOCOL_VERSION, you: "me", token: "t", zone: openZone() }, 0);
  session.onMessage(
    { t: "snapshot", tick: 1, ackSeq: 0, entities: [entity("me", 5, 5), entity("m1", 6, 5, { kind: "monster" })] },
    0,
  );
  return { sender, session };
}

const moves = (s: FakeSender) => s.sent.filter((m) => m.t === "move");

describe("boucle d'intentions", () => {
  it("un move par tick pendant le déplacement, puis un move nul à l'arrêt, puis plus rien", () => {
    const { sender, session } = readySession();
    session.update(TICK_MS * 3, { x: 1, y: 0 }, 0);
    expect(moves(sender)).toHaveLength(3);
    session.update(TICK_MS * 3, { x: 0, y: 0 }, 0);
    const all = moves(sender);
    expect(all).toHaveLength(4);
    expect(all[3]).toMatchObject({ t: "move", seq: 4, dir: { x: 0, y: 0 } });
  });

  it("n'envoie rien hors connexion", () => {
    const { sender, session } = readySession();
    sender.isOpen = false;
    session.update(TICK_MS * 3, { x: 1, y: 0 }, 0);
    expect(session.state.predictor.pending).toHaveLength(0);
  });

  it("envoie un ping à intervalle régulier", () => {
    const { sender, session } = readySession();
    session.update(1, { x: 0, y: 0 }, 0);
    session.update(1, { x: 0, y: 0 }, 500);
    session.update(1, { x: 0, y: 0 }, 2100);
    expect(sender.sent.filter((m) => m.t === "ping")).toHaveLength(2);
  });

  it("attaque seulement un monstre vivant", () => {
    const { sender, session } = readySession();
    expect(session.attack("me")).toBe(false);
    expect(session.attack("m1")).toBe(true);
    expect(sender.sent.at(-1)).toEqual({ t: "attack", target: "m1" });
    expect(session.state.target).toBe("m1");
  });

  it("chat : texte nettoyé, vide ignoré", () => {
    const { sender, session } = readySession();
    expect(session.chat("   ")).toBe(false);
    session.chat("  bonjour ");
    expect(sender.sent.at(-1)).toEqual({ t: "chat", text: "bonjour" });
  });
});

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: string[] = [];
  onopen: SocketLike["onopen"] = null;
  onclose: SocketLike["onclose"] = null;
  onerror: SocketLike["onerror"] = null;
  onmessage: SocketLike["onmessage"] = null;
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.readyState = 3;
    this.onclose?.({});
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
}

describe("connexion et reconnexion", () => {
  function setup() {
    const sockets: FakeSocket[] = [];
    const timers: { fn: () => void; ms: number }[] = [];
    const received: unknown[] = [];
    let token: string | undefined;
    const conn = new Connection({
      url: "ws://test",
      hello: () => ({ t: "hello", protocol: PROTOCOL_VERSION, name: "Alix", token }),
      onMessage: (m) => received.push(m),
      createSocket: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      setTimer: (fn, ms) => timers.push({ fn, ms }),
      clearTimer: () => {},
    });
    return { conn, sockets, timers, received, setToken: (t: string) => (token = t) };
  }

  it("envoie hello à l'ouverture et décode les messages", () => {
    const { conn, sockets, received } = setup();
    conn.connect();
    sockets[0]!.open();
    expect(JSON.parse(sockets[0]!.sent[0]!)).toEqual({ t: "hello", protocol: PROTOCOL_VERSION, name: "Alix" });
    sockets[0]!.onmessage?.({ data: JSON.stringify({ t: "chat", from: "a", text: "b" }) });
    sockets[0]!.onmessage?.({ data: "n'importe quoi" });
    expect(received).toEqual([{ t: "chat", from: "a", text: "b" }]);
  });

  it("se reconnecte avec délai croissant et renvoie hello avec le jeton", () => {
    const { conn, sockets, timers, setToken } = setup();
    conn.connect();
    sockets[0]!.open();
    setToken("jeton-1");
    sockets[0]!.close();
    expect(conn.status).toBe("reconnecting");
    expect(timers[0]!.ms).toBe(1000);
    timers[0]!.fn();
    sockets[1]!.close(); // échec de la tentative
    expect(timers[1]!.ms).toBe(2000);
    timers[1]!.fn();
    sockets[2]!.open();
    expect(conn.status).toBe("open");
    expect(JSON.parse(sockets[2]!.sent[0]!).token).toBe("jeton-1");
  });

  it("stop : plus de reconnexion", () => {
    const { conn, sockets, timers } = setup();
    conn.connect();
    sockets[0]!.open();
    conn.stop();
    expect(conn.status).toBe("stopped");
    expect(timers).toHaveLength(0);
    expect(conn.send({ t: "ping", clientTime: 0 })).toBe(false);
  });

  it("délai plafonné", () => {
    expect(reconnectDelay(1)).toBe(1000);
    expect(reconnectDelay(4)).toBe(8000);
    expect(reconnectDelay(20)).toBe(15000);
  });
});
