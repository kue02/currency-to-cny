# 全球货币 → 人民币（油猴脚本）

油猴（Tampermonkey / Violentmonkey）脚本：自动识别网页上显示的各国货币金额，按最新汇率换算成人民币（¥）。



* 脚本文件：`currency-to-cny.user.js`（单文件，直接安装即可）

* 实测页面：[https://cloud.isif.net/pricing](https://cloud.isif.net/pricing)（原价 € 全部换算为 ¥，悬停金额可恢复原文）



| 换算前                                            | 换算后                                          |
| ---------------------------------------------- | -------------------------------------------- |
| ![before](test/screenshots/fixture-before.png) | ![after](test/screenshots/fixture-after.png) |

真实站点实测截图：`test/screenshots/live-isif-after.png`

## 安装



1. 在浏览器安装油猴扩展：[Tampermonkey](https://www.tampermonkey.net/)（Chrome / Edge / Firefox / Safari 均可）。

2. 安装脚本（任选其一）：

* 打开 `currency-to-cny.user.js`，全选复制，在 Tampermonkey 仪表盘里「添加新脚本」，替换全部内容并保存；

* 或者把 `currency-to-cny.user.js` 直接拖进浏览器窗口，按提示安装。

1. 打开任意含外币价格的网页（如 [https://cloud.isif.net/pricing](https://cloud.isif.net/pricing)），右下角出现 `¥` 小按钮即已生效。

## 功能



* **自动识别常见写法**


  * 符号：`$ € £ ¥ ￥ ₩ ₹ ₽ ₺ ₴ ₪ ₫ ฿ ₱ ₦ ...` 及带前缀的 `US$ CA$ C$ AU$ A$ HK$ NT$ SG$ S$ MX$ R$ CHF ...`

  * 代码：`USD 5`、`5.00 USD`、`100 USDT`、`5.00USD` 等（常见币种也支持小写 `usd`）

  * 名称：`5美元`、`12 英镑`、`1,200 日元`、`100 yen`、`5 euros`、`15,000원`、`￥1,200`

  * 数字格式：`1,234.56`、`1.234,56`、`1 234,56`、`1'234.56`，以及 `$0.005` 这类子分金额（自动提高小数位精度）

  * 加密货币：`BTC ETH USDT USDC BNB SOL XRP DOGE ...` 等 30+ 常见币种

* **动态内容**：`MutationObserver` 监听 DOM，SPA 延迟加载、前端重渲染的价格会自动换算；文字被改写后会重新换算

* **拆分节点**：能把 `<span>$</span><span>14</span><span>.99</span>` 这类跨标签拼接的价格合并换算

* **不误伤**：`script/style/code/pre/textarea/input/contenteditable/.ccy-cny-skip` 区域跳过；页面根元素带 `translate="no"` 或 `.notranslate`（常见于禁用浏览器翻译的站点）不会被跳过；版本号 `1.2.3`、百分比、日期、`$5k`、`SKU-12345` 不处理

* **悬停看原价**：鼠标悬浮到已换算的金额上时，文字临时恢复为原币种原文（如 `$24`），移开后恢复人民币显示；不会改写页面原有 `title` 属性
* **可还原**：右下角面板或油猴菜单一键「暂停换算」恢复网页原文，再点即恢复换算

* **多接口降级**：主接口不可用时自动切换备用接口；汇率本地缓存 1 小时，到期后台刷新，刷新后页面重新换算

## 汇率来源

按顺序自动降级，均无需 API Key：



1. [open.er-api.com](https://open.er-api.com/)（ExchangeRate-API 免费接口，166 种法定货币，每日更新）

2. [api.frankfurter.dev](https://frankfurter.dev/)（欧洲央行参考汇率，约 30 种主要货币）

3. [fawazahmed0/currency-api](https://github.com/fawazahmed0/exchange-api)（[jsDelivr CDN](https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json)，含法定货币与加密货币）

4. [currency-api.pages.dev](https://latest.currency-api.pages.dev/v1/currencies/usd.json)（上面的 Cloudflare 镜像）

换算公式：`人民币金额 = 原金额 × (1 USD 兑人民币 / 1 USD 兑原币种)`。汇率仅供参考，以实际交易为准。

## 使用说明



* 页面右下角 `¥` 悬浮按钮：显示本页已换算数量；点击展开面板，可查看当前参考汇率（`1 USD = ¥x.xxxx`）、汇率更新时间，并执行「暂停换算 / 开启换算」「刷新汇率」。

* 油猴扩展菜单（点扩展图标）也有：切换开关、立即刷新汇率、还原原文。

* 开关状态、面板展开状态、汇率缓存通过 `GM_setValue` 持久化。

## 测试

项目内自带单元测试与端到端测试（Node 22）：



```
npm install          # 安装 playwright-core（仅测试用）
npm test             # 核心逻辑单元测试：node --test test/core.test.mjs（13 组）
npm run test:e2e     # 真实 Chromium 端到端测试：node test/e2e.mjs（85 项）
```

端到端测试覆盖：



1. **本地复刻页** `test/fixture.html`：用与 [cloud.isif.net/pricing](https://cloud.isif.net/pricing) 相同的 `Intl.NumberFormat(..., {style:'currency'})` 生成美元 / 欧元等多币种价格表，验证符号 / 代码 / 名称 / 欧式数字 / 加密货币 / 拆分节点 / 动态插入 / 文本改写 / 排除区域 / 悬停恢复原文 / 暂停还原 / 面板交互。

2. **中文环境页** `test/fixture-zh.html`：验证 zh-CN 下的 `US$`、`JP¥`、`SGD 1,234.50`、`¥`（人民币不转换）等格式。

3. **`translate="no"` 页面** `test/fixture-translate.html`：复刻 [agentes.chat/zh](https://agentes.chat/zh) 的 `<html translate="no">` / `body.notranslate` 结构与 `$24`、`每年省 $60` 等价格，验证不被跳过、正常换算且悬停可恢复原文；同时验证 `.ccy-cny-skip` 显式跳过仍生效。

4. **真实站点** [https://cloud.isif.net/pricing](https://cloud.isif.net/pricing)：等待商品目录渲染后注入脚本，逐一比对价格表换算结果与当日汇率计算值，全部通过（15 个价格单元格中 12 个有效价格全部换算、3 个 `—` 占位保持原样）。

5. **降级测试**：屏蔽主接口后仍能通过备用接口获得汇率并正常换算。

> 说明：测试环境用真实 Chrome 以桌面 UA 访问真实站点；如遇 Cloudflare 人机验证导致价格列表未加载，E2E 会报告该项失败而不会伪造结果。

## 已知边界



* `$` 默认按美元处理（`C$ / A$ / S$ / HK$ / NT$ / R$` 等有明确前缀的除外）；页面上如果出现无前缀的其他 “元” 会按美元换算。

* `¥ / ￥`：中文页面（`<html lang="zh...">` 或无 lang 但正文为中文）视为人民币不处理；日文页面视为日元；其他语言页面默认按日元处理，但如果紧邻「人民币 / RMB / CNY」字样则视为人民币。`JP¥`、`CN¥`、`JPY`、`CNY` 始终明确识别。

* 只处理网页可见文本节点；`input` 的 `value/placeholder`、`<canvas>`、图片里的价格、CSS 伪元素文字、Shadow DOM 内部、`iframe` 内（脚本会在各 frame 独立运行，但主页面 UI 只在顶层显示）不处理。

* 三位小数约定：`1.234` 默认视为 `1234`（千分位），除非币种为 KWD/BHD/OMR/JOD 等三位小数币种或以 0 开头（`0.005`）。

* 极小或极大金额：小于 1 元时提高到 4\~6 位小数，大于 1 元四舍五入到 2 位小数。

* 极少数跨多层嵌套、被伪元素隔开的价格无法合并识别。

## 目录结构



```
currency-to-cny/
├── currency-to-cny.user.js      # 油猴脚本（唯一交付物，直接安装）
├── README.md
├── package.json                 # 测试脚本与 devDependencies（playwright-core）
├── test/
│   ├── core.test.mjs            # 核心逻辑单元测试
│   ├── e2e.mjs                  # 端到端测试（本地复刻页 + 真实站点 + 降级）
│   ├── fixture.html             # 复刻 cloud.isif.net/pricing 的测试页
│   ├── fixture-zh.html          # 中文环境格式测试页
│   ├── fixture-translate.html   # translate="no" / notranslate 页面测试页（复刻 agentes.chat）
│   ├── fixtures/                # 真实汇率接口响应快照
│   └── screenshots/             # 测试截图
└── node_modules/                # 仅测试依赖
```

## 隐私

脚本不会上传任何浏览数据；只向上述公开汇率接口发起 GET 请求获取汇率表。