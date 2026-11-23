# SpaceDrums — Requisitos do Backend e Adaptação do Front

> Documento para quem vai implementar o backend. Ele traz o escopo, os requisitos, o modelo de dados, o contrato da API e as mudanças necessárias no front para consumi-la.
> Versão 1.1 — 2026-11-17 (decisões em aberto resolvidas: cookie httpOnly, `server/` no monorepo, downloads públicos do sistema, 7 dias, deploy local). Idioma do código: inglês; idioma do produto e da documentação: português.

## Sumário

1. [Visão geral e escopo](#1-visão-geral-e-escopo)
2. [Estado atual do front](#2-estado-atual-do-front)
3. [Requisitos funcionais](#3-requisitos-funcionais)
4. [Requisitos não funcionais](#4-requisitos-não-funcionais)
5. [Stack e arquitetura](#5-stack-e-arquitetura)
6. [Modelo de dados](#6-modelo-de-dados-postgresql)
7. [Contrato da API](#7-contrato-da-api)
8. [Segurança](#8-segurança)
9. [Adaptação do front](#9-adaptação-do-front)
10. [Testes e critérios de aceite](#10-testes-e-critérios-de-aceite)
11. [Marcos de implementação](#11-marcos-de-implementação)
12. [Fora de escopo](#12-fora-de-escopo-evolução-futura)
13. [Decisões tomadas e pontos em aberto](#13-decisões-tomadas-e-pontos-em-aberto)

---

## 1. Visão geral e escopo

SpaceDrums é uma bateria virtual: baquetas e pedal (ESP32-C3 + MPU-6500) enviam golpes por USB (Web Serial) para um front React que toca samples no navegador. Hoje **não existe backend**. A autenticação é simulada e todas as preferências ficam no `localStorage`.

### Dentro do escopo

| # | Funcionalidade | Resumo |
|---|---|---|
| 1 | Autenticação real | Cadastro, login (apelido ou e-mail), `GET /auth/me`, rotas protegidas, papel `admin`. |
| 2 | Configurações por usuário | Ajustes por peça e mapeamento (yaw/câmera/pedal) sincronizados com a conta. |
| 3 | Kits | Kits do sistema (somente leitura) e kits do usuário; trocar de kit aplica samples e ajustes. |
| 4 | Catálogo de samples e upload `.wav` | Samples do sistema e samples enviados pelo usuário. |
| 5 | Administração | Admin gerencia kits e samples do sistema. |
| 6 | Infra | Docker Compose (api + postgres), OpenAPI, testes, seed. Execução apenas local (`localhost`); não há deploy em nuvem nesta versão. |

### Fora do escopo (continua 100% no navegador)

- Web Serial, protocolo do firmware, `DeviceSession`, detecção de golpes e sincronismo de clock.
- Reprodução de áudio (`AudioEngine`), metrônomo e câmera/MediaPipe (nenhum frame de vídeo é enviado ao servidor).
- Gravação e histórico de golpes ou sessões (ver [seção 12](#12-fora-de-escopo-evolução-futura)).

### Princípio de arquitetura: offline-first

O app precisa continuar usável **sem servidor e sem login** (modo Demo e uso local com hardware). O backend é uma camada de persistência e sincronização, não um requisito para tocar. O `localStorage` continua como cache e fallback (ver [seção 9](#9-adaptação-do-front)).

---

## 2. Estado atual do front

Stack: Vite 8, React 19, TypeScript 6, React Router 7, Tailwind v4. Alias `@` → `src`. Testes com vitest (`src/**/*.test.ts`, ambiente `node`).

### 2.1 Arquivos que o backend vai substituir ou alimentar

| Arquivo | O que faz hoje | Mudança |
|---|---|---|
| `src/components/auth/useFakeAuth.ts` | `login`, `register`, `logout`, `getToken`. Grava `'mock-token'` em `sd-token` e **ignora** as credenciais. | Trocar por auth real com cookie httpOnly; a chave `sd-token` deixa de existir (seção 9.2). |
| `src/app/router.tsx` | `RequireAuth` só checa se `getToken()` existe. | Validar sessão via `GET /auth/me` (o cookie não é legível pelo JS); tratar 401. |
| `src/settings/sampleSettings.ts` | Ajustes por peça. `loadSettings`/`saveSettings` em `spacedrums:settings:v1`. | Sincronizar com `PUT /me/settings` (seção 9.3). |
| `src/mapping/mappingConfig.ts` | `MappingSettings` em `spacedrums:mapping:v2` (a v2 entrou com o ride e as zonas da câmera). | Idem. |
| `src/audio/samples.ts` | Catálogo embutido `BUILTIN_SAMPLES` (11 itens), `sampleById`, `pickSampleId`. | Catálogo vindo da API, com os 11 atuais como fallback (seção 9.4). |
| `src/audio/audioEngine.ts` | `AudioEngine.load` faz `fetch(def.file)` e `decodeAudioData` (linha ~147). | `file` passa a poder ser URL da API (`fetch` com `credentials: 'include'` para samples do usuário; os do sistema são públicos). |
| `src/kits/kitRepository.ts` | Interface `KitRepository` + `localKitRepository` (kits do usuário em `spacedrums:kits:v1`; do sistema em `SYSTEM_KITS`, `src/kits/kits.ts`). `KitProvider` aplica o kit em `SampleSettingsProvider.replaceAll`; seleção em `spacedrums:kit:v1`. | Implementar `KitRepository` com `GET/POST/PUT/DELETE /kits` e trocar o `kitRepository` exportado. `KitError` usa os mesmos códigos da API (`CONFLICT`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR`). Na seleção, chamar `POST /me/settings/select-kit` (ids do seed ↔ `system-*`). |
| `src/audio/sampleRepository.ts`, `src/api/client.ts` | `apiSampleRepository` já implementa `GET/POST/DELETE /samples` conforme o contrato (7.5); `src/api/client.ts` cobre 9.1. Ativos só com `VITE_API_URL` definido (`.env.example`); sem ele o botão "Enviar sample" fica desabilitado. | Subir a API e definir `VITE_API_URL`. Falta chamar `GET /samples` no login e `setRemoteSamples(list)` (`src/audio/samples.ts`) para o catálogo; `pickSampleId` ainda rejeita ids remotos ao carregar o `localStorage` antes do catálogo chegar. |
| `src/components/kits/KitControls.tsx` | Seletor de kit + salvar/salvar como novo/renomear/excluir. | Sem mudança; só trocar o repositório. |
| `src/components/auth/LoginForm.tsx`, `RegisterForm.tsx` | Campos `identifier`+`password` e `nickname`+`email`+`password` (mín. 8). | Exibir erros do servidor. |

### 2.2 Tipos que o backend precisa espelhar

Fonte da verdade: o código do front. Se divergirem, o front vence e este documento deve ser atualizado.

```ts
// src/settings/pieces.ts
type PieceId = 'kick' | 'snare' | 'hihat' | 'crash' | 'ride' | 'tom';

// src/settings/sampleSettings.ts
interface PieceSettings {
  sampleId: string;   // deve pertencer à mesma peça (pickSampleId rejeita outra peça)
  volume: number;     // 0..100, padrão 75
  threshold: number;  // slider 0..100, padrão 94 (invertido no hardware; o backend guarda o valor do slider)
  pitch: number;      // -32..+32 semitons, padrão 0
  pan: number;        // -64..+64, padrão 0
}
type PieceSettingsMap = Record<PieceId, PieceSettings>;

// src/mapping/yawZones.ts
type MappingSource = 'selected' | 'yaw' | 'camera';
interface YawSector { piece: PieceId; start: number; end: number } // graus, start inclusivo, end exclusivo
// src/mapping/cameraZones.ts — larguras de ombro relativas ao peito
interface CameraZoneConfig {
  dxSide: number;       // padrão 0.6,  faixa [0.2, 1.0]  (meia-largura do snare)
  dyHigh: number;       // padrão -0.6, faixa [-1.5, 0.0] (linha crash/ride; maior = mais baixa)
  stickOffsetY: number; // padrão 0,    faixa [0, 1.0]    (ponta da baqueta acima da mão)
}
interface MappingSettings {
  source: MappingSource;
  sectors: YawSector[];            // padrão: crash [-180,-60), hihat [-60,-20), snare [-20,20), tom [20,80), ride [80,180)
  pedalPiece: PieceId;             // padrão 'kick'; o pedal toca esta peça em qualquer modo
  lastCalibrationAt: number | null; // epoch ms
  cameraZones: CameraZoneConfig;   // ajuste manual das zonas do modo câmera
}

// src/audio/samples.ts
interface SampleDef { id: string; label: string; piece: PieceId; file: string; gain: number }
```

Samples atuais (ids que devem existir no seed, pois já estão gravados nos `localStorage` dos usuários):

| id | peça | label | gain | arquivo em `public/samples/` |
|---|---|---|---|---|
| `kick-acoustic` | kick | Kick_Acoustic_01.wav | 1 | `kick-acoustic.wav` |
| `kick-deep` | kick | Kick_Deep_02.wav | 1 | `kick-deep.wav` |
| `snare-crack` | snare | Snare_Crack_01.wav | 0.85 | `snare-crack.wav` |
| `snare-rim` | snare | Snare_Rim_01.wav | 0.8 | `snare-rim.wav` |
| `hihat-closed` | hihat | HiHat_Closed_01.wav | 0.55 | `hihat-closed.wav` |
| `hihat-open` | hihat | HiHat_Open_01.wav | 0.5 | `hihat-open.wav` |
| `crash` | crash | Crash_01.wav | 1 | `crash.wav` |
| `ride` | ride | Ride_01.wav | 1.2 | `ride.wav` |
| `tom` | tom | Tom_01.wav | 0.9 | `tom.wav` |
| `snare-vinyl01` | snare | Snare_Vinyl_01.wav | 0.65 | `snare-vinyl01.wav` |
| `tom-short` | tom | Tom_Short_01.wav | 0.9 | `tom-short.wav` |

> Parte dos `.wav` é sintética (`scripts/gen-samples.mjs`); `crash`, `ride`, `snare-vinyl01` e `tom-short` são arquivos manuais, que o script não gera. O seed deve copiá-los de `public/samples/` para o `UPLOAD_DIR`. **Mantenha os ids como estão.**

---

## 3. Requisitos funcionais

Prioridade: **M** = obrigatório, **S** = desejável.

### 3.1 Autenticação

| ID | Requisito | Prio. |
|---|---|---|
| RF-01 | Cadastro com `nickname`, `email` e `password`. Apelido e e-mail únicos (sem diferenciar maiúsculas). Senha com no mínimo 8 caracteres. | M |
| RF-02 | Login com `identifier` (apelido **ou** e-mail) e `password`. Define o cookie de sessão `httpOnly` com o JWT e devolve os dados do usuário (o token **não** vai no corpo). | M |
| RF-03 | `GET /auth/me` devolve o usuário da sessão. Cookie ausente, inválido ou expirado → 401. | M |
| RF-04 | `POST /auth/logout` apaga o cookie. Não há revogação do JWT no servidor nesta versão (JWT simples, sem refresh): um token copiado continua válido até expirar (7 dias). | M |
| RF-07 | Toda requisição que altera estado (POST/PUT/DELETE) é protegida contra CSRF (seção 8). | M |
| RF-05 | Usuários têm papel `user` ou `admin`. O primeiro admin vem do seed (variáveis de ambiente). | M |
| RF-06 | Limitar tentativas de login por IP e identificador. | S |

### 3.2 Configurações do usuário

| ID | Requisito | Prio. |
|---|---|---|
| RF-10 | `GET /me/settings` devolve os ajustes por peça, o mapeamento, o kit selecionado e `updatedAt`. Se o usuário não tiver registro, devolve os padrões. | M |
| RF-11 | `PUT /me/settings` substitui o conjunto inteiro, valida todos os campos com os limites da seção 2.2 e devolve o novo `updatedAt`. | M |
| RF-12 | O servidor valida que cada `sampleId` existe, **pertence à peça** correspondente e é acessível ao usuário (do sistema ou dele). | M |
| RF-13 | O servidor valida que os setores de yaw estão em `[-180, 180]`, com `start < end`, e que a lista não tem sobreposição. Valida também `cameraZones`: cada campo é um número finito dentro da faixa da seção 2.2 (fora da faixa: 422, ou limitar, como o front faz). | M |

### 3.3 Kits

| ID | Requisito | Prio. |
|---|---|---|
| RF-20 | Listar kits visíveis ao usuário: os do sistema e os dele. | M |
| RF-21 | Um kit tem nome e, para cada uma das 6 peças, um sample e os ajustes (`volume`, `threshold`, `pitch`, `pan`). | M |
| RF-22 | Kits do sistema (Standard, Rock, Jazz, Electronic) são somente leitura para usuários comuns. | M |
| RF-23 | O usuário cria, edita, renomeia e exclui os próprios kits. | M |
| RF-24 | O usuário clona qualquer kit visível (`POST /kits/:id/clone`). O clone é dele e editável. | M |
| RF-25 | Excluir um kit que é o `selectedKitId` do usuário limpa essa seleção (`null`), sem apagar os ajustes atuais. | M |
| RF-26 | Nome do kit único por dono (sem diferenciar maiúsculas). | S |

### 3.4 Samples

| ID | Requisito | Prio. |
|---|---|---|
| RF-30 | Listar samples visíveis (sistema + do usuário), com filtro opcional por peça. | M |
| RF-31 | Upload de `.wav` (multipart) com `label` e `piece`. Limites na seção 8. | M |
| RF-32 | Download do arquivo (`GET /samples/:id/file`) para o `AudioEngine` decodificar. | M |
| RF-33 | O usuário exclui os próprios samples. Se o sample estiver em kits ou nos ajustes dele, a API recusa com 409 e lista os usos (kits). | M |
| RF-34 | O usuário só vê e baixa samples do sistema e os próprios. | M |

### 3.5 Administração

| ID | Requisito | Prio. |
|---|---|---|
| RF-40 | Admin cria, edita e exclui kits do sistema. | M |
| RF-41 | Admin envia e exclui samples do sistema. Excluir exige que nenhum kit ou ajuste os use, ou usa um substituto informado (ver 13). | M |
| RF-42 | Rotas `/admin/*` respondem 403 para quem não é admin. | M |

### 3.6 Plataforma

| ID | Requisito | Prio. |
|---|---|---|
| RF-50 | `GET /health` (sem auth) devolve 200 quando a API e o banco respondem. | M |
| RF-51 | OpenAPI 3 publicado em `/docs` (Swagger UI) e `/openapi.json`. | M |
| RF-52 | Seed idempotente: cria os 11 samples do sistema, os 4 kits do sistema e o admin. | M |

---

## 4. Requisitos não funcionais

| ID | Requisito |
|---|---|
| RNF-01 | Senhas com **argon2id** (ou bcrypt com custo ≥ 12). Nunca registrar senhas nem tokens em log. |
| RNF-02 | Toda entrada validada com schema (Zod). Erros de validação devolvem 422 no formato da seção 7.1. |
| RNF-03 | CORS restrito às origens da variável `CORS_ORIGINS` (o front em desenvolvimento roda em `http://localhost:5173`), com `Access-Control-Allow-Credentials: true`. Nunca usar `*` (incompatível com cookies). |
| RNF-04 | Tempo de resposta p95 ≤ 300 ms para `GET /me/settings` e `GET /kits` com banco local. O download de samples usa `Cache-Control` e `ETag`. |
| RNF-05 | Logs estruturados (JSON) com id de requisição. |
| RNF-06 | Migrations versionadas; nenhuma alteração manual no schema. |
| RNF-07 | Configuração só por variáveis de ambiente, com `.env.example` completo. |
| RNF-08 | Subir tudo com `docker compose up` (api + postgres + volume de uploads). |
| RNF-09 | Cobertura de testes de integração para todas as rotas (seção 10). |
| RNF-10 | LGPD básica: guardar só apelido, e-mail e hash da senha. Oferecer exclusão de conta (`DELETE /me`), que apaga também kits, samples e arquivos do usuário. |

---

## 5. Stack e arquitetura

Decisões fechadas: **Node + TypeScript** e **PostgreSQL**. As bibliotecas abaixo são recomendações; troque por equivalentes se houver motivo, mantendo o contrato da seção 7.

| Camada | Recomendação |
|---|---|
| Runtime | Node 22 LTS, TypeScript estrito |
| HTTP | Fastify (ou Express) |
| Validação | Zod |
| ORM e migrations | Prisma (ou Drizzle) |
| Senha | `argon2` |
| JWT e cookie | `@fastify/jwt` + `@fastify/cookie` (ou `jsonwebtoken` + `cookie`) |
| Upload | `@fastify/multipart` (ou `multer`) |
| Rate limit | `@fastify/rate-limit` |
| OpenAPI | `@fastify/swagger` + `@fastify/swagger-ui` (ou `zod-to-openapi`) |
| Testes | vitest + supertest (ou `fastify.inject`), com Postgres de teste |

### Estrutura sugerida

O backend fica na pasta `server/`, na raiz **deste repositório** (monorepo). Evite copiar os tipos do front (`PieceId`, `PieceSettings`, `MappingSettings`): importe-os de `src/` por alias de caminho no `tsconfig` do `server/`, ou extraia para uma pasta comum (ex. `shared/`) usada pelos dois. O `server/` tem o próprio `package.json` e o próprio `Dockerfile`; o front continua rodando com `npm run dev` fora do Docker.

```
server/
  src/
    app.ts                 # monta o Fastify, plugins, rotas
    server.ts              # listen
    config/env.ts          # lê e valida variáveis (Zod)
    modules/
      auth/                # rotas, serviço, schemas
      settings/
      kits/
      samples/
      admin/
    plugins/               # auth (JWT), error handler, cors, rate limit
    storage/               # leitura/escrita de arquivos (interface + implementação em disco)
    shared/                # PieceId, limites, validadores de setores
  prisma/ (schema.prisma, migrations/, seed.ts)
  test/
  Dockerfile
docker-compose.yml
.env.example
```

### Variáveis de ambiente (`.env.example`)

```
PORT=3333
DATABASE_URL=postgresql://spacedrums:spacedrums@db:5432/spacedrums
JWT_SECRET=troque-por-um-segredo-longo
JWT_EXPIRES_IN=7d
COOKIE_NAME=sd_session
COOKIE_SECURE=false          # true quando servido por HTTPS
CORS_ORIGINS=http://localhost:5173
UPLOAD_DIR=/data/uploads
MAX_UPLOAD_BYTES=2097152
MAX_USER_SAMPLES=20
MAX_USER_KITS=30
SEED_ADMIN_NICKNAME=admin
SEED_ADMIN_EMAIL=admin@example.com
SEED_ADMIN_PASSWORD=troque-esta-senha
```

### Armazenamento de arquivos

Disco local no `UPLOAD_DIR`, atrás de uma interface `Storage { save, read, delete }`, para trocar por S3 no futuro sem mexer nas rotas. Nome no disco: `<uuid>.wav` (**nunca** usar o nome enviado). Em Docker, `UPLOAD_DIR` é um volume nomeado.

---

## 6. Modelo de dados (PostgreSQL)

Convenção: tabelas e colunas em `snake_case`, datas em `timestamptz`.

```sql
CREATE TYPE piece AS ENUM ('kick','snare','hihat','crash','ride','tom');
CREATE TYPE user_role AS ENUM ('user','admin');

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nickname      text NOT NULL,
  email         text NOT NULL,
  password_hash text NOT NULL,
  role          user_role NOT NULL DEFAULT 'user',
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_nickname_uq ON users (lower(nickname));
CREATE UNIQUE INDEX users_email_uq    ON users (lower(email));

CREATE TABLE samples (
  id          text PRIMARY KEY,                 -- sistema: slug estável (ex. 'kick-acoustic'); usuário: uuid
  owner_id    uuid REFERENCES users(id) ON DELETE CASCADE,  -- NULL = sample do sistema
  piece       piece NOT NULL,
  label       text NOT NULL,
  file_name   text NOT NULL,                    -- nome no disco (<uuid>.wav) ou caminho do seed
  gain        real NOT NULL DEFAULT 1.0,        -- multiplicador do SampleDef.gain
  size_bytes  integer NOT NULL,
  duration_ms integer,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE kits (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id   uuid REFERENCES users(id) ON DELETE CASCADE,    -- NULL = kit do sistema
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX kits_owner_name_uq ON kits (coalesce(owner_id::text,'system'), lower(name));

CREATE TABLE kit_pieces (
  kit_id    uuid NOT NULL REFERENCES kits(id) ON DELETE CASCADE,
  piece     piece NOT NULL,
  sample_id text NOT NULL REFERENCES samples(id) ON DELETE RESTRICT,
  volume    smallint NOT NULL CHECK (volume BETWEEN 0 AND 100),
  threshold smallint NOT NULL CHECK (threshold BETWEEN 0 AND 100),
  pitch     smallint NOT NULL CHECK (pitch BETWEEN -32 AND 32),
  pan       smallint NOT NULL CHECK (pan BETWEEN -64 AND 64),
  PRIMARY KEY (kit_id, piece)
);

CREATE TABLE user_settings (
  user_id         uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  selected_kit_id uuid REFERENCES kits(id) ON DELETE SET NULL,
  pieces          jsonb NOT NULL,   -- PieceSettingsMap (cópia de trabalho)
  mapping         jsonb NOT NULL,   -- MappingSettings
  updated_at      timestamptz NOT NULL DEFAULT now()
);
```

Regras que o schema sozinho não garante (validar no serviço):

- `kit_pieces.sample_id` precisa ter `samples.piece = kit_pieces.piece` e ser do sistema ou do dono do kit.
- Todo kit tem **exatamente 6** linhas em `kit_pieces` (uma por peça).
- `user_settings.pieces` tem as 6 peças e cada `sampleId` é válido e acessível ao usuário; `mapping` segue RF-13.
- Excluir um sample em uso: o `ON DELETE RESTRICT` protege os kits. Para `user_settings.pieces` (JSON, sem FK), a API verifica no serviço e devolve 409.

### Por que `user_settings` guarda uma cópia de trabalho

O front edita os ajustes peça a peça, a qualquer momento, sem "salvar kit". Então o servidor guarda a **cópia de trabalho** do usuário (`pieces`) separada dos kits.

- Selecionar um kit **copia** os 5 ajustes do kit para `pieces` e define `selected_kit_id`.
- Editar um slider altera só `pieces`; o kit não muda.
- "Salvar como kit" (ou "Salvar alterações" num kit do próprio usuário) grava `pieces` em `kit_pieces`.

---

## 7. Contrato da API

Base: `/api/v1`. JSON em UTF-8, exceto upload (multipart) e download (`audio/wav`).
Autenticação: cookie de sessão `sd_session` (`httpOnly`), enviado automaticamente pelo navegador quando o front usa `fetch(..., { credentials: 'include' })`. Exigido em tudo, exceto `register`, `login`, `health`, `/docs` e o download de samples do sistema.

**Cookie de sessão** — definido por `register` e `login`, apagado por `logout`:

| Atributo | Valor |
|---|---|
| Nome | `COOKIE_NAME` (padrão `sd_session`) |
| `HttpOnly` | sim (o JS do front nunca lê o token) |
| `SameSite` | `Lax` |
| `Secure` | `COOKIE_SECURE` (`true` sob HTTPS) |
| `Path` | `/` |
| `Max-Age` | igual a `JWT_EXPIRES_IN` (7 dias = 604800 s) |

**CSRF**: toda requisição POST/PUT/DELETE deve trazer o header `X-Requested-With: spacedrums`; sem ele, 403 `FORBIDDEN`. Esse header customizado força *preflight* de CORS, que só passa para as origens de `CORS_ORIGINS`. Além disso, a API confere `Origin` (quando presente) contra `CORS_ORIGINS`.

> Em desenvolvimento local, `localhost:5173` (front) e `localhost:3333` (API) são o **mesmo *site*** (a porta não conta), então o cookie `SameSite=Lax` é enviado normalmente nas requisições do front para a API. Use sempre `localhost` nas duas pontas (não misture com `127.0.0.1`).

### 7.1 Formato de erro (único)

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Dados inválidos", "details": [{ "path": "password", "message": "Mínimo de 8 caracteres" }] } }
```

| Status | `code` | Quando |
|---|---|---|
| 400 | `BAD_REQUEST` | JSON malformado, multipart inválido |
| 401 | `UNAUTHORIZED` | Sem cookie de sessão, sessão inválida ou expirada, credenciais erradas |
| 403 | `FORBIDDEN` | Sem permissão (ex. não-admin em `/admin`, editar kit do sistema) ou header CSRF ausente |
| 404 | `NOT_FOUND` | Recurso inexistente **ou de outro usuário** (não revelar existência) |
| 409 | `CONFLICT` | Apelido/e-mail já usado, nome de kit repetido, sample em uso |
| 413 | `PAYLOAD_TOO_LARGE` | Upload acima de `MAX_UPLOAD_BYTES` |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Arquivo não é WAV |
| 422 | `VALIDATION_ERROR` | Falha na validação de campos |
| 429 | `TOO_MANY_REQUESTS` | Rate limit |

Login com credenciais erradas devolve 401 com a **mesma** mensagem para "usuário inexistente" e "senha errada".

### 7.2 Auth

**`POST /auth/register`** — público

```json
// request
{ "nickname": "gabriel", "email": "g@exemplo.com", "password": "12345678" }
// 201  (+ Set-Cookie: sd_session=<jwt>; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800)
{ "user": { "id": "uuid", "nickname": "gabriel", "email": "g@exemplo.com", "role": "user" } }
```
Validação: `nickname` 3–24 caracteres (letras, números, `_`, `-`); e-mail válido; `password` 8–128. Erros: 409 (apelido ou e-mail já usado, com `details.path` indicando o campo), 422.

**`POST /auth/login`** — público

```json
// request
{ "identifier": "gabriel", "password": "12345678" }   // identifier = apelido OU e-mail
// 200  (+ Set-Cookie igual ao do register)
{ "user": { "id": "...", "nickname": "...", "email": "...", "role": "user" } }
```
Erros: 401, 429.

**`POST /auth/logout`** → `204` e `Set-Cookie` expirando `sd_session`. Idempotente (sem cookie também devolve 204).

**`GET /auth/me`** → `200 { "user": { ... } }`. É assim que o front descobre se há sessão, já que não consegue ler o cookie.

**`DELETE /me`** → `204`. Apaga a conta e todos os dados e arquivos (RNF-10). Exige `{ "password": "..." }` no corpo.

**JWT**: claims `sub` (id do usuário), `role`, `iat`, `exp` (`JWT_EXPIRES_IN`, padrão 7 dias). Algoritmo HS256. O JWT vive **apenas** no cookie. O papel é lido do token; a API também confere o usuário no banco ao menos em rotas `/admin` e `DELETE /me`.

### 7.3 Configurações

**`GET /me/settings`** → 200

```json
{
  "selectedKitId": null,
  "pieces": {
    "kick":  { "sampleId": "kick-acoustic", "volume": 75, "threshold": 94, "pitch": 0, "pan": 0 },
    "snare": { "sampleId": "snare-crack",   "volume": 75, "threshold": 94, "pitch": 0, "pan": 0 },
    "hihat": { "sampleId": "hihat-closed",  "volume": 75, "threshold": 94, "pitch": 0, "pan": 0 },
    "crash": { "sampleId": "crash",         "volume": 75, "threshold": 94, "pitch": 0, "pan": 0 },
    "tom":   { "sampleId": "tom",           "volume": 75, "threshold": 94, "pitch": 0, "pan": 0 }
  },
  "mapping": {
    "source": "selected",
    "sectors": [
      { "piece": "crash", "start": -180, "end": -60 },
      { "piece": "hihat", "start": -60,  "end": -20 },
      { "piece": "snare", "start": -20,  "end": 20 },
      { "piece": "tom",   "start": 20,   "end": 180 }
    ],
    "pedalPiece": "kick",
    "lastCalibrationAt": null
  },
  "updatedAt": "2026-11-17T12:00:00.000Z"
}
```
Os padrões devem ser **idênticos** aos do front (`DEFAULT_*` em `sampleSettings.ts` e `mappingConfig.ts`). O `updatedAt` é `null` quando o usuário nunca salvou.

**`PUT /me/settings`** — corpo: o mesmo objeto, sem `updatedAt`. Substitui tudo. → 200 com o objeto salvo, incluindo o novo `updatedAt`. Erros: 422 (limites, setores inválidos, `sampleId` de outra peça), 404 (`sampleId` inexistente ou inacessível).

O front chama o `PUT` com *debounce* (~800 ms), então a API deve aguentar escritas frequentes (um `UPSERT` simples resolve).

**`POST /me/settings/select-kit`** — corpo `{ "kitId": "uuid" }`. Copia os ajustes do kit para `pieces`, define `selectedKitId` e devolve o mesmo objeto do `GET`. Mantém o `mapping` como está. Erros: 404 (kit inexistente ou de outro usuário).

### 7.4 Kits

Objeto `Kit`:

```json
{
  "id": "uuid", "name": "Rock", "isSystem": true, "ownerId": null,
  "pieces": { "kick": { "sampleId": "kick-deep", "volume": 85, "threshold": 94, "pitch": 0, "pan": 0 }, "snare": { }, "hihat": { }, "crash": { }, "ride": { }, "tom": { } },
  "updatedAt": "..."
}
```

| Método e rota | Descrição | Auth |
|---|---|---|
| `GET /kits` | Lista kits do sistema e do usuário. Do sistema primeiro, depois por nome. | user |
| `GET /kits/:id` | Detalhe. 404 se for de outro usuário. | user |
| `POST /kits` | Cria. Corpo: `{ name, pieces }` (6 peças). → 201. | user |
| `PUT /kits/:id` | Substitui nome e peças. 403 se for do sistema. | dono |
| `DELETE /kits/:id` | → 204. 403 se for do sistema. Aplica RF-25. | dono |
| `POST /kits/:id/clone` | Corpo opcional `{ name }` (padrão: `"<nome> (cópia)"`). → 201 com o novo kit. | user |

Limite: `MAX_USER_KITS` por usuário (409 ao exceder).

### 7.5 Samples

Objeto `Sample` (compatível com `SampleDef` do front):

```json
{ "id": "kick-acoustic", "label": "Kick_Acoustic_01.wav", "piece": "kick", "gain": 1.0,
  "isSystem": true, "sizeBytes": 31244, "durationMs": 350,
  "fileUrl": "/api/v1/samples/kick-acoustic/file" }
```

| Método e rota | Descrição | Auth |
|---|---|---|
| `GET /samples?piece=snare` | Lista samples do sistema e do usuário. | user |
| `POST /samples` | Upload multipart: campos `file` (`.wav`), `label` (1–40), `piece`. → 201 com o `Sample`. | user |
| `GET /samples/:id/file` | Devolve o `.wav` (`Content-Type: audio/wav`, `ETag`). **Samples do sistema: público**, sem sessão, com `Cache-Control: public, max-age=86400`. **Samples do usuário: exige sessão e ser o dono** (senão 404), com `Cache-Control: private, max-age=86400`. | público / dono |
| `DELETE /samples/:id` | → 204. 403 se for do sistema. 409 se estiver em uso (RF-33). | dono |

> **Download e o `fetch` do front**: o `AudioEngine` usa `fetch(def.file)`. Os samples do sistema são públicos, então esse `fetch` funciona como hoje. Para os do usuário o front precisa usar `credentials: 'include'` (seção 9.4). Como o front (`:5173`) e a API (`:3333`) são origens diferentes, a rota também precisa responder com os headers de CORS (`Access-Control-Allow-Origin` da origem permitida e `Allow-Credentials`), senão o `decodeAudioData` não recebe os bytes.

Resposta 409 de exclusão em uso:

```json
{ "error": { "code": "CONFLICT", "message": "Sample em uso", "details": [{ "kitId": "uuid", "kitName": "Meu kit" }] } }
```

### 7.6 Admin (`role = admin`)

| Método e rota | Descrição |
|---|---|
| `POST /admin/kits` | Cria kit do sistema (`owner_id = NULL`). Mesmo corpo de `POST /kits`. |
| `PUT /admin/kits/:id` | Edita kit do sistema. |
| `DELETE /admin/kits/:id` | Exclui. Usuários com `selected_kit_id` ficam com `null` (`ON DELETE SET NULL`). |
| `POST /admin/samples` | Upload de sample do sistema. Mesmo multipart do usuário. |
| `DELETE /admin/samples/:id` | Exclui. **Recusa com 409** se estiver em uso em algum kit ou em `user_settings` (mesmo formato de `details` do 7.5); o admin precisa trocar o sample nos kits antes. Não há substituição automática. |

### 7.7 Plataforma

`GET /health` → `200 { "status": "ok" }` (testa a conexão com o banco). `GET /docs` e `GET /openapi.json` (seção RF-51).

---

## 8. Segurança

- **Senhas**: argon2id; nunca devolver `password_hash` em nenhuma resposta.
- **JWT**: segredo vindo de `JWT_SECRET` (a API **recusa subir** com valor padrão em produção); `exp` de 7 dias; sem dados sensíveis nos claims. Como não há refresh nem revogação, trocar `JWT_SECRET` é a forma de invalidar todas as sessões.
- **Cookie e CSRF**: cookie `httpOnly`, `SameSite=Lax`, `Secure` sob HTTPS (seção 7). Mutações exigem `X-Requested-With: spacedrums` e `Origin` permitido. `GET` nunca altera estado.
- **Rate limit**: login e registro (ex. 10 tentativas por minuto por IP); upload (ex. 20 por hora por usuário).
- **Upload de WAV**:
  1. Limite de `MAX_UPLOAD_BYTES` (padrão 2 MB), aplicado durante o *stream*.
  2. Conferir o **conteúdo**, não só o MIME: cabeçalho `RIFF....WAVE` e chunk `fmt `. Aceitar PCM 16/24 bits, 1 ou 2 canais, até 48 kHz (o que o `decodeAudioData` do navegador lê sem problema).
  3. Duração máxima sugerida: 10 s.
  4. Gravar com nome `<uuid>.wav`; ignorar o nome enviado; nunca montar caminhos a partir de entrada do usuário (evita *path traversal*).
  5. `MAX_USER_SAMPLES` por usuário (409 ao exceder).
- **Autorização por recurso**: todo acesso a kit/sample verifica dono ou `is system`. Responder 404 (e não 403) para recursos de outros usuários.
- **CORS** restrito, com credenciais (RNF-03); **headers** de segurança (`@fastify/helmet`; ajustar `Cross-Origin-Resource-Policy` para `cross-site` nos downloads de `.wav`, senão o front em outra origem não consegue ler).
- **Token no front**: fica só no cookie `httpOnly`, inacessível ao JavaScript, o que limita o dano de um XSS. O front **não** guarda token em `localStorage`.

---

## 9. Adaptação do front

Ordem recomendada. Cada passo deixa o app funcionando.

### 9.1 Cliente HTTP e configuração

1. Criar `src/api/client.ts`: função `api<T>(path, init?)` que:
   - usa `import.meta.env.VITE_API_URL` como base (padrão `http://localhost:3333/api/v1`);
   - sempre usa `credentials: 'include'` (envia o cookie de sessão entre origens);
   - em POST/PUT/DELETE adiciona o header `X-Requested-With: spacedrums` (CSRF, seção 8);
   - **não** manipula token: o cookie `httpOnly` é gerenciado pelo navegador;
   - converte o formato de erro da seção 7.1 em uma `ApiError { status, code, message, details }`;
   - em **401** (fora de `/auth/login` e `/auth/register`): dispara um evento (ex. `sd:unauthorized`) para o app limpar o usuário em memória e voltar ao login.
2. Criar `.env.example` na raiz do front com `VITE_API_URL=http://localhost:3333/api/v1` e declarar o tipo em `src/vite-env.d.ts`.
3. Criar `src/api/types.ts` com os tipos de resposta (`User`, `Kit`, `Sample`, `SettingsDto`). Reutilizar `PieceId`, `PieceSettingsMap` e `MappingSettings` já existentes.

### 9.2 Autenticação

Em `src/components/auth/`:

- Substituir `useFakeAuth` por `useAuth` (pode manter o nome do arquivo por um tempo). Contrato:
  - `login(identifier, password): Promise<void>` → `POST /auth/login`; o servidor define o cookie e o hook guarda o `user` da resposta.
  - `register(nickname, email, password): Promise<void>` → `POST /auth/register` (idem).
  - `logout(): Promise<void>` → `POST /auth/logout` e limpa o `user` em memória (mesmo se a chamada falhar por rede).
  - `user` (de `GET /auth/me`), `status: 'loading' | 'authenticated' | 'guest' | 'offline'`. **Não existe `getToken()`**: o JS não enxerga o cookie.
  - Estado compartilhado por um `AuthProvider` (Context) montado em `App.tsx`, já que sem token em `localStorage` não dá mais para consultar a sessão de qualquer lugar de forma síncrona.
  - **Dica de sessão para uso offline**: após um `/auth/me` ou login bem-sucedido, gravar em `localStorage` (`spacedrums:session-hint:v1`) apenas `{ id, nickname }` (**sem token**). Serve só para saber, quando a API estiver fora do ar, qual usuário era o último e manter o dashboard acessível. Apagar no logout.
- `LoginForm` e `RegisterForm`: tornar `onSubmit` assíncrono; mostrar `message` do servidor; para 409/422 marcar o campo de `details[].path`; desabilitar o botão durante o envio.
- `RequireAuth` (`router.tsx`): ao montar o `AuthProvider`, chamar `GET /auth/me` **uma vez**; enquanto carrega, mostrar um *loading*; 200 → `authenticated`; 401 → `guest` e ir para `/login`. **Se a API estiver fora do ar** (erro de rede, não 401) **e** existir `spacedrums:session-hint:v1`, usar `offline` e deixar entrar no dashboard (ver 9.5); sem a dica, ir para `/login`.
- Remover `'mock-token'`, a chave `sd-token` e o aceite de qualquer credencial. Ao subir a nova versão, apagar o `sd-token` antigo do `localStorage` (migração de uma linha).
- Em **desenvolvimento**, abrir o front e a API sempre por `localhost` (nunca `127.0.0.1` em um e `localhost` no outro), senão o cookie não é enviado.

### 9.3 Sincronização das configurações (offline-first)

Hoje: `SampleSettingsProvider` e `MappingProvider` carregam do `localStorage` na montagem e salvam em `useEffect`. Manter isso, e **acrescentar** a sincronização. Sugestão: um hook único `useSettingsSync` usado por `App.tsx`, com este comportamento.

**Estado local extra** (em `localStorage`, chave `spacedrums:sync:v1`): `{ serverUpdatedAt: string | null, dirty: boolean, selectedKitId: string | null }`.

**Ao entrar (login ou carga do app com `status = authenticated`):**
1. `GET /me/settings`.
2. Se `updatedAt` do servidor é `null` (conta nova): **enviar** os ajustes locais atuais com `PUT` (migra o que o usuário já tinha no `localStorage`).
3. Senão, se o estado local está `dirty` **e** `serverUpdatedAt` local é igual ao do servidor: enviar o local (`PUT`).
4. Senão: o **servidor vence** — aplicar `pieces` e `mapping` nos providers e atualizar `serverUpdatedAt`.

**Ao editar (qualquer slider, sample ou setor):** os providers continuam gravando no `localStorage` na hora, marcam `dirty = true` e agendam `PUT /me/settings` com *debounce* de ~800 ms. No sucesso: `serverUpdatedAt = resposta.updatedAt`, `dirty = false`.

**Falha de rede:** manter `dirty = true` e tentar de novo ao voltar a conexão (`online`) ou na próxima edição. Não bloquear a UI nem mostrar erro intrusivo (um indicador discreto "não sincronizado" basta).

**Logout:** não apagar as chaves `spacedrums:*` (o modo Demo e o uso offline dependem delas). Atenção: ao **trocar de usuário**, limpar `spacedrums:settings:v1`, `spacedrums:mapping:v2` e `spacedrums:sync:v1`, para um usuário não herdar os ajustes do outro.

> Estratégia de conflito: **o servidor vence**, exceto no caso do passo 3. É simples e suficiente porque normalmente há um único dispositivo ativo por vez. Se for preciso evoluir, trocar por `PUT` condicional (`If-Match`) e responder 409/412.

O `threshold` enviado é o **valor do slider (0..100)**, não o limiar em g. A conversão (`thr_g = 3.0 − slider/100 × 2.5`, em `src/hardware/tuning.ts`) continua só no front.

### 9.4 Catálogo de samples e kits

**Samples** (`src/audio/samples.ts`):
1. Manter os 9 atuais como constante `BUILTIN_SAMPLES` (fallback offline; `file` continua `/samples/...`).
2. Criar um `SampleCatalogProvider` que expõe `samples: SampleDef[]` e `refresh()`. Autenticado e com API disponível: `GET /samples`, mapear `Sample` → `SampleDef` (`file = fileUrl`, prefixada com a base da API). Sem sessão ou API fora: só `BUILTIN_SAMPLES`. Guardar a última lista em `localStorage` (`spacedrums:samples:v1`) para uso offline.
3. `sampleById` e `pickSampleId` passam a receber o catálogo (hoje leem o array fixo). Ajustar os chamadores em `sampleSettings.ts`, `useHitPlayback.ts` e na UI do `SamplePanel`.
4. Regra para `sampleId` desconhecido (sample excluído, por exemplo): cair no padrão da peça, como `pickSampleId` já faz hoje.

**AudioEngine** (`src/audio/audioEngine.ts`):
- `load(sampleId)` precisa buscar a definição no catálogo e chamar `fetch(def.file)`. Quando `def.file` aponta para a API, fazer o `fetch` com `credentials: 'include'` (o `client.ts` do 9.1 pode expor uma variante que devolve `arrayBuffer`). Samples do sistema são públicos, então funcionam mesmo sem sessão; os do usuário só com sessão. O cache por `sampleId` existente continua valendo.
- Como os ids de samples enviados são uuid e não mudam, o cache em memória não precisa de invalidação, exceto ao excluir o sample.

**Kits:**
1. Remover `mockKits` de `src/mocks/devices.ts` (manter o mock só para o modo Demo, se desejado).
2. Criar `useKits()`: `GET /kits` (cache em memória; sem sessão → lista vazia e o seletor fica oculto/desabilitado).
3. No seletor de kit do `DashboardLayout`/`TopBar`: ao escolher, chamar `POST /me/settings/select-kit` e aplicar a resposta nos providers (mesma rotina do passo 4 do 9.3).
4. Acrescentar ações na UI: **Salvar como novo kit**, **Salvar no kit atual** (só se for do usuário), **Renomear** e **Excluir** (kits do usuário). Para kits do sistema, só selecionar e clonar.

**Upload de `.wav`** (no `SamplePanel`):
- Botão "Enviar sample" → seletor de arquivo `.wav`, campos `label` e peça (padrão: a peça selecionada).
- Validar no cliente antes de enviar (tamanho ≤ 2 MB, extensão), e **sempre** tratar o erro do servidor (413, 415, 409, 422).
- Após o sucesso, `refresh()` do catálogo e permitir escolher o sample na peça.
- Excluir sample: confirmar; se vier 409, mostrar a lista de kits que o usam.

### 9.5 Modo Demo e offline

- O botão/fluxo **Demo** (transporte `mock`) deve continuar funcionando **sem login e sem API**. Se hoje ele exige passar pelo login simulado, expor um acesso "Entrar sem conta" que abre o dashboard sem sessão (`status = guest`, marcado por uma flag em memória/`sessionStorage`). Nesse modo: sem sincronização, sem kits do servidor, sem upload (botões desabilitados com a dica "Entre para usar").
- API fora do ar com dica de sessão salva (`status = offline`): abrir o dashboard normalmente, usar `localStorage` e os samples embutidos, e tentar sincronizar depois.
- `RequireAuth` precisa distinguir "autenticado", "modo convidado" e "não autenticado". A rota `/camera-demo` segue a mesma regra do dashboard.

### 9.6 Checklist de arquivos do front

- [ ] `src/api/client.ts`, `src/api/types.ts`, `.env.example`, `src/vite-env.d.ts`
- [ ] `src/components/auth/useAuth.ts` (substitui `useFakeAuth.ts`), `LoginForm.tsx`, `RegisterForm.tsx`
- [ ] `src/app/router.tsx` (`RequireAuth`, modo convidado)
- [ ] `src/settings/sampleSettings.ts` e `src/mapping/mappingConfig.ts` (marcar `dirty`)
- [ ] `src/settings/useSettingsSync.ts` (novo) e `App.tsx` (montar o hook)
- [ ] `src/audio/samples.ts`, `src/audio/audioEngine.ts`, `SampleCatalogProvider` (novo)
- [ ] `src/components/sample/*` (upload/exclusão), seletor de kit em `DashboardLayout`/`TopBar`
- [ ] `src/mocks/devices.ts` (remover `mockKits`)
- [ ] README: atualizar "Não há backend" e a lista de próximos passos

---

## 10. Testes e critérios de aceite

### 10.1 Backend

Testes de integração contra um Postgres real (container) com banco limpo por suíte. Cada rota da seção 7 precisa de, no mínimo: caso de sucesso, 401 sem cookie de sessão, 403 em mutação sem o header CSRF, e os erros específicos listados.

| Requisito | Critério de aceite |
|---|---|
| RF-01 | Registrar com apelido já usado (com outra caixa, `Gabriel` vs `gabriel`) → 409 apontando `nickname`. E-mail repetido → 409 apontando `email`. Senha de 7 caracteres → 422. |
| RF-02/03 | Login por apelido e por e-mail funcionam. Senha errada e usuário inexistente → 401 com a mesma mensagem. Login devolve `Set-Cookie` com `HttpOnly` e `SameSite=Lax` e **nenhum** token no corpo. Cookie expirado ou adulterado → 401 em `/auth/me`. `POST /auth/logout` expira o cookie. |
| RF-07 | `POST /kits` com cookie válido mas sem `X-Requested-With` → 403. Com `Origin` fora de `CORS_ORIGINS` → 403. Preflight de uma origem não permitida não recebe `Allow-Credentials`. |
| RF-34 | Download de sample **do sistema** sem cookie → 200; de sample **do usuário** sem cookie ou de outro usuário → 401/404. |
| RF-05/42 | Usuário comum em `/admin/*` → 403. Admin do seed consegue criar kit do sistema. |
| RF-10/11 | Usuário novo recebe os padrões em `GET /me/settings`. `PUT` com `volume: 101` → 422. `PUT` seguido de `GET` devolve os mesmos dados. |
| RF-12 | `sampleId: "snare-crack"` na peça `kick` → 422. `sampleId` de sample de **outro** usuário → 404. |
| RF-13 | Setores sobrepostos, `start >= end` ou fora de ±180 → 422. |
| RF-22/23 | Usuário editando kit do sistema → 403. Criar, editar e excluir o próprio kit → 201/200/204. Kit com 4 peças → 422. |
| RF-24 | Clone de kit do sistema pertence ao usuário e é editável. |
| RF-25 | Excluir o kit selecionado → `GET /me/settings` volta `selectedKitId: null` e mantém `pieces`. |
| RF-31 | Upload de WAV válido → 201. Arquivo > 2 MB → 413. Arquivo `.png` renomeado para `.wav` → 415. 21º sample → 409. |
| RF-33/34 | Excluir sample usado por kit → 409 com a lista. Usuário B baixando sample do usuário A → 404. |
| RF-50/51/52 | `/health` 200; `/openapi.json` válido; rodar o seed duas vezes não duplica nada. |
| RNF-10 | `DELETE /me` apaga usuário, kits, samples e os arquivos no disco. |

### 10.2 Front

- Testes vitest para as funções puras novas: conversão `Sample` → `SampleDef`, resolução de conflito de sincronização (passos 2–4 do 9.3), `pickSampleId` com catálogo dinâmico.
- Roteiro manual (README ou PR): cadastro → login → ajustar slider → recarregar a página (persiste) → abrir em outra aba/navegador (mesmos ajustes) → derrubar a API (continua tocando) → religar (sincroniza) → enviar `.wav` → usar em uma peça → trocar de kit → logout/login com outro usuário (ajustes não vazam).
- `npm run lint`, `npm run build` e `npm test` passando.

---

## 11. Marcos de implementação

| Marco | Entrega | Pode ser testado com |
|---|---|---|
| M1 | Projeto `server/`, Docker Compose, env, `/health`, migrations, seed (samples, kits, admin), OpenAPI | `curl /health`, `docker compose up` |
| M2 | Auth (RF-01 a RF-05) + front 9.1 e 9.2 | Cadastro e login reais na UI |
| M3 | `/me/settings` + front 9.3 | Ajustes persistem entre navegadores |
| M4 | Samples (listar, baixar) + `AudioEngine` autenticado (9.4, parte de samples) | Sons tocando vindos da API |
| M5 | Kits (CRUD, clone, `select-kit`) + UI de kits | Trocar de kit muda os sons |
| M6 | Upload/exclusão de samples + UI de upload | Tocar um sample próprio |
| M7 | Admin, rate limit, `DELETE /me`, README atualizado | Revisão final |

---

## 12. Fora de escopo (evolução futura)

- **Gravação e histórico de sessões/golpes**: hoje não existe modelo no front. Seria uma tabela `sessions` + `hits` (device, velocity, tempo, yaw, pitch, peça decidida) e uma tela de reprodução.
- Refresh token e revogação de sessão no servidor (hoje só expiram em 7 dias); login social; recuperação de senha por e-mail.
- Armazenamento S3/MinIO (a interface `Storage` já prepara isso).
- Roteamento peça ↔ dispositivo salvo na conta (item previsto no README).
- Identidade persistente de dispositivos (hoje o `DEVICE_ID` é compilado no firmware).
- Serviço Python de câmera (`ws://localhost:8765`, "Opção B" em `docs/camera-integration.md`).
- Compartilhar kits publicamente entre usuários.

---

## 13. Decisões tomadas e pontos em aberto

### Decididas

| Tema | Decisão |
|---|---|
| Linguagem/banco | Node + TypeScript, PostgreSQL |
| Autenticação | JWT simples (só access token, sem refresh), login por apelido ou e-mail |
| Token | Cookie `httpOnly` (`SameSite=Lax`), com proteção CSRF por header `X-Requested-With` + checagem de `Origin`; nada de token em `localStorage` |
| Expiração do JWT | 7 dias |
| Localização do código | Pasta `server/` neste repositório (monorepo) |
| Download de samples | Do sistema: público. Do usuário: exige sessão e ser o dono |
| Exclusão de sample do sistema em uso | Recusar com 409; sem substituição automática |
| Deploy | Apenas local/Docker (acadêmico), em `localhost`; Web Serial funciona em `localhost` sem HTTPS |
| Kits | Mapa peça→sample + ajustes; kits do sistema somente leitura; usuário cria e clona |
| Uploads | Disco local, 2 MB, só WAV, até 20 por usuário |
| Front | Offline-first, `localStorage` como cache; modo Demo sem servidor |
| Admin | Papel `admin` gerencia kits e samples do sistema |
| Infra | Docker Compose, OpenAPI, testes de integração |

### Em aberto

Nenhum. Se o deploy sair de `localhost` no futuro, revisar: `COOKIE_SECURE=true`, `CORS_ORIGINS`, e o `SameSite` do cookie (se front e API ficarem em *sites* diferentes, `Lax` deixa de enviar o cookie nas chamadas `fetch`; o caminho mais simples é servir os dois sob o mesmo domínio, ex. API em `/api` por proxy reverso).
