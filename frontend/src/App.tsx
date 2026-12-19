import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Bell, CheckCircle2, FolderKanban, Home, LayoutTemplate, LogIn, LogOut, Users, X } from 'lucide-react';
import { TEAM_FEATURE_ENABLED, TEAM_TAB_LABEL, USE_MOCK, api, mockAgentApi } from './api';
import { SKILL_LABELS } from './api/mockAgentData';
import { HustlyHomeView } from './components/HustlyHomeView';
import { ProjectsView } from './components/ProjectsView';
import { ActivitiesView } from './components/ActivitiesView';
import { TemplateWorkspaceView } from './components/TemplateWorkspaceView';
import { AgentDrawer } from './components/AgentDrawer';
import { AuthModal } from './components/AuthModal';
import { ModalDialog } from './components/ModalDialog';
import type {
  AnswerValue,
  ApprovalDecision,
  BehaviorType,
  CaseStudy,
  ChatSessionRecord,
  Competition,
  Consent,
  EmailDigestPreview,
  Goal,
  NotificationItem,
  NotificationPrefs,
  Profile,
  ProfileId,
  Run,
  Team,
  TeamMatch,
  TeamQueueState,
} from './types';

type MenuTab = 'home' | 'projects' | 'activities' | 'template';

const PROFILE_SWITCH_OPTIONS: { id: ProfileId; label: string }[] = [
  { id: 'it', label: 'Hồ sơ IT' },
  { id: 'marketing', label: 'Hồ sơ Marketing' },
  { id: 'newbie', label: 'Người mới' },
];

