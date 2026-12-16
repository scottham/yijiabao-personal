# 溢价宝个人版 · YIJIABAO Personal

在本机查看 ETF 的成交价、参考溢价率、净值溢价率和成交量。支持日线、月线、分钟线、最多六窗对比、跨 ETF 公式。界面可切换中文和英文。

**首次体验无需账号或行情接口。** 演示会生成 4 只虚构 ETF，每只 260 个工作日、最后 5 天各 240 根分钟线。日期未扣除节假日，所有数值均为模拟。仓库没有附带真实行情、在线服务的访问权限或任何数据许可。

## 本机启动

使用 macOS 或 Linux 的普通用户。准备 Node.js 22.14+、npm、Python 3.11+、Rust stable（含 Cargo）和 PostgreSQL 16+。确保 `initdb`、`pg_ctl`、`psql`、`createdb` 在 PATH 中。无需先启动系统 PostgreSQL 服务。

下载 ZIP 并解压，或用 Git 克隆。在项目根目录执行

```sh
npm ci
npm run demo
```

首次需要下载依赖和编译 Rust。终端打印地址后，打开 [http://127.0.0.1:3200](http://127.0.0.1:3200)。如端口被占用，运行 `YJB_PORT=3210 npm run demo`。如果解压工具未保留执行权限，先运行 `chmod +x scripts/pg/local.sh`。

在图表上点击 **ƒx**，输入 `900001.close - 900002.close`，可选填名称，未命名时窗口显示公式原文。支持多只 ETF，例如 `(900001.close + 900002.close + 900003.close) / 3`，只计算共同的时间点。切换到 5 分钟周期可查看两只模拟 ETF 的价差。参考溢价率示例为 `(900001.close / 900001.iopv - 1) * 100`，显示单位选 %。

用 Ctrl+C 停止网页服务，再执行 `npm run pg:stop` 停止该目录下的数据库。下次运行 `npm run demo` 会复用相同数据。源码路径尽量简短，避免 PostgreSQL 的 Unix 套接字路径超长。

## 导入自己的数据

把有权使用的行情文件放在仓库外的独立目录。**不要将个人数据放入 public 或提交到 Git。** 使用 `node scripts/demo.mjs` 可在 `.yjb/demo/` 生成完整输入样例，字段定义见 [types.ts](lib/market/types.ts)。个人数据请省略 `demo` 字段。

| 输入文件 | 格式 |
| --- | --- |
| `data.json` | 根对象含 `verifiedOn` 和 `funds`。每只 ETF 使用 `RawFund` 结构，含六位字符串代码、基本信息、来源、`minuteHistory` 和按日期升序排列的 `rows`。每行包括 `date`、`close`、`nav`。来源网址可填空字符串。 |
| `day-refs.json` | 以代码、日期为两级键。每天为 `[开, 高, 低, 收, 成交量, IOPV, 成交额]`。 |
| `<六位代码>.json` | 每只 ETF 一个文件，以日期为键。每天为按时间升序排列的 `[分钟序号, 开, 高, 低, 收, IOPV, 成交量]` 数组。 |

- 日期为 `YYYY-MM-DD`，北京时间 UTC+8。分钟序号从午夜算起，例如 09:31 为 571，15:00 为 900。
- 价格为人民币元，最多 3 位小数。净值和 IOPV 最多 4 位小数，成交量为正整数份，成交额为元，最多 2 位小数。使用未复权价格。涉及份额拆分时请核对 [拆分日期](lib/market/metrics.ts)。
- 每只基金至少提供一条匹配的净值记录和一个有完整分钟数据的交易日。分钟的开高低收、成交量合计必须与日线一致。将这些日期和分钟总条数填入 `minuteHistory.dates` 和 `minuteHistory.count`。
- 日线、分钟线由使用者提供。网页读取本机归档，分时显示最近导入的交易日，不会自动采集实时行情。

```sh
npm run pg:pack -- /path/to/input
npm run pg:import -- /path/to/input
npm run build
npm start
```

打包器在输入目录生成 `archive/`。导入器在事务中校验并写入本地 PostgreSQL。演示库 `yjb_demo` 与个人库 `yjb_personal` 分开。重复导入相同归档会跳过，已有数据时拒绝用不同归档覆盖。要试用另一份归档，可在新的项目目录操作。请自行备份个人数据。

### 可选的单位净值核对

如需使用证监会基金信息披露接口，先确认有权访问并使用相应数据。仅在已导入个人数据后执行 `npm run pg:nav:enable`，该操作会为个人库配置净值来源。运行 `npm run pg:nav -- --code 代码 --start YYYY-MM-DD --end YYYY-MM-DD --check` 可只请求和校验。去掉 `--check` 后才会尝试写入披露记录，冲突数据保留待核对。接口可能返回 405 等错误，失败时停止，演示和本地导入均无需该接口。

## 运行边界和测试

Next.js 构建静态前端，Rust 通过只读事务访问数据库并提供网页与 API。服务只监听 IPv4 回环地址，无登录鉴权。同一机器上的其他进程也能访问该端口，请仅在可信设备使用，勿直接映射到公网。数据库位于 `.yjb/dev-pg`，通过本机 Unix 套接字通信。

```sh
npm test
npx playwright install chromium
npm run test:e2e
npm run pg:stop
```

端到端测试使用独立的演示库和端口 32237。图表使用 [TradingView Lightweight Charts™](https://www.tradingview.com/lightweight-charts/)，见[第三方许可](public/vendor/LICENSE.txt)。
