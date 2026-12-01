import "@/bootstrap/compat";
import { getRendererProfile } from "@/bootstrap/rendererProfile";

const profile = getRendererProfile(window.location);
const PRIVATE_REFERENCES_KEY = "lj:private-references-migrated";

// Antes do boot, mas sem poder impedi-lo: com o IndexedDB indisponível o app
// abriria nunca mais, e o protocolo ainda serve os endereços antigos. A leitura
// percorre as tabelas com binário, então só roda de novo se os mapas mudarem.
async function migratePrivateReferencesOnce() {
  try {
    const mappings = await window.louvorjaApi.storage.privatePathMappings();
    const signature = JSON.stringify(mappings);
    if (!mappings?.length || localStorage.getItem(PRIVATE_REFERENCES_KEY) === signature) return;
    const { migratePrivateStorageReferences } = await import("@/helpers/PrivateStorageMigration");
    await migratePrivateStorageReferences(mappings);
    localStorage.setItem(PRIVATE_REFERENCES_KEY, signature);
  } catch (error) {
    console.warn("[main] Referências a arquivos pessoais não migradas:", error);
  }
}
// Antes do primeiro quadro: o iOS 26 tira a cor da barra de status do <body>.
if (profile === "shell") document.body.classList.add("lj-shell-body");
const bootstrap = (async () => {
  if (profile === "shell") {
    try {
      const { recoverPendingBackupRestore } = await import("@/helpers/DatabaseBackup");
      await recoverPendingBackupRestore();
    } catch (error) {
      console.warn("[main] Recuperação de backup pendente falhou:", error);
    }
  }
  if (profile === "shell" && window.louvorjaApi?.storage.privatePathMappings) {
    await migratePrivateReferencesOnce();
  }
  // Na nova abertura aplica código que já está pronto antes de ler/escrever dados.
  // Se ainda estiver baixando, abre o app; usePwaUpdates aplica quando for seguro.
  if (import.meta.env.PROD && import.meta.env.VITE_TARGET !== "desktop" && !window.louvorjaApi) {
    if (await window.__ljPwaRecovery?.ready) return;
    const initialController = navigator.serviceWorker?.controller;
    void import("@/helpers/PwaUpdates")
      .then(({ startPwaUpdates }) => startPwaUpdates(initialController))
      .catch((error) => {
        console.warn("[main] Não foi possível preparar a atualização:", error);
      });
  } else if (import.meta.env.DEV && import.meta.env.VITE_TARGET === "web" && !window.louvorjaApi) {
    // Só com "web" declarado (npm run dev): o Vite dos testes E2E segue sem worker e com `blob:`.
    navigator.serviceWorker
      ?.register(`${import.meta.env.BASE_URL}opfs-dev-sw.js`)
      .catch((error) =>
        console.warn("[main] Service Worker do OPFS não registrado no dev:", error)
      );
  }
  return profile === "shell"
    ? import("@/bootstrap/main-shell")
    : import("@/bootstrap/main-auxiliary");
})();

// Bibliotecas web: migra os Blobs antigos para o OPFS depois da primeira
// pintura e do Service Worker assumir. Roda uma vez; falhas ficam para o
// próximo boot.
if (profile === "shell" && !window.louvorjaApi) {
  void import("@/helpers/WebLibraryMigration")
    .then(({ scheduleWebLibraryMigration }) => scheduleWebLibraryMigration())
    .catch((error) => console.warn("[main] migração OPFS não agendada:", error));
}

void bootstrap.catch((error) => {
  window.dispatchEvent(new CustomEvent("lj:bootstrap-failed", { detail: error }));
  console.error(`[main] Falha ao carregar bootstrap "${profile}":`, error);
});
