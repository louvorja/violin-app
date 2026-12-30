<template>
  <LjDialog
    :model-value="modelValue"
    :title="isEditing ? t('dialog.edit_title') : t('dialog.add_title')"
    :icon="isEditing ? ICONS.ACTIONS.EDIT : ICONS.ACTIONS.ADD"
    size="md"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <!-- ─── Campos comuns a todos os tipos ─── -->
    <div v-if="form.tipo !== LiturgyItemTypeEnum.ITENS_AGENDADOS" class="lif-row">
      <LjField
        class="lif-field lif-field--grow"
        :label="t('inputs.item_name')"
        :error="formErrors?.item"
      >
        <LjInput
          :model-value="form.item"
          data-testid="item-name"
          :placeholder="t('inputs.item_name_placeholder')"
          @update:model-value="setFormField('item', $event)"
        />
      </LjField>
    </div>

    <!-- Campos extras do host (Modo apresentação: fill, subtítulo, momento/pasta). -->
    <slot name="program-fields" :form="form" />

    <div class="lif-row">
      <LjField
        class="lif-field lif-field--type"
        :label="t('inputs.type')"
        :error="formErrors?.tipo"
      >
        <LjSelect
          :model-value="form.tipo"
          :items="typeOptions"
          @update:model-value="
            setFormField('tipo', $event);
            onTypeChange();
          "
        />
      </LjField>

      <LjField class="lif-field lif-field--color" :label="t('inputs.color')">
        <LiturgyColorInput
          :model-value="form.cor"
          :colors="colors"
          :label="t('inputs.color')"
          @update:model-value="setFormField('cor', $event)"
        />
      </LjField>
    </div>
    <div class="lif-row">
      <LjField class="lif-field lif-field--time" :label="t('inputs.time')">
        <!-- Um <input disabled> não dispara eventos de ponteiro, então o gatilho
             do tooltip é o invólucro, não o campo. -->
        <LjTooltip v-if="form.blocoId" :text="t('inputs.time_managed_by_bloco')">
          <span class="lif-tip-anchor">
            <LjInput :model-value="form.time" type="time" disabled />
          </span>
        </LjTooltip>
        <LjInput
          v-else
          :model-value="form.time"
          type="time"
          @update:model-value="setFormField('time', $event)"
        />
      </LjField>

      <LjField class="lif-field lif-field--duration" :label="t('inputs.duration_min')">
        <LjInput
          :model-value="form.duration"
          type="number"
          min="0"
          @update:model-value="setFormField('duration', Math.max(0, Number($event) || 0))"
        />
      </LjField>
    </div>

    <div v-if="blocoItems && blocoItems.length > 0" class="lif-row">
      <LjField class="lif-field lif-field--grow" :label="t('inputs.bloco_select')">
        <LjSelect
          :model-value="form.blocoId || ''"
          :items="blocoOptions"
          @update:model-value="setFormField('blocoId', $event)"
        />
      </LjField>
    </div>

    <!-- ─── Painel ANOTAÇÃO ─── -->
    <section v-if="form.tipo === LiturgyItemTypeEnum.ANOTACAO" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.anotacao") }}</h3>
      <LjField layout="column" :label="t('inputs.annotation')">
        <LjTextarea
          :model-value="form.subitem"
          :rows="4"
          :placeholder="t('inputs.annotation_placeholder')"
          @update:model-value="setFormField('subitem', $event)"
        />
      </LjField>
    </section>

    <!-- ─── Painel SITE ─── -->
    <section v-if="form.tipo === LiturgyItemTypeEnum.SITE" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.site") }}</h3>
      <LjField layout="column" :label="t('inputs.url')">
        <div class="lif-inline lif-inline--half">
          <LjInput
            :model-value="form.url"
            placeholder="https://"
            @update:model-value="setFormField('url', $event)"
            @blur="setFormField('url', Liturgy.validateUrl(form.url))"
          />
          <LjButton
            variant="ghost"
            icon-only
            :icon="ICONS.UI.OPEN_IN_NEW"
            :title="t('actions.open')"
            :aria-label="t('actions.open')"
            @click="openSite"
          />
        </div>
      </LjField>
    </section>

    <!-- ─── Painel ARQUIVO ─── -->
    <section v-if="form.tipo === LiturgyItemTypeEnum.ARQUIVO" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.arquivo") }}</h3>
      <LjField layout="column" :label="t('inputs.file_path')" :error="formErrors?.dir">
        <div class="lif-inline lif-inline--half">
          <LjInput
            :model-value="form.dir"
            :disabled="fileImporting"
            :placeholder="t('inputs.file_path_placeholder')"
            @update:model-value="setFormField('dir', $event)"
          />
          <LjButton
            variant="ghost"
            icon-only
            :icon="ICONS.UI.FILE"
            :title="t('actions.choose_file')"
            :aria-label="t('actions.choose_file')"
            :loading="fileImporting"
            @click="chooseFile"
          />
        </div>
      </LjField>
    </section>

    <!-- ─── Painel BÍBLIA ─── -->
    <section v-if="form.tipo === LiturgyItemTypeEnum.BIBLIA" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.biblia") }}</h3>
      <LjField layout="column" :label="t('inputs.bible_version')">
        <LjSelect
          :model-value="bibleVersionId"
          :items="bibleVersionOptions"
          :placeholder="t('inputs.bible_version_pick')"
          @update:model-value="onBibleVersionChange"
        />
      </LjField>
      <LjField layout="column" :label="t('inputs.bible_verse')" :error="formErrors?.bible">
        <div class="lif-inline">
          <span class="lif-bible-ref" :title="form.bible?.reference || undefined">
            {{ form.bible?.reference || t("inputs.bible_none") }}
          </span>
          <LjButton :icon="ICONS.ACTIONS.SEARCH" @click="biblePickerOpen = true">
            {{ form.bible ? t("inputs.bible_change") : t("inputs.bible_pick") }}
          </LjButton>
          <LjButton
            v-if="form.bible"
            variant="ghost"
            icon-only
            :icon="ICONS.ACTIONS.CLOSE"
            :title="t('inputs.bible_remove')"
            :aria-label="t('inputs.bible_remove')"
            @click="clearBibleSelection"
          />
        </div>
        <p v-if="form.bible" class="lif-hint lif-bible-text">{{ form.bible.text }}</p>
      </LjField>
      <BibleSpotlight
        v-model="biblePickerOpen"
        :version-id="bibleVersionId"
        :project-locally="false"
        @select="onBibleSelected"
      />
    </section>

    <!-- ─── Painel MÚSICA ─── -->
    <section v-if="form.tipo === LiturgyItemTypeEnum.MUSICA" class="lif-panel">
      <LjCheckbox
        :model-value="form.escolha"
        :label="t('inputs.music_choose_later')"
        @update:model-value="setMusicChoice($event)"
      />

      <LjField v-if="!form.escolha" class="lif-field lif-spaced" :label="t('inputs.music_select')">
        <LjCombobox
          :model-value="selectedMusic"
          :items="musicOptions"
          :filter="musicMatches"
          :placeholder="t('inputs.music_placeholder')"
          @update:model-value="onMusicSelected($event as MusicOption)"
        />
      </LjField>

      <LjField
        v-if="!form.escolha && musicSelected"
        class="lif-field lif-spaced"
        :label="t('inputs.music_version_label')"
      >
        <LjSelect
          class="lif-fill"
          :model-value="form.subtipo"
          :items="availableVersions"
          @update:model-value="onVersionChange(String($event))"
        />
      </LjField>
    </section>

    <!-- ─── Painel ITENS AGENDADOS ─── -->
    <section v-if="form.tipo === 'itens-agendados'" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.itens-agendados") }}</h3>
      <LjField
        layout="column"
        :label="t('inputs.scheduled_category')"
        :error="formErrors?.ref_id || formErrors?.id"
      >
        <div class="lif-inline lif-inline--half">
          <LjSelect
            :model-value="String(form.ref_id || form.id || '')"
            :items="scheduledOptions"
            :placeholder="t('inputs.scheduled_pick')"
            @update:model-value="
              setFormField('ref_id', $event);
              onScheduledCategoryChange();
            "
          />
          <LjButton
            variant="ghost"
            icon-only
            :icon="ICONS.UI.OPTIONS_OUTLINE"
            :title="t('actions.scheduled_manage')"
            :aria-label="t('actions.scheduled_manage')"
            @click="openSchedulesDialog"
          />
        </div>
      </LjField>
      <p v-if="scheduledCategories?.length === 0" class="lif-hint">
        {{ t("inputs.scheduled_empty") }}
      </p>
    </section>

    <!-- ─── Painel VÍDEO ON-LINE ─── -->
    <section v-if="form.tipo === 'video-online'" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.video-online") }}</h3>

      <LjField layout="column" class="lif-spaced">
        <div class="lif-pick-row">
          <LjButton variant="primary" :icon="ICONS.ACTIONS.SEARCH" @click="videoSearchOpen = true">
            {{ t("inputs.video_search_btn") }}
          </LjButton>
          <!--
            O X vem de `removable` (é o primitivo do design system, com
            aria-label de fábrica). Clicar limpa a escolha e devolve o campo
            de URL direta ao operador.
          -->
          <LjChip
            v-if="form.url"
            class="lif-selected"
            :icon="ICONS.MEDIA.YOUTUBE"
            removable
            @remove="clearVideoSelection"
          >
            <span class="lif-selected__name">{{ selectedVideoName }}</span>
          </LjChip>
        </div>
      </LjField>
      <p v-if="!videosList?.length" class="lif-hint lif-spaced">
        {{ t("video_search.empty") }}
      </p>
      <LiturgyVideoSearch
        v-model="videoSearchOpen"
        :videos-list="videosList"
        :selected-url="form.url"
        @pick="onVideoSearchPicked"
      />
      <div class="lif-or">
        <LjDivider />
        <span>{{ t("inputs.or") }}</span>
        <LjDivider />
      </div>

      <!--
        Em vez de procurar no catálogo: cola o link. Não há botão "Usar" aqui
        de propósito — o link é resolvido no SALVAR (título, download em cache
        e gravação em Meus Vídeos), que é o que torna o campo um campo como os
        outros. Antes a resolução morava num botão à parte, e quem clicasse em
        Salvar sem passar por ele gravava o item sem URL nenhuma.
      -->
      <LjField layout="column" :label="t('inputs.video_url_or_select')" :error="formErrors?.url">
        <!--
          Campo sozinho na linha: ele ocupa a largura toda. Nas outras linhas
          (`--half`) a metade da esquerda é do campo e a da direita é do botão
          — aqui não há botão, sobraria um buraco.
        -->
        <div class="lif-inline lif-inline--solo">
          <LjInput
            v-model="videoUrl"
            :placeholder="t('inputs.video_url_placeholder')"
            :disabled="videoUrlBusy || !!form.url"
          />
        </div>
      </LjField>
      <LjCheckbox
        class="lif-spaced"
        :model-value="saveToMyVideos"
        :label="t('inputs.video_save_mine')"
        @update:model-value="setSaveToMyVideos($event)"
      />
    </section>

    <!-- ─── Painel BIBLIOTECA DE MÍDIA ─── -->
    <section v-if="form.tipo === LiturgyItemTypeEnum.MEDIA_LIBRARY" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.biblioteca-midia") }}</h3>
      <LjField layout="column" :label="t('inputs.library_select')">
        <div class="lif-pick-row">
          <LjButton variant="primary" :icon="ICONS.ACTIONS.SEARCH" @click="openMediaLibrarySearch">
            {{ t("inputs.library_search_btn") }}
          </LjButton>
          <LjChip
            v-if="form.ref_id"
            class="lif-selected"
            :icon="mediaIconFor(form.subtipo)"
            removable
            @remove="clearLibrarySelection"
          >
            <span class="lif-selected__name">{{ form.subitem || form.item }}</span>
          </LjChip>
        </div>
      </LjField>
      <LiturgyLibrarySearch
        v-model="librarySearchOpen"
        :title="t('library_search.title_media')"
        :icon="ICONS.MEDIA.LIBRARY"
        :items="libraryItems"
        :categories="libraryCategories"
        :selected-id="form.ref_id"
        @pick="onLibraryPicked"
      />
    </section>

    <!-- ─── Painel PROJEÇÃO DE FUNDO ─── -->
    <section v-if="form.tipo === LiturgyItemTypeEnum.BG_PROJECTION" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.projecao-de-fundo") }}</h3>
      <LjField layout="column" :label="t('inputs.projection_select')">
        <div class="lif-pick-row">
          <LjButton variant="primary" :icon="ICONS.ACTIONS.SEARCH" @click="openProjectionSearch">
            {{ t("inputs.projection_search_btn") }}
          </LjButton>
          <LjChip
            v-if="form.ref_id"
            class="lif-selected"
            :icon="ICONS.MODULES.BACKGROUND_PROJECTION"
            removable
            @remove="clearLibrarySelection"
          >
            <span class="lif-selected__name">{{ form.subitem || form.item }}</span>
          </LjChip>
        </div>
      </LjField>
      <LiturgyLibrarySearch
        v-model="projectionSearchOpen"
        :title="t('library_search.title_projection')"
        :icon="ICONS.MODULES.BACKGROUND_PROJECTION"
        :items="projectionItems"
        :categories="projectionCategories"
        :selected-id="form.ref_id"
        @pick="onProjectionPicked"
      />
    </section>

    <!-- ─── Painel SOM DE FUNDO ─── -->
    <section v-if="form.tipo === LiturgyItemTypeEnum.BG_SOUND" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.som-de-fundo") }}</h3>
      <LjField layout="column" :label="t('inputs.sound_select')">
        <div class="lif-pick-row">
          <LjButton variant="primary" :icon="ICONS.ACTIONS.SEARCH" @click="openBgSoundSearch">
            {{ t("inputs.sound_search_btn") }}
          </LjButton>
          <LjChip
            v-if="form.ref_id"
            class="lif-selected"
            :icon="ICONS.MUSIC.PLAYBACK"
            removable
            @remove="clearLibrarySelection"
          >
            <span class="lif-selected__name">{{ form.subitem || form.item }}</span>
          </LjChip>
        </div>
      </LjField>
      <LiturgyLibrarySearch
        v-model="bgSoundSearchOpen"
        :title="t('library_search.title_sound')"
        :icon="ICONS.MUSIC.PLAYBACK"
        :items="bgSoundItems"
        :categories="bgSoundCategories"
        :selected-id="form.ref_id"
        @pick="onBgSoundPicked"
      />
    </section>

    <!-- ─── Painel ANÚNCIOS ─── -->
    <section v-if="form.tipo === LiturgyItemTypeEnum.ANUNCIOS" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.anuncios") }}</h3>
      <p class="lif-label">{{ t("anuncios.select_label") }}</p>
      <div class="lif-checklist">
        <LjCheckbox
          :model-value="allAnnouncementsSelected"
          @update:model-value="toggleAllAnnouncements($event)"
        >
          <strong>{{ t("anuncios.all") }}</strong>
        </LjCheckbox>
        <LjCheckbox
          v-for="a in announcementItems"
          :key="a.id"
          :model-value="hasAnnouncement(a.id)"
          :label="a.nome"
          @update:model-value="toggleAnnouncement(a.id, $event)"
        />
      </div>
    </section>

    <!-- ─── Painel OVERLAY ─── -->
    <section v-if="form.tipo === LiturgyItemTypeEnum.OVERLAY" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.overlay") }}</h3>
      <LjField layout="column" :label="t('overlay.select_slot')">
        <LjSelect
          :model-value="form.overlay_id ?? ''"
          :items="overlayOptions"
          @update:model-value="onOverlaySlotChange(String($event))"
        />
      </LjField>
      <LjField layout="column" :label="t('overlay.action')" group>
        <div class="lif-inline">
          <LjButton
            :variant="form.overlay_action !== 'deactivate' ? 'primary' : 'ghost'"
            :icon="ICONS.UI.EYE"
            @click="setFormField('overlay_action', 'activate')"
          >
            {{ t("overlay.activate") }}
          </LjButton>
          <LjButton
            :variant="form.overlay_action === 'deactivate' ? 'danger' : 'ghost'"
            :icon="ICONS.UI.EYE_OFF"
            @click="setFormField('overlay_action', 'deactivate')"
          >
            {{ t("overlay.deactivate") }}
          </LjButton>
        </div>
      </LjField>
    </section>

    <!-- ─── Painel UTILITÁRIO ─── -->
    <section v-if="form.tipo === LiturgyItemTypeEnum.UTILITY" class="lif-panel">
      <h3 class="lif-panel__title">{{ t("types.utilitario") }}</h3>
      <p class="lif-hint">{{ t("utility.hint") }}</p>
      <LjField layout="column" :label="t('utility.module')" :error="formErrors?.util_module">
        <LjSelect
          :model-value="form.util_module ?? ''"
          :items="utilityOptions"
          data-testid="utility-module"
          @update:model-value="onUtilityModuleChange(String($event))"
        />
      </LjField>

      <!--
        Os campos vêm da lista de cada módulo (utility.ts), em grupos. Duas
        colunas fixas: rótulo à esquerda, controle à direita — caixinhas e
        áudios entram na coluna dos controles, alinhados com o resto.
      -->
      <template v-for="group in utilityGroups" :key="group">
        <h4 class="lif-util-group">{{ t(`utility.group_${group}`) }}</h4>
        <div class="lif-util-grid">
          <template v-for="field in utilityFieldsOf(group)" :key="field.key">
            <span class="lif-util-label" :class="{ 'lif-util-label--top': field.type === 'names' }">
              <template
                v-if="
                  field.type !== 'checkbox' && field.type !== 'sound' && field.type !== 'extras'
                "
              >
                {{ t(`utility.${field.label}`) }}
              </template>
            </span>
            <div class="lif-util-control" :class="`lif-util-control--${field.type}`">
              <LjSelect
                v-if="field.type === 'select'"
                :model-value="String(utilityConfig[field.key] ?? field.default)"
                :items="
                  (field.options ?? []).map((o) => ({
                    value: o.value,
                    label: t(`utility.${o.label}`),
                  }))
                "
                :aria-label="t(`utility.${field.label}`)"
                :data-testid="`utility-${field.key}`"
                @update:model-value="setUtilityConfig(field.key, $event)"
              />
              <LjInput
                v-else-if="field.type === 'time'"
                :model-value="String(utilityConfig[field.key] ?? '')"
                type="time"
                :aria-label="t(`utility.${field.label}`)"
                :data-testid="`utility-${field.key}`"
                @update:model-value="setUtilityConfig(field.key, $event)"
              />
              <LjInput
                v-else-if="field.type === 'number'"
                :model-value="String(utilityConfig[field.key] ?? '')"
                type="number"
                :min="field.min"
                :max="field.max"
                :aria-label="t(`utility.${field.label}`)"
                :data-testid="`utility-${field.key}`"
                @update:model-value="
                  setUtilityConfig(field.key, $event === '' ? '' : Number($event))
                "
              />
              <LjCheckbox
                v-else-if="field.type === 'checkbox'"
                :model-value="utilityConfig[field.key] !== false"
                :label="t(`utility.${field.label}`)"
                :data-testid="`utility-${field.key}`"
                @update:model-value="setUtilityConfig(field.key, $event === true)"
              />
              <div v-else-if="field.type === 'names'" class="lif-util-names">
                <LjTextarea
                  :model-value="utilityNamesText"
                  :rows="5"
                  :placeholder="t('utility.names_placeholder')"
                  :aria-label="t(`utility.${field.label}`)"
                  :data-testid="`utility-${field.key}`"
                  @update:model-value="setUtilityConfig(field.key, String($event).split(/\r?\n/))"
                />
                <div class="lif-util-names__actions">
                  <input
                    ref="utilityNamesFile"
                    type="file"
                    accept=".txt,text/plain"
                    class="lif-util-names__file"
                    @change="importUtilityNames"
                  />
                  <LjButton
                    size="sm"
                    :icon="ICONS.ACTIONS.IMPORT"
                    data-testid="utility-names-import"
                    @click="utilityNamesFile?.click()"
                  >
                    {{ t("utility.names_import") }}
                  </LjButton>
                  <span class="lif-util-names__count">
                    {{ utilityNamesCount }} {{ t("utility.summary_names") }}
                  </span>
                </div>
              </div>
              <!-- Arquivo da biblioteca para o "Ao terminar". -->
              <div
                v-else-if="field.type === 'library'"
                class="lif-util-sound"
                :data-testid="`utility-${field.key}`"
              >
                <span
                  class="lif-util-sound__name"
                  :class="{ 'is-default': !utilitySound(field.key) }"
                >
                  {{ utilitySound(field.key)?.name || t("utility.end_file_none") }}
                </span>
                <LjButton
                  size="sm"
                  :icon="ICONS.MEDIA.LIBRARY"
                  :data-testid="`utility-${field.key}-pick`"
                  @click="
                    openUtilitySoundPicker(field.key, field.accept?.(utilityConfig) ?? 'audio')
                  "
                >
                  {{ t("utility.sound_pick") }}
                </LjButton>
              </div>
              <!-- Avisos extras do item: faltando X, toca um áudio da biblioteca. -->
              <div
                v-else-if="field.type === 'extras'"
                class="lif-util-extras"
                :data-testid="`utility-${field.key}`"
              >
                <div
                  v-for="(cue, index) in utilityExtras"
                  :key="cue.id"
                  class="lif-util-extra"
                  :data-testid="`utility-extra-${index}`"
                >
                  <span class="lif-util-extra__when">{{ t("utility.extras_when") }}</span>
                  <span class="lif-util-extra__time">
                    <LjInput
                      :model-value="utilityExtraText[cue.id] ?? formatUtilityCueTime(cue.seconds)"
                      :aria-label="t('utility.extras_when')"
                      :data-testid="`utility-extra-${index}-time`"
                      @update:model-value="utilityExtraText[cue.id] = String($event)"
                      @blur="commitUtilityExtraTime(cue.id)"
                      @keydown.enter.prevent="commitUtilityExtraTime(cue.id)"
                    />
                  </span>
                  <span class="lif-util-sound__name" :class="{ 'is-default': !cue.libraryId }">
                    {{ cue.name || t("utility.extras_no_audio") }}
                  </span>
                  <LjButton
                    size="sm"
                    :icon="ICONS.MEDIA.LIBRARY"
                    :data-testid="`utility-extra-${index}-pick`"
                    @click="openUtilitySoundPicker(`extra:${cue.id}`)"
                  >
                    {{ t("utility.sound_pick") }}
                  </LjButton>
                  <LjButton
                    size="sm"
                    variant="ghost"
                    icon-only
                    :icon="ICONS.ACTIONS.DELETE"
                    :aria-label="t('utility.extras_remove')"
                    :title="t('utility.extras_remove')"
                    :data-testid="`utility-extra-${index}-remove`"
                    @click="removeUtilityExtra(cue.id)"
                  />
                </div>
                <LjButton
                  size="sm"
                  variant="ghost"
                  :icon="ICONS.ACTIONS.ADD"
                  data-testid="utility-extra-add"
                  @click="addUtilityExtra"
                >
                  {{ t("utility.extras_add") }}
                </LjButton>
              </div>
              <!-- Áudio do aviso logo acima: o que vem com o programa ou um da biblioteca. -->
              <div
                v-else-if="field.type === 'sound'"
                class="lif-util-sound"
                :data-testid="`utility-${field.key}`"
              >
                <span
                  class="lif-util-sound__name"
                  :class="{ 'is-default': !utilitySound(field.key) }"
                >
                  {{ utilitySound(field.key)?.name || t("utility.sound_default") }}
                </span>
                <LjButton
                  size="sm"
                  :icon="ICONS.MEDIA.LIBRARY"
                  :data-testid="`utility-${field.key}-pick`"
                  @click="openUtilitySoundPicker(field.key)"
                >
                  {{ t("utility.sound_pick") }}
                </LjButton>
                <LjButton
                  v-if="utilitySound(field.key)"
                  size="sm"
                  variant="ghost"
                  :icon="ICONS.ACTIONS.RESTORE"
                  :data-testid="`utility-${field.key}-default`"
                  @click="setUtilityConfig(field.key, null)"
                >
                  {{ t("utility.sound_use_default") }}
                </LjButton>
              </div>
            </div>
          </template>
        </div>
      </template>

      <template v-if="utilitySpec(form.util_module)?.canAutoStart">
        <h4 class="lif-util-group">{{ t("utility.group_on_click") }}</h4>
        <div class="lif-util-grid">
          <span class="lif-util-label" />
          <LjCheckbox
            :model-value="!!form.util_autostart"
            :label="t('utility.auto_start')"
            data-testid="utility-autostart"
            @update:model-value="setFormField('util_autostart', $event)"
          />
        </div>
      </template>
      <LiturgyLibrarySearch
        v-model="utilitySoundPickerOpen"
        :title="
          utilityPickerKind === 'visual'
            ? t('utility.visual_pick_title')
            : t('utility.sound_pick_title')
        "
        :icon="ICONS.MEDIA.LIBRARY"
        :items="utilitySoundItems"
        :categories="utilitySoundCategories"
        :selected-id="utilityPickedId"
        default-view="list"
        @pick="onUtilitySoundPicked"
      />
    </section>

    <!-- ─── Vincular sobreposição quando há algo disponível ou um vínculo a remover ─── -->
    <section
      v-if="canShowOverlayLink && (overlaySlots.length > 0 || !!form.linked_overlay_id)"
      class="lif-panel"
    >
      <LjCheckbox
        :model-value="!!form.linked_overlay_id"
        :label="t('overlay.link_overlay')"
        @update:model-value="onLinkOverlayToggle($event)"
      />
      <p v-if="overlaySlots.length === 0" class="lif-hint">
        {{ t("overlay.no_slots") }}
      </p>
      <div v-if="form.linked_overlay_id && overlaySlots.length > 0" class="lif-spaced">
        <LjSelect
          :model-value="form.linked_overlay_id"
          :items="overlayOptions"
          :aria-label="t('overlay.select_slot')"
          @update:model-value="setFormField('linked_overlay_id', $event)"
        />
      </div>
    </section>

    <template #footer>
      <LjButton
        v-if="isEditing"
        size="sm"
        variant="danger"
        :icon="ICONS.ACTIONS.DELETE"
        @click="confirmRemove(editIndex, true)"
      >
        {{ t("actions.delete") }}
      </LjButton>
      <span class="lj-u-spacer" />
      <LjButton size="sm" variant="ghost" @click="$emit('update:modelValue', false)">
        {{ t("actions.cancel") }}
      </LjButton>
      <LjButton
        size="sm"
        variant="primary"
        data-testid="item-save"
        :disabled="fileImporting || videoUrlBusy"
        :loading="videoUrlBusy"
        :icon="isEditing ? ICONS.ACTIONS.SAVE : ICONS.ACTIONS.ADD"
        @click="salvarItem"
      >
        {{ isEditing ? t("actions.save") : t("actions.add") }}
      </LjButton>
    </template>
  </LjDialog>
