var planner = require('../../utils/trip-planner')

var HISTORY_KEY = 'routeHistory'
var PANEL_MIN_HEIGHT = 190
var PANEL_ROUTE_HEIGHT = 520
var PANEL_MAX_HEIGHT = 760
var STOP_ROW_HEIGHT = 72
var USER_MARKER_ID = 9001
var DEFAULT_USER_LOCATION = {
  latitude: 32.0337,
  longitude: 118.7869,
  heading: 35
}

function copyPlan(plan) {
  var result = {}
  var keys = Object.keys(plan)
  for (var i = 0; i < keys.length; i += 1) {
    result[keys[i]] = plan[keys[i]]
  }
  return result
}

function collectStopNames(stops) {
  var names = []
  for (var i = 0; i < stops.length; i += 1) {
    names.push(stops[i].name)
  }
  return names
}

function buildUserMarker(location) {
  return {
    id: USER_MARKER_ID,
    latitude: location.latitude,
    longitude: location.longitude,
    iconPath: '/image/green_tri.png',
    width: 32,
    height: 32,
    rotate: location.heading || 0,
    anchor: {
      x: 0.5,
      y: 0.5
    }
  }
}

function mergeMarkers(routeMarkers, userMarker) {
  var markers = routeMarkers.slice()
  if (userMarker) {
    markers.push(userMarker)
  }
  return markers
}

