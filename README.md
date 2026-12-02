# Radar de Leilões

Base de dados e motor do produto que ajuda uma pessoa comum a arrematar um
imóvel: mapa das oportunidades, preço ajustado por comparáveis, custo total,
lance máximo, vocação do imóvel (morar, aluguel, temporada) e alertas.

Este repositório guarda duas coisas:

1. **Os dados coletados**: a lista oficial de imóveis da Caixa, atualizada todo dia.
2. **O motor**: os programas que coletam, validam e analisam esses dados.

As telas do produto ficam em outro projeto e leem o que sai daqui.

## Estrutura

```
coleta/
  baixar_listas.sh       baixa as 27 listas estaduais do site da Caixa
  processar_listas.py    valida, guarda a última versão boa e registra as mudanças
dados/caixa/
  atual/UF.csv           última lista boa de cada estado (UTF-8, ordenada por número)
  mudancas/AAAA-MM-DD.csv  o que mudou em cada dia
  status.json            situação de cada estado na última coleta
```

O histórico do Git é o arquivo diário: cada commit de coleta é a fotografia
daquele dia.

## Como a coleta funciona

A Caixa recusa acesso vindo de servidores de nuvem, então o download precisa
sair de um computador com internet brasileira.

1. `baixar_listas.sh` roda nesse computador e grava as listas numa pasta de passagem.
2. `processar_listas.py` compara cada lista com a versão que está no repositório.
3. O resultado é gravado em `dados/caixa/` e enviado para cá.

```
bash coleta/baixar_listas.sh PASTA_DE_PASSAGEM
python3 coleta/processar_listas.py --brutas PASTA_DE_PASSAGEM --repo .
```

## Cuidados já tratados

- **Lista vazia.** A Caixa às vezes publica arquivos vazios (em 02/12/2026, 26
  dos 27 estados estavam com 0 bytes). Lista vazia ou sem cabeçalho nunca
  substitui a versão boa que já está no repositório.
- **Lista incompleta.** Se a lista nova tiver menos da metade dos imóveis da
  anterior, é marcada como suspeita e também não substitui.
- **Primeira carga.** Na primeira vez de cada estado nada entra em `mudancas/`;
  as mudanças começam a contar no dia seguinte.

## Colunas de `dados/caixa/atual/UF.csv`

| Coluna | O que é |
| --- | --- |
| `numero_imovel` | número do imóvel na Caixa (chave) |
| `uf`, `cidade`, `bairro`, `endereco` | localização, como a Caixa publica |
| `preco` | preço mínimo de venda, em reais |
| `valor_avaliacao` | avaliação da Caixa, em reais |
| `desconto_pct` | desconto sobre a avaliação, em % |
| `financiamento` | `Sim` ou `Não` |
| `descricao` | tipo, áreas, quartos e vagas, em texto |
| `modalidade` | Leilão SFI, Licitação Aberta, Venda Online ou Venda Direta Online |
| `link` | anúncio do imóvel no site da Caixa |

## Colunas de `dados/caixa/mudancas/AAAA-MM-DD.csv`

`mudanca` vale `novo`, `removido` ou `alterado`. Quando é `alterado`, `campo`
diz o que mudou (`preco`, `valor_avaliacao`, `desconto_pct`, `financiamento`
ou `modalidade`) e `valor_anterior` / `valor_novo` trazem os dois valores.
