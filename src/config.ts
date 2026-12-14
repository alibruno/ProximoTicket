import type { ConnectionOptions } from "bullmq";

export const QUEUE_NAME = "tickets";

export const redisConnection: ConnectionOptions = {
  host: process.env.REDIS_HOST ?? "localhost",
  port: Number(process.env.REDIS_PORT ?? 6379),
};

export interface Ticket {
  numero: number;
}
