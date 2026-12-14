#!/bin/sh
# A separate, socket-only development cluster. Pass a command to run against it.
set -eu
cd "$(dirname "$0")/../.."
umask 077
if ! command -v pg_ctl >/dev/null && command -v brew >/dev/null; then
  PATH="$(brew --prefix postgresql@16)/bin:$PATH"
  export PATH
fi
root="$PWD/.yjb/dev-pg"
export PGHOST="$root/socket" PGPORT=55437 PGUSER="$(id -un)" PGDATABASE="${YJB_DB:-yjb_personal}"
case "$PGDATABASE" in yjb_personal|yjb_demo) ;; *) echo "Expected yjb_demo or yjb_personal" >&2; exit 1 ;; esac
unset PGSERVICE PGHOSTADDR PGOPTIONS
mkdir -p "$PGHOST"
if [ "${1:-}" = stop ]; then
  exec pg_ctl -D "$root/db" stop -m fast
fi
if [ ! -f "$root/db/PG_VERSION" ]; then
  initdb --auth-local=peer --auth-host=reject -D "$root/db" -E UTF8 --locale=C >/dev/null
  printf "listen_addresses = ''\nport = %s\nunix_socket_directories = '%s'\n" "$PGPORT" "$PGHOST" >> "$root/db/postgresql.conf"
fi
if ! pg_ctl -D "$root/db" status >/dev/null; then
  pg_ctl -D "$root/db" -l "$root/server.log" -w start
fi
if ! psql -X -At -d postgres -c "select 1 from pg_database where datname='$PGDATABASE'" | grep -qx 1; then
  createdb "$PGDATABASE"
fi
if [ "$#" -gt 0 ]; then exec "$@"; fi
