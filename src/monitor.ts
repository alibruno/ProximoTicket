import { Queue } from "bullmq";
import { QUEUE_NAME, redisConnection, type Ticket } from "./config";

/** Intervalo de atualização do painel no terminal (em ms). */
const REFRESH_INTERVAL_MS = 1000;

interface QueueCounts {
  waiting: number;
  active: number;
  completed: number;
  failed: number;
}

/** Redesenha o painel no terminal com as contagens atuais da fila. */
function renderPainel(counts: QueueCounts): void {
  const horario = new Date().toLocaleTimeString("pt-BR");

  console.clear();
  console.log("=== Painel ProximoTicket ===");
  console.log(`Fila: ${QUEUE_NAME} | Atualizado às ${horario}`);
  console.log("----------------------------");
  console.log(`Aguardando:     ${counts.waiting}`);
  console.log(`Em atendimento: ${counts.active}`);
  console.log(`Concluídas:     ${counts.completed}`);
  console.log(`Falhas:         ${counts.failed}`);
  console.log("----------------------------");
  console.log("Pressione Ctrl+C para encerrar.");
}

/** Consulta as contagens de jobs da fila e inicia a atualização contínua a cada 1 segundo. */
async function main(): Promise<void> {
  const queue = new Queue<Ticket>(QUEUE_NAME, { connection: redisConnection });
  let encerrando = false;
  let atualizando = false;

  queue.on("error", (err) => {
    if (!encerrando) {
      console.error(`[Painel] Erro na fila: ${err.message}`);
    }
  });

  const atualizarPainel = async (): Promise<void> => {
    if (encerrando || atualizando) {
      return;
    }
    atualizando = true;
    try {
      const counts = await queue.getJobCounts("waiting", "active", "completed", "failed");
      if (!encerrando) {
        renderPainel({
          waiting: counts.waiting ?? 0,
          active: counts.active ?? 0,
          completed: counts.completed ?? 0,
          failed: counts.failed ?? 0,
        });
      }
    } catch (err: unknown) {
      if (!encerrando) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[Painel] Falha ao consultar contagens: ${message}`);
      }
    } finally {
      atualizando = false;
    }
  };

  await queue.waitUntilReady();
  await queue.clean(0, 0, "completed");
  await queue.clean(0, 0, "failed");
  await atualizarPainel();

  const timer = setInterval(() => {
    void atualizarPainel();
  }, REFRESH_INTERVAL_MS);

  const encerrar = async (): Promise<void> => {
    if (encerrando) {
      return;
    }
    encerrando = true;
    clearInterval(timer);
    await queue.close();
    console.log("\n[Painel] Encerrado.");
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void encerrar();
  });
  process.on("SIGTERM", () => {
    void encerrar();
  });
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[Painel] Falha ao iniciar: ${message}`);
  process.exit(1);
});
