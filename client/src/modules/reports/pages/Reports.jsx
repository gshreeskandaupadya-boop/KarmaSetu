import { useEffect, useState } from 'react';
import api from '../../../api/axios';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../components/Toast';

export default function Reports() {
  const [type, setType] = useState('tasks');
  const [format, setFormat] = useState('csv');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [scheme, setScheme] = useState('');
  const [district, setDistrict] = useState('');
  const [block, setBlock] = useState('');
  const [gramPanchayat, setGramPanchayat] = useState('');
  const [schemes, setSchemes] = useState([]);
  const [busy, setBusy] = useState(false);
  const { user } = useAuth();
  const { success, error: toastError } = useToast();
  useEffect(() => { api.get('/schemes').then(({ data }) => setSchemes(data.data || [])).catch(() => {}); }, []);
  const download = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const response = await api.get(`/reports/${type}.${format}`, { params: { from: from || undefined, to: to || undefined, scheme: scheme || undefined, district: district || undefined, block: block || undefined, gramPanchayat: gramPanchayat || undefined }, responseType: 'blob', timeout: 60000 });
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = `karmasetu-${type}.${format}`; document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
      success('Report downloaded');
    } catch (err) { toastError(err.message || 'Report export failed'); }
    finally { setBusy(false); }
  };
  return <div className="mx-auto max-w-4xl px-4 py-6 sm:px-6"><header className="mb-6"><p className="text-xs font-bold uppercase tracking-widest text-brand-700">Reporting</p><h1 className="mt-1 text-2xl font-bold">Reports & exports</h1><p className="mt-1 text-sm text-slate-600">Each export is generated from current database records and constrained to your server-enforced scheme and jurisdiction scope. Audit export is administrator-only.</p></header><form className="card space-y-4 p-5" onSubmit={download}><label className="block text-sm font-semibold">Report type<select className="input mt-1" value={type} onChange={(e) => setType(e.target.value)}><option value="tasks">Tasks</option><option value="issues">Issues / grievances</option><option value="sla">SLA performance</option><option value="escalations">Escalation history</option><option value="grievances">Grievances</option><option value="closures">Closed issues</option>{user?.role === 'Admin' && <option value="audit">Audit trail (Admin only)</option>}</select></label><label className="block text-sm font-semibold">Scheme<select className="input mt-1" value={scheme} onChange={(e) => setScheme(e.target.value)}><option value="">All authorized schemes</option>{schemes.map((item) => <option key={item._id} value={item._id}>{item.code} · {item.name}</option>)}</select></label><div className="grid gap-3 sm:grid-cols-3"><label className="text-sm font-semibold">District<input className="input mt-1" value={district} onChange={(e) => setDistrict(e.target.value)} /></label><label className="text-sm font-semibold">Block<input className="input mt-1" value={block} onChange={(e) => setBlock(e.target.value)} /></label><label className="text-sm font-semibold">Gram Panchayat<input className="input mt-1" value={gramPanchayat} onChange={(e) => setGramPanchayat(e.target.value)} /></label></div><fieldset><legend className="mb-2 text-sm font-semibold">Output format</legend><div className="flex gap-4">{['csv', 'pdf'].map((item) => <label className="flex items-center gap-2 text-sm" key={item}><input type="radio" checked={format === item} onChange={() => setFormat(item)} />{item.toUpperCase()}</label>)}</div></fieldset><div className="grid gap-3 sm:grid-cols-2"><label className="text-sm font-semibold">From date<input className="input mt-1" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label className="text-sm font-semibold">To date<input className="input mt-1" type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></div><button className="btn-primary" disabled={busy}>{busy ? 'Generating…' : `Download ${type.toUpperCase()} ${format.toUpperCase()}`}</button></form><p className="mt-3 text-xs text-slate-500">Date filters use record creation time, except audit reports which use event timestamp. Exports are capped by server-side row limits.</p></div>;
}
