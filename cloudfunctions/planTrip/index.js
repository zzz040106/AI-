const https = require('https')

const spots = require('./spots')

const CENTER = {
  latitude: 32.0415,
  longitude: 118.7847
}

const AI_ATTEMPTS = 1
const AI_TIMEOUT_MS = 6500
const RETRY_DELAYS = []

function sleep(ms) {
  return new Promise(function(resolve) {
    setTimeout(resolve, ms)
  })
}

function collectSpotData(ids) {
  if (!ids || !ids.length) return spots.slice(0, 12)
  var selected = spots.filter(function(spot) {
    return ids.indexOf(spot.id) >= 0
  })
  return selected.length ? selected.slice(0, 8) : spots.slice(0, 12)
}

function copySpot(spot) {
  var result = {}
  Object.keys(spot || {}).forEach(function(key) {
    result[key] = spot[key]
  })
  return result
}

function findSpot(input) {
  if (!input) return null
  var id = input.id || ''
  var name = input.name || ''
  for (var i = 0; i < spots.length; i += 1) {
    if (spots[i].id === id || spots[i].name === name) return spots[i]
  }
  return null
}

function buildTransitAdvice(fromStop, toStop, preferences) {
  var notes = String((preferences && preferences.notes) || '').toLowerCase()
  var preferTaxi = notes.indexOf('打车') >= 0 || notes.indexOf('出租') >= 0 || notes.indexOf('网约车') >= 0 || notes.indexOf('少走') >= 0
  var preferWalk = notes.indexOf('步行') >= 0 || notes.indexOf('citywalk') >= 0 || notes.indexOf('散步') >= 0

  if (!toStop) return ''
  if (!fromStop) {
    return '从当前位置出发，优先乘坐地铁或打车到达 ' + toStop.name + ' 附近，最后步行进入。'
  }
  if (preferTaxi) {
    return '从 ' + fromStop.name + ' 到 ' + toStop.name + ' 建议打车或网约车直达，减少步行和换乘。'
  }
  if (preferWalk) {
    return '从 ' + fromStop.name + ' 到 ' + toStop.name + ' 距离合适时优先步行串联，较远路段换乘地铁。'
  }
  return '从 ' + fromStop.name + ' 到 ' + toStop.name + ' 优先乘坐南京地铁，跨片区可结合 1/2/3 号线，到站后步行或短途打车。'
}

function normalizeStop(input, index, previousStop, preferences) {
  var matched = findSpot(input) || input || {}
  var stop = copySpot(matched)
  stop.id = stop.id || input.id || ('custom_' + index)
  stop.name = stop.name || input.name || ('地点' + (index + 1))
  stop.latitude = Number(stop.latitude || input.latitude || CENTER.latitude)
  stop.longitude = Number(stop.longitude || input.longitude || CENTER.longitude)
  stop.area = stop.area || input.area || ''
  stop.durationMinutes = Number(stop.durationMinutes || input.durationMinutes || 60)
  stop.effort = stop.effort || input.effort || 'medium'
  stop.order = index + 1
  stop.reason = input.reason || stop.reason || stop.description || '适合加入当前路线。'
  stop.arrivalTime = input.arrivalTime || stop.arrivalTime || (index === 0 ? '09:30' : String(10 + index * 2) + ':00')
  stop.transitAdvice = input.transitAdvice || buildTransitAdvice(previousStop, stop, preferences)
  return stop
}

function normalizePlan(plan, preferences) {
  var pool = collectSpotData(preferences.selectedSpotIds || [])
  var rawStops = Array.isArray(plan && plan.stops) && plan.stops.length ? plan.stops : pool
  var stopsOut = []
  for (var i = 0; i < rawStops.length; i += 1) {
    stopsOut.push(normalizeStop(rawStops[i], i, stopsOut[i - 1], preferences))
  }
  if (!stopsOut.length) {
    for (var j = 0; j < Math.min(pool.length, 5); j += 1) {
      stopsOut.push(normalizeStop(pool[j], j, stopsOut[j - 1], preferences))
    }
  }

  var names = stopsOut.map(function(stop) { return stop.name })
  return {
    city: (plan && plan.city) || '南京',
    title: (plan && plan.title) || (names.length ? '南京' + names.join('、') + '路线' : '南京旅行路线'),
    summary: (plan && plan.summary) || (names.length ? '根据偏好规划 ' + names.join('、') + ' 的游览顺序。' : '根据南京地点库生成路线。'),
    center: (plan && plan.center) || CENTER,
    stops: stopsOut,
    tips: Array.isArray(plan && plan.tips) && plan.tips.length ? plan.tips : [
      '热门地点建议提前预约或错峰进入。',
      '跨片区优先地铁，最后一公里步行或打车。',
      '保留半小时弹性时间，方便休息和调整。'
    ]
  }
}