</template>

<script setup lang="ts">
import type { BibleBook, BibleSearchResult, BibleVersion } from "@/types/Bible";
import type { LiturgyItem, LiturgyMusicItem, ScheduledCategory } from "@/types/Liturgy";
import { useLiturgyI18n } from "../i18n";
import {
  ref,
  reactive,
  watch,
  computed,
  nextTick,
  onBeforeUnmount,
  defineAsyncComponent,
} from "vue";
import {
  LjButton,
  LjCheckbox,
  LjChip,
  LjCombobox,
  LjDialog,
  LjDivider,
  LjField,
  LjInput,
  LjSelect,
  LjTextarea,
  LjTooltip,
} from "@/components/ui";
import { ICONS } from "@/config/Icons";
import LiturgyColorInput from "@components/liturgy/LiturgyColorInput.vue";
import Liturgy, { musicDurationMinutes } from "@/helpers/Liturgy";
import DateTime from "@/helpers/DateTime";
import Path from "@/helpers/Path";
import LiturgyVideoSearch, { type VideoSearchItem } from "./LiturgyVideoSearch.vue";
import LiturgyLibrarySearch, {
  type LibrarySearchCategory,
  type LibrarySearchItem,
} from "./LiturgyLibrarySearch.vue";
import $idb from "@/helpers/IndexedDB";
import Database from "@/helpers/Database";
import { DB_TABLE } from "@/constants/DbTables";
import { bibleRefOf, type BibleChapter } from "@/helpers/BibleText";

