// 中国移动APP「12月签到领奖」自动签到 + 凭证自动续期
// Quantumult X / BoxJs 脚本
// 接口来源：quantumult-x-2026-12-04-105637.har（本地抓包实测，非编造）
//   POST https://wx.10086.cn/qwhdsso/appTokenLogin?sid=<sid>   （重放登录，换发 session token）
//   POST https://wx.10086.cn/qwhdhub/api/mark/mark31/markstatus  （查签到/领奖状态）
//   POST https://wx.10086.cn/qwhdhub/api/mark/mark31/domark       （签到 body {"date":"YYYYMMDD"}）
//   POST https://wx.10086.cn/qwhdhub/api/mark/mark31/taskAward/<id> （领奖）
// 凭证不写死，全部读 BoxJs 设置项（由 QX 重写脚本写入）。
// 今日是否已签：看 markstatus.data.accumulateTaskInfo 中 id=310078 的 status（"1"=已签）。
// 领奖：看 id=310079(2签) 等的 status（"1"=已领，null 且 lackDay=null=可领）。

const KEY_COOKIE    = 'cmcc_qwhd_cookie';
const KEY_REFERER   = 'cmcc_qwhd_referer';
const KEY_LOGINURL  = 'cmcc_qwhd_loginurl';
const KEY_LOGINBODY = 'cmcc_qwhd_loginbody';
const KEY_CLAIM     = 'cmcc_qwhd_claim';
const KEY_DRY       = 'cmcc_qwhd_dryrun';

const ctx = init();
const { log, getdata, notify, done, request } = ctx;

const BASE = 'https://wx.10086.cn';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.8/CMCCIT';

function boolVal(v, def) {
  if (v === undefined || v === null || v === '') return def;
  if (typeof v === 'boolean') return v;
  return /^(1|true|yes)$/i.test(String(v).trim());
}

function bjDate() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

function getCookieValue(cookie, name) {
  const m = new RegExp('(?:^|;\\s*)' + name + '=([^;]*)').exec(cookie || '');
  return m ? m[1].trim() : '';
}

function setCookieValue(cookie, name, val) {
  const re = new RegExp('(' + name + '=)[^;]*', 'i');
  if (re.test(cookie)) return cookie.replace(re, '$1' + val);
  return cookie + '; ' + name + '=' + val;
}

// 通用 POST（业务接口 / 登录接口）
async function post(urlPath, bodyStr, cookie, referer, extraHeaders) {
  const headers = {
    'Content-Type': 'application/json;charset=UTF-8',
    'Cookie': cookie,
    'Origin': BASE,
    'Referer': referer,
    'User-Agent': UA,
    'Accept': '*/*',
    'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
    'x-requested-with': 'XMLHttpRequest',
    'login-check': '1'
  };
  if (extraHeaders) Object.assign(headers, extraHeaders);
  const opts = { url: BASE + urlPath, method: 'POST', headers: headers, body: bodyStr };
  const r = await request(opts);
  const status = r.status;
  if (status < 200 || status >= 300) throw new Error('HTTP ' + status + ': ' + String(r.body).slice(0, 120));
  try { return typeof r.body === 'string' ? JSON.parse(r.body) : r.body; }
  catch (e) { return { code: 'NON_JSON', raw: String(r.body).slice(0, 300) }; }
}

function parseResult(raw) {
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return null; }
}

// 从重定向响应头里提取新的 QWHD_SESSION_TOKEN
function extractTokenFromHeaders(headers) {
  if (!headers) return '';
  const pick = (k) => headers[k] || headers[k.toLowerCase()] || [];
  let list = pick('Set-Cookie');
  if (!Array.isArray(list)) list = [list];
  for (const sc of list) {
    const m = /QWHD_SESSION_TOKEN=([^;,]+)/i.exec(String(sc));
    if (m) return m[1];
  }
  return '';
}

