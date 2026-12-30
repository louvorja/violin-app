<template>
  <div ref="root" class="opt opt--settings">
    <section id="opt-sec-general" class="opt-section">
      <h3 class="opt-section-title">
        <LjIcon :icon="ICONS.UI.OPTIONS" size="18" />
        <span>{{ $t("options.general.title") }}</span>
      </h3>
      <div class="opt-row">
        <label class="opt-label" for="opt-theme">{{ $t("options.general.theme") }}</label>
        <LjSelect
          id="opt-theme"
          :items="themes"
          item-value="id"
          item-label="label"
          :model-value="themePreference"
          @update:model-value="changeTheme(String($event))"
        />
      </div>

      <div class="opt-row">
        <label class="opt-label" for="opt-language">{{ $t("options.general.language") }}</label>
        <LjSelect
          id="opt-language"
          :items="opcoesIdioma"
          :model-value="getUserData(KEYS.OPTIONS.LANGUAGE, 'pt')"
          @update:model-value="changeLanguage(String($event))"
        />
      </div>

      <div class="opt-row">
        <label class="opt-label" for="opt-font">{{ $t("options.general.font") }}</label>
        <SelectFont
          id="opt-font"
          :model-value="getUserData(KEYS.OPTIONS.FONT, '')"
          :show-interface-default="false"
          :show-projection-default="false"
          :default-font="FONT.UI.FALLBACK"
          @update:model-value="saveUserData(KEYS.OPTIONS.FONT, $event)"
        />
      </div>

      <div class="opt-row">
        <label class="opt-label" for="opt-projection-font">
          {{ $t("options.general.projection_font") }}
        </label>
        <SelectFont
          id="opt-projection-font"
          :model-value="getUserData(KEYS.OPTIONS.PROJECTION_FONT, '')"
          :show-projection-default="false"
          :show-interface-default="false"
          :default-font="FONT.PROJECTION.FALLBACK"
          @update:model-value="saveUserData(KEYS.OPTIONS.PROJECTION_FONT, $event)"
        />
      </div>

      <div v-if="supportsWindowAnimation" class="opt-row">
        <label class="opt-label" for="opt-window-animation">
          {{ $t("options.general.window_animation") }}
        </label>
        <LjSelect
          id="opt-window-animation"
          :items="windowAnimationOptions"
          :model-value="windowAnimation"
          @update:model-value="saveUserData(KEYS.OPTIONS.WINDOW_ANIMATION, String($event))"
        />
      </div>

      <div v-if="supportsWindowAnimation && windowAnimation === 'fade'" class="opt-row">
        <label class="opt-label" for="opt-window-animation-duration">
          {{ $t("options.general.window_animation_duration") }}
        </label>
        <div class="opt-range-group">
          <input
            id="opt-window-animation-duration"
            type="range"
            min="100"
            max="800"
            step="20"
            class="opt-range"
            :value="windowAnimationDuration"
            @input="saveUserData(KEYS.OPTIONS.WINDOW_ANIMATION_DURATION, Number($v($event)))"
          />
          <span class="opt-range-val">{{ windowAnimationDuration }}ms</span>
        </div>
      </div>

      <div class="opt-bg">
        <div class="opt-bg-fields">
          <div class="opt-row">
            <label class="opt-label" for="opt-bg-color">
              {{ $t("options.background.color") }}
            </label>
            <ColorField
              id="opt-bg-color"
              :model-value="bgColor"
              :aria-label="$t('options.background.color')"
              size="sm"
              show-hex
              @update:model-value="onBgColorChange"
            />
          </div>

          <div class="opt-row">
            <span class="opt-label">{{ $t("options.background.title") }}</span>
            <div class="opt-bg-pick">
              <LjButton
                variant="default"
                size="sm"
                :icon="ICONS.ACTIONS.IMAGE_PLUS"
                @click="pickBgImage"
              >
                {{ $t("options.background.select") }}
              </LjButton>
              <span v-if="!currentBgImage" class="opt-bg-empty-text">
                {{ $t("options.background.no_image") }}
              </span>
            </div>
          </div>

          <div class="opt-row">
            <label class="opt-label" for="opt-bg-position">
              {{ $t("options.background.position") }}
            </label>
            <LjSelect
              id="opt-bg-position"
              :items="opcoesPosicaoFundo"
              :model-value="bgPosition"
              @update:model-value="onBgPositionChange"
            />
          </div>
        </div>

        <div class="opt-bg-preview-wrap">
          <span class="opt-bg-preview-caption">{{ $t("options.slides.preview") }}</span>
          <MonitorShape
            :width="previewMonitorW"
            :height="previewMonitorH"
            :height-base="108"
            :max-width="260"
            :remove="!!currentBgImage"
            :remove-label="$t('options.slides.remove_image')"
            @remove="removeBgImage"
          >
            <div ref="bgPreviewEl" class="opt-bg-preview-screen" :style="estiloDaPrevia">
              <img
                v-if="currentBgImage"
                :src="currentBgImage"
                class="opt-bg-preview-probe"
                alt=""
                @load="medirImagemDeFundo"
              />
            </div>
          </MonitorShape>
        </div>
      </div>

      <div class="opt-general-checks">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="
              getUserData<boolean>(KEYS.SHELL.LITURGY_VISIBLE, liturgySidebarDefault()) !== false
            "
            @change="saveUserData(KEYS.SHELL.LITURGY_VISIBLE, $c($event))"
          />
          <span>{{ $t("options.general.show_liturgy_sidebar") }}</span>
        </label>

        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData<boolean>(KEYS.OPTIONS.SHOW_STARTUP_TIPS, true) !== false"
            @change="saveUserData(KEYS.OPTIONS.SHOW_STARTUP_TIPS, $c($event))"
          />
          <span>{{ $t("options.general.show_startup_tips") }}</span>
        </label>

        <label v-if="isDesktop" class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.START_WITH_OS, false)"
            @change="toggleStartWithOS($c($event))"
          />
          <span>{{ $t("options.general.start_with_os") }}</span>
        </label>
      </div>
    </section>

    <section
      v-if="renderDeferredSections || initialTab === 'monitors'"
      id="opt-sec-monitors"
      class="opt-section"
    >
      <h3 class="opt-section-title">
        <LjIcon :icon="ICONS.UI.MONITORS" size="18" />
        <span>{{ $t("options.monitors.title") }}</span>
      </h3>
      <div v-if="displays.length === 0" class="opt-empty">
        <template v-if="screenAccess === 'prompt'">
          <p>{{ $t("options.monitors.web_prompt") }}</p>
          <button type="button" class="opt-btn" @click="requestScreenAccess">
            {{ $t("options.monitors.web_detect") }}
          </button>
        </template>
        <template v-else-if="screenAccess === 'denied'">
          {{ $t("options.monitors.web_denied") }}
        </template>
        <template v-else-if="screenAccess === 'unsupported'">
          {{ $t("options.monitors.web_unsupported") }}
        </template>
        <template v-else-if="screenAccess === 'granted'">
          {{ $t("options.monitors.web_single") }}
        </template>
        <template v-else>
          {{ $t("options.monitors.no_displays") }}
        </template>
      </div>

      <template v-else>
        <div class="opt-monitors">
          <MonitorShape
            v-for="d in displays"
            :key="d.id"
            :width="d.bounds?.width"
            :height="d.bounds?.height"
            :primary="d.primary"
            :height-base="150"
            :max-width="260"
          >
            <div class="opt-monitor-info">
              <div class="opt-monitor-num">{{ d.number ?? (d.index ?? 0) + 1 }}</div>
              <div v-if="d.name" class="opt-monitor-name">{{ d.name }}</div>
              <div class="opt-monitor-size">
                {{ d.bounds?.width || "?" }} x {{ d.bounds?.height || "?" }}
              </div>
            </div>
          </MonitorShape>
        </div>

        <div class="opt-actions">
          <button type="button" class="opt-btn" @click="identify(5000)">
            {{ $t("options.monitors.identify") }}
          </button>
        </div>

        <!-- Tela cheia automática: o site não pode pedir essa permissão nem
             consultá-la; só o usuário libera. Mostramos o estado deduzido da
             última projeção e como resolver. -->
        <div v-if="autoFullscreen !== 'native'" class="opt-row opt-row--col">
          <span class="opt-label">{{ $t("options.monitors.auto_fullscreen_title") }}</span>
          <div>
            <span v-if="autoFullscreen === 'granted'" class="opt-hint">
              {{ $t("options.monitors.auto_fullscreen_granted") }}
            </span>
            <span v-else class="opt-hint">
              {{ $t("options.monitors.auto_fullscreen_blocked") }}
            </span>
          </div>
        </div>

        <p class="opt-hint opt-hint--lead">{{ $t("options.monitors.assign_hint") }}</p>

        <div v-for="role in roleRows" :key="role.role" class="opt-row">
          <label class="opt-label" :for="`opt-monitor-role-${role.role}`">
            {{ role.label }}
            <span v-if="role.warning" class="opt-monitor-warning">{{ role.warning }}</span>
          </label>
          <LjSelect
            :id="`opt-monitor-role-${role.role}`"
            :items="opcoesMonitor"
            :model-value="role.displayId ?? ''"
            @update:model-value="setRole(role.role, $event === '' ? null : String($event))"
          />
        </div>
      </template>
    </section>

    <section
      v-if="renderDeferredSections || initialTab === 'bible'"
      id="opt-sec-bible"
      class="opt-section"
    >
      <h3 class="opt-section-title">
        <LjIcon :icon="ICONS.BIBLE.BIBLE" size="18" />
        <span>{{ $t("options.bible.title") }}</span>
      </h3>
      <div class="opt-row">
        <label class="opt-label" for="opt-bible-monitor">{{ $t("options.bible.open_at") }}</label>
        <MonitorSelect
          id="opt-bible-monitor"
          :model-value="getPref('bible') ?? ''"
          @update:model-value="setPref('bible', $event)"
        />
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="bibleReturnEnabled"
            @change="saveUserData(KEYS.MODULES.BIBLE.SHOW_RETURN, $c($event))"
          />
          <span>{{ $t("options.bible.show_return") }}</span>
        </label>
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.MODULES.BIBLE.ESC_CLOSES_PROJECTION, false)"
            @change="saveUserData(KEYS.MODULES.BIBLE.ESC_CLOSES_PROJECTION, $c($event))"
          />
          <span>{{ $t("options.bible.esc_closes_projection") }}</span>
        </label>
      </div>
      <div v-if="bibleReturnEnabled" class="opt-row">
        <label class="opt-label" for="opt-bible-return-monitor">
          {{ $t("options.bible.open_return_at") }}
        </label>
        <MonitorSelect
          id="opt-bible-return-monitor"
          :model-value="getPref('bible_return') ?? ''"
          @update:model-value="setPref('bible_return', $event)"
        />
      </div>

      <div class="opt-row">
        <label class="opt-label" for="opt-bible-font">{{ $t("options.bible.font") }}</label>
        <SelectFont
          id="opt-bible-font"
          :model-value="$userdata.get(KEYS.MODULES.BIBLE.FONT, '')"
          @update:model-value="saveUserData(KEYS.MODULES.BIBLE.FONT, $event)"
        />
      </div>
    </section>

    <section
      v-if="renderDeferredSections || initialTab === 'slides'"
      id="opt-sec-slides"
      class="opt-section"
    >
      <h3 class="opt-section-title">
        <LjIcon :icon="ICONS.MUSIC.MUSIC" size="18" />
        <span>{{ $t("options.slides.title") }}</span>
      </h3>
      <div class="opt-row">
        <label class="opt-label" for="opt-slides-monitor">
          {{ $t("options.slides.open_at") }}
        </label>
        <MonitorSelect
          id="opt-slides-monitor"
          :model-value="getPref('musicas') ?? ''"
          @update:model-value="setPref('musicas', $event)"
        />
      </div>

      <div class="opt-row">
        <label class="opt-label" for="opt-slides-align">
          {{ $t("options.slides.alignment") }}
        </label>
        <LjSelect
          id="opt-slides-align"
          :items="opcoesAlinhamento"
          :model-value="getUserData(KEYS.OPTIONS.SLIDE.TEXT_ALIGN, 'center')"
          @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.TEXT_ALIGN, $event)"
        />
      </div>
      <div class="opt-row">
        <label class="opt-label" for="opt-slides-dblclick">
          {{ $t("options.slides.double_click") }}
        </label>
        <LjSelect
          id="opt-slides-dblclick"
          data-testid="opt-slides-dblclick"
          :items="opcoesDuploClique"
          :model-value="getUserData(KEYS.OPTIONS.SLIDE.DOUBLE_CLICK_ACTION, 'sung')"
          @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.DOUBLE_CLICK_ACTION, $event)"
        />
      </div>
      <div class="opt-row">
        <label class="opt-label" for="opt-slides-shift-dblclick">
          {{ $t("options.slides.shift_double_click") }}
        </label>
        <LjSelect
          id="opt-slides-shift-dblclick"
          data-testid="opt-slides-shift-dblclick"
          :items="opcoesShiftDuploClique"
          :model-value="getUserData(KEYS.OPTIONS.SLIDE.SHIFT_DOUBLE_CLICK_ACTION, 'playback')"
          @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.SHIFT_DOUBLE_CLICK_ACTION, $event)"
        />
      </div>
      <p class="opt-hint">{{ $t("options.slides.double_click_hint") }}</p>
      <div class="opt-row">
        <label class="opt-label" for="opt-slides-font">{{ $t("options.slides.font") }}</label>
        <SelectFont
          id="opt-slides-font"
          :model-value="getUserData(KEYS.OPTIONS.SLIDE.FONT, '')"
          @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.FONT, $event)"
        />
      </div>
      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.FULLSCREEN, true)"
            @change="saveUserData(KEYS.OPTIONS.FULLSCREEN, $c($event))"
          />
          <span>{{ $t("options.slides.fullscreen") }}</span>
        </label>
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.ALWAYS_ON_TOP, true)"
            @change="saveUserData(KEYS.OPTIONS.ALWAYS_ON_TOP, $c($event))"
          />
          <span>{{ $t("options.slides.always_on_top") }}</span>
        </label>
      </div>

      <div v-if="isDesktop" class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.SHOW_PROJECTIONS_IN_TASKBAR, true)"
            @change="saveUserData(KEYS.OPTIONS.SHOW_PROJECTIONS_IN_TASKBAR, $c($event))"
          />
          <span>{{ $t("options.slides.show_in_taskbar") }}</span>
        </label>
      </div>

      <!--      Configurações da tela do operador  -->
      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.OPEN_OPERATOR, false)"
            @change="saveUserData(KEYS.OPTIONS.OPEN_OPERATOR, $c($event))"
          />
          <span>{{ $t("options.slides.open_operator") }}</span>
        </label>
        <MonitorSelect
          v-if="getUserData(KEYS.OPTIONS.OPEN_OPERATOR, false)"
          inline
          :aria-label="$t('options.slides.open_operator')"
          :model-value="getPref('operador') ?? ''"
          @update:model-value="setPref('operador', $event)"
        />
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.OPEN_RETURN, false)"
            @change="saveUserData(KEYS.OPTIONS.OPEN_RETURN, $c($event))"
          />
          <span>{{ $t("options.slides.open_return") }}</span>
        </label>
        <MonitorSelect
          v-if="getUserData(KEYS.OPTIONS.OPEN_RETURN, false)"
          inline
          :aria-label="$t('options.slides.open_return')"
          :model-value="getPref('retorno') ?? ''"
          @update:model-value="setPref('retorno', $event)"
        />
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.SLIDE.SHOW_TITLE_FIRST_SLIDE, true)"
            @change="saveUserData(KEYS.OPTIONS.SLIDE.SHOW_TITLE_FIRST_SLIDE, $c($event))"
          />
          <span>{{ $t("options.slides.show_title") }}</span>
        </label>
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="
              getUserData<boolean>(KEYS.OPTIONS.SLIDE.SHOW_PROJECTION_PROGRESS_BAR, false) === true
            "
            @change="saveUserData(KEYS.OPTIONS.SLIDE.SHOW_PROJECTION_PROGRESS_BAR, $c($event))"
          />
          <span>{{ $t("options.slides.show_projection_progress") }}</span>
        </label>
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.MINIMIZE_ON_START, false)"
            @change="saveUserData(KEYS.OPTIONS.MINIMIZE_ON_START, $c($event))"
          />
          <span>{{ $t("options.slides.minimize_on_start") }}</span>
        </label>
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_BLUR_ENABLED, false)"
            @change="saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_BLUR_ENABLED, $c($event))"
          />
          <span>{{ $t("options.slides.text_bg_blur_enabled") }}</span>
        </label>
      </div>
      <div v-if="getUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_BLUR_ENABLED, false)" class="opt-row">
        <label class="opt-label" for="opt-text-bg-blur">
          {{ $t("options.slides.text_bg_blur") }}
        </label>
        <input
          id="opt-text-bg-blur"
          type="range"
          min="0"
          max="30"
          step="1"
          class="opt-range"
          :value="getUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_BLUR, 12)"
          @input="saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_BLUR, Number($v($event)))"
        />
        <span class="opt-range-val">{{ getUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_BLUR, 12) }}px</span>
      </div>

      <!-- Formatação de texto personalizada -->
      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.SLIDE.CUSTOM_TEXT_FORMAT, false)"
            @change="saveUserData(KEYS.OPTIONS.SLIDE.CUSTOM_TEXT_FORMAT, $c($event))"
          />
          <span>{{ $t("options.slides.custom_text_format") }}</span>
        </label>
      </div>
      <div
        v-if="getUserData(KEYS.OPTIONS.SLIDE.CUSTOM_TEXT_FORMAT, false)"
        class="opt-format-block"
      >
        <!-- Banda A — os quatro elementos do slide (esquerda) e os três efeitos da caixa (direita) -->
        <div class="fmt-top">
          <table class="fmt-el">
            <thead>
              <tr>
                <td class="fmt-el__corner"></td>
                <th scope="col">{{ $t("options.slides.fmt_el_title") }}</th>
                <th scope="col">{{ $t("options.slides.fmt_el_lyric") }}</th>
                <th scope="col" :title="$t('options.slides.fmt_el_repeat_hint')">
                  {{ $t("options.slides.fmt_el_repeat") }}
                </th>
                <th scope="col">{{ $t("options.slides.fmt_el_aux") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">{{ $t("options.slides.fmt_attr_color") }}</th>
                <td>
                  <ColorField
                    size="sm"
                    :aria-label="`${$t('options.slides.fmt_el_title')} — ${$t('options.slides.fmt_attr_color')}`"
                    :model-value="
                      getUserData(KEYS.OPTIONS.SLIDE.TITLE_COLOR, SLIDE_STYLE_DEFAULT.color_cover)
                    "
                    @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.TITLE_COLOR, $event)"
                  />
                </td>
                <td>
                  <ColorField
                    size="sm"
                    :aria-label="`${$t('options.slides.fmt_el_lyric')} — ${$t('options.slides.fmt_attr_color')}`"
                    :model-value="
                      getUserData(KEYS.OPTIONS.SLIDE.TEXT_COLOR, SLIDE_STYLE_DEFAULT.color_lyric)
                    "
                    @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.TEXT_COLOR, $event)"
                  />
                </td>
                <td>
                  <ColorField
                    size="sm"
                    :aria-label="`${$t('options.slides.fmt_el_repeat')} — ${$t('options.slides.fmt_attr_color')}`"
                    :model-value="
                      getUserData(KEYS.OPTIONS.SLIDE.REPEAT_COLOR, SLIDE_STYLE_DEFAULT.color_repeat)
                    "
                    @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.REPEAT_COLOR, $event)"
                  />
                </td>
                <td>
                  <ColorField
                    size="sm"
                    :aria-label="`${$t('options.slides.fmt_el_aux')} — ${$t('options.slides.fmt_attr_color')}`"
                    :model-value="
                      getUserData(KEYS.OPTIONS.SLIDE.AUX_COLOR, SLIDE_STYLE_DEFAULT.color_aux)
                    "
                    @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.AUX_COLOR, $event)"
                  />
                </td>
              </tr>
              <tr>
                <th scope="row" :title="$t('options.slides.fmt_attr_size_hint')">
                  {{ $t("options.slides.fmt_attr_size") }}
                </th>
                <td>
                  <input
                    type="number"
                    min="6"
                    max="60"
                    class="opt-input opt-input--num"
                    :aria-label="`${$t('options.slides.fmt_el_title')} — ${$t('options.slides.fmt_attr_size')}`"
                    :value="
                      getUserData(
                        KEYS.OPTIONS.SLIDE.TITLE_SIZE,
                        SLIDE_STYLE_DEFAULT.font_size_cover
                      )
                    "
                    @input="
                      saveUserData(
                        KEYS.OPTIONS.SLIDE.TITLE_SIZE,
                        Number($v($event)) || SLIDE_STYLE_DEFAULT.font_size_cover
                      )
                    "
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min="6"
                    max="60"
                    class="opt-input opt-input--num"
                    :aria-label="`${$t('options.slides.fmt_el_lyric')} — ${$t('options.slides.fmt_attr_size')}`"
                    :value="
                      getUserData(KEYS.OPTIONS.SLIDE.BODY_SIZE, SLIDE_STYLE_DEFAULT.font_size_lyric)
                    "
                    @input="
                      saveUserData(
                        KEYS.OPTIONS.SLIDE.BODY_SIZE,
                        Number($v($event)) || SLIDE_STYLE_DEFAULT.font_size_lyric
                      )
                    "
                  />
                </td>
                <td class="fmt-el__inherit" :title="$t('options.slides.fmt_size_from_lyric_hint')">
                  {{ $t("options.slides.fmt_size_from_lyric") }}
                </td>
                <td>
                  <input
                    type="number"
                    min="6"
                    max="60"
                    class="opt-input opt-input--num"
                    :aria-label="`${$t('options.slides.fmt_el_aux')} — ${$t('options.slides.fmt_attr_size')}`"
                    :value="
                      getUserData(KEYS.OPTIONS.SLIDE.AUX_SIZE, SLIDE_STYLE_DEFAULT.font_size_aux)
                    "
                    @input="
                      saveUserData(
                        KEYS.OPTIONS.SLIDE.AUX_SIZE,
                        Number($v($event)) || SLIDE_STYLE_DEFAULT.font_size_aux
                      )
                    "
                  />
                </td>
              </tr>
            </tbody>
          </table>

          <div class="fmt-fx">
            <label class="fmt-field">
              <span class="opt-format-label">{{ $t("options.slides.text_bg_opacity") }}</span>
              <input
                type="range"
                min="0"
                max="100"
                step="1"
                class="opt-range"
                :value="getUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_OPACITY, 75)"
                @input="saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_OPACITY, Number($v($event)))"
              />
              <span class="opt-range-val">
                {{ getUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_OPACITY, 75) }}%
              </span>
            </label>

            <label class="opt-checkbox">
              <input
                type="checkbox"
                :checked="getUserData(KEYS.OPTIONS.SLIDE.SHADOW_ENABLED, false)"
                @change="saveUserData(KEYS.OPTIONS.SLIDE.SHADOW_ENABLED, $c($event))"
              />
              <span>{{ $t("options.slides.shadow_enabled") }}</span>
            </label>

            <label class="opt-checkbox">
              <input
                type="checkbox"
                :checked="getUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_ENABLED, false)"
                @change="saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_ENABLED, $c($event))"
              />
              <span>{{ $t("options.slides.text_border_enabled") }}</span>
            </label>

            <div class="opt-format-field">
              <label class="opt-format-label" for="opt-slides-text-case">
                {{ $t("options.slides.text_case") }}
              </label>
              <LjSelect
                id="opt-slides-text-case"
                :items="opcoesCaixaTexto"
                :model-value="
                  normalizeSlideTextCase(
                    getUserData(KEYS.OPTIONS.SLIDE.TEXT_CASE, SLIDE_STYLE_DEFAULT.text_case)
                  )
                "
                @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.TEXT_CASE, $event)"
              />
            </div>
          </div>
        </div>

        <!-- Banda B — parâmetros dos efeitos ligados. Cada linha nasce embaixo de
             tudo, então nenhum controle existente muda de lugar quando um efeito é
             ligado; a primeira etiqueta da linha ("Cor Sombra:") é quem a nomeia. -->
        <div v-if="getUserData(KEYS.OPTIONS.SLIDE.SHADOW_ENABLED, false)" class="fmt-params">
          <div class="fmt-field">
            <span class="opt-format-label">{{ $t("options.slides.shadow_color") }}</span>
            <ColorField
              size="sm"
              :aria-label="$t('options.slides.shadow_color')"
              :model-value="
                getUserData(KEYS.OPTIONS.SLIDE.SHADOW_COLOR, SLIDE_STYLE_DEFAULT.shadow_color)
              "
              @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.SHADOW_COLOR, $event)"
            />
          </div>
          <label class="fmt-field">
            <span class="opt-format-label">{{ $t("options.slides.shadow_blur") }}</span>
            <input
              type="range"
              min="0"
              max="30"
              step="1"
              class="opt-range"
              :value="getUserData(KEYS.OPTIONS.SLIDE.SHADOW_BLUR, 12)"
              @input="saveUserData(KEYS.OPTIONS.SLIDE.SHADOW_BLUR, Number($v($event)))"
            />
            <span class="opt-range-val">
              {{ getUserData(KEYS.OPTIONS.SLIDE.SHADOW_BLUR, 12) }}px
            </span>
          </label>
          <label class="fmt-field">
            <span class="opt-format-label">{{ $t("options.slides.shadow_offset_x") }}</span>
            <input
              type="range"
              min="-20"
              max="20"
              step="1"
              class="opt-range"
              :value="getUserData(KEYS.OPTIONS.SLIDE.SHADOW_OFFSET_X, 0)"
              @input="saveUserData(KEYS.OPTIONS.SLIDE.SHADOW_OFFSET_X, Number($v($event)))"
            />
            <span class="opt-range-val">
              {{ getUserData(KEYS.OPTIONS.SLIDE.SHADOW_OFFSET_X, 0) }}px
            </span>
          </label>
          <label class="fmt-field">
            <span class="opt-format-label">{{ $t("options.slides.shadow_offset_y") }}</span>
            <input
              type="range"
              min="-20"
              max="20"
              step="1"
              class="opt-range"
              :value="getUserData(KEYS.OPTIONS.SLIDE.SHADOW_OFFSET_Y, 2)"
              @input="saveUserData(KEYS.OPTIONS.SLIDE.SHADOW_OFFSET_Y, Number($v($event)))"
            />
            <span class="opt-range-val">
              {{ getUserData(KEYS.OPTIONS.SLIDE.SHADOW_OFFSET_Y, 2) }}px
            </span>
          </label>
        </div>

        <div v-if="getUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_ENABLED, false)" class="fmt-params">
          <div class="fmt-field">
            <span class="opt-format-label">{{ $t("options.slides.text_border_color") }}</span>
            <ColorField
              size="sm"
              :aria-label="$t('options.slides.text_border_color')"
              :model-value="
                getUserData(
                  KEYS.OPTIONS.SLIDE.TEXT_BORDER_COLOR,
                  SLIDE_STYLE_DEFAULT.text_border_color
                )
              "
              @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_COLOR, $event)"
            />
          </div>
          <label class="fmt-field">
            <span class="opt-format-label">{{ $t("options.slides.text_border_width") }}</span>
            <input
              type="range"
              min="1"
              max="10"
              step="1"
              class="opt-range"
              :value="getUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_WIDTH, 2)"
              @input="saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_WIDTH, Number($v($event)))"
            />
            <span class="opt-range-val">
              {{ getUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_WIDTH, 2) }}px
            </span>
          </label>
          <label class="fmt-field">
            <span class="opt-format-label">{{ $t("options.slides.text_border_radius") }}</span>
            <input
              type="range"
              min="0"
              max="50"
              step="1"
              class="opt-range"
              :value="getUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_RADIUS, 0)"
              @input="saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_RADIUS, Number($v($event)))"
            />
            <span class="opt-range-val">
              {{ getUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_RADIUS, 0) }}px
            </span>
          </label>
        </div>

        <button type="button" class="opt-btn opt-btn--ghost" @click="restoreTextFormat">
          <LjIcon :icon="ICONS.ACTIONS.REFRESH" size="14" />
          {{ $t("options.slides.restore") }}
        </button>
      </div>

      <!-- Formatação de texto do retorno personalizada -->
      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.SLIDE.CUSTOM_RETURN_TEXT_FORMAT, false)"
            @change="saveUserData(KEYS.OPTIONS.SLIDE.CUSTOM_RETURN_TEXT_FORMAT, $c($event))"
          />
          <span>{{ $t("options.slides.custom_return_text_format") }}</span>
        </label>
      </div>
      <div
        v-if="getUserData(KEYS.OPTIONS.SLIDE.CUSTOM_RETURN_TEXT_FORMAT, false)"
        class="opt-format-block"
      >
        <!-- Parte superior (slide atual) -->
        <div class="opt-format-row">
          <span class="opt-format-group-label">{{ $t("options.slides.return_bg_top") }}</span>
        </div>
        <div class="opt-format-row">
          <label class="opt-format-field">
            <span class="opt-format-label">{{ $t("options.slides.return_font_size_cover") }}</span>
            <input
              type="number"
              class="opt-input opt-input--num"
              :value="
                getUserData(
                  KEYS.OPTIONS.SLIDE.RETURN_FONT_SIZE_COVER,
                  SLIDE_STYLE_DEFAULT.return_font_size_cover
                )
              "
              @input="
                saveUserData(
                  KEYS.OPTIONS.SLIDE.RETURN_FONT_SIZE_COVER,
                  Number($v($event)) || SLIDE_STYLE_DEFAULT.return_font_size_cover
                )
              "
            />
          </label>
          <label class="opt-format-field">
            <span class="opt-format-label">{{ $t("options.slides.return_font_size_lyric") }}</span>
            <input
              type="number"
              class="opt-input opt-input--num"
              :value="
                getUserData(
                  KEYS.OPTIONS.SLIDE.RETURN_FONT_SIZE_LYRIC,
                  SLIDE_STYLE_DEFAULT.return_font_size_lyric
                )
              "
              @input="
                saveUserData(
                  KEYS.OPTIONS.SLIDE.RETURN_FONT_SIZE_LYRIC,
                  Number($v($event)) || SLIDE_STYLE_DEFAULT.return_font_size_lyric
                )
              "
            />
          </label>
          <div class="opt-format-field">
            <label class="opt-format-label" for="opt-return-top-text-case">
              {{ $t("options.slides.text_case") }}
            </label>
            <LjSelect
              id="opt-return-top-text-case"
              :items="opcoesCaixaTexto"
              :model-value="getUserData(KEYS.OPTIONS.SLIDE.RETURN_TOP_TEXT_CASE, 'uppercase')"
              @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.RETURN_TOP_TEXT_CASE, $event)"
            />
          </div>
        </div>

        <!-- Parte inferior (próxima frase) -->
        <div class="opt-format-row">
          <span class="opt-format-group-label">{{ $t("options.slides.return_bg_bottom") }}</span>
        </div>
        <div class="opt-format-row">
          <label class="opt-format-field">
            <span class="opt-format-label">{{ $t("options.slides.text_size") }}</span>
            <input
              type="number"
              class="opt-input opt-input--num"
              :value="
                getUserData(KEYS.OPTIONS.SLIDE.FONT_SIZE_NEXT, SLIDE_STYLE_DEFAULT.font_size_next)
              "
              @input="
                saveUserData(
                  KEYS.OPTIONS.SLIDE.FONT_SIZE_NEXT,
                  Number($v($event)) || SLIDE_STYLE_DEFAULT.font_size_next
                )
              "
            />
          </label>
          <div class="opt-format-field">
            <label class="opt-format-label" for="opt-return-bottom-text-case">
              {{ $t("options.slides.text_case") }}
            </label>
            <LjSelect
              id="opt-return-bottom-text-case"
              :items="opcoesCaixaTexto"
              :model-value="getUserData(KEYS.OPTIONS.SLIDE.RETURN_BOTTOM_TEXT_CASE, 'uppercase')"
              @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.RETURN_BOTTOM_TEXT_CASE, $event)"
            />
          </div>
          <div class="opt-format-field">
            <label class="opt-format-label" for="opt-return-bottom-text-align">
              {{ $t("options.slides.alignment") }}
            </label>
            <LjSelect
              id="opt-return-bottom-text-align"
              :items="opcoesAlinhamentoHorizontal"
              :model-value="getUserData(KEYS.OPTIONS.SLIDE.RETURN_BOTTOM_TEXT_ALIGN, 'center')"
              @update:model-value="
                saveUserData(KEYS.OPTIONS.SLIDE.RETURN_BOTTOM_TEXT_ALIGN, $event)
              "
            />
          </div>
        </div>

        <!-- Altura do rodapé -->
        <div class="opt-format-row">
          <label class="opt-format-field">
            <span class="opt-format-label">{{ $t("options.slides.return_height_bottom") }}</span>
            <input
              type="number"
              class="opt-input opt-input--num"
              max="40"
              :value="
                getUserData(
                  KEYS.OPTIONS.SLIDE.RETURN_HEIGHT_BOTTOM,
                  SLIDE_STYLE_DEFAULT.return_height_bottom
                )
              "
              @input="
                saveUserData(
                  KEYS.OPTIONS.SLIDE.RETURN_HEIGHT_BOTTOM,
                  Number($v($event)) || SLIDE_STYLE_DEFAULT.return_height_bottom
                )
              "
            />
          </label>
        </div>
      </div>

      <!-- Fundo personalizado -->
      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.SLIDE.CUSTOM_BACKGROUND, false)"
            @change="saveUserData(KEYS.OPTIONS.SLIDE.CUSTOM_BACKGROUND, $c($event))"
          />
          <span>{{ $t("options.slides.custom_background") }}</span>
        </label>
      </div>
      <div v-if="getUserData(KEYS.OPTIONS.SLIDE.CUSTOM_BACKGROUND, false)" class="opt-format-block">
        <div class="opt-format-row">
          <label class="opt-checkbox opt-format-check">
            <input
              type="checkbox"
              :checked="getUserData(KEYS.OPTIONS.SLIDE.BG_TRANSPARENT, false)"
              @change="saveUserData(KEYS.OPTIONS.SLIDE.BG_TRANSPARENT, $c($event))"
            />
            <span>{{ $t("options.slides.bg_transparent") }}</span>
          </label>
          <div class="opt-format-field">
            <span class="opt-format-label">{{ $t("options.slides.bg_color") }}</span>
            <ColorField
              size="sm"
              :aria-label="$t('options.slides.bg_color')"
              :model-value="getUserData(KEYS.OPTIONS.SLIDE.BG_COLOR, '#000000')"
              @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.BG_COLOR, $event)"
            />
          </div>
          <label class="opt-format-field opt-format-field--grow">
            <span class="opt-format-label">{{ $t("options.slides.bg_image") }}</span>
            <div class="opt-bg-pick">
              <LjButton
                variant="default"
                size="sm"
                :icon="ICONS.ACTIONS.IMAGE_PLUS"
                @click="pickSlideBgImage"
              >
                {{ $t("options.background.select") }}
              </LjButton>
              <LjButton
                variant="default"
                size="sm"
                icon-only
                :icon="ICONS.MEDIA.LIBRARY"
                :title="$t('options.background.select_library')"
                :aria-label="$t('options.background.select_library')"
                @click="openBgLibrary('slide')"
              />
              <span v-if="!slideBgImageUrl" class="opt-bg-empty-text">
                {{ $t("options.background.no_image") }}
              </span>
              <div v-else class="opt-bg-preview">
                <video
                  v-if="slideBgIsVideo"
                  :src="slideBgImageUrl"
                  class="opt-bg-preview-img"
                  autoplay
                  loop
                  muted
                  playsinline
                />
                <img v-else :src="slideBgImageUrl" class="opt-bg-preview-img" alt="" />
                <button
                  class="opt-bg-preview-remove"
                  type="button"
                  :title="$t('options.slides.remove_image')"
                  @click="removeSlideBgImage"
                >
                  <LjIcon :icon="ICONS.ACTIONS.CLOSE" size="15" />
                </button>
              </div>
            </div>
          </label>
          <div class="opt-format-field">
            <label class="opt-format-label" for="opt-slides-bg-position">
              {{ $t("options.slides.bg_position") }}
            </label>
            <LjSelect
              id="opt-slides-bg-position"
              :items="opcoesPosicaoFundo"
              :model-value="getUserData(KEYS.OPTIONS.SLIDE.BG_POSITION, 'center')"
              @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.BG_POSITION, $event)"
            />
          </div>
        </div>
      </div>

      <!-- Fundo da tela de retorno personalizado -->
      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.SLIDE.CUSTOM_RETURN_BACKGROUND, false)"
            @change="saveUserData(KEYS.OPTIONS.SLIDE.CUSTOM_RETURN_BACKGROUND, $c($event))"
          />
          <span>{{ $t("options.slides.custom_return_background") }}</span>
        </label>
      </div>
      <div
        v-if="getUserData(KEYS.OPTIONS.SLIDE.CUSTOM_RETURN_BACKGROUND, false)"
        class="opt-format-block"
      >
        <!-- Parte superior (slide atual) -->
        <div class="opt-format-row">
          <span class="opt-format-group-label">{{ $t("options.slides.return_bg_top") }}</span>
          <div class="opt-format-field">
            <span class="opt-format-label">{{ $t("options.slides.bg_color") }}</span>
            <ColorField
              size="sm"
              :aria-label="$t('options.slides.bg_color')"
              :model-value="getUserData(KEYS.OPTIONS.SLIDE.RETURN_BG_TOP_COLOR, '#1a201a')"
              @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.RETURN_BG_TOP_COLOR, $event)"
            />
          </div>
          <label class="opt-format-field opt-format-field--grow">
            <span class="opt-format-label">{{ $t("options.slides.bg_image") }}</span>
            <div class="opt-bg-pick">
              <LjButton
                variant="default"
                size="sm"
                :icon="ICONS.ACTIONS.IMAGE_PLUS"
                @click="pickReturnTopImage"
              >
                {{ $t("options.background.select") }}
              </LjButton>
              <LjButton
                variant="default"
                size="sm"
                icon-only
                :icon="ICONS.MEDIA.LIBRARY"
                :title="$t('options.background.select_library')"
                :aria-label="$t('options.background.select_library')"
                @click="openBgLibrary('return_top')"
              />
              <span v-if="!returnTopImageUrl" class="opt-bg-empty-text">
                {{ $t("options.background.no_image") }}
              </span>
              <div v-else class="opt-bg-preview">
                <video
                  v-if="returnTopIsVideo"
                  :src="returnTopImageUrl"
                  class="opt-bg-preview-img"
                  autoplay
                  loop
                  muted
                  playsinline
                />
                <img v-else :src="returnTopImageUrl" class="opt-bg-preview-img" alt="" />
                <button
                  class="opt-bg-preview-remove"
                  type="button"
                  :title="$t('options.slides.remove_image')"
                  @click="removeReturnTopImage"
                >
                  <LjIcon :icon="ICONS.ACTIONS.CLOSE" size="15" />
                </button>
              </div>
            </div>
          </label>
          <div class="opt-format-field">
            <label class="opt-format-label" for="opt-return-top-bg-position">
              {{ $t("options.slides.bg_position") }}
            </label>
            <LjSelect
              id="opt-return-top-bg-position"
              :items="opcoesPosicaoFundo"
              :model-value="
                getUserData(
                  KEYS.OPTIONS.SLIDE.RETURN_BG_TOP_POSITION,
                  SLIDE_STYLE_DEFAULT.return_bg_top_position
                )
              "
              @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.RETURN_BG_TOP_POSITION, $event)"
            />
          </div>
        </div>
        <!-- Parte inferior (próxima frase) -->
        <div class="opt-format-row">
          <span class="opt-format-group-label">{{ $t("options.slides.return_bg_bottom") }}</span>
          <div class="opt-format-field">
            <span class="opt-format-label">{{ $t("options.slides.bg_color") }}</span>
            <ColorField
              size="sm"
              :aria-label="$t('options.slides.bg_color')"
              :model-value="getUserData(KEYS.OPTIONS.SLIDE.RETURN_BG_BOTTOM_COLOR, '#1d251d')"
              @update:model-value="saveUserData(KEYS.OPTIONS.SLIDE.RETURN_BG_BOTTOM_COLOR, $event)"
            />
          </div>
          <label class="opt-format-field opt-format-field--grow">
            <span class="opt-format-label">{{ $t("options.slides.bg_image") }}</span>
            <div class="opt-bg-pick">
              <LjButton
                variant="default"
                size="sm"
                :icon="ICONS.ACTIONS.IMAGE_PLUS"
                @click="pickReturnBottomImage"
              >
                {{ $t("options.background.select") }}
              </LjButton>
              <LjButton
                variant="default"
                size="sm"
                icon-only
                :icon="ICONS.MEDIA.LIBRARY"
                :title="$t('options.background.select_library')"
                :aria-label="$t('options.background.select_library')"
                @click="openBgLibrary('return_bottom')"
              />
              <span v-if="!returnBottomImageUrl" class="opt-bg-empty-text">
                {{ $t("options.background.no_image") }}
              </span>
              <div v-else class="opt-bg-preview">
                <video
                  v-if="returnBottomIsVideo"
                  :src="returnBottomImageUrl"
                  class="opt-bg-preview-img"
                  autoplay
                  loop
                  muted
                  playsinline
                />
                <img v-else :src="returnBottomImageUrl" class="opt-bg-preview-img" alt="" />
                <button
                  class="opt-bg-preview-remove"
                  type="button"
                  :title="$t('options.slides.remove_image')"
                  @click="removeReturnBottomImage"
                >
                  <LjIcon :icon="ICONS.ACTIONS.CLOSE" size="15" />
                </button>
              </div>
            </div>
          </label>
          <div class="opt-format-field">
            <label class="opt-format-label" for="opt-return-bottom-bg-position">
              {{ $t("options.slides.bg_position") }}
            </label>
            <LjSelect
              id="opt-return-bottom-bg-position"
              :items="opcoesPosicaoFundo"
              :model-value="
                getUserData(
                  KEYS.OPTIONS.SLIDE.RETURN_BG_BOTTOM_POSITION,
                  SLIDE_STYLE_DEFAULT.return_bg_bottom_position
                )
              "
              @update:model-value="
                saveUserData(KEYS.OPTIONS.SLIDE.RETURN_BG_BOTTOM_POSITION, $event)
              "
            />
          </div>
        </div>
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.SLIDE.AFFECT_EXTERNAL_SLIDES, true)"
            @change="saveUserData(KEYS.OPTIONS.SLIDE.AFFECT_EXTERNAL_SLIDES, $c($event))"
          />
          <span>{{ $t("options.slides.affect_external") }}</span>
        </label>
      </div>
    </section>

    <section
      v-if="renderDeferredSections || initialTab === 'videos'"
      id="opt-sec-videos"
      class="opt-section"
    >
      <h3 class="opt-section-title">
        <LjIcon :icon="ICONS.MEDIA.YOUTUBE" size="18" />
        <span>{{ $t("options.videos.title") }}</span>
      </h3>
      <div class="opt-row">
        <label class="opt-label" for="opt-videos-monitor">
          {{ $t("options.slides.open_at") }}
        </label>
        <MonitorSelect
          id="opt-videos-monitor"
          :model-value="getPref('online_video') ?? ''"
          @update:model-value="setPref('online_video', $event)"
        />
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="videoProjFullscreen"
            @change="saveUserData(KEYS.OPTIONS.ONLINE_VIDEO_PROJECTION.FULLSCREEN, $c($event))"
          />
          <span>{{ $t("options.videos.fullscreen") }}</span>
        </label>
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="videoProjAlwaysOnTop"
            @change="saveUserData(KEYS.OPTIONS.ONLINE_VIDEO_PROJECTION.ALWAYS_ON_TOP, $c($event))"
          />
          <span>{{ $t("options.videos.always_on_top") }}</span>
        </label>
      </div>

      <div class="opt-row">
        <label class="opt-label" for="opt-youtube-action">
          {{ $t("options.videos.youtube_action") }}
        </label>
        <LjSelect
          id="opt-youtube-action"
          :items="opcoesAcaoYoutube"
          :model-value="getUserData(KEYS.OPTIONS.YOUTUBE_ACTION, 'video')"
          @update:model-value="saveUserData(KEYS.OPTIONS.YOUTUBE_ACTION, $event)"
        />
      </div>
      <div class="opt-row">
        <label class="opt-label" for="opt-videos-view-mode">
          {{ $t("options.videos.view_mode") }}
        </label>
        <LjSelect
          id="opt-videos-view-mode"
          :items="opcoesModoVisualizacaoVideo"
          :model-value="videoViewMode"
          @update:model-value="saveUserData(KEYS.OPTIONS.ONLINE_VIDEO_VIEW_MODE, $event)"
        />
      </div>
      <template v-if="isDesktop">
        <div class="opt-row">
          <label class="opt-checkbox">
            <input
              type="checkbox"
              :checked="videoDownload"
              @change="saveUserData(KEYS.OPTIONS.ONLINE_VIDEO_PROJECTION.DOWNLOAD, $c($event))"
            />
            <span>{{ $t("options.videos.download") }}</span>
          </label>
        </div>
        <p class="opt-hint">{{ $t("options.videos.download_hint") }}</p>
        <div v-if="videoDownload" class="opt-row">
          <label class="opt-label" for="opt-videos-max-height">
            {{ $t("options.videos.max_height") }}
          </label>
          <LjSelect
            id="opt-videos-max-height"
            :items="opcoesAlturaVideo"
            :model-value="String(videoMaxHeight)"
            @update:model-value="
              saveUserData(KEYS.OPTIONS.ONLINE_VIDEO_PROJECTION.MAX_HEIGHT, Number($event))
            "
          />
        </div>
        <div class="opt-row">
          <span class="opt-label">{{ videoCacheLabel }}</span>
          <LjButton
            variant="default"
            size="sm"
            :icon="ICONS.ACTIONS.DELETE"
            :disabled="!videoCache.count"
            @click="clearVideoCache"
          >
            {{ $t("options.videos.cache_clear") }}
          </LjButton>
        </div>
        <div class="opt-row">
          <span class="opt-label">
            {{ $t("options.videos.account_title") }} —
            {{
              youtubeLoggedIn
                ? $t("options.videos.account_connected")
                : $t("options.videos.account_none")
            }}
          </span>
          <LjButton
            v-if="youtubeLoggedIn"
            variant="default"
            size="sm"
            :disabled="youtubeBusy"
            data-testid="opt-youtube-logout"
            @click="youtubeLogout"
          >
            {{ $t("options.videos.account_logout") }}
          </LjButton>
          <LjButton
            v-else
            variant="default"
            size="sm"
            :icon="ICONS.MEDIA.YOUTUBE"
            :loading="youtubeBusy"
            data-testid="opt-youtube-login"
            @click="youtubeLogin"
          >
            {{ $t("options.videos.account_login") }}
          </LjButton>
        </div>
        <p class="opt-hint">{{ $t("options.videos.account_hint") }}</p>
      </template>
      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="vidProjShowReturn"
            @change="saveUserData(KEYS.OPTIONS.ONLINE_VIDEO_PROJECTION.SHOW_RETURN, $c($event))"
          />
          <span>{{ $t("options.videos.show_return") }}</span>
        </label>
      </div>
      <div v-if="vidProjShowReturn" class="opt-row">
        <label class="opt-label" for="opt-video-return-monitor">
          {{ $t("options.videos.open_return_at") }}
        </label>
        <MonitorSelect
          id="opt-video-return-monitor"
          :model-value="getPref('online_video_return') ?? ''"
          @update:model-value="setPref('online_video_return', $event)"
        />
      </div>
    </section>

    <section
      v-if="renderDeferredSections || initialTab === 'player'"
      id="opt-sec-player"
      class="opt-section"
    >
      <h3 class="opt-section-title">
        <LjIcon :icon="ICONS.PLAYER.PLAY_PAUSE" size="18" />
        <span>{{ $t("options.player.title") }}</span>
      </h3>
      <div class="opt-row">
        <label class="opt-label" for="opt-file-proj-monitor">
          {{ $t("options.slides.open_file_at") }}
        </label>
        <MonitorSelect
          id="opt-file-proj-monitor"
          :model-value="getPref('file_projection') ?? ''"
          @update:model-value="setPref('file_projection', $event)"
        />
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="fileProjFullscreen"
            @change="saveUserData(KEYS.OPTIONS.FILE_PROJECTION.FULLSCREEN, $c($event))"
          />
          <span>{{ $t("options.player.fullscreen") }}</span>
        </label>
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="fileProjAlwaysOnTop"
            @change="saveUserData(KEYS.OPTIONS.FILE_PROJECTION.ALWAYS_ON_TOP, $c($event))"
          />
          <span>{{ $t("options.player.always_on_top") }}</span>
        </label>
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="fileProjShowReturn"
            @change="saveUserData(KEYS.OPTIONS.FILE_PROJECTION.SHOW_RETURN, $c($event))"
          />
          <span>{{ $t("options.player.show_return") }}</span>
        </label>
      </div>
      <div v-if="fileProjShowReturn" class="opt-row">
        <label class="opt-label" for="opt-file-return-monitor">
          {{ $t("options.slides.open_file_return_at") }}
        </label>
        <MonitorSelect
          id="opt-file-return-monitor"
          :model-value="getPref('file_return') ?? ''"
          @update:model-value="setPref('file_return', $event)"
        />
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="mediaFadeAudio"
            @change="setMedia('fade_audio', $c($event))"
          />
          <span>{{ $t("options.player.fade_audio") }}</span>
        </label>
      </div>
      <p class="opt-hint">{{ $t("options.player.fade_audio_hint") }}</p>

      <div v-if="isDesktop" class="opt-row opt-row--col">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.USE_SYSTEM_MEDIA_PLAYER, false)"
            @change="saveUserData(KEYS.OPTIONS.USE_SYSTEM_MEDIA_PLAYER, $c($event))"
          />
          <span>{{ $t("options.player.use_system_media_player") }}</span>
        </label>
        <p class="opt-hint">{{ $t("options.player.use_system_media_player_hint") }}</p>
      </div>

      <div v-if="isDesktop" class="opt-row opt-row--col">
        <div class="opt-row">
          <label class="opt-label" for="opt-presentation-engine">
            {{ $t("options.player.presentation_engine") }}
          </label>
          <LjSelect
            id="opt-presentation-engine"
            :items="opcoesMotorApresentacao"
            :model-value="motorApresentacao"
            @update:model-value="
              saveUserData(KEYS.OPTIONS.FILE_PROJECTION.PRESENTATION_ENGINE, String($event))
            "
          />
        </div>
        <p class="opt-hint">{{ dicaMotorApresentacao }}</p>
      </div>
    </section>

    <section
      v-if="renderDeferredSections || initialTab === 'file_projection'"
      id="opt-sec-file_projection"
      class="opt-section"
    >
      <h3 class="opt-section-title">
        <LjIcon :icon="ICONS.UI.FILE" size="18" />
        <span>{{ $t("options.file_projection.title") }}</span>
      </h3>
      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="fileProjectionFade"
            @change="setFileProj('fade', $c($event))"
          />
          <span>{{ $t("options.file_projection.fade") }}</span>
        </label>
      </div>

      <div v-if="fileProjectionFade" class="opt-row">
        <label class="opt-label" for="opt-fade-duration">
          {{ $t("options.file_projection.fade_duration") }}
        </label>
        <div class="opt-range-group">
          <input
            id="opt-fade-duration"
            type="range"
            min="0"
            max="3000"
            step="100"
            class="opt-range"
            :value="fileProjectionFadeDuration"
            @input="setFileProj('fade_duration', Number($v($event)))"
          />
          <input
            type="number"
            min="0"
            max="3000"
            step="100"
            class="opt-input opt-input--num"
            style="width: 80px"
            :aria-label="$t('options.file_projection.fade_duration')"
            :value="fileProjectionFadeDuration"
            @input="setFileProj('fade_duration', duracaoDeFade($v($event)))"
          />
          <span class="opt-unit">ms</span>
        </div>
      </div>

      <div class="opt-divider" />

      <div class="opt-row">
        <label class="opt-checkbox">
          <input type="checkbox" :checked="fileProjBgEnabled" @change="toggleFileProjBg" />
          <span>{{ $t("options.file_projection.custom_background") }}</span>
        </label>
      </div>

      <template v-if="fileProjBgEnabled">
        <div class="opt-row">
          <label class="opt-label" for="opt-fp-bg-color">
            {{ $t("options.background.color") }}
          </label>
          <ColorField
            id="opt-fp-bg-color"
            size="sm"
            show-hex
            :aria-label="$t('options.background.color')"
            :model-value="fileProjBgColor"
            @update:model-value="onFileProjBgColor"
          />
        </div>

        <div class="opt-row">
          <span class="opt-label">{{ $t("options.background.title") }}</span>
          <div class="opt-bg-pick">
            <LjButton
              variant="default"
              size="sm"
              :icon="ICONS.ACTIONS.IMAGE_PLUS"
              @click="pickFileProjBgImage"
            >
              {{ $t("options.background.select") }}
            </LjButton>
            <span v-if="!fileProjBgImageUrl" class="opt-bg-empty-text">
              {{ $t("options.background.no_image") }}
            </span>
            <div v-else class="opt-bg-preview">
              <img :src="fileProjBgImageUrl" class="opt-bg-preview-img" alt="" />
              <button
                class="opt-bg-preview-remove"
                type="button"
                :title="$t('options.slides.remove_image')"
                @click="removeFileProjBgImage"
              >
                <LjIcon :icon="ICONS.ACTIONS.CLOSE" size="15" />
              </button>
            </div>
          </div>
        </div>

        <div class="opt-row">
          <label class="opt-label" for="opt-fp-bg-position">
            {{ $t("options.background.position") }}
          </label>
          <LjSelect
            id="opt-fp-bg-position"
            :items="opcoesPosicaoFundo"
            :model-value="fileProjBgPosition"
            @update:model-value="onFileProjBgPosition"
          />
        </div>
      </template>
    </section>

    <!--
      Logo abaixo da de arquivo porque as duas cuidam do mesmo telão: o item
      Site é só uma forma diferente de chegar a ele (URL externa, sem preload
      e com partição própria).
    -->
    <section
      v-if="renderDeferredSections || initialTab === 'site_projection'"
      id="opt-sec-site_projection"
      class="opt-section"
    >
      <h3 class="opt-section-title">
        <LjIcon :icon="ICONS.UI.WEB" size="18" />
        <span>{{ $t("options.site_projection.title") }}</span>
      </h3>
      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="siteProjShowReturn"
            @change="saveUserData(KEYS.OPTIONS.SITE_PROJECTION.SHOW_RETURN, $c($event))"
          />
          <span>{{ $t("options.player.show_return") }}</span>
        </label>
      </div>
    </section>

    <section
      v-if="renderDeferredSections || initialTab === 'utilities'"
      id="opt-sec-utilities"
      class="opt-section"
    >
      <h3 class="opt-section-title">
        <LjIcon :icon="ICONS.UI.TOOLS" size="18" />
        <span>{{ $t("options.utilities.title") }}</span>
      </h3>
      <div class="opt-row">
        <label class="opt-label" for="opt-utilities-monitor">
          {{ $t("options.utilities.open_at") }}
        </label>
        <MonitorSelect
          id="opt-utilities-monitor"
          :model-value="getUserData(KEYS.OPTIONS.UTILITIES_MONITOR, '') ?? ''"
          @update:model-value="saveUserData(KEYS.OPTIONS.UTILITIES_MONITOR, $event || null)"
        />
      </div>

      <div v-if="isDesktop" class="opt-row opt-row--clock">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.CLOCK_PROJECTION_ON_BOOT, false)"
            @change="saveUserData(KEYS.OPTIONS.CLOCK_PROJECTION_ON_BOOT, $c($event))"
          />
          <span>{{ $t("options.general.clock_projection_on_boot") }}</span>
        </label>
        <p class="opt-hint">{{ $t("options.general.clock_projection_on_boot_hint") }}</p>
      </div>

      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="getUserData(KEYS.OPTIONS.UTILITIES_SHOW_RETURN, false)"
            @change="saveUserData(KEYS.OPTIONS.UTILITIES_SHOW_RETURN, $c($event))"
          />
          <span>{{ $t("options.utilities.show_return") }}</span>
        </label>
      </div>

      <div class="opt-row">
        <label class="opt-label" for="opt-utilities-font">
          {{ $t("options.utilities.font") }}
        </label>
        <SelectFont
          id="opt-utilities-font"
          :model-value="getUserData(KEYS.OPTIONS.UTILITIES_FONT, '')"
          @update:model-value="saveUserData(KEYS.OPTIONS.UTILITIES_FONT, $event)"
        />
      </div>
    </section>

    <section
      v-if="renderDeferredSections || initialTab === 'privacy'"
      id="opt-sec-privacy"
      class="opt-section"
    >
      <h3 class="opt-section-title">
        <LjIcon :icon="ICONS.UI.PRIVACY" size="18" />
        <span>{{ $t("options.privacy.title") }}</span>
      </h3>
      <div class="opt-row">
        <label class="opt-checkbox">
          <input
            type="checkbox"
            :checked="telemetryEnabled"
            @change="toggleTelemetry($c($event))"
          />
          <span>{{ $t("options.privacy.telemetry") }}</span>
        </label>
      </div>
      <p class="opt-hint">{{ $t("options.privacy.telemetry_hint") }}</p>
    </section>

    <MediaBackgroundPicker
      v-model="bgLibraryOpen"
      :media-types="['image', 'video']"
      @pick="onBgLibraryPicked"
    />
  </div>
