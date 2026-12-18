/**
 * Normalize FastAPI / Pydantic error responses into a readable string.
 */
export function formatApiError(err, fallback = 'Request failed.') {
  const detail = err?.response?.data?.detail
  if (Array.isArray(detail)) {
    const msgs = detail
      .map((item) => {
        if (typeof item === 'string') return item
        const field = Array.isArray(item?.loc) ? item.loc[item.loc.length - 1] : ''
        const msg = item?.msg || JSON.stringify(item)
        return field ? `${field}: ${msg}` : msg
      })
      .filter(Boolean)
    if (msgs.length) return msgs.join(', ')
  }
  if (typeof detail === 'string' && detail.trim()) {
    return detail
  }
  return err?.message || fallback
}
