<template>
  <div class="opt" :style="{ '--lj-nav-x': tabDirection, '--lj-nav-y': 0 }">
    <section v-if="!canDownload" class="opt-section">
      <p class="opt-empty">{{ $t("options.collections_download.desktop_only") }}</p>
    </section>

    <section v-if="canDownload" class="opt-section sinc-connection">
      <h3 class="opt-section-title">
        <LjIcon :icon="ICONS.UI.SYNC_CLOUD" size="18" />
        {{ $t("options.collections_download.connection") }}
      </h3>
      <div class="opt-row opt-row--col">
        <div
          class="opt-connection-status"
          :class="{
            'opt-connection-status--ok': ftpOk,
            'opt-connection-status--checking': ftpChecking,
          }"
        >
          <span class="opt-connection-badge">
            {{
              ftpChecking
                ? $t("options.collections_download.checking")
                : ftpOk
                  ? $t("options.collections_download.connected")
                  : $t("options.collections_download.disconnected")
            }}
          </span>
        </div>
        <p v-if="ftpErrorText" class="opt-hint opt-connection-error" role="status">
          {{ ftpErrorText }}
        </p>
        <div class="opt-folder-actions">
          <button
            type="button"
            class="opt-btn"
            :disabled="ftpChecking"
            @click="sync.checkFtp(true)"
          >
            {{ $t("options.collections_download.check_connection") }}
          </button>
          <button v-if="isDesktop" type="button" class="opt-btn" @click="openStartupCheck">
            {{ $t("options.collections_download.open_startup_check") }}
          </button>
        </div>
        <label v-if="isDesktop" class="opt-checkbox">
          <input
            type="checkbox"
            :checked="startupCheckOnBoot"
            @change="onStartupCheckOnBootChange(($event.target as HTMLInputElement).checked)"
          />
          <span>{{ $t("options.collections_download.startup_check_on_boot") }}</span>
        </label>
      </div>
    </section>

    <!-- Abas: Coletâneas | Bíblia | Armazenamento -->
    <!-- O traço sob as abas vem do próprio LjTabs; não há divisória extra. -->
    <template v-if="canDownload">
      <LjTabs v-model="activeTab" :tabs="abas" class="sinc-tabs" />

      <div class="sinc-panes">
        <!-- Coletâneas -->
        <section
          v-if="abaIniciada('collections')"
          v-show="activeTab === 'collections'"
          class="opt-section lj-page-in"
        >
          <div class="opt-section-top">
            <p class="opt-hint">{{ $t("options.collections_download.hint") }}</p>
            <p v-if="mediaMaintenanceHint" class="opt-hint">{{ mediaMaintenanceHint }}</p>

            <div
              v-if="bundleEmDownload && !(loadingCategories || scanningCache)"
              class="opt-bundle-baixando"
            >
              <LjIcon :icon="ICONS.UI.PROGRESS_DOWNLOAD" size="16" />
              <div class="opt-bundle-baixando__texto">
                <span>{{ $t("options.collections_download.bundle_running") }}</span>
                <LjProgress
                  :value="bundleEmDownload.progress ?? 0"
                  :indeterminate="bundleEmDownload.progress == null"
                  :height="6"
                />
                <span v-if="bundleEta" class="opt-bundle-baixando__eta">{{ bundleEta }}</span>
              </div>
            </div>

            <div class="opt-stats opt-stats--compact">
              <div class="opt-stat opt-stat--total">
                <span class="opt-stat-label">
                  {{ $t("options.collections_download.disk_usage") }}
                </span>
                <span class="opt-stat-value">
                  <template v-if="diskUsageLoading">
                    {{ $t("options.collections_download.disk_usage_loading") }}
                  </template>
                  <template v-else>
                    {{
                      $t("options.collections_download.disk_usage_detail", {
                        size: sync.humanSize(diskUsage.bytes),
                        files: diskUsage.fileCount,
                        albums: diskUsage.albumCount,
                        hymnal: diskUsage.hymnalCached
                          ? $t("options.collections_download.disk_usage_hymnal")
                          : "",
                      })
                    }}
                  </template>
                </span>
              </div>
            </div>

            <div class="opt-folder-actions" style="margin-bottom: 8px">
              <button
                type="button"
                class="opt-btn opt-btn--small"
                :disabled="downloading || preparing || loadingCategories || scanningCache"
                @click="selectAll"
              >
                {{ $t("options.collections_download.select_all") }}
              </button>
              <button
                type="button"
                class="opt-btn opt-btn--small"
                :disabled="downloading || preparing || scanningCache"
                @click="deselectAll"
              >
                {{ $t("options.collections_download.clear") }}
              </button>
              <button
                type="button"
                class="opt-btn opt-btn--small"
                :disabled="loadingCategories || downloading || preparing || scanningCache"
                @click="refreshCatalog"
              >
                {{
                  loadingCategories
                    ? $t("options.collections_download.loading")
                    : $t("options.collections_download.refresh_catalog")
                }}
              </button>
              <span
                v-if="catalogTimestamp"
                class="opt-hint"
                style="margin: 0 0 0 auto; align-self: center"
              >
                {{ $t("options.collections_download.last_update", { time: catalogTimestamp }) }}
              </span>
            </div>
          </div>

          <div class="opt-download-scroll">
            <div
              v-if="loadingCategories || scanningCache"
              class="sinc-loading"
              role="status"
              aria-live="polite"
            >
              <LjProgress
                :indeterminate="!bundleAtivo || sync.bundlePercent.value === 0"
                :value="bundleAtivo ? sync.bundlePercent.value : 0"
                :height="4"
              />
              <div class="sinc-loading__copy">
                <span>
                  {{
                    bundleAtivo
                      ? $t("options.collections_download.bundle_running")
                      : loadingCategories && !categories.length
                        ? $t("options.collections_download.loading")
                        : scanningCache && scanCacheTotal > 0
                          ? $t("options.collections_download.scanning_cache", {
                              done: scanCacheDone,
                              total: scanCacheTotal,
                            })
                          : scanningCache
                            ? $t("options.collections_download.waiting_for_catalog")
                            : $t("options.collections_download.loading")
                  }}
                </span>
              </div>
            </div>

            <div v-else class="opt-row opt-row--col">
              <div class="opt-download-list">
                <!-- Hinário Adventista (categoria especial) -->
                <div v-if="hymnalIds.length" class="opt-cat opt-cat--special">
                  <label class="opt-checkbox opt-cat-header">
                    <input
                      type="checkbox"
                      :checked="selectedHymnal"
                      :disabled="
                        downloading ||
                        preparing ||
                        scanningCache ||
                        saving ||
                        (!canRemoveMedia && cachedHymnalBaseline)
                      "
                      @change="onHymnalToggle(($event.target as HTMLInputElement).checked)"
                    />
                    <strong>{{ $t("options.collections_download.hymnal") }}</strong>
                    <small class="opt-download-count">
                      · {{ hymnalIds.length }} {{ $t("options.collections_download.songs") }}
                    </small>
                    <small
                      v-if="cachedHymnalBaseline"
                      class="opt-download-count"
                      :class="selectedHymnal ? 'opt-tag--ok' : 'opt-tag--remove'"
                    >
                      ·
                      {{
                        selectedHymnal
                          ? $t("options.collections_download.downloaded")
                          : $t("options.collections_download.will_remove")
                      }}
                    </small>
                    <small
                      v-if="partialHymnal && !cachedHymnalBaseline"
                      class="opt-download-count opt-tag--partial"
                    >
                      · {{ partialPercent(partialHymnal) }}
                    </small>
                  </label>
                  <div v-if="partialHymnal && !cachedHymnalBaseline" class="opt-partial">
                    <span class="opt-partial__info">
                      {{ $t("options.collections_download.partial_songs", partialHymnal) }}
                    </span>
                    <LjButton
                      size="sm"
                      :disabled="partialBusy"
                      @click="continuePartial({ hymnal: 'main' })"
                    >
                      {{ $t("options.collections_download.partial_continue") }}
                    </LjButton>
                    <LjButton
                      size="sm"
                      variant="danger"
                      :disabled="partialBusy || !canRemoveMedia"
                      @click="discardPartial({ hymnal: 'main' })"
                    >
                      {{ $t("options.collections_download.partial_discard") }}
                    </LjButton>
                  </div>
                </div>

                <!-- Hinário 1996 (visível apenas se habilitado nas opções de álbuns) -->
                <div
                  v-if="hymnal1996Enabled && hymnal1996Ids.length"
                  class="opt-cat opt-cat--special"
                >
                  <label class="opt-checkbox opt-cat-header">
                    <input
                      type="checkbox"
                      :checked="selectedHymnal1996"
                      :disabled="
                        downloading ||
                        preparing ||
                        scanningCache ||
                        saving ||
                        (!canRemoveMedia && cachedHymnal1996Baseline)
                      "
                      @change="onHymnal1996Toggle(($event.target as HTMLInputElement).checked)"
                    />
                    <strong>{{ $t("options.collections_download.hymnal_1996") }}</strong>
                    <small class="opt-download-count">
                      · {{ hymnal1996Ids.length }} {{ $t("options.collections_download.songs") }}
                    </small>
                    <small
                      v-if="cachedHymnal1996Baseline"
                      class="opt-download-count"
                      :class="selectedHymnal1996 ? 'opt-tag--ok' : 'opt-tag--remove'"
                    >
                      ·
                      {{
                        selectedHymnal1996
                          ? $t("options.collections_download.downloaded")
                          : $t("options.collections_download.will_remove")
                      }}
                    </small>
                    <small
                      v-if="partialHymnal1996 && !cachedHymnal1996Baseline"
                      class="opt-download-count opt-tag--partial"
                    >
                      · {{ partialPercent(partialHymnal1996) }}
                    </small>
                  </label>
                  <div v-if="partialHymnal1996 && !cachedHymnal1996Baseline" class="opt-partial">
                    <span class="opt-partial__info">
                      {{ $t("options.collections_download.partial_songs", partialHymnal1996) }}
                    </span>
                    <LjButton
                      size="sm"
                      :disabled="partialBusy"
                      @click="continuePartial({ hymnal: '1996' })"
                    >
                      {{ $t("options.collections_download.partial_continue") }}
                    </LjButton>
                    <LjButton
                      size="sm"
                      variant="danger"
                      :disabled="partialBusy || !canRemoveMedia"
                      @click="discardPartial({ hymnal: '1996' })"
                    >
                      {{ $t("options.collections_download.partial_discard") }}
                    </LjButton>
                  </div>
                </div>

                <!-- Coletâneas (categorias > albums) -->
                <div v-for="cat in categories" :key="cat.id_category" class="opt-cat">
                  <label class="opt-checkbox opt-cat-header">
                    <input
                      type="checkbox"
                      :checked="isCategoryFullySelected(cat)"
                      :indeterminate.prop="isCategoryPartiallySelected(cat)"
                      :disabled="
                        downloading ||
                        preparing ||
                        scanningCache ||
                        saving ||
                        (!canRemoveMedia && isCategoryFullyCached(cat))
                      "
                      @change="toggleCategory(cat, ($event.target as HTMLInputElement).checked)"
                    />
                    <strong>{{ cat.name }}</strong>
                    <small v-if="cat.albums" class="opt-download-count">
                      · {{ cat.albums.length }} {{ $t("options.collections_download.albums") }}
                    </small>
                  </label>

                  <div class="opt-cat-albums">
                    <template v-for="album in cat.albums || []" :key="album.id_album">
                      <label :id="`sync-album-${album.id_album}`" class="opt-checkbox opt-album">
                        <input
                          type="checkbox"
                          :checked="selectedAlbums.has(album.id_album)"
                          :disabled="
                            downloading ||
                            preparing ||
                            scanningCache ||
                            saving ||
                            (!canRemoveMedia && cachedAlbumsBaseline.has(album.id_album)) ||
                            classicAlbums.has(album.id_album)
                          "
                          @change="
                            toggleAlbum(album.id_album, ($event.target as HTMLInputElement).checked)
                          "
                        />
                        <span>{{ album.name }}</span>
                        <small v-if="album.subtitle" class="opt-download-count">
                          · {{ album.subtitle }}
                        </small>
                        <small v-if="classicAlbums.has(album.id_album)" class="opt-download-count">
                          · {{ $t("options.collections_download.from_classic") }}
                        </small>
                        <small
                          v-else-if="cachedAlbumsBaseline.has(album.id_album)"
                          class="opt-download-count"
                          :class="
                            selectedAlbums.has(album.id_album) ? 'opt-tag--ok' : 'opt-tag--remove'
                          "
                        >
                          ·
                          {{
                            selectedAlbums.has(album.id_album)
                              ? $t("options.collections_download.downloaded")
                              : $t("options.collections_download.will_remove")
                          }}
                        </small>
                        <small
                          v-if="
                            partialAlbums.has(album.id_album) &&
                            !cachedAlbumsBaseline.has(album.id_album)
                          "
                          class="opt-download-count opt-tag--partial"
                        >
                          · {{ partialPercent(partialAlbums.get(album.id_album)!) }}
                        </small>
                      </label>
                      <div
                        v-if="
                          partialAlbums.has(album.id_album) &&
                          !cachedAlbumsBaseline.has(album.id_album)
                        "
                        class="opt-partial opt-partial--album"
                      >
                        <span class="opt-partial__info">
                          {{
                            $t(
                              "options.collections_download.partial_songs",
                              partialAlbums.get(album.id_album)!
                            )
                          }}
                        </span>
                        <LjButton
                          size="sm"
                          :disabled="partialBusy"
                          @click="continuePartial({ album: album.id_album })"
                        >
                          {{ $t("options.collections_download.partial_continue") }}
                        </LjButton>
                        <LjButton
                          size="sm"
                          variant="danger"
                          :disabled="partialBusy || !canRemoveMedia"
                          @click="discardPartial({ album: album.id_album, name: album.name })"
                        >
                          {{ $t("options.collections_download.partial_discard") }}
                        </LjButton>
                      </div>
                    </template>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="opt-section-bottom">
            <ProgressBar
              v-if="preparing"
              class="opt-row opt-row--col"
              :done="prepareDone"
              :total="prepareTotal"
            >
              <template #label>
                {{
                  $t("options.collections_download.preparing", {
                    done: prepareDone,
                    total: prepareTotal,
                  })
                }}
              </template>
            </ProgressBar>

            <ProgressBar
              v-if="downloading"
              class="opt-row opt-row--col"
              :done="downloadedCount"
              :total="totalDownloads"
              :current="currentDownloadFile"
              :failed="failedDownloadCount"
              :completed-msg="completedMsg"
              show-cancel
              :cancel-label="$t('options.collections_download.cancel')"
              @cancel="sync.cancelDownloads()"
            >
              <template #label>
                {{
                  $t("options.collections_download.progress", {
                    done: downloadedCount,
                    total: totalDownloads,
                    percent: downloadPercent,
                  })
                }}
              </template>
              <template #failed>
                {{ $t("options.collections_download.failed", { n: failedDownloadCount }) }}
              </template>
            </ProgressBar>

            <!-- Fora da barra de progresso, o resultado sumia junto com ela: um
                 "Continuar" recusado ou com falhas voltava à tela sem dizer nada. -->
            <p
              v-if="completedMsg && !downloading && !preparing"
              class="opt-folder-path sinc-download-result"
              role="status"
            >
              {{ completedMsg }}
            </p>

            <p v-if="!ftpOk && !downloading && !preparing" class="opt-hint sinc-hint-gap">
              {{ $t("options.collections_download.no_connection_hint") }}
            </p>

            <div class="opt-folder-actions">
              <template v-if="!downloading && !preparing">
                <button
                  v-requires-network
                  type="button"
                  class="opt-btn opt-btn--primary"
                  :disabled="!hasPendingDownloads || saving || scanningCache"
                  @click="startDownloads"
                >
                  {{ $t("options.collections_download.start") }}
                </button>
                <button
                  v-if="hasPendingRemovals || saving"
                  type="button"
                  class="opt-btn opt-btn--danger"
                  :disabled="saving || scanningCache || !canRemoveMedia"
                  @click="confirmRemoval"
                >
                  <LjIcon :icon="ICONS.ACTIONS.DELETE_FILLED" size="14" />
                  {{
                    saving
                      ? $t("options.collections_download.saving")
                      : $t("options.collections_download.remove", { n: pendingRemovalCount })
                  }}
                </button>
              </template>
            </div>
          </div>
        </section>

        <!-- Bíblia -->
        <section
          v-if="abaIniciada('bible')"
          v-show="activeTab === 'bible'"
          class="opt-section lj-page-in"
        >
          <div class="opt-section-top">
            <p class="opt-hint">{{ $t("options.bible_download.download_hint") }}</p>

            <div v-if="bibleLoading" class="opt-row opt-row--col" style="padding: 16px 0">
              <LjProgress
                :indeterminate="!bundleAtivo || sync.bundlePercent.value === 0"
                :value="bundleAtivo ? sync.bundlePercent.value : 0"
              />
              <span class="opt-folder-path" style="margin-top: 8px">
                {{
                  bundleAtivo
                    ? $t("options.collections_download.bundle_running")
                    : $t("options.bible_download.loading")
                }}
              </span>
            </div>

            <template v-else>
              <div class="opt-folder-actions" style="margin-bottom: 8px">
                <button
                  type="button"
                  class="opt-btn opt-btn--small"
                  :disabled="bibleDownloading || bibleLoading"
                  @click="selectAllBibles"
                >
                  {{ $t("options.bible_download.select_all") }}
                </button>
                <button
                  type="button"
                  class="opt-btn opt-btn--small"
                  :disabled="bibleDownloading || bibleLoading"
                  @click="deselectAllBibles"
                >
                  {{ $t("options.bible_download.clear") }}
                </button>
                <button
                  type="button"
                  class="opt-btn opt-btn--small"
                  :disabled="bibleLoading"
                  @click="refreshBibleVersions"
                >
                  {{ $t("options.bible_download.refresh") }}
                </button>
              </div>
            </template>
          </div>

          <div v-if="!bibleLoading" class="opt-download-scroll">
            <div class="opt-download-list">
              <div v-for="ver in bibleVersions" :key="ver.id_bible_version" class="opt-cat">
                <label class="opt-checkbox opt-cat-header">
                  <input
                    type="checkbox"
                    :checked="selectedBibles.has(ver.id_bible_version)"
                    :disabled="bibleDownloading"
                    @change="
                      toggleBibleVersion(
                        ver.id_bible_version,
                        ($event.target as HTMLInputElement).checked
                      )
                    "
                  />
                  <strong>{{ ver.name }}</strong>
                  <small v-if="ver.abbreviation" class="opt-download-count">
                    · {{ ver.abbreviation }}
                  </small>
                  <small
                    v-if="partialBibles.get(ver.id_bible_version)"
                    class="opt-download-count opt-tag--partial"
                  >
                    · {{ partialPercent(partialBibles.get(ver.id_bible_version)!) }}
                  </small>
                </label>

                <div v-if="partialBibles.get(ver.id_bible_version)" class="opt-partial">
                  <span class="opt-partial__info">
                    {{
                      $t(
                        "options.collections_download.partial_files",
                        partialBibles.get(ver.id_bible_version)!
                      )
                    }}
                  </span>
                  <LjButton
                    size="sm"
                    :disabled="biblePartialBusy"
                    @click="continueBiblePartial(ver.id_bible_version)"
                  >
                    {{ $t("options.collections_download.partial_continue") }}
                  </LjButton>
                  <LjButton
                    size="sm"
                    variant="danger"
                    :disabled="biblePartialBusy"
                    @click="discardBiblePartial(ver)"
                  >
                    {{ $t("options.collections_download.partial_discard") }}
                  </LjButton>
                </div>
              </div>
            </div>
          </div>

          <div class="opt-section-bottom">
            <ProgressBar
              v-if="bibleDownloading"
              class="opt-row opt-row--col"
              :done="bibleDone"
              :total="bibleTotal"
              :current="
                bibleCurrentFile
                  ? formatBibleDownloadDetail(bibleCurrentFile, undefined, bibleVersions)
                  : null
              "
              :completed-msg="bibleCompletedMsg"
              show-cancel
              :cancel-label="$t('options.bible_download.cancel')"
              @cancel="sync.cancelDownloads()"
            >
              <template #label>
                {{
                  sync.bundleInstalling.value
                    ? $t("modules.bible.bundle_downloading")
                    : $t("options.bible_download.downloading", {
                        done: bibleDone,
                        total: bibleTotal,
                      })
                }}
              </template>
            </ProgressBar>

            <div class="opt-folder-actions">
              <button
                v-if="!bibleDownloading"
                type="button"
                class="opt-btn opt-btn--primary"
                :disabled="!bibleHasPendingDownloads"
                @click="downloadBibleVersions"
              >
                {{ $t("options.bible_download.download") }}
              </button>
              <button
                v-if="bibleHasPendingRemovals || bibleSaving"
                type="button"
                class="opt-btn opt-btn--danger"
                :disabled="bibleSaving || bibleDownloading"
                @click="confirmBibleRemoval"
              >
                <LjIcon :icon="ICONS.ACTIONS.DELETE_FILLED" size="14" />
                {{
                  bibleSaving
                    ? $t("options.bible_download.saving")
                    : $t("options.bible_download.remove", { n: biblePendingRemovalCount })
                }}
              </button>
            </div>
          </div>
        </section>

        <!-- Armazenamento no navegador/PWA: o acervo fica no Cache Storage -->
        <section
          v-if="abaIniciada('web_storage')"
          v-show="activeTab === 'web_storage'"
          class="opt-section lj-page-in"
        >
          <p class="opt-hint">{{ $t("options.storage.web.hint") }}</p>
          <div class="opt-stats">
            <div class="opt-stat">
              <span class="opt-stat-label">{{ $t("options.storage.web.used") }}</span>
              <span class="opt-stat-value">{{ sync.humanSize(webUsage?.usage) }}</span>
            </div>
            <div class="opt-stat">
              <span class="opt-stat-label">{{ $t("options.storage.web.quota") }}</span>
              <span class="opt-stat-value">{{ sync.humanSize(webUsage?.quota) }}</span>
            </div>
            <div class="opt-stat">
              <span class="opt-stat-label">{{ $t("options.storage.web.protected") }}</span>
              <span class="opt-stat-value">
                {{
                  webUsage?.persisted
                    ? $t("options.storage.web.protected_yes")
                    : $t("options.storage.web.protected_no")
                }}
              </span>
            </div>
          </div>
          <p v-if="webUsage && !webUsage.persisted" class="opt-hint opt-hint--warn">
            {{ $t("options.storage.web.protected_hint") }}
          </p>
          <div class="opt-actions">
            <button
              v-if="webUsage && !webUsage.persisted"
              type="button"
              class="opt-btn"
              @click="protectStorage"
            >
              <LjIcon :icon="ICONS.UI.HARDDISK" size="14" />
              {{ $t("options.storage.web.protect") }}
            </button>
            <button
              v-if="canOfferInstall"
              type="button"
              class="opt-btn"
              @click="openInstallGuide('storage')"
            >
              <LjIcon :icon="ICONS.UI.INSTALL" size="14" />
              {{ $t("shell.pwa_install.protected_install") }}
            </button>
            <button type="button" class="opt-btn opt-btn--danger" @click="clearFiles">
              <LjIcon :icon="ICONS.ACTIONS.DELETE_FILLED" size="14" />
              {{ $t("options.storage.clear_files") }}
            </button>
            <button type="button" class="opt-btn" @click="loadWebUsage">
              <LjIcon :icon="ICONS.ACTIONS.REFRESH" size="14" />
              {{ $t("options.storage.refresh") }}
            </button>
          </div>
        </section>

        <!-- Armazenamento -->
        <section
          v-if="abaIniciada('storage')"
          v-show="activeTab === 'storage'"
          class="opt-section lj-page-in sinc-storage"
        >
          <StorageLocations class="sinc-storage-locations" @changed="onStorageLocationsChanged" />

          <div class="opt-stats">
            <div class="opt-stat">
              <span class="opt-stat-label">{{ $t("options.storage.media_size") }}</span>
              <span class="opt-stat-value">
                {{ sync.humanSize(storageStats?.files?.bytes) }}
                <small>
                  ({{
                    $t("options.storage.file_count", { count: storageStats?.files?.count || 0 })
                  }})
                </small>
              </span>
            </div>
            <div class="opt-stat">
              <span class="opt-stat-label">{{ $t("options.storage.library_size") }}</span>
              <span class="opt-stat-value">
                {{ sync.humanSize(storageStats?.library?.bytes) }}
                <small>
                  ({{
                    $t("options.storage.file_count", { count: storageStats?.library?.count || 0 })
                  }})
                </small>
              </span>
            </div>
            <div class="opt-stat">
              <span class="opt-stat-label">{{ $t("options.storage.videos_folder") }}</span>
              <span class="opt-stat-value">
                {{ sync.humanSize(storageStats?.videos?.bytes) }}
                <small>
                  ({{
                    $t("options.storage.file_count", { count: storageStats?.videos?.count || 0 })
                  }})
                </small>
              </span>
            </div>
            <div class="opt-stat">
              <span class="opt-stat-label">{{ $t("options.storage.canva_size") }}</span>
              <span class="opt-stat-value">
                {{ sync.humanSize(storageStats?.canva?.bytes) }}
                <small>({{ storageStats?.canva?.count || 0 }} arq.)</small>
              </span>
            </div>
            <div class="opt-stat">
              <span class="opt-stat-label">{{ $t("options.storage.catalog_size") }}</span>
              <span class="opt-stat-value">
                {{ sync.humanSize(storageStats?.music?.bytes) }}
                <small>
                  ({{
                    $t("options.storage.file_count", { count: storageStats?.music?.count || 0 })
                  }})
                </small>
              </span>
            </div>
            <div class="opt-stat">
              <span class="opt-stat-label">{{ $t("options.storage.cache_size") }}</span>
              <span class="opt-stat-value">
                {{ sync.humanSize(storageStats?.json?.bytes) }}
                <small>
                  ({{
                    $t("options.storage.file_count", { count: storageStats?.json?.count || 0 })
                  }})
                </small>
              </span>
            </div>
            <div class="opt-stat">
              <span class="opt-stat-label">{{ $t("options.storage.bible_size") }}</span>
              <span class="opt-stat-value">
                {{ sync.humanSize(storageStats?.bible?.bytes) }}
                <small>
                  ({{
                    $t("options.storage.file_count", { count: storageStats?.bible?.count || 0 })
                  }})
                </small>
              </span>
            </div>
            <div class="opt-stat">
              <span class="opt-stat-label">{{ $t("options.storage.libras_size") }}</span>
              <span class="opt-stat-value">
                {{ sync.humanSize(librasStats?.total_bytes) }}
                <small>({{ $t("options.storage.file_count", { count: librasFileCount }) }})</small>
              </span>
            </div>
            <div class="opt-stat opt-stat--total">
              <span class="opt-stat-label">{{ $t("options.storage.total") }}</span>
              <span class="opt-stat-value">{{ sync.humanSize(totalStorageBytes) }}</span>
            </div>
          </div>

          <div class="opt-row">
            <div>
              <span class="opt-label">{{ $t("options.storage.prune_library") }}</span>
              <p class="opt-hint">{{ $t("options.storage.prune_library_hint") }}</p>
            </div>
            <LjButton size="sm" :disabled="pruningLibrary" @click="pruneLibrary">
              {{ $t("options.storage.prune_library_action") }}
            </LjButton>
          </div>

          <div class="opt-row">
            <LjCheckbox
              :model-value="autoCache"
              :label="$t('options.storage.auto_cache')"
              @update:model-value="toggleAutoCache"
            />
          </div>
          <p class="opt-hint">{{ $t("options.storage.auto_cache_hint") }}</p>

          <div class="opt-row">
            <label class="opt-label" for="opt-quota">{{ $t("options.storage.quota") }}</label>
            <LjSelect
              id="opt-quota"
              :model-value="quotaGb"
              :items="quotaOptions"
              :disabled="!canMaintainMedia"
              @update:model-value="setQuotaGb(Number($event))"
            />
          </div>
          <p v-if="canMaintainMedia || mediaMaintenanceHint" class="opt-hint">
            {{ mediaMaintenanceHint || $t("options.storage.quota_hint") }}
          </p>

          <div class="opt-actions">
            <button type="button" class="opt-btn" @click="clearDbCache">
              <LjIcon :icon="ICONS.ACTIONS.DATABASE_REMOVE" size="14" />
              {{ $t("options.storage.clear_cache") }}
            </button>
            <button
              type="button"
              class="opt-btn opt-btn--danger"
              :disabled="!canMaintainMedia"
              @click="clearFiles"
            >
              <LjIcon :icon="ICONS.ACTIONS.DELETE_FILLED" size="14" />
              {{ $t("options.storage.clear_files") }}
            </button>
            <button
              v-if="Platform.isDesktop"
              type="button"
              class="opt-btn"
              :disabled="!storageStats?.canva?.count"
              @click="clearCanvaCache"
            >
              <LjIcon :icon="ICONS.UI.FILE_PDF" size="14" />
              {{ $t("options.storage.clear_canva") }}
            </button>
            <button type="button" class="opt-btn" :disabled="loading" @click="reloadStats">
              <LjIcon :icon="ICONS.ACTIONS.REFRESH" size="14" />
              {{ $t("options.storage.refresh") }}
            </button>
            <button
              v-if="Platform.isDesktop"
              type="button"
              class="opt-btn"
              :disabled="restoringDb || sync.bundleInstalling.value"
              @click="restoreDatabase"
            >
              <LjIcon :icon="ICONS.ACTIONS.DATABASE_REFRESH" size="14" />
              {{ $t("options.storage.restore_db") }}
            </button>
          </div>
          <div v-if="sync.bundleInstalling.value" class="sinc-block-gap">
            <LjProgress
              :value="bundleDownloadPercent"
              :indeterminate="bundleDownloadPercent === 0"
            />
            <div v-if="bundleDownloadDetail" class="opt-hint sinc-detail-gap">
              {{ bundleDownloadDetail }}
            </div>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import type { BibleVersion } from "@/types/Bible";
