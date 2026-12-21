# O Radar dentro do MCF Capital App

Esta pasta é a origem do que o Radar instala no aplicativo (projeto do Lovable, publicado em
mcfcapital.com.br). O aplicativo tem repositório próprio; aqui fica o que nasce neste repositório,
para conferir e para reinstalar. A página do Radar é a mesma do artefato: muda só quem a hospeda.

Três arquivos foram alterados depois, dentro do próprio aplicativo, e a versão que vale é a de lá:
`RadarMoldura.tsx` (ganhou quadros do aplicativo por cima do mapa), `AdminRadarLeiloes.tsx` e
`supabase/functions/radar-ia/`. As cópias daqui são as de 14/12/2026 e não devem ser reinstaladas
por cima. Por isso elas não estão mais em `SHA256SUMS`.

## O que vai para onde

| Aqui | No aplicativo | O que é |
| --- | --- | --- |
| `public/radar/index.html` e `public/radar/fonts/` | mesmo caminho | a página do Radar montada para o aplicativo (`python3 app/montar.py --alvo mcf`) |
| `src/components/radar/RadarMoldura.tsx` | mesmo caminho | cabeçalho do app + moldura com a página + barra de baixo |
| `src/pages/RadarLeiloes.tsx` | mesmo caminho | rota `/radar-leiloes` (o sistema; pede login, como as outras ferramentas) |
| `src/pages/RadarLeiloesLanding.tsx` | mesmo caminho | rota `/radar-leiloes-landing-page` (a apresentação; aberta) |
| `src/pages/admin/AdminRadarLeiloes.tsx` | mesmo caminho | rota `/admin/radar-leiloes`: o que está no ar e o envio da lista da Caixa |
| `supabase/functions/radar-sincronizar/` | mesmo caminho | copia os dados publicados neste repositório para o aplicativo (pública) |
| `supabase/functions/radar-fila/` | mesmo caminho | diz ao processamento se há lista esperando (pública) |
| `supabase/functions/radar-ia/` | mesmo caminho | leitura da matrícula por IA (pede login com conta aprovada) |
| `supabase/functions/radar-avaliador/` | mesmo caminho | estudo de mercado do imóvel por cinco agentes (pede login; por padrão, só quem administra pede) |
| `supabase/migracao-radar.sql` | aplicada como migração | tabelas, baldes e políticas |
| `supabase/migracao-avaliador.sql` | aplicada como migração | tabela `radar_estudos` e a coluna `avaliador` em `radar_config` |
| `testes/` | não vai | ensaios que rodam aqui |

`SHA256SUMS` lista os arquivos instalados com o resumo de cada um.

## Como as partes conversam

```
tela do Admin ── envia a lista (.csv) ──> balde radar-privado/listas + tabela radar_listas
        e chama radar-sincronizar, que dá a partida no processamento (segredo RADAR_GITHUB_PARTIDA)
        GitHub Actions (lista.yml: pela partida, ou pelo relógio de 15 min) ── pergunta ──> radar-fila
        processa: lista > posições > contornos > mapa (quando precisa) > dados > conferência
        publica nos ramos "publicado" (manifesto + data/) e "mapa-<marca>"; relato no ramo "estado"
radar-sincronizar (no envio da lista, a cada 10 min, pelo botão do Admin ou chamada pelo processamento)
        lê cada ramo pelo commit em que ele está, copia o que falta para o balde "radar",
        confere o SHA-256 de cada arquivo e troca a versão em radar_config
página do Radar (moldura) ── lê radar_config ──> dados em radar/pub/<versão>/data/, mapa em radar/mapa/<recorte>/
```

### Partida na hora do envio

O relógio do GitHub Actions é "quando der": marcado para 15 em 15 minutos, tem passado a cada 3 a 6 horas.
Para a lista não esperar por ele, `radar-sincronizar` chama o processamento assim que vê lista na fila
(`POST /repos/<repositório>/actions/workflows/lista.yml/dispatches`). Precisa do segredo
`RADAR_GITHUB_PARTIDA` no aplicativo: um token do GitHub (fine-grained), só deste repositório, com a
permissão **Actions: Read and write** e nenhuma outra. Sem o segredo, ou com o token vencido, nada quebra:
a lista entra pela rodada do relógio e a tela do Admin conta o motivo em "O que aconteceu".
A marca da chamada fica na própria linha da lista (`detalhe` e `atualizada_em`); sem resposta do
processamento em 6 minutos, a função chama de novo.

