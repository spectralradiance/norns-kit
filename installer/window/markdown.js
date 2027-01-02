import { marked } from '../../node_modules/marked/lib/marked.esm.js'

const element = (tag, ...children) => {
  const made = document.createElement(tag)
  made.append(...children)
  return made
}
/** The few that Markdown's reader leaves as they're written in HTML. */
const plain = (text) =>
  text.replace(
    /&(?:amp|lt|gt|quot|#39);/g,
    (e) => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" })[e],
  )

/**
 * An answer's Markdown, as elements made one by one. Nothing in it is ever taken for HTML, no
 * picture is fetched, and `linkTo` says what a link does, or that it's only words.
 */
export function drawMarkdown(text, linkTo) {
  const draw = (tokens = []) => tokens.flatMap(one)
  const items = ({ items: all, ordered, start }) => {
    const list = element(
      ordered ? 'ol' : 'ul',
      ...all.map((i) =>
        element('li', ...(i.task ? [i.checked ? '☑ ' : '☐ '] : []), ...draw(i.tokens)),
      ),
    )
    if (ordered && start > 1) list.start = start
    return list
  }
  const one = (token) => {
    switch (token.type) {
      case 'space':
      case 'def':
      case 'checkbox':
        return []
      case 'heading':
        return element(`h${Math.min(6, token.depth + 2)}`, ...draw(token.tokens))
      case 'paragraph':
        return element('p', ...draw(token.tokens))
      case 'blockquote':
        return element('blockquote', ...draw(token.tokens))
      case 'list':
        return items(token)
      case 'hr':
      case 'br':
        return element(token.type)
      case 'strong':
      case 'em':
      case 'del':
        return element(token.type, ...draw(token.tokens))
      case 'codespan':
        return element('code', plain(token.text))
      case 'code':
        return element('pre', element('code', token.text))
      case 'table': {
        const row = (cells, tag) =>
          element('tr', ...cells.map((c) => element(tag, ...draw(c.tokens))))
        return element(
          'table',
          element('thead', row(token.header, 'th')),
          element('tbody', ...token.rows.map((r) => row(r, 'td'))),
        )
      }
      case 'link': {
        const words = draw(token.tokens)
        return linkTo(token.href, words) ?? words
      }
      case 'image':
        return plain(token.text)
      case 'text':
        return token.tokens ? draw(token.tokens) : plain(token.text)
      default:
        return token.raw ?? ''
    }
  }
  return draw(marked.lexer(text))
}