import { useNavDirection } from "@/composables/useNavDirection";
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import Platform from "@/helpers/Platform";
import StorageLocations from "@/components/StorageLocations.vue";
import { pendingSyncAlbum } from "@/helpers/SyncIntent";
import $userdata from "@/helpers/UserData";
import $alert from "@/helpers/Alert";
import { clearDatabaseCache } from "@/helpers/DatabaseCache";
import { KEYS, moduleShowInMainMenu } from "@/constants/UserDataKeys";
import { ICONS } from "@/config/Icons";
import { LjButton, LjCheckbox, LjIcon, LjProgress, LjSelect, LjTabs } from "@/components/ui";
import type { LjTab } from "@/components/ui";
import {
  useSyncManager,
  CatalogIncompleteError,
  type PartialProgress,
} from "@/composables/useSyncManager";
import { useAppInstall } from "@/composables/useAppInstall";
import { requestPersistence, webStorageUsage, type WebStorageUsage } from "@/helpers/WebFileStore";
import { useBackgroundTasks } from "@/composables/useBackgroundTasks";
import { pruneOrphanLibraryFiles } from "@/helpers/LibraryMaintenance";
import {
  formatBackgroundTaskDetail,
  formatBibleDownloadDetail,
} from "@/helpers/BackgroundTaskDetail";
import { formatEta } from "@/helpers/Eta";
import ProgressBar from "@/components/ProgressBar.vue";
import $snackbar from "@/helpers/Snackbar";
import Libras from "@/helpers/Libras";

