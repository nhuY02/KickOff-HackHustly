from pathlib import Path

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import JSON, ForeignKey, UniqueConstraint, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

ROOT = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")
    database_url: str
    frontend_origin: str
    app_port: int
    app_env: str = "development"
    session_secret: str = ""
    max_questions: int = Field(3, ge=0, le=3)
    min_info_gain: float = Field(0.1, ge=0)
    answer_noise_epsilon: float = Field(0.1, ge=0, le=0.5)
    rate_limit_per_minute: int = Field(30, ge=1)
    max_claim_revisions: int = Field(2, ge=0, le=2)
    github_token: str = ""
    github_client_id: str = ""
    github_client_secret: str = ""
    github_redirect_uri: str = "http://localhost:8000/api/auth/github/callback"
    llm_api_key: str = ""
    llm_base_url: str = ""
    llm_model_writer: str = ""
    llm_model_checker: str = ""
    llm_timeout_seconds: int = Field(30, gt=0)
    max_agent_steps: int = Field(8, ge=1, le=32)
    approval_ttl_minutes: int = Field(30, ge=1, le=1440)
    model_armor_enabled: bool = False
    google_cloud_project: str = ""
    google_application_credentials: str = ""
    model_armor_location: str = ""
    model_armor_input_template: str = ""
    model_armor_output_template: str = ""
    team_feature_enabled: bool = True
    team_max_members: int = Field(3, ge=1)
    team_max_tasks: int = Field(30, ge=1)
    team_max_task_weight: int = Field(100, ge=1)
    team_max_runs: int = Field(100, ge=1)
    contrib_w_completion: float = Field(0.6, ge=0, le=1)
    contrib_w_share: float = Field(0.4, ge=0, le=1)
    contrib_min_tasks: int = Field(3, ge=1)
    smtp_host: str = ""
    smtp_port: int = Field(587, ge=1, le=65535)
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""

    @model_validator(mode="after")
    def validate_weights(self):
        if self.contrib_w_completion + self.contrib_w_share != 1:
            raise ValueError("Tổng trọng số đóng góp phải bằng 1.")
        return self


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


class HustlyProfile(Base):
    """Immutable, synthetic Hustly data. Edits always belong to a private session."""

    __tablename__ = "hustly_profiles"
    id: Mapped[str] = mapped_column(primary_key=True)
    data: Mapped[dict] = mapped_column(JSON)


class Workspace(Base):
    __tablename__ = "demo_sessions"

    digest: Mapped[str] = mapped_column(primary_key=True)
    expires: Mapped[float] = mapped_column(index=True)
    state: Mapped[dict] = mapped_column(JSON)


class Team(Base):
    """One transaction lock for the versioned backlog, proposals and run snapshots."""

    __tablename__ = "teams"
    id: Mapped[str] = mapped_column(primary_key=True)
    contest_id: Mapped[str] = mapped_column(ForeignKey("competitions.id"))
    name: Mapped[str]
    status: Mapped[str]
    submission_link: Mapped[str | None]
    state: Mapped[dict] = mapped_column(JSON)


class TeamMember(Base):
    __tablename__ = "team_members"
    __table_args__ = (UniqueConstraint("session_digest", "contest_id"),)
    team_id: Mapped[str] = mapped_column(ForeignKey("teams.id"), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("demo_profiles.id"), primary_key=True)
    contest_id: Mapped[str]
    session_digest: Mapped[str | None] = mapped_column(index=True)
    role: Mapped[str]
    cv_consent: Mapped[bool] = mapped_column(default=False)
    cv_skills: Mapped[dict | None] = mapped_column(JSON)


class Account(Base):
    """Registered user account with scrypt password hashing and email OTP verification."""

    __tablename__ = "accounts"

    id: Mapped[str] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(unique=True, index=True)
    name: Mapped[str]
    password_hash: Mapped[str]
    email_verified: Mapped[bool] = mapped_column(default=False)
    verify_code_hash: Mapped[str | None] = mapped_column(default=None)
    verify_expires: Mapped[float | None] = mapped_column(default=None)
    reset_code_hash: Mapped[str | None] = mapped_column(default=None)
    reset_expires: Mapped[float | None] = mapped_column(default=None)
    created_at: Mapped[float] = mapped_column(default=0.0)
    saved_state: Mapped[dict | None] = mapped_column(JSON, default=None)
