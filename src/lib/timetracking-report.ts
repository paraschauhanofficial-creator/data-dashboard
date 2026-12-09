// Builds the Time Tracking Excel report in the browser (no data leaves the
// page). Loaded only when someone clicks "Generate report".
import ExcelJS from "exceljs";

import { SHEETS, incomplete, type Row } from "@/lib/timetracking-incomplete";

const RED = "FFF8D7DA";
const RED_TEXT = "FF9B1C1C";
const GREEN_TEXT = "FF1E6B3A";
const HEAD = "FF1F2937";

export async function buildTimeTrackingReport({
  rows,
  filters,
  sort,
  teamStateLabel: _teamStateLabel,
}: {
  rows: Row[];
  filters: [string, string][];
  sort: string;
  teamStateLabel: Record<string, string>;
}): Promise<Blob> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "BIMstream Data Dashboard";
  wb.created = new Date();

  const ws = wb.addWorksheet("Time Tracking", {
    views: [{ state: "frozen", xSplit: 3, ySplit: 1 }],
  });

  ws.columns = [
    { header: "Proj #", key: "no", width: 10 },
    { header: "Client", key: "client", width: 28 },
    { header: "Project", key: "name", width: 40 },
    { header: "Arch manager", key: "arch", width: 24 },
    { header: "MEP manager", key: "mep", width: 24 },
    { header: "QC", key: "qc", width: 22 },
    { header: "Incomplete in tracker", key: "incomplete", width: 46 },
    { header: "Tracker file", key: "file", width: 30 },
    { header: "Area SF", key: "area", width: 11 },
    ...SHEETS.map(([k, label]) => ({ header: `${label} (h)`, key: `s_${k}`, width: 12 })),
  ];

  for (const r of rows) {
    const values: Record<string, unknown> = {
      no: r.no,
      client: r.client || "",
      name: r.name || "",
      arch: r.team.arch || (r.teamKnown ? "Not assigned" : ""),
      mep: r.team.mep || (r.teamKnown ? "Not assigned" : ""),
      qc: r.team.qc || (r.teamKnown ? "Not assigned" : ""),
      incomplete: incomplete(r),
      file: r.tracker?.file || "",
      area: r.tracker?.areaSf ?? null,
    };
    for (const s of r.sheets) {
      values[`s_${s.key}`] = !r.tracker
        ? ""
        : s.hours > 0
          ? s.hours
          : s.state === "miss"
            ? "Missing"
            : s.state === "absent"
              ? "No sheet"
            : r.teamKnown
              ? "Not needed"
              : "";
    }
    const row = ws.addRow(values);
    if (r.tracker?.path) {
      row.getCell("file").value = { text: r.tracker.file || "Open", hyperlink: r.tracker.path + "?web=1" };
      row.getCell("file").font = { color: { argb: "FF1D4ED8" }, underline: true };
    }
    // Highlight what is missing.
    for (const [k] of SHEETS) {
      const c = row.getCell(`s_${k}`);
      if (c.value === "Missing") {
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: RED } };
        c.font = { color: { argb: RED_TEXT } };
      } else if (c.value === "Not needed") {
        c.font = { color: { argb: "FF9CA3AF" } };
      }
    }
    const inc = row.getCell("incomplete");
    if (inc.value === "Complete") inc.font = { color: { argb: GREEN_TEXT } };
    else if (r.evaluated && r.issues.length) inc.font = { color: { argb: RED_TEXT } };
    if (r.evaluated && r.tracker && !r.tracker.areaSf) {
      const a = row.getCell("area");
      a.value = "Missing";
      a.fill = { type: "pattern", pattern: "solid", fgColor: { argb: RED } };
      a.font = { color: { argb: RED_TEXT } };
    }
  }

  // Formats and layout
  ws.getColumn("area").numFmt = "#,##0";
  for (const [k] of SHEETS) ws.getColumn(`s_${k}`).numFmt = "#,##0.##";
  ws.eachRow((row) => {
    row.alignment = { vertical: "top", wrapText: true };
  });
  const head = ws.getRow(1);
  head.height = 22;
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: "FFFFFFFF" } };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEAD } };
    c.alignment = { vertical: "middle", wrapText: true };
  });
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };

  // Summary sheet: what this report contains and how it was filtered.
  const info = wb.addWorksheet("Filters");
  info.columns = [
    { header: "", key: "k", width: 26 },
    { header: "", key: "v", width: 60 },
  ];
  info.addRow({ k: "Time Tracking report", v: "" }).font = { bold: true, size: 14 };
  info.addRow({ k: "Generated", v: new Date() }).getCell("v").numFmt = "d mmm yyyy h:mm";
  info.addRow({ k: "Projects in report", v: rows.length });
  info.addRow({ k: "With something incomplete", v: rows.filter((r) => r.evaluated && r.issues.length).length });
  info.addRow({ k: "Complete", v: rows.filter((r) => r.complete).length });
  info.addRow({ k: "Sorted by", v: sort });
  info.addRow({});
  info.addRow({ k: "Filters", v: filters.length ? "" : "None (all projects)" }).font = { bold: true };
  for (const [k, v] of filters) info.addRow({ k, v });
  info.spliceRows(1, 1); // drop the empty header row

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}
