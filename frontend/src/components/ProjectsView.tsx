import { CheckCircle2, ExternalLink, FileDown, FolderGit2, Sparkles } from 'lucide-react';
import type { CaseStudy, Profile } from '../types';
import { exportPortfolioAsPdf } from '../utils/exportPortfolioPdf';
import { SourceBadge } from './SourceBadge';

interface ProjectsViewProps {
  profile: Profile;
  portfolio: CaseStudy[];
  onAskAgent: (prompt: string) => void;
}

export function ProjectsView({ profile, portfolio, onAskAgent }: ProjectsViewProps) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800 }}>Projects &amp; Portfolio</h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
            Các dự án hiện có trên hồ sơ và các Case Study đã được đối chiếu bằng chứng, chờ bạn xác nhận trước khi lưu.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', width: '100%' }}>
          <button
            type="button"
            className="btn"
            onClick={() => exportPortfolioAsPdf(profile, portfolio)}
            title="Xuất hồ sơ năng lực và Portfolio thành tệp PDF chuẩn CV A4"
          >
            <FileDown size={15} />
            Xuất CV / Portfolio (PDF)
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onAskAgent('Viết case study cho cuộc mình vừa thi')}
          >
            <Sparkles size={15} />
            Nhờ trợ lý AI viết Case Study mới
          </button>
        </div>
      </div>

      {/* Approved Portfolio Case Studies (GET /me/portfolio) */}
      <section className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.9rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <CheckCircle2 size={18} color="#34d399" />
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
              Portfolio Case Studies đã duyệt ({portfolio.length})
            </h2>
          </div>
          <span className="badge badge-success">Chỉ hiển thị bản bạn đã xác nhận</span>
        </div>

        {portfolio.length === 0 ? (
          <div className="callout callout-info">
            Chưa có Case Study nào trong Portfolio. Hãy bấm nút <strong>Nhờ trợ lý AI viết Case Study mới</strong> để trợ lý
            soạn nháp kèm bằng chứng và trình bạn xác nhận trước khi lưu.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            {portfolio.map((cs) => (
              <article key={cs.id} className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700 }}>
                      {cs.title ?? `Case Study #${cs.id}`}
                    </h3>
                    {cs.published_at ? (
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>
                        Xuất bản: {cs.published_at}
                      </div>
                    ) : null}
                  </div>
                  {cs.tech_stack && cs.tech_stack.length > 0 ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                      {cs.tech_stack.map((tech) => (
                        <span key={tech} className="badge badge-info">
                          {tech}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {cs.claims.map((claim, idx) => (
                    <div
                      key={`${cs.id}-claim-${idx}`}
                      style={{
                        padding: '0.65rem 0.8rem',
                        borderRadius: '8px',
                        background: 'var(--bg-canvas)',
                        border: '1px solid var(--border-light)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.3rem' }}>
                        <SourceBadge source={claim.source ?? 'self'} />
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                          {claim.evidence_ids.length > 0
                            ? `Có ${claim.evidence_ids.length} bằng chứng gốc đối chiếu`
                            : 'Nội dung bạn tự chỉnh sửa'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.86rem' }}>{claim.text}</div>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Team-Verified Contributions (if user approved adding to portfolio) */}
      {profile.contributions && profile.contributions.length > 0 ? (
        <section className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.85rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
              Điểm đóng góp từ dự án nhóm ({profile.contributions.length})
            </h2>
            <SourceBadge source="team" />
          </div>
          <div className="grid-2">
            {profile.contributions.map((c) => (
              <article key={c.id} className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <strong style={{ fontSize: '0.95rem' }}>{c.contest_title}</strong>
                  <span className="mono" style={{ fontWeight: 800, color: c.score !== null ? '#34d399' : '#fbbf24' }}>
                    {c.score !== null ? `${c.score}/100` : 'Chưa đủ dữ liệu'}
                  </span>
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Cơ sở: {c.tasks_done}/{c.tasks_total} việc đã duyệt · {c.contests_count ?? 1} cuộc thi · Nguồn: Nhóm xác nhận
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {/* Existing Profile Projects */}
      <section id="section-projects" className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.85rem' }}>
          <FolderGit2 size={18} color="#a5b4fc" />
          <h2 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
            Dự án cá nhân trên hồ sơ ({profile.projects.length})
          </h2>
        </div>

        {profile.projects.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Chưa có dự án nào được khai báo trên hồ sơ.
          </p>
        ) : (
          <div className="grid-2">
            {profile.projects.map((proj) => (
              <article key={proj.id} className="card-elevated" style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <h3 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700 }}>{proj.title}</h3>
                  <span className="badge badge-neutral">{proj.role}</span>
                </div>
                <p style={{ margin: 0, fontSize: '0.83rem', color: 'var(--text-secondary)' }}>{proj.summary}</p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                  {proj.tech_stack.map((t) => (
                    <span key={t} className="badge badge-info">
                      {t}
                    </span>
                  ))}
                </div>
                {proj.repo_url ? (
                  <a
                    href={proj.repo_url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem', marginTop: '0.25rem' }}
                  >
                    Xem kho mã nguồn <ExternalLink size={12} />
                  </a>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
