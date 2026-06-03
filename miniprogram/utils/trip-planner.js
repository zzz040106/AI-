var spots = require('../data/nanjing-spots')

var NANJING_CENTER = {
  latitude: 32.0415,
  longitude: 118.7847
}

var NANJING_CENTER_GCJ = null   // 延迟计算

// ---- AI API Key 管理 ----
function getAPIKey() {
  return ''
}

var INTEREST_LABELS = {
  history: '历史',
  food: '美食',
  nature: '自然',
  culture: '文化',
  photo: '拍照',
  night: '夜游'
}

// ---- WGS84 → GCJ02 坐标转换 (微信地图使用 GCJ02) ----
var PI = Math.PI
var COORD_A = 6378245.0
var COORD_EE = 0.00669342162296594323

function _isOutOfChina(lng, lat) {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271
}

function _transformLat(lng, lat) {
  var ret = -100.0 + 2.0 * lng + 3.0 * lat + 0.2 * lat * lat + 0.1 * lng * lat + 0.2 * Math.sqrt(Math.abs(lng))
  ret += (20.0 * Math.sin(6.0 * lng * PI) + 20.0 * Math.sin(2.0 * lng * PI)) * 2.0 / 3.0
  ret += (20.0 * Math.sin(lat * PI) + 40.0 * Math.sin(lat / 3.0 * PI)) * 2.0 / 3.0
  ret += (160.0 * Math.sin(lat / 12.0 * PI) + 320.0 * Math.sin(lat * PI / 30.0)) * 2.0 / 3.0
  return ret
}

function _transformLng(lng, lat) {
  var ret = 300.0 + lng + 2.0 * lat + 0.1 * lng * lng + 0.1 * lng * lat + 0.1 * Math.sqrt(Math.abs(lng))
  ret += (20.0 * Math.sin(6.0 * lng * PI) + 20.0 * Math.sin(2.0 * lng * PI)) * 2.0 / 3.0
  ret += (20.0 * Math.sin(lng * PI) + 40.0 * Math.sin(lng / 3.0 * PI)) * 2.0 / 3.0
  ret += (150.0 * Math.sin(lng / 12.0 * PI) + 300.0 * Math.sin(lng / 30.0 * PI)) * 2.0 / 3.0
  return ret
}

function wgs84ToGcj02(lng, lat) {
  if (typeof lng !== 'number' || typeof lat !== 'number' || isNaN(lng) || isNaN(lat)) {
    return { longitude: 118.7847, latitude: 32.0415 }  // 南京市中心兜底
  }
  if (_isOutOfChina(lng, lat)) return { longitude: lng, latitude: lat }
  var dLat = _transformLat(lng - 105.0, lat - 35.0)
  var dLng = _transformLng(lng - 105.0, lat - 35.0)
  var radLat = lat / 180.0 * PI
  var magic = Math.sin(radLat)
  magic = 1 - COORD_EE * magic * magic
  var sqrtMagic = Math.sqrt(magic)
  dLat = (dLat * 180.0) / ((COORD_A * (1 - COORD_EE)) / (magic * sqrtMagic) * PI)
  dLng = (dLng * 180.0) / (COORD_A / sqrtMagic * Math.cos(radLat) * PI)
  return { latitude: lat + dLat, longitude: lng + dLng }
}

function convertSpotCoords(spot) {
  var gcj = wgs84ToGcj02(spot.longitude, spot.latitude)
  return { latitude: gcj.latitude, longitude: gcj.longitude }
}

// ---- OSRM 免费路线 API (OpenStreetMap, 无需Key) ----
var OSRM_BASE = 'https://routing.openstreetmap.de/routed-foot/route/v1/walking/'

