# Radar de Leilões

Produto que ajuda uma pessoa comum a arrematar um imóvel: mapa das
oportunidades, valor de referência ajustado pelos imóveis parecidos, gasto
total, até onde vale dar lance, para que o imóvel serve (morar, aluguel,
temporada, revenda) e o link direto para o anúncio.

Este repositório guarda três coisas:

1. **Os dados**: a lista oficial de imóveis da Caixa e a posição de cada um no mapa.
2. **O motor**: os programas que validam, localizam e analisam esses dados.
3. **A página**: o Radar em si, para o Brasil inteiro (a lista nacional de 09/12/2026
   tem 21.401 imóveis em 1.188 cidades dos 27 estados).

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
  UF_relatorio.json      quantos ficaram em cada nível de precisão
geo/
  execucao.json          o que a próxima rodada do geo.yml faz (estados a localizar, mapa sim ou não)
  geocodificar.py        acha cada endereço no cadastro do Censo 2022 (IBGE), em qualquer estado
  juntar_coordenadas.py  junta a rodada nova do localizador com as posições que o repositório já tinha
  mapa_brasil.py         recorta o mapa-base do país (Protomaps, OpenStreetMap), só detalhado onde há imóveis
  empacotar_brasil.py    enxuga e reparte o mapa-base em pacotes JSON e recolhe os nomes com acento
  municipios-br.json     os 5.571 municípios do IBGE (código, nome, UF, centro)
  estados-br.json        os 27 estados (código, nome, região)
  nomes-br.json          nomes de ruas e bairros com acento, tirados do mapa-base
  malha/                 contornos do país, dos estados e dos municípios (ver geo/malha/LEIA-ME.md)
  mapa_base.sh, empacotar_mapa.py, detalhe.py, municipios-rj.json, nomes-rj.json
                         a primeira versão, só do RJ (ficam para refazer o mapa de um estado)
motor/
  montar_dados.py        junta lista e coordenadas e calcula o valor de referência
  referencias-br.json    venda, aluguel, rentabilidade, ITBI e temporada: números públicos, com fonte e mês
app/
  src/                   a página, em três vistas no mesmo arquivo:
                           sistema: index.html, style.css, motor.js (contas), mapa.js, app.js,
                                    ficha.js + ficha.css (a ficha como lote, com as seis abas),
                                    palco.js (o palco 3D da ficha),
                                    carteira.js (o quadro Meus imóveis),
                                    nuvem.js (o que cada pessoa guarda, as fotos e a leitura por IA)
                           home:    home.css, home.js
                           cena.js: a cena 3D, uma só para a home e para a ficha
  montar.py              junta tudo num index.html pronto para publicar
  publicar_em_etapas.py  planeja a troca do mapa publicado em etapas que cabem no limite da página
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
de arquivos estáticos. Está publicada como artefato do Claude (a versão do
Brasil num artefato próprio; as duas versões só do RJ continuam nos delas).

São três vistas no mesmo arquivo, trocadas pelo endereço:

