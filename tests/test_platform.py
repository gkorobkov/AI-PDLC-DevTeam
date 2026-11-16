import os
import time
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.config import Settings
from app.main import app
from app.platform.provider import Provider
from app.platform.runtime import Runtime
from app.platform.schemas import AGENTS


@pytest.fixture(scope='module')
def service():
    url = os.getenv('PDLC_TEST_DATABASE_URL')
    if not url:
        pytest.skip('Set PDLC_TEST_DATABASE_URL to a disposable PostgreSQL with pgvector')
    runtime = Runtime(Settings(_env_file=None, database_url=url, platform_mode='mock'))
    app.state.platform = runtime
    yield runtime
    runtime.close()
    app.state.platform = None


def wait_run(client, run_id):
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        response = client.get(f'/api/runs/{run_id}')
        assert response.status_code == 200
        row = response.json()
        if row['status'] in ('completed', 'failed'):
            return row
        time.sleep(0.05)
    pytest.fail('Run did not finish within 30 seconds')


def test_workflow_persists_code_and_postgres_checkpoints(service):
    client = TestClient(app)
    response = client.post('/api/runs', json={'prompt': 'Build a hello endpoint'})
    assert response.status_code == 202
    run_id = response.json()['run_id']
    row = wait_run(client, run_id)
    assert row['status'] == 'completed', row
    assert row['mode'] == 'mock'
    artifacts = client.get(f'/api/runs/{run_id}/artifacts').json()
    assert [item['agent_id'] for item in artifacts] == [agent['id'] for agent in AGENTS]
    source = artifacts[2]['content']['files'][0]['content']
    assert '@app.get' in source
    assert row['result']['approval_required'] is True
    checkpoint = service.checkpointer.get_tuple({'configurable': {'thread_id': run_id}})
    assert checkpoint.checkpoint['channel_values']['current_step'] == 'code-review'
    assert any(item['run_id'] == run_id for item in client.get('/api/runs').json())


def test_tool_model_selects_get_tasks_and_reads_parameterized_records(service):
    client = TestClient(app)
    response = client.post('/api/tools/query', json={'prompt': 'Какие задачи сейчас находятся в работе?'})
    row = wait_run(client, response.json()['run_id'])
    assert row['status'] == 'completed', row
    call = row['result']['tool_calls'][0]
    assert call['name'] == 'get_tasks'
    assert call['arguments'] == {'status': 'in_progress'}
    assert call['result'] == service.repository.tasks('in_progress')
    assert {item['id'] for item in call['result']} == {2, 3}
    assert service.repository.tasks("in_progress' OR 1=1 --") == []


def test_rag_indexes_markdown_and_returns_real_source_names(service):
    client = TestClient(app)
    response = client.post('/api/knowledge/ask', json={'prompt': 'What are the coding standards for FastAPI?'})
    row = wait_run(client, response.json()['run_id'])
    assert row['status'] == 'completed', row
    assert 'coding_standards.md' in row['result']['sources']
    assert row['result']['answer'].startswith('MOCK:')
    with service.repository.engine.connect() as conn:
        assert conn.execute(text('SELECT count(*) FROM langchain_pg_embedding')).scalar() >= 3


def test_failed_agent_is_not_reported_as_completed(service, monkeypatch):
    def fail(*args):
        raise ValueError('secret provider payload')
    monkeypatch.setattr(service.provider, 'artifact', fail)
    client = TestClient(app)
    response = client.post('/api/runs', json={'prompt': 'Trigger failure'})
    row = wait_run(client, response.json()['run_id'])
    assert row['status'] == 'failed'
    assert 'secret' not in row['error']
    assert row['result'] is None


def test_capacity_limit_rejects_without_creating_run(service):
    acquired = []
    while service.capacity.acquire(blocking=False):
        acquired.append(True)
    try:
        assert TestClient(app).post('/api/runs', json={'prompt': 'No capacity'}).status_code == 429
    finally:
        for _ in acquired:
            service.capacity.release()


def test_api_validation_and_missing_runs(service):
    client = TestClient(app)
    for prompt in ['', '   ', 'x' * 12001]:
        assert client.post('/api/runs', json={'prompt': prompt}).status_code == 422
    assert client.get('/api/runs/not-a-uuid').status_code == 422
    assert client.get(f'/api/runs/{uuid4()}').status_code == 404
    assert client.get(f'/api/runs/{uuid4()}/artifacts').status_code == 404
    assert client.get('/api/agents').json() == AGENTS


def test_real_provider_requires_credentials():
    with pytest.raises(ValueError, match='LLM_API_KEY'):
        Provider(Settings(_env_file=None, platform_mode='real', llm_api_key=''))


def test_reinitialization_keeps_history_and_marks_unfinished_runs(service):
    pending_id = service.repository.create_run('workflow', 'mock', 'Not yet executed')
    completed = next(row for row in service.repository.history(100) if row['status'] == 'completed')
    service.repository.setup()
    assert service.repository.get_run(pending_id)['status'] == 'interrupted'
    assert service.repository.get_run(completed['run_id'])['status'] == 'completed'
    assert service.repository.artifacts(completed['run_id'])


def test_reindex_replaces_collection_without_duplicate_chunks(service):
    first = service.knowledge.ingest()
    second = service.knowledge.ingest()
    assert first == second == 3
    with service.repository.engine.connect() as conn:
        count = conn.execute(text('SELECT count(*) FROM langchain_pg_embedding')).scalar()
    assert count == 3
