import { useState } from 'react';
import { Calendar, Check, Clock, Edit3, Plus, ShieldAlert, X } from 'lucide-react';
import { SKILL_LABELS } from '../api/mockAgentData';
import type { ApprovalCard, ApprovalDecision } from '../types';

interface EditablePlanTask {
  id?: string;
  title: string;
  description: string;
  assignee_id: string;
  skill_codes: string[];
  weight: number;
}

interface ApprovalCardViewProps {
  card: ApprovalCard;
  disabled: boolean;
  memberNames?: Record<string, string>;
  onDecide: (
    approvalId: string,
    decision: ApprovalDecision,
    edited: unknown | null
  ) => Promise<void>;
}

const TOOL_LABELS: Record<string, string> = {
  update_profile: 'Cập nhật hồ sơ',
  publish_portfolio: 'Lưu vào Portfolio',
  save_competition: 'Lưu cuộc thi & nhắc hạn',
  save_team_plan: 'Lưu kế hoạch nhóm',
  report_task_done: 'Xác nhận hoàn thành việc',
  propose_contribution: 'Chốt điểm đóng góp',
  add_contribution_to_profile: 'Thêm đóng góp vào hồ sơ',
};

function renderHumanPreview(data: unknown, memberNames?: Record<string, string>): string[] {
  if (data === null || data === undefined) return ['Chưa có dữ liệu'];
  if (typeof data === 'string') return [data];
  if (Array.isArray(data)) {
    return data.length > 0 ? data.map((item) => `• ${String(item)}`) : ['Chưa có mục nào'];
  }
  if (typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    const lines: string[] = [];

    if (typeof obj.portfolio_count === 'number') {
      lines.push(`Số Case Study trong Portfolio: ${obj.portfolio_count}`);
    }
    if (typeof obj.latest === 'string') {
      lines.push(`Gần nhất: ${obj.latest}`);
    }
    if (obj.new_case_study && typeof obj.new_case_study === 'object') {
      const cs = obj.new_case_study as { title?: string; claims?: { text: string }[] };
      if (cs.title) lines.push(`Thêm mới: ${cs.title}`);
      if (Array.isArray(cs.claims)) {
        cs.claims.forEach((c) => lines.push(`• ${c.text}`));
      }
    }
    if (Array.isArray(obj.skillset)) {
      lines.push(
        obj.skillset.length > 0
          ? `Kỹ năng nổi bật: ${(obj.skillset as string[]).join(', ')}`
          : 'Chưa có kỹ năng nổi bật'
      );
    }
    if (Array.isArray(obj.saved_competitions)) {
      lines.push(
        obj.saved_competitions.length > 0
          ? `Cuộc thi đã lưu: ${(obj.saved_competitions as string[]).join(', ')}`
          : 'Chưa lưu cuộc thi nào'
      );
    }
    if (typeof obj.reminder_before === 'string') {
      lines.push(`Nhắc trước hạn nộp: ${obj.reminder_before}`);
    }
    if (typeof obj.tasks_count === 'number') {
      lines.push(`Số đầu việc trong backlog: ${obj.tasks_count}`);
    }
    if (Array.isArray(obj.tasks)) {
      (obj.tasks as unknown[]).forEach((item, idx) => {
        if (item && typeof item === 'object') {
          const t = item as Partial<EditablePlanTask>;
          const code = t.id && /^T\d+$/i.test(t.id) ? t.id.toUpperCase() : `T${idx + 1}`;
          const who = t.assignee_id ? memberNames?.[t.assignee_id] ?? t.assignee_id : 'Chưa gán';
          const skills = Array.isArray(t.skill_codes)
            ? t.skill_codes.map((c) => SKILL_LABELS[c] ?? c).join(', ')
            : '';
          const weightPart = typeof t.weight === 'number' ? ` · Trọng số: ${t.weight}` : '';
          lines.push(`[${code}] ${t.title ?? 'Đầu việc'} — Phụ trách: ${who}${weightPart}`);
          if (t.description) {
            lines.push(`   ↳ ${t.description}${skills ? ` (${skills})` : ''}`);
          }
        } else {
          lines.push(`• ${String(item)}`);
        }
      });
    }
    if (typeof obj.title === 'string' && typeof obj.assignee_id === 'string') {
      const who = memberNames?.[obj.assignee_id] ?? obj.assignee_id;
      const codePrefix = typeof obj.id === 'string' && /^T\d+$/i.test(obj.id) ? `[${obj.id.toUpperCase()}] ` : '';
      lines.push(`Đầu việc: ${codePrefix}${obj.title} (Phụ trách: ${who})`);
      if (typeof obj.description === 'string' && obj.description) {
        lines.push(`Mô tả: ${obj.description}`);
      }
    }
    if (typeof obj.task === 'string') {
      lines.push(`Nhiệm vụ: ${obj.task}`);
    }
    if (typeof obj.status === 'string') {
      const statusMap: Record<string, string> = {
        todo: 'Chưa làm',
        pending_done: 'Chờ duyệt xong',
        done: 'Đã hoàn thành',
      };
      lines.push(`Trạng thái: ${statusMap[obj.status] ?? obj.status}`);
    }
    if (typeof obj.score === 'number' || typeof obj.score === 'string') {
      lines.push(`Điểm đóng góp: ${obj.score}`);
    }
    if (typeof obj.basis === 'string') {
      lines.push(`Cơ sở: ${obj.basis}`);
    }
    if (typeof obj.source === 'string') {
      lines.push(`Nguồn: ${obj.source}`);
    }
    if (typeof obj.profile_contributions === 'number') {
      lines.push(`Số bản ghi đóng góp trên hồ sơ: ${obj.profile_contributions}`);
    }

    if (lines.length > 0) return lines;
  }
  return ['Đã có thông tin cập nhật'];
}

