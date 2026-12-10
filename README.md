# Leaves 的博客

站点：<https://blog.51kwin.com/>

用 [Astro](https://astro.build) 生成的静态站。推到 `master` 后，GitHub Actions 会自动构建并发布到 GitHub Pages。
旧的 Hexo 源码在 [hexo_source](https://github.com/microstudent/hexo_source)，旧的生成结果保留在本仓库的 git 历史里。

## 写一篇新文章

在 `src/content/posts/` 下新建 `文件名.md`：

```markdown
---
title: "文章标题"
date: "2026-12-10 20:00:00"
slug: "文件名"
tags: ["macOS", "SwiftUI"]
description: "可选，一句话摘要；不写就取正文开头"
---

正文……
```

文章地址是 `/年/月/日/slug/`，与旧 Hexo 站一致，旧链接全部有效。

## 本地预览

```bash
npm install
npm run dev
```

## 目录

| 路径 | 内容 |
|---|---|
| `src/content/posts/` | 文章 |
| `src/lib/site.ts` | 站点信息、项目列表、链接规则 |
| `src/components/YearRuler.astro` | 首页的年份标尺 |
| `src/styles/global.css` | 配色、字体、版式 |
| `src/styles/prose.css` | 正文排版 |
| `astro.config.mjs` | 域名和旧页面跳转 |

## 首次上线

1. 仓库 Settings → Pages → Build and deployment → Source 选 **GitHub Actions**。
2. 把本分支合并到 `master` 并推送，Actions 跑完后站点就更新了。
3. 自定义域名由 `public/CNAME` 提供，Settings 里的 Custom domain 保持 `blog.51kwin.com` 即可。