import type { LibrasCacheStats } from "@/types/Libras";

/* ---- Tipos ---- */

interface Category {
  id_category: number;
  name: string;
  order?: number;
  albums?: Array<{ id_album: number; name: string; subtitle?: string }>;
}

interface DiskUsage {
  bytes: number;
  fileCount: number;
  albumCount: number;
  hymnalCached: boolean;
}

interface StorageStats {
  library?: { bytes: number; count: number };
  dataDir?: string;
  dataDirIssue?: { reason: "unavailable" | "failed"; wanted?: string; message?: string } | null;
  restartRequired?: boolean;
  filesDir?: string;
  files?: { bytes: number; count: number };
  videos?: { bytes: number; count: number };
  canva?: { bytes: number; count: number };
  json?: { bytes: number; count: number };
  music?: { bytes: number; count: number };
  bible?: { bytes: number; count: number };
  total?: { bytes: number };
}

/* ---- Composable ---- */

const sync = useSyncManager();
const bgTasks = useBackgroundTasks();
const pruningLibrary = ref(false);

function findTask(id: string) {
  return bgTasks.tasks.value.find((t) => t.id === id && t.status === "running");
}

/**
 * O banco baixando neste momento, se estiver.
 *
 * A lista de coletâneas desta tela é montada a partir do banco. Enquanto ele
 * não chega, ela aparece sem nada para marcar e o uso em disco zerado — o que
 * se parece exatamente com "não há nada para baixar" em vez de "ainda estou
 * buscando". O id é o mesmo que `useSyncManager` registra ao instalar o bundle.
 */