- **Home** (sem nada depois do `#`): a apresentação, em três palcos de 3D.
  - *A história*, presa à rolagem: abre no Brasil inteiro, com os 21 mil pontos
    e os estados de mais imóveis marcados, desce para o Rio de Janeiro, mergulha num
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
- **Sistema** (`#radar` para a lista, `#imovel-NÚMERO` para uma ficha): mapa do
  país, busca (estado, cidade, bairro, rua, CEP ou número), filtros, lista e
  ficha. De longe, o mapa pinta os estados pela quantidade de imóveis e um
  clique filtra o estado; mais perto, os municípios.

  A ficha é um **lote de leilão**. Em cima, em preto: a imagem (as fotos, quando
  há, ou o palco 3D), o lance mínimo, o selo com o desconto sobre a avaliação,
  a conta em três números (gasto com tudo, quanto vale, quanto sobra), a etapa
  da venda na Caixa (leilão, licitação, venda online, compra direta) e a regra
  de quem leva. Embaixo, seis abas, sempre à mão:
  - *Resumo*: vale a pena, para que serve, o que conferir.
  - *Viabilidade*: revender, alugar, temporada ou morar; à vista ou financiado
    (SAC ou Price); o lance num controle deslizante; lucro, retorno ao ano (taxa
    interna de retorno), prazo de retorno, rendimento sobre o custo; a tabela
    "se o lance for" até o teto; e a grade de venda por prazo.
  - *Matrícula*: o botão abre o PDF da certidão direto no site da Caixa; a
    pessoa solta o arquivo na ficha e o Claude devolve a análise: o veredito,
    o que pesa sobre o imóvel, o que já foi baixado, o que a matrícula diz e
    o anúncio não, o que não bate com o anúncio e o que perguntar antes do
    lance.
  - *Dívidas*: quem paga o IPTU e o condomínio atrasados pela regra da
    modalidade, com os valores que a pessoa informa entrando na conta e na
    nota; o caminho para descobrir (matrícula, prefeitura, corretor ou
    administradora), com as penhoras de condomínio e de prefeitura que a
    análise da matrícula achou.
  - *Fotos*: as fotos guardadas para o imóvel e os atalhos para o anúncio, o
    Street View e o satélite.
  - *Meu plano*: etapa, teto de lance, lista de conferência, previsto e
    realizado (depois de arrematar) e diário.

  O palco 3D tem três vistas: *Região* (as ruas de verdade vistas de cima, com
  os outros imóveis da lista), *Imóvel* (a maquete do tipo certo: prédio com o
  andar aceso, casa ou terreno) e *Conta* (a maquete em peças, cada peça com o
  seu custo). Sem aceleração gráfica, mostra a região num desenho plano.
- **Meus imóveis** (`#meus-imoveis`): o quadro de quem está comprando. Cada
  imóvel acompanhado é um cartão; as colunas são as etapas (De olho,
  Analisando, Lance dado, Arrematei, Papelada e posse, Reforma, Vendido ou
  alugado; Desisti fica arquivado). Arrastar muda a etapa. Tem modo lista e
  planilha.

A primeira versão da home (a casa que se monta e explode) está guardada no ramo
`home-v1`.

O visual segue um design system só, declarado no começo do `style.css`:
branco e cinza para ler, preto nos palcos e no mapa, verde `#b3f302` para ação
e oportunidade. Em aparelhos da Apple a fonte é a do sistema; nos outros, Inter.

As bibliotecas de fora, MapLibre GL JS 4.7.1 (mapa), three.js r128 (cena 3D)
e PDF.js 3.11.174 (para abrir a matrícula em PDF), vêm de CDN com versão fixada
e soma de conferência. Cada uma só é baixada quando é preciso: a do mapa ao
abrir o sistema, a da cena na home ou ao abrir a primeira ficha, a do PDF
quando a pessoa escolhe uma matrícula para ler. A tela 3D é uma só e muda de dono (a história, o cartão
aberto da sanfona, o peça por peça ou a ficha). Sem aceleração gráfica (WebGL),
a home vira texto corrido, a ficha mostra o desenho plano e o sistema mostra a
lista e explica como ligar o mapa.

Como refazer, depois de uma lista nova:

```
# 1. dados da página (lista + coordenadas + valor de referência), todos os estados
python3 motor/montar_dados.py --uf BR --repo . --saida PASTA/data

# 2. a página
python3 app/montar.py --saida PASTA

# 3. conferir as contas
node app/testes/motor.test.js PASTA/data

# 4. conferir a página no Chrome sem janela (uma vez: cd app/testes && npm install)
cd app/testes
node pagina.test.mjs PASTA FOTOS      # o sistema e o palco 3D da ficha
node ficha.test.mjs PASTA FOTOS       # o lote, as abas, as dívidas, o quadro, as fotos e a análise da matrícula
node home.test.mjs PASTA              # a home (história, sanfona, peça por peça) e a passagem para o sistema
node abertura.test.mjs PASTA          # o sistema em condições ruins
```

