const fs = require('fs');
const path = require('path');
const { spawn, exec } = require('child_process');
const os = require('os');
const http = require('http');
let yaml; try { yaml = require('js-yaml'); } catch(_) { yaml = null; }
// External command extensions
let externalCommands = {};
try { externalCommands = require('./CommandUtils/commands'); } catch(_) { externalCommands = {}; }

// --------------- COLOR + FORMAT HELPERS ---------------
const C = {
  reset: '\u001b[0m', dim: '\u001b[2m', gray: '\u001b[90m',
  red: '\u001b[31m', green: '\u001b[32m', yellow: '\u001b[33m',
  blue: '\u001b[34m', magenta: '\u001b[35m', cyan: '\u001b[36m'
};
const tag = (label, color) => `${C.dim}[${C[color]}${label}${C.reset}${C.dim}]${C.reset}`;
function fmtTime() { return new Date().toISOString().split('T')[1].replace('Z',''); }


// ---------------- CLI ARG PARSING ----------------
const args = process.argv.slice(2);
function flag(name, alias) {
  const idx = args.findIndex(a => a === `--${name}` || (alias && a === `-${alias}`));
  if (idx === -1) return false;
  args.splice(idx, 1);
  return true;
}
function option(name, alias, def) {
  const idx = args.findIndex(a => a.startsWith(`--${name}=`) || (alias && a.startsWith(`-${alias}=`)));
  if (idx === -1) return def;
  const val = args[idx].split('=')[1];
  args.splice(idx, 1);
  return val;
}

const opt = {
  include: (process.env.ORCH_INCLUDE || option('include','i','')).split(',').filter(Boolean),
  exclude: (process.env.ORCH_EXCLUDE || option('exclude','e','')).split(',').filter(Boolean),
  // Default restart ON unless explicitly disabled
  restart: (() => {
    if (flag('no-restart')) return false;
    if (process.env.ORCH_RESTART === '0') return false;
    if (process.env.ORCH_RESTART === '1') return true;
    if (flag('restart','r')) return true; // explicit enable
    return true; // default
  })(),
  watch: flag('watch','w') || process.env.ORCH_WATCH === '1',
  interval: parseInt(process.env.ORCH_SCAN_INTERVAL || option('interval','n','30'), 10), // seconds
  dryRun: flag('dry-run','d'),
  quiet: flag('quiet','q'),
  nodeArgs: (process.env.ORCH_NODE_ARGS || option('node-args','A','')).split(',').filter(Boolean),
  port: parseInt(process.env.ORCH_PORT || option('port','p','0'),10) || 0,
  // Default API port 9090 unless disabled
  apiPort: (() => {
    if (flag('no-api')) return 0;
    const raw = process.env.ORCH_API_PORT || option('api-port','a','');
    if (raw !== '') return parseInt(raw,10) || 0;
    return 9090;
  })(),
};

if (flag('help','h')) {
  console.log(`Usage: node start-all.js [options]\n\n` +
`Options:\n` +
`  --include=a,b     Only run these directories\n` +
`  --exclude=a,b     Skip these directories\n` +
`  --restart         Force enable auto-restart (default already ON)\n` +
`  --no-restart      Disable auto-restart (overrides default)\n` +
`  --watch           Periodically rescan for new services (default interval 30s)\n` +
`  --interval=SEC    Scan interval in seconds (with --watch)\n` +
`  --dry-run         Show what would be started and exit\n` +
`  --quiet           Suppress child stdout/stderr (only lifecycle logs)\n` +
`  --node-args=arg1,arg2  Extra args passed to node when spawning children\n` +
`  --api-port=PORT   Set API HTTP port (default 9090)\n` +
`  --no-api          Disable HTTP API entirely\n` +
`  -h, --help        Show help\n` +
`Env overrides: ORCH_INCLUDE, ORCH_EXCLUDE, ORCH_RESTART=0/1, ORCH_WATCH=1, ORCH_SCAN_INTERVAL, ORCH_NODE_ARGS, ORCH_API_PORT (set 0 to disable)\n` +
`Interactive: press 'h' for health summary, 'q' to quit.\n`);
  process.exit(0);
}

