import type { LiturgyEntry, LiturgyItem } from "@/types/Liturgy";
import { isWorshipBlock } from "@/types/WorshipBlock";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";



/**
 * Preparo da lista para exibição: agrupar os itens sob o bloco a que pertencem
 * e calcular a hora de cada um.
 *
 * Fica fora do `useLiturgyItems` porque a shell também mostra a liturgia, no
 * painel lateral. Enquanto isso era privado do módulo, o painel listava os
 * itens crus: um item podia aparecer numa ordem no painel e em outra na tela
 * cheia, e nenhum deles exibia horário.
 */
export function agruparPorBloco(list: LiturgyItem[]): LiturgyItem[] {
  const result: LiturgyItem[] = [];
  let pending: LiturgyItem[] = [];
  let currentBloco: LiturgyItem | null = null;

  for (const item of list) {
    if (item.tipo === LiturgyItemTypeEnum.BLOCO) {
      if (currentBloco) {
        result.push(currentBloco);
        result.push(...pending);
      } else if (pending.length > 0) {
        result.push(...pending);
      }
      currentBloco = item;
      pending = [];
    } else {
      pending.push(item);
    }
  }
  if (currentBloco) {
    result.push(currentBloco);
    result.push(...pending);
  } else if (pending.length > 0) {
    result.push(...pending);
  }

  return result;
}

/*
 * A posição no array é o que decide em que bloco o item aparece: a timeline é
 * um `v-for` plano e um cabeçalho BLOCO abre uma seção que vai até o próximo
 * cabeçalho (ou até o fim). Dentro dessa seção convivem itens do bloco — os
 * que têm `blocoId` igual ao do cabeçalho — e itens soltos, que a tela mostra
 * embaixo do cabeçalho mas sem a faixa do bloco.
 *
 * Por isso "fim do bloco" tem duas leituras e só uma serve para posicionar:
 * o fim da SEÇÃO é a borda com o próximo cabeçalho, e os soltos não fazem
 * parte do bloco. O fim do BLOCO é depois do último item vinculado a ele (ou
 * logo abaixo do cabeçalho, quando o bloco ainda não tem filhos) — é isso
 * que o `saveItem` usa para entrar num bloco e para mover o item quando o
 * operador troca o bloco, o que antes só acontecia via drag-and-drop.
 */

/** Cabeçalho BLOCO da seção que contém `indice`. */
export function blocoDaSecao(lista: LiturgyItem[], indice: number): string | null {
  if (indice <= 0 || indice >= lista.length) return null;
  if (lista[indice].tipo === LiturgyItemTypeEnum.BLOCO) return null;
  for (let i = indice - 1; i >= 0; i--) {
    if (lista[i].tipo === LiturgyItemTypeEnum.BLOCO) return lista[i].id || null;
  }
  return null;
}

/**
 * Primeiro índice depois do último item vinculado ao bloco dentro da seção.
 * Bloco sem filhos ganha o item logo abaixo do cabeçalho: os soltos que vêm
 * em seguida não são do bloco, então entrar nele não empurra o item para o
 * fim da seção. `lista.length` quando o bloco não existe (ou não há bloco).
 */
export function indiceFimDoBloco(lista: LiturgyItem[], blocoId?: string | null): number {
  if (!blocoId) return lista.length;
  const inicio = lista.findIndex((i) => i.tipo === LiturgyItemTypeEnum.BLOCO && i.id === blocoId);
  if (inicio < 0) return lista.length;
  let destino = inicio + 1;
  let i = inicio + 1;
  while (i < lista.length && lista[i].tipo !== LiturgyItemTypeEnum.BLOCO) {
    if (lista[i].blocoId === blocoId) destino = i + 1;
    i++;
  }
  return destino;
}

/**
 * Move o item para depois do último item do bloco. O destino é calculado
 * sobre a lista já sem o item, então não há aritmética de índice: sai do
 * lugar antigo e entra logo atrás do último filho (ou do cabeçalho).
 * Devolve a mesma referência quando a posição não muda.
 */
