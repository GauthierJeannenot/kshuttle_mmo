# Client navigateur

Client de la « boucle de base » : TypeScript, Vite, rendu **three.js en vue isométrique** (caméra
orthographique), formes simples et couleurs provisoires. Il respecte le contrat v2
(`shared/protocol.ts`) et prédit le déplacement avec la simulation partagée (`shared/simulation.ts`).

## Lancer

Depuis la racine du dépôt, la première fois : `npm install`.

```
cd client
npm run dev        # serveur factice (ws://localhost:8090) + client Vite (http://localhost:5173)
npm run dev:real   # client seul, vers le vrai serveur ws://localhost:8080
npm test           # tests unitaires (Vitest)
npm run typecheck  # vérification des types
npm run build      # vérification des types + build de production
npm run mock       # serveur factice seul
npm run smoke      # client sans rendu contre le serveur factice : prédiction puis auto-combat
npm run e2e        # navigateur sans affichage (Playwright) contre le vrai serveur, voir plus bas
npm run e2e:report # tableau Markdown des observables du dernier `npm run e2e`
```

Test de bout en bout (`e2e/`, `playwright.config.ts`) : un nouveau personnage niveau 1 apparaît
à Askheimr, prend les quêtes du jour chez Sigrún, et l'automatisation les fait jusqu'au rendu.
Il faut PostgreSQL (`npm run db:up` dans `server/`, ou `DATABASE_URL`) ; Playwright démarre seul
le serveur de jeu (port 8091) et Vite (port 5174). La première fois : `npx playwright install chromium`.
Rien n'est accéléré : les quêtes gardent leur calibrage (~10 min chacune), compter 25 à 45 minutes.
Ces tests tournent chaque nuit sauf le dimanche, à 3 h, heure de Paris (workflow « Nuit », `.github/workflows/nightly.yml`,
aussi lançable à la main depuis l'onglet Actions), pas sur les PR : ils portent l'étiquette `@nuit`.
Les tests courts (sans `@nuit`, ex. `e2e/itemisation.spec.ts`) tournent sur chaque PR :
`npm run e2e -- --grep-invert @nuit`. Chaque parcours écrit ses observables
(durée, temps hors de la ville, victoires/min, XP/min, monnaie, morts, potions, PV minimum, temps par
quête) dans `e2e-report/<parcours>.json`, repris en tableau dans le résumé de la tâche.

URL du serveur, par ordre de priorité : paramètre d'adresse `?server=ws://hote:port`, variable
`VITE_SERVER_URL` (fichiers `.env*`, voir `.env.mock`), sinon `ws://localhost:8080`.

Variables du serveur factice : `PORT`, `MOCK_LATENCY_MS` (latence dans chaque sens),
`MOCK_ROLE` (`guardian` par défaut, `striker`, `support`), `MOCK_MAX_PLAYERS` (30),
`MOCK_BOT=0` (sans le compagnon factice qui chasse seul). En PowerShell :
`$env:MOCK_LATENCY_MS='120'; npm run mock`, puis `npm run dev:real -- --mode mock`.

## Commandes en jeu

- ZQSD (AZERTY) / WASD (QWERTY) / flèches : se déplacer. Le haut de l'écran est « haut ».
  Toute touche de déplacement reprend la main sur l'auto-combat et sur un trajet en cours.
- **1 à 6** ou clic sur la barre : compétences (sur le monstre sélectionné, sinon survolé, sinon
  le plus proche à portée). Recharges et verrouillage par niveau visibles sur la barre.
- **Bouton Auto** (ou X) : active ou coupe l'auto-combat. **Clic droit** : réglages (ordre des
  compétences par glisser-déposer ou flèches, monstres à chasser, potion automatique).
- **Puces « Chasser »** au-dessus de la barre : choisir en un clic les types de monstres chassés.
- Survol d'un monstre : cible prioritaire de l'auto-combat (anneau blanc). Clic : sélection
  (anneau jaune), prioritaire quand la souris n'est sur aucun monstre. Échap : désélectionner.
- **Mini-carte** (en haut à droite) ou carte agrandie (**M**) : cliquer pour s'y rendre.
- **C** : personnage et répartition des points. **I** : inventaire et équipement (clic pour
  équiper ou retirer). Entrée : chat (onglets Zone et Global, Tab pour changer pendant la saisie).
- Molette : zoom. Échap : fermer la fenêtre ouverte.

Les monstres attribués à un autre joueur sont ternes et portent la mention « à *nom* » : ni XP
ni butin pour vous.

## Organisation

- `src/game/` : logique sans rendu (testée) : prédiction et réconciliation, interpolation, état et
  traitement des messages, boucle d'intentions, auto-combat, focus, compétences, inventaire,
  textes et limites, horloge serveur, carte.
- `src/net/` : WebSocket avec reconnexion selon les codes de fermeture, décodage défensif.
- `src/render/` : rendu three.js ; noms, barres de PV et textes flottants en HTML superposé.
  Personnages animés par classe de départ dans `render/character-manifest.ts` (GLB avec squelette
  et clips `Idle`, `Walk`, `Attack`, `Hit`, `Death`, dans `public/models/characters/`) ; une
  classe sans modèle garde sa forme simple.
- `src/ui/` : connexion, cadre du joueur, barre de combat, réglages d'auto-combat, cartes,
  personnage, inventaire, notifications, chat, bandeau d'état.
- `dev/mock-server.ts` et `dev/mock/` : serveur **factice** (contenu inventé, provisoire) qui imite
  le contrat v2 : auto-combat, compétences, XP, butin, paliers de chasse simplifiés, validation
  stricte, débits et codes de fermeture. Pour les essais seulement.
- `dev/smoke.ts` : test de fumée réseau sans rendu.
- `e2e/` : tests de bout en bout dans un vrai navigateur (Playwright).
- `NOTES-PROTOCOLE.md` : interprétations du contrat et demandes de changement.

## Principes

- Le client n'envoie que des intentions ; le serveur exécute le combat, y compris automatique.
- Le joueur est prédit localement avec `stepMovement` (la même fonction que le serveur) quand il se
  déplace au clavier ; quand le serveur le déplace (auto-combat, `move_to`), il est interpolé
  comme les autres entités. Les passages d'un mode à l'autre sont lissés.
- Les autres entités sont affichées 200 ms dans le passé, interpolées entre deux instantanés.
- Les réglages d'auto-combat s'affichent dès le clic et sont confirmés par le `self` suivant.
- Le jeton reçu dans `welcome` est gardé dans `localStorage` par URL de serveur, et renvoyé dans
  `hello` (y compris à chaque reconnexion).
