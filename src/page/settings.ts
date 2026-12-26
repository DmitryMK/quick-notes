import { BasePage } from "@zeppos/zml/base-page";
import {
  createWidget,
  deleteWidget,
  widget,
  align,
  text_style,
  prop,
  event,
  setStatusBarVisible,
} from "@zos/ui";
import { getPackageInfo } from "@zos/app";
import { setScrollMode, SCROLL_MODE_FREE } from "@zos/page";
import { back } from "@zos/router";
import {
  SCREEN_WIDTH,
  SCREEN_HEIGHT,
  IS_ROUND,
  SIDE_PAD,
  CONTENT_WIDTH,
  TOP_PAD,
  BOTTOM_PAD,
  GAP,
  FONT,
  SIZES,
  getThemeColors,
  createBgWidget,
  measureTextHeight,
  resetPageScroll,
} from "../utils/ui-helpers";
import { loadState, updatePrefs } from "../utils/storage";
import { getNowContext } from "../utils/clock";
import { serializeForSync } from "../shared/sync-merge";
import { LANGUAGE_OPTIONS, getLanguageLabel, t } from "../shared/i18n";
import type { AppPrefs, AppState, ThemeColors } from "../shared/types";

const SNOOZE_CYCLE = [5, 10, 15, 30];

Page(
  BasePage({
    state: {
      appState: null as AppState | null,
      viewMode: "main" as "main" | "lang" | "about",
      lastViewMode: "main" as "main" | "lang" | "about",
      widgets: [] as any[],
    },

    build() {
      if (typeof setStatusBarVisible === "function") {
        try {
          setStatusBarVisible(false);
        } catch (_) {}
      }
      if (
        typeof setScrollMode === "function" &&
        typeof SCROLL_MODE_FREE !== "undefined"
      ) {
        try {
          setScrollMode({ mode: SCROLL_MODE_FREE });
        } catch (_) {}
      }
      this.state.appState = loadState();
      this.render();
    },

    onResume() {
      this.state.appState = loadState();
      this.render();
    },

    onDestroy() {
      this.clearWidgets();
    },

    clearWidgets() {
      for (const w of this.state.widgets) {
        try {
          deleteWidget(w);
        } catch (_) {}
      }
      this.state.widgets = [];
    },

    addWidget(type: number, props: Record<string, unknown>): any {
      const w = createWidget(type as any, props as any);
      this.state.widgets.push(w);
      return w;
    },

    applyPatch(patch: Partial<AppPrefs>) {
      const appState = this.state.appState || loadState();
      const nowCtx = getNowContext();
      updatePrefs(appState, patch, nowCtx.utcMs);
      this.state.appState = appState;
      if (appState.prefs.phoneSync !== false) {
        try {
          if (typeof this.call === "function") {
            this.call({
              method: "SYNC_STATE",
              params: JSON.stringify(serializeForSync(appState)) as any,
            });
          }
        } catch (_) {}
      }
      this.render();
    },

    renderTopBackButton(
      colors: ThemeColors,
      isLight: boolean,
      headerH: number,
      onTap: () => void,
    ) {
      const backSize = Math.max(48, headerH);
      const backX = IS_ROUND
        ? Math.max(SIDE_PAD, Math.round(SCREEN_WIDTH * 0.14))
        : SIDE_PAD;
      const backBg = this.addWidget(widget.FILL_RECT, {
        x: backX,
        y: TOP_PAD,
        w: backSize,
        h: backSize,
        radius: Math.round(backSize * 0.35),
        color: colors.surface,
      });
      const backIconSize = Math.round(backSize * 0.56);
      const backIcon = this.addWidget(widget.IMG, {
        x: backX + Math.floor((backSize - backIconSize) / 2),
        y: TOP_PAD + Math.floor((backSize - backIconSize) / 2),
        w: backIconSize,
        h: backIconSize,
        src: isLight ? "ic_back_l.png" : "ic_back_d.png",
        auto_scale: true,
        auto_scale_obj_fit: false,
      });
      const setBackColor = (col: number) => {
        if (backBg && typeof backBg.setProperty === "function") {
          try {
            backBg.setProperty(prop.COLOR, col);
          } catch (_) {}
        }
      };
      let downX = 0;
      let downY = 0;
      let active = false;
      let dragged = false;
      for (const target of [backBg, backIcon]) {
        if (!target || typeof target.addEventListener !== "function") continue;
        target.addEventListener(event.CLICK_DOWN, (infoObj: any) => {
          active = true;
          dragged = false;
          downX = infoObj && typeof infoObj.x === "number" ? infoObj.x : 0;
          downY = infoObj && typeof infoObj.y === "number" ? infoObj.y : 0;
          setBackColor(colors.surfacePress);
        });
        target.addEventListener(event.MOVE, (infoObj: any) => {
          if (!active) return;
          const mx =
            infoObj && typeof infoObj.x === "number" ? infoObj.x : downX;
          const my =
            infoObj && typeof infoObj.y === "number" ? infoObj.y : downY;
          if (Math.abs(mx - downX) > 12 || Math.abs(my - downY) > 12) {
            dragged = true;
            setBackColor(colors.surface);
          }
        });
        target.addEventListener(event.MOVE_OUT, () => {
          if (active) {
            dragged = true;
            setBackColor(colors.surface);
          }
        });
        target.addEventListener(event.CLICK_UP, () => {
          setBackColor(colors.surface);
          if (active && !dragged && typeof onTap === "function") {
            onTap();
          }
          active = false;
          dragged = false;
        });
      }
      const titleX = backX + backSize + 6;
      const titleW = Math.max(80, SCREEN_WIDTH - titleX * 2);
      return { backSize, titleX, titleW };
    },

    getAppVersion() {
      try {
        if (typeof getPackageInfo === "function") {
          const pkg = getPackageInfo() as {
            version?: string | { name?: string };
          } | null;
          if (pkg && typeof pkg.version === "string" && pkg.version.trim()) {
            return pkg.version.trim();
          }
          if (
            pkg &&
            pkg.version &&
            typeof pkg.version === "object" &&
            typeof pkg.version.name === "string" &&
            pkg.version.name.trim()
          ) {
            return pkg.version.name.trim();
          }
        }
      } catch (_) {}
      return "0.2.0";
    },

    render() {
      this.clearWidgets();
      const appState = this.state.appState || loadState();
      const prefs = appState.prefs || {};
      const isLight = prefs.theme === "light";
      const colors = getThemeColors(prefs.theme);
      const lang = prefs.language || "en";

      if (this.state.viewMode === "lang") {
        this.renderLanguagePicker(colors, lang, isLight);
      } else if (this.state.viewMode === "about") {
        this.renderAbout(colors, lang, isLight);
      } else {
        this.renderMain(prefs, colors, lang);
      }

      if (this.state.lastViewMode !== this.state.viewMode) {
        this.state.lastViewMode = this.state.viewMode;
        resetPageScroll();
      }
    },

    renderMain(prefs: AppPrefs, colors: ThemeColors, lang: string) {
      const isLight = prefs.theme === "light";
      const syncEnabled = prefs.phoneSync !== false;
      const titleH = Math.ceil(FONT.title * 1.2);
      const headerH = Math.max(titleH, 48);
      const availH = SCREEN_HEIGHT - (TOP_PAD + headerH + GAP) - BOTTOM_PAD;
      const rowH = Math.max(66, Math.floor((availH - GAP * 4) / 5));
      const radius = Math.round(rowH * 0.35);
      const totalH = Math.max(
        SCREEN_HEIGHT,
        TOP_PAD + headerH + GAP + 5 * rowH + 4 * GAP + BOTTOM_PAD,
      );

      createBgWidget(
        (type, props) => this.addWidget(type, props),
        colors,
        totalH,
      );
      let y = TOP_PAD;

      const { titleX, titleW } = this.renderTopBackButton(
        colors,
        isLight,
        headerH,
        () => back(),
      );
      this.addWidget(widget.TEXT, {
        x: titleX,
        y,
        w: titleW,
        h: headerH,
        text: t(lang, "settingsTitle"),
        color: colors.text,
        text_size: FONT.title,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
      });
      y += headerH + GAP;

      // Theme toggle
      this.addWidget(widget.BUTTON, {
        x: SIDE_PAD,
        y,
        w: CONTENT_WIDTH,
        h: rowH,
        radius,
        normal_color: colors.surface,
        press_color: colors.surfacePress,
        text: `${t(lang, "themeLabel")}: ${t(lang, isLight ? "themeLight" : "themeDark")}`,
        text_size: FONT.chip,
        color: colors.noteAccent,
        click_func: () =>
          this.applyPatch({ theme: isLight ? "dark" : "light" }),
      });
      y += rowH + GAP;

      // Language picker trigger
      this.addWidget(widget.BUTTON, {
        x: SIDE_PAD,
        y,
        w: CONTENT_WIDTH,
        h: rowH,
        radius,
        normal_color: colors.surface,
        press_color: colors.surfacePress,
        text: `${t(lang, "languageLabel")}: ${getLanguageLabel(lang)}`,
        text_size: FONT.chip,
        color: colors.text,
        click_func: () => {
          this.state.viewMode = "lang";
          this.render();
        },
      });
      y += rowH + GAP;

      // Snooze duration cycle
      const curSnooze = SNOOZE_CYCLE.includes(Number(prefs.snoozeMin))
        ? Number(prefs.snoozeMin)
        : 5;
      this.addWidget(widget.BUTTON, {
        x: SIDE_PAD,
        y,
        w: CONTENT_WIDTH,
        h: rowH,
        radius,
        normal_color: colors.surface,
        press_color: colors.surfacePress,
        text: `${t(lang, "snoozeLabel")}: ${t(lang, "minUnit", { n: curSnooze })}`,
        text_size: FONT.chip,
        color: colors.remAccent,
        click_func: () => {
          const next =
            SNOOZE_CYCLE[
              (SNOOZE_CYCLE.indexOf(curSnooze) + 1) % SNOOZE_CYCLE.length
            ];
          this.applyPatch({ snoozeMin: next });
        },
      });
      y += rowH + GAP;

      // Phone sync toggle
      this.addWidget(widget.BUTTON, {
        x: SIDE_PAD,
        y,
        w: CONTENT_WIDTH,
        h: rowH,
        radius,
        normal_color: colors.surface,
        press_color: colors.surfacePress,
        text: `${t(lang, "phoneSyncLabel")}: ${t(lang, syncEnabled ? "syncOn" : "syncOff")}`,
        text_size: FONT.chip,
        color: syncEnabled ? colors.noteAccent : colors.muted,
        click_func: () => this.applyPatch({ phoneSync: !syncEnabled }),
      });
      y += rowH + GAP;

      // About section trigger
      this.addWidget(widget.BUTTON, {
        x: SIDE_PAD,
        y,
        w: CONTENT_WIDTH,
        h: rowH,
        radius,
        normal_color: colors.surface,
        press_color: colors.surfacePress,
        text: t(lang, "aboutTitle"),
        text_size: FONT.chip,
        color: colors.text,
        click_func: () => {
          this.state.viewMode = "about";
          this.render();
        },
      });
      y += rowH + BOTTOM_PAD;

      this.addWidget(widget.FILL_RECT, {
        x: 0,
        y,
        w: 1,
        h: 1,
        color: colors.bg,
      });
    },

    renderAbout(colors: ThemeColors, lang: string, isLight: boolean) {
      const titleH = Math.ceil(FONT.title * 1.2);
      const headerH = Math.max(titleH, 48);
      const version = this.getAppVersion();
      const aboutText = [
        "Voice & typed notes with reminders and phone sync.",
        "",
        `Version: ${version}`,
        "License: MIT",
        "GitHub: https://github.com/DmitryMK/quick-notes",
      ].join("\n");

      const innerW = CONTENT_WIDTH - SIZES.cardPadX * 2;
      const textH = measureTextHeight(aboutText, FONT.status, innerW);
      const cardTop = TOP_PAD + headerH + GAP;
      const minCardH = Math.max(160, SCREEN_HEIGHT - cardTop - BOTTOM_PAD);
      const cardH = Math.max(minCardH, textH + SIZES.cardPadY * 2);
      const totalH = Math.max(SCREEN_HEIGHT, cardTop + cardH + BOTTOM_PAD);

      createBgWidget(
        (type, props) => this.addWidget(type, props),
        colors,
        totalH,
      );

      const { titleX, titleW } = this.renderTopBackButton(
        colors,
        isLight,
        headerH,
        () => {
          this.state.viewMode = "main";
          this.render();
        },
      );
      this.addWidget(widget.TEXT, {
        x: titleX,
        y: TOP_PAD,
        w: titleW,
        h: headerH,
        text: t(lang, "aboutTitle"),
        color: colors.text,
        text_size: FONT.title,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
      });

      this.addWidget(widget.FILL_RECT, {
        x: SIDE_PAD,
        y: cardTop,
        w: CONTENT_WIDTH,
        h: cardH,
        radius: SIZES.cardRadius,
        color: colors.surface,
      });

      this.addWidget(widget.TEXT, {
        x: SIDE_PAD + SIZES.cardPadX,
        y: cardTop + SIZES.cardPadY,
        w: innerW,
        h: cardH - SIZES.cardPadY * 2,
        text: aboutText,
        color: colors.text,
        text_size: FONT.status,
        align_h: align.LEFT,
        align_v: align.TOP,
        text_style: text_style.WRAP,
      });

      this.addWidget(widget.FILL_RECT, {
        x: 0,
        y: cardTop + cardH + BOTTOM_PAD,
        w: 1,
        h: 1,
        color: colors.bg,
      });
    },

    renderLanguagePicker(colors: ThemeColors, lang: string, isLight: boolean) {
      const titleH = Math.ceil(FONT.title * 1.2);
      const headerH = Math.max(titleH, 48);
      const rowH = Math.max(66, Math.round(SIZES.chipH));
      const totalH =
        TOP_PAD +
        headerH +
        GAP +
        (LANGUAGE_OPTIONS.length + 1) * (rowH + GAP) +
        BOTTOM_PAD;

      createBgWidget(
        (type, props) => this.addWidget(type, props),
        colors,
        totalH,
      );
      let y = TOP_PAD;

      const { titleX, titleW } = this.renderTopBackButton(
        colors,
        isLight,
        headerH,
        () => {
          this.state.viewMode = "main";
          this.render();
        },
      );
      this.addWidget(widget.TEXT, {
        x: titleX,
        y,
        w: titleW,
        h: headerH,
        text: t(lang, "selectLanguage"),
        color: colors.text,
        text_size: FONT.title,
        align_h: align.CENTER_H,
        align_v: align.CENTER_V,
      });
      y += headerH + GAP;

      for (const opt of LANGUAGE_OPTIONS) {
        const selected = opt.value === lang;
        this.addWidget(widget.BUTTON, {
          x: SIDE_PAD,
          y,
          w: CONTENT_WIDTH,
          h: rowH,
          radius: Math.round(rowH * 0.35),
          normal_color: selected ? colors.notePrimary : colors.surface,
          press_color: selected ? colors.notePress : colors.surfacePress,
          text: opt.name,
          text_size: FONT.chip,
          color: selected ? colors.onPrimary : colors.text,
          click_func: () => {
            this.state.viewMode = "main";
            this.applyPatch({ language: opt.value });
          },
        });
        y += rowH + GAP;
      }

      this.addWidget(widget.BUTTON, {
        x: SIDE_PAD,
        y,
        w: CONTENT_WIDTH,
        h: rowH,
        radius: Math.round(rowH * 0.35),
        normal_color: colors.cardAlt,
        press_color: colors.surfacePress,
        text: t(lang, "back"),
        text_size: FONT.chip,
        color: colors.muted,
        click_func: () => {
          this.state.viewMode = "main";
          this.render();
        },
      });
      y += rowH + BOTTOM_PAD;

      this.addWidget(widget.FILL_RECT, {
        x: 0,
        y,
        w: 1,
        h: 1,
        color: colors.bg,
      });
    },
  }),
);
