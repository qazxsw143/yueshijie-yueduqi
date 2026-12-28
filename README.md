# 阅视界 · 电视小说阅读器

> **完全免费的开源软件** · 无广告 / 无内购 / 无会员，请勿从任何渠道付费购买
>
> 最新安装包与源码：<https://github.com/qazxsw143/yueshijie-yueduqi>
>
> 使用中遇到问题或有建议，欢迎到仓库的 [Issues](https://github.com/qazxsw143/yueshijie-yueduqi/issues) 里提出。

面向 Android TV / 电视盒子的本地小说阅读器。遥控器只有上下左右和 OK 也能完整操作，书全部存在本机，不联网、不上传、不收集任何数据。

## 直接安装 / 使用

- **电视盒子**：把 [`app/阅视界-电视小说阅读器.apk`](app/阅视界-电视小说阅读器.apk) 拷到 U 盘或用 `adb install` 安装即可。首次打开为空书架，导入本地 TXT / EPUB 开始阅读。
- **电脑 / 浏览器**：直接打开 [`web/阅视界-电视小说阅读器.html`](web/阅视界-电视小说阅读器.html)，单文件、零依赖、离线可用（浏览器需支持 IndexedDB）。

## 功能

- TXT（UTF-8 / GBK）、EPUB（EPUB 2 / 3 目录、插图）导入；懒加载按需解章节，大书导入秒级完成
- 遥控器空间导航：方向键移动选择、选中项放大高亮、OK 打开；阅读时 OK 唤出工具栏（翻页不会自动弹出书名和进度条）
- 设置里的滑块两段式调节：OK 选中滑块 → 左右方向键按步长改数值 → OK 完成
- 章节目录 / 书签 / 全书进度跳转；目录分页显示（每页 40 章，适合几千章长篇），搜索框输入章节号（如 `1088` 或「第1088章」）可直达该章
- 字体字号行距字间距版心等排版设置、背景主题与自定义背景图、屏幕亮度、翻页 / 滚动模式、明暗界面主题
- 阅读进度、书签、设置保存在本机 IndexedDB（或 localStorage 兜底），重启后自动恢复
- 纯 JS 实现的 raw-DEFLATE 解压回退，兼容不支持 `DecompressionStream('deflate-raw')` 的老电视 WebView

## 遥控器操作

| 按键 | 作用 |
| --- | --- |
| 方向键 | 书架 / 弹窗 / 工具栏中移动选择；阅读正文时翻页 |
| OK | 打开选中项；阅读时唤出工具栏并进入选择；选中设置滑块进入调节 |
| 方向键（调节中） | 左右键按步长调整滑块数值，上下键退出调节并继续导航 |
| 目录翻页 | 在目录底部选「上一页 / 下一页」按 OK；搜索章节号可直接定位到该章所在页 |
| 继续阅读 | 在底栏选中「继续阅读」按 OK 返回翻页 |
| 返回键 | 关闭弹窗 / 返回书架 |

## 目录结构

```
yueshijie-yueduqi/
├── app/        已签名的成品 APK（可直接安装）
├── web/        单文件发行版 HTML（内联 CSS/JS，离线可用）
├── src/
│   ├── web/    前端源码：app.js / styles.css / index.html / icon.svg / manifest.json
│   └── android/ Android 源码：MainActivity.java、res/、AndroidManifest.xml
├── scripts/   构建与校验脚本
└── docs/      任务交接说明
```

修改前端源码后，先运行 `python scripts/build_single.py` 重新生成单文件发行版，再运行 `scripts/build_apk.sh` 打包 APK；`scripts/verify_apk.py` 可校验源码、单文件版与 APK 内容一致。

## 从源码构建（Windows + Git Bash）

需要 JDK 8+、Android SDK（build-tools 35.0.0 与 platforms/android-35）、Python 3。

```bash
export ANDROID_HOME=/c/Users/<你>/AppData/Local/Android/Sdk   # 或 ANDROID_SDK_ROOT
export KS_PASS=<你的签名密码>
bash scripts/build_apk.sh
```

首次构建会自动生成 `build/release.jks` 签名密钥（已加入 `.gitignore`，**不要提交到仓库**）。注意：更换密钥后新 APK 无法覆盖安装旧版，需先卸载旧版或沿用原密钥。

## 上传到 GitHub

```bash
cd yueshijie-yueduqi
git init
git add .
git commit -m "阅视界 · 电视小说阅读器"
git branch -M main
git remote add origin https://github.com/qazxsw143/yueshijie-yueduqi.git
git push -u origin main
```

也可以在 GitHub 网页新建同名仓库后，把本目录内文件拖进上传框。建议在 Release 里附上 `app/` 下的 APK，方便他人下载。

## 许可

见 [LICENSE](LICENSE)：免费使用、复制、修改与分发，禁止收费售卖或植入广告 / 付费墙，并需保留本免费声明与仓库地址。
