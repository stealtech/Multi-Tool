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
  return `https://sochain.com/address/LTC/${address}`;
}

function txUrl(txid){
  return `https://sochain.com/tx/LTC/${txid}`;
}

async function fetchRecentTransactions(address, limit=1) {
  try {
    const data = await fetchJSON(`https://sochain.com/api/v2/address/LTC/${address}`);
    if (!data || !data.data || !Array.isArray(data.data.txs)) return [];
    return data.data.txs.slice(0, limit).map(tx => ({
      txid: tx.txid,
      time: tx.time ? tx.time * 1000 : Date.now(),
      url: txUrl(tx.txid),
      raw: tx,
    }));
  } catch(e){
    return [];
  }
}

module.exports = { addressUrl, txUrl, fetchRecentTransactions };
