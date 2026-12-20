# NEXA Agent Workspace

> 面向传智杯 AI Web 网页开发挑战赛的 AI Agent 智能体、混合 RAG 与多智能体工作流平台

**技术文档（PDF，25 页）**：[`docs/NEXA_Agent_Workspace_技术文档.pdf`](docs/NEXA_Agent_Workspace_技术文档.pdf)

**演示视频（MP4，6 分 41 秒 · 1080p · 普通话旁白 + 内嵌字幕）**：[`docs/NEXA_Agent_Workspace_演示视频.mp4`](docs/NEXA_Agent_Workspace_演示视频.mp4)（外挂字幕 [`docs/NEXA_Agent_Workspace_演示视频.srt`](docs/NEXA_Agent_Workspace_演示视频.srt)）

## 团队信息

| 项目 | 内容 |
| --- | --- |
| 团队名称 | 上分只摆烂|
| 参赛院校 | 枣庄学院 |
| 团队成员 | 张贵泰、马勇、从荣达 |
| 项目仓库 | <https://github.com/zhangguitai/nexa-agent> |
| 前端技术 | React 19 + TypeScript 5.9 + Vite 8 + Zustand + lucide-react |
| 后端技术 | Node.js 内置模块（Agent Gateway / RAG / MCP / SSE） |
| 项目状态 | 可本地开发、可生产构建、可 Docker 部署，支持真实模型与本地演示双模式 |

## 项目简介

NEXA Agent Workspace 是一个可直接运行的 AI Agent Web 应用。用户只需描述目标，Agent 即可完成任务理解、自主规划、企业知识检索、数据读取、工具调用和结果交付；所有执行过程均以可观测轨迹呈现，并支持多轮追问、停止执行与人工审核。

配置模型 Key 后，Node.js 服务端调用 OpenAI 兼容的 Chat Completions 接口，**所有工具轮次均使用 `stream=true` 读取模型原生 token**；工作流画布通过 **自然语言生成节点**，并把任务提交到 Planner → Researcher → Reviewer → Writer 四角色协作流，由真实 SSE 事件驱动节点状态。回答会逐句执行**论断级证据核验**（有据/待核实、引用覆盖与词面支撑度），运行账本内置**SHA-256 审计哈希链**、**红队回归集**与**事件时间线回放**，价值页可使用账本实测数据校准 ROI。未配置 Key 或模型异常时，系统自动切换到结构一致的本地演示模式，保证评审现场稳定运行。

## 国赛评分维度对照

| 评分维度 | 当前落地实现 | 可现场验证入口 |
| --- | --- | --- |
| AI 技术深度 35% | 原生流式 Tool Calling、四角色多智能体、多查询分解 + RRF 融合 + BM25/TF-IDF/Embedding + MMR 多样性重排 RAG、38 题多策略离线评测与置信度校准、论断级证据核验、工具参数策略引擎、MCP JSON-RPC 2.0、注入/PII/输出护栏与 23 条红队回归用例、SHA-256 审计哈希链、结构化输出校验重试、图像/视频/语音融合与可选端侧视觉推理 | 智能对话、RAG 实验室、工具连接、MCP 集成、安全护栏、多模态创作台 |
| 创新性 25% | 「一句话生成可执行工作流」、真实事件驱动画布、RAG 多策略消融与 MMR/置信度可视化、MCP 现场协议控制台、工具权限矩阵、服务端运行账本、逐事件时间线回放、账本实测 ROI 校准 | 工作流、RAG 实验室、工具连接、MCP 集成、运行记录、价值论证 |
| 前端工程质量 10% | React 19 + TypeScript 严格模式、12 视图懒加载 + 悬停/聚焦预取、路由级 ErrorBoundary、Zustand 持久化、ESLint + Prettier + Vitest、Vite 分包、Brotli/gzip + ETag + 不可变缓存 | 源码 `src/`、`npm run check`、`dist/` 构建产物 |
| 实用性 10% | 真实文档导入/删除并持久化重建索引、真实多智能体工作流执行、任务看板、服务端运行账本与实测 ROI 校准、ROI 报告导出、未配置 Key 可降级演示 | 知识库、工作流运行、任务中心、运行记录、价值论证 |
| 用户体验 10% | 流式输出与真实取消、计划/工具/交接/来源分层展示、可展开的逐句证据核验、检索置信度与拒答提示、运行回放播放器、全局命令中心、三主题、移动端适配、跳过导航与键盘焦点态 | 智能对话、RAG 实验室、运行记录、命令中心、主题切换、390px 移动端 |
| 社会价值与商业潜力 10% | 高对比度主题、隐私本地化、PII 脱敏、可验证的审计哈希链与红队回归、用户数据可导出/可删除、教育/中小企业普惠场景、三层商业模式、透明 ROI 测算与报告导出 | 价值论证、安全护栏、知识库 |

