import logging
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
from threading import BoundedSemaphore

from langgraph.checkpoint.postgres import PostgresSaver

from app.platform.database import create_repository, database_urls
from app.platform.knowledge import Knowledge
from app.platform.provider import Provider
from app.platform.tools import query_tools, tool_registry
from app.platform.workflow import build_workflow

logger = logging.getLogger(__name__)


class CapacityError(Exception):
    pass


class Runtime:
    def __init__(self, settings):
        self.stack = ExitStack()
        self.repository = None
        try:
            sql_url, native_url = database_urls(settings.database_url)
            self.provider = Provider(settings)
            self.repository = create_repository(sql_url)
            self.repository.setup()
            self.checkpointer = self.stack.enter_context(PostgresSaver.from_conn_string(native_url))
            self.checkpointer.setup()
            self.knowledge = Knowledge(self.repository.engine, self.provider, settings)
            if settings.platform_auto_ingest:
                count = self.knowledge.ingest()
                logger.info('Knowledge indexed: %s chunks; mode=%s', count, self.provider.mode)
            self.tools = tool_registry(self.repository, self.knowledge)
            self.graph = build_workflow(self.provider, self.repository, self.checkpointer)
            workers = max(1, settings.platform_workers)
            self.capacity = BoundedSemaphore(workers + max(0, settings.platform_queue_size))
            self.executor = ThreadPoolExecutor(max_workers=workers, thread_name_prefix='pdlc')
            logger.info('PDLC runtime ready; mode=%s', self.provider.mode)
        except Exception:
            self.stack.close()
            if self.repository:
                self.repository.engine.dispose()
            raise

    def submit(self, kind, prompt):
        if not self.capacity.acquire(blocking=False):
            raise CapacityError()
        try:
            run_id = self.repository.create_run(kind, self.provider.mode, prompt)
            self.executor.submit(self.execute, run_id, kind, prompt)
            return {'run_id': run_id, 'status': 'queued', 'mode': self.provider.mode}
        except Exception:
            self.capacity.release()
            raise

    def execute(self, run_id, kind, prompt):
        try:
            self.repository.update_run(run_id, status='running')
            if kind == 'workflow':
                state = self.graph.invoke({'run_id': run_id, 'prompt': prompt, 'artifacts': {}, 'current_step': ''},
                                          config={'configurable': {'thread_id': run_id}, 'recursion_limit': 15})
                result = {'artifacts': state['artifacts'], 'approval_required': True}
            elif kind == 'tools':
                self.repository.update_run(run_id, current_step='tool-agent')
                result = query_tools(self.provider, self.tools, prompt)
                self.repository.artifact(run_id, 'tool-agent', result)
            elif kind == 'knowledge':
                self.repository.update_run(run_id, current_step='knowledge-agent')
                result = self.knowledge.ask(prompt)
                self.repository.artifact(run_id, 'knowledge-agent', result)
            else:
                raise ValueError('Unsupported scenario')
            self.repository.update_run(run_id, status='completed', result=result)
        except Exception as error:
            # Do not expose provider responses, URLs, keys or input in logs/API errors.
            logger.error('Run %s failed (%s); mode=%s', run_id, type(error).__name__, self.provider.mode)
            self.repository.update_run(run_id, status='failed', error='Agent execution failed. Check provider configuration, model capabilities and database availability.')
        finally:
            self.capacity.release()

    def close(self):
        self.executor.shutdown(wait=True)
        self.stack.close()
        self.repository.engine.dispose()
