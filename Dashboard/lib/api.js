const json = r => { if (!r.ok) throw new Error('HTTP '+r.status); return r.json(); };
export function fetchServices(){ return fetch('/api/services', { cache:'no-store' }).then(json); }
export function restartService(name){ return fetch('/api/restart/'+encodeURIComponent(name), { method:'POST' }).then(json); }
export async function fetchConfig(name){
	const r = await fetch('/api/config/'+encodeURIComponent(name), { cache:'no-store' });
	if(!r.ok) throw new Error('Load config failed '+r.status);
	return r.text();
}
export async function saveConfig(name, text){
	const r = await fetch('/api/config/'+encodeURIComponent(name), { method:'PUT', body:text });
	if(!r.ok) throw new Error('Save config failed '+r.status);
	return r.json();
}
