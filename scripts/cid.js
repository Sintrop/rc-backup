// IPFS CIDv0 of a file as `ipfs add` creates it with the default settings (chunks of
// 262144 bytes, balanced layout with up to 174 links per node, dag-pb leaves). Used to check
// that a downloaded file is exactly the one whose hash is on-chain.
const crypto = require('crypto');

const CHUNK = 262144;
const MAX_LINKS = 174;
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function varint(n) {
  const out = [];
  while (n >= 0x80) {
    out.push((n % 0x80) | 0x80);
    n = Math.floor(n / 0x80);
  }
  out.push(n);
  return Buffer.from(out);
}
const key = (field, wire) => varint((field << 3) | wire);
const bytesField = (field, buf) => Buffer.concat([key(field, 2), varint(buf.length), buf]);
const intField = (field, n) => Buffer.concat([key(field, 0), varint(n)]);

// UnixFS Data message, type File
function unixfs(data, filesize, blocksizes = []) {
  const parts = [intField(1, 2)];
  if (data) parts.push(bytesField(2, data));
  parts.push(intField(3, filesize));
  for (const size of blocksizes) parts.push(intField(4, size));
  return Buffer.concat(parts);
}

// dag-pb node: links (field 2) come before data (field 1)
function node(links, data) {
  const parts = links.map((l) =>
    bytesField(2, Buffer.concat([bytesField(1, l.hash), bytesField(2, Buffer.alloc(0)), intField(3, l.tsize)]))
  );
  parts.push(bytesField(1, data));
  return Buffer.concat(parts);
}

function block(bytes, filesize, tsize) {
  const digest = crypto.createHash('sha256').update(bytes).digest();
  return { hash: Buffer.concat([Buffer.from([0x12, 0x20]), digest]), filesize, tsize: tsize ?? bytes.length };
}

function base58(buf) {
  let n = BigInt('0x' + buf.toString('hex'));
  let out = '';
  while (n > 0n) {
    out = ALPHABET[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of buf) {
    if (b !== 0) break;
    out = '1' + out;
  }
  return out;
}

function parent(children) {
  const filesize = children.reduce((s, c) => s + c.filesize, 0);
  const bytes = node(children, unixfs(null, filesize, children.map((c) => c.filesize)));
  return { bytes, ...block(bytes, filesize, bytes.length + children.reduce((s, c) => s + c.tsize, 0)) };
}

function cidV0(buf) {
  const leaves = [];
  for (let i = 0; i < Math.max(buf.length, 1); i += CHUNK) {
    const chunk = buf.subarray(i, i + CHUNK);
    leaves.push(block(node([], unixfs(chunk.length ? chunk : null, chunk.length)), chunk.length));
  }
  if (leaves.length === 1) return base58(leaves[0].hash);

  // balanced layout: each level groups up to MAX_LINKS nodes of the level below
  let level = leaves;
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += MAX_LINKS) next.push(parent(level.slice(i, i + MAX_LINKS)));
    level = next;
  }
  return base58(level[0].hash);
}

module.exports = { cidV0 };
