import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import { EditorState, StateEffect, StateField, Transaction } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, lineNumbers } from '@codemirror/view'
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import type { DecorationSet } from '@codemirror/view'
import { basicSetup } from 'codemirror'
import { cpp } from '@codemirror/lang-cpp'
import { java } from '@codemirror/lang-java'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import { AlertCircle, ChevronRight, Code2, FileCode2, Paperclip, RotateCcw, Save, X } from 'lucide-react'
import { basename } from './types'
import type { Document, Excerpt, Reference } from './types'

export type Jump = { ref: Reference; count: number }
export type RunMark = { path: string; line: number; kind: 'current' | 'site' | 'value' | 'edit'; text?: string; image?: string }

/** A recorded value shown at the end of the line that produced it. */
class ValueNote extends WidgetType {
  constructor(readonly text: string, readonly image?: string) { super() }
  eq(other: ValueNote) { return other.text === this.text && other.image === this.image }
  toDOM() {
    const note = document.createElement('span')
    note.className = 'cm-run-value'
    note.textContent = this.text
    if (this.image) {
      const image = document.createElement('img')
      image.src = this.image
      image.alt = ''
      note.append(image)
    }
    return note
  }
}

const setRunMarks = StateEffect.define<RunMark[]>()
const runMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    marks = marks.map(transaction.changes)
    for (const effect of transaction.effects) {
      if (!effect.is(setRunMarks)) continue
      const lines = transaction.state.doc.lines
      marks = Decoration.set(effect.value.filter(mark => mark.line >= 1 && mark.line <= lines)
        .map(mark => {
          const line = transaction.state.doc.line(mark.line)
          return mark.kind === 'value' ? Decoration.widget({ widget: new ValueNote(mark.text || '', mark.image), side: 1 }).range(line.to)
            : Decoration.line({ class: `cm-run-${mark.kind}` }).range(line.from)
        }), true)
    }
    return marks
  },
  provide: field => EditorView.decorations.from(field),
})

const theme = EditorView.theme({
  '&': { height: '100%', color: '#282840', backgroundColor: '#fff', fontSize: '12.5px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-content': { padding: '16px 0', caretColor: '#6242c7' },
  '.cm-scroller': { fontFamily: '"JetBrains Mono", "Cascadia Code", Consolas, monospace', lineHeight: '1.8' },
  '.cm-gutters': { backgroundColor: '#fafafe', color: '#85879d', borderRight: '1px solid #eeeef5', paddingRight: '5px' },
  '.cm-gutterElement': { minWidth: '29px' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: '#f1edfc' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': { background: '#e3d9fc !important' },
  '.cm-line': { paddingLeft: '15px', paddingRight: '15px' },
  '.cm-foldGutter .cm-gutterElement': { minWidth: '10px' },
  '.cm-line.cm-run-edit': { backgroundColor: '#f3f0ff', boxShadow: 'inset 3px 0 0 #8462dd' },
  '.cm-line.cm-run-edit.cm-activeLine:not(.cm-run-current,.cm-run-site)': { backgroundColor: '#e4ddff' },
  '.cm-line.cm-run-site': { backgroundColor: '#fff6ee', boxShadow: 'inset 3px 0 0 #f1c7a2' },
  '.cm-line.cm-run-current': { backgroundColor: '#ffe7d3', boxShadow: 'inset 3px 0 0 #c2410c' },
  '.cm-run-value': { display: 'inline-block', maxWidth: '100%', marginLeft: '14px', padding: '0 7px', borderRadius: '5px', backgroundColor: '#fff1e6', color: '#8a3a0b', fontSize: '11px', lineHeight: '1.6', whiteSpace: 'normal', overflowWrap: 'anywhere' },
  '.cm-run-value img': { display: 'block', height: '44px', margin: '2px 0 4px', borderRadius: '3px' },
})

const languages = [
  { match: /\.pyi?$/i, name: 'Python', create: python },
  { match: /\.[cm]?tsx?$/i, name: 'TypeScript', create: (path: string) => javascript({ typescript: true, jsx: path.endsWith('tsx') }) },
  { match: /\.[cm]?jsx?$/i, name: 'JavaScript', create: (path: string) => javascript({ jsx: path.endsWith('jsx') }) },
  { match: /\.json$/i, name: 'JSON', create: json },
  { match: /\.mdx?$/i, name: 'Markdown', create: markdown },
  { match: /\.java$/i, name: 'Java', create: java },
  { match: /\.rs$/i, name: 'Rust', create: rust },
  { match: /\.(c|h|cpp|cc|hpp|cxx)$/i, name: 'C / C++', create: cpp },
]

/** Render the saved request snapshot, even when the editor has since changed. */
export function SourceExcerpt({ excerpt, line }: { excerpt: Excerpt; line?: number }) {
  const mount = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const language = languages.find(entry => entry.match.test(excerpt.path))
    const editor = new EditorView({
      parent: mount.current!,
      doc: excerpt.text,
      extensions: [EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.lineWrapping,
        syntaxHighlighting(defaultHighlightStyle), theme,
        lineNumbers({ formatNumber: n => String(n + excerpt.start - 1) }),
        ...(language ? [language.create(excerpt.path)] : [])],
    })
    if (line && line >= excerpt.start && line <= excerpt.end) {
      const pos = editor.state.doc.line(line - excerpt.start + 1).from
      editor.dispatch({ effects: [
        StateEffect.appendConfig.of(EditorView.decorations.of(Decoration.set([
          Decoration.line({ class: 'cm-citation' }).range(pos),
        ]))), EditorView.scrollIntoView(pos, { y: 'center' }),
      ] })
    }
    return () => editor.destroy()
  }, [excerpt, line])
  return <div ref={mount} className="source-excerpt" />
}

