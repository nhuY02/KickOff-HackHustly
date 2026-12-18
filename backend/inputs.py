from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, StringConstraints, field_validator

Code = Annotated[str, StringConstraints(min_length=1, max_length=80, pattern=r"^[^\x00]*$")]
Text = Annotated[str, StringConstraints(max_length=2000, pattern=r"^[^\x00]*$")]


def validation_message(issue):
    # Do not echo the supplied input, internal constraint names or extra keys.
    fields = {
        "profile_id": "Chọn một trong ba hồ sơ mẫu.",
        "consent": "Cần xác nhận lựa chọn đồng ý hoặc từ chối.",
        "interests": "Chọn tối đa 40 sở thích, mỗi mã từ 1 đến 80 ký tự.",
        "goal": "Chọn một mục tiêu trong danh sách.",
        "answer": "Chọn một trong bốn câu trả lời.",
        "username": "Nhập tên tài khoản GitHub hợp lệ.",
        "file": "Cần đính kèm một tệp CV.",
        "claims": "Gửi từ 1 đến 12 nhận định, mỗi ý từ 1 đến 2.000 ký tự.",
        "approved": "Cần xác nhận trạng thái duyệt.",
        "competition_id": "Cần chọn cuộc thi hợp lệ.",
        "skill_code": "Cần chọn kỹ năng hợp lệ.",
        "type": "Loại tương tác không hợp lệ.",
    }
    key = next((k for k in issue["loc"] if k in fields), None)
    if issue["type"] == "string_too_long":
        return f'Nội dung vượt quá {issue["ctx"]["max_length"]} ký tự.'
    if issue["type"] == "json_invalid":
        return "Nội dung JSON không hợp lệ."
    return fields.get(key, "Dữ liệu không hợp lệ. Kiểm tra các trường đã nhập.")


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)


class Login(Input):
    profile_id: Literal["minh", "lan", "newbie", "it", "marketing"]


class ConsentUpdate(Input):
    read_cv: bool
    read_github: bool


class AgentRunRequest(Input):
    message: Text = Field(min_length=1)


class CreateTeam(Input):
    contest_id: Code


class InviteMember(Input):
    user_id: Code


class TeamConsent(Input):
    cv_consent: bool


class TeamMessage(Input):
    text: Text = Field(min_length=1)


class TeamSubmission(Input):
    submission_link: HttpUrl

    @field_validator("submission_link")
    @classmethod
    def no_credentials(cls, link):
        if link.username or link.password:
            raise ValueError("Liên kết không được chứa thông tin đăng nhập.")
        return link


class AgentApprovalDecision(Input):
    decision: Literal["approve", "reject"]
    edited: dict | list | str | None = None


class TeamMatchRequest(Input):
    competition_id: Code


class Preferences(Input):
    interests: list[Code] = Field(max_length=40)
    goal: Literal["experience", "prize", "certificate", "career"]
    consent: bool

    @field_validator("interests")
    @classmethod
    def unique_interests(cls, values):
        return list(dict.fromkeys(value.casefold() for value in values))


class Answer(Input):
    skill_code: Code
    answer: Literal["done", "learning", "no", "skip"]


class Event(Input):
    competition_id: Code
    type: Literal["register", "save", "view", "dismiss"]


class Github(Input):
    username: Code


class Draft(Input):
    competition_id: Code
    role: Text = ""
    result: Text = ""
    experience: Text = ""
    repo_url: Text = ""


class Claim(Input):
    id: Code
    text: Text = Field(min_length=1)


class Update(Input):
    claims: list[Claim] = Field(min_length=1, max_length=12)
    approved: bool


class TeamTopic(Input):
    title: str = Field(min_length=2, max_length=240)
    summary: str = Field(default="", max_length=2000)


class NotificationPrefs(Input):
    frequency: Literal["weekly_1", "weekly_2", "off"] = "weekly_2"
    enabled: bool = True


class RegisterInput(Input):
    name: str = Field(min_length=2, max_length=80)
    email: str = Field(min_length=5, max_length=160)
    password: str = Field(min_length=1, max_length=128)


class LoginInput(Input):
    email: str = Field(min_length=5, max_length=160)
    password: str = Field(min_length=1, max_length=128)


class VerifyEmailInput(Input):
    email: str = Field(min_length=5, max_length=160)
    code: str = Field(min_length=6, max_length=6)


class EmailOnlyInput(Input):
    email: str = Field(min_length=5, max_length=160)


class ResetPasswordInput(Input):
    email: str = Field(min_length=5, max_length=160)
    code: str = Field(min_length=6, max_length=6)
    new_password: str = Field(min_length=1, max_length=128)


class ProfileUpdateInput(Input):
    name: str = Field(min_length=2, max_length=80)
    bio: str = Field(default="", max_length=400)
    tribe: str = Field(default="Thành viên Hustly", max_length=60)
    school: str = Field(default="", max_length=120)
    province: str = Field(default="", max_length=80)
    dob: str = Field(default="", max_length=20)
    gender: str = Field(default="", max_length=30)
    domains: list[str] = Field(default_factory=list, max_length=10)
    skillset: list[str] = Field(default_factory=list, max_length=5)


class QueueRespondInput(Input):
    accept: bool


class TeamSummarizeInput(Input):
    feedback: str = Field(default="", max_length=600)


class ElectLeaderInput(Input):
    candidate_id: Code
