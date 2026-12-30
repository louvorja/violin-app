import type { LiturgyMusicItem } from "@/types/Liturgy";
import $database from "@/helpers/Database";
import { listSongs as listCustomSongs, hasPlayback } from "@/helpers/CustomSongs";


/**
 * Carrega o catálogo de músicas do idioma e junta as músicas personalizadas
 * (ids virtuais negativos, começando em -2). Liturgia e programa usam a mesma
 * lista; cada um guarda o resultado no seu cache.
 */
export async function loadWorshipMusics(locale: string): Promise<LiturgyMusicItem[]> {
  try {
    const data = await $database.get<LiturgyMusicItem[] | { data: LiturgyMusicItem[] }>(
      `${locale}_musics`
    );
    const catalog = Array.isArray(data) ? data : data?.data || [];
    const customSongs = await listCustomSongs();
    const customItems: LiturgyMusicItem[] = customSongs.map((s, i) => ({
      id_music: -(i + 2),
      name: s.nome,
      custom_song_id: s.id,
      has_instrumental_music: hasPlayback(s),
    }));
    return [...catalog, ...customItems];
  } catch {
    return [];
  }
}
