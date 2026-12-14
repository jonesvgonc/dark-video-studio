import { createHash } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { workspace } from "./io.ts";

export type GoogleBillingSnapshot={projectId:string;invoiceMonth:string;currency:string;netCostMicros:number;sourceRows:number;sourceDigest:string;importedAt:string};

function parseCsv(text:string){
  const rows:string[][]=[];let row:string[]=[];let field="";let quoted=false;
  for(let index=0;index<text.length;index++){
    const character=text[index]!;
    if(quoted){if(character==='"'&&text[index+1]==='"'){field+='"';index++;}else if(character==='"')quoted=false;else field+=character;continue;}
    if(character==='"'){if(field.length)throw new Error("Malformed CSV: quote inside an unquoted field");quoted=true;}
    else if(character===","){row.push(field);field="";}
    else if(character==="\n"||character==="\r"){if(character==="\r"&&text[index+1]==="\n")index++;row.push(field);field="";if(row.some(value=>value.trim()))rows.push(row);row=[];}
    else field+=character;
  }
  if(quoted)throw new Error("Malformed CSV: unterminated quoted field");
  row.push(field);if(row.some(value=>value.trim()))rows.push(row);
  return rows;
}

export function parseGoogleBillingSnapshotCsv(input:string,expectedProjectId:string){
  const csv=input.replace(/^\uFEFF/u,"");
  if(!expectedProjectId||!/^[-a-z0-9:._]{3,128}$/iu.test(expectedProjectId))throw new Error("A valid configured Google project ID is required before billing reconciliation");
  if(Buffer.byteLength(csv,"utf8")>20_000_000)throw new Error("Billing CSV exceeds the 20 MB import limit");
  const rows=parseCsv(csv);if(rows.length<2||rows.length>10_001)throw new Error("Billing CSV must contain a header and between 1 and 10,000 rows");
  const headers=rows[0]!.map(value=>value.trim().toLowerCase());
  const required=["project_id","invoice_month","currency","net_cost_micros"];
  const indexes=Object.fromEntries(required.map(key=>[key,headers.indexOf(key)])) as Record<typeof required[number],number>;
  const missing=required.filter(key=>indexes[key]<0);if(missing.length)throw new Error(`Billing CSV is missing required columns: ${missing.join(", ")}`);
  const seen=new Set<string>();
  const snapshots=rows.slice(1).map((row,index)=>{
    const values=Object.fromEntries(required.map(key=>[key,row[indexes[key]]?.trim()??""])) as Record<typeof required[number],string>;
    if(row.length!==headers.length)throw new Error(`Billing CSV row ${index+2} has ${row.length} columns; expected ${headers.length}`);
    if(values.project_id!==expectedProjectId)throw new Error(`Billing CSV row ${index+2} belongs to project '${values.project_id}', not the configured Google project`);
    if(!/^\d{6}$/u.test(values.invoice_month)||Number(values.invoice_month.slice(4))<1||Number(values.invoice_month.slice(4))>12)throw new Error(`Billing CSV row ${index+2} has an invalid invoice_month`);
    if(!/^[A-Z]{3}$/u.test(values.currency))throw new Error(`Billing CSV row ${index+2} has an invalid ISO currency`);
    if(!/^-?\d+$/u.test(values.net_cost_micros))throw new Error(`Billing CSV row ${index+2} net_cost_micros must be an integer`);
    const micros=Number(values.net_cost_micros);if(!Number.isSafeInteger(micros))throw new Error(`Billing CSV row ${index+2} net_cost_micros is outside the safe integer range`);
    const key=`${values.invoice_month}:${values.currency}`;if(seen.has(key))throw new Error(`Billing CSV has duplicate snapshot for invoice month ${values.invoice_month} and ${values.currency}`);seen.add(key);
    return {projectId:values.project_id,invoiceMonth:values.invoice_month,currency:values.currency,netCostMicros:micros,sourceRows:1};
  });
  return {projectId:expectedProjectId,snapshots,sourceDigest:createHash("sha256").update(csv).digest("hex")};
}

export class GoogleBillingReconciliationStore{
  private readonly file:string;
  constructor(file=join(workspace,".studio","google-billing-reconciliation.sqlite")){this.file=file;}
  private withDatabase<T>(action:(db:DatabaseSync)=>T):T{mkdirSync(dirname(this.file),{recursive:true});const db=new DatabaseSync(this.file);try{db.exec("PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS google_billing_snapshots(project_id TEXT NOT NULL,invoice_month TEXT NOT NULL,currency TEXT NOT NULL,net_cost_micros INTEGER NOT NULL,source_rows INTEGER NOT NULL,source_digest TEXT NOT NULL,imported_at TEXT NOT NULL,PRIMARY KEY(project_id,invoice_month,currency))");return action(db);}finally{db.close();}}
  import(parsed:ReturnType<typeof parseGoogleBillingSnapshotCsv>){
    return this.withDatabase(db=>{db.exec("BEGIN IMMEDIATE");try{const now=new Date().toISOString();const statement=db.prepare("INSERT INTO google_billing_snapshots(project_id,invoice_month,currency,net_cost_micros,source_rows,source_digest,imported_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(project_id,invoice_month,currency) DO UPDATE SET net_cost_micros=excluded.net_cost_micros,source_rows=excluded.source_rows,source_digest=excluded.source_digest,imported_at=excluded.imported_at");for(const row of parsed.snapshots)statement.run(row.projectId,row.invoiceMonth,row.currency,row.netCostMicros,row.sourceRows,parsed.sourceDigest,now);db.exec("COMMIT");return {projectId:parsed.projectId,snapshots:parsed.snapshots.length,sourceDigest:parsed.sourceDigest,importedAt:now};}catch(error){db.exec("ROLLBACK");throw error;}});
  }
  list(projectId?:string){if(!existsSync(this.file))return[];const db=new DatabaseSync(this.file,{readOnly:true});try{return (projectId?db.prepare("SELECT project_id AS projectId,invoice_month AS invoiceMonth,currency,net_cost_micros AS netCostMicros,source_rows AS sourceRows,source_digest AS sourceDigest,imported_at AS importedAt FROM google_billing_snapshots WHERE project_id=? ORDER BY invoice_month DESC,currency").all(projectId):db.prepare("SELECT project_id AS projectId,invoice_month AS invoiceMonth,currency,net_cost_micros AS netCostMicros,source_rows AS sourceRows,source_digest AS sourceDigest,imported_at AS importedAt FROM google_billing_snapshots ORDER BY project_id,invoice_month DESC,currency").all()) as GoogleBillingSnapshot[];}finally{db.close();}}
}
