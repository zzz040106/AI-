# AI 旅行小程序部署说明

## 1. 导入项目

1. 使用微信开发者工具导入项目目录。
2. 打开 `project.config.json`，把 `appid` 改成自己的小程序 AppID。没有正式 AppID 时，可以先使用测试号。
3. 打开 `miniprogram/config.js`，把 `envId` 改成自己的微信云开发环境 ID。

## 2. 配置 DeepSeek

DeepSeek Key 不放在小程序前端代码里，只放在云函数环境变量里。

1. 在微信开发者工具中开通云开发，并选择自己的云环境。
2. 右键 `cloudfunctions/planTrip`，选择“上传并部署：云端安装依赖”。
3. 进入微信云开发控制台，打开云函数 `planTrip`。
4. 在“环境变量”中新增：

```text
DEEPSEEK_API_KEY=sk-你的DeepSeekKey
```

5. 保存后重新部署或重启云函数。

## 3. 地图路线配置

当前真实道路折线使用 OSRM 免费路线服务：

```text
https://routing.openstreetmap.de
```

开发阶段可以在微信开发者工具里勾选“不校验合法域名”。正式发布时，需要在小程序后台把这个域名加入 request 合法域名，或改成腾讯位置服务/高德/百度等已备案可用的路线规划接口。

## 4. 超时处理

小程序前端调用云函数 `planTrip`。如果 DeepSeek 响应超时或 Key 未配置，云函数会返回本地规划兜底结果，不会让页面空白。

## 5. 上传 GitHub 注意事项

可以上传 GitHub，但不要上传个人密钥和本地私有配置：

- 不要上传 DeepSeek API Key。
- 不要上传 `.env`、`project.private.config.json`、`node_modules`。
- 上传前检查 `project.config.json` 里的 AppID 是否介意公开；它不是密钥，但别人使用时需要换成自己的。