// 重放 appTokenLogin：用长期凭证 jwtToken/token 换发新的 session token
async function renewLogin(loginUrl, loginBody, currentCookie, referer) {
  const u = new URL(loginUrl);
  const path = u.pathname + u.search;
  const res = await post(path, loginBody, currentCookie, referer, { 'Sec-Fetch-Site': 'same-origin' });
  log('renewLogin resp: ' + JSON.stringify(res).slice(0, 200));
  if (res && res.code === 'SUCCESS' && res.data && res.data.url) {
    // 访问回跳 URL，触发 Set-Cookie 签发新 session token
    const redirectUrl = res.data.url;
    const getOpts = { url: redirectUrl, method: 'GET', headers: { 'Cookie': currentCookie, 'User-Agent': UA, 'Referer': BASE + '/qwhdsso/login' } };
    const r = await request(getOpts);
    let token = extractTokenFromHeaders(r.headers);
    if (!token) {
      const m = /QWHD_SESSION_TOKEN=([^;,]+)/.exec(redirectUrl);
      if (m) token = m[1];
    }
    if (token) {
      const newCookie = setCookieValue(currentCookie, 'QWHD_SESSION_TOKEN', token);
      // 若返回了新的 jwt，滚动更新保存，延长可用期
      if (res.data.jwt) {
        try {
          const b = JSON.parse(loginBody);
          b.jwtToken = res.data.jwt;
          getdata.save(KEY_LOGINBODY, JSON.stringify(b));
        } catch (e) {}
      }
      return { ok: true, cookie: newCookie, token: token };
    }
  }
  return { ok: false };
}