No fim do processamento, `coleta/chamar_copia.sh` avisa o aplicativo e espera ele dizer que está com a
versão nova. Como a função lê os ramos pelo commit (a lista de pontas vem de `info/refs`, do servidor git),
não há mais a espera de cinco minutos pelo endereço público do GitHub.


- **Mesma origem.** A página roda numa moldura servida pelo próprio aplicativo (`/radar/index.html`)
  e recebe dele, em `window.__RADAR_HOSPEDE__`, o cliente do Supabase já logado, quem é a pessoa e
  onde estão os dados. `app/src/hospede.js` traduz o que a página pedia ao artefato (`window.claude`)
  para as tabelas e baldes do aplicativo. Aberta fora da moldura, a página volta para `/radar-leiloes`.
- **O que cada pessoa guarda** (acompanhar, teto, dívidas, lista de conferência, notas, análise da
  matrícula) fica em `radar_meus_imoveis`, uma linha por pessoa e imóvel, visível só para ela.
- **O que vale para todos** (fotos, posição conferida, pesquisa de mercado) fica em
  `radar_imovel_dados`; todos leem, só administrador grava pelo aplicativo. Um agente que busque
  fotos ou preços grava ali com a chave de serviço: `colecao` = `fotos`, `locais` ou `mercado`,
  `imovel_id` = número do imóvel na Caixa, `dados` no formato descrito na migração. As fotos em si
  vão para o balde `radar`, pasta `fotos/`.
- **Código só muda pelo Lovable.** Os dados e o mapa chegam sozinhos deste repositório; a página
  (`index.html`) e as funções só mudam quando alguém instala de novo.

## Estudo de mercado (aba Mercado da ficha)

