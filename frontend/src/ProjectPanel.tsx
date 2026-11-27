'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// Hard cap = backend's own cap in add_file_context (file_ids[:5]).
const MAX_CONTEXT_FILES = 5;

interface ProjectFileMeta {
  id: string;
  path: string;
  size: number;
  line_count?: number;
}

interface ProjectMeta {
  id: string;
  name: string;
  file_count: number;
  files?: ProjectFileMeta[];
}

interface SearchHit {
  file: string | null;
  start_line: number;
  end_line: number;
  score: number;
  snippet: string;
}

interface Props {
  selectedFiles: Set<string>;
  setSelectedFiles: React.Dispatch<React.SetStateAction<Set<string>>>;
  theme: 'dark' | 'light';
  /** Called with the current project's file IDs after load/switch/delete so
      the app can drop their stale selections/counts. */
  onFilesChange?: (fileIds: readonly string[]) => void;
  /** P3.2 RAG mode: project ID whose semantic index grounds chat answers.
      Set/unset from the panel's "semantic questions" toggle. */
  ragProjectId: string | null;
  setRagProjectId: (id: string | null) => void;
}

interface DirNode {
  name: string;
  dirs: Map<string, DirNode>;
  files: ProjectFileMeta[];
}

function buildTree(files: ProjectFileMeta[]): DirNode {
  const root: DirNode = { name: '', dirs: new Map(), files: [] };
  for (const f of files) {
    const parts = f.path.split('/').filter(Boolean);
    const fname = parts.pop()!; // always ≥1 part (path never blank)
    const dirPath = parts.join('/');
    const dir = dirPath ? insertDir(root, dirPath.split('/')) : root;
    dir.files.push({ ...f, path: fname });
  }
  return root;
}

function insertDir(root: DirNode, parts: string[]): DirNode {
  let node = root;
  for (const part of parts) {
    let next = node.dirs.get(part);
    if (!next) {
      next = { name: part, dirs: new Map(), files: [] };
      node.dirs.set(part, next);
    }
    node = next;
  }
  return node;
}

function sortNode(node: DirNode) {
  [...node.dirs.values()].sort((a, b) => a.name.localeCompare(b.name));
  node.dirs.forEach(n => sortNode(n));
  node.files.sort((a, b) => a.path.localeCompare(b.path));
}

