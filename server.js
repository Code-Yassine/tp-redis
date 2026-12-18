const express = require('express')
const { MongoClient } = require('mongodb')
const { createClient } = require('redis')

function createApp(products, redis, request = fetch) {
  const app = express()
  app.disable('etag')

  async function seed(req, res) {
    const response = await request('https://dummyjson.com/products?limit=0', {
      signal: AbortSignal.timeout(20000)
    })
    if (!response.ok) return res.status(502).json({ error: 'DummyJSON indisponible' })
    const { products: items } = await response.json()
    // L'index unique protège aussi contre deux imports simultanés.
    const result = await products.bulkWrite(items.map(product => ({
      updateOne: {
        filter: { id: product.id },
        update: { $setOnInsert: product },
        upsert: true
      }
    })))
    if (result.upsertedCount) await redis.incr('tp:version')
    res.json({ received: items.length, inserted: result.upsertedCount })
  }
  app.route('/seed/products').post(seed).get(seed)

  app.get('/products', async (req, res) => {
    const start = performance.now()
    const duration = () => Number((performance.now() - start).toFixed(3))
    const { limit = '10', skip = '0' } = req.query
    const valid = x => typeof x === 'string' && /^\d+$/.test(x) && Number.isSafeInteger(+x)
    if (!valid(limit) || !valid(skip) || +limit < 1) {
      return res.status(400).json({ error: 'Entiers requis, limit >= 1 et skip >= 0', duration: duration() })
    }

    // Une nouvelle version rend les anciennes pages inaccessibles après import.
    const version = await redis.get('tp:version') || '0'
    const key = 'tp:' + version + ':' + req.originalUrl
    const cached = await redis.get(key)
    let page
    if (cached !== null) {
      page = JSON.parse(cached)
    } else {
      const rows = await products.find({}, { projection: { _id: 0 } })
        .sort({ id: 1 }).skip(+skip).limit(+limit).toArray()
      page = { products: rows, skip: +skip, limit: +limit }
      await redis.set(key, JSON.stringify(page), { EX: 300 })
    }
    res.json({ ...page, cache: cached === null ? 'MISS' : 'HIT', duration: duration() })
  })

  app.use((err, req, res, next) => {
    console.error(err.message)
    res.status(500).json({ error: 'Échec de la requête' })
  })
  return app
}

async function main() {
  const mongo = new MongoClient(process.env.MONGO_URL || 'mongodb://127.0.0.1:27017')
  const redis = createClient({ url: process.env.REDIS_URL || 'redis://127.0.0.1:6379' })
  redis.on('error', err => console.error(err.message))
  await mongo.connect()
  const products = mongo.db('tp_redis').collection('products')
  await products.createIndex({ id: 1 }, { unique: true })
  await redis.connect()
  createApp(products, redis).listen(3000, '127.0.0.1', () => console.log('http://127.0.0.1:3000'))
}

module.exports = createApp
if (require.main === module) main().catch(err => {
  console.error(err.message)
  process.exit(1)
})