</template>

<script setup lang="ts">
import { LjButton, LjIcon, LjSelect } from "@/components/ui";
import { computed, type ComputedRef, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { pickImageData, pickMediaData } from "@/helpers/FilePicker";
import { fetchWithTimeout, NET_TIMEOUT } from "@/helpers/Http";
import MediaBackgroundPicker from "@/components/MediaBackgroundPicker.vue";
import { liturgySidebarDefault } from "@/helpers/LiturgySidebar";
import { getSetting, saveSetting } from "@/helpers/SettingsStorage";
import Broadcast from "@/helpers/Broadcast";
import { BROADCAST_TYPE } from "@/helpers/BroadcastTypes";
import { useI18n } from "vue-i18n";
import { useAppTheme } from "@/composables/useAppTheme";
import { useDisplays } from "@/composables/useDisplays";
import WebDisplays from "@/helpers/projection/WebDisplays";
import MonitorSelect from "@/components/inputs/MonitorSelect.vue";
import SelectFont from "@/components/inputs/SelectFont.vue";
import ColorField from "@/components/inputs/ColorField.vue";
import MonitorShape from "@/components/MonitorShape.vue";
import $userdata from "@/helpers/UserData";
import Platform from "@/helpers/Platform";
import Telemetry from "@/helpers/Telemetry";
import $alert from "@/helpers/Alert";
import { DEFAULT_MAX_HEIGHT, MAX_HEIGHTS, normalizeMaxHeight } from "@/helpers/OnlineVideo";
import { useYoutubeAccount } from "@/composables/useYoutubeAccount";
import { ICONS } from "@/config/Icons";
import { KEYS } from "@/constants/UserDataKeys";
import { DEFAULT_BACKGROUND_COLOR, MAIN_BACKGROUND_ID, Settings } from "@/types/Settings";
import { AUTO_THEME_ID, isThemePreference, THEME_IDS } from "@/config/Themes";
import { SLIDE_STYLE_DEFAULT, normalizeSlideTextCase } from "@/config/SlideStyle";
import { estiloDeFundo, opcoesDeAjuste } from "@/helpers/BackgroundStyle";
import { FONT } from "@/config/Fonts";
import { refreshReturnBg, refreshSlideBg } from "@/composables/useSlideStyle";

interface ThemeOption {
  id: string;
  label: string;
}

const isDesktop: ComputedRef<boolean> = computed(() => Platform.isDesktop as boolean);

// Seção inicial — permite abrir as Opções já rolando até uma seção
// (ex: botão "Configurações" da ribbon da Liturgia → "slides").
const props = defineProps<{ initialTab?: string }>();
const root = ref<HTMLElement | null>(null);
const renderDeferredSections = ref(false);
let deferredSectionsTimer: ReturnType<typeof setTimeout> | null = null;
let deferredAssetsLoaded = false;

async function showDeferredSections(): Promise<void> {
  if (deferredSectionsTimer) {
    clearTimeout(deferredSectionsTimer);
    deferredSectionsTimer = null;
  }
  if (renderDeferredSections.value) return;

  renderDeferredSections.value = true;
}

function scheduleDeferredSections(): void {
  // A tela Geral é suficiente para o primeiro uso. Benchmark Electron/Windows
  // com CPU 6×: montar tudo imediatamente piorou o primeiro paint de 275ms
  // para 962ms após ocioso e de 437ms para 970ms na reabertura. Prioriza o
  // primeiro paint; as seções fora da viewport entram após a interação inicial.
  if (props.initialTab && props.initialTab !== "general") {
    void showDeferredSections();
    return;
  }
  deferredSectionsTimer = setTimeout(() => void showDeferredSections(), 700);
}

function scrollToSection(id?: string): void {
  if (!id) return;
  nextTick(() => {
    const el = root.value?.querySelector(`#opt-sec-${id}`);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el?.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  });
}

watch(renderDeferredSections, (visible) => {
  if (visible) void loadDeferredAssets();
});

watch(
  () => props.initialTab,
  (tab) => {
    if (tab && tab !== "general") void showDeferredSections();
    scrollToSection(tab);
  }
);

onMounted(() => {
  scheduleDeferredSections();
  if (props.initialTab && props.initialTab !== "general") scrollToSection(props.initialTab);
});

const { t, locale } = useI18n();
const { preference: themePreference, setTheme } = useAppTheme();
const {
  displays,
  roles,
  screenAccess,
  requestScreenAccess,
  setRole,
  getFeatureRole,
  setFeatureRole,
  identify,
} = useDisplays();

/**
 * Estado da configuração "Tela cheia automática", deduzido da última tentativa
 * da janela de projeção — o navegador não deixa consultar essa permissão nem
 * pedi-la por prompt.
 */
const autoFullscreen = computed(() =>
  Platform.isDesktop ? "native" : WebDisplays.getAutoFullscreenState()
);

const themes: ComputedRef<ThemeOption[]> = computed(() =>
  [AUTO_THEME_ID, ...THEME_IDS].map((id) => ({ id, label: t(`options.general.themes.${id}`) }))
);

function getUserData<T = unknown>(key: string, defaultValue?: T): T {
  return $userdata.get<T>(key, defaultValue) as T;
}

// Listas dos combobox. Sempre `computed`: os rótulos passam pelo i18n e têm de
// reagir à troca de idioma, que acontece nesta mesma tela.
const opcoesIdioma = computed(() => [
  { value: "pt", label: "Português" },
  { value: "es", label: "Español" },
]);

/*
 * Programa que gera e apresenta PowerPoint. O aviso explica o efeito colateral
 * de abrir um arquivo de um programa no outro, e se a escolha não está
 * instalada aqui.
 */
const programasInstalados = ref<{ powerpoint: boolean; libreoffice: boolean } | null>(null);
const motorApresentacao = computed(
  () => getUserData<string>(KEYS.OPTIONS.FILE_PROJECTION.PRESENTATION_ENGINE, "auto") || "auto"
);
const opcoesMotorApresentacao = computed(() => {
  const inst = programasInstalados.value;
  const nome = (id: "powerpoint" | "libreoffice", rotulo: string) =>
    inst && !inst[id] ? `${rotulo} — ${t("options.player.engine_missing")}` : rotulo;
  return [
    { value: "auto", label: t("options.player.engine_auto") },
    { value: "powerpoint", label: nome("powerpoint", "Microsoft PowerPoint") },
    { value: "libreoffice", label: nome("libreoffice", "LibreOffice") },
  ];
});
const dicaMotorApresentacao = computed(() => {
  const m = motorApresentacao.value;
  const inst = programasInstalados.value;
  let dica = t(
    `options.player.engine_hint_${m === "powerpoint" || m === "libreoffice" ? m : "auto"}`
  );
  if (inst && (m === "powerpoint" || m === "libreoffice") && !inst[m]) {
    dica += " " + t("options.player.engine_hint_fallback");
  }
  return dica;
});
onMounted(() => {
  const api = (Platform.api as { pptx?: { status?: (e?: string) => Promise<unknown> } } | null)
    ?.pptx;
  if (!api?.status) return;
  void api
    .status("auto")
    .then((r) => {
      const a = (r as { available?: { powerpoint?: unknown; libreoffice?: unknown } } | null)
        ?.available;
      if (a)
        programasInstalados.value = {
          powerpoint: a.powerpoint === true,
          libreoffice: a.libreoffice === true,
        };
    })
    .catch(() => {});
});

const supportsWindowAnimation = computed(() => isDesktop.value && Platform.platform !== "linux");

const windowAnimation = computed(() => {
  const value = getUserData<string>(KEYS.OPTIONS.WINDOW_ANIMATION, "fade");
  return value === "none" || value === "system" ? value : "fade";
});

const windowAnimationDuration = computed(() => {
  const raw = Number(getUserData<number>(KEYS.OPTIONS.WINDOW_ANIMATION_DURATION, 260));
  return Number.isFinite(raw) && raw > 0 ? Math.round(Math.min(800, Math.max(100, raw))) : 260;
});

const windowAnimationOptions = computed(() => [
  { value: "fade", label: t("options.general.window_animation_fade") },
  { value: "none", label: t("options.general.window_animation_none") },
  { value: "system", label: t("options.general.window_animation_system") },
]);

const opcoesPosicaoFundo = computed(() => opcoesDeAjuste(t));

const opcoesAlinhamento = computed(() => [
  { value: "top", label: t("options.slides.align_top") },
  { value: "center", label: t("options.slides.align_center") },
  { value: "bottom", label: t("options.slides.align_bottom") },
]);

/** O que o duplo clique numa música toca (Músicas, Hinário, Álbum...). */
const opcoesDuploClique = computed(() => [
  { value: "sung", label: t("options.slides.double_click_sung") },
  { value: "playback", label: t("options.slides.double_click_playback") },
  { value: "lyrics", label: t("options.slides.double_click_lyrics") },
  { value: "audio", label: t("options.slides.double_click_audio") },
]);

/** Mesmas escolhas para o Shift + duplo clique, com o playback como padrão. */
const opcoesShiftDuploClique = computed(() => [
  { value: "sung", label: t("options.slides.double_click_sung_plain") },
  { value: "playback", label: t("options.slides.double_click_playback_default") },
  { value: "lyrics", label: t("options.slides.double_click_lyrics") },
  { value: "audio", label: t("options.slides.double_click_audio") },
]);

const opcoesAlinhamentoHorizontal = computed(() => [
  { value: "left", label: t("options.slides.align_left") },
  { value: "center", label: t("options.slides.align_center") },
  { value: "right", label: t("options.slides.align_right") },
]);

const opcoesCaixaTexto = computed(() => [
  { value: "none", label: t("options.slides.case_normal") },
  { value: "capitalize", label: t("options.slides.case_capitalize") },
  { value: "uppercase", label: t("options.slides.case_uppercase") },
]);

const opcoesAcaoYoutube = computed(() => [
  { value: "video", label: t("options.videos.action_video") },
  { value: "link", label: t("options.videos.action_link") },
]);

const opcoesModoVisualizacaoVideo = computed(() => [
  { value: "grid", label: t("options.videos.view_mode_grid") },
  { value: "list", label: t("options.videos.view_mode_list") },
]);

const videoViewMode = computed(() =>
  getUserData<string>(KEYS.OPTIONS.ONLINE_VIDEO_VIEW_MODE, "grid") === "list" ? "list" : "grid"
);

const opcoesMonitor = computed(() => [
  { value: "", label: t("options.slides.none") },
  ...displays.value.map((d) => ({ value: String(d.id), label: d.label || `Monitor ${d.id}` })),
]);

// "normal" é valor legado: não existe em CSS text-transform, e a projeção
// passou a traduzi-lo para "none". O select precisa da mesma tradução, senão
// quem já tinha "normal" salvo abre as Opções com o campo em branco.

/* ---- Helpers de evento para o template (TypeScript strict) ---- */
function $v(e: Event): string {
  return (e.target as HTMLInputElement | HTMLSelectElement).value;
}
function $c(e: Event): boolean {
  return (e.target as HTMLInputElement).checked;
}

/**
 * Uma linha por papel de monitor. Os módulos apontam para papéis, então basta
 * atribuir o monitor aqui uma vez para tudo seguir junto.
 */
const roleRows = computed(() =>
  roles.value.map((state) => ({
    role: state.role,
    label: t(`options.monitors.roles.${state.role}`),
    displayId: state.displayId,
    warning:
      state.status === "pending"
        ? t("options.monitors.roles.missing")
        : state.status === "ambiguous"
          ? t("options.monitors.roles.ambiguous")
          : state.status === "inferred"
            ? t("options.monitors.roles.inferred")
            : "",
  }))
);

// Proporção do monitor usado no preview de fundo: mostra a tela em que o
// fundo realmente vai aparecer, ou seja, a do papel "Projeção". Sem monitor
// atribuído, usa o display físico primário; por último, 16:9.
const bgPreviewEl = ref<HTMLElement | null>(null);
const bgLarguraNatural = ref(0);

function medirImagemDeFundo(e: Event): void {
  bgLarguraNatural.value = (e.target as HTMLImageElement).naturalWidth || 0;
}

/**
 * A prévia agora aplica o mesmo "Ajuste" da projeção.
 *
 * `center` e `tile` desenham a imagem em tamanho natural, então precisam da
 * escala prévia÷monitor — sem ela, uma imagem de 1920px numa caixa de ~280px
 * apareceria gigante e cortada, e o ladrilho mostraria menos de um bloco onde
 * o telão mostra vários.
 */
const estiloDaPrevia = computed(() => {
  const largura = bgPreviewEl.value?.clientWidth ?? 0;
  const monitor = previewMonitorW.value || 0;
  return estiloDeFundo({
    color: bgColor.value,
    imageUrl: currentBgImage.value,
    position: bgPosition.value,
    escala: largura && monitor ? largura / monitor : undefined,
    larguraNatural: bgLarguraNatural.value || undefined,
  });
});

const previewMonitor = computed(() => {
  const projection = roles.value.find((r) => r.role === "projection");
  const selected = displays.value.find((d) => d.id === projection?.displayId);
  const primary = displays.value.find((d) => d.primary);
  const target = selected || primary;
  if (target?.bounds?.width && target?.bounds?.height) {
    return target.bounds;
  }
  return { width: 16, height: 9 };
});

const previewMonitorW: ComputedRef<number> = computed(() => previewMonitor.value.width);
const previewMonitorH: ComputedRef<number> = computed(() => previewMonitor.value.height);

function saveUserData(key: string, value: unknown): void {
  $userdata.set(key, value);
  if (key === KEYS.OPTIONS.SHOW_PROJECTIONS_IN_TASKBAR) {
    void Platform.windows?.setTaskbarVisibility?.(value === true);
  }
  if (key === KEYS.OPTIONS.FONT || key === KEYS.OPTIONS.PROJECTION_FONT) {
    Broadcast.send(BROADCAST_TYPE.SLIDE_FONT_CHANGED, {});
  } else if (key === KEYS.MODULES.BIBLE.FONT) {
    Broadcast.send(BROADCAST_TYPE.BIBLE_FORMAT_CHANGED, {});
  } else if (key === KEYS.OPTIONS.SLIDE.FONT) {
    Broadcast.send(BROADCAST_TYPE.SLIDE_FONT_CHANGED, {});
  } else if (key === KEYS.OPTIONS.UTILITIES_FONT) {
    Broadcast.send(BROADCAST_TYPE.SLIDE_FONT_CHANGED, {});
  }
}

/* ── Wallpaper via IndexedDB ── */

const bgColor = ref(DEFAULT_BACKGROUND_COLOR);
const bgPosition = ref("cover");
let wallpaperBlobUrl = ref("");
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function notifyViews(): void {
  Broadcast.send(BROADCAST_TYPE.WALLPAPER_UPDATE, {});
}

function onBgColorChange(hex: string): void {
  bgColor.value = hex;
  scheduleSave();
}

function onBgPositionChange(valor: string | number | null): void {
  bgPosition.value = String(valor ?? "");
  scheduleSave();
}

async function saveMainBg(): Promise<void> {
  const existing = (await getSetting<any>(MAIN_BACKGROUND_ID).catch(() => ({}))) || {};

  const settings: Settings = {
    id: MAIN_BACKGROUND_ID,
    ...existing,
    color: bgColor.value,
    position: bgPosition.value,
  };
  await saveSetting(settings);
  notifyViews();
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void saveMainBg();
  }, 300);
}

