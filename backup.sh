#!/bin/sh
# Backup do banco do OLIVIA (guarda 14 dias). Uso: sh /opt/olivia/backup.sh
set -e
cd /opt/olivia
. ./.env
f="backups/db-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" | gzip > "$f"
find backups -name 'db-*.sql.gz' -mtime +14 -delete
echo "backup ok: $f ($(du -h "$f" | cut -f1))"
