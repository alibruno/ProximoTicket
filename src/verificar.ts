import { readFile } from "node:fs/promises";
import { LOG_DELIMITER, LOG_FILE } from "./config";

interface RegistroAtendimento {
  senha: number;
  guiche: string;
  horario: string;
}

/** Valida o argumento opcional com o total esperado de senhas emitidas. */
function parseTotalEsperado(rawArg: string | undefined): number | undefined {
  if (rawArg === undefined) {
    return undefined;
  }

  const total = Number(rawArg);
  if (!Number.isInteger(total) || total <= 0) {
    console.error("Uso: npm run verificar [-- <total_emitido>]");
    process.exit(1);
  }

  return total;
}

/** Converte o conteúdo do arquivo de log em registros tipados `senha;guichê;horário`. */
function parseLog(conteudo: string): RegistroAtendimento[] {
  const linhas = conteudo.split(/\r?\n/);
  const registros: RegistroAtendimento[] = [];

  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i].trim();
    if (!linha) {
      continue;
    }

    const partes = linha.split(LOG_DELIMITER);
    if (partes.length !== 3) {
      throw new Error(`Linha ${i + 1} inválida no log: "${linha}"`);
    }

    const senha = Number(partes[0].trim());
    const guiche = partes[1].trim();
    const horario = partes[2].trim();

    if (!Number.isInteger(senha) || senha <= 0 || !guiche || !horario) {
      throw new Error(`Campos inválidos na linha ${i + 1} do log: "${linha}"`);
    }

    registros.push({ senha, guiche, horario });
  }

  return registros;
}

/** Lê `atendimentos.log`, consolida contagens e valida unicidade e completude das senhas. */
async function main(): Promise<void> {
  const totalEsperadoArg = parseTotalEsperado(process.argv[2]);

  let conteudo: string;
  try {
    conteudo = await readFile(LOG_FILE, "utf8");
  } catch (err: unknown) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") {
      console.error(`[Verificar] Arquivo não encontrado: ${LOG_FILE}`);
      process.exit(1);
    }
    throw err;
  }

  const registros = parseLog(conteudo);
  if (registros.length === 0) {
    console.error(`[Verificar] Nenhum atendimento registrado em ${LOG_FILE}`);
    process.exit(1);
  }

  const porGuiche = new Map<string, number>();
  const ocorrenciasPorSenha = new Map<number, number>();
  let maiorSenha = 0;

  for (const registro of registros) {
    porGuiche.set(registro.guiche, (porGuiche.get(registro.guiche) ?? 0) + 1);
    ocorrenciasPorSenha.set(registro.senha, (ocorrenciasPorSenha.get(registro.senha) ?? 0) + 1);
    if (registro.senha > maiorSenha) {
      maiorSenha = registro.senha;
    }
  }

  const totalEmitido = totalEsperadoArg ?? maiorSenha;
  const totalAtendido = registros.length;

  const duplicadas: Array<{ senha: number; vezes: number }> = [];
  for (const [senha, vezes] of ocorrenciasPorSenha.entries()) {
    if (vezes > 1) {
      duplicadas.push({ senha, vezes });
    }
  }
  duplicadas.sort((a, b) => a.senha - b.senha);

  const faltando: number[] = [];
  for (let senha = 1; senha <= totalEmitido; senha++) {
    if (!ocorrenciasPorSenha.has(senha)) {
      faltando.push(senha);
    }
  }

  const guichesOrdenados = [...porGuiche.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
  const somaGuiches = guichesOrdenados.reduce((acc, [, qtd]) => acc + qtd, 0);

  console.log("=== Verificação de Atendimentos ===");
  console.log(`Total emitido:  ${totalEmitido}`);
  console.log(`Total atendido: ${totalAtendido}`);
  console.log("");
  console.log("Atendimentos por guichê:");
  for (const [guiche, qtd] of guichesOrdenados) {
    console.log(`  - ${guiche}: ${qtd}`);
  }
  console.log(`Soma por guichê: ${somaGuiches} (igual ao total emitido: ${somaGuiches === totalEmitido ? "sim" : "não"})`);
  console.log("");

  const resumoDuplicadas =
    duplicadas.length === 0
      ? "0 duplicadas"
      : `${duplicadas.length} duplicadas (${duplicadas.map((d) => `${d.senha} [${d.vezes}x]`).join(", ")})`;
  const resumoFaltando =
    faltando.length === 0 ? "0 faltando" : `${faltando.length} faltando (${faltando.join(", ")})`;

  console.log(`Resultado: ${resumoDuplicadas} | ${resumoFaltando}`);

  if (duplicadas.length > 0 || faltando.length > 0 || somaGuiches !== totalEmitido) {
    process.exit(1);
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[Verificar] Falha ao verificar atendimentos: ${message}`);
  process.exit(1);
});