const currentBgImage = computed(() => wallpaperBlobUrl.value);

async function pickBgImage(): Promise<void> {
  const result = await pickImageData();
  if (!result) return;
  const { data, mime } = result;
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  if (wallpaperBlobUrl.value) URL.revokeObjectURL(wallpaperBlobUrl.value);
  wallpaperBlobUrl.value = url;
  await saveSetting({
    id: MAIN_BACKGROUND_ID,
    image: data,
    mime,
    color: bgColor.value,
    position: bgPosition.value,
  });
  notifyViews();
}

async function removeBgImage(): Promise<void> {
  if (wallpaperBlobUrl.value) {
    URL.revokeObjectURL(wallpaperBlobUrl.value);
    wallpaperBlobUrl.value = "";
  }
  const existing = (await getSetting<any>(MAIN_BACKGROUND_ID).catch(() => ({}))) || {};
  await saveSetting({ id: MAIN_BACKGROUND_ID, ...existing, image: null, mime: null });
  notifyViews();
}

onMounted(async () => {
  const s = await getSetting<any>(MAIN_BACKGROUND_ID).catch(() => null);
  if (s) {
    bgColor.value = s.color || DEFAULT_BACKGROUND_COLOR;
    bgPosition.value = s.position || "cover";
    if (s.image) {
      const blob = new Blob([s.image], { type: s.mime || "image/png" });
      wallpaperBlobUrl.value = URL.createObjectURL(blob);
    }
  }
});

