# 首页与文章的首图交付

主题设置中的 **Hero delivery** 决定首张 WebP 从哪里加载。默认 **Off**。启用前，站点需要在页面所在的同一 HTTPS 主机上提供图片路径，并把 **Hero storage prefix** 设为本网站公开的 Ghost Storage 图片目录，结尾为 `/content/images/`。这个字段留空时，三种设置都会沿用 Ghost 的图片 URL。

| Hero delivery | 首页第一张精选图 | 普通文章封面 |
| --- | --- | --- |
| Off | Ghost 原地址 | Ghost 原地址 |
| Homepage only | 同源 | Ghost 原地址 |
| Homepage and posts | 同源 | 同源 |

开关只影响符合条件的首屏 WebP。后续精选卡片沿用懒加载，正文、页面封面和原格式回退沿用 Ghost 的地址。每张图保留 400、750、960、1140w 四档；首页的手机尺寸为 92vw，普通文章为 100vw。浏览器继续通过 picture/srcset 选图，两类首图都保留 eager 和 high 优先级。

同源候选的公共接口为 `/_hero/v1/<encodeURIComponent(Ghost 生成的完整 WebP 变体 URL)>`。同源服务须返回对应变体的图片字节。建议先在测试站比较直连、边缘首次回源与缓存命中，检查 currentSrc、响应字节、页面与图片连接 ID、LCP 和回滚，再决定是否切为 Homepage only。

回滚时将 Hero delivery 切至 Off。重新生成的 HTML 会恢复原来的四档地址；在旧 HTML 仍可能被浏览器或边缘使用期间，继续保留同源图片路径。