export function ApprovalCardView({ card, disabled, memberNames, onDecide }: ApprovalCardViewProps) {
  const [isEditing, setIsEditing] = useState(false);

  const afterObj =
    card.after && typeof card.after === 'object' ? (card.after as Record<string, unknown>) : null;
  const nestedStudy =
    afterObj?.new_case_study && typeof afterObj.new_case_study === 'object'
      ? (afterObj.new_case_study as { claims?: { text: string; evidence_ids?: string[] }[] })
      : null;

  // 1. Editable claims for publish_portfolio
  const [editedClaims, setEditedClaims] = useState<string[]>(() =>
    nestedStudy?.claims ? nestedStudy.claims.map((c) => c.text) : []
  );

  // 2. Editable skills list (max 5) for update_profile
  const [editedSkills, setEditedSkills] = useState<string[]>(() =>
    afterObj && Array.isArray(afterObj.skillset) ? (afterObj.skillset as string[]).slice(0, 5) : []
  );
  const [newSkillInput, setNewSkillInput] = useState('');

  // 3. Editable reminder date & note for save_competition
  const deadlineDateStr =
    typeof afterObj?.reminder_before === 'string' ? afterObj.reminder_before.slice(0, 10) : '';
  const todayDateStr = (() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  })();
  const [editedReminderDate, setEditedReminderDate] = useState<string>(() => deadlineDateStr);
  const [reminderError, setReminderError] = useState<string | null>(null);
  const [editedNote, setEditedNote] = useState('');
  const [shareInMatching, setShareInMatching] = useState(false);

  // 4. Editable tasks for save_team_plan (human form, never raw JSON!)
  const [editedTasks, setEditedTasks] = useState<EditablePlanTask[]>(() => {
    if (card.tool !== 'save_team_plan' || !Array.isArray(afterObj?.tasks)) return [];
    return (afterObj.tasks as EditablePlanTask[]).map((t) => ({
      id: t.id,
      title: String(t.title ?? ''),
      description: String(t.description ?? ''),
      assignee_id: String(t.assignee_id ?? ''),
      skill_codes: Array.isArray(t.skill_codes) ? t.skill_codes : [],
      weight: typeof t.weight === 'number' ? t.weight : 1,
    }));
  });

  const handleAddSkill = () => {
    const trimmed = newSkillInput.trim();
    if (!trimmed || editedSkills.length >= 5 || editedSkills.includes(trimmed)) return;
    setEditedSkills((prev) => [...prev, trimmed]);
    setNewSkillInput('');
  };

  const handleRemoveSkill = (skill: string) => {
    setEditedSkills((prev) => prev.filter((s) => s !== skill));
  };

  const handleApprove = async () => {
    if (card.tool === 'add_contribution_to_profile') {
      const payload: { note?: string; share_in_matching?: boolean } = {};
      if (isEditing && editedNote.trim()) payload.note = editedNote.trim();
      if (shareInMatching) payload.share_in_matching = true;
      await onDecide(
        card.approval_id,
        'approve',
        Object.keys(payload).length > 0 ? payload : null
      );
      return;
    }

    if (!isEditing) {
      await onDecide(card.approval_id, 'approve', null);
      return;
    }

    if (card.tool === 'save_team_plan' && editedTasks.length > 0) {
      const cleaned = editedTasks
        .filter((t) => t.title.trim().length > 0 && t.description.trim().length > 0)
        .map((t) => ({
          title: t.title.trim(),
          description: t.description.trim(),
          assignee_id: t.assignee_id,
          skill_codes: t.skill_codes,
          weight: Math.max(1, Number(t.weight) || 1),
        }));
      await onDecide(card.approval_id, 'approve', cleaned);
      return;
    }

    if (card.tool === 'publish_portfolio' && nestedStudy?.claims) {
      const claims = editedClaims
        .map((text, idx) => ({
          text: text.trim(),
          evidence_ids: nestedStudy.claims?.[idx]?.evidence_ids ?? [],
        }))
        .filter((c) => c.text.length > 0);
      await onDecide(card.approval_id, 'approve', { claims });
      return;
    }

    if (card.tool === 'update_profile') {
      await onDecide(card.approval_id, 'approve', { skillset: editedSkills.slice(0, 5) });
      return;
    }

    if (card.tool === 'save_competition') {
      const targetDate = (editedReminderDate || deadlineDateStr).slice(0, 10);
      if (targetDate && targetDate < todayDateStr) {
        setReminderError(
          `Không thể đặt ngày nhắc hạn trong quá khứ (${targetDate}). Hôm nay là ${todayDateStr}, vui lòng chọn từ hôm nay trở đi.`
        );
        return;
      }
      if (deadlineDateStr && targetDate && targetDate > deadlineDateStr) {
        setReminderError(
          `Ngày nhắc hạn (${targetDate}) phải trước hoặc đúng hạn nộp (${deadlineDateStr}).`
        );
        return;
      }
      setReminderError(null);
      await onDecide(card.approval_id, 'approve', {
        reminder_at: targetDate || undefined,
        note: editedNote.trim() || undefined,
      });
      return;
    }

    await onDecide(card.approval_id, 'approve', editedNote.trim() ? { note: editedNote.trim() } : null);
  };

  const canEdit = card.tool !== 'report_task_done';

  const expiresFormatted = (() => {
    const d = new Date(card.expires_at);
    return Number.isNaN(d.getTime()) ? card.expires_at : d.toLocaleTimeString('vi-VN');
  })();

  const beforeLines = renderHumanPreview(card.before, memberNames);
  const afterLines = renderHumanPreview(card.after, memberNames);

  return (
    <div className="hitl-card" data-testid="hitl-approval-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
        <span className="badge badge-warn">
          <ShieldAlert size={13} /> Chờ bạn xác nhận
        </span>
        <span className="badge badge-info">{TOOL_LABELS[card.tool] ?? card.tool}</span>
      </div>

      <div style={{ fontSize: '0.84rem', color: 'var(--text-primary)' }}>
        <strong>Đề xuất thay đổi:</strong> {card.reason}
      </div>

      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
        <Clock size={12} /> Có hiệu lực đến {expiresFormatted} · Chỉ thực hiện khi bạn đồng ý
      </div>

      {/* Before / After Human-Friendly Comparison */}
      <div className="diff-grid">
        <div className="diff-box diff-box-before">
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--danger)', marginBottom: '0.35rem', textTransform: 'uppercase' }}>
            Hiện tại
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
            {beforeLines.map((line, idx) => (
              <div key={idx}>{line}</div>
            ))}
          </div>
        </div>

        <div className="diff-box diff-box-after">
          <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--success)', marginBottom: '0.35rem', textTransform: 'uppercase' }}>
            Sau khi áp dụng
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', color: 'var(--text-primary)' }}>
            {afterLines.map((line, idx) => (
              <div key={idx}>{line}</div>
            ))}
          </div>
        </div>
      </div>

      {/* Friendly Non-Tech Inline Editor */}
      {canEdit && isEditing ? (
        <div
          style={{
            padding: '0.8rem',
            borderRadius: '10px',
            background: 'var(--bg-canvas)',
            border: '1px solid var(--border-strong)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.6rem',
          }}
        >
          <div style={{ fontSize: '0.78rem', color: 'var(--accent)', fontWeight: 600 }}>
            Tùy chỉnh nhanh trước khi lưu (nội dung bạn tự sửa sẽ đánh dấu là Tự khai):
          </div>

          {card.tool === 'publish_portfolio' && nestedStudy?.claims ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {editedClaims.map((text, idx) => (
                <div key={`edit-claim-${idx}`} style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                  <label style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                    Nội dung #{idx + 1}
                  </label>
                  <textarea
                    className="form-textarea"
                    rows={2}
                    value={text}
                    onChange={(e) => {
                      const next = [...editedClaims];
                      next[idx] = e.target.value;
                      setEditedClaims(next);
                    }}
                  />
                </div>
              ))}
            </div>
          ) : card.tool === 'update_profile' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Chọn tối đa 5 kỹ năng nổi bật ({editedSkills.length}/5):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                {editedSkills.map((sk) => (
                  <span key={sk} className="badge badge-success" style={{ gap: '0.35rem' }}>
                    {sk}
                    <button
                      type="button"
                      onClick={() => handleRemoveSkill(sk)}
                      aria-label={`Xóa ${sk}`}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'inherit',
                        cursor: 'pointer',
                        padding: 0,
                        display: 'inline-flex',
                      }}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
              {editedSkills.length < 5 ? (
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Nhập thêm kỹ năng..."
                    value={newSkillInput}
                    onChange={(e) => setNewSkillInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddSkill();
                      }
                    }}
                  />
                  <button type="button" className="btn btn-sm" onClick={handleAddSkill}>
                    <Plus size={14} /> Thêm
                  </button>
                </div>
              ) : (
                <div style={{ fontSize: '0.74rem', color: 'var(--warning)' }}>
                  Đã đủ 5 kỹ năng — bấm dấu × trên một kỹ năng nếu muốn thay bằng kỹ năng khác.
                </div>
              )}
            </div>
          ) : card.tool === 'save_competition' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <label
                  htmlFor={`reminder-${card.approval_id}`}
                  style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                >
                  <Calendar size={13} /> Chọn ngày muốn được nhắc hạn nộp
                </label>
                <input
                  id={`reminder-${card.approval_id}`}
                  type="date"
                  className="form-input"
                  min={todayDateStr}
                  max={deadlineDateStr || undefined}
                  value={editedReminderDate}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setEditedReminderDate(nextVal);
                    if (nextVal && nextVal < todayDateStr) {
                      setReminderError(
                        `Không thể đặt ngày nhắc hạn trong quá khứ. Hôm nay là ${todayDateStr}.`
                      );
                    } else if (deadlineDateStr && nextVal && nextVal > deadlineDateStr) {
                      setReminderError(
                        `Ngày nhắc hạn phải trước hoặc đúng hạn nộp (${deadlineDateStr}).`
                      );
                    } else {
                      setReminderError(null);
                    }
                  }}
                />
                {reminderError ? (
                  <div style={{ fontSize: '0.74rem', color: 'var(--danger)' }}>{reminderError}</div>
                ) : (
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    Chọn từ hôm nay ({todayDateStr}) đến hạn nộp ({deadlineDateStr || 'hạn chót'}).
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                <label
                  htmlFor={`note-${card.approval_id}`}
                  style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}
                >
                  Ghi chú cá nhân (không bắt buộc)
                </label>
                <input
                  id={`note-${card.approval_id}`}
                  type="text"
                  className="form-input"
                  placeholder="Ví dụ: Tìm thêm 1 bạn thiết kế slide trước tuần sau..."
                  value={editedNote}
                  onChange={(e) => setEditedNote(e.target.value)}
                />
              </div>
            </div>
          ) : card.tool === 'save_team_plan' && editedTasks.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                Chỉnh sửa trực tiếp tên việc, mô tả, người phụ trách và trọng số cho từng đầu mục:
              </div>
              {editedTasks.map((task, idx) => (
                <div
                  key={task.id ?? idx}
                  className="card-elevated"
                  style={{ padding: '0.65rem 0.75rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}
                >
                  <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto auto', gap: '0.45rem', alignItems: 'center' }}>
                    <span
                      className="badge badge-info"
                      style={{ fontSize: '0.7rem', fontFamily: 'monospace', padding: '0.16rem 0.42rem' }}
                    >
                      {task.id && /^T\d+$/i.test(task.id) ? task.id.toUpperCase() : `T${idx + 1}`}
                    </span>
                    <input
                      type="text"
                      className="form-input"
                      value={task.title}
                      placeholder="Tên đầu việc..."
                      onChange={(e) =>
                        setEditedTasks((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                        )
                      }
                    />
                    <select
                      className="form-select"
                      style={{ width: 'auto', minWidth: 120 }}
                      value={task.assignee_id}
                      onChange={(e) =>
                        setEditedTasks((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, assignee_id: e.target.value } : item))
                        )
                      }
                      aria-label="Người phụ trách"
                    >
                      {Object.entries(memberNames ?? { [task.assignee_id]: task.assignee_id }).map(([uid, uname]) => (
                        <option key={uid} value={uid}>
                          {uname}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      className="form-input"
                      style={{ width: 66 }}
                      value={task.weight}
                      title="Trọng số đầu việc"
                      onChange={(e) =>
                        setEditedTasks((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, weight: Number(e.target.value) || 1 } : item))
                        )
                      }
                    />
                  </div>
                  <textarea
                    rows={2}
                    className="form-textarea"
                    value={task.description}
                    placeholder="Mô tả chi tiết đầu việc..."
                    onChange={(e) =>
                      setEditedTasks((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, description: e.target.value } : item))
                      )
                    }
                  />
                </div>
              ))}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
              <label style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                Ghi chú bổ sung (không bắt buộc)
              </label>
              <input
                type="text"
                className="form-input"
                placeholder="Nhập nội dung bạn muốn điều chỉnh..."
                value={editedNote}
                onChange={(e) => setEditedNote(e.target.value)}
              />
            </div>
          )}
        </div>
      ) : null}

      {card.tool === 'add_contribution_to_profile' ? (
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            fontSize: '0.8rem',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={shareInMatching}
            disabled={disabled}
            onChange={(e) => setShareInMatching(e.target.checked)}
            style={{ accentColor: 'var(--accent)', width: 15, height: 15 }}
          />
          <span>
            Cho phép hiển thị tóm tắt đóng góp (chỉ số việc &amp; số cuộc thi, không dùng để xếp hạng) khi ghép nhóm sau này
          </span>
        </label>
      ) : null}

      {/* Action Buttons: Approve / Edit / Reject */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', justifyContent: 'flex-end' }}>
        <button
          type="button"
          className="btn btn-danger btn-sm"
          disabled={disabled}
          onClick={() => void onDecide(card.approval_id, 'reject', null)}
        >
          <X size={14} /> Từ chối
        </button>
        {canEdit ? (
          <button
            type="button"
            className="btn btn-sm"
            disabled={disabled}
            onClick={() => setIsEditing((prev) => !prev)}
          >
            <Edit3 size={14} /> {isEditing ? 'Đóng sửa' : 'Chỉnh sửa'}
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-success btn-sm"
          disabled={disabled || (card.tool === 'save_competition' && isEditing && Boolean(reminderError))}
          onClick={() => void handleApprove()}
        >
          <Check size={14} />{' '}
          {!canEdit
            ? 'Đồng ý & Xác nhận'
            : isEditing
            ? 'Lưu bản đã sửa'
            : 'Đồng ý & Lưu'}
        </button>
      </div>
    </div>
  );
}
