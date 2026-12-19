import { useEffect, useState, type FormEvent } from 'react';
import {
  Bookmark,
  Bot,
  History,
  Info,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Send,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { SKILL_LABELS } from '../api/mockAgentData';
import type {
  AnswerValue,
  ApprovalDecision,
  BehaviorType,
  ChatSessionRecord,
  Competition,
  Confidence,
  RecommendationCard,
  Run,
  TeamQueueState,
} from '../types';
import { ApprovalCardView } from './ApprovalCardView';
import { ModalDialog } from './ModalDialog';
import { SourceBadge } from './SourceBadge';

interface AgentDrawerProps {
  open: boolean;
  showFab?: boolean;
  contextTab?: 'home' | 'projects' | 'activities' | 'template';
  onOpenChange: (open: boolean) => void;
  runs: { prompt: string; run: Run }[];
  competitions: Competition[];
  busy: boolean;
  error: string | null;
  onSendPrompt: (message: string) => Promise<void>;
  onStopRun?: () => void;
  onAnswerQuestion: (runId: string, skillCode: string, answer: AnswerValue) => Promise<void>;
  onDecideApproval: (
    approvalId: string,
    decision: ApprovalDecision,
    edited: unknown | null
  ) => Promise<void>;
  onRecordBehavior: (competitionId: string, type: BehaviorType) => Promise<void>;
  onRequestTeamMatch: (competitionId: string) => Promise<void>;
  onCancelTeamMatch?: () => Promise<void>;
  onOpenTeammate?: (competitionId?: string) => void;
  queueState?: TeamQueueState;
  matchingCompIds: Set<string>;
  joinedCompIds: Set<string>;
  pendingPrompt?: string | null;
  streamStatusText: string | null;
  streamDraftText?: string;
  chatHistory: ChatSessionRecord[];
  onSelectHistory: (session: ChatSessionRecord) => void;
  onDeleteHistory: (sessionId: string) => void;
  onResetChat: () => void;
  onNavigateEvidence?: (tab: 'home' | 'projects' | 'activities', sectionId: string) => void;
}

const HOME_SUGGESTED_PROMPTS = [
  'Cuộc thi nào hợp với mình?',
  'Mình thiếu gì để thi HACK@HUSTLY AI Builder 2026?',
  'Viết case study cho cuộc mình vừa thi',
  'Lưu cuộc thi phù hợp nhất và đặt nhắc hạn',
];

const PROJECTS_SUGGESTED_PROMPTS = [
  'Viết case study cho cuộc mình vừa thi',
  'Cập nhật kỹ năng nổi bật lên hồ sơ của mình',
  'Cuộc thi nào hợp với mình tiếp theo?',
];

function formatBreakdownReason(reason: string): string {
  return reason
    .replace(/\borganizer\b/gi, 'BTC xác nhận')
    .replace(/\bgithub\b/gi, 'GitHub')
    .replace(/\bself\b/gi, 'Tự khai')
    .replace(/\bused_in_project\b/gi, 'Đã dùng trong dự án')
    .replace(/\bverified\b/gi, 'Đã xác thực')
    .replace(/\bmentioned\b/gi, 'Mới nêu trong hồ sơ')
    .replace(/\bunknown\b/gi, 'Chưa rõ');
}

const CONFIDENCE_LABELS: Record<Confidence, string> = {
  high: 'Cao',
  medium: 'Trung bình',
  low: 'Thấp',
};

const TOOL_LABELS: Record<string, string> = {
  get_profile: 'Đọc hồ sơ cá nhân',
  search_competitions: 'Tìm cuộc thi đang mở',
  get_competition: 'Xem thể lệ cuộc thi',
  read_cv: 'Đọc kỹ năng từ CV',
  analyze_github: 'Phân tích dự án GitHub',
  match_profile: 'Đối chiếu độ phù hợp',
  select_question: 'Chọn câu hỏi làm rõ',
  draft_case_study: 'Soạn & soát Case Study',
  update_profile: 'Cập nhật hồ sơ',
  publish_portfolio: 'Lưu vào Portfolio',
  save_competition: 'Lưu cuộc thi & nhắc hạn',
  get_team: 'Đọc thông tin nhóm',
  analyze_member: 'Phân tích thành viên',
  draft_team_plan: 'Lập kế hoạch & phân công',
  save_team_plan: 'Lưu kế hoạch nhóm',
  report_task_done: 'Đối chiếu tiến độ việc',
  propose_contribution: 'Tính điểm đóng góp',
  add_contribution_to_profile: 'Thêm đóng góp vào hồ sơ',
};

function renderFormattedText(text: string) {
  // Format raw ISO timestamps (e.g. 2027-01-11T23:59:00+07:00) into clean dd/mm/yyyy for non-tech readability
  const prettyDates = text.replace(
    /\b(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(?:[+-]\d{2}:\d{2}|Z)?\b/g,
    '$3/$2/$1'
  );
  const parts = prettyDates.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <span key={idx}>{part}</span>;
  });
}

