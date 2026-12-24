import { get, set, update, del } from "idb-keyval";
import type { AuthUser, AuthStatus } from "./auth";
import type { DayLog, Food, LogEntry } from "./types";
import type { WeighIn } from "./weights";
import { scaleNutrition, sumNutrition } from "../lib/nutrition";
import { localIsoNoTz, addDays, localDateString } from "../lib/date";

type Change = {kind:"add"; entries:LogEntry[]} |
  {kind:"edit"; before:LogEntry; after:LogEntry|null} |
  {kind:"weight"; before:WeighIn|null; after:WeighIn};
type Work = {date:string; receipt:string; change:Change; conflict?:boolean};
type Diary = {days:Record<string,DayLog>; weights:WeighIn[]; pending:Work[]; revision:number};
type Profile = { user:AuthUser; verifiedAt:number };
const profileKey = "macrotrack.profile.v2";
const maxAge = 90 * 86400000;
function savedProfile(): Profile | undefined {
  try {
    const profile = JSON.parse(localStorage.getItem(profileKey) || "null");
    if (profile?.user?.id && Date.now() - profile.verifiedAt < maxAge) return profile;
  } catch { /* no persistent access */ }
}
let owner = savedProfile()?.user.id;
let connected = false;
let storageOK = true;
let inFlight: Promise<void> | undefined;
let status = {online:false, pending:0, conflict:undefined as Work|undefined, storageOK:true};
const listeners = new Set<() => void>();
export const subscribeDiary = (listen:()=>void) => { listeners.add(listen); return () => {listeners.delete(listen);}; };
export const diaryStatus = () => status;
export const diaryOwner = () => owner;
export const verified = () => connected;
export const requestRefresh = () => window.dispatchEvent(new Event("macrotrack:refresh"));
function notify(state?:Diary) {
  status = {online:connected, storageOK, pending:state ? state.pending.length : status.pending,
    conflict:state ? state.pending.find(item => item.conflict) : status.conflict};
  for (const listen of listeners) listen();
}
function offline() { connected = false; notify(); }
window.addEventListener("offline", offline);
window.addEventListener("storage", event => {
  if (event.key === profileKey && owner !== savedProfile()?.user.id) lockScreen();
});
function lockScreen() {
  document.getElementById("root")?.setAttribute("hidden", "");
  connected = false;
  owner = undefined;
  location.reload();
}
export function rejectAccount(id:string|undefined) {
  if (!id || id !== owner) return;
  if (savedProfile()?.user.id === id) localStorage.removeItem(profileKey);
  lockScreen();
}

function key(id:string,part:string) { return "macrotrack.v2:" + JSON.stringify([id,part]); }
const empty = (): Diary => ({days:{}, weights:[], pending:[], revision:0});
async function diary(id:string) { return await get<Diary>(key(id,"diary")) ?? empty(); }
async function changeDiary(id:string, action:(state:Diary)=>void) {
  let result!:Diary;
  await update<Diary>(key(id,"diary"), prev => {
    if (owner !== id) throw new Error("Account changed.");
    result = prev ?? empty();
    action(result);
    return result;
  });
  if (owner === id) notify(result);
  return result;
}
function storageError() { storageOK = false; notify(); }

