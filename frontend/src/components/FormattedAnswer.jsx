import { useState } from 'react'
import { Check, Copy, Download, Table2 } from 'lucide-react'

/**
 * ChatGPT-grade zero-dependency React Markdown renderer for AI replies.
 * Handles fenced code blocks (with Copy button), blockquotes, horizontal dividers,
 * Markdown tables (multi-line or collapsed single-line), headings, nested bullet/numbered lists,
 * **bold**, *italic*, `code`, and cleanly strips noisy inline citation tags.
 */

function formatInlineTokens(text, keyPrefix = 't') {
  const normalized = String(text || '')
    .replace(/\s*【[^【】]+?】\s*([.,;:]?)/gi, '$1')
    .replace(/\s*\[[^[\]]+?\.[a-z0-9]{2,5}\s+p\.\d+\]\s*([.,;:]?)/gi, '$1')
    .replace(/\s+([.,;:])/g, '$1')

  const parts = normalized.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g)

  return parts.map((part, i) => {
    if (!part) return null
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={`${keyPrefix}-${i}`}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={`${keyPrefix}-${i}`} className="chat-inline-code">
          {part.slice(1, -1)}
        </code>
      )
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={`${keyPrefix}-${i}`}>{part.slice(1, -1)}</em>
    }
    return part
  })
}

function preprocessMarkdownSegment(rawText) {
  let text = String(rawText || '').trim()
  text = text.replace(/\|\s*\|\s*(?=[-|:\w*])/g, '|\n|')
  text = text.replace(/([^\n|])\s+(\|[^|\n]+\|)/g, '$1\n\n$2')
  text = text.replace(/:\s+-\s+/g, ':\n- ')
  text = text.replace(/(?<=\S)\s+-\s+(?=\*\*|[A-Z])/g, '\n- ')
  text = text.replace(
    /\s+(\*\*(?:Therefore|Summary|Conclusion|Note|Answer|Total|Sources)[^*]*\*\*)/gi,
    '\n\n$1'
  )
  return text
}

function isTableRowLine(line) {
  return line.startsWith('|') && line.endsWith('|') && line.split('|').length >= 4
}

function isSeparatorLine(line) {
  const cells = line
    .slice(1, -1)
    .split('|')
    .map((c) => c.trim())
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c))
}

function parseTableCells(line) {
  return line
    .slice(1, -1)
    .split('|')
    .map((c) => c.trim())
}

function renderListItems(items, ordered, keyPrefix) {
  const out = []
  let i = 0
  while (i < items.length) {
    const cur = items[i]
    const subItems = []
    let j = i + 1
    while (j < items.length && items[j].indent > cur.indent) {
      subItems.push(items[j])
      j += 1
    }
    out.push(
      <li key={`${keyPrefix}-${i}`}>
        {formatInlineTokens(cur.text, `${keyPrefix}-${i}`)}
        {subItems.length > 0 && (
          <ul className="chat-ans-sublist">
            {subItems.map((sub, si) => (
              <li key={`${keyPrefix}-${i}-sub-${si}`}>
                {formatInlineTokens(sub.text, `${keyPrefix}-${i}-sub-${si}`)}
              </li>
            ))}
          </ul>
        )}
      </li>
    )
    i = j
  }
  return ordered ? (
    <ol key={keyPrefix} className="chat-ans-list ordered">
      {out}
    </ol>
  ) : (
    <ul key={keyPrefix} className="chat-ans-list">
      {out}
    </ul>
  )
}

