/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL WebSocket du serveur (voir `.env.mock`). */
  readonly VITE_SERVER_URL?: string;
}