O `ficha.test.mjs` usa `claude-falso.js`, um dublê dos recursos que só existem
com a página publicada (conta, banco, arquivos e Claude), e serve a página com
a mesma política de segurança do artefato.

Os testes de página rodam de dentro de `app/testes`, que tem o seu próprio
`package.json` (Chrome instalado em `/usr/bin/google-chrome`). O
`banco-da-cena.mjs` desenha a cena 3D numa folha só, direto no motor: pontos da
história, o peça por peça, os recursos da sanfona e as vistas da ficha, para
qualquer imóvel da lista. Serve para ajustar câmera e luz sem abrir a página.

O mapa-base e as coordenadas rodam no GitHub Actions (`geo.yml`), porque
precisam de internet aberta. O que a rodada faz está em `geo/execucao.json`:
`"ufs"` são os estados a localizar (o arquivo do IBGE de cada um é baixado e
apagado em seguida) e `"mapa": true` recorta o mapa-base do país. O resultado
vai para a branch `geo-saida` (coordenadas, relatórios e o relato de cada
estado em `logs/`). Depois, à mão:

```
# coordenadas para o repositório (na primeira carga; com lista nova, ver "Quando chega uma lista nova")
cp geo-saida/coordenadas/* dados/geo/
# mapa da página (só onde há imóveis; nível de rua a 600 m de cada um)
python3 geo/empacotar_brasil.py geo-saida/mapa dados/geo PASTA/mapa --nomes geo/nomes-br.json
python3 app/letras.py PASTA_COM_AS_FONTES PASTA/fonts
```

`"posicoes": "repositorio"` em `geo/execucao.json` faz o recorte do mapa usar
`dados/geo` (as posições que a página mostra) no lugar das da rodada. As
posições conferidas à mão (`dados/correcoes-de-posicao.json`) entram no recorte.
Os nomes com acento só crescem: o que `geo/nomes-br.json` já sabia e não apareceu
no recorte novo fica.

O mapa vem em níveis: o país inteiro até o zoom 7; zooms 8 a 12 só nos
quadrados com imóveis; o nível de rua (zoom 14) em volta deles. Onde um
quadrado não veio, a própria página amplia o de cima (`ampliar` em
`mapa.js`): a biblioteca do mapa mostraria um quadrado vazio. A cena 3D da
ficha usa os mesmos quadrados. Para caber, cada zoom leva só o que a página
desenha nele: matas e pastos (que no mapa escuro quase não aparecem) saem até
o zoom 12, caminhos de pedestre e prédios só entram no nível de rua.

### Como a conta é feita

- **Valor de referência**: o menor entre a avaliação da Caixa e o valor pelos
  parecidos da própria lista (mesmo tipo no mesmo endereço; ou, na mesma rua e
  a até 300 números, com os mesmos quartos e tamanho parecido). Sem parecidos,
  vale a avaliação da Caixa. Anúncios de mercado ainda não entram.
- **Gasto total**: lance, ITBI, cartório, comissão do leiloeiro (só em leilão e
  licitação aberta), reforma por m², provisão para desocupação e dívidas. O
  ITBI usa a alíquota da lei municipal onde ela foi confirmada em fonte pública
  (hoje São Paulo, Rio de Janeiro, Porto Alegre, Belo Horizonte, Salvador e
  Recife, 3%; Curitiba, 2,7%); nas outras cidades vale a premissa de 2%.
- **Teto para morar**: o lance em que o gasto total empata com o valor de
  referência. **Teto para investir**: o lance em que ainda sobra o lucro
  escolhido depois de corretagem, meses parado e imposto sobre o ganho.
- **Aluguel**: preço público por m² onde existe para o bairro; no resto, o
  rendimento médio de aluguel da cidade (as 36 cidades do FipeZap) ou a média
  delas, aplicado ao valor de referência.
- **Nota de 0 a 100**: 50 pontos de preço, 20 de confiança na referência, 15 de
  facilidade de compra e 15 de facilidade de revenda.

