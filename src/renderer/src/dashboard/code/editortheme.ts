import { EditorView } from 'codemirror'
import { type Extension } from '@codemirror/state'
import { javascript } from '@codemirror/lang-javascript'
import { vue } from '@codemirror/lang-vue'
import { json } from '@codemirror/lang-json'
import { css } from '@codemirror/lang-css'
import { sass } from '@codemirror/lang-sass'
import { html } from '@codemirror/lang-html'
import { type Language } from './code'

export const LANGS: Record<Language, () => Extension> = {
  vue: () => vue(),
  ts: () => javascript({ typescript: true }),
  js: () => javascript(),
  json: () => json(),
  css: () => css(),
  scss: () => sass(),
  html: () => html(),
  text: () => []
}
export const surface = EditorView.theme(
  {
    '&': { height: '100%', color: '#cccccc', backgroundColor: 'var(--bg-editor)', fontSize: '13px' },
    '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.7' },
    '.cm-content': { padding: '8px 0' },
    '.cm-gutters': { backgroundColor: 'var(--bg-editor)', border: 'none', color: '#6e7681' },
    '.cm-activeLineGutter': { color: '#cccccc' },
    '.cm-cursor': { borderLeftColor: '#aeafad' },
    '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: '#264f78 !important' },
    '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'rgba(255, 255, 255, 0.03)' },
    '.cm-changedLine': { backgroundColor: 'rgba(46, 160, 67, 0.15) !important' },
    '.cm-changedText': { background: 'rgba(46, 160, 67, 0.4) !important', borderRadius: '2px' },
    '&.cm-merge-a .cm-changedLine': { backgroundColor: 'rgba(248, 81, 73, 0.15) !important' },
    '&.cm-merge-a .cm-changedText': { background: 'rgba(248, 81, 73, 0.4) !important', borderRadius: '2px' },
    '.cm-deletedChunk': { backgroundColor: 'rgba(248, 81, 73, 0.15) !important', paddingLeft: '18px', position: 'relative' },
    '.cm-deletedChunk .cm-deletedLine::before': { content: '"−"', position: 'absolute', left: '5px', color: '#ff7b72', fontWeight: '700' },
    '.cm-deletedChunk .cm-deletedText, .cm-deletedChunk del': { background: 'rgba(248, 81, 73, 0.4)', textDecoration: 'none' },
    '.cm-changeGutter': { width: '14px', paddingLeft: '0' },
    '.cm-changedLineGutter': { background: '#238636' },
    '.cm-changedLineGutter::after': { content: '"+"', display: 'block', textAlign: 'center', color: '#ffffff', fontWeight: '700' },
    '&.cm-merge-a .cm-changedLineGutter': { background: '#b62324' },
    '&.cm-merge-a .cm-changedLineGutter::after': { content: '"−"', color: '#ffffff' },
    '.cm-deletedLineGutter': { background: 'var(--danger)' },
    '.cm-tooltip.cm-tooltip-hover': { background: 'var(--bg-2)', border: '1px solid var(--line-2)', borderRadius: '8px', boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)' },
    '.cp-peek': { maxWidth: '640px', maxHeight: '360px', overflow: 'auto', padding: '6px 10px' },
    '.cp-peek-head': { display: 'block', padding: '2px 0', font: '12px var(--font-ui)', color: 'var(--accent)', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left' },
    '.cp-peek-head:hover': { textDecoration: 'underline' },
    '.cp-peek pre': { margin: '2px 0 8px', font: '12px/1.5 var(--font-mono)', color: '#d4d4d4', whiteSpace: 'pre' },
    '.cm-collapsedLines': { color: 'var(--text-3)', background: 'var(--bg-2)', padding: '4px 12px', cursor: 'pointer', fontFamily: 'var(--font-ui)', fontSize: '12px' },
    '.cm-why-gutter': { width: '22px' },
    '.cm-part-line': { boxShadow: 'inset 3px 0 0 #e8b84a', backgroundColor: 'rgba(232, 184, 74, 0.08)' },
    '.cm-searchMatch': { backgroundColor: 'rgba(232, 184, 74, 0.22)', outline: '1px solid rgba(232, 184, 74, 0.75)', borderRadius: '2px' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: '#e8b84a', outline: '1px solid #e8b84a', color: '#141414' },
    '.cm-searchMatch.cm-searchMatch-selected *': { color: '#141414 !important' },
    '.cm-selectionMatch': { backgroundColor: 'rgba(106, 169, 255, 0.18)' },
    '.cm-panels': { backgroundColor: 'var(--bg-1)', color: 'var(--text-2)' },
    '.cm-panels-top': { borderBottom: '1px solid var(--line)' },
    '.cp-search': { display: 'flex', alignItems: 'center', gap: '6px', padding: '7px 10px', fontFamily: 'var(--font-ui)', fontSize: '12.5px' },
    '.cp-search-input': {
      flex: '1 1 160px',
      minWidth: '110px',
      maxWidth: '300px',
      height: '28px',
      padding: '0 10px',
      font: '13px var(--font-mono)',
      color: 'var(--text)',
      background: 'var(--bg-3)',
      border: '1px solid var(--line-2)',
      borderRadius: '7px',
      outline: 'none'
    },
    '.cp-search-input:focus': { borderColor: '#e8b84a' },
    '.cp-replace': { paddingTop: '0' },
    '.cp-search button.cp-search-text': { padding: '0 12px', color: 'var(--text-2)', fontFamily: 'var(--font-ui)' },
    '.cp-search-count': { minWidth: '70px', fontWeight: '600', color: 'var(--text)', fontVariantNumeric: 'tabular-nums' },
    '.cp-search-count.none': { color: 'var(--danger)' },
    '.cp-search button': {
      height: '28px',
      minWidth: '28px',
      padding: '0 8px',
      font: '600 12px var(--font-ui)',
      color: 'var(--text-3)',
      background: 'var(--bg-3)',
      border: '1px solid var(--line-2)',
      borderRadius: '6px',
      cursor: 'pointer'
    },
    '.cp-search button:hover': { color: 'var(--text)', borderColor: 'var(--line-3)' },
    '.cp-search .cp-search-opt': { fontFamily: 'var(--font-mono)' },
    '.cp-search .cp-search-opt.on': { color: '#141414', background: '#e8b84a', borderColor: '#e8b84a' },
    '.cp-search .cp-search-close': { marginLeft: 'auto', background: 'none', border: 'none' }
  },
  { dark: true }
)
