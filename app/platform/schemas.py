from typing import Literal

from pydantic import BaseModel, Field, field_validator


class PromptRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=12000)

    @field_validator('prompt')
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError('prompt must not be blank')
        return value.strip()


class SourceFile(BaseModel):
    path: str = Field(min_length=1)
    language: str = Field(min_length=1)
    content: str = Field(min_length=1)


class AgentArtifact(BaseModel):
    summary: str = Field(min_length=1)
    details: list[str] = Field(min_length=1)
    files: list[SourceFile] = Field(default_factory=list)
    approval_required: Literal[True] = True


AGENTS = [
    {'id': 'requirements', 'name': 'Requirement Analyst'},
    {'id': 'architecture', 'name': 'Solution Architect'},
    {'id': 'development', 'name': 'Implementation Agent'},
    {'id': 'testing', 'name': 'QA Agent'},
    {'id': 'code-review', 'name': 'Code Review Agent'},
]
