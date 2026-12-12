import { useState, type FormEvent } from 'react';
import { Lock, LogIn, UserPlus } from 'lucide-react';
import { signInWithEmail, signUpWithEmail } from '../lib/dataService';

export function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email.trim(), password);
      } else {
        const res = await signUpWithEmail(email.trim(), password);
        if (res.needsEmailConfirm) {
          setNotice('帳號已建立！請到信箱點擊驗證連結後再回來登入。');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '驗證失敗，請檢查帳號與密碼');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="brand-eyebrow">BRIDGES LOGISTICS NETWORK</div>
        <h1 className="page-title" style={{ marginTop: 4, marginBottom: 6 }}>
          BRIDGES TERMINAL
        </h1>
        <p className="page-subtitle" style={{ marginBottom: 20 }}>
          已連線 Supabase 雲端同步資料庫，請登入你的配送終端機帳號。
        </p>

        <div className="segmented" style={{ marginBottom: 18 }}>
          <button
            type="button"
            id="auth-tab-login"
            className={`segment-btn ${mode === 'login' ? 'active' : ''}`}
            onClick={() => {
              setMode('login');
              setError(null);
              setNotice(null);
            }}
          >
            帳號登入
          </button>
          <button
            type="button"
            id="auth-tab-signup"
            className={`segment-btn ${mode === 'signup' ? 'active' : ''}`}
            onClick={() => {
              setMode('signup');
              setError(null);
              setNotice(null);
            }}
          >
            註冊新帳號
          </button>
        </div>

        <form className="form-grid" onSubmit={handleSubmit}>
          <div>
            <label className="field-label" htmlFor="auth-email">
              Email 信箱
            </label>
            <input
              id="auth-email"
              type="email"
              className="input-control"
              required
              autoComplete="email"
              placeholder="porter@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div>
            <label className="field-label" htmlFor="auth-password">
              密碼（至少 6 碼）
            </label>
            <input
              id="auth-password"
              type="password"
              className="input-control"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {error && <div className="banner error">{error}</div>}
          {notice && <div className="banner success">{notice}</div>}

          <button
            type="submit"
            id="auth-submit-btn"
            className="btn btn-primary btn-full"
            disabled={loading}
          >
            {mode === 'login' ? <LogIn size={16} /> : <UserPlus size={16} />}
            {loading ? '連線驗證中...' : mode === 'login' ? '登入終端機' : '建立終端機帳號'}
          </button>
        </form>

        <div
          style={{
            marginTop: 18,
            paddingTop: 12,
            borderTop: '1px solid var(--border-subtle)',
            fontSize: 12,
            color: 'var(--text-muted)',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Lock size={13} />
          Row-Level Security 已啟用，資料僅限本人存取。
        </div>
      </div>
    </div>
  );
}