A lista, a busca e a ficha não dependem do mapa: ele carrega depois, por conta
própria, e se não vier a página avisa o motivo e segue funcionando. O teste
`app/testes/abertura.test.mjs` abre a página em condições ruins (escondida,
em segundo plano, biblioteca do mapa que não chega) para garantir isso.

Todas as premissas ficam em `app/src/motor.js` e podem ser mudadas por quem
usa, na própria página. O que a conta não vê sozinha: ocupação, o valor das
dívidas (até a pessoa informar), estado de conservação, vizinhança e o que
está na matrícula (até a pessoa mandar analisar).

### Dívidas, viabilidade e o que cada pessoa guarda

- **Quem paga as dívidas** (`Motor.dividas`, regras em
  `motor/referencias-br.json`, `regras_caixa.despesas`): em leilão e licitação,
  tudo com o comprador. Na venda online e na compra direta, o padrão é o do
  bloco "Regras para pagamento das despesas" dos anúncios: condomínio com o
  comprador até 10% da avaliação, a Caixa paga o que passar; IPTU e taxas com o
  comprador se forem menores que 10% da avaliação, por conta da Caixa se
  passarem. A regra é de cada anúncio, então a pessoa pode trocar (regra do
  anúncio, tudo com você, a Caixa paga).
- **Viabilidade** (`Motor.viabilidade`): fluxo mês a mês. Revender: custo de
  manter parado, parcelas (se financiado), corretagem, saldo devedor e imposto
  sobre o ganho; lucro, retorno sobre o dinheiro posto e taxa interna de
  retorno ao ano. Alugar e temporada: rendimento sobre o custo (o aluguel
  cheio de um ano sobre o gasto total; é ele que define o teto), o limpo
  (menos tempo vazio e administração), o limpo sobre o valor do imóvel, prazo
  de retorno e taxa interna com a venda no fim do horizonte. `Motor.tetoParaMeta`
  acha o lance máximo por bisseção; `Motor.mapaDeLances` e
  `Motor.sensibilidade` montam as tabelas. Financiamento sem TR, seguros e
  tarifas.
- **O que cada pessoa guarda** (`nuvem.js`): etapa, teto, dívidas, lista de
  conferência, notas, o realizado e a análise da matrícula, por imóvel. Na
  página publicada como artefato, com a pessoa identificada e com permissão de
  escrita, vai para a área particular dela (`data/users/<id>/im-<número>`);
  nos outros casos, fica no navegador (`localStorage`). As fotos são arquivos
  da página (só quem edita envia; todos veem), listadas em `fotos/im-<número>`.
