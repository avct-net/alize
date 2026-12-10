#!/usr/bin/env bash
set -euo pipefail

# =============================================================================
# Déploiement / mise à jour du frontend Alize Chain vers Debian 13
# Usage :
#   SERVER="debian@alize.network" ./deploy/deploy-from-local.sh
#   SERVER="debian@alize.network" SSH_PORT=2222 ./deploy/deploy-from-local.sh
#
# Préserve strictement sur le serveur :
#   - /opt/alize-frontend/.env.local
#   - /opt/alize-frontend/data/  (actors, news, member-accounts, uploads, admin-credentials)
# =============================================================================

SERVER="${SERVER:-}"
SSH_PORT="${SSH_PORT:-22}"
REMOTE_DIR="${REMOTE_DIR:-/opt/alize-frontend}"
SERVICE_NAME="${SERVICE_NAME:-alize-frontend}"
DOMAIN="${DOMAIN:-https://alize.network}"

if [[ -z "$SERVER" ]]; then
  echo "Erreur : définissez la variable SERVER (ex. SERVER=debian@alize.network $0)" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "1/4 • Synchronisation des sources vers ${SERVER}:${REMOTE_DIR}..."
rsync -az --delete \
  -e "ssh -p ${SSH_PORT}" \
  --exclude '.git' \
  --exclude 'node_modules' \
  --exclude '.next' \
  --exclude '.env.local' \
  --exclude '.DS_Store' \
  --exclude 'tsconfig.tsbuildinfo' \
  --exclude 'data/' \
  --rsync-path="sudo rsync" \
  "${FRONTEND_DIR}/" "${SERVER}:${REMOTE_DIR}/"

echo "2/4 • Installation des dépendances et build Next.js sur le serveur..."
ssh -p "${SSH_PORT}" "${SERVER}" "set -e
  sudo chown -R alize:alize '${REMOTE_DIR}'
  sudo -u alize bash -lc 'cd ${REMOTE_DIR} && npm ci && npm run build'
"

echo "3/4 • Redémarrage du service systemd (${SERVICE_NAME})..."
ssh -p "${SSH_PORT}" "${SERVER}" "set -e
  sudo systemctl restart '${SERVICE_NAME}'
  sleep 2
  sudo systemctl is-active --quiet '${SERVICE_NAME}'
"

echo "4/4 • Vérification HTTP/HTTPS (${DOMAIN})..."
HTTP_CODE="$(curl -s -o /dev/null -w '%{http_code}' "${DOMAIN}/")"
echo "  GET ${DOMAIN}/ -> HTTP ${HTTP_CODE}"
if [[ "${HTTP_CODE}" != "200" ]]; then
  echo "Attention : code HTTP inattendu (${HTTP_CODE}). Vérifiez : ssh ${SERVER} sudo journalctl -u ${SERVICE_NAME} -n 50" >&2
  exit 1
fi

BUNDLER_RESP="$(curl -s -X POST "${DOMAIN}/api/aa/bundler" \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}')"
echo "  POST ${DOMAIN}/api/aa/bundler (eth_chainId) -> ${BUNDLER_RESP}"
echo "Déploiement terminé avec succès."
