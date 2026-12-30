import type { LiturgyBlock, LiturgyItem } from "@/types/Liturgy";
import { isWorshipBlock } from "@/types/WorshipBlock";


import { ref } from "vue";
import $alert from "@/helpers/Alert";

import { DEFAULT_COLOR } from "@/modules/liturgy/item";
import { useProgram } from "./useProgram";

/**
 * Edição do programa: os diálogos de item e de bloco, e as confirmações de
 * exclusão. O `Index` só abre e fecha; as regras ficam aqui.
 */
export function useProgramEditing(deps: {
  findItem: (itemId: string) => LiturgyItem | null;
  tm: (key: string) => string;
  alertKey: (key: string) => string;
}) {
  const { findItem, tm, alertKey } = deps;
  const {
    program,
    selectedItemId,
    blockOf,
    addBlock,
    updateBlock,
    removeBlock,
    addItem,
    updateItem,
    duplicateItem,
    removeItem,
  } = useProgram();
  const itemDialogOpen = ref(false);
  const editingItem = ref<LiturgyItem | null>(null);
  const editingBlockId = ref<string | null>(null);

  /** Bloco inicial do novo item: o do selecionado; sem seleção, fica solto. */
  function ensureBlock(): string | null {
    const selected = selectedItemId.value ? blockOf(selectedItemId.value) : null;
    return selected?.id ?? null;
  }

  function openNewItem(): void {
    editingItem.value = null;
    editingBlockId.value = ensureBlock();
    itemDialogOpen.value = true;
  }

  function openEditItem(itemId: string): void {
    const item = findItem(itemId);
    if (!item) return;
    editingItem.value = item;
    editingBlockId.value = blockOf(itemId)?.id ?? null;
    itemDialogOpen.value = true;
  }

  function onSaveItem({ item, blockId }: { item: LiturgyItem; blockId?: string | null }): void {
    if (editingItem.value) updateItem(item.id, item, blockId);
    else addItem(item, blockId ?? null);
  }

  function confirmRemoveItem(itemId: string | null): void {
    const item = itemId ? findItem(itemId) : null;
    if (!item) return;
    $alert.yesno(
      { title: alertKey("alerts.remove_item_title"), text: alertKey("alerts.remove_item") },
      (resp?: string) => {
        if (resp !== "yes") return;
        removeItem(item.id);
        itemDialogOpen.value = false;
      }
    );
  }

  function duplicateSelected(): void {
    if (selectedItemId.value) duplicateItem(selectedItemId.value);
  }

  const blockDialogOpen = ref(false);
  const editingBlock = ref<LiturgyBlock | null>(null);

  function openNewBlock(): void {
    editingBlock.value = null;
    blockDialogOpen.value = true;
  }

  function openEditBlock(blockId: string): void {
    editingBlock.value =
      (program.value.entries.find(
        (entry): entry is LiturgyBlock =>
          isWorshipBlock<LiturgyBlock>(entry) && entry.id === blockId
      ) as LiturgyBlock | undefined) ?? null;
    blockDialogOpen.value = !!editingBlock.value;
  }

  function onSaveBlock(draft: { label: string; time: string; cor?: string }): void {
    const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time) ? draft.time : "";
    const cor = draft.cor?.trim() || editingBlock.value?.cor || DEFAULT_COLOR;
    const patch: Partial<Pick<LiturgyBlock, "label" | "time" | "time_mode" | "cor">> = {
      label: draft.label,
      time: hhmm,
      time_mode: hhmm ? "manual" : "auto",
      cor,
    };
    if (editingBlock.value) updateBlock(editingBlock.value.id, patch);
    else addBlock(draft.label, { time: hhmm, time_mode: hhmm ? "manual" : "auto", cor });
    editingBlock.value = null;
    blockDialogOpen.value = false;
  }

  function confirmRemoveBlock(): void {
    const block = editingBlock.value;
    if (!block) return;
    const text = block.items.length ? "alerts.remove_block_items" : "alerts.remove_block";
    $alert.yesno(
      { title: alertKey("alerts.remove_block_title"), text: alertKey(text) },
      (resp?: string) => {
        if (resp !== "yes") return;
        removeBlock(block.id);
        editingBlock.value = null;
        blockDialogOpen.value = false;
      }
    );
  }

  return {
    itemDialogOpen,
    editingItem,
    editingBlockId,
    ensureBlock,
    openNewItem,
    openEditItem,
    onSaveItem,
    confirmRemoveItem,
    duplicateSelected,
    blockDialogOpen,
    editingBlock,
    openNewBlock,
    openEditBlock,
    onSaveBlock,
    confirmRemoveBlock,
  };
}
