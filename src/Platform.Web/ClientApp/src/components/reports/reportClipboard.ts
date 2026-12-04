const editorSelector = 'input, textarea, [contenteditable]:not([contenteditable="false"])'

export function cleanReportSelection(text: string) {
  return text.replace(/\r\n?/g, '\n').replace(/^(?:[\t ]*\n)+|(?:\n[\t ]*)+$/g, '')
}

export function copyReportSelection(event: ClipboardEvent, root: HTMLElement) {
  if (event.defaultPrevented || !event.clipboardData) return
  if (event.target instanceof Element && event.target.closest(editorSelector)) return

  const selection = root.ownerDocument.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return
  const range = selection.getRangeAt(0)
  if (!root.contains(range.commonAncestorContainer)) return

  const text = cleanReportSelection(selection.toString())
  if (!text) return
  event.clipboardData.setData('text/plain', text)
  event.preventDefault()
}
