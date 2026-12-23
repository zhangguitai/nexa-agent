# NEXA Agent Workspace

> AI Agent 智能体、混合 RAG 与多智能体工作流平台

**技术文档（PDF，30 页）**：[`NEXA_Agent_Workspace_技术文档/NEXA_Agent_Workspace_技术文档_v2.0.pdf`](NEXA_Agent_Workspace_技术文档/NEXA_Agent_Workspace_技术文档_v2.0.pdf)

**演示视频（MP4，7 分 23 秒 · 1080p · 普通话旁白 + 内嵌字幕）**：[`NEXA_Agent_Workspace_演示视频/NEXA_Agent_Workspace_演示视频.mp4`](NEXA_Agent_Workspace_演示视频/NEXA_Agent_Workspace_演示视频.mp4)（仓库内为约 9MB 压缩版，分辨率仍为 1920×1080；约 82MB 的高清原版随参赛材料单独提交），外挂字幕 [`NEXA_Agent_Workspace_演示视频/NEXA_Agent_Workspace_演示视频.srt`](NEXA_Agent_Workspace_演示视频/NEXA_Agent_Workspace_演示视频.srt)

## 团队信息

| 项目 | 内容 |
| --- | --- |
| 团队名称 | 上分只摆烂|
| 团队成员 | 张贵泰、马勇、从荣达 |
| 项目仓库 | <https://github.com/zhangguitai/nexa-agent> |
| 前端技术 | React 19 + TypeScript 5.9 + Vite 8 + Zustand + lucide-react |
| 后端技术 | Node.js 内置模块（Agent Gateway / RAG / MCP / SSE） |
| 项目状态 | 可本地开发、可生产构建、可 Docker 部署，支持真实模型与本地演示双模式 |

## 项目简介

NEXA Agent Workspace 是一个可直接运行的 AI Agent Web 应用。用户只需描述目标，Agent 即可完成任务理解、自主规划、企业知识检索、数据读取、工具调用和结果交付；所有执行过程均以可观测轨迹呈现，并支持多轮追问、停止执行与人工审核。

配置模型 Key 后，Node.js 服务端调用 OpenAI 兼容的 Chat Completions 接口，**所有工具轮次均使用 `stream=true` 读取模型原生 token**；工作流画布通过 **自然语言生成节点**，并把任务提交到 Planner → Researcher → Reviewer → Writer 四角色协作流，由真实 SSE 事件驱动节点状态。回答会逐句执行**论断级证据核验 v2**（数字一致性校验、引用加权支撑度与留一法来源边际贡献），每次交付自动封存可离线校验的 **SHA-256 证据包**；流式输出经过**跨分块实时脱敏护栏**，检索阶段执行**跨文档数值冲突检测**；运行账本内置 **SHA-256 审计哈希链**、**45 条红队回归集**与**事件时间线回放**，价值页可使用账本实测数据校准 ROI。未配置 Key 或模型异常时，系统自动切换到结构一致的本地演示模式，保证离线或模型不可用时的稳定运行。

## 核心功能

