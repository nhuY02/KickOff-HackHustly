import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Check, Eye, EyeOff, KeyRound, Loader2, Lock, Mail, ShieldCheck, User, X } from 'lucide-react';
import { api } from '../api';

type AuthMode = 'login' | 'register' | 'verify' | 'forgot' | 'reset';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: () => Promise<void>;
}

function checkPasswordRules(pw: string) {
  return {
    length: pw.length >= 8,
    upper: /[A-Z]/.test(pw),
    lower: /[a-z]/.test(pw),
    digit: /\d/.test(pw),
    special: /[^A-Za-z0-9\s]/.test(pw),
  };
}

function PasswordRulesList({ password }: { password: string }) {
  const r = checkPasswordRules(password);
  const items = [
    { ok: r.length, label: 'Ít nhất 8 ký tự' },
    { ok: r.upper, label: 'Có chữ in hoa (A-Z)' },
    { ok: r.lower, label: 'Có chữ thường (a-z)' },
    { ok: r.digit, label: 'Có chữ số (0-9)' },
    { ok: r.special, label: 'Có ký tự đặc biệt (!@#$...)' },
  ];
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
        gap: '0.28rem 0.6rem',
        padding: '0.55rem 0.7rem',
        borderRadius: '8px',
        background: 'var(--bg-canvas)',
        border: '1px solid var(--border-light)',
        fontSize: '0.74rem',
      }}
    >
      {items.map((item) => (
        <div
          key={item.label}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.32rem',
            color: item.ok ? 'var(--success)' : 'var(--text-muted)',
          }}
        >
          <Check size={12} style={{ opacity: item.ok ? 1 : 0.3, flexShrink: 0 }} />
          <span>{item.label}</span>
        </div>
      ))}
    </div>
  );
}

