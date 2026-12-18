// 使用文字排版生成 5:4 分享封面，无需在源码包中增加图片素材。
export const SHARE_WIDTH = 500
export const SHARE_HEIGHT = 400

function fitText(ctx, text, width) {
  const chars = Array.from(String(text || ''))
  if (ctx.measureText(chars.join('')).width <= width) return chars.join('')
  while (chars.length && ctx.measureText(chars.join('') + '…').width > width) chars.pop()
  return chars.join('') + '…'
}

function drawText(ctx, text, x, y, size, color, width = 444) {
  ctx.setFontSize(size)
  ctx.setFillStyle(color)
  ctx.fillText(fitText(ctx, text, width), x, y)
}

export function drawJobShareCard(ctx, card) {
  ctx.setFillStyle('#ffffff')
  ctx.fillRect(0, 0, SHARE_WIDTH, SHARE_HEIGHT)
  ctx.setFillStyle('#2563eb')
  ctx.fillRect(0, 0, SHARE_WIDTH, 8)
  ctx.setTextBaseline('middle')
  if (card.contentFormat === 'post') {
    drawText(ctx, card.title, 28, 44, 28, '#182131')
    drawText(ctx, card.area, 28, 88, 18, '#657287')
    ctx.setFontSize(22)
    const chars = Array.from(card.intro)
    for (let row = 0; row < 6 && chars.length; row++) {
      let line = ''
      while (chars.length && ctx.measureText(line + chars[0]).width <= 444) line += chars.shift()
      drawText(ctx, line + (row === 5 && chars.length ? '…' : ''), 28, 130 + row * 34, 22, '#3f4b5d')
    }
    ctx.setFillStyle('#edf4ff'); ctx.fillRect(0, 352, SHARE_WIDTH, 48)
    drawText(ctx, card.brand, 28, 377, 18, '#2563eb', 220)
    drawText(ctx, '查看招工详情 ›', 322, 377, 20, '#2563eb', 150)
    return
  }
  drawText(ctx, card.title, 28, 44, 28, '#182131')
  drawText(ctx, card.salary, 28, 102, 44, '#ed5b0b')
  drawText(ctx, card.area, 28, 153, 22, '#3f4b5d')

  let x = 28
  ctx.setFontSize(18)
  for (const tag of card.tags) {
    const remaining = SHARE_WIDTH - 28 - x
    if (remaining < 80) break
    const text = fitText(ctx, tag, remaining - 24)
    const width = ctx.measureText(text).width + 24
    ctx.setFillStyle('#edf4ff')
    ctx.fillRect(x, 183, width, 34)
    drawText(ctx, text, x + 12, 200, 18, '#2563eb', width - 24)
    x += width + 10
  }
  drawText(ctx, card.requirements, 28, 247, 18, '#3f4b5d')
  ctx.setFillStyle('#edf0f4')
  ctx.fillRect(28, 270, 444, 1)
  ctx.setFontSize(18)
  const chars = Array.from(card.intro)
  let line = ''
  while (chars.length && ctx.measureText(line + chars[0]).width <= 444) line += chars.shift()
  drawText(ctx, line, 28, 296, 18, '#657287')
  drawText(ctx, chars.join(''), 28, 322, 18, '#657287')
  ctx.setFillStyle('#edf4ff')
  ctx.fillRect(0, 352, SHARE_WIDTH, 48)
  drawText(ctx, card.brand, 28, 377, 18, '#2563eb', 220)
  drawText(ctx, '查看招工详情 ›', 322, 377, 20, '#2563eb', 150)
}

export function renderJobShareCard(card, component) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('分享封面生成超时')), 2400)
    const finish = (error, file) => {
      clearTimeout(timer)
      if (error) reject(error)
      else resolve(file)
    }
    try {
      const ctx = uni.createCanvasContext('job-share-canvas', component)
      drawJobShareCard(ctx, card)
      ctx.draw(false, () => {
        uni.canvasToTempFilePath({
          canvasId: 'job-share-canvas', width: SHARE_WIDTH, height: SHARE_HEIGHT,
          destWidth: SHARE_WIDTH * 2, destHeight: SHARE_HEIGHT * 2,
          fileType: 'png',
          success: res => finish(null, res.tempFilePath),
          fail: error => finish(error)
        }, component)
      })
    } catch (error) { finish(error) }
  })
}
