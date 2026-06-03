var MAX_HISTORY_COUNT = 6

function getRouteKey(plan) {
  var stops = plan.stops || []
  var ids = []
  for (var i = 0; i < stops.length; i += 1) {
    ids.push(stops[i].id)
  }
  return ids.join('|')
}

function createHistoryItem(plan) {
  return {
    id: String(Date.now()) + '-' + Math.random().toString(16).slice(2),
    title: plan.title,
    summary: plan.summary,
    createdAt: Date.now(),
    city: plan.city,
    center: plan.center,
    stops: plan.stops,
    tips: plan.tips || [],
    routeKey: getRouteKey(plan)
  }
}

function addRouteHistory(history, plan) {
  var current = Array.isArray(history) ? history : []
  var nextItem = createHistoryItem(plan)
  var deduped = []
  for (var i = 0; i < current.length; i += 1) {
    if (current[i].routeKey !== nextItem.routeKey) {
      deduped.push(current[i])
    }
  }

  return [nextItem].concat(deduped).slice(0, MAX_HISTORY_COUNT)
}

module.exports = {
  MAX_HISTORY_COUNT: MAX_HISTORY_COUNT,
  addRouteHistory: addRouteHistory
}
