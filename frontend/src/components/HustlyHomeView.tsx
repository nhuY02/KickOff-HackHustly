import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ExternalLink,
  FileText,
  FileUp,
  GraduationCap,
  MapPin,
  Pencil,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { API_BASE_URL, USE_MOCK } from '../api';
import type { Competition, Consent, Goal, Profile } from '../types';
import { GOAL_OPTIONS } from '../api/mockAgentData';
import { ModalDialog } from './ModalDialog';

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
    el.style.outline = '2px solid #818cf8';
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
      {/* LEFT COLUMN: Simulated hustlyspace Profile Card (all Section 2 fields) */}
      <aside style={{ display: 'flex', flexDirection: 'column', gap: '1rem', minWidth: 0 }}>
        <section className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', minWidth: 0 }}>
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 14,
                background: 'linear-gradient(135deg, #4f46e5, #0ea5e9)',
                display: 'grid',
                placeItems: 'center',
                fontWeight: 800,
                fontSize: '1.25rem',
                flexShrink: 0,
              }}
            >
              {profile.name.slice(0, 1).toUpperCase()}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                <h1
                  style={{
                    margin: 0,
                    fontSize: '1.12rem',
                    fontWeight: 800,
                    lineHeight: 1.25,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                  title={profile.name}
                >
                  {profile.name}
                </h1>
                {onUpdateProfile ? (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setEditProfileOpen(true)}
                    title="Cập nhật thông tin hồ sơ cá nhân"
                  >
                    <Pencil size={12} /> Sửa hồ sơ
                  </button>
                ) : null}
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.35rem',
                  marginTop: '0.25rem',
                  fontSize: '0.8rem',
                  color: '#a5b4fc',
                }}
              >
                <Users size={13} style={{ flexShrink: 0 }} />
                <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {profile.tribe}
                </span>
              </div>
            </div>
          </div>

          <p style={{ margin: '0.85rem 0 0.75rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            {profile.bio}
          </p>

          <button
            type="button"
            className="btn btn-sm"
            style={{ width: '100%', marginBottom: '0.85rem', whiteSpace: 'nowrap' }}
            onClick={() => void handleShareProfile()}
            title="Sao chép liên kết hồ sơ mô phỏng"
          >
            <Share2 size={13} />
            {shareCopied ? 'Đã sao chép liên kết hồ sơ' : 'Share profile'}
          </button>

          {/* Demographic / School / Social Info (Section 2 — NOT used for scoring!) */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '0.45rem',
              paddingTop: '0.8rem',
              borderTop: '1px solid var(--border-light)',
              fontSize: '0.82rem',
              color: 'var(--text-secondary)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <GraduationCap size={14} color="#94a3b8" />
              <span>{profile.school}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <MapPin size={14} color="#94a3b8" />
              <span>{profile.province}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <UserIcon size={14} color="#94a3b8" />
              <span>
                Giới tính: {profile.gender} · Ngày sinh: {profile.dob}
              </span>
            </div>
            <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
              * Giới tính, tỉnh thành, trường học và ngày sinh không dùng để chấm điểm hay suy luận năm học.
            </div>
          </div>

          {/* Social Links */}
          {profile.social_links.length > 0 ? (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', marginTop: '0.8rem' }}>
              {profile.social_links.map((link) => (
                <a
                  key={link.url}
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="badge badge-neutral"
                >
                  {link.label}
                  <ExternalLink size={11} />
                </a>
              ))}
            </div>
          ) : null}

          {/* Domains (multi-select) */}
          <div style={{ marginTop: '1rem', paddingTop: '0.85rem', borderTop: '1px solid var(--border-light)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
              <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Chuyên môn
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              {profile.domains.map((d) => (
                <span key={d} className="badge badge-info">
                  {d}
                </span>
              ))}
            </div>
          </div>

          {/* Skillset (max 5, source self) */}
          <div id="section-profile-skills" style={{ marginTop: '0.95rem', paddingTop: '0.85rem', borderTop: '1px solid var(--border-light)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
              <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Skillset ({profile.skillset.length}/5)
              </span>
              <span className="badge badge-neutral">tối đa 5</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              {profile.skillset.map((skill) => (
                <span key={skill} className="badge badge-success">
                  {skill}
                </span>
              ))}
            </div>
          </div>

          {/* Multi-Select Goal Selector for Personalization */}
          <div style={{ marginTop: '0.95rem', paddingTop: '0.85rem', borderTop: '1px solid var(--border-light)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem' }}>
              <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                Mục tiêu tham gia
              </span>
              <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Chọn nhiều</span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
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
                  if (next.length === 0) return; // Keep at least 1 goal selected
                  void onUpdateGoals(next);
                };
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={active}
                    className={`btn btn-sm ${active ? 'btn-primary' : ''}`}
                    disabled={loading}
                    onClick={handleToggle}
                    style={{ fontSize: '0.75rem', padding: '0.28rem 0.6rem' }}
                  >
                    {active ? '✓ ' : ''}
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* CV Upload / Link */}
          <div id="section-cv-upload" style={{ marginTop: '0.95rem', paddingTop: '0.85rem', borderTop: '1px solid var(--border-light)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.82rem', fontWeight: 700, marginBottom: '0.45rem' }}>
              <FileText size={14} color="#a5b4fc" />
              <span>Hồ sơ CV</span>
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.5rem', overflowWrap: 'anywhere' }}>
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
        <section className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.6rem' }}>
            <ShieldCheck size={17} color="#34d399" />
            <h2 style={{ margin: 0, fontSize: '0.95rem' }}>Quyền riêng tư &amp; Dữ liệu</h2>
          </div>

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
                style={{ accentColor: '#6366f1', width: 16, height: 16, marginTop: '2px', flexShrink: 0 }}
              />
              <span>Cho phép trợ lý AI đọc CV của tôi</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.55rem', fontSize: '0.84rem', lineHeight: 1.4, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={profile.consent.read_github}
                disabled={loading}
                onChange={(e) => void handleConsentToggle('read_github', e.target.checked)}
                style={{ accentColor: '#6366f1', width: 16, height: 16, marginTop: '2px', flexShrink: 0 }}
              />
              <span>Cho phép trợ lý AI xem dự án GitHub công khai</span>
            </label>

            {!USE_MOCK ? (
              profile.github_connected ? (
                <div
                  style={{
                    marginTop: '0.25rem',
                    padding: '0.45rem 0.7rem',
                    borderRadius: '10px',
                    background: 'rgba(16, 185, 129, 0.08)',
                    border: '1px solid rgba(52, 211, 153, 0.28)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                  }}
                >
                  <span
                    style={{
                      fontSize: '0.8rem',
                      color: '#6ee7b7',
                      fontWeight: 600,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      minWidth: 0,
                    }}
                  >
                    ✓ GitHub:{' '}
                    <a
                      href={profile.github_connected.profile_url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: 'var(--text-primary)', fontWeight: 700, textDecoration: 'none' }}
                    >
                      @{profile.github_connected.username}
                    </a>
                  </span>
                  {onDisconnectGithub ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      style={{
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        padding: '0.24rem 0.55rem',
                        fontSize: '0.74rem',
                        borderColor: 'rgba(248, 113, 113, 0.35)',
                        color: '#fca5a5',
                        background: 'rgba(239, 68, 68, 0.08)',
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
      </aside>

      {/* RIGHT COLUMN: Simulated hustlyspace Feed — Competitions & Agent Quick Entry */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem', minWidth: 0 }}>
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
            <section
              className="card"
              style={{
                padding: '0.85rem 1.05rem',
                borderColor: 'rgba(99, 102, 241, 0.3)',
                background: 'linear-gradient(180deg, rgba(23, 29, 44, 0.92) 0%, rgba(17, 21, 32, 0.96) 100%)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap', minWidth: 0 }}>
                  <h2 style={{ margin: 0, fontSize: '0.92rem', fontWeight: 700 }}>
                    Bắt đầu nhanh
                  </h2>
                  <div
                    style={{
                      width: '110px',
                      height: '5px',
                      borderRadius: '999px',
                      background: 'rgba(255,255,255,0.08)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${percent}%`,
                        height: '100%',
                        borderRadius: '999px',
                        background: 'linear-gradient(90deg, #6366f1, #34d399)',
                        transition: 'width 0.25s ease',
                      }}
                    />
                  </div>
                  <span style={{ fontSize: '0.74rem', fontWeight: 700, color: '#a5b4fc' }}>
                    {doneCount}/{steps.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={toggleChecklist}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.25rem',
                    padding: '0.25rem 0.5rem',
                    borderRadius: '7px',
                    border: '1px solid transparent',
                    background: 'transparent',
                    color: 'var(--text-muted)',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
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
                <div className="onboarding-steps-grid" style={{ marginTop: '0.7rem' }}>
                  {steps.map((step, idx) => {
                    const isNext = step.key === nextStepKey;
                    return (
                      <div
                        key={step.key}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                          padding: '0.6rem 0.72rem',
                          borderRadius: '10px',
                          minWidth: 0,
                          background: step.done
                            ? 'rgba(16, 185, 129, 0.08)'
                            : isNext
                              ? 'rgba(99, 102, 241, 0.14)'
                              : 'rgba(9, 11, 16, 0.6)',
                          border: step.done
                            ? '1px solid rgba(52, 211, 153, 0.25)'
                            : isNext
                              ? '1px solid rgba(129, 140, 248, 0.55)'
                              : '1px solid var(--border-light)',
                          transition: 'border-color 0.2s ease, background 0.2s ease',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                          <span style={{ flexShrink: 0, display: 'inline-flex' }}>
                            {step.done ? (
                              <CheckCircle2 size={15} color="#34d399" />
                            ) : (
                              <Circle size={15} color={isNext ? '#a5b4fc' : 'var(--text-muted)'} />
                            )}
                          </span>
                          <span
                            style={{
                              fontSize: '0.8rem',
                              fontWeight: 700,
                              color: step.done
                                ? '#cbd5e1'
                                : isNext
                                  ? '#ffffff'
                                  : 'var(--text-secondary)',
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
                          <span style={{ fontSize: '0.72rem', fontWeight: 600, color: '#34d399', paddingLeft: '1.3rem' }}>
                            Đã xong
                          </span>
                        ) : (
                          <button
                            type="button"
                            className={`btn btn-sm ${isNext ? 'btn-primary' : ''}`}
                            onClick={step.action}
                            style={{
                              width: '100%',
                              justifyContent: 'center',
                              fontSize: '0.73rem',
                              padding: '0.28rem 0.55rem',
                            }}
                          >
                            {step.cta}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </section>
          );
        })()}

        {/* Hero Callout introducing the integrated AI Agent */}
        <section
          className="card"
          style={{
            background: 'linear-gradient(135deg, rgba(79,70,229,0.22) 0%, rgba(17,21,32,0.95) 65%)',
            borderColor: 'rgba(99,102,241,0.45)',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.85rem' }}>
            <div style={{ flex: '1 1 320px', minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.35rem' }}>
                <span className="badge badge-info">
                  <Sparkles size={12} /> Hustly AI Agent
                </span>
              </div>
              <h2 style={{ margin: '0 0 0.3rem', fontSize: '1.25rem', fontWeight: 800 }}>
                Đồng hành thi đấu &amp; xây Portfolio ngay trên hồ sơ của bạn
              </h2>
              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                Trợ lý đọc sẵn hồ sơ bên trái, đối chiếu với yêu cầu cuộc thi, chỉ hỏi đúng thông tin còn thiếu
                và <strong>luôn dừng xin bạn xác nhận</strong> trước khi cập nhật hồ sơ hay lưu vào Portfolio.
              </p>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', width: '100%' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onAskAgent('Cuộc thi nào hợp với mình?')}
              >
                <Sparkles size={15} />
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
        </section>

        {/* Competitions List from hustlyspace */}
        <section id="section-competitions" className="card">
          <div style={{ marginBottom: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>
                Cuộc thi đang mở trên hustlyspace ({competitions.length})
              </h2>
              <span className="mock-pill" style={{ flexShrink: 0 }}>Dữ liệu giả lập</span>
            </div>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Bấm “Xem mình còn thiếu gì?” trên bất kỳ cuộc thi nào để trợ lý AI đối chiếu nhanh với hồ sơ của bạn.
            </p>
          </div>

          <div className="grid-2">
            {competitions.map((comp) => {
              const visibleTags = comp.tags.slice(0, 2);
              const extraTagCount = Math.max(0, comp.tags.length - 2);
              return (
                <article
                  key={comp.id}
                  className="card-elevated"
                  style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', height: '100%' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'nowrap', overflow: 'hidden' }}>
                    {visibleTags.map((tag) => (
                      <span
                        key={tag}
                        className="badge badge-neutral"
                        style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}
                      >
                        {tag}
                      </span>
                    ))}
                    {extraTagCount > 0 ? (
                      <span className="badge badge-neutral">+{extraTagCount}</span>
                    ) : null}
                  </div>

                  <h3 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 700, lineHeight: 1.3 }}>
                    {comp.title}
                  </h3>
                  {comp.summary ? (
                    <p
                      style={{
                        margin: 0,
                        fontSize: '0.82rem',
                        color: 'var(--text-secondary)',
                        lineHeight: 1.5,
                      }}
                    >
                      {comp.summary}
                    </p>
                  ) : null}

                  <div
                    style={{
                      marginTop: 'auto',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.55rem',
                      padding: '0.7rem 0.85rem',
                      borderRadius: '10px',
                      background: 'rgba(9, 11, 16, 0.55)',
                      border: '1px solid var(--border-light)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '0.5rem',
                        fontSize: '0.79rem',
                      }}
                    >
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-muted)' }}>
                        <Calendar size={13} /> Hạn nộp
                      </span>
                      <strong className="mono" style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                        {comp.deadline.replace(
                          /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/,
                          '$3/$2/$1'
                        )}
                      </strong>
                    </div>

                    <div
                      style={{
                        paddingTop: '0.5rem',
                        borderTop: '1px solid rgba(34, 43, 64, 0.7)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.2rem',
                      }}
                    >
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          fontSize: '0.75rem',
                          color: 'var(--text-muted)',
                        }}
                      >
                        <Trophy size={13} color="#fbbf24" /> Giải thưởng
                      </span>
                      <strong
                        style={{
                          fontSize: '0.84rem',
                          color: 'var(--text-primary)',
                          fontWeight: 700,
                          lineHeight: 1.35,
                        }}
                      >
                        {comp.prize}
                      </strong>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      style={{ flex: '1 1 130px' }}
                      onClick={() => onAskAgent(`Mình thiếu gì để thi ${comp.title}?`)}
                    >
                      <Sparkles size={13} /> Xem mình còn thiếu gì?
                    </button>
                    {onCreateTeam ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        style={{ flex: '0 0 auto' }}
                        disabled={loading}
                        onClick={() => void onCreateTeam(comp.id)}
                      >
                        <Users size={13} /> Ghép nhóm
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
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