export async function checkAccount(): Promise<AuthStatus> {
  const start = owner;
  let response: Response | undefined;
  try {
    if (navigator.onLine) response = await fetch("/api/auth/status", {credentials:"include",cache:"no-store",signal:AbortSignal.timeout(3500)});
  } catch { /* the local profile is only valid during an outage */ }
  if (start !== owner) throw new Error("Account changed.");
  if (!response || response.status >= 500) {
    offline();
    const local = savedProfile();
    if (!local || local.user.id !== start) throw new Error("Reconnect to verify this account.");
    notify(await diary(local.user.id));
    return {authenticated:true,user:local.user};
  }
  if (!response.ok && response.status !== 401 && response.status !== 403) { rejectAccount(start); throw new Error("Access unavailable."); }
  const auth:AuthStatus = response.ok ? await response.json() : {authenticated:false};
  if (start !== owner) throw new Error("Account changed.");
  if (!auth.authenticated || !auth.user?.id) {
    rejectAccount(start);
    return {authenticated:false};
  }
  if (start && auth.user.id !== start) { rejectAccount(start); throw new Error("Account changed."); }
  const recovering = !connected;
  owner = auth.user.id;
  connected = true;
  try {
    localStorage.setItem(profileKey, JSON.stringify({user:auth.user,verifiedAt:Date.now()}));
    notify(await diary(auth.user.id));
  } catch { storageError(); }
  void flushDiary();
  if (recovering) requestRefresh();
  return auth;
}
// The legacy persisted cache was not partitioned by owner.
void del("macrotrack-cache").catch(storageError);

function withChange(state:Diary, item:Work) {
  const {date,change} = item;
  if (change.kind === "weight") {
    state.weights = [...state.weights.filter(w => w.date !== date), change.after].sort((a,b)=>a.date.localeCompare(b.date));
    return;
  }
  const day = state.days[date] ?? {date,entries:[],totals:sumNutrition([]),incomplete:false};
  if (change.kind === "add") {
    const existing = new Set(day.entries.map(e => e.id));
    day.entries = [...day.entries,...change.entries.filter(e => !existing.has(e.id))];
  } else {
    day.entries = day.entries.filter(e => e.id !== change.before.id);
    if (change.after) day.entries.push(change.after);
  }
  day.totals = sumNutrition(day.entries.map(e => e.nutrition));
  state.days[date] = day;
}
function projected(base: Diary) {
  const state = structuredClone(base);
  for (const item of state.pending) withChange(state,item);
  return state;
}

type Input = {food:Food; quantityGrams:number; unitType?:string; unitMeasureName?:string};
async function append(date:string, prepare:(view:Diary)=>Change) {
  const id = owner;
  if (!id) throw new Error("Sign in first.");
  let saved!:Change;
  await changeDiary(id, base => {
    saved = prepare(projected(base));
    base.pending.push({date,receipt:crypto.randomUUID(),change:saved});
    base.revision++;
  });
  void flushDiary();
  return saved;
}
export async function addMeal(date:string, inputs:Input[], loggedAt=localIsoNoTz()) {
  if (!inputs.length || inputs.length > 50 || inputs.some(e => !Number.isFinite(e.quantityGrams) ||
      e.quantityGrams <= 0 || !e.food.id || e.food.id.startsWith("off:"))) throw new Error("Choose a saved food and a positive quantity.");
  const entries = inputs.map(({food,quantityGrams,unitType,unitMeasureName}) => ({
    id:crypto.randomUUID(), loggedAt, food, quantityGrams, unitType:unitType??null,
    unitMeasureName:unitMeasureName??null, nutrition:scaleNutrition(food,quantityGrams)
  }));
  await append(date, () => ({kind:"add",entries}));
  return {entries};
}
export async function reviseMeal(date:string, id:string, input?:Omit<Input,"food">) {
  let result!:LogEntry;
  await append(date, view => {
    const before = view.days[date]?.entries.find(e=>e.id === id);
    if (!before) throw new Error("Refresh this day before changing the entry.");
    if (input && !(Number.isFinite(input.quantityGrams) && input.quantityGrams>0)) throw new Error("Check the amount.");
    result = input ? {...before, quantityGrams:input.quantityGrams, unitType:input.unitType??before.unitType,
      unitMeasureName:input.unitMeasureName??before.unitMeasureName, nutrition:scaleNutrition(before.food,input.quantityGrams)} : before;
    return {kind:"edit",before,after:input ? result : null};
  });
  return result;
}
export async function saveWeight(input:{date:string; weightKg:number; bodyFatPercent?:number|null}) {
  if (!(input.weightKg>0 && input.weightKg<=500) || (input.bodyFatPercent!=null &&
    !(input.bodyFatPercent>=3 && input.bodyFatPercent<=70))) throw new Error("Check your weigh-in.");
  let result!:WeighIn;
  await append(input.date, view=>{
    const before = view.weights.find(w=>w.date===input.date)??null;
    result = {date:input.date, id:before?.id??crypto.randomUUID(),createdAt:before?.createdAt??new Date().toISOString(),
      weightKg:input.weightKg,bodyFatPercent:input.bodyFatPercent===undefined?before?.bodyFatPercent??null:input.bodyFatPercent};
    return {kind:"weight",before,after:result};
  });
  return result;
}

