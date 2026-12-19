"""Session-bound membership, consent and the shared workspace transaction."""
from copy import deepcopy
from time import time

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm.attributes import flag_modified

from backend.approvals import approval_card, create_approval
from backend.contributions import matching_summary
from backend.db import Account, Competition, DemoProfile, Team, TeamMember, Workspace, settings
from backend.evidence import analyze_github, extract, initial_skills, read_cv, uid
from backend.scoring import LABELS


def enabled():
    if not settings.team_feature_enabled:
        raise HTTPException(404, "Tính năng nhóm đang tắt.")


def memberships(db, owner):
    return db.scalars(select(Team).join(TeamMember).where(
        TeamMember.session_digest == owner.digest, TeamMember.user_id == owner.state["user"]["id"]
    ).order_by(Team.id)).all()


TEAM_KEYWORDS = (
    "nhóm", "team", "kế hoạch", "phân công", "chia việc", "đầu việc",
    "tiến độ", "đóng góp", "backlog", "task", "thành viên", "chủ nhóm",
    "trưởng nhóm", "bảng việc", "plan", "bầu nhóm trưởng", "nhóm trưởng",
)
PERSONAL_KEYWORDS = (
    "case study", "portfolio", "hồ sơ cá nhân", "gợi ý cuộc thi",
    "cuộc thi nào", "lưu cuộc thi", "nhắc hạn", "thiếu gì để thi",
    "cuộc mình vừa thi", "viết case study", "xuất bản",
)


def for_agent(db, owner, message):
    if not settings.team_feature_enabled:
        return None
    choices = memberships(db, owner)
    if not choices:
        return None
    msg = (message or "").casefold()
    explicit_team = [t for t in choices if t.name.casefold() in msg or t.id in (message or "")]
    if explicit_team:
        return WorkspaceTeam(db, owner, explicit_team[0].id) if len(explicit_team) == 1 else None
    has_team_kw = any(kw in msg for kw in TEAM_KEYWORDS)
    has_personal_kw = any(kw in msg for kw in PERSONAL_KEYWORDS)
    if has_personal_kw and not has_team_kw:
        return None
    if not has_team_kw and (owner.state.get("chat_history") or []):
        # Ongoing personal conversation (e.g. "tất cả" answering AI's Case Study prompt)
        return None
    if len(choices) > 1:
        return None
    team = choices[0]
    if not has_team_kw and team.status in ("submitted", "finalized"):
        return None
    return WorkspaceTeam(db, owner, team.id)


def completed_summaries(db, owner):
    """Read-only summary of submitted/finalized teams for personal Case Study grounding (no fabrication)."""
    if not settings.team_feature_enabled:
        return []
    user_id = owner.state["user"]["id"]
    results = []
    for team in memberships(db, owner):
        if team.status not in ("submitted", "finalized"):
            continue
        contest = db.get(Competition, team.contest_id)
        member = db.scalar(select(TeamMember).where(
            TeamMember.team_id == team.id, TeamMember.user_id == user_id))
        if not contest or not member:
            continue
        tstate = team.state or {}
        topic = tstate.get("topic") if isinstance(tstate.get("topic"), dict) else {}
        plans = tstate.get("plans") or []
        plan = plans[-1] if plans else None
        tasks_done = []
        if isinstance(plan, dict):
            for t in plan.get("tasks") or []:
                if t.get("assignee_id") == user_id and t.get("status") == "done":
                    tasks_done.append({
                        "id": str(t.get("id") or ""),
                        "title": str(t.get("title") or "").strip(),
                        "description": str(t.get("description") or "").strip(),
                    })
        contrib = (tstate.get("contributions") or {}).get(user_id)
        score = contrib.get("score") if isinstance(contrib, dict) else None
        results.append({
            "team_id": team.id,
            "team_name": team.name,
            "competition_id": contest.id,
            "competition_title": contest.title,
            "role": "Trưởng nhóm" if member.role == "leader" else "Thành viên",
            "topic_title": str(topic.get("title") or "").strip(),
            "topic_summary": str(topic.get("summary") or "").strip(),
            "suggested_tech": [str(x).strip() for x in (tstate.get("suggested_tech") or []) if str(x).strip()],
            "submission_link": team.submission_link or "",
            "contribution_score": score,
            "tasks_done": tasks_done,
            "tasks_done_count": len(tasks_done),
        })
    return results