## 核心功能

- **React 工程化前端**：12 个视图均使用 React + TypeScript 实现，能力页与业务页通过 `React.lazy` 路由级拆包，导航悬停/聚焦时按需预取；状态由 Zustand 管理并持久化会话、任务、运行记录、主题与工作流；路由级 ErrorBoundary 支持当前页重试。
- **智能对话**：流式输出渲染、多轮上下文、停止生成、重新生成、会话切换、Markdown 导出、Web Speech 语音输入、TTS 朗读、会话/来源/工具轨迹展示；回答下方展示**论断级证据核验**结果，可展开逐句查看论断支撑度、命中的来源与待核实论断，并随 Markdown 报告导出。
- **多智能体协作**：开启「协作编排」后由 Planner → Researcher → Reviewer → Writer 四角色协作，角色交接、审查分、缺口、来源与最终正文实时可见，最终交付物同样执行论断级核验。
- **自然语言生成工作流**：在「工作流」输入目标，调用 `/api/workflow/plan` 生成 4–6 个可执行节点，模型输出经过 Schema 校验与最多 2 次自动修复重试；点击运行后调用 `/api/agent/team/stream`，节点由真实 SSE 事件驱动，支持停止执行。
- **混合 RAG 实验室**：20 篇内置文档、35 个索引块；复合问题自动拆分并并行召回，以 RRF 融合结果；支持 BM25 / TF-IDF / Hybrid / MMR / 可选 Embedding 现场消融对比；38 道标注题实时评测 Hit@5、Hit@3、MRR@5、Recall@5、nDCG@5、拒答准确率与文档多样性，并输出高/中/低置信度与拒答建议。
- **知识库与数据权利**：支持上传或粘贴 Markdown / TXT / CSV / JSON 文本，调用 `/api/knowledge/ingest` 实时重建索引并持久化到 `data/user-knowledge.json`；用户文档可单项删除（同步重建 RAG 索引与 MCP 知识快照），并可通过 `/api/privacy/export` 导出个人数据、任务、审批、运行与审计记录（不含 API Key）。
- **MCP 集成**：JSON-RPC 2.0 端点实现 `initialize / tools/list / tools/call / resources/list / resources/read / prompts/list / prompts/get`，7 个策略化工具可现场调用；所有工具调用共享同一服务端 Schema 校验与审批策略层。
- **安全护栏**：提示词注入检测、PII 脱敏、输出密钥/提示词泄露扫描、工具白名单、Schema 参数校验、风险分级与人工审批矩阵、最多 4 轮工具循环、安全拦截与审计轨迹；新增**审计哈希链**（每条审计记录记录前序哈希与自身 SHA-256，可现场重算校验完整性）与**红队自动化回归**（23 条用例覆盖注入、PII、输出泄漏与正常请求四类，实时统计通过率与分类明细）。
- **多模态创作台**：Canvas 真实像素特征提取、视觉模型或本地像素分析三路径标注、可选**端侧模型识别**（浏览器内按需加载 Transformers.js 推理，图片不上传）、视频抽帧逐帧分析、语音合成。
- **任务中心 / 运行记录**：任务四阶段看板、人工审核推进；对话与工作流每次执行自动写入服务端运行账本（耗时、模式、证据数、轨迹、审查结果、关键事件），页面合并本地历史，支持刷新、展开轨迹、**事件时间线回放**（播放/暂停、上一步/下一步、1x/2x/4x 速度、进度拖动与最终输出预览）与 JSON 导出。
- **价值论证**：可调 ROI 测算器、公开假设口径、商业模式、ROI Markdown 报告导出与可复核能力证据入口；新增**账本实测校准**面板，直接读取运行账本的真实执行次数、平均耗时、工具调用/证据引用与可回放记录数，并按人工处理基线折算累计节省工时。
- **三套主题与无障碍**：浅色 / 深色 / 高对比主题；跳过导航链接、语义化标签、可见焦点态与 `prefers-reduced-motion` 适配。
- **性能优化**：Vite 按视图拆包与导航预取、内容哈希资源长缓存、Brotli / gzip 压缩、ETag 条件请求（304）。

