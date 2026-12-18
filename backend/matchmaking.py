"""Realtime 2-way matchmaking queue with mutual confirmation before creating a Team."""
from __future__ import annotations

from dataclasses import dataclass, field
import threading
from time import sleep, time
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from backend.db import Competition, Team, TeamMember, Workspace, engine
from backend.evidence import uid
from backend.realtime import broker
from backend.scoring import LABELS


@dataclass
class QueueEntry:
    user_id: str
    name: str
    session_digest: str
    contest_id: str
    contest_title: str
    skills: list[str]
    joined_at: float = field(default_factory=time)


@dataclass
class PendingMatch:
    id: str
    contest_id: str
    contest_title: str
    entries: list[QueueEntry]
    confirmed_ids: set[str] = field(default_factory=set)
    created_at: float = field(default_factory=time)

    def view_for(self, viewer_id: str) -> dict[str, Any]:
        return {
            "status": "matched_pending",
            "match_id": self.id,
            "contest_id": self.contest_id,
            "contest_title": self.contest_title,
            "i_confirmed": viewer_id in self.confirmed_ids,
            "members": [
                {
                    "user_id": e.user_id,
                    "name": e.name,
                    "skills": e.skills,
                    "confirmed": e.user_id in self.confirmed_ids,
                    "is_me": e.user_id == viewer_id,
                }
                for e in self.entries
            ],
        }


class MatchmakingHub:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._waiting: dict[str, QueueEntry] = {}  # user_id -> QueueEntry
        self._matches: dict[str, PendingMatch] = {}  # match_id -> PendingMatch
        self._user_match: dict[str, str] = {}  # user_id -> match_id

    def status(self, user_id: str) -> dict[str, Any]:
        with self._lock:
            mid = self._user_match.get(user_id)
            if mid and mid in self._matches:
                return self._matches[mid].view_for(user_id)
            entry = self._waiting.get(user_id)
            if entry:
                return {
                    "status": "searching",
                    "contest_id": entry.contest_id,
                    "contest_title": entry.contest_title,
                    "joined_at": entry.joined_at,
                }
            return {"status": "idle"}

    def join(
        self,
        *,
        user_id: str,
        name: str,
        session_digest: str,
        contest_id: str,
        contest_title: str,
        skills: list[str],
    ) -> dict[str, Any]:
        paired_match: PendingMatch | None = None
        with self._lock:
            # Already in a pending match
            existing_mid = self._user_match.get(user_id)
            if existing_mid and existing_mid in self._matches:
                return self._matches[existing_mid].view_for(user_id)

            new_entry = QueueEntry(
                user_id=user_id,
                name=name,
                session_digest=session_digest,
                contest_id=contest_id,
                contest_title=contest_title,
                skills=skills,
            )

            # Find another waiting user for the SAME competition
            partner: QueueEntry | None = None
            for uid_other, cand in list(self._waiting.items()):
                if uid_other != user_id and cand.contest_id == contest_id:
                    partner = cand
                    break

            if partner is not None:
                self._waiting.pop(partner.user_id, None)
                self._waiting.pop(user_id, None)
                mid = f"qm-{uid()[:8]}"
                paired_match = PendingMatch(
                    id=mid,
                    contest_id=contest_id,
                    contest_title=contest_title,
                    entries=[partner, new_entry],
                )
                self._matches[mid] = paired_match
                self._user_match[partner.user_id] = mid
                self._user_match[user_id] = mid
            else:
                self._waiting[user_id] = new_entry
                return {
                    "status": "searching",
                    "contest_id": contest_id,
                    "contest_title": contest_title,
                    "joined_at": new_entry.joined_at,
                }

        # Notify BOTH matched users in real time outside the lock!
        for e in paired_match.entries:
            other_names = ", ".join(x.name for x in paired_match.entries if x.user_id != e.user_id)
            payload = {
                "queue": paired_match.view_for(e.user_id),
                "notification": {
                    "id": f"notif-{uid()[:8]}",
                    "type": "team_update",
                    "title": f"Tìm thấy đồng đội cho {contest_title}!",
                    "body": f"Đã ghép cặp với {other_names}. Vào tab Teammate để xác nhận ghép nhóm ngay!",
                    "competition_id": contest_id,
                    "read": False,
                },
            }
            broker.publish_user(e.user_id, "queue_matched", payload)
        return paired_match.view_for(user_id)

    def cancel(self, user_id: str) -> dict[str, Any]:
        notify_others: list[tuple[str, str]] = []
        with self._lock:
            self._waiting.pop(user_id, None)
            mid = self._user_match.pop(user_id, None)
            if mid and mid in self._matches:
                match = self._matches.pop(mid)
                for e in match.entries:
                    if e.user_id != user_id:
                        self._user_match.pop(e.user_id, None)
                        notify_others.append((e.user_id, match.contest_title))
        for uid_other, ctitle in notify_others:
            broker.publish_user(
                uid_other,
                "queue_rejected",
                {
                    "queue": {"status": "idle"},
                    "message": f"Đối phương đã hủy ghép nhóm cho {ctitle}. Bạn có thể tìm lại đồng đội khác.",
                },
            )
        return {"status": "idle"}

    def respond(self, db: Session, owner: Workspace, match_id: str, accept: bool) -> dict[str, Any]:
        actor = owner.state["user"]["id"]
        if not accept:
            self.cancel(actor)
            return {"status": "idle"}

        all_confirmed = False
        match_snapshot: PendingMatch | None = None
        with self._lock:
            match = self._matches.get(match_id)
            if not match or not any(e.user_id == actor for e in match.entries):
                raise HTTPException(404, "Lời mời ghép nhóm không còn tồn tại hoặc đã bị hủy.")
            match.confirmed_ids.add(actor)
            match_snapshot = match
            if len(match.confirmed_ids) == len(match.entries):
                all_confirmed = True
                self._matches.pop(match_id, None)
                for e in match.entries:
                    self._user_match.pop(e.user_id, None)

        if not all_confirmed:
            # Notify everyone about updated confirmation state
            for e in match_snapshot.entries:
                broker.publish_user(e.user_id, "queue_update", {"queue": match_snapshot.view_for(e.user_id)})
            return match_snapshot.view_for(actor)

        # BOTH confirmed! Create the real shared Team in PostgreSQL with all confirmed members.
        contest = db.get(Competition, match_snapshot.contest_id)
        if not contest:
            raise HTTPException(404, "Không tìm thấy cuộc thi.")
        team_id = uid()
        member_payloads: list[tuple[str, dict[str, Any], str]] = []
        member_briefs: dict[str, Any] = {}

        for entry in match_snapshot.entries:
            ws = db.get(Workspace, entry.session_digest)
            ws_state = ws.state if ws and isinstance(ws.state, dict) else {}
            brief, text = build_personal_agent_brief(ws_state, entry.name)
            member_briefs[entry.user_id] = brief
            member_payloads.append((entry.user_id, brief, text))

        team = Team(
            id=team_id,
            name=f"Nhóm {contest.title}",
            contest_id=contest.id,
            status="forming",
            state=dict(
                plans=[],
                drafts={},
                approvals={},
                runs={},
                analyzed=[],
                contributions={},
                topic=None,
                leader_elected=False,
                leader_votes={},
                leader_vote_note=None,
                member_briefs=member_briefs,
                chat_log=[],
            ),
        )
        db.add(team)
        db.flush()
        for idx, entry in enumerate(match_snapshot.entries):
            db.add(
                TeamMember(
                    team_id=team_id,
                    user_id=entry.user_id,
                    role="leader" if idx == 0 else "member",
                    contest_id=contest.id,
                    session_digest=entry.session_digest,
                    cv_consent=True,
                )
            )
        db.flush()
        return {
            "status": "confirmed",
            "team_id": team_id,
            "_notify_users": [e.user_id for e in match_snapshot.entries],
            "_contest_title": contest.title,
            "_member_payloads": member_payloads,
        }


