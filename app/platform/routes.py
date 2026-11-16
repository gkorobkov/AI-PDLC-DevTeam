from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request

from app.platform.runtime import CapacityError
from app.platform.schemas import AGENTS, PromptRequest

router = APIRouter(prefix='/api')


def runtime(request: Request):
    service = getattr(request.app.state, 'platform', None)
    if service is None:
        raise HTTPException(503, 'Persistent runtime is not configured. Set DATABASE_URL and PLATFORM_MODE.')
    return service


@router.get('/agents')
def agents():
    return AGENTS


@router.get('/runs')
def history(limit: int = Query(30, ge=1, le=100), service=Depends(runtime)):
    return service.repository.history(limit)


def submit(kind, request, service):
    try:
        return service.submit(kind, request.prompt)
    except CapacityError:
        raise HTTPException(429, 'Executor is full. Try again later.', headers={'Retry-After': '5'})


@router.post('/runs', status_code=202)
def start_run(request: PromptRequest, service=Depends(runtime)):
    return submit('workflow', request, service)


@router.get('/runs/{run_id}')
def get_run(run_id: UUID, service=Depends(runtime)):
    row = service.repository.get_run(str(run_id))
    if row is None:
        raise HTTPException(404, 'Run not found')
    return row


@router.get('/runs/{run_id}/artifacts')
def artifacts(run_id: UUID, service=Depends(runtime)):
    get_run(run_id, service)
    return service.repository.artifacts(str(run_id))


@router.post('/tools/query', status_code=202)
def tools(request: PromptRequest, service=Depends(runtime)):
    return submit('tools', request, service)


@router.post('/knowledge/ask', status_code=202)
def knowledge(request: PromptRequest, service=Depends(runtime)):
    return submit('knowledge', request, service)