Cinco agentes estudam o imóvel: quatro pesquisam na web ao mesmo tempo (valor de venda, aluguel,
bairro, momento do mercado) e o quinto lê os quatro e escreve a leitura como investimento. Tudo
roda na IA do próprio aplicativo (`@lovable.dev/ai-gateway`, com a ferramenta de busca na web).
A divisão em cinco partes, os pesos (25/20/20/20/15) e a nota composta com graus de A+ a F vêm do
projeto [ai-realestate-claude](https://github.com/zubair-trabzada/ai-realestate-claude), de Zubair
Trabzada (licença MIT), feito para imóveis dos Estados Unidos; os pedidos e as regras daqui são
brasileiros e foram escritos para este projeto.

```
aba Mercado ── "pedir" (só o número do imóvel) ──> radar-avaliador
    confere quem pede e os tetos do dia, lê o imóvel na lista publicada (balde radar),
    cria a linha em radar_estudos e chama a si mesma, uma vez por agente
cada chamada roda um agente em segundo plano e grava a parte dele na linha;
    a última a terminar passa a vez ao quinto agente, que fecha o estudo (nota, contas, avisos)
a página lê a linha a cada 3 s; se nada muda por minutos, manda "continuar"
```

- **Um estudo por imóvel, para todos.** Quem abre um imóvel já estudado lê o estudo sem gastar
  nada. Passada a validade (30 dias), dá para pedir outro. Os anúncios de venda com link conferido
  também vão para `radar_imovel_dados` (coleção `mercado`) e aparecem no bloco Preço de mercado.
- **Nada de quem pede entra na conversa com o modelo.** O pedido leva o número do imóvel; o
  endereço e os valores a função lê da lista publicada.
- **O que volta do modelo é conferido.** Cada campo é cortado no tamanho, opções fora da lista
  ficam vazias, e um link só fica se for de uma página que a busca devolveu (https). O texto das
  páginas é tratado como dado. Os agentes não pesquisam pessoas.
- **Falhas.** Cada parte tem duas tentativas (a segunda com metade das buscas). Chamada que morre
  no meio é retomada pela ação "continuar". Estudo que termina faltando parte fica "parcial" e
  pode ser retomado até três vezes; só o que faltou roda de novo.
- **Configuração sem reinstalar**: `radar_config.avaliador` (JSON). Vazio vale o padrão:
  `{ "ativo": true, "quem": "admin", "por_dia": 3, "por_dia_admin": 20, "por_dia_geral": 40,
  "validade_dias": 30, "modelo": "anthropic/claude-fable-5-1", "esforco": "medium",
  "buscas": { "venda": 4, "aluguel": 3, "bairro": 3, "mercado": 3 }, "cache": true, "prazo_s": 118 }`.
  `"quem": "aprovados"` abre o pedido a toda conta aprovada. O custo de um estudo depende quase
  todo do número de buscas (cada resultado de busca é relido pelo modelo a cada passo); o consumo
  de cada parte fica em `radar_estudos.<parte>.uso` e o total em `radar_estudos.uso`.
- `GET` na função responde `{ ok, servico, versao }`, sem login: serve para conferir a instalação.

### "Quero que a MCF resolva pra mim" (serviço pago)

No quadro de Meus imóveis há uma coluna com esse nome, marcada como serviço pago, com a tabela de
preços e as regras do ecossistema (o texto completo está em `docs/ecossistema-radar-mcf.md`). Soltar
um imóvel nela abre uma confirmação; confirmado, o pedido fica gravado na linha da pessoa em
`radar_meus_imoveis`:

```
dados.etapa = "mcf"
dados.mcf   = { status: "pedido", pedido_em: "<ISO>", etapa_antes: "olho" | ... }
```

Tirar o imóvel da coluna grava `status: "retirado"` e `retirado_em`. Na mesma hora a página chama
`window.__RADAR_HOSPEDE__.pedidoMcf({ imovel, titulo, onde, preco_minimo, teto, pedido_em })`, se o
aplicativo entregar essa função: é ali (ou num gatilho do banco sobre `radar_meus_imoveis`) que o
aplicativo manda o webhook para o CRM.

### Um estudo e uma matrícula por imóvel, para todos, a cada 90 dias

- **Estudo de mercado:** `radar_config.avaliador.validade_dias = 90` (gravado em 21/12/2026). Quem abre um
  imóvel já estudado lê o estudo sem gastar; outro só pode ser pedido depois de 90 dias.
- **Análise da matrícula:** a primeira pessoa que analisa manda a análise pronta para `radar-ia`
  (`{ compartilhar: { imovel, analise } }`). A função tira nomes de devedores e CPF e guarda em
  `radar_imovel_dados` (coleção `matricula`, com `compartilhada_em`). Todos leem; a página mostra essa
  análise a quem não tem uma própria e ela entra na nota. Pedido de leitura com `imovel` de um imóvel
  analisado há menos de 90 dias volta com `{ erro: "ja_analisada" }`, sem chamar o modelo.
- **Nota depois do estudo:** é a nota dos agentes (`resultado.nota`). Só a pendência grave na matrícula
  mexe nela (trava em 39). A conta da ficha, parte por parte, fica em `final.daConta`.

### A ficha parte do estudo

Nada disto pede instalação além da página (`public/radar/index.html`): a função e a tabela são as
mesmas.

- **De onde a página lê.** Ao abrir, `hospede.js` lê de `radar_estudos` o estudo mais recente de
  cada imóvel (número, situação e `resultado`), e `app.js` aplica: `im.es` guarda o que a conta
  usa (valor de venda, aluguel, notas das partes, temporada, condomínio e IPTU típicos), `im.vr`
  passa a ser o valor provável de venda e `im.vr0` guarda o valor de referência da lista. A linha
  inteira do estudo só é lida quando a ficha abre.
- **Nota final** (`Motor.notaFinal`): preço 35, renda 15, lugar 15, venda 10, mercado 5,
  matrícula 15, facilidade 5. Parte que o estudo não trouxe tem o peso repartido entre as outras.
  Matrícula limpa vale 1; com ponto de atenção, ou ainda não analisada, 0,5 (e a nota sai como
  provisória); pendência grave vale 0 e trava a nota em 39, com ou sem estudo. Gasto igual ou
  acima do valor de mercado trava em 30; folga menor que 5%, em 49.
- **Usos e teto de lance** (`Motor.usos`): para cada uso, a conta à vista pelo lance mínimo e o
  maior lance que ainda bate a meta daquele uso (margem na revenda, retorno no aluguel e na
  temporada, não pagar mais do que vale para morar).
- **Depois da reforma** (`Motor.reformado`): os anúncios do estudo misturam imóveis reformados e por
  reformar, e o valor provável fica no meio. Com reforma na conta, a venda e o aluguel sobem: o ganho é
  o maior entre uma parte do caminho até o topo da faixa do estudo (leve 50%, média 80%, pesada 100%)
  e uma parte do custo da obra voltando no preço (60%, 70%, 80%), com teto de 15%, 25% e 35% sobre o
  valor como está. O aluguel sobe pela faixa dele ou na mesma proporção da venda. A nota, os tetos e
  a Viabilidade usam o valor reformado; a premissa "A reforma sobe a venda e o aluguel" desliga isso.
- **O que conferir.** Com estudo, os avisos sobre a referência da lista dão lugar à distância
  entre a avaliação da Caixa e o valor de mercado, quando ela passa de 15%.
- **O entorno no mapa** (`entorno.js`, só em tela larga, com a ficha aberta): uma pilha de
  etiquetas de preço por rua, com os anúncios de venda e de aluguel que o estudo achou. O anúncio
  informa a rua, quase nunca o número; por isso a pilha da rua do próprio imóvel fica em cima dele
  e as outras, no ponto da rua mais perto do imóvel que esteja à vista. Anúncio sem rua, ou de rua
  que o mapa não tem carregada, fica fora e entra na conta do quadro. O círculo de 500 m leva a
  cor da nota de segurança e só aparece quando o imóvel foi achado na rua.
- **O que ainda não está no mapa.** Escolas, saúde, transporte, comércio e polícia em volta: os
  pacotes de mapa não levam a camada de pontos de interesse (`pois`), e a página não consulta
  serviço de fora. O caminho é incluir a camada em `geo/empacotar_brasil.py`. Ocorrências de
  segurança como pontos: o estudo guarda a segurança em texto, sem o lugar de cada ocorrência.

## Atualizar a página no aplicativo

```
python3 app/montar.py --saida PASTA --alvo mcf        # PASTA precisa ter fonts/noto-*.json
cp PASTA/index.html lovable/public/radar/index.html
(cd lovable && sha256sum $(awk '{print $2}' SHA256SUMS) > SHA256SUMS.novo && mv SHA256SUMS.novo SHA256SUMS)
```

Depois, no Lovable: pedir para baixar `lovable/public/radar/index.html` deste repositório (pelo
endereço com o commit) e conferir o resumo.

## Ensaios

- `app/testes/hospede.test.mjs PASTA_HOSPEDADA PASTA_DA_PAGINA_SOLTA`: a página hospedada com um
  aplicativo, um banco e uma IA de mentira (login, gravação por pessoa, fotos, IA, troca de rota,
  a ficha com e sem estudo, a matrícula na nota, o entorno no mapa). Com
  `RADAR_ESTUDO_REAL=arquivo.json` (uma linha de `radar_estudos`), grava em `/tmp/real-*.png` as
  telas com um estudo de verdade; se o imóvel do estudo está na lista do ensaio, as telas são as
  dele. `RADAR_TELA_PC=1366x768` troca o tamanho da tela de computador.
- `app/testes/motor.test.js PASTA_DOS_DADOS`: as contas, a nota final refeita à mão, os tetos por
  uso e o caso real de 20/12/2026.
- `lovable/testes/avaliador.test.ts PASTA_DOS_DADOS` (Deno): a função `radar-avaliador` de verdade,
  com o pacote da IA de verdade, contra banco, balde e IA de mentira (quem pode, o caminho inteiro,
  links inventados, tetos, terreno, falhas e retomada, turno pausado, prazo, pedidos simultâneos).
  `PASTA_DOS_DADOS` é a pasta `data/` de uma publicação (`meta.json` e `imoveis.json.gz`).
- `lovable/testes/sincronizar.test.ts PASTA_PUBLICADA` (Deno): a função `radar-sincronizar` de
  verdade contra banco, balde e GitHub de mentira (primeira carga, versão nova, arquivo que não
  bate, mapa novo, limpeza, relato das listas).
- `lovable/testes/moldura/`: um aplicativo mínimo em Vite com a `RadarMoldura.tsx` de verdade e a
  tela do Admin. Em `public/`, ligar `radar` à pasta hospedada, `supabase-falso.js` ao de
  `app/testes/` e `sb/storage/v1/object/public/radar/{pub/<versão>/data,mapa/<recorte>}` à saída
  do `app/publicar.py`; `npx vite` e `node ver.mjs`.
