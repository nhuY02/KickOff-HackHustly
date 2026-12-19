import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ExternalLink,
  FileUp,
  MessageSquare,
  Pencil,
  Share2,
  Trash2,
  Users,
} from 'lucide-react';
import { API_BASE_URL, USE_MOCK } from '../api';
import type { Competition, Consent, Goal, Profile } from '../types';
import { GOAL_OPTIONS } from '../api/mockAgentData';
import { ModalDialog } from './ModalDialog';
import { Reveal, useInteractionHighlight } from '../hooks/useReveal';

interface HustlyHomeViewProps {
  profile: Profile;
  competitions: Competition[];
  loading: boolean;
  onUpdateConsent: (consent: Consent) => Promise<void>;
  onUpdateProfile?: (payload: {
    name: string;
    bio: string;
    tribe: string;
    school: string;
    province: string;
    dob: string;
    gender: string;
    domains: string[];
    skillset: string[];
  }) => Promise<void>;
  onUpdateGoals: (goals: Goal[]) => Promise<void>;
  onUploadCv: (file: File) => Promise<void>;
  onDisconnectGithub?: () => Promise<void>;
  onDeleteAllData: () => Promise<void>;
  onAskAgent: (prompt: string) => void;
  onCreateTeam?: (contestId: string) => Promise<void>;
  onOpenTeammate?: () => void;
  portfolioCount?: number;
  joinedCount?: number;
  hasAgentRuns?: boolean;
}

