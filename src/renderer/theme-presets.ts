import { readTheme, type Theme } from "./content";
import { lyricStyles } from "../shared/lyricStyles";

export type ThemePreset = { name: string; theme: Theme };
export type ThemeLibrary = { presets: ThemePreset[]; selected: string };

export const themeLibraryKey = "shipin-theme-presets.v1";

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function sameTheme(a: Theme, b: Theme) {
  const firstPool = a.lyricStylePool ?? lyricStyles;
  const secondPool = b.lyricStylePool ?? lyricStyles;
  const keys = Object.keys({...a, ...b}) as (keyof Theme)[];
  return lyricStyles.every(style => firstPool.includes(style) === secondPool.includes(style))
    && keys.every(key => key === "lyricStylePool" || a[key] === b[key]);
}

function parsePresets(raw: unknown): ThemePreset[] {
  if (!Array.isArray(raw)) throw new Error("预设列表无效");
  const names = new Set<string>();
  return raw.map(entry => {
    if (!isObject(entry) || typeof entry.name !== "string" || !entry.name.trim() || !isObject(entry.theme)) {
      throw new Error("主题预设无效");
    }
    const name = entry.name.trim();
    if (names.has(name)) throw new Error("预设名称重复");
    names.add(name);
    return { name, theme: readTheme(entry.theme) };
  });
}

export function readThemeLibrary(raw: string | null, current: Theme): ThemeLibrary {
  if (raw === null) {
    return { presets: [{ name: "初始外观", theme: current }], selected: "初始外观" };
  }
  const data = JSON.parse(raw);
  if (!isObject(data) || data.version !== 1) throw new Error("预设库格式无效");
  const presets = parsePresets(data.presets);
  const selected = presets.find(p => p.name === data.selected)?.name ?? presets[0]?.name ?? "";
  return { presets, selected };
}

export function importThemeFile(raw: string, library: ThemeLibrary) {
  const data = JSON.parse(raw);
  if (!isObject(data) || data.version !== 1 || !isObject(data.theme)) throw new Error("主题格式无效");
  const theme = readTheme(data.theme);
  if (data.presets === undefined) return { theme, library };

  const presets = new Map(library.presets.map(p => [p.name, p]));
  let selected = library.selected;
  for (const entry of parsePresets(data.presets)) {
    let name = entry.name;
    // Preserve both user edits when a different snapshot already uses the imported name.
    for (let number = 2; presets.has(name) && !sameTheme(presets.get(name)!.theme, entry.theme); number++) {
      name = entry.name + " (" + number + ")";
    }
    if (!presets.has(name)) presets.set(name, { ...entry, name });
    if (entry.name === data.selected) selected = name;
  }
  return { theme, library: { presets: [...presets.values()], selected: selected || presets.keys().next().value || "" } };
}
