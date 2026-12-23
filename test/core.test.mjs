// 运行：node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const scriptPath = path.resolve(__dirname, '..', 'currency-to-cny.user.js');
const src = fs.readFileSync(scriptPath, 'utf8');

// 从油猴脚本中抽取纯逻辑核心（CORE START ~ CORE END）
function loadCore() {
  const start = src.indexOf('const CORE = (() => {');
  const end = src.indexOf('* CORE END');
  assert.ok(start > 0 && end > start, '未找到 CORE 标记');
  const body = src.slice(start, end);
  const code = body.slice(0, body.lastIndexOf('/*'));
  const ctx = { console };
  vm.createContext(ctx);
  return vm.runInContext(code + '\n; CORE;', ctx);
}

const CORE = loadCore();

// 固定测试汇率（1 单位外币 = X 人民币）
const RATES = {
  CNY: 1, USD: 7.0, EUR: 7.8, GBP: 9.1, JPY: 0.045, HKD: 0.9, TWD: 0.22, KRW: 0.005,
  INR: 0.085, BRL: 1.3, KWD: 22.8, BHD: 18.5, CHF: 8.1, RUB: 0.08, THB: 0.2, VND: 0.00028,
  SGD: 5.4, AUD: 4.6, CAD: 5.1, NZD: 4.2, SEK: 0.66, PLN: 1.75, BTC: 500000, ETH: 25000,
  USDT: 7.0, USDC: 7.0, SOL: 900,
};

const zh = CORE.createConverter(RATES, 'zh');
const en = CORE.createConverter(RATES, 'other');
const ja = CORE.createConverter(RATES, 'ja');

const conv = (c, text) => c.analyze(text).convertedText;

test('基础符号换算', () => {
  assert.equal(conv(en, 'From $5.00/mo'), 'From ¥35.00/mo');
  assert.equal(conv(en, 'Price: $1,234.56'), 'Price: ¥8,641.92');
  assert.equal(conv(en, '€19.99'), '€19.99'.replace('€19.99', '¥155.92'));
  assert.equal(conv(en, '£10'), '¥91.00');
  assert.equal(conv(en, '₩15,000'), '¥75.00');
  assert.equal(conv(en, '₹499'), '¥42.42');
  assert.equal(conv(en, '฿250'), '¥50.00');
  assert.equal(conv(en, '₽1,000'), '¥80.00');
  assert.equal(conv(en, '₺100'), '₺100'); // TRY 不在测试汇率表里 → 保持原样
});

test('Intl 常见前缀符号（zh-CN / en-US）', () => {
  assert.equal(conv(zh, 'US$1,234.50'), '¥8,641.50');
  assert.equal(conv(zh, 'HK$100'), '¥90.00');
  assert.equal(conv(zh, 'NT$320'), '¥70.40');
  assert.equal(conv(zh, 'AU$10'), '¥46.00');
  assert.equal(conv(zh, 'CA$10'), '¥51.00');
  assert.equal(conv(zh, 'SGD\u00A01,234.50'), '¥6,666.30');
  assert.equal(conv(zh, 'CHF\u00A09.90'), '¥80.19');
  assert.equal(conv(en, 'R$ 120,00'), '¥156.00');
  assert.equal(conv(en, 'C$25'), '¥127.50');
  assert.equal(conv(en, 'A$25'), '¥115.00');
  assert.equal(conv(en, 'S$25'), '¥135.00');
});

test('¥ / ￥ 的歧义处理', () => {
  assert.equal(conv(zh, '¥1,234.50'), '¥1,234.50'); // 中文页：人民币，不动
  assert.equal(conv(en, '¥1,234.50'), '¥55.55');   // 非中文页：日元
  assert.equal(conv(ja, '￥1,200'), '¥54.00');
  assert.equal(conv(zh, 'JP¥1,200'), '¥54.00');
  assert.equal(conv(zh, 'CN¥100'), 'CN¥100');      // 已是人民币
  assert.equal(conv(en, 'CN¥100'), 'CN¥100');
  assert.equal(conv(en, 'JPY 1,200'), '¥54.00');
  assert.equal(conv(en, '人民币价格 ¥88.00 保持不变'), '人民币价格 ¥88.00 保持不变');
  assert.equal(conv(en, 'RMB ¥88.00'), 'RMB ¥88.00');
});

test('代码前后缀与大小写', () => {
  assert.equal(conv(en, '5.00 USD'), '¥35.00');
  assert.equal(conv(en, '5.00USD'), '¥35.00');
  assert.equal(conv(en, 'USD 5.00'), '¥35.00');
  assert.equal(conv(en, '100 usd'), '¥700.00');    // 常见币种允许小写
  assert.equal(conv(en, '100 TRY'), '100 TRY');    // 无汇率
  assert.equal(conv(en, '100 try'), '100 try');    // 小写歧义词不识别
  assert.equal(conv(en, '1.234 KWD'), '¥28.14');   // 三位小数货币
  assert.equal(conv(en, '9.90 KWD'), '¥225.72');
  assert.equal(conv(en, '1.234'), '1.234');        // 无货币标记不处理
  assert.equal(conv(en, '12.5 BHD'), '¥231.25');
});