- **React 工程化前端**：12 个视图均使用 React + TypeScript 实现，能力页与业务页通过 `React.lazy` 路由级拆包，导航悬停/聚焦时按需预取；状态由 Zustand 管理并持久化会话、任务、运行记录、主题与工作流；路由级 ErrorBoundary 支持当前页重试。
- **智能对话**：流式输出渲染、多轮上下文、停止生成、重新生成、会话切换、Markdown 导出、Web Speech 语音输入、TTS 朗读、会话/来源/工具轨迹展示；回答下方展示**论断级证据核验**结果，可展开逐句查看论断支撑度、命中的来源与待核实论断，并随 Markdown 报告导出。
- **多智能体协作**：开启「协作编排」后由 Planner → Researcher → Reviewer → Writer 四角色协作，角色交接、审查分、缺口、来源与最终正文实时可见，最终交付物同样执行论断级核验。
- **自然语言生成工作流**：在「工作流」输入目标，调用 `/api/workflow/plan` 生成 4–6 个可执行节点，模型输出经过 Schema 校验与最多 2 次自动修复重试；点击运行后调用 `/api/agent/team/stream`，节点由真实 SSE 事件驱动，支持停止执行。
- **混合 RAG 实验室**：26 篇内置文档、47 个索引块；复合问题自动拆分并并行召回，以 RRF 融合结果；支持 BM25 / TF-IDF / **本地 192 维字符 n-gram 向量** / Hybrid / MMR / 可选远端 Embedding 现场消融对比；**跨文档数值冲突检测**识别同一口径在不同文档中的矛盾数值；**65 道四类分层评测题**（单跳 46 / 多文档 7 / 同义改写 5 / 应拒答 7）实时评测 Hit@5、Hit@3、MRR@5、Recall@5、nDCG@5、拒答准确率与文档多样性，并输出高/中/低置信度与拒答建议。
- **知识库与数据权利**：支持上传或粘贴 Markdown / TXT / CSV / JSON 文本，调用 `/api/knowledge/ingest` 实时重建索引并持久化到 `data/user-knowledge.json`；支持**公网网页链接导入**（`/api/knowledge/ingest-url`：仅 http/https 80/443、DNS 解析后二次校验私有/保留 IP、逐跳复检重定向、8 秒超时与 2MB 上限）；用户文档可单项删除（同步重建 RAG 索引与 MCP 知识快照），并可通过 `/api/privacy/export` 导出个人数据、任务、审批、运行与审计记录（不含 API Key）。
- **MCP 集成**：JSON-RPC 2.0 端点实现 `initialize / tools/list / tools/call / resources/list / resources/read / prompts/list / prompts/get`，MCP 清单声明 11 个可执行工具（其中 7 个进入策略白名单并共享同一服务端 Schema 校验与人工审批策略层），支持真实 stdio 子进程 MCP 服务；同一轮多个只读低风险工具并行执行。
- **安全护栏**：提示词注入检测（**NFKC 全角归一、零宽字符剥离、拆字合并等抗混淆归一化**）、PII 脱敏（含分隔手机号）、输出密钥/提示词泄露扫描、**流式输出实时护栏**（跨分块保留尾窗，不切断词元地脱敏密钥、手机号与邮箱）、工具白名单、Schema 参数校验、风险分级与人工审批矩阵、最多 4 轮工具循环、安全拦截与审计轨迹；**审计哈希链**（每条审计记录记录前序哈希与自身 SHA-256，可重算校验完整性）与**红队自动化回归**（45 条用例覆盖注入、PII、输出泄漏与正常请求四类，实时统计通过率与分类明细）。
- **可验证证据包**：每次对话、协作编排或工作流交付后，服务端将问题、回答、来源片段、核验结论、安全与审查结果、工具轨迹按**排序键规范化 JSON** 计算 SHA-256 封存（`nexa-evidence-bundle/2.0`），在对话与运行记录中展示封存码，支持导出 JSON 与调用 `/api/evidence/verify` 离线校验结构、回答哈希、来源哈希与封存哈希；任一字段被篡改即校验失败。
- **多模态创作台**：Canvas 真实像素特征提取、视觉模型或本地像素分析三路径标注、可选**端侧模型识别**（浏览器内按需加载 Transformers.js，优先 `device: "webgpu"` + `q8` 量化推理，不支持时自动回退 WASM，图片不上传）、视频抽帧逐帧分析、语音合成。
- **任务中心 / 运行记录**：任务四阶段看板、人工审核推进；对话与工作流每次执行自动写入服务端运行账本（耗时、模式、证据数、轨迹、审查结果、关键事件），页面合并本地历史，支持刷新、展开轨迹、**事件时间线回放**（播放/暂停、上一步/下一步、1x/2x/4x 速度、进度拖动与最终输出预览）与 JSON 导出。
- **价值论证**：可调 ROI 测算器、公开假设口径、商业模式、ROI Markdown 报告导出与可复核能力证据入口；提供**账本实测校准**面板，直接读取运行账本的真实执行次数、平均耗时、工具调用/证据引用与可回放记录数，并按人工处理基线折算累计节省工时。
- **三套主题与无障碍**：浅色 / 深色 / 高对比主题；跳过导航链接、语义化标签、可见焦点态与 `prefers-reduced-motion` 适配。
- **性能优化**：Vite 按视图拆包与导航预取、内容哈希资源长缓存、Brotli / gzip 压缩、ETag 条件请求（304）。

## 技术架构

