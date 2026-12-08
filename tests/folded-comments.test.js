import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { gzipSync } from 'node:zlib';
import protobuf from 'protobufjs/minimal.js';
import { createServer } from 'vite';

const { Reader, Writer } = protobuf;
const oid = '115123159041737';
const pinnedId = '290000000001';
const previewId = '290000000002';
const foldedId = '290000000003';
const secondFoldedId = '290000000004';
let server;
let fetchCommentUsers;
let fetchDetail;

before(async () => {
  server = await createServer({ configFile: 'vite.config.js', server: { middlewareMode: true, watch: null, ws: false } });
  ({ fetchCommentUsers, fetchDetail } = await server.ssrLoadModule('/src/services/bilibili-service.js'));
});

after(async () => server?.close());

function message(...fields) {
  const writer = Writer.create();
  for (const [id, type, value] of fields) {
    writer.uint32(id << 3 | (type === 'uint64' ? 0 : 2))[type](value);
  }
  return writer.finish();
}

function fields(body) {
  assert.equal(new DataView(body.buffer, body.byteOffset).getUint32(1), body.length - 5);
  const reader = Reader.create(body.subarray(5));
  const values = new Map();
  while (reader.pos < reader.len) {
    const tag = reader.uint32();
    values.set(tag >>> 3, (tag & 7) === 0 ? reader.uint64().toString() : reader.bytes());
  }
  return values;
}

function grpc(payload, { status = '0', error, gzip = false } = {}) {
  const headers = { 'content-type': 'application/grpc' };
  if (status !== null) headers['grpc-status'] = status;
  if (error) headers['grpc-message'] = error;
  const data = gzip ? gzipSync(payload) : payload;
  const body = new Uint8Array(data.length + 5);
  body[0] = gzip ? 1 : 0;
  new DataView(body.buffer).setUint32(1, data.length);
  body.set(data, 5);
  return new Response(body, { headers });
}

function reply(id, root = '0', content = id, count = 0) {
  return message(
    [2, 'uint64', id],
    [5, 'uint64', 42],
    [6, 'uint64', root],
    [11, 'uint64', count],
    [12, 'bytes', message([1, 'string', content])],
    [13, 'bytes', message([1, 'uint64', 42], [2, 'string', '抽奖用户'], [5, 'uint64', 6])]
  );
}

function webResponse(path) {
  if (path.endsWith('/nav')) {
    return Response.json({ code: 0, data: { wbi_img: { img_url: 'a'.repeat(32), sub_url: 'b'.repeat(32) } } });
  }
  if (path.endsWith('/spi')) return Response.json({ code: 0, data: { b_3: 'guest-device' } });
  if (path.endsWith('/wbi/main')) {
    const preview = { rpid_str: previewId, member: { mid: 42 }, content: { message: '预览' } };
    const pinned = { rpid_str: pinnedId, member: { mid: 42 }, replies: [preview] };
    return Response.json({ code: 0, data: { replies: [], top_replies: [pinned], cursor: { is_end: true } } });
  }
}

const detail = { comment_area_id: oid, comment_type: 1, comment_count: 4 };