function CodeEditor({ doc, jump, marks, onChange, onCursor, readOnly = false }: {
  readOnly?: boolean;
  doc: Document; jump: Jump | null; marks: RunMark[]; onChange: (value: string) => void; onCursor: (line: number, col: number) => void;
}) {
  const mount = useRef<HTMLDivElement>(null)
  const view = useRef<EditorView | null>(null)
  const callbacks = useRef({ onChange, onCursor })
  callbacks.current = { onChange, onCursor }
  const initial = useRef(doc)
  useEffect(() => {
    const source = initial.current
    const language = languages.find(entry => entry.match.test(source.path))
    const editor = new EditorView({
      state: EditorState.create({ doc: source.content,
        extensions: [basicSetup, EditorView.lineWrapping, theme, runMarks, ...(language ? [language.create(source.path)] : []),
          EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly),
          EditorView.contentAttributes.of({ 'aria-label': 'Source code editor', spellcheck: 'false' }),
          EditorView.updateListener.of(update => {
            if (update.docChanged && !update.transactions.some(tr => tr.annotation(Transaction.userEvent) === 'external')) {
              callbacks.current.onChange(update.state.doc.toString())
            }
            if (update.selectionSet || update.docChanged) {
              const head = update.state.selection.main.head
              const line = update.state.doc.lineAt(head)
              callbacks.current.onCursor(line.number, head - line.from + 1)
            }
          })],
      }), parent: mount.current!,
    })
    view.current = editor
    callbacks.current.onCursor(1, 1)
    return () => { editor.destroy(); view.current = null }
  }, [])
  useEffect(() => {
    const editor = view.current
    if (editor && editor.state.doc.toString() !== doc.content) {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: doc.content },
        annotations: [Transaction.addToHistory.of(false), Transaction.userEvent.of('external')] })
    }
  }, [doc.content])
  useEffect(() => {
    const editor = view.current
    if (editor && jump?.ref.path === doc.path) {
      const line = editor.state.doc.line(Math.max(1, Math.min(jump.ref.start, editor.state.doc.lines)))
      editor.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'start', yMargin: 55 }) })
    }
  }, [doc.path, jump])
  const markKey = marks.map(mark => `${mark.kind}:${mark.line}:${mark.text || ''}:${mark.image?.length || 0}`).join('|')
  useEffect(() => {
    view.current?.dispatch({ effects: setRunMarks.of(marks) })
  }, [markKey])
  return <div className="code-editor" ref={mount} />
}

