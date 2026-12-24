// Copyright © 2026 Christopher Snow.
// Official Material Symbols Rounded SVGs © Google, Apache-2.0.
// The accompanying header-controls.LICENSE.txt is bundled with this module.
import { choiceGroup } from "./settings-choice.mjs";
const symbols = {
  terminal: {
    viewBox: "0 -960 960 960",
    body: '<path d="M160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v480q0 33-23.5 56.5T800-160H160Zm0-80h640v-400H160v400Zm187-200-76-76q-12-12-11.5-28t12.5-28q12-11 28-11.5t28 11.5l104 104q12 12 12 28t-12 28L328-308q-11 11-27.5 11.5T272-308q-11-11-11-28t11-28l75-76Zm173 160q-17 0-28.5-11.5T480-320q0-17 11.5-28.5T520-360h160q17 0 28.5 11.5T720-320q0 17-11.5 28.5T680-280H520Z"/>',
  },
  check: {
    viewBox: "0 -960 960 960",
    body: '<path d="m389-369 299-299q10.91-11 25.45-11Q728-679 739-668t11 25.58q0 14.58-10.61 25.19L415-292q-10.91 11-25.45 11Q375-281 364-292L221-435q-11-11-11-25.5t11-25.5q11-11 25.67-11 14.66 0 25.33 11l117 117Z"/>',
  },
  // Added for the NEW Manuals control (manuals.mjs); official path from the
  // course's bundled src/icons/material/menu_book.svg.
  menu_book: {
    viewBox: "0 -960 960 960",
    body: '<path d="M260-320q47 0 91.5 10.5T440-278v-394q-41-24-87-36t-93-12q-36 0-71.5 7T120-692v396q35-12 69.5-18t70.5-6Zm260 42q44-21 88.5-31.5T700-320q36 0 70.5 6t69.5 18v-396q-33-14-68.5-21t-71.5-7q-47 0-93 12t-87 36v394Zm-40 97q-14 0-26.5-3.5T430-194q-39-23-82-34.5T260-240q-42 0-82.5 11T100-198q-21 11-40.5-1T40-234v-482q0-11 5.5-21T62-752q46-24 96-36t102-12q58 0 113.5 15T480-740q51-30 106.5-45T700-800q52 0 102 12t96 36q11 5 16.5 15t5.5 21v482q0 23-19.5 35t-40.5 1q-37-20-77.5-31T700-240q-45 0-88 11.5T530-194q-11 6-23.5 9.5T480-181ZM280-494Zm280-115q0-9 6.5-18.5T581-640q29-10 58-15t61-5q20 0 39.5 2.5T778-651q9 2 15.5 10t6.5 18q0 17-11 25t-28 4q-14-3-29.5-4.5T700-600q-26 0-51 5t-48 13q-18 7-29.5-1T560-609Zm0 220q0-9 6.5-18.5T581-420q29-10 58-15t61-5q20 0 39.5 2.5T778-431q9 2 15.5 10t6.5 18q0 17-11 25t-28 4q-14-3-29.5-4.5T700-380q-26 0-51 4.5T601-363q-18 7-29.5-.5T560-389Zm0-110q0-9 6.5-18.5T581-530q29-10 58-15t61-5q20 0 39.5 2.5T778-541q9 2 15.5 10t6.5 18q0 17-11 25t-28 4q-14-3-29.5-4.5T700-490q-26 0-51 5t-48 13q-18 7-29.5-1T560-499Z"/>',
  },
  // For the NEW Calculator control (calculator.mjs); official path, same source as the next two.
  calculate: {
    viewBox: "0 -960 960 960",
    body: '<path d="M320-320v50q0 13 8.5 21.5T350-240q13 0 21.5-8.5T380-270v-50h50q13 0 21.5-8.5T460-350q0-13-8.5-21.5T430-380h-50v-50q0-13-8.5-21.5T350-460q-13 0-21.5 8.5T320-430v50h-50q-13 0-21.5 8.5T240-350q0 13 8.5 21.5T270-320h50Zm230 50h140q13 0 21.5-8.5T720-300q0-13-8.5-21.5T690-330H550q-13 0-21.5 8.5T520-300q0 13 8.5 21.5T550-270Zm0-100h140q13 0 21.5-8.5T720-400q0-13-8.5-21.5T690-430H550q-13 0-21.5 8.5T520-400q0 13 8.5 21.5T550-370Zm70-208 35 35q9 9 21 9t21-9q8-8 8.5-20.5T698-585l-36-37 35-35q9-9 9-21t-9-21q-9-9-21-9t-21 9l-35 35-35-35q-9-9-21-9t-21 9q-9 9-9 21t9 21l35 35-36 37q-8 9-8 21t9 21q9 9 21 9t21-9l35-35Zm-340-14h140q13 0 21.5-8.5T450-622q0-13-8.5-21.5T420-652H280q-13 0-21.5 8.5T250-622q0 13 8.5 21.5T280-592Zm-80 472q-33 0-56.5-23.5T120-200v-560q0-33 23.5-56.5T200-840h560q33 0 56.5 23.5T840-760v560q0 33-23.5 56.5T760-120H200Zm0-80h560v-560H200v560Zm0-560v560-560Z"/>',
  },
  // For the Source and licences header link and the Settings control; official
  // paths from Google material-design-icons at the revision NOTICES.md names.
  license: {
    viewBox: "0 -960 960 960",
    body: '<path d="M480-440q-50 0-85-35t-35-85q0-50 35-85t85-35q50 0 85 35t35 85q0 50-35 85t-85 35Zm0 320L293-58q-20 7-36.5-5T240-95v-254q-38-42-59-96t-21-115q0-134 93-227t227-93q134 0 227 93t93 227q0 61-21 115t-59 96v254q0 20-16.5 32T667-58l-187-62Zm0-200q100 0 170-70t70-170q0-100-70-170t-170-70q-100 0-170 70t-70 170q0 100 70 170t170 70ZM320-159l160-41 160 41v-124q-35 20-75.5 31.5T480-240q-44 0-84.5-11.5T320-283v124Zm160-62Z"/>',
  },
  settings: {
    viewBox: "0 -960 960 960",
    body: '<path d="M433-80q-27 0-46.5-18T363-142l-9-66q-13-5-24.5-12T307-235l-62 26q-25 11-50 2t-39-32l-47-82q-14-23-8-49t27-43l53-40q-1-7-1-13.5v-27q0-6.5 1-13.5l-53-40q-21-17-27-43t8-49l47-82q14-23 39-32t50 2l62 26q11-8 23-15t24-12l9-66q4-26 23.5-44t46.5-18h94q27 0 46.5 18t23.5 44l9 66q13 5 24.5 12t22.5 15l62-26q25-11 50-2t39 32l47 82q14 23 8 49t-27 43l-53 40q1 7 1 13.5v27q0 6.5-2 13.5l53 40q21 17 27 43t-8 49l-48 82q-14 23-39 32t-50-2l-60-26q-11 8-23 15t-24 12l-9 66q-4 26-23.5 44T527-80h-94Zm7-80h79l14-106q31-8 57.5-23.5T639-327l99 41 39-68-86-65q5-14 7-29.5t2-31.5q0-16-2-31.5t-7-29.5l86-65-39-68-99 42q-22-23-48.5-38.5T533-694l-13-106h-79l-14 106q-31 8-57.5 23.5T321-633l-99-41-39 68 86 64q-5 15-7 30t-2 32q0 16 2 31t7 30l-86 65 39 68 99-42q22 23 48.5 38.5T427-266l13 106Zm42-180q58 0 99-41t41-99q0-58-41-99t-99-41q-59 0-99.5 41T342-480q0 58 40.5 99t99.5 41Zm-2-140Z"/>',
  },
};
export const icon = (name) =>
  `<svg data-symbol="${name}" width="24" height="24" viewBox="${symbols[name].viewBox}" aria-hidden="true" focusable="false">${symbols[name].body}</svg>`;