onBeforeUnmount(() => {
  if (deferredSectionsTimer) clearTimeout(deferredSectionsTimer);
  // Descarrega o que estiver pendente: fechar o painel logo depois de soltar o
  // mouse cancelaria a gravação sem ela nunca ter acontecido.
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    void saveMainBg();
  }
  if (fpSaveTimer) {
    clearTimeout(fpSaveTimer);
    fpSaveTimer = null;
    void saveFileProjBg();
  }
  if (wallpaperBlobUrl.value) URL.revokeObjectURL(wallpaperBlobUrl.value);
  if (fileProjBlobUrl) URL.revokeObjectURL(fileProjBlobUrl);
});

function restoreTextFormat(): void {
  // Os literais daqui divergiam do que a projeção usa sem configuração —
  // "Restaurar" devolvia um estado que nunca foi o padrão de ninguém.
  saveUserData(KEYS.OPTIONS.SLIDE.TITLE_COLOR, SLIDE_STYLE_DEFAULT.color_cover);
  saveUserData(KEYS.OPTIONS.SLIDE.TEXT_COLOR, SLIDE_STYLE_DEFAULT.color_lyric);
  saveUserData(KEYS.OPTIONS.SLIDE.REPEAT_COLOR, SLIDE_STYLE_DEFAULT.color_repeat);
  saveUserData(KEYS.OPTIONS.SLIDE.AUX_COLOR, SLIDE_STYLE_DEFAULT.color_aux);
  saveUserData(KEYS.OPTIONS.SLIDE.TITLE_SIZE, SLIDE_STYLE_DEFAULT.font_size_cover);
  saveUserData(KEYS.OPTIONS.SLIDE.BODY_SIZE, SLIDE_STYLE_DEFAULT.font_size_lyric);
  saveUserData(KEYS.OPTIONS.SLIDE.AUX_SIZE, SLIDE_STYLE_DEFAULT.font_size_aux);
  saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_OPACITY, SLIDE_STYLE_DEFAULT.text_bg_opacity);
  saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_BLUR_ENABLED, false);
  saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BG_BLUR, SLIDE_STYLE_DEFAULT.text_bg_blur);
  saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_ENABLED, false);
  saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_COLOR, SLIDE_STYLE_DEFAULT.text_border_color);
  saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_WIDTH, 2);
  saveUserData(KEYS.OPTIONS.SLIDE.TEXT_BORDER_RADIUS, 0);
  saveUserData(KEYS.OPTIONS.SLIDE.TEXT_CASE, SLIDE_STYLE_DEFAULT.text_case);
  saveUserData(KEYS.OPTIONS.SLIDE.SHADOW_ENABLED, false);
  saveUserData(KEYS.OPTIONS.SLIDE.SHADOW_COLOR, SLIDE_STYLE_DEFAULT.shadow_color);
  saveUserData(KEYS.OPTIONS.SLIDE.SHADOW_BLUR, 12);
  saveUserData(KEYS.OPTIONS.SLIDE.SHADOW_OFFSET_X, 0);
  saveUserData(KEYS.OPTIONS.SLIDE.SHADOW_OFFSET_Y, 2);
}

