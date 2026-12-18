const test = require('node:test')
const assert = require('node:assert/strict')
const createApp = require('./server')

test('Import, pagination, cache et invalidation', async t => {
  const rows = new Map()
  const cache = new Map()
  cache.get = key => Map.prototype.get.call(cache, key) ?? null
  cache.incr = key => cache.set(key, (cache.get(key) || 0) + 1)
  let reads = 0
  const collection = {
    bulkWrite(ops) {
      const before = rows.size
      for (const { updateOne: op } of ops) {
        assert.equal(op.upsert, true)
        if (!rows.has(op.filter.id)) rows.set(op.filter.id, op.update.$setOnInsert)
      }
      return { upsertedCount: rows.size - before }
    },
    find() {
      reads++
      return {
        sort() { return this },
        skip(n) { this.offset = n; return this },
        limit(n) { this.size = n; return this },
        toArray() { return [...rows.values()].slice(this.offset, this.offset + this.size) }
      }
    }
  }
  const source = () => Response.json({ products: [{ id: 1 }, { id: 2 }] })
  const server = createApp(collection, cache, source).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await require('node:events').once(server, 'listening')
  const get = path => fetch('http://127.0.0.1:' + server.address().port + path)
  const json = async path => (await get(path)).json()
  const url = '/products?limit=1&skip=1'
  assert.deepEqual((await json(url)).products, [])
  assert.equal((await json('/seed/products')).inserted, 2)
  assert.equal((await json('/seed/products')).inserted, 0)
  const page = await json(url)
  assert.equal(page.cache, 'MISS')
  assert.deepEqual(page.products, [{ id: 2 }])
  const hit = await json(url)
  assert.equal(hit.cache, 'HIT')
  assert.ok(hit.duration >= 0)
  assert.equal(reads, 2)
  assert.equal((await json('/products?limit=1&skip=0')).cache, 'MISS')
  assert.equal((await get('/products?skip=-1')).status, 400)
})
