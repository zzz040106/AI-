const assert = require('assert')

const {
  buildTripPlan,
  searchSpots,
} = require('../miniprogram/utils/trip-planner')

const {
  addRouteHistory,
} = require('../miniprogram/utils/route-history')

const suggestions = searchSpots('总')
assert.ok(suggestions.some((spot) => spot.id === 'presidential_palace'))
assert.ok(suggestions.every((spot) => spot.matchLabel))

const aliasSuggestions = searchSpots('南博')
assert.ok(aliasSuggestions.some((spot) => spot.id === 'nanjing_museum'))

assert.ok(searchSpots('南站').some((spot) => spot.id === 'nanjing_south_railway_station'))
assert.ok(searchSpots('鼓楼').some((spot) => spot.id === 'gulou'))
assert.strictEqual(searchSpots('鼓楼')[0].id, 'gulou')
assert.ok(searchSpots('河西').some((spot) => spot.id === 'hexiyuan'))
assert.strictEqual(searchSpots('河西')[0].id, 'hexiyuan')
assert.ok(searchSpots('省中').some((spot) => spot.id === 'jiangsu_province_tcm_hospital'))
assert.ok(searchSpots('东大').some((spot) => spot.id === 'southeast_university'))
assert.ok(searchSpots('江宁').some((spot) => spot.area === '江宁'))

assert.deepStrictEqual(searchSpots(''), [])

const selectedPlan = buildTripPlan({
  selectedSpotIds: ['presidential_palace', 'confucius_temple'],
  interests: ['history'],
  transport: 'metro',
  notes: '想去总统府，再去秦淮附近。',
})

assert.strictEqual(selectedPlan.stops[0].id, 'presidential_palace')
assert.ok(selectedPlan.stops.some((stop) => stop.id === 'confucius_temple'))

const firstHistory = addRouteHistory([], selectedPlan)
assert.strictEqual(firstHistory.length, 1)
assert.strictEqual(firstHistory[0].title, selectedPlan.title)
assert.strictEqual(firstHistory[0].stops.length, selectedPlan.stops.length)

const duplicateHistory = addRouteHistory(firstHistory, selectedPlan)
assert.strictEqual(duplicateHistory.length, 1)

const manyPlans = Array.from({ length: 8 }, (_, index) => ({
  ...selectedPlan,
  title: `route-${index}`,
  stops: selectedPlan.stops.map((stop) => ({
    ...stop,
    id: `${stop.id}-${index}`,
  })),
}))

const cappedHistory = manyPlans.reduce((history, plan) => addRouteHistory(history, plan), [])
assert.strictEqual(cappedHistory.length, 6)
assert.strictEqual(cappedHistory[0].title, 'route-7')

console.log('trip search and history tests passed')