function fetchOSRMSegment(fromSpot, toSpot) {
  if (!fromSpot || !toSpot ||
      typeof fromSpot.longitude !== 'number' || typeof fromSpot.latitude !== 'number' ||
      typeof toSpot.longitude !== 'number' || typeof toSpot.latitude !== 'number' ||
      isNaN(fromSpot.longitude) || isNaN(fromSpot.latitude) ||
      isNaN(toSpot.longitude) || isNaN(toSpot.latitude)) {
    return Promise.reject(new Error('Invalid coordinates'))
  }

  var url = OSRM_BASE +
    fromSpot.longitude.toFixed(6) + ',' + fromSpot.latitude.toFixed(6) + ';' +
    toSpot.longitude.toFixed(6) + ',' + toSpot.latitude.toFixed(6) +
    '?overview=full&geometries=geojson'

  return new Promise(function(resolve, reject) {
    wx.request({
      url: url, method: 'GET', timeout: 5000,
      success: function(res) {
        try {
          var coords = res.data.routes[0].geometry.coordinates
          var points = []
          for (var i = 0; i < coords.length; i += 1) {
            // OSRM 返回 WGS-84 → 转为 GCJ-02 给微信地图用
            var gcj = wgs84ToGcj02(coords[i][0], coords[i][1])
            points.push(gcj)
          }
          resolve(points)
        } catch (e) {
          reject(new Error('OSRM解析失败'))
        }
      },
      fail: function(err) { reject(err) }
    })
  })
}

function buildRoadFollowingPolyline(stops) {
  if (!stops || stops.length < 2) {
    return Promise.resolve(buildRoutePolyline(stops))
  }

  // 每个段独立请求，单个失败不影响其他段
  var tasks = []
  for (var i = 0; i < stops.length - 1; i += 1) {
    tasks.push(
      fetchOSRMSegment(stops[i], stops[i + 1]).catch(function() { return null })
    )
  }

  // 加全局超时竞速，8 秒内未完成则直接降级为直线
  var timeoutRace = new Promise(function(resolve) {
    setTimeout(function() { resolve(null) }, 8000)
  })

  return Promise.race([timeoutRace, Promise.all(tasks)]).then(function(segments) {
    if (!segments) return buildRoutePolyline(stops)
    var allPts = []
    for (var s = 0; s < segments.length; s += 1) {
      var pts = segments[s]
      if (!pts || pts.length < 2) {
        pts = [
          convertSpotCoords(stops[s]),
          convertSpotCoords(stops[s + 1])
        ]
      }
      if (s > 0 && allPts.length && pts.length) allPts.pop()
      for (var p = 0; p < pts.length; p += 1) allPts.push(pts[p])
    }

    // 降采样避免 setData 大数据超时，>500点时每隔N取1
    if (allPts.length > 500) {
      var step = Math.ceil(allPts.length / 500)
      var sampled = []
      for (var q = 0; q < allPts.length; q += step) sampled.push(allPts[q])
      // 确保终点不被丢掉
      if (sampled[sampled.length - 1] !== allPts[allPts.length - 1]) {
        sampled.push(allPts[allPts.length - 1])
      }
      allPts = sampled
    }

    if (allPts.length < 2) return buildRoutePolyline(stops)
    return [{
      points: allPts, color: '#132f2a', width: 6,
      dottedLine: false, arrowLine: true,
      borderColor: '#ffffff', borderWidth: 1
    }]
  }).catch(function() {
    return buildRoutePolyline(stops)
  })
}

function copySpot(spot) {
  var result = {}
  var keys = Object.keys(spot)
  for (var i = 0; i < keys.length; i += 1) {
    result[keys[i]] = spot[keys[i]]
  }
  return result
}

// 用数据库真实坐标替换 AI 返回的坐标。AI 经常忽略 prompt 中的坐标，使用训练数据中过时的错误坐标。
function sanitizePlanCoords(plan) {
  if (!plan || !plan.stops) return plan
  var idMap = {}
  for (var i = 0; i < spots.length; i += 1) {
    idMap[spots[i].id] = spots[i]
  }
  for (var j = 0; j < plan.stops.length; j += 1) {
    var stop = plan.stops[j]
    if (stop.id && idMap[stop.id]) {
      stop.latitude = idMap[stop.id].latitude
      stop.longitude = idMap[stop.id].longitude
    }
  }
  return plan
}

function hasTag(spot, tag) {
  return spot.tags.indexOf(tag) >= 0
}

