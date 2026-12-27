// 端到端测试：真实 Chromium + 本地复刻页 + cloud.isif.net/pricing 实测
// 运行：node test/e2e.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '..');
const scriptPath = path.join(projectRoot, 'currency-to-cny.user.js');
const scriptSource = fs.readFileSync(scriptPath, 'utf8');
const screenshotDir = path.join(__dirname, 'screenshots');
fs.mkdirSync(screenshotDir, { recursive: true });

const results = [];
function check(name, cond, detail) {
  results.push({ name, ok: !!cond, detail });
  console.log((cond ? '  ✓ ' : '  ✗ ') + name + (cond || detail === undefined ? '' : '  → ' + String(detail).slice(0, 300)));
}

function findChrome() {
  const home = os.homedir();
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    path.join(home, 'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
    path.join(home, 'Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell'),
  ].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  try { return chromium.executablePath(); } catch (_) { return undefined; }
}

function startServer() {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(__dirname, path.normalize(urlPath).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(__dirname) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// 在页面里注入 GM_* 兼容层（真实环境由 Tampermonkey 提供）
const GM_SHIM = `
  window.GM_getValue = function (k, d) { try { const v = localStorage.getItem('gm:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  window.GM_setValue = function (k, v) { try { localStorage.setItem('gm:' + k, JSON.stringify(v)); } catch (e) {} };
  window.GM_xmlhttpRequest = function (opts) {
    const ctrl = new AbortController();
    const timer = setTimeout(function () { ctrl.abort(); }, opts.timeout || 12000);
    fetch(opts.url, { signal: ctrl.signal, headers: opts.headers || {} }).then(function (r) {
      return r.text().then(function (text) { clearTimeout(timer); opts.onload && opts.onload({ status: r.status, responseText: text }); });
    }).catch(function (e) { clearTimeout(timer); opts.onerror && opts.onerror(e); });
  };
  window.GM_registerMenuCommand = function (name, fn) { (window.__GM_MENU__ = window.__GM_MENU__ || []).push({ name: name, fn: fn }); };
`;

async function injectUserscript(page) {
  await page.evaluate(scriptSource);
}

async function waitReady(page, timeout = 25000) {
  await page.waitForFunction(() => {
    const api = window.__CCY_CNY__;
    return api && api.getState().ratesState === 'ready' && window.getComputedStyle(document.getElementById('ccy-cny-ui-host')).position === 'fixed';
  }, null, { timeout });
  // 等待首屏扫描结束
  await page.waitForTimeout(1200);
}

const browserPath = findChrome();
console.log('使用浏览器:', browserPath);

const server = await startServer();
const base = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ executablePath: browserPath, headless: true, args: ['--no-sandbox'] });
let failed = 0;