const bundleEmDownload = computed(() => findTask("db-bundle"));
const bundleEta = computed(() => {
  const seconds = bundleEmDownload.value?.etaSeconds;
  return seconds == null ? "" : t("shell.background_tasks.eta", { time: formatEta(seconds) });
});

/* ---- Estado ---- */

const isDesktop = computed<boolean>(() => Platform.isDesktop);
const mediaAccess = ref<{ writable: boolean; shared: boolean } | null>(null);
const mediaAccounts = ref<StorageLocations["mediaAccounts"]>(null);
// Exclusão escolhida pelo operador exige escrita; limpeza geral/automática
// continua indisponível quando o acervo é compartilhado.
const canRemoveMedia = computed(() => !isDesktop.value || mediaAccess.value?.writable === true);
const canMaintainMedia = computed(
  () => !isDesktop.value || (mediaAccess.value?.writable === true && !mediaAccess.value.shared)
);
const mediaMaintenanceHint = computed(() => {
  if (!isDesktop.value || !mediaAccess.value) return "";
  if (mediaAccess.value.shared) return t("options.storage.shared_hint");
  return mediaAccess.value.writable ? "" : t("options.storage.read_only_hint");
});
// Web/PWA baixa para o Cache Storage pelo mesmo contrato do desktop; só Bíblia,
// armazenamento em pasta e versão clássica são exclusivos do Electron.
const canDownload = computed<boolean>(() => !!Platform.download && !!Platform.storage?.checkLocal);
const { t, locale } = useI18n();

const ftpChecking = computed(() => sync.ftpChecking.value);
const ftpOk = computed(() => sync.ftpOk.value);
const ftpError = computed(() => sync.ftpError.value);

const startupCheckOnBoot = ref<boolean>(
  $userdata.get<boolean>(KEYS.OPTIONS.SKIP_STARTUP_CHECK, false) !== true
);

const loadingCategories = ref<boolean>(false);
const scanningCache = ref<boolean>(false);
const scanCacheDone = ref<number>(0);
const scanCacheTotal = ref<number>(0);
const categories = ref<Category[]>([]);
const hymnalIds = ref<number[]>([]);
const hymnal1996Ids = ref<number[]>([]);
const hymnal1996Enabled = ref<boolean>(false);
const catalogTimestamp = ref<string | null>(null);
const selectedAlbums = ref<Set<number>>(new Set());
const selectedHymnal = ref<boolean>(false);
const selectedHymnal1996 = ref<boolean>(false);
const cachedAlbumsBaseline = ref<Set<number>>(new Set());
/** Coleções com parte dos arquivos no disco: oferecem continuar ou apagar. */
const partialAlbums = ref<Map<number, PartialProgress>>(new Map());
const partialHymnal = ref<PartialProgress | null>(null);
const partialHymnal1996 = ref<PartialProgress | null>(null);
/**
 * Álbuns que estão completos porque o acervo da versão clássica os tem. Ficam
 * fora do baseline de remoção: desmarcar não apagaria nada — a pasta é de outro
 * programa — e o álbum voltaria marcado na próxima verificação.
 */
const classicAlbums = ref<Set<number>>(new Set());
const cachedHymnalBaseline = ref<boolean>(false);
const cachedHymnal1996Baseline = ref<boolean>(false);

const activeTab = ref<string>("collections");
const quotaOptions = computed(() => [
  { value: 0, label: t("options.storage.no_limit") },
  { value: 1, label: "1 GB" },
  { value: 2, label: "2 GB" },
  { value: 5, label: "5 GB" },
  { value: 10, label: "10 GB" },
  { value: 20, label: "20 GB" },
  { value: 50, label: "50 GB" },
]);
// De que lado o painel novo entra: pela posição da aba (`.lj-page-in`, ui.css).
const tabDirection = useNavDirection(
  () => activeTab.value,
  () => abas.value.map((aba) => aba.value)
);

const abas = computed<LjTab[]>(() => [
  {
    value: "collections",
    label: t("options.collections_download.title"),
    icon: ICONS.CUSTOM.LJA_COLOR,
  },
  ...(isDesktop.value
    ? [
        { value: "bible", label: t("options.bible_download.title"), icon: ICONS.BIBLE.BIBLE },
        { value: "storage", label: t("options.storage.title"), icon: ICONS.UI.HARDDISK },
      ]
    : [{ value: "web_storage", label: t("options.storage.title"), icon: ICONS.UI.HARDDISK }]),
]);

// Mesma economia do v-window-item: a aba só é montada na primeira vez que
// aparece e fica montada depois — a lista inteira de coletâneas não é
// construída enquanto o operador está noutra aba, e o que ele já rolou
// continua onde estava quando ele volta.
const abasIniciadas = ref(new Set<string>([activeTab.value]));

function abaIniciada(aba: string): boolean {
  return abasIniciadas.value.has(aba);
}

watch(activeTab, (aba) => {
  if (!abasIniciadas.value.has(aba)) abasIniciadas.value = new Set(abasIniciadas.value).add(aba);
  void refreshMediaAccess();
});

// O scan atualiza o progresso no composable a cada lote. Espelhar essa ref
// aqui evita que a tela fique parada em "0/0" durante a primeira consulta.
watch(
  () => sync.scanProgress.value,
  (progress) => {
    scanCacheDone.value = progress.done;
    scanCacheTotal.value = progress.total;
  },
  { immediate: true }
);

