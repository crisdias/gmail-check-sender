# Servidor opcional de listas

Este serviço baixa os domínios do [Phishing Army](https://phishing.army/) e do [Disposable Email Domains](https://github.com/disposable-email-domains/disposable-email-domains) no início e a cada quatro horas. Ele publica um arquivo único com as duas listas. Se a atualização falhar, conserva a última cópia válida e tenta novamente em 30 minutos.

Consulte os [termos do Phishing Army](https://phishing.army/license/) e as condições das [fontes originais](https://phishing.army/sources/) antes de usar ou redistribuir as listas. A lista de endereços descartáveis é [CC0](https://github.com/disposable-email-domains/disposable-email-domains#license). Mantenha os dados em ambiente privado.

## Executar

Com Python 3.11 ou posterior, na pasta `server/`, execute `python3 -B feeds.py`. Outra opção é usar `docker compose up -d --build`. As duas opções escutam no endereço de loopback, porta 8796. Use `docker compose down` para parar os contêineres e manter o volume.

- `GET /health` retorna HTTP 200 quando a cópia tem até 24 horas. Antes da primeira atualização ou se a cópia vencer, retorna 503.
- `GET /v1/feeds.json` retorna o último arquivo gerado, com `version`, `generatedAt` em UTC, `phishing` e `disposable`. Não aceita parâmetros.

O serviço não autentica clientes. Restrinja o acesso na rede e configure um proxy HTTPS no seu próprio domínio, na porta 443, com certificado confiável. Encaminhe apenas a rota de leitura das listas para o serviço local. O proxy pode registrar IPs e horários de atualização. O serviço não registra as requisições.

## Gerar uma cópia com listas

Na raiz do projeto, execute `python3 tools/with_feeds.py listas.example`, trocando `listas.example` pelo nome DNS do seu servidor. Use só o nome do host, sem caminho, protocolo ou porta. A pasta gerada `build-local/` contém a extensão configurada. Carregue essa pasta em vez de `extension/`. Não mantenha as duas cópias ativas no mesmo perfil. O gerador não altera o manifesto padrão nem o ZIP da demonstração.

A extensão adiciona permissão de agendamento e acesso HTTPS ao host escolhido. Ao instalar, a cada quatro horas, ao iniciar se necessário ou ao clicar em **Atualizar**, faz GET de `/v1/feeds.json` sem cookies, parâmetros, referenciador ou redirecionamentos. A extensão rejeita downloads com mais de 6 MB e listas com mais de 250 mil entradas cada. Ela conserva a última cópia local se perder conexão. O painel sinaliza quando a cópia tem mais de 24 horas.
