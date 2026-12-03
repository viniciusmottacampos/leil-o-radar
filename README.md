# Radar de Leilões

Produto que ajuda uma pessoa comum a arrematar um imóvel: mapa das
oportunidades, valor de referência ajustado pelos imóveis parecidos, gasto
total, até onde vale dar lance, para que o imóvel serve (morar, aluguel,
temporada, revenda) e o link direto para o anúncio.

Este repositório guarda três coisas:

1. **Os dados**: a lista oficial de imóveis da Caixa e a posição de cada um no mapa.
2. **O motor**: os programas que validam, localizam e analisam esses dados.
3. **A página**: o Radar em si, hoje publicado para o estado do Rio de Janeiro.

## Estrutura

```
entrada/                 onde a lista baixada é colocada (ver entrada/LEIA-ME.md)
coleta/
  processar_listas.py    valida as listas, guarda a última versão boa e registra as mudanças
dados/caixa/
  atual/UF.csv           última lista boa de cada estado (UTF-8, ordenada por número)
  mudancas/AAAA-MM-DD.csv  o que mudou em cada dia
  status.json            situação de cada estado na última coleta
dados/geo/
  UF_coordenadas.csv     onde fica cada imóvel e com que precisão
geo/
  geocodificar.py        acha cada endereço no cadastro do Censo 2022 (IBGE)
  mapa_base.sh           recorta o mapa-base do estado (Protomaps, OpenStreetMap)
  empacotar_mapa.py      reparte o mapa-base em pacotes JSON e recolhe os nomes com acento
  conferir_pacotes.mjs   abre todos os pacotes e diz o que há dentro
  nomes-rj.json          nomes de ruas e bairros com acento, tirados do mapa-base
  malha/                 contorno dos municípios e do estado (ver geo/malha/LEIA-ME.md)
motor/
  montar_dados.py        junta lista e coordenadas e calcula o valor de referência
  referencias-rj.json    aluguel, venda e temporada: números públicos, com fonte e mês
app/
  src/                   a página, em duas vistas no mesmo arquivo:
                           sistema: index.html, style.css, motor.js (contas), mapa.js, app.js,
                                    palco.js (o palco 3D da ficha)
                           home:    home.css, home.js
                           cena.js: a cena 3D, uma só para a home e para a ficha
  montar.py              junta tudo num index.html pronto para publicar
  letras.py              prepara as letras do mapa
  testes/                confere as contas (node) e a página (Chrome sem janela)
.github/workflows/
  processar-entrada.yml  processa a lista sozinho quando chega arquivo em entrada/
  geo.yml                localiza os imóveis e recorta o mapa-base
```

O histórico do Git é o arquivo diário: cada commit de coleta é a fotografia
daquele dia.

## A página

Um arquivo só (`index.html`) mais dados em JSON. Roda em qualquer hospedagem
de arquivos estáticos. A versão do RJ está publicada como artefato do Claude.

São duas vistas no mesmo arquivo, trocadas pelo endereço:

- **Home** (sem nada depois do `#`): a apresentação, em três palcos de 3D.
  - *A história*, presa à rolagem: sai do mapa do estado, mergulha num
    apartamento de verdade (hoje o da Rua Jornalista Moacir Padilha, 70, em
    Niterói), mostra os arredores (ruas, mar, praia e prédios do mapa, os
    outros imóveis da lista em volta, o metro quadrado, a valorização e o
    aluguel da cidade), monta o prédio, abre no andar do apartamento e explode
    a unidade peça por peça. Cada peça é uma linha da conta: piso, lance;
    porta, ITBI; placa do número, custas; paredes, reforma; prédio, IPTU e
    condomínio; teto, teto do lance.
  - *Por dentro do Radar*: uma sanfona de seis cartões (endereço, referência,
    custo, teto do lance, vocação e nota). O cartão aberto é uma janela para a
    cena 3D, cada um com o seu movimento.
  - *Peça por peça*: o apartamento solto, para girar e separar com a mão.

  Os números são calculados na hora pelo mesmo `motor.js` da ficha, e os
  cartões de funções usam os mesmos componentes do sistema. O prédio, a casa e
  a planta são modelos ilustrativos (a planta acompanha a área e o número de
  quartos do anúncio, e o andar vem do número do apartamento); o estado, os
  pontos, as ruas, o mar, a praia e os prédios vizinhos vêm dos dados.