import type { OverlaySlot } from "@/types/Overlay";
import { LiturgyItemTypeEnum } from "@/enums/LiturgyItemTypeEnum";
import { canLinkOverlay } from "../overlayLink";
import { ensureLiturgicalAudios } from "@/helpers/LiturgicalAudios";
import {
  UTILITY_GROUPS,
  UTILITY_MODULES,
  defaultUtilityConfig,
  utilitySpec,
  visibleUtilityFields,
} from "../utility";
import type { ModuleLaunchConfig } from "@/helpers/ModuleLaunch";
import Platform from "@/helpers/Platform";
import $userdata from "@/helpers/UserData";
import $appdata from "@/helpers/AppData";
import { KEYS } from "@/constants/UserDataKeys";
import { buildMusicOptions, musicMatches, type MusicOption } from "../musicOptions";
import $snackbar from "@/helpers/Snackbar";
import { downloadAvailable, fetchYoutubeTitle, videoIdFromUrl } from "@/helpers/OnlineVideo";
import { useOnlineVideoDownloads } from "@/composables/useOnlineVideoDownloads";
import { i18nAtual } from "@/i18n";
import { useMusicCatalog } from "@/composables/useMusicCatalog";
import { useI18n } from "vue-i18n";

const props = withDefaults(
  defineProps<{
    modelValue?: boolean;
    editIndex?: number;
    form: LiturgyItem;
    formErrors?: Record<string, string>;
    /** O nome atual foi preenchido pelo formulário ao trocar o tipo. */
    isAutoItemTitle?: (value?: string | null) => boolean;
    fileImporting?: boolean;
    colors?: string[];
    musicsList?: LiturgyMusicItem[];
    scheduledCategories?: ScheduledCategory[];
    blocoItems?: Array<{ id: string; label: string; time?: string }>;
    videosList?: VideoSearchItem[];
    /** Tipos adicionais do host (ex.: momento/pasta do Modo apresentação). */
    extraTypeOptions?: Array<{ value: string; label: string }>;
    overlaySlots?: OverlaySlot[];
    setFormField: (key: string, value: unknown) => void;
    onTypeChange: () => void;
    onMusicChange: () => void;
    onScheduledCategoryChange: () => void;
    setMusicChoice: (choice: string | boolean) => void;
    saveItem: () => void;
    confirmRemove: (index: number, closeDialog?: boolean) => void;
    openSite: () => void;
    chooseFile: () => Promise<void>;
    openSchedulesDialog: () => void;
    /** Recarrega a lista depois de salvar em Meus Vídeos Online. */
    reloadVideos?: () => Promise<void>;
  }>(),
  {
    modelValue: false,
    editIndex: -1,
    colors: () => [],
    musicsList: () => [],
    scheduledCategories: () => [],
    blocoItems: () => [],
    videosList: () => [],
    extraTypeOptions: () => [],
    overlaySlots: () => [],
    isAutoItemTitle: () => false,
    reloadVideos: async () => {},
  }
);

