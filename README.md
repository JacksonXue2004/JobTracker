# Job Tracker

美国软件工程师求职投递追踪项目。阶段 1 实现邮箱账号与用户身份边界。阶段 2 提供网页岗位记录、投递快照、简历版本管理和统计。阶段 3 提供可本地加载的 Chrome Manifest V3 插件。阶段 4 根据所选简历推荐岗位，支持关键词排序、Gemini 精排及盲测。网页界面使用英文，方便作品集演示。

## 架构

```mermaid
flowchart LR
    Browser[React 网页] --> Web[Vercel 网页及同源 API 代理]
    Extension[Chrome 插件] --> Web
    Web --> API[Render / Express]
    API --> DB[(Atlas / 用户、岗位与 GridFS)]
    API --> Gmail[Gmail 验证与找回邮件]
    API --> ATS[公开岗位源]
    API -. 用户同意后精排 .-> Gemini[Gemini]
```

## 三分钟演示

按下节启动本地数据库与应用后，在根目录运行 `npm run demo:seed`。打开网页，用 `demo@jobtracker.example` 登录。本机默认密码为 `LocalDemo-Tracker24!`。演示账号含六条虚构岗位，每种状态各一条。

1. 第一分钟打开 Alder Example Labs 的 Interview 记录，查看岗位原文、投递时的 Backend v1 和下载文件。
2. 第二分钟打开简历库。Backend 只剩 v2，刚才下载的 v1 仍保留投递当天的内容。可以与 `demo/resumes/backend-v1.pdf` 比较。
3. 第三分钟查看统计，找到 Juniper 的 Offer 和 Elm 在 OA 阶段的拒绝记录。打开 Birch 的 Saved 记录，可以用 Backend v2 演示新投递。

## 云端部署

