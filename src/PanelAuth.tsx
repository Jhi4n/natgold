import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ArrowRight, CircleAlert, Eye, EyeOff, LoaderCircle } from 'lucide-react';

type Submit = (event: FormEvent<HTMLFormElement>) => void;
type FormStatus = { busy: boolean; message: string; notice?: string };

function PasswordField({ name, label, current = false }: { name: string; label: string; current?: boolean }) {
  const [visible, setVisible] = useState(false);
  return <>
    <label htmlFor={`admin-${name}`}>{label}</label>
    <div className="admin-password">
      <input id={`admin-${name}`} name={name} type={visible ? 'text' : 'password'} required
        autoComplete={current ? 'current-password' : 'new-password'} minLength={current ? undefined : 12}/>
      <button className="admin-password-toggle" type="button" aria-pressed={visible} aria-label={`Mostrar ${label.toLowerCase()}`}
        onClick={() => setVisible(show => !show)}>{visible ? <EyeOff size={19} aria-hidden="true"/> : <Eye size={19} aria-hidden="true"/>}</button>
    </div>
  </>;
}

export function AuthFeedback({ message, notice }: { message: string; notice?: string }) {
  return <>
    {message && <p className="admin-feedback" role="alert"><CircleAlert size={17} aria-hidden="true"/>{message}</p>}
    {notice && <p className="admin-auth-status" role="status">{notice}</p>}
  </>;
}

function AuthForm({ title, intro, onSubmit, busy, message, notice, action, children }: FormStatus & {
  title: string; intro: string; onSubmit: Submit; action: string; children: ReactNode;
}) {
  return <>
    <h1 id="admin-auth-title">{title}</h1>
    <p className="admin-login-intro">{intro}</p>
    <form className="admin-login-form" onSubmit={onSubmit} aria-labelledby="admin-auth-title" aria-busy={busy}>
      {children}
      <AuthFeedback message={message} notice={notice}/>
      <button className="admin-primary" type="submit" disabled={busy}>{action}
        {busy ? <LoaderCircle className="admin-spinner" size={18} aria-hidden="true"/> : <ArrowRight size={18} aria-hidden="true"/>}
      </button>
    </form>
  </>;
}

function EmailField({ email }: { email: string }) {
  return <>
    <label htmlFor="admin-email">Correo</label>
    <input id="admin-email" name="email" type="email" autoComplete="username" defaultValue={email} required/>
  </>;
}

export function SignIn({ onSubmit, onRecover, email, ...status }: FormStatus & {
  onSubmit: Submit; onRecover: (email: string) => void; email: string;
}) {
  return <AuthForm {...status} title="Panel NATGOLD" intro="Inicia sesión con tu cuenta de equipo." onSubmit={onSubmit}
    action={status.busy ? 'Iniciando sesión…' : 'Iniciar sesión'}>
    <EmailField email={email}/>
    <PasswordField name="password" label="Contraseña" current/>
    <button className="admin-auth-link" type="button" disabled={status.busy} onClick={event => {
      const form = event.currentTarget.form;
      onRecover(form ? String(new FormData(form).get('email') ?? '').trim() : email);
    }}>¿Olvidaste tu contraseña?</button>
  </AuthForm>;
}

export function RecoverPassword({ onSubmit, onReturn, email, ...status }: FormStatus & {
  onSubmit: Submit; onReturn: () => void; email: string;
}) {
  return <>
    <AuthForm {...status} title="Recuperar contraseña" intro="Ingresa el correo de tu cuenta para solicitar un enlace." onSubmit={onSubmit}
      action={status.busy ? 'Enviando…' : 'Enviar enlace'}><EmailField email={email}/></AuthForm>
    <button className="admin-auth-link" type="button" disabled={status.busy} onClick={onReturn}>Volver al inicio de sesión</button>
  </>;
}

export function ChangePassword({ onSubmit, onLogout, temporary, ...status }: FormStatus & {
  onSubmit: Submit; onLogout: () => void; temporary: boolean;
}) {
  return <>
    <AuthForm {...status} title="Crea tu nueva contraseña" intro={temporary
      ? 'Cambia la contraseña temporal para acceder al panel. Usa al menos 12 caracteres.'
      : 'Elige una nueva contraseña de al menos 12 caracteres para tu cuenta.'}
      onSubmit={onSubmit} action={status.busy ? 'Guardando…' : 'Guardar contraseña'}>
      <PasswordField name="new-password" label="Nueva contraseña"/>
      <PasswordField name="confirm-password" label="Confirmar contraseña"/>
    </AuthForm>
    <button className="admin-auth-link" type="button" disabled={status.busy} onClick={onLogout}>Cerrar sesión</button>
  </>;
}
