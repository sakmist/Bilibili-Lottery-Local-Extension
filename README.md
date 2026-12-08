# Bilibili Lottery Local Extension

本项目基于 `bilibili_dynamic_lottery` 的 Vue 前端，移除了 PHP 后端，改造成一个完全在本地运行的浏览器插件。插件直接调用 B 站的网页接口和 App 评论接口。网页请求使用浏览器登录态，App 评论补抓使用访客请求。

- 国内下载链接：https://www.modelscope.cn/models/sakmist/Bilibili-Lottery-Local-Extension/resolve/master/Bilibili-Lottery-Local-Extension.zip
- Edge 插件商店下载：https://microsoftedge.microsoft.com/addons/detail/bilibili-lottery-local/emklklgjhjjippfejbefinlckfjccicc

<img width="2756" height="1596" alt="837dcab18faea619abc9f5781f56afd7" src="https://github.com/user-attachments/assets/b5bf9a77-9309-4edb-a776-5d393aaef8ba" />

## 功能亮点

- 解析视频 / 动态链接，显示作者及互动数据。  
- 一键拉取评论列表，可选同步校验点赞、转发完成情况。  
- 内置抽奖与过滤器：等级、会员、评论时间段、是否原创评论、粉丝状态等。  
- 评论可按最大字数筛选（默认 90000，清空即不限），筛选后可导出 CSV。
- 可跨页勾选筛选后的用户，也可一键全选筛选结果。选中用户和中奖名单均支持复制为「名字 UID」「@名字 UID」或「@名字」。
- “检测是否粉丝”功能会直接调用官方关系接口，需要你已登陆 B 站账号。  

## 开发环境

1. 安装依赖：

   ```bash
   npm install
   ```

2. 本地调试（Vite 开发服务器）：

   ```bash
   npm run dev
   ```

3. 构建插件发行包：

   ```bash
   npm run build
   ```

   构建完成后，`dist/` 目录即为可加载的浏览器扩展。`public/manifest.json`、`background.js`、图标等会自动被拷贝到 dist 中。

## CI 打包与发布

向 `main` 推送或提交 PR 后，GitHub Actions 会运行测试、构建扩展并上传 ZIP。可从对应运行的 Artifacts 下载。

发布时更新 `package.json`、`package-lock.json` 和 `public/manifest.json` 的版本号。推送匹配的 `v<版本号>` 标签后，Actions 会自动创建 GitHub Release，并附上 `Bilibili-Lottery-Local-Extension.zip`。解压后选择含有 `manifest.json` 的目录即可加载。

## 浏览器加载方式

1. 打开 Chrome / Edge 扩展页面（`chrome://extensions` 或 `edge://extensions`）。  
2. 打开「开发者模式」，点击「加载已解压的扩展程序」，选择 `dist/` 目录。  
3. 在浏览器正常登录 B 站后，点击插件图标即可使用；如需要刷新登录状态，可点击右上角用户名。


## 注意事项

- 插件使用 `https://*.bilibili.com` 访问 B 站网页接口，使用 `https://grpc.biliapi.net` 补抓折叠评论。请启用对应的扩展站点权限。
- 自动更新功能会访问 `https://www.modelscope.cn` 获取版本号与最新安装包，请在浏览器中放行该域名。  
- 想要调用粉丝关系与评论等接口，必须保持浏览器处于登录状态。插件不会保存、转发或托管任何 Cookie。  
- B 站对接口有频率限制，请避免在短时间内反复抓取大量数据，以免触发风控。  

## 参考

- 原项目：[bilibili_dynamic_lottery-master](https://github.com/hexie2108/bilibili_dynamic_lottery)
- 上游代码与资源的 MIT 许可证见 [LICENSE.upstream](public/LICENSE.upstream)。