export function reposicionarParaBloco(
  lista: LiturgyItem[],
  id: string,
  blocoId: string
): LiturgyItem[] {
  const idx = lista.findIndex((i) => i.id === id);
  if (idx < 0) return lista;
  const semOItem = lista.filter((i) => i.id !== id);
  const destino = indiceFimDoBloco(semOItem, blocoId);
  if (destino === idx) return lista;
  const nova = [...semOItem];
  nova.splice(destino, 0, lista[idx]);
  return nova;
}

export function somarMinutos(time: string, minutes: number): string {
  if (!time) return "";
  const [h, m] = time.split(":").map(Number);
  if (isNaN(h) || isNaN(m)) return time;
  const delta = Number.isFinite(minutes) ? Math.round(minutes) : 0;
  const total = (((h * 60 + m + delta) % 1440) + 1440) % 1440;
  const newH = Math.floor(total / 60);
  const newM = total % 60;
  return `${String(newH).padStart(2, "0")}:${String(newM).padStart(2, "0")}`;
}

/**
 * Hora real de término da liturgia: pega o último item com horário válido e
 * soma a duração dele (quando não é um cabeçalho de bloco).
 */
export function calcularHorarioFim(items: LiturgyItem[]): string {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const hora = lerHorario(item?.time);
    if (!hora) continue;
    if (item.tipo === LiturgyItemTypeEnum.BLOCO) return hora;
    const dur = Number(item.duration) || 0;
    return dur > 0 ? somarMinutos(hora, dur) : hora;
  }
  return "";
}

/** Formata minutos totais para exibição compacta ("45min", "1h", "1h 15min"). */
export function formatarDuracao(minutes: number): string {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (total <= 0) return "";
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h > 0 && m > 0) return `${h}h ${m}min`;
  if (h > 0) return `${h}h`;
  return `${m}min`;
}

/** Separa subtítulo no formato `"<icon>|||<texto>"` (usado por itens agendados). */
export function parseSubitem(sub: string | undefined | null): { icon: string; text: string } {
  const raw = sub || "";
  const idx = raw.indexOf("|||");
  if (idx >= 0) {
    return { icon: raw.slice(0, idx), text: raw.slice(idx + 3) };
  }
  return { icon: "", text: raw };
}

/** A hora vem também de arquivos importados; valores inválidos não viram âncoras. */
export function lerHorario(value: unknown): string {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)
    ? value.slice(0, 5)
    : "";
}

/**
 * Relógio da liturgia: um bloco carimba a hora de início do trecho e cada item
 * seguinte começa quando o anterior termina — incluindo itens fora do bloco.
 *
 * A hora manual é uma âncora. Horas automáticas são calculadas novamente a
 * cada alteração, sem transformar a hora exibida numa escolha do operador.
 * Dados antigos não distinguiam as duas: preservamos a primeira hora e as que
 * diferem da continuação; as coincidentes continuam automáticas. A inferência
 * só é necessária até o próximo save, que grava o modo explicitamente.
 */
function atribuirHorarios(list: LiturgyItem[]): LiturgyItem[] {
  const result: LiturgyItem[] = [];
  let prevEnd = "";

  for (const item of list) {
    const hora = lerHorario(item.time);
    const gerenciado = item.tipo !== LiturgyItemTypeEnum.BLOCO && !!item.blocoId;
    const modo =
      gerenciado || item.time_mode === "auto" || !hora
        ? "auto"
        : item.time_mode === "manual" || item.tipo === LiturgyItemTypeEnum.BLOCO || hora !== prevEnd
          ? "manual"
          : "auto";
    const inicio = modo === "manual" ? hora : prevEnd;
    if (item.tipo === LiturgyItemTypeEnum.BLOCO) {
      prevEnd = inicio;
      result.push({ ...item, time: inicio, time_mode: modo });
      continue;
    }

    const rawDur = Number(item.duration);
    const dur = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : 0;
    // Sem duração definida não sabemos quando o item termina — propagar a mesma
    // hora para todos os itens seguintes criava horários repetidos falsos.
    prevEnd = inicio && dur > 0 ? somarMinutos(inicio, dur) : "";
    result.push({ ...item, time: inicio, time_mode: modo });
  }

  return result;
}

/** A lista como o operador a vê — no módulo e no painel da shell. */
export function prepararAgenda(lista: LiturgyItem[]): LiturgyItem[] {
  return atribuirHorarios(agruparPorBloco(lista));
}

