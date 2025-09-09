const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const yaml = require('js-yaml');
const btcUtils = require('./utils/bitcoinutils');
const ltcUtils = require('./utils/litecoinutils');

const CONFIG_PATH = path.join(__dirname, 'config.yml');
const POLL_INTERVAL_MS = parseInt(process.env.CT_POLL_MS || '60000', 10);
let config = null;
let state = { balances: new Map(), lastTx: new Map() }; 

// ---------------- Colors ----------------
const COLORS = {
  reset: '\u001b[0m',
  dim: '\u001b[2m',
  green: '\u001b[32m',
  yellow: '\u001b[33m',
  red: '\u001b[31m',
  cyan: '\u001b[36m',
  magenta: '\u001b[35m',
  blue: '\u001b[34m'
};
function c(color, text){ return COLORS[color] + text + COLORS.reset; }

function log(msg) {
  const ts = new Date().toISOString();
  console.log(c('dim',`[CryptoTracker ${ts}]`) + ' ' + msg);
}

function loadConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    config = yaml.load(raw) || {};
    log('Config loaded');
  } catch (e) {
    log('Failed to load config.yml: ' + e.message);
    config = {};
  }
}

function flattenTracked() {
  if (!config) return [];
  const categories = [
    ['btc','tracked-bitcoin-addresses'],
    ['eth','tracked-ethereum-addresses'],
    ['sol','tracked-solana-addresses'],
    ['ltc','tracked-litecoin-addresses'],
  ];
  const out = [];
  for (const [symbol, key] of categories) {
    const group = config[key];
    if (!group || typeof group !== 'object') continue;
    for (const name of Object.keys(group)) {
      const entry = group[name];
      if (!entry || !entry.address) continue;
      out.push({
        chain: symbol,
        name,
        address: entry.address,
        webhook: entry['discord-webhook'] || '',
        nickname: entry.nickname || name,
      });
    }
  }
  return out;
}

function fetchBalance(chain, address) {
  const hash = crypto.createHash('sha256').update(chain+address).digest();
  const base = hash.readUInt32BE(0) % 100000;
  const jitter = Math.floor(Math.random()*5);
  return (base + jitter) / 10000;
}

function sendDiscordEmbed(webhook, embed, plainFallback) {
  if (!webhook) return;
  try {
    const url = new URL(webhook);
    const payload = { embeds: [embed] };
    if (plainFallback) payload.content = plainFallback.slice(0, 1800);
    const body = JSON.stringify(payload);
    const opts = {
      method: 'POST',
      hostname: url.hostname,
      path: url.pathname + (url.search || ''),
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    };
    const req = https.request(opts, res => {
      res.on('data',()=>{});
      if (res.statusCode >= 300) {
        log(`Webhook error status=${res.statusCode}`);
      }
    });
    req.on('error', err => log('Webhook send error: ' + err.message));
    req.write(body);
    req.end();
  } catch(e) { log('Invalid webhook URL: ' + e.message); }
}

function buildBalanceEmbed(t, prevBal, newBal, diff, pct) {
  const color = diff >= 0 ? 0x2ECC71 : 0xE74C3C; // green/red
  return {
    title: `${t.nickname} Balance Update (${t.chain.toUpperCase()})`,
    color,
    timestamp: new Date().toISOString(),
    fields: [
      { name: 'Previous', value: String(prevBal), inline: true },
      { name: 'Current', value: String(newBal), inline: true },
      { name: 'Δ (Abs/Pct)', value: `${diff.toFixed(4)} / ${pct}%`, inline: true },
      { name: 'Address', value: t.address.slice(0, 24) + (t.address.length>24 ? '...' : ''), inline: false }
    ],
    footer: { text: 'CryptoTracker' }
  };
}

function buildTxEmbed(t, latest, explorerTx, explorerAddress) {
  return {
    title: `${t.nickname} New Transaction (${t.chain.toUpperCase()})`,
    color: 0xF1C40F,
    timestamp: new Date().toISOString(),
    fields: [
      { name: 'TxID', value: latest.txid.slice(0, 48) + (latest.txid.length>48?'...':''), inline: false },
      { name: 'Tx URL', value: explorerTx, inline: false },
      { name: 'Address URL', value: explorerAddress, inline: false }
    ],
    footer: { text: 'CryptoTracker' }
  };
}

async function pollOnce() {
  const tracked = flattenTracked();
  if (!tracked.length) {
    log('No addresses configured.');
    return;
  }
  for (const t of tracked) {
    try {
      const bal = fetchBalance(t.chain, t.address);
      const key = `${t.chain}:${t.address}`;
      const prev = state.balances.get(key);
      if (!prev) {
        state.balances.set(key, { balance: bal, lastChange: Date.now() });
        log(`${c('cyan','INIT')} ${c('magenta',t.chain)} ${c('blue',t.nickname)} (${t.address.slice(0,10)}...): ${c('green',String(bal))}`);
      } else {
        if (Math.abs(prev.balance - bal) > 0.0001) {
          const diff = bal - prev.balance;
            const changePct = prev.balance ? ((diff / prev.balance)*100).toFixed(2) : '∞';
          const color = diff >= 0 ? 'green' : 'red';
          log(`${c(color,'BAL')} ${c('magenta',t.chain)} ${c('blue',t.nickname)}: ${prev.balance} -> ${c(color,bal.toFixed(4))} (${diff.toFixed(4)} / ${changePct}%)`);
          const embed = buildBalanceEmbed(t, prev.balance, bal, diff, changePct);
          sendDiscordEmbed(t.webhook, embed, `Balance change for ${t.nickname} (${t.chain})`);
          prev.balance = bal;
          prev.lastChange = Date.now();
        }
      }
      if (['btc','ltc'].includes(t.chain)) {
        await checkRecentTx(t, key);
      }
    } catch (e) {
      log('Error polling ' + t.address + ': ' + e.message);
    }
  }
}

async function checkRecentTx(t, key) {
  let txs = [];
  try {
    if (t.chain === 'btc') txs = await btcUtils.fetchRecentTransactions(t.address, 1);
    else if (t.chain === 'ltc') txs = await ltcUtils.fetchRecentTransactions(t.address, 1);
  } catch(e) {

  }
  if (!txs.length) return;
  const latest = txs[0];
  const prev = state.lastTx.get(key);
  if (!prev || prev.txid !== latest.txid) {
    state.lastTx.set(key, { txid: latest.txid, time: latest.time });
    const explorerAddress = t.chain === 'btc' ? btcUtils.addressUrl(t.address) : ltcUtils.addressUrl(t.address);
    const explorerTx = latest.url;
    log(`${c('yellow','TX')} ${c('magenta',t.chain)} ${c('blue',t.nickname)} new tx ${c('cyan',latest.txid.slice(0,12)+'...')} ${explorerTx}`);
  const embed = buildTxEmbed(t, latest, explorerTx, explorerAddress);
  sendDiscordEmbed(t.webhook, embed, `New ${t.chain.toUpperCase()} tx for ${t.nickname}`);
  }
}

function schedule() {
  pollOnce();
  // Keep interval referenced so process stays alive under orchestrator.
  setInterval(() => { pollOnce(); }, POLL_INTERVAL_MS);
}

function init() {
  loadConfig();
  schedule();
  log('CryptoTracker started. Poll interval ' + POLL_INTERVAL_MS + 'ms');
}

process.on('SIGHUP', () => {
  log('Reload signal received. Reloading config.');
  loadConfig();
});

function shutdown() {
  log('Shutting down.');
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

init();
