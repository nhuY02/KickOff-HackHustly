export type ProfileId = 'it' | 'marketing' | 'newbie';
export type Goal = 'experience' | 'career' | 'prize' | 'certificate';
export type BehaviorType = 'register' | 'save' | 'view' | 'dismiss';
export type EvidenceSource = 'organizer' | 'github' | 'self' | 'team';
export type Confidence = 'low' | 'medium' | 'high';
export type AnswerValue = 'done' | 'learning' | 'no' | 'skip';
export type ApprovalDecision = 'approve' | 'reject';
export type RunStatus =
  | 'running'
  | 'waiting_answer'
  | 'waiting_approval'
  | 'done'
  | 'failed';

export interface User {
  id: string;
  name: string;
  profile_id?: ProfileId;
}

export interface Consent {
  read_cv: boolean;
  read_github: boolean;
}

export interface SocialLink {
  label: string;
  url: string;
}

export interface ProfileProject {
  id: string;
  title: string;
  role: string;
  summary: string;
  repo_url?: string;
  tech_stack: string[];
}

export interface ProfileCompetitionHistory {
  id: string;
  team_id?: string;
  competition_id?: string;
  title: string;
  role: 'participant' | 'organizer';
  result: string;
  source?: EvidenceSource | 'team';
  submission_link?: string;
  evidence_quote?: string;
  year: number;
}

export interface ProfileContribution {
  id: string;
  team_id: string;
  contest_title: string;
  score: number | null;
  tasks_done: number;
  tasks_total: number;
  contests_count?: number;
  source: 'team';
  note?: string;
}

export interface Profile {
  id: string;
  name: string;
  bio: string;
  tribe: string;
  social_links: SocialLink[];
  dob: string;
  gender: string;
  province: string;
  school: string;
  cv_url: string | null;
  cv_filename?: string | null;
  domains: string[];
  skillset: string[]; // Max 5 on hustlyspace
  goal?: Goal;
  goals?: Goal[];
  projects: ProfileProject[];
  competitions_history: ProfileCompetitionHistory[];
  saved_competitions?: { competition_id: string; title: string; reminder_at: string }[];
  contributions?: ProfileContribution[];
  team_invite_id?: string;
  github_connected?: { username: string; profile_url: string } | null;
  consent: Consent;
}

export interface Competition {
  id: string;
  title: string;
  organizer?: string;
  tags: string[];
  required_skills: string[];
  eligible_years: number[];
  deadline: string;
  prize: string;
  summary?: string;
  challenge_tier?: 'beginner' | 'standard' | 'challenge';
  has_internship_track?: boolean;
  competitiveness_note?: string;
  is_mock: boolean;
}

export interface CaseStudyClaim {
  text: string;
  evidence_ids: string[];
  source?: EvidenceSource;
}

export interface CaseStudy {
  id: string;
  competition_id?: string;
  title?: string;
  tech_stack?: string[];
  claims: CaseStudyClaim[];
  published_at?: string;
}

export interface RunStep {
  tool: string;
  status: 'ok' | 'error';
  summary: string;
}

export interface TextCard {
  type: 'text';
  text: string;
}

export interface ReadinessBreakdownItem {
  label: string;
  points: number;
  reason: string;
}

export interface RecommendationCard {
  type: 'recommendation';
  competition_id: string;
  eligible: boolean;
  score: number | null;
  readiness: number | null;
  confidence: Confidence;
  strengths: string[];
  missing: string[];
  suggestions: string[];
  evidence: {
    quote: string;
    source: EvidenceSource;
    target_tab?: 'home' | 'projects' | 'activities';
    target_section?: string;
    target_label?: string;
  }[];
  breakdown?: ReadinessBreakdownItem[];
  position_badge?: string | null;
  competitiveness_note?: string;
  used_behavior?: boolean;
}

export interface QuestionCard {
  type: 'question';
  skill_code: string;
  text: string;
}

export interface ApprovalCard {
  type: 'approval';
  approval_id: string;
  tool: string;
  before: unknown;
  after: unknown;
  reason: string;
  expires_at: string;
}

export interface CaseStudyCard {
  type: 'case_study';
  id: string;
  title?: string;
  claims: { text: string; evidence_ids: string[]; source?: EvidenceSource | string }[];
}

export interface TeamAnalysisCard {
  type: 'team_analysis';
  members: {
    user_id: string;
    name?: string;
    strengths: string[];
    missing: string[];
    evidence: { quote: string; source: 'organizer' | 'github' | 'self' }[];
  }[];
  group?: {
    strengths: string[];
    missing: string[];
  };
}

export interface TeamPlanCard {
  type: 'team_plan';
  plan_id: string;
  tasks: {
    id: string;
    title: string;
    description?: string;
    assignee_id: string;
    assignee_name?: string;
    skill_codes: string[];
    weight: number;
  }[];
  group?: {
    strengths: string[];
    missing: string[];
  };
}

export interface ContributionCard {
  type: 'contribution';
  user_id: string;
  score: number | null;
  breakdown: { label: string; value: number }[];
  basis: { tasks_done: number; tasks_total: number };
}

