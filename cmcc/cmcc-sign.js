// 中国移动「和伙伴」每日签到 —— Quantumult X / BoxJs 版
// 接口来源：quantumult-x-2026-12-04-105637.har
//   POST /qwhdhub/api/mark/mark31/markstatus         查询签到状态
//   POST /qwhdhub/api/mark/mark31/domark             执行签到 {"date":"YYYYMMDD"}
//   POST /qwhdhub/api/mark/mark31/myTaskInfo         查询累计签到任务
//   POST /qwhdhub/api/mark/mark31/taskAward/<id>     领取累计奖励 {}
//
// 凭据（Cookie / Referer）在 BoxJs 面板里填写，保存在本机，不写进脚本。
// 仓库里只放脚本，绝不提交 Cookie。

const KEY_COOKIE = 'cmcc_qwhd_cookie';
const KEY_REFERER = 'cmcc_qwhd_referer';
const KEY_CLAIM = 'cmcc_qwhd_claim';
const KEY_DRY = 'cmcc_qwhd_dryrun';

const ctx = init();
const { log, getdata, notify, done } = ctx;

const cookie = String(getdata(KEY_COOKIE) || '');
const referer = String(getdata(KEY_REFERER) || 'https://wx.10086.cn/qwhdhub/qwhdmark/1021122301');
const claim = boolVal(getdata(KEY_CLAIM), true);
const dryRun = boolVal(getdata(KEY_DRY), false);

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.8/CMCCIT';
const BASE = 'https://wx.10086.cn';

function boolVal(v, def) {
  if (v === undefined || v === null || v === '') return def;
  if (typeof v === 'boolean') return v;
  return /^(1|true|yes)$/i.test(String(v).trim());
}

function bjDate() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 10).replace(/-/g, '');
}

async function post(api, body) {
  const url = `${BASE}/qwhdhub/api/mark/${api}`;
  const opts = {
    url,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json;charset=UTF-8',
      'Cookie': cookie,
      'Origin': BASE,
      'Referer': referer,
      'User-Agent': UA,
      'Accept': '*/*',
      'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
      'x-requested-with': 'XMLHttpRequest',
      'login-check': '1'
    },
    body: JSON.stringify(body)
  };
  const r = await ctx.request(opts);
  if (r.status < 200 || r.status >= 300) throw new Error(`HTTP ${r.status}: ${String(r.body).slice(0, 120)}`);
  try { return JSON.parse(r.body); } catch (e) { return { code: 'NON_JSON', raw: String(r.body).slice(0, 300) }; }
}

function parseResult(raw) {
  try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return null; }
}

!(async () => {
  const title = '移动和伙伴签到';
  if (!/QWHD_SESSION_TOKEN=([^;]+)/i.test(cookie) || /<填你的|SESSION_TOKEN=你的/.test(cookie)) {
    notify(title, '未配置凭据', '请在 BoxJs 的 Cookie 设置项里填入新抓到的 QWHD_SESSION_TOKEN');
    log('[错误] 未配置有效 Cookie');
    return;
  }

  const date = bjDate();
  log(`开始签到，北京时间日期 ${date}${dryRun ? '（DRY-RUN 只查询）' : ''}`);
  const results = [];

  // 1. 查询签到状态
  let status;
  try {
    status = await post('mark31/markstatus', {});
    log('markstatus: ' + JSON.stringify(status));
  } catch (e) {
    notify(title, '失败：状态查询出错', e.message);
    log('状态查询出错: ' + e.message);
    return;
  }
  if (status.code !== 'SUCCESS') {
    notify(title, '失败：凭据可能过期', JSON.stringify(status).slice(0, 160));
    return;
  }
  const st = status.data && status.data.status;
  if (String(st) === '1' || st === true) {
    results.push('今日已签到');
    log('今日已签到，跳过签到动作');
  } else if (dryRun) {
    results.push('DRY-RUN：未提交签到');
  } else {
    try {
      const r = await post('mark31/domark', { date });
      log('domark: ' + JSON.stringify(r));
      results.push(r.status === 'PRIZE_NO_CONFIG' ? '签到成功（当天未配奖品）' : `签到：${r.msg || r.code}`);
    } catch (e) {
      results.push('签到出错：' + e.message);
      log('签到出错: ' + e.message);
    }
  }

  // 2. 领奖
  if (!claim) {
    results.push('未开启领奖');
  } else {
    let info;
    try {
      info = dryRun ? await post('mark31/myTaskInfo', {}) : await post('mark31/myTaskInfo', {});
      const list = (info.data && info.data.accumulateTaskInfo) || [];
      log(`累计任务 ${list.length} 个`);
      const canClaim = list.filter(t => String(t.status) === '1').map(t => String(t.id));
      if (canClaim.length === 0) {
        results.push('暂无可领奖励');
      } else {
        log('待领取: ' + canClaim.join(', '));
        for (const id of canClaim) {
          if (dryRun) { results.push(`DRY-RUN：跳过领取 ${id}`); continue; }
          try {
            const r = await post(`mark31/taskAward/${id}`, {});
            const p = r.data || {};
            if (r.code === 'SUCCESS' && p.prizeName) {
              results.push(`已领：${p.prizeName}`);
              log(`任务 ${id} → ${p.prizeName}`);
            } else {
              results.push(`任务 ${id}：${r.msg || r.code}`);
              log(`任务 ${id}: ${JSON.stringify(r)}`);
            }
          } catch (e) {
            results.push(`任务 ${id} 出错：${e.message}`);
          }
          await sleep(500);
        }
      }
    } catch (e) {
      results.push('任务查询出错：' + e.message);
      log('任务查询出错: ' + e.message);
    }
  }

  const detail = results.join('\n');
  notify(title, results[0] || '完成', detail.slice(0, 700));
  log('完成: ' + detail);
})()
  .catch(e => {
    log('未捕获错误: ' + (e && e.message ? e.message : String(e)));
    notify('移动和伙伴签到', '运行异常', String(e && e.message ? e.message : e).slice(0, 300));
  })
  .finally(() => done());

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function init() {
  const isQX = () => typeof $task !== 'undefined';
  const isSurge = () => typeof $httpClient !== 'undefined' && typeof $loon === 'undefined';
  const getdata = key => {
    if (isQX() && typeof $prefs !== 'undefined') return $prefs.valueForKey(key);
    if (isSurge()) return $persistentStore.read(key);
    return null;
  };
  const notify = (title, sub, body) => {
    if (isQX() && typeof $notify !== 'undefined') $notify(title, sub, body || '');
    else if (isSurge()) $notification.post(title, sub, body || '');
    else log(`${title} ${sub} ${body || ''}`);
  };
  const log = msg => console.log(msg);
  const request = opts => {
    if (isQX()) {
      return $task.fetch(opts).then(resp => ({
        status: resp.statusCode,
        body: resp.body,
        headers: resp.headers || {}
      }));
    }
    if (isSurge()) {
      return new Promise((resolve, reject) => {
        $httpClient.post(opts, (err, resp, data) => {
          if (err) return reject(err);
          resolve({ status: resp.status, body: data, headers: resp.headers || {} });
        });
      });
    }
    return Promise.reject(new Error('未识别的运行环境（需要 Quantumult X 或 Surge/Loon）'));
  };
  const done = (val = {}) => {
    if (typeof $done !== 'undefined') $done(val);
  };
  return { isQX, getdata, notify, log, request, done };
}