function parseMarkdownBlocks(rawText) {
  const allLines = String(rawText || '').split(/\r?\n/)
  const segments = []
  let textBuf = []
  let codeLang = ''
  let codeBuf = null

  for (const ln of allLines) {
    const fence = ln.trim().match(/^```([A-Za-z0-9_+-]*)\s*$/)
    if (fence) {
      if (codeBuf === null) {
        if (textBuf.length) {
          segments.push({ kind: 'md', content: textBuf.join('\n') })
          textBuf = []
        }
        codeLang = fence[1] || 'code'
        codeBuf = []
      } else {
        segments.push({ kind: 'code', lang: codeLang, code: codeBuf.join('\n') })
        codeBuf = null
        codeLang = ''
      }
      continue
    }
    if (codeBuf !== null) {
      codeBuf.push(ln)
    } else {
      textBuf.push(ln)
    }
  }
  if (codeBuf !== null) {
    segments.push({ kind: 'code', lang: codeLang, code: codeBuf.join('\n') })
  } else if (textBuf.length) {
    segments.push({ kind: 'md', content: textBuf.join('\n') })
  }

  const blocks = []
  for (const seg of segments) {
    if (seg.kind === 'code') {
      blocks.push({ type: 'code', lang: seg.lang, code: seg.code })
      continue
    }
    const expanded = preprocessMarkdownSegment(seg.content)
    const lines = expanded.split(/\r?\n/)

    let currentList = null
    let currentPara = []
    let currentTable = []
    let currentQuote = []

    const flushPara = () => {
      if (currentPara.length) {
        blocks.push({ type: 'p', text: currentPara.join(' ').trim() })
        currentPara = []
      }
    }

    const flushQuote = () => {
      if (currentQuote.length) {
        blocks.push({ type: 'quote', text: currentQuote.join(' ').trim() })
        currentQuote = []
      }
    }

    const flushList = () => {
      if (currentList && currentList.items.length) {
        blocks.push(currentList)
        currentList = null
      }
    }

    const flushTable = () => {
      if (!currentTable.length) return
      const nonSep = currentTable.filter((l) => !isSeparatorLine(l))
      if (nonSep.length >= 2) {
        const headers = parseTableCells(nonSep[0])
        const rows = nonSep.slice(1).map((l) => parseTableCells(l))
        blocks.push({ type: 'table', headers, rows })
      } else {
        for (const l of currentTable) {
          currentPara.push(l)
        }
      }
      currentTable = []
    }

    for (const rawLine of lines) {
      const indentMatch = rawLine.match(/^(\s*)/)
      const indent = indentMatch ? indentMatch[1].replace(/\t/g, '  ').length : 0
      const line = rawLine.trim()
      if (!line) {
        flushTable()
        flushPara()
        flushQuote()
        flushList()
        continue
      }

      if (isTableRowLine(line)) {
        flushPara()
        flushQuote()
        flushList()
        currentTable.push(line)
        continue
      }

      flushTable()

      const headingMatch = line.match(/^#{1,4}\s+(.+)$/)
      const quoteMatch = line.match(/^>\s?(.*)$/)
      const bulletMatch = line.match(/^[-*•]\s+(.+)$/)
      const orderedMatch = line.match(/^\d+\.\s+(.+)$/)

      if (headingMatch) {
        flushPara()
        flushQuote()
        flushList()
        blocks.push({ type: 'h', text: headingMatch[1].trim() })
      } else if (/^(?:-{3,}|\*{3,})$/.test(line)) {
        flushPara()
        flushQuote()
        flushList()
        blocks.push({ type: 'hr' })
      } else if (quoteMatch) {
        flushPara()
        flushList()
        currentQuote.push(quoteMatch[1].trim())
      } else if (bulletMatch) {
        flushPara()
        flushQuote()
        if (!currentList || (indent === 0 && currentList.type !== 'ul')) {
          flushList()
          currentList = { type: 'ul', items: [] }
        }
        currentList.items.push({ indent, text: bulletMatch[1] })
      } else if (orderedMatch) {
        flushPara()
        flushQuote()
        if (!currentList || (indent === 0 && currentList.type !== 'ol')) {
          flushList()
          currentList = { type: 'ol', items: [] }
        }
        currentList.items.push({ indent, text: orderedMatch[1] })
      } else {
        flushQuote()
        flushList()
        currentPara.push(line)
      }
    }

    flushTable()
    flushPara()
    flushQuote()
    flushList()
  }

  return blocks
}

const CODE_EXT_MAP = {
  sql: 'sql',
  json: 'json',
  python: 'py',
  py: 'py',
  javascript: 'js',
  js: 'js',
  typescript: 'ts',
  ts: 'ts',
  csv: 'csv',
  html: 'html',
  css: 'css',
  bash: 'sh',
  sh: 'sh',
}

function triggerTextDownload(filename, content, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function tableToCsv(headers, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const head = headers.map(esc).join(',')
  const body = rows.map((r) => headers.map((_, ci) => esc(r[ci] ?? '')).join(','))
  return [head, ...body].join('\n')
}

function tableToTsv(headers, rows) {
  const clean = (v) => String(v ?? '').replace(/\t|\r?\n/g, ' ').trim()
  return [headers.map(clean).join('\t'), ...rows.map((r) => headers.map((_, ci) => clean(r[ci] ?? '')).join('\t'))].join('\n')
}

export default function FormattedAnswer({ text }) {
  const [copiedKey, setCopiedKey] = useState('')
  const blocks = parseMarkdownBlocks(text)

  async function handleCopyBlock(key, content) {
    if (!content) return
    try {
      await navigator.clipboard.writeText(content)
      setCopiedKey(key)
      window.setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? '' : cur))
      }, 1500)
    } catch {
      // Clipboard unavailable
    }
  }

  if (!blocks.length) {
    return <p className="chat-msg-text">{text}</p>
  }

  return (
    <div className="chat-formatted-answer">
      {blocks.map((block, bi) => {
        if (block.type === 'code') {
          const codeKey = `code-${bi}`
          const isCopied = copiedKey === codeKey
          const langClean = (block.lang || 'code').toLowerCase()
          const ext = CODE_EXT_MAP[langClean] || 'txt'
          return (
            <div key={`b-${bi}`} className="chat-code-card">
              <div className="chat-code-head">
                <span className="chat-code-lang">{block.lang || 'code'}</span>
                <div className="chat-card-tools">
                  <button
                    type="button"
                    className={`chat-code-copy ${isCopied ? 'copied' : ''}`}
                    aria-label={`Copy ${block.lang || 'code'} block`}
                    onClick={() => handleCopyBlock(codeKey, block.code)}
                  >
                    {isCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    <span>{isCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    className="chat-code-copy"
                    aria-label={`Download ${block.lang || 'code'} file`}
                    title={`Download .${ext}`}
                    onClick={() => triggerTextDownload(`querybridge_snippet_${bi + 1}.${ext}`, block.code)}
                  >
                    <Download size={12} aria-hidden="true" />
                    <span>.{ext}</span>
                  </button>
                  <span className="sr-only" role="status">
                    {isCopied ? 'Copied' : ''}
                  </span>
                </div>
              </div>
              <pre className="chat-code-pre">
                <code>{block.code}</code>
              </pre>
            </div>
          )
        }
        if (block.type === 'h') {
          return (
            <h4 key={`b-${bi}`} className="chat-ans-heading">
              {formatInlineTokens(block.text, `h-${bi}`)}
            </h4>
          )
        }
        if (block.type === 'hr') {
          return <hr key={`b-${bi}`} className="chat-ans-divider" />
        }
        if (block.type === 'quote') {
          return (
            <blockquote key={`b-${bi}`} className="chat-ans-quote">
              {formatInlineTokens(block.text, `q-${bi}`)}
            </blockquote>
          )
        }
        if (block.type === 'table') {
          const tblKey = `tbl-${bi}`
          const isCopied = copiedKey === tblKey
          return (
            <div key={`b-${bi}`} className="chat-table-card">
              <div className="chat-table-head">
                <span className="chat-table-meta">
                  <Table2 size={13} aria-hidden="true" />
                  <span>
                    Table · {block.rows.length} {block.rows.length === 1 ? 'row' : 'rows'}
                  </span>
                </span>
                <div className="chat-card-tools">
                  <button
                    type="button"
                    className={`chat-code-copy ${isCopied ? 'copied' : ''}`}
                    aria-label="Copy table for Excel or Sheets"
                    title="Copy table (TSV for Excel / Sheets)"
                    onClick={() => handleCopyBlock(tblKey, tableToTsv(block.headers, block.rows))}
                  >
                    {isCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    <span>{isCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    className="chat-code-copy"
                    aria-label="Download table as CSV"
                    title="Download CSV"
                    onClick={() =>
                      triggerTextDownload(
                        `querybridge_table_${bi + 1}.csv`,
                        tableToCsv(block.headers, block.rows),
                        'text/csv;charset=utf-8'
                      )
                    }
                  >
                    <Download size={12} aria-hidden="true" />
                    <span>CSV</span>
                  </button>
                  <span className="sr-only" role="status">
                    {isCopied ? 'Copied' : ''}
                  </span>
                </div>
              </div>
              <div className="chat-table-wrap">
                <table className="chat-mini-table">
                  <thead>
                    <tr>
                      {block.headers.map((h, hi) => (
                        <th key={`th-${bi}-${hi}`}>{formatInlineTokens(h, `th-${bi}-${hi}`)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, ri) => (
                      <tr key={`tr-${bi}-${ri}`}>
                        {block.headers.map((_h, ci) => (
                          <td key={`td-${bi}-${ri}-${ci}`}>
                            {formatInlineTokens(row[ci] || '', `td-${bi}-${ri}-${ci}`)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        }
        if (block.type === 'ul') {
          return renderListItems(block.items, false, `b-${bi}`)
        }
        if (block.type === 'ol') {
          return renderListItems(block.items, true, `b-${bi}`)
        }
        return (
          <p key={`b-${bi}`} className="chat-msg-text">
            {formatInlineTokens(block.text, `p-${bi}`)}
          </p>
        )
      })}
    </div>
  )
}