type Props = {
  readOnly?: boolean
  active: string | null; docs: Record<string, Document>; tabs: string[]; jump: Jump | null;
  saving: boolean; loading: boolean; error: string; marks: RunMark[];
  onOpen: (ref: Reference) => void; onClose: (path: string) => void; onSave: () => void;
  onChange: (path: string, value: string) => void; onAttach?: () => void; onReload?: () => void;
}

export default function SourcePanel({ active, docs, tabs, jump, saving, loading, error, marks, onOpen, onClose, onSave, onChange, onAttach, onReload, readOnly }: Props) {
  const doc = active ? docs[active] : undefined
  const [cursor, setCursor] = useState({ line: 1, col: 1 })
  const dirty = !!doc && doc.original !== doc.content
  const language = doc && (languages.find(entry => entry.match.test(doc.path))?.name || 'Plain text')
  const path = doc?.path.split('/') || []
  return <section id="workspace-source" className="panel source-panel" aria-label="Source editor">
    <div className="panel-heading">
      <span className="heading-icon"><Code2 size={18} /></span><h1>Source</h1><span className="panel-spacer" />
      {onReload && <button className="icon-button" aria-label="Reload file from disk" title="Reload file from disk" disabled={!active || saving || loading} onClick={onReload}><RotateCcw size={15} /></button>}
      {readOnly ? <span className="trial-name">읽기 전용</span> :
        <button className="button subtle save-button" disabled={!dirty || saving} onClick={onSave} title="Save (Ctrl+S / ⌘S)"><Save size={14} />{saving ? 'Saving…' : 'Save'}</button>}
    </div>
    <div className="editor-tabs" aria-label="Open files">
      {tabs.map(file => <div key={file} className={`editor-tab ${active === file ? 'active' : ''}`}>
        <button onClick={() => onOpen({ path: file, start: 0, end: 0, name: '' })} title={file} aria-current={active === file ? 'true' : undefined}><FileCode2 size={15} /><span>{basename(file)}</span>{docs[file]?.content !== docs[file]?.original && <span className="dirty-dot" title="Unsaved edits" />}</button>
        <button className="tab-close" aria-label={`Close ${basename(file)}`} onClick={() => onClose(file)}><X size={13} /></button>
      </div>)}
    </div>
    {doc && <div className="source-path">
      <div className="breadcrumbs">{path.map((part, index) => <span key={`${index}-${part}`} className="crumb">{index > 0 && <ChevronRight size={12} />}<span title={doc.path}>{part}</span></span>)}</div>
      {onAttach && <button className="icon-button" title="Attach this file to chat" aria-label="Attach this file to chat" onClick={onAttach}><Paperclip size={15} /></button>}
    </div>}
    {error && <div className="editor-alert error" role="alert"><AlertCircle size={15} />{error}</div>}
    {doc?.stale && <div className="editor-alert"><AlertCircle size={15} />분석 이후 코드가 바뀌어 표시된 줄 번호가 다를 수 있어요.</div>}
    <div className="source-body">
      {readOnly && doc?.path === 'README.md' ? <div className="reading-file"><article className="markdown"><Markdown>{doc.content}</Markdown></article></div>
        : doc ? <CodeEditor key={doc.path} doc={doc} readOnly={readOnly} jump={jump} marks={marks.filter(mark => mark.path === doc.path)} onChange={value => onChange(doc.path, value)} onCursor={(line, col) => setCursor({ line, col })} />
        : <div className="empty-source"><FileCode2 size={29} /><strong>{loading ? '파일을 여는 중…' : '소스 코드 열기'}</strong><span>지도에서 파일이나 함수를 선택하세요.</span></div>}
    </div>
    <div className="editor-status"><span>{doc ? `${dirty ? 'Unsaved changes' : 'UTF-8'} · ${language}` : 'No file open'}</span>{doc && <span>Ln {cursor.line}, Col {cursor.col}</span>}</div>
  </section>
}
