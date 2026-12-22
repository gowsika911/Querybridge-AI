/**
 * Safe, zero-dependency React formatter for AI replies.
 * Handles Markdown tables (both multi-line and collapsed single-line), headings,
 * bullets, numbered lists, **bold**, *italic*, `code`, and 【filename p.X】 citation pills.
 */

function formatInlineTokens(text, keyPrefix = 't') {
  // Replace verbose 【file.pdf p.1】 brackets with compact page citation marker tokens,
  // and avoid awkward space before trailing period/comma.
  const normalized = String(text || '')
    .replace(/\s*【([^【】]+?)\s+p\.(\d+)】\s*([.,;:]?)/gi, (_m, file, page, punct) => {
      return ` [[CITE:${file.trim()}|p.${page}]]${punct || ''}`
    })
    .replace(/\s+([.,;:])/g, '$1')

  const parts = normalized.split(/(\[\[CITE:[^\]]+\]\]|\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g)

  return parts.map((part, i) => {
    if (!part) return null
    if (part.startsWith('[[CITE:') && part.endsWith(']]')) {
      const inner = part.slice(7, -2)
      const [file, page] = inner.split('|')
      return (
        <span key={`${keyPrefix}-${i}`} className="chat-inline-cite" title={file}>
          {page || 'src'}
        </span>
      )
    }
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

function preprocessMarkdown(rawText) {
  let text = String(rawText || '').trim()
  // Un-collapse single-line Markdown tables where rows are glued as "| |".
  text = text.replace(/\|\s*\|\s*(?=[-|:\w*])/g, '|\n|')
  // Separate a heading or text that immediately precedes a table header row.
  text = text.replace(/([^\n|])\s+(\|[^|\n]+\|)/g, '$1\n\n$2')
  // Expand single-line LLM bullets like "units: - **UNIT I** ... - **UNIT II** ..."
  text = text.replace(/:\s+-\s+/g, ':\n- ')
  text = text.replace(/(?<=\S)\s+-\s+(?=\*\*|[A-Z])/g, '\n- ')
  // Separate trailing conclusion lines starting with **Therefore / **Summary / Sources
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

export default function FormattedAnswer({ text }) {
  const expanded = preprocessMarkdown(text)
  const lines = expanded.split(/\r?\n/)

  const blocks = []
  let currentList = null
  let currentPara = []
  let currentTable = []

  const flushPara = () => {
    if (currentPara.length) {
      blocks.push({ type: 'p', text: currentPara.join(' ').trim() })
      currentPara = []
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
    const line = rawLine.trim()
    if (!line) {
      flushTable()
      flushPara()
      flushList()
      continue
    }

    if (isTableRowLine(line)) {
      flushPara()
      flushList()
      currentTable.push(line)
      continue
    }

    flushTable()

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/)
    const bulletMatch = line.match(/^[-*•]\s+(.+)$/)
    const orderedMatch = line.match(/^\d+\.\s+(.+)$/)

    if (headingMatch) {
      flushPara()
      flushList()
      blocks.push({ type: 'h', text: headingMatch[1].trim() })
    } else if (/^-{3,}$/.test(line)) {
      flushPara()
      flushList()
    } else if (bulletMatch) {
      flushPara()
      if (!currentList || currentList.type !== 'ul') {
        flushList()
        currentList = { type: 'ul', items: [] }
      }
      currentList.items.push(bulletMatch[1])
    } else if (orderedMatch) {
      flushPara()
      if (!currentList || currentList.type !== 'ol') {
        flushList()
        currentList = { type: 'ol', items: [] }
      }
      currentList.items.push(orderedMatch[1])
    } else {
      flushList()
      currentPara.push(line)
    }
  }

  flushTable()
  flushPara()
  flushList()

  if (!blocks.length) {
    return <p className="chat-msg-text">{text}</p>
  }

  return (
    <div className="chat-formatted-answer">
      {blocks.map((block, bi) => {
        if (block.type === 'h') {
          return (
            <h4 key={`b-${bi}`} className="chat-ans-heading">
              {formatInlineTokens(block.text, `h-${bi}`)}
            </h4>
          )
        }
        if (block.type === 'table') {
          return (
            <div key={`b-${bi}`} className="chat-table-wrap">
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
          )
        }
        if (block.type === 'ul') {
          return (
            <ul key={`b-${bi}`} className="chat-ans-list">
              {block.items.map((item, ii) => (
                <li key={`li-${bi}-${ii}`}>{formatInlineTokens(item, `ul-${bi}-${ii}`)}</li>
              ))}
            </ul>
          )
        }
        if (block.type === 'ol') {
          return (
            <ol key={`b-${bi}`} className="chat-ans-list ordered">
              {block.items.map((item, ii) => (
                <li key={`li-${bi}-${ii}`}>{formatInlineTokens(item, `ol-${bi}-${ii}`)}</li>
              ))}
            </ol>
          )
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