def notify_match_confirmed(
    team_id: str,
    contest_title: str,
    user_ids: list[str],
    member_payloads: list[tuple[str, dict[str, Any], str]],
) -> None:
    """Run AFTER FastAPI commits the DB transaction so teammates never hit 404 on GET /api/teams/{id}."""
    for uid_member in user_ids:
        broker.publish_user(
            uid_member,
            "queue_confirmed",
            {
                "team_id": team_id,
                "contest_title": contest_title,
                "queue": {"status": "idle"},
            },
        )
    threading.Thread(
        target=_stream_personal_agent_onboarding,
        args=(team_id, member_payloads),
        daemon=True,
    ).start()


def extract_skill_labels(state: dict[str, Any]) -> list[str]:
    meta_skills = state.get("profile_meta", {}).get("skillset") or []
    if meta_skills:
        return [str(s) for s in meta_skills[:5]]
    yes_codes = [
        LABELS.get(k, k)
        for k, v in (state.get("skills") or {}).items()
        if isinstance(v, dict) and v.get("status") == "yes"
    ]
    return yes_codes[:5]


def build_personal_agent_brief(state: dict[str, Any], fallback_name: str) -> tuple[dict[str, Any], str]:
    """Dynamically summarize a member's Hustly profile, CV skills & GitHub projects (privacy-safe, zero hardcoding)."""
    meta = state.get("profile_meta") if isinstance(state.get("profile_meta"), dict) else {}
    user = state.get("user") if isinstance(state.get("user"), dict) else {}
    name = str(meta.get("name") or user.get("name") or fallback_name).strip()
    bio = str(meta.get("bio") or "").strip()[:180]
    domains = [str(d).strip() for d in (meta.get("domains") or []) if str(d).strip()][:6]
    skillset = [str(s).strip() for s in (meta.get("skillset") or []) if str(s).strip()][:5]

    verified_skills: list[str] = []
    for code, entry in (state.get("skills") or {}).items():
        if isinstance(entry, dict) and entry.get("status") == "yes" and entry.get("evidence"):
            label = LABELS.get(code, code)
            if label not in verified_skills:
                verified_skills.append(label)

    gh_repos = state.get("github_repos") if isinstance(state.get("github_repos"), list) else []
    meta_projects = meta.get("projects") if isinstance(meta.get("projects"), list) else []
    projects: list[str] = []
    for p in [*gh_repos, *meta_projects]:
        if isinstance(p, dict):
            title = str(p.get("name") or p.get("title") or "").strip()[:80]
            if title and title not in projects:
                projects.append(title)
        if len(projects) >= 4:
            break

    brief = {
        "name": name,
        "bio": bio,
        "domains": domains,
        "skillset": skillset,
        "verified_skills": verified_skills[:8],
        "projects": projects,
    }

    lines = [f"Tóm tắt năng lực của **{name}** (đồng bộ tự động từ hồ sơ cá nhân):"]
    if bio:
        lines.append(f"- **Giới thiệu:** {bio}")
    if domains:
        lines.append(f"- **Lĩnh vực quan tâm:** {', '.join(domains)}")
    if skillset:
        lines.append(f"- **Kỹ năng nổi bật:** {', '.join(skillset)}")
    if verified_skills:
        lines.append(f"- **Kỹ năng có bằng chứng (CV / GitHub / Hồ sơ):** {', '.join(verified_skills[:6])}")
    if projects:
        lines.append(f"- **Dự án tiêu biểu:** {', '.join(projects)}")
    if len(lines) == 1:
        lines.append("- Hiện hồ sơ chưa điền nhiều thông tin chi tiết; bạn có thể cập nhật ở trang Home hoặc tải thêm CV.")

    return brief, "\n".join(lines)


