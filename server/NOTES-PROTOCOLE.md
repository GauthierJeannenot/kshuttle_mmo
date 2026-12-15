# Notes sur le protocole (chantier serveur)

`shared/protocol.ts` n'a pas été modifié. Ce document liste ce que le serveur a dû
interpréter faute de précision dans le contrat, et les changements demandés à la session
de pilotage.

## 1. Interprétations retenues (à valider)

| Sujet | Choix du serveur |
|---|---|
| `move` | Commande d'état : la direction reçue s'applique à chaque tick jusqu'au `move` suivant (le client n'a pas à renvoyer en continu). Un `seq` inférieur ou égal au dernier reçu est ignoré. `dir` de norme > 1 (+0,001) est rejeté (`bad_message`) ; sinon il est renormalisé. |
| `ackSeq` | Dernier `move.seq` pris en compte par un tick de simulation avant l'instantané. Vaut 0 tant qu'aucun `move` n'a été reçu. |
| Validation stricte | Tout champ absent, en trop (y compris `token: null`) ou de mauvais type est rejeté avec `bad_message`, sans fermer la connexion. Trame binaire : `bad_message`. Taille max d'une trame : 4 Kio (au-delà, la bibliothèque `ws` ferme la connexion, code 1009). |
| Avant `hello` | Tout autre message reçoit `bad_message`. Sans `hello` sous 10 s, fermeture (4005). Un second `hello` reçoit `bad_message`. Les messages reçus pendant le chargement du personnage (entre `hello` et `welcome`) sont ignorés. |
| `hello.name` | 1 à 16 caractères après suppression des espaces aux bords, sans caractère de contrôle. Pas d'unicité. Ignoré si le jeton retrouve un personnage existant (le nom enregistré est gardé). |
| `hello.token` | Inconnu : un nouveau personnage est créé avec un **nouveau** jeton émis par le serveur (le jeton du client n'est jamais réutilisé). Le serveur ne stocke que l'empreinte SHA-256 du jeton. |
| Double connexion | Le même personnage connecté deux fois : la nouvelle connexion le reprend (position et PV en cours), l'ancienne est fermée avec le code 4003. |
| `attack` | Ne vise que les monstres (pas de PvP). Refus silencieux si cible inexistante, morte, hors de portée (1,5 tuile entre centres) ou pendant la recharge. |
| Riposte | Un monstre frappé poursuit et frappe son dernier agresseur ; il abandonne si la cible meurt, se déconnecte ou s'il s'éloigne de plus de 10 tuiles de son point d'apparition. |
| Mort | L'entité reste dans les instantanés avec `hp = 0` jusqu'à l'événement `respawn` (joueur : 5 s, au point d'apparition de la zone ; monstre : 10 s, à son point d'apparition). Un joueur mort ne bouge pas et n'attaque pas. |
| `event` | Diffusés à tous les joueurs de la zone, au tick où ils se produisent. `damage` a `amount` et `source`, `death` a `source`, `respawn` n'a ni l'un ni l'autre. |
| `facing` | Mis à jour selon la direction de déplacement, et vers la cible lors d'une attaque. |
| Identifiants | Joueur : `p<id du personnage en base>` (stable d'une connexion à l'autre). Monstre : `m<n>` (non stable entre redémarrages). |
| `chat` | Texte nettoyé des espaces aux bords, 1 à 200 caractères, sans caractère de contrôle (donc sans saut de ligne). Diffusé à toute la zone, expéditeur compris. Débit propre : 1 message/s, rafale de 5. |
| Débit | Seau à jetons de 30 messages/s, rafale de 60. Message en trop ignoré, avec au plus une erreur `rate_limited` par seconde. Plus de 200 messages ignorés en 10 s : fermeture (4004). |
| Positions | Arrondies à 0,001 dans les instantanés. Collision : boîte carrée (demi-largeur 0,3 pour un joueur) contre les tuiles ; aucune collision entre entités. |

Codes de fermeture WebSocket utilisés (plage applicative 4000-4999) : 4001 version de protocole,
4002 serveur plein, 4003 connecté ailleurs, 4004 débit excessif, 4005 `hello` non reçu, 4006 arrêt du serveur.

## 2. Demandes de changement du contrat

1. **Module ESM pour `shared/`** : `shared/` n'a pas de `package.json` et la racine n'a pas
   `"type": "module"`, donc `protocol.ts` est formellement en CommonJS pour Node et TypeScript.
   Le serveur contourne avec `moduleResolution: "Bundler"`. Demande : ajouter `"type": "module"`
   au `package.json` racine (ou un `shared/package.json`).
2. **Refus d'action** : aucun message ne dit au client pourquoi une `attack` est ignorée (hors
   de portée, recharge, cible morte). Proposition : `{ t: "action_rejected"; action: "attack"; reason: "out_of_range" | "cooldown" | "invalid_target" }`, ou au minimum documenter le refus silencieux.
3. **Codes de fermeture** : documenter dans le contrat les codes 4001-4006 ci-dessus, en
   particulier 4003 (« connecté ailleurs »), pour que le client ne tente pas de se reconnecter en boucle.
4. **Sémantique de `move` et `ackSeq`** : écrire dans le contrat que `move` est une commande
   d'état (voir plus haut) et ce que signifie exactement `ackSeq`, pour que la prédiction côté
   client se cale dessus.
5. **Instantanés complets** : chaque `snapshot` contient toutes les entités de la zone. Suffisant
   pour quelques dizaines de joueurs ; un jour, prévoir des deltas ou un filtrage par distance.
6. **Échelle de temps** : `pong.serverTime` est en millisecondes Unix (`Date.now()`), à préciser.

## 3. Besoins à venir, issus des réponses du propriétaire

Recueillis directement auprès du propriétaire du projet pendant ce chantier (détail dans les
notes partagées des sessions, fichier `reponses-gameplay-proprietaire.md`). Ils demanderont des
messages nouveaux, à décider par le pilotage :

- **Déplacement vers un point** : cliquer sur la carte de zone déplace le personnage jusqu'au
  point cliqué. Il faut un message du type `{ t: "move_to"; pos: Vec2 }` et une recherche de
  chemin côté serveur.
- **Auto-combat exécuté par le serveur** : le client envoie sa configuration (ordre des
  compétences, conditions, cible survolée prioritaire) et le serveur joue à sa place quand le
  joueur ne bouge pas. Il faut des messages de configuration et de focus de cible.
- **Monstres tagués** au premier qui frappe (XP et butin pour lui ou son groupe seulement, les
  autres peuvent quand même frapper) : il faut exposer le tag dans `EntityState`.
- **Comptes e-mail** à la place du seul jeton : authentification à définir.
- **Canaux de chat** zone, groupe, global, privé : `chat` doit porter un canal et un destinataire.
- Récolte (automatisable), groupes de 3, `zone_change` entre zones reliées.
