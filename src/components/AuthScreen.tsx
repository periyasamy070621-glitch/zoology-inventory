import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, ShieldCheck, AlertCircle, Download } from 'lucide-react';
import { apiFetch, setAuthToken } from '../api';
import type { AuthUser } from '../types';
import { inputCls, labelCls } from './SharedUI';

const REMEMBER_KEY = 'zoology_last_username';

export function AuthScreen({
  bootstrapped,
  onAuthenticated,
  onBootstrapped,
}: {
  bootstrapped: boolean;
  onAuthenticated: (user: AuthUser) => void;
  onBootstrapped: () => void;
}) {
  const [mode, setMode] = useState<'setup' | 'login'>(bootstrapped ? 'login' : 'setup');
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberUsername, setRememberUsername] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setMode(bootstrapped ? 'login' : 'setup');
    if (bootstrapped) {
      const saved = window.localStorage.getItem(REMEMBER_KEY);
      if (saved) {
        setUsername(saved);
        setRememberUsername(true);
      }
    }
  }, [bootstrapped]);

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (fullName.trim().length < 2) {
      setError('Please enter the administrator full name.');
      return;
    }
    if (username.trim().length < 3) {
      setError('Username must be at least 3 characters.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const data = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          full_name: fullName.trim(),
          username: username.trim(),
          email: email.trim() || undefined,
          password,
        }),
      });
      setAuthToken(data.token);
      onBootstrapped();
      onAuthenticated(data.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to complete administrator setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !password) {
      setError('Please enter both username and password.');
      return;
    }
    setSubmitting(true);
    try {
      const data = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username: username.trim(), password }),
      });
      if (rememberUsername) {
        window.localStorage.setItem(REMEMBER_KEY, username.trim());
      } else {
        window.localStorage.removeItem(REMEMBER_KEY);
      }
      setAuthToken(data.token);
      onAuthenticated(data.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col">
      <div className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm items-stretch">
          {/* Institutional visual side panel */}
          <div className="lg:col-span-6 relative bg-[#0F294A] text-white flex flex-col justify-between min-h-[260px] lg:min-h-[580px] overflow-hidden">
            <img
              src="/src/assets/images/zoology_lab_login_1798438248158.jpg"
              alt="Department of Zoology compound microscope and laboratory bench"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-45"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#08182E]/95 via-[#0F294A]/70 to-[#0F294A]/65" />

            <div className="relative z-10 p-8 sm:p-10">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 24 24" className="w-6 h-6 text-white" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d="M9 3h6l1 6H8l1-6Z" />
                    <path d="M12 9v5" />
                    <path d="M8 14h8" />
                    <path d="M6 21h12" />
                    <path d="M16 10a5 5 0 0 1 0 10" />
                    <circle cx="12" cy="14" r="1.5" />
                  </svg>
                </div>
                <div>
                  <p className="text-xs font-medium text-blue-100">Government Arts College, Salem – 7</p>
                  <p className="text-sm font-semibold text-white">Department of Zoology</p>
                </div>
              </div>
            </div>

            <div className="relative z-10 p-8 sm:p-10">
              <h1 className="text-2xl sm:text-3xl font-bold leading-tight text-white [text-wrap:balance]">
                Zoology Laboratory Inventory Management System
              </h1>
              <p className="text-sm text-slate-200 mt-3 leading-relaxed max-w-md">
                Structured register for laboratory equipment, batch-tracked chemicals, glassware, zoological specimens, prepared microscope slides, educational models, stock movements, and borrowing.
              </p>
              <div className="mt-6 pt-5 border-t border-white/20 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-300">
                <span>SQLite Relational Register</span>
                <span aria-hidden="true">·</span>
                <span>Role-Based Staff Access</span>
                <span aria-hidden="true">·</span>
                <span>Offline Windows Desktop Ready</span>
              </div>
            </div>
          </div>

          {/* Auth form side panel */}
          <div className="lg:col-span-6 p-8 sm:p-10 flex flex-col justify-center">
            {mode === 'setup' ? (
              <div>
                <div className="flex items-center gap-2 text-[#1D5EA8] mb-2">
                  <ShieldCheck className="w-5 h-5" />
                  <span className="text-xs font-semibold">First-Run Setup</span>
                </div>
                <h2 className="text-2xl font-bold text-[#0F294A]">Create Administrator Account</h2>
                <p className="text-sm text-slate-500 mt-1.5 leading-relaxed">
                  The database is clean and ready for live department records. Configure the first Administrator account to unlock the system.
                </p>

                {error && (
                  <div className="mt-4 flex items-start gap-2.5 p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-700">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleSetup} className="mt-5 space-y-4">
                  <div>
                    <label className={labelCls} htmlFor="setup-name">Full Name</label>
                    <input
                      id="setup-name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g., Head of Department / Lab Admin"
                      className={inputCls}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls} htmlFor="setup-user">Username</label>
                      <input
                        id="setup-user"
                        type="text"
                        required
                        autoComplete="username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        placeholder="Minimum 3 characters"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className={labelCls} htmlFor="setup-email">Email (Optional)</label>
                      <input
                        id="setup-email"
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@college.edu"
                        className={inputCls}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelCls} htmlFor="setup-pass">Password</label>
                      <div className="relative">
                        <input
                          id="setup-pass"
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Min 6 characters"
                          className={`${inputCls} pr-10`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className={labelCls} htmlFor="setup-confirm">Confirm Password</label>
                      <input
                        id="setup-confirm"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className={inputCls}
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F294A] hover:bg-[#163761] rounded-md transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? 'Creating Administrator...' : 'Initialize System & Enter Dashboard'}
                  </button>
                </form>
              </div>
            ) : (
              <div>
                <p className="text-xs font-semibold text-[#1D5EA8]">Staff Sign In</p>
                <h2 className="text-2xl font-bold text-[#0F294A] mt-1">Department of Zoology Portal</h2>
                <p className="text-sm text-slate-500 mt-1.5">
                  Sign in with your assigned staff username and password.
                </p>

                {error && (
                  <div className="mt-4 flex items-start gap-2.5 p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-700">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <form onSubmit={handleLogin} className="mt-6 space-y-4">
                  <div>
                    <label className={labelCls} htmlFor="login-username">Username</label>
                    <input
                      id="login-username"
                      type="text"
                      required
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Enter username"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls} htmlFor="login-password">Password</label>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter password"
                        className={`${inputCls} pr-10`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberUsername}
                      onChange={(e) => setRememberUsername(e.target.checked)}
                      className="rounded border-slate-300 text-[#1D5EA8] focus:ring-[#1D5EA8]"
                    />
                    Remember username on this computer
                  </label>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F294A] hover:bg-[#163761] rounded-md transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {submitting ? 'Signing In...' : 'Sign In'}
                  </button>
                </form>
              </div>
            )}

            <div className="mt-8 pt-5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>Developed by Periyasamy M. · Computer Science</span>
              <a
                href="/api/export/python-bundle"
                className="inline-flex items-center gap-1 font-medium text-[#1D5EA8] hover:underline whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Python Flask Desktop ZIP
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
