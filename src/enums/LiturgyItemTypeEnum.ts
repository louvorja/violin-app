export enum LiturgyItemTypeEnum {
  ANOTACAO = "anotacao",
  ARQUIVO = "arquivo",
  BLOCO = "bloco",
  ITENS_AGENDADOS = "itens-agendados",
  MEDIA_LIBRARY = "biblioteca-midia",
  MUSICA = "musica",
  SITE = "site",
  VIDEO_ONLINE = "video-online",
  BG_PROJECTION = "projecao-de-fundo",
  BG_SOUND = "som-de-fundo",
  ANUNCIOS = "anuncios",
  OVERLAY = "overlay",
  BIBLIA = "biblia",
  /** Abre um módulo (temporizador, cronômetro, relógio…) já configurado. */
  UTILITY = "utilitario",
  /** Momento do culto com uma lista de fotos, vídeos e PDFs (anúncios, missionário…). */
  MOMENTO = "momento",
}

const LEGACY_MAP: Record<string, LiturgyItemTypeEnum> = {
  categoria: LiturgyItemTypeEnum.BLOCO,
  // Import do `.ja` do Delphi: mesmo tipo, grafia sem hífen.
  itensagendados: LiturgyItemTypeEnum.ITENS_AGENDADOS,
};

export namespace LiturgyItemTypeEnum {
  export function fromString(value: string): LiturgyItemTypeEnum | undefined {
    if (LEGACY_MAP[value]) return LEGACY_MAP[value];
    return Object.values(LiturgyItemTypeEnum).find((v) => v === value) as LiturgyItemTypeEnum;
  }
}
