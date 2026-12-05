// 微信支付「每日礼券」自动领取 + 余额查询
// Quantumult X / BoxJs 脚本
// 接口来源：quantumult-x-2026-12-05-124242.har（本地抓包实测，非编造）
//   GET  /txbbs-mall/coupon/querydailygiftcoupons   查询今日可领礼券（含 exposure_token）
//   POST /txbbs-mall/coupon/claimdailygiftcoupon    领取礼券
//        body: {"coupon_id":2,"daily_gift_type":"DGCT_PLATFORM","expected_send_amount":4000,"exposure_token":"<query 返回>"}
//   GET  /txbbs-mall/cashoutfree/getbalance         查询余额
// 凭证不写死，全部读 BoxJs 设置项（由 QX 重写脚本 wxpay-cookie.js 写入）。
// 流程：query 拿 exposure_token → 逐张 claim → getbalance 查余额 → 通知。

const KEY_SESSION_TOKEN = 'wxpay_session_token';
const KEY_JSCODE        = 'wxpay_jscode';
const KEY_TRACK_ID      = 'wxpay_track_id';
const KEY_UA            = 'wxpay_user_agent';
const KEY_REFERER       = 'wxpay_referer';
const KEY_DRY           = 'wxpay_dryrun';

const ctx = init();
const { log, getdata, notify, done, request } = ctx;

const BASE = 'https://discount.wxpapp.wechatpay.cn';
const APPID = 'wxdb3c0e388702f785';
const DEFAULT_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.81(0x18005125) NetType/WIFI Language/zh_CN';
const DEFAULT_REFERER = 'https://servicewechat.com/wxdb3c0e388702f785/242/page-frame.html';

function boolVal(v, def) {
  if (v === undefined || v === null || v === '') return def;
  if (typeof v === 'boolean') return v;
  return /^(1|true|yes)$/i.test(String(v).trim());
}

function randomStr(len) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function buildHeaders(sessionToken, jscode, trackId, ua, referer, extra) {
  const headers = {
    'Content-Type': 'application/json',
    'session-token': sessionToken,
    'jscode': jscode,
    'X-Track-Id': trackId || ('TB' + randomStr(30)),
    'X-Appid': APPID,
    'X-Module-Name': 'mmpaytxbbsmp',
    'X-Page': 'pages/gift/index',
    'User-Agent': ua || DEFAULT_UA,
    'Referer': referer || DEFAULT_REFERER,
    'Accept-Encoding': 'gzip,compress,br,deflate'
  };
  if (extra) Object.assign(headers, extra);
  return headers;
}

async function api(method, path, bodyObj, headers) {
  const opts = { url: BASE + path, method: method, headers: headers };
  if (bodyObj !== undefined && bodyObj !== null) opts.body = JSON.stringify(bodyObj);
  const r = await request(opts);
  const status = r.status;
  if (status < 200 || status >= 300) throw new Error('HTTP ' + status + ': ' + String(r.body).slice(0, 120));
  try { return typeof r.body === 'string' ? JSON.parse(r.body) : r.body; }
  catch (e) { throw new Error('响应不是 JSON: ' + String(r.body).slice(0, 120)); }
}

function moneyFen(v) {
  const n = Number(v);
  if (!isFinite(n)) return String(v);
  return '¥' + (n / 100).toFixed(2);
}

