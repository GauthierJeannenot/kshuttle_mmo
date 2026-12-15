/**
 * Mémorisation locale de la session (nom + jeton), par URL de serveur.
 * Les comptes viendront plus tard (voir NOTES-PROTOCOLE.md).
 */
export interface SavedSession {
  name: string;
  token?: string;
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const keyFor = (serverUrl: string) => `projet-mmo.session.${serverUrl}`;

export function loadSession(store: KeyValueStore, serverUrl: string): SavedSession | null {
  try {
    const raw = store.getItem(keyFor(serverUrl));
    if (!raw) return null;
    const data = JSON.parse(raw) as Partial<SavedSession>;
    if (typeof data.name !== "string") return null;
    return { name: data.name, token: typeof data.token === "string" ? data.token : undefined };
  } catch {
    return null;
  }
}

export function saveSession(store: KeyValueStore, serverUrl: string, session: SavedSession): void {
  try {
    store.setItem(keyFor(serverUrl), JSON.stringify(session));
  } catch {
    // Stockage indisponible (navigation privée…) : on joue sans mémoriser.
  }
}

export function forgetSession(store: KeyValueStore, serverUrl: string): void {
  try {
    store.removeItem(keyFor(serverUrl));
  } catch {
    // ignoré
  }
}
