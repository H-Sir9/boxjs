// Quantumult X 重写脚本：自动抓取和伙伴 Cookie / Token 并写入 BoxJs
// 原理：BoxJs 的设置项本质就是 QX 的 $prefs，key 相同即可互通。
// 抓到后写入 cmcc_qwhd_cookie，BoxJs 面板刷新即可看到。

const KEY_COOKIE = 'cmcc_qwhd_cookie';
const KEY_REFERER = 'cmcc_qwhd_referer';

(function () {
  let cookie = '';
  let referer = '';

  // 1) 从请求头抓完整 Cookie（App 实际在用的，最可靠）
  if (typeof $request !== 'undefined' && $request && $request.headers) {
    const h = $request.headers;
    cookie = h.Cookie || h.cookie || '';
    referer = h.Referer || h.referer || '';
  }

  // 2) 从响应头 Set-Cookie 抓新签发的 token（登录回跳时）
  let tokenFromResp = '';
  if (typeof $response !== 'undefined' && $response && $response.headers) {
    const h = $response.headers;
    const scRaw = h['Set-Cookie'] || h['set-cookie'] || [];
    const scList = Array.isArray(scRaw) ? scRaw : [scRaw];
    for (const sc of scList) {
      const m = /QWHD_SESSION_TOKEN=([^;,\s]+)/i.exec(String(sc));
      if (m) { tokenFromResp = m[1]; break; }
    }
  }

  const hasToken = /QWHD_SESSION_TOKEN=([^;]+)/i;

  if (cookie && hasToken.test(cookie)) {
    // 请求头里已有完整 Cookie，直接覆盖
    $prefs.setValueForKey(cookie, KEY_COOKIE);
    if (referer) $prefs.setValueForKey(referer, KEY_REFERER);
    $notify('移动签到', 'Cookie 已自动更新', '已抓取完整 Cookie 并写入 BoxJs');
  } else if (tokenFromResp) {
    // 只有响应里的新 token，拼一个最小可用 Cookie
    const yxM = /(?:^|;\s*)yx=([^;]+)/.exec(cookie || '');
    const yx = yxM ? yxM[1] : '';
    const minCookie = `QWHD_SESSION_TOKEN=${tokenFromResp}${yx ? '; yx=' + yx : ''}`;
    $prefs.setValueForKey(minCookie, KEY_COOKIE);
    $notify('移动签到', 'Token 已自动更新', '从响应抓到新 token 并写入 BoxJs');
  }

  $done({});
})();
