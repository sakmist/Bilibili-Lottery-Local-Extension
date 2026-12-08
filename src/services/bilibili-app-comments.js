import protobuf from 'protobufjs/minimal.js';
import { fetchJson, incrementThrottleCounter } from './http-client';

const { Reader, Writer } = protobuf;
const REPLY_SERVICE = 'https://grpc.biliapi.net/bilibili.main.community.reply.v1.Reply';
const FINGERPRINT_URL = 'https://api.bilibili.com/x/frontend/finger/spi';
const CHRONOLOGICAL = 2;
const FOLD_CARD = '2';
const textDecoder = new TextDecoder();

let deviceId;

function writeInt(writer, field, value) {
  return writer.uint32(field << 3).uint64(value);
}

function writeBytes(writer, field, value) {
  return writer.uint32((field << 3) | 2).bytes(value);
}

function writeText(writer, field, value) {
  return writer.uint32((field << 3) | 2).string(value);
}

function readFields(bytes = new Uint8Array()) {
  const reader = Reader.create(bytes);
  const fields = new Map();
  while (reader.pos < reader.len) {
    const tag = reader.uint32();
    const wireType = tag & 7;
    if (wireType !== 0 && wireType !== 2) {
      reader.skipType(wireType);
      continue;
    }
    const id = tag >>> 3;
    const value = wireType === 0 ? reader.uint64().toString() : reader.bytes();
    if (!fields.has(id)) {
      fields.set(id, []);
    }
    fields.get(id).push(value);
  }
  return fields;
}

function first(fields, id) {
  return fields.get(id)?.[0];
}

function readText(fields, id) {
  return textDecoder.decode(first(fields, id));
}

function decodeReply(bytes) {
  const fields = readFields(bytes);
  const member = readFields(first(fields, 13));
  const control = readFields(first(fields, 14));
  return {
    rpid_str: first(fields, 2),
    root_str: first(fields, 6),
    rcount: Number(first(fields, 11) ?? 0),
    ctime: Number(first(fields, 10) ?? 0),
    folder: { has_folded: first(control, 10) === '1' },
    content: { message: readText(readFields(first(fields, 12)), 1) },
    member: {
      mid: Number(first(member, 1) ?? first(fields, 5) ?? 0),
      uname: readText(member, 2),
      avatar: readText(member, 4),
      level_info: { current_level: Number(first(member, 5) ?? 0) },
      pendant: { image_enhance: readText(member, 11) },
      vip: { label: { text: readText(member, 23), label_theme: readText(member, 24) } }
    },
    replies: (fields.get(1) ?? []).map(decodeReply)
  };
}

function binaryHeader(message) {
  const bytes = message.finish();
  return protobuf.util.base64.encode(bytes, 0, bytes.length);
}

function appHeaders(buvid) {
  // The App gateway accepts its Android HD request schema in a guest session.
  const client = 'android_hd';
  const build = 2001100;
  const trace = crypto.randomUUID().replaceAll('-', '');
  const metadata = Writer.create();
  writeText(metadata, 2, client);
  writeText(metadata, 3, 'android');
  writeInt(metadata, 4, build);
  writeText(metadata, 5, 'master');
  writeText(metadata, 6, buvid);
  writeText(metadata, 7, 'android');

  const device = Writer.create();
  writeInt(device, 1, 5);
  writeInt(device, 2, build);
  writeText(device, 3, buvid);
  writeText(device, 4, client);
  writeText(device, 5, 'android');
  writeText(device, 7, 'master');
  writeText(device, 8, 'android');
  writeText(device, 9, 'android');
  writeText(device, 10, '15');
  writeText(device, 13, '2.0.1');

  const fawkes = Writer.create();
  writeText(fawkes, 1, client);
  writeText(fawkes, 2, 'prod');
  writeText(fawkes, 3, trace.slice(0, 8));

  const localeIds = Writer.create();
  writeText(localeIds, 1, 'zh');
  writeText(localeIds, 2, 'Hans');
  writeText(localeIds, 3, 'CN');
  const locale = Writer.create();
  writeBytes(locale, 1, localeIds.finish());
  writeBytes(locale, 2, localeIds.finish());
  writeText(locale, 4, 'Asia/Shanghai');

  return {
    'content-type': 'application/grpc',
    'grpc-accept-encoding': 'gzip,identity',
    'buvid': buvid,
    'x-bili-mid': '0',
    'x-bili-trace-id': `${trace}:${trace.slice(16)}:0:0`,
    'x-bili-fawkes-req-bin': binaryHeader(fawkes),
    'x-bili-device-bin': binaryHeader(device),
    'x-bili-metadata-bin': binaryHeader(metadata),
    'x-bili-locale-bin': binaryHeader(locale),
    'x-bili-network-bin': 'CAE='
  };
}

