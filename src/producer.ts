import { Queue } from "bullmq";
import { QUEUE_NAME, redisConnection, type Ticket } from "./config";

/** Valida e converte o argumento CLI com a quantidade de senhas a emitir. */
function parseQuantidade(rawArg: string | undefined): number {
  const quantidade = Number(rawArg);

  if (!rawArg || !Number.isInteger(quantidade) || quantidade <= 0) {
    console.error("Uso: npm run producer -- <quantidade>");
    process.exit(1);
  }

  return quantidade;
}

/** Conecta à fila, publica N senhas sequenciais e encerra a conexão ao finalizar. */
async function main(): Promise<void> {
  const quantidade = parseQuantidade(process.argv[2]);
  const queue = new Queue<Ticket>(QUEUE_NAME, { connection: redisConnection });

  // Evita erro não tratado caso ocorra falha de comunicação assíncrona com o Redis.
  queue.on("error", (err) => {
    console.error(`[Produtor] Erro na fila: ${err.message}`);
  });

  try {
    // Aguarda a conexão inicial com o broker antes de começar a enfileirar.
    await queue.waitUntilReady();

    for (let numero = 1; numero <= quantidade; numero++) {
      // Sem jobId fixo, novas execuções do produtor não colidem com senhas anteriores.
      await queue.add("ticket", { numero });
      console.log(`[Produtor] Senha ${numero} emitida`);
    }

    console.log(`[Produtor] ${quantidade} senha(s) emitida(s). Conexão encerrada.`);
  } finally {
    // Fecha os sockets do Redis para que o processo Node.js finalize normalmente.
    await queue.close();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[Produtor] Falha ao emitir senhas: ${message}`);
  process.exit(1);
});