## 技术架构

~~~mermaid
flowchart LR
  U[Web 用户] --> UI[React 19 + TypeScript 工作台]
  UI -->|SSE / JSON| API[Node Agent Gateway]
  API --> LLM[OpenAI 兼容大模型]
  API --> RAG[BM25 + TF-IDF + Embedding RAG]
  API --> MCP[MCP JSON-RPC 2.0]
  API --> SAFE[安全护栏]
  API --> KB[(内置 + 用户知识库)]
  API --> VISION[视觉模型 / 本地像素分析]
  RAG --> KB
  MCP --> RAG
  VISION --> API
  API -->|event-stream| UI
~~~

| 层级 | 技术与职责 |
| --- | --- |
| Web 体验层 | React 19、TypeScript、Vite、Zustand、lucide-react；负责 12 个视图、状态持久化、SSE 消费与响应式交互 |
| Agent Gateway 层 | Node.js 内置模块；负责模型代理、工具调用循环、多智能体编排、流式转发、AbortSignal 取消与错误降级 |
| AI 能力层 | `lib/ai-core.mjs`：中文二元分词、分块、BM25 + TF-IDF + Embedding 检索、RRF 多查询融合、MMR 重排、置信度校准、安全护栏、MCP 注册表；`lib/tool-policy.mjs`：工具 Schema 与风险策略 |
| 数据层 | 20 篇内置企业知识演示文档 + `data/user-knowledge.json` 用户导入持久化；演示指标可替换为真实数据源 |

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
4. 后端 `node:test` 单元测试（14 项）
5. 前端 Vitest + Testing Library 单元测试（16 项）
6. Vite 生产构建（类型检查 + 分包）
7. Node 服务端、AI 内核、MCP 与工具策略语法检查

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
│  ├─ ai-core.mjs              # BM25/TF-IDF/Embedding、RRF、MMR、置信度、论断核验、红队回归、安全护栏、MCP 注册表
│  ├─ tool-policy.mjs          # 工具白名单、Schema 校验、风险分级与审批策略
│  └─ demo-reply.mjs           # 意图驱动演示回复引擎
├─ server.mjs                  # 静态托管、模型代理、工具循环、RAG、MCP、知识库、SSE
├─ tests/
│  ├─ core.test.mjs            # 后端 AI 内核、RAG v2、工具策略、论断核验与红队回归测试（14 项）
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

## 已完成的验证

- `npm run check` 全绿：ESLint、Prettier、前后端 TypeScript/checkJs、14 项后端测试、16 项前端测试、Vite 生产构建、服务端语法检查
- API 烟测全绿：复合查询分解、策略消融、38 题评测、工具策略拒绝、知识导入/导出/删除、SSE 运行账本写入与清理
- 可信治理新增验证：`/api/verify` 返回逐句论断支撑与待核实项（如 2/3 有据）；`/api/audit/verify` 校验审计哈希链通过；`/api/safety/redteam` 23/23 通过率 100%；`/api/roi/measured` 聚合账本运行次数、平均耗时与节省工时；演示模式下定价/竞品/周报/客户反馈等业务问答论断核验为 `strong`（100% 覆盖），问候与自我介绍不附核验
- 真实模型流式回归：DeepSeek 流式 Tool Calling 修复 `messages[].role` 后全链路跑通，SSE 事件依次包含 `meta / trace / plan / delta / grounding / sources / done`，运行账本与审计链同步写入
- `python tests/visual_check.py` 全绿：真实 Edge / Chromium 端到端，覆盖全部 12 视图、流式对话、协作编排、NL2Workflow、知识导入、MCP 协议、主题与移动端无横向溢出
- RAG 离线评测（本地 BM25 + TF-IDF + MMR）：38/38 命中，Hit@5 = 100%，MRR@5 = 1.00，nDCG@5 = 1.00，拒答准确率 100%；MMR 将 Top-5 独立文档率从 73.7% 提升到 77.1%
- 策略消融：同一问题可现场比较 BM25-only、TF-IDF-only、Hybrid、Hybrid + MMR 与可选 Embedding，返回 Top1、耗时、独立文档数与置信度
- Vite 生产构建：CSS gzip 约 24.3KB，入口 JS gzip 约 14.0KB，公共 vendor gzip 约 78.0KB，12 个视图按需拆包
- **演示视频**：`docs/NEXA_Agent_Workspace_演示视频.mp4`（1920×1080 / H.264 + AAC / 30fps / 6 分 41 秒 / 63MB），12 个分镜全部来自真实浏览器操作（演示模式 + 逐字流式节奏），含片头片尾、章节标签、普通话旁白（edge-tts）与按逐词时间戳对齐的内嵌字幕；已抽帧核验界面、字幕与音轨电平（平均 -22.6 dB）

