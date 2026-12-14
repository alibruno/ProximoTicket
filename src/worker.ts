import { appendFile } from "node:fs/promises";
import { Worker } from "bullmq";
import { LOG_DELIMITER, LOG_FILE, QUEUE_NAME, redisConnection, type Ticket } from "./config";

/** Duração mínima e máxima (em ms) simulada para cada atendimento. */
const MIN_ATENDIMENTO_MS = 3000;
const MAX_ATENDIMENTO_MS = 5000;

/** Tempo de expiração do lock e intervalo de verificação de jobs travados (em ms). */
const LOCK_DURATION_MS = 5000;
const STALLED_INTERVAL_MS = 5000;

/** Extrai o nome do guichê dos argumentos CLI (funciona com ou sem aspas). */
function parseNomeGuiche(args: string[]): string {
  const nome = args.join(" ").trim();

  if (!nome) {
    console.error('Uso: npm run worker -- "Guichê 1"');
    process.exit(1);
  }

  return nome;
}

/** Sorteia um inteiro aleatório no intervalo inclusivo [minMs, maxMs]. */
function randomDurationMs(minMs: number, maxMs: number): number {
  return Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
}

/** Pausa assíncrona usada para simular o tempo de atendimento do guichê. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Registra o atendimento concluído no arquivo de log no formato `senha;guichê;horário`. */
async function registrarAtendimento(numero: number, guiche: string): Promise<void> {
  const horario = new Date().toISOString();
  const linha = `${numero}${LOG_DELIMITER}${guiche}${LOG_DELIMITER}${horario}\n`;
  await appendFile(LOG_FILE, linha, "utf8");
}

const nomeGuiche = parseNomeGuiche(process.argv.slice(2));

/**
 * Consumidor da fila de senhas (padrão Competing Consumers).
 * Vários processos deste worker disputam a mesma fila no Redis; o BullMQ garante
 * via operações atômicas que cada senha seja entregue a apenas um guichê.
 */
const worker = new Worker<Ticket>(
  QUEUE_NAME,
  async (job) => {
    const { numero } = job.data;
    const duracaoMs = randomDurationMs(MIN_ATENDIMENTO_MS, MAX_ATENDIMENTO_MS);

    console.log(`[${nomeGuiche}] Iniciando atendimento da senha ${numero}`);
    await sleep(duracaoMs);
    await registrarAtendimento(numero, nomeGuiche);
    console.log(
      `[${nomeGuiche}] Atendimento da senha ${numero} finalizado em ${(duracaoMs / 1000).toFixed(1)}s`
    );
  },
  {
    connection: redisConnection,
    // Cada guichê atende uma senha por vez, liberando as demais para outros guichês ativos.
    concurrency: 1,
    name: nomeGuiche,
    lockDuration: LOCK_DURATION_MS,
    stalledInterval: STALLED_INTERVAL_MS,
  }
);

worker.on("ready", () => {
  console.log(`[${nomeGuiche}] (PID ${process.pid}) Aguardando senhas na fila "${QUEUE_NAME}"...`);
});

worker.on("stalled", (jobId) => {
  console.warn(`[${nomeGuiche}] Atendimento travado detectado (job ${jobId}); senha devolvida à fila.`);
});

worker.on("failed", (job, err) => {
  console.error(
    `[${nomeGuiche}] Falha no atendimento da senha ${job?.data.numero ?? "?"}: ${err.message}`
  );
});

worker.on("error", (err) => {
  console.error(`[${nomeGuiche}] Erro no worker: ${err.message}`);
});

let encerrando = false;

/** Encerra o worker de forma limpa, aguardando a conclusão da senha em andamento. */
async function encerrar(sinal: string): Promise<void> {
  if (encerrando) {
    return;
  }
  encerrando = true;
  console.log(
    `\n[${nomeGuiche}] Sinal ${sinal} recebido. Finalizando atendimento atual antes de sair...`
  );

  try {
    await worker.close();
    console.log(`[${nomeGuiche}] Encerrado com segurança.`);
    process.exit(0);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[${nomeGuiche}] Erro ao encerrar worker: ${message}`);
    process.exit(1);
  }
}

process.on("SIGINT", () => {
  void encerrar("SIGINT");
});

process.on("SIGTERM", () => {
  void encerrar("SIGTERM");
});
