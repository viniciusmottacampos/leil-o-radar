#!/usr/bin/env bash
# Avisa o aplicativo de que há versão nova publicada e espera ele dizer que está com ela.
#   chamar_copia.sh ENDERECO_DA_FUNCAO VERSAO [TENTATIVAS] [ESPERA_EM_SEGUNDOS]
# Sai com 0 quando o aplicativo respondeu que está copiando ou já trocou para a versão; 1 se as tentativas acabaram
# (o aplicativo ainda confere sozinho a cada 10 minutos).
set -uo pipefail
S="$1"; VERSAO="$2"; VEZES="${3:-17}"; ESPERA="${4:-25}"
for n in $(seq 1 "$VEZES"); do
  R=$(curl -sS -m 90 -X POST "$S" -H 'Content-Type: application/json' -d '{"origem":"processamento"}' 2>/dev/null || true)
  echo "tentativa $n: $(printf '%s' "$R" | cut -c1-240)"
  if printf '%s' "$R" | python3 -I -c '
import json, sys
try:
    r = json.loads(sys.stdin.read() or "{}")
except ValueError:
    sys.exit(1)
if not isinstance(r, dict) or r.get("erro"):
    sys.exit(1)
versao = sys.argv[1]
# com esta versão: copiando, no ar agora ou já estava no ar
if r.get("versao") == versao and not r.get("recente"):
    sys.exit(0)
# função antiga copiando (não diz de que versão): o resto é com ela
if r.get("continua") is True and "versao" not in r and not r.get("ocupado"):
    sys.exit(0)
sys.exit(1)
' "$VERSAO"; then
    echo "o aplicativo está com a versão $VERSAO"
    exit 0
  fi
  [ "$n" = "$VEZES" ] || sleep "$ESPERA"
done
echo "o aplicativo ainda não pegou a versão $VERSAO; ele confere sozinho a cada 10 minutos"
exit 1