function buildLocalPlan(preferences) {
  return normalizePlan({ stops: collectSpotData(preferences.selectedSpotIds || []) }, preferences || {})
}

function buildPrompt(preferences) {
  var pool = collectSpotData(preferences.selectedSpotIds || [])
  var lines = pool.map(function(spot) {
    return [
      spot.id,
      spot.name,
      spot.area,
      spot.area,
      (spot.durationMinutes || 60) + 'min'
    ].join('|')
  })

  return {
    system: [
      '你是南京旅行路线规划助手。',
      '只返回一个 JSON 对象，不要 markdown，不要解释。',
      '必须优先使用用户已选择的地点，并根据偏好调整顺序、理由、交通建议。'
    ].join('\n'),
    user: [
      '偏好: ' + (preferences.notes || '无'),
      '交通偏好: ' + (preferences.transport || 'metro'),
      '兴趣: ' + ((preferences.interests || []).join(',') || 'history,food'),
      '地点字段: id|name|area|tags|duration|effort',
      lines.join('\n'),
      '返回 JSON schema:',
      '{"city":"南京","title":"路线标题","summary":"一句话总结","center":{"latitude":32.0415,"longitude":118.7847},"stops":[{"id":"地点id","name":"地点名","order":1,"reason":"为什么适合","arrivalTime":"09:30","transitAdvice":"到达方式，包含地铁/步行/打车建议"}],"tips":["建议1","建议2","建议3"]}'
    ].join('\n')
  }
}

function parseAIContent(content) {
  var clean = String(content || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()

  try {
    return JSON.parse(clean)
  } catch (firstErr) {
    var start = clean.indexOf('{')
    var end = clean.lastIndexOf('}')
    if (start >= 0 && end > start) {
      return JSON.parse(clean.slice(start, end + 1))
    }
    throw firstErr
  }
}

function callAIOnce(prompt, timeoutMs) {
  var apiKey = process.env.DEEPSEEK_API_KEY || ''
  if (!apiKey) return Promise.reject(new Error('DeepSeek API Key 未配置'))

  var body = JSON.stringify({
    model: 'deepseek-chat',
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user }
    ],
    temperature: 0.2,
    max_tokens: 700,
    response_format: { type: 'json_object' }
  })

  return new Promise(function(resolve, reject) {
    var req = https.request({
      hostname: 'api.deepseek.com',
      path: '/v1/chat/completions',
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + apiKey,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      },
      timeout: timeoutMs
    }, function(res) {
      var data = ''
      res.on('data', function(chunk) { data += chunk })
      res.on('end', function() {
        if (res.statusCode !== 200) {
          reject(new Error('DeepSeek HTTP ' + res.statusCode + ': ' + data.slice(0, 240)))
          return
        }
        try {
          var parsed = JSON.parse(data)
          var content = parsed && parsed.choices && parsed.choices[0] && parsed.choices[0].message && parsed.choices[0].message.content
          resolve(parseAIContent(content))
        } catch (err) {
          reject(new Error('DeepSeek JSON 解析失败: ' + err.message))
        }
      })
    })

    req.on('timeout', function() {
      req.destroy()
      reject(new Error('DeepSeek 请求超时'))
    })
    req.on('error', function(err) {
      reject(new Error('DeepSeek 网络错误: ' + err.message))
    })
    req.write(body)
    req.end()
  })
}

async function callAIWithRetry(prompt) {
  var lastError = null
  for (var i = 0; i < AI_ATTEMPTS; i += 1) {
    try {
      return {
        plan: await callAIOnce(prompt, AI_TIMEOUT_MS),
        attempts: i + 1
      }
    } catch (err) {
      lastError = err
      if (i < RETRY_DELAYS.length) await sleep(RETRY_DELAYS[i])
    }
  }
  throw lastError || new Error('DeepSeek 调用失败')
}

exports.main = async function(event) {
  var preferences = (event && event.preferences) || {}
  try {
    var prompt = buildPrompt(preferences)
    var result = await callAIWithRetry(prompt)
    var plan = normalizePlan(result.plan, preferences)
    plan.aiStatus = 'deepseek'
    plan.aiAttempts = result.attempts
    return plan
  } catch (err) {
    var fallback = buildLocalPlan(preferences)
    fallback.aiStatus = 'fallback'
    fallback.aiError = err.message
    return fallback
  }
}