defineEmits<{ "update:modelValue": [value: boolean] }>();

const { t, locale } = useLiturgyI18n();

const BibleSpotlight = defineAsyncComponent(() => import("@/components/BibleSpotlight.vue"));

const isEditing = computed(() => props.editIndex >= 0);

/* ─── Bíblia ─── */

const biblePickerOpen = ref(false);
const bibleVersions = ref<BibleVersion[]>([]);
const bibleBooks = ref<BibleBook[]>([]);
const bibleVersionId = ref<number | null>(null);
/** Versão salva no trecho que não está baixada: aparece no select em vez de sumir. */
const bibleVersionMissing = ref<{ id: number; label: string } | null>(null);
/** Descarta a resposta de uma troca de versão que o operador já desfez. */
let bibleVersionToken = 0;

/** A sigla e o nome da versão, já validados como texto vindo do banco. */
function versionParts(version: BibleVersion | null | undefined): {
  abbreviation: string;
  name: string;
} {
  return {
    abbreviation: typeof version?.abbreviation === "string" ? version.abbreviation.trim() : "",
    name: typeof version?.name === "string" ? version.name.trim() : "",
  };
}

const bibleVersionOptions = computed(() => {
  const list = bibleVersions.value.map((v) => {
    const { abbreviation, name } = versionParts(v);
    return {
      value: v.id_bible_version,
      // A mesma forma do módulo Bíblia: "NVI - Nova Versão Internacional".
      label: abbreviation && name ? `${abbreviation} - ${name}` : abbreviation || name,
    };
  });
  const missing = bibleVersionMissing.value;
  return missing ? [{ value: missing.id, label: missing.label }, ...list] : list;
});

/** Idioma das tabelas bíblicas; sem i18n montado (testes), cai no português. */
function bibleLanguage(): string {
  const current = locale?.value;
  return typeof current === "string" && current !== "" ? current : "pt";
}

async function loadBibleData(): Promise<void> {
  const lang = bibleLanguage();
  const [versions, books] = await Promise.all([
    Database.get<BibleVersion[]>(`${lang}_bible_version`).catch(() => null),
    Database.get<BibleBook[]>(`${lang}_bible_book`).catch(() => null),
  ]);
  bibleVersions.value = (Array.isArray(versions) ? versions : []).filter(
    (v) =>
      Number.isSafeInteger(v?.id_bible_version) &&
      v.id_bible_version > 0 &&
      typeof v.abbreviation === "string"
  );
  bibleBooks.value = (Array.isArray(books) ? books : []).filter(
    (b) =>
      Number.isSafeInteger(b?.id_bible_book) && b.id_bible_book > 0 && typeof b.name === "string"
  );
  // A preferência do módulo Bíblia é só um palpite; sem AppData (testes de
  // componente isolados) a primeira versão da lista serve.
  let storedVersion = 0;
  try {
    storedVersion = Number($appdata.get(KEYS.MODULES.BIBLE.DATA.ID_BIBLE_VERSION, 0));
  } catch {
    storedVersion = 0;
  }
  const passageVersion = Number(props.form.bible?.version_id) || 0;
  const preferred = passageVersion || storedVersion;
  const match = bibleVersions.value.find((v) => v.id_bible_version === preferred);
  if (passageVersion > 0 && !match) {
    // O trecho salvo aponta para uma versão que este computador não tem: o
    // select precisa mostrá-la, mesmo sem poder reconstruir o texto.
    bibleVersionMissing.value = { id: passageVersion, label: t("inputs.bible_version_missing") };
    bibleVersionId.value = passageVersion;
  } else {
    bibleVersionMissing.value = null;
    bibleVersionId.value =
      match?.id_bible_version ?? bibleVersions.value[0]?.id_bible_version ?? null;
  }
}

watch(
  () => props.modelValue,
  (open) => {
    // Fechar/reabrir cancela uma troca de versão que ainda esteja no banco.
    bibleVersionToken++;
    if (open && props.form.tipo === LiturgyItemTypeEnum.BIBLIA) void loadBibleData();
  }
);
watch(
  () => props.form.tipo,
  (tipo) => {
    // A resposta de uma troca antiga não pode cair no item do novo tipo.
    bibleVersionToken++;
    if (props.modelValue && tipo === LiturgyItemTypeEnum.BIBLIA) void loadBibleData();
  }
);
watch(
  () => props.form.bible?.version_id,
  (id) => {
    if (id) bibleVersionId.value = id;
  }
);
watch(
  () => bibleLanguage(),
  () => {
    bibleVersionToken++;
    if (props.modelValue && props.form.tipo === LiturgyItemTypeEnum.BIBLIA) {
      void loadBibleData();
    }
  }
);

/** O título acompanha a referência enquanto o operador não escrever o seu. */
function syncBibleTitle(previous: string | undefined, reference: string): void {
  const title = String(props.form.item || "").trim();
  if (!title || props.isAutoItemTitle?.(title) || title === previous) {
    props.setFormField("item", reference);
  }
}

/** A sigla que o módulo usa na referência; vazia deixa o texto sem parênteses. */
function bibleVersionLabel(versionId: number): string {
  const version = bibleVersions.value.find((v) => v.id_bible_version === versionId);
  const { abbreviation, name } = versionParts(version);
  return abbreviation || name;
}

function referenceWithVersion(reference: string, versionId: number): string {
  const label = bibleVersionLabel(versionId);
  return label ? `${reference} (${label})` : reference;
}

function onBibleSelected(result: BibleSearchResult): void {
  bibleVersionToken++;
  const previous = props.form.bible?.reference;
  const reference = referenceWithVersion(result.reference, result.id_bible_version);
  const passage = {
    reference,
    text: result.text,
    book_id: result.id_bible_book,
    chapter: result.chapter,
    verses: [result.verse],
    version_id: result.id_bible_version,
  };
  props.setFormField("bible", passage);
  props.setFormField("subitem", reference);
  syncBibleTitle(previous, reference);
  if (!Number(props.form.duration)) props.setFormField("duration", 1);
  bibleVersionId.value = result.id_bible_version;
  bibleVersionMissing.value = bibleVersions.value.some(
    (v) => v.id_bible_version === result.id_bible_version
  )
    ? null
    : { id: result.id_bible_version, label: t("inputs.bible_version_missing") };
  biblePickerOpen.value = false;
}

function clearBibleSelection(): void {
  bibleVersionToken++;
  const previous = props.form.bible?.reference;
  props.setFormField("bible", undefined);
  props.setFormField("subitem", "");
  // A referência antiga não pode ficar como título de um item sem versículo.
  if (previous && String(props.form.item || "").trim() === previous) {
    props.setFormField("item", "");
  }
}

async function rebuildBibleForVersion(versionId: number): Promise<void> {
  const token = ++bibleVersionToken;
  const targetForm = props.form;
  const current = targetForm.bible;
  const version = bibleVersions.value.find((v) => v.id_bible_version === versionId);
  const book = current
    ? bibleBooks.value.find((b) => b.id_bible_book === current.book_id)
    : undefined;
  if (!current || !version || !book) {
    if (current && bibleVersionMissing.value?.id === versionId) {
      $snackbar.error(t("inputs.bible_version_failed"));
    }
    return;
  }
  const raw = await Database.get<Record<string, unknown>>(
    `bible_${versionId}_${current.book_id}_${current.chapter}`
  ).catch(() => null);
  if (
    token !== bibleVersionToken ||
    props.form !== targetForm ||
    props.form.tipo !== LiturgyItemTypeEnum.BIBLIA
  ) {
    return;
  }
  const verses =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? Object.fromEntries(
          Object.entries(raw).filter(
            (e): e is [string, string] => /^\d+$/.test(e[0]) && typeof e[1] === "string"
          )
        )
      : {};
  if (!Object.keys(verses).length) {
    // A versão escolhida ainda não está baixada: não deixa a referência antiga
    // apontando para um texto que não confere.
    clearBibleSelection();
    $snackbar.error(t("inputs.bible_version_failed"));
    return;
  }
  const { abbreviation, name } = versionParts(version);
  const chapter: BibleChapter = {
    versionId,
    version: abbreviation || name,
    bookId: current.book_id,
    book: book.name,
    chapter: current.chapter,
    verses,
  };
  const passage = bibleRefOf(chapter, current.verses);
  props.setFormField("bible", passage);
  props.setFormField("subitem", passage.reference);
  syncBibleTitle(current.reference, passage.reference);
}

function onBibleVersionChange(value: string | number): void {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) return;
  if (bibleVersionMissing.value?.id === id) {
    $snackbar.error(t("inputs.bible_version_failed"));
    return;
  }
  bibleVersionMissing.value = null;
  bibleVersionId.value = id;
  void rebuildBibleForVersion(id);
}

