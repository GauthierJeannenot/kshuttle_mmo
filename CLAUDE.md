# kshuttle_mmo

MMORPG léger original, jouable dans le navigateur, monde partagé (dizaines de joueurs).

Document de pilotage : https://claude.ai/artifact/FcFgRXNFVrteWU8EFL2onF

## Structure

- `shared/` : contrat de protocole (`protocol.ts`) partagé par le client et le serveur.
- `server/` : serveur Node.js + TypeScript, WebSocket, fait autorité. Persistance PostgreSQL dans Docker (`npm run db:up` dans `server/`).
- `client/` : client navigateur TypeScript (Vite, three.js en caméra orthographique isométrique). `npm run dev` lance un serveur factice, `npm run dev:real` vise le vrai serveur.

## Règles

1. Une session par chantier, sur sa propre branche (nommée par l'app). Ne pas toucher aux dossiers d'un autre chantier.
2. `shared/protocol.ts` fait foi et n'est modifié que par la session de pilotage. Besoin d'un changement : le demander.
3. Le serveur fait autorité : le client n'envoie que des intentions, jamais un résultat.
4. Pas de fusion dans `main` sans accord du propriétaire du projet.
5. Ragnarok Online 1 sert de référence d'équilibrage : ses mécaniques et ses chiffres (stats de monstres, courbes) peuvent être repris tels quels. Les noms, textes, visuels et fichiers restent les nôtres, dans l'univers nordique : pas de créations propres à Ragnarok (Elunium, Oridecon, Prontera, Emperium, Poring, Rune-Midgard, etc.).
6. Langue : code et identifiants en anglais, commentaires et documentation en français.
