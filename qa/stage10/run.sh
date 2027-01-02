#!/bin/bash
# Run only from a new private /tmp/cinebattle10.XXXXXXXX copy, as an unprivileged user.
set -euo pipefail
umask 077
export PATH="/usr/lib/postgresql/16/bin:$PATH"
[[ $(pwd -P) =~ ^/tmp/cinebattle10\.[a-zA-Z0-9]{8}$ && $UID != 0 ]]
[[ $(stat -c %u:%a .) == "$UID:700" && ! -e .env ]]
[[ $1 =~ ^(small|medium|large|burst|fault|database|long|smoke|memory|heavy)$ ]]
unset DATABASE_URL PGHOSTADDR PGSERVICE PGPASSWORD PGOPTIONS CINEBATTLE_SESSION_DB CINEBATTLE_FRAME_SOCKET
export PGHOST="$PWD" PGPORT=55432 PGUSER="$(id -un)" PGDATABASE="qa10_$1"
export CINEBATTLE_FRAME_SOCKET="/run/user/$UID/$(basename "$PWD").sock"
export CINEBATTLE_SESSION_DB="$PWD/$PGDATABASE.sqlite"
[[ ! -e "$CINEBATTLE_FRAME_SOCKET" && ! -e "$CINEBATTLE_SESSION_DB" ]]
if [[ ! -d db ]]; then
  initdb -D db --auth-local=peer --auth-host=reject --encoding=UTF8 --locale=C.UTF-8 >init.log
  cat >>db/postgresql.conf <<EOF
listen_addresses = ''
port = 55432
unix_socket_directories = '$PWD'
unix_socket_permissions = 0700
max_connections = 24
shared_buffers = '128MB'
EOF
fi
[[ ! -L db && -f db/PG_VERSION && ! -e db/postmaster.pid ]]
pg_ctl -D db -l "$PWD/postgres.log" -w start
stop_lab() {
  pg_ctl -D db -m fast -w stop
  if [[ -S "$CINEBATTLE_FRAME_SOCKET" && -O "$CINEBATTLE_FRAME_SOCKET" ]]; then
    unlink "$CINEBATTLE_FRAME_SOCKET"
  fi
}
trap stop_lab EXIT
createdb -h "$PGHOST" -p "$PGPORT" --maintenance-db=postgres "$PGDATABASE"
test "$(psql -XAtc "show data_directory")" = "$PWD/db"
limit=230
if [[ $1 == memory ]]; then limit=555; fi
timeout --kill-after=8s "${limit}s" nice -n 5 node qa/stage10/main.mjs "$1"
