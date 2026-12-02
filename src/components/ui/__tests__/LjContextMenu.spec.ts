import { afterEach, describe, expect, it, vi } from "vitest";
import { h } from "vue";
import { nextTick } from "vue";
import type { VueWrapper } from "@vue/test-utils";
import LjContextMenu from "../LjContextMenu.vue";
import type { LjMenuItem } from "../types";
import { mountUi } from "./mountUi";

/**
 * O menu de contexto é o mesmo do botão de opções, aberto com o botão direito
 * no card. O conteúdo é teleportado, então os asserts olham o `document`.
 */

const montados: VueWrapper[] = [];

afterEach(() => {
  while (montados.length) montados.pop()!.unmount();
  document.body.innerHTML = "";
});

const flush = async () => {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await nextTick();
};

function mountMenu(items: LjMenuItem[], quick: LjMenuItem[] = []) {
  const wrapper = mountUi(LjContextMenu, {
    attachTo: document.body,
    props: { items, quick },
    slots: {
      default: () =>
        h("div", { class: "alvo", tabindex: "0" }, [
          h("span", { class: "alvo-filho" }, "Card do vídeo"),
        ]),
    },
  });
  montados.push(wrapper as unknown as VueWrapper);
  return document.querySelector(".alvo") as HTMLElement;
}

const menu = () => document.querySelector('[role="menu"]');
const itemsOf = (role = "menuitem") => Array.from(document.querySelectorAll(`[role="${role}"]`));
const byText = (text: string, role = "menuitem") =>
  itemsOf(role).find((el) => el.textContent?.includes(text));

const rightClick = (el: Element) => {
  const event = new MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    clientX: 40,
    clientY: 60,
  });
  el.dispatchEvent(event);
  return event;
};

describe("LjContextMenu", () => {
  it("só abre com o botão direito", async () => {
    mountMenu([{ label: "Exportar vídeo", action: () => {} }]);

    expect(menu()).toBeNull();
    expect(document.body.textContent).not.toContain("Exportar vídeo");
  });

  it("abre no card e impede o menu do sistema", async () => {
    const target = mountMenu([{ label: "Exportar vídeo", action: () => {} }]);

    const event = rightClick(target);
    await flush();

    expect(event.defaultPrevented).toBe(true);
    expect(menu()).not.toBeNull();
  });

  it("o clique direito no filho do card também abre (a área toda é o gatilho)", async () => {
    mountMenu([{ label: "Exportar vídeo", action: () => {} }]);

    rightClick(document.querySelector(".alvo-filho")!);
    await flush();

    expect(menu()).not.toBeNull();
  });

  it("executa a ação do item e fecha o menu", async () => {
    const action = vi.fn();
    const target = mountMenu([{ label: "Exportar vídeo", action }]);

    rightClick(target);
    await flush();
    byText("Exportar vídeo")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();

    expect(action).toHaveBeenCalledTimes(1);
    expect(menu()).toBeNull();
  });

  it("item desabilitado se anuncia como tal e não dispara", async () => {
    const action = vi.fn();
    const target = mountMenu([{ label: "Exportar vídeo", disabled: true, action }]);

    rightClick(target);
    await flush();

    const item = byText("Exportar vídeo")!;
    expect(item.getAttribute("aria-disabled")).toBe("true");
    item.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();

    expect(action).not.toHaveBeenCalled();
    expect(menu()).not.toBeNull();
  });

  it("mostra dica no item desabilitado (por que não dá para usar)", async () => {
    const target = mountMenu([
      {
        label: "Exportar vídeo",
        disabled: true,
        hint: "Baixe o vídeo primeiro",
        action: () => {},
      },
    ]);

    rightClick(target);
    await flush();

    expect(byText("Exportar vídeo")?.textContent).toContain("Baixe o vídeo primeiro");
  });

  it("as ações rápidas ficam no topo e também chamam a ação", async () => {
    const play = vi.fn();
    const target = mountMenu([{ label: "Detalhes", action: () => {} }], [
      { label: "Reproduzir", action: play },
    ]);

    rightClick(target);
    await flush();

    const quick = document.querySelector(".lj-menu__quick");
    expect(quick).not.toBeNull();
    const button = Array.from(quick!.querySelectorAll('[role="menuitem"]')).find((el) =>
      el.textContent?.includes("Reproduzir")
    ) as HTMLElement;
    button.click();
    await flush();

    expect(play).toHaveBeenCalledOnce();
  });

  it("submenu também funciona no menu de contexto", async () => {
    const mover = vi.fn();
    const target = mountMenu([
      {
        label: "Mover para categoria",
        children: [
          { label: "Louvores", checked: true, action: mover },
          { label: "Sermões", checked: false, action: mover },
        ],
      },
    ]);

    rightClick(target);
    await flush();
    byText("Mover para categoria")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();

    const opcoes = itemsOf("menuitemcheckbox");
    expect(opcoes.map((el) => el.textContent?.trim())).toEqual(["Louvores", "Sermões"]);
    expect(opcoes[1].getAttribute("aria-checked")).toBe("false");

    opcoes[1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
    await flush();

    expect(mover).toHaveBeenCalledTimes(1);
  });
});