// Bíblia — download de versões
const bibleVersions = ref<BibleVersion[]>([]);
const selectedBibles = ref<Set<number>>(new Set());
const bibleLoading = ref<boolean>(false);
const bibleDownloadedBaseline = ref<Set<number>>(new Set());
/** Versões baixadas pela metade: capítulos presentes de quantos existem. */
const partialBibles = ref<Map<number, { have: number; total: number }>>(new Map());
const bibleSaving = ref<boolean>(false);

const saving = ref<boolean>(false);
const diskUsageLoading = ref<boolean>(false);
const diskUsage = ref<DiskUsage>({ bytes: 0, fileCount: 0, albumCount: 0, hymnalCached: false });
const preparing = ref<boolean>(false);
const prepareDone = ref<number>(0);
const prepareTotal = ref<number>(0);

// Wrap refs do composable — lê de bgTasks se download está rodando em background
const downloading = computed(() => sync.downloading.value || !!findTask("sync-collections"));
const downloadedCount = computed(() => {
  const task = findTask("sync-collections");
  return task ? (task._done ?? 0) : sync.downloadProgress.value.done;
});
const failedDownloadCount = computed(() => {
  const task = findTask("sync-collections");
  return task ? (task._failed ?? 0) : sync.downloadFailedCount.value;
});
const totalDownloads = computed(() => {
  const task = findTask("sync-collections");
  return task ? (task._total ?? 0) : sync.downloadProgress.value.total;
});
const currentDownloadFile = computed(() => {
  const task = findTask("sync-collections");
  return task
    ? formatBackgroundTaskDetail(task.detail, t) || null
    : formatBackgroundTaskDetail(sync.downloadProgress.value.currentFile || null, t) || null;
});
const completedMsg = computed(() => sync.downloadCompletedMsg.value);

const bundleDownloadPercent = computed<number>(() => sync.bundlePercent.value);

/** Há um bundle descendo: é ele que a lista de coletâneas está esperando. */
const bundleAtivo = computed<boolean>(
  () => !!bundleEmDownload.value || sync.bundleInstalling.value
);

const bundleDownloadDetail = computed<string>(() => {
  const progress = sync.bundleProgress.value;
  if (!sync.bundleInstalling.value || progress.phase !== "download") return "";

  const received = progress.bytesReceived ?? progress.current ?? 0;
  if (received <= 0) return "";

  const total = progress.bytesTotal ?? 0;
  const rate = progress.bytesPerSecond ?? 0;

  if (total > 0) {
    return `${sync.humanSize(received)} / ${sync.humanSize(total)} · ${sync.humanSize(rate)}/s`;
  }

  return `${sync.humanSize(received)} baixados · ${sync.humanSize(rate)}/s`;
});

const bibleDownloading = computed(() => sync.bibleDownloading.value || !!findTask("sync-bible"));
const bibleDone = computed(() => {
  const task = findTask("sync-bible");
  return task ? (task._done ?? 0) : sync.bibleProgress.value.done;
});
const bibleTotal = computed(() => {
  const task = findTask("sync-bible");
  return task ? (task._total ?? 0) : sync.bibleProgress.value.total;
});
const bibleCurrentFile = computed(() => {
  const task = findTask("sync-bible");
  return task
    ? formatBackgroundTaskDetail(task.detail, t) || null
    : formatBackgroundTaskDetail(sync.bibleProgress.value.currentFile || null, t) || null;
});
const bibleCompletedMsg = computed(() => sync.bibleCompletedMsg.value);

const downloadProcessed = computed(() => downloadedCount.value + failedDownloadCount.value);
const downloadPercent = computed<number>(() =>
  totalDownloads.value > 0 ? Math.round((downloadProcessed.value / totalDownloads.value) * 100) : 0
);

// A caixa ao lado do selo só existe para detalhar uma falha — repetir
// "Conectado" nos dois lugares não diz nada.
const ftpErrorText = computed<string>(() =>
  !ftpChecking.value && !ftpOk.value && ftpError.value ? String(ftpError.value) : ""
);

/**
 * Há algo novo a baixar: um álbum marcado que ainda não está completo no disco.
 * Marcar e desmarcar uma coleção deixava só as já baixadas, e "Baixar" seguia
 * habilitado para uma rodada que não tinha nada a fazer.
 */
const hasPendingDownloads = computed<boolean>(() => {
  for (const id of selectedAlbums.value) {
    if (!cachedAlbumsBaseline.value.has(id) && !classicAlbums.value.has(id)) return true;
  }
  if (selectedHymnal.value && !cachedHymnalBaseline.value) return true;
  if (selectedHymnal1996.value && !cachedHymnal1996Baseline.value) return true;
  return false;
});

const hasPendingRemovals = computed<boolean>(() => {
  for (const id of cachedAlbumsBaseline.value) {
    if (!selectedAlbums.value.has(id)) return true;
  }
  if (cachedHymnalBaseline.value && !selectedHymnal.value) return true;
  if (cachedHymnal1996Baseline.value && !selectedHymnal1996.value) return true;
  return false;
});

const pendingRemovalCount = computed<number>(() => {
  let n = 0;
  for (const id of cachedAlbumsBaseline.value) if (!selectedAlbums.value.has(id)) n += 1;
  if (cachedHymnalBaseline.value && !selectedHymnal.value) n += 1;
  if (cachedHymnal1996Baseline.value && !selectedHymnal1996.value) n += 1;
  return n;
});

/** Versão marcada que ainda não está no disco. */
const bibleHasPendingDownloads = computed<boolean>(() => {
  for (const id of selectedBibles.value) {
    if (!bibleDownloadedBaseline.value.has(id)) return true;
  }
  return false;
});

const bibleHasPendingRemovals = computed<boolean>(() => {
  if (bibleDownloadedBaseline.value.size === 0) return false;
  for (const id of bibleDownloadedBaseline.value) {
    if (!selectedBibles.value.has(id)) return true;
  }
  return false;
});

const biblePendingRemovalCount = computed<number>(() => {
  let n = 0;
  for (const id of bibleDownloadedBaseline.value) {
    if (!selectedBibles.value.has(id)) n += 1;
  }
  return n;
});

const biblePartialBusy = computed(
  () => bibleDownloading.value || bibleSaving.value || bibleLoading.value
);

/* ---- Verificação inicial ---- */

function onStartupCheckOnBootChange(enabled: boolean): void {
  startupCheckOnBoot.value = enabled;
  $userdata.set(KEYS.OPTIONS.SKIP_STARTUP_CHECK, !enabled);
}

function openStartupCheck(): void {
  window.dispatchEvent(new CustomEvent("louvorja:open-startup-check"));
}

/* ---- Métodos de seleção (locais) ---- */

function isCategoryFullySelected(cat: Category): boolean {
  if (!cat.albums?.length) return false;
  return cat.albums.every((a) => selectedAlbums.value.has(a.id_album));
}

function isCategoryPartiallySelected(cat: Category): boolean {
  if (!cat.albums?.length) return false;
  const sel = cat.albums.filter((a) => selectedAlbums.value.has(a.id_album)).length;
  return sel > 0 && sel < cat.albums.length;
}

function isCategoryFullyCached(cat: Category): boolean {
  return (
    !!cat.albums?.length &&
    cat.albums.every((album) => cachedAlbumsBaseline.value.has(album.id_album))
  );
}

function toggleCategory(cat: Category, checked: boolean): void {
  cat.albums?.forEach((a) => {
    if (!checked && !canRemoveMedia.value && cachedAlbumsBaseline.value.has(a.id_album)) return;
    if (checked) selectedAlbums.value.add(a.id_album);
    else selectedAlbums.value.delete(a.id_album);
  });
  selectedAlbums.value = new Set(selectedAlbums.value);
}

function toggleAlbum(id: number, checked: boolean): void {
  if (!checked && !canRemoveMedia.value && cachedAlbumsBaseline.value.has(id)) return;
  if (checked) selectedAlbums.value.add(id);
  else selectedAlbums.value.delete(id);
  selectedAlbums.value = new Set(selectedAlbums.value);
}

function onHymnalToggle(checked: boolean): void {
  if (!checked && !canRemoveMedia.value && cachedHymnalBaseline.value) return;
  selectedHymnal.value = checked;
}

function onHymnal1996Toggle(checked: boolean): void {
  if (!checked && !canRemoveMedia.value && cachedHymnal1996Baseline.value) return;
  selectedHymnal1996.value = checked;
}

function toggleBibleVersion(id: number, checked: boolean): void {
  if (checked) selectedBibles.value.add(id);
  else selectedBibles.value.delete(id);
  selectedBibles.value = new Set(selectedBibles.value);
}

function selectAll(): void {
  const all = new Set<number>();
  categories.value.forEach((c) => c.albums?.forEach((a) => all.add(a.id_album)));
  selectedAlbums.value = all;
  if (hymnalIds.value.length) selectedHymnal.value = true;
  if (hymnal1996Ids.value.length) selectedHymnal1996.value = true;
}

function deselectAll(): void {
  selectedAlbums.value = canRemoveMedia.value
    ? new Set()
    : new Set([...cachedAlbumsBaseline.value, ...classicAlbums.value]);
  onHymnalToggle(false);
  onHymnal1996Toggle(false);
}

function selectAllBibles(): void {
  bibleVersions.value.forEach((v) => selectedBibles.value.add(v.id_bible_version));
  selectedBibles.value = new Set(selectedBibles.value);
}

function deselectAllBibles(): void {
  selectedBibles.value = new Set();
  $userdata.set(KEYS.STORAGE.BIBLE_DOWNLOADED_VERSIONS, []);
  bibleDownloadedBaseline.value = new Set();
}

/* ---- Catálogo e cache ---- */

