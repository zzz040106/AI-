var planner = require('../../utils/trip-planner')
var historyUtil = require('../../utils/route-history')

var HISTORY_KEY = 'routeHistory'
var HISTORY_DELETE_OFFSET = -144
var AI_DEBOUNCE_MS = 2000
var AI_BACKGROUND_NOTICE_MS = 8000
var RECOMMENDED_PLANS = [
  {
    id: 'classic_history',
    title: '经典历史半日',
    subtitle: '总统府、南京博物院、明故宫一线',
    spotIds: ['presidential_palace', 'nanjing_museum', 'ming_palace']
  },
  {
    id: 'qinhuai_night',
    title: '秦淮夜游',
    subtitle: '老门东、夫子庙、中华门，适合傍晚出发',
    spotIds: ['laomendong', 'confucius_temple', 'zhonghuamen']
  },
  {
    id: 'hexiyuan_river',
    title: '河西江景',
    subtitle: '奥体、南京眼、绿博园，节奏轻松',
    spotIds: ['olympic_sports_center', 'nanjing_eye', 'green_expo_garden']
  }
]

function hydrateHistory(history) {
  var result = []
  var current = Array.isArray(history) ? history : []
  for (var i = 0; i < current.length; i += 1) {
    var item = {}
    var keys = Object.keys(current[i])
    for (var j = 0; j < keys.length; j += 1) {
      item[keys[j]] = current[i][keys[j]]
    }
    item.offsetX = 0
    result.push(item)
  }
  return result
}

function stripHistoryState(history) {
  var result = []
  for (var i = 0; i < history.length; i += 1) {
    var item = {}
    var keys = Object.keys(history[i])
    for (var j = 0; j < keys.length; j += 1) {
      if (keys[j] !== 'offsetX') item[keys[j]] = history[i][keys[j]]
    }
    result.push(item)
  }
  return result
}

function buildRouteHint(spot) {
  if (spot.tags.indexOf('airport') >= 0) return '建议乘地铁 S1 线或提前预约接送，预留充足时间。'
  if (spot.tags.indexOf('railway') >= 0) return '建议优先乘地铁到站点，再根据进站口步行前往。'
  if (spot.tags.indexOf('metro') >= 0) return '建议优先乘地铁到附近站点，出站后步行或短途打车。'
  if (spot.tags.indexOf('river') >= 0) return '建议到河西或江边片区后，步行串联附近江景点。'
  if (spot.tags.indexOf('district') >= 0) return '建议先到片区核心地铁站，再按具体地点微调路线。'
  return '建议优先选择地铁，距离较近时可与周边地点步行串联。'
}

function buildAdviceText(spot) {
  if (spot.tags.indexOf('hospital') >= 0) return '医疗地点更适合作为明确目的地，不建议混入休闲游览路线。'
  if (spot.tags.indexOf('transport') >= 0) return '交通枢纽适合作为起点或终点，规划时要预留进出站时间。'
  if (spot.tags.indexOf('night') >= 0) return '更适合傍晚或晚上安排，白天可以先去附近文化景点。'
  if (spot.tags.indexOf('walking') >= 0) return '步行量可能偏大，建议穿舒适鞋，并控制同日景点数量。'
  if (spot.tags.indexOf('relax') >= 0) return '适合放慢节奏，可作为路线中的休息点。'
  return spot.notice || '建议结合附近地点一起规划，减少往返。'
}

function copySuggestion(spot, selectedIds) {
  var suggestion = {}
  var keys = Object.keys(spot)
  for (var i = 0; i < keys.length; i += 1) suggestion[keys[i]] = spot[keys[i]]
  suggestion.selected = selectedIds.indexOf(spot.id) >= 0
  suggestion.routeHint = buildRouteHint(spot)
  suggestion.adviceText = buildAdviceText(spot)
  return suggestion
}

function collectSpotIds(spots) {
  var ids = []
  for (var i = 0; i < spots.length; i += 1) ids.push(spots[i].id)
  return ids
}

