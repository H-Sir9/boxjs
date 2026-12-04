// Quantumult X 重写：自动抓取「中国移动 12月签到」凭证写入 BoxJs
// 抓三样：①业务 Cookie(含 QWHD_SESSION_TOKEN) ②appTokenLogin 完整URL(含 sid) ③appTokenLogin 请求体(含 jwtToken/token)
// BoxJs 的设置项 key 就是 $prefs 的 key，脚本读写同名 key 互通。
// 凭证全部自动写入，不写死在脚本里。

const KEY_COOKIE    = 'cmcc_qwhd_cookie';
const KEY_REFERER   = 'cmcc_qwhd_referer';
const KEY_LOGINURL  = 'cmcc_qwhd_loginurl';
const KEY_LOGINBODY = 'cmcc_qwhd_loginbody';

(function () {
  let url = '';
  let reqH = {};
  let reqBody = '';
  let respH = {};
  let respBody = '';

  if (typeof $request !== 'undefined' && $request) {
    url = $request.url || '';
    reqH = $request.headers || {};
    reqBody = $request.body || '';
  }
  if (typeof $response !== 'undefined' && $response) {
    respH = $response.headers || {};
    respBody = $response.body || '';
  }

  const set = (k, v) => {
    if (typeof $prefs !== 'undefined' && $prefs.setValueForKey) $prefs.setValueForKey(String(v), k);
  };
  const get = (k) => {
    if (typeof $prefs !== 'undefined' && $prefs.valueForKey) return String($prefs.valueForKey(k) || '');
    return '';
  };

  // 1) 抓 appTokenLogin：完整 URL（含 sid）+ 请求体（含 jwtToken/token）
  if (url.indexOf('/qwhdsso/appTokenLogin') >= 0 && reqBody) {
    set(KEY_LOGINURL, url);
    set(KEY_LOGINBODY, reqBody);
    $notify('📱 移动签到·登录凭证已捕获', 'sid / jwtToken / token 已写入 BoxJs', '签到脚本可据此自动续期，无需每天打开 APP');
  }

  // 2) 抓登录页 HTML 里的 sid（备用：仅当还没有 loginurl 时写入）
  if (url.indexOf('/qwhdsso/login') >= 0 && respBody) {
    const cur = get(KEY_LOGINURL);
    if (!cur) {
      const m = /QWHDSSOD[0-9A-Za-z]+/.exec(respBody);
      if (m) set(KEY_LOGINURL, 'https://wx.10086.cn/qwhdsso/appTokenLogin?sid=' + m[0]);
    }
  }

  // 3) 抓业务请求里的 Cookie（含 QWHD_SESSION_TOKEN）
  const cookie = reqH.Cookie || reqH.cookie || '';
  const ref = reqH.Referer || reqH.referer || '';

  // 4) 从响应 Set-Cookie 提取新签发的 QWHD_SESSION_TOKEN
  let tokenFromResp = '';
  const scRaw = respH['Set-Cookie'] || respH['set-cookie'] || [];
  const scList = Array.isArray(scRaw) ? scRaw : [scRaw];
  for (const sc of scList) {
    const m = /QWHD_SESSION_TOKEN=([^;,]+)/i.exec(String(sc));
    if (m) { tokenFromResp = m[1]; break; }
  }

  if (cookie && /QWHD_SESSION_TOKEN=([^;]+)/i.test(cookie) && !/你的/.test(cookie)) {
    set(KEY_COOKIE, cookie);
    if (ref) set(KEY_REFERER, ref);
    $notify('🔄 移动签到·Cookie已更新', 'QWHD_SESSION_TOKEN 已刷新', '已写入 BoxJs');
  } else if (tokenFromResp) {
    let base = get(KEY_COOKIE).replace(/QWHD_SESSION_TOKEN=[^;]*/i, '');
    const yxM = /(?:^|;\s*)yx=([^;]+)/i.exec(base);
    const yx = yxM ? '; yx=' + yxM[1].trim() : '';
    set(KEY_COOKIE, 'QWHD_SESSION_TOKEN=' + tokenFromResp + yx);
    $notify('🔄 移动签到·Token已续期', '新 session token 已写入', '来自登录回跳响应');
  }

  if (typeof $done !== 'undefined') $done({});
})();