const mediaFadeAudio: ComputedRef<boolean> = computed(
  () => $userdata.get<boolean>(KEYS.MODULES.MEDIA.FADE_AUDIO, false)!!
);

const videoProjFullscreen: ComputedRef<boolean> = computed(
  () => $userdata.get<boolean>(KEYS.OPTIONS.ONLINE_VIDEO_PROJECTION.FULLSCREEN, true)!!
);
const videoProjAlwaysOnTop: ComputedRef<boolean> = computed(
  () => $userdata.get<boolean>(KEYS.OPTIONS.ONLINE_VIDEO_PROJECTION.ALWAYS_ON_TOP, true)!!
);
const vidProjShowReturn: ComputedRef<boolean> = computed(
  () => $userdata.get<boolean>(KEYS.OPTIONS.ONLINE_VIDEO_PROJECTION.SHOW_RETURN, false)!!
);

const videoDownload: ComputedRef<boolean> = computed(
  () => $userdata.get<boolean>(KEYS.OPTIONS.ONLINE_VIDEO_PROJECTION.DOWNLOAD, true) !== false
);
const videoMaxHeight: ComputedRef<number> = computed(() =>
  normalizeMaxHeight(
    $userdata.get(KEYS.OPTIONS.ONLINE_VIDEO_PROJECTION.MAX_HEIGHT, DEFAULT_MAX_HEIGHT)
  )
);
const opcoesAlturaVideo = computed(() =>
  MAX_HEIGHTS.map((h) => ({ value: String(h), label: `${h}p` }))
);

