import { useCallback, useEffect, useState } from "react";
import { Plus, Users, Download, Upload, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TeacherLayout } from "@/components/TeacherLayout";
import { RosterEditor } from "@/components/RosterEditor";
import { api, formatErr } from "@/lib/api";
import { useAuth } from "@/context/AuthContext";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const ImportClasses = ({ onDone }) => {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const template = async () => {
    try {
      const { data } = await api.get("/admin/classes/template", { responseType: "blob" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(data); a.download = "gabarit-listes-de-classe.xlsx"; a.click();
    } catch (err) { toast.error(formatErr(err)); }
  };
  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setBusy(true);
    try {
      const fd = new FormData(); fd.append("file", f);
      const { data } = await api.post("/admin/classes/import", fd, { headers: { "Content-Type": "multipart/form-data" } });
      setResult(data);
      toast.success(`${data.created} liste(s) créée(s), ${data.updated} mise(s) à jour, ${data.students} élève(s)`);
      onDone?.();
    } catch (err) { toast.error(formatErr(err)); } finally { setBusy(false); }
  };
  return (
    <div className="w-full" data-testid="import-classes">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={template} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-blue-300 bg-white px-3 text-sm font-medium text-blue-900 hover:bg-blue-100" data-testid="classes-template-link"><Download className="h-4 w-4" />Gabarit Excel</button>
        <label className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md bg-blue-900 px-3 text-sm font-medium text-white hover:bg-blue-800 ${busy ? "opacity-60" : ""}`} data-testid="classes-import-label">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}Importer Excel / CSV
          <input type="file" accept=".xlsx,.xlsm,.csv,.txt" className="hidden" onChange={pick} disabled={busy} data-testid="classes-import-input" />
        </label>
        <span className="text-xs text-blue-800">Colonnes : Courriel enseignant · Classe · Élève · Matricule. Une liste du même nom chez le même enseignant est remplacée.</span>
      </div>
      {result && (
        <div className="mt-3 rounded-md border border-blue-200 bg-white p-3 text-xs text-slate-700" data-testid="classes-import-result">
          <p className="font-medium text-slate-900">{result.created} créée(s) · {result.updated} mise(s) à jour · {result.students} élève(s)</p>
          <ul className="mt-1 max-h-40 overflow-y-auto">{result.classes.map((c, i) => <li key={i}>{c.teacher} — <strong>{c.class}</strong> : {c.students} élève(s) ({c.action})</li>)}</ul>
          {result.errors.length > 0 && <div className="mt-2 rounded bg-rose-50 p-2 text-rose-800"><p className="font-medium">{result.errors.length} ligne(s) ignorée(s) :</p><ul className="max-h-32 overflow-y-auto">{result.errors.map((e, i) => <li key={i}>{e}</li>)}</ul></div>}
        </div>
      )}
    </div>
  );
};

export default function Classes() {
  const [classes, setClasses] = useState([]);
  const [sel, setSel] = useState(null);
  const [newName, setNewName] = useState("");
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [teachers, setTeachers] = useState([]);
  const [owner, setOwner] = useState("me");
  const params = owner !== "me" ? { teacher_id: owner } : {};

  const load = useCallback(() => api.get("/classes", { params }).then((r) => setClasses(r.data)).catch((e) => toast.error(formatErr(e))), [owner]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSel(null); load(); }, [load]);
  useEffect(() => { if (isAdmin) api.get("/teachers").then((r) => setTeachers(r.data.filter((t) => t.id !== user.id))).catch(() => {}); }, [isAdmin, user]);

  const create = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const { data } = await api.post("/classes", { name: newName.trim(), students: [] }, { params });
    setNewName("");
    await load();
    setSel(data.id);
  };
  const save = async (body) => {
    try { await api.put(`/classes/${sel}`, body); toast.success("Classe enregistrée"); load(); } catch (e) { toast.error(formatErr(e)); }
  };
  const del = async () => {
    await api.delete(`/classes/${sel}`);
    setSel(null);
    load();
  };
  const current = classes.find((c) => c.id === sel);

  return (
    <TeacherLayout>
      <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">Listes de classe</p>
      <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">Mes classes</h1>
      <p className="mt-2 max-w-2xl text-sm text-slate-500">Vos listes servent à la prise de <strong>présences</strong> (une ou plusieurs listes par examen) et, si vous associez une classe à un examen, à restreindre l'accès aux élèves inscrits.</p>
      {isAdmin && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3" data-testid="admin-class-owner">
          <span className="text-sm font-medium text-blue-900">Administration — gérer les classes de :</span>
          <Select value={owner} onValueChange={setOwner}>
            <SelectTrigger className="h-9 w-72 bg-white" data-testid="admin-class-owner-select"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="me">Moi ({user.name})</SelectItem>
              {teachers.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {owner !== "me" && <span className="text-xs text-blue-800">Les listes créées ici apparaîtront dans le compte de cet·te enseignant·e.</span>}
          <ImportClasses onDone={load} />
        </div>
      )}
      <div className="mt-8 grid gap-6 lg:grid-cols-12">
        <aside className="space-y-2 lg:col-span-4">
          <form onSubmit={create} className="flex gap-2">
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nouvelle classe (ex. Groupe 402)" data-testid="new-class-name-input" />
            <Button type="submit" className="bg-blue-900 hover:bg-blue-800" data-testid="create-class-btn"><Plus className="h-4 w-4" /></Button>
          </form>
          {classes.map((c, i) => (
            <button key={c.id} onClick={() => setSel(c.id)} data-testid={`class-item-${i}`}
              className={`flex w-full items-center justify-between rounded-lg border p-3 text-left transition-colors ${sel === c.id ? "border-blue-900 bg-blue-50" : "border-slate-200 bg-white hover:border-blue-300"}`}>
              <span className="font-medium text-slate-900">{c.name}</span>
              <span className="flex items-center gap-1 text-xs text-slate-500"><Users className="h-3.5 w-3.5" />{c.students.length}</span>
            </button>
          ))}
          {!classes.length && <p className="p-4 text-sm text-slate-500">Aucune classe pour l'instant.</p>}
        </aside>
        <section className="lg:col-span-8">
          {current ? <RosterEditor key={current.id} cls={current} onSave={save} onDelete={del} /> : (
            <div className="grid h-64 place-items-center rounded-xl border border-slate-200 bg-white text-sm text-slate-500">Sélectionnez ou créez une classe.</div>
          )}
        </section>
      </div>
    </TeacherLayout>
  );
}