function findSpotById(id) {
  var result = planner.searchSpots(id)
  for (var i = 0; i < result.length; i += 1) {
    if (result[i].id === id) return result[i]
  }
  return null
}

function hydrateSpot(spot) {
  if (!spot) return null
  var result = copySuggestion(spot, [])
  result.selected = false
  return result
}

function withTimeout(promise, ms, message) {
  return new Promise(function(resolve, reject) {
    var done = false
    var timer = setTimeout(function() {
      if (done) return
      done = true
      reject(new Error(message || '请求超时'))
    }, ms)

    promise.then(function(value) {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(value)
    }).catch(function(err) {
      if (done) return
      done = true
      clearTimeout(timer)
      reject(err)
    })
  })
}

function buildPlanCacheKey(preferences) {
  return JSON.stringify({
    selectedSpotIds: preferences.selectedSpotIds || [],
    transport: preferences.transport || '',
    notes: String(preferences.notes || '').trim()
  })
}

function buildCloudTripPlan(preferences) {
  if (!wx.cloud || !wx.cloud.callFunction) {
    return Promise.reject(new Error('云开发未初始化'))
  }
  return wx.cloud.callFunction({
    name: 'planTrip',
    data: {
      preferences: preferences
    }
  }).then(function(res) {
    var result = res && res.result
    if (!result || !result.stops) {
      return Promise.reject(new Error('云函数未返回有效路线'))
    }
    if (result.aiError) {
      console.warn('planTrip cloud function fallback:', result.aiError)
    } else {
      console.log('planTrip cloud function success:', result.aiStatus || 'unknown')
    }
    return result
  })
}