~~~mermaid
flowchart LR
  U[Web 用户] --> UI[React 19 + TypeScript 工作台]
  UI -->|SSE / JSON| API[Node Agent Gateway]
  API --> LLM[OpenAI 兼容大模型]
  API --> RAG[BM25 + TF-IDF + 本地向量 RAG]
  API --> MCP[MCP JSON-RPC 2.0]
  API --> SAFE[抗混淆护栏 / 流式输出脱敏]
  API --> EVID[证据包 SHA-256 封存与校验]
  API --> KB[(内置 + 用户知识库 + 网页导入)]
  API --> VISION[视觉模型 / 端侧 WebGPU / 像素分析]
  RAG --> KB
  MCP --> RAG
  VISION --> API
  API -->|event-stream| UI
~~~

| 层级 | 技术与职责 |
| --- | --- |
| Web 体验层 | React 19、TypeScript、Vite、Zustand、lucide-react；负责 12 个视图、状态持久化、SSE 消费与响应式交互 |
| Agent Gateway 层 | Node.js 内置模块；负责模型代理、工具调用循环、多智能体编排、流式转发、AbortSignal 取消与错误降级 |
| AI 能力层 | `lib/ai-core.mjs`：中文二元分词、分块、BM25 + TF-IDF + 本地 192 维字符向量检索、RRF 多查询融合、MMR 重排、置信度校准、抗混淆安全护栏、流式输出脱敏、论断核验 v2、跨文档数值冲突检测、MCP 注册表；`lib/knowledge-base.mjs`：26 篇内置知识与 65 题分层评测集；`lib/evidence.mjs`：规范化哈希与证据包封存/校验；`lib/url-safety.mjs`：URL SSRF 校验与 HTML 正文抽取；`lib/tool-policy.mjs`：工具 Schema 与风险策略 |
| 数据层 | 26 篇内置企业知识演示文档 + `data/user-knowledge.json` 用户导入持久化（网页导入经校验后写入）；演示指标可替换为真实数据源 |

前端运行时零框架外业务依赖，服务端运行时零第三方 npm 包（开发期使用 Vite / TypeScript / ESLint / Prettier / Vitest）。

## 快速开始

### 环境要求

- Node.js **20.19+ 或 22.12+**，推荐 Node.js 24。
- npm（随 Node.js 安装）。
- Python 3.10+ 与 Playwright（可选，用于浏览器端到端验收）。
- Chrome / Edge（可选，支持 Web Speech 语音能力）。

### 安装与开发

~~~bash
npm install
npm run dev
~~~

`npm run dev` 会并行启动：

- Node Agent Gateway：`http://localhost:4173`
- Vite 前端开发服务器：`http://localhost:5173`（已配置 `/api` 代理到 4173）

浏览器访问 `http://localhost:5173` 即可开发调试。

### 生产构建与运行

~~~bash
npm run build
npm start
~~~

`npm start` 通过 `prestart` 自动构建，Node 服务在 `http://localhost:4173` 托管 `dist/` 构建产物与 API。

### 接入真实大模型

~~~powershell
Copy-Item .env.example .env
~~~

~~~dotenv
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_MODEL=deepseek-chat
LLM_API_KEY=your_api_key
LLM_EMBEDDING_MODEL=
PORT=4173
~~~

| 变量 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `LLM_BASE_URL` | 真实模型模式必填 | `https://api.deepseek.com/v1` | OpenAI 兼容接口根地址，不包含 `/chat/completions` |
| `LLM_MODEL` | 真实模型模式必填 | `deepseek-chat` | 文本模型名称 |
| `LLM_API_KEY` | 真实模型模式必填 | 空 | 仅服务端读取，不进入浏览器 |
| `LLM_EMBEDDING_MODEL` | 否 | 空 | 配置后启用 Embedding + BM25 混合检索，失败自动回退本地 |
| `PORT` | 否 | `4173` | HTTP 服务端口 |
| `DEMO_PACE_MS` | 否 | `0` | 仅本地演示模式：每 6 字分块的流式发送间隔（毫秒），用于现场演示/录屏时呈现逐字输出节奏，不影响真实模型的原生流式 |
| `DEMO_PACE_START_MS` | 否 | `0` | 仅本地演示模式：开始输出正文前的停顿（毫秒），让计划与工具轨迹先呈现 |

也可以在页面右上角「模型配置」中现场切换 OpenAI / DeepSeek / 智谱 / 通义 / Moonshot 预设，密钥仅保存在服务端内存中。

### 一键质量检查

~~~bash
npm run check
~~~