function scoreSpot(spot, preferences) {
  var interests = preferences.interests || []
  var selectedSpotIds = preferences.selectedSpotIds || []
  var matchedCount = 0
  for (var i = 0; i < spot.tags.length; i += 1) {
    if (interests.indexOf(spot.tags[i]) >= 0) matchedCount += 1
  }

  var selectedBonus = selectedSpotIds.indexOf(spot.id) >= 0 ? 20 : 0
  var relaxed = preferences.notes && /relax|tiring|easy|轻松|不累|慢/.test(preferences.notes)
  var relaxedBonus = relaxed && hasTag(spot, 'relax') ? 3 : 0
  var walkingPenalty = preferences.transport === 'walk' && hasTag(spot, 'walking') ? -1 : 0

  return spot.score + matchedCount * 4 + selectedBonus + relaxedBonus + walkingPenalty
}

function distanceFromCenter(spot) {
  var lat = spot.latitude - NANJING_CENTER.latitude
  var lng = spot.longitude - NANJING_CENTER.longitude
  return Math.sqrt(lat * lat + lng * lng)
}

function pickStops(preferences) {
  var days = Number(preferences.days || 1)
  var limit = days > 1 ? 7 : 5
  var selectedSpotIds = preferences.selectedSpotIds || []
  var ranked = []
  var selectedMap = {}
  var result = []

  for (var s = 0; s < selectedSpotIds.length; s += 1) {
    selectedMap[selectedSpotIds[s]] = true
  }

  for (var i = 0; i < spots.length; i += 1) {
    ranked.push({
      spot: spots[i],
      rank: scoreSpot(spots[i], preferences)
    })
  }

  ranked.sort(function(a, b) {
    if (b.rank !== a.rank) return b.rank - a.rank
    return distanceFromCenter(a.spot) - distanceFromCenter(b.spot)
  })

  var usedMap = {}
  var hasUserSelection = selectedSpotIds.length > 0

  // Phase 1: include all user-selected spots first
  for (var j = 0; j < selectedSpotIds.length; j += 1) {
    for (var k = 0; k < ranked.length; k += 1) {
      if (ranked[k].spot.id === selectedSpotIds[j] && !usedMap[ranked[k].spot.id]) {
        result.push(ranked[k].spot)
        usedMap[ranked[k].spot.id] = true
        break
      }
    }
  }

  // Phase 2: fill remaining slots only when user has NOT manually selected spots
  if (!hasUserSelection) {
    for (var m = 0; m < ranked.length && result.length < limit; m += 1) {
      if (!usedMap[ranked[m].spot.id]) {
        result.push(ranked[m].spot)
        usedMap[ranked[m].spot.id] = true
      }
    }
  }

  result.sort(function(a, b) {
    var aSelectedIndex = selectedSpotIds.indexOf(a.id)
    var bSelectedIndex = selectedSpotIds.indexOf(b.id)
    if (aSelectedIndex >= 0 && bSelectedIndex >= 0) return aSelectedIndex - bSelectedIndex
    if (aSelectedIndex >= 0) return -1
    if (bSelectedIndex >= 0) return 1
    if (a.area === '市中心') return -1
    if (b.area === '市中心') return 1
    return a.longitude - b.longitude
  })

  return result
}

function getMatchedText(spot, text) {
  var fields = [
    {
      value: spot.name,
      priority: 3
    },
    {
      value: spot.id,
      priority: 1
    },
    {
      value: spot.area,
      priority: 1
    },
    {
      value: spot.description,
      priority: 0
    },
    {
      value: spot.notice,
      priority: 0
    },
    {
      value: spot.tags.join(' '),
      priority: 0
    }
  ].concat(spot.aliases || [])

  for (var i = 0; i < fields.length; i += 1) {
    var field = typeof fields[i] === 'string'
      ? {
        value: fields[i],
        priority: 2
      }
      : fields[i]
    if (String(field.value).toLowerCase().indexOf(text) >= 0) {
      return {
        value: field.value,
        priority: field.priority,
        startsWithKeyword: String(field.value).toLowerCase().indexOf(text) === 0
      }
    }
  }

  return null
}

