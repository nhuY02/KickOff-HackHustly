import re
from io import BytesIO
from pathlib import Path
from uuid import uuid4

import httpx
from fastapi import HTTPException
from pypdf import PdfReader

from backend.db import settings
from backend.scoring import LABELS, LEVEL, SOURCE

PATTERNS = {
    "python": r"python|django|fastapi|flask",
    "api": r"api|restful|fastapi|graphql",
    "sql": r"sql|postgres(?:ql)?|mysql|sqlite",
    "pitch": r"pitch(?:ing)?|thuyết trình|public speaking",
    "design": r"figma|thiết kế|ui/ux|graphic design",
    "research": r"nghiên cứu thị trường|market research|khảo sát",
    "content": r"content|viết bài|viết nội dung|copywriting",
    "team": r"teamwork|làm việc nhóm|phối hợp",
    "ml": r"học máy|machine learning|pytorch|tensorflow|scikit-learn",
    "budget": r"ngân sách|budget(?:ing)?",
}
USERNAME = r"[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?"
REPO = rf"{USERNAME}/[a-zA-Z0-9_.-]{{1,100}}"


def uid():
    return uuid4().hex


def initial_skills(profile):
    skills = {code: dict(code=code, label=label, status="unknown", source=None,
                         level=None, evidence=[]) for code, label in LABELS.items()}
    skills.update({s["code"]: s for s in profile.skills})
    return skills


def set_skill(state, code, quote, source, level, status="yes", force=False):
    current = state["skills"][code]
    if not force and current["status"] == "yes":
        if SOURCE[current["source"]] * LEVEL[current["level"]] >= SOURCE[source] * LEVEL[level]:
            return
    current.update(status=status, source=source, level=level,
                   evidence=[dict(id=uid(), quote=quote)])


def extract(state, text, source):
    for line in text.splitlines():
        line = line.strip()
        if not line or len(line) > 500 or re.search(r"\b(chưa|không|never|no|not)\b", line, re.I):
            continue
        for code in LABELS:
            if code in PATTERNS and re.search(rf"(?<!\w)(?:{PATTERNS[code]})(?!\w)", line, re.I):
                level = "used_in_project" if source == "github" else "mentioned"
                set_skill(state, code, line, source, level)


def analyze_github(state, repos):
    """Use the same author-filtered commit projection for private and team reads."""
    for commits in repos.values():
        for commit in commits:
            extract(state, commit["quote"], "github")


def read_cv(file):
    raw = file.file.read(2_000_001)
    if len(raw) > 2_000_000:
        raise HTTPException(413, "CV tối đa 2 MB.")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in {".pdf", ".txt", ".md"}:
        raise HTTPException(415, "Hỗ trợ PDF văn bản, TXT hoặc Markdown.")
    try:
        if ext == ".pdf":
            if not raw.startswith(b"%PDF-"):
                raise ValueError()
            pdf = PdfReader(BytesIO(raw))
            if pdf.is_encrypted or len(pdf.pages) > 12:
                raise ValueError()
            text = "\n".join(page.extract_text() for page in pdf.pages)
        else:
            text = raw.decode("utf-8-sig")
        if not text.strip() or "\x00" in text or len(text) > 100_000:
            raise ValueError()
        return text
    except Exception:
        raise HTTPException(422, "CV không đọc được hoặc vượt 12 trang / 100.000 ký tự.") from None


def public_commits(username):
    username = username.removeprefix("@")
    if not re.fullmatch(USERNAME, username):
        raise HTTPException(422, "Tên GitHub không hợp lệ.")
    headers = {"Accept": "application/vnd.github+json"}
    if settings.github_token:
        headers["Authorization"] = f"Bearer {settings.github_token}"
    found = {}
    try:
        with httpx.Client(base_url="https://api.github.com", headers=headers, timeout=6) as api:
            repos = api.get(f"/users/{username}/repos", params={"sort": "pushed", "per_page": 5})
            if repos.status_code == 404:
                raise HTTPException(404, "Không tìm thấy tài khoản GitHub.")
            for repo in repos.raise_for_status().json():
                name = repo["full_name"]
                if (repo.get("private", True) or not re.fullmatch(REPO, name)
                        or name.split("/")[1] in {".", ".."}):
                    continue
                response = api.get(f"/repos/{name}/commits", params={"author": username, "per_page": 8})
                if response.status_code == 409:
                    continue
                for commit in response.raise_for_status().json():
                    login = (commit.get("author") or {}).get("login", "")
                    if login.casefold() != username.casefold():
                        continue
                    message = commit["commit"]["message"].partition("\n")[0].strip()
                    if message and len(message) <= 350:
                        found.setdefault(name.lower(), []).append(
                            dict(quote=message, sha=commit["sha"], author=login))
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        raise HTTPException(502, "GitHub chưa phản hồi hợp lệ. Hãy thử lại sau.") from None
    return found
