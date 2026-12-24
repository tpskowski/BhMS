#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "${QM_APP_DIR:-/opt/bhms}"
exec 9>/run/bhms-backup.lock
flock -n 9
file=$(docker compose exec -T bhms bhms backup --scheduled)
[[ $file =~ ^/app/backups/scheduled-[0-9]{8}T[0-9]{9}Z-[0-9a-f]{32}\.sqlite$ ]]
echo "Verified $file"
if [[ -n ${RESTIC_REPOSITORY:-} ]]; then
    restic backup --stdin-filename quartermaster.sqlite --tag bhms \
        --stdin-from-command -- docker compose exec -T bhms cat "$file"
    restic forget --tag bhms --keep-daily 28 --keep-weekly 8 --prune
else
    echo "Local backup only. Set RESTIC_REPOSITORY for off-server recovery." >&2
fi
