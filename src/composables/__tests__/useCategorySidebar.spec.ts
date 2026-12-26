import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import $userdata from "@/helpers/UserData";
import { useCategorySidebar } from "@/composables/useCategorySidebar";
import { KEYS } from "@/constants/UserDataKeys";

const KEY = KEYS.MODULES.MEDIA_LIBRARY.CATEGORIES_SIDEBAR;

describe("useCategorySidebar", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
  });

  it("desligado por padrão e acompanha o valor persistido", () => {
    const pref = useCategorySidebar(KEY);
    expect(pref.value).toBe(false);

    pref.value = true;
    expect($userdata.get(KEY)).toBe(true);
    expect(pref.value).toBe(true);

    $userdata.set(KEY, false);
    expect(pref.value).toBe(false);
  });

  it("só considera true o valor booleano verdadeiro", () => {
    $userdata.set(KEY, "sim");
    expect(useCategorySidebar(KEY).value).toBe(false);
  });
});