`npm run check` 依次执行：

1. ESLint（React Hooks / TypeScript 规则）
2. Prettier 格式检查
3. TypeScript 严格类型检查（前端 `tsconfig.json` + 后端 `tsconfig.backend.json`）
4. 后端 `node:test` 单元测试（21 项）
5. 前端 Vitest + Testing Library 单元测试（18 项）
6. Vite 生产构建（类型检查 + 分包）
7. Node 服务端、AI 内核、知识库、证据包、URL 安全、MCP 与工具策略语法检查

### 浏览器端到端验收

~~~bash
python -m pip install -r requirements-dev.txt
python tests/visual_check.py
~~~

验收脚本会自动启动临时服务（演示模式，端口 4174），覆盖：工作台、命令中心、智能对话流式与协作编排、自然语言工作流生成与执行、任务中心、知识库导入、工具连接、运行记录、RAG 实验室、多模态、安全护栏、MCP JSON-RPC、价值论证、三主题循环与 390px 移动端。

## 目录结构

~~~text
.
├─ index.html                  # Vite 入口
├─ src/
│  ├─ main.tsx                 # React 入口
│  ├─ App.tsx                  # 哈希路由、视图懒加载、健康检查
│  ├─ types.ts                 # 前端全链路 TypeScript 类型
│  ├─ components/              # AppShell、命令中心、模型配置、Markdown、指标卡等
│  ├─ views/                   # 12 个业务视图（Dashboard / Chat / Workflow / RAG / ...）
│  ├─ store/                   # Zustand 持久化状态与 Toast 状态
│  ├─ services/api.ts          # 类型化 API 服务层
│  ├─ lib/                     # SSE、证据支撑度、工作流映射、ROI、Canvas 像素工具
│  ├─ data/seed.ts             # 演示数据与工作流默认节点
│  └─ styles/                  # 基础设计系统 + React 补充样式
├─ lib/
│  ├─ ai-core.mjs              # BM25/TF-IDF/本地向量、RRF、MMR、置信度、核验 v2、冲突检测、流式护栏、红队回归、安全护栏、MCP 注册表
│  ├─ knowledge-base.mjs       # 26 篇内置知识文档与 65 题四类分层评测集
│  ├─ evidence.mjs             # 规范化 JSON、SHA-256 证据包封存与校验
│  ├─ url-safety.mjs           # URL SSRF 防护校验与 HTML 正文抽取
│  ├─ tool-policy.mjs          # 工具白名单、Schema 校验、风险分级与审批策略
│  └─ demo-reply.mjs           # 意图驱动演示回复引擎
├─ server.mjs                  # 静态托管、模型代理、工具循环、RAG、MCP、证据包、知识库、SSE
├─ tests/
│  ├─ core.test.mjs            # 后端 AI 内核、RAG、证据包、URL 安全、工具策略、核验与红队回归测试（21 项）
│  └─ visual_check.py          # Playwright 端到端验收
├─ dist/                       # Vite 生产构建产物
├─ data/                       # 用户知识库、运行账本与 MCP 快照持久化（运行时生成）
├─ tsconfig.json               # 前端 TypeScript 严格配置
├─ tsconfig.backend.json       # 后端 checkJs 配置
├─ vite.config.ts / vitest.config.ts / eslint.config.js / .prettierrc.json
└─ Dockerfile
~~~

## Docker 部署

~~~bash
docker build -t nexa-agent-workspace .
docker run -d --name nexa-agent -p 4173:4173 nexa-agent-workspace
~~~

接入真实模型：

~~~bash
docker run -d \
  --name nexa-agent \
  -p 4173:4173 \
  -e LLM_BASE_URL="https://api.deepseek.com/v1" \
  -e LLM_MODEL="deepseek-chat" \
  -e LLM_API_KEY="your_api_key" \
  -e LLM_EMBEDDING_MODEL="text-embedding-3-small" \
  nexa-agent-workspace
~~~

Dockerfile 采用多阶段构建：第一阶段 `npm ci && npm run build`，运行阶段仅复制 `server.mjs`、`lib/` 与 `dist/`，不携带开发依赖与密钥。

## 工具调用与安全