// --------------- SERVICE COLOR UTILS ----------------
const SERVICE_COLORS = [31,32,33,34,35,36,91,92,93,94,95,96];
function colorFor(name) {
  let hash = 0; for (let i=0;i<name.length;i++) hash = (hash*31 + name.charCodeAt(i))|0;
  const code = SERVICE_COLORS[Math.abs(hash) % SERVICE_COLORS.length];
  return (s) => `\u001b[${code}m${s}\u001b[0m`;
}
const gray = s => `${C.gray}${s}${C.reset}`;
const dim = s => `${C.dim}${s}${C.reset}`;

// --------------- CONFIG + DISCOVERY ----------------
const root = process.cwd();
const servicesConfigPath = path.join(root,'services.yml');
let servicesConfig = { services: {} };
function loadServicesConfig() {
  if (yaml && fs.existsSync(servicesConfigPath)) {
    try { servicesConfig = yaml.load(fs.readFileSync(servicesConfigPath,'utf8')) || { services: {} }; }
    catch(e){ logLifecycle('Failed to parse services.yml: '+e.message,'WARN','yellow'); }
  }
  if (!servicesConfig.services) servicesConfig.services = {};
}
loadServicesConfig();

function discover() {
  const entries = fs.readdirSync(root, { withFileTypes: true });
  const auto = entries
    .filter(e => e.isDirectory())
    .map(e => e.name)
    .filter(name => !name.startsWith('.'));
  const fromConfig = Object.keys(servicesConfig.services);
  const combined = Array.from(new Set([...auto,...fromConfig]));
  return combined
    .filter(name => {
      if (opt.include.length && !opt.include.includes(name)) return false;
      if (opt.exclude.includes(name)) return false;
      return true;
    })
    .map(name => {
      const cfg = servicesConfig.services[name] || {};
      const dir = cfg.dir ? path.join(root,cfg.dir) : path.join(root,name);
      const script = cfg.script || 'index.js';
      const entry = path.join(dir, script);
      return {
        name,
        dir,
        entry,
        restart: cfg.restart !== undefined ? !!cfg.restart : opt.restart,
        delayMs: cfg.delayMs || 0,
        dependsOn: Array.isArray(cfg.dependsOn) ? cfg.dependsOn : [],
        env: cfg.env || {},
      };
    })
    .filter(svc => fs.existsSync(svc.entry));
}

function topoSort(services) {
  const map = new Map(services.map(s=>[s.name,s]));
  const visited = new Set();
  const temp = new Set();
  const result = [];
  function visit(n){
    if (visited.has(n)) return;
    if (temp.has(n)) throw new Error('Circular dependency involving '+n);
    temp.add(n);
    const svc = map.get(n);
    if (svc) {
      for (const dep of svc.dependsOn) if (map.has(dep)) visit(dep);
      result.push(svc);
    }
    temp.delete(n); visited.add(n);
  }
  for (const s of services) visit(s.name);
  const unique = [];
  const seen = new Set();
  for (const s of result) { if (!seen.has(s.name)) { unique.push(s); seen.add(s.name);} }
  return unique;
}

// --------------- PROCESS MANAGEMENT ----------------
const processes = new Map();
let shuttingDown = false;

function timestamp() {
  const d = new Date();
  return d.toISOString().split('T')[1].replace('Z','');
}

function logLifecycle(msg, label='INFO', color='cyan') {
  console.log(`${gray(timestamp())} ${tag(label,color)} ${dim('[orchestrator]')} ${msg}`);
}

