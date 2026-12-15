# Notes sur le protocole (chantier client)

`shared/protocol.ts` fait foi et n'a pas été modifié. Ce fichier liste ce qui manque au client,
les hypothèses qu'il fait en attendant, et les demandes de changement pour la session de pilotage.

## Hypothèses provisoires du client (à confirmer ou corriger)

Elles sont toutes regroupées dans `src/config.ts` et `src/game/movement.ts`, marquées « HYPOTHÈSE ».

1. **Sémantique de `move`** (validée par le propriétaire comme hypothèse de travail) :
   pendant le déplacement, le client envoie **un `move` par tick serveur** (20 Hz) ; chaque `move`
   vaut **exactement un tick** de déplacement. À l'arrêt, il envoie un `move` de direction nulle
   puis plus rien. Le serveur doit donc consommer **un `move` par tick et par joueur**, dans
   l'ordre des `seq`, avec une petite file d'attente (le client du navigateur est cadencé par
   l'affichage et envoie parfois deux `move` d'un coup).
   `ackSeq` = `seq` du dernier `move` **appliqué** (pas seulement reçu).
2. **Vitesse du joueur** : 4 tuiles/s.
3. **Collisions** : entité = carré de demi-côté 0,3 tuile ; bloquée par les tuiles `1` et les bords
   de zone, **pas par les autres entités** ; axes résolus séparément (on glisse le long des murs).
4. **Repère** : une tuile (i, j) couvre [i, i+1] × [j, j+1] ; `pos` est le centre de l'entité.
5. **`facing`** : angle en radians dans le plan monde, 0 = +x, π/2 = +y (vers le bas de la grille).

## Point d'attention pour le serveur

- **Cadence réelle des ticks** : sous Windows, `setInterval(fn, 50)` tourne nettement plus lentement
  que 20 Hz (résolution des minuteries d'environ 15,6 ms). Le serveur factice a montré qu'un serveur
  plus lent que 20 Hz laisse grossir la file des `move`, qui finit par déborder : intentions perdues et
  corrections visibles chez le client. Il faut une boucle à pas fixe qui rattrape le temps réel (voir
  `dev/mock-server.ts`).

## Demandes de changement du contrat

Par ordre d'importance :

1. **Constantes de simulation partagées** : exporter de `shared/` la vitesse de déplacement, le rayon
   de collision et, idéalement, la fonction de déplacement elle-même (`stepMovement`), pour que client
   et serveur simulent à l'identique. Sans cela, chaque écart se voit comme une correction.
2. **Écrire la sémantique de `move` dans le contrat** (point 1 ci-dessus) : un `move` = un tick,
   consommation d'un `move` par tick, taille de file tolérée, et ce que fait le serveur d'un `move`
   reçu pendant la mort du joueur (le client n'en envoie pas, mais il faut l'acquitter ou l'ignorer).
3. **Comptes joueurs** (décision du propriétaire : comptes dès la V1) : `hello` ne porte qu'un nom
   et un jeton. Il faudra des messages d'authentification, une liste de personnages et un choix de
   personnage, et dire ce que fait le serveur d'un jeton inconnu ou expiré (aujourd'hui le client
   suppose qu'il crée un nouveau personnage et renvoie un nouveau jeton dans `welcome`).
4. **Chat global** (décision du propriétaire) : `chat` est uniquement de zone. Proposer un champ
   `channel: "zone" | "global"` (plus tard `"group"`) dans `chat` client et serveur.
5. **Portée et refus d'attaque** : aucun message ne dit qu'une attaque a été refusée (trop loin,
   cible morte, recharge). Le client ne peut ni l'expliquer ni s'approcher automatiquement. Proposer
   un `event` ou une erreur `attack_refused` avec une raison, et publier la portée d'attaque.
   Ce sera indispensable pour l'auto-combat, qui doit se rapprocher des monstres.
6. **Compétences** : le combat prévu (cible + 4 à 6 compétences, auto-combat côté client) demande
   un message `use_skill` (compétence, cible), la liste des compétences du joueur et leurs temps de
   recharge.
7. **Entités mortes** : préciser si une entité morte reste dans l'instantané (`hp = 0`) ou en
   disparaît. Le client gère les deux, mais l'affichage diffère (corps au sol ou disparition).
8. **Erreurs** : le client se reconnecte après `server_full`, mais pas après `protocol_mismatch`.
   Préciser si le serveur ferme la connexion après une erreur, et ajouter un délai conseillé
   (`retryAfterMs`) pour `server_full` et `rate_limited`.
9. **Limite de débit** : publier la limite de messages par seconde (le client envoie environ
   21 messages par seconde en déplacement : 20 `move` plus les `ping`).
10. **Longueurs maximales** : publier les longueurs maximales du nom (le client impose 2 à 20
    caractères) et d'un message de chat (le client impose 200 caractères).
11. **Instantané par zone d'intérêt** : à quelques dizaines de joueurs, tout envoyer passe. Plus
    tard, il faudra indiquer si l'instantané est filtré par distance (le client gère déjà
    l'apparition et la disparition d'entités).
