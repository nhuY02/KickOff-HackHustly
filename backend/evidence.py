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
    for repo_name, commits in repos.items():
        for commit in commits:
            quote = commit["quote"]
            labeled = f"Repo {repo_name}: {quote}" if repo_name and not quote.startswith("Repo ") else quote
            extract(state, labeled, "github")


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


def parse_github_target(raw: str) -> tuple[str, str | None]:
    """Accept '@user', 'user', 'https://github.com/user', or 'https://github.com/user/repo'."""
    value = (raw or "").strip()
    target_repo: str | None = None
    if re.match(r"^(?:https?://)?(?:www\.)?github\.com/", value, re.I):
        url = httpx.URL(value if "://" in value else f"https://{value}")
        if (url.host or "").lower() not in ("github.com", "www.github.com"):
            raise HTTPException(422, "Liên kết GitHub không hợp lệ.")
        parts = [p for p in url.path.strip("/").split("/") if p]
        if not parts:
            raise HTTPException(422, "Tên GitHub không hợp lệ.")
        value = parts[0]
        if len(parts) >= 2:
            repo_name = parts[1].removesuffix(".git")
            candidate = f"{value}/{repo_name}"
            if re.fullmatch(REPO, candidate) and repo_name not in {".", ".."}:
                target_repo = candidate
    username = value.removeprefix("@")
    if not re.fullmatch(USERNAME, username):
        raise HTTPException(422, "Tên GitHub không hợp lệ.")
    return username, target_repo


def fetch_github_profile_repos(username: str, token: str | None = None) -> tuple[dict, list[dict]]:
    """Fetch public repos metadata + author-verified commits for GitHub OAuth or pasted GitHub URL."""
    username, target_repo = parse_github_target(username)
    headers = {"Accept": "application/vnd.github+json"}
    auth_token = token or settings.github_token
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"
    found: dict[str, list[dict]] = {}
    repo_cards: list[dict] = []
    try:
        with httpx.Client(base_url="https://api.github.com", headers=headers, timeout=6) as api:
            if target_repo:
                r_meta = api.get(f"/repos/{target_repo}")
                if r_meta.status_code == 404:
                    raise HTTPException(404, "Không tìm thấy kho mã nguồn GitHub công khai.")
                repo_list = [r_meta.raise_for_status().json()]
            else:
                repos = api.get(f"/users/{username}/repos", params={"sort": "pushed", "per_page": 6})
                if repos.status_code == 404:
                    raise HTTPException(404, "Không tìm thấy tài khoản GitHub.")
                repo_list = repos.raise_for_status().json()
            for repo in repo_list:
                name = repo["full_name"]
                if (repo.get("private", True) or not re.fullmatch(REPO, name)
                        or name.split("/")[1] in {".", ".."}):
                    continue
                lang = repo.get("language") or ""
                desc = (repo.get("description") or "").strip()
                topics = [str(t) for t in (repo.get("topics") or []) if t][:5]
                tech_stack = [x for x in [lang, *topics] if x]
                repo_cards.append({
                    "id": f"gh-{repo.get('id', name)}",
                    "title": repo.get("name") or name,
                    "role": f"GitHub (@{username})",
                    "summary": desc or f"Kho mã nguồn công khai trên GitHub ({lang or 'nhiều ngôn ngữ'}).",
                    "repo_url": repo.get("html_url") or f"https://github.com/{name}",
                    "tech_stack": tech_stack or ["GitHub"],
                })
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
                # Also extract skills from repo language/description if author has verified commits or owns the repo
                if lang or desc:
                    repo_signal = f"{repo.get('name', '')} {lang} {desc} {' '.join(topics)}".strip()
                    if repo_signal and name.lower() not in found:
                        found[name.lower()] = [dict(quote=repo_signal[:300], sha="repo-meta", author=username)]
    except HTTPException:
        raise
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        raise HTTPException(502, "GitHub chưa phản hồi hợp lệ. Hãy thử lại sau.") from None
    return found, repo_cards


def public_commits(username, token: str | None = None):
    found, _ = fetch_github_profile_repos(username, token=token)
    return found
