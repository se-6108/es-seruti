import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  Check,
  Code2,
  Copy,
  CopyPlus,
  Database,
  FileCode2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  WrapText,
  X,
} from 'lucide-react';
import {
  createSqlScript,
  deleteSqlScript,
  fetchSqlScripts,
  SQL_SCRIPTS_MIGRATION_SQL,
  SqlScriptsTableMissingError,
  updateSqlScript,
} from '../lib/serutiService';
import { showToast, veritySwal } from '../lib/swal';
import { FIELD_LIMITS, type SqlScript, type UserProfile } from '../types/seruti';

interface SqlScriptsPanelProps {
  userProfile: UserProfile;
}

type EditorThemeId = 'atom-one-dark' | 'atom-one-light' | 'dracula' | 'nord';
type EditorFontId =
  | 'fira-code'
  | 'jetbrains-mono'
  | 'sf-mono'
  | 'source-code-pro'
  | 'ibm-plex-mono';

interface EditorThemePalette {
  id: EditorThemeId;
  label: string;
  isDark: boolean;
  windowBg: string;
  chromeBg: string;
  chromeBorder: string;
  activeTabBg: string;
  gutterBg: string;
  gutterText: string;
  text: string;
  caret: string;
  selectionBg: string;
  muted: string;
  controlBg: string;
  controlBorder: string;
  tokens: {
    keyword: string;
    func: string;
    string: string;
    number: string;
    comment: string;
    operator: string;
    identifier: string;
  };
}

const EDITOR_THEMES: Record<EditorThemeId, EditorThemePalette> = {
  'atom-one-dark': {
    id: 'atom-one-dark',
    label: 'Atom One Dark',
    isDark: true,
    windowBg: '#282C34',
    chromeBg: '#21252B',
    chromeBorder: '#181A1F',
    activeTabBg: '#282C34',
    gutterBg: '#242830',
    gutterText: '#636D83',
    text: '#ABB2BF',
    caret: '#528BFF',
    selectionBg: 'rgba(62, 68, 81, 0.75)',
    muted: '#7F848E',
    controlBg: '#2C313A',
    controlBorder: '#3B4048',
    tokens: {
      keyword: '#C678DD',
      func: '#61AFEF',
      string: '#98C379',
      number: '#D19A66',
      comment: '#5C6370',
      operator: '#56B6C2',
      identifier: '#E5C07B',
    },
  },
  'atom-one-light': {
    id: 'atom-one-light',
    label: 'Atom One Light',
    isDark: false,
    windowBg: '#FAFAFA',
    chromeBg: '#EAEAEB',
    chromeBorder: '#D4D4D8',
    activeTabBg: '#FAFAFA',
    gutterBg: '#F2F2F3',
    gutterText: '#9D9D9F',
    text: '#383A42',
    caret: '#526FFF',
    selectionBg: 'rgba(82, 111, 255, 0.16)',
    muted: '#696C77',
    controlBg: '#FFFFFF',
    controlBorder: '#D4D4D8',
    tokens: {
      keyword: '#A626A4',
      func: '#4078F2',
      string: '#50A14F',
      number: '#986801',
      comment: '#A0A1A7',
      operator: '#0184BC',
      identifier: '#C18401',
    },
  },
  dracula: {
    id: 'dracula',
    label: 'Dracula',
    isDark: true,
    windowBg: '#282A36',
    chromeBg: '#21222C',
    chromeBorder: '#191A21',
    activeTabBg: '#282A36',
    gutterBg: '#242631',
    gutterText: '#6272A4',
    text: '#F8F8F2',
    caret: '#F8F8F2',
    selectionBg: 'rgba(68, 71, 90, 0.8)',
    muted: '#8BE9FD',
    controlBg: '#343746',
    controlBorder: '#44475A',
    tokens: {
      keyword: '#FF79C6',
      func: '#50FA7B',
      string: '#F1FA8C',
      number: '#BD93F9',
      comment: '#6272A4',
      operator: '#8BE9FD',
      identifier: '#FFB86C',
    },
  },
  nord: {
    id: 'nord',
    label: 'Nord',
    isDark: true,
    windowBg: '#2E3440',
    chromeBg: '#272C36',
    chromeBorder: '#20242D',
    activeTabBg: '#2E3440',
    gutterBg: '#2B303B',
    gutterText: '#616E88',
    text: '#D8DEE9',
    caret: '#88C0D0',
    selectionBg: 'rgba(76, 86, 106, 0.75)',
    muted: '#81A1C1',
    controlBg: '#3B4252',
    controlBorder: '#4C566A',
    tokens: {
      keyword: '#81A1C1',
      func: '#88C0D0',
      string: '#A3BE8C',
      number: '#B48EAD',
      comment: '#616E88',
      operator: '#8FBCBB',
      identifier: '#EBCB8B',
    },
  },
};

const EDITOR_FONTS: Record<
  EditorFontId,
  { id: EditorFontId; label: string; family: string; ligatures: boolean }
> = {
  'fira-code': {
    id: 'fira-code',
    label: 'Fira Code',
    family: "'Fira Code', 'JetBrains Mono', ui-monospace, monospace",
    ligatures: true,
  },
  'jetbrains-mono': {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono',
    family: "'JetBrains Mono', 'Fira Code', ui-monospace, monospace",
    ligatures: true,
  },
  'sf-mono': {
    id: 'sf-mono',
    label: 'SF Mono / Menlo',
    family: "'SFMono-Regular', 'SF Mono', Menlo, Monaco, Consolas, ui-monospace, monospace",
    ligatures: false,
  },
  'source-code-pro': {
    id: 'source-code-pro',
    label: 'Source Code Pro',
    family: "'Source Code Pro', Menlo, Consolas, ui-monospace, monospace",
    ligatures: false,
  },
  'ibm-plex-mono': {
    id: 'ibm-plex-mono',
    label: 'IBM Plex Mono',
    family: "'IBM Plex Mono', Menlo, Consolas, ui-monospace, monospace",
    ligatures: false,
  },
};

