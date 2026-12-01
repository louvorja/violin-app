/**
 * Regravação de um trecho danificado só com o WebCodecs do Chromium — sem ffmpeg.
 *
 * O decodificador por software do Chromium (a libavcodec) oculta dano de conteúdo
 * que o de hardware recusa; o que nem ele aceita (NAL quebrado, quadro-chave
 * estragado) é pulado, e os quadros seguintes se apoiam na última imagem boa, como
 * o mpv faz. Os quadros saem em ordem de exibição e vão para o `VideoEncoder`
 * (hardware quando há, OpenH264 senão) sem B-frames: o trecho novo tem o mesmo
 * número de quadros, nos mesmos instantes.
 *
 * Medido no arquivo do PR #102 (M5): três trechos em 0,4–0,9 s cada com o
 * codificador do VideoToolbox; o `<video>` toca o resultado sem erro e sem perder
 * quadro.
 *
 * @category helper-puro
 */
import { decodeChunks, readSamples, type LoadedPlan } from "@/helpers/VideoDamageScan";

export type RepairRunResult =
  | {
      ok: true;
      /** Amostras novas do trecho (prefixo de 4 bytes; SPS/PPS do codificador no primeiro quadro). */
      samples: Uint8Array[];
      skippedPackets: number;
      /** O quadro-chave do trecho estava estragado: a decodificação começou no GOP anterior. */
      fromPreviousGop: boolean;
      passes: number;
      encoder: string;
    }
  | { ok: false; reason: string };

/** Qualidade quase sem perda: o trecho regravado não pode destoar do resto do vídeo. */
const QUANTIZER = 18;
const BITRATE_FACTOR = 1.5;
const PENDING_FRAMES = 6;
const ENCODE_QUEUE = 6;

interface EncoderChoice {
  config: VideoEncoderConfig;
  label: string;
}

const _choices = new Map<string, Promise<EncoderChoice | null>>();

/** Codificador H.264 que esta máquina tem: hardware primeiro, com quantizador fixo quando dá. */
function _encoderFor(codec: string, width: number, height: number, framerate: number, bitrate: number) {
  const key = `${codec}|${width}x${height}`;
  let known = _choices.get(key);
  if (!known) {
    known = (async () => {
      const level = codec.slice(-2);
      const codecs = [...new Set([codec, `avc1.6400${level}`, `avc1.4d00${level}`, `avc1.42e0${level}`])];
      for (const accel of ["prefer-hardware", "prefer-software"] as const) {
        for (const c of codecs) {
          for (const bitrateMode of ["quantizer", "variable"] as const) {
            const config: VideoEncoderConfig = {
              codec: c,
              width,
              height,
              framerate,
              hardwareAcceleration: accel,
              latencyMode: "quality",
              avc: { format: "avc" },
              bitrateMode,
              ...(bitrateMode === "variable" ? { bitrate } : {}),
            };
            const support = await VideoEncoder.isConfigSupported(config).catch(() => null);
            if (support?.supported) {
              return { config, label: `${accel === "prefer-hardware" ? "hardware" : "software"}/${c}/${bitrateMode}` };
            }
          }
        }
      }
      return null;
    })();
    _choices.set(key, known);
  }
  return known;
}

function _parameterSets(avcC: Uint8Array): Uint8Array {
  const nals: Uint8Array[] = [];
  let p = 5;
  for (const mask of [0x1f, 0xff]) {
    const n = avcC[p++] & mask;
    for (let i = 0; i < n; i++) {
      const len = (avcC[p] << 8) | avcC[p + 1];
      nals.push(avcC.subarray(p + 2, p + 2 + len));
      p += 2 + len;
    }
  }
  const out = new Uint8Array(nals.reduce((s, n) => s + 4 + n.length, 0));
  let at = 0;
  for (const n of nals) {
    new DataView(out.buffer).setUint32(at, n.length);
    out.set(n, at + 4);
    at += 4 + n.length;
  }
  return out;
}

