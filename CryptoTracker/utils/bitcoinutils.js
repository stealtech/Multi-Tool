const https = require('https');

function fetchJSON(url) {
  return new Promise((resolve, reject) => {
    https.get(url, res => {
      let data='';
      res.on('data', d=>data+=d);
      res.on('end',()=>{
        try { resolve(JSON.parse(data)); } catch(e){ reject(e);} });
    }).on('error', reject);
  });
}

function addressUrl(address){
  return `https://mempool.space/address/${address}`;
}

function txUrl(txid){
  return `https://mempool.space/tx/${txid}`;
}

async function fetchRecentTransactions(address, limit=1) {
  try {
    const data = await fetchJSON(`https://mempool.space/api/address/${address}/txs`);
    if (!Array.isArray(data)) return [];
    return data.slice(0, limit).map(tx => ({
      txid: tx.txid,
      time: tx.status && tx.status.block_time ? tx.status.block_time * 1000 : Date.now(),
      url: txUrl(tx.txid),
      raw: tx,
    }));
  } catch(e){
    return [];
  }
}

module.exports = { addressUrl, txUrl, fetchRecentTransactions };
