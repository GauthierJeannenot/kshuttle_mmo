#!/usr/bin/env bash
# Met le VPS à jour avec la dernière version de main et relance la pile.
# Lancé à la main (ssh puis ./deploy/deploy.sh) ou par le workflow GitHub « Déploiement ».
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f deploy/.env ]; then
  echo "deploy/.env manquant : cp deploy/.env.example deploy/.env puis le remplir." >&2
  exit 1
fi

branch="${DEPLOY_BRANCH:-main}"
git fetch --quiet origin "$branch"
# Le dépôt du VPS ne reçoit jamais de modification locale : on s'aligne sur GitHub.
git checkout --quiet "$branch"
git reset --quiet --hard "origin/$branch"
echo "version : $(git log -1 --format='%h %s')"

compose=(docker compose -f deploy/docker-compose.yml --env-file deploy/.env)
"${compose[@]}" build --pull
"${compose[@]}" up -d --remove-orphans
docker image prune -f >/dev/null
"${compose[@]}" ps