function onLinkOverlayToggle(checked: boolean) {
  props.setFormField("linked_overlay_id", checked ? props.overlaySlots?.[0]?.id || "" : "");
}

// Música personalizada tem id negativo; 0 é nenhuma e -1 é o "escolher depois".
const musicSelected = computed(() => {
  const id = Number(props.form.musica);
  return id !== 0 && id !== -1 && !Number.isNaN(id);
});

watch(
  () => props.form.musica,
  (newVal, oldVal) => {
    if (musicSelected.value && newVal !== oldVal && !props.form.escolha) {
      const sub = props.form.subtipo;
      const hasInstr = hasInstrumental(Number(newVal));
      if (!sub || sub === "ja" || sub === "div") {
        props.setFormField("subtipo", "sung");
      } else if ((sub === "pb" || sub === "audio_pb") && !hasInstr) {
        props.setFormField("subtipo", "sung");
      }
      updateDurationForVersion(props.form.subtipo || "sung");
    }
  }
);

interface VersionOption {
  value: string;
  label: string;
}

const availableVersions = computed((): VersionOption[] => {
  const base: VersionOption[] = [
    { value: "sung", label: t("inputs.music_version_sung") },
    { value: "lyric", label: t("inputs.music_version_lyric") },
    { value: "audio", label: t("inputs.music_version_audio-only") },
  ];

  if (hasInstrumental(Number(props.form.musica))) {
    base.splice(1, 0, { value: "pb", label: t("inputs.music_version_pb") });
    base.push({ value: "audio_pb", label: t("inputs.music_version_playback-only") });
  }

  return base;
});

/* ─── Opções dos selects ───
   O <select> nativo comparava tudo como texto do DOM; o LjSelect compara o
   valor de verdade. Onde o id pode chegar como número (categorias agendadas),
   a lista é normalizada para string para o item selecionado continuar casando. */

const typeOptions = computed(() => [
  { value: LiturgyItemTypeEnum.ANOTACAO, label: t("types.anotacao") },
  { value: LiturgyItemTypeEnum.ANUNCIOS, label: t("types.anuncios") },
  { value: LiturgyItemTypeEnum.ARQUIVO, label: t("types.arquivo") },
  { value: LiturgyItemTypeEnum.BIBLIA, label: t("types.biblia") },
  { value: LiturgyItemTypeEnum.MEDIA_LIBRARY, label: t("types.biblioteca-midia") },
  { value: LiturgyItemTypeEnum.ITENS_AGENDADOS, label: t("types.itens-agendados") },
  { value: LiturgyItemTypeEnum.MUSICA, label: t("types.musica") },
  { value: LiturgyItemTypeEnum.SITE, label: t("types.site") },
  { value: LiturgyItemTypeEnum.OVERLAY, label: t("types.overlay") },
  { value: LiturgyItemTypeEnum.BG_PROJECTION, label: t("types.projecao-de-fundo") },
  { value: LiturgyItemTypeEnum.BG_SOUND, label: t("types.som-de-fundo") },
  { value: LiturgyItemTypeEnum.UTILITY, label: t("types.utilitario") },
  { value: LiturgyItemTypeEnum.VIDEO_ONLINE, label: t("types.video-online") },
  ...props.extraTypeOptions,
  // Momento é um tipo do programa; se um documento antigo trouxe um para a
  // liturgia, mantém a opção visível para o seletor não ficar em branco.
  ...(props.form.tipo === LiturgyItemTypeEnum.MOMENTO
    ? [{ value: LiturgyItemTypeEnum.MOMENTO, label: t("types.momento") }]
    : []),
]);

const blocoOptions = computed(() => [
  { value: "", label: t("inputs.bloco_pick") },
  ...props.blocoItems.map((b) => ({
    value: b.id,
    label: b.time ? `${b.label} — ${b.time}` : b.label,
  })),
]);

// Sem o item "-- selecione --" que o select carregava: no combobox isso é o
// placeholder do campo, e "sem música" é o checkbox "Escolher na hora do culto".
const { t: appT } = useI18n();

/* ─── Utilitário: abrir um módulo já configurado ─── */

const utilityTitle = (id: string): string => appT(`modules.${id}.title`);

const utilityOptions = computed(() =>
  UTILITY_MODULES.map((m) => ({ value: m.id, label: utilityTitle(m.id) }))
);

const utilityConfig = computed<ModuleLaunchConfig>(() => props.form.util_config ?? {});
const utilityFields = computed(() =>
  visibleUtilityFields(props.form.util_module, utilityConfig.value)
);
/** Só os grupos que têm campo agora, na ordem fixa. */
const utilityGroups = computed(() =>
  UTILITY_GROUPS.filter((g) => utilityFields.value.some((f) => f.group === g))
);
function utilityFieldsOf(group: string) {
  return utilityFields.value.filter((f) => f.group === group);
}

const utilityNamesText = computed(() => {
  const names = utilityConfig.value.names;
  return Array.isArray(names) ? names.join("\n") : "";
});

function setUtilityConfig(key: string, value: unknown): void {
  props.setFormField("util_config", { ...utilityConfig.value, [key]: value });
}

/* ─── Utilitário: lista de nomes do Sorteio ─── */

const utilityNamesFile = ref<HTMLInputElement | null>(null);
const utilityNamesCount = computed(
  () => utilityNamesText.value.split("\n").filter((n) => n.trim()).length
);

/** Importa um .txt (um nome por linha) e junta à lista, sem repetir. */
async function importUtilityNames(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  const text = (await file.text()).replace(/^\uFEFF/, "");
  const current = utilityNamesText.value
    .split("\n")
    .map((n) => n.trim())
    .filter(Boolean);
  const seen = new Set(current);
  for (const name of text.split(/\r?\n/).map((n) => n.trim())) {
    if (name && !seen.has(name)) {
      seen.add(name);
      current.push(name);
    }
  }
  setUtilityConfig("names", current);
}

/* ─── Utilitário: avisos extras do item ─── */

interface UtilityExtraCue {
  id: string;
  seconds: number;
  libraryId: string;
  name: string;
}

const utilityExtras = computed<UtilityExtraCue[]>(() =>
  Array.isArray(utilityConfig.value.extras) ? (utilityConfig.value.extras as UtilityExtraCue[]) : []
);
/** Texto sendo digitado no "Faltando" de cada aviso, até confirmar. */
const utilityExtraText = reactive<Record<string, string>>({});

