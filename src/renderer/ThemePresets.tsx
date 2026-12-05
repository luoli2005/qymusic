import { useEffect, useId, useRef, useState } from "react";
import { defaultTheme, type Theme } from "./content";
import { importThemeFile, readThemeLibrary, sameTheme, themeLibraryKey, type ThemeLibrary } from "./theme-presets";
import "./theme-presets.css";

export function ThemePresets({ theme, onTheme, notify }: {
  theme: Theme; onTheme: (theme: Theme) => void; notify: (message: string) => void;
}) {
  const [{ library: initial, loadError }] = useState(() => {
    try {
      return { library: readThemeLibrary(localStorage.getItem(themeLibraryKey), theme), loadError: "" };
    } catch {
      return { library: { presets: [], selected: "" } as ThemeLibrary, loadError: "无法读取本机的主题预设" };
    }
  });
  const [library, setLibrary] = useState(initial);
  const latest = useRef(library);
  const [name, setName] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(loadError);
  const input = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const select = useRef<HTMLSelectElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const heading = useId();
  const selected = library.presets.find(p => p.name === library.selected);
  const matches = selected && sameTheme(selected.theme, theme);

  function save(next: ThemeLibrary) {
    try {
      localStorage.setItem(themeLibraryKey, JSON.stringify({ version: 1, ...next }));
    } catch {
      setError("无法保存预设，请检查本机存储空间");
      return false;
    }
    latest.current = next;
    setLibrary(next);
    setError("");
    setDeleting(false);
    return true;
  }

  useEffect(() => {
    if (!loadError) {
      try {
        if (localStorage.getItem(themeLibraryKey) === null) save(initial);
      } catch {
        setError("无法保存初始外观");
      }
    }
  }, [initial, loadError]);
  useEffect(() => { if (deleting) cancel.current?.focus(); }, [deleting]);

  function create() {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (library.presets.some(p => p.name === trimmed)) {
      setError("已存在同名预设，请更换名称");
      input.current?.focus();
      return;
    }
    if (save({ presets: [...library.presets, { name: trimmed, theme }], selected: trimmed })) {
      setName("");
      notify("已保存「" + trimmed + "」");
    }
  }

  async function importFile(f: File) {
    try {
      if (f.size > 32 * 1024 * 1024) throw new Error();
      const result = importThemeFile(await f.text(), latest.current);
      if (result.library !== latest.current && !save(result.library)) return;
      onTheme(result.theme);
      setDeleting(false);
      setError("");
      notify("主题已导入");
    } catch {
      setError("无法读取这个主题文件");
    }
  }

  function exportFile() {
    const data = { version: 1, theme, ...library };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "shipin-theme.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  return <>
    <section className="theme-presets" aria-labelledby={heading}>
      <h3 id={heading}>个人主题预设</h3>
      {selected && <>
        <div className="preset-choice">
          <select ref={select} aria-label="已存主题" value={selected.name}
            onChange={e => save({ ...library, selected: e.target.value })}>
            {library.presets.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
          </select>
          <button className="quiet" type="button" disabled={matches} onClick={() => {
            onTheme(selected.theme); setDeleting(false); setError(""); notify("已应用「" + selected.name + "」");
          }}>应用</button>
          <button className="quiet" type="button" disabled={matches} title="以当前外观更新选中的预设" onClick={() => {
            if (save({ ...library, presets: library.presets.map(p => p === selected ? { ...p, theme } : p) })) {
              notify("已更新「" + selected.name + "」");
            }
          }}>更新预设</button>
          <button className="textbutton" type="button" onClick={() => setDeleting(true)}>删除</button>
        </div>
        {deleting && <div className="preset-delete">
          <span>删除「{selected.name}」？</span>
          <button ref={cancel} type="button" className="quiet" onClick={() => { setDeleting(false); select.current?.focus(); }}>取消</button>
          <button type="button" className="quiet" onClick={() => {
            const presets = library.presets.filter(p => p.name !== selected.name);
            if (save({ presets, selected: presets[0]?.name ?? "" })) {
              notify("已删除「" + selected.name + "」");
              (presets.length ? select : input).current?.focus();
            }
          }}>确认删除</button>
        </div>}
      </>}
      <form className="preset-new" onSubmit={e => { e.preventDefault(); create(); }}>
        <input ref={input} aria-label="新预设名称" placeholder="新预设名称" maxLength={80} value={name}
          onChange={e => { setName(e.target.value); setError(""); }}/>
        <button className="quiet" disabled={!name.trim()}>保存当前外观</button>
      </form>
      {error && <p role="alert" className="error-text">{error}</p>}
    </section>
    <div className="theme-files">
      <button className="quiet" onClick={() => file.current?.click()}>导入主题</button>
      <button className="quiet" onClick={exportFile}>导出主题</button>
      <button className="textbutton" onClick={() => { onTheme(defaultTheme); notify("已恢复默认外观"); }}>恢复默认</button>
    </div>
    <input hidden ref={file} type="file" accept=".json,application/json" onChange={e => {
      const f = e.currentTarget.files?.[0];
      e.currentTarget.value = "";
      if (f) void importFile(f);
    }}/>
  </>;
}