(async () => {
  const title = '💚 微信支付礼券';
  const sessionToken = String(getdata(KEY_SESSION_TOKEN) || '');
  const jscode = String(getdata(KEY_JSCODE) || '');
  const trackId = String(getdata(KEY_TRACK_ID) || '');
  const ua = String(getdata(KEY_UA) || '');
  const referer = String(getdata(KEY_REFERER) || '');
  const dryRun = boolVal(getdata(KEY_DRY), false);
  const results = [];

  if (!sessionToken || sessionToken.length <= 20) {
    notify(title, '缺少 session-token', '请打开微信支付领好礼页，让 QX 重写自动抓取凭证');
    log('[中止] 无有效 session-token');
    return;
  }

  const hdrs = buildHeaders(sessionToken, jscode, trackId, ua, referer);
  log('开始每日礼券流程' + (dryRun ? '（DRY-RUN 只查询不领取）' : ''));

  // 1) 查询今日可领礼券
  let query;
  try {
    query = await api('GET', '/txbbs-mall/coupon/querydailygiftcoupons', null, hdrs);
    log('querydailygiftcoupons: ' + JSON.stringify(query).slice(0, 400));
  } catch (e) {
    notify(title, '礼券查询失败', e.message);
    log('query 异常：' + e.message);
    return;
  }
  if (!query || query.errcode !== 0) {
    notify(title, '礼券查询失败', 'errcode=' + (query && query.errcode) + '，请重新打开领好礼页刷新凭证');
    log('query errcode=' + (query && query.errcode));
    return;
  }

  const data = query.data || {};
  const items = data.coupon_items || [];
  const exposureToken = data.exposure_token || '';

  if (!items.length) {
    results.push('今日暂无可领每日礼券');
  } else {
    for (const item of items) {
      const info = item.coupon_info || {};
      const name = info.name || ('coupon_id=' + info.coupon_id);
      if (item.is_claimed === true) {
        results.push('✅ 已领取：' + name);
        continue;
      }
      if (dryRun) {
        results.push('DRY-RUN：可领 ' + name + '（' + moneyFen(info.face_value) + '）');
        continue;
      }
      if (!exposureToken) {
        results.push('⚠️ 缺少 exposure_token，未领取：' + name);
        continue;
      }
      const body = {
        coupon_id: info.coupon_id,
        daily_gift_type: item.daily_gift_type,
        expected_send_amount: info.face_value,
        exposure_token: exposureToken
      };
      const claimHdrs = buildHeaders(sessionToken, jscode, trackId, ua, referer, {
        'session-id': 'daily_reward-' + Date.now() + '-' + randomStr(9)
      });
      try {
        const r = await api('POST', '/txbbs-mall/coupon/claimdailygiftcoupon', body, claimHdrs);
        log('claimdailygiftcoupon: ' + JSON.stringify(r).slice(0, 300));
        if (r && r.errcode === 0 && r.data && r.data.coupon_item) {
          results.push('🎁 领取成功：' + name + '（' + moneyFen(info.face_value) + '）');
        } else {
          results.push('⚠️ 领取 ' + name + '：errcode=' + (r && r.errcode));
        }
      } catch (e) {
        results.push('⚠️ 领取 ' + name + ' 异常：' + e.message);
        log('claim 异常：' + e.message);
      }
      await sleep(500);
    }
  }

  // 2) 查询余额
  try {
    const bal = await api('GET', '/txbbs-mall/cashoutfree/getbalance', null, hdrs);
    log('getbalance: ' + JSON.stringify(bal).slice(0, 200));
    if (bal && bal.errcode === 0 && bal.data) {
      const d = bal.data;
      let line = '💰 余额 ' + moneyFen(d.balance) + '（' + d.balance + ' 分）';
      if (d.pending_balance && String(d.pending_balance) !== '0') {
        line += '，待入账 ' + moneyFen(d.pending_balance);
      }
      results.push(line);
    } else {
      results.push('余额查询：errcode=' + (bal && bal.errcode));
    }
  } catch (e) {
    results.push('余额查询异常：' + e.message);
    log('getbalance 异常：' + e.message);
  }

  notify(title, results[0] || '完成', results.join('\n').slice(0, 700));
  log('完成：' + results.join(' | '));
})()
  .catch((e) => {
    log('运行异常：' + (e && e.message ? e.message : String(e)));
    notify('💚 微信支付礼券', '运行异常', String(e && e.message ? e.message : e).slice(0, 300));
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
      const cb = (err, resp, data) => {
        if (err) return reject(err);
        resolve({ status: resp.status, body: data, headers: resp.headers || {} });
      };
      if (String(opts.method || 'GET').toUpperCase() === 'POST') $httpClient.post(opts, cb);
      else $httpClient.get(opts, cb);
    });
    return Promise.reject(new Error('未知运行环境（需 Quantumult X 或 Surge/Loon）'));
  };
  const done = (val) => { if (typeof $done !== 'undefined') $done(val || {}); };
  return { isQX, getdata, notify, log, request, done };
}