// Shared status overlay: Pico's 15px bottom-right badge. Glyph, not colour
// alone, communicates the state. Update remains distinct from offline readiness.
export const badgeGlyph = {
  saved: icon("check"),
  ready: icon("check"),
  busy: '<svg viewBox="0 0 12 12"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M10.5 6A4.5 4.5 0 1 1 6 1.5"/></svg>',
  neutral: '<svg viewBox="0 0 12 12"><circle cx="6" cy="6" r="2.4"/></svg>',
  unavailable: '<svg viewBox="0 0 12 12"><path d="M5 1h2v6H5z"/><circle cx="6" cy="9.5" r="1.1"/></svg>',
  paused: '<svg viewBox="0 0 12 12"><path d="M2.5 2h2.5v8H2.5zm4.5 0h2.5v8H7z"/></svg>',
  update: '<svg viewBox="0 0 12 12"><path fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" d="M6 10V2M2.5 5.5 6 2l3.5 3.5"/></svg>',
};
const badge = (state) => badgeGlyph[state]
  ? `<span class="lab-header-badge" data-badge="${state}" aria-hidden="true">${badgeGlyph[state]}</span>`
  : "";
const set = (node, name, value) => {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
};

const defaultText = {
  settings: "Settings",
  close: "Close",
  theme: "Theme",
  themes: { light: "Light", dark: "Dark", device: "Same as device" },
  // The status in the control's accessible name: a badge's glyph in words.
  states: {
    saved: "saved for offline use",
    busy: "saving for offline use",
    update: "update available",
    neutral: "not saved for offline use",
    unavailable: "offline copy unavailable",
    paused: "saving paused",
    runtimeSaved: "Linux is saved on this device",
  },
};
// Text options of the separate Offline and Theme controls, before Settings.
const oldText = ["offline", "status", "offlineLabel", "switchTo"];
/** The course's own header link to its Source and licences block. It stays a
 *  plain link with its own text; this adds the icon and the control styling. */
