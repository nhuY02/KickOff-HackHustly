import type {
  AnswerValue,
  ApprovalDecision,
  BehaviorType,
  Card,
  CaseStudy,
  Competition,
  Consent,
  Goal,
  NotificationItem,
  Profile,
  ProfileId,
  ReadinessBreakdownItem,
  RecommendationCard,
  Run,
  RunStep,
  Team,
  TeamAnalysisCard,
  TeamContributionRecord,
  TeamMatch,
  TeamTask,
  User,
} from '../types';
import {
  MOCK_COMPETITIONS,
  MOCK_PROFILES,
  SKILL_LABELS,
  SKILL_QUESTIONS,
} from './mockAgentData';
import { computeInformationGain } from './scoringEngine';

interface PendingApprovalRecord {
  approval_id: string;
  run_id: string;
  tool:
    | 'update_profile'
    | 'publish_portfolio'
    | 'save_competition'
    | 'save_team_plan'
    | 'report_task_done'
    | 'propose_contribution'
    | 'add_contribution_to_profile';
  before: unknown;
  after: unknown;
  reason: string;
  expires_at: string;
  executed: boolean;
  payload: Record<string, unknown>;
}

interface InternalRunState {
  id: string;
  finalStatus: Run['status'];
  allSteps: RunStep[];
  revealedStepCount: number;
  finalCards: Card[];
  status: Run['status'];
}

interface BehaviorRecord {
  competition_id: string;
  type: BehaviorType;
  timestamp: number;
}

interface MockSession {
  profileId: ProfileId;
  profile: Profile;
  skillStatus: Record<
    string,
    { status: 'yes' | 'no' | 'unknown'; source: 'organizer' | 'github' | 'self' | null; quote?: string }
  >;
  askedSkills: string[];
  events: BehaviorRecord[];
  portfolio: CaseStudy[];
  teams: Record<string, Team>;
  runs: Record<string, InternalRunState>;
  approvals: Record<string, PendingApprovalRecord>;
}

const TEAM_MAX_MEMBERS = 3;
const CONTRIB_W_COMPLETION = 0.6;
const CONTRIB_W_SHARE = 0.4;
const CONTRIB_MIN_TASKS = 3;

export function calculateContributionScore(params: {
  tasks: TeamTask[];
  userId: string;
  memberCount: number;
  wCompletion?: number;
  wShare?: number;
  minTasks?: number;
}): TeamContributionRecord {
  const {
    tasks,
    userId,
    memberCount,
    wCompletion = CONTRIB_W_COMPLETION,
    wShare = CONTRIB_W_SHARE,
    minTasks = CONTRIB_MIN_TASKS,
  } = params;

  const assigned = tasks.filter((t) => t.assignee_id === userId);
  const doneByUser = assigned.filter((t) => t.status === 'done');
  const allDone = tasks.filter((t) => t.status === 'done');

  const assignedWeight = assigned.reduce((acc, t) => acc + t.weight, 0);
  const doneWeight = doneByUser.reduce((acc, t) => acc + t.weight, 0);
  const totalPlanWeight = tasks.reduce((acc, t) => acc + t.weight, 0);

  if (allDone.length < minTasks || assignedWeight <= 0 || totalPlanWeight <= 0) {
    return {
      user_id: userId,
      score: null,
      breakdown: [
        { label: `Hoàn thành việc được giao`, value: assignedWeight > 0 ? Math.round((doneWeight / assignedWeight) * 100) : 0 },
        { label: `Tỷ trọng đóng góp trong kế hoạch`, value: totalPlanWeight > 0 ? Math.round(Math.min(1, (doneWeight / totalPlanWeight) * Math.max(1, memberCount)) * 100) : 0 },
      ],
      basis: { tasks_done: doneByUser.length, tasks_total: assigned.length },
      status: 'pending',
      source: 'team',
    };
  }

  const completion = doneWeight / assignedWeight;
  const share = Math.min(1, (doneWeight / totalPlanWeight) * Math.max(1, memberCount));
  const completionPts = Math.round(wCompletion * completion * 100);
  const sharePts = Math.round(wShare * share * 100);
  const score = Math.min(100, completionPts + sharePts);

  return {
    user_id: userId,
    score,
    breakdown: [
      { label: `Hoàn thành việc được giao (${Math.round(completion * 100)}% × ${wCompletion})`, value: completionPts },
      { label: `Tỷ trọng công sức trong nhóm (${Math.round(share * 100)}% × ${wShare})`, value: sharePts },
    ],
    basis: { tasks_done: doneByUser.length, tasks_total: assigned.length },
    status: 'pending',
    source: 'team',
  };
}

const STORAGE_KEY = 'hustly_ai_agent_mock_v2';
const SOURCE_WEIGHT = { organizer: 1.0, github: 0.7, self: 0.4 } as const;
const EVENT_WEIGHT: Record<BehaviorType, number> = {
  register: 5,
  save: 3,
  view: 1,
  dismiss: -3,
};
const PROFILE_YEAR_HINT: Record<ProfileId, number> = {
  it: 4,
  marketing: 3,
  newbie: 1,
};

let session: MockSession | null = null;

