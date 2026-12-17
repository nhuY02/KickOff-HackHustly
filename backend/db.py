from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import JSON, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

ROOT = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")
    database_url: str
    frontend_origin: str
    app_port: int


settings = Settings()
engine = create_engine(settings.database_url, pool_pre_ping=True)


class Base(DeclarativeBase):
    pass


class Competition(Base):
    __tablename__ = "competitions"

    id: Mapped[str] = mapped_column(primary_key=True)
    title: Mapped[str]
    tags: Mapped[list[str]] = mapped_column(JSON)
    required_skills: Mapped[list[str]] = mapped_column(JSON)
    eligible_years: Mapped[list[int]] = mapped_column(JSON)
    deadline: Mapped[str]
    prize: Mapped[str]
    is_mock: Mapped[bool]


class DemoProfile(Base):
    __tablename__ = "demo_profiles"

    id: Mapped[str] = mapped_column(primary_key=True)
    name: Mapped[str]
    year: Mapped[int]
    interests: Mapped[list[str]] = mapped_column(JSON)
    goal: Mapped[str]
    consent: Mapped[bool]
    is_mock: Mapped[bool]
    skills: Mapped[list[dict]] = mapped_column(JSON)