| 工具 | 用途 | 策略 |
| --- | --- | --- |
| `search_knowledge` | 多查询 RRF + MMR 混合 RAG 检索并返回可解释分数 | 只读 · 低风险 · 直接执行 |
| `get_project_metrics` | 读取产品与增长运营指标 | 只读 · 低风险 · 直接执行 |
| `funnel_compare` | 比较产品与增长漏斗阶段 | 只读 · 低风险 · 直接执行 |
| `kb_read` | 按 ID / 标题读取知识原文 | 只读 · 低风险 · 直接执行 |
| `multimodal_analyze` | 基于像素特征执行可解释图像分析 | 只读 · 低风险 · 直接执行 |
| `create_follow_up` | 创建可追踪任务 | 写操作 · 中风险 · 人工审批 |
| `send_notification` | 生成协作渠道通知草稿 | 外部副作用 · 高风险 · 人工审批 |

- 模型最多执行 4 轮工具调用，避免失控循环；未知工具由服务端白名单直接拒绝。
- 每次 Function Calling 都经过 `enforceToolPolicy` 二次校验：检查必填项、类型、枚举、长度与数值范围，丢弃未声明字段，并返回统一策略摘要。
- 工具策略矩阵可在「工具连接」现场查看：7 个工具、5 个只读工具、2 个审批工具，100% Schema 校验覆盖。
- 写操作与外部通知只生成待审批任务/草稿，人工确认前绝不声称“已发送”。
- 涉及企业事实时优先调用工具，不依赖模型记忆；工具失败会返回明确错误而非伪造成功。
- 静态服务仅放行 `dist/index.html` 与 `dist/assets/*`；源码、配置与脚本返回 403，阻断路径穿越。
- 文本资源启用 Brotli / gzip 压缩、弱 ETag 与 304 条件请求；API 响应返回 `Cache-Control: no-store`。
- API Key 只保存在服务端环境变量或内存中，不写入前端、不随响应回传；`.env` 已被 git 与 Docker 忽略。
- 模型请求默认 35 / 45 秒超时，429 / 5xx / 网络错误自动重试一次；客户端中止对话或工作流时向上游传递 `AbortSignal`。
- 用户文档删除后同步重建 RAG 索引并刷新 MCP stdio 知识快照；隐私导出默认排除 API Key。

## 测试与验证结果

- **自动化检查**：`npm run check` 覆盖 ESLint、Prettier、前后端 TypeScript 检查、后端 21 项测试、前端 18 项测试、Vite 生产构建与服务端语法检查。
- **接口验证**：覆盖复合查询分解、策略消融、65 题分层评测、证据包封存与篡改识别、网页导入 SSRF 拦截、工具策略拒绝、知识导入/导出/删除、SSE 运行账本写入与清理。
- **可信治理接口**：`/api/verify` 返回逐句论断支撑、数字一致性与来源边际贡献；`/api/audit/verify` 校验审计哈希链完整性；`/api/safety/redteam` 红队用例 45/45 通过；`/api/evidence/verify` 校验证据包封存哈希并可识别篡改；`/api/roi/measured` 聚合账本运行次数、平均耗时、工具调用/证据引用、可回放记录与已封存证据包。
- **端到端验收**：`python tests/visual_check.py` 通过真实 Edge / Chromium 覆盖全部 12 个视图、流式对话、协作编排、自然语言工作流、知识导入、MCP 协议、三主题与 390px 移动端。
- **RAG 离线评测**（本地 BM25 + TF-IDF + 192 维字符向量混合 + MMR）：65/65 通过，Hit@5 = 100%，MRR@5 = 1.00，nDCG@5 = 1.00，拒答准确率 100%；分层结果覆盖单跳、多文档、同义改写与应拒答负样本。
- **策略消融**：同一问题可比较 BM25-only、TF-IDF-only、本地 192 维字符向量、Hybrid、Hybrid + MMR 与可选远端 Embedding，返回 Top1、耗时、独立文档数与置信度。
- **生产构建**：CSS gzip 约 26.0KB，入口 JS gzip 约 14.2KB，公共 vendor gzip 约 78.1KB，12 个视图按需拆包；证据包组件独立分包。
- **演示视频**：`NEXA_Agent_Workspace_演示视频/NEXA_Agent_Workspace_演示视频.mp4`（1920×1080 / H.264 + AAC / 25fps / 7 分 23 秒，16 个场景、123 条字幕），包含片头片尾、章节标签、真实应用演示、动态信息页、普通话旁白与内嵌字幕；仓库内为约 9MB 的 1080p 压缩版（CRF 41 重编码，单声道 48kbps 音频），约 82MB 的高清原版随参赛材料单独提交。

