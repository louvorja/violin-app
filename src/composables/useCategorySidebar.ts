import { computed } from "vue";
import $userdata from "@/helpers/UserData";

/**
 * Preferência por módulo: categorias na lateral esquerda (true) ou na faixa
 * superior (false). A chave vem de `KEYS.MODULES.<módulo>.CATEGORIES_SIDEBAR`.
 */
export function useCategorySidebar(key: string) {
  return computed<boolean>({
    get: () => $userdata.get<boolean>(key, false) === true,
    set: (value: boolean) => $userdata.set(key, value === true),
  });
}
