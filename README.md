# ProximoTicket

Sistema distribuído de fila de senhas para atendimento em guichês simultâneos.
O projeto implementa o padrão **Competing Consumers** sobre Redis e BullMQ, com painel em tempo real no terminal, registro de atendimentos, verificação de entrega única e recuperação automática de falhas.

## Requisitos

| Requisito | Implementação |
| --- | --- |
| Broker de mensagens | Redis 7 via Docker Compose (`localhost:6379`) |
| Produtor de senhas | `src/producer.ts` publica `N` senhas sequenciais na fila `tickets` |
| Consumidores simultâneos | `src/worker.ts` com `concurrency: 1` por guichê e entrega atômica |
| Painel em tempo real | `src/monitor.ts` consulta `getJobCounts` a cada 1 segundo |
| Registro e verificação | Cada atendimento grava `senha;guichê;horário` em `atendimentos.log`; `src/verificar.ts` valida unicidade e completude |
| Tolerância a falhas | `lockDuration` (5s) e `stalledInterval` (5s) para retomada após queda abrupta; `SIGINT`/`SIGTERM` com `worker.close()` para saída limpa |

## Arquitetura

```mermaid
flowchart LR
    P["Produtor<br/>src/producer.ts"] --> Q[("Redis<br/>Fila: tickets")]
    Q --> W1["Guichê 1<br/>src/worker.ts"]
    Q --> W2["Guichê 2<br/>src/worker.ts"]
    M["Painel<br/>src/monitor.ts"] -.->|"getJobCounts (1s)"| Q
    W1 --> L[("atendimentos.log")]
    W2 --> L
    V["Verificação<br/>src/verificar.ts"] --> L
```

- **Produtor (`src/producer.ts`)**: conecta ao Redis, enfileira senhas sequenciais (`1..N`) na fila `tickets` e encerra a conexão.
- **Guichês (`src/worker.ts`)**: múltiplos processos disputam a mesma fila no Redis; cada guichê atende uma senha por vez (simulando 3s a 5s) e grava `senha;guichê;horário` em `atendimentos.log`.
- **Painel (`src/monitor.ts`)**: redesenha no terminal a cada 1 segundo as contagens de `Aguardando`, `Em atendimento`, `Concluídas` e `Falhas`.
- **Verificação (`src/verificar.ts`)**: lê `atendimentos.log` e informa total emitido, total atendido, quantidade por guichê e se há senhas duplicadas ou faltando.

## Tecnologias

Node.js, TypeScript, `tsx`, BullMQ, `ioredis`, Redis 7 e Docker Compose.

## Execução

### Pré-requisitos

Docker, Docker Compose e Node.js.

### Instalação e Configuração

Instale as dependências na raiz do projeto:

```powershell
npm.cmd install
```

*(No Git Bash/Linux/macOS, utilize `npm install` normalmente.)*

As variáveis de conexão com o Redis são opcionais e assumem padrão local em `src/config.ts`:

```dotenv
REDIS_HOST=localhost
REDIS_PORT=6379
```

### Guia Rápido (PowerShell)

Comandos para executar o projeto no PowerShell utilizando `node --import tsx` diretamente — evitando o bloqueio do `npm.ps1` pela política de execução do Windows e garantindo que `Ctrl+C` encerre os guichês de forma limpa (sem o wrapper CLI do `tsx` matar o processo filho prematuramente).

#### 1. Subir o Redis

```powershell
docker compose up -d
```

#### 2. Abrir os Guichês (terminais separados)

```powershell
node --import tsx src/worker.ts "Guichê 1"
```

```powershell
node --import tsx src/worker.ts "Guichê 2"
```

#### 3. Abrir o Monitor (em outro terminal)

```powershell
node --import tsx src/monitor.ts
```

#### 4. Emitir Senhas (Producer)

```powershell
node --import tsx src/producer.ts 10
```

#### 5. Verificar Atendimentos

```powershell
node --import tsx src/verificar.ts
```

*(Opcionalmente, informe o total esperado explicitamente: `node --import tsx src/verificar.ts 10`.)*

### Alternativa via scripts `npm`

Os scripts também estão configurados no `package.json`:

| Script | Comando |
| --- | --- |
| `producer` | `npm run producer -- <quantidade>` |
| `worker` | `npm run worker -- "<nome>"` |
| `monitor` | `npm run monitor` |
| `verificar` | `npm run verificar` |

> **Nota para PowerShell:** caso `npm` esteja bloqueado por `ExecutionPolicy`, use `npm.cmd` (ex.: `npm.cmd run monitor`) ou execute `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser`. Para testar `Ctrl+C` nos guichês no Windows, prefira `node --import tsx src/worker.ts` diretamente.

### Encerrar e limpar ambiente

Para limpar a fila no Redis e o log local antes de um novo teste:

```powershell
docker exec proximoticket-redis redis-cli FLUSHALL
Remove-Item atendimentos.log -ErrorAction SilentlyContinue
```

Para encerrar o contêiner do Redis:

```powershell
docker compose down
```

## Cenários de Teste

### 1. Entrega única e painel em tempo real
1. Suba dois guichês, o monitor e emita 10 senhas.
2. Observe no monitor as contagens transitando até `Concluídas: 10`.
3. Execute `node --import tsx src/verificar.ts` e confirme `0 duplicadas | 0 faltando` e a soma por guichê igual ao total emitido.

### 2. Queda abrupta de um guichê (recuperação automática)
1. Com dois guichês rodando, emita senhas e anote o `PID` exibido na inicialização do `Guichê 1`.
2. Assim que o `Guichê 1` iniciar uma senha, derrube o processo à força:
   - **PowerShell:** `Stop-Process -Id <PID> -Force`
   - **Linux/macOS:** `kill -9 <PID>`
3. Em cerca de 5 a 10 segundos, o `Guichê 2` detecta o atendimento travado (`stalled`), retoma a senha e a conclui.
4. Ao final, a verificação continua indicando `0 duplicadas | 0 faltando`.

### 3. Encerramento limpo (`Ctrl+C`)
1. Inicie o guichê com `node --import tsx src/worker.ts "Guichê 1"` e emita senhas.
2. Durante o atendimento de uma senha, pressione **`Ctrl+C` uma única vez** no terminal do guichê.
3. O guichê registra `Sinal SIGINT recebido`, conclui a senha em andamento (gravando em `atendimentos.log`) e só então encerra sem buscar novas senhas.

## Estrutura do Projeto

```text
ProximoTicket/
├── src/
│   ├── config.ts          # Nome da fila, conexão Redis, interface Ticket e constantes do log
│   ├── producer.ts        # Produtor CLI que publica N senhas sequenciais na fila
│   ├── worker.ts          # Consumidor (guichê) com log, detecção de travamento e saída limpa
│   ├── monitor.ts         # Painel em tempo real no terminal (getJobCounts a cada 1s)
│   └── verificar.ts       # Auditoria de atendimentos.log para entrega única
├── docker-compose.yml     # Broker Redis 7 (porta 6379)
├── package.json           # Dependências e scripts do projeto
├── package-lock.json      # Lockfile das dependências Node.js
├── tsconfig.json          # Configuração do compilador TypeScript
├── .gitignore             # Ignora node_modules/, dist/, .env e *.log
└── README.md              # Documentação principal e guia de execução
```
