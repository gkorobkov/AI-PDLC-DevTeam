# AI PDLC Platform: backend MVP

## Назначение и компоненты

Платформа превращает бизнес-идею в инженерные артефакты. Существующий React/Vite
UI и FastAPI `app/main.py` сохраняются. `app/platform/` содержит новый runtime;
старый `/analyze-requirement` остаётся совместимым. Сгенерированный код хранится
как текст: приложение не записывает его в исходники и не исполняет.

```mermaid
flowchart LR
  UI[React: PlatformWorkspace] --> API[FastAPI /api]
  API --> Executor[Ограниченный ThreadPoolExecutor]
  Executor --> Graph[LangGraph StateGraph]
  Graph --> Agents[Analyst → Architect → Coding → QA → Reviewer]
  Agents --> LC[LangChain ChatOpenAI / Mock]
  LC --> LLM[OpenAI-compatible API]
  API --> Tools[LangChain Tool Registry]
  Tools --> Tasks[get_tasks: параметризованный SQL]
  Tools --> RAG[search_knowledge: PGVector]
  RAG --> Embeddings[OpenAIEmbeddings / Mock embeddings]
  Graph --> Checkpoints[PostgresSaver]
  Executor --> Artifacts[История и JSON артефакты]
  Tasks --> PG[(Единый PostgreSQL + vector)]
  RAG --> PG
  Checkpoints --> PG
  Artifacts --> PG
```

## Модель агентов и Shared State

Пять узлов с отдельными системными prompts: Requirement Analyst, Solution
Architect, Implementation, QA, Code Review. Shared State содержит run_id,
исходный запрос, словарь структурированных результатов и current_step.
Каждый узел получает запрос и предыдущие артефакты; JSON проверяется Pydantic.
Coding возвращает непустой список файлов с путём, языком и исходным текстом.
QA и Reviewer получают исходный код, но не исполняют его.

## Данные и исполнение

`tasks`: id, title, status. Идемпотентный seed создаёт 7 синтетических задач.
`agent_runs`: UUID, kind, mode, status, current_step, request, result, error,
created_at, updated_at. `agent_artifacts`: run_id, agent_id, JSON content,
created_at, уникальная пара run_id/agent_id. Внешний ключ связывает артефакты с
запусками. Все записи создаются транзакционно через SQLAlchemy.

PostgresSaver управляет собственными checkpoint-таблицами; thread_id = run_id.
LangChain PGVector управляет collection/embedding-таблицами и extension vector.
Собственных копий этих таблиц нет. Инициализация выполняется при startup.
Индексируются только Markdown из локального `knowledge/`, с устойчивыми ID
chunks и отдельной коллекцией для комбинации embedding mode/model/dimension.

POST возвращает 202 и run_id. GET /api/runs и GET /api/runs/{id} используются
для истории и polling. Число выполняемых и ожидающих задач ограничено; при
переполнении возвращается 429. В executor нет распределённой очереди.
После аварийного перезапуска queued/running помечаются interrupted при startup.
Автоматического продолжения нет; checkpoints доступны для будущего resume API.
MVP запускается одним процессом uvicorn, без нескольких workers.

## LLM, Tools и RAG

Real: ChatOpenAI использует base URL, модель, key, timeout и ограничение tokens.
Ответ workflow — JSON object с проверкой схемы. Нет тихого fallback на Mock.
Mock: детерминированные JSON и исходный код, fake embeddings и LangChain
chat model с tool calls. mode сохраняется в истории и виден в интерфейсе.

Tool Agent получает registry из get_tasks и search_knowledge; модель сама
решает, вызывать ли инструмент. Обрабатываются только зарегистрированные calls,
количество итераций ограничено. get_tasks использует фиксированный SELECT и
параметр status; произвольный SQL от LLM не принимается. Результаты tool calls
сохраняются рядом с финальным ответом для проверки реальных ID и статусов.

RAG читает UTF-8 Markdown, RecursiveCharacterTextSplitter создаёт chunks,
OpenAIEmbeddings создаёт векторы, PGVector выполняет similarity search.
Knowledge Agent получает найденные chunks как недоверенный контекст и обязан
отвечать по ним; API возвращает источники из реально найденных документов.
При отсутствии контекста ответ сообщает об этом без обращения к модели.

## Ограничения и безопасность

Нет исполнения кода, shell tools, произвольных SQL, автоматического release или
изменения репозитория. Все результаты — черновики, требующие проверки человеком.
Документы и пользовательский ввод не меняют системную политику. Запросы и tool
циклы ограничены по длине и количеству. API не возвращает ключи или raw ошибки
провайдера; подробности ошибок не логируются вместе с credentials.
Без полноценной авторизации MVP предназначен для локального доверенного доступа.
Compose публикует сервисы только на loopback. Секреты передаются через environment.

## MVP и развитие

MVP: пять агентов, persistent runs/artifacts/checkpoints, read-only tools, RAG,
polling, история, просмотр кода, Docker Compose и проверки с Mock provider.
Дальше: авторизация и владельцы runs, durable queue/resume, streaming,
миграции production схемы, оценка качества retrieval, расширенный human approval.
Текущая кнопка запуска подтверждает только генерацию черновиков; approval для
применения кода и production решений остаётся вне автономности runtime.

## Использованные интерфейсы библиотек

- [PostgresSaver](https://reference.langchain.com/python/langgraph.checkpoint.postgres/PostgresSaver)
- [LangChain PGVector](https://docs.langchain.com/oss/python/integrations/vectorstores/pgvector)
- [LangChain models and tool calling](https://docs.langchain.com/oss/python/langchain/models)