const SOURCES = "header a[data-source-link]";
/** The home link: a mark (an element with aria-hidden="true", or an image) and
 *  the course name as text. On a narrow phone the name shows where it fits and
 *  otherwise stays as the link's accessible name. Without a mark it always shows. */
const BRAND = "header .brand, header [data-home]";
/** A theme control of the course's own. Its handler and its storage stay in charge. */
const THEME =
  "header #theme,header #theme-toggle,header .theme-toggle,header .theme-button";
const warn = (message) =>
  console.warn(
    `mountHeaderControls: ${message} See platform/shell/README.md, "The Settings control".`,
  );
/** The theme choice behind the panel's group: which choices there are, which one
 *  is made, and how to make one. themeKey names the course's own storage key. */
function themeChoice({ control, themeKey, baseMeta }) {
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  const resolved = () =>
    ["dark", "light"].includes(root.dataset.theme)
      ? root.dataset.theme
      : system.matches
        ? "dark"
        : "light";
  if (control && themeKey)
    warn(
      "themeKey is ignored while the course has its own theme control in the header. Remove that control and its handler.",
    );
  if (control?.tagName === "SELECT") {
    const values = [...control.options].map((option) => option.value);
    const device = values.find((value) => !["light", "dark"].includes(value));
    const choices = ["light", "dark"].filter((name) => values.includes(name));
    if (device !== undefined) choices.push("device");
    return {
      choices,
      late: true,
      get: () =>
        choices.includes(control.value) ? control.value : choices.includes("device") ? "device" : resolved(),
      set(choice) {
        control.value = choice === "device" ? device : choice;
        control.dispatchEvent(new Event("change", { bubbles: true }));
      },
    };
  }
  if (control) {
    // A button that switches between two themes cannot go back to the device's.
    warn(
      'the course\'s own theme button has no "same as device" choice, so Settings leaves it out. Remove the button and its handler, and pass themeKey.',
    );
    return {
      choices: ["light", "dark"],
      late: true,
      get: resolved,
      set: () => control.click(),
    };
  }
  const base = new URL(
    document.querySelector(`meta[name="${baseMeta}"]`)?.content || "./",
    location.href,
  );
  const key = themeKey ?? base.pathname + ":header-theme";
  // Without a key of the course's own, each tab keeps its choice, as before.
  const stores = () => (themeKey ? [localStorage] : [sessionStorage, localStorage]);
  let choice;
  const apply = (value) => {
    choice = ["dark", "light"].includes(value) ? value : "device";
    root.dataset.theme =
      choice === "device" ? (system.matches ? "dark" : "light") : choice;
    root.style.colorScheme = root.dataset.theme;
  };
  let stored;
  try {
    for (const store of stores()) stored ||= store.getItem(key);
  } catch {
    /* Works for this visit. */
  }
  apply(stored);
  system.addEventListener("change", () => {
    if (choice === "device") apply();
  });
  return {
    choices: ["light", "dark", "device"],
    get: () => choice,
    set(value) {
      apply(value);
      try {
        for (const store of stores()) {
          if (choice === "device") store.removeItem(key);
          else store.setItem(key, choice);
        }
      } catch {
        /* Keep the current visit usable. */
      }
    },
  };
}
/** A Settings control and an empty panel, for a course with no App status of its own. */
function createPanel(text, before) {
  const control = document.createElement("button");
  control.type = "button";
  control.id = "app-status-open";
  control.setAttribute("aria-haspopup", "dialog");
  const panel = document.createElement("dialog");
  panel.id = "app-status-dialog";
  panel.setAttribute("aria-labelledby", "app-status-title");
  const heading = document.createElement("div");
  heading.className = "status-heading";
  const title = document.createElement("h2");
  title.id = "app-status-title";
  const close = document.createElement("button");
  close.type = "button";
  close.autofocus = true;
  close.textContent = text.close;
  heading.append(title, close);
  panel.append(heading);
  before(control);
  document.body.append(panel);
  control.addEventListener("click", () => panel.showModal());
  close.addEventListener("click", () => panel.close());
  return { control, panel };
}
/** The panel's title, theme group and the place for a course's own rows, above
 *  what the panel already holds. */
