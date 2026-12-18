/**
 * Administration des comptes joueurs, en ligne de commande (pas d'inscription par le site).
 *
 * Sur le VPS, passer par `deploy/account.sh` (qui lance ce fichier dans le conteneur du serveur) :
 *   ./deploy/account.sh create <nom>      crée un compte (mot de passe demandé, ou généré si laissé vide)
 *   ./deploy/account.sh password <nom>    remplace le mot de passe (oubli) et déconnecte le compte partout
 *   ./deploy/account.sh list              liste les comptes et leur personnage
 *   ./deploy/account.sh delete <nom>      supprime le compte et son personnage (définitif)
 *
 * En local : `npm run account -- <commande>` dans `server/` (DATABASE_URL lue depuis `.env`).
 *
 * Le mot de passe est saisi sans écho et n'est jamais passé en argument (il finirait dans
 * l'historique du shell) ni écrit dans un journal. Sans terminal, il est lu sur l'entrée standard.
 */

import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { hashPassword, normalizeUsername, passwordProblem, USERNAME_MAX, USERNAME_MIN } from "./passwords.ts";
import { PgCharacterStore } from "./persistence.ts";

const USAGE = `Utilisation :
  create <nom>      crée un compte (mot de passe demandé ; laisser vide pour en générer un)
  password <nom>    remplace le mot de passe d'un compte et ferme ses sessions
  list              liste les comptes
  delete <nom>      supprime un compte et son personnage (définitif)

Nom de compte : ${USERNAME_MIN} à ${USERNAME_MAX} caractères parmi a-z, 0-9, « - » et « _ ».`;

class UsageError extends Error {}

/** Lit une ligne sans l'afficher (terminal), ou une ligne de l'entrée standard (redirection). */
function readSecret(prompt: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    return new Promise((resolve) => {
      const rl = createInterface({ input: stdin });
      let done = false;
      rl.once("line", (line) => {
        done = true;
        rl.close();
        resolve(line);
      });
      rl.once("close", () => {
        if (!done) resolve("");
      });
    });
  }
  process.stdout.write(prompt);
  return new Promise((resolve, reject) => {
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const finish = (err?: Error) => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      process.stdout.write("\n");
      if (err) reject(err);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") return finish();
        if (ch === "\u0003") return finish(new UsageError("annulé"));
        if (ch === "\u007f" || ch === "\b") value = [...value].slice(0, -1).join("");
        else if (ch >= " ") value += ch;
      }
    };
    stdin.on("data", onData);
  });
}

/** Demande un mot de passe deux fois ; vide = mot de passe généré, affiché une seule fois. */
async function askPassword(): Promise<{ password: string; generated: boolean }> {
  const first = await readSecret("Mot de passe (vide pour en générer un) : ");
  if (first === "") return { password: randomBytes(12).toString("base64url"), generated: true };
  const problem = passwordProblem(first);
  if (problem) throw new UsageError(problem);
  if (process.stdin.isTTY && (await readSecret("Confirmer le mot de passe : ")) !== first) {
    throw new UsageError("les deux saisies diffèrent");
  }
  return { password: first, generated: false };
}

function usernameArg(raw: string | undefined): string {
  const username = normalizeUsername(raw);
  if (!username) throw new UsageError(`nom de compte invalide : ${raw ?? "(absent)"}\n\n${USAGE}`);
  return username;
}

function formatDate(d: Date | null): string {
  return d ? d.toISOString().slice(0, 16).replace("T", " ") : "jamais";
}

async function run(store: PgCharacterStore, args: string[]): Promise<void> {
  const [command, name] = args;
  switch (command) {
    case "create": {
      const username = usernameArg(name);
      if (await store.findAccountId(username)) throw new UsageError(`le compte « ${username} » existe déjà`);
      const { password, generated } = await askPassword();
      const id = await store.createAccount(username, await hashPassword(password));
      if (id === null) throw new UsageError(`le compte « ${username} » existe déjà`);
      console.log(`Compte « ${username} » créé.`);
      if (generated) console.log(`Mot de passe généré (à transmettre au joueur, il ne sera plus affiché) : ${password}`);
      return;
    }
    case "password": {
      const username = usernameArg(name);
      const id = await store.findAccountId(username);
      if (id === null) throw new UsageError(`aucun compte « ${username} »`);
      const { password, generated } = await askPassword();
      await store.setPassword(id, await hashPassword(password), null);
      console.log(`Mot de passe de « ${username} » remplacé ; ses sessions sont fermées.`);
      if (generated) console.log(`Nouveau mot de passe (il ne sera plus affiché) : ${password}`);
      return;
    }
    case "list": {
      const accounts = await store.listAccounts();
      if (accounts.length === 0) {
        console.log("Aucun compte.");
        return;
      }
      for (const a of accounts) {
        const character = a.character ? `${a.character.name} (niv. ${a.character.level})` : "pas de personnage";
        const locked = a.lockedUntil && a.lockedUntil > new Date() ? `  [bloqué jusqu'à ${formatDate(a.lockedUntil)} UTC]` : "";
        console.log(`${a.username.padEnd(USERNAME_MAX)}  ${character.padEnd(28)}  dernière connexion : ${formatDate(a.lastLoginAt)}${locked}`);
      }
      return;
    }
    case "delete": {
      const username = usernameArg(name);
      if (!(await store.findAccountId(username))) throw new UsageError(`aucun compte « ${username} »`);
      if (!process.stdin.isTTY) throw new UsageError("suppression à confirmer dans un terminal");
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const answer = await new Promise<string>((resolve) => rl.question(`Retape « ${username} » pour supprimer le compte et son personnage : `, resolve));
      rl.close();
      if (answer.trim().toLowerCase() !== username) throw new UsageError("suppression annulée");
      await store.deleteAccount(username);
      console.log(`Compte « ${username} » supprimé. (Si le joueur était en jeu, redémarrer le serveur.)`);
      return;
    }
    default:
      throw new UsageError(USAGE);
  }
}

if (existsSync(".env")) process.loadEnvFile(".env");
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL manquante.");
  process.exit(1);
}

const store = await PgCharacterStore.connect(databaseUrl);
let code = 0;
try {
  await run(store, process.argv.slice(2));
} catch (err) {
  console.error(err instanceof UsageError ? err.message : err);
  code = 1;
} finally {
  await store.close();
}
process.exit(code);