export function AuthModal({ open, onClose, onAuthenticated }: AuthModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open) {
      setMode('login');
      setPassword('');
      setConfirmPassword('');
      setOtpCode('');
      setError(null);
      setNotice(null);
      setShowPassword(false);
      setShowConfirm(false);
      if (!dlg.open) {
        dlg.showModal();
      }
    } else if (dlg.open) {
      dlg.close();
    }
  }, [open]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    setShowPassword(false);
    setShowConfirm(false);
  };

  const pwRules = checkPasswordRules(password);
  const pwValid = pwRules.length && pwRules.upper && pwRules.lower && pwRules.digit && pwRules.special;

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await api.loginAccount({ email: email.trim(), password });
      onClose();
      await onAuthenticated();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Đăng nhập thất bại.';
      setError(msg);
      if (msg.includes('chưa được xác thực')) {
        setMode('verify');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!pwValid) {
      setError('Mật khẩu chưa đạt đủ 5 tiêu chí bảo mật bên dưới.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.registerAccount({
        name: name.trim(),
        email: email.trim(),
        password,
      });
      setNotice(res.message);
      setOtpCode('');
      setMode('verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đăng ký thất bại.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEmail = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.verifyEmail({ email: email.trim(), code: otpCode.trim() });
      onClose();
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mã xác thực không hợp lệ.');
    } finally {
      setBusy(false);
    }
  };

  const handleResendOtp = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await api.resendVerification(email.trim());
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi lại được mã.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgotPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await api.forgotPassword(email.trim());
      setNotice(res.message);
      setOtpCode('');
      setPassword('');
      setConfirmPassword('');
      setMode('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể gửi mã đặt lại mật khẩu.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!pwValid) {
      setError('Mật khẩu mới chưa đạt đủ 5 tiêu chí bảo mật.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setBusy(true);
    try {
      const res = await api.resetPassword({
        email: email.trim(),
        code: otpCode.trim(),
        new_password: password,
      });
      setPassword('');
      setConfirmPassword('');
      setOtpCode('');
      setNotice(res.message);
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Đặt lại mật khẩu thất bại.');
    } finally {
      setBusy(false);
    }
  };

  const titles: Record<AuthMode, string> = {
    login: 'Đăng nhập tài khoản Hustly',
    register: 'Đăng ký tài khoản mới',
    verify: 'Xác thực địa chỉ Email',
    forgot: 'Quên mật khẩu',
    reset: 'Đặt lại mật khẩu mới',
  };

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      style={{ maxWidth: 460 }}
    >
      <div className="dialog-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <ShieldCheck size={18} color="var(--accent)" />
          <h3 className="dialog-title">{titles[mode]}</h3>
        </div>
        <button type="button" className="btn-icon" onClick={onClose} aria-label="Đóng">
          <X size={16} />
        </button>
      </div>

      <div className="dialog-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        {mode === 'login' || mode === 'register' ? (
          <div className="teammate-sidebar-tabs" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
            <button
              type="button"
              className={`teammate-sidebar-tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => switchMode('login')}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              className={`teammate-sidebar-tab ${mode === 'register' ? 'active' : ''}`}
              onClick={() => switchMode('register')}
            >
              Đăng ký
            </button>
          </div>
        ) : null}

        {error ? <div className="callout callout-danger">{error}</div> : null}
        {notice ? <div className="callout callout-success">{notice}</div> : null}

        {/* LOGIN */}
        {mode === 'login' ? (
          <form onSubmit={(e) => void handleLogin(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.82rem' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-secondary)' }}>
                <Mail size={13} /> Email
              </span>
              <input
                type="email"
                required
                className="form-input"
                placeholder="ban@hustly.vn"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.82rem' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-secondary)' }}>
                <Lock size={13} /> Mật khẩu
              </span>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  className="form-input"
                  style={{ paddingRight: '2.4rem' }}
                  placeholder="Nhập mật khẩu..."
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  style={{
                    position: 'absolute',
                    right: '0.55rem',
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    display: 'grid',
                    placeItems: 'center',
                    padding: '0.2rem',
                  }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => switchMode('forgot')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--accent)',
                  fontSize: '0.78rem',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                Quên mật khẩu?
              </button>
            </div>

            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? <Loader2 size={15} className="spin" /> : null}
              Đăng nhập
            </button>
          </form>
        ) : null}

        {/* REGISTER */}
        {mode === 'register' ? (
          <form onSubmit={(e) => void handleRegister(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem', fontSize: '0.82rem' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-secondary)' }}>
                <User size={13} /> Họ và tên
              </span>
              <input
                type="text"
                required
                minLength={2}
                className="form-input"
                placeholder="Nguyễn Văn A"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={busy}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem', fontSize: '0.82rem' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-secondary)' }}>
                <Mail size={13} /> Email
              </span>
              <input
                type="email"
                required
                className="form-input"
                placeholder="ban@hustly.vn"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem', fontSize: '0.82rem' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', color: 'var(--text-secondary)' }}>
                <Lock size={13} /> Mật khẩu
              </span>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  className="form-input"
                  style={{ paddingRight: '2.4rem' }}
                  placeholder="Tối thiểu 8 ký tự (hoa, thường, số, ký tự đặc biệt)"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  style={{
                    position: 'absolute',
                    right: '0.55rem',
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    display: 'grid',
                    placeItems: 'center',
                    padding: '0.2rem',
                  }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            <PasswordRulesList password={password} />

            <label style={{ display: 'flex', flexDirection: 'column', gap: '0.28rem', fontSize: '0.82rem' }}>
              <span style={{ color: 'var(--text-secondary)' }}>Nhập lại mật khẩu</span>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <input
                  type={showConfirm ? 'text' : 'password'}
                  required
                  className="form-input"
                  style={{ paddingRight: '2.4rem' }}
                  placeholder="Nhập lại mật khẩu..."
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={busy}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm((v) => !v)}
                  aria-label={showConfirm ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  style={{
                    position: 'absolute',
                    right: '0.55rem',
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-secondary)',
                    cursor: 'pointer',
                    display: 'grid',
                    placeItems: 'center',
                    padding: '0.2rem',
                  }}
                >
                  {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </label>

            <button type="submit" className="btn btn-primary" disabled={busy || !pwValid}>
              {busy ? <Loader2 size={15} className="spin" /> : null}
              Tạo tài khoản &amp; Gửi mã xác thực Email
            </button>
          </form>
        ) : null}

        {/* VERIFY EMAIL */}
        {mode === 'verify' ? (
          <form onSubmit={(e) => void handleVerifyEmail(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Nhập mã xác thực 6 chữ số đã gửi tới <strong style={{ color: 'var(--text-primary)' }}>{email}</strong>.
            </div>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              className="form-input mono"
              style={{ textAlign: 'center', fontSize: '1.15rem', letterSpacing: '0.25em' }}
              placeholder="000000"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              disabled={busy}
            />
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="btn" disabled={busy} onClick={() => void handleResendOtp()}>
                Gửi lại mã
              </button>
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={busy || otpCode.length !== 6}>
                {busy ? <Loader2 size={15} className="spin" /> : null}
                Xác thực &amp; Đăng nhập
              </button>
            </div>
          </form>
        ) : null}

        {/* FORGOT PASSWORD */}
        {mode === 'forgot' ? (
          <form onSubmit={(e) => void handleForgotPassword(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              Nhập email tài khoản của bạn để nhận mã 6 số đặt lại mật khẩu.
            </div>
            <input
              type="email"
              required
              className="form-input"
              placeholder="ban@hustly.vn"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={busy}
            />
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button type="button" className="btn" onClick={() => switchMode('login')}>
                Quay lại
              </button>
              <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={busy}>
                {busy ? <Loader2 size={15} className="spin" /> : <KeyRound size={15} />}
                Gửi mã đặt lại mật khẩu
              </button>
            </div>
          </form>
        ) : null}

        {/* RESET PASSWORD */}
        {mode === 'reset' ? (
          <form onSubmit={(e) => void handleResetPassword(e)} style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              className="form-input mono"
              style={{ textAlign: 'center', fontSize: '1.05rem', letterSpacing: '0.2em' }}
              placeholder="Nhập mã OTP 6 số"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              disabled={busy}
            />
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                className="form-input"
                style={{ paddingRight: '2.4rem' }}
                placeholder="Mật khẩu mới..."
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                style={{
                  position: 'absolute',
                  right: '0.55rem',
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <PasswordRulesList password={password} />
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <input
                type={showConfirm ? 'text' : 'password'}
                required
                className="form-input"
                style={{ paddingRight: '2.4rem' }}
                placeholder="Xác nhận mật khẩu mới..."
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                style={{
                  position: 'absolute',
                  right: '0.55rem',
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-secondary)',
                  cursor: 'pointer',
                }}
              >
                {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy || !pwValid || otpCode.length !== 6}>
              {busy ? <Loader2 size={15} className="spin" /> : null}
              Đặt lại mật khẩu
            </button>
          </form>
        ) : null}
      </div>
    </dialog>
  );
}