try {
  // ========== 1. 英文复刻页（模拟 cloud.isif.net/pricing） ==========
  console.log('\n[1] 本地复刻页 fixture.html（en-US）');
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 1400 }, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' });
    await ctx.addInitScript(GM_SHIM);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base + '/fixture.html', { waitUntil: 'load' });
    await page.screenshot({ path: path.join(screenshotDir, 'fixture-before.png'), fullPage: true });
    await injectUserscript(page);
    await waitReady(page);

    const state = await page.evaluate(() => window.__CCY_CNY__.getState());
    check('汇率加载成功（ratesState=ready）', state.ratesState === 'ready', JSON.stringify(state).slice(0, 200));
    check('主汇率来自 open.er-api.com', state.rates.source === 'open.er-api.com', state.rates.source);
    check('包含 160+ 法定货币', Object.keys(state.rates.cnyPer).length > 160, Object.keys(state.rates.cnyPer).length);
    check('包含加密货币 BTC/ETH/USDT', ['BTC', 'ETH', 'USDT'].every((c) => state.rates.cnyPer[c] > 0), JSON.stringify({ BTC: state.rates.cnyPer.BTC, ETH: state.rates.cnyPer.ETH }));

    const rate = state.rates.cnyPer;
    const fmt = async (v) => page.evaluate((x) => window.__CCY_CNY__.core.formatCny(x), v);
    const text = (sel) => page.evaluate((s) => { const el = document.querySelector(s); return el ? el.textContent.replace(/\s+/g, ' ').trim() : null; }, sel);
    const eur = rate.EUR;

    check('hero: €1.67 → 人民币', (await text('#hero-vm')) === (await fmt(1.67 * eur)) + ' 起', await text('#hero-vm'));
    const prices = await page.evaluate(() => Array.from(document.querySelectorAll('.price-table__price')).map((el) => el.textContent.trim()));
    check('价格表所有价格均以 ¥ 开头', prices.length >= 10 && prices.every((p) => p.startsWith('¥')), prices.join(' | '));
    check('表格首行 €3.00 换算正确', prices[0] === (await fmt(3 * eur)), prices[0]);

    check('德式 1.234,50 €', (await text('#fmt-de')) === (await fmt(1234.5 * eur)), await text('#fmt-de'));
    check('法式 1 234,56 €', (await text('#fmt-fr')) === (await fmt(1234.56 * eur)), await text('#fmt-fr'));
    check('C$25.00 → CAD', (await text('#fmt-ca')) === (await fmt(25 * rate.CAD)), await text('#fmt-ca'));
    check('A$25.00 → AUD', (await text('#fmt-au')) === (await fmt(25 * rate.AUD)), await text('#fmt-au'));
    check('S$25.00 → SGD', (await text('#fmt-sg')) === (await fmt(25 * rate.SGD)), await text('#fmt-sg'));
    check('USD 5.00 前缀代码', (await text('#fmt-code')) === (await fmt(5 * rate.USD)), await text('#fmt-code'));
    check('100 usd 小写代码', (await text('#fmt-lower')) === (await fmt(100 * rate.USD)), await text('#fmt-lower'));
    check('中文名称 5美元 / 12 英镑', (await text('#fmt-cn-name')) === '售价 ' + (await fmt(5 * rate.USD)) + '，约 ' + (await fmt(12 * rate.GBP)), await text('#fmt-cn-name'));
    check('人民币 ¥88.00 保持不变', (await text('#fmt-cny')) === '人民币价格 ¥88.00 保持不变', await text('#fmt-cny'));
    check('CN¥100 / RMB 200 保持不变', (await text('#fmt-rmb')) === 'CN¥100 / RMB 200', await text('#fmt-rmb'));
    check('JPY 1,200 代码后缀', (await text('#fmt-jpy')) === (await fmt(1200 * rate.JPY)), await text('#fmt-jpy'));
    check('₩15,000 韩元', (await text('#fmt-krw')) === (await fmt(15000 * rate.KRW)), await text('#fmt-krw'));
    check('₹499 印度卢比', (await text('#fmt-inr')) === (await fmt(499 * rate.INR)), await text('#fmt-inr'));
    check('R$ 120,00 巴西雷亚尔', (await text('#fmt-brl')) === (await fmt(120 * rate.BRL)), await text('#fmt-brl'));
    check('0.5 ETH / 2 BTC / 100 USDT', (await text('#fmt-crypto')) === `${await fmt(0.5 * rate.ETH)} / ${await fmt(2 * rate.BTC)} / ${await fmt(100 * rate.USDT)}`, await text('#fmt-crypto'));
    check('$0.005 子分金额精度', (await text('#fmt-sub')) === 'µ-price ' + (await fmt(0.005 * rate.USD)), await text('#fmt-sub'));
    check('版本号 / 百分比 / 日期不误伤', (await text('#fmt-version')) === 'Version 1.2.3 · Save 20% · 12/23/2026', await text('#fmt-version'));
    check('句中金额 $10.00 和 €5 – €10', (await text('#fmt-sentence')) === `The plan costs ${await fmt(10 * rate.USD)} per month, and the add-on is ${await fmt(5 * eur)} – ${await fmt(10 * eur)}.`, await text('#fmt-sentence'));

    check('拆分节点 Amazon 风 $14.99', (await text('#split-amazon')) === (await fmt(14.99 * rate.USD)), await text('#split-amazon'));
    check('拆分节点 € 25,50', (await text('#split-eu')) === (await fmt(25.5 * eur)), await text('#split-eu'));

    check('contenteditable 不改动', (await text('#editable-zone')) === 'Type here: $5.00 stays as typed.', await text('#editable-zone'));
    check('code 区域不改动', (await text('#code-zone')) === 'npm install --budget "$5.00"', await text('#code-zone'));
    check('input 值不改动', (await page.inputValue('#input-zone')) === '$5.00', await page.inputValue('#input-zone'));

    // 动态内容
    await page.waitForFunction(() => { const el = document.getElementById('dynamic-price'); return el && el.textContent.startsWith('¥'); }, null, { timeout: 15000 }).catch(() => {});
    check('延迟插入的动态价格 $9.99 被换算', (await text('#dynamic-price')) === (await fmt(9.99 * rate.USD)), await text('#dynamic-price'));
    await page.waitForFunction(() => { const el = document.getElementById('mutating-price'); return el && el.textContent.startsWith('Now ¥'); }, null, { timeout: 15000 }).catch(() => {});
    check('文本节点被框架改写后 $12.50 重新换算', (await text('#mutating-price')) === 'Now ' + (await fmt(12.5 * rate.USD)), await text('#mutating-price'));

    const title = await page.getAttribute('#hero-vm', 'title');
    check('不再改写页面元素 title', title === null, title);

    // 悬停恢复原文
    const heroCny = await text('#hero-vm');
    await page.hover('#hero-vm');
    await page.waitForTimeout(150);
    check('悬停已换算金额恢复原文', (await text('#hero-vm')) === '€1.67 起', await text('#hero-vm'));
    await page.waitForTimeout(450);
    check('悬停期间保持原文，不被重复换算', (await text('#hero-vm')) === '€1.67 起', await text('#hero-vm'));
    await page.mouse.move(2, 2);
    await page.waitForTimeout(250);
    check('移开鼠标后恢复人民币显示', (await text('#hero-vm')) === heroCny, await text('#hero-vm'));

    const firstPriceCny = await text('.price-table__price');
    await page.hover('.price-table__price');
    await page.waitForTimeout(150);
    const firstPriceHover = await text('.price-table__price');
    check('悬停表格价格恢复原币种', /^€/.test(firstPriceHover), firstPriceHover);
    await page.mouse.move(2, 2);
    await page.waitForTimeout(250);
    check('移开表格价格后恢复人民币', (await text('.price-table__price')) === firstPriceCny, await text('.price-table__price'));

    const splitCny = await text('#split-amazon');
    await page.hover('#split-amazon');
    await page.waitForTimeout(150);
    check('悬停拆分节点价格恢复原文', (await text('#split-amazon')) === '$14.99', await text('#split-amazon'));
    await page.mouse.move(2, 2);
    await page.waitForTimeout(250);
    check('移开拆分节点价格后恢复人民币', (await text('#split-amazon')) === splitCny, await text('#split-amazon'));

    const sentenceCny = await text('#fmt-sentence');
    await page.hover('#fmt-sentence');
    await page.waitForTimeout(150);
    check('悬停含多个金额的句子整段恢复原文', (await text('#fmt-sentence')) === 'The plan costs $10.00 per month, and the add-on is €5 – €10.', await text('#fmt-sentence'));
    await page.mouse.move(2, 2);
    await page.waitForTimeout(250);
    check('移开含多个金额的句子后恢复人民币', (await text('#fmt-sentence')) === sentenceCny, await text('#fmt-sentence'));

    await page.screenshot({ path: path.join(screenshotDir, 'fixture-after.png'), fullPage: true });

    // UI 面板与开关
    const uiInfo = await page.evaluate(() => {
      const host = document.getElementById('ccy-cny-ui-host');
      if (!host || !host.shadowRoot) return null;
      const pill = host.shadowRoot.querySelector('.pill');
      pill.click();
      const panel = host.shadowRoot.querySelector('.panel');
      const status = host.shadowRoot.querySelector('.status').textContent;
      const count = host.shadowRoot.querySelector('.count').textContent;
      const rateText = host.shadowRoot.querySelector('.rate').textContent;
      const timeText = host.shadowRoot.querySelector('.time').textContent;
      const pillText = pill.textContent.replace(/\s+/g, ' ').trim();
      return { panelHidden: panel.hidden, status, count, rateText, timeText, pillText };
    });
    check('悬浮按钮与面板存在且可展开', uiInfo && uiInfo.panelHidden === false, JSON.stringify(uiInfo));
    check('面板显示状态/汇率', uiInfo && uiInfo.status === '已开启' && uiInfo.rateText === `1 USD = ¥${rate.USD.toFixed(4)}`, JSON.stringify(uiInfo));
    check('面板显示换算时间', uiInfo && /\d{2}\/\d{2}/.test(uiInfo.timeText), uiInfo && uiInfo.timeText);

    const panelCountBefore = Number((uiInfo && uiInfo.count || '').replace(/[^\d]/g, ''));
    check('面板统计已换算数量', panelCountBefore > 20, panelCountBefore);
    await page.screenshot({ path: path.join(screenshotDir, 'fixture-panel.png') });

    // 点击“暂停换算” → 还原原文
    await page.evaluate(() => document.getElementById('ccy-cny-ui-host').shadowRoot.querySelector('.toggle').click());
    await page.waitForTimeout(600);
    check('点击暂停后 hero 恢复原文', (await text('#hero-vm')) === '€1.67 起', await text('#hero-vm'));
    check('点击暂停后拆分价格恢复原文', (await text('#split-amazon')) === '$14.99', await text('#split-amazon'));
    const offState = await page.evaluate(() => window.__CCY_CNY__.getState());
    check('暂停后记录清空', offState.counts === 0 && offState.records === 0, JSON.stringify(offState.counts));
    await page.screenshot({ path: path.join(screenshotDir, 'fixture-paused.png'), fullPage: true });

    // 再次点击开启 → 重新换算
    await page.evaluate(() => document.getElementById('ccy-cny-ui-host').shadowRoot.querySelector('.toggle').click());
    await page.waitForTimeout(1200);
    check('再次开启后重新换算', (await text('#hero-vm')) === (await fmt(1.67 * eur)) + ' 起', await text('#hero-vm'));

    // 刷新汇率按钮可用
    await page.evaluate(() => document.getElementById('ccy-cny-ui-host').shadowRoot.querySelector('.refresh').click());
    await page.waitForTimeout(2000);
    const afterRefresh = await page.evaluate(() => window.__CCY_CNY__.getState());
    check('刷新汇率后仍正常', afterRefresh.ratesState === 'ready' && (await text('#hero-vm')).startsWith('¥'), afterRefresh.ratesState);

    check('页面无脚本报错', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ========== 2. 中文页 fixture-zh.html ==========
  console.log('\n[2] 中文页 fixture-zh.html（zh-CN）');
  {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' });
    await ctx.addInitScript(GM_SHIM);
    const page = await ctx.newPage();
    await page.goto(base + '/fixture-zh.html', { waitUntil: 'load' });
    await injectUserscript(page);
    await waitReady(page);
    const state = await page.evaluate(() => window.__CCY_CNY__.getState());
    const rate = state.rates.cnyPer;
    const fmt = async (v) => page.evaluate((x) => window.__CCY_CNY__.core.formatCny(x), v);
    const text = (sel) => page.evaluate((s) => document.querySelector(s).textContent.trim(), sel);

    check('langKind 识别为 zh', state.langKind === 'zh', state.langKind);
    check('US$1,234.50', (await text('#zh-usd')) === (await fmt(1234.5 * rate.USD)), await text('#zh-usd'));
    check('€1,234.50', (await text('#zh-eur')) === (await fmt(1234.5 * rate.EUR)), await text('#zh-eur'));
    check('£1,234.50', (await text('#zh-gbp')) === (await fmt(1234.5 * rate.GBP)), await text('#zh-gbp'));
    check('JP¥1,234.50', (await text('#zh-jpy')) === (await fmt(1234.5 * rate.JPY)), await text('#zh-jpy'));
    check('¥1,234.50 人民币不变', (await text('#zh-cny')) === '¥1,234.50（人民币，不应变动）', await text('#zh-cny'));
    check('HK$1,234.50', (await text('#zh-hkd')) === (await fmt(1234.5 * rate.HKD)), await text('#zh-hkd'));
    check('NT$1,234.50', (await text('#zh-twd')) === (await fmt(1234.5 * rate.TWD)), await text('#zh-twd'));
    check('₩1,234.50', (await text('#zh-krw')) === (await fmt(1234.5 * rate.KRW)), await text('#zh-krw'));
    check('SGD 1,234.50（nbsp）', (await text('#zh-sgd')) === (await fmt(1234.5 * rate.SGD)), await text('#zh-sgd'));
    check('AU$1,234.50', (await text('#zh-aud')) === (await fmt(1234.5 * rate.AUD)), await text('#zh-aud'));
    check('CA$1,234.50', (await text('#zh-cad')) === (await fmt(1234.5 * rate.CAD)), await text('#zh-cad'));
    check('CHF 1,234.50（nbsp）', (await text('#zh-chf')) === (await fmt(1234.5 * rate.CHF)), await text('#zh-chf'));
    check('KWD 1,234.50（三位小数币种千分位）', (await text('#zh-kwd')) === (await fmt(1234.5 * rate.KWD)), await text('#zh-kwd'));
    check('RUB 1,234.50', (await text('#zh-rub')) === (await fmt(1234.5 * rate.RUB)), await text('#zh-rub'));
    check('中文名称 1,234.50 美元 / 200 欧元', (await text('#zh-name')) === `价格 ${await fmt(1234.5 * rate.USD)}，另收 ${await fmt(200 * rate.EUR)}`, await text('#zh-name'));
    await page.screenshot({ path: path.join(screenshotDir, 'fixture-zh-after.png'), fullPage: true });
    await ctx.close();
  }

  // ========== 3. translate="no" / notranslate 页面（复刻 agentes.chat/zh） ==========
  console.log('\n[3] translate="no" 页面 fixture-translate.html（zh-Hans，复刻 agentes.chat）');
  {
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 }, locale: 'zh-CN', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' });
    await ctx.addInitScript(GM_SHIM);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(base + '/fixture-translate.html', { waitUntil: 'load' });
    await injectUserscript(page);
    await waitReady(page);
    const state = await page.evaluate(() => window.__CCY_CNY__.getState());
    const rate = state.rates.cnyPer;
    const fmt = async (v) => page.evaluate((x) => window.__CCY_CNY__.core.formatCny(x), v);
    const text = (sel) => page.evaluate((s) => document.querySelector(s).textContent.replace(/\s+/g, ' ').trim(), sel);

    check('html[translate="no"] 页面仍被扫描', state.counts > 0, JSON.stringify({ counts: state.counts, records: state.records }));
    check('$24 → 人民币', (await text('#tr-price')) === (await fmt(24 * rate.USD)), await text('#tr-price'));
    check('中文句子「每年省 $60」→ 人民币', (await text('#tr-save')) === '每年省 ' + (await fmt(60 * rate.USD)), await text('#tr-save'));
    check('「每月 $30」→ 人民币', (await text('#tr-monthly')) === '每月 ' + (await fmt(30 * rate.USD)), await text('#tr-monthly'));
    check('body.notranslate 内价格 $4 仍换算', (await text('#tr-addon')) === '最多 15 人，每增加一人每月 ' + (await fmt(4 * rate.USD)), await text('#tr-addon'));
    check('.notranslate 子区域 $0.99 仍换算', (await text('#tr-notranslate')) === (await fmt(0.99 * rate.USD)), await text('#tr-notranslate'));
    check('.ccy-cny-skip 显式跳过区域不改动', (await text('#tr-skip')) === '$5.00', await text('#tr-skip'));
    check('拆分节点 $14.99 → 人民币', (await text('#tr-split')) === (await fmt(14.99 * rate.USD)), await text('#tr-split'));

    const priceCny = await text('#tr-price');
    await page.hover('#tr-price');
    await page.waitForTimeout(150);
    check('translate="no" 页面悬停价格恢复原文 $24', (await text('#tr-price')) === '$24', await text('#tr-price'));
    await page.mouse.move(2, 2);
    await page.waitForTimeout(250);
    check('移开后恢复人民币', (await text('#tr-price')) === priceCny, await text('#tr-price'));

    await page.screenshot({ path: path.join(screenshotDir, 'fixture-translate-after.png'), fullPage: true });
    check('translate="no" 页面无脚本报错', errors.length === 0, errors.join(' | '));
    await ctx.close();
  }

  // ========== 4. 真实站点 https://cloud.isif.net/pricing ==========
  console.log('\n[4] 真实站点 https://cloud.isif.net/pricing');
  {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 1400 },
      locale: 'zh-CN',
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    });
    await ctx.addInitScript(GM_SHIM);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    // 等待目录接口渲染出价格；Cloudflare 人机验证偶发拦截时重试
    let before = { count: 0, samples: [], failed: true };
    for (let attempt = 0; attempt < 3; attempt++) {
      await page.goto('https://cloud.isif.net/pricing', { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForFunction(() => document.querySelectorAll('.price-table__price').length > 0 || /加载失败|Could not load/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => {});
      before = await page.evaluate(() => {
        const els = Array.from(document.querySelectorAll('.price-table__price'));
        return { count: els.length, samples: els.map((e) => e.textContent.trim()), failed: /加载失败|Could not load/.test(document.body.innerText) };
      });
      if (before.count > 0 && !before.failed) break;
      console.log('  第 ' + (attempt + 1) + ' 次加载被人机验证/网络拦截，重试…');
      await page.waitForTimeout(2500);
    }
    console.log('  页面原始价格数量:', before.count, '示例:', before.samples.slice(0, 6).join(' | '));
    if (before.failed || before.count === 0) {
      check('真实站点价格列表加载（受 Cloudflare 人机验证影响，跳过断言）', false, JSON.stringify(before).slice(0, 200));
    } else {
      await page.screenshot({ path: path.join(screenshotDir, 'live-isif-before.png'), fullPage: true });
      await injectUserscript(page);
      await waitReady(page);
      await page.waitForFunction(() => {
        const el = document.querySelector('.price-table__price');
        return el && el.textContent.trim().startsWith('¥');
      }, null, { timeout: 15000 }).catch(() => {});
      const state = await page.evaluate(() => window.__CCY_CNY__.getState());
      const rate = state.rates.cnyPer;
      const after = await page.evaluate(() => Array.from(document.querySelectorAll('.price-table__price')).map((e) => e.textContent.trim()));
      const fmt = async (v) => page.evaluate((x) => window.__CCY_CNY__.core.formatCny(x), v);
      const symbolMap = { '€': 'EUR', '$': 'USD', '£': 'GBP', '¥': 'JPY', '₩': 'KRW', '₹': 'INR', '₽': 'RUB' };
      const isPlaceholder = (t) => !/[0-9]/.test(t);
      let allOk = after.length === before.samples.length && after.length > 0;
      const mismatches = [];
      let realCount = 0;
      for (let i = 0; i < before.samples.length; i++) {
        const orig = before.samples[i];
        if (isPlaceholder(orig)) {
          if (after[i] !== orig) { allOk = false; mismatches.push(`${orig} 占位符被改动为 ${after[i]}`); }
          continue;
        }
        realCount++;
        const sym = orig.charAt(0);
        const cur = symbolMap[sym];
        if (!cur) { mismatches.push(`未知币种: ${orig}`); allOk = false; continue; }
        const num = parseFloat(orig.replace(/[^0-9.,]/g, '').replace(/,/g, ''));
        const expected = await fmt(num * rate[cur]);
        if (after[i] !== expected) { allOk = false; mismatches.push(`${orig} → ${after[i]} (期望 ${expected})`); }
      }
      check('真实价格表全部换算为人民币', allOk && realCount > 0, mismatches.slice(0, 3).join(' ; ') || `共 ${realCount} 个有效价格`);
      check('页面中不再残留原币种价格元素文本', after.filter((t) => !isPlaceholder(t)).every((t) => t.startsWith('¥')), after.slice(0, 5).join(' | '));
      const hero = await page.evaluate(() => Array.from(document.querySelectorAll('.price-table__price')).slice(0, 6).map((e) => e.textContent.trim()));
      console.log('  换算后示例:', hero.join(' | '));
      await page.screenshot({ path: path.join(screenshotDir, 'live-isif-after.png'), fullPage: true });
      check('真实站点注入后无脚本错误', errors.length === 0, errors.join(' | '));
    }
    await ctx.close();
  }

  // ========== 5. 主汇率接口失败时的降级 ==========
  console.log('\n[5] 主接口不可用时的降级测试（屏蔽 open.er-api.com）');
  {
    const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36' });
    await ctx.addInitScript(GM_SHIM + `
      (function () {
        const orig = window.GM_xmlhttpRequest;
        window.GM_xmlhttpRequest = function (opts) {
          if (/open\\.er-api\\.com/.test(opts.url)) { setTimeout(function () { opts.onerror && opts.onerror(new Error('blocked in test')); }, 10); return; }
          return orig(opts);
        };
      })();
    `);
    const page = await ctx.newPage();
    await page.goto(base + '/fixture-zh.html', { waitUntil: 'load' });
    await injectUserscript(page);
    await waitReady(page);
    const state = await page.evaluate(() => window.__CCY_CNY__.getState());
    check('主接口失败后仍获得汇率', state.ratesState === 'ready' && state.rates.cnyPer.USD > 1, JSON.stringify({ state: state.ratesState, source: state.rates && state.rates.source }).slice(0, 200));
    check('降级来源为 frankfurter.dev 或 currency-api', ['frankfurter.dev', 'currency-api'].includes(state.rates.source), state.rates.source);
    check('降级后仍正常换算', (await page.evaluate(() => document.getElementById('zh-usd').textContent)).startsWith('¥'), await page.evaluate(() => document.getElementById('zh-usd').textContent));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.close();
}

const failedCount = results.filter((r) => !r.ok).length;
console.log(`\n===== E2E 结果：${results.length - failedCount} / ${results.length} 通过 =====`);
if (failedCount) {
  failed = 1;
  for (const r of results.filter((x) => !x.ok)) console.log('失败:', r.name, r.detail);
  process.exit(1);
}