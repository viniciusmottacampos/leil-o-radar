# O Radar dentro do MCF Capital App

Esta pasta é a cópia do que está instalado no aplicativo (projeto do Lovable, publicado em
mcfcapital.com.br). O aplicativo tem repositório próprio; aqui fica a origem, para conferir e
para reinstalar. A página do Radar é a mesma do artefato: muda só quem a hospeda.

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
| `supabase/migracao-radar.sql` | aplicada como migração | tabelas, baldes e políticas |
| `testes/` | não vai | ensaios que rodam aqui |

`SHA256SUMS` lista os arquivos instalados com o resumo de cada um.

## Como as partes conversam

```
tela do Admin ── envia a lista (.csv) ──> balde radar-privado/listas + tabela radar_listas
        GitHub Actions (lista.yml, a cada 15 min) ── pergunta ──> radar-fila
        processa: lista > posições > contornos > mapa (quando precisa) > dados > conferência
        publica nos ramos "publicado" (manifesto + data/) e "mapa-<marca>"; relato no ramo "estado"
radar-sincronizar (a cada 10 min, pelo botão do Admin ou chamada pelo processamento)
        lê o manifesto, copia o que falta para o balde "radar", confere o SHA-256 de cada arquivo
        e troca a versão em radar_config
página do Radar (moldura) ── lê radar_config ──> dados em radar/pub/<versão>/data/, mapa em radar/mapa/<recorte>/
```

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

## Atualizar a página no aplicativo

```
python3 app/montar.py --saida PASTA --alvo mcf        # PASTA precisa ter fonts/noto-*.json
cp PASTA/index.html lovable/public/radar/index.html
(cd lovable && sha256sum $(grep -v '^#' SHA256SUMS | awk '{print $2}') > SHA256SUMS)
```

Depois, no Lovable: pedir para baixar `lovable/public/radar/index.html` deste repositório (pelo
endereço com o commit) e conferir o resumo.

## Ensaios

- `app/testes/hospede.test.mjs PASTA_HOSPEDADA PASTA_DA_PAGINA_SOLTA`: a página hospedada com um
  aplicativo, um banco e uma IA de mentira (login, gravação por pessoa, fotos, IA, troca de rota).
- `lovable/testes/sincronizar.test.ts PASTA_PUBLICADA` (Deno): a função `radar-sincronizar` de
  verdade contra banco, balde e GitHub de mentira (primeira carga, versão nova, arquivo que não
  bate, mapa novo, limpeza, relato das listas).
- `lovable/testes/moldura/`: um aplicativo mínimo em Vite com a `RadarMoldura.tsx` de verdade e a
  tela do Admin. Em `public/`, ligar `radar` à pasta hospedada, `supabase-falso.js` ao de
  `app/testes/` e `sb/storage/v1/object/public/radar/{pub/<versão>/data,mapa/<recorte>}` à saída
  do `app/publicar.py`; `npx vite` e `node ver.mjs`.
