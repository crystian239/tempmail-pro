'use client';

import { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import { toast } from 'sonner';
import { Mail, Lock, Copy, Eye, EyeOff, QrCode, Settings, LogOut, Trash2 } from 'lucide-react';
import * as MailTM from '@/lib/mailtm';

interface Config {
  siteName: string;
  tagline: string;
  logoInitial: string;
  primaryColor: string;
  accentColor: string;
}

interface MessageSummary {
  id: string;
  from: { address: string; name?: string };
  subject: string;
  createdAt: string;
  seen: boolean;
}

interface MessageFull extends MessageSummary {
  text?: string;
  html?: string[];
  intro?: string;
}

const DEFAULT_CONFIG: Config = {
  siteName: 'TempMail Pro',
  tagline: 'E-MAIL DESCARTÁVEL',
  logoInitial: 'T',
  primaryColor: '#d946ef',
  accentColor: '#ec4899',
};

function buildInboxUrl(address: string, password: string) {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';
  const url = new URL(base, window.location.origin);
  url.searchParams.set('email', address);
  url.searchParams.set('password', password);
  return url.toString();
}

export default function Home() {
  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG);
  const [inbox, setInbox] = useState<{ address: string; password: string } | null>(null);
  const [messages, setMessages] = useState<MessageSummary[]>([]);
  const [selected, setSelected] = useState<MessageFull | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showQR, setShowQR] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showExisting, setShowExisting] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [showAdminLogin, setShowAdminLogin] = useState(false);
  const [adminPassword, setAdminPassword] = useState('');
  const pollingRef = useRef<number | null>(null);
  const tokenRef = useRef<string | null>(null);
  const isPollingRef = useRef(false);
  const ADMIN_PASSWORD = 'admin123'; // Senha padrão do admin

  // Load config from localStorage
  useEffect(() => {
    const saved = localStorage.getItem('tempmail-config');
    if (saved) {
      try {
        setConfig(JSON.parse(saved));
      } catch (e) {
        console.error('Failed to load config:', e);
      }
    }

    const params = new URLSearchParams(window.location.search);
    const emailParam = params.get('email');
    const passwordParam = params.get('password');

    if (emailParam && passwordParam) {
      const inbox = { address: emailParam, password: passwordParam };
      setInbox(inbox);
      loadMessages(inbox.address, inbox.password);
      window.history.replaceState({}, document.title, window.location.pathname);
    } else {
      const savedInbox = localStorage.getItem('tempmail-inbox');
      if (savedInbox) {
        try {
          const inbox = JSON.parse(savedInbox);
          setInbox(inbox);
          loadMessages(inbox.address, inbox.password);
        } catch (e) {
          console.error('Failed to load inbox:', e);
        }
      }
    }
  }, []);

  // Apply config to CSS variables
  useEffect(() => {
    document.documentElement.style.setProperty('--primary', config.primaryColor);
    document.documentElement.style.setProperty('--accent', config.accentColor);
  }, [config]);

  const createNewEmail = async () => {
    setLoading(true);
    setError(null);
    try {
      const account = await MailTM.createAccount();
      const { address, password } = account;
      const newInbox = { address, password };
      setInbox(newInbox);
      localStorage.setItem('tempmail-inbox', JSON.stringify(newInbox));
      setSelected(null);
      await loadMessages(address, password);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar email';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const loadMessages = async (address: string, password: string) => {
    if (isPollingRef.current) return;
    isPollingRef.current = true;

    try {
      let token = tokenRef.current;
      if (!token) {
        const account = await MailTM.login(address, password);
        token = account.token;
        tokenRef.current = token;
      }

      let msgs: MessageSummary[];
      try {
        msgs = await MailTM.listMessages(token);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes('401') || message.includes('403')) {
          const account = await MailTM.login(address, password);
          token = account.token;
          tokenRef.current = token;
          msgs = await MailTM.listMessages(token);
        } else {
          throw err;
        }
      }

      setMessages(prev => {
        const prevIds = new Set(prev.map(m => m.id));
        const newIds = new Set(msgs.map(m => m.id));
        if (prevIds.size === newIds.size && Array.from(prevIds).every(id => newIds.has(id))) {
          return prev;
        }
        return msgs;
      });
      setError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao carregar mensagens';
      if (msg.includes('401')) {
        setError('Email ou senha incorretos');
        toast.error('Email ou senha incorretos');
      } else {
        console.error('Failed to load messages:', err);
      }
    } finally {
      isPollingRef.current = false;
    }
  };

  const openMessage = async (id: string) => {
    if (!inbox) return;
    try {
      const account = await MailTM.login(inbox.address, inbox.password);
      const msg = await MailTM.getMessage(account.token, id);
      setSelected(msg);
    } catch (err) {
      console.error('Failed to open message:', err);
      toast.error('Erro ao abrir mensagem');
    }
  };

  const deleteMessage = async (id: string) => {
    if (!inbox) return;
    try {
      const account = await MailTM.login(inbox.address, inbox.password);
      await MailTM.deleteMessage(account.token, id);
      setMessages(messages.filter(m => m.id !== id));
      if (selected?.id === id) setSelected(null);
      toast.success('Mensagem deletada');
    } catch (err: any) {
      console.error('Failed to delete message:', err);
      if (err?.message?.includes('404')) {
        setMessages(messages.filter(m => m.id !== id));
        if (selected?.id === id) setSelected(null);
        toast.success('Mensagem removida');
      } else {
        toast.error('Erro ao deletar mensagem');
      }
    }
  };

  const startPolling = (address: string, password: string) => {
    if (pollingRef.current) {
      window.clearInterval(pollingRef.current);
      pollingRef.current = null;
    }

    loadMessages(address, password);
    pollingRef.current = window.setInterval(() => {
      if (!isPollingRef.current) {
        loadMessages(address, password);
      }
    }, 3000);
  };

  useEffect(() => {
    if (inbox) {
      startPolling(inbox.address, inbox.password);
      return () => {
        if (pollingRef.current) {
          window.clearInterval(pollingRef.current);
          pollingRef.current = null;
        }
      };
    }
  }, [inbox]);

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
    toast.success('Copiado!');
  };

  const handleLogout = () => {
    if (pollingRef.current) {
      window.clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
    tokenRef.current = null;
    setInbox(null);
    setMessages([]);
    setSelected(null);
    localStorage.removeItem('tempmail-inbox');
  };

  const handleSaveConfig = (newConfig: Config) => {
    setConfig(newConfig);
    localStorage.setItem('tempmail-config', JSON.stringify(newConfig));
    setShowSettings(false);
    toast.success('Configurações salvas');
  };

  if (!inbox) {
    return (
      <>
        <Landing
          config={config}
          onCreate={createNewEmail}
          onExisting={() => setShowExisting(true)}
          loading={loading}
          error={error}
        />
        {showSettings && (
          <SettingsModal
            config={config}
            onSave={handleSaveConfig}
            onReset={() => handleSaveConfig(DEFAULT_CONFIG)}
            onClose={() => setShowSettings(false)}
          />
        )}
        {showExisting && (
          <ExistingEmailModal
            onLogin={(address, password) => {
              setInbox({ address, password });
              localStorage.setItem('tempmail-inbox', JSON.stringify({ address, password }));
              loadMessages(address, password);
              setShowExisting(false);
            }}
            onClose={() => setShowExisting(false)}
            loading={loading}
            error={error}
          />
        )}
        <Header config={config} onSettings={() => setShowAdminLogin(true)} isAdmin={isAdmin} />
      </>
    );
  }

  return (
    <>
      <Header
        config={config}
        onSettings={() => setShowAdminLogin(true)}
        onLogout={handleLogout}
        showLogout
        isAdmin={isAdmin}
      />
      <Inbox
        config={config}
        messages={messages}
        selected={selected}
        onOpen={openMessage}
        onDelete={deleteMessage}
        onClose={() => setSelected(null)}
        onCopy={handleCopy}
        copied={copied}
        address={inbox.address}
        password={inbox.password}
        showPassword={showPassword}
        setShowPassword={setShowPassword}
        onShowQR={() => setShowQR(true)}
      />
      {showQR && (
        <QRModal
          address={inbox.address}
          password={inbox.password}
          onClose={() => setShowQR(false)}
          onCopy={handleCopy}
          copied={copied}
        />
      )}
      {showAdminLogin && (
        <AdminLoginModal
          onClose={() => setShowAdminLogin(false)}
          onLogin={(password) => {
            setIsAdmin(true);
            setShowAdminLogin(false);
            setShowSettings(true);
            toast.success('Acesso de admin concedido');
          }}
        />
      )}
      {showSettings && isAdmin && (
        <SettingsModal
          config={config}
          onSave={handleSaveConfig}
          onReset={() => handleSaveConfig(DEFAULT_CONFIG)}
          onClose={() => setShowSettings(false)}
        />
      )}
    </>
  );
}