(async () => {
  const title = '📱 移动签到';
  let cookie = String(getdata(KEY_COOKIE) || '');
  let referer = String(getdata(KEY_REFERER) || 'https://wx.10086.cn/qwhdhub/qwhdmark/1021122301');
  const loginUrl = String(getdata(KEY_LOGINURL) || '');
  const loginBody = String(getdata(KEY_LOGINBODY) || '');
  const claim = boolVal(getdata(KEY_CLAIM), true);
  const dryRun = boolVal(getdata(KEY_DRY), false);
  const results = [];

  if (!cookie || !/QWHD_SESSION_TOKEN=([^;]+)/i.test(cookie) || /你的/.test(cookie)) {
    notify(title, '缺少 Cookie', '请打开中国移动 APP 内的活动页，让重写自动抓取凭证');
    log('[中止] 无有效 Cookie');
    return;
  }

  const date = bjDate();
  log('开始签到，日期=' + date + (dryRun ? '（DRY-RUN）' : ''));

  // 0) 每次先尝试自动续期（用长期凭证换发新 session token）
  if (loginUrl && loginBody) {
    try {
      const renewed = await renewLogin(loginUrl, loginBody, cookie, referer);
      if (renewed.ok) {
        cookie = renewed.cookie;
        getdata.save(KEY_COOKIE, cookie);
        log('✅ 自动续期成功，新 session token=' + renewed.token.slice(0, 12) + '…');
        results.push('✅ 凭证自动续期成功');
      } else {
        log('⚠️ 自动续期失败，沿用现有 Cookie（可能已过期）');
      }
    } catch (e) {
      log('⚠️ 自动续期异常：' + e.message);
    }
  } else {
    log('ℹ️ 未抓到登录凭证（loginUrl/loginBody），跳过自动续期');
  }

  // 1) 查询签到状态
  let status;
  try {
    status = await post('/qwhdhub/api/mark/mark31/markstatus', '{}', cookie, referer);
    log('markstatus: ' + JSON.stringify(status).slice(0, 400));
  } catch (e) {
    notify(title, '状态查询失败', e.message);
    log('markstatus 异常：' + e.message);
    return;
  }
  if (!status || status.code !== 'SUCCESS') {
    notify(title, '状态查询失败', JSON.stringify(status).slice(0, 160));
    return;
  }

  const tasks = (status.data && status.data.accumulateTaskInfo) || [];
  const find = (id) => tasks.find((t) => String(t.id) === String(id));
  const signinTask = find('310078');   // 1签 = 今日签到标记
  const alreadySigned = signinTask && String(signinTask.status) === '1';

  if (alreadySigned) {
    results.push('✅ 今日已签到');
    log('今日已签到（id=310078 status=1）');
  } else if (dryRun) {
    results.push('DRY-RUN：今日未签到');
  } else {
    try {
      const r = await post('/qwhdhub/api/mark/mark31/domark', JSON.stringify({ date: date }), cookie, referer);
      log('domark: ' + JSON.stringify(r).slice(0, 300));
      const ok = r && (r.code === 'SUCCESS' || r.status === 'PRIZE_NO_CONFIG');
      results.push(ok ? '✅ 签到成功' : '签到失败：' + (r && (r.msg || r.code)));
    } catch (e) {
      results.push('签到异常：' + e.message);
      log('domark 异常：' + e.message);
    }
  }

  // 2) 领奖（从 markstatus 的 accumulateTaskInfo 判断哪些可领）
  if (!claim) {
    results.push('（已跳过领奖）');
  } else {
    const claimable = tasks.filter((t) => {
      const need = Number(t.num);
      const st = t.status;
      return t.taskType === 'accumulate' && need > 1 && (st === null || st === undefined) && (t.lackDay === null || t.lackDay === undefined);
    });
    log('可领任务数：' + claimable.length);
    if (claimable.length === 0) {
      results.push('（暂无可领奖励）');
    } else {
      for (const t of claimable) {
        const id = String(t.id);
        if (dryRun) { results.push('DRY-RUN：可领 ' + id); continue; }
        try {
          const r = await post('/qwhdhub/api/mark/mark31/taskAward/' + id, '{}', cookie, referer);
          const p = (r && r.data) || {};
          if (r && r.code === 'SUCCESS' && p.prizeName) {
            results.push('🎁 ' + p.prizeName);
            log('领奖 ' + id + ' → ' + p.prizeName);
          } else {
            results.push('领奖 ' + id + '：' + (r && (r.msg || r.code)));
          }
        } catch (e) {
          results.push('领奖 ' + id + ' 异常：' + e.message);
        }
        await sleep(400);
      }
    }
  }

  notify(title, results[0] || '完成', results.join('\n').slice(0, 700));
  log('完成：' + results.join(' | '));
})()
  .catch((e) => {
    log('运行异常：' + (e && e.message ? e.message : String(e)));
    notify('📱 移动签到', '运行异常', String(e && e.message ? e.message : e).slice(0, 300));
  })
  .finally(() => done());

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function init() {
  const isQX = () => typeof $task !== 'undefined';
  const isSurge = () => typeof $httpClient !== 'undefined' && typeof $loon === 'undefined';
  const getdata = (key) => {
    if (isQX() && typeof $prefs !== 'undefined') return $prefs.valueForKey(key);
    if (isSurge() && typeof $persistentStore !== 'undefined') return $persistentStore.read(key);
    return null;
  };
  getdata.save = (key, val) => {
    if (isQX() && typeof $prefs !== 'undefined') return $prefs.setValueForKey(val, key);
    if (isSurge() && typeof $persistentStore !== 'undefined') return $persistentStore.write(val, key);
  };
  const notify = (title, sub, body) => {
    if (isQX() && typeof $notify !== 'undefined') $notify(title, sub, body || '');
    else if (isSurge() && typeof $notification !== 'undefined') $notification.post(title, sub, body || '');
    else log(title + ' ' + sub + ' ' + (body || ''));
  };
  const log = (msg) => console.log(msg);
  const request = (opts) => {
    if (isQX()) return $task.fetch(opts).then((r) => ({ status: r.statusCode, body: r.body, headers: r.headers || {} }));
    if (isSurge()) return new Promise((resolve, reject) => {
      $httpClient.post(opts, (err, resp, data) => {
        if (err) return reject(err);
        resolve({ status: resp.status, body: data, headers: resp.headers || {} });
      });
    });
    return Promise.reject(new Error('未知运行环境（需 Quantumult X 或 Surge/Loon）'));
  };
  const done = (val) => { if (typeof $done !== 'undefined') $done(val || {}); };
  return { isQX, getdata, notify, log, request, done };
}