function encode(entry:LogEntry) {
  return {id:entry.id,foodId:entry.food.id,quantityGrams:entry.quantityGrams,loggedAt:entry.loggedAt,
    unitType:entry.unitType??null,unitMeasureName:entry.unitMeasureName??null};
}
function wire(item:Work) {
  const change = item.change;
  return {date:item.date,receipt:item.receipt,change:change.kind==="add" ?
    {kind:change.kind,entries:change.entries.map(encode)} : change.kind==="edit" ?
    {kind:change.kind,before:encode(change.before),after:change.after && encode(change.after)} : change};
}
async function sendPending(id:string) {
  let changed = false;
  try {
    while (connected && id===owner && navigator.onLine) {
      const {pending} = await diary(id);
      const blocked = new Set<string>();
      const next = pending.find(item => {
        const change = item.change;
        const keys = change.kind==="weight" ? ["weight:"+item.date] : change.kind==="edit"
          ? [change.before.id] : change.entries.map(e=>e.id);
        if (item.conflict) keys.forEach(k=>blocked.add(k));
        return !keys.some(k=>blocked.has(k));
      });
      if (!next || id!==owner) return;
      let response:Response;
      try {
        response = await fetch("/api/diary/sync", {method:"POST", credentials:"include",
          headers:{"content-type":"application/json","x-macrodaddy-owner":id},body:JSON.stringify(wire(next)),
          signal:AbortSignal.timeout(12000)});
      } catch { offline(); return; }
      if ([401,403,412].includes(response.status)) { rejectAccount(id); return; }
      const refused = [400,409,422].includes(response.status);
      if (!refused && (!response.ok || (await response.json().catch(()=>null))?.receipt !== next.receipt)) {
        offline(); return;
      }
      await changeDiary(id, base=>{
        const index = base.pending.findIndex(item=>item.receipt === next.receipt);
        if (index<0) return;
        if (refused) base.pending[index].conflict = true;
        else {
          withChange(base,base.pending[index]);
          base.pending.splice(index,1);
          changed = true;
        }
        base.revision++;
      });
    }
  } finally { if (changed && owner === id) requestRefresh(); }
}
function flushDiary() {
  if (!owner || !connected || inFlight) return inFlight;
  const id = owner;
  const run = () => sendPending(id);
  inFlight = (navigator.locks ? navigator.locks.request(key(id,"sync"), run) : run())
    .then(()=>{},storageError).finally(()=>{inFlight=undefined;});
  return inFlight;
}
export async function discardConflict(receipt:string) {
  if (!owner || !connected) return;
  await changeDiary(owner,base=>{
    base.pending = base.pending.filter(item=>!(item.receipt===receipt && item.conflict));
    base.revision++;
  });
  requestRefresh();
  void flushDiary();
}

function keep(path:string) {
  return /^\/(?:favorites|logs|weights|coach|goals|programs|recipes|settings|profile|measurements|steps|tracking|checkins|event-plans|adjustments|cookware|foods)(?:\/|\?|$)/.test(path)
    && !/^\/(?:foods\/(remote|ai|describe)|settings\/|profile\/)/.test(path);
}
const dayOf = (path:string) => /^\/logs\?date=(\d{4}-\d\d-\d\d)$/.exec(path)?.[1];
const weightDays = (path:string) => Number(/^\/weights\?days=(\d+)$/.exec(path)?.[1]??0);
const snapshot = (path:string) => path.startsWith("/logs/smart-history?") ? "recent-foods" : path;
function select(view:Diary,path:string) {
  const date = dayOf(path);
  if (date) return view.days[date] ?? {date,entries:[],totals:sumNutrition([]),incomplete:false};
  if (weightDays(path)) {
    const since = addDays(localDateString(),-weightDays(path));
    return view.weights.filter(w => w.date>=since);
  }
}