- **Análise da matrícula** (`ficha.js`, aba Matrícula). São dois toques,
  porque a página publicada não consegue buscar arquivo em outro site:
  1. *Baixar a matrícula* abre o PDF que a Caixa publica para o imóvel, em
     `venda-imoveis.caixa.gov.br/editais/matricula/UF/NÚMERO.pdf` (o número do
     imóvel com zeros à esquerda até 13 dígitos; `linkMatricula` em `app.js`).
     O endereço veio de projetos públicos que leem a lista da Caixa e não foi
     conferido por pedido automático: se não abrir, a ficha manda para o
     anúncio.
  2. A pessoa solta o PDF na ficha (em qualquer ponto da página) ou escolhe o
     arquivo; fotos das páginas também servem.

  O caminho depende do arquivo. PDF nascido digital (texto de verdade, sem
  folha escaneada): uma pergunta ao Claude, só com o texto. PDF escaneado de
  até 10 páginas: uma pergunta com a imagem de cada página em duas metades;
  se o PDF trouxer texto de reconhecimento de letras por baixo, ele vai junto
  como apoio, com o aviso de que vale a imagem (esse texto troca número e
  nome). Escaneado mais longo: o Claude transcreve os atos em partes de até
  6 páginas, duas por vez, e uma pergunta final monta a análise com todos;
  acima de 36 páginas ficam as 2 primeiras e as 30 últimas, e a análise diz
  isso. A ficha decide se o PDF é escaneado olhando se a primeira página, a
  do meio e a última pintam uma imagem do tamanho da folha (`ehEscaneado`);
  carimbo de assinatura em texto ou texto ilegível não contam como texto. A
  análise usa o modelo mais capaz (`modelTier: "complex"`), a transcrição o
  intermediário.

  O Claude responde em JSON (`pedidoParecer`): se é mesmo uma matrícula, se o
  imóvel confere com o anúncio, número, cartório, data da certidão, inscrição
  na prefeitura, descrição, áreas, garagem, dono, consolidação, veredito
  (`limpa`, `atencao` ou `grave`), resumo, ônus (cada um `ativo`, `cancelado`
  ou `incerto`), fatos que o anúncio não traz, diferenças, linha do tempo e
  perguntas. A ficha corta cada campo no tamanho, trata tudo como texto,
  apaga CPF que tenha escapado e corrige o veredito pelo que a própria lista
  mostra (não sai "limpa" com ônus ativo ou incerto, nem com documento
  ilegível). O pedido manda não copiar CPF, RG, estado civil nem endereço de
  pessoa física. A análise continua se a ficha for fechada (uma por vez),
  fica guardada no imóvel e aparece no Resumo, na aba Dívidas e no cartão do
  quadro. Avisa quando a certidão tem 3 meses ou mais. É apoio à leitura: não
  substitui advogado nem a certidão atualizada.

- **O que o anúncio diz** (`ficha.js`, bloco no Resumo). A lista da Caixa só
  traz preço, avaliação, modalidade e se aceita financiamento. FGTS, tipo de
  financiamento, quem paga condomínio e tributos atrasados, inscrição na
  prefeitura, matrícula, ofício, leilões negativos e datas só estão na página
  de cada anúncio, que tem proteção contra robô (não se contorna). A pessoa
  copia a página do anúncio e cola na ficha; `lerAnuncio` separa os campos
  por regra fixa, sem IA e sem estimar, e confere o número do imóvel. O que
  foi lido fica em `an`, no plano da pessoa. A regra das despesas do anúncio
  passa para a conta das dívidas, uma por despesa (`div.rc`, `div.ri`:
  `limite`, `comprador` ou `caixa`; `Motor.dividas` devolve `misto` quando
  diferem). Sem o anúncio, vale a regra de costume da modalidade, e a ficha
  diz que é só o costume.
- **Nome do devedor.** A análise da matrícula traz o nome de quem deu o
  imóvel em garantia e o perdeu (`devedores`), sem CPF: é o nome que entra
  no pedido de posse e na busca de processo sobre o imóvel (Justiça Federal
  da região e Justiça do estado, que a ficha indica). A página não pesquisa
  a pessoa em rede social nem em birô, de propósito.
- **Leitura em partes conferida.** Quando a matrícula escaneada não cabe
  numa pergunta (o limite de imagens por pergunta varia por conta), a
  pergunta final leva também as páginas inteiras, se couberem, ou as das
  partes vizinhas de cada ato que a transcrição pulou (`atosPulados`, pela
  numeração R-/AV-). O caminho usado fica no diário técnico.
- **Preço de mercado** (`dados/mercado.json`, bloco na aba Viabilidade). A
  página não acessa outros sites, e o Claude chamado por ela também não.
  Quem pesquisa anúncios parecidos (portais e imobiliárias da região, na
  internet aberta, sem contornar proteção de site) é um agente do Claude com
  busca na web, a pedido; o resultado entra em `dados/mercado.json`, por
  número do imóvel: `{em, busca, obs, itens: [{p: preço, a: área, q: quartos,
  onde, fonte, url}]}`. `app/montar.py` leva o arquivo para
  `data/mercado.json`, que vale para qualquer visitante. A ficha mostra o
  metro quadrado pedido (mediana e a faixa do meio), o valor pelas áreas do
  anúncio da Caixa (privativa e total, cada uma com os anúncios de tamanho
  parecido) comparado com o lance mínimo, a avaliação da Caixa por metro e a
  lista dos anúncios com a fonte. Também lê `mercado/im-<número>` no dado
  compartilhado (vale a pesquisa mais nova), mas as ferramentas do agente
  não gravam dado em página pública: por isso o arquivo. Preço de anúncio é
  pedido, não venda fechada.
