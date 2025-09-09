"use client";
import React from 'react';
import useSWR from 'swr';
import { fetchServices, restartService, fetchConfig, saveConfig } from '../lib/api';
import styles from './styles.module.css';

function StatusBadge({ lastAction }) {
  let color = '#999';
  if (lastAction === 'started') color = '#2ecc71';
  else if (lastAction === 'exit') color = '#e74c3c';
  else if (lastAction === 'restart-request') color = '#f1c40f';
  return <span className={styles.badge} style={{ background: color }}>{lastAction}</span>;
}

export default function Page() {
  const { data, error, isLoading, mutate } = useSWR('services', fetchServices, { refreshInterval: 2500 });
  const [open,setOpen] = React.useState(false);
  const [cfgSvc,setCfgSvc] = React.useState('');
  const [cfgText,setCfgText] = React.useState('');
  const [saving,setSaving] = React.useState(false);
  const [cfgError,setCfgError] = React.useState('');

  async function openConfig(name){
    try {
      setCfgError('');
      setCfgSvc(name);
      const txt = await fetchConfig(name);
      setCfgText(txt);
      setOpen(true);
    } catch(e){ setCfgError(e.message); setOpen(true); }
  }
  async function doSave(){
    setSaving(true); setCfgError('');
    try { await saveConfig(cfgSvc, cfgText); mutate(); setOpen(false); }
    catch(e){ setCfgError(e.message); }
    finally { setSaving(false); }
  }
  const ascii = `░▒▓████████▓▒░▒▓█▓▒░     ░▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░░▒▓█▓▒░       ░▒▓███████▓▒░▒▓████████▓▒░▒▓███████▓▒░░▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░░▒▓██████▓▒░░▒▓████████▓▒░\n░▒▓█▓▒░      ░▒▓█▓▒░     ░▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░░▒▓█▓▒░      ░▒▓█▓▒░      ░▒▓█▓▒░      ░▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░        \n░▒▓█▓▒░      ░▒▓█▓▒░     ░▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░░▒▓█▓▒░      ░▒▓█▓▒░      ░▒▓█▓▒░      ░▒▓█▓▒░░▒▓█▓▒░░▒▓█▓▒▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░      ░▒▓█▓▒░        \n░▒▓██████▓▒░ ░▒▓█▓▒░     ░▒▓█▓▒░░▒▓█▓▒░░▒▓██████▓▒░        ░▒▓██████▓▒░░▒▓██████▓▒░ ░▒▓███████▓▒░ ░▒▓█▓▒▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░      ░▒▓██████▓▒░   \n░▒▓█▓▒░      ░▒▓█▓▒░     ░▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░░▒▓█▓▒░             ░▒▓█▓▒░▒▓█▓▒░      ░▒▓█▓▒░░▒▓█▓▒░ ░▒▓█▓▓█▓▒░ ░▒▓█▓▒░▒▓█▓▒░      ░▒▓█▓▒░        \n░▒▓█▓▒░      ░▒▓█▓▒░     ░▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░░▒▓█▓▒░             ░▒▓█▓▒░▒▓█▓▒░      ░▒▓█▓▒░░▒▓█▓▒░ ░▒▓█▓▓█▓▒░ ░▒▓█▓▒░▒▓█▓▒░░▒▓█▓▒░▒▓█▓▒░        \n░▒▓█▓▒░      ░▒▓████████▓▒░▒▓██████▓▒░░▒▓█▓▒░░▒▓█▓▒░      ░▒▓███████▓▒░░▒▓████████▓▒░▒▓█▓▒░░▒▓█▓▒░  ░▒▓██▓▒░  ░▒▓█▓▒░░▒▓██████▓▒░░▒▓████████▓▒░ `;
  return (
    <main className={styles.container}>
      <div className={styles.topBar}>
        <div className={styles.bannerWrapper}>
          <pre className={`${styles.bannerAscii} ${styles.fadeIn}`}>{ascii}</pre>
          <div className={styles.bannerSubtitle}>Runtime Orchestrator Dashboard</div>
        </div>
        <div className={styles.actions}>
          <button onClick={()=>mutate()}>Refresh</button>
        </div>
      </div>
      {error && <p className={styles.error}>Failed to load: {error.message}</p>}
      {isLoading && <p>Loading...</p>}
      <div className={styles.grid}>
        {data && data.map(s => <ServiceCard key={s.name} svc={s} onRestart={async()=>{ await restartService(s.name); mutate(); }} onConfigure={()=>openConfig(s.name)} />)}
      </div>
      {open && (
        <div className={styles.modalBackdrop} onMouseDown={()=>!saving && setOpen(false)}>
          <div className={styles.modal} onMouseDown={e=>e.stopPropagation()}>
            <div className={styles.modalHeader}>
              <h3>Edit Config: {cfgSvc}</h3>
              <button className={styles.modalClose} onClick={()=>setOpen(false)} disabled={saving}>×</button>
            </div>
            <textarea className={styles.configEditor} value={cfgText} onChange={e=>setCfgText(e.target.value)} spellCheck={false} />
            {cfgError && <div className={styles.modalError}>{cfgError}</div>}
            <div className={styles.modalActions}>
              <button onClick={()=>setOpen(false)} disabled={saving}>Cancel</button>
              <button onClick={doSave} disabled={saving} className={styles.primaryBtn}>{saving? 'Saving...':'Save & Reload'}</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

function ServiceCard({ svc, onRestart, onConfigure }) {
  const uptimeSec = (svc.uptime/1000).toFixed(1);
  const last = svc.lastActionTime ? new Date(svc.lastActionTime).toLocaleTimeString() : '—';
  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <h2>{svc.name}</h2>
        <StatusBadge lastAction={svc.lastAction} />
      </div>
      <div className={styles.meta}>
  <div><strong>PID:</strong> {svc.pid === null ? '—' : svc.pid}</div>
        <div><strong>Uptime:</strong> {uptimeSec}s</div>
        <div><strong>Restarts:</strong> {svc.restarts}</div>
        <div><strong>Depends:</strong> {svc.dependsOn && svc.dependsOn.length ? svc.dependsOn.join(', ') : '—'}</div>
        <div><strong>Restart Policy:</strong> {svc.restart? 'on':'off'}</div>
        <div><strong>Last Action At:</strong> {last}</div>
  {svc.virtual && <div><strong>Type:</strong> virtual (command pack)</div>}
      </div>
      <div className={styles.buttons}>
  {!svc.virtual && <button onClick={onRestart}>Restart</button>}
  {svc.hasConfig && !svc.virtual && <button className={styles.configureBtn} onClick={onConfigure}>Configure</button>}
  {svc.virtual && <button disabled style={{opacity:.6,cursor:'default'}}>No actions</button>}
      </div>
    </div>
  );
}
