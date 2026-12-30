/** @category deve-virar-composable — Usa AppData (Pinia); requer renderer inicializado. */
import $dev from "@/helpers/Dev";
import $appdata from "@/helpers/AppData";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import Telemetry from "@/helpers/Telemetry";

/**
 * Modules — runtime de módulos (open / close / query).
 *
 * Responsabilidade: controlar visibilidade e estado de módulos já instalados.
 * Opera sobre `$appdata.modules.<id>`, populado pelo ModuleManager no boot.
 *
 * NÃO instala nem registra módulos — isso é ModuleManager.js.
 *
 * Comportamento (replica PageControl Delphi):
 * - Abrir um módulo embedded fecha automaticamente os outros embedded.
 * - Módulos popup (album, lyric, media) coexistem com embedded.
 * - O Modules.vue monta apenas o módulo embedded ativo (e popups/minimizados)
 *   e mantém os demais em cache para alternância rápida.
 */

// Diálogos do player, não abas — mesmo com `show`.
const NOT_TABS = new Set(["media", "lyric", "album"]);

/**
 * Guardas de fechamento por módulo. O módulo registra um (ex.: a apresentação
 * no ar) e o X da aba / Ctrl+W pedem confirmação antes de sair. Fechar a aba
 * não desliga a projeção: as telas seguem no ar.
 */
const _closeGuards = new Map();

/** Um módulo pede licença antes de a aba fechar. Devolve o cancelamento. */
export function setModuleCloseGuard(id, guard) {
  _closeGuards.set(id, guard);
  return () => {
    if (_closeGuards.get(id) === guard) _closeGuards.delete(id);
  };
}

/** Música, letra, arquivo, vídeo ou som no ar: o Ctrl+W sem aba não encerra o programa. */
function _somethingOnAir() {
  return (
    $appdata.get(KEYS.MODULES.MEDIA.IS_PLAYING, false) === true ||
    $appdata.get(KEYS.MODULES.MEDIA.SHOW, false) === true ||
    $userdata.get(KEYS.MODULES.BACKGROUND_SOUND.IS_PLAYING, false) === true ||
    $userdata.get(KEYS.MODULES.BACKGROUND_PROJECTION.IS_PLAYING, false) === true ||
    $userdata.get(KEYS.MODULES.MEDIA_LIBRARY.IS_PLAYING, false) === true
  );
}