function persist(): void {
  try {
    if (!session) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function hydrate(): MockSession | null {
  if (session) return session;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    session = JSON.parse(raw) as MockSession;
    return session;
  } catch {
    return null;
  }
}

function requireSession(): MockSession {
  const s = hydrate();
  if (!s) {
    throw new Error('Bạn chưa chọn hồ sơ mẫu để bắt đầu.');
  }
  return s;
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function computeBehaviorScore(
  competitionId: string,
  events: BehaviorRecord[],
  nowMs: number
): number {
  const matched = events.filter((e) => e.competition_id === competitionId);
  if (matched.length === 0) return 50;
  let weightedSum = 0;
  for (const ev of matched) {
    const ageDays = Math.max(0, (nowMs - ev.timestamp) / (1000 * 60 * 60 * 24));
    const decay = Math.pow(0.5, ageDays / 30);
    weightedSum += EVENT_WEIGHT[ev.type] * decay;
  }
  return Math.max(0, Math.min(100, Math.round(50 + 50 * Math.tanh(weightedSum / 5))));
}

function buildRecommendationCards(
  s: MockSession,
  targetCompetitionId?: string
): { cards: RecommendationCard[]; scoredForGain: { competition: Competition; score: number }[] } {
  const comps = targetCompetitionId
    ? MOCK_COMPETITIONS.filter((c) => c.id === targetCompetitionId)
    : MOCK_COMPETITIONS;
  const nowMs = Date.now();
  const events = s.events ?? [];
  const hasBehavior = events.length > 0;
  const goal: Goal = s.profile.goal ?? 'experience';
  const studentYear = PROFILE_YEAR_HINT[s.profileId];

  const results: { card: RecommendationCard; comp: Competition; score: number; eligible: boolean }[] =
    comps.map((comp) => {
      const eligible = comp.eligible_years.includes(studentYear);
      if (!eligible) {
        return {
          comp,
          score: -1,
          eligible: false,
          card: {
            type: 'recommendation',
            competition_id: comp.id,
            eligible: false,
            score: null,
            readiness: null,
            confidence: 'high',
            strengths: [],
            missing: [`Chỉ dành cho sinh viên năm ${comp.eligible_years.join(', ')}`],
            suggestions: ['Theo dõi thể lệ mùa sau hoặc ưu tiên các cuộc thi phù hợp với năm học hiện tại.'],
            evidence: [],
            breakdown: [],
            position_badge: null,
            competitiveness_note: comp.competitiveness_note ?? 'Chưa đủ dữ liệu',
            used_behavior: hasBehavior,
          },
        };
      }

      const reqCount = Math.max(1, comp.required_skills.length);
      const ptsPerSkill = 100 / reqCount;
      let readinessRaw = 0;
      const strengths: string[] = [];
      const missing: string[] = [];
      const unknown: string[] = [];
      const suggestions: string[] = [];
      const evidence: { quote: string; source: 'organizer' | 'github' | 'self' }[] = [];
      const breakdown: ReadinessBreakdownItem[] = [];

      for (const code of comp.required_skills) {
        const entry = s.skillStatus[code];
        const label = SKILL_LABELS[code] ?? code;
        if (!entry || entry.status === 'unknown') {
          unknown.push(code);
          breakdown.push({
            label,
            points: 0,
            reason: 'Chưa có bằng chứng (chưa cộng hoặc trừ điểm)',
          });
          suggestions.push(`Xác nhận hoặc bổ sung bằng chứng cho ${label}.`);
        } else if (entry.status === 'no') {
          missing.push(label);
          const penalty = -Math.round(ptsPerSkill * 0.2);
          readinessRaw += penalty;
          breakdown.push({
            label,
            points: penalty,
            reason: 'Chưa có kỹ năng yêu cầu của cuộc thi',
          });
          suggestions.push(`Rèn luyện thêm ${label} qua mini-project trước hạn nộp ${comp.deadline}.`);
        } else {
          const w = entry.source ? SOURCE_WEIGHT[entry.source] : 0.4;
          const earned = Math.round(ptsPerSkill * w);
          readinessRaw += earned;
          strengths.push(label);
          const sourceText =
            entry.source === 'organizer'
              ? 'BTC xác nhận (hệ số 1,0)'
              : entry.source === 'github'
                ? 'Dự án GitHub (hệ số 0,7)'
                : 'Tự khai (hệ số 0,4)';
          breakdown.push({
            label,
            points: earned,
            reason: sourceText,
          });
          if (entry.quote && entry.source) {
            evidence.push({ quote: entry.quote, source: entry.source });
          }
        }
      }

      const readiness = Math.max(0, Math.min(100, Math.round(readinessRaw)));
      const matchedDomains = comp.tags.filter((t) => s.profile.domains.includes(t)).length;
      const tagInterest = Math.round((matchedDomains / Math.max(1, comp.tags.length)) * 100);

      // Goal & student-stage personalization (HACK_HUSTLY_v3.docx Section 2)
      let goalBonus: number | null = null;
      let positionBadge: string | null = null;

      if (goal === 'experience' && studentYear <= 2) {
        if (comp.challenge_tier === 'beginner') {
          goalBonus = 100;
          positionBadge = 'Vừa sức để bắt đầu';
        } else if (comp.challenge_tier === 'challenge') {
          goalBonus = 20;
          positionBadge = 'Thử thách';
        } else {
          goalBonus = 60;
        }
      } else if (goal === 'career' && studentYear >= 3) {
        if (comp.has_internship_track) {
          goalBonus = 100;
          positionBadge = 'Có cơ hội thực tập';
        } else {
          goalBonus = 30;
        }
      } else if (goal === 'prize') {
        goalBonus = comp.challenge_tier === 'challenge' ? 90 : 60;
      } else if (goal === 'certificate') {
        goalBonus = comp.prize.toLowerCase().includes('chứng nhận') ? 100 : 60;
      }

      const interestScore =
        goalBonus !== null ? Math.round(0.7 * tagInterest + 0.3 * goalBonus) : tagInterest;

      const behaviorScore = computeBehaviorScore(comp.id, events, nowMs);
      const score = hasBehavior
        ? Math.round(0.5 * readiness + 0.3 * interestScore + 0.2 * behaviorScore)
        : Math.round(0.625 * readiness + 0.375 * interestScore);

      const unknownRatio = unknown.length / reqCount;
      const confidence =
        unknownRatio >= 0.5 ? 'low' : unknownRatio > 0 ? 'medium' : 'high';

      if (missing.length === 0 && unknown.length === 0) {
        suggestions.push('Bạn đáp ứng tốt các yêu cầu chính — nên lưu cuộc thi để không trễ hạn nộp.');
      }

      return {
        comp,
        score,
        eligible: true,
        card: {
          type: 'recommendation',
          competition_id: comp.id,
          eligible: true,
          score,
          readiness,
          confidence,
          strengths,
          missing: [...missing, ...unknown.map((u) => `${SKILL_LABELS[u] ?? u} (chưa rõ)`)],
          suggestions: suggestions.slice(0, 2),
          evidence: evidence.slice(0, 3),
          breakdown,
          position_badge: positionBadge,
          competitiveness_note: comp.competitiveness_note ?? 'Chưa đủ dữ liệu',
          used_behavior: hasBehavior,
        },
      };
    });

  results.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    return b.score - a.score;
  });

  return {
    cards: results.slice(0, targetCompetitionId ? 1 : 3).map((r) => r.card),
    scoredForGain: results
      .filter((r) => r.eligible)
      .map((r) => ({ competition: r.comp, score: r.score })),
  };
}

function selectAdaptiveQuestion(
  s: MockSession,
  scoredForGain: { competition: Competition; score: number }[]
): { skill_code: string; text: string; gain: number } | null {
  if (s.askedSkills.length >= 3) return null;

  const candidates = Object.entries(s.skillStatus)
    .filter(([code, val]) => val.status === 'unknown' && !s.askedSkills.includes(code))
    .map(([code]) => code);

  let bestCode: string | null = null;
  let bestGain = -1;
  for (const code of candidates) {
    const g = computeInformationGain(scoredForGain, code, 0.1);
    if (g > bestGain) {
      bestGain = g;
      bestCode = code;
    }
  }

  if (!bestCode || bestGain < 0.1) return null;
  return {
    skill_code: bestCode,
    text: SKILL_QUESTIONS[bestCode] ?? `Bạn đã từng thực hành kỹ năng ${bestCode} chưa?`,
    gain: bestGain,
  };
}

function toPublicRun(internal: InternalRunState): Run {
  if (internal.status === 'running') {
    return {
      id: internal.id,
      status: 'running',
      steps: internal.allSteps.slice(0, internal.revealedStepCount),
      cards: [],
    };
  }
  return {
    id: internal.id,
    status: internal.status,
    steps: internal.allSteps,
    cards: internal.finalCards,
  };
}

