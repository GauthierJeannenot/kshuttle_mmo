/**
 * Point d'entrée du client : écran de connexion, puis boucle de jeu.
 */
import { PROTOCOL_VERSION } from "../../shared/protocol";
import { resolveServerUrl } from "./config";
import { KeyboardInput } from "./game/input";
import { GameSession } from "./game/session";
import { Connection } from "./net/connection";
import { Renderer } from "./render/renderer";
import { forgetSession, loadSession, saveSession } from "./storage";
import { ChatWindow } from "./ui/chat";
import { Hud } from "./ui/hud";
import { showLogin } from "./ui/login";
import "./style.css";

const serverUrl = resolveServerUrl(window.location.search, import.meta.env.VITE_SERVER_URL);
const app = document.getElementById("app")!;

async function start(): Promise<void> {
  const saved = loadSession(localStorage, serverUrl);
  const login = await showLogin(app, {
    serverUrl,
    savedName: saved?.name,
    hasToken: !!saved?.token,
  });
  if (login.fresh) forgetSession(localStorage, serverUrl);
  let token = login.fresh ? undefined : saved?.token;
  saveSession(localStorage, serverUrl, { name: login.name, token });

  const view = document.createElement("div");
  view.className = "game";
  app.appendChild(view);
  const renderer = new Renderer(view);
  const hud = new Hud(app);
  const keyboard = new KeyboardInput();
  keyboard.attach(window);

  let renderedZone: string | null = null;
  let session!: GameSession;

  const connection = new Connection({
    url: serverUrl,
    hello: () => ({ t: "hello", protocol: PROTOCOL_VERSION, name: login.name, token }),
    onMessage: (msg) => session.onMessage(msg, performance.now()),
    onBadFrame: (raw) => console.warn("Trame serveur illisible ignorée :", raw.slice(0, 200)),
    onStatus: (status, detail) => {
      hud.setStatus(status, detail);
      if (status === "open") hud.hideBanner();
      if (status === "reconnecting") {
        session?.onDisconnected();
        hud.setLatency(null);
        hud.showBanner("Connexion perdue, reconnexion en cours…", "warn");
      }
    },
  });

  session = new GameSession(connection, {
    onToken: (t) => {
      token = t;
      saveSession(localStorage, serverUrl, { name: login.name, token: t });
    },
    onError: (code, message) => {
      switch (code) {
        case "protocol_mismatch":
          connection.stop("version incompatible");
          hud.showBanner(`Version du client incompatible avec le serveur : ${message}`, "error", undefined, {
            label: "Recharger",
            run: () => window.location.reload(),
          });
          break;
        case "server_full":
          hud.showBanner("Serveur plein, nouvel essai automatique…", "warn");
          break;
        case "rate_limited":
          hud.showBanner("Trop de messages envoyés, ralentissez.", "warn", 3000);
          break;
        case "bad_message":
          console.warn("Le serveur a refusé un message :", message);
          break;
      }
    },
  });

  const chat = new ChatWindow(app, (text) => session.chat(text));
  session.state.pushChat({ from: "Jeu", text: `Bienvenue, ${login.name}.`, system: true });

  // Souris : clic sur un monstre = attaquer ; survol = curseur.
  const isMonster = (kind: string) => kind === "monster";
  renderer.renderer.domElement.addEventListener("click", (e) => {
    const id = renderer.pick(e.clientX, e.clientY, isMonster);
    if (id) session.attack(id);
  });
  renderer.renderer.domElement.addEventListener("mousemove", (e) => {
    const id = renderer.pick(e.clientX, e.clientY, isMonster);
    renderer.renderer.domElement.style.cursor = id && !session.state.isDead(id) ? "crosshair" : "default";
  });
  renderer.renderer.domElement.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      renderer.zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
    },
    { passive: false },
  );
  window.addEventListener("resize", () => renderer.resize());

  connection.connect();

  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(250, now - last);
    last = now;
    session.update(dt, keyboard.worldDir(), now);
    const s = session.state;
    if (s.zone && s.zone.id !== renderedZone) {
      renderer.setZone(s.zone);
      renderedZone = s.zone.id;
    }
    renderer.render({
      entities: s.renderEntities(now),
      you: s.you,
      target: s.target,
      isDead: (id) => s.isDead(id),
      floaters: s.floaters,
      now,
    });
    hud.setLatency(s.latency.smoothedRtt);
    chat.update(s.chat);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

start().catch((err) => {
  console.error(err);
  app.textContent = `Erreur au démarrage du client : ${String(err)}`;
});
