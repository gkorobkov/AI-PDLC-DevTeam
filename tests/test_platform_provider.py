import json

import httpx
from langchain_openai import ChatOpenAI

from app.config import Settings
from app.platform.provider import Provider
from app.platform.tools import query_tools


def test_real_openai_compatible_json_contract_without_external_calls(monkeypatch):
    payloads = []

    def respond(request):
        payloads.append(json.loads(request.content))
        content = {'summary': 'Implementation draft', 'details': ['Review before use'],
                   'files': [{'path': 'main.py', 'language': 'python', 'content': 'app = FastAPI()'}]}
        return httpx.Response(200, json={'id': 'test', 'object': 'chat.completion', 'model': 'test',
                                       'choices': [{'index': 0, 'finish_reason': 'stop',
                                                    'message': {'role': 'assistant', 'content': json.dumps(content)}}]})

    with httpx.Client(transport=httpx.MockTransport(respond)) as http:
        monkeypatch.setattr('app.platform.provider.ChatOpenAI', lambda **options: ChatOpenAI(**options, http_client=http))
        provider = Provider(Settings(_env_file=None, platform_mode='real', llm_api_key='test-key',
                                     llm_api_base_url='https://example.invalid/v1', llm_model='test'))
        result = provider.artifact('development', 'Return JSON source files', {'prompt': 'Hello', 'artifacts': {}})
    assert provider.mode == 'real'
    assert result['files'][0]['content'] == 'app = FastAPI()'
    assert result['approval_required'] is True
    assert payloads[0]['response_format'] == {'type': 'json_object'}
    assert payloads[0]['messages'][0]['role'] == 'system'


def test_real_tool_call_round_trip_uses_model_selected_arguments(monkeypatch):
    from langchain_core.tools import tool

    @tool
    def get_tasks(status: str | None = None) -> str:
        """Read tasks by status."""
        assert status == 'in_progress'
        return '[{"id":42,"status":"in_progress"}]'

    def respond(request):
        payload = json.loads(request.content)
        if payload['messages'][-1]['role'] == 'tool':
            assert '42' in payload['messages'][-1]['content']
            message = {'role': 'assistant', 'content': 'Task 42 is in_progress.'}
            finish = 'stop'
        else:
            assert payload['tools'][0]['function']['name'] == 'get_tasks'
            message = {'role': 'assistant', 'content': None, 'tool_calls': [
                {'id': 'call42', 'type': 'function', 'function': {'name': 'get_tasks', 'arguments': '{"status":"in_progress"}'}}]}
            finish = 'tool_calls'
        return httpx.Response(200, json={'id': 'test', 'object': 'chat.completion', 'model': 'test',
                                       'choices': [{'index': 0, 'finish_reason': finish, 'message': message}]})

    with httpx.Client(transport=httpx.MockTransport(respond)) as http:
        monkeypatch.setattr('app.platform.provider.ChatOpenAI', lambda **options: ChatOpenAI(**options, http_client=http))
        provider = Provider(Settings(_env_file=None, platform_mode='real', llm_api_key='test-key',
                                     llm_api_base_url='https://example.invalid/v1', llm_model='test'))
        result = query_tools(provider, {'get_tasks': get_tasks}, 'Tasks in progress?')
    assert result['answer'] == 'Task 42 is in_progress.'
    assert result['tool_calls'][0]['result'][0]['id'] == 42
