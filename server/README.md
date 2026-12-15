# Serveur

Serveur de jeu Node.js 24 + TypeScript, WebSocket, qui fait autorité. Il suit le contrat v2
(`shared/protocol.ts`, `shared/simulation.ts`) ; ses interprétations et ses demandes de
changement du contrat sont dans [NOTES-PROTOCOLE.md](NOTES-PROTOCOLE.md).

Trois zones reliées par des portes : Járnviðr, le Bois de Fer (niveaux 1 à 10), Hrímheiðr, la
Lande de givre (10 à 20) et Niðafjöll, les Monts sombres (20 à 30), chacune avec trois types de
monstres, 4 compétences par rôle, combat automatique exécuté par le serveur, XP et niveaux,
points d'attributs, butin, inventaire et équipement, le tout sauvegardé dans PostgreSQL.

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

Le serveur écoute sur `ws://localhost:8080` (variable `PORT` pour changer) et applique les
migrations de la base au démarrage. `npm run db:down` arrête la base.

## Scripts

| Script | Rôle |
|---|---|
| `npm run dev` | Serveur avec rechargement automatique (tsx watch). |
| `npm run build` puis `npm start` | Compilation dans `dist/` puis exécution. |
| `npm run typecheck` | Vérification des types. |
| `npm test` | Tous les tests. Ceux de PostgreSQL ne tournent que si `TEST_DATABASE_URL` est défini (par ex. `postgres://mmo:mmo@localhost:5432/mmo`). |
| `npm run balance` | Simule un joueur seul en auto-combat pour chaque rôle et chaque zone et affiche le temps pour atteindre chaque niveau (`npm run balance -- hrím` pour une seule zone). |

## Organisation

| Fichier | Rôle |
|---|---|
| `src/main.ts` | Point d'entrée : environnement, base, démarrage, arrêt propre. |
| `src/gateway.ts` | WebSocket : poignée de main, validation, débit, boucle à pas fixe, diffusion, sauvegardes. |
| `src/validate.ts` | Validation stricte des messages entrants (forme seulement). |
| `src/world.ts` | Simulation : file des `move`, `move_to`, compétences, auto-combat, monstres, attribution, XP, butin. |
| `src/character.ts` | Règles pures du personnage : stats dérivées, XP, points, inventaire, équipement. |
| `src/pathfinding.ts` | Recherche de chemin A* sur la grille, lissage. |
| `src/zone.ts` | Construction d'une zone depuis son plan textuel. |
| `src/persistence.ts` | Personnages et objets dans PostgreSQL (jeton stocké sous forme d'empreinte). |
| `src/migrations.ts` | Migrations du schéma, appliquées au démarrage. |
| `src/config.ts` | Réglages techniques (délais, repos, régénération, recherche de chemin). |
| `src/content/` | **Contenu de jeu**, un fichier par sorte : `zones.ts` (plans), `monsters.ts`, `items.ts`, `loot.ts`, `skills.ts`, `progression.ts` (courbe d'XP, stats par rôle). |

## Ajouter du contenu

- **Monstre** : une entrée dans `content/monsters.ts`, sa table dans `content/loot.ts`, une lettre
  dans `spawns` d'une zone et cette lettre sur le plan.
- **Objet** : une entrée dans `content/items.ts`, puis le référencer dans une table de butin.
- **Compétence** : une entrée dans `content/skills.ts` (rôle, niveau, portée, recharge, effet).
- **Zone** : une entrée dans `content/zones.ts` (plan rectangulaire, `P` = apparition des joueurs,
  chiffres = portes vers d'autres zones, déclarées dans `gates` des deux côtés).
- Les tests de `test/zone.test.ts` vérifient plans, accessibilité des monstres et tables de butin ;
  `test/balance.test.ts` vérifie le rythme de progression.