function startService(svc) {
  if (processes.has(svc.name)) return;
  for (const dep of svc.dependsOn) {
    if (!processes.has(dep)) {
      logLifecycle(`Delaying ${svc.name} until dependency ${dep} starts`, 'INFO', 'cyan');
      setTimeout(()=>startService(svc), 500);
      return;
    }
  }
  const color = colorFor(svc.name);
  const args = [...opt.nodeArgs, svc.entry];
  const child = spawn(process.execPath, args, {
    cwd: svc.dir,
    env: { ...process.env, ...svc.env },
    stdio: ['ignore','pipe','pipe','ipc']
  });
  processes.set(svc.name, { proc: child, color, restarts: 0, started: Date.now(), meta: svc, lastAction: 'started', lastActionTime: Date.now() });
  logLifecycle(`Started ${svc.name} (pid ${child.pid})`, 'START', 'green');

  const aggState = { key: null, count: 0, lineLen: 0 };
  function flushAgg(force=false) {
    if (aggState.key && aggState.count>1) {
      process.stdout.write('\n');
    } else if (force && aggState.key && aggState.count===1) {
      process.stdout.write('\n');
    }
    aggState.key=null; aggState.count=0; aggState.lineLen=0;
  }
  function pipe(stream, type) {
    stream.setEncoding('utf8');
    stream.on('data', chunk => {
      if (opt.quiet) return;
      chunk.split(/\r?\n/).filter(Boolean).forEach(line => {
        const prefix = `${color(`[${svc.name}]`)} ${gray(timestamp())} ${type==='err'? '\u001b[31m!\u001b[0m ':''}`;
        const isServicesPoll = /GET \/api\/services 200 in \d+ms$/.test(line);
        if (isServicesPoll) {
            const key = line.replace(/ in \d+ms$/, '');
            if (aggState.key && aggState.key === key) {
              aggState.count++;
              const out = `${prefix}${key} [#${aggState.count}]`;
              const pad = aggState.lineLen > out.length ? ' '.repeat(aggState.lineLen - out.length) : '';
              aggState.lineLen = out.length;
              process.stdout.write(`\r${out}${pad}`);
              return;
            } else {
              if (aggState.key) flushAgg(true);
              aggState.key = key;
              aggState.count = 1;
              const out = `${prefix}${key}`;
              aggState.lineLen = out.length;
              process.stdout.write(out);
              return;
            }
        } else {
          if (aggState.key) flushAgg(true);
          console.log(`${prefix}${line}`);
        }
      });
    });
    stream.on('end', ()=>{ if (aggState.key) flushAgg(true); });
  }
  pipe(child.stdout,'out');
  pipe(child.stderr,'err');

  child.on('message', m => {
    if (!m || typeof m !== 'object') return;
    if (m.type === 'event') {
      const info = processes.get(svc.name);
      if (info) { info.lastAction = m.payload && m.payload.type || 'event'; info.lastActionTime = Date.now(); }
      logLifecycle(`${svc.name} event: ${JSON.stringify(m.payload).slice(0,200)}`, 'EVT', 'blue');
    }
  });

  child.on('exit', (code, signal) => {
    const info = processes.get(svc.name);
    if (!info) return;
  logLifecycle(`Exited ${svc.name} code=${code} signal=${signal}`, 'EXIT', 'yellow');
  const existing = processes.get(svc.name);
  if (existing) { existing.lastAction = 'exit'; existing.lastActionTime = Date.now(); }
  processes.delete(svc.name);
    if (!shuttingDown && svc.restart) {
      info.restarts += 1;
      const delay = Math.min(1000 * info.restarts, 5000) + (svc.delayMs||0);
      logLifecycle(`Restarting ${svc.name} in ${delay}ms (attempt ${info.restarts})`, 'RESTART', 'magenta');
      setTimeout(() => startService(svc), delay);
    }
  });
}

function scanAndStart() {
  const svcs = topoSort(discover());
  for (const svc of svcs) {
    if (svc.delayMs) {
      setTimeout(()=>startService(svc), svc.delayMs);
    } else {
      startService(svc);
    }
  }
  return svcs.map(s=>s.name);
}

// --------------- DRY RUN ----------------
if (opt.dryRun) {
  const svcs = discover();
  if (!svcs.length) {
    console.log('No services with index.js found.');
  } else {
    console.log('Services that would be started:');
    svcs.forEach(s => console.log(' - ' + s.name + ' -> ' + path.relative(root, s.entry)));
  }
  process.exit(0);
}

