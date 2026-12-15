# Client navigateur

Socle technique du client : TypeScript, Vite, rendu **three.js en vue isométrique** (caméra
orthographique), formes simples et couleurs provisoires. Il respecte `shared/protocol.ts`.

## Lancer

Depuis la racine du dépôt, la première fois : `npm install`.

```
cd client
npm run dev        # serveur factice (ws://localhost:8090) + client Vite (http://localhost:5173)
npm run dev:real   # client seul, vers le vrai serveur ws://localhost:8080
npm test           # tests unitaires (Vitest)
npm run build      # vérification des types + build de production
npm run mock       # serveur factice seul (PORT, MOCK_LATENCY_MS configurables)
npm run smoke      # client sans rendu contre le serveur factice : vérifie la prédiction
```

URL du serveur, par ordre de priorité : paramètre d'adresse `?server=ws://hote:port`, variable
`VITE_SERVER_URL` (fichiers `.env*`, voir `.env.mock`), sinon `ws://localhost:8080`.

Pour tester la prédiction avec de la latence : `MOCK_LATENCY_MS=120 npm run mock` (bash) ou
`$env:MOCK_LATENCY_MS='120'; npm run mock` (PowerShell), puis `npm run dev:real -- --mode mock`.

## Commandes en jeu

- ZQSD (AZERTY) / WASD (QWERTY) / flèches : se déplacer. Le haut de l'écran est « haut ».
- Clic sur un monstre : l'attaquer (anneau jaune sur la cible).
- Molette : zoom. Entrée : écrire dans le chat ; Échap : quitter la saisie.

## Organisation

- `src/game/` : logique sans rendu (testée) : déplacement et collisions, prédiction et
  réconciliation, interpolation, état et traitement des messages, boucle d'intentions.
- `src/net/` : WebSocket avec reconnexion automatique, décodage défensif des trames.
- `src/render/` : rendu three.js ; noms, barres de PV et dégâts flottants en HTML superposé.
- `src/ui/` : écran de connexion, chat, bandeau d'état (connexion, latence, erreurs).
- `dev/mock-server.ts` : serveur **factice** qui imite le contrat, pour les essais seulement.
- `dev/smoke.ts` : test de fumée réseau sans rendu.
- `NOTES-PROTOCOLE.md` : hypothèses provisoires et demandes de changement du contrat.

## Principes

- Le client n'envoie que des intentions (`move`, `attack`, `chat`, `ping`).
- Le joueur est prédit localement. À chaque instantané, on repart de la position serveur et on
  rejoue les `move` non acquittés (`seq > ackSeq`) ; un petit écart est lissé, un grand est
  appliqué d'un coup.
- Les autres entités sont affichées 200 ms dans le passé, interpolées entre deux instantanés
  placés sur l'axe du temps serveur (`tick`).
- Le jeton reçu dans `welcome` est gardé dans `localStorage` par URL de serveur, et renvoyé dans
  `hello` (y compris à chaque reconnexion).