const FONT_SIZES = [12, 13, 14, 15] as const;

const PRESET_CATEGORIES = [
  'Tarik Anomali',
  'Rekap & Validasi',
  'Cek Ruta',
  'Lainnya',
] as const;

const PREFS_STORAGE_KEY = 'es-seruti:sql-editor-prefs:v1';

interface EditorPrefs {
  theme: EditorThemeId;
  font: EditorFontId;
  fontSize: number;
  wordWrap: boolean;
}

const DEFAULT_PREFS: EditorPrefs = {
  theme: 'atom-one-dark',
  font: 'fira-code',
  fontSize: 13,
  wordWrap: false,
};

function loadEditorPrefs(): EditorPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<EditorPrefs>;
    return {
      theme:
        parsed.theme && parsed.theme in EDITOR_THEMES
          ? parsed.theme
          : DEFAULT_PREFS.theme,
      font:
        parsed.font && parsed.font in EDITOR_FONTS
          ? parsed.font
          : DEFAULT_PREFS.font,
      fontSize:
        typeof parsed.fontSize === 'number' &&
        (FONT_SIZES as readonly number[]).includes(parsed.fontSize)
          ? parsed.fontSize
          : DEFAULT_PREFS.fontSize,
      wordWrap: typeof parsed.wordWrap === 'boolean' ? parsed.wordWrap : false,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

const SAMPLE_SERUTI_SQL = `-- Tarik daftar anomali & catatan blok Web Entri SERUTI
SELECT
  a.kode_wilayah,
  a.nks,
  a.no_ruta,
  a.nama_krt,
  a.kode_anomali,
  a.nilai_awal,
  COALESCE(TRIM(a.catatan_blok), '') AS catatan_web_seruti
FROM seruti_anomali AS a
WHERE a.tahun = 2026
  AND a.triwulan = 'II'
  AND a.kode_kab = '6108'
ORDER BY
  a.nks ASC,
  CAST(a.no_ruta AS INTEGER) ASC,
  a.kode_anomali ASC;`;

// ----------------------------------------------------------------------------
// Lightweight zero-dependency SQL syntax tokenizer
// ----------------------------------------------------------------------------

const SQL_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'JOIN', 'INNER', 'LEFT', 'RIGHT', 'OUTER', 'FULL', 'CROSS',
  'ON', 'USING', 'AS', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'TRUE', 'FALSE',
  'LIKE', 'ILIKE', 'SIMILAR', 'TO', 'BETWEEN', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END',
  'GROUP', 'BY', 'HAVING', 'ORDER', 'ASC', 'DESC', 'NULLS', 'FIRST', 'LAST',
  'LIMIT', 'OFFSET', 'FETCH', 'NEXT', 'ROWS', 'ONLY', 'DISTINCT', 'ALL', 'UNION',
  'INTERSECT', 'EXCEPT', 'WITH', 'RECURSIVE', 'EXISTS', 'ANY', 'SOME',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'RETURNING', 'CONFLICT', 'DO', 'NOTHING',
  'CREATE', 'REPLACE', 'TEMP', 'TEMPORARY', 'TABLE', 'VIEW', 'INDEX', 'IF', 'ALTER', 'DROP',
  'ADD', 'COLUMN', 'CONSTRAINT', 'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'UNIQUE', 'CHECK', 'DEFAULT',
  'CAST', 'OVER', 'PARTITION', 'WINDOW', 'FILTER', 'WITHIN', 'LATERAL', 'NATURAL',
  'INTEGER', 'INT', 'BIGINT', 'SMALLINT', 'NUMERIC', 'DECIMAL', 'REAL', 'FLOAT', 'DOUBLE',
  'TEXT', 'VARCHAR', 'CHAR', 'BOOLEAN', 'BOOL', 'DATE', 'TIMESTAMP', 'TIMESTAMPTZ', 'JSON', 'JSONB', 'UUID',
]);

const SQL_FUNCTIONS = new Set([
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE', 'NULLIF', 'IFNULL', 'NVL',
  'CONCAT', 'CONCAT_WS', 'SUBSTRING', 'SUBSTR', 'TRIM', 'LTRIM', 'RTRIM',
  'LOWER', 'UPPER', 'INITCAP', 'LENGTH', 'CHAR_LENGTH', 'REPLACE', 'REGEXP_REPLACE', 'REGEXP_MATCHES',
  'SPLIT_PART', 'LEFT', 'RIGHT', 'LPAD', 'RPAD', 'POSITION', 'STRPOS',
  'ROUND', 'FLOOR', 'CEIL', 'CEILING', 'ABS', 'MOD', 'POWER', 'SQRT',
  'NOW', 'CURRENT_DATE', 'CURRENT_TIMESTAMP', 'DATE_TRUNC', 'DATE_PART', 'EXTRACT', 'TO_CHAR', 'TO_DATE',
  'STRING_AGG', 'GROUP_CONCAT', 'ARRAY_AGG', 'JSON_AGG', 'JSONB_AGG', 'JSON_BUILD_OBJECT', 'JSONB_BUILD_OBJECT',
  'ROW_NUMBER', 'RANK', 'DENSE_RANK', 'NTILE', 'LAG', 'LEAD', 'FIRST_VALUE', 'LAST_VALUE',
  'GREATEST', 'LEAST', 'CONVERT', 'IF',
]);

type SqlTokenType =
  | 'plain'
  | 'keyword'
  | 'func'
  | 'string'
  | 'number'
  | 'comment'
  | 'operator'
  | 'identifier';

interface SqlToken {
  type: SqlTokenType;
  value: string;
}

