const assert = require('assert')

const planTrip = require('../cloudfunctions/planTrip/index')

async function run() {
  const result = await planTrip.main({
    preferences: {
      days: 1,
      interests: ['history', 'food'],
      transport: 'metro',
      budget: 'medium',
      notes: '想玩一天，喜欢历史和美食，不想太累。',
    },
  })

  assert.strictEqual(result.city, '南京')
  assert.ok(result.title.includes('南京'))
  assert.ok(Array.isArray(result.stops))
  assert.ok(result.stops.length >= 4)
  assert.ok(result.stops.every((stop) => stop.id && stop.reason))
  assert.ok(Array.isArray(result.tips))
  assert.ok(result.tips.length >= 2)
}

run()
  .then(() => {
    console.log('planTrip cloud function tests passed')
  })
  .catch((error) => {
    console.error(error)
    process.exit(1)
  })
