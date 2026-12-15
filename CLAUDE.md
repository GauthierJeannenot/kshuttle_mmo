# Projet MMO (nom à définir)

MMORPG léger original, jouable dans le navigateur, monde partagé (dizaines de joueurs).

Document de pilotage : https://claude.ai/artifact/FcFgRXNFVrteWU8EFL2onF

## Structure

- `shared/` : contrat de protocole (`protocol.ts`) partagé par le client et le serveur.
- `server/` : serveur Node.js + TypeScript, WebSocket, fait autorité.
- `client/` : client navigateur TypeScript (Vite, canvas).

## Règles

1. Une session par chantier, sur sa branche `chantier/<nom>`. Ne pas toucher aux dossiers d'un autre chantier.
2. `shared/protocol.ts` fait foi et n'est modifié que par la session de pilotage. Besoin d'un changement : le demander.
3. Le serveur fait autorité : le client n'envoie que des intentions, jamais un résultat.
4. Pas de fusion dans `main` sans accord du propriétaire du projet.
5. Originalité : aucun contenu, protocole, donnée ou fichier d'un jeu existant (Ragnarok compris) n'entre dans ce dépôt.
6. Langue : code et identifiants en anglais, commentaires et documentation en français.