## 仍需补强的边界

- 真实模型、Embedding、视觉模型能力依赖所配置的外部 API 可用性；本地演示模式保证稳定运行。
- 本地多模态默认基于 Canvas 像素统计的启发式分类，不等价于通用视觉理解；配置视觉模型后走真实模型推理，也可在浏览器内按需加载 Transformers.js 端侧模型（需网络访问 CDN，首次加载有模型下载耗时）。
- 多智能体为提示词编排与角色接力，不是多个独立训练的模型；RAG 离线评测为 38 题内部标注集（含 3 个应拒答负样本），不等同于第三方基准。
- ROI 与教育场景数据为公开假设的演示口径；价值页的账本实测校准仅统计服务端运行账本的真实运行记录，折算节省工时所使用的人工基线仍是可调假设，不代表已签约客户或审计后的真实业绩。
- 论断核验基于词面覆盖与引用加权，属于轻量可解释校验，不等价于事实核查模型；审计哈希链用于演示防篡改校验，尚未接入外部可信时间戳或不可变存储。
- 项目仍为单用户本地工作台，尚未实现真实登录鉴权、多租户、计费与外部数据库；当前数据权利闭环覆盖本地用户文档与运行记录的导出/删除，后续可接入企业 SSO、知识库数据源与审计中心。

## 答辩建议演示链路

1. **智能对话**：发送复合任务，观察真实 SSE 事件（plan / trace / sources / grounding / delta / done）、逐句证据核验与安全审查；完成后到「运行记录」确认服务端账本新增记录。
2. **协作编排**：打开「协作编排」开关，展示四角色 handoff、Researcher 补检索与 Reviewer 审查闭环，以及最终交付物的论断核验。
3. **RAG 实验室**：执行复合问题，查看查询分解、RRF 融合、MMR 重排与置信度校准；再对比同一问题的 BM25 / TF-IDF / Hybrid / MMR 策略，并用 38 题评测验证指标。
4. **知识库与隐私**：导入一段真实文本，观察索引实时增长；导出个人数据，再删除该用户文档，确认索引与 MCP 快照同步更新。
5. **工作流**：输入自然语言目标 → AI 生成节点（Schema 校验与修复）→ 运行工作流 → 节点由真实事件驱动完成。
6. **工具策略与 MCP**：在「工具连接」查看 7 个工具的 Schema 与审批矩阵；MCP 控制台发送非法参数或写操作 `tools/call`，验证拒绝/审批策略。
7. **安全护栏**：演示注入拦截、PII 脱敏与输出密钥扫描；在治理卡片现场重算审计哈希链、重跑 23 条红队回归用例。
8. **运行回放**：在「运行记录」展开任意运行，用播放器按事件时间线回放执行过程并查看最终输出预览。
9. **价值论证**：展示账本实测校准面板，调整人工基线并导出 Markdown 报告，说明公开假设、数据权利闭环与商业模式。
10. **多模态创作台**：上传图片体验本地像素分析，并演示可选的浏览器内端侧模型识别。
