/**
 * @category helper-puro — Em que tela (projeção ou retorno) está a janela de uma feature.
 *
 * A maioria das janelas tem tela fixa: `/projection` é sempre a projeção,
 * `/projection/return` é sempre o retorno. As de utilitários (painel de
 * recados, relógio, cronômetro…) não: o operador escolhe o monitor na própria
 * ribbon, e o relógio já nasce no papel de retorno. Sem perguntar, a
 * sobreposição marcada "só no retorno" sumiria justamente do painel de recados
 * que o operador pôs no monitor de retorno.
 */

import Platform from "@/helpers/Platform";
import $userdata from "@/helpers/UserData";
import { KEYS } from "@/constants/UserDataKeys";
import { roleOfFeature } from "@/helpers/DisplayRoles";
import type { OverlaySurface } from "@/types/Overlay";

interface DisplaysRoleApi {
  getPreferred?: (feature: string) => Promise<{ id: number } | null>;
  getRoles?: () => Promise<{ role: string; displayId: number | null }[]>;
}

/**
 * Tela da janela de `feature`: "return" quando ela abre no monitor de retorno,
 * "projection" em qualquer outro caso.
 *
 * No desktop compara o monitor que a feature usa com o do papel de retorno —
 * a escolha da ribbon grava um monitor, não um papel. Se retorno e projeção
 * são o mesmo monitor, vale projeção: é a tela que a igreja vê. Na dúvida
 * (sem monitor, IPC falhando) também projeção, que é o comportamento de antes.
 */
export async function overlaySurfaceOfFeature(
  feature: string
): Promise<Exclude<OverlaySurface, "obs">> {
  if (!feature) return "projection";
  try {
    const api = (Platform as { displays?: DisplaysRoleApi }).displays;
    if (Platform.isDesktop && api?.getPreferred && api.getRoles) {
      const [preferred, roles] = await Promise.all([api.getPreferred(feature), api.getRoles()]);
      const displayOf = (role: string) => roles?.find((r) => r.role === role)?.displayId ?? null;
      const stage = displayOf("stage");
      if (
        preferred &&
        stage != null &&
        preferred.id === stage &&
        preferred.id !== displayOf("projection")
      ) {
        return "return";
      }
      return "projection";
    }

    const chosen =
      ($userdata.get(KEYS.OPTIONS.DISPLAYS.FEATURE_ROLES, {}) as Record<string, string>) ?? {};
    const role = feature in chosen ? chosen[feature] : roleOfFeature(feature);
    return role === "stage" ? "return" : "projection";
  } catch {
    return "projection";
  }
}
