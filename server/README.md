# Serveur

Serveur de jeu Node.js 24 + TypeScript, WebSocket, qui fait autorité. Il suit
`shared/protocol.ts` ; ses interprétations du contrat sont dans [NOTES-PROTOCOLE.md](NOTES-PROTOCOLE.md).

## Prérequis

- Node.js 24 ou plus.
- Docker (pour PostgreSQL). **Le serveur ne démarre pas sans base.**

## Lancer

Depuis la racine du dépôt : `npm install`. Puis, dans `server/` :

```powershell
npm run db:up
```

```powershell
Copy-Item .env.example .env
```

```powershell
npm run dev
```

Le serveur écoute sur `ws://localhost:8080` (variable `PORT` pour changer). `npm run db:down` arrête la base.

## Scripts

| Script | Rôle |
|---|---|
| `npm run dev` | Serveur avec rechargement automatique (tsx watch). |
| `npm run build` puis `npm start` | Compilation dans `dist/` puis exécution. |
| `npm run typecheck` | Vérification des types. |
| `npm test` | Tests (validation, collisions, combat, intégration WebSocket). Le test PostgreSQL ne tourne que si `TEST_DATABASE_URL` est défini. |

## Organisation

| Fichier | Rôle |
|---|---|
| `src/config.ts` | Toutes les valeurs de réglage (vitesses, PV, dégâts, portées, délais, débits). |
| `src/main.ts` | Point d'entrée : environnement, base, démarrage, arrêt propre. |
| `src/gateway.ts` | WebSocket : poignée de main, validation, limitation de débit, boucle de ticks, diffusion. |
| `src/validate.ts` | Validation stricte des messages entrants. |
| `src/world.ts` | Simulation : déplacements, monstres (errance, riposte), combat, mort, réapparition. |
| `src/zone.ts` | Zone d'essai (plan textuel) et collisions contre les tuiles. |
| `src/persistence.ts` | Personnages dans PostgreSQL (jeton stocké sous forme d'empreinte). |
| `src/rateLimit.ts` | Seau à jetons. |
