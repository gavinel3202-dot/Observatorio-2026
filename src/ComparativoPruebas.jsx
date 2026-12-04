import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download, UsersRound } from "lucide-react";
import { evaluateTest, getClassificationLabel, tests } from "./icfg";

const fieldClass = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500";
const format = (value) => Number.isFinite(value) ? value.toLocaleString("es-CO", { maximumFractionDigits: 2 }) : "—";
const norm = (value) => String(value ?? "").trim();
const lowerIsBetter = new Set(["trote2k", "perimetro"]);

function numericResult(input, testId) {
  if (input === null || input === undefined || typeof input === "boolean" || norm(input) === "") return null;
  const text = norm(input).replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || (testId !== "flexibilidad" && value < 0) || (testId === "trote2k" && value <= 0)) return null;
  return value;
}

function dateValue(record) {
  const date = Date.parse(norm(record.fecha) + "T00:00:00");
  if (Number.isFinite(date)) return date;
  const timestamp = Number(record.timestamp);
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function personKey(record, index) {
  // No fusionar automáticamente homónimos cuando falta el documento.
  const doc = norm(record.numeroDocumento).replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  if (doc) return "doc:" + norm(record.tipoDocumento).toUpperCase() + ":" + doc;
  return "registro:" + (record.id || index);
}

function groupAge(age, filter) {
  if (filter === "todas") return true;
  const ranges = { "18-29": [18, 29], "30-44": [30, 44], "45-59": [45, 59], "60-74": [60, 74], "75-100": [75, 100] };
  const [min, max] = ranges[filter] || [18, 100];
  return Number.isFinite(Number(age)) && Number(age) >= min && Number(age) <= max;
}

function safeCSV(value) {
  let str = String(value ?? "");
  // Evitar la ejecución de fórmulas al abrir archivos en hojas de cálculo.
  if (/^[\s]*[=+@-]/.test(str)) str = "'" + str;
  return '"' + str.replaceAll('"', '""') + '"';
}

export default function ComparativoPruebas({ records = [] }) {
  const [testId, setTestId] = useState("prension");
  const [metric, setMetric] = useState("raw");
  const [mode, setMode] = useState("ultima");
  const [sex, setSex] = useState("todos");
  const [age, setAge] = useState("todas");
  const [sede, setSede] = useState("todas");
  const [query, setQuery] = useState("");

  const currentTest = tests.find((test) => test.id === testId) || tests[0];
  const sites = useMemo(() => [...new Set(records.map((r) => norm(r.sede)).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es")), [records]);

  const rows = useMemo(() => {
    const matching = records.flatMap((record, index) => {
      const raw = numericResult(record.scores?.[testId], testId);
      if (raw === null) return [];
      if (sex !== "todos" && norm(record.sexo) !== sex) return [];
      if (!groupAge(record.edad, age)) return [];
      if (sede !== "todas" && norm(record.sede) !== sede) return [];
      if (query && !norm(record.nombre).toLocaleLowerCase("es").includes(query.trim().toLocaleLowerCase("es"))) return [];

      const score = evaluateTest(testId, raw, record.edad, record.sexo);
      return [{
        id: personKey(record, index),
        recordId: record.id || String(index),
        nombre: norm(record.nombre) || "Sin nombre",
        sexo: norm(record.sexo) || "Sin dato",
        edad: norm(record.edad) || "—",
        sede: norm(record.sede) || "Sin sede",
        fecha: norm(record.fecha) || "Sin fecha",
        orderDate: dateValue(record),
        raw,
        baremo: Number.isFinite(score) && score >= 1 && score <= 5 ? score : null,
      }];
    });

    const groups = new Map();
    for (const row of matching) {
      const group = groups.get(row.id) || [];
      group.push(row);
      groups.set(row.id, group);
    }
    const result = [];
    for (const group of groups.values()) {
      group.sort((a, b) => a.orderDate - b.orderDate || String(a.recordId).localeCompare(String(b.recordId)));
      const first = group[0];
      for (const row of mode === "ultima" ? [group[group.length - 1]] : group) {
        result.push({ ...row, primera: first.raw, cambio: row.raw - first.raw, cantidad: group.length });
      }
    }

    const direction = metric === "baremo" ? -1 : (lowerIsBetter.has(testId) ? 1 : -1);
    result.sort((a, b) => {
      const aValue = metric === "baremo" ? a.baremo : a.raw;
      const bValue = metric === "baremo" ? b.baremo : b.raw;
      if (aValue === null) return 1;
      if (bValue === null) return -1;
      return direction * (aValue - bValue) || a.nombre.localeCompare(b.nombre, "es");
    });
    return result;
  }, [records, testId, metric, mode, sex, age, sede, query]);

  const values = rows.map((r) => metric === "baremo" ? r.baremo : r.raw).filter((v) => v !== null && Number.isFinite(v));
  const ordered = [...values].sort((a, b) => a - b);
  const mean = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const median = values.length ? (ordered[Math.floor((ordered.length - 1) / 2)] + ordered[Math.floor(ordered.length / 2)]) / 2 : null;
  const uniqueUsers = new Set(rows.map((r) => r.id)).size;
  const chartRows = rows.filter((r) => metric === "raw" || r.baremo !== null).slice(0, 15).map((r) => ({
    ...r, grafica: r.nombre.length > 18 ? r.nombre.slice(0, 16) + "…" : r.nombre,
    valor: metric === "baremo" ? r.baremo : r.raw,
  }));

  const exportCSV = () => {
    const headers = ["Prueba", "Unidad", "Usuario", "Edad", "Sexo", "Sede", "Fecha", "Resultado bruto", "Baremo 1-5", "Primera medición", "Cambio bruto"];
    const lines = rows.map((r) => [
      currentTest.name, currentTest.unit, r.nombre, r.edad, r.sexo, r.sede, r.fecha,
      r.raw, r.baremo ?? "", r.primera, r.cambio,
    ]);
    const csv = "\uFEFF" + [headers, ...lines].map((line) => line.map(safeCSV).join(";")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "ICFG_comparativo_" + testId + ".csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900"><UsersRound size={20} className="text-indigo-600" /> Comparación entre usuarios por prueba</h3>
        <p className="mt-1 text-sm text-slate-500">Selecciona una prueba y filtra el grupo. No se modifican los registros originales.</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="space-y-1 text-xs font-semibold text-slate-600">Prueba física
          <select className={fieldClass} value={testId} onChange={(e) => setTestId(e.target.value)}>
            {tests.map((test) => <option key={test.id} value={test.id}>{test.name}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Tipo de resultado
          <select className={fieldClass} value={metric} onChange={(e) => setMetric(e.target.value)}>
            <option value="raw">Resultado bruto ({currentTest.unit})</option>
            <option value="baremo">Baremo ICFG (1 a 5)</option>
          </select>
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Registros por persona
          <select className={fieldClass} value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="ultima">Última medición por documento</option>
            <option value="todas">Todas las mediciones</option>
          </select>
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Sexo
          <select className={fieldClass} value={sex} onChange={(e) => setSex(e.target.value)}>
            <option value="todos">Todos</option>
            <option value="Mujer">Mujer</option>
            <option value="Hombre">Hombre</option>
            <option value="Otro / No reporta">Otro / No reporta</option>
          </select>
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Edad
          <select className={fieldClass} value={age} onChange={(e) => setAge(e.target.value)}>
            <option value="todas">Todas las edades</option>
            {["18-29", "30-44", "45-59", "60-74", "75-100"].map((range) => <option key={range} value={range}>{range} años</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-600">Sede o grupo
          <select className={fieldClass} value={sede} onChange={(e) => setSede(e.target.value)}>
            <option value="todas">Todas las sedes</option>
            {sites.map((site) => <option key={site} value={site}>{site}</option>)}
          </select>
        </label>
      </div>
      <input className={fieldClass} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filtrar por nombre de usuario..." aria-label="Filtrar por nombre de usuario" />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Usuarios", uniqueUsers],
          ["Mediciones válidas", values.length],
          ["Promedio", format(mean)],
          ["Mediana", format(median)],
        ].map(([label, value]) => (
          <div key={label} className="rounded-xl border bg-slate-50 p-4">
            <p className="text-xs font-medium text-slate-500">{label}</p>
            <p className="mt-1 text-2xl font-bold text-indigo-900">{value}</p>
          </div>
        ))}
      </div>

      <p className="rounded-xl bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
        {metric === "raw"
          ? "El resultado bruto conserva la unidad original. Para comparaciones entre edades y sexos distintos, consulta también el baremo ICFG."
          : "El baremo de 1 a 5 utiliza la edad y el sexo registrados. Si faltan estos datos, la medición no tiene baremo calculable."}
        {lowerIsBetter.has(testId) && metric === "raw" ? " En esta prueba, los valores más bajos indican un mejor resultado." : ""}
        {" "}Cuando falta documento, las mediciones se mantienen separadas para evitar confundir homónimos.
      </p>

      {chartRows.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-slate-500">
          No hay resultados disponibles para esta prueba y estos filtros.
        </div>
      ) : (
        <div>
          <h4 className="mb-3 text-sm font-bold text-slate-800">Comparación gráfica (máximo 15 registros)</h4>
          <div className="h-80 w-full" role="img" aria-label="Gráfica de barras comparativa por usuario">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartRows} margin={{ top: 12, right: 12, bottom: 74, left: 4 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="grafica" interval={0} angle={-45} textAnchor="end" height={86} tick={{ fontSize: 10 }} />
                <YAxis domain={metric === "baremo" ? [0, 5] : ["auto", "auto"]} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(value) => [format(Number(value)) + " " + (metric === "baremo" ? "/5" : currentTest.unit), currentTest.shortName]} />
                <Bar dataKey="valor" name={currentTest.shortName} fill="#4f46e5" radius={[5, 5, 0, 0]} maxBarSize={52} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="font-bold text-slate-900">Resultados individuales ({rows.length})</h4>
        <button type="button" onClick={exportCSV} disabled={rows.length === 0} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40">
          <Download size={16} /> Exportar CSV
        </button>
      </div>
      <div className="overflow-x-auto rounded-xl border">
        <table className="min-w-full divide-y text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
            <tr>
              {["Usuario", "Edad", "Sexo", "Sede", "Fecha", "Resultado", "Baremo", "Cambio desde primera"].map((header) => (
                <th key={header} scope="col" className="whitespace-nowrap px-3 py-3 font-semibold">{header}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y bg-white">
            {rows.length === 0 ? (
              <tr><td colSpan={8} className="p-6 text-center text-slate-500">Sin registros para mostrar.</td></tr>
            ) : rows.map((r, index) => (
              <tr key={r.recordId + ":" + index} className="hover:bg-slate-50">
                <td className="whitespace-nowrap px-3 py-3 font-medium">{r.nombre}</td>
                <td className="px-3 py-3">{r.edad}</td>
                <td className="whitespace-nowrap px-3 py-3">{r.sexo}</td>
                <td className="px-3 py-3">{r.sede}</td>
                <td className="whitespace-nowrap px-3 py-3">{r.fecha}</td>
                <td className="whitespace-nowrap px-3 py-3 font-semibold">{format(r.raw)} {currentTest.unit}</td>
                <td className="whitespace-nowrap px-3 py-3">{r.baremo === null ? "Sin baremo" : r.baremo + "/5 · " + getClassificationLabel(r.baremo)}</td>
                <td className="whitespace-nowrap px-3 py-3">{r.cantidad <= 1 ? "Primera medición" : (r.cambio > 0 ? "+" : "") + format(r.cambio) + " " + currentTest.unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-500">El cambio corresponde a la última o actual medición menos la primera registrada para la misma persona, no necesariamente a un postest formal. No se muestran números de documento.</p>
    </div>
  );
}
