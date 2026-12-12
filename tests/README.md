# 网站回归测试

## Node.js 单元测试

在仓库根目录用 Node.js 22 或更高版本运行，无需安装 npm 依赖。

```sh
node --test "tests/*.cjs"
```

用例覆盖 RETRO、共享播放控制器及其调用方、不完整物理场训练与 BFN 掩码采样，以及物理动力学结果视频。模拟时钟和视口事件使阶段跳转、重播和暂停行为可重复验证。

## Playwright 浏览器测试

先在一个终端构建并启动网站。

```sh
bundle install
bundle exec jekyll serve --host 127.0.0.1
```

在另一个终端安装浏览器依赖并运行测试。

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
node --test tests/browser/project-animation.cjs
```

### 研究项目动画

默认加载 `http://127.0.0.1:4000/`。可通过 `PROJECT_ANIMATION_URL` 指向其他预览或已部署的网站。已有 Chrome 时，可设置 `PROJECT_ANIMATION_BROWSER_CHANNEL=chrome` 并跳过下载 Chromium。

浏览器测试使用中英文页面，检查 BFN 双图在 390、680、681 和 1440 像素宽度下的布局与手机视口播放时机，也检查 BFN、RETRO、不完整物理场训练和蛋白质训练的播放控件。后台测试在 Chromium 中模拟 `document.hidden` 和 `visibilitychange`，视口检测与布局由浏览器实际执行。

### 互动实验室

```sh
node --test tests/browser/research-lab.cjs
```

使用与研究项目动画相同的预览地址和浏览器设置。中英文用例检查观测切换、缺失比例、插值保留已知点和重建对比滑块。另在两种动态偏好下检查轨迹进入视口自动播放、暂停后离开并返回、继续播放、双视频进度和分子过渡帧。

### 双语游记阅读位置

```sh
node --test tests/browser/travel-language-switch.cjs
```

用例检查首尔、里约和新加坡游记双向切换时的章节锚点、照片锚点及无锚点滚动位置，也检查手机端的目录操作和浏览器前进、后退。

默认使用本地 Jekyll 预览。可用 `TRAVEL_POSITION_URL` 指定其他预览或线上地址，用 `TRAVEL_POSITION_BROWSER_CHANNEL=chrome` 使用已安装的 Chrome。将 `TRAVEL_POSITION_SCRIPT` 设为 `assets/js/travel-album.js` 可在真实页面中载入本地游记脚本，便于在推送前验证脚本改动。
