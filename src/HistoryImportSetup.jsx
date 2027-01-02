import { SettingsSelect } from './SettingsSelect.jsx';
import {AnimatedDetails} from './AnimatedDetails.jsx';
import {ScrollBoundary} from './ScrollBoundary.jsx';
import React,{useEffect,useState} from 'react';
import { HISTORY_COLUMNS } from './historyImportTable.js';
import { MEASUREMENT_COLUMNS, inspectMeasurementTable } from './historicalMeasurements.js';
import './historyImportSetup.css';

export default function HistoryImportSetup({info,options,onChange,sheets,sheetIndex,onSheet,sample=[]}) {
  const [mappingOpen,setMappingOpen]=useState(Boolean(info.needsMapping));
  useEffect(()=>{if(info.needsMapping)setMappingOpen(true);},[info.needsMapping]);
  const measurement=info.category==='measurements'||options.category==='measurements';
  const columns=measurement?MEASUREMENT_COLUMNS:HISTORY_COLUMNS;
  const mapping=options.mapping||(measurement&&info.category!=='measurements'?inspectMeasurementTable({rows:[info.headers,...sample]}).mapping:info.mapping);
  return <section className="history-import-setup">
    <p>Detected: <strong>{info.detection.kind.replaceAll('_',' ')}</strong> · {info.rowCount.toLocaleString()} {info.rowCount===1?'row':'rows'}. Nothing is saved yet.</p>
    {info.source==='generic'&&<label>Data category<SettingsSelect value={options.category||info.category||'workouts'} onChange={e=>onChange({...options,category:e.target.value,mapping:undefined})}><option value="workouts">Workout sets</option><option value="measurements">Body measurements</option></SettingsSelect></label>}
    {sheets.length>1&&<label>Worksheet<SettingsSelect value={sheetIndex} onChange={e=>onSheet(Number(e.target.value))}>{sheets.map((s,i)=><option key={i} value={i}>{s.name} ({s.rowCount} rows)</option>)}</SettingsSelect><small>Import one worksheet at a time. Other worksheets are not silently merged.</small></label>}
    <label>Dates<SettingsSelect value={options.dateFormat||'iso'} onChange={e=>onChange({...options,dateFormat:e.target.value})}><option value="iso">ISO / Hevy named month</option><option value="dmy">Day / month / year</option><option value="mdy">Month / day / year</option></SettingsSelect></label>
    <label>Weight unit when absent from file<SettingsSelect value={options.weightUnit||''} onChange={e=>onChange({...options,weightUnit:e.target.value||null})}><option value="">Not specified — do not assume</option><option value="kg">Kilograms (kg)</option><option value="lb">Pounds (lb)</option></SettingsSelect></label>
    {measurement?<label>Circumference unit when absent from file<SettingsSelect value={options.lengthUnit||''} onChange={e=>onChange({...options,lengthUnit:e.target.value||null})}><option value="">Not specified — do not assume</option><option value="cm">cm</option><option value="in">in</option></SettingsSelect></label>:<label>Distance unit when absent from file<SettingsSelect value={options.distanceUnit||''} onChange={e=>onChange({...options,distanceUnit:e.target.value||null})}><option value="">Not specified — do not assume</option>{['m','km','mi','ft'].map(u=><option key={u} value={u}>{u}</option>)}</SettingsSelect></label>}
    <p>Explicit units in a value, unit column or header take precedence. RPE is not RIR.</p>
    <AnimatedDetails open={mappingOpen} onOpenChange={setMappingOpen}><summary>Review column mapping</summary>
      <p>{measurement?'One measurement entry per row. Only body weight is used in current ROOK check-ins.':'One performed set per row.'} Map only fields your file actually contains. Unmapped columns stay in source metadata.</p>
      {Object.entries(columns).map(([field,[label]])=><label key={field}>{label}<SettingsSelect aria-label={`Column: ${label}`} value={mapping[field]??''} onChange={e=>onChange({...options,mapping:{...mapping,[field]:e.target.value===''?null:Number(e.target.value)}})}><option value="">Not provided / preserve as metadata</option>{info.headers.map((h,i)=><option key={i} value={i}>{h||`Column ${i+1}`}</option>)}</SettingsSelect></label>)}
    </AnimatedDetails>
    <AnimatedDetails><summary>Source sample (first 3 rows)</summary><ScrollBoundary className="history-import-sample"><table><thead><tr>{info.headers.map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>{sample.map((r,i)=><tr key={i}>{info.headers.map((_,j)=><td key={j}>{r[j] instanceof Date?r[j].toISOString().replace(/Z$/,''):String(r[j]??'')}</td>)}</tr>)}</tbody></table></ScrollBoundary></AnimatedDetails>
  </section>;
}
