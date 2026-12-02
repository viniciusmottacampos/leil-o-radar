# Radar de Leilões

Base de dados e motor do produto que ajuda uma pessoa comum a arrematar um
imóvel: mapa das oportunidades, preço ajustado por comparáveis, custo total,
lance máximo, vocação do imóvel (morar, aluguel, temporada) e alertas.

Este repositório guarda duas coisas:

1. **Os dados coletados**: a lista oficial de imóveis da Caixa.
2. **O motor**: os programas que validam e analisam esses dados.

As telas do produto ficam em outro projeto e leem o que sai daqui.

## Estrutura

```
entrada/                 onde a lista baixada é colocada (ver entrada/LEIA-ME.md)
coleta/
  processar_listas.py    valida as listas, guarda a última versão boa e registra as mudanças
.github/workflows/
  processar-entrada.yml  roda o processamento sozinho quando chega arquivo em entrada/
dados/caixa/
  atual/UF.csv           última lista boa de cada estado (UTF-8, ordenada por número)
  mudancas/AAAA-MM-DD.csv  o que mudou em cada dia
  status.json            situação de cada estado na última coleta
```

O histórico do Git é o arquivo diário: cada commit de coleta é a fotografia
daquele dia.

## Como a lista entra aqui

A lista vem da página "Lista completa de imóveis" do site da Caixa
(`venda-imoveis.caixa.gov.br/sistema/download-lista.asp`), que oferece um
arquivo por estado e a opção "Todos".

**O download não é automático.** A Caixa protege o site com verificação
anti-robô (CAPTCHA). Em 02/12/2026 o download direto por programa foi
desafiado na primeira tentativa, e depois de uma sequência de leituras
automáticas pelo navegador a verificação passou a aparecer também ali. Essa
verificação não é contornada neste projeto. A lista precisa ser baixada por
uma pessoa, no navegador, ou vir de um canal autorizado.

Depois do download, o resto é automático: a pessoa envia o arquivo para a
pasta `entrada/` (passo a passo em [entrada/LEIA-ME.md](entrada/LEIA-ME.md)) e
o repositório processa sozinho, em cerca de um minuto. O relato de cada
processamento fica na aba Actions.

O programa aceita a lista de um estado, a lista nacional ("Todos") ou várias
de uma vez, com qualquer nome de arquivo. O estado de cada imóvel vem da
coluna UF da própria lista. Para rodar à mão:

```
python3 coleta/processar_listas.py --brutas PASTA_OU_ARQUIVOS --repo .
```

## Cuidados já tratados

- **Lista vazia.** A Caixa às vezes publica arquivos vazios (em 02/12/2026, 26
  dos 27 estados e a opção "Todos" estavam com 0 bytes). Lista vazia ou sem
  cabeçalho nunca substitui a versão boa que já está no repositório.
- **Lista incompleta.** Se a lista nova de um estado tiver menos da metade dos
  imóveis da anterior, é marcada como suspeita e também não substitui.
- **Mais de um arquivo para o mesmo estado.** Vale o de data de geração mais
  recente.
- **Primeira carga.** Na primeira vez de cada estado nada entra em `mudancas/`;
  as mudanças começam a contar na coleta seguinte.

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
