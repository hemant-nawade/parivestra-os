from typing import Optional
from pydantic import BaseModel, ConfigDict, Field

class TaskItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    task: str = Field(min_length=1)
    metric: Optional[str] = None
    value: Optional[float] = None
    source: Optional[str] = None
    source_ref: Optional[str] = None
    blocker: Optional[str] = None
    target_metric: Optional[str] = None
    target_link: Optional[str] = None
    baseline: Optional[float] = None
    expected: Optional[float] = None
    actual: Optional[float] = None

class EodExtraction(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tasks: list[TaskItem]
    blockers: list[str] = []
    missing_fields: list[str] = []
    confidence: Optional[float] = Field(default=None, ge=0, le=1)  # model self-reported, unverified

SCHEMA = EodExtraction.model_json_schema()