export function HustlyHomeView({
  profile,
  competitions,
  loading,
  onUpdateConsent,
  onUpdateProfile,
  onUpdateGoals,
  onUploadCv,
  onDisconnectGithub,
  onDeleteAllData,
  onAskAgent,
  onCreateTeam,
  onOpenTeammate,
  portfolioCount = 0,
  joinedCount = 0,
  hasAgentRuns = false,
}: HustlyHomeViewProps) {
  const [shareCopied, setShareCopied] = useState(false);
  const [cvNotice, setCvNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const { activeKey: highlightedKey, highlight: triggerHighlight, clearHighlight } = useInteractionHighlight();
  const [checklistCollapsed, setChecklistCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(`hustly_checklist_collapsed_${profile.id}`) === '1';
    } catch {
      return false;
    }
  });
  const toggleChecklist = () => {
    setChecklistCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(`hustly_checklist_collapsed_${profile.id}`, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };
  const focusSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const prevOutline = el.style.outline;
    const prevOffset = el.style.outlineOffset;
    el.style.outline = '2px solid var(--accent)';
    el.style.outlineOffset = '4px';
    window.setTimeout(() => {
      el.style.outline = prevOutline;
      el.style.outlineOffset = prevOffset;
    }, 2200);
  };
  const isNewAccount =
    profile.id.startsWith('acc-') && !profile.bio && profile.skillset.length === 0 && !profile.school;
  const [editProfileOpen, setEditProfileOpen] = useState<boolean>(() => isNewAccount);
  const [savingProfile, setSavingProfile] = useState(false);
  const [formName, setFormName] = useState(profile.name);
  const [formBio, setFormBio] = useState(profile.bio);
  const [formSchool, setFormSchool] = useState(profile.school);
  const [formProvince, setFormProvince] = useState(profile.province);
  const [formGender, setFormGender] = useState(profile.gender);
  const [formDob, setFormDob] = useState(profile.dob);
  const [formDomains, setFormDomains] = useState<string[]>(profile.domains);
  const [customDomainInput, setCustomDomainInput] = useState('');
  const [formSkillsText, setFormSkillsText] = useState(profile.skillset.join(', '));

  const DOMAIN_CHOICES = ['Backend', 'Frontend', 'AI', 'Data', 'Marketing', 'Design', 'Business'];

  const handleAddCustomDomain = () => {
    const parts = customDomainInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) return;
    setFormDomains((prev) => {
      const next = [...prev];
      for (const p of parts) {
        if (next.length >= 10) break;
        if (!next.some((existing) => existing.toLowerCase() === p.toLowerCase())) {
          next.push(p);
        }
      }
      return next;
    });
    setCustomDomainInput('');
  };

  useEffect(() => {
    setFormName(profile.name);
    setFormBio(profile.bio);
    setFormSchool(profile.school);
    setFormProvince(profile.province);
    setFormGender(profile.gender);
    setFormDob(profile.dob);
    setFormDomains(profile.domains);
    setFormSkillsText(profile.skillset.join(', '));
    if (profile.id.startsWith('acc-') && !profile.bio && profile.skillset.length === 0 && !profile.school) {
      setEditProfileOpen(true);
    }
  }, [profile.id, profile.name, profile.bio, profile.school, profile.province, profile.gender, profile.dob, profile.domains, profile.skillset]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!onUpdateProfile || !formName.trim()) return;
    setSavingProfile(true);
    setErrorMsg(null);
    try {
      const skillset = formSkillsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 5);
      const pendingCustomDomains = customDomainInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const mergedDomains = [...formDomains];
      for (const d of pendingCustomDomains) {
        if (mergedDomains.length >= 10) break;
        if (!mergedDomains.some((existing) => existing.toLowerCase() === d.toLowerCase())) {
          mergedDomains.push(d);
        }
      }
      await onUpdateProfile({
        name: formName.trim(),
        bio: formBio.trim(),
        tribe: profile.tribe || 'Thành viên Hustly',
        school: formSchool.trim(),
        province: formProvince.trim(),
        dob: formDob.trim(),
        gender: formGender.trim(),
        domains: mergedDomains,
        skillset,
      });
      setCustomDomainInput('');
      setEditProfileOpen(false);
      setCvNotice('Đã lưu thông tin hồ sơ cá nhân của bạn xuống hệ thống.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu hồ sơ.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleShareProfile = async () => {
    const mockUrl = `${window.location.origin}/u/${profile.id}`;
    try {
      await navigator.clipboard.writeText(mockUrl);
    } catch {
      // Clipboard may be blocked in non-HTTPS contexts
    }
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2500);
  };

  const handleConsentToggle = async (key: keyof Consent, value: boolean) => {
    setErrorMsg(null);
    setCvNotice(null);
    try {
      await onUpdateConsent({
        ...profile.consent,
        [key]: value,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể cập nhật quyền truy cập.');
    }
  };

  const handleCvUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setCvNotice(null);
    try {
      await onUploadCv(file);
      setCvNotice(`Đã tải lên CV "${file.name}". Bạn có thể nhờ trợ lý AI đọc CV để đối chiếu cuộc thi phù hợp.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể tải CV lên.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="layout-2col">
      {/* LEFT COLUMN: Single crisp white Profile Card (priority 3) */}
      <Reveal as="aside" delay="var(--reveal-delay-3)" className="profile-sidebar">
        <section className="card-plain">
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minWidth: 0 }}>
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: 'var(--radius-md)',
                background: 'var(--surface-muted)',
                color: 'var(--text)',
                display: 'grid',
                placeItems: 'center',
                fontFamily: 'var(--font-heading)',
                fontWeight: 700,
                fontSize: 'var(--fs-md)',
                flexShrink: 0,
              }}
            >
              {profile.name.slice(0, 1).toUpperCase()}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)' }}>
                <h1
                  style={{
                    margin: 0,
                    fontSize: 'var(--fs-md)',
                    fontWeight: 600,
                    lineHeight: 1.25,
                    color: 'var(--text)',
                    minWidth: 0,
                  }}
                  title={profile.name}
                >
                  {profile.name}
                </h1>
                {onUpdateProfile ? (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setEditProfileOpen(true)}
                    title="Cập nhật thông tin hồ sơ cá nhân"
                  >
                    <Pencil size={13} /> Sửa
                  </button>
                ) : null}
              </div>
              <div
                style={{
                  marginTop: 'var(--space-1)',
                  fontSize: 'var(--fs-xs)',
                  fontWeight: 500,
                  color: 'var(--text-muted)',
                }}
              >
                {profile.tribe}
              </div>
            </div>
          </div>

          <p className="prose-limit" style={{ margin: 'var(--space-4) 0', fontSize: 'var(--fs-sm)', color: 'var(--text)', lineHeight: 1.6 }}>
            {profile.bio}
          </p>

          <button
            type="button"
            className="btn"
            style={{ width: '100%', whiteSpace: 'nowrap' }}
            onClick={() => void handleShareProfile()}
            title="Sao chép liên kết hồ sơ mô phỏng"
          >
            <Share2 size={14} />
            {shareCopied ? 'Đã sao chép liên kết hồ sơ' : 'Share profile'}
          </button>

          {/* Labeled key–value info rows (no decorative leading icons) */}
          <div className="sidebar-group info-kv-list">
            <div className="info-kv-row">
              <span className="info-kv-label">Trường</span>
              <span className="info-kv-value">{profile.school || 'Chưa cập nhật'}</span>
            </div>
            <div className="info-kv-row">
              <span className="info-kv-label">Khu vực</span>
              <span className="info-kv-value">{profile.province || 'Chưa cập nhật'}</span>
            </div>
            <div className="info-kv-row">
              <span className="info-kv-label">Giới tính</span>
              <span className="info-kv-value">{profile.gender || 'Chưa cập nhật'}</span>
            </div>
            <div className="info-kv-row">
              <span className="info-kv-label">Ngày sinh</span>
              <span className="info-kv-value">{profile.dob || 'Chưa cập nhật'}</span>
            </div>
            <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)', marginTop: 'var(--space-1)' }}>
              Không dùng các trường trên để chấm điểm hay suy luận năm học.
            </div>
          </div>

          {/* Social Links */}
          {profile.social_links.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)', marginTop: 'var(--space-3)', fontSize: 'var(--fs-xs)' }}>
              {profile.social_links.map((link) => (
                <a
                  key={link.url}
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' }}
                >
                  {link.label}
                  <ExternalLink size={11} />
                </a>
              ))}
            </div>
          ) : null}

          {/* Domains */}
          <div className="sidebar-group">
            <div className="section-label" style={{ marginBottom: 'var(--space-1)' }}>
              Chuyên môn
            </div>
            <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--text)' }}>
              {profile.domains.join(' · ') || 'Chưa cập nhật'}
            </div>
          </div>

          {/* Skillset */}
          <div id="section-profile-skills" className="sidebar-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-1)' }}>
              <span className="section-label tabular-nums">
                Kỹ năng ({profile.skillset.length}/5)
              </span>
              <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>Tối đa 5</span>
            </div>
            <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--text)' }}>
              {profile.skillset.join(' · ') || 'Chưa cập nhật'}
            </div>
          </div>

          {/* Multi-Select Goal Selector */}
          <div className="sidebar-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 'var(--space-2)' }}>
              <span className="section-label">
                Mục tiêu tham gia
              </span>
              <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)' }}>Chọn nhiều</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-1)' }}>
              {GOAL_OPTIONS.map((opt) => {
                const selectedGoals: Goal[] =
                  profile.goals && profile.goals.length > 0
                    ? profile.goals
                    : [profile.goal ?? 'experience'];
                const active = selectedGoals.includes(opt.value);
                const handleToggle = () => {
                  const next = active
                    ? selectedGoals.filter((g) => g !== opt.value)
                    : [...selectedGoals, opt.value];
                  if (next.length === 0) return;
                  void onUpdateGoals(next);
                };
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    className={`goal-toggle ${active ? 'active' : ''} ${highlightedKey === `goal-${opt.value}` ? 'is-interacting' : ''}`}
                    disabled={loading}
                    onAnimationEnd={() => {
                      if (highlightedKey === `goal-${opt.value}`) clearHighlight();
                    }}
                    onClick={() => {
                      triggerHighlight(`goal-${opt.value}`);
                      handleToggle();
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* CV Upload / Link */}
          <div id="section-cv-upload" className="sidebar-group">
            <div className="section-label" style={{ marginBottom: 'var(--space-1)' }}>
              Hồ sơ CV
            </div>
            <div style={{ fontSize: 'var(--fs-xs)', color: 'var(--text-muted)', marginBottom: 'var(--space-2)', overflowWrap: 'anywhere' }}>
              {profile.cv_filename || profile.cv_url || 'Chưa tải CV lên.'}
            </div>
            <label
              className="btn btn-sm"
              style={{ width: '100%', cursor: profile.consent.read_cv ? 'pointer' : 'not-allowed', opacity: profile.consent.read_cv ? 1 : 0.55 }}
            >
              <FileUp size={14} />
              Tải tệp CV mới (.pdf, .txt, .md)
              <input
                type="file"
                accept=".pdf,.txt,.md"
                disabled={!profile.consent.read_cv || loading}
                onChange={(e) => void handleCvUpload(e)}
                style={{ display: 'none' }}
              />
            </label>
          </div>
        </section>

        {/* Privacy & Data Consent */}
        <section className="card-plain sidebar-group">
          <h2 style={{ margin: '0 0 var(--space-2)', fontSize: 'var(--fs-md)', fontWeight: 700 }}>
            Quyền riêng tư &amp; Dữ liệu
          </h2>

          <p style={{ margin: '0 0 0.75rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Khi bạn cho phép, trợ lý AI sẽ tham khảo CV hoặc dự án công khai để gợi ý cuộc thi phù hợp và soạn
            nháp Case Study giúp bạn. Mọi thay đổi trên hồ sơ hay Portfolio đều cần bạn xem và xác nhận trước.
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', fontSize: '0.84rem', lineHeight: 1.4, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={profile.consent.read_cv}
                disabled={loading}
                onChange={(e) => void handleConsentToggle('read_cv', e.target.checked)}
                style={{ accentColor: 'var(--accent)', width: 16, height: 16, marginTop: '2px', flexShrink: 0 }}
              />
              <span>Cho phép trợ lý AI đọc CV của tôi</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', fontSize: '0.84rem', lineHeight: 1.4, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={profile.consent.read_github}
                disabled={loading}
                onChange={(e) => void handleConsentToggle('read_github', e.target.checked)}
                style={{ accentColor: 'var(--accent)', width: 16, height: 16, marginTop: '2px', flexShrink: 0 }}
              />
              <span>Cho phép trợ lý AI xem dự án GitHub công khai</span>
            </label>

            {!USE_MOCK ? (
              profile.github_connected ? (
                <div
                  style={{
                    marginTop: 'var(--space-1)',
                    padding: 'var(--space-2) 0',
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 'var(--space-2)',
                  }}
                >
                  <span
                    style={{
                      fontSize: 'var(--fs-xs)',
                      color: 'var(--success)',
                      fontWeight: 600,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      minWidth: 0,
                    }}
                  >
                    GitHub:{' '}
                    <a
                      href={profile.github_connected.profile_url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: 'var(--text)', fontWeight: 700 }}
                    >
                      @{profile.github_connected.username}
                    </a>
                  </span>
                  {onDisconnectGithub ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      style={{
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        padding: 'var(--space-1) var(--space-2)',
                        fontSize: 'var(--fs-xs)',
                        color: 'var(--danger)',
                      }}
                      disabled={loading}
                      onClick={() => void onDisconnectGithub()}
                    >
                      Ngắt kết nối
                    </button>
                  ) : null}
                </div>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ width: '100%', marginTop: '0.2rem' }}
                  disabled={loading}
                  onClick={() => {
                    window.location.href = `${API_BASE_URL}/auth/github/start`;
                  }}
                >
                  <ExternalLink size={13} /> Kết nối tài khoản GitHub (OAuth)
                </button>
              )
            ) : null}
          </div>

          {cvNotice ? (
            <div className="callout callout-success" style={{ marginTop: '0.7rem' }}>
              {cvNotice}
            </div>
          ) : null}
          {errorMsg ? (
            <div className="callout callout-danger" style={{ marginTop: '0.7rem' }}>
              {errorMsg}
            </div>
          ) : null}

          <button
            type="button"
            className="btn btn-danger btn-sm"
            style={{ width: '100%', marginTop: '0.85rem' }}
            onClick={() => setConfirmDeleteOpen(true)}
          >
            <Trash2 size={13} />
            Xóa toàn bộ dữ liệu của tôi
          </button>
        </section>
      </Reveal>

      {/* RIGHT COLUMN: Section spacing 32px, 2-layer surfaces */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-8)', minWidth: 0 }}>
        {/* Action-oriented Onboarding Checklist (real state, auto-hides when complete) */}
        {(() => {
          const hasProfileBasics = profile.skillset.length > 0 && profile.domains.length > 0;
          const hasEvidence = Boolean(
            profile.cv_filename || profile.cv_url || profile.github_connected?.username
          );
          const hasSavedOrAsked =
            hasAgentRuns ||
            (profile.saved_competitions?.length ?? 0) > 0 ||
            joinedCount > 0 ||
            (profile.competitions_history?.length ?? 0) > 0;
          const hasHistory = (profile.competitions_history?.length ?? 0) > 0;
          const hasTeamOrPortfolio = joinedCount > 0 || portfolioCount > 0;

          const steps = [
            {
              key: 'profile',
              done: hasProfileBasics,
              title: 'Kỹ năng & lĩnh vực',
              cta: 'Cập nhật hồ sơ',
              action: () => setEditProfileOpen(true),
            },
            {
              key: 'evidence',
              done: hasEvidence,
              title: 'CV hoặc GitHub',
              cta: 'Thêm ngay',
              action: () => focusSection('section-cv-upload'),
            },
            {
              key: 'discover',
              done: hasSavedOrAsked,
              title: 'Hỏi AI cuộc thi',
              cta: 'Hỏi AI ngay',
              action: () => onAskAgent('Cuộc thi nào hợp với mình?'),
            },
            {
              key: 'action',
              done: hasTeamOrPortfolio,
              title: hasHistory ? 'Viết Case Study' : 'Ghép nhóm thi đấu',
              cta: hasHistory ? 'Viết ngay' : onOpenTeammate ? 'Mở Teammate' : 'Xem cuộc thi',
              action: () => {
                if (hasHistory) {
                  onAskAgent('Viết case study cho cuộc mình vừa thi');
                } else if (onOpenTeammate) {
                  onOpenTeammate();
                } else {
                  focusSection('section-competitions');
                }
              },
            },
          ];

          const doneCount = steps.filter((s) => s.done).length;
          if (doneCount === steps.length) return null;
          const percent = Math.round((doneCount / steps.length) * 100);
          const nextStepKey = steps.find((s) => !s.done)?.key;

          return (
            <Reveal as="section" delay="var(--reveal-delay-4)" className="card">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 'var(--space-3)',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', flexWrap: 'wrap', minWidth: 0 }}>
                  <h2 style={{ margin: 0, fontSize: 'var(--fs-md)', fontWeight: 700 }}>
                    Bắt đầu nhanh
                  </h2>
                  <div
                    style={{
                      width: '96px',
                      height: '4px',
                      borderRadius: '2px',
                      background: 'var(--border-strong)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${percent}%`,
                        height: '100%',
                        borderRadius: '2px',
                        background: 'var(--accent)',
                        transition: 'width 0.25s ease',
                      }}
                    />
                  </div>
                  <span className="tabular-nums" style={{ fontSize: 'var(--fs-xs)', fontWeight: 600, color: 'var(--accent)' }}>
                    {doneCount}/{steps.length}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={toggleChecklist}
                >
                  {checklistCollapsed ? (
                    <>
                      Mở rộng <ChevronDown size={14} />
                    </>
                  ) : (
                    <>
                      Thu gọn <ChevronUp size={14} />
                    </>
                  )}
                </button>
              </div>

              {!checklistCollapsed ? (
                <div className="onboarding-steps-grid" style={{ marginTop: 'var(--space-3)' }}>
                  {steps.map((step, idx) => {
                    const isNext = step.key === nextStepKey;
                    return (
                      <div
                        key={step.key}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: 'var(--space-2)',
                          padding: 'var(--space-2) var(--space-3)',
                          borderRadius: 'var(--radius-sm)',
                          minWidth: 0,
                          background: isNext ? 'var(--accent-subtle)' : 'transparent',
                          borderLeft: step.done
                            ? '2px solid var(--success)'
                            : isNext
                              ? '2px solid var(--accent)'
                              : '2px solid var(--border-strong)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minWidth: 0 }}>
                          <span style={{ flexShrink: 0, display: 'inline-flex' }}>
                            {step.done ? (
                              <CheckCircle2 size={14} color="var(--success)" />
                            ) : (
                              <Circle size={14} color={isNext ? 'var(--accent)' : 'var(--text-muted)'} />
                            )}
                          </span>
                          <span
                            className="tabular-nums"
                            style={{
                              fontSize: 'var(--fs-xs)',
                              fontWeight: 600,
                              color: step.done || isNext ? 'var(--text)' : 'var(--text-muted)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                            title={step.title}
                          >
                            {idx + 1}. {step.title}
                          </span>
                        </div>

                        {step.done ? (
                          <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 500, color: 'var(--success)' }}>
                            Đã xong
                          </span>
                        ) : (
                          <button
                            type="button"
                            className={`btn btn-sm ${isNext ? 'btn-primary' : 'btn-ghost'}`}
                            onClick={step.action}
                            style={{ width: '100%' }}
                          >
                            {step.cta}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </Reveal>
          );
        })()}

        {/* Hero Callout: ONLY prominent accent-soft block (priority 1) */}
        <Reveal as="section" delay="var(--reveal-delay-1)" className="card-hero">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            <div>
              <div style={{ fontSize: 'var(--fs-xs)', fontWeight: 600, color: 'var(--accent)', marginBottom: 'var(--space-1)' }}>
                Hustly AI Agent
              </div>
              <h2 style={{ margin: '0 0 var(--space-2)', fontSize: 'var(--fs-lg)', fontWeight: 700, lineHeight: 1.25, color: 'var(--text)' }}>
                Đối chiếu hồ sơ, ghép nhóm và viết Case Study
              </h2>
              <p className="prose-limit" style={{ margin: 0, fontSize: 'var(--fs-sm)', color: 'var(--text)', lineHeight: 1.6 }}>
                Trợ lý đọc hồ sơ bên trái, hỏi phần còn thiếu và{' '}
                <strong>chờ bạn xác nhận</strong> trước khi sửa hồ sơ hay lưu vào Portfolio.
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 'var(--space-3)', width: '100%' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onAskAgent('Cuộc thi nào hợp với mình?')}
              >
                <MessageSquare size={15} />
                Hỏi trợ lý AI: Cuộc thi nào hợp?
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => onAskAgent('Viết case study cho cuộc mình vừa thi')}
              >
                Viết Case Study sau thi
              </button>
            </div>
          </div>
        </Reveal>

        {/* Competitions Grid: 2 equal-height white cards per row (priority 2, staggered) */}
        <section id="section-competitions" className="card-plain">
          <Reveal delay="var(--reveal-delay-2)" style={{ marginBottom: 'var(--space-4)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              <h2 className="tabular-nums" style={{ margin: 0, fontSize: 'var(--fs-md)', fontWeight: 600, color: 'var(--text)' }}>
                Cuộc thi đang mở trên hustlyspace ({competitions.length})
              </h2>
              <span className="mock-pill" style={{ flexShrink: 0 }}>Dữ liệu giả lập</span>
            </div>
            <p className="prose-limit" style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--fs-sm)', color: 'var(--text-muted)' }}>
              Chọn cuộc thi để đối chiếu kỹ năng hoặc tìm đồng đội.
            </p>
          </Reveal>

          <div className="grid-2">
            {competitions.map((comp, idx) => (
              <Reveal
                key={comp.id}
                as="article"
                delay="var(--reveal-delay-2)"
                index={idx % 2}
                className={`comp-card ${highlightedKey === `comp-${comp.id}` ? 'is-interacting' : ''}`}
                onAnimationEnd={() => {
                  if (highlightedKey === `comp-${comp.id}`) clearHighlight();
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', flex: 1 }}>
                  <div style={{ fontSize: 'var(--fs-xs)', fontWeight: 500, color: 'var(--text-muted)' }}>
                    {comp.tags.join(' · ')}
                  </div>

                  <h3 style={{ margin: 0, fontSize: 'var(--fs-md)', fontWeight: 600, lineHeight: 1.3, color: 'var(--text)' }}>
                    {comp.title}
                  </h3>

                  <div className="kv-rows" style={{ marginTop: 'auto' }}>
                    <div className="kv-row">
                      <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 500, color: 'var(--text-muted)' }}>
                        Hạn nộp
                      </span>
                      <strong style={{ fontSize: 'var(--fs-sm)', fontWeight: 600, color: 'var(--text)' }}>
                        {comp.deadline.replace(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/, '$3/$2/$1')}
                      </strong>
                    </div>
                    <div className="kv-row">
                      <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 500, color: 'var(--text-muted)' }}>
                        Giải thưởng
                      </span>
                      <strong style={{ fontSize: 'var(--fs-sm)', fontWeight: 600, color: 'var(--text)', textAlign: 'right' }}>
                        {comp.prize}
                      </strong>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 'var(--space-2)', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', paddingTop: 'var(--space-3)', borderTop: '1px solid var(--border)' }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => {
                        triggerHighlight(`comp-${comp.id}`);
                        onAskAgent(`Mình thiếu gì để thi ${comp.title}?`);
                      }}
                    >
                      <MessageSquare size={14} /> Xem mình còn thiếu gì?
                    </button>
                    {onCreateTeam ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        disabled={loading}
                        onClick={() => {
                          triggerHighlight(`comp-${comp.id}`);
                          void onCreateTeam(comp.id);
                        }}
                      >
                        <Users size={14} /> Ghép nhóm
                      </button>
                    ) : null}
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </section>
      </div>

      {/* Confirm Delete Modal */}
      <ModalDialog
        open={editProfileOpen}
        title={isNewAccount ? `Hoàn thiện hồ sơ của ${profile.name}` : 'Chỉnh sửa hồ sơ cá nhân'}
        onClose={() => setEditProfileOpen(false)}
      >
        <form onSubmit={(e) => void handleSaveProfile(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
          {isNewAccount ? (
            <div className="callout callout-info" style={{ display: 'block', fontSize: '0.82rem', lineHeight: 1.55 }}>
              Chào <strong>{profile.name}</strong>! Điền nhanh vài thông tin về bạn để Trợ lý AI tư vấn cuộc thi và ghép đội chuẩn theo năng lực của riêng bạn.
            </div>
          ) : null}
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Họ và tên</span>
            <input
              type="text"
              required
              minLength={2}
              className="form-input"
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              disabled={savingProfile}
            />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Giới thiệu ngắn (Bio)</span>
            <textarea
              rows={2}
              className="form-textarea"
              placeholder="Ví dụ: Sinh viên năm 3 CNTT thích làm AI Agent và Backend..."
              value={formBio}
              onChange={(e) => setFormBio(e.target.value)}
              disabled={savingProfile}
            />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Trường học</span>
              <input
                type="text"
                className="form-input"
                placeholder="ĐH Bách Khoa..."
                value={formSchool}
                onChange={(e) => setFormSchool(e.target.value)}
                disabled={savingProfile}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Tỉnh / Thành phố</span>
              <input
                type="text"
                className="form-input"
                placeholder="TP. Hồ Chí Minh"
                value={formProvince}
                onChange={(e) => setFormProvince(e.target.value)}
                disabled={savingProfile}
              />
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.6rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Giới tính</span>
              <select
                className="form-select"
                value={formGender}
                onChange={(e) => setFormGender(e.target.value)}
                disabled={savingProfile}
              >
                <option value="">Chọn giới tính</option>
                <option value="Nam">Nam</option>
                <option value="Nữ">Nữ</option>
                <option value="Khác">Khác</option>
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Ngày sinh</span>
              <input
                type="date"
                className="form-input"
                value={formDob}
                onChange={(e) => setFormDob(e.target.value)}
                disabled={savingProfile}
              />
            </label>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.82rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>
              Lĩnh vực quan tâm (chọn sẵn hoặc tự nhập thêm, tối đa 10)
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
              {DOMAIN_CHOICES.map((d) => {
                const active = formDomains.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    className={`btn btn-sm ${active ? 'btn-primary' : ''}`}
                    onClick={() =>
                      setFormDomains((prev) =>
                        prev.includes(d)
                          ? prev.filter((x) => x !== d)
                          : prev.length < 10
                          ? [...prev, d]
                          : prev
                      )
                    }
                  >
                    {d}
                  </button>
                );
              })}
              {formDomains
                .filter((d) => !DOMAIN_CHOICES.includes(d))
                .map((custom) => (
                  <button
                    key={custom}
                    type="button"
                    className="btn btn-sm btn-primary"
                    title="Bấm để bỏ lĩnh vực này"
                    onClick={() => setFormDomains((prev) => prev.filter((x) => x !== custom))}
                  >
                    {custom} ×
                  </button>
                ))}
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', marginTop: '0.15rem' }}>
              <input
                type="text"
                className="form-input"
                placeholder="Nhập lĩnh vực khác (vd: Mobile, IoT, Fintech, Robotics, Cybersecurity...)"
                value={customDomainInput}
                onChange={(e) => setCustomDomainInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddCustomDomain();
                  }
                }}
                disabled={savingProfile || formDomains.length >= 10}
              />
              <button
                type="button"
                className="btn btn-sm"
                style={{ whiteSpace: 'nowrap' }}
                disabled={savingProfile || !customDomainInput.trim() || formDomains.length >= 10}
                onClick={handleAddCustomDomain}
              >
                + Thêm
              </button>
            </div>
          </div>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.82rem' }}>
            <span style={{ color: 'var(--text-secondary)' }}>Kỹ năng nổi bật (tối đa 5, cách nhau bằng dấu phẩy)</span>
            <input
              type="text"
              className="form-input"
              placeholder="Ví dụ: Python, API, SQL, React, Thuyết trình"
              value={formSkillsText}
              onChange={(e) => setFormSkillsText(e.target.value)}
              disabled={savingProfile}
            />
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.35rem' }}>
            <button type="button" className="btn" onClick={() => setEditProfileOpen(false)}>
              Để sau
            </button>
            <button type="submit" className="btn btn-primary" disabled={savingProfile || !formName.trim()}>
              {savingProfile ? 'Đang lưu...' : 'Lưu hồ sơ'}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={confirmDeleteOpen}
        title="Xác nhận xóa toàn bộ dữ liệu phiên?"
        onClose={() => setConfirmDeleteOpen(false)}
        footer={
          <>
            <button type="button" className="btn" autoFocus onClick={() => setConfirmDeleteOpen(false)}>
              Giữ lại
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={async () => {
                setConfirmDeleteOpen(false);
                await onDeleteAllData();
              }}
            >
              Xóa toàn bộ
            </button>
          </>
        }
      >
        <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
          Hành động này sẽ xóa toàn bộ thông tin hồ sơ tạm, lịch sử làm việc với trợ lý AI và các bản Portfolio bạn
          vừa tạo trong phiên hiện tại.
        </p>
      </ModalDialog>
    </div>
  );
}
