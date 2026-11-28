#!/bin/sh
# Backup do banco do OLIVIA (guarda 14 dias). Uso: sh /opt/olivia/backup.sh
set -e
cd /opt/olivia
. ./.env
f="backups/db-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" | gzip > "$f"
find backups -name 'db-*.sql.gz' -mtime +14 -delete
echo "backup ok: $f ($(du -h "$f" | cut -f1))"
# imagens enviadas (logos, fotos, capas): cópia da pasta, também por 14 dias
if [ -d data/imagens ]; then
  i="backups/imagens-$(date +%Y%m%d-%H%M%S).tar.gz"
  tar -czf "$i" -C data imagens
  find backups -name 'imagens-*.tar.gz' -mtime +14 -delete
  echo "imagens ok: $i ($(du -h "$i" | cut -f1))"
fi