const videoCache = ref({ count: 0, size: 0 });

function formatVideoBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

const videoCacheLabel = computed(() =>
  videoCache.value.count
    ? t("options.videos.cache_size", {
        count: videoCache.value.count,
        size: formatVideoBytes(videoCache.value.size),
      })
    : t("options.videos.cache_empty")
);

async function refreshVideoCache(): Promise<void> {
  try {
    const status = await Platform.onlineVideo?.status();
    videoCache.value = { count: status?.count ?? 0, size: status?.size ?? 0 };
  } catch {
    /* sem o main não há o que mostrar */
  }
}

function clearVideoCache(): void {
  $alert.yesno({ title: "options.videos.cache_clear_confirm" }, async (btn?: string) => {
    if (btn !== "yes") return;
    await Platform.onlineVideo?.clear();
    await refreshVideoCache();
  });
}

const {
  loggedIn: youtubeLoggedIn,
  busy: youtubeBusy,
  login: youtubeLogin,
  logout: youtubeLogout,
} = useYoutubeAccount(() => isDesktop.value);

onMounted(() => {
  if (isDesktop.value) void refreshVideoCache();
});

const bibleReturnEnabled: ComputedRef<boolean> = computed(
  () => $userdata.get<boolean>(KEYS.MODULES.BIBLE.SHOW_RETURN, false)!!
);

