import $snackbar from "@/helpers/Snackbar";
import { i18nAtual } from "@/i18n";
import Telemetry from "@/helpers/Telemetry";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { MusicActionEnum } from "@/enums/MusicActionEnum";
import { LITURGY_VERSION_ACTION } from "@/config/MusicAction";
import { openCustomMusic } from "@/helpers/CustomMusicCatalog";
import Media from "@/composables/useMedia";
import type { LiturgyItem } from "@/types/Liturgy";
import {
  useItemExecution,
  type ItemExecutionAdapter,
  type ItemExecutionResult,
} from "@/modules/liturgy/composables/useItemExecution";
import type { ProgramBibleRef, ProgramItem } from "@/types/Presentation";
import { newItem } from "@/modules/liturgy/item";
import { applyOverride, isMusicMode, type MusicMode } from "../program/musicModes";
import { currentMusicOverride } from "./useMusicOverride";
import { projectBiblePassage } from "@/helpers/BibleProjection";
import { isPowerPoint, powerPointAsPdf } from "./usePowerPoint";
import { useCloudFiles } from "./useCloudFiles";
import { isUrl } from "../program/paths";
import { canvaDesignOf } from "../program/items";

/**
 * A versão escolhida no topo do módulo vence a pedida. Playback imposto a uma
 * música sem playback cai no cantado, em vez de não tocar nada.
 */
function effectiveMode(mode: MusicMode | string): { mode: MusicMode | string; forcedPb: boolean } {
  if (!isMusicMode(mode)) return { mode, forcedPb: false };
  const override = currentMusicOverride();
  const effective = applyOverride(mode, override);
  return { mode: effective, forcedPb: effective === "pb" && mode !== "pb" };
}

/**
 * Toca uma música no formato pedido. Com letra, ela vai minimizada — os
 * slides aparecem na grade do palco do módulo, não na janela do player por
 * cima dele. "Só áudio" toca sem mandar nada às telas e aparece no palco
 * com o player.
 */
export function playMusicInMode(idMusic: number, requested: MusicMode | string = "sung"): void {
  const { mode, forcedPb } = effectiveMode(requested);
  if (mode === "audio" || mode === "audio_pb") {
    Media.stop();
    void Media.openAudio({
      id_music: idMusic,
      mode: mode === "audio_pb" ? MusicActionEnum.INSTRUMENTAL : MusicActionEnum.AUDIO,
    });
    return;
  }
  const open = (m: MusicMode | string) =>
    Media.open({
      id_music: idMusic,
      mode: LITURGY_VERSION_ACTION[m] ?? MusicActionEnum.AUDIO,
      minimized: true,
    });
  void open(mode).then((ok) => {
    if (!ok && forcedPb) void open("sung");
  });
}

/**
 * Música personalizada no formato pedido, também minimizada. O caminho é o
 * mesmo das listas e da liturgia (`openCustomMusic`), que relê o documento.
 */
export function playCustomMusicInMode(
  customId: string,
  requested: MusicMode | string = "sung"
): void {
  const { mode, forcedPb } = effectiveMode(requested);
  const open = (m: MusicMode | string) =>
    openCustomMusic(customId, LITURGY_VERSION_ACTION[m] ?? MusicActionEnum.AUDIO, {
      minimized: true,
    });
  void open(mode).then((ok) => {
    if (!ok && forcedPb) void open("sung");
  });
}

async function freshCanvaUrl(designId: string, storedUrl = ""): Promise<string> {
  let url = storedUrl;
  try {
    const fresh = await window.louvorjaApi?.canva?.designUrl(designId);
    if (fresh?.ok && fresh.url) url = fresh.url;
  } catch {
    // Fica o link guardado.
  }
  return url;
}

function showCanvaError(): void {
  const t = i18nAtual()?.global?.t as ((_key: string) => string) | undefined;
  $snackbar.error(t?.("modules.presentation_mode.canva.site_failed") ?? "Canva");
}

const isAudioMode = (mode: string): boolean => mode === "audio" || mode === "audio_pb";

/** O item do programa como `LiturgyItem`: o que o motor da liturgia recebe. */
function sourceOf(item: ProgramItem): LiturgyItem | null {
  // Momento/anúncios: o operador escolhe o sub-item; o item em si não projeta.
  if (item.children?.length) return null;

  if (item.bible) {
    const base =
      item.liturgyItem?.tipo === LiturgyItemTypeEnum.BIBLIA
        ? item.liturgyItem
        : newItem(LiturgyItemTypeEnum.BIBLIA, {
            id: item.id,
            item: item.title || item.bible.reference,
            subitem: item.bible.reference,
            bible: item.bible,
          });
    return {
      ...base,
      item: item.title || base.item || item.bible.reference,
      bible: item.bible,
    };
  }

  if (!item.liturgyItem) return null;
  return { ...item.liturgyItem, item: item.title || item.liturgyItem.item };
}