export function App() {
  const [activeTab, setActiveTab] = useState<MenuTab>('home');
  const [activeProfileId, setActiveProfileId] = useState<ProfileId | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [showDemoOptions, setShowDemoOptions] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [portfolio, setPortfolio] = useState<CaseStudy[]>([]);

  const [agentOpen, setAgentOpen] = useState(false);
  type ChatScope = 'home' | 'projects';
  const [runsByScope, setRunsByScope] = useState<Record<ChatScope, { prompt: string; run: Run }[]>>({
    home: [],
    projects: [],
  });
  const [historyByScope, setHistoryByScope] = useState<Record<ChatScope, ChatSessionRecord[]>>({
    home: [],
    projects: [],
  });
  const chatScope: ChatScope = activeTab === 'projects' ? 'projects' : 'home';
  const runs = runsByScope[chatScope];
  const chatHistory = historyByScope[chatScope];
  const setRunsFor = useCallback(
    (
      scope: ChatScope,
      updater:
        | { prompt: string; run: Run }[]
        | ((prev: { prompt: string; run: Run }[]) => { prompt: string; run: Run }[])
    ) => {
      setRunsByScope((prev) => ({
        ...prev,
        [scope]: typeof updater === 'function' ? updater(prev[scope]) : updater,
      }));
    },
    []
  );
  const setHistoryFor = useCallback(
    (scope: ChatScope, updater: (prev: ChatSessionRecord[]) => ChatSessionRecord[]) => {
      setHistoryByScope((prev) => ({ ...prev, [scope]: updater(prev[scope]) }));
    },
    []
  );
  const resetAllChats = useCallback(() => {
    setRunsByScope({ home: [], projects: [] });
    setHistoryByScope({ home: [], projects: [] });
    lastBackendScopeRef.current = null;
  }, []);
  const chatScopeRef = useRef<ChatScope>(chatScope);
  const lastBackendScopeRef = useRef<ChatScope | null>(null);
  chatScopeRef.current = chatScope;
  const [agentBusy, setAgentBusy] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [streamStatusText, setStreamStatusText] = useState<string | null>(null);
  const [streamDraftText, setStreamDraftText] = useState('');
  const [agentError, setAgentError] = useState<string | null>(null);

  // Team matching & realtime SSE notifications
  const [matchingCompIds, setMatchingCompIds] = useState<Set<string>>(new Set());
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [viewingCompetition, setViewingCompetition] = useState<Competition | null>(null);
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>({ frequency: 'weekly_2', enabled: true });
  const [emailPreview, setEmailPreview] = useState<EmailDigestPreview | null>(null);
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  const [notifScanNotice, setNotifScanNotice] = useState<string | null>(null);
  const [teamMatches, setTeamMatches] = useState<TeamMatch[]>([]);
  const [activeMatchModal, setActiveMatchModal] = useState<TeamMatch | null>(null);
  const [liveToast, setLiveToast] = useState<{ notif: NotificationItem; match: TeamMatch } | null>(null);

  // Team Workspace (Template tab)
  const [activeTeam, setActiveTeam] = useState<Team | null>(null);
  const [myWorkspaceTeams, setMyWorkspaceTeams] = useState<Team[]>([]);
  const [queueState, setQueueState] = useState<TeamQueueState>({ status: 'idle' });
  const [teamProgressRuns, setTeamProgressRuns] = useState<{ text: string; run: Run }[]>([]);
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamPendingMessage, setTeamPendingMessage] = useState<string | null>(null);
  const [teamStreamStatus, setTeamStreamStatus] = useState<string | null>(null);
  const [teamError, setTeamError] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [globalNotice, setGlobalNotice] = useState<string | null>(null);
  const switchSeqRef = useRef(0);
  const activeTeamIdRef = useRef<string | null>(null);
  const wsClientRef = useRef<{ subscribeTeam: (teamId: string) => void; close: () => void } | null>(null);
  const agentAbortRef = useRef<AbortController | null>(null);
  const teamAbortRef = useRef<AbortController | null>(null);
  activeTeamIdRef.current = activeTeam?.id ?? null;

  const refreshWorkspace = useCallback(async () => {
    const teamId = activeTeamIdRef.current;
    const [nextProfile, compsRes, portRes, notifRes, nextTeam, myTeamsRes, nextQueue] = await Promise.all([
      api.getProfile(),
      api.getCompetitions(),
      api.getPortfolio(),
      api.getNotifications().catch(() => ({ notifications: [], team_matches: [] })),
      teamId ? api.getTeam(teamId).catch(() => null) : Promise.resolve(null),
      TEAM_FEATURE_ENABLED ? api.listMyTeams().catch(() => ({ items: [] })) : Promise.resolve({ items: [] }),
      TEAM_FEATURE_ENABLED ? api.getTeamQueueStatus().catch(() => ({ status: 'idle' as const })) : Promise.resolve({ status: 'idle' as const }),
    ]);
    setProfile(nextProfile);
    setCompetitions(compsRes.items);
    setPortfolio(portRes.items);
    setQueueState(nextQueue);
    setMyWorkspaceTeams(myTeamsRes.items);
    if (teamId && nextTeam) {
      setActiveTeam(nextTeam);
    } else if (!teamId && myTeamsRes.items.length > 0) {
      setActiveTeam(myTeamsRes.items[0]);
    } else if (teamId && !nextTeam) {
      setActiveTeam(myTeamsRes.items[0] ?? null);
    }
    if (!USE_MOCK) {
      setNotifications(notifRes.notifications);
      setTeamMatches(notifRes.team_matches);
      if ('prefs' in notifRes && notifRes.prefs) setNotifPrefs(notifRes.prefs as NotificationPrefs);
      if ('email_preview' in notifRes && notifRes.email_preview) {
        setEmailPreview(notifRes.email_preview as EmailDigestPreview);
      }
    }
  }, []);

  const handleSwitchProfile = useCallback(
    async (profileId: ProfileId) => {
      const seq = ++switchSeqRef.current;
      setLoading(true);
      setGlobalError(null);
      setAgentError(null);
      setAgentOpen(false);
      setLiveToast(null);
      try {
        await api.loginDemo(profileId);
        const [nextProfile, compsRes, portRes, notifRes] = await Promise.all([
          api.getProfile(),
          api.getCompetitions(),
          api.getPortfolio(),
          api.getNotifications().catch(() => ({ notifications: [], team_matches: [] })),
        ]);
        if (switchSeqRef.current !== seq) return;
        // Atomically swap to the new profile without unmounting the layout (eliminates layout jump)
        setActiveProfileId(profileId);
        setProfile(nextProfile);
        setCompetitions(compsRes.items);
        setPortfolio(portRes.items);
        resetAllChats();
        setMatchingCompIds(new Set());
        setActiveTeam(null);
        setMyWorkspaceTeams([]);
        setTeamProgressRuns([]);
        setTeamError(null);
        if (!USE_MOCK) {
          setNotifications(notifRes.notifications);
          setTeamMatches(notifRes.team_matches);
          if ('prefs' in notifRes && notifRes.prefs) setNotifPrefs(notifRes.prefs as NotificationPrefs);
          if ('email_preview' in notifRes && notifRes.email_preview) {
            setEmailPreview(notifRes.email_preview as EmailDigestPreview);
          }
        } else {
          setNotifications([]);
          setTeamMatches([]);
          setEmailPreview(null);
        }
      } catch (err) {
        if (switchSeqRef.current !== seq) return;
        setProfile(null);
        setPortfolio([]);
        resetAllChats();
        setGlobalError(err instanceof Error ? err.message : 'Không thể chuyển hồ sơ mẫu.');
      } finally {
        if (switchSeqRef.current === seq) {
          setLoading(false);
        }
      }
    },
    []
  );

  // In Mock mode, restore or auto-load IT profile immediately.
  // In Real API mode, restore existing session cleanly when returning from GitHub OAuth callback.
  useEffect(() => {
    if (USE_MOCK) {
      const restored = mockAgentApi.getRestoredUser();
      if (restored?.profile_id) {
        setActiveProfileId(restored.profile_id);
        void refreshWorkspace();
        return;
      }
      void handleSwitchProfile('it');
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const ghStatus = params.get('github');
    const ghUser = params.get('user');
    if (ghStatus) {
      window.history.replaceState({}, '', window.location.pathname);
      if (ghStatus === 'connected') {
        setGlobalNotice(
          `Đã kết nối GitHub chính chủ${ghUser ? ` (@${ghUser})` : ''} và tự động quét các dự án công khai của bạn!`
        );
      } else if (ghStatus === 'cancelled') {
        setGlobalError('Bạn đã hủy kết nối GitHub.');
      } else {
        setGlobalError('Không thể hoàn tất kết nối GitHub lúc này. Vui lòng thử lại.');
      }
    }
    // Always restore active session cookie on reload or OAuth redirect
    void refreshWorkspace().catch(() => undefined);
  }, [handleSwitchProfile, refreshWorkspace]);

  // Poll GET /agent/runs/{id} every 1 second while the latest run is "running" (Section 10)
  const latestRun = runs[runs.length - 1]?.run;
  const latestRunId = latestRun?.id;
  const latestRunStatus = latestRun?.status;

  // Persistent bidirectional WebSocket (ws://.../api/ws) for instant matchmaking, team sync & notifications
  useEffect(() => {
    if (!profile?.id || USE_MOCK) return;
    const sock = api.openRealtimeSocket((evName, data) => {
      if (evName === 'team_match') {
        const notification = data.notification as NotificationItem | undefined;
        const team_match = (data.team_match ?? null) as TeamMatch | null;
        if (notification) {
          setNotifications((prev) =>
            prev.some((n) => n.id === notification.id) ? prev : [notification, ...prev]
          );
          if (team_match) {
            setTeamMatches((prev) =>
              prev.some((m) => m.id === team_match.id) ? prev : [team_match, ...prev]
            );
            setMatchingCompIds((prev) => {
              const next = new Set(prev);
              next.delete(team_match.competition_id);
              return next;
            });
            setLiveToast({ notif: notification, match: team_match });
          } else if (notification.team_id) {
            void api.getTeam(notification.team_id).then((fresh) => setActiveTeam(fresh)).catch(() => {});
            setGlobalNotice(`${notification.title}: ${notification.body}`);
          }
        }
      } else if (evName === 'team_status') {
        const msg = typeof data.message === 'string' ? data.message : null;
        setTeamStreamStatus(msg);
      } else if (evName === 'team_update') {
        const tid = typeof data.team_id === 'string' ? data.team_id : activeTeamIdRef.current;
        if (tid) {
          void api.getTeam(tid).then((fresh) => setActiveTeam(fresh)).catch(() => {});
        }
      } else if (evName === 'queue_matched' || evName === 'queue_update') {
        if (data.queue) setQueueState(data.queue as TeamQueueState);
        if (evName === 'queue_matched' && data.notification) {
          const notif = data.notification as NotificationItem;
          setNotifications((prev) => (prev.some((n) => n.id === notif.id) ? prev : [notif, ...prev]));
          setGlobalNotice(`${notif.title} — ${notif.body}`);
        }
      } else if (evName === 'queue_confirmed') {
        setQueueState({ status: 'idle' });
        const tid = typeof data.team_id === 'string' ? data.team_id : null;
        if (tid) {
          sock.subscribeTeam(tid);
          const enterTeam = (attempt = 0) => {
            void api
              .getTeam(tid)
              .then((fresh) => {
                setActiveTeam(fresh);
                setMyWorkspaceTeams((prev) =>
                  prev.some((t) => t.id === fresh.id)
                    ? prev.map((t) => (t.id === fresh.id ? fresh : t))
                    : [fresh, ...prev]
                );
                setActiveTab('template');
                setTeamError(null);
                setGlobalNotice(`Cả 2 đã xác nhận! Chào mừng vào phòng nhóm ${fresh.name}.`);
              })
              .catch(() => {
                if (attempt < 3) {
                  window.setTimeout(() => enterTeam(attempt + 1), 300);
                } else {
                  void api
                    .listMyTeams()
                    .then((res) => {
                      if (res.items.length > 0) {
                        setActiveTeam(res.items[0]);
                        setActiveTab('template');
                        setTeamError(null);
                      }
                    })
                    .catch(() => {});
                }
              });
          };
          enterTeam();
        }
      } else if (evName === 'queue_rejected') {
        setQueueState({ status: 'idle' });
        if (typeof data.message === 'string') setGlobalNotice(data.message);
      }
    });
    wsClientRef.current = sock;
    if (activeTeamIdRef.current) {
      sock.subscribeTeam(activeTeamIdRef.current);
    }
    return () => {
      sock.close();
      wsClientRef.current = null;
    };
  }, [profile?.id]);

  // Lightweight live sync while searching/confirming in matchmaking queue (guarantees instant sync even if SSE reconnects)
  useEffect(() => {
    if (USE_MOCK || !profile?.id) return;
    if (queueState.status !== 'searching' && queueState.status !== 'matched_pending') return;
    const timer = window.setInterval(async () => {
      try {
        const fresh = await api.getTeamQueueStatus();
        setQueueState(fresh);
        if (fresh.status === 'idle') {
          const myTeams = await api.listMyTeams().catch(() => ({ items: [] }));
          if (myTeams.items.length > 0) {
            setActiveTeam(myTeams.items[0]);
            setActiveTab('template');
          }
        }
      } catch {
        // ignore transient poll error
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [profile?.id, queueState.status]);

  // Keep Home Agent Drawer "Đang tìm đồng đội..." button synced with live Teammate queue
  useEffect(() => {
    if (USE_MOCK) return;
    if ((queueState.status === 'searching' || queueState.status === 'matched_pending') && queueState.contest_id) {
      setMatchingCompIds(new Set([queueState.contest_id]));
    } else {
      setMatchingCompIds(new Set());
    }
  }, [queueState.status, queueState.contest_id]);

  const handleRequestTeamMatch = async (competitionId: string) => {
    if (!USE_MOCK && TEAM_FEATURE_ENABLED) {
      setMatchingCompIds((prev) => new Set(prev).add(competitionId));
      setTeamError(null);
      try {
        const res = await api.joinTeamQueue(competitionId);
        setQueueState(res);
        if (res.status === 'matched_pending') {
          setAgentOpen(false);
          setActiveTab('template');
          setGlobalNotice(
            `Đã tìm thấy đồng đội cho ${res.contest_title ?? 'cuộc thi'}! Hãy xác nhận ghép nhóm bên dưới.`
          );
        } else {
          setGlobalNotice(
            `Đang tìm đồng đội cho ${res.contest_title ?? 'cuộc thi'} — bạn có thể theo dõi trực tiếp tại tab Teammate.`
          );
        }
      } catch (err) {
        setMatchingCompIds((prev) => {
          const next = new Set(prev);
          next.delete(competitionId);
          return next;
        });
        const msg = err instanceof Error ? err.message : 'Không thể bật ghép đội.';
        if (msg.includes('đã có nhóm')) {
          const existing = myWorkspaceTeams.find((t) => t.contest_id === competitionId);
          if (existing) {
            setActiveTeam(existing);
            setActiveTab('template');
            setAgentOpen(false);
            setGlobalNotice(`Bạn đã tham gia nhóm ${existing.name} cho cuộc thi này rồi.`);
            return;
          }
        }
        setAgentError(msg);
      }
      return;
    }

    setMatchingCompIds((prev) => new Set(prev).add(competitionId));
    try {
      const match = await api.requestTeamMatch(competitionId);
      if (USE_MOCK) {
        // Simulate realtime SSE push after 2.8s in mock mode
        window.setTimeout(() => {
          const notif: NotificationItem = {
            id: `notif-${Date.now()}`,
            type: 'team_match',
            match_id: match.id,
            title: `Đã tìm thấy đội phù hợp cho ${match.competition_title}!`,
            body: `Gợi ý ghép với ${match.teammates.map((t) => t.name).join(', ')} (bù ${match.covered_skills.slice(0, 3).join(', ')}).`,
            read: false,
          };
          setNotifications((prev) => [notif, ...prev]);
          setTeamMatches((prev) => [match, ...prev]);
          setMatchingCompIds((prev) => {
            const next = new Set(prev);
            next.delete(competitionId);
            return next;
          });
          setLiveToast({ notif, match });
        }, 2800);
      }
    } catch (err) {
      setMatchingCompIds((prev) => {
        const next = new Set(prev);
        next.delete(competitionId);
        return next;
      });
      setAgentError(err instanceof Error ? err.message : 'Không thể bật ghép đội.');
    }
  };

  const handleConfirmJoinTeam = async (matchId: string) => {
    try {
      const updated = await api.confirmJoinTeam(matchId);
      setTeamMatches((prev) =>
        prev.map((m) => (m.id === matchId ? { ...m, joined: updated.joined } : m))
      );
      setNotifications((prev) =>
        prev.map((n) => (n.match_id === matchId ? { ...n, read: true } : n))
      );
      setActiveMatchModal((prev) => (prev && prev.id === matchId ? { ...prev, joined: true } : prev));
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Không thể xác nhận tham gia đội.');
    }
  };

  const handleLeaveTeam = async (matchId: string) => {
    try {
      await api.leaveTeam(matchId);
      setTeamMatches((prev) => prev.filter((m) => m.id !== matchId));
      setNotifications((prev) => prev.filter((n) => n.match_id !== matchId));
      setActiveMatchModal((prev) => (prev && prev.id === matchId ? null : prev));
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Không thể rời đội thi.');
    }
  };

  const handleLeaveAndRematch = async (matchId: string, competitionId: string) => {
    await handleLeaveTeam(matchId);
    await handleRequestTeamMatch(competitionId);
  };

  const joinedTeams = !USE_MOCK && TEAM_FEATURE_ENABLED ? [] : teamMatches.filter((m) => m.joined);
  const joinedCompIds = new Set([
    ...joinedTeams.map((m) => m.competition_id),
    ...myWorkspaceTeams.map((t) => t.contest_id),
  ]);

  const handleOpenTeammate = (competitionId?: string) => {
    setAgentOpen(false);
    if (competitionId) {
      const matchTeam = myWorkspaceTeams.find((t) => t.contest_id === competitionId);
      if (matchTeam) {
        setActiveTeam(matchTeam);
      }
    }
    setActiveTab('template');
  };

  const handleHomeTeamButton = async (competitionId: string) => {
    if (!TEAM_FEATURE_ENABLED) return;
    if (USE_MOCK) {
      await handleCreateTeam(competitionId);
      return;
    }
    const existing = myWorkspaceTeams.find((t) => t.contest_id === competitionId);
    if (existing) {
      setActiveTeam(existing);
      setActiveTab('template');
      setAgentOpen(false);
      return;
    }
    await handleRequestTeamMatch(competitionId);
    setAgentOpen(false);
    setActiveTab('template');
  };

  // Poll GET /agent/runs/{id} while running (450ms in mock for smooth live streaming, 1000ms for real API per Section 10)
  useEffect(() => {
    if (!latestRunId || latestRunStatus !== 'running') return;
    const targetScope = chatScopeRef.current;
    const intervalMs = USE_MOCK ? 450 : 1000;
    const timer = window.setInterval(async () => {
      try {
        const updated = await api.getAgentRun(latestRunId);
        setRunsFor(targetScope, (prev) =>
          prev.map((entry) =>
            entry.run.id === latestRunId ? { ...entry, run: updated } : entry
          )
        );
        if (updated.status === 'done' || updated.status === 'waiting_approval') {
          await refreshWorkspace();
        }
      } catch (err) {
        setAgentError(err instanceof Error ? err.message : 'Lỗi khi cập nhật trạng thái Agent.');
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [latestRunId, latestRunStatus, setRunsFor]);

  const handleUpdateConsent = async (consent: Consent) => {
    setLoading(true);
    try {
      await api.updateConsent(consent);
      const nextProfile = await api.getProfile();
      setProfile(nextProfile);
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateGoals = async (goals: Goal[]) => {
    if (USE_MOCK) {
      const updated = await mockAgentApi.updateGoals(goals);
      setProfile(updated);
    } else if (profile) {
      setProfile({ ...profile, goals, goal: goals[0] ?? 'experience' });
    }
  };

  const handleRecordBehavior = async (competitionId: string, type: BehaviorType) => {
    setAgentError(null);
    try {
      await api.recordBehavior(competitionId, type);
    } catch (err) {
      setAgentError(
        err instanceof Error
          ? err.message
          : 'Không thể ghi nhận phản hồi hành vi. Hãy bật quyền đọc dữ liệu ở trang Home trước.'
      );
    }
  };

  const handleUploadCv = async (file: File) => {
    setLoading(true);
    try {
      await api.uploadCv(file);
      const nextProfile = await api.getProfile();
      setProfile(nextProfile);
    } finally {
      setLoading(false);
    }
  };

  const handleDisconnectGithub = async () => {
    setLoading(true);
    setGlobalError(null);
    try {
      await api.disconnectGithub();
      await refreshWorkspace();
      setGlobalNotice('Đã ngắt kết nối GitHub và xóa các dữ liệu repo đã quét khỏi phiên này.');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Không thể ngắt kết nối GitHub.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteAllData = async () => {
    setLoading(true);
    setGlobalError(null);
    try {
      await api.deleteMyData();
      setProfile(null);
      setActiveProfileId(null);
      setPortfolio([]);
      resetAllChats();
      setActiveTeam(null);
      setTeamProgressRuns([]);
      setTeamError(null);
      setAgentOpen(false);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Không thể xóa dữ liệu phiên.');
    } finally {
      setLoading(false);
    }
  };

  // Team Workspace (Template tab) handlers
  const handleJoinTeamQueue = async (contestId: string) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      const next = await api.joinTeamQueue(contestId);
      setQueueState(next);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể vào hàng đợi ghép nhóm.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleCancelTeamQueue = async () => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      const next = await api.cancelTeamQueue();
      setQueueState(next);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể hủy tìm nhóm.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleRespondTeamQueue = async (matchId: string, accept: boolean) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      const res = await api.respondTeamQueue(matchId, accept);
      if (res.status === 'confirmed' && res.team) {
        setQueueState({ status: 'idle' });
        setActiveTeam(res.team);
        setActiveTab('template');
      } else {
        setQueueState(res);
      }
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể gửi xác nhận ghép nhóm.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleCreateTeam = async (contestId: string) => {
    if (!TEAM_FEATURE_ENABLED) return;
    setAgentOpen(false);
    setTeamBusy(true);
    setTeamError(null);
    try {
      const created = await api.createTeam(contestId);
      setActiveTeam(created);
      setMyWorkspaceTeams((prev) => [created, ...prev.filter((t) => t.id !== created.id)]);
      setTeamProgressRuns([]);
      setActiveTab('template');
    } catch (err) {
      setTeamError(
        err instanceof Error
          ? err.message
          : 'Không thể tạo nhóm thi. Hãy kiểm tra lại kết nối máy chủ.'
      );
      setActiveTab('template');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleInviteMember = async (teamId: string, userId: string) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      const updated = await api.inviteTeamMember(teamId, userId);
      setActiveTeam(updated);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể mời thành viên.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleToggleMyCvConsent = async (teamId: string, consent: boolean) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      await api.updateMyTeamCvConsent(teamId, consent);
      const updated = await api.getTeam(teamId);
      setActiveTeam(updated);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể cập nhật quyền đọc CV.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleUploadMemberCv = async (teamId: string, userId: string, file: File) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      await api.uploadTeamMemberCv(teamId, userId, file);
      const updated = await api.getTeam(teamId);
      setActiveTeam(updated);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể tải CV thành viên.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleSetTeamTopic = async (teamId: string, title: string, summary: string) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      const updated = await api.setTeamTopic(teamId, { title, summary });
      setActiveTeam(updated);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể lưu đề tài.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleElectLeader = async (teamId: string, candidateId: string) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      const updated = await api.electTeamLeader(teamId, candidateId);
      setActiveTeam(updated);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể bầu trưởng nhóm.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleSummarizeTeamDiscussion = async (teamId: string, feedback = '') => {
    setTeamBusy(true);
    setTeamStreamStatus('AI đang tổng hợp ý chính từ cuộc thảo luận của nhóm...');
    setTeamError(null);
    try {
      const updated = await api.summarizeTeamDiscussion(teamId, feedback);
      setActiveTeam(updated);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể tổng hợp thảo luận nhóm.');
    } finally {
      setTeamBusy(false);
      setTeamStreamStatus(null);
    }
  };

  const handleUploadTopicFile = async (teamId: string, file: File) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      const updated = await api.uploadTeamTopicFile(teamId, file);
      setActiveTeam(updated);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể tải lên tệp đề tài.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleStopTeamChat = () => {
    teamAbortRef.current?.abort();
    teamAbortRef.current = null;
  };

  const handleGenerateTeamPlan = async (teamId: string) => {
    setTeamBusy(true);
    setTeamStreamStatus('AI đang đọc cuộc thảo luận và hồ sơ năng lực của từng thành viên...');
    setTeamError(null);
    try {
      const updated = await api.generateTeamPlan(teamId);
      setActiveTeam(updated);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể lập bảng phân công lúc này.');
    } finally {
      setTeamBusy(false);
      setTeamStreamStatus(null);
    }
  };

  const handleSendGroupChat = async (teamId: string, text: string) => {
    teamAbortRef.current?.abort();
    const controller = new AbortController();
    teamAbortRef.current = controller;
    setTeamBusy(true);
    setTeamPendingMessage(text);
    setTeamStreamStatus('Đang lọc tin nhắn bằng biểu thức chính quy (Regex)...');
    setTeamError(null);
    try {
      const res = await api.sendTeamGroupChatStream(
        teamId,
        text,
        (stepMsg) => setTeamStreamStatus(stepMsg),
        controller.signal
      );
      setActiveTeam(res.team);
      if (res.run) {
        setTeamProgressRuns((prev) => [...prev, { text, run: res.run! }]);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setTeamError(err instanceof Error ? err.message : 'Không thể gửi tin nhắn nhóm.');
    } finally {
      if (teamAbortRef.current === controller) {
        teamAbortRef.current = null;
      }
      setTeamBusy(false);
      setTeamPendingMessage(null);
      setTeamStreamStatus(null);
    }
  };

  const handleUploadMyTeamCv = async (teamId: string, file: File) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      await api.uploadMyTeamCv(teamId, file);
      const updated = await api.getTeam(teamId);
      setActiveTeam(updated);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể tải lên CV của bạn.');
      throw err;
    } finally {
      setTeamBusy(false);
    }
  };

  const handleUpdateMyProfile = async (payload: {
    name: string;
    bio: string;
    tribe: string;
    school: string;
    province: string;
    dob: string;
    gender: string;
    domains: string[];
    skillset: string[];
  }) => {
    const updated = await api.updateMyProfile(payload);
    setProfile(updated);
  };

  const handleAfterAccountAuth = async () => {
    setActiveProfileId(null);
    resetAllChats();
    setAgentError(null);
    setGlobalNotice(null);
    setGlobalError(null);
    setLiveToast(null);
    setNotifications([]);
    setTeamMatches([]);
    setActiveTeam(null);
    setTeamProgressRuns([]);
    setQueueState({ status: 'idle' });
    await refreshWorkspace();
  };

  const handleLogoutAccount = async () => {
    try {
      await api.logoutAccount();
    } catch {
      // ignore
    }
    setProfile(null);
    setActiveProfileId(null);
    setActiveTeam(null);
    setQueueState({ status: 'idle' });
    resetAllChats();
    setNotifications([]);
    setTeamMatches([]);
    setLiveToast(null);
    setNotificationsOpen(false);
    setViewingCompetition(null);
    setActiveMatchModal(null);
    setGlobalNotice(null);
    setGlobalError(null);
    setTeamError(null);
    setAgentError(null);
    setShowDemoOptions(false);
  };

  // Subscribe active team room on the open WebSocket whenever activeTeam changes
  useEffect(() => {
    if (USE_MOCK || !activeTeam?.id) return;
    wsClientRef.current?.subscribeTeam(activeTeam.id);
  }, [activeTeam?.id]);

  const handleLeaveWorkspaceTeam = async (teamId: string) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      await api.leaveWorkspaceTeam(teamId);
      const remaining = myWorkspaceTeams.filter((t) => t.id !== teamId);
      setMyWorkspaceTeams(remaining);
      setActiveTeam(remaining[0] ?? null);
      setTeamProgressRuns([]);
      setQueueState({ status: 'idle' });
      setGlobalNotice('Đã rời nhóm. Bạn có thể chọn nhóm khác hoặc ghép nhóm mới ngay bây giờ.');
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể rời nhóm.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleSendProgressMessage = async (teamId: string, text: string) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      const run = await api.sendTeamProgressMessage(teamId, text);
      setTeamProgressRuns((prev) => [...prev, { text, run }]);
      const updated = await api.getTeam(teamId);
      setActiveTeam(updated);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể gửi cập nhật tiến độ.');
    } finally {
      setTeamBusy(false);
    }
  };

  const handleSubmitTeamWork = async (teamId: string, submissionLink: string) => {
    setTeamBusy(true);
    setTeamError(null);
    try {
      const updated = await api.submitTeamWork(teamId, submissionLink);
      setActiveTeam(updated);
    } catch (err) {
      setTeamError(err instanceof Error ? err.message : 'Không thể đánh dấu đã nộp bài.');
      throw err;
    } finally {
      setTeamBusy(false);
    }
  };

  const handleStopAgent = () => {
    agentAbortRef.current?.abort();
    agentAbortRef.current = null;
  };

  const handleSendPrompt = async (message: string, options?: { freshSession?: boolean }) => {
    const scope = chatScopeRef.current;
    const scopeRuns = runsByScope[scope];
    agentAbortRef.current?.abort();
    const controller = new AbortController();
    agentAbortRef.current = controller;
    if (options?.freshSession && scopeRuns.length > 0) {
      const snapshot: ChatSessionRecord = {
        id: `hist-${Date.now()}`,
        title: scopeRuns[0].prompt,
        createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
        runs: scopeRuns,
      };
      setHistoryFor(scope, (prev) => [snapshot, ...prev].slice(0, 15));
      setRunsFor(scope, []);
      await api.resetAgentChat().catch(() => undefined);
    } else if (lastBackendScopeRef.current && lastBackendScopeRef.current !== scope) {
      // Keep LLM context isolated when switching between Home and Projects chats.
      await api.resetAgentChat().catch(() => undefined);
    }
    lastBackendScopeRef.current = scope;
    setAgentOpen(true);
    setAgentBusy(true);
    setPendingPrompt(message);
    setStreamStatusText('Trợ lý AI đang phân tích yêu cầu của bạn...');
    setStreamDraftText('');
    setAgentError(null);
    try {
      const run = await api.startAgentRunStream(
        message,
        (step) => {
          setStreamStatusText(step.message);
        },
        (chunk) => {
          setStreamDraftText((prev) => prev + chunk);
        },
        controller.signal
      );
      setRunsFor(scope, (prev) => [...prev, { prompt: message, run }]);
      if (run.status !== 'running') {
        await refreshWorkspace();
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setRunsFor(scope, (prev) => [
          ...prev,
          {
            prompt: message,
            run: {
              id: `stopped-${Date.now()}`,
              status: 'done',
              steps: [],
              cards: [{ type: 'text', text: 'Đã dừng xử lý theo yêu cầu của bạn. Bạn có thể nhập yêu cầu mới ngay bên dưới.' }],
            },
          },
        ]);
        return;
      }
      setAgentError(err instanceof Error ? err.message : 'Không thể gửi yêu cầu cho Agent.');
    } finally {
      if (agentAbortRef.current === controller) {
        agentAbortRef.current = null;
      }
      setAgentBusy(false);
      setPendingPrompt(null);
      setStreamStatusText(null);
      setStreamDraftText('');
    }
  };

  const handleAnswerQuestion = async (
    runId: string,
    skillCode: string,
    answer: AnswerValue
  ) => {
    const scope = chatScopeRef.current;
    const answerLabels: Record<AnswerValue, string> = {
      done: 'Đã làm thực tế',
      learning: 'Mới học',
      no: 'Chưa',
      skip: 'Bỏ qua',
    };
    const skillLabel = SKILL_LABELS[skillCode] ?? skillCode;
    const answerPrompt = `${skillLabel}: ${answerLabels[answer]}`;

    setAgentBusy(true);
    setPendingPrompt(answerPrompt);
    setStreamStatusText('Đang cập nhật câu trả lời của bạn...');
    setAgentError(null);
    try {
      const updated = await api.answerAgentQuestionStream(
        runId,
        { skill_code: skillCode, answer },
        (stepMsg) => setStreamStatusText(stepMsg)
      );
      // Keep the answered question in place (lock its buttons) and append the AI reply BELOW in chronological order.
      setRunsFor(scope, (prev) => [
        ...prev.map((entry, idx) =>
          idx === prev.length - 1 && entry.run.id === runId
            ? { ...entry, run: { ...entry.run, status: 'done' as const } }
            : entry
        ),
        { prompt: answerPrompt, run: updated },
      ]);
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Không thể gửi câu trả lời.');
    } finally {
      setAgentBusy(false);
      setPendingPrompt(null);
      setStreamStatusText(null);
    }
  };

  const handleDecideApproval = async (
    approvalId: string,
    decision: ApprovalDecision,
    edited: unknown | null
  ) => {
    const scope = chatScopeRef.current;
    setAgentBusy(true);
    setStreamStatusText(
      decision === 'approve'
        ? 'Đang áp dụng thay đổi đã được bạn xác nhận...'
        : 'Đang hủy đề xuất theo yêu cầu của bạn...'
    );
    setTeamStreamStatus(
      decision === 'approve'
        ? 'Đang áp dụng thay đổi đã được bạn xác nhận...'
        : 'Đang hủy đề xuất theo yêu cầu của bạn...'
    );
    setAgentError(null);
    try {
      const updated = await api.decideApproval(approvalId, { decision, edited });
      setRunsFor(scope, (prev) =>
        prev.map((entry) =>
          entry.run.id === updated.id ? { ...entry, run: updated } : entry
        )
      );
      setTeamProgressRuns((prev) =>
        prev.map((entry) =>
          entry.run.id === updated.id ? { ...entry, run: updated } : entry
        )
      );
      // Immediately reflect profile/portfolio/saved-competition/team mutations on the main hustlyspace page
      await refreshWorkspace();
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Không thể xử lý phê duyệt.');
    } finally {
      setAgentBusy(false);
      setStreamStatusText(null);
      setTeamStreamStatus(null);
    }
  };

  return (
    <div>
      {/* Top Prototype Disclaimer Bar */}
      <div className="prototype-banner">
        <div className="prototype-banner-left">
          <span className="mock-pill">Dữ liệu giả lập</span>
          <span>
            Mô phỏng nền tảng <strong>hustlyspace</strong> để demo <strong>Hustly AI Agent</strong> (HACK@HUSTLY 2026).
          </span>
        </div>
      </div>

      {/* Main Header: Simulated hustlyspace Dark Navigation */}
      <header className="app-header">
        <div className="header-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              HS
            </div>
            <div>
              <div className="brand-title">HustlySpace Demo</div>
              <div className="brand-sub">Bản mô phỏng tích hợp AI Agent</div>
            </div>
          </div>

          <nav className="main-nav" aria-label="Điều hướng hustlyspace">
            <button
              type="button"
              className={`nav-btn ${activeTab === 'home' ? 'active' : ''}`}
              disabled={agentOpen}
              title={agentOpen ? 'Đóng trợ lý AI (×) để chuyển trang' : undefined}
              onClick={() => setActiveTab('home')}
            >
              <Home size={15} />
              Home
            </button>
            <button
              type="button"
              className={`nav-btn ${activeTab === 'projects' ? 'active' : ''}`}
              disabled={agentOpen}
              title={agentOpen ? 'Đóng trợ lý AI (×) để chuyển trang' : undefined}
              onClick={() => setActiveTab('projects')}
            >
              <FolderKanban size={15} />
              Projects
            </button>
            <button
              type="button"
              className={`nav-btn ${activeTab === 'activities' ? 'active' : ''}`}
              disabled={agentOpen}
              title={agentOpen ? 'Đóng trợ lý AI (×) để chuyển trang' : undefined}
              onClick={() => setActiveTab('activities')}
            >
              <Activity size={15} />
              Your Activities
            </button>
            {TEAM_FEATURE_ENABLED ? (
              <button
                type="button"
                className={`nav-btn ${activeTab === 'template' ? 'active' : ''}`}
                disabled={agentOpen}
                title={agentOpen ? 'Đóng trợ lý AI (×) để chuyển trang' : undefined}
                onClick={() => setActiveTab('template')}
              >
                <LayoutTemplate size={15} />
                {TEAM_TAB_LABEL}
              </button>
            ) : null}
          </nav>

          {/* Profile Switcher (only shown when using a demo profile) + Account Auth + Realtime Notification Bell */}
          <div className="profile-switcher" role="group" aria-label="Tài khoản">
            {profile && !profile.id.startsWith('acc-')
              ? PROFILE_SWITCH_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`btn btn-sm ${activeProfileId === opt.id ? 'btn-primary' : ''}`}
                    disabled={loading}
                    onClick={() => void handleSwitchProfile(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))
              : null}

            {profile?.id.startsWith('acc-') ? (
              <button
                type="button"
                className="btn btn-sm"
                title={`Đang đăng nhập: ${profile.name} — bấm để đăng xuất`}
                onClick={() => void handleLogoutAccount()}
              >
                <LogOut size={13} /> {profile.name}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm"
                title="Đăng nhập hoặc đăng ký tài khoản thật để ghép đội realtime"
                onClick={() => setAuthModalOpen(true)}
              >
                <LogIn size={13} /> Đăng nhập
              </button>
            )}

            {profile ? (
              <button
                type="button"
                className="btn btn-sm"
                style={{ position: 'relative' }}
                aria-label="Thông báo"
                title="Xem thông báo ghép đội và lịch nhắc hạn nộp"
                onClick={() => {
                  setLiveToast(null);
                  setNotificationsOpen(true);
                }}
              >
                <Bell size={15} />
                {notifications.filter((n) => !n.read).length > 0 ? (
                  <span
                    style={{
                      position: 'absolute',
                      top: -5,
                      right: -5,
                      minWidth: 17,
                      height: 17,
                      borderRadius: 999,
                      background: 'var(--danger)',
                      color: 'var(--accent-text)',
                      fontSize: '0.68rem',
                      fontWeight: 800,
                      display: 'grid',
                      placeItems: 'center',
                      padding: '0 4px',
                    }}
                  >
                    {notifications.filter((n) => !n.read).length}
                  </span>
                ) : null}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`app-main ${activeTab === 'template' ? 'app-main--teammate' : ''}`}
        style={{
          opacity: loading && profile ? 0.65 : 1,
          transition: 'opacity 0.16s ease',
        }}
      >
        {globalNotice ? (
          <div className="callout callout-success" style={{ marginBottom: '1rem', justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{globalNotice}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setGlobalNotice(null)}>
              <X size={14} />
            </button>
          </div>
        ) : null}
        {globalError ? (
          <div className="callout callout-danger" style={{ marginBottom: '1rem' }}>
            {globalError}
          </div>
        ) : null}

        {!profile ? (
          <section className="card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem', maxWidth: 680, margin: '2rem auto' }}>
            <h1 style={{ margin: '0 0 0.55rem', fontSize: '1.3rem', fontWeight: 800 }}>
              Bạn muốn trải nghiệm theo cách nào?
            </h1>
            <p style={{ margin: '0 0 1.4rem', color: 'var(--text-secondary)', fontSize: '0.88rem', lineHeight: 1.55 }}>
              Chọn dùng thử nhanh với dữ liệu hồ sơ sinh viên mẫu hoặc tạo tài khoản thật (xác thực email) để ghép đội và nhận thông báo trực tiếp.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.8rem', textAlign: 'left' }}>
              <button
                type="button"
                className="card-elevated"
                onClick={() => setShowDemoOptions((v) => !v)}
                style={{
                  cursor: 'pointer',
                  padding: '1rem 1.1rem',
                  borderColor: showDemoOptions ? 'var(--accent-border)' : undefined,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.35rem',
                  textAlign: 'left',
                  color: 'var(--text-primary)',
                }}
              >
                <strong style={{ fontSize: '0.96rem', color: 'var(--accent)' }}>1. Dùng thử hồ sơ mẫu</strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  Vào nhanh với 3 hồ sơ sinh viên có sẵn (IT, Marketing, Người mới) không cần đăng ký.
                </span>
              </button>

              <button
                type="button"
                className="card-elevated"
                onClick={() => setAuthModalOpen(true)}
                style={{
                  cursor: 'pointer',
                  padding: '1rem 1.1rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.35rem',
                  textAlign: 'left',
                  color: 'var(--text-primary)',
                }}
              >
                <strong style={{ fontSize: '0.96rem', color: 'var(--success)' }}>2. Tạo tài khoản / Đăng nhập thật</strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  Đăng ký bằng email thật, tự điền hồ sơ cá nhân, ghép đội và nhận thông báo tức thì.
                </span>
              </button>
            </div>

            {showDemoOptions ? (
              <div
                style={{
                  marginTop: '1.15rem',
                  paddingTop: '1rem',
                  borderTop: '1px solid var(--border-light)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.65rem',
                }}
              >
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  Chọn 1 trong 3 hồ sơ mẫu để bắt đầu:
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
                  {PROFILE_SWITCH_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleSwitchProfile(opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </section>
        ) : (
          <>
            {activeTab === 'home' ? (
              <HustlyHomeView
                profile={profile}
                competitions={competitions}
                loading={loading}
                onUpdateConsent={handleUpdateConsent}
                onUpdateProfile={handleUpdateMyProfile}
                onUpdateGoals={handleUpdateGoals}
                onUploadCv={handleUploadCv}
                onDisconnectGithub={handleDisconnectGithub}
                onDeleteAllData={handleDeleteAllData}
                onAskAgent={(prompt) => void handleSendPrompt(prompt)}
                onCreateTeam={TEAM_FEATURE_ENABLED ? handleHomeTeamButton : undefined}
                onOpenTeammate={TEAM_FEATURE_ENABLED ? () => handleOpenTeammate() : undefined}
                portfolioCount={portfolio.length}
                joinedCount={joinedCompIds.size}
                hasAgentRuns={runsByScope.home.length > 0}
              />
            ) : null}

            {activeTab === 'projects' ? (
              <ProjectsView
                profile={profile}
                portfolio={portfolio}
                onAskAgent={(prompt) => void handleSendPrompt(prompt, { freshSession: true })}
              />
            ) : null}

            {activeTab === 'activities' ? (
              <ActivitiesView
                profile={profile}
                joinedTeams={joinedTeams}
                realTeams={myWorkspaceTeams}
                onOpenRealTeam={(t) => {
                  setActiveTeam(t);
                  setActiveTab('template');
                }}
                onLeaveRealTeam={handleLeaveWorkspaceTeam}
                onLeaveTeam={handleLeaveTeam}
                onLeaveAndRematch={handleLeaveAndRematch}
              />
            ) : null}

            {activeTab === 'template' && TEAM_FEATURE_ENABLED ? (
              <TemplateWorkspaceView
                tabLabel={TEAM_TAB_LABEL}
                profile={profile}
                competitions={competitions}
                team={activeTeam}
                teams={myWorkspaceTeams}
                onSelectTeam={(t) => {
                  setActiveTeam(t);
                  setTeamError(null);
                }}
                queueState={queueState}
                progressRuns={teamProgressRuns}
                busy={teamBusy || agentBusy}
                pendingMessage={teamPendingMessage}
                streamStatusText={teamStreamStatus}
                error={teamError}
                onClearError={() => setTeamError(null)}
                onJoinQueue={handleJoinTeamQueue}
                onCancelQueue={handleCancelTeamQueue}
                onRespondQueue={handleRespondTeamQueue}
                onCreateTeam={handleCreateTeam}
                onInviteMember={handleInviteMember}
                onToggleMyCvConsent={handleToggleMyCvConsent}
                onUploadMyCv={handleUploadMyTeamCv}
                onUploadMemberCv={handleUploadMemberCv}
                onSetTeamTopic={handleSetTeamTopic}
                onSummarizeDiscussion={handleSummarizeTeamDiscussion}
                onGeneratePlan={handleGenerateTeamPlan}
                onElectLeader={handleElectLeader}
                onUploadTopicFile={handleUploadTopicFile}
                onSendGroupChat={handleSendGroupChat}
                onStopGroupChat={handleStopTeamChat}
                onAskAgent={handleSendPrompt}
                onSendProgressMessage={handleSendProgressMessage}
                onDecideApproval={handleDecideApproval}
                onSubmitTeamWork={handleSubmitTeamWork}
                onLeaveWorkspaceTeam={handleLeaveWorkspaceTeam}
                onRefreshTeam={refreshWorkspace}
              />
            ) : null}
          </>
        )}
      </main>

      {/* Floating AI Agent Launcher & Drawer (Bottom Right) */}
      {profile ? (
        <AgentDrawer
          open={agentOpen}
          showFab={activeTab === 'home'}
          contextTab={activeTab}
          onOpenChange={setAgentOpen}
          runs={runs}
          competitions={competitions}
          busy={agentBusy}
          error={agentError}
          onSendPrompt={handleSendPrompt}
          onStopRun={handleStopAgent}
          onAnswerQuestion={handleAnswerQuestion}
          onDecideApproval={handleDecideApproval}
          onRecordBehavior={handleRecordBehavior}
          onRequestTeamMatch={handleRequestTeamMatch}
          onCancelTeamMatch={TEAM_FEATURE_ENABLED && !USE_MOCK ? handleCancelTeamQueue : undefined}
          onOpenTeammate={TEAM_FEATURE_ENABLED ? handleOpenTeammate : undefined}
          queueState={queueState}
          matchingCompIds={matchingCompIds}
          joinedCompIds={joinedCompIds}
          pendingPrompt={pendingPrompt}
          streamStatusText={streamStatusText}
          streamDraftText={streamDraftText}
          chatHistory={chatHistory}
          onSelectHistory={(session) => {
            const scope = chatScopeRef.current;
            const currentRuns = runsByScope[scope];
            if (currentRuns.length > 0 && !historyByScope[scope].some((h) => h.runs === currentRuns)) {
              const snapshot: ChatSessionRecord = {
                id: `hist-${Date.now()}`,
                title: currentRuns[0].prompt,
                createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
                runs: currentRuns,
              };
              setHistoryFor(scope, (prev) => [snapshot, ...prev.filter((h) => h.id !== session.id)].slice(0, 15));
            }
            setRunsFor(scope, session.runs);
            setAgentError(null);
          }}
          onDeleteHistory={(sessionId) => {
            setHistoryFor(chatScopeRef.current, (prev) => prev.filter((h) => h.id !== sessionId));
          }}
          onNavigateEvidence={(tab, sectionId) => {
            setAgentOpen(false);
            setActiveTab(tab);
            window.setTimeout(() => {
              const el = document.getElementById(sectionId);
              if (el) {
                el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                const prevOutline = el.style.outline;
                const prevOffset = el.style.outlineOffset;
                el.style.outline = '2px solid var(--accent)';
                el.style.outlineOffset = '4px';
                window.setTimeout(() => {
                  el.style.outline = prevOutline;
                  el.style.outlineOffset = prevOffset;
                }, 2200);
              }
            }, 120);
          }}
          onResetChat={() => {
            const scope = chatScopeRef.current;
            const currentRuns = runsByScope[scope];
            if (currentRuns.length > 0) {
              const snapshot: ChatSessionRecord = {
                id: `hist-${Date.now()}`,
                title: currentRuns[0].prompt,
                createdAt: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
                runs: currentRuns,
              };
              setHistoryFor(scope, (prev) => [snapshot, ...prev].slice(0, 15));
            }
            setRunsFor(scope, []);
            setAgentError(null);
            lastBackendScopeRef.current = null;
            void api.resetAgentChat().catch(() => undefined);
          }}
        />
      ) : null}

      {/* Realtime SSE Team-Match Toast */}
      {liveToast ? (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            top: '4.8rem',
            right: '1.25rem',
            zIndex: 60,
            width: 'min(370px, calc(100vw - 1.5rem))',
            background: '#141b2d',
            border: '1.5px solid rgba(52, 211, 153, 0.55)',
            borderRadius: '14px',
            padding: '0.9rem 1rem',
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.55)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.55rem',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', color: 'var(--success)', fontWeight: 700, fontSize: '0.84rem' }}>
              <Users size={16} />
              <span>{liveToast.notif.title}</span>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              style={{ padding: '0.15rem' }}
              aria-label="Đóng thông báo"
              onClick={() => setLiveToast(null)}
            >
              <X size={15} />
            </button>
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            {liveToast.notif.body}
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.45rem' }}>
            <button
              type="button"
              className="btn btn-sm btn-success"
              onClick={() => {
                setActiveMatchModal(liveToast.match);
                setLiveToast(null);
              }}
            >
              Xem đội &amp; Xác nhận ghép
            </button>
          </div>
        </div>
      ) : null}

      {/* Notifications Center Modal */}
      <ModalDialog
        open={notificationsOpen}
        title="Thông báo của bạn"
        onClose={() => {
          setNotificationsOpen(false);
          setNotifScanNotice(null);
        }}
        footer={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setNotificationsOpen(false);
              setNotifScanNotice(null);
            }}
          >
            Đóng
          </button>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          {/* Frequency Preferences + On-Demand Smart Scan */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              padding: '0.65rem 0.8rem',
              borderRadius: '10px',
              background: 'var(--bg-canvas)',
              border: '1px solid var(--border-light)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flex: '1 1 200px' }}>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                Tần suất:
              </span>
              <select
                name="notif_frequency"
                className="form-select"
                style={{ padding: '0.32rem 0.6rem', fontSize: '0.78rem' }}
                value={notifPrefs.frequency}
                onChange={async (e) => {
                  const freq = e.target.value as NotificationPrefs['frequency'];
                  const next: NotificationPrefs = { frequency: freq, enabled: freq !== 'off' };
                  setNotifPrefs(next);
                  try {
                    await api.updateNotificationPrefs(next);
                    setNotifScanNotice(
                      freq === 'off'
                        ? 'Đã tắt thông báo định kỳ.'
                        : 'Đã lưu tần suất nhận thông báo.'
                    );
                  } catch {
                    setNotifScanNotice('Không thể cập nhật tần suất lúc này.');
                  }
                }}
              >
                <option value="weekly_2">Gộp 2 lần / tuần (Khuyên dùng)</option>
                <option value="weekly_1">Gộp 1 lần / tuần</option>
                <option value="off">Tắt thông báo định kỳ</option>
              </select>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={async () => {
                setNotifScanNotice(null);
                try {
                  const res = await api.scanNotifications();
                  setNotifications(res.notifications);
                  setNotifPrefs(res.prefs);
                  setEmailPreview(res.email_preview);
                  setNotifScanNotice(
                    res.added_count > 0
                      ? `Đã tìm thấy ${res.added_count} thông báo mới phù hợp với hồ sơ của bạn!`
                      : 'Chưa có cuộc thi mới hơn (hệ thống tự chặn gửi trùng thông báo cũ).'
                  );
                } catch {
                  setNotifScanNotice('Không thể quét thông báo lúc này.');
                }
              }}
            >
              Quét cuộc thi mới hợp
            </button>
          </div>

          {notifScanNotice ? (
            <div className="callout callout-info" style={{ fontSize: '0.78rem' }}>
              {notifScanNotice}
            </div>
          ) : null}

          {notifications.length === 0 && (profile?.saved_competitions?.length ?? 0) === 0 ? (
            <div
              style={{
                padding: '1.25rem 1rem',
                borderRadius: '10px',
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-light)',
                textAlign: 'center',
                fontSize: '0.84rem',
                color: 'var(--text-secondary)',
              }}
            >
              Chưa có thông báo mới. Bấm <strong>Quét cuộc thi mới hợp</strong> để kiểm tra ngay.
            </div>
          ) : null}

          {/* Smart Competition-Match & Deadline Alerts */}
          {notifications.filter((n) => n.type === 'competition_match' || n.type === 'deadline_reminder').length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Cuộc thi mới phù hợp &amp; Nhắc hạn
              </div>
              {notifications
                .filter((n) => n.type === 'competition_match' || n.type === 'deadline_reminder')
                .map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: '0.75rem 0.85rem',
                      borderRadius: '10px',
                      background: 'var(--bg-canvas)',
                      border: '1px solid var(--accent-border)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.35rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                      <strong style={{ fontSize: '0.85rem', color: 'var(--accent)' }}>{n.title}</strong>
                      <span className={`badge ${n.type === 'deadline_reminder' ? 'badge-warn' : 'badge-info'}`}>
                        {n.type === 'deadline_reminder' ? 'Nhắc hạn' : 'Phù hợp'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.79rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      {n.body}
                    </div>
                    {n.competition_id ? (
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.15rem' }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            const cid = n.competition_id!;
                            setNotifications((prev) => prev.filter((item) => item.id !== n.id));
                            void handleRecordBehavior(cid, 'dismiss');
                          }}
                        >
                          Ít quan tâm hơn
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => {
                            const comp = competitions.find((c) => c.id === n.competition_id) ?? null;
                            setNotifications((prev) =>
                              prev.map((item) => (item.id === n.id ? { ...item, read: true } : item))
                            );
                            setNotificationsOpen(false);
                            if (comp) {
                              setViewingCompetition(comp);
                              void handleRecordBehavior(comp.id, 'view');
                            }
                          }}
                        >
                          Xem chi tiết
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
            </div>
          ) : null}

          {/* Realtime Teammate Invites & Updates */}
          {notifications.filter((n) => n.type === 'team_update').length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Hoạt động nhóm Teammate
              </div>
              {notifications
                .filter((n) => n.type === 'team_update')
                .map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: '0.75rem 0.85rem',
                      borderRadius: '10px',
                      background: 'var(--bg-canvas)',
                      border: '1px solid rgba(52, 211, 153, 0.4)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.35rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                      <strong style={{ fontSize: '0.85rem', color: '#6ee7b7' }}>{n.title}</strong>
                      <span className="badge badge-success">Nhóm</span>
                    </div>
                    <div style={{ fontSize: '0.79rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                      {n.body}
                    </div>
                    {n.team_id ? (
                      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.15rem' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => {
                            const tid = n.team_id!;
                            setNotifications((prev) =>
                              prev.map((item) => (item.id === n.id ? { ...item, read: true } : item))
                            );
                            setNotificationsOpen(false);
                            setAgentOpen(false);
                            void api.getTeam(tid).then((t) => {
                              setActiveTeam(t);
                              setActiveTab('template');
                            });
                          }}
                        >
                          Vào phòng nhóm ngay
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
            </div>
          ) : null}

          {/* Live Realtime Matchmaking Queue Status (Always visible in Bell even across tabs/refresh) */}
          {!USE_MOCK && queueState.status !== 'idle' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Trạng thái tìm đồng đội
              </div>
              <div
                style={{
                  padding: '0.75rem 0.85rem',
                  borderRadius: '10px',
                  background: 'var(--bg-canvas)',
                  border: `1px solid ${
                    queueState.status === 'matched_pending'
                      ? 'rgba(251, 191, 36, 0.55)'
                      : 'var(--accent-border)'
                  }`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.4rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <strong style={{ fontSize: '0.85rem', color: queueState.status === 'matched_pending' ? 'var(--warning)' : 'var(--accent)' }}>
                    {queueState.status === 'matched_pending'
                      ? `Đã tìm thấy đồng đội: ${queueState.contest_title ?? ''}`
                      : `Đang tìm đồng đội: ${queueState.contest_title ?? ''}`}
                  </strong>
                  <span className={`badge ${queueState.status === 'matched_pending' ? 'badge-warn' : 'badge-info'}`}>
                    {queueState.status === 'matched_pending' ? 'Chờ xác nhận' : 'Đang tìm'}
                  </span>
                </div>
                <div style={{ fontSize: '0.79rem', color: 'var(--text-secondary)', lineHeight: 1.45 }}>
                  {queueState.status === 'matched_pending'
                    ? 'Cả 2 bên cần xác nhận ghép nhóm trước khi vào phòng làm việc chung.'
                    : 'Đang chờ người dùng khác cùng chọn cuộc thi này để ghép cặp 2 chiều.'}
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.4rem' }}>
                  {queueState.status === 'searching' ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      onClick={() => void handleCancelTeamQueue()}
                    >
                      Hủy tìm
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-sm btn-primary"
                    onClick={() => {
                      setNotificationsOpen(false);
                      handleOpenTeammate(queueState.contest_id);
                    }}
                  >
                    {queueState.status === 'matched_pending' ? 'Mở Teammate xác nhận' : 'Xem ở Teammate'}
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {/* Team-Match Notifications */}
          {notifications.filter((n) => n.type === 'team_match').length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Thông báo ghép đội
              </div>
              {notifications
                .filter((n) => n.type === 'team_match')
                .map((n) => {
                  const matched = teamMatches.find((m) => m.id === n.match_id);
                  return (
                    <div
                      key={n.id}
                      style={{
                        padding: '0.75rem 0.85rem',
                        borderRadius: '10px',
                        background: 'var(--bg-canvas)',
                        border: `1px solid ${n.read ? 'var(--border-light)' : 'rgba(52, 211, 153, 0.45)'}`,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.35rem',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                        <strong style={{ fontSize: '0.86rem', color: 'var(--success)' }}>{n.title}</strong>
                        {!n.read ? <span className="badge badge-success">Mới</span> : null}
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{n.body}</div>
                      {matched ? (
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '0.2rem' }}>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            onClick={() => {
                              setNotificationsOpen(false);
                              setActiveMatchModal(matched);
                            }}
                          >
                            Xem đội &amp; Xác nhận
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
            </div>
          ) : null}

          {(profile?.saved_competitions?.length ?? 0) > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Lịch nhắc hạn nộp cuộc thi ({profile?.saved_competitions?.length ?? 0})
              </div>
              {(profile?.saved_competitions ?? []).map((sc) => (
                <div
                  key={sc.competition_id}
                  style={{
                    padding: '0.65rem 0.85rem',
                    borderRadius: '10px',
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-light)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.5rem',
                    flexWrap: 'wrap',
                  }}
                >
                  <strong style={{ fontSize: '0.84rem' }}>{sc.title}</strong>
                  <span className="badge badge-info">Nhắc hạn: {sc.reminder_at.slice(0, 10)}</span>
                </div>
              ))}
            </div>
          ) : null}

          {/* Weekly Email Digest Preview */}
          {emailPreview && emailPreview.items.length > 0 ? (
            <div style={{ borderTop: '1px solid var(--border-light)', paddingTop: '0.65rem' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ paddingLeft: 0, color: 'var(--accent)' }}
                onClick={() => setShowEmailPreview((prev) => !prev)}
              >
                {showEmailPreview ? '▾ Ẩn mẫu Email tóm tắt định kỳ' : '▸ Xem trước mẫu Email tóm tắt định kỳ'}
              </button>
              {showEmailPreview ? (
                <div
                  style={{
                    marginTop: '0.45rem',
                    padding: '0.8rem 0.9rem',
                    borderRadius: '10px',
                    background: '#0d1322',
                    border: '1px solid var(--border-strong)',
                    fontSize: '0.78rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.45rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <strong style={{ color: 'var(--text-primary)' }}>{emailPreview.subject}</strong>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span className="badge badge-neutral">{emailPreview.frequency_label}</span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          const body = [
                            `Tiêu đề: ${emailPreview.subject}`,
                            `Tần suất: ${emailPreview.frequency_label}`,
                            '',
                            ...emailPreview.items.map((it, idx) => `${idx + 1}. ${it.title}\n   ${it.body}`),
                          ].join('\n');
                          void navigator.clipboard?.writeText(body);
                          setNotifScanNotice('Đã sao chép nội dung mẫu Email thông báo.');
                        }}
                      >
                        Sao chép mẫu Email
                      </button>
                    </div>
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    Chỉ báo khi đáng — tổng hợp các cuộc thi đủ điều kiện &amp; độ phù hợp cao nhất tuần này:
                  </div>
                  {emailPreview.items.map((it, i) => (
                    <div key={i} style={{ paddingLeft: '0.6rem', borderLeft: '2px solid var(--accent)' }}>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{it.title}</div>
                      <div style={{ color: 'var(--text-secondary)' }}>{it.body}</div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </ModalDialog>

      {/* Team Matching Review & Confirmation Modal (HITL) */}
      <ModalDialog
        open={Boolean(activeMatchModal)}
        title={
          activeMatchModal
            ? `Gợi ý ghép đội: ${activeMatchModal.competition_title}`
            : ''
        }
        onClose={() => setActiveMatchModal(null)}
        footer={
          activeMatchModal ? (
            <>
              <button type="button" className="btn" onClick={() => setActiveMatchModal(null)}>
                Để sau
              </button>
              {activeMatchModal.joined ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span className="badge badge-success" style={{ padding: '0.45rem 0.85rem' }}>
                    <CheckCircle2 size={14} /> Đã xác nhận ghép đội
                  </span>
                  {TEAM_FEATURE_ENABLED ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => {
                        const cid = activeMatchModal.competition_id;
                        setActiveMatchModal(null);
                        setAgentOpen(false);
                        void handleCreateTeam(cid);
                      }}
                    >
                      <LayoutTemplate size={14} /> Mở không gian {TEAM_TAB_LABEL}
                    </button>
                  ) : null}
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-success"
                  onClick={() => void handleConfirmJoinTeam(activeMatchModal.id)}
                >
                  <CheckCircle2 size={15} /> Xác nhận tham gia đội
                </button>
              )}
            </>
          ) : null
        }
      >
        {activeMatchModal ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div className="callout callout-info">
              <div>
                <strong>Lý do ghép đội:</strong> {activeMatchModal.reason}
              </div>
            </div>

            <div>
              <div style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: '0.4rem', textTransform: 'uppercase' }}>
                Kỹ năng được bù đắp cho đội
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                {activeMatchModal.covered_skills.map((sk) => (
                  <span key={sk} className="badge badge-success">
                    {sk}
                  </span>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {activeMatchModal.teammates.map((tm) => (
                <div
                  key={tm.id}
                  style={{
                    padding: '0.75rem 0.85rem',
                    borderRadius: '10px',
                    background: 'var(--bg-canvas)',
                    border: '1px solid var(--border-light)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.3rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.9rem' }}>{tm.name}</strong>
                    <span className="badge badge-info">{tm.role}</span>
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{tm.school}</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{tm.bio}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.2rem' }}>
                    {tm.skill_labels.map((s) => (
                      <span key={s} className="badge badge-neutral">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </ModalDialog>

      <ModalDialog
        open={Boolean(viewingCompetition)}
        title={viewingCompetition ? `Chi tiết cuộc thi · ${viewingCompetition.title}` : 'Chi tiết cuộc thi'}
        onClose={() => setViewingCompetition(null)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            {viewingCompetition && TEAM_FEATURE_ENABLED ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const cid = viewingCompetition.id;
                  setViewingCompetition(null);
                  void handleCreateTeam(cid);
                }}
              >
                <Users size={14} /> Ghép nhóm thi
              </button>
            ) : null}
            <button type="button" className="btn" onClick={() => setViewingCompetition(null)}>
              Đóng
            </button>
          </div>
        }
      >
        {viewingCompetition ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', fontSize: '0.85rem' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
              {viewingCompetition.tags.map((tag) => (
                <span key={tag} className="badge badge-info">
                  {tag}
                </span>
              ))}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: '0.55rem',
                padding: '0.75rem',
                borderRadius: '10px',
                background: 'var(--bg-canvas)',
                border: '1px solid var(--border-light)',
              }}
            >
              <div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Hạn nộp</div>
                <strong className="mono">{viewingCompetition.deadline}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Giải thưởng</div>
                <strong style={{ color: 'var(--warning)' }}>{viewingCompetition.prize}</strong>
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Đối tượng</div>
                <strong>
                  {viewingCompetition.eligible_years.length >= 4
                    ? 'Mọi sinh viên (không giới hạn năm học)'
                    : `Sinh viên năm ${viewingCompetition.eligible_years.join(', ')}`}
                </strong>
              </div>
              <div>
                <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>Độ cạnh tranh</div>
                <strong>{viewingCompetition.competitiveness_note || 'Chưa đủ dữ liệu'}</strong>
              </div>
            </div>
            <div>
              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
                Kỹ năng cần chuẩn bị
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                {viewingCompetition.required_skills.map((code) => (
                  <span key={code} className="badge badge-neutral">
                    {SKILL_LABELS[code] ?? code}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </ModalDialog>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAfterAccountAuth}
      />
    </div>
  );
}

export default App;
