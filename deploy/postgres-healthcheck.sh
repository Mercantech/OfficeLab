#!/bin/sh
# Synkroniserer POSTGRES_PASSWORD til den kørende database via lokal socket (trust).
# Løser mismatch når postgres_data-volume blev oprettet med en anden adgangskode.
set -e

pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" >/dev/null 2>&1 || exit 1

escaped_pw=$(printf '%s' "$POSTGRES_PASSWORD" | sed "s/'/''/g")
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "ALTER USER \"$POSTGRES_USER\" PASSWORD '${escaped_pw}';" >/dev/null 2>&1

pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"
