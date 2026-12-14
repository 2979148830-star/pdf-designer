const api = require('./api')
const pending = new Map()
const queue = []
let active = 0

function pump() {
  while (active < 2 && queue.length) {
    const job = queue.shift()
    active += 1
    Promise.resolve().then(async () => {
      for (let attempt = 0; ; attempt += 1) {
        try { return await api.downloadToTemp({ path: job.path, url: api.BASE_URL + job.path, name: 'page-preview.jpg' }) }
        catch (error) {
          if (error.statusCode !== 503 || attempt >= 2) throw error
          await new Promise(resolve => setTimeout(resolve, 350 * (attempt + 1)))
        }
      }
    })
      .then(result => job.resolve(result.tempFilePath), job.reject)
      .finally(() => { active -= 1; pending.delete(job.path); pump() })
  }
}

function load(source) {
  if (!source || !/^\/files\/[^/]+\/thumbnail\/\d+$/.test(source)) return Promise.resolve(source || '')
  if (pending.has(source)) return pending.get(source)
  const promise = new Promise((resolve, reject) => queue.push({ path: source, resolve, reject }))
  pending.set(source, promise)
  pump()
  return promise
}
module.exports = { load }
