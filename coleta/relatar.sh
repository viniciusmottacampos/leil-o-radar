#!/usr/bin/env bash
# Grava a situação da lista em estado.json e publica no ramo "estado", de onde o aplicativo lê.
# Uso: relatar.sh SITUACAO [DETALHE]
# Lê do ambiente: LISTA_ID (sem ele não faz nada), OUTRAS, VERSAO, RESUMO, ORIGEM, RUNNER_TEMP.
set -euo pipefail
[ -n "${LISTA_ID:-}" ] || exit 0
AQUI="$(cd "$(dirname "$0")" && pwd)"
E="$RUNNER_TEMP/estado"
args=(marcar --estado "$E/estado.json" --id "$LISTA_ID" --status "$1" --detalhe "${2:-}")
[ -n "${VERSAO:-}" ] && args+=(--versao "$VERSAO")
[ -n "${RESUMO:-}" ] && [ -f "${RESUMO:-}" ] && args+=(--resumo "$RESUMO")
# shellcheck disable=SC2206
[ -n "${OUTRAS:-}" ] && args+=(--substituidas ${OUTRAS})
python3 -I "$AQUI/fila.py" "${args[@]}"
cd "$E"
git add estado.json
git -c user.name="radar-leiloes" -c user.email="radar-leiloes@users.noreply.github.com" \
  commit -q -m "Relato das listas enviadas pelo aplicativo" || exit 0
git push -q -f "$ORIGEM" HEAD:refs/heads/estado
