from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

Code = Annotated[str, StringConstraints(min_length=1, max_length=80)]
Text = Annotated[str, StringConstraints(max_length=2000)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, strict=True)


class Login(Input):
    profile_id: Literal["minh", "lan", "newbie"]


class Preferences(Input):
    interests: list[Code] = Field(max_length=40)
    goal: Literal["experience", "prize", "certificate", "career"]
    consent: bool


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