- **Onde fica** (`motor/montar_dados.py`, `app.js`, bloco "Onde fica" da aba
  Fotos). A posição vem do cadastro de endereços do Censo, e nem sempre é a
  da casa: em loteamento que se orienta por quadra e lote, o número do
  anúncio às vezes nem existe no cadastro. Três cuidados:
  1. "Número mais próximo na mesma rua" só conta como vizinho quando a
     diferença é de até 20 (`VIZINHO_PERTO`); acima disso o imóvel fica como
     "achamos a rua, não o número", com o aviso de posição aproximada.
  2. `dados/correcoes-de-posicao.json` guarda posições conferidas por gente,
     por número do imóvel; elas entram na base na montagem (`cf: 1`) e
     continuam valendo quando a lista é atualizada.
  3. Na ficha, quem achou a casa na rua cola as coordenadas (ou um link de
     mapa). A posição fica no plano da pessoa (`pos`) ou, para quem edita a
     página, em `locais/im-<número>`, que vale para todos que abrem com a
     conta. De tempos em tempos, vale passar o que está em `locais` para o
     arquivo de correções.

  A página não varre a rua sozinha por imagem: não alcança outro site, e os
  termos do Google não deixam baixar imagens do Street View em lote nem tirar
  dado delas por máquina (ver `docs/pesquisa-dividas-e-fotos.md`).

O artefato declara os recursos `downloads`, `db`, `user`, `assets` e `sample`
(com imagens). No `db`, `fotos` e `locais` são lidos por todos e gravados só
por quem edita. Fora de um artefato (por exemplo, hospedado como arquivo
estático), a página funciona sem eles: guarda no navegador e esconde fotos e
análise por IA.

Limites conhecidos: a página não consulta sozinha o IPTU nem o condomínio
(depende de API paga por prefeitura e de servidor próprio, ver a pesquisa em
`docs/pesquisa-dividas-e-fotos.md`); imagem de outro endereço (Street View,
foto do anúncio) não carrega dentro do artefato, só por link; um imóvel que
sai da lista da Caixa continua no quadro, com o que foi anotado, mas a ficha
dele não abre mais.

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

Em 02/12/2026 a opção "Todos" voltou a funcionar: a lista nacional de
22.349 imóveis entrou no repositório nesse dia. A lista de 09/12/2026 (21.401
imóveis) entrou em 10/12.

O programa aceita a lista de um estado, a lista nacional ("Todos") ou várias
de uma vez, com qualquer nome de arquivo. O estado de cada imóvel vem da
coluna UF da própria lista. Para rodar à mão:

```
python3 coleta/processar_listas.py --brutas PASTA_OU_ARQUIVOS --repo .
```

## Dentro do MCF Capital App

O Radar também roda dentro do aplicativo da MCF (projeto do Lovable, mcfcapital.com.br), em duas
rotas: `/radar-leiloes` (o sistema, com login) e `/radar-leiloes-landing-page` (a apresentação,
aberta). O cabeçalho e a barra de baixo do aplicativo continuam na tela; a página do Radar entra
numa moldura servida pelo próprio aplicativo e usa o login e o banco dele. O que está instalado lá
fica em [`lovable/`](lovable/LEIA-ME.md).

Só dentro do aplicativo, a ficha tem a aba **Mercado**: um estudo de mercado do imóvel feito por
cinco agentes de pesquisa (valor de venda, aluguel, bairro, momento do mercado e a leitura final),
na IA do próprio aplicativo, com busca na web. É uma estimativa com fontes, não um laudo. A função
(`radar-avaliador`), a tabela e as regras estão descritas em `lovable/LEIA-ME.md`; a estrutura das
cinco partes e a nota composta seguem o projeto ai-realestate-claude, de Zubair Trabzada (MIT).

