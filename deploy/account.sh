#!/usr/bin/env bash
# Gestion des comptes joueurs sur le VPS (pas d'inscription par le site) : lance la commande
# d'administration (server/src/admin.ts) dans le conteneur du serveur. Voir DEPLOY.md, « Comptes des joueurs ».
#   ./deploy/account.sh create <nom> | password <nom> | list | delete <nom>
set -euo pipefail
cd "$(dirname "$0")/.."
exec docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec server node --import tsx src/admin.ts "$@"
