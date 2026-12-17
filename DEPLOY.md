# Héberger kshuttle_mmo sur un VPS

Guide pas à pas pour mettre le jeu en ligne sur un VPS Ubuntu (testé pour un VPS OVH,
2 vCores, 4 Go, Ubuntu 26.04), avec un nom de domaine et HTTPS automatique.

## Ce qui tourne sur le VPS

Tout est dans Docker, décrit par [`deploy/docker-compose.yml`](deploy/docker-compose.yml) :

| Conteneur | Rôle | Exposé sur Internet |
|---|---|---|
| `web` | Caddy : obtient et renouvelle le certificat HTTPS (Let's Encrypt), sert le client, relaie `/ws` vers le serveur | ports 80 et 443 |
| `server` | Serveur de jeu Node.js (WebSocket), applique les migrations au démarrage | non |
| `db` | PostgreSQL 17, données dans le volume Docker `kshuttle_pgdata` | non |

Les joueurs ouvrent `https://<ton domaine>/`, le client se connecte à `wss://<ton domaine>/ws`.

Chaque fusion dans `main` dont la CI est verte déclenche le workflow
[`Déploiement`](.github/workflows/deploy.yml), qui lance [`deploy/deploy.sh`](deploy/deploy.sh) sur le
VPS par SSH : récupération de `main`, reconstruction des images, redémarrage. Les joueurs connectés
sont déconnectés quelques secondes puis peuvent se reconnecter (leurs personnages sont sauvegardés à
l'arrêt du serveur).

> Ne colle jamais un mot de passe, une clé privée ou le contenu de `deploy/.env` dans un chat, un
> ticket ou un commit. Les secrets vont uniquement dans `deploy/.env` sur le VPS et dans les secrets
> GitHub.

Les commandes notées *PC* se tapent dans PowerShell sur ton ordinateur, celles notées *VPS* dans
la session SSH.

## 1. DNS : faire pointer le domaine vers le VPS

Dans l'espace client OVH : **Web Cloud > Noms de domaine > ton domaine > Zone DNS > Ajouter une
entrée**, type **A** :

- Sous-domaine : par exemple `jeu` (pour `jeu.mondomaine.fr`), ou vide pour le domaine nu.
- Cible : l'adresse IPv4 du VPS (visible dans **Bare Metal Cloud > VPS > ton VPS**).

Si le VPS a une IPv6, ajoute aussi une entrée **AAAA** vers elle. La propagation prend de quelques
minutes à une heure. Vérification (*PC*) :

```powershell
Resolve-DnsName jeu.mondomaine.fr
```

## 2. Préparer le VPS

Connexion (*PC*), avec l'utilisateur et l'IP reçus par e-mail d'OVH (souvent `ubuntu`) :

```powershell
ssh ubuntu@<ip-du-vps>
```

Mises à jour et pare-feu (*VPS*). Le port 22 doit rester ouvert avant d'activer le pare-feu :

```bash
sudo apt update && sudo apt full-upgrade -y
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw enable
```

Si le pare-feu réseau OVH est activé (**VPS > Réseau > Firewall**), y autoriser aussi 22, 80 et 443.

Installer Docker (*VPS*), méthode officielle : <https://docs.docker.com/engine/install/ubuntu/>.
Le script de commodité fait la même chose en une ligne :

```bash
curl -fsSL https://get.docker.com | sudo sh
```

Créer un utilisateur dédié au jeu, membre du groupe `docker` (*VPS*) :

```bash
sudo adduser --disabled-password --gecos "" kshuttle
sudo usermod -aG docker kshuttle
```

## 3. Installer le jeu

(*VPS*)

```bash
sudo -iu kshuttle
git clone https://github.com/GauthierJeannenot/kshuttle_mmo.git
cd kshuttle_mmo
cp deploy/.env.example deploy/.env
openssl rand -hex 24
nano deploy/.env
```

Dans `deploy/.env`, remplir :

- `DOMAIN` : ton domaine, sans `https://` (par exemple `jeu.mondomaine.fr`).
- `ACME_EMAIL` : ton adresse, pour les avis de Let's Encrypt.
- `POSTGRES_PASSWORD` : la valeur affichée par `openssl rand -hex 24`.
- `GOOGLE_CLIENT_ID` : l'identifiant client OAuth Google (voir « Connexion Google » ci-dessous).

Le mot de passe de la base est fixé à sa création : le changer ensuite dans `.env` ne suffit pas
(il faudrait aussi le changer dans PostgreSQL).

Premier lancement (*VPS*, compter quelques minutes pour la construction) :

```bash
./deploy/deploy.sh
```

Ouvre `https://<ton domaine>/` : le jeu doit s'afficher avec un cadenas. Si le certificat ne vient
pas, voir les journaux de `web` (section 5) : le plus souvent le DNS ne pointe pas encore vers le VPS
ou le port 80 est fermé.

## 4. Déploiement automatique depuis GitHub

### 4.1 Clé SSH dédiée au déploiement

Sur ton PC (*PC*), créer une paire de clés réservée à GitHub Actions, sans phrase de passe :

```powershell
ssh-keygen -t ed25519 -f $HOME\.ssh\kshuttle_deploy -N '""' -C "github-deploy"
Get-Content $HOME\.ssh\kshuttle_deploy.pub
```

Sur le VPS (*VPS*, en `kshuttle`), autoriser cette clé **pour la seule commande de déploiement** :
même volée, elle ne donne pas de shell. Remplacer `<clé publique>` par la ligne affichée
ci-dessus (`ssh-ed25519 AAAA... github-deploy`) :

```bash
mkdir -p ~/.ssh && chmod 700 ~/.ssh
echo 'command="cd ~/kshuttle_mmo && ./deploy/deploy.sh",no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty <clé publique>' >> ~/.ssh/authorized_keys
chmod 600 ~/.ssh/authorized_keys
```

Test depuis le PC (*PC*) : la commande doit lancer un déploiement puis rendre la main.

```powershell
ssh -i $HOME\.ssh\kshuttle_deploy kshuttle@jeu.mondomaine.fr
```

Empreinte du serveur, pour que GitHub vérifie qu'il parle bien à ton VPS (*PC*) :

```powershell
ssh-keyscan jeu.mondomaine.fr
```

### 4.2 Secrets et variables GitHub

Sur GitHub : **Settings > Secrets and variables > Actions**.

Onglet **Secrets**, bouton **New repository secret** :

| Nom | Valeur |
|---|---|
| `VPS_HOST` | ton domaine (ou l'IP du VPS) |
| `VPS_USER` | `kshuttle` |
| `VPS_SSH_KEY` | le contenu complet du fichier `kshuttle_deploy` (clé **privée**, de `-----BEGIN` à `END-----`) |
| `VPS_KNOWN_HOSTS` | la sortie complète de `ssh-keyscan` |

Pour copier la clé privée sans l'afficher (*PC*) : `Get-Content $HOME\.ssh\kshuttle_deploy -Raw | Set-Clipboard`,
puis coller dans GitHub.

Onglet **Variables**, bouton **New repository variable** :

| Nom | Valeur |
|---|---|
| `DEPLOY_ENABLED` | `true` (tant qu'elle n'existe pas, le workflow ne fait rien) |
| `DEPLOY_PATH` | facultatif, `kshuttle_mmo` par défaut (chemin du clone depuis le dossier de `kshuttle`) |

Essai : **Actions > Déploiement > Run workflow**. Ensuite, chaque fusion dans `main` avec CI verte
est mise en ligne automatiquement. Pour suspendre les déploiements, passer `DEPLOY_ENABLED` à
`false`.

## 5. Exploitation courante

(*VPS*, en `kshuttle`, dans `~/kshuttle_mmo`.) Raccourci pratique :

```bash
alias kc='docker compose -f deploy/docker-compose.yml --env-file deploy/.env'
```

| Besoin | Commande |
|---|---|
| État des conteneurs | `kc ps` |
| Journaux du serveur de jeu | `kc logs -f server` |
| Journaux de Caddy (certificat) | `kc logs -f web` |
| Redémarrer le serveur de jeu | `kc restart server` |
| Tout arrêter | `kc down` (les données restent dans le volume) |
| Redéployer à la main | `./deploy/deploy.sh` |
| Console PostgreSQL | `kc exec db psql -U mmo` |

`kc down -v` **efface la base** (volumes) : ne pas l'utiliser en production.

### Copie ponctuelle de la base

Pas de sauvegarde automatique. Pour une copie manuelle, par exemple avant une fusion qui ajoute une
migration (*VPS*) :

```bash
kc exec -T db pg_dump -U mmo --no-owner mmo | gzip > ~/mmo-$(date +%F).sql.gz
```

Restauration dans une base vide (serveur arrêté pendant l'opération) :

```bash
kc stop server
kc exec -T db psql -U mmo -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
gunzip -c ~/mmo-AAAA-MM-JJ.sql.gz | kc exec -T db psql -U mmo
kc start server
```

## Connexion Google

Le jeu utilise le bouton officiel « Se connecter avec Google » (Google Identity Services) : le
navigateur reçoit de Google une preuve d'identité signée, que le serveur vérifie. Seul l'identifiant
client est nécessaire, et il est public : **aucun secret client** n'est à créer ni à stocker.

Dans la [console Google Cloud](https://console.cloud.google.com/) :

1. Créer un projet (menu de sélection du projet en haut, **Nouveau projet**), par exemple `kmmorpg`.
2. **Google Auth Platform > Branding** (écran de consentement) : nom de l'application, adresse
   e-mail d'assistance, logo facultatif. **Domaines autorisés** : `kmmorpg.fr`. Lien de la page
   d'accueil : `https://kmmorpg.fr/`. Enregistrer.
3. **Audience** : type **Externe**, puis **Publier l'application** (statut « En production »). Les
   seules données demandées (identifiant, e-mail, profil) ne demandent pas de validation par Google.
   En statut « Test », seuls les comptes listés comme testeurs pourraient se connecter.
4. **Clients > Créer un client** : type **Application Web**, nom au choix.
   - **Origines JavaScript autorisées** : `https://kmmorpg.fr` (pour le développement local, ajouter
     aussi `http://localhost` et `http://localhost:5173`).
   - **URI de redirection autorisés** : rien (le bouton passe par une fenêtre surgissante).
5. Copier l'**ID client** (`….apps.googleusercontent.com`) et le mettre dans `deploy/.env` sur le
   VPS : `GOOGLE_CLIENT_ID=…`, puis relancer `./deploy/deploy.sh`.

Vérification : `curl -s https://kmmorpg.fr/api/config` doit renvoyer l'identifiant client.

## Notes

- Comptes : connexion Google obligatoire, un personnage par compte (voir « Connexion Google »).
- La CI construit et lance cette même pile à chaque PR (tâche « Pile de production »), avec
  `DOMAIN=localhost` et un certificat auto-signé, puis joue le test de fumée à travers Caddy.
- Le serveur tourne avec `tsx` (comme en CI) et non en JavaScript compilé :
  `shared/simulation.ts` importe `./protocol` sans extension, ce que Node seul ne résout pas.
