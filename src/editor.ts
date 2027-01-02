export type NoteEditor = HTMLElement & { value: string }

const tools = 'check bullet number outdent indent bold mark strike italic underline | undo'

export function translateEditor(editor: NoteEditor, mode: 'note' | 'quick') {
  const lang = nt.context.language
  if (editor.lang === lang) return
  editor.lang = lang
  editor.setAttribute('aria-label', lang === 'zh' ? '正文' : 'Body')
  editor.setAttribute('placeholder', lang === 'zh' ? '写点什么… 支持 Markdown' : 'Start writing… Markdown supported')
  // Reset only the toolbar on language changes; setting value would clear selection and undo.
  editor.setAttribute('tools', mode === 'note' ? `${tools} done` : tools)
}

// nt-markdown validates descriptions by Unicode code point, not by storage size.
export function canPreviewMarkdown(text: string) {
  const limit = 20_000
  return text.length <= limit || (text.length <= 2 * limit && [...text].length <= limit)
}
