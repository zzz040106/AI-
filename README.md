# AI 旅行路线规划小程序

这是一个基于微信小程序和 AI 大模型的旅行路线规划项目。小程序以地图导航为主页面，结合地点搜索、路线历史、用户偏好输入和 AI 规划能力，为用户生成更贴合需求的城市旅行路线。

项目当前以南京出行为主要场景，内置南京景点、商圈、交通枢纽、公共空间等地点数据，支持后续扩展到更多城市。

## 功能亮点

- 地图首页：展示路线、地点序号、用户当前位置和路线导航信息。
- 路线排序：用户可以在地图页调整地点顺序，路线会同步刷新。
- 地点搜索：输入关键词后自动展示相关地点列表。
- AI 规划：根据用户选择的目的地和偏好，生成路线顺序、推荐理由、到达方式和旅行建议。
- 真实路线：地图路线支持沿道路生成，不只是简单直线连接。
- 历史记录：规划过的路线会保存在本地，支持再次查看和删除。
- 双页面结构：底部 Tab 可在“地图”和“想去”两个页面间切换。

## 页面结构

```text
miniprogram/pages/trip-map
```

地图导航页，负责路线展示、地点排序、当前位置展示和简洁版 AI 导航说明。

```text
miniprogram/pages/placeInput
```

目的地输入页，负责地点搜索、推荐方案、用户偏好输入、AI 路线生成和历史路线管理。

## 技术实现

- 微信小程序原生开发
- 微信云开发云函数
- DeepSeek 大模型路线规划
- 本地点位知识库
- 地图 marker、polyline 和定位能力
- 本地缓存保存路线历史
- Node.js 测试脚本验证核心路线逻辑

## 项目目录

```text
cloudfunctions/planTrip        AI 路线规划云函数
miniprogram/data               南京地点数据
miniprogram/pages/trip-map     地图导航页面
miniprogram/pages/placeInput   目的地输入页面
miniprogram/utils              路线规划和历史记录工具
tests                          核心逻辑测试
```

## 运行方式

使用微信开发者工具导入项目根目录，打开后编译运行即可。

核心页面入口已经配置在：

```text
miniprogram/app.json
```

## 测试

项目包含部分核心逻辑测试，可在项目根目录运行：

```bash
node tests/trip-planner.test.js
node tests/trip-search-history.test.js
node tests/trip-map-reorder.test.js
node tests/planTrip-cloudfunction.test.js
```

## 项目说明

本项目主要用于展示 AI 大模型在旅行路线规划场景中的应用，包括自然语言偏好理解、地点知识库检索、路线生成、地图反馈和移动端交互设计。
