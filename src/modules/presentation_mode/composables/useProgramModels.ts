import type { LiturgyItem } from "@/types/Liturgy";
import type { ModelDoc } from "@/types/WorshipDoc";

import { ref } from "vue";
import $docs from "@/helpers/DocStore";
import Telemetry from "@/helpers/Telemetry";
import { DB_TABLE } from "@/constants/DbTables";

import {
  isWorshipDocsReady,
  modelDocs,
  normalizeModelDoc,
  saveWorshipDocNow,
} from "@/helpers/WorshipDocs";
import { fromPortable, mapPaths, toPortable } from "../program/portable";
import { toLegacyModel } from "../program/legacyFile";
import { churchFiles, useChurchFolder } from "./useChurchFolder";

/**
 * Modelos de culto (Sábado…). Com pasta da igreja, ficam em
 * `LouvorJA/modelos/` e valem para todo computador; sem ela, no cache
 * unificado deste (`liturgy.library`, `kind: "model"`).
 * Um modelo que só este computador tinha sobe para a pasta na primeira leitura.
 * O arquivo da pasta continua no formato `version: 1` (LiturgyItem antigo).
 */

const TABLE = DB_TABLE.LITURGY_LIBRARY;
const models = ref<ModelDoc[]>([]);

const rootOf = () => useChurchFolder().root.value;
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const byName = (a: ModelDoc, b: ModelDoc) => a.name.localeCompare(b.name);

async function localModels(): Promise<ModelDoc[]> {
  if (isWorshipDocsReady()) return modelDocs().map((m) => clone(m));
  const raw = (await $docs.getAll<Record<string, unknown>>(TABLE).catch(() => [])) ?? [];
  return raw.map((item) => normalizeModelDoc(item)).filter((m): m is ModelDoc => m !== null);
}

async function load(): Promise<ModelDoc[]> {
  const local = (await localModels()).sort(byName);
  const root = rootOf();
  if (!root) {
    models.value = local;
    return models.value;
  }
  const listed = await churchFiles.list("model");
  if (!listed.ok) {
    models.value = local;
    return models.value;
  }
  const shared: ModelDoc[] = [];
  for (const name of listed.names) {
    const res = await churchFiles.read<Record<string, unknown>>("model", name);
    if (!res.ok || !res.doc) continue;
    const doc = normalizeModelDoc(res.doc);
    if (!doc) continue;
    shared.push(mapPaths(doc, (p) => fromPortable(p, root)));
  }
  for (const m of local.filter((l) => !shared.some((s) => s.id === l.id))) {
    await save(m, false);
    shared.push(m);
  }
  models.value = shared.sort(byName);
  return models.value;
}

async function save(model: ModelDoc, reload = true): Promise<boolean> {
  const root = rootOf();
  try {
    await saveWorshipDocNow(clone(model));
    if (root) {
      const res = await churchFiles.write(
        "model",
        model.slug,
        toLegacyModel(mapPaths(clone(model), (p) => toPortable(p, root)))
      );
      if (!res.ok) {
        Telemetry.track("presentation_church_save_failed", { error: res.error, kind: "model" });
        return false;
      }
    }
  } catch (e) {
    Telemetry.captureException(e, { source: "presentation_model_save" });
    return false;
  }
  if (reload) await load();
  return true;
}

export function useProgramModels() {
  return { models, load, save };
}