function fillPanel(panel, text, theme) {
  const title =
    document.getElementById(panel.getAttribute("aria-labelledby")) ??
    panel.querySelector("h1,h2");
  if (title) title.textContent = text.settings;
  const { element: group, show } = choiceGroup({
    id: "settings-theme",
    label: text.theme,
    options: theme.choices.map((value) => ({ value, label: text.themes[value] })),
    pick: theme.set,
  });
  // The course's own handlers attach by the time the page has loaded.
  if (theme.late && document.readyState !== "complete") {
    group.disabled = true;
    addEventListener("load", () => (group.disabled = false), { once: true });
  }
  const rows = document.createElement("div");
  rows.id = "settings-course-rows";
  const body = [...panel.children].find(
    (node) => node.tagName !== "BUTTON" && !node.contains(title),
  );
  panel.insertBefore(group, body ?? null);
  group.after(rows);
  return () => show(theme.get());
}
/** One Settings control in the header, and its panel. The App status control and
 *  dialog become them; their handlers, storage and verified state stay native. */
export function mountHeaderControls({
  statusOnly = false,
  baseMeta = "gpu-base",
  themeKey,
  runnerSelector = "#code-runner-open,#runner-open",
  sourcesSelector = SOURCES,
  brandSelector = BRAND,
  text: custom = {},
} = {}) {
  const text = {
    ...defaultText,
    ...custom,
    themes: { ...defaultText.themes, ...custom.themes },
    states: { ...defaultText.states, ...custom.states },
  };
  const ignored = oldText.filter((name) => name in custom);
  if (ignored.length)
    warn(`these text options are ignored: ${ignored.join(", ")}.`);
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  const legacy = document.querySelector(THEME);
  let settings =
    document.getElementById("app-status-open") ||
    (statusOnly && document.getElementById("status-open")) ||
    null;
  let panel =
    settings &&
    (document.getElementById(settings.getAttribute("aria-controls")) ||
      document.getElementById("app-status-dialog"));
  const place = document.querySelector(
    "header :is(.site-nav,.header-actions,.top-actions,.global-nav),header nav,header",
  );
  if (!settings && place && (legacy || themeKey))
    ({ control: settings, panel } = createPanel(text, (control) =>
      legacy ? (legacy.closest("label") ?? legacy).before(control) : place.append(control),
    ));
  // The choice made on an earlier visit applies with or without a panel.
  const theme =
    (panel || (!legacy && (settings || themeKey))) &&
    themeChoice({ control: legacy, themeKey, baseMeta });
  let showTheme = () => {};
  if (panel) {
    showTheme = fillPanel(panel, text, theme);
    // Out of the header, but still in the page for the course's own code.
    const old = legacy?.closest("label") ?? legacy;
    if (old) {
      old.hidden = true;
      old.dataset.headerReplaced = "";
    }
  } else if (settings) {
    warn(
      "the App status control has no dialog (aria-controls, or #app-status-dialog), so the theme choice is not in Settings and the course's own theme control stays in the header.",
    );
  }
  const header = settings?.closest("header");
  let queued = false;
  const schedule = () => {
    if (!queued) {
      queued = true;
      queueMicrotask(() => {
        queued = false;
        render();
      });
    }
  };
  function decorateSettings() {
    if (!settings) return;
    // Keep native status nodes and their references; they leave the screen.
    for (const node of [...settings.childNodes]) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
        const label = document.createElement("span");
        label.hidden = true;
        node.replaceWith(label);
        label.append(node);
      }
    }
    settings.classList.add("lab-header-control");
    settings.dataset.headerAction = "settings";
    // A runtime save (runtime-offline.mjs) shows as busy too.
    const { runtimeState, offlineState = "none" } = settings.dataset;
    const state =
      runtimeState === "busy"
        ? "busy"
        : runtimeState === "paused" && offlineState === "none"
          ? "paused"
          : offlineState;
    let visual = settings.querySelector(":scope > .lab-header-visual");
    if (!visual || visual.dataset.key !== state) {
      visual?.remove();
      visual = document.createElement("span");
      visual.className = "lab-header-visual";
      visual.setAttribute("aria-hidden", "true");
      visual.dataset.key = state;
      visual.innerHTML = icon("settings") + badge(state);
      settings.append(visual);
    }
    let caption = settings.querySelector(":scope > .lab-header-label");
    if (!caption) {
      caption = document.createElement("span");
      caption.className = "lab-header-label";
      caption.setAttribute("data-header-label", "");
      caption.setAttribute("aria-hidden", "true");
      settings.append(caption);
    }
    if (visual.nextElementSibling !== caption)
      settings.insertBefore(visual, caption);
    if (caption.textContent !== text.settings)
      caption.textContent = text.settings;
    if (!statusOnly && document.getElementById("app-status-summary"))
      set(settings, "aria-describedby", "app-status-summary offline-status");
    const status =
      text.states[state] ??
      (runtimeState === "saved" ? text.states.runtimeSaved : "");
    const label = status ? `${text.settings}: ${status}` : text.settings;
    const description = statusOnly
      ? ""
      : ["app-status-summary", "offline-status", "runtime-offline-status"]
          .map((id) =>
            document
              .getElementById(id)
              ?.textContent?.trim()
              .replace(/[.!?]+$/, ""),
          )
          .filter(Boolean)
          .filter((value, index, values) => values.indexOf(value) === index)
          .join(". ");
    set(settings, "aria-label", label);
    set(
      settings,
      "title",
      description ? `${text.settings}: ${description}` : label,
    );
  }
  function decorateRunner() {
    const control = header?.querySelector(runnerSelector);
    if (!control) return;
    control.classList.add("lab-header-runner");
    control.dataset.headerAction = "runner";
    // Keep native status nodes and their references intact as the runtime changes state.
    for (const node of [...control.childNodes]) {
      if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
        const label = document.createElement("span");
        label.className = "lab-runner-label";
        node.replaceWith(label);
        label.append(node);
      }
    }
    let visual = control.querySelector(":scope > .lab-runner-icon");
    if (!visual) {
      visual = document.createElement("span");
      visual.className = "lab-runner-icon lab-header-visual";
      visual.setAttribute("aria-hidden", "true");
      visual.innerHTML = icon("terminal");
      control.prepend(visual);
    }
    const state = control.dataset.runnerAvailability || "neutral";
    if (visual.dataset.key !== state) {
      visual.dataset.key = state;
      visual.querySelector(".lab-header-badge")?.remove();
      visual.insertAdjacentHTML("beforeend", badge(state));
    }
  }
  function decorateSources() {
    const link = sourcesSelector && document.querySelector(sourcesSelector);
    if (!link || link.querySelector(":scope > .lab-header-visual")) return;
    // The visible text stays the link's accessible name.
    const caption = document.createElement("span");
    caption.className = "lab-header-label";
    caption.setAttribute("data-header-label", "");
    caption.append(...link.childNodes);
    const visual = document.createElement("span");
    visual.className = "lab-header-visual";
    visual.setAttribute("aria-hidden", "true");
    visual.innerHTML = icon("license");
    link.append(visual, caption);
    link.classList.add("lab-header-control", "lab-header-link");
    link.dataset.headerAction = "sources";
  }
  function decorateBrand() {
    const brand = brandSelector && header?.querySelector(brandSelector);
    if (!brand || brand.dataset.headerBrand !== undefined) return;
    const mark = brand.querySelector(':scope > :is([aria-hidden="true"], svg, img)');
    const names = [...brand.childNodes].filter(
      (node) => node !== mark && node.textContent.trim(),
    );
    brand.dataset.headerBrand = mark && names.length ? "mark" : "name";
    if (!names.length) return;
    // Not a span: a course may style its mark as ".brand > span".
    const name = document.createElement("bdi");
    name.className = "lab-header-name";
    names[0].before(name);
    for (const node of names) name.append(node);
  }
  // Where a phone has no room for the name beside the controls, app-status.css
  // takes it off the screen. It shows on two lines at most, with whole words.
  // "tight": it fits once the source link gives up its icon and keeps its words.
  const brand = () => header?.querySelector('[data-header-brand="mark"]');
  function fitName() {
    const name = brand()?.querySelector(".lab-header-name");
    if (!name) return;
    for (const way of ["yes", "tight"]) {
      brand().dataset.nameFits = way;
      if (
        name.scrollWidth <= name.clientWidth + 1 &&
        name.scrollHeight <= name.clientHeight + 1
      )
        return;
    }
    delete brand().dataset.nameFits;
  }
  function render() {
    decorateBrand();
    decorateRunner();
    decorateSources();
    decorateSettings();
    showTheme();
  }
  const observer = new MutationObserver(schedule);
  if (header)
    observer.observe(header, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-offline-state", "data-runtime-state", "data-runner-availability", "aria-label", "title"],
    });
  observer.observe(root, {
    attributes: true,
    attributeFilter: ["data-theme", "class"],
  });
  system.addEventListener("change", schedule);
  render();
  if (header) {
    const size = new ResizeObserver(fitName);
    size.observe(header);
    if (brand()) size.observe(brand());
    document.fonts?.ready.then(fitName);
  }
  if (settings) settings.disabled = false;
}
