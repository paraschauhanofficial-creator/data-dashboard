"use client";

import { useState } from "react";
import { ChevronDown, ChevronRight, Pencil, Trash2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import Modal from "@/components/ui/Modal";
import Name from "@/components/ui/Name";
import Button from "@/components/ui/Button";
import { inputClass } from "@/components/ui/Controls";

type Props = {
  project: any;
};

export default function DataProjectRow({
  project,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [receivedDate, setReceivedDate] = useState("");
  const [dataType, setDataType] = useState("VLX");
  const [scanCount, setScanCount] = useState("");
  const [showAlignmentModal, setShowAlignmentModal] = useState(false);

  const [selectedEntryId, setSelectedEntryId] = useState("");
  const [revitVersion, setRevitVersion] = useState("");
  const [alignmentRemarks, setAlignmentRemarks] = useState("");
  const [showQcModal, setShowQcModal] = useState(false);

  const [selectedQcEntryId, setSelectedQcEntryId] = useState("");
  const [qcIssue, setQcIssue] = useState("None");
  const [qcRemarks, setQcRemarks] = useState("");

  const [showEditModal, setShowEditModal] = useState(false);
  const [editingEntryId, setEditingEntryId] = useState("");

  async function handleSaveEntry() {
  try {
    if (!receivedDate || !scanCount) {
      alert("Please complete all fields.");
      return;
    }


    const payload = {
      project_id: project.id,
      received_date: receivedDate,
      data_type: dataType,
      scan_count: Number(scanCount),
    };


    const { error } = await supabase
      .from("data_entries")
      .insert([payload]);


    if (error) {
      alert(error.message);
      return;
    }

    await updateProjectStatus();



    alert("Entry saved successfully!");

    setReceivedDate("");
    setDataType("VLX");
    setScanCount("");

    setShowModal(false);



    window.location.reload();
  } catch (err) {
    console.error("SAVE ERROR:", err);
    alert("Unexpected error. Check browser console.");
  }
}
    


async function handleSaveAlignment() {
  if (!selectedEntryId) {
    alert("Select a Point Cloud entry.");
    return;
  }

  const { error } = await supabase
    .from("data_entries")
    
    .update({
  revit_version: revitVersion,
  alignment_remarks: alignmentRemarks,
  alignment_done: true,
  alignment_date: new Date().toISOString().split("T")[0],
})


    .eq("id", selectedEntryId);


  if (error) {
    alert(error.message);
    return;
  }





await updateProjectStatus();





  setSelectedEntryId("");
  setRevitVersion("2025");
  setAlignmentRemarks("");

  setShowAlignmentModal(false);

  window.location.reload();
}


async function updateProjectStatus() {
  const { data: entries, error } = await supabase
    .from("data_entries")
    .select("*")
    .eq("project_id", project.id)
    .order("received_date", { ascending: false })
    .limit(1);

  if (error || !entries?.length) return;

  const latest = entries[0];

  let status = "Pending Alignment";

  if (latest.alignment_done) {
    status = "Pending QC";
  }

  if (
    latest.qc_done &&
    latest.qc_issues &&
    latest.qc_issues !== "None"
  ) {
    status = latest.qc_issues;
  }

  if (
    latest.qc_done &&
    latest.qc_issues === "None"
  ) {
    status = "Ready for Handover";
  }

  await supabase
    .from("projects")
    .update({
      data_status: status,
    })
    .eq("id", project.id);
}



async function handleSaveQc() {
  if (!selectedQcEntryId) {
    alert("Please select a Point Cloud entry.");
    return;
  }

  const { error } = await supabase
    .from("data_entries")
    
    
    .update({
  qc_issues: qcIssue,
  qc_remarks: qcRemarks,
  qc_done: true,
  qc_date: new Date().toISOString().split("T")[0],
})


    .eq("id", selectedQcEntryId);

   

  if (error) {
    alert(error.message);
    return;
  }



  await updateProjectStatus();



  setSelectedQcEntryId("");
  setQcIssue("None");
  setQcRemarks("");

  setShowQcModal(false);

  window.location.reload();
}


function handleEdit(entry: any) {
  setEditingEntryId(entry.id);

  setReceivedDate(entry.received_date || "");
  setDataType(entry.data_type || "VLX");
  setScanCount(String(entry.scan_count || ""));

  setRevitVersion(entry.revit_version || "2025");
  setAlignmentRemarks(entry.alignment_remarks || "");

  setQcIssue(entry.qc_issues || "None");
  setQcRemarks(entry.qc_remarks || "");

  setShowEditModal(true);
}



async function handleUpdateEntry() {
  const { error } = await supabase
    .from("data_entries")
    .update({
  received_date: receivedDate,
  data_type: dataType,
  scan_count: Number(scanCount),

  revit_version: revitVersion || null,
  alignment_remarks: alignmentRemarks,

  alignment_done: !!revitVersion,
  alignment_date: revitVersion
    ? new Date().toISOString().split("T")[0]
    : null,

  qc_issues: qcIssue || null,
  qc_remarks: qcRemarks,

  qc_done: !!qcIssue,
  qc_date: qcIssue
    ? new Date().toISOString().split("T")[0]
    : null,
})
    .eq("id", editingEntryId);

  if (error) {
    alert(error.message);
    return;
  }



  await updateProjectStatus();



  alert("Entry updated successfully!");

  setEditingEntryId("");

  setReceivedDate("");
  setDataType("VLX");
  setScanCount("");

  setRevitVersion("2025");
  setAlignmentRemarks("");

  setQcIssue("None");
  setQcRemarks("");

  setShowEditModal(false);

  window.location.reload();

  }





  async function handleDeleteEntry(id: string) {
  const confirmed = window.confirm(
    "Delete this entry?"
  );

  if (!confirmed) return;

  const { error } = await supabase
    .from("data_entries")
    .delete()
    .eq("id", id);

  if (error) {
    alert(error.message);
    return;
  }

  alert("Entry deleted successfully!");

  window.location.reload();
}






  const latestRevit =
    project.data_entries
      ?.filter((entry: any) => entry.revit_version)
      ?.sort((a: any, b: any) => Number(b.revit_version) - Number(a.revit_version))[0]?.revit_version || "—";
  const entries = [...(project.data_entries || [])].sort(
    (a: any, b: any) => new Date(b.received_date).getTime() - new Date(a.received_date).getTime()
  );
  const entryLabel = (entry: any) => `${entry.received_date} · ${entry.data_type} · ${entry.scan_count} scans`;
  const pending = <span className="text-[var(--faint)]">Pending</span>;
  const dash = <span className="text-[var(--faint)]">—</span>;

  const field = (label: string, hint: string | null, control: React.ReactNode) => (
    <label className="block">
      <span className="block text-sm font-medium">{label}</span>
      {hint && <span className="mt-0.5 block text-xs text-[var(--faint)]">{hint}</span>}
      <span className="mt-1.5 block">{control}</span>
    </label>
  );
  const typeSelect = (
    <select value={dataType} onChange={(e) => setDataType(e.target.value)} className={inputClass}>
      {["VLX", "MLX", "Revo", "RTC", "Aerial", "XGridz"].map((t) => (
        <option key={t}>{t}</option>
      ))}
    </select>
  );
  const revitSelect = (
    <select value={revitVersion} onChange={(e) => setRevitVersion(e.target.value)} className={inputClass}>
      <option value="">Not aligned yet</option>
      {Array.from({ length: 11 }, (_, i) => String(2020 + i)).map((y) => (
        <option key={y}>{y}</option>
      ))}
    </select>
  );
  const qcSelect = (
    <select value={qcIssue} onChange={(e) => setQcIssue(e.target.value)} className={inputClass}>
      <option value="">Not QC&apos;d yet</option>
      <option>None</option>
      <option>Missing Scan</option>
      <option>Missing Area</option>
      <option>Data Slips</option>
    </select>
  );
  const entrySelect = (value: string, onChange: (v: string) => void) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
      <option value="">Select an entry</option>
      {project.data_entries?.map((entry: any) => (
        <option key={entry.id} value={entry.id}>
          {entryLabel(entry)}
        </option>
      ))}
    </select>
  );
  const textArea = (value: string, onChange: (v: string) => void, placeholder?: string) => (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={`${inputClass} h-24 resize-none py-2`}
    />
  );
  const actionBtn = "h-8 shrink-0 rounded-md border border-[var(--border)] px-2.5 text-xs font-medium text-[var(--accent)] hover:border-[var(--accent)]/50 hover:bg-[var(--accent-soft)]";

  return (
    <div className="border-b border-[var(--border)]">
      <div className="grid grid-cols-1 gap-3 px-4 py-3 md:grid-cols-[110px_minmax(0,1fr)_auto] md:items-center md:gap-4">
        <div className="flex items-start justify-between gap-3 md:block">
          <span className="num text-sm font-semibold">#{project.project_no}</span>
          <button
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            className="flex items-center gap-1 text-xs text-[var(--muted)] md:hidden"
          >
            {project.data_entries?.length || 0} entries
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        </div>
        <div className="min-w-0">
          <Name text={project.project_name} className="font-medium" />
          <Name text={project.client} className="mt-0.5 text-xs text-[var(--muted)]" />
        </div>
        <div className="flex flex-wrap items-center gap-2 md:flex-nowrap md:justify-end">
          <div className="grid w-full grid-cols-3 gap-2 md:flex md:w-auto">
            <button onClick={() => setShowModal(true)} className={actionBtn}>+ Point cloud</button>
            <button onClick={() => setShowAlignmentModal(true)} className={actionBtn}>+ Alignment</button>
            <button onClick={() => setShowQcModal(true)} className={actionBtn}>+ QC issues</button>
          </div>
          <span className="hidden h-5 w-px bg-[var(--border)] md:block" />
          <span className="text-xs text-[var(--muted)] md:w-[78px]">
            Revit <span className="num text-[var(--text)]">{latestRevit}</span>
          </span>
          <button
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            className="hidden h-8 w-[92px] items-center justify-end gap-1 rounded-md px-2 text-xs text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--text)] md:flex"
          >
            <span className="num">{project.data_entries?.length || 0}</span> entries
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="border-t border-[var(--border)] bg-[var(--bg)] px-4 py-3">
          {entries.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">No data entries yet.</p>
          ) : (
            <>
              <table className="hidden w-full table-fixed text-sm md:table">
                <thead>
                  <tr className="text-left text-[11.5px] text-[var(--faint)]">
                    <th className="pb-2 font-medium">Received</th>
                    <th className="pb-2 font-medium">Type</th>
                    <th className="pb-2 text-right font-medium">Scans</th>
                    <th className="pb-2 pl-6 font-medium">Revit</th>
                    <th className="pb-2 font-medium">Aligned</th>
                    <th className="pb-2 font-medium">QC issue</th>
                    <th className="pb-2 font-medium">QC date</th>
                    <th className="w-24 pb-2 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry: any) => (
                    <tr key={entry.id} className="border-t border-[var(--border)]">
                      <td className="num py-2.5">{entry.received_date}</td>
                      <td className="py-2.5">{entry.data_type}</td>
                      <td className="num py-2.5 text-right">{entry.scan_count}</td>
                      <td className="num py-2.5 pl-6">{entry.revit_version || pending}</td>
                      <td className="num py-2.5">{entry.alignment_date || dash}</td>
                      <td className="py-2.5">{entry.qc_issues || pending}</td>
                      <td className="num py-2.5">{entry.qc_date || dash}</td>
                      <td className="py-2.5">
                        <div className="flex justify-end gap-1">
                          <button onClick={() => handleEdit(entry)} title="Edit entry" aria-label="Edit entry" className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--accent)]">
                            <Pencil size={15} />
                          </button>
                          <button onClick={() => handleDeleteEntry(entry.id)} title="Delete entry" aria-label="Delete entry" className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--surface-2)] hover:text-[var(--red)]">
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="space-y-2 md:hidden">
                {entries.map((entry: any) => (
                  <div key={entry.id} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="num font-medium">{entry.received_date}</span>
                      <div className="flex gap-1">
                        <button onClick={() => handleEdit(entry)} aria-label="Edit entry" className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--accent)]">
                          <Pencil size={15} />
                        </button>
                        <button onClick={() => handleDeleteEntry(entry.id)} aria-label="Delete entry" className="flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--red)]">
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                    <dl className="mt-1 grid grid-cols-3 gap-x-3 gap-y-1.5 text-xs">
                      <div><dt className="text-[var(--faint)]">Type</dt><dd>{entry.data_type}</dd></div>
                      <div><dt className="text-[var(--faint)]">Scans</dt><dd className="num">{entry.scan_count}</dd></div>
                      <div><dt className="text-[var(--faint)]">Revit</dt><dd className="num">{entry.revit_version || pending}</dd></div>
                      <div><dt className="text-[var(--faint)]">Aligned</dt><dd className="num">{entry.alignment_date || dash}</dd></div>
                      <div><dt className="text-[var(--faint)]">QC issue</dt><dd>{entry.qc_issues || pending}</dd></div>
                      <div><dt className="text-[var(--faint)]">QC date</dt><dd className="num">{entry.qc_date || dash}</dd></div>
                    </dl>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title="Add point cloud"
        subtitle={`#${project.project_no} · ${project.project_name || ""}`}
        footer={
          <>
            <Button onClick={() => setShowModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSaveEntry}>Save</Button>
          </>
        }
      >
        <div className="space-y-4">
          {field("Date received", "When this scan package was received from IVION.", <input type="date" value={receivedDate} onChange={(e) => setReceivedDate(e.target.value)} className={inputClass} />)}
          {field("Data type", "The incoming scan source.", typeSelect)}
          {field("Scan count", "Total number of scans in this delivery.", <input type="number" value={scanCount} onChange={(e) => setScanCount(e.target.value)} placeholder="Enter scan count" className={inputClass} />)}
        </div>
      </Modal>

      <Modal
        open={showAlignmentModal}
        onClose={() => setShowAlignmentModal(false)}
        title="Add alignment"
        subtitle={`#${project.project_no} · ${project.project_name || ""}`}
        footer={
          <>
            <Button onClick={() => setShowAlignmentModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSaveAlignment}>Save</Button>
          </>
        }
      >
        <div className="space-y-4">
          {field("Point cloud entry", null, entrySelect(selectedEntryId, setSelectedEntryId))}
          {field("Revit version", null, revitSelect)}
          {field("Alignment remarks", null, textArea(alignmentRemarks, setAlignmentRemarks, "Optional alignment notes"))}
        </div>
      </Modal>

      <Modal
        open={showQcModal}
        onClose={() => setShowQcModal(false)}
        title="Add QC issues"
        subtitle={`#${project.project_no} · ${project.project_name || ""}`}
        footer={
          <>
            <Button onClick={() => setShowQcModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleSaveQc}>Save</Button>
          </>
        }
      >
        <div className="space-y-4">
          {field("Point cloud entry", null, entrySelect(selectedQcEntryId, setSelectedQcEntryId))}
          {field("QC issue", null, qcSelect)}
          {field("QC remarks", null, textArea(qcRemarks, setQcRemarks, "Optional QC notes"))}
        </div>
      </Modal>

      <Modal
        open={showEditModal}
        onClose={() => setShowEditModal(false)}
        title="Edit entry"
        subtitle={`#${project.project_no} · ${project.project_name || ""}`}
        size="lg"
        footer={
          <>
            <Button onClick={() => setShowEditModal(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleUpdateEntry}>Save changes</Button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {field("Date received", null, <input type="date" value={receivedDate} onChange={(e) => setReceivedDate(e.target.value)} className={inputClass} />)}
          {field("Data type", null, typeSelect)}
          {field("Scan count", null, <input type="number" value={scanCount} onChange={(e) => setScanCount(e.target.value)} className={inputClass} />)}
          {field("Revit version", null, revitSelect)}
          <div className="sm:col-span-2">{field("Alignment remarks", null, textArea(alignmentRemarks, setAlignmentRemarks))}</div>
          {field("QC issue", null, qcSelect)}
          <div className="sm:col-span-2">{field("QC remarks", null, textArea(qcRemarks, setQcRemarks))}</div>
        </div>
      </Modal>
    </div>
  );
}
