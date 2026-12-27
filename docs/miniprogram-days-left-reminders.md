# 「还有几天」年度提醒与微信订阅

为生日选择农历、每年重复和提醒时间后，后台会根据原始农历月日换算每一年的公历日期。比如正月初一分别对应 2025 年 1 月 29 日、2026 年 2 月 17 日和 2027 年 2 月 6 日。选择提前一天后，提醒会在各年生日的前一天按北京时间触发。公历生日按公历月日逐年计算。原始日期为闰月时，无对应闰月的年份按同名普通月计算。当月没有对应日期时取月末，之后仍按原始日期计算。

## 用户能收到什么

- **站内提醒**由 API 服务自动生成，用户无需在触发时打开小程序。服务需要持续运行并持久化 SQLite 数据库。未开通微信推送、微信额度用完或关闭微信提醒后，站内提醒仍会生成。入口被停用、维护中或账号无权使用时暂停提醒。
- **一次性微信订阅**每次授权可发一条。所有日子共用这一模板的授权次数。一天前和当天各发一条需要两次授权。选中「总是保持以上选择」仍需再次触发订阅流程才能获得新的次数。
- **长期微信订阅**需要小程序实际获得与使用场景相符的长期模板，并由用户同意。在授权仍有效时，可以逐年推送。具体资格以微信公众平台的[订阅消息说明](https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/subscribe-message.html)和账号后台为准。

## 配置推送

1. 登录对应小程序的微信公众平台，在「订阅消息」里选用经审核、适用于本场景的模板，核对类型、模板 ID、关键词名称与编号。该功能需要一个含事项名称和日期的专用模板，避免与其他业务共用一次性次数。
2. 复用服务端已有的 `WECHAT_MINIPROGRAM_APP_ID` 和 `WECHAT_MINIPROGRAM_APP_SECRET`。在后端运行环境填写以下三个变量，重启 API 服务。示例字段编号仅作演示，必须与实际模板一致。

```dotenv
WECHAT_DAYS_LEFT_TEMPLATE_ID=
WECHAT_DAYS_LEFT_TEMPLATE_MODE=once
WECHAT_DAYS_LEFT_TEMPLATE_FIELDS=thing1=title,date2=date,time3=remindAt
```

3. 仅当微信后台显示该模板为长期订阅时，将模式设为 `longterm`。修改环境变量无法改变微信模板类型。模板 ID 留空、凭据不可用、字段映射无效或当前账号未绑定该小程序的微信身份时，小程序仅提供站内提醒。
4. 在「管理工作台 → 入口管理」确认「还有几天」对目标账号开放。发布时核对 `WECHAT_MINIPROGRAM_ENV_VERSION` 和页面路径。配置 `release`、`trial`、`develop` 分别跳转到正式版、体验版、开发版。消息点开后进入 `packages/days-left/index?id=<记录ID>`。仅开放最近使用时，跳转链接自动追加 `&from=recent`。两个入口都隐藏时暂停微信推送。

字段配置采用逗号分隔的 `微信关键词=数据源`，保留微信给出的编号和前导零。至少需要 `title`，以及 `date` 或 `eventAt` 其中一项。发送内容按[微信服务端订阅消息接口](https://developers.weixin.qq.com/miniprogram/dev/server/API/mp-message-management/subscribe-message/api_sendmessage.html)组织。

| 数据源 | 微信关键词示例 | 发送内容 |
| --- | --- | --- |
| `title` | `thing1` | 日子名称，去除控制字符，最多 20 个字符 |
| `date` | `date2` | 事项对应的公历日期，如 `2027-02-06` |
| `eventAt` | `time2` 或 `date2` | 事项日期加用户设定的提醒时分，如 `2027-02-06 09:15` |
| `remindAt` | `time3` 或 `date3` | 计划提醒的北京时间，如 `2027-02-05 09:15` |
| `summary` | `thing4` | 「就在今天」或「还有1天」等 |
| `days` | `number5` | 提前的天数 |

## 授权与失败处理

- 由用户点击按钮调用 [wx.requestSubscribeMessage](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/subscribe-message/wx.requestSubscribeMessage.html)。同意后向 `POST /api/v1/miniprogram/days-left/subscription` 发送 `templateId`、`accepted` 和唯一 `requestId`。网络重试沿用原请求 ID。主动关闭微信提醒时提交 `accepted=false`，清空本功能记录的授权次数。
- 后端从登录账号与小程序 AppID 查询绑定身份，不接受客户端指定收件人。微信最终决定能否送达。界面显示的是本地授权次数估计，微信返回 `43101` 或 `40003` 后清零。备注和关系字段不会发送给微信。
- 同一日子、当次日期和提前天数对应一条站内提醒。后台在启动、记录变化和每分钟检查待办，短时停机只补发不足一小时的提醒。已明确未发送且可恢复的故障最多重试两次。投递结果不明确时保留站内提醒，避免重复推送。
- 微信返回 `40037` 时核对模板 ID，`47003` 时检查字段类型、编号和内容，`43107` 时检查账号与模板的订阅权限。切勿将 AppSecret、access_token 或用户身份信息粘贴到日志或前端代码。

## 验证

在 `backend/` 运行本地测试。测试使用临时 SQLite 数据库和模拟微信 HTTP 服务，不发送真实消息。

```sh
go test ./internal/minidays ./internal/wechatminiprogram ./internal/httpapi -run 'Subscription|MiniDays'
```

上线前还需在有权限的测试账号上进行真机验证。新建一个即将到时的提醒，完成授权后退出小程序，检查微信消息、点击后的详情页和站内提醒。再关闭微信提醒并验证只生成站内提醒。一次性模板还需检查剩余次数归零后的重新订阅流程。
