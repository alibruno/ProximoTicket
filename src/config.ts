import type { ConnectionOptions } from "bullmq";

/** Nome único da fila compartilhada entre produtor e guichês (comunicação ponto a ponto). */
export const QUEUE_NAME = "tickets";

/**
 * Opções de conexão com o broker Redis.
 * Passar um objeto de configuração (em vez de uma instância única do ioredis)
 * permite que o BullMQ gerencie conexões separadas para Queue e Workers bloqueantes.
 */
export const redisConnection: ConnectionOptions = {
  host: process.env.REDIS_HOST ?? "localhost",
  port: Number(process.env.REDIS_PORT ?? 6379),
};

/** Estrutura do payload de cada senha serializada na fila do Redis. */
export interface Ticket {
  /** Número sequencial da senha emitida pelo produtor. */
  numero: number;
}
