#!/bin/sh
set -e

# First start: seed the data volume with the bundled database.
if [ ! -f "$DB_PATH" ] && [ -f /app/seed/stories.db ]; then
    echo "No database at $DB_PATH; copying the bundled stories.db"
    mkdir -p "$(dirname "$DB_PATH")"
    cp /app/seed/stories.db "$DB_PATH"
fi

exec "$@"
