import { useEffect, useState, useSyncExternalStore } from "react";
import { diaryStatus, subscribeDiary, discardConflict, verified } from "../api/deviceDiary";
import { apiFetch } from "../api/client";
import { localDateString, localTimeString } from "../lib/date";

export default function DiaryNotice() {
  const { online, pending, conflict, storageOK } = useSyncExternalStore(subscribeDiary,diaryStatus);
  const [review, setReview] = useState("");
  const [showCount,setShowCount] = useState(false);
  useEffect(()=>{
    if (!pending) { setShowCount(false); return; }
    const timer = setTimeout(()=>setShowCount(true),1200);
    return () => clearTimeout(timer);
  },[pending]);
  useEffect(()=>{
    if (!online) return;
    let active = true;
    const timer = setTimeout(async()=>{
      for (const path of ["/favorites","/logs/smart-history?time="+encodeURIComponent(localTimeString()),
        "/logs?date="+localDateString(),"/weights?days=90","/foods?source=custom&limit=50"]) {
        if (!active || !verified()) return;
        await apiFetch(path).catch(()=>{});
      }
    },1500);
    return ()=>{active=false; clearTimeout(timer);};
  },[online]);
  if (online && storageOK && !conflict && !(pending && showCount)) return null;
  const change = conflict?.change;
  const detail = change?.kind==="weight" ? change.after.weightKg+" kg" : change?.kind==="edit"
    ? change.before.food.name : change?.entries.map(entry=>entry.food.name).join(", ");
  return <aside className="mx-3 mt-2 rounded-xl border border-divider bg-card px-3 py-2 text-xs leading-relaxed" data-diary-notice>
    <div role="status">
      {!storageOK && <p>Device storage unavailable. Check each save before closing the app.</p>}
      {!online && <p>Offline · Showing saved data only. You can log saved foods and weigh-ins. Coaching and charts may be out of date.</p>}
      {pending>0 && <p>{pending} {pending===1?"change":"changes"} saved on this device, waiting to sync.</p>}
    </div>
    {conflict && <div>
      <p>Couldn’t sync {detail} for {conflict.date}. Your device copy is still here.</p>
      {online && (review===conflict.receipt ? <>
        <p>Discard this one change and keep the server version?</p>
        <button className="min-h-11 pr-4 font-bold" onClick={()=>setReview("")}>Cancel</button>
        <button className="min-h-11 text-red-400" onClick={()=>void discardConflict(conflict.receipt)}>Discard change</button>
      </> : <button className="min-h-11 font-bold" onClick={()=>setReview(conflict.receipt)}>Review change</button>)}
    </div>}
  </aside>;
}