## 技术边界说明

- 真实模型、Embedding、视觉模型能力依赖所配置的外部 API 可用性；本地演示模式保证稳定运行。
- 本地多模态默认基于 Canvas 像素统计的启发式分类，不等价于通用视觉理解；配置视觉模型后走真实模型推理，也可在浏览器内按需加载 Transformers.js 端侧模型（需网络访问 CDN，首次加载有模型下载耗时）。
- 多智能体为提示词编排与角色接力，不是多个独立训练的模型；RAG 离线评测为 65 题内部标注集（单跳 46 / 多文档 7 / 同义改写 5 / 应拒答 7），不等同于第三方基准。
- ROI 与教育场景数据为公开假设的演示口径；价值页的账本实测校准仅统计服务端运行账本的真实运行记录，折算节省工时所使用的人工基线仍是可调假设，不代表已签约客户或审计后的真实业绩。
- 论断核验 v2 基于词面覆盖、引用加权与数字一致性，并给出留一法来源边际贡献（衡量来源对结论的独有支撑，不等同因果重要性）；仍属轻量可解释校验，不等价于语义蕴含或事实核查模型。
- 跨文档冲突检测与流式脱敏护栏均为保守启发式：前者仅在共享指标词且单位一致时提示疑似数值冲突，后者依赖规则正则与尾窗，不替代完整 DLP；证据包与审计哈希链提供 SHA-256 完整性校验，尚未接入外部可信时间戳或不可变存储。
- 网页导入已做协议/端口白名单、DNS 解析后私网校验、重定向逐跳复检与体积/超时限制，但未接入出口代理或域名信誉库；公网内容仍可能含不可信信息，导入前建议人工确认来源。
- 端侧视觉识别会在不支持 WebGPU 的浏览器回退 WASM，首次使用需从 CDN 下载模型；默认本地像素分析仅为可解释启发式，不等价于通用视觉理解。
- 项目仍为单用户本地工作台，尚未实现真实登录鉴权、多租户、计费与外部数据库；当前数据权利闭环覆盖本地用户文档与运行记录的导出/删除，后续可接入企业 SSO、知识库数据源与审计中心。

## 功能演示路线

1. **智能对话**：发送复合任务，观察真实 SSE 事件（plan / trace / sources / grounding / delta / done）、逐句证据核验与安全审查；完成后到「运行记录」确认服务端账本新增记录。
2. **协作编排**：打开「协作编排」开关，展示四角色 handoff、Researcher 补检索与 Reviewer 审查闭环，以及最终交付物的论断核验。
3. **RAG 实验室**：执行复合问题，查看查询分解、RRF 融合、MMR 重排、置信度校准与跨文档数值冲突提示；再对比同一问题的 BM25 / TF-IDF / 本地向量 / Hybrid / MMR 策略，并用 65 题四类分层评测验证指标。
4. **知识库与隐私**：导入一段真实文本或一个公网网页链接，观察索引实时增长；导出个人数据，再删除该用户文档，确认索引与 MCP 快照同步更新；尝试导入内网地址确认被 SSRF 防护拒绝。
5. **工作流**：输入自然语言目标 → AI 生成节点（Schema 校验与修复）→ 运行工作流 → 节点由真实事件驱动完成，完成后封存证据包并在运行记录中校验。
6. **工具策略与 MCP**：在「工具连接」查看 7 个工具的 Schema 与审批矩阵；MCP 控制台发送非法参数或写操作 `tools/call`，验证拒绝/审批策略。
7. **安全护栏**：演示注入拦截（含零宽字符/全角混淆）、PII 脱敏、流式输出实时脱敏与输出密钥扫描；在治理卡片现场重算审计哈希链、重跑 45 条红队回归用例。
8. **运行回放与证据包**：在「运行记录」展开任意运行，查看封存证据包、导出 JSON 并校验完整性，再用播放器按事件时间线回放执行过程。
9. **价值论证**：展示账本实测校准面板（含可回放记录与已封存证据包计数），调整人工基线并导出 Markdown 报告，说明公开假设、数据权利闭环与商业模式。
10. **多模态创作台**：上传图片体验本地像素分析，并演示可选的浏览器内端侧模型识别（优先 WebGPU 量化推理，自动回退 WASM）。