function Header({
  config,
  onSettings,
  onLogout,
  showLogout,
  isAdmin,
}: {
  config: Config;
  onSettings: () => void;
  onLogout?: () => void;
  showLogout?: boolean;
  isAdmin?: boolean;
}) {
  return (
    <header className="border-b border-border/60 bg-background/80 backdrop-blur-sm sticky top-0 z-40">
      <div className="mx-auto max-w-6xl px-4 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <img
            src="https://d2xsxph8kpxj0f.cloudfront.net/310519663765533376/5Rd8RyfgMJi5CLZae9g9vf/tempmail-icon-ZaZatwJnLdq9BNV5LEexcZ.webp"
            alt="TempMail Pro"
            className="h-10 w-10 rounded-lg"
          />
          <div>
            <div className="font-bold">{config.siteName}</div>
            <div className="text-xs text-muted-foreground">{config.tagline}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onSettings}
            className="p-2 hover:bg-secondary/40 rounded-lg transition-colors"
            title="Configurações"
          >
            <Settings className="h-5 w-5" />
          </button>
          {showLogout && (
            <button
              onClick={onLogout}
              className="p-2 hover:bg-secondary/40 rounded-lg transition-colors"
              title="Sair"
            >
              <LogOut className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

function QRModal({
  address,
  onClose,
  onCopy,
  copied,
  password,
}: {
  address: string;
  password: string;
  onClose: () => void;
  onCopy: (text: string, key: string) => void;
  copied: string | null;
}) {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    const qrData = buildInboxUrl(address, password);
    QRCode.toDataURL(qrData, { width: 260 }).then(setDataUrl).catch(console.error);
  }, [address, password]);

  const handleDownload = () => {
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${address}-qr.png`;
    link.click();
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        const qrUrl = buildInboxUrl(address, password);
        await navigator.share({
          title: 'Email Temporário',
          text: `Abra meu email temporário: ${address}`,
          url: qrUrl,
        });
      } catch (err) {
        console.error('Share failed:', err);
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-md p-4 fade-up"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="surface-card w-full max-w-md p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-[11px] uppercase tracking-[0.18em] text-primary">compartilhar endereço</div>
        <div className="text-xl font-bold">Aponte a câmera</div>
        <p className="mt-1 text-xs text-muted-foreground">Escaneie para abrir esse e-mail no celular ou enviar a alguém.</p>

        <div className="mx-auto mt-5 grid aspect-square w-full max-w-[260px] place-items-center overflow-hidden rounded-2xl bg-white p-3">
          {dataUrl ? (
            <img src={dataUrl} alt={`QR code para ${address}`} className="h-full w-full" />
          ) : (
            <div className="h-full w-full animate-pulse rounded-xl bg-muted/40" />
          )}
        </div>

        <button
          onClick={() => onCopy(address, 'qr-addr')}
          className="mt-4 w-full truncate rounded-lg border border-border bg-card/60 px-3 py-2 font-mono text-xs text-foreground hover:border-primary/60"
        >
          {copied === 'qr-addr' ? '✓ copiado!' : address}
        </button>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button onClick={handleDownload} className="rounded-lg border border-border px-3 py-2 text-xs text-foreground hover:border-primary/60">
            baixar PNG
          </button>
          <button onClick={handleShare} className="btn-primary px-3 py-2 text-xs">
            compartilhar
          </button>
        </div>

        <button onClick={onClose} className="mt-3 text-xs text-muted-foreground hover:text-foreground">
          fechar (Esc)
        </button>
      </div>
    </div>
  );
}

function Landing({
  config,
  onCreate,
  onExisting,
  loading,
  error,
}: {
  config: Config;
  onCreate: () => void;
  onExisting: () => void;
  loading: boolean;
  error: string | null;
}) {
  return (
    <section className="mx-auto flex max-w-3xl flex-col items-center px-4 py-20 text-center">
      <div className="mb-8 flex items-center gap-2 rounded-full border border-border bg-card/60 px-4 py-1.5 text-xs uppercase tracking-[0.18em] text-muted-foreground fade-up">
        <span className="h-1.5 w-1.5 rounded-full bg-primary pulse-dot" />
        instantâneo · privado · grátis
      </div>
      <h1 className="text-5xl md:text-7xl font-bold leading-[1.05] tracking-tight fade-up" style={{ animationDelay: "60ms" }}>
        Seu inbox temporário,
        <br />
        <span className="text-gradient">em segundos.</span>
      </h1>
      <p className="mt-6 max-w-xl text-base md:text-lg text-muted-foreground fade-up" style={{ animationDelay: "120ms" }}>
        Crie um endereço novo ou cole um existente para abrir a caixa.
      </p>

      <div className="mt-10 flex gap-3 fade-up" style={{ animationDelay: "180ms" }}>
        <button onClick={onCreate} disabled={loading} className="btn-primary px-8 py-4 text-base">
          {loading ? "criando…" : "Gerar novo"}
        </button>
        <button onClick={onExisting} className="px-8 py-4 text-base rounded-lg border border-border bg-card/60 hover:border-primary/60 transition-colors">
          Tenho um email
        </button>
      </div>
      {error && <p className="mt-4 text-sm text-destructive">{error}</p>}

      <div className="mt-20 grid w-full gap-4 md:grid-cols-3">
        <Feature title="Tempo real" desc="Mensagens novas aparecem sozinhas — sem recarregar a página." icon="⚡" />
        <Feature title="Códigos em destaque" desc="Detectamos OTP automaticamente e deixamos pronto pra copiar." icon="🔑" />
        <Feature title="Zero fricção" desc="Sem senha, sem confirmação. O endereço fica salvo nesse navegador." icon="🛡" />
      </div>
    </section>
  );
}

function Feature({ title, desc, icon }: { title: string; desc: string; icon: string }) {
  return (
    <div className="surface-card fade-up p-5 text-left">
      <div className="grid h-9 w-9 place-items-center rounded-lg bg-primary/10 text-primary text-lg">{icon}</div>
      <div className="mt-4 font-display font-bold">{title}</div>
      <div className="mt-1 text-sm text-muted-foreground">{desc}</div>
    </div>
  );
}

function ExistingEmailModal({
  onLogin,
  loading,
  error,
  onClose,
}: {
  onLogin: (address: string, password: string) => void;
  loading: boolean;
  error: string | null;
  onClose: () => void;
}) {
  const [address, setAddress] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = () => {
    if (!address || !password) {
      return;
    }
    onLogin(address, password);
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-md p-4 fade-up overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="surface-card w-full max-w-md p-6 my-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="text-[11px] uppercase tracking-[0.18em] text-primary mb-4">tenho um email</div>
        <div className="text-xl font-bold">Abrir caixa de entrada</div>

        <div className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-foreground block mb-2">Endereço</label>
            <input
              type="email"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="usuario@dominio.com"
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground focus:outline-none focus:border-primary/60"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-foreground block mb-2">Senha</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Senha da conta mail.tm"
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground focus:outline-none focus:border-primary/60"
            />
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}

          <button
            onClick={handleSubmit}
            disabled={loading || !address || !password}
            className="btn-primary w-full px-3 py-2 text-sm"
          >
            {loading ? "abrindo…" : "Abrir caixa de entrada"}
          </button>
        </div>

        <p className="text-[11px] text-muted-foreground mt-4">Funciona com qualquer conta mail.tm. As credenciais ficam apenas no seu navegador.</p>

        <button onClick={onClose} className="mt-3 text-xs text-muted-foreground hover:text-foreground">
          cancelar
        </button>
      </div>
    </div>
  );
}

function SettingsModal({
  config,
  onSave,
  onReset,
  onClose,
}: {
  config: Config;
  onSave: (config: Config) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState(config);

  const handleChange = (key: keyof Config, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = () => {
    onSave(form);
  };

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-background/80 backdrop-blur-md p-4 fade-up overflow-y-auto"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="surface-card w-full max-w-md p-6 my-8"
        onClick={(e) => e.stopPropagation()}
        style={{ boxShadow: "var(--shadow-glow)" }}
      >
        <div className="text-[11px] uppercase tracking-[0.18em] text-primary">pré-visualização</div>
        <div className="text-xl font-bold">Configurações</div>

        <div className="mt-6 space-y-4">
          <div>
            <label className="text-xs font-semibold text-foreground block mb-2">Nome do site</label>
            <input
              type="text"
              value={form.siteName}
              onChange={(e) => handleChange("siteName", e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground focus:outline-none focus:border-primary/60"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-foreground block mb-2">Slogan / tagline</label>
            <input
              type="text"
              value={form.tagline}
              onChange={(e) => handleChange("tagline", e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground focus:outline-none focus:border-primary/60"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-foreground block mb-2">Inicial do logo</label>
            <input
              type="text"
              value={form.logoInitial}
              onChange={(e) => handleChange("logoInitial", e.target.value.slice(0, 2))}
              maxLength={2}
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-foreground focus:outline-none focus:border-primary/60"
            />
            <p className="text-[11px] text-muted-foreground mt-1">1 ou 2 letras exibidas no favicon e no cabeçalho.</p>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-foreground block mb-2">Cor primária</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.primaryColor}
                  onChange={(e) => handleChange("primaryColor", e.target.value)}
                  className="h-10 w-10 rounded cursor-pointer border border-border"
                />
                <input
                  type="text"
                  value={form.primaryColor}
                  onChange={(e) => handleChange("primaryColor", e.target.value)}
                  className="flex-1 px-2 py-1 text-xs rounded border border-border bg-background text-foreground focus:outline-none focus:border-primary/60 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-2">Cor de destaque</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.accentColor}
                  onChange={(e) => handleChange("accentColor", e.target.value)}
                  className="h-10 w-10 rounded cursor-pointer border border-border"
                />
                <input
                  type="text"
                  value={form.accentColor}
                  onChange={(e) => handleChange("accentColor", e.target.value)}
                  className="flex-1 px-2 py-1 text-xs rounded border border-border bg-background text-foreground focus:outline-none focus:border-primary/60 font-mono"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="mt-6 flex gap-2">
          <button onClick={onReset} className="flex-1 px-3 py-2 text-xs rounded-lg border border-border hover:border-primary/60">
            restaurar padrão
          </button>
          <button onClick={handleSave} className="flex-1 btn-primary px-3 py-2 text-xs">
            salvar alterações
          </button>
        </div>

        <button onClick={onClose} className="mt-3 text-xs text-muted-foreground hover:text-foreground">
          fechar
        </button>
      </div>
    </div>
  );
}

function Inbox({
  config,
  messages,
  selected,
  onOpen,
  onDelete,
  onClose,
  onCopy,
  copied,
  address,
  password,
  showPassword,
  setShowPassword,
  onShowQR,
}: {
  config: Config;
  messages: MessageSummary[];
  selected: MessageFull | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
  onCopy: (v: string, k: string) => void;
  copied: string | null;
  address: string;
  password: string;
  showPassword: boolean;
  setShowPassword: (v: boolean) => void;
  onShowQR: () => void;
}) {
  return (
    <section className="mx-auto max-w-6xl px-4 py-8">
      {/* Email e Senha em destaque no topo */}
      <div className="surface-card mb-6 p-6">
        <div className="text-[11px] uppercase tracking-[0.18em] text-primary mb-4">SEU ENDEREÇO</div>
        <div className="text-lg font-mono font-bold text-foreground mb-4 break-all">{address}</div>
        
        <div className="flex gap-2 mb-6 flex-wrap">
          <button
            onClick={() => onCopy(address, "inbox-addr")}
            className="px-3 py-2 rounded-lg border border-border bg-card/60 hover:border-primary/60 text-xs transition-colors flex items-center gap-2"
          >
            <Copy className="h-3 w-3" />
            {copied === "inbox-addr" ? "✓ Copiado" : "Copiar"}
          </button>
          <button
            onClick={onShowQR}
            className="px-3 py-2 rounded-lg border border-border bg-card/60 hover:border-primary/60 text-xs transition-colors flex items-center gap-2"
          >
            <QrCode className="h-3 w-3" />
            QR Code
          </button>
        </div>

        <div className="text-[11px] uppercase tracking-[0.18em] text-primary mb-2">SENHA DESTA CAIXA</div>
        <div className="flex gap-2 items-center mb-2">
          <div className="flex-1 font-mono text-sm text-foreground bg-background/60 px-3 py-2 rounded-lg border border-border/60 break-all">
            {showPassword ? password : "••••••••••••"}
          </div>
          <button
            onClick={() => setShowPassword(!showPassword)}
            className="px-3 py-2 rounded-lg border border-border bg-card/60 hover:border-primary/60 text-xs transition-colors flex items-center gap-2 whitespace-nowrap"
            title={showPassword ? "Ocultar senha" : "Mostrar senha"}
          >
            {showPassword ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
          </button>
        </div>
        <button
          onClick={() => onCopy(password, "inbox-pwd")}
          className="w-full px-3 py-2 rounded-lg border border-border bg-card/60 hover:border-primary/60 text-xs transition-colors flex items-center justify-center gap-2"
        >
          <Copy className="h-3 w-3" />
          {copied === "inbox-pwd" ? "✓ Copiado" : "Copiar senha"}
        </button>
        <p className="text-[11px] text-muted-foreground mt-3">Guarde endereço e senha para reabrir esta caixa depois em "Tenho um email".</p>
      </div>

      {/* Caixa de entrada */}
      <div className="grid gap-4 md:grid-cols-[360px_1fr]">
        <aside className="surface-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
            <div>
              <div className="font-bold">Caixa de entrada</div>
              <div className="text-xs text-muted-foreground">{messages.length} mensagem{messages.length === 1 ? "" : "s"}</div>
            </div>
            <span className="h-2 w-2 rounded-full bg-primary pulse-dot" title="Atualizando..." />
          </div>
          <div className="max-h-[70vh] overflow-y-auto">
            {messages.length === 0 ? (
              <EmptyState />
            ) : (
              messages.map((m) => (
                <button
                  key={m.id}
                  onClick={() => onOpen(m.id)}
                  className={`w-full border-b border-border/40 px-4 py-3 text-left transition-colors hover:bg-secondary/40 ${selected?.id === m.id ? "bg-secondary/60" : ""}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`truncate text-sm ${m.seen ? "text-muted-foreground" : "font-semibold text-foreground"}`}>{m.from.name || m.from.address}</span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">{formatTime(m.createdAt)}</span>
                  </div>
                  <div className="truncate text-xs text-muted-foreground">{m.subject}</div>
                </button>
              ))
            )}
          </div>
        </aside>

        {selected ? (
          <div className="surface-card overflow-hidden flex flex-col">
            <div className="border-b border-border/60 px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-lg">{selected.subject}</h3>
                <p className="text-sm text-muted-foreground mt-1">{selected.from.name || selected.from.address}</p>
              </div>
              <button
                onClick={() => onDelete(selected.id)}
                className="text-destructive hover:text-destructive/80 transition-colors"
                title="Deletar"
              >
                <Trash2 className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 text-sm">
              {selected.text && (
                <div className="whitespace-pre-wrap text-foreground mb-4">
                  {cleanText(selected.text)}
                </div>
              )}

              {selected.text && (() => {
                const otp = extractOtp(selected.text);
                return otp ? (
                  <div className="mt-6 p-4 bg-primary/10 border border-primary/30 rounded-lg">
                    <p className="text-xs text-muted-foreground mb-2">🔑 Código detectado:</p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 text-lg font-mono font-bold text-primary">{otp}</code>
                      <button
                        onClick={() => onCopy(otp, "otp")}
                        className="p-2 hover:bg-primary/20 rounded transition-colors"
                      >
                        <Copy className={`h-4 w-4 ${copied === "otp" ? "text-primary" : "text-muted-foreground"}`} />
                      </button>
                    </div>
                  </div>
                ) : null;
              })()}

              {selected.html && selected.html.length > 0 && (
                <div className="mt-6 p-4 bg-secondary/20 rounded-lg border border-border/60">
                  <p className="text-xs text-muted-foreground mb-3">📧 Versão HTML:</p>
                  <div
                    className="prose prose-invert max-w-none text-sm [&_a]:text-primary [&_a]:underline [&_img]:hidden"
                    dangerouslySetInnerHTML={{ __html: sanitizeHtml(selected.html[0]) }}
                  />
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="surface-card grid place-items-center py-20 text-center">
            <Mail className="h-12 w-12 text-muted-foreground/40 mb-4" />
            <p className="text-muted-foreground">Selecione uma mensagem para ler</p>
          </div>
        )}
      </div>
    </section>
  );
}