async function loadCatalog({ fresh = false }: { fresh?: boolean } = {}): Promise<void> {
  loadingCategories.value = true;
  try {
    hymnal1996Enabled.value =
      $userdata.get<boolean>(moduleShowInMainMenu("hymnal_1996"), false) === true;
    const result = await sync.loadCatalog(locale.value, { fresh });
    categories.value = result.categories as Category[];
    hymnalIds.value = result.hymnalIds;
    hymnal1996Ids.value = result.hymnal1996Ids;
    catalogTimestamp.value = nowHHMM();
    await scanLocalCache({ force: fresh });
  } catch (e) {
    console.error("[Sincronizar] loadCatalog:", e);
  } finally {
    loadingCategories.value = false;
  }
}

async function refreshCatalog(): Promise<void> {
  await loadCatalog({ fresh: true });
}

async function scanLocalCache({ force = false }: { force?: boolean } = {}): Promise<void> {
  if (!Platform.storage?.checkLocal) return;
  scanningCache.value = true;
  scanCacheDone.value = 0;
  scanCacheTotal.value = 0;

  try {
    const result = await sync.scanCache(
      locale.value,
      categories.value,
      hymnalIds.value,
      hymnal1996Ids.value,
      { force }
    );

    selectedAlbums.value = result.cachedAlbums;
    classicAlbums.value = new Set(result.classicAlbums);
    selectedHymnal.value = result.hymnalCached;
    selectedHymnal1996.value = result.hymnal1996Cached;
    cachedAlbumsBaseline.value = new Set(
      [...result.cachedAlbums].filter((id) => !result.classicAlbums.has(id))
    );
    cachedHymnalBaseline.value = result.hymnalCached;
    cachedHymnal1996Baseline.value = result.hymnal1996Cached;
    partialAlbums.value = new Map(result.partialAlbums ?? []);
    partialHymnal.value = result.partialHymnal ?? null;
    partialHymnal1996.value = result.partialHymnal1996 ?? null;
    await refreshDiskUsage();
  } catch (e) {
    // A local permission/read error must not leave the pane disabled forever.
    console.error("[Sincronizar] scanLocalCache:", e);
  } finally {
    scanningCache.value = false;
  }
}

/* ---- Download de coleções ---- */

async function startDownloads(): Promise<void> {
  if (!Platform.download) return;
  if (!hasPendingDownloads.value) return;

  if (!sync.ftpOk.value) {
    await sync.checkFtp();
    if (!sync.ftpOk.value) {
      sync.downloadCompletedMsg.value =
        sync.ftpError.value || t("options.collections_download.disconnected");
      return;
    }
  }

  sync.downloadCompletedMsg.value = "";
  preparing.value = true;
  prepareDone.value = 0;
  prepareTotal.value = 0;

  let files: any[] = [];
  try {
    files = await sync.collectFiles(
      selectedAlbums.value,
      selectedHymnal.value,
      hymnalIds.value,
      selectedHymnal1996.value,
      hymnal1996Ids.value,
      (done, total) => {
        prepareDone.value = done;
        prepareTotal.value = total;
      }
    );
  } catch (e) {
    console.error("[Sincronizar] collectFiles:", e);
    preparing.value = false;
    sync.downloadCompletedMsg.value = t(
      e instanceof CatalogIncompleteError
        ? "options.collections_download.catalog_incomplete"
        : "options.collections_download.collect_failed"
    );
    return;
  }
  preparing.value = false;

  if (files.length === 0) {
    sync.downloadCompletedMsg.value = t("options.collections_download.no_files");
    return;
  }

  await sync.startDownloads(files, { source: "sync_menu" });
  await sync.waitForDownloadQueue();
  await scanLocalCache({ force: true });
}

/* ---- Salvar seleção (remover do disco) ---- */

async function confirmRemoval(): Promise<void> {
  await refreshMediaAccess();
  if (!canRemoveMedia.value) return;
  const ok = await $alert.confirm(
    withSharedWarning(
      t("options.collections_download.remove_confirm", { n: pendingRemovalCount.value })
    ),
    { confirmText: "options.collections_download.partial_discard", destructive: true }
  );
  if (ok) await saveSelection();
}

/**
 * Quem mais perde as músicas apagadas. Pasta compartilhada só com esta conta, e
 * com assinatura antiga o bastante, é tratada como privada: sem aviso.
 */
function withSharedWarning(question: string): string {
  if (!mediaAccess.value?.shared) return question;
  const accounts = mediaAccounts.value;
  const others = accounts?.others ?? [];
  if (others.length === 1) {
    const days = Math.max(
      0,
      Math.floor((Date.now() - Date.parse(others[0].lastSeen)) / 86_400_000)
    );
    const when =
      days === 0
        ? t("options.collections_download.shared_when_today")
        : days === 1
          ? t("options.collections_download.shared_when_yesterday")
          : t("options.collections_download.shared_when_days", { n: days });
    return `${question} ${t("options.collections_download.shared_one", { name: others[0].name, when })}`;
  }
  if (others.length > 1) {
    const names = others.map((account) => `"${account.name}"`).join(", ");
    return `${question} ${t("options.collections_download.shared_many", { names })}`;
  }
  if (accounts?.known && accounts.settled) return question;
  return `${question} ${t("options.collections_download.shared_unknown")}`;
}

