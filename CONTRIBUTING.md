# 开发与提交规范

本文档说明 NEXA Agent Workspace 的代码组织、质量检查和 Git 协作约定。

## 开发环境

- Node.js 20.19+ 或 22.12+，推荐 Node.js 24。
- 可选：Python 3.10+ 与 Playwright，用于浏览器端到端验收。
- 首次开发运行 `npm install`；服务端运行时只使用 Node.js 内置模块。

## 代码组织

| 位置                     | 职责                                                                         |
| ------------------------ | ---------------------------------------------------------------------------- |
| `server.mjs`             | 静态托管、模型代理、工具循环、RAG、MCP、证据包、知识库与 SSE                 |
| `lib/ai-core.mjs`        | 分词、分块、BM25/TF-IDF/本地向量混合检索、核验、冲突检测、流式护栏与安全护栏 |
| `lib/knowledge-base.mjs` | 内置知识文档与分层 RAG 评测集                                                |
| `lib/evidence.mjs`       | 规范化 JSON、证据包 SHA-256 封存与校验                                       |
| `lib/url-safety.mjs`     | 网页导入 URL 安全校验与 HTML 正文抽取                                        |
| `lib/demo-reply.mjs`     | 意图驱动的演示回复引擎                                                       |
| `src/App.tsx`            | 哈希路由、视图懒加载、健康检查                                               |
| `src/components/`        | AppShell、命令中心、模型配置、Markdown、指标卡等组件                         |
| `src/views/`             | 12 个业务视图                                                                |
| `src/store/`             | Zustand 持久化状态与 Toast                                                   |
| `src/lib/`               | SSE、工作流映射、证据支撑度、ROI、Canvas 像素工具                            |
| `src/services/api.ts`    | 类型化 API 服务层                                                            |
| `tests/core.test.mjs`    | 后端 AI 内核单元测试                                                         |
| `tests/visual_check.py`  | Playwright 浏览器端到端验收                                                  |

## 编码约定

- 使用 UTF-8、LF 换行、两空格缩进；Python 使用四空格缩进。
- 前端使用 React 函数组件 + TypeScript 严格模式；业务状态放入 Zustand，不滥用组件本地状态。
- 使用 `unknown` 替代无依据的 `any`，动态内容通过 React 自动转义，不注入模型返回的 HTML。
- 组件、纯函数和 API 类型放在清晰模块中；新增工具必须进入白名单并做输入校验与失败处理。
- 注释只解释设计原因、边界与复杂逻辑，不复述代码表面行为。

## 质量检查

提交前运行：

```bash
npm run check
```

该命令依次执行 ESLint、Prettier、TypeScript 严格检查、21 项后端测试、18 项前端测试、Vite 生产构建与服务端语法检查。

涉及界面交互时，再运行：

```bash
python -m pip install -r requirements-dev.txt
python -m playwright install chromium
python tests/visual_check.py
```

## Git 约定

- 提交信息使用 `feat:`、`fix:`、`docs:`、`test:`、`chore:` 前缀。
- 一个提交只处理一个清晰主题，避免把格式化、功能与生成产物混在一起。
- 不提交 `.env`、API Key、Cookie、访问令牌、`data/user-knowledge.json` 与临时编辑文件。
- 提交前使用 `git diff --check` 和 `git status` 检查意外内容。
- 功能分支建议使用 `feat/<topic>`、`fix/<topic>` 或 `docs/<topic>`。

## 发布检查

发布前确认仓库可见性符合预期，并检查 README、Git 历史、`.env.example`、依赖清单与 `dist/` 构建产物。
