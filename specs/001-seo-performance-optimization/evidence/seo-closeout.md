# SEO 与性能优化收尾记录

2026-11-30（新加坡时间）复核时，Ghost 启用的主题为 `ndawn-d88506237e95`（v2.4.0）。本次合并归档已上线主题的验收结果，保留可重复运行的匿名检查。

## 线上抽查

| 项目 | 实测结果 |
| --- | --- |
| 公开页面 | 10 个 URL 均直接返回 200，canonical 指向各自页面。响应头及页面 robots/googlebot 指令均未发现 noindex。首页有 1 个 H1 和 5 个摘要。 |
| 抓取入口 | 独立请求确认 sitemap 索引返回 200，列出页面、文章、作者、标签 4 个子索引，RSS 返回 200。抽查路径允许普通搜索爬虫访问。 |
| 匿名缓存与 TLS | 首页和文章返回 DYNAMIC，3 个带版本号的主题资源连续两次命中边缘缓存，内容摘要与源站一致。边缘与源站的抽查连接均通过证书验证并协商 TLS 1.3。 |

## 验收边界

- **D-011 的三项声明已恢复。** 12 月 2 日的公网响应包含允许搜索、禁止 AI 训练及允许摘录回链的声明。Googlebot 和 Bingbot 可抓取抽查的公开页面。Cloudflare 生成的专属规则同时要求 Baiduspider 和 PetalBot 全站禁抓，这一例外影响[原规格](../spec.md)中的传统搜索覆盖范围。
- **性能按已有例外验收。** B1 与 P5 已接受。此前 60 次 Lighthouse 测量中，12 个场景有 11 个通过 LCP 门槛，移动端冷缓存首页的 LCP 比上一版本增加 18.55%。历史 72 小时观察记录有缺口，OBS-001 仍开放。当前样本无法量化自然搜索排名或点击率收益。
- **B2 暂缓，B3 停在 T202。** 已抽查匿名缓存与 TLS，并核实匿名与免费会员的页头和评论区差异。免费会员的缓存响应头尚未取得。付费会员测试按用户决定跳过。定向 Purge 未验证，T203 和 T204 尚未启动。

## 2026-12-01 只读复核（新加坡时间）

**D-011 抓取声明。** 00:00 连续两次匿名 GET `/robots.txt`，均直接返回 200、`text/plain` 和 Cloudflare HIT，正文 SHA-256 均为 `e4268f60f38991aa41cb7799202fea0d5f9a357c06b444f573cdd69ef5480c6f`。去除注释后，仅有通配爬虫组、本站 sitemap 和六条操作路径的 Disallow。按该组匹配，Googlebot 与 Bingbot 均可抓取首页、LangGraph 文章和 `/bio/`。这是路径许可，实际收录另由搜索引擎决定。

两份正文当时均无有效的 `Content-signal` 行，缺少此前的 `search=yes, ai-train=no, use=reference` 声明。Cloudflare 说明，当所有策略均为 Allow 时，即使开启同步也会原样提供源站文件。[Cloudflare 托管 robots.txt 与策略同步](https://developers.cloudflare.com/bots/additional-configurations/managed-robots-txt/)

**T202 会员缓存隔离。** 00:00 对首页与 `/deep-insight-of-langgraph-and-bsp-model-in-agent-developing/` 各做两次匿名 GET，未发送 Cookie 或 Authorization。四次均为 200、Cloudflare DYNAMIC、`Cache-Control: public, max-age=0`、`Vary: Cookie, Accept-Encoding`，均无 ETag。页头均只有登录和订阅入口。首页 Age 为 3852 → 3854 秒，文章为 3022 → 3023 秒，四次响应的上游 X-Cache 均为 `MISS, MISS, HIT`。Chrome 首页另行确认显示 Login 与 Subscribe。

用户登录后，Chrome 首页普通刷新仍显示 Account 与 Upgrade，Ghost 账户面板明确显示当前为免费用户。Safari 匿名会话在同一首页显示 Login 与 Subscribe。随后两种身份打开上文同一篇 LangGraph 文章，Safari 显示 Public discussion，未见 Member discussion；Chrome 显示 Member discussion。已核实该样本按身份显示会员评论区。

前述四份缓存响应头均来自匿名请求，免费会员的 HTML 缓存响应头仍缺实测。

**付费会员测试已跳过。** 2026-12-01，用户确认没有可用于测试的付费会员，决定本轮跳过付费会话、付费正文权限及访问后的原匿名回访。三种身份之间的缓存隔离仍属未验证。

## 2026-12-02 Cloudflare 策略保存与公网验证（新加坡时间）

经站点所有者确认，在 `edony.ink` 域区将 Training 由 Allow 改为 Disallow。保存后重新打开控制台，确认 Search 与 Agents 均为 Allow，Bot Preference Sync 已开启。

23:09 保存前，公网响应仅有 Ghost 的 Sitemap 和六条操作路径限制。23:13 保存后，LAX 节点返回 HTTP 200，通配组新增 `Content-Signal: search=yes,ai-train=no,use=reference` 和 `Allow: /`，原 Sitemap 与六条限制均保留。Baiduspider 和 PetalBot 各自的专属组新增 `Disallow: /`；Googlebot 和 Bingbot 仍适用通配组。此处验证的是公开声明，未测试各爬虫的实际行为。[线上 robots.txt](https://www.edony.ink/robots.txt)

`node scripts/smoke/check-public-site.mjs` 于 23:13 通过，10 个页面、robots.txt、Sitemap 和 RSS 均返回 200。

## 复查方式

在仓库根目录使用项目指定的 Node.js 版本运行以下命令。两个脚本默认检查公开站点，无需会员凭据。

```sh
node scripts/smoke/check-public-site.mjs
node scripts/smoke/check-cloudflare-public.mjs
```