async function saveSelection(): Promise<void> {
  if (!canRemoveMedia.value || !hasPendingRemovals.value || !Platform.storage?.removeFiles) return;

  saving.value = true;
  let removedAlbums = 0;
  let removedHymnal = false;
  let removedHymnal1996 = false;

  try {
    const albumsToRemove = [...cachedAlbumsBaseline.value].filter(
      (id) => !selectedAlbums.value.has(id)
    );

    for (const id of albumsToRemove) {
      const files = await sync.collectAlbumFileList(id, { localOnly: true });
      await sync.removeFilesFromCache(files);
      cachedAlbumsBaseline.value.delete(id);
      removedAlbums += 1;
    }
    cachedAlbumsBaseline.value = new Set(cachedAlbumsBaseline.value);

    if (cachedHymnalBaseline.value && !selectedHymnal.value) {
      const files = await sync.collectHymnalFileList(hymnalIds.value, { localOnly: true });
      await sync.removeFilesFromCache(files);
      cachedHymnalBaseline.value = false;
      removedHymnal = true;
    }

    if (cachedHymnal1996Baseline.value && !selectedHymnal1996.value) {
      const files = await sync.collectHymnalFileList(hymnal1996Ids.value, { localOnly: true });
      await sync.removeFilesFromCache(files);
      cachedHymnal1996Baseline.value = false;
      removedHymnal1996 = true;
    }

    if (removedAlbums > 0 && (removedHymnal || removedHymnal1996)) {
      sync.downloadCompletedMsg.value = t("options.collections_download.save_done_both", {
        n: removedAlbums,
      });
    } else if (removedAlbums > 0) {
      sync.downloadCompletedMsg.value = t("options.collections_download.save_done_albums", {
        n: removedAlbums,
      });
    } else if (removedHymnal || removedHymnal1996) {
      sync.downloadCompletedMsg.value = t("options.collections_download.save_done_hymnal");
    } else {
      sync.downloadCompletedMsg.value = t("options.collections_download.save_nothing");
    }
    await refreshDiskUsage();
  } catch (e) {
    console.error("[Sincronizar] saveSelection:", e);
    sync.downloadCompletedMsg.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
}

/* ---- Coleções baixadas pela metade: continuar ou apagar ---- */

type PartialTarget = { album?: number; name?: string; hymnal?: "main" | "1996" };

/** Barra, scan e remoção ocupados: os botões ficam parados em vez de disputar. */
const partialBusy = computed(
  () => downloading.value || preparing.value || scanningCache.value || saving.value
);

/**
 * Nunca mostra 100% para algo incompleto (199 de 200 arredondaria para 100), nem
 * 0% para o que já começou: áudios sem nenhuma música completa ainda são 1%.
 */
function partialPercent(progress: PartialProgress): string {
  const raw = progress.total > 0 ? (progress.have / progress.total) * 100 : 0;
  const percent = Math.max(1, Math.min(99, Math.floor(raw)));
  return t("options.collections_download.partial", { percent });
}

async function filesOfPartial(target: PartialTarget, localOnly = false): Promise<any[]> {
  if (target.album !== undefined) return sync.collectAlbumFileList(target.album, { localOnly });
  const ids = target.hymnal === "1996" ? hymnal1996Ids.value : hymnalIds.value;
  return sync.collectHymnalFileList(ids, { localOnly });
}

/** Baixa só o que falta: o que já está no disco é reconhecido e pulado. */
async function continuePartial(target: PartialTarget): Promise<void> {
  if (!Platform.download || partialBusy.value) return;
  if (!sync.ftpOk.value) {
    await sync.checkFtp();
    if (!sync.ftpOk.value) {
      sync.downloadCompletedMsg.value =
        sync.ftpError.value || t("options.collections_download.disconnected");
      return;
    }
  }
  sync.downloadCompletedMsg.value = "";
  preparing.value = true;
  let files: any[] = [];
  try {
    files = await filesOfPartial(target);
  } catch (e) {
    console.error("[Sincronizar] continuePartial:", e);
    sync.downloadCompletedMsg.value = t(
      e instanceof CatalogIncompleteError
        ? "options.collections_download.catalog_incomplete"
        : "options.collections_download.collect_failed"
    );
    return;
  } finally {
    preparing.value = false;
  }
  if (files.length === 0) {
    sync.downloadCompletedMsg.value = t("options.collections_download.no_files");
    return;
  }

  await sync.startDownloads(files, { source: "sync_continue" });
  await sync.waitForDownloadQueue();
  await scanLocalCache({ force: true });
}

/** Apaga o que chegou do disco, depois de confirmar. Não mexe em outras coleções. */
async function discardPartial(target: PartialTarget): Promise<void> {
  await refreshMediaAccess();
  if (!canRemoveMedia.value) return;
  if (partialBusy.value || !Platform.storage?.removeFiles) return;
  const progress =
    target.album !== undefined
      ? partialAlbums.value.get(target.album)
      : target.hymnal === "1996"
        ? partialHymnal1996.value
        : partialHymnal.value;
  const name =
    target.name ??
    t(
      target.hymnal === "1996"
        ? "options.collections_download.hymnal_1996"
        : "options.collections_download.hymnal"
    );
  const ok = await $alert.confirm(
    withSharedWarning(
      t("options.collections_download.partial_discard_songs_confirm", {
        n: progress?.have ?? 0,
        name,
      })
    ),
    { confirmText: "options.collections_download.partial_discard", destructive: true }
  );
  if (!ok) return;

  saving.value = true;
  try {
    const files = await filesOfPartial(target, true);
    await sync.removeFilesFromCache(files);
    sync.downloadCompletedMsg.value = t("options.collections_download.partial_discarded", {
      name,
    });
    await refreshDiskUsage();
  } catch (e) {
    console.error("[Sincronizar] discardPartial:", e);
    sync.downloadCompletedMsg.value = (e as Error).message;
  } finally {
    saving.value = false;
  }
  await scanLocalCache({ force: true });
}

/* ---- Bíblia ---- */

async function loadBibleVersions(): Promise<void> {
  bibleLoading.value = true;
  try {
    const result = await sync.loadBibleVersions(locale.value);
    bibleVersions.value = result.versions;

    await loadBibleStatuses();
  } catch (e) {
    console.error("[Sincronizar] loadBibleVersions:", e);
  } finally {
    bibleLoading.value = false;
  }
}

/**
 * Relê o disco e separa o que está completo do que ficou pela metade.
 * É a única fonte da seleção/baseline — cancelar um download não pode mais
 * marcar versões incompletas como baixadas.
 */
async function loadBibleStatuses(): Promise<void> {
  const status = await sync.scanBibleVersionsStatus(bibleVersions.value, locale.value);
  const complete = new Set(status.complete);
  selectedBibles.value = complete;
  bibleDownloadedBaseline.value = new Set(complete);
  partialBibles.value = status.partial;
}

async function refreshBibleVersions(): Promise<void> {
  bibleLoading.value = true;
  try {
    const result = await sync.loadBibleVersions(locale.value);
    bibleVersions.value = result.versions;

    await loadBibleStatuses();
  } catch (e) {
    console.error("[Sincronizar] refreshBibleVersions:", e);
  } finally {
    bibleLoading.value = false;
  }
}

// O bundle termina de instalar em segundo plano (ou a Bíblia muda em outra tela)
// depois que esta aba já leu o disco: sem reler, as versões ficavam todas
// desmarcadas mesmo com a Bíblia inteira instalada.
watch(
  () => sync.bibleRevision.value,
  () => {
    if (bibleLoading.value || bibleSaving.value || bibleDownloading.value) return;
    // Não atropela uma seleção que o operador está montando.
    const untouched =
      selectedBibles.value.size === bibleDownloadedBaseline.value.size &&
      [...selectedBibles.value].every((id) => bibleDownloadedBaseline.value.has(id));
    if (untouched) void loadBibleVersions();
  }
);

async function downloadBibleVersions(): Promise<void> {
  if (selectedBibles.value.size === 0 || !bibleHasPendingDownloads.value) return;
  const done = await sync.downloadBibleVersions(
    [...selectedBibles.value],
    bibleVersions.value,
    locale.value
  );
  /* Cancelado ou parcial: o disco é a verdade — nada de assumir a seleção. */
  await loadBibleStatuses();
  sync.bibleCompletedMsg.value = t("options.bible_download.completed", { downloaded: done });
}

/** Retoma uma versão incompleta; o download já pula os capítulos presentes. */
async function continueBiblePartial(versionId: number): Promise<void> {
  if (biblePartialBusy.value) return;
  await sync.downloadBibleVersions([versionId], bibleVersions.value, locale.value);
  await loadBibleStatuses();
}

/** Apaga os capítulos já baixados de uma versão incompleta. */
async function discardBiblePartial(ver: BibleVersion): Promise<void> {
  if (biblePartialBusy.value) return;
  const progresso = partialBibles.value.get(ver.id_bible_version);
  const ok = await $alert.confirm(
    t("options.collections_download.partial_discard_confirm", {
      n: progresso?.have ?? 0,
      name: ver.name,
    })
  );
  if (!ok) return;
  await sync.saveBibleSelectionToDisk([ver.id_bible_version]);
  const restantes = (
    $userdata.get<number[]>(KEYS.STORAGE.BIBLE_DOWNLOADED_VERSIONS, []) || []
  ).filter((id) => id !== ver.id_bible_version);
  $userdata.set(KEYS.STORAGE.BIBLE_DOWNLOADED_VERSIONS, restantes);
  await loadBibleStatuses();
}

async function confirmBibleRemoval(): Promise<void> {
  if (!bibleHasPendingRemovals.value) return;
  const ok = await $alert.confirm(
    t("options.bible_download.remove_confirm", { n: biblePendingRemovalCount.value })
  );
  if (ok) await saveBibleSelection();
}

async function saveBibleSelection(): Promise<void> {
  if (!bibleHasPendingRemovals.value) return;

  bibleSaving.value = true;
  try {
    const toRemove = [...bibleDownloadedBaseline.value].filter(
      (id) => !selectedBibles.value.has(id)
    );
    await sync.saveBibleSelectionToDisk(toRemove);
    await loadBibleStatuses();
    $userdata.set(KEYS.STORAGE.BIBLE_DOWNLOADED_VERSIONS, [...bibleDownloadedBaseline.value]);
    sync.bibleCompletedMsg.value = t("options.bible_download.save_done", { n: toRemove.length });
  } catch (e) {
    console.error("[Sincronizar] saveBibleSelection:", e);
    sync.bibleCompletedMsg.value = (e as Error).message;
  } finally {
    bibleSaving.value = false;
  }
}

/* ---- Storage ---- */

const storageStats = ref<StorageStats | null>(null);
const librasStats = ref<LibrasCacheStats | null>(null);
const loading = ref<boolean>(false);

const librasFileCount = computed<number>(
  () => (librasStats.value?.total_entries || 0) + (librasStats.value?.bundles_count || 0)
);

const totalStorageBytes = computed<number>(
  () => (storageStats.value?.total?.bytes || 0) + (librasStats.value?.total_bytes || 0)
);

const autoCache = computed({
  get: (): boolean => $userdata.get(KEYS.OPTIONS.AUTO_CACHE_MEDIA, true) === true,
  set: (v: boolean) => $userdata.set(KEYS.OPTIONS.AUTO_CACHE_MEDIA, !!v),
});

const quotaGb = computed({
  get: (): number => Number($userdata.get(KEYS.OPTIONS.STORAGE_QUOTA_GB, 0)) || 0,
  set: (v: number) => $userdata.set(KEYS.OPTIONS.STORAGE_QUOTA_GB, Number(v) || 0),
});

async function refreshMediaAccess(): Promise<void> {
  if (!isDesktop.value) return;
  try {
    const locations = await Platform.api?.storage.locations();
    mediaAccess.value = locations?.access?.media ?? null;
    mediaAccounts.value = locations?.mediaAccounts ?? null;
  } catch (error) {
    mediaAccess.value = null;
    mediaAccounts.value = null;
    console.warn("[Sincronizar] storage.locations falhou:", error);
  }
}

async function pruneLibrary(): Promise<void> {
  if (pruningLibrary.value) return;
  $alert.yesno(
    {
      title: t("options.storage.prune_library"),
      text: t("options.storage.prune_library_confirm"),
      translate: false,
    },
    async (btn?: string) => {
      if (btn !== "yes") return;
      pruningLibrary.value = true;
      try {
        const removed = await pruneOrphanLibraryFiles();
        $alert.info({
          title: t("options.storage.prune_library"),
          text: t("options.storage.prune_library_done", { count: removed }),
          translate: false,
        });
        await reloadStats();
      } catch (error) {
        console.error("[Sincronizar] prune da biblioteca falhou:", error);
        $alert.error({
          title: t("options.storage.prune_library"),
          text: t("options.storage.prune_library_error"),
          translate: false,
        });
      } finally {
        pruningLibrary.value = false;
      }
    }
  );
}

async function reloadStats(): Promise<void> {
  loading.value = true;
  await refreshMediaAccess();
  try {
    if (Platform?.storage?.stats) {
      storageStats.value = (await Platform.storage.stats()) as StorageStats;
    }
  } catch (e) {
    console.warn("[Sincronizar] storage.stats falhou:", e);
  }
  try {
    librasStats.value = await Libras.getCacheStats();
  } catch (e) {
    console.warn("[Sincronizar] libras.getCacheStats falhou:", e);
  }
  loading.value = false;
}

async function onStorageLocationsChanged(): Promise<void> {
  await Promise.all([reloadStats(), scanLocalCache({ force: true })]);
}

async function toggleAutoCache(enabled: boolean): Promise<void> {
  $userdata.set(KEYS.OPTIONS.AUTO_CACHE_MEDIA, enabled);
  if (Platform?.storage?.setAutoCache) {
    await Platform.storage.setAutoCache(enabled);
  }
  const cur = (await Platform.userStore?.read("storage")) || {};
  await Platform.userStore?.write("storage", { ...cur, autoCache: enabled });
}

async function setQuotaGb(gb: number): Promise<void> {
  await refreshMediaAccess();
  if (!canMaintainMedia.value) return;
  $userdata.set(KEYS.OPTIONS.STORAGE_QUOTA_GB, gb);
  const maxBytes = gb > 0 ? gb * 1024 * 1024 * 1024 : 0;
  const cur = (await Platform.userStore?.read("storage")) || {};
  await Platform.userStore?.write("storage", { ...cur, maxBytes });
  if (maxBytes > 0 && Platform?.storage?.enforceQuota) {
    await Platform.storage.enforceQuota(maxBytes);
    await Promise.all([reloadStats(), scanLocalCache({ force: true })]);
  }
}

async function clearDbCache(): Promise<void> {
  $alert.yesno("options.storage.clear_cache_confirm", (async (btn) => {
    if (btn !== "yes") return;
    if (await clearDatabaseCache()) await reloadStats();
  }) as (...args: unknown[]) => unknown);
}

const { canOffer: canOfferInstall, openGuide: openInstallGuide } = useAppInstall();
const webUsage = ref<WebStorageUsage | null>(null);

async function loadWebUsage(): Promise<void> {
  if (isDesktop.value) return;
  webUsage.value = await webStorageUsage();
}

async function protectStorage(): Promise<void> {
  const granted = await requestPersistence();
  await loadWebUsage();
  if (granted) {
    $snackbar.success(t("options.storage.web.protect_done"));
    return;
  }
  // O navegador decide sozinho e costuma negar fora do app instalado.
  if (canOfferInstall.value) {
    $snackbar.info(t("options.storage.web.protect_denied_install"), {
      key: "protect-denied",
      timeout: 8000,
      action: () => openInstallGuide("storage"),
    });
  } else {
    $snackbar.warning(t("options.storage.web.protect_denied"), { key: "protect-denied" });
  }
}

watch(activeTab, (aba) => {
  if (aba === "web_storage") void loadWebUsage();
});

async function clearFiles(): Promise<void> {
  await refreshMediaAccess();
  if (!canMaintainMedia.value) return;
  $alert.yesno("options.storage.clear_files_confirm", (async (btn) => {
    if (btn !== "yes") return;
    await Platform?.storage?.clearFiles?.();
    await Promise.all([reloadStats(), scanLocalCache({ force: true }), loadWebUsage()]);
  }) as (...args: unknown[]) => unknown);
}

/**
 * Apaga as exportações do Canva (PDF/JPG guardados para projetar sem internet).
 *
 * Não é acervo do operador — por isso tem botão próprio em vez de sair junto no
 * "Limpar mídia". O custo é real e precisa estar no aviso: cada design volta a
 * ser exportado na próxima projeção, e isso gasta a cota do Canva.
 */
async function clearCanvaCache(): Promise<void> {
  $alert.yesno("options.storage.clear_canva_confirm", (async (btn) => {
    if (btn !== "yes") return;
    try {
      const resultado = await window.louvorjaApi?.canva?.clearCachedPdfs();
      if (!resultado?.ok) {
        $snackbar.warning(t("options.storage.clear_canva_failed"));
      } else {
        $snackbar.success(t("options.storage.clear_canva_done", { n: resultado.removidos || 0 }));
      }
    } catch (e) {
      $snackbar.warning((e as Error)?.message || t("options.storage.clear_canva_failed"));
    }
    await reloadStats();
  }) as (..._args: unknown[]) => unknown);
}

const restoringDb = ref(false);

/** Restaura o banco: baixa o bundle da API e injeta no IndexedDB. */
async function restoreDatabase(): Promise<void> {
  $alert.yesno("options.storage.restore_db_confirm", (async (btn) => {
    if (btn !== "yes" || restoringDb.value) return;
    restoringDb.value = true;
    try {
      const ok = await sync.downloadBundle({ force: true });
      if (ok) {
        $snackbar.success(t("options.storage.restore_db_done"));
        await new Promise<void>((r) => setTimeout(r, 1000));
        window.location.reload();
      }
    } catch (e) {
      console.error("[Sincronizar] restoreDatabase:", e);
      $alert.error({ text: t("options.storage.restore_db_error") });
    } finally {
      restoringDb.value = false;
    }
  }) as (...args: unknown[]) => unknown);
}

/* ---- Utilitários ---- */

function nowHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

async function refreshDiskUsage(): Promise<void> {
  diskUsageLoading.value = true;
  try {
    const result = await sync.refreshDiskUsage(
      cachedAlbumsBaseline.value,
      cachedHymnalBaseline.value,
      cachedHymnal1996Baseline.value,
      hymnal1996Ids.value,
      hymnalIds.value
    );
    diskUsage.value = result;
  } catch (e) {
    console.warn("[Sincronizar] refreshDiskUsage:", e);
  } finally {
    diskUsageLoading.value = false;
  }
}

/* ---- Álbum pedido por outra tela (atalho "Baixar" do diálogo do álbum) ---- */

function applyPendingAlbum(): void {
  const id = pendingSyncAlbum.value;
  if (id == null || loadingCategories.value || scanningCache.value) return;
  pendingSyncAlbum.value = null;
  activeTab.value = "collections";
  if (!selectedAlbums.value.has(id)) {
    selectedAlbums.value = new Set(selectedAlbums.value).add(id);
  }
  // A lista só ganha altura final depois do render das caixas marcadas.
  void nextTick(() => {
    setTimeout(() => {
      document.getElementById(`sync-album-${id}`)?.scrollIntoView({ block: "center" });
    }, 150);
  });
}

watch([pendingSyncAlbum, loadingCategories, scanningCache], applyPendingAlbum);

/* ---- Lifecycle ---- */

onMounted(async () => {
  if (!canDownload.value) return;
  if (!isDesktop.value) {
    // No desktop o catálogo local vem da Verificação Inicial; o PWA não tem
    // essa etapa, e o scan de álbuns baixados lê só o que está no IndexedDB.
    // O app instalado já o baixa sozinho no boot (Shell.vue); numa aba comum
    // do navegador, abrir esta tela é a ação que autoriza o download do bundle.
    await Promise.all([sync.ensureCatalogBundle(), sync.checkFtp()]);
    await loadCatalog();
    return;
  }
  // Independentes entre si — em série a tela levava a soma dos quatro tempos.
  await Promise.all([loadCatalog(), sync.checkFtp(), reloadStats(), loadBibleVersions()]);
});

onBeforeUnmount(() => {
  sync.cleanup();
});
</script>

<style scoped>
.opt-cat {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--lj-surface-divider);
}
.opt-cat:last-child {
  border-bottom: 0;
}
.opt-cat--special {
  background: rgba(var(--lj-navy-ch), 0.04);
}
.opt-cat-header {
  font-size: var(--lj-text-base);
}
.opt-cat-albums {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-left: 24px;
}
.opt-album {
  font-size: var(--lj-text-sm);
}
.opt-tag--ok {
  color: var(--lj-success);
}
.opt-tag--partial {
  color: var(--lj-warning, var(--lj-text-muted));
  font-weight: var(--lj-weight-medium);
}
/* Continuar / Apagar: uma linha própria sob a coleção, fora do <label>, para que
   clicar nos botões não marque nem desmarque a caixa. */