export const mockAgentApi = {
  getRestoredUser(): User | null {
    const s = hydrate();
    return s ? { id: s.profile.id, name: s.profile.name, profile_id: s.profileId } : null;
  },

  async loginDemo(profileId: ProfileId): Promise<User> {
    const seed = MOCK_PROFILES[profileId];
    session = {
      profileId,
      profile: structuredClone(seed.profile),
      skillStatus: structuredClone(seed.skillStatus),
      askedSkills: [],
      events: [],
      portfolio: structuredClone(seed.portfolio),
      teams: {},
      runs: {},
      approvals: {},
    };
    persist();
    return { id: session.profile.id, name: session.profile.name, profile_id: profileId };
  },

  async getProfile(): Promise<Profile> {
    return structuredClone(requireSession().profile);
  },

  async updateConsent(consent: Consent): Promise<void> {
    const s = requireSession();
    s.profile.consent = { ...consent };
    persist();
  },

  async updateGoal(goal: Goal): Promise<Profile> {
    const s = requireSession();
    s.profile.goal = goal;
    s.profile.goals = [goal];
    persist();
    return structuredClone(s.profile);
  },

  async updateGoals(goals: Goal[]): Promise<Profile> {
    const s = requireSession();
    const clean = goals.length > 0 ? Array.from(new Set(goals)) : (['experience'] as Goal[]);
    s.profile.goals = clean;
    s.profile.goal = clean[0];
    persist();
    return structuredClone(s.profile);
  },

  async recordBehavior(competitionId: string, type: BehaviorType): Promise<void> {
    const s = requireSession();
    s.events = s.events ?? [];
    s.events.push({ competition_id: competitionId, type, timestamp: Date.now() });
    persist();
  },

  async uploadCv(file: File): Promise<void> {
    const s = requireSession();
    if (!s.profile.consent.read_cv) {
      throw new Error('Vui lòng bật quyền cho phép Agent đọc CV trước khi tải tệp lên.');
    }
    s.profile.cv_filename = file.name;
    s.profile.cv_url = `uploaded://${file.name}`;
    persist();
  },

  async getCompetitions(): Promise<{ items: Competition[] }> {
    return { items: structuredClone(MOCK_COMPETITIONS) };
  },

  async getPortfolio(): Promise<{ items: CaseStudy[] }> {
    return { items: structuredClone(requireSession().portfolio) };
  },

  async resetAgentChat(): Promise<void> {
    return;
  },

  async disconnectGithub(): Promise<void> {
    return;
  },

  async updateNotificationPrefs(prefs: { frequency: 'weekly_1' | 'weekly_2' | 'off'; enabled: boolean }) {
    return prefs;
  },

  async scanNotifications() {
    return {
      added_count: 0,
      notifications: [],
      prefs: { frequency: 'weekly_2' as const, enabled: true },
      email_preview: {
        subject: '[HustlySpace] Thông báo cuộc thi phù hợp',
        frequency_label: 'Gộp 2 lần / tuần',
        items: [],
      },
    };
  },

  async startAgentRunStream(
    message: string,
    onStep: (step: { stage?: string; message: string }) => void,
    _onDelta?: (chunk: string) => void,
    signal?: AbortSignal
  ): Promise<Run> {
    onStep({ stage: 'thinking', message: 'Trợ lý AI đang phân tích yêu cầu của bạn...' });
    let run = await this.startAgentRun(message);
    while (run.status === 'running') {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const last = run.steps[run.steps.length - 1];
      if (last?.summary) onStep({ stage: 'tool_done', message: last.summary });
      await new Promise((r) => setTimeout(r, 320));
      run = await this.getAgentRun(run.id);
    }
    return run;
  },

  async startAgentRun(message: string): Promise<Run> {
    const s = requireSession();
    const lower = message.toLowerCase();
    const runId = uid('run');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    // Route T1: Team Analysis + Plan Draft (HITL save_team_plan)
    if (
      lower.includes('phân tích nhóm') ||
      lower.includes('lập kế hoạch') ||
      lower.includes('backlog')
    ) {
      const teamList = Object.values(s.teams ?? {});
      const activeTeam = teamList[0];
      if (!activeTeam) {
        throw new Error('Bạn chưa tạo nhóm nào. Hãy bấm Ghép nhóm trên một cuộc thi trước.');
      }

      const comp = MOCK_COMPETITIONS.find((c) => c.id === activeTeam.contest_id) ?? MOCK_COMPETITIONS[0];
      const consentingMembers = activeTeam.members.filter((m) => m.cv_consent);
      const unconsented = activeTeam.members.filter((m) => !m.cv_consent);

      const analysisCard: TeamAnalysisCard = {
        type: 'team_analysis',
        members: consentingMembers.map((m) => {
          const seed = MOCK_PROFILES[m.user_id as ProfileId];
          const memberSkills = seed?.profile.skillset ?? ['Kỹ năng nền tảng'];
          const missing = comp.required_skills
            .map((code) => SKILL_LABELS[code] ?? code)
            .filter((lbl) => !memberSkills.some((ms) => ms.toLowerCase().includes(lbl.toLowerCase().slice(0, 4))));
          return {
            user_id: m.user_id,
            name: m.name ?? m.user_id,
            strengths: memberSkills.slice(0, 3),
            missing: missing.slice(0, 2),
            evidence: [
              {
                quote: seed?.profile.projects[0]?.summary ?? 'Kỹ năng trích từ hồ sơ đã đồng ý phân tích.',
                source: m.user_id === 'it' ? 'github' : m.user_id === 'marketing' ? 'organizer' : 'self',
              },
            ],
          };
        }),
      };
      activeTeam.analysis = analysisCard;

      // Dynamically assign tasks based on current members & contest required skills (no hard-coded names)
      const draftTasks: TeamTask[] = comp.required_skills.slice(0, 4).map((skillCode, idx) => {
        const assignee = activeTeam.members[idx % activeTeam.members.length];
        const skillLabel = SKILL_LABELS[skillCode] ?? skillCode;
        return {
          id: uid('task'),
          plan_id: 'draft',
          title: `Triển khai hạng mục ${skillLabel} cho ${comp.title}`,
          description: `Phụ trách phần ${skillLabel} bám sát yêu cầu thể lệ cuộc thi.`,
          skill_codes: [skillCode],
          assignee_id: assignee.user_id,
          weight: idx === 0 ? 3 : 2,
          status: 'todo',
        };
      });

      const approvalId = uid('appr');
      const approvalRecord: PendingApprovalRecord = {
        approval_id: approvalId,
        run_id: runId,
        tool: 'save_team_plan',
        before: { tasks_count: activeTeam.tasks.length, status: activeTeam.status },
        after: {
          tasks_count: draftTasks.length,
          tasks: draftTasks.map((t) => `${t.title} (${activeTeam.members.find((m) => m.user_id === t.assignee_id)?.name ?? t.assignee_id})`),
        },
        reason: `Lưu kế hoạch gồm ${draftTasks.length} đầu việc cho ${activeTeam.name} (cần chủ nhóm duyệt).`,
        expires_at: expiresAt,
        executed: false,
        payload: { team_id: activeTeam.id, tasks: draftTasks },
      };
      s.approvals[approvalId] = approvalRecord;

      const steps: RunStep[] = [
        { tool: 'get_team', status: 'ok', summary: `Đọc thông tin ${activeTeam.name} (${activeTeam.members.length} thành viên).` },
        {
          tool: 'analyze_member',
          status: 'ok',
          summary:
            unconsented.length > 0
              ? `Phân tích ${consentingMembers.length} thành viên đã đồng ý (bỏ qua ${unconsented.length} thành viên chưa đồng ý đọc CV).`
              : `Phân tích điểm mạnh và phần còn thiếu của ${consentingMembers.length} thành viên.`,
        },
        { tool: 'draft_team_plan', status: 'ok', summary: `Đề xuất ${draftTasks.length} công việc theo kỹ năng từng thành viên.` },
        { tool: 'save_team_plan', status: 'ok', summary: 'Tạo đề xuất lưu kế hoạch thành backlog (chờ chủ nhóm duyệt).' },
      ];

      const cards: Card[] = [
        {
          type: 'text',
          text:
            unconsented.length > 0
              ? `Mình đã phân tích các thành viên đã đồng ý đọc CV (tạm bỏ qua ${unconsented.map((u) => u.name ?? u.user_id).join(', ')} do chưa cấp quyền) và đề xuất kế hoạch bên dưới.`
              : 'Mình đã phân tích điểm mạnh, phần còn thiếu của nhóm và đề xuất bảng phân công bên dưới. Chủ nhóm xem và duyệt để lưu thành backlog nhé.',
        },
        analysisCard,
        {
          type: 'team_plan',
          plan_id: 'draft',
          tasks: draftTasks.map((t) => ({
            id: t.id,
            title: t.title,
            description: t.description,
            assignee_id: t.assignee_id,
            skill_codes: t.skill_codes,
            weight: t.weight,
          })),
        },
        {
          type: 'approval',
          approval_id: approvalId,
          tool: 'save_team_plan',
          before: approvalRecord.before,
          after: approvalRecord.after,
          reason: approvalRecord.reason,
          expires_at: expiresAt,
        },
      ];

      s.runs[runId] = {
        id: runId,
        status: 'running',
        finalStatus: 'waiting_approval',
        allSteps: steps,
        revealedStepCount: 1,
        finalCards: cards,
      };
      persist();
      return toPublicRun(s.runs[runId]);
    }

    // Route T2: Propose Contribution / Add Contribution to Profile (HITL)
    if (lower.includes('đóng góp') || lower.includes('chốt điểm')) {
      const activeTeam = Object.values(s.teams ?? {})[0];
      if (!activeTeam || activeTeam.status === 'forming' || activeTeam.status === 'working') {
        throw new Error('Nhóm cần đánh dấu đã nộp bài trước khi tính và chốt điểm đóng góp.');
      }

      const myContrib = calculateContributionScore({
        tasks: activeTeam.tasks,
        userId: s.profile.id,
        memberCount: activeTeam.members.length,
      });

      const isAddingToProfile = lower.includes('hồ sơ') || lower.includes('portfolio');
      const toolName = isAddingToProfile ? 'add_contribution_to_profile' : 'propose_contribution';
      const approvalId = uid('appr');
      const approvalRecord: PendingApprovalRecord = {
        approval_id: approvalId,
        run_id: runId,
        tool: toolName,
        before: isAddingToProfile
          ? { profile_contributions: (s.profile.contributions ?? []).length }
          : { status: 'Chưa chốt điểm đóng góp' },
        after: isAddingToProfile
          ? {
              profile_contributions: (s.profile.contributions ?? []).length + 1,
              score: myContrib.score ?? 'Chưa đủ dữ liệu',
              source: 'Nhóm xác nhận',
            }
          : {
              score: myContrib.score ?? 'Chưa đủ dữ liệu',
              basis: `${myContrib.basis.tasks_done}/${myContrib.basis.tasks_total} việc đã duyệt`,
            },
        reason: isAddingToProfile
          ? 'Thêm bản ghi điểm đóng góp (nguồn: nhóm xác nhận) vào hồ sơ và portfolio của bạn.'
          : 'Đề xuất chốt phần điểm đóng góp của bạn sau khi nộp bài (cần chính bạn xác nhận).',
        expires_at: expiresAt,
        executed: false,
        payload: isAddingToProfile
          ? {
              profileContribution: {
                id: uid('contrib'),
                team_id: activeTeam.id,
                contest_title: activeTeam.contest_title ?? activeTeam.name,
                score: myContrib.score,
                tasks_done: myContrib.basis.tasks_done,
                tasks_total: myContrib.basis.tasks_total,
                contests_count: 1,
                source: 'team' as const,
              },
            }
          : { team_id: activeTeam.id, contribution: myContrib },
      };
      s.approvals[approvalId] = approvalRecord;

      const steps: RunStep[] = [
        { tool: 'get_team', status: 'ok', summary: `Đọc các đầu việc đã hoàn thành của ${activeTeam.name}.` },
        { tool: toolName, status: 'ok', summary: 'Tính điểm đóng góp theo công thức chuẩn và tạo thẻ chờ bạn duyệt.' },
      ];

      const cards: Card[] = [
        {
          type: 'contribution',
          user_id: myContrib.user_id,
          score: myContrib.score,
          breakdown: myContrib.breakdown,
          basis: myContrib.basis,
        },
        {
          type: 'approval',
          approval_id: approvalId,
          tool: toolName,
          before: approvalRecord.before,
          after: approvalRecord.after,
          reason: approvalRecord.reason,
          expires_at: expiresAt,
        },
      ];

      s.runs[runId] = {
        id: runId,
        status: 'running',
        finalStatus: 'waiting_approval',
        allSteps: steps,
        revealedStepCount: 1,
        finalCards: cards,
      };
      persist();
      return toPublicRun(s.runs[runId]);
    }

    // Route 1: Case study & publish_portfolio (HITL)
    if (
      lower.includes('case study') ||
      lower.includes('portfolio') ||
      lower.includes('vừa thi') ||
      lower.includes('viết')
    ) {
      const steps: RunStep[] = [
        { tool: 'get_profile', status: 'ok', summary: 'Đọc hồ sơ.' },
      ];
      if (s.profile.consent.read_github) {
        steps.push({
          tool: 'analyze_github',
          status: 'ok',
          summary: 'Quét repo công khai, xác thực tác giả commit và trích tech stack (Python, FastAPI, PostgreSQL).',
        });
      }
      steps.push(
        {
          tool: 'draft_case_study',
          status: 'ok',
          summary: 'Soạn 2 nhận định dựa trên bằng chứng thực tế và kiểm tra độ chính xác (2/2 đạt).',
        },
        {
          tool: 'publish_portfolio',
          status: 'ok',
          summary: 'Tạo đề xuất chờ bạn xác nhận trước khi lưu vào Portfolio.',
        }
      );

      const csId = uid('cs');
      const claims = s.profileId === 'marketing'
        ? [
            {
              text: 'Đảm nhận vai trò Research Lead, thực hiện khảo sát 120 sinh viên cho bài thi Marketing Case.',
              evidence_ids: ['ev-lan-org-2'],
            },
            {
              text: 'Trình bày đề xuất chiến lược kênh Gen Z tại vòng Chung kết và lọt Top 5 (BTC xác nhận).',
              evidence_ids: ['ev-lan-org-1', 'ev-lan-org-3'],
            },
          ]
        : [
            {
              text: 'Xây API bán hàng bằng FastAPI và PostgreSQL (giữ nguyên phạm vi thực tế, không phóng đại quy mô).',
              evidence_ids: ['ev-gh-shop-readme'],
            },
            {
              text: 'Hoàn thành 42 commit xác thực đúng tác giả trong kho mã nguồn dự thi.',
              evidence_ids: ['ev-gh-commits'],
            },
          ];

      const approvalId = uid('appr');
      const newCaseStudy: CaseStudy = {
        id: csId,
        competition_id: s.profileId === 'marketing' ? 'c3' : 'c1',
        title:
          s.profileId === 'marketing'
            ? 'GenZ Brand & Marketing — Case Study sau thi'
            : 'HACK@HUSTLY AI Builder — Case Study sau thi',
        tech_stack:
          s.profileId === 'marketing'
            ? ['Market Research', 'Brand Positioning', 'Pitch Deck']
            : ['Python', 'FastAPI', 'PostgreSQL'],
        claims: claims.map((c) => ({ ...c, source: s.profile.consent.read_github ? 'github' : 'self' })),
        published_at: new Date().toISOString().slice(0, 10),
      };

      const approvalRecord: PendingApprovalRecord = {
        approval_id: approvalId,
        run_id: runId,
        tool: 'publish_portfolio',
        before: { portfolio_count: s.portfolio.length, latest: s.portfolio[0]?.title ?? '(Trống)' },
        after: { portfolio_count: s.portfolio.length + 1, new_case_study: newCaseStudy },
        reason: 'Đưa bản nháp Case Study đã qua bước soát chống bịa vào Portfolio công khai trên hồ sơ.',
        expires_at: expiresAt,
        executed: false,
        payload: { caseStudy: newCaseStudy },
      };
      s.approvals[approvalId] = approvalRecord;

      const cards: Card[] = [
        {
          type: 'text',
          text: 'Mình đã tổng hợp bản nháp Case Study dựa trên bằng chứng có sẵn và kiểm tra chống bịa. Bạn kiểm tra, chỉnh sửa nếu cần rồi duyệt để lưu vào Portfolio nhé.',
        },
        { type: 'case_study', id: csId, claims },
        {
          type: 'approval',
          approval_id: approvalId,
          tool: 'publish_portfolio',
          before: approvalRecord.before,
          after: approvalRecord.after,
          reason: approvalRecord.reason,
          expires_at: expiresAt,
        },
      ];

      s.runs[runId] = {
        id: runId,
        status: 'running',
        finalStatus: 'waiting_approval',
        allSteps: steps,
        revealedStepCount: 1,
        finalCards: cards,
      };
      persist();
      return toPublicRun(s.runs[runId]);
    }

    // Route 2: Update profile skillset (HITL)
    if (
      lower.includes('skillset') ||
      lower.includes('cập nhật hồ sơ') ||
      lower.includes('đọc cv') ||
      lower.includes('thiếu gì')
    ) {
      const targetComp =
        MOCK_COMPETITIONS.find((c) => lower.includes(c.title.toLowerCase().slice(0, 10))) ??
        (s.profileId === 'marketing' ? MOCK_COMPETITIONS[2] : MOCK_COMPETITIONS[0]);

      const steps: RunStep[] = [
        { tool: 'get_profile', status: 'ok', summary: 'Đọc hồ sơ.' },
        { tool: 'get_competition', status: 'ok', summary: `Lấy thể lệ, hạn nộp và kỹ năng yêu cầu của ${targetComp.title}.` },
      ];
      if (s.profile.consent.read_cv) {
        steps.push({
          tool: 'read_cv',
          status: 'ok',
          summary: `Trích kỹ năng kèm bằng chứng từ ${s.profile.cv_filename ?? 'CV hiện tại'}.`,
        });
      }
      steps.push(
        { tool: 'match_profile', status: 'ok', summary: `Đối chiếu điểm mạnh, phần thiếu và tính độ sẵn sàng cho ${targetComp.title}.` },
        { tool: 'update_profile', status: 'ok', summary: 'Đề xuất cập nhật skillset (giữ tối đa 5 kỹ năng) — chờ người dùng duyệt.' }
      );

      const { cards: recCards } = buildRecommendationCards(s, targetComp.id);
      const proposedSkill = s.profileId === 'marketing' ? 'Data Analysis' : 'LLM / AI Agent';
      const nextSkillset = s.profile.skillset.includes(proposedSkill)
        ? s.profile.skillset
        : [...s.profile.skillset.slice(0, 4), proposedSkill];

      const approvalId = uid('appr');
      const approvalRecord: PendingApprovalRecord = {
        approval_id: approvalId,
        run_id: runId,
        tool: 'update_profile',
        before: { skillset: s.profile.skillset },
        after: { skillset: nextSkillset },
        reason: `Bổ sung "${proposedSkill}" để khớp yêu cầu ${targetComp.title} (giữ đúng giới hạn tối đa 5 kỹ năng của hustlyspace).`,
        expires_at: expiresAt,
        executed: false,
        payload: { skillset: nextSkillset },
      };
      s.approvals[approvalId] = approvalRecord;

      const cards: Card[] = [
        {
          type: 'text',
          text: `Mình đã đối chiếu hồ sơ của bạn với thể lệ **${targetComp.title}**. Dưới đây là phần mạnh, phần thiếu và đề xuất cập nhật skillset (cần bạn duyệt trước khi ghi).`,
        },
        ...recCards,
        {
          type: 'approval',
          approval_id: approvalId,
          tool: 'update_profile',
          before: approvalRecord.before,
          after: approvalRecord.after,
          reason: approvalRecord.reason,
          expires_at: expiresAt,
        },
      ];

      s.runs[runId] = {
        id: runId,
        status: 'running',
        finalStatus: 'waiting_approval',
        allSteps: steps,
        revealedStepCount: 1,
        finalCards: cards,
      };
      persist();
      return toPublicRun(s.runs[runId]);
    }

    // Route 3: Save competition & set deadline reminder (HITL)
    if (lower.includes('lưu') || lower.includes('nhắc hạn')) {
      const { cards: recCards } = buildRecommendationCards(s);
      const topCompId = recCards[0]?.competition_id ?? 'c1';
      const topComp = MOCK_COMPETITIONS.find((c) => c.id === topCompId) ?? MOCK_COMPETITIONS[0];

      const steps: RunStep[] = [
        { tool: 'get_profile', status: 'ok', summary: 'Đọc hồ sơ.' },
        { tool: 'search_competitions', status: 'ok', summary: `Quét ${MOCK_COMPETITIONS.length} cuộc thi đang mở.` },
        { tool: 'match_profile', status: 'ok', summary: `Xếp hạng: ${topComp.title} đạt điểm phù hợp cao nhất.` },
        { tool: 'save_competition', status: 'ok', summary: `Tạo đề xuất lưu ${topComp.title} và đặt nhắc trước hạn ${topComp.deadline}.` },
      ];

      const approvalId = uid('appr');
      const existingSaved = s.profile.saved_competitions ?? [];
      const newSavedItem = {
        competition_id: topComp.id,
        title: topComp.title,
        reminder_at: topComp.deadline,
      };
      const approvalRecord: PendingApprovalRecord = {
        approval_id: approvalId,
        run_id: runId,
        tool: 'save_competition',
        before: { saved_competitions: existingSaved.map((x) => x.title) },
        after: { saved_competitions: [...existingSaved.map((x) => x.title), topComp.title], reminder_before: topComp.deadline },
        reason: `Lưu cuộc thi phù hợp nhất và đặt lịch nhắc trước hạn nộp ${topComp.deadline}.`,
        expires_at: expiresAt,
        executed: false,
        payload: { savedItem: newSavedItem },
      };
      s.approvals[approvalId] = approvalRecord;

      const cards: Card[] = [
        {
          type: 'text',
          text: `Mình đề xuất lưu **${topComp.title}** (hạn nộp ${topComp.deadline}). Bấm Duyệt để lưu vào mục Your Activities.`,
        },
        {
          type: 'approval',
          approval_id: approvalId,
          tool: 'save_competition',
          before: approvalRecord.before,
          after: approvalRecord.after,
          reason: approvalRecord.reason,
          expires_at: expiresAt,
        },
      ];

      s.runs[runId] = {
        id: runId,
        status: 'running',
        finalStatus: 'waiting_approval',
        allSteps: steps,
        revealedStepCount: 1,
        finalCards: cards,
      };
      persist();
      return toPublicRun(s.runs[runId]);
    }

    // Route 4 (Default): Recommend competitions + Adaptive Question (Information Gain)
    const { cards: recCards, scoredForGain } = buildRecommendationCards(s);
    const question = selectAdaptiveQuestion(s, scoredForGain);
    const steps: RunStep[] = [
      { tool: 'get_profile', status: 'ok', summary: 'Đọc hồ sơ.' },
      { tool: 'search_competitions', status: 'ok', summary: `Tìm ${MOCK_COMPETITIONS.length} cuộc thi đang mở từ dữ liệu.` },
      { tool: 'match_profile', status: 'ok', summary: `Lọc điều kiện và đánh giá mức độ phù hợp theo hồ sơ và sở thích.` },
    ];

    const finalCards: Card[] = [
      {
        type: 'text',
        text: 'Dưới đây là các cuộc thi phù hợp nhất với hồ sơ hiện tại (điểm chỉ phản ánh mức độ khớp bằng chứng, không phải xác suất thắng giải).',
      },
      ...recCards,
    ];

    if (question) {
      steps.push({
        tool: 'select_question',
        status: 'ok',
        summary: `Chọn câu hỏi về "${SKILL_LABELS[question.skill_code] ?? question.skill_code}" để thu hẹp lựa chọn phù hợp nhất.`,
      });
      finalCards.push({
        type: 'question',
        skill_code: question.skill_code,
        text: question.text,
      });
    }

    s.runs[runId] = {
      id: runId,
      status: 'running',
      finalStatus: question ? 'waiting_answer' : 'done',
      allSteps: steps,
      revealedStepCount: 1,
      finalCards,
    };
    persist();
    return toPublicRun(s.runs[runId]);
  },

  async getAgentRun(runId: string): Promise<Run> {
    const s = requireSession();
    const run = s.runs[runId];
    if (!run) throw new Error('Không tìm thấy phiên chạy Agent.');

    if (run.status === 'running') {
      run.revealedStepCount = Math.min(run.allSteps.length, run.revealedStepCount + 1);
      if (run.revealedStepCount >= run.allSteps.length) {
        run.status = run.finalStatus;
      }
      persist();
    }
    return toPublicRun(run);
  },

  async answerAgentQuestion(
    runId: string,
    payload: { skill_code: string; answer: AnswerValue }
  ): Promise<Run> {
    const s = requireSession();
    const run = s.runs[runId];
    if (!run) throw new Error('Không tìm thấy phiên chạy Agent.');

    const { skill_code, answer } = payload;
    if (!s.askedSkills.includes(skill_code)) {
      s.askedSkills.push(skill_code);
    }

    const label = SKILL_LABELS[skill_code] ?? skill_code;
    if (answer === 'done' || answer === 'learning') {
      s.skillStatus[skill_code] = {
        status: 'yes',
        source: 'self',
        quote:
          answer === 'done'
            ? `Người dùng xác nhận đã làm thực tế kỹ năng ${label}.`
            : `Người dùng xác nhận đang mới học kỹ năng ${label}.`,
      };
    } else if (answer === 'no') {
      s.skillStatus[skill_code] = {
        status: 'no',
        source: 'self',
        quote: `Người dùng xác nhận chưa có kỹ năng ${label}.`,
      };
    }

    const { cards: recCards, scoredForGain } = buildRecommendationCards(s);
    const nextQ = selectAdaptiveQuestion(s, scoredForGain);

    const answerLabel =
      answer === 'done'
        ? 'Đã làm thực tế'
        : answer === 'learning'
          ? 'Mới học'
          : answer === 'no'
            ? 'Chưa'
            : 'Bỏ qua';

    const prevStepCount = run.allSteps.length;
    run.allSteps.push({
      tool: 'match_profile',
      status: 'ok',
      summary: `Cập nhật "${label}" (${answerLabel}) và tính lại điểm phù hợp, độ sẵn sàng.`,
    });

    const nextCards: Card[] = [
      {
        type: 'text',
        text: `Đã cập nhật kỹ năng **${label}** và xếp hạng lại danh sách cuộc thi.`,
      },
      ...recCards,
    ];

    let nextFinalStatus: Run['status'];
    if (nextQ) {
      run.allSteps.push({
        tool: 'select_question',
        status: 'ok',
        summary: `Chọn câu hỏi tiếp theo về "${SKILL_LABELS[nextQ.skill_code] ?? nextQ.skill_code}" để chốt gợi ý chính xác hơn.`,
      });
      nextCards.push({
        type: 'question',
        skill_code: nextQ.skill_code,
        text: nextQ.text,
      });
      nextFinalStatus = 'waiting_answer';
    } else {
      // Offer HITL approval to save top recommendation
      const topComp =
        MOCK_COMPETITIONS.find((c) => c.id === recCards[0]?.competition_id) ?? MOCK_COMPETITIONS[0];
      const approvalId = uid('appr');
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
      const existingSaved = s.profile.saved_competitions ?? [];
      const approvalRecord: PendingApprovalRecord = {
        approval_id: approvalId,
        run_id: runId,
        tool: 'save_competition',
        before: { saved_competitions: existingSaved.map((x) => x.title) },
        after: { saved_competitions: [...existingSaved.map((x) => x.title), topComp.title], reminder_before: topComp.deadline },
        reason: `Đã đủ thông tin để chốt gợi ý hàng đầu: lưu ${topComp.title} và đặt nhắc hạn.`,
        expires_at: expiresAt,
        executed: false,
        payload: {
          savedItem: { competition_id: topComp.id, title: topComp.title, reminder_at: topComp.deadline },
        },
      };
      s.approvals[approvalId] = approvalRecord;
      run.allSteps.push({
        tool: 'save_competition',
        status: 'ok',
        summary: `Tạo đề xuất chờ duyệt lưu ${topComp.title}.`,
      });
      nextCards.push({
        type: 'approval',
        approval_id: approvalId,
        tool: 'save_competition',
        before: approvalRecord.before,
        after: approvalRecord.after,
        reason: approvalRecord.reason,
        expires_at: expiresAt,
      });
      nextFinalStatus = 'waiting_approval';
    }

    run.status = 'running';
    run.finalStatus = nextFinalStatus;
    run.revealedStepCount = prevStepCount + 1;
    run.finalCards = nextCards;
    persist();
    return toPublicRun(run);
  },

  async decideApproval(
    approvalId: string,
    payload: { decision: ApprovalDecision; edited: unknown | null }
  ): Promise<Run> {
    const s = requireSession();
    const record = s.approvals[approvalId];
    if (!record) {
      throw new Error('Không tìm thấy đề xuất duyệt hoặc đề xuất đã hết hạn.');
    }
    if (record.executed) {
      throw new Error('Đề xuất này đã được xử lý trước đó (mỗi đề xuất chỉ thực thi một lần).');
    }
    if (Date.now() > new Date(record.expires_at).getTime()) {
      throw new Error('Đề xuất đã hết hạn phê duyệt.');
    }

    const run = s.runs[record.run_id];
    record.executed = true;

    if (payload.decision === 'reject') {
      run.allSteps.push({
        tool: record.tool,
        status: 'ok',
        summary: 'Người dùng đã từ chối đề xuất — dữ liệu giữ nguyên không thay đổi.',
      });
      run.finalCards = [
        {
          type: 'text',
          text: `Đã hủy đề xuất **${record.tool}**. Hồ sơ và Portfolio của bạn không có bất kỳ thay đổi nào.`,
        },
      ];
      run.status = 'done';
      run.finalStatus = 'done';
      run.revealedStepCount = run.allSteps.length;
      persist();
      return toPublicRun(run);
    }

    // Approved! Apply mutation once
    if (record.tool === 'publish_portfolio') {
      const baseStudy = record.payload.caseStudy as CaseStudy;
      const editedClaims =
        payload.edited &&
        typeof payload.edited === 'object' &&
        'claims' in payload.edited &&
        Array.isArray((payload.edited as { claims: { text: string; evidence_ids?: string[] }[] }).claims)
          ? (payload.edited as { claims: { text: string; evidence_ids?: string[] }[] }).claims.map(
              (c, idx) => {
                const orig = baseStudy.claims[idx];
                const changed = !orig || orig.text.trim() !== c.text.trim();
                return {
                  text: c.text.trim(),
                  evidence_ids: orig?.evidence_ids ?? c.evidence_ids ?? [],
                  source: (changed ? 'self' : orig.source ?? 'self') as 'organizer' | 'github' | 'self',
                };
              }
            )
          : baseStudy.claims;

      const finalStudy: CaseStudy = { ...baseStudy, claims: editedClaims };
      s.portfolio.unshift(finalStudy);
      run.allSteps.push({
        tool: 'publish_portfolio',
        status: 'ok',
        summary: `Đã thực thi sau khi người dùng duyệt: thêm "${finalStudy.title}" vào Portfolio.`,
      });
      run.finalCards = [
        {
          type: 'text',
          text: `Đã lưu Case Study **${finalStudy.title}** vào mục **Projects / Portfolio** trên hồ sơ của bạn!`,
        },
      ];
    } else if (record.tool === 'update_profile') {
      const editedSkillset =
        payload.edited &&
        typeof payload.edited === 'object' &&
        'skillset' in payload.edited &&
        Array.isArray((payload.edited as { skillset: string[] }).skillset)
          ? (payload.edited as { skillset: string[] }).skillset.slice(0, 5)
          : (record.payload.skillset as string[]).slice(0, 5);

      s.profile.skillset = editedSkillset;
      run.allSteps.push({
        tool: 'update_profile',
        status: 'ok',
        summary: `Đã cập nhật skillset (${editedSkillset.join(', ')}) sau khi người dùng duyệt.`,
      });
      run.finalCards = [
        {
          type: 'text',
          text: `Đã cập nhật kỹ năng nổi bật trên hồ sơ thành: **${editedSkillset.join(', ')}**.`,
        },
      ];
    } else if (record.tool === 'save_competition') {
      const baseSavedItem = record.payload.savedItem as {
        competition_id: string;
        title: string;
        reminder_at: string;
      };
      const editedReminder =
        payload.edited &&
        typeof payload.edited === 'object' &&
        'reminder_at' in payload.edited &&
        typeof (payload.edited as { reminder_at?: string }).reminder_at === 'string' &&
        (payload.edited as { reminder_at: string }).reminder_at.trim()
          ? (payload.edited as { reminder_at: string }).reminder_at.trim()
          : baseSavedItem.reminder_at;
      const savedItem = { ...baseSavedItem, reminder_at: editedReminder };
      const existing = s.profile.saved_competitions ?? [];
      if (!existing.some((x) => x.competition_id === savedItem.competition_id)) {
        s.profile.saved_competitions = [...existing, savedItem];
      }
      // Also record "save" (+3) behavior for future personalization
      s.events = s.events ?? [];
      s.events.push({ competition_id: savedItem.competition_id, type: 'save', timestamp: Date.now() });
      run.allSteps.push({
        tool: 'save_competition',
        status: 'ok',
        summary: `Đã lưu cuộc thi "${savedItem.title}" và đặt nhắc hạn ${savedItem.reminder_at}.`,
      });
      run.finalCards = [
        {
          type: 'text',
          text: `Đã lưu **${savedItem.title}** vào mục **Your Activities** kèm lịch nhắc vào ngày ${savedItem.reminder_at}.`,
        },
      ];
    } else if (record.tool === 'save_team_plan') {
      const teamId = String(record.payload.team_id);
      const team = s.teams?.[teamId];
      if (team) {
        const tasks = (record.payload.tasks as TeamTask[]).map((t) => ({ ...t, status: 'todo' as const }));
        team.plan = { id: uid('plan'), team_id: teamId, version: (team.plan?.version ?? 0) + 1, status: 'approved' };
        team.tasks = tasks;
        team.status = 'working';
      }
      run.allSteps.push({ tool: 'save_team_plan', status: 'ok', summary: 'Đã lưu kế hoạch nhóm thành backlog chính thức.' });
      run.finalCards = [{ type: 'text', text: 'Đã lưu kế hoạch và phân công việc vào **Backlog** của nhóm!' }];
    } else if (record.tool === 'report_task_done') {
      const teamId = String(record.payload.team_id);
      const taskId = String(record.payload.task_id);
      const team = s.teams?.[teamId];
      const task = team?.tasks.find((t) => t.id === taskId);
      if (task && team) {
        task.status = 'done';
        task.approved_by = team.members.length > 1 ? team.members.find((m) => m.user_id !== task.assignee_id)?.user_id ?? s.profile.id : s.profile.id;
        task.independent_verified = team.members.length > 1;
      }
      run.allSteps.push({ tool: 'report_task_done', status: 'ok', summary: `Đã xác nhận hoàn thành nhiệm vụ "${task?.title ?? taskId}".` });
      run.finalCards = [{ type: 'text', text: `Đã cập nhật nhiệm vụ **${task?.title ?? taskId}** sang trạng thái **Hoàn thành**.` }];
    } else if (record.tool === 'propose_contribution') {
      const teamId = String(record.payload.team_id);
      const team = s.teams?.[teamId];
      const contrib = record.payload.contribution as TeamContributionRecord;
      if (team && contrib) {
        const existingIdx = team.contributions.findIndex((c) => c.user_id === contrib.user_id);
        const approvedRec: TeamContributionRecord = { ...contrib, status: 'approved' };
        if (existingIdx >= 0) team.contributions[existingIdx] = approvedRec;
        else team.contributions.push(approvedRec);
        team.status = 'finalized';
      }
      run.allSteps.push({ tool: 'propose_contribution', status: 'ok', summary: 'Đã chốt điểm đóng góp của bạn (nguồn: nhóm xác nhận).' });
      run.finalCards = [{ type: 'text', text: 'Đã xác nhận phần điểm đóng góp của bạn trong nhóm!' }];
    } else if (record.tool === 'add_contribution_to_profile') {
      const entry = record.payload.profileContribution as NonNullable<Profile['contributions']>[number];
      s.profile.contributions = s.profile.contributions ?? [];
      if (!s.profile.contributions.some((c) => c.team_id === entry.team_id)) {
        s.profile.contributions.unshift(entry);
      }
      run.allSteps.push({ tool: 'add_contribution_to_profile', status: 'ok', summary: 'Đã thêm điểm đóng góp vào hồ sơ cá nhân.' });
      run.finalCards = [{ type: 'text', text: 'Đã thêm bằng chứng đóng góp (nguồn **Nhóm xác nhận**) vào **Hồ sơ & Portfolio** của bạn!' }];
    }

    run.status = 'running';
    run.finalStatus = 'done';
    run.revealedStepCount = Math.max(1, run.allSteps.length - 1);
    persist();
    return toPublicRun(run);
  },

  async deleteMyData(): Promise<void> {
    session = null;
    persist();
  },

  async answerAgentQuestionStream(
    runId: string,
    payload: { skill_code: string; answer: AnswerValue },
    onStep: (message: string) => void
  ): Promise<Run> {
    const label = SKILL_LABELS[payload.skill_code] ?? payload.skill_code;
    onStep(`Đang cập nhật kỹ năng ${label} vào hồ sơ...`);
    await new Promise((r) => setTimeout(r, 380));
    onStep('Đang tính lại độ phù hợp và độ sẵn sàng các cuộc thi...');
    await new Promise((r) => setTimeout(r, 380));
    return this.answerAgentQuestion(runId, payload);
  },

  async requestTeamMatch(competitionId: string): Promise<TeamMatch> {
    const comp = MOCK_COMPETITIONS.find((c) => c.id === competitionId) ?? MOCK_COMPETITIONS[0];
    return {
      id: uid('tm'),
      competition_id: comp.id,
      competition_title: comp.title,
      status: 'matched',
      joined: false,
      teammates: [
        {
          id: 'tm-1',
          name: 'Phạm Thu Hà',
          school: 'Đại học Kinh tế Quốc dân',
          role: 'Product & Pitching',
          skills: ['pitch', 'market_research'],
          skill_labels: ['Thuyết trình', 'Nghiên cứu thị trường'],
          bio: 'Mạnh kể chuyện sản phẩm và làm slide thuyết trình.',
        },
        {
          id: 'tm-2',
          name: 'Đỗ Gia Bảo',
          school: 'Đại học Bách khoa Hà Nội',
          role: 'UI/UX & Frontend',
          skills: ['ui_ux', 'frontend_web'],
          skill_labels: ['Thiết kế UI/UX', 'Giao diện Web'],
          bio: 'Chuyên thiết kế Figma prototype nhanh và dựng giao diện React.',
        },
      ],
      covered_skills: ['Thuyết trình', 'Thiết kế UI/UX', 'Nghiên cứu thị trường'],
      reason: `Bù các kỹ năng còn thiếu cho ${comp.title} để tạo đội cân bằng.`,
    };
  },

  async confirmJoinTeam(matchId: string): Promise<TeamMatch> {
    return {
      id: matchId,
      competition_id: 'c1',
      competition_title: 'Cuộc thi đã chọn',
      status: 'matched',
      joined: true,
      teammates: [],
      covered_skills: [],
      reason: '',
    };
  },

  async leaveTeam(_matchId: string): Promise<{ ok: boolean; competition_id: string }> {
    return { ok: true, competition_id: 'c1' };
  },

  async getNotifications(): Promise<{ notifications: NotificationItem[]; team_matches: TeamMatch[] }> {
    return { notifications: [], team_matches: [] };
  },

  openNotificationStream(
    _onTeamMatch: (payload: { notification: NotificationItem; team_match: TeamMatch }) => void
  ): () => void {
    return () => {};
  },

  // ---- Team Workspace ("Template") Mock APIs ----
  async createTeam(contestId: string): Promise<Team> {
    const s = requireSession();
    s.teams = s.teams ?? {};
    const comp = MOCK_COMPETITIONS.find((c) => c.id === contestId) ?? MOCK_COMPETITIONS[0];
    const teamId = uid('team');
    const team: Team = {
      id: teamId,
      name: `Nhóm ${comp.title}`,
      contest_id: comp.id,
      contest_title: comp.title,
      status: 'forming',
      submission_link: null,
      members: [
        {
          user_id: s.profile.id,
          name: s.profile.name,
          role: 'leader',
          cv_consent: s.profile.consent.read_cv,
          invite_status: 'accepted',
          cv_uploaded: Boolean(s.profile.cv_url),
        },
      ],
      plan: null,
      tasks: [],
      analysis: null,
      contributions: [],
    };
    s.teams[teamId] = team;
    persist();
    return structuredClone(team);
  },

  async getTeam(teamId: string): Promise<Team> {
    const s = requireSession();
    const team = s.teams?.[teamId];
    if (!team) throw new Error('Không tìm thấy không gian nhóm.');
    return structuredClone(team);
  },

  async inviteTeamMember(teamId: string, userId: string): Promise<Team> {
    const s = requireSession();
    const team = s.teams?.[teamId];
    if (!team) throw new Error('Không tìm thấy không gian nhóm.');
    if (team.members.length >= TEAM_MAX_MEMBERS) {
      throw new Error(`Nhóm đã đủ tối đa ${TEAM_MAX_MEMBERS} thành viên.`);
    }
    if (team.members.some((m) => m.user_id === userId)) {
      return structuredClone(team);
    }
    const seed = MOCK_PROFILES[userId as ProfileId];
    team.members.push({
      user_id: userId,
      name: seed?.profile.name ?? userId,
      role: 'member',
      cv_consent: false, // Must consent explicitly before CV analysis (Section 4)
      invite_status: 'accepted',
      cv_uploaded: Boolean(seed?.profile.cv_url),
    });
    persist();
    return structuredClone(team);
  },

  async updateMyTeamCvConsent(teamId: string, cvConsent: boolean): Promise<void> {
    const s = requireSession();
    const team = s.teams?.[teamId];
    if (!team) throw new Error('Không tìm thấy không gian nhóm.');
    const me = team.members.find((m) => m.user_id === s.profile.id);
    if (me) me.cv_consent = cvConsent;
    persist();
  },

  async uploadTeamMemberCv(teamId: string, userId: string, _file: File): Promise<void> {
    const s = requireSession();
    const team = s.teams?.[teamId];
    if (!team) throw new Error('Không tìm thấy không gian nhóm.');
    const member = team.members.find((m) => m.user_id === userId);
    if (!member) throw new Error('Thành viên không thuộc nhóm này.');
    member.cv_uploaded = true;
    persist();
  },

  async sendTeamProgressMessage(teamId: string, text: string): Promise<Run> {
    const s = requireSession();
    const team = s.teams?.[teamId];
    if (!team) throw new Error('Không tìm thấy không gian nhóm.');

    const runId = uid('run');
    const myTodoTasks = team.tasks.filter(
      (t) => t.assignee_id === s.profile.id && t.status !== 'done'
    );
    const lower = text.toLowerCase();
    const matched = myTodoTasks.find((t) =>
      t.title
        .toLowerCase()
        .split(/\s+/)
        .some((w) => w.length >= 4 && lower.includes(w))
    ) ?? (lower.includes('xong') && myTodoTasks.length === 1 ? myTodoTasks[0] : null);

    if (!matched) {
      const run: InternalRunState = {
        id: runId,
        status: 'done',
        finalStatus: 'done',
        allSteps: [
          { tool: 'get_team', status: 'ok', summary: 'Đọc danh sách việc được giao cho bạn trong backlog.' },
        ],
        revealedStepCount: 1,
        finalCards: [
          {
            type: 'text',
            text:
              myTodoTasks.length > 0
                ? `Tin nhắn chưa khớp rõ với việc nào trong danh sách của bạn (${myTodoTasks.map((t) => t.title).join(', ')}). Bạn vui lòng nêu rõ tên việc đã hoàn thành nhé.`
                : 'Hiện bạn không còn việc nào ở trạng thái chờ làm trong backlog.',
          },
        ],
      };
      s.runs[runId] = run;
      persist();
      return toPublicRun(run);
    }

    matched.status = 'pending_done';
    matched.evidence_note = text;
    const approvalId = uid('appr');
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const needsOtherMember = team.members.length > 1;
    const approvalRecord: PendingApprovalRecord = {
      approval_id: approvalId,
      run_id: runId,
      tool: 'report_task_done',
      before: { task: matched.title, status: 'Chờ làm' },
      after: { task: matched.title, status: 'Hoàn thành', note: text },
      reason: needsOtherMember
        ? `Xác nhận hoàn thành "${matched.title}" (cần thành viên khác xác nhận nếu là việc của chủ nhóm).`
        : `Xác nhận hoàn thành "${matched.title}" (nhóm 1 người — chưa có người xác nhận độc lập).`,
      expires_at: expiresAt,
      executed: false,
      payload: { team_id: teamId, task_id: matched.id },
    };
    s.approvals[approvalId] = approvalRecord;

    const run: InternalRunState = {
      id: runId,
      status: 'waiting_approval',
      finalStatus: 'waiting_approval',
      allSteps: [
        { tool: 'get_team', status: 'ok', summary: 'Đọc backlog nhóm.' },
        { tool: 'report_task_done', status: 'ok', summary: `Đối chiếu khớp việc "${matched.title}", tạo đề xuất chờ duyệt.` },
      ],
      revealedStepCount: 2,
      finalCards: [
        { type: 'text', text: `Mình thấy tin nhắn khớp với nhiệm vụ **${matched.title}**. Chờ xác nhận để đánh dấu hoàn thành.` },
        {
          type: 'approval',
          approval_id: approvalId,
          tool: 'report_task_done',
          before: approvalRecord.before,
          after: approvalRecord.after,
          reason: approvalRecord.reason,
          expires_at: expiresAt,
        },
      ],
    };
    s.runs[runId] = run;
    persist();
    return toPublicRun(run);
  },

  async submitTeamWork(teamId: string, submissionLink: string): Promise<Team> {
    const s = requireSession();
    const team = s.teams?.[teamId];
    if (!team) throw new Error('Không tìm thấy không gian nhóm.');
    team.submission_link = submissionLink.trim();
    team.status = 'submitted';
    team.contributions = team.members.map((m) =>
      calculateContributionScore({
        tasks: team.tasks,
        userId: m.user_id,
        memberCount: team.members.length,
      })
    );
    persist();
    return structuredClone(team);
  },

  async setTeamTopic(teamId: string, payload: { title: string; summary: string }): Promise<Team> {
    const s = requireSession();
    const team = s.teams?.[teamId];
    if (!team) throw new Error('Không tìm thấy không gian nhóm.');
    team.topic = {
      title: payload.title.trim(),
      summary: payload.summary.trim(),
      source: 'manual',
    };
    persist();
    return structuredClone(team);
  },

  async uploadTeamTopicFile(teamId: string, file: File): Promise<Team> {
    const text = await file.text().catch(() => '');
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    return this.setTeamTopic(teamId, {
      title: lines[0] || file.name,
      summary: lines.slice(1).join('\n'),
    });
  },

  async sendTeamGroupChat(teamId: string, text: string) {
    const s = requireSession();
    const team = s.teams?.[teamId];
    if (!team) throw new Error('Không tìm thấy không gian nhóm.');
    const isNoise = /^(ok+|oke+|haha+|hi+|chào|ăn cơm chưa|ừ+|uh+)$/i.test(text.trim());
    const category: 'noise' | 'topic' | 'progress' | 'plan' = isNoise
      ? 'noise'
      : /xong|hoàn thành|done/i.test(text)
      ? 'progress'
      : /phân công|chia việc|kế hoạch/i.test(text)
      ? 'plan'
      : 'topic';
    team.chat_log = [
      ...(team.chat_log ?? []),
      {
        id: `msg-${Date.now()}`,
        sender_id: s.profile.id,
        sender_name: s.profile.name,
        role: 'user',
        text,
        category,
        stage: 'regex',
      },
    ];
    let run: Run | null = null;
    if (category === 'progress') {
      run = await this.sendTeamProgressMessage(teamId, text);
    } else if (category === 'topic') {
      team.topic = { title: text.slice(0, 140), summary: text, source: 'chat_extracted' };
    }
    persist();
    return {
      team: structuredClone(team),
      filter: { category, stage: 'regex', reason: 'Phân loại cục bộ (mock).' },
      run,
    };
  },

  async sendTeamGroupChatStream(
    teamId: string,
    text: string,
    onStep: (message: string) => void,
    signal?: AbortSignal
  ) {
    onStep('Đang lọc tin nhắn bằng biểu thức chính quy (Regex)...');
    await new Promise((r) => setTimeout(r, 320));
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    onStep('Bộ đánh giá Judge đang tách tin nhắn thường và nội dung chính...');
    await new Promise((r) => setTimeout(r, 320));
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    return this.sendTeamGroupChat(teamId, text);
  },

  async getTeamQueueStatus() {
    return { status: 'idle' as const };
  },

  async joinTeamQueue(contestId: string) {
    return { status: 'searching' as const, contest_id: contestId, contest_title: contestId };
  },

  async cancelTeamQueue() {
    return { status: 'idle' as const };
  },

  async respondTeamQueue(_matchId: string, _accept: boolean) {
    return { status: 'idle' as const };
  },

  openRealtimeSocket(
    _onEvent: (event: string, data: Record<string, unknown>) => void
  ): { subscribeTeam: (teamId: string) => void; close: () => void } {
    return {
      subscribeTeam() {},
      close() {},
    };
  },

  async listMyTeams(): Promise<{ items: Team[] }> {
    return { items: [] };
  },

  async leaveWorkspaceTeam(_teamId: string): Promise<{ ok: boolean }> {
    return { ok: true };
  },

  async generateTeamPlan(teamId: string): Promise<Team> {
    return this.getTeam(teamId);
  },

  async summarizeTeamDiscussion(teamId: string, _feedback = ''): Promise<Team> {
    return this.getTeam(teamId);
  },

  async electTeamLeader(teamId: string, _candidateId: string): Promise<Team> {
    return this.getTeam(teamId);
  },

  async uploadMyTeamCv(_teamId: string, _file: File): Promise<void> {
    // no-op in mock
  },

  getTeamStreamUrl(_teamId: string): string {
    return '';
  },

  async registerAccount(payload: { name: string; email: string; password: string }) {
    return {
      ok: true,
      email: payload.email,
      requires_verification: true,
      delivery: 'preview' as const,
      dev_otp_preview: '123456',
      message: 'Mock OTP: 123456',
    };
  },

  async verifyEmail(_payload: { email: string; code: string }) {
    const user = await this.loginDemo('it');
    return { user, verified: true };
  },

  async resendVerification(_email: string) {
    return { ok: true, delivery: 'preview' as const, dev_otp_preview: '123456', message: 'Mock OTP: 123456' };
  },

  async loginAccount(_payload: { email: string; password: string }) {
    const user = await this.loginDemo('it');
    return { user };
  },

  async forgotPassword(email: string) {
    return { ok: true, email, delivery: 'preview' as const, dev_otp_preview: '654321', message: 'Mock reset OTP: 654321' };
  },

  async resetPassword(_payload: { email: string; code: string; new_password: string }) {
    return { ok: true, message: 'Đặt lại mật khẩu thành công (mock).' };
  },

  async logoutAccount(): Promise<void> {
    // no-op in mock
  },

  async updateMyProfile(payload: {
    name: string;
    bio: string;
    tribe: string;
    school: string;
    province: string;
    dob: string;
    gender: string;
    domains: string[];
    skillset: string[];
  }): Promise<Profile> {
    const cur = await this.getProfile();
    return { ...cur, ...payload };
  },
};
