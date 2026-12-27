// ==UserScript==
// @name         全球货币 → 人民币（实时汇率）
// @name:en      Global Currency → CNY (Live Rates)
// @namespace    https://github.com/currency-to-cny
// @version      1.1.0
// @description  自动识别网页中显示的各国货币金额，按最新汇率换算为人民币（¥）。支持 160+ 法定货币与主流加密货币、动态加载内容、一键还原原文。
// @author       k
// @match        *://*/*
// @match        file:///*
// @run-at       document-idle
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @connect      open.er-api.com
// @connect      cdn.jsdelivr.net
// @connect      latest.currency-api.pages.dev
// @connect      api.frankfurter.dev
// ==/UserScript==

(function () {
  'use strict';

  /* ============================================================
   * CORE START — 纯逻辑（金额解析 / 货币识别 / 换算 / 格式化）
   * 不依赖 DOM，可在 Node 中单独测试
   * ============================================================ */
  const CORE = (() => {
    const YEN_SYM = '__YEN__';
    const THREE_DEC = new Set(['KWD', 'BHD', 'OMR', 'JOD', 'TND', 'LYD', 'IQD']);

    const PREFIX_SYMBOLS = [
      ['US$', 'USD'], ['USD$', 'USD'], ['U.S.$', 'USD'], ['CAD$', 'CAD'], ['CA$', 'CAD'], ['C$', 'CAD'],
      ['AUD$', 'AUD'], ['AU$', 'AUD'], ['A$', 'AUD'], ['NZD$', 'NZD'], ['NZ$', 'NZD'], ['HKD$', 'HKD'],
      ['HK$', 'HKD'], ['TWD$', 'TWD'], ['NT$', 'TWD'], ['SGD$', 'SGD'], ['SG$', 'SGD'], ['S$', 'SGD'],
      ['MX$', 'MXN'], ['R$', 'BRL'], ['RD$', 'DOP'], ['TT$', 'TTD'], ['J$', 'JMD'], ['ARS$', 'ARS'],
      ['CLP$', 'CLP'], ['COP$', 'COP'], ['CN¥', 'CNY'], ['CN￥', 'CNY'], ['JP¥', 'JPY'], ['JP￥', 'JPY'],
      ['RMB¥', 'CNY'], ['$', 'USD'], ['＄', 'USD'], ['€', 'EUR'], ['£', 'GBP'], ['¥', YEN_SYM], ['￥', YEN_SYM],
      ['₩', 'KRW'], ['₹', 'INR'], ['₽', 'RUB'], ['₺', 'TRY'], ['₴', 'UAH'], ['₪', 'ILS'], ['₫', 'VND'],
      ['฿', 'THB'], ['₱', 'PHP'], ['₦', 'NGN'], ['₵', 'GHS'], ['₡', 'CRC'], ['₲', 'PYG'], ['₸', 'KZT'],
      ['₾', 'GEL'], ['₼', 'AZN'], ['₭', 'LAK'], ['₮', 'MNT'], ['៛', 'KHR'], ['zł', 'PLN'], ['Kč', 'CZK'],
      ['Ft', 'HUF'], ['lei', 'RON'], ['лв', 'BGN'], ['din', 'RSD'], ['ден', 'MKD'], ['RM', 'MYR'],
      ['Rp', 'IDR'], ['Rs.', 'INR'], ['Rs', 'INR'], ['S/', 'PEN'],
    ];

    const SUFFIX_SYMBOLS = [
      ['US$', 'USD'], ['$US', 'USD'], ['$SG', 'SGD'], ['$AU', 'AUD'], ['$CA', 'CAD'], ['$HK', 'HKD'],
      ['$NZ', 'NZD'], ['$MX', 'MXN'], ['£GB', 'GBP'], ['HK$', 'HKD'], ['NT$', 'TWD'], ['AU$', 'AUD'],
      ['CA$', 'CAD'], ['€', 'EUR'], ['£', 'GBP'], ['$', 'USD'], ['¥', YEN_SYM], ['￥', YEN_SYM],
      ['₩', 'KRW'], ['₹', 'INR'], ['₽', 'RUB'], ['₺', 'TRY'], ['₴', 'UAH'], ['₪', 'ILS'], ['₫', 'VND'],
      ['฿', 'THB'], ['₱', 'PHP'], ['₦', 'NGN'], ['zł', 'PLN'], ['Kč', 'CZK'], ['Ft', 'HUF'], ['лв', 'BGN'],
    ];

    // 中文 / 东亚货币名称后缀
    const ASIA_NAMES = [
      ['澳大利亚元', 'AUD'], ['加拿大元', 'CAD'], ['新西兰元', 'NZD'], ['新加坡元', 'SGD'], ['新加坡币', 'SGD'],
      ['瑞士法郎', 'CHF'], ['俄罗斯卢布', 'RUB'], ['乌克兰格里夫纳', 'UAH'], ['土耳其里拉', 'TRY'],
      ['瑞典克朗', 'SEK'], ['挪威克朗', 'NOK'], ['丹麦克朗', 'DKK'], ['冰岛克朗', 'ISK'], ['捷克克朗', 'CZK'],
      ['波兰兹罗提', 'PLN'], ['匈牙利福林', 'HUF'], ['罗马尼亚列伊', 'RON'], ['保加利亚列弗', 'BGN'],
      ['塞尔维亚第纳尔', 'RSD'], ['印度卢比', 'INR'], ['巴基斯坦卢比', 'PKR'], ['孟加拉塔卡', 'BDT'],
      ['斯里兰卡卢比', 'LKR'], ['尼泊尔卢比', 'NPR'], ['印度尼西亚盾', 'IDR'], ['印尼盾', 'IDR'], ['印尼卢比', 'IDR'],
      ['马来西亚林吉特', 'MYR'], ['菲律宾比索', 'PHP'], ['越南盾', 'VND'], ['泰铢', 'THB'], ['韩元', 'KRW'],
      ['韩币', 'KRW'], ['韩圆', 'KRW'], ['日元', 'JPY'], ['日圆', 'JPY'], ['日币', 'JPY'],
      ['阿联酋迪拉姆', 'AED'], ['沙特里亚尔', 'SAR'], ['卡塔尔里亚尔', 'QAR'], ['科威特第纳尔', 'KWD'],
      ['巴林第纳尔', 'BHD'], ['阿曼里亚尔', 'OMR'], ['约旦第纳尔', 'JOD'], ['以色列新谢克尔', 'ILS'],
      ['以色列谢克尔', 'ILS'], ['谢克尔', 'ILS'], ['埃及镑', 'EGP'], ['南非兰特', 'ZAR'], ['尼日利亚奈拉', 'NGN'],
      ['肯尼亚先令', 'KES'], ['摩洛哥迪拉姆', 'MAD'], ['巴西雷亚尔', 'BRL'], ['墨西哥比索', 'MXN'],
      ['阿根廷比索', 'ARS'], ['智利比索', 'CLP'], ['哥伦比亚比索', 'COP'], ['秘鲁索尔', 'PEN'],
      ['哈萨克斯坦坚戈', 'KZT'], ['格鲁吉亚拉里', 'GEL'], ['阿塞拜疆马纳特', 'AZN'], ['乌兹别克斯坦苏姆', 'UZS'],
      ['蒙古图格里克', 'MNT'], ['柬埔寨瑞尔', 'KHR'], ['老挝基普', 'LAK'], ['缅甸元', 'MMK'], ['缅元', 'MMK'],
      ['文莱元', 'BND'], ['斐济元', 'FJD'], ['比特币', 'BTC'], ['以太坊', 'ETH'], ['以太币', 'ETH'],
      ['泰达币', 'USDT'], ['狗狗币', 'DOGE'], ['瑞波币', 'XRP'], ['莱特币', 'LTC'],
      ['美元', 'USD'], ['美金', 'USD'], ['欧元', 'EUR'], ['欧圆', 'EUR'], ['英镑', 'GBP'], ['港元', 'HKD'],
      ['港币', 'HKD'], ['澳门元', 'MOP'], ['澳门币', 'MOP'], ['新台币', 'TWD'], ['台币', 'TWD'],
      ['澳元', 'AUD'], ['澳币', 'AUD'], ['加元', 'CAD'], ['加币', 'CAD'], ['纽元', 'NZD'], ['纽币', 'NZD'],
      ['瑞郎', 'CHF'], ['卢布', 'RUB'], ['里拉', 'TRY'], ['林吉特', 'MYR'], ['马币', 'MYR'], ['兹罗提', 'PLN'],
      ['福林', 'HUF'], ['列伊', 'RON'], ['列弗', 'BGN'], ['雷亚尔', 'BRL'], ['索尔', 'PEN'], ['坚戈', 'KZT'],
      ['拉里', 'GEL'], ['马纳特', 'AZN'], ['苏姆', 'UZS'], ['图格里克', 'MNT'], ['瑞尔', 'KHR'], ['基普', 'LAK'],
      ['先令', 'KES'], ['奈拉', 'NGN'], ['塔卡', 'BDT'], ['円', 'JPY'], ['원', 'KRW'],
    ];

    // 英文货币名称后缀（小写匹配）
    const EN_NAMES = [
      ['australian dollar', 'AUD'], ['australian dollars', 'AUD'], ['canadian dollar', 'CAD'], ['canadian dollars', 'CAD'],
      ['hong kong dollar', 'HKD'], ['hong kong dollars', 'HKD'], ['new zealand dollar', 'NZD'], ['new zealand dollars', 'NZD'],
      ['singapore dollar', 'SGD'], ['singapore dollars', 'SGD'], ['taiwan dollar', 'TWD'], ['taiwan dollars', 'TWD'],
      ['pound sterling', 'GBP'], ['pounds sterling', 'GBP'], ['south korean won', 'KRW'], ['swiss franc', 'CHF'],
      ['swiss francs', 'CHF'], ['us dollar', 'USD'], ['us dollars', 'USD'], ['us buck', 'USD'], ['us bucks', 'USD'],
      ['bitcoin', 'BTC'], ['bitcoins', 'BTC'], ['ethereum', 'ETH'], ['dogecoin', 'DOGE'], ['litecoin', 'LTC'],
      ['tether', 'USDT'], ['dollar', 'USD'], ['dollars', 'USD'], ['buck', 'USD'], ['bucks', 'USD'], ['euro', 'EUR'],
      ['euros', 'EUR'], ['pound', 'GBP'], ['pounds', 'GBP'], ['yen', 'JPY'], ['yuan', 'CNY'], ['renminbi', 'CNY'],
      ['rmb', 'CNY'], ['won', 'KRW'], ['rupee', 'INR'], ['rupees', 'INR'], ['ruble', 'RUB'], ['rubles', 'RUB'],
      ['rouble', 'RUB'], ['roubles', 'RUB'], ['hryvnia', 'UAH'], ['hryvnias', 'UAH'], ['lira', 'TRY'], ['liras', 'TRY'],
      ['franc', 'CHF'], ['francs', 'CHF'], ['ether', 'ETH'],
    ];

    const SAFE_LOWER_CODES = new Set([
      'USD', 'EUR', 'GBP', 'JPY', 'CNY', 'HKD', 'TWD', 'KRW', 'SGD', 'AUD', 'CAD', 'NZD', 'CHF', 'INR',
      'THB', 'VND', 'PHP', 'IDR', 'MYR', 'RUB', 'BRL', 'MXN', 'AED', 'SAR', 'PLN', 'SEK', 'NOK', 'DKK',
      'CZK', 'HUF', 'ILS', 'ZAR', 'NGN', 'PKR', 'BDT',
    ]);

    const CRYPTO_CODES = [
      'BTC', 'ETH', 'USDT', 'USDC', 'BNB', 'SOL', 'XRP', 'DOGE', 'ADA', 'TRX', 'TON', 'DOT', 'LTC', 'BCH',
      'LINK', 'AVAX', 'SHIB', 'DAI', 'XLM', 'ATOM', 'UNI', 'XMR', 'ETC', 'FIL', 'APT', 'ARB', 'OP', 'NEAR',
      'ICP', 'VET', 'ALGO', 'HBAR', 'SUI', 'PEPE', 'WIF', 'BONK',
    ];

    const sortDesc = (arr) => arr.slice().sort((a, b) => b[0].length - a[0].length);
    const PREFIX_SORTED = sortDesc(PREFIX_SYMBOLS);
    const SUFFIX_SORTED = sortDesc(SUFFIX_SYMBOLS);
    const ASIA_SORTED = sortDesc(ASIA_NAMES);
    const EN_SORTED = sortDesc(EN_NAMES);

    const TOKEN_SET = new Set();
    for (const [t] of PREFIX_SORTED) TOKEN_SET.add(t);
    for (const [t] of SUFFIX_SORTED) TOKEN_SET.add(t);
    for (const [t] of ASIA_SORTED) TOKEN_SET.add(t);
    for (const [t] of EN_SORTED) { TOKEN_SET.add(t); TOKEN_SET.add(t.toUpperCase()); }

    function resolveCodeToken(raw, ctx) {
      if (!raw) return null;
      const up = raw.toUpperCase();
      if (up === 'RMB') return 'CNY';
      if (raw === up) {
        if (up === 'CNY') return 'CNY';
        return ctx.hasRate(up) ? up : null;
      }
      if (raw !== raw.toLowerCase()) return null;
      if (!SAFE_LOWER_CODES.has(up)) return null;
      if (up === 'CNY') return 'CNY';
      return ctx.hasRate(up) ? up : null;
    }

    function detectPrefix(left, ctx) {
      if (!left) return null;
      // 1) 货币符号 / 带前缀的符号
      for (const [tok, code] of PREFIX_SORTED) {
        if (!left.endsWith(tok)) continue;
        const before = left.charAt(left.length - tok.length - 1);
        if (before && /[A-Za-z]/.test(before)) continue;
        return { code, at: left.length - tok.length };
      }
      // 2) ISO / 加密货币代码（如 USD 5、CHF 9.90、USDT 100）
      const m = /([A-Za-z]{3,5})$/.exec(left);
      if (m) {
        const before = left.charAt(m.index - 1);
        if (!before || !/[A-Za-z]/.test(before)) {
          const code = resolveCodeToken(m[1], ctx);
          if (code) return { code, at: m.index };
        }
      }
      return null;
    }

    function detectSuffix(right, ctx) {
      if (!right) return null;
      // 1) 代码后缀（如 5.00 USD、100 USDT）
      let m = /^([A-Za-z]{3,5})(?![A-Za-z])/.exec(right);
      if (m) {
        const code = resolveCodeToken(m[1], ctx);
        if (code) return { code, len: m[0].length };
      }
      // 2) 符号后缀（如 12,50 €、1.234,50 $、5 zł）
      for (const [tok, code] of SUFFIX_SORTED) {
        if (!right.startsWith(tok)) continue;
        const next = right.charAt(tok.length);
        if (next && /[A-Za-z]/.test(next)) continue;
        return { code, len: tok.length };
      }
      // 3) 英文名称后缀
      const rl = right.toLowerCase();
      for (const [tok, code] of EN_SORTED) {
        if (!rl.startsWith(tok)) continue;
        const next = rl.charAt(tok.length);
        if (next && /[a-z]/.test(next)) continue;
        return { code, len: tok.length };
      }
      // 4) 中文 / 东亚名称后缀
      for (const [tok, code] of ASIA_SORTED) {
        if (right.startsWith(tok)) return { code, len: tok.length };
      }
      return null;
    }

    function validIntPart(p) {
      if (!/[.,]/.test(p)) return /^\d+$/.test(p);
      const groups = p.split(/[.,]/);
      return groups.every((g, i) => (i === 0 ? /^\d{1,3}$/.test(g) : /^\d{3}$/.test(g)));
    }

    /**
     * 解析金额字符串（支持 1,234.56 / 1.234,56 / 1 234,56 / 1'234.56）
     * 返回 number 或 null（无法确认时宁可不换算）
     */
    function parseAmount(raw, currency) {
      if (!raw) return null;
      const s = String(raw).replace(/[\u00A0\u202F\u2009\u2019']/g, ' ').trim();
      const compact = s.replace(/ /g, '');
      if (!/^\d[\d.,]*\d$/.test(compact) && !/^\d$/.test(compact)) return null;
      const threeDec = THREE_DEC.has(currency);
      const m = /^(.*)([.,])(\d+)$/.exec(compact);
      if (m) {
        const intRaw = m[1];
        const fracRaw = m[3];
        if (fracRaw.length > 6) return null;
        if (intRaw === '') {
          return parseFloat('0.' + fracRaw);
        }
        const firstGroup = intRaw.split(/[.,]/)[0];
        const sepCount = (intRaw.match(/[.,]/g) || []).length;
        // 三位小数：通常是千分位（如 1,234 = 1234），但零开头（0,005）或三位小数货币除外
        if (fracRaw.length === 3 && !threeDec && firstGroup.length <= 3 && firstGroup !== '0') {
          const groups = (intRaw + m[2] + fracRaw).split(/[.,]/);
          if (!groups.every((g, i) => (i === 0 ? /^\d{1,3}$/.test(g) : /^\d{3}$/.test(g)))) return null;
          return parseInt(groups.join(''), 10);
        }
        if (!validIntPart(intRaw)) {
          // 允许 "1234,56" 这类没有千分位、整数部分超过 3 位的小数写法
          if (/[.,]/.test(intRaw) || !/^\d+$/.test(intRaw)) return null;
        }
        void sepCount;
        const intDigits = intRaw.replace(/[.,]/g, '');
        return parseFloat((intDigits || '0') + '.' + fracRaw);
      }
      // 没有小数点：无分隔符直接解析，有分隔符则全部视为千分位
      if (!/[.,]/.test(compact)) return parseInt(compact, 10);
      const groups = compact.split(/[.,]/);
      if (!groups.every((g, i) => (i === 0 ? /^\d{1,3}$/.test(g) : /^\d{3}$/.test(g)))) return null;
      return parseInt(groups.join(''), 10);
    }

    function formatCny(v) {
      if (!isFinite(v)) return '';
      const abs = Math.abs(v);
      let decimals = 2;
      if (abs > 0 && abs < 0.01) decimals = 6;
      else if (abs > 0 && abs < 1) decimals = 4;
      let s = new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: decimals }).format(v);
      if (decimals > 2) {
        const dot = s.indexOf('.');
        if (dot >= 0) {
          let frac = s.slice(dot + 1).replace(/0+$/, '');
          if (frac.length < 2) frac = frac.padEnd(2, '0');
          s = s.slice(0, dot + 1) + frac;
        }
      }
      return '¥' + s;
    }

    const NUMBER_TOKEN_RE = /\d(?:[\d.,\u00A0\u202F\u2009\u2019' ]*\d)?/g;

    function analyzeText(text, ctx) {
      const hits = [];
      let out = '';
      let last = 0;
      NUMBER_TOKEN_RE.lastIndex = 0;
      let m;
      while ((m = NUMBER_TOKEN_RE.exec(text))) {
        const numStart = m.index;
        const numEnd = numStart + m[0].length;
        const leftFull = text.slice(Math.max(0, numStart - 26), numStart);
        const rightFull = text.slice(numEnd, numEnd + 32);
        const left = leftFull.replace(/\s+$/, '');
        const right = rightFull.replace(/^\s+/, '');
        const prefix = detectPrefix(left, ctx);
        const suffix = detectSuffix(right, ctx);
        const code = (suffix && suffix.code) || (prefix && prefix.code);
        if (!code) continue;
        let currency = code === YEN_SYM ? (ctx.langKind === 'zh' ? 'CNY' : 'JPY') : code;
        // 非中文页上的 "¥" 默认按日元处理；若紧邻“人民币 / RMB / CNY”字样，则视为人民币不换算
        if (code === YEN_SYM && currency === 'JPY' && /人民币|RMB|CNY|中国元/i.test(left + ' ' + rightFull)) {
          currency = 'CNY';
        }
        if (!ctx.hasRate(currency)) continue;
        // 防止把 "ABC5 USD" 这类标识符中的数字当金额
        if (!prefix && /[A-Za-z0-9_$€£¥]/.test(text.charAt(numStart - 1))) continue;
        // 前缀货币但后面紧跟字母（$5px、$5k 等）不换算
        if (!suffix && /[A-Za-z]/.test(text.charAt(numEnd))) continue;
        const amount = parseAmount(m[0], currency);
        if (amount == null || !isFinite(amount)) continue;
        if (currency === 'CNY') continue;
        const rate = ctx.cnyPer[currency];
        if (!(rate > 0)) continue;
        const usePrefixSpan = prefix && (!suffix || prefix.code === suffix.code);
        const start = usePrefixSpan ? (numStart - leftFull.length + prefix.at) : numStart;
        const end = suffix ? (numEnd + (rightFull.length - right.length) + suffix.len) : numEnd;
        const converted = amount * rate;
        const display = formatCny(converted);
        hits.push({
          start, end,
          raw: text.slice(start, end),
          currency, amount, rate, converted, display,
        });
        out += text.slice(last, start) + display;
        last = end;
        NUMBER_TOKEN_RE.lastIndex = Math.max(NUMBER_TOKEN_RE.lastIndex, end);
      }
      if (!hits.length) return { hits, convertedText: text };
      return { hits, convertedText: out + text.slice(last) };
    }

    function createConverter(cnyPer, langKind) {
      const ctx = {
        cnyPer,
        langKind: langKind === 'zh' || langKind === 'ja' ? langKind : 'other',
        hasRate: (c) => c === 'CNY' || (typeof cnyPer[c] === 'number' && cnyPer[c] > 0),
      };
      return {
        analyze(text) { return analyzeText(text, ctx); },
        analyzeStandalone(text) {
          const r = analyzeText(text, ctx);
          if (r.hits.length !== 1) return null;
          const h = r.hits[0];
          if (text.slice(0, h.start).trim() !== '' || text.slice(h.end).trim() !== '') return null;
          return h;
        },
        isCurrencyTokenOnly(s) {
          if (!s) return false;
          if (TOKEN_SET.has(s) || TOKEN_SET.has(s.toLowerCase())) return true;
          if (/^[A-Za-z]{3,5}$/.test(s)) return !!resolveCodeToken(s, ctx);
          return false;
        },
        hasRate: ctx.hasRate,
        cnyPer,
      };
    }

    return { createConverter, parseAmount, formatCny, CRYPTO_CODES, SAFE_LOWER_CODES, YEN_SYM };
  })();
  /* ============================================================
   * CORE END
   * ============================================================ */

  if (typeof globalThis !== 'undefined') {
    try { globalThis.__CCY_CNY_CORE__ = CORE; } catch (_) { /* ignore */ }
  }

  // 非网页环境（单元测试）到此为止
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  // 只处理常规 http(s) 页面与 HTML/XHTML 文档
  if (!/^(https?|file):$/.test(location.protocol)) return;
  if (document.contentType && !/html|xml/i.test(document.contentType)) return;

  const UI_HOST_ID = 'ccy-cny-ui-host';
  const CACHE_KEY = 'ccyCnyRatesV1';
  const ENABLED_KEY = 'ccyCnyEnabledV1';
  const OPEN_KEY = 'ccyCnyPanelOpenV1';
  const CACHE_TTL = 60 * 60 * 1000; // 1 小时检查一次更新
  const API = {
    er: 'https://open.er-api.com/v6/latest/USD',
    ccy: 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
    ccyAlt: 'https://latest.currency-api.pages.dev/v1/currencies/usd.json',
    fr: 'https://api.frankfurter.dev/v1/latest?base=USD',
  };

  // ---------- GM 兼容层 ----------
  const gm = {
    get(key, def) {
      try {
        if (typeof GM_getValue === 'function') {
          const v = GM_getValue(key, undefined);
          return v === undefined ? def : v;
        }
        const raw = localStorage.getItem(key);
        return raw == null ? def : JSON.parse(raw);
      } catch (_) { return def; }
    },
    set(key, val) {
      try {
        if (typeof GM_setValue === 'function') GM_setValue(key, val);
        else localStorage.setItem(key, JSON.stringify(val));
      } catch (_) { /* ignore */ }
    },
  };

  function requestJson(url, timeout) {
    return new Promise((resolve, reject) => {
      const ok = (text) => { try { resolve(JSON.parse(text)); } catch (e) { reject(e); } };
      if (typeof GM_xmlhttpRequest === 'function') {
        try {
          GM_xmlhttpRequest({
            method: 'GET',
            url,
            timeout: timeout || 12000,
            headers: { Accept: 'application/json' },
            onload: (res) => {
              if (res.status >= 200 && res.status < 300) ok(res.responseText);
              else reject(new Error('HTTP ' + res.status));
            },
            onerror: () => reject(new Error('network error')),
            ontimeout: () => reject(new Error('timeout')),
          });
          return;
        } catch (_) { /* fallthrough to fetch */ }
      }
      fetch(url, { signal: AbortSignal.timeout(timeout || 12000) })
        .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
        .then(ok, reject);
    });
  }

  // ---------- 汇率 ----------
  function buildRates(er, ccy, fr) {
    const cnyPer = { CNY: 1 };
    let cnyPerUsd = 0;
    let source = '';
    let updatedAt = 0;

    if (er && er.result === 'success' && er.rates && er.rates.CNY > 0) {
      cnyPerUsd = er.rates.CNY;
      source = 'open.er-api.com';
      updatedAt = (er.time_last_update_unix && er.time_last_update_unix * 1000) || Date.now();
      for (const [code, perUsd] of Object.entries(er.rates)) {
        if (perUsd > 0) cnyPer[code.toUpperCase()] = cnyPerUsd / perUsd;
      }
    } else if (fr && fr.rates && fr.rates.CNY > 0) {
      cnyPerUsd = fr.rates.CNY;
      source = 'frankfurter.dev';
      updatedAt = fr.date ? Date.parse(fr.date + 'T00:00:00Z') : Date.now();
      for (const [code, perUsd] of Object.entries(fr.rates)) {
        if (perUsd > 0) cnyPer[code.toUpperCase()] = cnyPerUsd / perUsd;
      }
    } else if (ccy && ccy.usd && ccy.usd.cny > 0) {
      cnyPerUsd = ccy.usd.cny;
      source = 'currency-api';
      updatedAt = ccy.date ? Date.parse(ccy.date + 'T00:00:00Z') : Date.now();
      for (const [code, perUsd] of Object.entries(ccy.usd)) {
        if (/^[a-z]{3}$/.test(code) && perUsd > 0) cnyPer[code.toUpperCase()] = cnyPerUsd / perUsd;
      }
    }

    if (!(cnyPerUsd > 1 && cnyPerUsd < 30)) return null;
    cnyPer.USD = cnyPerUsd; // 部分接口（如 frankfurter）的 rates 不含基准币种 USD
    cnyPer.CNY = 1;

    // 加密货币（来自 currency-api 的 usd 表）
    if (ccy && ccy.usd) {
      for (const code of CORE.CRYPTO_CODES) {
        if (cnyPer[code]) continue;
        const perUsd = ccy.usd[code.toLowerCase()];
        if (typeof perUsd === 'number' && perUsd > 0) cnyPer[code] = cnyPerUsd / perUsd;
      }
    }
    return { cnyPer, cnyPerUsd, source, updatedAt: updatedAt || Date.now(), fetchedAt: Date.now() };
  }

  async function fetchAllRates() {
    const settle = (p) => p.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e }));
    const [erR, ccyR, frR] = await Promise.all([
      settle(requestJson(API.er, 12000)),
      settle(requestJson(API.ccy, 10000).catch(() => requestJson(API.ccyAlt, 10000))),
      settle(requestJson(API.fr, 10000)),
    ]);
    const data = buildRates(erR.ok ? erR.v : null, ccyR.ok ? ccyR.v : null, frR.ok ? frR.v : null);
    if (!data) throw new Error('汇率接口均不可用');
    return data;
  }

  // ---------- 页面状态 ----------
  let enabled = gm.get(ENABLED_KEY, true) !== false;
  let panelOpen = gm.get(OPEN_KEY, false) === true;
  let rates = null;           // { cnyPer, cnyPerUsd, source, updatedAt, fetchedAt }
  let converter = null;
  let ratesState = 'loading'; // loading | ready | error
  let ratesMessage = '';
  let refreshing = false;
  let langKind = 'other';

  const nodeRecords = new Map();   // Text -> { original, replaced, hits, el, hovering }
  const elementRecords = new Map(); // Element -> Set<Text>（用于悬停恢复原文）
  const groupRecords = new Map();  // Element -> true（跨节点价格）
  let hoverEl = null;              // 当前悬停的已换算元素
  let hoverLeaveTimer = 0;
  let hoverBound = false;
  const pendingText = new Set();
  const pendingRoots = new Set();
  const scanTasks = [];            // TreeWalker 队列
  let scanScheduled = false;
  let flushScheduled = false;
  let observer = null;
  let ui = null;                   // { host, shadow, pill, ... }
  let uiUpdateTimer = 0;

  const rid = typeof window.requestIdleCallback === 'function'
    ? window.requestIdleCallback.bind(window)
    : (fn) => setTimeout(() => fn({ timeRemaining: () => 8 }), 16);

  function detectLangKind() {
    const l = (document.documentElement.getAttribute('lang') || '').toLowerCase();
    if (l) return l.startsWith('zh') ? 'zh' : (l.startsWith('ja') ? 'ja' : 'other');
    const sample = (document.title || '') + ' ' + ((document.body && document.body.textContent) || '').slice(0, 1500);
    if (/[\u3040-\u30ff]/.test(sample)) return 'ja';
    if (/[\u4e00-\u9fff]/.test(sample)) return 'zh';
    return 'other';
  }

  function buildConverter() {
    if (!rates) { converter = null; return; }
    langKind = detectLangKind();
    converter = CORE.createConverter(rates.cnyPer, langKind);
  }

  // ---------- DOM 扫描 ----------
  const SKIP_SUBTREE_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'SELECT', 'OPTION', 'CODE', 'PRE', 'KBD', 'SAMP',
    'SVG', 'MATH', 'CANVAS', 'TEMPLATE', 'HEAD', 'TITLE', 'IFRAME', 'OBJECT', 'EMBED',
  ]);
  const SKIP_CLASS_OR_ATTR = '[contenteditable="true"],[contenteditable=""],.ccy-cny-skip';

  function isSkippedElement(el) {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_SUBTREE_TAGS.has(el.tagName)) return true;
    if (el.id === UI_HOST_ID) return true;
    if (el.isContentEditable) return true;
    try { if (el.closest(SKIP_CLASS_OR_ATTR)) return true; } catch (_) { /* ignore */ }
    return false;
  }

  function makeWalker(root) {
    return document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === 1) {
          if (node.id === UI_HOST_ID) return NodeFilter.FILTER_REJECT;
          if (SKIP_SUBTREE_TAGS.has(node.tagName)) return NodeFilter.FILTER_REJECT;
          if (node.isContentEditable) return NodeFilter.FILTER_REJECT;
          try {
            if (node.hasAttribute && node.classList.contains('ccy-cny-skip')) {
              return NodeFilter.FILTER_REJECT;
            }
          } catch (_) { /* ignore */ }
          return NodeFilter.FILTER_SKIP;
        }
        const v = node.nodeValue;
        if (!v || v.length < 2) return NodeFilter.FILTER_REJECT;
        if (!/\d/.test(v) && v.trim().length > 6) return NodeFilter.FILTER_REJECT;
        if (v.length > 8000) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
  }

  function scheduleScanLoop() {
    if (scanScheduled) return;
    scanScheduled = true;
    rid(scanLoop);
  }

  function scanLoop() {
    scanScheduled = false;
    if (!enabled || !converter) { scanTasks.length = 0; return; }
    let budget = 600;
    let node = null;
    while (scanTasks.length && budget-- > 0) {
      const walker = scanTasks[0];
      node = walker.nextNode();
      if (!node) { scanTasks.shift(); continue; }
      if (node.nodeType === 3) processTextNode(node);
    }
    if (scanTasks.length) scheduleScanLoop();
    else scheduleUIUpdate();
  }

  function fullScan() {
    scanTasks.length = 0;
    const root = document.body || document.documentElement;
    if (!root) return;
    scanTasks.push(makeWalker(root));
    scheduleScanLoop();
  }

  function registerNodeRecord(node, rec, el) {
    nodeRecords.set(node, rec);
    rec.el = el || null;
    if (!el) return;
    let set = elementRecords.get(el);
    if (!set) {
      set = new Set();
      elementRecords.set(el, set);
    }
    set.add(node);
  }

  function unregisterNodeRecord(node) {
    const rec = nodeRecords.get(node);
    if (!rec) return;
    if (rec.el) {
      const set = elementRecords.get(rec.el);
      if (set) {
        set.delete(node);
        if (!set.size) elementRecords.delete(rec.el);
      }
    }
    nodeRecords.delete(node);
  }

  // ---------- 悬停恢复原文 ----------
  function clearHoverTimer() {
    if (hoverLeaveTimer) {
      clearTimeout(hoverLeaveTimer);
      hoverLeaveTimer = 0;
    }
  }

  // 结束悬停；restoreReplaced=true 时把仍处于原文状态的节点切回人民币
  function endHover(restoreReplaced) {
    if (!hoverEl) return;
    const set = elementRecords.get(hoverEl);
    if (set) {
      for (const node of set) {
        const rec = nodeRecords.get(node);
        if (!rec || !rec.hovering) continue;
        rec.hovering = false;
        if (restoreReplaced && node.isConnected && node.nodeValue === rec.original) {
          try { node.nodeValue = rec.replaced; } catch (_) { /* ignore */ }
        }
      }
    }
    hoverEl = null;
  }

  function findConvertedElement(target) {
    let el = target && target.nodeType === 3 ? target.parentElement : target;
    while (el && el.nodeType === 1) {
      if (el.id === UI_HOST_ID) return null;
      const set = elementRecords.get(el);
      if (set && set.size) {
        for (const n of set) {
          if (n.isConnected && nodeRecords.has(n)) return el;
        }
      }
      if (el === document.body || el === document.documentElement) break;
      el = el.parentElement;
    }
    return null;
  }

  function setHoverElement(next) {
    if (next === hoverEl) return;
    if (hoverEl) endHover(true);
    if (!next || !enabled) return;
    const set = elementRecords.get(next);
    if (!set) return;
    hoverEl = next;
    for (const node of set) {
      const rec = nodeRecords.get(node);
      if (!rec || !node.isConnected || node.nodeValue !== rec.replaced) continue;
      rec.hovering = true;
      try { node.nodeValue = rec.original; } catch (_) { rec.hovering = false; }
    }
  }

  function onHoverIn(e) {
    if (!enabled) return;
    const next = findConvertedElement(e.target);
    if (!next) return;
    clearHoverTimer();
    setHoverElement(next);
  }

  function onHoverOut(e) {
    if (!enabled) return;
    const next = findConvertedElement(e.relatedTarget);
    if (next) {
      clearHoverTimer();
      setHoverElement(next);
      return;
    }
    if (!hoverEl) return;
    clearHoverTimer();
    // 稍作延迟再还原，避免文字宽度变化导致指针在边缘反复进出时闪烁
    hoverLeaveTimer = setTimeout(() => {
      hoverLeaveTimer = 0;
      setHoverElement(null);
    }, 80);
  }

  function bindHoverEvents() {
    if (hoverBound) return;
    hoverBound = true;
    document.addEventListener('mouseover', onHoverIn, true);
    document.addEventListener('mouseout', onHoverOut, true);
    window.addEventListener('blur', () => { clearHoverTimer(); endHover(true); });
  }

  function processTextNode(node) {
    if (!enabled || !converter || !node || node.nodeType !== 3) return;
    if (!node.isConnected) return;
    const value = node.nodeValue;
    if (!value || value.length < 2 || value.length > 8000) return;
    if (!/\d/.test(value) && value.trim().length > 6) return;
    const rec = nodeRecords.get(node);
    if (rec && (value === rec.replaced || (rec.hovering && value === rec.original))) return;
    const parent = node.parentElement;
    if (!parent) return;
    if (isSkippedElement(parent)) return;

    const result = converter.analyze(value);
    if (!result.hits.length) {
      if (rec) unregisterNodeRecord(node);
      trySplitPrice(node);
      return;
    }
    if (result.convertedText === value) {
      if (rec) unregisterNodeRecord(node);
      return;
    }
    if (rec) unregisterNodeRecord(node);
    registerNodeRecord(node, {
      original: value,
      replaced: result.convertedText,
      hits: result.hits.length,
      hovering: false,
    }, parent);
    node.nodeValue = result.convertedText;
    scheduleUIUpdate();
  }

  function looksLikeMoneyFragment(el, s) {
    if (!s || s.length > 12) return false;
    if (/\d/.test(s) && /^[\d\s.,\u00A0\u202F\u2009\u2019'+-]+$/.test(s)) return true;
    if (!/\d/.test(s)) return converter.isCurrencyTokenOnly(s);
    return false;
  }

  // 处理价格被拆到多个节点的情况，例如 <span>$</span><span>14</span><span>.99</span>
  function trySplitPrice(node) {
    const parent = node.parentElement;
    if (!parent) return;
    const trimmed = (node.nodeValue || '').trim();
    if (!looksLikeMoneyFragment(parent, trimmed)) return;

    let el = parent;
    for (let depth = 0; depth < 3 && el; depth++, el = el.parentElement) {
      if (el === document.body || el === document.documentElement) return;
      if (el.id === UI_HOST_ID) return;
      if (el.hasAttribute('data-ccy-cny')) return;
      if (groupRecords.has(el)) return;
      if (isSkippedElement(el)) return;
      if (el.closest && el.closest('[data-ccy-cny]')) return;
      if (el.querySelector && el.querySelector('[data-ccy-cny]')) return;
      if (el.querySelector && el.querySelector('a,button,input,select,textarea,label,img,picture,svg,video,audio,[role="button"],[contenteditable]')) break;
      const text = el.textContent;
      if (!text || text.length > 48 || !/\d/.test(text)) continue;
      const hit = converter.analyzeStandalone(text);
      if (!hit) continue;
      convertGroup(el, text, hit);
      return;
    }
  }

  function convertGroup(el, text, hit) {
    const nodes = [];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      if (n.nodeValue) nodes.push(n);
    }
    if (!nodes.length || nodes.length > 24) return false;
    const first = nodes[0];
    for (const nd of nodes) {
      const r = nodeRecords.get(nd);
      if (r && (nd.nodeValue === r.replaced || (r.hovering && nd.nodeValue === r.original))) return false;
      if (r) unregisterNodeRecord(nd);
    }
    const newFirst = text.slice(0, hit.start) + hit.display + text.slice(hit.end);
    // 先记录，再改值，避免 MutationObserver 误判
    for (const nd of nodes) {
      const isFirst = nd === first;
      registerNodeRecord(nd, {
        original: nd.nodeValue,
        replaced: isFirst ? newFirst : '',
        hits: isFirst ? 1 : 0,
        hovering: false,
      }, el);
    }
    for (const nd of nodes) nd.nodeValue = nodeRecords.get(nd).replaced;
    groupRecords.set(el, true);
    try { el.setAttribute('data-ccy-cny', ''); } catch (_) { /* ignore */ }
    scheduleUIUpdate();
    return true;
  }

  // ---------- 动态内容监听 ----------
  function cleanupDisconnected(root) {
    if (!root || root.isConnected) return;
    if (root.nodeType === 3) {
      unregisterNodeRecord(root);
      return;
    }
    if (root.nodeType !== 1) return;
    if (root.id === UI_HOST_ID) return;
    if (hoverEl && (root === hoverEl || (root.contains && root.contains(hoverEl)))) {
      hoverEl = null;
    }
    if (groupRecords.has(root)) groupRecords.delete(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) unregisterNodeRecord(n);
    elementRecords.delete(root);
  }

  function onMutations(muts) {
    if (!enabled || !converter) return;
    let has = false;
    for (const m of muts) {
      if (m.type === 'characterData') {
        const t = m.target;
        const rec = nodeRecords.get(t);
        if (rec && (t.nodeValue === rec.replaced || (rec.hovering && t.nodeValue === rec.original))) continue;
        pendingText.add(t);
        has = true;
      } else if (m.type === 'childList') {
        for (const n of m.removedNodes) cleanupDisconnected(n);
        for (const n of m.addedNodes) {
          if (n.nodeType === 3) {
            const rec = nodeRecords.get(n);
            if (rec && n.nodeValue === rec.replaced) continue;
            pendingText.add(n);
            has = true;
          } else if (n.nodeType === 1) {
            if (n.id === UI_HOST_ID) continue;
            if (n.nodeType === 1 && n.tagName === 'STYLE') continue;
            pendingRoots.add(n);
            has = true;
          }
        }
      }
    }
    if (has) scheduleFlush();
  }

  function scheduleFlush() {
    if (flushScheduled) return;
    flushScheduled = true;
    rid(flushPending);
  }

  function flushPending() {
    flushScheduled = false;
    if (!enabled || !converter) { pendingText.clear(); pendingRoots.clear(); return; }
    if (pendingText.size) {
      const arr = Array.from(pendingText);
      pendingText.clear();
      for (const n of arr) {
        if (n.isConnected) processTextNode(n);
      }
    }
    if (pendingRoots.size) {
      const roots = Array.from(pendingRoots);
      pendingRoots.clear();
      let added = false;
      for (const root of roots) {
        if (!root.isConnected) continue;
        if (root.id === UI_HOST_ID) continue;
        if (isSkippedElement(root)) continue;
        scanTasks.push(makeWalker(root));
        added = true;
      }
      if (added) scheduleScanLoop();
    }
    if ((pendingText.size || pendingRoots.size) && !flushScheduled) scheduleFlush();
  }

  function observeStart() {
    if (observer) { observer.disconnect(); observer = null; }
    if (!document.documentElement) return;
    observer = new MutationObserver(onMutations);
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  }

  // ---------- 还原 / 开关 ----------
  function restoreAll() {
    if (observer) { observer.disconnect(); observer = null; }
    clearHoverTimer();
    endHover(false);
    scanTasks.length = 0;
    pendingText.clear();
    pendingRoots.clear();
    for (const [node, rec] of nodeRecords) {
      if (node.isConnected) node.nodeValue = rec.original;
    }
    nodeRecords.clear();
    elementRecords.clear();
    groupRecords.clear();
    try {
      document.querySelectorAll('[data-ccy-cny]').forEach((el) => el.removeAttribute('data-ccy-cny'));
    } catch (_) { /* ignore */ }
    scheduleUIUpdate();
  }

  function startScanning() {
    if (!converter || !enabled) return;
    observeStart();
    fullScan();
    scheduleUIUpdate();
  }

  function toggleEnabled(force) {
    const next = typeof force === 'boolean' ? force : !enabled;
    if (next === enabled) return;
    enabled = next;
    gm.set(ENABLED_KEY, enabled);
    if (enabled) {
      if (converter) startScanning();
    } else {
      restoreAll();
    }
    scheduleUIUpdate();
  }

  function applyRates(newRates, opts) {
    const oldRate = rates ? rates.cnyPerUsd : 0;
    rates = newRates;
    buildConverter();
    ratesState = 'ready';
    ratesMessage = '';
    if (opts && opts.rescan && enabled) {
      restoreAll();
      startScanning();
    }
    if (oldRate && Math.abs(oldRate - newRates.cnyPerUsd) > 1e-9) scheduleUIUpdate();
    scheduleUIUpdate();
  }

  async function refreshRates(manual) {
    if (refreshing) return;
    refreshing = true;
    if (manual) ratesMessage = '正在刷新汇率…';
    scheduleUIUpdate();
    try {
      const data = await fetchAllRates();
      gm.set(CACHE_KEY, data);
      const firstTime = !rates;
      applyRates(data, { rescan: !firstTime && enabled });
      if (firstTime && enabled) startScanning();
    } catch (e) {
      if (!rates) {
        ratesState = 'error';
        ratesMessage = '汇率获取失败，请检查网络后重试';
        panelOpen = true;
        gm.set(OPEN_KEY, true);
      } else {
        ratesMessage = '刷新失败，继续使用上次汇率';
      }
    } finally {
      refreshing = false;
      scheduleUIUpdate();
    }
  }

  // ---------- 界面 ----------
  const UI_CSS = `
    :host { all: initial; position: fixed; right: 14px; bottom: 14px; z-index: 2147483647;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
      color: #1f2937; font-size: 12px; line-height: 1.5; }
    * { box-sizing: border-box; }
    .pill { display: inline-flex; align-items: center; gap: 4px; height: 30px; padding: 0 10px; border-radius: 15px;
      background: #ffffff; border: 1px solid #e5e7eb; box-shadow: 0 2px 10px rgba(0,0,0,.12); cursor: pointer;
      user-select: none; font-weight: 600; color: #111827; opacity: .92; transition: opacity .15s, transform .15s; }
    .pill:hover { opacity: 1; transform: translateY(-1px); }
    .pill .yen { color: #d97706; font-size: 14px; font-weight: 800; }
    .pill .num { font-variant-numeric: tabular-nums; }
    .pill.off { color: #9ca3af; }
    .pill.off .yen { color: #9ca3af; }
    .pill.err .yen { color: #dc2626; }
    .panel { position: absolute; right: 0; bottom: 38px; width: 268px; background: #fff; border: 1px solid #e5e7eb;
      border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,.18); padding: 12px 14px; }
    .panel[hidden] { display: none; }
    .head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
    .title { font-size: 13px; font-weight: 700; color: #111827; }
    .close { border: none; background: transparent; font-size: 16px; line-height: 1; color: #9ca3af; cursor: pointer; padding: 2px 4px; }
    .close:hover { color: #374151; }
    .row { display: flex; justify-content: space-between; gap: 10px; padding: 2px 0; }
    .row .k { color: #6b7280; flex: 0 0 auto; }
    .row .v { font-weight: 600; text-align: right; font-variant-numeric: tabular-nums; word-break: break-word; }
    .row .v.ok { color: #059669; }
    .row .v.off { color: #9ca3af; }
    .msg { margin-top: 6px; color: #dc2626; word-break: break-word; }
    .msg.info { color: #6b7280; }
    .actions { display: flex; gap: 8px; margin-top: 10px; }
    .act { flex: 1; height: 28px; border-radius: 7px; border: 1px solid #d1d5db; background: #f9fafb; color: #374151;
      font-size: 12px; cursor: pointer; font-family: inherit; }
    .act:hover { background: #f3f4f6; }
    .act.primary { background: #111827; color: #fff; border-color: #111827; }
    .act.primary:hover { background: #1f2937; }
    .act:disabled { opacity: .55; cursor: default; }
    .foot { margin-top: 8px; color: #9ca3af; font-size: 11px; }
  `;

  const UI_HTML = `
    <div class="pill" role="button" tabindex="0" title="全球货币 → 人民币">
      <span class="yen">¥</span><span class="num"></span>
    </div>
    <div class="panel" hidden>
      <div class="head"><span class="title">全球货币 → 人民币</span><button class="close" aria-label="收起" title="收起">×</button></div>
      <div class="row"><span class="k">换算状态</span><span class="v status">—</span></div>
      <div class="row"><span class="k">已换算</span><span class="v count">0 处</span></div>
      <div class="row"><span class="k">参考汇率</span><span class="v rate">—</span></div>
      <div class="row"><span class="k">汇率时间</span><span class="v time">—</span></div>
      <div class="msg" hidden></div>
      <div class="actions">
        <button class="act primary toggle">暂停换算</button>
        <button class="act refresh">刷新汇率</button>
      </div>
      <div class="foot">悬停已换算金额可恢复原文；汇率仅供参考，以实际交易为准。</div>
    </div>
  `;

  function createUI() {
    if (window.top !== window) return; // 仅顶层窗口显示按钮
    if (document.getElementById(UI_HOST_ID)) return;
    try {
      const host = document.createElement('div');
      host.id = UI_HOST_ID;
      host.style.cssText = 'all:initial;position:fixed;right:14px;bottom:14px;z-index:2147483647;';
      const shadow = host.attachShadow({ mode: 'open' });
      shadow.innerHTML = '<style>' + UI_CSS + '</style>' + UI_HTML;
      (document.body || document.documentElement).appendChild(host);
      const q = (s) => shadow.querySelector(s);
      ui = {
        host, shadow,
        pill: q('.pill'), pillNum: q('.pill .num'),
        panel: q('.panel'), close: q('.close'),
        status: q('.status'), count: q('.count'), rate: q('.rate'), time: q('.time'),
        msg: q('.msg'), toggle: q('.toggle'), refresh: q('.refresh'),
      };
      ui.pill.addEventListener('click', () => {
        panelOpen = !panelOpen;
        gm.set(OPEN_KEY, panelOpen);
        updateUI();
      });
      ui.pill.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ui.pill.click(); } });
      ui.close.addEventListener('click', (e) => {
        e.stopPropagation();
        panelOpen = false;
        gm.set(OPEN_KEY, false);
        updateUI();
      });
      ui.toggle.addEventListener('click', () => toggleEnabled());
      ui.refresh.addEventListener('click', () => refreshRates(true));
      updateUI();
    } catch (_) { ui = null; }
  }

  function countConverted() {
    let total = 0;
    for (const [node, rec] of nodeRecords) {
      if (node.isConnected && node.nodeValue === rec.replaced) total += rec.hits || 0;
    }
    return total;
  }

  function fmtTime(ms) {
    if (!ms) return '—';
    try {
      return new Date(ms).toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch (_) { return '—'; }
  }

  function updateUI() {
    if (!ui) return;
    const count = enabled && converter ? countConverted() : 0;
    ui.panel.hidden = !panelOpen;
    ui.pill.classList.toggle('off', !enabled);
    ui.pill.classList.toggle('err', ratesState === 'error');
    ui.pillNum.textContent = !enabled ? '关' : (ratesState === 'error' ? '!' : (count > 0 ? String(count) : ''));
    ui.pill.setAttribute('title', !enabled ? '人民币换算已暂停，点击开启' : '全球货币 → 人民币，点击查看详情');
    ui.status.textContent = !enabled ? '已暂停（显示原文）' : (ratesState === 'error' ? '不可用' : (ratesState === 'loading' ? '获取汇率中…' : '已开启'));
    ui.status.className = 'v status ' + (!enabled ? 'off' : (ratesState === 'ready' ? 'ok' : ''));
    ui.count.textContent = count > 0 ? count + ' 处' : '0 处';
    ui.rate.textContent = rates && rates.cnyPer ? '1 USD = ¥' + Number(rates.cnyPerUsd).toFixed(4) : '—';
    ui.time.textContent = rates ? fmtTime(rates.updatedAt) : '—';
    ui.toggle.textContent = enabled ? '暂停换算' : '开启换算';
    ui.refresh.disabled = refreshing;
    ui.refresh.textContent = refreshing ? '刷新中…' : '刷新汇率';
    let msg = '';
    let info = false;
    if (ratesState === 'error') msg = ratesMessage || '汇率获取失败';
    else if (refreshing) { msg = ratesMessage || '正在刷新汇率…'; info = true; }
    else if (ratesMessage) { msg = ratesMessage; info = true; }
    ui.msg.hidden = !msg;
    ui.msg.textContent = msg;
    ui.msg.className = 'msg' + (info ? ' info' : '');
  }

  function scheduleUIUpdate() {
    if (!ui || uiUpdateTimer) return;
    uiUpdateTimer = setTimeout(() => {
      uiUpdateTimer = 0;
      updateUI();
    }, 120);
  }

  // ---------- 启动 ----------
  function registerMenu() {
    if (typeof GM_registerMenuCommand !== 'function') return;
    try {
      GM_registerMenuCommand('切换：人民币换算 开/关', () => toggleEnabled());
      GM_registerMenuCommand('立即刷新汇率', () => refreshRates(true));
      GM_registerMenuCommand('还原网页原文（暂停换算）', () => toggleEnabled(false));
    } catch (_) { /* ignore */ }
  }

  async function boot() {
    createUI();
    registerMenu();
    bindHoverEvents();
    const cached = gm.get(CACHE_KEY, null);
    if (cached && cached.cnyPer && cached.cnyPer.CNY === 1 && cached.cnyPer.USD > 0) {
      applyRates(cached, { rescan: false });
    }
    if (!cached || Date.now() - (cached.fetchedAt || 0) > CACHE_TTL) {
      refreshRates(false);
    }
    if (enabled && converter) startScanning();
    scheduleUIUpdate();
  }

  // 调试 / 自动化测试接口（不影响正常使用）
  try {
    globalThis.__CCY_CNY__ = {
      core: CORE,
      getState: () => ({
        enabled, ratesState, rates, langKind, counts: countConverted(),
        records: nodeRecords.size, groups: groupRecords.size, panelOpen,
      }),
      toggleEnabled, refreshRates,
      analyze: (t) => (converter ? converter.analyze(t) : null),
    };
  } catch (_) { /* ignore */ }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { boot(); }, { once: true });
  } else {
    boot();
  }
})();