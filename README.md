# Remetente · Gmail Check Sender

O Remetente mostra quem enviou uma mensagem e quais domínios aparecem nos links. Se alguém usar o nome de um contato confirmado com um endereço novo ou se o texto de um link mostrar um domínio diferente do destino, você verá um aviso ao lado do remetente.

A extensão roda no Gmail para computador, em navegadores baseados no Chromium 120 ou posterior. A instalação padrão consulta apenas o próprio Gmail. Nenhuma conta adicional, chave de API ou servidor é necessário.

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

## Listas opcionais

Quem quiser consultar bases de phishing e e-mails descartáveis pode hospedar o [serviço de listas](server/README.md). Essa configuração exige uma cópia local da extensão com permissão para acessar um único servidor. O navegador baixa as listas completas independentemente das mensagens abertas. Não há listas de terceiros incluídas no repositório.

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