export type Card =
  | TextCard
  | RecommendationCard
  | QuestionCard
  | ApprovalCard
  | CaseStudyCard
  | TeamAnalysisCard
  | TeamPlanCard
  | ContributionCard;

export interface Run {
  id: string;
  status: RunStatus;
  steps: RunStep[];
  cards: Card[];
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

export interface TeammateCandidate {
  id: string;
  name: string;
  school: string;
  role: string;
  skills: string[];
  skill_labels: string[];
  bio: string;
}

export interface TeamMatch {
  id: string;
  competition_id: string;
  competition_title: string;
  status: string;
  joined: boolean;
  teammates: TeammateCandidate[];
  covered_skills: string[];
  reason: string;
}

export interface NotificationPrefs {
  frequency: 'weekly_1' | 'weekly_2' | 'off';
  enabled: boolean;
}

export interface EmailDigestPreview {
  subject: string;
  frequency_label: string;
  items: { title: string; body: string }[];
}

export interface NotificationItem {
  id: string;
  type: 'team_match' | 'team_update' | 'competition_match' | 'deadline_reminder';
  match_id?: string;
  team_id?: string;
  competition_id?: string;
  title: string;
  body: string;
  reason?: string;
  read: boolean;
}

export interface TeamQueueMember {
  user_id: string;
  name: string;
  skills: string[];
  confirmed: boolean;
  is_me: boolean;
}

export interface TeamQueueState {
  status: 'idle' | 'searching' | 'matched_pending' | 'confirmed';
  match_id?: string;
  team_id?: string;
  contest_id?: string;
  contest_title?: string;
  i_confirmed?: boolean;
  members?: TeamQueueMember[];
  team?: Team;
}

export interface ChatSessionRecord {
  id: string;
  title: string;
  createdAt: string;
  runs: { prompt: string; run: Run }[];
}

export type TeamStatus = 'forming' | 'working' | 'submitted' | 'finalized';
export type TeamRole = 'leader' | 'member';
export type TeamTaskStatus = 'todo' | 'pending_done' | 'done';

export interface TeamMember {
  user_id: string;
  name?: string;
  role: TeamRole;
  cv_consent: boolean;
  invite_status?: 'accepted' | 'pending';
  cv_uploaded?: boolean;
  contribution_summary?: {
    tasks_done: number;
    tasks_total: number;
    contests_count: number;
    source_label: string;
  };
}

export interface TeamTask {
  id: string;
  plan_id: string;
  title: string;
  description?: string;
  skill_codes: string[];
  assignee_id: string;
  weight: number;
  status: TeamTaskStatus;
  evidence_note?: string | null;
  approved_by?: string | null;
  independent_verified?: boolean;
}

export interface TeamPlan {
  id: string;
  team_id: string;
  version: number;
  status: 'draft' | 'approved';
}

export interface TeamContributionRecord {
  user_id: string;
  score: number | null;
  breakdown: { label: string; value: number }[];
  basis: { tasks_done: number; tasks_total: number; team_tasks_done?: number; contests_count?: number };
  status: 'pending' | 'approved' | 'rejected';
  source: 'team';
  source_label?: string;
  independent_verified?: boolean;
  verification_note?: string;
  score_status?: string;
}

export interface TeamTopic {
  title: string;
  summary: string;
  source: 'manual' | 'upload' | 'chat_extracted';
  filename?: string | null;
  updated_by?: string;
}

export interface TeamChatMessage {
  id: string;
  sender_id: string;
  sender_name: string;
  role: 'user' | 'assistant';
  text: string;
  category: 'noise' | 'topic' | 'progress' | 'plan';
  stage?: string;
  reason?: string;
  run_id?: string;
}

export interface TeamChatResponse {
  team: Team;
  filter: {
    category: 'noise' | 'topic' | 'progress' | 'plan';
    stage: string;
    extracted_topic?: string | null;
    reason: string;
  };
  run: Run | null;
}

export interface Team {
  id: string;
  name: string;
  contest_id: string;
  contest_title?: string;
  status: TeamStatus;
  submission_link?: string | null;
  members: TeamMember[];
  plan?: TeamPlan | null;
  tasks: TeamTask[];
  analysis?: TeamAnalysisCard | null;
  contributions: TeamContributionRecord[];
  contribution_status?: string;
  topic?: TeamTopic | null;
  topic_draft?: {
    title: string;
    summary: string;
    suggested_tech: string[];
    revision: number;
  } | null;
  leader_elected?: boolean;
  leader_votes?: Record<string, string>;
  leader_vote_note?: string | null;
  suggested_tech?: string[];
  group_summary?: { members: string[]; combined_skills: string[] } | null;
  member_briefs?: Record<
    string,
    {
      name: string;
      bio: string;
      domains: string[];
      skillset: string[];
      verified_skills: string[];
      projects: string[];
    }
  >;
  chat_log?: TeamChatMessage[];
  pending_approvals?: ApprovalCard[];
}