Page({
  data: {
    keyword: '',
    suggestions: [],
    selectedSpots: [],
    notes: '',
    planning: false,
    history: [],
    recommendedPlans: RECOMMENDED_PLANS,
    aiThinking: false,
    aiMessage: '',
    aiPlan: null,
    hasApiKey: true
  },

  onLoad: function() {
    this.loadHistory()
  },

  onShow: function() {
    this.loadHistory()
  },

  onUnload: function() {
    if (this._aiTimer) clearTimeout(this._aiTimer)
  },

  loadHistory: function() {
    this.setData({ history: hydrateHistory(wx.getStorageSync(HISTORY_KEY) || []) })
  },

  onKeywordInput: function(event) {
    var keyword = event.detail.value
    var selectedIds = collectSpotIds(this.data.selectedSpots)
    var suggestions = []
    var spots = planner.searchSpots(keyword)
    for (var i = 0; i < spots.length; i += 1) suggestions.push(copySuggestion(spots[i], selectedIds))
    this.setData({ keyword: keyword, suggestions: suggestions })
  },

  selectSpot: function(event) {
    var id = event.currentTarget.dataset.id
    var spot = null
    var exists = false

    for (var i = 0; i < this.data.suggestions.length; i += 1) {
      if (this.data.suggestions[i].id === id) {
        spot = this.data.suggestions[i]
        break
      }
    }
    if (!spot) return

    for (var j = 0; j < this.data.selectedSpots.length; j += 1) {
      if (this.data.selectedSpots[j].id === id) exists = true
    }

    if (!exists) {
      spot.routeHint = buildRouteHint(spot)
      spot.adviceText = buildAdviceText(spot)
    }

    this.setData({
      selectedSpots: exists ? this.data.selectedSpots : this.data.selectedSpots.concat(spot),
      keyword: '',
      suggestions: [],
      aiPlan: null
    })
    this.scheduleAIPlan()
  },

  selectRecommendedPlan: function(event) {
    var id = event.currentTarget.dataset.id
    var plan = null
    var selectedSpots = this.data.selectedSpots.slice()
    var selectedIds = collectSpotIds(selectedSpots)

    for (var i = 0; i < RECOMMENDED_PLANS.length; i += 1) {
      if (RECOMMENDED_PLANS[i].id === id) plan = RECOMMENDED_PLANS[i]
    }
    if (!plan) return

    for (var j = 0; j < plan.spotIds.length; j += 1) {
      if (selectedIds.indexOf(plan.spotIds[j]) < 0) {
        var spot = hydrateSpot(findSpotById(plan.spotIds[j]))
        if (spot) {
          selectedSpots.push(spot)
          selectedIds.push(spot.id)
        }
      }
    }

    this.setData({ selectedSpots: selectedSpots, notes: this.data.notes || plan.title, aiPlan: null })
    this.scheduleAIPlan()
  },

  clearAllSpots: function() {
    this.setData({ selectedSpots: [], aiPlan: null, aiMessage: '' })
  },

  removeSpot: function(event) {
    var id = event.currentTarget.dataset.id
    var selectedSpots = []
    for (var i = 0; i < this.data.selectedSpots.length; i += 1) {
      if (this.data.selectedSpots[i].id !== id) selectedSpots.push(this.data.selectedSpots[i])
    }
    this.setData({ selectedSpots: selectedSpots, aiPlan: null })
    this.scheduleAIPlan()
  },

  onNotesInput: function(event) {
    this.setData({ notes: event.detail.value, aiPlan: null })
    this.scheduleAIPlan()
  },

  buildPreferences: function() {
    return {
      selectedSpotIds: collectSpotIds(this.data.selectedSpots),
      interests: ['history', 'food'],
      transport: 'metro',
      notes: this.data.notes
    }
  },

  scheduleAIPlan: function() {
    var page = this
    if (page._aiTimer) clearTimeout(page._aiTimer)
    if (!page.data.selectedSpots.length) return
    page._aiRequestId = Date.now()
    page._activeAIPlanKey = ''
    var preferences = page.buildPreferences()
    var localPlan = planner.buildTripPlan(preferences)
    localPlan.aiStatus = 'local_pending'

    page.setData({
      aiThinking: true,
      aiMessage: '已先生成路线，AI 正在后台优化...',
      aiPlan: localPlan
    })

    page._aiTimer = setTimeout(function() {
      page.refreshAIPlan()
    }, AI_DEBOUNCE_MS)
  },

  refreshAIPlan: function() {
    var page = this
    if (!page.data.selectedSpots.length) return
    var preferences = page.buildPreferences()
    var cacheKey = buildPlanCacheKey(preferences)
    if (page._lastAIPlanKey === cacheKey && page.data.aiPlan) {
      page.setData({
        aiThinking: false,
        aiMessage: '路线已是最新。'
      })
      return
    }
    if (page._activeAIPlanKey === cacheKey) return

    var requestId = Date.now()
    page._aiRequestId = requestId
    page._activeAIPlanKey = cacheKey
    var noticeTimer = setTimeout(function() {
      if (page._aiRequestId !== requestId) return
      page.setData({
        aiThinking: false,
        aiMessage: '路线已生成，AI 仍在后台优化。'
      })
    }, AI_BACKGROUND_NOTICE_MS)

    buildCloudTripPlan(preferences).then(function(aiPlan) {
      if (page._aiRequestId !== requestId) return
      clearTimeout(noticeTimer)
      page._activeAIPlanKey = ''
      if (aiPlan.aiStatus === 'fallback') {
        page.setData({
          aiThinking: false,
          aiMessage: '路线已生成。AI 暂未返回更优方案。',
          aiPlan: page.data.aiPlan || planner.buildTripPlan(preferences)
        })
        return
      }
      page._lastAIPlanKey = cacheKey
      page.setData({
        aiThinking: false,
        aiMessage: 'AI 已优化当前路线。',
        aiPlan: aiPlan
      })
    }).catch(function(err) {
      if (page._aiRequestId !== requestId) return
      clearTimeout(noticeTimer)
      page._activeAIPlanKey = ''
      console.log('AI后台优化失败:', err)
      page.setData({
        aiThinking: false,
        aiMessage: '路线已生成。AI 暂未返回更优方案。',
        aiPlan: page.data.aiPlan || planner.buildTripPlan(preferences)
      })
    })
  },

  savePlanAndGoMap: function(plan) {
    var storedHistory = stripHistoryState(this.data.history)
    var history = historyUtil.addRouteHistory(storedHistory, plan)
    wx.setStorageSync(HISTORY_KEY, history)
    this.setData({ planning: false, aiThinking: false, history: hydrateHistory(history) })
    wx.switchTab({ url: '/pages/trip-map/index' })
  },

  planRoute: function() {
    var page = this
    if (!page.data.selectedSpots.length) {
      wx.showToast({ title: '先选择地点', icon: 'none' })
      return
    }

    if (page.data.aiPlan && page.data.aiPlan.aiStatus === 'deepseek') {
      page.savePlanAndGoMap(page.data.aiPlan)
      return
    }

    var preferences = page.buildPreferences()
    page.setData({ planning: true, aiThinking: true, aiMessage: 'AI 正在生成最终路线...' })
    buildCloudTripPlan(preferences).then(function(aiPlan) {
      page.setData({
        aiPlan: aiPlan,
        aiMessage: aiPlan.aiStatus === 'deepseek' ? 'AI 已完成路线规划。' : '规划已完成。'
      })
      page.savePlanAndGoMap(aiPlan)
    }).catch(function(err) {
      console.log('AI最终规划失败:', err)
      var localPlan = planner.buildTripPlan(preferences)
      localPlan.aiStatus = 'local_fallback'
      page.setData({ aiMessage: '规划已完成。' })
      page.savePlanAndGoMap(localPlan)
    })
  },

  useHistory: function(event) {
    var index = Number(event.currentTarget.dataset.index)
    var history = stripHistoryState(this.data.history)
    var selected = history[index]
    if (!selected) return
    if (this.data.history[index] && this.data.history[index].offsetX < 0) {
      this.closeHistorySwipe(index)
      return
    }
    history.splice(index, 1)
    history.unshift(selected)
    wx.setStorageSync(HISTORY_KEY, history)
    this.setData({ history: hydrateHistory(history) })
    wx.switchTab({ url: '/pages/trip-map/index' })
  },

  onHistoryTouchStart: function(event) {
    this.historyTouchIndex = Number(event.currentTarget.dataset.index)
    this.historyTouchStartX = event.touches[0].clientX
  },

  onHistoryTouchMove: function(event) {
    if (this.historyTouchIndex === undefined) return
    var deltaX = event.touches[0].clientX - this.historyTouchStartX
    var offsetX = 0
    if (deltaX < -12) offsetX = Math.max(HISTORY_DELETE_OFFSET, deltaX * 2)
    this.setHistoryOffset(this.historyTouchIndex, offsetX)
  },

  onHistoryTouchEnd: function(event) {
    if (this.historyTouchIndex === undefined) return
    var deltaX = event.changedTouches[0].clientX - this.historyTouchStartX
    var offsetX = deltaX < -36 ? HISTORY_DELETE_OFFSET : 0
    this.setHistoryOffset(this.historyTouchIndex, offsetX)
    this.historyTouchIndex = undefined
    this.historyTouchStartX = undefined
  },

  setHistoryOffset: function(index, offsetX) {
    var history = this.data.history.slice()
    for (var i = 0; i < history.length; i += 1) history[i].offsetX = i === index ? offsetX : 0
    this.setData({ history: history })
  },

  closeHistorySwipe: function(index) {
    this.setHistoryOffset(index, 0)
  },

  deleteHistory: function(event) {
    var index = Number(event.currentTarget.dataset.index)
    var history = stripHistoryState(this.data.history)
    if (index < 0 || index >= history.length) return
    history.splice(index, 1)
    wx.setStorageSync(HISTORY_KEY, history)
    this.setData({ history: hydrateHistory(history) })
  }
})
