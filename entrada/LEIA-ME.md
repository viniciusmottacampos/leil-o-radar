# Entrada

É aqui que a lista da Caixa entra. O download é feito por uma pessoa; daqui
para frente tudo é automático.

## Passo a passo do dia

1. Abra a página [Lista completa de imóveis](https://venda-imoveis.caixa.gov.br/sistema/download-lista.asp)
   da Caixa, escolha **Todos** e clique em **Próximo**. O arquivo
   `Lista_imoveis_geral.csv` vai para a sua pasta de downloads.
2. Abra a [página de envio desta pasta](https://github.com/viniciusmottacampos/leil-o-radar/upload/main/entrada),
   arraste o arquivo e confirme em **Commit changes**.

Em cerca de um minuto o repositório valida a lista, atualiza `dados/caixa/`,
registra o que mudou e esvazia esta pasta. O resultado de cada processamento
aparece na aba **Actions**.

## Bom saber

- A Caixa regenera as listas à noite, por volta das 22h. Baixar de manhã pega
  a versão do dia.
- Se a opção **Todos** vier vazia, baixe os estados que interessam, um por um.
  Pode enviar vários arquivos de uma vez, com qualquer nome.
- Se o GitHub recusar o arquivo nacional pelo tamanho, envie os estados
  separados.
- Lista vazia ou incompleta não estraga nada: o repositório mantém a última
  versão boa.