Com o estudo pronto, a ficha inteira passa a partir dele (`app/src/motor.js`, `ficha.js`):

- o valor de comparação deixa de ser a avaliação da Caixa e vira o valor provável de venda do
  estudo; o aluguel e a temporada também vêm dele. O que a pessoa escreve nas premissas continua
  valendo mais que o estudo, e o estudo mais que a lista;
- a nota vira a **nota final**, de 0 a 100: preço frente ao mercado (35), renda de aluguel (15),
  lugar (15), facilidade de vender (10), momento do mercado (5), matrícula (15) e facilidade da
  compra (5). Sem a matrícula analisada, a nota é provisória; pendência grave na matrícula trava
  a nota em 39, e gasto igual ou maior que o valor de mercado, em 30 (`PESOS_FINAL`, `TRAVA_*`);
- cada uso (revender, alugar, temporada, morar) tem a sua conta e o seu **teto de lance**, e a
  ficha aponta a vocação: o uso que o estudo indicou, se a conta dele fecha pelo lance mínimo;
  senão, o uso de investimento com mais folga; senão, morar;
- o Resumo mostra a pesquisa (agentes, buscas, fontes, anúncios), a faixa de preço com cada
  anúncio achado, as notas do lugar e a segurança do entorno;
- no mapa, com a ficha aberta (`app/src/entorno.js`), os anúncios achados viram etiquetas de
  preço na rua que cada um informa: uma pilha por rua, e a da rua do próprio imóvel fica em cima
  dele ("Nesta rua"). A rua é achada nos nomes de rua do próprio mapa; nada é buscado fora da
  página. Um círculo de 500 m leva a cor da nota de segurança do estudo.

Sem estudo, a ficha segue como sempre: a conta básica, com os números da Caixa.

A lista da Caixa é enviada pela tela do Admin do aplicativo (`/admin/radar-leiloes`), e o resto é
sozinho:

1. `.github/workflows/lista.yml` é chamado pelo aplicativo na hora do envio (e roda também pelo
   relógio, que no GitHub atrasa horas). Ele pergunta ao aplicativo se há lista esperando
   (`coleta/fila.py`) e faz o caminho da seção seguinte sem ninguém: valida e guarda a lista
   (`coleta/processar_listas.py`), localiza só os estados que mudaram (`geo/o_que_mudou.py`,
   `geo/geocodificar.py`, `geo/juntar_coordenadas.py`), refaz os contornos se apareceu município
   novo, monta os dados e confere linha a linha contra o arquivo (`coleta/conferir_publicacao.py`).
2. `app/publicar.py` grava o que o aplicativo copia: o ramo `publicado` (`manifesto.json` e `data/`)
   e, quando o mapa foi recortado, um ramo `mapa-<marca>`. O manifesto traz tamanho e SHA-256 de
   cada arquivo, e a versão sai do conteúdo.
3. A função `radar-sincronizar` do aplicativo lê o manifesto, copia o que falta, confere cada
   arquivo e só então troca a versão no ar. O relato de cada lista (processando, publicada,
   recusada, erro) vai para `estado.json`, no ramo `estado`, e aparece na tela do Admin.

O mapa não é refeito a cada lista (`geo/cobertura.py`): são quase 200 MB que o aplicativo copia e
que cada pessoa volta a baixar. Ele é recortado de novo quando 120 imóveis ou mais ficaram sem as
ruas em volta, ou quando o recorte tem 7 dias e algum imóvel ficou de fora. Até lá, o imóvel novo
num lugar ainda sem ruas aparece no ponto certo, sobre o mapa mais afastado.