const fileProjFullscreen: ComputedRef<boolean> = computed(
  () => $userdata.get<boolean>(KEYS.OPTIONS.FILE_PROJECTION.FULLSCREEN, true)!!
);
const fileProjAlwaysOnTop: ComputedRef<boolean> = computed(
  () => $userdata.get<boolean>(KEYS.OPTIONS.FILE_PROJECTION.ALWAYS_ON_TOP, true)!!
);
const fileProjShowReturn: ComputedRef<boolean> = computed(
  () => $userdata.get<boolean>(KEYS.OPTIONS.FILE_PROJECTION.SHOW_RETURN, false)!!
);
const siteProjShowReturn: ComputedRef<boolean> = computed(
  () => $userdata.get<boolean>(KEYS.OPTIONS.SITE_PROJECTION.SHOW_RETURN, false)!!
);

function setMedia(key: string, value: any): void {
  $userdata.set(`modules.media.${key}`, value);
}

const fileProjectionFade: ComputedRef<boolean> = computed(
  () => $userdata.get<boolean>(KEYS.OPTIONS.FILE_PROJECTION.FADE, true)!!
);
const fileProjectionFadeDuration: ComputedRef<number> = computed(
  () => $userdata.get(KEYS.OPTIONS.FILE_PROJECTION.FADE_DURATION, 500)!!
);

/**
 * `Number(x) || 500` engolia o zero: quem digitava 0 para desligar o fade
 * recebia 500ms de volta. E a caixa aceitava até 5000 enquanto o slider ao lado
 * para em 3000, então os dois controles do mesmo valor discordavam.
 */
function duracaoDeFade(bruto: string): number {
  const n = Number(bruto);
  if (!Number.isFinite(n)) return 500;
  return Math.min(3000, Math.max(0, n));
}

function setFileProj(key: string, value: any): void {
  $userdata.set(`options.file_projection.${key}`, value);
}

/* ── Slide backgrounds a partir das bibliotecas ── */

type SlideBgTarget = "slide" | "return_top" | "return_bottom";

const bgLibraryOpen = ref(false);
const bgLibraryTarget = ref<SlideBgTarget | null>(null);

function openBgLibrary(target: SlideBgTarget): void {
  bgLibraryTarget.value = target;
  bgLibraryOpen.value = true;
}

async function readImageFromLibrary(
  url: string
): Promise<{ data: ArrayBuffer; mime: string } | null> {
  try {
    const response = await fetchWithTimeout(url, {
      timeout: NET_TIMEOUT.MEDIA,
      source: "media",
    });
    if (!response.ok) return null;
    return {
      data: await response.arrayBuffer(),
      mime: response.headers.get("content-type") || "image/png",
    };
  } catch {
    return null;
  }
}

async function setSlideBackground(
  target: SlideBgTarget,
  data: ArrayBuffer,
  mime: string
): Promise<void> {
  const blob = new Blob([data], { type: mime });
  if (target === "slide") {
    if (slideBgBlobUrl) URL.revokeObjectURL(slideBgBlobUrl);
    slideBgBlobUrl = URL.createObjectURL(blob);
    slideBgImageUrl.value = slideBgBlobUrl;
    slideBgIsVideo.value = String(mime).startsWith("video/");
    await saveSetting({ id: SLIDE_BG_STORAGE_ID, image: data, mime });
    refreshSlideBg();
    Broadcast.send(BROADCAST_TYPE.SLIDE_BG_CHANGED, {});
    return;
  }
  if (target === "return_top") {
    if (returnTopBlobUrl) URL.revokeObjectURL(returnTopBlobUrl);
    returnTopBlobUrl = URL.createObjectURL(blob);
    returnTopImageUrl.value = returnTopBlobUrl;
    returnTopIsVideo.value = String(mime).startsWith("video/");
    await saveSetting({ id: RETURN_BG_TOP_STORAGE_ID, image: data, mime });
    refreshReturnBg();
    Broadcast.send(BROADCAST_TYPE.RETURN_BG_CHANGED, {});
    return;
  }
  if (returnBottomBlobUrl) URL.revokeObjectURL(returnBottomBlobUrl);
  returnBottomBlobUrl = URL.createObjectURL(blob);
  returnBottomImageUrl.value = returnBottomBlobUrl;
  returnBottomIsVideo.value = String(mime).startsWith("video/");
  await saveSetting({ id: RETURN_BG_BOTTOM_STORAGE_ID, image: data, mime });
  refreshReturnBg();
  Broadcast.send(BROADCAST_TYPE.RETURN_BG_CHANGED, {});
}

async function onBgLibraryPicked(item: { url: string; type: "image" | "video" }): Promise<void> {
  const target = bgLibraryTarget.value;
  bgLibraryTarget.value = null;
  if (!target) return;
  const image = await readImageFromLibrary(item.url);
  if (!image) return;
  await setSlideBackground(target, image.data, image.mime);
}

/* ── Slide Custom Background Image ── */

const SLIDE_BG_STORAGE_ID = "slide_custom_background";
let slideBgBlobUrl: string | null = null;
const slideBgImageUrl = ref("");
const slideBgIsVideo = ref(false);

async function loadDeferredAssets(): Promise<void> {
  if (deferredAssetsLoaded) return;
  deferredAssetsLoaded = true;

  // Estes fundos aparecem apenas em seções fora da viewport inicial. Consultá-los
  // junto com o wallpaper geral monopolizava IndexedDB e a criação de Blob URLs
  // durante a abertura no Windows, mesmo quando o usuário só queria mudar tema
  // ou idioma.
  await Promise.all([loadFileProjBg(), loadSlideBg(), loadReturnBgs()]);
}

async function loadSlideBg(): Promise<void> {
  const s = await getSetting<any>(SLIDE_BG_STORAGE_ID).catch(() => null);
  if (s?.image) {
    if (slideBgBlobUrl) URL.revokeObjectURL(slideBgBlobUrl);
    const blob = new Blob([s.image], { type: s.mime || "image/png" });
    slideBgBlobUrl = URL.createObjectURL(blob);
    slideBgImageUrl.value = slideBgBlobUrl;
    slideBgIsVideo.value = String(s.mime || "").startsWith("video/");
  } else {
    if (slideBgBlobUrl) {
      URL.revokeObjectURL(slideBgBlobUrl);
      slideBgBlobUrl = null;
    }
    slideBgImageUrl.value = "";
    slideBgIsVideo.value = false;
  }
}

async function pickSlideBgImage(): Promise<void> {
  const r = await pickMediaData();
  if (!r) return;
  await setSlideBackground("slide", r.data, r.mime);
}

async function removeSlideBgImage(): Promise<void> {
  if (slideBgBlobUrl) {
    URL.revokeObjectURL(slideBgBlobUrl);
    slideBgBlobUrl = null;
  }
  slideBgImageUrl.value = "";
  slideBgIsVideo.value = false;
  await saveSetting({ id: SLIDE_BG_STORAGE_ID, image: null, mime: null });
  refreshSlideBg();
  Broadcast.send(BROADCAST_TYPE.SLIDE_BG_CHANGED, {});
}

/* ── Return Background Images (top + bottom) ── */

const RETURN_BG_TOP_STORAGE_ID = "return_custom_bg_top";
const RETURN_BG_BOTTOM_STORAGE_ID = "return_custom_bg_bottom";
let returnTopBlobUrl: string | null = null;
let returnBottomBlobUrl: string | null = null;
const returnTopImageUrl = ref("");
const returnBottomImageUrl = ref("");
const returnTopIsVideo = ref(false);
const returnBottomIsVideo = ref(false);

async function loadReturnBgs(): Promise<void> {
  const [top, bottom] = await Promise.all([
    getSetting<any>(RETURN_BG_TOP_STORAGE_ID).catch(() => null),
    getSetting<any>(RETURN_BG_BOTTOM_STORAGE_ID).catch(() => null),
  ]);
  if (top?.image) {
    if (returnTopBlobUrl) URL.revokeObjectURL(returnTopBlobUrl);
    const blob = new Blob([top.image], { type: top.mime || "image/png" });
    returnTopBlobUrl = URL.createObjectURL(blob);
    returnTopImageUrl.value = returnTopBlobUrl;
    returnTopIsVideo.value = String(top.mime || "").startsWith("video/");
  } else {
    if (returnTopBlobUrl) {
      URL.revokeObjectURL(returnTopBlobUrl);
      returnTopBlobUrl = null;
    }
    returnTopImageUrl.value = "";
    returnTopIsVideo.value = false;
  }
  if (bottom?.image) {
    if (returnBottomBlobUrl) URL.revokeObjectURL(returnBottomBlobUrl);
    const blob = new Blob([bottom.image], { type: bottom.mime || "image/png" });
    returnBottomBlobUrl = URL.createObjectURL(blob);
    returnBottomImageUrl.value = returnBottomBlobUrl;
    returnBottomIsVideo.value = String(bottom.mime || "").startsWith("video/");
  } else {
    if (returnBottomBlobUrl) {
      URL.revokeObjectURL(returnBottomBlobUrl);
      returnBottomBlobUrl = null;
    }
    returnBottomImageUrl.value = "";
    returnBottomIsVideo.value = false;
  }
}

async function pickReturnTopImage(): Promise<void> {
  const r = await pickMediaData();
  if (!r) return;
  await setSlideBackground("return_top", r.data, r.mime);
}

async function removeReturnTopImage(): Promise<void> {
  if (returnTopBlobUrl) {
    URL.revokeObjectURL(returnTopBlobUrl);
    returnTopBlobUrl = null;
  }
  returnTopImageUrl.value = "";
  returnTopIsVideo.value = false;
  await saveSetting({ id: RETURN_BG_TOP_STORAGE_ID, image: null, mime: null });
  refreshReturnBg();
  Broadcast.send(BROADCAST_TYPE.RETURN_BG_CHANGED, {});
}

async function pickReturnBottomImage(): Promise<void> {
  const r = await pickMediaData();
  if (!r) return;
  await setSlideBackground("return_bottom", r.data, r.mime);
}

async function removeReturnBottomImage(): Promise<void> {
  if (returnBottomBlobUrl) {
    URL.revokeObjectURL(returnBottomBlobUrl);
    returnBottomBlobUrl = null;
  }
  returnBottomImageUrl.value = "";
  returnBottomIsVideo.value = false;
  await saveSetting({ id: RETURN_BG_BOTTOM_STORAGE_ID, image: null, mime: null });
  refreshReturnBg();
  Broadcast.send(BROADCAST_TYPE.RETURN_BG_CHANGED, {});
}