function searchSpots(keyword) {
  var text = String(keyword || '').trim().toLowerCase()
  if (!text) return []

  var matched = []
  for (var i = 0; i < spots.length; i += 1) {
    var match = getMatchedText(spots[i], text)
    if (match) {
      matched.push({
        spot: spots[i],
        matchedText: match.value,
        matchPriority: match.priority,
        startsWithKeyword: match.startsWithKeyword
      })
    }
  }

  matched.sort(function(a, b) {
    if (b.matchPriority !== a.matchPriority) return b.matchPriority - a.matchPriority
    if (a.startsWithKeyword !== b.startsWithKeyword) return a.startsWithKeyword ? -1 : 1
    return b.spot.score - a.spot.score
  })

  var result = []
  for (var j = 0; j < matched.length && j < 8; j += 1) {
    var spot = copySpot(matched[j].spot)
    spot.matchLabel = matched[j].matchedText === spot.name ? spot.area : matched[j].matchedText
    result.push(spot)
  }

  return result
}

function buildStopReason(stop, preferences) {
  var interests = preferences.interests || []
  var matched = []
  for (var i = 0; i < stop.tags.length; i += 1) {
    if (interests.indexOf(stop.tags[i]) >= 0) {
      matched.push(INTEREST_LABELS[stop.tags[i]] || stop.tags[i])
    }
  }

  if (matched.length) {
    return '匹配你的' + matched.join('、') + '偏好。' + stop.description
  }
  return stop.description
}

function withStopMeta(stop, index, preferences) {
  var result = copySpot(stop)
  result.order = index + 1
  result.reason = buildStopReason(stop, preferences)
  result.arrivalTime = index === 0 ? '09:30' : String(10 + index * 2) + ':00'
  return result
}

function buildTransitAdvice(fromStop, toStop, preferences) {
  var notes = (preferences && preferences.notes) || ''
  var preferTaxi = notes.indexOf('打车') >= 0 || notes.indexOf('出租') >= 0 || notes.indexOf('网约车') >= 0 || notes.indexOf('少走') >= 0 || notes.indexOf('不想走') >= 0
  var preferWalk = notes.indexOf('步行') >= 0 || notes.indexOf('散步') >= 0 || notes.indexOf('citywalk') >= 0 || notes.indexOf('Citywalk') >= 0
  if (!fromStop) {
    return '从当前位置出发，优先使用地铁或打车到达 ' + toStop.name + '，到附近后步行进入。'
  }
  if (preferTaxi) {
    return '从 ' + fromStop.name + ' 到 ' + toStop.name + '：建议打车或网约车直达，减少步行和换乘。'
  }
  if (preferWalk) {
    return '从 ' + fromStop.name + ' 到 ' + toStop.name + '：距离合适时优先步行串联，路程较远再换乘地铁。'
  }
  return '从 ' + fromStop.name + ' 到 ' + toStop.name + '：优先乘坐南京地铁，跨片区可换乘 1/2/3 号线，到站后步行或短途打车。'
}

function addNavigationAdvice(plan, preferences) {
  if (!plan || !plan.stops) return plan
  for (var i = 0; i < plan.stops.length; i += 1) {
    if ((preferences && preferences.forceNavigationAdvice) || !plan.stops[i].transitAdvice) {
      plan.stops[i].transitAdvice = buildTransitAdvice(i > 0 ? plan.stops[i - 1] : null, plan.stops[i], preferences || {})
    }
  }
  return plan
}