/**
 * Executar um item do programa pelo mesmo caminho da liturgia, com uma camada
 * de adaptação só para o que o programa faz diferente:
 *
 * - música cantada/playback/letra abre minimizada na grade do palco (F3);
 * - design do Canva pede um `view_url` novo antes de abrir o site;
 * - arquivo local na nuvem desce antes e PowerPoint vira PDF.
 *
 * Os demais tipos vão direto ao motor da liturgia. Como o item original (com
 * `linked_overlay_id`, `ref_id`, cor…) chega ao despacho, o overlay vinculado
 * também é ativado no programa.
 */
export function useProgramExecution() {
  const cloud = useCloudFiles();

  const adapter: ItemExecutionAdapter = {
    async resolve(item, request) {
      const design = canvaDesignOf({ liturgyItem: item });
      if (design) {
        const url = await freshCanvaUrl(design, item.url);
        if (!url) {
          showCanvaError();
          return null;
        }
        return { ...item, url };
      }

      if (item.tipo === LiturgyItemTypeEnum.MUSICA) {
        // Sem música escolhida, deixa o motor da liturgia avisar/pedir a escolha.
        if (item.escolha || !item.id_music) return item;
        const requested = isMusicMode(item.subtipo) ? item.subtipo : (request.musicMode ?? "sung");
        const { mode } = effectiveMode(requested);
        if (item.id_music > 0) playMusicInMode(item.id_music, requested);
        else if (item.ref_id) playCustomMusicInMode(item.ref_id, requested);
        else return { handled: "skipped" };
        return { handled: isAudioMode(mode) ? "skipped" : "projected" };
      }

      if (
        item.tipo === LiturgyItemTypeEnum.ARQUIVO &&
        item.dir &&
        !isUrl(item.dir) &&
        !item.ref_id
      ) {
        // Só na nuvem, o vídeo tocaria aos trancos enquanto baixa: o operador decide.
        if (!(await cloud.ensureLocal(item.dir, item.item))) return null;
        if (!isPowerPoint(item.dir)) return item;
        const pdf = await powerPointAsPdf(item.dir, item.item);
        return pdf ? { ...item, dir: pdf } : null;
      }

      return item;
    },
  };

  const runner = useItemExecution(adapter);
  const { executeAnnouncements } = runner;

  function sendBible(ref: ProgramBibleRef): void {
    void projectBiblePassage(ref).catch((error: unknown) => {
      Telemetry.captureException(error, { source: "presentation_mode.execute.bible" });
    });
  }

  /**
   * Item com sub-itens (anúncios) não projeta: o operador escolhe o sub-item.
   * Devolve o resultado da execução (ou `skipped` para item sem conteúdo).
   */
  async function execute(item: ProgramItem, mode?: MusicMode): Promise<ItemExecutionResult> {
    const source = sourceOf(item);
    if (!source) return "skipped";
    return runner.execute(source, { musicMode: mode });
  }

  /**
   * Um arquivo solto (biblioteca) vai para a tela principal como um item de
   * arquivo da liturgia; o adaptador cuida de nuvem e PowerPoint.
   */
  function projectPath(path: string, name: string): void {
    void runner.execute(newItem(LiturgyItemTypeEnum.ARQUIVO, { dir: path, item: name }), {});
  }

  /**
   * Design do Canva no navegador: a página ao vivo na janela de site, pelo
   * mesmo caminho do item Site da liturgia (o main aperta "Apresentar em tela
   * cheia" em toda página do canva.com). O `view_url` expira, então cada envio
   * pede um novo; sem conexão, vale o guardado no item.
   */
  function projectCanva(designId: string, title: string, storedUrl = ""): void {
    void (async () => {
      const url = await freshCanvaUrl(designId, storedUrl);
      if (!url) {
        showCanvaError();
        return;
      }
      await runner.execute(newItem(LiturgyItemTypeEnum.SITE, { url, item: title }), {});
    })();
  }

  /**
   * O PowerPoint gerado de novo ("Gerar de novo", fonte instalada): o PDF novo
   * entra no lugar do antigo, sem mudar o que o módulo considera no ar.
   */
  function projectPdf(pdf: string, name: string): void {
    void runner.execute(newItem(LiturgyItemTypeEnum.ARQUIVO, { dir: pdf, item: name }), {});
  }

  /**
   * Um filho de momento: o arquivo vai como qualquer arquivo da biblioteca; o
   * anúncio abre a projeção de anúncios naquele ponto.
   */
  function executeChild(item: ProgramItem, childId: string): boolean {
    const index = item.children?.findIndex((c) => c.id === childId) ?? -1;
    const child = item.children?.[index];
    if (!child) return false;
    if (child.path) {
      projectPath(child.path, child.title);
      return true;
    }
    if (child.ref && item.liturgyItem) {
      // A lista do programa é a seleção/ordem que vale: o anúncio clicado é o
      // ponto de partida, mesmo que a biblioteca tenha mudado desde a importação.
      const ids: string[] = [];
      for (const c of item.children ?? []) {
        if (c.ref && !ids.includes(c.ref)) ids.push(c.ref);
      }
      const start = Math.max(0, ids.indexOf(child.ref));
      void executeAnnouncements({ ...item.liturgyItem, anuncios_ids: ids }, start);
      return true;
    }
    return false;
  }

  return { execute, executeChild, projectPath, projectCanva, projectPdf, sendBible };
}