.opt-partial {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--lj-space-3);
  padding: var(--lj-space-1) 0 var(--lj-space-2) 26px;
  font-size: var(--lj-text-sm);
}
.opt-partial--album {
  padding-left: 26px;
}
.opt-partial__info {
  color: var(--lj-text-muted);
  font-variant-numeric: tabular-nums;
}
.opt-tag--remove {
  color: var(--lj-danger);
  font-weight: 600;
}
.opt-stats--compact {
  margin-bottom: 10px;
}

.sinc-connection {
  margin-bottom: 0;
}

.sinc-connection > .opt-row {
  gap: var(--lj-space-4);
  margin-bottom: 0;
}

.sinc-tabs {
  margin-top: var(--lj-space-6);
}

.sinc-panes {
  margin-top: var(--lj-space-6);
}

.sinc-storage {
  grid-template-columns: minmax(0, 1fr);
  margin-bottom: 0;
}

.sinc-storage-locations {
  margin-bottom: var(--lj-space-6);
}

.sinc-storage-locations :deep(.storage-locations__actions) {
  gap: var(--lj-space-3);
}

.sinc-storage-locations :deep(.storage-locations__section > .storage-locations__actions),
.sinc-storage-locations :deep(.storage-locations__section > .lj-btn) {
  margin-top: var(--lj-space-2);
}

.sinc-storage-locations > :deep(.storage-locations__actions) {
  padding-top: var(--lj-space-2);
}

.sinc-storage > .opt-stats {
  margin-bottom: var(--lj-space-6);
}

.sinc-storage > .opt-actions {
  margin-top: var(--lj-space-2);
}

.sinc-row-gap {
  margin-top: var(--lj-space-7);
}

.sinc-hint-gap {
  padding-top: var(--lj-space-7);
}

/* O respiro é do bloco de progresso, que só aparece durante o download: vindo
   do irmão de cima, sumiria junto com ele. */
.sinc-block-gap {
  margin-top: var(--lj-space-4);
}

.sinc-detail-gap {
  margin-top: var(--lj-space-2);
}

.sinc-loading {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-4);
  padding: var(--lj-space-7) var(--lj-space-5);
  border: 1px solid var(--lj-body-border);
  border-radius: var(--lj-radius-md);
  background: var(--lj-body-bg);
}

.sinc-loading__copy {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-2);
  color: var(--lj-text-muted);
}

.sinc-loading__copy small {
  font-size: var(--lj-text-sm);
}

.sinc-storage-label {
  display: inline-flex;
  align-items: center;
  gap: var(--lj-space-4);
}
.opt-bundle-baixando {
  display: flex;
  align-items: center;
  gap: var(--lj-space-4);
  padding: var(--lj-space-4) var(--lj-space-5);
  margin-bottom: var(--lj-space-4);
  border: 1px solid var(--lj-body-border);
  border-radius: var(--lj-radius-md);
  background: var(--lj-body-bg);
  color: var(--lj-text-muted);
  font-size: var(--lj-text-base);
}

.opt-bundle-baixando__eta {
  color: var(--lj-text-subtle);
  font-size: var(--lj-text-xs);
}

.opt-bundle-baixando__texto {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--lj-space-2);
  min-width: 0;
}
</style>