function buildTripPlan(preferences) {
  var safePreferences = preferences || {}
  var selectedStops = pickStops(safePreferences)
  var interests = safePreferences.interests || []
  var selectedNames = []

  for (var i = 0; i < selectedStops.length; i += 1) {
    if ((safePreferences.selectedSpotIds || []).indexOf(selectedStops[i].id) >= 0) {
      selectedNames.push(selectedStops[i].name)
    }
  }

  var interestText = '经典'
  if (selectedNames.length) {
    interestText = selectedNames.join('、')
  } else if (interests.length) {
    var labels = []
    for (var j = 0; j < interests.length; j += 1) labels.push(INTEREST_LABELS[interests[j]] || interests[j])
    interestText = labels.join('、')
  }

  var stopsWithMeta = []
  var stopNames = []
  for (var k = 0; k < selectedStops.length; k += 1) {
    var stop = withStopMeta(selectedStops[k], k, safePreferences)
    stopsWithMeta.push(stop)
    stopNames.push(stop.name)
  }

  return addNavigationAdvice({
    city: '南京',
    title: '南京' + interestText + '路线',
    summary: '路线覆盖 ' + stopNames.join('、') + '。',
    center: NANJING_CENTER,
    stops: stopsWithMeta,
    tips: [
      '上午安排核心景点，下午和晚上保留弹性时间。',
      safePreferences.transport === 'metro'
        ? '地铁优先，跨片区时再搭配步行或打车。'
        : '步行路段较多时，建议把相邻景点放在同一半天。',
      /relax|tiring|easy/.test(safePreferences.notes || '')
        ? '已尽量控制路线节奏，保留休息和临时调整时间。'
        : '热门景点建议提前预约或错峰进入。'
    ]
  }, safePreferences)
}
function buildMapMarkers(routeStops) {
  var markers = []
  var palette = ['#3b82f6', '#2563eb', '#6366f1', '#1d4ed8', '#0891b2']

  for (var i = 0; i < routeStops.length; i += 1) {
    var stop = routeStops[i]
    var accent = palette[i % palette.length]
    var gcj = convertSpotCoords(stop)

    markers.push({
      id: stop.order,
      latitude: gcj.latitude,
      longitude: gcj.longitude,
      iconPath: '/image/transparent_marker.png',
      title: stop.name,
      width: 24,
      height: 24,
      label: {
        content: String(stop.order),
        color: '#ffffff',
        fontSize: 12,
        bgColor: accent,
        borderRadius: 16,
        padding: 7,
        textAlign: 'center',
        anchorX: 0,
        anchorY: 3
      },
      callout: {
        content: stop.name,
        color: '#1e293b',
        fontSize: 10,
        borderRadius: 6,
        bgColor: '#ffffffcc',
        padding: 6,
        display: 'ALWAYS',
        textAlign: 'center'
      }
    })
  }
  return markers
}

function buildRoutePolyline(routeStops) {
  var points = []
  for (var i = 0; i < routeStops.length; i += 1) {
    var gcj = convertSpotCoords(routeStops[i])
    points.push(gcj)
  }

  return [{
    points: points,
    color: '#132f2a',
    width: 6,
    dottedLine: false,
    arrowLine: true,
    borderColor: '#ffffff',
    borderWidth: 1
  }]
}

function withOrder(stop, index) {
  var result = copySpot(stop)
  result.order = index + 1
  return result
}

function reorderStops(routeStops, fromIndex, toIndex) {
  var stops = (routeStops || []).slice()
  if (fromIndex < 0 || toIndex < 0 || fromIndex >= stops.length || toIndex >= stops.length) {
    return stops.map(function(stop, index) {
      return withOrder(stop, index)
    })
  }

  var moved = stops.splice(fromIndex, 1)[0]
  stops.splice(toIndex, 0, moved)

  return stops.map(function(stop, index) {
    return withOrder(stop, index)
  })
}

function buildAITripPlan(preferences) {
  return Promise.resolve(buildTripPlan(preferences || {}))
}

function askAIForAdvice(preferences) {
  var plan = buildTripPlan(preferences || {})
  return Promise.resolve({
    message: '????????????',
    plan: plan
  })
}
function getTransitAdvice(fromStop, toStop) {
  if (!fromStop || !toStop) return Promise.resolve('')
  return Promise.resolve(buildTransitAdvice(fromStop, toStop, {}))
}

module.exports = {
  NANJING_CENTER: NANJING_CENTER,
  buildTripPlan: buildTripPlan,
  buildAITripPlan: buildAITripPlan,
  askAIForAdvice: askAIForAdvice,
  buildMapMarkers: buildMapMarkers,
  buildRoutePolyline: buildRoutePolyline,
  buildRoadFollowingPolyline: buildRoadFollowingPolyline,
  searchSpots: searchSpots,
  reorderStops: reorderStops,
  wgs84ToGcj02: wgs84ToGcj02,
  sanitizePlanCoords: sanitizePlanCoords,
  getAPIKey: getAPIKey,
  getTransitAdvice: getTransitAdvice,
  addNavigationAdvice: addNavigationAdvice
}
