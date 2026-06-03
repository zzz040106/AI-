const assert = require('assert')

const {
  buildTripPlan,
  buildMapMarkers,
  buildRoutePolyline,
} = require('../miniprogram/utils/trip-planner')

const preferences = {
  days: 1,
  interests: ['history', 'food'],
  transport: 'walk',
  budget: 'medium',
  notes: 'I want a relaxed Nanjing route with history and good local food.',
}

const plan = buildTripPlan(preferences)

assert.strictEqual(plan.city, '南京')
assert.ok(plan.title.includes('南京'))
assert.ok(plan.stops.length >= 4, 'expected at least four route stops')
assert.ok(plan.stops.length <= 6, 'one-day plan should stay focused')
assert.strictEqual(plan.stops[0].order, 1)
assert.ok(plan.stops.some((stop) => stop.tags.includes('history')))
assert.ok(plan.stops.some((stop) => stop.tags.includes('food')))
assert.ok(plan.summary.length > 20)
assert.ok(plan.stops.slice(1).every((stop) => stop.transitAdvice), 'each later stop should include navigation advice')

const markers = buildMapMarkers(plan.stops)
assert.strictEqual(markers.length, plan.stops.length)
assert.strictEqual(markers[0].label.content, '1')
assert.ok(markers.every((marker) => marker.latitude && marker.longitude))

const polyline = buildRoutePolyline(plan.stops)
assert.strictEqual(polyline.length, 1)
assert.strictEqual(polyline[0].points.length, plan.stops.length)
assert.strictEqual(polyline[0].color, '#132f2a')

const selectedOnlyPlan = buildTripPlan({
  selectedSpotIds: ['presidential_palace'],
  interests: ['history', 'food'],
  transport: 'metro',
})

assert.deepStrictEqual(
  selectedOnlyPlan.stops.map((stop) => stop.id),
  ['presidential_palace'],
)

const relaxedPlan = buildTripPlan({
  days: 1,
  interests: ['nature'],
  transport: 'metro',
  budget: 'low',
  notes: 'Do not make it tiring.',
})

assert.ok(relaxedPlan.stops.some((stop) => stop.tags.includes('nature')))
assert.ok(relaxedPlan.tips.some((tip) => tip.includes('节奏')))

console.log('trip planner tests passed')
