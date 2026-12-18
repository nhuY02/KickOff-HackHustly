import type {
  AnswerValue,
  ApiErrorBody,
  ApprovalDecision,
  BehaviorType,
  CaseStudy,
  Competition,
  Consent,
  EmailDigestPreview,
  NotificationItem,
  NotificationPrefs,
  Profile,
  ProfileId,
  Run,
  Team,
  TeamChatResponse,
  TeamMatch,
  TeamQueueState,
  User,
} from '../types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api').replace(
  /\/$/,
  ''
);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const data = (await response.json().catch(() => null)) as T | ApiErrorBody | null;

  if (!response.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && data.error?.message
        ? data.error.message
        : `Lỗi máy chủ (${response.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}

export const realApi = {
  loginDemo(profileId: ProfileId): Promise<User> {
    return request<User | { user: User }>('/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ profile_id: profileId }),
    }).then((res) => ('user' in res ? res.user : res));
  },

  getProfile(): Promise<Profile> {
    return request('/me/profile');
  },

  updateMyProfile(payload: {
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
    return request('/me/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  updateConsent(consent: Consent): Promise<void> {
    return request('/me/consent', {
      method: 'PUT',
      body: JSON.stringify(consent),
    });
  },

  uploadCv(file: File): Promise<void> {
    const form = new FormData();
    form.append('file', file);
    return request('/me/cv', {
      method: 'POST',
      body: form,
    });
  },

  getCompetitions(): Promise<{ items: Competition[] }> {
    return request('/competitions');
  },

  getPortfolio(): Promise<{ items: CaseStudy[] }> {
    return request('/me/portfolio');
  },

  startAgentRun(message: string): Promise<Run> {
    return request('/agent/runs', {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
  },

  resetAgentChat(): Promise<void> {
    return request('/agent/reset', {
      method: 'POST',
    });
  },

  async startAgentRunStream(
    message: string,
    onStep: (step: { stage?: string; message: string }) => void,
    onDelta?: (chunk: string) => void,
    signal?: AbortSignal
  ): Promise<Run> {
    const response = await fetch(`${API_BASE}/agent/runs/stream`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
      signal,
    });

    if (!response.ok || !response.body) {
      return this.startAgentRun(message);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalRun: Run | null = null;
    let streamError: string | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        const lines = block.split('\n');
        let eventName = 'message';
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          if (line.startsWith('data:')) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        try {
          const parsed = JSON.parse(dataLine);
          if (eventName === 'step' && typeof parsed.message === 'string') {
            onStep({ stage: parsed.stage, message: parsed.message });
          } else if (eventName === 'delta' && typeof parsed.text === 'string' && onDelta) {
            onDelta(parsed.text);
          } else if (eventName === 'result') {
            finalRun = parsed as Run;
          } else if (eventName === 'error' && typeof parsed.message === 'string') {
            streamError = parsed.message;
          }
        } catch {
          // Ignore malformed chunk
        }
      }
    }

    if (streamError) {
      throw new Error(streamError);
    }
    if (!finalRun) {
      throw new Error('Không nhận được kết quả từ luồng xử lý của trợ lý AI.');
    }
    return finalRun;
  },

  getAgentRun(runId: string): Promise<Run> {
    return request(`/agent/runs/${encodeURIComponent(runId)}`);
  },

  answerAgentQuestion(
    runId: string,
    payload: { skill_code: string; answer: AnswerValue }
  ): Promise<Run> {
    return request(`/agent/runs/${encodeURIComponent(runId)}/answer`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async answerAgentQuestionStream(
    runId: string,
    payload: { skill_code: string; answer: AnswerValue },
    onStep: (message: string) => void
  ): Promise<Run> {
    const response = await fetch(
      `${API_BASE}/agent/runs/${encodeURIComponent(runId)}/answer/stream`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );

    if (!response.ok || !response.body) {
      return this.answerAgentQuestion(runId, payload);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalRun: Run | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        const lines = block.split('\n');
        let eventName = 'message';
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          if (line.startsWith('data:')) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        try {
          const parsed = JSON.parse(dataLine);
          if (eventName === 'step' && typeof parsed.message === 'string') {
            onStep(parsed.message);
          } else if (eventName === 'result') {
            finalRun = parsed as Run;
          }
        } catch {
          // Ignore malformed chunk
        }
      }
    }

    if (!finalRun) {
      throw new Error('Không nhận được kết quả cập nhật từ luồng xử lý.');
    }
    return finalRun;
  },

  recordBehavior(competitionId: string, type: BehaviorType): Promise<void> {
    return request('/me/events', {
      method: 'POST',
      body: JSON.stringify({ competition_id: competitionId, type }),
    });
  },

  requestTeamMatch(competitionId: string): Promise<TeamMatch> {
    return request('/me/team-match', {
      method: 'POST',
      body: JSON.stringify({ competition_id: competitionId }),
    });
  },

  confirmJoinTeam(matchId: string): Promise<TeamMatch> {
    return request(`/me/team-match/${encodeURIComponent(matchId)}/join`, {
      method: 'POST',
    });
  },

  leaveTeam(matchId: string): Promise<{ ok: boolean; competition_id: string }> {
    return request(`/me/team-match/${encodeURIComponent(matchId)}/leave`, {
      method: 'POST',
    });
  },

  getNotifications(): Promise<{
    notifications: NotificationItem[];
    team_matches: TeamMatch[];
    prefs?: NotificationPrefs;
    email_preview?: EmailDigestPreview;
  }> {
    return request('/me/notifications');
  },

  updateNotificationPrefs(prefs: NotificationPrefs): Promise<NotificationPrefs> {
    return request('/me/notifications/prefs', {
      method: 'PUT',
      body: JSON.stringify(prefs),
    });
  },

  scanNotifications(): Promise<{
    added_count: number;
    notifications: NotificationItem[];
    prefs: NotificationPrefs;
    email_preview: EmailDigestPreview;
  }> {
    return request('/me/notifications/scan', {
      method: 'POST',
    });
  },

  openRealtimeSocket(
    onEvent: (event: string, data: Record<string, unknown>) => void
  ): { subscribeTeam: (teamId: string) => void; close: () => void } {
    const wsUrl = `${API_BASE.replace(/^http/i, 'ws')}/ws`;
    let ws: WebSocket | null = null;
    let closed = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    const subscribedTeams = new Set<string>();

    const connect = () => {
      if (closed) return;
      ws = new WebSocket(wsUrl);
      ws.onopen = () => {
        for (const tid of subscribedTeams) {
          ws?.send(JSON.stringify({ action: 'subscribe_team', team_id: tid }));
        }
        if (pingTimer !== null) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws?.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ action: 'ping' }));
          }
        }, 25000);
      };
      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(ev.data) as { event?: string; data?: Record<string, unknown> };
          if (parsed.event && parsed.event !== 'pong' && parsed.event !== 'connected') {
            onEvent(parsed.event, parsed.data ?? {});
          }
        } catch {
          // ignore malformed frame
        }
      };
      ws.onclose = () => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return {
      subscribeTeam(teamId: string) {
        if (!teamId) return;
        subscribedTeams.add(teamId);
        if (ws?.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ action: 'subscribe_team', team_id: teamId }));
        }
      },
      close() {
        closed = true;
        if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
        if (pingTimer !== null) window.clearInterval(pingTimer);
        ws?.close();
      },
    };
  },

  openNotificationStream(
    onTeamMatch: (payload: { notification: NotificationItem; team_match: TeamMatch | null }) => void,
    onQueueEvent?: (event: 'queue_matched' | 'queue_update' | 'queue_confirmed' | 'queue_rejected', data: Record<string, unknown>) => void
  ): () => void {
    const es = new EventSource(`${API_BASE}/me/notifications/stream`, {
      withCredentials: true,
    });
    const listener = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as {
          notification: NotificationItem;
          team_match: TeamMatch | null;
        };
        if (parsed.notification) {
          onTeamMatch(parsed);
        }
      } catch {
        // Ignore parse error
      }
    };
    es.addEventListener('team_match', listener as EventListener);
    const queueEvents: ('queue_matched' | 'queue_update' | 'queue_confirmed' | 'queue_rejected')[] = [
      'queue_matched',
      'queue_update',
      'queue_confirmed',
      'queue_rejected',
    ];
    const qListeners = queueEvents.map((evName) => {
      const fn = (ev: MessageEvent) => {
        if (!onQueueEvent) return;
        try {
          onQueueEvent(evName, JSON.parse(ev.data) as Record<string, unknown>);
        } catch {
          // ignore
        }
      };
      es.addEventListener(evName, fn as EventListener);
      return [evName, fn] as const;
    });
    return () => {
      es.removeEventListener('team_match', listener as EventListener);
      for (const [evName, fn] of qListeners) {
        es.removeEventListener(evName, fn as EventListener);
      }
      es.close();
    };
  },

  decideApproval(
    approvalId: string,
    payload: { decision: ApprovalDecision; edited: unknown | null }
  ): Promise<Run> {
    return request(`/agent/approvals/${encodeURIComponent(approvalId)}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  deleteMyData(): Promise<void> {
    return request('/me/data', {
      method: 'DELETE',
    });
  },

  disconnectGithub(): Promise<void> {
    return request('/auth/github/disconnect', {
      method: 'POST',
    });
  },

  // ---- Team Workspace ("Template") APIs (TEAM_WORKSPACE_FEATURE.md Section 6) ----
  getTeamQueueStatus(): Promise<TeamQueueState> {
    return request('/teams/queue/status');
  },

  joinTeamQueue(contestId: string): Promise<TeamQueueState> {
    return request('/teams/queue/join', {
      method: 'POST',
      body: JSON.stringify({ contest_id: contestId }),
    });
  },

  cancelTeamQueue(): Promise<TeamQueueState> {
    return request('/teams/queue/cancel', {
      method: 'POST',
    });
  },

  respondTeamQueue(matchId: string, accept: boolean): Promise<TeamQueueState> {
    return request(`/teams/queue/${encodeURIComponent(matchId)}/respond`, {
      method: 'POST',
      body: JSON.stringify({ accept }),
    });
  },

  listMyTeams(): Promise<{ items: Team[] }> {
    return request('/teams');
  },

  createTeam(contestId: string): Promise<Team> {
    return request('/teams', {
      method: 'POST',
      body: JSON.stringify({ contest_id: contestId }),
    });
  },

  getTeam(teamId: string): Promise<Team> {
    return request(`/teams/${encodeURIComponent(teamId)}`);
  },

  inviteTeamMember(teamId: string, userId: string): Promise<Team> {
    return request(`/teams/${encodeURIComponent(teamId)}/members`, {
      method: 'POST',
      body: JSON.stringify({ user_id: userId }),
    });
  },

  updateMyTeamCvConsent(teamId: string, cvConsent: boolean): Promise<void> {
    return request(`/teams/${encodeURIComponent(teamId)}/members/me/consent`, {
      method: 'PUT',
      body: JSON.stringify({ cv_consent: cvConsent }),
    });
  },

  uploadMyTeamCv(teamId: string, file: File): Promise<void> {
    const form = new FormData();
    form.append('file', file);
    return request(`/teams/${encodeURIComponent(teamId)}/members/me/cv`, {
      method: 'POST',
      body: form,
    });
  },

  uploadTeamMemberCv(teamId: string, userId: string, file: File): Promise<void> {
    const form = new FormData();
    form.append('file', file);
    return request(`/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}/cv`, {
      method: 'POST',
      body: form,
    });
  },

  getTeamStreamUrl(teamId: string): string {
    return `${API_BASE}/teams/${encodeURIComponent(teamId)}/stream`;
  },

  registerAccount(payload: { name: string; email: string; password: string }): Promise<{
    ok: boolean;
    email: string;
    requires_verification: boolean;
    delivery: 'email' | 'preview';
    dev_otp_preview: string | null;
    message: string;
  }> {
    return request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  verifyEmail(payload: { email: string; code: string }): Promise<{ user: User; verified: boolean }> {
    return request('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  resendVerification(email: string): Promise<{
    ok: boolean;
    delivery?: 'email' | 'preview';
    dev_otp_preview?: string | null;
    message: string;
  }> {
    return request('/auth/resend-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  loginAccount(payload: { email: string; password: string }): Promise<{ user: User }> {
    return request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  forgotPassword(email: string): Promise<{
    ok: boolean;
    email: string;
    delivery: 'email' | 'preview';
    dev_otp_preview: string | null;
    message: string;
  }> {
    return request('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    });
  },

  resetPassword(payload: { email: string; code: string; new_password: string }): Promise<{
    ok: boolean;
    message: string;
  }> {
    return request('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  logoutAccount(): Promise<void> {
    return request('/auth/logout', { method: 'POST' });
  },

  sendTeamProgressMessage(teamId: string, text: string): Promise<Run> {
    return request(`/teams/${encodeURIComponent(teamId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },

  submitTeamWork(teamId: string, submissionLink: string): Promise<Team> {
    return request(`/teams/${encodeURIComponent(teamId)}/submit`, {
      method: 'POST',
      body: JSON.stringify({ submission_link: submissionLink }),
    });
  },

  leaveWorkspaceTeam(teamId: string): Promise<{ ok: boolean }> {
    return request(`/teams/${encodeURIComponent(teamId)}/leave`, {
      method: 'POST',
    });
  },

  setTeamTopic(teamId: string, payload: { title: string; summary: string }): Promise<Team> {
    return request(`/teams/${encodeURIComponent(teamId)}/topic`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  generateTeamPlan(teamId: string): Promise<Team> {
    return request(`/teams/${encodeURIComponent(teamId)}/plan`, {
      method: 'POST',
    });
  },

  summarizeTeamDiscussion(teamId: string, feedback = ''): Promise<Team> {
    return request(`/teams/${encodeURIComponent(teamId)}/summarize`, {
      method: 'POST',
      body: JSON.stringify({ feedback }),
    });
  },

  electTeamLeader(teamId: string, candidateId: string): Promise<Team> {
    return request(`/teams/${encodeURIComponent(teamId)}/elect-leader`, {
      method: 'POST',
      body: JSON.stringify({ candidate_id: candidateId }),
    });
  },

  uploadTeamTopicFile(teamId: string, file: File): Promise<Team> {
    const form = new FormData();
    form.append('file', file);
    return request(`/teams/${encodeURIComponent(teamId)}/topic/file`, {
      method: 'POST',
      body: form,
    });
  },

  sendTeamGroupChat(teamId: string, text: string): Promise<TeamChatResponse> {
    return request(`/teams/${encodeURIComponent(teamId)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },

  async sendTeamGroupChatStream(
    teamId: string,
    text: string,
    onStep: (message: string) => void,
    signal?: AbortSignal
  ): Promise<TeamChatResponse> {
    const response = await fetch(
      `${API_BASE}/teams/${encodeURIComponent(teamId)}/chat/stream`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        signal,
      }
    );

    if (!response.ok || !response.body) {
      return this.sendTeamGroupChat(teamId, text);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finalRes: TeamChatResponse | null = null;
    let streamError: string | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';

      for (const block of blocks) {
        const lines = block.split('\n');
        let eventName = 'message';
        let dataLine = '';
        for (const line of lines) {
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          if (line.startsWith('data:')) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        try {
          const parsed = JSON.parse(dataLine);
          if (eventName === 'step' && typeof parsed.message === 'string') {
            onStep(parsed.message);
          } else if (eventName === 'result') {
            finalRes = parsed as TeamChatResponse;
          } else if (eventName === 'error' && typeof parsed.message === 'string') {
            streamError = parsed.message;
          }
        } catch {
          // Ignore malformed chunk
        }
      }
    }

    if (streamError) {
      throw new Error(streamError);
    }
    if (!finalRes) {
      throw new Error('Không nhận được kết quả từ luồng xử lý của trợ lý nhóm.');
    }
    return finalRes;
  },
};
