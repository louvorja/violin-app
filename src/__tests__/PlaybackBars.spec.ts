import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Toda barra que mostra a posição de uma reprodução anda pelo relógio da mídia
 * (`v-playback-progress`), nunca por `width` com transição.
 *
 * Com `width`, cada barra recebia amostras do tempo e uma transição adivinhava
 * o intervalo entre elas: a principal ficava parada ~2 s e saltava ~9 px (o
 * valor era arredondado para porcentagem inteira), a do slide acelerava e
 * freava dez vezes por segundo, a do rodapé andava 100 ms e parava 100 ms. E
 * animar `width` refaz o layout a cada quadro na thread principal — a barra
 * engasgava justamente quando o Vue estava ocupado.
 *
 * O teste é de fonte porque o jsdom não anima nem faz layout: o tranco só
 * existe na tela.
 */
const BARRAS: { arquivo: string; seletor: string; oQueE: string }[] = [
  { arquivo: "src/components/ui/LjProgress.vue", seletor: ".lj-progress__bar--clock", oQueE: "barra principal e do slide" },
  { arquivo: "src/layout/Footer.vue", seletor: ".player-gauge-fill", oQueE: "medidor do rodapé" },
  { arquivo: "src/views/ProjectionReturn.vue", seletor: ".return-progress-fill", oQueE: "slide no retorno" },
  { arquivo: "src/views/ProjectionReturn.vue", seletor: ".return-track-progress-fill", oQueE: "faixa no retorno" },
  { arquivo: "src/views/Operator.vue", seletor: ".op-progress-fill", oQueE: "faixa no operador" },
  { arquivo: "src/components/Slide.vue", seletor: ".lj-slide__progress", oQueE: "linha da projeção" },
];

function blocoDe(css: string, seletor: string): string | null {
  const inicio = css.search(new RegExp(`^${seletor.replace(/\./g, "\\.")} \\{`, "m"));
  if (inicio === -1) return null;
  const fim = css.indexOf("}", inicio);
  return fim === -1 ? null : css.slice(inicio, fim);
}

describe("barras de reprodução andam pelo relógio da mídia", () => {
  it.each(BARRAS)("$oQueE ($seletor) não anima width", ({ arquivo, seletor }) => {
    const fonte = readFileSync(arquivo, "utf8");
    const bloco = blocoDe(fonte, seletor);
    expect(bloco, `${arquivo}: bloco ${seletor} não encontrado`).not.toBeNull();
    expect(bloco).not.toMatch(/transition:[^;]*width/);
    expect(fonte).toContain("v-playback-progress=");
  });

  it("os componentes da reprodução entregam o relógio às barras", () => {
    expect(readFileSync("src/components/Player.vue", "utf8")).toMatch(/:clock="clock"/);
    expect(readFileSync("src/components/PlayerProgress.vue", "utf8")).toMatch(/:clock="clock"/);
    expect(readFileSync("src/modules/media/components/Index.vue", "utf8")).toMatch(
      /:clock="config\.clock"/
    );
    for (const view of [
      "src/views/Projection.vue",
      "src/views/BackgroundProjection.vue",
      "src/views/BackgroundProjectionReturn.vue",
    ]) {
      expect(readFileSync(view, "utf8"), view).toMatch(/:progress-clock="progressClock"/);
    }
  });
});
