// Backup of every file referenced by the Regeneration Credit v1 contracts.
//
// Reads the current state of the contracts, downloads each IPFS file, checks that its
// content matches the hash recorded on-chain and saves it as <folder>/<hash>.<ext>.
// index.json lists every file with the records that point to it.
//
//   npm install
//   node scripts/backup.js [--rpc URL] [--gateway URL] [--cache DIR]
//
// --cache is an optional folder of files already downloaded, named by hash, used before
// the gateway. Calls are made one at a time, so the public RPC and gateway are not overloaded.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ethers } = require('ethers');
const { cidV0 } = require('./cid');

const ROOT = path.join(__dirname, '..');
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};
const RPC = arg('rpc', 'https://rpc.sintrop.com');
const GATEWAY = arg('gateway', 'https://ipfs.sintrop.com/ipfs/').replace(/\/?$/, '/');
const CACHE = arg('cache', null);
const PAUSE_MS = 50;

const { chainId, contracts } = require('./contracts-v1.json');
const provider = new ethers.JsonRpcProvider(RPC, chainId, { staticNetwork: true, batchMaxCount: 1 });
const C = Object.fromEntries(
  Object.entries(contracts).map(([name, c]) => [name, new ethers.Contract(c.address, c.abi, provider)])
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function call(contract, fn, ...args) {
  for (let attempt = 1; ; attempt++) {
    try {
      const result = await C[contract][fn](...args);
      await sleep(PAUSE_MS);
      return result;
    } catch (e) {
      if (attempt >= 5 || e.code === 'CALL_EXCEPTION') throw e;
      await sleep(2000 * attempt);
    }
  }
}

// hash -> { folder, refs[] }
const files = new Map();
function ref(hash, folder, record) {
  hash = (hash || '').trim();
  if (!hash) return;
  if (!files.has(hash)) files.set(hash, { folders: new Set(), refs: [] });
  const f = files.get(hash);
  f.folders.add(folder);
  f.refs.push(record);
}

const USER_TYPES = [
  ['RegeneratorRules', 'regeneratorsAddress', 'getRegenerator', 'regenerator', 1],
  ['InspectorRules', 'inspectorsAddress', 'getInspector', 'inspector', 2],
  ['ResearcherRules', 'researchersAddress', 'getResearcher', 'researcher', 3],
  ['DeveloperRules', 'developersAddress', 'getDeveloper', 'developer', 4],
  ['ContributorRules', 'contributorsAddress', 'getContributor', 'contributor', 5],
  ['ActivistRules', 'activistsAddress', 'getActivist', 'activist', 6],
  ['SupporterRules', 'supportersAddress', 'getSupporter', 'supporter', 7],
];
const INSPECTION_STATUS = ['OPEN', 'ACCEPTED', 'INSPECTED', 'INVALIDATED'];

async function readChain() {
  const block = await provider.getBlockNumber();
  const counts = {};

  for (const [contract, byIndex, getter, type, typeId] of USER_TYPES) {
    const total = Number(await call('CommunityRules', 'userTypesCount', typeId));
    let found = 0;
    // ids start at 1; a few extra ids are read in case the count and the index differ
    for (let i = 1; found < total && i <= total + 10; i++) {
      const address = await call(contract, byIndex, i);
      if (address === ethers.ZeroAddress) continue;
      found++;
      const u = await call(contract, getter, address);
      const record = { type, address, id: Number(u.id), name: u.name };
      ref(type === 'supporter' ? u.profilePhoto : u.proofPhoto, 'photos', {
        ...record,
        field: type === 'supporter' ? 'profilePhoto' : 'proofPhoto',
      });
      if (type === 'regenerator') {
        ref(await call(contract, 'areaPhoto', address), 'photos', { ...record, field: 'areaPhoto' });
      }
    }
    counts[type] = found;
    console.log(type, found);
  }

  const inspections = Number(await call('InspectionRules', 'inspectionsTotalCount'));
  for (let id = 1; id <= inspections; id++) {
    const x = await call('InspectionRules', 'getInspection', id);
    const record = {
      type: 'inspection',
      id,
      status: INSPECTION_STATUS[Number(x.status)],
      regenerator: x.regenerator,
      inspector: x.inspector,
    };
    ref(x.proofPhotos, 'inspections', { ...record, field: 'proofPhotos' });
    ref(x.justificationReport, 'inspections', { ...record, field: 'justificationReport' });
  }
  counts.inspection = inspections;
  console.log('inspection', inspections);

  const resources = [
    ['ResearcherRules', 'researchesTotalCount', 'getResearch', 'research', 'researches', 'file', 'createdBy'],
    ['ContributorRules', 'contributionsTotalCount', 'getContribution', 'contribution', 'contributions', 'report', 'user'],
    ['DeveloperRules', 'reportsTotalCount', 'getReport', 'developerReport', 'reports', 'report', 'developer'],
  ];
  for (const [contract, countFn, getter, type, folder, field, author] of resources) {
    const total = Number(await call(contract, countFn));
    for (let id = 1; id <= total; id++) {
      const r = await call(contract, getter, id);
      ref(r[field], folder, { type, id, author: r[author], valid: r.valid, field });
    }
    counts[type] = total;
    console.log(type, total);
  }
  return { block, counts };
}

function extension(buf) {
  const head = buf.subarray(0, 16);
  if (head.subarray(0, 4).toString() === '%PDF') return 'pdf';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpg';
  if (head.subarray(1, 4).toString() === 'PNG') return 'png';
  if (head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP') return 'webp';
  if (head.subarray(0, 3).toString() === 'GIF') return 'gif';
  if (head.subarray(4, 8).toString() === 'ftyp') return /hei|mif/.test(head.subarray(8, 12).toString()) ? 'heic' : 'mp4';
  return 'bin';
}

async function download(hash) {
  if (CACHE) {
    const cached = path.join(CACHE, hash);
    if (fs.existsSync(cached) && fs.statSync(cached).size > 0) return fs.readFileSync(cached);
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(GATEWAY + hash, { signal: AbortSignal.timeout(180_000) });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      if (res.status === 404) return null;
    } catch {
      // network error or timeout, tried again below
    }
    await sleep(3000 * attempt);
  }
  return null;
}

(async () => {
  const { block, counts } = await readChain();
  const index = [];
  const missing = [];
  const hashes = [...files.keys()].sort();
  let n = 0;
  for (const hash of hashes) {
    n++;
    const entry = files.get(hash);
    const item = { hash, refs: entry.refs };
    const valid = /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(hash) || /^b[a-z2-7]{50,}$/.test(hash);
    const buf = valid ? await download(hash) : null;
    if (!buf) {
      item.available = false;
      if (!valid) item.note = 'not an IPFS hash';
      missing.push(item);
      index.push(item);
      console.log(`[${n}/${hashes.length}] missing ${hash}`);
      continue;
    }
    const ext = extension(buf);
    const computed = hash.startsWith('Qm') ? cidV0(buf) : null;
    item.available = true;
    item.size = buf.length;
    item.sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    item.matchesHash = computed === null ? null : computed === hash;
    item.files = [...entry.folders].sort().map((folder) => `${folder}/${hash}.${ext}`);
    for (const file of item.files) {
      fs.mkdirSync(path.join(ROOT, path.dirname(file)), { recursive: true });
      fs.writeFileSync(path.join(ROOT, file), buf);
    }
    index.push(item);
    console.log(`[${n}/${hashes.length}] ${item.matchesHash === false ? 'DIFFERENT CONTENT' : 'ok'} ${item.files[0]}`);
  }

  const summary = {
    network: 'Sintrop mainnet',
    chainId,
    block,
    readAt: new Date().toISOString(),
    contracts: Object.fromEntries(Object.entries(contracts).map(([name, c]) => [name, c.address])),
    counts,
    files: index.length,
    available: index.filter((i) => i.available).length,
    missing: missing.length,
  };
  fs.writeFileSync(path.join(ROOT, 'index.json'), JSON.stringify({ ...summary, items: index }, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
})();
