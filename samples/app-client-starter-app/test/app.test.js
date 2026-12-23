import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const client = await readFile(new URL('../public/app.js', import.meta.url), 'utf8')
const text = 'First draft'
const media = 'https://example.test/one.jpg'

// Run the page's submit handler with a pending POST, without changing Node's globals.
async function submitWithEdits(edits, status = 200) {
  const response = Promise.withResolvers()
  let submit
  let body
  const elements = {
    form: { addEventListener(type, handler) { if (type === 'submit') submit = handler } },
    organization: { value: 'org' },
    channel: { value: 'channel', addEventListener() {} },
    text: { value: text },
    media: { value: media },
    submit: {},
    result: { replaceChildren() {}, append() {} },
    banner: {},
    connect: {},
    logout: { addEventListener() {} },
  }
  runInNewContext(client, {
    URLSearchParams,
    location: { search: '' },
    document: {
      getElementById: (id) => elements[id],
      createElement: () => ({}),
      createTextNode: (value) => value,
    },
    fetch(path, options) {
      if (path === '/api/session') return Response.json({ connected: false })
      assert.equal(path, '/api/posts')
      assert.equal(options.method, 'POST')
      body = JSON.parse(options.body)
      return response.promise
    },
  })

  const pending = submit({ preventDefault() {} })
  assert.equal(elements.submit.disabled, true)
  assert.deepEqual(body, { channelId: 'channel', organizationId: 'org', text, mediaUrl: media })
  for (const [id, value] of Object.entries(edits)) elements[id].value = value
  const result = status === 200 ? { post: { id: '1', status: 'draft' } } : { error: 'Failed' }
  response.resolve(Response.json(result, { status }))
  await pending
  assert.equal(elements.result.className, status === 200 ? 'result ok' : 'result bad')
  assert.equal(elements.submit.disabled, false)
  return { text: elements.text.value, media: elements.media.value }
}

test('editing the text while saving keeps the new text and the same media', async () => {
  assert.deepEqual(await submitWithEdits({ text: 'Next draft' }), { text: 'Next draft', media })
})

test('editing the media while saving keeps the same text and the new media', async () => {
  const image = 'https://example.test/two.jpg'
  assert.deepEqual(await submitWithEdits({ media: image }), { text, media: image })
})

test('changing the destination while saving keeps the draft', async () => {
  assert.deepEqual(await submitWithEdits({ channel: 'other' }), { text, media })
  assert.deepEqual(await submitWithEdits({ organization: 'other' }), { text, media })
})

test('saving an unchanged draft clears both fields', async () => {
  assert.deepEqual(await submitWithEdits({}), { text: '', media: '' })
})

test('a failed submission keeps the current draft', async () => {
  assert.deepEqual(await submitWithEdits({ text: 'Next draft', media: '' }, 400), { text: 'Next draft', media: '' })
})