def _stream_personal_agent_onboarding(
    team_id: str,
    member_payloads: list[tuple[str, dict[str, Any], str]],
) -> None:
    """Staged onboarding: each Personal AI posts its member's CV/profile summary -> Group AI synthesizes & prompts Lead election."""
    try:
        sleep(0.55)
        synced_names: list[str] = []
        combined_skills: list[str] = []

        for user_id, brief, text in member_payloads:
            name = brief["name"]
            synced_names.append(name)
            for s in [*(brief.get("skillset") or []), *(brief.get("verified_skills") or [])]:
                if s not in combined_skills:
                    combined_skills.append(s)

            broker.publish_team(
                team_id,
                "team_status",
                {"team_id": team_id, "message": f"AI cá nhân của {name} đang đọc hồ sơ & CV..."},
            )
            sleep(0.95)

            with Session(engine) as sdb, sdb.begin():
                t = sdb.get(Team, team_id)
                if not t:
                    return
                t.state.setdefault("member_briefs", {})[user_id] = brief
                t.state.setdefault("chat_log", []).append({
                    "id": uid(),
                    "sender_id": f"ai-{user_id}",
                    "sender_name": f"AI cá nhân của {name}",
                    "role": "assistant",
                    "text": text,
                    "category": "plan",
                    "stage": "personal_agent_sync",
                })
                flag_modified(t, "state")
            broker.publish_team(team_id, "team_update", {"team_id": team_id, "reason": "personal_brief"})

        broker.publish_team(
            team_id,
            "team_status",
            {"team_id": team_id, "message": "AI nhóm đang tổng hợp năng lực chung của cả nhóm..."},
        )
        sleep(0.95)

        skills_line = (
            f"\n- **Năng lực tổng hợp của nhóm:** {', '.join(combined_skills[:8])}"
            if combined_skills
            else ""
        )
        with Session(engine) as sdb, sdb.begin():
            t = sdb.get(Team, team_id)
            if not t:
                return
            t.state["group_summary"] = {
                "members": synced_names,
                "combined_skills": combined_skills[:10],
            }
            t.state.setdefault("chat_log", []).append({
                "id": uid(),
                "sender_id": "ai",
                "sender_name": "Hustly AI Agent",
                "role": "assistant",
                "text": (
                    f"Mình đã tổng hợp xong hồ sơ & CV từ AI cá nhân của **{' & '.join(synced_names)}**."
                    f"{skills_line}\n"
                    f"Nhóm hãy **bầu 1 Trưởng nhóm (Lead)** ở khung phía trên rồi cùng nhau thảo luận đề tài nhé — mình sẽ chạy ngầm lọc ý chính để hỗ trợ nhóm!"
                ),
                "category": "plan",
                "stage": "personal_agent_sync",
            })
            flag_modified(t, "state")

        broker.publish_team(team_id, "team_status", {"team_id": team_id, "message": None})
        broker.publish_team(team_id, "team_update", {"team_id": team_id, "reason": "group_synthesis"})
    except Exception:
        broker.publish_team(team_id, "team_status", {"team_id": team_id, "message": None})


hub = MatchmakingHub()