function tokenizeSql(source: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  const len = source.length;
  let i = 0;

  while (i < len) {
    const ch = source[i];
    const next = i + 1 < len ? source[i + 1] : '';

    // Single-line comment -- ...
    if (ch === '-' && next === '-') {
      let end = i + 2;
      while (end < len && source[end] !== '\n') end += 1;
      tokens.push({ type: 'comment', value: source.slice(i, end) });
      i = end;
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      let end = i + 2;
      while (end < len && !(source[end] === '*' && source[end + 1] === '/')) {
        end += 1;
      }
      end = end < len ? end + 2 : len;
      tokens.push({ type: 'comment', value: source.slice(i, end) });
      i = end;
      continue;
    }

    // Single-quoted string literal ('...' with '' escape)
    if (ch === "'") {
      let end = i + 1;
      while (end < len) {
        if (source[end] === "'") {
          if (source[end + 1] === "'") {
            end += 2;
            continue;
          }
          end += 1;
          break;
        }
        end += 1;
      }
      tokens.push({ type: 'string', value: source.slice(i, end) });
      i = end;
      continue;
    }

    // Double-quoted or backtick identifier
    if (ch === '"' || ch === '`') {
      const quote = ch;
      let end = i + 1;
      while (end < len) {
        if (source[end] === quote) {
          if (source[end + 1] === quote) {
            end += 2;
            continue;
          }
          end += 1;
          break;
        }
        end += 1;
      }
      tokens.push({ type: 'identifier', value: source.slice(i, end) });
      i = end;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      let end = i + 1;
      while (end < len && /[0-9._]/.test(source[end])) end += 1;
      tokens.push({ type: 'number', value: source.slice(i, end) });
      i = end;
      continue;
    }

    // Words (keywords, functions, identifiers)
    if (/[A-Za-z_]/.test(ch)) {
      let end = i + 1;
      while (end < len && /[A-Za-z0-9_$]/.test(source[end])) end += 1;
      const word = source.slice(i, end);
      const upper = word.toUpperCase();
      // Peek ahead for '(' to identify function calls
      let peek = end;
      while (peek < len && (source[peek] === ' ' || source[peek] === '\t')) peek += 1;
      const followedByParen = source[peek] === '(';

      if (SQL_FUNCTIONS.has(upper) && followedByParen) {
        tokens.push({ type: 'func', value: word });
      } else if (SQL_KEYWORDS.has(upper)) {
        tokens.push({ type: 'keyword', value: word });
      } else if (followedByParen) {
        tokens.push({ type: 'func', value: word });
      } else {
        tokens.push({ type: 'plain', value: word });
      }
      i = end;
      continue;
    }

    // Multi-char & single-char operators
    if ('=<>!+-*/%|&^~:,;()'.includes(ch)) {
      const two = ch + next;
      if (['<>', '!=', '<=', '>=', '||', '::', '->>', '->'].includes(two)) {
        const three = two + (i + 2 < len ? source[i + 2] : '');
        if (three === '->>') {
          tokens.push({ type: 'operator', value: three });
          i += 3;
          continue;
        }
        tokens.push({ type: 'operator', value: two });
        i += 2;
        continue;
      }
      tokens.push({ type: 'operator', value: ch });
      i += 1;
      continue;
    }

    // Whitespace / other characters
    let end = i + 1;
    while (
      end < len &&
      !/[-/'\"`0-9A-Za-z_=<>!+*%|&^~:,;()]/.test(source[end])
    ) {
      end += 1;
    }
    tokens.push({ type: 'plain', value: source.slice(i, end) });
    i = end;
  }

  return tokens;
}

function renderHighlightedSql(code: string, theme: EditorThemePalette): ReactNode[] {
  const tokens = tokenizeSql(code);
  return tokens.map((tok, idx) => {
    if (tok.type === 'plain') {
      return <span key={idx}>{tok.value}</span>;
    }
    const color = theme.tokens[tok.type];
    const isComment = tok.type === 'comment';
    const isKeyword = tok.type === 'keyword';
    return (
      <span
        key={idx}
        style={{
          color,
          fontStyle: isComment ? 'italic' : 'normal',
          fontWeight: isKeyword ? 600 : 400,
        }}
      >
        {tok.value}
      </span>
    );
  });
}

async function copyTextReliable(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    area.style.pointerEvents = 'none';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function toSqlFileName(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 38);
  return `${slug || 'query_baru'}.sql`;
}

function formatShortDate(iso?: string | null): string {
  if (!iso) return 'Baru dibuat';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 'Baru dibuat';
  return dt.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SqlScriptsPanel({ userProfile }: SqlScriptsPanelProps) {
  const [scripts, setScripts] = useState<SqlScript[]>([]);
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('Semua');

  // Selected script ID; null means creating a new draft script (when isDraftMode === true)
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isDraftMode, setIsDraftMode] = useState(false);

  // Editable form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(PRESET_CATEGORIES[0]);
  const [customCategoryMode, setCustomCategoryMode] = useState(false);
  const [description, setDescription] = useState('');
  const [sqlContent, setSqlContent] = useState('');

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [copiedEditor, setCopiedEditor] = useState(false);
  const [copiedCardId, setCopiedCardId] = useState<string | null>(null);
  const [copiedMigration, setCopiedMigration] = useState(false);

  const [prefs, setPrefs] = useState<EditorPrefs>(loadEditorPrefs);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const highlightRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);

  const actorName = userProfile.displayName || userProfile.email;
  const activeTheme = EDITOR_THEMES[prefs.theme];
  const activeFont = EDITOR_FONTS[prefs.font];

  useEffect(() => {
    try {
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [prefs]);

  const populateEditorFromScript = useCallback((script: SqlScript) => {
    setSelectedId(script.id);
    setIsDraftMode(false);
    setTitle(script.title);
    const isPreset = (PRESET_CATEGORIES as readonly string[]).includes(script.category);
    setCustomCategoryMode(!isPreset && Boolean(script.category));
    setCategory(script.category || PRESET_CATEGORIES[0]);
    setDescription(script.description || '');
    setSqlContent(script.sqlContent || '');
  }, []);

  const loadScripts = useCallback(
    async (preferredSelectId?: string | null) => {
      setLoading(true);
      setLoadError(null);
      try {
        const list = await fetchSqlScripts();
        setTableMissing(false);
        setScripts(list);

        if (list.length === 0) {
          setSelectedId(null);
          setIsDraftMode(false);
          return;
        }

        const target =
          (preferredSelectId
            ? list.find((s) => s.id === preferredSelectId)
            : null) ||
          (selectedId ? list.find((s) => s.id === selectedId) : null) ||
          list[0];

        if (target) {
          populateEditorFromScript(target);
        }
      } catch (err) {
        if (err instanceof SqlScriptsTableMissingError) {
          setTableMissing(true);
          setScripts([]);
        } else {
          setLoadError(
            err instanceof Error
              ? err.message
              : 'Gagal memuat skrip SQL dari Supabase.'
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [populateEditorFromScript, selectedId]
  );

  // Load once on mount
  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    void loadScripts();
  }, [loadScripts]);

  const activeScript = useMemo(
    () => (selectedId ? scripts.find((s) => s.id === selectedId) || null : null),
    [scripts, selectedId]
  );

  const isDirty = useMemo(() => {
    if (isDraftMode) {
      return Boolean(
        title.trim() || description.trim() || sqlContent.trim()
      );
    }
    if (!activeScript) return false;
    return (
      title !== activeScript.title ||
      category !== activeScript.category ||
      description !== activeScript.description ||
      sqlContent !== activeScript.sqlContent
    );
  }, [isDraftMode, activeScript, title, category, description, sqlContent]);

  const allCategories = useMemo(() => {
    const set = new Set<string>(PRESET_CATEGORIES);
    for (const s of scripts) {
      if (s.category.trim()) set.add(s.category.trim());
    }
    return ['Semua', ...Array.from(set)];
  }, [scripts]);

  const filteredScripts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scripts.filter((s) => {
      if (categoryFilter !== 'Semua' && s.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.sqlContent.toLowerCase().includes(q)
      );
    });
  }, [scripts, searchQuery, categoryFilter]);

  const lineCount = useMemo(() => {
    if (!sqlContent) return 1;
    return sqlContent.split('\n').length;
  }, [sqlContent]);

  const highlightedNodes = useMemo(
    () =>
      renderHighlightedSql(
        sqlContent.endsWith('\n') ? `${sqlContent} ` : sqlContent || ' ',
        activeTheme
      ),
    [sqlContent, activeTheme]
  );

  const migrationHighlightedNodes = useMemo(
    () => renderHighlightedSql(SQL_SCRIPTS_MIGRATION_SQL, activeTheme),
    [activeTheme]
  );

  const confirmDiscardIfDirty = async (): Promise<boolean> => {
    if (!isDirty) return true;
    const res = await veritySwal({
      icon: 'warning',
      title: 'Ada Perubahan Belum Disimpan',
      text: 'Perubahan pada skrip yang sedang dibuka akan hilang jika Anda berpindah sekarang.',
      showCancelButton: true,
      confirmButtonText: 'Lanjutkan & Buang Perubahan',
      cancelButtonText: 'Kembali ke Editor',
    });
    return res.isConfirmed;
  };

  const handleSelectScript = async (script: SqlScript) => {
    if (script.id === selectedId && !isDraftMode) return;
    if (!(await confirmDiscardIfDirty())) return;
    populateEditorFromScript(script);
  };

  const handleStartNewDraft = async (withSample = false) => {
    if (!(await confirmDiscardIfDirty())) return;
    setSelectedId(null);
    setIsDraftMode(true);
    setTitle(withSample ? 'Tarik Anomali SERUTI Triwulan II' : '');
    setCategory(PRESET_CATEGORIES[0]);
    setCustomCategoryMode(false);
    setDescription(
      withSample
        ? 'Query dasar untuk menarik daftar anomali beserta catatan blok dari SQL Web Entri SERUTI.'
        : ''
    );
    setSqlContent(withSample ? SAMPLE_SERUTI_SQL : '');
    window.setTimeout(() => {
      if (!withSample) {
        document.getElementById('sql-script-title-input')?.focus();
      } else {
        textareaRef.current?.focus();
      }
    }, 30);
  };

  const handleDuplicateCurrent = async () => {
    if (!activeScript) return;
    if (!(await confirmDiscardIfDirty())) return;
    setSelectedId(null);
    setIsDraftMode(true);
    setTitle(`${activeScript.title} (Salinan)`);
    const isPreset = (PRESET_CATEGORIES as readonly string[]).includes(
      activeScript.category
    );
    setCustomCategoryMode(!isPreset && Boolean(activeScript.category));
    setCategory(activeScript.category || PRESET_CATEGORIES[0]);
    setDescription(activeScript.description || '');
    setSqlContent(activeScript.sqlContent || '');
    void showToast('info', 'Draf salinan siap — sesuaikan nama lalu klik Simpan.');
  };

  const handleRevertDraft = () => {
    if (activeScript) {
      populateEditorFromScript(activeScript);
      void showToast('info', 'Perubahan dikembalikan ke versi tersimpan.');
    } else if (isDraftMode) {
      if (scripts.length > 0) {
        populateEditorFromScript(scripts[0]);
      } else {
        setIsDraftMode(false);
        setTitle('');
        setDescription('');
        setSqlContent('');
      }
    }
  };

  const handleSave = useCallback(async () => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      void showToast('warning', 'Isi nama skrip SQL terlebih dahulu.');
      document.getElementById('sql-script-title-input')?.focus();
      return;
    }
    if (!sqlContent.trim()) {
      void showToast('warning', 'Isi query SQL tidak boleh kosong.');
      textareaRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      const payload = {
        title: cleanTitle,
        category: category.trim() || PRESET_CATEGORIES[0],
        description: description.trim(),
        sqlContent,
      };

      if (isDraftMode || !selectedId) {
        const created = await createSqlScript(payload, actorName);
        setScripts((prev) => [created, ...prev]);
        populateEditorFromScript(created);
        void showToast('success', `Skrip "${created.title}" berhasil disimpan.`);
      } else {
        const updated = await updateSqlScript(selectedId, payload, actorName);
        setScripts((prev) => {
          const rest = prev.filter((item) => item.id !== updated.id);
          return [updated, ...rest];
        });
        populateEditorFromScript(updated);
        void showToast('success', `Perubahan pada "${updated.title}" tersimpan.`);
      }
    } catch (err) {
      if (err instanceof SqlScriptsTableMissingError) {
        setTableMissing(true);
      } else {
        await veritySwal({
          icon: 'error',
          title: 'Gagal Menyimpan Skrip SQL',
          text: err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan.',
        });
      }
    } finally {
      setSaving(false);
    }
  }, [
    title,
    category,
    description,
    sqlContent,
    isDraftMode,
    selectedId,
    actorName,
    populateEditorFromScript,
  ]);

  const handleDelete = async () => {
    if (!activeScript) return;
    const res = await veritySwal({
      icon: 'warning',
      title: 'Hapus Skrip SQL?',
      text: `Skrip "${activeScript.title}" akan dihapus permanen dari database Supabase.`,
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal',
    });
    if (!res.isConfirmed) return;

    setDeleting(true);
    try {
      await deleteSqlScript(activeScript.id);
      const remaining = scripts.filter((s) => s.id !== activeScript.id);
      setScripts(remaining);
      if (remaining.length > 0) {
        populateEditorFromScript(remaining[0]);
      } else {
        setSelectedId(null);
        setIsDraftMode(false);
        setTitle('');
        setDescription('');
        setSqlContent('');
      }
      void showToast('success', `Skrip "${activeScript.title}" berhasil dihapus.`);
    } catch (err) {
      await veritySwal({
        icon: 'error',
        title: 'Gagal Menghapus Skrip',
        text: err instanceof Error ? err.message : 'Terjadi kesalahan.',
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyEditorSql = async () => {
    if (!sqlContent.trim()) {
      void showToast('warning', 'Belum ada query SQL untuk disalin.');
      return;
    }
    const ok = await copyTextReliable(sqlContent);
    if (ok) {
      setCopiedEditor(true);
      void showToast('success', 'Query SQL tersalin ke clipboard — siap ditempel di Web Entri SERUTI.');
      window.setTimeout(() => setCopiedEditor(false), 1800);
    } else {
      void showToast('error', 'Browser menolak akses clipboard. Silakan blok & salin manual.');
    }
  };

  const handleQuickCopyCard = async (script: SqlScript) => {
    const ok = await copyTextReliable(script.sqlContent);
    if (ok) {
      setCopiedCardId(script.id);
      void showToast('success', `Skrip "${script.title}" tersalin.`);
      window.setTimeout(() => {
        setCopiedCardId((curr) => (curr === script.id ? null : curr));
      }, 1800);
    } else {
      void showToast('error', 'Gagal menyalin ke clipboard.');
    }
  };

  const handleCopyMigrationSql = async () => {
    const ok = await copyTextReliable(SQL_SCRIPTS_MIGRATION_SQL);
    if (ok) {
      setCopiedMigration(true);
      void showToast('success', 'Skrip SQL migrasi tersalin — tempel di Supabase SQL Editor lalu klik Run.');
      window.setTimeout(() => setCopiedMigration(false), 2000);
    }
  };

  const syncEditorScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = ta.scrollTop;
      highlightRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const handleEditorKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Ctrl+S / Cmd+S quick save
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (!saving) {
        void handleSave();
      }
      return;
    }

    const ta = e.currentTarget;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;

    // Tab / Shift+Tab 2-space indent
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        const lineStart = sqlContent.lastIndexOf('\n', start - 1) + 1;
        const prefix = sqlContent.slice(lineStart, lineStart + 2);
        if (prefix === '  ') {
          const nextVal =
            sqlContent.slice(0, lineStart) + sqlContent.slice(lineStart + 2);
          setSqlContent(nextVal);
          window.requestAnimationFrame(() => {
            ta.selectionStart = Math.max(lineStart, start - 2);
            ta.selectionEnd = Math.max(lineStart, end - 2);
          });
        }
      } else {
        const nextVal =
          sqlContent.slice(0, start) + '  ' + sqlContent.slice(end);
        setSqlContent(nextVal);
        window.requestAnimationFrame(() => {
          ta.selectionStart = start + 2;
          ta.selectionEnd = start + 2;
        });
      }
      return;
    }

    // Enter preserves current line's leading indentation
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      const lineStart = sqlContent.lastIndexOf('\n', start - 1) + 1;
      const currentLine = sqlContent.slice(lineStart, start);
      const indentMatch = currentLine.match(/^(\s+)/);
      if (indentMatch) {
        e.preventDefault();
        const indent = indentMatch[1];
        const nextVal =
          sqlContent.slice(0, start) + '\n' + indent + sqlContent.slice(end);
        setSqlContent(nextVal);
        window.requestAnimationFrame(() => {
          const caretPos = start + 1 + indent.length;
          ta.selectionStart = caretPos;
          ta.selectionEnd = caretPos;
        });
      }
    }
  };

  // --------------------------------------------------------------------------
  // Render: Missing Table One-Click Setup View
  // --------------------------------------------------------------------------
  if (tableMissing) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
              Aktifkan Tabel Skrip SQL di Supabase
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              Tabel <code className="font-data font-semibold">public.sql_scripts</code> belum tersedia di proyek Supabase Anda. Salin skrip SQL singkat di bawah ini, tempel ke{' '}
              <strong>Supabase Dashboard → SQL Editor</strong>, klik <strong>Run</strong>, lalu tekan tombol <strong>Coba Muat Ulang</strong>.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopyMigrationSql()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
            >
              {copiedMigration ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedMigration ? 'SQL Tersalin' : 'Salin SQL Migrasi'}
            </button>
            <button
              type="button"
              onClick={() => void loadScripts()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Coba Muat Ulang
            </button>
          </div>
        </div>

        <div
          className="rounded-xl overflow-hidden border"
          style={{
            backgroundColor: activeTheme.windowBg,
            borderColor: activeTheme.chromeBorder,
          }}
        >
          <div
            className="px-4 py-2.5 flex items-center justify-between border-b text-xs"
            style={{
              backgroundColor: activeTheme.chromeBg,
              borderColor: activeTheme.chromeBorder,
              color: activeTheme.muted,
            }}
          >
            <span className="inline-flex items-center gap-2 font-data">
              <Database className="w-3.5 h-3.5" />
              migration_sql_scripts.sql
            </span>
            <span>PostgreSQL · Admin-only RLS</span>
          </div>
          <pre
            className="p-4 overflow-x-auto text-xs leading-relaxed"
            style={{
              fontFamily: activeFont.family,
              color: activeTheme.text,
              fontVariantLigatures: activeFont.ligatures ? 'contextual' : 'none',
            }}
          >
            {migrationHighlightedNodes}
          </pre>
        </div>
      </div>
    );
  }

  const showEditor = isDraftMode || Boolean(activeScript);

  return (
    <div className="space-y-4">
      {loadError && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadScripts()}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-semibold whitespace-nowrap cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* Main Split IDE Layout: Left Script Library + Right Atom SQL Window */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* LEFT SIDEBAR: Script Library, Search & Category Filter */}
        <aside className="lg:col-span-4 xl:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] flex flex-col overflow-hidden lg:min-h-[640px] lg:max-h-[760px]">
          <div className="p-4 border-b border-slate-200/80 dark:border-slate-800 space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white tracking-tight">
                  Brankas Skrip SQL
                </h2>
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {scripts.length} skrip tersimpan · Khusus Admin
                </p>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => void loadScripts(selectedId)}
                  disabled={loading}
                  title="Muat ulang daftar skrip"
                  aria-label="Muat ulang daftar skrip"
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#132235] hover:bg-sky-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleStartNewDraft(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Skrip Baru
                </button>
              </div>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, kategori, atau isi SQL..."
                className="w-full pl-8 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#08101A] text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7] dark:focus:border-cyan-400 transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Bersihkan pencarian"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Interactive Category Filter Buttons */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {allCategories.map((cat) => {
                const active = categoryFilter === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategoryFilter(cat)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#0284C7] text-white'
                        : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Script List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
            {loading && scripts.length === 0 ? (
              <div className="p-4 space-y-3 animate-pulse">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-16 rounded-xl bg-slate-100 dark:bg-slate-800/70"
                  />
                ))}
              </div>
            ) : filteredScripts.length === 0 ? (
              <div className="p-6 text-center space-y-2.5">
                <FileCode2 className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
                <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {scripts.length === 0
                    ? 'Belum ada skrip SQL tersimpan'
                    : 'Tidak ada skrip yang cocok dengan filter'}
                </p>
                {scripts.length === 0 && (
                  <button
                    type="button"
                    onClick={() => void handleStartNewDraft(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-[#0369A1] dark:text-sky-300 text-xs font-semibold hover:bg-sky-100 dark:hover:bg-sky-900/40 transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Muat Contoh Query
                  </button>
                )}
              </div>
            ) : (
              filteredScripts.map((script) => {
                const isSelected = !isDraftMode && script.id === selectedId;
                const lines = script.sqlContent
                  ? script.sqlContent.split('\n').length
                  : 0;
                const isCopied = copiedCardId === script.id;
                return (
                  <div
                    key={script.id}
                    className={`group px-3.5 py-3 flex items-start justify-between gap-2 transition-colors ${
                      isSelected
                        ? 'bg-sky-50/90 dark:bg-sky-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectScript(script)}
                      className="flex-1 min-w-0 text-left space-y-1 cursor-pointer focus:outline-none"
                    >
                      <p
                        className={`text-xs font-semibold truncate ${
                          isSelected
                            ? 'text-[#0369A1] dark:text-cyan-300'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {script.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                        <span>{script.category}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{lines} baris</span>
                        <span aria-hidden="true"> · </span>
                        <span>{formatShortDate(script.updatedAt || script.createdAt)}</span>
                      </p>
                      {script.description && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {script.description}
                        </p>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleQuickCopyCard(script)}
                      title={`Salin SQL "${script.title}"`}
                      aria-label={`Salin SQL ${script.title}`}
                      className={`p-1.5 rounded-lg border text-xs transition-colors shrink-0 cursor-pointer ${
                        isCopied
                          ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-[#132235] text-slate-500 dark:text-slate-300 hover:text-[#0284C7] hover:border-sky-300 dark:hover:text-cyan-300'
                      }`}
                    >
                      {isCopied ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        {/* RIGHT WORKSPACE: Metadata Strip + Atom SQL Code Editor Window */}
        <section className="lg:col-span-8 xl:col-span-9 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] flex flex-col overflow-hidden lg:min-h-[640px] lg:max-h-[760px]">
          {!showEditor ? (
            <div className="flex-1 flex flex-col items-center justify-center p-10 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 flex items-center justify-center text-[#0284C7] dark:text-cyan-400">
                <Code2 className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 max-w-md">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Simpan Query Tarik Data SQL SERUTI
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Buat koleksi skrip SQL yang terorganisasi berdasarkan nama dan kategori, lengkap dengan pewarnaan sintaks, pilihan font coding, dan tema editor ala Atom agar mudah disalin ke Web Entri SERUTI kapan saja.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => void handleStartNewDraft(false)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Buat Skrip Pertama
                </button>
                <button
                  type="button"
                  onClick={() => void handleStartNewDraft(true)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#132235] hover:bg-sky-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[#0284C7] dark:text-cyan-400" />
                  Muat Contoh Query SERUTI
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Editable Metadata Bar */}
              <div className="p-4 border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0A1320] shrink-0 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-6 space-y-1">
                    <label
                      htmlFor="sql-script-title-input"
                      className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                    >
                      Nama Skrip SQL
                    </label>
                    <input
                      id="sql-script-title-input"
                      type="text"
                      value={title}
                      maxLength={FIELD_LIMITS.SQL_TITLE_MAX}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="Contoh: Tarik Anomali Triwulan II - Semua NKS"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1726] text-xs font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7] dark:focus:border-cyan-400"
                    />
                  </div>

                  <div className="md:col-span-3 space-y-1">
                    <label
                      htmlFor="sql-script-category-select"
                      className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                    >
                      Kategori
                    </label>
                    {customCategoryMode ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          id="sql-script-category-select"
                          type="text"
                          value={category}
                          maxLength={FIELD_LIMITS.SQL_CATEGORY_MAX}
                          onChange={(e) => setCategory(e.target.value)}
                          placeholder="Nama kategori..."
                          className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1726] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0284C7]"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setCustomCategoryMode(false);
                            setCategory(PRESET_CATEGORIES[0]);
                          }}
                          title="Kembali ke daftar kategori"
                          className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1726] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <select
                        id="sql-script-category-select"
                        value={category}
                        onChange={(e) => {
                          if (e.target.value === '__custom__') {
                            setCustomCategoryMode(true);
                            setCategory('');
                          } else {
                            setCategory(e.target.value);
                          }
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1726] text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#0284C7] cursor-pointer"
                      >
                        {PRESET_CATEGORIES.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                        <option value="__custom__">+ Kategori Kustom...</option>
                      </select>
                    )}
                  </div>

                  <div className="md:col-span-3 space-y-1">
                    <label
                      htmlFor="sql-script-desc-input"
                      className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                    >
                      Catatan Singkat (Opsional)
                    </label>
                    <input
                      id="sql-script-desc-input"
                      type="text"
                      value={description}
                      maxLength={FIELD_LIMITS.SQL_DESC_MAX}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Kapan query ini dipakai..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1726] text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-[#0284C7] dark:focus:border-cyan-400"
                    />
                  </div>
                </div>
              </div>

              {/* ATOM IDE / TERMINAL WINDOW */}
              <div
                className="flex-1 flex flex-col min-h-[380px] overflow-hidden"
                style={{ backgroundColor: activeTheme.windowBg }}
              >
                {/* Atom Window Top Chrome Bar */}
                <div
                  className="px-3.5 py-2 border-b flex flex-wrap items-center justify-between gap-2.5 shrink-0 select-none"
                  style={{
                    backgroundColor: activeTheme.chromeBg,
                    borderColor: activeTheme.chromeBorder,
                  }}
                >
                  {/* Left: Authentic terminal dots + Active SQL tab */}
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#FF5F56]/90" />
                      <span className="w-2.5 h-2.5 rounded-full bg-[#FFBD2E]/90" />
                      <span className="w-2.5 h-2.5 rounded-full bg-[#27C93F]/90" />
                    </div>

                    <div
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11.5px] font-medium truncate max-w-[230px] border"
                      style={{
                        backgroundColor: activeTheme.activeTabBg,
                        borderColor: activeTheme.chromeBorder,
                        color: activeTheme.text,
                        fontFamily: activeFont.family,
                      }}
                    >
                      <FileCode2
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: activeTheme.tokens.func }}
                      />
                      <span className="truncate">{toSqlFileName(title)}</span>
                      {isDirty && (
                        <span
                          title="Belum disimpan"
                          style={{ color: activeTheme.tokens.number }}
                        >
                          *
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Right: Theme, Font, Size, Wrap & 1-Click Copy Controls */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label="Pilih tema editor"
                      value={prefs.theme}
                      onChange={(e) =>
                        setPrefs((p) => ({
                          ...p,
                          theme: e.target.value as EditorThemeId,
                        }))
                      }
                      className="px-2 py-1 rounded-md text-[11px] font-medium border focus:outline-none cursor-pointer"
                      style={{
                        backgroundColor: activeTheme.controlBg,
                        borderColor: activeTheme.controlBorder,
                        color: activeTheme.text,
                      }}
                    >
                      {Object.values(EDITOR_THEMES).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Pilih font pemrograman"
                      value={prefs.font}
                      onChange={(e) =>
                        setPrefs((p) => ({
                          ...p,
                          font: e.target.value as EditorFontId,
                        }))
                      }
                      className="px-2 py-1 rounded-md text-[11px] font-medium border focus:outline-none cursor-pointer"
                      style={{
                        backgroundColor: activeTheme.controlBg,
                        borderColor: activeTheme.controlBorder,
                        color: activeTheme.text,
                      }}
                    >
                      {Object.values(EDITOR_FONTS).map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>

                    <select
                      aria-label="Ukuran font editor"
                      value={prefs.fontSize}
                      onChange={(e) =>
                        setPrefs((p) => ({
                          ...p,
                          fontSize: Number(e.target.value),
                        }))
                      }
                      className="px-2 py-1 rounded-md text-[11px] font-medium border tabular-nums focus:outline-none cursor-pointer"
                      style={{
                        backgroundColor: activeTheme.controlBg,
                        borderColor: activeTheme.controlBorder,
                        color: activeTheme.text,
                      }}
                    >
                      {FONT_SIZES.map((sz) => (
                        <option key={sz} value={sz}>
                          {sz}px
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() =>
                        setPrefs((p) => ({ ...p, wordWrap: !p.wordWrap }))
                      }
                      title={
                        prefs.wordWrap
                          ? 'Matikan Word Wrap'
                          : 'Aktifkan Word Wrap'
                      }
                      aria-label="Toggle Word Wrap"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-opacity cursor-pointer"
                      style={{
                        backgroundColor: prefs.wordWrap
                          ? activeTheme.tokens.func
                          : activeTheme.controlBg,
                        borderColor: prefs.wordWrap
                          ? activeTheme.tokens.func
                          : activeTheme.controlBorder,
                        color: prefs.wordWrap
                          ? '#0F172A'
                          : activeTheme.text,
                      }}
                    >
                      <WrapText className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Wrap</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleCopyEditorSql()}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-[#0284C7] hover:bg-[#0369A1] text-white text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      {copiedEditor ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedEditor ? 'Tersalin!' : 'Salin SQL'}
                    </button>
                  </div>
                </div>

                {/* Editor Body: Line Number Gutter + Synchronized Syntax Overlay + Textarea */}
                <div className="flex-1 flex min-h-0 relative overflow-hidden">
                  {/* Line Numbers Gutter */}
                  <div
                    ref={gutterRef}
                    aria-hidden="true"
                    className="w-12 shrink-0 select-none overflow-hidden text-right py-4 pr-3 pl-2 border-r tabular-nums"
                    style={{
                      backgroundColor: activeTheme.gutterBg,
                      borderColor: activeTheme.chromeBorder,
                      color: activeTheme.gutterText,
                      fontFamily: activeFont.family,
                      fontSize: `${prefs.fontSize}px`,
                      lineHeight: 1.65,
                    }}
                  >
                    {Array.from({ length: lineCount }, (_, idx) => (
                      <div key={idx}>{idx + 1}</div>
                    ))}
                  </div>

                  {/* Highlight Layer + Editable Textarea */}
                  <div className="flex-1 relative min-w-0 overflow-hidden">
                    <pre
                      ref={highlightRef}
                      aria-hidden="true"
                      className="absolute inset-0 m-0 p-4 overflow-hidden pointer-events-none"
                      style={{
                        fontFamily: activeFont.family,
                        fontSize: `${prefs.fontSize}px`,
                        lineHeight: 1.65,
                        tabSize: 2,
                        color: activeTheme.text,
                        whiteSpace: prefs.wordWrap ? 'pre-wrap' : 'pre',
                        wordBreak: prefs.wordWrap ? 'break-word' : 'normal',
                        overflowWrap: prefs.wordWrap ? 'break-word' : 'normal',
                        fontVariantLigatures: activeFont.ligatures
                          ? 'contextual'
                          : 'none',
                      }}
                    >
                      {sqlContent ? (
                        highlightedNodes
                      ) : (
                        <span
                          style={{
                            color: activeTheme.tokens.comment,
                            fontStyle: 'italic',
                          }}
                        >
                          -- Tulis atau tempel query SQL tarik data Web Entri SERUTI di sini...
                        </span>
                      )}
                    </pre>

                    <textarea
                      ref={textareaRef}
                      value={sqlContent}
                      onChange={(e) => setSqlContent(e.target.value)}
                      onScroll={syncEditorScroll}
                      onKeyDown={handleEditorKeyDown}
                      spellCheck={false}
                      autoCapitalize="off"
                      autoComplete="off"
                      autoCorrect="off"
                      maxLength={FIELD_LIMITS.SQL_CONTENT_MAX}
                      aria-label="Editor query SQL"
                      className="absolute inset-0 w-full h-full m-0 p-4 bg-transparent resize-none focus:outline-none overflow-auto"
                      style={{
                        fontFamily: activeFont.family,
                        fontSize: `${prefs.fontSize}px`,
                        lineHeight: 1.65,
                        tabSize: 2,
                        color: 'transparent',
                        WebkitTextFillColor: 'transparent',
                        caretColor: activeTheme.caret,
                        whiteSpace: prefs.wordWrap ? 'pre-wrap' : 'pre',
                        wordBreak: prefs.wordWrap ? 'break-word' : 'normal',
                        overflowWrap: prefs.wordWrap ? 'break-word' : 'normal',
                        fontVariantLigatures: activeFont.ligatures
                          ? 'contextual'
                          : 'none',
                      }}
                    />
                  </div>
                </div>

                {/* Subtle Real Editor Info Bar */}
                <div
                  className="px-4 py-1.5 border-t flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums shrink-0"
                  style={{
                    backgroundColor: activeTheme.chromeBg,
                    borderColor: activeTheme.chromeBorder,
                    color: activeTheme.muted,
                  }}
                >
                  <div className="flex items-center gap-2">
                    <span>SQL</span>
                    <span aria-hidden="true">·</span>
                    <span>{lineCount} baris</span>
                    <span aria-hidden="true">·</span>
                    <span>{sqlContent.length.toLocaleString('id-ID')} karakter</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeFont.label}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {isDirty ? (
                      <span style={{ color: activeTheme.tokens.number }}>
                        Belum disimpan · Tekan Ctrl+S
                      </span>
                    ) : activeScript?.updatedAt ? (
                      <span>
                        Disimpan {formatShortDate(activeScript.updatedAt)}
                        {activeScript.updatedBy ? ` oleh ${activeScript.updatedBy}` : ''}
                      </span>
                    ) : (
                      <span>Draf baru</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Action Footer Bar */}
              <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1726] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving || (!isDraftMode && !isDirty)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving
                      ? 'Menyimpan...'
                      : isDraftMode
                      ? 'Simpan Skrip Baru'
                      : 'Simpan Perubahan'}
                  </button>

                  {isDirty && (
                    <button
                      type="button"
                      onClick={handleRevertDraft}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#132235] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Batalkan
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {activeScript && !isDraftMode && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleDuplicateCurrent()}
                        disabled={saving || deleting}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#132235] hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <CopyPlus className="w-3.5 h-3.5" />
                        Duplikasi
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDelete()}
                        disabled={saving || deleting}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 dark:border-rose-800/80 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {deleting ? 'Menghapus...' : 'Hapus'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