type PassResult =
  | { ok: true; chunks: Uint8Array[]; avcC: Uint8Array; encoder: string }
  | { ok: false; outputsBeforeError: number; reason?: string };

/**
 * Uma passada: decodifica por software pulando `skip` e codifica os instantes `expected`.
 * Quadro que o decodificador não entregou (pacote pulado) repete o anterior.
 */
async function _encodePass(
  loaded: LoadedPlan,
  samples: Uint8Array[],
  pts: number[],
  skip: Set<number>,
  expected: number[],
  bitrate: number
): Promise<PassResult> {
  const { plan, config } = loaded;
  const n = expected.length;
  let encoder: VideoEncoder | null = null;
  let choice: EncoderChoice | null = null;
  let avcC: Uint8Array | null = null;
  let encodeError: unknown = null;
  let next = 0;
  let last: VideoFrame | null = null;
  const chunks: { ts: number; data: Uint8Array }[] = [];
  const pending: VideoFrame[] = [];

  const encodeAt = (frame: VideoFrame, timestamp: number) => {
    const copy = new VideoFrame(frame, { timestamp, duration: plan.frameUs });
    encoder!.encode(copy, {
      keyFrame: next === 0,
      ...(choice!.config.bitrateMode === "quantizer" ? { avc: { quantizer: QUANTIZER } } : {}),
    } as VideoEncoderEncodeOptions);
    copy.close();
    next++;
  };
  const handle = async (frame: VideoFrame) => {
    // Quadros do GOP anterior (quadro-chave estragado) só servem de última imagem boa.
    if (frame.timestamp < expected[0]) {
      last?.close();
      last = frame;
      return;
    }
    if (!encoder) {
      choice = await _encoderFor(plan.codec, frame.displayWidth, frame.displayHeight, 1e6 / plan.frameUs, bitrate);
      if (!choice) throw new Error("no_encoder");
      encoder = new VideoEncoder({
        output: (chunk, meta) => {
          const description = meta?.decoderConfig?.description;
          if (description) avcC = new Uint8Array(description as ArrayBuffer);
          const data = new Uint8Array(chunk.byteLength);
          chunk.copyTo(data);
          chunks.push({ ts: chunk.timestamp, data });
        },
        error: (error) => {
          encodeError = error;
        },
      });
      encoder.configure(choice.config);
    }
    while (next < n && expected[next] < frame.timestamp) encodeAt(last ?? frame, expected[next]);
    if (next < n && expected[next] === frame.timestamp) encodeAt(frame, expected[next]);
    last?.close();
    last = frame;
    while (encoder.encodeQueueSize > ENCODE_QUEUE) {
      await new Promise((resolve) => encoder!.addEventListener("dequeue", resolve, { once: true }));
    }
  };

  let pump: Promise<void> = Promise.resolve();
  let pumpError: unknown = null;
  const decoded = await decodeChunks(config, samples, pts, plan.frameUs, {
    skip,
    throttle: () => pending.length > PENDING_FRAMES,
    onFrame: (frame) => {
      pending.push(frame);
      pump = pump.then(() => {
        const f = pending.shift()!;
        if (pumpError) return f.close();
        return handle(f).catch((error) => {
          pumpError = error;
          f.close();
        });
      });
    },
  });
  await pump;
  const close = () => {
    (last as VideoFrame | null)?.close();
    const enc = encoder as VideoEncoder | null;
    if (enc && enc.state !== "closed") enc.close();
  };
  if (pumpError) {
    close();
    return { ok: false, outputsBeforeError: -1, reason: String((pumpError as Error)?.message || pumpError) };
  }
  if (!decoded.ok || !encoder || !last) {
    close();
    return { ok: false, outputsBeforeError: decoded.ok ? -1 : decoded.outputsBeforeError };
  }
  while (next < n) encodeAt(last, expected[next]);
  try {
    await (encoder as VideoEncoder).flush();
  } catch (error) {
    encodeError ||= error;
  }
  close();
  if (encodeError || !avcC || chunks.length !== n || chunks.some((c, i) => c.ts !== expected[i])) {
    return { ok: false, outputsBeforeError: -1, reason: encodeError ? "encode_error" : "encode_mismatch" };
  }
  const params = _parameterSets(avcC);
  const first = new Uint8Array(params.length + chunks[0].data.length);
  first.set(params);
  first.set(chunks[0].data, params.length);
  return { ok: true, chunks: [first, ...chunks.slice(1).map((c) => c.data)], avcC, encoder: choice!.label };
}