def create(db, owner, contest):
    enabled()
    for team in memberships(db, owner):
        if team.contest_id == contest.id:
            return WorkspaceTeam(db, owner, team.id)
    team = Team(id=uid(), name=f"Nhóm {contest.title}", contest_id=contest.id, status="forming",
                state=dict(plans=[], drafts={}, approvals={}, runs={}, analyzed=[], contributions={},
                           topic=None, chat_log=[]))
    db.add(team)
    db.flush()
    db.add(TeamMember(team_id=team.id, user_id=owner.state["user"]["id"], role="leader",
                      contest_id=contest.id, session_digest=owner.digest))
    db.flush()
    return WorkspaceTeam(db, owner, team.id)


class WorkspaceTeam:
    def __init__(self, db, owner, team_id, *, lock=True):
        self.db, self.owner = db, owner
        self.actor = owner.state["user"]["id"]
        query = select(Team).join(TeamMember).where(
            Team.id == team_id, TeamMember.session_digest == owner.digest,
            TeamMember.user_id == self.actor)
        if lock:
            query = query.with_for_update(of=Team).execution_options(populate_existing=True)
        self.team = db.scalar(query)
        if not self.team:
            raise HTTPException(404, "Không tìm thấy nhóm của bạn.")
        self.state = self.team.state
        self.contest = db.get(Competition, self.team.contest_id)
        self.members = {m.user_id: m for m in db.scalars(select(TeamMember).where(
            TeamMember.team_id == team_id).order_by(TeamMember.user_id))}
        self.tokens = 0
        self.progress = None

    @property
    def leader(self):
        return self.members[self.actor].role == "leader"

    def require_leader(self):
        if not self.leader:
            raise HTTPException(403, "Chỉ chủ nhóm được thực hiện thao tác này.")

    def changed(self):
        flag_modified(self.team, "state")

    @property
    def plan(self):
        return self.state["plans"][-1] if self.state["plans"] else None

    def invite(self, target):
        self.require_leader()
        if self.team.status != "forming":
            raise HTTPException(409, "Chỉ mời thành viên khi nhóm đang hình thành.")
        # Public demo profile IDs are not credentials. Bind only a unique live
        # session, or use the invitation identifier / registered email supplied by its owner.
        raw_target = (target or "").strip()
        if "@" in raw_target:
            acc = self.db.scalar(select(Account).where(Account.email == raw_target.lower()))
            if acc:
                raw_target = acc.id
        profile = self.db.get(DemoProfile, raw_target)
        lookup = (Workspace.state["user"]["id"].as_string() == raw_target if profile else
                  Workspace.state["team_invite_id"].as_string() == raw_target)
        sessions = self.db.scalars(select(Workspace).where(Workspace.expires > time(), lookup).limit(2)).all()
        if len(sessions) > 1:
            raise HTTPException(409, "Nhiều phiên đang mở. Hãy mời bằng team_invite_id của thành viên.")
        if not profile and not sessions:
            raise HTTPException(404, "Không tìm thấy thành viên.")
        session = sessions[0] if sessions else None
        user = session.state["user"]["id"] if session else profile.id
        member = self.members.get(user)
        if member and member.session_digest:
            raise HTTPException(409, "Thành viên đã ở trong nhóm.")
        if session and any(t.contest_id == self.team.contest_id for t in memberships(self.db, session)):
            raise HTTPException(409, "Thành viên đã có nhóm ở cuộc thi này.")
        if not member:
            if len(self.members) >= settings.team_max_members:
                raise HTTPException(409, f"Nhóm có tối đa {settings.team_max_members} thành viên.")
            member = TeamMember(team_id=self.team.id, user_id=user, role="member",
                                contest_id=self.team.contest_id)
            self.db.add(member)
            self.members[user] = member
        member.session_digest = session.digest if session else None
        self.db.flush()
        self.invalidate_drafts()

    def invalidate_drafts(self):
        self.state["drafts"].clear()
        for record in self.active():
            if record["tool"] == "save_team_plan":
                record["executed"] = True
                record["decision"] = "superseded"
        self.changed()

    def forget_analysis(self, user):
        self.state["analyzed"] = [u for u in self.state["analyzed"] if u != user]
        for run in self.state["runs"].values():
            run["cards"] = [c for c in run["cards"] if c["type"] != "team_analysis"]
        self.invalidate_drafts()

    def consent(self, value):
        member = self.members[self.actor]
        member.cv_consent = value
        if not value:
            member.cv_skills = None
            self.forget_analysis(self.actor)

    def upload(self, user, file):
        self.require_leader()
        member = self.members.get(user)
        if not member:
            raise HTTPException(404, "Không tìm thấy thành viên.")
        if not member.cv_consent:
            raise HTTPException(403, "Thành viên chưa đồng ý đọc CV trong nhóm.")
        # Keep only skill evidence. Never put the file or raw text in a prompt.
        skills = deepcopy(initial_skills(self.db.get(DemoProfile, user)))
        extract({"skills": skills}, read_cv(file), "self")
        member.cv_skills = skills
        self.forget_analysis(user)

    def upload_own(self, file):
        """Allow any team member (Lead or Member) to upload their OWN CV directly."""
        member = self.members.get(self.actor)
        if not member:
            raise HTTPException(404, "Không tìm thấy thành viên.")
        member.cv_consent = True
        skills = deepcopy(initial_skills(self.db.get(DemoProfile, self.actor)))
        extract({"skills": skills}, read_cv(file), "self")
        member.cv_skills = skills
        self.forget_analysis(self.actor)

    def leave(self):
        """Remove current user from this team. Promotes next member if leader leaves, or deletes empty team."""
        member = self.members.pop(self.actor, None)
        if not member:
            raise HTTPException(404, "Không tìm thấy thành viên trong nhóm.")
        was_leader = member.role == "leader"
        self.db.delete(member)
        self.db.flush()
        if not self.members:
            self.db.delete(self.team)
            self.db.flush()
            return False
        if was_leader:
            next_leader = next(iter(self.members.values()))
            next_leader.role = "leader"
        self.forget_analysis(self.actor)
        self.db.flush()
        return True

    def vote_leader(self, candidate_id: str):
        """Record a member's vote for team leader; elect when majority/consensus is reached."""
        if candidate_id not in self.members:
            raise HTTPException(404, "Không tìm thấy thành viên được đề cử.")
        votes = self.state.setdefault("leader_votes", {})
        votes[self.actor] = candidate_id
        self.state["leader_vote_note"] = None
        total = len(self.members)
        counts: dict[str, int] = {}
        for cid in votes.values():
            counts[cid] = counts.get(cid, 0) + 1
        needed = (total // 2) + 1 if total > 2 else total
        winner = next((cid for cid, cnt in counts.items() if cnt >= needed), None)
        if winner:
            for uid_m, m in self.members.items():
                m.role = "leader" if uid_m == winner else "member"
            self.state["leader_elected"] = True
            self.state["leader_votes"] = {}
            self.state["leader_vote_note"] = None
        elif len(votes) >= total:
            self.state["leader_votes"] = {}
            self.state["leader_vote_note"] = "Kết quả đang hòa phiếu — nhóm hãy thống nhất bầu lại 1 Trưởng nhóm nhé!"
        self.changed()
        self.db.flush()
        return winner

    def skills(self, member):
        if not member.cv_consent:
            raise HTTPException(403, "Thành viên chưa đồng ý đọc CV trong nhóm.")
        person = self.db.get(Workspace, member.session_digest)
        if not person or person.expires <= time():
            raise HTTPException(403, "Phiên thành viên đã hết hạn.")
        # The sample CV is isolated from private profile edits. Reuse only
        # author-checked commits already imported with separate GitHub consent.
        skills = deepcopy(initial_skills(self.db.get(DemoProfile, member.user_id)))
        if member.user_id.startswith("acc-"):
            for k, v in (person.state.get("skills") or {}).items():
                if isinstance(v, dict) and v.get("status") == "yes" and v.get("evidence"):
                    skills[k] = deepcopy(v)
        if member.cv_skills is not None:
            skills.update(deepcopy(member.cv_skills))
        if person.state.get("consent_flags", {}).get("read_github"):
            analyze_github({"skills": skills}, person.state["repos"])
        return {k: v for k, v in skills.items() if v.get("status") == "yes" and v["evidence"]}

    def analyze(self, target=None):
        if target and target not in self.members:
            raise HTTPException(404, "Không tìm thấy thành viên.")
        if target and not self.leader and target != self.actor:
            raise HTTPException(403, "Bạn chỉ được xem phân tích của chính mình.")
        selected = [target] if target else [u for u, m in self.members.items()
                                            if m.cv_consent and (self.leader or u == self.actor)]
        if not selected:
            raise HTTPException(403, "Chưa có thành viên nào đồng ý đọc CV trong phạm vi của bạn.")
        analysis = self.analysis(selected)
        if not analysis:
            raise HTTPException(403, "Thành viên chưa đồng ý đọc CV trong nhóm.")
        for user in selected:
            if user not in self.state["analyzed"]:
                self.state["analyzed"].append(user)
        self.changed()
        return analysis

    def analysis(self, selected):
        people, covered = [], set()
        for user in selected:
            if user != self.actor and not self.leader:
                continue
            member = self.members[user]
            if not member.cv_consent:
                continue
            skills = self.skills(member)
            covered.update(skills)
            people.append(dict(
                user_id=user, name=self.db.get(DemoProfile, user).name,
                strengths=[LABELS[k] for k in skills],
                missing=[LABELS[k] for k in self.contest.required_skills if k not in skills],
                evidence=[dict(quote=v["evidence"][0]["quote"], source=v["source"]) for v in skills.values()]))
        if not people:
            return None
        card = dict(type="team_analysis", members=people)
        if self.leader:
            card["group"] = dict(strengths=[LABELS[k] for k in sorted(covered)],
                                 missing=[LABELS[k] for k in self.contest.required_skills if k not in covered])
        return card

    def propose(self, run_id, tool, before, after, reason, reviewers, **payload):
        card = create_approval(self.state, run_id, tool, before, after, reason,
                               dict(actor=self.actor, reviewers=reviewers, **payload),
                               prefix=f"ta-{self.team.id}")
        self.changed()
        return card

    def active(self):
        now = time()
        return [a for a in self.state["approvals"].values()
                if not a["executed"] and a["expires_ts"] > now]

    def backlog(self):
        # Pending is a projection. A rejected/expired proposal leaves the
        # approved version untouched, with nothing to roll back.
        pending_ids = {a["payload"]["task_id"] for a in self.active() if a["tool"] == "report_task_done"}
        return [dict(t, status="pending_done") if t["id"] in pending_ids else t
                for t in self.plan["tasks"]] if self.plan else []

    def set_topic(self, title: str, summary: str = "", source: str = "manual", filename: str | None = None):
        clean_title = (title or "").strip()[:240]
        clean_summary = (summary or "").strip()[:2000]
        if not clean_title:
            raise HTTPException(422, "Tên đề tài không được để trống.")
        profile = self.db.get(DemoProfile, self.actor)
        self.state["topic"] = {
            "title": clean_title,
            "summary": clean_summary,
            "source": source,
            "filename": filename,
            "updated_by": profile.name if profile else self.actor,
        }
        self.changed()
        return self.state["topic"]

    def append_chat(self, entry: dict):
        log = self.state.setdefault("chat_log", [])
        log.append(entry)
        if len(log) > 80:
            del log[:-80]
        self.changed()

    def view(self):
        plan = self.plan
        contributions = list(self.state["contributions"].values())
        members = []
        for user, member in self.members.items():
            item = dict(user_id=user, name=self.db.get(DemoProfile, user).name, role=member.role,
                        cv_consent=member.cv_consent, cv_uploaded=member.cv_skills is not None,
                        invite_status="accepted" if member.session_digest else "pending")
            if self.team.status == "forming" and member.session_digest:
                session = self.db.get(Workspace, member.session_digest)
                summary = matching_summary(session.state) if session and session.expires > time() else None
                if summary:
                    item["contribution_summary"] = summary
            members.append(item)
        return dict(
            id=self.team.id, name=self.team.name, contest_id=self.contest.id,
            contest_title=self.contest.title, status=self.team.status,
            submission_link=self.team.submission_link,
            members=members,
            plan={k: v for k, v in plan.items() if k != "tasks"} if plan else None,
            tasks=self.backlog(), analysis=self.analysis(self.state["analyzed"]),
            contributions=contributions, contribution_status="Đã chốt" if self.team.status == "finalized"
            else ("Đang xác nhận" if contributions else "Chưa tính"),
            topic=self.state.get("topic"),
            topic_draft=self.state.get("topic_draft"),
            leader_elected=self.state.get("leader_elected", True),
            leader_votes=self.state.get("leader_votes", {}),
            leader_vote_note=self.state.get("leader_vote_note"),
            suggested_tech=self.state.get("suggested_tech", []),
            group_summary=self.state.get("group_summary"),
            member_briefs=self.state.get("member_briefs", {}),
            chat_log=self.state.get("chat_log", [])[-40:],
            pending_approvals=[approval_card(a) for a in self.active()
                               if self.actor in a["payload"]["reviewers"]])

    def remember(self, run):
        runs = self.state["runs"]
        runs[run["id"]] = {**run, "author": self.actor}
        while len(runs) > settings.team_max_runs:
            del runs[next(iter(runs))]
        # Expired proposals may still return 410 while their run is retained.
        live = {a["approval_id"] for a in self.active()}
        pending = self.state["approvals"]
        for key in list(pending):
            if key not in live and pending[key]["run_id"] not in runs:
                del pending[key]
        drafts = self.state["drafts"]
        if len(drafts) > settings.team_max_runs:
            protected = {a["payload"].get("plan_id") for a in self.active()}
            for key in list(drafts):
                if key not in protected and len(drafts) > settings.team_max_runs:
                    del drafts[key]
        self.changed()

    def get_run(self, run_id):
        run = self.state["runs"].get(run_id)
        if not run or run["author"] != self.actor:
            raise HTTPException(404, "Không tìm thấy phiên chạy Agent.")
        return {k: v for k, v in run.items() if k != "author"}

    def erase_member(self):
        self.db.delete(self.members.pop(self.actor))
        self.db.flush()
        if not self.members:
            self.db.delete(self.team)
            return
        if not any(m.role == "leader" for m in self.members.values()):
            successor = next((m for m in self.members.values() if m.session_digest), None)
            if not successor:
                for m in self.members.values():
                    self.db.delete(m)
                self.db.flush()
                self.db.delete(self.team)
                return
            successor.role = "leader"
        self.forget_analysis(self.actor)
        self.state["runs"].clear()
        self.state["approvals"].clear()
        self.state["contributions"].pop(self.actor, None)
        for plan in self.state["plans"]:
            plan["tasks"] = [t for t in plan["tasks"] if t["assignee_id"] != self.actor]
            for task in plan["tasks"]:
                if task.get("approved_by") == self.actor:
                    task["approved_by"] = None
                    task["independent_verified"] = False
        self.changed()


def erase_memberships(db, owner):
    for team in memberships(db, owner):
        WorkspaceTeam(db, owner, team.id).erase_member()
