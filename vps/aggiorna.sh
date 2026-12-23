#!/usr/bin/env bash
# Installa o aggiorna Calendario sul server. Non tocca Bordocampo né la versione su Cloudflare.
# Uso (come root): bash /opt/calendario/vps/aggiorna.sh
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
# 1000 è l'utente senza privilegi con cui gira l'app nel contenitore
install -d -o 1000 -g 1000 -m 700 /opt/calendario-dati
docker compose -f vps/compose.yml up -d --build --wait --wait-timeout 90
docker image prune -f > /dev/null
docker compose -f vps/compose.yml ps