/**
 * Regrava o trecho `[a, b)` (começa num quadro-chave). A própria passada que codifica é
 * a prova: se o decodificador cai, os quadros entregues antes do erro dão o piso do
 * pacote culpado; ele é pulado e a passada recomeça.
 */
export async function repairRun(url: string, loaded: LoadedPlan, a: number, b: number): Promise<RepairRunResult> {
  if (typeof VideoEncoder === "undefined") return { ok: false, reason: "no_encoder" };
  const { plan, config } = loaded;
  const swConfig: VideoDecoderConfig = { ...config, hardwareAcceleration: "prefer-software" };
  const swLoaded: LoadedPlan = { ...loaded, config: swConfig };
  const g = plan.sync.indexOf(a);
  if (g < 0) return { ok: false, reason: "not_keyframe" };
  let from = a;
  let samples = await readSamples(url, plan, a, b);
  let pts = plan.pts.slice(a, b);
  const expected = pts.slice().sort((x, y) => x - y);
  const n = b - a;
  const bytes = samples.reduce((s, x) => s + x.length, 0);
  const bitrate = Math.max(1_000_000, Math.round(((bytes * 8) / ((n * plan.frameUs) / 1e6)) * BITRATE_FACTOR));
  const skip = new Set<number>();
  const memo = new Map<string, boolean>();
  const prefixFails = async (upto: number) => {
    const key = `${upto}:${[...skip].join(",")}`;
    if (!memo.has(key)) memo.set(key, !(await decodeChunks(swConfig, samples, pts, plan.frameUs, { skip, upto })).ok);
    return memo.get(key)!;
  };

  for (let passes = 1; passes <= n + 2; passes++) {
    const pass = await _encodePass(swLoaded, samples, pts, skip, expected, bitrate);
    if (pass.ok) {
      return {
        ok: true,
        samples: pass.chunks,
        skippedPackets: [...skip].filter((i) => i >= a - from).length,
        fromPreviousGop: from !== a,
        passes,
        encoder: pass.encoder,
      };
    }
    if (pass.outputsBeforeError < 0) return { ok: false, reason: pass.reason || "encode_failed" };
    let k = -1;
    for (let j = 0, seen = 0; j < samples.length; j++) {
      if (skip.has(j)) continue;
      if (seen++ === pass.outputsBeforeError) {
        k = j;
        break;
      }
    }
    if (k < 0) return { ok: false, reason: "unlocated" };
    while (k < samples.length - 1 && !(await prefixFails(k + 1))) k++;
    if (k === 0) {
      // Quadro-chave do trecho estragado: começa no GOP anterior (limpo) e o pula.
      if (from !== a || g === 0) return { ok: false, reason: "keyframe" };
      from = plan.sync[g - 1];
      const before = await readSamples(url, plan, from, a);
      samples = [...before, ...samples];
      pts = plan.pts.slice(from, b);
      skip.clear();
      memo.clear();
      skip.add(a - from);
      continue;
    }
    skip.add(k);
    // Dano costuma vir em sequência: confere o vizinho com uma decodificação curta.
    while (k + 1 < samples.length && (await prefixFails(k + 2))) skip.add(++k);
    if (skip.size > samples.length / 2) return { ok: false, reason: "too_damaged" };
  }
  return { ok: false, reason: "too_damaged" };
}
