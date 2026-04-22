/** Human-readable text from persisted description HTML (TipTap / legacy plain). */
export function plainTextFromDescriptionHtml(html: string): string {
  if (!html) return ''
  const withoutTags = html.replace(/<[^>]+>/g, ' ')
  const decoded = withoutTags
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
  return decoded.replace(/\s+/g, ' ').trim()
}

export function isDescriptionHtmlEffectivelyEmpty(html: string): boolean {
  return plainTextFromDescriptionHtml(html).length === 0
}