- **Sistema** (`#radar` para a lista, `#imovel-NÚMERO` para uma ficha): mapa,
  busca, filtros, lista e ficha. A ficha abre com um palco 3D no lugar da foto
  que a lista não traz, com três vistas: *Região* (as ruas de verdade vistas de
  cima, com os outros imóveis da lista), *Imóvel* (a maquete do tipo certo:
  prédio com o andar aceso, casa ou terreno) e *Conta* (a maquete em peças,
  cada peça com o seu custo). Sem aceleração gráfica, mostra a região num
  desenho plano.

A primeira versão da home (a casa que se monta e explode) está guardada no ramo
`home-v1`.

O visual segue um design system só, declarado no começo do `style.css`:
branco e cinza para ler, preto nos palcos e no mapa, verde `#b3f302` para ação
e oportunidade. Em aparelhos da Apple a fonte é a do sistema; nos outros, Inter.

As duas bibliotecas de fora, MapLibre GL JS 4.7.1 (mapa) e three.js r128
(cena 3D), vêm de CDN com versão fixada e soma de conferência. Cada uma só é
baixada quando é preciso: a do mapa ao abrir o sistema, a da cena na home ou ao
abrir a primeira ficha. A tela 3D é uma só e muda de dono (a história, o cartão
aberto da sanfona, o peça por peça ou a ficha). Sem aceleração gráfica (WebGL),
a home vira texto corrido, a ficha mostra o desenho plano e o sistema mostra a
lista e explica como ligar o mapa.

Como refazer, depois de uma lista nova:

```
# 1. dados da página (lista + coordenadas + valor de referência)
python3 motor/montar_dados.py --uf RJ --repo . --saida PASTA/data

# 2. a página
python3 app/montar.py --saida PASTA

# 3. conferir as contas
node app/testes/motor.test.js PASTA/data

# 4. conferir a página no Chrome sem janela (uma vez: cd app/testes && npm install)
cd app/testes
node pagina.test.mjs PASTA FOTOS      # o sistema e o palco 3D da ficha
node home.test.mjs PASTA              # a home (história, sanfona, peça por peça) e a passagem para o sistema
node abertura.test.mjs PASTA          # o sistema em condições ruins
```

Os testes de página rodam de dentro de `app/testes`, que tem o seu próprio
`package.json` (Chrome instalado em `/usr/bin/google-chrome`). O
`banco-da-cena.mjs` desenha a cena 3D numa folha só, direto no motor: pontos da
história, o peça por peça, os recursos da sanfona e as vistas da ficha, para
qualquer imóvel da lista. Serve para ajustar câmera e luz sem abrir a página.

O mapa-base e as letras só precisam ser refeitos quando o recorte muda:

```
bash geo/mapa_base.sh SAIDA                 # roda no GitHub Actions (geo.yml)
python3 geo/empacotar_mapa.py SAIDA/mapa PASTA/mapa --nomes geo/nomes-rj.json
python3 app/letras.py PASTA_COM_AS_FONTES PASTA/fonts
node geo/conferir_pacotes.mjs PASTA
```

### Como a conta é feita

- **Valor de referência**: o menor entre a avaliação da Caixa e o valor pelos
  parecidos da própria lista (mesmo tipo no mesmo endereço; ou, na mesma rua e
  a até 300 números, com os mesmos quartos e tamanho parecido). Sem parecidos,
  vale a avaliação da Caixa. Anúncios de mercado ainda não entram.
- **Gasto total**: lance, ITBI, cartório, comissão do leiloeiro (só em leilão e
  licitação aberta), reforma por m², provisão para desocupação e dívidas.
- **Teto para morar**: o lance em que o gasto total empata com o valor de
  referência. **Teto para investir**: o lance em que ainda sobra o lucro
  escolhido depois de corretagem, meses parado e imposto sobre o ganho.
- **Aluguel**: preço público por m² onde existe para o bairro; no resto, o
  rendimento médio de aluguel aplicado ao valor de referência.
- **Nota de 0 a 100**: 50 pontos de preço, 20 de confiança na referência, 15 de
  facilidade de compra e 15 de facilidade de revenda.

A lista, a busca e a ficha não dependem do mapa: ele carrega depois, por conta
própria, e se não vier a página avisa o motivo e segue funcionando. O teste
`app/testes/abertura.test.mjs` abre a página em condições ruins (escondida,
em segundo plano, biblioteca do mapa que não chega) para garantir isso.

Todas as premissas ficam em `app/src/motor.js` e podem ser mudadas por quem
usa, na própria página. O que a conta não vê: ocupação, dívidas, estado de
conservação, vizinhança e o que está na matrícula.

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