function parseInteractiveOptions(rawText: string): {
  body: string;
  options: { label: string; reply: string; isOther?: boolean; primary?: boolean }[];
} {
  // Strip raw markdown pipe tables (| ... |) so ugly ASCII tables never clutter the chat card
  const withoutTables = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !/^\s*\|.*\|\s*$/.test(line))
    .join('\n');
  const normalized = withoutTables.replace(/\n{3,}/g, '\n\n').trim();
  const lines = normalized.split('\n');

  // Case 1: Scan from the BOTTOM for a trailing choice-bullet block (- ...) immediately after a question (?)
  // This ensures informational bullets earlier in the message (e.g. "- Năm học: ...") stay text while
  // trailing choice bullets ("- Lưu Backend Sprint...", "- Xác thực GitHub", "- Để sau") become clickable buttons!
  let endIdx = lines.length - 1;
  while (endIdx >= 0 && lines[endIdx].trim() === '') endIdx--;

  if (endIdx >= 0 && /^\s*[-•]\s+/.test(lines[endIdx])) {
    let startIdx = endIdx;
    while (startIdx > 0 && /^\s*[-•]\s+/.test(lines[startIdx - 1])) {
      startIdx--;
    }

    const bulletLines = lines.slice(startIdx, endIdx + 1);
    const beforeBullets = lines.slice(0, startIdx).filter((l) => l.trim() !== '');
    const lineBefore = beforeBullets[beforeBullets.length - 1] ?? '';
    const precededByQuestion = /\?\s*\*?\*?$/.test(lineBefore.trim());
    const cleanedBullets = bulletLines.map((line) =>
      line
        .replace(/^\s*[-•]\s+/, '')
        .replace(/\*\*/g, '')
        .split(/\s+[—–-]\s+/)[0]
        .trim()
    );
    const allShortChoices =
      cleanedBullets.length >= 2 &&
      cleanedBullets.length <= 4 &&
      cleanedBullets.every((b) => b.length > 0 && b.length <= 65 && !b.includes(':'));

    if (precededByQuestion && allShortChoices) {
      const bodyLines = lines.slice(0, startIdx);
      while (bodyLines.length > 0 && bodyLines[bodyLines.length - 1].trim() === '') {
        bodyLines.pop();
      }
      // Drop duplicate trailing question heading (even across blank lines) so only 1 question is shown
      const nonEmpty = bodyLines.filter((l) => l.trim() !== '');
      if (
        nonEmpty.length >= 2 &&
        /\?\s*\*?\*?$/.test(nonEmpty[nonEmpty.length - 1].trim()) &&
        /\?\s*\*?\*?$/.test(nonEmpty[nonEmpty.length - 2].trim())
      ) {
        const lastQuestion = nonEmpty[nonEmpty.length - 1];
        const dropIdx = bodyLines.lastIndexOf(lastQuestion);
        if (dropIdx !== -1) {
          bodyLines.splice(dropIdx, 1);
        }
      }

      const options = cleanedBullets.map((cleaned, idx) => {
        const isOther = /^(?:cuộc thi\s+)?khác$/i.test(cleaned);
        return {
          label: isOther ? 'Cuộc thi khác...' : cleaned,
          reply: cleaned,
          isOther,
          primary: !isOther && idx === 0,
        };
      });

      return {
        body: bodyLines.join('\n').replace(/\n{2,}/g, '\n\n').trim(),
        options,
      };
    }
  }

  // Case 2a: Student year question ("Bạn đang học năm mấy...?") -> quick Năm 1..4 buttons
  const lastSentence = normalized.split('\n').filter(Boolean).pop() ?? normalized;
  if (/\?/.test(lastSentence) && /(năm mấy|sinh viên năm|học năm)/i.test(lastSentence)) {
    return {
      body: normalized,
      options: [
        { label: 'Năm 1', reply: 'Mình là sinh viên năm 1' },
        { label: 'Năm 2', reply: 'Mình là sinh viên năm 2' },
        { label: 'Năm 3', reply: 'Mình là sinh viên năm 3' },
        { label: 'Năm 4', reply: 'Mình là sinh viên năm 4' },
      ],
    };
  }

  // Case 2b: Open-ended input questions (what/who/describe/link/role) -> NO buttons, let user type
  const isOpenEnded =
    /(là gì|đã làm gì|như thế nào|mô tả|nhập|gửi giúp|chia sẻ|vai trò|link|repo|kể thêm|tên cuộc thi)/i.test(
      lastSentence
    );
  if (isOpenEnded) {
    return { body: normalized, options: [] };
  }

  // Case 2c: Compound "A hoặc B" question -> NEVER show an ambiguous single "Có" button; split into clear action buttons
  if (/\?/.test(lastSentence) && /\b(hoặc|hay)\b/i.test(lastSentence)) {
    const actionOpts: { label: string; reply: string; isOther?: boolean; primary?: boolean }[] = [];
    if (/thể lệ|chi tiết|điều kiện/i.test(lastSentence)) {
      actionOpts.push({ label: 'Xem thể lệ chi tiết', reply: 'Cho mình xem thể lệ chi tiết cuộc thi này', primary: actionOpts.length === 0 });
    }
    if (/lưu|nhắc hạn|lịch nhắc/i.test(lastSentence)) {
      actionOpts.push({ label: 'Lưu & Đặt nhắc hạn', reply: 'Lưu cuộc thi này và đặt nhắc hạn nộp', primary: actionOpts.length === 0 });
    }
    if (/thiếu gì|cải thiện|tư vấn|chuẩn bị/i.test(lastSentence)) {
      actionOpts.push({ label: 'Tư vấn thêm', reply: 'Tư vấn thêm cho mình cần chuẩn bị gì', primary: actionOpts.length === 0 });
    }
    if (/case study|portfolio/i.test(lastSentence)) {
      actionOpts.push({ label: 'Viết Case Study', reply: 'Giúp mình viết Case Study cho cuộc thi này', primary: actionOpts.length === 0 });
    }
    if (/github|cv/i.test(lastSentence)) {
      actionOpts.push({ label: 'Phân tích CV / GitHub', reply: 'Đọc CV hoặc GitHub để bổ sung kỹ năng cho mình', primary: actionOpts.length === 0 });
    }
    if (actionOpts.length >= 2) {
      actionOpts.push({ label: 'Để sau', reply: 'Để sau, cảm ơn bạn' });
      return { body: normalized, options: actionOpts };
    }
    // Generic fallback for any other compound A-or-B question: let the user type instead of ambiguous Có/Không
    return { body: normalized, options: [] };
  }

  // Case 3: Single-intent Yes / No / Skip confirmation question -> render Có / Không / Bỏ qua buttons
  const isYesNoQuestion =
    /\?/.test(lastSentence) &&
    /(có phải|phải không|đúng không|có muốn|muốn mình|bạn có .* không|chưa\?|không\?)/i.test(
      lastSentence
    );
  if (isYesNoQuestion) {
    return {
      body: normalized,
      options: [
        { label: 'Có', reply: 'Có', primary: true },
        { label: 'Không', reply: 'Không' },
        { label: 'Bỏ qua', reply: 'Bỏ qua' },
      ],
    };
  }

  return { body: normalized, options: [] };
}