Lista mais antiga que a guardada é recusada, e também a que encolheu para menos da metade
(arquivo incompleto). O cadastro de endereços do IBGE (CNEFE), que não muda, fica guardado entre
uma rodada e outra (cache do Actions): só é baixado de novo o estado que ainda não veio. Se o
servidor do IBGE estiver fora do ar e faltar o cadastro de algum estado, os imóveis novos dele
entram no centro do município, como posição aproximada (`sem_localizar` em `meta.json`). Não
esperam a lista seguinte: a cada rodada sem lista na fila, a rotina confere se o IBGE voltou a
responder e, voltando, localiza esses imóveis e publica de novo.

Rodar à mão, em Actions > "Lista nova da Caixa" > Run workflow: `refazer` monta e publica de novo
com o que está no repositório; `mapa` força o recorte; `ensaio` processa uma lista guardada neste
repositório e publica em ramos `ensaio-*`, sem mexer no `main` nem no aplicativo.

## Quando chega uma lista nova

Com o aplicativo, este caminho roda sozinho (seção anterior). Fica aqui o passo a passo
à mão, que é o mesmo, e a publicação no artefato.

O que entrou aparece, o que saiu some e o que continua não é repetido: o número
do imóvel é a chave. Foi assim que a lista de 09/12/2026 entrou (21.401 imóveis:
2.685 novos, 3.633 a menos, 7.139 com preço, modalidade ou financiamento
alterado). O passo a passo, do arquivo até a página:

```
# 0. guardar os dados como estavam (servem para comparar as posições)
git archive HEAD dados | tar x -C /tmp/antes

# 1. a lista: valida, troca dados/caixa/atual e registra o que mudou
python3 coleta/processar_listas.py --brutas Lista_imoveis_geral.csv --repo .

# 2. localizar os imóveis: em geo/execucao.json, "ufs" = estados que receberam
#    imóveis e "mapa": false; o push dispara o geo.yml, que grava na branch geo-saida

# 3. juntar com as posições que já existiam
python3 geo/juntar_coordenadas.py --repo . --novas geo-saida/coordenadas --anterior /tmp/antes/dados

# 4. contorno dos municípios que apareceram: acrescentar os códigos em
#    geo/malha/codigos-com-imoveis.json e rodar geo/malha/malha_brasil.sh

# 5. recortar o mapa em volta das posições do repositório: em geo/execucao.json,
#    "ufs": [], "mapa": true, "posicoes": "repositorio"; push; ao terminar, voltar
#    o arquivo para "mapa": false

# 6. empacotar o mapa com nome novo (o dia do recorte)
python3 geo/empacotar_brasil.py geo-saida/mapa dados/geo PASTA/mapa --nomes geo/nomes-br.json --marca 1210

# 7. dados, página e testes (ver "Como refazer", acima)

# 8. publicar: data/ e o mapa em etapas
python3 app/publicar_em_etapas.py INDICE_PUBLICADO.json PASTA PLANO
```

Três cuidados deste caminho:

- **O imóvel não muda de lugar à toa.** O localizador roda de novo para o estado
  inteiro e, em endereço ambíguo (rua de nome repetido, quadra e lote que existem
  em dois bairros), duas rodadas iguais podem desempatar de jeito diferente. O
  `juntar_coordenadas.py` mantém a posição de quem continua na lista com o mesmo
  endereço, e só troca quando a rodada nova chegou mais perto. Endereço que a
  Caixa corrigiu vale como endereço novo (em 09/12 foram 217, quase todos em São
  Gonçalo).
- **O mapa acompanha a lista.** O nível de rua só existe a 600 m dos imóveis. Sem
  recortar de novo, 300 dos imóveis que entraram em 09/12 ficariam sem as ruas em
  volta, e 162 deles sem mapa nenhum da cidade.
- **O mapa não cabe duas vezes na página.** Uma versão publicada guarda no máximo
  256 MiB e o mapa passa de 180 MB. Por isso os pacotes novos levam outro nome e
  o `publicar_em_etapas.py` troca um pedaço por vez, com um índice que aponta
  para o pacote novo onde ele já subiu e para o antigo onde ainda não.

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
