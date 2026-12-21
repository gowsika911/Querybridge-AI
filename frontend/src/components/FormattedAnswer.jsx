/**
 * Safe, zero-dependency React formatter for AI replies.
 * Handles inline bullets, **bold**, *italic*, `code`, and 【filename p.X】 citation pills.
 */

function formatInlineTokens(text, keyPrefix = 't') {
  // Replace verbose 【file.pdf p.1】 brackets with compact page citation marker tokens.
  const normalized = String(text || '').replace(
    /【([^【】]+?)\s+p\.(\d+)】/gi,
    (_m, file, page) => `[[CITE:${file.trim()}|p.${page}]]`
  )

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

function expandInlineBullets(rawText) {
  let text = String(rawText || '').trim()
  // Expand single-line LLM bullets like "units: - **UNIT I** ... - **UNIT II** ..."
  text = text.replace(/:\s+-\s+/g, ':\n- ')
  text = text.replace(/(?<=\S)\s+-\s+(?=\*\*|[A-Z])/g, '\n- ')
  // Put trailing conclusion sentence starting with **Therefore / **In summary on its own line
  text = text.replace(/\s+(\*\*(?:Therefore|Summary|Conclusion|Note|Answer|Total)[^*]*\*\*)/gi, '\n\n$1')
  return text
}

export default function FormattedAnswer({ text }) {
  const expanded = expandInlineBullets(text)
  const lines = expanded.split(/\r?\n/)

  const blocks = []
  let currentList = null
  let currentPara = []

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

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) {
      flushPara()
      flushList()
      continue
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/)
    const orderedMatch = line.match(/^\d+\.\s+(.+)$/)

    if (bulletMatch) {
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

  flushPara()
  flushList()

  if (!blocks.length) {
    return <p className="chat-msg-text">{text}</p>
  }

  return (
    <div className="chat-formatted-answer">
      {blocks.map((block, bi) => {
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
