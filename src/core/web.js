'use strict';
// Consultas a serviços públicos: raridade global, médias de tempo de jogo,
// Web API da Steam (com a chave do usuário) e versão mais recente no GitHub.
// Nada aqui envia dados da conta além do que cada chamada exige explicitamente.
const fs = require('fs');
const path = require('path');

const DAY = 24 * 3600 * 1000;

async function getJSON(url, timeoutMs) {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), timeoutMs || 15000);
  try {
    const response = await fetch(url, {
      signal: control.signal,
      headers: { 'user-agent': 'Playmarco', accept: 'application/json' },
    });
    if (!response.ok) return { status: response.status, data: null };
    return { status: response.status, data: await response.json() };
  } catch {
    return { status: 0, data: null };
  } finally {
    clearTimeout(timer);
  }
}

class Web {
  // dir: pasta de cache; offline desliga a rede (testes).
  constructor(dir, offline) {
    this.dir = dir;
    this.offline = !!offline;
  }
  cached(name, maxAge) {
    try {
      const file = path.join(this.dir, name);
      if (Date.now() - fs.statSync(file).mtimeMs > maxAge) return undefined;
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return undefined;
    }
  }
  store(name, data) {
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(path.join(this.dir, name), JSON.stringify(data));
    } catch {}
  }

  // Percentual global de jogadores com cada conquista: { ID: percentual }.
  async rarity(app) {
    const name = `rarity_${app}.json`;
    const hit = this.cached(name, DAY);
    if (hit !== undefined) return hit;
    if (this.offline) return null;
    const { data } = await getJSON(
      `https://api.steampowered.com/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v0002/?gameid=${app}`
    );
    const list = data && data.achievementpercentages && data.achievementpercentages.achievements;
    if (!Array.isArray(list)) return null;
    const out = {};
    for (const a of list) {
      const pct = Number(a.percent);
      if (a && typeof a.name === 'string' && Number.isFinite(pct)) out[a.name] = pct;
    }
    this.store(name, out);
    return out;
  }

  // Tempo médio e mediano de jogo dos donos, em segundos (dados públicos do SteamSpy).
  async playtime(app) {
    const name = `playtime_${app}.json`;
    const hit = this.cached(name, 7 * DAY);
    if (hit !== undefined) return hit;
    if (this.offline) return null;
    const { data } = await getJSON(`https://steamspy.com/api.php?request=appdetails&appid=${app}`);
    if (!data || Number(data.appid) !== Number(app)) return null;
    const out = {
      average: Math.max(0, Number(data.average_forever) || 0) * 60,
      median: Math.max(0, Number(data.median_forever) || 0) * 60,
    };
    this.store(name, out);
    return out;
  }

  // Última versão publicada: { version, url } ou null.
  async latestRelease() {
    if (this.offline) return null;
    const { data } = await getJSON('https://api.github.com/repos/thiagomiranda3/Playmarco/releases/latest');
    if (!data || typeof data.tag_name !== 'string') return null;
    const url = String(data.html_url || '');
    if (!url.startsWith('https://github.com/thiagomiranda3/Playmarco/')) return null;
    return { version: data.tag_name.replace(/^v/, ''), url };
  }

  // ---- Web API da Steam: exige a chave do usuário ----
  async api(pathname, key, params) {
    if (this.offline || !key) return { status: 0, data: null };
    const query = new URLSearchParams({ key, format: 'json', ...params });
    return getJSON(`https://api.steampowered.com/${pathname}/?${query}`);
  }

  // Aceita SteamID64, link do perfil ou nome personalizado. Devolve o SteamID64 ou null.
  async resolveProfile(text, key) {
    const raw = String(text || '').trim();
    const id = raw.match(/(7656119\d{10})/);
    if (id) return id[1];
    const vanity = (raw.match(/steamcommunity\.com\/id\/([^/?#]+)/) || [null, raw])[1];
    if (!/^[A-Za-z0-9_-]{2,64}$/.test(vanity)) return null;
    const { data } = await this.api('ISteamUser/ResolveVanityURL/v1', key, { vanityurl: vanity });
    const found = data && data.response && data.response.steamid;
    return /^7656119\d{10}$/.test(String(found)) ? String(found) : null;
  }

  // Conquistas obtidas por um perfil público: { name, earned: [ids] } ou { error }.
  async playerAchievements(id64, app, key) {
    const { status, data } = await this.api('ISteamUserStats/GetPlayerAchievements/v1', key, {
      steamid: id64,
      appid: String(app),
    });
    const stats = data && data.playerstats;
    if (!stats || !Array.isArray(stats.achievements)) {
      return { error: status === 403 || status === 401 ? 'f.private' : 'f.failed' };
    }
    let name = id64;
    const who = await this.api('ISteamUser/GetPlayerSummaries/v2', key, { steamids: id64 });
    const player = who.data && who.data.response && (who.data.response.players || [])[0];
    if (player && typeof player.personaname === 'string') name = player.personaname.slice(0, 60);
    return {
      name,
      earned: stats.achievements.filter((a) => a.achieved === 1).map((a) => String(a.apiname)),
    };
  }

  // Jogos da conta: [{ id, name }] ou null.
  async ownedGames(id64, key) {
    const { data } = await this.api('IPlayerService/GetOwnedGames/v1', key, {
      steamid: id64,
      include_appinfo: '1',
      include_played_free_games: '1',
    });
    const games = data && data.response && data.response.games;
    if (!Array.isArray(games)) return null;
    return games
      .filter((g) => Number.isInteger(g.appid) && g.appid > 0)
      .map((g) => ({ id: g.appid, name: String(g.name || `AppID ${g.appid}`).slice(0, 200) }));
  }
}

// Compara versões no formato 1.2.3. Devolve true se `a` é mais nova que `b`.
function newer(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  }
  return false;
}

module.exports = { Web, newer };