Page({
  data: {
    center: planner.NANJING_CENTER,
    scale: 12,
    activeOrder: 1,
    activeStopId: 'stop-1',
    plan: null,
    markers: [],
    polylines: [],
    includePoints: [],
    routeMarkers: [],
    userMarker: buildUserMarker(DEFAULT_USER_LOCATION),
    userHeading: DEFAULT_USER_LOCATION.heading,
    panelHeight: PANEL_ROUTE_HEIGHT,
    locationEnabled: false,
    draggingIndex: -1,
    dragTargetIndex: -1,
    transitAdvice: '',
    transitLoading: false,
    showTransit: false,
    prevStopName: ''
  },

  onLoad: function() {
    this.handleLocationChange = this.handleLocationChange.bind(this)
    this.handleCompassChange = this.handleCompassChange.bind(this)
    this.loadCurrentPlan()
    this.requestLocationPermission()
  },

  onShow: function() {
    this.loadCurrentPlan()
  },

  loadCurrentPlan: function() {
    var history = wx.getStorageSync(HISTORY_KEY) || []
    if (history[0]) {
      // 清除旧缓存中的错误坐标，用数据库真实坐标替换
      this.applyPlan(planner.sanitizePlanCoords(history[0]))
      return
    }

    this.clearPlan()
  },

  clearPlan: function() {
    this.setData({
      plan: null,
      routeMarkers: [],
      markers: mergeMarkers([], this.data.userMarker),
      polylines: [],
      includePoints: [],
      activeOrder: 0,
      activeStopId: '',
      transitAdvice: '',
      showTransit: false,
      prevStopName: ''
    })
  },

  applyPlan: function(plan) {
    var page = this
    var stops = (plan && plan.stops) ? plan.stops : []
    var includePoints = []
    var validStops = []

    for (var i = 0; i < stops.length; i += 1) {
      if (typeof stops[i].latitude === 'number' && typeof stops[i].longitude === 'number' &&
          !isNaN(stops[i].latitude) && !isNaN(stops[i].longitude)) {
        includePoints.push({
          latitude: stops[i].latitude,
          longitude: stops[i].longitude
        })
        validStops.push(stops[i])
      }
    }

    if (!validStops.length) {
      this.clearPlan()
      return
    }

    var planCopy = copyPlan(plan)
    planCopy.stops = validStops
    planner.addNavigationAdvice(planCopy, {})

    var routeMarkers = planner.buildMapMarkers(validStops)

    this.setData({
      plan: planCopy,
      routeMarkers: routeMarkers,
      markers: mergeMarkers(routeMarkers, this.data.userMarker),
      polylines: planner.buildRoutePolyline(validStops),
      includePoints: includePoints,
      activeOrder: validStops[0].order,
      activeStopId: 'stop-' + validStops[0].order
    })

    if (validStops.length >= 2) {
      setTimeout(function() {
        planner.buildRoadFollowingPolyline(validStops).then(function(roadPolyline) {
          page.setData({ polylines: roadPolyline })
        }).catch(function(err) {
          console.log('道路路线获取失败，保留基础路线:', err)
        })
      }, 500)
    }

  },

  persistCurrentPlan: function(plan) {
    if (!plan || !plan.stops || !plan.stops.length) return
    var history = wx.getStorageSync(HISTORY_KEY) || []
    var stopIds = []
    var nextHistory = []
    for (var i = 0; i < plan.stops.length; i += 1) {
      stopIds.push(plan.stops[i].id)
    }

    var routeKey = stopIds.join('|')
    var nextItem = copyPlan(plan)
    nextItem.routeKey = routeKey
    nextItem.createdAt = Date.now()
    nextHistory.push(nextItem)

    for (var j = 0; j < history.length && nextHistory.length < 6; j += 1) {
      if (history[j].routeKey !== routeKey) {
        nextHistory.push(history[j])
      }
    }

    wx.setStorageSync(HISTORY_KEY, nextHistory)
  },

  onMarkerTap: function(event) {
    var markerId = Number(event.detail.markerId)
    this.setData({
      activeOrder: markerId,
      activeStopId: 'stop-' + markerId
    })
    this.loadTransitAdvice()
  },

  onStopTap: function(event) {
    var order = Number(event.currentTarget.dataset.order)
    this.setData({
      activeOrder: order,
      activeStopId: 'stop-' + order
    })
    this.loadTransitAdvice()
  },

  onPanelResizeStart: function(event) {
    this.panelStartY = event.touches[0].clientY
    this.panelStartHeight = this.data.panelHeight
  },

  onPanelResizeMove: function(event) {
    if (this.panelStartY === undefined) return

    var delta = this.panelStartY - event.touches[0].clientY
    var nextHeight = Math.max(
      PANEL_MIN_HEIGHT,
      Math.min(PANEL_MAX_HEIGHT, this.panelStartHeight + delta * 2)
    )

    this.setData({
      panelHeight: nextHeight
    })
  },

  onPanelResizeEnd: function() {
    this.panelStartY = undefined
  },

  onStopLongPress: function(event) {
    var index = Number(event.currentTarget.dataset.index)
    wx.vibrateShort({ type: 'light' })
    this.dragStartY = event.changedTouches[0].clientY
    this.dragStartIndex = index
    this.setData({
      draggingIndex: index,
      dragTargetIndex: index
    })
  },

  onStopTouchMove: function(event) {
    if (this.data.draggingIndex < 0 || !this.data.plan) return

    var delta = event.touches[0].clientY - this.dragStartY
    var offset = Math.round(delta / STOP_ROW_HEIGHT)
    var maxIndex = this.data.plan.stops.length - 1
    var targetIndex = Math.max(0, Math.min(maxIndex, this.dragStartIndex + offset))

    if (targetIndex !== this.data.dragTargetIndex) {
      this.setData({
        dragTargetIndex: targetIndex
      })
    }
  },

  onStopTouchEnd: function() {
    if (this.data.draggingIndex < 0 || !this.data.plan) return

    var fromIndex = this.data.draggingIndex
    var toIndex = this.data.dragTargetIndex
    var stops = planner.reorderStops(this.data.plan.stops, fromIndex, toIndex)
    var plan = copyPlan(this.data.plan)
    plan.stops = stops
    planner.addNavigationAdvice(plan, { forceNavigationAdvice: true })
    plan.summary = '路线覆盖 ' + collectStopNames(stops).join('、') + '。'

    this.setData({
      draggingIndex: -1,
      dragTargetIndex: -1
    })

    // 拖拽重排后更新marker和路线
    var page = this
    var page = this
    var routeMarkers = planner.buildMapMarkers(stops)

    this.setData({
      plan: plan,
      routeMarkers: routeMarkers,
      markers: mergeMarkers(routeMarkers, this.data.userMarker),
      polylines: planner.buildRoutePolyline(stops),
      activeOrder: stops.length > 0 ? 1 : 0,
      activeStopId: stops.length > 0 ? 'stop-1' : ''
    })

    if (stops.length >= 2) {
      setTimeout(function() {
        planner.buildRoadFollowingPolyline(stops).then(function(road) {
          page.setData({ polylines: road })
        }).catch(function(err) {
          console.log('道路路线获取失败，保留基础路线:', err)
        })
      }, 500)
    }

    this.persistCurrentPlan(plan)
  },

  requestLocationPermission: function() {
    var page = this
    if (!wx.getSetting || !wx.authorize) {
      this.enableLocation()
      return
    }

    wx.getSetting({
      success: function(setting) {
        var authSetting = setting.authSetting || {}
        if (authSetting['scope.userLocation']) {
          page.enableLocation()
          return
        }

        wx.authorize({
          scope: 'scope.userLocation',
          success: function() {
            page.enableLocation()
          },
          fail: function() {
            wx.showModal({
              title: '需要定位权限',
              content: '开启定位后，可以在地图上显示你的当前位置和朝向。',
              confirmText: '去开启',
              cancelText: '暂不',
              success: function(result) {
                if (result.confirm && wx.openSetting) {
                  wx.openSetting({
                    success: function(openResult) {
                      if (openResult.authSetting && openResult.authSetting['scope.userLocation']) {
                        page.enableLocation()
                      }
                    }
                  })
                }
              }
            })
          }
        })
      },
      fail: function() {
        page.enableLocation()
      }
    })
  },

  enableLocation: function() {
    var page = this
    wx.getLocation({
      type: 'gcj02',
      success: function(location) {
        var heading = page.data.userHeading || DEFAULT_USER_LOCATION.heading
        if (typeof location.direction === 'number') {
          heading = location.direction
        }
        var userMarker = buildUserMarker({
          latitude: location.latitude,
          longitude: location.longitude,
          heading: heading
        })
        page.setData({
          center: {
            latitude: location.latitude,
            longitude: location.longitude
          },
          userHeading: heading,
          userMarker: userMarker,
          markers: mergeMarkers(page.data.routeMarkers, userMarker),
          locationEnabled: true
        })
        page.startLocationWatch()
        page.startCompassWatch()
      },
      fail: function() {
        wx.showToast({
          title: '需要开启定位权限',
          icon: 'none'
        })
      }
    })
  },

  startLocationWatch: function() {
    var page = this
    if (!wx.startLocationUpdate || this.locationWatching) return

    wx.startLocationUpdate({
      success: function() {
        page.locationWatching = true
        wx.onLocationChange(page.handleLocationChange)
      }
    })
  },

  startCompassWatch: function() {
    if (!wx.onCompassChange || this.compassWatching) return
    this.compassWatching = true
    wx.onCompassChange(this.handleCompassChange)
  },

  handleLocationChange: function(location) {
    var heading = this.data.userHeading || DEFAULT_USER_LOCATION.heading
    if (typeof location.direction === 'number') {
      heading = location.direction
    }
    var userMarker = buildUserMarker({
      latitude: location.latitude,
      longitude: location.longitude,
      heading: heading
    })
    this.setData({
      center: {
        latitude: location.latitude,
        longitude: location.longitude
      },
      userHeading: heading,
      userMarker: userMarker,
      markers: mergeMarkers(this.data.routeMarkers, userMarker)
    })
  },

  handleCompassChange: function(event) {
    var userMarker = buildUserMarker({
      latitude: this.data.userMarker.latitude,
      longitude: this.data.userMarker.longitude,
      heading: event.direction || 0
    })
    this.setData({
      userHeading: event.direction || 0,
      userMarker: userMarker,
      markers: mergeMarkers(this.data.routeMarkers, userMarker)
    })
  },

  // ---- 导航系统 ----
  loadTransitAdvice: function() {
    var page = this
    var plan = page.data.plan
    if (!plan || !plan.stops || plan.stops.length < 2) return

    var activeOrder = page.data.activeOrder
    if (activeOrder < 2) {
      // 第一个站，没有上一站，清空建议
      page.setData({ transitAdvice: '', showTransit: true })
      return
    }

    var fromStop = null
    var toStop = null
    for (var i = 0; i < plan.stops.length; i += 1) {
      if (plan.stops[i].order === activeOrder) toStop = plan.stops[i]
      if (plan.stops[i].order === activeOrder - 1) fromStop = plan.stops[i]
    }
    if (!fromStop || !toStop) return

    if (toStop.transitAdvice) {
      page.setData({
        transitLoading: false,
        showTransit: true,
        transitAdvice: toStop.transitAdvice,
        prevStopName: fromStop.name
      })
      return
    }

    page.setData({
      transitLoading: true,
      showTransit: true,
      transitAdvice: '',
      prevStopName: fromStop.name
    })

    planner.getTransitAdvice(fromStop, toStop).then(function(advice) {
      page.setData({ transitAdvice: advice, transitLoading: false })
    }).catch(function(err) {
      console.log('交通建议失败:', err)
      page.setData({
        transitAdvice: 'AI 交通建议暂时不可用，请使用下方快捷导航。',
        transitLoading: false
      })
    })
  },

  toggleTransit: function() {
    this.setData({ showTransit: !this.data.showTransit })
    if (this.data.showTransit && !this.data.transitAdvice && !this.data.transitLoading) {
      this.loadTransitAdvice()
    }
  },

  openWalkNav: function() {
    var stop = this.getActiveStop()
    if (!stop) return
    wx.openLocation({
      latitude: stop.latitude,
      longitude: stop.longitude,
      name: stop.name,
      address: stop.area,
      scale: 16
    })
  },

  openDriveNav: function() {
    var stop = this.getActiveStop()
    if (!stop) return
    wx.openLocation({
      latitude: stop.latitude,
      longitude: stop.longitude,
      name: stop.name,
      address: stop.area,
      scale: 16
    })
  },

  getActiveStop: function() {
    var plan = this.data.plan
    if (!plan || !plan.stops) return null
    var activeOrder = this.data.activeOrder
    for (var i = 0; i < plan.stops.length; i += 1) {
      if (plan.stops[i].order === activeOrder) return plan.stops[i]
    }
    return null
  },

  onUnload: function() {
    if (wx.offLocationChange) {
      wx.offLocationChange(this.handleLocationChange)
    }
    if (wx.stopLocationUpdate) {
      wx.stopLocationUpdate()
    }
    if (wx.offCompassChange) {
      wx.offCompassChange(this.handleCompassChange)
    }
    this.locationWatching = false
    this.compassWatching = false
  }
})
