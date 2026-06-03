const assert = require('assert')

const {
  buildTripPlan,
  buildRoutePolyline,
  reorderStops,
  wgs84ToGcj02,
} = require('../miniprogram/utils/trip-planner')

const plan = buildTripPlan({
  selectedSpotIds: ['presidential_palace', 'confucius_temple', 'nanjing_museum'],
  interests: ['history'],
  transport: 'metro',
})

const originalFirstStop = plan.stops[0]
const reorderedStops = reorderStops(plan.stops, 0, 2)

assert.strictEqual(reorderedStops[2].id, originalFirstStop.id)
assert.deepStrictEqual(reorderedStops.map((stop) => stop.order), [1, 2, 3])

const polyline = buildRoutePolyline(reorderedStops)
const convertedFirstStop = wgs84ToGcj02(originalFirstStop.longitude, originalFirstStop.latitude)
assert.strictEqual(polyline[0].points[2].latitude, convertedFirstStop.latitude)
assert.strictEqual(polyline[0].points[2].longitude, convertedFirstStop.longitude)

console.log('trip map reorder tests passed')
