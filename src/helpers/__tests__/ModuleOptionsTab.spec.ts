import { describe, expect, it } from "vitest";
import { optionsTabForModule } from "../ModuleOptionsTab";

describe("optionsTabForModule", () => {
  it("mapeia os módulos para sua seção de Opções", () => {
    expect(optionsTabForModule("bible")).toBe("bible");
    expect(optionsTabForModule("bible_search")).toBe("bible");
    expect(optionsTabForModule("musics")).toBe("slides");
    expect(optionsTabForModule("hymnal")).toBe("slides");
    expect(optionsTabForModule("online_videos")).toBe("videos");
    expect(optionsTabForModule("custom_online_videos")).toBe("videos");
    expect(optionsTabForModule("media_library")).toBe("player");
    expect(optionsTabForModule("timer")).toBe("utilities");
  });

  it("cai em general para módulos sem seção dedicada", () => {
    expect(optionsTabForModule("remote_control")).toBe("general");
    expect(optionsTabForModule("modulo_inexistente")).toBe("general");
  });
});
