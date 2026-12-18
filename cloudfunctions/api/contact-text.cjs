// Match on a normalized view, then redact original spans so recruitment text keeps its formatting.
// WeChat / QQ require context; an ordinary number or English word is not an account by itself.
const WECHAT = '(?:微信(?:号|号码)?|微[信訊]|[vw][信芯]|[vw]x|wechat)'
const PHONE = '(?:联系电话|联系手机|手机号码|电话号码|联系方式|手机号|电话|手机|座机|热线|tel(?:ephone)?|phone|mobile)'
const JOIN = '[ \\t]*(?:是|为)?[ \\t]*[:：=：号]*[ \\t]*'
const SEP = '[ \\t.()·-]?'

/** @param {string} text */
function normalized(text) {
  let value = ''
  const positions = []
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/.test(text[i])) continue
    value += code >= 0xff01 && code <= 0xff5e ? String.fromCharCode(code - 0xfee0) : /[\u3000\u00a0]/.test(text[i]) ? ' ' : text[i]
    positions.push(i)
  }
  return { value, positions }
}

/** @param {string} line @param {string} knownWechat */
function cleanLine(line, knownWechat) {
  const { value, positions } = normalized(line)
  /** @type {Array<[number, number]>} */
  const spans = []
  /** @param {string} pattern @param {string} [label] */
  function find(pattern, label = '') {
    const regex = new RegExp(pattern, 'gi')
    let match
    while ((match = regex.exec(value))) {
      // First capture is a boundary and must survive redaction.
      let start = match.index + (match[1] || '').length
      let end = match.index + match[0].length
      if (label) {
        const prefix = new RegExp('(?:' + label + ')' + JOIN + '$', 'i').exec(value.slice(0, start))
        if (prefix) start = prefix.index
      }
      const sameNumber = /^[ \t]*[（(]?(?:微信同号|同微信|电话同号|手机同号|同手机号)[)）]?/.exec(value.slice(end))
      if (sameNumber) end += sameNumber[0].length
      spans.push([positions[start], positions[end - 1] + 1])
    }
  }
  find('(^|[^a-z0-9])(?:\\+?86[ -]?)?1[3-9](?:' + SEP + '\\d){9}(?![a-z0-9])', PHONE + '|' + WECHAT + '|联系')
  // Area code is mandatory for an unlabelled landline; bare 7/8-digit values need a phone label.
  find('(^|[^a-z0-9])(?:\\+?86[ -]?)?\\(?0[1-9]\\d{1,2}\\)?[ -]?\\d{7,8}(?:[ -](?:转|分机)?\\d{1,6})?(?![a-z0-9])', PHONE)
  find('(^|[^a-z0-9])' + PHONE + JOIN + '[2-9]\\d{6,7}(?![a-z0-9])')
  find('(^|[^a-z0-9_-])(?:加[我]?|添加[我]?)?' + WECHAT + JOIN + '[a-z0-9][a-z0-9_-]{0,63}(?![a-z0-9_-])', PHONE)
  find('(^|[^a-z0-9])(?:QQ(?:号|号码)?|扣扣|企鹅号|加Q)' + JOIN + '[1-9]\\d{4,11}(?!\\d)')
  find('(^|[^a-z0-9._%+-])[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}(?![a-z0-9])', '电子邮箱|邮箱|邮件|e-?mail')
  // Only a confirmed, sufficiently distinctive ID can be removed without a nearby label.
  const known = normalized(String(knownWechat || '')).value
  if (/^[a-z0-9_-]{6,64}$/i.test(known) && /[a-z]/i.test(known)) {
    find('(^|[^a-z0-9_-])' + known.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![a-z0-9_-])', WECHAT + '|联系')
  }
  if (!spans.length) return line
  /** @type {Array<[number, number]>} */
  const merged = []
  for (const span of spans.sort((a, b) => a[0] - b[0])) {
    const previous = merged[merged.length - 1]
    if (previous && span[0] <= previous[1]) previous[1] = Math.max(previous[1], span[1])
    else merged.push(span)
  }
  let result = '', cursor = 0
  for (const [start, end] of merged) { result += line.slice(cursor, start) + ' '; cursor = end }
  result += line.slice(cursor)
  result = result.replace(/[（(\[【]\s*[)）\]】]/g, '').replace(/([，,；;、])[ \t]*[，,；;、]/g, '$1').replace(/[ \t]{2,}/g, ' ').trim()
    .replace(/^[，,。；;：:、|/\s]+|[，,；;：:、|/\s]+$/g, '')
  if (/^(?:[\s，,。；;：:、|/()（）-]|或|和|及|同|联系我|加我|微信同号)*$/.test(result)) return ''
  return result
}

/** @param {unknown} text @param {string} [knownWechat] */
function cleanContactText(text, knownWechat = '') {
  return String(text || '').split(/\r?\n/).map(line => cleanLine(line, knownWechat)).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

module.exports = { cleanContactText }
