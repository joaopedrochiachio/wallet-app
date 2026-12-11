# Wallet AI

Aplicativo de finanças pessoais com um analista financeiro de IA, o **Cofi**. Ele organiza cartões, faturas, gastos recorrentes e metas, e explica o mês da pessoa em linguagem simples, sempre mostrando os números que usou para chegar a cada conclusão.

Interface inspirada na Apple Wallet, pensada primeiro para o celular e instalável como PWA.

![Next.js](https://img.shields.io/badge/Next.js_16-000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-20232a?logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind_4-06B6D4?logo=tailwindcss&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-DD2C00?logo=firebase&logoColor=white)
![OpenAI](https://img.shields.io/badge/OpenAI-412991?logo=openai&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white)

## Funcionalidades

**Finanças**
- Carteira de cartões com faturas, ciclo de fechamento, compras parceladas e pagamento de fatura
- Transações, gastos recorrentes e metas de economia
- Planejamento do mês com projeção de saldo dia a dia e calendário financeiro
- Importação de extratos e faturas em **PDF, OFX, CSV e TXT**, com leitura nativa de PDF e detecção de parcelas e cobranças recorrentes

**Cofi, o analista de IA**
- Chat com raciocínio visível: o Cofi mostra o que entendeu, quais dados consultou e por que chegou à resposta
- Informativo do mês gerado a partir de uma ficha de fatos calculada em TypeScript, para a IA não inventar números
- Diagnóstico financeiro com auditoria contábil local e determinística antes de qualquer chamada ao modelo
- Detecção de padrões de gasto, com memória do que a pessoa já respondeu sobre cada um
- Orientação de gasto em formatos que dá para seguir no dia a dia, e não "R$ 1,41 por dia"

## Arquitetura

```
app/               Páginas (App Router) e rotas de API
  api/ai/*         Chat, informativo, diagnóstico, padrões, importação e cotas
components/        UI por domínio (wallet, ai, planning, import, ui/macos…)
lib/services/      Regras de negócio: matemática financeira, análise do mês,
                   integração com a OpenAI, cotas e privacidade
lib/auth/          Verificação de tokens do Firebase no servidor
firestore.rules    Isolamento dos dados por usuário
middleware.ts      Bloqueio de varreduras e caminhos suspeitos
tests/             Testes unitários (node:test)
e2e/               Testes de interface (Playwright)
evals/ai/          Avaliação da qualidade das respostas da IA
```

**Princípio central:** todo número é calculado em código. O modelo de linguagem só interpreta e explica fatos que já vêm prontos e numerados, e cada achado aponta para a evidência de onde saiu.

## Segurança e privacidade

- Chaves de API ficam só no servidor; o navegador nunca fala direto com a OpenAI
- Tokens do Firebase verificados no servidor (assinatura RS256 com certificados x509)
- Regras do Firestore isolam os dados de cada usuário; cotas e logs de IA só podem ser escritos pelo servidor
- Cotas de uso por usuário e teto global de gasto com IA, com reserva atômica e bloqueio em caso de falha (fail-closed)
- Exclusão de conta e dados em conformidade com a LGPD

## Como rodar

Requer **Node.js 24** ou superior.

```bash
git clone https://github.com/joaopedrochiachio/wallet-app.git
cd wallet-app
npm install
cp .env.example .env.local   # preencha as chaves do Firebase e da OpenAI
npm run dev
```

Abra http://localhost:3000.

As variáveis estão documentadas em [`.env.example`](.env.example). As regras do Firestore são publicadas com `firebase deploy --only firestore:rules`.

## Conectar uma IA ao Wallet

Em **Perfil & Arquétipo → Integrações com IA**, cada pessoa pode conectar seu
ChatGPT/DOT ou outro cliente ao próprio Wallet. A integração oferece:

- **MCP por Streamable HTTP:** `/api/mcp`, com OAuth, descoberta e cadastro
  dinâmico de clientes. No ChatGPT, adicione um MCP personalizado, informe a URL
  HTTPS e escolha OAuth. Entre no Wallet e revise as permissões. A disponibilidade
  do recurso depende da conta e das políticas do ChatGPT.
- **REST:** `/api/v1`, com chave pessoal em `Authorization: Bearer …`.
  Para GPT Actions, importe `/api/integrations/openapi` e configure uma chave
  de API do tipo Bearer. Clientes MCP que aceitam Bearer também podem usar essa chave.
- **Permissões:** `wallet:read` consulta contexto, métricas, cartões, lançamentos,
  metas, previsões e notas; `wallet:write` cria lançamentos simples, metas e
  previsões, edita lançamentos simples/detalhes de metas e exclui lançamentos
  simples; `logs:write` acrescenta notas persistentes.
- Chaves exibidas uma única vez, validade configurável, revogação, últimas notas
  e histórico de alterações nas Configurações. Tokens são armazenados por hash,
  sempre vinculados ao usuário que autorizou a conexão. As coleções administrativas
  permanecem inacessíveis pelo SDK cliente nas regras atuais do Firestore.

No servidor, configure o Firebase Admin conforme `.env.example` e
`WALLET_PUBLIC_URL=https://seu-dominio`. A URL deve ser a mesma utilizada pelo
cliente e pelos metadados OAuth. Publique o app em HTTPS para conexões remotas.
Não coloque chaves de integração em código público, no navegador de outro site
ou em URLs. Nenhuma chave da OpenAI é necessária para usar a integração.

```bash
curl "$WALLET_URL/api/v1/context" \
  -H "Authorization: Bearer $WALLET_API_KEY"

curl "$WALLET_URL/api/v1/transactions" \
  -H "Authorization: Bearer $WALLET_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: almoco-2026-12-10-001" \
  -d '{"description":"Almoço","amount":25.50,"type":"out","category":"Alimentação","cardId":"ID_DA_CONTA","occurredAt":"2026-12-10T12:00:00-03:00"}'
```

`GET /context` fornece contexto financeiro sem dados de autenticação;
`GET /metrics?month=2026-12` calcula a atividade do mês e o fluxo de caixa,
separados dos saldos atuais. O calendário usa America/Sao_Paulo. As definições
acompanham os números para a IA interpretar corretamente. A API não chama um
modelo para calcular métricas.

Listas usam `limit` (1–100), `cursor` e `q`. A busca é aplicada a cada página;
percorra `nextCursor` até `null`. Métricas recusam coleções acima de 10.000
registros para não apresentar totais incompletos. Há uma cota persistente de
120 requisições/minuto por integração. Gravações exigem `Idempotency-Key`
(REST) ou `idempotencyKey` (MCP), de 8 a 128 letras, números, `_` ou `-`.
Reutilize a mesma chave ao tentar novamente a mesma intenção. Mudar os dados
com a mesma chave retorna conflito. A gravação e a auditoria são atômicas.

Metas novas começam com saldo zero; previsões não confirmam pagamentos
automaticamente. Transferências, parcelas, pagamentos/baixas de fatura,
aportes/resgates e mudanças de séries seguem os fluxos próprios do aplicativo
para preservar a conciliação. A API não aceita campos internos, UID de outra
pessoa ou alterações arbitrárias no Firestore.

OAuth usa authorization code + PKCE S256, retorno exato previamente registrado,
vínculo ao recurso `/api/mcp`, códigos de uso único (5 minutos), access tokens
de 1 hora e refresh tokens rotativos (com suporte a `offline_access`), com autorização de até 90 dias. A revogação
na interface invalida os dois tokens. MCP suporta `2026-07-28`, `2025-11-25`,
`2025-06-18` e `2025-03-26` com respostas JSON sem sessão de servidor.
Referências: [autenticação no ChatGPT](https://developers.openai.com/plugins/build/auth),
[MCP Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http).

## Testes

```bash
npm test                     # testes unitários
npm run test:integrations     # REST, MCP, OAuth e isolamento financeiro
npm run test:integrations:ui  # configuração da integração e consentimento OAuth
npm run test:financial:ui    # interface: funcionalidades financeiras
npm run test:ai-chat:ui      # interface: chat da IA
npm run test:responsive:ui   # interface: responsividade
npm run eval:ai              # avaliação das respostas da IA
npm run lint
```

## Licença

[MIT](LICENSE) © João Pedro Chiachio de Paiva