function InteractiveTextCard({
  text,
  isLatest,
  busy,
  suggestedCompetitions = [],
  onSelectReply,
}: {
  text: string;
  isLatest: boolean;
  busy: boolean;
  suggestedCompetitions?: Competition[];
  onSelectReply: (reply: string) => Promise<void>;
}) {
  const [showOtherInput, setShowOtherInput] = useState(false);
  const [otherValue, setOtherValue] = useState('');
  const { body, options: parsedOptions } = parseInteractiveOptions(text);

  // If the AI asks which competition to save/remind, offer clickable competition buttons directly!
  const asksWhichCompToSave =
    isLatest &&
    /\?/.test(text) &&
    /(?:lưu.*cuộc thi|cuộc thi nào|nhắc hạn|muốn lưu|chọn cuộc thi)/i.test(text);

  const mentionedComps = asksWhichCompToSave
    ? suggestedCompetitions.filter((c) => text.toLowerCase().includes(c.title.toLowerCase()))
    : [];
  const pickerComps = asksWhichCompToSave
    ? (mentionedComps.length > 0 ? mentionedComps : suggestedCompetitions).slice(0, 4)
    : [];

  const options =
    parsedOptions.length > 0
      ? parsedOptions
      : pickerComps.length > 0
      ? [
          ...pickerComps.map((c, idx) => ({
            label: `Lưu: ${c.title}`,
            reply: `Lưu cuộc thi ${c.title} và đặt nhắc hạn nộp`,
            primary: idx === 0,
            isOther: false,
          })),
          { label: 'Để sau', reply: 'Để sau, cảm ơn bạn', primary: false, isOther: false },
        ]
      : [];

  const handleOtherSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = otherValue.trim();
    if (!trimmed || busy) return;
    setShowOtherInput(false);
    setOtherValue('');
    await onSelectReply(`Cuộc thi khác: ${trimmed}`);
  };

  return (
    <div
      className="card-elevated"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.65rem',
        fontSize: '0.84rem',
        color: 'var(--text-primary)',
      }}
    >
      <div style={{ whiteSpace: 'pre-line', lineHeight: 1.55 }}>
        <StreamingText text={body} />
      </div>

      {options.length > 0 && isLatest ? (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.45rem',
            paddingTop: '0.55rem',
            borderTop: '1px solid var(--border-light)',
          }}
        >
          {(() => {
            const useStackedList = options.some((o) => o.label.length > 14);
            return (
              <div
                style={
                  useStackedList
                    ? { display: 'flex', flexDirection: 'column', gap: '0.4rem' }
                    : { display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }
                }
              >
                {options.map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    className={`btn btn-sm ${opt.primary ? 'btn-primary' : ''}`}
                    style={
                      useStackedList
                        ? {
                            width: '100%',
                            justifyContent: 'space-between',
                            textAlign: 'left',
                            padding: '0.5rem 0.75rem',
                            borderRadius: '9px',
                          }
                        : undefined
                    }
                    disabled={busy}
                    onClick={() => {
                      if (opt.isOther) {
                        setShowOtherInput(true);
                      } else {
                        void onSelectReply(opt.reply);
                      }
                    }}
                  >
                    <span>{opt.label}</span>
                    {useStackedList ? <span style={{ opacity: 0.7 }}>→</span> : null}
                  </button>
                ))}
              </div>
            );
          })()}

          {showOtherInput ? (
            <form onSubmit={(e) => void handleOtherSubmit(e)} style={{ display: 'flex', gap: '0.4rem' }}>
              <input
                type="text"
                className="form-input"
                placeholder="Nhập tên cuộc thi bạn vừa tham gia để AI tìm..."
                value={otherValue}
                autoFocus
                disabled={busy}
                onChange={(e) => setOtherValue(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-sm btn-primary"
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                disabled={busy || !otherValue.trim()}
              >
                Tìm &amp; Tiếp tục
              </button>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function StreamingText({ text }: { text: string }) {
  const [visibleLen, setVisibleLen] = useState(0);

  useEffect(() => {
    setVisibleLen(0);
    if (!text) return;
    const step = Math.max(2, Math.ceil(text.length / 26));
    const timer = window.setInterval(() => {
      setVisibleLen((prev) => {
        if (prev + step >= text.length) {
          window.clearInterval(timer);
          return text.length;
        }
        return prev + step;
      });
    }, 18);
    return () => window.clearInterval(timer);
  }, [text]);

  return <>{renderFormattedText(text.slice(0, visibleLen))}</>;
}
function RunStepsBar({ run }: { run: Run }) {
  if (run.status !== 'running') return null;
  const latestStep = run.steps[run.steps.length - 1];

  return (
    <div className="tool-stream-live" role="status" aria-live="polite">
      <Loader2 size={14} className="spin" color="var(--accent)" style={{ flexShrink: 0 }} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--accent)' }}>
          {latestStep ? `${TOOL_LABELS[latestStep.tool] ?? latestStep.tool}...` : 'Đang suy nghĩ và xử lý...'}
        </div>
        {latestStep ? (
          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {latestStep.summary}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function RecommendationCardView({
  card,
  title,
  feedback,
  isMatching,
  isJoined,
  onOpenBreakdown,
  onRecordBehavior,
  onRequestTeamMatch,
  onCancelTeamMatch,
  onOpenTeammate,
  matchQueueStatus,
  onSaveCompetition,
  onNavigateEvidence,
}: {
  card: RecommendationCard;
  title: string;
  feedback?: 'view' | 'dismiss';
  isMatching: boolean;
  isJoined: boolean;
  onOpenBreakdown: (card: RecommendationCard) => void;
  onRecordBehavior: (competitionId: string, type: BehaviorType) => Promise<void>;
  onRequestTeamMatch: (competitionId: string) => Promise<void>;
  onCancelTeamMatch?: () => Promise<void>;
  onOpenTeammate?: (competitionId?: string) => void;
  matchQueueStatus?: 'idle' | 'searching' | 'matched_pending' | 'confirmed';
  onSaveCompetition?: (competitionTitle: string) => Promise<void>;
  onNavigateEvidence?: (tab: 'home' | 'projects' | 'activities', sectionId: string) => void;
}) {
  const [showEvidence, setShowEvidence] = useState(false);

  const cleanSuggestions = card.suggestions
    .map((s) => s.replace(/\s*\(giả lập\)\.?/gi, '').trim())
    .filter((s) => s && s !== card.position_badge && s !== 'Thử thách');

  const roundedScore = card.score !== null ? Math.round(card.score) : null;
  const roundedReadiness = card.readiness !== null ? Math.round(card.readiness) : null;

  return (
    <div
      className="card-elevated"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.7rem',
        padding: '0.95rem 1rem',
      }}
    >
      {/* Header: Title + Status Pill */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '0.98rem', lineHeight: 1.3 }}>{title}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.3rem', flexWrap: 'wrap' }}>
            {!card.eligible ? (
              <span className="badge badge-danger">Không đủ điều kiện</span>
            ) : (
              <span style={{ fontSize: '0.73rem', color: 'var(--success)', fontWeight: 600 }}>
                ✓ Đủ điều kiện
              </span>
            )}
            <span style={{ color: 'var(--border-strong)', fontSize: '0.7rem' }}>·</span>
            <span style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>
              Tin cậy: <strong style={{ color: 'var(--text-primary)' }}>{CONFIDENCE_LABELS[card.confidence]}</strong>
            </span>
          </div>
        </div>

        {card.position_badge ? (
          <span
            className={`badge ${
              card.position_badge === 'Thử thách' ? 'badge-warn' : 'badge-info'
            }`}
            style={{ flexShrink: 0 }}
          >
            {card.position_badge}
          </span>
        ) : null}
      </div>

      {/* Balanced 2-column Metrics Bar */}
      {card.eligible ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            gap: '0.55rem',
          }}
        >
          <div
            style={{
              padding: '0.55rem 0.75rem',
              borderRadius: '10px',
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-light)',
            }}
          >
            <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              ĐỘ PHÙ HỢP
            </div>
            <div className="mono" style={{ fontWeight: 800, fontSize: '1.1rem', marginTop: '0.15rem' }}>
              {roundedScore !== null ? `${roundedScore}/100` : '—'}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenBreakdown(card)}
            title="Bấm để xem chi tiết điểm cộng và trừ"
            style={{
              textAlign: 'left',
              padding: '0.55rem 0.75rem',
              borderRadius: '10px',
              background: 'var(--accent-subtle)',
              border: '1px solid var(--accent-border)',
              cursor: 'pointer',
              color: 'inherit',
            }}
          >
            <div
              style={{
                fontSize: '0.68rem',
                color: 'var(--accent)',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span>ĐỘ SẴN SÀNG</span>
              <Info size={12} />
            </div>
            <div className="mono" style={{ fontWeight: 800, fontSize: '1.1rem', color: 'var(--accent)', marginTop: '0.15rem' }}>
              {roundedReadiness !== null ? `${roundedReadiness}%` : '—'}
            </div>
          </button>
        </div>
      ) : null}

      {/* Strengths / Missing / Suggestions */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.8rem' }}>
        {card.strengths.length > 0 ? (
          <div>
            <strong style={{ color: 'var(--success)' }}>Điểm mạnh:</strong>{' '}
            <span style={{ color: 'var(--text-primary)' }}>{card.strengths.join(', ')}</span>
          </div>
        ) : null}

        {card.missing.length > 0 ? (
          <div>
            <strong style={{ color: 'var(--warning)' }}>Cần bổ sung:</strong>{' '}
            <span style={{ color: 'var(--text-secondary)' }}>{card.missing.join(', ')}</span>
          </div>
        ) : null}

        {cleanSuggestions.length > 0 ? (
          <div style={{ color: 'var(--text-secondary)' }}>
            <strong style={{ color: 'var(--text-primary)' }}>Gợi ý:</strong> {cleanSuggestions[0]}
          </div>
        ) : null}

        {card.competitiveness_note ? (
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            Độ cạnh tranh: {card.competitiveness_note}
          </div>
        ) : null}
      </div>

      {/* Compact Collapsible Evidence Section */}
      {card.evidence.length > 0 ? (
        <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
          <button
            type="button"
            onClick={() => setShowEvidence((prev) => !prev)}
            style={{
              background: 'transparent',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              color: 'var(--accent)',
              fontSize: '0.76rem',
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
            }}
          >
            <span>{showEvidence ? '▾' : '▸'}</span>
            <span>Bằng chứng đối chiếu ({card.evidence.length})</span>
          </button>

          {showEvidence ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', marginTop: '0.45rem' }}>
              {card.evidence.map((ev, eIdx) => {
                const targetTab =
                  ev.target_tab ??
                  (ev.source === 'organizer'
                    ? 'activities'
                    : ev.source === 'github'
                    ? 'projects'
                    : 'home');
                const targetSection =
                  ev.target_section ??
                  (ev.source === 'organizer'
                    ? 'section-history'
                    : ev.source === 'github'
                    ? 'section-projects'
                    : 'section-profile-skills');
                const targetLabel =
                  ev.target_label
                    ? ev.target_label.replace(/^Xem ở\s+/i, '')
                    : ev.source === 'organizer'
                    ? 'Lịch sử thi đấu'
                    : ev.source === 'github'
                    ? 'Dự án & Portfolio'
                    : 'Hồ sơ kỹ năng';
                return (
                  <button
                    key={eIdx}
                    type="button"
                    className="evidence-link-card"
                    onClick={() => onNavigateEvidence?.(targetTab, targetSection)}
                    title={`Mở ${targetLabel}`}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.5rem',
                        width: '100%',
                      }}
                    >
                      <SourceBadge source={ev.source} />
                      {onNavigateEvidence ? (
                        <span className="evidence-link-pill">{targetLabel} ↗</span>
                      ) : null}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      “{ev.quote}”
                    </div>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Join & Team Matching + Save Reminder CTAs */}
      {card.eligible ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
            {isJoined ? (
              <button
                type="button"
                className="btn btn-sm btn-success"
                style={{ flex: '1 1 180px' }}
                onClick={() => onOpenTeammate?.(card.competition_id)}
              >
                <Users size={13} /> Đã vào nhóm · Mở phòng chat
              </button>
            ) : matchQueueStatus === 'matched_pending' ? (
              <button
                type="button"
                className="btn btn-sm btn-success"
                style={{ flex: '1 1 180px' }}
                onClick={() => onOpenTeammate?.(card.competition_id)}
              >
                <Users size={13} /> Đã tìm thấy đồng đội · Xác nhận ngay
              </button>
            ) : isMatching ? (
              <div style={{ flex: '1 1 200px', display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ flex: '1 1 135px' }}
                  onClick={() => onOpenTeammate?.(card.competition_id)}
                  title="Xem trạng thái hàng chờ ghép nhóm tại tab Teammate"
                >
                  <Loader2 size={13} className="spin" /> Đang tìm · Mở Teammate
                </button>
                {onCancelTeamMatch ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => void onCancelTeamMatch()}
                  >
                    Hủy
                  </button>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-primary"
                style={{ flex: '1 1 170px' }}
                onClick={() => void onRequestTeamMatch(card.competition_id)}
              >
                <Users size={13} /> Tham gia &amp; Tìm đội
              </button>
            )}
            {onSaveCompetition ? (
              <button
                type="button"
                className="btn btn-sm"
                style={{ flex: '0 1 auto' }}
                onClick={() => void onSaveCompetition(title)}
              >
                <Bookmark size={13} /> Lưu &amp; Nhắc hạn
              </button>
            ) : null}
          </div>
          {isMatching && !isJoined && matchQueueStatus !== 'matched_pending' ? (
            <div style={{ fontSize: '0.72rem', color: 'var(--accent)', lineHeight: 1.4 }}>
              Đang chờ người dùng khác cùng chọn cuộc thi này để ghép cặp 2 chiều. Mở tab <strong>Teammate</strong> để theo dõi trực tiếp hoặc tự lập nhóm mời bạn.
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Compact Behavior Feedback Footer */}
      {card.eligible ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.5rem',
            paddingTop: '0.5rem',
            borderTop: '1px solid var(--border-light)',
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
            {feedback === 'view'
              ? 'Đã ghi nhận quan tâm'
              : feedback === 'dismiss'
                ? 'Đã giảm ưu tiên loại này'
                : 'Phù hợp với bạn?'}
          </span>
          <div style={{ display: 'flex', gap: '0.35rem' }}>
            <button
              type="button"
              className={`btn btn-sm ${feedback === 'view' ? 'btn-primary' : ''}`}
              style={{ fontSize: '0.73rem', padding: '0.24rem 0.58rem' }}
              onClick={() => void onRecordBehavior(card.competition_id, 'view')}
            >
              <ThumbsUp size={12} /> Quan tâm
            </button>
            <button
              type="button"
              className={`btn btn-sm ${feedback === 'dismiss' ? 'btn-danger' : ''}`}
              style={{ fontSize: '0.73rem', padding: '0.24rem 0.58rem' }}
              onClick={() => void onRecordBehavior(card.competition_id, 'dismiss')}
            >
              <ThumbsDown size={12} /> Ít quan tâm
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function AgentDrawer({
  open,
  showFab = true,
  contextTab = 'home',
  onOpenChange,
  runs,
  competitions,
  busy,
  error,
  onSendPrompt,
  onStopRun,
  onAnswerQuestion,
  onDecideApproval,
  onRecordBehavior,
  onRequestTeamMatch,
  onCancelTeamMatch,
  onOpenTeammate,
  queueState,
  matchingCompIds,
  joinedCompIds,
  pendingPrompt,
  streamStatusText,
  streamDraftText = '',
  chatHistory,
  onSelectHistory,
  onDeleteHistory,
  onResetChat,
  onNavigateEvidence,
}: AgentDrawerProps) {
  const [input, setInput] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [breakdownCard, setBreakdownCard] = useState<RecommendationCard | null>(null);
  const [behaviorFeedback, setBehaviorFeedback] = useState<Record<string, 'view' | 'dismiss'>>({});

  const latestRun = runs[runs.length - 1]?.run;
  const needsAttention =
    latestRun?.status === 'waiting_approval' ||
    latestRun?.status === 'waiting_answer' ||
    latestRun?.status === 'running';

  const getCompTitle = (id: string) =>
    competitions.find((c) => c.id === id)?.title ?? id;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || busy) return;
    setInput('');
    await onSendPrompt(trimmed);
  };

  if (!open) {
    if (!showFab) return null;
    return (
      <button
        type="button"
        className="agent-fab"
        onClick={() => onOpenChange(true)}
        aria-label="Mở Hustly AI Agent"
      >
        <MessageSquare size={16} />
        <span>AI Agent</span>
        {needsAttention ? <span className="agent-pulse-dot" aria-hidden="true" /> : null}
      </button>
    );
  }

  return (
    <>
      {/* Subtle backdrop — user clicks × to close Assistant before switching main navigation tabs */}
      <div className="agent-backdrop" aria-hidden="true" />
      <aside className="agent-drawer" aria-label="Trợ lý Hustly AI Agent">
      {/* Header */}
      <div className="agent-drawer-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: 'var(--radius-sm)',
              background: 'var(--accent)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <Bot size={18} color="var(--accent-text)" />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 800, fontSize: '0.94rem', lineHeight: 1.2 }}>
              Hustly AI Agent
            </div>
            <div
              style={{
                fontSize: '0.73rem',
                color: 'var(--accent)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              Trợ lý thi đấu &amp; Portfolio
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0 }}>
          <button
            type="button"
            className={`btn btn-ghost btn-sm ${showHistory ? 'btn-primary' : ''}`}
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            onClick={() => setShowHistory((prev) => !prev)}
            title="Xem lịch sử trò chuyện"
            aria-label="Lịch sử chat"
          >
            <History size={14} />
            <span>Lịch sử{chatHistory.length > 0 ? ` (${chatHistory.length})` : ''}</span>
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            disabled={busy || (runs.length === 0 && !showHistory)}
            onClick={() => {
              setShowHistory(false);
              onResetChat();
            }}
            title="Lưu đoạn chat hiện tại vào lịch sử và tạo đoạn chat mới"
            aria-label="Tạo đoạn chat mới"
          >
            <MessageSquarePlus size={14} />
            <span>Chat mới</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Đóng trợ lý AI"
            title="Đóng trợ lý AI để chuyển trang"
            onClick={() => {
              setShowHistory(false);
              onOpenChange(false);
            }}
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* Body: Chat History Drawer OR Active Conversation */}
      <div className="agent-drawer-body">
        {showHistory ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <strong style={{ fontSize: '0.88rem' }}>Lịch sử trò chuyện ({chatHistory.length})</strong>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setShowHistory(false)}
              >
                Quay lại
              </button>
            </div>
            {chatHistory.length === 0 ? (
              <div className="card-elevated" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Chưa có cuộc trò chuyện cũ nào được lưu. Khi bạn bấm <strong>Chat mới</strong>, đoạn chat hiện tại sẽ tự động lưu vào đây để xem lại bất cứ lúc nào.
              </div>
            ) : (
              chatHistory.map((item) => (
                <div
                  key={item.id}
                  className="card-elevated"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                    padding: '0.7rem 0.85rem',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectHistory(item);
                      setShowHistory(false);
                    }}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      textAlign: 'left',
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      cursor: 'pointer',
                      color: 'inherit',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.2rem',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        fontWeight: 600,
                        fontSize: '0.84rem',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      <MessageSquare size={13} color="var(--accent)" style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.title}</span>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                      {item.runs.length} lượt trao đổi · {item.createdAt}
                    </div>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    aria-label="Xóa cuộc trò chuyện này"
                    onClick={() => onDeleteHistory(item.id)}
                  >
                    <Trash2 size={14} color="var(--danger)" />
                  </button>
                </div>
              ))
            )}
          </div>
        ) : (
          <>
        {runs.length === 0 && !busy ? (
          <div className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontSize: '0.9rem' }}>
              <MessageSquare size={16} color="var(--accent)" />
              <span>Bạn muốn trợ lý AI hỗ trợ điều gì?</span>
            </div>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Chọn nhanh một gợi ý bên dưới hoặc nhập yêu cầu của bạn:
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
              {(contextTab === 'projects' ? PROJECTS_SUGGESTED_PROMPTS : HOME_SUGGESTED_PROMPTS).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="prompt-chip"
                  disabled={busy}
                  onClick={() => void onSendPrompt(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {runs.map(({ prompt, run }, rIdx) => {
          const isLatestRun = rIdx === runs.length - 1;
          const recentRecIds = runs
            .slice(0, rIdx + 1)
            .flatMap((entry) =>
              entry.run.cards
                .filter((c): c is RecommendationCard => c.type === 'recommendation')
                .map((c) => c.competition_id)
            );
          const uniqueRecIds = Array.from(new Set(recentRecIds));
          const suggestedComps =
            uniqueRecIds.length > 0
              ? uniqueRecIds
                  .map((id) => competitions.find((c) => c.id === id))
                  .filter((c): c is Competition => Boolean(c))
              : competitions.slice(0, 4);
          return (
          <div
            key={`${run.id}-${rIdx}`}
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.65rem',
              paddingBottom: '0.85rem',
              borderBottom: '1px solid var(--border-light)',
            }}
          >
            {/* User Request Bubble */}
            <div
              style={{
                alignSelf: 'flex-end',
                maxWidth: '88%',
                padding: '0.55rem 0.85rem',
                borderRadius: 'var(--radius-md)',
                background: 'var(--accent)',
                color: 'var(--accent-text)',
                fontSize: '0.85rem',
                fontWeight: 600,
              }}
            >
              {prompt.replace(/\s*\(mã\s+[0-9a-f]{12,}\)/gi, '')}
            </div>

            {/* Compact Streaming / Collapsible Steps Bar (F3) */}
            <RunStepsBar run={run} />

            {/* Cards returned by Agent: show visual result cards FIRST, then text/question/approval at the BOTTOM right above the input box */}
            {(() => {
              const hasCaseStudy = run.cards.some((c) => c.type === 'case_study');
              const orderedCards = [
                ...run.cards.filter(
                  (c) =>
                    c.type === 'recommendation' ||
                    c.type === 'case_study' ||
                    c.type === 'team_analysis' ||
                    c.type === 'team_plan' ||
                    c.type === 'contribution'
                ),
                // Avoid showing a duplicate wall-of-text summary underneath a Case Study card.
                ...run.cards.filter((c) => {
                  if (c.type !== 'text') return false;
                  if (!hasCaseStudy) return true;
                  const txt = c.text.trim();
                  const looksLikeDuplicateSummary =
                    txt.length > 180 ||
                    (txt.match(/^\s*[-•]\s+/gm)?.length ?? 0) >= 2;
                  return !looksLikeDuplicateSummary;
                }),
                ...run.cards.filter((c) => c.type === 'question' || c.type === 'approval'),
              ];
              return orderedCards;
            })().map((card, cIdx) => {
              if (card.type === 'text') {
                return (
                  <InteractiveTextCard
                    key={`${run.id}-card-${cIdx}`}
                    text={card.text}
                    isLatest={isLatestRun && !run.cards.some((c) => c.type === 'question' || c.type === 'approval')}
                    busy={busy}
                    suggestedCompetitions={suggestedComps}
                    onSelectReply={onSendPrompt}
                  />
                );
              }

              if (card.type === 'recommendation') {
                return (
                  <RecommendationCardView
                    key={`${run.id}-card-${cIdx}`}
                    card={card}
                    title={getCompTitle(card.competition_id)}
                    feedback={behaviorFeedback[card.competition_id]}
                    isMatching={matchingCompIds.has(card.competition_id)}
                    isJoined={joinedCompIds.has(card.competition_id)}
                    onOpenBreakdown={setBreakdownCard}
                    onRecordBehavior={async (compId, type) => {
                      setBehaviorFeedback((prev) => ({
                        ...prev,
                        [compId]: type === 'dismiss' ? 'dismiss' : 'view',
                      }));
                      await onRecordBehavior(compId, type);
                    }}
                    onRequestTeamMatch={onRequestTeamMatch}
                    onCancelTeamMatch={onCancelTeamMatch}
                    onOpenTeammate={onOpenTeammate}
                    matchQueueStatus={
                      queueState?.contest_id === card.competition_id ? queueState.status : 'idle'
                    }
                    onSaveCompetition={(compTitle) =>
                      onSendPrompt(`Lưu cuộc thi ${compTitle} và đặt nhắc hạn nộp`)
                    }
                    onNavigateEvidence={onNavigateEvidence}
                  />
                );
              }

              if (card.type === 'question') {
                const isActiveQuestion = run.status === 'waiting_answer';
                return (
                  <div
                    key={`${run.id}-card-${cIdx}`}
                    style={{
                      padding: '0.85rem',
                      borderRadius: '12px',
                      background: 'var(--accent-subtle)',
                      border: '1px solid var(--accent-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.6rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <span className="badge badge-info">Câu hỏi làm rõ</span>
                      <span style={{ fontSize: '0.75rem', color: 'var(--accent)', fontWeight: 600 }}>
                        {SKILL_LABELS[card.skill_code] ?? card.skill_code}
                      </span>
                    </div>
                    <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>{card.text}</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                      {(
                        [
                          ['done', 'Đã làm thực tế'],
                          ['learning', 'Mới học'],
                          ['no', 'Chưa'],
                          ['skip', 'Bỏ qua'],
                        ] as [AnswerValue, string][]
                      ).map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          className={`btn btn-sm ${val === 'done' || val === 'learning' ? 'btn-primary' : ''}`}
                          disabled={!isActiveQuestion || busy}
                          onClick={() => void onAnswerQuestion(run.id, card.skill_code, val)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              }

              if (card.type === 'case_study') {
                return (
                  <div
                    key={`${run.id}-card-${cIdx}`}
                    className="card-elevated"
                    style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span className="badge badge-info">
                        {card.title ? `Bản nháp: ${card.title}` : 'Bản nháp Case Study (đã đối chiếu bằng chứng)'}
                      </span>
                    </div>
                    {card.claims.map((cl, clIdx) => {
                      const sourceLabel =
                        cl.source === 'team'
                          ? 'Xác nhận từ nhóm thi'
                          : cl.source === 'github'
                            ? 'Đối chiếu từ GitHub'
                            : cl.source === 'organizer'
                              ? 'BTC xác nhận'
                              : cl.evidence_ids.length > 0
                                ? `Đối chiếu từ ${cl.evidence_ids.length} bằng chứng gốc`
                                : 'Nội dung tự khai';
                      return (
                        <div
                          key={clIdx}
                          style={{
                            padding: '0.55rem 0.7rem',
                            borderRadius: '8px',
                            background: 'var(--bg-canvas)',
                            border: '1px solid var(--border-light)',
                            fontSize: '0.81rem',
                          }}
                        >
                          <div>{cl.text}</div>
                          <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)', marginTop: '0.25rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <span>{sourceLabel}</span>
                          </div>
                        </div>
                      );
                    })}
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', paddingTop: '0.25rem' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busy}
                        onClick={() =>
                          void onSendPrompt(
                            `Đưa bản nháp Case Study ${card.title ? `"${card.title}" ` : ''}(mã ${card.id}) vào Portfolio để mình duyệt`
                          )
                        }
                        style={{ flex: 1, fontSize: '0.78rem', padding: '0.5rem 0.75rem' }}
                      >
                        <MessageSquare size={14} />
                        Đưa vào Portfolio
                      </button>
                    </div>
                  </div>
                );
              }

              if (card.type === 'team_analysis') {
                return (
                  <div
                    key={`${run.id}-card-${cIdx}`}
                    className="card-elevated"
                    style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}
                  >
                    <span className="badge badge-info" style={{ alignSelf: 'flex-start' }}>
                      Phân tích điểm mạnh &amp; phần còn thiếu của nhóm
                    </span>
                    {card.members.map((m) => (
                      <div
                        key={m.user_id}
                        style={{
                          padding: '0.55rem 0.7rem',
                          borderRadius: '8px',
                          background: 'var(--bg-canvas)',
                          border: '1px solid var(--border-light)',
                          fontSize: '0.79rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.25rem',
                        }}
                      >
                        <strong>{m.name ?? m.user_id}</strong>
                        <div>
                          <strong style={{ color: 'var(--success)' }}>Điểm mạnh:</strong>{' '}
                          {m.strengths.join(', ') || 'Chưa có'}
                        </div>
                        <div>
                          <strong style={{ color: 'var(--warning)' }}>Phần còn thiếu:</strong>{' '}
                          {m.missing.join(', ') || 'Không thiếu kỹ năng chính'}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              }

              if (card.type === 'team_plan') {
                return (
                  <div
                    key={`${run.id}-card-${cIdx}`}
                    className="card-elevated"
                    style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
                  >
                    <span className="badge badge-info" style={{ alignSelf: 'flex-start' }}>
                      Đề xuất kế hoạch &amp; phân công ({card.tasks.length} việc)
                    </span>
                    {card.tasks.map((t) => (
                      <div
                        key={t.id}
                        style={{
                          padding: '0.5rem 0.65rem',
                          borderRadius: '8px',
                          background: 'var(--bg-canvas)',
                          border: '1px solid var(--border-light)',
                          fontSize: '0.79rem',
                        }}
                      >
                        <div style={{ fontWeight: 700 }}>{t.title}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                          Phụ trách: {t.assignee_name || (t.assignee_id.startsWith('acc-') ? 'Thành viên nhóm' : t.assignee_id)} · Trọng số: {t.weight}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              }

              if (card.type === 'contribution') {
                return (
                  <div
                    key={`${run.id}-card-${cIdx}`}
                    className="card-elevated"
                    style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                      <SourceBadge source="team" />
                      <span className="mono" style={{ fontWeight: 800, fontSize: '1rem', color: card.score !== null ? 'var(--success)' : 'var(--warning)' }}>
                        {card.score !== null ? `${card.score}/100` : 'Chưa đủ dữ liệu'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      Cơ sở: {card.basis.tasks_done}/{card.basis.tasks_total} việc đã duyệt (không phải thang đo trình độ).
                    </div>
                    {card.breakdown.map((b, bIdx) => (
                      <div key={bIdx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.77rem', color: 'var(--text-secondary)' }}>
                        <span>{b.label}</span>
                        <strong className="mono">+{b.value}</strong>
                      </div>
                    ))}
                  </div>
                );
              }

              if (card.type === 'approval') {
                return (
                  <ApprovalCardView
                    key={`${run.id}-card-${cIdx}`}
                    card={card}
                    disabled={run.status !== 'waiting_approval' || busy}
                    onDecide={onDecideApproval}
                  />
                );
              }

              return null;
            })}
          </div>
          );
        })}

        {busy && (!latestRun || latestRun.status !== 'running') ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            {pendingPrompt ? (
              <div
                style={{
                  alignSelf: 'flex-end',
                  maxWidth: '88%',
                  padding: '0.55rem 0.85rem',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--accent)',
                  color: 'var(--accent-text)',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                }}
              >
                {pendingPrompt}
              </div>
            ) : null}
            <div
              key={streamStatusText ?? 'loading'}
              role="status"
              aria-live="polite"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.5rem',
                padding: '0.35rem 0.2rem',
                fontSize: '0.82rem',
                fontWeight: 500,
                color: 'var(--accent)',
              }}
            >
              <Loader2 size={14} className="spin" color="var(--accent)" style={{ flexShrink: 0 }} />
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {streamStatusText || 'Trợ lý AI đang phân tích yêu cầu của bạn...'}
              </span>
            </div>
            {streamDraftText ? (
              <div
                style={{
                  padding: '0.85rem 1rem',
                  borderRadius: '12px',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border-light)',
                  fontSize: '0.84rem',
                  lineHeight: 1.55,
                  color: 'var(--text-primary)',
                  whiteSpace: 'pre-wrap',
                }}
              >
                {renderFormattedText(streamDraftText)}
              </div>
            ) : null}
          </div>
        ) : null}

        {error ? <div className="callout callout-danger">{error}</div> : null}
          </>
        )}
      </div>

      {/* Footer: Input Box */}
      <div className="agent-drawer-footer">
        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', gap: '0.45rem' }}>
          <input
            type="text"
            className="form-input"
            placeholder="Nhập yêu cầu của bạn..."
            value={input}
            disabled={busy}
            onChange={(e) => setInput(e.target.value)}
          />
          {busy && onStopRun ? (
            <button
              type="button"
              className="btn btn-danger"
              onClick={onStopRun}
              aria-label="Dừng xử lý"
              title="Dừng ngay để tiết kiệm token và nhập yêu cầu mới"
              style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            >
              <Square size={14} fill="currentColor" /> Dừng
            </button>
          ) : (
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || !input.trim()}
              aria-label="Gửi yêu cầu"
            >
              {busy ? <Loader2 size={16} className="spin" /> : <Send size={16} />}
            </button>
          )}
        </form>
      </div>
      {/* Readiness Score Breakdown Modal */}
      <ModalDialog
        open={Boolean(breakdownCard)}
        title={
          breakdownCard
            ? `Chi tiết độ sẵn sàng (${breakdownCard.readiness ?? 0}/100)`
            : ''
        }
        onClose={() => setBreakdownCard(null)}
        footer={
          <button type="button" className="btn btn-primary" onClick={() => setBreakdownCard(null)}>
            Đã hiểu
          </button>
        }
      >
        {breakdownCard ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
              {getCompTitle(breakdownCard.competition_id)}
            </div>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Điểm sẵn sàng chỉ phản ánh mức độ khớp giữa bằng chứng hiện tại và yêu cầu cuộc thi —{' '}
              <strong>không phải xác suất thắng giải hay trúng tuyển thực tập</strong>, và không chấm theo tên trường.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
              {(breakdownCard.breakdown ?? []).map((row, idx) => (
                <div
                  key={idx}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.75rem',
                    padding: '0.6rem 0.8rem',
                    borderRadius: '10px',
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-light)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600, fontSize: '0.84rem' }}>{row.label}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                      {formatBreakdownReason(row.reason)}
                    </div>
                  </div>
                  <span
                    className="mono"
                    style={{
                      fontWeight: 800,
                      color: row.points > 0 ? 'var(--success)' : row.points < 0 ? 'var(--danger)' : 'var(--text-muted)',
                    }}
                  >
                    {row.points > 0 ? `+${row.points}` : row.points}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </ModalDialog>
    </aside>
    </>
  );
}
