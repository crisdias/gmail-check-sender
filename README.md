# Remetente · Gmail Check Sender

O Remetente mostra quem enviou uma mensagem e quais domínios aparecem nos links. Se alguém usar o nome de um contato confirmado com um endereço novo ou se o texto de um link mostrar um domínio diferente do destino, você verá um aviso ao lado do remetente.

A extensão roda no Gmail para computador, em navegadores baseados no Chromium 120 ou posterior. A instalação padrão consulta apenas o Gmail e dispensa chave de API ou servidor próprio.

## Arquitetura cliente-servidor

![O Gmail fornece os dados da mensagem à extensão. Um servidor opcional reúne listas públicas e as fornece à extensão. A análise acontece no navegador.](docs/arquitetura.svg)

**Ao abrir uma mensagem**, a extensão lê o remetente e os links no Gmail e consulta os cabeçalhos da mensagem original. O navegador faz as verificações e exibe os alertas sem abrir os links.

**O servidor opcional** baixa e valida duas listas públicas a cada quatro horas. Uma reúne domínios associados a phishing e a outra, serviços de e-mail descartável. As listas não estão incluídas no repositório.

Para usar essas listas, [configure a extensão para acessar seu servidor](server/README.md). Ela baixa as duas listas completas por HTTPS em um único arquivo (`GET /v1/feeds.json`). A atualização independe das mensagens que você abre.

Se um link aponta para `loja.example`, por exemplo, a extensão procura esse domínio na lista de phishing salva no navegador. O servidor não recebe o domínio consultado, o remetente nem a mensagem. Se ficar fora do ar, a extensão continua usando a última cópia disponível.

## Instalação

1. Baixe o projeto em **Code → Download ZIP** e descompacte em uma pasta permanente, ou clone o repositório.
2. Abra `chrome://extensions`, ative **Modo do desenvolvedor** e clique em **Carregar sem compactação**.
3. Escolha a pasta [extension](extension) que contém `manifest.json`. Recarregue a aba do Gmail.
4. Abra uma mensagem e clique no indicador ao lado do nome do remetente. Clique em cada domínio para ver as verificações.

A instalação é manual. Após atualizar os arquivos, recarregue a extensão e a aba do Gmail. Use **Remover** no gerenciador de extensões para desinstalar.

## Como interpretar os resultados

**Domínio autenticado** indica que o Gmail registrou aprovação no DMARC e que o Remetente não encontrou outros alertas. O painel mantém os resultados de SPF e DKIM, inclusive falhas isoladas. Uma aprovação de domínio não garante a identidade da pessoa nem o conteúdo da mensagem. Confira pedidos de pagamento por outro canal.

**Links** lista até 128 endereços HTTP(S) de até 8.192 caracteres, agrupados por domínio. Se os resultados divergirem, os números seguem a ordem dos links no HTML da mensagem. O painel mostra o que foi possível verificar em cada caso.

- Compara o domínio exibido no texto com o endereço de destino. Um botão como “Ver pedido” não fornece domínio para comparação.
- Procura imitações de algumas marcas, caracteres invisíveis, nomes internacionalizados e credenciais na URL.
- Interpreta até três redirecionamentos do Google com destino explícito e reconhece alguns encurtadores. A extensão não visita os destinos. Outros redirecionamentos podem passar despercebidos.
- Consulta a lista de phishing quando configurada. **Lista indisponível** significa que essa verificação não foi feita.

**Contatos** permite guardar manualmente até 500 pares de nome e endereço no navegador. Abra o popup, digite por exemplo `Lia Torres <lia@estudio.example>` e analise. Confirme o contato apenas se já tiver verificado o endereço por outro canal. A lista vale para todas as contas do mesmo perfil do navegador. Você pode remover cada entrada no popup.

## Privacidade e limites

O script de conteúdo tem acesso à página do Gmail. Lê os dados do remetente, textos e URLs dos links e consulta [Mostrar original](https://support.google.com/mail/answer/29436?hl=pt-BR) com a sessão do próprio Gmail. A leitura da resposta para ao encontrar o fim dos cabeçalhos ou atingir 1 MiB. A resposta pode incluir parte do corpo. O script descarta o texto bruto e mantém em memória na aba os campos de análise de até 150 mensagens. O processamento ocorre no navegador, sem telemetria ou histórico persistente de mensagens.

A extensão interpreta o primeiro campo Authentication-Results quando identificado como mx.google.com. Não recalcula assinaturas. O indicador depende do HTML e de uma rota interna do Gmail, que podem mudar. Se aparecer **Tentar novamente**, a consulta ao original falhou. A análise local dos links e do endereço continua disponível. O popup também aceita cabeçalhos colados manualmente.

## Desenvolvimento

O código da extensão usa JavaScript sem dependências. Para executar os testes unitários e gerar o ZIP e a demonstração com exemplos fictícios, use Node.js 26 e Python 3.11 ou posterior.

```sh
node --test --test-isolation=none tests/*.test.js
(cd server && python3 -B -m unittest -v)
python3 tools/build.py
python3 -m http.server -b 127.0.0.1 -d dist 8795
```

Abra [a demonstração local](http://127.0.0.1:8795/). Para o teste de integração, use Playwright com Chromium e Firefox instalados. Em outro terminal, na raiz do repositório, execute os comandos abaixo.

```sh
npm install --no-save --package-lock=false playwright-core
npx playwright-core install chromium firefox
node tests/browser.cjs
node tests/preview.cjs
```

O primeiro teste carrega a extensão no Chromium com perfil descartável, intercepta o Gmail e verifica as requisições. O segundo testa a demonstração no Chromium e no Firefox. A extensão em si foi testada no Chromium.

Para testar a versão opcional sem rede nem servidor real em uma cópia limpa, execute `python3 tools/with_feeds.py listas.example` e depois `node tests/browser.cjs --with-feeds`. O primeiro comando gera novamente a pasta local de teste. O navegador bloqueia a conexão, e o teste verifica se as regras locais continuam disponíveis.
