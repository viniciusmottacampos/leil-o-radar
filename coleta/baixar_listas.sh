#!/usr/bin/env bash
# Baixa as listas oficiais de imóveis da Caixa (uma por estado) para uma pasta.
#
# Precisa rodar num computador com internet brasileira: a Caixa recusa acesso
# vindo de servidores de nuvem. Hoje roda no Mac do Vinícius, pela tarefa
# agendada do Claude, e grava na pasta de passagem conectada à conversa.
#
# Uso: baixar_listas.sh PASTA_DESTINO
#
# Não apaga nem renomeia nada: cada lista é gravada por cima da anterior.
# Lista vazia ou incompleta é tratada depois, por processar_listas.py, que
# mantém no repositório a última versão boa.

set -u

DEST="${1:?informe a pasta de destino}"
BASE="https://venda-imoveis.caixa.gov.br/listaweb"
UFS="AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO"

mkdir -p "$DEST"
LOG="$DEST/coleta.log"
: > "$LOG"
echo "inicio $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$LOG"

for uf in $UFS; do
  out="$DEST/Lista_imoveis_${uf}.csv"
  code=$(curl -sS --max-time 180 --retry 2 --retry-delay 5 \
              -o "$out" -w '%{http_code}' "$BASE/Lista_imoveis_${uf}.csv" 2>>"$LOG")
  rc=$?
  bytes=0
  [ -f "$out" ] && bytes=$(wc -c < "$out" | tr -d ' ')
  echo "$uf http=$code rc=$rc bytes=$bytes" | tee -a "$LOG"
  sleep 2
done

echo "fim $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$LOG"
