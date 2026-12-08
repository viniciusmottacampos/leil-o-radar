# Dívidas, fotos e laudo: o que dá para trazer para o Radar

Pesquisa de 07/12/2026. Preços e regras mudam: confira na fonte antes de contratar.

## 1. Dívidas do imóvel

### IPTU e taxas da prefeitura

Não existe um birô nacional de dívida de IPTU. A dívida fica em cada
prefeitura e a chave é a **inscrição do imóvel** (em São Paulo, o cadastro
ou SQL), não o CPF do dono. O que existe são empresas que automatizam a
consulta de cada prefeitura e entregam por API:

| Fornecedor | O que consulta | Chave | Preço |
|---|---|---|---|
| Infosimples | São Paulo: [Débitos de IPTU](https://infosimples.com/consultas/pref-sp-sao-paulo-debitos-iptu/) | cadastro do imóvel | ver abaixo |
| Infosimples | Rio de Janeiro: [Certidão Tributária de IPTU](https://infosimples.com/consultas/pref-rj-rio-janeiro-cert-trib/) (cotas em aberto) e [Emissão de IPTU](https://infosimples.com/consultas/pref-rj-rio-janeiro-iptu/) | inscrição imobiliária | ver abaixo |
| Infosimples | Belo Horizonte: [CND de IPTU](https://infosimples.com/consultas/pref-mg-belo-horizonte-cndiptu/); Jundiaí: [Certidão Tributária de IPTU](https://infosimples.com/consultas/pref-sp-jundiai-cert-trib-iptu/); Campinas: [Parcelas de IPTU](https://infosimples.com/consultas/pref-sp-campinas-iptu/) | inscrição (Jundiaí pede também CPF/CNPJ) | ver abaixo |
| Infosimples | RJ: [Taxa de Incêndio dos Bombeiros](https://infosimples.com/consultas/bombeiros-rj-taxa-incendio/), com certidão de débitos do imóvel | inscrição predial e município | ver abaixo |
| IPTU API (iptuapi.com.br) | dados de IPTU por endereço ou SQL em São Paulo, Belo Horizonte e Recife. Pode servir para achar o cadastro a partir do endereço. A testar | endereço ou SQL | não conferido |
| HathData | certidões municipais por API | varia | "centavos por certidão", sob consulta |

Infosimples, [modelo de cobrança](https://infosimples.com/consultas/precos/):
pré-pago, franquia mínima de R$ 100 por mês, R$ 100 de crédito para testar
por 30 dias. A tabela de preço base estava vazia na página; pelos exemplos
dela, a consulta custa R$ 0,22 no começo e cai até R$ 0,10 com volume, e
algumas têm adicional (o exemplo usa R$ 0,04). Falha técnica não é cobrada;
"nada consta" é.

Cobertura: só as prefeituras que o fornecedor já automatizou. Para outras
cidades, a Infosimples aceita pedido de consulta nova.

**De onde vem a inscrição.** O anúncio de cada imóvel no site da Caixa traz
a inscrição imobiliária e a matrícula. A lista em CSV, que alimenta o
Radar, não traz. Hoje a pessoa copia do anúncio ou manda o Claude ler a
matrícula (aba Matrícula). Para automatizar, falta ler o anúncio de cada
imóvel, e o site da Caixa barra robô.

A Direct Data (já usada na MCF) tem certidão municipal por CPF ou CNPJ. É
da pessoa, não do imóvel: não resolve este caso.

### Condomínio

Não achei birô nem API. Quem informa é o síndico ou a administradora, por
declaração de débitos. A Caixa paga um corretor credenciado para ajudar o
comprador, e a campanha do RJ de novembro de 2026 diz que o corretor ajuda
a levantar esses débitos. Sinais indiretos: penhora do condomínio averbada
na matrícula e ação de cobrança contra a unidade (consulta de processos por
API: Escavador, Judit, Jusbrasil, todos pagos).

### Quem paga

- **Leilão**: condomínio e IPTU ficam todos com o comprador
  ([perguntas frequentes da Caixa](https://www.caixa.gov.br/voce/habitacao/imoveis-venda/perguntas-frequentes/Paginas/default.aspx)).
- **Venda online e compra direta**: vale o que está no anúncio. O texto mais
  comum hoje: tributos com o comprador quando a dívida é menor que 10% da
  avaliação, e a Caixa paga tudo quando passa; condomínio com o comprador
  até 10% da avaliação, e a Caixa paga o que passar. Há anúncios com regra
  mais antiga (tudo com o comprador) e campanhas em que a Caixa paga tudo.
- As Regras da Venda Online (versão 075) dizem que a Caixa decide, imóvel a
  imóvel, se paga; que o comprador tem 60 dias depois da proposta para
  mandar os comprovantes; e que o pagamento pela Caixa pode levar até 120
  dias.

É essa lógica que está em `Motor.dividas` e na aba Dívidas da ficha.

### Matrícula

Vem de graça no anúncio da Caixa. A certidão atualizada sai pelo registro de
imóveis eletrônico (ONR), paga, por imóvel.

O arquivo do anúncio tem endereço fixo:
`venda-imoveis.caixa.gov.br/editais/matricula/UF/NÚMERO.pdf`, com o número
do imóvel completado com zeros até 13 dígitos. A busca na internet devolve
matrículas nesse endereço, no próprio site da Caixa: `PB/8444426087950.pdf`,
`SP/1555526484092.pdf` e, com zeros à esquerda, `CE/0000010208266.pdf`
(imóvel 10208266). O mesmo formato aparece em projetos públicos que leem a
lista da Caixa (`vinirib/caixa-csv-mirror`, `ldmaster/simplified-auction` e
atores na Apify). Um pedido de teste feito por servidor voltou com erro, sem
dizer se a recusa foi da Caixa ou da ferramenta; não houve nova tentativa por
outro caminho. O formato está confirmado; o link de cada imóvel só se confere
abrindo.

Dois detalhes desses arquivos pesaram no desenho da análise: boa parte é
folha escaneada, às vezes com um texto de reconhecimento de letras por baixo
que troca letra por número ("IM6VEL"), e os editais da Caixa avisam quando o
imóvel tem "gravame/penhora/indisponibilidade averbada na matrícula", com a
regularização por conta de quem compra, e mandam o interessado tirar a
matrícula atualizada por conta própria antes da proposta.

Na página publicada, a aba Matrícula usa esse endereço como link: a pessoa
baixa o PDF e solta na ficha, e o Claude faz a análise na conta dela. Buscar
o arquivo sozinho, com um toque só, pede servidor próprio (a página publicada
não faz pedido a outro site) e depende de a Caixa entregar o arquivo a esse
servidor, sem contornar a proteção contra robôs do site.

## 2. Laudo e fotos

- **O laudo de avaliação da Caixa não sai.** As Regras da Venda Online
  dizem que ele é protegido por sigilo comercial e não é entregue ao
  cliente (item 21.4.2; art. 6º, I, do Decreto 7.724/2012 e art. 22 da Lei
  de Acesso à Informação). Nenhum birô vende.
- **As fotos do anúncio já são desse laudo.** A Caixa avisa que descrição,
  fotos e áreas vêm do laudo feito quando o crédito foi concedido e podem
  não refletir o estado atual.
- **Leilão judicial** é outro caso: o laudo do perito, com fotos, fica no
  processo e costuma estar no site do leiloeiro.

De onde tirar imagem, então:

| Fonte | O que dá | Custo |
|---|---|---|
| Foto do anúncio da Caixa | a foto do laudo antigo, quando há | grátis; mostrar dentro do sistema pede um servidor, e não dá para baixar em massa |
| Google Maps Embed API | mapa, satélite e Street View embutidos na ficha | [sem custo e sem limite](https://developers.google.com/maps/documentation/embed/usage-and-billing), com chave |
| Google Street View estático | uma foto da fachada, como imagem | [10 mil por mês grátis, depois US$ 7 por mil](https://developers.google.com/maps/billing-and-pricing/pricing) |
| Google mapa estático (satélite) | o lote visto de cima | 10 mil por mês grátis, depois US$ 2 por mil |
| Mapillary | fotos de rua de colaboradores | grátis, com cadastro |
| Vistoria sob demanda (Hauseful, Vistoria Completa, engenheiro local) | fotos novas, por fora | por visita |
| Fotos do usuário | visita, fachada, anúncio | já está no Radar (aba Fotos) |

Dentro do artefato do Claude, imagem de outro endereço e página embutida
não carregam: por isso a prévia mostra a maquete 3D e as fotos guardadas, e
abre Street View e satélite por link. Num servidor próprio, o Street View
entra direto na ficha.

## 3. Auket

[auket.com.br](https://auket.com.br/): Solo a R$ 89,90 por mês e Plus perto
de R$ 180 (menos no plano anual), com 7 dias de teste. Tem busca com mais
de 20 filtros, mapa, alertas por e-mail e WhatsApp, carteiras com funil em
lista, cartões ou kanban, diário, documentos e fotos do projeto, análise
financeira (ROI, TIR, payback, cap rate, rendimento sobre o custo,
financiamento, fluxo de caixa), mapa de lances e, no Plus, despesas e
planejado × realizado, relatórios para compartilhar e gestão em equipe.

O que o Radar já cobre: quadro por etapas, diário, fotos, viabilidade com os
mesmos indicadores, tabela de lances e previsto × realizado. O que o Auket
tem e o Radar não: alertas, histórico de preço, relatórios para
compartilhar, equipe e controle de despesas linha a linha. O que o Radar
tem e ele não mostra: a conta pronta em cada imóvel da lista, a regra de
quem paga a dívida entrando na conta, a análise da matrícula e o mapa com a
maquete.

## 4. Ordem sugerida para pôr em produção

1. Chave do Google Maps (Embed): Street View e satélite dentro da ficha.
2. Conta de teste na Infosimples: validar São Paulo e Rio com 20 imóveis,
   usando a inscrição do anúncio.
3. Guardar a inscrição por imóvel (digitada, lida da matrícula ou do
   anúncio) e consultar o IPTU sob demanda, só nos imóveis que a pessoa
   acompanha: o custo fica em centavos por imóvel analisado.
4. Condomínio: fluxo de pedido ao corretor credenciado e à administradora,
   com o valor entrando na ficha.

## Posição do imóvel e "varredura" da rua (08/12/2026)

O caso que abriu o assunto: casa em Itaipuaçu (Maricá), anúncio com "n. 219".
O cadastro do Censo não tem esse número na avenida; o geocodificador ficou
com o número mais próximo, o 11, a 630 m. Na rua, a placa diz quadra 9,
lote 11, casa 1.

- **Varrer a rua por imagem, com IA.** Não cabe na página publicada (ela não
  alcança outro site). Num servidor próprio, o preço não é o problema: a API
  de imagem estática do Street View tem 10 mil imagens por mês sem custo e
  US$ 7 por mil depois disso, e a consulta de metadados é livre; cada imagem
  sai com até 640 x 640 pixels. O problema são os termos da plataforma do
  Google Maps: proíbem baixar em lote imagens do Street View e criar conteúdo
  a partir do conteúdo do Google Maps (os exemplos citam digitalizar coisas a
  partir das imagens do Street View). Ler placa por máquina para gerar a
  posição do imóvel cai aí, pela leitura de quem escreve estas notas, que não
  é advogado.
- **Imagem aberta.** O Mapillary tem imagens de rua com licença CC BY-SA e
  API, e pode entrar em rotina automática; a cobertura depende de voluntários
  e é irregular. Não foi conferida para as ruas da lista.
- **O que resolve sem imagem.** A quadra e o lote estão na matrícula e,
  muitas vezes, na foto do anúncio. O cadastro do Censo tem quadra e lote
  como complemento do endereço, e o geocodificador já casa por eles quando o
  anúncio traz ("lote": 1.278 imóveis; "quadra": 1.232). Falta ligar a
  quadra e o lote lidos na matrícula a essa busca, o que pede servidor.
- **O que foi feito agora.** Aviso de posição aproximada para 2.934 imóveis
  em que o "vizinho" estava a mais de 20 números; arquivo de posições
  conferidas; e o campo de colar coordenadas na ficha.

## Street View embutido na ficha (08/12/2026)

- **Na página publicada, não dá.** Ela não carrega conteúdo de outro site,
  nem em quadro nem em imagem. O que cabe é o atalho: o botão "Rua", no
  palco, e o atalho da aba Fotos abrem o Street View no ponto, em outra
  janela.
- **Em hospedagem própria, o quadro do Google funciona e é gratuito** (API
  de incorporação de mapas, modo Street View, com chave), mas os termos da
  plataforma proíbem mostrar imagem do Street View na mesma tela de um mapa
  que não seja do Google (item 3.2.3 (e)). O mapa do Radar não é do Google.
  Logo: nada de Street View embaixo da maquete, ao lado ou numa aba do palco
  enquanto o mapa estiver à vista.
- **Saídas:** abrir a rua em tela cheia, sem o mapa atrás (um toque para ir
  e outro para voltar); ou trocar o mapa do Radar pelo do Google (10 mil
  carregamentos por mês sem custo e US$ 7 por mil depois); ou manter o
  atalho para fora.