function formatUtilityCueTime(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function setUtilityExtras(next: UtilityExtraCue[]): void {
  setUtilityConfig(
    "extras",
    [...next].sort((a, b) => b.seconds - a.seconds)
  );
}

function addUtilityExtra(): void {
  const last = utilityExtras.value.at(-1);
  const seconds = last ? Math.max(60, last.seconds - 60) : 600;
  const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  setUtilityExtras([...utilityExtras.value, { id, seconds, libraryId: "", name: "" }]);
}

function removeUtilityExtra(id: string): void {
  delete utilityExtraText[id];
  setUtilityExtras(utilityExtras.value.filter((c) => c.id !== id));
}

/** "10:00", "2:30" ou "5" (minutos). Inválido volta ao que era. */
function commitUtilityExtraTime(id: string): void {
  const typed = utilityExtraText[id];
  delete utilityExtraText[id];
  if (typed === undefined) return;
  const match = /^(\d{1,4})(?::([0-5]\d))?$/.exec(typed.trim());
  if (!match) return;
  const seconds = Number(match[1]) * 60 + Number(match[2] || 0);
  if (seconds <= 0 || seconds > 86_400) return;
  setUtilityExtras(utilityExtras.value.map((c) => (c.id === id ? { ...c, seconds } : c)));
}

function utilitySound(key: string): { libraryId: string; name: string } | null {
  const value = utilityConfig.value[key] as { libraryId?: string; name?: string } | null;
  return value?.libraryId ? { libraryId: value.libraryId, name: value.name || "" } : null;
}

const utilitySoundPickerOpen = ref(false);
const utilitySoundPicking = ref<string | null>(null);
const utilitySoundItems = ref<LibrarySearchItem[]>([]);
const utilitySoundCategories = ref<LibrarySearchCategory[]>([]);

/** Áudio (padrão) ou vídeo/imagem para o "Ao terminar" em vídeo. */
const utilityPickerKind = ref<"audio" | "visual">("audio");
/** Arquivo já escolhido no campo que abriu o seletor, para vir marcado. */
const utilityPickedId = computed<string | undefined>(() => {
  const target = utilitySoundPicking.value;
  if (!target) return undefined;
  if (target.startsWith("extra:")) {
    const id = target.slice("extra:".length);
    return utilityExtras.value.find((c) => c.id === id)?.libraryId || undefined;
  }
  return utilitySound(target)?.libraryId;
});

async function openUtilitySoundPicker(
  key: string,
  kind: "audio" | "visual" = "audio"
): Promise<void> {
  utilitySoundPicking.value = key;
  utilityPickerKind.value = kind;
  await ensureLiturgicalAudios();
  const [all, categories] = await Promise.all([
    $idb
      .getAll<{
        id: string;
        name: string;
        type: string;
        categoryId?: string;
      }>(DB_TABLE.MEDIA_LIBRARY)
      .catch(() => []),
    $idb.getAll<LibrarySearchCategory>(DB_TABLE.MEDIA_LIBRARY_CATEGORY).catch(() => []),
  ]);
  const wanted = kind === "visual" ? ["video", "image"] : ["audio"];
  const files = all.filter((f) => wanted.includes(f.type));
  const used = new Set(files.map((a) => a.categoryId).filter(Boolean));
  utilitySoundItems.value = files.map((f) => ({
    id: f.id,
    name: f.name,
    icon: mediaIconFor(f.type),
    categoryId: f.categoryId,
    type: f.type,
  }));
  utilitySoundCategories.value = mediaCategories(categories.filter((c) => used.has(c.id)));
  utilitySoundPickerOpen.value = true;
}

function onUtilitySoundPicked(item: LibrarySearchItem): void {
  utilitySoundPickerOpen.value = false;
  const target = utilitySoundPicking.value;
  if (!target) return;
  if (target.startsWith("extra:")) {
    const id = target.slice("extra:".length);
    setUtilityExtras(
      utilityExtras.value.map((c) =>
        c.id === id ? { ...c, libraryId: item.id, name: item.name } : c
      )
    );
    return;
  }
  setUtilityConfig(target, { libraryId: item.id, name: item.name });
}

/**
 * Trocar o módulo recomeça a configuração. O nome do item acompanha enquanto
 * o operador não tiver escrito outro.
 */
function onUtilityModuleChange(id: string): void {
  const previous = props.form.util_module;
  const name = String(props.form.item || "").trim();
  props.setFormField("util_module", id);
  props.setFormField("util_config", defaultUtilityConfig(id));
  if (!name || props.isAutoItemTitle?.(name) || (previous && name === utilityTitle(previous))) {
    props.setFormField("item", utilityTitle(id));
  }
}
const { musics: availableMusics } = useMusicCatalog(() => props.musicsList);
const musicOptions = computed(() =>
  buildMusicOptions(availableMusics.value, appT("components.music_search.custom_album"))
);

const musicOptionById = computed(() => new Map(musicOptions.value.map((o) => [o.value, o])));
const selectedMusic = computed(() => {
  // Música personalizada tem UUID em `ref_id`: resolve por ele primeiro para
  // não depender da ordem de listagem entre sessões.
  if (props.form.ref_id && Number(props.form.musica) < 0) {
    const custom = availableMusics.value.find((m) => m.custom_song_id === props.form.ref_id);
    if (custom) {
      const opt = musicOptionById.value.get(Number(custom.id_music));
      if (opt) return opt;
    }
  }
  return musicOptionById.value.get(Number(props.form.musica)) ?? null;
});

function onOverlaySlotChange(slotId: string) {
  props.setFormField("overlay_id", slotId);
  const slot = props.overlaySlots.find((s) => s.id === slotId);
  if (slot) {
    const actionLabel =
      props.form.overlay_action === "deactivate" ? t("overlay.deactivate") : t("overlay.activate");
    preencherNomeSeVazio(`${actionLabel}: ${slot.name || slot.id}`);
  }
}

function onMusicSelected(option: MusicOption) {
  props.setFormField("musica", option.value);
  props.onMusicChange();
}

const scheduledOptions = computed(() => [
  { value: "", label: t("inputs.scheduled_pick") },
  ...props.scheduledCategories.map((c) => ({ value: String(c.id), label: c.nome })),
]);

const overlayOptions = computed(() => [
  { value: "", label: t("overlay.pick") },
  ...props.overlaySlots.map((slot) => ({ value: slot.id, label: slot.name || slot.id })),
]);

function hasInstrumental(musicId: number): boolean {
  const m = props.musicsList?.find((x) => Number(x.id_music) === musicId);
  if (!m) return false;
  return !!(m as Record<string, unknown>).has_instrumental_music;
}

function updateDurationForVersion(version: string) {
  if (version === "lyric") return;
  const musicId = props.form.musica;
  if (musicId <= 0) return;
  const m = props.musicsList?.find((x) => Number(x.id_music) === musicId);
  if (!m) return;
  const minutes = musicDurationMinutes(m, version);
  if (minutes === null) return;
  props.setFormField("duration", minutes);
}

/**
 * O nome do item é do operador. O título do vídeo só entra no campo quando ele
 * ainda está vazio — trocar o vídeo de um item já nomeado nunca o renomeia.
 */
function preencherNomeSeVazio(nome: string): void {
  const title = String(props.form.item || "").trim();
  if (!title || props.isAutoItemTitle?.(title)) props.setFormField("item", nome);
}

function onVideoSearchPicked(v: { name: string; url: string }): void {
  props.setFormField("url", v.url);
  /* A lista mostra este campo no lugar da URL. */
  props.setFormField("subitem", v.name);
  preencherNomeSeVazio(v.name);
  /*
   * O link colado deixa de valer: sem isto o campo desabilitado ainda
   * carregaria o URL antigo, e o botão "Usar" o reaplicaria por cima da
   * escolha nova sem ninguém ver.
   */
  videoUrl.value = "";
}

/** O X do chip: devolve o campo de URL direta ao operador, sem apagar o nome. */
function clearVideoSelection(): void {
  props.setFormField("url", "");
  props.setFormField("subitem", "");
  videoUrl.value = "";
}

const videoSearchOpen = ref(false);

// --- URL colada: em vez de procurar no catálogo, o operador cola o link ---
const videoUrl = ref("");
const videoUrlBusy = ref(false);
const saveToMyVideos = ref(false);
const videoDownloads = useOnlineVideoDownloads();

/*
 * Reabre limpo: o checkbox é opt-in e o campo não guarda texto da sessão
 * anterior — senão o operador confirmaria um link sem querer.
 */
watch(
  () => props.modelValue,
  (aberto) => {
    if (aberto) {
      videoUrl.value = "";
      saveToMyVideos.value = false;
    }
  }
);

function setSaveToMyVideos(ativo: boolean): void {
  saveToMyVideos.value = ativo;
}

/**
 * Salva o item — resolvendo antes um link colado, se houver.
 *
 * O campo de URL direta é um campo como os outros: o que está escrito só
 * precisa valer quando o item é gravado. A resolução do link (título,
 * download em cache, gravação em Meus Vídeos) acontecia num botão "Usar" à
 * parte, e quem clicasse em Salvar sem passar por ele gravava o item sem URL
 * nenhuma — o vídeo só projetava no clique seguinte.
 *
 * Link inválido aborta a gravação: salvar pela metade deixaria um item de
 * vídeo on-line sem vídeo nenhum, sem dizer por quê.
 */
async function salvarItem(): Promise<void> {
  if (videoUrlBusy.value) return;
  // O caminho do vídeo escolhido também faz I/O (disco/oEmbed): sem a trava,
  // dois cliques em Salvar gravariam dois itens.
  videoUrlBusy.value = true;
  try {
    if (!videoUrl.value.trim()) {
      await nomearVideoLegado();
      await baixarVideoSelecionado();
      props.saveItem();
      return;
    }
    const aplicou = await aplicarUrlColada();
    if (!aplicou) return;
    props.saveItem();
  } finally {
    videoUrlBusy.value = false;
  }
}

/**
 * Aplica o link colado ao item e dá partida no download em cache.
 *
 * @returns `false` quando o link não vale — aí nada foi aplicado e quem
 *   chamou não deve gravar.
 */
async function aplicarUrlColada(): Promise<boolean> {
  const digitado = videoUrl.value.trim();
  if (!digitado) return false;
  const url = Liturgy.validateUrl(digitado);
  const ytId = videoIdFromUrl(url);
  if (!ytId) {
    $snackbar.error(t("inputs.video_url_invalid"));
    return false;
  }
  const nome = (await fetchYoutubeTitle(ytId)) || url;
  props.setFormField("url", url);
  props.setFormField("subitem", nome);
  preencherNomeSeVazio(nome);
  videoUrl.value = url;

  if (saveToMyVideos.value) {
    await $idb.put(DB_TABLE.CUSTOM_ONLINE_VIDEOS, {
      id: crypto.randomUUID(),
      name: nome,
      url,
      createdAt: new Date().toISOString(),
    });
    await props.reloadVideos?.();
  }

  await baixarVideo(ytId, nome, saveToMyVideos.value);
  return true;
}

/**
 * Baixa o vídeo do item (link colado ou escolhido da coletânea) se ele ainda
 * não estiver no disco. O aviso usa o título do YouTube, não o nome do item
 * litúrgico — é ele que identifica o vídeo na tarefa de segundo plano.
 */
async function baixarVideo(id: string, nome: string, keep: boolean): Promise<void> {
  // No web/PWA o download devolve false: avisar "Baixando" faria o operador
  // esperar algo que não vai acontecer.
  if (!downloadAvailable()) return;
  try {
    await videoDownloads.refresh();
  } catch {
    /* A checagem de disco é só para evitar um aviso falso; o download decide. */
  }
  if (videoDownloads.stateOf(id) === "downloaded") {
    // Já está no disco: nada de aviso nem download, mas o checkbox ainda pode
    // querer marcá-lo como mantido (o cache automático não o despeja).
    if (keep) void videoDownloads.download(id, nome, { keep: true });
    return;
  }

  const globalT = i18nAtual()?.global?.t;
  const aviso = globalT ? String(globalT("online_video.preparing_named", { title: nome })) : "";
  if (aviso) $snackbar.info(aviso, { key: "liturgy-video-download", timeout: 5000 });
  void videoDownloads.download(id, nome, { keep });
}

/** Item de vídeo escolhido da coletânea: salvar também prepara o arquivo. */
async function baixarVideoSelecionado(): Promise<void> {
  if (props.form.tipo !== LiturgyItemTypeEnum.VIDEO_ONLINE) return;
  const url = String(props.form.url || "");
  const id = videoIdFromUrl(url);
  if (!id) return;
  const nome =
    selectedVideoName.value ||
    String(props.form.subitem || "") ||
    String(props.form.item || "") ||
    url;
  await baixarVideo(id, nome, saveToMyVideos.value);
}

const SUBTITULO_LEGADO = /^URL:\s*/i;

/**
 * Itens gravados antes deste ajuste guardam a URL no subtítulo. Ao salvar,
 * resolve o título uma vez e passa a mostrar o nome. Nada toca no nome do
 * item; se o oEmbed falhar, o subtítulo fica a própria URL (sem o prefixo
 * legado), para a busca não se repetir a cada salvamento.
 */
async function nomearVideoLegado(): Promise<void> {
  if (props.form.tipo !== LiturgyItemTypeEnum.VIDEO_ONLINE) return;
  const url = String(props.form.url || "");
  const subitem = String(props.form.subitem || "");
  if (!url || (subitem && !SUBTITULO_LEGADO.test(subitem))) return;
  const ytId = videoIdFromUrl(url);
  if (!ytId) {
    props.setFormField("subitem", url);
    return;
  }
  const nome = (await fetchYoutubeTitle(ytId)) || url;
  props.setFormField("subitem", nome);
}

const selectedVideoName = computed(() => {
  const url = props.form.url || "";
  if (!url) return "";
  const video: VideoSearchItem | undefined = props.videosList?.find((v) => v.url === url);
  if (video?.name) return video.name;
  const subitem = String(props.form.subitem || "");
  /* Legado ("URL: ...") não é nome: aí vale o nome do item. */
  if (subitem && !SUBTITULO_LEGADO.test(subitem)) return subitem;
  return props.form.item || url;
});

// ─── Biblioteca de Mídia / Som de fundo ──────────────────────────────

const librarySearchOpen = ref(false);
const bgSoundSearchOpen = ref(false);
const projectionSearchOpen = ref(false);
const libraryItems = ref<LibrarySearchItem[]>([]);
const bgSoundItems = ref<LibrarySearchItem[]>([]);
const projectionItems = ref<LibrarySearchItem[]>([]);
const libraryCategories = ref<LibrarySearchCategory[]>([]);
const bgSoundCategories = ref<LibrarySearchCategory[]>([]);
const projectionCategories = ref<LibrarySearchCategory[]>([]);

const MEDIA_TYPE_ICONS: Record<string, string> = {
  image: ICONS.MEDIA.IMAGE,
  video: ICONS.MEDIA.VIDEO_FILE,
  audio: ICONS.MEDIA.AUDIO,
  pdf: ICONS.UI.FILE_PDF,
};

function mediaIconFor(subtipo?: string): string {
  return MEDIA_TYPE_ICONS[subtipo || ""] || ICONS.MEDIA.LIBRARY;
}

const libraryObjectUrls = new Set<string>();

function releaseLibraryObjectUrls(): void {
  for (const url of libraryObjectUrls) URL.revokeObjectURL(url);
  libraryObjectUrls.clear();
}

function libraryThumbnail(
  raw: string | undefined,
  data: Blob | ArrayBuffer | undefined,
  mime: string | undefined,
  type: string
): string {
  if (type !== "image" && type !== "video") return "";
  const value = String(raw || "");
  if (data && mime && (!value || value.startsWith("blob:"))) {
    const url = URL.createObjectURL(new Blob([data], { type: mime }));
    libraryObjectUrls.add(url);
    return url;
  }
  if (!value) return "";
  if (/^(blob|data|https?|louvorja|file):/i.test(value)) return value;
  return Path.media(value);
}

function mediaCategories(records: LibrarySearchCategory[]): LibrarySearchCategory[] {
  return records.map((category) => ({
    id: category.id,
    name: category.name,
    icon: category.icon,
    iconType: category.iconType,
    color: category.color,
  }));
}

function mediaTypeLabel(type: "image" | "video" | "audio" | "pdf"): string {
  const map: Record<string, string> = {
    image: t("library_search.type_image"),
    video: t("library_search.type_video"),
    audio: t("library_search.type_audio"),
    pdf: t("library_search.type_pdf"),
  };
  return map[type] || type.toUpperCase();
}

async function openMediaLibrarySearch(): Promise<void> {
  releaseLibraryObjectUrls();
  await ensureLiturgicalAudios();
  const [all, categories] = await Promise.all([
    $idb.getAll<{
      id: string;
      name: string;
      type: "image" | "video" | "audio" | "pdf";
      thumb?: string;
      path?: string;
      data?: Blob | ArrayBuffer;
      mime?: string;
      categoryId?: string;
    }>(DB_TABLE.MEDIA_LIBRARY),
    $idb.getAll<LibrarySearchCategory>(DB_TABLE.MEDIA_LIBRARY_CATEGORY),
  ]);
  libraryCategories.value = mediaCategories(categories);
  libraryItems.value = all.map((f) => ({
    id: f.id,
    name: f.name,
    icon: mediaIconFor(f.type),
    categoryId: f.categoryId,
    type: f.type,
    typeLabel: mediaTypeLabel(f.type),
    thumbnail: libraryThumbnail(
      f.thumb || (f.type === "image" ? f.path : ""),
      f.data,
      f.mime,
      f.type
    ),
  }));
  librarySearchOpen.value = true;
}

async function openBgSoundSearch(): Promise<void> {
  releaseLibraryObjectUrls();
  const [all, categories] = await Promise.all([
    $idb.getAll<{
      id: string;
      name: string;
      fileName?: string;
      mime?: string;
      categoryId?: string;
    }>(DB_TABLE.BACKGROUND_SOUND_LIBRARY),
    $idb.getAll<LibrarySearchCategory>(DB_TABLE.BACKGROUND_SOUND_CATEGORY),
  ]);
  bgSoundCategories.value = mediaCategories(categories);
  // O som de fundo guarda o rótulo em fileName ("name" pode vir vazio).
  bgSoundItems.value = all.map((s) => ({
    id: s.id,
    name: s.fileName || s.name || s.id,
    icon: ICONS.MUSIC.PLAYBACK,
    detail: s.mime?.replace("audio/", "").toUpperCase(),
    categoryId: s.categoryId,
    type: "audio",
    typeLabel: s.mime?.replace("audio/", "").toUpperCase(),
  }));
  bgSoundSearchOpen.value = true;
}

async function openProjectionSearch(): Promise<void> {
  releaseLibraryObjectUrls();
  const [all, categories] = await Promise.all([
    $idb.getAll<{
      id: string;
      name: string;
      type: "image" | "video";
      thumb?: string;
      path?: string;
      data?: Blob | ArrayBuffer;
      mime?: string;
      categoryId?: string;
    }>(DB_TABLE.BACKGROUND_PROJECTION_LIBRARY),
    $idb.getAll<LibrarySearchCategory>(DB_TABLE.BACKGROUND_PROJECTION_CATEGORIES),
  ]);
  projectionCategories.value = mediaCategories(categories);
  projectionItems.value = all.map((f) => ({
    id: f.id,
    name: f.name,
    icon: f.type === "video" ? ICONS.MEDIA.VIDEO_FILE : ICONS.MEDIA.IMAGE,
    categoryId: f.categoryId,
    type: f.type,
    typeLabel: mediaTypeLabel(f.type),
    thumbnail: libraryThumbnail(
      f.thumb || (f.type === "image" ? f.path : ""),
      f.data,
      f.mime,
      f.type
    ),
  }));
  projectionSearchOpen.value = true;
}

function onLibraryPicked(item: LibrarySearchItem): void {
  props.setFormField("ref_id", item.id);
  preencherNomeSeVazio(item.name);
  props.setFormField("subitem", item.name);
  props.setFormField(
    "subtipo",
    item.type || Object.entries(MEDIA_TYPE_ICONS).find(([, icon]) => icon === item.icon)?.[0] || ""
  );
}

function onBgSoundPicked(item: LibrarySearchItem): void {
  props.setFormField("ref_id", item.id);
  preencherNomeSeVazio(item.name);
  props.setFormField("subitem", item.name);
  props.setFormField("subtipo", "audio");
}

function onProjectionPicked(item: LibrarySearchItem): void {
  props.setFormField("ref_id", item.id);
  preencherNomeSeVazio(item.name);
  props.setFormField("subitem", item.name);
  props.setFormField("subtipo", item.type || "");
}

function clearLibrarySelection(): void {
  props.setFormField("ref_id", undefined);
  props.setFormField("subitem", "");
  props.setFormField("subtipo", "");
}

watch(
  [librarySearchOpen, bgSoundSearchOpen, projectionSearchOpen],
  ([media, sound, projection]) => {
    if (!media && !sound && !projection) releaseLibraryObjectUrls();
  }
);

onBeforeUnmount(releaseLibraryObjectUrls);

// ─── Anúncios ────────────────────────────────────────────────────────

interface AnnouncementOption {
  id: string;
  nome: string;
  ordem: number;
}

const announcementItems = ref<AnnouncementOption[]>([]);
const canShowOverlayLink = computed(() => {
  const scheduled =
    props.form.tipo === LiturgyItemTypeEnum.ITENS_AGENDADOS
      ? Liturgy.findScheduledForToday(props.form.ref_id || props.form.id, Liturgy.getActiveDate())
      : null;
  const selectedMusicRecord =
    props.form.tipo === LiturgyItemTypeEnum.MUSICA
      ? props.musicsList.find((music) => Number(music.id_music) === Number(props.form.musica))
      : null;
  const item = selectedMusicRecord
    ? {
        ...props.form,
        id_music: Number(selectedMusicRecord.id_music),
        ref_id: selectedMusicRecord.custom_song_id || props.form.ref_id,
      }
    : props.form;
  return canLinkOverlay(item, {
    scheduledPath: typeof scheduled?.arquivo === "string" ? scheduled.arquivo : "",
    availableAnnouncementIds: announcementItems.value.map((item) => String(item.id)),
    systemMediaPlayer:
      Platform.isDesktop &&
      $userdata.get<boolean>(KEYS.OPTIONS.USE_SYSTEM_MEDIA_PLAYER, false) === true,
  });
});
function announcementIds(): string[] {
  return (props.form.children ?? [])
    .map((child) => child.ref)
    .filter((ref): ref is string => !!ref);
}

function hasAnnouncement(id: string): boolean {
  return announcementIds().includes(id);
}

const allAnnouncementsSelected = computed(() => {
  const ids = announcementIds();
  return (
    announcementItems.value.length > 0 &&
    announcementItems.value.every((item) => ids.includes(String(item.id)))
  );
});

async function loadAnnouncementOptions(): Promise<void> {
  const all = await $idb.getAll<{ id: string; nome: string; ordem: number }>(
    DB_TABLE.ANNOUNCEMENTS
  );
  announcementItems.value = all.sort((a, b) => a.ordem - b.ordem);
  // Item padrão para passar na validação de nome.
  if (!props.form.item) {
    props.setFormField("item", t("types.anuncios"));
  }
}

watch(announcementItems, () => {
  if (
    props.form.tipo === LiturgyItemTypeEnum.ANUNCIOS &&
    announcementItems.value.length &&
    !Array.isArray(props.form.children)
  ) {
    props.setFormField(
      "children",
      announcementItems.value.map((a) => ({
        id:
          crypto.randomUUID?.() ?? `child_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
        title: a.nome || String(a.id),
        kind: "image",
        ref: String(a.id),
      }))
    );
  }
});

// Carrega a lista quando o tipo muda para Anúncios.
watch(
  () => props.form.tipo,
  (tipo) => {
    if (tipo === LiturgyItemTypeEnum.ANUNCIOS) {
      // nextTick garante que o DOM e o IDB estão prontos.
      void nextTick(() => void loadAnnouncementOptions());
    }
  },
  { immediate: true }
);

function toggleAllAnnouncements(checked: boolean): void {
  props.setFormField(
    "children",
    checked
      ? announcementItems.value.map((a) => ({
          id:
            crypto.randomUUID?.() ??
            `child_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
          title: a.nome || String(a.id),
          kind: "image",
          ref: String(a.id),
        }))
      : []
  );
}

function toggleAnnouncement(id: string, checked: boolean): void {
  const current = [...(props.form.children ?? [])];
  const index = current.findIndex((child) => child.ref === id);
  if (checked && index < 0) {
    const announcement = announcementItems.value.find((a) => String(a.id) === id);
    current.push({
      id: crypto.randomUUID?.() ?? `child_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
      title: announcement?.nome || id,
      kind: "image",
      ref: id,
    });
  } else if (!checked && index >= 0) {
    current.splice(index, 1);
  }
  props.setFormField("children", current);
}

function onVersionChange(version: string) {
  props.setFormField("subtipo", version);
  updateDurationForVersion(version);
}
</script>

<!-- O corpo do diálogo viaja num portal, mas é compilado AQUI (slot do
     consumidor), então o Vue carimba o atributo de escopo nele — inclusive na
     raiz dos primitivos filhos — e `scoped` funciona normalmente. -->
<style scoped>
/* ====================== Linhas de campos ======================
   Formulário denso: o rótulo fica à esquerda do controle, não acima, e vários
   campos dividem a mesma linha. */
.lif-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--lj-space-6);
  margin-bottom: var(--lj-space-6);
}

.lif-row :deep(.lj-field) {
  margin-bottom: 0;
}

/* O LjField reserva 180px para o rótulo em `row`, medida das telas de Opções.
   Aqui os rótulos são curtos e o formulário é denso, então o rótulo encolhe
   até o texto e o controle fica com a largura restante. */
.lif-row :deep(.lj-field__label),
.lif-panel :deep(.lj-field__label) {
  min-width: 0;
  white-space: nowrap;
}

.lif-row :deep(.lj-field__label) {
  color: var(--lj-text);
}

.lif-panel :deep(.lj-field--row .lj-field__control) {
  flex: 1;
  min-width: 0;
}

.lif-field--grow {
  flex: 1;
  min-width: 200px;
}

.lif-field--grow :deep(.lj-field__control) {
  flex: 1;
}

.lif-field--type :deep(.lj-select) {
  width: 200px;
}

.lif-field--time :deep(.lj-input) {
  width: 100px;
}

.lif-field--duration :deep(.lj-input) {
  width: 72px;
}

.lif-field--color {
  flex-shrink: 0;
}

/* O invólucro existe só para o tooltip ter um alvo que receba mouse: um
   <input disabled> não dispara eventos de ponteiro. */
.lif-tip-anchor {
  display: inline-flex;
}

/* ====================== Painéis por tipo ====================== */
.lif-panel {
  padding-top: var(--lj-space-5);
  border-top: 1px solid var(--lj-surface-divider);
}

.lif-panel + .lif-panel {
  margin-top: var(--lj-space-5);
}

.lif-panel__title {
  margin: 0 0 var(--lj-space-4);
  color: var(--lj-text-muted);
  font-size: var(--lj-text-base);
  font-weight: var(--lj-weight-medium);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.lif-panel :deep(.lj-field:last-child) {
  margin-bottom: 0;
}

.lif-label {
  margin: 0 0 var(--lj-space-4);
  color: var(--lj-text-muted);
  font-size: var(--lj-text-base);
  font-weight: var(--lj-weight-medium);
}

.lif-hint {
  margin: 0;
  padding: var(--lj-space-2) 0;
  color: var(--lj-text-subtle);
  font-size: var(--lj-text-sm);
}

/* Referência do trecho bíblico: o botão de escolher/trocar fica logo ao lado. */
.lif-bible-ref {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--lj-text-muted);
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* Texto do versículo: duas linhas bastam para conferir o trecho escolhido. */
.lif-bible-text {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.lif-spaced {
  margin-top: var(--lj-space-4);
}

/* Campo + botão de ação na mesma linha (abrir site, escolher arquivo, buscar) */
.lif-inline {
  display: flex;
  align-items: center;
  gap: var(--lj-space-2);
  /* A largura que decide o tamanho do campo é a da LINHA, não a da janela: o
     diálogo tem max-width fixo (860px no tamanho lg), então uma media query
     trataria uma tela de 2560px como "larga" para um campo que continua
     medindo ~790px. Mesma convenção de `overlay-module` e `lj-slide`. */
  container-type: inline-size;
  container-name: lif-inline;
}

/* O campo ocupa uma parte da linha e o botão fica ao lado. A escada sobe de
   50% para 100% conforme a linha encolhe, para o campo não virar um traço
   estreito em tela pequena nem uma barra de 600px em tela grande.

   A largura vai no WRAPPER, via :deep(), e não na classe do controle:
   `LjInput` e `LjSelect` usam `inheritAttrs: false` e repassam `$attrs` para
   o elemento interno (o <input> e o gatilho do select). No `LjInput` a
   classe ia parar no <input>, que não é flex item da linha — por isso o
   `flex: 1` desta regra nunca teve efeito nenhum. */
.lif-inline--half :deep(.lj-input),
.lif-inline--half :deep(.lj-select) {
  flex: 1 1 100%;
  min-width: 0;
}

/* Campo único na linha (URL direta do vídeo on-line): sem botão ao lado, a
   largura toda é dele. */
.lif-inline--solo :deep(.lj-input) {
  flex: 1 1 100%;
  min-width: 0;
}

@container lif-inline (min-width: 480px) {
  .lif-inline--half :deep(.lj-input),
  .lif-inline--half :deep(.lj-select) {
    flex: 0 1 75%;
  }
}

@container lif-inline (min-width: 640px) {
  .lif-inline--half :deep(.lj-input),
  .lif-inline--half :deep(.lj-select) {
    flex: 0 1 50%;
  }
}

/* No degrau de 100% o botão não caberia ao lado — `.lif-inline` não faz wrap,
   e ele seria espremado a um alvo de 2px. Ele quebra para a linha de baixo,
   encostado na direita. */
@container lif-inline (max-width: 479px) {
  .lif-inline--half {
    flex-wrap: wrap;
  }
  .lif-inline--half > :last-child {
    margin-left: auto;
  }
}

.lif-fill {
  width: 100%;
}

.lif-checklist {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--lj-space-3);
}

.lif-pick-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--lj-space-4);
}

.lif-or {
  display: flex;
  align-items: center;
  gap: var(--lj-space-4);
  margin: var(--lj-space-5) 0;
  color: var(--lj-text-subtle);
  font-size: var(--lj-text-xs);
  font-weight: var(--lj-weight-semibold);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.lif-or :deep(.lj-divider) {
  flex: 1;
  width: auto;
}

/* Item já escolhido nos painéis de busca — nome longo trunca em vez de
   empurrar a largura do diálogo. */
.lif-selected {
  max-width: 100%;
}

.lif-selected .lif-selected__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* Utilitário: grupos de campos do módulo escolhido, em duas colunas fixas. */
.lif-util-group {
  margin: var(--lj-space-6) 0 var(--lj-space-3);
  padding-bottom: var(--lj-space-2);
  border-bottom: 1px solid var(--lj-surface-border);
  color: var(--lj-text-subtle);
  font-size: var(--lj-text-xs);
  font-weight: var(--lj-weight-medium);
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.lif-util-grid {
  display: grid;
  grid-template-columns: 160px minmax(0, 1fr);
  align-items: center;
  gap: var(--lj-space-3) var(--lj-space-5);
}

.lif-util-label {
  color: var(--lj-text);
  font-size: var(--lj-text-sm);
}

.lif-util-label--top {
  align-self: start;
  padding-top: var(--lj-space-3);
}

/* Larguras por tipo: o controle não estica até a borda da janela. */
.lif-util-control--select {
  width: 220px;
}

.lif-util-control--time {
  width: 140px;
}

.lif-util-control--number {
  width: 120px;
}

/* O áudio fica sob a caixinha do aviso, alinhado com o texto dela. */
.lif-util-control--sound {
  margin-top: calc(-1 * var(--lj-space-2));
  padding-left: 26px;
}

/* Arquivo do "Ao terminar": sem o recuo dos áudios de aviso. */
.lif-util-control--library {
  min-width: 0;
}

.lif-util-names {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-3);
}

.lif-util-names__actions {
  display: flex;
  align-items: center;
  gap: var(--lj-space-4);
}

.lif-util-names__file {
  display: none;
}

.lif-util-names__count {
  color: var(--lj-text-subtle);
  font-size: var(--lj-text-sm);
}

.lif-util-extras {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--lj-space-3);
}

.lif-util-extra {
  display: flex;
  align-items: center;
  gap: var(--lj-space-3);
  max-width: 100%;
}

.lif-util-extra__when {
  font-size: var(--lj-text-sm);
}

.lif-util-extra__time {
  width: 76px;
  flex-shrink: 0;
}

/* O LjInput estica por padrão: dentro da caixa de 76 px, fica nela. */
.lif-util-extra__time :deep(.lj-input) {
  width: 100%;
  min-width: 0;
}

.lif-util-sound {
  display: flex;
  align-items: center;
  gap: var(--lj-space-3);
  min-width: 0;
}

.lif-util-sound__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--lj-text-sm);
}

.lif-util-sound__name.is-default {
  color: var(--lj-text-subtle);
}
</style>