// --------------- STARTUP ----------------
const initial = scanAndStart();
if (!initial.length) {
  logLifecycle('No services discovered (directories with index.js).', 'WARN', 'yellow');
}
if (opt.watch) {
  setInterval(() => {
    if (shuttingDown) return;
  loadServicesConfig();
    const before = new Set(processes.keys());
    const now = new Set(scanAndStart());
    if (opt.include.length === 0) {
    }
    const newOnes = [...now].filter(n => !before.has(n));
  if (newOnes.length) logLifecycle(`New services started: ${newOnes.join(', ')}`, 'START', 'green');
  }, opt.interval * 1000).unref();
}

// --------------- GRACEFUL SHUTDOWN ----------------
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  logLifecycle('Shutting down...', 'INFO', 'cyan');
  const procs = [...processes.values()].map(v => v.proc);
  procs.forEach(p => {
    try { p.kill('SIGTERM'); } catch(_) {}
  });
  const timeout = setTimeout(() => {
    procs.forEach(p => { try { p.kill('SIGKILL'); } catch(_) {} });
    process.exit(0);
  }, 5000).unref();
  let remaining = procs.length;
  procs.forEach(p => p.on('exit', () => { remaining--; if (!remaining) { clearTimeout(timeout); process.exit(0); } }));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// --------------- HEALTH SUMMARY ----------------
function healthSummary() {
  const data = [...processes.entries()].map(([name, info]) => {
    const uptimeMs = Date.now() - info.started;
    const uptime = (uptimeMs/1000).toFixed(1)+'s';
    return `${info.color(name)} pid=${info.proc.pid} restarts=${info.restarts} uptime=${uptime}`;
  });
  if (!data.length) console.log(tag('INFO','cyan') + ' No running services.');
  else console.log(tag('INFO','cyan') + '\nServices:\n' + data.join('\n'));
}
process.on('SIGUSR1', healthSummary);

// --------------- INTERACTIVE INPUT ----------------
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on('data', buf => {
    const ch = buf.toString();
    if (ch === 'q' || ch === '\u0003') {
      shutdown();
    } else if (ch === 'h') {
      healthSummary();
    } else if (ch === ':') {
      process.stdout.write('\nCommand> ');
      let input='';
      const onData = d => {
        const s = d.toString();
        if (s === '\n' || s === '\r') { process.stdin.removeListener('data', onData); handleCommand(input.trim()); }
        else { input += s; }
      };
      process.stdin.on('data', onData);
    }
  });
}

function handleCommand(cmd) {
  if (!cmd) return;
  const [name, ...rest] = cmd.split(/\s+/);
  // Built-in commands
  const builtins = {
    help() {
      console.log('Commands: help, list, start <svc>, stop <svc>, restart <svc>, info <svc>' + (externalCommands.helpExtra? '\n'+externalCommands.helpExtra() : ''));
    },
    list() { console.log('Services:', [...processes.keys()].join(', ')); },
    start() {
      loadServicesConfig();
      const svcName = rest[0];
      const svc = discover().find(s=>s.name===svcName);
      if (!svc) console.log('Not found'); else startService(svc);
    },
    stop() { stopService(rest[0]); },
    restart() { stopService(rest[0], true); },
    info() {
      if (!rest[0]) { console.log('Specify service'); return; }
      const info = processes.get(rest[0]);
      if (!info) console.log('Not running'); else console.log(info.meta);
    }
  };
  if (builtins[name]) { builtins[name](); return; }
  if (externalCommands[name]) {
    const ctx = { reply: (m)=>console.log(m) };
    Promise.resolve(externalCommands[name](rest, ctx)).catch(e=>console.log('Command error:', e.message));
    return;
  }
  console.log('Unknown command');
}

function stopService(name, shouldRestart=false) {
  const info = processes.get(name);
  if (!info) { console.log('Service not running'); return; }
  info.lastAction = shouldRestart ? 'restart-request' : 'stop-request';
  info.lastActionTime = Date.now();
  info.proc.once('exit', () => { if (shouldRestart) setTimeout(()=>startService(info.meta), info.meta.delayMs||0); });
  info.proc.kill('SIGTERM');
}