test('passes both fold cards through, resumes the next fold page, and deduplicates reply IDs', async (t) => {
  const mainPagination = message([2, 'string', 'main-fold'], [3, 'uint64', 1]);
  const threadPagination = message([1, 'uint64', 20], [2, 'string', 'thread-fold']);
  const foldCard = (pagination) => message([1, 'uint64', 2], [5, 'bytes', message([2, 'bytes', pagination])]);
  const cursorEnd = message([4, 'uint64', 1]);
  const calls = [];
  let rateLimited = false;

  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { hostname, pathname: path } = new URL(url);
    const web = webResponse(path);
    if (web) {
      assert.equal(options.credentials, path.endsWith('/spi') ? 'omit' : 'include');
      return web;
    }
    const method = path.split('/').at(-1);
    assert.equal(hostname, 'grpc.biliapi.net');
    calls.push(method);
    const params = fields(options.body);
    assert.equal(options.credentials, 'omit');
    assert.equal(params.get(1), oid);
    assert.equal(params.get(2), '1');

    if (method === 'MainList') {
      return grpc(message(
        [1, 'bytes', cursorEnd],
        [14, 'bytes', reply(pinnedId, '0', '', 3)],
        [27, 'bytes', foldCard(mainPagination)]
      ), { status: null });
    }
    if (method === 'DetailList') {
      assert.equal(params.get(3), pinnedId);
      return grpc(message(
        [1, 'bytes', cursorEnd],
        [3, 'bytes', message([1, 'bytes', reply(previewId, pinnedId)])],
        [11, 'bytes', foldCard(threadPagination)]
      ));
    }

    assert.equal(method, 'FoldList');
    const pagination = params.get(4);
    if (Buffer.from(pagination).equals(mainPagination)) {
      return grpc(message([1, 'bytes', reply(foldedId, '0', '第一条折叠评论')]), { gzip: true, status: null });
    }
    if (Buffer.from(pagination).equals(threadPagination)) {
      return grpc(message(
        [1, 'bytes', reply(previewId, pinnedId)],
        [2, 'bytes', message([1, 'string', 'thread-next'])]
      ));
    }
    assert.deepEqual(Buffer.from(pagination), Buffer.from(message([1, 'uint64', 20], [2, 'string', 'thread-next'])));
    if (!rateLimited) {
      rateLimited = true;
      return new Response(null, { status: 412 });
    }
    return grpc(message([1, 'bytes', reply(secondFoldedId, pinnedId, '第二条折叠评论')]));
  });

  let checkpoint;
  await assert.rejects(fetchCommentUsers({ detail }), (error) => {
    assert.equal(error.status, 412);
    assert.equal(error.isResumable, true);
    assert.deepEqual(error.partialResult.map((row) => row.reply_id), [pinnedId, previewId, foldedId]);
    checkpoint = error.resumeState;
    return true;
  });

  const resumed = await fetchCommentUsers({ detail, resumeState: checkpoint });
  assert.deepEqual(resumed.map((row) => row.reply_id), [secondFoldedId]);
  assert.equal(resumed[0].user_name, '抽奖用户');
  assert.equal(resumed[0].level, 6);
  assert.deepEqual(calls, ['MainList', 'FoldList', 'DetailList', 'FoldList', 'FoldList', 'FoldList']);
});

test('keeps the web list and reports incomplete results when the App service is unavailable', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => (
    webResponse(new URL(url).pathname) ?? grpc(new Uint8Array(), { status: '14' })
  ));
  const warnings = [];
  const result = await fetchCommentUsers({ detail, onWarning: (warning) => warnings.push(warning) });
  assert.deepEqual(result.map((row) => row.reply_id), [pinnedId, previewId]);
  assert.equal(warnings.length, 1);
});

test('keeps collected comments without offering resume on HTTP 200 with a gRPC rejection', async (t) => {
  let appRequests = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    const web = webResponse(new URL(url).pathname);
    if (web) return web;
    appRequests += 1;
    return grpc(new Uint8Array(), { status: '9', error: 'request%20was%20banned' });
  });
  const warnings = [];
  const result = await fetchCommentUsers({ detail, onWarning: (warning) => warnings.push(warning) });
  assert.deepEqual(result.map((row) => row.reply_id), [pinnedId, previewId]);
  assert.equal(appRequests, 1);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /拒绝了评论补抓请求/);
});

test('reports an incomplete list when the native gateway sends no frame or readable status', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => (
    webResponse(new URL(url).pathname) ?? new Response(null, { headers: { 'content-type': 'application/grpc' } })
  ));
  const warnings = [];
  const result = await fetchCommentUsers({ detail, onWarning: (warning) => warnings.push(warning) });
  assert.deepEqual(result.map((row) => row.reply_id), [pinnedId, previewId]);
  assert.equal(warnings.length, 1);
});

test('uses the Opus page comment area when the dynamic JSON endpoint is unavailable', async (t) => {
  const id = '1278941190219104273';
  const state = {
    detail: {
      id_str: id,
      basic: { comment_type: 11, comment_id_str: '417995410' },
      modules: [
        { module_type: 'MODULE_TYPE_AUTHOR', module_author: { mid: 42, name: '作者' } },
        { module_type: 'MODULE_TYPE_STAT', module_stat: { comment: { count: 12 } } }
      ]
    }
  };
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (new URL(url).pathname === `/opus/${id}`) {
      return new Response(`<script>window.__INITIAL_STATE__=${JSON.stringify(state)};</script>`);
    }
    return Response.json({ code: -352, message: 'dynamic API unavailable' });
  });

  const info = await fetchDetail(id);
  assert.equal(info.comment_area_id, '417995410');
  assert.equal(info.comment_type, 11);
  assert.equal(info.comment_count, 12);
});