async function cacheFoods(id:string,foods:Food[]) {
  if (!foods.length) return;
  await update<Food[]>(key(id,"catalog"),old=>{
    const unique = new Map<string,Food>();
    for (const food of [...foods,...(old??[])])
      if (food.id && !food.id.startsWith("off:") && !food.hiddenAt && !unique.has(food.id)) unique.set(food.id,food);
    return [...unique.values()].slice(0,800);
  });
}
async function remember<T>(id:string,path:string,value:T,revision:number) {
  const date = dayOf(path);
  if (date || weightDays(path)) {
    const base = await changeDiary(id,state=>{
      if (state.revision!==revision) return;
      if (date) {
        state.days[date] = value as DayLog;
        const keepDates = new Set(state.pending.map(x=>x.date));
        for (const d of Object.keys(state.days).sort().reverse().slice(180))
          if (d!==date && !keepDates.has(d)) delete state.days[d];
      } else {
        const since = addDays(localDateString(),-weightDays(path));
        state.weights = [...state.weights.filter(w=>w.date<since),...value as WeighIn[]];
      }
    });
    // A write can finish while an older GET is in flight. In that case
    // retain the projection and schedule a fresh read of the affected view.
    if (base.revision!==revision) globalThis.setTimeout(requestRefresh,100);
    if (date) void cacheFoods(id,(value as DayLog).entries.map(e=>e.food)).catch(storageError);
    return select(projected(base),path) as T;
  }
  if (path==="/favorites" || path.startsWith("/foods?")) await cacheFoods(id,value as Food[]);
  if (path.startsWith("/logs/smart-history?")) await cacheFoods(id,(value as {foods:Food[]}).foods);
  if (!path.startsWith("/foods?q=")) await set(key(id,snapshot(path)),{savedAt:Date.now(),value});
  return value;
}
async function readSaved<T>(id:string,path:string):Promise<T|undefined> {
  if (dayOf(path) || weightDays(path)) return select(projected(await diary(id)),path) as T;
  const query = new URL(path,location.origin).searchParams.get("q");
  if (path.startsWith("/foods?q=") && query) {
    const words = query.toLowerCase().split(/\s+/);
    const foods = await get<Food[]>(key(id,"catalog"))??[];
    return foods.filter(f=>words.every(w=>(f.name+" "+(f.brand??"")).toLowerCase().includes(w))).slice(0,20) as T;
  }
  const row = await get<{savedAt:number;value:T}>(key(id,snapshot(path)));
  if (row && Date.now()-row.savedAt < maxAge) return row.value;
  if (path.startsWith("/logs/smart-history?")) return {basis:"saved",foods:await get<Food[]>(key(id,"catalog"))??[]} as T;
  if (path==="/favorites") return [] as T;
}

export async function deviceRead<T>(path:string, live:()=>Promise<T>):Promise<T> {
  const id = owner;
  if (!id || !keep(path)) return live();
  const capture = dayOf(path) || weightDays(path);
  const revision = capture ? (await diary(id).catch(storageError))?.revision??0 : 0;
  let failure:unknown = new Error("Reconnect to load this view.");
  if (connected && navigator.onLine) {
    try {
      const value = await live();
      if (id!==owner) throw new Error("Account changed.");
      try { return await remember(id,path,value,revision); }
      catch { storageError(); return value; }
    } catch(error) {
      if (id!==owner || (error && typeof error === "object" && "status" in error && Number(error.status)<500)) throw error;
      failure = error;
      offline();
    }
  }
  const saved = await readSaved<T>(id,path);
  if (id===owner && saved!==undefined) return saved;
  throw failure;
}