当前演示站运行于 Vercel Hobby、Render Free 和 Atlas M0。[打开 Job Tracker](https://jobtracker-zeta-drab.vercel.app) · [API 健康检查](https://job-tracker-api-uqxc.onrender.com/healthz)

生产网页由 Vercel CLI 从预构建产物发布。更新前端时，在已链接该 Vercel 项目的仓库根目录运行以下 PowerShell 命令。Render 后端已连接本仓库的 `main` 分支。

```powershell
npm run build
$env:RENDER_API_ORIGIN = "https://job-tracker-api-uqxc.onrender.com"
node scripts/vercel-output.mjs
vercel deploy --prebuilt --prod
```

从仓库根目录部署。Atlas 个人项目选择 Free 集群，数据库用户仅授权读写 `job_tracker`，网络访问列表加入 Render 服务的出站 IP 范围。连接串须包含数据库名。

在 Render 个人工作区从私有仓库创建 Blueprint，使用仓库中的 `render.yaml`。设置 `MONGODB_URI` 和 `WEB_ORIGIN`，后者使用 Vercel 生产站的完整 HTTPS 源。需要发送邮件时配置下节的三个 Gmail 变量。Render 的 `/healthz` 在 API 已连接 MongoDB 时返回 200。

在 Vercel 个人 Hobby 工作区导入同一仓库，根目录选择仓库根，Node 版本选择 24。将 `RENDER_API_ORIGIN` 设置为该 Render 服务实际分配的 HTTPS 源，末尾不加斜线。构建脚本生成网页与同源 `/api/*` 代理。若两个平台的域名分配顺序不同，拿到正式域名后更新对应变量并重新部署。

在可访问 Atlas 的受信任终端注入 `MONGODB_URI` 和私有的 `DEMO_PASSWORD` 后运行 `npm run demo:seed`，首次执行创建账号。远程密码至少 16 个字符。重新运行保留已有密码。线上验收从 Vercel 登录，再从 Interview 记录下载 PDF。首次请求可能需要等待 Render 启动。线上插件须使用正式 `WEB_ORIGIN` 重新运行 `npm run build -w @tracker/extension`。

## 本地运行

使用 Node.js 24.x 和 npm。在仓库根目录用 PowerShell 执行以下命令。首次安装需要联网。如果已配置环境文件，请保留现有配置。

```powershell
npm.cmd ci --cache .cache/npm --registry=https://registry.npmjs.org
if (!(Test-Path apps/api/.env)) { Copy-Item apps/api/.env.example apps/api/.env }
```

在 `apps/api/.env` 中设置数据库和发件账号。

| 配置 | 用途 |
| --- | --- |
| `MONGODB_URI` | MongoDB 连接串，默认使用本机 `mongodb://127.0.0.1:27017/job_tracker`。也可以填写已配置的 Atlas 免费集群 URI，明确指定应用数据库。 |
| `WEB_ORIGIN` | 邮件链接和请求来源使用的网页源。本地为 `http://localhost:5173`，请保持主机名和端口一致。 |
| `PORT` | API 默认 3001。若变更，同步修改 Vite 的开发代理目标。 |
| `GMAIL_CLIENT_ID`、`GMAIL_CLIENT_SECRET`、`GMAIL_REFRESH_TOKEN` | 项目发件邮箱的 OAuth 凭据。仅放在 API 环境中。 |

本项目账号使用邮箱和密码。Gmail OAuth 只用于项目发信。启用 Gmail API，配置 OAuth 同意屏幕，将项目发件邮箱加入测试用户。创建 OAuth 客户端，用该邮箱授权 `https://www.googleapis.com/auth/gmail.send`，使用离线访问获取 refresh token。使用自己的 OAuth 客户端时，授权工具的回调地址须与客户端配置一致。采用无账单账户的项目，在免费配额内运行。Testing 模式下 Gmail refresh token 通常 7 天到期，届时重新授权。在本地测试中无需配置 Gmail。[Google 服务端 OAuth 指南](https://developers.google.com/workspace/gmail/api/auth/web-server) · [OAuth 令牌有效期](https://developers.google.com/identity/protocols/oauth2) · [Gmail API 配额](https://developers.google.com/workspace/gmail/api/reference/quota)

阶段 2 的写入需要支持事务的 MongoDB。已有 Atlas 副本集可直接使用。使用本机数据库时，在仓库根目录的第一个终端运行以下命令，保持窗口打开。它会在回环地址启动单节点副本集，数据保存在被 Git 忽略的 `.local/mongodb`。如果显示的端口与 `.env` 不一致，请将打印的 URI 填入 `MONGODB_URI`。

```powershell
npm.cmd run dev:db
```

在第二个终端启动网页和 API：

```powershell
npm.cmd run dev
```

打开 [本地网页](http://localhost:5173)。Vite 将同源 `/api` 请求转到 Express。网页与 API 一起运行，按 Ctrl+C 停止。真实收件验证需要使用自己可收信的地址。缺少发件配置时，首次注册会提示邮件暂不可用，待验证账号仍然保留，补齐凭据并重启 API 后可重发邮件。

## 验证

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

集成测试在 `.cache/test-tmp` 自动启动独立的临时 MongoDB 副本集，结束后清理测试数据。首次执行需下载 MongoDB 二进制，Windows 下载约 600 MB，后续复用 `.cache/mongodb`；本机已有兼容的 mongod 时，可以设置 `MONGOMS_SYSTEM_BINARY` 为其完整路径。测试只向内存邮箱发信。Gmail 适配器单元测试检查 OAuth 请求、邮件编码与服务端错误处理。

手动验收可按以下顺序进行：

1. 注册后尝试登录，确认页面提示验证邮箱。从收到的邮件打开链接，再点击 **Verify email**。
2. 登录并刷新网页，打开 Account 确认显示自己的邮箱。在另一浏览器会话用同一账号登录。
3. 在已退出的浏览器或无痕窗口申请重置密码。通过重置邮件设置新密码，刷新之前的两个会话，两者都应回到登录页。
4. 用新密码登录，再退出。重复打开已使用的重置链接，应收到链接失效提示。

### 阶段 2 验收

1. 登录后点 **Save a job**，保存公司名、职位名和 JD。在 **Resume library** 创建 Backend 分组，上传一份虚构简历作为 v1。
2. 打开岗位详情，选择 **Applied** 并绑定 v1。上传 v2，再从简历库删除 v1。回到该岗位下载原简历。可用 PowerShell 的 `Get-FileHash -Algorithm SHA256` 分别计算最初文件和下载文件的摘要。
3. 让两条记录使用同一个版本，删除其中一条，再下载另一条的快照。打开 **Statistics** 核对当前状态数与被拒阶段。
4. 使用专门建立的测试账号，在 **Account** 中注销。自动化集成测试会进一步直接检查数据库中账号、会话、事件、记录、文件元数据和所有文件分块是否清空，并重新下载另一账号的快照。

### 阶段 3 · 安装与验证 Chrome 插件

从仓库根目录执行 `npm.cmd run build`。启动本地数据库和网页，打开 Chrome 的 `chrome://extensions`，开启开发者模式，点击“加载已解压的扩展程序”，选择 `apps/extension/dist`。插件默认连接 `http://localhost:5173`。使用已有 HTTPS 网页部署时，在构建前设置环境变量 `WEB_ORIGIN`，API 的同名配置也须匹配。扩展文件变更后重新构建，并在 Chrome 的扩展管理页点击重新加载。

1. 在招聘页点插件，选择 **Connect account**。在 Job Tracker 网页登录并确认发起连接的账号，点击 **Allow saving jobs**。授权窗口关闭后可重新点开插件。
2. 打开 Greenhouse、Lever 或 Ashby 的托管岗位页，核对公司、职位、JD 后保存。在普通网页上先选中一段文字，再打开插件，可切换 **Selected text** 与 **Whole page**。Chrome 限制读取的页面仍可在网页端手动录入。
3. 点 **Open saved application** 检查 JD 与 Saved 状态。独立保存同一岗位会提示疑似重复，可先查看已有记录或选择 **Save anyway**。
4. 请求超时后重新打开弹窗并确认草稿的原始 URL，再次保存即可。若已经打开另一个网页，可用 **Capture current page** 替换旧草稿。**Disconnect** 撤销插件会话并移除当前账号的本地草稿。

真实 Chrome 验收覆盖了网页授权、普通网页选区、手工补填以及服务端提交后遇到网关错误的场景，重新打开弹窗后再次保存只产生一条记录和一条创建事件。平台样本的选择、字段指标和失败案例见[识别评估报告](apps/extension/evaluation/REPORT.md)。

### 阶段 4 · 岗位推荐

在 **Resume library** 上传一份含可选文字的虚构简历，在 **Recommendations** 选择版本和 **Keywords only**，点击 **Find matches**。本地关键词模式只需能访问招聘平台的公开接口。默认公司为 Discord（Greenhouse）、Spotify（Lever）和 Linear（Ashby），开发者可在 `apps/api/src/recommendations/defaults.ts` 修改默认值。用户可在 **Company boards** 增删公司，填写对应平台的 board identifier。

使用 AI 演示时，将未关联账单账户的免费项目密钥放入 API 的 `GEMINI_API_KEY` 并重启 API。默认模型为 `gemini-3.5-flash-lite`，更换模型前先确认免费项目支持。生产模式下默认关闭 AI，仅在访问范围已经限定为适用地区的私有演示环境中设置 `GEMINI_PRIVATE_DEMO=true`。Google 对向欧洲经济区、瑞士或英国用户提供服务有付费要求；面向这些地区的零成本部署使用关键词模式。密钥只在服务端使用。[Gemini 定价](https://ai.google.dev/gemini-api/docs/pricing) · [服务条款](https://ai.google.dev/gemini-api/terms)

- 选择 **Gemini reranking** 后，网页展示版本名、数据使用提示和可编辑的简历文本。取消会显示关键词结果。每次 AI 调用前都要再次预览并点击 **Confirm and send to Gemini**。演示使用虚构材料。
- 选择 **Blind comparison**，用同一批候选和相同的已审阅文本生成两组前五名。列表顺序随机；选择 A、B 或平局之后揭示方法、理由和分数。
- **Job pool** 显示各公司的岗位数和获取时间。部分来源不可用或缓存过期时，在结果上方提示。点击 **Save job** 可生成“已收藏”的 JD 快照；重复提示中可打开已有记录。
- 运行 `npm.cmd test` 可在无 Gemini 密钥时复验确认门槛、删改文本的传输、429 退避、失败回退、账号隔离、缓存刷新与收藏幂等性。

## 目录

- `apps/web` 提供 React 账号页、岗位列表与详情、简历库、统计，以及同源 API 客户端。
- `apps/api` 通过 routes、controllers、services、repositories 分离 HTTP、账号流程和数据库操作。
- `packages/shared` 提供严格的请求校验、公开账号类型与错误码。
- `apps/extension` 包含 MV3 弹窗、DOM 提取器、授权与保存用的 service worker，以及按公司划分的离线评估样本。
- `apps/api/tests` 包含真实数据库集成测试与邮件适配器测试。

## Design Decisions

**唯一邮箱与并发注册。** 共享规则统一去除邮箱两端空白并转为小写，MongoDB 的唯一索引负责最终裁决。API 在索引就绪后才开始监听。重复注册不修改原密码，新用户创建成功后才发送邮件。账号创建与外部发信无法原子提交，重发入口用于从投递失败中恢复。

**一次性链接。** 服务端生成 256 位随机令牌，用户文档只保存 SHA-256 摘要和到期时间。邮箱验证令牌有效期 24 小时，密码重置令牌为 30 分钟。每种用途只有最近一次签发的令牌有效。更新语句同时匹配摘要和有效期，在同一次写入中完成业务变更并清除令牌。并发点击时只有一次写入能命中。链接将令牌放在 URL fragment，网页通过显式提交消费它，邮件预览器打开网页不会触发账号变更。

**密码与会话。** 密码使用带随机盐的 Argon2id。每次登录生成独立的随机会话令牌，数据库保存摘要。浏览器使用 HttpOnly、SameSite=Lax Cookie，HTTPS 环境额外启用 Secure 和 `__Host-` 前缀。退出撤销当前令牌。重置密码时原子增加用户会话版本号，后续请求都会校验版本号和 7 天有效期。MongoDB TTL 回收过期会话。

**身份边界。** `/me` 只从会话解析用户标识，返回 ID 和邮箱。状态变更接口校验网页 Origin。后续投递与简历仓储查询需要同时绑定当前用户 ID 和资源 ID。网页登录会话与插件接入方案在各自阶段设计。

**等待与重试。** 网页阻止重复点击，慢请求显示等待说明，75 秒后允许用户重新操作。登录响应丢失时先通过 `/me` 核对账号。忘记密码和重发邮件对已注册和未知地址返回相同提示，发信异常记入服务端日志。数据库按固定时间窗限制来源 IP 和规范化邮箱的尝试次数；部署反向代理时需要按实际网络拓扑配置可信代理，否则 IP 限额可能由多个用户共享。

**存储与成本。** 服务端账号数据保存在 MongoDB，邮件通过 Gmail HTTPS API 发送。测试数据库和二进制缓存仅用于开发机器。阶段 1 不需要购买域名、启用计费或创建线上部署。

**JD 与投递简历的生命周期。** 创建岗位时一次写入 JD 纯文本、来源与保存时间。状态变更由专用接口处理，无法提交 JD 替换内容。标记 Applied 时，从当前用户的库中读取版本，把分组名、版本号、原文件名与文件引用复制到记录。此后岗位详情只依赖该记录和底层文件。PDF 支持在线查看，所有支持格式均可下载。

**文件去重与物理清理。** 以用户 ID 和文件 SHA-256 建立联合唯一索引。同一用户的多个版本与快照共享一份文件，各自持有一个引用。所有写操作先修改当前用户的一项计数，利用事务写冲突与自动重试串行化同一用户的并发操作。最后一个引用被删除时，在同一事务中删除 GridFS 元数据和全部分块。在注销与上传同时发生时，先提交的上传会被注销清理，后到的写入因用户不存在而终止。不同用户操作不同的计数文档。

**上传实现的取舍。** 单份简历上限为 8 MiB。API 在内存中有界接收文件并验证格式，采用 255 KiB 分块写入标准 GridFS 的 files 和 chunks 集合，下载使用驱动的 GridFSBucket 流。直接以同一数据库会话写入分块、元数据和业务引用，可以在事务中一起提交或一起回滚。上传中断时无需后台清理半成品文件。代价是每个在途上传占用至多 8 MiB 的原始文件缓冲，文件检查和驱动编码另有开销。同一用户的写操作也会互相等待，适用于个人求职记录规模。

**保存请求与疑似重复。** 每次保存操作携带 UUID。已提交请求可以重放并返回已有记录；相同 ID 携带不同内容会被拒绝。删除记录后保留仅包含标识与摘要的请求回执，过期的网络重试无法复活该记录。独立请求按用户、规范化职位与 JD 的指纹查重。规范化使用 Unicode NFKC 并去除空白，保留原始 JD 和大小写。指纹索引允许重复；用户确认后可再次保存。创建和流转事件在业务事务中写入，注销时一并清除。

**状态与统计口径。** 所有流转由 API 校验。Saved 进入 Applied 必须选择简历，投递日期取服务端时间；Applied 可以进入 OA 或直接进入 Interview。Offer 和 Rejected 是终态，拒绝记录保存流转前阶段。看板的投递总数排除 Saved，进入过面试数为当前 Interview、Offer 与面试阶段被拒数量之和。统计依据当前用户的现存岗位，删除记录后同步反映在读数中。

**插件权限与授权。** 点击扩展按钮后才以 activeTab 和 scripting 临时读取当前页。插件主机权限只覆盖 Job Tracker 网页源。网页授权接口接受现有网页会话；服务端绑定固定的插件回调地址并发放有效期两分钟的一次性授权码。插件在 Chrome identity 流中校验 state，以 S256 PKCE 兑换仅限插件接口的七天期凭据。服务端保存摘要。密码重置会使旧凭据与未兑换授权码失效，注销账号会清除全部插件凭据。

**插件保存与评估。** 已连接账号的待提交草稿和操作 ID 存在本机 Chrome 扩展存储。保存请求经 service worker 发送，服务端赋予 extension 来源，复用网页的重复检查、请求回执和事务。创建事件记录平台、采集方式、各字段是否识别、是否编辑及最终处理方式；事件仅保存判断标记。评估实际免纠错保存率时，以采用自动识别 JD 的保存为样本，统计三字段都自动得到且均未修改的比例，并单列选区和整页保存。按字段计算自动填充后保留原值的比例时，同时报告识别覆盖率，以免漏识别被误算为正确。

**岗位池与时效。** 只在用户运行推荐时访问所选公司的公开接口。每个公开岗位池压缩后以单个 MongoDB 文档原子替换，单板压缩上限 15 MiB。6 小时内复用，刷新失败时最多使用 7 天前的副本，过期缓存由 TTL 清理。用户的自定义公司名只在取出缓存后使用。单实例 API 内合并同板并发刷新，所有 Lever 分页请求共用至少一秒的启动间隔。横向部署多个 API 实例时，刷新锁和 Lever 限流需要跨进程协调。

**两层排序与免费配额。** 关键词基线按简历与职位标题、JD 的词项重合计算加权余弦相似度，标题词权重为 4，保留 C++、C#、.NET 和 Node.js 等技术词。精排最多一次批量处理 10 个候选，输出前五项；模型请求包含经确认的简历文本（预览上限 24,000 字符）及每个岗位最多 6,000 字符的 JD。单次 429 最多退避重试两次；服务器要求等待超过 5 秒时直接返回关键词结果。服务端核对所有候选 ID、分数和理由，明确标记降级结果。

**推荐快照与数据边界。** 简历按用户和版本读取，PDF、DOCX 和 DOC 在服务端内存解析。扫描件、加密文件或无可读文本的版本显示错误。预览、编辑、个人排名和盲测选择只存在于当前页面会话。HMAC 将候选内容绑定到用户及所选版本，服务端验证后从客户端持有的原始候选保存 JD。这样无需存推荐历史，岗位池刷新或岗位下架也不会改变已展示的快照。开发者默认公司清单与个人增删项分开存储，用户配置和签名密钥随账号一起删除。