function formatSize(bytes: number | string) {
  const n = typeof bytes === 'string' ? parseFloat(bytes) : bytes;
  if (!Number.isFinite(n) || n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function fileIcon(name: string) {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  const icons: Record<string, string> = {
    js: '📜', jsx: '⚛️', ts: '🔷', tsx: '⚛️',
    py: '🐍', java: '☕', go: '🐹', rs: '⚙️',
    html: '🌐', css: '🎨', json: '📋', md: '📝',
  };
  return icons[ext] || '📄';
}

function ProjectTree({
  node,
  pathPrefix,
  selectedFiles,
  toggle,
  theme,
  onOutline,
  activePath,
}: {
  node: DirNode;
  pathPrefix: string;
  selectedFiles: Set<string>;
  toggle: (id: string) => void;
  theme: 'dark' | 'light';
  // P6.2: open a file's symbol outline in the code-navigation panel
  onOutline?: (fullPath: string) => void;
  activePath?: string | null;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const flip = (key: string) =>
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });

  return (
    <div className="pl-2">
      {[...node.dirs.values()].map(dir => {
        const key = pathPrefix + dir.name;
        const open = !collapsed.has(key);
        return (
          <div key={key}>
            <button
              type="button"
              onClick={() => flip(key)}
              className={`w-full flex items-center gap-1.5 py-1.5 px-2 rounded-lg text-left transition-colors ${
                theme === 'dark' ? 'hover:bg-slate-800/60 text-slate-200' : 'hover:bg-gray-100 text-gray-800'
              }`}
              title={`${key}/ (click to ${open ? 'collapse' : 'expand'})`}
            >
              <span className="w-4 text-xs opacity-60 text-left">{open ? '▾' : '▸'}</span>
              <span className="text-base">📁</span>
              <span className="text-sm font-medium truncate">{dir.name}</span>
              <span className={`ml-auto text-xs ${theme === 'dark' ? 'text-slate-500' : 'text-gray-400'}`}>
                {dir.files.length ? `${dir.files.length} file${dir.files.length > 1 ? 's' : ''}` : ''}
              </span>
            </button>
            {open && <ProjectTree node={dir} pathPrefix={`${key}/`} selectedFiles={selectedFiles} toggle={toggle} theme={theme} onOutline={onOutline} activePath={activePath} />}
          </div>
        );
      })}
      {node.files.map(f => {
        const full = pathPrefix + f.path;
        const checked = selectedFiles.has(f.id);
        return (
          <label
            key={f.id}
            className={`flex items-center gap-2 pl-6 pr-2 py-1.5 rounded-lg cursor-pointer transition-colors ${
              checked
                ? theme === 'dark' ? 'bg-indigo-600/20' : 'bg-indigo-50'
                : theme === 'dark' ? 'hover:bg-slate-800/50' : 'hover:bg-gray-100'
            } ${activePath === full ? (theme === 'dark' ? 'ring-1 ring-inset ring-indigo-500/50' : 'ring-1 ring-inset ring-indigo-400') : ''}`}
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={() => toggle(f.id)}
              className="rounded"
            />
            <span className="text-base">{fileIcon(f.path)}</span>
            <span className={`flex-1 min-w-0 truncate text-sm ${theme === 'dark' ? 'text-slate-200' : 'text-gray-700'}`} title={full}>
              {f.path}
            </span>
            {onOutline && (
              <button
                type="button"
                onClick={(e) => { e.preventDefault(); onOutline(full); }}
                aria-label={`Symbol outline for ${full}`}
                title="Symbol outline"
                className={`shrink-0 text-[10px] font-mono px-1 rounded transition-colors ${
                  theme === 'dark' ? 'text-slate-400 hover:text-indigo-300 hover:bg-slate-700' : 'text-gray-500 hover:text-indigo-600 hover:bg-gray-200'
                }`}
              >
                {'{ }'}
              </button>
            )}
            <span className={`text-xs shrink-0 ${theme === 'dark' ? 'text-slate-500' : 'text-gray-400'}`}>
              {formatSize(f.size)}
            </span>
          </label>
        );
      })}
    </div>
  );
}

export default function ProjectPanel({ selectedFiles, setSelectedFiles, theme, onFilesChange, ragProjectId, setRagProjectId }: Props) {
  const API_URL = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8001';
  const zipInputRef = useRef<HTMLInputElement>(null);

  const [projects, setProjects] = useState<ProjectMeta[]>([]);
  const [active, setActive] = useState<{ id: string; name: string } | null>(null);
  const [activeFiles, setActiveFiles] = useState<ProjectFileMeta[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  // P3.2: semantic search over this project's RAG index
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // P6.2: file whose symbol outline is open in the code-navigation panel
  const [navFile, setNavFile] = useState<string | null>(null);

  const resetSearch = () => {
    setQuery('');
    setResults(null);
    setSearchError(null);
  };

  const flashTimer = (msg: string) => {
    setFlash(msg);
    setTimeout(() => setFlash(null), 4000);
  };

  // P3.2: semantic search ("Where is X defined?") over the active project's
  // RAG index — top-k chunks with file + lines, straight from the backend.
  const ragActive = active?.id !== null && ragProjectId === active?.id;

  const runSearch = async () => {
    if (!active) return;
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(
        `${API_URL}/api/projects/${active.id}/search?q=${encodeURIComponent(q)}&k=10`
      );
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        // 502 = embedding model down → index can't answer; point at the import
        setSearchError(
          d.detail?.startsWith?.('Embedding model') || res.status === 502
            ? 'Embedding model unavailable — import the project (or retry) to rebuild its index'
            : d.detail || `Search failed (${res.status})`
        );
        setResults([]);
      } else {
        setResults(d.results || []);
      }
    } catch (e) {
      setSearchError(e instanceof Error ? e.message : 'Search failed');
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const loadProjectFiles = useCallback(async (p: ProjectMeta) => {
    const res = await fetch(`${API_URL}/api/projects/${p.id}`);
    if (!res.ok) throw new Error(res.statusText);
    const d = await res.json();
    const files: ProjectFileMeta[] = d.files || [];
    setActiveFiles(files);
    onFilesChange?.(files.map((f: ProjectFileMeta) => f.id));
    resetSearch();
    setNavFile(null);
  }, [API_URL, onFilesChange]);

  const loadProjects = useCallback(async () => {
    const res = await fetch(`${API_URL}/api/projects`);
    if (!res.ok) throw new Error(res.statusText);
    const d = await res.json();
    const list: ProjectMeta[] = d.projects || [];
    setProjects(list);
    if (list.length > 0) {
      setActive({ id: list[0].id, name: list[0].name });
      await loadProjectFiles(list[0]);
    } else {
      setActive(null);
      setActiveFiles([]);
    }
  }, [API_URL, loadProjectFiles]);

  useEffect(() => {
    loadProjects().catch((e) => {
      console.error('Failed to load projects:', e);
      setError('Could not load projects — is the backend running?');
    });
  }, [loadProjects]);

  const selectProject = async (p: ProjectMeta) => {
    setLoading(true);
    setError(null);
    try {
      setActive({ id: p.id, name: p.name });
      await loadProjectFiles(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load project');
    } finally {
      setLoading(false);
    }
  };

  const importZip = async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('zip', file);
      const res = await fetch(`${API_URL}/api/projects`, { method: 'POST', body: fd });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.detail || `Import failed (${res.status})`);
      } else {
        flashTimer(`Imported "${d.name}" — ${d.file_count} file${d.file_count === 1 ? '' : 's'}`);
        await loadProjects();
        setActive({ id: d.id, name: d.name });
        await loadProjectFiles({ id: d.id, name: d.name, file_count: d.file_count });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Zip import failed');
    } finally {
      setLoading(false);
    }
  };

  const importFolder = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const files = Array.from(list);
    const firstPath = files[0].webkitRelativePath || files[0].name;
    const name = firstPath.split('/')[0] || 'imported-folder';
    setLoading(true);
    setError(null);
    try {
      // 2 MB per-file cap mirrors the backend limit — skip (not import) oversized
      // files so a single huge build artifact can't block the whole folder.
      const eligible = files.filter(f =>
        f.size <= 2 * 1024 * 1024 &&
        !/node_modules|\.git|__pycache__|\.venv|venv|dist|build/.test(f.webkitRelativePath || ''));
      if (eligible.length === 0) {
        throw new Error('No importable files in that folder (code/text files only)');
      }
      const body = {
        name,
        files: await Promise.all(eligible.map(async f => ({
          path: f.webkitRelativePath || f.name,
          content: await f.text(),
        }))),
      };
      const res = await fetch(`${API_URL}/api/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(d.detail || `Import failed (${res.status})`);
      }
      flashTimer(`Imported "${d.name}" — ${d.file_count} file${d.file_count === 1 ? '' : 's'}`);
      await loadProjects();
      setActive({ id: d.id, name: d.name });
      await loadProjectFiles({ id: d.id, name: d.name, file_count: d.file_count });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Folder import failed');
    } finally {
      setLoading(false);
    }
  };

  const deleteProject = async (p: ProjectMeta) => {
    // Drop this project's file IDs from the shared selection BEFORE switching,
    // while activeFiles still describes the deleted project.
    const removed = new Set(activeFiles.map(f => f.id));
    setSelectedFiles(prev => {
      const next = new Set(prev);
      removed.forEach(id => next.delete(id));
      return next;
    });
    // RAG mode can't survive the project it points at.
    if (ragProjectId === p.id) setRagProjectId(null);
    const res = await fetch(`${API_URL}/api/projects/${p.id}`, { method: 'DELETE' });
    if (!res.ok) {
      setError('Delete failed');
      return;
    }
    // selection only references this project's files if they were checked — drop them
    setSelectedFiles(prev => {
      const next = new Set(prev);
      for (const f of activeFiles) if (f.id && f.id.startsWith(p.id.slice(0, 4)) === false && next.has(f.id)) next.delete(f.id);
      return next;
    });
    const list = projects.filter(x => x.id !== p.id);
    setProjects(list);
    if (active?.id === p.id) {
      if (list.length > 0) {
        const next = list[0];
        setActive({ id: next.id, name: next.name });
        void loadProjectFiles(next);
      } else {
        setActive(null);
        setActiveFiles([]);
        onFilesChange?.([]);
      }
    }
  };

  const toggle = (fileId: string) => {
    setSelectedFiles(prev => {
      const next = new Set(prev);
      if (next.has(fileId)) {
        next.delete(fileId);
      } else {
        if (next.size >= MAX_CONTEXT_FILES) {
          flashTimer(`Context cap is ${MAX_CONTEXT_FILES} files — deselect one first`);
          return prev;
        }
        next.add(fileId);
      }
      return next;
    });
  };

  const addAll = () => {
    const room = MAX_CONTEXT_FILES - selectedFiles.size;
    if (room <= 0) {
      flashTimer(`Context cap is ${MAX_CONTEXT_FILES} files — deselect one first`);
      return;
    }
    setSelectedFiles(prev => {
      const next = new Set(prev);
      for (const f of activeFiles) {
        if (next.size >= MAX_CONTEXT_FILES) break;
        next.add(f.id);
      }
      return next;
    });
  };

  const clearProjectSelection = () => {
    setSelectedFiles(prev => {
      const next = new Set(prev);
      for (const f of activeFiles) next.delete(f.id);
      return next;
    });
  };

  const selectedInProject = activeFiles.filter(f => selectedFiles.has(f.id)).length;

  const boxCls = theme === 'dark' ? 'bg-slate-900 border-slate-800' : 'bg-gray-50 border-gray-200';
  const subText = theme === 'dark' ? 'text-slate-400' : 'text-gray-500';
  const muted = theme === 'dark' ? 'text-slate-500' : 'text-gray-400';

  if (!active) {
    return (
      <div className={`rounded-xl border p-6 text-center ${boxCls}`}>
        <div className="text-4xl mb-3">🗂️</div>
        <p className={`font-medium mb-1 ${theme === 'dark' ? 'text-slate-200' : 'text-gray-700'}`}>
          No projects imported yet
        </p>
        <p className={`text-sm mb-4 ${subText}`}>
          Import a whole folder as one project — pick individual files for context.
        </p>
        <input
          ref={zipInputRef}
          type="file"
          accept="application/zip,.zip"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0] || null;
            if (f) void importZip(f);
            e.target.value = '';
          }}
        />
        <div className="flex flex-wrap gap-2 justify-center">
          <button
            onClick={() => zipInputRef.current?.click()}
            disabled={loading}
            className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm transition-colors"
          >
            {loading ? 'Working…' : '⬆ Upload a zip'}
          </button>
          <label
            className={`px-4 py-2 rounded-lg text-sm cursor-pointer transition-colors ${
              theme === 'dark' ? 'bg-slate-800 hover:bg-slate-700 text-slate-100' : 'bg-gray-200 hover:bg-gray-300 text-gray-800'
            }`}
          >
            📁 Choose a folder
            <input
              type="file"
              multiple
              // @ts-expect-error — non-standard folder-picker attribute
              webkitdirectory=""
              directory
              className="hidden"
              onChange={(e) => {
                void importFolder(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </div>
    );
  }

  return (
    <div className={`rounded-xl border ${boxCls}`}>
      {/* Header */}
      <div className={`p-3 border-b flex flex-wrap items-center gap-2 ${theme === 'dark' ? 'border-slate-800' : 'border-gray-200'}`}>
        {projects.length > 1 ? (
          <select
            value={active.id}
            onChange={(e) => {
              const p = projects.find(x => x.id === e.target.value);
              if (p) void selectProject(p);
            }}
            className={`text-sm rounded-lg px-2 py-1.5 border ${theme === 'dark' ? 'bg-slate-800 border-slate-700 text-slate-100' : 'bg-white border-gray-300 text-gray-800'}`}
            title="Switch project"
          >
            {projects.map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        ) : (
          <span className={`text-sm font-medium ${theme === 'dark' ? 'text-slate-200' : 'text-gray-700'}`}>
            🗂️ {active.name}
          </span>
        )}
        <span className={`ml-auto text-xs ${muted}`}>
          {selectedInProject} of {activeFiles.length} selected
        </span>
        <button
          onClick={addAll}
          disabled={loading || selectedFiles.size >= MAX_CONTEXT_FILES || activeFiles.length === 0}
          className={`text-xs px-2.5 py-1.5 rounded-lg disabled:opacity-40 transition-colors ${
            theme === 'dark' ? 'bg-slate-800 hover:bg-slate-700 text-slate-100' : 'bg-gray-200 hover:bg-gray-300 text-gray-800'
          }`}
          title={`Select up to ${MAX_CONTEXT_FILES} files for the next message`}
        >
          Add all {selectedInProject}/{activeFiles.length}
        </button>
        {selectedInProject > 0 && (
          <button
            onClick={clearProjectSelection}
            className={`text-xs px-2 py-1.5 rounded-lg transition-colors ${
              theme === 'dark' ? 'text-slate-400 hover:text-rose-400' : 'text-gray-500 hover:text-rose-500'
            }`}
          >
            Deselect
          </button>
        )}
        <button
          onClick={() => {
            if (window.confirm(`Delete project "${active.name}" and its ${activeFiles.length} imported files?`)) {
              const p = projects.find(x => x.id === active!.id);
              if (p) void deleteProject(p);
            }
          }}
          className={`text-xs px-2 py-1.5 rounded-lg transition-colors ${
            theme === 'dark' ? 'text-slate-400 hover:text-rose-400' : 'text-gray-500 hover:text-rose-500'
          }`}
          title="Delete this imported project"
        >
          🗑
        </button>
      </div>

      {/* Import-more + status */}
      <div className={`px-3 pt-2 flex flex-wrap items-center gap-2 text-xs ${muted}`}>
        <input
          ref={zipInputRef}
          type="file"
          accept="application/zip,.zip"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0] || null;
            if (f) void importZip(f);
            e.target.value = '';
          }}
        />
        <button
          onClick={() => zipInputRef.current?.click()}
          disabled={loading}
          className="hover:underline disabled:opacity-50"
        >
          + import more (zip)
        </button>
        {loading && <span>importing…</span>}
      </div>
      {error && (
        <div className="mx-3 mt-2 p-2 rounded-lg bg-rose-500/10 text-rose-500 text-sm">⚠️ {error}</div>
      )}
      {flash && (
        <div className={`mx-3 mt-2 p-2 rounded-lg text-sm ${theme === 'dark' ? 'bg-emerald-500/10 text-emerald-400' : 'bg-emerald-50 text-emerald-600'}`}>
          {flash}
        </div>
      )}

      {/* P3.2: semantic search over this project's RAG index */}
      <div className={`mx-3 mt-3 p-3 rounded-lg border ${theme === 'dark' ? 'bg-slate-800/40 border-slate-700' : 'bg-white border-gray-200'}`}>
        <div className="flex items-center gap-2">
          <span className="text-sm" aria-hidden>🔍</span>
          <input
            type="text"
            data-codeforge-search
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !searching) void runSearch(); }}
            placeholder='Ask about this project — "Where is the DB path set?"'
            className={`flex-1 min-w-0 bg-transparent outline-none text-sm placeholder:opacity-50 ${theme === 'dark' ? 'text-slate-100 placeholder:text-slate-500' : 'text-gray-800 placeholder:text-gray-400'}`}
            disabled={searching || activeFiles.length === 0}
          />
          <button
            onClick={() => void runSearch()}
            disabled={searching || !query.trim() || activeFiles.length === 0}
            className={`text-xs px-2.5 py-1 rounded-lg disabled:opacity-40 transition-colors ${
              theme === 'dark' ? 'bg-slate-700 hover:bg-slate-600 text-slate-100' : 'bg-gray-200 hover:bg-gray-300 text-gray-800'
            }`}
          >
            {searching ? 'Searching…' : 'Search'}
          </button>
          <button
            onClick={() => setRagProjectId(ragActive ? null : (active ? active.id : null))}
            disabled={!active}
            className={`text-xs px-2.5 py-1 rounded-lg disabled:opacity-40 transition-colors ${
              ragActive
                ? 'bg-emerald-600 text-white'
                : theme === 'dark' ? 'bg-slate-700 hover:bg-slate-600 text-slate-100' : 'bg-gray-200 hover:bg-gray-300 text-gray-800'
            }`}
            title={ragActive
              ? 'Chat answers will be grounded in the most relevant code of this project (click to turn off)'
              : 'Ground chat answers in the most relevant code of this project'}
          >
            {ragActive ? '✓ Semantic answers ON' : 'Semantic answers'}
          </button>
        </div>
        {ragActive && (
          <p className={`mt-2 text-xs ${theme === 'dark' ? 'text-emerald-400' : 'text-emerald-600'}`}>
            On — each chat reply about projects will cite the most relevant code (file + lines) before answering.
          </p>
        )}
        {searchError && (
          <div className="mt-2 p-2 rounded-lg bg-rose-500/10 text-rose-500 text-xs">⚠️ {searchError}</div>
        )}
        {results !== null && (
          <div className={`mt-2 max-h-56 overflow-y-auto divide-y ${theme === 'dark' ? 'divide-slate-700' : 'divide-gray-200'}`}>
            {results.length === 0 && (
              <p className={`text-xs py-2 ${theme === 'dark' ? 'text-slate-500' : 'text-gray-500'}`}>
                No matches — the project may not be indexed yet (import it to build its index).
              </p>
            )}
            {results.map((r, i) => (
              <div key={i} className="py-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className={`font-mono ${theme === 'dark' ? 'text-slate-200' : 'text-gray-800'}`}>
                    {(r.file || 'unknown file')}:{r.start_line}–{r.end_line}
                  </span>
                  <span className={`ml-auto ${theme === 'dark' ? 'text-slate-500' : 'text-gray-400'}`}>
                    {(r.score * 100).toFixed(1)}%
                  </span>
                </div>
                <pre className={`mt-1 text-xs whitespace-pre-wrap font-mono max-h-28 overflow-hidden ${theme === 'dark' ? 'text-slate-400' : 'text-gray-600'}`}>
                  {r.snippet.slice(0, 400)}
                  {r.snippet.length > 400 ? '…' : ''}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* P7.7: project-level settings */}
      {active && (
        <ProjectSettings
          apiUrl={API_URL}
          projectId={active.id}
          theme={theme}
          onChanged={() => {
            // No-op — settings are persisted on the backend immediately.
          }}
        />
      )}
      {/* P7.10: git-aware context panel */}
      {active && (
        <GitPanel
          apiUrl={API_URL}
          projectId={active.id}
          theme={theme}
        />
      )}

      {/* P6.2: symbol search + outline + jump-to-line navigation */}
      {active && (
        <CodeNavPanel
          apiUrl={API_URL}
          projectId={active.id}
          projectName={active.name}
          theme={theme}
          files={activeFiles}
          outlineFor={navFile}
          setOutlineFor={setNavFile}
        />
      )}

      {/* File tree */}
      <div className="max-h-64 overflow-y-auto p-2">
        {activeFiles.length === 0 ? (
          <p className={`text-center text-sm py-6 ${subText}`}>No importable files in this project.</p>
        ) : (
          (() => {
            const tree = buildTree(activeFiles);
            sortNode(tree);
            return (
              <ProjectTree
                node={tree}
                pathPrefix=""
                selectedFiles={selectedFiles}
                toggle={toggle}
                theme={theme}
                onOutline={(p) => setNavFile(p)}
                activePath={navFile}
              />
            );
          })()
        )}
      </div>
    </div>
  );
}

// P7.7: per-project settings overrides (temperature + system prompt)
function ProjectSettings({ apiUrl, projectId, theme, onChanged }: {
  apiUrl: string;
  projectId: string;
  theme: 'dark' | 'light';
  onChanged: () => void;
}) {
  const [temperature, setTemperature] = useState<string>('0.7');
  const [systemPrompt, setSystemPrompt] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiUrl}/api/projects/${projectId}/settings`);
      if (!res.ok) throw new Error(res.statusText);
      const d = await res.json();
      setTemperature(String(d.temperature ?? 0.7));
      setSystemPrompt(d.system_prompt || '');
    } catch (e) {
      console.error('Failed to load project settings:', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [apiUrl, projectId]);

  const save = async (nextTemp: string, nextSp: string) => {
    setSaving(true);
    try {
      const res = await fetch(`${apiUrl}/api/projects/${projectId}/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ temperature: nextTemp, system_prompt: nextSp }),
      });
      if (!res.ok) throw new Error(res.statusText);
      onChanged();
    } catch (e) {
      console.error('Failed to save project settings:', e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`mx-3 mt-3 p-3 rounded-lg border ${theme === 'dark' ? 'bg-slate-800/40 border-slate-700' : 'bg-white border-gray-200'}`}>
      <div className="text-xs font-medium opacity-70 mb-2">Project settings (override global defaults)</div>
      {loading ? (
        <div className="text-xs opacity-50">Loading…</div>
      ) : (
        <div className="space-y-2">
          <div>
            <label className="text-xs opacity-70">Temperature</label>
            <input
              type="number"
              step="0.1"
              min="0"
              max="1"
              value={temperature}
              onChange={(e) => {
                setTemperature(e.target.value);
                void save(e.target.value, systemPrompt);
              }}
              className={`w-full text-xs rounded-lg px-2 py-1 border mt-1 ${theme === 'dark' ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-gray-300 text-gray-800'}`}
            />
          </div>
          <div>
            <label className="text-xs opacity-70">System prompt override</label>
            <textarea
              value={systemPrompt}
              onChange={(e) => {
                setSystemPrompt(e.target.value);
                void save(temperature, e.target.value);
              }}
              rows={3}
              className={`w-full text-xs rounded-lg px-2 py-1 border mt-1 ${theme === 'dark' ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-gray-300 text-gray-800'}`}
            />
          </div>
          {saving && <div className="text-xs opacity-50">Saving…</div>}
        </div>
      )}
    </div>
  );
}

// P7.10: lightweight git-aware context panel
function GitPanel({ apiUrl, projectId, theme }: { apiUrl: string; projectId: string; theme: 'dark' | 'light' }) {
  const [status, setStatus] = useState<{ root: string; files: Array<{ status: string; path: string }> } | null>(null);
  const [noRoot, setNoRoot] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [diffPath, setDiffPath] = useState<string | null>(null);
  const [diff, setDiff] = useState<string>('');
  const [diffLoading, setDiffLoading] = useState(false);

  const loadStatus = async () => {
    setLoading(true);
    setError(null);
    setNoRoot(false);
    try {
      const res = await fetch(`${apiUrl}/api/projects/${projectId}/git-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (!res.ok) {
        // 400 = project has no on-disk git root (DB-stored import). That's a
        // normal state, not a failure — render it as a muted note instead.
        if (res.status === 400) {
          setNoRoot(true);
          return;
        }
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || `git-status failed (${res.status})`);
      }
      const d = await res.json();
      setStatus(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load git status');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStatus();
  }, [apiUrl, projectId]);

  const showDiff = async (path: string) => {
    setDiffPath(path);
    setDiffLoading(true);
    setDiff('');
    try {
      const res = await fetch(`${apiUrl}/api/projects/${projectId}/git-diff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || `git-diff failed (${res.status})`);
      }
      const d = await res.json();
      setDiff(d.diff || '');
    } catch (e) {
      setDiff(e instanceof Error ? e.message : 'Failed to load diff');
    } finally {
      setDiffLoading(false);
    }
  };

  const statusColor = (s: string) => {
    if (s.startsWith('M')) return 'text-amber-600';
    if (s.startsWith('A')) return 'text-emerald-600';
    if (s.startsWith('D')) return 'text-rose-600';
    if (s.startsWith('?')) return 'text-slate-500';
    return 'opacity-70';
  };

  return (
    <div className={`mx-3 mt-3 rounded-lg border ${theme === 'dark' ? 'bg-slate-800/40 border-slate-700' : 'bg-white border-gray-200'}`}>
      <div className="p-3 border-b border-current opacity-70 text-xs font-medium flex items-center justify-between">
        <span>Git status</span>
        <button
          onClick={loadStatus}
          className="text-xs underline opacity-70 hover:opacity-100"
        >
          Refresh
        </button>
      </div>
      {error && (
        <div className="p-2 text-xs text-rose-500">{error}</div>
      )}
      {noRoot && !loading && (
        <div className="p-3 text-xs opacity-50">No git root — this project's files live in the app database.</div>
      )}
      {loading && (
        <div className="p-3 text-xs opacity-50">Loading…</div>
      )}
      {!loading && status && status.files.length === 0 && (
        <div className="p-3 text-xs opacity-50">Clean working tree</div>
      )}
      {!loading && status && status.files.length > 0 && (
        <div className="max-h-48 overflow-y-auto">
          {status.files.map((f, i) => (
            <button
              key={`${f.path}-${i}`}
              onClick={() => showDiff(f.path)}
              className={`w-full text-left px-3 py-2 text-xs border-b border-current flex items-center gap-2 hover:opacity-100 opacity-80 transition-colors ${theme === 'dark' ? 'border-slate-800' : 'border-gray-100'}`}
            >
              <span className={`font-mono w-6 text-center ${statusColor(f.status)}`}>{f.status}</span>
              <span className="truncate">{f.path}</span>
            </button>
          ))}
        </div>
      )}
      {diffPath && (
        <div className="border-t border-current">
          <div className="p-2 text-xs font-medium opacity-70 flex items-center justify-between">
            <span className="truncate">Diff: {diffPath}</span>
            <button
              onClick={() => { setDiffPath(null); setDiff(''); }}
              className="text-xs underline opacity-70 hover:opacity-100 ml-2"
            >
              Close
            </button>
          </div>
          <pre className={`p-2 text-xs font-mono overflow-x-auto max-h-64 ${theme === 'dark' ? 'bg-slate-950 text-slate-300' : 'bg-gray-50 text-gray-700'}`}>
            {diffLoading ? 'Loading…' : diff || 'No changes'}
          </pre>
        </div>
      )}
    </div>
  );
}

// P6.2: Code navigation panel — global symbol search, per-file outline
// (opened via the {} button in the file tree), definitions + references, and
// a jump-to-line viewer with breadcrumbs. Backed by the structural index
// endpoints from P6.2-partial; no embedding model needed.
interface SymbolHit {
  name: string;
  kind: string;
  sig?: string | null;
  file_ref: string;
  start_line: number;
  end_line: number;
  parent?: string | null;
}

interface RefData {
  name: string;
  definitions: Array<{ file_ref: string; kind: string; start_line: number }>;
  references: Array<{ from_file: string; from_symbol?: string | null; kind: string; line: number }>;
}

const KIND_BADGE: Record<string, string> = {
  function: 'bg-indigo-500/15 text-indigo-400',
  method: 'bg-indigo-500/15 text-indigo-400',
  class: 'bg-purple-500/15 text-purple-400',
  interface: 'bg-sky-500/15 text-sky-400',
  type: 'bg-sky-500/15 text-sky-400',
  struct: 'bg-sky-500/15 text-sky-400',
  enum: 'bg-teal-500/15 text-teal-400',
};

function KindBadge({ kind, theme }: { kind: string; theme: 'dark' | 'light' }) {
  const cls = KIND_BADGE[kind] || (theme === 'dark' ? 'bg-slate-700/60 text-slate-300' : 'bg-gray-200 text-gray-600');
  return <span className={`text-[10px] px-1.5 py-0.5 rounded font-mono shrink-0 ${cls}`}>{kind}</span>;
}

export function CodeNavPanel({ apiUrl, projectId, projectName, theme, files, outlineFor, setOutlineFor }: {
  apiUrl: string;
  projectId: string;
  projectName: string;
  theme: 'dark' | 'light';
  files: ProjectFileMeta[];
  outlineFor: string | null;
  setOutlineFor: (p: string | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SymbolHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [navError, setNavError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const [outline, setOutline] = useState<SymbolHit[] | null>(null);
  const [refsFor, setRefsFor] = useState<string | null>(null);
  const [refData, setRefData] = useState<RefData | null>(null);

  const [viewing, setViewing] = useState<{ path: string; line: number; symbol?: string } | null>(null);
  const [viewContent, setViewContent] = useState<string | null>(null);
  const [indexing, setIndexing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const targetRef = useRef<HTMLDivElement>(null);

  const mutedCls = theme === 'dark' ? 'text-slate-500' : 'text-gray-400';
  const bodyText = theme === 'dark' ? 'text-slate-200' : 'text-gray-700';
  const chipBtn = `text-[11px] px-2 py-0.5 rounded-lg transition-colors ${theme === 'dark' ? 'bg-slate-700 hover:bg-slate-600 text-slate-100 disabled:opacity-40' : 'bg-gray-200 hover:bg-gray-300 text-gray-800 disabled:opacity-40'}`;

  // Outline follows the {} button in the file tree.
  useEffect(() => {
    if (!outlineFor) { setOutline(null); return; }
    let alive = true;
    fetch(`${apiUrl}/api/projects/${projectId}/outline?path=${encodeURIComponent(outlineFor)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!alive) return;
        if (!r.ok) setNavError(d.detail || `Outline failed (${r.status})`);
        else { setNavError(null); setOutline((d.symbols as SymbolHit[]) || []); }
      })
      .catch((e) => alive && setNavError(e instanceof Error ? e.message : 'Outline failed'));
    return () => { alive = false; };
  }, [apiUrl, projectId, outlineFor, refreshTick]);

  // Center the highlighted line once content arrives (jsdom has no layout).
  useEffect(() => {
    if (!viewing || !viewContent) return;
    const el = targetRef.current;
    try { el?.scrollIntoView({ block: 'center' }); } catch { /* not implemented in jsdom */ }
  }, [viewing, viewContent]);

  const fetchSymbols = async (q: string) => {
    setSearching(true);
    setNavError(null);
    try {
      const res = await fetch(`${apiUrl}/api/projects/${projectId}/symbols?q=${encodeURIComponent(q)}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.detail || `Symbol search failed (${res.status})`);
      setHits((d.symbols as SymbolHit[]) || []);
    } catch (e) {
      setNavError(e instanceof Error ? e.message : 'Symbol search failed');
      setHits([]);
    } finally {
      setSearching(false);
    }
  };

  const runSearch = () => {
    const q = query.trim();
    if (!q || searching) return;
    void fetchSymbols(q);
  };

  const toggleRefs = async (name: string) => {
    if (refsFor === name) { setRefsFor(null); setRefData(null); return; }
    setRefsFor(name);
    setRefData(null);
    try {
      const res = await fetch(`${apiUrl}/api/projects/${projectId}/symbols/${encodeURIComponent(name)}/references`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.detail || `References failed (${res.status})`);
      setRefData(d as RefData);
    } catch (e) {
      setNavError(e instanceof Error ? e.message : 'References failed');
    }
  };

  const openAt = async (path: string, line: number, symbol?: string) => {
    setNavError(null);
    const f = files.find((x) => x.path === path);
    if (!f) { setNavError(`"${path}" is not among the imported files`); return; }
    try {
      const res = await fetch(`${apiUrl}/api/projects/${projectId}/files/${f.id}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.detail || `Failed to load file (${res.status})`);
      setViewContent(typeof d.content === 'string' ? d.content : '');
      setViewing({ path, line, symbol });
    } catch (e) {
      setNavError(e instanceof Error ? e.message : 'Failed to load file');
    }
  };

  const indexSymbols = async () => {
    setIndexing(true);
    setNavError(null);
    try {
      const res = await fetch(`${apiUrl}/api/projects/${projectId}/index-symbols`, { method: 'POST' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.detail || `Indexing failed (${res.status})`);
      setNote(`Indexed ${d.symbols ?? 0} symbols / ${d.references ?? 0} references in ${d.files_indexed ?? 0} files`);
      setRefreshTick((t) => t + 1);
      if (query.trim()) void fetchSymbols(query.trim());
    } catch (e) {
      setNavError(e instanceof Error ? e.message : 'Indexing failed');
    } finally {
      setIndexing(false);
    }
  };

  const displayName = (h: SymbolHit) => (h.parent ? `${h.parent}.${h.name}` : h.name);

  const MAX_VIEW_LINES = 8000;
  const viewLines = viewing && viewContent !== null ? viewContent.split('\n') : [];

  return (
    <div className={`mx-3 mt-3 p-3 rounded-lg border ${theme === 'dark' ? 'bg-slate-800/40 border-slate-700' : 'bg-white border-gray-200'}`}>
      <div className="flex items-center gap-2 mb-2">
        <span className="text-xs font-medium opacity-70">Code navigation</span>
        <button onClick={() => void indexSymbols()} disabled={indexing} className={`ml-auto ${chipBtn}`} title="Rebuild the structural symbol index (no embedding model needed)">
          {indexing ? 'Indexing…' : '⚙ Index symbols'}
        </button>
      </div>

      {/* Global symbol search */}
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') runSearch(); }}
          placeholder="Find a symbol — function, class, method…"
          className={`flex-1 min-w-0 bg-transparent outline-none text-sm ${theme === 'dark' ? 'text-slate-100 placeholder:text-slate-500' : 'text-gray-800 placeholder:text-gray-400'}`}
        />
        <button onClick={runSearch} disabled={searching || !query.trim()} className={chipBtn}>
          {searching ? 'Searching…' : 'Go'}
        </button>
      </div>

      {navError && <div className="mt-2 p-2 rounded-lg bg-rose-500/10 text-rose-500 text-xs">⚠️ {navError}</div>}
      {note && <div className={`mt-2 text-xs ${theme === 'dark' ? 'text-emerald-400' : 'text-emerald-600'}`}>{note}</div>}

      {/* Search results */}
      {hits !== null && (
        <div className={`mt-2 max-h-44 overflow-y-auto divide-y ${theme === 'dark' ? 'divide-slate-700/60' : 'divide-gray-100'}`}>
          {hits.length === 0 && <p className={`text-xs py-2 ${mutedCls}`}>No symbols matched — try "Index symbols" first.</p>}
          {hits.slice(0, 50).map((h, i) => (
            <div key={`${h.file_ref}:${h.start_line}:${h.name}:${i}`} className="py-1.5">
              <div className="flex items-center gap-2 text-xs min-w-0">
                <button onClick={() => void openAt(h.file_ref, h.start_line, displayName(h))} className={`font-mono truncate hover:underline text-left ${bodyText}`} title={h.sig || undefined}>
                  {displayName(h)}
                </button>
                <KindBadge kind={h.kind} theme={theme} />
                <span className={`font-mono truncate ${mutedCls}`}>{h.file_ref}:{h.start_line}</span>
                <button onClick={() => void toggleRefs(h.name)} className={`ml-auto shrink-0 ${chipBtn}`} title="Definitions and every indexed use">
                  {refsFor === h.name ? 'Hide refs' : 'Refs'}
                </button>
              </div>
              {refsFor === h.name && refData && (
                <div className={`mt-1 ml-2 pl-2 border-l text-xs ${theme === 'dark' ? 'border-slate-700' : 'border-gray-200'}`}>
                  {refData.definitions.map((d, j) => (
                    <button key={`d${j}`} onClick={() => void openAt(d.file_ref, d.start_line, refData.name)} className="flex items-center gap-2 py-0.5 hover:underline text-left w-full min-w-0">
                      <span className={mutedCls}>def</span>
                      <KindBadge kind={d.kind} theme={theme} />
                      <span className={`font-mono truncate ${bodyText}`}>{d.file_ref}:{d.start_line}</span>
                    </button>
                  ))}
                  {refData.references.map((r, j) => (
                    <button key={`r${j}`} onClick={() => void openAt(r.from_file, r.line, r.from_symbol || undefined)} className="flex items-center gap-2 py-0.5 hover:underline text-left w-full min-w-0">
                      <span className={`${mutedCls} shrink-0`}>{r.kind}</span>
                      <span className={`font-mono truncate ${bodyText}`}>{r.from_file}:{r.line}</span>
                      {r.from_symbol && <span className={`truncate ${mutedCls}`}>in {r.from_symbol}()</span>}
                    </button>
                  ))}
                  {refData.definitions.length === 0 && refData.references.length === 0 && (
                    <p className={`py-1 ${mutedCls}`}>No definitions or uses indexed for "{refData.name}".</p>
                  )}
                </div>
              )}
            </div>
          ))}
          {hits.length > 50 && <p className={`text-xs py-1.5 ${mutedCls}`}>…and {hits.length - 50} more — refine the query.</p>}
        </div>
      )}

      {/* Per-file outline (opened from {} in the file tree) */}
      {outlineFor && (
        <div className={`mt-2 pt-2 border-t ${theme === 'dark' ? 'border-slate-700/60' : 'border-gray-100'}`}>
          <div className="flex items-center gap-1 text-xs mb-1 min-w-0">
            <span className={mutedCls}>{projectName}</span>
            <span className={mutedCls}>›</span>
            <span className={`font-mono truncate ${bodyText}`}>{outlineFor}</span>
            <button onClick={() => setOutlineFor(null)} className={`ml-auto shrink-0 hover:text-rose-500 ${mutedCls}`} title="Close outline">✕</button>
          </div>
          {outline === null ? (
            <p className={`text-xs ${mutedCls}`}>Loading outline…</p>
          ) : outline.length === 0 ? (
            <p className={`text-xs ${mutedCls}`}>No symbols in this file — non-code file, or indexed before P6.2? Try "Index symbols".</p>
          ) : (
            <div className="max-h-44 overflow-y-auto">
              {outline.map((s, i) => (
                <button key={`${s.name}:${i}`} onClick={() => void openAt(outlineFor, s.start_line, displayName(s))}
                  className={`flex items-center gap-2 w-full text-left text-xs py-1 rounded ${s.parent ? 'pl-4' : ''} ${theme === 'dark' ? 'hover:bg-slate-700/40' : 'hover:bg-gray-100'}`}>
                  <KindBadge kind={s.kind} theme={theme} />
                  <span className={`font-mono truncate ${bodyText}`} title={s.sig || undefined}>{s.name}</span>
                  {s.sig && <span className={`truncate hidden md:inline ${mutedCls}`}>{s.sig}</span>}
                  <span className={`ml-auto shrink-0 font-mono ${mutedCls}`}>L{s.start_line}{s.end_line !== s.start_line ? `–${s.end_line}` : ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Jump-to-line viewer */}
      {viewing && (
        <div className={`mt-2 pt-2 border-t ${theme === 'dark' ? 'border-slate-700/60' : 'border-gray-100'}`}>
          <div className="flex items-center gap-1 text-xs mb-1 min-w-0">
            <span className={mutedCls}>{projectName}</span>
            <span className={mutedCls}>›</span>
            <button onClick={() => setOutlineFor(viewing.path)} className={`font-mono truncate hover:underline ${bodyText}`}>{viewing.path}</button>
            {viewing.symbol && (<><span className={mutedCls}>›</span><span className={`font-mono truncate ${bodyText}`}>{viewing.symbol}</span></>)}
            <span className={`shrink-0 font-mono ${mutedCls}`}>:{viewing.line}</span>
            <button onClick={() => { setViewing(null); setViewContent(null); }} className={`ml-auto shrink-0 hover:text-rose-500 ${mutedCls}`} title="Close viewer">✕</button>
          </div>
          <div className={`max-h-72 overflow-auto rounded font-mono text-xs py-1 ${theme === 'dark' ? 'bg-slate-950/70 text-slate-300' : 'bg-gray-50 text-gray-700'}`}>
            {viewLines.slice(0, MAX_VIEW_LINES).map((t, i) => {
              const n = i + 1;
              const target = n === viewing.line;
              return (
                <div key={n} data-testid={`code-line-${n}`} ref={target ? targetRef : undefined}
                  className={`flex ${target ? 'bg-indigo-500/20' : ''}`}>
                  <span className="w-10 shrink-0 text-right pr-2 select-none opacity-40 tabular-nums">{n}</span>
                  <span className="whitespace-pre-wrap break-all flex-1 pr-2">{t || ' '}</span>
                </div>
              );
            })}
            {viewLines.length > MAX_VIEW_LINES && <p className={`px-2 py-1 ${mutedCls}`}>…preview truncated at {MAX_VIEW_LINES} lines.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
