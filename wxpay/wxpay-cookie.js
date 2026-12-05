// Quantumult X 重写：自动抓取「微信支付每日礼券」请求头写入 BoxJs
// 抓 5 样：session-token（鉴权）、jscode、X-Track-Id、User-Agent、Referer
// 接口来源：quantumult-x-2026-12-05-124242.har（本地抓包实测，非编造）
//   GET  https://discount.wxpapp.wechatpay.cn/txbbs-mall/coupon/querydailygiftcoupons
//   POST https://discount.wxpapp.wechatpay.cn/txbbs-mall/coupon/claimdailygiftcoupon
//   GET  https://discount.wxpapp.wechatpay.cn/txbbs-mall/cashoutfree/getbalance
// BoxJs 的设置项 key 就是 $prefs 的 key，脚本读写同名 key 互通。
// 凭证全部自动写入，不写死在脚本里。

const KEY_SESSION_TOKEN = 'wxpay_session_token';
const KEY_JSCODE        = 'wxpay_jscode';
const KEY_TRACK_ID      = 'wxpay_track_id';
const KEY_UA            = 'wxpay_user_agent';
const KEY_REFERER       = 'wxpay_referer';

(function () {
  let url = '';
  let reqH = {};

  if (typeof $request !== 'undefined' && $request) {
    url = $request.url || '';
    reqH = $request.headers || {};
  }

  const set = (k, v) => {
    if (v && typeof $prefs !== 'undefined' && $prefs.setValueForKey) $prefs.setValueForKey(String(v), k);
  };
  const get = (k) => {
    if (typeof $prefs !== 'undefined' && $prefs.valueForKey) return String($prefs.valueForKey(k) || '');
    return '';
  };
  // QX 请求头键名大小写不固定，做大小写不敏感读取
  const getHeader = (name) => {
    if (!reqH) return '';
    const lower = name.toLowerCase();
    for (const k in reqH) {
      if (k.toLowerCase() === lower) {
        const v = reqH[k];
        return Array.isArray(v) ? v.join('; ') : String(v || '');
      }
    }
    return '';
  };

  // 只抓微信支付立减金相关接口，避免误抓其它请求头
  const hit = /discount\.wxpapp\.wechatpay\.cn\/txbbs-/.test(url);
  if (!hit) {
    if (typeof $done !== 'undefined') $done({});
    return;
  }

  const sessionToken = getHeader('session-token');
  const jscode = getHeader('jscode');
  const trackId = getHeader('X-Track-Id');
  const ua = getHeader('User-Agent');
  const referer = getHeader('Referer');

  const oldToken = get(KEY_SESSION_TOKEN);
  const tokenChanged = sessionToken && sessionToken !== oldToken;

  if (sessionToken && sessionToken.length > 20) set(KEY_SESSION_TOKEN, sessionToken);
  if (jscode) set(KEY_JSCODE, jscode);
  if (trackId) set(KEY_TRACK_ID, trackId);
  if (ua) set(KEY_UA, ua);
  if (referer) set(KEY_REFERER, referer);

  if (tokenChanged && typeof $notify !== 'undefined') {
    $notify('💚 微信支付礼券·凭证已捕获', 'session-token 已写入 BoxJs', '自动领取脚本可直接运行');
  }

  if (typeof $done !== 'undefined') $done({});
})();