// --------------- OPTIONAL HTTP API ---------------
if (opt.apiPort) {
  const server = http.createServer((req,res)=>{
    res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/services' && req.method==='GET') {
      res.writeHead(200,{ 'Content-Type':'application/json'});
      const list = [...processes.entries()].map(([n,i])=>({
        name:n,
        pid:i.proc.pid,
        restarts:i.restarts,
        uptime: Date.now()-i.started,
        lastAction: i.lastAction,
        lastActionTime: i.lastActionTime,
        dependsOn: i.meta.dependsOn,
  restart: i.meta.restart,
  hasConfig: fs.existsSync(path.join(i.meta.dir || path.join(root,n), 'config.yml'))
      }));
      // Add virtual service for CommandUtils (not a real process) so UI can show it
      if (externalCommands && Object.keys(externalCommands).length) {
        list.push({
          name: 'CommandUtils',
          pid: null,
          restarts: 0,
          uptime: 0,
          lastAction: 'loaded',
          lastActionTime: Date.now(),
          dependsOn: [],
          restart: false,
          hasConfig: false,
          virtual: true
        });
      }
      res.end(JSON.stringify(list));
      return;
    }
    if (url.pathname.startsWith('/restart/') && req.method==='POST') {
      const name = decodeURIComponent(url.pathname.split('/').pop());
      if (!processes.has(name)) { res.writeHead(404); res.end('Not running'); return; }
      stopService(name,true); res.writeHead(202); res.end('Restarting'); return;
    }
    if (url.pathname.startsWith('/config/')) {
      const name = decodeURIComponent(url.pathname.split('/').pop());
      const svcDir = path.join(root, name);
      const cfgPath = path.join(svcDir,'config.yml');
      if (req.method === 'GET') {
        if (!fs.existsSync(cfgPath)) { res.writeHead(404); res.end('No config'); return; }
        const text = fs.readFileSync(cfgPath,'utf8');
        res.writeHead(200,{ 'Content-Type':'text/yaml'});
        res.end(text); return;
      }
      if (req.method === 'PUT') {
        let body='';
        req.on('data',d=>{ body+=d; if (body.length>1_000_000) req.destroy(); });
        req.on('end',()=>{
          try {
            if (yaml) yaml.load(body);
            fs.writeFileSync(cfgPath, body, 'utf8');
            for (const [n,info] of processes.entries()) {
              if (n===name) { try { info.proc.kill('SIGHUP'); } catch(_) {} }
            }
            res.writeHead(200,{ 'Content-Type':'application/json'});
            res.end(JSON.stringify({ ok:true }));
          } catch(e){ res.writeHead(400); res.end('Invalid YAML: '+e.message); }
        });
        return;
      }
    }
    res.writeHead(404); res.end('Not found');
  });
  server.listen(opt.apiPort, ()=>logLifecycle(`HTTP API listening on ${opt.apiPort}`,'INFO','cyan'));
}

// --------------- SYSTEM INFO ----------------
function getPrimaryIPv4() {
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const info of ifs[name]) {
      if (info.family === 'IPv4' && !info.internal) return info.address;
    }
  }
  return '127.0.0.1';
}
const hostname = os.hostname();
let printedSystemInfo = false;
function printSystemInfo(extIp) {
  if (printedSystemInfo || opt.dryRun) return;
  printedSystemInfo = true;
  const ipLine = extIp || getPrimaryIPv4();
  console.log('\n' + tag('INFO','cyan') + ' System Information:');
  console.log(`  ${tag('INFO','cyan')} External IP: ${ipLine}${opt.port?':'+opt.port:''}`);
  console.log(`  ${tag('INFO','cyan')} Device Name: ${hostname}`);
  console.log('');
}

if (!opt.dryRun) {
  exec('curl -s ip.me', { timeout: 4000 }, (err, stdout) => {
    if (err) {
      logLifecycle('External IP lookup failed, using local interface.', 'WARN', 'yellow');
      printSystemInfo(null);
    } else {
      const out = (stdout||'').trim();
      printSystemInfo(out || null);
    }
  });
}

logLifecycle(`Orchestrator running. Services: ${initial.join(', ') || '(none)'}`, 'INFO', 'cyan');
logLifecycle(`PID ${process.pid}. Press 'h' for health, 'q' to quit.`, 'INFO', 'cyan');
setTimeout(()=>printSystemInfo(null), 5000).unref();