/* ── File Projection Background ── */

const FP_STORAGE_ID = "file_projection_background";

const fileProjBgEnabled: ComputedRef<boolean> = computed(
  () => $userdata.get(KEYS.OPTIONS.FILE_PROJECTION.BACKGROUND_ENABLED, false) as boolean
);

const fileProjBgColor = ref(DEFAULT_BACKGROUND_COLOR);
const fileProjBgPosition = ref("cover");
const fileProjBgImageUrl = ref("");
let fileProjBlobUrl: string | null = null;

function notifyFileProjViews(): void {
  Broadcast.send(BROADCAST_TYPE.FILE_PROJECTION_BG_UPDATE, {});
}

async function saveFileProjBg(): Promise<void> {
  const existing = (await getSetting<any>(FP_STORAGE_ID).catch(() => ({}))) || {};
  await saveSetting({
    id: FP_STORAGE_ID,
    ...existing,
    color: fileProjBgColor.value,
    position: fileProjBgPosition.value,
  });
  notifyFileProjViews();
}

async function loadFileProjBg(): Promise<void> {
  const s = await getSetting<any>(FP_STORAGE_ID).catch(() => null);
  if (s) {
    fileProjBgColor.value = s.color || DEFAULT_BACKGROUND_COLOR;
    fileProjBgPosition.value = s.position || "cover";
    if (s.image) {
      if (fileProjBlobUrl) URL.revokeObjectURL(fileProjBlobUrl);
      const blob = new Blob([s.image], { type: s.mime || "image/png" });
      fileProjBlobUrl = URL.createObjectURL(blob);
      fileProjBgImageUrl.value = fileProjBlobUrl;
    } else {
      if (fileProjBlobUrl) {
        URL.revokeObjectURL(fileProjBlobUrl);
        fileProjBlobUrl = null;
      }
      fileProjBgImageUrl.value = "";
    }
  } else {
    fileProjBgColor.value = DEFAULT_BACKGROUND_COLOR;
    fileProjBgPosition.value = "cover";
    fileProjBgImageUrl.value = "";
  }
}

async function toggleFileProjBg(e: Event): Promise<void> {
  const checked = (e.target as HTMLInputElement).checked;
  $userdata.set(KEYS.OPTIONS.FILE_PROJECTION.BACKGROUND_ENABLED, checked);
  if (checked) {
    await loadFileProjBg();
    // saveFileProjBg também cria o registro de quem nunca configurou — sem ele
    // o broadcast chega e a projeção não acha o que aplicar.
    await saveFileProjBg();
  } else {
    notifyFileProjViews();
  }
}

/**
 * Timer PRÓPRIO, separado do `saveTimer` do fundo principal.
 *
 * São dois registros e dois broadcasts distintos; compartilhar o timer faria a
 * edição de um cancelar (clearTimeout) a gravação pendente do outro.
 */
let fpSaveTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleFileProjSave(): void {
  if (fpSaveTimer) clearTimeout(fpSaveTimer);
  fpSaveTimer = setTimeout(() => {
    fpSaveTimer = null;
    void saveFileProjBg();
  }, 300);
}

function onFileProjBgColor(hex: string): void {
  fileProjBgColor.value = hex;
  // Sem o debounce, arrastar no seletor de cor gravava no IndexedDB e disparava
  // um broadcast por evento de movimento — com a projeção aberta ao vivo.
  scheduleFileProjSave();
}

function onFileProjBgPosition(valor: string | number | null): void {
  fileProjBgPosition.value = String(valor ?? "");
  scheduleFileProjSave();
}

async function pickFileProjBgImage(): Promise<void> {
  const r = await pickImageData();
  if (!r) return;
  const blob = new Blob([r.data], { type: r.mime });
  if (fileProjBlobUrl) URL.revokeObjectURL(fileProjBlobUrl);
  fileProjBlobUrl = URL.createObjectURL(blob);
  fileProjBgImageUrl.value = fileProjBlobUrl;
  const existing = (await getSetting<any>(FP_STORAGE_ID).catch(() => ({}))) || {};
  await saveSetting({
    id: FP_STORAGE_ID,
    ...existing,
    image: r.data,
    mime: r.mime,
    color: fileProjBgColor.value,
    position: fileProjBgPosition.value,
  });
  notifyFileProjViews();
}

async function removeFileProjBgImage(): Promise<void> {
  if (fileProjBlobUrl) {
    URL.revokeObjectURL(fileProjBlobUrl);
    fileProjBlobUrl = null;
  }
  fileProjBgImageUrl.value = "";
  const existing = (await getSetting<any>(FP_STORAGE_ID).catch(() => ({}))) || {};
  await saveSetting({ id: FP_STORAGE_ID, ...existing, image: null, mime: null });
  notifyFileProjViews();
}

/**
 * Papel escolhido para cada módulo. Carregado sob demanda porque a consulta
 * atravessa o IPC.
 */
const featureRoles = ref<Record<string, string>>({});

function setPref(feature: string, role: string): void {
  featureRoles.value = { ...featureRoles.value, [feature]: role };
  setFeatureRole(feature, role || null);
}

function getPref(feature: string): string {
  if (featureRoles.value[feature] === undefined) {
    featureRoles.value[feature] = "";
    getFeatureRole(feature).then((role) => {
      featureRoles.value = { ...featureRoles.value, [feature]: role ?? "" };
    });
  }
  return featureRoles.value[feature];
}

function changeTheme(selectedTheme: string): void {
  if (!isThemePreference(selectedTheme)) return;
  setTheme(selectedTheme);
}

function changeLanguage(lang: string): void {
  saveUserData(KEYS.OPTIONS.LANGUAGE, lang);
  locale.value = lang;
  $userdata.set("language", lang);
}

const telemetryEnabled = ref(Telemetry.isEnabled());

function toggleTelemetry(enabled: boolean): void {
  telemetryEnabled.value = enabled;
  Telemetry.setEnabled(enabled);
}

async function toggleStartWithOS(enabled: boolean): Promise<void> {
  saveUserData(KEYS.OPTIONS.START_WITH_OS, enabled);
  const api = Platform?.appLogin as { set: (enabled: boolean) => Promise<unknown> } | null;
  if (api?.set) {
    try {
      await api.set(enabled);
    } catch (e) {
      console.warn("[AppMenuOpcoes] setLoginItem falhou:", e);
    }
  }
}

onMounted(async () => {
  const api = Platform?.appLogin as { get: () => Promise<{ openAtLogin: boolean }> } | null;
  if (api?.get) {
    try {
      const cur = await api.get();
      if (cur && typeof cur.openAtLogin === "boolean") {
        $userdata.set(KEYS.OPTIONS.START_WITH_OS, cur.openAtLogin);
      }
    } catch {
      /* ignore */
    }
  }
});
</script>

<style scoped>
/* === Formatação de texto personalizada ==================================
   Substitui .opt-format-grid (3fr 4fr 5fr), onde sombra e borda eram colunas
   irmãs: a linha herdava a altura da coluna mais alta, então o efeito
   desligado reservava o vão inteiro do vizinho ligado.

   Banda A — a tabela dos quatro elementos do slide ao lado dos três
   interruptores de efeito. Altura fixa (~81px), imune aos toggles.
   Banda B — os parâmetros do efeito ligado, em linha cheia, abaixo de tudo. */
.fmt-top {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: var(--lj-space-7);
}

/* --- Banda A · elementos do slide --------------------------------------
   A propriedade é dita uma vez na coluna da esquerda e o elemento uma vez no
   cabeçalho; nenhum rótulo carrega as duas informações (era daí que vinham os
   dois "Texto:"). Cor e tamanho do mesmo elemento ficam na mesma coluna, um
   debaixo do outro. <th scope> dá a leitura em modo de navegação; o nome
   acessível de cada campo vem do aria-label composto no template, porque
   scope não nomeia controle de formulário. */
.fmt-el {
  border-collapse: collapse;
  font-size: var(--lj-text-base);
}

.fmt-el th,
.fmt-el td {
  padding: 0;
  text-align: center;
  vertical-align: middle;
  white-space: nowrap;
}

/* 72px = o campo numérico (64px) com folga para "Repetición" a 12px. Os
   swatches de 38px ficam centrados na mesma trilha: as quatro cores leem
   como a paleta do slide, e cada uma tem o nome do elemento em cima. */
.fmt-el thead th,
.fmt-el tbody td {
  width: 72px;
  padding-left: var(--lj-space-4);
}

.fmt-el thead th {
  padding-bottom: var(--lj-space-2);
  border-bottom: 1px solid var(--lj-surface-border);
  font-weight: var(--lj-weight-medium);
  color: var(--lj-text-muted);
}

/* Cor de texto cheia a 12px: é esta coluna que desambigua os sete campos, e
   não pode ser o texto menos legível do bloco. */
.fmt-el tbody th {
  padding-right: var(--lj-space-4);
  text-align: left;
  font-weight: var(--lj-weight-medium);
  color: var(--lj-text);
}

.fmt-el tbody tr:first-child th,
.fmt-el tbody tr:first-child td {
  padding-top: var(--lj-space-3);
}

.fmt-el tbody tr + tr th,
.fmt-el tbody tr + tr td {
  padding-top: var(--lj-space-2);
}

/* A repetição não tem tamanho próprio: useSlideStyle só sobrescreve a cor, e
   o trecho repetido é desenhado com o tamanho da Letra. A célula fica
   ocupada e diz de onde o valor vem, em vez de sumir da coluna. */
.fmt-el__inherit {
  font-size: var(--lj-text-sm);
  color: var(--lj-text-subtle);
  cursor: help;
}

/* --- Banda A · interruptores de efeito ---------------------------------
   Empilhados: os três ficam sempre na mesma posição, e nenhum deles é
   empurrado quando outro é ligado. */
.fmt-fx {
  display: flex;
  flex-direction: column;
  gap: var(--lj-space-4);
}

/* --- Banda B · parâmetros do efeito ligado -----------------------------
   Linha cheia, abaixo dos interruptores: ligar um efeito não desloca nenhum
   controle existente — só o botão Restaurar desce. O recuo marca a
   subordinação e a etiqueta do primeiro campo ("Cor Sombra:", "Cor da
   borda:") nomeia a linha, sem repetir o texto do interruptor. */
.fmt-params {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--lj-space-3) var(--lj-space-5);
  min-height: var(--lj-ui-h-md);
  padding-left: var(--lj-space-6);
}

.fmt-field {
  display: flex;
  align-items: center;
  gap: var(--lj-space-3);
}

/* O .opt-range global é flex:1 com piso de 80px. Numa linha cheia de ~880px o
   slider solto da Espessura se esticaria por meia tela para uma faixa de 1 a
   10; com pista fixa a linha termina onde o conteúdo termina. */
.fmt-params .opt-range {
  flex: 0 0 110px;
  min-width: 0;
}

.opt-divider {
  height: 1px;
  margin: var(--lj-space-5) 0;
  background: var(--lj-surface-border);
}

/* Imagem de fundo: campos e pré-visualização seguem as mesmas colunas da
   seção, para o monitor não flutuar entre elas. */
.opt-bg {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(400px, 1fr));
  align-items: start;
  column-gap: var(--lj-space-8);
}

.opt-bg-fields {
  min-width: 0;
}

.opt-bg-fields .opt-row:last-child {
  margin-bottom: 0;
}

@media (max-width: 600px) {
  .opt--settings {
    min-width: 0;
    --lj-opt-scroll-pad: var(--lj-space-5);
  }

  .opt--settings .opt-section,
  .opt--settings .opt-bg {
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
  }

  .opt--settings .opt-row {
    min-width: 0;
    flex-direction: column;
    align-items: stretch;
    gap: var(--lj-space-2);
  }

  .opt--settings .opt-section .opt-row:not(.opt-row--col) > .opt-label,
  .opt--settings .opt-label {
    min-width: 0;
    width: 100%;
    flex: 0 0 auto;
  }

  .opt--settings
    .opt-section
    .opt-row
    :is(.opt-select, .select-font, .lj-monitor-select, .lj-select) {
    width: 100%;
    max-width: none;
  }

  .opt--settings .opt-row :deep(.lj-select),
  .opt--settings .opt-row .opt-select,
  .opt--settings .opt-row .opt-input,
  .opt--settings .opt-row .opt-btn {
    min-height: 44px;
    font-size: 16px;
  }

  .opt--settings .opt-checkbox {
    min-height: 44px;
  }

  .opt--settings .opt-row--clock > .opt-hint {
    flex: 0 0 auto;
  }

  .opt--settings .opt-format-block {
    min-width: 0;
    margin-left: 0;
  }

  .fmt-top,
  .fmt-params,
  .opt-format-row {
    min-width: 0;
  }

  .fmt-top {
    overflow-x: auto;
  }

  .fmt-params {
    padding-left: 0;
  }

  .opt--settings .opt-bg-preview-wrap,
  .opt--settings .opt-bg-pick {
    min-width: 0;
    max-width: 100%;
  }

  .opt--settings .opt-bg-empty-text {
    white-space: normal;
  }
}
</style>
