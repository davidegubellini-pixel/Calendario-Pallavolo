#!/usr/bin/env bash
# Prova deploy.sh con due rami veri e un docker finto: si controlla cosa resta online in ogni caso.
# Uso: deploy.test.sh [pubblica|guasti]  (due parti indipendenti, si possono lanciare insieme)
set -uo pipefail
QUI=$(cd "$(dirname "$0")" && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export CALENDARIO_AUTO=$T/auto CALENDARIO_REPO=$T/repo CALENDARIO_AVVISA=$T/bin/avvisa FINTO=$T/finto
export GIT_AUTHOR_NAME=a GIT_AUTHOR_EMAIL=a@a GIT_COMMITTER_NAME=a GIT_COMMITTER_EMAIL=a@a GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.autocrlf GIT_CONFIG_VALUE_0=false
mkdir -p "$T"/{auto,bin} "$FINTO"/{tag,img}
cat > "$T/bin/docker" <<'D'
#!/usr/bin/env bash
# immagini = file: il contenuto del tag è la versione
case "$1 ${2:-}" in
  "build "*) dir=${!#}; v=$(printf '%s\n' "$@" | sed -n 's/^VERSION=//p'); echo x >> "$FINTO/build"
    [ -e "$dir/src/test-rosso" ] && { echo "✖ test di prova"; exit 1; }
    echo "$v" > "$FINTO/tag/nuova"; [ -e "$dir/src/non-parte" ] && touch "$FINTO/img/$v"; exit 0 ;;
  "tag "*) cp "$FINTO/tag/${2#*:}" "$FINTO/tag/${3#*:}" ;;
  "image inspect") [ -e "$FINTO/tag/${3#*:}" ] ;;
  "compose "*) case "$*" in *" up "*) v=$(cat "$FINTO/tag/latest"); echo "$v" > "$FINTO/online"; [ ! -e "$FINTO/img/$v" ] ;; *) true ;; esac ;;
  *) true ;;
esac
D
printf '#!/usr/bin/env bash\necho "$1" >> "$FINTO/email"\n' > "$T/bin/avvisa"
command -v flock > /dev/null || printf '#!/usr/bin/env bash\nexit 0\n' > "$T/bin/flock"
chmod +x "$T"/bin/*; export PATH=$T/bin:$PATH

git init -q -b main "$T/origine"; o() { git -C "$T/origine" "$@"; }
modifica() { [ "$(o symbolic-ref --short HEAD)" = "$1" ] || o checkout -q "$1"; mkdir -p "$T/origine/$(dirname "$2")"; echo "${3:-x}" > "$T/origine/$2"; o add -A; o commit -qm "modifica $2"; }
modifica main src/worker.js 1; o checkout -q -b vps-parallelo; modifica vps-parallelo vps/app.mjs 1
git clone -q -b vps-parallelo "$T/origine" "$T/repo"
d() { bash "$QUI/../auto/deploy.sh" "$@" > "$T/log" 2>&1; }
online() { cat "$FINTO/online" 2> /dev/null; }; email() { [ -e "$FINTO/email" ] && wc -l < "$FINTO/email" | tr -d ' ' || echo 0; }; build() { wc -l < "$FINTO/build" | tr -d ' '; }
ko=0; ok() { if [ "$2" = "$3" ]; then echo "ok - $1"; else echo "NON OK - $1: atteso '$3', trovato '$2'"; cat "$T/log"; ko=1; fi; }
ver() { echo "$(git -C "$T/origine" rev-parse --short=10 main)+$(git -C "$T/origine" rev-parse --short=10 vps-parallelo)"; }

parte=${1:-tutto}
d; v1=$(ver); ok "prima pubblicazione" "$(online)" "$v1"
if [ "$parte" != guasti ]; then
d; ok "niente di nuovo: non ricostruisce" "$(build)" 1
modifica main src/worker.js 2; d; v2=$(ver); ok "modifica dell'autore online" "$(online)" "$v2"
ok "la build unisce i due rami" "$(cat "$T/auto/build/src/worker.js" "$T/auto/build/vps/app.mjs" | tr -d '\n')" 21
modifica vps-parallelo vps/app.mjs 2; d; v3=$(ver); ok "modifica del server online" "$(online)" "$v3"

modifica main src/test-rosso; d; d; ok "test rossi: nessuna email ai primi due tentativi" "$(email)" 0
d; d; d; ok "test rossi: online resta la versione di prima" "$(online)" "$v3"
ok "test rossi: tre tentativi e una sola email" "$(build) $(email)" "6 1"
o rm -q src/test-rosso; o commit -qm "corretto"; d; v4=$(ver); ok "dopo la correzione riparte" "$(online)" "$v4"
fi
if [ "$parte" != pubblica ]; then
v4=$(online); e=$(email)
modifica main src/non-parte; d; ok "non si avvia: torna la versione di prima" "$(online) $(email)" "$v4 $((e + 1))"
n=$(build); d; ok "non si avvia: non ci riprova" "$(build)" "$n"
o rm -q src/non-parte; o commit -qm "corretto"; d; v5=$(ver); ok "corretta anche questa" "$(online)" "$v5"

d indietro; ok "ritorno a mano" "$(online)" "$v4"
modifica main src/worker.js 3; d; ok "in pausa non pubblica" "$(online)" "$v4"
d riprendi; d; v6=$(ver); ok "riattivato, pubblica" "$(online)" "$v6"

modifica vps-parallelo src/worker.js altro; d; ok "rami in conflitto: resta la versione di prima, con email" "$(online) $(email)" "$v6 $((e + 2))"
o checkout -q vps-parallelo; o reset -q --hard HEAD~1; modifica main src/worker.js 4; d; ok "risolto il conflitto" "$(online)" "$(ver)"
v=$(online); git -C "$T/repo" remote set-url origin "$T/assente"; d; ok "GitHub irraggiungibile: nessun danno" "$? $(online) $(email)" "0 $v $((e + 2))"
fi
exit $ko
