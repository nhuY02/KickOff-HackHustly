import { Bookmark, Calendar, LogOut, MessageSquare, RefreshCw, Trophy, Users } from 'lucide-react';
import type { Profile, Team, TeamMatch } from '../types';
import { SourceBadge } from './SourceBadge';

interface ActivitiesViewProps {
  profile: Profile;
  joinedTeams: TeamMatch[];
  realTeams?: Team[];
  onOpenRealTeam?: (team: Team) => void;
  onLeaveRealTeam?: (teamId: string) => Promise<void>;
  onLeaveTeam: (matchId: string) => Promise<void>;
  onLeaveAndRematch: (matchId: string, competitionId: string) => Promise<void>;
}

const TEAM_STATUS_VI: Record<Team['status'], string> = {
  forming: 'Đang ghép nhóm',
  working: 'Đang thực hiện',
  submitted: 'Đã nộp bài',
  finalized: 'Đã chốt đóng góp',
};

export function ActivitiesView({
  profile,
  joinedTeams,
  realTeams = [],
  onOpenRealTeam,
  onLeaveRealTeam,
  onLeaveTeam,
  onLeaveAndRematch,
}: ActivitiesViewProps) {
  const saved = profile.saved_competitions ?? [];
  const activeRealTeams = realTeams.filter((t) => t.status === 'forming' || t.status === 'working');
  const completedRealTeams = realTeams.filter((t) => t.status === 'submitted' || t.status === 'finalized');
  const totalActiveTeams = activeRealTeams.length + joinedTeams.length;
  const completedByTeamId = new Map(completedRealTeams.map((t) => [t.id, t]));
  const historyIds = new Set(profile.competitions_history.map((h) => h.team_id || h.id));
  const extraCompletedHistory = completedRealTeams
    .filter((t) => !historyIds.has(t.id) && !historyIds.has(`team-${t.id}`))
    .map((t) => ({
      id: `team-${t.id}`,
      team_id: t.id,
      competition_id: t.contest_id,
      title: t.contest_title,
      role: 'participant' as const,
      result: t.status === 'finalized' ? 'Đã hoàn thành dự thi' : 'Đã nộp bài dự thi',
      source: 'team' as const,
      submission_link: t.submission_link ?? undefined,
      evidence_quote: t.submission_link
        ? `Nhóm ${t.name} đã nộp bài tại ${t.submission_link}`
        : `Nhóm ${t.name} đã hoàn thành và nộp bài dự thi.`,
      year: new Date().getFullYear(),
    }));
  const mergedHistory = [...extraCompletedHistory, ...profile.competitions_history];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800 }}>Your Activities</h1>
        <p style={{ margin: '0.2rem 0 0', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
          Đội thi đã ghép, cuộc thi đã lưu kèm nhắc hạn và lịch sử tham gia của bạn.
        </p>
      </div>

      {/* Joined Teams (1 team per competition, can join multiple different competitions) */}
      <section className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Users size={18} color="var(--accent)" />
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
              Đội thi đang tham gia ({totalActiveTeams})
            </h2>
          </div>
          <span className="badge badge-neutral">1 đội / cuộc thi · Được tham gia nhiều cuộc thi</span>
        </div>

        {totalActiveTeams === 0 ? (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Hiện không có đội thi nào đang hoạt động. Các cuộc thi đã nộp bài được chuyển vào mục{' '}
            <strong>Cuộc thi đã tham gia / tổ chức</strong> bên dưới.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {activeRealTeams.map((team) => (
              <article key={team.id} className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.6rem' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>{team.name}</h3>
                      <span className="badge badge-success">{TEAM_STATUS_VI[team.status]}</span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                      Cuộc thi: {team.contest_title} · {team.members.length} thành viên
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    {onOpenRealTeam ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => onOpenRealTeam(team)}
                      >
                        <MessageSquare size={13} /> Vào phòng nhóm
                      </button>
                    ) : null}
                    {onLeaveRealTeam ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void onLeaveRealTeam(team.id)}
                      >
                        <LogOut size={13} /> Rời nhóm
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="grid-2">
                  {team.members.map((m) => (
                    <div
                      key={m.user_id}
                      style={{
                        padding: '0.55rem 0.7rem',
                        borderRadius: '8px',
                        background: 'var(--bg-canvas)',
                        border: '1px solid var(--border-light)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.4rem',
                      }}
                    >
                      <strong style={{ fontSize: '0.84rem' }}>{m.name ?? m.user_id}</strong>
                      <span className="badge badge-info">
                        {m.role === 'leader' ? 'Lead' : 'Thành viên'}
                      </span>
                    </div>
                  ))}
                </div>
              </article>
            ))}
            {joinedTeams.map((team) => (
              <article key={team.id} className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.6rem' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700 }}>{team.competition_title}</h3>
                      <span className="badge badge-success">Đã tham gia đội</span>
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
                      {team.reason}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => void onLeaveAndRematch(team.id, team.competition_id)}
                      title="Rời đội hiện tại và tìm đội khác cho cuộc thi này"
                    >
                      <RefreshCw size={13} /> Đổi đội khác
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void onLeaveTeam(team.id)}
                    >
                      <LogOut size={13} /> Rời đội
                    </button>
                  </div>
                </div>

                <div className="grid-2">
                  {team.teammates.map((tm) => (
                    <div
                      key={tm.id}
                      style={{
                        padding: '0.6rem 0.75rem',
                        borderRadius: '8px',
                        background: 'var(--bg-canvas)',
                        border: '1px solid var(--border-light)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                        <strong style={{ fontSize: '0.86rem' }}>{tm.name}</strong>
                        <span className="badge badge-info">{tm.role}</span>
                      </div>
                      <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                        {tm.school}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem', marginTop: '0.35rem' }}>
                        {tm.skill_labels.map((sk) => (
                          <span key={sk} className="badge badge-neutral">
                            {sk}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Saved Competitions (mutated via HITL save_competition) */}
      <section className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
          <Bookmark size={18} color="var(--warning)" />
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
            Cuộc thi đã lưu &amp; nhắc hạn ({saved.length})
          </h2>
        </div>

        {saved.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Chưa có cuộc thi nào được lưu. Khi bạn nhờ trợ lý AI lưu cuộc thi, hệ thống sẽ hỏi xác nhận trước khi
            thêm vào danh sách này.
          </p>
        ) : (
          <div className="grid-2">
            {saved.map((item) => (
              <div key={item.competition_id} className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{item.title}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--warning)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Calendar size={13} /> Nhắc trước hạn nộp: {item.reminder_at}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Competitions participated / organized */}
      <section id="section-history" className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
          <Trophy size={18} color="var(--success)" />
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
            Cuộc thi đã tham gia / tổ chức ({mergedHistory.length})
          </h2>
        </div>

        {mergedHistory.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Chưa có lịch sử cuộc thi nào trên hồ sơ.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            {mergedHistory.map((item) => {
              const linkedTeam = item.team_id ? completedByTeamId.get(item.team_id) : undefined;
              return (
                <div
                  key={item.id}
                  className="card-elevated"
                  style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem' }}
                >
                  <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{item.title}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', marginTop: '0.2rem' }}>
                      <span style={{ fontSize: '0.82rem', color: 'var(--text-primary)', fontWeight: 600 }}>
                        {item.result}
                      </span>
                      {item.source ? <SourceBadge source={item.source} /> : null}
                    </div>
                    {item.submission_link ? (
                      <div style={{ fontSize: '0.76rem', color: '#6ee7b7', marginTop: '0.25rem', wordBreak: 'break-all' }}>
                        Bài nộp:{' '}
                        <a href={item.submission_link} target="_blank" rel="noreferrer" style={{ color: '#6ee7b7' }}>
                          {item.submission_link}
                        </a>
                      </div>
                    ) : item.evidence_quote ? (
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                        Nguồn đối chiếu: “{item.evidence_quote}”
                      </div>
                    ) : null}
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    {linkedTeam && onOpenRealTeam ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onOpenRealTeam(linkedTeam)}
                      >
                        <MessageSquare size={13} /> Xem phòng nhóm
                      </button>
                    ) : null}
                    <span className={`badge ${item.role === 'organizer' ? 'badge-warn' : 'badge-info'}`}>
                      {item.role === 'organizer' ? 'Ban tổ chức' : 'Thí sinh'}
                    </span>
                    <span className="badge badge-neutral">{item.year}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
