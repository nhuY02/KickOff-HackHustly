import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Award,
  Bot,
  CheckCircle2,
  ClipboardList,
  Copy,
  FileDown,
  FileText,
  FileUp,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type {
  ApprovalDecision,
  Competition,
  Profile,
  Run,
  Team,
  TeamChatMessage,
  TeamQueueState,
  TeamTaskStatus,
} from '../types';
import { exportTeamEvidencePdf } from '../utils/exportContributionPdf';
import { ApprovalCardView } from './ApprovalCardView';
import { SourceBadge } from './SourceBadge';

interface TemplateWorkspaceViewProps {
  tabLabel: string;
  profile: Profile;
  competitions: Competition[];
  team: Team | null;
  teams?: Team[];
  onSelectTeam?: (team: Team) => void;
  queueState?: TeamQueueState;
  progressRuns: { text: string; run: Run }[];
  busy: boolean;
  pendingMessage?: string | null;
  streamStatusText?: string | null;
  error: string | null;
  onClearError?: () => void;
  onJoinQueue?: (contestId: string) => Promise<void>;
  onCancelQueue?: () => Promise<void>;
  onRespondQueue?: (matchId: string, accept: boolean) => Promise<void>;
  onCreateTeam: (contestId: string) => Promise<void>;
  onInviteMember: (teamId: string, userId: string) => Promise<void>;
  onToggleMyCvConsent: (teamId: string, consent: boolean) => Promise<void>;
  onUploadMyCv: (teamId: string, file: File) => Promise<void>;
  onUploadMemberCv: (teamId: string, userId: string, file: File) => Promise<void>;
  onSetTeamTopic: (teamId: string, title: string, summary: string) => Promise<void>;
  onSummarizeDiscussion?: (teamId: string, feedback?: string) => Promise<void>;
  onGeneratePlan?: (teamId: string) => Promise<void>;
  onElectLeader?: (teamId: string, candidateId: string) => Promise<void>;
  onUploadTopicFile: (teamId: string, file: File) => Promise<void>;
  onSendGroupChat: (teamId: string, text: string) => Promise<void>;
  onStopGroupChat?: () => void;
  onAskAgent: (prompt: string) => Promise<void>;
  onSendProgressMessage: (teamId: string, text: string) => Promise<void>;
  onDecideApproval: (
    approvalId: string,
    decision: ApprovalDecision,
    edited: unknown | null
  ) => Promise<void>;
  onSubmitTeamWork: (teamId: string, submissionLink: string) => Promise<void>;
  onLeaveWorkspaceTeam?: (teamId: string) => Promise<void>;
  onRefreshTeam?: () => Promise<void>;
}

const DEMO_INVITE_CANDIDATES: { id: string; canonicalId: string; label: string }[] = [
  { id: 'it', canonicalId: 'minh', label: 'Nguyễn Quang Minh (Hồ sơ mẫu IT)' },
  { id: 'marketing', canonicalId: 'lan', label: 'Trần Phương Lan (Hồ sơ mẫu Marketing)' },
  { id: 'newbie', canonicalId: 'newbie', label: 'Lê Minh An (Hồ sơ mẫu Người mới)' },
];

const TEAM_STATUS_LABELS: Record<Team['status'], string> = {
  forming: 'Đang ghép nhóm',
  working: 'Đang thực hiện',
  submitted: 'Đã nộp bài',
  finalized: 'Đã chốt đóng góp',
};

const TASK_STATUS_META: Record<TeamTaskStatus, { label: string; cls: string }> = {
  todo: { label: 'Chưa làm', cls: 'badge-neutral' },
  pending_done: { label: 'Đã tích · Chờ duyệt', cls: 'badge-warn' },
  done: { label: 'Đã hoàn thành', cls: 'badge-success' },
};

const CATEGORY_BADGE: Record<
  TeamChatMessage['category'],
  { label: string; cls: string }
> = {
  noise: { label: 'Trò chuyện thường (đã lọc)', cls: 'badge-neutral' },
  topic: { label: 'Nội dung đề tài', cls: 'badge-info' },
  progress: { label: 'Báo cáo tiến độ', cls: 'badge-success' },
  plan: { label: 'Phân công & Kế hoạch', cls: 'badge-warn' },
};

function renderSimpleBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith('**') && p.endsWith('**') ? (
      <strong key={i}>{p.slice(2, -2)}</strong>
    ) : (
      <span key={i}>{p}</span>
    )
  );
}

