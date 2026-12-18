"""Only server-side approved work can contribute to a member's evidence."""
from fastapi import HTTPException
from pydantic import Field, ValidationError
from sqlalchemy.orm.attributes import flag_modified

from backend.approvals import approval_card
from backend.db import settings
from backend.evidence import uid
from backend.inputs import Input, Text

LABEL = "Nhóm xác nhận"
SOLO = "Chưa có người xác nhận độc lập"


def calculate(plan, user, member_count):
    if not plan or plan["status"] != "approved":
        raise ValueError("Cần kế hoạch đã duyệt.")
    tasks = plan["tasks"]
    assigned = [t for t in tasks if t["assignee_id"] == user]
    done = [t for t in tasks if t["status"] == "done" and t.get("approved_by")
            and (member_count == 1 or t["approved_by"] != t["assignee_id"])]
    completed = [t for t in done if t["assignee_id"] == user]
    weight = sum(t["weight"] for t in completed)
    allocated = sum(t["weight"] for t in assigned)
    total = sum(t["weight"] for t in tasks)
    completion = weight / allocated if allocated else 0
    share = min(1, weight / total * member_count) if total else 0
    points = completion * settings.contrib_w_completion * 100
    fraction = share * settings.contrib_w_share * 100
    enough = len(done) >= settings.contrib_min_tasks and allocated > 0
    return dict(user_id=user, score=round(points + fraction, 2) if enough else None,
                breakdown=[dict(label="Hoàn thành", value=round(points, 2)),
                           dict(label="Tỷ trọng", value=round(fraction, 2))] if enough else [],
                basis=dict(tasks_done=len(completed), tasks_total=len(assigned),
                           team_tasks_done=len(done), contests_count=1),
                source="team", source_label=LABEL, independent_verified=member_count > 1,
                verification_note=SOLO if member_count == 1 else LABEL,
                score_status="Đã tính" if enough else "Chưa đủ dữ liệu")


def submit(ctx, link):
    ctx.require_leader()
    if ctx.team.status != "working" or not ctx.plan:
        raise HTTPException(409, "Cần một kế hoạch đã duyệt và chưa nộp bài.")
    if any(t["status"] == "pending_done" for t in ctx.backlog()):
        raise HTTPException(409, "Hãy xử lý các báo cáo tiến độ đang chờ duyệt trước khi nộp bài.")
    ctx.team.status = "submitted"
    ctx.team.submission_link = link
    ctx.invalidate_drafts()
    return ctx.view()


def propose(ctx, run_id, cards):
    ctx.require_leader()
    if ctx.team.status != "submitted":
        raise HTTPException(409, "Nhóm cần nộp bài và chưa chốt hết đóng góp.")
    records = ctx.state["contributions"]
    existing = {a["after"]["user_id"]: a for a in ctx.active() if a["tool"] == "propose_contribution"}
    own = None
    for user in ctx.members:
        if user in records:
            continue
        if user in existing:
            proposal = approval_card(existing[user])
        else:
            value = calculate(ctx.plan, user, len(ctx.members))
            proposal = ctx.propose(run_id, "propose_contribution", None, value,
                                   "Tự kiểm tra số việc, từng khoản điểm và xác nhận phần của bạn.",
                                   [user], plan_id=ctx.plan["id"])
        cards.append(dict(type="contribution", **proposal["after"]))
        if user == ctx.actor:
            own = proposal
    if own:
        cards.append(own)
    else:
        cards.append(dict(type="text", text="Đang chờ từng thành viên xác nhận phần đóng góp của mình."))
    return {"pending": True}, "Đã gửi đề xuất riêng cho từng thành viên.", "waiting_approval"


def confirm(ctx, record, note):
    records = ctx.state["contributions"]
    if (ctx.team.status != "submitted" or ctx.actor in records or
            record["after"]["user_id"] != ctx.actor or record["payload"]["plan_id"] != ctx.plan["id"]):
        raise HTTPException(409, "Đề xuất không còn hiệu lực.")
    value = calculate(ctx.plan, ctx.actor, len(ctx.members))
    if value != record["after"]:
        raise HTTPException(409, "Cơ sở tính điểm đã đổi. Hãy đề xuất lại.")
    records[ctx.actor] = dict(value, id=uid(), status="approved")
    if note:
        records[ctx.actor].update(note=note, note_source="self")
    if records.keys() == ctx.members.keys():
        ctx.team.status = "finalized"
    return "Đã xác nhận phần đóng góp của bạn. Bạn có thể đề xuất thêm vào hồ sơ."


def profile_entry(ctx):
    value = ctx.state["contributions"].get(ctx.actor)
    if not value or value["status"] != "approved":
        raise HTTPException(409, "Hãy xác nhận phần đóng góp của bạn trước.")
    if any(c["team_id"] == ctx.team.id for c in ctx.owner.state.get("contributions", [])):
        raise HTTPException(409, "Hồ sơ đã có đóng góp của nhóm này.")
    return dict(value, team_id=ctx.team.id, contest_id=ctx.contest.id,
                contest_title=ctx.contest.title, role=ctx.members[ctx.actor].role,
                tasks_done=value["basis"]["tasks_done"], tasks_total=value["basis"]["tasks_total"],
                contests_count=1)


def request_publication(ctx, run_id, cards):
    entry = profile_entry(ctx)
    cards.append(dict(type="contribution", **entry))
    cards.append(ctx.propose(run_id, "add_contribution_to_profile", None, entry,
                             "Thêm đóng góp có nhãn nhóm xác nhận vào hồ sơ và portfolio của bạn.",
                             [ctx.actor]))
    return {"pending": True}, "Chờ chính bạn duyệt đưa vào hồ sơ và portfolio.", "waiting_approval"


class PublicationOptions(Input):
    note: Text | None = Field(default=None, min_length=1)
    share_in_matching: bool = False


def publish(ctx, record, edited):
    entry = profile_entry(ctx)
    if entry != record["after"]:
        raise HTTPException(409, "Thông tin đóng góp đã thay đổi.")
    try:
        options = PublicationOptions.model_validate({} if edited is None else edited)
    except ValidationError:
        raise HTTPException(422, "Chỉ được sửa ghi chú và quyền chia sẻ khi ghép nhóm.") from None
    if options.note:
        entry.update(note=options.note, note_source="self")
    entry["share_in_matching"] = options.share_in_matching
    ctx.owner.state.setdefault("contributions", []).append(entry)
    flag_modified(ctx.owner, "state")
    return "Đã thêm đóng góp vào hồ sơ và portfolio của bạn."


def matching_summary(state):
    """Display counts only. Never pass scores, titles or personal notes to ranking."""
    shared = [c for c in state.get("contributions", [])
              if c.get("share_in_matching") and c["status"] == "approved"]
    if not shared or not settings.team_feature_enabled:
        return None
    return dict(tasks_done=sum(c["tasks_done"] for c in shared),
                tasks_total=sum(c["tasks_total"] for c in shared),
                contests_count=len({c["contest_id"] for c in shared}), source_label=LABEL)