test('欧式 / 法语数字格式', () => {
  assert.equal(conv(en, '1.234,50 €'), '¥9,629.10');
  assert.equal(conv(en, '1 234,56 €'), '¥9,629.57');
  assert.equal(conv(en, '12,50 €'), '¥97.50');
  assert.equal(conv(en, "1'234.56 CHF"), '¥9,999.94');
  assert.equal(conv(en, '1.234,50 $'), '¥8,641.50');
});

test('中文名称后缀', () => {
  assert.equal(conv(zh, '售价 5美元'), '售价 ¥35.00');
  assert.equal(conv(zh, '约 12 英镑'), '约 ¥109.20');
  assert.equal(conv(zh, '100日元'), '¥4.50');
  assert.equal(conv(zh, '价格 1,200 港元'), '价格 ¥1,080.00');
  assert.equal(conv(zh, '5000韩元'), '¥25.00');
  assert.equal(conv(zh, '15,000원'), '¥75.00');
  assert.equal(conv(zh, '2 BTC'), '¥1,000,000.00');
  assert.equal(conv(en, '5 euros'), '¥39.00');
  assert.equal(conv(en, '5 dollars'), '¥35.00');
  assert.equal(conv(en, '100 yen'), '¥4.50');
  assert.equal(conv(en, '10 Swiss francs'), '¥81.00');
});

test('子分金额与精度', () => {
  assert.equal(conv(en, '$0.005'), '¥0.035');
  assert.equal(conv(en, '₹0.50'), '¥0.0425');
  assert.equal(conv(en, '¥0.05'), '¥0.00225');
  assert.equal(conv(en, '1000 VND'), '¥0.28');
});

test('不误伤普通数字与标识', () => {
  assert.equal(conv(en, 'Version 1.2.3'), 'Version 1.2.3');
  assert.equal(conv(en, 'Save 20% today'), 'Save 20% today');
  assert.equal(conv(en, '12/23/2026'), '12/23/2026');
  assert.equal(conv(en, 'SKU-12345'), 'SKU-12345');
  assert.equal(conv(en, 'ABC5 USD'), 'ABC5 USD');
  assert.equal(conv(en, '$5k'), '$5k');
  assert.equal(conv(en, '$5px'), '$5px');
  assert.equal(conv(en, 'USD'), 'USD');
  assert.equal(conv(en, '100 USDx'), '100 USDx');
});

test('同段多个金额与范围', () => {
  assert.equal(conv(en, 'Was $10.00 now $7.50'), 'Was ¥70.00 now ¥52.50');
  assert.equal(conv(en, '€5 – €10'), '¥39.00 – ¥78.00');
  assert.equal(conv(en, '$5 USD 10 EUR'), '¥35.00 ¥78.00');
  const r = en.analyze('$5 USD 10 EUR');
  assert.equal(r.hits.length, 2);
  assert.equal(r.hits[0].currency, 'USD');
  assert.equal(r.hits[1].currency, 'EUR');
  assert.equal(conv(en, '-$5.00'), '-¥35.00');
  assert.equal(conv(en, '$5.00+'), '¥35.00+');
});

test('加密与 4 位代码', () => {
  assert.equal(conv(en, '0.5 ETH'), '¥12,500.00');
  assert.equal(conv(en, '100 USDT'), '¥700.00');
  assert.equal(conv(en, '100 USDC'), '¥700.00');
  assert.equal(conv(en, '2 SOL'), '¥1,800.00');
  assert.equal(conv(en, '1 USDTx'), '1 USDTx');
});

test('parseAmount 边界', () => {
  assert.equal(CORE.parseAmount('1,234.56', 'USD'), 1234.56);
  assert.equal(CORE.parseAmount('1.234,56', 'EUR'), 1234.56);
  assert.equal(CORE.parseAmount('1 234,56', 'EUR'), 1234.56);
  assert.equal(CORE.parseAmount('1,234', 'USD'), 1234);
  assert.equal(CORE.parseAmount('1.234', 'USD'), 1234);
  assert.equal(CORE.parseAmount('1.234', 'KWD'), 1.234);
  assert.equal(CORE.parseAmount('0.005', 'USD'), 0.005);
  assert.equal(CORE.parseAmount('0,005', 'USD'), 0.005);
  assert.equal(CORE.parseAmount('1234,56', 'EUR'), 1234.56);
  assert.equal(CORE.parseAmount('1234.567', 'USD'), 1234.567);
  assert.equal(CORE.parseAmount('1.2.3', 'USD'), null);
  assert.equal(CORE.parseAmount('1,23,456', 'USD'), null);
  assert.equal(CORE.parseAmount('12,34', 'USD'), 12.34);
  assert.equal(CORE.parseAmount('123456789', 'USD'), 123456789);
});

test('formatCny 格式', () => {
  assert.equal(CORE.formatCny(35), '¥35.00');
  assert.equal(CORE.formatCny(8641.9233), '¥8,641.92');
  assert.equal(CORE.formatCny(0.03352), '¥0.0335');
  assert.equal(CORE.formatCny(0.000536), '¥0.000536');
  assert.equal(CORE.formatCny(0.5), '¥0.50');
});

test('analyzeStandalone 仅匹配完整金额', () => {
  assert.ok(zh.analyzeStandalone('$5.00'));
  assert.ok(zh.analyzeStandalone('  $5.00  '));
  assert.equal(zh.analyzeStandalone('$5.00 /mo'), null);
  assert.equal(zh.analyzeStandalone('From $5.00'), null);
  assert.equal(zh.analyzeStandalone('$5.00 $6.00'), null);
});