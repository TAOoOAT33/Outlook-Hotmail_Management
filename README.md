# 邮箱验证码收取复刻实验版

用于调试“导入邮箱账号 -> 检查账号可用性 -> 读取最近邮件 -> 提取验证码”的单功能链路。

项目支持两种读取方式：

- **真实 Outlook 模式**：使用 Microsoft Graph / Outlook API 读取真实 Outlook、Hotmail 邮箱最近邮件。
- **本地实验模式**：对接本地实验接口，默认地址为 `http://127.0.0.1:18080`。

Web 页面默认按真实 Outlook 邮箱使用。

## 环境要求

- Node.js 18 或更高版本。
- 可用的 Outlook / Hotmail 邮箱账号数据。
- 账号数据需要包含 `email`、`password`、`clientId`、`refreshToken` 四段。

## 安装依赖

当前项目只使用 Node.js 内置模块，没有额外 npm 依赖。仍建议执行一次安装命令，方便后续扩展：

```bash
npm install
```

## 启动 Web 页面

默认启动：

```bash
npm run web
```

启动后访问：

```text
http://127.0.0.1:18090/
```

如果 `18090` 端口被占用，可以指定端口。

Windows PowerShell：

```powershell
$env:PORT = "18191"
npm run web
```

macOS / Linux：

```bash
PORT=18191 npm run web
```

然后访问：

```text
http://127.0.0.1:18191/
```

如果页面显示旧功能，按 `Ctrl + F5` 强制刷新浏览器缓存。

## 账号数据格式

每行一个账号，必须是四段格式：

```text
email----password----clientId----refreshToken
```

示例：

```text
alice@example.com----yourPassword----clientId----refreshToken
bob@example.com----yourPassword----clientId----refreshToken
```

字段说明：

- `email`：Outlook / Hotmail 邮箱地址。
- `password`：保留原始账号格式，当前 Web 读取邮箱主要依赖 token。
- `clientId`：Microsoft OAuth 应用客户端 ID。
- `refreshToken`：用于换取邮箱读取所需的 access token。

## Web 使用流程

1. 打开 Web 页面。
2. 点击右上角 **输入账号数据**。
3. 粘贴账号数据，每行一个。
4. 点击 **解析并保存账号**。
5. 点击 **批量检查可用性**，确认账号 token 是否可读取邮箱。
6. 对指定账号点击 **接收验证码**。
7. 系统会轮询邮箱最近邮件，最多等待约 12 秒。
8. 如果识别到验证码，弹窗顶部会显示验证码。
9. 弹窗下方会展示最近 10 条邮件，每条都可以展开查看原文 HTML / 正文。

账号导入后会保存到当前浏览器的 `localStorage`。刷新页面不会丢失；点击 **清空账号** 会删除本地保存的账号。

## 接收验证码逻辑

点击 **接收验证码** 后，服务端会执行以下流程：

1. 使用账号的 `clientId` 和 `refreshToken` 换取 Microsoft access token。
2. 读取邮箱最近邮件列表，不只读取 Inbox 收件箱。
3. 每次读取最近 10 条邮件。
4. 最多轮询 6 次，每次间隔 2 秒。
5. 对每封邮件从 `主题 + 预览 + HTML 正文 + 发件人` 中提取验证码。
6. 找到验证码后立即返回。
7. 未找到验证码时，也返回最近 10 条原文，方便人工查看。

支持常见验证码格式：

```text
验证码：123456
校验码 123456
安全码：1234
Your verification code is 123456
Your security code is 987-654
one time code: 1234
```

也支持 HTML 中数字被标签、空格、短横线拆开的情况，例如：

```html
<b>验证码</b> <span>1 2 3 4 5 6</span>
```

## 批量检查

点击 **批量检查可用性** 后，后端会按顺序检查账号，避免一次性并发请求过多。

检查结果说明：

- `可用`：账号 token 可以成功访问邮箱。
- `不可用`：token 失效、权限不足、账号异常或接口请求失败。
- `检查失败`：请求过程中发生错误，日志里会显示原因。

## 命令行用法

账号文件同样使用四段格式：

```text
email----password----clientId----refreshToken
```

检查真实 Outlook 邮箱账号：

```bash
node src/cli.js check --input accounts.txt --use-real-mail
```

轮询真实 Outlook 邮箱验证码：

```bash
node src/cli.js poll --input accounts.txt --use-real-mail
```

检查本地实验接口账号：

```bash
node src/cli.js check --input accounts.txt --base-url http://127.0.0.1:18080
```

轮询本地实验接口验证码：

```bash
node src/cli.js poll --input accounts.txt --base-url http://127.0.0.1:18080
```

## 常见问题

### 批量检查失败: Not found

通常是浏览器连接到了旧服务或旧缓存页面。

处理方式：

1. 停掉当前运行的 `npm run web`。
2. 重新执行 `npm run web`。
3. 打开 `http://127.0.0.1:18090/`。
4. 按 `Ctrl + F5` 强制刷新。

### 能检查账号，但接收不到验证码

先展开弹窗里的最近 10 条邮件，看原文里是否真的有验证码邮件。

可能原因：

- 验证码邮件还没发送到邮箱，需要稍等后再点一次 **接收验证码**。
- 验证码邮件进入了较旧位置，不在最近 10 条内。
- 第三方网站没有真正发送验证码邮件。
- 账号数据填错，token 读取到的不是目标邮箱。
- 邮件里的验证码格式比较特殊，需要继续补充提取规则。

### 端口被占用

换一个端口启动即可。

Windows PowerShell：

```powershell
$env:PORT = "18191"
npm run web
```

macOS / Linux：

```bash
PORT=18191 npm run web
```

## 文件说明

| 文件                             | 作用                                |
| ------------------------------ | --------------------------------- |
| `src/web-server.js`            | Web 服务端和 REST API                 |
| `src/web.html`                 | 浏览器操作页面                           |
| `src/microsoft-mail-client.js` | Microsoft Graph / Outlook 邮箱读取客户端 |
| `src/lab-mail-client.js`       | 本地实验模式和真实模式统一客户端                  |
| `src/account-parser.js`        | 账号文本解析和脱敏                         |
| `src/code-extractor.js`        | 验证码提取规则                           |
| `src/cli.js`                   | 命令行入口                             |

## 注意事项

- Web 页面会把导入的账号保存到当前浏览器 `localStorage`，只适合本地使用。
- 本项目用于授权环境下的邮箱验证码读取流程调试。
