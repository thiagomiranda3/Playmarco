'use strict';
// Controle remoto: uma página simples na rede local para acompanhar e pausar sessões.
// Desligado por padrão. Exige senha; o tráfego é HTTP puro, então só serve para redes de confiança.
const http = require('http');
const os = require('os');
const crypto = require('crypto');

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Playmarco</title><style>
body{margin:0;background:#10141a;color:#fff;font:15px -apple-system,Segoe UI,Roboto,sans-serif}
main{max-width:520px;margin:0 auto;padding:18px}h1{font-size:20px;margin:6px 0 14px}
.card{background:#171c23;border-radius:12px;padding:14px;margin:10px 0}
.row{display:flex;align-items:center;gap:10px}.grow{flex:1;min-width:0}
.name{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.muted{color:#a6b3c4;font-size:13px}.bar{height:4px;border-radius:2px;background:#ffffff17;margin-top:9px;overflow:hidden}
.bar div{height:100%;background:#61e0c7}
button{font:inherit;border:0;border-radius:9px;padding:9px 14px;background:#ffffff1c;color:#fff}
button.main{background:#61e0c7;color:#10141a;font-weight:600;width:100%;padding:12px}
input{font:inherit;width:100%;box-sizing:border-box;padding:11px;border-radius:9px;border:1px solid #ffffff24;background:#ffffff14;color:#fff;margin:8px 0}
#err{color:#ff9f0a;min-height:20px}
</style></head><body><main>
<h1>Playmarco</h1>
<div id="login" hidden><input id="pw" type="password" autocomplete="current-password"><button class="main" id="go">OK</button><div id="err"></div></div>
<div id="app" hidden><div class="card row"><div class="grow"><div id="status" class="name"></div><div id="hold" class="muted"></div></div><button id="toggle"></button></div><div id="list"></div></div>
</main><script>
const $=(i)=>document.getElementById(i);let T={};
const fmt=(s)=>{const m=Math.floor(Math.max(0,s)/60);return Math.floor(m/60)+' h '+(m%60)+' min'};
async function call(path,body){const r=await fetch(path,{method:body?'POST':'GET',headers:{'content-type':'application/json'},body:body?JSON.stringify(body):undefined});if(r.status===401)return null;return r.json()}
function show(st){$('login').hidden=!!st;$('app').hidden=!st;if(!st)return;T=st.text;
$('status').textContent=st.steam?T.steamOpen:T.steamClosed;$('hold').textContent=st.hold||(st.running+' '+T.sessions);
$('toggle').textContent=st.suspended?T.resume:T.pauseAll;$('toggle').onclick=()=>act(st.suspended?'resume':'suspend');
const list=$('list');list.textContent='';
for(const g of st.games){const c=document.createElement('div');c.className='card';
const row=document.createElement('div');row.className='row';const info=document.createElement('div');info.className='grow';
const n=document.createElement('div');n.className='name';n.textContent=g.name;const d=document.createElement('div');d.className='muted';
d.textContent=fmt(g.time)+(g.goal?' / '+fmt(g.goal):'')+(g.state?' \\u2022 '+g.state:'');info.append(n,d);row.append(info);
if(g.queued||g.canStart){const b=document.createElement('button');b.textContent=g.queued?T.pause:T.start;b.onclick=()=>act(g.queued?'pause':'start',g.id);row.append(b)}
c.append(row);if(g.goal){const bar=document.createElement('div');bar.className='bar';const f=document.createElement('div');f.style.width=Math.min(100,100*g.time/g.goal)+'%';bar.append(f);c.append(bar)}
list.append(c)}}
async function refresh(){show(await call('/api/state'))}
async function act(name,id){show(await call('/api/action',{name,id}))}
$('go').onclick=async()=>{const r=await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({password:$('pw').value})});
if(r.ok){$('pw').value='';refresh()}else{$('err').textContent=r.status===429?'\\u23f3':'\\u2717'}};
$('pw').addEventListener('keydown',(e)=>{if(e.key==='Enter')$('go').click()});
refresh();setInterval(refresh,3000);
</script></body></html>`;

class Remote {
  // options: getState() -> objeto para a página, act(name, id), onError(code)
  constructor(options) {
    this.getState = options.getState;
    this.act = options.act;
    this.server = null;
    this.tokens = new Set();
    this.failures = 0;
    this.lockedUntil = 0;
    this.password = '';
    this.port = 0;
  }
  // Liga, desliga ou reinicia conforme a configuração. Devolve '' ou o código do erro.
  async apply(enabled, port, password) {
    const same = this.server && port === this.port && password === this.password;
    if (enabled && same) return '';
    await this.stop();
    if (!enabled) return '';
    if (String(password).length < 8) return 'r.weak';
    this.password = String(password);
    this.port = port;
    this.tokens.clear();
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => this.handle(req, res));
      server.on('error', () => {
        this.server = null;
        resolve('r.port');
      });
      server.maxConnections = 32;
      server.requestTimeout = 10000;
      server.headersTimeout = 10000;
      server.listen(port, '0.0.0.0', () => {
        this.server = server;
        resolve('');
      });
    });
  }
  stop() {
    return new Promise((resolve) => {
      if (!this.server) return resolve();
      const s = this.server;
      this.server = null;
      s.close(() => resolve());
      if (s.closeAllConnections) s.closeAllConnections();
      return undefined;
    });
  }
  // Endereços pelos quais este computador pode ser chamado: só eles são aceitos no Host,
  // o que impede que um site externo aponte um nome próprio para cá (DNS rebinding).
  hosts() {
    const list = ['localhost', '127.0.0.1'];
    for (const group of Object.values(os.networkInterfaces())) {
      for (const a of group || []) if (a.family === 'IPv4') list.push(a.address);
    }
    return new Set(list.map((h) => `${h}:${this.port}`));
  }
  authorized(req) {
    const m = String(req.headers.cookie || '').match(/(?:^|;\s*)pm=([a-f0-9]{48})/);
    return !!m && this.tokens.has(m[1]);
  }
  send(res, status, body, headers) {
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, {
      'content-type': typeof body === 'string' ? 'text/html; charset=utf-8' : 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      ...headers,
    });
    res.end(data);
  }
  body(req) {
    return new Promise((resolve) => {
      let text = '';
      req.on('data', (chunk) => {
        text += chunk;
        if (text.length > 4096) req.destroy();
      });
      req.on('end', () => {
        try {
          resolve(JSON.parse(text || '{}'));
        } catch {
          resolve({});
        }
      });
      req.on('error', () => resolve({}));
    });
  }
  async handle(req, res) {
    try {
      const url = (req.url || '/').split('?')[0];
      const allowed = this.hosts();
      if (!allowed.has(String(req.headers.host || '').toLowerCase())) return this.send(res, 403, { error: 'host' });
      // Pedidos de escrita só valem quando vêm da própria página (bloqueia sites de terceiros).
      if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (origin && !(origin.startsWith('http://') && allowed.has(origin.slice(7).toLowerCase()))) {
          return this.send(res, 403, { error: 'origin' });
        }
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) {
          return this.send(res, 415, { error: 'type' });
        }
      }
      if (req.method === 'GET' && url === '/') return this.send(res, 200, PAGE);
      if (req.method === 'POST' && url === '/api/login') {
        const data = await this.body(req);
        // Sem nenhum await entre conferir o bloqueio, comparar a senha e contar a falha.
        if (Date.now() < this.lockedUntil) return this.send(res, 429, { error: 'wait' });
        const given = crypto.createHash('sha256').update(String(data.password || '')).digest();
        const real = crypto.createHash('sha256').update(this.password).digest();
        if (!crypto.timingSafeEqual(given, real)) {
          this.failures += 1;
          if (this.failures >= 5) {
            this.failures = 0;
            this.lockedUntil = Date.now() + 60000;
          }
          return this.send(res, 401, { error: 'password' });
        }
        this.failures = 0;
        const token = crypto.randomBytes(24).toString('hex');
        this.tokens.add(token);
        if (this.tokens.size > 20) this.tokens.delete(this.tokens.values().next().value);
        return this.send(res, 200, { ok: true }, { 'set-cookie': `pm=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400` });
      }
      if (!this.authorized(req)) return this.send(res, 401, { error: 'login' });
      if (req.method === 'GET' && url === '/api/state') return this.send(res, 200, this.getState());
      if (req.method === 'POST' && url === '/api/action') {
        const data = await this.body(req);
        const id = Number.isInteger(data.id) ? data.id : 0;
        if (['suspend', 'resume', 'pause', 'start'].includes(data.name)) await this.act(data.name, id);
        return this.send(res, 200, this.getState());
      }
      return this.send(res, 404, { error: 'not found' });
    } catch {
      return this.send(res, 500, { error: 'server' });
    }
  }
}

module.exports = { Remote };