export function TemplateWorkspaceView({
  tabLabel,
  profile,
  competitions,
  team,
  teams = [],
  onSelectTeam,
  queueState,
  busy,
  pendingMessage,
  streamStatusText,
  error,
  onClearError,
  onJoinQueue,
  onCancelQueue,
  onRespondQueue,
  onCreateTeam,
  onInviteMember,
  onToggleMyCvConsent,
  onUploadMyCv,
  onSetTeamTopic,
  onSummarizeDiscussion,
  onGeneratePlan,
  onElectLeader,
  onUploadTopicFile,
  onSendGroupChat,
  onDecideApproval,
  onSubmitTeamWork,
  onLeaveWorkspaceTeam,
  onRefreshTeam,
}: TemplateWorkspaceViewProps) {
  const [selectedContestId, setSelectedContestId] = useState(competitions[0]?.id ?? 'c1');
  const [inviteUserId, setInviteUserId] = useState('marketing');
  const [customInviteId, setCustomInviteId] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [showTopicForm, setShowTopicForm] = useState(false);
  const [topicTitle, setTopicTitle] = useState('');
  const [topicSummary, setTopicSummary] = useState('');
  const [submissionLink, setSubmissionLink] = useState('');
  const [sidebarTab, setSidebarTab] = useState<'sheet' | 'members' | 'submit'>('sheet');
  const [showFinder, setShowFinder] = useState(false);
  const [localNotice, setLocalNotice] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showCheckInPrompt, setShowCheckInPrompt] = useState(false);
  const [checkInSnoozeTick, setCheckInSnoozeTick] = useState(0);
  const [planTriggered, setPlanTriggered] = useState(false);
  const [showReviseInput, setShowReviseInput] = useState(false);
  const [reviseFeedback, setReviseFeedback] = useState('');
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const chatFeedRef = useRef<HTMLDivElement | null>(null);

  const userMessageCount = (team?.chat_log ?? []).filter((m) => m.role === 'user').length;
  const pendingApprovalCount = team?.pending_approvals?.length ?? 0;

  useEffect(() => {
    setPlanTriggered(false);
    setShowFinder(false);
    setLocalNotice(null);
    setLocalError(null);
    setSubmissionLink('');
    setShowTopicForm(false);
    setShowReviseInput(false);
    setReviseFeedback('');
    setSidebarTab('sheet');
  }, [team?.id]);

  useEffect(() => {
    if (!localNotice) return;
    const t = window.setTimeout(() => setLocalNotice(null), 8000);
    return () => window.clearTimeout(t);
  }, [localNotice]);

  useEffect(() => {
    const el = chatFeedRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [team?.chat_log?.length, streamStatusText, pendingMessage, showCheckInPrompt, team?.topic_draft?.revision]);

  // Every 15 seconds while the team is still brainstorming (before locking topic / requesting plan / pending approvals), AI checks in gently
  useEffect(() => {
    const topicLocked = Boolean(team?.topic && team.topic.source === 'manual');
    if (
      !team ||
      team.status !== 'forming' ||
      team.tasks.length > 0 ||
      pendingApprovalCount > 0 ||
      Boolean(team.topic_draft) ||
      topicLocked ||
      planTriggered ||
      busy ||
      userMessageCount === 0
    ) {
      setShowCheckInPrompt(false);
      return;
    }
    setShowCheckInPrompt(false);
    const timer = window.setTimeout(() => {
      setShowCheckInPrompt(true);
    }, 15000);
    return () => window.clearTimeout(timer);
  }, [
    team?.id,
    team?.status,
    team?.tasks.length,
    pendingApprovalCount,
    team?.topic_draft,
    team?.topic?.source,
    planTriggered,
    busy,
    userMessageCount,
    checkInSnoozeTick,
  ]);

  if (!team || showFinder) {
    const qStatus = queueState?.status ?? 'idle';
    return (
      <section
        className="card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '1.15rem',
          maxWidth: 580,
          width: '100%',
          margin: '2.5rem auto',
          padding: '1.75rem 1.9rem',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
            <span className="badge badge-info">
              <Users size={12} /> Không gian làm việc nhóm · {tabLabel}
            </span>
            {team && showFinder ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setShowFinder(false)}
              >
                ← Quay lại nhóm {team.name}
              </button>
            ) : null}
          </div>
          <h1 style={{ margin: '0.15rem 0 0', fontSize: '1.35rem', fontWeight: 800, letterSpacing: '-0.02em' }}>
            Tìm đồng đội &amp; Ghép nhóm
          </h1>
          <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
            Chọn cuộc thi muốn tham gia để tìm đồng đội cùng chí hướng. Khi ghép cặp thành công, cả hai sẽ cùng xác nhận trước khi vào phòng làm việc chung.
          </p>
        </div>

        {teams.length > 0 ? (
          <div
            className="card-elevated"
            style={{ padding: '0.75rem 0.9rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}
          >
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent)' }}>
              Nhóm bạn đang tham gia ({teams.length}):
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              {teams.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`btn btn-sm ${team?.id === t.id ? 'btn-primary' : ''}`}
                  onClick={() => {
                    onSelectTeam?.(t);
                    setShowFinder(false);
                  }}
                >
                  {t.name} ({TEAM_STATUS_LABELS[t.status]})
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {error ? <div className="callout callout-danger">{error}</div> : null}

        {qStatus === 'searching' ? (
          <div
            className="card-elevated"
            style={{
              padding: '1.15rem 1.25rem',
              borderColor: 'var(--accent-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.85rem',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0, flex: 1 }}>
              <Loader2 size={20} className="spin" color="var(--accent)" style={{ flexShrink: 0 }} />
              <div>
                <strong style={{ fontSize: '0.94rem', color: 'var(--accent)' }}>
                  Đang tìm đồng đội cho {queueState?.contest_title ?? 'cuộc thi'}...
                </strong>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.18rem', lineHeight: 1.45 }}>
                  Khi có thành viên khác cùng chọn cuộc thi này, hệ thống sẽ ghép cặp và gửi thẻ xác nhận ngay lập tức.
                </div>
              </div>
            </div>
            {onCancelQueue ? (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={busy}
                onClick={() => void onCancelQueue()}
              >
                Hủy tìm
              </button>
            ) : null}
          </div>
        ) : qStatus === 'matched_pending' && queueState?.match_id ? (
          <div className="hitl-card" style={{ gap: '0.8rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '0.95rem', color: 'var(--warning)' }}>
                Đã tìm thấy đồng đội cho {queueState.contest_title}!
              </strong>
              <span className="badge badge-warn">Chờ cả 2 xác nhận</span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {(queueState.members ?? []).map((m) => (
                <div
                  key={m.user_id}
                  className="card-elevated"
                  style={{
                    padding: '0.65rem 0.85rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.6rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <strong style={{ fontSize: '0.88rem' }}>
                      {m.name} {m.is_me ? '(Bạn)' : ''}
                    </strong>
                    {m.skills.length > 0 ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.25rem' }}>
                        {m.skills.map((s) => (
                          <span key={s} className="badge badge-neutral">
                            {s}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <span className={`badge ${m.confirmed ? 'badge-success' : 'badge-warn'}`}>
                    {m.confirmed ? '✓ Đã xác nhận' : '⏳ Chờ xác nhận'}
                  </span>
                </div>
              ))}
            </div>

            <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              Khi xác nhận, AI cá nhân của bạn sẽ tự động gửi tóm tắt kỹ năng &amp; dự án (không gồm thông tin cá nhân nhạy cảm) vào phòng chat để AI nhóm phân công việc.
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', flexWrap: 'wrap' }}>
              {onRespondQueue ? (
                <>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={busy}
                    onClick={() => void onRespondQueue(queueState.match_id!, false)}
                  >
                    Từ chối
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-success"
                    disabled={busy || Boolean(queueState.i_confirmed)}
                    onClick={() => void onRespondQueue(queueState.match_id!, true)}
                  >
                    <CheckCircle2 size={14} />
                    {queueState.i_confirmed ? 'Đã xác nhận · Chờ đồng đội...' : 'Xác nhận ghép nhóm'}
                  </button>
                </>
              ) : null}
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              <span>Chọn cuộc thi</span>
              <select
                name="contest_id"
                className="form-select"
                style={{ width: '100%' }}
                value={selectedContestId}
                onChange={(e) => setSelectedContestId(e.target.value)}
                aria-label="Chọn cuộc thi để ghép nhóm"
              >
                {competitions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.65rem' }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ justifyContent: 'center', padding: '0.65rem 1rem' }}
                disabled={busy || !selectedContestId}
                onClick={() =>
                  void (onJoinQueue ? onJoinQueue(selectedContestId) : onCreateTeam(selectedContestId))
                }
              >
                {busy ? <Loader2 size={15} className="spin" /> : <Users size={15} />}
                Tìm đồng đội &amp; Ghép nhóm
              </button>
              <button
                type="button"
                className="btn"
                style={{ justifyContent: 'center', padding: '0.65rem 1rem' }}
                disabled={busy || !selectedContestId}
                onClick={() => void onCreateTeam(selectedContestId)}
              >
                <UserPlus size={15} />
                Tự lập nhóm &amp; mời bạn
              </button>
            </div>
          </div>
        )}
      </section>
    );
  }

  const meMember = team.members.find((m) => m.user_id === profile.id);
  const isLeader = meMember?.role === 'leader';

  const getMemberName = (userId: string) =>
    team.members.find((m) => m.user_id === userId)?.name ?? userId;

  const availableInvites = DEMO_INVITE_CANDIDATES.filter(
    (c) =>
      !team.members.some(
        (m) =>
          (m.user_id === c.id || m.user_id === c.canonicalId) &&
          m.invite_status !== 'pending'
      )
  );

  const handleInviteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const customTrimmed = customInviteId.trim();
    const targetId =
      customTrimmed ||
      (availableInvites.some((a) => a.id === inviteUserId)
        ? inviteUserId
        : availableInvites[0]?.id);
    if (!targetId) return;
    setLocalError(null);
    setLocalNotice(null);
    try {
      await onInviteMember(team.id, targetId);
      setCustomInviteId('');
      setLocalNotice('Đã gửi lời mời thành viên. Thành viên sẽ nhận thông báo realtime và có thể tự tải CV của mình lên.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không thể mời thêm thành viên.');
    }
  };

  const handleMyCvFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLocalError(null);
    setLocalNotice(null);
    try {
      await onUploadMyCv(team.id, file);
      setLocalNotice(`Bạn đã tải lên CV cá nhân "${file.name}" cho nhóm.`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không thể tải tệp CV của bạn.');
    } finally {
      e.target.value = '';
    }
  };

  const handleTopicFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLocalError(null);
    setLocalNotice(null);
    try {
      await onUploadTopicFile(team.id, file);
      setShowTopicForm(false);
      setLocalNotice(`Đã tải lên tệp đề tài "${file.name}".`);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không thể tải tệp đề tài.');
    } finally {
      e.target.value = '';
    }
  };

  const handleTopicSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!topicTitle.trim() || busy) return;
    setLocalError(null);
    setLocalNotice(null);
    try {
      await onSetTeamTopic(team.id, topicTitle.trim(), topicSummary.trim());
      setTopicTitle('');
      setTopicSummary('');
      setShowTopicForm(false);
      setLocalNotice('Đã lưu đề tài dự thi của nhóm.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không thể lưu đề tài.');
    }
  };

  const handleGroupChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    setLocalError(null);
    setChatInput('');
    void onSendGroupChat(team.id, trimmed).catch((err) => {
      setLocalError(err instanceof Error ? err.message : 'Không thể gửi tin nhắn nhóm.');
    });
  };

  const handleTeamSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = submissionLink.trim();
    if (!trimmed || busy) return;
    setLocalError(null);
    setLocalNotice(null);
    try {
      await onSubmitTeamWork(team.id, trimmed);
      setLocalNotice('Đã đánh dấu nhóm nộp bài thành công! Bạn có thể nhờ AI tính điểm đóng góp và xuất phiếu minh chứng.');
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không thể nộp bài.');
    }
  };

  const handleExportEvidence = () => {
    setLocalError(null);
    try {
      exportTeamEvidencePdf(team);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Không thể xuất file minh chứng.');
    }
  };

  const chatMessages = team.chat_log ?? [];
  const topicConfirmed = Boolean(
    team.topic && (team.topic.source === 'manual' || team.topic.source === 'upload')
  );

  return (
    <div className="teammate-shell">
      {/* Top Compact Workspace Bar (1 sleek strip) */}
      <section className="card" style={{ padding: '0.65rem 1rem', flexShrink: 0 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem' }}>
          <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
            {teams.length > 1 && onSelectTeam ? (
              <select
                className="form-select"
                style={{ width: 'auto', minWidth: 170, padding: '0.28rem 0.55rem', fontSize: '0.86rem', fontWeight: 700 }}
                aria-label="Đổi nhóm đang tham gia"
                title="Chuyển sang nhóm khác bạn đang tham gia"
                value={team.id}
                onChange={(e) => {
                  const chosen = teams.find((t) => t.id === e.target.value);
                  if (chosen) onSelectTeam(chosen);
                }}
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({TEAM_STATUS_LABELS[t.status]})
                  </option>
                ))}
              </select>
            ) : (
              <h1 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>{team.name}</h1>
            )}
            <span className="badge badge-success" style={{ flexShrink: 0 }}>{TEAM_STATUS_LABELS[team.status]}</span>
            <span className="badge badge-neutral" style={{ flexShrink: 0 }}>
              {isLeader ? 'Lead' : 'Thành viên'}
            </span>
            {topicConfirmed && team.topic ? (
              <span
                className="badge badge-info"
                title={team.topic.title}
                style={{ maxWidth: 230, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
              >
                <FileText size={11} style={{ flexShrink: 0 }} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{team.topic.title}</span>
              </span>
            ) : (
              <span className="badge badge-warn" style={{ flexShrink: 0 }}>Chưa chốt đề tài</span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0, marginLeft: 'auto', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ whiteSpace: 'nowrap' }}
              onClick={() => setShowFinder(true)}
              title="Tìm thêm đồng đội hoặc lập nhóm cho cuộc thi khác"
            >
              <UserPlus size={13} /> Tìm nhóm khác
            </button>
            {onRefreshTeam ? (
              <button
                type="button"
                className="btn btn-sm"
                style={{ whiteSpace: 'nowrap' }}
                disabled={busy}
                onClick={() => void onRefreshTeam()}
              >
                <RefreshCw size={13} /> Làm mới
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-sm"
              style={{ whiteSpace: 'nowrap' }}
              onClick={handleExportEvidence}
              title="Xuất phiếu minh chứng đóng góp nhóm (PDF A4)"
            >
              <FileDown size={14} /> Xuất PDF
            </button>
            {onLeaveWorkspaceTeam ? (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                style={{ whiteSpace: 'nowrap' }}
                disabled={busy}
                onClick={() => void onLeaveWorkspaceTeam(team.id)}
                title="Rời nhóm hiện tại để ghép nhóm khác"
              >
                Rời nhóm
              </button>
            ) : null}
          </div>
        </div>

        {queueState?.status === 'searching' ? (
          <div
            className="callout callout-info"
            style={{
              marginTop: '0.6rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.6rem',
              flexWrap: 'wrap',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <Loader2 size={14} className="spin" color="var(--accent)" />
              <span>
                Đang tìm đồng đội cho cuộc thi <strong>{queueState.contest_title ?? 'khác'}</strong>...
              </span>
            </span>
            {onCancelQueue ? (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={busy}
                onClick={() => void onCancelQueue()}
              >
                Hủy tìm
              </button>
            ) : null}
          </div>
        ) : queueState?.status === 'matched_pending' && queueState.match_id ? (
          <div
            className="hitl-card"
            style={{
              marginTop: '0.6rem',
              padding: '0.65rem 0.85rem',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.6rem',
            }}
          >
            <div style={{ fontSize: '0.82rem' }}>
              <strong style={{ color: 'var(--warning)' }}>
                Đã tìm thấy đồng đội cho {queueState.contest_title}!
              </strong>{' '}
              <span style={{ color: 'var(--text-secondary)' }}>
                ({(queueState.members ?? []).filter((m) => !m.is_me).map((m) => m.name).join(', ')})
              </span>
            </div>
            {onRespondQueue ? (
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button
                  type="button"
                  className="btn btn-sm btn-danger"
                  disabled={busy}
                  onClick={() => void onRespondQueue(queueState.match_id!, false)}
                >
                  Từ chối
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-success"
                  disabled={busy || queueState.i_confirmed}
                  onClick={() => void onRespondQueue(queueState.match_id!, true)}
                >
                  {queueState.i_confirmed ? 'Đã xác nhận · Chờ đối phương' : 'Xác nhận ghép nhóm'}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {localNotice ? (
          <div
            className="callout callout-success"
            style={{
              marginTop: '0.6rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.6rem',
            }}
          >
            <span>{localNotice}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '0.15rem', flexShrink: 0 }}
              aria-label="Đóng thông báo"
              onClick={() => setLocalNotice(null)}
            >
              <X size={14} />
            </button>
          </div>
        ) : null}
        {error || localError ? (
          <div
            className="callout callout-danger"
            style={{
              marginTop: '0.6rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.6rem',
            }}
          >
            <span>{error || localError}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '0.15rem', flexShrink: 0 }}
              aria-label="Đóng thông báo lỗi"
              onClick={() => {
                setLocalError(null);
                onClearError?.();
              }}
            >
              <X size={14} />
            </button>
          </div>
        ) : null}
      </section>

      {/* Main 2-Column Chat-First Workspace (~75% Chat, compact 310px Sidebar, zero outer page scroll) */}
      <div className="teammate-workspace-grid">
        {/* LEFT (Primary, ~75% width): Spacious Group Chat + AI Facilitator + Inline HITL Approvals */}
        <section className="card teammate-chat-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <MessageSquare size={18} color="var(--accent)" />
              <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 800 }}>
                Phòng chat nhóm
              </h2>
            </div>
            <span className="badge badge-neutral">
              <Bot size={11} /> AI chạy ngầm lọc ý chính &amp; tổng hợp
            </span>
          </div>

          {/* Leader Election Card (shown right after matching until team elects 1 Lead) */}
          {team.leader_elected === false && onElectLeader ? (
            <div className="hitl-card" style={{ gap: '0.55rem', padding: '0.75rem 0.9rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.86rem', color: 'var(--warning)' }}>
                  Nhóm mình chưa bầu Trưởng nhóm (Lead)
                </strong>
                <span className="badge badge-warn">
                  Đã bỏ phiếu: {Object.keys(team.leader_votes ?? {}).length}/{team.members.length}
                </span>
              </div>
              <div style={{ fontSize: '0.79rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                Hãy chọn 1 bạn làm Trưởng nhóm để đại diện chốt đề tài, lập kế hoạch và nộp bài (chỉ cần 1 người bấm chốt).
              </div>
              {team.leader_vote_note ? (
                <div style={{ fontSize: '0.78rem', color: 'var(--warning)' }}>{team.leader_vote_note}</div>
              ) : null}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                {team.members.map((m) => {
                  const myVote = (team.leader_votes ?? {})[profile.id];
                  const voteCount = Object.values(team.leader_votes ?? {}).filter((v) => v === m.user_id).length;
                  const selected = myVote === m.user_id;
                  return (
                    <button
                      key={m.user_id}
                      type="button"
                      className={`btn btn-sm ${selected ? 'btn-primary' : ''}`}
                      disabled={busy}
                      onClick={() => void onElectLeader(team.id, m.user_id)}
                    >
                      {selected ? '✓ ' : ''}Bầu {m.name ?? m.user_id} làm Lead{voteCount > 0 ? ` (${voteCount})` : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Inline Topic Input Form (when toggled) */}
          {showTopicForm ? (
            <form
              onSubmit={(e) => void handleTopicSubmit(e)}
              className="card-elevated"
              style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', borderColor: 'var(--accent-border)' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '0.86rem', color: 'var(--accent)' }}>
                  Nhập hoặc tải lên tệp đề tài của nhóm
                </strong>
                <label className="btn btn-sm" style={{ cursor: 'pointer' }}>
                  <FileUp size={13} /> Tải file đề tài (.pdf, .txt, .md)
                  <input
                    type="file"
                    accept=".pdf,.txt,.md"
                    disabled={busy}
                    onChange={(e) => void handleTopicFileChange(e)}
                    style={{ display: 'none' }}
                  />
                </label>
              </div>
              <input
                type="text"
                className="form-input"
                placeholder="Tên đề tài (ví dụ: Nền tảng AI hỗ trợ ôn thi đại học cho học sinh vùng xa)"
                value={topicTitle}
                onChange={(e) => setTopicTitle(e.target.value)}
                disabled={busy}
              />
              <textarea
                className="form-textarea"
                rows={2}
                placeholder="Mô tả ngắn mục tiêu, tính năng chính hoặc phạm vi sản phẩm (không bắt buộc)..."
                value={topicSummary}
                onChange={(e) => setTopicSummary(e.target.value)}
                disabled={busy}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem' }}>
                <button type="button" className="btn btn-sm" onClick={() => setShowTopicForm(false)}>
                  Đóng
                </button>
                <button type="submit" className="btn btn-sm btn-primary" disabled={busy || !topicTitle.trim()}>
                  Lưu đề tài
                </button>
              </div>
            </form>
          ) : null}

          {/* Chat Feed (human-to-human member chat; AI runs silently in background) */}
          <div ref={chatFeedRef} className="teammate-chat-feed">
            {chatMessages.length === 0 ? (
              <div
                style={{
                  margin: 'auto',
                  maxWidth: 460,
                  textAlign: 'center',
                  padding: '1.25rem',
                  color: 'var(--text-secondary)',
                  fontSize: '0.84rem',
                  lineHeight: 1.55,
                }}
              >
                <div style={{ fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.3rem' }}>
                  Phòng chat nhóm {team.name} đã sẵn sàng
                </div>
                Các thành viên hãy trò chuyện &amp; thảo luận đề tài tự nhiên tại đây. Trợ lý AI chạy ngầm sẽ tự bỏ qua tin tán gẫu, tổng hợp đề tài, gợi ý công nghệ và lập bảng phân công ở cột bên phải.
              </div>
            ) : null}

            {/* Persisted Group Chat Messages */}
            {chatMessages.map((msg) => {
              const isMe = msg.role === 'user' && msg.sender_id === profile.id;
              const isAssistant = msg.role === 'assistant';
              const badge = CATEGORY_BADGE[msg.category];
              return (
                <div
                  key={msg.id}
                  style={{
                    alignSelf: isMe ? 'flex-end' : 'flex-start',
                    maxWidth: '90%',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.25rem',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem',
                      flexWrap: 'wrap',
                      justifyContent: isMe ? 'flex-end' : 'flex-start',
                      fontSize: '0.73rem',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <strong style={{ color: isAssistant ? 'var(--accent)' : 'var(--text-secondary)' }}>
                      {msg.sender_name || (isAssistant ? 'Hustly AI Agent' : msg.sender_id)}
                    </strong>
                    {!isAssistant && badge ? (
                      <span className={`badge ${badge.cls}`} title={msg.reason}>
                        {badge.label}
                      </span>
                    ) : null}
                  </div>
                  <div
                    style={{
                      padding: '0.6rem 0.85rem',
                      borderRadius: 'var(--radius-md)',
                      background: isMe
                        ? 'var(--accent)'
                        : isAssistant
                        ? 'var(--surface)'
                        : 'var(--surface-raised)',
                      border: isMe ? 'none' : '1px solid var(--border)',
                      color: isMe ? 'var(--accent-text)' : 'var(--text)',
                      fontSize: '0.84rem',
                      lineHeight: 1.5,
                      whiteSpace: 'pre-wrap',
                      fontWeight: isMe ? 600 : 400,
                      opacity: !isAssistant && msg.category === 'noise' ? 0.72 : 1,
                    }}
                  >
                    {renderSimpleBold(msg.text)}
                  </div>
                </div>
              );
            })}

            {/* Instant optimistic bubble (auto-hidden as soon as WebSocket delivers the saved message) */}
            {pendingMessage &&
            chatMessages[chatMessages.length - 1]?.text !== pendingMessage ? (
              <div
                style={{
                  alignSelf: 'flex-end',
                  maxWidth: '90%',
                  padding: '0.6rem 0.85rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--accent)',
                  color: 'var(--accent-text)',
                  fontWeight: 600,
                  fontSize: '0.84rem',
                }}
              >
                {pendingMessage}
              </div>
            ) : null}

            {/* Live 1-line Agent Status inside Group Chat (vanishes automatically when done) */}
            {streamStatusText ? (
              <div
                key={streamStatusText}
                role="status"
                aria-live="polite"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  padding: '0.35rem 0.65rem',
                  borderRadius: '999px',
                  background: 'var(--accent-subtle)',
                  border: '1px solid var(--accent-border)',
                  alignSelf: 'flex-start',
                  maxWidth: '100%',
                  fontSize: '0.8rem',
                  fontWeight: 500,
                  color: 'var(--accent)',
                }}
              >
                <Loader2 size={13} className="spin" color="var(--accent)" style={{ flexShrink: 0 }} />
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {streamStatusText}
                </span>
              </div>
            ) : null}

            {/* 15-Second AI Check-in Prompt (only Leader represents the team to trigger synthesis & save tokens) */}
            {isLeader && showCheckInPrompt && !team.topic_draft && onSummarizeDiscussion ? (
              <div
                className="callout callout-info"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.55rem',
                  marginTop: '0.2rem',
                  borderColor: 'var(--accent-border)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', fontWeight: 700, color: 'var(--accent)' }}>
                  <Bot size={14} /> Trợ lý AI hỏi thăm nhóm
                </div>
                <div style={{ fontSize: '0.82rem', lineHeight: 1.45 }}>
                  Các bạn đã bàn bạc xong chưa? Mình sẽ tổng hợp lại đề tài và đề xuất công nghệ từ cuộc thảo luận để cả nhóm xem qua rồi chốt nhé!
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    disabled={busy}
                    onClick={() => {
                      setShowCheckInPrompt(false);
                      void onSummarizeDiscussion(team.id, '');
                    }}
                  >
                    <MessageSquare size={13} /> Đã xong — AI tổng hợp ngay
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={busy}
                    onClick={() => {
                      setShowCheckInPrompt(false);
                      setCheckInSnoozeTick((t) => t + 1);
                    }}
                  >
                    Chưa, để nhóm bàn thêm (15s nữa hỏi lại)
                  </button>
                </div>
              </div>
            ) : null}

            {/* AI Synthesized Topic & Tech Stack Review Card (Step 1: Review Topic + Tech Stack -> Step 2: Plan Tasks) */}
            {team.topic_draft ? (
              <div className="hitl-card" style={{ gap: '0.65rem', marginTop: '0.2rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                  <strong style={{ fontSize: '0.88rem', color: 'var(--warning)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <MessageSquare size={14} /> Bước 1 · Đề tài &amp; Gợi ý Tech Stack (Bản #{team.topic_draft.revision})
                  </strong>
                  <span className="badge badge-warn">Xem &amp; Chốt trước khi chia việc</span>
                </div>
                <div style={{ fontSize: '0.83rem', lineHeight: 1.5, display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                  <div>
                    <strong style={{ color: 'var(--text-secondary)' }}>Đề tài nhóm:</strong>{' '}
                    <strong style={{ color: 'var(--text-primary)' }}>{team.topic_draft.title}</strong>
                  </div>
                  {team.topic_draft.summary ? (
                    <div style={{ color: 'var(--text-secondary)' }}>
                      <strong style={{ color: 'var(--text-secondary)' }}>Phạm vi &amp; mục tiêu:</strong>{' '}
                      {team.topic_draft.summary}
                    </div>
                  ) : null}
                  {team.topic_draft.suggested_tech.length > 0 ? (
                    <div>
                      <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--accent)', marginBottom: '0.25rem' }}>
                        Gợi ý công nghệ / Tech Stack phù hợp với nhóm:
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                        {team.topic_draft.suggested_tech.map((tech) => (
                          <span key={tech} className="badge badge-info">
                            {tech}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                {isLeader ? (
                  <>
                    {showReviseInput && onSummarizeDiscussion ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!reviseFeedback.trim() || busy) return;
                          const fb = reviseFeedback.trim();
                          setReviseFeedback('');
                          setShowReviseInput(false);
                          void onSummarizeDiscussion(team.id, fb);
                        }}
                        style={{ display: 'flex', gap: '0.4rem' }}
                      >
                        <input
                          type="text"
                          className="form-input"
                          placeholder="Nhập điểm bạn muốn AI sửa (vd: Đổi sang Next.js, thêm tính năng chấm điểm tự động)..."
                          value={reviseFeedback}
                          onChange={(e) => setReviseFeedback(e.target.value)}
                          disabled={busy}
                        />
                        <button type="submit" className="btn btn-sm btn-primary" disabled={busy || !reviseFeedback.trim()}>
                          Sửa lại
                        </button>
                      </form>
                    ) : null}

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => setShowReviseInput((v) => !v)}
                      >
                        Chưa OK — Yêu cầu sửa
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-success"
                        disabled={busy}
                        onClick={async () => {
                          const d = team.topic_draft!;
                          setPlanTriggered(true);
                          setShowCheckInPrompt(false);
                          setShowReviseInput(false);
                          await onSetTeamTopic(team.id, d.title, d.summary);
                          if (onGeneratePlan) {
                            await onGeneratePlan(team.id);
                          }
                        }}
                      >
                        <CheckCircle2 size={14} /> OK — Chốt đề tài &amp; Chia việc (Bước 2)
                      </button>
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    Trưởng nhóm sẽ đại diện bấm chốt đề tài &amp; lên kế hoạch cho cả nhóm (bạn có thể nhắn góp ý trực tiếp trong khung chat).
                  </div>
                )}
              </div>
            ) : null}

            {/* Cross-Session Pending HITL Approvals right inside the Chat Stream */}
            {team.pending_approvals && team.pending_approvals.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.25rem' }}>
                {team.pending_approvals.map((card) => (
                  <ApprovalCardView
                    key={card.approval_id}
                    card={card}
                    disabled={busy}
                    memberNames={Object.fromEntries(team.members.map((m) => [m.user_id, m.name ?? m.user_id]))}
                    onDecide={onDecideApproval}
                  />
                ))}
              </div>
            ) : null}
          </div>

          {/* Chat Quick Actions Toolbar (Lead CV Upload + Topic Upload + AI Plan) */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.55rem 0.7rem',
              borderRadius: '10px',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-light)',
            }}
          >
            <label
              className="btn btn-sm"
              style={{ cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.5 : 1 }}
              title="Tự tải tệp CV của bạn lên cho AI phân tích và chia việc"
            >
              <FileUp size={13} /> {meMember?.cv_uploaded ? 'Cập nhật CV của tôi' : 'Tải CV của tôi'}
              <input
                type="file"
                accept=".pdf,.txt,.md"
                disabled={busy}
                onChange={(e) => void handleMyCvFileChange(e)}
                style={{ display: 'none' }}
              />
            </label>

            <button
              type="button"
              className="btn btn-sm"
              disabled={busy || team.status === 'submitted' || team.status === 'finalized'}
              onClick={() => setShowTopicForm((prev) => !prev)}
            >
              <FileText size={13} /> {team.topic ? 'Sửa / Tải lại đề tài' : 'Nhập / Tải đề tài'}
            </button>

            {(() => {
              const topicConfirmed = Boolean(
                team.topic && (team.topic.source === 'manual' || team.topic.source === 'upload')
              );
              const isSubmitted = team.status === 'submitted' || team.status === 'finalized';
              return (
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  disabled={busy || !isLeader || isSubmitted}
                  title={
                    isSubmitted
                      ? 'Nhóm đã nộp bài — không thể thay đổi bảng phân công nữa'
                      : !isLeader
                      ? 'Trưởng nhóm (Lead) sẽ đại diện bấm tổng hợp và chia việc cho cả nhóm'
                      : topicConfirmed
                      ? 'AI đọc hồ sơ từng thành viên cùng đề tài & Tech Stack đã chốt để lập bảng công việc'
                      : 'Bước 1: AI tổng hợp đề tài và gợi ý Tech Stack từ đoạn chat thảo luận trước khi chia việc'
                  }
                  onClick={() => {
                    setShowCheckInPrompt(false);
                    if (!topicConfirmed && onSummarizeDiscussion) {
                      void onSummarizeDiscussion(team.id, '');
                    } else {
                      setPlanTriggered(true);
                      if (onGeneratePlan) {
                        void onGeneratePlan(team.id);
                      }
                    }
                  }}
                >
                  {busy ? <Loader2 size={13} className="spin" /> : <MessageSquare size={13} />}
                  {topicConfirmed ? 'AI đọc hồ sơ & chia việc' : 'AI tổng hợp đề tài & Tech Stack'}
                </button>
              );
            })()}
          </div>

          {/* Chat Input Composer (always unlocked for members — AI runs silently in background) */}
          <form onSubmit={handleGroupChatSubmit} style={{ display: 'flex', gap: '0.45rem' }}>
            <input
              ref={chatInputRef}
              type="text"
              className="form-input"
              placeholder="Nhắn tin thảo luận với thành viên trong nhóm..."
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
            />
            <button type="submit" className="btn btn-primary" disabled={!chatInput.trim()}>
              <Send size={15} />
              Gửi
            </button>
          </form>
        </section>

        {/* RIGHT (Compact 310px Sidebar with 3 tidy tabs: Bảng việc | Thành viên | Nộp bài) */}
        <aside className="card teammate-sidebar">
          <div className="teammate-sidebar-tabs" role="tablist" aria-label="Bảng thông tin nhóm">
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'sheet'}
              className={`teammate-sidebar-tab ${sidebarTab === 'sheet' ? 'active' : ''}`}
              onClick={() => setSidebarTab('sheet')}
            >
              Việc ({team.tasks.filter((t) => t.status === 'done').length}/{team.tasks.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'members'}
              className={`teammate-sidebar-tab ${sidebarTab === 'members' ? 'active' : ''}`}
              onClick={() => setSidebarTab('members')}
            >
              Nhóm ({team.members.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sidebarTab === 'submit'}
              className={`teammate-sidebar-tab ${sidebarTab === 'submit' ? 'active' : ''}`}
              onClick={() => setSidebarTab('submit')}
            >
              Nộp &amp; Điểm
            </button>
          </div>

          {/* TAB 1: Silent AI Summary (Topic + Tech Stack) + Task Sheet */}
          {sidebarTab === 'sheet' ? (
            <div className="teammate-sidebar-body">
              {/* Background AI Topic & Tech Stack Summary */}
              <div
                className="card-elevated"
                style={{ padding: '0.6rem 0.7rem', display: 'flex', flexDirection: 'column', gap: '0.45rem' }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                  <span style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                    {streamStatusText ? <Loader2 size={12} className="spin" /> : <MessageSquare size={12} />}
                    AI tổng hợp từ thảo luận
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem' }}
                    onClick={() => setShowTopicForm((v) => !v)}
                  >
                    {team.topic ? 'Sửa' : 'Nhập'}
                  </button>
                </div>
                {streamStatusText ? (
                  <div style={{ fontSize: '0.72rem', color: 'var(--accent)', lineHeight: 1.35 }}>
                    {streamStatusText}
                  </div>
                ) : null}
                <div style={{ fontSize: '0.78rem', lineHeight: 1.45 }}>
                  <strong style={{ color: 'var(--text-secondary)' }}>Đề tài:</strong>{' '}
                  {topicConfirmed && team.topic ? (
                    <span style={{ color: 'var(--text-primary)' }}>{team.topic.title}</span>
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>
                      {team.topic_draft
                        ? 'Đang chờ Trưởng nhóm duyệt trong khung chat'
                        : 'Chưa chốt — hãy thảo luận trong khung chat'}
                    </span>
                  )}
                </div>
                {topicConfirmed && team.suggested_tech && team.suggested_tech.length > 0 ? (
                  <div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                      Công nghệ đã thống nhất:
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.28rem' }}>
                      {team.suggested_tech.map((tech) => (
                        <span key={tech} className="badge badge-info" style={{ fontSize: '0.68rem' }}>
                          {tech}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
                {team.group_summary?.combined_skills && team.group_summary.combined_skills.length > 0 ? (
                  <div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '0.25rem' }}>
                      Năng lực nhóm (AI đã đọc từ hồ sơ):
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.28rem' }}>
                      {team.group_summary.combined_skills.slice(0, 6).map((s) => (
                        <span key={s} className="badge badge-neutral" style={{ fontSize: '0.68rem' }}>
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <ClipboardList size={15} color="var(--accent)" />
                  <h2 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 800 }}>
                    Bảng công việc (Sheet)
                  </h2>
                </div>
                {team.plan ? <span className="badge badge-success">Bản #{team.plan.version}</span> : null}
              </div>

              {team.analysis?.group ? (
                <div className="callout callout-info" style={{ flexDirection: 'column', gap: '0.2rem', fontSize: '0.74rem', padding: '0.55rem 0.65rem' }}>
                  <div>
                    <strong>Mạnh:</strong> {team.analysis.group.strengths.join(', ') || 'Chưa rõ'}
                  </div>
                  <div>
                    <strong>Thiếu:</strong> {team.analysis.group.missing.join(', ') || 'Đã phủ đủ'}
                  </div>
                </div>
              ) : null}

              {team.tasks.length === 0 ? (
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  Chưa có bảng công việc. Nhóm hãy nhập/thảo luận đề tài rồi bấm{' '}
                  <strong>AI đọc hồ sơ &amp; chia việc</strong> ở khung chat bên trái.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {team.tasks.map((task, idx) => {
                    const st = TASK_STATUS_META[task.status];
                    const taskCode = /^T\d+$/i.test(task.id) ? task.id.toUpperCase() : `T${idx + 1}`;
                    const checkGlyph =
                      task.status === 'done' || task.status === 'pending_done' ? '☑' : '☐';
                    const rowVariant =
                      task.status === 'done'
                        ? 'task-sheet-row--done'
                        : task.status === 'pending_done'
                        ? 'task-sheet-row--pending'
                        : '';
                    return (
                      <div key={task.id} className={`task-sheet-row ${rowVariant}`}>
                        <div className="task-sheet-row-top">
                          <div className="task-sheet-row-id-group">
                            <span
                              aria-label={st.label}
                              title={st.label}
                              style={{
                                fontSize: '0.96rem',
                                lineHeight: 1,
                                display: 'inline-flex',
                                alignItems: 'center',
                                color:
                                  task.status === 'done'
                                    ? 'var(--success)'
                                    : task.status === 'pending_done'
                                    ? 'var(--warning)'
                                    : 'var(--text-muted)',
                              }}
                            >
                              {checkGlyph}
                            </span>
                            <span
                              className="badge badge-info"
                              style={{
                                fontSize: '0.65rem',
                                fontFamily: 'monospace',
                                padding: '0.1rem 0.4rem',
                                letterSpacing: '0.03em',
                              }}
                            >
                              {taskCode}
                            </span>
                          </div>
                          <span
                            className={`badge ${st.cls}`}
                            style={{ fontSize: '0.66rem', whiteSpace: 'nowrap' }}
                          >
                            {st.label}
                          </span>
                        </div>
                        <div
                          className={`task-sheet-row-title ${
                            task.status === 'done' ? 'task-sheet-row-title--done' : ''
                          }`}
                        >
                          {task.title}
                        </div>
                        <div className="task-sheet-row-meta">
                          <span style={{ color: 'var(--text-secondary)', fontWeight: 600 }}>
                            {getMemberName(task.assignee_id)}
                          </span>
                          <span>Trọng số {task.weight}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', lineHeight: 1.45, borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
                {team.status === 'submitted' || team.status === 'finalized' ? (
                  <>Nhóm đã nộp bài — bảng công việc đã được khóa, không thể tích hoàn thành thêm đầu việc.</>
                ) : (
                  <>
                    Mẹo: Nhắn <em>&ldquo;Tôi đã xong T1&rdquo;</em> trong chat → AI tự tích đầu việc T1 trên bảng và gửi đồng đội xác nhận.
                  </>
                )}
              </div>
            </div>
          ) : null}

          {/* TAB 2: Compact Members & CV Consent */}
          {sidebarTab === 'members' ? (
            <div className="teammate-sidebar-body">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Users size={15} color="var(--accent)" />
                  <h2 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 800 }}>
                    Thành viên ({team.members.length})
                  </h2>
                </div>
                {profile.team_invite_id ? (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      void navigator.clipboard?.writeText(profile.team_invite_id ?? '');
                      setLocalNotice(`Đã sao chép mã mời phiên: ${profile.team_invite_id}`);
                    }}
                    title="Sao chép mã mời phiên của bạn để gửi cho trưởng nhóm"
                  >
                    <Copy size={12} /> Mã mời
                  </button>
                ) : null}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                {team.members.map((member) => {
                  const isMe = member.user_id === profile.id;
                  return (
                    <div
                      key={member.user_id}
                      className="card-elevated"
                      style={{ padding: '0.55rem 0.65rem', display: 'flex', flexDirection: 'column', gap: '0.35rem' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.82rem' }}>
                            {member.name ?? member.user_id} {isMe ? '(Bạn)' : ''}
                          </strong>
                          <span className={`badge ${member.role === 'leader' ? 'badge-info' : 'badge-neutral'}`} style={{ fontSize: '0.66rem' }}>
                            {member.role === 'leader' ? 'Lead' : 'TV'}
                          </span>
                          {member.invite_status === 'pending' ? (
                            <span className="badge badge-warn" style={{ fontSize: '0.66rem' }}>Chờ</span>
                          ) : null}
                        </div>
                        <span className={`badge ${member.cv_consent ? 'badge-success' : 'badge-warn'}`} style={{ fontSize: '0.66rem' }}>
                          <ShieldCheck size={10} />
                          {member.cv_consent ? 'CV: Bật' : 'CV: Tắt'}
                        </span>
                      </div>

                      {member.contribution_summary ? (
                        <div style={{ fontSize: '0.71rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.3rem', flexWrap: 'wrap' }}>
                          <SourceBadge source="team" />
                          <span>
                            {member.contribution_summary.tasks_done}/{member.contribution_summary.tasks_total} việc
                          </span>
                        </div>
                      ) : null}

                      {isMe ? (
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.74rem', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={member.cv_consent}
                            disabled={busy}
                            onChange={(e) => void onToggleMyCvConsent(team.id, e.target.checked)}
                            style={{ accentColor: 'var(--accent)', width: 13, height: 13 }}
                          />
                          <span>Cho phép AI đọc CV của tôi</span>
                        </label>
                      ) : isLeader && member.invite_status === 'pending' ? (
                        <div>
                          <button
                            type="button"
                            className="btn btn-sm"
                            disabled={busy}
                            onClick={() => void onInviteMember(team.id, member.user_id)}
                          >
                            <UserPlus size={12} /> Mời lại
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              {isLeader && team.status === 'forming' ? (
                <form
                  onSubmit={(e) => void handleInviteSubmit(e)}
                  style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-light)' }}
                >
                  {availableInvites.length > 0 ? (
                    <select
                      name="invite_user_id"
                      className="form-select"
                      value={
                        availableInvites.some((a) => a.id === inviteUserId)
                          ? inviteUserId
                          : availableInvites[0].id
                      }
                      onChange={(e) => setInviteUserId(e.target.value)}
                      aria-label="Chọn thành viên mẫu để mời"
                    >
                      {availableInvites.map((cand) => (
                        <option key={cand.id} value={cand.id}>
                          {cand.label}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <div style={{ display: 'flex', gap: '0.35rem' }}>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="Email hoặc mã mời phiên"
                      value={customInviteId}
                      onChange={(e) => setCustomInviteId(e.target.value)}
                      disabled={busy}
                    />
                    <button
                      type="submit"
                      className="btn btn-sm btn-primary"
                      disabled={busy || (!customInviteId.trim() && availableInvites.length === 0)}
                    >
                      <UserPlus size={13} /> Mời
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : null}

          {/* TAB 3: Submission, Contribution Score & Export Evidence PDF */}
          {sidebarTab === 'submit' ? (
            <div className="teammate-sidebar-body">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <Award size={15} color="var(--warning)" />
                  <h2 style={{ margin: 0, fontSize: '0.88rem', fontWeight: 800 }}>
                    Nộp bài &amp; Điểm đóng góp
                  </h2>
                </div>
                <SourceBadge source="team" />
              </div>

              {team.status !== 'submitted' && team.status !== 'finalized' ? (
                isLeader ? (
                  <form onSubmit={(e) => void handleTeamSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                    <input
                      type="url"
                      className="form-input"
                      placeholder="Dán link bài nộp (GitHub, Slide, Demo)..."
                      value={submissionLink}
                      disabled={busy}
                      onChange={(e) => setSubmissionLink(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="btn btn-sm btn-success"
                      disabled={busy || !submissionLink.trim()}
                    >
                      <CheckCircle2 size={14} /> Đánh dấu đã nộp bài
                    </button>
                  </form>
                ) : (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    Chờ trưởng nhóm nộp bài để tính điểm đóng góp.
                  </div>
                )
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                  <div className="callout callout-success" style={{ fontSize: '0.76rem' }}>
                    <div>
                      <strong>Đã nộp bài:</strong>{' '}
                      {team.submission_link ? (
                        <a href={team.submission_link} target="_blank" rel="noreferrer" style={{ color: '#6ee7b7', wordBreak: 'break-all' }}>
                          {team.submission_link}
                        </a>
                      ) : (
                        'Đã ghi nhận'
                      )}
                    </div>
                  </div>

                  {team.contributions.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      {team.contributions.map((c) => (
                        <div key={c.user_id} className="card-elevated" style={{ padding: '0.55rem 0.65rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <strong style={{ fontSize: '0.8rem' }}>{getMemberName(c.user_id)}</strong>
                            <span className="mono" style={{ fontWeight: 800, color: c.score !== null ? 'var(--success)' : 'var(--warning)' }}>
                              {c.score !== null ? `${c.score}/100` : 'Chưa đủ dữ liệu'}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)', marginTop: '0.12rem' }}>
                            Cơ sở: {c.basis.tasks_done}/{c.basis.tasks_total} việc đã duyệt
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    {isLeader ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={busy}
                        onClick={() =>
                          void onSendGroupChat(
                            team.id,
                            `Đề xuất điểm đóng góp cho từng thành viên trong nhóm ${team.name} để mọi người tự xác nhận.`
                          )
                        }
                      >
                        <MessageSquare size={13} /> Đề xuất điểm đóng góp
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={busy}
                      onClick={() =>
                        void onSendGroupChat(
                          team.id,
                          `Đề xuất đưa điểm đóng góp của mình trong nhóm ${team.name} vào hồ sơ và portfolio.`
                        )
                      }
                    >
                      <Award size={13} /> Đưa vào hồ sơ
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-success"
                      onClick={handleExportEvidence}
                    >
                      <FileDown size={13} /> Xuất file minh chứng (PDF)
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
