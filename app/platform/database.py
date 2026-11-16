from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import JSON, Column, DateTime, ForeignKey, Integer, String, UniqueConstraint, create_engine, select, update
from sqlalchemy.engine import make_url
from sqlalchemy.orm import declarative_base, sessionmaker

Base = declarative_base()


def now():
    return datetime.now(timezone.utc)


class Task(Base):
    __tablename__ = 'tasks'
    id = Column(Integer, primary_key=True)
    title = Column(String, nullable=False)
    status = Column(String, nullable=False, index=True)


class Run(Base):
    __tablename__ = 'agent_runs'
    id = Column(String, primary_key=True)
    kind = Column(String, nullable=False)
    mode = Column(String, nullable=False)
    status = Column(String, nullable=False)
    current_step = Column(String)
    request = Column(JSON, nullable=False)
    result = Column(JSON)
    error = Column(String)
    created_at = Column(DateTime(timezone=True), default=now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=now, onupdate=now, nullable=False)


class Artifact(Base):
    __tablename__ = 'agent_artifacts'
    __table_args__ = (UniqueConstraint('run_id', 'agent_id'),)
    id = Column(Integer, primary_key=True)
    run_id = Column(String, ForeignKey('agent_runs.id'), nullable=False, index=True)
    agent_id = Column(String, nullable=False)
    content = Column(JSON, nullable=False)
    created_at = Column(DateTime(timezone=True), default=now, nullable=False)


def database_urls(value):
    url = make_url(value)
    if url.get_backend_name() not in ('postgres', 'postgresql'):
        raise ValueError('DATABASE_URL must use PostgreSQL')
    sql = url.set(drivername='postgresql+psycopg').render_as_string(hide_password=False)
    native = url.set(drivername='postgresql').render_as_string(hide_password=False)
    return sql, native


class Repository:
    def __init__(self, engine):
        self.engine = engine
        self.sessions = sessionmaker(engine, expire_on_commit=False)

    def setup(self):
        Base.metadata.create_all(self.engine)
        with self.sessions.begin() as session:
            # Single-process MVP startup; never replace existing tasks.
            for i, status in enumerate(['todo', 'in_progress', 'in_progress', 'done', 'todo', 'review', 'done'], 1):
                if session.get(Task, i) is None:
                    session.add(Task(id=i, title=f'MVP sample task {i}', status=status))
            session.execute(update(Run).where(Run.status.in_(['queued', 'running'])).values(
                status='interrupted', error='Backend restarted; start a new run.', updated_at=now()))

    def tasks(self, status=None):
        query = select(Task).order_by(Task.id).limit(100)
        if status is not None:
            query = query.where(Task.status == status)
        with self.sessions() as session:
            return [{'id': row.id, 'title': row.title, 'status': row.status} for row in session.scalars(query)]

    def create_run(self, kind, mode, prompt):
        run_id = str(uuid4())
        with self.sessions.begin() as session:
            session.add(Run(id=run_id, kind=kind, mode=mode, status='queued', request={'prompt': prompt}))
        return run_id

    def update_run(self, run_id, **values):
        with self.sessions.begin() as session:
            session.execute(update(Run).where(Run.id == run_id).values(**values, updated_at=now()))

    def artifact(self, run_id, agent_id, content):
        with self.sessions.begin() as session:
            session.add(Artifact(run_id=run_id, agent_id=agent_id, content=content))

    def artifacts(self, run_id):
        with self.sessions() as session:
            rows = session.scalars(select(Artifact).where(Artifact.run_id == run_id).order_by(Artifact.id))
            return [{'agent_id': row.agent_id, 'content': row.content, 'created_at': row.created_at.isoformat()} for row in rows]

    @staticmethod
    def serialize(row):
        return {'run_id': row.id, 'kind': row.kind, 'mode': row.mode, 'status': row.status,
                'current_step': row.current_step, 'request': row.request, 'result': row.result,
                'error': row.error, 'created_at': row.created_at.isoformat(), 'updated_at': row.updated_at.isoformat()}

    def get_run(self, run_id):
        with self.sessions() as session:
            row = session.get(Run, run_id)
            return self.serialize(row) if row else None

    def history(self, limit=30):
        with self.sessions() as session:
            return [self.serialize(row) for row in session.scalars(select(Run).order_by(Run.created_at.desc()).limit(limit))]


def create_repository(url):
    return Repository(create_engine(url, pool_pre_ping=True, connect_args={'connect_timeout': 5}))
