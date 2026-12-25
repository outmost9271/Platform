import { useRef, useState } from 'react'
import { useBilingualText } from '@Shared/hooks/useBilingualText'
import type { QuoteImport } from '../model/quoteWorkbook'

/** Both import and layout recovery use the same local-only, validated workbook reader. */
export function useContractFile() {
  const text = useBilingualText()
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<QuoteImport>()
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const selection = useRef(0)

  async function select(next: File | null) {
    const current = ++selection.current
    setFile(next)
    setPreview(undefined)
    setReading(false)
    setError('')
    if (!next) return
    if (!next.name.toLowerCase().endsWith('.xlsx') || next.size > 1024 * 1024) {
      setError(text('请选择不超过 1 MB 的 .xlsx 文件。', 'Choose an .xlsx file up to 1 MB.'))
      return
    }
    setReading(true)
    try {
      const [{ parseQuoteWorkbook }, buffer] = await Promise.all([import('../model/quoteWorkbook'), next.arrayBuffer()])
      if (current !== selection.current) return
      try {
        setPreview(parseQuoteWorkbook(new Uint8Array(buffer), text))
      } catch (reason) {
        if (!(reason instanceof Error)) throw reason
        setError(reason.message)
      }
    } catch {
      if (current === selection.current) setError(text('读取失败，请重新选择文件。', 'Could not read the file. Choose it again.'))
    } finally {
      if (current === selection.current) setReading(false)
    }
  }

  return { file, preview, reading, error, select, cancel: () => { selection.current++ } }
}
