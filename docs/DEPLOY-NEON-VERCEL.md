# Deploy: Neon + Vercel (2026-11-25)

## 1. Banco Neon de produção (`.env.neon`, endpoint `ep-floral-credit-…`)

Conferido só em leitura antes de qualquer mudança:

| Item | Resultado |
|---|---|
| Postgres | 17.12 |
| `_prisma_migrations` | 6 migrações aplicadas em 2026-11-22 (`user_baseline` até `login_throttle`), nenhuma falha ou rollback |
| Dados | todas as 13 tabelas com **0 linhas** (nenhum usuário, nenhum dado real) |
| `btree_gist` | disponível (1.7), ainda não instalado |
| Papel | `neondb_owner` (pode criar extensão) |

Como o banco estava vazio e só com migrações anteriores compatíveis, foi aplicado
`prisma migrate deploy`. Resultado:

- `20261122000000_multi_user` aplicada com sucesso.
- `prisma migrate status`: "Database schema is up to date!" (7/7).
- `btree_gist` 1.7 instalada pela migração.

A migração rodou pela conexão **direta** do mesmo endpoint (host sem `-pooler`), como a Neon
recomenda para migrações. A aplicação usa a URL com pooler.

## 2. Vercel

- CLI `vercel`: **não instalada** nesta máquina; não há `.vercel/` no projeto.
- MCP da Vercel: conectado na conta `engenharia-triunfo` (plano Hobby), time único
  "Engenharia triunfo".
- Projetos nesse time: `fleet-control`, `saas-triunfo`, `project-mxk68`, `speedbike-studio-api`,
  `speedbike-studio-api-wif2`, `speed-bike-server`. **Nenhum é este app** e nenhum está ligado ao
  repositório `Vkakarott/Controle-financeiro`.

O dono escolheu o time "Engenharia triunfo". Tentativa de criar o projeto `controle-financeiro`
ligado ao GitHub falhou:

> `400 repo_no_access`: "You need admin or write access to the repository "Controle-financeiro" to link it."

Ou seja, a integração GitHub da conta Vercel `engenharia-triunfo` não enxerga o repositório
`Vkakarott/Controle-financeiro`. Nada foi criado na Vercel.

Também não há login salvo da CLI (`vercel`), e os segredos (`DATABASE_URL`, `AUTH_SECRET`) não
devem ser digitados na conversa; o caminho seguro para eles é a CLI lendo do arquivo.

**Para destravar, o dono precisa fazer UMA destas:**

1. Dar acesso ao repositório: no GitHub, instalar/configurar o app Vercel na conta `Vkakarott`
   incluindo o repo `Controle-financeiro`, conectado à conta Vercel `engenharia-triunfo`
   (ou adicionar essa conta como colaborador com escrita no repo). Depois disso o projeto pode ser
   criado ligado ao Git e o deploy da branch sai sozinho a cada push.
2. Ou fazer login da CLI nesta máquina (`npx vercel login`, conta `engenharia-triunfo`). Aí dá para
   criar o projeto sem Git, enviar os segredos direto do arquivo (`vercel env add … < arquivo`) e
   fazer `vercel deploy` da branch local, sem a URL passar pela conversa.

## 3. Configuração pronta para o projeto na Vercel

- Framework: Next.js (detectado automaticamente).
- Build command: `npm run build` (já roda `prisma generate && next build`).
- Install command: padrão (`npm install`; o `postinstall` roda `prisma generate`).
- Branch para o deploy: `feat/redesign-phase-0`.
- Migrações **não** rodam no build; o banco já está atualizado. Para migrações futuras:
  `prisma migrate deploy` com `DIRECT_URL` apontando para o host sem `-pooler`.

Variáveis de ambiente (Production e Preview):

| Variável | Valor |
|---|---|
| `DATABASE_URL` | a URL do `.env.neon` (com `-pooler`) |
| `AUTH_SECRET` | novo segredo: `openssl rand -base64 32` (mínimo 16 caracteres; não reutilizar o local) |
| `TRUSTED_PROXY_HOPS` | `1` |
| `LOG_LEVEL` | `info` |

Não definir na Vercel: `AUTH_TRUST_HOST` (só fora da Vercel), `DATABASE_URL_TEST` (testes),
`DIRECT_URL` (só para migração), `OWNER_*` (só o script `seed:owner`).

## 4. Testes a fazer após o deploy

1. Cadastro de dois usuários (A e B) em `/signup`.
2. Login de cada um em `/signin`; senha errada é recusada.
3. Isolamento: dados criados por A não aparecem para B (telas e URLs diretas por id).
4. Token MCP: gerar token para A, chamar `/api/mcp` com ele e ver só os dados de A;
   sem token ou com token revogado deve dar 401.

## 5. Atualização: deploy feito (2026-11-25)

- O dono indicou que o time "Engenharia triunfo" **não** é o certo. Nada foi criado lá (conferido: só os 6 projetos antigos).
- Login da CLI trocado para a conta `vkakarott`. Time usado: **"Vitor's projects"** (`vitors-projects-79d105f1`).
- Projeto `controle-financeiro` criado e ligado ao GitHub `Vkakarott/Controle-financeiro`.
- Variáveis (Production e Preview): `DATABASE_URL` (lida do `.env.neon`, sem aparecer em saída),
  `AUTH_SECRET` (gerado novo, sem aparecer), `TRUSTED_PROXY_HOPS=1`, `LOG_LEVEL=info`.
- Deploy de produção da branch `feat/redesign-phase-0` (commit `671a71c`), feito pela CLI a partir
  da pasta local. A branch de produção do Git continua `main`.
- **URL: https://controle-financeiro-orpin-nu.vercel.app**

Testes feitos:

| Teste | Resultado |
|---|---|
| `/` sem login | 307 para `/signin` |
| `/signin`, `/signup` | 200 |
| `/api/mcp` sem token | 401, "Token ausente ou inválido." |

Não feitos pelo agente (exigem digitar senha em site de produção): cadastro, login, isolamento
por conta e token MCP com usuário real. Roteiro na seção 4. O token é criado com
`npm run token -- create <e-mail> "<nome>"` usando a `DATABASE_URL` do `.env.neon`.
