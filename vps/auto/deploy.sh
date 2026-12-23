#!/usr/bin/env bash
# Deploy automatico di Calendario: lo lancia cron ogni 5 minuti, come root.
# Unisce il ramo dell'autore (main) e quello del server (vps-parallelo), esegue i test, pubblica,
# controlla che l'app risponda e, se non risponde, rimette la versione di prima.
#
#   deploy.sh            controlla se c'è qualcosa di nuovo
#   deploy.sh ora        riprova subito, anche una versione già scartata
#   deploy.sh indietro   torna alla versione precedente e mette in pausa
#   deploy.sh pausa | riprendi | stato
#
# Questa copia sta in /opt/calendario-auto e non si aggiorna da GitHub: si reinstalla con installa.sh.
set -uo pipefail
BASE=${CALENDARIO_AUTO:-/opt/calendario-auto}
REPO=${CALENDARIO_REPO:-/opt/calendario}
AUTORE=main SERVER=vps-parallelo
IMG=calendario-calendario
WORK=$BASE/build
export GIT_TERMINAL_PROMPT=0
cmd=${1:-auto}

say() { echo "$(date '+%F %T') $*"; }
leggi() { cat "$BASE/$1" 2>/dev/null || true; }
avvisa() { say "$1"; ${CALENDARIO_AVVISA:-python3 "$BASE/avvisa.py"} "Calendario: $1" "$2" || say "email non inviata"; }
avvia() {
  docker compose -f "$BASE/compose.yml" up -d --no-build --wait --wait-timeout 90 2>&1 &&
    docker compose -f "$BASE/compose.yml" exec -T calendario node -e \
      "Promise.all(['/','/app.js','/sw.js','/api/vapid'].map(p=>fetch('http://127.0.0.1:8080'+p).then(r=>{if(!r.ok)throw p}))).catch(()=>process.exit(1))"
}

case $cmd in
  auto | ora | indietro) ;;
  pausa) touch "$BASE/pausa"; echo "In pausa: nessun deploy automatico."; exit ;;
  riprendi) rm -f "$BASE/pausa"; echo "Deploy automatico riattivato."; exit ;;
  stato) echo "Versione online: $(leggi attiva)"; [ -e "$BASE/pausa" ] && echo "In pausa"; [ -n "$(leggi scartata)" ] && echo "Ultima scartata: $(leggi scartata)"; exit 0 ;;
  *) sed -n '2,12p' "$0"; exit 2 ;;
esac

exec 9> "$BASE/lock"
flock -n 9 || { [ "$cmd" = auto ] || echo "C'è già un deploy in corso."; exit 0; }

if [ "$cmd" = indietro ]; then
  docker image inspect "$IMG:precedente" > /dev/null 2>&1 || { echo "Non c'è una versione precedente."; exit 1; }
  touch "$BASE/pausa"
  docker tag "$IMG:precedente" "$IMG:latest"
  avvia || { say "La versione precedente non risponde."; exit 1; }
  leggi precedente > "$BASE/attiva"
  say "Online: $(leggi attiva). Deploy automatico in pausa: per riattivarlo, deploy.sh riprendi"
  exit
fi

[ "$cmd" = auto ] && [ -e "$BASE/pausa" ] && exit 0
# rete assente: si riprova tra 5 minuti
git -C "$REPO" fetch -q origin "+refs/heads/$AUTORE:refs/remotes/origin/$AUTORE" "+refs/heads/$SERVER:refs/remotes/origin/$SERVER" || { say "GitHub non raggiungibile"; exit 0; }
a=$(git -C "$REPO" rev-parse --short=10 "origin/$AUTORE") && s=$(git -C "$REPO" rev-parse --short=10 "origin/$SERVER") || exit 1
v="$a+$s"
if [ "$cmd" = auto ]; then
  [ "$v" = "$(leggi attiva)" ] && exit 0
  [ "$v" = "$(leggi scartata)" ] && exit 0
fi
say "Nuova versione $v"
novita=$(git -C "$REPO" log -5 --format='- %s (%an)' "origin/$AUTORE" 2>/dev/null)
scarta() { echo "$v" > "$BASE/scartata"; rm -f "$BASE/tentativi"; }

# --- unione dei due rami, in una cartella a parte
git -C "$REPO" worktree prune
[ -e "$WORK/.git" ] || git -C "$REPO" worktree add -q --force --detach "$WORK" "origin/$SERVER" || exit 1
git -C "$WORK" reset -q --hard && git -C "$WORK" checkout -q --detach "origin/$SERVER" && git -C "$WORK" clean -fdxq || exit 1
if ! git -C "$WORK" -c user.name=Server -c user.email=server@localhost merge -q --no-edit "origin/$AUTORE" 2>&1; then
  git -C "$WORK" merge --abort
  scarta
  avvisa "i due rami non si uniscono da soli" "La versione $v non è stata pubblicata: main e vps-parallelo modificano le stesse righe. Online resta la versione attuale."
  exit 1
fi

# --- test e costruzione
if ! docker build --build-arg "VERSION=$v" -f "$BASE/Dockerfile" -t "$IMG:nuova" "$WORK" > "$BASE/ultima-build.log" 2>&1; then
  # un registro irraggiungibile e un test rosso qui sono uguali: tre tentativi, poi si avvisa
  n=0; [ "$(leggi tentativi | cut -d' ' -f1)" = "$v" ] && n=$(leggi tentativi | cut -d' ' -f2)
  n=$((n + 1)); echo "$v $n" > "$BASE/tentativi"
  say "Test o costruzione falliti (tentativo $n di 3)"
  if [ "$n" -ge 3 ]; then
    scarta
    avvisa "test falliti, versione non pubblicata" "La versione $v non ha superato i test. Online resta la versione attuale.

Ultime modifiche:
$novita

Dettagli:
$(grep -E '✖|not ok|rror' "$BASE/ultima-build.log" | tail -25)"
  fi
  exit 1
fi
rm -f "$BASE/tentativi"

# --- pubblicazione
prima=$(leggi attiva)
docker image inspect "$IMG:latest" > /dev/null 2>&1 && docker tag "$IMG:latest" "$IMG:precedente"
docker tag "$IMG:nuova" "$IMG:latest"
if avvia; then
  echo "$v" > "$BASE/attiva"; echo "$prima" > "$BASE/precedente"; rm -f "$BASE/scartata"
  say "Online: $v"
  docker image prune -f > /dev/null
  docker builder prune -f --filter until=24h > /dev/null
  exit 0
fi
scarta
registro=$(docker compose -f "$BASE/compose.yml" logs --tail 20 calendario 2>&1)
docker tag "$IMG:precedente" "$IMG:latest"
if avvia; then esito="È tornata online da sola la versione di prima."; else esito="ATTENZIONE: non risponde neanche la versione di prima. Serve un intervento."; fi
avvisa "la nuova versione non si avvia" "La versione $v ha superato i test ma sul server non risponde. $esito

Ultime modifiche:
$novita

Registro:
$registro"
exit 1