/** Persistência guarda somente as âncoras; a hora automática pertence à exibição. */
export function agendaParaPersistir(lista: LiturgyItem[]): LiturgyItem[] {
  return prepararAgenda(lista).map((item) => ({
    ...item,
    time: item.time_mode === "manual" ? item.time : "",
  }));
}

/* ==========================================================================
 * Agenda no modelo novo: array misto de blocos (com itens aninhados) e itens
 * soltos. A ordem do array é a ordem visual e a agenda anda nessa ordem.
 * ========================================================================== */

function advanceEnd(start: string, duration: number): string {
  return start && duration > 0 ? somarMinutos(start, duration) : "";
}

function scheduleItem(
  item: LiturgyItem,
  prevEnd: string,
  managedByBlock: boolean
): { prepared: LiturgyItem; nextEnd: string } {
  const hora = lerHorario(item.time);
  const modo: "manual" | "auto" = managedByBlock
    ? "auto"
    : item.time_mode === "auto" || !hora
      ? "auto"
      : item.time_mode === "manual" || hora !== prevEnd
        ? "manual"
        : "auto";
  const inicio = modo === "manual" ? hora : prevEnd;
  const rawDur = Number(item.duration);
  const dur = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : 0;
  return {
    prepared: { ...item, time: inicio, time_mode: modo },
    nextEnd: advanceEnd(inicio, dur),
  };
}

/**
 * Calcula os horários de exibição das entradas: âncora do bloco, itens do
 * bloco em continuação automática, e itens soltos com a mesma regra de antes.
 */
export function prepararAgendaEntries(entries: readonly LiturgyEntry[]): LiturgyEntry[] {
  const result: LiturgyEntry[] = [];
  let prevEnd = "";

  for (const entry of entries) {
    if (isWorshipBlock<LiturgyItem>(entry)) {
      const hora = lerHorario(entry.time);
      const modo: "manual" | "auto" = entry.time_mode === "auto" || !hora ? "auto" : "manual";
      const inicio = modo === "manual" ? hora : prevEnd;
      const items: LiturgyItem[] = [];
      let childEnd = inicio;
      for (const item of entry.items) {
        const scheduled = scheduleItem(item, childEnd, true);
        items.push(scheduled.prepared);
        childEnd = scheduled.nextEnd;
      }
      result.push({ ...entry, time: inicio, time_mode: modo, items });
      prevEnd = childEnd;
      continue;
    }

    const scheduled = scheduleItem(entry, prevEnd, false);
    result.push(scheduled.prepared);
    prevEnd = scheduled.nextEnd;
  }

  return result;
}

/** Guarda só as âncoras: bloco manual guarda a hora; item em bloco não guarda hora. */
export function agendaEntriesParaPersistir(entries: readonly LiturgyEntry[]): LiturgyEntry[] {
  return prepararAgendaEntries(entries).map((entry) => {
    if (isWorshipBlock<LiturgyItem>(entry)) {
      return {
        ...entry,
        time: entry.time_mode === "manual" ? entry.time : "",
        time_mode: entry.time_mode,
        items: entry.items.map((item) => {
          const clean = { ...item, time_mode: "auto" as const };
          delete clean.time;
          return clean;
        }),
      };
    }
    return {
      ...entry,
      time: entry.time_mode === "manual" ? entry.time : "",
      time_mode: entry.time_mode,
    };
  });
}

/** Último horário de término da agenda (itens e blocos na ordem das entradas). */
export function calcularHorarioFimEntries(entries: readonly LiturgyEntry[]): string {
  let end = "";
  const applyItem = (item: LiturgyItem) => {
    const hora = lerHorario(item.time);
    if (!hora) return;
    const dur = Number(item.duration) || 0;
    end = dur > 0 ? somarMinutos(hora, dur) : hora;
  };
  for (const entry of prepararAgendaEntries(entries)) {
    if (isWorshipBlock<LiturgyItem>(entry)) {
      const hora = lerHorario(entry.time);
      if (hora) end = hora;
      for (const item of entry.items) applyItem(item);
    } else {
      applyItem(entry);
    }
  }
  return end;
}
