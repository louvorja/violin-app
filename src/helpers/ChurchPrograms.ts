import $userdata from "@/helpers/UserData";
import Platform from "@/helpers/Platform";
import { KEYS } from "@/constants/UserDataKeys";

export interface ChurchRemoveResult {
  ok: boolean;
  error?: string;
}

/**
 * Remove o arquivo do programa na pasta da igreja, quando configurada.
 * Também limpa as cópias em conflito da mesma data no processo principal.
 */
export async function removeChurchProgramFile(date: string): Promise<ChurchRemoveResult> {
  if (!date) return { ok: true };
  const root = $userdata.get<string>(KEYS.MODULES.PRESENTATION_MODE.CHURCH_FOLDER, "") || "";
  if (!root) return { ok: true };
  const res = await (
    Platform as unknown as {
      church: (op: string, ...args: unknown[]) => Promise<unknown>;
    }
  )
    .church("remove", root, "program", date)
    .catch(() => ({ ok: false, error: "exception" }));
  return res as ChurchRemoveResult;
}
