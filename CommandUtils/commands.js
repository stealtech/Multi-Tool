const https = require('https');

async function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, res => {
      let data='';
      res.on('data', d=> data+=d);
      res.on('end',()=>{
        try { resolve(JSON.parse(data)); } catch(e){ reject(new Error('Invalid JSON from '+url)); }
      });
    }).on('error', reject);
  });
}

module.exports = {
  // ipinfo <ip>
  async ipinfo(args, ctx) {
    if (!args[0]) return ctx.reply('Usage: ipinfo <ip>');
    const ip = args[0];
    try {
      const data = await fetchJson(`https://ipapi.co/${encodeURIComponent(ip)}/json/`);
      const parts = [
        `IP: ${data.ip || ip}`,
        data.city && data.country_name ? `${data.city}, ${data.country_name}` : null,
        data.org ? `Org: ${data.org}` : null,
        data.asn ? `ASN: ${data.asn}` : null,
        data.version ? `Version: ${data.version}` : null,
        data.latitude && data.longitude ? `Loc: ${data.latitude},${data.longitude}` : null
      ].filter(Boolean);
      ctx.reply(parts.join(' | '));
    } catch(e){
      ctx.reply('Lookup failed: '+ e.message);
    }
  },
  helpExtra() { return 'Extra commands: ipinfo <ip>'; }
};
