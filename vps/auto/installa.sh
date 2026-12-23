#!/usr/bin/env bash
# Attiva (o aggiorna) il deploy automatico sul server. Da lanciare a mano, come root:
#   git -C /opt/calendario pull --ff-only && bash /opt/calendario/vps/auto/installa.sh
# Copia fuori dal repository i file che comandano il server: una modifica su GitHub non può cambiarli.
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Lancia lo script come root."; exit 1; }
QUI=$(cd "$(dirname "$0")" && pwd)
BASE=/opt/calendario-auto
command -v python3 > /dev/null && command -v flock > /dev/null || { echo "Servono python3 e flock."; exit 1; }
install -d -m 700 "$BASE"
install -m 700 "$QUI/deploy.sh" "$BASE/deploy.sh"
install -m 600 "$QUI/avvisa.py" "$QUI/../compose.yml" "$QUI/../Dockerfile" "$QUI/../Dockerfile.dockerignore" "$BASE/"
# 1000 è l'utente senza privilegi con cui gira l'app nel contenitore
install -d -o 1000 -g 1000 -m 700 /opt/calendario-dati
echo "*/5 * * * * root $BASE/deploy.sh >> /var/log/calendario-deploy.log 2>&1" > /etc/cron.d/calendario-deploy
chmod 644 /etc/cron.d/calendario-deploy
echo "Deploy automatico attivo. Primo giro:"
"$BASE/deploy.sh" ora
"$BASE/deploy.sh" stato