function EmptyState() {
  return (
    <div className="grid place-items-center py-12 text-center px-4">
      <Mail className="h-8 w-8 text-muted-foreground/40 mb-2" />
      <p className="text-xs text-muted-foreground">Aguardando emails...</p>
      <p className="text-xs text-muted-foreground mt-1">Sincroniza automaticamente a cada 7s.</p>
    </div>
  );
}

function extractOtp(text: string): string | null {
  return MailTM.extractOtp(text);
}

function cleanText(text: string): string {
  let cleaned = text;
  
  // Remove URLs codificadas
  cleaned = cleaned.replace(/\[https:\/\/[^\]]+\]/g, '');
  cleaned = cleaned.replace(/https?:\/\/[^\s]+/g, '');
  cleaned = cleaned.replace(/upn=[^\s&]+/g, '');
  cleaned = cleaned.replace(/\?[^\s]*upn=[^\s]+/g, '');
  
  // Remove linhas em branco excessivas
  cleaned = cleaned.replace(/\n\n\n+/g, '\n\n');
  cleaned = cleaned.replace(/^\s*\n+/, '');
  cleaned = cleaned.replace(/\n+\s*$/, '');
  
  cleaned = cleaned.trim();
  return cleaned;
}

function sanitizeHtml(html: string): string {
  let cleaned = html;
  cleaned = cleaned.replace(/<script[^>]*>.*?<\/script>/gi, '');
  cleaned = cleaned.replace(/on\w+\s*=\s*["'][^"']*["']/gi, '');
  cleaned = cleaned.replace(/\[https:\/\/[^\]]+\]/g, '');
  cleaned = cleaned.replace(/upn=[^&\s"']+/g, '');
  return cleaned;
}

function formatTime(date: string): string {
  const now = new Date();
  const then = new Date(date);
  const diff = now.getTime() - then.getTime();
  const mins = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (mins < 1) return "agora";
  if (mins < 60) return `${mins}m`;
  if (hours < 24) return `${hours}h`;
  if (days < 7) return `${days}d`;

  return then.toLocaleDateString("pt-BR");
}


function AdminLoginModal({
  onClose,
  onLogin,
}: {
  onClose: () => void;
  onLogin: (password: string) => void;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (password === 'admin123') {
      onLogin(password);
      setPassword('');
      setError('');
    } else {
      setError('Senha incorreta');
      setPassword('');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
      <div className="bg-card rounded-lg p-6 max-w-sm w-full mx-4">
        <h2 className="text-lg font-bold mb-4">Acesso de Administrador</h2>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-sm font-medium">Senha do Admin</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Digite a senha"
              className="w-full mt-2 px-3 py-2 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              autoFocus
            />
            {error && <p className="text-xs text-red-500 mt-1">{error}</p>}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 border border-border rounded-lg hover:bg-secondary/40 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="flex-1 px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:opacity-90 transition-opacity"
            >
              Entrar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
