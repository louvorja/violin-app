/**
 * A recuperação decide o que o telão mostra quando o arquivo tem um trecho
 * estragado: saltar cedo demais faz a imagem cair de novo no dano; esperar
 * errado deixa a imagem parada além do trecho; um laço de recargas trava a
 * janela. Casos medidos no arquivo real do PR #102 (erro aos 21,07 s, chaves em
 * 21,33 e 23,23 s).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const inspect = vi.fn();
vi.mock("@/helpers/Platform", () => ({
  default: {
    get videoResilience() {
      return { inspect };
    },
  },
}));

import {
  audioOnlyUrl,
  failedPacketTime,
  heldUntil,
  holdVideoAtResume,
  inspectVideo,
  isLocalMediaUrl,
  MAX_RECOVERIES,
  recoverVideo,
  repairedUrl,
  repairUpgrade,
  resumePoint,
  soundSourceFor,
  withoutRepair,
} from "@/helpers/VideoResilience";

const KEYS = [0, 1.9, 19.433333, 21.333333, 23.233333, 25.133333, 98.866667, 100.866667, 102.866667];

let urlSeq = 0;
const freshUrl = () => `louvorja://local/C:/videos/culto-${urlSeq++}.mp4`;

function fakeVideo(over: Record<string, unknown> = {}) {
  return {
    src: "louvorja://local/C:/videos/culto.mp4",
    currentTime: 21.07,
    duration: 239.27,
    paused: false,
    readyState: 4,
    seeking: false,
    error: { code: 3, message: "PIPELINE_ERROR_DECODE: -12909 VTDecompressionOutputCallback" },
    load: vi.fn(),
    pause: vi.fn(function (this: { paused: boolean }) {
      this.paused = true;
    }),
    ...over,
  } as unknown as HTMLVideoElement & { load: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> };
}

beforeEach(() => {
  inspect.mockReset();
  inspect.mockResolvedValue({ ok: true, keyframes: KEYS, audioOnly: true });
});

describe("resumePoint", () => {
  it("o primeiro quadro-chave depois do erro", () => {
    expect(resumePoint(KEYS, 21.07, -Infinity, 0, 239)).toBe(21.333333);
  });

  it("o mesmo trecho falhou de novo logo depois do salto: vai para a chave seguinte", () => {
    expect(resumePoint(KEYS, 21.35, 21.333333, 1, 239)).toBe(23.233333);
  });

  it("um erro exatamente numa chave não salta para ela mesma", () => {
    expect(resumePoint(KEYS, 100.866667, -Infinity, 0, 239)).toBe(102.866667);
  });

  it("sem chave depois, ou perto do fim, não há para onde ir", () => {
    expect(resumePoint(KEYS, 103, -Infinity, 0, 239)).toBeNull();
    expect(resumePoint([0, 238], 200, -Infinity, 0, 238.02)).toBeNull();
  });

  it("sem índice, saltos crescentes a cada falha seguida", () => {
    expect(resumePoint(null, 10, -Infinity, 0, 239)).toBe(11);
    expect(resumePoint(null, 11.2, 11, 1, 239)).toBeCloseTo(13.2, 5);
    expect(resumePoint(null, 13.3, 13.2, 9, 239)).toBeCloseTo(21.3, 5);
  });
});

describe("leituras auxiliares", () => {
  it("tempo do pacote recusado, quando a mensagem traz", () => {
    expect(failedPacketTime("Failed to send video packet for decoding: {timestamp=100933333 duration=33333}")).toBeCloseTo(100.933333, 5);
    expect(failedPacketTime("VTDecompressionOutputCallback -12909")).toBeNull();
    expect(failedPacketTime(undefined)).toBeNull();
  });

  it("URL da visão só de áudio preserva consulta e âncora", () => {
    expect(audioOnlyUrl("louvorja://local/C:/v.mp4")).toBe("louvorja://local/C:/v.mp4?lj_track=audio");
    expect(audioOnlyUrl("louvorja://files/a.mp4?x=1")).toBe("louvorja://files/a.mp4?x=1&lj_track=audio");
    expect(audioOnlyUrl("louvorja://local/v.mp4#t")).toBe("louvorja://local/v.mp4?lj_track=audio#t");
  });

  it("revisão do reparo na URL: troca a anterior e preserva consulta e âncora", () => {
    expect(repairedUrl("louvorja://local/C:/v.mp4", 1)).toBe("louvorja://local/C:/v.mp4?lj_fix=1");
    expect(repairedUrl("louvorja://local/C:/v.mp4?lj_fix=1", 2)).toBe("louvorja://local/C:/v.mp4?lj_fix=2");
    expect(repairedUrl("louvorja://local/v.mp4?a=1&lj_fix=3#t", 4)).toBe("louvorja://local/v.mp4?a=1&lj_fix=4#t");
    expect(withoutRepair("louvorja://local/v.mp4?lj_fix=3&lj_track=audio")).toBe("louvorja://local/v.mp4?lj_track=audio");
    expect(withoutRepair("louvorja://local/v.mp4?lj_fix=3#t")).toBe("louvorja://local/v.mp4#t");
    expect(withoutRepair("louvorja://local/v.mp4")).toBe("louvorja://local/v.mp4");
  });

  it("troca de revisão só vale para a mesma reprodução e a mesma mídia", () => {
    const cur = "louvorja://local/v.mp4?lj_fix=1";
    expect(repairUpgrade({ playback_id: "p1", url: "louvorja://local/v.mp4?lj_fix=2" }, "p1", cur)).toBe(
      "louvorja://local/v.mp4?lj_fix=2"
    );
    expect(repairUpgrade({ playback_id: "p1", url: "louvorja://local/v.mp4?lj_fix=2" }, "p1", "louvorja://local/v.mp4")).toBe(
      "louvorja://local/v.mp4?lj_fix=2"
    );
    expect(repairUpgrade({ playback_id: "p2", url: "louvorja://local/v.mp4?lj_fix=2" }, "p1", cur)).toBeNull();
    expect(repairUpgrade({ playback_id: "p1", url: "louvorja://local/outro.mp4?lj_fix=2" }, "p1", cur)).toBeNull();
    expect(repairUpgrade({ playback_id: "p1", url: cur }, "p1", cur)).toBeNull();
    expect(repairUpgrade(null, "p1", cur)).toBeNull();
  });

  it("só o protocolo local tem índice", () => {
    expect(isLocalMediaUrl("louvorja://local/C:/v.mp4")).toBe(true);
    expect(isLocalMediaUrl("louvorja://onlinevideo/abcdefghijk.mp4")).toBe(true);
    expect(isLocalMediaUrl("blob:louvorja://app/123")).toBe(false);
    expect(isLocalMediaUrl("https://exemplo.com/v.mp4")).toBe(false);
  });
});

describe("inspectVideo / soundSourceFor", () => {
  it("pergunta ao main uma vez por arquivo, sem a consulta da URL", async () => {
    const url = freshUrl();
    await inspectVideo(url);
    await inspectVideo(`${url}?lj_track=audio`);
    expect(inspect).toHaveBeenCalledTimes(1);
    expect(inspect).toHaveBeenCalledWith(url);
  });

  it("o som usa a visão só de áudio quando existe", async () => {
    expect(await soundSourceFor(freshUrl())).toMatch(/\?lj_track=audio$/);
    inspect.mockResolvedValue({ ok: true, keyframes: KEYS, audioOnly: false });
    const semAudio = freshUrl();
    expect(await soundSourceFor(semAudio)).toBe(semAudio);
  });

  it("resposta inválida ou falha do IPC: segue com a URL original e sem índice", async () => {
    inspect.mockResolvedValue({ ok: true, keyframes: ["x"], audioOnly: "sim" });
    expect(await inspectVideo(freshUrl())).toEqual({ keyframes: null, audioOnly: false });
    inspect.mockRejectedValue(new Error("ipc"));
    const url = freshUrl();
    expect(await inspectVideo(url)).toBeNull();
    expect(await soundSourceFor(url)).toBe(url);
  });

  it("fora do protocolo local nem pergunta", async () => {
    expect(await inspectVideo("blob:louvorja://app/1")).toBeNull();
    expect(inspect).not.toHaveBeenCalled();
  });
});

describe("recoverVideo + holdVideoAtResume", () => {
  it("recarrega e espera parado na chave seguinte até o som chegar", async () => {
    const url = freshUrl();
    const el = fakeVideo();
    const recovery = await recoverVideo(el, url);
    expect(recovery).toMatchObject({ errorAt: 21.07, resumeAt: 21.333333, attempt: 1, withIndex: true });
    expect(el.load).toHaveBeenCalledTimes(1);
    expect(heldUntil(el)).toBe(21.333333);

    // Recarregado: o som ainda está antes da chave → a imagem fica nela, parada.
    Object.assign(el, { error: null, currentTime: 0, paused: false });
    expect(holdVideoAtResume(el, 21.2)).toBe("hold");
    expect(el.pause).toHaveBeenCalled();
    expect(el.currentTime).toBe(21.333333);
    // O som alcançou a chave: a espera termina e a sincronia normal assume.
    expect(holdVideoAtResume(el, 21.34)).toBe("released");
    expect(heldUntil(el)).toBeNull();
    expect(holdVideoAtResume(el, 30)).toBe("none");
  });

  it("dano que continua depois da chave: o segundo erro avança, não repete o salto", async () => {
    const url = freshUrl();
    const el = fakeVideo();
    await recoverVideo(el, url);
    Object.assign(el, { error: { code: 3, message: "-12909" }, currentTime: 21.35 });
    const second = await recoverVideo(el, url);
    expect(second?.resumeAt).toBe(23.233333);
    expect(second?.attempt).toBe(2);
  });

  it("o operador voltou para antes do trecho: a espera acaba e o próximo erro recomeça a conta", async () => {
    const url = freshUrl();
    const el = fakeVideo();
    await recoverVideo(el, url);
    expect(holdVideoAtResume(el, 5)).toBe("released");
    Object.assign(el, { error: { code: 3, message: "" }, currentTime: 21.07 });
    expect((await recoverVideo(el, url))?.resumeAt).toBe(21.333333);
  });

  it("voltar a um trecho já passado retoma logo depois dele, não depois do último salto", async () => {
    // Caso do Diego: passou pelos trechos de 21 s e 101 s; ao voltar para 21 s a imagem esperava
    // na chave de 102,87 s e não voltava mais (perto do fim, a reprodução encerrava).
    const url = freshUrl();
    const el = fakeVideo();
    expect((await recoverVideo(el, url))?.resumeAt).toBe(21.333333);
    expect(holdVideoAtResume(el, 21.34)).toBe("released");
    Object.assign(el, { error: { code: 3, message: "" }, currentTime: 101.423 });
    expect((await recoverVideo(el, url))?.resumeAt).toBe(102.866667);
    expect(holdVideoAtResume(el, 102.9)).toBe("released");
    Object.assign(el, { error: { code: 3, message: "" }, currentTime: 21.672 });
    expect((await recoverVideo(el, url))?.resumeAt).toBe(23.233333);
  });

  it("a conta de recargas é por janela de tempo: um culto inteiro de saltos não a esgota", async () => {
    inspect.mockResolvedValue({ ok: true, keyframes: null, audioOnly: false });
    const url = freshUrl();
    const el = fakeVideo({ currentTime: 0, duration: Infinity });
    const now = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    try {
      for (let i = 0; i < MAX_RECOVERIES; i++) {
        Object.assign(el, { error: { code: 3, message: "" }, currentTime: i * 3 });
        expect(await recoverVideo(el, url)).not.toBeNull();
      }
      Object.assign(el, { error: { code: 3, message: "" }, currentTime: 200 });
      expect(await recoverVideo(el, url)).toBeNull();
      now.mockReturnValue(1_000_000 + 121_000);
      expect(await recoverVideo(el, url)).not.toBeNull();
    } finally {
      now.mockRestore();
    }
  });

  it("erro que não é de decodificação (arquivo sumiu, formato) não é recuperado", async () => {
    for (const code of [1, 2, 4]) {
      const el = fakeVideo({ error: { code, message: "" } });
      expect(await recoverVideo(el, freshUrl())).toBeNull();
      expect(el.load).not.toHaveBeenCalled();
    }
  });

  it("sem chave depois do erro: não recarrega, e vale o aviso de falha", async () => {
    const el = fakeVideo({ currentTime: 120 });
    expect(await recoverVideo(el, freshUrl())).toBeNull();
    expect(el.load).not.toHaveBeenCalled();
  });

  it("arquivo inteiro estragado não vira laço de recargas", async () => {
    inspect.mockResolvedValue({ ok: true, keyframes: null, audioOnly: false });
    const url = freshUrl();
    const el = fakeVideo({ currentTime: 0, duration: Infinity });
    let ok = 0;
    for (let i = 0; i < MAX_RECOVERIES + 5; i++) {
      Object.assign(el, { error: { code: 3, message: "" }, currentTime: i * 3 });
      if (await recoverVideo(el, url)) ok++;
    }
    expect(ok).toBe(MAX_RECOVERIES);
  });

  it("fonte trocada (outro vídeo) descarta a espera antiga", async () => {
    const el = fakeVideo();
    await recoverVideo(el, freshUrl());
    (el as { src: string }).src = "louvorja://local/C:/videos/outro.mp4";
    expect(heldUntil(el)).toBeNull();
    expect(holdVideoAtResume(el, 0)).toBe("none");
  });

  it("enquanto busca ou sem metadados, não força nova busca", async () => {
    const el = fakeVideo();
    await recoverVideo(el, freshUrl());
    Object.assign(el, { error: null, currentTime: 3, seeking: true });
    expect(holdVideoAtResume(el, 21)).toBe("hold");
    expect(el.currentTime).toBe(3);
    Object.assign(el, { seeking: false, readyState: 0 });
    expect(holdVideoAtResume(el, 21)).toBe("hold");
    expect(el.currentTime).toBe(3);
  });
});