async function request(method, message, signal) {
  if (!deviceId) {
    const { data } = await fetchJson(FINGERPRINT_URL, { signal, credentials: 'omit' });
    if (!data?.b_3) {
      throw new Error('未能初始化 B 站 App 评论请求');
    }
    deviceId = data.b_3;
  }

  const frame = new Uint8Array(5 + message.length);
  new DataView(frame.buffer).setUint32(1, message.length);
  frame.set(message, 5);

  try {
    const response = await fetch(`${REPLY_SERVICE}/${method}`, {
      method: 'POST',
      credentials: 'omit',
      headers: appHeaders(deviceId),
      body: frame,
      signal
    });
    const status = response.headers.get('grpc-status');
    if (!response.ok || (status !== null && status !== '0')) {
      const reason = response.ok ? `gRPC ${status}` : `HTTP ${response.status}`;
      const error = new Error(`B 站 App 评论请求失败（${reason}）`);
      error.status = response.status;
      error.grpcStatus = status;
      throw error;
    }

    // Fetch exposes the response body but not the native gRPC status in HTTP/2 trailers.
    // A unary response must contain exactly one complete message frame.
    const type = response.headers.get('content-type')?.split(';')[0].trim();
    const bytes = new Uint8Array(await response.arrayBuffer());
    if ((type !== 'application/grpc' && type !== 'application/grpc+proto')
      || bytes.length < 5
      || new DataView(bytes.buffer).getUint32(1) !== bytes.length - 5
      || bytes[0] > 1) {
      throw new Error('无法读取 B 站 App 评论响应');
    }
    const payload = bytes.subarray(5);
    if (bytes[0] === 0) {
      return readFields(payload);
    }
    const stream = new Blob([payload]).stream().pipeThrough(new DecompressionStream('gzip'));
    return readFields(new Uint8Array(await new Response(stream).arrayBuffer()));
  } finally {
    await incrementThrottleCounter();
  }
}

export async function fetchAppCommentPage({ oid, type, kind, root, offset, pagination, signal }) {
  const message = Writer.create();
  writeInt(message, 1, oid);
  writeInt(message, 2, type);

  if (kind === 'fold') {
    // Forward the original FeedPagination bytes for the first fold request.
    let page = pagination;
    if (offset) {
      const nextPage = Writer.create();
      const pageSize = first(readFields(pagination), 1);
      if (pageSize) writeInt(nextPage, 1, pageSize);
      page = writeText(nextPage, 2, offset).finish();
    }
    const response = await request('FoldList', writeBytes(message, 4, page).finish(), signal);
    return {
      replies: (response.get(1) ?? []).map(decodeReply),
      nextOffset: readText(readFields(first(response, 2)), 1),
      folds: []
    };
  }

  const main = kind === 'main';
  if (!main) writeInt(message, 3, root);
  writeInt(message, main ? 9 : 7, CHRONOLOGICAL);
  if (offset) {
    writeBytes(message, main ? 10 : 8, writeText(Writer.create(), 2, offset).finish());
  }

  const response = await request(main ? 'MainList' : 'DetailList', message.finish(), signal);
  const replies = main
    ? [14, 4, 5, 6, 2].flatMap((id) => response.get(id) ?? []).map(decodeReply)
    : (readFields(first(response, 3)).get(1) ?? []).map(decodeReply);
  const folds = [];
  for (const card of response.get(main ? 27 : 11) ?? []) {
    const fields = readFields(card);
    if (first(fields, 1) === FOLD_CARD) {
      const foldPagination = first(readFields(first(fields, 5)), 2);
      if (foldPagination) folds.push(foldPagination);
    }
  }

  const isEnd = first(readFields(first(response, 1)), 4) === '1';
  return {
    replies,
    folds,
    nextOffset: isEnd ? '' : readText(readFields(first(response, main ? 20 : 8)), 1)
  };
}