export default {
  /** Verifica se o módulo está registrado (em $appdata.modules.<id>). */
  check(id) {
    return $appdata.exists(`modules.${id}`);
  },

  /**
   * As abas abertas na ordem da barra, que o operador reordena arrastando. A barra,
   * o Ctrl+Tab e o Ctrl+W leem daqui: a ordem de registro dos módulos é alfabética
   * por pasta e, usada por engano, fazia o atalho saltar ou fechar a aba errada.
   */
  tabs() {
    const modules = $appdata.get("modules") || {};
    const order = $userdata.get(KEYS.MODULES.OPEN_ORDER, []);
    const position = new Map(order.map((id, i) => [id, i]));
    return Object.values(modules)
      .filter((m) => m && m.show === true && m.popup !== true && !NOT_TABS.has(m.id))
      .sort((a, b) => (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity));
  },

  /**
   * Abre um módulo e marca como ativo.
   * @param {string} id
   */
  open(id) {
    if (!this.check(id)) {
      console.error(
        `[Modules] open(${id}) — módulo não registrado. Disponíveis:`,
        Object.keys($appdata.get("modules") || {})
      );
      return;
    }
    $dev.write("open", id);
    const wasVisible = $appdata.get(`modules.${id}.show`, false) === true;
    const wasActive = $appdata.get("active_module") === id;
    if (!wasVisible) Telemetry.markStart("module.open", id, { module_id: id });

    // Não dispare duas atualizações reativas ao apenas focar uma aba já
    // aberta. No primeiro open ainda são necessárias as duas escritas, mas em
    // trocas normais só active_module muda — o DOM da aba já está no cache.
    if (!wasVisible) $appdata.set(`modules.${id}.show`, true);
    if (!wasActive) $appdata.set("active_module", id);
    Telemetry.track(wasVisible ? "module_focused" : "module_opened", { module_id: id });
    // Aviso de "o operador pediu esta tela", mesmo se ela já era a ativa: a
    // busca do Hinário (useQuickSearch) põe o cursor nela a cada clique.
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("lj:module-open", { detail: { id } }));
    }

    // Track tab opening order (first opened = leftmost).
    // Ordem ESTÁVEL: focar/reabrir um módulo não o move para o fim;
    // só é adicionado quando aberto pela primeira vez.
    const order = $userdata.get(KEYS.MODULES.OPEN_ORDER, []);
    if (!order.includes(id)) {
      order.push(id);
      $userdata.set(KEYS.MODULES.OPEN_ORDER, order);
    }
  },

  /**
   * Pede para fechar: com guarda (a apresentação no ar), espera a resposta do
   * operador. `false` = o fechamento foi cancelado.
   * @param {string} id
   * @returns {Promise<boolean>}
   */
  async requestClose(id) {
    if (!this.check(id)) return false;
    const guard = _closeGuards.get(id);
    if (guard) {
      let ok = false;
      try {
        ok = (await guard()) !== false;
      } catch {
        ok = false;
      }
      if (!ok) return false;
    }
    this.close(id);
    return true;
  },

  /**
   * Pede para fechar várias abas de uma vez. Primeiro consulta todas as guardas
   * e só fecha se nenhuma delas cancelar — assim "Fechar todos" não deixa um
   * fechamento pela metade quando uma apresentação no ar pede confirmação.
   *
   * @param {string[]} ids
   * @returns {Promise<boolean>}
   */
  async requestCloseMany(ids) {
    const targets = (Array.isArray(ids) ? ids : []).filter((id) => this.check(id));
    if (targets.length === 0) return true;

    for (const id of targets) {
      const guard = _closeGuards.get(id);
      if (!guard) continue;
      let ok = false;
      try {
        ok = (await guard()) !== false;
      } catch {
        ok = false;
      }
      if (!ok) return false;
    }

    for (const id of targets) this.close(id);
    return true;
  },

  /**
   * Fecha um módulo (não importa se popup ou embedded).
   * @param {string} id
   */
  close(id) {
    if (!this.check(id)) return;
    $dev.write("close", id);
    Telemetry.markCancel("module.open", id);

    const tabs = this.tabs();
    $appdata.set(`modules.${id}.show`, false);

    // Remove from open order
    const order = $userdata.get(KEYS.MODULES.OPEN_ORDER, []);
    const idx = order.indexOf(id);
    if (idx !== -1) {
      order.splice(idx, 1);
      $userdata.set(KEYS.MODULES.OPEN_ORDER, order);
    }

    // Como no Chrome: assume a aba da direita; fechando a última, a da esquerda.
    if ($appdata.get("active_module") === id) {
      const i = tabs.findIndex((m) => m.id === id);
      const next = i === -1 ? tabs.at(-1) : (tabs[i + 1] ?? tabs[i - 1]);
      $appdata.set("active_module", next?.id || null);
    }
    Telemetry.track("module_closed", { module_id: id });
  },

  /**
   * ⌘W / Ctrl+W, como no Chrome: fecha a aba à vista. Devolve `false` quando não
   * sobrou aba e nada está no ar — aí quem chamou fecha a janela. Com o player ou
   * um som no ar, sem aba, não faz nada: um toque a mais encerrava o programa no
   * meio da música. Com abas na barra e nenhuma à vista (a tela inicial), não
   * fecha nada: adivinhar uma seria fechar a aba errada.
   */
  closeActiveTab() {
    const tabs = this.tabs();
    if (tabs.length === 0) return _somethingOnAir();
    const active = $appdata.get("active_module");
    if (tabs.some((m) => m.id === active)) this.close(active);
    return true;
  },

  /**
   * O Ctrl+W com guarda: pergunta antes de fechar a aba da apresentação no ar.
   * Devolve `false` só quando não sobrou aba e nada está no ar.
   * @returns {Promise<boolean>}
   */
  async requestCloseActiveTab() {
    const tabs = this.tabs();
    if (tabs.length === 0) return _somethingOnAir();
    const active = $appdata.get("active_module");
    if (tabs.some((m) => m.id === active)) await this.requestClose(active);
    return true;
  },

  /** Ctrl+Tab / Ctrl+Shift+Tab: a próxima aba na ordem da barra (direction: 1 ou -1). */
  cycleTab(direction) {
    const tabs = this.tabs();
    if (tabs.length < 2) return;
    const current = tabs.findIndex((m) => m.id === $appdata.get("active_module"));
    if (current === -1) {
      this.open(tabs[0].id);
      return;
    }
    this.open(tabs[(current + direction + tabs.length) % tabs.length].id);
  },

  /**
   * No shell embedded, minimizar = fechar.
   * (Tray-area do layout antigo foi removida.)
   * @param {string} id
   */
  minimize(id) {
    this.close(id);
  },

  /**
   * Retorna o objeto de um módulo específico (ou TODOS quando id é null).
   * Quando recebe um array, retorna apenas os módulos correspondentes.
   * @param {string | string[] | null} [id]
   * @returns {unknown}
   */
  get(id = null) {
    if (id == null) return $appdata.get("modules");
    if (typeof id === "string") return $appdata.get(`modules.${id}`);

    if (!Array.isArray(id) || id.length === 0) return {};

    return Object.fromEntries(
      id.map((moduleId) => [moduleId, { id: moduleId, ...$appdata.get(`modules.${moduleId}`) }])
    );
  },

  /**
   * Lista visível: módulos com show=true ou minimized=true (popups minimizados).
   * Útil para o renderer só montar quem está realmente em uso.
   */
  visible() {
    const all = $appdata.get("modules") || {};
    return Object.values(all).filter((m) => m && (m.show === true || m.minimized === true));
  },

  /**
   * Ordena lista de módulos pelo título traduzido. Usado pelo CommandPalette.
   */
  sort(modules, $t) {
    return Object.entries(modules)
      .sort(([, a], [, b]) => {
        const ta = a?.title ? $t(a.title).toLowerCase() : "";
        const tb = b?.title ? $t(b.title).toLowerCase() : "";
        return ta.localeCompare(tb);
      })
      .reduce((acc, [k, v]) => {
        acc[k] = v;
        return acc;
      }, {});
  },
  getPath(moduleId) {
    return `modules.${moduleId}`;
  },
};
